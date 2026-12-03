/**
 * Vocal-to-tempo sync (v0.5.2) — pure DSP, no Web Audio.
 *
 * 1. detectFirstOnset: 10ms-frame RMS envelope, noise floor + relative threshold, ~15ms pre-roll.
 * 2. estimateTempo: onset-strength autocorrelation (comb over 1–4 beat lags) + bar-fit bonus,
 *    searched over 72–144 BPM.
 * 3. wsolaStretch: pitch-preserving WSOLA time-stretch with exact output length.
 * 4. syncTake: builds the loop-ready, beat-1-aligned take for 'voice' (Match Voice) or
 *    'lock' (Lock to Beat). The raw take is never modified.
 */

export const SYNC_MODES = ['off', 'voice', 'lock'];
export const MIN_SYNC_BPM = 72;
export const MAX_SYNC_BPM = 144;
export const MIN_STRETCH = 0.7;
export const MAX_STRETCH = 1.4;
export const PREROLL_MS = 15;
export const NUDGE_LIMIT_MS = 100;
const BAR_CHOICES = [1, 2, 4, 8];
const FRAME_MS = 10;
const HOP_MS = 5;

/**
 * RMS envelope: 10ms frames on a 5ms hop.
 * @param {Float32Array} x
 * @param {number} sr
 */
export function rmsEnvelope(x, sr, frameMs = FRAME_MS, hopMs = HOP_MS) {
  const frame = Math.max(1, Math.round((sr * frameMs) / 1000));
  const hop = Math.max(1, Math.round((sr * hopMs) / 1000));
  const n = x.length < frame ? (x.length ? 1 : 0) : Math.floor((x.length - frame) / hop) + 1;
  const env = new Float32Array(n);
  for (let f = 0; f < n; f++) {
    const s = f * hop;
    const e = Math.min(x.length, s + frame);
    let acc = 0;
    for (let i = s; i < e; i++) acc += x[i] * x[i];
    env[f] = Math.sqrt(acc / Math.max(1, e - s));
  }
  return { env, hop, frame };
}

function percentile(arr, p) {
  if (!arr.length) return 0;
  const sorted = Float32Array.from(arr).sort();
  return sorted[Math.min(sorted.length - 1, Math.floor(p * (sorted.length - 1)))];
}

/** Noise floor / threshold analysis shared by onset + offset detection. */
function levels(env) {
  let peak = 0;
  for (let i = 0; i < env.length; i++) if (env[i] > peak) peak = env[i];
  const noise = percentile(env, 0.1);
  const threshold = Math.max(noise * 4, peak * 0.06, 1e-4);
  return { peak, noise, threshold };
}

/**
 * First real vocal attack (sample index, already moved back by the pre-roll).
 * @returns {{ onsetSample: number, attackSample: number, noise: number, threshold: number, found: boolean }}
 */
export function detectFirstOnset(x, sr, opts = {}) {
  const prerollMs = opts.prerollMs ?? PREROLL_MS;
  const { env, hop } = rmsEnvelope(x, sr);
  const { noise, threshold, peak } = levels(env);
  if (!env.length || peak < 1e-4) {
    return { onsetSample: 0, attackSample: 0, noise, threshold, found: false };
  }
  const sustain = 3;
  let first = -1;
  for (let f = 0; f + sustain <= env.length; f++) {
    let ok = true;
    for (let k = 0; k < sustain; k++) if (env[f + k] < threshold) ok = false;
    if (ok) {
      first = f;
      break;
    }
  }
  if (first < 0) first = env.findIndex((v) => v >= threshold);
  if (first < 0) return { onsetSample: 0, attackSample: 0, noise, threshold, found: false };
  // Walk back over the soft start of the attack (consonants, breathy entry).
  const soft = Math.max(noise * 2, threshold * 0.3);
  let f = first;
  for (let k = 0; k < 6 && f > 0 && env[f - 1] > soft; k++) f--;
  // Sample-accurate: first sample in that frame above the soft level.
  let attack = f * hop;
  const scanEnd = Math.min(x.length, attack + hop * 3);
  for (let i = attack; i < scanEnd; i++) {
    if (Math.abs(x[i]) > soft * 1.2) {
      attack = i;
      break;
    }
  }
  const onsetSample = Math.max(0, attack - Math.round((sr * prerollMs) / 1000));
  return { onsetSample, attackSample: attack, noise, threshold, found: true };
}

