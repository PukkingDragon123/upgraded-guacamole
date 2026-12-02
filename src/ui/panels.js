// Frutiger Aero UI surfaces & widgets: glossy glass panels, frosted cards, pill buttons, bubbles, chrome.
// Built on the pixel-crisp Aero rasteriser in ./aero.js (hard rounded edges, smooth gradients, specular
// sheen, inner white rim, reflected bottom glow, bubbles, lens-flare sparkles); every texture is cached.
// The function names are historical (drawWood, drawPaper ...); the look is 100% Aero.
//
// drawWood(ctx,x,y,w,h,{tone:'light'|'dark', inset=false, round=1, planks, nails, seams})   glossy glass panel
//   (light = sky glass, dark = deep ocean glass, inset = recessed glass well; planks>1 = glass shelf lines)
// drawPaper(ctx,x,y,w,h,{torn, lined, aged, fold})   frosted white glass card (+1 px shadow right, +2 below)
// drawGlass(ctx,x,y,w,h,{tint, frame:false|true|'brass'|'wood'})                        -> inner rect
// drawBottle(ctx,x,y,w,h,{tint, note=true})  glass capsule                               -> inner rect
// drawBubble(ctx,x,y,w,h,{tailX,tailY, style:'speech'|'thought'})                       -> content rect
// drawWaterBubble(ctx,cx,cy,r)
// drawButton(ctx,x,y,w,h,{label, icon (name|canvas), state:'normal'|'hover'|'down'|'disabled',
//   style:'wood'|'shell'|'paper'|'glass'|'coral' (or an Aero tone: 'aqua'|'green'|'orange'|'red'|'purple'|'white'|'clear'),
//   font, align:'center'|'left'})   pill buttons; an icon-only 'cross' button becomes a red close orb
//   (labels that do not fit are truncated with '..')
// buttonSize(label,{icon,font}) -> {w,h}
// drawSlider(ctx,x,y,w,value,{hover, down}) (height SLIDER_H)                            -> {knob}
// drawToggle(ctx,x,y,on,{hover}) (TOGGLE_W x TOGGLE_H)  glossy switch
// drawBar(ctx,x,y,w,h,value,{color, back, segments})
// drawTooltip(ctx,x,y,text,{maxW, font, fixedFont}) auto-placed near (x,y) inside the canvas -> rect
//   [phase6:ui] text faces follow the UI size (uiFont/fitFont in ./aero.js): buttons, tabs, title pills and tooltips
//   promote 'small' -> 'normal' -> 'big' while the text still fits; pass fixedFont: true to opt out.
// drawTab(ctx,x,y,w,h,{label, icon, active, hover, color})
// drawPlank(ctx,x,y,w,h,{rope, tone, label})  glossy title pill                          -> inner rect
// drawStamp(ctx,x,y,text,{color, angle (radians; |a|>π is read as degrees), font, scale})   glossy sticker centred on x,y
// drawFrame(ctx,x,y,w,h,{style:'wood'|'gold'|'coral'})  glossy picture frame               -> inner rect

import { makeCanvas, ctxOf } from '../core/canvas.js';
import { PixelBuffer } from '../gfx/pixel.js';
import { pack, shade, mix, rgba, luminance } from '../core/color.js';
import { clamp, hash2 } from '../core/math.js';
import { drawText, measureText, wrapText } from '../gfx/font.js';
import { getUiIcon } from '../gfx/uiicons.js';
import {
  AERO, aeroSurface, aeroCached, pixelRoundFill, drawAeroButton, drawAeroBar, drawAeroBubble, drawGlossOrb, toneOf, toneFrom, aeroText, drawSparkle,
  uiFont, fitFont, capH, pixelBubble, pixelBubbleCanvas, circleInsets,
} from './aero.js';

const SKY = ['#0b3f74', '#1a68b0', '#2f8fdc', '#5cc0f4', '#9ee2ff', '#e4f8ff'];
const DEEP = ['#031634', '#082650', '#123f7c', '#1a5ea8', '#3c94d8', '#8fd0ff'];
const FROST = ['#5a8cac', '#9cc8e0', '#cfe9f7', '#e6f6fd', '#f4fbff', '#ffffff'];
const CHROME = ['#2a4258', '#5a7c96', '#8fb0c8', '#c4dcea', '#e6f3fa', '#ffffff'];
const GOLD = ['#5a3608', '#a8680e', '#e0a020', '#ffd04a', '#ffe98a', '#fffbd8'];
const GRASS = ['#164e0e', '#2c8a1c', '#5cc234', '#94e05a', '#c8f590', '#f0ffd8'];

