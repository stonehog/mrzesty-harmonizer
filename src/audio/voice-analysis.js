/**
 * Real-voice analysis (v0.5.4) shared by Beat Sync and Voice Key Sync. Pure DSP, no Web Audio.
 *
 * - Works on a ~11 kHz decimated, 90 Hz high-passed "vocal band" copy (kills rumble / mic-pop thump).
 * - 5 ms frames: band RMS + NSDF (McLeod) periodicity → clarity and f0 for every audible frame.
 * - Notes start only on loud *and* pitched frames (hysteresis gate over a measured noise floor),
 *   so breaths, hiss, mic pops and the stop-button click never count as a sung onset.
 * - Re-attacks inside legato lines are found from energy flux (≥5 dB rise) or a stable pitch jump.
 */

const TARGET_SR = 11025;
const HOP_SEC = 0.005;
const RMS_WIN_SEC = 0.02;
const PITCH_WIN_SEC = 0.032;
const MIN_HZ = 65;
const MAX_HZ = 1000;

function percentile(arr, p) {
  if (!arr.length) return 0;
  const s = Float32Array.from(arr).sort();
  return s[Math.min(s.length - 1, Math.floor(p * (s.length - 1)))];
}

/** Decimate (boxcar) + one-pole high-pass → vocal-band signal at ~11 kHz. */
export function vocalBand(x, sr) {
  const D = Math.max(1, Math.round(sr / TARGET_SR));
  const n = Math.floor(x.length / D);
  const y = new Float32Array(n);
  const srd = sr / D;
  const rc = 1 / (2 * Math.PI * 90);
  const a = rc / (rc + 1 / srd);
  let prevIn = 0;
  let prevOut = 0;
  for (let i = 0; i < n; i++) {
    let acc = 0;
    for (let k = 0; k < D; k++) acc += x[i * D + k];
    const v = acc / D;
    prevOut = a * (prevOut + v - prevIn);
    prevIn = v;
    y[i] = prevOut;
  }
  return { y, srd, D };
}

/** NSDF pitch at one frame: { f0, clarity }. */
function nsdfPitch(y, start, W, minLag, maxLag) {
  let best = 0;
  const vals = new Float32Array(maxLag + 2);
  for (let tau = minLag - 1; tau <= maxLag + 1; tau++) {
    let acf = 0;
    let m = 0;
    for (let i = start; i < start + W; i++) {
      const a = y[i];
      const b = y[i + tau] || 0;
      acf += a * b;
      m += a * a + b * b;
    }
    vals[tau] = m > 0 ? (2 * acf) / m : 0;
    if (tau >= minLag && tau <= maxLag && vals[tau] > best) best = vals[tau];
  }
  if (best <= 0) return { f0: 0, clarity: 0 };
  // First local maximum that reaches 90% of the best (avoids octave-down errors).
  for (let tau = minLag; tau <= maxLag; tau++) {
    const v = vals[tau];
    if (v >= 0.9 * best && v >= vals[tau - 1] && v >= vals[tau + 1]) {
      const a = vals[tau - 1];
      const c = vals[tau + 1];
      const den = a - 2 * v + c;
      const shift = den !== 0 ? (0.5 * (a - c)) / den : 0;
      return { lag: tau + shift, clarity: v };
    }
  }
  return { f0: 0, clarity: best };
}

/**
 * @param {Float32Array} x
 * @param {number} sr
 * @returns {{ hopSec: number, rms: Float32Array, clarity: Float32Array, f0: Float32Array,
 *   noise: number, peak: number, on: number, off: number,
 *   notes: Array<{ start: number, end: number }>,
 *   onsets: Array<{ time: number, sample: number, w: number, f0: number }>,
 *   voicedStart: number, voicedEnd: number, found: boolean }}
 */
