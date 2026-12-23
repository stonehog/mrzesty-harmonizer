import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sungPhrase } from './helpers/synth-voice.js';
import {
  detectVoiceKey,
  bandRootForKey,
  bandScaleForKey,
  bandTuningCents,
  formatSungKey,
  vocalHasFlatTwo,
  KEY_CONFIDENCE_MIN,
} from '../src/audio/voice-key.js';
import { INSTRUMENTS, zoneRateFor } from '../src/audio/sampler.js';
import { buildArrangement, buildLick, scaleFor, adaptSemiToScale } from '../src/audio/groove.js';
import { SketchpadEngine } from '../src/audio/engine.js';
import { bounceMix } from '../src/audio/mixdown.js';
import { BASS_ROOTS, tunedMidi, midiToHz } from '../src/audio/kits.js';

const SR = 44100;
const D_MAJOR = [[0, 62], [1, 64], [2, 66], [3, 67, 0.5], [3.5, 69, 0.5], [4, 71], [5, 69], [6, 66], [7, 62, 1.5]];
const A_MINOR = [[0, 57], [1, 60], [2, 64], [3, 62], [4, 60], [5, 59], [5.5, 60, 0.5], [6, 62, 0.5], [7, 57, 1.5]];
const A_PHRYGIAN = [[0, 57], [1, 58], [2, 60], [3, 64], [4, 60], [5, 58], [6, 57, 1.5]];
const shift = (mel, st) => mel.map(([a, m, d]) => [a, m + st, d]);

function fakeCtx() {
  return {
    sampleRate: SR,
    createBuffer(ch, len, sr) {
      const d = new Float32Array(len);
      return { numberOfChannels: ch, length: len, sampleRate: sr, duration: len / sr, getChannelData: () => d };
    },
  };
}

function engineWithVocal(mel, style = 'triphop', cents = 0) {
  const e = new SketchpadEngine();
  e.ctx = fakeCtx();
  e.harmonizer = null;
  e.applyStyle(style);
  const p = sungPhrase({ bpm: 96, notes: shift(mel, cents / 100), seed: 8 });
  e.tracks[0].setRaw(p.x);
  e.tracks[0].sampleRate = SR;
  e.syncTrackIndex = 0;
  e._resync({ keepTempo: false });
  e.applyVoiceKey();
  return e;
}

function installFakeOffline(log) {
  const param = (name) => {
    const p = { value: 0 };
    for (const m of ['setValueAtTime', 'linearRampToValueAtTime', 'exponentialRampToValueAtTime', 'setTargetAtTime', 'cancelScheduledValues']) {
      p[m] = (v, t) => {
        log.push({ name, m, v, t });
        return p;
      };
    }
    return p;
  };
  const node = (kind) =>
    new Proxy(
      { kind },
      {
        get(t, k) {
          if (k in t) return t[k];
          if (k === 'connect' || k === 'disconnect' || k === 'start' || k === 'stop') return () => {};
          if (typeof k === 'string' && /^(gain|frequency|Q|detune|playbackRate|threshold|knee|ratio|attack|release|delayTime|pan)$/.test(k)) {
            t[k] = param(kind + '.' + k);
            return t[k];
          }
          return undefined;
        },
        set(t, k, v) {
          t[k] = v;
          if (k === 'type') log.push({ name: kind + '.type', v });
          return true;
        },
      },
    );
  globalThis.OfflineAudioContext = class {
    constructor(ch, len, sr) {
      this.length = len;
      this.sampleRate = sr;
      this.currentTime = 0;
      this.destination = node('dest');
      return new Proxy(this, {
        get(t, k) {
          if (k in t) return t[k];
          if (typeof k === 'string' && k.startsWith('create')) return () => node(k.slice(6));
          return undefined;
        },
      });
    }
    createBuffer(ch, len, sr) {
      const d = new Float32Array(len);
      return { numberOfChannels: ch, length: len, sampleRate: sr, duration: len / sr, getChannelData: () => d };
    }
    async startRendering() {
      return this.createBuffer(1, this.length, this.sampleRate);
    }
  };
}

