import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { sungPhrase, lcg } from './helpers/synth-voice.js';
import { analyzeVoice } from '../src/audio/voice-analysis.js';
import { syncTake, estimateTempo, fitTempoGrid } from '../src/audio/vocal-sync.js';
import { detectVoiceKey, bandRootForKey, rootSemisForPc } from '../src/audio/voice-key.js';
import { CHOP_VOICES, CHOP_VOICE_IDS, resolveChopVoice, lickVoiceInstrument, getChopPattern, BASS_ROOTS } from '../src/audio/kits.js';
import { bounceMix } from '../src/audio/mixdown.js';
import { SketchpadEngine } from '../src/audio/engine.js';
import { HELP_STEPS, helpMarkdown } from '../src/ui/helpContent.js';
import { buildShellHtml } from '../src/ui/shellTemplate.js';

const SR = 44100;
// A 2-bar sung line with a pickup ("and" before beat 1), syncopation and a held last note.
const MELODY = [[-0.5, 62, 0.4], [0, 64], [1, 67], [1.5, 69, 0.4], [2, 67], [3, 64, 1.5], [4.5, 62, 0.4], [5, 64], [6, 67, 0.4], [6.5, 64, 0.4], [7, 62, 0.4]];

function fakeCtx() {
  return {
    sampleRate: SR,
    createBuffer(ch, len, sr) {
      const d = new Float32Array(len);
      return { numberOfChannels: ch, length: len, sampleRate: sr, duration: len / sr, getChannelData: () => d };
    },
  };
}

// ------------------------------------------------------------ Beat Sync on real-ish vocals

test('voice analysis: sung syllables found, breaths + stop-button click ignored', () => {
  const p = sungPhrase({ bpm: 100, notes: MELODY, seed: 4 });
  const v = analyzeVoice(p.x, p.sr);
  assert.ok(v.found);
  assert.ok(v.onsets.length >= MELODY.length - 2 && v.onsets.length <= MELODY.length + 1, 'onsets ' + v.onsets.length);
  // First onset = the pickup, not the breath 280 ms before it.
  assert.ok(Math.abs(v.onsets[0].time - p.truth[0]) < 0.03, 'first onset ' + v.onsets[0].time + ' vs ' + p.truth[0]);
  // Voiced span ends at the last sung release, not at the stop-button click 700 ms later.
  const lastEnd = p.lead + (7 + 0.4 * 0.92) * p.beat;
  assert.ok(v.voicedEnd / SR < lastEnd + 0.1, 'voicedEnd ' + v.voicedEnd / SR + ' vs ' + lastEnd);
});

test('voice analysis: breath noise alone is not a sung onset', () => {
  const rnd = lcg(9);
  const x = new Float32Array(SR * 2);
  for (let i = 0; i < x.length; i++) {
    const env = i > SR * 0.5 && i < SR * 1.0 ? Math.sin((Math.PI * (i - SR * 0.5)) / (SR * 0.5)) : 0;
    x[i] = 0.003 * (rnd() * 2 - 1) + 0.05 * env * (rnd() * 2 - 1);
  }
  assert.equal(analyzeVoice(x, SR).found, false);
});

for (const bpm of [76, 92, 108, 124, 140]) {
  test(`Match Voice @ ${bpm} BPM sung line (±20ms jitter, breaths, 700ms stop tail): tempo ±1.5, beat 1 on the downbeat`, () => {
    for (const seed of [1, 2]) {
      const p = sungPhrase({ bpm, notes: MELODY, seed, jitterMs: 20, tailSec: 0.7 });
      const est = estimateTempo(p.x, p.sr);
      assert.ok(Math.abs(est.bpm - bpm) <= 1.5, `detected ${est.bpm} for ${bpm}`);
      const r = syncTake(p.x, p.sr, { mode: 'voice', bpm: 90 });
      assert.ok(Math.abs(r.bpm - bpm) <= 1.5, 'groove bpm ' + r.bpm);
      // Beat 1 = the true downbeat (second syllable), not the pickup.
      const down = r.info.downbeatSample / SR;
      assert.ok(Math.abs(down - p.downbeat) <= 0.03, `downbeat ${down.toFixed(3)} vs ${p.downbeat}`);
      // 2-bar line + pickup → 2 bars; the stop-button tail never adds bars.
      assert.equal(r.bars, 2);
      assert.equal(r.samples.length, Math.round(r.bars * (240 / r.bpm) * SR));
    }
  });
}

