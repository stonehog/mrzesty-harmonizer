import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import {
  EXPORT_PRESETS,
  FADE_OUT_SEC,
  CREDIT_TEXT,
  VENMO_URL,
  loopToDuration,
  backingFileName,
  buildBackingTrack,
  canShareFile,
  getExportPreset,
} from '../src/audio/backingTrack.js';
import {
  stageReducer,
  initialStageState,
  tapTempoBpm,
  STAGE_CAPTURE,
  STAGE_EXPERIMENT,
} from '../src/ui/stage.js';
import { buildShellHtml, VOICING_CHOICES } from '../src/ui/shellTemplate.js';
import { STYLE_PROFILES } from '../src/audio/kits.js';

const engineStub = {
  variation: 'core',
  styleId: 'triphop',
  drumPatternId: 'triphop',
  bassPatternId: 'triphop',
  countInBars: 1,
  bpm: 90,
  bars: 4,
  swing: 0.3,
  bassRootSemis: 0,
  bassOctave: 0,
  bassVoice: 'auto',
  drumVolume: 0.85,
  bassVolume: 0.85,
  chopVolume: 0.85,
  masterVolume: 0.9,
  ideaName: 'Untitled idea',
  lockTempo: false,
};

test('export presets: 15s / 30s / 60s / 1x loop', () => {
  assert.deepEqual(EXPORT_PRESETS.map((p) => p.id), ['15s', '30s', '60s', 'loop']);
  assert.deepEqual(EXPORT_PRESETS.map((p) => p.seconds), [15, 30, 60, null]);
  assert.equal(getExportPreset('nope').id, '30s');
  assert.equal(FADE_OUT_SEC, 0.4);
});

test('loopToDuration repeats the loop to the exact length with a 0.4s fade-out', () => {
  const sr = 1000;
  const loop = new Float32Array(2300).fill(0.5); // 2.3s loop, not a divisor of 15s
  for (let i = 0; i < loop.length; i++) loop[i] = 0.5 + (i % 7) * 0.01;
  const out = loopToDuration(loop, sr, 15);
  assert.equal(out.length, 15000);
  // seamless repeat: sample k of repetition n equals sample k of the loop (before the fade)
  assert.equal(out[0], loop[0]);
  assert.equal(out[2300], loop[0]);
  assert.equal(out[2300 + 1234], loop[1234]);
  assert.equal(out[2300 * 5 + 11], loop[11]);
  // no fade before the final 0.4s
  const fadeStart = 15000 - 400;
  assert.equal(out[fadeStart - 1], loop[(fadeStart - 1) % 2300]);
  // fade: first faded sample at full gain, last sample silent, monotone decreasing gain
  assert.equal(out[fadeStart], loop[fadeStart % 2300]);
  assert.equal(out[out.length - 1], 0);
  let prev = Infinity;
  for (let i = fadeStart; i < out.length; i++) {
    const gain = out[i] / loop[i % 2300];
    assert.ok(gain <= prev + 1e-9, 'fade must not rise');
    prev = gain;
  }
  // clean ending: no jump larger than a few fade steps at the tail
  for (let i = out.length - 50; i < out.length; i++) {
    assert.ok(Math.abs(out[i] - out[i - 1]) < 0.01);
  }
});

test('loopToDuration: real sample rates, 30s / 60s exact lengths, loops longer than target', () => {
  const sr = 44100;
  const loop = new Float32Array(Math.round(sr * 10.667)).fill(0.25);
  assert.equal(loopToDuration(loop, sr, 30).length, 30 * sr);
  assert.equal(loopToDuration(loop, sr, 60).length, 60 * sr);
  const short = loopToDuration(loop, sr, 5);
  assert.equal(short.length, 5 * sr);
  assert.equal(short[0], 0.25);
  assert.equal(short[short.length - 1], 0);
  // tiny target shorter than the fade: whole clip fades, never throws
  const tiny = loopToDuration(loop, sr, 0.1);
  assert.equal(tiny.length, Math.round(0.1 * sr));
  assert.equal(tiny[tiny.length - 1], 0);
});

test('1x Loop returns the original length, untouched, as a copy', () => {
  const loop = Float32Array.from([0.1, -0.2, 0.3, 0.4]);
  const out = loopToDuration(loop, 48000, null);
  assert.deepEqual(Array.from(out), Array.from(loop));
  assert.notEqual(out, loop);
  assert.equal(loopToDuration(new Float32Array(0), 48000, 30).length, 0);
});

