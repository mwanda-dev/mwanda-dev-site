---
name: dom-gpu-text
description: GPU text that follows the DOM — the browser lays text out, the GPU draws each glyph straight from the font's quadratic Bézier outlines, per pixel, with exact-area coverage (or Slug's two rays for comparison). Covers the build step (font → curve buffer + band index), reading glyph positions back from the DOM with Ranges, one instanced draw per face, the WGSL coverage shader, and per-glyph effects via a pose() function that stay sharp mid-flight. Use when putting text into a WebGPU/WebGL layer over a normal page — reveals per glyph or line, scroll-velocity effects, text under a GL object, display type that must stay crisp at any size or angle — or when asked about Slug, GPU font rendering from outlines, "exact area" coverage, or DOM-synced GL text.
---

# DOM-synced GPU text

A reference, not a library. The files in `reference/` are a complete, small
working implementation (WebGPU, framework-free, ~1100 lines) to read, copy
and bend to the project in front of you. Nothing here needs a package.

The question is never "can the GPU draw text" but **who does the layout**.
The browser owns line breaking, kerning, tracking, fallback fonts,
`<sup>`, wrapping on resize. Nothing re-implements that to the pixel, and a
one-pixel drift from a DOM copy reads as a bug. So:

- the DOM element keeps its markup and styles and stays in the document —
  selection, find-in-page, screen readers, SEO all untouched;
- its glyph positions are **read back**, never computed;
- only the **paint** moves to the GPU.

## Pick the approach first

**canvas2D texture** (`fillText` into a canvas, upload, draw as a plane) is
right when the text is small in quantity, fixed in device pixels, animated as
a whole block, or needs browser-exact rasterising (emoji, fallback fonts,
complex scripts). It re-rasterises and re-uploads on every resize or DPR
change, blurs when drawn larger than baked, and a page of display copy turns
into tens of MB of RGBA.

**Outlines on the GPU** (this skill) is right for display copy, fluid type,
per-glyph or per-line effects, and text that must sit *under* a GL object (a
DOM element can never be under the canvas). Cost model is the opposite:
~270KB of curve data per face shared by every element, zero uploads after
load, zero CPU rasterising, ~1–1.5ms GPU for a page of copy at 2625×1750.
Fragment cost scales with the screen area of text, not element count.

## The data flow

1. **Build** — `reference/glyphs.mjs` (Node, opentype.js as a devDependency).
   Run once per face: `node glyphs.mjs Face-500.woff public/glyphs face-500`.
2. **Load** — `reference/font.ts`: fetch `{id}.json` + `{id}.bin`, the bin
   becomes a storage buffer as-is.
3. **Measure** — `reference/measure.ts`: one Range per character, read back.
4. **Layer** — `reference/layer.ts`: one instanced draw per face, one row of
   state per element, re-measure on the events that can move a glyph.
5. **Coverage** — `reference/shaders.ts`: the fragment stage solves the
   outline per pixel; effects come in through `pose()`.

### 1. Build

Per glyph: every contour as quadratic Béziers in em units, y up, origin on
the baseline at the pen. Lines are stored as degenerate quadratics (control
point at the midpoint), so the shader has one curve type. CFF cubics are
split at t = .5 and each half gets the quadratic with control point
`(3(c1 + c2) − c0 − c3) / 4` — two per cubic is well under a font unit of
error at text sizes. (Using that formula on the *whole* cubic puts the
control point outside the curve: every round letter gets bulging, squared-off
corners.)

Then the **band index** — the one idea taken whole from Slug: cut the
glyph's ink box into up to 16 horizontal bands (≈ one per six curves), list
the curves whose control polygon crosses each band, and sort each list by the
curve's rightmost x **descending**. The shader walks in +x from the pixel, so
the first curve lying wholly left of the pixel ends the loop. Naive
every-curve loop ≈ 10ms; bands + early break ≈ 1–1.5ms. Vertical bands
(sorted by top y) are written too; only Slug's second ray reads them.

Packing, as vec4 texels: curve *i* is texels `2i` `(x0 y0 x1 y1)` and `2i+1`
`(x2 y2 0 0)`; then per glyph, one header texel per band `(offset, count)`
pointing at runs of texels holding four curve indices each. The JSON keeps
per codepoint `{ c, n, a, b, t, k }` — first curve, count, advance, ink box,
band-table texel, band count — plus the face's hhea ascent/descent.

- opentype.js cannot read **woff2** (no Brotli). Point the build at the
  woff/ttf/otf beside it; the browser still downloads the woff2.
