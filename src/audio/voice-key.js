/**
 * Voice Key Sync (v0.5.4): detect the key you sang in and map it onto the band's root.
 *
 * Pitch comes from analyzeVoice() (NSDF f0 on clearly voiced frames only). Frames are folded
 * into a 12-bin pitch-class histogram weighted by loudness, after removing the singer's
 * overall tuning offset (so a slightly sharp/flat singer still lands on the right notes).
 * Krumhansl–Schmuckler profiles pick major vs minor; the last long note gets a small
 * tonic bonus because sung lines usually come home to the tonic.
 */
import { analyzeVoice } from './voice-analysis.js';
import { BASS_ROOTS } from './kits.js';

export const NOTE_NAMES = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];
const MAJOR = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
const MINOR = [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];
/** Style scales that sound major-ish (vs minor-ish). */
const MAJOR_FAMILY = ['major', 'mixolydian'];

function corr(a, b) {
  const n = a.length;
  let ma = 0;
  let mb = 0;
  for (let i = 0; i < n; i++) {
    ma += a[i];
    mb += b[i];
  }
  ma /= n;
  mb /= n;
  let num = 0;
  let da = 0;
  let db = 0;
  for (let i = 0; i < n; i++) {
    num += (a[i] - ma) * (b[i] - mb);
    da += (a[i] - ma) ** 2;
    db += (b[i] - mb) ** 2;
  }
  return da && db ? num / Math.sqrt(da * db) : 0;
}

/**
 * @param {Float32Array} x
 * @param {number} sr
 * @returns {{ found: boolean, pc: number, mode: 'major'|'minor', name: string, label: string,
 *   confidence: number, tuningCents: number, histogram: number[] }}
 */
export function detectVoiceKey(x, sr, opts = {}) {
  const v = opts.analysis || analyzeVoice(x, sr);
  const none = { found: false, pc: 9, mode: 'major', name: 'A', label: 'A', confidence: 0, tuningCents: 0, histogram: new Array(12).fill(0) };
  if (!v.found) return none;
  const midis = [];
  const weights = [];
  const frameIdx = [];
  for (const n of v.notes) {
    for (let f = n.start + 4; f < n.end; f++) {
      const hz = v.f0[f];
      if (!hz || v.clarity[f] < 0.8 || v.rms[f] < v.on * 0.6) continue;
      // Stable frames only (skip scoops and slides).
      const a = v.f0[f - 2];
      const b = v.f0[f + 2];
      if (!a || !b || Math.abs(12 * Math.log2(a / hz)) > 0.35 || Math.abs(12 * Math.log2(b / hz)) > 0.35) continue;
      midis.push(69 + 12 * Math.log2(hz / 440));
      weights.push(Math.sqrt(v.rms[f]));
      frameIdx.push(f);
    }
  }
  if (midis.length < 20) return none;
  // Tuning offset: circular mean of the cents deviation.
  let sx = 0;
  let sy = 0;
  midis.forEach((m, i) => {
    const ang = 2 * Math.PI * (m - Math.round(m));
    sx += Math.cos(ang) * weights[i];
    sy += Math.sin(ang) * weights[i];
  });
  const tune = Math.atan2(sy, sx) / (2 * Math.PI); // semitones, −0.5..0.5
  const hist = new Array(12).fill(0);
  midis.forEach((m, i) => {
    const pc = ((Math.round(m - tune) % 12) + 12) % 12;
    hist[pc] += weights[i];
  });
  // Final long note → tonic hint.
  const last = v.notes[v.notes.length - 1];
  let lastPc = -1;
  {
    const ps = [];
    midis.forEach((m, i) => {
      if (frameIdx[i] >= last.start && frameIdx[i] <= last.end) ps.push(Math.round(m - tune));
    });
    if (ps.length >= 8) {
      ps.sort((p, q) => p - q);
      lastPc = ((ps[ps.length >> 1] % 12) + 12) % 12;
    }
  }
  const scores = [];
  for (let k = 0; k < 12; k++) {
    for (const [mode, prof] of [['major', MAJOR], ['minor', MINOR]]) {
      const rot = prof.map((_, i) => prof[(i - k + 12) % 12]);
      let s = corr(hist, rot);
      if (k === lastPc) s += 0.06;
      scores.push({ pc: k, mode, s });
    }
  }
  scores.sort((a, b) => b.s - a.s);
  const best = scores[0];
  const second = scores[1];
  const name = NOTE_NAMES[best.pc];
  return {
    found: true,
    pc: best.pc,
    mode: best.mode,
    name,
    label: best.mode === 'minor' ? name + ' minor' : name,
    confidence: Math.max(0, Math.min(1, (best.s - second.s) * 4 + best.s * 0.5)),
    tuningCents: Math.round(tune * 100) || 0,
    histogram: hist.map((h) => Math.round(h * 1000) / 1000),
  };
}

/** Band root semitone offset (as used by BASS_ROOTS) for a pitch class. */
export function rootSemisForPc(pc) {
  const names = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
  const r = BASS_ROOTS.find((b) => b.id === names[((pc % 12) + 12) % 12]);
  return r ? r.semitones : 0;
}

/**
 * Map a sung key onto the band: same tonic when the style's scale has the same colour,
 * otherwise the relative major/minor (shares every note with what you sang).
 * @param {{ pc: number, mode: string }} key
 * @param {string} styleScale e.g. 'minor' | 'dorian' | 'major' | 'mixolydian' | 'phrygian'
 */
export function bandRootForKey(key, styleScale = 'minor') {
  const styleMajor = MAJOR_FAMILY.includes(styleScale);
  let pc = key.pc;
  let relative = false;
  if (key.mode === 'minor' && styleMajor) {
    pc = (key.pc + 3) % 12;
    relative = true;
  } else if (key.mode === 'major' && !styleMajor) {
    pc = (key.pc + 9) % 12;
    relative = true;
  }
  return { pc, semis: rootSemisForPc(pc), relative, name: NOTE_NAMES[pc] };
}
