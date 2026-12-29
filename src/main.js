// Start page. A local file is raced right here; a YouTube video plays here while the race runs in
// its own window (see app/youtubeTab.js).

import './ui/style.css';
import { Menu } from './ui/menu.js';
import { Session } from './app/session.js';
import { YouTubeTab, missingForYouTube } from './app/youtubeTab.js';
import { LocalSource } from './source/localSource.js';
import { note, startCounting } from './visits/visits.js';

const root = document.getElementById('app');
let menu = null;

function showMenu(message = '') {
  document.title = 'TubeTrack Kart';
  root.className = '';
  menu = new Menu(root, { file: raceFile, video: raceVideo, language: changeLanguage });
  menu.error(message);
}

/** The same page again, in the language just chosen. */
function changeLanguage() {
  const y = scrollY;
  menu.dispose();
  showMenu();
  scrollTo(0, y);
}

function leaveMenu() {
  const { lengthSec } = menu;
  menu.dispose();
  menu = null;
  return lengthSec;
}

async function raceFile(file) {
  const lengthSec = leaveMenu();
  root.className = 'play';
  document.title = `${file.name} - TubeTrack Kart`;
  const session = new Session(root, { title: file.name, videoKey: `file:${file.name}:${file.size}`, lengthSec, onExit: showMenu, onNote: (did, data) => note(`kart_${did}_file`, data) });
  try {
    await session.prepare();
    if (session.closed) return;
    const source = new LocalSource(session.picture);
    session.source = source; // closed with the session, whatever happens
    await source.load(file);
    if (!session.closed) await session.run(source);
  } catch (error) {
    if (session.closed) return;
    console.error(error);
    session.close();
    showMenu(error.message);
  }
}

function raceVideo(video) {
  const missing = missingForYouTube();
  if (missing) {
    menu.error(missing);
    return;
  }
  const lengthSec = leaveMenu();
  new YouTubeTab(root, video, { lengthSec, onExit: showMenu });
}

showMenu();
startCounting();
