// Shape of the visible road from the model's masks, on the calibrated ground plane:
//   - lane lines as one family of parallel curves (shared bend and heading, one offset per line),
//   - the lane the car is in, and how far the drivable road reaches to both sides near the car.
// The bend starts from what odometry measures right now, so lines are followed into curves instead
// of being guessed from scratch, and a single visible line is enough.
//
// Curve model, X to the right and Z ahead of the camera (metres):
//   X_line(Z) = offset + heading·Z + κ0·Z²/2 + κ1·Z³/6

const MAX_POINTS = 700;
const MAX_LINES = 5;
const REACHES = [13, 20, 30, 42, 55]; // the fit is extended outward step by step

export class RoadShape {
  /** @param width,height size of the masks */
  constructor(width = 320, height = 180) {
    this.W = width;
    this.H = height;
    this.px = new Float32Array(MAX_POINTS); // X
    this.pz = new Float32Array(MAX_POINTS); // Z
    this.ps = new Float32Array(MAX_POINTS); // σ of X
    this.pl = new Int8Array(MAX_POINTS); // line index
    this.offset = new Float32Array(MAX_LINES);
    this.support = new Float32Array(MAX_LINES);
    this.hist = new Float32Array(96);
    const n = 3 + MAX_LINES;
    this.M = new Float64Array(n * (n + 1));
    this.sol = new Float64Array(n);
    this.out = {
      conf: 0, // 0..1: lane lines explain the picture well
      heading: 0, // rad, direction of the lane against the car
      k0: 0, // 1/m, bend at the car
      k1: 0, // 1/m², change of the bend
      reach: 0, // m, how far lines were really seen
      lines: 0,
      left: NaN, // m, nearest line on each side at the car (NaN = not seen)
      right: NaN,
      roadLeft: NaN, // m, drivable area near the car
      roadRight: NaN,
      roadConf: 0,
    };
  }

  /**
   * @param lane,drive Uint8Array masks (W×H, > 128 = yes); drive may be null
   * @param cam { foeX, foeY, f, h, hoodY } in mask pixels, foeY including the momentary nod
   * @param kappa bend measured by odometry (1/m)
   * @param speed m/s: how quickly a bend can change is limited by what passengers can bear
   */
  update(lane, drive, cam, kappa = 0, speed = 10) {
    const out = this.out;
    out.conf = 0;
    out.lines = 0;
    out.reach = 0;
    out.left = NaN;
    out.right = NaN;
    out.heading = 0;
    out.k0 = kappa;
    out.k1 = 0;
    const n = this.#points(lane, cam);
    const v = Math.max(4, speed);
    if (n >= 8) this.#fit(n, kappa, 3e-4 + 0.06 * Math.abs(kappa), Math.max(2e-5, Math.min(2e-3, 0.6 / (v * v * v))));
    this.#road(drive, lane, cam);
    return out;
  }

