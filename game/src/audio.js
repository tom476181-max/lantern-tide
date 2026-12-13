// Lantern Tide sound: every noise is synthesized with WebAudio at play time.
// No audio files, no network. The context is created lazily on the first
// user gesture so browsers never block it, and every call is a safe no-op
// until then (headless screenshot runs stay silent and error-free).

let ctx = null;
let master = null;

function ensure() {
  if (ctx) {
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    return true;
  }
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return false;
  try {
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = 0.5;
    master.connect(ctx.destination);
  } catch {
    ctx = null;
    return false;
  }
  return true;
}

// One oscillator note with a soft attack/decay envelope.
function tone(freq, dur, { type = 'sine', gain = 0.15, slideTo = null, delay = 0 } = {}) {
  if (!ctx) return;
  const t0 = ctx.currentTime + delay;
  const osc = ctx.createOscillator();
  const env = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t0);
  if (slideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), t0 + dur);
  env.gain.setValueAtTime(0.0001, t0);
  env.gain.exponentialRampToValueAtTime(gain, t0 + 0.015);
  env.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  osc.connect(env).connect(master);
  osc.start(t0);
  osc.stop(t0 + dur + 0.05);
}

// Filtered noise burst: water, splashes, line snaps.
function noise(dur, { gain = 0.12, freq = 900, q = 0.8, delay = 0, slideTo = null } = {}) {
  if (!ctx) return;
  const t0 = ctx.currentTime + delay;
  const len = Math.max(1, Math.floor(ctx.sampleRate * dur));
  const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
  const src = ctx.createBufferSource();
  src.buffer = buffer;
  const filter = ctx.createBiquadFilter();
  filter.type = 'bandpass';
  filter.frequency.setValueAtTime(freq, t0);
  if (slideTo) filter.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
  filter.Q.value = q;
  const env = ctx.createGain();
  env.gain.setValueAtTime(0.0001, t0);
  env.gain.exponentialRampToValueAtTime(gain, t0 + 0.02);
  env.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  src.connect(filter).connect(env).connect(master);
  src.start(t0);
}

export const sound = {
  unlock() { ensure(); },

  cast() { // rod whoosh as the line flies
    noise(0.35, { gain: 0.06, freq: 1400, slideTo: 500, q: 1.4 });
  },
  plop() { // bobber lands
    tone(320, 0.16, { gain: 0.12, slideTo: 90 });
    noise(0.18, { gain: 0.05, freq: 700, slideTo: 300 });
  },
  nibble() {
    tone(660, 0.07, { type: 'triangle', gain: 0.05 });
  },
  bite() { // the dive: two urgent blips
    tone(880, 0.09, { type: 'triangle', gain: 0.14 });
    tone(1174, 0.12, { type: 'triangle', gain: 0.14, delay: 0.09 });
    noise(0.25, { gain: 0.09, freq: 1000, slideTo: 400 });
  },
  strike() {
    noise(0.2, { gain: 0.1, freq: 1800, slideTo: 700, q: 1.2 });
    tone(196, 0.18, { type: 'triangle', gain: 0.1, slideTo: 147 });
  },
  reelClick() {
    noise(0.03, { gain: 0.035, freq: 2600, q: 2.5 });
  },
  creak() { // line under strain
    tone(110 + Math.random() * 40, 0.14, { type: 'sawtooth', gain: 0.025, slideTo: 90 });
  },
  splash(big = false) {
    noise(big ? 0.5 : 0.28, { gain: big ? 0.16 : 0.09, freq: 900, slideTo: 280 });
  },
  snap() {
    noise(0.12, { gain: 0.18, freq: 3200, q: 1 });
    tone(740, 0.22, { gain: 0.08, slideTo: 180 });
  },
  escape() {
    tone(392, 0.3, { type: 'triangle', gain: 0.09, slideTo: 262 });
    noise(0.3, { gain: 0.06, freq: 800, slideTo: 300, delay: 0.05 });
  },
  caught(rarity = 0) { // little pentatonic chime, brighter for rare fish
    const base = [523, 587, 659, 784];
    base.forEach((f, i) => tone(f * (rarity >= 2 ? 1.5 : 1), 0.22, {
      type: 'triangle', gain: 0.11, delay: i * 0.09,
    }));
    this.splash(true);
  },
  coin() {
    tone(1318, 0.09, { type: 'square', gain: 0.045 });
    tone(1760, 0.16, { type: 'square', gain: 0.045, delay: 0.07 });
  },
  denied() {
    tone(220, 0.16, { type: 'triangle', gain: 0.09, slideTo: 185 });
  },
  dayEnd() {
    [392, 330, 262].forEach((f, i) => tone(f, 0.4, {
      type: 'triangle', gain: 0.1, delay: i * 0.22,
    }));
  },
};
