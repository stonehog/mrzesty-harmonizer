import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  detectFirstOnset,
  detectLastOffset,
  estimateTempo,
  wsolaStretch,
  syncTake,
  chooseBars,
  syncReadout,
  MIN_STRETCH,
  MAX_STRETCH,
} from '../src/audio/vocal-sync.js';
import { SketchpadEngine } from '../src/audio/engine.js';
import { VocalTrack } from '../src/audio/tracks.js';
import { HELP_STEPS, helpMarkdown } from '../src/ui/helpContent.js';
import { buildShellHtml } from '../src/ui/shellTemplate.js';

const SR = 44100;

function noise(n, amp, seed = 1) {
  const x = new Float32Array(n);
  let s = seed;
  for (let i = 0; i < n; i++) {
    s = (s * 16807) % 2147483647;
    x[i] = amp * ((s / 2147483647) * 2 - 1);
  }
  return x;
}

/** 250ms of room noise, then a sung "ah" (220 Hz) burst. */
function silenceThenBurst(leadSec = 0.25) {
  const x = noise(Math.round(SR * 1.5), 0.002);
  const on = Math.round(leadSec * SR);
  for (let i = on; i < on + SR * 0.8; i++) {
    x[i] += 0.6 * Math.sin((2 * Math.PI * 220 * (i - on)) / SR) * Math.min(1, (i - on) / (SR * 0.005));
  }
  return { x, on };
}

/** Plucked "syllables" on every beat. */
function pulses(bpm, beats, leadSec = 0.25) {
  const x = noise(Math.round(SR * (leadSec + (beats * 60) / bpm + 0.5)), 0.002, 7);
  const starts = [];
  for (let b = 0; b < beats; b++) {
    const s = Math.round(SR * (leadSec + (b * 60) / bpm));
    starts.push(s);
    for (let i = 0; i < SR * 0.12; i++) x[s + i] += 0.7 * Math.sin((2 * Math.PI * 330 * i) / SR) * Math.exp(-i / (SR * 0.04));
  }
  return { x, starts };
}

function sine(freq, sec, amp = 0.5) {
  const x = new Float32Array(Math.round(SR * sec));
  for (let i = 0; i < x.length; i++) x[i] = amp * Math.sin((2 * Math.PI * freq * i) / SR);
  return x;
}

function zeroCrossFreq(y) {
  const a = Math.round(y.length * 0.2);
  const b = Math.round(y.length * 0.8);
  let zc = 0;
  for (let i = a + 1; i < b; i++) if (y[i - 1] < 0 && y[i] >= 0) zc++;
  return zc / ((b - a) / SR);
}

function firstAbove(y, thr) {
  for (let i = 0; i < y.length; i++) if (Math.abs(y[i]) > thr) return i;
  return -1;
}

const fakeCtx = {
  sampleRate: SR,
  createBuffer(ch, len, sr) {
    const d = new Float32Array(len);
    return { numberOfChannels: ch, length: len, sampleRate: sr, duration: len / sr, getChannelData: () => d };
  },
};

// ---------------------------------------------------------------- onset trim

test('onset: 250ms silence + burst → attack found within 2ms, 15ms pre-roll kept', () => {
  const { x, on } = silenceThenBurst(0.25);
  const r = detectFirstOnset(x, SR);
  assert.ok(r.found);
  const errMs = ((r.attackSample - on) / SR) * 1000;
  assert.ok(Math.abs(errMs) <= 2, 'attack error ' + errMs.toFixed(2) + 'ms');
  const preMs = ((r.attackSample - r.onsetSample) / SR) * 1000;
  assert.ok(Math.abs(preMs - 15) < 0.1, 'pre-roll ' + preMs);
  assert.ok(r.onsetSample < on, 'never clips the attack');
});

