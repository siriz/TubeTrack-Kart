// The videos the menu offers: hand-picked ones, those raced before, and what a YouTube search finds.
// Only ids, titles and thumbnails are handled here; the video itself always plays in YouTube's own player.

import { t } from '../ui/lang.js';

const RECENT = 'ttk.recent';
const BLOCKED = 'ttk.blocked';
const KEY = 'ttk.youtubeKey';
const API = 'https://www.googleapis.com/youtube/v3';
const ABOUT_DRIVING = /드라이브|주행|운전|도로|고속|블랙박스|drive|driving|road|highway|route|pov|車載|ドライブ|峠/i;

/** Drives filmed through the windscreen, from easy (1) to hard (3). Titles: presets in ui/lang.js. Chosen by title, so one may turn out unsuitable. */
export const PRESETS = [
  { id: '2t1i5LYoZXo', road: 'highway', level: 1 },
  { id: 'NmWQeaYHkPY', road: 'highway', level: 1 },
  { id: '1iWhIGnckuo', road: 'highway', level: 1 },
  { id: 'rAQmUsC3Z8E', road: 'city', level: 1 },
  { id: 'R5MThLiCDyo', road: 'city', level: 1 },
  { id: 'jn_eiyZBBGo', road: 'leftside', level: 1 },
  { id: 'W-cRiMKTpWw', road: 'country', level: 2 },
  { id: 'WtuHuanJ7lQ', road: 'coast', level: 2 },
  { id: 'cHTEuEBw_wk', road: 'coast', level: 2 },
  { id: 't8eqQpuczIc', road: 'mountain', level: 2 },
  { id: 'pz6pdnYNa9Q', road: 'mountain', level: 3 },
  { id: '0_WRkKJzY2E', road: 'night', level: 3 },
];
export const presetTitle = (id) => t(`presets.${id}`);

/** Videos YouTube does not let other pages play, as far as this browser found out. */
export const isBlocked = (id) => read(BLOCKED, []).includes(id);
export function markBlocked(id) {
  if (!isBlocked(id)) localStorage.setItem(BLOCKED, JSON.stringify([...read(BLOCKED, []), id].slice(-60)));
}

/** Address of the preview picture YouTube offers for every video. */
export const thumbnail = (id) => `https://i.ytimg.com/vi/${id}/mqdefault.jpg`;

function read(key, fallback) {
  try {
    return JSON.parse(localStorage.getItem(key)) ?? fallback;
  } catch {
    return fallback;
  }
}

/** Videos raced before, newest first: { id, title, by, at } with `at` = where the last race stopped. */
export const recentVideos = () => read(RECENT, []);

export function rememberVideo({ id, title, by = '', at = 0 }) {
  const list = recentVideos().filter((v) => v.id !== id);
  list.unshift({ id, title, by, at: Math.floor(at) });
  localStorage.setItem(RECENT, JSON.stringify(list.slice(0, 12)));
}

export const bestScore = (videoKey) => Number(localStorage.getItem(`ttk.best.${videoKey}`) ?? 0);

/** Saves a race's score and returns { best, before }: the record now and the one it had to beat. */
export function saveScore(videoKey, score) {
  const before = bestScore(videoKey);
  if (score > before) localStorage.setItem(`ttk.best.${videoKey}`, String(score));
  return { best: Math.max(score, before), before };
}

// ───────────────────────────── search ─────────────────────────────

export const apiKey = () => localStorage.getItem(KEY) ?? '';
export const setApiKey = (key) => (key ? localStorage.setItem(KEY, key) : localStorage.removeItem(KEY));

/** Someone who types only a place wants to drive there, not to watch a travel show. */
export const drivingQuery = (text) => (ABOUT_DRIVING.test(text) ? text : `${text} ${t('searchWords')}`);

/** YouTube's own result page, for everyone without an API key. */
export const searchPage = (text) => `https://www.youtube.com/results?search_query=${encodeURIComponent(drivingQuery(text))}`;

/** Searches with the user's own key (YouTube Data API). Finds only videos other pages may play. */
export async function searchYouTube(text, key = apiKey()) {
  const found = await ask('search', { part: 'snippet', type: 'video', videoEmbeddable: 'true', maxResults: 16, q: drivingQuery(text), key });
  const ids = found.items.map((item) => item.id.videoId).filter(Boolean);
  if (!ids.length) return [];
  const { items } = await ask('videos', { part: 'snippet,contentDetails', id: ids.join(','), key });
  return items.map((v) => ({ id: v.id, title: v.snippet.title, by: v.snippet.channelTitle, seconds: isoSeconds(v.contentDetails.duration) }))
    .filter((v) => v.seconds === 0 || v.seconds > 90);
}

async function ask(what, params) {
  let answer;
  try {
    answer = await fetch(`${API}/${what}?${new URLSearchParams(params)}`);
  } catch {
    throw new Error(t('searchOffline'));
  }
  if (answer.ok) return answer.json();
  const reason = (await answer.json().catch(() => null))?.error?.errors?.[0]?.reason ?? '';
  if (/quota|rateLimit/i.test(reason)) throw new Error(t('searchQuota'));
  if (answer.status === 400 || answer.status === 403) throw new Error(t('searchKey'));
  throw new Error(t('searchFailed', answer.status));
}

/** "PT1H2M3S" → 3723. Live streams have no length: 0. */
function isoSeconds(iso) {
  const m = /^P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/.exec(iso ?? '');
  return m ? Number(m[1] ?? 0) * 86400 + Number(m[2] ?? 0) * 3600 + Number(m[3] ?? 0) * 60 + Number(m[4] ?? 0) : 0;
}

/** 3723 → "1:02:03" */
export function clockText(seconds) {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return `${h ? `${h}:${String(m).padStart(2, '0')}` : m}:${String(s % 60).padStart(2, '0')}`;
}
