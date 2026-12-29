// The start page: where the drive comes from. YouTube link, search, picks, videos raced before, or a file.

import { ICONS } from './icons.js';
import { parseYouTubeUrl } from '../source/youtube.js';
import { PRESETS, apiKey, bestScore, clockText, isBlocked, recentVideos, searchPage, searchYouTube, setApiKey, thumbnail } from '../app/videos.js';

const LENGTH = 'ttk.length';
const LAYOUT = `
<main class="menu">
  <header>
    <div>
      <h1>TubeTrack <em>Kart</em></h1>
      <p class="lead">주행 영상 속 도로가 그대로 레이싱 트랙이 됩니다. 영상을 하나 고르세요.</p>
    </div>
    <label class="length">한 판 길이
      <select data-id="length"><option value="120">2분</option><option value="180">3분</option><option value="300">5분</option></select>
    </label>
  </header>
  <p class="error" data-id="error" role="alert" hidden></p>
  <div class="sources">
    <section class="box">
      <h2><span class="icon">${ICONS.link}</span>YouTube 링크</h2>
      <p>주소를 붙여 넣으세요. 이 화면 아무 데나 Ctrl+V 하거나, YouTube에서 영상을 끌어다 놓아도 됩니다.</p>
      <form class="row" data-id="linkForm">
        <input type="text" data-id="link" placeholder="https://www.youtube.com/watch?v=…" aria-label="YouTube 주소" autocomplete="off" spellcheck="false" />
        <button class="primary">달리기</button>
      </form>
    </section>
    <section class="box">
      <h2><span class="icon">${ICONS.file}</span>내 동영상 파일</h2>
      <div class="drop">
        <input type="file" data-id="file" accept="video/*,.mp4,.webm,.mkv,.mov" aria-label="동영상 파일 고르기" />
        <b>파일을 고르거나 여기에 끌어다 놓기</b>
        <small>화면 공유 없이 바로 달립니다. 블랙박스 영상도 됩니다.</small>
      </div>
    </section>
  </div>
  <section class="videos">
    <div class="tabs">
      <button data-tab="picks">추천 영상</button>
      <button data-tab="recent">달려 본 영상</button>
      <button data-tab="found" hidden>검색 결과</button>
      <form class="row" data-id="searchForm">
        <input type="search" data-id="query" placeholder="YouTube에서 찾기 (예: 제주 해안도로)" aria-label="YouTube 검색어" />
        <button><span class="icon">${ICONS.search}</span>찾기</button>
      </form>
    </div>
    <div class="grid" data-id="grid"></div>
    <p class="note" data-id="note"></p>
    <form class="row key" data-id="keyForm" hidden>
      <input type="password" data-id="key" placeholder="YouTube Data API 키" aria-label="YouTube Data API 키" autocomplete="off" />
      <button>저장</button>
    </form>
  </section>
  <footer class="foot">
    <div class="keys">
      <span><kbd>←</kbd> <kbd>→</kbd> 핸들</span><span><kbd>Space</kbd> + 방향: 드리프트, 놓으면 가속</span><span><kbd>Shift</kbd> 부스트</span>
      <span><kbd>↓</kbd> 브레이크</span><span><kbd>Z</kbd> 아이템</span><span><kbd>P</kbd> 멈춤</span><span><kbd>V</kbd> AI가 본 화면</span><span><kbd>F</kbd> 전체 화면</span>
    </div>
  </footer>
</main>`;

