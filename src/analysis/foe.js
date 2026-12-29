// Automatic camera calibration from motion: finds where the car is heading in the picture (the focus
// of expansion = vanishing point of the road ahead) and roughly how wide the lens is.
//
// It keeps the feature flows of recent steps and asks, for a candidate point: "if the car drove
// toward exactly here, how well can one small camera rotation per step explain every flow?" The
// true point explains them best. Rotation is solved for each step, and in bends the camera, sitting
// ahead of the rear axle, moves a little sideways (`shift`), so bends do no harm. Lane lines are
// not needed. The road's own flow (which grows with the square of the distance below the
// horizon) pins the horizon height.

const MAX_STEPS = 72;
const MAX_FEATURES = 110;
const SIGMA2 = 0.35 * 0.35;

export class FoeCalibrator {
  constructor(width = 640, height = 360) {
    this.W = width;
    this.H = height;
    const n = MAX_STEPS * MAX_FEATURES;
    this.x = new Float32Array(n);
    this.y = new Float32Array(n);
    this.dx = new Float32Array(n);
    this.dy = new Float32Array(n);
    this.ga = new Float32Array(n); // inverse structure tensor (measurement covariance shape)
    this.gb = new Float32Array(n);
    this.gc = new Float32Array(n);
    this.road = new Uint8Array(n);
    this.counts = new Int32Array(MAX_STEPS);
    this.sol = new Float64Array(MAX_STEPS * 4); // warm starts
    this.steps = 0; // stored
    this.next = 0;
    this.added = 0;
    this.A = new Float64Array(10);
    this.b = new Float64Array(4);
    this.t = new Float64Array(MAX_STEPS); // video time of each step
    this.shift = new Float32Array(MAX_STEPS); // px the direction of travel was beside the camera axis
    this.result = { ok: false, foeX: 0, foeY: 0, f: 0, cost: 0, sigmaX: 99, sigmaY: 99, steps: 0 };
  }

  reset() {
    this.steps = 0;
    this.next = 0;
    this.added = 0;
    this.result.ok = false;
  }

  /** Stores the flows of one odometry step. Steps without real motion teach nothing. */
  add(flow, isRoad, t = 0, shift = 0) {
    let moving = 0;
    let total = 0;
    for (let i = 0; i < flow.count; i++) {
      if (!flow.ok[i]) continue;
      total++;
      if (Math.abs(flow.dx[i]) + Math.abs(flow.dy[i]) > 1.2) moving++;
    }
    if (total < 25 || moving < 0.35 * total) return false;
    const base = this.next * MAX_FEATURES;
    let n = 0;
    const stride = Math.max(1, total / MAX_FEATURES);
    let pick = 0;
    let seen = 0;
    for (let i = 0; i < flow.count && n < MAX_FEATURES; i++) {
      if (!flow.ok[i]) continue;
      if (seen++ < pick) continue;
      pick += stride;
      const k = base + n;
      const det = flow.gxx[i] * flow.gyy[i] - flow.gxy[i] * flow.gxy[i] + 1e-3;
      this.x[k] = flow.x[i];
      this.y[k] = flow.y[i];
      this.dx[k] = flow.dx[i];
      this.dy[k] = flow.dy[i];
      this.ga[k] = flow.gyy[i] / det;
      this.gb[k] = -flow.gxy[i] / det;
      this.gc[k] = flow.gxx[i] / det;
      this.road[k] = isRoad?.(flow.x[i], flow.y[i]) ? 1 : 0;
      n++;
    }
    this.counts[this.next] = n;
    this.t[this.next] = t;
    this.shift[this.next] = shift;
    this.sol.fill(0, this.next * 4, this.next * 4 + 4);
    this.next = (this.next + 1) % MAX_STEPS;
    this.steps = Math.min(MAX_STEPS, this.steps + 1);
    this.added++;
    return true;
  }

  /** Slot of the k-th newest step. */
  #slot(k) { return (this.next - 1 - k + 2 * MAX_STEPS) % MAX_STEPS; }

  /**
   * Mean robust cost per feature when every step is explained with this FOE and focal length.
   * @param last only so many of the newest steps
   */
  cost(ex, ey, f, stride = 1, warm = false, last = this.steps) {
    let sum = 0;
    let n = 0;
    for (let k = 0; k < Math.min(last, this.steps); k += stride) {
      const s = this.#slot(k);
      sum += this.#stepCost(s, ex, ey, f, warm);
      n += this.counts[s];
    }
    return n ? sum / n : Infinity;
  }