- Subset to the ranges the copy uses (Latin ≈ 200 glyphs). A character
  outside the subset must send its whole element back to the DOM, not draw
  with a hole.
- **Licensing:** the .bin is the face's outlines in an open format, served
  publicly. Fine for OFL faces. For a commercial face that is a heavier
  redistribution than the woff2 its licence covers — say so to the user.

### 2–3. Measure: read the browser's layout back

```ts
range.setStart(textNode, k); range.setEnd(textNode, k + len)
const r = range.getClientRects()[0]          // [0]: a char split by a break has two
x = r.left - el.left                         // pen position
y = r.top - el.top + round(ascent * fontSize) // baseline
```

- A text Range's rect is the font's **content box** — exactly
  (ascent + descent) × size tall, whatever the line-height — so the baseline
  is its top plus the hhea ascent. Letter-spacing is added *after* a glyph,
  so `rect.left` stays the pen.
- Ranges, not span-wrapping: no DOM mutation, no kerning lost across span
  boundaries, no hydration diff, and it keeps working in contenteditable.
- Store positions **element-local**. Then scrolling and moving cost nothing;
  only re-measure when the element's size, text or font changes.
- `text-transform` is paint: the DOM holds the authored characters while the
  browser draws the transformed ones. Map the codepoint before the lookup.
- Read font-size and colour from computed style once per parent per measure,
  never per frame.
- Wait for `document.fonts.ready` (capped) before the first measure — a
  measure against the fallback face gives the fallback's positions.

### 4. Layer

- One interleaved instance buffer per face, `stepMode: 'instance'`, one quad
  per glyph from `vertex_index` (`triangle-strip`, 4 verts): pen origin,
  size, ink box, band table, colour, element slot, reading index.
- Per-*element* state in a storage buffer, a few vec4s per element: its
  viewport rect (from `getBoundingClientRect` every frame), count, alpha,
  and the caller's own numbers for effects. Scrolling rewrites only these.
- Vertex goes element px → viewport px → clip space directly. No camera.
- **Rects are cached in document space**, not read per frame: a frame's
  rect is the cached one minus the scroll. Read again only when something
  can move an element relative to the document — it resizes, the page's own
  size changes (a ResizeObserver on `<html>`), the window resizes, a face
  lands, or `relayout()`. Elements that move by themselves are added with
  `{ live: true }` and read every frame.
- **Measuring is time-sliced**, `budget` ms a frame (default 4), nearest the
  viewport first. The DOM copy stays until its element is measured, so a
  slow first pass never shows a hole.
- **Each element owns a range of its face's buffer, with headroom** (a
  quarter again, plus four). A re-measure that fits writes only its range;
  a new element appends; only outgrowing the buffer repacks the face. Unused
  slots are zero-size instances the vertex stage collapses.
- An element off screen, retired or left to the DOM gets width 0 and its
  quads collapse.
- Re-measure triggers, and why each: **ResizeObserver** on the element (a
  reflowed line break changes its size), **MutationObserver** on its subtree
  (new text, typing), **`document.fonts` `loadingdone`** (a face swapped in
  moves every advance — "a hard refresh fixes it" is this bug).
- Hide the DOM copy with `-webkit-text-fill-color: transparent` **after** the
  first successful measure, so a cold font never flashes empty. `color`
  stays, so `currentColor` and the GL copy's colour still read from it.
- Premultiplied output, blend `one / one-minus-src-alpha`, canvas
  `alphaMode: 'premultiplied'`.

### 5. Coverage

`fwidth`-style footprint first: pixels per em from the derivatives, which
already carry DPR, zoom, scale and rotation —

```wgsl
let ex = length(vec2f(dpdx(in.em.x), dpdy(in.em.x)));   // em per pixel
let ppx = 1.0 / (ex * foot);                             // pixels per em
```

**Exact area (default).** For each curve in the pixel's band: flatten into
1–32 segments by its on-screen second difference
(`n = ceil(sqrt(|p0 − 2p1 + p2| / 2))` — chord error is |p0 − 2p1 + p2| /
8n², so this holds it under a quarter pixel; text sizes need a few, a glyph
zoomed to thousands of px/em needs the cap, and a cap of 8 shows facets past
~10×), clip each segment to the pixel's
row, and integrate the clamped horizontal coverage in closed form with the
antiderivative of `clamp(u, 0, 1)`:

```
F(u) = 0           u < 0
     = u² / 2      0 ≤ u < 1
     = u − 1/2     u ≥ 1
segment a→b over the slice: (F(u1) − F(u0)) / (u1 − u0) · Δy
```

