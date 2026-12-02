// [menu35] The cinematic TITLE MENU, shown on every launch (before the 3D intro on a new game, before resuming a saved
// one). Behind it, src/game/menuscene.js renders the angler fishing from their boat, seen from behind; over it the
// title "FISHTOP" spelled with fish (src/gfx/fishtitle.js) assembles, and rounded pixel-bubble buttons slide in:
// Continue (only with a save) / New Game (asks first when a save exists) / Settings (the game's Settings window) /
// Credits (CC0 audio sources from assets/sfx/CREDITS.md + the Alagard font), plus a version tag. Mouse (hover, press
// squash, click) and keyboard (Up / Down or W / S, Enter / Space, Esc) navigation; "Gone Fishin'" plays over the
// (OS)cean ambience. Leaving: the camera cranes over the angler's shoulder and dives onto the bobber (Continue: a
// flash, then the live game fades in) or flies off toward the horizon into white (New Game: the 3D intro's white boot
// takes over). Skipped with ?nomenu or ?skipintro (tests, dev pages).
//
// Used by game.js: new TitleMenu(game); menu.update(dt); menu.draw(ctx, uctx) while menu.opaque; menu.drawOver(uctx)
// while menu.overlay (the fade into the game); menu.active false when finished. game.beginPlay() starts the session.
// Test hooks: menu.ready, menu.phase ('boot' | 'menu' | 'leave' | 'reveal' | 'done'), menu.buttonRect(id),
// menu.activate(id), menu.hasSave.

import { audio } from '../core/audio.js';
import { clamp, clamp01, lerp, ease, rectContains } from '../core/math.js';
import { makeCanvas, ctxOf } from '../core/canvas.js';
import * as AE from '../ui/aero.js';
import { drawText, measureText } from '../gfx/font.js';
import { getUiIcon, CURSOR_HOTSPOT } from '../gfx/uiicons.js';
import { drawFishRig } from '../gfx/fishrig.js';
import { compiled } from '../gfx/spritecache.js';
import { SPECIES_BY_ID } from '../fish/species.js';
import { drawFishTitle, warmFishTitle, buildFishTitle } from '../gfx/fishtitle.js';
import { createMenuScene } from './menuscene.js';
import { resetState } from './state.js';

/* global __FISHTOP_VERSION__ */
export const VERSION = typeof __FISHTOP_VERSION__ !== 'undefined' ? __FISHTOP_VERSION__ : 'dev';
const SKIP_KEY = 'fishtop.menu.skipOnce';

// Credits (from assets/sfx/CREDITS.md; every clip is CC0 1.0 or US public domain) + the Alagard font.
export const CREDITS = [
  ['h', 'FISHTOP'],
  ['p', 'A Frutiger Aero voxel fishing game.'],
  ['p', 'Art, code and fish puns made in-house.'],
  ['h', 'Font'],
  ['p', 'Alagard by Hewett Tsoi (pix3m)'],
  ['h', 'Music (CC0, OpenGameArt.org)'],
  ['p', '"Gone Fishin\'" - Memoraphile (You\'re Perfect Studio)'],
  ['p', '"Somewhere in the Elevator" - Peachtea (You\'re Perfect Studio)'],
  ['p', '"Aquaria" - cynicmusic'],
  ['p', '"The Frigid Seas" - joth'],
  ['p', '"The Past (8 Bit Lofi Hip Hop)" - TAD'],
  ['p', '"Entering the Volcano" - umplix'],
  ['p', '"Starlight City" - Zane Little Music'],
  ['h', 'Sound effects (CC0)'],
  ['p', 'Kenney (kenney.nl): Interface Sounds, 51 UI SFX,'],
  ['p', '50 RPG SFX, Casino SFX, Sci-fi Sounds, 85 Jingles'],
  ['p', 'rubberduck: water / splash, 100 CC0 SFX #1 + #2,'],
  ['p', 'metal + wood, SFX loops, creature SFX, RPG SFX'],
  ['p', 'You\'re Perfect Studio (Fisheefects), Memoraphile,'],
  ['p', 'fupi, fvcalderan, pwl, pyranostudios, artisticdude,'],
  ['p', 'jcpmcdonald, bmaczero, farfadet46, cogitollc,'],
  ['p', 'starninjas, bart, antumdeluge, jaggedstone, ignasd,'],
  ['p', 'themightyglider, spiceman, oiboo, rango-mango,'],
  ['p', 'qubodup (jasinski, transitking), randommind,'],
  ['p', 'some-weirdo, kresiek-the-furry, gmason, tinyworlds,'],
  ['p', 'longor'],
  ['h', 'Public domain'],
  ['p', 'US National Park Service: Glacier Bay hydrophone'],
  ['p', 'recordings and the NPS Sound Gallery'],
  ['h', 'Thank you!'],
  ['p', 'Every sound is CC0 1.0 or public domain.'],
  ['p', 'Full list: assets/sfx/CREDITS.md'],
];

