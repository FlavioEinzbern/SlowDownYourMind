import { CURATED_SCRIPTS, GRAMMAR_POOLS } from '../data/scripts.js';

/**
 * Function words that sound unnatural when spoken isolated by TTS.
 * In "phrase" chunk mode, these stay attached to the following content word.
 */
const FUNCTION_WORDS = {
  en: new Set([
    'a', 'an', 'the', 'to', 'of', 'in', 'on', 'at', 'by', 'for', 'with',
    'from', 'into', 'as', 'is', 'are', 'am', 'be', 'my', 'your', 'our',
    'this', 'that', 'these', 'those', 'and', 'or', 'but', 'not', 'no',
    'if', 'when', 'while', 'just', 'so', 'very', 'too',
  ]),
  es: new Set([
    'el', 'la', 'los', 'las', 'un', 'una', 'unos', 'unas', 'de', 'del',
    'al', 'a', 'en', 'con', 'por', 'para', 'sin', 'sobre', 'entre', 'y',
    'o', 'ni', 'que', 'se', 'su', 'sus', 'tu', 'tus', 'mi', 'mis', 'este',
    'esta', 'estos', 'estas', 'ese', 'esa', 'no', 'lo', 'le', 'les', 'te',
  ]),
  pt: new Set([
    'o', 'a', 'os', 'as', 'um', 'uma', 'uns', 'umas', 'de', 'do', 'da',
    'dos', 'das', 'em', 'no', 'na', 'nos', 'nas', 'ao', 'aos', 'à', 'às',
    'com', 'por', 'pelo', 'pela', 'para', 'sem', 'entre', 'e', 'ou', 'que',
    'se', 'seu', 'sua', 'seus', 'suas', 'meu', 'minha', 'este', 'esta',
    'estes', 'estas', 'esse', 'essa', 'não', 'te', 'lhe', 'neste', 'nesta',
  ]),
};

export function getCuratedScripts(lang = 'en') {
  return CURATED_SCRIPTS[lang] || CURATED_SCRIPTS.en;
}

function pickRandom(list, excludeSet = null) {
  const candidates = excludeSet
    ? list.filter((item) => !excludeSet.has(item))
    : list;
  const pool = candidates.length > 0 ? candidates : list;
  return pool[Math.floor(Math.random() * pool.length)];
}

function expandTemplate(template, tokens, usedValues) {
  return template.replace(/\{(\w+)\}/g, (_, key) => {
    const options = tokens[key];
    if (!options || options.length === 0) return '';
    const chosen = pickRandom(options, usedValues);
    usedValues.add(chosen);
    return chosen;
  });
}

/**
 * Generates a coherent, low-cognitive-load 4-phase script using grammar templates.
 * Scales sentence count roughly to the desired session duration.
 */
export function generateProceduralScript(lang = 'en', { durationMinutes = 5 } = {}) {
  const pool = GRAMMAR_POOLS[lang] || GRAMMAR_POOLS.en;
  const usedTemplates = new Set();
  const usedValues = new Set();

  // Scale phases cleanly for 3m..15m sessions
  const scale = Math.max(1, Math.min(3, durationMinutes / 4));
  const counts = {
    opening: Math.max(2, Math.round(2 * scale)),
    slowing: Math.max(3, Math.round(3.5 * scale)),
    deep: Math.max(3, Math.round(4 * scale)),
    closing: 2,
  };

  const lines = [];
  const addPhase = (templateList, count) => {
    for (let i = 0; i < count; i++) {
      const tpl = pickRandom(templateList, usedTemplates);
      usedTemplates.add(tpl);
      lines.push(expandTemplate(tpl, pool.tokens, usedValues));
    }
  };

  addPhase(pool.openingTemplates, counts.opening);
  addPhase(pool.slowingTemplates, counts.slowing);
  addPhase(pool.deepTemplates, counts.deep);
  addPhase(pool.closingTemplates, counts.closing);

  return lines.join('\n');
}

function cleanWord(word) {
  return word.toLowerCase().replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');
}

function getPunctuationMultiplier(text) {
  const trimmed = text.trim();
  if (/[.!?…]$/.test(trimmed)) return 1.9;
  if (/[,;:—–]$/.test(trimmed)) return 1.35;
  return 1.0;
}

/**
 * Splits a single line into either word-by-word tokens or natural micro-phrases (1-3 words).
 */