summed with the sign of each segment's direction; `abs` of the total is the
coverage. That is a true box filter on both axes, no root solving, one pass.

**Slug (comparison mode).** Two rays from the pixel centre, +x and +y; the
`0x2E74` table picks which quadratic roots are real crossings from which side
of the ray the three control points lie; each crossing's distance, clamped to
the pixel, is that ray's coverage; the result is the mean of the two. Same
cost. Each ray only measures its own axis, so where an edge runs nearly
parallel to one ray (the top of an o, a crossbar, a flat serif) the mean is
carried by the other ray alone and the edge goes soft. Keep it switchable;
it is the honest way to show why exact area is the default.

**Integrate every band the pixel touches, not the one its centre is in.**
Band membership is decided for a point but coverage is over a pixel; a curve
lying wholly in the next band but within half a pixel of the boundary is
otherwise never visited — a one-pixel row short, straight across the glyph,
worst at the flat top of a bowl. Assemble the pixel from each band it
overlaps, each integrated over only its own slice (`y0..y1`), so a curve
listed in two bands is counted once in each over disjoint ranges. Open the
first and last slice out to the pixel edge or the AA pad loses its edge.

### Effects: pose()

Effects are one WGSL function the caller supplies to `shader(pose)`:

```wgsl
fn pose(g: Glyph) -> Pose   // g: index, count, size, origin, center, rect, seed, user0, user1
// Pose: offset (px), scale, rotate (rad, about the ink centre), alpha, soft (css px),
//       glyph (-1 own outline; 0+ = pool[glyph % size], centred on the own ink),
//       tint (rgb, amount — mixed into the glyph's own colour),
//       reach (vec2, em of quad padding for ink(), x and y apart), fx, fx2 (handed to ink())
// alpha 0 collapses the quad in the vertex stage — hidden glyphs cost no fragments
//       unclip (1: draw outside view.clip — one element that ignores a split or mask)
// start from rest(): `var p = rest();` — the identity, so new fields never break a pose
```

The quad is built around whatever pose comes out and the outline is solved
there, so a glyph mid-flight is exactly as sharp as one at rest — no texture
to stretch. `soft` widens the coverage footprint: exact area over a
`(1 + soft)`-pixel footprint *is* the outline box-blurred by that much, in
the same pass, with no second texture. The vertex stage pads the quad by half
of it so the blur has room.

`glyph` swaps the outline itself: the layer uploads a **pool** per face
(`TextLayer({ pool: 'ABC…0123#%&' })`, two vec4s per character — ink box,
band table) and the vertex stage draws the chosen pool glyph instead,
centred on the real one's ink. A scramble is then a hash of
`floor(time × rate)` per glyph until the glyph locks — no instance buffer
rewrite, no CPU per frame. Keep pool characters in the face's subset; an
empty pool is a no-op.

### Warps: ink()

The second hook runs per **pixel**, in the fragment stage, before the
outline is solved:

```wgsl
fn ink(i: InkIn) -> Ink     // i: em (y up), px + center (viewport css px), size, bbox, fx, fx2
// Ink: em (where to solve the outline), alpha, tint (rgb, amount),
//      edge (0..1: the glyph becomes its own outline, interior hollow),
//      foot (css px of extra footprint here: the outline's thickness, or a local blur)
```

Returning a moved `em` bends the letterform itself: a wave inside a glyph,
a lens, a ripple running across a whole paragraph in viewport space (use
`i.px`, convert a px displacement to em with `/ i.size` and flip y). This is
the effect a texture cannot do: the footprint is taken from the derivatives
of the WARPED point, so however hard an edge is bent it stays exactly
antialiased, at any size. `alpha` per pixel gives fills and wipes (a level
rising through the glyph, a ring sweeping out); `tint` colours an edge or a
front.

- `edge` is free: coverage passes through ½ exactly on the curve, so
  `1 − |2·cov − 1|` is the outline, as thick as the footprint (`foot`).
  Driven by a field — a cursor's fluid — it is an X-ray: the type goes
  hollow to its vectors where the ink lies and closes as it drains.
- `pose()` feeds it through `Pose.fx` / `Pose.fx2` (flat per glyph): a
  progress, a seed, an origin in viewport px.
- `pose()` must set `Pose.reach` (em) to how far the warp can pull ink
  from, or the quad clips it. Drop it back to 0 once the effect is over —
  padding costs fragments.
