/**
 * Kokoro Local Neural TTS Adapter.
 * Communicates with kokoroWorker.js, pre-buffers upcoming chunks during silent gaps,
 * and plays generated PCM buffers smoothly via Web Audio API with soft fade envelopes.
 */

const CURATED_KOKORO_VOICES = [
  { id: 'af_heart', name: 'Heart (Warm Female · EN)', lang: 'en' },
  { id: 'af_sky', name: 'Sky (Soft Female · EN)', lang: 'en' },
  { id: 'af_bella', name: 'Bella (Calm Female · EN)', lang: 'en' },
  { id: 'af_nicole', name: 'Nicole (Whisper Soft · EN)', lang: 'en' },
  { id: 'am_adam', name: 'Adam (Gentle Male · EN)', lang: 'en' },
  { id: 'am_michael', name: 'Michael (Deep Male · EN)', lang: 'en' },
  { id: 'bf_emma', name: 'Emma (British Calm · EN)', lang: 'en' },
  { id: 'bm_george', name: 'George (British Warm · EN)', lang: 'en' },
];

export class KokoroAdapter {
  constructor(ambientEngine) {
    this.id = 'kokoro';
    this.ambientEngine = ambientEngine;
    this.worker = null;
    this.ready = false;
    this.initPromise = null;
    this.reqId = 0;
    this.pending = new Map();
    this.prefetchCache = new Map(); // key -> Promise<{ samples, sampleRate }>
    this.activeSource = null;
    this.activeResolve = null;
    this.discoveredVoices = [];
    this.onProgress = null;
  }

  isReady() {
    return this.ready;
  }

  getVoices() {
    // Always return curated calm voices first; append any extra discovered voices
    const knownIds = new Set(CURATED_KOKORO_VOICES.map((v) => v.id));
    const extras = this.discoveredVoices
      .filter((id) => !knownIds.has(id))
      .map((id) => ({ id, name: `${id} (Kokoro)`, lang: 'en' }));
    return [...CURATED_KOKORO_VOICES, ...extras];
  }

  init() {
    if (this.ready) return Promise.resolve();
    if (this.initPromise) return this.initPromise;

    this.initPromise = new Promise((resolve, reject) => {
      try {
        this.worker = new Worker(new URL('./kokoroWorker.js', import.meta.url), {
          type: 'module',
        });
      } catch (err) {
        this.initPromise = null;
        reject(new Error('Could not start Kokoro Web Worker. Run the app via a local web server (http://localhost).'));
        return;
      }

      this.worker.onmessage = (event) => {
        const msg = event.data || {};
        if (msg.type === 'progress' || msg.type === 'status') {
          if (this.onProgress) {
            this.onProgress({
              progress: msg.progress ?? 0,
              message: msg.message || msg.file || '',
            });
          }
          return;
        }

        if (msg.type === 'ready') {
          this.ready = true;
          if (Array.isArray(msg.voices)) {
            this.discoveredVoices = msg.voices;
          }
          if (this.onProgress) {
            this.onProgress({ progress: 100, message: 'Ready', ready: true });
          }
          resolve();
          return;
        }

        if (msg.type === 'audio') {
          const entry = this.pending.get(msg.id);
          if (entry) {
            this.pending.delete(msg.id);
            entry.resolve({ samples: msg.samples, sampleRate: msg.sampleRate });
          }
          return;
        }

        if (msg.type === 'error') {
          if (msg.id && this.pending.has(msg.id)) {
            const entry = this.pending.get(msg.id);
            this.pending.delete(msg.id);
            entry.reject(new Error(msg.message));
          } else if (!this.ready) {
            this.initPromise = null;
            reject(new Error(msg.message));
          }
        }
      };

      this.worker.onerror = (err) => {
        if (!this.ready) {
          this.initPromise = null;
          reject(new Error(err.message || 'Kokoro worker error'));
        }
      };

      this.worker.postMessage({ type: 'init' });
    });

    return this.initPromise;
  }

  cacheKey(text, voiceId, rate) {
    return `${voiceId || 'af_heart'}|${rate}|${text}`;
  }

  generateBuffer(text, { voiceId = 'af_heart', rate = 0.85 } = {}) {
    const key = this.cacheKey(text, voiceId, rate);
    if (this.prefetchCache.has(key)) {
      return this.prefetchCache.get(key);
    }

    const promise = this.init().then(
      () =>
        new Promise((resolve, reject) => {
          const id = ++this.reqId;
          this.pending.set(id, { resolve, reject });
          this.worker.postMessage({
            type: 'generate',
            id,
            text,
            voice: voiceId || 'af_heart',
            speed: rate,
          });
        })
    );

    // Keep cache bounded so memory stays tiny during long sessions
    if (this.prefetchCache.size > 6) {
      const oldestKey = this.prefetchCache.keys().next().value;
      this.prefetchCache.delete(oldestKey);
    }
    this.prefetchCache.set(key, promise);
    return promise;
  }

  /**
   * Called during the silent gap to silently synthesize the upcoming chunk in advance.
   */
  prefetch(text, opts) {
    if (!this.ready || !text) return;
    this.generateBuffer(text, opts).catch(() => {
      // Prefetch failures are handled when speak() actually requests it
    });
  }

  async speak(text, opts = {}) {
    this.cancelPlaybackOnly();

    const { samples, sampleRate } = await this.generateBuffer(text, opts);
    const ctx = this.ambientEngine.ensureContext();

    const audioBuffer = ctx.createBuffer(1, samples.length, sampleRate);
    audioBuffer.copyToChannel(samples, 0);

    return new Promise((resolve) => {
      const source = ctx.createBufferSource();
      source.buffer = audioBuffer;

      // Soft 12ms fade-in/out prevents any micro-clicks at word boundaries
      const gain = ctx.createGain();
      const now = ctx.currentTime;
      const dur = audioBuffer.duration;
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(1.0, now + Math.min(0.015, dur / 4));
      if (dur > 0.04) {
        gain.gain.setValueAtTime(1.0, now + dur - 0.015);
        gain.gain.linearRampToValueAtTime(0.001, now + dur);
      }

      source.connect(gain);
      gain.connect(ctx.destination);

      this.activeSource = source;
      this.activeResolve = resolve;

      source.onended = () => {
        if (this.activeSource === source) {
          this.activeSource = null;
          this.activeResolve = null;
        }
        resolve();
      };

      source.start(now);
    });
  }

  cancelPlaybackOnly() {
    if (this.activeSource) {
      try {
        this.activeSource.stop();
        this.activeSource.disconnect();
      } catch (_) {}
      this.activeSource = null;
    }
    if (this.activeResolve) {
      const fn = this.activeResolve;
      this.activeResolve = null;
      fn();
    }
  }

  cancel() {
    this.cancelPlaybackOnly();
    this.prefetchCache.clear();
  }
}
