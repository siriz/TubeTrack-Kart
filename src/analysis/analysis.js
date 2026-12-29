// Runs the two analysis workers on the look-ahead frames and collects their answers in a Timeline:
//   motion worker – how the camera car moves, calibration, scene cuts (about 12 times per second),
//   road model    – lanes, road surface, vehicles (as often as the GPU/CPU manages).
// Frames come in with their video time, so it does not matter which worker answers first.

import { RoadModel } from './roadModel.js';
import { Timeline } from './timeline.js';

const MOTION_STEP = 0.078; // s of video between motion frames
const MODEL_STEP = 0.095;
const IN_FLIGHT = 6; // frames on their way to the motion worker
const BEHIND = 12; // frames waiting there: a slow computer measures every other frame
const FULL = 90;

export class Analysis {
  constructor(model = new RoadModel(320)) {
    this.model = model;
    this.timeline = new Timeline();
    this.motion = new Worker(new URL('./motionWorker.js', import.meta.url), { type: 'module' });
    this.motion.onmessage = ({ data }) => this.#onMotion(data);
    this.motion.onerror = (e) => console.error('[analysis] motion worker', e.message);
    this.stats = { motionMs: 0, modelMs: 0, motionHz: 0, modelHz: 0, modelErrors: 0 };
    this.onCalibration = null; // (c) called with every new calibration
    this.onProgress = null; // (0..1) while calibrating
    this.modelOff = false;
    this.restart();
  }

  /** New video or a jump in it. cam: known calibration of this video, or null. */
  restart(cam = null) {
    this.timeline.reset();
    this.inFlight = 0;
    this.waiting = 0;
    this.lastMotionT = -1;
    this.lastModelT = -1;
    this.progress = 0;
    this.epoch = (this.epoch ?? 0) + 1;
    this.motion.postMessage({ type: 'restart', cam });
    if (cam) this.timeline.setCalibration(cam);
  }

  get calibrated() { return this.timeline.cal !== null; }

  /** The player pointed at the vanishing point: use it from now on, keep refining around it. */
  setCamera(cam) {
    this.motion.postMessage({ type: 'camera', cam });
    this.timeline.setCalibration(cam);
  }

  /** True when a frame at time t would be used; saves making copies nobody wants. */
  wants(t) {
    return this.#wantsMotion(t) || this.#wantsModel(t);
  }

  #wantsMotion(t) {
    if (this.inFlight >= IN_FLIGHT || this.waiting > FULL) return false;
    const step = this.waiting > BEHIND && this.calibrated ? 2 * MOTION_STEP : MOTION_STEP;
    return t < this.lastMotionT || t - this.lastMotionT >= step;
  }

  #wantsModel(t) { return this.model.ready && !this.modelOff && !this.model.busy && (t < this.lastModelT || t - this.lastModelT >= MODEL_STEP); }

  /** Feeds one look-ahead VideoFrame. The caller keeps ownership and closes it. */
  push(frame, t) {
    if (this.#wantsModel(t)) {
      this.lastModelT = t;
      this.#runModel(frame.clone(), t);
    }
    if (this.#wantsMotion(t)) {
      this.lastMotionT = t;
      this.inFlight++;
      const copy = frame.clone();
      this.motion.postMessage({ type: 'frame', frame: copy, t }, [copy]);
    }
  }

  async #runModel(frame, t) {
    const epoch = this.epoch;
    try {
      const r = await this.model.run(frame, t);
      if (epoch !== this.epoch) return;
      this.stats.modelMs += 0.2 * (this.model.lastMs - this.stats.modelMs);
      this.#count('modelHz');
      // The motion worker wants to know what is road and what is a car.
      this.motion.postMessage({ type: 'scene', drive: r.drive, boxes: r.vehicles, count: r.vehicleCount });
      this.timeline.addScene(t, r.lane, r.drive, r.vehicles, r.vehicleCount);
      this.stats.modelErrors = 0;
    } catch (error) {
      console.warn('[analysis] road model', error);
      if (++this.stats.modelErrors >= 4) this.modelOff = true; // the course still works from motion alone
    }
  }

  #onMotion(m) {
    const tl = this.timeline;
    if (m.type === 'motion') tl.addMotion(m);
    else if (m.type === 'cut') tl.addCut(m);
    else if (m.type === 'redo') tl.redo(m.from);
    else if (m.type === 'calibration') {
      tl.setCalibration(m);
      this.progress = 1;
      this.onCalibration?.(m);
    } else if (m.type === 'progress') {
      this.progress = Math.min(0.95, m.steps / (m.need * 1.4));
      this.onProgress?.(this.progress);
    } else if (m.type === 'taken') this.inFlight = Math.max(0, this.inFlight - 1);
    else if (m.type === 'measured') {
      this.waiting = m.waiting;
      this.stats.motionMs += 0.1 * (m.ms - this.stats.motionMs);
      this.#count('motionHz');
    }
  }

  /** Answers per second, from the average time between two of them. */
  #count(key) {
    const now = performance.now();
    const c = ((this.counters ??= {})[key] ??= { last: now, gap: 0 });
    const gap = now - c.last;
    c.last = now;
    if (gap <= 0 || gap > 3000) return;
    c.gap = c.gap ? c.gap + 0.05 * (gap - c.gap) : gap;
    this.stats[key] = 1000 / c.gap;
  }

  dispose() {
    this.motion.terminate();
    this.epoch++;
  }
}
