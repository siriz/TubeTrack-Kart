// The race itself: kart, rivals, what happens when things meet, score. No drawing and no DOM here:
// the scene, the HUD and the sound read the state and the events of each frame.
//
// The camera car drives along the course; the kart is a few metres in front of it. A place on the
// track is (s, u), see course.js. Speeds are the real ones measured in the video.

import { Director } from './director.js';
import { Traffic } from './traffic.js';

export const KART_HALF_WIDTH = 0.6;
export const KART_LENGTH = 1.8;
const D_BASE = 6.8; // m in front of the camera
const D_BOOST = 10.5;
const D_BRAKE = 5.2;
const D_HIT = 5.0;
const STEER_SPEED = 5.6; // m/s sideways
const GRAVITY = 15;
const BOOST_BARS = 3;
const DRIFT_LEVELS = [0.55, 1.25, 2.1]; // s of good drifting for blue, orange, violet sparks
const DRIFT_TURBO = [0.8, 1.4, 2.1]; // s of turbo they give
export const ZONE_BEND = 1 / 170; // 1/m: bends sharper than this are drift zones
// Names and missions are keys of ui/lang.js. No rival is red or yellow: those are the player's colours.
export const RIVALS = [
  { name: 'bolt', color: 0x2f7bff },
  { name: 'acorn', color: 0xff8a10 },
  { name: 'mint', color: 0x18c99a },
  { name: 'plum', color: 0x9a4dff },
  { name: 'peach', color: 0xff7ac0 },
];
export const ITEMS = ['turbo', 'magnet', 'shield', 'rocket'];

export class Race {
  /** @param opts { timeline, course, random, lengthSec } */
  constructor({ timeline, course, random = Math.random, lengthSec = 180 }) {
    this.tl = timeline;
    this.course = course;
    this.random = random;
    this.lengthSec = lengthSec;
    this.director = new Director(random);
    this.traffic = new Traffic();
    this.pose = { x: 0, z: 0, th: 0, s: 0, nod: 0, speed: 0, stopped: false, scene: 0 };
    this.place = {};
    this.loc = { s: 0, u: 0 };
    this.events = []; // { type, … } of this frame; cleared at the start of update()
    this.kart = {
      s: 0, u: 0, y: 0, d: D_BASE, vu: 0, vy: 0, vd: 0, yaw: 0, roll: 0, spin: 0,
      drift: 0, driftGood: 0, driftLevel: 0, turbo: 0, hit: 0, safe: 0, air: false,
      shield: 0, magnet: 0, item: null, roulette: 0, bars: 1, wind: 0, rumble: false,
    };
    this.score = 0;
    this.coins = 0;
    this.combo = 0;
    this.bestCombo = 0;
    this.comboTime = 0;
    this.passed = 0; // real vehicles overtaken
    this.near = 0;
    this.crashes = 0;
    this.maxLevelDrifts = 0;
    this.cleanTime = 0;
    this.bestClean = 0;
    this.phase = 'countdown'; // countdown → run → finished
    this.clock = -3;
    this.speed = 0;
    this.gateS = Infinity; // finish line
    this.zone = null; // drift zone under the kart
    this.bendSign = { dir: 0, distance: 0, now: false, sharp: false };
    this.wait = null; // standing at a light: { charge, startsIn }
    this.seen = new Map(); // vehicle id → last side of the kart (+1 ahead, −1 behind)
    this.rivals = RIVALS.map((r, i) => ({ ...r, gap: 5 + 4.2 * i, u: 0, goal: 0, pace: 0, paceGoal: 0, timer: 0, out: 0, y: 0, yaw: 0, s: 0, shown: false }));
    this.missions = pickMissions(random);
  }

  get multiplier() { return Math.min(4, 1 + Math.floor(this.combo / 12) * 0.5); }
  get rank() { return 1 + this.rivals.reduce((n, r) => n + (r.gap > 0 ? 1 : 0), 0); }
  get timeLeft() { return Math.max(0, this.endT - this.t); }

