// Turns the stream of video frames into "how the camera car moves", ready for the course builder.
//   - calibrates itself (foe.js) from the first seconds that really move, then measures those
//     buffered seconds again with the calibration, so nothing is lost and nobody has to help;
//   - keeps refining the calibration while driving;
//   - finds scene cuts and cross-fades, where the measurement starts over.
// Runs inside motionWorker.js; no DOM here, so it can also be tested on plain arrays.

import { Odometry, focalPx, turnShiftPx } from './odometry.js';
import { FoeCalibrator } from './foe.js';

const MASK_W = 320;
const MASK_H = 180;
const PAST_MAX = 130; // frames kept while calibrating
const PAST = 64; // … and afterwards, about 5 s
const CAL_MIN_STEPS = 26; // steps with real motion before the first solve
const CAL_SIGMA = 1.6; // px, good enough to start
const CAL_GIVE_UP = 60; // steps: take what we have
const REFINE_EVERY = 24; // steps between refinements
const CUT_TRACKED = 0.16; // share of features that can be followed across a cut: hardly any
const FINE_TRACKED = 0.34; // … and within one scene
const CUT_LIKENESS = 0.85; // pictures of one scene still match this well at some small shift
const FADE_TIME = 0.65; // s without a usable step: a cross-fade
const OTHER_PLACE = 0.27; // share of picture blocks found again: below this it is surely another place
const NEW_CAMERA = 16; // px: the vanishing point moved this far at a cut → other camera or zoom
const TIGHT = 30; // px sideways shift: bends too tight to learn from
const CHECK_EVERY = 10; // steps between looks whether the camera has changed unnoticed
const CHECK_STEPS = 20; // steps such a look goes back
const MELT = 0.6; // s before that: a cross-fade
const CLEARLY = 0.6; // … and by how much the new camera must explain them better

export class MotionAnalyzer {
  /** @param emit called with each message: {type:'motion'|'calibration'|'cut', …} */
  constructor(emit, { width = 640, height = 360, fov = 80, camHeight = 1.3 } = {}) {
    this.emit = emit;
    this.W = width;
    this.H = height;
    this.odo = new Odometry(width, height);
    this.foe = new FoeCalibrator(width, height);
    this.cam = { foeX: width / 2, foeY: height / 2, f: focalPx(fov, width), h: camHeight, hoodY: height };
    // What the road model saw last (`latest`), and what belongs to the frame being measured.
    this.latest = { drive: new Uint8Array(MASK_W * MASK_H), boxes: new Float32Array(80), count: 0 };
    this.drive = this.latest.drive;
    this.boxes = this.latest.boxes;
    this.boxCount = 0;
    this.hasDrive = false;
    this.blocked = null; // Uint8Array 80×45: picture parts that are not the outside world
    this.hoodVotes = new Float32Array(MASK_H + 1);
    this.isRoad = (x, y) => this.drive[(y >> 1) * MASK_W + (x >> 1)] > 128;
    this.usable = (x, y) => {
      if (y >= this.cam.hoodY - 2) return false;
      if (this.blocked && this.blocked[(y >> 3) * 80 + (x >> 3)]) return false;
      const b = this.boxes;
      for (let k = 0; k < this.boxCount; k++) {
        const o = k * 5;
        if (x > b[o] * width - 4 && x < b[o + 2] * width + 4 && y > b[o + 1] * height - 4 && y < b[o + 3] * height + 4) return false;
      }
      return true;
    };
    this.thumb = new Float32Array(3600);
    this.prevThumb = new Float32Array(3600);
    this.clearThumb = new Float32Array(3600); // last picture before a fade
    this.restart();
  }

