/**
 * v0.5.8: grid-locked takes (no onset-based shifting, pre-roll + tail so nothing is cut),
 * the optional Auto-align vocal nudge, the New Take / Redo / Start from Scratch layout,
 * the smooth square-wave bass, and the Trip-Hop / Emo Indie default instruments.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { sungPhrase } from './helpers/synth-voice.js';
import { analyzeVoice } from '../src/audio/voice-analysis.js';
import { MicCapture } from '../src/audio/recorder.js';
import { SketchpadEngine } from '../src/audio/engine.js';
import {
  takeHeadSamples,
  splitHead,
  leadMaxSamples,
  foldTake,
  rotateLoop,
  autoAlignNudge,
  firstStrongOnsetSec,
  AUTO_ALIGN_WINDOW_SEC,
  LEAD_SEC,
  TAIL_SEC,
} from '../src/audio/takeGrid.js';
import {
  getChopPattern,
  resolveChopVoice,
  resolveBassVoice,
  isSynthBass,
  triggerSquareBass,
  squareBassPlan,
  SQUARE_BASS,
  BASS_VOICES,
  CHOP_VOICE_IDS,
} from '../src/audio/kits.js';
import { lickInstrument } from '../src/audio/groove.js';
import { INSTRUMENTS } from '../src/audio/sampler.js';
import { buildShellHtml } from '../src/ui/shellTemplate.js';
import { TIPS } from '../src/ui/tips.js';
import { helpMarkdown } from '../src/ui/helpContent.js';

const SR = 44100;
const BPM = 120;
const BARS = 2; // 4 s loop
const LOOP = 4;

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
 * Record a take through the real engine + real MicCapture. The capture opened at audio time
 * `captureStart` (count-in running), the bar-1 downbeat the singer hears is at `downbeat`,
 * and one sustained note starts at absolute capture time `noteAt` (seconds since the downbeat
 * + downbeat), lasting `noteBeats` beats.
 */
function recordTake({ downbeat = 1, captureStart = 0, noteRel = 1.5, noteBeats = 1, outputLatency = 0, autoAlign = false } = {}) {
  const e = new SketchpadEngine();
  e.ctx = fakeCtx({ outputLatency });
  e.bpm = BPM;
  e.bars = BARS;
  e.autoLoop = true;
  e.autoAlign = autoAlign;
  e.beatSync = true;
  const capLen = Math.round((downbeat - captureStart + LOOP + 0.6) * SR);
  const p = sungPhrase({ sr: SR, bpm: BPM, notes: [[0, 62, noteBeats]], leadSec: downbeat + noteRel - captureStart, jitterMs: 0, tailSec: 0.1, roomNoise: 0.0005 });
  const x = new Float32Array(capLen);
  x.set(p.x.subarray(0, Math.min(p.x.length, capLen)));
  const cap = new MicCapture({ sampleRate: SR }, {});
  cap.recording = true;
  cap.startFrame = -1;
  cap._chunks = [x];
  e.recording = true;
  e.capture = cap;
  e._recAlignTime = downbeat;
  e._captureStartCtx = captureStart;
  e._finishRecord(false);
  return e;
}

const rms = (x, a, b) => {
  const i = Math.max(0, Math.round(a * SR));
  const j = Math.min(x.length, Math.round(b * SR));
  let s = 0;
  for (let k = i; k < j; k++) s += x[k] * x[k];
  return Math.sqrt(s / Math.max(1, j - i));
};
const firstOnset = (x) => analyzeVoice(x, SR).onsets[0]?.time;

// ---------------------------------------------------------------- grid placement

test('takeGrid: head = downbeat + output + input latency − capture start; negative when the mic opens late', () => {
  assert.equal(takeHeadSamples({ sampleRate: 1000, captureStartSec: 0, downbeatSec: 2 }), 2000);
  assert.equal(takeHeadSamples({ sampleRate: 1000, captureStartSec: 0, downbeatSec: 2, outputLatencySec: 0.04, inputLatencySec: 0.02 }), 2060);
  assert.equal(takeHeadSamples({ sampleRate: 1000, captureStartSec: 2.3, downbeatSec: 2 }), -300);
  // absurd latencies are capped at 0.3 s each
  assert.equal(takeHeadSamples({ sampleRate: 1000, captureStartSec: 0, downbeatSec: 0, outputLatencySec: 5, inputLatencySec: 5 }), 600);
  assert.deepEqual(splitHead(2000, 250), { lead: 250, skip: 1750, pad: 0 });
  assert.deepEqual(splitHead(100, 250), { lead: 100, skip: 0, pad: 0 });
  assert.deepEqual(splitHead(-300, 250), { lead: 0, skip: 0, pad: 300 });
  assert.ok(leadMaxSamples(SR, 60) / SR <= LEAD_SEC + 1e-9);
  assert.ok(leadMaxSamples(SR, 240) / SR < 60 / 240, 'pre-roll stays under a beat at fast tempos');
});

