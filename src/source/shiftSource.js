// YouTube: the picture of the tab with the player is shown here a few seconds late. The analysis
// sees it live and therefore knows the road ahead of what is on screen.
//
// Two clocks: `live` is the video time of the newest picture taken in, `at` that of the one on
// screen. Time during which the player does not play (ads, loading, pause) does not count, so a
// short hitch at YouTube goes unnoticed as long as the lead lasts.

import { DelayLine } from './delayLine.js';
import { raceRate } from './rate.js';
import { t } from '../ui/lang.js';

const LEAD = 3.8; // s, normal delay
const MAX_WAIT = 14; // s kept while the course is being measured
const NEWEST = 0.2; // s: the last pictures are still on their way through the codec
const FRAME = 1 / 30;

export class ShiftSource {
  /**
   * @param layer element that holds the picture
   * @param stream MediaStream of the shared tab, cropped to the player
   * @param remote { play, pause, mute(on), isPlaying, isEnded, currentTime, duration } the player over there
   */
  constructor(layer, stream, remote) {
    this.kind = 'youtube';
    this.layer = layer;
    this.stream = stream;
    this.remote = remote;
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'video-picture';
    this.ctx = this.canvas.getContext('2d', { alpha: false });
    this.line = new DelayLine();
    this.time = 0; // of the picture on screen
    this.at = 0; // where the show is; pictures come in steps, this moves smoothly
    this.live = 0;
    this.zero = 0; // frame timestamp that is video time 0
    this.lag = null; // performance.now() / 1000 − frame timestamp, least seen
    this.held = true; // the player is not playing the drive right now
    this.holds = []; // { t, extra }: s of sound without picture time at video time t
    this.asleep = 0; // s the sound was switched off during this hold
    this.rate = 1;
    this.shownRate = 1;
    this.racing = false;
    this.paused = false;
    this.frames = 0;
    this.onFrame = null;
    this.wants = null;
    this.disposed = false;
  }

  async load() {
    this.layer.replaceChildren(this.canvas);
    [this.track] = this.stream.getVideoTracks();
    this.track.addEventListener('ended', () => { if (!this.disposed) this.onLost?.(); });
    if (this.track.readyState === 'ended') throw new Error(t('shareEnded'));
    this.#setupSound();
  }

  async scoutAhead() {
    const processor = new MediaStreamTrackProcessor({ track: this.track, maxBufferSize: 4 });
    this.reader = processor.readable.getReader();
    this.#read();
  }