export const UI_COLORS = {
  ink: AERO.ink,
  inkSoft: AERO.inkSoft,
  inkShadow: '#ffffff',
  text: '#ffffff',
  textShadow: '#0a3e74',
  textDim: '#bfe6ff',
  outline: '#0b2a44',
  wood: SKY,
  woodDark: DEEP,
  paper: FROST,
  brass: CHROME,
  gold: GOLD,
  coral: GRASS,
  chrome: CHROME,
  glass: '#9fe6ff',
  sea: '#1f8fc6',
  seaDeep: '#0a3a6e',
  accent: '#ffd25a',
  good: '#4cd06a',
  bad: '#ff4f5e',
  warn: '#ffad33',
  info: '#3ab4ff',
  coin: '#2fd3e8',
  hover: '#e8fbff',
  disabled: '#9aa8b8',
  titleActive: ['#1a6ac0', '#38a8ec', '#8fe0ff'],
  titleInactive: ['#6a8098', '#8aa0b6', '#b4c6d6'],
  shadow: '#06243e',
};

const iconOf = (icon) => (!icon ? null : typeof icon === 'string' ? getUiIcon(icon) : icon);

// Copy of a texture with a soft offset drop shadow baked in (canvas grows by dx, dy).
function withShadow(src, dx, dy, alpha, color = '#06243e') {
  const c = makeCanvas(src.width + dx, src.height + dy);
  const g = ctxOf(c);
  g.drawImage(src, dx, dy);
  g.globalCompositeOperation = 'source-in';
  g.fillStyle = rgba(color, alpha);
  g.fillRect(0, 0, c.width, c.height);
  g.globalCompositeOperation = 'source-over';
  g.drawImage(src, 0, 0);
  return c;
}

// Punch a rounded hole (destination-out) and optionally fill it with another texture.
function withHole(outer, hx, hy, hw, hh, r, inner) {
  const c = makeCanvas(outer.width, outer.height);
  const g = ctxOf(c);
  g.drawImage(outer, 0, 0);
  g.globalCompositeOperation = 'destination-out';
  g.drawImage(aeroSurface(hw, hh, { top: '#000000', mid: '#000000', bot: '#000000', edge: '#000000', r, gloss: 0, rim: 0, glow: 0 }), hx, hy);
  g.globalCompositeOperation = 'source-over';
  if (inner) g.drawImage(inner, hx, hy);
  return c;
}

// ---------------------------------------------------------------- panels ("wood")

export function drawWood(ctx, x, y, w, h, opts = {}) {
  w = Math.round(w); h = Math.round(h);
  if (w < 3 || h < 3) return;
  const dark = opts.tone === 'dark', inset = !!opts.inset;
  const round = opts.round ?? 1;
  const r = Math.min(round <= 0 ? 2 : round === 1 ? 7 : 9, Math.floor(h / 2));
  const planks = opts.planks | 0;
  const key = `wood|${w}|${h}|${dark}|${inset}|${r}|${planks}`;
  const c = aeroCached(key, () => {
    let o;
    if (inset) {
      o = dark
        ? { top: '#06264a', mid: '#0c3866', bot: '#164c80', a: [0.72, 0.62], edge: '#021630', edgeA: 0.8, gloss: 0, rim: 0.25, glow: 0.35, glowColor: '#5ac8ff', inset: true }
        : { top: '#1a5a96', mid: '#2a78b8', bot: '#3a90cc', a: [0.6, 0.5], edge: '#0b3f74', edgeA: 0.75, gloss: 0, rim: 0.3, glow: 0.4, glowColor: '#9fe6ff', inset: true };
    } else {
      o = { tone: dark ? 'dark' : 'sky', gloss: h > 60 ? 0.42 : 0.55, glossH: Math.min(22, Math.round(h * 0.42)), rim: 0.85, glow: 0.5, streak: w > 100 && h > 40, bubbles: w * h > 24000 ? 4 : w * h > 6000 ? 2 : 0, sparkle: w > 70 && h > 40 ? 2 : 0 };
    }
    let tex = aeroSurface(w, h, { ...o, r, seed: w + h * 3 });
    if (planks > 1) {
      // glass shelf lines
      const cc = makeCanvas(w, h);
      const g = ctxOf(cc);
      g.drawImage(tex, 0, 0);
      for (let i = 1; i < planks; i++) {
        const yy = Math.round((i * h) / planks);
        g.fillStyle = 'rgba(2,24,52,0.35)'; g.fillRect(3, yy - 1, w - 6, 1);
        g.fillStyle = 'rgba(255,255,255,0.45)'; g.fillRect(3, yy, w - 6, 1);
      }
      tex = cc;
    }
    return tex;
  });
  ctx.drawImage(c, Math.round(x), Math.round(y));
}

// ---------------------------------------------------------------- frosted cards ("paper")

