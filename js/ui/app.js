import { t } from '../i18n/translations.js';
import {
  getCuratedScripts,
  generateProceduralScript,
  buildTimeline,
} from '../core/textEngine.js';
import { AmbientEngine } from '../audio/ambientEngine.js';
import { WebSpeechAdapter } from '../audio/webSpeechAdapter.js';
import { KokoroAdapter } from '../audio/kokoroAdapter.js';
import { PiperAdapter } from '../audio/piperAdapter.js';
import { TransformersAdapter } from '../audio/transformersAdapter.js';
import { SherpaAdapter } from '../audio/sherpaAdapter.js';
import {
  YouTubeEngine,
  extractYouTubeId,
  fetchYouTubeMeta,
} from '../audio/youtubeEngine.js';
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
  engine: 'webspeech', // 'webspeech' | 'kokoro' | 'piper' | 'transformers' | 'sherpa'
  voiceByEngine: {
    webspeech: {},
    kokoro: 'af_heart',
    piper: {},
    transformers: {},
    sherpa: '0',
  },
  startGap: 1.2,
  maxGap: 6.0,
  rate: 0.85,
  ambientMode: 'room',
  playChime: true,
  hideText: false,
  customText: '',
  proceduralText: '',
  ytTrack: 'off', // 'off' | curated videoId | 'custom'
  ytCustomUrl: '',
  ytCustomVideoId: '',
  ytVolume: 30,
  ytAutoDuck: true,
  ytShowPlayer: true,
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
const piper = new PiperAdapter(ambientEngine);
const transformers = new TransformersAdapter(ambientEngine);
const sherpa = new SherpaAdapter(ambientEngine);

const ADAPTERS = {
  webspeech: webSpeech,
  kokoro,
  piper,
  transformers,
  sherpa,
};

function getAdapter(engineId = state.engine) {
  return ADAPTERS[engineId] || webSpeech;
}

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
  engineProgressBox: document.getElementById('engineProgressBox'),
  engineProgressText: document.getElementById('engineProgressText'),
  engineProgressPct: document.getElementById('engineProgressPct'),
  engineProgressFill: document.getElementById('engineProgressFill'),
  engineHint: document.getElementById('engineHint'),
  engineLangNotice: document.getElementById('engineLangNotice'),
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
  ytTrackSelect: document.getElementById('ytTrackSelect'),
  ytHeaderActions: document.getElementById('ytHeaderActions'),
  ytPreviewBtn: document.getElementById('ytPreviewBtn'),
  ytTogglePlayerBtn: document.getElementById('ytTogglePlayerBtn'),
  ytCustomBox: document.getElementById('ytCustomBox'),
  ytCustomUrl: document.getElementById('ytCustomUrl'),
  ytApplyUrlBtn: document.getElementById('ytApplyUrlBtn'),
  ytCustomMeta: document.getElementById('ytCustomMeta'),
  ytControlsBox: document.getElementById('ytControlsBox'),
  ytVolumeSlider: document.getElementById('ytVolumeSlider'),
  ytVolumeValue: document.getElementById('ytVolumeValue'),
  ytDuckToggle: document.getElementById('ytDuckToggle'),
  ytErrorBox: document.getElementById('ytErrorBox'),
  ytPlayerWrap: document.getElementById('ytPlayerWrap'),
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

// YouTube Background Engine & Helpers
let ytSessionActive = false;
let ytManuallyPausedInSession = false;
let startingSession = false;
let ytMetaReqSeq = 0;

function getActiveYouTubeId() {
  if (state.ytTrack === 'off') return null;
  if (state.ytTrack === 'custom') return state.ytCustomVideoId || null;
  return state.ytTrack;
}

function showYouTubeError(msg) {
  if (!msg) {
    el.ytErrorBox.classList.add('hidden');
    el.ytErrorBox.textContent = '';
    return;
  }
  el.ytErrorBox.textContent = msg;
  el.ytErrorBox.classList.remove('hidden');
}

function mapYouTubeError(code) {
  if (code === 101 || code === 150) return t(state.lang, 'ytEmbedBlocked');
  if (code === 100) return t(state.lang, 'ytVideoUnavailable');
  if (code === 153) return t(state.lang, 'ytOriginError');
  if (code === 2) return t(state.lang, 'ytInvalidUrl');
  if (code === 'YOUTUBE_API_NETWORK' || code === 'YOUTUBE_API_TIMEOUT') {
    return t(state.lang, 'ytNetworkError');
  }
  return t(state.lang, 'ytGenericError');
}

const youtubeEngine = new YouTubeEngine({
  containerId: 'ytPlayerMount',
  onStateChange: () => {
    updateYouTubeUI();
  },
  onError: ({ code }) => {
    showYouTubeError(mapYouTubeError(code));
    updateYouTubeUI();
  },
});