  /** @param t video time shown when the race starts rolling */
  start(t) {
    this.t = t;
    this.startT = t + 3; // rolling start: the gate is where the car will be in 3 s
    this.endT = this.startT + this.lengthSec;
    this.tl.pose(t, this.pose);
    this.course.build(this.tl, this.pose.s);
    this.startS = Math.max(this.pose.s + 16, this.sAtTime(this.startT));
    this.director.reset(this.startS + 18);
    this.kart.s = this.pose.s + this.kart.d;
    for (const [i, r] of this.rivals.entries()) r.u = r.goal = i % 2 ? 0.9 : -0.9;
  }

  sAtTime(t) {
    const tl = this.tl;
    if (t >= tl.end) return tl.s[tl.s.length - 1] + (t - tl.end) * Math.max(4, tl.speedAt(tl.end, 0.5));
    const i = tl.indexAt(t);
    const j = Math.min(i + 1, tl.t.length - 1);
    const span = tl.t[j] - tl.t[i];
    return tl.s[i] + (span > 1e-6 ? ((t - tl.t[i]) / span) * (tl.s[j] - tl.s[i]) : 0);
  }

  /** Speed of the camera car when it will pass distance s. */
  speedAtS = (s) => {
    const tl = this.tl;
    if (s >= tl.s[tl.s.length - 1]) return tl.speedAt(tl.end, 0.4);
    return tl.speedAt(tl.timeAt(s), 0.3);
  };

  /**
   * One animation frame.
   * @param t video time on screen, dt seconds of real time
   * @param input { steer −1..1, drift, boost, brake, item } (boost and item: pressed this frame)
   */
  update(dt, t, input) {
    this.events.length = 0;
    const { tl, course, pose, kart } = this;
    this.dt = dt;
    this.t = t;
    tl.pose(t, pose);
    this.speed = tl.speedAt(t, 0.25);
    if (this.builtVersion !== tl.version || Math.abs(pose.s - this.builtS) > 4) {
      course.build(tl, pose.s, 150);
      this.builtVersion = tl.version;
      this.builtS = pose.s;
    }
    this.clock = t - this.startT;
    if (this.phase === 'countdown' && this.clock >= 0) {
      this.phase = 'run';
      this.events.push({ type: 'go' });
    }
    if (pose.scene > (this.sceneNo ?? pose.scene) && tl.cuts[pose.scene - 1]?.sure) this.events.push({ type: 'warp' });
    this.sceneNo = pose.scene;
    this.traffic.update(tl, course, pose, t);
    this.#standing(dt, input);
    this.#steer(dt, input);
    this.#ahead(dt, input);
    this.#fly(dt);
    kart.sBefore = kart.s;
    kart.s = pose.s + kart.d;
    if (this.phase === 'run') {
      this.director.level = Math.min(1, this.clock / 100);
      const known = tl.s[tl.s.length - 1];
      const end = Math.min(this.gateS - 25, known + Math.min(30, 6 + 0.9 * this.speed), course.end - 4);
      this.director.update(pose.s, end, this.speedAtS, course);
      this.#touchItems();
    }
    this.#meetTraffic(dt);
    this.#rivals(dt);
    this.#zones(dt);
    this.#timers(dt);
    this.#finish();
    return this.events;
  }

  // ───────────────────────────── kart ─────────────────────────────