export function drawPaper(ctx, x, y, w, h, opts = {}) {
  w = Math.round(w); h = Math.round(h);
  if (w < 4 || h < 4) return;
  const lined = !!opts.lined, aged = !!opts.aged, fold = !!opts.fold;
  const c = aeroCached(`paper|${w}|${h}|${lined}|${aged}|${fold}`, () => {
    const base = aeroSurface(w, h, { tone: 'frost', r: Math.min(6, Math.floor(h / 2)), gloss: 0.3, glossH: Math.min(16, Math.round(h * 0.3)), curve: 2, rim: 0.9, glow: 0.3, glowColor: '#bfeaff', bubbles: aged && w * h > 12000 ? 3 : 0, seed: w * 3 + h });
    const cc = makeCanvas(w, h);
    const g = ctxOf(cc);
    g.drawImage(base, 0, 0);
    if (lined) {
      g.fillStyle = 'rgba(80,170,220,0.32)';
      for (let yy = 13; yy < h - 4; yy += 10) g.fillRect(4, yy, w - 8, 1);
      g.fillStyle = 'rgba(120,210,140,0.4)';
      g.fillRect(10, 3, 1, h - 6);
    }
    if (fold) {
      // glossy page curl at the top-right corner
      const F = clamp(Math.round(Math.min(w, h) * 0.2), 4, 10);
      g.clearRect(w - F, 0, F, F);
      for (let i = 0; i < F; i++) for (let j = 0; j <= i; j++) {
        const px = w - F + j, py = i;
        const t = (i + j) / (2 * F);
        g.fillStyle = j === i || i === F - 1 ? '#5aa2cc' : mix('#ffffff', '#9fd8f2', t);
        if (px - (w - F) <= py) g.fillRect(px, py, 1, 1);
      }
    }
    return withShadow(cc, 1, 2, 0.22);
  });
  ctx.drawImage(c, Math.round(x), Math.round(y));
}

// ---------------------------------------------------------------- glass panes

function glassPane(w, h, tint, framed) {
  return aeroSurface(w, h, {
    top: mix(tint, '#ffffff', 0.55), mid: tint, bot: shade(tint, -0.3), a: [0.42, 0.58], edge: framed ? shade(tint, -0.55) : '#0b4a7a', edgeA: framed ? 0.6 : 0.85,
    r: framed ? 2 : 4, gloss: 0.5, glossH: Math.min(18, Math.round(h * 0.4)), rim: 0.6, glow: 0.4, glowColor: mix(tint, '#ffffff', 0.6), streak: true, bubbles: w * h > 3000 ? 2 : 0,
  });
}

export function drawGlass(ctx, x, y, w, h, opts = {}) {
  w = Math.round(w); h = Math.round(h);
  const tint = opts.tint || UI_COLORS.glass;
  const frame = opts.frame === true ? 'brass' : opts.frame || false;
  if (w >= 6 && h >= 6) {
    const c = aeroCached(`glass|${w}|${h}|${tint}|${frame}`, () => {
      if (!frame) return glassPane(w, h, tint, false);
      const rim = aeroSurface(w, h, { tone: frame === 'wood' ? 'aqua' : 'white', r: 5, gloss: 0.7, glossH: Math.round(h * 0.45), rim: 0.9, glow: 0.6 });
      return withHole(rim, 3, 3, w - 6, h - 6, 2, glassPane(w - 6, h - 6, tint, true));
    });
    ctx.drawImage(c, Math.round(x), Math.round(y));
  }
  const fw = frame ? 3 : 2;
  return { x: x + fw, y: y + fw, w: w - fw * 2, h: h - fw * 2 };
}

// ---------------------------------------------------------------- capsule ("bottle")

function bottleGeom(w, h) {
  const neckL = clamp(Math.round(h * 0.42) + 3, 6, 18);
  const shL = clamp(Math.round(h * 0.35), 3, 12);
  return { neckL, shL, bodyEnd: w - neckL - shL };
}

