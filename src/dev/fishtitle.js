// [menu35] Dev preview of the fish title: dist/dev/fishtitle.html
//   ?t=<s> freezes the clock (default: live from 0)  &scale=<px per unit at logical 960x540> (default 11)
//   &zk=<device scale> (default 2)  &asm=0 (already formed)  &bg=sky|cloud|dark  &sync=1 (build sheets at once)
// window.__ft = {ready, done}.
import { ctxOf } from '../core/canvas.js';
import { drawFishTitle, warmFishTitle, buildFishTitle } from '../gfx/fishtitle.js';
import { setLowpolySync } from '../fish/lowpolyfish.js';

export function run(params) {
  const zk = Number(params.get('zk') || 2);
  const W = 960, H = 540;
  const cv = document.getElementById('screen');
  cv.width = W * zk; cv.height = H * zk;
  cv.style.width = W * 2 + 'px'; cv.style.height = H * 2 + 'px';
  const g = ctxOf(cv);
  const scale = Number(params.get('scale') || 11);
  // &L=<letter>&sp=<ids,comma>&mode=line|eel|ring|upright&k=<size> overrides one letter's species (all its strokes)
  let letters = {};
  if (params.get('L')) {
    const ch = params.get('L');
    const base = { ...buildFishTitle.GLYPHS[ch] };
    base.strokes = base.strokes.map((st) => ({ ...st, sp: (params.get('sp') || st.sp.join(',')).split(','), mode: params.get('mode') || st.mode, k: Number(params.get('k') || st.k || 1) }));
    letters = { [ch]: base };
  }
  const T = buildFishTitle(params.get('text') || 'FISHTOP', { letters });
  if (params.get('sync') === '1') setLowpolySync(true);
  const tFix = params.has('t') ? Number(params.get('t')) : null;
  const bg = params.get('bg') || 'sky';
  window.__ft = { ready: false, done: false };
  let t0 = null, warm = false;
  const frame = (now) => {
    requestAnimationFrame(frame);
    g.setTransform(1, 0, 0, 1, 0, 0);
    const grd = g.createLinearGradient(0, 0, 0, cv.height);
    if (bg === 'dark') { grd.addColorStop(0, '#0a2a5a'); grd.addColorStop(1, '#06162e'); }
    else { grd.addColorStop(0, '#1a78e8'); grd.addColorStop(0.55, '#7fd0ff'); grd.addColorStop(1, '#d8f4ff'); }
    g.fillStyle = grd; g.fillRect(0, 0, cv.width, cv.height);
    if (bg === 'cloud') { g.fillStyle = '#ffffff'; g.beginPath(); g.ellipse(cv.width * 0.4, cv.height * 0.3, cv.width * 0.2, cv.height * 0.08, 0, 0, Math.PI * 2); g.fill(); }
    if (!warm) { warm = warmFishTitle(T, scale, zk); if (!warm) return; }
    if (t0 === null) t0 = now;
    const t = tFix ?? (now - t0) / 1000;
    g.setTransform(zk, 0, 0, zk, 0, 0);
    const r = drawFishTitle(g, W / 2, H * 0.32, scale, t, { title: T, assemble: params.get('asm') !== '0' });
    window.__ft = { ready: r.ready, done: r.done, t, rect: r.rect };
  };
  requestAnimationFrame(frame);
}