const BUTTONS = [
  { id: 'continue', label: 'Continue', icon: 'play', tone: 'green' },
  { id: 'new', label: 'New Game', icon: 'plus', tone: 'aqua' },
  { id: 'settings', label: 'Settings', icon: 'gear', tone: 'aqua' },
  { id: 'credits', label: 'Credits', icon: 'star', tone: 'aqua' },
];

// A save worth continuing: past the opening, or any progress at all.
export function saveHasProgress(st) {
  if (!st) return false;
  return !!(st.tutorialDone || (typeof st.tutorialStep === 'string' && st.tutorialStep && st.tutorialStep !== 'intro')
    || (st.stats?.caught || 0) > 0 || (st.coins || 0) > 0 || (st.stats?.playTime || 0) > 90);
}

// ?nomenu / ?skipintro skip the menu; so does a one-shot flag left by "New Game" (it reloads into the opening)
export function shouldSkipMenu(params) {
  let once = false;
  try { once = sessionStorage.getItem(SKIP_KEY) === '1'; if (once) sessionStorage.removeItem(SKIP_KEY); } catch (e) { once = false; }
  return once || params.has('nomenu') || params.has('skipintro');
}

export class TitleMenu {
  constructor(game) {
    this.game = game;
    this.active = true;
    this.phase = 'boot';
    this.ready = false;
    this.wall = 0;     // seconds since construction
    this.t = 0;        // scene time
    this.titleT = -1.1; // title clock (assembles from 0)
    this.uiT = -2.0;   // buttons slide in from 0
    this.sel = 0;
    this.press = null;
    this.sub = null;   // 'credits' | 'confirm' | null
    this.subT = 0;
    this.leave = null; // {kind, t, dur, action}
    this.revealT = 0;
    this.creditsY = 0;
    this.hasSave = saveHasProgress(game.state);
    this.buttons = BUTTONS.filter((b) => b.id !== 'continue' || this.hasSave).map((b) => ({ ...b, hover: 0, rect: null }));
    if (!this.hasSave) this.buttons.find((b) => b.id === 'new').tone = 'green';
    this.title = buildFishTitle('FISHTOP');
    const st = game.state;
    this.reduced = !!st.settings?.reducedMotion;
    const { W, H } = game.screen;
    this.scene = createMenuScene({ W, H, look: st.character, boat: st.boat || { tier: 0 }, lowPower: !!st.settings?.lowPower, hq: game.params?.has?.('menuhq') });
    this.lastJump = -1;
    this.lastCast = -1;
    try { audio.setMusic('shallows'); audio.setAmbience('oscean', { weather: null, night: false }); } catch (e) { /* audio optional */ }
    const sp = SPECIES_BY_ID.honk;
    this.pointer = sp ? { c: compiled(sp.look, null, sp.id), y: null } : null;
  }

  get opaque() { return this.active && (this.phase === 'boot' || this.phase === 'menu' || this.phase === 'leave'); }
  get overlay() { return this.active && this.phase === 'reveal'; }

