// The start page: where the drive comes from. YouTube link, search, picks, videos raced before, or a file.

import { ICONS } from './icons.js';
import { LANGS, lang, number, setLang, t } from './lang.js';
import { controls, moreKeys, steps, why } from './guide.js';
import { openNotice } from '../visits/notice.js';
import { parseYouTubeUrl } from '../source/youtube.js';
import { PRESETS, apiKey, bestScore, clockText, isBlocked, presetTitle, recentVideos, searchPage, searchYouTube, setApiKey, thumbnail } from '../app/videos.js';

const LENGTH = 'ttk.length';
const LENGTHS = [120, 180, 300];
const BASE = import.meta.env.BASE_URL;

const layout = () => `
<main class="menu">
  <div class="sky" aria-hidden="true"><i class="rays"></i><i class="cloud a"></i><i class="cloud b"></i><i class="cloud c"></i><i class="hill far"></i><i class="hill"></i></div>
  <header>
    <nav class="pick langs" aria-label="${t('language')}"><span class="icon">${ICONS.globe}</span>${Object.entries(LANGS).map(([k, name]) => `<button type="button" lang="${k}" data-lang="${k}" aria-pressed="${k === lang()}">${name}</button>`).join('')}</nav>
    <h1><img src="${BASE}logo.svg" alt="TubeTrack Kart" width="836" height="380" /></h1>
    <img class="hero" src="${BASE}kart.webp" alt="" width="720" height="469" />
    <p class="lead">${t('lead')}</p>
  </header>
  <p class="error" data-id="error" role="alert" hidden></p>
  <div class="sources">
    <section class="panel red">
      <h2><span class="icon">${ICONS.link}</span>${t('linkTitle')}</h2>
      <form class="row big" data-id="linkForm">
        <input type="text" data-id="link" placeholder="${t('linkHere')}" aria-label="${t('linkLabel')}" autocomplete="off" spellcheck="false" />
        <button class="primary">${t('go')}</button>
      </form>
      ${steps()}
      ${why()}
    </section>
    <section class="panel blue">
      <h2><span class="icon">${ICONS.file}</span>${t('fileTitle')}</h2>
      <div class="drop">
        <input type="file" data-id="file" accept="video/*,.mp4,.webm,.mkv,.mov" aria-label="${t('fileLabel')}" />
        <span class="icon">${ICONS.file}</span>
        <b class="button">${t('fileDrop')}</b>
        <small>${t('fileSub')}</small>
      </div>
      <div class="pick length" role="group" aria-label="${t('length')}"><span>${t('length')}</span>${LENGTHS.map((s) => `<button type="button" data-length="${s}">${t('minutes', s / 60)}</button>`).join('')}</div>
    </section>
  </div>
  <section class="panel gold videos">
    <div class="tabs">
      <button data-tab="picks">${t('picks')}</button>
      <button data-tab="recent">${t('recent')}</button>
      <button data-tab="found" hidden>${t('found')}</button>
    </div>
    <form class="row" data-id="searchForm">
      <input type="search" data-id="query" placeholder="${t('searchHere')}" aria-label="${t('searchLabel')}" />
      <button><span class="icon">${ICONS.search}</span>${t('search')}</button>
    </form>
    <div class="grid" data-id="grid"></div>
    <p class="note" data-id="note"></p>
    <form class="row key" data-id="keyForm" hidden>
      <input type="password" data-id="key" placeholder="${t('keyLabel')}" aria-label="${t('keyLabel')}" autocomplete="off" />
      <button>${t('save')}</button>
    </form>
  </section>
  <section class="panel green">
    <h2><span class="icon">${ICONS.wheel}</span>${t('controls')}</h2>
    ${controls()}
    ${moreKeys()}
  </section>
  <footer><button type="button" data-id="privacy">${t('privacy.label')}</button></footer>
</main>`;