// ------------------------------------------------------------ tuningCents

test('tuningCents deadband, ±50¢ clamp, and manual-mode reset', () => {
  assert.equal(bandTuningCents(0), 0);
  assert.equal(bandTuningCents(5), 0);
  assert.equal(bandTuningCents(-5.9), 0);
  assert.equal(bandTuningCents(6), 6);
  assert.equal(bandTuningCents(-18), -18);
  assert.equal(bandTuningCents(80), 50);
  assert.equal(bandTuningCents(-80), -50);
  assert.equal(bandTuningCents(22, false), 0);
  assert.equal(tunedMidi(69, 50), 69.5);
  assert.ok(Math.abs(midiToHz(69.5) / 440 - 2 ** (0.5 / 12)) < 1e-12);
});

test('detectVoiceKey reports the singer offset; engine applies it only with Voice Key Sync', () => {
  const p = sungPhrase({ bpm: 96, notes: shift(D_MAJOR, 0.18), seed: 7 });
  const k = detectVoiceKey(p.x, SR);
  assert.equal(k.label, 'D');
  assert.ok(Math.abs(k.tuningCents - 18) <= 3, 'tuningCents ' + k.tuningCents);

  const e = engineWithVocal(D_MAJOR, 'ska', 18);
  assert.ok(Math.abs(e.voiceKey.tuningCents - 18) <= 3);
  assert.ok(Math.abs(e.bandTuningCents - 18) <= 3);
  assert.match(e.keySyncReadout(), /^D maj \(\+\d+¢\)$/);
  assert.equal(e.mixSpec().tuningCents, e.bandTuningCents);

  e.setKeySync(false);
  assert.equal(e.bandTuningCents, 0);
  assert.equal(e.mixSpec().tuningCents, 0);
  e.setBassRoot(BASS_ROOTS.find((r) => r.id === 'G').semitones);
  assert.equal(e.bandTuningCents, 0);

  const near = engineWithVocal(D_MAJOR, 'ska', 3);
  assert.equal(near.bandTuningCents, 0, 'near-concert takes stay at A=440');
});

test('overdubs do not pull band tuning off the lead take', () => {
  const e = engineWithVocal(D_MAJOR, 'ska', 18);
  const leadTune = e.bandTuningCents;
  const leadRoot = e.bassRootSemis;
  const overdub = sungPhrase({ bpm: 96, notes: shift(A_MINOR, -0.22), seed: 9 });
  e.tracks[1].setRaw(overdub.x);
  e.tracks[1].samples = overdub.x;
  e.tracks[1].sampleRate = SR;
  e.applyVoiceKey();
  assert.equal(e.bassRootSemis, leadRoot);
  assert.equal(e.bandTuningCents, leadTune);
  assert.equal(e.voiceKey.label, 'D');
});

test('offline mixdown applies the same cents offset as live playback', async () => {
  const log = [];
  installFakeOffline(log);
  const e = engineWithVocal(D_MAJOR, 'ska', 18);
  e.drumsOn = false;
  e.chopsOn = false;
  e.bassOn = true;
  e.bassVoice = 'synth';
  const spec = e.mixSpec();
  assert.ok(Math.abs(spec.tuningCents - 18) <= 3);
  log.length = 0;
  await bounceMix(spec);
  const tuned = log.filter((l) => l.name === 'Oscillator.frequency' && l.m === 'setValueAtTime').map((l) => l.v);
  assert.ok(tuned.length > 0, 'synth bass notes rendered');

  log.length = 0;
  await bounceMix({ ...spec, tuningCents: 0 });
  const plain = log.filter((l) => l.name === 'Oscillator.frequency' && l.m === 'setValueAtTime').map((l) => l.v);
  assert.equal(tuned.length, plain.length);
  const ratio = 2 ** (spec.tuningCents / 1200);
  for (let i = 0; i < tuned.length; i++) {
    assert.ok(Math.abs(tuned[i] / plain[i] - ratio) < 1e-6, `note ${i}: ${tuned[i]} / ${plain[i]}`);
  }
});