  /** Video time of the k-th newest step. */
  timeOf(k) { return this.t[this.#slot(k)]; }

  /** How much the last n steps were bends: mean size of the sideways shift, px. */
  bend(n) {
    let sum = 0;
    n = Math.min(n, this.steps);
    for (let k = 0; k < n; k++) sum += Math.abs(this.shift[this.#slot(k)]);
    return n ? sum / n : 0;
  }

  /** How badly the k-th newest step alone fits, summed over its features. */
  misfit(k, ex, ey, f) { return this.#stepCost(this.#slot(k), ex, ey, f, false); }

  /** A camera looking ahead has its vanishing point well inside the picture. */
  #plausible(ex, ey) {
    return ex > 0.2 * this.W && ex < 0.8 * this.W && ey > 0.25 * this.H && ey < 0.82 * this.H;
  }

  #stepCost(s, ex, ey, f, warm) {
    ex += this.shift[s];
    const { x, y, dx, dy, ga, gb, gc, road, A, b } = this;
    const base = s * MAX_FEATURES;
    const n = this.counts[s];
    const cx = this.W / 2;
    const cy = this.H / 2;
    const f2 = f * f;
    const so = this.sol;
    const o = s * 4;
    let yaw = warm ? so[o] : 0;
    let pit = warm ? so[o + 1] : 0;
    let rol = warm ? so[o + 2] : 0;
    let S = warm ? so[o + 3] : 0;
    let cost = 0;
    const passes = warm ? 2 : 4;
    for (let pass = 0; pass <= passes; pass++) {
      const last = pass === passes;
      const c2 = pass === 0 && !warm ? 64 : pass === 1 && !warm ? 25 : 9; // Geman–McClure scale² (in σ²)
      A.fill(0);
      b.fill(0);
      cost = 0;
      for (let i = base; i < base + n; i++) {
        const mx = x[i] + dx[i] * 0.5 - cx;
        const my = y[i] + dy[i] * 0.5 - cy;
        const uY = -(1 + (mx * mx) / f2);
        const vY = -(mx * my) / f2;
        const uP = (mx * my) / f2;
        const vP = 1 + (my * my) / f2;
        const ru = dx[i] - (uY * yaw + uP * pit + my * rol);
        const rv = dy[i] - (vY * yaw + vP * pit - mx * rol);
        const qx = x[i] + ru * 0.5 - ex;
        const qy = y[i] + rv * 0.5 - ey;
        const r = Math.sqrt(qx * qx + qy * qy) + 1e-3;
        const lx = qx / r;
        const ly = qy / r;
        const px = -ly;
        const py = lx;
        const res = ru * px + rv * py;
        const varA = px * px * ga[i] + 2 * px * py * gb[i] + py * py * gc[i];
        const s2 = SIGMA2 + 9 * Math.min(50, varA) + 1e-5 * r * r;
        const z2 = (res * res) / s2;
        // Backwards flow (toward the FOE) is impossible for a car driving forward: penalize it.
        const along = ru * lx + rv * ly;
        const back = along < -0.8 ? Math.min(9, (along * along) / (4 * s2)) : 0;
        cost += (c2 * (z2 + back)) / (c2 + z2 + back);
        const w = (c2 / (c2 + z2)) ** 2 / s2;
        const j0 = uY * px + vY * py;
        const j1 = uP * px + vP * py;
        const j2 = my * px - mx * py;
        const m = dx[i] * px + dy[i] * py;
        A[0] += w * j0 * j0; A[1] += w * j0 * j1; A[2] += w * j0 * j2;
        A[4] += w * j1 * j1; A[5] += w * j1 * j2;
        A[7] += w * j2 * j2;
        b[0] += w * j0 * m; b[1] += w * j1 * m; b[2] += w * j2 * m;
        if (!road[i]) continue;
        const gy = y[i] - ey;
        if (gy < 0.02 * this.H) continue;
        const r1 = Math.hypot(x[i] + ru - ex, y[i] + rv - ey);
        const jS = r1 * gy;
        const varL = lx * lx * ga[i] + 2 * lx * ly * gb[i] + ly * ly * gc[i];
        const resL = along - jS * S;
        const sl2 = SIGMA2 * 4 + 9 * Math.min(200, varL) + (0.08 * jS * S) ** 2;
        const zl2 = (resL * resL) / sl2;
        cost += (c2 * zl2) / (c2 + zl2) - 0; // road points carry a second equation
        const wl = (c2 / (c2 + zl2)) ** 2 / sl2;
        const k0 = uY * lx + vY * ly;
        const k1 = uP * lx + vP * ly;
        const k2 = my * lx - mx * ly;
        const ml = dx[i] * lx + dy[i] * ly;
        A[0] += wl * k0 * k0; A[1] += wl * k0 * k1; A[2] += wl * k0 * k2; A[3] += wl * k0 * jS;
        A[4] += wl * k1 * k1; A[5] += wl * k1 * k2; A[6] += wl * k1 * jS;
        A[7] += wl * k2 * k2; A[8] += wl * k2 * jS;
        A[9] += wl * jS * jS;
        b[0] += wl * k0 * ml; b[1] += wl * k1 * ml; b[2] += wl * k2 * ml; b[3] += wl * jS * ml;
      }
      if (last) break;
      A[0] += 1e-4;
      A[4] += 0.02;
      A[7] += 4e4;
      A[9] += 1;
      const q = solveSym4(A, b);
      if (!q) break;
      yaw = q[0]; pit = q[1]; rol = q[2]; S = Math.max(0, q[3]);
    }
    so[o] = yaw; so[o + 1] = pit; so[o + 2] = rol; so[o + 3] = S;
    return cost;
  }

  /**
   * Searches for the FOE: coarse grid over the plausible part of the picture (or around the current
   * calibration), then a local quadratic refinement.
   * @param start {foeX, foeY, f} current calibration, or null for a full search
   * @param last only so many of the newest steps
   */
  solve(start, f, full = false, last = this.steps) {
    const res = this.result;
    const steps = Math.min(last, this.steps);
    res.ok = false;
    res.steps = steps;
    if (steps < 8) return res;
    const { W, H } = this;
    let bx = start ? start.foeX : W / 2;
    let by = start ? start.foeY : H / 2;
    let best = Infinity;
    if (full || !start) {
      const stride = Math.max(1, Math.floor(steps / 14));
      for (let ey = 0.3 * H; ey <= 0.78 * H; ey += 0.04 * H) {
        for (let ex = 0.3 * W; ex <= 0.7 * W; ex += 0.04 * W) {
          const c = this.cost(ex, ey, f, stride, false, steps);
          if (c < best) { best = c; bx = ex; by = ey; }
        }
      }
    }
    // Pattern search with shrinking steps on all stored steps.
    best = this.cost(bx, by, f, 1, false, steps);
    let hx = full || !start ? 0.02 * W : 0.01 * W;
    let hy = full || !start ? 0.02 * H : 0.01 * H;
    while (hx > 0.6) {
      let moved = false;
      for (const [ax, ay] of [[hx, 0], [-hx, 0], [0, hy], [0, -hy]]) {
        if (!this.#plausible(bx + ax, by + ay)) continue;
        const c = this.cost(bx + ax, by + ay, f, 1, true, steps);
        if (c < best - 1e-6) { best = c; bx += ax; by += ay; moved = true; break; }
      }
      if (!moved) { hx /= 2; hy /= 2; }
    }
    // Curvature of the cost → how certain the result is.
    const d = 4;
    const cxp = this.cost(bx + d, by, f, 1, true, steps);
    const cxm = this.cost(bx - d, by, f, 1, true, steps);
    const cyp = this.cost(bx, by + d, f, 1, true, steps);
    const cym = this.cost(bx, by - d, f, 1, true, steps);
    const kx = (cxp + cxm - 2 * best) / (d * d);
    const ky = (cyp + cym - 2 * best) / (d * d);
    let total = 0;
    for (let k = 0; k < steps; k++) total += this.counts[this.#slot(k)];
    res.foeX = bx + (kx > 1e-9 ? Math.max(-d, Math.min(d, (cxm - cxp) / (2 * d * kx))) : 0);
    res.foeY = by + (ky > 1e-9 ? Math.max(-d, Math.min(d, (cym - cyp) / (2 * d * ky))) : 0);
    res.sigmaX = kx > 0 ? Math.sqrt(2 / (kx * total)) : 99;
    res.sigmaY = ky > 0 ? Math.sqrt(2 / (ky * total)) : 99;
    res.f = f;
    res.cost = best;
    res.ok = true;
    return res;
  }
}

const M = new Float64Array(20);
const X = new Float64Array(4);
const IDX = [0, 1, 2, 3, 1, 4, 5, 6, 2, 5, 7, 8, 3, 6, 8, 9];
/** Solves the symmetric 4×4 system stored as its upper triangle (10 values). */
function solveSym4(A, b) {
  for (let r = 0; r < 4; r++) {
    for (let c = 0; c < 4; c++) M[r * 5 + c] = A[IDX[r * 4 + c]];
    M[r * 5 + 4] = b[r];
  }
  for (let c = 0; c < 4; c++) {
    let p = c;
    for (let r = c + 1; r < 4; r++) if (Math.abs(M[r * 5 + c]) > Math.abs(M[p * 5 + c])) p = r;
    if (Math.abs(M[p * 5 + c]) < 1e-9) return null;
    if (p !== c) for (let k = 0; k < 5; k++) { const t = M[c * 5 + k]; M[c * 5 + k] = M[p * 5 + k]; M[p * 5 + k] = t; }
    for (let r = c + 1; r < 4; r++) {
      const m = M[r * 5 + c] / M[c * 5 + c];
      for (let k = c; k < 5; k++) M[r * 5 + k] -= m * M[c * 5 + k];
    }
  }
  for (let r = 3; r >= 0; r--) {
    let s = M[r * 5 + 4];
    for (let c = r + 1; c < 4; c++) s -= M[r * 5 + c] * X[c];
    X[r] = s / M[r * 5 + r];
  }
  return X;
}
