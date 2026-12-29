// Real vehicles in the video as things on the track: where they are at the moment shown on screen.
// Boxes come from the road model a few times per second and are known ahead of time, so they can be
// smoothed over past *and* future samples; no guessing and no lag.

const CAR_WIDTH = 1.85;
const CAR_LENGTH = 4.4;
const MAX_CARS = 14;

export class Traffic {
  constructor() {
    /** Vehicles right now; `count` entries are valid. */
    this.cars = Array.from({ length: MAX_CARS }, () => ({
      id: 0, s: 0, u: 0, z: 0, width: 2, speed: 0, solid: false,
      x1: 0, y1: 0, x2: 0, y2: 0, // box on the picture, 0..1
    }));
    this.count = 0;
    this.pos = { s: 0, u: 0 };
  }

  update(tl, course, pose, t) {
    this.count = 0;
    const cal = tl.camAt(t);
    if (!cal || !course.count) return;
    const horizon = cal.horizon + pose.nod;
    const h = cal.height;
    const aspect = 16 / 9;
    const sin = Math.sin(pose.th);
    const cos = Math.cos(pose.th);
    for (const v of tl.tracks) {
      const n = v.t.length;
      if (n < 4 || t < v.t[0] - 0.02 || t > v.t[n - 1] + 0.12 || this.count >= MAX_CARS) continue;
      if (v.smoothed !== n) smooth(v);
      let i = v.at ?? 0;
      if (i >= n - 1 || v.t[i] > t) i = 0;
      while (i < n - 2 && v.t[i + 1] <= t) i++;
      v.at = i;
      const k = Math.max(0, Math.min(1.5, (t - v.t[i]) / Math.max(1e-3, v.t[i + 1] - v.t[i])));
      const mix = (a) => a[i] + k * (a[i + 1] - a[i]);
      const car = this.cars[this.count];
      car.x1 = mix(v.sx1);
      car.y1 = mix(v.sy1);
      car.x2 = mix(v.sx2);
      car.y2 = mix(v.sy2);
      const gy = (car.y2 - horizon) / aspect; // share of the picture width
      if (gy < 0.004) continue;
      const z = (cal.f * h) / gy;
      if (z > 95) continue;
      const w = ((car.x2 - car.x1) * z) / cal.f;
      // Seen from behind and beside, a box covers the tail and one flank; the tail is on the outside.
      let cx = (car.x1 + car.x2) / 2;
      const half = (CAR_WIDTH / 2 / z) * cal.f;
      if (car.x1 < 0.015) cx = car.x2 - half;
      else if (car.x2 > 0.985) cx = car.x1 + half;
      else if (w > 2.4) cx = cx < cal.vpX ? car.x1 + half * 1.1 : car.x2 - half * 1.1;
      const x = ((cx - cal.vpX) * z) / cal.f;
      const wx = pose.x + x * cos + z * sin;
      const wz = pose.z - x * sin + z * cos;
      course.locate(wx, wz, pose.s + z, this.pos);
      // Own speed along the road, from the change of the distance.
      const a = Math.max(0, i - 2);
      const b = Math.min(n - 1, i + 3);
      const za = (cal.f * h * aspect) / Math.max(0.006, v.sy2[a] - horizon);
      const zb = (cal.f * h * aspect) / Math.max(0.006, v.sy2[b] - horizon);
      car.id = v.id;
      car.track = v;
      car.z = z;
      car.s = this.pos.s;
      car.u = this.pos.u;
      car.width = Math.max(1.6, Math.min(2.6, w > 2.4 ? CAR_WIDTH : w));
      car.speed = pose.speed + (zb - za) / Math.max(0.05, v.t[b] - v.t[a]);
      car.length = CAR_LENGTH;
      this.count++;
    }
  }
}

/** Triangular smoothing over ±3 samples (about ±0.3 s), written next to the raw boxes. */
function smooth(v) {
  const n = v.t.length;
  for (const [src, dst] of [['x1', 'sx1'], ['y1', 'sy1'], ['x2', 'sx2'], ['y2', 'sy2']]) {
    const a = v[src];
    const out = (v[dst] ??= []);
    for (let i = 0; i < n; i++) {
      let s = 0;
      let w = 0;
      const r = Math.min(3, i, n - 1 - i); // symmetric, so motion is not delayed at the ends
      for (let j = i - r; j <= i + r; j++) {
        const g = r + 1 - Math.abs(j - i);
        s += g * a[j];
        w += g;
      }
      out[i] = s / w;
    }
  }
  v.smoothed = n;
}