  // ---------------------------------------------------------------- layout (logical px)
  layout() {
    const { W, H } = this.game.screen;
    const u = H / 540;
    const titleScale = Math.min((W * 0.62) / this.title.w, (H * 0.205) / 10);
    const bh = Math.max(20, Math.round(25 * u)), bw = Math.round(Math.max(150, 168 * u)), gap = Math.round(9 * u);
    const n = this.buttons.length;
    const bx = Math.round(Math.max(18 * u, W * 0.075)), by0 = Math.round(H * 0.56 - ((n - 1) * (bh + gap)) / 2);
    return { W, H, u, titleScale, tx: W / 2, ty: Math.round(H * 0.2), bw, bh, gap, bx, by0 };
  }
  buttonRect(id) {
    const L = this.layout();
    const i = this.buttons.findIndex((b) => b.id === id);
    if (i < 0) return null;
    return { x: L.bx, y: L.by0 + i * (L.bh + L.gap), w: L.bw, h: L.bh };
  }

  // ---------------------------------------------------------------- update
  update(dt) {
    if (!this.active) return;
    dt = clamp(dt || 0, 0, 1 / 15);
    this.wall += dt;
    const g = this.game, inp = g.input;
    const { W, H } = g.screen;
    if (this.scene.W !== W || this.scene.H !== H) this.scene.resize(W, H);
    if (this.phase === 'boot') {
      const p = this.scene.build(this.wall < 0.2 ? 8 : 32);
      if (this.scene.ready && !this.titleWarm) {
        const L = this.layout();
        const zk = g.screen.scale >= 2 ? 2 : 1;
        this.titleWarm = warmFishTitle(this.title, L.titleScale, zk) && this.warmPointer(L, zk);
        if (this.wall > 25) this.titleWarm = true;
      }
      this.bootP = p;
      if (this.scene.ready && this.titleWarm) { this.phase = 'menu'; this.ready = true; this.fadeT = 0; }
      return;
    }
    if (this.phase === 'reveal') {
      this.revealT += dt;
      if (this.revealT > 0.9) this.finish();
      return;
    }
    const speed = this.reduced ? 0.6 : 1;
    this.t += dt * speed;
    this.titleT += dt;
    this.uiT += dt;
    this.fadeT = (this.fadeT || 0) + dt;
    this.sceneSounds();
    if (this.phase === 'leave') {
      const Lv = this.leave;
      Lv.t += dt;
      // impatient: a click / Enter / Esc cuts the swoop short
      if (Lv.t > 0.3 && Lv.t < Lv.dur - 0.25 && (inp.pressed || inp.keyPressed('Enter') || inp.keyPressed(' ') || inp.keyPressed('Escape'))) { Lv.t = Lv.dur - 0.25; inp.consume?.(); }
      if (Lv.t >= Lv.dur) this.endLeave();
      return;
    }
    // a click or key during the opening fast-forwards the title and buttons
    const early = this.uiT < 0.5;
    if (early && (inp.pressed || inp.keysPressed?.size) && this.wall > 0.6) {
      this.titleT = Math.max(this.titleT, 3.4); this.uiT = Math.max(this.uiT, 0.55);
      inp.consume?.(); inp.keysPressed?.clear?.();
      return;
    }
    // the game's Settings window on top
    if (g.ui?.active) { g.ui.update(dt); this.press = null; return; }
    g.ui?.update(dt);
    if (this.sub) { this.updateSub(dt, inp); return; }
    if (this.uiT < 0.3) return;
    // keyboard
    const n = this.buttons.length;
    const up = inp.keyPressed('ArrowUp') || inp.keyPressed('w'), down = inp.keyPressed('ArrowDown') || inp.keyPressed('s') || inp.keyPressed('Tab');
    if (up || down) { this.sel = (this.sel + (up ? n - 1 : 1)) % n; this.kb = true; audio.play('ui_hover'); }
    if (inp.keyPressed('Enter') || inp.keyPressed(' ')) { this.activate(this.buttons[this.sel].id); return; }
    // mouse
    if (inp.moved) this.kb = false;
    let over = -1;
    for (let i = 0; i < n; i++) { const r = this.buttonRect(this.buttons[i].id); if (r && rectContains(r, inp.x, inp.y)) over = i; }
    if (over >= 0 && !this.kb && over !== this.sel) { this.sel = over; audio.play('ui_hover'); }
    this.over = over;
    if (inp.pressed && over >= 0) { this.press = this.buttons[over].id; inp.consume?.(); }
    if (!inp.down && this.press) {
      const id = this.press;
      this.press = null;
      if (over >= 0 && this.buttons[over].id === id) this.activate(id);
    }
    for (let i = 0; i < n; i++) { const b = this.buttons[i]; b.hover = lerp(b.hover, i === this.sel ? 1 : 0, 1 - Math.exp(-dt * 14)); }
  }

