// "What does the AI see?": lays the analysis over the picture at the moment it belongs to.
//   green = road, blue = lane lines, orange boxes = vehicles, yellow cross = horizon and
//   vanishing point, white line = path the car is going to drive.
// The analysis runs ahead of the picture, so its results wait here until their picture is shown.

const W = 320;
const H = 180;
const KEEP = 70;

export class DebugView {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.mask = document.createElement('canvas');
    this.mask.width = W;
    this.mask.height = H;
    this.maskCtx = this.mask.getContext('2d');
    this.pixels = this.maskCtx.createImageData(W, H);
    this.looks = [];
    this.on = false;
    this.node = {};
  }

  toggle(on = !this.on) {
    this.on = on;
    this.canvas.hidden = !on;
    if (!on) this.looks.length = 0;
    return on;
  }

  /** @param info text lines, @param t video time of the picture on screen */
  draw(tl, course, pose, t, info, live) {
    if (!this.on) return;
    const look = tl.lastLook;
    if (look && look !== this.newest) {
      this.newest = look;
      this.looks.push(look);
      if (this.looks.length > KEEP) this.looks.shift();
    }
    let current = null;
    if (live) current = look;
    else {
      while (this.looks.length > 1 && this.looks[1].t <= t + 0.02) this.looks.shift();
      if (this.looks[0] && Math.abs(this.looks[0].t - t) < 0.8) current = this.looks[0];
    }
    const c = this.canvas;
    const w = Math.min(1280, c.clientWidth || 1280);
    const h = Math.round((w * 9) / 16);
    if (c.width !== w || c.height !== h) {
      c.width = w;
      c.height = h;
    }
    const g = this.ctx;
    g.clearRect(0, 0, w, h);
    if (current) this.#scene(g, w, h, current);
    const cal = tl.camAt(live ? Infinity : t);
    if (cal) this.#camera(g, w, h, cal, pose);
    if (cal && course?.count && !live) this.#path(g, w, h, cal, course, pose);
    this.#text(g, w, h, info);
  }

  #scene(g, w, h, { lane, drive, boxes, count }) {
    const px = this.pixels.data;
    for (let i = 0, j = 0; i < W * H; i++, j += 4) {
      const l = lane[i] > 128;
      const d = drive[i] > 128;
      px[j] = l ? 60 : 40;
      px[j + 1] = l ? 150 : 230;
      px[j + 2] = l ? 255 : 90;
      px[j + 3] = l ? 210 : d ? 78 : 0;
    }
    this.maskCtx.putImageData(this.pixels, 0, 0);
    g.imageSmoothingEnabled = true;
    g.drawImage(this.mask, 0, 0, w, h);
    g.lineWidth = Math.max(1.5, w / 640);
    g.strokeStyle = '#ff9d2e';
    for (let k = 0; k < count; k++) {
      const o = k * 5;
      g.strokeRect(boxes[o] * w, boxes[o + 1] * h, (boxes[o + 2] - boxes[o]) * w, (boxes[o + 3] - boxes[o + 1]) * h);
    }
  }

  #camera(g, w, h, cal, pose) {
    const x = cal.vpX * w;
    const y = (cal.horizon + (pose?.nod ?? 0)) * h;
    g.strokeStyle = '#ffe23d';
    g.lineWidth = Math.max(1, w / 900);
    g.setLineDash([w / 80, w / 130]);
    g.beginPath();
    g.moveTo(0, y);
    g.lineTo(w, y);
    g.stroke();
    g.setLineDash([]);
    g.beginPath();
    g.arc(x, y, w / 110, 0, 7);
    g.moveTo(x - w / 60, y);
    g.lineTo(x + w / 60, y);
    g.moveTo(x, y - w / 60);
    g.lineTo(x, y + w / 60);
    g.stroke();
    if (cal.hood < 0.995) {
      g.strokeStyle = 'rgba(255,90,90,.8)';
      g.beginPath();
      g.moveTo(0, cal.hood * h);
      g.lineTo(w, cal.hood * h);
      g.stroke();
    }
  }

  #path(g, w, h, cal, course, pose) {
    const sin = Math.sin(pose.th);
    const cos = Math.cos(pose.th);
    const f = cal.f;
    const line = (u, color) => {
      g.strokeStyle = color;
      g.beginPath();
      let pen = false;
      for (let s = pose.s + 3; s < Math.min(course.end, pose.s + 110); s += 1.5) {
        const n = course.at(s, 0, this.node);
        course.at(s, u === 0 ? 0 : u < 0 ? -n.left : n.right, n);
        const dx = n.x - pose.x;
        const dz = n.z - pose.z;
        const z = dx * sin + dz * cos;
        const x = dx * cos - dz * sin;
        if (z < 1.5) { pen = false; continue; }
        const px = (cal.vpX + (f * x) / z) * w;
        const py = (cal.horizon + pose.nod + (f * (16 / 9) * cal.height) / z) * h;
        if (pen) g.lineTo(px, py); else g.moveTo(px, py);
        pen = true;
      }
      g.stroke();
    };
    g.lineWidth = Math.max(1.5, w / 500);
    line(0, '#ffffff');
    line(-1, 'rgba(255,255,255,.55)');
    line(1, 'rgba(255,255,255,.55)');
  }

  #text(g, w, h, info) {
    const size = Math.max(11, Math.round(w / 82));
    g.font = `600 ${size}px ui-monospace, Consolas, monospace`;
    const width = Math.max(...info.map((s) => g.measureText(s).width)) + size * 1.4;
    const x = w / 2 - width / 2;
    const y = h * 0.905 - (info.length + 0.7) * size * 1.35; // above the key help
    g.fillStyle = 'rgba(8,10,18,.78)';
    g.fillRect(x, y, width, (info.length + 0.7) * size * 1.35);
    g.fillStyle = '#d9f2ff';
    info.forEach((s, i) => g.fillText(s, x + size * 0.7, y + (i + 1) * size * 1.35));
  }
}