function updateYouTubeUI() {
  const isCustom = state.ytTrack === 'custom';
  const activeId = getActiveYouTubeId();
  const hasActiveTrack = Boolean(activeId);

  el.ytCustomBox.classList.toggle('hidden', !isCustom);
  el.ytControlsBox.classList.toggle('hidden', !hasActiveTrack);
  el.ytHeaderActions.classList.toggle('hidden', !hasActiveTrack);

  el.ytVolumeValue.textContent = `${state.ytVolume}%`;
  el.ytPlayerWrap.classList.toggle('collapsed', !state.ytShowPlayer);
  el.ytTogglePlayerBtn.textContent = t(
    state.lang,
    state.ytShowPlayer ? 'ytHidePlayer' : 'ytShowPlayer'
  );

  if (youtubeEngine.isPlaying) {
    el.ytPreviewBtn.textContent = t(state.lang, 'ytPreviewPause');
    el.ytPreviewBtn.classList.add('active');
  } else if (youtubeEngine.isBuffering) {
    el.ytPreviewBtn.textContent = t(state.lang, 'ytPreviewLoading');
    el.ytPreviewBtn.classList.remove('active');
  } else {
    el.ytPreviewBtn.textContent = t(state.lang, 'ytPreviewPlay');
    el.ytPreviewBtn.classList.remove('active');
  }
}

async function resolveCustomMeta(videoId) {
  const seq = ++ytMetaReqSeq;
  if (!videoId) {
    el.ytCustomMeta.classList.add('hidden');
    el.ytCustomMeta.textContent = '';
    return;
  }

  const meta = await fetchYouTubeMeta(videoId);
  if (seq !== ytMetaReqSeq) return;
  if (meta && meta.title) {
    el.ytCustomMeta.textContent = meta.author ? `${meta.title} · ${meta.author}` : meta.title;
    el.ytCustomMeta.classList.remove('hidden');
  } else {
    el.ytCustomMeta.classList.add('hidden');
    el.ytCustomMeta.textContent = '';
  }
}

function isSessionRunning() {
  return (
    player.state === 'loading' ||
    player.state === 'speaking' ||
    player.state === 'gap' ||
    player.state === 'paused'
  );
}

