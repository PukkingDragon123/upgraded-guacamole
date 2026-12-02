// Fishing controller [simple24]: hook & line, one-time bait, nibbles, a bite you CLICK to hook (battle.js HookBite),
// the meter fight (battle.js: spin the 3D gear to keep the fish's marker in the middle of the meter; press the big
// SHOCK button on the beat), floating boxes (boxreel.js), the slow-motion landing finale and the escape cutscene
// (cinematics.js), and the fight HUD (hud.js + meter.js + the big 3D gear in gear.js).
//
// Controls: move the mouse into the water to cast, click to jig. When the fish bites (the big "!"), click (or Space).
// Then SPIN: circle the mouse (anywhere), roll the wheel, or hold / tap W / Up / R. The fish drags the marker left,
// spinning pushes it right: keep it in the green zone. When a shock is ready the marker freezes and a spark sweeps the
// meter: press Space / click as it crosses the gold notch (CRITICAL), in the green (GOOD); the red ends backfire.
//
// Rod stats (src/game/rods.js rodStats(state, game.stats)) drive everything:
//   lureSpeed -> bite wait (fish notice / sniff / nibble faster, bigger lure radius)
//   luck      -> rarity (luckMul(); game.js multiplies world.rarityBoost by it)
//   control   -> zone width, calmer pull, a wider gold notch     resilience -> less catch bar lost outside the zone
//   strength  -> fish heavier than this pull harder              shock -> power (damage + stun), charges, recharge
// Bait is ONE-TIME USE (src/store/bait.js via game.currentBait()/consumeBait()): one is used at hook-set.
// No bait = a bare hook: fish still bite, attraction is weaker.
//
// Public API (game.js, tutorial, browser overlay): update(dt, worldInput), drawWorld(ctx) [world
// space], drawHud(ctx) [screen space], drawCinematic(ctx) [world space, after fish],
// drawCinematicHud(ctx) [screen space, above the HUD], requestNibble(fish), releaseFish(flee),
// setHook(auto), message(text), crankHint(), luckMul(), landBox(f), partRect(kind) ('meter' | 'bar' | 'shock' | 'gear'),
// and the fields state ('idle'|'nibble'|'bite'|'fight'|'landing'|'box'), busy, fighting, hook {x, y, visible},
// tension, rod, gear (alias reel), hs (the HookBite while a fish bites).
// If the host never calls drawCinematic/drawCinematicHud, drawWorld/drawHud draw them instead.
// Emits through game.onHooked / onFishCaught / onFishEscaped (game.emit 'hooked' | 'caught' | 'escaped').
// [phase9:fishing] Bosses (boss.js): a BossDirector (this.boss) brings each ocean's boss to a hook in the deepest zone
// once its quest is active; the Battle carries a BossFight (health, phases, attacks); summonBoss(id?) for tests.
// All pop-ups are cinematic 3D voxel words (cinematics.js Titles / word3D), never flat 2D text.
// [crate26] Floating crates are fought on the same meter (cratefight.js CrateBattle: click the crate under the hook to
// snag it, spin, shock); some grow legs or turn out to be MIMICS. Landed crates pop out to the rod and go to
// game.onBoxCaught (loot / the chest-cracking minigame) as before. Line LENGTH (line.js): the hook only goes as deep as
// the rod's line reaches (rods.js stats.line + Lab lineReach + Workshop line spools); at the limit the line goes taut,
// the hook stops and a 3D MAX LINE sign shows (lineMaxY(), atMaxLine).

import { TAU, clamp, clamp01, dist, damp, lerp } from '../core/math.js';
import { rng } from '../core/rng.js';
import { rgba } from '../core/color.js';
import { Particles, glowSprite, drawBolt, boltPoints } from '../gfx/particles.js';
import { drawFishRig } from '../gfx/fishrig.js';
import { HOOK, baitSprite, baitHook } from './baitart.js';
import { Crank } from './crank.js';
import { Battle, HookBite, DEFAULT_ROD } from './battle.js';
import { BossDirector, bossVictory } from './boss.js'; // [phase9:fishing] boss fights
import { meterLayout, meterRect, hitShockButton, warmMeter } from './meter.js'; // [simple24] the meter + SHOCK button
import { updateNukeButton, warmNukeButton, nukeCrit, resetNukeButton } from './nukebtn.js'; // [nuke31] the physical button
import { Titles, Finale, EscapeCine, Outro } from './cinematics.js';
import { drawFightScene, drawFightBands, drawBiteCue, drawMessage } from './hud.js';
import { Gear } from './gear.js';
import { landBoxLoot, drawBoxHover } from './boxreel.js';
import { CrateFish, CrateBattle, CratePop, CrateEscape, upgradeTier } from './cratefight.js'; // [crate26]
import { reachY, LINE_BASE } from './line.js'; // [crate26] line length
import { word3D } from './cinematics.js';
import { rodStats, equippedRod } from '../game/rods.js';
import { SPECIES } from '../fish/species.js';
import { FightFX } from './fightfx.js'; // [fishui30] the struggle in the world: splashes, bubbles, sparks, kelp
import { pxFrame, pxCaret, pxStripes, PAL as PXPAL } from './pixui.js'; // [fishui30] the MAX LINE sign board
import { drawText } from '../gfx/font.js';

// A bare hook: no bait equipped. Fish still notice it, just much less eagerly.
const BARE = { kind: 'bare', type: 'bare', id: null, label: 'Bare hook', mods: { attract: 0.55, rarity: 1, sizeBonus: 0, giantMul: 1, luck: 0 } };

export class Fishing {
  constructor(game) {
    this.game = game;
    this.world = game.world;
    this.state = 'idle';
    this.t = 0;
    this.rdt = 1 / 60;
    this.hook = { x: -50, y: -50, angle: 0, av: 0, dip: 0, visible: false };
    this.rodX = 0;
    this.baitSwing = 0; this.baitSwingV = 0;
    this.fish = null;
    this.battle = null;
    this.finale = null;
    this.cine = null;
    this.box = null;
    this.tension = 0;
    this.msg = null;
    this.wasInWater = false;
    this.jig = 0;
    this.cursor = game.world.cursor;
    this.input = game.input;
    this.crank = new Crank();
    this.gear = new Gear(this);
    this.reel = this.gear; // older name
    this.hs = null; // spin-to-hook while a fish bites
    this.holdKind = null; // what the current mouse-button hold is for: 'charge' | 'pull'
    this.fx = new Particles(900); // screen-space effects for the HUD and titles
    this.fx.surfaceY = null;
    this.titles = new Titles(this);
    this.splats = [];
    this.pose = null; this.poseHold = null;
    this.scrolled = false;
    this.hostCine = false; this.hostCineHud = false;
    this.loops = null;
    this.rodC = null; this.rodT = 0;
    this.shockGrab = false;
    this.leanX = 0; this.leanY = 0;
    this.zapLine = null; // the shock travelling down the line {t, dur}
    this.boxHover = null;
    this.lostBait = null;
    this.boss = new BossDirector(this); // [phase9:fishing]
    this.bossWin = null; // the boss victory overlay
    this.atMaxLine = false; this.maxK = 0; this.maxCool = 0; this.maxGhost = null; // [crate26] line length
    this.ffx = new FightFX(this); this.tipBuf = [0, 0, 0, 0]; // [fishui30]
    // [feel35] the cast flight, how long the hook has been away, nibble line twitch, plop / cast cooldowns
    this.castF = null; this.hiddenT = 99; this.ptrSeen = false; this.twitch = 0; this.plopCool = 0; this.landSkip = false;
  }

  // [crate26] Line length: reach in zones (line.js) and the deepest world y the hook may go (Infinity = no limit).
  lineReach() { return this.rod.line ?? LINE_BASE; }
  lineMaxY() {
    let L = null;
    try { L = this.game.ocean?.biome?.deep?.L || null; } catch (e) { L = null; }
    return L ? reachY(L, this.lineReach()) : Infinity;
  }

  // ------------------------------------------------------------------ accessors
  get stats() { return this.game.stats; }
  get busy() { return this.state !== 'idle' || !!this.cine; }
  // (a bite counts: the mouse belongs to the gear while you spin to hook)
  get fighting() { return this.state === 'bite' || this.state === 'fight' || this.state === 'landing' || this.state === 'box'; }
  get fight() { return this.battle; }
  get cam() { return this.game.camera; }
  get boat() { return this.game.boat || null; }
  get particles() { return this.game.particles; }
  get W() { return this.game.screen?.W ?? this.world.W; }
  get H() { return this.game.screen?.H ?? this.world.H; }
  // Equipped rod stats (rods.js rodStats merged with Lab bonuses); refreshed about once a second.
  get rod() { return this.rodC || (this.rodC = this.rodNow()); }

  rodNow() {
    const g = this.game;
    try {
      if (g.state) {
        this.rodLook = equippedRod(g.state)?.look || null;
        return rodStats(g.state, g.stats) || DEFAULT_ROD;
      }
    } catch (e) { /* mock hosts */ }
    return DEFAULT_ROD;
  }

  lureK() { return clamp(this.rod.lureSpeed || 1, 0.5, 3); }

  // Rarity multiplier from the rod's luck (and the bait's luck bonus). game.js: world.rarityBoost *= luckMul().
  luckMul() {
    const b = this.game.currentBait?.();
    return clamp((this.rod.luck || 1) * (1 + (b?.mods?.luck || 0)), 0.2, 12);
  }

  toScreen(x, y) { const c = this.cam; return c?.worldToScreen ? c.worldToScreen(x, y) : [x, y]; }
  toWorld(x, y) { const c = this.cam; return c?.screenToWorld ? c.screenToWorld(x, y) : [x, y]; }
  pointerWorld() { return this.toWorld(this.input.x, this.input.y); }
  zoom() { const c = this.cam; return c?.xform ? c.xform()[0] : 1; }
  viewTop() { const v = this.cam?.view?.(); return v ? v.y0 : this.cam?.scrollY ?? 0; } // [phase4:zoom] real view top

  zoneRadius() {
    const f = this.fish;
    if (!f) return 60;
    return clamp(this.fishLen() * 0.5 * this.zoom() + 28, 56, 180);
  }

  scaleColors() {
    const col = this.fish?.sp?.look?.col || {};
    return [col.body || '#c8e8ff', col.belly || '#ffffff', col.back || col.body || '#9ad8ff'];
  }

  sfx(name, opts) { this.game.audio?.play?.(name, opts); }
  shake(n) { this.cam?.shake?.(n); }

  setPose(pose, hold = 0) {
    if (hold > 0) this.poseHold = { pose, t: hold };
    else this.pose = pose;
    const b = this.boat;
    if (b) b.pose = this.poseHold ? this.poseHold.pose : pose;
  }

  // Camera focus that never shows past the edges of a world without water above (desktop intro).
  focusCam(x, y, zoom, speed) {
    const c = this.cam;
    if (!c?.focus) return;
    if ((this.world.surfaceY === null || this.world.surfaceY === undefined) && !c.open) { // [phase4:zoom] the follow camera clamps to the world itself
      const top = c.scrollY ?? 0, half = this.H / (2 * zoom);
      y = clamp(y, top + half, top + this.H - half);
    }
    c.focus(x, y, zoom, speed);
  }

  scrollTo(y) {
    const c = this.cam;
    if (!c?.scrollTo) return;
    if (!this.scrolled) this.prevScroll = c.scrollTarget ?? c.scrollY ?? 0;
    const target = this.game.surfaceScroll !== undefined ? Math.max(y, this.game.surfaceScroll) : y;
    c.scrollTo(target);
    this.scrolled = true;
  }

  restoreScroll() {
    if (!this.scrolled) return;
    this.scrolled = false;
    this.cam?.scrollTo?.(this.prevScroll ?? 0);
  }