export function drawBottle(ctx, x, y, w, h, opts = {}) {
  w = Math.round(w); h = Math.round(h);
  const tint = opts.tint || '#8ee0c0';
  const note = opts.note !== false;
  if (w >= 24 && h >= 10) {
    const c = aeroCached(`bottle|${w}|${h}|${tint}|${note}`, () => {
      const cc = makeCanvas(w, h);
      const g = ctxOf(cc);
      const capW = Math.max(5, Math.round(h * 0.45));
      g.drawImage(aeroSurface(w - capW + Math.round(h / 2), h, { top: mix(tint, '#ffffff', 0.6), mid: tint, bot: shade(tint, -0.3), a: [0.55, 0.7], edge: shade(tint, -0.6), r: 'pill', gloss: 0.75, glossH: Math.round(h * 0.42), rim: 0.7, glow: 0.6 }), 0, 0);
      g.drawImage(aeroSurface(capW, Math.max(6, h - 4), { tone: 'aqua', r: Math.min(5, Math.floor(capW / 2)), gloss: 0.8, glossH: Math.round(h * 0.34), curve: 1, rim: 0.85, glow: 0.6 }), w - capW, 2);
      if (note) {
        const { bodyEnd } = bottleGeom(w, h);
        const nx = 6, ny = Math.round(h * 0.34), nw = Math.max(6, bodyEnd - 8), nh = Math.max(3, Math.round(h * 0.32));
        g.drawImage(aeroSurface(nw, nh, { tone: 'frost', r: 1, gloss: 0.3, rim: 0.4, glow: 0 }), nx, ny);
        g.fillStyle = AERO.aqua; g.fillRect(nx + Math.round(nw / 2), ny, 1, nh);
      }
      return cc;
    });
    ctx.drawImage(c, Math.round(x), Math.round(y));
  }
  const { bodyEnd } = bottleGeom(w, h);
  return { x: x + 4, y: y + 4, w: bodyEnd - 6, h: h - 8 };
}

// ---------------------------------------------------------------- speech bubble

const INSETS = { 0: [], 1: [1], 2: [2, 1], 3: [3, 2, 1] };
function rr(w, h, r) {
  const ins = INSETS[r] || [];
  return (x, y) => {
    if (x < 0 || y < 0 || x >= w || y >= h) return false;
    const d = Math.min(y, h - 1 - y);
    const k = d < ins.length ? ins[d] : 0;
    return x >= k && x < w - k;
  };
}

function bubbleTex(w, h, tx, ty, style) {
  let side = null;
  if (ty >= h + 2) side = 'b';
  else if (ty <= -3) side = 't';
  else if (tx <= -3) side = 'l';
  else if (tx >= w + 2) side = 'r';
  const maxL = 13;
  let base = null, tip = null;
  if (side === 'b' || side === 't') {
    const bx = clamp(tx, 9, w - 10);
    tip = [clamp(tx, bx - 12, bx + 12), side === 'b' ? Math.min(ty, h + maxL) : Math.max(ty, -maxL)];
    base = [bx, side === 'b' ? h - 2 : 1];
  } else if (side) {
    const by = clamp(ty, 7, h - 8);
    tip = [side === 'r' ? Math.min(tx, w + maxL) : Math.max(tx, -maxL), clamp(ty, by - 10, by + 10)];
    base = [side === 'r' ? w - 2 : 1, by];
  }
  const ox = Math.max(0, tip ? -Math.floor(tip[0]) + 1 : 0), oy = Math.max(0, tip ? -Math.floor(tip[1]) + 1 : 0);
  const CW = Math.max(w, tip ? Math.ceil(tip[0]) + 2 : 0) + ox + 2, CH = Math.max(h, tip ? Math.ceil(tip[1]) + 2 : 0) + oy + 3;
  const body = rr(w, h, h >= 20 ? 3 : h >= 14 ? 2 : 1); // [pixui30] stepped 1-3 px notches
  const circles = [];
  let tri = null;
  if (tip && style === 'thought') {
    const ex = base[0], ey = base[1];
    [[0.38, 3.2], [0.68, 2.3], [0.93, 1.5]].forEach(([t, r]) => circles.push([ex + (tip[0] - ex) * t, ey + (tip[1] - ey) * t, r]));
  } else if (tip) {
    const vertical = side === 'b' || side === 't';
    const [bx, by] = base;
    tri = vertical ? [[bx - 4.5, by], [bx + 4.5, by], tip] : [[bx, by - 4], [bx, by + 4], tip];
  }
  const inTri = (px, py) => {
    if (!tri) return false;
    const [a, b2, c] = tri;
    const s = (p1, p2, p3) => (p1[0] - p3[0]) * (p2[1] - p3[1]) - (p2[0] - p3[0]) * (p1[1] - p3[1]);
    const P = [px, py];
    const d1 = s(P, a, b2), d2 = s(P, b2, c), d3 = s(P, c, a);
    return !((d1 < 0 || d2 < 0 || d3 < 0) && (d1 > 0 || d2 > 0 || d3 > 0));
  };
  const shape = (x, y) => {
    const bx = x - ox, by = y - oy;
    if (body(bx, by)) return true;
    if (inTri(bx + 0.5, by + 0.5)) return true;
    return circles.some(([cx, cy, r]) => { // [bubble34] round pixel thought puffs (pixel circle masks)
      const d = Math.max(3, Math.round(r * 2)), x0 = Math.round(cx - d / 2), y0 = Math.round(cy - d / 2), ins = circleInsets(d);
      const yy = by - y0, xx = bx - x0;
      return yy >= 0 && yy < d && xx >= ins[yy] && xx < d - ins[yy];
    });
  };
  const edgeOf = (m, x, y) => !m(x - 1, y) || !m(x + 1, y) || !m(x, y - 1) || !m(x, y + 1);
  const b = new PixelBuffer(CW, CH);
  const sh = pack('#06345a', 60);
  for (let y = 0; y < CH; y++) for (let x = 0; x < CW; x++) if (!shape(x, y) && shape(x - 1, y - 2)) b.set(x, y, sh);
  const glossH = Math.min(10, Math.round(h * 0.42));
  for (let y = 0; y < CH; y++) {
    for (let x = 0; x < CW; x++) {
      if (!shape(x, y)) continue;
      const by = y - oy;
      let c;
      if (edgeOf(shape, x, y)) c = '#3f8fc4';
      else if (!shape(x, y - 1) || !shape(x - 1, y) || !shape(x, y - 2)) c = '#ffffff';
      else if (!shape(x, y + 1)) c = '#bfe6f8';
      else {
        const t = clamp(by / Math.max(1, h), 0, 1);
        c = by < glossH ? mix('#ffffff', '#f4fbff', by / glossH) : mix('#e8f6fd', '#d2eefa', t);
      }
      b.set(x, y, pack(c));
    }
  }
  if (w > 14 && h > 10) {
    const sx = ox + 4, sy = oy + 3;
    b.set(sx, sy, pack('#ffffff')); b.set(sx + 1, sy, pack('#c8f0ff')); b.set(sx, sy + 1, pack('#c8f0ff'));
  }
  const cv = b.toCanvas();
  cv.ox = ox;
  cv.oy = oy;
  return cv;
}