  warmPointer(L, zk) {
    if (!this.pointer) return true;
    const sc = ctxOf(makeCanvas(4, 4));
    sc.setTransform(zk, 0, 0, zk, 0, 0);
    drawFishRig(sc, this.pointer.c, { x: 2, y: 2, facing: 1, turn: 1, scale: this.pointerScale(L), time: 0, swimPhase: 0, noCull: true, pri: 3 });
    return true;
  }
  pointerScale(L) { return 0.62 * L.u; }

  // the scene's own sounds: a fish leaping, the recast, the bobber landing
  sceneSounds() {
    const S = this.scene, t = this.t;
    if (!S.fish?.length) return;
    const k = Math.max(0, Math.floor((t - 3.2 - 2.2) / 5.6));
    for (let j = Math.max(0, k - 1); j <= k + 1; j++) {
      const J = S.jumpAt(j);
      if (j > this.lastJump && t >= J.t0) { this.lastJump = j; audio.play('jump_out', { vol: 0.16 }); }
    }
    const c = t % 15, cyc = Math.floor(t / 15);
    if (c >= 12.6 && this.lastCast < cyc * 2) { this.lastCast = cyc * 2; audio.play('cast', { vol: 0.3 }); }
    if (c >= 13.5 && this.lastCast < cyc * 2 + 1) { this.lastCast = cyc * 2 + 1; audio.play('splash_small', { vol: 0.22 }); }
  }

  // dev / screenshots: jump the clocks (scene t; the title and the buttons follow)
  seek(t) { this.t = t; this.titleT = t - 1.1; this.uiT = t - 2; this.fadeT = Math.max(this.fadeT || 0, t); return this.phase; }

  activate(id) {
    if (this.phase !== 'menu') return;
    audio.play('ui_click');
    if (id === 'continue') this.startLeave('dive', 'continue');
    else if (id === 'new') {
      if (this.hasSave) this.openSub('confirm');
      else this.startLeave('sky', 'new');
    } else if (id === 'settings') this.game.ui?.open('settings');
    else if (id === 'credits') this.openSub('credits');
  }

  openSub(kind) { this.sub = kind; this.subT = 0; this.creditsY = 0; this.subSel = 0; if (kind === 'confirm') audio.play('ui_open'); }
  closeSub() { this.sub = null; audio.play('ui_close'); }

  updateSub(dt, inp) {
    this.subT += dt;
    if (inp.keyPressed('Escape')) { this.closeSub(); return; }
    const R = this.subRects();
    if (this.sub === 'credits') {
      this.creditsY += (inp.wheel || 0) * 14 + dt * 11 + ((inp.key('ArrowDown') ? 1 : 0) - (inp.key('ArrowUp') ? 1 : 0)) * dt * 160;
      this.creditsY = clamp(this.creditsY, 0, R.scrollMax);
      if (inp.pressed) {
        inp.consume?.();
        if (rectContains(R.close, inp.x, inp.y) || !rectContains(R.card, inp.x, inp.y)) this.closeSub();
      }
      if (inp.keyPressed('Enter') || inp.keyPressed(' ')) this.closeSub();
      return;
    }
    // confirm: [Keep my save] [Start over]
    const ids = ['keep', 'wipe'];
    if (inp.keyPressed('ArrowLeft') || inp.keyPressed('ArrowRight') || inp.keyPressed('Tab') || inp.keyPressed('a') || inp.keyPressed('d')) { this.subSel = 1 - this.subSel; audio.play('ui_hover'); }
    let over = -1;
    ids.forEach((id, i) => { if (rectContains(R[id], inp.x, inp.y)) over = i; });
    if (over >= 0 && inp.moved && over !== this.subSel) { this.subSel = over; audio.play('ui_hover'); }
    let pick = null;
    if (inp.pressed) { inp.consume?.(); if (over >= 0) pick = ids[over]; else if (!rectContains(R.card, inp.x, inp.y)) pick = 'keep'; }
    if (inp.keyPressed('Enter') || inp.keyPressed(' ')) pick = ids[this.subSel];
    if (pick === 'keep') this.closeSub();
    else if (pick === 'wipe') { audio.play('ui_click'); this.sub = null; this.startLeave('sky', 'wipe'); }
  }

