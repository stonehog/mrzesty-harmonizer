/**
 * v0.5.5 regression: Brian's repro — count "1, 2, 3, 4" to the click for 4 bars.
 * Every one of the 16 counted beats must land within 25 ms of the band's beat grid,
 * bar 1 through bar 4, in Match Voice and Lock to Beat, with and without the click.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spokenCount } from './helpers/spoken-count.js';
import { sungPhrase } from './helpers/synth-voice.js';
import { syncTake } from '../src/audio/vocal-sync.js';
import { analyzeVoice } from '../src/audio/voice-analysis.js';

const SR = 44100;

/** Per-beat error (ms) of the k-th counted word vs beat k of the band grid in the synced loop. */
export function beatErrors(r, n = 16) {
  // Measure what you hear while it loops: analyze [last 0.5 s of the loop] + loop + [first 0.3 s].
  const L = r.samples.length;
  const pre = Math.min(L, Math.round(0.5 * SR));
  const post = Math.min(L, Math.round(0.3 * SR));
  const y = new Float32Array(pre + L + post);
  y.set(r.samples.subarray(L - pre), 0);
  y.set(r.samples, pre);
  y.set(r.samples.subarray(0, post), pre + L);
  const v = analyzeVoice(y, SR);
  const beat = 60 / r.bpm;
  const ons = v.onsets.map((o) => o.time - pre / SR);
  const start = ons.findIndex((t) => t > -beat / 2);
  const seq = start < 0 ? [] : ons.slice(start, start + n);
  return Array.from({ length: n }, (_, k) => (seq[k] == null ? NaN : Math.round((seq[k] - k * beat) * 1000)));
}

/** A take recorded to the click: capture already trimmed to beat 1 of the record frame. */
function clickTake(bpm, o = {}) {
  const beat = 60 / bpm;
  // 4 bars + the 0.21 s capture tail; the next "one" starts creeping in at the very end.
  const p = spokenCount({ bpm, beats: 17, leadSec: o.leadSec ?? 0.012, tailSec: 0, jitterMs: 8, seed: bpm + 3, durScale: o.durScale ?? 0.85 });
  const len = Math.round((16 * beat + 0.21) * SR);
  return { ...p, x: p.x.slice(0, len) };
}

/** A free take: no click, a lead-in, then 16 counts and a stop-button tail. */
function freeTake(bpm, o = {}) {
  return spokenCount({ bpm, beats: 16, leadSec: 0.7, tailSec: 0.8, jitterMs: 8, seed: bpm + 9, durScale: o.durScale ?? 0.85 });
}

/** Brian-like take: continuous counting (looped source), 4 bars + capture tail, aligned to the click. */
export function brianTake(bpm, o = {}) {
  const sr = SR;
  const p = spokenCount({ sr, bpm, beats: 24, leadSec: 0.0001, tailSec: 0, jitterMs: 10, seed: o.seed ?? bpm });
  const L = Math.round(((24 * 60) / bpm) * sr);
  const W = Math.round(((16 * 60) / bpm + 0.21) * sr);
  const off = Math.round((o.offBeats ?? 0) * (60 / bpm) * sr);
  const lead = Math.round((o.leadSec ?? 0) * sr);
  const x = new Float32Array(W + lead);
  for (let i = 0; i < lead; i++) x[i] = p.x[L - lead + i] * 0 + 0.003 * Math.sin(i * 1.7);
  for (let i = 0; i < W; i++) x[lead + i] = p.x[(i + off) % L];
  return { x };
}

const fmt = (e) => [0, 1, 2, 3].map((b) => `bar${b + 1}[${e.slice(b * 4, b * 4 + 4).join(',')}]`).join(' ');

for (const bpm of [85, 90, 100, 120]) {
  for (const mode of ['voice', 'lock']) {
    test(`4-bar "1,2,3,4" count to the click @ ${bpm} BPM, ${mode}: all 16 beats within 25 ms, 4 bars, no stretch`, () => {
      const p = clickTake(bpm);
      const r = syncTake(p.x, SR, { mode, bpm, bars: 4, clickBpm: bpm, clickBars: 4 });
      const e = beatErrors(r);
      assert.equal(r.bpm, bpm, 'band keeps the click tempo');
      assert.equal(r.bars, 4, 'stays 4 bars');
      assert.ok(e.every((x) => Math.abs(x) < 25), `${bpm} ${mode}: ${fmt(e)}`);
    });
    test(`4-bar "1,2,3,4" count, free (no click) @ ${bpm} BPM, ${mode}: all 16 beats within 25 ms, 4 bars`, () => {
      const p = freeTake(bpm);
      const r = syncTake(p.x, SR, { mode, bpm: mode === 'lock' ? bpm : 90, bars: 4 });
      const e = beatErrors(r);
      assert.equal(r.bars, 4, 'stays 4 bars');
      assert.ok(Math.abs(r.bpm - bpm) <= 1, 'tempo ' + r.bpm);
      assert.ok(e.every((x) => Math.abs(x) < 25), `${bpm} ${mode}: ${fmt(e)}`);
    });
  }
}

