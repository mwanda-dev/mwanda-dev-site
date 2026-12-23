import type { Font } from './font'
import { measure } from './measure'
import type { Placed } from './measure'
import { INSTANCE, ROW, shader } from './shaders'

/*
 * Every GPU-text element on the page, drawn as ONE instanced draw per face.
 *
 * Per glyph (instance buffer): pen origin, size, ink box, band table, colour,
 * element slot, reading index. Per ELEMENT (storage buffer, ROW vec4s): its
 * viewport rect, glyph count and alpha, and two vec4s of the caller's own
 * numbers for pose(). Glyphs are stored element-local, so scrolling and
 * moving only rewrite the small element rows. Fragment cost scales with the
 * screen area of text, not with how many elements there are.
 *
 * Built to hold a lot of text — measured with 150k glyphs in 1,500 elements:
 *
 * - No layout reads per frame. Each element's rect is cached in DOCUMENT
 *   space; a frame's viewport rect is that minus the scroll. The cache is
 *   read again only when something can move an element relative to the
 *   document: an element resizes, the page's own size changes (something
 *   above grew), the window resizes, a face lands — or relayout() is called.
 *   An element that moves by itself (a transform, an animation) is added
 *   with { live: true } and read every frame.
 * - Measuring is time-sliced: at most `budget` ms a frame, nearest the
 *   viewport first, so a page of 20k characters arrives over a few frames
 *   with what is on screen first, instead of one long hitch.
 * - Each element owns a range of its face's instance buffer, with headroom.
 *   A re-measure that still fits writes its range and nothing else; a new
 *   element is appended; only outgrowing the buffer repacks the face.
 *
 * Re-measured when an element's size, text or font changes — the only ways a
 * glyph can move relative to its element:
 *   - ResizeObserver on the element: a reflowed line break changes its size
 *   - MutationObserver on its subtree: new text, contenteditable typing
 *   - document.fonts loadingdone: a face swapped in changes every advance
 */

export type TextOptions = {
	/** WGSL pose(Glyph) -> Pose; default leaves every glyph where the browser put it */
	pose?: string
	/** WGSL ink(InkIn) -> Ink, per pixel; default solves the outline where it is */
	ink?: string
	/** hide the DOM copy (text-fill transparent) once the GPU copy is drawing; default true */
	hideDom?: boolean
	/** elements, max; default 256 */
	max?: number
	/** the characters pose() can swap in via Pose.glyph — a scramble's alphabet */
	pool?: string
	/**
	 * How many times a frame the text is drawn; default 1. Each pass gets its
	 * index as view.opts.y, so pose() and ink() can tell them apart — a soft,
	 * tinted halo under the sharp type, say. draw(pass, index) per pass.
	 */
	passes?: number
	/** ms of measuring per frame, at most; default 4 (at least one element always goes) */
	budget?: number
	/**
	 * Where the page's scroll comes from, css px; default the window's. A
	 * page that scrolls an element instead (a fixed scroll root on touch)
	 * hands in its scrollLeft/scrollTop: every cached rect is in that
	 * scroller's space, so a frame's rect is still cache minus scroll.
	 */
	scroll?: () => { x: number; y: number }
	/** the element whose size changing can move everything — the page's
	    content; default <html>. A scroll root's content, when the page
	    scrolls an element (on touch <html> is pinned to the viewport) */
	page?: Element
}

const windowScroll = () => ({ x: scrollX, y: scrollY })
const viewportSize = () => ({
	width: document.documentElement.clientWidth,
	height: document.documentElement.clientHeight,
})

const POOL = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789#%&*+=/<>?$@'

export type View = {
	/** draw only inside this viewport rect, css px; null = everywhere */
	clip?: [number, number, number, number] | null
	/** 0 exact area, 1 Slug */
	mode?: number
	/** handed to pose() as view.user */
	user?: [number, number, number, number]
	/** seconds */
	time: number
	/** the canvas, viewport css px: x y w h; default the viewport. Set when
	    the canvas is seated elsewhere — a taller stage inside a scroller */
	frame?: [number, number, number, number]
}

export class TextElement {
	slot: number
	/** two vec4s the caller writes for pose() — g.user0, g.user1 */
	user0 = new Float32Array(4)
	user1 = new Float32Array(4)
	/** 0..1, multiplied into every glyph */
	alpha = 1

	placed: Placed[] = []
	/** characters outside the face's subset; > 0 leaves the element to the DOM */
	missing = 0
	dirty = true

