import { t } from '../i18n/translations.js';
import {
  getCuratedScripts,
  generateProceduralScript,
  buildTimeline,
} from '../core/textEngine.js';
import { AmbientEngine } from '../audio/ambientEngine.js';
import { WebSpeechAdapter } from '../audio/webSpeechAdapter.js';
import { KokoroAdapter } from '../audio/kokoroAdapter.js';
import { SessionPlayer } from '../core/sessionPlayer.js';

const STORAGE_KEY = 'slowdownyourmind_prefs_v1';

const PRESETS = {
  quick: { startGap: 1.0, maxGap: 4.0, rate: 0.88, duration: 3 },
  classic: { startGap: 1.2, maxGap: 6.0, rate: 0.85, duration: 6 },
  deep: { startGap: 1.5, maxGap: 11.0, rate: 0.78, duration: 12 },
};

const defaultState = {
  lang: 'en',
  source: 'curated', // 'curated' | 'procedural' | 'custom'
  scriptId: 'en-spaces',
  duration: 6,
  chunkMode: 'word', // 'word' | 'phrase'
  engine: 'webspeech', // 'webspeech' | 'kokoro'
  voiceByEngine: {
    webspeech: {},
    kokoro: 'af_heart',
  },
  startGap: 1.2,
  maxGap: 6.0,
  rate: 0.85,
  ambientMode: 'room',
  playChime: true,
  hideText: false,
  customText: '',
  proceduralText: '',
};

function loadPrefs() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return structuredClone(defaultState);
    const parsed = JSON.parse(raw);
    return {
      ...structuredClone(defaultState),
      ...parsed,
      voiceByEngine: {
        ...defaultState.voiceByEngine,
        ...(parsed.voiceByEngine || {}),
      },
    };
  } catch {
    return structuredClone(defaultState);
  }
}

const state = loadPrefs();
function savePrefs() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch (_) {}
}

// Audio & Player Instances
const ambientEngine = new AmbientEngine();
const webSpeech = new WebSpeechAdapter();
const kokoro = new KokoroAdapter(ambientEngine);

// DOM references
const el = {
  haloWrapper: document.getElementById('haloWrapper'),
  haloInner: document.getElementById('haloInner'),
  spokenWord: document.getElementById('spokenWord'),
  statusPill: document.getElementById('statusPill'),
  progressFill: document.getElementById('progressFill'),
  segmentCounter: document.getElementById('segmentCounter'),
  estDurationLabel: document.getElementById('estDurationLabel'),
  playPauseBtn: document.getElementById('playPauseBtn'),
  stopBtn: document.getElementById('stopBtn'),
  errorBanner: document.getElementById('errorBanner'),
  kokoroProgressBox: document.getElementById('kokoroProgressBox'),
  kokoroProgressText: document.getElementById('kokoroProgressText'),
  kokoroProgressPct: document.getElementById('kokoroProgressPct'),
  kokoroProgressFill: document.getElementById('kokoroProgressFill'),
  kokoroHint: document.getElementById('kokoroHint'),
  kokoroLangNotice: document.getElementById('kokoroLangNotice'),
  scriptSelect: document.getElementById('scriptSelect'),
  scriptDesc: document.getElementById('scriptDesc'),
  curatedBox: document.getElementById('curatedBox'),
  proceduralBox: document.getElementById('proceduralBox'),
  proceduralPreview: document.getElementById('proceduralPreview'),
  durationSlider: document.getElementById('durationSlider'),
  durationValue: document.getElementById('durationValue'),
  regenerateBtn: document.getElementById('regenerateBtn'),
  customBox: document.getElementById('customBox'),
  customTextInput: document.getElementById('customTextInput'),
  startGapSlider: document.getElementById('startGapSlider'),
  startGapValue: document.getElementById('startGapValue'),
  maxGapSlider: document.getElementById('maxGapSlider'),
  maxGapValue: document.getElementById('maxGapValue'),
  rateSlider: document.getElementById('rateSlider'),
  rateValue: document.getElementById('rateValue'),
  voiceSelect: document.getElementById('voiceSelect'),
  ambientSelect: document.getElementById('ambientSelect'),
  chimeToggle: document.getElementById('chimeToggle'),
  hideTextToggle: document.getElementById('hideTextToggle'),
  eyesClosedBtn: document.getElementById('eyesClosedBtn'),
  eyesClosedOverlay: document.getElementById('eyesClosedOverlay'),
};

