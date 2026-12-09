/**
 * v0.5.9: Sync check (offset maths, outlier rejection, route-keyed persistence), calibrated take
 * placement, the Vocal timing slider (lossless shift, reset, persistence), Auto-align after the
 * calibration, and the Bluetooth nudge.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { sungPhrase } from './helpers/synth-voice.js';
import { analyzeVoice } from '../src/audio/voice-analysis.js';
import { MicCapture } from '../src/audio/recorder.js';
import { SketchpadEngine, isWebKitBrowser } from '../src/audio/engine.js';
import { shiftTake, clampTimingMs, TIMING_LIMIT_MS, takeHeadSamples } from '../src/audio/takeGrid.js';
import {
  SYNC_PERIOD_SEC,
  SYNC_CLICKS,
  syncClickTimes,
  assignToClicks,
  robustOffset,
  calibrationFromOffset,
  detectEnergyOnsets,
  estimateClockOffset,
  eventTimeToPerfSec,
  looksBluetooth,
  routeKey,
  latencyWarning,
  saveCalibration,
  lookupCalibration,
  clearCalibration,
  loadCalStore,
  wasOffered,
  markOffered,
  isNudgeDismissed,
  dismissNudge,
} from '../src/audio/syncCal.js';
import { computeSyncResult, SYNC_MODES } from '../src/audio/syncCheck.js';
import { buildShellHtml } from '../src/ui/shellTemplate.js';
import { TIPS } from '../src/ui/tips.js';
import { helpMarkdown } from '../src/ui/helpContent.js';

const SR = 44100;
const BPM = 120;
const BARS = 2;
const LOOP = 4;

function memoryStorage() {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) };
}
function withStorage(fn) {
  const prev = globalThis.localStorage;
  globalThis.localStorage = memoryStorage();
  try {
    return fn();
  } finally {
    globalThis.localStorage = prev;
  }
}
function lcg(seed) {
  let s = seed >>> 0 || 1;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}

// ---------------------------------------------------------------- offset math

test('assignToClicks: answers pair with the click before them; warm-up clicks and strays are ignored', () => {
  const clicks = syncClickTimes(1.0);
  assert.equal(clicks.length, SYNC_CLICKS);
  assert.ok(Math.abs(clicks[1] - clicks[0] - SYNC_PERIOD_SEC) < 1e-9);
  // everyone answers 200 ms late, including the two warm-up clicks and a stray tap before the run
  const resp = [0.2, ...clicks.map((c) => c + 0.2)];
  const off = assignToClicks(clicks, resp);
  assert.equal(off.length, SYNC_CLICKS - 2, 'first two clicks are warm-up');
  assert.ok(off.every((o) => Math.abs(o - 0.2) < 1e-9));
  // a slightly early answer (-100 ms) still belongs to its own click, a 550 ms-late one too
  const o2 = assignToClicks(clicks, [clicks[4] - 0.1, clicks[6] + 0.55]);
  assert.ok(Math.abs(o2[0] + 0.1) < 1e-9 && Math.abs(o2[1] - 0.55) < 1e-9);
  // after the last click's window nothing is assigned
  assert.equal(assignToClicks(clicks, [clicks[9] + SYNC_PERIOD_SEC + 0.1]).length, 0);
  assert.deepEqual(assignToClicks([], [1, 2]), []);
});

test('robustOffset: median with outliers rejected; reports spread, kept and rejected', () => {
  const r = robustOffset([0.2, 0.21, 0.19, 0.2, 0.205, 0.198, 0.5, -0.3]);
  assert.ok(Math.abs(r.offsetMs - 200) <= 5, 'median ' + r.offsetMs);
  assert.equal(r.rejected, 2);
  assert.equal(r.kept, 6);
  assert.equal(r.ok, true);
  assert.ok(r.spreadMs < 15);
  // a lone double-tap on a different beat must not drag the answer
  const plain = [0.2, 0.2, 0.2, 0.2, 0.2, 0.2, 0.2, 0.75];
  assert.equal(robustOffset(plain).offsetMs, 200);
  assert.equal(robustOffset(plain).rejected, 1);
  // too few answers
  const few = robustOffset([0.2, 0.2, 0.2]);
  assert.equal(few.ok, false);
  assert.equal(few.reason, 'too-few');
  assert.ok(Number.isNaN(few.offsetMs));
  // all over the place is not trusted
  const messy = robustOffset([0.0, 0.1, 0.2, 0.3, 0.4, 0.05, 0.35, 0.25]);
  assert.equal(messy.ok, false);
  assert.equal(messy.reason, 'uneven');
  // NaNs are ignored
  assert.equal(robustOffset([NaN, 0.1, 0.1, 0.1, 0.1]).offsetMs, 100);
});

test('calibrationFromOffset: tap = output delay (+ mic estimate); sing / listen = whole round trip', () => {
  assert.deepEqual(calibrationFromOffset(180, 'tap', 15), { roundTripMs: 195, outputMs: 180, inputMs: 15 });
  assert.deepEqual(calibrationFromOffset(240, 'sing', 15), { roundTripMs: 240, outputMs: 225, inputMs: 15 });
  assert.deepEqual(calibrationFromOffset(240, 'listen', 15), { roundTripMs: 240, outputMs: 225, inputMs: 15 });
  // the mic share never exceeds half the round trip (a 10 ms speaker loop is not "5 ms out, 15 ms in")
  const tiny = calibrationFromOffset(10, 'sing', 15);
  assert.equal(tiny.roundTripMs, 10);
  assert.equal(tiny.inputMs, 5);
  assert.equal(tiny.outputMs + tiny.inputMs, 10);
  // clamps: never negative, never over 600 ms
  assert.equal(calibrationFromOffset(-40, 'sing').roundTripMs, 0);
  assert.equal(calibrationFromOffset(2000, 'sing').roundTripMs, 600);
});

test('computeSyncResult: simulated AirPods run (230 ms late, jittery, two stray taps) is recovered within 12 ms', () => {
  const clicks = syncClickTimes(1.3);
  const rnd = lcg(7);
  const resp = clicks.map((c) => c + 0.23 + (rnd() * 2 - 1) * 0.02);
  resp.push(clicks[5] + 0.45, clicks[7] - 0.12); // stray taps
  const r = computeSyncResult({ mode: 'sing', clicks, responses: resp, inputGuessMs: 15 });
  assert.equal(r.ok, true);
  assert.ok(Math.abs(r.offsetMs - 230) <= 12, 'offset ' + r.offsetMs);
  assert.equal(r.cal.roundTripMs, r.offsetMs);
  assert.equal(r.mode, 'sing');
  assert.ok(SYNC_MODES.some((m) => m.id === 'tap') && SYNC_MODES.some((m) => m.id === 'listen'));
});

test('detectEnergyOnsets finds sung "ta" bursts (and clicks heard by the mic) at the right times', () => {
  const sr = 16000;
  const clicks = syncClickTimes(0.5);
  const delay = 0.19;
  const x = new Float32Array(Math.round((clicks[9] + 1.5) * sr));
  const rnd = lcg(3);
  for (let i = 0; i < x.length; i++) x[i] = 0.002 * (rnd() * 2 - 1);
  for (const c of clicks) {
    const s = Math.round((c + delay) * sr);
    for (let i = 0; i < 0.12 * sr; i++) x[s + i] += 0.4 * Math.sin((2 * Math.PI * 220 * i) / sr) * Math.min(1, i / (0.006 * sr)) * Math.exp(-i / (0.1 * sr));
  }
  const on = detectEnergyOnsets(x, sr);
  assert.equal(on.length, clicks.length, 'one onset per burst');
  on.forEach((t, k) => assert.ok(Math.abs(t - (clicks[k] + delay)) < 0.015, `burst ${k}: ${t}`));
  const r = computeSyncResult({ mode: 'listen', clicks, responses: on });
  assert.ok(Math.abs(r.offsetMs - 190) <= 12, 'offset ' + r.offsetMs);
  assert.deepEqual(detectEnergyOnsets(new Float32Array(1000), sr), []);
});

test('tap times: clock mapping uses the best (largest) audio-minus-performance reading; event timestamps normalise', () => {
  // currentTime only ticks in render blocks, so readings are stale by 0..10 ms
  const base = 100.0;
  const samples = [0.0, 0.004, 0.009, 0.001, 0.007].map((stale, i) => [i * 0.015 + 5 - stale, i * 0.015 - base + 105 - 5 + 5]);
  const off = estimateClockOffset(samples);
  assert.ok(off >= Math.max(...samples.map(([a, p]) => a - p)) - 1e-12);
  assert.equal(estimateClockOffset([]), 0);
  assert.equal(eventTimeToPerfSec(1500), 1.5);
  assert.equal(eventTimeToPerfSec(1.7e12 + 2500, 1.7e12), 2.5, 'old Safari epoch timestamps');
  assert.ok(Number.isNaN(eventTimeToPerfSec('x')));
});

// ---------------------------------------------------------------- route, warning, persistence

test('Bluetooth detection, route keys and the latency warning', () => {
  assert.equal(looksBluetooth("Brian’s AirPods Pro"), true);
  assert.equal(looksBluetooth('Bluetooth Headset'), true);
  assert.equal(looksBluetooth('MacBook Pro Speakers'), false);
  assert.equal(looksBluetooth(''), false);
  assert.equal(routeKey('', ''), 'default');
  assert.equal(routeKey('AirPods Pro', 'AirPods Pro'), 'airpods pro|airpods pro');
  assert.notEqual(routeKey('AirPods Pro', ''), routeKey('MacBook Speakers', ''));

  const ok = { outputLatency: 0.02, baseLatency: 0.01 };
  assert.equal(latencyWarning(ok), null, 'plausible wired latency: no nudge');
  assert.equal(latencyWarning({ outputLabel: 'AirPods Pro', ...ok }).reason, 'bluetooth');
  assert.equal(latencyWarning({ outputLatency: 0, baseLatency: 0, webkit: true }).reason, 'implausible');
  assert.equal(latencyWarning({ outputLatency: undefined, baseLatency: undefined }).reason, 'implausible');
  assert.equal(latencyWarning({ outputLatency: 0.9, baseLatency: 0.01, webkit: true }).reason, 'implausible');
  assert.equal(latencyWarning({ outputLabel: 'AirPods', calibrated: true }), null, 'already calibrated');
  assert.equal(latencyWarning({ outputLabel: 'AirPods', dismissed: true }), null, 'dismissed');
  assert.match(latencyWarning({ outputLabel: 'AirPods' }).text, /Sync check/);
});

test('iOS Brave / Safari are recognised as WebKit', () => {
  assert.equal(isWebKitBrowser({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.0 Mobile/15E148 Safari/604.1' }), true);
  assert.equal(isWebKitBrowser({ userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/19 Safari/605.1.15' }), true);
  assert.equal(isWebKitBrowser({ userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130 Safari/537.36' }), false);
});

test('persistence: saved per route, one value when the route is unknown, offer + dismiss remembered', () => {
  const st = memoryStorage();
  assert.equal(lookupCalibration('default', st), null);
  saveCalibration('airpods pro|airpods pro', { roundTripMs: 240, outputMs: 225, inputMs: 15, mode: 'sing' }, st);
  saveCalibration('macbook speakers|', { roundTripMs: 40, outputMs: 30, inputMs: 10, mode: 'listen' }, st);
  assert.equal(lookupCalibration('airpods pro|airpods pro', st).roundTripMs, 240);
  assert.equal(lookupCalibration('macbook speakers|', st).roundTripMs, 40);
  assert.equal(lookupCalibration('some other headset|', st), null, 'a different headset needs its own check');
  assert.equal(lookupCalibration('default', st), null);
  saveCalibration('default', { roundTripMs: 150, outputMs: 135, inputMs: 15, mode: 'tap' }, st);
  assert.equal(lookupCalibration('default', st).roundTripMs, 150);
  assert.equal(loadCalStore(st).last, 'default');
  // survives "reload" (a new read from the same storage)
  assert.equal(loadCalStore(st).byRoute['airpods pro|airpods pro'].mode, 'sing');
  clearCalibration('default', st);
  assert.equal(lookupCalibration('default', st), null);
  assert.equal(lookupCalibration('airpods pro|airpods pro', st).roundTripMs, 240, 'other routes untouched');
  assert.equal(wasOffered(st), false);
  markOffered(st);
  assert.equal(wasOffered(st), true);
  assert.equal(isNudgeDismissed('k', st), false);
  dismissNudge('k', st);
  assert.equal(isNudgeDismissed('k', st), true);
  assert.equal(isNudgeDismissed('other', st), false);
  // corrupt storage never throws
  st.setItem('mz-sync-cal', '{nope');
  assert.deepEqual(loadCalStore(st).byRoute, {});
});

// ---------------------------------------------------------------- calibrated placement

const fakeCtx = (extra = {}) => ({
  sampleRate: SR,
  currentTime: 0,
  createBuffer(ch, len, sr) {
    const d = new Float32Array(len);
    return { numberOfChannels: ch, length: len, sampleRate: sr, duration: len / sr, getChannelData: () => d };
  },
  ...extra,
});

/**
 * A take through the real engine. The singer sings in time with what they HEAR, which arrives
 * `heardDelay` seconds after the engine scheduled it, so a note on beat (rel 0) is captured at
 * downbeat + heardDelay.
 */