  inkSplat(n = 3, o = {}) {
    for (let i = 0; i < n; i++) {
      this.splats.push({
        x: rng.float(this.W * 0.15, this.W * 0.85), y: rng.float(this.H * 0.18, this.H * 0.75), r: o.big ? rng.int(34, 64) : rng.int(18, 42),
        t: -i * 0.08, max: o.life ?? rng.float(2.2, 3.2), drips: Array.from({ length: rng.int(1, 3) }, () => ({ x: rng.float(-12, 12), w: rng.pick([2, 3]), l: rng.float(6, 18) })),
      });
    }
  }

  rodTip() {
    const b = this.boat, w = this.world;
    if (b?.rodTip && w.surfaceY !== null && w.surfaceY !== undefined && b.visible !== false) {
      const r = b.rodTip();
      if (r && Number.isFinite(r[0]) && Number.isFinite(r[1])) return r;
    }
    return [this.rodX, this.viewTop() - 6];
  }

  // World size of the fish (mouth to tail), for camera framing and HUD rings.
  fishLen(f = this.fish) {
    if (!f) return 30;
    const a = f.anchors;
    let len = (f.sp?.look?.body?.len || 30) * (f.sp?.scale || 1) * f.scale;
    if (a?.mouth && a?.tail) len = Math.max(len * 0.6, dist(a.mouth[0], a.mouth[1], a.tail[0], a.tail[1]) * 1.15);
    return len;
  }

  // Zoom that frames the hooked fish nicely (small fish get a closer look).
  fightZoom() {
    const noSurf = this.world.surfaceY === null || this.world.surfaceY === undefined;
    return clamp((this.W * 0.2) / Math.max(12, this.fishLen()), noSurf ? 1.3 : 1.45, noSurf ? 1.9 : 2.4);
  }

  // Where the fight ends: just under the surface, outboard of the boat on the rod side, so the
  // finale has room for a big arc into the angler's hands.
  landingPoint(f) {
    const w = this.world;
    if (w.surfaceY !== null && w.surfaceY !== undefined) {
      const [rx] = this.rodTip();
      const b = this.boat;
      const half = this.fishLen(f) * 0.4;
      let x = rx + 40;
      if (b && Number.isFinite(b.x)) {
        let out = Math.sign(rx - b.x) || 1;
        const bb = b.bounds?.();
        const edge = (o) => (bb ? (o > 0 ? bb.x + bb.w : bb.x) : b.x + o * 60);
        x = edge(out) + out * (half + 22);
        if (x < 30 || x > w.W - 30) { out = -out; x = edge(out) + out * (half + 22); }
      }
      return { x: clamp(x, 30, w.W - 30), y: w.surfaceY + 14 + half };
    }
    return { x: clamp(f.x, 60, w.W - 60), y: this.viewTop() + this.H * 0.38 };
  }

  // [phase9:fishing] Dev / tests: bring this ocean's boss (or `id`) in for the hook.
  summonBoss(id = null) { return this.boss.summon(id); }
  bossZoom() { return clamp((this.W * 0.36) / Math.max(12, this.fishLen()), 1.05, 1.7); }
  // a 3D word over the hooked fish
  popOver(text, pal, scale = 3) {
    const [sx, sy] = this.fishScreen();
    const len = this.fishLen() * this.zoom();
    const col = { lime: '#c8f56a', red: '#ff8a7a', sun: '#ffe27a', aqua: '#bff8ff' }[pal] || '#ffffff';
    this.titles.pop(text, clamp(sx, 120, this.W - 120), clamp(sy - len * 0.32 - 60, this.battle?.boss ? 150 : 90, this.H - 160), col, { scale });
  }

  startPhase() { /* [simple24] species events are gone: one meter, one spin */ }

  // [simple24] Screen rects of the fight HUD (the fishing lesson brackets them): 'meter', 'bar', 'shock', 'all', 'gear'.
  partRect(kind = 'meter') {
    if (kind === 'gear') return this.gear.rect?.() || null;
    if (this.state !== 'fight' || !this.battle) return null;
    const r = meterRect(this, kind);
    return r && Number.isFinite(r.x) ? r : null;
  }

  crankHint() {
    if (this.box) return this.box.crankHint();
    if (this.state === 'bite') return this.fishScreen();
    return this.battle ? this.battle.crankHint() : [this.input.x, this.input.y];
  }

  // ------------------------------------------------------------------ nibble API
  // Called by fish AI when it wants to start nibbling.
  requestNibble(fish) {
    if (this.state !== 'idle' || this.cine || !this.world.hook.active) return false;
    if (fish.boss && this.game.tutorialActive) return false; // [tut16] no boss during the fishing lesson
    this.fish = fish;
    fish.controlled = true;
    fish.allowTurn = true;
    this.state = 'nibble';
    const sp = fish.sp, lure = this.lureK();
    const [n0, n1] = sp.fight?.nibbles || [1, 3];
    this.nibblesLeft = fish.boss ? 0 : Math.max(0, Math.round(rng.int(n0, n1) / Math.sqrt(lure)));
    // [pace16] a calmer nibble: the first touch after 0.6-1.2 s (was 0.35-0.8 s), so the bite reads as a moment
    this.nibbleT = fish.boss ? 0.3 : rng.float(0.6, 1.2) / lure;
    if (this.game.tutorialActive && !fish.boss) { this.nibblesLeft = Math.max(2, this.nibblesLeft); this.nibbleT = 1.1; } // the lesson: watch it nibble
    this.nibblePhase = 0;
    this.fakeBite = !fish.boss && rng.chance((sp.fight?.fakeBite ?? 0.15) / lure);
    return true;
  }

  // Let go of the current fish (also cancels any cinematic and restores the camera).
  releaseFish(flee = true, emote = null) {
    const f = this.fish || this.cine?.fish || this.finale?.fish;
    const wasFighting = this.fighting || !!this.cine || !!this.finale;
    if (f) {
      f.controlled = false;
      f.allowTurn = false;
      f.forceAngle = undefined;
      f.alpha = Math.max(f.alpha ?? 1, 1);
      f.cooldown = rng.float(10, 20);
      if (flee) { f.startle?.(this.hook.x, this.hook.y); f.setState?.('leave'); f.cruise *= 1.8; }
      if (emote) f.say?.(emote, 1.5);
    }
    if (this.box) this.box.cancel();
    if (this.battle?.crate) this.battle.cancel(); // [crate26]
    this.box = null;
    this.fish = null;
    this.battle = null;
    this.finale = null;
    this.cine = null;
    this.zapLine = null;
    this.hs = null;
    this.state = 'idle';
    this.tension = 0;
    this.stopLoops();
    if (f?.boss) this.boss.rest(false);
    if (wasFighting) this.resetCamera();
  }

  resetCamera() {
    const c = this.cam, g = this.game;
    c?.release?.(2.4); // [pace16] a softer glide back (was 3)
    c?.setLetterbox?.(false);
    this.restoreScroll();
    if (g.timeScaleTarget !== undefined) g.timeScaleTarget = 1;
    if (this.boat) { this.boat.holdFish = null; }
    this.poseHold = null;
    this.setPose('idle');
  }

  message(text, color = '#ffffff', time = 2.2, big = false) { // [pace16] prompts linger (was 1.6 s)
    this.msg = { text, color, t: 0, max: time, big };
  }

  // A small icon pop at a screen point (instead of text): kind 'miss' | 'early' | 'spook' | 'zap'.
  iconPop(kind, x, y) {
    const fx = this.fx;
    if (kind === 'early' || kind === 'miss') {
      fx.ringWave(x, y, 16, '#ff8a7a', { life: 0.35, w: 2 });
      fx.burst(x, y, 8, { colors: ['#ffffff', '#ff8a7a'], speed: 60, g: 0, life: 0.35 });
    } else if (kind === 'spook') {
      fx.ringWave(x, y, 22, '#ffe27a', { life: 0.4, w: 2 });
      fx.speedLines(x, y, 10, { r0: 6, r1: 16, len: [4, 9], color: '#ffffff', life: 0.3 });
    }
    this.titles.pop(kind === 'early' ? '!' : kind === 'spook' ? '!!' : '?', x, y - 14, kind === 'spook' ? '#ffe27a' : '#ff8a7a', { scale: 2 });
  }

