// Small copies of video frames for the analysis, as the picture is shown on stage: all of it, with
// black bars where it is not 16:9.
//
// Where the browser holds the picture in memory (a shared tab, software decoding) they are made from
// there. The way over a canvas leads through the graphics card and has to wait whenever that is busy
// with the game or the road model; it stays for the frames only the graphics card knows.

const IN_MEMORY = new Set(['I420', 'I420A', 'NV12']);

export class FramePixels {
  constructor(width, height) {
    this.W = width;
    this.H = height;
    this.raw = new Uint8Array(0); // the frame as it lies in memory
    this.direct = true;
    this.line = new Float32Array(width);
    this.y = new Float32Array(width * height);
    this.u = null;
    this.v = null;
    this.rgba = null;
    this.tables = new Map();
    this.ctx = null;
  }

  /** Brightness 0..255, W × H bytes, written to `out`. */
  async readGray(frame, out) {
    const planes = await this.#planes(frame, false);
    if (!planes) {
      const px = this.#draw(frame);
      for (let i = 0, j = 0; i < out.length; i++, j += 4) out[i] = (px[j] * 77 + px[j + 1] * 150 + px[j + 2] * 29) >> 8;
      return;
    }
    const { W, y } = this;
    const { w, h, x0, y0, sw, sh, full } = planes;
    this.#shrink(planes.y, sw, sh, w, h, y);
    if (w < W || h < this.H) out.fill(0);
    const gain = full ? 1 : 255 / 219;
    const black = full ? 0 : 16;
    for (let r = 0, i = 0; r < h; r++) {
      let o = (y0 + r) * W + x0;
      for (let c = 0; c < w; c++, i++, o++) {
        const g = (y[i] - black) * gain;
        out[o] = g < 0 ? 0 : g > 255 ? 255 : g;
      }
    }
  }

  /** Colours as in ImageData.data; valid until the next call. */
  async readColor(frame) {
    const planes = await this.#planes(frame, true);
    if (!planes) return this.#draw(frame);
    const { W, H, y } = this;
    const { w, h, x0, y0, sw, sh, full, sd } = planes;
    this.rgba ??= new Uint8ClampedArray(W * H * 4).fill(255);
    const u = (this.u ??= new Float32Array(W * H));
    const v = (this.v ??= new Float32Array(W * H));
    this.#shrink(planes.y, sw, sh, w, h, y);
    this.#shrink(planes.u, (sw + 1) >> 1, (sh + 1) >> 1, w, h, u);
    this.#shrink(planes.v, (sw + 1) >> 1, (sh + 1) >> 1, w, h, v);
    const out = this.rgba;
    if (w < W || h < H) for (let i = 0; i < out.length; i += 4) out[i] = out[i + 1] = out[i + 2] = 0;
    const gain = full ? 1 : 255 / 219;
    const black = full ? 0 : 16;
    const c = full ? 1 : 255 / 224;
    const rv = (sd ? 1.402 : 1.5748) * c;
    const gu = (sd ? 0.3441 : 0.1873) * c;
    const gv = (sd ? 0.7141 : 0.4681) * c;
    const bu = (sd ? 1.772 : 1.8556) * c;
    for (let r = 0, i = 0; r < h; r++) {
      let o = ((y0 + r) * W + x0) * 4;
      for (let x = 0; x < w; x++, i++, o += 4) {
        const l = (y[i] - black) * gain;
        const cu = u[i] - 128;
        const cv = v[i] - 128;
        out[o] = l + rv * cv;
        out[o + 1] = l - gu * cu - gv * cv;
        out[o + 2] = l + bu * cu;
      }
    }
    return out;
  }