  async #read() {
    for (;;) {
      const { value: frame, done } = await this.reader.read().catch(() => ({ done: true }));
      if (done || this.disposed) {
        frame?.close();
        return;
      }
      try {
        this.#take(frame);
      } finally {
        frame.close();
      }
    }
  }

  #take(frame) {
    const now = performance.now() / 1000;
    const stamp = frame.timestamp / 1e6;
    // Clock of the frames against ours: follow the least delayed ones, forget slowly.
    const lag = now - stamp;
    this.lag = this.lag === null || lag < this.lag ? lag : this.lag + Math.min(lag - this.lag, 0.002);
    if (this.paused || !this.remote.isPlaying()) {
      if (!this.held) {
        this.held = true;
        this.asleep = 0;
      }
      if (!this.racing) this.#draw(frame); // an ad perhaps; it can be watched here
      return;
    }
    if (this.held) {
      const next = this.frames ? this.live + FRAME : 0;
      const gone = stamp - this.zero - next;
      this.zero = stamp - next;
      if (this.frames) this.holds.push({ t: next, extra: Math.max(0, gone - this.asleep) });
      this.held = false;
    }
    const t = stamp - this.zero;
    if (t <= this.live && this.frames) return;
    this.live = t;
    this.frames++;
    if (this.wants?.(t)) this.onFrame?.(frame, t);
    this.line.push(frame, t);
    if (!this.racing) {
      this.#draw(frame); // the live picture while the course is being measured
      this.time = t;
      this.line.trim(t - MAX_WAIT);
    }
  }

  #draw(frame) {
    const c = this.canvas;
    const w = Math.min(1920, frame.displayWidth);
    const h = Math.round((w * frame.displayHeight) / frame.displayWidth);
    if (c.width !== w || c.height !== h) {
      c.width = w;
      c.height = h;
    }
    this.ctx.drawImage(frame, 0, 0, w, h);
  }

  /** Video time of this moment. Stands still while the player does. */
  #liveNow() {
    if (this.held || this.lag === null) return this.live;
    return Math.max(this.live, Math.min(performance.now() / 1000 - this.lag - this.zero, this.live + 0.25));
  }

  /** Starts showing from video time t. */
  async begin(t) {
    this.at = Math.max(t, this.line.from);
    this.time = this.at;
    this.racing = true;
    this.#syncSound();
    this.mute(this.isMuted ?? false);
  }

  /** Once per animation frame. Returns the time of the picture on screen. */
  tick(dt = 1 / 60) {
    if (!this.racing || this.paused) return this.time;
    const live = this.#liveNow();
    this.shownRate = raceRate(this.shownRate, this.rate, live - this.at, LEAD, dt);
    this.at = Math.max(this.at, Math.min(this.at + this.shownRate * dt, live - NEWEST));
    const frame = this.line.frameAt(this.at);
    if (frame) {
      this.#draw(frame);
      this.time = frame.timestamp / 1e6;
      frame.close();
    }
    this.#syncSound();
    if (this.line.failed && !this.reported) {
      this.reported = true;
      this.onError?.(this.line.failed);
    }
    return this.time;
  }

  get lead() { return this.live - this.at; }
  get nominalLead() { return LEAD; }
  /** Video time of the newest picture the analysis can have seen. */
  get newest() { return this.live; }
  /** The player is showing something else than the drive, or nothing new. */
  get waiting() { return this.held && !this.paused; }
  /** Everything the player had to show has been shown here too. */
  get ended() { return this.racing && this.scoutEnded && this.at >= this.live - NEWEST - 0.1; }
  get scoutEnded() { return this.remote.isEnded(); }
  /** Position in the video, which is `lead` behind that of the player. */
  get position() { return Math.max(0, this.remote.currentTime() - this.lead); }
  /** s of video after the picture on screen. */
  get left() { return this.remote.duration() > 0 ? this.remote.duration() - this.position : Infinity; }

  setRate(r) { this.rate = r; }

  // ───────────────────────────── sound ─────────────────────────────

  #setupSound() {
    const [track] = this.stream.getAudioTracks();
    // Shared without sound, or the browser cannot silence the other tab: then the sound stays there.
    if (!track || track.getSettings().suppressLocalAudioPlayback === false) return;
    this.audio = new AudioContext();
    const input = this.audio.createMediaStreamSource(new MediaStream([track]));
    this.delayNode = new DelayNode(this.audio, { maxDelayTime: 30, delayTime: LEAD });
    this.gain = new GainNode(this.audio, { gain: 0 });
    input.connect(this.delayNode).connect(this.gain).connect(this.audio.destination);
  }

  /** Browsers start sound only after a key press or click in this window. */
  unlockAudio() {
    if (this.audio?.state === 'suspended' && !this.paused) this.audio.resume();
  }

  /** The sound of the picture on screen was recorded `lead` ago, plus the holds in between. */
  #syncSound() {
    if (!this.delayNode) return;
    let delay = Math.max(0, this.#liveNow() - this.at);
    while (this.holds.length && this.holds[0].t <= this.at) this.holds.shift();
    for (const h of this.holds) delay += h.extra;
    if (this.held && this.lag !== null) delay += Math.max(0, performance.now() / 1000 - this.lag - this.zero - this.live - this.asleep);
    const change = Math.abs(delay - (this.soundDelay ?? -1));
    if (change < 0.02) return;
    const now = this.audio.currentTime;
    const p = this.delayNode.delayTime;
    if (change > 0.25) p.cancelScheduledValues(now).setValueAtTime(delay, now);
    else p.linearRampToValueAtTime(delay, now + 0.12);
    this.soundDelay = delay;
  }

  mute(on) {
    this.isMuted = on;
    if (!this.gain) this.remote.mute(on);
    else if (this.racing) this.gain.gain.value = on ? 0 : 1;
  }

  // ───────────────────────────── pause ─────────────────────────────

  pause() {
    if (this.paused) return;
    this.paused = true;
    this.sleptAt = performance.now() / 1000;
    this.remote.pause();
    this.audio?.suspend();
  }

  resume() {
    if (!this.paused) return;
    this.paused = false;
    this.asleep += performance.now() / 1000 - this.sleptAt;
    this.remote.play();
    this.audio?.resume();
  }

  dispose() {
    this.disposed = true;
    this.reader?.cancel().catch(() => {});
    this.line.dispose();
    this.audio?.close();
    this.canvas.remove();
  }
}
