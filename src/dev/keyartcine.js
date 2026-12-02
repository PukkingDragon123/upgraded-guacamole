// [menu35] itch.io key art from the title menu's cinematic scene (src/game/menuscene.js) + the fish title
// (src/gfx/fishtitle.js), dispatched by src/dev/keyart.js for presets 'cinecover' and 'cinebanner':
//   cinecover   630 x 500 (k = 1) / 1260 x 1000 (k = 2): from behind the angler on their boat, rod out, the line to a
//               bobber far ahead, a koi leaping, the turbine hills, the FISHTOP fish title on top
//   cinebanner  1920 x 480 (k = 2): the same shot as a wide over-under cutaway: above the waterline the angler from
//               behind, below it schools of different species swimming across over the (OS)cean's grass meadow
// Both are seamless loops of LOOP seconds: window.__ka.frame(u, k) draws loop time u (0..1) and returns a PNG data
// URL; window.__ka.capture(k) is the still (u = STILL_U). The 3D scene renders at half the output size (the game's
// 2x pixels) and is upscaled nearest-neighbour; the title draws at the output's device scale.
//   dev/keyart.html?preset=cinecover&u=0.3 (&k=2) shows one frame (window.__ka.ready when built)
import { makeCanvas, ctxOf } from '../core/canvas.js';
import { createMenuScene } from '../game/menuscene.js';
import { drawFishTitle, buildFishTitle } from '../gfx/fishtitle.js';
import { DEFAULT_CHARACTER, setCharacterBudget } from '../gfx/character.js';
import { drawFishRig } from '../gfx/fishrig.js';
import { compiled } from '../gfx/spritecache.js';
import { SPECIES_BY_ID } from '../fish/species.js';
import { pixelBubble } from '../gfx/pxsprites.js';
import { hash2, bayer, TAU } from '../core/math.js';

const LOOP = 3.6;     // seconds (the angler's waiting sway is exactly one loop)
const STILL_U = 0.3;  // the stills: the koi at the top of its leap

const PRESETS = {
  cinecover: { w: 630, h: 500, rest: [-12, 24, 74, -14, 17, -200, 40], bobber: [75, 0, -160], leap: [[-46, -1, -150], [-16, -1, -146], 17], titleY: 0.17, titleW: 0.88, drift: 0.7, water: 0.4 },
  cinebanner: { w: 960, h: 240, rest: [-16, 14, 120, -110, 3, -200, 25], bobber: [70, 0, -175], leap: [[-90, -1, -210], [-52, -1, -205], 18], titleX: 0.255, titleY: 0.3, titleW: 0.42, cut: 0.655, drift: 0, water: 0.4 },
};

export function runCine(params) {
  const id = params.get('preset');
  const P = PRESETS[id];
  for (const k of ['titleY', 'titleX', 'titleW', 'cut']) if (params.has(k)) P[k] = Number(params.get(k));
  for (const k of ['rest', 'bobber', 'leap']) try { if (params.get(k)) P[k] = JSON.parse(params.get(k)); } catch (e) { /* default */ }
  setCharacterBudget(1e9);
  const cv = document.getElementById('screen');
  const g = ctxOf(cv);
  const title = buildFishTitle('FISHTOP');
  const scene = createMenuScene({ W: P.w / 2, H: P.h / 2, look: DEFAULT_CHARACTER, boat: { tier: Number(params.get('tier') || 0) }, hq: true, dev: { rest: P.rest, bobber: P.bobber, leap: P.leap } });
  const layer = { c: null, g: null };
  const banner = id === 'cinebanner';
  const fish = banner ? schools() : null;

  function draw(u, k) {
    const OW = P.w * k, OH = P.h * k, lw = OW / 2, lh = OH / 2;
    if (cv.width !== OW || cv.height !== OH) { cv.width = OW; cv.height = OH; cv.style.width = OW + 'px'; cv.style.height = OH + 'px'; }
    if (scene.W !== lw || scene.H !== lh) scene.resize(lw, lh); // (angler frames at the new size build on demand: no budget here)
    if (!layer.c || layer.c.width !== lw || layer.c.height !== lh) { layer.c = makeCanvas(lw, lh); layer.g = ctxOf(layer.c); }
    const L = layer.g, t = u * LOOP;
    L.setTransform(1, 0, 0, 1, 0, 0);
    L.globalAlpha = 1;
    scene.render(L, t, { loop: LOOP, drift: P.drift ?? 1, waterSpeed: P.water ?? 1 });
    if (banner) drawUnderwater(L, lw, lh, u, P, fish, scene);
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.imageSmoothingEnabled = false;
    g.drawImage(layer.c, 0, 0, OW, OH);
    // the fish title at the output's device scale (2 px per scene pixel)
    g.setTransform(2, 0, 0, 2, 0, 0);
    const scale = (lw * P.titleW) / title.w;
    drawFishTitle(g, lw * (P.titleX ?? 0.5), lh * P.titleY, scale, t, { title, assemble: false, breaks: false, loop: LOOP });
    g.setTransform(1, 0, 0, 1, 0, 0);
    return cv;
  }

  // build everything at the preset's first size, then report ready
  const k0 = Number(params.get('k') || (banner ? 2 : 1));
  scene.build(1e9);
  draw(Number(params.get('u') ?? STILL_U), k0);
  window.__ka = {
    ready: true, preset: P,
    frame: (u, k = 1) => draw(u, k).toDataURL('image/png'),
    capture: (k = 1) => draw(STILL_U, k).toDataURL('image/png'),
  };
}