- No derivatives and no `discard` inside `ink()`; branches are fine.
- A screen-space warp shared by many glyphs (a shockwave from one point)
  reads as one wave across the text because every pixel asks the same
  field. Per-glyph warps (in `i.em`) read as each letter moving on its own.

### Fields: fieldAt()

`layer.setField(view)` lays any texture over the viewport for `pose()` and
`ink()` to read with `fieldAt(px)` (viewport css px, explicit level, so it
is legal in the vertex stage and costs no derivatives). A pointer fluid's
dye is the obvious one: each glyph reads it at its own centre in `pose()`
and scrambles, tints or lifts where the ink lies, and settles as it drains.
A mask, a video or a noise field work the same. Call it every frame for a
ping-ponged texture; the layer keeps a bind group per view. Unset, it is one
transparent texel.

### Passes: bloom for free

`new TextLayer(device, format, { passes: 2 })` and `layer.draw(pass, i)`
per pass draw the same glyphs again with `view.opts.y = i`. The useful one:
pass 0 returns the glyph with a big `soft` (say a fifth of its size), low
alpha and an accent `tint`, and pass 1 draws it sharp on top. Exact-area
coverage over a wide footprint is a box blur, so pass 0 is a phosphor halo,
a real bloom, with no render target, no blur chain and no second texture.
Each pass has its own small uniform buffer; nothing else is duplicated.
Keep the halo to display type: a wide footprint makes every pixel walk
several bands, and on body copy it doubles the fragments for a glow nobody
sees. Return alpha 0 from pass 0 elsewhere and those quads collapse.

**Zoom is a pose.** Scale every glyph of an element by `s` about one point
`O`: each glyph's `scale = s` and `offset = (center − O)·(s − 1)`. No
re-measure, no re-layout; at 60× the outline is still solved per pixel and a
curve thousands of pixels long keeps a one-pixel antialiased edge — the
thing a bitmap or an SDF atlas cannot do.

Drive time-based effects from a start time in the element's user row and
`view.time`, eased in the shader; drive scroll and pointer effects from
`view.user`. Every effect must **return to the identity at rest**, or the GL
copy stops landing on the DOM's layout.

## Rules that held

- **Derivatives before anything conditional.** WGSL requires `dpdx`/`dpdy` in
  uniform control flow; a `discard` or branch before them makes the pipeline
  invalid, which does not throw — validation drops the frame's command
  buffer and every glyph silently stops drawing. In GLSL the rule is "before
  any discard", same fix.
- **Band index through i32 before clamping.** A fragment in the AA pad
  computes a *negative* band fraction, and f32 → u32 of a negative is
  undefined in WGSL (GLSL happened to give 0).
- **WGSL reserved words**: `meta` among many others
  fails compilation with a terse error. Read
  `getCompilationInfo()` when a pipeline comes back invalid.