	/** the rect in document space, css px — the cache a frame's rect comes from */
	x = 0
	y = 0
	width = 0
	height = 0

	/* its range of the face's instance buffer, in glyphs; -1 before it has one */
	start = -1
	room = 0

	constructor(public el: HTMLElement, public font: Font, slot: number, public live = false, private scroll = windowScroll) {
		this.slot = slot
	}

	/** its viewport rect this frame, from the cache — no layout read */
	get top() {
		return this.y - this.scroll().y
	}

	get left() {
		return this.x - this.scroll().x
	}
}

type Face = {
	font: Font
	instances: GPUBuffer | null
	/* the CPU mirror of the instance buffer, how many glyph slots it holds,
	   and how far they are used */
	data: Float32Array<ArrayBuffer>
	capacity: number
	end: number
	/* its elements in buffer order, for a repack */
	members: TextElement[]
	full: boolean
	/* bind groups per field view, one per draw pass — a ping-ponged field
	   has two views */
	binds: Map<GPUTextureView, GPUBindGroup[]>
}

const ATTRS: GPUVertexAttribute[] = [
	{ format: 'float32x2', offset: 0, shaderLocation: 0 },
	{ format: 'float32', offset: 8, shaderLocation: 1 },
	{ format: 'float32x4', offset: 12, shaderLocation: 2 },
	{ format: 'float32x2', offset: 28, shaderLocation: 3 },
	{ format: 'float32x4', offset: 36, shaderLocation: 4 },
	{ format: 'float32', offset: 52, shaderLocation: 5 },
	{ format: 'float32', offset: 56, shaderLocation: 6 },
	{ format: 'float32x4', offset: 60, shaderLocation: 7 },
	{ format: 'float32', offset: 76, shaderLocation: 8 },
]

export class TextLayer {
	elements = new Map<HTMLElement, TextElement>()
	ready: Promise<void>

	private pipeline: GPURenderPipeline
	private layout: GPUBindGroupLayout
	private field: GPUTextureView
	private sampler: GPUSampler
	/* the view uniform, one per draw pass — they differ in opts.y only */
	private uniforms: GPUBuffer[]
	private rows: GPUBuffer
	private rowData: Float32Array<ArrayBuffer>
	private viewData = new Float32Array(20)
	private faces = new Map<Font, Face>()
	private free: number[]
	private resize: ResizeObserver
	private mutate: MutationObserver
	private hideDom: boolean
	private poolChars: string
	private budget: number
	private scroll: () => { x: number; y: number }
	/* the document-space rects need reading again */
	private stale = true
	private page: ResizeObserver
	private fontsChanged = () => this.invalidate()
	private relayoutNow = () => this.relayout()