  startLeave(kind, action) {
    this.phase = 'leave';
    this.leave = { kind, action, t: 0, dur: kind === 'dive' ? 1.7 : 1.9 };
    audio.play('travel_whoosh', { vol: 0.55 });
  }

  endLeave() {
    const g = this.game, a = this.leave.action;
    if (a === 'wipe') {
      // a fresh save: reload straight into the opening (every system starts clean)
      try { resetState(); g.saveDisabled = true; sessionStorage.setItem(SKIP_KEY, '1'); } catch (e) { /* ignore */ }
      this.phase = 'done';
      try { location.reload(); } catch (e) { /* ignore */ }
      return;
    }
    if (this.leave.kind === 'dive') audio.play('splash_small', { vol: 0.5 });
    this.phase = 'reveal';
    this.revealT = 0;
    this.revealCol = this.leave.kind === 'dive' ? '#e8fbff' : '#f5fcff';
    this.scene.dispose();
    try { g.beginPlay(); } catch (e) { console.error(e); }
  }

  finish() {
    this.active = false;
    this.phase = 'done';
    this.scene.dispose();
  }

  // ---------------------------------------------------------------- draw
  // ctx = the logical game canvas (the 3D scene), u = the UI context (the hi-res layer when on, else ctx)
  draw(ctx, u) {
    const { W, H } = this.game.screen;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    if (this.phase === 'boot') { this.drawBoot(ctx); return; }
    const Lv = this.leave;
    const sk = Lv ? clamp01(Lv.t / Lv.dur) : 0;
    const o = { drift: this.reduced ? 0.3 : 1, swoop: sk, swoopKind: Lv?.kind === 'dive' ? 'dive' : 'sky' };
    if (Lv) {
      if (Lv.kind === 'sky') o.exposure = 1 + ease.inQuad(clamp01((sk - 0.45) / 0.55)) * 1.6;
      else o.flash = ease.inQuad(clamp01((sk - 0.8) / 0.2)) * 0.9;
    }
    if (!this.scene.render(ctx, this.t, o)) { ctx.fillStyle = '#f5fcff'; ctx.fillRect(0, 0, W, H); }
    const L = this.layout();
    // the title (fades and floats up as the camera leaves)
    const ta = Lv ? 1 - ease.inQuad(clamp01(sk / 0.35)) : 1;
    if (ta > 0.01 && this.titleT > 0) {
      u.save();
      u.globalAlpha = ta;
      const ty = L.ty - (Lv ? ease.inQuad(clamp01(sk / 0.35)) * 40 * L.u : 0);
      drawFishTitle(u, L.tx, ty, L.titleScale, this.titleT, { title: this.title, breaks: !this.reduced, speed: this.reduced ? 0.6 : 1 });
      u.restore();
    }
    this.drawButtons(u, L, sk);
    // version tag + key hints
    const ua = clamp01(this.uiT / 0.6) * (Lv ? 1 - clamp01(sk / 0.25) : 1);
    if (ua > 0.01) {
      u.globalAlpha = ua;
      const font = 'small';
      drawText(u, 'v' + VERSION, W - Math.round(8 * L.u), H - Math.round(12 * L.u), { font, align: 'right', color: '#ffffff', shadow: '#0a3e74' });
      if (!this.sub) drawText(u, 'Arrows / mouse to pick   Enter to start', L.bx, H - Math.round(12 * L.u), { font, color: '#ffffff', shadow: '#0a3e74' });
      u.globalAlpha = 1;
    }
    if (this.sub) this.drawSub(u, L);
    // fade in from the boot screen
    const f = 1 - ease.inOutQuad(clamp01((this.fadeT || 0) / 0.9));
    if (f > 0.002) { ctx.globalAlpha = f; ctx.fillStyle = '#f5fcff'; ctx.fillRect(0, 0, W, H); ctx.globalAlpha = 1; if (u !== ctx) { u.globalAlpha = f; u.fillStyle = '#f5fcff'; u.fillRect(0, 0, W, H); u.globalAlpha = 1; } }
    // leaving: the sky swoop ends in white, the dive in an aqua-white flash
    if (Lv) {
      const w = Lv.kind === 'sky' ? ease.inQuad(clamp01((sk - 0.55) / 0.45)) : ease.inQuad(clamp01((sk - 0.86) / 0.14)) * 0.85;
      if (w > 0.002) { u.globalAlpha = w; u.fillStyle = Lv.kind === 'sky' ? '#f5fcff' : '#e8fbff'; u.fillRect(0, 0, W, H); u.globalAlpha = 1; }
    }
  }

