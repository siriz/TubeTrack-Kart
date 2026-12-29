// Web Worker around MotionAnalyzer: receives video frames, answers with camera motion, calibration
// and scene cuts. Protocol: see Analysis in analysis.js.

import { FramePixels } from './framePixels.js';
import { MotionAnalyzer } from './motionAnalyzer.js';

const W = 640;
const H = 360;

const pixels = new FramePixels(W, H);
const gray = new Uint8Array(W * H);
const analyzer = new MotionAnalyzer((msg) => self.postMessage(msg), { width: W, height: H });

const inPixels = (cam) => ({ foeX: cam.vpX * W, foeY: cam.horizon * H, hoodY: cam.hood * H });

// Measuring runs in small steps between the messages, so frames keep being taken in even while the
// first seconds are measured again.
const next = new MessageChannel();
let busy = false;
next.port1.onmessage = () => {
  const t0 = performance.now();
  busy = analyzer.work();
  if (busy) {
    self.postMessage({ type: 'measured', ms: performance.now() - t0, waiting: analyzer.waiting });
    next.port2.postMessage(0);
  }
};
function wake() {
  if (busy) return;
  busy = true;
  next.port2.postMessage(0);
}

async function handle(data) {
  if (data.type === 'frame') {
    try {
      await pixels.readGray(data.frame, gray);
      analyzer.enqueue(gray, data.t);
    } finally {
      data.frame.close();
      self.postMessage({ type: 'taken' });
    }
    wake();
  } else if (data.type === 'scene') {
    analyzer.setScene(data.drive, data.boxes, data.count);
  } else if (data.type === 'camera') {
    analyzer.setCamera(inPixels(data.cam));
    wake();
  } else if (data.type === 'restart') {
    analyzer.restart(data.cam ? inPixels(data.cam) : null);
  }
}

let turn = Promise.resolve(); // one after the other, in the order they were sent
self.onmessage = ({ data }) => {
  turn = turn.then(() => handle(data)).catch((error) => console.error('[motion]', error));
};
