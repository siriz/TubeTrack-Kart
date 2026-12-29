// The race track: a strip that follows the road the camera car is about to drive.
//   centre = the car's own path, nudged to the middle of the painted lane where one is seen,
//   width  = the road surface the model sees to the left and right (not into oncoming traffic).
// Places on the track are (s, u): metres along it and metres to the right of its centre.

const STEP = 1.5; // m between nodes
const MAX_NODES = 260;
const BEHIND = 14; // m kept behind the camera
const LANE_HALF = 1.75;
const MAX_SIDE = 5.6; // m, how far the track may reach to one side
const MIN_SIDE = 1.7;
const LOOK_OFFSET = 5; // m: where in front of the car the road width was measured

export class Course {
  constructor() {
    const n = MAX_NODES;
    this.count = 0;
    this.s0 = 0;
    this.x = new Float64Array(n);
    this.z = new Float64Array(n);
    this.th = new Float64Array(n);
    this.k = new Float32Array(n); // bend, 1/m, + = to the right
    this.left = new Float32Array(n); // m from the centre to the left edge
    this.right = new Float32Array(n);
    this.sure = new Float32Array(n); // 1 = really driven, falls to 0 where it is only a guess
    this.shift = new Float32Array(n); // m from the car's path to the centre
    this.tmp = new Float32Array(n);
    this.knownEnd = 0; // s up to which the road is known
    this.vals = new Float32Array(64);
    this.wts = new Float32Array(64);
  }

  get step() { return STEP; }
  get end() { return this.s0 + (this.count - 1) * STEP; }

  /**
   * Rebuilds the strip around the current position.
   * @param tl Timeline, @param sCam distance of the camera now, @param ahead metres to cover
   */
  build(tl, sCam, ahead = 150) {
    const N = tl.t.length;
    if (N < 3) { this.count = 0; return; }
    const first = Math.max(0, Math.floor((sCam - BEHIND) / STEP));
    this.s0 = first * STEP;
    const count = Math.min(MAX_NODES, Math.ceil((ahead + BEHIND) / STEP));
    this.count = count;
    this.knownEnd = tl.s[N - 1];
    // 1. The car's path.
    const { x, z, th, k, sure } = this;
    let i = 1;
    { // start index by bisection
      let lo = 1, hi = N - 1;
      while (lo < hi) { const m = (lo + hi) >> 1; if (tl.s[m] >= this.s0) hi = m; else lo = m + 1; }
      i = lo;
    }
    let n = 0;
    for (; n < count; n++) {
      const s = this.s0 + n * STEP;
      while (i < N && tl.s[i] < s) i++;
      if (i >= N) break;
      const d = tl.s[i] - tl.s[i - 1];
      const a = d > 1e-6 ? (s - tl.s[i - 1]) / d : 1;
      x[n] = tl.x[i - 1] + a * (tl.x[i] - tl.x[i - 1]);
      z[n] = tl.z[i - 1] + a * (tl.z[i] - tl.z[i - 1]);
      sure[n] = 1;
    }
    // Beyond what is known, the road is assumed to keep bending as it does at the end.
    if (n < count) {
      const bend = endBend(tl);
      let px = tl.x[N - 1];
      let pz = tl.z[N - 1];
      let ps = tl.s[N - 1];
      let a = tl.th[N - 1];
      const v = Math.max(5, tl.speedAt(tl.end, 0.5));
      const fade = 2.8 * tl.speedAt(tl.end, 0.5) + 6; // a slow car says little about the road ahead
      for (; n < count; n++) {
        const s = this.s0 + n * STEP;
        const d = s - ps;
        const beyond = s - this.knownEnd;
        const kk = bend * Math.exp(-beyond / fade);
        a += kk * d;
        px += d * Math.sin(a - (kk * d) / 2);
        pz += d * Math.cos(a - (kk * d) / 2);
        ps = s;
        x[n] = px;
        z[n] = pz;
        sure[n] = Math.max(0, 1 - beyond / (18 + 2.2 * v));
      }
    }
    // 2. Heading from the path itself (what the car travels, not where the camera looks).
    this.#headings();
    // 3. Lane centre and road width.
    this.#sides(tl);
    for (let j = 0; j < count; j++) {
      const u = this.shift[j];
      this.tmp[j] = u;
      x[j] += u * Math.cos(th[j]);
      z[j] -= u * Math.sin(th[j]);
    }
    this.#headings();
    // 4. Bend, smoothed over ±6 m.
    const w = 4;
    for (let j = 0; j < count; j++) {
      const a = Math.max(0, j - w);
      const b = Math.min(count - 1, j + w);
      k[j] = (th[b] - th[a]) / ((b - a) * STEP);
    }
  }