function applyCustomYouTubeUrl({ autoplay = false } = {}) {
  const raw = el.ytCustomUrl.value.trim();
  state.ytCustomUrl = raw;

  if (!raw) {
    state.ytCustomVideoId = '';
    showYouTubeError('');
    el.ytCustomMeta.classList.add('hidden');
    el.ytCustomMeta.textContent = '';
    savePrefs();
    updateYouTubeUI();
    youtubeEngine.pause({ fadeMs: 350 });
    return;
  }

  const parsedId = extractYouTubeId(raw);
  if (!parsedId) {
    el.ytCustomMeta.textContent = t(state.lang, 'ytInvalidUrl');
    el.ytCustomMeta.classList.remove('hidden');
    savePrefs();
    return;
  }

  state.ytCustomVideoId = parsedId;
  showYouTubeError('');
  savePrefs();
  updateYouTubeUI();

  if (autoplay && isSessionRunning()) {
    ytSessionActive = true;
    ytManuallyPausedInSession = false;
  }

  youtubeEngine.setBaseVolume(state.ytVolume);
  youtubeEngine.loadVideo(parsedId, { autoplay, fadeMs: 850 });
  resolveCustomMeta(parsedId);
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

function getSavedVoice(engineId, lang) {
  const slot = state.voiceByEngine[engineId];
  if (typeof slot === 'string') return slot;
  if (slot && typeof slot === 'object') return slot[lang];
  return '';
}

function setSavedVoice(engineId, lang, voiceId) {
  if (engineId === 'kokoro' || engineId === 'sherpa') {
    state.voiceByEngine[engineId] = voiceId;
  } else {
    if (!state.voiceByEngine[engineId] || typeof state.voiceByEngine[engineId] !== 'object') {
      state.voiceByEngine[engineId] = {};
    }
    state.voiceByEngine[engineId][lang] = voiceId;
  }
}

function populateVoices() {
  el.voiceSelect.innerHTML = '';
  const adapter = getAdapter();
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

  const saved = getSavedVoice(state.engine, state.lang);

  if (saved && voices.some((v) => v.id === saved)) {
    el.voiceSelect.value = saved;
  } else {
    el.voiceSelect.value = voices[0].id;
    setSavedVoice(state.engine, state.lang, voices[0].id);
  }
}

function updateEngineNotices() {
  const hintKeyMap = {
    kokoro: 'kokoroLoadHint',
    piper: 'piperLoadHint',
    transformers: 'transformersLoadHint',
    sherpa: 'sherpaLoadHint',
  };

  const hintKey = hintKeyMap[state.engine];
  const adapter = getAdapter();
  const selectedVoice = el.voiceSelect.value;
  const alreadyReady =
    typeof adapter.isReady === 'function' ? adapter.isReady(selectedVoice) : true;

  if (hintKey && !alreadyReady) {
    el.engineHint.textContent = t(state.lang, hintKey);
    el.engineHint.classList.remove('hidden');
  } else {
    el.engineHint.classList.add('hidden');
  }

  const noticeKey =
    state.lang !== 'en' && state.engine === 'kokoro'
      ? 'kokoroLangNotice'
      : state.lang !== 'en' && state.engine === 'sherpa'
        ? 'sherpaLangNotice'
        : state.lang !== 'en' && state.engine === 'transformers'
          ? 'transformersLangNotice'
          : null;

  if (noticeKey) {
    el.engineLangNotice.textContent = t(state.lang, noticeKey);
    el.engineLangNotice.classList.remove('hidden');
  } else {
    el.engineLangNotice.classList.add('hidden');
  }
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
  updateYouTubeUI();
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
      if (ytSessionActive && !ytManuallyPausedInSession) {
        youtubeEngine.setDucked(false, 650);
      }
    } else if (nextState === 'speaking') {
      el.spokenWord.classList.remove('faded');
      if (ytSessionActive && !ytManuallyPausedInSession && state.ytAutoDuck) {
        youtubeEngine.setDucked(true, 380);
      }
    } else if (nextState === 'paused') {
      if (ytSessionActive && !ytManuallyPausedInSession) {
        youtubeEngine.setDucked(false, 200);
        youtubeEngine.pause({ fadeMs: 500 });
      }
    } else if (nextState === 'finished' || (nextState === 'idle' && !startingSession)) {
      if (ytSessionActive) {
        ytSessionActive = false;
        ytManuallyPausedInSession = false;
        youtubeEngine.stop({ fadeMs: 900 });
      }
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

// Shared loading progress feedback for local neural engines
function attachProgressHandler(engineId, adapter) {
  adapter.onProgress = ({ progress, message, ready }) => {
    if (state.engine !== engineId) return;
    if (ready) {
      el.engineProgressText.textContent = t(state.lang, 'engineReady');
      el.engineProgressPct.textContent = '100%';
      el.engineProgressFill.style.width = '100%';
      populateVoices();
      updateEngineNotices();
      setTimeout(() => {
        el.engineProgressBox.classList.add('hidden');
      }, 1500);
      return;
    }
    el.engineProgressBox.classList.remove('hidden');
    el.engineProgressText.textContent = message || t(state.lang, 'engineLoading');
    const clamped = Math.max(0, Math.min(100, progress || 0));
    el.engineProgressPct.textContent = `${clamped}%`;
    el.engineProgressFill.style.width = `${clamped}%`;
  };
}

attachProgressHandler('kokoro', kokoro);
attachProgressHandler('piper', piper);
attachProgressHandler('transformers', transformers);
attachProgressHandler('sherpa', sherpa);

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
    if (ytSessionActive && !ytManuallyPausedInSession && getActiveYouTubeId()) {
      youtubeEngine.play({ fadeMs: 850 });
    }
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

  const adapter = getAdapter();
  const voiceId = el.voiceSelect.value;

  const activeYtId = getActiveYouTubeId();
  startingSession = true;
  if (activeYtId) {
    ytSessionActive = true;
    ytManuallyPausedInSession = false;
    showYouTubeError('');
    youtubeEngine.setBaseVolume(state.ytVolume);
    youtubeEngine.setDucked(false, 0);
    youtubeEngine.loadVideo(activeYtId, { autoplay: true, fadeMs: 1200 });
  } else {
    ytSessionActive = false;
  }

  player.start(segments, adapter, {
    voiceId,
    lang: state.lang,
    ambientMode: state.ambientMode,
    playChime: state.playChime,
  });
  startingSession = false;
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
    el.engineProgressBox.classList.add('hidden');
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
  const newVoiceId = el.voiceSelect.value;
  setSavedVoice(state.engine, state.lang, newVoiceId);
  player.updateOptions({ voiceId: newVoiceId });
  updateEngineNotices();
  savePrefs();
});

el.ambientSelect.addEventListener('change', () => {
  state.ambientMode = el.ambientSelect.value;
  ambientEngine.setMode(state.ambientMode);
  savePrefs();
});

