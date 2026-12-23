import { spawnSync } from "node:child_process"
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { join, resolve } from "node:path"
import { tmpdir } from "node:os"
import { fileURLToPath } from "node:url"
import opentype from "opentype.js"
import { build } from "./glyphs.mjs"

const root = resolve(fileURLToPath(new URL("..", import.meta.url)))
const source = join(root, "static/assets/OverusedGroteskRoman-VF.ttf")
const output = join(root, "static/glyphs")
const python = process.env.PYTHON ?? "python3"
const weights = [300, 400, 500]
const temporary = mkdtempSync(join(tmpdir(), "mwanda-gpu-glyphs-"))

try {
	const variants = []

	for (const weight of weights) {
		const instancePath = join(temporary, `overused-${weight}.ttf`)
		const result = spawnSync(
			python,
			[
				"-m",
				"fontTools.varLib.instancer",
				source,
				`wght=${weight}`,
				"-o",
				instancePath,
			],
			{ encoding: "utf8" },
		)

		if (result.error) throw result.error
		if (result.status !== 0) {
			throw new Error(
				`Could not instance Overused Grotesk at weight ${weight}:\n${result.stderr}`,
			)
		}

		const buffer = readFileSync(instancePath)
		const font = opentype.parse(
			buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength),
		)
		variants.push({ weight, ...build(font) })
	}

	/* The shader addresses curves from offset zero, so pack all outlines first. */
	const curveTexels = variants.reduce(
		(total, variant) => total + variant.meta.curves * 2,
		0,
	)
	const bandTexels = variants.reduce(
		(total, variant) =>
			total + variant.data.length / 4 - variant.meta.curves * 2,
		0,
	)
	const combined = new Float32Array((curveTexels + bandTexels) * 4)
	const glyphs = {}
	let curveOffset = 0
	let bandTexelOffset = curveTexels
	let curveFloatOffset = 0
	let bandFloatOffset = curveTexels * 4

	for (const variant of variants) {
		const data = variant.data
		const localCurveTexels = variant.meta.curves * 2
		const localCurveFloats = localCurveTexels * 4
		const localBandTexels = data.length / 4 - localCurveTexels
		const bandStart = bandTexelOffset

		combined.set(data.subarray(0, localCurveFloats), curveFloatOffset)
		for (const glyph of new Set(Object.values(variant.meta.glyphs))) {
			const table = glyph.t

			for (let band = 0; band < glyph.k * 2; band++) {
				const header = (table + band) * 4
				const listOffset = data[header]
				const listCount = data[header + 1]

				data[header] = bandStart + listOffset - localCurveTexels

				for (let index = 0; index < listCount; index++) {
					const listTexel = listOffset + Math.floor(index / 4)
					const curveIndex = listTexel * 4 + (index % 4)
					data[curveIndex] += curveOffset
				}
			}

			glyph.t = bandStart + glyph.t - localCurveTexels
			glyph.c += curveOffset
		}

		glyphs[variant.weight] = variant.meta.glyphs
		combined.set(data.subarray(localCurveFloats), bandFloatOffset)
		curveFloatOffset += localCurveFloats
		bandFloatOffset += localBandTexels * 4
		bandTexelOffset += localBandTexels
		curveOffset += variant.meta.curves
	}

	for (const [weight, entries] of Object.entries(glyphs)) {
		const checked = new Set()
		for (const [codepoint, glyph] of Object.entries(entries)) {
			if (!glyph.n || checked.has(glyph)) continue
			checked.add(glyph)

			if (
				glyph.c < 0 ||
				glyph.c + glyph.n > curveOffset ||
				glyph.t < curveTexels ||
				glyph.t + glyph.k * 2 > combined.length / 4
			) {
				throw new Error(`Invalid glyph offsets for ${codepoint} at weight ${weight}`)
			}

			let xmin = Infinity, ymin = Infinity, xmax = -Infinity, ymax = -Infinity
			for (let curve = glyph.c; curve < glyph.c + glyph.n; curve++) {
				const offset = curve * 8
				for (const point of [0, 2, 4]) {
					xmin = Math.min(xmin, combined[offset + point])
					xmax = Math.max(xmax, combined[offset + point])
					ymin = Math.min(ymin, combined[offset + point + 1])
					ymax = Math.max(ymax, combined[offset + point + 1])
				}
			}

			if (
				[xmin, ymin, xmax, ymax].some(
					(value, index) => Math.abs(value - glyph.b[index]) > 1e-5,
				)
			) {
				throw new Error(`Glyph curve data is misplaced for ${codepoint} at weight ${weight}`)
			}

			for (let band = 0; band < glyph.k * 2; band++) {
				const header = (glyph.t + band) * 4
				const listOffset = combined[header]
				const listCount = combined[header + 1]
				if (
					listOffset < curveTexels ||
					listOffset + Math.ceil(listCount / 4) > combined.length / 4
				) {
					throw new Error(`Invalid band table for ${codepoint} at weight ${weight}`)
				}

				for (let index = 0; index < listCount; index++) {
					const curve = combined[listOffset * 4 + index]
					if (curve < glyph.c || curve >= glyph.c + glyph.n) {
						throw new Error(`Invalid band curve for ${codepoint} at weight ${weight}`)
					}
				}
			}
		}
	}

	const metadata = {
		curves: curveOffset,
		ascent: variants[0].meta.ascent,
		descent: variants[0].meta.descent,
		glyphs,
	}

	mkdirSync(output, { recursive: true })
	writeFileSync(join(output, "overused.json"), JSON.stringify(metadata))
	writeFileSync(join(output, "overused.bin"), Buffer.from(combined.buffer))

	console.log(
		`Overused Grotesk: ${weights.join(", ")} weights, ${curveOffset} curves, ${(combined.byteLength / 1024).toFixed(0)} KB`,
	)
} finally {
	rmSync(temporary, { recursive: true, force: true })
}