  /** Forgets everything measured (new video, seek). A known calibration may be handed in. */
  restart(cam = null) {
    this.odo.reset();
    this.foe.reset();
    this.calibrated = false;
    if (cam) {
      Object.assign(this.cam, cam);
      this.calibrated = true;
    }
    this.queue = []; // frames waiting to be measured: { gray, t, drive, boxes, count, again }
    this.past = []; // the last frames of this scene, to measure them again with a better calibration
    this.sinceCheck = 0;
    this.lastT = -1;
    this.sinceRefine = 0;
    this.replaying = false;
    this.weak = 0;
    this.share = 1;
    this.suspect = null;
    this.haveThumb = false;
    this.verifying = false; // after a cut: is it still the same camera?
    this.lastSolve = null;
    this.hoodVotes.fill(0);
    this.hoodLooks = 0;
    this.roadTops = [];
  }

  /** Camera given from outside while driving. Before the first calibration it completes it. */
  setCamera(cam) {
    Object.assign(this.cam, cam);
    this.foe.reset();
    this.sinceRefine = 0;
    this.verifying = false;
    if (this.calibrated) return;
    this.calibrated = true;
    this.#announce({ sigmaX: 1, sigmaY: 1 }, true);
    this.#replay();
  }

  /** Latest model output: drivable-area mask (320×180) and vehicle boxes (0..1). */
  setScene(drive, boxes, count) {
    this.latest = { drive: drive.slice(), boxes: boxes.slice(0, 80), count: Math.min(16, count) };
    this.hasDrive = true;
    this.#updateHood(this.latest.drive);
    this.#updateRoadTop(this.latest.drive);
  }

