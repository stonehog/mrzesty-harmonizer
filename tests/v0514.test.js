/**
 * v0.5.14: Bhangra, Raga Groove and Qawwali — catalog, arrangement, CC0 samples,
 * style pickers, and offline WAV bounce.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  STYLE_PROFILES,
  STYLE_KITS,
  getStyleProfile,
  getStyleKit,
  getDrumPattern,
  getBassPattern,
  getChopPattern,
  resolveBassVoice,
} from '../src/audio/kits.js';
import { SAMPLE_URLS } from '../src/audio/sampleManifest.js';
import { INSTRUMENTS, zoneRateFor } from '../src/audio/sampler.js';
import { buildArrangement, arrangementStats } from '../src/audio/groove.js';
import { applyMeter } from '../src/audio/meter.js';
import { bounceMix } from '../src/audio/mixdown.js';
import { SketchpadEngine } from '../src/audio/engine.js';
import { buildShellHtml } from '../src/ui/shellTemplate.js';
import { styleCycleIds } from '../src/ui/uxMode.js';
import { helpMarkdown } from '../src/ui/helpContent.js';
import { installSoftOfflineAudio } from './helpers/soft-offline-audio.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const NEW = {
  bhangra: { bpm: 102, swing: 0.4, label: 'Bhangra' },
  ragagroove: { bpm: 88, swing: 0.08, label: 'Raga Groove' },
  qawwali: { bpm: 108, swing: 0.06, label: 'Qawwali' },
};
const NEW_SAMPLES = [
  'tabla_bayan',
  'tabla_dayan',
  'tabla_na',
  'tabla_tas',
  'tabla_te',
  'tabla_dhec',
  'dhol_dagga',
  'dhol_tilli',
  'dholak_bass',
  'dholak_treble',
  'chimta',
  'tumbi_C5',
  'sitar_E3',
  'sitar_C4',
  'tanpura_E2',
  'harmonium_C4',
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
  };
}

function rms(samples) {
  let s = 0;
  for (let i = 0; i < samples.length; i++) s += samples[i] * samples[i];
  return Math.sqrt(s / Math.max(1, samples.length));
}

test('Bhangra, Raga Groove and Qawwali are registered with tempos, kits and UI labels', () => {
  for (const [id, spec] of Object.entries(NEW)) {
    const p = STYLE_PROFILES.find((s) => s.id === id);
    assert.ok(p, id);
    assert.equal(p.group, 'indian');
    assert.equal(p.shortName, spec.label);
    assert.equal(p.defaultBpm, spec.bpm);
    assert.ok(Math.abs(p.defaultSwing - spec.swing) < 1e-9, id + ' swing');
    assert.equal(getDrumPattern(id).id, id);
    assert.equal(getBassPattern(id).id, id);
    assert.ok(getChopPattern(id), id + ' chops');
    assert.ok(STYLE_KITS[id] && STYLE_KITS[id].kick && STYLE_KITS[id].bass, id + ' kit');
    assert.equal(getStyleProfile(id).id, id);
  }
  assert.equal(getChopPattern('bhangra').instrument, 'tumbi');
  assert.equal(getChopPattern('ragagroove').instrument, 'sitar');
  assert.equal(getChopPattern('qawwali').instrument, 'harmonium');
  assert.equal(resolveBassVoice('ragagroove').instrument, 'tanpura');
  assert.equal(STYLE_PROFILES.length, 23);
});

test('every new style arranges across feels, densities and time signatures', () => {
  for (const id of Object.keys(NEW)) {
    for (const bandFeel of ['half', 'normal', 'double']) {
      for (const variation of ['sparse', 'core', 'busy']) {
        const a = buildArrangement({ drumPatternId: id, bassPatternId: id, bandFeel, variation, bars: 4 });
        const st = arrangementStats(a);
        assert.ok(st.drumHits > 8 && st.bassNotes > 0 && st.chopHits > 0, `${id} ${bandFeel} ${variation}`);
        for (const d of a.drums) for (const v of Object.values(d)) assert.ok(Number.isFinite(v));
        for (const b of a.bass) if (b) assert.ok(Number.isFinite(b.semi) && b.gate > 0);
      }
    }
    for (const meter of ['4/4', '3/4', '6/8', '2/4']) {
      const built = buildArrangement({ drumPatternId: id, bassPatternId: id, bars: 4 });
      const a = applyMeter(built, meter);
      assert.ok(a.steps > 0 && a.drums.length === a.steps, `${id} ${meter}`);
      assert.ok(a.drums.some((d) => d.k > 0 || d.s > 0), `${id} ${meter} drums`);
      assert.ok(a.bass.some(Boolean), `${id} ${meter} bass`);
    }
  }
});

test('new CC0 samples exist as 44.1 kHz / 16-bit mono WAV and are licensed', () => {
  const licenses = readFileSync(join(ROOT, 'SAMPLES-LICENSES.md'), 'utf8');
  for (const name of NEW_SAMPLES) {
    assert.ok(SAMPLE_URLS[name], name + ' manifest');
    const path = join(ROOT, 'src/assets/samples', name + '.wav');
    assert.ok(existsSync(path), path);
    const info = wavInfo(path);
    assert.equal(info.channels, 1, name);
    assert.equal(info.sampleRate, 44100, name);
    assert.equal(info.bits, 16, name);
    assert.ok(info.bytes > 1000, name + ' too small');
    assert.match(licenses, new RegExp('`' + name + '\\.wav`'));
    assert.match(licenses, /CC0 1\.0/);
  }
  for (const kit of [getStyleKit('bhangra'), getStyleKit('ragagroove'), getStyleKit('qawwali')]) {
    for (const lane of [kit.kick, kit.snare, kit.hat, kit.bass]) assert.ok(lane);
  }
  assert.ok(INSTRUMENTS.tumbi && INSTRUMENTS.sitar && INSTRUMENTS.harmonium && INSTRUMENTS.tanpura);
  assert.equal(INSTRUMENTS.tanpura.zones[0][1], 39.67);
  const tuned = zoneRateFor('sitar', 60.13 + 0.18); // +18 cents
  assert.ok(tuned && Math.abs(tuned.rate - Math.pow(2, 0.18 / 12)) < 0.02);
});

test('style picker and Simple-mode cycler include the three Indian styles', () => {
  const html = buildShellHtml(new SketchpadEngine(), 'light', 'major');
  for (const id of Object.keys(NEW)) {
    assert.match(html, new RegExp(`data-mz-style="${id}"`));
    assert.ok(html.includes(NEW[id].label), NEW[id].label);
  }
  assert.match(html, /Indian styles/);
  const ids = styleCycleIds();
  for (const id of Object.keys(NEW)) assert.ok(ids.includes(id), id);
  const md = helpMarkdown();
  for (const n of ['Bhangra (102)', 'Raga Groove (88)', 'Qawwali (108)']) assert.ok(md.includes(n), n);
  assert.equal(readFileSync(join(ROOT, 'HOW-TO-USE.md'), 'utf8'), md);
});

test('offline WAV bounce renders finite, non-clipping, balanced audio for the new styles', async () => {
  installSoftOfflineAudio();
  const levels = [];
  for (const id of Object.keys(NEW)) {
    const e = new SketchpadEngine();
    e.ctx = { sampleRate: 44100, currentTime: 0, createBuffer(ch, len, sr) {
      const d = new Float32Array(len);
      return { numberOfChannels: ch, length: len, sampleRate: sr, duration: len / sr, getChannelData: () => d };
    } };
    e.init = async () => {};
    e.applyStyle(id);
    e.drumsOn = true;
    e.bassOn = true;
    e.chopsOn = true;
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
});

test('package version is 0.5.16', () => {
  const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
  assert.equal(pkg.version, '0.5.16');
});
