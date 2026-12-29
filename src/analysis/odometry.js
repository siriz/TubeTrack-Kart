// Visual odometry: how the camera car moves, measured from the video itself (no lane lines needed).
//
// Each step compares two frames about 0.1 s apart:
//   1. Rotation. ~150 features are tracked (flow.js). Driving forward makes everything flow away
//      from one image point, the focus of expansion (FOE); whatever moves *across* those rays can
//      only come from the camera turning, however far away it is. That gives yaw, pitch and roll.
//   2. Speed. The road surface has a known distance at every pixel (Z = f·h / (y − horizon)), so the
//      previous picture of the road is re-drawn for a range of forward motions and the one that
//      matches the current picture best wins. Things that never move (hood, reflections, logos) are
//      removed first by subtracting a slow average of the video.
// For a car the FOE is fixed in the image: it is the vanishing point of the road, i.e. the
// calibration, which foe.js finds from the same feature flow.
//
// Units: pixels of the flow frame; metres on the road for the assumed camera height.

import { FlowTracker } from './flow.js';

const SIGMA = 0.35; // px, measurement noise of one tracked feature
const MIN_FEATURES = 12;
const MAX_SAMPLES = 5200; // road samples for the surface match
const MAX_SPEED = 46; // m/s
const ACCEL_SIGMA = 3; // m/s², how fast a car's speed may drift between looks
const MEAN_TIME = 3; // s, averaging time of the "never moves" picture
const NOD_TIME = 0.4; // s, how fast the horizon settles back after a bump
const START_TIME = 1; // s of road matching before the first speed is announced
const BIN = 0.5; // m/s, resolution of the belief about the speed
const TRUST = 8; // how much one step's match counts against what was believed before
const LEAK = 1e-5; // chance per step that the belief was all wrong
const CLOSEST = 4.5; // m: scenery is never closer than this on average
const DEG = Math.PI / 180;

export function focalPx(fovDeg, width) {
  return width / 2 / Math.tan((fovDeg * DEG) / 2);
}

/**
 * Where the car is heading in the picture while it turns. The camera sits ahead of the rear axle,
 * so in a bend it moves slightly sideways: the FOE shifts into the bend by L·κ (less at speed,
 * where the tyres slip outward).
 */
export function turnShiftPx(yawPx, forwardM, speed) {
  if (!(forwardM > 0.05)) return 0;
  const lever = Math.max(-0.3, 1.7 - 0.005 * speed * speed);
  return Math.max(-60, Math.min(60, (lever * yawPx) / forwardM));
}

export class Odometry {
  constructor(width = 640, height = 360) {
    this.W = width;
    this.H = height;
    this.flow = new FlowTracker(width, height);
    this.hasPrev = false;
    const n = this.flow.max;
    this.kind = new Uint8Array(n); // 0 = unusable, 1 = scenery, 2 = road point
    this.A = new Float64Array(16);
    this.b = new Float64Array(4);
    this.sol = new Float64Array(4);
    // Half-resolution pictures: current, slow average, and what differs from the average.
    this.hw = width >> 1;
    this.hh = height >> 1;
    const hn = this.hw * this.hh;
    this.half = new Float32Array(hn);
    this.mean = new Float32Array(hn);
    this.meanAge = 0;
    this.detail = new Float32Array(hn);
    this.prevDetail = new Float32Array(hn);
    this.flat = new Float32Array(hn);
    this.flatMean = new Float32Array(hn);
    this.sum = new Float32Array(hn);
    this.sq = new Float32Array(hn);
    this.colS = new Float64Array(this.hw);
    this.colQ = new Float64Array(this.hw);
    this.smpX = new Int16Array(MAX_SAMPLES);
    this.smpY = new Int16Array(MAX_SAMPLES);
    this.smpV = new Float32Array(MAX_SAMPLES);
    this.curve = new Float32Array(160);
    this.rates = new Float32Array(n);
    this.belief = new Float64Array(Math.round(MAX_SPEED / BIN) + 1); // probability of each speed
    this.blurred = new Float64Array(this.belief.length);
    this.small = new Uint8Array(80 * 45);
    this.prevSmall = new Uint8Array(80 * 45);
    /** Result of the last step. Rotations in pixels at the image centre (= radians × f). */
    this.step = {
      ok: false, dt: 0, features: 0, inliers: 0,
      yawPx: 0, pitchPx: 0, roll: 0, yawConf: 0,
      forward: 0, // metres this step (filtered)
      measured: -1, // metres measured this step, −1 = none
      forwardConf: 0, // 0..1 for `measured`
      match: 0, // correlation of the winning road match
      stopped: false,
      quiet: 0, // share of the tracked features that stand still
    };
    this.reset();
  }