function recordTake({ downbeat = 1, noteRel = 1.5, heardDelay = 0, cal = null, autoAlign = false, outputLatency = 0, e = null } = {}) {
  const eng = e || new SketchpadEngine();
  if (!e) {
    eng.ctx = fakeCtx({ outputLatency });
    eng.bpm = BPM;
    eng.bars = BARS;
    eng.autoLoop = true;
    eng.beatSync = true;
  }
  eng.autoAlign = autoAlign;
  if (cal) eng.setCalibration(cal.ms, cal.mode || 'sing', 5);
  const capLen = Math.round((downbeat + LOOP + 0.9) * SR);
  const p = sungPhrase({ sr: SR, bpm: BPM, notes: [[0, 62, 1]], leadSec: downbeat + heardDelay + noteRel, jitterMs: 0, tailSec: 0.1, roomNoise: 0.0005 });
  const x = new Float32Array(capLen);
  x.set(p.x.subarray(0, Math.min(p.x.length, capLen)));
  const cap = new MicCapture({ sampleRate: SR }, {});
  cap.recording = true;
  cap.startFrame = -1;
  cap._chunks = [x];
  eng.recording = true;
  eng.capture = cap;
  eng._recAlignTime = downbeat;
  eng._captureStartCtx = 0;
  eng._lastRecordedLane = 0;
  eng._finishRecord(false);
  return eng;
}
const firstOnset = (x) => analyzeVoice(x, SR).onsets[0]?.time;

