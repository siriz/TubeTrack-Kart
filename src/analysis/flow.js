// Sparse optical flow: corner/edge features and a pyramidal Lucas–Kanade tracker on gray frames.
// Everything is preallocated; one track() call handles ~200 features in a few milliseconds.

const WIN = 4; // half window (9×9 pixels) at every pyramid level
const MAX_ITER = 7;

/** Gray image pyramid (float). Level 0 is the input lightly smoothed, each next level half the size. */
export class Pyramid {
  constructor(width, height, levels = 4) {
    this.levels = levels;
    this.w = [];
    this.h = [];
    this.data = [];
    for (let l = 0; l < levels; l++) {
      this.w.push(width >> l);
      this.h.push(height >> l);
      this.data.push(new Float32Array((width >> l) * (height >> l)));
    }
    this.row = new Float32Array(width);
  }

  /** @param gray Uint8Array width×height */
  build(gray) {
    const W = this.w[0];
    const H = this.h[0];
    const out = this.data[0];
    // 3×3 binomial smoothing: sensor noise and compression blocks hurt sub-pixel tracking.
    for (let y = 0; y < H; y++) {
      const o = y * W;
      const up = y > 0 ? o - W : o;
      const dn = y < H - 1 ? o + W : o;
      const t = this.row;
      for (let x = 0; x < W; x++) t[x] = gray[up + x] + 2 * gray[o + x] + gray[dn + x];
      out[o] = (3 * t[0] + t[1]) / 16;
      for (let x = 1; x < W - 1; x++) out[o + x] = (t[x - 1] + 2 * t[x] + t[x + 1]) / 16;
      out[o + W - 1] = (t[W - 2] + 3 * t[W - 1]) / 16;
    }
    for (let l = 1; l < this.levels; l++) {
      const src = this.data[l - 1];
      const dst = this.data[l];
      const sw = this.w[l - 1];
      const dw = this.w[l];
      const dh = this.h[l];
      for (let y = 0; y < dh; y++) {
        const a = 2 * y * sw;
        const b = a + sw;
        const o = y * dw;
        for (let x = 0; x < dw; x++) {
          const i = 2 * x;
          dst[o + x] = (src[a + i] + src[a + i + 1] + src[b + i] + src[b + i + 1]) * 0.25;
        }
      }
    }
  }
}

export class FlowTracker {
  constructor(width, height, maxFeatures = 260) {
    this.W = width;
    this.H = height;
    this.max = maxFeatures;
    this.prev = new Pyramid(width, height);
    this.cur = new Pyramid(width, height);
    this.count = 0;
    // Feature arrays (pixels of the input frame).
    this.x = new Float32Array(maxFeatures);
    this.y = new Float32Array(maxFeatures);
    this.dx = new Float32Array(maxFeatures); // in: initial guess, out: displacement prev → cur
    this.dy = new Float32Array(maxFeatures);
    this.ok = new Uint8Array(maxFeatures);
    // Structure tensor (information matrix) of each feature: how well each direction is measured.
    this.gxx = new Float32Array(maxFeatures);
    this.gxy = new Float32Array(maxFeatures);
    this.gyy = new Float32Array(maxFeatures);
    // Detection buffers at half resolution.
    this.dw = width >> 1;
    this.dh = height >> 1;
    const n = this.dw * this.dh;
    this.ixx = new Float32Array(n);
    this.ixy = new Float32Array(n);
    this.iyy = new Float32Array(n);
    this.colXX = new Float32Array(this.dw);
    this.colXY = new Float32Array(this.dw);
    this.colYY = new Float32Array(this.dw);
    const S = (2 * WIN + 1) ** 2;
    this.tpl = new Float32Array(S);
    this.tgx = new Float32Array(S);
    this.tgy = new Float32Array(S);
    this.tmp = { x: 0, y: 0, err: 0 };
  }

  /** The last frame becomes the previous one; `gray` becomes the current one. */
  push(gray) {
    [this.prev, this.cur] = [this.cur, this.prev];
    this.cur.build(gray);
  }

