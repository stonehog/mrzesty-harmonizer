/**
 * Realistic synthetic sung phrases for Beat Sync / Voice Key Sync tests:
 * harmonic voice with vibrato + formant-ish rolloff, breath noise before phrases,
 * ±jitter on syllable timing, uneven loudness, a pickup, and a stop-button tail.
 */
export function lcg(seed) {
  let s = seed >>> 0 || 1;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

export function midiHz(m) {
  return 440 * 2 ** ((m - 69) / 12);
}

/**
 * @param {object} o
 * @param {number} o.bpm
 * @param {Array<[number, number, number?]>} o.notes [beatPosition, midi, durBeats?] beat 0 = downbeat
 * @param {number} [o.leadSec] room-tone before the downbeat
 * @param {number} [o.jitterMs]
 * @param {number} [o.tailSec] stop-button lag after the last note (room tone + click)
 */
export function sungPhrase(o) {
  const sr = o.sr ?? 44100;
  const rnd = lcg(o.seed ?? 3);
  const beat = 60 / o.bpm;
  const lead = o.leadSec ?? 0.6;
  const jit = (o.jitterMs ?? 20) / 1000;
  const lastEnd = Math.max(...o.notes.map(([p, , d]) => p + (d ?? 0.8))) * beat;
  const len = Math.round((lead + lastEnd + (o.tailSec ?? 0.7)) * sr);
  const x = new Float32Array(len);
  const room = o.roomNoise ?? 0.003;
  for (let i = 0; i < len; i++) x[i] = room * (rnd() * 2 - 1);
  const truth = [];
  o.notes.forEach(([pos, midi, durBeats = 0.8], idx) => {
    const t = lead + pos * beat + (rnd() * 2 - 1) * jit;
    const s = Math.round(t * sr);
    truth.push(t);
    const dur = durBeats * beat * 0.92;
    const amp = (o.amp ?? 0.35) * (0.7 + 0.5 * rnd()) * (pos % 1 === 0 ? 1 : 0.8);
    const f = midiHz(midi + (o.transpose ?? 0));
    const n = Math.round(dur * sr);
    // Breath before phrase starts (first note or after a long gap).
    const prevEnd = idx ? (o.notes[idx - 1][0] + (o.notes[idx - 1][2] ?? 0.8)) * beat : -9;
    if (pos * beat - prevEnd > 0.4 || idx === 0) {
      const bs = Math.max(0, s - Math.round(0.28 * sr));
      for (let i = bs; i < s - Math.round(0.04 * sr); i++) {
        const e = Math.sin((Math.PI * (i - bs)) / (s - bs));
        x[i] += 0.03 * e * (rnd() * 2 - 1);
      }
    }
    let ph = 0;
    for (let i = 0; i < n && s + i < len; i++) {
      const tt = i / sr;
      const vib = 1 + 0.006 * Math.sin(2 * Math.PI * 5.5 * tt) * Math.min(1, tt / 0.25);
      // Scoop into the note (slightly flat attack, like real singers).
      const scoop = 1 - 0.02 * Math.exp(-tt / 0.04);
      ph += (2 * Math.PI * f * vib * scoop) / sr;
      const env = Math.min(1, tt / 0.03) * Math.min(1, (n - i) / (0.06 * sr));
      const v = Math.sin(ph) + 0.5 * Math.sin(2 * ph) + 0.3 * Math.sin(3 * ph) + 0.15 * Math.sin(4 * ph);
      x[s + i] += amp * env * v * 0.6 + 0.004 * env * (rnd() * 2 - 1);
    }
  });
  // Stop-button click near the end.
  const click = len - Math.round(0.05 * sr);
  for (let i = 0; i < 40; i++) x[click + i] += 0.25 * (i % 2 ? 1 : -1) * (1 - i / 40);
  return { x, sr, truth, lead, beat, downbeat: lead };
}
