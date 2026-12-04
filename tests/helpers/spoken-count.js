/**
 * Spoken "one, two, three, four" counted on every beat (to a click), like a real
 * test take: short speech syllables (~220-300 ms) with a falling speech pitch, unvoiced
 * consonant fronts on "two" (t), "three" (th) and "four" (f), uneven loudness, ±jitter,
 * room tone, a breath before the first count and a stop-button tail.
 */
import { lcg } from './synth-voice.js';

const WORDS = [
  { cons: 0, f0: 165, dur: 0.26 }, // one
  { cons: 0.045, f0: 175, dur: 0.24 }, // two (t burst)
  { cons: 0.07, f0: 170, dur: 0.25 }, // three (th)
  { cons: 0.065, f0: 150, dur: 0.3 }, // four (f)
];

export function spokenCount(o = {}) {
  const sr = o.sr ?? 44100;
  const bpm = o.bpm ?? 100;
  const beats = o.beats ?? 16;
  const beat = 60 / bpm;
  const lead = o.leadSec ?? 0.5;
  const jit = (o.jitterMs ?? 15) / 1000;
  const rnd = lcg(o.seed ?? 21);
  const len = Math.round((lead + beats * beat + (o.tailSec ?? 0.6)) * sr);
  const x = new Float32Array(len);
  for (let i = 0; i < len; i++) x[i] = 0.003 * (rnd() * 2 - 1);
  // breath before "one"
  const bs = Math.round((lead - 0.35) * sr);
  for (let i = Math.max(0, bs); i < Math.round((lead - 0.08) * sr); i++) x[i] += 0.025 * Math.sin((Math.PI * (i - bs)) / (0.27 * sr)) * (rnd() * 2 - 1);
  const truth = [];
  for (let b = 0; b < beats; b++) {
    const w = WORDS[b % 4];
    // The perceived beat is the vowel (voiced) onset; consonants come just before it.
    const t = lead + b * beat + (rnd() * 2 - 1) * jit;
    truth.push(t);
    const amp = (o.amp ?? 0.35) * (0.75 + 0.4 * rnd()) * (b % 4 === 0 ? 1.1 : 1);
    if (w.cons) {
      const cs = Math.round((t - w.cons) * sr);
      for (let i = cs; i < Math.round(t * sr); i++) x[i] += amp * 0.18 * (rnd() * 2 - 1);
    }
    const s = Math.round(t * sr);
    const n = Math.round(w.dur * (o.durScale ?? 1) * sr);
    let ph = 0;
    for (let i = 0; i < n && s + i < len; i++) {
      const tt = i / sr;
      const f = w.f0 * (1 - 0.18 * (tt / w.dur));
      ph += (2 * Math.PI * f) / sr;
      const env = Math.min(1, tt / 0.015) * Math.exp(-tt / (w.dur * 0.9)) * Math.min(1, (n - i) / (0.04 * sr));
      const v = Math.sin(ph) + 0.6 * Math.sin(2 * ph) + 0.4 * Math.sin(3 * ph) + 0.25 * Math.sin(5 * ph);
      x[s + i] += amp * env * v * 0.55;
    }
  }
  const click = len - Math.round(0.05 * sr);
  for (let i = 0; i < 40; i++) x[click + i] += 0.25 * (i % 2 ? 1 : -1) * (1 - i / 40);
  return { x, sr, truth, lead, beat, bpm };
}