  /** Copies the frame out of memory. null: this one has to take the way over the canvas. */
  async #planes(frame, color) {
    if (!this.direct || !IN_MEMORY.has(frame.format) || frame.rotation || frame.flip) return null;
    const { width: sw, height: sh } = frame.visibleRect;
    const k = Math.min(this.W / frame.displayWidth, this.H / frame.displayHeight);
    const w = Math.round(frame.displayWidth * k);
    const h = Math.round(frame.displayHeight * k);
    const least = color ? 2 : 1; // colours have half the resolution
    if (sw < least * w || sh < least * h) return null;
    let layout;
    try {
      const size = frame.allocationSize();
      if (this.raw.length < size) this.raw = new Uint8Array(size);
      layout = await frame.copyTo(this.raw);
    } catch (error) {
      console.warn('[pixels] no direct copy', error);
      this.direct = false;
      return null;
    }
    const space = frame.colorSpace;
    const nv12 = frame.format === 'NV12';
    const plane = (n, shift, step) => ({ offset: layout[n].offset + shift, stride: layout[n].stride, step });
    return {
      sw, sh, w, h,
      x0: (this.W - w) >> 1,
      y0: (this.H - h) >> 1,
      full: !!space?.fullRange,
      sd: space?.matrix === 'smpte170m' || space?.matrix === 'bt470bg',
      y: plane(0, 0, 1),
      u: nv12 ? plane(1, 0, 2) : plane(1, 0, 1),
      v: nv12 ? plane(1, 1, 2) : plane(2, 0, 1),
    };
  }

  /** Averages one plane of the raw frame, sw × sh, down to w × h. */
  #shrink({ offset, stride, step }, sw, sh, w, h, out) {
    while (sh >= 4 * h) { // every other row of a large picture is enough
      stride *= 2;
      sh >>= 1;
    }
    const { first, share, taps } = this.#shares(sw, w);
    const { raw, line } = this;
    const ky = sh / h;
    out.fill(0, 0, w * h);
    let edge = ky; // where the target row ends
    let at = 0;
    for (let row = 0; row < sh && at < w * h; row++) {
      const base = offset + row * stride;
      for (let x = 0, k = 0; x < w; x++) {
        let sum = 0;
        for (let i = 0, p = base + first[x] * step; i < taps; i++, k++, p += step) sum += share[k] * raw[p];
        line[x] = sum;
      }
      const over = Math.max(0, row + 1 - edge); // part of this row that belongs to the next target row
      const own = (1 - over) / ky;
      for (let x = 0; x < w; x++) out[at + x] += own * line[x];
      if (row + 1 < edge - 1e-6) continue;
      at += w;
      edge += ky;
      if (over > 1e-6 && at < w * h) for (let x = 0; x < w; x++) out[at + x] += (over / ky) * line[x];
    }
  }

  /** Which of n source pixels make up each of m target pixels, and with what share. */
  #shares(n, m) {
    const key = n * 65536 + m;
    let t = this.tables.get(key);
    if (t) return t;
    const k = n / m;
    const taps = Math.min(n, Math.ceil(k) + 1);
    t = { first: new Int32Array(m), share: new Float32Array(m * taps), taps };
    for (let i = 0; i < m; i++) {
      const a = i * k;
      const f = Math.min(Math.floor(a), n - taps);
      t.first[i] = f;
      for (let j = 0; j < taps; j++) t.share[i * taps + j] = Math.max(0, Math.min(a + k, f + j + 1) - Math.max(a, f + j)) / k;
    }
    if (this.tables.size > 12) this.tables.clear();
    this.tables.set(key, t);
    return t;
  }

  #draw(frame) {
    const { W, H } = this;
    if (!this.ctx) {
      this.ctx = new OffscreenCanvas(W, H).getContext('2d', { willReadFrequently: true, alpha: false });
      this.ctx.imageSmoothingQuality = 'medium';
    }
    const { ctx } = this;
    const k = Math.min(W / frame.displayWidth, H / frame.displayHeight);
    const w = frame.displayWidth * k;
    const h = frame.displayHeight * k;
    if (w < W - 1 || h < H - 1) {
      ctx.fillStyle = '#000';
      ctx.fillRect(0, 0, W, H);
    }
    ctx.drawImage(frame, (W - w) / 2, (H - h) / 2, w, h);
    return ctx.getImageData(0, 0, W, H).data;
  }
}