function chunkLine(line, chunkMode, lang) {
  const words = line.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];

  if (chunkMode === 'word') {
    return words;
  }

  // Micro-phrase mode: group leading function words with the next content word
  const fnWords = FUNCTION_WORDS[lang] || FUNCTION_WORDS.en;
  const chunks = [];
  let buffer = [];

  for (let i = 0; i < words.length; i++) {
    const word = words[i];
    const bare = cleanWord(word);
    const endsWithPunct = /[,.;:!?…—–]$/.test(word);

    buffer.push(word);

    const isFunction = fnWords.has(bare);
    const hitMaxLen = buffer.length >= 3;
    const isLast = i === words.length - 1;

    if (endsWithPunct || hitMaxLen || isLast || (!isFunction && buffer.length >= 1)) {
      // If a single short non-function word is followed by a tiny word at the end, keep it clean
      chunks.push(buffer.join(' '));
      buffer = [];
    }
  }

  if (buffer.length > 0) {
    chunks.push(buffer.join(' '));
  }

  return chunks;
}

/**
 * Smooth easing curve for progressive gap widening:
 * - 0.00 -> 0.18: gentle hook (near startGap)
 * - 0.18 -> 0.85: smooth deceleration into deep gaps (up to maxGap)
 * - 0.85 -> 1.00: soft return (slightly eases back from deepest gap)
 */
function computePhaseAndFactor(progress) {
  if (progress < 0.18) {
    const local = progress / 0.18;
    return { phase: 'opening', factor: local * 0.15 };
  }
  if (progress < 0.65) {
    const local = (progress - 0.18) / (0.65 - 0.18);
    // Ease-in-out cubic blend from 0.15 to 0.85
    const eased = local < 0.5 ? 2 * local * local : 1 - Math.pow(-2 * local + 2, 2) / 2;
    return { phase: 'slowing', factor: 0.15 + eased * 0.7 };
  }
  if (progress < 0.9) {
    const local = (progress - 0.65) / (0.9 - 0.65);
    return { phase: 'deep', factor: 0.85 + local * 0.15 };
  }
  const local = (progress - 0.9) / 0.1;
  return { phase: 'closing', factor: 1.0 - local * 0.45 };
}

/**
 * Builds a complete timed playback timeline from raw text.
 */
export function buildTimeline(
  rawText,
  {
    lang = 'en',
    chunkMode = 'word',
    startGapMs = 1200,
    maxGapMs = 6000,
    baseRate = 0.85,
    jitterRatio = 0.16,
  } = {}
) {
  const lines = rawText
    .split(/\r?\n+/)
    .map((l) => l.trim())
    .filter(Boolean);

  const rawChunks = [];
  for (const line of lines) {
    const lineChunks = chunkLine(line, chunkMode, lang);
    lineChunks.forEach((text, idx) => {
      rawChunks.push({
        text,
        isLineEnd: idx === lineChunks.length - 1,
      });
    });
  }

  const total = rawChunks.length;
  if (total === 0) {
    return { segments: [], estimatedDurationMs: 0 };
  }

  const safeStart = Math.max(300, startGapMs);
  const safeMax = Math.max(safeStart, maxGapMs);

  let estimatedDurationMs = 0;
  const segments = rawChunks.map((item, idx) => {
    const progress = total === 1 ? 0 : idx / (total - 1);
    const { phase, factor } = computePhaseAndFactor(progress);

    const baseGap = safeStart + (safeMax - safeStart) * factor;
    const punctMult = getPunctuationMultiplier(item.text);
    const lineMult = item.isLineEnd && punctMult === 1.0 ? 1.45 : 1.0;

    // Slight organic randomness so the mind doesn't lock onto a metronome
    const jitter = 1 + (Math.random() * 2 - 1) * jitterRatio;

    // Last segment only needs a gentle settling pause
    const pauseMs =
      idx === total - 1
        ? Math.round(Math.min(3500, safeMax * 0.6))
        : Math.round(Math.min(safeMax * 2.2, baseGap * punctMult * lineMult * jitter));

    // Gently lower speech rate slightly as session deepens
    const rate = Number(Math.max(0.55, baseRate - factor * 0.1).toFixed(2));

    // Rough speaking time estimate (~420ms per word at 0.85x speed)
    const wordCount = item.text.split(/\s+/).length;
    const estSpeakMs = Math.round((wordCount * 420) / Math.max(0.5, rate));
    estimatedDurationMs += estSpeakMs + pauseMs;

    return {
      id: idx,
      text: item.text,
      pauseMs,
      rate,
      phase,
      isLineEnd: item.isLineEnd,
    };
  });

  return { segments, estimatedDurationMs };
}
