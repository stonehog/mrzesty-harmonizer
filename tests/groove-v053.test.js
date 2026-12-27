import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildArrangement,
  arrangementStats,
  buildLick,
  findVocalGaps,
  lickMidi,
  rollGrooveSeed,
  grooveLabel,
  scaleFor,
  BAND_FEELS,
  GROOVE_COUNT,
} from '../src/audio/groove.js';
import { STYLE_PROFILES, bassMidiFor } from '../src/audio/kits.js';
import { bounceMix } from '../src/audio/mixdown.js';
import { SketchpadEngine } from '../src/audio/engine.js';
import { HELP_STEPS, helpMarkdown } from '../src/ui/helpContent.js';
import { buildShellHtml } from '../src/ui/shellTemplate.js';
import { readFileSync } from 'node:fs';

const STYLES = STYLE_PROFILES.map((s) => s.id);
const SR = 44100;
const arr = (style, o = {}) => buildArrangement({ drumPatternId: style, bassPatternId: style, bars: 4, ...o });

function onsets(a, pick) {
  const out = [];
  for (let i = 0; i < a.steps; i++) if (pick(i)) out.push(i);
  return out;
}
const meanIoi = (xs) => (xs.length < 2 ? 64 : (xs[xs.length - 1] - xs[0]) / (xs.length - 1));
const bassSig = (a) => a.bass.map((b) => (b ? b.semi + ':' + b.gate.toFixed(1) : '.')).join(' ');
const chopSig = (a) => a.chops.map((c) => (c ? c.ivs.join(',') : '.')).join(' ');
const fillSnares = (a) => onsets(a, (i) => i >= (a.cycleBars - 1) * 16 + 8 && a.drums[i].s > 0).length;
const fillBass = (a) => onsets(a, (i) => i >= (a.cycleBars - 1) * 16 + 8 && !!a.bass[i]).length;

test('there are 23 styles (8 + 12 beats + 3 Indian) and all have drums, bass and a chop/keys part', () => {
  assert.equal(STYLES.length, 23);
  for (const s of STYLES) assert.ok(arr(s).chopPattern, s + ' chops');
});

// ---------------------------------------------------------------- Sparse / Normal / Dense

for (const style of STYLES) {
  test(`${style}: Sparse / Normal / Dense are clearly different arrangements`, () => {
    const sp = arrangementStats(arr(style, { variation: 'sparse' }));
    const no = arrangementStats(arr(style, { variation: 'core' }));
    const de = arrangementStats(arr(style, { variation: 'busy' }));
    // Event counts: sparse ≤ 60% of normal, dense ≥ 5% more than normal and ≥ 2.5× sparse.
    assert.ok(sp.total <= no.total * 0.6, `sparse ${sp.total} vs normal ${no.total}`);
    assert.ok(de.total >= no.total * 1.05, `dense ${de.total} vs normal ${no.total}`);
    assert.ok(de.total >= sp.total * 2.5, `dense ${de.total} vs sparse ${sp.total}`);
    // Bass: sparse = sustained roots (≤ 2 bass notes per bar, ≤ 3 pitches); dense = more pitches.
    assert.ok(sp.bassNotes <= 8 && sp.bassPitchVariety <= 3, `sparse bass ${sp.bassNotes}/${sp.bassPitchVariety}`);
    assert.ok(de.bassPitchVariety > no.bassPitchVariety, `pitches dense ${de.bassPitchVariety} vs ${no.bassPitchVariety}`);
    // Chops: sparse 1–2 stabs per bar, dense busier than normal.
    assert.ok(sp.chopHits >= 4 && sp.chopHits <= 8, `sparse chops ${sp.chopHits}`);
    assert.ok(de.chopHits > no.chopHits, `chops dense ${de.chopHits} vs ${no.chopHits}`);
    // Bar-4 turnaround: a drum fill (≥ 6 snare hits in the last two beats) + bass walk.
    const dA = arr(style, { variation: 'busy' });
    const nA = arr(style, { variation: 'core' });
    assert.ok(fillSnares(dA) >= 6 && fillSnares(dA) > fillSnares(nA), `fill ${fillSnares(dA)} vs ${fillSnares(nA)}`);
    assert.ok(fillBass(dA) >= 4, 'bass walk notes ' + fillBass(dA));
  });
}

