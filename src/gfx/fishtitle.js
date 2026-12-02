// [menu35] The game title spelled with FISH: every letter of "FISHTOP" is a little formation of real voxel fish from the
// roster, lined up nose to tail along the letter's strokes (an eel draws the S, puffers circle the O, seahorses stack
// into the I ...), over a soft pixel-art water-glass backing so the word reads at a glance. The fish swim in place
// (tail frames, a slow bob, a little sway), the O's ring turns, the S eel ripples; at the start the fish swim in from
// off-screen and settle into their letters; now and then one fish breaks formation for a quick loop and swims back.
//
//   buildFishTitle(text = 'FISHTOP', {weight, gap, letters}) -> title
//       layout in title units (cap height 10, stroke weight `weight` = 2): title.w / title.h, title.fish [...],
//       title.letters [{ch, x, w, strokes}] (deterministic, no sprites needed: built from the fish geometry)
//   drawFishTitle(ctx, x, y, scale, t, o) -> {ready, rect, done}
//       draws the title centred on (x, y) at `scale` px per unit (cap height = 10 * scale px) with t = seconds since
//       the title appeared. o: {title (a buildFishTitle result; default FISHTOP), assemble (true: fish swim in, ~2.6 s;
//       false = already formed), breaks (true: a fish leaves for a loop every few s), backing (true: water glass),
//       shadow (true), alpha, from ('sides' | 'below'), speed (1), loop (seconds: every motion rounded to whole cycles
//       per loop and the O turning one fish per loop, so t = 0 and t = loop draw the same frame; use breaks: false)}. Works on any 2D context and transform (the fish
//       render at the context's device scale, so the hi-res UI layer gets crisp sprites). ready = every fish sprite
//       sheet is built (false while sheets are pending: those fish are skipped this frame); done = assembly finished.
//   warmFishTitle(title, scale, zk = 1) -> bool   builds the sheets the title needs at that size (spends the fish
//       renderer's per-frame budget; call every frame while a menu boots, true once ready)
//   FISH_TITLE_SPECIES   the species used per letter (credits / docs)
// Key art: src/dev/keyart.js can call drawFishTitle(ctx, cx, cy, scale, 99, {assemble: false}) on its own canvas.

import { drawFishRig, rigStats } from './fishrig.js';
import { compiled } from './spritecache.js';
import { rigGeom } from './fishart.js';
import { SPECIES_BY_ID } from '../fish/species.js';
import { makeCanvas, ctxOf } from '../core/canvas.js';
import { clamp, clamp01, lerp, ease, hash2, smoothstep, angleDiff, TAU } from '../core/math.js';

