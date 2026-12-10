import { store } from './rng.js';
// Tiny synthesized sound engine (no audio files needed).
export class Audio {
  constructor() {
    this.ctx = null;
    this.enabled = store.get('shunt.sound') !== 'off';
    this.clackT = 0;
  }

  unlock() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = (this.ctx = new AC());
    this.master = ctx.createGain();
    this.master.gain.value = this.enabled ? 0.8 : 0;
    this.master.connect(ctx.destination);
    // noise buffer
    const len = ctx.sampleRate * 2;
    this.noise = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    // engine: two detuned saws + rumble through lowpass
    this.engGain = ctx.createGain(); this.engGain.gain.value = 0;
    this.engFilter = ctx.createBiquadFilter(); this.engFilter.type = 'lowpass'; this.engFilter.frequency.value = 300;
    this.engFilter.connect(this.engGain); this.engGain.connect(this.master);
    this.osc1 = ctx.createOscillator(); this.osc1.type = 'sawtooth'; this.osc1.frequency.value = 38;
    this.osc2 = ctx.createOscillator(); this.osc2.type = 'square'; this.osc2.frequency.value = 57;
    const g2 = ctx.createGain(); g2.gain.value = 0.35;
    this.osc1.connect(this.engFilter); this.osc2.connect(g2); g2.connect(this.engFilter);
    const rumble = ctx.createBufferSource(); rumble.buffer = this.noise; rumble.loop = true;
    const rf = ctx.createBiquadFilter(); rf.type = 'lowpass'; rf.frequency.value = 120;
    const rg = ctx.createGain(); rg.gain.value = 0.6;
    rumble.connect(rf); rf.connect(rg); rg.connect(this.engFilter);
    this.osc1.start(); this.osc2.start(); rumble.start();
    // ambience: soft wind/sea
    const amb = ctx.createBufferSource(); amb.buffer = this.noise; amb.loop = true;
    const af = ctx.createBiquadFilter(); af.type = 'bandpass'; af.frequency.value = 500; af.Q.value = 0.4;
    this.ambGain = ctx.createGain(); this.ambGain.gain.value = 0.025;
    amb.connect(af); af.connect(this.ambGain); this.ambGain.connect(this.master);
    amb.start();
  }

  setEnabled(on) {
    this.enabled = on;
    store.set('shunt.sound', on ? 'on' : 'off');
    if (this.master) this.master.gain.setTargetAtTime(on ? 0.8 : 0, this.ctx.currentTime, 0.05);
  }

  update(dt, speed, throttle, inTunnel) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const a = Math.abs(speed), th = Math.abs(throttle);
    this.osc1.frequency.setTargetAtTime(34 + th * 26 + a * 1.2, t, 0.3);
    this.osc2.frequency.setTargetAtTime(51 + th * 39 + a * 1.8, t, 0.3);
    this.engFilter.frequency.setTargetAtTime(220 + th * 650, t, 0.3);
    this.engGain.gain.setTargetAtTime((0.11 + th * 0.12) * (inTunnel ? 1.6 : 1), t, 0.2);
    // rail joints: clack-clack every 15 m
    if (a > 0.4) {
      this.clackT += a * dt;
      if (this.clackT > 15) {
        this.clackT = 0;
        const v = Math.min(1, 0.25 + a / 18) * (inTunnel ? 1.5 : 1);
        this.click(t, v * 0.5, 1800);
        this.click(t + 2.6 / a, v * 0.5, 1600);
      }
    }
  }

  click(when, vol, freq) {
    const ctx = this.ctx;
    const src = ctx.createBufferSource(); src.buffer = this.noise;
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = 2;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, when);
    g.gain.linearRampToValueAtTime(vol, when + 0.004);
    g.gain.exponentialRampToValueAtTime(0.001, when + 0.07);
    src.connect(f); f.connect(g); g.connect(this.master);
    src.start(when, Math.random()); src.stop(when + 0.1);
  }

  clank(strength = 1) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.click(t, 0.9 * strength, 900);
    this.click(t + 0.03, 0.6 * strength, 2600);
    for (const [f, d] of [[410, 0.25], [637, 0.18], [1130, 0.12]]) {
      const o = this.ctx.createOscillator(); o.type = 'triangle'; o.frequency.value = f;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.12 * strength, t); g.gain.exponentialRampToValueAtTime(0.001, t + d);
      o.connect(g); g.connect(this.master); o.start(t); o.stop(t + d + 0.02);
    }
  }

  switchClick() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.click(t, 0.5, 3000); this.click(t + 0.09, 0.4, 2200);
  }

  horn(duration = 0.8) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const f = this.ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 1800;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.16, t + 0.05);
    g.gain.setValueAtTime(0.16, t + duration); g.gain.linearRampToValueAtTime(0, t + duration + 0.15);
    f.connect(g); g.connect(this.master);
    for (const fr of [311, 370, 466]) {
      const o = this.ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = fr;
      o.connect(f); o.start(t); o.stop(t + duration + 0.2);
    }
  }

  jingle() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    [523, 659, 784, 1047, 784, 1047].forEach((fr, i) => {
      const o = this.ctx.createOscillator(); o.type = 'triangle'; o.frequency.value = fr;
      const g = this.ctx.createGain();
      const s = t + i * 0.13;
      g.gain.setValueAtTime(0, s); g.gain.linearRampToValueAtTime(0.2, s + 0.02); g.gain.exponentialRampToValueAtTime(0.001, s + 0.4);
      o.connect(g); g.connect(this.master); o.start(s); o.stop(s + 0.45);
    });
  }

  bump() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const o = this.ctx.createOscillator(); o.type = 'sine'; o.frequency.setValueAtTime(90, t); o.frequency.exponentialRampToValueAtTime(40, t + 0.25);
    const g = this.ctx.createGain(); g.gain.setValueAtTime(0.5, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.3);
    o.connect(g); g.connect(this.master); o.start(t); o.stop(t + 0.32);
    this.click(t, 0.7, 700);
  }
}