/** End of the sung phrase (sample index) with a short release tail. */
export function detectLastOffset(x, sr, opts = {}) {
  const releaseMs = opts.releaseMs ?? 80;
  const { env, hop, frame } = rmsEnvelope(x, sr);
  const { threshold, peak } = levels(env);
  if (!env.length || peak < 1e-4) return x.length;
  let last = -1;
  for (let f = env.length - 1; f >= 0; f--) {
    if (env[f] >= threshold * 0.7) {
      last = f;
      break;
    }
  }
  if (last < 0) return x.length;
  return Math.min(x.length, last * hop + frame + Math.round((sr * releaseMs) / 1000));
}

/** Onset times (seconds) via peak-picking the rectified envelope rise. */
export function detectOnsets(x, sr, opts = {}) {
  const { env, hop } = rmsEnvelope(x, sr);
  const { threshold } = levels(env);
  const minGap = Math.round((opts.minGapMs ?? 90) / HOP_MS);
  const out = [];
  let lastF = -minGap;
  for (let f = 1; f < env.length; f++) {
    if (env[f] >= threshold && env[f - 1] < threshold && f - lastF >= minGap) {
      out.push((f * hop) / sr);
      lastF = f;
    }
  }
  return out;
}

/** Half-wave rectified envelope rise: the onset-strength curve (5ms hop). */
function onsetStrength(x, sr, start = 0, end = x.length) {
  const { env, hop } = rmsEnvelope(x.subarray(start, end), sr);
  const o = new Float32Array(env.length);
  for (let i = 1; i < env.length; i++) {
    const d = Math.sqrt(env[i]) - Math.sqrt(env[i - 1]);
    o[i] = d > 0 ? d : 0;
  }
  // light 3-tap smoothing
  const s = new Float32Array(o.length);
  for (let i = 0; i < o.length; i++) {
    s[i] = (o[i - 1] || 0) * 0.25 + o[i] * 0.5 + (o[i + 1] || 0) * 0.25;
  }
  return { o: s, hopSec: hop / sr };
}

/**
 * Tempo of the sung phrase.
 * @returns {{ bpm: number, confidence: number, phraseSec: number, bars: number }}
 */
export function estimateTempo(x, sr, opts = {}) {
  const minBpm = opts.minBpm ?? MIN_SYNC_BPM;
  const maxBpm = opts.maxBpm ?? MAX_SYNC_BPM;
  const start = opts.start ?? detectFirstOnset(x, sr, { prerollMs: 0 }).attackSample;
  const end = opts.end ?? detectLastOffset(x, sr);
  const phraseSec = Math.max(0, (end - start) / sr);
  const { o, hopSec } = onsetStrength(x, sr, start, end);
  const n = o.length;
  let mean = 0;
  for (let i = 0; i < n; i++) mean += o[i];
  mean /= Math.max(1, n);
  const c = new Float32Array(n);
  for (let i = 0; i < n; i++) c[i] = o[i] - mean;
  const maxLag = Math.min(n - 1, Math.ceil((4 * 60) / minBpm / hopSec) + 2);
  const acf = new Float32Array(maxLag + 2);
  for (let lag = 0; lag <= maxLag + 1 && lag < n; lag++) {
    let acc = 0;
    for (let i = 0; i + lag < n; i++) acc += c[i] * c[i + lag];
    acf[lag] = acc / (n - lag || 1); // unbiased so longer lags are not penalized
  }
  const zero = acf[0] || 1e-12;
  const at = (lag) => {
    if (lag >= acf.length - 1) return 0;
    const i = Math.floor(lag);
    const fr = lag - i;
    return acf[i] * (1 - fr) + acf[i + 1] * fr;
  };
  let best = { bpm: 0, score: -Infinity, acfScore: 0 };
  const weights = [1, 0.8, 0.6, 0.5];
  for (let bpm = minBpm; bpm <= maxBpm + 1e-9; bpm += 0.25) {
    const lag = 60 / bpm / hopSec;
    let s = 0;
    let wsum = 0;
    for (let k = 1; k <= 4; k++) {
      if (k * lag >= acf.length - 1) break;
      s += weights[k - 1] * at(k * lag);
      wsum += weights[k - 1];
    }
    if (!wsum) continue;
    s /= wsum * zero;
    // Bar-fit bonus: phrase lands near a whole 1/2/4/8 bars at this tempo.
    const barsSung = phraseSec / ((4 * 60) / bpm);
    let fit = 0;
    for (const b of BAR_CHOICES) fit = Math.max(fit, 1 - Math.min(1, Math.abs(barsSung - b) / (0.25 * b)));
    const score = s + 0.08 * fit;
    if (score > best.score) best = { bpm, score, acfScore: s };
  }
  if (!best.bpm || !Number.isFinite(best.score)) {
    // No rhythm found: fit the phrase to the nearest bars at a mid tempo.
    const bpm = fitBpmToBars(phraseSec, 96, minBpm, maxBpm);
    return { bpm, confidence: 0, phraseSec, bars: nearestBars(phraseSec, bpm) };
  }
  const confidence = Math.max(0, Math.min(1, best.acfScore));
  return {
    bpm: Math.round(best.bpm * 4) / 4,
    confidence,
    phraseSec,
    bars: nearestBars(phraseSec, best.bpm),
  };
}

