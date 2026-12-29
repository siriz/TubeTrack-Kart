// The game window for YouTube videos. Everything it needs was put at window.opener.ttkGame by the tab
// with the player (app/youtubeTab.js): the shared picture and the player's remote control.

import './ui/style.css';
import { Session } from './app/session.js';
import { ShiftSource } from './source/shiftSource.js';

const root = document.getElementById('app');
const game = window.opener?.ttkGame;

if (game) start();
else root.innerHTML = '<div class="alone"><p>이 창은 메뉴에서 YouTube 영상을 고르면 열립니다.</p><a class="button" href="./">메뉴로</a></div>';

async function start() {
  document.title = `${game.title} - TubeTrack Kart`;
  const session = new Session(root, {
    title: game.title,
    videoKey: game.videoKey,
    lengthSec: game.lengthSec,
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
