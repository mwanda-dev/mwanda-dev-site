/*
 * One face's outlines on the GPU: the curve table glyphs.mjs wrote, plus the
 * per-glyph index saying where each codepoint's curves and bands start.
 *
 * Loaded once per face and shared by every element set in it. The .bin IS
 * the storage buffer — `curves[texel]` in the shader — so the packing the
 * build chose is a plain array index on the GPU.
 */

export type Glyph = {
	/** first curve index, curve count */
	c: number
	n: number
	/** advance, em */
	a: number
	/** ink box, em, y up: xmin ymin xmax ymax */
	b: [number, number, number, number]
	/** band table texel, band count per axis */
	t: number
	k: number
}

type Meta = {
	curves: number
	ascent: number
	descent: number
	glyphs: Record<string, Record<string, Glyph>>
}

export class Font {
	ascent: number
	descent: number
	buffer: GPUBuffer

	private glyphs: Meta["glyphs"]
	private weights: number[]

	constructor(device: GPUDevice, public id: string, meta: Meta, data: Float32Array<ArrayBuffer>) {
		this.ascent = meta.ascent
		this.descent = meta.descent
		this.glyphs = meta.glyphs
		this.weights = Object.keys(meta.glyphs).map(Number).sort((a, b) => a - b)

		this.buffer = device.createBuffer({
			label: `font ${id}`,
			size: data.byteLength,
			usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
		})
		device.queue.writeBuffer(this.buffer, 0, data)
	}

	glyph(cp: number, weight = 400): Glyph | null {
		const closest = this.weights.reduce((best, candidate) =>
			Math.abs(candidate - weight) < Math.abs(best - weight) ? candidate : best,
		)
		return this.glyphs[closest]?.[cp] ?? null
	}

	private pools = new Map<string, GPUBuffer>()

	/**
	 * The swap pool pose() can draw instead of a glyph's own outline: two
	 * vec4s per character — ink box, then (band table, band count, 0, 0).
	 * Characters the face cannot draw are skipped. Built once per string.
	 */
	pool(device: GPUDevice, chars: string) {
		let buffer = this.pools.get(chars)
		if (buffer) return buffer

		const data: number[] = []
		for (const ch of chars) {
			const g = this.glyph(ch.codePointAt(0)!)
			if (g?.n) data.push(...g.b, g.t, g.k, 0, 0)
		}

		/* a storage binding cannot be empty: one zero entry, whose band count
		   of 0 the shader reads as no pool */
		const array = new Float32Array(data.length ? data : [0, 0, 0, 0, 0, 0, 0, 0])

		buffer = device.createBuffer({
			label: `font ${this.id} pool`,
			size: array.byteLength,
			usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
		})
		device.queue.writeBuffer(buffer, 0, array)
		this.pools.set(chars, buffer)

		return buffer
	}

	static async load(device: GPUDevice, base: string, id: string) {
		const [meta, bin] = await Promise.all([
			Font.fetch(`${base}${id}.json`).then((r) => r.json() as Promise<Meta>),
			Font.fetch(`${base}${id}.bin`).then((r) => r.arrayBuffer()),
		])

		return new Font(device, id, meta, new Float32Array(bin))
	}

	private static async fetch(url: string) {
		const response = await fetch(url)
		if (!response.ok) {
			throw new Error(`Could not load GPU glyph data (${response.status}): ${url}`)
		}
		return response
	}
}