export class Menu {
  /**
   * @param root element that fills the page
   * @param on { file(file), video({ id, title, by, at }) }
   */
  constructor(root, on) {
    this.root = root;
    this.on = on;
    root.innerHTML = LAYOUT;
    this.el = {};
    for (const n of root.querySelectorAll('[data-id]')) this.el[n.dataset.id] = n;
    this.found = null; // last search result
    const { el } = this;
    el.length.value = localStorage.getItem(LENGTH) ?? '180';
    if (!el.length.value) el.length.value = '180';
    el.length.addEventListener('change', () => localStorage.setItem(LENGTH, el.length.value));
    el.linkForm.addEventListener('submit', (e) => {
      e.preventDefault();
      this.#openLink(el.link.value);
    });
    el.file.addEventListener('change', () => {
      const [file] = el.file.files;
      el.file.value = ''; // the same file may be chosen again
      if (file) this.on.file(file);
    });
    el.searchForm.addEventListener('submit', (e) => {
      e.preventDefault();
      this.#search(el.query.value.trim());
    });
    el.keyForm.addEventListener('submit', (e) => {
      e.preventDefault();
      setApiKey(el.key.value.trim());
      el.key.value = '';
      el.keyForm.hidden = true;
      if (el.query.value.trim() && apiKey()) this.#search(el.query.value.trim());
      else this.#show(this.tab);
    });
    for (const b of root.querySelectorAll('[data-tab]')) b.addEventListener('click', () => this.#show(b.dataset.tab));
    addEventListener('paste', this.#paste);
    addEventListener('dragover', this.#over);
    addEventListener('dragleave', this.#leave);
    addEventListener('drop', this.#drop);
    this.#show(recentVideos().length ? 'recent' : 'picks');
  }

  get lengthSec() { return Number(this.el.length.value); }

  /** A message above everything else, for example why a video could not be opened. */
  error(text) {
    this.el.error.textContent = text ?? '';
    this.el.error.hidden = !text;
    if (text) this.el.error.scrollIntoView({ block: 'nearest' });
  }

  // ───────────────────────────── links and files ─────────────────────────────

  #openLink(text) {
    const v = parseYouTubeUrl(text);
    if (!v) {
      this.error('YouTube 영상 주소가 아닙니다. 주소창에서 youtube.com/watch?v=… 또는 youtu.be/… 를 복사해 주세요.');
      return;
    }
    const known = recentVideos().find((r) => r.id === v.videoId) ?? PRESETS.find((p) => p.id === v.videoId);
    this.on.video({ id: v.videoId, title: known?.title ?? '', by: known?.by ?? '', at: v.startSeconds });
  }

  #paste = (e) => {
    if (e.target instanceof HTMLInputElement && e.target !== this.el.link) return;
    const text = e.clipboardData.getData('text').trim();
    if (!parseYouTubeUrl(text)) return; // an ordinary paste into the field
    e.preventDefault();
    this.el.link.value = text;
    this.#openLink(text);
  };

  #over = (e) => {
    e.preventDefault();
    this.root.querySelector('.drop').classList.add('over');
  };

  #leave = (e) => { if (!e.relatedTarget) this.root.querySelector('.drop').classList.remove('over'); };

  #drop = (e) => {
    e.preventDefault();
    this.root.querySelector('.drop').classList.remove('over');
    const [file] = e.dataTransfer.files;
    if (file && !/^image\//.test(file.type)) this.on.file(file);
    else this.#openLink(e.dataTransfer.getData('text/uri-list').split('\n')[0] || e.dataTransfer.getData('text'));
  };

  // ───────────────────────────── lists ─────────────────────────────

  #show(tab) {
    this.tab = tab;
    const { el } = this;
    for (const b of this.root.querySelectorAll('[data-tab]')) b.classList.toggle('active', b.dataset.tab === tab);
    el.keyForm.hidden = true;
    if (tab === 'picks') {
      this.#cards(PRESETS.filter((v) => !isBlocked(v.id)).map((v) => ({ ...v, small: v.road })));
      this.#note('고속도로가 가장 쉽고, 산길은 굽이가 많아 어렵습니다. 앞유리 너머로 찍은 주행 영상이면 무엇이든 됩니다.');
    } else if (tab === 'recent') {
      const list = recentVideos();
      this.#cards(list.map((v) => ({ ...v, small: [v.by, v.at > 30 ? `${clockText(v.at)}부터 이어서` : ''].filter(Boolean).join(' · ') })));
      this.#note(list.length ? '' : '아직 달려 본 YouTube 영상이 없습니다.');
    } else {
      this.#cards(this.found ?? []);
      this.#note(this.found?.length ? '' : '찾은 영상이 없습니다. 다른 말로 찾아보세요.');
    }
  }

  #cards(videos) {
    this.el.grid.replaceChildren(...videos.map((v) => {
      const card = document.createElement('button');
      card.type = 'button';
      card.className = 'video';
      card.innerHTML = '<span class="shot"><span class="tag" hidden></span></span><b class="name"></b><span class="by"></span>';
      card.querySelector('.shot').style.backgroundImage = `url("${thumbnail(v.id)}"), linear-gradient(160deg, #2b356b, #12162a)`;
      card.querySelector('.name').textContent = v.title || v.id;
      card.querySelector('.by').textContent = v.small ?? v.by ?? '';
      const best = bestScore(`yt:${v.id}`);
      const tag = card.querySelector('.tag');
      tag.textContent = best ? `최고 ${best.toLocaleString('ko-KR')}점` : v.seconds ? clockText(v.seconds) : '';
      tag.hidden = !tag.textContent;
      card.addEventListener('click', () => this.on.video({ id: v.id, title: v.title, by: v.by ?? '', at: v.at ?? 0 }));
      return card;
    }));
  }

  /** Text with at most one link or button in it, written as [words](address or #command). */
  #note(text) {
    const m = /^(.*?)\[(.+?)\]\((.+?)\)(.*)$/s.exec(text);
    if (!m) {
      this.el.note.textContent = text;
      return;
    }
    const a = document.createElement('a');
    a.textContent = m[2];
    a.href = m[3];
    if (m[3] === '#key') a.addEventListener('click', this.#askKey);
    else Object.assign(a, { target: '_blank', rel: 'noopener' });
    this.el.note.replaceChildren(m[1], a, m[4]);
  }

  // ───────────────────────────── search ─────────────────────────────

  #askKey = (e) => {
    e.preventDefault();
    this.el.keyForm.hidden = false;
    this.el.key.focus();
    this.#note('Google Cloud에서 [YouTube Data API v3](https://console.cloud.google.com/apis/library/youtube.googleapis.com)를 켜고 만든 API 키를 넣으세요. 무료이고, 키는 이 브라우저에만 저장됩니다.');
  };

  async #search(text) {
    if (!text) return;
    this.error('');
    if (!apiKey()) {
      window.open(searchPage(text), '_blank', 'noopener');
      this.#note('YouTube 검색을 새 탭에 열었습니다. 마음에 드는 영상의 주소를 복사해 이 화면에서 Ctrl+V 하세요. 여기서 바로 검색하려면 [API 키를 넣으세요](#key).');
      return;
    }
    this.root.querySelector('[data-tab=found]').hidden = false;
    this.#show('found');
    this.el.grid.replaceChildren();
    this.#note('찾는 중…');
    const asked = (this.asked = {});
    try {
      const found = await searchYouTube(text);
      if (this.asked !== asked) return;
      this.found = found.filter((v) => !isBlocked(v.id));
      this.#show('found');
    } catch (error) {
      if (this.asked !== asked) return;
      this.found = [];
      this.#note(`${error.message} [키 바꾸기](#key)`);
    }
  }

  dispose() {
    this.asked = null;
    removeEventListener('paste', this.#paste);
    removeEventListener('dragover', this.#over);
    removeEventListener('dragleave', this.#leave);
    removeEventListener('drop', this.#drop);
    this.root.replaceChildren();
  }
}
