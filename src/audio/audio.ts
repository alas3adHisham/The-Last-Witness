// Fully synthesized audio (Web Audio API): original sound effects and a tiny chiptune sequencer.
// No audio files, so everything works offline and the build stays small.
type Track = { bpm: number; lead: (number | null)[]; bass: (number | null)[]; wave?: OscillatorType; drums?: string };

const N = (n: number) => 440 * Math.pow(2, (n - 69) / 12);
// note helpers: C4 = 60
const C = 60, D = 62, E = 64, F = 65, G = 67, A = 69, B = 71;
const _ = null;

const TRACKS: Record<string, Track> = {
  title: { bpm: 84, wave: 'triangle', lead: [E + 12, _, D + 12, C + 12, B, _, G, _, A, _, C + 12, _, B, _, _, _, E + 12, _, D + 12, C + 12, B, _, E + 12, _, D + 12, _, _, _, _, _, _, _], bass: [A - 24, _, _, _, E - 24, _, _, _, F - 24, _, _, _, G - 24, _, _, _, A - 24, _, _, _, E - 24, _, _, _, F - 24, _, G - 24, _, A - 24, _, _, _] },
  market: { bpm: 112, wave: 'square', lead: [G, A, B, D + 12, B, _, G, _, A, B, C + 12, E + 12, D + 12, _, _, _, G, A, B, D + 12, E + 12, _, D + 12, B, A, _, G, _, A, _, _, _], bass: [G - 24, _, D - 12, _, G - 24, _, D - 12, _, C - 12, _, G - 24, _, D - 12, _, A - 24, _, G - 24, _, D - 12, _, C - 12, _, E - 12, _, D - 12, _, D - 12, _, G - 24, _, _, _], drums: 'k.h.s.h.k.h.s.hh' },
  town: { bpm: 96, wave: 'triangle', lead: [E, G, A, _, G, E, D, _, E, G, A, C + 12, B, _, A, _, G, E, D, _, C, D, E, G, E, _, D, _, C, _, _, _], bass: [C - 24, _, G - 24, _, A - 24, _, E - 24, _, F - 24, _, C - 24, _, G - 24, _, _, _, C - 24, _, G - 24, _, A - 24, _, E - 24, _, F - 24, _, G - 24, _, C - 24, _, _, _] },
  battle: { bpm: 140, wave: 'square', lead: [A, _, A, C + 12, B, A, E, _, F, _, F, A, G, F, E, _, A, _, A, C + 12, D + 12, C + 12, B, A, G, A, B, G, A, _, _, _], bass: [A - 24, A - 12, A - 24, A - 12, A - 24, A - 12, A - 24, A - 12, F - 24, F - 12, F - 24, F - 12, G - 24, G - 12, G - 24, G - 12, A - 24, A - 12, A - 24, A - 12, D - 24, D - 12, D - 24, D - 12, E - 24, E - 12, E - 24, E - 12, A - 24, _, A - 24, _], drums: 'k.hsk.hsk.hsk.hs' },
  battle2: { bpm: 132, wave: 'square', lead: [D + 12, _, A, _, C + 12, B, A, _, G, _, F, G, A, _, _, _, D + 12, _, A, _, F + 12, E + 12, D + 12, _, C + 12, B, A, B, A, _, _, _], bass: [D - 24, _, D - 12, D - 24, C - 24, _, C - 12, C - 24, B - 36, _, B - 24, B - 36, A - 36, _, A - 24, A - 36, D - 24, _, D - 12, D - 24, F - 24, _, F - 12, F - 24, G - 24, _, G - 12, G - 24, A - 24, _, A - 24, _], drums: 'k.h.s.hkk.h.s.h.' },
  boss: { bpm: 150, wave: 'sawtooth', lead: [E, F, E, D + 1, E, _, B - 12, _, C, D, C, B - 12, C, _, A - 12, _, E, F, E, D + 1, E, _, G, _, F, E, D, C, B - 12, _, _, _], bass: [E - 24, E - 12, E - 24, E - 12, E - 24, E - 12, E - 24, E - 12, C - 24, C - 12, C - 24, C - 12, A - 36, A - 24, A - 36, A - 24, E - 24, E - 12, E - 24, E - 12, G - 24, G - 12, G - 24, G - 12, F - 24, F - 12, F - 24, F - 12, B - 36, B - 24, B - 36, B - 24], drums: 'kkhskkhskkhskhss' },
  lucifer: { bpm: 60, wave: 'sine', lead: [B - 12, _, _, D, _, _, F + 1, _, _, E, _, _, _, _, _, _, B - 12, _, _, D, _, _, G, _, F + 1, _, _, _, _, _, _, _], bass: [B - 36, _, _, _, _, _, _, _, G - 36, _, _, _, _, _, _, _, E - 36, _, _, _, _, _, _, _, F - 36 + 1, _, _, _, _, _, _, _] },
  victory: { bpm: 150, wave: 'square', lead: [C + 12, _, C + 12, C + 12, D + 12, _, E + 12, _, G + 12, _, _, _, E + 12, F + 12, G + 12, _, _, _, _, _, _, _, _, _, _, _, _, _, _, _, _, _], bass: [C - 12, _, C - 12, _, G - 24, _, C - 12, _, E - 12, _, _, _, C - 12, _, G - 12, _, _, _, _, _, _, _, _, _, _, _, _, _, _, _, _, _] },
  night: { bpm: 70, wave: 'triangle', lead: [A, _, C + 12, _, E + 12, _, D + 12, _, C + 12, _, B, _, A, _, _, _, F, _, A, _, C + 12, _, B, _, G, _, E, _, A, _, _, _], bass: [A - 24, _, _, _, E - 24, _, _, _, F - 24, _, _, _, E - 24, _, _, _, D - 24, _, _, _, A - 24, _, _, _, E - 24, _, _, _, A - 24, _, _, _] },
};

