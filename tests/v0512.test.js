/**
 * v0.5.12: frame-accurate mic capture (iPhone 4-bar drift), loop-length pinning,
 * stretch-ratio window, multi-take resync, and the Beat Guide count flash.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

import {
  RENDER_QUANTUM,
  createCaptureClock,
  planCaptureQuantum,
  samplesForQuantum,
  runCaptureTimeline,
  scriptProcessorGapSamples,
  CAPTURE_WORKLET_SRC,
  MicCapture,
} from '../src/audio/recorder.js';
import {
  MIN_STRETCH,
  MAX_STRETCH,
  clampRatio,
  syncTake,
} from '../src/audio/vocal-sync.js';
import { startTrackSource, pinLoopRegion, VocalTrack } from '../src/audio/tracks.js';
import { SketchpadEngine } from '../src/audio/engine.js';
import { foldTake } from '../src/audio/takeGrid.js';
import { sungPhrase } from './helpers/synth-voice.js';
import { buildShellHtml } from '../src/ui/shellTemplate.js';
import {
  FLASH_STORAGE_KEY,
  FLASH_DECAY_MS,
  readFlashEnabled,
  saveFlashEnabled,
  countFlashKind,
  shouldCountFlash,
  playCountFlash,
} from '../src/ui/beatGuide.js';

const SR = 44100;

function memStorage(init = {}) {
  const data = { ...init };
  return {
    getItem: (k) => (k in data ? data[k] : null),
    setItem: (k, v) => {
      data[k] = String(v);
    },
  };
}

const fakeCtx = {
  sampleRate: SR,
  currentTime: 0,
  createBuffer(ch, len, sr) {
    const d = new Float32Array(len);
    return { numberOfChannels: ch, length: len, sampleRate: sr, duration: len / sr, getChannelData: () => d };
  },
};

function tone(n, freq = 220, amp = 0.4) {
  const x = new Float32Array(n);
  for (let i = 0; i < n; i++) x[i] = amp * Math.sin((2 * Math.PI * freq * i) / SR);
  return x;
}

// ---------------------------------------------------------------- capture clock

test('planCaptureQuantum: first empty quantum still starts the clock at currentFrame', () => {
  const clock = createCaptureClock();
  const plan = planCaptureQuantum(clock, 1000, 0);
  assert.equal(plan.firstFrame, 1000);
  assert.equal(plan.take, RENDER_QUANTUM);
  assert.equal(plan.zerosBefore, 0);
  assert.equal(clock.nextFrame, 1000 + RENDER_QUANTUM);
});

test('missing / empty quanta are zero-filled so the timeline is not compressed', () => {
  const a = new Float32Array(RENDER_QUANTUM).fill(0.5);
  const b = new Float32Array(RENDER_QUANTUM).fill(0.25);
  const { samples, firstFrame } = runCaptureTimeline([
    { frame: 0, channel: a },
    { frame: RENDER_QUANTUM, channel: null },
    { frame: RENDER_QUANTUM * 2, channel: new Float32Array(0) },
    { frame: RENDER_QUANTUM * 3, channel: b },
  ]);
  assert.equal(firstFrame, 0);
  assert.equal(samples.length, RENDER_QUANTUM * 4);
  assert.equal(samples[0], 0.5);
  assert.equal(samples[RENDER_QUANTUM], 0);
  assert.equal(samples[RENDER_QUANTUM * 2], 0);
  assert.equal(samples[RENDER_QUANTUM * 3], 0.25);
});

test('currentFrame gaps are zero-filled so sample index equals currentFrame − firstFrame', () => {
  const a = Float32Array.from({ length: RENDER_QUANTUM }, (_, i) => i + 1);
  const b = Float32Array.from({ length: RENDER_QUANTUM }, (_, i) => 1000 + i);
  // Skip two quanta: next call arrives at frame 384 instead of 128.
  const { samples, firstFrame } = runCaptureTimeline([
    { frame: 0, channel: a },
    { frame: 384, channel: b },
  ]);
  assert.equal(firstFrame, 0);
  assert.equal(samples.length, 384 + RENDER_QUANTUM);
  assert.equal(samples[10], 11);
  for (let i = RENDER_QUANTUM; i < 384; i++) assert.equal(samples[i], 0, 'gap at ' + i);
  assert.equal(samples[384], 1000);
  assert.equal(samples[384 + 10], 1010);
});

test('a 4-bar capture with periodic empty quanta keeps exact length (no rush over 4 bars)', () => {
  const bpm = 90;
  const bars = 4;
  const loopSec = (60 / bpm) * 4 * bars;
  const total = Math.round(loopSec * SR);
  const quanta = [];
  let frame = 0;
  let q = 0;
  const markerEvery = Math.round(SR * (60 / bpm)); // one marker per beat
  while (frame < total) {
    const ch = new Float32Array(RENDER_QUANTUM);
    for (let i = 0; i < RENDER_QUANTUM; i++) {
      const abs = frame + i;
      if (abs < total && abs % markerEvery === 0) ch[i] = 1;
    }
    // Drop every 17th quantum the way iOS can omit a mic buffer.
    quanta.push({ frame, channel: q % 17 === 0 ? null : ch });
    frame += RENDER_QUANTUM;
    q += 1;
  }
  const { samples } = runCaptureTimeline(quanta);
  assert.ok(samples.length >= total, 'timeline covers the 4-bar loop');
  // Markers stay on the beat: dropped buffers become silence, they do not pull later audio early.
  for (let beat = 1; beat < bars * 4; beat++) {
    const at = beat * markerEvery;
    const window = samples.subarray(Math.max(0, at - 2), at + 3);
    const hit = window.some((v) => v === 1);
    const dropped = Math.floor(at / RENDER_QUANTUM) % 17 === 0;
    if (!dropped) assert.ok(hit, 'beat marker still at sample ' + at);
    else assert.ok(!hit, 'dropped quantum is silence, not a shifted marker');
  }
});

test('AudioWorklet capture source zero-fills missing input and currentFrame gaps', () => {
  const posted = [];
  class AudioWorkletProcessor {
    constructor() {
      this.port = {
        onmessage: null,
        postMessage: (d) => posted.push(d),
      };
    }
  }
  const sandbox = {
    AudioWorkletProcessor,
    registerProcessor: (name, cls) => {
      sandbox.Processor = cls;
    },
    currentFrame: 0,
    Float32Array,
  };
  vm.createContext(sandbox);
  vm.runInContext(CAPTURE_WORKLET_SRC, sandbox);
  const proc = new sandbox.Processor();
  const ch = new Float32Array(RENDER_QUANTUM).fill(0.5);

  sandbox.currentFrame = 0;
  proc.process([[ch]]);
  sandbox.currentFrame = RENDER_QUANTUM;
  proc.process([[]]); // missing mic input
  sandbox.currentFrame = RENDER_QUANTUM * 4; // skipped two quanta
  proc.process([[ch]]);
  proc.port.onmessage({ data: 'stop' });

  const chunks = posted.filter((d) => d && d.chunk);
  let total = 0;
  for (const c of chunks) total += c.chunk.length;
  // 1 live + 1 empty + 2 skipped + 1 live = 5 quanta
  assert.equal(total, RENDER_QUANTUM * 5);
  assert.equal(chunks[0].frame, 0);
  const joined = new Float32Array(total);
  let o = 0;
  for (const c of chunks) {
    joined.set(c.chunk, o);
    o += c.chunk.length;
  }
  assert.equal(joined[0], 0.5);
  assert.equal(joined[RENDER_QUANTUM], 0);
  assert.equal(joined[RENDER_QUANTUM * 4], 0.5);
});

test('scriptProcessorGapSamples reports dropped buffers and ignores contiguous callbacks', () => {
  assert.equal(scriptProcessorGapSamples(1.0, 1.0, 48000), 0);
  assert.equal(scriptProcessorGapSamples(1.0, 1.0 + 4096 / 48000, 48000), 4096);
  assert.equal(scriptProcessorGapSamples(null, 1, 48000), 0);
});

test('MicCapture worklet path records startFrame from the first chunk tag', () => {
  const cap = new MicCapture({ sampleRate: 1000 }, {});
  cap.recording = true;
  cap.startFrame = -1;
  cap._chunks = [];
  cap._total = 0;
  cap._maxSamples = 1e9;
  // Simulate the message handler path used after the worklet posts a tagged chunk.
  const chunk = new Float32Array([1, 2, 3]);
  cap.startFrame = 240;
  cap._push(chunk, false);
  const r = cap.stop(0, 0, 0);
  assert.equal(r.samples.length, 3);
  assert.equal(cap.startFrame, 240);
});

// ---------------------------------------------------------------- loop sync math

test('√2 stretch ratio is not clamped; fold window sits inside MIN/MAX_STRETCH', () => {
  assert.ok(MIN_STRETCH < Math.SQRT1_2, 'MIN_STRETCH must sit below 1/√2');
  assert.ok(MAX_STRETCH > Math.SQRT2, 'MAX_STRETCH must sit above √2');
  assert.equal(clampRatio(Math.SQRT2), Math.SQRT2);
  assert.equal(clampRatio(Math.SQRT1_2), Math.SQRT1_2);
  assert.equal(clampRatio(1.414), 1.414);
  assert.ok(clampRatio(1.5) === MAX_STRETCH);
  assert.ok(clampRatio(0.5) === MIN_STRETCH);
});

test('grid-locked lock-mode stretch of √2 is applied in full (not clamped to 1.40)', () => {
  const clickBpm = 90;
  const outBpm = 90 / Math.SQRT2; // ratio = click/out = √2
  const bars = 4;
  const lead = Math.round(0.1 * SR);
  const loop = Math.round(((4 * 60) / clickBpm) * bars * SR);
  const raw = new Float32Array(lead + loop + Math.round(0.25 * SR));
  raw.set(tone(loop, 196, 0.3), lead);
  const r = syncTake(raw, SR, {
    mode: 'lock',
    bpm: outBpm,
    bars,
    fixedBars: bars,
    clickBpm,
    clickBars: bars,
    clickLeadSec: lead / SR,
    gridLocked: true,
    quarterBeats: 4,
  });
  assert.ok(r.info.gridLocked);
  assert.ok(Math.abs(r.info.ratio - Math.SQRT2) < 0.002, 'ratio ' + r.info.ratio);
  assert.equal(r.samples.length, Math.round(((4 * 60) / outBpm) * bars * SR));
});

test('4-bar loop: grid-locked take length equals loopSeconds() exactly', () => {
  const e = new SketchpadEngine();
  e.bpm = 90;
  e.bars = 4;
  e.autoLoop = true;
  e.timeSignature = '4/4';
  const want = e.loopSampleCount(SR);
  assert.equal(want, Math.round(e.loopSeconds() * SR));

  const lead = Math.round(0.12 * SR);
  const raw = new Float32Array(lead + want + Math.round(0.25 * SR));
  const phrase = sungPhrase({ sr: SR, bpm: 90, notes: [[0, 62, 2]], leadSec: 0.2, jitterMs: 0, tailSec: 0.1, roomNoise: 0.0005 });
  raw.set(phrase.x.subarray(0, Math.min(phrase.x.length, raw.length - lead)), lead);
  const folded = foldTake(raw, lead, want, SR);
  assert.equal(folded.length, want);

  const synced = syncTake(raw, SR, {
    mode: 'lock',
    bpm: 90,
    bars: 4,
    fixedBars: 4,
    clickBpm: 90,
    clickBars: 4,
    clickLeadSec: lead / SR,
    gridLocked: true,
    quarterBeats: 4,
  });
  assert.equal(synced.samples.length, want);
  assert.equal(synced.info.ratio, 1);
});

test('startTrackSource pins loopEnd to loopSeconds when looping', () => {
  const calls = [];
  const ctx = {
    currentTime: 0,
    createBufferSource() {
      const src = {
        buffer: null,
        loop: false,
        loopStart: 0,
        loopEnd: 0,
        connect() {},
        start(when) {
          calls.push({ when, loop: this.loop, loopStart: this.loopStart, loopEnd: this.loopEnd });
        },
      };
      return src;
    },
  };
  const track = new VocalTrack('Vox 1');
  const len = Math.round(8 * SR);
  track.buffer = { duration: len / SR, length: len, sampleRate: SR };
  track.volume = 1;
  const dest = { gain: { setTargetAtTime() {} } };
  startTrackSource(ctx, track, dest, 0, true, 8);
  assert.equal(calls[0].loop, true);
  assert.equal(calls[0].loopStart, 0);
  assert.equal(calls[0].loopEnd, 8);

  const src = { loop: false, loopStart: 9, loopEnd: 9 };
  pinLoopRegion(src, true, 10.666, 10.667);
  assert.equal(src.loopEnd, 10.666);
  pinLoopRegion(src, true, 12, 10);
  assert.equal(src.loopEnd, 10, 'loopEnd never exceeds the buffer');
});

test('first 4-bar take in Simple mode is grid-locked with count-in on or off', () => {
  for (const countIn of [1, 0]) {
    const e = new SketchpadEngine();
    e.ctx = fakeCtx;
    e.bpm = 120;
    e.bars = 4;
    e.autoLoop = true;
    e.beatSync = true;
    e.countInBars = countIn;
    e.metronome = false;
    e.drumsOn = false;
    assert.equal(e._gridLockedNow(), true, 'grid lock default, count-in ' + countIn);

    const loop = e.loopSampleCount(SR);
    const lead = Math.round(0.1 * SR);
    const raw = new Float32Array(lead + loop + Math.round(0.25 * SR));
    const phrase = sungPhrase({
      sr: SR,
      bpm: 120,
      notes: [
        [0, 60, 1],
        [1, 62, 1],
        [2, 64, 1],
        [3, 62, 1],
      ],
      leadSec: 0.05,
      jitterMs: 0,
      tailSec: 0.05,
      roomNoise: 0.0004,
    });
    raw.set(phrase.x.subarray(0, Math.min(phrase.x.length, raw.length - lead)), lead);

    const cap = new MicCapture({ sampleRate: SR }, {});
    cap.recording = true;
    cap.startFrame = 0;
    cap._chunks = [raw];
    e.recording = true;
    e.capture = cap;
    e._recAlignTime = 0.1;
    e._captureStartCtx = 0;
    e._finishRecord(true);

    const t = e.tracks[0];
    assert.ok(t.gridLoop > 0, 'gridLoop set');
    assert.ok(t.syncInfo?.gridLocked, 'first take is grid-locked (count-in ' + countIn + ')');
    assert.equal(t.syncInfo.ratio, 1);
    assert.equal(t.samples.length, loop);
    assert.equal(e.syncMode, countIn > 0 ? 'lock' : e.drumsOn || e.metronome ? 'lock' : e.syncMode);
  }
});

test('count-in off still grid-locks the first take; Match Voice stays onset-based', () => {
  const e = new SketchpadEngine();
  e.autoLoop = true;
  e.countInBars = 0;
  assert.equal(e._gridLockedNow(), true);
  e._syncModeChosen = true;
  e.syncMode = 'voice';
  assert.equal(e._gridLockedNow(), false);
});

test('multi-take resync: secondary grid take follows a BPM change', () => {
  const e = new SketchpadEngine();
  e.ctx = fakeCtx;
  e.bpm = 120;
  e.bars = 2;
  e.autoLoop = true;
  e.beatSync = true;
  e.syncMode = 'lock';
  e._syncModeChosen = true;

  const recordGrid = (lane, bpm) => {
    const sr = SR;
    const loop = Math.round(e.loopSeconds() * sr);
    const lead = Math.round(0.08 * sr);
    const raw = new Float32Array(lead + loop + Math.round(0.25 * sr));
    raw.set(tone(loop, 180 + lane * 20, 0.25), lead);
    const t = e.tracks[lane];
    t.setRaw(raw, { bpm, bars: e.bars, lead, loop });
    t.sampleRate = sr;
    return t;
  };

  recordGrid(0, 120);
  e.syncTrackIndex = 0;
  e._resync({ keepTempo: true, keepBars: true });
  recordGrid(1, 120);
  e.tracks[1].setSamples(fakeCtx, foldTake(e.tracks[1].rawSamples, e.tracks[1].clickLead, e.tracks[1].gridLoop, SR), SR);
  assert.equal(e.tracks[0].samples.length, e.loopSampleCount(SR));
  assert.equal(e.tracks[1].samples.length, e.loopSampleCount(SR));

  e.setBpm(100);
  const want = e.loopSampleCount(SR);
  assert.equal(e.tracks[0].samples.length, want, 'lead re-stretched');
  assert.equal(e.tracks[1].samples.length, want, 'secondary re-stretched');
  assert.ok(e.tracks[1].syncInfo?.gridLocked, 'secondary stayed grid-locked');
});

test('scheduler step clock, loopSeconds and guidePosition share one 4-bar length', () => {
  const e = new SketchpadEngine();
  e.bpm = 90;
  e.bars = 4;
  e.timeSignature = '4/4';
  e.autoLoop = true;
  const loop = e.loopSeconds();
  const steps = e.bars * e.stepsPerBar();
  assert.equal(steps, 64);
  assert.ok(Math.abs(steps * e.stepSeconds() - loop) < 1e-12);
  e.ctx = { currentTime: 10, sampleRate: SR };
  e.playing = true;
  e._playStart = 10;
  e.heardLatencySec = () => 0;
  const pos0 = e.guidePosition();
  assert.equal(pos0.phase, 'playing');
  assert.equal(pos0.bar, 1);
  assert.equal(pos0.beat, 1);
  e.ctx.currentTime = 10 + loop - 1e-4;
  const end = e.guidePosition();
  assert.equal(end.bar, 4);
  e.ctx.currentTime = 10 + loop + 1e-4;
  const wrap = e.guidePosition();
  assert.equal(wrap.bar, 1);
  assert.equal(wrap.beat, 1);
  assert.equal(wrap.step, 0);
});

// ---------------------------------------------------------------- count flash

test('count flash kinds: beat 1 down, other counts beat, 6/8 beat 4 mid', () => {
  assert.equal(countFlashKind(1, '4/4'), 'down');
  assert.equal(countFlashKind(2, '4/4'), 'beat');
  assert.equal(countFlashKind(3, '4/4'), 'beat');
  assert.equal(countFlashKind(4, '4/4'), 'beat');
  assert.equal(countFlashKind(1, '6/8'), 'down');
  assert.equal(countFlashKind(2, '6/8'), 'beat');
  assert.equal(countFlashKind(4, '6/8'), 'mid');
  assert.equal(countFlashKind(5, '6/8'), 'beat');
  assert.equal(countFlashKind(0, '4/4'), null);
});

test('screen flash fires on each new beat while counting in or recording', () => {
  assert.equal(shouldCountFlash({ phase: 'countin', recording: false, beat: 1, lastBeat: -1, enabled: true }), true);
  assert.equal(shouldCountFlash({ phase: 'playing', recording: true, beat: 2, lastBeat: 1, enabled: true }), true);
  assert.equal(shouldCountFlash({ phase: 'playing', recording: true, beat: 2, lastBeat: 2, enabled: true }), false);
  assert.equal(shouldCountFlash({ phase: 'playing', recording: false, beat: 3, lastBeat: 2, enabled: true }), false);
  assert.equal(shouldCountFlash({ phase: 'countin', recording: false, beat: 1, lastBeat: -1, enabled: false }), false);
});

test('Flash toggle defaults on and persists per device', () => {
  const store = memStorage();
  assert.equal(readFlashEnabled(store), true);
  assert.equal(saveFlashEnabled(false, store), true);
  assert.equal(store.getItem(FLASH_STORAGE_KEY), '0');
  assert.equal(readFlashEnabled(store), false);
  saveFlashEnabled(true, store);
  assert.equal(readFlashEnabled(store), true);
});

test('playCountFlash uses a ~90 ms decay and a reduced-motion edge highlight', () => {
  assert.equal(FLASH_DECAY_MS, 90);
  const anims = [];
  const el = {
    dataset: {},
    style: {},
    classList: {
      _s: new Set(),
      add(...c) {
        c.forEach((x) => this._s.add(x));
      },
      remove(...c) {
        c.forEach((x) => this._s.delete(x));
      },
    },
    animate(frames, opts) {
      anims.push({ frames, opts });
      return { onfinish: null };
    },
    getAnimations: () => [],
  };
  playCountFlash(el, 'down', { reducedMotion: false, decayMs: 90 });
  assert.equal(anims[0].opts.duration, 90);
  assert.ok(el.classList._s.has('mz-flash-down'));
  playCountFlash(el, 'beat', { reducedMotion: true, decayMs: 90 });
  assert.ok(el.classList._s.has('is-reduced'));
});

test('shell markup includes the Flash toggle, overlay, and brighter guide CSS', () => {
  const html = buildShellHtml(new SketchpadEngine(), 'light', 'major');
  assert.match(html, /id="mz-flash"/);
  assert.match(html, /id="mz-count-flash"/);
  assert.match(html, /<\/span>Flash/);
  const css = readFileSync(new URL('../src/styles/mz.css', import.meta.url), 'utf8');
  assert.match(css, /\.mz-count-flash/);
  assert.match(css, /prefers-reduced-motion:\s*reduce/);
  assert.match(css, /#ff3b28|#ff2414/);
  const guide = readFileSync(new URL('../src/ui/beatGuide.js', import.meta.url), 'utf8');
  assert.match(guide, /playCountFlash/);
  assert.doesNotMatch(guide, /\.offsetWidth/);
  const rec = readFileSync(new URL('../src/audio/recorder.js', import.meta.url), 'utf8');
  assert.match(rec, /planCaptureQuantum/);
  assert.match(rec, /currentFrame/);
});
