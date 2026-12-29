// Everything written over the race: place, score, coins, missions, boost, item, bend signs, pop-ups,
// countdown and the result. Reads the race's state; touches the page only where something changed.

import { ICONS } from './icons.js';
import { number, t } from './lang.js';

const KEYS_OFF = 'ttk.keysOff';
const PAD = { left: '◀', right: '▶', drift: 'RB', boost: 'A', item: 'X', brake: 'B' }; // names on a gamepad
const KEY = { left: '←', right: '→', drift: 'Space', boost: 'Shift', item: 'Z', brake: '↓' };
const cap = (k) => `<kbd data-key="${k}">${KEY[k]}</kbd>`;
const layout = () => `
  <div class="hud-edge" data-id="edge"></div><div class="hud-edge hit" data-id="hit"></div>
  <div class="hud-rank"><b data-id="rank">1</b><span><u data-id="rankTh"></u><i>/6</i></span></div>
  <div class="hud-order" data-id="order"></div>
  <div class="hud-time"><div class="hud-clock" data-id="clock">0:00</div><div class="hud-course"><i data-id="course"></i></div></div>
  <div class="hud-score">
    <div class="hud-points" data-id="score">0</div>
    <div class="hud-coins"><span class="icon">${ICONS.coin}</span><b data-id="coins">0</b></div>
    <div class="hud-combo" data-id="combo" hidden><b data-id="comboN"></b><span>${t('combo')}</span><em data-id="comboX"></em><i data-id="comboBar"></i></div>
  </div>
  <ul class="hud-missions" data-id="missions"></ul>
  <div class="hud-sign" data-id="sign" hidden><span class="icon">${ICONS.bend}</span><div><b data-id="signText"></b><small data-id="signSub"></small></div></div>
  <div class="hud-count" data-id="count" hidden></div>
  <div class="hud-pops" data-id="pops"></div>
  <div class="hud-wait" data-id="wait" hidden><b data-id="waitText"></b><small>${t('charge')}</small><div class="hud-charge"><i data-id="charge"></i></div></div>
  <div class="hud-item" data-id="item"><span class="icon" data-id="itemIcon"></span><small data-id="itemName"></small></div>
  <div class="hud-drive">
    <div class="hud-speed"><b data-id="speed">0</b><span>km/h</span></div>
    <div class="hud-bars"><i><u data-id="bar0"></u></i><i><u data-id="bar1"></u></i><i><u data-id="bar2"></u></i></div>
  </div>
  <div class="hud-keys" data-id="keys">
    <span class="c-steer"><i>${cap('left')}${cap('right')}</i>${t('key.steer')}</span><span class="c-drift"><i>${cap('drift')}</i>${t('key.drift')}</span><span class="c-boost"><i>${cap('boost')}</i>${t('key.boost')}</span><span class="c-item"><i>${cap('item')}</i>${t('key.item')}</span><span class="c-brake"><i>${cap('brake')}</i>${t('key.brake')}</span><span class="c-pause"><i><kbd>P</kbd></i>${t('key.pause')}</span>
  </div>`;

export class Hud {
  constructor(root) {
    this.root = root;
    root.innerHTML = layout();
    this.el = {};
    for (const n of root.querySelectorAll('[data-id]')) this.el[n.dataset.id] = n;
    this.shown = new Map(); // element → last value written
    this.pops = [];
    this.score = 0;
    this.caps = Object.fromEntries([...root.querySelectorAll('[data-key]')].map((n) => [n.dataset.key, { n, shown: '' }]));
    this.keysOff = localStorage.getItem(KEYS_OFF) === '1';
  }

  reset(race) {
    this.score = 0;
    this.el.pops.replaceChildren();
    this.pops.length = 0;
    this.el.missions.replaceChildren(...race.missions.map((m) => {
      const li = document.createElement('li');
      li.innerHTML = `<span class="tick">${ICONS.check}</span><span class="what"></span><em></em>`;
      li.querySelector('.what').textContent = t(`mission.${m.kind}`, m.need);
      return li;
    }));
    this.el.order.replaceChildren(...[...race.rivals, null].map((r) => {
      const i = document.createElement('i');
      i.style.background = r ? `#${r.color.toString(16).padStart(6, '0')}` : '#ff2f4b';
      if (!r) {
        i.className = 'me';
        i.textContent = t('me');
      }
      return i;
    }));
  }