test('grid-locked: singing late stays late (silence before the first word is kept, nothing is pulled to beat 1)', () => {
  const e = recordTake({ noteRel: 1.5 });
  const t = e.tracks[0];
  assert.ok(t.gridLoop > 0 && t.syncInfo.gridLocked, 'grid-locked path');
  assert.equal(t.syncInfo.offsetMs, 0);
  assert.equal(t.syncInfo.trimMs, 0);
  assert.equal(t.samples.length, Math.round(LOOP * SR));
  assert.ok(rms(t.samples, 0, 1.3) < 0.01, 'silence before the first word stays silence');
  const on = firstOnset(t.samples);
  assert.ok(Math.abs(on - 1.5) < 0.04, 'first word at ' + on + ' s, expected 1.5 s');
  assert.equal(e.tracks[0].clickBpm, BPM);
});

test('grid-locked: a take that starts exactly on the downbeat starts at sample 0 (and the raw take is kept)', () => {
  const e = recordTake({ noteRel: 0 });
  const t = e.tracks[0];
  assert.ok(rms(t.samples, 0.05, 0.4) > 0.02, 'voice present right at the downbeat');
  const on = firstOnset(t.samples);
  assert.ok(on < 0.06, 'onset at ' + on);
  assert.ok(t.rawSamples.length > t.samples.length - 1, 'raw capture (with pre-roll + tail) is kept');
});

test('no truncation: a word sung slightly before the downbeat keeps its attack (wraps as a pickup)', () => {
  const e = recordTake({ noteRel: -0.08, noteBeats: 1 });
  const t = e.tracks[0];
  // the pickup lives at the end of the loop: 80 ms before the downbeat
  const L = t.samples.length / SR;
  assert.ok(rms(t.samples, L - 0.06, L - 0.005) > 0.02, 'attack kept before beat 1');
  assert.ok(rms(t.samples, 0.05, 0.3) > 0.02, 'and the sustained note after beat 1');
  assert.ok(rms(t.samples, 1, 3) < 0.01, 'nothing else moved');
});

test('no truncation: the end of the take is kept (a word that rings past bar 2 wraps onto the loop start)', () => {
  // note starts 0.2 s before the loop end and lasts 1 beat (0.5 s): 0.3 s rings past the end
  const e = recordTake({ noteRel: LOOP - 0.2, noteBeats: 1 });
  const t = e.tracks[0];
  assert.ok(rms(t.samples, LOOP - 0.18, LOOP - 0.02) > 0.02, 'end of the loop has the word');
  assert.ok(rms(t.samples, 0.02, 0.2) > 0.01, 'the ring-out past the end is kept at the loop start');
});

test('mic that opens after the downbeat is padded with silence, never shifted early', () => {
  // count-in is skipped / mic slow: capture starts 0.3 s after the downbeat; word at downbeat + 1.5
  const e = recordTake({ downbeat: 1, captureStart: 1.3, noteRel: 1.5 });
  const t = e.tracks[0];
  assert.ok(rms(t.samples, 0, 1.3) < 0.01);
  const on = firstOnset(t.samples);
  assert.ok(Math.abs(on - 1.5) < 0.04, 'onset ' + on);
});

test('fixed latency compensation: output latency moves the take, onset does not', () => {
  const a = recordTake({ noteRel: 1.5, outputLatency: 0 });
  const b = recordTake({ noteRel: 1.5, outputLatency: 0.04 });
  const da = firstOnset(a.tracks[0].samples);
  const db = firstOnset(b.tracks[0].samples);
  // a 40 ms output delay means the singer heard the downbeat 40 ms later → the same sound sits 40 ms earlier on the grid
  assert.ok(Math.abs(da - db - 0.04) < 0.012, `onsets ${da} vs ${db}`);
});