function barSeconds(bpm) {
  return (4 * 60) / bpm;
}

/** Bar count (1/2/4/8) whose length is closest to the phrase at this BPM. */
export function nearestBars(phraseSec, bpm) {
  const bars = phraseSec / barSeconds(bpm);
  let best = 1;
  for (const b of BAR_CHOICES) {
    if (Math.abs(Math.log(b / Math.max(bars, 1e-3))) < Math.abs(Math.log(best / Math.max(bars, 1e-3)))) best = b;
  }
  return best;
}

function fitBpmToBars(phraseSec, guess, minBpm, maxBpm) {
  if (phraseSec <= 0) return guess;
  let best = guess;
  let err = Infinity;
  for (const b of BAR_CHOICES) {
    const bpm = (b * 4 * 60) / phraseSec;
    if (bpm < minBpm || bpm > maxBpm) continue;
    const e = Math.abs(bpm - guess);
    if (e < err) {
      err = e;
      best = bpm;
    }
  }
  return best;
}

/**
 * Pick the loop bar count for a stretched phrase, preferring a ratio near 1 (0.85–1.18)
 * and never outside 0.70–1.40. ratio = loop length / phrase length.
 */
export function chooseBars(phraseSec, bpm, opts = {}) {
  const bar = barSeconds(bpm);
  let best = null;
  for (const b of BAR_CHOICES) {
    const ratio = (b * bar) / Math.max(phraseSec, 1e-3);
    const inRange = ratio >= MIN_STRETCH && ratio <= MAX_STRETCH;
    const preferred = ratio >= 0.85 && ratio <= 1.18;
    const cost = Math.abs(Math.log(ratio)) - (preferred ? 1 : 0) - (inRange ? 1 : 0);
    if (!best || cost < best.cost) best = { bars: b, ratio, cost, inRange };
  }
  return { bars: best.bars, ratio: clampRatio(best.ratio) };
}

export function clampRatio(r) {
  return Math.max(MIN_STRETCH, Math.min(MAX_STRETCH, r));
}

/**
 * WSOLA time-stretch (pitch preserved). Output has exactly `targetLength` samples.
 * @param {Float32Array} x
 * @param {number} sr
 * @param {number} targetLength
 */
