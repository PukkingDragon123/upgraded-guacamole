// Reel crank gesture detector: measures how fast the pointer circles around a moving centre.
// Works in SCREEN coordinates (what the player physically does with the mouse), so it is unaffected
// by camera zoom. The centre is the centroid of the last ~0.4 s of samples, which settles on the
// middle of whatever loop the player is drawing and follows it when the loop drifts around.
// [feel35] A second, centre-free estimate: how fast the pointer's heading turns (a circle turns its heading 360 degrees
// per lap). Measured around a centroid that is still sitting on the loop's rim, the first quarter turn after you start
// circling read at about half speed with a tiny radius (a dead start); the heading rate and the curvature radius
// (speed / turn rate) are right from the second frame, so for the first WINDOW seconds of a movement the larger
// agreeing estimate wins.

import { TAU, clamp, clamp01, damp } from '../core/math.js';

const WINDOW = 0.42; // seconds of samples for the centroid
const MIN_R = 5; // logical px: smaller wiggles do not count

export class Crank {
  constructor() {
    this.reset(-100, -100);
  }

  reset(x, y) {
    this.samples = [];
    this.t = 0;
    this.cx = x; this.cy = y;
    this.x = x; this.y = y;
    this.prevA = null;
    this.omega = 0; // smoothed signed angular velocity (rad/s)
    this.spin = 0; // accumulated signed angle (drives the knob)
    this.speed = 0; // revolutions per second
    this.power = 0; // 0..1.25 crank strength
    this.radius = 0;
    this.dir = 0; // +1 clockwise (screen), -1 counter-clockwise, 0 idle
    this.turns = 0; // signed revolutions since reset
    this.stun = 0; // seconds the crank is jammed (projectile hits)
    this.da = 0;
    this.px = x; this.py = y; this.prevH = null; // [feel35] heading tracker
  }

  get active() { return this.power > 0.12; }

  update(dt, x, y) {
    if (!(dt > 0)) return;
    this.t += dt;
    this.x = x; this.y = y;
    this.stun = Math.max(0, this.stun - dt);
    const s = this.samples;
    s.push([x, y, this.t]);
    while (s.length > 3 && this.t - s[0][2] > WINDOW) s.shift();
    let sx = 0, sy = 0;
    for (const p of s) { sx += p[0]; sy += p[1]; }
    const mx = sx / s.length, my = sy / s.length;
    // far jumps (pointer teleported) re-seed the centre
    if (Math.hypot(mx - this.cx, my - this.cy) > 160) { this.cx = mx; this.cy = my; this.prevA = null; }
    this.cx = damp(this.cx, mx, 14, dt);
    this.cy = damp(this.cy, my, 14, dt);
    const dx = x - this.cx, dy = y - this.cy;
    const r = Math.hypot(dx, dy);
    this.radius = damp(this.radius, r, 8, dt);
    const a = Math.atan2(dy, dx);
    let da = 0;
    if (this.prevA !== null && r > MIN_R) {
      da = a - this.prevA;
      if (da > Math.PI) da -= TAU;
      if (da < -Math.PI) da += TAU;
      if (Math.abs(da) > 2.7) da = 0; // ambiguous half-turn: ignore
    }
    this.prevA = r > MIN_R ? a : null;
    // [feel35] the heading turn rate and the curvature radius
    const mvx = x - this.px, mvy = y - this.py, ml = Math.hypot(mvx, mvy);
    this.px = x; this.py = y;
    let dh = 0, rH = 0;
    if (ml > 0.75) {
      const hd = Math.atan2(mvy, mvx);
      if (this.prevH !== null) {
        dh = hd - this.prevH;
        if (dh > Math.PI) dh -= TAU;
        if (dh < -Math.PI) dh += TAU;
        if (Math.abs(dh) > 2.5) dh = 0; // a reversal (wiggling back and forth), not a turn
      }
      this.prevH = hd;
      if (Math.abs(dh) > 0.02) rH = Math.min(120, ml / Math.abs(dh));
      this.stillT = 0;
    } else if (ml < 0.2) { this.prevH = null; this.stillT = (this.stillT || 0) + dt; if (this.stillT > 0.12) this.moveT = 0; }
    this.moveT = (this.moveT || 0) + dt;
    // only while the centroid window still holds samples from before the pointer started moving (steady circling is
    // measured exactly as before: the spin balance is unchanged)
    if (this.moveT < WINDOW) {
      if (dh && (!da || Math.sign(dh) === Math.sign(da)) && Math.abs(dh) * 0.85 > Math.abs(da)) da = dh * 0.85; // (a little under: heading noise)
      if (rH > this.radius) this.radius = damp(this.radius, rH, 8, dt);
    }
    this.da = da;
    this.omega = damp(this.omega, da / dt, 7, dt);
    this.spin += da;
    this.turns += da / TAU;
    const rev = Math.abs(this.omega) / TAU;
    this.speed = rev;
    const rk = clamp01((this.radius - 3) / 9);
    const target = this.stun > 0 ? 0 : clamp((rev - 0.3) / 2, 0, 1.25) * rk;
    this.power = damp(this.power, target, target > this.power ? 9 : 6, dt);
    this.dir = rev > 0.3 ? Math.sign(this.omega) : 0;
  }
}
