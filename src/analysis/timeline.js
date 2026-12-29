// The drive as measured so far, indexed by video time: where the camera car was, what the road
// looked like next to it, which vehicles were around, where the video cuts to another scene.
// The analysis runs a few seconds ahead of the picture on screen, so for the game this is a record
// of the *future*: the course is simply where the car is going to drive.
//
// World frame: metres, X right, Z forward at the start, heading θ + = to the right.

import { RoadShape } from './roadShape.js';

const LANE_WIDTH = 3.5; // m, typical lane; gives the camera height
const BASE_HEIGHT = 1.3; // m, camera height the analysis assumes
const MASK_W = 320;
const MASK_H = 180;
const MAX_PENDING = 90;
const KEEP_LOOKS = 7; // s of model results kept, to look at them again with a better calibration
const DIP = 1.3; // s: speeds are compared with this much before and after

export class Timeline {
  constructor() {
    this.roadShape = new RoadShape(MASK_W, MASK_H);
    this.reset();
  }

  reset() {
    // Motion samples; index 0 is the first frame.
    this.t = [];
    this.dt = [];
    this.turn = [];
    this.slip = [];
    this.raw = []; // m/s as measured, for BASE_HEIGHT
    this.step = []; // m, cleaned, for BASE_HEIGHT
    this.known = [];
    this.nod = [];
    this.stop = [];
    this.light = [];
    this.scene = []; // number of the scene (goes up at every cut)
    this.x = [];
    this.z = [];
    this.th = [];
    this.s = [];
    /** Scene changes: { t0, t1, sure } old scene ends, new scene begins. Not sure: maybe only a hitch. */
    this.cuts = [];
    /** Road looks: { t, centre, half, left, right, conf, roadConf } relative to the car, m. */
    this.roads = [];
    this.tracks = []; // vehicles, see #vehicles
    this.nextId = 1;
    this.pending = []; // model results waiting for their motion sample
    this.done = []; // … and those already used, for a while
    /** Cameras { from, vpX, horizon, f, hood, height, … }, each valid from video time `from` on. */
    this.cams = [];
    this.version = 0; // changes whenever something was added
  }

  /** The newest camera; null until the calibration is done. */
  get cal() { return this.cams.length ? this.cams[this.cams.length - 1] : null; }
  get start() { return this.t.length ? this.t[0] : 0; }
  get end() { return this.t.length ? this.t[this.t.length - 1] : -1; }

  // ───────────────────────────── input ─────────────────────────────

  /** @param c { vpX, horizon, f, hood } shares of the picture; with `from` it is another camera */
  setCalibration(c) {
    let cam = this.cal;
    if (!cam || c.from !== undefined) {
      this.cams = this.cams.filter((q, k) => k === 0 || q.from < c.from - 1e-3);
      const scale = c.scale ?? cam?.scale ?? 1; // probably the same car
      // widths: lane widths seen, for the height; settled: the height does not change any more
      const from = cam ? c.from : -Infinity;
      cam = { from, vpX: 0, horizon: 0, f: 0, hood: 1, scale, height: BASE_HEIGHT * scale, widths: [], settled: c.scale !== undefined };
      this.cams.push(cam);
    }
    cam.vpX = c.vpX;
    cam.horizon = c.horizon;
    cam.f = c.f;
    cam.hood = c.hood;
    this.version++;
  }

  addMotion(m) {
    const n = this.t.length;
    if (n && m.t <= this.t[n - 1] + 1e-4) return;
    if (!n) this.#push(m.t - m.dt, 0, m, 0);
    this.#push(m.t, m.dt, m, m.forward);
    const last = this.t.length - 1;
    let from = last;
    if (m.known && last > 1 && !this.known[last - 1]) from = this.#backfill(last, m.speed);
    this.#integrate(Math.min(from, this.#clean(last)));
    this.#drainPending();
    this.version++;
  }

