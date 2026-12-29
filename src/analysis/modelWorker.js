// Web Worker that owns the onnxruntime-web session. Model setup (WebGPU shader compilation,
// wasm instantiation) and every inference run here, so a slow GPU driver can never freeze the page.
// Protocol: see RoadModel in roadModel.js.

import { FramePixels } from './framePixels.js';

const MEAN = [0.485, 0.456, 0.406];
const STD = [0.229, 0.224, 0.225];
const PAD = 114 / 255;
const MASK_WIDTH = 320;
const MASK_HEIGHT = 180;
const MAX_VEHICLES = 16;
const VEHICLE_STRIDE = 5; // x1, y1, x2, y2 (0..1 of the frame), score
const VEHICLE_MIN_SCORE = 0.35;

let ort = null;
let session = null;
let tensor = null;
let input = null;
let size = 320;
let frameW = 320;
let frameH = 180;
let padTop = 70;
let pixels = null;

const post = (msg, transfer) => self.postMessage(msg, transfer ?? []);

async function init({ size: s, backend, modelUrl }) {
  size = s;
  frameW = s;
  frameH = Math.round((s * 9) / 16);
  padTop = Math.floor((s - frameH) / 2);
  pixels = new FramePixels(frameW, frameH);
  post({ type: 'progress', message: '딥러닝 엔진 불러오는 중…' });
  ort = await import('onnxruntime-web/webgpu');
  // Multi-threading needs cross-origin isolation, which would break the YouTube iframe.
  ort.env.wasm.numThreads = 1;
  ort.env.logLevel = 'error';
  post({ type: 'progress', message: '차선 모델 불러오는 중…' });
  const response = await fetch(modelUrl);
  if (!response.ok) throw new Error(`모델 파일을 찾지 못했습니다 (${modelUrl})`);
  const weights = new Uint8Array(await response.arrayBuffer());
  if (backend === 'webgpu') {
    const adapter = 'gpu' in navigator ? await navigator.gpu.requestAdapter().catch(() => null) : null;
    if (!adapter) throw new Error('WebGPU를 사용할 수 없습니다');
  }
  post({ type: 'progress', message: backend === 'webgpu' ? 'GPU 가속 준비 중…' : 'CPU 모드 준비 중…' });
  session = await ort.InferenceSession.create(weights, { executionProviders: [backend], graphOptimizationLevel: 'all' });
  input = new Float32Array(3 * size * size);
  const plane = size * size;
  for (let c = 0; c < 3; c++) input.fill((PAD - MEAN[c]) / STD[c], c * plane, (c + 1) * plane);
  tensor = new ort.Tensor('float32', input, [1, 3, size, size]);
  // Warm-up: the first run compiles shaders / allocates.
  post({ type: 'progress', message: backend === 'webgpu' ? 'GPU 셰이더 준비 중…' : 'CPU 모드 준비 중…' });
  const out = await session.run({ images: tensor });
  for (const t of Object.values(out)) t.dispose?.();
  post({ type: 'ready', backend });
}

async function run({ id, frame, t }) {
  const t0 = performance.now();
  let px;
  try {
    px = await pixels.readColor(frame);
  } finally {
    frame.close();
  }
  const plane = size * size;
  const s0 = 1 / (255 * STD[0]);
  const s1 = 1 / (255 * STD[1]);
  const s2 = 1 / (255 * STD[2]);
  const o0 = MEAN[0] / STD[0];
  const o1 = MEAN[1] / STD[1];
  const o2 = MEAN[2] / STD[2];
  for (let y = 0; y < frameH; y++) {
    let j = y * frameW * 4;
    let k = (y + padTop) * size;
    for (let x = 0; x < frameW; x++, j += 4, k++) {
      input[k] = px[j] * s0 - o0;
      input[k + plane] = px[j + 1] * s1 - o1;
      input[k + 2 * plane] = px[j + 2] * s2 - o2;
    }
  }
  const out = await session.run({ images: tensor }, ['det_out', 'lane_line_seg', 'drive_area_seg']);
  const lane = new Uint8Array(MASK_WIDTH * MASK_HEIGHT);
  const drive = new Uint8Array(MASK_WIDTH * MASK_HEIGHT);
  decode(out.lane_line_seg.data, lane);
  decode(out.drive_area_seg.data, drive);
  const vehicles = new Float32Array(MAX_VEHICLES * VEHICLE_STRIDE);
  const vehicleCount = decodeVehicles(out.det_out.data, vehicles);
  for (const t of Object.values(out)) t.dispose?.();
  post({ type: 'result', id, t, lane, drive, vehicles, vehicleCount, ms: performance.now() - t0 },
    [lane.buffer, drive.buffer, vehicles.buffer]);
}

