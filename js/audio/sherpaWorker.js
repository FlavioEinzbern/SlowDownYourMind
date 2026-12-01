/**
 * Classic Web Worker for Sherpa-ONNX WASM Offline TTS.
 * Loads pre-compiled Sherpa-ONNX Emscripten WASM + VITS data bundle via importScripts
 * and runs inference completely off the main thread.
 */

const SHERPA_BASE =
  'https://huggingface.co/spaces/altoidsjedi/web-assembly-tts-sherpa-onnx-en/resolve/main';

let tts = null;
let loadPromise = null;

function initSherpa() {
  if (tts) return Promise.resolve(tts);
  if (loadPromise) return loadPromise;

  loadPromise = new Promise((resolve, reject) => {
    try {
      self.postMessage({
        type: 'status',
        message: 'Loading Sherpa-ONNX WASM runtime…',
        progress: 5,
      });

      self.Module = {
        locateFile: (path) => `${SHERPA_BASE}/${path}`,
        setStatus: (text) => {
          if (!text) return;
          const match = text.match(/\((\d+)\/(\d+)\)/);
          if (match) {
            const loaded = Number(match[1]);
            const total = Number(match[2]);
            const pct = total > 0 ? Math.round((loaded / total) * 100) : 0;
            self.postMessage({
              type: 'progress',
              progress: pct,
              message: 'Downloading Sherpa-ONNX WASM & voice bundle…',
            });
          } else {
            self.postMessage({
              type: 'status',
              message: text,
              progress: 15,
            });
          }
        },
        onRuntimeInitialized: () => {
          try {
            tts = createOfflineTts(self.Module);
            self.postMessage({
              type: 'ready',
              numSpeakers: tts.numSpeakers || 1,
              sampleRate: tts.sampleRate || 22050,
            });
            resolve(tts);
          } catch (err) {
            loadPromise = null;
            reject(err);
          }
        },
        onAbort: (reason) => {
          loadPromise = null;
          reject(new Error(`Sherpa-ONNX WASM aborted: ${reason}`));
        },
      };

      // Load vendored JS glue locally (proper JS MIME type); .wasm & .data load via locateFile (CORS=*)
      importScripts(
        './vendor/sherpa/sherpa-onnx-tts.js',
        './vendor/sherpa/sherpa-onnx-wasm-main-tts.js'
      );
    } catch (err) {
      loadPromise = null;
      reject(err);
    }
  });

  return loadPromise;
}

self.addEventListener('message', async (event) => {
  const { type, id, text, sid, speed } = event.data || {};

  if (type === 'init') {
    try {
      await initSherpa();
      self.postMessage({ type: 'init_done', id });
    } catch (err) {
      self.postMessage({ type: 'error', id, message: err?.message || String(err) });
    }
    return;
  }

  if (type === 'generate') {
    try {
      const engine = await initSherpa();
      const audio = engine.generate({
        text,
        sid: Number.isFinite(Number(sid)) ? Number(sid) : 0,
        speed: typeof speed === 'number' ? speed : 0.85,
      });

      const samples = new Float32Array(audio.samples);
      const sampleRate = audio.sampleRate || engine.sampleRate || 22050;

      self.postMessage(
        { type: 'audio', id, samples, sampleRate },
        [samples.buffer]
      );
    } catch (err) {
      self.postMessage({ type: 'error', id, message: err?.message || String(err) });
    }
  }
});