  // ------------------------------------------------------------------ update
  update(dt, worldInput) {
    this.t += dt;
    const g = this.game, w = this.world, inp = this.input, c = this.cursor, h = this.hook;
    const ts = g.timeScale;
    const rdt = Math.min(0.1, ts && ts > 0.05 ? dt / ts : dt);
    this.rdt = rdt;
    this.rodT -= rdt;
    if (this.rodT <= 0) { this.rodT = 1; this.rodC = this.rodNow(); }
    if (this.msg) { this.msg.t += rdt; if (this.msg.t > this.msg.max) this.msg = null; }
    this.jig = Math.max(0, this.jig - dt * 0.6);
    w.jig = this.jig;
    this.crank.update(rdt, inp.x, inp.y);
    this.fx.update(rdt);
    this.ffx.update(dt); // [fishui30] world struggle fx (slowed by slow-mo)
    this.titles.update(rdt);
    const wipe = 1 + (this.state === 'fight' ? this.gear.p * 2.5 : 0); // circling wipes the ink faster
    for (const s of this.splats) s.t += rdt * (s.t > 0.3 ? wipe : 1);
    this.splats = this.splats.filter((s) => s.t < s.max);
    if (this.poseHold) {
      this.poseHold.t -= rdt;
      if (this.poseHold.t <= 0) { this.poseHold = null; if (this.boat) this.boat.pose = this.pose || 'idle'; }
    }
    if (this.lostBait) { this.lostBait.t += rdt; if (this.lostBait.t > 1.2) this.lostBait = null; }
    this.maxCool = Math.max(0, this.maxCool - rdt); // [crate26]
    if (!(this.state === 'idle' || this.state === 'nibble')) this.atMaxLine = false;
    this.maxK = damp(this.maxK, this.atMaxLine && this.hook.visible ? 1 : 0, 8, rdt);

    // [feel35] no hook (and no line flying to the top-left corner) until the pointer has been over the game once
    if (!this.ptrSeen && (inp.inside || inp.external)) this.ptrSeen = true;
    const canHook = worldInput && this.ptrSeen && !g.paused && !g.fishingDisabled && !this.cine?.blocksHook;
    this.twitch = Math.max(0, this.twitch - rdt * 5);
    this.plopCool = Math.max(0, this.plopCool - rdt);
    const away = this.hiddenT; // how long the hook was put away before this frame
    // hook follows the cursor (during a bite the fish holds it and the mouse spins the gear)
    if (this.state === 'bite') {
      h.visible = true;
    } else if (this.state === 'idle' || this.state === 'nibble') {
      if (canHook) {
        h.visible = true;
        const px = h.x;
        // [crate26] the line only reaches so deep: past it the hook stops and the line goes taut
        const maxY = this.lineMaxY();
        const over = c.y > maxY + 1;
        if (over && !this.atMaxLine && this.maxCool <= 0 && !this.castF) this.onMaxLine();
        this.atMaxLine = over;
        this.maxGhost = over ? [c.x, c.y] : null;
        const tx = c.x, ty = Math.min(c.y, maxY);
        h.ax = tx; h.ay = ty; // [feel35] the aim (the camera follows it, not the lure in flight)
        // [feel35] a fresh cast (the hook was put away for a while): wind-up, whip, the lure arcs out to the aim and plops in
        if (this.state === 'idle' && !this.castF && away >= 0.5 && this.canFly(tx, ty)) this.startCast(tx, ty);
        if (this.castF && this.stepCast(rdt, tx, ty)) { /* in flight: stepCast placed the hook */ }
        else { h.x = tx; h.y = ty + h.dip; }
        h.av += ((px - h.x) * 0.02 - h.angle * 9 - h.av * 2.5) * dt * 10;
      } else if (this.state === 'idle') {
        h.visible = false;
      }
    } else h.visible = false;
    if (!h.visible) this.castF = null;
    this.hiddenT = h.visible ? 0 : this.hiddenT + rdt;
    h.angle = clamp(h.angle + h.av * dt, -0.9, 0.9);
    h.dip = damp(h.dip, 0, 6, dt);
    this.rodX = damp(this.rodX, h.x, 2.2, dt);
    this.baitSwingV += (-(h.x - (this.prevHX ?? h.x)) * 1.5 - this.baitSwing * 30 - this.baitSwingV * 4) * dt;
    this.baitSwing = clamp(this.baitSwing + this.baitSwingV * dt * 10, -0.8, 0.8);
    this.prevHX = h.x;

    const surf = w.surfaceY;
    const inWater = h.visible && !this.castF && (surf === null || surf === undefined || h.y > surf + 2);
    if (inWater && !this.wasInWater && h.visible && surf !== null && surf !== undefined && this.state === 'idle') {
      // [feel35] the lure is in: a cast flight already splashed; a quick return (the pointer crossed the hotbar, a panel
      // closed) slips back in quietly; otherwise the dangling lure dips in with a small plop (rate-limited)
      if (this.castPlopped) this.castPlopped = false;
      else if (away > 0 && away < 0.5) { this.ffx.lureBubbles(h.x, h.y, 2); }
      else if (this.plopCool <= 0) {
        this.plopCool = 0.35;
        this.sfx('splash_small', { vol: 0.35, pitch: 1.5 });
        this.ffx.plop(h.x, 0.3);
        if (g.state?.stats) g.state.stats.casts++;
      }
    }
    this.wasInWater = inWater;
    const bait = g.currentBait();
    w.hook.x = h.x; w.hook.y = h.y;
    w.hook.active = h.visible && canHook && this.state === 'idle' && !this.castF;
    w.hook.inWater = inWater;
    w.hook.bait = bait || BARE;
    w.hook.radiusMul = (this.stats?.baitRadius ?? 1) * (bait ? 1 : 0.6) * (0.85 + 0.15 * this.lureK());
    if (w.hook.active && inWater) this.lureAssist(dt);
    if (g.tutorialActive) this.tutorialBite(dt, w.hook.active && inWater);

    // floating boxes under the hook
    this.boxHover = null;
    if (this.state === 'idle' && canHook && inWater && g.floaters?.hitHook && !g.tutorialActive) { // [tut16] no box detours in the lesson
      try { this.boxHover = g.floaters.hitHook(h.x, h.y, 7) || null; } catch (e) { this.boxHover = null; }
      if (this.boxHover?.hooked) this.boxHover = null;
    }

    switch (this.state) {
      case 'idle':
        if (canHook && inWater && inp.pressed && !g.ui?.blocking) {
          if (this.boxHover) { this.startBox(this.boxHover); break; }
          // jig the lure
          h.dip = -5;
          g.water?.disturb?.(h.x, h.y, 0.45, 5); // [phase5:water] the twitch ripples the water
          h.av += rng.float(-3, 3);
          this.jig = Math.min(1.5, this.jig + 0.35);
          this.sfx('bubble', { vol: 0.4, pitch: rng.float(1, 1.4) });
          this.particles.bubbles(h.x, h.y, 3);
          this.particles.aeroBubbles?.(h.x, h.y, 2, { w: 2, sizes: [2, 2, 3], speed: [20, 40] });
          this.particles.ring?.(h.x, h.y, 0.3, 'rgba(230,250,255,0.6)', { flat: 1 });
        }
        break;
      case 'nibble': this.updateNibble(dt, canHook); break;
      case 'bite': this.updateBite(dt, canHook); break;
      case 'fight': this.updateFight(dt); break;
      case 'landing': this.updateLanding(dt); break;
      case 'box': this.updateBox(dt); break;
      default: break;
    }
    if (this.ducked && this.state !== 'fight') { this.ducked = false; g.audio?.duck?.(1); } // [feel35] the music comes back
    if (this.zapLine) { this.zapLine.t += rdt; if (this.zapLine.t > this.zapLine.dur + 0.15) this.zapLine = null; }
    this.gear.update(rdt, this.state === 'fight' ? this.battle : this.state === 'box' && this.box?.gearMode === 'box' ? this.box : null);
    if ((this.state === 'idle' && h.visible) || this.state === 'nibble') { this.gear.warm(1); warmNukeButton(this, meterLayout(this)); warmMeter(this); } // cache the spin frames (+ the [nuke31] button) before a bite
    try { this.boss.update(dt); } catch (e) { if (!this.bossErr) { this.bossErr = true; console.error(e); } }
    if (this.bossWin && this.bossWin.update(rdt) === 'done') this.bossWin = null;
    if (this.cine && this.cine.update(dt, rdt) === 'done') this.cine = null;
    if (this.lootPop && this.lootPop.update(rdt) === 'done') this.lootPop = null;
    this.updateLoops();
  }

  // ------------------------------------------------------------------ [feel35] the cast
  // A fresh cast flies from the rod tip: a short wind-up (the angler's cast pose, skipped ahead so the whip lands on
  // the throw), the lure arcs out (the line unspools behind it), plops in above the aim (a small pixel crown, beads,
  // ripple lines, bubbles: no rings), then sinks to the aim. Fish only notice it once it has landed.
  canFly(tx, ty) {
    const s = this.world.surfaceY, b = this.boat;
    if (s === null || s === undefined || !b || b.visible === false || !b.rodTip) return false;
    if (this.game.ocean?.travelState || ty <= s + 2) return false;
    // only when the surface and the rod are framed and the aim is not far below them (deep re-casts just slip in)
    const v = this.cam?.view?.();
    if (v && (s < v.y0 + 4 || ty - s > (v.y1 - v.y0) * 0.75)) return false;
    return true;
  }

  startCast(tx, ty) {
    const b = this.boat;
    this.castF = { t: 0, wind: 0.2, fly: 0, sink: 0.26, x0: 0, y0: 0, ex: tx, ey: 0, sx: tx, sy: ty, stage: 'wind' };
    this.setPose('cast', 0.95);
    if (b) { b.pose = 'cast'; b.lastPose = 'cast'; b.poseT = 0.16; } // the whip (pose frame 4) lands as the lure leaves
    const [rx, ry] = this.rodTip();
    this.hook.x = rx; this.hook.y = ry + 6;
    this.castPlopped = false;
  }

  // Moves the hook along the flight. Returns true while it owns the hook (wind-up, flight, sink).
  stepCast(dt, tx, ty) {
    const C = this.castF, h = this.hook;
    C.t += dt;
    const [rx, ry] = this.rodTip();
    if (C.stage === 'wind') {
      // the lure hangs off the rod tip, swinging back with the wind-up
      h.x = rx - 3; h.y = ry + 5;
      if (C.t >= C.wind) {
        C.stage = 'fly'; C.t = 0;
        C.x0 = rx; C.y0 = ry;
        const s = this.ffx.levelAt(tx) ?? this.world.surfaceY;
        C.ex = tx; C.ey = s;
        const d = Math.hypot(tx - rx, s - ry);
        C.fly = clamp(0.24 + d / 700, 0.26, 0.55);
        C.apex = Math.min(ry, s) - clamp(14 + d * 0.22, 16, 70);
        this.sfx('cast', { vol: 0.5, pitch: clamp(1.25 - d / 900, 0.85, 1.2) });
      }
      return true;
    }
    if (C.stage === 'fly') {
      // aim drift during the flight bends the landing spot along with the pointer
      C.ex = lerp(C.ex, tx, Math.min(1, dt * 6));
      const u = clamp01(C.t / C.fly), e = u * (2 - u) * 0.35 + u * 0.65; // a touch of ease-out
      const mx = (C.x0 + C.ex) / 2;
      h.x = (1 - e) * (1 - e) * C.x0 + 2 * (1 - e) * e * mx + e * e * C.ex;
      h.y = (1 - e) * (1 - e) * C.y0 + 2 * (1 - e) * e * C.apex + e * e * C.ey;
      if (u >= 1) {
        C.stage = 'sink'; C.t = 0; C.sx = h.x; C.sy = C.ey;
        const d = Math.hypot(C.ex - C.x0, C.ey - C.y0), p = clamp(0.35 + d / 260, 0.35, 1);
        this.ffx.plop(h.x, p);
        this.particles.aeroBubbles?.(h.x, C.ey + 6, 2, { w: 3, sizes: [2, 2, 3] });
        this.sfx('splash_small', { vol: 0.32 + p * 0.25, pitch: 1.45 - p * 0.3 });
        this.game.water?.disturb?.(h.x, C.ey + 1, 0.3 + p * 0.3, 5);
        this.plopCool = 0.35; this.castPlopped = true;
        const st = this.game.state?.stats;
        if (st) st.casts++;
        h.av += (Math.random() - 0.5) * 3;
      }
      return true;
    }
    // sink: a quick ease down to the aim with a trickle of bubbles
    const u = clamp01(C.t / C.sink), e = 1 - (1 - u) * (1 - u) * (1 - u);
    h.x = lerp(C.sx, tx, e); h.y = lerp(C.sy + 2, ty, e) + h.dip;
    if (Math.random() < dt * 30) this.ffx.lureBubbles(h.x, h.y - 3, 1);
    if (u >= 1) this.castF = null;
    return true;
  }

  // The tutorial's first casts must get a bite: if nothing is keen on the bait for a few seconds, a friendly 'intro'
  // fish (Noobikarp: curious, greedy, bites at once) swims in from just outside the view and goes for the hook.
  tutorialBite(dt, fishing) {
    const school = this.game.school, h = this.hook;
    if (!fishing || this.state !== 'idle' || !school?.spawn) { this.tutWait = Math.min(this.tutWait || 0, 1.5); return; }
    const keen = school.fishes.some((f) => !f.controlled && (f.state === 'interest' || f.state === 'sniff'));
    this.tutWait = keen ? Math.min(this.tutWait || 0, 1) : (this.tutWait || 0) + dt;
    if (this.tutWait < 3.5) return;
    this.tutWait = 0;
    // an intro fish already around goes for it again; otherwise one swims in
    const old = school.fishes.find((f) => !f.controlled && !f.hero && f.quirks?.has?.('intro') && f.state !== 'leave' && f.alpha > 0.5);
    if (old) { old.cooldown = 0; old.interest = 2.5; old.setState?.('interest'); return; }
    const sp = SPECIES.find((s) => s.quirks?.includes('intro') && s.biome === this.world.biome) || SPECIES.find((s) => s.quirks?.includes('intro'));
    if (!sp) return;
    try {
      const side = rng.chance(0.5) ? -1 : 1;
      const v = this.cam?.view?.();
      const x = v ? (side < 0 ? v.x0 - 20 : v.x1 + 20) : h.x + side * 140;
      const f = school.spawn(sp, { x: clamp(x, 20, this.world.W - 20), y: h.y + rng.float(4, 20), z: 0.05, fromFog: false });
      f.y = h.y + rng.float(4, 20); f.z = 0.05;
      f.facing = -side; f.turn = f.facing;
      f.cooldown = 0; f.noticeT = 0;
      f.interest = 2.5;
      f.setState?.('interest');
    } catch (e) { console.error(e); }
  }

  // Faster lures (rod lureSpeed > 1): nearby fish notice, sniff and commit sooner.
  lureAssist(dt) {
    const k = this.lureK() - 1;
    if (k <= 0.01) return;
    const list = this.game.school?.fishes || this.world.fishes || [];
    for (const f of list) {
      if (f.controlled) continue;
      if (f.state === 'sniff' && f.sniffT > 0) f.sniffT -= dt * k;
      else if (f.noticeT > 0) f.noticeT -= dt * k;
    }
  }

