import type { Font, Glyph } from './font'

/*
 * Where the browser put every glyph of an element, read back from the DOM.
 *
 * This is the whole premise: the browser does the layout — line breaking,
 * kerning, tracking, a <sup> at a smaller size — and the GPU only
 * rasterises. Nothing here computes a position; it asks for each character's
 * rect with a Range and copies it. A Range leaves the DOM as it found it,
 * which is why it beats wrapping every character in a span: no mutation, no
 * kerning lost across span boundaries, no hydration diff, and it keeps
 * working inside contenteditable.
 *
 * A text Range's rect is the font's CONTENT box — exactly ascent + descent
 * tall at that size, whatever the line-height. So the baseline sits at
 * rect.top + ascent·size, with the metrics the build wrote for the face.
 * rect.left is the pen position; letter-spacing is added after the glyph.
 *
 * Everything is relative to the element's own rect, so the result stays
 * valid while the element moves and only has to be redone when its size,
 * its text or its font changes.
 */

export type Placed = {
	glyph: Glyph
	/** pen origin, px from the element's top-left */
	x: number
	y: number
	/** font size, px */
	size: number
	/** reading order, for staggered effects */
	i: number
	/** the text's colour + alpha, 0..1, read per parent so a <span> can recolour */
	color: [number, number, number, number]
	/** clipping box, px from the element's top-left */
	clip: [number, number, number, number] | null
}

type Style = {
	size: number
	weight: number
	color: Placed['color']
	upper: boolean
	visible: boolean
}

/* rgb()/rgba() as the computed style reports it; anything else is opaque white */
const parseColor = (css: string): Placed['color'] => {
	const m = css.match(/rgba?\(([^)]+)\)/)
	if (!m) return [1, 1, 1, 1]
	const [r, g, b, a = '1'] = m[1]!.split(/[\s,/]+/).filter(Boolean)
	return [Number(r) / 255, Number(g) / 255, Number(b) / 255, Number(a)]
}

const isSpace = (cp: number) => cp <= 0x20 || cp === 0xa0

export function measure(el: HTMLElement, font: Font): { placed: Placed[]; missing: number } {
	const out: Placed[] = []
	let missing = 0

	const base = el.getBoundingClientRect()
	const styles = new Map<Element, Style>()
	const opacities = new Map<Element, number>()
	const visibility = new Map<Element, boolean>()
	const clipBoxes = new Map<Element, [number, number, number, number] | null>()
	const range = document.createRange()

	const isVisible = (parent: Element) => {
		for (let element: Element | null = parent; element; element = element.parentElement) {
			let visible = visibility.get(element)
			if (visible === undefined) {
				const style = getComputedStyle(element)
				visible = style.display !== 'none' && style.visibility !== 'hidden' && style.visibility !== 'collapse'
				visibility.set(element, visible)
			}
			if (!visible) return false
			if (element === el) break
		}
		return true
	}

	const opacityOf = (parent: Element) => {
		let opacity = 1
		for (let element: Element | null = parent; element; element = element.parentElement) {
			let value = opacities.get(element)
			if (value === undefined) {
				value = Number.parseFloat(getComputedStyle(element).opacity)
				if (!Number.isFinite(value)) value = 1
				opacities.set(element, value)
			}
			opacity *= value
		}
		return opacity
	}

	const clipOf = (element: Element): [number, number, number, number] | null => {
		if (clipBoxes.has(element)) return clipBoxes.get(element) ?? null

		const parent = element === el ? null : element.parentElement
		const inherited = parent ? clipOf(parent) : null
		const clip: [number, number, number, number] = inherited
			? [...inherited]
			: [-1e9, -1e9, 1e9, 1e9]
		let clipped = inherited !== null
		const style = getComputedStyle(element)
		const clipsX = ["hidden", "clip", "scroll", "auto"].includes(style.overflowX)
		const clipsY = ["hidden", "clip", "scroll", "auto"].includes(style.overflowY)

		if (clipsX || clipsY) {
			const rect = element.getBoundingClientRect()
			const left = rect.left - base.left + (parseFloat(style.borderLeftWidth) || 0)
			const top = rect.top - base.top + (parseFloat(style.borderTopWidth) || 0)
			const right = rect.right - base.left - (parseFloat(style.borderRightWidth) || 0)
			const bottom = rect.bottom - base.top - (parseFloat(style.borderBottomWidth) || 0)

			if (clipsX) {
				clip[0] = Math.max(clip[0], left)
				clip[2] = Math.min(clip[2], right)
			}
			if (clipsY) {
				clip[1] = Math.max(clip[1], top)
				clip[3] = Math.min(clip[3], bottom)
			}
			clipped = true
		}

		const result = clipped ? clip : null
		clipBoxes.set(element, result)
		return result
	}

	/* one flush: each distinct parent's size and colour read once */
	const styleOf = (parent: Element) => {
		let s = styles.get(parent)
		if (!s) {
			const cs = getComputedStyle(parent)
			s = {
				size: parseFloat(cs.fontSize),
				weight: parseFloat(cs.fontWeight) || 400,
				color: parseColor(cs.color),
				/* text-transform is paint, not content — the DOM keeps the
				   authored characters while the browser lays out the
				   transformed ones */
				upper: cs.textTransform === 'uppercase',
				visible: isVisible(parent),
			}
			s.color[3] *= opacityOf(parent)
			styles.set(parent, s)
		}
		return s
	}

	const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
	let i = 0

	for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
		const parent = node.parentElement
		if (!parent) continue
		const excludedRoot = parent.closest('[data-gpu-text-ignore]')
		if (excludedRoot && excludedRoot !== el) continue

		const { size, weight, color, upper, visible } = styleOf(parent)
		if (!visible) continue
		const text = node.data

		for (let k = 0; k < text.length; k++) {
			let cp = text.codePointAt(k)!
			/* astral codepoints occupy two UTF-16 units */
			const len = cp > 0xffff ? 2 : 1
			const at = k
			k += len - 1

			if (isSpace(cp)) continue

			if (upper) cp = String.fromCodePoint(cp).toUpperCase().codePointAt(0) ?? cp

			/* outside the subset — counted, so the caller can leave the whole
			   element to the DOM rather than draw it with holes */
			const glyph = font.glyph(cp, weight)
			if (!glyph || !glyph.n) {
				missing++
				i++
				continue
			}

			range.setStart(node, at)
			range.setEnd(node, at + len)

			/* a character split across a line break has two rects; the first
			   is where its ink starts */
			const r = range.getClientRects()[0]
			if (!r) continue

			out.push({
				glyph,
				x: r.left - base.left,
				y: r.top - base.top + Math.round(font.ascent * size),
				size,
				i: i++,
				color,
				clip: clipOf(parent),
			})
		}
	}

	range.detach()

	return { placed: out, missing }
}