// ------------------------------------------------------------------------------------------------ glyphs
// Strokes in letter units (cap height 10, y down). kind: line [x0, y0, x1, y1] (fish head toward x1, y1),
// bez [[p0, c0, c1, p1], ...] chained cubic segments, ring [cx, cy, rx, ry] (fish circle clockwise).
// mode: 'line' fish nose to tail, 'upright' unrotated fish stacked (seahorses), 'eel' one chain creature along the
// whole path, 'ring' fish around an ellipse. sp = species ids (alternated along the stroke). k = size tweak.
const GLYPHS = {
  F: { w: 6.4, strokes: [
    { line: [1, 9.3, 1, 0.9], sp: ['honk'], mode: 'line' },
    { line: [1.4, 1, 6.6, 1], sp: ['honk'], mode: 'line' },
    { line: [1.4, 5.1, 5.4, 5.1], sp: ['honk'], mode: 'line' },
  ] },
  I: { w: 2.4, strokes: [
    { line: [1.2, 9.4, 1.2, 0.6], sp: ['seahorse:ocean'], mode: 'upright', k: 1.0 },
  ] },
  S: { w: 6.6, strokes: [
    { bez: [[[0.9, 7.3], [1.3, 9.4], [5.9, 9.7], [5.9, 7.1]], [[5.9, 7.1], [5.9, 4.9], [1.1, 5.2], [1.1, 2.95]], [[1.1, 2.95], [1.1, 0.35], [5.7, 0.4], [5.8, 2.5]]], sp: ['preciouseel'], mode: 'eel', k: 0.64 },
  ] },
  H: { w: 6.6, strokes: [
    { line: [1, 9.3, 1, 0.7], sp: ['koi'], mode: 'line' },
    { line: [5.6, 0.7, 5.6, 9.3], sp: ['koi'], mode: 'line' },
    { line: [1.6, 5, 5.0, 5], sp: ['koi'], mode: 'line', k: 0.9 },
  ] },
  T: { w: 7, strokes: [
    { line: [0.4, 1, 6.6, 1], sp: ['gourami'], mode: 'line' },
    { line: [3.5, 2.0, 3.5, 9.5], sp: ['gourami'], mode: 'line' },
  ] },
  O: { w: 7, strokes: [
    { ring: [3.5, 5, 2.55, 3.95], sp: ['puffer'], mode: 'ring', k: 1.0 },
  ] },
  P: { w: 6.2, strokes: [
    { line: [1, 9.4, 1, 0.8], sp: ['parrot'], mode: 'line' },
    { bez: [[[1.5, 1.0], [6.4, 0.6], [6.4, 5.8], [1.5, 5.4]]], sp: ['parrot'], mode: 'line', k: 0.92 },
  ] },
};
// fish height (sprite box incl. fins) as a multiple of the stroke weight, per species
const SIZE_K = { honk: 1.05, seahorse: 2.35, gourami: 1.45, koi: 1.15, unicornfish: 1.2, puffer: 1.15, bubblepuff: 1.25, betta: 1.5, parrot: 1.15, lionfish: 1.5 };
export const FISH_TITLE_SPECIES = Object.fromEntries(Object.entries(GLYPHS).map(([ch, g]) => [ch, [...new Set(g.strokes.flatMap((s) => s.sp.map((k) => k.split(':')[0])))]]));

// ------------------------------------------------------------------------------------------------ paths
// A sampled path: pts [{x, y, s}] with arc length s; at(s) -> {x, y, a (tangent angle)}.
function makePath(pts) {
  let s = 0;
  const out = [{ x: pts[0][0], y: pts[0][1], s: 0 }];
  for (let i = 1; i < pts.length; i++) {
    s += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    out.push({ x: pts[i][0], y: pts[i][1], s });
  }
  const L = s;
  const at = (q) => {
    // straight extension past both ends (eels swim in along it)
    if (q <= 0 || q >= L) {
      const a = q <= 0 ? out[0] : out[out.length - 1], b = q <= 0 ? out[1] : out[out.length - 2];
      const dx = q <= 0 ? b.x - a.x : a.x - b.x, dy = q <= 0 ? b.y - a.y : a.y - b.y, d = Math.hypot(dx, dy) || 1;
      const e = q <= 0 ? q : q - L;
      return { x: a.x + (dx / d) * e, y: a.y + (dy / d) * e, a: Math.atan2(dy, dx) };
    }
    let lo = 0, hi = out.length - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (out[m].s < q) lo = m; else hi = m; }
    const A = out[lo], B = out[hi], k = (q - A.s) / Math.max(1e-6, B.s - A.s);
    return { x: lerp(A.x, B.x, k), y: lerp(A.y, B.y, k), a: Math.atan2(B.y - A.y, B.x - A.x) };
  };
  return { L, at, pts: out };
}
function bezPts(segs) {
  const pts = [];
  for (const [p0, c0, c1, p1] of segs) {
    for (let i = pts.length ? 1 : 0; i <= 40; i++) {
      const t = i / 40, u = 1 - t;
      pts.push([u * u * u * p0[0] + 3 * u * u * t * c0[0] + 3 * u * t * t * c1[0] + t * t * t * p1[0], u * u * u * p0[1] + 3 * u * u * t * c0[1] + 3 * u * t * t * c1[1] + t * t * t * p1[1]]);
    }
  }
  return pts;
}
function ringPts(cx, cy, rx, ry) {
  const pts = [];
  for (let i = 0; i <= 96; i++) { const a = -Math.PI / 2 + (i / 96) * TAU; pts.push([cx + Math.cos(a) * rx, cy + Math.sin(a) * ry]); }
  return pts;
}
function strokePath(st) {
  if (st.line) return makePath([[st.line[0], st.line[1]], [st.line[2], st.line[3]]]);
  if (st.bez) return makePath(bezPts(st.bez));
  if (st.ring) return makePath(ringPts(...st.ring));
  return makePath([[0, 0], [1, 0]]);
}

