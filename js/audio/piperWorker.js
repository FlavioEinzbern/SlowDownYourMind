/**
 * Web Worker for Piper TTS Web (@mintplex-labs/piper-tts-web).
 * Downloads & caches ONNX voice models in OPFS and synthesizes WAV off the main thread.
 */

const PIPER_CDN =
  'https://esm.sh/@mintplex-labs/piper-tts-web@1.0.5?deps=onnxruntime-web@1.18.0';

let piperMod = null;
const downloadedVoices = new Set();

async function ensureModule() {
  if (piperMod) return piperMod;
  self.postMessage({ type: 'status', message: 'Importing Piper TTS Web…', progress: 5 });
  piperMod = await import(PIPER_CDN);
  return piperMod;
}

async function ensureVoice(voiceId) {
  const tts = await ensureModule();
  if (downloadedVoices.has(voiceId)) return tts;

  try {
    const storedList = await tts.stored();
    if (Array.isArray(storedList) && storedList.includes(voiceId)) {
      downloadedVoices.add(voiceId);
      self.postMessage({ type: 'ready', voiceId });
      return tts;
    }
  } catch (_) {
    // Ignore storage inspection errors and download cleanly
  }

  self.postMessage({
    type: 'status',
    message: `Downloading Piper voice (${voiceId})…`,
    progress: 10,
  });

  await tts.download(voiceId, (prog) => {
    if (prog && prog.total > 0) {
      const pct = Math.round((prog.loaded / prog.total) * 100);
      self.postMessage({
        type: 'progress',
        progress: pct,
        message: `Downloading ${voiceId}…`,
      });
    }
  });

  downloadedVoices.add(voiceId);
  self.postMessage({ type: 'ready', voiceId });
  return tts;
}

self.addEventListener('message', async (event) => {
  const { type, id, text, voiceId } = event.data || {};
  const targetVoice = voiceId || 'en_US-hfc_female-medium';

  if (type === 'init') {
    try {
      await ensureVoice(targetVoice);
      self.postMessage({ type: 'init_done', id, voiceId: targetVoice });
    } catch (err) {
      self.postMessage({ type: 'error', id, message: err?.message || String(err) });
    }
    return;
  }

  if (type === 'generate') {
    try {
      const tts = await ensureVoice(targetVoice);
      const wavBlob = await tts.predict({
        text,
        voiceId: targetVoice,
      });
      const arrayBuffer = await wavBlob.arrayBuffer();
      self.postMessage({ type: 'audio', id, wavBuffer: arrayBuffer }, [arrayBuffer]);
    } catch (err) {
      self.postMessage({ type: 'error', id, message: err?.message || String(err) });
    }
  }
});