test('stop-button lag (200 ms vs 1.5 s) does not change tempo, bars or alignment', () => {
  const a = syncTake(sungPhrase({ bpm: 98, notes: MELODY, seed: 3, tailSec: 0.2 }).x, SR, { mode: 'voice', bpm: 90 });
  const b = syncTake(sungPhrase({ bpm: 98, notes: MELODY, seed: 3, tailSec: 1.5 }).x, SR, { mode: 'voice', bpm: 90 });
  assert.equal(a.bpm, b.bpm);
  assert.equal(a.bars, b.bars);
  assert.ok(Math.abs(a.info.downbeatSample - b.info.downbeatSample) <= SR * 0.01);
});

test('synced output: every sung word lands on the groove 8th-note grid (Match Voice and Lock to Beat)', () => {
  for (const [mode, groove] of [['voice', 90], ['lock', 100], ['lock', 86]]) {
    const p = sungPhrase({ bpm: 94, notes: MELODY, seed: 6, jitterMs: 15 });
    const r = syncTake(p.x, SR, { mode, bpm: groove });
    const half = 30 / r.bpm;
    const v = analyzeVoice(r.samples, SR);
    let worst = 0;
    for (const o of v.onsets) {
      const d = Math.abs(o.time - Math.round(o.time / half) * half);
      worst = Math.max(worst, d);
    }
    assert.ok(worst <= 0.045, `${mode}@${groove}: worst grid error ${(worst * 1000).toFixed(0)} ms`);
    // Something sung right at the top of the loop (beat 1).
    assert.ok(v.onsets.some((o) => o.time < 0.03), mode + ' beat 1');
  }
});

test('the pickup wraps to the end of the loop (plays into beat 1 on every pass)', () => {
  const p = sungPhrase({ bpm: 100, notes: MELODY, seed: 2 });
  const r = syncTake(p.x, SR, { mode: 'voice', bpm: 90 });
  const n = r.samples.length;
  const tail = r.samples.subarray(n - Math.round(0.3 * SR));
  let e = 0;
  for (const s of tail) e += s * s;
  assert.ok(Math.sqrt(e / tail.length) > 0.02, 'pickup energy at the end of the loop');
});

test('phase-locked fit beats plain gaps: syncopated onsets still give the right tempo', () => {
  const rnd = lcg(5);
  const beat = 60 / 112;
  const pos = [0, 0.5, 1.5, 2, 3, 3.5, 4.5, 5, 6, 7.5];
  const os = pos.map((b) => ({ time: 0.4 + b * beat + (rnd() * 2 - 1) * 0.015, w: b % 1 ? 0.6 : 1 }));
  const g = fitTempoGrid(os);
  assert.ok(Math.abs(g.bpm - 112) < 1, 'bpm ' + g.bpm);
});

// ------------------------------------------------------------ Voice Key Sync

const D_MAJOR = [[0, 62], [1, 64], [2, 66], [3, 67, 0.5], [3.5, 69, 0.5], [4, 71], [5, 69], [6, 66], [7, 62, 1.5]];
const A_MINOR = [[0, 57], [1, 60], [2, 64], [3, 62], [4, 60], [5, 59], [5.5, 60, 0.5], [6, 62, 0.5], [7, 57, 1.5]];
const shift = (mel, st) => mel.map(([a, m, d]) => [a, m + st, d]);

test('Voice Key Sync detects major and minor keys, transposed and out-of-tune singing', () => {
  const cases = [
    [D_MAJOR, 0, 'D'],
    [D_MAJOR, 3, 'F'],
    [D_MAJOR, -5, 'A'],
    [A_MINOR, 0, 'A minor'],
    [A_MINOR, 5, 'D minor'],
    [A_MINOR, -2, 'G minor'],
  ];
  for (const [mel, st, label] of cases) {
    for (const cents of [0, 30]) {
      const p = sungPhrase({ bpm: 96, notes: shift(mel, st + cents / 100), seed: 7 });
      const k = detectVoiceKey(p.x, SR);
      assert.equal(k.label, label, `${label} @ ${cents}c → ${k.label}`);
    }
  }
});

test('band root follows the sung tonic, even when the style colour differs', () => {
  // Phase 1: keep the singer's tonic; scale/voicings adapt instead of flipping to the relative key.
  assert.equal(bandRootForKey({ pc: 2, mode: 'major' }, 'minor').name, 'D');
  assert.equal(bandRootForKey({ pc: 2, mode: 'major' }, 'major').name, 'D');
  assert.equal(bandRootForKey({ pc: 9, mode: 'minor' }, 'mixolydian').name, 'A');
  assert.equal(bandRootForKey({ pc: 9, mode: 'minor' }, 'dorian').name, 'A');
  for (let pc = 0; pc < 12; pc++) assert.ok(BASS_ROOTS.some((r) => r.semitones === rootSemisForPc(pc)));
});