class AudioEngine {
  ctx: AudioContext | null = null;
  master!: GainNode;
  sfxBus!: GainNode;
  musicBus!: GainNode;
  noise!: AudioBuffer;
  sfxOn = true;
  musicOn = true;
  current: string | null = null;
  pending: string | null = null;
  private timer: number | null = null;
  private step = 0;
  private nextTime = 0;

  unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC({ latencyHint: 'interactive' });
      this.master = this.ctx.createGain(); this.master.gain.value = 0.7;
      const comp = this.ctx.createDynamicsCompressor(); comp.threshold.value = -16; comp.ratio.value = 5;
      this.master.connect(comp).connect(this.ctx.destination);
      this.sfxBus = this.ctx.createGain(); this.sfxBus.gain.value = 0.5; this.sfxBus.connect(this.master);
      this.musicBus = this.ctx.createGain(); this.musicBus.gain.value = 0.16; this.musicBus.connect(this.master);
      this.noise = this.ctx.createBuffer(1, this.ctx.sampleRate, this.ctx.sampleRate);
      const d = this.noise.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    if (this.ctx.state === 'suspended') this.ctx.resume();
    if (this.pending) { const t = this.pending; this.pending = null; this.music(t); }
  }
  suspend() { if (this.ctx?.state === 'running') this.ctx.suspend(); }
  resume() { if (this.ctx?.state === 'suspended') this.ctx.resume(); }

  private tone(f0: number, f1: number, dur: number, vol: number, type: OscillatorType = 'square', at = 0, bus?: GainNode) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime + at;
    const o = this.ctx.createOscillator(), g = this.ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(bus || this.sfxBus);
    o.start(t); o.stop(t + dur + 0.02);
  }
  private hiss(dur: number, vol: number, freq: number, at = 0, bus?: GainNode, q = 1) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime + at;
    const src = this.ctx.createBufferSource(); src.buffer = this.noise;
    const f = this.ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = q;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(bus || this.sfxBus);
    src.start(t, Math.random() * 0.5); src.stop(t + dur + 0.02);
  }

  play(name: string) {
    if (!this.ctx || !this.sfxOn) return;
    switch (name) {
      case 'cursor': this.tone(880, 880, 0.03, 0.08); break;
      case 'select': this.tone(660, 990, 0.07, 0.15); break;
      case 'back': this.tone(520, 300, 0.08, 0.12); break;
      case 'deny': this.tone(180, 140, 0.14, 0.18, 'sawtooth'); break;
      case 'step': this.hiss(0.04, 0.05, 900); break;
      case 'swing': this.hiss(0.12, 0.25, 2400, 0, undefined, 0.7); break;
      case 'hit': this.hiss(0.1, 0.5, 700); this.tone(220, 90, 0.12, 0.3); break;
      case 'crit': this.hiss(0.16, 0.6, 1200); this.tone(880, 110, 0.25, 0.3, 'sawtooth'); break;
      case 'miss': this.hiss(0.18, 0.18, 4000, 0, undefined, 0.5); break;
      case 'arrow': this.hiss(0.2, 0.2, 3000, 0, undefined, 2); break;
      case 'ember': this.hiss(0.5, 0.45, 500, 0, undefined, 0.5); this.tone(300, 80, 0.5, 0.2, 'sawtooth'); break;
      case 'mend': [0, 0.08, 0.16, 0.24].forEach((t, i) => this.tone(N(72 + i * 4), N(72 + i * 4), 0.18, 0.12, 'sine', t)); break;
      case 'drain': this.tone(200, 60, 0.9, 0.25, 'sawtooth'); this.hiss(0.9, 0.2, 300); break;
      case 'hellfire': this.hiss(1.0, 0.6, 250, 0, undefined, 0.4); this.tone(110, 40, 1.0, 0.35, 'sawtooth'); break;
      case 'defeat': this.tone(400, 60, 0.5, 0.25, 'square'); break;
      case 'levelup': [0, 0.1, 0.2, 0.3, 0.45].forEach((t, i) => this.tone(N([72, 76, 79, 84, 88][i]), N([72, 76, 79, 84, 88][i]), 0.14, 0.14, 'square', t)); break;
      case 'coin': this.tone(1320, 1320, 0.05, 0.12); this.tone(1760, 1760, 0.12, 0.12, 'square', 0.05); break;
      case 'gulp': this.tone(300, 120, 0.12, 0.2, 'sine'); this.tone(160, 90, 0.18, 0.2, 'sine', 0.12); break;
      case 'thud': this.hiss(0.2, 0.5, 200); this.tone(120, 50, 0.2, 0.4, 'sine'); break;
      case 'horn': this.tone(N(55), N(55), 0.5, 0.2, 'sawtooth'); this.tone(N(62), N(62), 0.7, 0.2, 'sawtooth', 0.45); break;
      case 'chest': [0, 0.07, 0.14].forEach((t, i) => this.tone(N(76 + i * 3), N(76 + i * 3), 0.1, 0.12, 'triangle', t)); break;
      case 'join': [0, 0.1, 0.2].forEach((t, i) => this.tone(N(67 + i * 5), N(67 + i * 5), 0.16, 0.14, 'square', t)); break;
      case 'turn': this.tone(N(84), N(84), 0.05, 0.08, 'triangle'); break;
      case 'lucifer': this.tone(N(47), N(46), 1.2, 0.18, 'sine'); this.tone(N(54), N(53), 1.2, 0.1, 'sine', 0.05); break;
      case 'sync_fail': this.tone(N(64), N(52), 0.5, 0.15, 'sine'); break;
      case 'quake': this.hiss(1.2, 0.5, 90, 0, undefined, 0.3); break;
      case 'buy': this.play('coin'); break;
    }
  }

  music(name: string | null) {
    if (name === this.current) return;
    this.stopMusic();
    this.current = name;
    if (!name) return;
    if (!this.ctx) { this.pending = name; return; }
    const tr = TRACKS[name];
    if (!tr) return;
    this.step = 0;
    this.nextTime = this.ctx.currentTime + 0.1;
    const spb = 60 / tr.bpm / 2; // eighth notes
    const tick = () => {
      if (!this.ctx || this.current !== name) return;
      while (this.nextTime < this.ctx.currentTime + 0.25) {
        const i = this.step % tr.lead.length;
        const at = this.nextTime - this.ctx.currentTime;
        if (this.musicOn) {
          const l = tr.lead[i], b = tr.bass[i % tr.bass.length];
          if (l != null) this.tone(N(l), N(l), spb * 1.6, 0.18, tr.wave || 'square', at, this.musicBus);
          if (b != null) this.tone(N(b), N(b), spb * 1.8, 0.28, 'triangle', at, this.musicBus);
          const dch = tr.drums?.[i % tr.drums.length];
          if (dch === 'k') this.tone(140, 45, 0.12, 0.5, 'sine', at, this.musicBus);
          if (dch === 's') this.hiss(0.1, 0.35, 1800, at, this.musicBus);
          if (dch === 'h') this.hiss(0.03, 0.15, 7000, at, this.musicBus);
        }
        this.nextTime += spb;
        this.step++;
      }
    };
    tick();
    this.timer = window.setInterval(tick, 60);
  }
  stopMusic() { if (this.timer != null) clearInterval(this.timer); this.timer = null; this.current = null; }
}

export const Audio = new AudioEngine();