test('onset: ignores a quiet click below the relative threshold; offset sits after the burst', () => {
  const { x, on } = silenceThenBurst(0.4);
  x[Math.round(0.1 * SR)] = 0.02; // one-sample tick in the lead-in
  const r = detectFirstOnset(x, SR);
  assert.ok(Math.abs(r.attackSample - on) / SR < 0.003);
  const off = detectLastOffset(x, SR);
  assert.ok(off >= on + 0.8 * SR && off <= on + 0.8 * SR + 0.16 * SR);
});

test('onset: pure silence is reported as not found', () => {
  const r = detectFirstOnset(new Float32Array(SR), SR);
  assert.equal(r.found, false);
  const s = syncTake(new Float32Array(SR), SR, { mode: 'lock', bpm: 90, bars: 4 });
  assert.equal(s.samples.length, SR);
});

// ---------------------------------------------------------------- tempo

for (const bpm of [96, 120]) {
  test(`tempo: ${bpm} BPM pulse train detected within ±1 BPM`, () => {
    const { x } = pulses(bpm, 16);
    const t = estimateTempo(x, SR);
    assert.ok(Math.abs(t.bpm - bpm) <= 1, 'got ' + t.bpm);
    assert.ok(t.confidence > 0.5);
    assert.equal(t.bars, 4);
  });
}

test('tempo: stays inside 72–144 BPM for slow and fast pulse trains', () => {
  for (const bpm of [72, 84, 110, 140]) {
    const t = estimateTempo(pulses(bpm, 12).x, SR);
    assert.ok(Math.abs(t.bpm - bpm) <= 1, bpm + ' → ' + t.bpm);
    assert.ok(t.bpm >= 72 && t.bpm <= 144);
  }
});

test('chooseBars keeps the stretch ratio inside the 0.70–1.40 guardrail', () => {
  for (const phrase of [1.3, 2.2, 3.9, 5.5, 9.7, 30]) {
    const { bars, ratio } = chooseBars(phrase, 96);
    assert.ok([1, 2, 4, 8].includes(bars));
    assert.ok(ratio >= MIN_STRETCH && ratio <= MAX_STRETCH);
  }
  // 10 s at 96 BPM (2.5 s/bar) → 4 bars, ratio exactly 1
  assert.deepEqual(chooseBars(10, 96), { bars: 4, ratio: 1 });
});

// ---------------------------------------------------------------- WSOLA

for (const ratio of [0.75, 0.9, 1.1, 1.3]) {
  test(`WSOLA ×${ratio}: exact length, pitch preserved, no NaNs or clicks`, () => {
    const x = sine(220, 2);
    const target = Math.round(x.length * ratio);
    const y = wsolaStretch(x, SR, target);
    assert.equal(y.length, target);
    const f = zeroCrossFreq(y);
    assert.ok(Math.abs(f - 220) / 220 < 0.01, 'pitch ' + f.toFixed(2) + ' Hz');
    let maxStep = 0;
    for (let i = 0; i < y.length; i++) {
      assert.ok(Number.isFinite(y[i]));
      if (i) maxStep = Math.max(maxStep, Math.abs(y[i] - y[i - 1]));
    }
    // A clean 220 Hz sine at 0.5 moves at most 2π·220/44100·0.5 ≈ 0.0157 per sample.
    assert.ok(maxStep < 0.025, 'max step ' + maxStep.toFixed(4));
  });
}

// ---------------------------------------------------------------- syncTake

test('syncTake Match Voice: groove follows the singer, attack lands on beat 1', () => {
  const { x, starts } = pulses(92, 16, 0.3);
  const r = syncTake(x, SR, { mode: 'voice', bpm: 84, bars: 4 });
  assert.equal(r.bpm, 92);
  assert.equal(r.bars, 4);
  assert.equal(r.samples.length, Math.round(((4 * 4 * 60) / 92) * SR));
  const first = firstAbove(r.samples.subarray(0, SR), 0.05);
  assert.ok(first >= 0 && first < SR * 0.004, 'first attack at ' + ((first / SR) * 1000).toFixed(1) + 'ms');
  assert.ok(Math.abs(r.info.trimMs - (starts[0] / SR) * 1000) <= 2);
});