/**
 * YOLOP's detection head (one class: vehicle). Rows are cx, cy, w, h (input pixels), objectness,
 * class score. Keeps confident boxes, removes overlaps (NMS), returns normalized frame boxes.
 */
const candScore = new Float32Array(8192);
const candIndex = new Int32Array(8192);
function decodeVehicles(det, out) {
  const rows = det.length / 6;
  let n = 0;
  for (let r = 0; r < rows && n < candIndex.length; r++) {
    const s = det[r * 6 + 4] * det[r * 6 + 5];
    if (s < VEHICLE_MIN_SCORE) continue;
    candScore[n] = s;
    candIndex[n] = r;
    n++;
  }
  const order = Array.from({ length: n }, (_, i) => i).sort((a, b) => candScore[b] - candScore[a]);
  let kept = 0;
  for (const c of order) {
    if (kept >= MAX_VEHICLES) break;
    const r = candIndex[c] * 6;
    const x1 = (det[r] - det[r + 2] / 2) / frameW;
    const x2 = (det[r] + det[r + 2] / 2) / frameW;
    const y1 = (det[r + 1] - det[r + 3] / 2 - padTop) / frameH;
    const y2 = (det[r + 1] + det[r + 3] / 2 - padTop) / frameH;
    let overlap = false;
    for (let k = 0; k < kept && !overlap; k++) {
      const o = k * VEHICLE_STRIDE;
      const iw = Math.min(x2, out[o + 2]) - Math.max(x1, out[o]);
      const ih = Math.min(y2, out[o + 3]) - Math.max(y1, out[o + 1]);
      if (iw <= 0 || ih <= 0) continue;
      const inter = iw * ih;
      const union = (x2 - x1) * (y2 - y1) + (out[o + 2] - out[o]) * (out[o + 3] - out[o + 1]) - inter;
      overlap = inter / union > 0.45;
    }
    if (overlap) continue;
    const o = kept * VEHICLE_STRIDE;
    out[o] = x1; out[o + 1] = y1; out[o + 2] = x2; out[o + 3] = y2; out[o + 4] = candScore[c];
    kept++;
  }
  return kept;
}

/** Channel 1 minus channel 0 (both already sigmoid-activated) → 0..255, 128 = decision boundary. */
function decode(data, mask) {
  const plane = size * size;
  const f = size / MASK_WIDTH; // 1 for the 320 model, 2 for 640 (2×2 average)
  const inv = 1 / (f * f);
  for (let my = 0; my < MASK_HEIGHT; my++) {
    for (let mx = 0; mx < MASK_WIDTH; mx++) {
      let acc = 0;
      for (let dy = 0; dy < f; dy++) {
        const sy = my * f + dy;
        if (sy >= frameH) continue;
        let k = (sy + padTop) * size + mx * f;
        for (let dx = 0; dx < f; dx++, k++) acc += data[k + plane] - data[k];
      }
      const v = 128 + acc * inv * 400;
      mask[my * MASK_WIDTH + mx] = v < 0 ? 0 : v > 255 ? 255 : v;
    }
  }
}

self.onmessage = async (event) => {
  const msg = event.data;
  try {
    if (msg.type === 'init') await init(msg);
    else if (msg.type === 'run') await run(msg);
  } catch (error) {
    post({ type: 'error', id: msg.id, message: error?.message ?? String(error) });
  }
};
