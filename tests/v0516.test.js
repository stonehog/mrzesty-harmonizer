/**
 * v0.5.16: acoustic CC0 Bhangra / Qawwali bass (no electric default) and
 * Simple-screen Density synced with Studio Controls.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  getStyleKit,
  resolveBassVoice,
} from '../src/audio/kits.js';
import { SAMPLE_URLS } from '../src/audio/sampleManifest.js';
import { INSTRUMENTS, setSample, clearSamples, samplesReady } from '../src/audio/sampler.js';
import { bounceMix } from '../src/audio/mixdown.js';
import { SketchpadEngine } from '../src/audio/engine.js';
import { buildShellHtml } from '../src/ui/shellTemplate.js';
import { TIPS } from '../src/ui/tips.js';
import { helpMarkdown } from '../src/ui/helpContent.js';
import { styleCycleTarget, bandIsActive } from '../src/ui/uxMode.js';
import { MicCapture } from '../src/audio/recorder.js';
import { sungPhrase } from './helpers/synth-voice.js';
import { installSoftOfflineAudio } from './helpers/soft-offline-audio.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const NEW_BASS = [
  { style: 'bhangra', voice: 'sitarBass', sample: 'sitar_C2', root: 36.13, lp: 1200 },
  { style: 'qawwali', voice: 'harmoniumBass', sample: 'harmonium_C2', root: 36.01, lp: 800 },
];

function wavInfo(path) {
  const buf = readFileSync(path);
  assert.equal(buf.toString('ascii', 0, 4), 'RIFF');
  assert.equal(buf.toString('ascii', 8, 12), 'WAVE');
  return {
    channels: buf.readUInt16LE(22),
    sampleRate: buf.readUInt32LE(24),
    bits: buf.readUInt16LE(34),
    bytes: buf.length,
    pcm: buf.subarray(44),
  };
}

function wavToBuffer(path) {
  const info = wavInfo(path);
  const samples = new Float32Array(info.pcm.length / 2);
  for (let i = 0; i < samples.length; i++) samples[i] = info.pcm.readInt16LE(i * 2) / 32768;
  return {
    numberOfChannels: 1,
    length: samples.length,
    sampleRate: info.sampleRate,
    duration: samples.length / info.sampleRate,
    getChannelData: () => samples,
  };
}

function rms(samples) {
  let s = 0;
  for (let i = 0; i < samples.length; i++) s += samples[i] * samples[i];
  return Math.sqrt(s / Math.max(1, samples.length));
}

function bandCard(html) {
  const start = html.indexOf('aria-labelledby="mz-h-band"');
  assert.ok(start >= 0, 'The band card');
  const end = html.indexOf('</section>', start);
  return html.slice(start, end);
}

test('Bhangra and Qawwali default to CC0 acoustic bass, not electric', () => {
  const licenses = readFileSync(join(ROOT, 'SAMPLES-LICENSES.md'), 'utf8');
  for (const spec of NEW_BASS) {
    const kit = getStyleKit(spec.style);
    assert.notEqual(kit.bass.voice, 'electric', spec.style);
    assert.equal(kit.bass.voice, spec.voice, spec.style);
    assert.equal(kit.bass.lp, spec.lp, spec.style + ' low-pass');
    assert.equal(resolveBassVoice(spec.style).instrument, spec.voice);
    assert.ok(SAMPLE_URLS[spec.sample], spec.sample + ' manifest');
    const path = join(ROOT, 'src/assets/samples', spec.sample + '.wav');
    assert.ok(existsSync(path), path);
    const info = wavInfo(path);
    assert.equal(info.channels, 1, spec.sample);
    assert.equal(info.sampleRate, 44100, spec.sample);
    assert.equal(info.bits, 16, spec.sample);
    assert.ok(info.bytes > 1000, spec.sample + ' too small');
    assert.match(licenses, new RegExp('`' + spec.sample + '\\.wav`'));
    assert.match(licenses, /CC0 1\.0/);
    const inst = INSTRUMENTS[spec.voice];
    assert.ok(inst, spec.voice);
    assert.equal(inst.zones[0][0], spec.sample);
    assert.equal(inst.zones[0][1], spec.root);
  }
  assert.equal(getStyleKit('bhangra').bass.lp >= 1100 && getStyleKit('bhangra').bass.lp <= 1300, true);
  assert.equal(getStyleKit('qawwali').bass.lp >= 750 && getStyleKit('qawwali').bass.lp <= 850, true);
});

test('offline WAV bounce of the new bass voices is finite, non-silent and non-clipping', async () => {
  installSoftOfflineAudio();
  clearSamples();
  for (const spec of NEW_BASS) {
    setSample(spec.sample, wavToBuffer(join(ROOT, 'src/assets/samples', spec.sample + '.wav')));
  }
  assert.equal(samplesReady(), true);
  try {
    for (const spec of NEW_BASS) {
      const e = new SketchpadEngine();
      e.ctx = {
        sampleRate: 44100,
        currentTime: 0,
        createBuffer(ch, len, sr) {
          const d = new Float32Array(len);
          return { numberOfChannels: ch, length: len, sampleRate: sr, duration: len / sr, getChannelData: () => d };
        },
      };
      e.init = async () => {};
      e.applyStyle(spec.style);
      e.drumsOn = true;
      e.bassOn = true;
      e.chopsOn = true;
      e.tuningCents = 18;
      const rendered = await bounceMix({ ...e.mixSpec(), durationSec: 2.4, sampleRate: 44100 });
      const s = rendered.samples;
      assert.ok(s.length > 1000, spec.style);
      let peak = 0;
      for (let i = 0; i < s.length; i++) {
        assert.ok(Number.isFinite(s[i]), spec.style + ' finite');
        peak = Math.max(peak, Math.abs(s[i]));
      }
      const level = rms(s);
      assert.ok(level > 0.005, `${spec.style} silent rms ${level}`);
      assert.ok(peak < 0.999, `${spec.style} clipped peak ${peak}`);
    }
  } finally {
    clearSamples();
  }
});

test('Density is on The band card in Simple mode and stays two-way synced', () => {
  const html = buildShellHtml(new SketchpadEngine(), 'light', 'major');
  const band = bandCard(html);
  assert.match(band, /Density/);
  assert.match(band, /data-mz-density="sparse"/);
  assert.match(band, /data-mz-density="core"/);
  assert.match(band, /data-mz-density="busy"/);
  assert.match(band, />Sparse</);
  assert.match(band, />Normal</);
  assert.match(band, />Dense</);
  const densityRow = band.slice(band.indexOf('mz-row-density') - 80, band.indexOf('mz-row-density') + 420);
  assert.equal(densityRow.includes('mz-musician-only'), false);
  assert.match(html, /id="variation-pills"/);
  assert.match(html, /data-variation="sparse"/);
  assert.match(html, /data-variation="core"/);
  assert.match(html, /data-variation="busy"/);

  const ctl = readFileSync(join(ROOT, 'src/ui/shellController.js'), 'utf8');
  assert.match(ctl, /data-mz-density/);
  assert.match(ctl, /setVariation\(density\.dataset\.mzDensity\)/);
  const app = readFileSync(join(ROOT, 'src/ui/app.js'), 'utf8');
  assert.match(app, /setVariation\(btn\.dataset\.variation\)/);
  assert.match(app, /data-variation/);

  const e = new SketchpadEngine();
  e.playing = true;
  e._currentStep = 11;
  e.setVariation('sparse');
  assert.equal(e.variation, 'sparse');
  assert.equal(e.playing, true);
  assert.equal(e._currentStep, 11);
  e.setVariation('busy');
  assert.equal(e.variation, 'busy');
  assert.equal(e._currentStep, 11);
  e.setVariation('core');
  assert.equal(e.variation, 'core');
  assert.equal(e._currentStep, 11);

  assert.match(TIPS.uxMode[1], /Density/);
  assert.match(TIPS.uxMode[1], /Feel/);
  assert.match(TIPS.uxMode[1], /New Groove/);
  const md = helpMarkdown();
  assert.match(md, /Density/);
  assert.match(md, /Simple mode keeps these sliders, plus New Groove, Feel and Density/);
  assert.equal(readFileSync(join(ROOT, 'HOW-TO-USE.md'), 'utf8'), md);
});

test('Simple Style button starts on Trip-Hop when the band is off, then advances', async () => {
  const e = new SketchpadEngine();
  assert.equal(e.styleId, 'triphop');
  assert.equal(e.drumsOn, false);
  assert.equal(e.bassOn, false);
  assert.equal(e.chopsOn, false);
  assert.equal(bandIsActive(e), false);
  assert.equal(styleCycleTarget(e), 'triphop');

  e.applyStyle(styleCycleTarget(e));
  assert.equal(e.styleId, 'triphop');
  assert.equal(bandIsActive(e), true);
  assert.equal(styleCycleTarget(e), 'noirrap');

  e.applyStyle(styleCycleTarget(e));
  assert.equal(e.styleId, 'noirrap');
  assert.equal(styleCycleTarget(e), 'techno');

  const ctl = readFileSync(join(ROOT, 'src/ui/shellController.js'), 'utf8');
  assert.match(ctl, /mz-style-cycle/);
  assert.match(ctl, /styleCycleTarget\(engine\)/);
  const html = buildShellHtml(e, 'light', 'major');
  assert.match(html, /id="mz-style-cycle"/);
});

test('Beat Sync starts on Match Voice and stays there after a default take', () => {
  const SR = 44100;
  const e = new SketchpadEngine();
  assert.equal(e.beatSync, true);
  assert.equal(e.syncMode, 'voice');
  assert.equal(e._syncModeChosen, false);
  assert.equal(e._gridLockedNow(), true);

  const html = buildShellHtml(e, 'light', 'major');
  assert.match(html, /aria-checked="true"[^>]*data-mz-sync="voice"/);
  assert.match(html, /aria-checked="false"[^>]*data-mz-sync="lock"/);
  const ctl = readFileSync(join(ROOT, 'src/ui/shellController.js'), 'utf8');
  assert.match(ctl, /aria-checked="true" data-mzs-sync="voice"/);
  assert.match(ctl, /engine\.syncMode === 'voice'/);

  e.ctx = {
    sampleRate: SR,
    currentTime: 0,
    createBuffer(ch, len, sr) {
      const d = new Float32Array(len);
      return { numberOfChannels: ch, length: len, sampleRate: sr, duration: len / sr, getChannelData: () => d };
    },
  };
  e.bpm = 120;
  e.bars = 4;
  e.autoLoop = true;
  e.beatSync = true;
  e.countInBars = 1;
  e.metronome = false;
  e.drumsOn = false;
  assert.equal(e._gridLockedNow(), true);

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
  assert.ok(t.gridLoop > 0, '4-bar auto-stop still grid-locks the take');
  assert.ok(t.syncInfo?.gridLocked, 'default take stays grid-locked');
  assert.equal(t.samples.length, loop);
  assert.equal(e.syncMode, 'voice');
  assert.equal(e._syncModeChosen, false);
  assert.equal(e.beatSync, true);

  e.setSyncMode('lock');
  assert.equal(e.syncMode, 'lock');
  assert.equal(e._syncModeChosen, true);
  e.setBeatSync(false);
  assert.equal(e.beatSync, false);
});

test('package version is 0.5.16', () => {
  const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
  assert.equal(pkg.version, '0.5.16');
  const lock = JSON.parse(readFileSync(join(ROOT, 'package-lock.json'), 'utf8'));
  assert.equal(lock.version, '0.5.16');
  const shell = readFileSync(join(ROOT, 'src/ui/shellTemplate.js'), 'utf8');
  assert.match(shell, /MrZesty v0\.5\.16/);
});