// ------------------------------------------------------------------------------------------------ fish geometry
const GEO = new Map();
function fishGeo(key) {
  if (GEO.has(key)) return GEO.get(key);
  const [id, mut] = String(key).split(':');
  const sp = SPECIES_BY_ID[id];
  let g = null;
  if (sp) {
    try {
      const c = compiled(sp.look, mut ? { mutation: mut } : null, sp.id);
      if (c.kind === 'chain') g = { sp, c, chain: true, r: c.chain?.r || 6 };
      else {
        const q = rigGeom(c, { sw: 0, angle: 0, scale: 1, inflate: 0, still: true });
        // offset from the sprite origin to the middle of its box (fish-local: +x toward the nose)
        g = { sp, c, w: Math.max(6, q.w || 30), h: Math.max(4, q.h || 14), cx: (q.w || 30) / 2 - (q.ox || 15), cy: (q.h || 14) / 2 - (q.oy || 7), solid: c.real ? c.real.plan === 'solid' : !!c.kind };
      }
    } catch (e) { g = null; }
  }
  GEO.set(key, g);
  return g;
}

// heading theta (screen radians) -> the rig's facing / angle (belly stays down) + the local->screen transform
function pose(theta) {
  const c = Math.cos(theta), s = Math.sin(theta);
  if (c >= -1e-6) return { facing: 1, angle: Math.atan2(s, c), m: [c, s, -s, c] };
  return { facing: -1, angle: Math.atan2(Math.sin(Math.PI - theta), Math.cos(Math.PI - theta)), m: [c, s, s, -c] };
}