  /** Highest picture row where road is seen: the horizon can only be above it. */
  #updateRoadTop(drive) {
    const { roadTops } = this;
    for (let y = 0; y < MASK_H; y++) {
      let n = 0;
      const row = y * MASK_W;
      for (let x = 60; x < 260; x++) if (drive[row + x] > 128) n++;
      if (n < 6) continue;
      roadTops.push((y / MASK_H) * this.H);
      if (roadTops.length > 30) roadTops.shift();
      return;
    }
  }

  /** Is this vanishing point compatible with where the road is seen? */
  #credible(r) {
    if (!r.ok) return false;
    const { roadTops } = this;
    if (roadTops.length < 5) return true;
    const top = roadTops.slice().sort((a, b) => a - b)[roadTops.length >> 1];
    return r.foeY < top + 0.02 * this.H;
  }

  /** The drivable area ends where the hood or dashboard begins: the row most columns agree on. */
  #updateHood(drive) {
    const { hoodVotes } = this;
    const horizon = Math.round((this.cam.foeY / this.H) * MASK_H);
    let seen = 0;
    for (let y = 0; y <= MASK_H; y++) hoodVotes[y] *= 0.985;
    for (let x = 90; x < 230; x += 2) {
      let y = MASK_H - 1;
      while (y > horizon + 15 && drive[y * MASK_W + x] <= 128) y--;
      if (y <= horizon + 15) continue;
      hoodVotes[y + 1] += 1;
      seen++;
    }
    if (seen < 20) return;
    this.hoodLooks++;
    // The lowest row that a good share of the votes reach.
    let total = 0;
    for (let y = 0; y <= MASK_H; y++) total += hoodVotes[y];
    let acc = 0;
    let row = MASK_H;
    for (let y = MASK_H; y >= 0; y--) {
      acc += hoodVotes[y];
      if (acc > 0.35 * total) { row = y; break; }
    }
    const target = Math.min(this.H, (row / MASK_H) * this.H);
    this.cam.hoodY = this.hoodLooks <= 3 ? target : this.cam.hoodY + 0.1 * (target - this.cam.hoodY);
  }

  /** Measures a frame right away. @param t its video time in seconds */
  push(gray, t) {
    this.enqueue(gray, t);
    while (this.work());
  }

  /** Puts a frame in line. Measuring the first seconds again takes a while; no frame is lost meanwhile. */
  enqueue(gray, t) {
    this.queue.push({ gray: gray.slice(), t, ...this.latest, again: false });
  }

  /** Measures the next frame in line. Returns false when there is none. */
  work() {
    const item = this.queue.shift();
    if (!item) return false;
    const { odo } = this;
    const { gray, t } = item;
    this.replaying = item.again;
    if (!item.again) {
      if (this.lastT >= 0 && (t <= this.lastT || t - this.lastT > 0.6)) this.#gap(t);
      if (odo.sameFrame(gray) && t - this.lastT < 0.45) return true; // the video repeated a picture
    }
    const dt = this.lastT < 0 ? 0 : t - this.lastT;
    this.lastT = t;
    this.drive = item.drive;
    this.boxes = item.boxes;
    this.boxCount = item.count;
    if (!item.again) this.#remember(item);
    const st = this.#step(item, dt);
    if (item.again) return true;
    if (!this.calibrated) this.#tryCalibrate();
    else if (this.verifying) this.#verifyCamera();
    else if (st && !this.#cameraChanged()) this.#refine();
    return true;
  }

  /** Frames waiting, without those that are measured again. */
  get waiting() { return this.queue.length - this.queue.reduce((n, q) => n + (q.again ? 1 : 0), 0); }

  #remember(item) {
    this.past.push(item);
    const max = this.calibrated && !this.verifying ? PAST : PAST_MAX;
    while (this.past.length > max) this.past.shift();
  }

  /** The clock jumped (seek, stall): start measuring anew, keep the calibration. */
  #gap(t) {
    this.odo.reset(this.odo.speed);
    this.haveThumb = false;
    this.emit({ type: 'cut', t0: this.lastT, t1: t, sure: false });
    this.lastT = -1;
    this.verifying = false;
    this.past = [];
  }

  #step(item, dt) {
    const { odo, cam } = this;
    const { gray, t } = item;
    const first = !odo.hasPrev;
    const st = odo.update(gray, dt, cam, this.usable, this.hasDrive ? this.isRoad : null);
    if (first) {
      this.#makeThumb(gray);
      return null;
    }
    const cut = this.#detectCut(item, st, dt);
    if (cut) return null;
    // Other cars moving while we stand still say nothing about the camera.
    const driving = !st.stopped && st.quiet < 0.4;
    const turn = turnShiftPx(st.yawPx, st.forward, odo.speed);
    // Before the calibration, turn and speed are not reliable enough to know the sideways shift.
    const shift = this.calibrated && odo.speedKnown ? turn : 0;
    if (driving && Math.abs(shift) < TIGHT) this.foe.add(odo.flow, this.hasDrive ? this.isRoad : () => false, t, shift);
    if (this.calibrated) {
      this.emit({
        type: 'motion', t, dt,
        turn: Math.atan(st.yawPx / cam.f), // rad, + = to the right
        slip: Math.atan(turn / cam.f), // rad, direction of travel against the camera axis
        forward: st.forward, // m
        speed: odo.speed,
        known: odo.speedKnown,
        stopped: st.stopped,
        nod: odo.pitchOffset / this.H, // share of the picture height
        conf: st.yawConf,
        light: this.light, // brightness of the scene, 0..255
      });
    }
    return st;
  }

  // ───────────────────────────── scene cuts ─────────────────────────────

  #makeThumb(gray) {
    [this.thumb, this.prevThumb] = [this.prevThumb, this.thumb];
    const thumb = makeThumb(gray, this.W, this.thumb);
    let sum = 0;
    for (let k = 0; k < 2400; k++) sum += thumb[k]; // upper two thirds
    this.light = sum / 2400;
    this.haveThumb = true;
  }

  /**
   * A cut is one step across which nothing can be followed, between steps where it works again.
   * It is therefore recognized one frame late; the receiver drops what it got since `t0`.
   */
  #detectCut(item, st, dt) {
    const { gray, t } = item;
    const had = this.haveThumb;
    this.#makeThumb(gray);
    if (!had) return false;
    const { flow } = this.odo;
    let share = 0;
    for (let i = 0; i < flow.count; i++) share += flow.ok[i];
    share = flow.count >= 20 ? share / flow.count : 0.3;
    const before = this.share;
    this.share = share;
    const suspect = this.suspect;
    this.suspect = null;
    this.weak = share < 0.22 ? this.weak + dt : 0;
    if (suspect && share >= FINE_TRACKED) {
      this.#newScene(suspect.item.t - suspect.dt, suspect.sure, suspect.item, item);
      return true;
    }
    const rows = Math.max(16, Math.min(45, Math.floor(this.cam.hoodY / 8)));
    if (this.weak === 0) this.clearThumb.set(this.thumb);
    if (this.weak > FADE_TIME) {
      this.#newScene(t - this.weak, found(this.thumb, this.clearThumb, rows) < OTHER_PLACE, item, null);
      return true;
    }
    const turning = Math.abs(st.yawPx) / this.cam.f / Math.max(0.02, dt) > 0.3;
    if (share < CUT_TRACKED && before >= FINE_TRACKED && !turning) {
      if (likeness(this.thumb, this.prevThumb, rows) < CUT_LIKENESS) this.suspect = { item, dt, sure: found(this.thumb, this.prevThumb, rows) < OTHER_PLACE };
    }
    return false;
  }

  /** Everything measured so far belongs to the old scene; `open` is the first frame of the new one. */
  #newScene(t0, sure, open, item) {
    this.emit({ type: 'cut', t0, t1: open.t, sure });
    this.weak = 0;
    this.share = 1;
    this.suspect = null;
    this.odo.reset(this.odo.speed);
    this.foe.reset();
    this.sinceRefine = 0;
    this.lastSolve = null;
    this.haveThumb = false;
    this.roadTops.length = 0;
    this.sinceCheck = 0;
    if (!this.replaying) {
      this.past = [];
      this.#remember(open);
      if (item) this.#remember(item);
      this.verifying = this.calibrated;
    }
    this.#step(open, 0);
    if (item) this.#step(item, item.t - open.t);
  }

  // ───────────────────────────── calibration ─────────────────────────────

  #tryCalibrate() {
    const { foe } = this;
    if (foe.added < CAL_MIN_STEPS || foe.added % 6) return;
    const r = foe.solve(null, this.cam.f, true);
    this.emit({ type: 'progress', steps: foe.added, need: CAL_MIN_STEPS, sigma: Math.max(r.sigmaX, r.sigmaY) });
    if (!this.#credible(r)) return;
    const settled = this.lastSolve && Math.hypot(r.foeX - this.lastSolve.x, r.foeY - this.lastSolve.y) < 5;
    this.lastSolve = { x: r.foeX, y: r.foeY };
    if (!(Math.max(r.sigmaX, r.sigmaY) < CAL_SIGMA && settled) && foe.added < CAL_GIVE_UP) return;
    this.cam.foeX = r.foeX;
    this.cam.foeY = r.foeY;
    this.calibrated = true;
    this.#announce(r, true);
    this.#replay();
  }

  /** After a cut: a clearly different vanishing point means another camera. Then measure again. */
  #verifyCamera() {
    const { foe, cam } = this;
    if (foe.added < CAL_MIN_STEPS) {
      if (this.past.length >= PAST_MAX) this.verifying = false; // hardly moving since the cut: go on as before
      return;
    }
    const r = foe.solve(null, cam.f, true);
    this.verifying = false;
    this.sinceRefine = 0;
    const other = this.#credible(r) && Math.max(r.sigmaX, r.sigmaY) < 1.6 && Math.hypot(r.foeX - cam.foeX, r.foeY - cam.foeY) > NEW_CAMERA;
    const old = other ? foe.cost(cam.foeX, cam.foeY, cam.f) : 0;
    if (other && r.cost < 0.85 * old) this.#newCamera(r, this.past);
  }

  /** Another camera since the first of these frames: take it over and measure them again. */
  #newCamera(r, frames) {
    this.cam.foeX = r.foeX;
    this.cam.foeY = r.foeY;
    this.hoodLooks = 0;
    this.hoodVotes.fill(0);
    this.past = frames;
    this.#announce(r, false, frames[0].t);
    this.emit({ type: 'redo', from: frames[0].t });
    this.#replay();
  }

  /**
   * Slow cross-fades and zooms are not seen as cuts, but the old calibration no longer explains the
   * motion afterwards. Finds that out within two to three seconds, and since when it is so.
   */
  #cameraChanged() {
    const { foe, cam } = this;
    if (++this.sinceCheck < CHECK_EVERY || foe.steps < CHECK_STEPS || foe.bend(CHECK_STEPS) > 0.8 * NEW_CAMERA) return false;
    this.sinceCheck = 0;
    const old = foe.cost(cam.foeX, cam.foeY, cam.f, 1, false, CHECK_STEPS);
    const r = foe.solve(null, cam.f, true, CHECK_STEPS);
    if (!r.ok || Math.max(r.sigmaX, r.sigmaY) > CAL_SIGMA || r.cost > CLEARLY * old) return false;
    if (Math.hypot(r.foeX - cam.foeX, r.foeY - cam.foeY) < NEW_CAMERA) return false;
    // Since when? Where the sum of what the new camera explains better is largest.
    let sum = 0;
    let most = 0;
    let since = 0;
    for (let k = 0; k < foe.steps; k++) {
      sum += foe.misfit(k, cam.foeX, cam.foeY, cam.f) - foe.misfit(k, r.foeX, r.foeY, cam.f);
      if (sum > most) {
        most = sum;
        since = k;
      }
    }
    const from = foe.timeOf(since);
    const frames = this.past.filter((q) => q.t >= from - 0.02);
    if (frames.length < CHECK_STEPS / 2) return false;
    const before = this.past[Math.max(0, this.past.indexOf(frames[0]) - 6)];
    // Whatever was measured while one scene melted into the other is worthless.
    this.emit({ type: 'cut', t0: frames[0].t - MELT, t1: frames[0].t, sure: this.#otherPlace(before.gray, frames[Math.min(6, frames.length - 1)].gray) });
    this.#newCamera(r, frames);
    return true;
  }

  /** Do these two pictures, about a second apart, show different places? */
  #otherPlace(a, b) {
    const rows = Math.max(16, Math.min(45, Math.floor(this.cam.hoodY / 8)));
    return found(makeThumb(b, this.W, new Float32Array(3600)), makeThumb(a, this.W, new Float32Array(3600)), rows) < OTHER_PLACE;
  }

  /** Measures the buffered seconds again, now with the right calibration, before anything newer. */
  #replay() {
    this.queue.unshift(...this.past.map((q) => ({ ...q, again: true })));
    this.odo.reset();
    this.foe.reset(); // filled again on the way
    this.sinceRefine = 0;
    this.sinceCheck = 0;
    this.haveThumb = false;
    this.lastT = -1;
  }

  #refine() {
    if (++this.sinceRefine < REFINE_EVERY || this.foe.steps < 30) return;
    this.sinceRefine = 0;
    const { cam, foe } = this;
    if (foe.bend(foe.steps) > NEW_CAMERA) return;
    const r = foe.solve(cam, cam.f);
    const sigma = Math.max(r.sigmaX, r.sigmaY);
    if (!this.#credible(r) || sigma > 1.4) return;
    const dx = r.foeX - cam.foeX;
    const dy = r.foeY - cam.foeY;
    // Small steps: hills move the estimate a little without the camera having moved. For a really
    // different camera see #cameraChanged.
    const k = Math.min(0.25 / (1 + sigma * sigma), 2.5 / Math.max(1, Math.hypot(dx, dy)));
    cam.foeX += k * dx;
    cam.foeY += k * dy;
    this.#announce(r, false);
  }

  /** @param from video time since when another camera films; left out while it is still the same */
  #announce(r, first, from) {
    const { cam, W, H } = this;
    this.emit({
      type: 'calibration', first, from,
      vpX: cam.foeX / W, horizon: cam.foeY / H, f: cam.f / W, camHeight: cam.h, hood: cam.hoodY / H,
      sigma: Math.max(r.sigmaX, r.sigmaY),
    });
  }
}

