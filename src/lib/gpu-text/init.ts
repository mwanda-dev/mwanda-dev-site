import { Font } from "./font"
import { TextLayer } from "./layer"
import { lensInk, lensPose } from "./shaders"

const noop = () => {}
type FrameScheduler = (render: (time: number) => void) => () => void
const LENS_RADIUS = 176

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
			".preloader, .page-shell, .site-footer-reveal, .live-clock",
		),
	)
	const preloaderRoot = textRoots.find((root) => root.matches(".preloader"))
	const pageRoot = textRoots.find((root) => root.matches(".page-shell"))
	const footerRoot = textRoots.find((root) => root.matches(".site-footer-reveal"))
	const footerClockRoot = textRoots.find((root) => root.matches(".live-clock-footer"))
	const lens = {
		x: 0,
		y: 0,
		targetX: 0,
		targetY: 0,
		strength: 0,
		targetStrength: 0,
		footerStrength: 0,
		targetFooterStrength: 0,
	}
	const textNodeAtPoint = (x: number, y: number) =>
		document.caretPositionFromPoint?.(x, y)?.offsetNode ??
		document.caretRangeFromPoint?.(x, y)?.startContainer ??
		null
	const onPointerMove = (event: PointerEvent) => {
		lens.targetX = event.clientX
		lens.targetY = event.clientY

		if (event.pointerType === "touch") {
			lens.targetStrength = 0
			lens.targetFooterStrength = 0
			return
		}

		const root =
			event.target instanceof Element
				? event.target.closest(".page-shell, .site-footer-reveal")
				: null
		const node = textNodeAtPoint(event.clientX, event.clientY)
		const overText = root && node?.nodeType === Node.TEXT_NODE && root.contains(node)
		lens.targetStrength = overText ? 1 : 0
		lens.targetFooterStrength =
			root?.matches(".site-footer-reveal") && overText ? 1 : 0
	}
	const onPointerOut = (event: PointerEvent) => {
		if (event.relatedTarget === null) {
			lens.targetStrength = 0
			lens.targetFooterStrength = 0
		}
	}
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
	const invalidateClockText = () => {
		for (const root of textRoots) {
			if (root.matches(".live-clock")) layer?.invalidateElement(root)
		}
	}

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
		document.removeEventListener("pointermove", onPointerMove)
		document.removeEventListener("pointerout", onPointerOut)
		document.removeEventListener("gpu-text-clock-frame", invalidateClockText)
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
			pose: lensPose,
			ink: lensInk,
			hideDom: false,
			max: textRoots.length + 1,
		})
		await layer.ready
		textRoots.forEach((root) =>
			layer!.add(
				root,
				font,
				{
					live: root.matches(
						".preloader, .site-footer-reveal, .live-clock-footer",
					),
				},
			),
		)
		document.addEventListener("gpu-text-clock-frame", invalidateClockText)
		document.addEventListener("pointermove", onPointerMove, { passive: true })
		document.addEventListener("pointerout", onPointerOut, { passive: true })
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
			const bounds = canvas.getBoundingClientRect()
			const frameWidth = Math.max(bounds.width, 1)
			const frameHeight = Math.max(bounds.height, 1)
			const width = Math.max(1, Math.round(frameWidth * dpr))
			const height = Math.max(1, Math.round(frameHeight * dpr))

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

			lens.x += (lens.targetX - lens.x) * 0.18
			lens.y += (lens.targetY - lens.y) * 0.18
			lens.strength += (lens.targetStrength - lens.strength) * 0.18
			lens.footerStrength +=
				(lens.targetFooterStrength - lens.footerStrength) * 0.18
			const lensData = [lens.x, lens.y, LENS_RADIUS, lens.strength]
			for (const text of layer!.elements.values()) {
				text.user0.set(lensData)
			}
			const footerText = footerRoot && layer!.elements.get(footerRoot)
			const footerClockText =
				footerClockRoot && layer!.elements.get(footerClockRoot)
			const footerLensData = [
				lens.x,
				lens.y,
				LENS_RADIUS,
				lens.footerStrength,
			]
			footerText?.user0.set(footerLensData)
			footerClockText?.user0.set(footerLensData)

			const pageText = pageRoot && layer!.elements.get(pageRoot)
			if (pageText) {
				const revealTop = pageText.top + pageText.height
				footerText?.user1.set([revealTop, 1, 0, 0])
				footerClockText?.user1.set([revealTop, 1, 0, 0])
			}

			layer!.update({
				time: time / 1000,
				frame: [bounds.left, bounds.top, frameWidth, frameHeight],
			})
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