// ------------------------------------------------------------------------------------------------ layout
export function buildFishTitle(text = 'FISHTOP', o = {}) {
  const W = o.weight ?? 2;
  const gap = o.gap ?? 1.05;
  const glyphs = { ...GLYPHS, ...(o.letters || {}) };
  const title = { text, weight: W, letters: [], fish: [], eels: [], h: 10, w: 0, backs: new Map() };
  let x = 0, order = 0;
  const chars = [...String(text).toUpperCase()];
  chars.forEach((ch, li) => {
    const G = glyphs[ch];
    if (!G) { x += 4; return; }
    const L = { ch, x, w: G.w, i: li, strokes: [], n: 0 };
    title.letters.push(L);
    G.strokes.forEach((st, si) => {
      const P = strokePath(st);
      const ox = x;
      const path = { L: P.L, at: (q) => { const r = P.at(q); return { x: r.x + ox, y: r.y, a: r.a }; }, pts: P.pts.map((p) => ({ x: p.x + ox, y: p.y, s: p.s })) };
      L.strokes.push({ path, closed: !!st.ring });
      const ids = st.sp.filter((id) => fishGeo(id));
      if (!ids.length) return;
      if (st.mode === 'eel') {
        const g = fishGeo(ids[0]);
        if (!g.chain) return;
        const s = (W * 0.56 * (st.k || 1)) / g.r;
        title.eels.push({ g, path, s, seg: g.r * s * 1.15, li, order: order++, ph: hash2(li, si, 3) });
        L.n++;
        return;
      }
      const geos = ids.map(fishGeo).filter((g) => g && !g.chain);
      if (!geos.length) return;
      const scaleOf = (g) => (W * (SIZE_K[g.sp.id] ?? 1.15) * (st.k || 1)) / g.h;
      if (st.mode === 'upright') {
        const g = geos[0], s = scaleOf(g), hh = g.h * s;
        const n = Math.max(1, Math.round(P.L / (hh * 0.78)));
        for (let i = 0; i < n; i++) {
          const q = n === 1 ? P.L / 2 : hh * 0.4 + (i / (n - 1)) * (P.L - hh * 0.8);
          const p = path.at(q);
          title.fish.push({ g: geos[i % geos.length], s, x: p.x, y: p.y, a: 0, upright: true, facing: i % 2 ? -1 : 1, li, order: order++, ph: hash2(li * 7 + si, i, 11), path, q });
          L.n++;
        }
        return;
      }
      // nose to tail along the path (or around the ring)
      const g0 = geos[0], s0 = scaleOf(g0), len = g0.w * s0 * 0.86;
      let n;
      if (st.mode === 'ring') n = Math.max(3, Math.round(P.L / (len * 0.92)));
      else n = Math.max(1, Math.ceil((P.L - len) / (len * 0.92) - 0.2) + 1);
      for (let i = 0; i < n; i++) {
        const g = geos[i % geos.length], s = scaleOf(g), ln = g.w * s * 0.86;
        let q;
        if (st.mode === 'ring') q = (i / n) * P.L;
        else q = n === 1 ? P.L / 2 : ln / 2 + (i / (n - 1)) * (P.L - ln);
        const p = path.at(q);
        title.fish.push({ g, s, x: p.x, y: p.y, a: p.a, li, order: order++, ph: hash2(li * 7 + si, i, 5), path, q, ring: st.mode === 'ring' ? { L: P.L, n } : null });
        L.n++;
      }
    });
    x += G.w + gap;
  });
  title.w = Math.max(1, x - gap);
  // letter centres (assembly spawn sides, break-out directions)
  for (const L of title.letters) { L.cx = L.x + L.w / 2; L.cy = 5; }
  return title;
}

buildFishTitle.GLYPHS = GLYPHS;

let DEFAULT = null;
const defaultTitle = () => (DEFAULT ||= buildFishTitle('FISHTOP'));

// ------------------------------------------------------------------------------------------------ animation
const ASM = { letter: 0.17, fish: 0.055, dur: 1.35, eel: 1.9 };
function assemblyEnd(T) {
  let e = 0;
  for (const f of T.fish) e = Math.max(e, T.letters.findIndex((L) => L.i === f.li) * ASM.letter + (f.order % 6) * ASM.fish + ASM.dur);
  for (const E of T.eels) e = Math.max(e, T.letters.findIndex((L) => L.i === E.li) * ASM.letter + ASM.eel);
  return e;
}

// an angular speed (rad/s) rounded to whole cycles per loop when o.loop is set (seamless GIF loops)
const wq = (w, o) => (o.loop ? (TAU * Math.max(1, Math.round((w * o.loop) / TAU))) / o.loop : w);