  // the fade into the game (drawn on top of everything)
  drawOver(u) {
    const { W, H } = this.game.screen;
    const a = 1 - ease.inOutQuad(clamp01(this.revealT / 0.85));
    if (a <= 0.002) return;
    u.globalAlpha = a * (this.leave?.kind === 'dive' ? 0.85 : 1);
    u.fillStyle = this.revealCol || '#f5fcff';
    u.fillRect(0, 0, W, H);
    u.globalAlpha = 1;
  }

  drawBoot(ctx) {
    const { W, H } = this.game.screen;
    ctx.fillStyle = '#f5fcff';
    ctx.fillRect(0, 0, W, H);
    AE.drawAeroGlow?.(ctx, W / 2, H / 2, Math.round(H * 0.4), '#bfeeff', 0.5);
    const b = this.wall, u = H / 540;
    const a = clamp01((b - 0.15) * 3);
    if (a <= 0) return;
    ctx.globalAlpha = a;
    // three bubbles bobbing in turn + a progress capsule
    for (let i = 0; i < 3; i++) {
      const y = H / 2 - Math.round(Math.max(0, Math.sin(b * 5 - i * 0.9)) * 6 * u);
      AE.pixelBubble?.(ctx, W / 2 + (i - 1) * Math.round(16 * u), y, Math.round(5 * u), { tone: ['aqua', 'green', 'sky'][i] });
    }
    const bw = Math.round(90 * u), bh = Math.max(5, Math.round(6 * u)), bx = Math.round(W / 2 - bw / 2), by = Math.round(H / 2 + 16 * u);
    AE.pixelBubbleCapsule?.(ctx, bx, by, bw, bh, { tone: 'white' });
    const pw = Math.round((bw - 2) * clamp01(this.bootP || 0));
    if (pw >= bh) AE.pixelBubbleCapsule?.(ctx, bx + 1, by, pw, bh, { tone: 'aqua' });
    ctx.globalAlpha = 1;
  }

  drawButtons(u, L, sk) {
    const n = this.buttons.length;
    const inp = this.game.input;
    const hiddenBySub = !!this.sub || !!this.game.ui?.active;
    for (let i = 0; i < n; i++) {
      const b = this.buttons[i];
      // slide in from the left, staggered; out again when leaving
      const kIn = ease.outBack(clamp01((this.uiT - i * 0.08) / 0.45));
      const kOut = sk > 0 ? ease.inBack(clamp01((sk - i * 0.04) / 0.3)) : 0;
      if (kIn <= 0.001) continue;
      const r = this.buttonRect(b.id);
      const x = Math.round(r.x - (1 - kIn) * (r.w + L.bx + 20) - kOut * (r.w + L.bx + 20));
      const sel = i === this.sel && !hiddenBySub && this.phase === 'menu';
      const down = this.press === b.id && inp.down && sel;
      this.drawCapsuleButton(u, x, r.y, r.w, r.h, b, sel ? (down ? 'down' : 'hover') : 'normal', L);
    }
    // the little clownfish pointer swims beside the selected button
    if (this.pointer && this.phase === 'menu' && !hiddenBySub && this.uiT > 0.4) {
      const r = this.buttonRect(this.buttons[this.sel].id);
      const ty = r.y + r.h / 2;
      this.pointer.y = this.pointer.y == null ? ty : lerp(this.pointer.y, ty, 0.25);
      const t = this.wall;
      const px = r.x + r.w + Math.round(14 * L.u) + Math.sin(t * 3) * 2 * L.u;
      u.globalAlpha = clamp01((this.uiT - 0.4) * 3);
      drawFishRig(u, this.pointer.c, { x: px, y: this.pointer.y + Math.sin(t * 2.3) * 1.5 * L.u, facing: -1, turn: 1, scale: this.pointerScale(L), time: t, swimPhase: t * 1.6, tailPhase: t * 1.6, speed01: 0.6, emotion: 'happy', noCull: true, pri: 3 });
      u.globalAlpha = 1;
    }
  }