  /** @param speed best guess until the first measurement, m/s */
  reset(speed = 14) {
    this.hasPrev = false;
    this.pitchOffset = 0; // px: horizon shift right now against the calibration (bumps, braking)
    this.speed = speed; // m/s, filtered
    this.speedVar = 400;
    this.speedKnown = false;
    this.belief.fill(1 / this.belief.length);
    this.growth = 0.3; // 1/s, smoothed expansion of the scenery
    this.reach = 20; // m, how far away the scenery typically is
    this.reachAge = 0;
    this.lookTime = 0; // s of road matching since the reset
    this.looks = 0;
    this.lastYaw = 0; // px/s
    this.meanAge = 0;
    this.step.ok = false;
    this.step.stopped = false;
  }

  /** True when the video delivered no new picture since the last step (stall, duplicate frame). */
  sameFrame(gray) {
    const { small, prevSmall, W } = this;
    let diff = 0;
    for (let y = 0, k = 0; y < 45; y++) {
      const o = (y * 8 + 3) * W + 3;
      for (let x = 0; x < 80; x++, k++) {
        const v = gray[o + x * 8];
        small[k] = v;
        const d = v - prevSmall[k];
        diff += d < 0 ? -d : d;
      }
    }
    return this.hasPrev && diff / 3600 < 0.12;
  }

  /**
   * @param gray Uint8Array W×H
   * @param dt video seconds since the previous frame given here
   * @param cam { foeX, foeY, f, h, hoodY } calibration in pixels of this frame (foeY = horizon row)
   * @param usable (x, y) => bool: false where the picture is not the outside world
   * @param isRoad (x, y) => bool | null: drivable area, when known
   */
  update(gray, dt, cam, usable, isRoad = null) {
    const st = this.step;
    st.ok = false;
    st.dt = dt;
    st.measured = -1;
    st.forwardConf = 0;
    st.match = 0;
    this.sameFrame(gray); // refreshes the thumbnail
    [this.small, this.prevSmall] = [this.prevSmall, this.small];
    this.#halfFrame(gray, this.hasPrev ? dt : 0);
    const flow = this.flow;
    flow.push(gray);
    if (!this.hasPrev) {
      this.hasPrev = true;
      return st;
    }
    const horizon = cam.foeY + this.pitchOffset; // horizon in the previous frame
    st.features = flow.detect(usable, horizon + 0.03 * this.H);
    this.#guess(cam, horizon, dt);
    flow.track();
    const still = this.#classify(cam, horizon, isRoad);
    this.speedVar += (ACCEL_SIGMA * dt) ** 2;
    if (still) {
      Object.assign(st, { ok: true, stopped: true, yawPx: 0, pitchPx: 0, roll: 0, yawConf: 1, forward: 0, measured: 0, forwardConf: 1, match: 1 });
      this.belief.fill(LEAK);
      this.belief[0] = 1;
      this.speed = 0;
      this.speedVar = 0.1;
      this.speedKnown = true;
      this.pitchOffset *= Math.exp(-dt / NOD_TIME);
      this.lastYaw = 0;
      return st;
    }
    st.stopped = false;
    this.#rotation(cam, horizon, st, dt);
    if (!st.ok) {
      // Nothing to hold on to (fog, black frame): keep turning for a moment, then straighten.
      this.lastYaw *= Math.exp(-dt / 0.4);
      st.yawPx = this.lastYaw * dt;
      st.pitchPx = 0;
      st.roll = 0;
      st.yawConf = 0;
    }
    const newHorizon = horizon + st.pitchPx;
    this.#surface(cam, horizon, newHorizon, st, dt, isRoad, usable);
    if (st.measured >= 0) this.#fuseSpeed(st.measured / dt, 0.35 + 0.05 * this.speed + 2.5 * (1 - st.forwardConf) ** 2);
    st.forward = this.speed * dt;
    // The body nods over bumps and under braking, then settles back to the calibrated horizon.
    this.pitchOffset = Math.max(-0.06 * this.H, Math.min(0.06 * this.H, (this.pitchOffset + st.pitchPx) * Math.exp(-dt / NOD_TIME)));
    this.lastYaw = st.yawPx / dt;
    return st;
  }