// fish state at time t: {x, y, a (heading), vis} in title units
function fishAt(T, f, t, o) {
  const W = T.weight;
  const li = T.letters.findIndex((L) => L.i === f.li);
  const Lt = T.letters[li];
  let x = f.x, y = f.y, a = f.a, fph = f.ph;
  // the O's ring turns slowly
  if (f.ring && o.ringSpin !== 0) {
    const adv = o.loop ? (t / o.loop) * (f.ring.L / f.ring.n) : t * 0.55 * (o.speed ?? 1); // a loop turns the ring one fish
    const p = f.path.at(((f.q + adv) % f.ring.L + f.ring.L) % f.ring.L);
    x = p.x; y = p.y; a = p.a;
    if (o.loop) fph = ((((f.q + adv) / f.ring.L) % 1) + 1) % 1; // looping: the phase belongs to the slot, not the fish
  }
  // swimming in place: bob across the stroke, a little surge, a sway
  const ph = fph * TAU, n = [-Math.sin(a), Math.cos(a)];
  const bob = Math.sin(t * wq(2.1, o) + ph) * 0.07 * W, surge = Math.sin(t * wq(1.3, o) + ph * 1.7) * 0.06 * W;
  x += n[0] * bob + Math.cos(a) * surge; y += n[1] * bob + Math.sin(a) * surge;
  if (f.upright) y += Math.sin(t * wq(1.6, o) + ph) * 0.08 * W;
  a += f.upright ? 0 : Math.sin(t * wq(1.7, o) + ph * 1.3) * 0.06;
  let vis = 1, flying = 0;
  // assembly: swim in from off-screen along a curve
  if (o.assemble !== false) {
    const d0 = li * ASM.letter + (f.order % 6) * ASM.fish;
    const u = (t - d0) / ASM.dur;
    if (u <= 0) return null;
    if (u < 1) {
      const side = o.from === 'below' ? 0 : Lt.cx < T.w / 2 ? -1 : 1;
      const r = hash2(f.order, 17, 3);
      const sx = side === 0 ? f.x + (r - 0.5) * T.w * 0.5 : side < 0 ? -T.w * 0.35 - r * 10 : T.w * 1.35 + r * 10;
      const sy = side === 0 ? 30 + r * 6 : f.y + (r - 0.5) * 16;
      const cx = lerp(sx, x, 0.55), cy = Math.min(sy, y) - 6 - r * 8;
      const e = ease.outCubic(u), k = 1 - e;
      const bx = k * k * sx + 2 * k * e * cx + e * e * x, by = k * k * sy + 2 * k * e * cy + e * e * y;
      const dx = 2 * k * (cx - sx) + 2 * e * (x - cx), dy = 2 * k * (cy - sy) + 2 * e * (y - cy);
      const ta = Math.atan2(dy, dx);
      const bl = smoothstep(0.62, 1, u);
      return { x: bx, y: by, a: f.upright ? 0 : ta + angleDiff(ta, a) * bl, vis: 1, flying: 1, speed: 1 - u };
    }
  }
  // breaking formation: one fish at a time leaves for a quick loop and swims back
  if (o.breaks !== false && !f.upright) {
    const P = 3.4, k = Math.floor(t / P), u = (t - k * P - 0.6) / 1.9;
    if (u > 0 && u < 1 && T.fish.length && pickBreaker(T, k) === f) {
      const out = Math.atan2(f.y - 5, f.x - Lt.cx) || -Math.PI / 2;
      const ox = Math.cos(out), oy = Math.sin(out) * 0.6 - 0.5, ol = Math.hypot(ox, oy) || 1;
      const A = 1.9 * W * Math.sin(Math.PI * u), B = 1.5 * W * Math.sin(TAU * u);
      const tx = Math.cos(a), ty = Math.sin(a);
      const nx = x + (ox / ol) * A + tx * B, ny = y + (oy / ol) * A + ty * B;
      const du = 0.01;
      const A2 = 1.9 * W * Math.sin(Math.PI * (u + du)), B2 = 1.5 * W * Math.sin(TAU * (u + du));
      const vx = (ox / ol) * A2 + tx * B2 - ((ox / ol) * A + tx * B), vy = (oy / ol) * A2 + ty * B2 - ((oy / ol) * A + ty * B);
      const ta = Math.atan2(vy, vx), w = Math.sin(Math.PI * u);
      flying = w;
      return { x: nx, y: ny, a: a + angleDiff(a, ta) * smoothstep(0, 0.35, w), vis, flying, speed: w };
    }
  }
  return { x, y, a, vis, flying, speed: 0, ph: fph };
}
function pickBreaker(T, k) {
  const list = T.breakers || (T.breakers = T.fish.filter((f) => !f.upright && !f.ring));
  if (!list.length) return null;
  return list[Math.floor(hash2(k, 3, 77) * list.length) % list.length];
}