export class Menu {
  /**
   * @param root element that fills the page
   * @param on { file(file), video({ id, title, by, at }), language() }: language() after the player chose another one
   */
  constructor(root, on) {
    this.root = root;
    this.on = on;
    root.innerHTML = layout();
    this.el = {};
    for (const n of root.querySelectorAll('[data-id]')) this.el[n.dataset.id] = n;
    this.found = null; // last search result
    const { el } = this;
    const stored = Number(localStorage.getItem(LENGTH));
    this.#length(LENGTHS.includes(stored) ? stored : 180);
    for (const b of root.querySelectorAll('[data-length]')) {
      b.addEventListener('click', () => {
        this.#length(Number(b.dataset.length));
        localStorage.setItem(LENGTH, b.dataset.length);
      });
    }
    for (const b of root.querySelectorAll('[data-lang]')) {
      b.addEventListener('click', () => {
        if (b.dataset.lang === lang()) return;
        setLang(b.dataset.lang);
        this.on.language();
      });
    }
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
    el.privacy.addEventListener('click', openNotice);
    addEventListener('paste', this.#paste);
    addEventListener('dragover', this.#over);
    addEventListener('dragleave', this.#leave);
    addEventListener('drop', this.#drop);
    this.#show(recentVideos().length ? 'recent' : 'picks');
  }

  #length(seconds) {
    this.lengthSec = seconds;
    for (const b of this.root.querySelectorAll('[data-length]')) b.setAttribute('aria-pressed', String(Number(b.dataset.length) === seconds));
  }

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
      this.error(t('notYouTube'));
      return;
    }
    const known = recentVideos().find((r) => r.id === v.videoId);
    const preset = PRESETS.some((p) => p.id === v.videoId);
    this.on.video({ id: v.videoId, title: known?.title ?? (preset ? presetTitle(v.videoId) : ''), by: known?.by ?? '', at: v.startSeconds });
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
      this.#cards(PRESETS.filter((v) => !isBlocked(v.id)).map((v) => ({ ...v, title: presetTitle(v.id) })));
      this.#note(t('picksNote'));
    } else if (tab === 'recent') {
      const list = recentVideos();
      this.#cards(list.map((v) => ({ ...v, small: [v.by, v.at > 30 ? t('from', clockText(v.at)) : ''].filter(Boolean).join(' · ') })));
      this.#note(list.length ? '' : t('recentNone'));
    } else {
      this.#cards(this.found ?? []);
      this.#note(this.found?.length ? '' : t('foundNone'));
    }
  }

  #cards(videos) {
    this.el.grid.replaceChildren(...videos.map((v) => {
      const card = document.createElement('button');
      card.type = 'button';
      card.className = `video ${v.road ?? ''}`;
      card.innerHTML = '<span class="shot"><span class="road" hidden></span><span class="tag" hidden></span></span><b class="name"></b><span class="by"></span>';
      card.querySelector('.shot').style.backgroundImage = `url("${thumbnail(v.id)}"), linear-gradient(#7fd6ff 45%, #54c46a 46%)`;
      card.querySelector('.name').textContent = v.title || v.id;
      const by = card.querySelector('.by');
      if (v.level) {
        card.querySelector('.road').textContent = t(`roads.${v.road}`);
        card.querySelector('.road').hidden = false;
        by.innerHTML = `<span class="level l${v.level}">${[1, 2, 3].map((n) => `<i class="${n <= v.level ? 'on' : ''}">${ICONS.star}</i>`).join('')}${t('levels')[v.level]}</span>`;
      } else by.textContent = v.small ?? v.by ?? '';
      const best = bestScore(`yt:${v.id}`);
      const tag = card.querySelector('.tag');
      tag.textContent = best ? t('best', number(best)) : v.seconds ? clockText(v.seconds) : '';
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
    this.#note(t('keyHelp'));
  };

  async #search(text) {
    if (!text) return;
    this.error('');
    if (!apiKey()) {
      window.open(searchPage(text), '_blank', 'noopener');
      this.#note(t('searchOpened'));
      return;
    }
    this.root.querySelector('[data-tab=found]').hidden = false;
    this.#show('found');
    this.el.grid.replaceChildren();
    this.#note(t('searching'));
    const asked = (this.asked = {});
    try {
      const found = await searchYouTube(text);
      if (this.asked !== asked) return;
      this.found = found.filter((v) => !isBlocked(v.id));
      this.#show('found');
    } catch (error) {
      if (this.asked !== asked) return;
      this.found = [];
      this.#note(`${error.message} [${t('changeKey')}](#key)`);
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
