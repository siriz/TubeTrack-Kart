// YouTube URL parsing and IFrame Player API lifecycle.
// Streaming only: the video is played through the official embed, never downloaded.

const ID_PATTERN = /^[A-Za-z0-9_-]{11}$/;

/**
 * Extracts an 11-character video id (and optional start time) from the URL forms people paste:
 * watch?v=, youtu.be/, /shorts/, /embed/, /live/, m.youtube.com, music.youtube.com, or a bare id.
 */
export function parseYouTubeUrl(input) {
  const text = (input ?? '').trim();
  if (ID_PATTERN.test(text)) return { videoId: text, startSeconds: 0 };

  let url;
  try {
    url = new URL(text.startsWith('http') ? text : `https://${text}`);
  } catch {
    return null;
  }
  const host = url.hostname.replace(/^www\.|^m\.|^music\./, '');
  let videoId = null;

  if (host === 'youtu.be') {
    videoId = url.pathname.split('/')[1];
  } else if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
    if (url.pathname === '/watch') videoId = url.searchParams.get('v');
    else {
      const match = url.pathname.match(/^\/(shorts|embed|live|v)\/([^/?#]+)/);
      if (match) videoId = match[2];
    }
  }
  if (!videoId || !ID_PATTERN.test(videoId)) return null;
  return { videoId, startSeconds: parseStartTime(url.searchParams.get('t') ?? url.searchParams.get('start')) };
}

function parseStartTime(value) {
  if (!value) return 0;
  if (/^\d+$/.test(value)) return Number(value);
  const match = value.match(/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/);
  if (!match) return 0;
  return Number(match[1] ?? 0) * 3600 + Number(match[2] ?? 0) * 60 + Number(match[3] ?? 0);
}

let apiPromise = null;

function withTimeout(promise, ms, message) {
  return Promise.race([promise, new Promise((_, reject) => setTimeout(() => reject(new Error(message)), ms))]);
}

function loadIframeApi() {
  if (window.YT?.Player) return Promise.resolve(window.YT);
  if (apiPromise) return apiPromise;
  apiPromise = new Promise((resolve, reject) => {
    const previous = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      previous?.();
      resolve(window.YT);
    };
    const script = document.createElement('script');
    script.src = 'https://www.youtube.com/iframe_api';
    script.async = true;
    script.onerror = () => {
      apiPromise = null; // the next try loads it again
      script.remove();
      reject(new Error('YouTube 플레이어를 불러오지 못했습니다. 인터넷 연결이나 광고 차단 프로그램을 확인해 주세요.'));
    };
    document.head.append(script);
  });
  return apiPromise;
}

const ERRORS = {
  2: '영상 주소가 올바르지 않습니다.',
  5: 'YouTube 플레이어가 이 영상을 재생하지 못했습니다. 다른 영상을 골라 주세요.',
  100: '삭제되었거나 비공개인 영상입니다.',
  101: '올린 사람이 YouTube 밖에서는 재생하지 못하게 한 영상입니다. 다른 영상을 골라 주세요.',
  153: 'YouTube가 이 페이지를 확인하지 못했습니다. 주소창이 https:// 또는 http://localhost 로 시작하는지, 추적 차단 확장 프로그램이 막고 있지 않은지 확인해 주세요.',
};
const PLAYING = 1;
const ENDED = 0;

/** Thin wrapper around YT.Player: readiness as a promise, errors in words. */
export class YouTubePlayer {
  /** @param element is replaced by the player's iframe */
  constructor(element) {
    this.element = element;
    this.player = null;
    this.onError = null; // ({ message, blocked })
  }

  /** Loads the video without starting it. Rejects if the player does not come up within timeoutMs. */
  async load(videoId, startSeconds = 0, timeoutMs = 20000) {
    const YT = await withTimeout(loadIframeApi(), timeoutMs, 'YouTube 플레이어를 불러오지 못했습니다. 인터넷 연결이나 광고 차단 프로그램을 확인해 주세요.');
    await withTimeout(new Promise((resolve) => {
      this.player = new YT.Player(this.element, {
        width: '100%',
        height: '100%',
        videoId,
        playerVars: {
          autoplay: 0,
          controls: 1, // the user may choose where to start
          fs: 0,
          iv_load_policy: 3,
          rel: 0,
          playsinline: 1,
          start: Math.floor(startSeconds),
        },
        events: {
          onReady: resolve,
          onError: ({ data }) => this.onError?.({ message: ERRORS[data === 150 ? 101 : data] ?? `YouTube 오류 ${data}`, blocked: [100, 101, 150].includes(data) }),
        },
      });
    }), timeoutMs, 'YouTube 플레이어가 준비되지 않았습니다. 잠시 뒤 다시 시도해 주세요.');
  }

  play() {
    this.player?.unMute?.();
    this.player?.playVideo?.();
  }

  pause() { this.player?.pauseVideo?.(); }
  mute(on) { if (on) this.player?.mute?.(); else this.player?.unMute?.(); }
  /** False while an ad runs, the video buffers or is paused. */
  get playing() { return this.player?.getPlayerState?.() === PLAYING; }
  get ended() { return this.player?.getPlayerState?.() === ENDED; }
  get time() { return this.player?.getCurrentTime?.() ?? 0; }
  /** Length in s, 0 when unknown. */
  get duration() { return this.player?.getDuration?.() ?? 0; }
  get title() { return this.player?.getVideoData?.()?.title ?? ''; }
  get author() { return this.player?.getVideoData?.()?.author ?? ''; }

  destroy() {
    this.player?.destroy?.();
    this.player = null;
  }
}