  #text(key, value) {
    if (this.shown.get(key) === value) return;
    this.shown.set(key, value);
    this.el[key].textContent = value;
  }

  #hide(key, hidden) {
    if (this.shown.get(`${key}?`) === hidden) return;
    this.shown.set(`${key}?`, hidden);
    this.el[key].hidden = hidden;
  }

  #style(key, name, value) {
    const id = `${key}.${name}`;
    if (this.shown.get(id) === value) return;
    this.shown.set(id, value);
    this.el[key].style.setProperty(name, value);
  }

  #class(key, name, on) {
    const id = `${key}/${name}`;
    if (this.shown.get(id) === on) return;
    this.shown.set(id, on);
    this.el[key].classList.toggle(name, on);
  }

  /** @param input the Input: which keys are down, and whether a gamepad is used */
  update(race, rate, dt, input) {
    this.root.hidden = false;
    const { kart } = race;
    const rank = race.phase === 'finished' ? race.finalRank : race.rank;
    this.#text('rank', String(rank));
    this.#text('rankTh', t('place', rank)[0]);
    this.#class('rank', 'first', rank === 1);
    // Score counts up instead of jumping.
    this.score += (race.score - this.score) * Math.min(1, 9 * dt);
    if (race.score - this.score < 1) this.score = race.score;
    this.#text('score', number(this.score));
    this.#text('coins', String(race.coins));
    const left = race.phase === 'countdown' ? race.lengthSec : race.timeLeft;
    this.#text('clock', `${Math.floor(left / 60)}:${String(Math.floor(left % 60)).padStart(2, '0')}`);
    this.#style('course', 'width', `${(100 * (1 - left / Math.max(1, race.endT - race.startT))).toFixed(1)}%`);
    this.#order(race);

    this.#hide('combo', race.combo < 3);
    if (race.combo >= 3) {
      this.#text('comboN', String(race.combo));
      this.#text('comboX', race.multiplier > 1 ? t('score', race.multiplier) : '');
      this.#style('comboBar', 'width', `${Math.round(Math.min(1, race.comboTime / 4) * 50) * 2}%`);
    }

    this.#text('speed', String(Math.round(race.speed * 3.6 * rate)));
    this.#class('speed', 'fast', kart.turbo > 0);
    for (let i = 0; i < 3; i++) {
      const v = Math.max(0, Math.min(1, kart.bars - i));
      this.#style(`bar${i}`, 'width', `${Math.round(v * 50) * 2}%`);
      this.#class(`bar${i}`, 'full', v >= 1);
    }

    this.#item(kart);
    this.#missions(race);
    this.#sign(race);
    this.#countdown(race);
    this.#wait(race);
    for (const e of race.events) this.#event(e, race);
    this.#keys(race, input);
    this.#edge(kart);
    this.root.classList.toggle('done', race.phase === 'finished');
  }

  #order(race) {
    // Dots on a line: who is how far in front or behind.
    const dots = this.el.order.children;
    for (let i = 0; i < dots.length; i++) {
      const gap = i < race.rivals.length ? race.rivals[i].gap : 0;
      const x = Math.round(50 + 46 * Math.tanh(gap / 32));
      if (dots[i].x === x) continue;
      dots[i].x = x;
      dots[i].style.left = `${x}%`;
    }
  }

  #item(kart) {
    let show = kart.item;
    if (kart.roulette > 0) show = ['turbo', 'magnet', 'shield', 'rocket'][Math.floor(kart.roulette * 14) % 4];
    const key = `${show}${kart.roulette > 0}`;
    if (this.shown.get('itemKey') !== key) {
      this.shown.set('itemKey', key);
      this.el.itemIcon.innerHTML = ICONS[show || 'box'];
      this.el.itemName.textContent = kart.item && kart.roulette <= 0 ? t(`items.${kart.item}`) : '';
    }
    this.#class('item', 'rolling', kart.roulette > 0);
    this.#class('item', 'ready', !!kart.item && kart.roulette <= 0);
  }

  #missions(race) {
    const rows = this.el.missions.children;
    for (let i = 0; i < race.missions.length; i++) {
      const m = race.missions[i];
      const text = m.done ? t('done') : `${Math.floor(m.have)}/${m.need}`;
      const id = `m${i}`;
      if (this.shown.get(id) === text) continue;
      this.shown.set(id, text);
      rows[i].querySelector('em').textContent = text;
      rows[i].classList.toggle('done', m.done);
    }
  }

  #sign(race) {
    const b = race.nextBend;
    const { kart } = race;
    const on = !!b && race.phase !== 'finished' && !race.wait;
    this.#hide('sign', !on);
    if (!on) return;
    this.#class('sign', 'left', b.dir < 0);
    this.#class('sign', 'now', b.now);
    this.#text('signText', kart.drift === b.dir && race.zone === b.dir ? t('bendGood') : b.now ? t('bendNow') : t('bendAhead', Math.round(b.distance / 5) * 5, b.dir < 0));
    this.#text('signSub', b.sharp ? t('bendSharp') : t('bend'));
  }

  #countdown(race) {
    const c = race.clock;
    const text = race.phase === 'countdown' ? String(Math.min(3, Math.ceil(-c))) : c < 0.9 && race.phase === 'run' ? t('start') : '';
    this.#hide('count', !text);
    if (text && this.shown.get('count') !== text) {
      this.#text('count', text);
      const n = this.el.count;
      n.classList.toggle('go', text === t('start'));
      n.style.animation = 'none';
      void n.offsetWidth; // restart the pop animation
      n.style.animation = '';
    }
  }

  #wait(race) {
    const w = race.wait;
    this.#hide('wait', !w || w.time < 0.5 || race.phase !== 'run');
    if (!w) return;
    this.#text('waitText', w.startsIn === null ? t('light') : w.startsIn > 0.3 ? t('startsIn', Math.ceil(w.startsIn)) : t('start'));
    this.#style('charge', 'width', `${Math.round(w.charge * 50) * 2}%`);
  }

  #event(e, race) {
    switch (e.type) {
      case 'driftLevel': this.pop(t('spark')[e.level], `drift${e.level}`); break;
      case 'driftBoost': this.pop(t('drifted')[e.level], `drift${e.level}`); break;
      case 'turbo': if (e.why === 'rocketStart') this.pop(t('rocketStart'), 'big'); else if (e.why === 'bar') this.pop(t('boost'), 'cool'); else if (e.why === 'pad') this.pop(t('pad'), 'cool'); break;
      case 'empty': this.pop(t('empty'), 'dim'); break;
      case 'line': this.pop(t('line'), 'gold'); break;
      case 'gem': this.pop(t('gem'), 'gold'); break;
      case 'gotItem': this.pop(t('itemGot', t(`items.${e.item}`)), 'cool'); break;
      case 'overtake': this.pop(t(e.over ? 'passOver' : 'pass'), 'cool'); break;
      case 'nearMiss': this.pop(t(e.over ? 'nearOver' : 'near'), 'big'); break;
      case 'crash': this.pop(t('crash'), 'bad'); if (e.lost) this.pop(t('lost', e.lost), 'dim'); this.#flash(); break;
      case 'shield': this.pop(t('shielded'), 'cool'); break;
      case 'smash': this.pop(t('smash'), 'cool'); break;
      case 'rocketHit': this.pop(t('rocketHit', t(`rivals.${e.rival.name}`)), 'big'); break;
      case 'gotPlace': this.pop(t('placeSay', race.rank), 'cool'); break;
      case 'mission': this.pop(t('missionDone', t(`mission.${e.mission.kind}`, e.mission.need)), 'big'); break;
      case 'warp': this.pop(t('warp'), 'cool'); break;
      case 'finish': this.pop(t('finish'), 'big'); break;
      default:
    }
  }

  /** Short message in the middle of the screen. */
  pop(text, style = '') {
    const box = this.el.pops;
    const n = document.createElement('div');
    n.className = style;
    n.textContent = text;
    n.addEventListener('animationend', () => n.remove());
    box.append(n);
    while (box.children.length > 3) box.firstChild.remove();
  }

  /** The keys, always in sight: down = pressed, need = the one that helps right now. */
  #keys(race, input) {
    this.#class('keys', 'gone', this.keysOff);
    if (this.keysOff) return;
    const { kart, nextBend: b } = race;
    const running = race.phase === 'run' && kart.hit <= 0;
    const names = input.device === 'pad' ? PAD : KEY;
    const bend = running && !race.wait && b?.now && !kart.drift ? b.dir : 0;
    for (const k in this.caps) {
      const need = k === 'drift' ? bend !== 0 : k === 'left' ? bend < 0 : k === 'right' ? bend > 0
        : k === 'boost' ? running && (!!race.wait || (kart.bars >= 1 && kart.turbo <= 0)) : k === 'item' ? running && !!kart.item && kart.roulette <= 0 : false;
      const c = this.caps[k];
      const state = `${names[k]}|${input.lit[k] ? 'down' : need ? 'need' : ''}`;
      if (c.shown === state) continue;
      c.shown = state;
      c.n.textContent = names[k];
      c.n.className = state.split('|')[1];
    }
  }

  /** H shows or hides the keys, also for the next race. */
  toggleKeys() {
    this.keysOff = !this.keysOff;
    localStorage.setItem(KEYS_OFF, this.keysOff ? '1' : '0');
  }

  /** The rim of the screen glows in the colour of what is at work. */
  #edge(kart) {
    const kind = kart.turbo > 0 ? 'turbo' : kart.shield > 0 ? 'shield' : kart.magnet > 0 ? 'magnet' : '';
    if (this.shown.get('edge') === kind) return;
    this.shown.set('edge', kind);
    this.el.edge.className = `hud-edge ${kind}`;
  }

  #flash() {
    this.el.hit.getAnimations().forEach((a) => a.cancel());
    this.el.hit.animate([{ opacity: 1 }, { opacity: 0.55, offset: 0.35 }, { opacity: 0 }], { duration: 650, easing: 'ease-out' });
  }

  hide() { this.root.hidden = true; }
}