function showError(msg) {
  if (!msg) {
    el.errorBanner.classList.add('hidden');
    el.errorBanner.textContent = '';
    return;
  }
  el.errorBanner.textContent = msg;
  el.errorBanner.classList.remove('hidden');
}

function getActiveText() {
  if (state.source === 'curated') {
    const scripts = getCuratedScripts(state.lang);
    const chosen = scripts.find((s) => s.id === state.scriptId) || scripts[0];
    return chosen ? chosen.text : '';
  }
  if (state.source === 'procedural') {
    if (!state.proceduralText) {
      state.proceduralText = generateProceduralScript(state.lang, {
        durationMinutes: state.duration,
      });
    }
    return state.proceduralText;
  }
  return state.customText.trim();
}

function formatDuration(ms) {
  const totalSec = Math.max(1, Math.round(ms / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  if (mins === 0) return `${secs}${t(state.lang, 'secondsShort')}`;
  return `${mins}m ${String(secs).padStart(2, '0')}s`;
}

function refreshTimelineEstimate() {
  const text = getActiveText();
  if (!text) {
    el.estDurationLabel.textContent = '—';
    el.segmentCounter.textContent = '0 / 0';
    return;
  }
  const { segments, estimatedDurationMs } = buildTimeline(text, {
    lang: state.lang,
    chunkMode: state.chunkMode,
    startGapMs: state.startGap * 1000,
    maxGapMs: state.maxGap * 1000,
    baseRate: state.rate,
    jitterRatio: 0,
  });
  el.estDurationLabel.textContent = `${t(state.lang, 'estimatedTime')}: ~${formatDuration(estimatedDurationMs)}`;
  if (player.state === 'idle' || player.state === 'finished') {
    el.segmentCounter.textContent = `0 / ${segments.length}`;
  }
}

function populateScripts() {
  const scripts = getCuratedScripts(state.lang);
  el.scriptSelect.innerHTML = '';
  scripts.forEach((script) => {
    const opt = document.createElement('option');
    opt.value = script.id;
    opt.textContent = script.title;
    el.scriptSelect.appendChild(opt);
  });

  if (!scripts.some((s) => s.id === state.scriptId)) {
    state.scriptId = scripts[0].id;
  }
  el.scriptSelect.value = state.scriptId;
  const active = scripts.find((s) => s.id === state.scriptId) || scripts[0];
  el.scriptDesc.textContent = active ? active.description : '';
}

function populateVoices() {
  el.voiceSelect.innerHTML = '';
  const adapter = state.engine === 'kokoro' ? kokoro : webSpeech;
  const voices = adapter.getVoices(state.lang);

  if (voices.length === 0) {
    const opt = document.createElement('option');
    opt.value = '';
    opt.textContent = t(state.lang, 'noVoicesFound');
    el.voiceSelect.appendChild(opt);
    return;
  }

  voices.forEach((v) => {
    const opt = document.createElement('option');
    opt.value = v.id;
    opt.textContent = v.name;
    el.voiceSelect.appendChild(opt);
  });

  const saved =
    state.engine === 'kokoro'
      ? state.voiceByEngine.kokoro
      : state.voiceByEngine.webspeech[state.lang];

  if (saved && voices.some((v) => v.id === saved)) {
    el.voiceSelect.value = saved;
  } else {
    el.voiceSelect.value = voices[0].id;
    if (state.engine === 'kokoro') {
      state.voiceByEngine.kokoro = voices[0].id;
    } else {
      state.voiceByEngine.webspeech[state.lang] = voices[0].id;
    }
  }
}

function updateEngineNotices() {
  const isKokoro = state.engine === 'kokoro';
  el.kokoroHint.classList.toggle('hidden', !isKokoro || kokoro.isReady());
  el.kokoroLangNotice.classList.toggle('hidden', !isKokoro || state.lang === 'en');
}

function applyTranslations() {
  document.documentElement.lang = state.lang;
  document.querySelectorAll('[data-i18n]').forEach((node) => {
    const key = node.dataset.i18n;
    node.textContent = t(state.lang, key);
  });
  document.querySelectorAll('[data-i18n-placeholder]').forEach((node) => {
    const key = node.dataset.i18nPlaceholder;
    node.placeholder = t(state.lang, key);
  });

  updateStatusUI(player.state);
  updateSliderLabels();
  populateScripts();
  populateVoices();
  updateEngineNotices();
  refreshTimelineEstimate();
}

function updateSliderLabels() {
  const sec = t(state.lang, 'secondsShort');
  const min = t(state.lang, 'minutesShort');
  el.startGapValue.textContent = `${state.startGap.toFixed(1)} ${sec}`;
  el.maxGapValue.textContent = `${state.maxGap.toFixed(1)} ${sec}`;
  el.rateValue.textContent = `${state.rate.toFixed(2)}×`;
  el.durationValue.textContent = `${state.duration} ${min}`;
}

function updateStatusUI(playerState) {
  el.haloWrapper.dataset.state = playerState;

  const statusMap = {
    idle: 'statusIdle',
    loading: 'statusLoading',
    speaking: 'statusSpeaking',
    gap: 'statusGap',
    paused: 'statusPaused',
    finished: 'statusFinished',
  };
  el.statusPill.textContent = t(state.lang, statusMap[playerState] || 'statusIdle');

  if (playerState === 'idle' || playerState === 'finished') {
    el.playPauseBtn.textContent = t(state.lang, 'playBtn');
    el.stopBtn.disabled = playerState === 'idle';
    el.haloInner.style.transform = 'scale(0.92)';
    if (playerState === 'idle') {
      el.spokenWord.textContent = '…';
      el.spokenWord.classList.remove('faded');
      el.progressFill.style.width = '0%';
    }
  } else if (playerState === 'loading') {
    el.playPauseBtn.textContent = t(state.lang, 'statusLoading');
    el.stopBtn.disabled = false;
  } else if (playerState === 'paused') {
    el.playPauseBtn.textContent = t(state.lang, 'resumeBtn');
    el.stopBtn.disabled = false;
  } else {
    el.playPauseBtn.textContent = t(state.lang, 'pauseBtn');
    el.stopBtn.disabled = false;
  }

  // Respect hide-text preference during active playback
  const isActive = playerState === 'speaking' || playerState === 'gap';
  el.spokenWord.classList.toggle('invisible-mode', state.hideText && isActive);
}

// Session Player
const player = new SessionPlayer({
  ambientEngine,
  onStateChange: (nextState) => {
    updateStatusUI(nextState);
    if (nextState === 'gap') {
      el.spokenWord.classList.add('faded');
    } else if (nextState === 'speaking') {
      el.spokenWord.classList.remove('faded');
    }
  },
  onSegment: ({ segment, index, total }) => {
    el.spokenWord.textContent = segment.text;
    el.segmentCounter.textContent = `${index + 1} / ${total}`;
    const pct = total > 0 ? ((index + 1) / total) * 100 : 0;
    el.progressFill.style.width = `${pct}%`;
  },
  onGapTick: (progress) => {
    // Smoothly expand the inner halo during the silent gap
    const scale = 0.92 + Math.sin(progress * Math.PI) * 0.12;
    el.haloInner.style.transform = `scale(${scale.toFixed(3)})`;
  },
  onError: (message) => {
    showError(message);
  },
});

// Kokoro loading progress feedback
kokoro.onProgress = ({ progress, message, ready }) => {
  if (ready) {
    el.kokoroProgressText.textContent = t(state.lang, 'kokoroReady');
    el.kokoroProgressPct.textContent = '100%';
    el.kokoroProgressFill.style.width = '100%';
    populateVoices();
    updateEngineNotices();
    setTimeout(() => {
      el.kokoroProgressBox.classList.add('hidden');
    }, 1500);
    return;
  }
  el.kokoroProgressBox.classList.remove('hidden');
  el.kokoroProgressText.textContent = message || t(state.lang, 'kokoroLoading');
  const clamped = Math.max(0, Math.min(100, progress || 0));
  el.kokoroProgressPct.textContent = `${clamped}%`;
  el.kokoroProgressFill.style.width = `${clamped}%`;
};

webSpeech.onVoicesUpdated = () => {
  if (state.engine === 'webspeech') {
    populateVoices();
  }
};

function setActiveSegmentButton(containerSelector, attr, value) {
  document.querySelectorAll(`${containerSelector} .seg-btn`).forEach((btn) => {
    btn.classList.toggle('active', btn.dataset[attr] === value);
  });
}

function syncSourceVisibility() {
  el.curatedBox.classList.toggle('hidden', state.source !== 'curated');
  el.proceduralBox.classList.toggle('hidden', state.source !== 'procedural');
  el.customBox.classList.toggle('hidden', state.source !== 'custom');

  if (state.source === 'procedural') {
    if (!state.proceduralText) {
      state.proceduralText = generateProceduralScript(state.lang, {
        durationMinutes: state.duration,
      });
    }
    el.proceduralPreview.value = state.proceduralText;
  }
}

function startOrTogglePlayback() {
  showError('');

  if (player.state === 'speaking' || player.state === 'gap') {
    player.pause();
    return;
  }
  if (player.state === 'paused') {
    player.resume();
    return;
  }
  if (player.state === 'loading') {
    return;
  }

  const text = getActiveText();
  if (!text) {
    showError(t(state.lang, 'emptyCustomError'));
    return;
  }

  const { segments } = buildTimeline(text, {
    lang: state.lang,
    chunkMode: state.chunkMode,
    startGapMs: state.startGap * 1000,
    maxGapMs: state.maxGap * 1000,
    baseRate: state.rate,
  });

  const adapter = state.engine === 'kokoro' ? kokoro : webSpeech;
  const voiceId = el.voiceSelect.value;

  player.start(segments, adapter, {
    voiceId,
    lang: state.lang,
    ambientMode: state.ambientMode,
    playChime: state.playChime,
  });
}

// Event Listeners
document.querySelectorAll('.lang-switch .seg-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    state.lang = btn.dataset.lang;
    state.proceduralText = generateProceduralScript(state.lang, {
      durationMinutes: state.duration,
    });
    el.proceduralPreview.value = state.proceduralText;
    setActiveSegmentButton('.lang-switch', 'lang', state.lang);
    savePrefs();
    applyTranslations();
  });
});

