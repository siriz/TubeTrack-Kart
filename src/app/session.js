// One sitting with one video: get ready, read the road, race, show the result, race on.
// The main page uses it for local files, the game window (play.html) for YouTube.

import { Analysis } from '../analysis/analysis.js';
import { RoadModel } from '../analysis/roadModel.js';
import { Course } from '../game/course.js';
import { Race } from '../game/race.js';
import { RaceScene } from '../game/scene.js';
import { loadModels } from '../game/assets.js';
import { Hud } from '../ui/hud.js';
import { Input } from '../ui/input.js';
import { Sound } from '../ui/sound.js';
import { DebugView } from '../ui/debugView.js';
import { ICONS } from '../ui/icons.js';
import { controls, moreKeys } from '../ui/guide.js';
import { lang, number, t } from '../ui/lang.js';
import { saveScore } from './videos.js';

const TURBO_RATE = 1.25;
const ENOUGH = 20; // s of video for another race
const HELP_AFTER = 45; // s of reading the road without a result
const STUCK_AFTER = 25000; // ms without a playing video
const BEHIND = 0.8; // s the analysis may be behind the newest picture when the race starts
const BEHIND_MAX = 8; // s to wait for that: a slow computer never gets there

export class Session {
  /**
   * @param root empty element that fills the window
   * @param opts { title, videoKey, lengthSec, onExit(), onNote(did, data) }: onNote counts races (visits/visits.js)
   */
  constructor(root, { title = '', videoKey = '', lengthSec = 180, onExit, onNote }) {
    this.root = root;
    this.title = title;
    this.videoKey = videoKey;
    this.lengthSec = lengthSec;
    this.onExit = onExit;
    this.onNote = onNote;
    this.state = 'load'; // load → measure → race → (result) …
    this.paused = false;
    root.innerHTML = `
      <div class="stage">
        <div class="picture"></div>
        <canvas class="layer scene"></canvas>
        <canvas class="layer debug" hidden></canvas>
        <div class="layer hud" hidden></div>
        <div class="layer cover" data-id="cover"><div class="card"><h2 class="ribbon" data-id="coverTitle">${t('prepare')}</h2><p data-id="coverText"></p><div class="meter" data-id="coverMeter"><i data-id="meter"><span class="icon">${ICONS.kart}</span></i></div><p class="small" data-id="coverSmall"></p><div data-id="coverKeys">${controls()}</div><div class="buttons" data-id="coverButtons" hidden><button class="primary" data-do="resume">${t('resume')}</button><button data-do="menu">${t('toMenu')}</button></div><div data-id="coverMore" hidden>${moreKeys()}</div></div></div>
        <div class="layer result" data-id="result" hidden></div>
        <div class="corner" data-id="corner"></div>
      </div>`;
    this.el = {};
    for (const n of root.querySelectorAll('[data-id]')) this.el[n.dataset.id] ??= n;
    this.stage = root.querySelector('.stage');
    this.picture = root.querySelector('.picture');
    this.canvas = root.querySelector('canvas.scene');
    this.hud = new Hud(root.querySelector('.hud'));
    this.debug = new DebugView(root.querySelector('canvas.debug'));
    this.el.cover.querySelector('[data-do=resume]').addEventListener('click', () => this.pause(false));
    this.el.cover.querySelector('[data-do=menu]').addEventListener('click', () => this.exit());
    this.debug.canvas.addEventListener('click', this.#pickVanishingPoint);
    this.input = new Input((code) => this.#key(code));
    this.sound = new Sound();
    this.muted = !this.sound.on;
    this.unlock = () => {
      this.sound.unlock();
      this.source?.unlockAudio?.();
    };
    addEventListener('keydown', this.unlock);
    addEventListener('pointerdown', this.unlock);
    document.addEventListener('visibilitychange', this.#hidden);
    this.fps = 60;
    this.pose = { nod: 0 };
    this.info = [];
  }

  // ───────────────────────────── getting ready ─────────────────────────────

  /** Loads models and the road AI. The source is attached afterwards, when everything can start at once. */
  async prepare() {
    this.#cover(t('prepare'), t('loadModels'), 0.1);
    this.roadModel = new RoadModel(320);
    const [models, backend] = await Promise.all([
      loadModels(),
      this.roadModel.init((message) => this.#cover(t('prepare'), t(`load.${message}`), 0.45)).catch((error) => {
        console.warn('[session] no road AI', error);
        return null;
      }),
    ]);
    if (this.closed) return;
    this.scene = new RaceScene(this.canvas);
    await this.scene.attachModels(models);
    if (this.closed) return this.scene.dispose();
    this.analysis = new Analysis(this.roadModel);
    if (!backend) this.analysis.modelOff = true;
    this.course = new Course();
    this.resize = new ResizeObserver(() => this.scene.setSize(this.stage.clientWidth, this.stage.clientHeight));
    this.resize.observe(this.stage);
    this.scene.setSize(this.stage.clientWidth, this.stage.clientHeight);
    this.#cover(t('prepare'), t('almost'), 0.9);
    await this.scene.warmUp();
  }

  /** @param source LocalSource or ShiftSource, already loaded. The drive starts here. */
  async run(source) {
    this.source = source;
    source.onFrame = (frame, t) => this.analysis.push(frame, t);
    source.wants = (t) => this.analysis.wants(t);
    source.onLost = () => this.fail(t('shareEnded'));
    source.onError = (e) => this.fail(e.message);
    source.mute(this.muted);
    this.state = 'measure';
    this.measureFrom = performance.now();
    this.#cover(t('reading'), '', 0);
    this.stage.classList.add('reading');
    await source.scoutAhead();
    this.last = performance.now();
    this.raf = requestAnimationFrame(this.#frame);
  }

  #frame = (now) => {
    if (this.closed) return;
    this.raf = requestAnimationFrame(this.#frame);
    const real = (now - this.last) / 1000;
    this.last = now;
    if (real > 0) this.fps += 0.05 * (1 / real - this.fps);
    if (this.paused) return;
    if (this.state === 'start') return; // the picture jumps to the starting point
    const dt = Math.min(0.12, real);
    const at = this.source.tick(Math.min(1, real));
    const tl = this.analysis.timeline;
    if (this.state === 'measure') {
      this.#measure(tl);
      if (this.debug.on) this.debug.draw(tl, null, null, at, this.#describe(tl), true);
      return;
    }
    const { race, source } = this;
    tl.settle(at + 0.2);
    if (source.scoutEnded) race.endAt(tl.end - 0.25);
    race.update(dt, at, this.input.read());
    const { kart } = race;
    source.setRate(kart.hit > 0.25 ? 0.65 : kart.turbo > 0 ? TURBO_RATE : kart.braking && race.phase === 'run' ? 0.85 : 1);
    this.scene.render(race, dt);
    this.hud.update(race, source.shownRate, dt, this.input);
    this.sound.update(race);
    if (this.debug.on) this.debug.draw(tl, this.course, race.pose, at, this.#describe(tl), false);
    for (const e of race.events) {
      if (e.type !== 'finish') continue;
      this.resultAt = now + 1800;
      this.onNote?.('finish', { rank: race.finalRank, language: lang() });
    }
    if (this.resultAt && now > this.resultAt) {
      this.resultAt = 0;
      this.#result();
    }
    if (source.ended && race.phase === 'finished' && !this.over) {
      this.over = true;
      this.sound.quiet();
    }
    if (source.waiting && source.lead < 0.6) this.#corner(t('buffering'));
    if (now - (this.prunedAt ?? 0) > 5000) {
      this.prunedAt = now;
      tl.prune(at - 8);
    }
  };

  /** Waits until the course is known well enough, then starts the race. */
  #measure(tl) {
    const { source, analysis } = this;
    const lead = source.nominalLead;
    if (source.waiting) {
      this.measureFrom = performance.now();
      this.waitFrom ??= this.measureFrom;
      this.#cover(t('waiting'), t('waitingText'), 0.03,
        this.measureFrom - this.waitFrom < STUCK_AFTER ? t('waitingAd') : t('waitingLong'));
      return;
    }
    if (!analysis.calibrated) {
      const waited = (performance.now() - this.measureFrom) / 1000;
      this.#cover(t('reading'), t('readingText'), 0.05 + 0.65 * analysis.progress,
        t('readTips')[waited < 12 ? 0 : waited < HELP_AFTER ? 1 : 2]);
      return;
    }
    this.readFrom ??= performance.now();
    const have = tl.end - tl.start;
    const at = tl.end - lead + 0.15;
    const caughtUp = source.newest - tl.end < BEHIND || performance.now() - this.readFrom > BEHIND_MAX * 1000;
    const enough = have > lead + 0.4 && caughtUp;
    const moving = enough && tl.known[tl.indexAt(at)] && tl.speedAt(Math.min(tl.end - 0.3, at + 3), 0.3) > 2;
    this.#cover(t(enough && !moving ? 'soon' : 'reading'), t(enough && !moving ? 'soonText' : 'readingAhead'), 0.7 + 0.3 * Math.min(1, have / (lead + 0.4)), '');
    if (!moving && !source.scoutEnded) return;
    this.state = 'start';
    tl.settle(at);
    source.begin(at).then(() => {
      if (this.closed) return;
      this.stage.classList.remove('reading');
      this.el.cover.hidden = true;
      this.#newRace();
      this.state = 'race';
    }, (error) => this.fail(error.message));
  }

  #newRace() {
    // The start is 3 s away, and the race ends with the video at the latest.
    const lengthSec = Math.max(10, Math.min(this.lengthSec, this.source.left - 3.5));
    this.race = new Race({ timeline: this.analysis.timeline, course: this.course, lengthSec });
    this.race.start(this.source.time);
    this.hud.reset(this.race);
    this.el.result.hidden = true;
    this.over = false;
    this.onNote?.('start', { language: lang() });
  }

  // ───────────────────────────── result ─────────────────────────────

  #result() {
    const { race } = this;
    const { before: best } = saveScore(this.videoKey, race.score);
    const record = race.score > best;
    const more = this.#more;
    const box = this.el.result;
    box.innerHTML = `
      <div class="card">
        <div class="place"><b></b><span></span></div>
        <div class="stars">${[0, 1, 2].map((i) => `<i class="${i < race.stars ? 'on' : ''}">${ICONS.star}</i>`).join('')}</div>
        <div class="final"></div><p class="record"></p>
        <dl></dl><ul class="hud-missions"></ul>
        <div class="buttons">${more ? `<button class="primary" data-do="next">${t('next')} <kbd>Enter</kbd></button>` : ''}<button data-do="exit">${t('toMenu')} <kbd>Esc</kbd></button></div>
      </div>`;
    box.querySelector('.place b').textContent = race.finalRank;
    box.querySelector('.place span').textContent = t('place', race.finalRank)[0];
    box.querySelector('.card').classList.toggle('win', race.finalRank === 1);
    box.querySelector('.final').textContent = t('points', number(race.score));
    box.querySelector('.record').textContent = record ? (best ? t('recordBefore', number(best)) : t('recordFirst')) : t('recordIs', number(best));
    const dl = box.querySelector('dl');
    for (const [name, value] of [['coins', race.coins], ['passed', race.passed], ['near', race.near], ['combo', race.bestCombo], ['crashes', race.crashes]]) {
      const dt = document.createElement('dt');
      const dd = document.createElement('dd');
      dt.textContent = t(`stat.${name}`);
      dd.textContent = value;
      const cell = document.createElement('div');
      cell.append(dt, dd);
      dl.append(cell);
    }
    box.querySelector('ul').replaceChildren(...race.missions.map((m) => {
      const li = document.createElement('li');
      li.className = m.done ? 'done' : '';
      li.innerHTML = `<span class="tick">${ICONS.check}</span><span class="what"></span><em></em>`;
      li.querySelector('.what').textContent = t(`mission.${m.kind}`, m.need);
      li.querySelector('em').textContent = m.done ? '+500' : `${Math.floor(m.have)}/${m.need}`;
      return li;
    }));
    box.querySelector('[data-do=next]')?.addEventListener('click', () => this.next());
    box.querySelector('[data-do=exit]').addEventListener('click', () => this.exit());
    box.hidden = false;
  }