test('takeHeadSamples: calibrated round trips up to 600 ms are honoured; reported ones stay capped at 300 ms', () => {
  const base = { sampleRate: 1000, captureStartSec: 0, downbeatSec: 1 };
  assert.equal(takeHeadSamples({ ...base, outputLatencySec: 0.25, inputLatencySec: 0.1 }), 1350);
  assert.equal(takeHeadSamples({ ...base, outputLatencySec: 0.5, inputLatencySec: 0.1, maxLatencySec: 0.6 }), 1600);
  assert.equal(takeHeadSamples({ ...base, outputLatencySec: 0.5, inputLatencySec: 0.1 }), 1600 - 200 + 0, 'default cap is 0.3 each');
});

test('Sync check applied: a take sung in time with delayed AirPods lands on the grid; without it, it lands late', () => {
  withStorage(() => {
    const noCal = recordTake({ noteRel: 0.0, heardDelay: 0.23 });
    assert.equal(noCal.latencyComp().source, 'reported');
    const late = firstOnset(noCal.tracks[0].samples);
    assert.ok(late > 0.2, 'uncalibrated: sung in time but lands ' + Math.round(late * 1000) + ' ms late');

    const cal = recordTake({ noteRel: 0.0, heardDelay: 0.23, cal: { ms: 230, mode: 'sing' } });
    assert.equal(cal.latencyComp().source, 'calibrated');
    assert.ok(Math.abs(cal.latencyComp().totalSec - 0.23) < 0.002);
    const on = firstOnset(cal.tracks[0].samples);
    assert.ok(on < 0.04, 'calibrated: lands on the downbeat, got ' + on);
    assert.equal(cal.tracks[0].compMs, 230, 'the take remembers the compensation that placed it');
    // the leading silence is still preserved (a late singer stays late)
    const lateSinger = recordTake({ noteRel: 1.5, heardDelay: 0.23, cal: { ms: 230 } });
    const o2 = firstOnset(lateSinger.tracks[0].samples);
    assert.ok(Math.abs(o2 - 1.5) < 0.04, 'late singer still late: ' + o2);
  });
});