// ------------------------------------------------------------ tonic / mode lock

test('band stays on the sung tonic; major/minor colour follows the vocal', () => {
  assert.equal(bandRootForKey({ pc: 7, mode: 'major' }, 'minor').name, 'G');
  assert.equal(bandRootForKey({ pc: 7, mode: 'major' }, 'dorian').relative, false);
  assert.equal(bandScaleForKey({ mode: 'major' }, 'minor'), 'major');
  assert.equal(bandScaleForKey({ mode: 'major' }, 'dorian'), 'major');
  assert.equal(bandScaleForKey({ mode: 'major' }, 'phrygian'), 'major');
  assert.equal(bandScaleForKey({ mode: 'major' }, 'mixolydian'), 'mixolydian');
  assert.equal(bandScaleForKey({ mode: 'minor' }, 'major'), 'minor');
  assert.equal(bandScaleForKey({ mode: 'minor' }, 'mixolydian'), 'minor');
  assert.equal(formatSungKey({ name: 'G', mode: 'major' }, 18), 'G maj (+18¢)');
  assert.equal(formatSungKey({ name: 'A', mode: 'minor' }, -22), 'A min (−22¢)');
  assert.equal(formatSungKey({ name: 'D', mode: 'major' }, 0), 'D maj');
});

test('seed-0 signature lines and seeded grooves stay in the adapted scale', () => {
  const minorNative = buildArrangement({ drumPatternId: 'triphop', bassPatternId: 'triphop', bars: 4, grooveSeed: 0 });
  assert.ok(minorNative.bass.some((b) => b && ((b.semi % 12) + 12) % 12 === 3), 'signature trip-hop uses the minor 3rd');

  const majorised = buildArrangement({
    drumPatternId: 'triphop',
    bassPatternId: 'triphop',
    bars: 4,
    grooveSeed: 0,
    scaleName: 'major',
  });
  const major = new Set(scaleFor('triphop', 'major'));
  for (const b of majorised.bass) if (b) assert.ok(major.has(((b.semi % 12) + 12) % 12), 'seed0 bass ' + b.semi);
  for (const c of majorised.chops) if (c) for (const iv of c.ivs) assert.ok(major.has(((iv % 12) + 12) % 12), 'seed0 chop ' + iv);
  assert.ok(majorised.bass.some((b) => b && ((b.semi % 12) + 12) % 12 === 4), 'minor 3rd became major 3rd');

  for (const seed of [1, 3, 7]) {
    const g = buildArrangement({ drumPatternId: 'triphop', bassPatternId: 'triphop', bars: 4, grooveSeed: seed, scaleName: 'major' });
    for (const b of g.bass) if (b) assert.ok(major.has(((b.semi % 12) + 12) % 12), `seed ${seed} bass ${b.semi}`);
    for (const c of g.chops) if (c) for (const iv of c.ivs) assert.ok(major.has(((iv % 12) + 12) % 12));
  }

  const lick = buildLick({ vocal: null, bpm: 96, bars: 4, style: 'triphop', grooveSeed: 0, scaleName: 'major' });
  for (const e of lick) assert.ok(major.has(((e.semi % 12) + 12) % 12), 'lick ' + e.semi);

  assert.equal(adaptSemiToScale(3, scaleFor('ska', 'major')), 4);
  assert.equal(adaptSemiToScale(4, scaleFor('triphop', 'minor')), 3);
  assert.equal(adaptSemiToScale(1, scaleFor('techno', 'minor')), 2);
});

