/**
 * v0.5.6 background-safe scheduler clock.
 *
 * Why: the band (drums, bass, chops, click) is booked onto the AudioContext clock a little
 * ahead of time by a tick that ran on the page's main thread (`setInterval`, 25 ms). Browsers
 * throttle main-thread timers in background tabs / hidden or occluded windows (Chrome and
 * Firefox: at most once per second; Chrome's intensive mode: once per minute; Safari is
 * similar). With only 0.12 s booked ahead, the band then played ~0.1 s, went silent until the
 * next tick and came back as a burst of late hits — the "choppy when the browser isn't the
 * focused app" bug.
 *
 * Fix, in three layers:
 *  1. The tick comes from a dedicated Web Worker. Worker timers are not subject to the
 *     background-tab timer throttling, and the posted message wakes the main thread as a
 *     normal task. Falls back to `setInterval` where Workers are unavailable (tests, old browsers).
 *  2. While the page is hidden or unfocused the engine books much further ahead
 *     (`SCHEDULE_AHEAD_HIDDEN`), so even a 1-per-second tick never leaves a gap.
 *  3. A step that is already in the past when it gets booked is skipped instead of being
 *     fired late, so a stalled tick can never produce a burst of stacked hits.
 */

const WORKER_SRC =
  'let id=0;onmessage=function(e){var d=e.data||{};' +
  "if(d.cmd==='start'){clearInterval(id);id=setInterval(function(){postMessage(0)},d.ms||25);}" +
  "else if(d.cmd==='stop'){clearInterval(id);id=0;}};";

let sharedWorker = null;
let workerFailed = false;

function getWorker(env) {
  if (env.__mzForceTimerClock) return null; // diagnostics: exercise the timer fallback
  if (sharedWorker || workerFailed) return sharedWorker;
  try {
    if (typeof env.Worker !== 'function' || typeof env.Blob !== 'function' || !env.URL?.createObjectURL) {
      workerFailed = true;
      return null;
    }
    const url = env.URL.createObjectURL(new env.Blob([WORKER_SRC], { type: 'text/javascript' }));
    sharedWorker = new env.Worker(url);
  } catch {
    workerFailed = true;
    sharedWorker = null;
  }
  return sharedWorker;
}

/**
 * @param {() => void} onTick
 * @param {number} ms
 * @param {object} [env=globalThis] injectable for tests
 * @returns {{ start(): void, stop(): void, kind: 'worker'|'timer' }}
 */
export function createTickClock(onTick, ms, env = globalThis) {
  const worker = getWorker(env);
  let running = false;
  let timer = 0;
  const handler = () => {
    if (running) onTick();
  };
  if (worker) {
    return {
      kind: 'worker',
      start() {
        running = true;
        worker.onmessage = handler;
        worker.postMessage({ cmd: 'start', ms });
      },
      stop() {
        running = false;
        if (worker.onmessage === handler) {
          worker.postMessage({ cmd: 'stop' });
          worker.onmessage = null;
        }
      },
    };
  }
  return {
    kind: 'timer',
    start() {
      running = true;
      env.clearInterval?.(timer);
      timer = env.setInterval(handler, ms);
    },
    stop() {
      running = false;
      env.clearInterval?.(timer);
      timer = 0;
    },
  };
}

/** Reset the shared worker (tests only). */
export function _resetTickClockForTests() {
  try {
    sharedWorker?.terminate?.();
  } catch {
    /* */
  }
  sharedWorker = null;
  workerFailed = false;
}

/** Book this far ahead (s) while visible. */
export const SCHEDULE_AHEAD = 0.12;
/** Lite mode books further ahead so a busy main thread can't starve the scheduler. */
export const SCHEDULE_AHEAD_LITE = 0.2;
/** Hidden / unfocused page: cover even a once-per-second throttled tick with room to spare. */
export const SCHEDULE_AHEAD_HIDDEN = 1.6;
/** A step more than this late (s) when it gets booked is skipped, never fired as a burst. */
export const MAX_LATE_SEC = 0.05;

/** How far ahead to book hits for the current page state. */
export function scheduleAheadFor({ lite = false, background = false } = {}) {
  if (background) return SCHEDULE_AHEAD_HIDDEN;
  return lite ? SCHEDULE_AHEAD_LITE : SCHEDULE_AHEAD;
}

/**
 * Steps to skip when the next step is already late: 0 if it is on time (or only a hair late),
 * else enough whole steps that the next booked step lands at or after `now`.
 */
export function lateStepsToSkip(nextNoteTime, now, stepSec) {
  const late = now - nextNoteTime;
  if (!(late > MAX_LATE_SEC) || !(stepSec > 0)) return 0;
  return Math.ceil(late / stepSec - 1e-9);
}

/** True when the page is hidden or the window is not the focused app. */
export function pageInBackground(doc = typeof document !== 'undefined' ? document : null) {
  if (!doc) return false;
  if (doc.hidden || doc.visibilityState === 'hidden') return true;
  try {
    return typeof doc.hasFocus === 'function' ? !doc.hasFocus() : false;
  } catch {
    return false;
  }
}