/** 80×45 miniature of the picture. */
function makeThumb(gray, W, out) {
  for (let y = 0, k = 0; y < 45; y++) {
    for (let x = 0; x < 80; x++, k++) {
      const o = y * 8 * W + x * 8;
      out[k] = (gray[o + W + 1] + gray[o + W + 5] + gray[o + 5 * W + 1] + gray[o + 5 * W + 5]) * 0.25;
    }
  }
  return out;
}

/**
 * Share of the textured blocks of one 80×45 thumbnail that are found again near their place in the
 * other. Unlike `likeness` this survives sharp bends, where near and far things shift differently.
 */
function found(cur, prev, rows) {
  const BW = 10;
  const BH = 8;
  const N = BW * BH;
  let blocks = 0;
  let hits = 0;
  for (let y0 = 1; y0 + BH <= rows; y0 += 6) {
    for (let x0 = 2; x0 + BW <= 78; x0 += 9) {
      let sa = 0;
      let saa = 0;
      for (let y = 0; y < BH; y++) {
        for (let x = 0; x < BW; x++) {
          const v = cur[(y0 + y) * 80 + x0 + x];
          sa += v;
          saa += v * v;
        }
      }
      const va = saa - (sa * sa) / N;
      if (va < N * 30) continue;
      blocks++;
      let hit = false;
      for (let dy = -4; dy <= 4 && !hit; dy++) {
        const yy = y0 + dy;
        if (yy < 0 || yy + BH > 45) continue;
        for (let xx = Math.max(0, x0 - 16); xx <= Math.min(80 - BW, x0 + 16) && !hit; xx++) {
          let sb = 0, sbb = 0, sab = 0;
          for (let y = 0; y < BH; y++) {
            let i = (y0 + y) * 80 + x0;
            let j = (yy + y) * 80 + xx;
            for (let x = 0; x < BW; x++, i++, j++) {
              const b = prev[j];
              sb += b; sbb += b * b; sab += cur[i] * b;
            }
          }
          hit = sab - (sa * sb) / N >= 0.8 * Math.sqrt(va * Math.max(1, sbb - (sb * sb) / N));
        }
      }
      if (hit) hits++;
    }
  }
  return blocks >= 6 ? hits / blocks : 1;
}

/** Best correlation of two 80×45 thumbnails over small shifts (a turning camera shifts the picture). */
function likeness(a, b, rows) {
  let best = -1;
  for (let sy = -2; sy <= 2; sy++) {
    for (let sx = -14; sx <= 14; sx++) {
      let sa = 0, sb = 0, aa = 0, bb = 0, ab = 0, n = 0;
      const y1 = Math.min(rows, rows + sy);
      const x1 = Math.min(80, 80 + sx);
      for (let y = Math.max(0, sy); y < y1; y++) {
        for (let x = Math.max(0, sx); x < x1; x++) {
          const p = a[y * 80 + x];
          const q = b[(y - sy) * 80 + x - sx];
          sa += p; sb += q; aa += p * p; bb += q * q; ab += p * q;
          n++;
        }
      }
      const va = aa / n - (sa / n) ** 2;
      const vb = bb / n - (sb / n) ** 2;
      const c = (ab / n - (sa * sb) / (n * n)) / Math.sqrt(va * vb + 1);
      if (c > best) best = c;
    }
  }
  return best;
}
