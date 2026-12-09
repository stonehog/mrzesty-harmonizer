/**
 * v0.5.6: background-safe scheduling. The band used to be booked only 0.12 s ahead by a
 * main-thread setInterval; background tabs throttle that timer to 1 Hz (Safari always; Chrome
 * when the tab is not audible), so the band underran ~0.9 s every second and then fired a burst
 * of late hits — "choppy when the browser isn't the focused app".
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  createTickClock,
  _resetTickClockForTests,
  scheduleAheadFor,
  lateStepsToSkip,
  pageInBackground,
  SCHEDULE_AHEAD,
  SCHEDULE_AHEAD_LITE,
  SCHEDULE_AHEAD_HIDDEN,
  MAX_LATE_SEC,
} from '../src/audio/tickClock.js';
import { SketchpadEngine } from '../src/audio/engine.js';

test('tick clock runs on a Web Worker when one is available', () => {
  _resetTickClockForTests();
  const posted = [];
  class FakeWorker {
    constructor(url) {
      this.url = url;
      this.onmessage = null;
    }
    postMessage(m) {
      posted.push(m);
    }
    terminate() {}
  }
  const env = { Worker: FakeWorker, Blob: class {}, URL: { createObjectURL: () => 'blob:x' }, setInterval() { throw new Error('main-thread timer used'); } };
  let ticks = 0;
  const clock = createTickClock(() => ticks++, 25, env);
  assert.equal(clock.kind, 'worker');
  clock.start();
  assert.deepEqual(posted.at(-1), { cmd: 'start', ms: 25 });
  clock.stop();
  assert.deepEqual(posted.at(-1), { cmd: 'stop' });
  _resetTickClockForTests();
});

test('tick clock falls back to setInterval without Workers, and stops cleanly', () => {
  _resetTickClockForTests();
  let cb = null;
  let cleared = 0;
  const env = { setInterval: (f, ms) => ((cb = f), assert.equal(ms, 25), 7), clearInterval: () => cleared++ };
  let ticks = 0;
  const clock = createTickClock(() => ticks++, 25, env);
  assert.equal(clock.kind, 'timer');
  clock.start();
  cb();
  cb();
  assert.equal(ticks, 2);
  clock.stop();
  cb(); // a straggler after stop does nothing
  assert.equal(ticks, 2);
  assert.ok(cleared >= 1);
  _resetTickClockForTests();
});

test('look-ahead: 120 ms visible, 200 ms Lite, > 1 s (covers a 1 Hz throttled tick) in the background', () => {
  assert.equal(scheduleAheadFor({}), SCHEDULE_AHEAD);
  assert.equal(scheduleAheadFor({ lite: true }), SCHEDULE_AHEAD_LITE);
  assert.equal(scheduleAheadFor({ background: true }), SCHEDULE_AHEAD_HIDDEN);
  assert.equal(scheduleAheadFor({ lite: true, background: true }), SCHEDULE_AHEAD_HIDDEN);
  assert.ok(SCHEDULE_AHEAD_HIDDEN > 1.2);
});

test('late steps are skipped (never fired as a burst); on-time steps are not', () => {
  const step = 0.125;
  assert.equal(lateStepsToSkip(10, 10, step), 0);
  assert.equal(lateStepsToSkip(10, 10 + MAX_LATE_SEC * 0.5, step), 0);
  assert.equal(lateStepsToSkip(10, 10.88, step), 8); // a 0.88 s stall skips 8 sixteenths
  const next = 10 + 8 * step;
  assert.ok(next >= 10.88 && next - 10.88 < step);
});

test('pageInBackground: hidden or unfocused counts as background', () => {
  assert.equal(pageInBackground(null), false);
  assert.equal(pageInBackground({ hidden: true }), true);
  assert.equal(pageInBackground({ hidden: false, visibilityState: 'visible', hasFocus: () => false }), true);
  assert.equal(pageInBackground({ hidden: false, visibilityState: 'visible', hasFocus: () => true }), false);
});

function stalledEngine() {
  const e = new SketchpadEngine();
  e.ctx = { currentTime: 0, sampleRate: 48000 };
  e.drumsOn = false;
  e.bassOn = false;
  e.chopsOn = false;
  e.metronome = false;
  e.playing = true;
  e.bpm = 120;
  e.bars = 4;
  e._nextNoteTime = 0;
  e._currentStep = 0;
  e._beatQueue = [];
  return e;
}

test('engine: a 1 s stalled tick books nothing in the past and keeps the grid', () => {
  const e = stalledEngine();
  const beats = [];
  e.onBeat = (step) => beats.push(step);
  e._scheduler();
  const stepSec = e.stepSeconds();
  e.ctx.currentTime = 1.0; // the next tick arrives a whole second late
  e._scheduler();
  assert.equal(e.schedStats.lateSteps, 0, 'no hit is booked in the past');
  assert.ok(e.schedStats.skippedSteps > 0);
  // the next booked step is still on the 16th grid from the start
  const k = e._nextNoteTime / stepSec;
  assert.ok(Math.abs(k - Math.round(k)) < 1e-6);
  assert.ok(e._nextNoteTime >= 1.0);
  // UI beats are reported when they sound, never more than one per tick burst
  assert.ok(beats.length <= 2);
});

test('engine: onBeat follows the audio clock, not the booking time', () => {
  const e = stalledEngine();
  const beats = [];
  e.onBeat = (step) => beats.push(step);
  e._scheduler(); // books ~0.12 s ahead
  assert.equal(beats.length, 1); // step 0 sounds now
  e.ctx.currentTime = e.stepSeconds() * 1.01;
  e._scheduler();
  assert.deepEqual(beats, [0, 1]);
});

test('engine: coming back to the page re-books the long background window (no 1.6 s control lag)', () => {
  const e = stalledEngine();
  const gains = [];
  const mkGain = () => {
    const g = { gain: { value: 1, cancelScheduledValues() {}, setValueAtTime() {}, linearRampToValueAtTime(v, t) { gains.push([v, t]); } }, connect() {}, disconnect() {} };
    return g;
  };
  e.ctx.createGain = mkGain;
  e.ctx.destination = {};
  e.drumGain = mkGain();
  e.bassGain = mkGain();
  e.chopGain = mkGain();
  e.metroGain = mkGain();
  const realDoc = globalThis.document;
  globalThis.document = { hidden: false, visibilityState: 'visible', hasFocus: () => false };
  try {
    e._openBandGate();
    e._scheduler();
    assert.ok(e._nextNoteTime - e.ctx.currentTime > 1.2, 'background books > 1.2 s ahead');
    const oldGate = e._gate;
    globalThis.document.hasFocus = () => true;
    e.ctx.currentTime = 0.05;
    e._rebookAhead();
    assert.ok(e._nextNoteTime - e.ctx.currentTime < SCHEDULE_AHEAD + e.stepSeconds() + 1e-9, 'back to the short window');
    assert.notEqual(e._gate, oldGate, 'far-ahead hits are silenced via a fresh gate');
    assert.ok(gains.some(([v]) => v === 0), 'old gate ramps to silence');
    assert.ok(e._beatQueue.every((b) => b.time < e._nextNoteTime));
  } finally {
    globalThis.document = realDoc;
  }
});