// YouTube Background Controls
el.ytTrackSelect.addEventListener('change', () => {
  state.ytTrack = el.ytTrackSelect.value;
  showYouTubeError('');
  savePrefs();

  const shouldPlay =
    youtubeEngine.isPlaying ||
    (isSessionRunning() && player.state !== 'paused' && !ytManuallyPausedInSession);

  updateYouTubeUI();

  if (state.ytTrack === 'off') {
    ytSessionActive = false;
    ytManuallyPausedInSession = false;
    youtubeEngine.stop({ fadeMs: 450 });
    return;
  }

  if (state.ytTrack === 'custom') {
    if (state.ytCustomVideoId) {
      if (shouldPlay && isSessionRunning()) {
        ytSessionActive = true;
      }
      youtubeEngine.setBaseVolume(state.ytVolume);
      youtubeEngine.loadVideo(state.ytCustomVideoId, { autoplay: shouldPlay, fadeMs: 850 });
      resolveCustomMeta(state.ytCustomVideoId);
    } else {
      youtubeEngine.pause({ fadeMs: 400 });
      el.ytCustomUrl.focus();
    }
    return;
  }

  if (shouldPlay && isSessionRunning()) {
    ytSessionActive = true;
  }
  youtubeEngine.setBaseVolume(state.ytVolume);
  youtubeEngine.loadVideo(state.ytTrack, { autoplay: shouldPlay, fadeMs: 850 });
});

el.ytApplyUrlBtn.addEventListener('click', () => {
  const shouldPlay =
    youtubeEngine.isPlaying ||
    (isSessionRunning() && player.state !== 'paused' && !ytManuallyPausedInSession);
  applyCustomYouTubeUrl({ autoplay: shouldPlay });
});

el.ytCustomUrl.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    e.preventDefault();
    const shouldPlay =
      youtubeEngine.isPlaying ||
      (isSessionRunning() && player.state !== 'paused' && !ytManuallyPausedInSession);
    applyCustomYouTubeUrl({ autoplay: shouldPlay });
  }
});

el.ytCustomUrl.addEventListener('paste', () => {
  setTimeout(() => {
    const val = el.ytCustomUrl.value.trim();
    if (extractYouTubeId(val)) {
      const shouldPlay =
        youtubeEngine.isPlaying ||
        (isSessionRunning() && player.state !== 'paused' && !ytManuallyPausedInSession);
      applyCustomYouTubeUrl({ autoplay: shouldPlay });
    }
  }, 0);
});

el.ytPreviewBtn.addEventListener('click', () => {
  const activeId = getActiveYouTubeId();
  if (!activeId) return;
  showYouTubeError('');

  if (youtubeEngine.isPlaying) {
    if (isSessionRunning()) {
      ytManuallyPausedInSession = true;
    }
    youtubeEngine.pause({ fadeMs: 450 });
  } else {
    if (isSessionRunning()) {
      ytSessionActive = true;
      ytManuallyPausedInSession = false;
      youtubeEngine.setDucked(state.ytAutoDuck && player.state === 'speaking', 0);
    } else {
      youtubeEngine.setDucked(false, 0);
    }
    youtubeEngine.setBaseVolume(state.ytVolume);
    youtubeEngine.loadVideo(activeId, { autoplay: true, fadeMs: 800 });
  }
});

el.ytTogglePlayerBtn.addEventListener('click', () => {
  state.ytShowPlayer = !state.ytShowPlayer;
  savePrefs();
  updateYouTubeUI();
});

el.ytVolumeSlider.addEventListener('input', () => {
  state.ytVolume = Number(el.ytVolumeSlider.value);
  el.ytVolumeValue.textContent = `${state.ytVolume}%`;
  youtubeEngine.setBaseVolume(state.ytVolume);
  savePrefs();
});

el.ytDuckToggle.addEventListener('change', () => {
  state.ytAutoDuck = el.ytDuckToggle.checked;
  savePrefs();
  if (ytSessionActive && !ytManuallyPausedInSession) {
    youtubeEngine.setDucked(state.ytAutoDuck && player.state === 'speaking', 350);
  } else if (!state.ytAutoDuck) {
    youtubeEngine.setDucked(false, 350);
  }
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

  // Hydrate YouTube Background preferences
  el.ytTrackSelect.value = state.ytTrack;
  if (el.ytTrackSelect.value !== state.ytTrack) {
    state.ytTrack = 'off';
    el.ytTrackSelect.value = 'off';
  }
  el.ytCustomUrl.value = state.ytCustomUrl;
  el.ytVolumeSlider.value = String(state.ytVolume);
  el.ytDuckToggle.checked = state.ytAutoDuck;
  youtubeEngine.setBaseVolume(state.ytVolume);

  await webSpeech.init().catch(() => {});
  syncSourceVisibility();
  applyTranslations();

  const savedYtId = getActiveYouTubeId();
  if (savedYtId) {
    youtubeEngine.loadVideo(savedYtId, { autoplay: false });
    if (state.ytTrack === 'custom') {
      resolveCustomMeta(savedYtId);
    }
  }
}

bootstrap();
