// Counts visits and races with Google Analytics, only on the published page.
//
// Google's script never runs in the page of the game: it would by itself report title and address of every
// YouTube video played there, and the page's title, which is the name of the player's file during a race.
// So it runs in a page of its own (visits.html), out of sight, and learns only what note() is given.
// Never hand note() anything about the video: no title, address, file name or search word.

const ACCOUNT = { id: 'G-Q4VT8EVDQ2', host: 'siriz.github.io', days: 90 }; // days: how long a browser is recognised
const KEY = 'visits'; // shared with the portfolio at the same address: { on, day, … }; whoever switches it off there is not counted here

// Nobody is asked anything. In Europe, where a visitor would have to agree first, nothing is recorded, and neither
// when a browser says for its owner that it should not be. The window (notice.js) can switch it on.
const europe = /^(Europe|Arctic)\/|^Atlantic\/(Azores|Canary|Faroe|Faeroe|Madeira|Reykjavik)$|^Asia\/(Nicosia|Famagusta)$/.test(Intl.DateTimeFormat().resolvedOptions().timeZone ?? '');
const refused = navigator.globalPrivacyControl === true || navigator.doNotTrack === '1';
const live = location.hostname === ACCOUNT.host;
const today = Math.floor(Date.now() / 864e5);

function kept() {
  try {
    const k = JSON.parse(localStorage.getItem(KEY)) ?? {};
    return k.on !== false && today - (k.day ?? today) > ACCOUNT.days ? {} : k;
  } catch {
    return {}; // storage can be blocked
  }
}

let allowed = kept().on ?? !(refused || europe);
let frame = null;
let sender = null;
let waiting = [];

/** Whether this browser's visits are recorded. */
export const isAllowed = () => allowed;

/** The visitor's choice, kept for the next visit. */
export function allow(yes) {
  if (yes === allowed) return;
  allowed = yes;
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...(yes ? kept() : {}), on: yes, day: today }));
  } catch { /* it then lasts for this visit */ }
  if (yes) startCounting();
  else {
    sender?.stop();
    frame?.remove();
    frame = sender = null;
    waiting = [];
  }
}

/** @param name what was done: letters, digits and _ @param data numbers and fixed words only */
export function note(name, data = {}) {
  if (!allowed || !live) return;
  if (sender) sender.event(name, data);
  else waiting.push([name, data]);
}

/** Counts this visit: one page view, however often the menu comes back. The game window is not counted as another. */
export function startCounting() {
  if (!allowed || !live || frame) return;
  const mine = (frame = document.createElement('iframe'));
  mine.hidden = true;
  mine.title = 'Google Analytics';
  mine.src = './visits.html';
  mine.addEventListener('load', () => {
    if (frame !== mine || !mine.contentWindow.count) return;
    sender = mine.contentWindow.count({ id: ACCOUNT.id, days: ACCOUNT.days, agreed: kept().on === true, page: page() });
    for (const [name, data] of waiting.splice(0)) sender.event(name, data);
  }, { once: true });
  document.body.append(mine);
}

/** What Google is told about the page. Of the address only what names the source of the visit. */
function page() {
  const asked = new URLSearchParams(location.search);
  const ads = new URLSearchParams([...asked].filter(([name]) => name.startsWith('utm_'))).toString();
  const from = asked.get('from')?.toLowerCase().match(/^[a-z0-9-]{1,24}$/)?.[0]; // the code in a link that was given out, as on the portfolio
  return {
    page_title: 'TubeTrack Kart',
    page_location: `${location.origin}${location.pathname.replace(/index\.html$/, '')}${ads && `?${ads}`}`,
    page_referrer: document.referrer,
    ...(from && { campaign_source: from, campaign_medium: 'link', campaign_name: from }),
  };
}
