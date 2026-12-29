// Holds the captured picture back for a few seconds. Raw frames of 4 seconds would fill a gigabyte,
// so they are kept as a short compressed queue in memory (WebCodecs, hardware codec when there is
// one) and thrown away as soon as they were shown. Nothing is stored or sent anywhere.

import { t } from '../ui/lang.js';

const KEY_EVERY = 1.0; // s between key frames
const READY_MAX = 7; // decoded frames waiting (hardware decoders own few surfaces)
const FEED_AHEAD = 0.3; // s of decoding ahead of the picture

export class DelayLine {
  constructor() {
    this.chunks = []; // { chunk, t, key }
    this.ready = []; // { frame, t } decoded, in order
    this.encoder = null;
    this.decoder = null;
    this.failed = null;
    this.lastKey = -Infinity;
    this.playing = false;
    this.fed = 0; // chunks already given to the decoder
    this.codec = '';
    this.dropped = 0;
  }

  async #setup(w, h) {
    const base = { width: w, height: h, framerate: 30, bitrate: Math.round(Math.max(4e6, Math.min(24e6, w * h * 30 * 0.22))) };
    const options = [
      { codec: 'avc1.640033', hardwareAcceleration: 'prefer-hardware', latencyMode: 'quality', avc: { format: 'annexb' } },
      { codec: 'avc1.640033', hardwareAcceleration: 'prefer-hardware', latencyMode: 'realtime', avc: { format: 'annexb' } },
      { codec: 'vp09.00.50.08', hardwareAcceleration: 'prefer-hardware', latencyMode: 'realtime' },
      { codec: 'avc1.420033', latencyMode: 'realtime', avc: { format: 'annexb' } },
      { codec: 'vp8', latencyMode: 'realtime' },
    ];
    for (const o of options) {
      const config = { ...base, ...o };
      const ok = await VideoEncoder.isConfigSupported(config).then((s) => s.supported, () => false);
      if (!ok) continue;
      this.codec = `${o.codec}${o.hardwareAcceleration ? ' (hw)' : ''}`;
      this.encoder = new VideoEncoder({
        output: (chunk, meta) => {
          if (meta?.decoderConfig) this.config = { ...meta.decoderConfig, optimizeForLatency: false };
          this.chunks.push({ chunk, t: chunk.timestamp / 1e6, key: chunk.type === 'key', config: meta?.decoderConfig ? this.config : null });
        },
        error: (e) => { this.failed = e; },
      });
      this.encoder.configure(config);
      return;
    }
    throw new Error(t('noCodec'));
  }

  /** Takes a live frame (the caller keeps and closes it). t in seconds. */
  push(frame, t) {
    const w = frame.displayWidth & ~1;
    const h = frame.displayHeight & ~1;
    if (this.w !== w || this.h !== h) {
      // First frame, or the captured window changed size: (re)start the codec with a key frame.
      this.w = w;
      this.h = h;
      const old = this.encoder;
      this.encoder = null;
      this.lastKey = -Infinity;
      if (old && old.state === 'configured') old.flush().catch(() => {}).finally(() => old.close());
      this.#setup(w, h).catch((e) => { this.failed = e; });
      return;
    }
    const enc = this.encoder;
    if (!enc || enc.state !== 'configured') return;
    if (enc.encodeQueueSize > 6) { this.dropped++; return; }
    const keyFrame = t - this.lastKey >= KEY_EVERY;
    if (keyFrame) this.lastKey = t;
    const copy = new VideoFrame(frame, { timestamp: Math.round(t * 1e6), visibleRect: { x: 0, y: 0, width: Math.min(w, frame.visibleRect.width), height: Math.min(h, frame.visibleRect.height) } });
    enc.encode(copy, { keyFrame });
    copy.close();
  }

  /** Earliest time that can still be shown. */
  get from() {
    const k = this.chunks.find((c) => c.key);
    return k ? k.t : Infinity;
  }

  /** Forgets what is older than t (keeps the key frame needed to show t). */
  trim(t) {
    let keep = 0;
    for (let i = 0; i < this.chunks.length && this.chunks[i].t <= t; i++) if (this.chunks[i].key) keep = i;
    keep = Math.min(keep, this.playing ? this.fed : keep);
    if (keep > 0) {
      this.chunks.splice(0, keep);
      this.fed = Math.max(0, this.fed - keep);
    }
  }

  /** Newest frame due at time t, or null when the picture stays. The caller closes it. */
  frameAt(t) {
    this.playing = true;
    if (this.decoder?.state === 'closed') this.decoder = null;
    if (!this.decoder) {
      // Start (or recover) at the last key frame before t.
      let k = -1;
      for (let i = 0; i < this.chunks.length && this.chunks[i].t <= t; i++) if (this.chunks[i].key) k = i;
      if (k < 0) return null;
      this.chunks.splice(0, k);
      this.fed = 0;
      this.decoder = new VideoDecoder({
        output: (frame) => this.ready.push({ frame, t: frame.timestamp / 1e6 }),
        error: (e) => { console.warn('[delay] decoder', e.message); },
      });
      this.decoder.configure(this.chunks[0].config ?? this.config);
    }
    const dec = this.decoder;
    while (this.fed < this.chunks.length && dec.state === 'configured') {
      const c = this.chunks[this.fed];
      const late = c.t < t; // catch up without counting waiting frames
      if (!late && (c.t > t + FEED_AHEAD || this.ready.length + dec.decodeQueueSize >= READY_MAX)) break;
      if (late && dec.decodeQueueSize > 12) break;
      if (c.config && this.fed > 0) dec.configure(c.config);
      dec.decode(c.chunk);
      this.fed++;
    }
    let due = null;
    while (this.ready.length && this.ready[0].t <= t) {
      due?.close();
      due = this.ready.shift().frame;
    }
    // What was decoded is not needed any more, except from the current key frame on.
    if (this.fed > 200) this.trim(t - 0.5);
    return due;
  }

  /** Restarts showing somewhere else in the queue. */
  rewind() {
    for (const r of this.ready) r.frame.close();
    this.ready.length = 0;
    if (this.decoder && this.decoder.state !== 'closed') this.decoder.close();
    this.decoder = null;
    this.fed = 0;
  }

  dispose() {
    this.rewind();
    if (this.encoder && this.encoder.state !== 'closed') this.encoder.close();
    this.encoder = null;
    this.chunks.length = 0;
  }
}