test('buildBackingTrack encodes a WAV of the requested duration', async () => {
  const sr = 8000;
  const rendered = { samples: new Float32Array(sr * 2).fill(0.3), sampleRate: sr };
  const r = buildBackingTrack(rendered, '15s');
  assert.equal(r.durationSec, 15);
  const bytes = new Uint8Array(await r.blob.arrayBuffer());
  assert.equal(String.fromCharCode(...bytes.slice(0, 4)), 'RIFF');
  assert.equal(String.fromCharCode(...bytes.slice(8, 12)), 'WAVE');
  assert.equal(r.blob.type, 'audio/wav');
  assert.equal(bytes.length, 44 + 15 * sr * 2);
  const loop = buildBackingTrack(rendered, 'loop');
  assert.equal(loop.durationSec, 2);
});

test('backing track file names', () => {
  assert.equal(backingFileName('Trip-Hop', '30s'), 'mrzesty-trip-hop-30s.wav');
  assert.equal(backingFileName('Noir Rap', '15s'), 'mrzesty-noir-rap-15s.wav');
  assert.equal(backingFileName('Ska', 'loop'), 'mrzesty-ska-loop.wav');
  assert.equal(backingFileName('', '60s'), 'mrzesty-mix-60s.wav');
});

test('canShareFile only when navigator.share + canShare({files}) agree', () => {
  const file = { name: 'x.wav' };
  assert.equal(canShareFile(undefined, file), false);
  assert.equal(canShareFile({ share() {} }, file), false);
  assert.equal(canShareFile({ share() {}, canShare: () => false }, file), false);
  assert.equal(canShareFile({ share() {}, canShare: (d) => d.files.length === 1 }, file), true);
  assert.equal(canShareFile({ share() {}, canShare() { throw new Error('x'); } }, file), false);
});

test('stage flow: capture -> record -> experiment -> new take -> capture', () => {
  let s = initialStageState();
  assert.equal(s.stage, STAGE_CAPTURE);
  s = stageReducer(s, { type: 'RECORD_START' });
  assert.equal(s.capturing, true);
  assert.equal(s.stage, STAGE_CAPTURE);
  // cancelled / empty take: stay on capture
  s = stageReducer(s, { type: 'RECORD_END', newTake: false });
  assert.equal(s.stage, STAGE_CAPTURE);
  assert.equal(s.capturing, false);
  assert.equal(s.hasTake, false);
  // real take: glide to experiment
  s = stageReducer(s, { type: 'RECORD_START' });
  s = stageReducer(s, { type: 'RECORD_END', newTake: true });
  assert.equal(s.stage, STAGE_EXPERIMENT);
  assert.equal(s.hasTake, true);
  assert.equal(s.capturing, false);
  s = stageReducer(s, { type: 'NEW_TAKE' });
  assert.equal(s.stage, STAGE_CAPTURE);
  assert.equal(s.hasTake, true);
  // a cancelled retake keeps the old take reachable
  s = stageReducer(s, { type: 'RECORD_START' });
  s = stageReducer(s, { type: 'RECORD_END', newTake: false });
  assert.equal(s.stage, STAGE_CAPTURE);
  s = stageReducer(s, { type: 'BACK_TO_TAKE' });
  assert.equal(s.stage, STAGE_EXPERIMENT);
});

test('stage flow: escape hatch, export sheet and studio drawer rules', () => {
  let s = initialStageState();
  // export / studio only exist in experiment
  assert.equal(stageReducer(s, { type: 'OPEN_EXPORT' }).exportOpen, false);
  assert.equal(stageReducer(s, { type: 'TOGGLE_STUDIO' }).studioOpen, false);
  assert.equal(stageReducer(s, { type: 'BACK_TO_TAKE' }).stage, STAGE_CAPTURE); // no take yet
  s = stageReducer(s, { type: 'OPEN_STUDIO' });
  assert.equal(s.stage, STAGE_EXPERIMENT);
  assert.equal(s.studioOpen, false); // collapsed by default
  s = stageReducer(s, { type: 'OPEN_EXPORT' });
  assert.equal(s.exportOpen, true);
  s = stageReducer(s, { type: 'CLOSE_EXPORT' });
  assert.equal(s.exportOpen, false);
  s = stageReducer(s, { type: 'TOGGLE_STUDIO' });
  assert.equal(s.studioOpen, true);
  s = stageReducer(s, { type: 'OPEN_EXPORT' });
  s = stageReducer(s, { type: 'NEW_TAKE' });
  assert.equal(s.stage, STAGE_CAPTURE);
  assert.equal(s.exportOpen, false);
  assert.equal(s.studioOpen, false);
  // a re-record inside the Studio drawer (not started from capture) does not bounce stages
  s = stageReducer(initialStageState(), { type: 'OPEN_STUDIO' });
  const after = stageReducer(s, { type: 'RECORD_END', newTake: true });
  assert.equal(after.stage, STAGE_EXPERIMENT);
  assert.equal(stageReducer(s, { type: 'UNKNOWN' }), s);
});