  // ───────────────────────────── pictures ─────────────────────────────

  #halfFrame(gray, dt) {
    const { W, hw, hh, half, mean } = this;
    [this.detail, this.prevDetail] = [this.prevDetail, this.detail];
    const detail = this.detail;
    const first = this.meanAge === 0;
    const a = first ? 1 : 1 - Math.exp(-dt / Math.min(MEAN_TIME, 0.5 + this.meanAge));
    this.meanAge += Math.max(dt, 1e-3);
    for (let y = 0; y < hh; y++) {
      let i = 2 * y * W;
      let k = y * hw;
      for (let x = 0; x < hw; x++, i += 2, k++) {
        const v = (gray[i] + gray[i + 1] + gray[i + W] + gray[i + W + 1]) * 0.25;
        half[k] = v;
        mean[k] += a * (v - mean[k]);
      }
    }
    // Texture of the road, without what never moves (hood, reflections, dirt on the windscreen).
    const { flat, flatMean } = this;
    this.#flatten(half, flat);
    const b = first ? 0 : a;
    for (let k = Math.floor(hh * 0.35) * hw; k < hw * hh; k++) {
      flatMean[k] += b * (flat[k] - flatMean[k]);
      detail[k] = flat[k] - flatMean[k];
    }
  }

  /**
   * Takes broad shades (shadow of the car in front, vignetting, dusk) out of the lower picture and
   * brings the rest to even contrast. What is left is texture: cracks, stains, markings. Broad
   * shades stay in place while the road runs by and would make every road look like standing still.
   */
  #flatten(picture, out) {
    const { hw, hh, sum, sq } = this;
    const RX = 9;
    const RY = 5;
    const from = Math.floor(hh * 0.35);
    // Running sums over columns, then a sliding window along each row.
    const colS = this.colS.fill(0);
    const colQ = this.colQ.fill(0);
    const add = (y, sign) => {
      const o = y * hw;
      for (let x = 0; x < hw; x++) {
        const v = picture[o + x];
        colS[x] += sign * v;
        colQ[x] += sign * v * v;
      }
    };
    for (let y = from; y < Math.min(hh, from + RY); y++) add(y, 1);
    for (let y = from; y < hh; y++) {
      if (y + RY < hh) add(y + RY, 1);
      if (y - RY - 1 >= from) add(y - RY - 1, -1);
      const rows = Math.min(hh - 1, y + RY) - Math.max(from, y - RY) + 1;
      let s = 0;
      let q = 0;
      for (let x = 0; x < RX; x++) { s += colS[x]; q += colQ[x]; }
      const o = y * hw;
      for (let x = 0; x < hw; x++) {
        if (x + RX < hw) { s += colS[x + RX]; q += colQ[x + RX]; }
        if (x - RX - 1 >= 0) { s -= colS[x - RX - 1]; q -= colQ[x - RX - 1]; }
        const n = rows * (Math.min(hw - 1, x + RX) - Math.max(0, x - RX) + 1);
        const m = s / n;
        sum[o + x] = m;
        sq[o + x] = q / n - m * m;
      }
    }
    for (let k = from * hw; k < hw * hh; k++) out[k] = (12 * (picture[k] - sum[k])) / Math.sqrt(sq[k] + 6);
  }

  /** Does the picture around this feature look like the long-time average (= it never moves)? */
  #matchesMean(x, y) {
    if (this.meanAge < 1.5) return false;
    const { hw, hh, half, mean } = this;
    const cx = Math.round(x / 2);
    const cy = Math.round(y / 2);
    if (cx < 4 || cy < 4 || cx >= hw - 4 || cy >= hh - 4) return false;
    let sa = 0, sb = 0, saa = 0, sbb = 0, sab = 0;
    for (let v = -3; v <= 3; v++) {
      const o = (cy + v) * hw + cx;
      for (let u = -3; u <= 3; u++) {
        const a = half[o + u];
        const b = mean[o + u];
        sa += a; sb += b; saa += a * a; sbb += b * b; sab += a * b;
      }
    }
    const va = saa - (sa * sa) / 49;
    const vb = sbb - (sb * sb) / 49;
    const c = sab - (sa * sb) / 49;
    return vb > 0.2 * va && c > 0.75 * Math.sqrt(va * vb);
  }

  // ───────────────────────────── features ─────────────────────────────

  /** Starts each feature's search where the last step's motion predicts it. */
  #guess(cam, horizon, dt) {
    const { flow } = this;
    const s = this.speedKnown ? (this.speed * dt) / (cam.f * cam.h) : 0;
    const yaw = this.lastYaw * dt;
    for (let i = 0; i < flow.count; i++) {
      const gy = flow.y[i] - horizon;
      let ex = 0;
      let ey = 0;
      if (gy > 4) {
        const k = Math.min(1.5, (gy * s) / Math.max(0.3, 1 - gy * s));
        ex = (flow.x[i] - cam.foeX) * k;
        ey = gy * k;
      }
      flow.dx[i] = ex - yaw;
      flow.dy[i] = ey;
    }
  }

  /** Labels features; returns true when the whole picture stands still. */
  #classify(cam, horizon, isRoad) {
    const { flow, kind } = this;
    const minGy = 0.045 * this.H;
    let tracked = 0;
    let quiet = 0;
    for (let i = 0; i < flow.count; i++) {
      kind[i] = 0;
      if (!flow.ok[i]) continue;
      tracked++;
      const len = Math.hypot(flow.dx[i], flow.dy[i]);
      if (len < 0.35) quiet++;
      kind[i] = 1;
      const qx = flow.x[i] - cam.foeX;
      const qy = flow.y[i] - horizon;
      if (len < 0.6 && this.#matchesMean(flow.x[i], flow.y[i])) {
        // Static on screen. A solid line pointing at the FOE also looks static when driving
        // straight, but its sideways position is real information: keep those.
        const r2 = qx * qx + qy * qy + 1;
        const along = (qx * qx * flow.gxx[i] + 2 * qx * qy * flow.gxy[i] + qy * qy * flow.gyy[i]) / r2;
        const total = flow.gxx[i] + flow.gyy[i];
        if (along > 0.12 * total) { kind[i] = 0; continue; }
      }
      if (qy < minGy) continue;
      if (Math.abs((qx * cam.h) / qy) > 7) continue; // metres sideways
      if (isRoad && !isRoad(flow.x[i], flow.y[i])) continue;
      kind[i] = 2;
    }
    this.step.quiet = quiet / Math.max(1, tracked);
    return tracked >= 15 && quiet > 0.8 * tracked;
  }

  /** Iteratively reweighted least squares for yaw, pitch, roll (and the road points' speed). */
  #rotation(cam, horizon, st, dt) {
    const { flow, kind, A, b, sol } = this;
    const { x, y, dx, dy, gxx, gxy, gyy } = flow;
    const cx = this.W / 2;
    const cy = this.H / 2;
    const f2 = cam.f * cam.f;
    const n = flow.count;
    let used = 0;
    for (let i = 0; i < n; i++) if (kind[i]) used++;
    if (used < MIN_FEATURES) return;
    const expect = this.speedKnown ? this.speed * dt : 0;
    sol[0] = this.lastYaw * dt;
    sol[1] = 0;
    sol[2] = 0;
    sol[3] = expect / (cam.f * cam.h);
    let inliers = 0;
    for (let pass = 0; pass < 7; pass++) {
      const scale = pass < 2 ? 2 : 1;
      const scaleL = pass < 2 ? 3 : pass < 4 ? 1.8 : 1.2;
      const ex = cam.foeX + turnShiftPx(sol[0], this.speedKnown ? expect : 0, this.speed);
      const ey = horizon;
      A.fill(0);
      b.fill(0);
      inliers = 0;
      for (let i = 0; i < n; i++) {
        if (!kind[i]) continue;
        // Rotational flow at the feature's middle position: d(flow)/d(yaw, pitch, roll).
        const mx = x[i] + dx[i] * 0.5 - cx;
        const my = y[i] + dy[i] * 0.5 - cy;
        const uY = -(1 + (mx * mx) / f2);
        const vY = -(mx * my) / f2;
        const uP = (mx * my) / f2;
        const vP = 1 + (my * my) / f2;
        const ru = dx[i] - (uY * sol[0] + uP * sol[1] + my * sol[2]);
        const rv = dy[i] - (vY * sol[0] + vP * sol[1] - mx * sol[2]);
        const qx = x[i] + ru * 0.5 - ex;
        const qy = y[i] + rv * 0.5 - ey;
        const r = Math.hypot(qx, qy);
        if (r < 6) continue;
        const lx = qx / r; // along the ray
        const ly = qy / r;
        const px = -ly; // across the ray
        const py = lx;
        // Measurement variance in a direction d: σ²·dᵀG⁻¹d, floored by model error.
        const det = gxx[i] * gyy[i] - gxy[i] * gxy[i] + 1e-3;
        const varA = (px * px * gyy[i] - 2 * px * py * gxy[i] + py * py * gxx[i]) / det;
        const res = ru * px + rv * py;
        const s2 = SIGMA * SIGMA + 9 * Math.min(50, varA) + 1e-5 * r * r;
        const z2 = (res * res) / (scale * scale * s2);
        if (z2 < 9) {
          const rob = (1 - z2 / 9) ** 2; // Tukey: cars and mismatches drop out
          const w = rob / s2;
          const j0 = uY * px + vY * py;
          const j1 = uP * px + vP * py;
          const j2 = my * px - mx * py;
          const m = dx[i] * px + dy[i] * py;
          A[0] += w * j0 * j0; A[1] += w * j0 * j1; A[2] += w * j0 * j2;
          A[5] += w * j1 * j1; A[6] += w * j1 * j2;
          A[10] += w * j2 * j2;
          b[0] += w * j0 * m; b[1] += w * j1 * m; b[2] += w * j2 * m;
          inliers += rob;
        }
        if (kind[i] !== 2) continue;
        // Along the ray a road point flows by r₁·gy·S with S = forward / (f·h).
        const varL = (lx * lx * gyy[i] - 2 * lx * ly * gxy[i] + ly * ly * gxx[i]) / det;
        const jS = Math.hypot(x[i] + ru - ex, y[i] + rv - ey) * (y[i] - ey);
        const k0 = uY * lx + vY * ly;
        const k1 = uP * lx + vP * ly;
        const k2 = my * lx - mx * ly;
        const m = dx[i] * lx + dy[i] * ly;
        const resL = m - (k0 * sol[0] + k1 * sol[1] + k2 * sol[2] + jS * sol[3]);
        const sl2 = SIGMA * SIGMA + 9 * Math.min(200, varL) + (0.06 * jS * sol[3]) ** 2;
        const zl2 = (resL * resL) / (scaleL * scaleL * sl2);
        const robL = pass < 2 ? 1 / (1 + zl2) : zl2 < 9 ? (1 - zl2 / 9) ** 2 : 0;
        if (robL > 0) {
          const w = robL / sl2;
          A[0] += w * k0 * k0; A[1] += w * k0 * k1; A[2] += w * k0 * k2; A[3] += w * k0 * jS;
          A[5] += w * k1 * k1; A[6] += w * k1 * k2; A[7] += w * k1 * jS;
          A[10] += w * k2 * k2; A[11] += w * k2 * jS;
          A[15] += w * jS * jS;
          b[0] += w * k0 * m; b[1] += w * k1 * m; b[2] += w * k2 * m; b[3] += w * jS * m;
        }
      }
      // Weak priors: cameras hardly roll, and hardly nod within a tenth of a second.
      A[0] += 1e-4;
      A[5] += 0.02;
      A[10] += 4e4;
      A[15] += 1;
      if (!solve4(A, b, sol)) return;
    }
    this.#expansion(cam, horizon, sol, dt, st);
    st.ok = inliers >= 8;
    st.inliers = inliers;
    st.yawPx = sol[0];
    st.pitchPx = sol[1];
    st.roll = sol[2];
    st.yawConf = Math.min(1, inliers / 40) * Math.min(1, (2 * inliers) / used);
  }

  /** How fast the scenery grows away from the vanishing point, 1/s (= speed / its distance). */
  #expansion(cam, horizon, sol, dt, st) {
    const { flow, kind, rates } = this;
    const { x, y, dx, dy } = flow;
    const cx = this.W / 2;
    const cy = this.H / 2;
    const f2 = cam.f * cam.f;
    let n = 0;
    for (let i = 0; i < flow.count; i++) {
      if (!kind[i]) continue;
      const qx = x[i] + dx[i] * 0.5 - cam.foeX;
      const qy = y[i] + dy[i] * 0.5 - horizon;
      const r2 = qx * qx + qy * qy;
      if (r2 < 900) continue;
      const mx = x[i] + dx[i] * 0.5 - cx;
      const my = y[i] + dy[i] * 0.5 - cy;
      const ru = dx[i] + (1 + (mx * mx) / f2) * sol[0] - ((mx * my) / f2) * sol[1] - my * sol[2];
      const rv = dy[i] + ((mx * my) / f2) * sol[0] - (1 + (my * my) / f2) * sol[1] + mx * sol[2];
      rates[n++] = (ru * qx + rv * qy) / r2 / dt;
    }
    st.expansion = -1;
    if (n < 10) return;
    const r = rates.subarray(0, n).sort();
    st.expansion = Math.max(0, r[Math.floor(0.7 * n)]);
  }

  // ───────────────────────────── speed ─────────────────────────────

  /**
   * Matches the road surface between the two frames for a range of forward motions.
   * Works on half-resolution pictures with the never-moving part removed.
   */
  #surface(cam, horizonPrev, horizonCur, st, dt, isRoad, usable) {
    const { hw, hh, detail, smpX, smpY, smpV, curve } = this;
    const f = cam.f / 2;
    const fh = f * cam.h;
    const yh1 = horizonPrev / 2;
    const yh2 = horizonCur / 2;
    const ex = (cam.foeX + turnShiftPx(st.yawPx, this.speedKnown ? this.speed * dt : 0, this.speed)) / 2;
    const y0 = Math.ceil(yh2 + 0.065 * hh);
    const y1 = Math.min(hh - 3, Math.floor(cam.hoodY / 2) - 2);
    if (y1 - y0 < 12) return;
    // The scenery moves, so what stays in place on the road is no road: shadows of cars driving
    // along, reflections. (Lines along the road go too; they say nothing about speed anyway.)
    const moving = st.quiet < 0.25 && Math.max(st.expansion, this.growth) > 0.12;
    // Road samples of the current frame (thinned so the count stays bounded).
    let n = 0;
    const colStep = 3;
    for (let y = y0; y < y1 && n < MAX_SAMPLES - hw; y++) {
      const reach = Math.min(hw, (6 * (y - yh2)) / cam.h); // ±6 m
      const xa = Math.max(3, Math.ceil(ex - reach) + (y & 1));
      const xb = Math.min(hw - 4, Math.floor(ex + reach));
      for (let x = xa; x < xb; x += colStep) {
        if (isRoad && !isRoad(2 * x, 2 * y)) continue;
        if (!usable(2 * x, 2 * y)) continue;
        if (moving && this.#staysPut(x, y)) continue;
        smpX[n] = x;
        smpY[n] = y;
        smpV[n] = detail[y * hw + x];
        n++;
      }
    }
    if (n < 250) return;
    const cx = hw / 2;
    const cy = hh / 2;
    const geo = { f, fh, yh1, yh2, ex, cx, cy, yaw: st.yawPx / 2, pitch: st.pitchPx / 2, roll: st.roll, n };
    // Coarse sweep: one step moves the nearest road row by about 1.2 pixels.
    const zNear = fh / (y1 - yh2);
    const maxD = MAX_SPEED * dt;
    const stepD = Math.max(maxD / (curve.length - 1), Math.min(0.35, (1.2 * zNear * (zNear + 1)) / fh));
    const m = Math.min(curve.length, Math.floor(maxD / stepD) + 1);
    let mean = 0;
    for (let k = 0; k < m; k++) {
      curve[k] = this.#correlate(k * stepD, geo, 2);
      mean += curve[k];
    }
    mean /= m;
    const v = this.#believe(m, stepD, dt, st);
    if (v < 0) return;
    // The match belonging to that speed: climb to the top of its hill, at most 1.5 m/s away.
    let k = Math.min(m - 1, Math.round((v * dt) / stepD));
    const reach = Math.ceil((1.5 * dt) / stepD);
    for (let i = 0; i < reach; i++) {
      if (k < m - 1 && curve[k + 1] > curve[k]) k++;
      else if (k > 0 && curve[k - 1] > curve[k]) k--;
      else break;
    }
    let bestD = k * stepD;
    const bestC = curve[k];
    if (bestC < 0.12) return;
    // Refine around the winner on all samples.
    let h = stepD / 2;
    let c0 = this.#correlate(bestD, geo, 1);
    while (h > stepD / 16) {
      const cp = this.#correlate(bestD + h, geo, 1);
      const cm = bestD - h >= 0 ? this.#correlate(bestD - h, geo, 1) : -1;
      if (cp > c0 && cp >= cm) { bestD += h; c0 = cp; } else if (cm > c0) { bestD -= h; c0 = cm; } else h /= 2;
    }
    const contrast = bestC - mean;
    st.measured = bestD;
    st.match = c0;
    // Trust: a clear peak that also matches well. A smooth, flat curve (blank asphalt) says little.
    st.forwardConf = Math.max(0, Math.min(1, (contrast - 0.06) / 0.25)) * Math.max(0, Math.min(1, (c0 - 0.15) / 0.35));
  }

  /** Is the texture around this road pixel in the same place on screen as one step ago? */
  #staysPut(x, y) {
    const { hw, detail, prevDetail } = this;
    let sa = 0, sb = 0, saa = 0, sbb = 0, sab = 0;
    for (let v = -2; v <= 2; v++) {
      let o = (y + v) * hw + x - 3;
      for (let u = 0; u < 7; u++, o++) {
        const a = detail[o];
        const b = prevDetail[o];
        sa += a; sb += b; saa += a * a; sbb += b * b; sab += a * b;
      }
    }
    const va = saa - (sa * sa) / 35;
    const vb = sbb - (sb * sb) / 35;
    return va > 250 && sab - (sa * sb) / 35 > 0.6 * Math.sqrt(va * vb);
  }

  /** Correlation between the current road and the previous one moved by d metres. */
  #correlate(d, g, stride) {
    const { hw, hh, prevDetail: P, smpX, smpY, smpV } = this;
    const f2 = g.f * g.f;
    let k = 0, sa = 0, sb = 0, saa = 0, sbb = 0, sab = 0;
    for (let i = 0; i < g.n; i += stride) {
      const gy = smpY[i] - g.yh2;
      const z = g.fh / gy;
      const s = z / (z + d);
      const tx = g.ex + (smpX[i] - g.ex) * s;
      const ty = g.yh1 + gy * s;
      // Undo the rotation of this step (the constant pitch part is already in yh1).
      const mx = tx - g.cx;
      const my = ty - g.cy;
      const x = tx + g.yaw * (1 + (mx * mx) / f2) - (g.pitch * mx * my) / f2 - g.roll * my;
      const y = ty + (g.yaw * mx * my) / f2 - (g.pitch * my * my) / f2 + g.roll * mx;
      if (!(x >= 1 && y >= 1 && x < hw - 2 && y < hh - 2)) continue;
      const xi = x | 0;
      const yi = y | 0;
      const fx = x - xi;
      const fy = y - yi;
      const o = yi * hw + xi;
      const b = (P[o] * (1 - fx) + P[o + 1] * fx) * (1 - fy) + (P[o + hw] * (1 - fx) + P[o + hw + 1] * fx) * fy;
      // Bright markings and shadows dominate a plain correlation: soft-limit the values.
      const a = smpV[i];
      const ca = a > 24 ? 24 : a < -24 ? -24 : a;
      const cb = b > 24 ? 24 : b < -24 ? -24 : b;
      k++;
      sa += ca; sb += cb; saa += ca * ca; sbb += cb * cb; sab += ca * cb;
    }
    if (k < 100) return -1;
    const va = saa / k - (sa / k) ** 2;
    const vb = sbb / k - (sb / k) ** 2;
    return (sab / k - (sa * sb) / (k * k)) / Math.sqrt(va * vb + 0.5);
  }

  /**
   * Which speed? A single look is easily fooled (reflections and dirt on the windscreen match best at
   * speed zero, blank asphalt matches everywhere), so the evidence is collected over time: a car's
   * speed changes slowly, and it cannot stand still while the scenery grows.
   * Returns the most likely speed, or −1 while there is no clear one yet.
   */
  #believe(m, stepD, dt, st) {
    const { belief, blurred, curve } = this;
    const n = belief.length;
    // Where the speed can have gone since the last look.
    const spread = Math.min(1, (((2 * ACCEL_SIGMA * dt) / BIN) ** 2) / 2);
    const passes = 1 + Math.floor((((2 * ACCEL_SIGMA * dt) / BIN) ** 2) / 1.2);
    for (let p = 0; p < passes; p++) {
      const side = Math.min(0.33, spread / passes);
      for (let j = 0; j < n; j++) blurred[j] = (1 - 2 * side) * belief[j] + side * (belief[Math.max(0, j - 1)] + belief[Math.min(n - 1, j + 1)]);
      belief.set(blurred);
    }
    // Scenery growing at this rate is never closer than a few metres.
    const floor = st.quiet > 0.25 || st.expansion < 0 ? 0 : CLOSEST * st.expansion;
    // A change of speed also shows in the scenery: a weak vote for speeds that fit its growth.
    this.growth += (Math.max(0.01, st.expansion) - this.growth) * Math.min(1, dt / 0.4);
    const expect = this.reachAge > 3 && st.expansion >= 0 ? this.reach * this.growth : 0;
    // Until the never-moving part of the picture is known, it hides the road.
    const trust = TRUST * Math.min(1, this.meanAge / 0.8);
    let sum = 0;
    for (let j = 0; j < n; j++) {
      const v = j * BIN;
      const k = (v * dt) / stepD;
      const i = Math.min(m - 2, k | 0);
      const c = v < floor ? -0.1 : curve[i] + Math.min(1, k - i) * (curve[i + 1] - curve[i]);
      const off = expect ? Math.log(Math.max(0.3, v) / Math.max(0.3, expect)) / 0.7 : 0;
      belief[j] = (belief[j] + LEAK) * Math.exp(trust * Math.max(-0.1, c) - Math.min(2, 0.5 * off * off));
      sum += belief[j];
    }
    let best = 0;
    for (let j = 0; j < n; j++) {
      belief[j] /= sum;
      if (belief[j] > belief[best]) best = j;
    }
    this.lookTime += dt;
    this.looks++;
    if (this.speedKnown && this.speed > 2 && st.expansion > 0) {
      // Typical distance of the scenery = speed / growth.
      const r = Math.max(2, Math.min(150, this.speed / this.growth));
      this.reach = this.reachAge ? this.reach * Math.exp(Math.log(r / this.reach) * Math.min(0.5, dt / Math.min(6, 0.5 + this.reachAge))) : r;
      this.reachAge += dt;
    }
    if (!this.speedKnown) {
      if (this.lookTime < START_TIME || this.looks < 6) return -1;
      let mass = 0;
      for (let j = Math.max(0, best - 3); j <= Math.min(n - 1, best + 3); j++) mass += belief[j];
      if (mass < 0.7 && this.lookTime < 4) return -1;
      // Nearly standing although the scenery moves? Look a little longer.
      if (best * BIN < 2 && st.quiet < 0.15 && this.lookTime < 3) return -1;
    }
    return best * BIN;
  }

  #fuseSpeed(v, sigma) {
    // First speed, or the belief moved to another hill: start there.
    if (!this.speedKnown || Math.abs(v - this.speed) > 3 * Math.sqrt(this.speedVar + sigma * sigma) + 1) {
      this.speed = v;
      this.speedVar = 1;
      this.speedKnown = true;
      return;
    }
    const k = this.speedVar / (this.speedVar + sigma * sigma);
    this.speed = Math.max(0, this.speed + k * (v - this.speed));
    this.speedVar *= 1 - k;
  }
}