export function drawBubble(ctx, x, y, w, h, opts = {}) {
  w = Math.round(w); h = Math.round(h); x = Math.round(x); y = Math.round(y);
  const tx = opts.tailX === undefined ? null : Math.round(opts.tailX - x);
  const ty = opts.tailY === undefined ? null : Math.round(opts.tailY - y);
  const style = opts.style === 'thought' ? 'thought' : 'speech';
  const c = aeroCached(`bubble|${w}|${h}|${tx}|${ty}|${style}`, () => bubbleTex(w, h, tx ?? w / 2, ty ?? h / 2, style));
  ctx.drawImage(c, x - c.ox, y - c.oy);
  return { x: x + 5, y: y + 4, w: w - 10, h: h - 8 };
}

export function drawWaterBubble(ctx, cx, cy, r) {
  drawAeroBubble(ctx, cx, cy, r);
}

// ---------------------------------------------------------------- buttons

const STYLE_TONE = { wood: 'aqua', coral: 'green', shell: 'white', paper: 'white', glass: 'clear' };

export function buttonSize(label = '', opts = {}) {
  const font = uiFont(opts.font || 'normal'); // [phase6:ui] sized for the promoted face
  const ic = iconOf(opts.icon);
  const tw = label ? measureText(label, font) : 0;
  const iw = ic ? ic.width + (label ? 4 : 0) : 0;
  const h = font === 'small' ? 15 : font === 'big' ? 21 : 19;
  return { w: Math.max(h, tw + iw + 20), h };
}

export function drawButton(ctx, x, y, w, h, opts = {}) {
  const style = opts.style || 'wood';
  let tone = STYLE_TONE[style] || style;
  const closeBtn = !opts.label && (opts.icon === 'cross');
  if (closeBtn) tone = 'red';
  const ic = iconOf(opts.icon);
  drawAeroButton(ctx, x, y, w, h, { label: opts.label, icon: ic, state: opts.state || 'normal', tone, font: opts.font, fixedFont: opts.fixedFont, align: opts.align, radius: closeBtn ? Math.floor(Math.min(w, h) / 2) : undefined });
}

// ---------------------------------------------------------------- slider (glass track + pearl knob)

export const SLIDER_H = 15;

