// [menu35] The title menu's cinematic 3D scene: a shot from directly BEHIND the angler standing on the deck of their
// boat, looking out across the glossy (OS)cean to the green turbine hills on the horizon. The bubble person (their
// wardrobe look, see-through bubble helmet with its sprout) is seen from the back, both hands on the rod, the rod up and
// out toward the horizon and the line dropping to the bobber far ahead (back-view poses menuwait / menureel / menucast); the boat
// rocks on the shared swell, Bubbles the toy grouper bobs in the water beside it, gulls glide, voxel clouds drift,
// fish leap now and then (splash droplets), the water glitters, and the camera drifts and pushes in slowly. Every
// 15 s the angler reels the bobber in and casts again. Rendered with the intro's WebGL2 voxel engine (src/gfx/voxgl.js)
// and its world models (island, turbines, glass city, globe, clouds); cel-shaded like the rest. No god rays, no light
// beams and no ring effects (rays are off; the sky's white arcs are off; splashes are droplets + mist only).
//
//   const S = createMenuScene({W, H, look, boat: {tier, parts}, lowPower})   (null-safe: S.gl false = no WebGL2)
//   S.build(budgetMs) -> progress 0..1 (call every frame until S.ready; spends about budgetMs on assets)
//   S.render(ctx, t, o)  draws the frame for scene time t (seconds; everything is a function of t, so key art can ask
//                        for any moment) onto ctx at (0, 0, W, H). o: {swoop: 0..1, swoopKind: 'side' | 'sky',
//                        drift: 1, exposure, push (0..1 extra push-in), loop (seconds: a seamless loop of that length for
//                        GIFs; t in [0, loop)), shaderTime, waterSpeed (the water shader's clock rate, 1)}
//   S.resize(W, H), S.dispose(), S.angler(t) -> screen anchors of the angler {head, x, y} (UI layout / key art)
// Without WebGL2 render() paints a flat Aero backdrop (sky, sea, sun glitter) with the 2D character.

import { makeCanvas, ctxOf } from '../core/canvas.js';
import { clamp, clamp01, lerp, ease, hash2, smoothstep, TAU } from '../core/math.js';
import { RNG } from '../core/rng.js';
import { VoxelModel } from '../gfx/voxel.js';
import { createVoxGL, M4 } from '../gfx/voxgl.js';
import * as CHAR from '../gfx/character.js';
import { drawSeal, warmSeal } from '../gfx/seal.js';
import * as BM from '../world/boatmodels.js';
import * as RIG from '../gfx/fishrig.js';
import * as SC from '../gfx/spritecache.js';
import * as ART from '../gfx/fishart.js';
import * as SPEC from '../fish/species.js';
import { swellAt, SWELLS, waterPalette } from '../world/watersim.js';
import { ISLE, SUN, LIGHT, SUN_COL, islandModel, turbineModel, rotorModel, cityModel, globeModel, cloudModel, bobberModel } from './intro3d.js';

const DEG = Math.PI / 180;
const add3 = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub3 = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const scl3 = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const dot3 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const mix3 = (a, b, k) => [lerp(a[0], b[0], k), lerp(a[1], b[1], k), lerp(a[2], b[2], k)];
const norm3 = (v) => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
const hexLin = (h) => { const v = parseInt(h.replace('#', ''), 16); return [((v >> 16) & 255) / 255, ((v >> 8) & 255) / 255, (v & 255) / 255].map((c) => c * c); };

// ------------------------------------------------------------------------------------------------ layout
// World units = boat voxels. The boat sits at the origin with its bow toward the horizon (-Z), a little to the right.
const BOAT_YAW = 1.92;                          // model +X (stern -> bow) -> world (cos, 0, -sin)
const ISLAND_AT = [1150, 0, -5200];             // the (OS)cean hills on the horizon (right of centre)
const ISLAND2_AT = [-3900, 0, -8600];           // a far one on the left
const BOBBER = [52, 0, -170];                   // where the line lands
const GROUPER_AT = [-40, 1, -62];             // Bubbles floats off the port bow
const GROUPER_WU = 5.5;                         // world units per grouper model unit
const SPRITE_YAW = 180;
const MENU_SUN = norm3([-0.62, 0.62, -0.48]);  // high front-left: the sun's glitter stays off the near water
const STAND_GUESS = [0, 8, 0];
const CAST = { period: 15, reel: 11.2, cast: 12.6, land: 13.5 }; // the recast cycle (scene seconds)
const JUMP_IDS = ['honk', 'koi', 'parrot', 'betta', 'gourami', 'zebrafish', 'puffer'];

// Camera rows [eye x, y, z, target x, y, z, fov]
const CAM_OPEN = [-30, 15, 200, -40, 30, -300, 44];   // low and further back (the opening push-in starts here)
const CAM_REST = [-12, 24, 84, -30, 18, -200, 38];    // behind the stern, over the angler's left shoulder
const CAM_DIVE = [36, 18, -112, 52, -1, -170, 44];    // 'dive' swoop end: down at the bobber (Continue)
const CAM_SKY = [30, 150, -520, 120, 210, -2600, 50]; // 'sky' swoop end: over the boat toward the horizon (New Game)

// ------------------------------------------------------------------------------------------------ small models
function gullModel(phase) {
  // a chunky voxel gull, wings up (0), level (1) or down (2); facing +X
  const m = new VoxelModel(15, 9, 27);
  const W = m.color('#ffffff', { spec: 0.4 }), G = m.color('#c8d6e4', { spec: 0.3 }), K = m.color('#2a3442'), O = m.color('#ffb12a', { spec: 0.6 });
  m.ellipsoid(7, 4, 13, 5.5, 2.2, 2.2, W);
  m.ellipsoid(11.5, 5, 13, 2.2, 2, 1.8, W);
  m.box(13, 4, 13, 14, 5, 13, O);
  m.set(12, 6, 12, K); m.set(12, 6, 14, K);
  m.box(1, 4, 12, 2, 5, 14, G);
  const wy = [3, 0, -2][phase];
  for (let side = -1; side <= 1; side += 2) {
    for (let k = 1; k <= 12; k++) {
      const z = 13 + side * (2 + k);
      const y = Math.round(4 + (wy * k) / 6 + (phase === 0 ? 0 : 0));
      const x0 = 5 + Math.round(k * 0.15), x1 = x0 + Math.max(1, 4 - Math.floor(k / 4));
      for (let x = x0; x <= x1; x++) if (y >= 0 && y < 9) m.set(x, y, z, k > 9 ? K : G);
    }
  }
  return m;
}