// ---------------------------------------------------------------- Band feel

for (const style of STYLES) {
  test(`${style}: Half / Normal / Double band feel changes rhythmic spacing`, () => {
    const by = Object.fromEntries(BAND_FEELS.map((f) => [f.id, arr(style, { bandFeel: f.id })]));
    // Kick + backbeat spacing (steps between hits) and average bass note length (steps).
    const groove = (a) => meanIoi(onsets(a, (i) => a.drums[i].k > 0 || a.drums[i].s >= 0.85));
    const gate = (a) => {
      const g = a.bass.filter(Boolean).map((b) => b.gate);
      return g.reduce((x, y) => x + y, 0) / g.length;
    };
    assert.ok(gate(by.half) > gate(by.normal) && gate(by.double) < gate(by.normal), `gates ${gate(by.half)} ${gate(by.normal)} ${gate(by.double)}`);
    const bassIoi = (a) => meanIoi(onsets(a, (i) => !!a.bass[i]));
    assert.ok(bassIoi(by.half) > bassIoi(by.normal) * 1.3);
    const h = groove(by.half);
    const n = groove(by.normal);
    const d = groove(by.double);
    assert.ok(h > n * 1.3, `half ${h.toFixed(2)} vs normal ${n.toFixed(2)}`);
    assert.ok(d < n * 0.8, `double ${d.toFixed(2)} vs normal ${n.toFixed(2)}`);
    // Same loop grid either way (feel never changes the cycle / loop length).
    for (const a of Object.values(by)) assert.equal(a.steps, 64);
    // Double-time: energized 16th hats.
    const hats = (a) => onsets(a, (i) => a.drums[i].h > 0).length;
    assert.ok(hats(by.double) >= hats(by.normal) && hats(by.double) >= 48, 'double hats ' + hats(by.double));
  });
}

test('half-time puts the backbeat on beat 3; double-time puts snares on the “and”s', () => {
  const half = arr('triphop', { bandFeel: 'half' });
  const dbl = arr('triphop', { bandFeel: 'double' });
  const strong = (a) => onsets(a, (i) => a.drums[i].s >= 0.9);
  assert.deepEqual(strong(half), [8, 24, 40, 56]);
  assert.deepEqual(strong(dbl).slice(0, 4), [2, 6, 10, 14]);
  assert.ok(strong(arr('triphop')).includes(4));
});

function fakeCtx() {
  return {
    sampleRate: SR,
    createBuffer(ch, len, sr) {
      const d = new Float32Array(len);
      return { numberOfChannels: ch, length: len, sampleRate: sr, duration: len / sr, getChannelData: () => d };
    },
  };
}

test('band feel leaves the vocal take, Beat Sync alignment and loop length untouched', () => {
  const e = new SketchpadEngine();
  e.ctx = fakeCtx();
  const vocal = new Float32Array(Math.round(e.loopSeconds() * SR)).fill(0.1);
  e.tracks[0].setSamples(e.ctx, vocal, SR);
  const rev = e.tracks[0].revision;
  const loop = e.loopSeconds();
  for (const f of ['half', 'double', 'normal']) {
    e.setBandFeel(f);
    assert.equal(e.bandFeel, f);
    assert.equal(e.tracks[0].samples, vocal);
    assert.equal(e.tracks[0].revision, rev);
    assert.equal(e.loopSeconds(), loop);
    assert.equal(e.bpm, 84);
  }
});

// ---------------------------------------------------------------- Groove variations