export function wsolaStretch(x, sr, targetLength, opts = {}) {
  const outLen = Math.max(0, Math.round(targetLength));
  const out = new Float32Array(outLen);
  if (!x.length || !outLen) return out;
  const alpha = outLen / x.length;
  if (Math.abs(alpha - 1) < 1e-4) {
    out.set(x.subarray(0, outLen));
    return out;
  }
  const N = Math.max(64, 2 * Math.round((sr * (opts.frameMs ?? 40)) / 2000));
  const Hs = N / 2;
  const Ha = Hs / alpha;
  const delta = Math.round((sr * (opts.toleranceMs ?? 10)) / 1000);
  const win = new Float32Array(N);
  for (let i = 0; i < N; i++) win[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N);
  const norm = new Float32Array(outLen + N);
  const acc = new Float32Array(outLen + N);
  const get = (i) => (i >= 0 && i < x.length ? x[i] : 0);
  const stride = Math.max(1, Math.round(sr / 12000));

  let prevPos = 0; // where the previous frame was taken from in the input
  const frames = Math.ceil(outLen / Hs) + 1;
  for (let k = 0; k < frames; k++) {
    const outPos = k * Hs;
    let pos;
    if (k === 0) {
      pos = 0;
    } else {
      const nominal = Math.round(k * Ha);
      const natural = prevPos + Hs; // natural continuation of the last copied frame
      let bestOff = 0;
      let bestC = -Infinity;
      for (let d = -delta; d <= delta; d++) {
        const cand = nominal + d;
        let c = 0;
        for (let i = 0; i < N; i += stride) c += get(natural + i) * get(cand + i) * win[i];
        if (c > bestC) {
          bestC = c;
          bestOff = d;
        }
      }
      pos = nominal + bestOff;
    }
    for (let i = 0; i < N; i++) {
      const o = outPos + i;
      if (o >= acc.length) break;
      acc[o] += get(pos + i) * win[i];
      norm[o] += win[i];
    }
    prevPos = pos;
  }
  for (let i = 0; i < outLen; i++) {
    const v = norm[i] > 1e-9 ? acc[i] / norm[i] : i < Hs ? get(i) : 0;
    out[i] = Number.isFinite(v) ? v : 0;
  }
  return out;
}

/**
 * Build the synced take. Raw samples are never modified.
 * @param {Float32Array} raw
 * @param {number} sr
 * @param {{ mode: 'off'|'voice'|'lock', bpm: number, bars?: number, nudgeMs?: number, fixedBars?: number }} opts
 * @returns {{ samples: Float32Array, bpm: number, bars: number, info: object }}
 */
