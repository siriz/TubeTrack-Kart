// Decides what lies on the track: coins, gems, obstacles, item boxes, boost pads, ramps. It works
// ahead of the car, as far as the road is known, so everything comes out of the distance, and it
// thinks in seconds, so a fast motorway and a slow street feel equally busy and equally fair.

export const KINDS = ['coin', 'gem', 'box', 'cone', 'barrier', 'barrel', 'pad', 'ramp'];
const MAX_ITEMS = 220;
const HAZARD = new Set(['cone', 'barrier', 'barrel']);

export class Director {
  constructor(random = Math.random) {
    this.random = random;
    this.items = Array.from({ length: MAX_ITEMS }, () => ({ active: false, kind: 'coin', s: 0, u: 0, y: 0, line: 0, taken: false, phase: 0, fly: 0, age: 0 }));
    this.reset(0);
  }

  reset(s) {
    for (const it of this.items) it.active = false;
    this.cursor = s; // everything up to here is filled
    this.lastHazard = s;
    this.lastKinds = [];
    this.lineId = 0;
    this.lines = new Map(); // coin rows: { total, got }
    this.level = 0; // 0..1, rises during the race
    this.count = 0;
  }

  #put(kind, s, u, y = 0, line = 0) {
    for (const it of this.items) {
      if (it.active) continue;
      it.active = true;
      it.taken = false;
      it.kind = kind;
      it.s = s;
      it.u = u;
      it.y = y;
      it.line = line;
      it.phase = s * 0.7;
      it.fly = 0; // −1 or 1: hit by the kart, flying off to that side
      it.age = 0; // s since then
      return it;
    }
    return null;
  }

  /** Drops what lies behind and fills the road up to sEnd. speedAt(s) in m/s, side(s) → {min,max} for the kart. */
  update(sCam, sEnd, speedAt, course) {
    for (const it of this.items) if (it.active && it.s < sCam + 1) it.active = false;
    if (this.cursor < sCam + 12) this.cursor = sCam + 12;
    this.fairFrom = sCam + Math.max(26, 2 * speedAt(sCam)); // no obstacle may appear closer than this
    let guard = 0;
    while (guard++ < 6) {
      const v = speedAt(this.cursor);
      if (v < 2.5) return; // standing: nothing new until the road goes on
      const pace = Math.max(7, v);
      const need = 1.5 * pace;
      if (this.cursor + need > sEnd) return;
      this.cursor += this.#pattern(this.cursor, pace, course) + (0.55 - 0.2 * this.level + 0.35 * this.random()) * pace;
    }
  }

  #pattern(s, v, course) {
    const p = (this.place ??= {});
    course.at(s, 0, p);
    const min = -p.left + 0.75;
    const max = p.right - 0.75;
    const width = max - min;
    const bend = Math.abs(p.k) > 1 / 220 ? Math.sign(p.k) : 0;
    const r = this.random;
    const options = [
      ['line', 3], ['wave', width > 2.2 ? 2.2 : 0.6], ['split', 1.6 + 1.4 * this.level], ['slalom', width > 2 ? 1.3 + 1.6 * this.level : 0.5],
      ['boxes', 1.5], ['pad', bend ? 0.5 : 1.2], ['jump', bend || v < 8 ? 0 : 0.9], ['corner', bend ? 6 : 0], ['wall', width > 4 ? 0.8 + 1.4 * this.level : 0], ['gem', 0.8],
    ];
    let total = 0;
    for (const o of options) {
      if (this.lastKinds.includes(o[0])) o[1] *= 0.25;
      total += o[1];
    }
    let pick = r() * total;
    let kind = 'line';
    for (const [name, w] of options) { pick -= w; if (pick <= 0) { kind = name; break; } }
    this.lastKinds.push(kind);
    if (this.lastKinds.length > 2) this.lastKinds.shift();
    const at = (k) => min + k * width; // 0 = left edge, 1 = right edge
    const line = ++this.lineId;
    const gap = Math.max(2.3, 0.12 * v); // between coins
    const row = (n, f, y = null) => {
      this.lines.set(line, { total: n, got: 0 });
      if (this.lines.size > 40) this.lines.delete(this.lines.keys().next().value);
      for (let i = 0; i < n; i++) this.#put('coin', s + i * gap, f(i / Math.max(1, n - 1)), y ? y(i / Math.max(1, n - 1)) : 0, line);
      return n * gap;
    };
    switch (kind) {
      case 'wave': {
        const a = r();
        const dir = r() < 0.5 ? -1 : 1;
        return row(9, (q) => at(0.5 + 0.42 * dir * Math.sin(q * Math.PI * 1.6 + a)));
      }
      case 'corner': {
        // Along the inside of the bend: the line a drift follows.
        const inside = bend > 0 ? 0.88 : 0.12;
        const n = 10;
        const len = row(n, (q) => at(0.5 + (inside - 0.5) * Math.sin(Math.min(1, q * 1.4) * Math.PI * 0.5)));
        if (this.random() < 0.35 + 0.4 * this.level) this.#hazard('cone', s + len * 0.55, at(bend > 0 ? 0.08 : 0.92), v);
        return len;
      }
      case 'split': {
        const c = 0.3 + 0.4 * r();
        this.#hazard(r() < 0.5 ? 'barrier' : 'barrel', s + 0.35 * v, at(c), v);
        const side = c > 0.5 ? 0.04 : 0.96;
        return Math.max(row(6, () => at(side)), 0.6 * v);
      }
      case 'slalom': {
        const n = 3;
        const step = Math.max(9, 0.62 * v);
        let left = r() < 0.5;
        for (let i = 0; i < n; i++, left = !left) {
          this.#hazard('cone', s + i * step, at(left ? 0.2 : 0.8), v, true);
          this.#put('coin', s + i * step, at(left ? 0.82 : 0.18), 0, line);
        }
        this.lines.set(line, { total: n, got: 0 });
        return n * step;
      }
      case 'wall': {
        // Cones across the road with one opening.
        const open = Math.floor(r() * 3) / 2; // 0, .5, 1
        const at0 = s + 0.25 * v;
        for (let u = min - 0.2; u <= max + 0.2; u += 0.95) if (Math.abs(u - at(open)) > 1.25) this.#hazard('cone', at0, u, v, true);
        this.lines.set(line, { total: 5, got: 0 });
        for (let i = -2; i <= 2; i++) this.#put('coin', at0 + i * gap, at(open), 0, line);
        return 0.6 * v;
      }
      case 'boxes': {
        const n = Math.max(2, Math.min(4, Math.floor(width / 1.7) + 1));
        for (let i = 0; i < n; i++) this.#put('box', s + 3, at(n === 1 ? 0.5 : i / (n - 1)));
        return 6;
      }
      case 'pad': {
        const u = at(0.15 + 0.7 * r());
        this.#put('pad', s + 2, u);
        this.lines.set(line, { total: 6, got: 0 });
        for (let i = 0; i < 6; i++) this.#put('coin', s + 9 + i * gap * 1.25, u, 0, line);
        return 9 + 7.5 * gap;
      }
      case 'jump': {
        const u = at(0.25 + 0.5 * r());
        this.#put('ramp', s + 2, u);
        const len = 1.0 * v;
        this.lines.set(line, { total: 6, got: 0 });
        for (let i = 0; i < 6; i++) { const q = (i + 0.5) / 6; this.#put('coin', s + 3.5 + q * len, u, 0.4 + 6.2 * q * (1 - q), line); }
        this.#hazard('barrier', s + 3 + 0.5 * len, u, v, true);
        return len + 6;
      }
      case 'gem': {
        const u = at(r() < 0.5 ? 0.06 : 0.94);
        this.#put('gem', s + 2, u);
        this.#hazard('cone', s + 2, u + (u > at(0.5) ? -1.35 : 1.35), v, true);
        return 0.35 * v;
      }
      default: {
        const a = 0.1 + 0.8 * r();
        return row(7, () => at(a));
      }
    }
  }

  /** An obstacle, unless the last one is so close that dodging both would be luck. */
  #hazard(kind, s, u, v, group = false) {
    if (s < this.fairFrom || (!group && s - this.lastHazard < 0.9 * v)) return;
    this.#put(kind, s, u);
    this.lastHazard = s;
  }

  isHazard(kind) { return HAZARD.has(kind); }
}