  /** Enough of the video is left for another race. */
  get #more() { return !this.source.scoutEnded && this.source.left > ENOUGH; }

  /** The video simply drives on: the next race starts from where it is. */
  next() {
    if (this.el.result.hidden || !this.#more) return;
    this.#newRace();
  }

  // ───────────────────────────── keys, pause, messages ─────────────────────────────

  #key(code) {
    switch (code) {
      case 'KeyP': this.pause(!this.paused); return true;
      case 'Escape':
        if (this.paused || !this.el.result.hidden || this.state !== 'race') this.exit();
        else this.pause(true);
        return true;
      case 'Enter':
        if (this.paused) this.pause(false);
        else this.next();
        return true;
      case 'KeyV': this.debug.toggle(); return true;
      case 'KeyH': this.hud.toggleKeys(); return true;
      case 'KeyM': this.mute(!this.muted); return true;
      case 'KeyF':
        if (document.fullscreenElement) document.exitFullscreen();
        else this.root.requestFullscreen?.().catch(() => {});
        return true;
      default: return false;
    }
  }

  mute(on) {
    this.muted = on;
    this.source?.mute(on);
    if (this.sound.on === on) this.sound.toggle();
    this.#corner(on ? t('soundOff') : t('soundOn'));
  }

  pause(on) {
    if (this.state !== 'race' || this.paused === on) return;
    this.paused = on;
    this.input.release();
    if (on) {
      this.source.pause();
      this.sound.quiet();
      this.#cover(t('paused'), '', null);
    } else {
      this.source.resume();
      this.el.cover.hidden = true;
      this.last = performance.now();
    }
  }