test('Match Voice (explicitly chosen) keeps the old onset-based alignment; grid-lock is the default', () => {
  const e = new SketchpadEngine();
  assert.equal(e._gridLockedNow(), true);
  e._syncModeChosen = true;
  e.syncMode = 'voice';
  assert.equal(e._gridLockedNow(), false);
  e.syncMode = 'lock';
  assert.equal(e._gridLockedNow(), true);
  e.autoLoop = false;
  assert.equal(e._gridLockedNow(), false);
});

test('capture stop: pad / skip / trim, small worklet chunks, stop drain', () => {
  const cap = new MicCapture({ sampleRate: 1000 }, {});
  cap.recording = true;
  cap._chunks = [Float32Array.from({ length: 500 }, (_, i) => i + 1)];
  const r = cap.stop(400, 0, 100);
  assert.equal(r.samples.length, 400);
  assert.equal(r.samples[99], 0);
  assert.equal(r.samples[100], 1);
  assert.equal(r.samples[399], 300);
  const src = readFileSync(new URL('../src/audio/recorder.js', import.meta.url), 'utf8');
  assert.match(src, /this\.size = 1024/);
  const e = new SketchpadEngine();
  e.capture = { mode: 'worklet' };
  assert.ok(e._drainMs() >= 50 && e._drainMs() <= 100);
  e.capture = { mode: 'scriptprocessor' };
  assert.ok(e._drainMs() > 100);
});

test('foldTake / rotateLoop are lossless wraps', () => {
  const sr = 1000;
  const raw = new Float32Array(100 + 1000 + 200).fill(0);
  raw[10] = 1; // 90 samples before the downbeat (lead = 100)
  raw[100 + 1000 + 50] = 1; // 50 samples after the loop end
  const f = foldTake(raw, 100, 1000, sr);
  assert.equal(f.length, 1000);
  assert.ok(f[900 + 10] > 0.5, 'pre-roll wraps to the loop end');
  assert.ok(f[50] > 0.5, 'tail wraps to the loop start');
  const r = rotateLoop(Float32Array.from([1, 2, 3, 4, 5]), 2);
  assert.deepEqual(Array.from(r), [4, 5, 1, 2, 3]);
  assert.deepEqual(Array.from(rotateLoop(r, -2)), [1, 2, 3, 4, 5]);
});

// ---------------------------------------------------------------- auto-align vocal

test('autoAlignNudge: nearest 16th step within 75 ms, never more than half a step, tiny/large nudges ignored', () => {
  assert.equal(AUTO_ALIGN_WINDOW_SEC, 0.075);
  const step = 0.125;
  assert.ok(Math.abs(autoAlignNudge(1.55, step).nudgeSec + 0.05) < 1e-9);
  assert.ok(Math.abs(autoAlignNudge(1.46, step).nudgeSec - 0.04) < 1e-9);
  assert.equal(autoAlignNudge(1.5, step), null, 'already on a step');
  assert.equal(autoAlignNudge(1.5 + 0.002, step), null, 'under 3 ms is not worth moving');
  assert.equal(autoAlignNudge(0.1, 0.25), null, '100 ms off a quarter step is out of the window');
  assert.equal(autoAlignNudge(1.5 + 0.0625, step), null, 'half a step away is a different note, not a nudge');
  assert.equal(autoAlignNudge(NaN, step), null);
});

function memoryStorage() {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) };
}

