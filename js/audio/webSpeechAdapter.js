/**
 * Web Speech API TTS Adapter (window.speechSynthesis).
 * Zero dependencies, instant startup, works offline with OS voices.
 */

const LANG_PREFIX = {
  en: 'en',
  es: 'es',
  pt: 'pt',
};

function scoreVoice(voice, lang) {
  let score = 0;
  const name = voice.name.toLowerCase();
  const vLang = (voice.lang || '').toLowerCase();

  if (vLang.startsWith(LANG_PREFIX[lang] || lang)) score += 50;
  if (name.includes('natural') || name.includes('neural') || name.includes('online')) score += 30;
  if (name.includes('google') || name.includes('aria') || name.includes('jenny') || name.includes('francisca') || name.includes('elena')) score += 15;
  if (voice.localService) score += 5;
  return score;
}

export class WebSpeechAdapter {
  constructor() {
    this.id = 'webspeech';
    this.activeReject = null;
    this.watchdog = null;
    this.onVoicesUpdated = null;

    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.addEventListener('voiceschanged', () => {
        if (this.onVoicesUpdated) this.onVoicesUpdated();
      });
    }
  }

  isSupported() {
    return typeof window !== 'undefined' && 'speechSynthesis' in window;
  }

  async init() {
    // Voices load asynchronously in Chromium browsers; give a brief window if empty
    if (!this.isSupported()) {
      throw new Error('Web Speech API is not supported in this browser.');
    }
    if (window.speechSynthesis.getVoices().length === 0) {
      await new Promise((resolve) => {
        const timer = setTimeout(resolve, 350);
        window.speechSynthesis.addEventListener(
          'voiceschanged',
          () => {
            clearTimeout(timer);
            resolve();
          },
          { once: true }
        );
      });
    }
  }

  getVoices(lang = 'en') {
    if (!this.isSupported()) return [];
    const prefix = LANG_PREFIX[lang] || lang;
    const all = window.speechSynthesis.getVoices();
    const matching = all
      .filter((v) => (v.lang || '').toLowerCase().startsWith(prefix))
      .sort((a, b) => scoreVoice(b, lang) - scoreVoice(a, lang));

    return matching.map((v) => ({
      id: v.voiceURI,
      name: `${v.name} (${v.lang})`,
      lang: v.lang,
      raw: v,
    }));
  }

  prefetch() {
    // No-op for Web Speech API
  }

  speak(text, { voiceId, rate = 0.85, pitch = 0.96, volume = 1.0, lang = 'en' } = {}) {
    if (!this.isSupported()) {
      return Promise.reject(new Error('Web Speech API not supported.'));
    }

    this.cancel();

    return new Promise((resolve, reject) => {
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.rate = Math.max(0.5, Math.min(1.5, rate));
      utterance.pitch = pitch;
      utterance.volume = volume;
      utterance.lang = lang === 'pt' ? 'pt-BR' : lang === 'es' ? 'es-ES' : 'en-US';

      if (voiceId) {
        const match = window.speechSynthesis
          .getVoices()
          .find((v) => v.voiceURI === voiceId);
        if (match) {
          utterance.voice = match;
          utterance.lang = match.lang;
        }
      }

      let settled = false;
      const cleanup = () => {
        if (this.watchdog) {
          clearTimeout(this.watchdog);
          this.watchdog = null;
        }
        this.activeReject = null;
      };

      utterance.onend = () => {
        if (settled) return;
        settled = true;
        cleanup();
        resolve();
      };

      utterance.onerror = (event) => {
        if (settled) return;
        settled = true;
        cleanup();
        // 'interrupted' / 'canceled' happen normally on pause or stop
        if (event.error === 'interrupted' || event.error === 'canceled') {
          resolve();
        } else {
          reject(new Error(`Speech synthesis error: ${event.error}`));
        }
      };

      this.activeReject = () => {
        if (settled) return;
        settled = true;
        cleanup();
        resolve();
      };

      // Safety watchdog in case Chromium stalls onend
      const maxWaitMs = Math.max(8000, text.length * 400);
      this.watchdog = setTimeout(() => {
        if (!settled) {
          settled = true;
          cleanup();
          window.speechSynthesis.cancel();
          resolve();
        }
      }, maxWaitMs);

      window.speechSynthesis.speak(utterance);
    });
  }

  cancel() {
    if (this.watchdog) {
      clearTimeout(this.watchdog);
      this.watchdog = null;
    }
    if (this.isSupported()) {
      window.speechSynthesis.cancel();
    }
    if (this.activeReject) {
      const fn = this.activeReject;
      this.activeReject = null;
      fn();
    }
  }
}
