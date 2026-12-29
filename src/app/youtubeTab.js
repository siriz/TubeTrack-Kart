// The tab in which YouTube's own player runs, with nothing drawn over it. The picture of this tab is
// shared with the game window (play.html), which shows it a few seconds later with the race on top.
// Nothing is downloaded or stored: the game window sees what this tab shows, while it shows it.

import { YouTubePlayer } from '../source/youtube.js';
import { steps, why } from '../ui/guide.js';
import { lang, t } from '../ui/lang.js';
import { note } from '../visits/visits.js';
import { markBlocked, rememberVideo } from './videos.js';

const TITLE_GONE = 2.5; // s after the start: the player has hidden the title and its controls
const BAR_AND_FRAME = 72; // px a popup window needs above the page

const layout = () => `
<div class="tube">
  <div class="tube-view"><div class="tube-frame"><div></div></div></div>
  <div class="tube-bar">
    <div class="tube-steps"></div>
    <div class="say"><b></b><small></small>${why()}</div>
    <div class="tube-buttons"><button data-do="go" class="primary" disabled>${t('begin')}</button><button data-do="back">${t('toMenu')}</button></div>
  </div>
</div>`;

/** Why this browser cannot race YouTube videos, or '' when it can. */
export function missingForYouTube() {
  const ok = navigator.mediaDevices?.getDisplayMedia && 'CropTarget' in window && 'MediaStreamTrackProcessor' in window && 'VideoEncoder' in window;
  return ok ? '' : t('needChrome');
}

export class YouTubeTab {
  /**
   * @param root element that fills the page
   * @param video { id, title, by, at }
   * @param opts { lengthSec, onExit(message) }
   */
  constructor(root, video, { lengthSec, onExit }) {
    this.root = root;
    this.video = video;
    this.lengthSec = lengthSec;
    this.onExit = onExit;
    this.playFrom = 0;
    root.innerHTML = layout();
    this.steps = root.querySelector('.tube-steps');
    this.frame = root.querySelector('.tube-frame');
    this.title = root.querySelector('.say b');
    this.text = root.querySelector('.say small');
    this.go = root.querySelector('[data-do=go]');
    this.back = root.querySelector('[data-do=back]');
    this.back.addEventListener('click', () => this.exit());
    this.player = new YouTubePlayer(this.frame.firstElementChild);
    this.#step(0);
    this.#say(t('loadingVideo'), '');
    this.#load();
  }

  /** Lights up one of the three pictures: link, sharing, race. */
  #step(n) { this.steps.innerHTML = steps(n); }

