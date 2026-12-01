/**
 * Web Audio API engine for:
 * 1. Continuous soft room tone / warm brown noise (prevents Bluetooth clipping between words)
 * 2. Synthesized meditation singing-bowl chime for gentle session start & end
 */

export class AmbientEngine {
  constructor() {
    this.ctx = null;
    this.noiseSource = null;
    this.noiseGain = null;
    this.mode = 'room'; // 'room' | 'brown' | 'off'
    this.isRunning = false;
  }

  ensureContext() {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume();
    }
    return this.ctx;
  }

  setMode(mode) {
    this.mode = mode;
    if (this.isRunning) {
      this.stopBed();
      this.startBed();
    }
  }

  startBed() {
    this.isRunning = true;
    if (this.mode === 'off') return;

    const ctx = this.ensureContext();
    this.stopBedNodeOnly();

    // Generate 4 seconds of smooth brown noise for seamless looping
    const sampleRate = ctx.sampleRate;
    const bufferSize = sampleRate * 4;
    const buffer = ctx.createBuffer(1, bufferSize, sampleRate);
    const data = buffer.getChannelData(0);

    let lastOut = 0;
    for (let i = 0; i < bufferSize; i++) {
      const white = Math.random() * 2 - 1;
      lastOut = (lastOut + 0.02 * white) / 1.02;
      data[i] = lastOut * 2.2;
    }

    // Crossfade loop seam so there is zero click on repeat
    const fadeSamples = Math.min(2048, Math.floor(bufferSize / 8));
    for (let i = 0; i < fadeSamples; i++) {
      const t = i / fadeSamples;
      data[bufferSize - fadeSamples + i] =
        data[bufferSize - fadeSamples + i] * (1 - t) + data[i] * t;
    }

    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.loop = true;

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = this.mode === 'brown' ? 320 : 180;

    const gain = ctx.createGain();
    const targetGain = this.mode === 'brown' ? 0.045 : 0.004;
    gain.gain.setValueAtTime(0.0001, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(targetGain, ctx.currentTime + 1.2);

    source.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    source.start();

    this.noiseSource = source;
    this.noiseGain = gain;
  }

  stopBedNodeOnly() {
    if (this.noiseGain && this.ctx) {
      try {
        const now = this.ctx.currentTime;
        this.noiseGain.gain.cancelScheduledValues(now);
        this.noiseGain.gain.setValueAtTime(Math.max(0.0001, this.noiseGain.gain.value), now);
        this.noiseGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.4);
      } catch (_) {
        // Ignore if audio context already closed
      }
    }
    const oldSource = this.noiseSource;
    this.noiseSource = null;
    this.noiseGain = null;
    if (oldSource) {
      setTimeout(() => {
        try {
          oldSource.stop();
          oldSource.disconnect();
        } catch (_) {}
      }, 450);
    }
  }

  stopBed() {
    this.isRunning = false;
    this.stopBedNodeOnly();
  }

  /**
   * Plays a soft, warm singing-bowl chime using layered harmonic sine waves.
   */
  playChime({ gentle = false } = {}) {
    const ctx = this.ensureContext();
    const now = ctx.currentTime;

    const partials = [
      { freq: 396, gain: gentle ? 0.06 : 0.09, decay: 3.8 },
      { freq: 792, gain: gentle ? 0.02 : 0.035, decay: 2.6 },
      { freq: 1188, gain: gentle ? 0.008 : 0.015, decay: 1.8 },
    ];

    for (const p of partials) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(p.freq, now);

      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(p.gain, now + 0.06);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + p.decay);

      osc.connect(gain);
      gain.connect(ctx.destination);

      osc.start(now);
      osc.stop(now + p.decay + 0.1);
    }
  }
}