for (const style of STYLES) {
  test(`${style}: 8 grooves give distinct, in-key basslines and chop parts`, () => {
    const grooves = Array.from({ length: GROOVE_COUNT }, (_, g) => arr(style, { grooveSeed: g }));
    assert.ok(new Set(grooves.map(bassSig)).size >= 7, 'bass variety');
    assert.ok(new Set(grooves.map(chopSig)).size >= 7, 'chop variety');
    const scale = new Set(scaleFor(style));
    for (const a of grooves.slice(1)) {
      for (const b of a.bass) if (b) assert.ok(scale.has(((b.semi % 12) + 12) % 12), `bass ${b.semi} out of scale`);
      for (const c of a.chops) if (c) for (const iv of c.ivs) assert.ok(scale.has(((iv % 12) + 12) % 12));
    }
    // Same seed → same groove (saved ideas reload identically).
    assert.equal(bassSig(arr(style, { grooveSeed: 3 })), bassSig(grooves[3]));
  });
}

test('bass octave −1 / 0 / +1 still shifts generated grooves by whole octaves', () => {
  const semi = arr('ska', { grooveSeed: 5 }).bass.find(Boolean).semi;
  assert.equal(bassMidiFor(semi, 0, 1) - bassMidiFor(semi, 0, 0), 12);
  assert.equal(bassMidiFor(semi, 0, 0) - bassMidiFor(semi, 0, -1), 12);
});

test('New Groove cycles #1..#8; a new take rolls a different seed', () => {
  const e = new SketchpadEngine();
  assert.equal(e.grooveLabel(), 'Groove #1');
  e.newGroove();
  assert.equal(e.grooveLabel(), 'Groove #2');
  for (let k = 0; k < 7; k++) e.newGroove();
  assert.equal(e.grooveLabel(), 'Groove #1');
  for (let s = 0; s < 8; s++) for (const r of [0, 0.3, 0.99]) assert.notEqual(rollGrooveSeed(s, () => r), s);
  assert.equal(grooveLabel(11), 'Groove #4');
});

test('recording a first take into an empty idea advances the groove seed', () => {
  const e = new SketchpadEngine();
  e.ctx = fakeCtx();
  e.beatSync = false;
  const before = e.grooveSeed;
  const samples = new Float32Array(SR * 2).fill(0.2);
  e.recording = true;
  e.capture = { stop: () => ({ samples, sampleRate: SR, durationSec: 2 }) };
  e._takeOffsetSamples = () => 0;
  e._finishRecord(false);
  assert.ok(e.tracks[0].hasAudio);
  assert.notEqual(e.grooveSeed, before);
});

// ---------------------------------------------------------------- Auto Lick

/** Vocal with bursts (singing) and quiet gaps, laid out on the loop timeline. */
function vocalWithGaps(loopSec, bursts) {
  const x = new Float32Array(Math.round(loopSec * SR));
  for (const [a, b] of bursts) {
    for (let i = Math.round(a * SR); i < Math.min(x.length, Math.round(b * SR)); i++) {
      x[i] = 0.5 * Math.sin((2 * Math.PI * 220 * i) / SR);
    }
  }
  return x;
}

const BPM = 84;
const STEP = 60 / BPM / 4;
const LOOP = 16 * 4 * STEP; // 4 bars ≈ 11.43 s
const BURSTS = [
  [0, 1.6],
  [2.6, 4.6],
  [5.5, 8.0],
  [9.2, 10.9],
];

test('findVocalGaps finds the breaths between phrases', () => {
  const gaps = findVocalGaps(vocalWithGaps(LOOP, BURSTS), SR, { loopSec: LOOP });
  assert.equal(gaps.length, 4);
  assert.ok(Math.abs(gaps[0][0] - 1.6) < 0.02 && Math.abs(gaps[0][1] - 2.6) < 0.02);
});

