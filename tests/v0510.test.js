/**
 * v0.5.10: Sync check count-in (4-3-2-1 lower count clicks before the measured clicks, never
 * measured), heard-time display for the big numbers and progress dots, and the ~230 ms Bluetooth
 * starting estimate for those visuals only.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { SketchpadEngine } from '../src/audio/engine.js';
import {
  SYNC_PERIOD_SEC,
  SYNC_CLICKS,
  SYNC_WARMUP,
  SYNC_COUNT_IN,
  BLUETOOTH_ESTIMATE_MS,
  syncTimeline,
  syncDisplayAt,
  dropCountInTaps,
  visualDelayEstimate,
  assignToClicks,
  robustOffset,
  saveCalibration,
  clearCalibration,
} from '../src/audio/syncCal.js';
import { computeSyncResult, COUNT_IN_FREQ, MEASURED_FREQ } from '../src/audio/syncCheck.js';
import { buildShellHtml } from '../src/ui/shellTemplate.js';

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
const near = (a, b, eps = 1e-9) => Math.abs(a - b) < eps;

// ---------------------------------------------------------------- timeline

test('timeline: 4 count-in clicks then 10 measured clicks, one steady pulse apart', () => {
  const tl = syncTimeline(1.0);
  assert.equal(tl.countInTimes.length, SYNC_COUNT_IN);
  assert.equal(SYNC_COUNT_IN, 4);
  assert.equal(tl.measuredTimes.length, SYNC_CLICKS);
  const all = [...tl.countInTimes, ...tl.measuredTimes];
  for (let i = 1; i < all.length; i++) assert.ok(near(all[i] - all[i - 1], SYNC_PERIOD_SEC), 'spacing ' + i);
  assert.ok(near(tl.measuredTimes[0] - tl.countInTimes[3], SYNC_PERIOD_SEC), 'the "1" is one beat before measured click 1');
  assert.ok(tl.countInTimes[3] < tl.measuredTimes[0]);
});

test('count-in clicks sound different from measured clicks (lower pitch)', () => {
  assert.ok(COUNT_IN_FREQ < MEASURED_FREQ * 0.6, COUNT_IN_FREQ + ' vs ' + MEASURED_FREQ);
});

// ---------------------------------------------------------------- display

test('display: ready → 4-3-2-1 → measured clicks with dots filling → done', () => {
  const tl = syncTimeline(1.0);
  const c = tl.countInTimes;
  const m = tl.measuredTimes;
  assert.equal(syncDisplayAt(0.5, tl).phase, 'ready');
  assert.equal(syncDisplayAt(c[0] - 0.01, tl).phase, 'ready');
  const nums = [c[0], c[1], c[2], c[3]].map((t) => syncDisplayAt(t + 0.2, tl));
  assert.deepEqual(nums.map((d) => d.phase), ['countin', 'countin', 'countin', 'countin']);
  assert.deepEqual(nums.map((d) => d.countNumber), [4, 3, 2, 1]);
  assert.ok(nums.every((d) => d.measuredHeard === 0), 'no dots during the count-in');
  // right on the first measured click the go prompt starts and dot 1 fills
  const g0 = syncDisplayAt(m[0], tl);
  assert.equal(g0.phase, 'go');
  assert.equal(g0.measuredHeard, 1);
  assert.equal(syncDisplayAt(m[4] + 0.3, tl).measuredHeard, 5);
  assert.equal(syncDisplayAt(m[9] + 0.1, tl).measuredHeard, 10);
  assert.equal(syncDisplayAt(m[9] + SYNC_PERIOD_SEC + 0.01, tl).phase, 'done');
});

test('display follows what is heard: a 230 ms output delay moves every change 230 ms later', () => {
  const tl = syncTimeline(1.0);
  const delay = 0.23;
  // audio clock just after the "4" is scheduled: the singer has not heard it yet
  const clock = tl.countInTimes[0] + 0.1;
  assert.equal(syncDisplayAt(clock, tl).phase, 'countin');
  assert.equal(syncDisplayAt(clock - delay, tl).phase, 'ready', 'uncorrected clock would show 4 early; compensated shows ready');
  // at audio clock = scheduled + delay, the heard moment is the scheduled moment
  for (const t of [...tl.countInTimes, ...tl.measuredTimes]) {
    const a = syncDisplayAt(t + delay - delay, tl);
    const b = syncDisplayAt(t, tl);
    assert.deepEqual(a, b);
  }
  // first measured click heard 230 ms after it was scheduled
  assert.equal(syncDisplayAt(tl.measuredTimes[0] + 0.1 - delay, tl).phase, 'countin');
  assert.equal(syncDisplayAt(tl.measuredTimes[0] + 0.25 - delay, tl).phase, 'go');
});

// ---------------------------------------------------------------- count-in never measured

test('count-in answers are never counted: taps and sung "ta"s on 4-3-2-1 are dropped', () => {
  const tl = syncTimeline(1.0);
  const m = tl.measuredTimes;
  const delay = 0.24;
  // the singer answers every click, count-in included, 240 ms late
  const all = [...tl.countInTimes, ...m].map((t) => t + delay);
  const kept = dropCountInTaps(m, all);
  assert.equal(kept.length, SYNC_CLICKS, 'only the 10 measured answers remain');
  assert.ok(kept[0] >= m[0] - 0.15);
  const off = assignToClicks(m, kept);
  assert.equal(off.length, SYNC_CLICKS - SYNC_WARMUP, 'first 2 measured clicks are still warm-up');
  assert.ok(off.every((o) => near(o, delay, 1e-9)));
});

test('a late count-in answer near measured click 1 is only ever warm-up, never a counted answer', () => {
  const tl = syncTimeline(1.0);
  const m = tl.measuredTimes;
  // answer to the "1" arrives 0.6 s late: exactly at the -0.15 s edge of measured click 1's window
  const late = tl.countInTimes[3] + 0.6;
  const steady = m.slice(2).map((t) => t + 0.2);
  const off = assignToClicks(m, [late, ...steady]);
  assert.equal(off.length, steady.length, 'the late count-in answer adds nothing');
  assert.ok(off.every((o) => near(o, 0.2, 1e-9)));
  // and an answer to the "1" that is not late is dropped outright
  assert.deepEqual(dropCountInTaps(m, [tl.countInTimes[3] + 0.24]), []);
});

test('result is identical with or without count-in answers (simulated AirPods, 240 ms)', () => {
  const tl = syncTimeline(2.0);
  const m = tl.measuredTimes;
  const jitter = [0.24, 0.23, 0.25, 0.24, 0.22, 0.25, 0.24, 0.23, 0.24, 0.25];
  const measuredAnswers = m.map((t, i) => t + jitter[i]);
  const withCountIn = [...tl.countInTimes.map((t) => t + 0.05), ...tl.countInTimes.map((t) => t + 0.4), ...measuredAnswers];
  const a = computeSyncResult({ mode: 'sing', clicks: m, responses: dropCountInTaps(m, withCountIn) });
  const b = computeSyncResult({ mode: 'sing', clicks: m, responses: measuredAnswers });
  assert.equal(a.ok, true);
  assert.equal(a.offsetMs, b.offsetMs);
  assert.ok(Math.abs(a.offsetMs - 240) <= 10, 'got ' + a.offsetMs);
  assert.equal(a.kept, b.kept);
});

test('warm-up: the first 2 measured clicks stay ignored', () => {
  const tl = syncTimeline(1.0);
  const m = tl.measuredTimes;
  // wild answers on measured clicks 1 and 2, steady 230 ms after
  const resp = [m[0] + 0.5, m[1] - 0.1, ...m.slice(2).map((t) => t + 0.23)];
  const r = robustOffset(assignToClicks(m, resp));
  assert.equal(r.kept, 8);
  assert.equal(r.offsetMs, 230);
});

// ---------------------------------------------------------------- Bluetooth starting estimate (visuals)

test('visual delay estimate: saved check > Bluetooth ~230 ms > browser figure', () => {
  assert.equal(BLUETOOTH_ESTIMATE_MS, 230);
  assert.deepEqual(visualDelayEstimate({ calibratedOutputMs: 180, bluetooth: true, reportedOutSec: 0 }), { sec: 0.18, source: 'calibrated' });
  assert.deepEqual(visualDelayEstimate({ calibratedOutputMs: 0, bluetooth: true }), { sec: 0, source: 'calibrated' }, 'a saved 0 is still a saved value');
  assert.deepEqual(visualDelayEstimate({ calibratedOutputMs: NaN, bluetooth: true, reportedOutSec: 0 }), { sec: 0.23, source: 'bluetooth-estimate' });
  const rep = visualDelayEstimate({ bluetooth: false, reportedOutSec: 0.02 });
  assert.equal(rep.source, 'reported');
  assert.ok(near(rep.sec, 0.02));
  assert.deepEqual(visualDelayEstimate({}), { sec: 0, source: 'reported' });
});

test('engine: Bluetooth estimate only drives the Sync check visuals, never take placement', () => {
  withStorage(() => {
    const e = new SketchpadEngine();
    e._setRoute('Brian’s AirPods Pro', 'Brian’s AirPods Pro');
    assert.equal(e.route.bluetooth, true);
    assert.equal(e.syncVisualDelaySec().source, 'bluetooth-estimate');
    assert.ok(near(e.syncVisualDelaySec().sec, 0.23));
    assert.equal(e.latencyComp().source, 'reported', 'takes are not shifted by the estimate');
    assert.ok(e.latencyComp().totalSec < 0.05);
    // once a Sync check is saved, the visuals use it
    e.setCalibration(245, 'sing', 5);
    assert.equal(e.syncVisualDelaySec().source, 'calibrated');
    assert.equal(e.latencyComp().source, 'calibrated');
    clearCalibration(e.route.key);
    // wired / unknown route: no estimate
    e._setRoute('MacBook Pro Speakers', 'MacBook Pro Microphone');
    assert.equal(e.syncVisualDelaySec().source, 'reported');
  });
});

// ---------------------------------------------------------------- UI + version

test('sheet has the big count-in number and the progress dots; footer says v0.5.10', () => {
  const html = buildShellHtml(new SketchpadEngine(), 'light', 'major');
  assert.match(html, /id="mz-sync-bignum"/);
  assert.match(html, /id="mz-sync-dots"/);
  assert.match(html, /4-3-2-1 count-in/);
  assert.match(html, /MrZesty v0\.5\.10/);
  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  assert.equal(pkg.version, '0.5.10');
  const ui = readFileSync(new URL('../src/ui/syncCheckUi.js', import.meta.url), 'utf8');
  assert.match(ui, /Sing “ta” now/);
  assert.match(ui, /Tap now/);
  const css = readFileSync(new URL('../src/styles/mz.css', import.meta.url), 'utf8');
  assert.match(css, /\.mz-sync-bignum/);
  assert.match(css, /\.mz-sync-dot\.on/);
});
