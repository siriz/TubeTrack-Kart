// All sounds are made here with Web Audio; there are no sound files.

const NOTE = (n) => 440 * 2 ** (n / 12);

export class Sound {
  constructor() {
    this.on = localStorage.getItem('ttk.sound') !== 'off';
    this.ctx = null;
  }

  /** Browsers allow sound only after a key press or a click. */
  unlock() {
    if (!this.ctx) this.#build();
    if (this.ctx.state === 'suspended') this.ctx.resume();
  }

  toggle() {
    this.on = !this.on;
    localStorage.setItem('ttk.sound', this.on ? 'on' : 'off');
    if (this.master) this.master.gain.setTargetAtTime(this.on ? 0.55 : 0, this.ctx.currentTime, 0.03);
    return this.on;
  }

  #build() {
    const ctx = (this.ctx = new AudioContext({ latencyHint: 'interactive' }));
    this.master = new GainNode(ctx, { gain: this.on ? 0.55 : 0 });
    this.master.connect(new DynamicsCompressorNode(ctx, { threshold: -16, ratio: 5 })).connect(ctx.destination);
    const len = ctx.sampleRate;
    this.noise = new AudioBuffer({ length: len, sampleRate: ctx.sampleRate });
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    // Engine: two detuned saws through a low-pass filter.
    this.engine = new GainNode(ctx, { gain: 0 });
    this.engineTone = new BiquadFilterNode(ctx, { type: 'lowpass', frequency: 500, Q: 2 });
    this.engineOsc = [new OscillatorNode(ctx, { type: 'sawtooth', frequency: 60 }), new OscillatorNode(ctx, { type: 'square', frequency: 30 })];
    for (const o of this.engineOsc) {
      o.connect(this.engineTone);
      o.start();
    }
    this.engineTone.connect(this.engine).connect(this.master);
    // Tyres: looped noise, opened while drifting.
    this.tyre = new GainNode(ctx, { gain: 0 });
    this.tyreTone = new BiquadFilterNode(ctx, { type: 'bandpass', frequency: 1500, Q: 1.6 });
    const loop = new AudioBufferSourceNode(ctx, { buffer: this.noise, loop: true });
    loop.connect(this.tyreTone).connect(this.tyre).connect(this.master);
    loop.start();
  }

  #tone(freq, at, len, { type = 'triangle', gain = 0.2, to = freq, attack = 0.005 } = {}) {
    const { ctx } = this;
    const t = ctx.currentTime + at;
    const o = new OscillatorNode(ctx, { type, frequency: freq });
    const g = new GainNode(ctx, { gain: 0 });
    o.frequency.setValueAtTime(freq, t);
    if (to !== freq) o.frequency.exponentialRampToValueAtTime(to, t + len);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(gain, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0008, t + len);
    o.connect(g).connect(this.master);
    o.start(t);
    o.stop(t + len + 0.02);
  }

  #hiss(at, len, { from = 800, to = 800, gain = 0.25, q = 0.8, type = 'bandpass' } = {}) {
    const { ctx } = this;
    const t = ctx.currentTime + at;
    const s = new AudioBufferSourceNode(ctx, { buffer: this.noise, loop: true });
    const f = new BiquadFilterNode(ctx, { type, frequency: from, Q: q });
    const g = new GainNode(ctx, { gain: 0 });
    f.frequency.setValueAtTime(from, t);
    f.frequency.exponentialRampToValueAtTime(to, t + len);
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0008, t + len);
    s.connect(f).connect(g).connect(this.master);
    s.start(t, Math.random() * 0.5);
    s.stop(t + len + 0.02);
  }

  /** Once per frame: engine and tyres follow the kart, events get their sound. */
  update(race) {
    if (!this.ctx || this.ctx.state !== 'running') return;
    const { kart } = race;
    const now = this.ctx.currentTime;
    const v = race.wait ? 0 : race.speed;
    const boost = kart.turbo > 0 ? 1 : 0;
    const f = 48 + 3.4 * Math.min(40, v) + 55 * boost + (kart.air ? 25 : 0) - (kart.braking ? 14 : 0);
    this.engineOsc[0].frequency.setTargetAtTime(f, now, 0.07);
    this.engineOsc[1].frequency.setTargetAtTime(f / 2, now, 0.07);
    this.engineTone.frequency.setTargetAtTime(320 + 9 * f * (0.6 + 0.6 * boost), now, 0.08);
    this.engine.gain.setTargetAtTime(kart.hit > 0 ? 0.02 : 0.055 + 0.03 * boost, now, 0.08);
    this.tyreTone.frequency.setTargetAtTime(1100 + 500 * kart.driftLevel, now, 0.05);
    this.tyre.gain.setTargetAtTime(kart.drift && !kart.air ? 0.1 : kart.rumble ? 0.06 : 0, now, 0.04);
    if (race.phase === 'countdown') {
      const n = Math.ceil(-race.clock);
      if (n !== this.count && n > 0 && n <= 3) this.#tone(NOTE(0), 0, 0.22, { type: 'square', gain: 0.14 });
      this.count = n;
    }
    for (const e of race.events) this.#event(e, race);
  }

  #event(e, race) {
    switch (e.type) {
      case 'go': this.#tone(NOTE(12), 0, 0.6, { type: 'square', gain: 0.17 }); break;
      case 'coin': {
        const n = 12 + [0, 2, 4, 7, 9, 12, 14, 16][Math.min(7, Math.floor(e.n / 3) % 8)];
        this.#tone(NOTE(n), 0, 0.09, { type: 'square', gain: 0.075 });
        this.#tone(NOTE(n + 7), 0.06, 0.18, { type: 'square', gain: 0.075 });
        break;
      }
      case 'line': [19, 24, 28].forEach((n, i) => this.#tone(NOTE(n), i * 0.05, 0.2, { gain: 0.13 })); break;
      case 'gem': [12, 16, 19, 24, 28].forEach((n, i) => this.#tone(NOTE(n), i * 0.055, 0.3, { gain: 0.14 })); break;
      case 'box': [0, 5, 9, 12, 5, 9, 12, 17].forEach((n, i) => this.#tone(NOTE(n + 7), i * 0.1, 0.08, { type: 'square', gain: 0.05 })); break;
      case 'gotItem': [12, 19].forEach((n, i) => this.#tone(NOTE(n), i * 0.07, 0.22, { gain: 0.18 })); break;
      case 'hop': this.#tone(220, 0, 0.12, { to: 420, gain: 0.1 }); break;
      case 'driftLevel': this.#tone(NOTE(5 + 5 * e.level), 0, 0.2, { type: 'square', gain: 0.09, to: NOTE(12 + 5 * e.level) }); break;
      case 'turbo':
        this.#hiss(0, 0.75, { from: 500, to: 3800, gain: 0.3 });
        this.#tone(130, 0, 0.5, { type: 'sawtooth', to: 420, gain: 0.12 });
        break;
      case 'empty': this.#tone(150, 0, 0.1, { type: 'square', gain: 0.05, to: 110 }); break;
      case 'jump': this.#tone(260, 0, 0.45, { to: 780, gain: 0.16 }); break;
      case 'land': this.#hiss(0, 0.16, { from: 260, to: 120, gain: 0.5, type: 'lowpass' }); break;
      case 'smash': this.#hiss(0, 0.2, { from: 1600, to: 500, gain: 0.4 }); break;
      case 'crash':
        this.#hiss(0, 0.5, { from: 900, to: 90, gain: 0.75, type: 'lowpass' });
        this.#tone(190, 0, 0.45, { type: 'sawtooth', to: 45, gain: 0.25 });
        break;
      case 'shield': [24, 19, 12].forEach((n, i) => this.#tone(NOTE(n), i * 0.05, 0.25, { type: 'sine', gain: 0.16 })); break;
      case 'use': this.#tone(NOTE(7), 0, 0.2, { to: NOTE(19), gain: 0.14 }); break;
      case 'overtake': this.#hiss(0, 0.35, { from: 1800, to: 500, gain: 0.22 }); break;
      case 'nearMiss':
        this.#hiss(0, 0.4, { from: 2600, to: 420, gain: 0.35 });
        [19, 24].forEach((n, i) => this.#tone(NOTE(n), 0.08 + i * 0.07, 0.2, { gain: 0.14 }));
        break;
      case 'charge': this.#tone(200 + 500 * e.charge, 0, 0.09, { type: 'square', gain: 0.08 }); break;
      case 'bump': this.#hiss(0, 0.12, { from: 500, to: 200, gain: 0.4, type: 'lowpass' }); break;
      case 'rocketHit': this.#hiss(0, 0.6, { from: 1400, to: 80, gain: 0.7, type: 'lowpass' }); break;
      case 'gotPlace': [14, 21].forEach((n, i) => this.#tone(NOTE(n), i * 0.08, 0.2, { gain: 0.14 })); break;
      case 'lostPlace': [9, 4].forEach((n, i) => this.#tone(NOTE(n), i * 0.08, 0.2, { gain: 0.1 })); break;
      case 'mission': [12, 16, 19, 24].forEach((n, i) => this.#tone(NOTE(n), i * 0.09, 0.35, { type: 'square', gain: 0.1 })); break;
      case 'warp':
        this.#hiss(0, 0.9, { from: 300, to: 5200, gain: 0.35 });
        this.#tone(NOTE(-5), 0, 0.8, { type: 'sine', to: NOTE(19), gain: 0.14 });
        break;
      case 'finish': {
        const tune = race.finalRank === 1 ? [12, 12, 12, 16, 19, 24] : race.finalRank <= 3 ? [12, 16, 19, 16] : [9, 7, 4];
        tune.forEach((n, i) => this.#tone(NOTE(n), i * 0.14, i === tune.length - 1 ? 0.8 : 0.2, { type: 'square', gain: 0.12 }));
        break;
      }
      default:
    }
  }

  /** Engine off while paused or in the menu. */
  quiet() {
    if (!this.ctx) return;
    this.engine.gain.setTargetAtTime(0, this.ctx.currentTime, 0.04);
    this.tyre.gain.setTargetAtTime(0, this.ctx.currentTime, 0.04);
  }

  dispose() {
    this.ctx?.close();
    this.ctx = null;
  }
}