  // A rounded pixel-art capsule button from the bubble kit (src/ui/aero.js): a dark base 2 px below, the glossy
  // capsule (hover = lighter + 1 px lift + a pale halo row, down = squashed onto the base), an icon bubble and a label.
  drawCapsuleButton(u, x, y, w, h, b, state, L) {
    const T = AE.toneOf(b.tone);
    const hov = state === 'hover', down = state === 'down';
    const base = AE.pixelBubbleCanvas(w, h, { tone: { ...T, top: T.edge, mid: T.edge, bot: T.edge, edge: T.edge }, gloss: false, iris: false });
    u.globalAlpha = 0.8; u.drawImage(base, x, y + 2); u.globalAlpha = 1;
    const tone = hov || down ? { ...T, top: mixHex(T.top, '#ffffff', 0.35), mid: mixHex(T.mid, '#ffffff', 0.18), bot: mixHex(T.bot, '#ffffff', 0.08) } : T;
    if (hov) AE.pixelBubbleCapsule(u, x - 1, y - 2, w + 2, h + 2, { tone: { ...T, top: T.glow, mid: T.glow, bot: T.glow, edge: T.glow }, gloss: false, iris: false, alpha: 0.55 });
    const lift = hov ? -1 : down ? 2 : 0;
    if (down) AE.pixelBubbleCapsule(u, x - 1, y + 2, w + 2, h - 2, { tone, iris: true });
    else AE.pixelBubbleCapsule(u, x, y + lift, w, h, { tone, iris: true });
    const cy = y + lift + (down ? -1 : 0);
    // icon in a little glass bubble at the left end
    const d = h - 6;
    const ic = getUiIcon(b.icon);
    AE.pixelBubble(u, x + 3 + d / 2, cy + h / 2, d / 2, { glass: true, tone: 'white' });
    if (ic) u.drawImage(ic, Math.round(x + 3 + d / 2 - ic.width / 2), Math.round(cy + h / 2 - ic.height / 2));
    const font = h >= 30 ? 'big' : h >= 22 ? 'big' : 'normal';
    const ch = AE.capH(font);
    drawText(u, b.label, x + d + 10, Math.round(cy + (h - ch) / 2), { font, color: '#ffffff', shadow: T.shadow });
  }

  subRects() {
    const { W, H } = this.game.screen;
    const u = H / 540;
    if (this.sub === 'credits') {
      const w = Math.round(Math.min(W - 40, 330 * u)), h = Math.round(Math.min(H - 60, 360 * u));
      const card = { x: Math.round(W / 2 - w / 2), y: Math.round(H / 2 - h / 2 + 12 * u), w, h };
      const lh = Math.round(11 * u) + 2;
      const content = CREDITS.length * lh + CREDITS.filter((c) => c[0] === 'h').length * lh * 0.8 + 40 * u;
      const view = h - Math.round(44 * u);
      const cs = Math.round(18 * u);
      return { card, close: { x: card.x + w - cs - 6, y: card.y + 6, w: cs, h: cs }, lh, view, scrollMax: Math.max(0, content - view) };
    }
    const w = Math.round(Math.min(W - 40, 280 * u)), h = Math.round(118 * u);
    const card = { x: Math.round(W / 2 - w / 2), y: Math.round(H * 0.52 - h / 2), w, h };
    const bw = Math.round((w - 36 * u) / 2), bh = Math.round(24 * u), by = card.y + h - bh - Math.round(14 * u);
    return { card, keep: { x: card.x + Math.round(12 * u), y: by, w: bw, h: bh }, wipe: { x: card.x + w - bw - Math.round(12 * u), y: by, w: bw, h: bh } };
  }