export function analyzeVoice(x, sr) {
  const { y, srd, D } = vocalBand(x, sr);
  const hop = Math.max(1, Math.round(srd * HOP_SEC));
  const hopSec = (hop * D) / sr;
  const rW = Math.round(srd * RMS_WIN_SEC);
  const pW = Math.round(srd * PITCH_WIN_SEC);
  const minLag = Math.max(2, Math.floor(srd / MAX_HZ));
  const maxLag = Math.ceil(srd / MIN_HZ);
  const nF = Math.max(0, Math.floor((y.length - Math.max(rW, pW + maxLag + 2)) / hop));
  const rms = new Float32Array(nF);
  const clarity = new Float32Array(nF);
  const f0 = new Float32Array(nF);
  let peak = 0;
  for (let f = 0; f < nF; f++) {
    const s = f * hop;
    let acc = 0;
    for (let i = s; i < s + rW; i++) acc += y[i] * y[i];
    rms[f] = Math.sqrt(acc / rW);
    if (rms[f] > peak) peak = rms[f];
  }
  const noise = percentile(rms, 0.15);
  const on = Math.max(noise * 4, peak * 0.08, 2e-4);
  const off = Math.max(noise * 2, on * 0.45);
  for (let f = 0; f < nF; f++) {
    if (rms[f] < off) continue;
    const p = nsdfPitch(y, f * hop, pW, minLag, maxLag);
    clarity[f] = p.clarity;
    f0[f] = p.lag ? srd / p.lag : 0;
  }
  const empty = { hopSec, rms, clarity, f0, noise, peak, on, off, notes: [], onsets: [], voicedStart: 0, voicedEnd: x.length, found: false };
  if (!nF || peak < 2e-4) return empty;

  const voiced = (f) => rms[f] >= off && clarity[f] >= 0.5;
  const loudVoiced = (f) => rms[f] >= on && clarity[f] >= 0.6;
  const notes = [];
  const onsetFrames = [];
  let f = 0;
  while (f < nF) {
    if (!loudVoiced(f) || (voiced(f + 1) ? 1 : 0) + (voiced(f + 2) ? 1 : 0) < 1) {
      f++;
      continue;
    }
    // Walk back over the soft start of this attack (still above the off gate).
    let start = f;
    for (let k = 0; k < 8 && start > 0 && rms[start - 1] >= off && clarity[start - 1] >= 0.35; k++) start--;
    let end = f;
    let quiet = 0;
    let unvoiced = 0;
    let lastOnset = start;
    onsetFrames.push(start);
    for (let g = f + 1; g < nF; g++) {
      quiet = rms[g] < off ? quiet + 1 : 0;
      unvoiced = clarity[g] < 0.4 ? unvoiced + 1 : 0;
      if (quiet >= 4 || unvoiced >= 8) {
        end = g - Math.max(quiet, unvoiced) + 1;
        break;
      }
      end = g;
      if (g - lastOnset < 18) continue; // ≥ 90 ms between syllables
      let lo = Infinity;
      for (let k = g - 6; k < g; k++) if (k >= 0 && rms[k] < lo) lo = rms[k];
      const rise = rms[g] >= on && lo > 0 && 20 * Math.log10(rms[g] / lo) >= 5;
      let jump = false;
      if (!rise && f0[g] && f0[g - 8] && clarity[g] > 0.8 && clarity[g - 8] > 0.8) {
        const st = Math.abs(12 * Math.log2(f0[g] / f0[g - 8]));
        const steady = f0[g + 4] && Math.abs(12 * Math.log2(f0[g + 4] / f0[g])) < 0.5;
        jump = st >= 1.5 && steady;
      }
      if (rise || jump) {
        // Re-attack: start at the energy minimum just before the rise.
        let at = g;
        for (let k = g - 6; k < g; k++) if (k >= 0 && rms[k] <= rms[at]) at = k;
        if (jump && !rise) at = g - 4;
        onsetFrames.push(at);
        lastOnset = at;
      }
    }
    if ((end - start) * hopSec >= 0.05) notes.push({ start, end });
    else onsetFrames.pop();
    f = end + 1;
  }
  if (!notes.length) return empty;

  // Onsets: sample-accurate time + strength (peak level in the next 80 ms, in dB over the gate).
  const onsets = onsetFrames.map((fr) => {
    let pk = 0;
    for (let k = fr; k < Math.min(nF, fr + 16); k++) if (rms[k] > pk) pk = rms[k];
    const w = Math.max(0.2, Math.min(1.5, 0.2 + (20 * Math.log10(pk / on)) / 18));
    const approx = fr * hop * D;
    return { sample: refineAttack(x, sr, approx), w, f0: f0[Math.min(nF - 1, fr + 6)] || 0 };
  });
  onsets.forEach((o) => {
    o.time = o.sample / sr;
  });
  const last = notes[notes.length - 1];
  return {
    hopSec,
    rms,
    clarity,
    f0,
    noise,
    peak,
    on,
    off,
    notes,
    onsets,
    voicedStart: onsets[0].sample,
    voicedEnd: Math.min(x.length, Math.round((last.end * hop + rW) * D)),
    found: true,
  };
}

/**
 * Sample-accurate attack: find the energy valley around the frame estimate, then the first
 * point where the 2 ms envelope climbs 30% of the way from that valley to the new peak.
 * Works for a first word (valley = room tone) and for legato re-attacks (valley = dip).
 */
function refineAttack(x, sr, approx) {
  const w = Math.max(1, Math.round(sr * 0.002));
  const a = Math.max(0, approx - Math.round(sr * 0.04));
  const b = Math.min(x.length, approx + Math.round(sr * 0.07));
  if (b - a <= w * 4) return approx;
  const env = new Float32Array(b - a);
  let acc = 0;
  for (let i = a; i < b; i++) {
    acc += Math.abs(x[i]);
    if (i - a >= w) acc -= Math.abs(x[i - w]);
    env[i - a] = acc / Math.min(w, i - a + 1);
  }
  const vEnd = Math.min(env.length - 1, approx - a + Math.round(sr * 0.05));
  let m = w;
  for (let i = w; i <= vEnd; i++) if (env[i] < env[m]) m = i;
  let pk = env[m];
  for (let i = m; i < env.length; i++) if (env[i] > pk) pk = env[i];
  if (pk <= env[m]) return approx;
  const th = env[m] + 0.3 * (pk - env[m]);
  for (let i = m; i < env.length; i++) if (env[i] >= th) return a + Math.max(0, i - (w >> 1));
  return approx;
}
