// Процедурный звук на WebAudio: без единого аудиофайла и без задержки загрузки.
// На iOS звук разрешается только после касания — init() вызывается по первому тапу.
export class Sound {
  constructor() {
    this.ctx = null;
    this.enabled = true;
    this.master = null;
    this.engine = null;
    this.engineGain = null;
    this.engineFilter = null;
  }

  init() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC();
    this.master = this.ctx.createGain();
    this.master.gain.value = this.enabled ? 0.7 : 0;
    this.master.connect(this.ctx.destination);
  }

  setEnabled(on) {
    this.enabled = on;
    if (this.master) this.master.gain.value = on ? 0.7 : 0;
  }

  get t() {
    return this.ctx ? this.ctx.currentTime : 0;
  }

  _noiseBuffer(duration = 0.3) {
    const sr = this.ctx.sampleRate;
    const buf = this.ctx.createBuffer(1, sr * duration, sr);
    const data = buf.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    return buf;
  }

  _burst({ duration = 0.3, freq = 600, gain = 0.4, type = 'lowpass', sweep = 0 }) {
    if (!this.ctx) return;
    const t = this.t;
    const src = this.ctx.createBufferSource();
    src.buffer = this._noiseBuffer(duration);
    const filter = this.ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.setValueAtTime(freq, t);
    if (sweep) filter.frequency.exponentialRampToValueAtTime(Math.max(60, freq + sweep), t + duration);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + duration);
    src.connect(filter).connect(g).connect(this.master);
    src.start(t);
    src.stop(t + duration + 0.02);
  }

  _tone({ freq = 440, duration = 0.15, gain = 0.2, type = 'sine', slide = 0 }) {
    if (!this.ctx) return;
    const t = this.t;
    const osc = this.ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    if (slide) osc.frequency.exponentialRampToValueAtTime(Math.max(40, freq + slide), t + duration);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + duration);
    osc.connect(g).connect(this.master);
    osc.start(t);
    osc.stop(t + duration + 0.02);
  }

  shot(type) {
    if (!this.enabled) return;
    const big = type === 'ht';
    this._burst({ duration: big ? 0.5 : 0.28, freq: big ? 900 : 1400, gain: big ? 0.55 : 0.35, sweep: big ? -700 : -1000 });
    this._tone({ freq: big ? 90 : 140, duration: big ? 0.35 : 0.18, gain: big ? 0.35 : 0.2, type: 'triangle', slide: -50 });
  }

  hit() {
    if (!this.enabled) return;
    this._tone({ freq: 1800, duration: 0.06, gain: 0.16, type: 'square', slide: -900 });
    this._burst({ duration: 0.18, freq: 1600, gain: 0.25, sweep: -900 });
  }

  ding() {
    if (!this.enabled) return;
    this._tone({ freq: 2400, duration: 0.08, gain: 0.14, type: 'sine' });
    this._tone({ freq: 3200, duration: 0.1, gain: 0.1, type: 'sine', slide: 400 });
  }

  explosion() {
    if (!this.enabled) return;
    this._burst({ duration: 0.7, freq: 500, gain: 0.6, sweep: -380 });
    this._tone({ freq: 70, duration: 0.6, gain: 0.4, type: 'sine', slide: -30 });
  }

  takeDamage() {
    if (!this.enabled) return;
    this._burst({ duration: 0.25, freq: 300, gain: 0.35 });
    this._tone({ freq: 120, duration: 0.2, gain: 0.3, type: 'sawtooth', slide: -70 });
  }

  ui() {
    if (!this.enabled) return;
    this._tone({ freq: 620, duration: 0.05, gain: 0.08, type: 'square' });
  }

  waveStart() {
    if (!this.enabled) return;
    this._tone({ freq: 330, duration: 0.18, gain: 0.12, type: 'triangle' });
    setTimeout(() => this._tone({ freq: 495, duration: 0.22, gain: 0.12, type: 'triangle' }), 160);
  }

  victory() {
    if (!this.enabled) return;
    const seq = [392, 523, 659, 784];
    seq.forEach((f, i) => setTimeout(() => this._tone({ freq: f, duration: 0.3, gain: 0.16, type: 'triangle' }), i * 150));
  }

  defeat() {
    if (!this.enabled) return;
    const seq = [330, 262, 196];
    seq.forEach((f, i) => setTimeout(() => this._tone({ freq: f, duration: 0.35, gain: 0.16, type: 'sawtooth' }), i * 200));
  }

  /** Гул двигателя: постоянный осциллятор, меняющий частоту от скорости. */
  startEngine() {
    if (!this.ctx || this.engine) return;
    const t = this.t;
    const osc = this.ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.value = 60;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 500;
    const g = this.ctx.createGain();
    g.gain.value = 0.0001;
    osc.connect(filter).connect(g).connect(this.master);
    osc.start(t);
    this.engine = osc;
    this.engineGain = g;
    this.engineFilter = filter;
  }

  updateEngine(speedRatio, moving) {
    if (!this.engine || !this.ctx) return;
    const t = this.t;
    const freq = 55 + speedRatio * 55;
    this.engine.frequency.setTargetAtTime(freq, t, 0.15);
    const gain = moving ? 0.05 + speedRatio * 0.05 : 0.018;
    this.engineGain.gain.setTargetAtTime(gain, t, 0.2);
    this.engineFilter.frequency.setTargetAtTime(moving ? 400 + speedRatio * 600 : 250, t, 0.2);
  }

  stopEngine() {
    if (!this.engine) return;
    try {
      this.engineGain.gain.setTargetAtTime(0.0001, this.t, 0.05);
      this.engine.stop(this.t + 0.2);
    } catch { /* уже остановлен */ }
    this.engine = null;
  }
}