test('tap tempo', () => {
  assert.equal(tapTempoBpm([]), null);
  assert.equal(tapTempoBpm([1000]), null);
  assert.equal(tapTempoBpm([0, 500, 1000, 1500]), 120);
  assert.equal(tapTempoBpm([0, 1000]), 60);
  assert.equal(tapTempoBpm([0, 10000, 10500, 11000]), 120); // long gap restarts
  assert.equal(tapTempoBpm([0, 100]), 200); // clamped
  assert.equal(tapTempoBpm([0, 5000, 10000].map((t, i) => t + i * 0)), null); // gaps > 2s
});

test('shell markup: Stage 1 is uncluttered, Stage 2 holds the creative controls', () => {
  const html = buildShellHtml(engineStub, 'console', 'major');
  const cap = html.slice(html.indexOf('id="mz-capture"'), html.indexOf('id="mz-experiment"'));
  assert.ok(cap.includes('id="mz-rec"'));
  assert.ok(cap.includes('Tap to record your voice'));
  assert.ok(cap.includes('id="mz-countin"'));
  assert.ok(cap.includes('id="mz-bpm"'));
  assert.ok(cap.includes('id="mz-tap"'));
  assert.ok(cap.includes('Try Demo') && cap.includes('Open Studio'));
  assert.ok(!/type="range"|data-mz-style|mz-styles|mz-harm|mz-switch|fader/i.test(cap), 'no knobs on Stage 1');

  for (const sp of STYLE_PROFILES) assert.ok(html.includes(`data-mz-style="${sp.id}"`));
  assert.equal((html.match(/data-mz-style="/g) || []).length, STYLE_PROFILES.length);
  assert.ok(!/cumbia|shroom/i.test(html));
  for (const id of ['mz-harm', 'mz-dbl', 'mz-key', 'mz-play', 'mz-newtake', 'mz-export-open', 'mz-studio-toggle']) {
    assert.ok(html.includes(`id="${id}"`), id);
  }
  for (const o of [-1, 0, 1]) assert.ok(html.includes(`data-mz-oct="${o}"`));
  assert.ok(VOICING_CHOICES.length >= 3);
  assert.ok(/id="mz-export-open" class="mz-action"[\s\S]*?<span>Export<\/span>/.test(html), 'icon-first Export button');
  // Studio drawer is collapsed and still holds the whole v0.4.4 console
  assert.ok(/id="mz-studio" class="mz-studio hidden"/.test(html));
  for (const id of ['btn-rec', 'btn-audio', 'drums-on', 'bass-on', 'chops-on', 'harm-on', 'doubler-on', 'voices', 'tracks', 'idea-name']) {
    assert.ok(html.includes(`id="${id}"`), 'console control kept: ' + id);
  }
});

test('shell markup: export sheet presets, credit and Venmo only (no PayPal)', () => {
  const html = buildShellHtml(engineStub, 'console', 'major');
  for (const p of EXPORT_PRESETS) assert.ok(html.includes(`data-mz-preset="${p.id}"`));
  assert.ok(html.includes('Copy credit'));
  assert.ok(html.includes(CREDIT_TEXT));
  assert.equal(CREDIT_TEXT, 'Made with mrzesty.com');
  assert.ok(html.includes('Tip @stonehog on Venmo'));
  assert.equal(VENMO_URL, 'https://www.venmo.com/u/stonehog');
  const links = [...html.matchAll(/<a [^>]*href="https:\/\/www\.venmo\.com\/u\/stonehog"[^>]*>/g)].map((m) => m[0]);
  assert.ok(links.length >= 3, 'header, footer and sheet links');
  for (const l of links) {
    assert.ok(l.includes('target="_blank"'));
    assert.ok(l.includes('rel="noopener noreferrer"'));
  }
  assert.ok(/class="mz-donate"/.test(html));
  assert.ok(!/paypal/i.test(html));
  assert.ok(!/paypal/i.test(readFileSync(new URL('../src/ui/shellController.js', import.meta.url), 'utf8')));
});

test('package version is 0.5.10', () => {
  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  assert.equal(pkg.version, '0.5.10');
});