  updateLoops() {
    const fighting = (this.state === 'fight' && !!this.battle) || this.state === 'box' || (this.state === 'bite' && !!this.hs);
    if (fighting && !this.loops) {
      const a = this.game.audio;
      this.loops = { reel: a?.loop?.('reel'), tension: a?.loop?.('tension') };
    }
    if (!this.loops) return;
    if (!fighting) { this.stopLoops(); return; }
    this.loops.reel?.set?.(clamp01(this.gear.p * 0.9));
    this.loops.tension?.set?.(clamp01((this.tension - 0.45) * 1.8));
  }

  stopLoops() {
    if (!this.loops) return;
    this.loops.reel?.stop?.();
    this.loops.tension?.stop?.();
    this.loops = null;
  }

  updateNibble(dt, canHook) {
    const f = this.fish, h = this.hook, g = this.game, inp = this.input;
    if (!f || !canHook || !this.world.hook.inWater) { this.releaseFish(true); return; }
    // spooked by big movements
    if (!f.boss && this.cursor.speed > 260 * (this.stats?.calm ?? 1) * (g.tutorialActive ? 2.5 : 1)) {
      this.iconPop('spook', ...this.toScreen(f.x, f.y));
      this.releaseFish(true, '!');
      return;
    }
    const side = f.x < h.x ? -1 : 1;
    const mouthOff = f.boss ? this.fishLen(f) * 0.42 : 9 * f.scale + 4;
    this.nibbleT -= dt;
    let tx = h.x + side * (mouthOff + 6);
    const ty = h.y + 1;
    if (this.nibblePhase > 0) {
      this.nibblePhase -= dt;
      tx = h.x + side * mouthOff;
      if (this.nibblePhase <= 0.08 && !this.nibbled) {
        this.nibbled = true;
        this.game.water?.disturb?.(h.x, h.y, 0.3, 4); // [phase5:water]
        h.dip = 3 + rng.float(0, 2);
        h.av += rng.float(-2, 2);
        f.chompT = 0.15;
        this.twitch = 1; // [feel35] the line twitches with each nibble
        this.ffx.lureBubbles(h.x, h.y, 2);
        this.sfx('nibble', { pitch: rng.float(0.9, 1.2) });
        this.particles.bubbles(h.x, h.y, 2, { size: 1 });
        this.particles.ring?.(h.x, h.y, 0.25, 'rgba(230,250,255,0.5)', { flat: 1 });
        this.particles.glint?.(h.x + rng.float(-3, 3), h.y + rng.float(-2, 4), { len: 3 });
      }
    }
    f.facing = -side;
    f.lookAt(h.x, h.y);
    f.vx = (tx - f.x) * 8; f.vy = (ty - f.y) * 8;
    f.x = damp(f.x, tx, 14, dt); f.y = damp(f.y, ty, 14, dt);
    f.z = damp(f.z, 0, 2, dt);
    f.feel('happy', 0.2);
    if (this.nibbleT <= 0) {
      if (this.nibblesLeft > 0) {
        this.nibblesLeft--;
        this.nibblePhase = 0.32;
        this.nibbled = false;
        this.nibbleT = rng.float(0.75, 1.5) / this.lureK(); // [pace16] was 0.45-1.1 s between nibbles
        if (this.fakeBite && this.nibblesLeft === 1) { h.dip = 8; this.twitch = 1.4; f.say('!', 0.4); this.sfx('nibble', { pitch: 0.7 }); this.cam?.rumble?.(0.6, 0.1); this.fakeBite = false; }
      } else {
        this.state = 'bite';
        this.game.water?.disturb?.(h.x, h.y, 0.9, 8); // [phase5:water] the strike
        this.hs = new HookBite(this, f);
        this.biteT = this.biteMax = this.hs.window;
        this.gear.reset();
        h.dip = 10;
        f.feel('determined', 1);
        f.chompT = 0.3;
        this.sfx('bite');
        this.sfx('splash_small', { vol: 0.4, pitch: 0.75 }); // [feel35] the strike: a hit-stop, a rumble and a low splash under the bite
        this.cam?.hitstop?.(0.08);
        this.cam?.rumble?.(1.6, 0.26);
        this.shake(2);
        this.twitch = 1.6;
        this.ffx.lureBubbles(h.x, h.y, 5);
        this.particles.bubbles(h.x, h.y, 6);
        this.particles.aeroBubbles?.(h.x, h.y, 4, { w: 4, sizes: [2, 3, 3, 4] });
        this.particles.ringWave?.(h.x, h.y, 16, '#ffe27a', { life: 0.3, w: 2 });
        if (rng.chance(this.stats?.autoHook ?? 0)) { this.setHook(true); return; }
      }
    }
    if (inp.pressed && !g.ui?.blocking && this.state === 'nibble' && !g.tutorialActive) { // (the lesson never punishes an early click)
      this.iconPop('early', inp.x, inp.y);
      this.sfx('escape', { vol: 0.5 });
      this.releaseFish(true, 'cross');
    }
  }

  // The fish has the bait: click (or Space) before the window closes.
  updateBite(dt, canHook) {
    const f = this.fish, h = this.hook, hs = this.hs, inp = this.input, g = this.game;
    if (!f || !hs) { this.releaseFish(true); return; }
    const r = hs.update(dt);
    this.biteT = hs.window - hs.t;
    this.tension = hs.tension;
    // the fish tugs and shakes on the hook
    const side = f.x < h.x ? -1 : 1;
    const tug = Math.max(0, Math.sin(this.t * 11)) * 3;
    f.x = damp(f.x, h.x + side * ((f.boss ? this.fishLen(f) * 0.42 : 8 * f.scale + 3) + tug), 16, dt);
    f.y = damp(f.y, h.y + 2 + Math.sin(this.t * 23) * 1.2, 16, dt);
    f.facing = -side;
    f.feel('determined', 0.2);
    this.focusCam(lerp(f.x, h.x, 0.5), f.y, this.fightZoom() * 0.9, 1.8);
    h.dip = Math.max(h.dip, 4 + tug + Math.sin(this.t * 40) * 2);
    this.twitch = Math.max(this.twitch, 0.25 + tug / 6); // [feel35] the line thrums while it tugs
    if (rng.chance(dt * 14)) this.particles.bubbles(h.x, h.y, 1, { size: 1 });
    const click = (inp.pressed || inp.keyPressed?.(' ')) && !g.ui?.blocking && canHook !== false;
    if (click) { inp.consume?.(); this.setHook(false); return; }
    if (r === 'slow') this.hookFail('slow');
  }

  // Too slow: the fish lets go.
  hookFail(kind) {
    const f = this.fish;
    const [sx, sy] = this.toScreen(f.x, f.y);
    this.iconPop('miss', sx, sy);
    this.titles.pop('TOO SLOW!', sx, sy - 34, '#ff8a7a', { scale: 2 });
    this.sfx('escape', { vol: 0.6 });
    this.releaseFish(true, 'music');
    void kind;
  }

  // ------------------------------------------------------------------ hook-set
  setHook(auto = false) {
    const g = this.game, f = this.fish;
    if (!f || this.state === 'fight' || this.state === 'landing') return;
    this.sp = f.sp;
    this.rodC = this.rodNow();
    // one-time bait: used up the moment the hook bites
    const bait = g.currentBait?.() || null;
    this.usedBait = bait;
    if (bait) {
      try { g.consumeBait?.(bait.type); } catch (e) { console.error(e); }
      const [bx, by] = this.toScreen(this.hook.x, this.hook.y + 8);
      this.lostBait = { t: 0, x: bx, y: by, spr: bait.mini || baitSprite(bait.type, this.t) };
    }
    this.state = 'fight';
    this.cine = null;
    this.hs = null;
    this.battle = new Battle(this);
    this.ffx.begin(this.battle); // [fishui30]
    this.power = this.battle.power;
    this.tension = this.battle.tension;
    this.splats = [];
    this.holdKind = null;
    this.btnPress = 0; this.btnBad = 0; this.btnDenied = 0; this.meterShake = 0; this.tickT = 0; this.chainArcs = []; resetNukeButton(this);
    this.gear.reset();
    this.gear.flashOn('#ffffff', 1);
    this.gear.kick(1);
    this.leanX = 0; this.leanY = 0;
    // cinematic: slow-mo punch-in with letterbox
    const cam = this.cam;
    const zoomIn = f.boss ? this.bossZoom() + 0.5 : this.fightZoom() + 0.3;
    this.focusCam(f.x, f.y, zoomIn, f.boss ? 2 : 4.2); // [pace16] was 6
    cam?.setLetterbox?.(true);
    cam?.slowmo?.(f.boss ? 0.35 : 0.3, f.boss ? 1.4 : 0.85); // [pace16] a longer, softer hook-set beat (was 0.22 for 0.55 s)
    cam?.flash?.('#e8fbff', 0.35);
    cam?.hitstop?.(0.05); // [feel35] the hook bites in: a beat of weight, then the slow-mo punch-in
    cam?.rumble?.(2.2, 0.3);
    this.shake(5);
    this.sfx('hookset');
    this.sfx('splash_small', { vol: 0.6, pitch: 0.8 });
    const P = this.particles;
    P.impact?.(f.x, f.y, 2, { ramp: 'aqua' });
    P.burst(f.x, f.y, 14, { colors: ['#ffffff', '#bff8ff', '#c8f56a'], speed: 80, g: 0, life: 0.45 });
    P.splashBurst?.(f.x, f.y, 1.1);
    g.water?.disturb?.(f.x, f.y, 1.4, 12); // [phase5:water] hook-set shock wave
    P.scales?.(f.x, f.y, 4, this.scaleColors());
    this.ffx.hookset(this.battle); // [fishui30] it goes berserk: whitewater, bubbles, a splash crown near the surface (was a ring-making eruption)
    if (!f.boss) this.titles.add('fishon', auto ? 'AUTO!' : 'FISH ON!', { rarity: f.sp.rarity }); // a boss gets its intro cutscene
    f.feel('surprised', 0.8);
    f.squashV += 10;
    f.say('!!', 0.8);
    this.setPose('yank', 0.35);
    this.setPose('pull');
    g.onHooked?.(f);
  }

  // Instant shock for older drivers (fires as a PERFECT press).
  tryShock() {
    const B = this.battle;
    if (!B) return false;
    return B.shock();
  }