  /** Centre of every lane-marking run, row by row, on the ground plane. */
  #points(lane, cam) {
    const { W, H, px, pz, ps } = this;
    let n = 0;
    const yBottom = Math.min(H - 1, Math.floor(cam.hoodY));
    const yTop = Math.max(0, Math.ceil(cam.foeY + Math.max(2.5, 0.022 * H)));
    const fh = cam.f * cam.h;
    for (let y = yBottom; y >= yTop && n < MAX_POINTS - 8; y--) {
      const gy = y + 0.5 - cam.foeY;
      const z = fh / gy;
      const mPerPx = cam.h / gy;
      const maxRun = Math.max(3, 0.75 / mPerPx + 2); // wider = stop line, crosswalk, lettering
      const row = y * W;
      let start = -1;
      for (let x = 0; x <= W; x++) {
        const on = x < W && lane[row + x] > 128;
        if (on && start < 0) start = x;
        if (!on && start >= 0) {
          const len = x - start;
          if (len <= maxRun && start > 0 && x < W && n < MAX_POINTS) {
            px[n] = ((start + x) / 2 - cam.foeX) * mPerPx;
            pz[n] = z;
            ps[n] = 0.12 + 0.8 * mPerPx + 0.004 * z;
            if (Math.abs(px[n]) < 9 + 0.3 * z) n++;
          }
          start = -1;
        }
      }
    }
    return n;
  }

  #fit(n, kappa, sigma0, sigma1) {
    const { px, pz, ps, pl, offset, support, hist, out } = this;
    // Line offsets from the near rows, after taking out the bend we already know.
    hist.fill(0);
    const nearZ = pz[0] + 13;
    let usedNear = 0;
    for (let i = 0; i < n; i++) {
      if (pz[i] > nearZ) continue;
      const o = px[i] - (kappa * pz[i] * pz[i]) / 2;
      const b = Math.round(o / 0.2) + 48;
      if (b < 1 || b > 94) continue;
      hist[b] += 1;
      hist[b - 1] += 0.5;
      hist[b + 1] += 0.5;
      usedNear++;
    }
    if (usedNear < 5) return;
    let lines = 0;
    while (lines < MAX_LINES) {
      let best = 0;
      let at = -1;
      for (let b = 0; b < 96; b++) if (hist[b] > best) { best = hist[b]; at = b; }
      if (at < 0 || best < 4) break;
      offset[lines++] = (at - 48) * 0.2;
      for (let b = Math.max(0, at - 9); b <= Math.min(95, at + 9); b++) hist[b] = 0; // lines ≥ 2 m apart
    }
    if (!lines) return;
    let h = 0;
    let k0 = kappa;
    let k1 = 0;
    let reach = 0;
    let inl = 0;
    let rms = 0;
    for (let step = 0; step < REACHES.length; step++) {
      const zMax = REACHES[step];
      for (let it = 0; it < 3; it++) {
        // Assign points to the nearest line of the current curve family, then refit.
        let count = 0;
        for (let i = 0; i < n; i++) {
          pl[i] = -1;
          const z = pz[i];
          if (z > zMax) continue;
          const c = h * z + (k0 * z * z) / 2 + (k1 * z * z * z) / 6;
          let bd = (it === 0 ? 0.65 : 0.45) + 0.012 * z;
          for (let l = 0; l < lines; l++) {
            const d = Math.abs(px[i] - c - offset[l]);
            if (d < bd) { bd = d; pl[i] = l; }
          }
          if (pl[i] >= 0) count++;
        }
        if (count < 6) return;
        const s = this.#solve(n, lines, kappa, sigma0, sigma1);
        if (!s) return;
        h = s[0]; k0 = s[1]; k1 = s[2];
        for (let l = 0; l < lines; l++) offset[l] = s[3 + l];
      }
    }
    // Quality: how much is seen, how far, how well it fits.
    support.fill(0);
    let sw = 0;
    for (let i = 0; i < n; i++) {
      if (pl[i] < 0) continue;
      const z = pz[i];
      const r = px[i] - (offset[pl[i]] + h * z + (k0 * z * z) / 2 + (k1 * z * z * z) / 6);
      const w = 1 / ps[i];
      rms += w * r * r;
      sw += w;
      inl++;
      support[pl[i]]++;
      if (z > reach) reach = z;
    }
    rms = Math.sqrt(rms / Math.max(1e-6, sw));
    out.heading = h;
    out.k0 = k0;
    out.k1 = k1;
    out.reach = reach;
    out.lines = lines;
    out.conf = Math.min(1, inl / 45) * Math.min(1, inl / (0.45 * n + 1)) * Math.exp(-rms / 0.35);
    for (let l = 0; l < lines; l++) {
      if (support[l] < 6) continue;
      const o = offset[l];
      if (o <= 0 && !(out.left > o)) out.left = o;
      if (o > 0 && !(out.right < o)) out.right = o;
    }
  }

  /** Robust least squares for heading, bend, bend change and one offset per line. */
  #solve(n, lines, kappa, sigma0, sigma1) {
    const { px, pz, ps, pl, offset, M, sol } = this;
    const N = 3 + lines;
    const C = N + 1;
    M.fill(0);
    // Priors (1/σ²): a car roughly follows its lane; the bend is close to the measured one.
    M[0] += 1 / 0.05 ** 2;
    const pk = 1 / sigma0 ** 2;
    M[1 * C + 1] += pk;
    M[1 * C + N] += pk * kappa;
    M[2 * C + 2] += 1 / sigma1 ** 2;
    for (let i = 0; i < n; i++) {
      const l = pl[i];
      if (l < 0) continue;
      const z = pz[i];
      const a0 = z;
      const a1 = (z * z) / 2;
      const a2 = (z * z * z) / 6;
      const w = 0.12 / (ps[i] * ps[i]); // neighbouring rows are not independent
      const c = 3 + l;
      M[0] += w * a0 * a0; M[1] += w * a0 * a1; M[2] += w * a0 * a2; M[c] += w * a0; M[N] += w * a0 * px[i];
      M[C + 1] += w * a1 * a1; M[C + 2] += w * a1 * a2; M[C + c] += w * a1; M[C + N] += w * a1 * px[i];
      M[2 * C + 2] += w * a2 * a2; M[2 * C + c] += w * a2; M[2 * C + N] += w * a2 * px[i];
      M[c * C + c] += w; M[c * C + N] += w * px[i];
    }
    for (let l = 0; l < lines; l++) { M[(3 + l) * C + 3 + l] += 1; M[(3 + l) * C + N] += offset[l]; }
    for (let r = 1; r < N; r++) for (let c = 0; c < r; c++) M[r * C + c] = M[c * C + r];
    // Gaussian elimination.
    for (let c = 0; c < N; c++) {
      let p = c;
      for (let r = c + 1; r < N; r++) if (Math.abs(M[r * C + c]) > Math.abs(M[p * C + c])) p = r;
      if (Math.abs(M[p * C + c]) < 1e-12) return null;
      if (p !== c) for (let k = c; k < C; k++) { const t = M[c * C + k]; M[c * C + k] = M[p * C + k]; M[p * C + k] = t; }
      for (let r = c + 1; r < N; r++) {
        const m = M[r * C + c] / M[c * C + c];
        if (m) for (let k = c; k < C; k++) M[r * C + k] -= m * M[c * C + k];
      }
    }
    for (let r = N - 1; r >= 0; r--) {
      let s = M[r * C + N];
      for (let c = r + 1; c < N; c++) s -= M[r * C + c] * sol[c];
      sol[r] = s / M[r * C + r];
    }
    return sol;
  }

  /** How far the drivable area reaches to both sides, a few metres ahead of the car. */
  #road(drive, lane, cam) {
    const { W, out } = this;
    out.roadLeft = NaN;
    out.roadRight = NaN;
    out.roadConf = 0;
    if (!drive) return;
    const fh = cam.f * cam.h;
    const zNear = Math.max(5, fh / Math.max(4, cam.hoodY - cam.foeY) + 0.5);
    let nl = 0, nr = 0, rows = 0;
    const L = this.rl ??= new Float32Array(24);
    const R = this.rr ??= new Float32Array(24);
    for (let k = 0; k < 24; k++) {
      const z = zNear + k * 0.45;
      const y = Math.floor(cam.foeY + fh / z);
      if (y < 0 || y >= this.H) continue;
      const gy = y + 0.5 - cam.foeY;
      const m = cam.h / gy;
      const bend = out.heading * z + (out.k0 * z * z) / 2;
      const xc = Math.round(cam.foeX + bend / m);
      const row = y * W;
      const on = (x) => drive[row + x] > 128 || lane[row + x] > 128;
      if (xc < 2 || xc >= W - 2 || !on(xc)) continue;
      rows++;
      let gap = 0;
      let x = xc;
      while (x > 0 && gap < 3) { x--; gap = on(x) ? 0 : gap + 1; }
      if (x > 0) L[nl++] = (x + gap - cam.foeX) * m - bend; // reached a real edge, not the frame border
      gap = 0;
      x = xc;
      while (x < W - 1 && gap < 3) { x++; gap = on(x) ? 0 : gap + 1; }
      if (x < W - 1) R[nr++] = (x - gap - cam.foeX) * m - bend;
    }
    if (rows < 5) return;
    out.roadConf = Math.min(1, rows / 16);
    out.roadLeft = nl > rows / 3 ? medianOf(L, nl) : -99; // −99 / 99: wider than the picture
    out.roadRight = nr > rows / 3 ? medianOf(R, nr) : 99;
  }
}

function medianOf(a, n) {
  const s = a.subarray(0, n).slice().sort();
  return s[n >> 1];
}
