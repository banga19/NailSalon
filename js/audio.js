/* ==========================================================================
   JOANE'S NAILS — Web Audio Synthesized Tactile Sound Engine
   Zero external audio files (per live-3d-guide.pdf Step 08)
   ========================================================================== */

class StudioAudio {
  constructor() {
    this.ctx = null;
    this.enabled = true;
    this.unlocked = false;
  }

  unlock() {
    if (this.unlocked) return;
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();
      if (this.ctx.state === "suspended") this.ctx.resume();
      this.unlocked = true;
    } catch (_) {
      this.enabled = false;
    }
  }

  toggle() {
    this.unlock();
    this.enabled = !this.enabled;
    return this.enabled;
  }

  // Soft crisp tick for nail selection & slot reel steps
  tick(pitch = 780, volume = 0.035) {
    if (!this.enabled) return;
    this.unlock();
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(pitch, now);
    osc.frequency.exponentialRampToValueAtTime(pitch * 0.48, now + 0.045);
    gain.gain.setValueAtTime(volume, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.05);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.055);
  }

  // Mechanical clack for pulling the slot machine lever
  lever() {
    if (!this.enabled) return;
    this.unlock();
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = "sawtooth";
    osc.frequency.setValueAtTime(160, now);
    osc.frequency.exponentialRampToValueAtTime(68, now + 0.14);
    gain.gain.setValueAtTime(0.06, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.15);
    const filter = this.ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = 420;
    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.16);
  }

  // Reel lock-in thud
  reelStop(index = 0) {
    if (!this.enabled) return;
    this.unlock();
    if (!this.ctx) return;
    const base = 360 + index * 55;
    this.tick(base, 0.055);
  }

  // Warm gold shimmer chord when a set finishes or books
  chime() {
    if (!this.enabled) return;
    this.unlock();
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    [523.25, 659.25, 783.99, 1046.5].forEach((freq, i) => {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, now + i * 0.055);
      gain.gain.setValueAtTime(0.0001, now + i * 0.055);
      gain.gain.linearRampToValueAtTime(0.032, now + i * 0.055 + 0.025);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + i * 0.055 + 0.52);
      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(now + i * 0.055);
      osc.stop(now + i * 0.055 + 0.55);
    });
  }
}

window.studioAudio = new StudioAudio();
