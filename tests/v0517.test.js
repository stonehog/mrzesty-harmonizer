/**
 * v0.5.17: traditional Indian low end for Bhangra and Qawwali —
 * tuned/full low drums plus a light tanpura drone, unused v0.5.16 bass samples removed.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  getStyleKit,
  getStyleProfile,
  getBassPattern,
  resolveBassVoice,
} from '../src/audio/kits.js';
import { SAMPLE_URLS } from '../src/audio/sampleManifest.js';
import { INSTRUMENTS, setSample, clearSamples, samplesReady } from '../src/audio/sampler.js';
import { bounceMix } from '../src/audio/mixdown.js';
import { SketchpadEngine } from '../src/audio/engine.js';
import { installSoftOfflineAudio } from './helpers/soft-offline-audio.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SRC = join(ROOT, 'src');
const INDIAN = ['bhangra', 'ragagroove', 'qawwali'];
const REMOVED = ['sitar_C2', 'harmonium_C2', 'sitarBass', 'harmoniumBass', 'synthSitarBass', 'synthHarmoniumBass'];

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

function engineFor(style) {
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
  e.applyStyle(style);
  e.drumsOn = true;
  e.bassOn = true;
  e.chopsOn = true;
  return e;
}

function walkFiles(dir, acc = []) {
  for (const name of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, name.name);
    if (name.isDirectory()) walkFiles(path, acc);
    else acc.push(path);
  }
  return acc;
}

test('Bhangra, Raga Groove and Qawwali all use the traditional tanpura drone bass voice', () => {
  for (const id of INDIAN) {
    const kit = getStyleKit(id);
    assert.equal(kit.bass.voice, 'tanpura', id);
    assert.equal(resolveBassVoice(id).instrument, 'tanpura', id);
    assert.notEqual(kit.bass.voice, 'electric', id);
    assert.notEqual(kit.bass.voice, 'sitarBass', id);
    assert.notEqual(kit.bass.voice, 'harmoniumBass', id);
  }

  const bhangra = getStyleKit('bhangra');
  assert.equal(bhangra.kick.s, 'dhol_dagga');
  assert.equal(bhangra.kick.g, 1.12);
  assert.equal(bhangra.kick.lp, 2200);
  assert.equal(bhangra.kick.tune, undefined);
  assert.equal(bhangra.bass.lp, 660);
  assert.equal(bhangra.bass.octave, -1);
  assert.equal(bhangra.bass.gain, 0.48);
  assert.equal(bhangra.bass.rev, 0.16);
  assert.equal(bhangra.bass.sustain, 1.25);
  assert.match(getStyleProfile('bhangra').timbreDesc, /dhol dagga/i);
  assert.match(getStyleProfile('bhangra').timbreDesc, /tanpura drone/i);

  const raga = getStyleKit('ragagroove');
  assert.equal(raga.kick.s, 'tabla_bayan');
  assert.equal(raga.bass.voice, 'tanpura');
  assert.equal(raga.bass.lp, 820);
  assert.equal(raga.bass.gain, 0.72);
  assert.equal(raga.bass.rev, 0.2);
  assert.equal(raga.bass.sustain, 1.35);
  assert.deepEqual(getBassPattern('ragagroove').notes, [
    0, -99, -99, -99, -99, -99, -99, -99, 7, -99, -99, -99, -99, -99, -99, -99,
    0, -99, -99, -99, -99, -99, -99, -99, 7, -99, -99, -99, 0, -99, -99, -99,
  ]);

  const qawwali = getStyleKit('qawwali');
  assert.equal(qawwali.kick.s, 'dholak_bass');
  assert.equal(qawwali.kick.g, 1.1);
  assert.equal(qawwali.kick.lp, 1800);
  assert.equal(qawwali.kick.tune, undefined);
  assert.equal(qawwali.bass.lp, 720);
  assert.equal(qawwali.bass.octave, -1);
  assert.equal(qawwali.bass.gain, 0.58);
  assert.equal(qawwali.bass.rev, 0.22);
  assert.equal(qawwali.bass.sustain, 1.35);
  assert.match(getStyleProfile('qawwali').timbreDesc, /tanpura drone/i);
  assert.match(getStyleProfile('qawwali').timbreDesc, /dholak/i);
});

test('Bhangra and Qawwali tanpura patterns are half-bar root/fifth drones, not choppy bass lines', () => {
  for (const id of ['bhangra', 'qawwali']) {
    const pat = getBassPattern(id);
    const onsets = [];
    for (let i = 0; i < pat.notes.length; i++) {
      if (pat.notes[i] > -90) onsets.push(i);
    }
    assert.ok(onsets.length <= 6, id + ' onset count ' + onsets.length);
    assert.deepEqual(onsets, [0, 8, 16, 24, 28], id);
    for (const step of onsets) {
      assert.ok([0, 7].includes(pat.notes[step]), id + ' step ' + step);
      assert.ok(pat.gates[step] >= 3.2, id + ' short gate at ' + step);
    }
    for (let i = 0; i < pat.notes.length; i++) {
      if (!onsets.includes(i)) {
        assert.equal(pat.notes[i], -99, id + ' rest ' + i);
        assert.equal(pat.gates[i], 0, id + ' rest gate ' + i);
      }
    }
  }
});

test('sitar_C2.wav and harmonium_C2.wav are removed and unreferenced', () => {
  for (const name of ['sitar_C2', 'harmonium_C2']) {
    assert.equal(existsSync(join(ROOT, 'src/assets/samples', name + '.wav')), false, name);
    assert.equal(SAMPLE_URLS[name], undefined, name + ' manifest');
  }
  assert.equal(INSTRUMENTS.sitarBass, undefined);
  assert.equal(INSTRUMENTS.harmoniumBass, undefined);
  assert.ok(INSTRUMENTS.tanpura);
  assert.ok(SAMPLE_URLS.tanpura_E2);

  const licenses = readFileSync(join(ROOT, 'SAMPLES-LICENSES.md'), 'utf8');
  assert.doesNotMatch(licenses, /sitar_C2/);
  assert.doesNotMatch(licenses, /harmonium_C2/);

  const files = walkFiles(SRC).filter((p) => /\.(js|css|html)$/.test(p));
  files.push(join(ROOT, 'SAMPLES-LICENSES.md'));
  for (const path of files) {
    const text = readFileSync(path, 'utf8');
    for (const token of REMOVED) {
      assert.equal(text.includes(token), false, path + ' still mentions ' + token);
    }
  }
});

test('offline WAV bounces for Bhangra and Qawwali are finite, non-silent, non-clipping and well-balanced', async () => {
  installSoftOfflineAudio();
  clearSamples();
  for (const name of ['tanpura_E2', 'dhol_dagga', 'dhol_tilli', 'dholak_bass', 'dholak_treble', 'chimta', 'tumbi_C5', 'harmonium_C4', 'clap', 'clap_solo']) {
    const path = join(ROOT, 'src/assets/samples', name + '.wav');
    if (existsSync(path)) setSample(name, wavToBuffer(path));
  }
  assert.equal(samplesReady(), true);
  try {
    const levels = [];
    for (const id of ['bhangra', 'qawwali']) {
      const e = engineFor(id);
      const rendered = await bounceMix({ ...e.mixSpec(), durationSec: 2.4, sampleRate: 44100 });
      const s = rendered.samples;
      assert.ok(s.length > 1000, id);
      let peak = 0;
      for (let i = 0; i < s.length; i++) {
        assert.ok(Number.isFinite(s[i]), id + ' finite');
        peak = Math.max(peak, Math.abs(s[i]));
      }
      const level = rms(s);
      assert.ok(level > 0.005, `${id} silent rms ${level}`);
      assert.ok(peak < 0.999, `${id} clipped peak ${peak}`);
      levels.push(level);
    }
    const mid = (Math.min(...levels) + Math.max(...levels)) / 2;
    for (const level of levels) {
      assert.ok(level > mid * 0.25 && level < mid * 3.2, 'rms balance ' + levels.join(','));
    }
  } finally {
    clearSamples();
  }
});

test('Bass Mix slider still controls the tanpura drone level on Bhangra and Qawwali', async () => {
  const mixdown = readFileSync(join(ROOT, 'src/audio/mixdown.js'), 'utf8');
  assert.match(mixdown, /bassGain\.gain\.value = bassMuted \? 0 : \(spec\.bassVolume/);
  assert.match(mixdown, /bassDest: bassGain/);
  const engineSrc = readFileSync(join(ROOT, 'src/audio/engine.js'), 'utf8');
  assert.match(engineSrc, /bassVolume: this\.bassVolume/);
  const kitsSrc = readFileSync(join(ROOT, 'src/audio/kits.js'), 'utf8');
  assert.match(kitsSrc, /sampledBassNote\(ctx, bass, hitTime/);

  installSoftOfflineAudio();
  clearSamples();
  setSample('tanpura_E2', wavToBuffer(join(ROOT, 'src/assets/samples/tanpura_E2.wav')));
  try {
    for (const id of ['bhangra', 'qawwali']) {
      assert.equal(resolveBassVoice(id).instrument, 'tanpura', id);
      const e = engineFor(id);
      e.drumsOn = false;
      e.chopsOn = false;
      e.setBassVolume(0.18);
      assert.equal(e.bassVolume, 0.18);
      assert.equal(e.mixSpec().bassVolume, 0.18);
      e.setBassVolume(0.9);
      assert.equal(e.mixSpec().bassVolume, 0.9);

      const withDrone = engineFor(id);
      withDrone.drumsOn = false;
      withDrone.chopsOn = false;
      withDrone.bassOn = true;
      const withoutDrone = engineFor(id);
      withoutDrone.drumsOn = false;
      withoutDrone.chopsOn = false;
      withoutDrone.bassOn = false;
      const on = await bounceMix({ ...withDrone.mixSpec(), durationSec: 2.4, sampleRate: 44100 });
      const off = await bounceMix({ ...withoutDrone.mixSpec(), durationSec: 2.4, sampleRate: 44100 });
      const onLevel = rms(on.samples);
      const offLevel = rms(off.samples);
      assert.ok(onLevel > 0.005, id + ' drone silent ' + onLevel);
      assert.ok(onLevel > offLevel * 4, `${id} bass lane did not carry the drone ${offLevel} -> ${onLevel}`);
    }
  } finally {
    clearSamples();
  }
});

test('package version is 0.5.17', () => {
  const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
  assert.equal(pkg.version, '0.5.17');
  const lock = JSON.parse(readFileSync(join(ROOT, 'package-lock.json'), 'utf8'));
  assert.equal(lock.version, '0.5.17');
  const shell = readFileSync(join(ROOT, 'src/ui/shellTemplate.js'), 'utf8');
  assert.match(shell, /MrZesty v0\.5\.17/);
  const readme = readFileSync(join(ROOT, 'README.md'), 'utf8');
  assert.match(readme, /v0\.5\.17/);
});