/** Symmetric 4×4 solve (upper triangle filled) by Gaussian elimination; false if singular. */
const M = new Float64Array(20);
function solve4(A, b, x) {
  for (let r = 0; r < 4; r++) {
    for (let c = 0; c < 4; c++) M[r * 5 + c] = c >= r ? A[r * 4 + c] : A[c * 4 + r];
    M[r * 5 + 4] = b[r];
  }
  for (let c = 0; c < 4; c++) {
    let p = c;
    for (let r = c + 1; r < 4; r++) if (Math.abs(M[r * 5 + c]) > Math.abs(M[p * 5 + c])) p = r;
    if (Math.abs(M[p * 5 + c]) < 1e-9) return false;
    if (p !== c) for (let k = 0; k < 5; k++) { const t = M[c * 5 + k]; M[c * 5 + k] = M[p * 5 + k]; M[p * 5 + k] = t; }
    for (let r = c + 1; r < 4; r++) {
      const m = M[r * 5 + c] / M[c * 5 + c];
      for (let k = c; k < 5; k++) M[r * 5 + k] -= m * M[c * 5 + k];
    }
  }
  for (let r = 3; r >= 0; r--) {
    let s = M[r * 5 + 4];
    for (let c = r + 1; c < 4; c++) s -= M[r * 5 + c] * x[c];
    x[r] = s / M[r * 5 + r];
  }
  return true;
}
