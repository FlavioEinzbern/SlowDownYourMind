/**
 * Web Worker for Transformers.js (@huggingface/transformers) local TTS.
 * Runs Microsoft SpeechT5 (English) via ONNX/WASM/WebGPU off the main thread.
 */

const TRANSFORMERS_CDN =
  'https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.5.1/dist/transformers.min.js';
const SPEECHT5_EMBEDDINGS =
  'https://huggingface.co/datasets/Xenova/transformers.js-docs/resolve/main/speaker_embeddings.bin';

let transformersMod = null;
const pipelines = new Map(); // modelId -> Promise<synthesizer>

async function ensureTransformers() {
  if (transformersMod) return transformersMod;
  self.postMessage({ type: 'status', message: 'Importing Transformers.js…', progress: 5 });
  transformersMod = await import(TRANSFORMERS_CDN);
  return transformersMod;
}

async function getSynthesizer(modelId) {
  if (pipelines.has(modelId)) return pipelines.get(modelId);

  const loadPromise = (async () => {
    const { pipeline } = await ensureTransformers();
    self.postMessage({
      type: 'status',
      message: `Loading ${modelId}…`,
      progress: 12,
    });

    const synth = await pipeline('text-to-speech', modelId, {
      progress_callback: (info) => {
        if (info && typeof info.progress === 'number') {
          self.postMessage({
            type: 'progress',
            progress: Math.round(info.progress),
            message: info.file ? `Loading ${info.file}…` : `Loading ${modelId}…`,
          });
        }
      },
    });

    self.postMessage({ type: 'ready', modelId });
    return synth;
  })().catch((err) => {
    pipelines.delete(modelId);
    throw err;
  });

  pipelines.set(modelId, loadPromise);
  return loadPromise;
}

self.addEventListener('message', async (event) => {
  const { type, id, text, modelId } = event.data || {};
  const targetModel = modelId || 'Xenova/speecht5_tts';

  if (type === 'init') {
    try {
      await getSynthesizer(targetModel);
      self.postMessage({ type: 'init_done', id, modelId: targetModel });
    } catch (err) {
      self.postMessage({ type: 'error', id, message: err?.message || String(err) });
    }
    return;
  }

  if (type === 'generate') {
    try {
      const synth = await getSynthesizer(targetModel);
      const options =
        targetModel === 'Xenova/speecht5_tts'
          ? { speaker_embeddings: SPEECHT5_EMBEDDINGS }
          : undefined;

      const output = await synth(text, options);
      const samples = new Float32Array(output.audio);
      const sampleRate = output.sampling_rate || 16000;

      self.postMessage(
        { type: 'audio', id, samples, sampleRate },
        [samples.buffer]
      );
    } catch (err) {
      self.postMessage({ type: 'error', id, message: err?.message || String(err) });
    }
  }
});
