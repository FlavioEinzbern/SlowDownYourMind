/**
 * Pure-JS playback state machine for timed speech + silent gaps.
 * States: 'idle' | 'loading' | 'speaking' | 'gap' | 'paused' | 'finished'
 */

export class SessionPlayer {
  constructor({ ambientEngine, onStateChange, onSegment, onGapTick, onError }) {
    this.ambientEngine = ambientEngine;
    this.onStateChange = onStateChange || (() => {});
    this.onSegment = onSegment || (() => {});
    this.onGapTick = onGapTick || (() => {});
    this.onError = onError || (() => {});

    this.state = 'idle';
    this.segments = [];
    this.index = 0;
    this.adapter = null;
    this.options = {};

    this.runToken = 0;
    this.gapTimer = null;
    this.gapRaf = null;
    this.gapStartedAt = 0;
    this.gapTotalMs = 0;
    this.gapRemainingMs = 0;
    this.pausedDuring = null; // 'speaking' | 'gap'
    this.wakeLock = null;
  }

  setState(next) {
    this.state = next;
    this.onStateChange(next);
  }

  async acquireWakeLock() {
    try {
      if ('wakeLock' in navigator && !this.wakeLock) {
        this.wakeLock = await navigator.wakeLock.request('screen');
        this.wakeLock.addEventListener('release', () => {
          this.wakeLock = null;
        });
      }
    } catch (_) {
      // Wake Lock is optional; ignore if unsupported or denied
    }
  }

  releaseWakeLock() {
    if (this.wakeLock) {
      this.wakeLock.release().catch(() => {});
      this.wakeLock = null;
    }
  }

  clearGapTimers() {
    if (this.gapTimer) {
      clearTimeout(this.gapTimer);
      this.gapTimer = null;
    }
    if (this.gapRaf) {
      cancelAnimationFrame(this.gapRaf);
      this.gapRaf = null;
    }
  }

  async start(segments, adapter, options = {}) {
    this.stop();
    if (!segments || segments.length === 0) return;

    const token = ++this.runToken;
    this.segments = segments;
    this.index = 0;
    this.adapter = adapter;
    this.options = options;

    this.setState('loading');
    this.ambientEngine.ensureContext();

    try {
      await adapter.init(options);
    } catch (err) {
      if (token !== this.runToken) return;
      this.setState('idle');
      this.onError(err?.message || 'Failed to initialize voice engine.');
      return;
    }

    if (token !== this.runToken) return;

    await this.acquireWakeLock();
    this.ambientEngine.setMode(options.ambientMode || 'room');
    this.ambientEngine.startBed();

    if (options.playChime) {
      this.ambientEngine.playChime({ gentle: true });
      await this.waitMs(1400, token);
      if (token !== this.runToken) return;
    }

    // Kick off prefetch for the first segment if supported
    this.prefetchAt(0);
    this.playCurrentSegment(token);
  }

  waitMs(ms, token) {
    return new Promise((resolve) => {
      setTimeout(() => {
        if (token === this.runToken) resolve();
      }, ms);
    });
  }

  prefetchAt(idx) {
    if (!this.adapter || idx >= this.segments.length) return;
    const seg = this.segments[idx];
    this.adapter.prefetch(seg.text, {
      voiceId: this.options.voiceId,
      rate: seg.rate,
      lang: this.options.lang,
    });
  }

  async playCurrentSegment(token) {
    if (token !== this.runToken) return;

    if (this.index >= this.segments.length) {
      this.finish(token);
      return;
    }

    const seg = this.segments[this.index];
    this.setState('speaking');
    this.onSegment({
      segment: seg,
      index: this.index,
      total: this.segments.length,
    });

    // Prefetch upcoming segment while current one speaks (especially helpful for Kokoro)
    this.prefetchAt(this.index + 1);

    try {
      await this.adapter.speak(seg.text, {
        voiceId: this.options.voiceId,
        rate: seg.rate,
        lang: this.options.lang,
      });
    } catch (err) {
      if (token !== this.runToken) return;
      this.stop();
      this.onError(err?.message || 'Voice playback failed.');
      return;
    }

    if (token !== this.runToken || this.state === 'paused') return;

    this.enterGap(seg.pauseMs, token);
  }

