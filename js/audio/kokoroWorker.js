/**
 * Web Worker for local Kokoro-82M Neural TTS via kokoro-js (ONNX / WebGPU / WASM).
 * Keeps model loading and neural inference completely off the UI thread.
 */

const KOKORO_CDN = 'https://cdn.jsdelivr.net/npm/kokoro-js@1.2.1/dist/kokoro.web.js';
const MODEL_ID = 'onnx-community/Kokoro-82M-v1.0-ONNX';

let tts = null;
let loadPromise = null;

async function detectDevice() {
  try {
    if (typeof navigator !== 'undefined' && 'gpu' in navigator) {
      const adapter = await navigator.gpu.requestAdapter();
      if (adapter) return 'webgpu';
    }
  } catch (_) {
    // Fallback cleanly to WASM
  }
  return 'wasm';
}

async function loadModel() {
  if (tts) return tts;
  if (loadPromise) return loadPromise;

  loadPromise = (async () => {
    self.postMessage({ type: 'status', message: 'Importing Kokoro runtime…', progress: 5 });
    const { KokoroTTS } = await import(KOKORO_CDN);
    const device = await detectDevice();
    const dtype = device === 'webgpu' ? 'fp32' : 'q8';

    self.postMessage({
      type: 'status',
      message: `Loading Kokoro-82M (${device.toUpperCase()})…`,
      progress: 12,
    });

    const instance = await KokoroTTS.from_pretrained(MODEL_ID, {
      dtype,
      device,
      progress_callback: (info) => {
        if (info && typeof info.progress === 'number') {
          self.postMessage({
            type: 'progress',
            progress: Math.round(info.progress),
            file: info.file || '',
          });
        }
      },
    });

    tts = instance;

    let voices = [];
    try {
      const listed = tts.voices || (typeof tts.list_voices === 'function' ? tts.list_voices() : null);
      if (listed && typeof listed === 'object') {
        voices = Array.isArray(listed) ? listed : Object.keys(listed);
      }
    } catch (_) {}

    self.postMessage({ type: 'ready', device, voices });
    return tts;
  })().catch((err) => {
    loadPromise = null;
    throw err;
  });

  return loadPromise;
}

self.addEventListener('message', async (event) => {
  const { type, id, text, voice, speed } = event.data || {};

  if (type === 'init') {
    try {
      await loadModel();
    } catch (err) {
      self.postMessage({ type: 'error', id, message: err?.message || String(err) });
    }
    return;
  }

  if (type === 'generate') {
    try {
      const model = await loadModel();
      const audio = await model.generate(text, {
        voice: voice || 'af_heart',
        speed: typeof speed === 'number' ? speed : 0.85,
      });

      const samples = new Float32Array(audio.audio);
      const sampleRate = audio.sampling_rate || 24000;

      self.postMessage(
        {
          type: 'audio',
          id,
          samples,
          sampleRate,
        },
        [samples.buffer]
      );
    } catch (err) {
      self.postMessage({ type: 'error', id, message: err?.message || String(err) });
    }
  }
});
