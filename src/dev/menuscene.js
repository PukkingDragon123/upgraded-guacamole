// [menu35] Dev preview of the title menu's 3D scene + the fish title (the same calls key art can make):
//   dist/dev/menuscene.html?t=<s> (freeze the scene clock)  &w=960&h=540 (logical size)  &zk=2 (device scale)
//   &title=0 (hide the fish title)  &tt=<s> (title clock; default = t)  &swoop=0..1&kind=dive|sky  &asm=0
// window.__ms = {ready, progress, t}.
import { makeCanvas, ctxOf } from '../core/canvas.js';
import { createMenuScene } from '../game/menuscene.js';
import { drawFishTitle, warmFishTitle } from '../gfx/fishtitle.js';
import { DEFAULT_CHARACTER } from '../gfx/character.js';

import * as CHAR from '../gfx/character.js';
import { setCharacterBudget } from '../gfx/character.js';

// ?posetest=1&yaw=180&scale=2.5: the back-view poses (menuwait / menucast frames / menureel) on a plain sea colour
function poseTest(params) {
  setCharacterBudget(1e9);
  const cv = document.getElementById('screen');
  cv.width = 1920; cv.height = 1080; cv.style.width = '1920px'; cv.style.height = '1080px';
  const g = cv.getContext('2d');
  g.imageSmoothingEnabled = false;
  g.fillStyle = '#3a8fd8'; g.fillRect(0, 0, 1920, 1080);
  const yaw = Number(params.get('yaw') || 180), s = Number(params.get('scale') || 2.5);
  const list = [['menuwait', 0], ['menuwait', 1.8], ['menureel', 0.1], ...[0, 1, 2, 3, 4, 5, 6, 7].map((i) => ['menucast', i * 0.8 / 7 + 0.01])];
  list.forEach(([pose, t], i) => {
    const x = 120 + (i % 6) * 300, y = 470 + Math.floor(i / 6) * 500;
    const A = CHAR.drawCharacter(g, x, y, { pose, t, yaw, scale: s, look: CHAR.DEFAULT_CHARACTER, hideBackFace: true, id: 'pt' + i });
    if (A?.rodTip) { g.fillStyle = '#ff0'; g.fillRect(A.rodTip[0] - 2, A.rodTip[1] - 2, 4, 4); }
  });
  window.__ms = { ready: true };
}

export function run(params) {
  if (params.get('posetest')) { poseTest(params); return; }
  const W = Number(params.get('w') || 960), H = Number(params.get('h') || 540), zk = Number(params.get('zk') || 2);
  const cv = document.getElementById('screen');
  cv.width = W * zk; cv.height = H * zk;
  cv.style.width = (W * zk) / (window.devicePixelRatio || 1) + 'px'; cv.style.height = (H * zk) / (window.devicePixelRatio || 1) + 'px';
  const g = ctxOf(cv);
  const lay = makeCanvas(W, H), lg = ctxOf(lay);
  let look = DEFAULT_CHARACTER;
  try { if (params.get('look')) look = JSON.parse(params.get('look')); } catch (e) { /* default */ }
  const J = (k) => { try { return params.get(k) ? JSON.parse(params.get(k)) : undefined; } catch (e) { return undefined; } };
  const dev = { yaw: params.has('yaw') ? Number(params.get('yaw')) : undefined, rest: J('rest'), bobber: J('bobber'), sun: J('sun'), grouper: J('grouper') };
  const S = createMenuScene({ W, H, look, boat: { tier: Number(params.get('tier') || 0) }, hq: true, dev });
  const tFix = params.has('t') ? Number(params.get('t')) : null;
  const scale = Number(params.get('scale') || 10.5) * (H / 540);
  window.__ms = { ready: false, progress: 0 }; window.__msScene = S;
  let t0 = null, titleOk = params.get('title') === '0';
  const frame = (now) => {
    requestAnimationFrame(frame);
    if (!S.ready) { window.__ms.progress = S.build(40); g.fillStyle = '#f5fcff'; g.fillRect(0, 0, cv.width, cv.height); return; }
    if (!titleOk) { titleOk = warmFishTitle(null, scale, zk); if (!titleOk) return; }
    if (t0 === null) t0 = now;
    const t = tFix ?? (now - t0) / 1000;
    S.render(lg, t, { swoop: Number(params.get('swoop') || 0), swoopKind: params.get('kind') || 'dive' });
    g.imageSmoothingEnabled = false;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.drawImage(lay, 0, 0, W * zk, H * zk);
    if (params.get('title') !== '0') {
      g.setTransform(zk, 0, 0, zk, 0, 0);
      const tt = params.has('tt') ? Number(params.get('tt')) : t;
      drawFishTitle(g, W / 2, H * 0.2, scale, tt, { assemble: params.get('asm') !== '0' });
      g.setTransform(1, 0, 0, 1, 0, 0);
    }
    window.__ms = { ready: true, progress: 1, t, angler: S.angler() };
  };
  requestAnimationFrame(frame);
}
