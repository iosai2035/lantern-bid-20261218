// Synthesised sound for The Lantern Bid — no audio assets, everything is
// Web Audio oscillators and filtered noise, created on first user gesture.

let ctx = null;
let master = null;
let muted = false;

export function setMuted(value) { muted = value; }
export function isMuted() { return muted; }

function ensureContext() {
  if (ctx) {
    if (ctx.state === 'suspended') ctx.resume();
    return ctx;
  }
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return null;
  ctx = new AC();
  // One master chain with a gentle compressor so stacked stings
  // (trick win + Lantern bell + exact arpeggio) never clip.
  master = ctx.createGain();
  master.gain.value = 0.9;
  const compressor = ctx.createDynamicsCompressor();
  compressor.threshold.value = -18;
  compressor.ratio.value = 6;
  master.connect(compressor).connect(ctx.destination);
  return ctx;
}

function tone(freq, { type = 'sine', dur = 0.18, gain = 0.12, delay = 0, slide = 0 } = {}) {
  const ac = ensureContext();
  if (!ac || muted) return;
  const t0 = ac.currentTime + delay;
  const osc = ac.createOscillator();
  const amp = ac.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t0);
  if (slide) osc.frequency.exponentialRampToValueAtTime(Math.max(40, freq + slide), t0 + dur);
  amp.gain.setValueAtTime(0, t0);
  amp.gain.linearRampToValueAtTime(gain, t0 + 0.012);
  amp.gain.exponentialRampToValueAtTime(0.0008, t0 + dur);
  osc.connect(amp).connect(master);
  osc.start(t0);
  osc.stop(t0 + dur + 0.05);
}

function noiseBurst({ dur = 0.09, gain = 0.10, delay = 0, freq = 1800 } = {}) {
  const ac = ensureContext();
  if (!ac || muted) return;
  const t0 = ac.currentTime + delay;
  const len = Math.max(1, Math.floor(ac.sampleRate * dur));
  const buffer = ac.createBuffer(1, len, ac.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const src = ac.createBufferSource();
  src.buffer = buffer;
  const filter = ac.createBiquadFilter();
  filter.type = 'bandpass';
  filter.frequency.value = freq;
  filter.Q.value = 0.8;
  const amp = ac.createGain();
  amp.gain.value = gain;
  src.connect(filter).connect(amp).connect(master);
  src.start(t0);
}

// A soft card flick: short filtered noise, pitch varies a touch per card.
export function sfxPlay() {
  noiseBurst({ dur: 0.08, gain: 0.14, freq: 1500 + Math.random() * 900 });
}
export function sfxDeal() {
  for (let i = 0; i < 4; i++) noiseBurst({ dur: 0.06, gain: 0.08, delay: i * 0.07, freq: 1200 + i * 250 });
}
export function sfxBid() {
  tone(660, { type: 'triangle', dur: 0.12, gain: 0.10 });
  tone(880, { type: 'triangle', dur: 0.16, gain: 0.10, delay: 0.07 });
}
export function sfxTrickWin() {
  tone(523.25, { type: 'triangle', dur: 0.16, gain: 0.11 });
  tone(783.99, { type: 'triangle', dur: 0.22, gain: 0.11, delay: 0.09 });
}
export function sfxLantern() {
  // A little bell: the Lantern bonus catching light.
  tone(1318.5, { dur: 0.5, gain: 0.10 });
  tone(1975.5, { dur: 0.35, gain: 0.05, delay: 0.02 });
}
export function sfxExact() {
  [523.25, 659.25, 783.99, 1046.5].forEach((f, i) =>
    tone(f, { type: 'triangle', dur: 0.28, gain: 0.11, delay: i * 0.10 }));
}
export function sfxBust() {
  tone(220, { type: 'sawtooth', dur: 0.35, gain: 0.06, slide: -90 });
  tone(174.61, { type: 'triangle', dur: 0.4, gain: 0.10, delay: 0.08, slide: -40 });
}
export function sfxWin() {
  [523.25, 659.25, 783.99, 1046.5, 1318.5].forEach((f, i) =>
    tone(f, { type: 'triangle', dur: 0.45, gain: 0.12, delay: i * 0.14 }));
  tone(261.63, { dur: 1.1, gain: 0.08, delay: 0.1 });
}
export function sfxLose() {
  [392, 349.23, 311.13, 261.63].forEach((f, i) =>
    tone(f, { type: 'triangle', dur: 0.42, gain: 0.11, delay: i * 0.18 }));
}
export function sfxClick() {
  tone(740, { type: 'triangle', dur: 0.07, gain: 0.07 });
}
export function sfxIllegal() {
  tone(185, { type: 'square', dur: 0.09, gain: 0.045 });
}
