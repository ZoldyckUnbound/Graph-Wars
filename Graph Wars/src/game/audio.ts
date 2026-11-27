/* ============================================================
   GRAPH WARS — procedural audio (Web Audio, zero assets)
   ============================================================ */

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let muted = false;
let noiseBuf: AudioBuffer | null = null;

function ac(): AudioContext | null {
  if (typeof window === "undefined") return null;
  if (!ctx) {
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = 0.5;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.ratio.value = 8;
    master.connect(comp);
    comp.connect(ctx.destination);
    const len = Math.floor(ctx.sampleRate * 1.2);
    noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  }
  if (ctx.state === "suspended") void ctx.resume();
  return ctx;
}

export const audio = {
  unlock() { ac(); },
  isMuted: () => muted,
  setMuted(m: boolean) {
    muted = m;
    if (master) master.gain.value = m ? 0 : 0.5;
  },
  toggle() {
    this.setMuted(!muted);
    return muted;
  },
};

function tone(
  freq: number, dur: number, type: OscillatorType, vol: number,
  slideTo?: number, delay = 0, detune = 0,
) {
  const c = ac(); if (!c || !master || muted) return;
  const t0 = c.currentTime + delay;
  const o = c.createOscillator();
  const g = c.createGain();
  o.type = type;
  o.frequency.setValueAtTime(Math.max(20, freq), t0);
  o.detune.value = detune;
  if (slideTo) o.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), t0 + dur);
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(vol, t0 + Math.min(0.02, dur * 0.25));
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  o.connect(g); g.connect(master);
  o.start(t0); o.stop(t0 + dur + 0.05);
}

function noise(dur: number, vol: number, filterFreq: number, type: BiquadFilterType = "bandpass", delay = 0, sweepTo?: number) {
  const c = ac(); if (!c || !master || !noiseBuf || muted) return;
  const t0 = c.currentTime + delay;
  const s = c.createBufferSource();
  s.buffer = noiseBuf;
  s.playbackRate.value = 0.8 + Math.random() * 0.5;
  const f = c.createBiquadFilter();
  f.type = type;
  f.frequency.setValueAtTime(filterFreq, t0);
  if (sweepTo) f.frequency.exponentialRampToValueAtTime(Math.max(40, sweepTo), t0 + dur);
  f.Q.value = 1.1;
  const g = c.createGain();
  g.gain.setValueAtTime(vol, t0);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  s.connect(f); f.connect(g); g.connect(master);
  s.start(t0); s.stop(t0 + dur + 0.05);
}

export const sfx = {
  hover: () => tone(880, 0.05, "sine", 0.045),
  click: () => { tone(520, 0.07, "square", 0.07, 760); noise(0.05, 0.05, 2400); },
  back: () => tone(420, 0.1, "triangle", 0.06, 220),
  type: () => tone(1500 + Math.random() * 500, 0.025, "square", 0.018),

  lock: () => { tone(440, 0.09, "square", 0.08, 660); tone(660, 0.16, "triangle", 0.07, 990, 0.06); noise(0.09, 0.05, 3000); },
  unlockSoft: () => tone(600, 0.12, "triangle", 0.05, 300),
  deny: () => { tone(180, 0.22, "sawtooth", 0.09, 90); tone(120, 0.28, "square", 0.06, 70, 0.02); },
  undefinedErr: () => { tone(200, 0.14, "sawtooth", 0.08, 140); tone(150, 0.3, "square", 0.05, 80, 0.1); noise(0.2, 0.05, 700, "lowpass"); },

  tick: () => tone(1200, 0.035, "square", 0.05),
  tickHot: () => { tone(1500, 0.06, "square", 0.09, 1800); },

  vote: () => { tone(700, 0.06, "triangle", 0.06, 1050); },
  voteWin: () => { [523, 659, 784, 1046].forEach((f, i) => tone(f, 0.22, "triangle", 0.09, f * 1.01, i * 0.075)); },

  roundStart: () => { tone(330, 0.14, "sawtooth", 0.07, 495); tone(495, 0.24, "square", 0.05, 660, 0.1); },
  whoosh: () => noise(0.4, 0.14, 500, "bandpass", 0, 3200),

  launch: (pitch = 1) => {
    tone(180 * pitch, 0.5, "sawtooth", 0.07, 900 * pitch);
    noise(0.45, 0.13, 700, "bandpass", 0, 4200);
    tone(90 * pitch, 0.35, "sine", 0.09, 260 * pitch);
  },
  beamTravel: () => noise(0.1, 0.03, 2600, "highpass"),

  chunk: () => { noise(0.28, 0.19, 900, "lowpass", 0, 220); tone(140, 0.16, "square", 0.07, 60); },

  hit: () => { tone(300, 0.1, "square", 0.13, 120); noise(0.18, 0.16, 1800, "bandpass", 0, 400); tone(90, 0.2, "sine", 0.14, 45); },

  knock: () => { tone(220, 0.13, "triangle", 0.11, 110); noise(0.14, 0.1, 1200, "lowpass"); },

  eliminate: () => {
    noise(0.7, 0.26, 1400, "lowpass", 0, 120);
    tone(420, 0.5, "sawtooth", 0.13, 60);
    tone(160, 0.8, "sine", 0.15, 42, 0.03);
    tone(880, 0.22, "square", 0.07, 220, 0.02);
  },

  introHit: () => { tone(70, 0.9, "sine", 0.2, 44); noise(0.6, 0.14, 900, "lowpass", 0, 140); tone(330, 0.4, "square", 0.06, 165, 0.02); },

  victory: () => {
    const seq = [523, 659, 784, 1046, 784, 1046, 1318];
    seq.forEach((f, i) => { tone(f, 0.34, "triangle", 0.11, f, i * 0.13); tone(f / 2, 0.34, "sine", 0.07, f / 2, i * 0.13); });
    noise(0.9, 0.06, 3000, "highpass", 0.1);
  },
  defeat: () => { [392, 349, 311, 233].forEach((f, i) => tone(f, 0.5, "sawtooth", 0.08, f * 0.98, i * 0.17)); },

  spectate: () => tone(500, 0.1, "sine", 0.05, 700),
};