  enterGap(durationMs, token) {
    if (token !== this.runToken) return;
    this.setState('gap');
    this.gapTotalMs = Math.max(200, durationMs);
    this.gapRemainingMs = this.gapTotalMs;
    this.gapStartedAt = performance.now();

    // Ensure next segment is prefetched during the quiet gap
    this.prefetchAt(this.index + 1);

    const tick = () => {
      if (token !== this.runToken || this.state !== 'gap') return;
      const elapsed = performance.now() - this.gapStartedAt;
      const progress = Math.min(1, elapsed / this.gapTotalMs);
      this.onGapTick(progress, Math.max(0, this.gapTotalMs - elapsed));
      if (progress < 1) {
        this.gapRaf = requestAnimationFrame(tick);
      }
    };
    this.gapRaf = requestAnimationFrame(tick);

    this.gapTimer = setTimeout(() => {
      if (token !== this.runToken || this.state !== 'gap') return;
      this.clearGapTimers();
      this.onGapTick(1, 0);
      this.index += 1;
      this.playCurrentSegment(token);
    }, this.gapTotalMs);
  }

  pause() {
    if (this.state !== 'speaking' && this.state !== 'gap') return;

    this.pausedDuring = this.state;
    if (this.state === 'gap') {
      const elapsed = performance.now() - this.gapStartedAt;
      this.gapRemainingMs = Math.max(250, this.gapTotalMs - elapsed);
      this.clearGapTimers();
    } else if (this.state === 'speaking') {
      this.adapter?.cancel();
    }

    this.ambientEngine.stopBed();
    this.setState('paused');
  }

  updateOptions(patch = {}) {
    const prevVoiceId = this.options.voiceId;
    this.options = { ...this.options, ...patch };

    if (!this.adapter || this.state === 'idle' || this.state === 'finished') {
      return;
    }

    const voiceChanged =
      'voiceId' in patch && patch.voiceId !== prevVoiceId;

    if (!voiceChanged) return;

    // Clear stale prefetched buffers from the previous voice without killing an active gap
    if (this.adapter.prefetchCache && typeof this.adapter.prefetchCache.clear === 'function') {
      this.adapter.prefetchCache.clear();
    }

    // If paused or resting in a gap, pre-initialize & prefetch the new voice seamlessly
    if (this.state === 'gap' || this.state === 'paused') {
      const targetIdx = this.state === 'gap' ? this.index + 1 : this.index;
      const expectedVoice = this.options.voiceId;
      Promise.resolve(this.adapter.init(this.options))
        .then(() => {
          if (this.options.voiceId !== expectedVoice) return;
          if (this.state === 'gap' || this.state === 'paused') {
            this.prefetchAt(targetIdx);
          }
        })
        .catch(() => {
          // Any init error will be surfaced cleanly when the next segment actually plays
        });
    }
  }

  async resume() {
    if (this.state !== 'paused') return;

    const token = ++this.runToken;
    this.setState('loading');

    try {
      await this.adapter?.init(this.options);
    } catch (err) {
      if (token !== this.runToken) return;
      this.setState('paused');
      this.onError(err?.message || 'Failed to initialize voice.');
      return;
    }

    if (token !== this.runToken) return;

    this.ambientEngine.startBed();

    if (this.pausedDuring === 'gap') {
      this.enterGap(this.gapRemainingMs, token);
    } else {
      this.playCurrentSegment(token);
    }
  }

  finish(token) {
    if (token !== this.runToken) return;
    this.clearGapTimers();
    if (this.options.playChime) {
      this.ambientEngine.playChime({ gentle: false });
    }
    this.ambientEngine.stopBed();
    this.releaseWakeLock();
    this.setState('finished');
  }

  stop() {
    this.runToken += 1;
    this.clearGapTimers();
    this.adapter?.cancel();
    this.ambientEngine.stopBed();
    this.releaseWakeLock();
    this.index = 0;
    this.pausedDuring = null;
    this.onGapTick(0, 0);
    this.setState('idle');
  }
}
