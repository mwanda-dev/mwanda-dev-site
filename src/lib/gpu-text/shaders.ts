/*
 * The text material, WGSL: one instanced quad per glyph, coverage solved
 * from the outline's quadratic Béziers in the fragment stage.
 *
 * Two coverage modes, picked per frame by view.opts.x:
 *
 * - Exact area (0, the default): every curve in the pixel's band is
 *   flattened into 1-8 segments by its on-screen second difference, each
 *   segment clipped to the pixel's row, and the clamped x-coverage
 *   integrated in closed form (antiderivative F below), signed by direction;
 *   abs of the sum is the coverage. No root solving, a true box filter on
 *   both axes, one pass.
 *
 * - Slug (1; Lengyel 2017, public domain since March 2026): a ray in +x and
 *   one in +y, quadratic roots picked by the 0x2E74 table, crossing distance
 *   clamped to the pixel as coverage, mean of the two rays. Same cost. Each
 *   ray only knows coverage along its own axis, so where an edge runs nearly
 *   parallel to one of them the mean is carried by the other alone — softer
 *   tops of o, e, s and crossbars.
 *
 * Both walk only the curves in the pixel's BAND (see glyphs.mjs), sorted by
 * far extent descending so the loop breaks at the first curve wholly behind
 * the pixel. That is what makes either one cheap: a naive every-curve loop
 * measured ~10ms at 2625×1750, bands with the early break ~1-1.5ms.
 *
 * Effects are a WGSL function the caller supplies: pose(Glyph) -> Pose. The
 * quad is built around whatever pose comes out and the outline is solved
 * there, so a glyph mid-flight is exactly as sharp as one at rest. Pose.soft
 * widens the coverage footprint — exact-area over a footprint (1 + soft)
 * pixels wide IS the outline box-blurred by that much, in the same pass,
 * with no second texture.
 *
 * And a second, per PIXEL: ink(InkIn) -> Ink, run in the fragment stage
 * before the outline is solved. It moves the point the outline is looked up
 * at, so a warp — a wave, a lens, a ripple across a whole paragraph in
 * viewport space — bends the letterform itself and its edge stays exactly
 * as crisp, because the footprint is taken from the derivatives of the
 * WARPED point. It can also fade or tint each pixel. pose() hands it
 * numbers through Pose.fx / fx2, and must pad the quad by Pose.reach (em)
 * for as far as the warp can pull ink from.
 */

/* the identity: every glyph where the browser put it */
export const still = /* wgsl */ `
	fn pose(g: Glyph) -> Pose {
		return rest();
	}
`

/* the identity per pixel: the outline exactly where the glyph is */
export const flat = /* wgsl */ `
	fn ink(i: InkIn) -> Ink {
		return Ink(i.em, 1.0, vec4f(0.0), 0.0, 0.0);
	}
`

export const lensPose = /* wgsl */ `
	const LENS_ACTIVE_RADIUS: f32 = 0.72;
	const LENS_FADE_START: f32 = 0.75;
	const LENS_MAGNIFICATION: f32 = 0.06;

	fn lensInfluence(point: vec2f, pointer: vec4f) -> f32 {
		let radius = max(pointer.z, 1.0);
		let activeRadius = radius * LENS_ACTIVE_RADIUS;
		let fadeStart = activeRadius * LENS_FADE_START;
		return 1.0 - smoothstep(fadeStart, activeRadius, length(point - pointer.xy));
	}

	fn lensSourcePoint(point: vec2f, pointer: vec4f) -> vec2f {
		let delta = point - pointer.xy;
		let amount = LENS_MAGNIFICATION * clamp(pointer.w, 0.0, 1.0)
			* lensInfluence(point, pointer);
		let magnification = 1.0 + amount;
		return point - delta * (1.0 - 1.0 / magnification);
	}

	fn pose(g: Glyph) -> Pose {
		var p = rest();
		p.fx = g.user0;
		p.fx2 = g.user1;
		let strength = clamp(g.user0.w, 0.0, 1.0);
		let reach = (g.user0.z * LENS_ACTIVE_RADIUS * LENS_MAGNIFICATION + 2.5)
			* strength / max(g.size, 1.0);
		p.reach = vec2f(reach);
		return p;
	}
`

