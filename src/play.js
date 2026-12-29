// The game window for YouTube videos. Everything it needs was put at window.opener.ttkGame by the tab
// with the player (app/youtubeTab.js): the shared picture and the player's remote control.

import './ui/style.css';
import { t } from './ui/lang.js';
import { Session } from './app/session.js';
import { ShiftSource } from './source/shiftSource.js';

const root = document.getElementById('app');
const game = window.opener?.ttkGame;

if (game) start();
else root.innerHTML = `<div class="alone card"><p>${t('alone')}</p><a class="button" href="./">${t('toMenu')}</a></div>`;

async function start() {
  document.title = `${game.title} - TubeTrack Kart`;
  const session = new Session(root, {
    title: game.title,
    videoKey: game.videoKey,
    lengthSec: game.lengthSec,
    onNote: (did, data) => window.opener?.ttkGame?.note(did, data),
    onExit: () => {
      window.opener?.ttkGame?.exit();
      window.close();
    },
  });
  addEventListener('pagehide', () => session.close());
  if (import.meta.env.DEV) window.ttkSession = session; // for looking around in the console
  try {
    await session.prepare();
    if (session.closed) return;
    const source = new ShiftSource(session.picture, game.stream, game.remote);
    session.source = source;
    await source.load();
    game.remote.play();
    await session.run(source);
  } catch (error) {
    if (session.closed) return;
    console.error(error);
    session.fail(error.message);
  }
}