  /**
   * Picks features on the previous frame: the best corner of every grid cell, plus strong straight
   * edges below `roadTop` (lane lines: only their sideways motion is measurable, which is exactly
   * what turning shows up in).
   * @param usable (x, y) => bool in input pixels: false over the game overlay, hood, vehicles…
   */
  detect(usable, roadTop) {
    const { dw, dh, ixx, ixy, iyy, colXX, colXY, colYY } = this;
    const L = this.prev.data[1];
    // Gradient products.
    for (let y = 1; y < dh - 1; y++) {
      const o = y * dw;
      for (let x = 1; x < dw - 1; x++) {
        const i = o + x;
        const gx = (L[i + 1] - L[i - 1]) * 0.5;
        const gy = (L[i + dw] - L[i - dw]) * 0.5;
        ixx[i] = gx * gx;
        ixy[i] = gx * gy;
        iyy[i] = gy * gy;
      }
    }
    // Best response per cell; the 5×5 box sum slides down the columns.
    const CELL = 18; // half-res pixels
    const R = 2;
    const cols = Math.floor(dw / CELL);
    const rows = Math.floor(dh / CELL);
    const best = (this.cellBest ??= new Float32Array(2 * cols * rows)).fill(0);
    const where = this.cellWhere ??= new Int32Array(2 * cols * rows);
    colXX.fill(0); colXY.fill(0); colYY.fill(0);
    for (let y = 1; y < 2 * R + 1; y++) {
      for (let x = 0; x < dw; x++) { const i = y * dw + x; colXX[x] += ixx[i]; colXY[x] += ixy[i]; colYY[x] += iyy[i]; }
    }
    const margin = 6;
    const roadRow = roadTop / 2;
    for (let y = R + 1; y < dh - R - 1; y++) {
      const add = (y + R) * dw;
      const sub = (y - R - 1) * dw;
      for (let x = 0; x < dw; x++) {
        colXX[x] += ixx[add + x] - ixx[sub + x];
        colXY[x] += ixy[add + x] - ixy[sub + x];
        colYY[x] += iyy[add + x] - iyy[sub + x];
      }
      if (y < margin || y >= dh - margin) continue;
      const cr = Math.min(rows - 1, Math.floor(y / CELL));
      let a = 0, b = 0, c = 0;
      for (let x = margin - R - 1; x < margin + R; x++) { a += colXX[x]; b += colXY[x]; c += colYY[x]; }
      for (let x = margin; x < dw - margin; x++) {
        a += colXX[x + R] - colXX[x - R - 1];
        b += colXY[x + R] - colXY[x - R - 1];
        c += colYY[x + R] - colYY[x - R - 1];
        const half = (a + c) * 0.5;
        const root = Math.sqrt((a - c) * (a - c) * 0.25 + b * b);
        const lo = half - root;
        const cell = 2 * (cr * cols + Math.min(cols - 1, (x / CELL) | 0));
        if (lo > 60 && lo > best[cell]) { best[cell] = lo; where[cell] = y * dw + x; }
        // Edges: slanted lines on the road only (slot 1 of the cell).
        if (y > roadRow && half + root > 900 && lo < 60) {
          const score = half + root;
          if (score > best[cell + 1]) { best[cell + 1] = score; where[cell + 1] = y * dw + x; }
        }
      }
    }
    let n = 0;
    for (let k = 0; k < best.length && n < this.max; k++) {
      if (best[k] <= 0) continue;
      const px = 2 * (where[k] % dw) + 0.5;
      const py = 2 * Math.floor(where[k] / dw) + 0.5;
      if (!usable(px, py)) continue;
      this.x[n] = px;
      this.y[n] = py;
      this.dx[n] = 0;
      this.dy[n] = 0;
      n++;
    }
    this.count = n;
    return n;
  }