test('click take recorded at 100 then Lock to Beat at 90: stretched exactly by 100/90, every beat on the new grid', () => {
  const p = clickTake(100);
  const r = syncTake(p.x, SR, { mode: 'lock', bpm: 90, bars: 4, clickBpm: 100, clickBars: 4 });
  assert.equal(r.bpm, 90);
  assert.ok(Math.abs(r.info.ratio - 100 / 90) < 0.002, 'ratio ' + r.info.ratio);
  const e = beatErrors(r);
  assert.ok(e.every((x) => Math.abs(x) < 25), fmt(e));
});

test('click take with a 40 ms late mic (latency mis-estimate) is pulled back onto the beat', () => {
  const p = clickTake(100, { leadSec: 0.052 });
  const r = syncTake(p.x, SR, { mode: 'lock', bpm: 100, bars: 4, clickBpm: 100, clickBars: 4 });
  const e = beatErrors(r);
  assert.ok(e.every((x) => Math.abs(x) < 25), fmt(e));
});

test('count-in only, singer drifted well off the click → falls back to the sung tempo (no forced lock)', () => {
  const p = spokenCount({ bpm: 108, beats: 16, leadSec: 0.02, tailSec: 0.4, jitterMs: 8, seed: 4, durScale: 0.85 });
  const r = syncTake(p.x, SR, { mode: 'voice', bpm: 100, bars: 4, clickBpm: 100, clickBars: 4 });
  assert.ok(Math.abs(r.bpm - 108) <= 1, 'bpm ' + r.bpm);
  const e = beatErrors(r);
  assert.ok(e.every((x) => Math.abs(x) < 25), fmt(e));
});

test('phrase snapping never accumulates: 4 sung lines with off-grid pauses stay on the grid to the end', () => {
  const line = [[0, 62], [1, 64], [2, 66], [3, 67, 0.6]];
  const parts = [];
  const leads = [0.5, 0.83, 0.79, 0.91];
  leads.forEach((lead, i) => parts.push(sungPhrase({ sr: SR, bpm: 100, notes: line, seed: 30 + i, leadSec: lead, tailSec: i === 3 ? 0.7 : 0 }).x));
  const x = new Float32Array(parts.reduce((a, p) => a + p.length, 0));
  let o = 0;
  for (const p of parts) {
    x.set(p, o);
    o += p.length;
  }
  const r = syncTake(x, SR, { mode: 'voice', bpm: 90 });
  const v = analyzeVoice(r.samples, SR);
  const q = 60 / r.bpm;
  let worst = 0;
  for (const on of v.onsets) worst = Math.max(worst, Math.abs(on.time - Math.round(on.time / q) * q));
  assert.ok(worst < 0.025, 'worst ' + Math.round(worst * 1000) + ' ms');
});

for (const bpm of [85, 90]) {
  for (const mode of ['voice', 'lock']) {
    for (const offBeats of [0, 2, 4]) {
      test(`Brian repro: continuous count @ ${bpm} (start +${offBeats} beats), click take, ${mode}: 16 beats < 25 ms, 4 bars`, () => {
        const { x } = brianTake(bpm, { offBeats });
        const r = syncTake(x, SR, { mode, bpm, bars: 4, clickBpm: bpm, clickBars: 4 });
        const e = beatErrors(r);
        assert.equal(r.bars, 4);
        assert.equal(r.bpm, bpm);
        assert.ok(e.every((v) => Math.abs(v) < 25), fmt(e));
      });
      test(`Brian repro: same count with no click info (free), ${bpm} start +${offBeats}, ${mode}: 16 beats < 25 ms, 4 bars`, () => {
        const { x } = brianTake(bpm, { offBeats, leadSec: 0.6 });
        const r = syncTake(x, SR, { mode, bpm: mode === 'lock' ? bpm : 90, bars: 4 });
        const e = beatErrors(r);
        assert.equal(r.bars, 4);
        assert.ok(Math.abs(r.bpm - bpm) <= 1, 'bpm ' + r.bpm);
        assert.ok(e.every((v) => Math.abs(v) < 25), fmt(e));
      });
    }
  }
}

// ---------------------------------------------------------------- engine wiring (click takes)
import { SketchpadEngine } from '../src/audio/engine.js';
import { syncReadout } from '../src/audio/vocal-sync.js';

const fakeCtx = {
  sampleRate: SR,
  currentTime: 0,
  createBuffer(ch, len, sr) {
    const d = new Float32Array(len);
    return { numberOfChannels: ch, length: len, sampleRate: sr, duration: len / sr, getChannelData: () => d };
  },
};

