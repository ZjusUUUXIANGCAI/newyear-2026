// WebAudio 合成音效：火箭升空、爆炸（按距离/类型）、环境氛围音乐、跨年钟声
// 全部程序合成，无任何外部音频文件 / 版权音乐
import { clamp } from './config.js';

const CHORDS = [
  [110.0, 164.81, 220.0, 261.63],   // Am
  [87.31, 130.81, 174.61, 220.0],   // F
  [130.81, 196.0, 261.63, 329.63],  // C
  [98.0, 146.83, 196.0, 293.66],    // G
];
const BELLS = [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5];

export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.sfxBus = null;
    this.musicBus = null;
    this.volume = 0.72;
    this.muted = false;
    this.musicOn = false;
    this.chordIdx = 0;
    this.musicTimer = null;
    this.noiseBuf = null;
    this.boomCount = 0;
  }

  init() {
    if (this.ctx) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    try {
      this.ctx = new AC();
      const ctx = this.ctx;

      this.master = ctx.createGain();
      this.master.gain.value = this.muted ? 0 : this.volume;
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -16;
      comp.knee.value = 22;
      comp.ratio.value = 5;
      comp.attack.value = 0.004;
      comp.release.value = 0.25;
      this.master.connect(comp);
      comp.connect(ctx.destination);

      this.sfxBus = ctx.createGain();
      this.sfxBus.gain.value = 1.0;
      this.sfxBus.connect(this.master);

      this.musicBus = ctx.createGain();
      this.musicBus.gain.value = 0.0;
      this.musicBus.connect(this.master);

      // 白噪声缓冲（2 秒）
      const len = ctx.sampleRate * 2;
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      this.noiseBuf = buf;
    } catch (e) {
      this.ctx = null;
    }
  }

  unlock() {
    this.init();
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  setVolume(v) {
    this.volume = clamp(v, 0, 1);
    if (this.master) {
      this.master.gain.setTargetAtTime(this.muted ? 0 : this.volume, this.ctx.currentTime, 0.03);
    }
  }

  setMuted(m) {
    this.muted = !!m;
    if (this.master) {
      this.master.gain.setTargetAtTime(this.muted ? 0 : this.volume, this.ctx.currentTime, 0.03);
    }
  }

  _panNode(pan) {
    const ctx = this.ctx;
    if (ctx.createStereoPanner) {
      const p = ctx.createStereoPanner();
      p.pan.value = clamp(pan, -1, 1);
      return p;
    }
    return ctx.createGain();
  }

  /* ---------- 火箭升空 ---------- */
  rocket(pan = 0, far = 0) {
    if (!this.ctx || !this.noiseBuf) return;
    try {
      const ctx = this.ctx, t = ctx.currentTime;
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuf;
      src.loop = true;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.Q.value = 1.1;
      bp.frequency.setValueAtTime(320, t);
      bp.frequency.exponentialRampToValueAtTime(1400, t + 0.95);
      const g = ctx.createGain();
      const vol = 0.055 * (1 - far * 0.45);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(vol, t + 0.65);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 1.25);
      const panN = this._panNode(pan);
      src.connect(bp); bp.connect(g); g.connect(panN); panN.connect(this.sfxBus);
      src.start(t, Math.random() * 1.5);
      src.stop(t + 1.3);
    } catch (_) { /* 忽略 */ }
  }

  /* ---------- 爆炸 ---------- */
  boom(size = 1, pan = 0, type = 'chrys') {
    if (!this.ctx || !this.noiseBuf) return;
    if (this.boomCount > 10) return; // 防止爆音堆叠
    try {
      const ctx = this.ctx, t = ctx.currentTime;
      const panN = this._panNode(pan * 0.7);
      panN.connect(this.sfxBus);
      const s = clamp(size, 0.5, 2.4);
      this.boomCount++;

      // 低频轰鸣
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(96 + Math.random() * 20, t);
      osc.frequency.exponentialRampToValueAtTime(34, t + 0.42);
      const og = ctx.createGain();
      og.gain.setValueAtTime(0.0001, t);
      og.gain.linearRampToValueAtTime(0.42 * s, t + 0.012);
      og.gain.exponentialRampToValueAtTime(0.0001, t + 0.7);
      osc.connect(og); og.connect(panN);
      osc.start(t); osc.stop(t + 0.75);

      // 中高频爆裂噪声
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuf;
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(1800, t);
      lp.frequency.exponentialRampToValueAtTime(260, t + 0.85);
      const ng = ctx.createGain();
      ng.gain.setValueAtTime(0.0001, t);
      ng.gain.linearRampToValueAtTime(0.36 * s, t + 0.015);
      ng.gain.exponentialRampToValueAtTime(0.0001, t + 1.15);
      src.connect(lp); lp.connect(ng); ng.connect(panN);
      src.start(t, Math.random() * 0.5);
      src.stop(t + 1.25);

      // 高频噼啪（垂柳 / 终极烟花更明显）
      const crackles = type === 'finale' ? 14 : (type === 'willow' ? 10 : 5);
      for (let i = 0; i < crackles; i++) {
        const dt = 0.16 + Math.random() * (type === 'willow' ? 1.5 : 0.85);
        const cs = ctx.createBufferSource();
        cs.buffer = this.noiseBuf;
        const hp = ctx.createBiquadFilter();
        hp.type = 'highpass';
        hp.frequency.value = 2400 + Math.random() * 2400;
        const cg = ctx.createGain();
        const cvol = (0.03 + Math.random() * 0.045) * s;
        cg.gain.setValueAtTime(0.0001, t + dt);
        cg.gain.linearRampToValueAtTime(cvol, t + dt + 0.008);
        cg.gain.exponentialRampToValueAtTime(0.0001, t + dt + 0.06 + Math.random() * 0.05);
        cs.connect(hp); hp.connect(cg); cg.connect(panN);
        cs.start(t + dt, Math.random() * 1.2);
        cs.stop(t + dt + 0.14);
      }

      setTimeout(() => { this.boomCount = Math.max(0, this.boomCount - 1); }, 1400);
    } catch (_) { /* 忽略 */ }
  }

  /* ---------- 环境氛围音乐（程序合成 pad + 钟琴点缀） ---------- */
  startMusic() {
    if (!this.ctx || this.musicOn) return;
    this.musicOn = true;
    const ctx = this.ctx;
    this.musicBus.gain.cancelScheduledValues(ctx.currentTime);
    this.musicBus.gain.setValueAtTime(0.0001, ctx.currentTime);
    this.musicBus.gain.linearRampToValueAtTime(0.55, ctx.currentTime + 4.0);
    this._scheduleChord();
    this.musicTimer = setInterval(() => this._scheduleChord(), 5200);
  }

  stopMusic() {
    this.musicOn = false;
    if (this.musicTimer) { clearInterval(this.musicTimer); this.musicTimer = null; }
    if (this.ctx && this.musicBus) {
      this.musicBus.gain.cancelScheduledValues(this.ctx.currentTime);
      this.musicBus.gain.setTargetAtTime(0.0001, this.ctx.currentTime, 0.5);
    }
  }

  _scheduleChord() {
    if (!this.ctx || !this.musicOn) return;
    try {
      const ctx = this.ctx;
      const t = ctx.currentTime + 0.08;
      const chord = CHORDS[this.chordIdx % CHORDS.length];
      this.chordIdx++;

      const filt = ctx.createBiquadFilter();
      filt.type = 'lowpass';
      filt.frequency.setValueAtTime(520, t);
      filt.frequency.linearRampToValueAtTime(820, t + 2.4);
      filt.frequency.linearRampToValueAtTime(480, t + 5.6);
      filt.Q.value = 0.6;
      filt.connect(this.musicBus);

      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, t);
      env.gain.linearRampToValueAtTime(0.115, t + 1.9);
      env.gain.setValueAtTime(0.115, t + 3.4);
      env.gain.linearRampToValueAtTime(0.0001, t + 6.2);
      env.connect(filt);

      chord.forEach((f, i) => {
        for (let d = -1; d <= 1; d += 2) {
          const o = ctx.createOscillator();
          o.type = i === 0 ? 'sine' : 'triangle';
          o.frequency.value = f * (1 + d * 0.0022);
          const g = ctx.createGain();
          g.gain.value = i === 0 ? 0.55 : 0.26;
          o.connect(g); g.connect(env);
          o.start(t); o.stop(t + 6.4);
        }
      });

      // 钟琴点缀
      const bells = 2 + ((Math.random() * 2) | 0);
      for (let i = 0; i < bells; i++) {
        const bt = t + 1.0 + Math.random() * 3.6;
        const bf = BELLS[(Math.random() * BELLS.length) | 0];
        const o = ctx.createOscillator();
        o.type = 'sine';
        o.frequency.value = bf;
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, bt);
        g.gain.linearRampToValueAtTime(0.035, bt + 0.01);
        g.gain.exponentialRampToValueAtTime(0.0001, bt + 1.6);
        o.connect(g); g.connect(this.musicBus);
        o.start(bt); o.stop(bt + 1.7);
      }
    } catch (_) { /* 忽略 */ }
  }

  /* ---------- 跨年钟声 / 庆祝号角 ---------- */
  fanfare() {
    if (!this.ctx) return;
    try {
      const ctx = this.ctx, t0 = ctx.currentTime + 0.05;
      const notes = [523.25, 659.25, 783.99, 1046.5, 1318.51, 1567.98];
      notes.forEach((f, i) => {
        const t = t0 + i * 0.14;
        for (const [type, vol, mul] of [['sine', 0.16, 1], ['triangle', 0.08, 2]]) {
          const o = ctx.createOscillator();
          o.type = type;
          o.frequency.value = f * mul;
          const g = ctx.createGain();
          g.gain.setValueAtTime(0.0001, t);
          g.gain.linearRampToValueAtTime(vol, t + 0.012);
          g.gain.exponentialRampToValueAtTime(0.0001, t + 2.2);
          o.connect(g); g.connect(this.sfxBus);
          o.start(t); o.stop(t + 2.3);
        }
      });
      // 低音铺底
      const o = ctx.createOscillator();
      o.type = 'sine';
      o.frequency.setValueAtTime(65.4, t0);
      o.frequency.linearRampToValueAtTime(130.8, t0 + 2.4);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.linearRampToValueAtTime(0.28, t0 + 0.1);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + 3.2);
      o.connect(g); g.connect(this.sfxBus);
      o.start(t0); o.stop(t0 + 3.3);
    } catch (_) { /* 忽略 */ }
  }
}
