// Pictures that explain: the three steps of racing a YouTube video, and the keys. Used by the start page,
// the tab with the YouTube player, the loading screen and the pause screen.

import { ICONS } from './icons.js';
import { t } from './lang.js';

const INK = '#1b1240';
const road = (x, y, w, h) => `<path d="M${x + w * 0.4} ${y}h${w * 0.2}L${x + w} ${y + h}H${x}z" fill="#4b4a78"/><path d="M${x + w * 0.485} ${y + h * 0.15}h${w * 0.03}l${w * 0.025} ${h * 0.3}h${-w * 0.08}zM${x + w * 0.46} ${y + h * 0.6}h${w * 0.08}l${w * 0.03} ${h * 0.4}h${-w * 0.14}z" fill="#ffd21f"/>`;
const scene = (x, y, w, h) => `<path d="M${x} ${y}h${w}v${h}h${-w}z" fill="#7fd6ff"/><path d="M${x} ${y + h * 0.45}h${w}v${h * 0.55}h${-w}z" fill="#54c46a"/>${road(x + w * 0.12, y + h * 0.45, w * 0.76, h * 0.55)}`;
const window_ = (x, y, w, h, bar) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="6" fill="#fff"/><path d="M${x} ${y + 12}v-6a6 6 0 0 1 6-6h${w - 12}a6 6 0 0 1 6 6v6z" fill="${bar}"/>`;
const frame = (x, y, w, h) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="6" fill="none" stroke="${INK}" stroke-width="3"/>`;
const hand = (x, y) => `<path transform="translate(${x} ${y})" d="M0 0l13 12-5.500.7 3.200 6.500-3.600 1.700-3-6.600L0 18z" fill="#fff" stroke="${INK}" stroke-width="2.200" stroke-linejoin="round"/>`;
const art = (body) => `<svg viewBox="0 0 132 84" aria-hidden="true">${body}</svg>`;

function pictures() {
  return [
    // A video page, its address lit up.
    art(`${window_(8, 6, 116, 72, '#d5ddf5')}${scene(16, 38, 100, 40)}<rect x="15" y="17" width="102" height="16" rx="8" fill="#fff27a" stroke="${INK}" stroke-width="2.400"/>
      <text x="24" y="29" font-size="10.500" font-weight="800" fill="${INK}" font-family="system-ui, sans-serif">youtu.be/…</text>${frame(8, 6, 116, 72)}${hand(100, 26)}`),
    // The browser's question, with the button to press.
    art(`${window_(8, 6, 116, 72, '#d5ddf5')}${scene(16, 18, 100, 60)}<path d="M8 18h116v54a6 6 0 0 1-6 6H14a6 6 0 0 1-6-6z" fill="#1b1240" opacity=".45"/>${frame(8, 6, 116, 72)}
      <rect x="22" y="15" width="88" height="54" rx="8" fill="#fff" stroke="${INK}" stroke-width="2.600"/><text x="66" y="29" text-anchor="middle" font-size="8" font-weight="800" fill="${INK}" font-family="system-ui, sans-serif">${t('dialogTab')}</text>
      <rect x="31" y="35" width="15" height="8" rx="4" fill="#2f7bff"/><circle cx="42" cy="39" r="2.800" fill="#fff"/><text x="50" y="42" font-size="7" font-weight="600" fill="${INK}" font-family="system-ui, sans-serif">${t('dialogAudio')}</text>
      <rect class="press" x="60" y="48" width="42" height="15" rx="7.500" fill="#2fd05f" stroke="${INK}" stroke-width="2.400"/><text x="81" y="59" text-anchor="middle" font-size="9" fill="#fff" stroke="${INK}" stroke-width="2.200" paint-order="stroke" class="display">${t('allow')}</text>${hand(95, 57)}`),
    // The game in its own window in front of the video.
    art(`${window_(4, 4, 84, 52, '#d5ddf5')}${scene(10, 16, 72, 40)}${frame(4, 4, 84, 52)}${window_(32, 22, 96, 58, '#ff2f4b')}${scene(32, 34, 96, 46)}
      <path d="M52 34 36 80M108 34l16 46" stroke="#fff" stroke-width="3" stroke-dasharray="6 4"/>${frame(32, 22, 96, 58)}
      <g transform="translate(66 50)"><rect x="-3" y="11" width="8" height="12" rx="2.500" fill="${INK}"/><rect x="24" y="11" width="8" height="12" rx="2.500" fill="${INK}"/><path d="M1 9h27l3 9H-2z" fill="#ff2f4b" stroke="${INK}" stroke-width="2.200" stroke-linejoin="round"/><path d="M-1 6h31" stroke="${INK}" stroke-width="5" stroke-linecap="round"/><path d="M-1 6h31" stroke="#ffd21f" stroke-width="2.200" stroke-linecap="round"/><circle cx="14.500" cy="3" r="6" fill="#ffd21f" stroke="${INK}" stroke-width="2.200"/></g>`),
  ];
}

/** The way from a link to the race. @param now 0..2: the step that is on, −1: none */
export const steps = (now = -1) => `<ol class="steps">${pictures().map((p, i) => `<li class="${i === now ? 'now' : i < now ? 'past' : ''}"><div class="art">${p}</div><p><b>${i + 1}</b>${t('steps')[i]}</p></li>`).join('')}</ol>`;

/** Why the screen is shared and where it goes. */
export const why = () => `<p class="why"><span><i class="icon">${ICONS.eye}</i>${t('why')}</span><span><i class="icon">${ICONS.lock}</i>${t('safe')}</span></p>`;

const KEYS = [
  ['steer', 'wheel', ['←', '→']], ['drift', 'drift', ['Space']], ['boost', 'turbo', ['Shift']], ['item', 'box', ['Z']], ['brake', 'brake', ['↓']],
];

/** Cards with key, picture and use of every control. */
export const controls = () => `<ul class="controls">${KEYS.map(([name, icon, keys]) => `<li class="c-${name}"><span class="icon">${ICONS[icon]}</span><b>${t(`key.${name}`)}</b><span class="caps">${keys.map((k) => `<kbd>${k}</kbd>`).join('')}</span><small>${t(`tip.${name}`)}</small></li>`).join('')}</ul>`;

/** The other keys, on one line. */
export const moreKeys = () => `<p class="more">${[['P', 'pause'], ['H', 'keys'], ['M', 'sound'], ['F', 'full'], ['V', 'ai']].map(([k, name]) => `<span><kbd>${k}</kbd> ${t(`key.${name}`)}</span>`).join('')}</p>`;
