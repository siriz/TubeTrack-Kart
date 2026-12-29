// Everything written over the race: place, score, coins, missions, boost, item, bend signs, pop-ups,
// countdown and the result. Reads the race's state; touches the page only where something changed.

import { ICONS } from './icons.js';

const DRIFT_NAMES = ['', '파란 불꽃', '주황 불꽃!', '보라 불꽃!!'];
const ITEM_NAMES = { turbo: '터보', magnet: '자석', shield: '방패', rocket: '로켓' };
const LAYOUT = `
  <div class="hud-rank"><b data-id="rank">1</b><span>위<i>/6</i></span></div>
  <div class="hud-order" data-id="order"></div>
  <div class="hud-time"><div class="hud-clock" data-id="clock">0:00</div><div class="hud-course"><i data-id="course"></i></div></div>
  <div class="hud-score">
    <div class="hud-points" data-id="score">0</div>
    <div class="hud-coins"><span class="icon">${ICONS.coin}</span><b data-id="coins">0</b></div>
    <div class="hud-combo" data-id="combo" hidden><b data-id="comboN"></b><span>콤보</span><em data-id="comboX"></em><i data-id="comboBar"></i></div>
  </div>
  <ul class="hud-missions" data-id="missions"></ul>
  <div class="hud-sign" data-id="sign" hidden><span class="icon">${ICONS.bend}</span><div><b data-id="signText"></b><small data-id="signSub"></small></div></div>
  <div class="hud-count" data-id="count" hidden></div>
  <div class="hud-pops" data-id="pops"></div>
  <div class="hud-wait" data-id="wait" hidden><b data-id="waitText"></b><small>Shift 키를 연타하면 로켓 스타트</small><div class="hud-charge"><i data-id="charge"></i></div></div>
  <div class="hud-item" data-id="item"><span class="icon" data-id="itemIcon"></span><small>Z</small></div>
  <div class="hud-drive">
    <div class="hud-speed"><b data-id="speed">0</b><span>km/h</span></div>
    <div class="hud-bars"><i><u data-id="bar0"></u></i><i><u data-id="bar1"></u></i><i><u data-id="bar2"></u></i></div>
    <small data-id="boostHint">Shift 부스트</small>
  </div>
  <div class="hud-keys" data-id="keys">
    <span><kbd>←</kbd><kbd>→</kbd> 핸들</span><span><kbd>Space</kbd>+방향 드리프트, 놓으면 가속</span><span><kbd>Shift</kbd> 부스트</span><span><kbd>Z</kbd> 아이템</span><span><kbd>P</kbd> 멈춤</span><span><kbd>H</kbd> 도움말 숨김</span>
  </div>`;

export class Hud {
  constructor(root) {
    this.root = root;
    root.innerHTML = LAYOUT;
    this.el = {};
    for (const n of root.querySelectorAll('[data-id]')) this.el[n.dataset.id] = n;
    this.shown = new Map(); // element → last value written
    this.pops = [];
    this.score = 0;
    this.keysUntil = 0;
  }