  #say(title, text, button = null, onClick = null) {
    this.title.textContent = title;
    this.text.textContent = text;
    if (button) this.go.textContent = button;
    this.go.disabled = !onClick;
    this.go.onclick = onClick;
  }

  async #load() {
    this.player.onError = ({ message, blocked }) => {
      if (blocked) markBlocked(this.video.id);
      this.exit(message);
    };
    try {
      await this.player.load(this.video.id, this.video.at);
    } catch (error) {
      this.exit(error.message);
      return;
    }
    if (this.closed) return;
    this.#invite();
  }

  #invite() {
    this.#step(1);
    this.#say(
      this.player.title || this.video.title || t('ready'),
      t('chooseStart'),
      t('begin'),
      () => this.#share(),
    );
  }

  async #share() {
    this.go.disabled = true;
    this.#say(t('allowTitle'), t('allowText'));
    this.root.querySelector('.tube').classList.add('asking');
    let stream;
    try {
      stream = await navigator.mediaDevices.getDisplayMedia({
        video: { frameRate: { ideal: 30, max: 60 }, cursor: 'never' },
        audio: { suppressLocalAudioPlayback: true, echoCancellation: false, noiseSuppression: false, autoGainControl: false },
        preferCurrentTab: true,
        selfBrowserSurface: 'include',
        surfaceSwitching: 'exclude',
      });
      const [track] = stream.getVideoTracks();
      await track.cropTo(await CropTarget.fromElement(this.frame));
    } catch (error) {
      console.warn('[youtube] sharing', error);
      const other = !!stream; // shared, but not this tab
      stream?.getTracks().forEach((t) => t.stop());
      if (this.closed) return;
      this.root.querySelector('.tube').classList.remove('asking');
      this.#invite();
      this.text.textContent = other ? t('otherShared') : t('notShared');
      return;
    }
    this.root.querySelector('.tube')?.classList.replace('asking', 'racing'); // a small bar: the player gets the room
    if (this.closed) {
      stream.getTracks().forEach((t) => t.stop());
      return;
    }
    this.stream = stream;
    stream.getVideoTracks()[0].addEventListener('ended', () => { if (!this.popup) this.exit(); });
    this.playFrom = this.player.time;
    // What the game window finds at window.opener.ttkGame.
    window.ttkGame = {
      stream,
      title: this.player.title || this.video.title,
      videoKey: `yt:${this.video.id}`,
      lengthSec: this.lengthSec,
      remote: this.#remote(),
      note: (did, data) => note(`kart_${did}_youtube`, data),
      exit: () => this.exit(),
    };
    // The click may still count, unless the user took more than a few seconds to answer.
    if (!(navigator.userActivation?.isActive && this.#openGame())) {
      this.#step(2);
      this.#say(t('openTitle'), t('openText'), t('openGame'), () => {
        if (!this.#openGame()) this.text.textContent = t('popupBlocked');
      });
    }
  }

  /** The player as the game window uses it. */
  #remote() {
    const { player } = this;
    const length = player.duration;
    return {
      play: () => player.play(),
      pause: () => player.pause(),
      mute: (on) => player.mute(on),
      currentTime: () => player.time,
      /** 0: unknown. The length of a live broadcast grows, so it has none. */
      duration: () => (Math.abs(player.duration - length) < 1 ? length : 0),
      isEnded: () => player.ended,
      /** The drive itself is on screen: no ad, no waiting, no title over it. */
      isPlaying: () => {
        const { time } = player;
        if (time < this.playFrom) this.playFrom = time; // the user went back
        return player.playing && time > this.playFrom + TITLE_GONE;
      },
    };
  }

  #openGame() {
    const { availWidth, availHeight, availLeft = 0, availTop = 0 } = screen;
    const width = Math.floor(Math.min(availWidth, ((availHeight - BAR_AND_FRAME) * 16) / 9));
    const height = Math.floor((width * 9) / 16);
    const popup = window.open(`./play.html?lang=${lang()}`, 'ttk-game', `popup,width=${width},height=${height},left=${availLeft + Math.floor((availWidth - width) / 2)},top=${availTop}`);
    if (!popup) return false;
    this.popup = popup;
    this.#step(2);
    this.#say(t('racingTitle'), t('racingText'), t('showGame'), () => popup.focus());
    this.back.textContent = t('stop');
    this.watch = setInterval(() => this.#look(), 400);
    return true;
  }

  #look() {
    if (this.popup.closed) this.exit();
    else if (this.player.time > 1) this.lastTime = this.player.time;
  }

  /** Back to the menu; closes the game window if it is still open. */
  exit(message = '') {
    if (this.closed) return;
    this.closed = true;
    clearInterval(this.watch);
    if (this.lastTime) {
      const at = this.player.ended ? 0 : Math.max(0, this.lastTime - 5);
      rememberVideo({ id: this.video.id, title: this.player.title || this.video.title, by: this.player.author || this.video.by, at });
    }
    if (this.popup && !this.popup.closed) this.popup.close();
    this.stream?.getTracks().forEach((t) => t.stop());
    delete window.ttkGame;
    this.player.destroy();
    this.root.replaceChildren();
    this.onExit(message);
  }
}
