/**
 * Vocal/band balance defaults and time-signature behavior (4/4, 3/4, 6/8, 2/4).
 */
import test from 'node:test';
import assert from 'node:assert/strict';

import { SketchpadEngine } from '../src/audio/engine.js';
import { buildArrangement } from '../src/audio/groove.js';
import {
  TIME_SIGNATURES,
  applyMeter,
  barLengthSeconds,
  countInLabel,
  metronomeClick,
  quarterNotesPerBar,
  resolveMeter,
} from '../src/audio/meter.js';
import {
  BAND_LIMITER,
  DEFAULT_BAND_VOLUME,
  DEFAULT_VOCAL_VOLUME,
  LEGACY_BAND_VOLUME,
  LEGACY_LIMITER_RATIO,
  LEGACY_LIMITER_THRESHOLD_DB,
  LEGACY_VOCAL_VOLUME,
  MIX_LIMITER,
  gainDb,
} from '../src/audio/mixLevels.js';
import { VocalTrack } from '../src/audio/tracks.js';
import { barSeconds, countInPlan, COUNT_IN_LEAD_SEC } from '../src/audio/countIn.js';
import { buildShellHtml } from '../src/ui/shellTemplate.js';
import { chaserLedsHtml, guideLedsHtml } from '../src/ui/meterChrome.js';

test('new mix defaults put the vocal above a band hit, with headroom in the limiters', () => {
  const vocalCut = gainDb(DEFAULT_VOCAL_VOLUME, LEGACY_VOCAL_VOLUME);
  const bandCut = gainDb(DEFAULT_BAND_VOLUME, LEGACY_BAND_VOLUME);
  assert.ok(vocalCut > 0.5 && vocalCut < 1.5, `vocal trim ${vocalCut.toFixed(2)} dB`);
  assert.ok(bandCut < -3 && bandCut > -5, `band fader ${bandCut.toFixed(2)} dB`);
  // Auto-level peak is −3 dBFS. Compare that peak, after the lane trim, with a full-scale hit.
  const vocalPeak = DEFAULT_VOCAL_VOLUME * 10 ** (-3 / 20);
  const oldVocalPeak = LEGACY_VOCAL_VOLUME * 10 ** (-3 / 20);
  assert.ok(oldVocalPeak < LEGACY_BAND_VOLUME, 'previously the vocal peak sat under one full-scale band hit');
  assert.ok(vocalPeak > DEFAULT_BAND_VOLUME, 'the vocal peak now sits over one full-scale band hit at the fader');
  assert.ok(MIX_LIMITER.threshold > LEGACY_LIMITER_THRESHOLD_DB);
  assert.ok(MIX_LIMITER.ratio < LEGACY_LIMITER_RATIO);
  assert.equal(BAND_LIMITER.threshold, -10);
  assert.ok(BAND_LIMITER.ratio <= 3);
  const e = new SketchpadEngine();
  assert.equal(e.drumVolume, DEFAULT_BAND_VOLUME);
  assert.equal(e.bassVolume, DEFAULT_BAND_VOLUME);
  assert.equal(e.chopVolume, DEFAULT_BAND_VOLUME);
  assert.equal(new VocalTrack('Vox 1').volume, DEFAULT_VOCAL_VOLUME);
});

test('time signatures: 4/4 is the default and the only four listed', () => {
  assert.deepEqual(TIME_SIGNATURES.map((m) => m.id), ['4/4', '3/4', '6/8', '2/4']);
  assert.equal(resolveMeter(undefined).id, '4/4');
  assert.equal(resolveMeter('nope').id, '4/4');
  assert.equal(quarterNotesPerBar('4/4'), 4);
  assert.equal(quarterNotesPerBar('3/4'), 3);
  assert.equal(quarterNotesPerBar('2/4'), 2);
  assert.equal(quarterNotesPerBar('6/8'), 3);
  assert.equal(countInLabel('4/4'), '4-3-2-1');
  assert.equal(countInLabel('3/4'), '3-2-1');
  assert.equal(countInLabel('2/4'), '2-1');
  assert.equal(countInLabel('6/8'), '6-5-4-3-2-1');
});