	constructor(private device: GPUDevice, format: GPUTextureFormat, options: TextOptions = {}) {
		const max = options.max ?? 256
		this.hideDom = options.hideDom ?? true
		this.poolChars = options.pool ?? POOL
		this.budget = options.budget ?? 4
		this.scroll = options.scroll ?? windowScroll
		this.free = Array.from({ length: max }, (_, i) => max - 1 - i)

		const module = device.createShaderModule({ label: 'text', code: shader(options.pose, options.ink) })
		this.ready = module.getCompilationInfo().then((info) => {
			const errors = info.messages.filter((message) => message.type === 'error')
			if (errors.length) {
				throw new Error(errors.map((message) => message.message).join('\n'))
			}
		})

		/*
		 * An explicit layout, not 'auto': auto drops every binding the shader
		 * happens not to use, so a pose() that never reads the field would
		 * make the bind group below invalid — and an invalid bind group fails
		 * the whole command buffer, silently.
		 */
		const VF = GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT
		this.layout = device.createBindGroupLayout({
			label: 'text',
			entries: [
				{ binding: 0, visibility: VF, buffer: { type: 'uniform' } },
				{ binding: 1, visibility: VF, buffer: { type: 'read-only-storage' } },
				{ binding: 2, visibility: VF, buffer: { type: 'read-only-storage' } },
				{ binding: 3, visibility: VF, buffer: { type: 'read-only-storage' } },
				{ binding: 4, visibility: VF, texture: { sampleType: 'float' } },
				{ binding: 5, visibility: VF, sampler: { type: 'filtering' } },
			],
		})

		/* no field yet: one transparent texel */
		const blank = device.createTexture({ size: [1, 1], format: 'rgba8unorm', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST })
		device.queue.writeTexture({ texture: blank }, new Uint8Array(4), {}, [1, 1])
		this.blank = this.field = blank.createView()
		this.sampler = device.createSampler({ minFilter: 'linear', magFilter: 'linear' })

		this.pipeline = device.createRenderPipeline({
			label: 'text',
			layout: device.createPipelineLayout({ bindGroupLayouts: [this.layout] }),
			vertex: {
				module,
				entryPoint: 'vs',
				buffers: [{ arrayStride: INSTANCE * 4, stepMode: 'instance', attributes: ATTRS }],
			},
			fragment: {
				module,
				entryPoint: 'fs',
				targets: [{
					format,
					/* premultiplied over */
					blend: {
						color: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' },
						alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' },
					},
				}],
			},
			primitive: { topology: 'triangle-strip' },
		})

		this.uniforms = Array.from({ length: Math.max(1, options.passes ?? 1) }, () =>
			device.createBuffer({ size: this.viewData.byteLength, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST }))

		this.rowData = new Float32Array(max * ROW * 4)
		this.rows = device.createBuffer({ size: this.rowData.byteLength, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST })

		/* an element resizing re-measures it, and may move everything after it */
		this.resize = new ResizeObserver((entries) => {
			for (const e of entries) {
				const t = this.elements.get(e.target as HTMLElement)
				if (t) t.dirty = true
			}
			this.stale = true
		})

		/* a text change: the element it happened in, found by walking up */
		this.mutate = new MutationObserver((records) => {
			for (const r of records) {
				for (let n: Node | null = r.target; n; n = n.parentNode) {
					const t = this.elements.get(n as HTMLElement)
					if (t) {
						t.dirty = true
						break
					}
				}
			}
		})

		/* the page's own size: something grew or shrank, and whatever is
		   below it moved without resizing */
		this.page = new ResizeObserver(this.relayoutNow)
		this.page.observe(options.page ?? document.documentElement)

		addEventListener('resize', this.relayoutNow)
		document.fonts.addEventListener('loadingdone', this.fontsChanged)
	}

	/** live: read its rect every frame — for an element that moves by itself */
	add(el: HTMLElement, font: Font, { live = false } = {}) {
		const slot = this.free.pop()
		if (slot === undefined) throw new Error('TextLayer: out of element slots')

		const t = new TextElement(el, font, slot, live, this.scroll)
		this.elements.set(el, t)
		this.stale = true

		if (!this.faces.has(font)) {
			this.faces.set(font, {
				font,
				instances: null,
				data: new Float32Array(0),
				capacity: 0,
				end: 0,
				members: [],
				full: false,
				binds: new Map(),
			})
		}

		this.resize.observe(el)
		this.mutate.observe(el, {
			attributes: true,
			attributeFilter: ['aria-current', 'class', 'style'],
			characterData: true,
			childList: true,
			subtree: true,
		})

		return t
	}

	remove(el: HTMLElement) {
		const t = this.elements.get(el)
		if (!t) return

		this.resize.unobserve(el)
		this.elements.delete(el)
		this.free.push(t.slot)
		this.rowData.fill(0, t.slot * ROW * 4, (t.slot + 1) * ROW * 4)
		if (this.hideDom) el.style.removeProperty('-webkit-text-fill-color')

		/* its range becomes a hole of collapsed quads until the next repack */
		const face = this.faces.get(t.font)!
		face.members = face.members.filter((m) => m !== t)
		t.placed = []
		if (t.start >= 0) this.write(face, t)
	}

	/**
	 * The texture pose() and ink() read with fieldAt(px), laid over the
	 * viewport — a fluid's dye, a mask. Set it every frame for a ping-ponged
	 * field; null puts the transparent texel back.
	 */
	setField(view: GPUTextureView | null) {
		this.field = view ?? this.blank
	}

	private blank!: GPUTextureView

	/** re-measure everything — after a font swap or anything else global */
	invalidate() {
		for (const t of this.elements.values()) t.dirty = true
		this.stale = true
	}

	invalidateElement(el: HTMLElement) {
		const text = this.elements.get(el)
		if (text) text.dirty = true
	}

	/** read every element's document-space rect again — after anything that
	    can move elements without resizing them, the layer cannot see */
	relayout() {
		this.stale = true
	}

