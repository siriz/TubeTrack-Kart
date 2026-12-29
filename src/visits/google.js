// Runs in visits.html: hands the notes of a visit to Google Analytics. Only measuring, no advertising.
// Settings as on the portfolio (siriz.github.io), which counts under the same ID.

// Where a visitor would have to agree first, Google is told so too, for browsers whose clock says they are somewhere else.
const EUROPE = 'AT BE BG HR CY CZ DK EE FI FR DE GR HU IE IT LV LT LU MT NL PL PT RO SK SI ES SE IS LI NO GB CH'.split(' ');
const DENIED = { ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied' };

window.dataLayer = [];
function gtag() { window.dataLayer.push(arguments); } // Google reads the arguments object itself, an array would not do

// Google counts the time a page has the focus. This page never has it, so it goes by the page of the game.
const gone = new AbortController();
document.hasFocus = () => parent.document.hasFocus();
for (const type of ['focus', 'blur']) parent.addEventListener(type, () => window.dispatchEvent(new Event(type)), { signal: gone.signal });

/** Called once by visits.js. @returns { event(name, data), stop() } */
window.count = ({ id, days, agreed, page }) => {
  gtag('consent', 'default', { ...DENIED, analytics_storage: 'granted' });
  if (!agreed) gtag('consent', 'default', { ...DENIED, analytics_storage: 'denied', region: EUROPE });
  // Set before 'js', which sends the first page with what is known by then.
  gtag('set', { ...page, cookie_expires: days * 86400, allow_google_signals: false, allow_ad_personalization_signals: false });
  gtag('js', new Date());
  gtag('config', id);
  document.head.append(Object.assign(document.createElement('script'), { async: true, src: `https://www.googletagmanager.com/gtag/js?id=${id}` }));
  return {
    event: (name, data) => gtag('event', name, data),
    stop() {
      gone.abort();
      window[`ga-disable-${id}`] = true; // Google's own switch
      for (const [name] of document.cookie.split('; ').map((c) => c.split('='))) {
        if (name.startsWith('_ga')) for (const at of ['', `;domain=${location.hostname}`]) document.cookie = `${name}=;path=/;max-age=0${at}`;
      }
    },
  };
};