  /** Nothing is drawn while the window is out of sight, so the race waits. */
  #hidden = () => { if (document.hidden) this.pause(true); };

  /** @param progress 0..1, or null for the pause screen */
  #cover(title, text, progress, small = '') {
    const set = (k, v) => { if (this.el[k].textContent !== v) this.el[k].textContent = v; };
    this.el.cover.hidden = false;
    set('coverTitle', title);
    set('coverText', text);
    set('coverSmall', small);
    const paused = progress === null;
    this.el.coverMeter.hidden = paused;
    this.el.coverMore.hidden = !paused;
    this.el.coverButtons.hidden = !paused && this.state !== 'failed';
    this.el.coverButtons.firstElementChild.hidden = !paused;
    this.el.coverKeys.hidden = this.state === 'failed';
    if (!paused) this.el.meter.style.width = `${Math.round(progress * 100)}%`;
  }

  #corner(text) {
    this.el.corner.textContent = text;
    clearTimeout(this.cornerTimer);
    this.cornerTimer = setTimeout(() => { this.el.corner.textContent = ''; }, 1800);
  }

  /** Something went wrong that only a new start can solve. */
  fail(message) {
    this.state = 'failed';
    this.sound.quiet();
    cancelAnimationFrame(this.raf);
    this.#cover(t('failed'), message, 0);
    this.el.coverMeter.hidden = true;
  }

  // ───────────────────────────── debug view ─────────────────────────────

  #describe(tl) {
    const { analysis, source, race } = this;
    const s = analysis.stats;
    const c = tl.camAt(source.time);
    const out = this.info;
    out.length = 0;
    out.push(...t('ai', {
      backend: { webgpu: 'GPU', wasm: 'CPU' }[this.roadModel.backend], modelMs: s.modelMs.toFixed(0), modelHz: s.modelHz.toFixed(1), motionMs: s.motionMs.toFixed(0), motionHz: s.motionHz.toFixed(1), fps: this.fps.toFixed(0),
      cam: c && { x: c.vpX.toFixed(3), y: c.horizon.toFixed(3), h: c.height.toFixed(2) }, cuts: tl.cuts.reduce((n, x) => n + (x.sure ? 1 : 0), 0), progress: Math.round(analysis.progress * 100),
      lead: source.lead > 90 ? null : source.lead.toFixed(1), speed: (tl.speedAt(source.time, 0.3) * 3.6).toFixed(0), cars: race ? race.traffic.count : null,
    }));
    return out;
  }

  /** Debug view: a click says where the road vanishes, for videos the automatic cannot read. */
  #pickVanishingPoint = (e) => {
    const r = this.debug.canvas.getBoundingClientRect();
    const vpX = (e.clientX - r.left) / r.width;
    const horizon = (e.clientY - r.top) / r.height;
    if (horizon < 0.15 || horizon > 0.85) return;
    const old = this.analysis.timeline.cal;
    this.analysis.setCamera({ vpX, horizon, f: old?.f ?? 0.5 / Math.tan((80 * Math.PI) / 360), hood: old?.hood ?? 1 });
    this.#corner(t('pointSet'));
  };

  // ───────────────────────────── end ─────────────────────────────

  exit() {
    this.close();
    this.onExit?.();
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    cancelAnimationFrame(this.raf);
    removeEventListener('keydown', this.unlock);
    removeEventListener('pointerdown', this.unlock);
    document.removeEventListener('visibilitychange', this.#hidden);
    clearTimeout(this.cornerTimer);
    this.resize?.disconnect();
    this.input.dispose();
    this.sound.dispose();
    this.analysis?.dispose();
    this.roadModel?.dispose();
    this.source?.dispose();
    this.scene?.dispose();
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    this.root.replaceChildren();
  }
}
