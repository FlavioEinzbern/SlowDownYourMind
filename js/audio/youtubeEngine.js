/**
 * YouTube IFrame Player API background audio engine.
 * - Lazily loads https://www.youtube.com/iframe_api only when needed
 * - Supports curated tracks + arbitrary YouTube URLs / video IDs
 * - Smooth volume fade-in / fade-out and optional speech auto-ducking
 * - Seamless looping for videos of any length
 */

export const CURATED_YOUTUBE_TRACKS = [
  { id: 'RqzGzwTY-6w', labelKey: 'ytTrackBrown' },
  { id: 'Og40mpl8VNc', labelKey: 'ytTrackWhite' },
  { id: 'HWgOhngBGZo', labelKey: 'ytTrackRain' },
  { id: 'xIhQSvwlxEM', labelKey: 'ytTrackOcean' },
];

const VIDEO_ID_RE = /^[a-zA-Z0-9_-]{11}$/;
const DUCK_MULTIPLIER = 0.35;

/**
 * Extracts an 11-character YouTube video ID from common YouTube URL formats or raw IDs.
 */
export function extractYouTubeId(rawInput) {
  if (!rawInput || typeof rawInput !== 'string') return null;
  const trimmed = rawInput.trim();
  if (!trimmed) return null;

  if (VIDEO_ID_RE.test(trimmed)) {
    return trimmed;
  }

  let candidate = trimmed;
  if (!/^https?:\/\//i.test(candidate)) {
    candidate = `https://${candidate}`;
  }

  try {
    const url = new URL(candidate);
    const host = url.hostname.replace(/^www\./i, '').toLowerCase();

    if (host === 'youtu.be') {
      const seg = url.pathname.split('/').filter(Boolean)[0];
      return seg && VIDEO_ID_RE.test(seg) ? seg : null;
    }

    if (
      host === 'youtube.com' ||
      host === 'm.youtube.com' ||
      host === 'music.youtube.com' ||
      host === 'youtube-nocookie.com'
    ) {
      const vParam = url.searchParams.get('v');
      if (vParam && VIDEO_ID_RE.test(vParam)) {
        return vParam;
      }

      const parts = url.pathname.split('/').filter(Boolean);
      if (parts.length >= 2 && ['embed', 'shorts', 'live', 'v'].includes(parts[0])) {
        return VIDEO_ID_RE.test(parts[1]) ? parts[1] : null;
      }
    }
  } catch {
    return null;
  }

  return null;
}

/**
 * Fetches basic title/author metadata via YouTube's public oEmbed endpoint.
 */