test('minor vocal prefers natural minor over phrygian unless a ♭2 is sung', () => {
  const natural = detectVoiceKey(sungPhrase({ bpm: 96, notes: A_MINOR, seed: 7 }).x, SR);
  assert.equal(natural.mode, 'minor');
  assert.equal(vocalHasFlatTwo(natural), false);
  assert.equal(bandScaleForKey(natural, 'phrygian'), 'minor');

  const sungFlat2 = detectVoiceKey(sungPhrase({ bpm: 96, notes: A_PHRYGIAN, seed: 4 }).x, SR);
  assert.equal(vocalHasFlatTwo(sungFlat2), true);
  assert.equal(bandScaleForKey(sungFlat2, 'phrygian'), 'phrygian');
});

test('engine: major vocal on a minor style keeps the sung tonic and major colour', () => {
  const e = engineWithVocal(D_MAJOR, 'triphop');
  assert.equal(e.bassRootSemis, BASS_ROOTS.find((r) => r.id === 'D').semitones);
  assert.equal(e.bandScaleName, 'major');
  const arr = e.arrangement();
  const major = new Set(scaleFor('triphop', 'major'));
  for (const b of arr.bass) if (b) assert.ok(major.has(((b.semi % 12) + 12) % 12), 'bass ' + b.semi);
});

// ------------------------------------------------------------ sample roots

test('bass sample zone roots are calibrated to the measured pitch', () => {
  const rootOf = (inst, name) => INSTRUMENTS[inst].zones.find((z) => z[0] === name)[1];
  assert.equal(rootOf('upright', 'upright_A2'), 44.76);
  assert.equal(rootOf('upright', 'upright_G1'), 31.18);
  assert.equal(rootOf('electric', 'ebass_As1'), 34.16);
  assert.equal(rootOf('electric', 'ebass_G1'), 31.11);
  assert.equal(rootOf('sub808', 'sub_808_boom'), 34.47);
  assert.equal(rootOf('synth', 'synth_bass_hard_C2'), 35.91);
  assert.equal(rootOf('synthThick', 'synth_bass_thick_C2'), 35.91);
  // Concert A2 should now sit near playback rate 1 on the calibrated upright zone.
  const z = zoneRateFor('upright', 45);
  assert.equal(z.name, 'upright_A2');
  assert.ok(Math.abs(z.rate - 2 ** ((45 - 44.76) / 12)) < 1e-12);
});

// ------------------------------------------------------------ confidence + wiring

test('low-confidence detections keep the previous band key', () => {
  const e = engineWithVocal(D_MAJOR, 'ska');
  const root = e.bassRootSemis;
  const chromatic = sungPhrase({
    bpm: 96,
    notes: [[0, 60], [1, 61], [2, 63], [3, 66], [4, 68], [5, 70], [6, 65], [7, 62, 1.2]],
    seed: 3,
  });
  const guess = detectVoiceKey(chromatic.x, SR);
  assert.ok(guess.found);
  assert.ok(guess.confidence < KEY_CONFIDENCE_MIN, 'confidence ' + guess.confidence);
  e.tracks[0].setRaw(chromatic.x);
  e.tracks[0].samples = chromatic.x;
  e.tracks[0].revision = (e.tracks[0].revision || 0) + 1;
  e._voiceKeyRev = null;
  e.applyVoiceKey();
  assert.equal(e.bassRootSemis, root, 'did not overwrite the band root');
  assert.match(e.keySyncReadout(), /No clear key/);
});

test('setBassPattern re-applies Voice Key Sync', () => {
  const e = engineWithVocal(D_MAJOR, 'ska');
  assert.equal(e.bandScaleName, 'major');
  e.bassRootSemis = BASS_ROOTS.find((r) => r.id === 'B').semitones; // simulate a stale relative-key root
  e.setBassPattern('triphop');
  assert.equal(e.bassRootSemis, BASS_ROOTS.find((r) => r.id === 'D').semitones);
  assert.equal(e.bandScaleName, 'major');
  assert.equal(e.keySync, true);
});