  #push(t, dt, m, forward) {
    this.t.push(t);
    this.dt.push(dt);
    this.turn.push(dt ? m.turn : 0);
    this.slip.push(dt ? m.slip : 0);
    this.step.push(forward);
    this.raw.push(dt ? forward / dt : 0);
    this.known.push(m.known);
    this.nod.push(m.nod);
    this.stop.push(m.stopped);
    this.light.push(m.light ?? (this.light.length ? this.light[this.light.length - 1] : 110));
    this.scene.push(this.cuts.length);
    this.x.push(0);
    this.z.push(0);
    this.th.push(0);
    this.s.push(0);
  }

  /** The first reliable speed of a scene also holds for the moments just before it. */
  #backfill(last, speed) {
    let i = last - 1;
    while (i > 0 && !this.known[i] && this.scene[i] === this.scene[last]) {
      if (!this.stop[i]) this.step[i] = (this.raw[i] = speed) * this.dt[i];
      this.known[i] = true;
      i--;
    }
    return i + 1;
  }

  /**
   * Single wrong readings: a car does not brake to half its speed and is fast again within a second.
   * As the recent past already has a future, such dips and peaks can be seen and taken out.
   * Returns the first sample that changed.
   */
  #clean(last) {
    const { t, raw, step, dt, stop, scene } = this;
    let first = last;
    const list = (this.sorted ??= []);
    for (let j = last; j > 0 && t[last] - t[j] < DIP + 0.2; j--) {
      if (stop[j]) continue;
      list.length = 0;
      for (let k = j; k > 0 && t[j] - t[k] < DIP && scene[k] === scene[j]; k--) list.push(raw[k]);
      for (let k = j + 1; k <= last && t[k] - t[j] < DIP && scene[k] === scene[j]; k++) list.push(raw[k]);
      list.sort((a, b) => a - b);
      const mid = list[list.length >> 1];
      const v = Math.abs(raw[j] - mid) > 0.8 + 0.22 * mid ? mid : raw[j];
      if (Math.abs(v * dt[j] - step[j]) > 1e-4) {
        step[j] = v * dt[j];
        first = j;
      }
    }
    return first;
  }

  #integrate(from) {
    const { x, z, th, s, turn, slip, step, cams } = this;
    let k = 0;
    for (let i = Math.max(1, from); i < x.length; i++) {
      while (k + 1 < cams.length && cams[k + 1].from <= this.t[i] + 1e-3) k++;
      const d = step[i] * (cams[k]?.scale ?? 1);
      const a = th[i - 1] + turn[i] / 2 + slip[i];
      x[i] = x[i - 1] + d * Math.sin(a);
      z[i] = z[i - 1] + d * Math.cos(a);
      th[i] = th[i - 1] + turn[i];
      s[i] = s[i - 1] + d;
    }
  }

  /** Drops everything measured after time t. */
  truncate(t) {
    let n = this.t.length;
    while (n > 0 && this.t[n - 1] > t + 1e-4) n--;
    for (const a of [this.t, this.dt, this.turn, this.slip, this.raw, this.step, this.known, this.nod, this.stop, this.light, this.scene, this.x, this.z, this.th, this.s]) a.length = n;
    this.version++;
  }

  /** The video cuts to another scene: the course runs straight on across the gap. */
  addCut({ t0, t1, sure }) {
    this.truncate(t0);
    this.pending = this.pending.filter((p) => p.t < t0 || p.t >= t1);
    this.#lookAgain(t0);
    const n = this.t.length;
    if (!n) return;
    this.cuts.push({ t0: this.t[n - 1], t1, sure });
    const dt = t1 - this.t[n - 1];
    if (dt > 1e-3) {
      const v = this.dt[n - 1] > 0 ? this.step[n - 1] / this.dt[n - 1] : 0;
      // Only a hitch, in the middle of a bend perhaps? Then the bend goes on.
      let turn = 0;
      if (!sure) {
        const j = this.indexAt(this.t[n - 1] - 0.3);
        const span = this.t[n - 1] - this.t[j];
        if (span > 0.05) turn = ((this.th[n - 1] - this.th[j]) / span) * Math.min(dt, 0.5);
      }
      this.#push(t1, dt, { turn, slip: 0, known: true, nod: 0, stopped: false }, v * dt);
      this.#integrate(this.t.length - 1);
    }
    this.version++;
  }

  /** The scene that starts at `from` is measured again (another camera was recognized). */
  redo(from) {
    this.truncate(from + 1e-3);
    this.#lookAgain(from);
    this.version++;
  }

  /** Forgets road and vehicles from time t on; the model results are used again with the new motion. */
  #lookAgain(t) {
    this.roads = this.roads.filter((r) => r.t < t);
    for (const v of this.tracks) {
      let n = v.t.length;
      while (n > 0 && v.t[n - 1] >= t) n--;
      for (const a of [v.t, v.x1, v.y1, v.x2, v.y2]) a.length = n;
      v.open = false;
      v.smoothed = 0;
    }
    this.tracks = this.tracks.filter((v) => v.t.length);
    this.pending = [...this.done.filter((p) => p.t >= t), ...this.pending];
    this.done = this.done.filter((p) => p.t < t);
  }

  /** Model result for the frame at time t: masks 320×180 and vehicle boxes (0..1). */
  addScene(t, lane, drive, boxes, count) {
    this.pending.push({ t, lane, drive, boxes, count });
    if (this.pending.length > MAX_PENDING) this.pending.shift();
    this.#drainPending();
  }

  #drainPending() {
    if (!this.cal || !this.t.length) return;
    while (this.pending.length && this.pending[0].t <= this.end + 1e-3) {
      const p = this.pending.shift();
      if (p.t < this.start - 0.05) continue;
      this.#look(p);
      this.done.push(p);
      while (this.done[0].t < p.t - KEEP_LOOKS) this.done.shift();
    }
  }

  // ───────────────────────────── road and vehicles ─────────────────────────────

  #look({ t, lane, drive, boxes, count }) {
    const cal = this.camAt(t);
    const i = this.indexAt(t);
    const nod = this.nod[i];
    // Bend right now: turning over the last half second.
    let j = i;
    while (j > 0 && t - this.t[j] < 0.5) j--;
    const ds = this.s[i] - this.s[j];
    const kappa = ds > 1 ? (this.th[i] - this.th[j]) / ds : 0;
    const speed = ds / Math.max(0.1, this.t[i] - this.t[j]);
    const cam = { foeX: cal.vpX * MASK_W, foeY: (cal.horizon + nod) * MASK_H, f: cal.f * MASK_W, h: cal.height, hoodY: cal.hood * MASK_H };
    const r = this.roadShape.update(lane, drive, cam, kappa, speed);
    const width = r.right - r.left;
    const good = r.conf > 0.25 && width > 2.3 * cal.scale && width < 5.2 * cal.scale;
    if (good && !cal.settled) cal.widths.push(width / cal.scale);
    this.roads.push({
      t,
      centre: good ? (r.left + r.right) / 2 : NaN,
      half: good ? width / 2 : NaN,
      left: r.roadConf > 0.3 ? -r.roadLeft : NaN, // distances, + = away from the car
      right: r.roadConf > 0.3 ? r.roadRight : NaN,
      conf: r.conf,
      roadConf: r.roadConf,
    });
    this.#vehicles(t, boxes, count, cam);
    this.lastLook = { t, lane, drive, boxes, count, kappa };
  }

  /** Links vehicle boxes over time. A track keeps its boxes; positions are worked out when needed. */
  #vehicles(t, boxes, count, cam) {
    const taken = new Set();
    for (const v of this.tracks) if (v.open && t - v.t[v.t.length - 1] > 0.75) v.open = false;
    const open = this.tracks.filter((v) => v.open);
    const pairs = [];
    for (let k = 0; k < count; k++) {
      const o = k * 5;
      const x1 = boxes[o], y1 = boxes[o + 1], x2 = boxes[o + 2], y2 = boxes[o + 3];
      if (y1 * MASK_H > cam.hoodY - 6 || y2 * MASK_H < cam.foeY + 1.5) continue; // own hood, or not on the road
      if (x2 - x1 > 0.85) continue;
      // Width on the road: reflections and shadows on the bonnet are no vehicles.
      const metres = ((x2 - x1) * MASK_W * cam.h) / Math.max(1, y2 * MASK_H - cam.foeY);
      if (metres > 3.4 && x1 > 0.02 && x2 < 0.98) continue;
      pairs.push({ k, x1, y1, x2, y2 });
    }
    const costs = [];
    for (const p of pairs) {
      for (const v of open) {
        const n = v.t.length - 1;
        const gap = t - v.t[n];
        // Predict the box with its last drift.
        const pr = v.pr;
        const px = pr[0] + v.vx * gap;
        const py = pr[1] + v.vy * gap;
        const w = (p.x2 - p.x1 + v.x2[n] - v.x1[n]) / 2;
        const h = (p.y2 - p.y1 + v.y2[n] - v.y1[n]) / 2;
        const dx = Math.abs((p.x1 + p.x2) / 2 - px) / (w + 0.01);
        const dy = Math.abs(p.y2 - py) / (h + 0.01);
        const dw = Math.abs(Math.log((p.x2 - p.x1) / (v.x2[n] - v.x1[n])));
        const c = dx + dy + 0.7 * dw;
        if (c < 1.1 + gap) costs.push({ c, p, v });
      }
    }
    costs.sort((a, b) => a.c - b.c);
    for (const { p, v } of costs) {
      if (p.done || taken.has(v)) continue;
      p.done = true;
      taken.add(v);
      const n = v.t.length - 1;
      const gap = Math.max(0.03, t - v.t[n]);
      const cx = (p.x1 + p.x2) / 2;
      v.vx += 0.5 * ((cx - v.pr[0]) / gap - v.vx);
      v.vy += 0.5 * ((p.y2 - v.pr[1]) / gap - v.vy);
      v.pr = [cx, p.y2];
      push(v, t, p);
    }
    for (const p of pairs) {
      if (p.done) continue;
      const v = { id: this.nextId++, open: true, t: [], x1: [], y1: [], x2: [], y2: [], vx: 0, vy: 0, pr: [(p.x1 + p.x2) / 2, p.y2] };
      push(v, t, p);
      this.tracks.push(v);
    }
  }

  /** Forgets what lies further back than time t (long videos would otherwise pile up). */
  prune(t) {
    this.tracks = this.tracks.filter((v) => v.open || v.t[v.t.length - 1] > t);
    while (this.cams.length > 1 && this.cams[1].from < t) this.cams.shift();
  }

  /**
   * Camera height from the lane widths seen so far. Called with the video time about to be shown:
   * what is on screen must not change its size any more.
   */
  settle(t) {
    for (let k = 0; k < this.cams.length; k++) {
      const cam = this.cams[k];
      if (cam.settled || cam.from > t) continue;
      cam.settled = true;
      if (cam.widths.length < 8) continue;
      const w = cam.widths.sort((a, b) => a - b);
      const scale = Math.max(0.65, Math.min(1.7, LANE_WIDTH / w[w.length >> 1]));
      const g = scale / cam.scale;
      cam.scale = scale;
      cam.height = BASE_HEIGHT * scale;
      cam.widths = [];
      const end = this.cams[k + 1]?.from ?? Infinity;
      for (const r of this.roads) {
        if (r.t < cam.from || r.t >= end) continue;
        r.centre *= g;
        r.half *= g;
        r.left *= r.left > 90 ? 1 : g;
        r.right *= r.right > 90 ? 1 : g;
      }
      this.#integrate(cam.from === -Infinity ? 1 : this.indexAt(cam.from));
      this.version++;
    }
  }

  // ───────────────────────────── queries ─────────────────────────────

  /** The camera that films at video time t. */
  camAt(t) {
    const { cams } = this;
    let k = cams.length - 1;
    while (k > 0 && cams[k].from > t + 1e-3) k--;
    return k < 0 ? null : cams[k];
  }

  /** Last sample at or before time t. */
  indexAt(t) {
    const a = this.t;
    let lo = 0;
    let hi = a.length - 1;
    while (lo < hi) {
      const m = (lo + hi + 1) >> 1;
      if (a[m] <= t) lo = m; else hi = m - 1;
    }
    return lo;
  }

  /** Camera pose at time t, interpolated. */
  pose(t, out) {
    const i = this.indexAt(t);
    const j = Math.min(i + 1, this.t.length - 1);
    const span = this.t[j] - this.t[i];
    const k = span > 1e-6 ? Math.max(0, Math.min(1, (t - this.t[i]) / span)) : 0;
    out.x = this.x[i] + k * (this.x[j] - this.x[i]);
    out.z = this.z[i] + k * (this.z[j] - this.z[i]);
    out.th = this.th[i] + k * (this.th[j] - this.th[i]);
    out.s = this.s[i] + k * (this.s[j] - this.s[i]);
    out.nod = this.nod[i] + k * (this.nod[j] - this.nod[i]);
    out.speed = span > 1e-6 ? (this.s[j] - this.s[i]) / span : 0;
    out.stopped = this.stop[j];
    out.scene = this.scene[i];
    out.light = this.light[i];
    return out;
  }

  /** Average speed over ±w seconds. */
  speedAt(t, w = 0.4) {
    const i = this.indexAt(t - w);
    const j = Math.min(this.t.length - 1, this.indexAt(t + w) + 1);
    const span = this.t[j] - this.t[i];
    return span > 0.05 ? (this.s[j] - this.s[i]) / span : 0;
  }

  /** Time at which the car reaches distance s. */
  timeAt(s) {
    const a = this.s;
    let lo = 0;
    let hi = a.length - 1;
    while (lo < hi) {
      const m = (lo + hi) >> 1;
      if (a[m] >= s) hi = m; else lo = m + 1;
    }
    if (lo === 0) return this.t[0];
    const d = a[lo] - a[lo - 1];
    return this.t[lo - 1] + (d > 1e-6 ? (s - a[lo - 1]) / d : 1) * (this.t[lo] - this.t[lo - 1]);
  }
}

function push(v, t, p) {
  v.t.push(t);
  v.x1.push(p.x1);
  v.y1.push(p.y1);
  v.x2.push(p.x2);
  v.y2.push(p.y2);
}