  /** Tracks every feature prev → cur, starting from the guess in dx/dy; failed ones get ok = 0. */
  track() {
    const back = this.tmp;
    for (let i = 0; i < this.count; i++) {
      this.ok[i] = 0;
      const x = this.x[i];
      const y = this.y[i];
      if (!this.#lk(this.prev, this.cur, x, y, this.dx[i], this.dy[i], back, i)) continue;
      const dx = back.x;
      const dy = back.y;
      if (back.err > 14) continue;
      // Forward–backward check, only along directions the feature can actually measure.
      if (!this.#lk(this.cur, this.prev, x + dx, y + dy, -dx, -dy, back, -1)) continue;
      const ex = dx + back.x;
      const ey = dy + back.y;
      const g = this.gxx[i] * ex * ex + 2 * this.gxy[i] * ex * ey + this.gyy[i] * ey * ey;
      const strong = (this.gxx[i] + this.gyy[i]) / 2 + Math.sqrt(((this.gxx[i] - this.gyy[i]) ** 2) / 4 + this.gxy[i] ** 2);
      if (g > strong * 0.36) continue; // > 0.6 px of disagreement in the well-measured direction
      this.dx[i] = dx;
      this.dy[i] = dy;
      this.ok[i] = 1;
    }
  }

  /** One feature through the pyramid (inverse compositional). Result in out.x/out.y (displacement). */
  #lk(from, to, x0, y0, gx0, gy0, out, store) {
    const { tpl, tgx, tgy } = this;
    let dx = gx0;
    let dy = gy0;
    let err = 0;
    for (let l = from.levels - 1; l >= 0; l--) {
      const s = 1 / (1 << l);
      const w = from.w[l];
      const h = from.h[l];
      const A = from.data[l];
      const B = to.data[l];
      // Level coordinates (pixel centres).
      const px = (x0 + 0.5) * s - 0.5;
      const py = (y0 + 0.5) * s - 0.5;
      if (px < WIN + 1 || py < WIN + 1 || px >= w - WIN - 2 || py >= h - WIN - 2) {
        if (l === 0) return false;
        continue; // too close to the border at this coarse level
      }
      const ix = px | 0;
      const iy = py | 0;
      const fx = px - ix;
      const fy = py - iy;
      const w00 = (1 - fx) * (1 - fy);
      const w10 = fx * (1 - fy);
      const w01 = (1 - fx) * fy;
      const w11 = fx * fy;
      let sxx = 0, sxy = 0, syy = 0;
      let k = 0;
      for (let v = -WIN; v <= WIN; v++) {
        let i = (iy + v) * w + ix - WIN;
        for (let u = -WIN; u <= WIN; u++, i++, k++) {
          const c = A[i] * w00 + A[i + 1] * w10 + A[i + w] * w01 + A[i + w + 1] * w11;
          const r = A[i + 1] * w00 + A[i + 2] * w10 + A[i + w + 1] * w01 + A[i + w + 2] * w11;
          const le = A[i - 1] * w00 + A[i] * w10 + A[i + w - 1] * w01 + A[i + w] * w11;
          const d = A[i + w] * w00 + A[i + w + 1] * w10 + A[i + 2 * w] * w01 + A[i + 2 * w + 1] * w11;
          const t = A[i - w] * w00 + A[i - w + 1] * w10 + A[i] * w01 + A[i + 1] * w11;
          const gx = (r - le) * 0.5;
          const gy = (d - t) * 0.5;
          tpl[k] = c;
          tgx[k] = gx;
          tgy[k] = gy;
          sxx += gx * gx;
          sxy += gx * gy;
          syy += gy * gy;
        }
      }
      if (l === 0 && store >= 0) { this.gxx[store] = sxx; this.gxy[store] = sxy; this.gyy[store] = syy; }
      // Slight damping keeps straight edges from sliding along themselves.
      const damp = 0.002 * (sxx + syy) + 1;
      const a = sxx + damp;
      const c = syy + damp;
      const det = a * c - sxy * sxy;
      let lx = dx * s;
      let ly = dy * s;
      if (det > 1e-3) {
        for (let it = 0; it < MAX_ITER; it++) {
          const qx = px + lx;
          const qy = py + ly;
          if (qx < WIN || qy < WIN || qx >= w - WIN - 1 || qy >= h - WIN - 1) {
            if (l === 0) return false;
            lx = dx * s; ly = dy * s;
            break;
          }
          const jx = qx | 0;
          const jy = qy | 0;
          const hx = qx - jx;
          const hy = qy - jy;
          const v00 = (1 - hx) * (1 - hy);
          const v10 = hx * (1 - hy);
          const v01 = (1 - hx) * hy;
          const v11 = hx * hy;
          let bx = 0, by = 0, mean = 0;
          k = 0;
          err = 0;
          for (let v = -WIN; v <= WIN; v++) {
            let i = (jy + v) * w + jx - WIN;
            for (let u = -WIN; u <= WIN; u++, i++, k++) {
              const e = B[i] * v00 + B[i + 1] * v10 + B[i + w] * v01 + B[i + w + 1] * v11 - tpl[k];
              bx += e * tgx[k];
              by += e * tgy[k];
              err += e < 0 ? -e : e;
              mean += e;
            }
          }
          err = err / tpl.length;
          const ux = (c * bx - sxy * by) / det;
          const uy = (a * by - sxy * bx) / det;
          lx -= ux;
          ly -= uy;
          if (ux * ux + uy * uy < 0.0004) break;
        }
      }
      dx = lx / s;
      dy = ly / s;
    }
    const nx = x0 + dx;
    const ny = y0 + dy;
    if (!(nx > WIN && ny > WIN && nx < this.W - WIN - 1 && ny < this.H - WIN - 1)) return false;
    out.x = dx;
    out.y = dy;
    out.err = err;
    return true;
  }
}