test('count-in is one bar of the chosen meter and still lines up in 4/4', () => {
  const bpm = 120;
  const now = 5;
  const four = countInPlan({ now, bpm, bars: 4, playing: false, playStart: 0, autoLoop: true });
  assert.deepEqual(four.beats.map((b) => b.number), [4, 3, 2, 1]);
  assert.equal(four.meter, '4/4');
  assert.ok(Math.abs(four.recordStart - four.countStart - barSeconds(bpm)) < 1e-9);
  assert.ok(Math.abs(four.countStart - (now + COUNT_IN_LEAD_SEC)) < 1e-9);
  assert.equal(four.beats[3].accent, true);

  const waltz = countInPlan({ now, bpm, bars: 4, meter: '3/4', playing: false, playStart: 0, autoLoop: true });
  assert.deepEqual(waltz.beats.map((b) => b.number), [3, 2, 1]);
  assert.ok(Math.abs(waltz.recordStart - waltz.countStart - 1.5) < 1e-9, '3/4 bar at 120 BPM is 1.5s');

  const march = countInPlan({ now, bpm, bars: 2, meter: '2/4', playing: false, playStart: 0, autoLoop: true });
  assert.deepEqual(march.beats.map((b) => b.number), [2, 1]);
  assert.ok(Math.abs(march.recordStart - march.countStart - 1) < 1e-9);

  const compound = countInPlan({ now, bpm, bars: 4, meter: '6/8', playing: false, playStart: 0, autoLoop: true });
  assert.deepEqual(compound.beats.map((b) => b.number), [6, 5, 4, 3, 2, 1]);
  assert.ok(Math.abs(compound.recordStart - compound.countStart - 1.5) < 1e-9, '6/8 bar is 3 quarter notes');
  assert.equal(compound.beats[0].medium, false);
  assert.equal(compound.beats[3].medium, true, 'the 4 of 6/8 is the medium accent');
  assert.equal(compound.beats[5].accent, true);
  for (let i = 1; i < compound.beats.length; i++) {
    const gap = compound.beats[i].time - compound.beats[i - 1].time;
    assert.ok(Math.abs(gap - 0.25) < 1e-9, '6/8 clicks are eighth notes');
  }
});

test('metronome clicks land on the meter, and 4/4 still accents only the downbeat', () => {
  const clicks = [];
  for (let s = 0; s < 16; s++) {
    const c = metronomeClick(s, '4/4');
    if (c) clicks.push([s, c.accent]);
  }
  assert.deepEqual(clicks, [[0, true], [4, false], [8, false], [12, false]]);
  assert.equal(metronomeClick(0, '6/8').accent, true);
  assert.equal(metronomeClick(2, '6/8').accent, false);
  assert.equal(metronomeClick(6, '6/8').medium, true);
  assert.equal(metronomeClick(1, '6/8'), null);
  assert.equal(metronomeClick(4, '3/4').accent, false);
  assert.equal(metronomeClick(7, '2/4'), null);
  assert.equal(metronomeClick(4, '2/4').accent, false);
});

test('engine loop length, guide and lock follow the meter; 4/4 stays 8s at 120 for 4 bars', () => {
  const e = new SketchpadEngine();
  e.bpm = 120;
  e.bars = 4;
  assert.equal(e.timeSignature, '4/4');
  assert.equal(e.loopSeconds(), 8);
  assert.equal(e.stepsPerBar(), 16);
  assert.equal(e.setTimeSignature('3/4'), 'ok');
  assert.equal(e.loopSeconds(), 6);
  assert.equal(e.stepsPerBar(), 12);
  assert.equal(barLengthSeconds(120, '3/4'), 1.5);
  assert.equal(e.setTimeSignature('6/8'), 'ok');
  assert.equal(e.loopSeconds(), 6);
  assert.equal(e.stepsPerBar(), 12);
  assert.equal(e.setTimeSignature('2/4'), 'ok');
  assert.equal(e.loopSeconds(), 4);
  assert.equal(e.setTimeSignature('2/4'), 'same');

  e.ctx = { currentTime: 0, outputLatency: 0 };
  e.timeSignature = '3/4';
  e.playing = true;
  e._playStart = 0;
  e.ctx.currentTime = 1.5 + 0.125 * 2 + 0.01; // bar 2, step 2 of a 1.5s bar
  const pos = e.guidePosition();
  assert.equal(pos.phase, 'playing');
  assert.equal(pos.bar, 2);
  assert.equal(pos.step, 2);
  assert.equal(pos.beat, 1);
  e.ctx.currentTime = 6 + 0.01; // exactly one 4-bar loop later
  assert.equal(e.guidePosition().step, 0);
  assert.equal(e.guidePosition().bar, 1);

  e.tracks[0].samples = new Float32Array([0.2]);
  assert.equal(e.setTimeSignature('4/4'), 'locked');
  assert.equal(e.timeSignature, '3/4');
  e.tracks[0].clear();
  assert.equal(e.setTimeSignature('4/4'), 'ok');
});

function arrangement(style, meter) {
  const built = buildArrangement({
    drumPatternId: style,
    bassPatternId: style,
    variation: 'core',
    bandFeel: 'normal',
    grooveSeed: 0,
    bars: 4,
  });
  return applyMeter(built, meter);
}

