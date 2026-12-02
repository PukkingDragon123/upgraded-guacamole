// [fishui30] Pixel-art kit for the fishing HUD (meter, catch tube, SHOCK button, banners, bite sign, depth gauge):
// 1 px ink outlines, banded (never gradient) shading, lit top-left and shaded bottom-right rims. [round35] frames and
// halos have ROUNDED pixel corners now (quarter pixel circles in HUD units), never stepped notches.
//
//   pxFrame(ctx, x, y, w, h, o)        a rounded-corner panel drawn with a handful of fillRects (cheap, no cache).
//                                      o: {u (pixel unit), step (corner radius 1..3 -> 3/6/9 units), ink, rim [light, mid, dark],
//                                      fill [top, mid, bottom] bands, bevel (0 = none), alpha}
//   pxHalo(ctx, cx, cy, w, h, col, a)  a rounded halo (3 nested rounded rects, fading)
//   pxDiamond(ctx, cx, cy, r, col, o)  a pixel diamond badge (rarity pips, charge pips)
//   pxCaret(ctx, x, y, s, dir, col)    a small stepped triangle pointer (dir 'down' | 'up' | 'left' | 'right')
//   pxStripes(ctx, x, y, w, h, a, b, s, t)   hazard stripes (diagonal steps), scrolling with t
//   PAL                                 the shared fishing-HUD palette
//   unitOf(S)                           the HUD pixel unit for a screen scale S

import { rgba } from '../core/color.js';
import { cornerInsets, pixelRoundFill } from '../ui/aero.js'; // [round35] rounded pixel corners

export const PAL = {
  ink: '#08203a',
  inkSoft: '#123a5c',
  rim: ['#b8ecff', '#4a9ccc', '#1f5a8a'], // steel-blue frame: light, mid, dark
  navy: ['#2a5f8c', '#174a74', '#0e3558'], // panel fill bands
  water: ['#a8f0ff', '#5fd0f4', '#2ea8e4', '#1a7cc8', '#0f569c', '#0a3c74'], // light -> deep
  calm: ['#e6fff4', '#aef6d8', '#6ee8bc', '#3ccc9c', '#21a07c'],
  coral: ['#ffc2b0', '#ff8a74', '#f0584a', '#c03440'],
  amber: ['#ffe2a0', '#ffb04a', '#f08428', '#b85818'],
  gold: ['#fffbd0', '#ffe46a', '#ffc81e', '#e8920a', '#a85a06'],
  steel: ['#f0f8ff', '#c2d6e6', '#8aa4bc', '#5a7490', '#3a5068'],
  lime: ['#f0ffc8', '#c8f56a', '#8ad83a', '#4fae2a', '#2e7a1e'],
  foam: '#f4fdff',
  kelp: ['#b8e860', '#6cc23a', '#3a8a2a', '#1f5a22'],
};

export const unitOf = (S) => Math.max(1, Math.round(S));

// [round35] A ROUNDED pixel panel (was stepped): every corner is a quarter pixel circle in HUD units (step 1 -> radius
// 2 units, 2 -> 4, 3 -> 6), a 1-unit ink outline, three flat bands clipped to the rounded inside, a light rim tracing
// the top / left curve and a shade rim on the bottom / right. Still a handful of fillRects per call (no cache).
const STEP_R = [0, 3, 6, 9]; // [round35] rounder (capped at half the short side: small plates become capsules)
function rowRuns(h, u, R, fn) {
  // fn(yy, insetPx) per pixel row of a rounded rect of radius R units (unit-grid insets)
  const CI = cornerInsets(R);
  for (let yy = 0; yy < h; yy++) {
    const jt = Math.floor(yy / u), jb = Math.floor((h - 1 - yy) / u);
    const k = jt < R ? CI[jt] : jb < R ? CI[jb] : 0;
    fn(yy, k * u);
  }
}
export function pxFrame(ctx, x, y, w, h, o = {}) {
  const u = o.u ?? 1, st = Math.max(1, Math.min(3, o.step ?? 2));
  x = Math.round(x); y = Math.round(y); w = Math.round(w); h = Math.round(h);
  if (w < 2 * u || h < 2 * u) return;
  const R = Math.max(1, Math.min(STEP_R[st], Math.floor(w / u / 2), Math.floor(h / u / 2)));
  const a0 = ctx.globalAlpha;
  if (o.alpha !== undefined) ctx.globalAlpha = a0 * o.alpha;
  // ink silhouette (rows with the same inset merged into one rect)
  ctx.fillStyle = o.ink || PAL.ink;
  const outer = [];
  rowRuns(h, u, R, (yy, k) => { outer[yy] = k; });
  for (let y0 = 0, yy = 1; yy <= h; yy++) {
    if (yy < h && outer[yy] === outer[y0]) continue;
    const k = outer[y0];
    if (w - 2 * k > 0) ctx.fillRect(x + k, y + y0, w - 2 * k, yy - y0);
    y0 = yy;
  }
  // inside (inset one unit): three flat bands on the rounded inside, then the rims
  const ix = x + u, iy = y + u, iw = w - 2 * u, ih = h - 2 * u, Ri = Math.max(1, R - 1);
  const fill = o.fill || PAL.navy, rim = o.rim || PAL.rim, bev = o.bevel !== 0;
  const bt = Math.max(u, Math.round(ih * (o.topK ?? 0.34))), bb = Math.max(u, Math.round(ih * (o.botK ?? 0.28)));
  const ins = [];
  rowRuns(ih, u, Ri, (yy, k) => { ins[yy] = k; });
  // per row: [inset, band, rim run, edge row]; identical consecutive rows are drawn as one rect
  const desc = (yy) => {
    const k = ins[yy], top = yy < ih / 2;
    const prev = top ? (yy >= u ? ins[yy - u] : iw) : (yy + u < ih ? ins[yy + u] : iw);
    const run = Math.max(u, Math.min((iw - 2 * k) >> 1, prev - k));
    const band = yy < bt ? 0 : yy >= ih - bb ? 2 : 1;
    const edge = yy < u ? 1 : yy >= ih - u ? 2 : 0;
    return [k, band, run, edge, top ? 1 : 0];
  };
  const same = (p, q) => p[0] === q[0] && p[1] === q[1] && p[2] === q[2] && p[3] === q[3] && p[4] === q[4];
  let y0 = 0, d0 = ih > 0 ? desc(0) : null;
  for (let yy = 1; yy <= ih; yy++) {
    const d = yy < ih ? desc(yy) : null;
    if (d && same(d, d0)) continue;
    const [k, band, run, edge, top] = d0, rh = yy - y0, rw = iw - 2 * k;
    if (rw > 0) {
      ctx.fillStyle = fill[band]; ctx.fillRect(ix + k, iy + y0, rw, rh);
      if (bev) {
        if (top) {
          ctx.fillStyle = rim[0]; ctx.fillRect(ix + k, iy + y0, edge === 1 ? rw : run, rh);
          ctx.fillStyle = rim[2]; ctx.fillRect(ix + iw - k - u, iy + y0, u, rh);
        } else {
          ctx.fillStyle = rim[0]; ctx.fillRect(ix + k, iy + y0, u, rh);
          ctx.fillStyle = rim[2];
          if (edge === 2) ctx.fillRect(ix + k + u, iy + y0, rw - u, rh); else ctx.fillRect(ix + iw - k - run, iy + y0, run, rh);
        }
      }
    }
    y0 = yy; d0 = d;
  }
  ctx.globalAlpha = a0;
}