  #headings() {
    const { x, z, th, count } = this;
    for (let j = 0; j < count; j++) {
      const a = Math.max(0, j - 1);
      const b = Math.min(count - 1, j + 1);
      const dx = x[b] - x[a];
      const dz = z[b] - z[a];
      let h = Math.hypot(dx, dz) > 1e-3 ? Math.atan2(dx, dz) : j ? th[j - 1] : 0;
      if (j) h += Math.round((th[j - 1] - h) / (2 * Math.PI)) * 2 * Math.PI; // no jumps by a full turn
      th[j] = h;
    }
  }

  #sides(tl) {
    const { left, right, shift, count, vals, wts } = this;
    const roads = tl.roads;
    const v = Math.max(3, tl.speedAt(tl.end, 1));
    let from = 0;
    // First road look that can matter for the first node.
    {
      const t = tl.timeAt(Math.max(0, this.s0 - 12)) - 1.5;
      let lo = 0, hi = roads.length;
      while (lo < hi) { const m = (lo + hi) >> 1; if (roads[m].t < t) lo = m + 1; else hi = m; }
      from = lo;
    }
    for (let r = from; r < roads.length; r++) roads[r].s = sAt(tl, roads[r].t);
    for (let j = 0; j < count; j++) {
      const s = this.s0 + j * STEP;
      const reach = Math.max(7, 0.9 * v);
      while (from < roads.length && roads[from].s < s - 2.6 * reach) from++;
      let sw = 0.6;
      let sc = 0;
      let nl = 0;
      let hw = 0;
      let hs = 0.3;
      hw = hs * LANE_HALF;
      for (let r = from; r < roads.length; r++) {
        const q = roads[r];
        const d = q.s - s;
        if (d > 2.6 * reach) break;
        if (q.centre === q.centre) {
          // While the car changes lanes it is far from any lane centre: then follow the car.
          const off = Math.abs(q.centre) / (q.half || LANE_HALF);
          const trust = off < 0.4 ? 1 : off < 0.75 ? 1 - (off - 0.4) / 0.35 : 0;
          const g = q.conf * Math.exp((-d * d) / (0.72 * reach * reach));
          sw += g * trust + 0.6 * g * (1 - trust);
          sc += g * trust * q.centre;
          hs += g;
          hw += g * Math.min(2.1, Math.max(1.4, q.half));
        }
        const dl = d + LOOK_OFFSET;
        if (q.left === q.left && nl < 64) {
          const g = q.roadConf * Math.exp((-dl * dl) / (1.4 * reach * reach));
          if (g > 0.03) { vals[nl] = r; wts[nl] = g; nl++; }
        }
      }
      const c = sc / sw;
      shift[j] = c;
      const half = hw / hs;
      const L = nl >= 3 ? lowMedian(roads, vals, wts, nl, 'left') + c : NaN;
      const R = nl >= 3 ? lowMedian(roads, vals, wts, nl, 'right') - c : NaN;
      left[j] = L === L ? clampSide(L, half) : j ? left[j - 1] : half;
      right[j] = R === R ? clampSide(R, half) : j ? right[j - 1] : half;
    }
    // Edges must not wiggle: smooth along the road.
    smooth(left, this.tmp, count, 6);
    smooth(right, this.tmp, count, 6);
    smooth(shift, this.tmp, count, 4);
  }

  // ───────────────────────────── places ─────────────────────────────

  /** World position, heading, bend and edges at (s, u). */
  at(s, u, out) {
    const f = Math.max(0, Math.min(this.count - 1.001, (s - this.s0) / STEP));
    const i = f | 0;
    const a = f - i;
    const b = 1 - a;
    const th = b * this.th[i] + a * this.th[i + 1];
    out.th = th;
    out.x = b * this.x[i] + a * this.x[i + 1] + u * Math.cos(th);
    out.z = b * this.z[i] + a * this.z[i + 1] - u * Math.sin(th);
    out.k = b * this.k[i] + a * this.k[i + 1];
    out.left = b * this.left[i] + a * this.left[i + 1];
    out.right = b * this.right[i] + a * this.right[i + 1];
    out.sure = b * this.sure[i] + a * this.sure[i + 1];
    return out;
  }

  /** (s, u) of a world point, searched near sGuess. */
  locate(x, z, sGuess, out) {
    let s = sGuess;
    for (let it = 0; it < 4; it++) {
      const f = Math.max(0, Math.min(this.count - 1.001, (s - this.s0) / STEP));
      const i = f | 0;
      const a = f - i;
      const th = (1 - a) * this.th[i] + a * this.th[i + 1];
      const dx = x - ((1 - a) * this.x[i] + a * this.x[i + 1]);
      const dz = z - ((1 - a) * this.z[i] + a * this.z[i + 1]);
      const along = dx * Math.sin(th) + dz * Math.cos(th);
      out.u = dx * Math.cos(th) - dz * Math.sin(th);
      s = Math.max(this.s0, Math.min(this.end, this.s0 + f * STEP + along));
      if (Math.abs(along) < 0.05) break;
    }
    out.s = s;
    return out;
  }
}