export async function fetchYouTubeMeta(videoId, { timeoutMs = 4500 } = {}) {
  if (!videoId || !VIDEO_ID_RE.test(videoId)) return null;
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;

  try {
    const endpoint = `https://www.youtube.com/oembed?url=${encodeURIComponent(
      `https://www.youtube.com/watch?v=${videoId}`
    )}&format=json`;
    const res = await fetch(endpoint, controller ? { signal: controller.signal } : undefined);
    if (!res.ok) return null;
    const data = await res.json();
    return {
      title: data?.title || '',
      author: data?.author_name || '',
    };
  } catch {
    return null;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

let ytApiPromise = null;

function loadYouTubeIframeAPI() {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('Window unavailable'));
  }
  if (window.YT && typeof window.YT.Player === 'function') {
    return Promise.resolve(window.YT);
  }
  if (ytApiPromise) {
    return ytApiPromise;
  }

  ytApiPromise = new Promise((resolve, reject) => {
    const prevReady = window.onYouTubeIframeAPIReady;
    const timeout = setTimeout(() => {
      ytApiPromise = null;
      reject(new Error('YOUTUBE_API_TIMEOUT'));
    }, 12000);

    window.onYouTubeIframeAPIReady = () => {
      clearTimeout(timeout);
      if (typeof prevReady === 'function') {
        try {
          prevReady();
        } catch (_) {}
      }
      if (window.YT && typeof window.YT.Player === 'function') {
        resolve(window.YT);
      } else {
        ytApiPromise = null;
        reject(new Error('YOUTUBE_API_FAILED'));
      }
    };

    const existing = document.querySelector('script[src*="youtube.com/iframe_api"]');
    if (!existing) {
      const script = document.createElement('script');
      script.src = 'https://www.youtube.com/iframe_api';
      script.async = true;
      script.onerror = () => {
        clearTimeout(timeout);
        ytApiPromise = null;
        reject(new Error('YOUTUBE_API_NETWORK'));
      };
      document.head.appendChild(script);
    }
  });

  return ytApiPromise;
}

export class YouTubeEngine {
  constructor({ containerId, onStateChange, onError } = {}) {
    this.containerId = containerId;
    this.onStateChange = onStateChange || (() => {});
    this.onError = onError || (() => {});

    this.player = null;
    this.ready = false;
    this.creatingPromise = null;

    this.videoId = null;
    this.loadedVideoId = null;

    this.baseVolume = 30;
    this.duckFactor = 1.0;
    this.currentVolume = 0;

    this.fadeRaf = null;
    this.fadeToken = 0;

    this.isPlaying = false;
    this.isBuffering = false;
    this.pendingPlay = false;
    this.pendingFadeMs = 1100;
    this.isFadingOut = false;
  }

  getTargetVolume() {
    return Math.round(Math.max(0, Math.min(100, this.baseVolume * this.duckFactor)));
  }

  emitState() {
    this.onStateChange({
      isPlaying: this.isPlaying,
      isBuffering: this.isBuffering,
      videoId: this.videoId,
      ready: this.ready,
    });
  }

  cancelFade() {
    this.fadeToken += 1;
    if (this.fadeRaf !== null) {
      cancelAnimationFrame(this.fadeRaf);
      this.fadeRaf = null;
    }
    this.isFadingOut = false;
  }

  applyPlayerVolume(vol) {
    const clamped = Math.round(Math.max(0, Math.min(100, vol)));
    this.currentVolume = clamped;
    if (this.player && this.ready) {
      try {
        if (clamped > 0 && typeof this.player.isMuted === 'function' && this.player.isMuted()) {
          this.player.unMute();
        }
        this.player.setVolume(clamped);
      } catch (_) {}
    }
  }

  rampVolume(fromVol, toVol, durationMs, onDone, { fadingOut = false } = {}) {
    this.cancelFade();
    this.isFadingOut = fadingOut;
    const token = this.fadeToken;

    if (!this.player || !this.ready || durationMs <= 0 || Math.abs(toVol - fromVol) < 0.5) {
      this.isFadingOut = false;
      this.applyPlayerVolume(toVol);
      if (onDone) onDone();
      return;
    }

    const start = performance.now();
    const step = (now) => {
      if (token !== this.fadeToken) return;
      const t = Math.min(1, (now - start) / durationMs);
      // Smooth sine ease-in-out
      const eased = 0.5 - 0.5 * Math.cos(t * Math.PI);
      const next = fromVol + (toVol - fromVol) * eased;
      this.applyPlayerVolume(next);

      if (t < 1) {
        this.fadeRaf = requestAnimationFrame(step);
      } else {
        this.fadeRaf = null;
        this.isFadingOut = false;
        this.applyPlayerVolume(toVol);
        if (onDone) onDone();
      }
    };

    this.fadeRaf = requestAnimationFrame(step);
  }

  setBaseVolume(volume) {
    this.baseVolume = Math.max(0, Math.min(100, Number(volume) || 0));
    if (this.ready && this.isPlaying && !this.isFadingOut) {
      this.cancelFade();
      this.applyPlayerVolume(this.getTargetVolume());
    }
  }

  setDucked(ducked, durationMs = 420) {
    const nextFactor = ducked ? DUCK_MULTIPLIER : 1.0;
    if (this.duckFactor === nextFactor) return;
    this.duckFactor = nextFactor;

    if (this.ready && this.isPlaying && !this.isFadingOut) {
      this.rampVolume(this.currentVolume, this.getTargetVolume(), durationMs);
    }
  }

  async ensurePlayer(initialVideoId) {
    if (this.player && this.ready) return this.player;
    if (this.creatingPromise) return this.creatingPromise;

    this.creatingPromise = (async () => {
      let YT;
      try {
        YT = await loadYouTubeIframeAPI();
      } catch (err) {
        this.creatingPromise = null;
        this.onError({ code: err?.message || 'YOUTUBE_API_NETWORK' });
        throw err;
      }

      const mount = document.getElementById(this.containerId);
      if (!mount) {
        this.creatingPromise = null;
        throw new Error('YouTube player container missing');
      }

      const playerVars = {
        autoplay: 0,
        controls: 1,
        modestbranding: 1,
        rel: 0,
        playsinline: 1,
        fs: 0,
        loop: 1,
        playlist: initialVideoId,
      };

      if (window.location.protocol.startsWith('http') && window.location.origin !== 'null') {
        playerVars.origin = window.location.origin;
      }

      await new Promise((resolve) => {
        this.player = new YT.Player(this.containerId, {
          width: '100%',
          height: '100%',
          videoId: initialVideoId,
          playerVars,
          events: {
            onReady: () => {
              this.ready = true;
              this.loadedVideoId = initialVideoId;
              this.applyPlayerVolume(this.pendingPlay ? 0 : this.getTargetVolume());
              resolve();
              this.emitState();

              if (this.pendingPlay && this.videoId) {
                this.startInternalPlay(this.pendingFadeMs);
              } else if (this.videoId && this.videoId !== this.loadedVideoId) {
                this.cueInternal(this.videoId);
              }
            },
            onStateChange: (event) => this.handlePlayerState(event.data),
            onError: (event) => this.handlePlayerError(event.data),
          },
        });
      });

      this.creatingPromise = null;
      return this.player;
    })();

    return this.creatingPromise;
  }

  handlePlayerState(ytState) {
    const PS = window.YT?.PlayerState;
    if (!PS) return;

    if (ytState === PS.ENDED) {
      // Explicitly loop even when switched dynamically via loadVideoById
      if (this.videoId && this.player && this.ready) {
        try {
          this.player.seekTo(0, true);
          this.player.playVideo();
        } catch (_) {}
      }
      return;
    }

    if (ytState === PS.PLAYING) {
      this.isPlaying = true;
      this.isBuffering = false;
      this.pendingPlay = false;

      // If started directly from inside the YouTube iframe while volume was 0, fade up cleanly
      if (!this.isFadingOut && this.fadeRaf === null) {
        const target = this.getTargetVolume();
        if (this.currentVolume !== target) {
          this.rampVolume(this.currentVolume, target, 650);
        }
      }
      this.emitState();
      return;
    }

    if (ytState === PS.BUFFERING) {
      this.isBuffering = true;
      this.emitState();
      return;
    }

    if (ytState === PS.PAUSED) {
      this.pendingPlay = false;
      this.isPlaying = false;
      this.isBuffering = false;
      this.emitState();
      return;
    }

    if (ytState === PS.CUED || ytState === PS.UNSTARTED) {
      if (!this.pendingPlay) {
        this.isPlaying = false;
        this.isBuffering = false;
      }
      this.emitState();
    }
  }

  handlePlayerError(code) {
    this.cancelFade();
    this.pendingPlay = false;
    this.isPlaying = false;
    this.isBuffering = false;
    this.emitState();
    this.onError({ code });
  }

  cueInternal(videoId) {
    if (!this.player || !this.ready || !videoId) return;
    try {
      this.loadedVideoId = videoId;
      this.player.cueVideoById(videoId);
    } catch (_) {}
  }

  startInternalPlay(fadeMs = 1100) {
    if (!this.player || !this.ready || !this.videoId) return;

    const PS = window.YT?.PlayerState;
    let currentState = -1;
    try {
      currentState = this.player.getPlayerState();
    } catch (_) {}

    const sameVideo = this.loadedVideoId === this.videoId;
    const alreadyActive = sameVideo && PS && (currentState === PS.PLAYING || currentState === PS.BUFFERING);

    this.isFadingOut = false;

    if (alreadyActive) {
      // Seamlessly ramp from current volume (e.g., resuming mid-fade or transitioning from preview)
      this.isPlaying = true;
      this.pendingPlay = false;
      this.rampVolume(this.currentVolume, this.getTargetVolume(), Math.min(fadeMs, 700));
      this.emitState();
      return;
    }

    try {
      this.cancelFade();
      this.applyPlayerVolume(0);
      if (typeof this.player.unMute === 'function') {
        this.player.unMute();
      }
      this.pendingPlay = true;
      this.isBuffering = true;
      if (!sameVideo) {
        this.loadedVideoId = this.videoId;
        this.player.loadVideoById(this.videoId);
      } else {
        this.player.playVideo();
      }
      this.isPlaying = true;
      this.rampVolume(0, this.getTargetVolume(), fadeMs);
      this.emitState();
    } catch (_) {}
  }

  /**
   * Selects a video ID. If autoplay is true, starts playback immediately with fade-in;
   * otherwise cues the video cleanly in the mini-player.
   */
  async loadVideo(videoId, { autoplay = false, fadeMs = 1100 } = {}) {
    if (!videoId) {
      this.videoId = null;
      this.pause({ fadeMs: 350 });
      return;
    }

    const changed = this.videoId !== videoId;
    this.videoId = videoId;

    if (autoplay) {
      this.play({ fadeMs });
      return;
    }

    this.pendingPlay = false;
    if (this.player && this.ready) {
      if (changed || this.loadedVideoId !== videoId) {
        this.cancelFade();
        this.isPlaying = false;
        this.cueInternal(videoId);
        this.emitState();
      }
    } else {
      try {
        await this.ensurePlayer(videoId);
      } catch (_) {}
    }
  }

  /**
   * Starts or resumes playback with a gentle fade-in.
   */
  play({ fadeMs = 1100 } = {}) {
    if (!this.videoId) return;
    this.pendingPlay = true;
    this.pendingFadeMs = fadeMs;
    this.isFadingOut = false;

    if (this.player && this.ready) {
      this.startInternalPlay(fadeMs);
    } else {
      this.isBuffering = true;
      this.emitState();
      this.ensurePlayer(this.videoId).catch(() => {});
    }
  }

  /**
   * Softly fades out and pauses playback without unloading the video.
   */
  pause({ fadeMs = 600 } = {}) {
    this.pendingPlay = false;

    if (!this.player || !this.ready) {
      this.cancelFade();
      this.isPlaying = false;
      this.isBuffering = false;
      this.emitState();
      return;
    }

    if (!this.isPlaying && !this.isBuffering) {
      this.cancelFade();
      this.emitState();
      return;
    }

    this.rampVolume(
      this.currentVolume,
      0,
      fadeMs,
      () => {
        try {
          this.player.pauseVideo();
        } catch (_) {}
        this.isPlaying = false;
        this.isBuffering = false;
        this.emitState();
      },
      { fadingOut: true }
    );
  }

  stop({ fadeMs = 750 } = {}) {
    this.duckFactor = 1.0;
    this.pause({ fadeMs });
  }
}
