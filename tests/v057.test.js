/**
 * v0.5.7: Downtempo + Emo Indie beats, record scratches (style fills + Beat Pad row),
 * New Take / Redo last take / Start from Scratch.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  STYLE_PROFILES,
  getStyleProfile,
  getDrumPattern,
  getBassPattern,
  getChopPattern,
  playPadSound,
} from '../src/audio/kits.js';
import { buildArrangement, arrangementStats, SCRATCH_FILL_STYLES } from '../src/audio/groove.js';
import { playScratch, SCRATCH_VARIANTS } from '../src/audio/scratch.js';
import { PAD_ROWS, emptyPad, normalizePad, togglePadStep, padToDrumPattern, savePad, loadSavedPads } from '../src/audio/beatPad.js';
import { SketchpadEngine } from '../src/audio/engine.js';
import { bounceMix } from '../src/audio/mixdown.js';
import { stageReducer, initialStageState } from '../src/ui/stage.js';
import { buildShellHtml } from '../src/ui/shellTemplate.js';
import { TIPS, tipIdsIn } from '../src/ui/tips.js';
import { helpMarkdown } from '../src/ui/helpContent.js';

const html = buildShellHtml(new SketchpadEngine(), 'light', 'major');

// ---------------------------------------------------------------- new beats

test('Downtempo (92 BPM, swung) and Emo Indie (86 BPM) are in the New beats group', () => {
  const dt = STYLE_PROFILES.find((s) => s.id === 'downtempo');
  const ei = STYLE_PROFILES.find((s) => s.id === 'emoindie');
  assert.ok(dt && ei);
  for (const p of [dt, ei]) {
    assert.equal(p.group, 'beats');
    assert.equal(getDrumPattern(p.id).id, p.id);
    assert.equal(getBassPattern(p.id).id, p.id);
    assert.ok(getChopPattern(p.id));
  }
  assert.ok(dt.defaultBpm >= 90 && dt.defaultBpm <= 95);
  assert.ok(dt.defaultSwing >= 0.25, 'lazy swung breaks');
  assert.ok(ei.defaultBpm >= 80 && ei.defaultBpm <= 90);
  // Downtempo rimshots: rim on the perc lane on beats 2 & 4.
  const d = getDrumPattern('downtempo');
  assert.equal(d.perc[4], 1);
  assert.equal(d.perc[12], 1);
  // Emo indie: half-time backbeat (snare on 3) and a heavy kick on 1.
  const e = getDrumPattern('emoindie');
  assert.ok(e.snare[8] >= 1 && e.snare[24] >= 1);
  assert.ok(e.snare[4] === 0 && e.snare[12] === 0);
  assert.ok(e.kick[0] >= 1.1);
  assert.equal(STYLE_PROFILES.filter((s) => s.group === 'beats').length, 12);
});

test('new beats arrange and export with Beat Sync-safe arrangement in every feel', async () => {
  for (const id of ['downtempo', 'emoindie']) {
    for (const bandFeel of ['half', 'normal', 'double']) {
      const st = arrangementStats(buildArrangement({ drumPatternId: id, bassPatternId: id, bandFeel, bars: 4 }));
      assert.ok(st.drumHits > 8 && st.bassNotes > 0 && st.chopHits > 0, `${id} ${bandFeel}`);
    }
  }
});

// ---------------------------------------------------------------- scratches

const scratches = (a) => a.drums.map((d, i) => (d.x > 0 ? i : -1)).filter((i) => i >= 0);

test('scratch fills: occasional, only in Trip-Hop, Acid Jazz and Downtempo, never in Sparse', () => {
  assert.deepEqual(SCRATCH_FILL_STYLES, ['triphop', 'acidjazz', 'downtempo']);
  for (const id of STYLE_PROFILES.map((s) => s.id)) {
    const seedsWith = [];
    for (let g = 0; g < 8; g++) {
      const a = buildArrangement({ drumPatternId: id, bassPatternId: id, grooveSeed: g, bars: 4 });
      const xs = scratches(a);
      if (xs.length) {
        seedsWith.push(g);
        assert.ok(xs.every((i) => i >= 48), `${id}: scratch only in the last bar of the cycle`);
      }
      const sp = buildArrangement({ drumPatternId: id, bassPatternId: id, grooveSeed: g, bars: 4, variation: 'sparse' });
      assert.equal(scratches(sp).length, 0, `${id} sparse has no scratch fill`);
    }
    if (SCRATCH_FILL_STYLES.includes(id)) {
      assert.ok(seedsWith.length >= 1 && seedsWith.length <= 3, `${id}: occasional (${seedsWith})`);
    } else {
      assert.equal(seedsWith.length, 0, `${id}: no scratch fill`);
    }
  }
});

test('synthesized scratch: tone + noise with pitch sweep and fader chops, three variants', () => {
  assert.equal(SCRATCH_VARIANTS.length, 3);
  for (const v of [1, 2, 3]) {
    const log = [];
    const ctx = fakeAudio(log);
    assert.equal(playScratch(ctx, ctx.destination, 0.5, v, 1), true);
    assert.ok(log.filter((k) => k === 'Oscillator').length >= 1, 'tone');
    assert.ok(log.filter((k) => k === 'BufferSource').length >= 1, 'noise');
    assert.ok(log.filter((k) => k === 'curve').length >= 2, 'pitch sweep on tone and noise');
  }
});

test('Beat Pad: Scratch row is saved, played by the band and rendered into exports', async () => {
  assert.deepEqual(PAD_ROWS.map((r) => r.id), ['kick', 'snare', 'clap', 'hat', 'open', 'rim', 'shaker', 'scratch']);
  let pad = emptyPad('basic');
  pad = togglePadStep(pad, 'scratch', 14);
  assert.equal(pad.rows.scratch[14], 1);
  const d = padToDrumPattern(pad);
  assert.equal(d.scratch[14], 1);
  assert.equal(d.scratch[30], 1, 'repeated in bar 2');
  const a = buildArrangement({ drumPatternId: 'pad', bassPatternId: 'triphop', padPattern: pad, bars: 4 });
  assert.deepEqual(scratches(a), [14, 30, 46, 62]);
  const sparse = buildArrangement({ drumPatternId: 'pad', bassPatternId: 'triphop', padPattern: pad, bars: 4, variation: 'sparse' });
  assert.ok(scratches(sparse).length > 0, 'a placed scratch survives Sparse');
  // live pad
  const log = [];
  const ctx = fakeAudio(log);
  assert.equal(playPadSound(ctx, ctx.destination, 'pad808', 'scratch', 0.1), true);
  assert.ok(log.includes('Oscillator'));
  // saved pads round-trip the scratch row
  const store = memStorage();
  const saved = savePad({ ...pad, name: 'Scratchy' }, store);
  assert.equal(loadSavedPads(store)[0].rows.scratch[14], 1);
  assert.equal(normalizePad(saved).rows.scratch.length, 16);
  // export
  const elog = [];
  installFakeOffline(elog);
  const e = new SketchpadEngine();
  e.ctx = fakeCtx();
  e.init = async () => {};
  e.drumsOn = true;
  e.bassOn = false;
  e.chopsOn = false;
  e.useBeatPad(pad);
  await bounceMix({ ...e.mixSpec(), durationSec: 3 });
  const withScratch = elog.filter((k) => k === 'Oscillator').length;
  elog.length = 0;
  e.setPadPattern(togglePadStep(pad, 'scratch', 14));
  await bounceMix({ ...e.mixSpec(), durationSec: 3 });
  assert.ok(withScratch > elog.filter((k) => k === 'Oscillator').length, 'scratch rendered in the WAV');
});

// ---------------------------------------------------------------- takes

function fakeTrackAudio(e, i) {
  e.tracks[i].setSamples(e.ctx, new Float32Array(44100).fill(0.1), 44100);
}

test('New Take keeps earlier recordings (they play along); recording again targets the armed lane', () => {
  const e = new SketchpadEngine();
  e.ctx = fakeCtx();
  fakeTrackAudio(e, 0);
  const s = stageReducer({ ...initialStageState(), stage: 'experiment', hasTake: true }, { type: 'NEW_TAKE' });
  assert.equal(s.stage, 'capture');
  assert.equal(e.tracks[0].hasAudio, true, 'New Take does not delete the take');
  assert.equal(e.armedIndex, 0, 'the armed lane is still Vox 1, so the next take replaces it');
});

test('Redo last take removes only the most recent recording and arms its lane', () => {
  const e = new SketchpadEngine();
  e.ctx = fakeCtx();
  fakeTrackAudio(e, 0);
  fakeTrackAudio(e, 1);
  e._lastRecordedLane = 1;
  e.armTrack(2);
  assert.equal(e.redoLastTake(), 1);
  assert.equal(e.tracks[0].hasAudio, true);
  assert.equal(e.tracks[1].hasAudio, false);
  assert.equal(e.armedIndex, 1);
  // unknown last lane → the highest lane with audio
  e._lastRecordedLane = -1;
  assert.equal(e.redoLastTake(), 0);
  assert.equal(e.hasRecordedVocals(), false);
  assert.equal(e.armedIndex, 0);
});

test('Start from Scratch clears every take and resets the session; saved Beat Pad beats stay', () => {
  const store = memStorage();
  savePad({ ...emptyPad('trap'), name: 'Keep me' }, store);
  const e = new SketchpadEngine();
  e.ctx = fakeCtx();
  fakeTrackAudio(e, 0);
  fakeTrackAudio(e, 2);
  e.applyStyle('house');
  e.setBandFeel('double');
  e.newGroove();
  e.setAutoLick(true);
  e.setVariation('busy');
  e.armTrack(2);
  e.startFresh();
  assert.equal(e.hasRecordedVocals(), false);
  assert.equal(e.armedIndex, 0);
  assert.equal(e.drumPatternId, 'triphop');
  assert.equal(e.bassPatternId, 'triphop');
  assert.equal(e.bpm, 84);
  assert.equal(e.bandFeel, 'normal');
  assert.equal(e.grooveSeed, 0);
  assert.equal(e.autoLick, false);
  assert.equal(e.variation, 'core');
  assert.equal(e.playing, false);
  assert.equal(loadSavedPads(store).length, 1);
  const s = stageReducer({ ...initialStageState(), stage: 'experiment', hasTake: true, studioOpen: true }, { type: 'START_FRESH' });
  assert.equal(s.stage, 'capture');
  assert.equal(s.hasTake, false);
  assert.equal(s.studioOpen, false);
});

test('UI: Redo last take + danger-styled Start from Scratch (with confirm) + lane note; tips', () => {
  assert.match(html, /id="mz-redo"[^>]*>&#8634; Redo last take/);
  assert.match(html, /id="mz-scratch" class="mz-danger">Start from Scratch/);
  assert.match(html, /id="mz-lane-note"/);
  const ctl = readFileSync(new URL('../src/ui/shellController.js', import.meta.url), 'utf8');
  assert.match(ctl, /confirm\('Start from scratch\?/);
  assert.match(ctl, /engine\.startFresh\(\)/);
  assert.match(ctl, /engine\.redoLastTake\(\)/);
  const ids = tipIdsIn(html);
  for (const id of ['newTake', 'redo', 'startScratch']) assert.ok(ids.includes(id), id);
  assert.match(TIPS.newTake[1], /replaces/);
  assert.doesNotMatch(TIPS.newTake[1], /Throws away/);
  const css = readFileSync(new URL('../src/styles/mz.css', import.meta.url), 'utf8');
  assert.match(css, /\.mz-danger\s*{[^}]*border:\s*1\.5px solid var\(--mz-danger\)/);
  assert.equal(getStyleProfile('downtempo').shortName, 'Downtempo');
});

test('Help explains New Take, Redo last take, Start from Scratch, scratches and the two beats', () => {
  const md = helpMarkdown();
  for (const n of ['Redo last take', 'Start from Scratch', 'replaces it', 'record scratch', 'Downtempo (92)', 'Emo Indie (86)', 'Scratch)']) {
    assert.ok(md.includes(n), 'help missing ' + n);
  }
  assert.equal(readFileSync(new URL('../HOW-TO-USE.md', import.meta.url), 'utf8'), md);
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
    p.setValueCurveAtTime = () => {
      log.push('curve');
      return p;
    };
    return p;
  };
  const node = (kind) =>
    new Proxy(
      { kind },
      {
        get(t, k) {
          if (k in t) return t[k];
          if (k === 'connect' || k === 'disconnect' || k === 'start' || k === 'stop') return () => {};
          if (typeof k === 'string' && /^(gain|frequency|Q|detune|playbackRate|threshold|knee|ratio|attack|release|delayTime|pan)$/.test(k)) return (t[k] = param());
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
          log.push(k.slice(6));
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

// ------------------------------------------------------ v0.5.7 items 6 & 7

test('v0.5.7 recording guide: 16-step chaser copy sits directly under the Record button', () => {
  const html = buildShellHtml(new SketchpadEngine(), 'light', 'major');
  const rec = html.indexOf('id="mz-rec"');
  const guide = html.indexOf('id="mz-guide"');
  const strip = html.indexOf('class="mz-strip"');
  assert.ok(rec > 0 && guide > rec && guide < strip, 'guide comes right after Record, before the options strip');
  assert.equal((html.match(/data-guide-step="/g) || []).length, 32, '16 under Record + 16 in the count-in overlay');
  assert.equal((html.match(/id="mz-guide-overlay"/g) || []).length, 1);
  assert.equal((html.match(/mz-guide-led beat/g) || []).length, 8);
  assert.ok(tipIdsIn(html).includes('beatGuide'));
  assert.match(TIPS.beatGuide[1], /count-in/);
  const src = readFileSync(new URL('../src/ui/beatGuide.js', import.meta.url), 'utf8');
  assert.match(src, /visibilitychange/);
  assert.match(src, /guidePosition/);
});

test('v0.5.7 recording guide follows the audio clock through count-in and the loop', () => {
  const e = new SketchpadEngine();
  e.ctx = { currentTime: 0, outputLatency: 0 };
  e.bpm = 120; // 0.125 s per 16th, 2 s per bar
  e.bars = 4;
  assert.equal(e.guidePosition().phase, 'idle');
  // Count-in: 4 clicks from t=1, recording starts at t=3.
  e.countingIn = true;
  e._countInBeats = [0, 1, 2, 3].map((i) => ({ time: 1 + i * 0.5, number: 4 - i }));
  e._recAlignTime = 3;
  e.playing = true;
  e._playStart = 3;
  const at = (t) => {
    e.ctx.currentTime = t;
    return e.guidePosition();
  };
  assert.equal(at(1.01).phase, 'countin');
  assert.equal(at(1.01).step, 0);
  assert.equal(at(1.01).countIn, 4);
  assert.equal(at(1.6).step, 4); // beat 2 of the count-in
  assert.equal(at(1.6).countIn, 3);
  assert.equal(at(2.99).step, 15);
  assert.equal(at(3.0).phase, 'playing');
  assert.equal(at(3.0).step, 0);
  // Loop: bar 2 step 5, then wraps after 4 bars (64 steps).
  const p = at(3 + (16 + 5) * 0.125 + 0.01);
  assert.equal(p.step, 5);
  assert.equal(p.bar, 2);
  assert.equal(at(3 + 64 * 0.125 + 0.01).step, 0);
  // Output latency: the visual shows what is heard, not what is scheduled.
  e.ctx.outputLatency = 0.25;
  assert.equal(at(3 + 0.25 + 2 * 0.125 + 0.01).step, 2);
  // Background tab comes back much later: position is computed, not accumulated.
  e.ctx.outputLatency = 0;
  assert.equal(at(3 + 1000 * 2 + 7 * 0.125 + 0.01).step, 7);
});

test('v0.5.7 click: last count-in click is the accent; click volume control', async () => {
  const { CLICK_LEVELS, clickLevelGain } = await import('../src/audio/engine.js');
  const src = readFileSync(new URL('../src/audio/engine.js', import.meta.url), 'utf8');
  const body = src.slice(src.indexOf('_scheduleCountInClicks(beats) {'), src.indexOf('_scheduleCountInClicks(beats) {') + 900);
  assert.match(body, /const accent = b\.number === 1;/);
  assert.deepEqual(CLICK_LEVELS.map((l) => l.id), ['soft', 'normal', 'loud']);
  assert.ok(clickLevelGain('loud') > clickLevelGain('normal') && clickLevelGain('normal') > 0.55 && clickLevelGain('soft') < clickLevelGain('normal'));
  const e = new SketchpadEngine();
  assert.equal(e.clickLevel, 'normal');
  e.setClickLevel('loud');
  assert.equal(e.clickLevel, 'loud');
  e.setClickLevel('bogus');
  assert.equal(e.clickLevel, 'loud');
  const html = buildShellHtml(new SketchpadEngine(), 'light', 'major');
  assert.equal((html.match(/data-mz-click="/g) || []).length, 3);
  assert.ok(tipIdsIn(html).includes('clickVolume'));
});

test('v0.5.7 loop length: 2 / 4 bar selector up front, default 4', () => {
  const html = buildShellHtml(new SketchpadEngine(), 'light', 'major');
  const two = html.match(/data-mz-bars="2"/g) || [];
  const four = html.match(/data-mz-bars="4"/g) || [];
  assert.equal(two.length, 2, 'Stage 1 (with BPM) and Stage 2');
  assert.equal(four.length, 2);
  const strip = html.indexOf('class="mz-strip"');
  assert.ok(html.indexOf('data-mz-bars="2"') > strip && html.indexOf('data-mz-bars="2"') < html.indexOf('class="mz-escape"'));
  assert.ok(tipIdsIn(html).includes('loopLength'));
  const e = new SketchpadEngine();
  assert.equal(e.bars, 4);
  e.setBars(2);
  assert.equal(e.bars, 2);
});

// ------------------------------------------------------ v0.5.7 items 8 & 9

test('v0.5.7 theme: system by default, manual Auto → Light → Dark saved locally, applied before paint', async () => {
  const t = await import('../src/ui/theme.js');
  assert.deepEqual(t.THEME_MODES, ['system', 'light', 'dark']);
  assert.equal(t.resolveTheme('system', true), 'dark');
  assert.equal(t.resolveTheme('system', false), 'light');
  assert.equal(t.resolveTheme('light', true), 'light');
  assert.equal(t.resolveTheme('dark', false), 'dark');
  assert.equal(t.nextThemeMode('system'), 'light');
  assert.equal(t.nextThemeMode('light'), 'dark');
  assert.equal(t.nextThemeMode('dark'), 'system');
  const store = new Map();
  const storage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: (k) => store.delete(k) };
  t.saveThemeMode('dark', storage);
  assert.equal(t.loadThemeMode(storage), 'dark');
  t.saveThemeMode('system', storage);
  assert.equal(store.has('mz-theme'), false);
  assert.equal(t.loadThemeMode(storage), 'system');
  const index = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  assert.match(index, /localStorage\.getItem\('mz-theme'\)/);
  assert.match(index, /prefers-color-scheme: dark/);
  const html = buildShellHtml(new SketchpadEngine(), 'light', 'major');
  assert.match(html, /id="mz-theme"/);
  const css = readFileSync(new URL('../src/styles/mz.css', import.meta.url), 'utf8');
  assert.match(css, /:root\[data-mz-theme='dark'\]\s*{/);
  assert.match(css, /:root\[data-mz-theme='dark'\] \.mzs\s*{/);
  assert.match(css, /:root\[data-mz-theme='dark'\] \.help-panel/);
});

test('v0.5.7 dark theme contrast: text pairs meet WCAG AA (4.5:1)', () => {
  const lum = (hex) => {
    const h = hex.replace('#', '');
    const c = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  };
  const ratio = (a, b) => {
    const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
    return (x + 0.05) / (y + 0.05);
  };
  const bg = '#151516', card = '#1c1c1e', ink = '#eeece6', ink2 = '#bdbbb4', ink3 = '#97958e';
  for (const [fg, b] of [[ink, bg], [ink2, bg], [ink2, card], [ink3, bg], ['#151516', ink] /* selected */, ['#f4f3ef', '#2c2c30'] /* tip */]) {
    assert.ok(ratio(fg, b) >= 4.5, `${fg} on ${b} = ${ratio(fg, b).toFixed(2)}`);
  }
});

