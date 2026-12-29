// Deep-learning road model in the browser: YOLOP (MIT, github.com/hustvl/YOLOP) through
// onnxruntime-web in a Web Worker (modelWorker.js). WebGPU when the browser has it, else CPU.
// Per frame it returns lane-line and drivable-area masks (320×180, 0..255) and vehicle boxes.
//
// Safety nets: GPU setup that takes too long or fails falls back to CPU (and is remembered, so the
// next visit goes straight to CPU); a run that never returns rejects so the caller can go on.

export const MASK_WIDTH = 320;
export const MASK_HEIGHT = 180;

const GPU_INIT_TIMEOUT_MS = 40000;
const CPU_INIT_TIMEOUT_MS = 90000;
const RUN_TIMEOUT_MS = 8000;
const GPU_BAD_KEY = 'ttk.webgpuFailed';

export class RoadModel {
  constructor(size = 320) {
    this.size = size;
    this.worker = null;
    this.backend = null; // 'webgpu' | 'wasm' once ready
    this.pending = null;
    this.runId = 0;
    this.lastMs = 0;
  }

  get ready() { return this.backend !== null; }
  get busy() { return this.pending !== null; }

  /** Loads runtime + weights in the worker. Resolves to the backend name. */
  init(onProgress) {
    this.initPromise ??= this.#init(onProgress).catch((error) => {
      this.initPromise = null;
      throw error;
    });
    return this.initPromise;
  }

  async #init(onProgress) {
    if ('gpu' in navigator && localStorage.getItem(GPU_BAD_KEY) !== '1') {
      try {
        this.backend = await this.#start('webgpu', GPU_INIT_TIMEOUT_MS, onProgress);
        return this.backend;
      } catch (error) {
        console.warn('[roadModel] WebGPU failed, using CPU', error);
        localStorage.setItem(GPU_BAD_KEY, '1');
        onProgress?.('fallback');
      }
    }
    this.backend = await this.#start('wasm', CPU_INIT_TIMEOUT_MS, onProgress);
    return this.backend;
  }

  #start(backend, timeoutMs, onProgress) {
    this.#stopWorker();
    const worker = new Worker(new URL('./modelWorker.js', import.meta.url), { type: 'module' });
    this.worker = worker;
    const modelUrl = new URL(`${import.meta.env.BASE_URL}models/yolop-${this.size}-${this.size}.onnx`, location.href).href;
    return new Promise((resolve, reject) => {
      const fail = (message) => {
        clearTimeout(timer);
        this.#stopWorker();
        reject(new Error(message));
      };
      const timer = setTimeout(() => fail(`${backend} took too long to get ready`), timeoutMs);
      worker.onmessage = ({ data }) => {
        if (data.type === 'progress') onProgress?.(data.message);
        else if (data.type === 'error') fail(data.message);
        else if (data.type === 'ready') {
          clearTimeout(timer);
          worker.onmessage = (e) => this.#onMessage(e.data);
          resolve(data.backend);
        }
      };
      worker.onerror = (event) => fail(event.message || 'worker error');
      worker.postMessage({ type: 'init', size: this.size, backend, modelUrl });
    });
  }

  #onMessage(msg) {
    const p = this.pending;
    if (!p || msg.id !== p.id) return;
    this.pending = null;
    clearTimeout(p.timer);
    this.lastMs = performance.now() - p.t0;
    if (msg.type === 'error') p.reject(new Error(msg.message));
    else p.resolve(msg);
  }

  /**
   * Runs the model on one VideoFrame (ownership moves to the worker).
   * Resolves to { t, lane, drive, vehicles, vehicleCount }.
   */
  run(frame, t) {
    const id = ++this.runId;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        if (this.pending?.id !== id) return;
        this.pending = null;
        reject(new Error('the road model does not answer'));
      }, RUN_TIMEOUT_MS);
      this.pending = { id, resolve, reject, timer, t0: performance.now() };
      this.worker.postMessage({ type: 'run', id, t, frame }, [frame]);
    });
  }

  #stopWorker() {
    this.worker?.terminate();
    this.worker = null;
  }

  dispose() {
    this.#stopWorker();
    if (this.pending) clearTimeout(this.pending.timer);
    this.pending = null;
    this.backend = null;
    this.initPromise = null;
  }
}

/** Lets the user retry the GPU after fixing drivers/settings. */
export function resetGpuFailure() {
  localStorage.removeItem(GPU_BAD_KEY);
}