export function drawSlider(ctx, x, y, w, value, opts = {}) {
  x = Math.round(x); y = Math.round(y); w = Math.max(24, Math.round(w));
  value = clamp(value || 0, 0, 1);
  const x0 = x + 5, x1 = x + w - 5, ty = y + 4, th = 7;
  const kx = Math.round(x0 + value * (x1 - x0));
  ctx.drawImage(aeroSurface(w - 4, th, { top: '#0e3e64', mid: '#1c5a86', bot: '#3a86b4', a: [0.55, 0.45], edge: '#06243e', edgeA: 0.7, r: 'pill', gloss: 0, rim: 0, glow: 0.4, glowColor: '#bff0ff', inset: true }), x + 2, ty);
  const fw = kx - (x + 3);
  if (fw > 2) {
    const fill = aeroSurface(w - 6, th - 2, { tone: 'aqua', r: 'pill', gloss: 0.7, glossH: 2, curve: 0, rim: 0.4, glow: 0.6 });
    ctx.drawImage(fill, 0, 0, fw, th - 2, x + 3, ty + 1, fw, th - 2);
  }
  const hot = opts.hover || opts.down;
  if (hot) {
    pixelRoundFill(ctx, kx - 6, y, 13, 15, 'pill', 'rgba(191,244,255,0.55)'); // [round35] round hover glow
  }
  // [bubble34] a round pixel bubble thumb (13 px; squashed one pixel row while dragged)
  const thumbT = { ...toneOf('white'), bot: hot ? '#bfeaff' : '#a8d8f0', edge: '#0a3e74' };
  if (opts.down) ctx.drawImage(pixelBubbleCanvas(15, 12, { tone: thumbT }), kx - 7, y + 2);
  else ctx.drawImage(pixelBubbleCanvas(13, 13, { tone: thumbT }), kx - 6, y + 1);
  return { knob: { x: kx - 6, y: y + 1, w: 13, h: 13 }, x, y, w, h: SLIDER_H };
}

// ---------------------------------------------------------------- toggle (glossy switch)

export const TOGGLE_W = 28, TOGGLE_H = 22;

export function drawToggle(ctx, x, y, on, opts = {}) {
  x = Math.round(x); y = Math.round(y) + (opts.hover ? -1 : 0);
  const hov = !!opts.hover;
  const c = aeroCached(`toggle|${!!on}|${hov}`, () => {
    const cc = makeCanvas(TOGGLE_W, TOGGLE_H);
    const g = ctxOf(cc);
    const tone = on ? (hov ? { ...toneOf('green'), top: '#eaffc0' } : 'green') : { ...toneOf('glass'), top: hov ? '#f4fcff' : '#e4f4fc', mid: hov ? '#c4e4f6' : '#b4d4e8', bot: hov ? '#94c4e0' : '#86b4d0', edge: '#2a5a80' };
    // [bubble34] a pixel bubble capsule track and a round pixel bubble knob
    g.drawImage(pixelBubbleCanvas(TOGGLE_W, 14, { tone, iris: false }), 0, 4);
    // tiny on/off glyphs
    g.fillStyle = on ? 'rgba(255,255,255,0.95)' : 'rgba(60,111,136,0.75)';
    if (on) g.fillRect(8, 8, 1, 6);
    else { g.fillRect(18, 8, 3, 1); g.fillRect(18, 13, 3, 1); g.fillRect(17, 9, 1, 4); g.fillRect(21, 9, 1, 4); }
    g.drawImage(pixelBubbleCanvas(16, 16, { tone: { ...toneOf('white'), bot: on ? '#c8ecff' : '#b4cede', edge: on ? '#1a5e12' : '#3a6a8a', glow: on ? '#eaffb4' : '#ffffff' }, iris: true }), on ? TOGGLE_W - 16 : 0, 3);
    return cc;
  });
  ctx.drawImage(c, x, y);
  return { x, y, w: TOGGLE_W, h: TOGGLE_H };
}

// ---------------------------------------------------------------- bars

export function drawBar(ctx, x, y, w, h, value, opts = {}) {
  const back = opts.back && luminance(opts.back) > 0.45 ? '#9fcfe8' : undefined;
  drawAeroBar(ctx, x, y, w, Math.max(4, Math.round(h)), value, { color: opts.color || UI_COLORS.good, back, segments: opts.segments });
}

// ---------------------------------------------------------------- tooltip

// [phase6:ui] tooltips use the promoted face (bold 'big' at the default UI size) and wrap wider
export function tooltipSize(text, opts = {}) {
  const font = opts.fixedFont ? opts.font || 'normal' : uiFont(opts.font || 'normal');
  const big = font === 'big';
  const lines = wrapText(text, (opts.maxW || 170) * (big ? 1.45 : 1), font);
  const lh = font === 'small' ? 7 : big ? 13 : 10;
  const tw = Math.max(...lines.map((l) => measureText(l, font)));
  const w = tw + (big ? 20 : 14), h = lines.length * lh + (font === 'small' ? 10 : big ? 12 : 11);
  return { w, h, lines, lh, fold: false, font };
}