test('calibration drives the chaser: heard latency uses the measured output share', () => {
  withStorage(() => {
    const e = new SketchpadEngine();
    e.ctx = fakeCtx({ outputLatency: 0.01 });
    assert.equal(e.heardLatencySec(), 0.01);
    e.setCalibration(240, 'sing', 8);
    assert.ok(Math.abs(e.heardLatencySec() - 0.225) < 0.001);
    e.clearCalibration();
    assert.equal(e.heardLatencySec(), 0.01);
  });
});

test('Auto-align respects the Sync check: it nudges from the corrected position and cannot hide a 230 ms delay', () => {
  withStorage(() => {
    const probe = firstOnset(recordTake({ noteRel: 1.5, cal: null }).tracks[0].samples);
    const bias = probe - 1.5;
    // sung exactly on step 1.5 s, heard 230 ms late
    const calibrated = recordTake({ noteRel: 1.5 - bias, heardDelay: 0.23, cal: { ms: 230 }, autoAlign: true });
    const st = calibrated.alignState();
    assert.ok(Math.abs(st.nudgeMs) <= 6, 'already on the step after the Sync check, nudge ' + st.nudgeMs);
    const o = firstOnset(calibrated.tracks[0].samples);
    assert.ok(Math.abs(o - 1.5) < 0.012, 'onset ' + o);
    clearCalibration('default');
    // without the Sync check Auto-align is stuck: the take sits ~230 ms late and the 75 ms window can't fix it
    const uncal = recordTake({ noteRel: 1.5 - bias, heardDelay: 0.23, autoAlign: true });
    const o2 = firstOnset(uncal.tracks[0].samples);
    assert.ok(o2 - 1.5 > 0.12, 'uncalibrated stays late: ' + o2);
  });
});

