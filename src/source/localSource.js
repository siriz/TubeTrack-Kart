// A video file from the user's computer. The same file plays twice: the picture on stage, and a
// muted "scout" a few seconds ahead of it whose frames go to the analysis. Nothing is captured.
//
// The picture is painted into a canvas at the moment its frame is due. That way the video time is
// known exactly and the 3D scene drawn right after it belongs to the very same frame.

import { raceRate } from './rate.js';

const LEAD = 4; // s, how far the scout drives ahead
const MAX_WIDTH = 1920;

export class LocalSource {
  /** @param layer element that holds the picture */
  constructor(layer) {
    this.kind = 'local';
    this.layer = layer;
    this.main = makeVideo();
    this.scout = makeVideo();
    this.scout.muted = true;
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'video-picture';
    this.ctx = this.canvas.getContext('2d', { alpha: false });
    this.time = 0;
    this.rate = 1;
    this.shownRate = 1;
    this.racing = false;
    this.onFrame = null; // (VideoFrame, t)
    this.wants = null; // (t) => bool
    this.disposed = false;
  }

  async load(file, startAt = 0) {
    this.url = URL.createObjectURL(file);
    const opened = [this.main, this.scout].map((v) => new Promise((resolve, reject) => {
      v.onloadeddata = resolve;
      v.onerror = () => reject(new Error('이 동영상 파일을 열 수 없습니다. MP4(H.264)나 WebM 파일을 써 주세요.'));
    }));
    this.main.src = this.url;
    this.scout.src = this.url;
    await Promise.all(opened);
    this.duration = Number.isFinite(this.main.duration) ? this.main.duration : 0;
    if (this.duration && this.duration < 15) throw new Error('영상이 너무 짧습니다. 30초보다 긴 주행 영상을 골라 주세요.');
    if (startAt > 0 && startAt < this.duration - 30) await Promise.all([seek(this.main, startAt), seek(this.scout, startAt)]);
    this.layer.replaceChildren(this.canvas);
    this.#paint(this.scout);
  }

  #paint(video) {
    const c = this.canvas;
    const w = Math.min(MAX_WIDTH, video.videoWidth);
    const h = Math.round((w * video.videoHeight) / Math.max(1, video.videoWidth));
    if (c.width !== w || c.height !== h) {
      c.width = w;
      c.height = h;
    }
    this.ctx.drawImage(video, 0, 0, w, h);
  }

  /** The scout sets off. Until begin() its picture is shown, so the wait is not a still image. */
  async scoutAhead() {
    const step = (_, meta) => {
      if (this.disposed) return;
      this.scout.requestVideoFrameCallback(step);
      const t = meta.mediaTime;
      if (!this.racing) {
        this.#paint(this.scout);
        this.time = t;
      }
      if (!this.wants?.(t)) return;
      let frame;
      try {
        frame = new VideoFrame(this.scout, { timestamp: Math.round(t * 1e6) });
      } catch {
        return; // no picture right now (seeking)
      }
      try {
        this.onFrame?.(frame, t);
      } finally {
        frame.close();
      }
    };
    this.scout.requestVideoFrameCallback(step);
    await this.scout.play();
  }

  #shown = (_, meta) => {
    if (this.disposed) return;
    this.main.requestVideoFrameCallback(this.#shown);
    this.#paint(this.main);
    this.time = meta.mediaTime;
  };

  /** Starts showing the drive from video time t (which the scout has already passed). */
  async begin(t) {
    await seek(this.main, t);
    this.main.muted = this.isMuted ?? false;
    try {
      await this.main.play();
    } catch {
      this.main.muted = true; // sound needs a click first
      await this.main.play();
    }
    this.racing = true;
    this.time = this.main.currentTime;
    this.main.requestVideoFrameCallback(this.#shown);
  }

  /** Once per animation frame. Returns the video time of the picture on screen. */
  tick(dt = 1 / 60) {
    if (!this.racing || this.main.paused) return this.time;
    const { lead, main, scout } = this;
    this.shownRate = raceRate(this.shownRate, this.rate, lead, 0, dt);
    const r = Math.round(this.shownRate * 20) / 20;
    if (main.playbackRate !== r) main.playbackRate = r;
    if (!scout.ended && !scout.paused) {
      const want = Math.round(Math.max(0.6, Math.min(1.6, r + 0.35 * (LEAD - lead))) * 20) / 20;
      if (scout.playbackRate !== want) scout.playbackRate = want;
    }
    return this.time;
  }

  get lead() { return this.scout.ended ? 99 : this.scout.currentTime - this.main.currentTime; }
  get nominalLead() { return LEAD; }
  /** Video time of the newest picture the analysis can have seen. */
  get newest() { return this.scout.currentTime; }
  get waiting() { return false; }
  get ended() { return this.racing && this.main.ended; }
  get scoutEnded() { return this.scout.ended; }
  /** Position in the file, to start there again. */
  get position() { return this.time; }
  /** s of video after the picture on screen. */
  get left() { return Number.isFinite(this.main.duration) ? this.main.duration - this.time : Infinity; }

  setRate(r) { this.rate = r; }

  mute(on) {
    this.isMuted = on;
    if (this.racing) this.main.muted = on;
  }

  /** Quieter while other sounds need room (0..1). */
  setVolume(v) { this.main.volume = v; }

  pause() {
    this.main.pause();
    this.scout.pause();
  }

  resume() {
    if (this.racing && !this.main.ended) this.main.play().catch(() => {});
    if (!this.scout.ended) this.scout.play().catch(() => {});
  }

  dispose() {
    this.disposed = true;
    for (const v of [this.main, this.scout]) {
      v.onerror = null;
      v.pause();
      v.removeAttribute('src');
      v.load();
    }
    if (this.url) URL.revokeObjectURL(this.url);
    this.canvas.remove();
  }
}

function makeVideo() {
  const v = document.createElement('video');
  v.playsInline = true;
  v.preload = 'auto';
  return v;
}

function seek(video, t) {
  return new Promise((resolve) => {
    video.addEventListener('seeked', resolve, { once: true });
    video.currentTime = t;
  });
}