export function drawTooltip(ctx, x, y, text, opts = {}) {
  const font = opts.fixedFont ? opts.font || 'normal' : uiFont(opts.font || 'normal');
  const big = font === 'big';
  const { w, h, lines, lh } = tooltipSize(text, opts);
  const CW = ctx.logicalW ?? ctx.canvas.width, CH = ctx.logicalH ?? ctx.canvas.height; // [phase9:ui] the hi-res layer is 2x
  let tx = Math.round(x + 12), ty = Math.round(y + 14);
  if (tx + w > CW - 3) tx = Math.round(x - w - 6);
  if (ty + h > CH - 4) ty = Math.round(y - h - 8);
  tx = clamp(tx, 3, Math.max(3, CW - w - 3));
  ty = clamp(ty, 3, Math.max(3, CH - h - 4));
  const c = aeroCached(`tip|${w}|${h}`, () => withShadow(aeroSurface(w, h, { tone: 'frost', r: Math.min(big ? 8 : 6, Math.floor(h / 2)), gloss: 0.45, glossH: Math.min(big ? 11 : 9, Math.round(h * 0.45)), curve: 1, rim: 0.9, glow: 0.35, glowColor: '#bfeaff' }), 1, 2, 0.25));
  // [bubble34] two little pixel bubbles trail from the pointer to the tooltip's nearest corner
  if (!opts.noTrail) {
    const cx2 = x < tx ? tx : tx + w, cy2 = y < ty ? ty : ty + h;
    const dx = cx2 - x, dy = cy2 - y;
    if (Math.abs(dx) + Math.abs(dy) > 10) { pixelBubble(ctx, x + dx * 0.36, y + dy * 0.36, 2, { tone: 'frost' }); pixelBubble(ctx, x + dx * 0.72, y + dy * 0.72, 3, { tone: 'frost' }); }
  }
  ctx.drawImage(c, tx, ty);
  const px = big ? 10 : 7, py = big ? 6 : 6;
  lines.forEach((l, i) => drawText(ctx, l, tx + px, ty + py + i * lh, { font, color: UI_COLORS.ink, shadow: big ? '#ffffff' : null }));
  return { x: tx, y: ty, w, h };
}

// ---------------------------------------------------------------- tabs

export function drawTab(ctx, x, y, w, h, opts = {}) {
  x = Math.round(x); y = Math.round(y); w = Math.round(w); h = Math.round(h);
  const active = !!opts.active;
  const color = opts.color || '#2f9ee8';
  const hov = !active && !!opts.hover;
  const dy = active ? 0 : hov ? 2 : 3;
  const th = h - dy;
  const tone = active ? toneFrom(color) : hov ? { ...toneOf('clear'), top: '#ffffff', a: [0.85, 0.7] } : toneOf('clear');
  const c = aeroCached(`tab|${w}|${th}|${color}|${active}|${hov}`, () => aeroSurface(w, th, { tone, r: Math.min(6, Math.floor(th / 2)), shape: 'tab', gloss: active ? 0.7 : 0.5, glossH: Math.round(th * 0.48), curve: 1, rim: 0.8, glow: 0.4 }));
  ctx.drawImage(c, x, y + dy);
  const ic = iconOf(opts.icon);
  const label = opts.label || '';
  const iw = ic ? ic.width + (label ? 3 : 0) : 0;
  const font = fitFont(label, 'normal', w - iw - 8, th - 6); // [phase6:ui]
  const tw = label ? measureText(label, font) : 0;
  const ch = capH(font);
  let cx = x + Math.round((w - tw - iw) / 2);
  const cy = y + dy + Math.round((th - ch) / 2) + 1;
  if (ic) {
    ctx.drawImage(ic, cx, cy + Math.round(ch / 2) - Math.floor(ic.height / 2));
    cx += iw;
  }
  if (label) drawText(ctx, label, cx, cy, { font, color: '#ffffff', shadow: active ? shade(color, -0.65) : '#0a4a7e' });
}

// ---------------------------------------------------------------- title pill ("hanging sign")

export function drawPlank(ctx, x, y, w, h, opts = {}) {
  x = Math.round(x); y = Math.round(y); w = Math.round(w); h = Math.round(h);
  const tone = opts.tone === 'dark' ? 'dark' : 'aqua';
  pixelRoundFill(ctx, x + 1, y - 1, w - 2, h + 2, 'pill', 'rgba(191,244,255,0.25)'); // [round35] round halo
  ctx.drawImage(aeroCached(`plank|${w}|${h}|${tone}`, () => aeroSurface(w, h, { tone, r: Math.floor(h / 2), gloss: 0.8, glossH: Math.round(h * 0.46), curve: 2, rim: 0.85, glow: 0.7, sparkle: w > 50 ? 1 : 0 })), x, y);
  if (opts.label) {
    const font = fitFont(opts.label, 'normal', w - 12, h - 8); // [phase6:ui]
    drawText(ctx, opts.label, x + Math.round(w / 2), y + Math.round((h - capH(font)) / 2), { font, align: 'center', color: '#ffffff', shadow: toneOf(tone).shadow });
  }
  return { x: x + 4, y: y + 6, w: w - 8, h: h - 9 };
}

// ---------------------------------------------------------------- glossy sticker ("rubber stamp")