function engineWithVocal(mel, style = 'triphop') {
  const e = new SketchpadEngine();
  e.ctx = fakeCtx();
  e.harmonizer = null;
  e.applyStyle(style);
  const p = sungPhrase({ bpm: 96, notes: mel, seed: 8 });
  e.tracks[0].setRaw(p.x);
  e.tracks[0].sampleRate = SR;
  e.syncTrackIndex = 0;
  e._resync({ keepTempo: false });
  return e;
}

test('engine: Voice Key Sync sets the band root; manual key turns it off; toggling on restores it', () => {
  const e = engineWithVocal(shift(A_MINOR, 5)); // D minor
  assert.equal(e.keySync, true);
  e.applyVoiceKey();
  assert.equal(e.voiceKey.label, 'D minor');
  assert.equal(e.bassRootSemis, BASS_ROOTS.find((r) => r.id === 'D').semitones); // singer's tonic, not relative
  assert.equal(e.keySyncReadout(), 'D min');
  e.setBassRoot(BASS_ROOTS.find((r) => r.id === 'G').semitones);
  assert.equal(e.keySync, false);
  assert.match(e.keySyncReadout(), /manual/);
  e.setKeySync(true);
  assert.equal(e.bassRootSemis, BASS_ROOTS.find((r) => r.id === 'D').semitones);
  // Ska is a major style, but a D-minor line keeps the band on D (now in minor).
  e.applyStyle('ska');
  assert.equal(e.bassRootSemis, BASS_ROOTS.find((r) => r.id === 'D').semitones);
  assert.equal(e.bandScaleName, 'minor');
  assert.equal(e.keySyncReadout(), 'D min');
});

test('engine: keySync, detected vocal key and Chops & Keys voice persist in saved ideas', async () => {
  const e = engineWithVocal(D_MAJOR, 'ska');
  e.applyVoiceKey();
  e.setChopsVoice('organ');
  const snap = e.snapshot();
  assert.equal(snap.keySync, true);
  assert.equal(snap.voiceKey.label, 'D');
  assert.equal(snap.chopsVoice, 'organ');
  const f = new SketchpadEngine();
  f.ctx = fakeCtx();
  f.harmonizer = null;
  f.init = async () => {};
  await f.applyIdea({ ...snap, keySync: false });
  assert.equal(f.chopsVoice, 'organ');
  assert.equal(f.keySync, false);
  assert.equal(f.voiceKey.label, 'D');
  // storage keeps every engine setting (not a whitelist) plus raw takes + sync info.
  const src = readFileSync(new URL('../src/modules/storage.js', import.meta.url), 'utf8');
  assert.match(src, /\.\.\.settings/);
  assert.match(src, /rawSamples: samplesToBlob\(t\.rawSamples\)/);
});

// ------------------------------------------------------------ Chops & Keys voices

test('Chops & Keys voices: seven distinct, musical patches', () => {
  assert.deepEqual(CHOP_VOICE_IDS, ['auto', 'rhodes', 'piano', 'guitar', 'organ', 'synth', 'vibes']);
  const pat = getChopPattern('ska');
  const patches = CHOP_VOICE_IDS.map((v) => resolveChopVoice(pat, v));
  assert.equal(patches[0].instrument, pat.instrument);
  const sig = new Set(patches.slice(1).map((p) => p.instrument));
  assert.equal(sig.size, 6, 'every override is a different instrument');
  assert.ok(resolveChopVoice(pat, 'rhodes').synth && resolveChopVoice(pat, 'organ').synth && resolveChopVoice(pat, 'synth').synth);
  assert.ok(!resolveChopVoice(pat, 'piano').synth && !resolveChopVoice(pat, 'guitar').synth);
  assert.ok(resolveChopVoice(pat, 'guitar').dur <= 0.16, 'skank stays short');
  assert.ok(resolveChopVoice(pat, 'organ').dur > resolveChopVoice(pat, 'guitar').dur, 'organ swells longer');
  assert.equal(lickVoiceInstrument('vibes', 'auto'), 'vibes');
  assert.equal(lickVoiceInstrument('vibes', 'rhodes'), 'rhodes');
  assert.equal(CHOP_VOICES.length, 7);
});

/** OfflineAudioContext stand-in that logs node creation and oscillator notes. */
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