function endBend(tl) {
  const n = tl.t.length - 1;
  let j = n;
  while (j > 0 && (tl.s[n] - tl.s[j] < 4 || tl.t[n] - tl.t[j] < 0.5) && tl.s[n] - tl.s[j] < 14 && tl.scene[j] === tl.scene[n]) j--;
  const ds = tl.s[n] - tl.s[j];
  if (ds < 1.5) return 0;
  return Math.max(-0.08, Math.min(0.08, (tl.th[n] - tl.th[j]) / ds));
}

function sAt(tl, t) {
  const i = tl.indexAt(t);
  const j = Math.min(i + 1, tl.t.length - 1);
  const span = tl.t[j] - tl.t[i];
  return tl.s[i] + (span > 1e-6 ? ((t - tl.t[i]) / span) * (tl.s[j] - tl.s[i]) : 0);
}

/** Weighted 40 % quantile of a side distance: rather a bit too narrow than over the kerb. */
function lowMedian(roads, idx, wts, n, key) {
  for (let a = 1; a < n; a++) { // insertion sort by value
    const i = idx[a];
    const w = wts[a];
    const v = roads[i][key];
    let b = a - 1;
    while (b >= 0 && roads[idx[b]][key] > v) { idx[b + 1] = idx[b]; wts[b + 1] = wts[b]; b--; }
    idx[b + 1] = i;
    wts[b + 1] = w;
  }
  let total = 0;
  for (let a = 0; a < n; a++) total += wts[a];
  let acc = 0;
  for (let a = 0; a < n; a++) {
    acc += wts[a];
    if (acc >= 0.4 * total) return roads[idx[a]][key];
  }
  return roads[idx[n - 1]][key];
}

/** Road edge to track edge: at least the own lane, at most one and a half lanes beside it. */
function clampSide(d, half) {
  return Math.max(Math.min(half, MIN_SIDE + 0.15), Math.min(MAX_SIDE, d));
}

function smooth(a, tmp, n, r) {
  for (let pass = 0; pass < 2; pass++) {
    let sum = 0;
    let cnt = 0;
    for (let i = 0; i < Math.min(n, r); i++) { sum += a[i]; cnt++; }
    for (let i = 0; i < n; i++) {
      if (i + r < n) { sum += a[i + r]; cnt++; }
      if (i - r - 1 >= 0) { sum -= a[i - r - 1]; cnt--; }
      tmp[i] = sum / cnt;
    }
    for (let i = 0; i < n; i++) a[i] = tmp[i];
  }
}