test('syncTake Lock to Beat: keeps the groove BPM, stretches pulses onto its beat grid', () => {
  const { x } = pulses(92, 16, 0.3);
  const r = syncTake(x, SR, { mode: 'lock', bpm: 84, bars: 4 });
  assert.equal(r.bpm, 84);
  assert.ok(Math.abs(r.info.ratio - 92 / 84) < 0.01, 'ratio ' + r.info.ratio);
  assert.equal(r.samples.length, Math.round(((4 * 4 * 60) / 84) * SR));
  // Every pulse should now start within 15ms of an 84 BPM beat.
  const beat = (60 / 84) * SR;
  for (let b = 1; b < 15; b++) {
    const s = Math.round(b * beat - 0.03 * SR);
    const hit = firstAbove(r.samples.subarray(s, s + Math.round(0.08 * SR)), 0.05);
    assert.ok(hit >= 0, 'beat ' + b + ' missing');
    const errMs = ((s + hit - b * beat) / SR) * 1000;
    assert.ok(Math.abs(errMs) < 15, 'beat ' + b + ' off by ' + errMs.toFixed(1) + 'ms');
  }
});

test('syncTake Lock to Beat: half-time singer is octave-folded, ratio stays in guardrail', () => {
  const { x } = pulses(60, 8, 0.2);
  const r = syncTake(x, SR, { mode: 'lock', bpm: 130, bars: 4 });
  assert.ok(r.info.ratio >= MIN_STRETCH && r.info.ratio <= MAX_STRETCH);
});

test('syncTake: timing nudge moves the take later / earlier by the set ms', () => {
  const { x } = pulses(96, 8, 0.25);
  const base = firstAbove(syncTake(x, SR, { mode: 'voice', bpm: 96, bars: 2 }).samples, 0.05);
  const later = firstAbove(syncTake(x, SR, { mode: 'voice', bpm: 96, bars: 2, nudgeMs: 40 }).samples, 0.05);
  assert.ok(Math.abs((later - base) / SR - 0.04) < 0.002);
  const clamped = syncTake(x, SR, { mode: 'voice', bpm: 96, bars: 2, nudgeMs: 500 });
  assert.equal(clamped.info.nudgeMs, 100);
});

test('syncTake never modifies the raw take', () => {
  const { x } = pulses(96, 8);
  const copy = Float32Array.from(x);
  syncTake(x, SR, { mode: 'lock', bpm: 110, bars: 4, nudgeMs: -30 });
  assert.deepEqual(x, copy);
});

test('syncReadout reads plainly', () => {
  assert.equal(syncReadout({ mode: 'voice', trimMs: 180, detectedBpm: 94, ratio: 1, nudgeMs: 0 }), 'Trimmed 180ms lead-in · Detected 94 BPM');
  assert.match(syncReadout({ mode: 'lock', trimMs: 20, detectedBpm: 90, ratio: 1.07, nudgeMs: -10 }), /stretch 1\.07× · nudge -10ms/);
});

// ---------------------------------------------------------------- engine wiring

function engineWithTake(x, mode) {
  const e = new SketchpadEngine();
  e.ctx = fakeCtx;
  e.syncMode = mode;
  const t = e.tracks[0];
  t.setRaw(x);
  t.sampleRate = SR;
  e.syncTrackIndex = 0;
  e._resync({ keepTempo: mode === 'lock' });
  return e;
}

test('engine: Beat Sync toggle is non-destructive (off restores the raw take exactly)', () => {
  const { x } = pulses(96, 16, 0.3);
  const e = engineWithTake(x, 'voice');
  const t = e.tracks[0];
  assert.equal(e.bpm, 96);
  assert.notEqual(t.samples, x);
  const rev = t.revision;
  e.setBeatSync(false);
  assert.equal(t.samples, x, 'raw buffer back in use');
  assert.ok(t.revision > rev, 'harmonizer sees a new revision');
  assert.equal(e.syncSummary().active, false);
  e.setBeatSync(true);
  assert.notEqual(t.samples, x);
  assert.equal(e.syncSummary().label, 'Synced · 96 BPM');
  assert.equal(t.rawSamples, x);
});

