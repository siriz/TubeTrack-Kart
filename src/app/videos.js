// The videos the menu offers: hand-picked ones, those raced before, and what a YouTube search finds.
// Only ids, titles and thumbnails are handled here; the video itself always plays in YouTube's own player.

const RECENT = 'ttk.recent';
const BLOCKED = 'ttk.blocked';
const KEY = 'ttk.youtubeKey';
const API = 'https://www.googleapis.com/youtube/v3';
const ABOUT_DRIVING = /드라이브|주행|운전|도로|고속|블랙박스|drive|driving|road|highway|route|pov|車載|ドライブ|峠/i;

/** Drives filmed through the windscreen, from easy to hard. Chosen by title, so one may turn out unsuitable. */
export const PRESETS = [
  { id: '2t1i5LYoZXo', title: '한국 고속도로 4K', road: '고속도로' },
  { id: 'NmWQeaYHkPY', title: '서울에서 부산까지, 말과 음악 없는 고속도로', road: '고속도로' },
  { id: '1iWhIGnckuo', title: '해운대에서 울산까지 고속도로 4K', road: '고속도로' },
  { id: 'rAQmUsC3Z8E', title: '맑은 날 서울 올림픽대로와 여의도 4K', road: '도시고속' },
  { id: 'R5MThLiCDyo', title: '맑은 날 서울 강변북로와 롯데타워 4K', road: '도시고속' },
  { id: 'jn_eiyZBBGo', title: '일본 주오 고속도로 4K', road: '고속도로 · 좌측통행' },
  { id: 'W-cRiMKTpWw', title: '울산에서 해운대까지 경치 좋은 지방도 4K', road: '지방도' },
  { id: 'WtuHuanJ7lQ', title: '제주도 1132 해안 일주도로', road: '해안도로' },
  { id: 'cHTEuEBw_wk', title: '캘리포니아 1번 국도 빅서 해안 절벽길 4K', road: '해안도로' },
  { id: 't8eqQpuczIc', title: '강릉에서 대관령 옛길 넘어 횡계까지', road: '산길' },
  { id: 'pz6pdnYNa9Q', title: '이탈리아 알프스 스텔비오 고개 전 구간 4K', road: '산길 · 어려움' },
  { id: '0_WRkKJzY2E', title: '서울 올림픽대로 야간 드라이브 4K', road: '밤길 · 어려움' },
];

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

/** Someone who types "제주" wants to drive there, not to watch a travel show. */
export const drivingQuery = (text) => (ABOUT_DRIVING.test(text) ? text : `${text} 드라이브 주행 영상 4K`);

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
    throw new Error('YouTube 검색 서버에 연결하지 못했습니다. 인터넷 연결을 확인해 주세요.');
  }
  if (answer.ok) return answer.json();
  const reason = (await answer.json().catch(() => null))?.error?.errors?.[0]?.reason ?? '';
  if (/quota|rateLimit/i.test(reason)) throw new Error('오늘 쓸 수 있는 검색 횟수를 다 썼습니다. 내일 다시 하거나, 링크를 직접 붙여 넣어 주세요.');
  if (answer.status === 400 || answer.status === 403) throw new Error('API 키가 맞지 않습니다. 키와 YouTube Data API v3 사용 설정을 확인해 주세요.');
  throw new Error(`YouTube 검색에 실패했습니다 (${answer.status}).`);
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