  drawSub(u, L) {
    const { W, H } = this.game.screen;
    const R = this.subRects();
    const k = ease.outBack(clamp01(this.subT / 0.3));
    u.globalAlpha = 0.4 * clamp01(this.subT * 4);
    u.fillStyle = '#04304e';
    u.fillRect(0, 0, W, H);
    u.globalAlpha = clamp01(this.subT * 5);
    const c = R.card, dy = Math.round((1 - k) * 18);
    AE.drawAeroPanel(u, c.x, c.y + dy, c.w, c.h, { title: this.sub === 'credits' ? 'Credits' : 'New game?' });
    if (this.sub === 'credits') {
      const top = c.y + dy + Math.round(36 * L.u), bottom = c.y + dy + c.h - Math.round(8 * L.u);
      u.save();
      u.beginPath(); u.rect(c.x + 4, top, c.w - 8, bottom - top); u.clip();
      let y = top + 4 - this.creditsY;
      for (const [kind, text] of CREDITS) {
        if (kind === 'h' && y > top) y += Math.round(R.lh * 0.6);
        if (y > top - 20 && y < bottom + 4) {
          if (kind === 'h') drawText(u, text, c.x + c.w / 2, y, { font: 'normal', align: 'center', color: AE.AERO.ink || '#0c3a52', shadow: '#ffffff' });
          else drawText(u, text, c.x + c.w / 2, y, { font: 'small', align: 'center', color: AE.AERO.inkSoft || '#2a5a78' });
        }
        y += R.lh + (kind === 'h' ? 3 : 0);
      }
      u.restore();
      const hov = rectContains(R.close, this.game.input.x, this.game.input.y);
      AE.pixelBubbleButton(u, R.close.x + R.close.w / 2, R.close.y + dy + R.close.h / 2, R.close.w / 2, { glyph: 'x', tone: 'red', state: hov ? 'hover' : 'normal' });
    } else {
      const lines = ['Start a brand-new game?', 'Your current save will be erased.'];
      lines.forEach((s, i) => drawText(u, s, c.x + c.w / 2, c.y + dy + Math.round((38 + i * 16) * L.u), { font: i ? 'small' : 'normal', align: 'center', color: i ? (AE.AERO.inkSoft || '#2a5a78') : (AE.AERO.ink || '#0c3a52') }));
      const inp = this.game.input;
      for (const [id, label, tone, i] of [['keep', 'Keep my save', 'aqua', 0], ['wipe', 'Start over', 'red', 1]]) {
        const r = R[id];
        const sel = this.subSel === i;
        this.drawCapsuleButton(u, r.x, r.y + dy, r.w, r.h, { label, icon: i ? 'trash' : 'check', tone }, sel ? (inp.down && rectContains(r, inp.x, inp.y) ? 'down' : 'hover') : 'normal', L);
      }
    }
    u.globalAlpha = 1;
  }

  drawCursor(u) {
    const inp = this.game.input;
    if (!inp.inside || this.phase === 'boot') return;
    let name = 'cursor';
    if (this.phase === 'menu' && !this.sub && !this.game.ui?.active && this.over >= 0) name = 'cursor_hand';
    const spr = getUiIcon(name) || getUiIcon('arrow_u');
    if (!spr) return;
    const hs = CURSOR_HOTSPOT[name] || [0, 0];
    u.drawImage(spr, Math.round(inp.x) - hs[0], Math.round(inp.y) - hs[1]);
  }
}

function mixHex(a, b, k) {
  const p = (h) => { const n = parseInt(String(h).slice(1, 7), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
  const x = p(a), y = p(b);
  return '#' + x.map((v, i) => Math.round(v + (y[i] - v) * k).toString(16).padStart(2, '0')).join('');
}