function stampTex(text, color, angle, font) {
  const tw = measureText(text, font), capH = font === 'small' ? 5 : 7;
  const bw = tw + 14, bh = capH + 9;
  const src = makeCanvas(bw, bh);
  const g = ctxOf(src);
  g.drawImage(aeroSurface(bw, bh, { tone: toneFrom(color), r: Math.floor(bh / 2), gloss: 0.8, glossH: Math.round(bh * 0.46), curve: 1, rim: 0.8, glow: 0.6, edge: '#ffffff', edgeA: 1 }), 0, 0);
  drawText(g, text, 7, Math.round((bh - capH) / 2), { font, color: '#ffffff', shadow: shade(color, -0.6) });
  if (Math.abs(angle) < 0.01) return src;
  // 3-shear rotation keeps pixels crisp
  const sd = g.getImageData(0, 0, bw, bh).data;
  const a1 = -Math.tan(angle / 2), b1 = Math.sin(angle);
  const D = Math.ceil(Math.hypot(bw, bh)) + 4, cx = Math.floor(bw / 2), cy = Math.floor(bh / 2), o = Math.floor(D / 2);
  const out = new PixelBuffer(D, D);
  for (let y = 0; y < bh; y++) {
    for (let x = 0; x < bw; x++) {
      const si = (y * bw + x) * 4;
      if (sd[si + 3] < 8) continue;
      let X = x - cx, Y = y - cy;
      X += Math.round(a1 * Y);
      Y += Math.round(b1 * X);
      X += Math.round(a1 * Y);
      out.set(X + o, Y + o, ((sd[si + 3] << 24) | (sd[si + 2] << 16) | (sd[si + 1] << 8) | sd[si]) >>> 0);
    }
  }
  return out.toCanvas();
}

export function drawStamp(ctx, x, y, text, opts = {}) {
  const color = opts.color || '#e8283a';
  let angle = opts.angle ?? -0.14;
  if (Math.abs(angle) > Math.PI) angle = (angle * Math.PI) / 180;
  angle = Math.round(angle * 100) / 100;
  const font = opts.font || 'normal';
  const c = aeroCached(`stamp|${text}|${color}|${angle}|${font}`, () => stampTex(String(text), color, angle, font), 300);
  const k = opts.scale || 1;
  if (k === 1) ctx.drawImage(c, Math.round(x - c.width / 2), Math.round(y - c.height / 2));
  else {
    const dw = Math.round(c.width * k), dh = Math.round(c.height * k);
    ctx.drawImage(c, Math.round(x - dw / 2), Math.round(y - dh / 2), dw, dh);
  }
  if (k <= 1.05 && hash2(Math.round(x), Math.round(y), 3) > 0.3) drawSparkle(ctx, Math.round(x - c.width / 2 + 6), Math.round(y - c.height / 2 + 5), 1, 0.9);
}

// ---------------------------------------------------------------- glossy picture frames

const FRAME_TONE = { wood: 'white', gold: { top: '#fff8c8', mid: '#ffd04a', bot: '#d0880e', edge: '#7a4a06', text: '#ffffff', shadow: '#6a3e04', glow: '#fff6c0', a: [1, 1] }, coral: 'green' };

export function drawFrame(ctx, x, y, w, h, opts = {}) {
  x = Math.round(x); y = Math.round(y); w = Math.round(w); h = Math.round(h);
  const style = opts.style === 'gold' || opts.style === 'coral' ? opts.style : 'wood';
  const fw = style === 'coral' ? 6 : 5;
  if (w >= 14 && h >= 14) {
    const c = aeroCached(`frame|${w}|${h}|${style}`, () => {
      const outer = aeroSurface(w, h, { tone: FRAME_TONE[style], r: 6, gloss: 0.6, glossH: Math.round(h * 0.4), curve: 3, rim: 0.9, glow: 0.6, sparkle: 2 });
      const cc = withHole(outer, fw, fw, w - fw * 2, h - fw * 2, 4, null);
      const g = ctxOf(cc);
      // inner lip: a dark edge so the picture sits inside the glass ([round35] stops short of the round hole corners)
      const q = 3;
      g.fillStyle = style === 'gold' ? 'rgba(90,50,4,0.7)' : 'rgba(10,60,110,0.6)';
      g.fillRect(fw + q, fw - 1, w - fw * 2 - q * 2, 1); g.fillRect(fw - 1, fw + q, 1, h - fw * 2 - q * 2);
      g.fillStyle = 'rgba(255,255,255,0.8)';
      g.fillRect(fw + q, h - fw, w - fw * 2 - q * 2, 1); g.fillRect(w - fw, fw + q, 1, h - fw * 2 - q * 2);
      return cc;
    });
    ctx.drawImage(c, x, y);
  }
  return { x: x + fw, y: y + fw, w: w - fw * 2, h: h - fw * 2 };
}