  updateFight(dt) {
    const g = this.game, B = this.battle, f = this.fish, inp = this.input;
    if (!B || !f) { this.releaseFish(false); return; }
    const rdt = this.rdt;
    this.btnPress = Math.max(0, (this.btnPress || 0) - rdt * 5);
    this.btnBad = Math.max(0, (this.btnBad || 0) - rdt * 2.5);
    this.btnDenied = Math.max(0, (this.btnDenied || 0) - rdt * 3);
    this.meterShake = Math.max(0, (this.meterShake || 0) - rdt * 3);
    for (const c of this.chainArcs || []) c.t += rdt;
    if (this.chainArcs?.length) this.chainArcs = this.chainArcs.filter((c) => c.t < c.delay + 0.35);
    // SHOCK: Space, or a click (anywhere during a beat, or on the button), or the right button
    const onBtn = inp.pressed && hitShockButton(this, inp.x, inp.y);
    const fire = inp.keyPressed?.(' ') || inp.rpressed || onBtn || (inp.pressed && !!B.beat);
    const fired = fire && !g.ui?.blocking;
    // [nuke31] the button's physics (press travel, hover, the safety cover) before the press resolves
    updateNukeButton(this, B, rdt, { fire: fired, hit: hitShockButton(this, inp.x, inp.y), L: meterLayout(this) });
    if (fired) { B.pressShock(); if (inp.pressed) inp.consume?.(); }
    g.timeScaleTarget = 1;
    const r = B.update(dt);
    this.ffx.fight(B, dt); // [fishui30] splashes / bubbles timed to its pulls
    this.tension = B.tension;
    f.controlled = true;
    this.fightFeel(B, rdt); // [feel35]
    this.ducked = true;
    // centred: soft ticks that climb with the steady streak
    if (B.inZone && !B.beat && !B.stunned && B.mode !== 'hookset') {
      this.tickT -= rdt;
      if (this.tickT <= 0) { this.tickT = 0.42 - B.steady * 0.14; this.sfx('reel_tick', { vol: 0.22 + B.steady * 0.12, pitch: 1 + B.steady * 0.6 + (B.centre ? 0.15 : 0) }); }
    }
    // the stunned fish crackles
    if (B.stunned && rng.chance(dt * 26)) {
      const R = this.fishLen() * 0.45;
      this.particles.electrify?.(f.x + rng.float(-R, R) * 0.5, f.y + rng.float(-3, 3), R, 1, { sparks: rng.chance(0.5) ? 2 : 0 });
    }
    // camera: follows the fish; the boss intro pushes in
    let zoom = f.boss ? this.bossZoom() : this.fightZoom();
    if (B.mode === 'hookset') zoom += 0.3;
    if (B.boss?.stage === 'intro') zoom += 0.45 * clamp01((B.boss.stageT - 0.8) / 1.5);
    if (B.beat) zoom += 0.12;
    zoom += B.zoomAdd || 0; // [crate26] a crate's surprise beat pushes in
    if (B.boss?.stage === 'intro') this.focusCam(f.x, f.y - (this.H * 0.16) / zoom, zoom, 1.6);
    else {
      let fy = f.y + (this.H * (B.camOffY ?? 0.08)) / zoom; // the fish sits a bit high: room for the meter
      // [fishui30] frame the surface too when it is near, so the splashes up there are seen (presentation only):
      // aim to put the waterline just under the letterbox while the fish stays clear of the meter
      const surf = this.world.surfaceY;
      if (surf !== null && surf !== undefined) {
        const Z = Math.max(0.5, this.zoom()), S = this.H / 540;
        const want = surf + (this.H / 2 - (this.H * 0.11 + 56 * S)) / Z, low = f.y - (this.H / 2 - 230 * S) / Z;
        const k = clamp01((want - low + 40 / Z) / (40 / Z));
        if (k > 0) fy = lerp(fy, Math.max(low, Math.min(fy, want)), k);
      }
      this.focusCam(f.x, fy, zoom, B.mode === 'hookset' ? 4.5 : 3);
    }
    if (!this.poseHold) {
      const pose = B.stunned || this.gear.p > 0.08 ? 'reel' : 'pull';
      if (pose !== this.pose) this.setPose(pose);
    }
    if (r === 'ok') return;
    if (B.crate) { if (r === 'land') this.landCrate(); else this.crateEscape(r); return; } // [crate26]
    if (r === 'land') this.beginLanding();
    else this.fail(r);
  }

  // [feel35] Per-frame fight feel: the marker as drawn eases after the real one (a crit snap / backfire kick / chomp
  // slides instead of teleporting), the music ducks under the fight and swells back as the catch nears (a rising
  // tick at 80 / 85 / 90 / 95 %), and the line creaks louder and faster while it is about to get away.
  fightFeel(B, rdt) {
    B.mShow = B.mShow === undefined ? B.marker : damp(B.mShow, B.marker, 22, rdt);
    B.zoneFlash = Math.max(0, (B.zoneFlash || 0) - rdt * 4);
    const near = clamp01((B.progress - 0.75) / 0.22);
    this.game.audio?.duck?.(B.boss ? 0.8 : 0.62 + 0.38 * near, 0.55);
    // the swell: ticks rising in pitch as the bar passes 80, 85, 90, 95 %
    const step = Math.floor((B.progress - 0.8) / 0.05);
    if (B.nearStep === undefined) B.nearStep = -1;
    if (step > B.nearStep && step >= 0 && step <= 3 && !B.boss?.shielded) {
      B.nearStep = step;
      this.sfx('timing_good', { vol: 0.22 + step * 0.06, pitch: 1.15 + step * 0.17 });
      B.zoneFlash = Math.max(B.zoneFlash, 0.5);
    } else if (step < B.nearStep - 1) B.nearStep = step + 1; // slipped back a good way: it can play again
    // about to lose it: creaks speeding up, a small rumble, HOLD ON! once
    if (B.loseT > 0.45) {
      this.loseCue = (this.loseCue ?? 0) - rdt;
      if (this.loseCue <= 0) {
        const k = clamp01(B.loseT / 2.6);
        this.loseCue = 0.75 - k * 0.45;
        this.sfx('slack_warn', { vol: 0.35 + k * 0.35, pitch: 0.75 + k * 0.4 });
        this.cam?.rumble?.(0.6 + k, 0.15);
        if (!B.holdOnSaid) {
          B.holdOnSaid = true;
          const L = meterLayout(this);
          this.titles.pop(B.marker < 0 ? 'SPIN! HOLD ON!' : 'EASE OFF!', L.cx, L.cy - L.h - 40 * L.S, '#ffd23a', { scale: 1.6 });
        }
      }
    } else { this.loseCue = 0; if (B.loseT <= 0.05) B.holdOnSaid = false; }
  }

  // ------------------------------------------------------------------ battle callbacks (juice) [simple24]
  fishScreen() { const f = this.fish; return f ? this.toScreen(f.x, f.y) : [this.W / 2, this.H / 2]; }
  btnPos() { const b = meterLayout(this).btn; return [b.cx, b.cy]; }

  // the marker entered / left the sweet zone
  // [feel35] no chatter while it hovers on the edge: a cue only after the marker stayed on the other side a moment
  onZone(inside) {
    const B = this.battle, t = this.t;
    if (!B) return;
    const since = t - (B.zoneCueT ?? -9);
    B.zoneCueT = t;
    if (inside) {
      if (since > 0.3) { this.sfx('timing_good', { vol: 0.28, pitch: 1.4 }); this.gear.flashOn('#8be04a', 0.35); B.zoneFlash = 1; }
    } else if (since > 0.3 && !B.beat && !B.stunned) this.sfx('reel_tick', { vol: 0.3, pitch: 0.6 });
  }

  onLungeWarn(L) {
    const [sx, sy] = this.fishScreen();
    this.titles.pop(L.dir < 0 ? 'RUN!' : 'RUSH!', sx, sy - this.zoneRadius() * 0.7, '#ffd23a', { scale: 2 });
    this.sfx('slack_warn', { vol: 0.5, pitch: 1.2 });
  }

  onLunge(L) {
    const f = this.fish;
    if (!f) return;
    this.sfx('splash_small', { vol: 0.6, pitch: 0.8 });
    this.particles.bubbleTrail?.(f.x, f.y, Math.cos(this.battle?.away ?? 0) * -L.dir * 90, 0, { n: 6 });
    this.particles.wake?.(f.x, f.y, this.battle?.away ?? 0, 4);
    this.ffx.lunge(this.battle, L); // [fishui30]
    this.cam?.rumble?.(1.3, 0.22); // [feel35]
    this.shake(3);
    this.meterShake = 0.6;
  }

  // a charge is ready
  onShockReady() {
    this.sfx('neon_buzz', { vol: 0.35, pitch: 1.5 });
    const [bx, by] = this.btnPos();
    this.fx.pixelBurst?.('spark', bx, by, 6, { ramp: 'gold', layer: 'fg' });
  }

  // the beat begins: the fish braces, the marker freezes
  onBeat() {
    this.sfx('magic', { vol: 0.5, pitch: 1.3 });
    this.sfx('neon_buzz', { vol: 0.45, pitch: 0.8 });
    const f = this.fish;
    if (f) this.particles.pixelBurst?.('sparkle', f.x, f.y, 8, { ramp: 'gold', w: this.fishLen() * 0.4, h: 6 });
  }
  onBeatSweep() { this.sfx('reel_tick', { vol: 0.5, pitch: 1.6 }); }
  onBeatCrit() { this.sfx('reel_tick', { vol: 0.7, pitch: 2 }); }
  onBeatMiss() {
    const L = meterLayout(this);
    this.titles.pop('MISSED', L.cx, L.cy - L.h - 30 * L.S, '#bfeaff', { scale: 1.5 });
    this.sfx('timing_miss', { vol: 0.4 });
  }

  // a press outside the beat: the button wobbles (no charge spent)
  onShockFizzle(why) {
    this.btnDenied = 1;
    // [feel35] mashing Space: one buzz and one WAIT FOR IT per ~0.9 s (was one per press)
    if (this.t - (this.fizzleT ?? -9) < 0.9) return;
    this.fizzleT = this.t;
    this.sfx('ui_error', { vol: 0.3 });
    if (why === 'wait' && this.battle?.charges > 0) {
      const [bx, by] = this.btnPos();
      this.titles.pop('WAIT FOR IT', bx, by - 60 * (this.H / 540), '#ffe27a', { scale: 1.4 });
    }
  }

  // The zap leaves the button (muzzle flash) and runs down the line. grade 'perfect' | 'good'.
  // (QuestBook wraps this and onBackfire: 'shockFired' {grade}.)
  onShockFire(grade = 'perfect') {
    const B = this.battle, strong = grade === 'perfect';
    this.zapLine = { t: 0, dur: B?.zap?.dur ?? 0.2, grade };
    this.btnPress = 1;
    this.gear.kick(strong ? 1 : 0.5);
    this.sfx('static_burst', { vol: strong ? 1 : 0.6, pitch: strong ? 1.25 : 0.95 });
    this.sfx('thunder', { vol: strong ? 0.4 : 0.2, pitch: 1.8 });
    const [bx, by] = this.btnPos();
    // muzzle flash: a burst of pixel zaps and sparks off the button
    this.fx.zapBurst?.(bx, by, strong ? 8 : 4, { layer: 'fg', r: 14, ramp: strong ? 'gold' : 'cyan' });
    this.fx.sparks(bx, by, strong ? 18 : 8, { speed: [80, 240], colors: ['#ffffff', '#fff6a0', '#ffd23a', '#7ff4ff'], g: 200 });
    this.fx.impact?.(bx, by, strong ? 2 : 1, { ramp: 'gold', layer: 'fg' });
    if (strong) { // [nuke31] a critical press: the cap flashes white, sparks fly off the housing's corners
      nukeCrit(this);
      const ML = meterLayout(this), S = ML.S, r = ML.btn.r;
      for (const sx of [-1, 1]) this.fx.sparks(bx + sx * r * 0.95, by + 10 * S, 7, { speed: [60, 190], colors: ['#ffffff', '#fff6a0', '#ffd23a'], g: 320 });
      this.sfx('chest_hit', { vol: 0.5, pitch: 0.9 });
    }
    const [rx, ry] = this.rodTip();
    this.particles.electrify?.(rx, ry, 8, strong ? 3 : 1, { flat: 1 });
    this.meterShake = strong ? 1 : 0.5;
  }