- **Same frame as the scroll.** A fixed canvas over a natively scrolled page
  draws a frame late, because the compositor scrolls without the main
  thread. Drive wheel scroll from JS in the same rAF the layer draws in
  (Lenis, @alpacka/scroll's `smooth()`, or your own) and the copies stay
  locked. Keys, scrollbar and touch still scroll on the compositor and can
  trail by a frame; on touch, either seat the canvas inside the scrolled
  content or accept it.
- **Ship a compare overlay.** DOM copy coloured red by
  `-webkit-text-fill-color` (computed `color` untouched, so the GL copy keeps
  its ink), GL copy on top at ~60% opacity, effects at rest: aligned text
  reads one even colour, drift shows as a red or white fringe on one side. It
  is the only honest test of the measure step. `mix-blend-mode: difference`
  on a WebGPU canvas is not reliably honoured — don't build the check on it.
- **Verify the baseline against ink, not metrics.** Some faces ship a bad
  `sCapHeight`/`sTypoAscender`; the hhea ascent is what the browser's content
  box uses.
- **Fragments are the budget; spend none on what does not show.** Measured
  on a 6,000-glyph reveal at 120Hz: with glyphs that had not started yet
  still rasterising at alpha 0, padding on both axes for a sideways-only
  glitch, and a halo pass on 12px copy, the slowest 5% of frames took
  16.7ms. Collapsing alpha-0 quads in the vertex stage, padding only x, and
  keeping the halo for display type brought every frame under 9.5ms.
- **It scales with what is on screen, if the CPU stays out of the way.**
  Measured at 1440×900, 120Hz: 149k glyphs in 1,558 elements plus 606 boxes
  hold 120fps idle, scrolling and dragging (CPU per frame 0.8 / 0.8 /
  1.1ms), load arrives in ~16 frames of at most 12.6ms. Before the caching
  above the same page took 2.2ms idle, 5.1ms scrolling and one 166ms load
  frame. The GPU never was the limit: off-screen quads collapse.
- **On touch, scroll an element, not the window, and seat the canvas in
  it.** A fixed canvas over a compositor-scrolled page draws from a scroll
  a frame old, and a collapsing URL bar resizes the viewport mid-fling. Use
  a fixed `.scroll-root` (`overflow-y: auto`, `overscroll-behavior: none`,
  inset and padded by a quarter viewport top and bottom), put the canvas
  inside its content as a stage a viewport and two pads tall, re-seat it
  each frame to `clamp(scrollTop − pad, 0, contentHeight − stage)`, and
  hand the layer `scroll: () => ({ x: 0, y: root.scrollTop })`, `page:
  content` and `frame: [0, stageTop − scrollTop, w, stageHeight]` — the
  shaders map viewport px through `frame`, so nothing else changes.
- **Never put a per-frame custom property on `:root`.** Custom properties
  inherit, so writing one on the root restyles every element on the page —
  with a big page behind the canvas, that cost 4ms a scrolled frame. Write it
  on the few elements that use it, and register it with `@property …
  inherits: false` so their subtrees are not restyled either.
- **Explicit bind-group layout, never `'auto'`.** Auto drops every binding
  the shader happens not to use, so a `pose()` that never reads the field
  makes the bind group invalid — and an invalid bind group fails the whole
  command buffer without throwing.
- **Hide a DOM region with a mask, not a clip-path, if it must stay live.**
  A clip-path also cuts hit-testing: hover, clicks, selection and caret
  placement die in the clipped area, while the GL copy keeps drawing it. A
  `mask-image` hides the pixels and leaves the element interactive.
  (`-webkit-text-fill-color: transparent` on the text itself does too.)
- **IntersectionObserver honours ancestor clips.** If the page is
  clip-pathed (a before/after seam, a wipe), an element entirely inside the
  clipped-away area never intersects and never reveals. Check entry from the
  rect the layer already reads each frame instead.
- **One draw per face** means one render order for all text of that face.
  Usually fine; split faces into separate layers if text must interleave with
  other GL objects.

## Porting to WebGL2 / three.js

The algorithm is unchanged. The curve buffer becomes an RGBA32F texture
(width 1024; texel `i` at `(i % W, i / W)`, read with `texelFetch`), the
element rows a second float texture or a uniform array, instancing via
`InstancedBufferGeometry` / `vertexAttribDivisor`. `dFdx`/`dFdy` replace
`dpdx`/`dpdy` and must run before any `discard`. Benchmark with N renders
between two `readPixels` syncs rather than `EXT_disjoint_timer_query`, which
swings wildly on ANGLE/Metal.

## Files

| file | what |
| --- | --- |
| `reference/glyphs.mjs` | build: font → `{id}.bin` curves + bands, `{id}.json` index; CLI and `build()` |
| `reference/font.ts` | load one face, own its storage buffer |
| `reference/measure.ts` | DOM → placed glyphs (pen, baseline, size, colour, order) |
| `reference/shaders.ts` | WGSL: coverage (exact area + Slug), vertex/fragment, `pose()` and `ink()` contracts, identities `still` and `flat` |
| `reference/layer.ts` | `TextLayer`: add/remove elements, observers, packing, rows, `update(view)`, `draw(pass)` |

Minimal wiring:

```ts
const font = await Font.load(device, '/glyphs/', 'face-500')
const layer = new TextLayer(device, format, { pose, ink })   // WGSL strings, both optional
layer.add(el, font)                  // { live: true } for an element that moves by itself
layer.setField(fluid.dye)   // optional: a texture pose()/ink() read with fieldAt(px)

// every frame, after the scroll has been applied:
layer.update({ time: performance.now() / 1000, mode: 0 })   // 0 exact area, 1 Slug
const pass = encoder.beginRenderPass(/* canvas, clear transparent */)
layer.draw(pass)
```

## Credits

Band acceleration and the two-ray coverage are Eric Lengyel's Slug algorithm
(JCGT 2017), which he dedicated to the public domain in March 2026. The
exact-area coverage, the DOM readback and the layer are original work. Credit
Lengyel when you ship either mode.

This skill and its reference code are MIT licensed — see `LICENSE`. Fonts are
not part of it: whatever face you bake keeps its own licence.