// ------------------------------------------------------------------------------------------------ back-view poses
// The angler seen from BEHIND: both hands on the rod (right hand on the grip near the middle, left on the fore grip),
// the rod pointing out ahead toward the horizon. menuwait = line out, waiting (gentle sway); menureel = cranking the
// reel; menucast = the rod swings back over the shoulder, then whips forward (the bobber leaves at frame 5).
const ROD_YAW = -52, RP = 48;               // the rod leans out to the right of the helmet and up toward the horizon
const HR = (dy = 0, dz = 0) => [-8.2, 9.6 + dy, 5.6 + dz]; // the right hand on the grip, out to the side
if (typeof CHAR.registerPose === 'function') {
  CHAR.registerPose('menuwait', { n: 8, dur: 3.6, loop: true, fn: (u) => {
    const b = Math.sin(u * TAU), c = Math.sin(u * TAU * 2 + 1);
    return { noRod: false, off: [0, -0.12 + 0.12 * c, 0], spine: [4 + b, 2 * b, 0], neck: [3 + c, 5 * b, 0], handR: HR(0.25 * c), handL: 'fore',
      rod: { pitch: RP + 3 * b, yaw: ROD_YAW, bend: 0.16 + 0.07 * c }, knL: [4 + c, 0, 0], knR: [4 + c, 0, 0], hipL: [0, 0, 5], hipR: [0, 0, -5] };
  } });
  CHAR.registerPose('menureel', { n: 8, dur: 0.6, loop: true, fn: (u, i) => {
    const c = Math.sin(u * TAU);
    return { noRod: false, off: [0, -0.2 + 0.2 * c, 0], spine: [7, 0, 0], neck: [2, 0, 0], handR: HR(0.2, 0.4), handL: 'knob', rod: { pitch: RP - 8, yaw: ROD_YAW, crank: i, bend: 0.32 }, knL: [6, 0, 0], knR: [6, 0, 0], hipL: [0, 0, 5], hipR: [0, 0, -5] };
  } });
  const K = [
    { r: RP, h: HR(), sp: 3, b: 0.12 }, { r: 92, h: HR(3.6, -1.8), sp: -4, b: 0 }, { r: 130, h: HR(6.6, -4.6), sp: -9, b: -0.1 },
    { r: 154, h: HR(7.6, -6.6), sp: -11, b: -0.28 }, { r: 80, h: HR(5.2, 0.2), sp: 7, b: -0.42 }, { r: 34, h: HR(1.2, 2), sp: 12, b: 0.32 },
    { r: 38, h: HR(0.6, 1.6), sp: 9, b: 0.18 }, { r: RP - 4, h: HR(0, 0.6), sp: 5, b: 0.14 },
  ];
  CHAR.registerPose('menucast', { n: 8, dur: 0.8, loop: false, fn: (u, i) => {
    const k = K[i];
    return { noRod: false, spine: [k.sp, 0, 0], neck: [-k.sp * 0.5, 0, 0], handR: k.h, handL: 'fore', rod: { pitch: k.r, yaw: k.r > 90 ? -ROD_YAW : ROD_YAW, bend: k.b }, // back over the RIGHT shoulder
      hipL: [i >= 4 ? -10 : 4, 0, 5], hipR: [i >= 4 ? 6 : -6, 0, -5], knL: [i >= 4 ? 10 : 2, 0, 0], knR: [i >= 4 ? 6 : 10, 0, 0] };
  } });
}

// ================================================================================================= MenuScene
export function createMenuScene(o = {}) { return new MenuScene(o); }

export class MenuScene {
  constructor(o = {}) {
    this.o = o;
    this.look = o.look || null;
    this.A = {};
    this.ready = false;
    this.bootT = 0;
    this.rng = new RNG(35);
    // shot config (dev pages / key art may override: o.dev = {yaw, rest, bobber, sun, grouper, leap: [p0, p1, top]})
    const D = o.dev || {};
    this.cfg = { yaw: D.yaw ?? SPRITE_YAW, rest: D.rest || CAM_REST, bobber: D.bobber || BOBBER, sun: D.sun ? norm3(D.sun) : MENU_SUN, grouper: D.grouper || GROUPER_AT, leap: D.leap || [[-58, -1, -235], [-20, -1, -228], 19] };
    this.resize(o.W || 960, o.H || 540);
    this.tasks = this.buildTasks();
    this.total = this.tasks.length;
  }

  get gl() { return !!this.E; }

  resize(W, H) {
    W = Math.max(64, Math.round(W)); H = Math.max(64, Math.round(H));
    if (W === this.W && H === this.H) return;
    this.W = W; this.H = H;
    this.u = H / 540;
    if (this.E) this.E.resize(W, H);
    this.atlasC ||= makeCanvas(2048, 1024);
    this.atlasG ||= ctxOf(this.atlasC);
    this.spriteS = null; // the angler's sprite level follows the frame height
  }

  // ---------------------------------------------------------------------------------- progressive assets
  buildTasks() {
    const out = [];
    const add = (name, fn) => out.push({ name, fn });
    add('gl', () => {
      this.E = createVoxGL(this.W, this.H, { lowPower: !!this.o.lowPower });
      // a software rasteriser (no GPU) gets the cheap path: half-res scene, no planar reflection (o.hq keeps it full)
      if (this.E?.software && !this.o.lowPower && !this.o.hq) { this.E.dispose(); this.E = createVoxGL(this.W, this.H, { lowPower: true }); }
    });
    add('island', () => this.buildIsland());
    add('props', () => this.buildProps());
    add('boat', () => this.buildBoat());
    add('bits', () => this.buildBits());
    add('fish', () => this.buildFish());
    add('grouper', () => { try { warmSeal(64, ['idle']); } catch (e) { /* optional */ } });
    add('grouper2', () => { try { warmSeal(64, ['wave', 'look']); } catch (e) { /* optional */ } });
    add('char', () => this.warmCharacter());
    add('fishwarm', () => this.warmFish());
    return out;
  }

  // Spend about budgetMs on assets; returns the progress 0..1.
  build(budgetMs = 12) {
    const t0 = performance.now();
    while (this.tasks.length && performance.now() - t0 < budgetMs) {
      const job = this.tasks[0];
      let again = false;
      try { again = job.fn() === 'again'; } catch (e) { console.warn('menu scene asset ' + job.name, e); }
      if (!again) this.tasks.shift();
      else if (performance.now() - t0 > budgetMs * 0.6) break;
    }
    if (!this.tasks.length) this.ready = true;
    return this.progress();
  }
  progress() { return this.ready ? 1 : clamp01(1 - this.tasks.length / Math.max(1, this.total) + (this.tasks[0]?.name === 'char' ? clamp01((this.warmN || 0) / 30) * 0.08 : 0)); }