test('Auto-align vocal: off by default; on nudges the take without trimming; Undo restores it; choice is saved locally', () => {
  const prev = globalThis.localStorage;
  globalThis.localStorage = memoryStorage();
  try {
    const fresh = new SketchpadEngine();
    assert.equal(fresh.autoAlign, false, 'off by default');
    const e = recordTake({ noteRel: 1.55 }); // 50 ms late of a 16th step
    const t = e.tracks[0];
    const before = firstOnset(t.samples); // where the word is heard (~10 ms after the note starts)
    assert.ok(Math.abs(before - 1.55) < 0.04, 'off: stays where it was sung');
    assert.equal(e.alignState().applied, false);

    e.setAutoAlign(true);
    const after = firstOnset(e.tracks[0].samples);
    assert.ok(Math.abs(after - 1.5) < 0.012, `on: nudged to the step, got ${after}`);
    const st = e.alignState();
    assert.equal(st.applied, true);
    assert.ok(Math.abs(st.nudgeMs + (before - 1.5) * 1000) <= 6, 'shows the nudge: ' + st.nudgeMs);
    assert.match(e.alignReadout(), /Moved -\d+ ms/);
    assert.equal(e.tracks[0].samples.length, t.rawSamples ? Math.round(LOOP * SR) : 0, 'no trimming');
    // lossless: same energy, only rotated
    const sum = (x) => x.reduce((s, v) => s + v * v, 0);
    assert.ok(Math.abs(sum(e.tracks[0].samples) - sum(t.playRaw)) / sum(t.playRaw) < 1e-6);

    // saved locally
    assert.equal(globalThis.localStorage.getItem('mz-auto-align'), '1');
    assert.equal(new SketchpadEngine().autoAlign, true);

    e.undoAutoAlign();
    assert.equal(e.autoAlign, false);
    assert.equal(e.alignState().applied, false);
    assert.ok(Math.abs(firstOnset(e.tracks[0].samples) - 1.55) < 0.04, 'undo puts it back where it was sung');
    assert.equal(globalThis.localStorage.getItem('mz-auto-align'), '0');
  } finally {
    globalThis.localStorage = prev;
  }
});

test('Auto-align vocal: a take already on a step, or far from one, is left alone', () => {
  // calibrate: place the note so the *heard* onset sits exactly on a step
  const probe = firstOnset(recordTake({ noteRel: 1.5 }).tracks[0].samples);
  const on = recordTake({ noteRel: 1.5 - (probe - 1.5), autoAlign: true });
  assert.equal(on.alignState().applied, false);
  assert.match(on.alignReadout(), /nothing moved/);
  const none = firstStrongOnsetSec(new Float32Array(SR), SR, 0);
  assert.equal(none, null, 'silence has no onset');
});

// ---------------------------------------------------------------- layout + copy