document.querySelectorAll('#sourceToggle .seg-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    state.source = btn.dataset.source;
    setActiveSegmentButton('#sourceToggle', 'source', state.source);
    syncSourceVisibility();
    savePrefs();
    refreshTimelineEstimate();
  });
});

document.querySelectorAll('#chunkToggle .seg-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    state.chunkMode = btn.dataset.chunk;
    setActiveSegmentButton('#chunkToggle', 'chunk', state.chunkMode);
    savePrefs();
    refreshTimelineEstimate();
  });
});

document.querySelectorAll('#engineToggle .seg-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    state.engine = btn.dataset.engine;
    setActiveSegmentButton('#engineToggle', 'engine', state.engine);
    savePrefs();
    populateVoices();
    updateEngineNotices();
  });
});

document.querySelectorAll('.preset-chips .chip-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    const preset = PRESETS[btn.dataset.preset];
    if (!preset) return;
    document.querySelectorAll('.preset-chips .chip-btn').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');

    state.startGap = preset.startGap;
    state.maxGap = preset.maxGap;
    state.rate = preset.rate;
    state.duration = preset.duration;

    el.startGapSlider.value = String(state.startGap);
    el.maxGapSlider.value = String(state.maxGap);
    el.rateSlider.value = String(state.rate);
    el.durationSlider.value = String(state.duration);

    if (state.source === 'procedural') {
      state.proceduralText = generateProceduralScript(state.lang, {
        durationMinutes: state.duration,
      });
      el.proceduralPreview.value = state.proceduralText;
    }

    updateSliderLabels();
    savePrefs();
    refreshTimelineEstimate();
  });
});