  // the zap arrives: impact, knockback, 3D words. dmg = catch bar gained, chain = extra arcs.
  onShockHit(grade, dmg, chain = 0, weak = false) {
    const f = this.fish, P = this.particles;
    if (!f) return;
    const crit = grade === 'perfect';
    const R = this.fishLen() * (crit ? 0.7 : 0.45);
    P.impact?.(f.x, f.y, crit ? 2 : 1, { ramp: crit ? 'gold' : 'cyan', sparkles: crit ? 10 : 5 });
    P.zapBurst?.(f.x, f.y, crit ? 8 : 4, { r: R * 0.5 });
    P.electrify?.(f.x, f.y, R, crit ? 7 : 4, { sparks: crit ? 10 : 4 });
    P.scales?.(f.x, f.y, crit ? 6 : 3, this.scaleColors());
    P.aeroBubbles?.(f.x, f.y, crit ? 8 : 4, { w: R * 0.6, sizes: [2, 2, 3, 4] });
    this.ffx.shock(grade, chain); // [fishui30] electric pixel sparks crackling through the water
    this.cam?.flash?.(crit ? '#fff6c0' : '#bff8ff', crit ? 0.4 : 0.22);
    this.cam?.punch?.(f.x, f.y, crit ? 0.1 : 0.05, 0.3);
    this.cam?.hitstop?.(crit ? 0.1 : 0.045); // [feel35] the impact lands with weight, then (crit) the slow-mo
    this.cam?.rumble?.(crit ? 2.6 : 1.4, crit ? 0.38 : 0.2);
    if (crit) this.cam?.slowmo?.(0.35, 0.35);
    this.shake(crit ? 10 : 5);
    this.sfx(crit ? 'thunder' : 'glitch', { vol: crit ? 0.6 : 0.5, pitch: crit ? 1.3 : 1.2 });
    if (crit) this.sfx('timing_perfect', { pitch: 1.2 });
    // chain lightning: arcs leap to bubbles beside the fish
    this.chainArcs = [];
    for (let i = 0; i < chain; i++) {
      const a = (i ? -1 : 1) * rng.float(0.5, 1.2) + (i ? Math.PI : 0);
      const d = this.fishLen() * rng.float(0.8, 1.2);
      const tx = f.x + Math.cos(a) * d, ty = f.y + Math.sin(a) * d * 0.5;
      this.chainArcs.push({ x0: f.x, y0: f.y, x1: tx, y1: ty, t: 0, delay: 0.08 + i * 0.1 });
    }
    // the words pop right above the meter, where the eyes are when you press
    const ML = meterLayout(this);
    const x = ML.cx, y = Math.round(ML.cy - ML.h / 2 - 96 * ML.S);
    if (crit) this.titles.pop(weak ? 'WEAK POINT!' : 'CRITICAL!', x, y, '#ffe27a', { scale: 6 });
    else this.titles.pop('ZAP!', x, y, '#bff8ff', { scale: 4 });
    const S = this.H / 540;
    this.titles.pop('+' + Math.round(dmg * 100) + '%', x + 90 * S, y + 34 * S, '#c8f56a', { scale: 1.8 });
    if (chain) this.titles.pop('CHAIN x' + (chain + 1), x - 90 * S, y + 34 * S, '#8ff0ff', { scale: 1.8 });
    if ((this.battle?.combo || 0) > 1 && crit) this.titles.pop('COMBO x' + this.battle.combo, x, y + 60 * S, '#ffd23a', { scale: 1.6 });
    f.say('!!', 0.6);
  }

  onStun() { this.sfx('glitch', { vol: 0.35 }); }

  // a bad press: the charge discharges into your own reel
  onBackfire() {
    const [bx, by] = this.btnPos();
    this.sfx('static_burst', { vol: 0.7, pitch: 0.6 });
    this.sfx('timing_miss');
    this.shake(5);
    this.cam?.rumble?.(1.8, 0.25); // [feel35]
    this.cam?.flash?.('#ff9a8a', 0.18);
    this.btnBad = 1; this.btnPress = 0.6;
    this.gear.flashOn('#ff4f5e', 1);
    this.gear.strain = 1;
    this.fx.sparks(bx, by, 14, { speed: [80, 200], colors: ['#ffffff', '#ffd23a', '#ff5a4a'], g: 260 });
    this.fx.pixelBurst?.('smoke', bx, by - 10, 4, { layer: 'fg' });
    this.titles.pop('BACKFIRE!', bx, by - 66 * (this.H / 540), '#ff8a7a', { scale: 2 });
    this.meterShake = 0.8;
  }

  // [phase9:fishing] boss callbacks (boss.js BossFight)
  onBossIntro(def) {
    this.sfx('roar', { vol: 1, pitch: 0.7 });
    this.sfx('eruption_boom', { vol: 0.6 });
    this.cam?.slowmo?.(0.5, 1.2);
    this.cam?.flash?.(def.color, 0.35);
    this.shake(12);
    const f = this.fish;
    if (f) { this.particles.pixelSplash?.(f.x, f.y, 2); this.particles.impact?.(f.x, f.y, 2, { ramp: def.color }); }
  }

  onBossFightStart() { this.sfx('notify', { pitch: 0.8 }); }

  onBossPhase(def, n) {
    const f = this.fish;
    this.sfx('roar', { vol: 0.9, pitch: 0.6 + n * 0.08 });
    this.sfx('eruption_boom', { vol: 0.5 });
    this.shake(12);
    this.cam?.flash?.(n >= 3 ? '#ff6a5a' : def.color, 0.4);
    if (f) { this.particles.impact?.(f.x, f.y, 2, { ramp: n >= 3 ? 'red' : 'gold' }); this.particles.pixelBurst?.('shard', f.x, f.y, 12, { ramp: n >= 3 ? 'red' : 'gold' }); }
  }

  onBossAttack(kind) {
    if (kind === 'ink') { this.sfx('blub', { pitch: 0.5, vol: 0.9 }); this.titles.banner('INK! KEEP SPINNING', '#c89aff', '', { pal: 'violet' }); this.shake(5); }
  }

  onBossCrit(def, weak) {
    this.sfx('catch_rare', { vol: 0.6 });
    const f = this.fish;
    if (f) { this.particles.pixelBurst?.('star', f.x, f.y, 16, { ramp: 'gold', speed: [80, 220] }); this.particles.pixelBurst?.('shard', f.x, f.y, 10, { ramp: weak ? 'red' : 'cyan' }); }
  }

  // ------------------------------------------------------------------ outcomes
  fail(reason) {
    const g = this.game, f = this.fish;
    if (g.timeScaleTarget !== undefined) g.timeScaleTarget = 1;
    const m = f.anchors?.mouth || [f.x, f.y];
    const [rx, ry] = this.rodTip();
    const line = { x0: rx, y0: ry, x1: m[0], y1: m[1] };
    if (reason === 'snap') {
      this.sfx('line_snap');
      if (g.state?.stats) g.state.stats.snapped++;
    } else this.sfx('escape');
    if (g.state?.stats) g.state.stats.escaped++;
    this.particles.burst(m[0], m[1], 10, { colors: ['#ffffff', '#9ad8ff'], speed: 60, g: 0, life: 0.4 });
    if (f.boss) this.boss.rest(false);
    this.stopLoops();
    this.state = 'idle';
    this.fish = null;
    this.battle = null;
    this.tension = 0;
    this.splats = [];
    this.zapLine = null;
    this.cine = new EscapeCine(this, f, reason, line);
  }

  // Called by the escape cutscene once the fish has made its getaway.
  finishEscape(f, reason) {
    f.controlled = false;
    f.allowTurn = false;
    f.forceAngle = undefined;
    f.alpha = 1;
    f.cooldown = rng.float(10, 20);
    f.startle?.(f.x - (f.facing || 1) * 20, f.y);
    f.setState?.('leave');
    f.cruise *= 1.8;
    this.cam?.release?.(3);
    this.cam?.setLetterbox?.(false);
    this.restoreScroll();
    this.setPose('idle');
    this.game.onFishEscaped?.(f, reason);
  }

  beginLanding() {
    const g = this.game, f = this.fish;
    this.state = 'landing';
    this.stopLoops();
    if (g.timeScaleTarget !== undefined) g.timeScaleTarget = 1;
    this.tension = 0.3;
    this.splats = [];
    this.zapLine = null;
    // a boss: the victory cinematic + rewards ride over the landing
    if (this.battle?.boss && f.boss) {
      try { this.bossWin = bossVictory(this, f, f.boss); } catch (e) { console.error(e); }
      this.boss.rest(true);
      this.cam?.slowmo?.(0.25, 1.2);
    }
    this.finale = new Finale(this, f);
    this.battle = null;
  }

  updateLanding(dt) {
    const F = this.finale;
    if (!F) { this.state = 'idle'; return; }
    if (F.update(dt, this.rdt) !== 'caught') return;
    const fish = this.fish;
    const hasBoat = F.hasBoat;
    fish.controlled = false;
    fish.forceAngle = undefined;
    this.fish = null;
    this.finale = null;
    this.state = 'idle';
    this.cine = new Outro(this, hasBoat, fish);
    this.game.onFishCaught(fish);
  }

  // ------------------------------------------------------------------ floating boxes
  // [crate26] Snag a floating crate: the same meter fight as a fish (cratefight.js). No bait is used.
  startBox(f) {
    const g = this.game;
    f.hooked = true;
    const fish = new CrateFish(this, f);
    this.fish = fish;
    this.sp = fish.sp;
    this.rodC = this.rodNow();
    this.usedBait = null;
    this.state = 'fight';
    this.cine = null;
    this.hs = null;
    this.battle = new CrateBattle(this);
    this.ffx.begin(this.battle); this.ffx.hookset(this.battle); // [fishui30]
    this.power = this.battle.power;
    this.tension = this.battle.tension;
    this.splats = [];
    this.holdKind = null;
    this.btnPress = 0; this.btnBad = 0; this.btnDenied = 0; this.meterShake = 0; this.tickT = 0; this.chainArcs = []; resetNukeButton(this);
    this.gear.reset();
    this.gear.flashOn('#ffffff', 1);
    this.gear.kick(1);
    const cam = this.cam;
    this.focusCam(f.x, f.y, this.fightZoom() + 0.3, 4.2);
    cam?.setLetterbox?.(true);
    cam?.slowmo?.(0.35, 0.6);
    cam?.flash?.('#e8fbff', 0.3);
    this.shake(4);
    this.sfx('hookset', { pitch: 1.3 });
    this.sfx('box_close', { vol: 0.7, pitch: 1.1 });
    const P = this.particles;
    P.impact?.(f.x, f.y, 1, { ramp: 'aqua' });
    P.aeroBubbles?.(f.x, f.y, 6, { w: 6 });
    P.glints?.(f.x, f.y, 3, { w: 8, h: 6 });
    g.water?.disturb?.(f.x, f.y, 1, 10);
    this.titles.add('fishon', 'SNAGGED!', { rarity: fish.sp.rarity });
    this.setPose('yank', 0.35);
    this.setPose('pull');
    g.emit?.('boxHooked', f);
  }

  // [crate26] the crate is won: it bursts out of the water to the rod, then the usual box hand-off
  landCrate() {
    const B = this.battle, f = B.box;
    if (B.surprise === 'mimic' && B.revealed) { f.tier = upgradeTier(f.tier); f.mimicLoot = true; } // a tamed mimic: better loot
    this.stopLoops();
    this.state = 'box';
    this.box = new CratePop(this, f, B);
    this.battle = null;
    this.fish = null;
    this.zapLine = null;
    this.splats = [];
  }

  // [crate26] lost: the line goes, the crate gets away (legs: it runs off across the seabed)
  crateEscape(reason) {
    const B = this.battle, f = B.box, g = this.game;
    if (g.timeScaleTarget !== undefined) g.timeScaleTarget = 1;
    const [rx, ry] = this.rodTip();
    const line = { x0: rx, y0: ry, x1: f.x, y1: f.y - 7 };
    if (g.state?.stats && reason === 'snap') g.state.stats.snapped++;
    this.particles.burst(f.x, f.y, 10, { colors: ['#ffffff', '#9ad8ff'], speed: 60, g: 0, life: 0.4 });
    this.stopLoops();
    this.state = 'idle';
    this.fish = null;
    this.battle = null;
    this.tension = 0;
    this.splats = [];
    this.zapLine = null;
    this.cine = new CrateEscape(this, f, reason, line, B.revealed ? B.surprise : null);
  }