test('v0.5.7 less-AI restyle: icon-first Export / Share / Download, inline SVG, no gradient on those buttons', () => {
  const html = buildShellHtml(new SketchpadEngine(), 'light', 'major');
  assert.ok(!html.includes('Export for TikTok / IG Story'));
  assert.match(html, /id="mz-export-open" class="mz-action">\s*<svg class="mz-ico"/);
  assert.match(html, /id="mz-share-main" class="mz-action hidden">\s*<svg class="mz-ico"/);
  assert.match(html, /id="mz-dl" class="mz-primary mz-iconbtn">\s*<svg class="mz-ico"/);
  assert.ok(!/https?:\/\/[^"']*icon/i.test(html), 'no icon CDN');
  const css = readFileSync(new URL('../src/styles/mz.css', import.meta.url), 'utf8');
  const block = css.slice(css.indexOf('v0.5.7 "less AI" restyle'));
  const rec = block.slice(block.indexOf('.mz-rec {'), block.indexOf('.mz-rec:hover'));
  assert.ok(!/gradient/.test(rec));
  assert.ok(!/rgba\(224, 72, 50/.test(rec), 'no red glow');
  const act = block.slice(block.indexOf('.mz-action {'), block.indexOf('.mz-action + .mz-action'));
  assert.ok(!/gradient/.test(act));
});