	/* the document-space rects, read in one pass: no writes in between, so
	   one layout for all of them */
	private readRects() {
		const { x: sx, y: sy } = this.scroll()
		for (const t of this.elements.values()) {
			const b = t.el.getBoundingClientRect()
			t.x = b.left + sx
			t.y = b.top + sy
			t.width = b.width
			t.height = b.height
		}
		this.stale = false
	}

	/**
	 * Once per frame, before draw: re-measure what changed, repack what it
	 * touched, and write every element's row from its live rect. Reads
	 * layout, so run it after the frame's scroll has been applied and before
	 * anything writes styles.
	 */
	update(view: View) {
		if (this.stale) this.readRects()
		const { width: viewportWidth, height: viewportHeight } = viewportSize()

		/*
		 * Measure what changed, nearest the viewport first, until the frame's
		 * budget is spent. What is left waits for the next frame — its DOM
		 * copy stays as it was meanwhile, so nothing goes missing.
		 */
		const dirty = [...this.elements.values()].filter((t) => t.dirty)

		if (dirty.length) {
			const away = (t: TextElement) => Math.max(0, t.top - viewportHeight, -(t.top + t.height))
			dirty.sort((a, b) => away(a) - away(b))

			const until = performance.now() + this.budget

			for (const t of dirty) {
				t.dirty = false

				const { placed, missing } = measure(t.el, t.font)
				t.placed = placed
				t.missing = missing

				/* hide the DOM copy only AFTER a successful measure, so a cold
				   font never flashes empty; a missing glyph hands it back */
				if (this.hideDom) {
					if (missing) t.el.style.removeProperty('-webkit-text-fill-color')
					else t.el.style.setProperty('-webkit-text-fill-color', 'transparent')
				}

				this.place(t)

				if (performance.now() > until) break
			}

			/* a measure can have changed an element's size in the cache */
			this.stale = true
		}

		for (const face of this.faces.values()) if (face.full) this.repack(face)

		const { x: sx, y: sy } = this.scroll()
		const r = this.rowData

		for (const t of this.elements.values()) {
			const o = t.slot * ROW * 4

			let left: number, top: number, width: number, height: number
			if (t.live) {
				/* read, and written back to the cache, so anything asking for
				   its rect (t.top, an entry check) sees where it is now */
				const b = t.el.getBoundingClientRect()
				left = b.left
				top = b.top
				width = b.width
				height = b.height
				t.x = left + sx
				t.y = top + sy
				t.width = width
				t.height = height
			} else {
				left = t.x - sx
				top = t.y - sy
				width = t.width
				height = t.height
			}

			/* off screen (with a screen of margin for poses that fly in) or
			   left to the DOM: width 0 collapses its quads */
			const on = !t.missing && top + height > -viewportHeight && top < viewportHeight * 2

			r[o] = left
			r[o + 1] = top
			r[o + 2] = on ? width : 0
			r[o + 3] = height
			r[o + 4] = t.placed.length
			r[o + 5] = t.alpha
			r.set(t.user0, o + 8)
			r.set(t.user1, o + 12)
		}

		this.device.queue.writeBuffer(this.rows, 0, r)

		const v = this.viewData
		const clip = view.clip ?? [0, 0, 0, 0]
		v.set([viewportWidth, viewportHeight, devicePixelRatio, view.time])
		v.set(clip, 4)
		v.set([view.mode ?? 0, 0, 0, 0], 8)
		v.set(view.user ?? [0, 0, 0, 0], 12)
		v.set(view.frame ?? [0, 0, viewportWidth, viewportHeight], 16)
		this.uniforms.forEach((buffer, index) => {
			v[9] = index
			this.device.queue.writeBuffer(buffer, 0, v)
		})
	}

	/*
	 * An element's glyphs into its face's buffer: in place if they still fit
	 * its range, appended if it is new and there is room, else a repack.
	 */
	private place(t: TextElement) {
		const face = this.faces.get(t.font)!
		const n = t.placed.length

		if (t.start < 0) {
			const room = headroom(n)
			if (face.end + room > face.capacity) {
				face.members.push(t)
				face.full = true
				return
			}
			t.start = face.end
			t.room = room
			face.end += room
			face.members.push(t)
		} else if (n > t.room) {
			face.full = true
			return
		}

		this.write(face, t)
	}