  reset(race) {
    this.score = 0;
    this.el.pops.replaceChildren();
    this.pops.length = 0;
    this.el.missions.replaceChildren(...race.missions.map((m) => {
      const li = document.createElement('li');
      li.innerHTML = `<span class="tick">${ICONS.check}</span><span class="what"></span><em></em>`;
      li.querySelector('.what').textContent = m.text;
      return li;
    }));
    this.el.order.replaceChildren(...[...race.rivals, null].map((r) => {
      const i = document.createElement('i');
      i.style.background = r ? `#${r.color.toString(16).padStart(6, '0')}` : '#ff2f4b';
      if (!r) i.className = 'me';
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

  update(race, rate, dt) {
    this.root.hidden = false;
    const { kart } = race;
    this.#text('rank', String(race.phase === 'finished' ? race.finalRank : race.rank));
    // Score counts up instead of jumping.
    this.score += (race.score - this.score) * Math.min(1, 9 * dt);
    if (race.score - this.score < 1) this.score = race.score;
    this.#text('score', Math.floor(this.score).toLocaleString('ko-KR'));
    this.#text('coins', String(race.coins));
    const left = race.phase === 'countdown' ? race.lengthSec : race.timeLeft;
    this.#text('clock', `${Math.floor(left / 60)}:${String(Math.floor(left % 60)).padStart(2, '0')}`);
    this.#style('course', 'width', `${(100 * (1 - left / Math.max(1, race.endT - race.startT))).toFixed(1)}%`);
    this.#order(race);

    this.#hide('combo', race.combo < 3);
    if (race.combo >= 3) {
      this.#text('comboN', String(race.combo));
      this.#text('comboX', race.multiplier > 1 ? `점수 ×${race.multiplier}` : '');
      this.#style('comboBar', 'width', `${Math.round(Math.min(1, race.comboTime / 4) * 50) * 2}%`);
    }

    this.#text('speed', String(Math.round(race.speed * 3.6 * rate)));
    this.#class('speed', 'fast', kart.turbo > 0);
    for (let i = 0; i < 3; i++) {
      const v = Math.max(0, Math.min(1, kart.bars - i));
      this.#style(`bar${i}`, 'width', `${Math.round(v * 50) * 2}%`);
      this.#class(`bar${i}`, 'full', v >= 1);
    }
    this.#class('boostHint', 'ready', kart.bars >= 1);

    this.#item(kart);
    this.#missions(race);
    this.#sign(race);
    this.#countdown(race);
    this.#wait(race);
    for (const e of race.events) this.#event(e, race);
    this.keysUntil -= dt;
    this.#class('keys', 'gone', this.keysUntil <= 0);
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
      this.el.itemIcon.innerHTML = show ? ICONS[show] : '';
      this.el.item.title = kart.item ? ITEM_NAMES[kart.item] : '';
    }
    this.#class('item', 'ready', !!kart.item && kart.roulette <= 0);
  }

  #missions(race) {
    const rows = this.el.missions.children;
    for (let i = 0; i < race.missions.length; i++) {
      const m = race.missions[i];
      const text = m.done ? '완료' : `${Math.floor(m.have)}/${m.need}`;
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
    this.#text('signText', kart.drift === b.dir && race.zone === b.dir ? '드리프트 점수!' : b.now ? (b.dir < 0 ? '← + Space' : '→ + Space') : `${Math.round(b.distance / 5) * 5}m 앞 ${b.dir < 0 ? '왼쪽' : '오른쪽'}`);
    this.#text('signSub', b.sharp ? '급커브 드리프트 구간' : '드리프트 구간');
  }

  #countdown(race) {
    const c = race.clock;
    const text = race.phase === 'countdown' ? String(Math.min(3, Math.ceil(-c))) : c < 0.9 && race.phase === 'run' ? '출발!' : '';
    this.#hide('count', !text);
    if (text && this.shown.get('count') !== text) {
      this.#text('count', text);
      const n = this.el.count;
      n.classList.toggle('go', text === '출발!');
      n.style.animation = 'none';
      void n.offsetWidth; // restart the pop animation
      n.style.animation = '';
    }
  }

  #wait(race) {
    const w = race.wait;
    this.#hide('wait', !w || w.time < 0.5 || race.phase !== 'run');
    if (!w) return;
    this.#text('waitText', w.startsIn === null ? '신호 대기' : w.startsIn > 0.3 ? `${Math.ceil(w.startsIn)}초 뒤 출발!` : '출발!');
    this.#style('charge', 'width', `${Math.round(w.charge * 50) * 2}%`);
  }

  #event(e, race) {
    switch (e.type) {
      case 'driftLevel': this.pop(DRIFT_NAMES[e.level], `drift${e.level}`); break;
      case 'driftBoost': this.pop(['', '드리프트 가속', '좋은 드리프트!', '완벽한 드리프트!'][e.level], `drift${e.level}`); break;
      case 'turbo': if (e.why === 'rocketStart') this.pop('로켓 스타트!', 'big'); else if (e.why === 'bar') this.pop('부스트!', 'cool'); else if (e.why === 'pad') this.pop('가속 발판', 'cool'); break;
      case 'empty': this.pop('부스트 부족', 'dim'); break;
      case 'line': this.pop('코인 줄 완성! +50', 'gold'); break;
      case 'gem': this.pop('젬! 코인 +5', 'gold'); break;
      case 'gotItem': this.pop(`${ITEM_NAMES[e.item]} (Z)`, 'cool'); break;
      case 'overtake': this.pop(e.over ? '진짜 차를 뛰어넘었다!' : '진짜 차 추월!', 'cool'); break;
      case 'nearMiss': this.pop(e.over ? '뛰어넘기 묘기!' : '아슬아슬 추월!!', 'big'); break;
      case 'crash': this.pop(e.lost ? `꽝! 코인 -${e.lost}` : '꽝!', 'bad'); break;
      case 'shield': this.pop('방패가 막았다!', 'cool'); break;
      case 'smash': this.pop('뚫고 지나감!', 'cool'); break;
      case 'rocketHit': this.pop(`${e.rival.name} 명중!`, 'big'); break;
      case 'gotPlace': this.pop(`${race.rank}위로!`, 'cool'); break;
      case 'mission': this.pop(`미션 완료: ${e.mission.text} +500`, 'big'); break;
      case 'warp': this.pop('새로운 길로!', 'cool'); break;
      case 'finish': this.pop('도착!', 'big'); break;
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

  /** Shows the key help for some seconds (H switches it). */
  showKeys(seconds) { this.keysUntil = seconds; }
  toggleKeys() { this.keysUntil = this.keysUntil > 0 ? 0 : 1e9; }

  hide() { this.root.hidden = true; }
}