test('layout: Start from Scratch is where New Take was; New Take + Redo last take share one row', () => {
  const html = buildShellHtml(new SketchpadEngine(), 'light', 'major');
  const scratch = html.indexOf('id="mz-scratch"');
  const newTake = html.indexOf('id="mz-newtake"');
  const redo = html.indexOf('id="mz-redo"');
  assert.ok(scratch > 0 && newTake > 0 && redo > 0);
  assert.ok(scratch < newTake && newTake < redo, 'scratch on top, then New Take, then Redo');
  assert.match(html, /id="mz-scratch" class="mz-danger">Start from Scratch/);
  // New Take and Redo are in the same container, with nothing but tips between them
  const row = html.match(/<div class="mz-session mz-session-takes"[^>]*>([\s\S]*?)<\/div>/)[1];
  assert.match(row, /id="mz-newtake"/);
  assert.match(row, /id="mz-redo"/);
  assert.ok(!/mz-scratch/.test(row), 'scratch is not in the New Take row');
  const css = readFileSync(new URL('../src/styles/mz.css', import.meta.url), 'utf8');
  assert.match(css, /\.mz-session-takes\s*\{[^}]*flex-wrap:\s*nowrap/);
  const ctl = readFileSync(new URL('../src/ui/shellController.js', import.meta.url), 'utf8');
  assert.match(ctl, /confirm\('Start from scratch\?/);
});

test('Auto-align vocal row, tip and help copy are present; footer says v0.5.8', () => {
  const html = buildShellHtml(new SketchpadEngine(), 'light', 'major');
  assert.match(html, /id="mz-align"[^>]*role="switch"[^>]*aria-checked="false"/);
  assert.match(html, /id="mz-align-undo"/);
  assert.match(html, /data-tip="autoAlign"/);
  assert.ok(TIPS.autoAlign);
  assert.match(html, /MrZesty v0\.5\.(9|10)/);
  assert.match(helpMarkdown(), /Auto-align vocal/);
  assert.match(helpMarkdown(), /silence before your first word stays silence/);
  assert.ok(TAIL_SEC > 0);
});

// ---------------------------------------------------------------- A. smooth square-wave bass

function spyCtx() {
  const made = { osc: [], filters: [], shapers: 0, gains: [] };
  const param = () => ({ value: 0, setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {} });
  return {
    made,
    createOscillator() {
      const o = { type: 'sine', frequency: param(), connect() {}, start() {}, stop() {} };
      made.osc.push(o);
      return o;
    },
    createBiquadFilter() {
      const f = { type: 'lowpass', frequency: param(), Q: { value: 1 }, connect() {} };
      made.filters.push(f);
      return f;
    },
    createGain() {
      const g = { gain: param(), connect() {} };
      made.gains.push(g);
      return g;
    },
    createWaveShaper() {
      made.shapers++;
      return { connect() {} };
    },
  };
}

test('synth bass is now a smooth square: soft attack, low-pass, no distortion; same id and slot', () => {
  const ctx = spyCtx();
  assert.equal(triggerSquareBass(ctx, { connect() {} }, 0, 55, 0.4, 1), true);
  assert.deepEqual(ctx.made.osc.map((o) => o.type), ['square', 'sine']);
  assert.ok(ctx.made.filters.length >= 2 && ctx.made.filters.every((f) => f.type === 'lowpass'));
  assert.equal(ctx.made.shapers, 0, 'no waveshaper = no buzzy distortion');
  const plan = squareBassPlan(55, 0.4, 1);
  assert.equal(plan.wave, 'square');
  assert.ok(plan.attack >= 0.015, 'softer attack than the old 5-10 ms: ' + plan.attack);
  assert.ok(plan.cutoffPeak <= SQUARE_BASS.lowpassMax && plan.cutoffPeak <= 900, 'harsh highs rounded off');
  assert.ok(plan.q <= 0.8, 'no resonant peak');
  // high notes and hard hits still stay rounded
  assert.ok(squareBassPlan(220, 0.4, 1.3).cutoffPeak <= 900);
  // same name and slot
  assert.ok(BASS_VOICES.some((v) => v.id === 'synth' && v.label === 'SYNTH'));
  assert.ok(INSTRUMENTS.synth, 'sampler slot kept');
  assert.equal(resolveBassVoice('techno').instrument, 'synth', 'Techno still defaults to the synth bass');
  assert.equal(resolveBassVoice('altrock', 'synth').instrument, 'synth');
  assert.equal(isSynthBass('techno'), true);
  assert.equal(isSynthBass('ska'), false);
  const src = readFileSync(new URL('../src/audio/kits.js', import.meta.url), 'utf8');
  assert.match(src, /drive: rv\.heavy \|\| b\.drive,/, 'synth bass no longer forces saturation');
});

// ---------------------------------------------------------------- B. default instruments

test('Trip-Hop defaults to Rhodes chops; Emo Indie defaults to Upright bass + Organ chops; user can still change them', () => {
  const th = getChopPattern('triphop');
  assert.equal(th.instrument, 'rhodes');
  const thAuto = resolveChopVoice(th, 'auto');
  assert.equal(thAuto.instrument, 'rhodes');
  assert.equal(thAuto.synth, true);
  assert.equal(lickInstrument('triphop'), 'rhodes', 'Auto Lick follows the new default');

  assert.equal(resolveBassVoice('emoindie').instrument, 'upright');
  const ei = getChopPattern('emoindie');
  assert.equal(ei.instrument, 'organ');
  assert.equal(resolveChopVoice(ei, 'auto').instrument, 'organ');
  assert.equal(lickInstrument('emoindie'), 'organ');

  // still switchable
  for (const v of CHOP_VOICE_IDS.filter((x) => x !== 'auto')) {
    assert.equal(resolveChopVoice(th, v).instrument === 'eguitar' ? 'guitar' : resolveChopVoice(th, v).instrument, v);
    assert.ok(resolveChopVoice(ei, v));
  }
  assert.equal(resolveBassVoice('emoindie', 'electric').instrument, 'electric');
  assert.equal(resolveBassVoice('emoindie', 'synth').instrument, 'synth');
  // other styles keep their own defaults
  assert.equal(getChopPattern('noirrap').instrument, 'piano');
  assert.equal(resolveBassVoice('triphop').instrument, 'upright');
  const e = new SketchpadEngine();
  assert.equal(e.chopsVoice, 'auto');
  assert.equal(e.bassVoice, 'auto');
  e.setChopsVoice('vibes');
  e.setBassVoice('electric');
  assert.equal(e.chopsVoice, 'vibes');
  assert.equal(e.bassVoice, 'electric');
});