// ---------------------------------------------------------------- Vocal timing slider

test('shiftTake is a lossless, reversible rotation (and a same-length slide outside a loop)', () => {
  const x = Float32Array.from({ length: 1000 }, (_, i) => Math.sin(i / 7));
  const later = shiftTake(x, 120, true);
  assert.equal(later.length, x.length);
  assert.deepEqual(Array.from(shiftTake(later, -120, true)), Array.from(x));
  assert.equal(shiftTake(x, 0, true), x);
  const slide = shiftTake(Float32Array.from([1, 2, 3, 4, 5]), 2, false);
  assert.deepEqual(Array.from(slide), [0, 0, 1, 2, 3]);
  assert.deepEqual(Array.from(shiftTake(Float32Array.from([1, 2, 3, 4, 5]), -2, false)), [3, 4, 5, 0, 0]);
  assert.equal(clampTimingMs(47), 45);
  assert.equal(clampTimingMs(-1000), -TIMING_LIMIT_MS);
  assert.equal(clampTimingMs(1000), TIMING_LIMIT_MS);
  assert.equal(clampTimingMs('abc'), 0);
});

test('Vocal timing: ±300 ms in 5 ms steps, shifts the take, Reset restores it bit-for-bit, new take resets it', () => {
  const e = recordTake({ noteRel: 1.0 });
  const t = e.tracks[0];
  const original = Float32Array.from(t.samples);
  const base = firstOnset(original);

  e.setLaneTiming(0, 100);
  assert.equal(t.timingMs, 100);
  assert.ok(Math.abs(firstOnset(t.samples) - (base + 0.1)) < 0.012, 'later by 100 ms');
  e.setLaneTiming(0, -100);
  assert.ok(Math.abs(firstOnset(t.samples) - (base - 0.1)) < 0.012, 'earlier by 100 ms');
  e.setLaneTiming(0, 47);
  assert.equal(t.timingMs, 45, '5 ms steps');
  e.setLaneTiming(0, 9999);
  assert.equal(t.timingMs, 300, 'clamped to +300');
  e.setLaneTiming(0, -9999);
  assert.equal(t.timingMs, -300);
  // lossless: same energy and the same samples after every move
  const sum = (x) => x.reduce((s, v) => s + v * v, 0);
  assert.ok(Math.abs(sum(t.samples) - sum(original)) / sum(original) < 1e-9);
  e.resetLaneTiming(0);
  assert.equal(t.timingMs, 0);
  assert.deepEqual(Array.from(t.samples), Array.from(original), 'reset puts it back exactly');
  assert.equal(t.buffer.length, original.length);

  // survives Auto-align being toggled and re-fits
  e.setLaneTiming(0, 50);
  const withTiming = firstOnset(t.samples);
  e.setAutoAlign(true);
  assert.equal(t.timingMs, 50);
  e.setAutoAlign(false);
  assert.ok(Math.abs(firstOnset(t.samples) - withTiming) < 0.012);

  // a new take starts from zero
  e.setLaneTiming(0, 120);
  recordTake({ e, noteRel: 1.0 });
  assert.equal(e.tracks[0].timingMs, 0);
});

