// The tab in which YouTube's own player runs, with nothing drawn over it. The picture of this tab is
// shared with the game window (play.html), which shows it a few seconds later with the race on top.
// Nothing is downloaded or stored: the game window sees what this tab shows, while it shows it.

import { YouTubePlayer } from '../source/youtube.js';
import { markBlocked, rememberVideo } from './videos.js';

const TITLE_GONE = 2.5; // s after the start: the player has hidden the title and its controls
const BAR_AND_FRAME = 72; // px a popup window needs above the page

const LAYOUT = `
<div class="tube">
  <div class="tube-view"><div class="tube-frame"><div></div></div></div>
  <div class="tube-bar">
    <div class="say"><b></b><small></small></div>
    <button data-do="back">메뉴로</button>
    <button data-do="go" class="primary" disabled>시작하기</button>
  </div>
</div>`;

/** Why this browser cannot race YouTube videos, or '' when it can. */
export function missingForYouTube() {
  const ok = navigator.mediaDevices?.getDisplayMedia && 'CropTarget' in window && 'MediaStreamTrackProcessor' in window && 'VideoEncoder' in window;
  return ok ? '' : 'YouTube 영상으로 달리려면 PC용 Chrome이나 Edge 최신 버전이 필요합니다. 내 동영상 파일은 다른 브라우저에서도 됩니다.';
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
    root.innerHTML = LAYOUT;
    this.frame = root.querySelector('.tube-frame');
    this.title = root.querySelector('.say b');
    this.text = root.querySelector('.say small');
    this.go = root.querySelector('[data-do=go]');
    this.back = root.querySelector('[data-do=back]');
    this.back.addEventListener('click', () => this.exit());
    this.player = new YouTubePlayer(this.frame.firstElementChild);
    this.#say('영상을 불러오는 중…', '');
    this.#load();
  }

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
    this.#say(
      this.player.title || this.video.title || '준비됐습니다',
      '재생 막대로 시작할 곳을 고를 수 있습니다. 시작하기를 누르고, 이어서 뜨는 창에서 이 탭의 공유를 허용해 주세요. 탭 오디오도 함께 켜 두세요.',
      '시작하기',
      () => this.#share(),
    );
  }

  async #share() {
    this.go.disabled = true;
    this.#say('이 탭의 공유를 허용해 주세요', '게임이 앞길을 읽으려면 이 탭의 화면이 필요합니다. 화면은 이 컴퓨터 안에서만 쓰입니다.');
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
      this.#invite();
      this.text.textContent = other ? '다른 화면이 공유됐습니다. 다시 눌러 이 탭을 골라 주세요.' : '공유가 허용되지 않았습니다. 다시 눌러 이 탭의 공유를 허용해 주세요.';
      return;
    }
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
      exit: () => this.exit(),
    };
    // The click may still count, unless the user took more than a few seconds to answer.
    if (!(navigator.userActivation?.isActive && this.#openGame())) {
      this.#say('이제 게임 창을 여세요', '게임은 새 창에서 달립니다. 이 탭은 영상을 틀어 주는 곳이니 닫지 마세요.', '게임 창 열기', () => {
        if (!this.#openGame()) this.text.textContent = '브라우저가 새 창을 막았습니다. 주소창 오른쪽의 팝업 차단 표시를 눌러 허용한 뒤 다시 눌러 주세요.';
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
    const popup = window.open('./play.html', 'ttk-game', `popup,width=${width},height=${height},left=${availLeft + Math.floor((availWidth - width) / 2)},top=${availTop}`);
    if (!popup) return false;
    this.popup = popup;
    this.#say('게임 창에서 달리는 중', '이 탭은 영상을 틀어 주는 곳입니다. 게임이 끝날 때까지 닫지 마세요. 광고가 나오면 여기서 건너뛸 수 있습니다.', '게임 창 보기', () => popup.focus());
    this.back.textContent = '그만하기';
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