test('Auto Lick places 2–4 note answers inside quiet gaps, never over singing', () => {
  const vocal = vocalWithGaps(LOOP, BURSTS);
  for (const feel of ['half', 'normal', 'double']) {
    const ev = buildLick({ vocal, sampleRate: SR, bpm: BPM, bars: 4, style: 'triphop', grooveSeed: 2, bandFeel: feel });
    assert.ok(ev.length >= 4, feel + ' events ' + ev.length);
    assert.ok(ev.every((e) => !e.fallback));
    for (const e of ev) {
      const t0 = e.step * STEP;
      const t1 = t0 + e.durSteps * STEP;
      for (const [a, b] of BURSTS) assert.ok(t1 <= a + 1e-6 || t0 >= b - 1e-6, `${feel}: note ${t0.toFixed(2)}-${t1.toFixed(2)} hits singing ${a}-${b}`);
    }
    // Phrases of 2–4 notes per gap.
    const perGap = BURSTS.slice(0, -1).map(([, b], k) => ev.filter((e) => e.step * STEP >= b && e.step * STEP < BURSTS[k + 1][0]).length);
    for (const n of perGap) assert.ok(n === 0 || (n >= 2 && n <= 4), 'per gap ' + perGap);
  }
});

test('Auto Lick respects the key and changes with groove and feel', () => {
  const vocal = vocalWithGaps(LOOP, BURSTS);
  const base = { vocal, sampleRate: SR, bpm: BPM, bars: 4, style: 'ska', bandFeel: 'normal' };
  const ev = buildLick({ ...base, grooveSeed: 0 });
  for (const root of [0, 3, -5]) {
    const rootPc = (((45 + root) % 12) + 12) % 12;
    const pcs = new Set(scaleFor('ska').map((s) => (rootPc + s) % 12));
    for (const e of ev) assert.ok(pcs.has(lickMidi(e.semi, root) % 12), 'lick note in key');
  }
  const sig = (xs) => xs.map((e) => e.step + ':' + e.semi).join(' ');
  assert.notEqual(sig(buildLick({ ...base, grooveSeed: 1 })), sig(ev));
  assert.notEqual(sig(buildLick({ ...base, grooveSeed: 0, bandFeel: 'double' })), sig(ev));
});

test('Auto Lick falls back to a soft bar-4 turnaround lick with no vocal', () => {
  const ev = buildLick({ vocal: null, bpm: BPM, bars: 4, style: 'triphop', grooveSeed: 0 });
  assert.ok(ev.length >= 2 && ev.every((e) => e.fallback && e.step >= 48));
});

