/**
 * v0.5.6: ten new built-in beats + the Beat Pad ("My Beat").
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  STYLE_PROFILES,
  STYLE_KITS,
  getStyleProfile,
  getStyleKit,
  getDrumPattern,
  getBassPattern,
  getChopPattern,
  chopPatternFor,
  resolveChopVoice,
  resolveBassVoice,
  scheduleArrangedStep,
  playPadSound,
} from '../src/audio/kits.js';
import { buildArrangement, arrangementStats, scaleFor, STYLE_SCALES, lickInstrument } from '../src/audio/groove.js';
import { SAMPLE_URLS } from '../src/audio/sampleManifest.js';
import {
  PAD_ROWS,
  PAD_KITS,
  PAD_PRESETS,
  PAD_STEPS,
  PAD_STORAGE_KEY,
  emptyPad,
  normalizePad,
  togglePadStep,
  setPadStep,
  padToDrumPattern,
  padIsEmpty,
  quantizeTap,
  loadSavedPads,
  savePad,
  deleteSavedPad,
} from '../src/audio/beatPad.js';
import { SketchpadEngine } from '../src/audio/engine.js';
import { bounceMix } from '../src/audio/mixdown.js';

const NEW_BEATS = {
  trap: [130, 150],
  drill: [138, 146],
  phonk: [120, 140],
  boombap: [84, 96],
  lofi: [70, 90],
  reggaeton: [88, 100],
  afrobeats: [98, 112],
  house: [118, 128],
  jerseyclub: [130, 145],
  gfunk: [88, 100],
};

// ---------------------------------------------------------------- new beats

test('ten new beats are in the catalog with genre-typical tempos', () => {
  for (const [id, [lo, hi]] of Object.entries(NEW_BEATS)) {
    const p = STYLE_PROFILES.find((s) => s.id === id);
    assert.ok(p, id);
    assert.equal(p.group, 'beats', id);
    assert.ok(p.defaultBpm >= lo && p.defaultBpm <= hi, `${id} ${p.defaultBpm}`);
    assert.ok(p.shortName && p.badge && p.title && p.timbreDesc, id);
    assert.equal(getDrumPattern(id).id, id);
    assert.equal(getBassPattern(id).id, id);
    assert.ok(getChopPattern(id), id + ' chops');
    assert.ok(STYLE_SCALES[id], id + ' scale');
  }
  // Boom Bap is a real style now; old aliases still work.
  assert.equal(getStyleProfile('boombap').id, 'boombap');
  assert.equal(getStyleProfile('funk').id, 'acidjazz');
});

test('every kit lane (incl. new beats and pad kits) points at a bundled sample', () => {
  const lanes = ['kick', 'snare', 'ghost', 'hat', 'open', 'perc1', 'perc2', 'clap'];
  for (const [id, kit] of Object.entries(STYLE_KITS)) {
    for (const lane of lanes) {
      if (!kit[lane]) continue;
      if (kit[lane].chord) continue;
      for (const s of [].concat(kit[lane].s)) assert.ok(SAMPLE_URLS[s], `${id}.${lane}: ${s}`);
    }
    assert.ok(['upright', 'electric', 'synth', 'sub808', 'tanpura', 'sitarBass', 'harmoniumBass'].includes(resolveBassVoice(id).instrument), id);
  }
});

test('new beats arrange cleanly in every feel and density', () => {
  for (const id of Object.keys(NEW_BEATS)) {
    for (const bandFeel of ['half', 'normal', 'double']) {
      for (const variation of ['sparse', 'core', 'busy']) {
        const a = buildArrangement({ drumPatternId: id, bassPatternId: id, bandFeel, variation, bars: 4 });
        const st = arrangementStats(a);
        assert.ok(st.drumHits > 8 && st.bassNotes > 0 && st.chopHits > 0, `${id} ${bandFeel} ${variation}`);
        for (const d of a.drums) for (const v of Object.values(d)) assert.ok(Number.isFinite(v));
        for (const b of a.bass) if (b) assert.ok(Number.isFinite(b.semi) && b.gate > 0);
      }
    }
    assert.ok(scaleFor(id).length === 7);
    assert.ok(typeof lickInstrument(id) === 'string');
  }
});

test('phonk chops use the new cowbell "bell" synth and it renders', () => {
  const v = resolveChopVoice(getChopPattern('phonk'), 'auto');
  assert.equal(v.instrument, 'bell');
  assert.equal(v.synth, true);
  const log = [];
  const ctx = fakeAudio(log);
  const a = buildArrangement({ drumPatternId: 'phonk', bassPatternId: 'phonk', bars: 4 });
  const i = a.chops.findIndex(Boolean);
  scheduleArrangedStep({ ctx, kitDest: ctx.destination, time: 1, stepInBar: i % 16, stepIndex: i, drumsOn: false, bassOn: false, chopsOn: true, stepSec: 0.11, arrangement: a, loopSteps: 64 });
  assert.ok(log.some((l) => l.kind === 'Oscillator'), 'bell oscillators created');
});

// ---------------------------------------------------------------- Beat Pad data

test('pad: 8 rows x 16 steps, presets and kits are valid', () => {
  assert.equal(PAD_STEPS, 16);
  assert.deepEqual(PAD_ROWS.map((r) => r.id), ['kick', 'snare', 'clap', 'hat', 'open', 'rim', 'shaker', 'scratch']);
  for (const k of PAD_KITS) assert.ok(STYLE_KITS[k.id] && STYLE_KITS[k.id].clap, k.id);
  for (const p of PAD_PRESETS) {
    const pad = emptyPad(p.id);
    assert.equal(pad.kit, p.kit);
    assert.equal(pad.bpm, p.bpm);
    for (const r of PAD_ROWS) assert.equal(pad.rows[r.id].length, 16);
    assert.equal(padIsEmpty(pad), p.id === 'empty');
  }
});

test('pad: normalize, toggle and set are safe and immutable', () => {
  const junk = normalizePad({ kit: 'nope', bpm: 999, rows: { kick: [1, 'x', 0], bogus: [1] }, name: '' });
  assert.equal(junk.kit, 'pad808');
  assert.equal(junk.bpm, 180);
  assert.equal(junk.name, 'My Beat');
  assert.deepEqual(junk.rows.kick.slice(0, 4), [1, 1, 0, 0]);
  assert.equal(junk.rows.bogus, undefined);
  const a = emptyPad('empty');
  const b = togglePadStep(a, 'snare', 4);
  assert.equal(a.rows.snare[4], 0);
  assert.equal(b.rows.snare[4], 1);
  assert.equal(togglePadStep(b, 'snare', 4).rows.snare[4], 0);
  assert.equal(setPadStep(b, 'snare', 4, true).rows.snare[4], 1);
  assert.deepEqual(togglePadStep(a, 'snare', 99), a);
});

test('pad → drum pattern: built-in lane encoding (open hat, rim+shaker, clap lane), 2 bars', () => {
  let pad = emptyPad('empty');
  pad = togglePadStep(pad, 'kick', 0);
  pad = togglePadStep(pad, 'snare', 4);
  pad = togglePadStep(pad, 'clap', 12);
  pad = togglePadStep(pad, 'hat', 2);
  pad = togglePadStep(pad, 'open', 6);
  pad = togglePadStep(pad, 'hat', 6);
  pad = togglePadStep(pad, 'rim', 10);
  pad = togglePadStep(pad, 'shaker', 10);
  pad = togglePadStep(pad, 'shaker', 11);
  const d = padToDrumPattern(pad);
  assert.equal(d.id, 'pad');
  assert.equal(d.style, 'pad808');
  for (const lane of ['kick', 'snare', 'clap', 'hat', 'perc']) assert.equal(d[lane].length, 32);
  assert.ok(d.kick[0] > 1 && d.kick[16] > 1);
  assert.ok(d.snare[4] >= 0.5, 'snare is a main hit, not a ghost');
  assert.ok(d.clap[12] > 0 && d.clap[28] > 0);
  assert.ok(d.hat[2] > 0 && d.hat[2] < 1.5);
  assert.ok(d.hat[6] >= 1.5, 'open hat wins');
  assert.equal(d.perc[10], 3);
  assert.equal(d.perc[11], 2);
  assert.equal(d.defaultSwing, 0);
  assert.ok(padToDrumPattern({ ...pad, swing: true }).defaultSwing > 0);
});

test('pad: live taps quantize to the nearest 16th and wrap at the bar', () => {
  const step = 0.125;
  assert.equal(quantizeTap(10, 10, step), 0);
  assert.equal(quantizeTap(10 + 4 * step + 0.05, 10, step), 4);
  assert.equal(quantizeTap(10 + 4 * step + 0.07, 10, step), 5);
  assert.equal(quantizeTap(10 + 15.6 * step, 10, step), 0);
  assert.equal(quantizeTap(10 + 17 * step, 10, step), 1);
});

test('pad: saved pads round-trip through localStorage, newest first', () => {
  const store = memStorage();
  assert.deepEqual(loadSavedPads(store), []);
  const a = savePad({ ...emptyPad('trap'), name: 'Trap one' }, store, 1);
  const b = savePad({ ...emptyPad('house'), name: 'House one' }, store, 2);
  let list = loadSavedPads(store);
  assert.deepEqual(list.map((p) => p.name), ['House one', 'Trap one']);
  savePad({ ...a, name: 'Trap renamed' }, store, 3);
  list = loadSavedPads(store);
  assert.deepEqual(list.map((p) => p.name), ['Trap renamed', 'House one']);
  assert.deepEqual(list[0].rows, emptyPad('trap').rows);
  deleteSavedPad(b.id, store);
  assert.deepEqual(loadSavedPads(store).map((p) => p.name), ['Trap renamed']);
  store.setItem(PAD_STORAGE_KEY, '{oops');
  assert.deepEqual(loadSavedPads(store), []);
});

// ---------------------------------------------------------------- Beat Pad in the band

test('pad arrangement: clap lane, chops & bass follow the style, sparse keeps the backbeat', () => {
  const pad = emptyPad('trap');
  const a = buildArrangement({ drumPatternId: 'pad', bassPatternId: 'lofi', padPattern: pad, bars: 4 });
  assert.equal(a.drumStyle, 'pad808');
  assert.equal(a.bassStyle, 'lofi');
  assert.equal(a.chopPattern, getChopPattern('lofi'));
  assert.equal(chopPatternFor('pad', 'lofi'), getChopPattern('lofi'));
  assert.ok(a.drums[8].c > 0 && a.drums[24].c > 0, 'claps on beat 3');
  assert.ok(a.drums[0].k > 0);
  const sp = buildArrangement({ drumPatternId: 'pad', bassPatternId: 'lofi', padPattern: pad, bars: 4, variation: 'sparse' });
  assert.ok(sp.drums.slice(0, 16).some((d) => d.c > 0 || d.s > 0), 'sparse keeps the backbeat');
  const dbl = buildArrangement({ drumPatternId: 'pad', bassPatternId: 'lofi', padPattern: pad, bars: 4, bandFeel: 'double' });
  assert.ok(dbl.drums.some((d) => d.c > 0));
  // A different pad gives different drums.
  const b = buildArrangement({ drumPatternId: 'pad', bassPatternId: 'lofi', padPattern: emptyPad('house'), bars: 4 });
  assert.notDeepEqual(b.drums, a.drums);
});

test('engine: Use as my beat → drums from the pad, tempo from the pad (unless a take holds it)', () => {
  const e = new SketchpadEngine();
  e.ctx = fakeCtx();
  e.applyStyle('lofi');
  const pad = emptyPad('trap');
  e.useBeatPad(pad);
  assert.equal(e.drumPatternId, 'pad');
  assert.equal(e.bassPatternId, 'lofi');
  assert.equal(e.usingBeatPad(), true);
  assert.equal(e.bpm, 140);
  assert.equal(getStyleProfile(e.drumPatternId).shortName, 'My Beat');
  const k1 = e.arrangement();
  assert.equal(k1.drumStyle, 'pad808');
  // Editing the pad updates the band live (new arrangement).
  e.setPadPattern(togglePadStep(pad, 'kick', 3));
  const k2 = e.arrangement();
  assert.notEqual(k1, k2);
  assert.ok(k2.drums[3].k > 0);
  // With a recorded take, the pad does not move the tempo.
  const f = new SketchpadEngine();
  f.ctx = fakeCtx();
  f.bpm = 92;
  f.tracks[0].setSamples(f.ctx, new Float32Array(44100).fill(0.1), 44100);
  f.beatSync = false;
  assert.equal(f.useBeatPad(emptyPad('house')), false);
  assert.equal(f.bpm, 92);
  // Picking a style leaves the pad.
  e.applyStyle('house');
  assert.equal(e.drumPatternId, 'house');
});

test('engine: the pad is saved with an idea and restored', async () => {
  const e = new SketchpadEngine();
  e.ctx = fakeCtx();
  e.init = async () => {};
  const pad = { ...emptyPad('boombap'), name: 'Dusty' };
  e.useBeatPad(pad);
  const snap = JSON.parse(JSON.stringify(e.snapshot()));
  assert.equal(snap.drumPatternId, 'pad');
  assert.equal(snap.padPattern.name, 'Dusty');
  const f = new SketchpadEngine();
  f.ctx = fakeCtx();
  f.init = async () => {};
  await f.applyIdea(snap);
  assert.equal(f.drumPatternId, 'pad');
  assert.deepEqual(f.padPattern.rows, pad.rows);
  assert.equal(f.arrangement().drumStyle, 'padboombap');
});

test('export: the WAV bounce renders the pad beat (spec carries the pad)', async () => {
  const log = [];
  installFakeOffline(log);
  const e = new SketchpadEngine();
  e.ctx = fakeCtx();
  e.init = async () => {};
  e.applyStyle('lofi');
  e.drumsOn = true;
  e.bassOn = false;
  e.chopsOn = false;
  e.useBeatPad(emptyPad('empty'));
  const spec = e.mixSpec();
  assert.equal(spec.drumPatternId, 'pad');
  assert.ok(spec.padPattern);
  await bounceMix({ ...spec, durationSec: 2 });
  const emptyCount = log.length;
  log.length = 0;
  e.setPadPattern(emptyPad('house'));
  await bounceMix({ ...e.mixSpec(), durationSec: 2 });
  assert.ok(log.length > emptyCount + 20, `pad hits rendered (${log.length} vs ${emptyCount})`);
});

test('live pads play a sound now (synth fallback without samples)', () => {
  const log = [];
  const ctx = fakeAudio(log);
  for (const r of PAD_ROWS) {
    log.length = 0;
    assert.equal(playPadSound(ctx, ctx.destination, 'pad808', r.id, 0.5), true, r.id);
    assert.ok(log.length > 0, r.id);
  }
  assert.equal(playPadSound(ctx, ctx.destination, 'pad808', 'nope', 0.5), false);
  assert.ok(getStyleKit('padhouse').clap);
});

// ---------------------------------------------------------------- helpers

function memStorage() {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) };
}

function fakeCtx() {
  return {
    sampleRate: 44100,
    currentTime: 0,
    createBuffer(ch, len, sr) {
      const d = new Float32Array(len);
      return { numberOfChannels: ch, length: len, sampleRate: sr, duration: len / sr, getChannelData: () => d };
    },
  };
}

function fakeAudio(log) {
  const param = () => {
    const p = { value: 0 };
    for (const m of ['setValueAtTime', 'linearRampToValueAtTime', 'exponentialRampToValueAtTime', 'setTargetAtTime', 'cancelScheduledValues']) p[m] = () => p;
    return p;
  };
  const node = (kind) =>
    new Proxy(
      { kind },
      {
        get(t, k) {
          if (k in t) return t[k];
          if (k === 'connect' || k === 'disconnect' || k === 'start' || k === 'stop') return () => {};
          if (typeof k === 'string' && /^(gain|frequency|Q|detune|playbackRate|threshold|knee|ratio|attack|release|delayTime|pan|offset)$/.test(k)) return (t[k] = param());
          return undefined;
        },
        set(t, k, v) {
          t[k] = v;
          return true;
        },
      },
    );
  const ctx = {
    sampleRate: 44100,
    currentTime: 0,
    destination: node('dest'),
    createBuffer(ch, len, sr) {
      const d = new Float32Array(len);
      return { numberOfChannels: ch, length: len, sampleRate: sr, duration: len / sr, getChannelData: () => d };
    },
  };
  return new Proxy(ctx, {
    get(t, k) {
      if (k in t) return t[k];
      if (typeof k === 'string' && k.startsWith('create')) {
        return () => {
          log.push({ kind: k.slice(6) });
          return node(k.slice(6));
        };
      }
      return undefined;
    },
  });
}

function installFakeOffline(log) {
  globalThis.OfflineAudioContext = class {
    constructor(ch, len, sr) {
      const a = fakeAudio(log);
      a.length = len;
      return new Proxy(a, {
        get(t, k) {
          if (k === 'length') return len;
          if (k === 'sampleRate') return sr;
          if (k === 'startRendering') return async () => t.createBuffer(1, len, sr);
          return t[k];
        },
      });
    }
  };
}