  updateBox(dt) {
    const B = this.box;
    if (!B) { this.state = 'idle'; return; }
    const r = B.update(dt);
    this.tension = B.tension;
    if (r === 'ok') return;
    const f = B.f;
    this.box = null;
    this.state = 'idle';
    this.tension = 0;
    this.stopLoops();
    this.cam?.release?.(3);
    this.cam?.setLetterbox?.(false);
    this.restoreScroll();
    this.setPose('cheer', 1.2);
    if (r === 'caught') {
      const g = this.game;
      try { if (g.onBoxCaught) g.onBoxCaught(f); else this.landBox(f); } catch (e) { console.error(e); }
    }
  }

  // Fallback when the host has no onBoxCaught: take the box, roll + grant loot, glossy pop-up.
  landBox(f) {
    const g = this.game;
    try { g.floaters?.take?.(f); } catch (e) { console.error(e); }
    return landBoxLoot(this, f);
  }

  // The host rolled and granted the loot (game.onBoxCaught -> build.onBoxCaught): show the glossy pop-up.
  // A null loot means nobody rolled it: roll and grant here.
  showBoxLoot(f, loot) {
    return landBoxLoot(this, f, loot || undefined);
  }

  // ------------------------------------------------------------------ world drawing
  drawWorld(ctx) {
    const h = this.hook;
    const f = this.fish;
    if (this.battle?.event) this.battle.event.drawWorld(ctx);
    if ((this.state === 'fight' || (this.state === 'landing' && this.finale?.stage === 'surface')) && f) {
      const m = f.anchors?.mouth || [f.x, f.y];
      const [rx, ry] = this.rodTip();
      // [fishui30] the rod tip flexes toward the fish under strain; the line leaves from the bent tip
      const tb = this.ffx.flexTip(rx, ry, m[0], m[1], this.tipBuf);
      this.drawRodFlex(ctx, rx, ry, tb);
      this.drawRope(ctx, tb[0], tb[1], m[0], m[1], this.tension, true);
    } else if (this.state === 'box' && this.box) {
      this.box.drawWorld(ctx);
    } else if (h.visible) {
      const [rx, ry] = this.rodTip();
      const C = this.castF; // [feel35] the line runs out straighter behind a flying lure
      this.drawRope(ctx, rx, ry, h.x, h.y - 5, C ? (C.stage === 'fly' ? 0.72 : C.stage === 'wind' ? 0.9 : 0.45) : this.state === 'bite' && this.hs ? 0.5 : this.maxK > 0.5 ? 1 : 0.2, false);
      this.drawAim(ctx); // [feel35]
      if (this.maxK > 0.02) this.drawMaxLineWorld(ctx); // [crate26]
      this.drawHookAndBait(ctx);
      if (this.boxHover) drawBoxHover(ctx, this, this.boxHover);
    }
    this.ffx.draw(ctx); // [fishui30] splash crowns, droplets, bubbles, sparks, kelp
    if (!this.hostCine) this.drawCinematicWorld(ctx);
  }

  // [feel35] Aim preview: where the lure meets the water - a dangling lure above the surface, or a cast in flight. Two
  // tiny foam dashes and a bead on the live waterline, crisp in screen pixels, pulsing softly. No rings.
  drawAim(ctx) {
    const h = this.hook, C = this.castF, s = this.world.surfaceY;
    if (s === null || s === undefined || this.state !== 'idle') return;
    let x;
    if (C && C.stage !== 'sink') x = C.stage === 'fly' ? C.ex : h.ax ?? h.x;
    else if (!C && h.y < s + 2 && (h.ay ?? h.y) < s + 2) x = h.x; // dangling in the air above the water
    else return;
    if (!Number.isFinite(x)) return;
    const lv = this.ffx.levelAt(x) ?? s;
    const m = ctx.getTransform(), Z = Math.max(1, Math.round(Math.hypot(m.a, m.b)));
    const X = Math.round(m.a * x + m.e), Y = Math.round(m.d * lv + m.f);
    const a = (C ? 0.85 : 0.55) * (0.7 + 0.3 * Math.sin(this.t * 7));
    const g = Math.max(2, Math.round(2.5 * Z)), dw = Math.max(2, Math.round(2 * Z));
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = a;
    ctx.fillStyle = '#0c3a52';
    ctx.fillRect(X - g - dw, Y, dw, 1); ctx.fillRect(X + g, Y, dw, 1);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(X - g - dw, Y - 1, dw, 1); ctx.fillRect(X + g, Y - 1, dw, 1);
    ctx.fillRect(X, Y - 2 - (Math.floor(this.t * 4) % 2), 1, 1);
    ctx.restore();
  }

  // [fishui30] The flexing rod tip: a short graphite curve from the rod's tip to the bent tip (screen pixels).
  drawRodFlex(ctx, rx, ry, tb) {
    const m = ctx.getTransform();
    const Z = Math.max(1, Math.round(Math.hypot(m.a, m.b)));
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    const n = Math.max(10, Math.ceil(Math.hypot(tb[0] - rx, tb[1] - ry) * Z * 1.3)); // a solid curve at any zoom
    for (let pass = 0; pass < 2; pass++) {
      ctx.fillStyle = pass ? '#d8e6f2' : '#1c2a3a';
      for (let i = 0; i <= n; i++) {
        const u = i / n;
        const wx = (1 - u) * (1 - u) * rx + 2 * (1 - u) * u * tb[2] + u * u * tb[0];
        const wy = (1 - u) * (1 - u) * ry + 2 * (1 - u) * u * tb[3] + u * u * tb[1];
        const x = Math.round(m.a * wx + m.c * wy + m.e), y = Math.round(m.b * wx + m.d * wy + m.f);
        const w = pass ? Math.max(1, Z - 1) : Z + (u < 0.5 ? 1 : 0);
        ctx.fillRect(x - (pass ? 0 : 1), y - (pass ? 0 : 1), w, w);
      }
    }
    ctx.restore();
  }

  drawCinematic(ctx) {
    this.hostCine = true;
    this.drawCinematicWorld(ctx);
  }

  drawCinematicWorld(ctx) {
    const B = this.battle;
    try {
      this.boss.drawWorld(ctx); // a boss swimming in
      if (this.state === 'fight') B?.boss?.drawWorld(ctx); // the hooked boss: aura, minions
      if (this.state === 'fight') B?.drawWorld?.(ctx); // [crate26] a self-drawn crate
    } catch (e) { if (!this.bossDrawErr) { this.bossDrawErr = true; console.error(e); } }
    if (B && this.fish && (B.stunned || B.zap)) this.drawStunnedFish(ctx, B);
    // [simple24] chain lightning: arcs leaping from the fish to bubbles beside it
    for (const c of this.chainArcs || []) {
      if (c.t < c.delay) continue;
      const k = clamp01((c.t - c.delay) / 0.12);
      const x1 = lerp(c.x0, c.x1, k), y1 = lerp(c.y0, c.y1, k);
      drawBolt(ctx, boltPoints(c.x0, c.y0, x1, y1, 5, (this.t * 911 + c.delay * 1e4) >>> 0), 1 - clamp01((c.t - c.delay - 0.12) / 0.23));
      if (k >= 1 && !c.hit) { c.hit = true; this.particles.zapBurst?.(c.x1, c.y1, 4); this.particles.aeroBubbles?.(c.x1, c.y1, 3, { w: 3 }); }
    }
    this.finale?.drawWorld(ctx);
    this.cine?.drawWorld?.(ctx);
  }

  // Electric outline flash + twitching glow over the stunned fish (drawn after the fish itself).
  drawStunnedFish(ctx, B) {
    const f = this.fish;
    if (!f.c || f.alpha <= 0) return;
    const k = B.stunned ? clamp01(B.stunT / Math.max(0.01, B.stunMax)) : 1;
    const flick = Math.floor(this.t * 24) % 3;
    const r = this.fishLen() * 0.7;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = 0.25 + 0.25 * k + (flick === 0 ? 0.2 : 0);
    ctx.drawImage(glowSprite(r, '#7ff4ff'), Math.round(f.x - r), Math.round(f.y - r));
    ctx.restore();
    try {
      const col = flick === 0 ? '#ffffff' : flick === 1 ? '#7ff4ff' : '#fff07a';
      const base = f.rigState({ silhouette: col });
      const o = 1;
      for (const [dx, dy] of [[-o, 0], [o, 0], [0, -o], [0, o]]) drawFishRig(ctx, f.c, { ...base, x: base.x + dx, y: base.y + dy });
      const st = f.rigState(flick === 0 ? { wash: { color: '#e8ffff', alpha: 0.75 * k } } : {});
      drawFishRig(ctx, f.c, st);
    } catch (e) { /* the overlay rig may not support silhouettes */ }
    // skeleton-flash frames: brief bright arcs across the body
    if (flick === 0 && B.stunned) {
      const L = this.fishLen() * 0.5;
      drawBolt(ctx, boltPoints(f.x - L, f.y + rng.float(-3, 3), f.x + L, f.y + rng.float(-3, 3), 3, (this.t * 997) >>> 0), 0.8);
    }
  }

