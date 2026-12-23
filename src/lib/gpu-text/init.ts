import { Font } from "./font"
import { TextLayer } from "./layer"

const noop = () => {}
type FrameScheduler = (render: (time: number) => void) => () => void

export async function initGpuText(
	canvas: HTMLCanvasElement,
	scheduleFrame: FrameScheduler,
): Promise<() => void> {
	if (!navigator.gpu) return noop

	let device: GPUDevice | undefined
	let layer: TextLayer | undefined
	let context: GPUCanvasContext | undefined
	let stopFrame = noop
	let active = false
	let disposed = false
	let uncapturedError: ((event: GPUUncapturedErrorEvent) => void) | undefined
	const hiddenRoots = new Set<HTMLElement>()
	const warnedRoots = new Set<HTMLElement>()
	const textRoots = Array.from(
		document.querySelectorAll<HTMLElement>(
			".preloader, .page-shell",
		),
	)
	const preloaderRoot = textRoots.find((root) => root.matches(".preloader"))
	const originalTextFill = new Map(
		textRoots.map((root) => [
			root,
			{
				value: root.style.getPropertyValue("-webkit-text-fill-color"),
				priority: root.style.getPropertyPriority("-webkit-text-fill-color"),
			},
		]),
	)
	const invalidateOnInteraction = (root: HTMLElement) => () => {
		layer?.invalidateElement(root)
	}
	const interactionHandlers: Array<{
		root: HTMLElement
		invalidate: () => void
	}> = []

	const restoreDom = () => {
		document.body.classList.remove("gpu-text-active")
		for (const root of hiddenRoots) {
			const original = originalTextFill.get(root)
			if (original?.value) {
				root.style.setProperty(
					"-webkit-text-fill-color",
					original.value,
					original.priority,
				)
			} else {
				root.style.removeProperty("-webkit-text-fill-color")
			}
		}
		hiddenRoots.clear()
		active = false
	}

	const restoreRoot = (root: HTMLElement) => {
		const original = originalTextFill.get(root)
		if (original?.value) {
			root.style.setProperty(
				"-webkit-text-fill-color",
				original.value,
				original.priority,
			)
		} else {
			root.style.removeProperty("-webkit-text-fill-color")
		}
		hiddenRoots.delete(root)
	}

	const syncVisibility = (mainVisible: boolean) => {
		for (const root of textRoots) {
			if (root !== preloaderRoot && !mainVisible) continue
			const text = layer?.elements.get(root)
			if (!text || text.dirty) continue

			if (text.missing > 0 || !text.placed.length) {
				if (text.missing > 0 && !warnedRoots.has(root)) {
					console.warn("GPU text glyphs are incomplete for a text region; keeping its DOM text visible.")
					warnedRoots.add(root)
				}
				if (hiddenRoots.has(root)) restoreRoot(root)
				continue
			}

			if (!hiddenRoots.has(root)) {
				root.style.setProperty("-webkit-text-fill-color", "transparent")
				hiddenRoots.add(root)
			}
		}

		if (hiddenRoots.size > 0) {
			document.body.classList.add("gpu-text-active")
			active = true
		} else if (active) {
			document.body.classList.remove("gpu-text-active")
			active = false
		}
	}

	const cleanup = () => {
		if (disposed) return
		disposed = true
		stopFrame()
		restoreDom()
		for (const { root, invalidate } of interactionHandlers) {
			root.removeEventListener("pointerover", invalidate)
			root.removeEventListener("pointerout", invalidate)
			root.removeEventListener("focusin", invalidate)
			root.removeEventListener("focusout", invalidate)
		}
		if (device && uncapturedError) {
			device.removeEventListener("uncapturederror", uncapturedError)
		}
		layer?.destroy()
		context?.unconfigure()
		device?.destroy()
	}

	try {
		const adapter = await navigator.gpu.requestAdapter()
		if (!adapter) return noop

		device = await adapter.requestDevice()
		await Promise.all([
			document.fonts.load('300 16px "Overused Grotesk"'),
			document.fonts.load('400 16px "Overused Grotesk"'),
			document.fonts.load('500 16px "Overused Grotesk"'),
		])
		await document.fonts.ready

		const font = await Font.load(device, "/glyphs/", "overused")
		const canvasContext = canvas.getContext("webgpu")
		if (!canvasContext) {
			device.destroy()
			return noop
		}
		context = canvasContext

		const format = navigator.gpu.getPreferredCanvasFormat()
		context.configure({ device, format, alphaMode: "premultiplied" })

		device.pushErrorScope("validation")
		layer = new TextLayer(device, format, {
			hideDom: false,
			max: textRoots.length + 1,
		})
		await layer.ready
		textRoots.forEach((root) =>
			layer!.add(
				root,
				font,
				{ live: root.matches(".preloader") },
			),
		)
		for (const root of textRoots) {
			const invalidate = invalidateOnInteraction(root)
			root.addEventListener("pointerover", invalidate)
			root.addEventListener("pointerout", invalidate)
			root.addEventListener("focusin", invalidate)
			root.addEventListener("focusout", invalidate)
			interactionHandlers.push({ root, invalidate })
		}

		const draw = (time: number) => {
			const dpr = window.devicePixelRatio || 1
			const width = Math.max(1, Math.round(canvas.clientWidth * dpr))
			const height = Math.max(1, Math.round(canvas.clientHeight * dpr))

			if (canvas.width !== width || canvas.height !== height) {
				canvas.width = width
				canvas.height = height
			}

			const mainVisible =
				!preloaderRoot || getComputedStyle(preloaderRoot).display === "none"
			for (const root of textRoots) {
				if (root !== preloaderRoot) {
					const text = layer!.elements.get(root)
					if (text) text.alpha = mainVisible ? 1 : 0
				}
			}

			layer!.update({ time: time / 1000 })
			const encoder = device!.createCommandEncoder()
			const pass = encoder.beginRenderPass({
				colorAttachments: [
					{
						view: context!.getCurrentTexture().createView(),
						clearValue: { r: 0, g: 0, b: 0, a: 0 },
						loadOp: "clear",
						storeOp: "store",
					},
				],
			})
			layer!.draw(pass)
			pass.end()
			device!.queue.submit([encoder.finish()])
			syncVisibility(mainVisible)
		}

		draw(performance.now())
		await device.queue.onSubmittedWorkDone()
		const validationError = await device.popErrorScope()
		if (validationError) throw new Error(validationError.message)

		if (!hiddenRoots.size) {
			console.warn(
				"No text could be rendered by WebGPU; keeping DOM text visible.",
				textRoots.map((root) => {
					const text = layer?.elements.get(root)
					return {
						root: root.className,
						dirty: text?.dirty,
						glyphs: text?.placed.length ?? 0,
						missing: text?.missing ?? 0,
					}
				}),
			)
			cleanup()
			return noop
		}

		uncapturedError = (event) => {
			console.error("WebGPU error; restoring DOM text.", event.error)
			cleanup()
		}
		device.addEventListener("uncapturederror", uncapturedError)

		const render = (time: number) => {
			if (disposed) return
			draw(time)
		}

		stopFrame = scheduleFrame(render)
		void device.lost.then((info) => {
			if (disposed) return
			console.error(`WebGPU device lost; restoring DOM text: ${info.message}`)
			cleanup()
		})

		return cleanup
	} catch (error) {
		cleanup()
		console.error("GPU text initialization failed; keeping DOM text visible.", error)
		return noop
	}
}