// eel chain points (head first) in title units at time t
function eelPts(T, E, t, o) {
  const W = T.weight, P = E.path, L = P.L;
  const li = T.letters.findIndex((Lt) => Lt.i === E.li);
  const end = L - W * 0.75, len = end + W * 0.2;
  let head = end;
  if (o.assemble !== false) {
    const u = (t - li * ASM.letter) / ASM.eel;
    if (u <= 0) return null;
    head = lerp(-L * 0.15, end, ease.outCubic(clamp01(u)));
  }
  const n = Math.max(4, Math.round(len / E.seg) + 1);
  const pts = [];
  for (let i = 0; i < n; i++) {
    const q = head - (i / (n - 1)) * len;
    const p = P.at(q);
    const k = i / (n - 1);
    // a ripple running down the body (the head stays on the stroke)
    const amp = 0.16 * W * smoothstep(0.02, 0.3, k);
    const w = Math.sin(q * 0.9 - t * wq(4.2, o) + E.ph * TAU) * amp;
    pts.push({ x: p.x - Math.sin(p.a) * w, y: p.y + Math.cos(p.a) * w });
  }
  return pts;
}

// ------------------------------------------------------------------------------------------------ the glass backing
// One pixel-art mask of all the strokes at device resolution: a soft water-glass tube per letter (translucent aqua
// body darker toward the bottom, a 1 px pale rim, a white gloss line inside the top edge, a deeper bottom edge, a few
// glints) and a separate hard drop shadow.
function backing(T, px) {
  const key = Math.round(px * 100);
  let B = T.backs.get(key);
  if (B) return B;
  if (T.backs.size > 6) T.backs.delete(T.backs.keys().next().value);
  const W = T.weight, pad = Math.ceil(W * 1.6 * px) + 4;
  const cw = Math.ceil(T.w * px) + pad * 2, ch = Math.ceil(T.h * px) + pad * 2;
  const mc = makeCanvas(cw, ch), mg = mc.getContext('2d');
  mg.lineCap = 'round'; mg.lineJoin = 'round';
  mg.strokeStyle = '#ffffff';
  mg.lineWidth = W * 1.42 * px;
  for (const L of T.letters) for (const S of L.strokes) {
    mg.beginPath();
    S.path.pts.forEach((p, i) => (i ? mg.lineTo(pad + p.x * px, pad + p.y * px) : mg.moveTo(pad + p.x * px, pad + p.y * px)));
    if (S.closed) mg.closePath();
    mg.stroke();
  }
  const src = mg.getImageData(0, 0, cw, ch).data;
  const N = cw * ch, m = new Uint8Array(N);
  for (let i = 0; i < N; i++) m[i] = src[i * 4 + 3] >= 128 ? 1 : 0;
  // 4-neighbour depth from the outside (1 = edge)
  const D = new Uint8Array(N);
  let q = [];
  for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) {
    const i = y * cw + x;
    if (!m[i]) continue;
    if (x === 0 || y === 0 || x === cw - 1 || y === ch - 1 || !m[i - 1] || !m[i + 1] || !m[i - cw] || !m[i + cw]) { D[i] = 1; q.push(i); }
  }
  for (let d = 2; d < 8 && q.length; d++) {
    const nq = [];
    for (const i of q) for (const j of [i - 1, i + 1, i - cw, i + cw]) if (j >= 0 && j < N && m[j] && !D[j]) { D[j] = d; nq.push(j); }
    q = nq;
  }
  const c = makeCanvas(cw, ch), g = c.getContext('2d'), img = g.createImageData(cw, ch), o = img.data;
  const set = (i, r, gg, b, a) => { o[i * 4] = r; o[i * 4 + 1] = gg; o[i * 4 + 2] = b; o[i * 4 + 3] = a; };
  const top = pad, bot = pad + T.h * px;
  const unit = Math.max(1, Math.round(px / 6));
  for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) {
    const i = y * cw + x;
    if (!m[i]) continue;
    const d = D[i] || 8;
    const vy = clamp01((y - top) / Math.max(1, bot - top));
    const up = y > 0 && !m[i - cw], dn = y < ch - 1 && !m[i + cw], lf = x > 0 && !m[i - 1];
    if (d <= unit) {
      // rim: pale on the lit top / left, deep aqua underneath
      if (dn) set(i, 26, 118, 186, 200);
      else if (up || lf) set(i, 255, 255, 255, 235);
      else set(i, 200, 244, 255, 215);
      continue;
    }
    // gloss line one band inside the top edge
    const nearTop = y - unit * 2 >= 0 && !m[i - cw * unit * 2];
    const nearBot = y + unit * 2 < ch && !m[i + cw * unit * 2];
    if (nearTop && d <= unit * 2) { set(i, 255, 255, 255, 170); continue; }
    if (nearBot && d <= unit * 3) { set(i, 60, 158, 222, 120); continue; }
    // body: translucent water glass, lighter toward the top (banded, no smooth gradient)
    const band = Math.min(3, Math.floor(vy * 4));
    const col = [[214, 248, 255, 92], [176, 236, 255, 96], [130, 214, 250, 104], [96, 190, 240, 112]][band];
    set(i, col[0], col[1], col[2], col[3]);
    if (hash2(Math.floor(x / unit), Math.floor(y / unit), 9) < 0.006) set(i, 255, 255, 255, 220);
  }
  g.putImageData(img, 0, 0);
  // drop shadow: the same mask, a deep navy at low alpha
  const sh = makeCanvas(cw, ch), sg = sh.getContext('2d'), si = sg.createImageData(cw, ch);
  for (let i = 0; i < N; i++) if (m[i]) { si.data[i * 4] = 6; si.data[i * 4 + 1] = 44; si.data[i * 4 + 2] = 98; si.data[i * 4 + 3] = 70; }
  sg.putImageData(si, 0, 0);
  B = { canvas: c, shadow: sh, pad, cw, ch };
  T.backs.set(key, B);
  return B;
}