  mesh(model, o) { return this.E ? this.E.mesh(model, o) : null; }

  buildIsland() {
    if (!this.E) return;
    const I = islandModel();
    const { NX, NZ, NY, vox } = ISLE;
    this.isle = I;
    this.A.isle = this.mesh(I.m, { scale: vox, origin: [NX / 2, 0, NZ / 2] });
    this.E.heightmap(I.hmap, NX, NZ, [ISLAND_AT[0] - (NX / 2) * vox, ISLAND_AT[2] - (NZ / 2) * vox, NX * vox, NZ * vox], [NY * vox, 64]);
  }

  islePoint(at, xf, zf, s = 1) {
    const { NX, NZ, vox } = ISLE;
    const x = Math.floor(xf * NX), z = Math.floor(zf * NZ);
    const h = Math.max(0, this.isle?.at(x, z) ?? 0);
    return [at[0] + (x - NX / 2) * vox * s, (h - ISLE.sink) * vox * s, at[2] + (z - NZ / 2) * vox * s];
  }

  buildProps() {
    if (!this.E) return;
    const P = (this.A.props = { turbines: [], clouds: [] });
    P.tower = this.mesh(turbineModel(), { scale: 3.2, origin: [5.5, 0, 5.5] });
    P.rotor = this.mesh(rotorModel(), { scale: 3.2, origin: [30, 30, 2.5] });
    for (const [xf, zf, s] of [[0.66, 0.36, 1.15], [0.75, 0.43, 1.1], [0.84, 0.5, 1.05], [0.4, 0.4, 1.05], [0.5, 0.62, 1], [0.58, 0.24, 0.95], [0.3, 0.6, 0.9]]) {
      P.turbines.push({ p: this.islePoint(ISLAND_AT, xf, zf), s, ph: xf * 7, yaw: 0.25 });
    }
    for (const [xf, zf] of [[0.62, 0.4], [0.45, 0.45], [0.75, 0.5]]) P.turbines.push({ p: this.islePoint(ISLAND2_AT, xf, zf, 0.7), s: 0.8, ph: xf * 5, yaw: 0.25 });
    P.city = this.mesh(cityModel(), { scale: 3.4, origin: [22, 0, 22] });
    P.cityAt = this.islePoint(ISLAND_AT, 0.22, 0.5);
    P.globe = this.mesh(globeModel(), { scale: 12, origin: [23.5, 23.5, 23.5] });
    P.globeAt = [-3600, 1500, -9800];
    const cloudMeshes = [1, 2, 3, 4].map((s) => this.mesh(cloudModel(s), { scale: 34, origin: [22, 0, 13] }));
    const r = new RNG(135);
    for (let i = 0; i < 14; i++) P.clouds.push({ mesh: cloudMeshes[i % 4], p: [r.float(-9000, 9000), r.float(600, 2600), r.float(-14000, -5600)], s: r.float(0.8, 1.6), yaw: r.float(-0.6, 0.6), v: r.float(18, 40) });
    this.A.gulls = [0, 1, 2].map((ph) => this.mesh(gullModel(ph), { scale: 0.55, origin: [7, 4, 13] }));
  }

  buildBoat() {
    if (!this.E) return;
    const st = this.o.boat || {};
    let T0 = null;
    try { T0 = BM.buildBoatModel(st.tier | 0, null, null, st.parts || null); } catch (e) { try { T0 = BM.buildBoatModel(0, null, null, null); } catch (e2) { T0 = null; } }
    if (!T0) return;
    const piv = [T0.pivot[0], T0.wl ?? T0.pivot[1], T0.zc + 0.5];
    const stand = T0.A?.stand || [T0.pivot[0] - 6, (T0.wl ?? 3) + 4, T0.zc];
    this.A.boat = { mesh: this.mesh(T0.m, { origin: piv }), stand: sub3([stand[0] + 0.5, stand[1], stand[2] + 0.5], piv), T: T0 };
  }

  buildBits() {
    if (!this.E) return;
    this.A.bobber = this.mesh(bobberModel(), { scale: 0.6, origin: [4.5, 4, 4.5] });
  }

  buildFish() {
    const make = (id, len) => {
      const sp = SPEC.SPECIES_BY_ID?.[id];
      if (!sp) return null;
      try {
        const c = SC.compiled(sp.look, null, sp.id);
        if (c.kind === 'chain') return null;
        const g = ART.rigGeom(c, { sw: 0, angle: 0, scale: 1, inflate: 0, still: true });
        return { sp, c, gw: Math.max(8, g.w || 30), gh: Math.max(6, g.h || 20), len };
      } catch (e) { return null; }
    };
    this.fish = JUMP_IDS.map((id) => make(id, id === 'zebrafish' ? 7 : id === 'koi' ? 13 : 10)).filter(Boolean);
  }

  // the angler's frames: the back view (idle + cast) at the sprite level this frame size needs, plus the swoop views
  anglerLevel() {
    if (this.spriteS) return this.spriteS;
    const levels = [0.75, 1, 1.25, 1.5, 1.75, 2, 2.25, 2.5, 3];
    // px per world unit at the angler in the resting shot -> sprite scale (3.2 world units per sprite px at scale 1)
    const d = Math.hypot(this.cfg.rest[0] - STAND_GUESS[0], this.cfg.rest[1] - STAND_GUESS[1], this.cfg.rest[2] - STAND_GUESS[2]);
    const want = (this.H / 2) / Math.tan((this.cfg.rest[6] * DEG) / 2) / d / 3.2;
    let s = levels[levels.length - 1];
    for (const l of levels) if (l >= want * 0.92) { s = l; break; }
    return (this.spriteS = s);
  }
  warmCharacter() {
    if (typeof CHAR.warmCharacter !== 'function') return undefined;
    this.warmN = (this.warmN || 0) + 1;
    const s = this.anglerLevel();
    let done = true;
    try {
      done = CHAR.warmCharacter(this.look, { poses: ['menuwait', 'menucast', 'menureel'], scale: s, yaw: this.cfg.yaw, ms: 8 });
    } catch (e) { done = true; }
    return !done && this.warmN < 400 ? 'again' : undefined;
  }
  warmFish() {
    if (!this.fish?.length) return undefined;
    this.fishWarm = (this.fishWarm || 0) + 1;
    const g = this.scratch || (this.scratch = ctxOf(makeCanvas(8, 8)));
    const p0 = RIG.rigStats().pending;
    for (const f of this.fish) for (const S of this.fishLevels(f)) {
      try { RIG.drawFishRig(g, f.c, { x: 4, y: 4, angle: 0, scale: S, turn: 1, speed01: 0.6, time: 0, swimPhase: 0.2, tailPhase: 0.2, pri: 3, yawBase: 0, noCull: true }); } catch (e) { /* in flux */ }
    }
    return RIG.rigStats().pending !== p0 && this.fishWarm < 600 ? 'again' : undefined;
  }
  fishLevels(f) {
    // leapers are drawn at a size quantised by quantS: warm the two levels the shot uses (near / far)
    const ppu = (this.H / 2) / Math.tan(41 * DEG / 2);
    return [140, 230].map((d) => this.quantS(Math.min(f.len * ppu / d, 520) / f.gw));
  }
  quantS(s) { return Math.pow(1.25, Math.round(Math.log(Math.max(0.05, s)) / Math.log(1.25))); }