// ------------------------------------------------------------------------------------------------ the banner's cutaway
// Schools: rows of little formations repeating every `per` px, swimming `per` px per loop (seamless), three depths.
function schools() {
  const C = (id) => { const sp = SPECIES_BY_ID[id]; return sp ? compiled(sp.look, null, sp.id) : null; };
  const rows = [
    // far (small, washed toward the water colour)
    { ids: ['zebrafish', 'neonpunk'], y: 0.2, dir: -1, per: 120, s: 0.32, n: 5, wash: 0.42 },
    { ids: ['hydrated', 'zebrafish'], y: 0.5, dir: 1, per: 160, s: 0.34, n: 4, wash: 0.38 },
    // mid
    { ids: ['honk', 'gourami', 'parrot'], y: 0.32, dir: 1, per: 240, s: 0.5, n: 3, wash: 0.12 },
    { ids: ['puffer', 'betta', 'unicornfish'], y: 0.64, dir: -1, per: 320, s: 0.52, n: 3, wash: 0.1 },
    // near
    { ids: ['koi', 'angel', 'lionfish'], y: 0.46, dir: 1, per: 480, s: 0.72, n: 2, wash: 0 },
  ];
  rows.forEach((r, i) => { r.c = r.ids.map(C).filter(Boolean); r.x0 = Math.round(hash2(i, 5, 13) * r.per); });
  return rows;
}