// [round35] a rounded halo: three nested rounded rects fading out (replaces the stepped square halo)
export function pxHalo(ctx, cx, cy, w, h, col, a = 0.5, u = 1) {
  if (a <= 0.01) return;
  const a0 = ctx.globalAlpha;
  for (let i = 3; i >= 1; i--) {
    const pw = Math.round(w / 2 + i * 3 * u), ph = Math.round(h / 2 + i * 3 * u), x = Math.round(cx - pw), y = Math.round(cy - ph);
    ctx.globalAlpha = a0 * a * (0.16 + (3 - i) * 0.1);
    pixelRoundFill(ctx, x, y, pw * 2, ph * 2, Math.min(12, i * 3 * u + 3), col);
  }
  ctx.globalAlpha = a0;
}

// A pixel diamond badge with an ink outline and a lit upper-left facet.
export function pxDiamond(ctx, cx, cy, r, col, o = {}) {
  cx = Math.round(cx); cy = Math.round(cy); r = Math.max(2, Math.round(r));
  const lite = o.lite || '#ffffff', dark = o.dark || PAL.ink;
  ctx.fillStyle = o.ink || PAL.ink;
  for (let i = -r - 1; i <= r + 1; i++) { const hw = r + 1 - Math.abs(i); ctx.fillRect(cx - hw, cy + i, hw * 2 + 1, 1); }
  for (let i = -r; i <= r; i++) {
    const hw = r - Math.abs(i);
    ctx.fillStyle = col; ctx.fillRect(cx - hw, cy + i, hw * 2 + 1, 1);
    if (i < 0) { ctx.fillStyle = lite; ctx.fillRect(cx - hw, cy + i, Math.max(1, hw), 1); }
    else if (i > 0 && hw > 0 && o.shade !== false) { ctx.fillStyle = rgba(dark, 0.35); ctx.fillRect(cx, cy + i, hw + 1, 1); }
  }
}

// A stepped triangle pointer: s rows, tip at (x, y), 1 px ink around it.
export function pxCaret(ctx, x, y, s, dir = 'down', col = '#ffffff', ink = PAL.ink) {
  x = Math.round(x); y = Math.round(y);
  const tri = (n, back, c) => {
    ctx.fillStyle = c;
    for (let i = 0; i < n; i++) { // i = 0 at the tip
      const hw = i, d = i + back;
      if (dir === 'down') ctx.fillRect(x - hw, y - d, hw * 2 + 1, 1);
      else if (dir === 'up') ctx.fillRect(x - hw, y + d, hw * 2 + 1, 1);
      else if (dir === 'left') ctx.fillRect(x + d, y - hw, 1, hw * 2 + 1);
      else ctx.fillRect(x - d, y - hw, 1, hw * 2 + 1);
    }
  };
  tri(s + 1, -1, ink);
  tri(s, 0, col);
}

// Diagonal hazard stripes in a rect (steps of s px), scrolling with t.
export function pxStripes(ctx, x, y, w, h, a, b, s = 4, t = 0) {
  x = Math.round(x); y = Math.round(y);
  const off = Math.floor(t) % (s * 2);
  for (let yy = 0; yy < h; yy++) {
    for (let xx = -s * 2; xx < w; xx += s * 2) {
      const sx = xx + ((yy + off) % (s * 2));
      const x0 = Math.max(0, sx), x1 = Math.min(w, sx + s);
      if (x1 > x0) { ctx.fillStyle = a; ctx.fillRect(x + x0, y + yy, x1 - x0, 1); }
      const x2 = Math.max(0, sx + s), x3 = Math.min(w, sx + s * 2);
      if (x3 > x2) { ctx.fillStyle = b; ctx.fillRect(x + x2, y + yy, x3 - x2, 1); }
    }
  }
}