	/* one element's range, written straight into the mirror, and uploaded
	   unless a repack is going to upload the lot */
	private write(face: Face, t: TextElement, upload = true) {
		const d = face.data
		let o = t.start * INSTANCE

		for (const p of t.placed) {
			const g = p.glyph
			d[o] = p.x
			d[o + 1] = p.y
			d[o + 2] = p.size
			d[o + 3] = g.b[0]
			d[o + 4] = g.b[1]
			d[o + 5] = g.b[2]
			d[o + 6] = g.b[3]
			d[o + 7] = g.t
			d[o + 8] = g.k
			d[o + 9] = p.color[0]
			d[o + 10] = p.color[1]
			d[o + 11] = p.color[2]
			d[o + 12] = p.color[3]
			d[o + 13] = t.slot
			d[o + 14] = p.i
			const clip = p.clip ?? [0, 0, 0, 0]
			d[o + 15] = clip[0]
			d[o + 16] = clip[1]
			d[o + 17] = clip[2]
			d[o + 18] = clip[3]
			d[o + 19] = p.clip ? 1 : 0
			o += INSTANCE
		}

		/* the rest of its range: size 0, which the vertex stage collapses */
		const end = (t.start + t.room) * INSTANCE
		d.fill(0, o, end)

		if (upload && face.instances) this.device.queue.writeBuffer(face.instances, t.start * INSTANCE * 4, d, t.start * INSTANCE, t.room * INSTANCE)
	}

	/* the whole face again, compacted, every range with its headroom, in a
	   buffer with room to grow — the only full rewrite there is */
	private repack(face: Face) {
		face.full = false

		const total = face.members.reduce((s, t) => s + headroom(t.placed.length), 0)
		face.capacity = Math.max(1024, Math.ceil(total * 1.5))
		face.data = new Float32Array(face.capacity * INSTANCE)
		face.end = 0

		face.instances?.destroy()
		face.instances = this.device.createBuffer({ size: face.data.byteLength, usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST })

		for (const t of face.members) {
			t.start = face.end
			t.room = headroom(t.placed.length)
			face.end += t.room
			this.write(face, t, false)
		}

		this.device.queue.writeBuffer(face.instances, 0, face.data, 0, face.end * INSTANCE)
	}

	/* a face's bind group for the current field, made once per view */
	private bind(face: Face, index: number) {
		let groups = face.binds.get(this.field)
		if (!groups) {
			/* a field rebuilt at a new size leaves its old views behind */
			if (face.binds.size > 4) face.binds.clear()
			groups = []
			face.binds.set(this.field, groups)
		}

		let group = groups[index]
		if (group) return group

		group = this.device.createBindGroup({
			layout: this.layout,
			entries: [
				{ binding: 0, resource: { buffer: this.uniforms[index]! } },
				{ binding: 1, resource: { buffer: face.font.buffer } },
				{ binding: 2, resource: { buffer: this.rows } },
				{ binding: 3, resource: { buffer: face.font.pool(this.device, this.poolChars) } },
				{ binding: 4, resource: this.field },
				{ binding: 5, resource: this.sampler },
			],
		})
		groups[index] = group

		return group
	}

	/** glyphs held, all faces — off-screen elements' included, their quads collapsed */
	get glyphs() {
		let n = 0
		for (const t of this.elements.values()) n += t.placed.length
		return n
	}

	/** draw calls per frame: one per face with anything to draw */
	get draws() {
		let n = 0
		for (const face of this.faces.values()) if (face.end) n++
		return n
	}

	/** draw pass `index` (view.opts.y in the shader); 0 when there is one */
	draw(pass: GPURenderPassEncoder, index = 0) {
		pass.setPipeline(this.pipeline)

		for (const face of this.faces.values()) {
			if (!face.end || !face.instances) continue
			pass.setBindGroup(0, this.bind(face, index))
			pass.setVertexBuffer(0, face.instances)
			/* every slot in use, holes and headroom included: they collapse */
			pass.draw(4, face.end)
		}
	}

	destroy() {
		this.resize.disconnect()
		this.mutate.disconnect()
		this.page.disconnect()
		removeEventListener('resize', this.relayoutNow)
		document.fonts.removeEventListener('loadingdone', this.fontsChanged)
		for (const el of [...this.elements.keys()]) this.remove(el)
		for (const face of this.faces.values()) face.instances?.destroy()
		this.rows.destroy()
		for (const buffer of this.uniforms) buffer.destroy()
	}
}

/* a range's size for n glyphs: a quarter again and four more, so an edit
   that adds a few characters still fits where it is */
const headroom = (n: number) => n + Math.ceil(n / 4) + 4
