class WebAudioManager {
  constructor() {
    this.ctx = null;
    this.enabled = true;
    this.engineOsc = null;
    this.engineGain = null;
  }

  unlock() {
    if (!this.enabled) return;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    if (!this.ctx) {
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  vibrate(pattern) {
    if (typeof navigator !== 'undefined' && navigator.vibrate) {
      try {
        navigator.vibrate(pattern);
      } catch {}
    }
  }

  updateEngine(speedMPH, active) {
    if (!this.enabled || !active || !this.ctx || this.ctx.state !== 'running') {
      this.stopEngine();
      return;
    }
    if (!this.engineOsc) {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sawtooth';
      gain.gain.value = 0.03;
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 180;
      osc.connect(filter);
      filter.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start();
      this.engineOsc = osc;
      this.engineGain = gain;
    }
    const norm = Math.max(0, Math.min(1, (speedMPH - 15) / 65));
    this.engineOsc.frequency.setTargetAtTime(52 + norm * 88, this.ctx.currentTime, 0.05);
    this.engineGain.gain.setTargetAtTime(0.025 + norm * 0.03, this.ctx.currentTime, 0.05);
  }

  stopEngine() {
    if (this.engineOsc) {
      try { this.engineOsc.stop(); } catch {}
      this.engineOsc.disconnect();
      this.engineOsc = null;
      this.engineGain = null;
    }
  }

  playTone(freq, duration, type = 'sine', volume = 0.14) {
    if (!this.enabled || !this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    gain.gain.setValueAtTime(volume, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + duration);
  }

  playImpact() {
    this.playTone(95, 0.16, 'sawtooth', 0.22);
    this.vibrate([35, 20, 45]);
  }

  playSplash() {
    this.playTone(260, 0.2, 'triangle', 0.16);
    this.vibrate(25);
  }

  playBrakeScreech() {
    this.playTone(980, 0.12, 'sawtooth', 0.06);
  }

  playNearMiss(combo) {
    this.playTone(520 + Math.min(combo, 10) * 55, 0.12, 'sine', 0.14);
    this.vibrate(12);
  }

  playPickup() {
    this.playTone(880, 0.1, 'sine', 0.14);
    this.vibrate(10);
  }

  playWiper() {
    this.playTone(220, 0.14, 'triangle', 0.1);
  }
}

export const audio = new WebAudioManager();