  drawRope(ctx, x0, y0, x1, y1, tension, fight, alpha = 0.85) {
    const w = this.world;
    const surf = w.surfaceY ?? null;
    const d = dist(x0, y0, x1, y1);
    const T = clamp01(tension);
    const sag = (1 - T) * Math.min(40, d * 0.18);
    const B = this.battle;
    // line vibration: buzzes with tension, thrums during surges
    const amp = fight ? Math.max(0, T - 0.6) * 5 + (B?.surging && !B.stunned ? 0.8 : 0) + (B?.stunned ? 0.7 : 0) + (this.ffx?.lineBuzz || 0) : this.twitch * 1.4; // [fishui30] buzzes with the strain; [feel35] twitches with a nibble
    const mx = (x0 + x1) / 2, my = (y0 + y1) / 2 + sag;
    // [phase4:zoom] the line is plotted in screen space through the current transform: a crisp 1 px line at any
    // camera zoom (world-space 1x1 dots would turn into fat blocks when zoomed in)
    const m = ctx.getTransform();
    const Z = Math.max(1, Math.hypot(m.a, m.b));
    const steps = Math.max(4, Math.ceil((d * Z) / 1.5));
    let col = '#e8f4ff';
    if (fight) col = tension > 0.92 ? '#ff6a5a' : tension > 0.75 ? '#ffd25a' : '#e8f4ff';
    if (B?.stunned) col = Math.floor(this.t * 20) % 2 ? '#bff8ff' : '#ffffff';
    const L = d || 1, nx = -(y1 - y0) / L, ny = (x1 - x0) / L;
    // glints travelling up the line while reeling
    const reel = fight ? this.gear.p : 0;
    const glintPhase = (this.t * (0.6 + reel * 2.2)) % 1;
    const zap = this.zapLine;
    const zk = zap ? clamp01(zap.t / zap.dur) : -1;
    const pts = [];
    let px = null, py = null, pwy = null;
    const ssurf = surf === null ? null : Math.round(m.d * surf + m.f);
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const wv = amp ? Math.sin(t * Math.PI) * amp * Math.sin(this.t * 70 + t * 14) : 0;
      const wx = (1 - t) * (1 - t) * x0 + 2 * (1 - t) * t * mx + t * t * x1 + nx * wv;
      const wy = (1 - t) * (1 - t) * y0 + 2 * (1 - t) * t * my + t * t * y1 + ny * wv;
      if (zap && i % Math.max(4, Math.round(4 * Z)) === 0) pts.push([Math.round(wx), Math.round(wy), t]);
      const x = Math.round(m.a * wx + m.c * wy + m.e), y = Math.round(m.b * wx + m.d * wy + m.f);
      if (x === px && y === py) continue;
      const under = surf === null || wy > surf;
      const glint = reel > 0.15 && Math.abs(((1 - t) - glintPhase + 1) % 0.25) < 0.012;
      if (Z > 1.4) { ctx.fillStyle = rgba('#0c3a5c', 0.3 * alpha); ctx.fillRect(x, y + 1, 1, 1); } // [phase4:zoom] a soft shade keeps the thin line readable over bright water
      ctx.fillStyle = glint ? '#ffffff' : rgba(col, under ? alpha * 0.8 : alpha);
      ctx.fillRect(x, y, 1, 1);
      if (amp > 1.2 && (i & 1)) { // [fishui30] a faint afterimage of the vibrating line
        const ax = Math.round(x - 2 * (m.a * nx + m.c * ny) * wv), ay = Math.round(y - 2 * (m.b * nx + m.d * ny) * wv);
        ctx.fillStyle = 'rgba(232,244,255,0.28)'; ctx.fillRect(ax, ay, 1, 1);
      }
      if (surf !== null && pwy !== null && (pwy <= surf) !== (wy <= surf)) {
        // little ripple where the line enters the water; spray off a straining line
        const r = (3 + Math.sin(this.t * 4) * 1) * Z, rw = Math.max(2, Math.round(2 * Z));
        ctx.fillStyle = rgba('#ffffff', 0.6);
        ctx.fillRect(Math.round(x - r), ssurf + Math.round(Z), rw, Math.max(1, Math.round(Z * 0.6)));
        ctx.fillRect(Math.round(x + r - rw / 2), ssurf + Math.round(Z), rw, Math.max(1, Math.round(Z * 0.6)));
        if (fight && T > 0.7 && rng.chance(0.25 * T)) this.particles.droplets?.(wx, surf, 1, { dir: -Math.PI / 2, spread: 0.9, speed: [20, 60], g: 260 });
      }
      px = x; py = y; pwy = wy;
    }
    ctx.restore();
    // the shock running down the line: a bright bolt head trailing arcs
    if (zap && zk >= 0 && pts.length > 1) {
      const head = Math.min(pts.length - 1, Math.floor(zk * (pts.length - 1)));
      const tail = Math.max(0, head - 8);
      const seg = pts.slice(tail, head + 1);
      if (seg.length > 1) {
        const jag = [];
        for (let i = 0; i < seg.length - 1; i++) {
          const b = boltPoints(seg[i][0], seg[i][1], seg[i + 1][0], seg[i + 1][1], 2.5, (this.t * 7919 + i * 31) >>> 0);
          for (const p of b) jag.push(p);
        }
        drawBolt(ctx, jag, 1);
      }
      const hp = pts[head];
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.drawImage(glowSprite(7, '#fff07a'), hp[0] - 7, hp[1] - 7);
      ctx.restore();
      if (rng.chance(0.6)) this.particles.sparks?.(hp[0], hp[1], 1, { speed: [20, 70], g: 120, colors: ['#ffffff', '#fff07a', '#7ff4ff'] });
    }
    // while stunned, little arcs hop along the line
    if (B?.stunned && rng.chance(0.35) && d > 10) {
      const u = rng.float(0.5, 0.95);
      const ax = lerp(x0, x1, u), ay = lerp(y0, y1, u) + sag * 4 * u * (1 - u);
      drawBolt(ctx, boltPoints(ax, ay, ax + rng.float(-8, 8), ay + rng.float(-8, 8), 3, rng.int(1, 1e9)), 0.7);
    }
  }

  drawHookAndBait(ctx) {
    const h = this.hook, g = this.game;
    const x = Math.round(h.x), y = Math.round(h.y);
    const bait = g.currentBait();
    const drawHook = () => {
      ctx.save();
      ctx.translate(x, y - 5);
      ctx.rotate(h.angle * 0.6);
      ctx.drawImage(HOOK, -3, 0);
      ctx.restore();
    };
    if (!bait) {
      drawHook();
      // bare hook: a tiny glint on the point
      if (Math.sin(this.t * 3) > 0.92) { ctx.fillStyle = '#ffffff'; ctx.fillRect(x + 1, y + 2, 1, 1); }
      return;
    }
    // [bait12] the detailed voxel bait threaded on the hook bend (2x world resolution, wriggling creatures),
    // swinging with the hook; the hook is drawn over it so the point pierces the bait
    const bx = h.x + Math.sin(h.angle * 0.6) * 4 + this.baitSwing * 4, by = h.y + 7;
    let hk = null;
    try { hk = bait.art ? baitHook(bait.art, this.t) : null; } catch (e) { hk = null; }
    if (hk) {
      ctx.save();
      ctx.translate(Math.round(bx * 2) / 2, Math.round((by + Math.sin(this.t * 3) * 0.6) * 2) / 2);
      ctx.rotate(this.baitSwing * 0.35 + h.angle * 0.25);
      if (hk.glow) { ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = 0.55; ctx.drawImage(hk.glow, -hk.w / 2, -hk.h / 2, hk.w, hk.h); ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1; }
      ctx.drawImage(hk.canvas, -hk.w / 2, -hk.h / 2, hk.w, hk.h);
      ctx.restore();
    } else {
      const spr = bait.mini || baitSprite(bait.art || bait.type, this.t);
      if (spr) ctx.drawImage(spr, Math.round(bx) - Math.floor(spr.width / 2), Math.round(by) - 2);
    }
    drawHook();
    const fx = bait.effect || bait.type;
    if (fx === 'golden' || fx === 'lantern') {
      if (rng.chance(0.15)) this.particles.sparkle(bx + rng.float(-5, 5), by + rng.float(-3, 6), fx === 'golden' ? '#fff3a8' : '#a8fff0');
    }
  }

  // ------------------------------------------------------------------ screen drawing
  drawHud(ctx) {
    const bossIntro = this.battle?.boss?.stage === 'intro'; // the boss cutscene owns the screen
    if (this.state === 'fight' && this.battle && this.fish && !bossIntro) drawFightScene(ctx, this, this.battle);
    if (this.state === 'box' && this.box) this.box.drawHud(ctx);
    if (this.state === 'bite' && this.fish) drawBiteCue(ctx, this);
    if (this.msg) drawMessage(ctx, this, this.msg);
    if (this.maxK > 0.02 && this.hook.visible && (this.state === 'idle' || this.state === 'nibble')) this.drawMaxLineHud(ctx); // [crate26]
    if (!this.hostCineHud) this.drawCinematicHudInner(ctx);
  }

  // ------------------------------------------------------------------ [crate26] MAX LINE
  onMaxLine() {
    this.maxCool = 2.5;
    this.sfx('slack_warn', { vol: 0.45, pitch: 0.8 });
    this.sfx('reel_tick', { vol: 0.5, pitch: 0.5 });
    const h = this.hook;
    this.particles.aeroBubbles?.(h.x, h.y, 3, { w: 3 });
    this.game.emit?.('maxLine', { reach: this.lineReach() });
  }

  // in the world: a little red crimp bead on the taut line above the hook and a dotted ghost line down to where you aim
  drawMaxLineWorld(ctx) {
    const h = this.hook, a = this.maxK;
    const bx = Math.round(h.x), by = Math.round(h.y - 9);
    ctx.save();
    ctx.globalAlpha = a;
    ctx.fillStyle = '#0c3a52'; ctx.fillRect(bx - 2, by - 2, 4, 5);
    ctx.fillStyle = Math.floor(this.t * 6) % 2 ? '#ff5a4a' : '#ff8a7a'; ctx.fillRect(bx - 1, by - 1, 2, 3);
    ctx.fillStyle = '#ffffff'; ctx.fillRect(bx - 1, by - 1, 1, 1);
    const gp = this.maxGhost;
    if (gp) {
      const n = Math.floor(Math.hypot(gp[0] - h.x, gp[1] - h.y) / 4);
      ctx.fillStyle = 'rgba(255,138,122,0.55)';
      for (let i = 1; i < n; i++) {
        if ((i + Math.floor(this.t * 8)) % 2) continue;
        const k = i / n;
        ctx.fillRect(Math.round(lerp(h.x, gp[0], k)), Math.round(lerp(h.y, gp[1], k)), 1, 1);
      }
    }
    ctx.restore();
  }

  // on screen: a 3D voxel MAX LINE sign under the hook (pinned to the screen edge when the hook is out of view)
  // [fishui30] on a square pixel sign board: hazard stripes along the top, a stepped pointer up to the hook
  drawMaxLineHud(ctx) {
    const h = this.hook, a = this.maxK, t = this.t;
    const S = this.H / 540, u = Math.max(1, Math.round(S));
    let [sx, sy] = this.toScreen(h.x, h.y);
    sx = clamp(sx, 96 * S, this.W - 96 * S);
    sy = clamp(sy + 22 * S, 40 * S, this.H - 80 * S);
    const w = Math.round(150 * S), bh = Math.round(48 * S), x = Math.round(sx - w / 2), y = Math.round(sy);
    ctx.save();
    ctx.globalAlpha = a;
    pxCaret(ctx, sx, y - 5 * u, 5 * u, 'up', '#ffd23a');
    pxFrame(ctx, x, y, w, bh, { u, step: 2, fill: ['#ff8a74', '#f0584a', '#c03440'], rim: ['#ffc2b0', '#f0584a', '#801a28'] });
    pxStripes(ctx, x + 3 * u, y + 3 * u, w - 6 * u, 5 * u, '#ffd23a', PXPAL.ink, 4 * u, t * 12);
    word3D(ctx, 'MAX LINE', sx, y + Math.round(22 * S), { t, pop: a, scale: 0.55 * S, pal: 'white', wobble: 0.6, rot: Math.sin(t * 3) * 0.02 });
    drawText(ctx, 'LAB: LONGER LINE', sx, y + bh - 11 * u, { font: 'small', align: 'center', scale: u, color: '#fff3e0', shadow: '#801a28' });
    ctx.restore();
  }

  drawCinematicHud(ctx) {
    this.hostCineHud = true;
    this.drawCinematicHudInner(ctx);
  }

  drawCinematicHudInner(ctx) {
    if (this.state === 'fight' && this.battle && this.fish && this.battle.boss?.stage !== 'intro') drawFightBands(ctx, this, this.battle);
    else if (this.state !== 'box' && this.gear.show > 0.01) this.gear.draw(ctx, null, 1);
    if (this.state === 'box' && this.box) this.box.drawBands(ctx);
    if (this.state === 'fight' && this.battle?.drawHud) this.battle.drawHud(ctx); // [crate26] LEGS?! / MIMIC!
    if (this.state === 'fight' && this.battle?.boss) { try { this.battle.boss.drawHud(ctx); } catch (e) { if (!this.bossHudErr) { this.bossHudErr = true; console.error(e); } } }
    this.finale?.drawHud(ctx);
    this.bossWin?.draw(ctx);
    this.cine?.drawHud?.(ctx);
    this.drawLostBait(ctx);
    this.fx.draw(ctx, 'fg', this.t);
    this.titles.draw(ctx);
    this.lootPop?.draw(ctx);
  }

  // The bait popping off the hook at hook-set (one-time use): spins up and bursts into bubbles.
  drawLostBait(ctx) {
    const b = this.lostBait;
    if (!b || !b.spr) return;
    const k = b.t / 1.2;
    const x = b.x + Math.sin(b.t * 9) * 4, y = b.y - b.t * 50;
    if (k > 0.55 && !b.popped) { b.popped = true; this.fx.aeroBubbles(x, y, 5, { w: 4, speed: [10, 30] }); this.fx.ringWave(x, y, 10, '#ffffff', { life: 0.25, w: 1 }); }
    if (b.popped) return;
    ctx.save();
    ctx.globalAlpha = clamp01((0.55 - k) * 4);
    ctx.translate(Math.round(x), Math.round(y));
    ctx.rotate(b.t * 8);
    ctx.drawImage(b.spr, -Math.floor(b.spr.width / 2), -Math.floor(b.spr.height / 2));
    ctx.restore();
  }
}

export { TAU };