test('Vocal timing is per lane, and a lane without a take is left alone', () => {
  const e = recordTake({ noteRel: 1.0 });
  assert.equal(e.timingLane(), 0);
  assert.equal(e.setLaneTiming(2, 80), 80, 'value stored');
  assert.equal(e.tracks[2].hasAudio, false);
  assert.equal(e.tracks[0].timingMs, 0, 'other lanes untouched');
});

test('Vocal timing persists in saved ideas, and Reset still works after loading one', async () => {
  const e = recordTake({ noteRel: 1.0 });
  const original = Float32Array.from(e.tracks[0].samples);
  e.setLaneTiming(0, 70);
  const snap = structuredClone(e.snapshot());
  assert.equal(snap.tracks[0].timingMs, 70);
  assert.equal(snap.tracks[0].compMs, 0);
  const f = new SketchpadEngine();
  f.ctx = fakeCtx();
  f.init = async () => {};
  await f.applyIdea(snap);
  assert.equal(f.tracks[0].timingMs, 70);
  assert.equal(f.timingLane(), 0);
  f.resetLaneTiming(0);
  assert.deepEqual(Array.from(f.tracks[0].samples), Array.from(original), 'rebuilt from the saved take, not from a shifted copy');
});

test('re-fit: a new Sync check moves takes recorded under the old numbers (through Vocal timing, reversible)', () => {
  withStorage(() => {
    const e = recordTake({ noteRel: 0.0, heardDelay: 0.2 });
    const t = e.tracks[0];
    assert.equal(t.compMs, 0);
    const late = firstOnset(t.samples);
    e.setCalibration(200, 'sing', 5);
    assert.equal(e.refitTakesToCalibration(), 1);
    assert.equal(t.timingMs, -200);
    assert.equal(t.compMs, 200);
    assert.ok(firstOnset(t.samples) < late - 0.15, 'moved earlier by about 200 ms');
    assert.equal(e.refitTakesToCalibration(), 0, 'nothing more to move');
    e.resetLaneTiming(0);
    assert.ok(Math.abs(firstOnset(t.samples) - late) < 0.012, 'reversible');
  });
});