test('4/4 arrangement is unchanged; other meters keep a downbeat and a backbeat in every bar', () => {
  const plain = buildArrangement({ drumPatternId: 'techno', bassPatternId: 'techno', bars: 4 });
  assert.equal(applyMeter(plain, '4/4'), plain);
  assert.equal(plain.steps, 64);

  for (const style of ['techno', 'triphop', 'noirrap', 'ska']) {
    for (const meter of ['3/4', '2/4', '6/8']) {
      const m = resolveMeter(meter);
      const a = arrangement(style, meter);
      assert.equal(a.steps, a.cycleBars * m.stepsPerBar, `${style} ${meter}`);
      for (let bar = 0; bar < a.cycleBars; bar++) {
        const o = bar * m.stepsPerBar;
        assert.ok(a.drums[o].k > 0.5, `${style} ${meter} bar ${bar + 1} downbeat kick`);
        let back = 0;
        for (let s = 1; s < m.stepsPerBar; s++) {
          const d = a.drums[o + s];
          back = Math.max(back, d.s || 0, d.c || 0);
        }
        assert.ok(back > 0.4, `${style} ${meter} bar ${bar + 1} backbeat`);
        assert.ok(a.drums.length === a.bass.length && a.bass.length === a.chops.length);
      }
    }
  }
});

test('3/4 waltz, 2/4 march and 6/8 compound each keep a musical pocket', () => {
  const techno34 = arrangement('techno', '3/4');
  assert.ok(techno34.drums[0].k > 0.8 && techno34.drums[4].k > 0.8 && techno34.drums[8].k > 0.8);
  assert.ok(techno34.drums[4].s > 0.5);
  assert.ok(techno34.drums[8].s < 0.45, 'four-on-the-floor does not grow a snare on the kick');

  const trip34 = arrangement('triphop', '3/4');
  assert.ok(trip34.drums[4].s > 0.5, 'snare stays on beat 2');
  assert.ok(trip34.drums[8].s > 0.4, 'waltz echo answers on beat 3');

  const noir24 = arrangement('noirrap', '2/4');
  assert.equal(noir24.steps, 32);
  assert.ok(noir24.drums[0].k > 0.8);
  assert.ok(noir24.drums[4].s > 0.5, 'half-time snare folds onto beat 2');

  const techno68 = arrangement('techno', '6/8');
  assert.ok(techno68.drums[0].k > 0.8);
  assert.ok(techno68.drums[6].k > 0.7, 'four-on-the-floor kicks the second big beat');
  assert.ok(techno68.drums[6].s > 0.5);
  assert.ok(techno68.drums[2].h > 0, 'eighth hats');
  const trip68 = arrangement('triphop', '6/8');
  assert.ok(trip68.drums[0].k > 0.8 && trip68.drums[6].s > 0.5);
  assert.ok(trip68.drums[10].k > 0.4, 'late kick becomes the 6/8 pickup');

  const ska68 = arrangement('ska', '6/8');
  const offChop = [2, 4, 8, 10].some((s) => ska68.chops[s]);
  assert.ok(offChop, 'ska skank stays on the off-eighths');
});

function ledClasses(html, stepAttr) {
  return [...html.matchAll(new RegExp(`class="([^"]*)" ${stepAttr}="(\\d+)"`, 'g'))].map((m) => [Number(m[2]), m[1]]);
}

test('6/8 lights accent every eighth plus the two big beats; 3/4 stays on quarters', () => {
  const six = ledClasses(guideLedsHtml('6/8'), 'data-guide-step');
  assert.ok(six.find(([s, c]) => s === 0 && c.includes('beat') && c.includes('down')));
  assert.ok(six.find(([s, c]) => s === 2 && c.includes('beat') && !c.includes('down') && !c.includes('mid')));
  assert.ok(six.find(([s, c]) => s === 6 && c.includes('mid') && !c.includes('down')));
  assert.ok(six.find(([s, c]) => s === 1 && c === 'mz-guide-led'));
  const three = ledClasses(guideLedsHtml('3/4'), 'data-guide-step');
  assert.ok(three.find(([s, c]) => s === 2 && !c.includes('beat')));
  assert.ok(three.find(([s, c]) => s === 4 && c.includes('beat')));
  const chase = ledClasses(chaserLedsHtml('6/8'), 'data-step');
  assert.ok(chase.find(([s, c]) => s === 0 && c.includes('downbeat')));
  assert.ok(chase.find(([s, c]) => s === 6 && c.includes('downbeat')));
  assert.ok(chase.find(([s, c]) => s === 2 && c.includes('beat') && !c.includes('downbeat')));
  assert.ok(chase.find(([s, c]) => s === 4 && !c.includes('downbeat')));
});

test('capture screen offers every time signature and keeps 4/4 selected', () => {
  const html = buildShellHtml(new SketchpadEngine(), 'light', 'major');
  for (const id of ['4/4', '3/4', '6/8', '2/4']) {
    assert.ok(html.includes(`data-mz-meter="${id}"`), id);
    assert.ok(html.includes(`data-meter-pill="${id}"`), id);
  }
  assert.match(html, /aria-checked="true"[^>]*data-mz-meter="4\/4"/);
  assert.match(html, /data-tip="timeSignature"/);
});