test('WAV / TikTok export renders the chosen Chops & Keys voice (and Auto Lick follows it)', async () => {
  const log = [];
  installFakeOffline(log);
  const e = new SketchpadEngine();
  e.ctx = fakeCtx();
  e.init = async () => {};
  e.harmonizer = null;
  e.applyStyle('ska');
  e.drumsOn = false;
  e.bassOn = false;
  e.chopsOn = true;
  const render = async (voice) => {
    e.setChopsVoice(voice);
    const spec = e.mixSpec();
    assert.equal(spec.chopsVoice, voice);
    log.length = 0;
    await bounceMix(spec);
    return {
      saws: log.filter((l) => l.name === 'Oscillator.type' && l.v === 'sawtooth').length,
      sines: log.filter((l) => l.name === 'Oscillator.type' && l.v === 'sine').length,
      osc: log.filter((l) => l.name === 'Oscillator.frequency' && l.m === 'setValueAtTime').length,
    };
  };
  const synth = await render('synth');
  const organ = await render('organ');
  const rhodes = await render('rhodes');
  assert.ok(synth.saws > 0, 'synth pad uses saws');
  assert.ok(organ.sines > rhodes.sines, 'organ stacks drawbar sines');
  assert.ok(rhodes.sines > 0 && rhodes.saws === 0);
  // Auto Lick instrument + backing-track export follow the same voice.
  e.setChopsVoice('rhodes');
  e.setAutoLick(true);
  const plan = e.lickPlan();
  const hits = plan.filter(Boolean).flat();
  assert.ok(hits.length > 0 && hits.every((h) => h.instrument === 'rhodes'));
  log.length = 0;
  await e.exportBackingTrack('15s');
  assert.ok(log.some((l) => l.name === 'Oscillator.type' && l.v === 'sine'));
});

// ------------------------------------------------------------ UI + Help

test('Stage 2 has Voice Key Sync under Beat Sync; Key picker stays', () => {
  const html = buildShellHtml(new SketchpadEngine(), 'light', 'major');
  assert.ok(html.indexOf('id="mz-sync"') < html.indexOf('id="mz-keysync"'));
  assert.match(html, /<strong>Voice Key Sync\b/);
  assert.match(html, /id="mz-key"/);
  assert.match(html, /MrZesty v0\.5\.([4-9]|10)/);
  // Chops & Keys voice pills mirror the Bass voice picker.
  for (const v of CHOP_VOICE_IDS) assert.match(html, new RegExp(`data-chop-voice="${v}"`));
  assert.match(html, /data-bass-voice="auto"/);
});

test('Studio Controls: no duplicate Style / Band feel cards, no Style Lab; Density + Voice Key Sync present', () => {
  const ctl = readFileSync(new URL('../src/ui/shellController.js', import.meta.url), 'utf8');
  const pages = ctl.slice(ctl.indexOf('export function buildStudioPages'), ctl.indexOf('function syncCard'));
  assert.doesNotMatch(pages, /card\('Style'/);
  assert.doesNotMatch(pages, /'Band feel'/);
  assert.doesNotMatch(pages, /Style lab/i);
  assert.doesNotMatch(pages, /bandFeelSegs/);
  assert.match(pages, /card\('Density'/);
  assert.match(pages, /data-mz-action="keysync"/);
  assert.match(pages, /Rhodes, piano, funk guitar, organ, synth or vibes/);
});

test('Help covers Voice Key Sync, the tighter Beat Sync and Chops & Keys voices', () => {
  const md = helpMarkdown();
  for (const w of ['Voice Key Sync', 'G maj (+18¢)', 'A min (−22¢)', 'pickup', 'Rhodes', 'Organ', 'Funk Gtr', 'Synth', 'Density']) {
    assert.ok(md.includes(w), w);
  }
  assert.ok(!/Style lab/i.test(md));
  assert.equal(readFileSync(new URL('../HOW-TO-USE.md', import.meta.url), 'utf8'), md);
  assert.ok(HELP_STEPS.length >= 14);
});

test('two lines with a free (off-grid) pause: right tempo, and line 2 is snapped onto the grid', () => {
  const sr = 44100;
  const line = [[0, 62], [1, 64], [2, 66], [3, 67, 0.5], [3.5, 69, 0.5], [4, 71], [5, 69], [6, 66, 0.5], [6.5, 64, 0.4], [7, 62, 0.6]];
  const a = sungPhrase({ sr, bpm: 100, notes: line, seed: 11, leadSec: 0.5, tailSec: 0 });
  const b = sungPhrase({ sr, bpm: 100, notes: line, seed: 12, leadSec: 0.97, tailSec: 0.7 }); // pause lands ~0.1 s off the 8th grid
  const x = new Float32Array(a.x.length + b.x.length);
  x.set(a.x);
  x.set(b.x, a.x.length);
  const est = estimateTempo(x, sr);
  assert.ok(Math.abs(est.bpm - 100) <= 1, 'bpm ' + est.bpm);
  const r = syncTake(x, sr, { mode: 'voice', bpm: 90 });
  assert.equal(r.bpm, 100);
  assert.ok(r.info.phrasesSnapped >= 1);
  const half = 30 / r.bpm;
  const v = analyzeVoice(r.samples, sr);
  let worst = 0;
  for (const o of v.onsets) worst = Math.max(worst, Math.abs(o.time - Math.round(o.time / half) * half));
  assert.ok(worst <= 0.045, 'worst grid error ' + (worst * 1000).toFixed(0) + ' ms');
});