/** Minimal OfflineAudioContext stand-in that logs oscillator notes. */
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
          if (k === 'connect' || k === 'disconnect') return () => {};
          if (k === 'start' || k === 'stop') return () => {};
          if (typeof k === 'string' && /^(gain|frequency|Q|detune|playbackRate|threshold|knee|ratio|attack|release|delayTime|pan)$/.test(k)) {
            t[k] = param(kind + '.' + k);
            return t[k];
          }
          return undefined;
        },
        set(t, k, v) {
          t[k] = v;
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

test('Auto Lick + groove render into the WAV and TikTok / IG backing-track export', async () => {
  const log = [];
  installFakeOffline(log);
  const e = new SketchpadEngine();
  e.ctx = fakeCtx();
  e.init = async () => {};
  e.bpm = BPM;
  e.bars = 4;
  e.drumsOn = false;
  e.bassOn = false;
  e.chopsOn = false;
  e.tracks[0].setSamples(e.ctx, vocalWithGaps(LOOP, BURSTS), SR);
  e.syncTrackIndex = 0;
  e.setAutoLick(true);
  // v0.5.8: Trip-Hop's default keys voice is a (multi-oscillator) Rhodes; pin Vibes so each lick
  // note is exactly one oscillator and the render count below stays one note = one event.
  e.setChopsVoice('vibes');
  const ev = e.lickEvents();
  const spec = e.mixSpec();
  assert.ok(spec.lickPlan.some(Boolean));
  assert.equal(spec.grooveSeed, e.grooveSeed);
  assert.equal(spec.bandFeel, 'normal');
  const rendered = await bounceMix(spec);
  assert.equal(rendered.samples.length, Math.floor(LOOP * SR));
  const notes = log.filter((l) => l.name === 'Oscillator.frequency' && l.m === 'setValueAtTime');
  assert.equal(notes.length, ev.length, 'one rendered note per lick event');
  for (const n of notes) for (const [a, b] of BURSTS) assert.ok(n.t <= a || n.t >= b, 'rendered lick at ' + n.t);
  // exportBackingTrack (TikTok 15s) goes through the same bounce.
  log.length = 0;
  const bt = await e.exportBackingTrack('15s');
  assert.ok(bt.durationSec >= 14.9);
  assert.equal(log.filter((l) => l.name === 'Oscillator.frequency' && l.m === 'setValueAtTime').length, ev.length);
  // Off → nothing rendered.
  e.setAutoLick(false);
  log.length = 0;
  await bounceMix(e.mixSpec());
  assert.equal(log.filter((l) => l.name === 'Oscillator.frequency').length, 0);
});

// ---------------------------------------------------------------- persistence + UI + help

test('saved ideas persist bandFeel, grooveSeed and autoLick', async () => {
  const e = new SketchpadEngine();
  e.ctx = fakeCtx();
  e.init = async () => {};
  e.setBandFeel('half');
  e.newGroove();
  e.newGroove();
  e.setAutoLick(true);
  const snap = JSON.parse(JSON.stringify(e.snapshot()));
  assert.equal(snap.bandFeel, 'half');
  assert.equal(snap.grooveSeed, 2);
  assert.equal(snap.autoLick, true);
  const f = new SketchpadEngine();
  f.ctx = fakeCtx();
  f.init = async () => {};
  await f.applyIdea(snap);
  assert.equal(f.bandFeel, 'half');
  assert.equal(f.grooveLabel(), 'Groove #3');
  assert.equal(f.autoLick, true);
  assert.equal(f.arrangement().key, e.arrangement().key);
  await f.applyIdea({ ...snap, bandFeel: undefined, grooveSeed: undefined, autoLick: undefined });
  assert.equal(f.bandFeel, 'normal');
  assert.equal(f.grooveSeed, 0);
  assert.equal(f.autoLick, false);
});

test('Stage 2 shows Feel (Half · Normal · Double), New Groove and Auto Lick', () => {
  const html = buildShellHtml(new SketchpadEngine(), 'light', 'major');
  for (const f of ['half', 'normal', 'double']) assert.match(html, new RegExp(`data-mz-feel="${f}"`));
  assert.match(html, /id="mz-newgroove"[^>]*>New Groove/);
  assert.match(html, /Groove #1/);
  assert.match(html, /id="mz-autolick"/);
  assert.match(html, /MrZesty v0\.5\.\d/);
  const ctl = readFileSync(new URL('../src/ui/shellController.js', import.meta.url), 'utf8');
  // v0.5.4: Feel lives on Stage 2 only (no duplicate Band feel card in Studio Controls).
  assert.doesNotMatch(ctl, /'Band feel'/);
  assert.match(ctl, /'Groove & lick'/);
  // One delegated click handler (registered once at mount, never inside a re-render).
  assert.equal(ctl.split("root.addEventListener('click'").length - 1, 1);
  const body = ctl.slice(ctl.indexOf('function syncExperiment'), ctl.indexOf('function syncAll'));
  assert.ok(!/addEventListener/.test(body));
});

test('Help explains Feel, Sparse / Normal / Dense, New Groove and Auto Lick', () => {
  const md = helpMarkdown();
  for (const w of ['Half', 'Double', 'Sparse', 'Dense', 'New Groove', 'Auto Lick', 'bar 4']) assert.ok(md.includes(w), w);
  assert.ok(HELP_STEPS.some((s) => /Feel, Density, New Groove and Auto Lick/.test(s.title)));
  assert.equal(readFileSync(new URL('../HOW-TO-USE.md', import.meta.url), 'utf8'), md);
});