  // ---------------------------------------------------------------------------------- atlas
  atlasBegin() {
    const g = this.atlasG;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, this.atlasC.width, this.atlasUsed || this.atlasC.height);
    g.imageSmoothingEnabled = false;
    this.ax = 0; this.ay = 0; this.ashelf = 0; this.atlasUsed = 0;
  }
  atlasCell(w, h) {
    w = Math.ceil(w) + 2; h = Math.ceil(h) + 2;
    const AW = this.atlasC.width, AH = this.atlasC.height;
    if (w > AW || h > AH) return null;
    if (this.ax + w > AW) { this.ax = 0; this.ay += this.ashelf; this.ashelf = 0; }
    if (this.ay + h > AH) return null;
    const c = { x: this.ax + 1, y: this.ay + 1, w: w - 2, h: h - 2 };
    this.ax += w; this.ashelf = Math.max(this.ashelf, h);
    this.atlasUsed = Math.max(this.atlasUsed, this.ay + h);
    return c;
  }
  uvOf(c) { const AW = this.atlasC.width, AH = this.atlasC.height; return [c.x / AW, c.y / AH, (c.x + c.w) / AW, (c.y + c.h) / AH]; }

  // ---------------------------------------------------------------------------------- the world in time
  swell(x, z, t) {
    const f = (q) => { try { return swellAt(x, z, q, SWELLS.calm); } catch (e) { return { h: Math.sin(q * 1.6) * 0.5, dx: 0, dz: 0 }; } };
    if (!this.L) return f(t);
    // seamless loop: blend the swell with itself one loop earlier (equal at t = 0 and t = L)
    const u = t / this.L, a = f(t), b = f(t - this.L);
    return { h: lerp(a.h, b.h, u), dx: lerp(a.dx, b.dx, u), dz: lerp(a.dz, b.dz, u) };
  }
  // an angular speed (rad/s) rounded to whole cycles per loop while rendering a loop
  wq(w) { return this.L ? (TAU * Math.max(1, Math.round((w * this.L) / TAU))) / this.L : w; }
  seaColours() {
    if (this.seaCol) return this.seaCol;
    let P = null;
    try { P = waterPalette('oscean', 1); } catch (e) { P = null; }
    const L = (h, k = 1) => hexLin(h).map((c) => c * k);
    this.seaCol = P
      ? { skyTop: [0.03, 0.24, 0.8], skyHor: mix3(L(P.horizon), [0.7, 0.9, 1.0], 0.55), deep: L(P.deep, 0.55), shallow: mix3(L(P.surface, 0.7), [0.04, 0.5, 0.6], 0.5) }
      : { skyTop: [0.03, 0.24, 0.8], skyHor: [0.7, 0.9, 1.0], deep: [0.0, 0.12, 0.34], shallow: [0.04, 0.5, 0.6] };
    return this.seaCol;
  }

  boatMatrix(t) {
    const s0 = this.swell(0, 0, t), sx = this.swell(10, 0, t), sz = this.swell(0, 10, t);
    const roll = Math.atan2(sx.h - s0.h, 10) * 0.9 + Math.sin(t * this.wq(1.1)) * 0.022;
    const pitch = -Math.atan2(sz.h - s0.h, 10) * 0.9 + Math.sin(t * this.wq(0.8) + 1) * 0.012;
    return M4.model([s0.dx * 0.4, s0.h * 0.7 - 0.6, s0.dz * 0.4], { yaw: BOAT_YAW, roll: pitch, pitch: roll });
  }

  // the recast cycle: 'idle' with the line out; reel the bobber in; 'cast' it out again
  // waiting = the end of the cast held (rod out over the water); reel the bobber in; cast again
  anglerPose(t) {
    if (this.L) return { pose: 'menuwait', pt: t, c: 0 }; // loops: the line stays out (menuwait lasts 3.6 s)
    const c = ((t % CAST.period) + CAST.period) % CAST.period;
    if (c >= CAST.reel && c < CAST.cast) return { pose: 'menureel', pt: c - CAST.reel, c };
    if (c >= CAST.cast && c < CAST.cast + 0.8) return { pose: 'menucast', pt: c - CAST.cast, c };
    return { pose: 'menuwait', pt: t, c };
  }
  bobberPos(t) {
    const c = ((t % CAST.period) + CAST.period) % CAST.period;
    const rod = this.rodTip || [6, 22, 0];
    const sw = this.swell(this.cfg.bobber[0], this.cfg.bobber[2], t);
    const rest = [this.cfg.bobber[0] + sw.dx * 0.4, sw.h * 0.8 + Math.sin(t * this.wq(3)) * 0.25, this.cfg.bobber[2] + sw.dz * 0.4];
    if (this.L) { rest[1] -= Math.max(0, Math.sin(t * this.wq(1.75))) ** 6 * 0.9; return rest; } // a little nibble dip per loop
    // a nibble now and then: the bobber dips twice
    const nib = c > 6.2 && c < 7.4 ? Math.max(0, Math.sin((c - 6.2) * 11)) * 1.4 * (1 - (c - 6.2) / 1.2) : 0;
    rest[1] -= nib;
    if (c < CAST.reel) return rest;
    if (c < CAST.cast) {
      // reeled in: skimming toward the boat, then lifted to the rod tip
      const k = ease.inOutQuad(clamp01((c - CAST.reel) / (CAST.cast - CAST.reel - 0.15)));
      const near = [6, 1, -24];
      const p = mix3(rest, near, Math.min(1, k * 1.25));
      if (k > 0.8) return mix3(p, rod, (k - 0.8) / 0.2);
      return p;
    }
    if (c < CAST.cast + 0.35) return rod;
    if (c < CAST.land) {
      const k = clamp01((c - CAST.cast - 0.35) / (CAST.land - CAST.cast - 0.35));
      const p = mix3(rod, rest, ease.outQuad(k));
      p[1] += Math.sin(k * Math.PI) * 42;
      return p;
    }
    return rest;
  }
  splashTimes(t) {
    if (this.L) return [];
    // the bobber landing + the nibble dips
    const c = ((t % CAST.period) + CAST.period) % CAST.period, base = t - c;
    return [base + CAST.land, base - CAST.period + CAST.land, base + 6.25, base + 6.82].filter((s) => t >= s && t - s < 1.6);
  }

  // leaping fish: deterministic events
  jumpAt(k) {
    const h1 = hash2(k, 1, 35), h2 = hash2(k, 2, 35), h3 = hash2(k, 3, 35);
    const t0 = 3.2 + k * 5.6 + h1 * 2.2;
    const x = lerp(-150, 210, h2), z = lerp(-300, -120, h3);
    const dir = hash2(k, 4, 35) < 0.5 ? -1 : 1;
    return { t0, dur: 1.05 + h1 * 0.35, p0: [x, -1, z], p1: [x + dir * (34 + h2 * 18), -1, z + (h3 - 0.5) * 20], top: 15 + h3 * 12, f: this.fish?.[Math.floor(hash2(k, 5, 35) * (this.fish?.length || 1))] };
  }

  // the camera for scene time t
  camera(t, o = {}) {
    if (this.L) {
      // a loop: a slow drift sideways and back with a breath of push-in, ending where it started
      const r = this.cfg.rest, a = (TAU * t) / this.L, d = o.drift ?? 1;
      const eye = [r[0] + Math.sin(a) * 2.4 * d, r[1] + Math.sin(a * 2) * 0.35 * d, r[2] - (1 - Math.cos(a)) * 1.6 * d];
      const target = [r[3] + Math.sin(a) * 1.6 * d, r[4] + Math.sin(a + 1) * 0.4 * d, r[5]];
      return { eye, target, fov: r[6], roll: Math.sin(a) * 0.35 * d * DEG, near: 1.5, far: 42000 };
    }
    const k0 = ease.inOutCubic(clamp01(t / 7.5)); // the opening push-in
    const row = CAM_OPEN.map((v, i) => lerp(v, this.cfg.rest[i], k0));
    let eye = row.slice(0, 3), target = row.slice(3, 6), fov = row[6];
    // a slow drift + breathing push-in
    const d = o.drift ?? 1;
    eye = add3(eye, [Math.sin(t * 0.11) * 5 * d, Math.sin(t * 0.17 + 1) * 1.6 * d, Math.sin(t * 0.07) * 4 * d - (o.push || 0) * 18]);
    target = add3(target, [Math.sin(t * 0.09 + 2) * 6 * d, Math.sin(t * 0.13) * 2 * d, 0]);
    // handheld breathing
    target = add3(target, [Math.sin(t * 0.9) * 0.35 * d, Math.sin(t * 1.3 + 0.5) * 0.25 * d, 0]);
    let roll = Math.sin(t * 0.21) * 0.6 * d;
    const sk = o.swoop || 0;
    if (sk > 0) {
      const sky = o.swoopKind === 'sky';
      const end = sky ? CAM_SKY : CAM_DIVE;
      const e = ease.inOutCubic(sk);
      // crane up over the angler's shoulder, then on: to the horizon (sky) or down onto the bobber (dive)
      const mid = sky ? [6, 62, -10] : [6, 44, 20];
      const a = mix3(eye, mid, e), b = mix3(mid, end.slice(0, 3), e);
      eye = mix3(a, b, e);
      target = mix3(target, end.slice(3, 6), sky ? ease.inOutQuad(sk) : e);
      fov = lerp(fov, end[6], e);
      roll *= 1 - e;
      roll += Math.sin(sk * Math.PI) * (sky ? -4 : 6);
    }
    return { eye, target, fov, roll: roll * DEG, near: 1.5, far: 42000 };
  }

  // ---------------------------------------------------------------------------------- draw
  render(ctx, t, o = {}) {
    if (!this.ready) return false;
    this.L = o.loop || 0;
    if (!this.E) { this.drawFlat(ctx, t); return true; }
    const E = this.E;
    const cam = (this.cam = this.camera(t, o));
    E.setCamera(cam);
    const meshes = [], glass = [], bbs = [], lines = [], parts = [];
    // the island hills, turbines, glass city, globe and clouds
    if (this.A.isle) {
      meshes.push({ mesh: this.A.isle, model: M4.model([ISLAND_AT[0], -ISLE.sink * ISLE.vox, ISLAND_AT[2]]), reflect: true, k: [0.8, 0.8, 0, 1] });
      meshes.push({ mesh: this.A.isle, model: M4.model([ISLAND2_AT[0], -ISLE.sink * ISLE.vox * 0.7, ISLAND2_AT[2]], { scale: 0.7, yaw: 2.6 }), reflect: true, k: [0.8, 0.8, 0, 1] });
    }
    const P = this.A.props;
    if (P) {
      for (const tb of P.turbines) {
        meshes.push({ mesh: P.tower, model: M4.model(tb.p, { scale: tb.s, yaw: tb.yaw }), reflect: true });
        const hub = add3(tb.p, [Math.sin(tb.yaw) * 14 * tb.s, 63 * 3.2 * tb.s, Math.cos(tb.yaw) * 14 * tb.s]);
        meshes.push({ mesh: P.rotor, model: M4.model(hub, { scale: tb.s, yaw: tb.yaw, roll: t * (this.L ? TAU / this.L : 1.4) + tb.ph }), reflect: true });
      }
      if (P.city) {
        meshes.push({ mesh: P.city, model: M4.model(P.cityAt), reflect: true, k: [1.2, 1.4, 0.25, 1] });
        glass.push({ model: M4.model(add3(P.cityAt, [0, 70, 0]), { scale: 105 }), tint: [0.55, 0.95, 1.1, 0.45], irid: 0.9, reflect: true });
      }
      if (P.globe) {
        meshes.push({ mesh: P.globe, model: M4.model(P.globeAt, { yaw: this.L ? 0.6 : t * 0.1, roll: 0.35 }), reflect: true, k: [1.2, 1.6, 0.2, 1] });
        glass.push({ model: M4.model(P.globeAt, { scale: 300 }), tint: [0.45, 1.0, 0.6, 0.5], irid: 0.6, reflect: true });
      }
      for (const c of P.clouds) {
        const x = this.L ? c.p[0] : ((c.p[0] + t * c.v + 9000) % 18000 + 18000) % 18000 - 9000;
        meshes.push({ mesh: c.mesh, model: M4.model([x, c.p[1], c.p[2]], { scale: c.s, yaw: c.yaw }), reflect: false, k: [0.3, 0.5, 0, 1], tint: [1.04, 1.06, 1.12, 0] });
      }
    }
    // gulls: lazy circles ahead of the boat, a few wing beats now and then
    if (this.A.gulls) {
      for (let i = 0; i < 4; i++) {
        const R = 120 + i * 46, w = 0.16 + i * 0.03, a = this.L ? i * 1.7 + 0.22 * Math.sin((TAU * t) / this.L + i) : t * w * (i % 2 ? -1 : 1) + i * 1.7;
        const c = [lerp(-140, 160, (i * 0.37) % 1), 62 + i * 18, -330 - i * 120];
        const p = [c[0] + Math.cos(a) * R, c[1] + Math.sin(t * this.wq(0.6) + i) * 6, c[2] + Math.sin(a) * R * 0.45];
        const vx = -Math.sin(a) * (i % 2 ? -1 : 1), vz = Math.cos(a) * 0.45 * (i % 2 ? -1 : 1);
        const beat = Math.sin(t * this.wq(0.7) + i * 2.1) > 0.55;
        const ph = beat ? [0, 1, 2, 1][Math.floor((t * this.wq(9 * TAU)) / TAU + i) % 4] : 1;
        meshes.push({ mesh: this.A.gulls[ph], model: M4.model(p, { yaw: Math.atan2(-vz, vx), roll: Math.cos(a) * 0.25 * (i % 2 ? -1 : 1) }), reflect: true, k: [1, 1, 0, 1] });
      }
    }
    // the boat
    const B = this.A.boat;
    const boatM = B ? this.boatMatrix(t) : null;
    if (B) meshes.push({ mesh: B.mesh, model: boatM, reflect: true, k: [1, 1, 0, 1] });
    // sprites
    this.atlasBegin();
    this.drawAngler(t, boatM);
    if (!this.L && this.cfg.grouper) this.drawGrouper(bbs, t);
    this.drawJumps(bbs, parts, t);
    // the bobber and the line
    const bp = this.bobberPos(t);
    if (this.A.bobber) meshes.push({ mesh: this.A.bobber, model: M4.model(bp, { roll: Math.sin(t * this.wq(2)) * 0.2, scale: clamp(Math.hypot(bp[0], bp[2]) / 70, 0.35, 1.9) }), reflect: true, k: [1.2, 1, 0, 1] });
    if (this.rodTip) {
      const a = this.rodTip, pts = [];
      const c = this.L ? 0 : ((t % CAST.period) + CAST.period) % CAST.period;
      const flying = c > CAST.cast + 0.3 && c < CAST.land;
      const sag = flying ? 1 : c > CAST.reel && c < CAST.cast ? 1.5 : 5;
      for (let i = 0; i <= 20; i++) { const k = i / 20; const p = mix3(a, bp, k); p[1] -= Math.sin(k * Math.PI) * sag * (1 - k * 0.3); pts.push(...p); }
      lines.push({ pts: new Float32Array(pts), color: [1, 1, 1, 1] });
    }
    // splash droplets at the bobber (landing, nibbles)
    for (const s of this.splashTimes(t)) this.splashParts(parts, this.bobberRest(s), t - s, 0.7, s);
    // sun glitter: sparkle stars twinkling on the water toward the sun
    for (let i = 0; i < 26; i++) {
      const h1 = hash2(i, 1, 9), h2 = hash2(i, 2, 9);
      const nper = this.L ? Math.max(1, Math.round(this.L / (2.2 + h1 * 2.5))) : 0;
      const per = this.L ? this.L / nper : 2.2 + h1 * 2.5, ph = (t / per + h2) % 1;
      if (ph > 0.35) continue;
      const k = Math.sin((ph / 0.35) * Math.PI);
      let cyc = Math.floor(t / per + h2);
      if (this.L) cyc = ((cyc % nper) + nper) % nper;
      const x = lerp(-520, 120, hash2(i, cyc, 3)), z = lerp(-900, -160, hash2(cyc, i, 4));
      parts.push({ x, y: 0.6, z, size: 2.2 + h1 * 2.5, r: 1.5, g: 1.5, b: 1.3, a: k * 0.9, kind: 2, spin: 0 });
    }
    E.atlas(this.atlasC, this.atlasUsed);
    const post = this.postFx(t, cam, o);
    const scene = {
      cam, time: (o.shaderTime ?? t) * (o.waterSpeed ?? 1), under: false, sunDir: this.cfg.sun, lightDir: LIGHT, sunCol: SUN_COL,
      ...this.seaColours(),
      haze: 0.000026, waterDens: 0.0052, caustics: 1.0, spriteExp: 1.06,
      arcs: [0, 0, 0, 0], water: true, ripple: null,
      meshes, glass, billboards: bbs, particles: parts, lines, post,
    };
    E.render(scene);
    ctx.drawImage(E.canvas, 0, 0);
    if (this.L) {
      // the water shader's own clock is not periodic: cross-fade with the same frame one loop earlier (every object
      // is identical in both, only the waves / glitter / grain differ)
      scene.time = ((o.shaderTime ?? t) - this.L) * (o.waterSpeed ?? 1);
      E.render(scene);
      const ga = ctx.globalAlpha;
      ctx.globalAlpha = ga * (t / this.L);
      ctx.drawImage(E.canvas, 0, 0);
      ctx.globalAlpha = ga;
    }
    this.blitAngler(ctx);
    return true;
  }

  bobberRest(t) { const sw = this.swell(this.cfg.bobber[0], this.cfg.bobber[2], t); return [this.cfg.bobber[0] + sw.dx * 0.4, 0, this.cfg.bobber[2] + sw.dz * 0.4]; }

  // deterministic splash: droplets thrown up + a little mist, age a (s), power k
  splashParts(out, p, a, k, seed) {
    if (a < 0 || a > 1.6) return;
    const n = Math.round(10 + 14 * k);
    for (let i = 0; i < n; i++) {
      const h1 = hash2(i, Math.floor(seed * 10), 21), h2 = hash2(i, 7, Math.floor(seed * 10)), h3 = hash2(i, 3, 5);
      const ang = h1 * TAU, sp = (6 + h2 * 14) * k, up = (14 + h3 * 22) * Math.sqrt(k);
      const life = 0.7 + h3 * 0.7;
      if (a > life) continue;
      const y = up * a - 30 * a * a;
      if (y < -0.5 && a > 0.1) continue;
      out.push({ x: p[0] + Math.cos(ang) * (1.5 * k + sp * a), y: 0.4 + y, z: p[2] + Math.sin(ang) * (1.5 * k + sp * a * 0.7), size: (0.35 + h2 * 0.8) * Math.sqrt(k + 0.3), r: 0.85, g: 1.05, b: 1.15, a: clamp01((life - a) / 0.3), kind: 0, spin: 0 });
    }
    if (a < 0.9) for (let i = 0; i < 4; i++) {
      const h = hash2(i, 11, Math.floor(seed * 10));
      out.push({ x: p[0] + (h - 0.5) * 4 * k, y: 1 + a * 4, z: p[2] + (hash2(i, 12, 3) - 0.5) * 3, size: (2.5 + h * 2.5) * k * (1 + a * 0.6), r: 1, g: 1, b: 1, a: 0.45 * (1 - a / 0.9), kind: 3, spin: 0 });
    }
  }

  // The angler is composited in 2D over the GL frame (the nearest thing to the camera), so the bubble helmet stays truly
  // translucent (the billboard pass would cut its glass away). drawAngler() poses it and finds the rod tip in the world
  // (the line starts there); blitAngler() draws it after the 3D frame.
  drawAngler(t, boatM) {
    const E = this.E, B = this.A.boat;
    this.anglerDraw = null;
    if (!B || !boatM) return;
    const st = B.stand;
    const sp = [boatM[12] + boatM[0] * st[0] + boatM[4] * st[1] + boatM[8] * st[2], boatM[13] + boatM[1] * st[0] + boatM[5] * st[1] + boatM[9] * st[2], boatM[14] + boatM[2] * st[0] + boatM[6] * st[1] + boatM[10] * st[2]];
    const pr = E.project(sp);
    if (!pr) return;
    const s = this.anglerLevel();
    const cw = Math.ceil(120 * s), ch = Math.ceil(110 * s);
    const L = this.anglerLayer || (this.anglerLayer = ctxOf(makeCanvas(cw, ch)));
    if (L.canvas.width !== cw || L.canvas.height !== ch) { L.canvas.width = cw; L.canvas.height = ch; L.imageSmoothingEnabled = false; }
    L.setTransform(1, 0, 0, 1, 0, 0);
    L.clearRect(0, 0, cw, ch);
    const { pose, pt } = this.anglerPose(t);
    const cx = Math.round(cw * 0.5), fy = ch - Math.round(6 * s);
    let A = null;
    try { A = CHAR.drawCharacter(L, cx, fy, { pose, t: pt, yaw: this.cfg.yaw, scale: s, look: this.look, shadow: false, id: 'menu', hideBackFace: true }); } catch (e) { A = null; }
    // on-screen size follows the camera (the sprite is built at the resting shot's size: ratio ~1 there)
    const ppu = E.ppu(pr[2]);
    const r = ppu / 3.2 / s;
    this.anglerDraw = { x: pr[0] - cx * r, y: pr[1] - fy * r, w: cw * r, h: ch * r, r };
    const toW = (q) => add3(sp, add3(scl3(E.right, (q[0] - cx) / (3.2 * s)), scl3(E.upv, (fy - q[1]) / (3.2 * s))));
    this.anglerAt = { pos: sp, top: A?.head ? toW(A.head) : add3(sp, [0, 20, 0]) };
    if (A?.rodTip) this.rodTip = toW(A.rodTip);
  }
  blitAngler(ctx) {
    const D = this.anglerDraw;
    if (!D || !this.anglerLayer) return;
    const crisp = Math.abs(D.r - 1) < 0.04;
    const prev = ctx.imageSmoothingEnabled;
    ctx.imageSmoothingEnabled = !crisp;
    if (crisp) ctx.drawImage(this.anglerLayer.canvas, Math.round(D.x), Math.round(D.y));
    else ctx.drawImage(this.anglerLayer.canvas, D.x, D.y, D.w, D.h);
    ctx.imageSmoothingEnabled = prev;
  }

  drawGrouper(bbs, t) {
    const E = this.E;
    const sw = this.swell(this.cfg.grouper[0], this.cfg.grouper[2], t);
    const cp = [this.cfg.grouper[0] + Math.sin(t * 0.4) * 2, this.cfg.grouper[1] + sw.h * 0.8 + Math.sin(t * 1.3) * 0.5, this.cfg.grouper[2] + Math.cos(t * 0.33) * 1.5];
    const pr = E.project(cp);
    if (!pr) return;
    const tgt = clamp(Math.round(E.ppu(pr[2]) * GROUPER_WU / 4) * 4, 12, 96);
    const size = 64, sk = tgt / size, k = tgt / GROUPER_WU;
    const cell = this.atlasCell(3.1 * tgt, 3.4 * tgt);
    if (!cell) return;
    // mostly idle; waves at the camera now and then, turns to look at you
    const c = t % 19;
    const anim = c > 9 && c < 11.2 ? 'wave' : c > 15 && c < 17 ? 'look' : 'idle';
    const cx = cell.x + cell.w / 2, by = cell.y + cell.h - 2;
    try { drawSeal(this.atlasG, { x: cx, y: by, base: 'bottom', t, size, k: sk, anim, mood: 'happy', talk: 0, facing: 1, ride: 0, id: 'menu', hover: false }); } catch (e) { /* optional */ }
    bbs.push({ pos: cp, w: cell.w / k, h: cell.h / k, ax: 0.5, ay: 2 / cell.h + 0.05, uv: this.uvOf(cell), reflect: false, wet: 0.4 });
  }

  // fish leaping out of the sea (sprite billboards seen from the camera's side) with splash droplets in and out
  drawJumps(bbs, parts, t) {
    if (!this.fish?.length) return;
    if (this.L) {
      // one leap per loop (a koi, left of the line)
      const f = this.fish.find((q) => q.sp.id === 'koi') || this.fish[0];
      const [p0, p1, top] = this.cfg.leap;
      const J = { t0: this.L * 0.14, dur: 1.15, p0, p1, top, f };
      const a = t - J.t0;
      this.splashParts(parts, J.p0, a, 1, 7.7);
      this.splashParts(parts, J.p1, a - J.dur, 0.85, 8.3);
      if (a >= 0 && a <= J.dur) {
        const u = a / J.dur, p = mix3(J.p0, J.p1, u);
        p[1] = 4 * J.top * u * (1 - u) - 2;
        const dir = norm3([J.p1[0] - J.p0[0], 4 * J.top * (1 - 2 * u) / J.dur * 0.25, J.p1[2] - J.p0[2]]);
        this.fishBillboard(bbs, J.f, p, dir, { phase: t * (Math.round(3 * this.L) / this.L), speed: 1 });
      }
      return;
    }
    const k0 = Math.max(0, Math.floor((t - 3.2 - 2.2) / 5.6));
    for (let k = Math.max(0, k0 - 1); k <= k0 + 1; k++) {
      const J = this.jumpAt(k);
      const a = t - J.t0;
      if (a < -0.1 || a > J.dur + 1.6) continue;
      this.splashParts(parts, J.p0, a, 1, J.t0);
      this.splashParts(parts, J.p1, a - J.dur, 0.85, J.t0 + 0.5);
      if (a < 0 || a > J.dur || !J.f) continue;
      const u = a / J.dur;
      const p = mix3(J.p0, J.p1, u);
      p[1] = 4 * J.top * u * (1 - u) - 2;
      const dir = norm3([J.p1[0] - J.p0[0], 4 * J.top * (1 - 2 * u) / J.dur * 0.25, J.p1[2] - J.p0[2]]);
      this.fishBillboard(bbs, J.f, p, dir, { phase: t * 3, speed: 1 });
    }
  }

  fishBillboard(out, f, p, dir, o = {}) {
    const E = this.E;
    const pr = E.project(p);
    if (!pr) return null;
    const ppu = E.ppu(pr[2]);
    const lenPx = f.len * ppu;
    if (lenPx < 3 || pr[0] < -lenPx * 2 || pr[0] > this.W + lenPx * 2 || pr[1] < -lenPx * 2 || pr[1] > this.H + lenPx * 2) return null;
    const S = this.quantS(Math.min(lenPx, 520) / f.gw);
    const spx = f.gw * S;
    const cell = this.atlasCell(spx * 1.7 + 10, spx * 1.25 + 10);
    if (!cell) return null;
    const r = dot3(dir, E.right), u = dot3(dir, E.upv), tw = -dot3(dir, E.fwd);
    const deg = Math.atan2(tw, r) / DEG, ab = Math.abs(deg);
    const Yc = ab <= 90 ? ab : 180 - ab;
    const st = {
      x: cell.x + cell.w / 2, y: cell.y + cell.h / 2, scale: S, turn: Math.cos(ab * DEG), heading: deg < 0 ? 2 * Yc : 0, yawBase: 0,
      angle: clamp(-Math.atan2(u, Math.hypot(r, tw)), -0.7, 0.7) * (deg < -90 || deg > 90 ? -1 : 1),
      swimPhase: o.phase ?? 0, tailPhase: o.phase ?? 0, speed01: o.speed ?? 0.5, time: o.phase ?? 0, emotion: 'happy', pri: 3, noCull: true,
    };
    try { RIG.drawFishRig(this.atlasG, f.c, st); } catch (e) { return null; }
    const k = spx / f.len;
    out.push({ pos: p, w: cell.w / k, h: cell.h / k, uv: this.uvOf(cell), alpha: 1, reflect: true, wet: 1 });
    return p;
  }

  postFx(t, cam, o) {
    const E = this.E;
    const P = { bloom: 0.3, chroma: 0.2, vignette: 0.38, exposure: 1.0 * (o.exposure ?? 1), saturation: 1.22, grain: 0.16, threshold: 1.45, rays: 0 };
    const flares = [];
    const sunP = E.project(add3(cam.eye, scl3(this.cfg.sun, 30000)));
    if (sunP) {
      const sx = sunP[0] / this.W, sy = sunP[1] / this.H;
      const edge = Math.min(sx, 1 - sx, sy, 1 - sy);
      const inside = clamp01((edge + 0.08) / 0.2);
      if (inside > 0) flares.push([sx, 1 - sy, 0.4 * inside, 1.0]);
    }
    P.flares = flares;
    if (this.L) P.grain = 0; // loops (GIFs): no per-frame film grain
    // soft depth of field: the far horizon a touch soft, the boat sharp
    P.dof = [2600, 5200, 0.35, 0];
    const sk = o.swoop || 0;
    if (sk > 0) { P.zoomBlur = Math.sin(sk * Math.PI) * 0.35; P.chroma += Math.sin(sk * Math.PI) * 0.4; }
    if (o.flash) P.flash = [1, 1, 1, o.flash];
    return P;
  }

  // screen anchors of the angler (for UI layout / key art)
  angler() {
    if (!this.E || !this.anglerAt) return null;
    const a = this.E.project(this.anglerAt.pos), b = this.E.project(this.anglerAt.top);
    return a && b ? { x: a[0], y: a[1], head: [b[0], b[1]] } : null;
  }

  // ---------------------------------------------------------------------------------- no WebGL2
  drawFlat(ctx, t) {
    const { W, H } = this;
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, '#1a6ee0'); g.addColorStop(0.5, '#a6e2ff'); g.addColorStop(0.52, '#3ab4f8'); g.addColorStop(1, '#0a5cc8');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#3cbf48';
    ctx.beginPath(); ctx.ellipse(W * 0.72, H * 0.52, W * 0.2, H * 0.06, 0, Math.PI, 0); ctx.fill();
    for (let i = 0; i < 40; i++) {
      const x = (hash2(i, 1, 3) * W + t * 8) % W, y = H * (0.53 + hash2(i, 2, 3) * 0.45);
      if (Math.sin(t * 3 + i) > 0.6) { ctx.fillStyle = '#ffffff'; ctx.fillRect(Math.round(x), Math.round(y), 2, 1); }
    }
    try { CHAR.drawCharacter(ctx, W * 0.5, H * 0.86, { pose: this.anglerPose(t).pose, t, yaw: this.cfg.yaw, scale: this.anglerLevel(), look: this.look, id: 'menuflat' }); } catch (e) { /* optional */ }
  }

  dispose() {
    try { this.E?.dispose(); } catch (e) { /* ignore */ }
    this.E = null;
  }
}