for (const mode of ['voice', 'lock']) {
  test(`engine: take recorded with the metronome on remembers the click and stays on it (${mode})`, () => {
    const e = new SketchpadEngine();
    e.ctx = fakeCtx;
    e.bpm = 85;
    e.bars = 4;
    e.metronome = true;
    e.beatSync = true;
    e.syncMode = mode;
    e._syncModeChosen = true;
    const { x } = brianTake(85);
    e.recording = true;
    e.capture = { stop: () => ({ samples: x, sampleRate: SR, durationSec: x.length / SR }) };
    e._takeOffsetSamples = () => 0;
    // v0.5.8: this test covers the onset-based click-sync path (loop frame off / legacy takes);
    // grid-locked takes are covered in v058.test.js.
    e._gridLockedNow = () => false;
    e._finishRecord(false);
    const t = e.tracks[0];
    assert.equal(t.clickBpm, 85);
    assert.equal(t.clickBars, 4);
    assert.equal(e.bpm, 85);
    assert.equal(e.bars, 4);
    assert.ok(t.syncInfo.clickLocked, 'click-locked');
    assert.match(syncReadout(t.syncInfo), /Locked to your click · 85 BPM/);
    const err = beatErrors({ samples: t.samples, bpm: e.bpm, bars: e.bars });
    assert.ok(err.every((v) => Math.abs(v) < 25), fmt(err));
    const j = t.toJSON();
    assert.equal(j.clickBpm, 85);
    assert.equal(j.clickBars, 4);
  });
}

for (const bpm of [85, 100, 120]) {
  for (const mode of ['voice', 'lock']) {
    test(`sung legato lines with breaths to the click @ ${bpm}, ${mode}: every note start lands < 25 ms, 4 bars`, () => {
      // Two 2-bar lines (held notes, breath gap), sung against the click from beat 1.
      const line = [[0, 62, 0.9], [1, 64, 0.9], [2, 66, 1.4], [3.5, 64, 0.4], [4, 62, 1.8], [6, 69, 0.9], [7, 67, 0.7]];
      const notes = [...line, ...line.map(([p, m, d]) => [p + 8, m, d])];
      const p = sungPhrase({ sr: SR, bpm, notes, seed: bpm, leadSec: 0.012, jitterMs: 8, tailSec: 0 });
      const len = Math.round((16 * 60 / bpm + 0.21) * SR);
      const x = p.x.slice(0, len);
      const r = syncTake(x, SR, { mode, bpm, bars: 4, clickBpm: bpm, clickBars: 4 });
      assert.equal(r.bars, 4);
      assert.equal(r.bpm, bpm);
      const a = analyzeVoice(r.samples, SR);
      const want = notes.map(([q]) => (q * 60) / bpm);
      let worst = 0;
      for (const w of want) {
        const near = a.onsets.reduce((b, o) => (Math.abs(o.time - w) < Math.abs(b - w) ? o.time : b), Infinity);
        worst = Math.max(worst, Math.abs(near - w) * 1000);
      }
      assert.ok(worst < 25, 'worst ' + worst.toFixed(1) + ' ms');
    });
  }
}

test('footer shows MrZesty v0.5.5+ and Help explains click takes', async () => {
  const { buildShellHtml } = await import('../src/ui/shellTemplate.js');
  const { helpMarkdown } = await import('../src/ui/helpContent.js');
  assert.match(buildShellHtml(new SketchpadEngine(), 'light', 'major'), /MrZesty v0\.5\.([5-9]|10)/);
  assert.match(helpMarkdown(), /Locked to your click/);
});

test('click take keeps an 80 ms pre-roll: an early "one" keeps its attack and still lands on beat 1', () => {
  const bpm = 100;
  const lead = 0.08;
  const { x } = brianTake(bpm, { leadSec: 0 });
  // Rebuild with the real pre-roll: 80 ms of the previous count before beat 1, singer 15 ms early.
  const early = Math.round(0.015 * SR);
  const pre = Math.round(lead * SR);
  const y = new Float32Array(x.length + pre);
  y.set(x.subarray(0, x.length - early), pre - early);
  for (const mode of ['voice', 'lock']) {
    const r = syncTake(y, SR, { mode, bpm, bars: 4, clickBpm: bpm, clickBars: 4, clickLeadSec: lead });
    assert.ok(r.info.clickLocked);
    assert.equal(r.bars, 4);
    const e = beatErrors(r);
    assert.ok(e.every((v) => Math.abs(v) < 25), fmt(e));
  }
});

test('words on the click off-beats did not follow the click → free analysis takes over', () => {
  const bpm = 120;
  const { x } = brianTake(bpm);
  const half = Math.round((30 / bpm) * SR);
  const y = new Float32Array(x.length);
  y.set(x.subarray(0, x.length - half), half);
  const r = syncTake(y, SR, { mode: 'lock', bpm, bars: 4, clickBpm: bpm, clickBars: 4 });
  assert.ok(!r.info.clickLocked);
  const e = beatErrors(r);
  assert.ok(e.every((v) => Math.abs(v) < 25), fmt(e));
});

test('Beat Sync off plays the click take from beat 1 (pre-roll skipped)', () => {
  const e = new SketchpadEngine();
  e.ctx = fakeCtx;
  const t = e.tracks[0];
  const x = new Float32Array(SR);
  x[Math.round(0.08 * SR)] = 1;
  t.setRaw(x, { bpm: 100, bars: 4, lead: Math.round(0.08 * SR) });
  t.sampleRate = SR;
  e.syncTrackIndex = 0;
  e.beatSync = false;
  e._resync({});
  assert.equal(t.samples[0], 1);
});
