/**
 * Transformers.js TTS Adapter (Microsoft SpeechT5 · English).
 * Runs entirely in-browser via Web Worker and plays Float32Array via Web Audio API.
 */

const TRANSFORMERS_VOICES = [
  { id: 'Xenova/speecht5_tts', name: 'Microsoft SpeechT5 (English)', lang: 'en' },
];

export class TransformersAdapter {
  constructor(ambientEngine) {
    this.id = 'transformers';
    this.ambientEngine = ambientEngine;
    this.worker = null;
    this.readyModels = new Set();
    this.reqId = 0;
    this.pending = new Map();
    this.prefetchCache = new Map();
    this.activeSource = null;
    this.activeResolve = null;
    this.onProgress = null;
  }

  isReady(modelId) {
    return modelId ? this.readyModels.has(modelId) : this.readyModels.size > 0;
  }

  getVoices() {
    return TRANSFORMERS_VOICES;
  }

  ensureWorker() {
    if (this.worker) return this.worker;
    this.worker = new Worker(new URL('./transformersWorker.js', import.meta.url), {
      type: 'module',
    });

    this.worker.onmessage = (event) => {
      const msg = event.data || {};
      if (msg.type === 'progress' || msg.type === 'status') {
        if (this.onProgress) {
          this.onProgress({
            progress: msg.progress ?? 0,
            message: msg.message || '',
          });
        }
        return;
      }

      if (msg.type === 'ready') {
        if (msg.modelId) this.readyModels.add(msg.modelId);
        if (this.onProgress) {
          this.onProgress({ progress: 100, message: 'Ready', ready: true });
        }
        return;
      }

      if (msg.type === 'init_done') {
        const entry = this.pending.get(msg.id);
        if (entry) {
          this.pending.delete(msg.id);
          entry.resolve();
        }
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
        }
      }
    };

    this.worker.onerror = (err) => {
      const error = new Error(err.message || 'Transformers.js worker error');
      for (const entry of this.pending.values()) {
        entry.reject(error);
      }
      this.pending.clear();
    };

    return this.worker;
  }

  init({ voiceId } = {}) {
    const modelId = voiceId || TRANSFORMERS_VOICES[0].id;
    if (this.readyModels.has(modelId)) return Promise.resolve();

    let worker;
    try {
      worker = this.ensureWorker();
    } catch {
      return Promise.reject(
        new Error('Could not start Transformers.js Web Worker. Run the app via http://localhost.')
      );
    }

    return new Promise((resolve, reject) => {
      const id = ++this.reqId;
      this.pending.set(id, { resolve, reject });
      worker.postMessage({ type: 'init', id, modelId });
    });
  }

  cacheKey(text, modelId) {
    return `${modelId}|${text}`;
  }

  generateBuffer(text, modelId) {
    const key = this.cacheKey(text, modelId);
    if (this.prefetchCache.has(key)) {
      return this.prefetchCache.get(key);
    }

    const promise = this.init({ voiceId: modelId }).then(
      () =>
        new Promise((resolve, reject) => {
          const id = ++this.reqId;
          this.pending.set(id, { resolve, reject });
          this.worker.postMessage({
            type: 'generate',
            id,
            text,
            modelId,
          });
        })
    );

    if (this.prefetchCache.size > 6) {
      const oldest = this.prefetchCache.keys().next().value;
      this.prefetchCache.delete(oldest);
    }
    this.prefetchCache.set(key, promise);
    return promise;
  }

  prefetch(text, { voiceId, lang = 'en' } = {}) {
    const modelId = voiceId || this.getVoices(lang)[0]?.id;
    if (!modelId || !this.readyModels.has(modelId) || !text) return;
    this.generateBuffer(text, modelId).catch(() => {});
  }

  async speak(text, { voiceId, rate = 0.85 } = {}) {
    this.cancelPlaybackOnly();

    const modelId = voiceId || TRANSFORMERS_VOICES[0].id;
    const { samples, sampleRate } = await this.generateBuffer(text, modelId);
    const ctx = this.ambientEngine.ensureContext();

    const audioBuffer = ctx.createBuffer(1, samples.length, sampleRate);
    audioBuffer.copyToChannel(samples, 0);

    return new Promise((resolve) => {
      const source = ctx.createBufferSource();
      source.buffer = audioBuffer;
      const safeRate = Math.max(0.65, Math.min(1.25, rate));
      source.playbackRate.value = safeRate;

      const gain = ctx.createGain();
      const now = ctx.currentTime;
      const dur = audioBuffer.duration / safeRate;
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
