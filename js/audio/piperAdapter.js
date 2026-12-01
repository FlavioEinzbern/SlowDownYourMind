/**
 * Piper TTS Web Adapter (VITS/ONNX via @mintplex-labs/piper-tts-web).
 * Supports native English, Spanish, and Portuguese voices offline after first download.
 *
 * Option B voice switching: terminates and respawns the Web Worker whenever voiceId
 * changes, bypassing piper-tts-web's TtsSession._instance singleton bug and freeing
 * 100% of the previous voice's ONNX WASM memory immediately.
 */

const PIPER_VOICES = {
  en: [
    { id: 'en_US-hfc_female-medium', name: 'HFC Female (US · Medium)', lang: 'en' },
    { id: 'en_US-amy-medium', name: 'Amy (US · Medium)', lang: 'en' },
    { id: 'en_US-lessac-medium', name: 'Lessac (US · Medium)', lang: 'en' },
    { id: 'en_US-ryan-medium', name: 'Ryan (US · Medium)', lang: 'en' },
    { id: 'en_GB-alba-medium', name: 'Alba (UK · Medium)', lang: 'en' },
    { id: 'en_GB-cori-medium', name: 'Cori (UK · Medium)', lang: 'en' },
  ],
  es: [
    { id: 'es_ES-davefx-medium', name: 'Davefx (ES · Medium)', lang: 'es' },
    { id: 'es_ES-sharvard-medium', name: 'Sharvard (ES · Medium)', lang: 'es' },
    { id: 'es_MX-ald-medium', name: 'Ald (MX · Medium)', lang: 'es' },
    { id: 'es_MX-claude-high', name: 'Claude (MX · High)', lang: 'es' },
  ],
  pt: [
    { id: 'pt_BR-faber-medium', name: 'Faber (PT-BR · Medium)', lang: 'pt' },
    { id: 'pt_BR-edresson-low', name: 'Edresson (PT-BR · Fast)', lang: 'pt' },
  ],
};

export class PiperAdapter {
  constructor(ambientEngine) {
    this.id = 'piper';
    this.ambientEngine = ambientEngine;
    this.worker = null;
    this.activeVoiceId = null;
    this.workerReady = false;
    this.initPromise = null;
    this.downloadedVoices = new Set();
    this.reqId = 0;
    this.pending = new Map();
    this.prefetchCache = new Map();
    this.activeSource = null;
    this.activeResolve = null;
    this.onProgress = null;
  }

  isReady(voiceId) {
    if (voiceId) {
      return this.downloadedVoices.has(voiceId);
    }
    return this.workerReady && this.activeVoiceId !== null;
  }

  getVoices(lang = 'en') {
    return PIPER_VOICES[lang] || PIPER_VOICES.en;
  }

  terminateWorker() {
    this.cancelPlaybackOnly();
    this.prefetchCache.clear();
    if (this.worker) {
      try {
        this.worker.terminate();
      } catch (_) {}
      this.worker = null;
    }
    // Reject any orphaned requests from the terminated worker cleanly
    for (const entry of this.pending.values()) {
      entry.reject(new Error('Piper voice changed'));
    }
    this.pending.clear();
    this.activeVoiceId = null;
    this.workerReady = false;
    this.initPromise = null;
  }

  spawnWorker() {
    const worker = new Worker(new URL('./piperWorker.js', import.meta.url), {
      type: 'module',
    });

    worker.onmessage = (event) => {
      if (this.worker !== worker) return; // Ignore stale messages after respawn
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
        if (msg.voiceId) this.downloadedVoices.add(msg.voiceId);
        this.workerReady = true;
        if (this.onProgress) {
          this.onProgress({ progress: 100, message: 'Ready', ready: true });
        }
        return;
      }

      if (msg.type === 'init_done') {
        if (msg.voiceId) this.downloadedVoices.add(msg.voiceId);
        this.workerReady = true;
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
          entry.resolve(msg.wavBuffer);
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

    worker.onerror = (err) => {
      if (this.worker !== worker) return;
      const error = new Error(err.message || 'Piper worker error');
      for (const entry of this.pending.values()) {
        entry.reject(error);
      }
      this.pending.clear();
      this.workerReady = false;
      this.initPromise = null;
    };

    this.worker = worker;
    return worker;
  }

  init({ voiceId, lang = 'en' } = {}) {
    const resolvedVoice = voiceId || this.getVoices(lang)[0]?.id || 'en_US-hfc_female-medium';

    // Already loaded and ready for this exact voice
    if (this.worker && this.activeVoiceId === resolvedVoice) {
      if (this.workerReady) return Promise.resolve();
      if (this.initPromise) return this.initPromise;
    }

    // Switching to a different Piper voice: terminate old worker to reset TtsSession & free WASM RAM
    if (this.worker && this.activeVoiceId !== resolvedVoice) {
      this.terminateWorker();
    }

    let worker;
    try {
      worker = this.worker || this.spawnWorker();
    } catch {
      return Promise.reject(
        new Error('Could not start Piper Web Worker. Run the app via http://localhost.')
      );
    }

    this.activeVoiceId = resolvedVoice;
    this.workerReady = false;

    const promise = new Promise((resolve, reject) => {
      const id = ++this.reqId;
      this.pending.set(id, { resolve, reject });
      worker.postMessage({ type: 'init', id, voiceId: resolvedVoice });
    }).catch((err) => {
      if (this.activeVoiceId === resolvedVoice) {
        this.initPromise = null;
        this.workerReady = false;
      }
      throw err;
    });

    this.initPromise = promise;
    return promise;
  }

  cacheKey(text, voiceId) {
    return `${voiceId}|${text}`;
  }

  generateWav(text, voiceId) {
    const key = this.cacheKey(text, voiceId);
    if (this.prefetchCache.has(key)) {
      return this.prefetchCache.get(key);
    }

    const promise = this.init({ voiceId }).then(
      () =>
        new Promise((resolve, reject) => {
          if (!this.worker || this.activeVoiceId !== voiceId) {
            reject(new Error('Piper voice changed'));
            return;
          }
          const id = ++this.reqId;
          this.pending.set(id, { resolve, reject });
          this.worker.postMessage({
            type: 'generate',
            id,
            text,
            voiceId,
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
    const resolvedVoice = voiceId || this.getVoices(lang)[0]?.id;
    if (!resolvedVoice || !text) return;
    // Only prefetch if this exact voice is already active and ready in the worker
    if (!this.workerReady || this.activeVoiceId !== resolvedVoice) return;
    this.generateWav(text, resolvedVoice).catch(() => {});
  }

  async speak(text, { voiceId, rate = 0.85, lang = 'en' } = {}) {
    this.cancelPlaybackOnly();

    const resolvedVoice = voiceId || this.getVoices(lang)[0]?.id || 'en_US-hfc_female-medium';
    const wavBuffer = await this.generateWav(text, resolvedVoice);
    const ctx = this.ambientEngine.ensureContext();
    // Slice so cached ArrayBuffer isn't detached if reused
    const audioBuffer = await ctx.decodeAudioData(wavBuffer.slice(0));

    return new Promise((resolve) => {
      const source = ctx.createBufferSource();
      source.buffer = audioBuffer;
      const safeRate = Math.max(0.6, Math.min(1.3, rate));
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