export const lensInk = /* wgsl */ `
	fn ink(i: InkIn) -> Ink {
		let influence = lensInfluence(i.px, i.fx);
		let source = lensSourcePoint(i.px, i.fx);
		let em = i.em + vec2f(source.x - i.px.x, i.px.y - source.y) / max(i.size, 1e-3);
		let clippedByReveal =
			i.fx2.y > 0.5 && (i.px.y < i.fx2.x || source.y < i.fx2.x);
		let alpha = select(1.0, 0.0, clippedByReveal);
		let tint = vec4f(0.78, 0.72, 1.0, 0.08 * influence * clamp(i.fx.w, 0.0, 1.0));
		return Ink(em, alpha, tint, 0.0, 0.0);
	}
`

/* vec4s per element row: rect / (count, alpha, -, -) / user0 / user1.
   Must match TextLayer's ROW. */
export const ROW = 4

/* floats per glyph instance — must match the attributes below */
export const INSTANCE = 20

export const coverage = /* wgsl */ `
	/*
	 * Coverage along one ray from p, cast in +x. For the vertical ray the
	 * caller hands in swapped coordinates, so the same solve runs in +y.
	 */
	fn ray(p: vec2f, ppx: f32, band: u32, swapAxes: bool) -> f32 {
		var cov = 0.0;

		let h = curves[band];
		let offset = u32(h.x + 0.5);
		let count = u32(h.y + 0.5);

		let cut = -0.5 / ppx;

		for (var i = 0u; i < count; i++) {
			let ix = curves[offset + (i >> 2u)];
			let c = u32(ix[i & 3u] + 0.5);

			let a = curves[c * 2u];
			let b = curves[c * 2u + 1u].xy;

			let p0 = select(a.xy, a.yx, swapAxes) - p;
			let p1 = select(a.zw, a.wz, swapAxes) - p;
			let p2 = select(b, b.yx, swapAxes) - p;

			if (max(p0.x, max(p1.x, p2.x)) < cut) { break; }

			/* which of the two roots are real crossings, from which side of
			   the ray the three control points lie */
			let code = (0x2E74u >> (select(0u, 2u, p0.y > 0.0) + select(0u, 4u, p1.y > 0.0) + select(0u, 8u, p2.y > 0.0))) & 3u;
			if (code == 0u) { continue; }

			let ca = p0 - p1 * 2.0 + p2;
			let cb = p0 - p1;

			var t1: f32;
			var t2: f32;
			if (abs(ca.y) < 1e-5) {
				t1 = p0.y * 0.5 / cb.y;
				t2 = t1;
			} else {
				let ra = 1.0 / ca.y;
				let d = sqrt(max(cb.y * cb.y - ca.y * p0.y, 0.0));
				t1 = (cb.y - d) * ra;
				t2 = (cb.y + d) * ra;
			}

			if ((code & 1u) != 0u) {
				let x = (ca.x * t1 - cb.x * 2.0) * t1 + p0.x;
				cov += clamp(x * ppx + 0.5, 0.0, 1.0);
			}
			if (code > 1u) {
				let x = (ca.x * t2 - cb.x * 2.0) * t2 + p0.x;
				cov -= clamp(x * ppx + 0.5, 0.0, 1.0);
			}
		}

		return cov;
	}

	/* antiderivative of clamp(u, 0, 1) */
	fn F(u: f32) -> f32 {
		if (u < 0.0) { return 0.0; }
		if (u < 1.0) { return 0.5 * u * u; }
		return u - 0.5;
	}

	/*
	 * Signed coverage a segment contributes to the unit pixel centred on the
	 * origin: the area to the LEFT of the segment inside the pixel, signed by
	 * the segment's direction. Exact for a line.
	 *
	 * y0/y1 bound the SLICE of the pixel being integrated, in pixel units.
	 * The whole pixel is (-0.5, 0.5); a narrower range is what lets one pixel
	 * be assembled from more than one band without counting a curve listed in
	 * both twice.
	 */
	fn seg(a: vec2f, b: vec2f, y0: f32, y1: f32) -> f32 {
		let dy = b.y - a.y;
		if (abs(dy) < 1e-7) { return 0.0; }

		let t0 = (y0 - a.y) / dy;
		let t1 = (y1 - a.y) / dy;
		let lo = clamp(min(t0, t1), 0.0, 1.0);
		let hi = clamp(max(t0, t1), 0.0, 1.0);
		if (hi <= lo) { return 0.0; }

		let A = mix(a, b, lo);
		let B = mix(a, b, hi);
		let d = B.y - A.y;

		let u0 = A.x + 0.5;
		let u1 = B.x + 0.5;

		if (abs(u1 - u0) < 1e-5) { return clamp(u0, 0.0, 1.0) * d; }
		return (F(u1) - F(u0)) / (u1 - u0) * d;
	}

	/* exact-area coverage over one band's slice of the pixel. px = pixels per
	   em each way; y0/y1 the slice, in pixel units about the centre */
	fn area(p: vec2f, px: vec2f, band: u32, y0: f32, y1: f32) -> f32 {
		var cov = 0.0;

		let h = curves[band];
		let offset = u32(h.x + 0.5);
		let count = u32(h.y + 0.5);

		let cut = -0.5 / px.x;
		let loY = y0 / px.y;
		let hiY = y1 / px.y;

		for (var i = 0u; i < count; i++) {
			let ix = curves[offset + (i >> 2u)];
			let c = u32(ix[i & 3u] + 0.5);

			let a = curves[c * 2u];
			let b = curves[c * 2u + 1u].xy;

			var p0 = a.xy - p;
			var p1 = a.zw - p;
			var p2 = b - p;

			if (max(p0.x, max(p1.x, p2.x)) < cut) { break; }

			let ymin = min(p0.y, min(p1.y, p2.y));
			let ymax = max(p0.y, max(p1.y, p2.y));
			if (ymax < loY || ymin > hiY) { continue; }

			p0 *= px;
			p1 *= px;
			p2 *= px;

			/* segments from the curve's on-screen bend: a straight line
			   (degenerate quadratic) is one. Flattening a quadratic into n
			   chords is off by at most |p0 - 2p1 + p2| / 8n², so this n keeps
			   it under a quarter pixel — a few at text sizes, the cap of 32
			   only when a glyph is zoomed to thousands of pixels an em, and
			   only for the curves that cross this pixel's row at all */
			let dd = p0 - 2.0 * p1 + p2;
			let n = u32(clamp(ceil(sqrt(length(dd) * 0.5)), 1.0, 32.0));

			var prev = p0;
			for (var k = 1u; k <= n; k++) {
				let s = f32(k) / f32(n);
				let q = mix(mix(p0, p1, s), mix(p1, p2, s), s);
				cov += seg(prev, q, y0, y1);
				prev = q;
			}
		}

		return cov;
	}

	/*
	 * A glyph's coverage at em point p. table/bands from the glyph entry,
	 * bbox its ink box, ppx/ppy pixels per em.
	 */
	fn coverage(p: vec2f, ppx: f32, ppy: f32, table: u32, bands: i32, bbox: vec4f, slug: bool) -> f32 {
		if (!slug) {
			/*
			 * EVERY BAND THE PIXEL TOUCHES, not just the one its centre is in.
			 *
			 * A curve is listed in the bands its control polygon overlaps —
			 * membership for a POINT — but this integrates over a whole pixel.
			 * Picking the band from the centre misses any curve lying wholly in
			 * the next band but within half a pixel of the boundary: one pixel
			 * row short, straight across the glyph, worst on round letters where
			 * the outline runs flat near the top of a bowl and a whole curve
			 * fits in one thin band.
			 *
			 * So the pixel is assembled from its bands, each integrated over
			 * only its own slice. The first and last slices open out to the
			 * pixel's edge, or the AA pad past the ink box would integrate an
			 * empty range and lose its edge. Nearly always one band, two at a
			 * boundary.
			 */
			let span = max(bbox.w - bbox.y, 1e-6);
			let fy = (p.y - bbox.y) / span * f32(bands);
			let hb = (0.5 / ppy) / span * f32(bands);

			let lo = clamp(i32(floor(fy - hb)), 0, bands - 1);
			let hi = clamp(i32(floor(fy + hb)), 0, bands - 1);

			var acc = 0.0;
			for (var b = lo; b <= hi; b++) {
				let e0 = select((f32(b) - fy) / f32(bands) * span * ppy, -0.5, b == 0);
				let e1 = select((f32(b + 1) - fy) / f32(bands) * span * ppy, 0.5, b == bands - 1);

				acc += area(p, vec2f(ppx, ppy), table + u32(b), max(e0, -0.5), min(e1, 0.5));
			}

			return clamp(abs(acc), 0.0, 1.0);
		}

		/* band picking goes through i32 before clamping: a fragment in the AA
		   pad computes a NEGATIVE fraction, and f32→u32 of that is undefined */
		let bh = u32(clamp(i32((p.y - bbox.y) / max(bbox.w - bbox.y, 1e-6) * f32(bands)), 0, bands - 1));
		let bv = u32(clamp(i32((p.x - bbox.x) / max(bbox.z - bbox.x, 1e-6) * f32(bands)), 0, bands - 1));

		let h = ray(p, ppx, table + bh, false);
		let v = ray(p.yx, ppy, table + u32(bands) + bv, true);

		return clamp((abs(h) + abs(v)) * 0.5, 0.0, 1.0);
	}
`