el.scriptSelect.addEventListener('change', () => {
  state.scriptId = el.scriptSelect.value;
  const active = getCuratedScripts(state.lang).find((s) => s.id === state.scriptId);
  el.scriptDesc.textContent = active ? active.description : '';
  savePrefs();
  refreshTimelineEstimate();
});

el.durationSlider.addEventListener('input', () => {
  state.duration = Number(el.durationSlider.value);
  updateSliderLabels();
  state.proceduralText = generateProceduralScript(state.lang, {
    durationMinutes: state.duration,
  });
  el.proceduralPreview.value = state.proceduralText;
  savePrefs();
  refreshTimelineEstimate();
});

el.regenerateBtn.addEventListener('click', () => {
  state.proceduralText = generateProceduralScript(state.lang, {
    durationMinutes: state.duration,
  });
  el.proceduralPreview.value = state.proceduralText;
  refreshTimelineEstimate();
});

el.customTextInput.addEventListener('input', () => {
  state.customText = el.customTextInput.value;
  savePrefs();
  refreshTimelineEstimate();
});

el.startGapSlider.addEventListener('input', () => {
  state.startGap = Number(el.startGapSlider.value);
  if (state.maxGap < state.startGap) {
    state.maxGap = state.startGap;
    el.maxGapSlider.value = String(state.maxGap);
  }
  updateSliderLabels();
  savePrefs();
  refreshTimelineEstimate();
});