// ---------------------------------------------------------------- nudge + UI

test('engine nudge: Bluetooth label or implausible latency asks for a Sync check, calibration / dismissal silences it', () => {
  withStorage(() => {
    const e = new SketchpadEngine();
    assert.equal(e.syncNudge(), null, 'no audio context yet');
    e.ctx = fakeCtx({ outputLatency: 0, baseLatency: 0 });
    assert.equal(e.syncNudge().reason, 'implausible');
    e.ctx = fakeCtx({ outputLatency: 0.03, baseLatency: 0.01 });
    assert.equal(e.syncNudge(), null);
    e._setRoute('Brian’s AirPods Pro', 'Brian’s AirPods Pro');
    assert.equal(e.route.bluetooth, true);
    assert.equal(e.syncNudge().reason, 'bluetooth');
    e.dismissSyncNudge();
    assert.equal(e.syncNudge(), null, 'dismissed for this route');
    e._setRoute('Other AirPods', '');
    assert.equal(e.syncNudge().reason, 'bluetooth', 'another route is still nudged');
    assert.equal(e.shouldOfferSyncCheck(), true);
    e.skipSyncOffer();
    assert.equal(e.shouldOfferSyncCheck(), false, 'offered once');
    e.setCalibration(200, 'tap', 5);
    assert.equal(e.syncNudge(), null, 'calibrated');
    assert.equal(e.calibration().mode, 'tap');
    // the calibration is stored under this route and a new engine (reload) sees it
    const again = new SketchpadEngine();
    again._setRoute('Other AirPods', '');
    assert.equal(again.calibration().roundTripMs, e.calibration().roundTripMs);
    again._setRoute('Wired Headphones', '');
    assert.equal(again.calibration(), null);
  });
});

test('UI: Sync check in the menu, first-record offer, Bluetooth nudge, Vocal timing slider and tips', () => {
  const html = buildShellHtml(new SketchpadEngine(), 'light', 'major');
  assert.match(html, /id="mz-sync-open"[^>]*>Sync check/);
  assert.match(html, /data-tip="syncCheck"/);
  assert.match(html, /data-tip="vocalTiming"/);
  assert.match(html, /id="mz-timing"[^>]*min="-300"[^>]*max="300"[^>]*step="5"/);
  assert.match(html, /id="mz-timing-reset"/);
  assert.match(html, /id="mz-sync-nudge"/);
  assert.match(html, /id="mz-sync-sheet"/);
  for (const m of ['sing', 'tap', 'listen']) assert.match(html, new RegExp(`data-mz-syncmode="${m}"`));
  assert.match(html, /id="mz-sync-skip"/);
  for (const k of ['syncCheck', 'vocalTiming']) {
    const [title, text] = TIPS[k];
    assert.ok(title.length <= 40 && text.length <= 220, k);
    assert.ok(text.split(/(?<=[.!?])\s+/).length <= 2, k);
  }
  assert.match(TIPS.syncCheck[1], /Bluetooth/);
  assert.match(html, /MrZesty v0\.5\.(9|10)/);
  const md = helpMarkdown();
  assert.match(md, /Sync check/);
  assert.match(md, /Vocal timing/);
  const ctl = readFileSync(new URL('../src/ui/shellController.js', import.meta.url), 'utf8');
  assert.match(ctl, /shouldOfferSyncCheck/);
  assert.match(ctl, /syncUi\.offer\(\)/);
  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  assert.match(pkg.version, /^0\.5\.(9|10)$/);
});