export function syncTake(raw, sr, opts) {
  const mode = SYNC_MODES.includes(opts.mode) ? opts.mode : 'off';
  const bpmIn = opts.bpm || 90;
  const barsIn = opts.bars || 4;
  const nudgeMs = Math.max(-NUDGE_LIMIT_MS, Math.min(NUDGE_LIMIT_MS, Number(opts.nudgeMs) || 0));
  if (!raw || !raw.length || mode === 'off') {
    return {
      samples: raw,
      bpm: bpmIn,
      bars: barsIn,
      info: { mode: 'off', trimMs: 0, detectedBpm: 0, ratio: 1, nudgeMs: 0, confidence: 0 },
    };
  }
  const onset = detectFirstOnset(raw, sr);
  if (!onset.found) {
    return {
      samples: raw,
      bpm: bpmIn,
      bars: barsIn,
      info: { mode, trimMs: 0, detectedBpm: 0, ratio: 1, nudgeMs, confidence: 0, silent: true },
    };
  }
  const end = Math.max(onset.attackSample + 1, detectLastOffset(raw, sr));
  const tempo = estimateTempo(raw, sr, { start: onset.attackSample, end });
  const phraseSec = (end - onset.onsetSample) / sr;
  const aligned = raw.subarray(onset.onsetSample, end);

  let bpm = bpmIn;
  let bars;
  let ratio;
  if (mode === 'voice') {
    bpm = Math.round(tempo.confidence > 0.05 ? tempo.bpm : fitBpmToBars(phraseSec, 96, MIN_SYNC_BPM, MAX_SYNC_BPM));
    bpm = Math.max(MIN_SYNC_BPM, Math.min(MAX_SYNC_BPM, bpm));
    if (opts.fixedBars) bars = opts.fixedBars;
    else {
      // Smallest bar count that holds the phrase (allow ≤10% squeeze).
      bars = BAR_CHOICES.find((b) => b * barSeconds(bpm) >= phraseSec * 0.9) || 8;
    }
    const loopSec = bars * barSeconds(bpm);
    ratio = phraseSec > loopSec ? Math.max(0.85, loopSec / phraseSec) : 1;
  } else {
    // Lock to Beat: scale the singer's beat onto the groove beat.
    let r = tempo.confidence > 0.05 && tempo.bpm ? tempo.bpm / bpmIn : 1;
    // Octave-fold so we never time-stretch by ~2× (half/double-time feel).
    while (r > Math.SQRT2) r /= 2;
    while (r < Math.SQRT1_2) r *= 2;
    if (tempo.confidence <= 0.05) {
      r = chooseBars(phraseSec, bpmIn).ratio;
    }
    ratio = clampRatio(r);
    const stretched = phraseSec * ratio;
    if (opts.fixedBars) bars = opts.fixedBars;
    else bars = BAR_CHOICES.find((b) => b * barSeconds(bpmIn) >= stretched * 0.97) || 8;
    const loopSec = bars * barSeconds(bpmIn);
    if (stretched > loopSec) ratio = clampRatio(Math.max(MIN_STRETCH, loopSec / phraseSec));
  }

  const loopLen = Math.round(bars * barSeconds(bpm) * sr);
  const stretchedLen = Math.round(aligned.length * ratio);
  const body = Math.abs(ratio - 1) > 0.005 ? wsolaStretch(aligned, sr, stretchedLen) : Float32Array.from(aligned);

  // Fade in across the pre-roll so the cut never clicks.
  const fadeIn = Math.min(body.length, Math.round((sr * PREROLL_MS) / 1000));
  for (let i = 0; i < fadeIn; i++) body[i] *= i / fadeIn;

  // Place the attack itself on beat 1: the ~15ms pre-roll (and any negative nudge) wraps
  // to the very end of the loop, where it plays as a pickup into the next downbeat.
  const out = new Float32Array(loopLen);
  const preSamples = Math.round((onset.attackSample - onset.onsetSample) * ratio);
  const shift = Math.round((nudgeMs / 1000) * sr) - preSamples;
  let truncated = false;
  let lastIdx = loopLen;
  for (let j = 0; j < body.length; j++) {
    const idx = j + shift;
    if (idx < 0) continue;
    if (idx >= loopLen) {
      truncated = true;
      break;
    }
    out[idx] = body[j];
    lastIdx = idx;
  }
  if (truncated) {
    const f = Math.min(lastIdx + 1, Math.round(sr * 0.02));
    for (let i = 0; i < f; i++) out[lastIdx - i] *= i / f;
  }
  for (let j = 0; j < body.length && j + shift < 0; j++) {
    const idx = j + shift + loopLen;
    if (idx >= 0 && idx < loopLen) out[idx] += body[j];
  }

  return {
    samples: out,
    bpm,
    bars,
    info: {
      mode,
      attackSample: onset.attackSample,
      trimMs: Math.round((onset.attackSample / sr) * 1000),
      detectedBpm: Math.round(tempo.bpm),
      confidence: Math.round(tempo.confidence * 100) / 100,
      ratio: Math.round(ratio * 1000) / 1000,
      nudgeMs,
      bars,
      bpm,
      phraseSec: Math.round(phraseSec * 100) / 100,
    },
  };
}

/** Short readout, e.g. "Trimmed 180ms lead-in · Detected 94 BPM · stretch 1.04×". */
export function syncReadout(info) {
  if (!info || info.mode === 'off') return 'Raw take — sync is off';
  if (info.silent) return 'No clear vocal found — kept raw take';
  const parts = ['Trimmed ' + info.trimMs + 'ms lead-in', 'Detected ' + info.detectedBpm + ' BPM'];
  if (info.mode === 'lock' && Math.abs(info.ratio - 1) > 0.005) parts.push('stretch ' + info.ratio.toFixed(2) + '×');
  if (info.nudgeMs) parts.push('nudge ' + (info.nudgeMs > 0 ? '+' : '') + info.nudgeMs + 'ms');
  return parts.join(' · ');
}
