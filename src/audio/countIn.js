/**
 * 1-bar record count-in timing (audio-clock based, no setTimeout).
 *
 * One bar of clicks is scheduled before `recordStart`. In 4/4 that is
 * 4-3-2-1; 3/4 counts 3-2-1, 2/4 counts 2-1, and 6/8 counts 6-5-4-3-2-1
 * (eighth notes, with a medium accent on the second big beat). The last
 * click is always "1". Capture can begin earlier; `takeAlignOffsetSamples`
 * drops that pre-roll plus the output latency the singer hears, so the
 * first kept sample is the vocal that belongs on beat 1.
 */

import { resolveMeter, DEFAULT_TIME_SIGNATURE } from './meter.js';

export const BEATS_PER_BAR = 4;
/** How soon a count-in may begin when the transport is stopped. */
export const COUNT_IN_LEAD_SEC = 0.08;
/** Start capturing this far before the record downbeat when possible. */
export const CAPTURE_PREROLL_SEC = 0.15;
/** Same cap as the engine: never compensate more than this much output latency. */
export const MAX_LATENCY_COMP = 0.3;

export function beatSeconds(bpm) {
  return 60 / Math.max(1, Number(bpm) || 120);
}

/**
 * Length of one bar. With no meter this stays a 4/4 bar (4 quarter notes),
 * which is what older callers and the sync-check count-in depend on.
 * @param {string} [meter]
 */
export function barSeconds(bpm, meter) {
  if (!meter || meter === DEFAULT_TIME_SIGNATURE) return beatSeconds(bpm) * BEATS_PER_BAR;
  const m = resolveMeter(meter);
  return beatSeconds(bpm) * (m.stepsPerBar / 4);
}

/**
 * Plan a 1-bar count-in and the audio-clock time of the record downbeat.
 *
 * If the loop is already playing, the count-in occupies the bar before the
 * next loop start. If that window has already begun, wait for the following
 * cycle so the singer still gets a full bar of clicks.
 *
 * @param {{
 *   now: number,
 *   bpm: number,
 *   bars?: number,
 *   meter?: string,
 *   playing?: boolean,
 *   playStart?: number,
 *   autoLoop?: boolean,
 * }} opts
 * @returns {{ countStart: number, recordStart: number, beats: { time: number, number: number, accent: boolean, medium: boolean }[], meter: string }}
 */
export function countInPlan(opts) {
  const meter = resolveMeter(opts.meter);
  const now = Number(opts.now) || 0;
  const bpm = Number(opts.bpm) || 120;
  const bars = Math.max(1, Number(opts.bars) || 4);
  const step = beatSeconds(bpm) / 4;
  const barSec = step * meter.stepsPerBar;
  const clickSec = step * meter.stepsPerClick;
  const loopSec = barSec * bars;

  let recordStart;
  if (opts.playing && opts.autoLoop !== false && Number.isFinite(opts.playStart)) {
    const playStart = opts.playStart;
    const elapsed = Math.max(0, now - playStart);
    const loopsDone = Math.ceil((elapsed + 1e-9) / loopSec);
    recordStart = playStart + loopsDone * loopSec;
    // Need a full bar of clicks still in the future (tiny grace so a press
    // right on the last-bar downbeat still uses this cycle).
    if (recordStart - barSec < now - 0.05) {
      recordStart += loopSec;
    }
  } else {
    recordStart = now + COUNT_IN_LEAD_SEC + barSec;
  }

  const countStart = recordStart - barSec;
  const beats = meter.clicks.map((number, i) => ({
    time: countStart + i * clickSec,
    number,
    accent: number === 1,
    medium: meter.mediumSteps.includes(i * meter.stepsPerClick),
  }));
  return { countStart, recordStart, beats, meter: meter.id };
}

/**
 * Current 4-3-2-1 number at audio time `now`, or 0 when the count-in is over.
 * @param {{ time: number, number: number }[]} beats
 * @param {number} recordStart
 * @param {number} now
 */
export function countInNumberAt(beats, recordStart, now) {
  if (!beats || !beats.length || now >= recordStart) return 0;
  let n = beats[0].number;
  for (const b of beats) {
    if (now >= b.time) n = b.number;
  }
  return n;
}

/**
 * Samples to drop from the head of a take so sample 0 is the singer's beat 1:
 * everything before `recordStart`, plus the output latency they heard.
 *
 * @param {{
 *   sampleRate: number,
 *   captureStartSec: number,
 *   recordStartSec: number,
 *   outputLatencySec?: number,
 *   maxLatencySec?: number,
 * }} opts
 */
export function takeAlignOffsetSamples(opts) {
  const sr = Number(opts.sampleRate) || 0;
  if (sr <= 0) return 0;
  const preRoll = Math.max(0, (Number(opts.recordStartSec) || 0) - (Number(opts.captureStartSec) || 0));
  let lat = Number(opts.outputLatencySec) || 0;
  if (!Number.isFinite(lat) || lat < 0) lat = 0;
  const cap = Number(opts.maxLatencySec);
  lat = Math.min(Number.isFinite(cap) ? cap : MAX_LATENCY_COMP, lat);
  return Math.round((preRoll + lat) * sr);
}