function drawUnderwater(g, W, H, u, P, rows, scene) {
  const top = Math.round(H * P.cut), h = H - top;
  // water body: banded blues with ordered dithering between the bands (no smooth gradient, no banding)
  const cols = ['#4cc6f4', '#33aeea', '#2394dc', '#1a7cca', '#1466b4', '#0f529c'];
  const n = cols.length, bandH = h / n;
  for (let i = 0; i < n; i++) { g.fillStyle = cols[i]; g.fillRect(0, Math.floor(top + i * bandH), W, Math.ceil(bandH) + 1); }
  for (let i = 1; i < n; i++) {
    const y0 = Math.floor(top + i * bandH) - 3;
    g.fillStyle = cols[i - 1];
    for (let y = 0; y < 3; y++) for (let x = 0; x < W; x++) if (bayer(x, y0 + y) < (3 - y) / 4) g.fillRect(x, y0 + y + 3, 1, 1);
  }
  // light dapples drifting under the surface (pixel glints, periodic)
  for (let i = 0; i < 70; i++) {
    const x = hash2(i, 1, 4) * W + Math.sin(TAU * (u + hash2(i, 2, 4))) * 5; // sways and returns: seamless
    const y = top + 3 + Math.floor(hash2(i, 3, 4) * h * 0.35);
    const a = 0.5 + 0.5 * Math.sin(TAU * (u * (1 + (i % 3)) + hash2(i, 5, 4)));
    g.globalAlpha = 0.25 + 0.45 * a;
    g.fillStyle = '#d8fbff';
    g.fillRect(Math.round(x), y, 2 + (i % 2), 1);
  }
  g.globalAlpha = 1;
  // the boat's soft shadow straight down under the hull
  const an = scene.angler?.();
  if (an) {
    for (let k = 0; k < 4; k++) {
      g.globalAlpha = 0.07;
      g.fillStyle = '#062c5c';
      g.beginPath();
      g.ellipse(Math.round(an.x), top + 6 + k * 4, 46 - k * 9, 5 + k * 3, 0, 0, TAU);
      g.fill();
    }
    g.globalAlpha = 1;
  }
  // schools
  for (const r of rows) {
    const y = top + r.y * h;
    const base = ((u * r.per * r.dir + r.x0) % r.per + r.per) % r.per;
    for (let x0 = base - r.per; x0 < W + r.per; x0 += r.per) {
      for (let j = 0; j < r.n; j++) {
        const c = r.c[j % r.c.length];
        if (!c) continue;
        const fx = x0 + j * (r.per / r.n) * 0.55 + hash2(j, r.per, 1) * 10;
        const fy = y + (hash2(j, r.per, 2) - 0.5) * h * 0.18 + Math.sin(TAU * (u + j * 0.21)) * 1.5;
        const cyc = Math.max(2, Math.round(LOOP * 1.4));
        const ph = u * cyc + hash2(j, r.per, 3);
        drawFishRig(g, c, { x: fx, y: fy, facing: r.dir, turn: 1, scale: r.s, angle: Math.sin(TAU * (u + j * 0.3)) * 0.05, time: ph, swimPhase: ph, tailPhase: ph, finPhase: ph, speed01: 0.7, emotion: 'happy', noCull: true, pri: 3,
          wash: r.wash ? { color: '#2a8fd8', alpha: r.wash } : null });
      }
    }
  }
  // the (OS)cean's grass meadow along the bottom: rolling pixel hills, tufts swaying, a few flowers
  const gTop = H - Math.round(h * 0.16);
  for (let x = 0; x < W; x++) {
    const hh = Math.round(3 + Math.sin(x * 0.021) * 3 + Math.sin(x * 0.067 + 1) * 1.5);
    const y = gTop + 4 - hh;
    g.fillStyle = '#2a9a44'; g.fillRect(x, y, 1, H - y);
    g.fillStyle = '#5ad05a'; g.fillRect(x, y, 1, 1);
    if (hash2(x, 7, 9) < 0.22) {
      const th = 2 + Math.floor(hash2(x, 8, 9) * 4), sw = Math.round(Math.sin(TAU * (u + x * 0.013)) * 1);
      g.fillStyle = hash2(x, 9, 9) < 0.5 ? '#8ff07a' : '#3cc860';
      for (let k = 1; k <= th; k++) g.fillRect(x + (k > th / 2 ? sw : 0), y - k, 1, 1);
      if (hash2(x, 10, 9) < 0.08) { g.fillStyle = ['#ffffff', '#ffe24a', '#ff8ad0'][Math.floor(hash2(x, 11, 9) * 3)]; g.fillRect(x + sw - 1, y - th - 1, 3, 2); }
    }
  }
  // bubbles rising (periodic)
  for (let i = 0; i < 14; i++) {
    const x = Math.round(hash2(i, 21, 5) * W + Math.sin(TAU * (u * 2 + hash2(i, 22, 5))) * 2);
    const y = Math.round(H - 6 - (((u + hash2(i, 23, 5)) % 1) * (h - 10)));
    const spr = pixelBubble(1 + (i % 3));
    g.drawImage(spr, x - (spr.width >> 1), y - (spr.height >> 1));
  }
  // the waterline: a glossy wavy meniscus (white highlight row over a pale aqua row), periodic
  for (let x = 0; x < W; x++) {
    const yy = top + Math.round(Math.sin(x * 0.045 + TAU * u) * 1.2 + Math.sin(x * 0.11 - TAU * 2 * u) * 0.6);
    g.fillStyle = '#ffffff'; g.fillRect(x, yy - 1, 1, 1);
    g.fillStyle = '#b6f2ff'; g.fillRect(x, yy, 1, 2);
    g.fillStyle = '#76d8f8'; g.fillRect(x, yy + 2, 1, 1);
  }
}