el.maxGapSlider.addEventListener('input', () => {
  state.maxGap = Number(el.maxGapSlider.value);
  if (state.startGap > state.maxGap) {
    state.startGap = state.maxGap;
    el.startGapSlider.value = String(state.startGap);
  }
  updateSliderLabels();
  savePrefs();
  refreshTimelineEstimate();
});

el.rateSlider.addEventListener('input', () => {
  state.rate = Number(el.rateSlider.value);
  updateSliderLabels();
  savePrefs();
  refreshTimelineEstimate();
});

el.voiceSelect.addEventListener('change', () => {
  if (state.engine === 'kokoro') {
    state.voiceByEngine.kokoro = el.voiceSelect.value;
  } else {
    state.voiceByEngine.webspeech[state.lang] = el.voiceSelect.value;
  }
  savePrefs();
});

el.ambientSelect.addEventListener('change', () => {
  state.ambientMode = el.ambientSelect.value;
  ambientEngine.setMode(state.ambientMode);
  savePrefs();
});

el.chimeToggle.addEventListener('change', () => {
  state.playChime = el.chimeToggle.checked;
  savePrefs();
});

el.hideTextToggle.addEventListener('change', () => {
  state.hideText = el.hideTextToggle.checked;
  savePrefs();
  updateStatusUI(player.state);
});

el.playPauseBtn.addEventListener('click', startOrTogglePlayback);
el.stopBtn.addEventListener('click', () => {
  showError('');
  player.stop();
  refreshTimelineEstimate();
});

// Eyes-Closed Mode
function toggleEyesClosed(forceState) {
  const show =
    typeof forceState === 'boolean'
      ? forceState
      : el.eyesClosedOverlay.classList.contains('hidden');
  el.eyesClosedOverlay.classList.toggle('hidden', !show);
}

el.eyesClosedBtn.addEventListener('click', () => toggleEyesClosed(true));
el.eyesClosedOverlay.addEventListener('click', () => toggleEyesClosed(false));

document.addEventListener('keydown', (e) => {
  if (e.target.tagName === 'TEXTAREA' || e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT') {
    return;
  }
  if (e.code === 'Escape') {
    if (!el.eyesClosedOverlay.classList.contains('hidden')) {
      toggleEyesClosed(false);
    } else if (player.state !== 'idle') {
      player.stop();
    }
  } else if (e.code === 'Space') {
    e.preventDefault();
    startOrTogglePlayback();
  } else if (e.key.toLowerCase() === 'e') {
    toggleEyesClosed();
  }
});

// Initial Hydration
async function bootstrap() {
  setActiveSegmentButton('.lang-switch', 'lang', state.lang);
  setActiveSegmentButton('#sourceToggle', 'source', state.source);
  setActiveSegmentButton('#chunkToggle', 'chunk', state.chunkMode);
  setActiveSegmentButton('#engineToggle', 'engine', state.engine);

  el.startGapSlider.value = String(state.startGap);
  el.maxGapSlider.value = String(state.maxGap);
  el.rateSlider.value = String(state.rate);
  el.durationSlider.value = String(state.duration);
  el.ambientSelect.value = state.ambientMode;
  el.chimeToggle.checked = state.playChime;
  el.hideTextToggle.checked = state.hideText;
  el.customTextInput.value = state.customText;

  await webSpeech.init().catch(() => {});
  syncSourceVisibility();
  applyTranslations();
}

bootstrap();