// ------------------------------------------------------------------------------------------------ draw
function ctxScale(ctx) {
  if (!ctx.getTransform) return 1;
  const m = ctx.getTransform();
  const k = Math.hypot(m.a, m.b);
  return k > 0.05 && k < 40 ? k : 1;
}

export function drawFishTitle(ctx, x, y, scale, t, o = {}) {
  const T = o.title || defaultTitle();
  const zk = ctxScale(ctx);
  const px = scale * zk; // device px per unit
  const x0 = x - (T.w * scale) / 2, y0 = y - (T.h * scale) / 2;
  const U = (ux, uy) => [x0 + ux * scale, y0 + uy * scale];
  const asmT = T.asmEnd ??= assemblyEnd(T);
  const done = o.assemble === false || t >= asmT;
  const ga = ctx.globalAlpha;
  const alpha = o.alpha ?? 1;
  const p0 = rigStats().pending;
  // the water-glass backing fades in letter by letter as the fish arrive
  if (o.backing !== false) {
    const B = backing(T, px);
    const bx = x0 - B.pad / zk, by = y0 - B.pad / zk;
    const prevS = ctx.imageSmoothingEnabled;
    ctx.imageSmoothingEnabled = false;
    if (done) {
      if (o.shadow !== false) { ctx.globalAlpha = ga * alpha; ctx.drawImage(B.shadow, Math.round(bx * zk) / zk, Math.round((by + scale * 0.32) * zk) / zk, B.cw / zk, B.ch / zk); }
      ctx.globalAlpha = ga * alpha;
      ctx.drawImage(B.canvas, Math.round(bx * zk) / zk, Math.round(by * zk) / zk, B.cw / zk, B.ch / zk);
    } else {
      for (let i = 0; i < T.letters.length; i++) {
        const L = T.letters[i];
        const k = smoothstep(0.55, 1.5, (t - i * ASM.letter) / ASM.dur);
        if (k <= 0.01) continue;
        const sx = Math.max(0, Math.floor((L.x - T.weight) * px + B.pad)), sw = Math.min(B.cw - sx, Math.ceil((L.w + T.weight * 2) * px));
        const dx = bx + sx / zk;
        if (o.shadow !== false) { ctx.globalAlpha = ga * alpha * k; ctx.drawImage(B.shadow, sx, 0, sw, B.ch, Math.round(dx * zk) / zk, Math.round((by + scale * 0.32) * zk) / zk, sw / zk, B.ch / zk); }
        ctx.globalAlpha = ga * alpha * k;
        ctx.drawImage(B.canvas, sx, 0, sw, B.ch, Math.round(dx * zk) / zk, Math.round(by * zk) / zk, sw / zk, B.ch / zk);
      }
    }
    ctx.imageSmoothingEnabled = prevS;
  }
  ctx.globalAlpha = ga * alpha;
  const time = t * (o.speed ?? 1);
  // eels first (the S), then the fish in layout order
  for (const E of T.eels) {
    const pts = eelPts(T, E, time, o);
    if (!pts) continue;
    const chain = pts.map((p) => { const [sx, sy] = U(p.x, p.y); return { x: sx, y: sy }; });
    drawFishRig(ctx, E.g.c, { x: chain[0].x, y: chain[0].y, chain, scale: E.s * scale, time, swimPhase: time * (o.loop ? Math.round(1.1 * o.loop) / o.loop : 1.1), noCull: true, pri: 3 });
  }
  const list = [];
  for (const f of T.fish) {
    const st = fishAt(T, f, time, o);
    if (st) list.push([f, st]);
  }
  // fish out of formation swim over the others
  list.sort((a, b) => (a[1].flying || 0) - (b[1].flying || 0));
  for (const [f, st] of list) {
    const g = f.g, S = f.s * scale;
    let P, ox, oy;
    if (f.upright) { P = { facing: f.facing, angle: 0, m: [f.facing, 0, 0, 1] }; }
    else P = pose(st.a);
    // place the sprite so its box centre sits on the stroke
    const lx = g.cx * S, ly = g.cy * S;
    ox = P.m[0] * lx + P.m[2] * ly; oy = P.m[1] * lx + P.m[3] * ly;
    const [sx, sy] = U(st.x, st.y);
    const rate = 0.9 + f.ph * 0.4;
    const sw = o.loop ? (time * (f.ring ? 1 : Math.max(1, Math.round(rate * o.loop)))) / o.loop + (st.ph ?? f.ph) : time * rate + f.ph + st.speed * time * 1.5;
    drawFishRig(ctx, g.c, {
      x: sx - ox, y: sy - oy, facing: P.facing, turn: 1, angle: P.angle, scale: S, time,
      swimPhase: sw, tailPhase: sw, finPhase: sw * 1.3, speed01: 0.4 + st.speed * 0.6, emotion: 'happy', noCull: true, pri: 3,
    });
  }
  ctx.globalAlpha = ga;
  const ready = rigStats().pending === p0;
  return { ready, done, rect: { x: x0, y: y0, w: T.w * scale, h: T.h * scale } };
}

// Build the sprite sheets a title needs at a size (draws every fish once onto a scratch canvas at the same device
// scale; the fish renderer spends its own per-frame budget). True once nothing is pending.
let scratch = null;
export function warmFishTitle(title, scale, zk = 1) {
  const T = title || defaultTitle();
  scratch ||= ctxOf(makeCanvas(8, 8));
  scratch.setTransform(zk, 0, 0, zk, 0, 0);
  const r = drawFishTitle(scratch, 0, 0, scale, 60, { title: T, assemble: false, breaks: false, backing: false });
  scratch.setTransform(1, 0, 0, 1, 0, 0);
  return r.ready;
}