  #steer(dt, input) {
    const { kart, course, place } = this;
    course.at(kart.s, 0, place);
    const min = -place.left + KART_HALF_WIDTH;
    const max = place.right - KART_HALF_WIDTH;
    const moving = Math.min(1, this.speed / 4);
    const stunned = kart.hit > 0.35 ? 0.25 : 1;
    let want = input.steer * STEER_SPEED * (1 + Math.min(0.35, this.speed / 90)) * moving * stunned;
    if (this.phase === 'finished') want = Math.max(-2, Math.min(2, -kart.u));
    if (kart.drift) {
      // A drift pulls to its side; steering tightens or opens it.
      const along = input.steer * kart.drift;
      want = kart.drift * STEER_SPEED * (along > 0 ? 1.15 : along < 0 ? -0.35 : 0.3) * moving;
    }
    const rate = Math.abs(want) > Math.abs(kart.vu) || want * kart.vu < 0 ? 30 : 24;
    const dv = want - kart.vu;
    kart.vu += Math.sign(dv) * Math.min(Math.abs(dv), rate * dt);
    kart.u += kart.vu * dt;
    // The kerb holds the kart on the track; no other force ever moves it sideways.
    kart.rumble = false;
    const soft = 0.35;
    if (kart.u < min - soft || kart.u > max + soft) {
      kart.u = Math.max(min - soft, Math.min(max + soft, kart.u));
      kart.vu = 0;
    }
    if (kart.u < min || kart.u > max) {
      const edge = kart.u < min ? min : max;
      if (!kart.air) {
        kart.rumble = this.speed > 3;
        kart.u += (edge - kart.u) * Math.min(1, 5 * dt);
      }
    }
    // Drift: hold the key while steering.
    const canDrift = !kart.air && this.speed > 3.5 && kart.hit <= 0 && this.phase !== 'finished';
    if (!kart.drift && input.drift && canDrift && Math.abs(input.steer) > 0.3) {
      kart.drift = Math.sign(input.steer);
      kart.driftGood = 0;
      kart.driftLevel = 0;
      kart.vy = 1.7;
      kart.air = true;
      kart.hop = true;
      this.events.push({ type: 'hop' });
    }
    if (kart.drift) {
      const bend = place.k * kart.drift; // > 0: into the bend
      const rateGood = bend > 1 / 400 ? 1 + Math.min(0.6, bend * 40) : bend < -1 / 300 ? 0.25 : 0.5;
      if (!kart.air) kart.driftGood += rateGood * dt;
      let level = 0;
      while (level < DRIFT_LEVELS.length && kart.driftGood >= DRIFT_LEVELS[level]) level++;
      if (level > kart.driftLevel) {
        kart.driftLevel = level;
        this.events.push({ type: 'driftLevel', level });
      }
      if (!input.drift || !(this.speed > 2.5) || kart.hit > 0) this.#releaseDrift(kart.hit <= 0);
    }
    const lean = kart.drift ? kart.drift * (0.42 + 0.12 * input.steer * kart.drift) : 0;
    const yaw = Math.atan2(kart.vu, Math.max(9, this.speed)) * 1.1 + lean;
    kart.yaw += (yaw - kart.yaw) * Math.min(1, 11 * dt);
    kart.steer = input.steer;
    kart.roll += ((-kart.vu / STEER_SPEED) * 0.07 - kart.roll) * Math.min(1, 9 * dt);
  }

  #releaseDrift(reward) {
    const { kart } = this;
    const level = kart.driftLevel;
    kart.drift = 0;
    kart.driftLevel = 0;
    if (!reward || !level) return;
    this.#turbo(DRIFT_TURBO[level - 1], 'drift');
    kart.bars = Math.min(BOOST_BARS, kart.bars + 0.12 + 0.12 * level);
    this.#points([60, 150, 300][level - 1], 2);
    if (level === 3) this.maxLevelDrifts++;
    this.events.push({ type: 'driftBoost', level });
    this.#progress('drift', level >= 2 ? 1 : 0);
  }

  #turbo(seconds, why) {
    const { kart } = this;
    kart.turbo = Math.max(kart.turbo, seconds);
    kart.turboWhy = why;
    this.events.push({ type: 'turbo', why });
  }

  /** Distance in front of the camera: boost pulls away, a crash or the brake falls back. */
  #ahead(dt, input) {
    const { kart } = this;
    if (input.boost && this.phase === 'run' && kart.hit <= 0 && !this.wait && kart.bars >= 1) {
      kart.bars -= 1;
      this.#turbo(2.2, 'bar');
    } else if (input.boost && this.phase === 'run' && !this.wait && kart.bars < 1 && kart.turbo <= 0) this.events.push({ type: 'empty' });
    if (input.item) this.#useItem();
    let want = D_BASE;
    if (kart.hit > 0) want = D_HIT;
    else if (kart.turbo > 0) want = D_BOOST;
    else if (input.brake) want = D_BRAKE;
    kart.braking = input.brake && kart.turbo <= 0;
    // Do not drive into the vehicle right in front: roll up behind it instead.
    if (kart.y < 1) {
      for (let i = 0; i < this.traffic.count; i++) {
        const c = this.traffic.cars[i];
        if (Math.abs(c.u - kart.u) > c.width / 2 + KART_HALF_WIDTH - 0.1 || kart.turbo > 0) continue;
        const room = c.s - this.pose.s - KART_LENGTH / 2 - 0.5;
        if (room > 0 && room < want) want = Math.max(3.4, room);
      }
    }
    const k = kart.hit > 0 ? 30 : 16;
    kart.vd += ((want - kart.d) * k - kart.vd * 2 * Math.sqrt(k)) * dt;
    kart.d = Math.max(3.2, Math.min(14, kart.d + kart.vd * dt));
  }

  #fly(dt) {
    const { kart } = this;
    if (!kart.air) return;
    kart.vy -= GRAVITY * dt;
    kart.y += kart.vy * dt;
    if (kart.y <= 0) {
      kart.y = 0;
      kart.air = false;
      if (kart.vy < -2.6) this.events.push({ type: 'land' });
      if (kart.jumped) {
        kart.jumped = false;
        this.#turbo(0.9, 'jump');
      }
      kart.vy = 0;
    }
  }

  // ───────────────────────────── items ─────────────────────────────

  #touchItems() {
    const { kart } = this;
    const from = Math.min(kart.sBefore, kart.s) - 0.75;
    const to = kart.s + 0.75;
    const pull = kart.magnet > 0;
    for (const it of this.director.items) {
      if (it.active && it.fly) this.#knocked(it);
      if (!it.active || it.taken) continue;
      const ds = it.s - kart.s;
      if (pull && (it.kind === 'coin' || it.kind === 'gem') && ds < 14 && ds > -2) {
        const k = Math.min(1, 7 * this.dt * (1 - Math.max(0, ds) / 16));
        it.u += (kart.u - it.u) * k;
        it.y += (kart.y - it.y) * k;
      }
      if (it.s > to || it.s < from) {
        if (it.s < from && it.line && !it.missed && (it.kind === 'coin')) it.missed = true;
        continue;
      }
      const du = Math.abs(it.u - kart.u);
      const dy = it.y - kart.y;
      switch (it.kind) {
        case 'coin':
          if (du < 0.95 && dy > -0.9 && dy < 1.3) this.#coin(it);
          break;
        case 'gem':
          if (du < 0.95 && dy > -0.9 && dy < 1.3) {
            it.taken = true;
            this.coins += 5;
            kart.bars = Math.min(BOOST_BARS, kart.bars + 0.25);
            this.#points(100, 3);
            this.events.push({ type: 'gem', item: it });
            this.#progress('coin', 5);
          }
          break;
        case 'box':
          if (du < 1.0 && dy > -1.0) {
            it.taken = true;
            this.events.push({ type: 'box', item: it });
            this.#points(20, 1);
            if (!kart.item && kart.roulette <= 0) kart.roulette = 0.9;
          }
          break;
        case 'pad':
          if (du < 1.15 && kart.y < 0.3) {
            it.taken = true;
            this.#turbo(1.6, 'pad');
            this.#points(30, 1);
          }
          break;
        case 'ramp':
          if (du < 1.3 && kart.y < 0.4) {
            it.taken = true;
            if (kart.drift) this.#releaseDrift(true);
            kart.vy = 7.6;
            kart.air = true;
            kart.jumped = true;
            this.#points(50, 1);
            this.events.push({ type: 'jump' });
          }
          break;
        default: { // cone, barrier, barrel
          const half = it.kind === 'barrier' ? 0.78 : it.kind === 'barrel' ? 0.34 : 0.2;
          const top = it.kind === 'cone' ? 0.45 : 0.75;
          if (du < half + KART_HALF_WIDTH - 0.12 && kart.y < top) {
            it.taken = true;
            it.fly = Math.sign(it.u - kart.u || 1);
            if (kart.safe > 0) break;
            if (kart.turbo > 0 && it.kind === 'cone') {
              this.#points(20, 1);
              this.events.push({ type: 'smash', item: it });
            } else this.#crash(it.kind, it);
          }
        }
      }
    }
  }

  /** What the kart hit is thrown ahead and to the side, and is gone after a second. */
  #knocked(it) {
    it.age += this.dt;
    if (it.age > 1) it.active = false;
    it.s += (this.speed + 4) * this.dt;
    it.u += it.fly * 5.5 * this.dt;
    it.y = Math.max(0, 4.6 * it.age - 6 * it.age * it.age);
  }

  #coin(it) {
    it.taken = true;
    this.coins++;
    this.kart.bars = Math.min(BOOST_BARS, this.kart.bars + 0.025);
    this.#points(10, 1);
    this.events.push({ type: 'coin', item: it, n: this.combo });
    this.#progress('coin', 1);
    const line = this.director.lines.get(it.line);
    if (line && ++line.got === line.total && line.total >= 5) {
      this.#points(50, 2);
      this.kart.bars = Math.min(BOOST_BARS, this.kart.bars + 0.1);
      this.events.push({ type: 'line' });
      this.#progress('line', 1);
    }
  }

  #useItem() {
    const { kart } = this;
    if (!kart.item || this.phase !== 'run') return;
    const item = kart.item;
    kart.item = null;
    this.events.push({ type: 'use', item });
    if (item === 'turbo') this.#turbo(2.8, 'item');
    else if (item === 'magnet') kart.magnet = 8;
    else if (item === 'shield') kart.shield = 12;
    else if (item === 'rocket') {
      // Hits the next rival in front.
      let target = null;
      for (const r of this.rivals) if (r.gap > 0 && r.gap < 90 && (!target || r.gap < target.gap)) target = r;
      this.rocket = { s: kart.s + 1.5, u: kart.u, target, life: 2.6 };
    }
  }

  /** @param side where the thing hit was: −1 left, 1 right, 0 straight ahead */
  #crash(what, it = null, side = Math.sign(it ? it.u - this.kart.u : 0)) {
    const { kart } = this;
    if (kart.safe > 0) return;
    if (kart.shield > 0) {
      kart.shield = 0;
      kart.safe = 1;
      this.events.push({ type: 'shield', side });
      return;
    }
    if (kart.drift) this.#releaseDrift(false);
    kart.hit = what === 'car' ? 1.2 : 0.8;
    kart.safe = what === 'car' ? 2.4 : 1.7;
    kart.turbo = 0;
    const lost = Math.min(this.coins, what === 'car' ? 6 : 3);
    this.coins -= lost;
    this.combo = 0;
    this.crashes++;
    this.cleanTime = 0;
    this.events.push({ type: 'crash', what, lost, item: it, side });
  }

  #points(n, combo) {
    if (this.phase !== 'run') return;
    this.combo += combo;
    this.bestCombo = Math.max(this.bestCombo, this.combo);
    this.comboTime = 4;
    this.score += Math.round(n * this.multiplier);
  }

  // ───────────────────────────── real traffic ─────────────────────────────

  #meetTraffic(dt) {
    const { kart, traffic, seen } = this;
    kart.wind = 0;
    for (let i = 0; i < traffic.count; i++) {
      const c = traffic.cars[i];
      const tail = c.s;
      const du = Math.abs(c.u - kart.u);
      const touch = c.width / 2 + KART_HALF_WIDTH;
      const front = kart.s + KART_LENGTH / 2;
      const back = kart.s - KART_LENGTH / 2;
      let q = seen.get(c.id);
      if (!q) seen.set(c.id, (q = { side: tail > kart.s ? 1 : -1, far: 0, near: 9, time: 0 }));
      q.time = this.t;
      if (tail - kart.s > 4) q.far = 1;
      const beside = front > tail && back < tail + c.length;
      if (beside) q.near = Math.min(q.near, du - touch);
      if (this.phase === 'run') {
        // Slipstream: close behind a real car.
        if (tail > front && tail - front < 16 && du < 1.2 && this.speed > 6) kart.wind = Math.max(kart.wind, 1 - (tail - front) / 18);
        // The car right in front of the camera car stops where it likes, and nothing can stand where the
        // camera car itself drives through: there only the player's own move (steering or boosting) counts.
        const own = Math.abs(c.u) < 1.3 || Math.abs(kart.u) < 0.35;
        const careless = !own || kart.turbo > 0 || Math.abs(kart.vu) > 1.2;
        if (beside && careless && this.speed > 2 && du < touch - 0.12 && kart.y < 1.35 && kart.safe <= 0) {
          this.#crash('car', null, Math.sign(c.u - kart.u));
          // Pushed to the side with more room.
          kart.vu = 5 * (kart.u >= c.u ? 1 : -1);
        }
        if (q.side > 0 && kart.s > tail + 0.6 && q.far) {
          q.side = -1;
          if (du < 7 && kart.hit <= 0) {
            this.passed++;
            const close = q.near < 0.75;
            this.#points(close ? 160 : 80, close ? 4 : 2);
            if (close) {
              this.near++;
              kart.bars = Math.min(BOOST_BARS, kart.bars + 0.3);
            }
            this.events.push({ type: close ? 'nearMiss' : 'overtake', over: kart.y > 1.2 });
            this.#progress('pass', 1);
            if (close) this.#progress('near', 1);
          }
        } else if (q.side < 0 && tail - kart.s > 3) q.side = 1;
      }
    }
    if (kart.wind > 0 && kart.turbo <= 0) {
      kart.bars = Math.min(BOOST_BARS, kart.bars + 0.16 * kart.wind * dt);
      this.windTime = (this.windTime ?? 0) + dt;
    }
    if (seen.size > 60) for (const [id, q] of seen) if (this.t - q.time > 5) seen.delete(id);
  }

  // ───────────────────────────── rivals ─────────────────────────────

  #rivals(dt) {
    const { kart, course, place, rivals } = this;
    if (this.wait || this.phase === 'finished') return;
    const running = this.phase === 'run';
    // How much faster or slower than the traffic the player is right now.
    const mine = running ? (kart.turbo > 0 ? 7 : 0) + (kart.hit > 0 ? -9 : 0) + (kart.braking ? -3.5 : 0) + Math.min(10, this.coins) * 0.05 + kart.wind * 1.2 : 0;
    for (const r of rivals) {
      r.timer -= dt;
      if (r.timer <= 0) {
        r.timer = 1.6 + 2.4 * this.random();
        r.paceGoal = -0.9 + 2.3 * this.random() - Math.max(-1.6, Math.min(1.9, r.gap * 0.035)); // rubber band
        course.at(kart.s + r.gap, 0, place);
        const min = -place.left + 0.7;
        const max = place.right - 0.7;
        r.goal = min + (max - min) * (0.1 + 0.8 * this.random());
      }
      r.pace += (r.paceGoal - r.pace) * Math.min(1, 1.5 * dt);
      let v = r.pace;
      if (r.out > 0) {
        r.out -= dt;
        v = -10;
      }
      // Nobody drives through the player: a rival in the way of the player, or behind, waits until it is beside.
      const inLine = Math.abs(r.u - kart.u) < 1.1 && kart.y < 0.8 && kart.turbo <= 0 && r.out <= 0;
      if (inLine && r.shown && Math.abs(r.gap) < 2.6 && Math.abs(r.gap) > 1.2 && (v - mine) * r.gap < 0) v = mine;
      const before = r.gap;
      if (running) r.gap = Math.max(-45, Math.min(110, r.gap + (v - mine) * dt));
      if (running && before > 0 !== r.gap > 0) this.events.push({ type: r.gap > 0 ? 'lostPlace' : 'gotPlace', rival: r });
      r.s = kart.s + r.gap;
      const camGap = r.s - this.pose.s;
      r.shown = camGap > 1.5 && camGap < 120;
      if (!r.shown) continue;
      course.at(r.s, 0, place);
      // Keep clear of real vehicles, of each other and of the player.
      let goal = Math.max(-place.left + 0.7, Math.min(place.right - 0.7, r.goal));
      for (let i = 0; i < this.traffic.count; i++) {
        const c = this.traffic.cars[i];
        if (c.s - r.s > -5 && c.s - r.s < 14 && Math.abs(c.u - goal) < 1.9) goal = c.u + (goal >= c.u ? 2.1 : -2.1);
      }
      for (const o of rivals) if (o !== r && o.shown && Math.abs(o.gap - r.gap) < 2.2 && Math.abs(o.u - goal) < 1.3) goal = o.u + (r.u >= o.u ? 1.4 : -1.4);
      if (Math.abs(r.gap) < 3 + 0.8 * Math.abs(v - mine) && Math.abs(goal - kart.u) < 1.6) {
        // Past on the side where it already is; it changes sides only for more room and never when beside.
        const side = r.u >= kart.u ? 1 : -1;
        const right = place.right - kart.u;
        const left = kart.u + place.left;
        const room = side > 0 ? right : left;
        goal = kart.u + 1.6 * (Math.abs(r.gap) < 1.9 || room > 1.6 || room >= Math.max(left, right) ? side : -side);
      }
      goal = Math.max(-place.left + 0.5, Math.min(place.right - 0.5, goal));
      const vu = Math.max(-3.4, Math.min(3.4, (goal - r.u) * 2.4));
      r.u += vu * dt;
      r.yaw += (Math.atan2(vu, Math.max(9, this.speed)) + 0.9 * Math.max(-0.35, Math.min(0.35, place.k * 14)) - r.yaw) * Math.min(1, 6 * dt);
      // Contact pushes both apart, but a player who is not steering never gets moved sideways.
      if (Math.abs(r.gap) < 1.7 && Math.abs(r.u - kart.u) < 1.15 && kart.y < 0.8 && r.out <= 0) {
        const dir = r.u >= kart.u ? 1 : -1;
        r.u += dir * 3.2 * dt;
        r.goal = r.u + dir * 1.2;
        if (Math.abs(kart.vu) > 0.5) kart.u -= dir * 1.8 * dt;
        if (!this.bumpT || this.t - this.bumpT > 0.8) {
          this.bumpT = this.t;
          this.events.push({ type: 'bump', dir });
          if (kart.turbo > 0) r.out = 0.9;
        }
      }
    }
    const k = this.rocket;
    if (k) {
      k.life -= dt;
      k.s += (Math.max(12, this.speed) + 26) * dt;
      if (k.target) {
        k.u += (k.target.u - k.u) * Math.min(1, 5 * dt);
        if (k.s >= k.target.s) {
          k.target.out = 1.8;
          this.events.push({ type: 'rocketHit', rival: k.target });
          this.#points(120, 3);
          this.rocket = null;
        }
      }
      if (k.life <= 0) this.rocket = null;
    }
  }

  // ───────────────────────────── track features ─────────────────────────────

  /** Bends are drift zones; drifting them the right way scores. */
  #zones(dt) {
    const { kart, course, place } = this;
    course.at(kart.s, 0, place);
    const bend = Math.abs(place.k) > ZONE_BEND && this.speed > 4 ? Math.sign(place.k) : 0;
    if (bend && kart.drift === bend && !kart.air) {
      this.score += Math.round(60 * dt * this.multiplier);
      this.comboTime = Math.max(this.comboTime, 1);
    }
    this.zone = bend || null;
    // For the sign: what the road does a reaction time ahead, so the second half of an S-bend is announced
    // before it begins and not while the first half still runs under the kart.
    const react = Math.max(3, 0.6 * this.speed);
    const look = Math.min(course.end - 3, this.pose.s + Math.max(25, 3.4 * this.speed));
    const sign = this.bendSign;
    sign.dir = 0;
    for (let s = kart.s + react; s < look; s += 3) {
      course.at(s, 0, place);
      if (sign.dir === 0) {
        if (Math.abs(place.k) < ZONE_BEND || place.sure < 0.6) continue;
        sign.dir = Math.sign(place.k);
        sign.distance = s - kart.s;
        sign.now = sign.distance < react + 1;
        sign.sharp = false;
      }
      if (place.k * sign.dir > 1 / 60) sign.sharp = true;
      if (sign.sharp || s - kart.s > sign.distance + 15) break;
    }
    // A drift that scores keeps its sign until the bend ends, unless the road turns the other way next.
    if (bend && kart.drift === bend && (sign.dir === 0 || (!sign.now && sign.dir === bend))) {
      sign.dir = bend;
      sign.distance = 0;
      sign.now = true;
    }
    this.nextBend = sign.dir && this.speed > 3.5 ? sign : null; // slower than that nobody can drift
  }

  /** Red light or jam: the course stands still. Tapping boost charges a rocket start. */
  #standing(dt, input) {
    const { tl, t } = this;
    if (this.speed < 0.7 && this.phase === 'run') {
      this.wait ??= { time: 0, charge: 0, startsIn: null };
      const w = this.wait;
      w.time += dt;
      if (w.time > 0.5) {
        if (input.boost) {
          w.charge = Math.min(1, w.charge + 0.12);
          this.events.push({ type: 'charge', charge: w.charge });
        }
        w.charge = Math.max(0, w.charge - 0.04 * dt);
      }
      // The analysis is ahead: it knows when the car will move off.
      w.startsIn = null;
      for (let i = tl.indexAt(t); i < tl.t.length; i++) {
        if (i > 0 && tl.s[i] - tl.s[i - 1] > 1.4 * (tl.t[i] - tl.t[i - 1])) { w.startsIn = Math.max(0, tl.t[i] - t); break; }
      }
      return;
    }
    if (this.wait) {
      const w = this.wait;
      this.wait = null;
      if (w.time > 0.8 && w.charge > 0.35) {
        this.#turbo(1 + 1.8 * w.charge, 'rocketStart');
        this.#points(Math.round(150 * w.charge), 2);
      }
    }
  }

  #timers(dt) {
    const { kart } = this;
    if (kart.turbo > 0) kart.turbo -= dt;
    if (kart.hit > 0) kart.hit -= dt;
    if (kart.safe > 0) kart.safe -= dt;
    if (kart.shield > 0) kart.shield -= dt;
    if (kart.magnet > 0) kart.magnet -= dt;
    kart.spin = kart.hit > 0 ? (kart.hit / 0.8) * Math.PI * 2 : 0;
    if (kart.roulette > 0) {
      kart.roulette -= dt;
      if (kart.roulette <= 0) {
        const pool = this.rank > 3 ? ['turbo', 'turbo', 'rocket', 'rocket', 'magnet', 'shield'] : this.rank > 1 ? ['turbo', 'rocket', 'magnet', 'shield'] : ['magnet', 'shield', 'shield', 'turbo'];
        kart.item = pool[Math.floor(this.random() * pool.length)];
        this.events.push({ type: 'gotItem', item: kart.item });
      }
    }
    if (this.phase !== 'run') return;
    if (this.comboTime > 0) {
      this.comboTime -= dt;
      if (this.comboTime <= 0) this.combo = 0;
    }
    if (!this.wait) {
      this.cleanTime += dt;
      this.bestClean = Math.max(this.bestClean, this.cleanTime);
      this.#progress('clean', this.cleanTime, true);
    }
  }

  #progress(kind, n, absolute = false) {
    for (const m of this.missions) {
      if (m.kind !== kind || m.done) continue;
      m.have = absolute ? Math.max(m.have, n) : m.have + n;
      if (m.have >= m.need) {
        m.have = m.need;
        m.done = true;
        this.score += 500;
        this.events.push({ type: 'mission', mission: m });
      }
    }
  }

  // ───────────────────────────── end ─────────────────────────────

  /** The analysis reached the end of the video: finish there. */
  endAt(t) {
    if (t < this.endT) this.endT = Math.max(this.t + 0.5, t);
  }

  #finish() {
    if (this.phase === 'finished') return;
    if (this.gateS === Infinity && this.endT <= this.tl.end + 0.4) this.gateS = Math.max(this.pose.s + 6, this.sAtTime(this.endT));
    if (this.t >= this.endT || this.kart.s >= this.gateS) {
      this.phase = 'finished';
      this.finalRank = this.rank;
      const bonus = [1500, 900, 600, 400, 200, 100][this.finalRank - 1];
      this.score += bonus;
      this.stars = this.missions.filter((m) => m.done).length;
      if (this.kart.drift) this.#releaseDrift(false);
      this.events.push({ type: 'finish', rank: this.finalRank });
    }
  }
}

function pickMissions(random) {
  const all = [
    { kind: 'coin', need: 60 },
    { kind: 'pass', need: 5 },
    { kind: 'near', need: 2 },
    { kind: 'drift', need: 3 },
    { kind: 'clean', need: 40 },
    { kind: 'line', need: 5 },
  ];
  const out = [];
  while (out.length < 3) {
    const m = all.splice(Math.floor(random() * all.length), 1)[0];
    if (m.kind === 'near' && out.some((o) => o.kind === 'pass')) continue; // not two of a kind
    if (m.kind === 'pass' && out.some((o) => o.kind === 'near')) continue;
    out.push({ ...m, have: 0, done: false });
  }
  return out;
}
