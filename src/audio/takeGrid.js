/**
 * v0.5.8 grid-locked takes — pure DSP, no Web Audio.
 *
 * A take's sample 0 is the bar-1 downbeat the chaser shows (as the singer hears it). Nothing
 * looks at where the voice starts: silence before the first word stays silence. Only fixed
 * latency compensation (output + input) moves the take, and a short pre-roll before the
 * downbeat is kept (it wraps to the loop end like a pickup) so a word sung a hair early is
 * never cut. The optional Auto-align vocal nudge is applied later, as a lossless rotation.
 */
import { analyzeVoice } from './voice-analysis.js';

/** Audio kept before the downbeat (pickup); capped to under half a beat at fast tempos. */
export const LEAD_SEC = 0.25;
/** Audio kept after the loop end (a word ringing past bar 4); it wraps onto the loop start. */
export const TAIL_SEC = 0.25;
/** Typical input device delay when the browser cannot tell us (seconds). */
export const DEFAULT_INPUT_LATENCY_SEC = 0.015;
export const MAX_LATENCY_SEC = 0.3;
/** Auto-align never moves a take more than this (and never more than half a step). */
export const AUTO_ALIGN_WINDOW_SEC = 0.075;
/** Nudges smaller than this are not worth applying. */
export const AUTO_ALIGN_MIN_SEC = 0.003;

const clampLat = (v, max = MAX_LATENCY_SEC) => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? Math.min(max, n) : 0;
};

/**
 * Samples between the first captured sample and the take's sample 0 (the heard downbeat plus
 * the input delay). Negative when the capture started after that moment (slow mic start).
 */
export function takeHeadSamples({ sampleRate, captureStartSec, downbeatSec, outputLatencySec = 0, inputLatencySec = 0, maxLatencySec = MAX_LATENCY_SEC }) {
  const sr = Number(sampleRate) || 0;
  if (sr <= 0) return 0;
  const head =
    (Number(downbeatSec) || 0) +
    clampLat(outputLatencySec, maxLatencySec) +
    clampLat(inputLatencySec, maxLatencySec) -
    (Number(captureStartSec) || 0);
  return Math.round(head * sr);
}

/** Split `head` into the pre-roll to keep, the samples to skip and the zeros to pad. */
export function splitHead(head, leadMaxSamples) {
  if (head < 0) return { lead: 0, skip: 0, pad: -head };
  const lead = Math.max(0, Math.min(head, Math.round(leadMaxSamples) || 0));
  return { lead, skip: head - lead, pad: 0 };
}

/** Pre-roll length (samples) for a tempo: LEAD_SEC, but under half a beat. */
export function leadMaxSamples(sampleRate, bpm) {
  const beat = 60 / (Number(bpm) || 90);
  return Math.round(Math.min(LEAD_SEC, 0.45 * beat) * sampleRate);
}

/**
 * Fold a capture ([lead][loop][tail]) into a seamless loop: the pre-roll wraps to the end of
 * the loop and the tail onto its start, so nothing sung is lost and nothing is moved.
 * @param {Float32Array} raw
 * @param {number} lead   samples of pre-roll at the head of `raw`
 * @param {number} loopLen
 * @param {number} sr
 */
export function foldTake(raw, lead, loopLen, sr) {
  const out = new Float32Array(Math.max(0, loopLen));
  if (!raw || !raw.length || loopLen <= 0) return out;
  lead = Math.max(0, Math.min(lead | 0, raw.length));
  const bodyEnd = Math.min(raw.length, lead + loopLen);
  for (let i = lead; i < bodyEnd; i++) out[i - lead] = raw[i];
  if (lead > 0) {
    const fade = Math.min(lead, Math.round(sr * 0.005));
    const at = loopLen - lead;
    for (let j = 0; j < lead; j++) {
      const idx = at + j;
      if (idx < 0 || idx >= loopLen) continue;
      out[idx] += raw[j] * (j < fade ? j / fade : 1);
    }
  }
  const tailEnd = Math.min(raw.length, lead + loopLen + Math.round(TAIL_SEC * sr));
  const tailLen = tailEnd - (lead + loopLen);
  if (tailLen > 0) {
    const fade = Math.min(tailLen, Math.round(sr * 0.03));
    for (let j = 0; j < tailLen; j++) {
      const g = j >= tailLen - fade ? (tailLen - 1 - j) / fade : 1;
      out[j % loopLen] += raw[lead + loopLen + j] * g;
    }
  }
  return out;
}

/** Lossless circular shift: positive = later. */
export function rotateLoop(x, shift) {
  const n = x.length;
  if (!n) return x;
  const s = ((Math.round(shift) % n) + n) % n;
  if (s === 0) return x;
  const out = new Float32Array(n);
  out.set(x.subarray(n - s), 0);
  out.set(x.subarray(0, n - s), s);
  return out;
}

/**
 * v0.5.9 Vocal timing: move a loop earlier (negative) or later (positive) by `n` samples.
 * In a loop the shift is a circular rotation (nothing lost, exactly reversible); outside a loop
 * the take slides with silence filling in. Same length out as in, so it can always be undone
 * from the unshifted original.
 */
export function shiftTake(x, n, circular = true) {
  const len = x.length;
  const s = Math.round(n) | 0;
  if (!len || s === 0) return x;
  if (circular) return rotateLoop(x, s);
  const out = new Float32Array(len);
  if (s > 0) out.set(x.subarray(0, Math.max(0, len - s)), Math.min(s, len));
  else out.set(x.subarray(Math.min(-s, len)), 0);
  return out;
}

/** Vocal timing range (ms) and step. */
export const TIMING_LIMIT_MS = 300;
export const TIMING_STEP_MS = 5;
export function clampTimingMs(ms) {
  const v = Math.round((Number(ms) || 0) / TIMING_STEP_MS) * TIMING_STEP_MS;
  return Math.max(-TIMING_LIMIT_MS, Math.min(TIMING_LIMIT_MS, v));
}

/**
 * First strong sung onset, in seconds from the take's downbeat (negative = sung before beat 1).
 * Returns null when no clear vocal is found.
 */
export function firstStrongOnsetSec(raw, sr, leadSamples = 0) {
  if (!raw || !raw.length) return null;
  const v = analyzeVoice(raw, sr);
  if (!v.found || !v.onsets.length) return null;
  const strong = v.onsets.find((o) => o.w >= 0.25) || v.onsets[0];
  return strong.time - leadSamples / sr;
}

/**
 * Nudge that puts an onset on the nearest 16th-note step, or null when it is already there
 * (< 3 ms) or farther than the window (the singer clearly meant it).
 * @returns {{ nudgeSec: number, step: number, onsetSec: number } | null}
 */
export function autoAlignNudge(onsetSec, stepSec, windowSec = AUTO_ALIGN_WINDOW_SEC) {
  if (!Number.isFinite(onsetSec) || !(stepSec > 0)) return null;
  const k = Math.round(onsetSec / stepSec);
  const nudgeSec = k * stepSec - onsetSec;
  const mag = Math.abs(nudgeSec);
  // inside the window, and strictly less than half a step (half a step away is a different note)
  if (mag > windowSec + 1e-9 || mag >= stepSec / 2 - 1e-9 || mag < AUTO_ALIGN_MIN_SEC) return null;
  return { nudgeSec, step: ((k % 16) + 16) % 16, onsetSec };
}