test('engine: Lock to Beat re-syncs on BPM change and on style change', () => {
  const { x } = pulses(96, 16, 0.3);
  const e = engineWithTake(x, 'lock');
  e.setBpm(100);
  assert.equal(e.bpm, 100);
  assert.equal(e.tracks[0].samples.length, Math.round(e.loopSeconds() * SR));
  assert.ok(Math.abs(e.tracks[0].syncInfo.ratio - 0.96) < 0.01);
  e.applyStyle('techno');
  assert.notEqual(e.bpm, 100, 'style tempo applied because the take is re-stretched');
  assert.equal(e.tracks[0].samples.length, Math.round(e.loopSeconds() * SR));
});

test('engine: changing BPM in Match Voice switches to Lock to Beat and re-fits', () => {
  const { x } = pulses(96, 16, 0.3);
  const e = engineWithTake(x, 'voice');
  e.setBpm(90);
  assert.equal(e.syncMode, 'lock');
  assert.equal(e.bpm, 90);
  assert.equal(e.tracks[0].samples.length, Math.round(e.loopSeconds() * SR));
});

test('engine: nudge + re-align', () => {
  const { x } = pulses(96, 8, 0.3);
  const e = engineWithTake(x, 'voice');
  e.setSyncNudge(-250);
  assert.equal(e.syncNudgeMs, -100);
  assert.equal(e.tracks[0].syncInfo.nudgeMs, -100);
  e.realignSync();
  assert.equal(e.syncNudgeMs, 0);
});

test('engine: full-mix export + harmonizer source use the synced vocal', () => {
  const { x } = pulses(96, 16, 0.3);
  const e = engineWithTake(x, 'lock');
  e.harmonizer = {
    enabled: true,
    source: 'track',
    trackIndex: 0,
    getVoiceConfigs: () => [],
    getDoublerConfig: () => ({ enabled: true }),
    harmony: { masterGain: { gain: { value: 0.6 } } },
    setSourceAudio() {},
    setInput() {},
  };
  const spec = e.mixSpec();
  assert.equal(spec.tracks[0].buffer, e.tracks[0].buffer);
  assert.deepEqual(Array.from(spec.tracks[0].buffer.getChannelData(0).subarray(0, 2000)), Array.from(e.tracks[0].samples.subarray(0, 2000)));
  assert.equal(spec.harmony.sourceSamples, e.tracks[0].samples);
  assert.notEqual(spec.harmony.sourceSamples, x);
  assert.equal(spec.durationSec, e.loopSeconds());
  e.setBeatSync(false);
  assert.equal(e.mixSpec().harmony.sourceSamples, x);
});

test('VocalTrack snapshot keeps the raw take alongside the synced one', () => {
  const t = new VocalTrack('Vox 1');
  const raw = new Float32Array([0.1, 0.2]);
  t.setRaw(raw);
  t.setSamples(fakeCtx, new Float32Array([0.2, 0.1]), SR);
  const j = t.toJSON();
  assert.equal(j.rawSamples, raw);
  t.clear();
  assert.equal(t.rawSamples, null);
});

// ---------------------------------------------------------------- UI + help

test('Stage 2 has the Beat Sync pill with Match Voice / Lock to Beat', () => {
  const html = buildShellHtml(new SketchpadEngine(), 'light', 'major');
  assert.match(html, /id="mz-sync"/);
  assert.match(html, /data-mz-sync="voice"[^>]*>Match Voice/);
  assert.match(html, /data-mz-sync="lock"[^>]*>Lock to Beat/);
  assert.match(html, /MrZesty v0\.5\.\d/);
});

test('Help explains Beat Sync in plain words', () => {
  const step = HELP_STEPS.find((s) => /Beat Sync/.test(s.title));
  assert.ok(step);
  assert.match(step.body, /Match Voice/);
  assert.match(step.body, /Lock to Beat/);
  assert.match(step.body, /Timing nudge/);
  assert.match(helpMarkdown(), /Beat Sync/);
});