export const shader = (pose: string = still, ink: string = flat) => /* wgsl */ `
	struct View {
		/* viewport, css px */
		size: vec2f,
		dpr: f32,
		/* seconds, the caller's clock */
		time: f32,
		/* draw only inside this viewport rect (x y w h, css px); w <= 0 = no clip */
		clip: vec4f,
		/* x: coverage mode, 0 exact area, 1 Slug; y: this draw pass's index */
		opts: vec4f,
		/* the caller's own numbers, for pose() */
		user: vec4f,
		/* the canvas, viewport css px: its top-left and its size. The
		   viewport itself unless the canvas is seated elsewhere — a taller
		   stage scrolled inside the content, on touch */
		frame: vec4f,
	}

	@group(0) @binding(0) var<uniform> view: View;
	@group(0) @binding(1) var<storage, read> curves: array<vec4f>;
	@group(0) @binding(2) var<storage, read> rows: array<vec4f>;
	/* the face's swap pool, two vec4s a glyph: ink box (em), then (band
	   table, band count, -, -) — what Pose.glyph picks from */
	@group(0) @binding(3) var<storage, read> pool: array<vec4f>;
	/* the caller's field — any texture laid over the viewport (a fluid's
	   dye, a mask, a video); a 1×1 transparent texture when there is none */
	@group(0) @binding(4) var field: texture_2d<f32>;
	@group(0) @binding(5) var fieldSampler: sampler;

	/* the field at a viewport px, css — usable in pose() (vertex) and ink()
	   (fragment) alike: an explicit level, so no derivatives are involved */
	fn fieldAt(px: vec2f) -> vec4f {
		return textureSampleLevel(field, fieldSampler, px / view.size, 0.0);
	}

	/* what pose() is handed about one glyph */
	struct Glyph {
		/* reading order, and how many the element has */
		index: f32,
		count: f32,
		/* font size, px */
		size: f32,
		/* pen origin and ink centre, px from the element's top-left */
		origin: vec2f,
		center: vec2f,
		/* the element's viewport rect, css px */
		rect: vec4f,
		/* 0..1, stable per glyph */
		seed: f32,
		/* the element's user rows */
		user0: vec4f,
		user1: vec4f,
	}

	/* where the glyph should be: moved by offset (px), scaled and turned
	   about its ink centre, faded, and softened by soft css px. glyph < 0
	   draws its own outline; 0 and up draws pool[glyph % pool size]
	   instead, centred on its own ink — a scramble without touching the
	   instance buffer. tint mixes the glyph's colour toward tint.rgb
	   by tint.a. reach pads the quad (em, x and y apart) for ink() to pull
	   from — pad only the axis the warp moves along, padding is fragments;
	   fx and fx2 are handed to ink() as they are. alpha 0 collapses the
	   quad: a hidden glyph costs four vertices and no fragments. unclip 1
	   draws it outside view.clip too */
	struct Pose {
		offset: vec2f,
		scale: f32,
		rotate: f32,
		alpha: f32,
		soft: f32,
		glyph: f32,
		tint: vec4f,
		reach: vec2f,
		fx: vec4f,
		fx2: vec4f,
		unclip: f32,
	}

	/* a glyph at rest — start every pose() from this */
	fn rest() -> Pose {
		return Pose(vec2f(0.0), 1.0, 0.0, 1.0, 0.0, -1.0, vec4f(0.0), vec2f(0.0), vec4f(0.0), vec4f(0.0), 0.0);
	}

	/* what ink() is handed about one pixel */
	struct InkIn {
		/* the pixel in the glyph's em space, y up */
		em: vec2f,
		/* the pixel, and the glyph's posed ink centre, viewport css px */
		px: vec2f,
		center: vec2f,
		/* font size, px — em × size = px */
		size: f32,
		/* the glyph's ink box, em */
		bbox: vec4f,
		/* from Pose */
		fx: vec4f,
		fx2: vec4f,
	}

	/* where to solve the outline for this pixel, how much of it to keep,
	   a tint (rgb, amount); edge 0..1 turns the glyph into its own outline
	   (the coverage's antialiased rim, the interior hollow), and foot widens
	   the coverage footprint by that many css px here — the outline's
	   thickness, or a local blur */
	struct Ink {
		em: vec2f,
		alpha: f32,
		tint: vec4f,
		edge: f32,
		foot: f32,
	}

	fn hash(n: f32) -> f32 {
		return fract(sin(n * 12.9898) * 43758.5453);
	}

	${pose}

	${ink}

	${coverage}

	struct VOut {
		@builtin(position) pos: vec4f,
		@location(0) em: vec2f,
		@location(1) @interpolate(flat) glyph: vec2f,
		@location(2) @interpolate(flat) bbox: vec4f,
		@location(3) @interpolate(flat) color: vec4f,
		@location(4) @interpolate(flat) soft: f32,
		@location(5) @interpolate(flat) fx: vec4f,
		@location(6) @interpolate(flat) fx2: vec4f,
		/* posed ink centre (viewport px), size, unclip */
		@location(7) @interpolate(flat) center: vec4f,
		@location(8) @interpolate(flat) clip: vec4f,
		@location(9) @interpolate(flat) clipEnabled: f32,
	}

	@vertex fn vs(
		@builtin(vertex_index) vi: u32,
		@location(0) a_origin: vec2f, /* pen position, px from the element's top-left */
		@location(1) a_size: f32,     /* font size, px */
		@location(2) a_bbox: vec4f,   /* ink box, em, y up */
		@location(3) a_glyph: vec2f,  /* band table texel, band count */
		@location(4) a_color: vec4f,  /* the glyph's colour + alpha, off its parent */
		@location(5) a_slot: f32,     /* the element's row */
		@location(6) a_index: f32,    /* reading order */
		@location(7) a_clip: vec4f,   /* local clipping box, when enabled */
		@location(8) a_clipEnabled: f32,
	) -> VOut {
		let slot = u32(a_slot + 0.5) * ${ROW}u;
		let rect = rows[slot];
		let info = rows[slot + 1u];

		var o: VOut;

		/* an element off screen, hidden, or retired, or an unused slot in its
		   range (size 0): collapse the quad */
		if (rect.z <= 0.0 || info.y <= 0.0 || a_size <= 0.0) {
			o.pos = vec4f(2.0, 2.0, 2.0, 1.0);
			return o;
		}

		let centerEm = (a_bbox.xy + a_bbox.zw) * 0.5;

		var g: Glyph;
		g.index = a_index;
		g.count = info.x;
		g.size = a_size;
		g.origin = a_origin;
		g.center = a_origin + vec2f(centerEm.x, -centerEm.y) * a_size;
		g.rect = rect;
		g.seed = hash(a_index * 1.37 + a_glyph.x * 0.0173);
		g.user0 = rows[slot + 2u];
		g.user1 = rows[slot + 3u];

		let p = pose(g);

		/* posed invisible: collapse, before any fragment is spent on it */
		if (p.alpha <= 0.0) {
			o.pos = vec4f(2.0, 2.0, 2.0, 1.0);
			return o;
		}

		/* the outline to draw: its own, or one swapped in from the pool */
		var bbox = a_bbox;
		var glyph = a_glyph;
		let pooled = arrayLength(&pool) / 2u;
		if (p.glyph >= 0.0 && pooled > 0u) {
			let k = (u32(p.glyph) % pooled) * 2u;
			/* a band count of 0 is the empty pool's placeholder */
			if (pool[k + 1u].y > 0.5) {
				bbox = pool[k];
				glyph = pool[k + 1u].xy;
			}
		}
		let inkEm = (bbox.xy + bbox.zw) * 0.5;

		/* unit quad from the vertex index, y = 1 at the TOP of the ink box */
		let corner = vec2f(f32(vi & 1u), f32(vi >> 1u));

		/* the ink box padded for the edge's AA, plus half the softness — as
		   far as a softened edge can reach — plus whatever ink() may warp in */
		let pad = vec2f((2.0 + max(p.soft, 0.0) * 0.5) / a_size) + max(p.reach, vec2f(0.0));
		let em = mix(bbox.xy - pad, bbox.zw + pad, corner);

		/* em (y up) → element px (y down) about the ink centre — the own
		   glyph's, so a swapped one sits where the real one will — then the
		   pose */
		var px = g.center + vec2f(em.x - inkEm.x, inkEm.y - em.y) * a_size;
		let d = (px - g.center) * p.scale;
		let cs = cos(p.rotate);
		let sn = sin(p.rotate);
		px = g.center + vec2f(d.x * cs - d.y * sn, d.x * sn + d.y * cs) + p.offset;

		/* element px → viewport px → canvas → clip space, no camera */
		let uv = (rect.xy + px - view.frame.xy) / view.frame.zw;

		o.pos = vec4f(uv.x * 2.0 - 1.0, 1.0 - uv.y * 2.0, 0.0, 1.0);
		o.em = em;
		o.glyph = glyph;
		o.bbox = bbox;
		o.color = vec4f(mix(a_color.rgb, p.tint.rgb, clamp(p.tint.a, 0.0, 1.0)), a_color.a * info.y * clamp(p.alpha, 0.0, 1.0));
		o.soft = max(p.soft, 0.0);
		o.fx = p.fx;
		o.fx2 = p.fx2;
		o.center = vec4f(rect.xy + g.center + p.offset, a_size, p.unclip);
		o.clip = vec4f(rect.xy + a_clip.xy, rect.xy + a_clip.zw);
		o.clipEnabled = a_clipEnabled;
		return o;
	}

	@fragment fn fs(in: VOut) -> @location(0) vec4f {
		/* the pixel in viewport css px, wherever the canvas is seated */
		let css = in.pos.xy / view.dpr + view.frame.xy;

		/* the per-pixel hook: where to solve the outline for this pixel */
		var i: InkIn;
		i.em = in.em;
		i.px = css;
		i.center = in.center.xy;
		i.size = in.center.z;
		i.bbox = in.bbox;
		i.fx = in.fx;
		i.fx2 = in.fx2;
		let k = ink(i);

		/*
		 * Pixel footprint in em, from the derivatives of the point actually
		 * solved — dpr, scale, turn AND the warp are in it, so a bent edge is
		 * antialiased for how bent it is. Before anything conditional: WGSL
		 * wants derivatives in uniform control flow. Breaking this does not
		 * throw; validation drops the frame's whole command buffer and every
		 * glyph stops drawing.
		 */
		let ex = length(vec2f(dpdx(k.em.x), dpdy(k.em.x)));
		let ey = length(vec2f(dpdx(k.em.y), dpdy(k.em.y)));

		if (in.center.w < 0.5 && view.clip.z > 0.0 && (css.x < view.clip.x || css.x > view.clip.x + view.clip.z
			|| css.y < view.clip.y || css.y > view.clip.y + view.clip.w)) { discard; }
		let clipPoint = lensSourcePoint(css, in.fx);
		if (in.clipEnabled > 0.5 && (clipPoint.x < in.clip.x || clipPoint.x > in.clip.z
			|| clipPoint.y < in.clip.y || clipPoint.y > in.clip.w)) { discard; }

		/* a soft glyph is solved as if its pixels were bigger: the box blur —
		   the pose's, plus whatever this pixel's ink() asked for */
		let foot = 1.0 + (in.soft + max(k.foot, 0.0)) * view.dpr;
		let ppx = 1.0 / max(ex * foot, 1e-6);
		let ppy = 1.0 / max(ey * foot, 1e-6);

		var cov = coverage(k.em, ppx, ppy, u32(in.glyph.x + 0.5), i32(in.glyph.y + 0.5), in.bbox, view.opts.x > 0.5);

		/* the outline: coverage is 1 inside, 0 outside, and passes through ½
		   exactly on the curve over the footprint's width — so its peak at ½
		   is the outline, as thick as the footprint, and the inside goes
		   hollow */
		if (k.edge > 0.0) {
			cov = mix(cov, 1.0 - abs(cov * 2.0 - 1.0), clamp(k.edge, 0.0, 1.0));
		}

		let depth = lensInfluence(css, in.fx) * clamp(in.fx.w, 0.0, 1.0);
		var shadowCov = 0.0;
		if (depth > 0.001) {
			let shadowFoot = foot + depth * view.dpr;
			let shadowPpx = 1.0 / max(ex * shadowFoot, 1e-6);
			let shadowPpy = 1.0 / max(ey * shadowFoot, 1e-6);
			let shadowEm = k.em + vec2f(0.0, 2.0 / max(in.center.z, 1.0));
			shadowCov = coverage(shadowEm, shadowPpx, shadowPpy, u32(in.glyph.x + 0.5), i32(in.glyph.y + 0.5), in.bbox, view.opts.x > 0.5);
		}

		/* premultiplied; the pointer-local shadow suggests lift without moving glyphs independently */
		let rgb = mix(in.color.rgb, k.tint.rgb, clamp(k.tint.a, 0.0, 1.0));
		let mainAlpha = cov * in.color.a * clamp(k.alpha, 0.0, 1.0);
		let shadowAlpha = shadowCov * in.color.a * depth * 0.22;
		let a = mainAlpha + shadowAlpha * (1.0 - mainAlpha);
		let color = rgb * mainAlpha + vec3f(0.0) * shadowAlpha * (1.0 - mainAlpha);
		return vec4f(color, a);
	}
`
