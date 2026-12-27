/**
 * v0.5.11 UX: Simple / Musician mode, primary Mix strip, style-switch bar-1 resync,
 * and a bolder Beat Guide (including the 6/8 beat-4 pulse).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { SketchpadEngine } from '../src/audio/engine.js';
import { DEFAULT_BAND_VOLUME, DEFAULT_VOCAL_VOLUME } from '../src/audio/mixLevels.js';
import { STYLE_PROFILES } from '../src/audio/kits.js';
import { buildShellHtml } from '../src/ui/shellTemplate.js';
import { guideLedsHtml } from '../src/ui/meterChrome.js';
import {
  UX_MODE_KEY,
  UX_SIMPLE,
  UX_MUSICIAN,
  SIMPLE_PHONE_MAX_PX,
  resolveUxMode,
  defaultUxMode,
  readSavedUxMode,
  saveUxMode,
  nextStyleId,
  styleCycleIds,
  currentStyleLabel,
} from '../src/ui/uxMode.js';

function memStorage(init = {}) {
  const data = { ...init };
  return {
    getItem: (k) => (k in data ? data[k] : null),
    setItem: (k, v) => {
      data[k] = String(v);
    },
  };
}

test('Simple is the default on small phone screens; Musician otherwise', () => {
  assert.equal(SIMPLE_PHONE_MAX_PX, 640);
  assert.equal(defaultUxMode(390), UX_SIMPLE);
  assert.equal(defaultUxMode(640), UX_SIMPLE);
  assert.equal(defaultUxMode(641), UX_MUSICIAN);
  assert.equal(defaultUxMode(1280), UX_MUSICIAN);
  assert.equal(resolveUxMode({ saved: null, width: 390 }), UX_SIMPLE);
  assert.equal(resolveUxMode({ saved: null, width: 1024 }), UX_MUSICIAN);
});

test('an explicit Simple / Musician choice is saved per device and beats the phone default', () => {
  const store = memStorage();
  assert.equal(readSavedUxMode(store), null);
  assert.equal(saveUxMode(UX_MUSICIAN, store), true);
  assert.equal(store.getItem(UX_MODE_KEY), UX_MUSICIAN);
  assert.equal(readSavedUxMode(store), UX_MUSICIAN);
  assert.equal(resolveUxMode({ saved: readSavedUxMode(store), width: 390 }), UX_MUSICIAN);
  saveUxMode(UX_SIMPLE, store);
  assert.equal(resolveUxMode({ saved: readSavedUxMode(store), width: 1280 }), UX_SIMPLE);
});

test('style cycler walks every built-in style and wraps', () => {
  const ids = styleCycleIds();
  assert.deepEqual(ids, STYLE_PROFILES.map((s) => s.id));
  assert.equal(nextStyleId('triphop'), 'noirrap');
  assert.equal(nextStyleId(ids[ids.length - 1]), ids[0]);
  assert.equal(nextStyleId('pad'), ids[0]);
  const e = new SketchpadEngine();
  assert.equal(currentStyleLabel(e), 'Trip-Hop');
});

test('shell markup: mode toggle, Simple cycler, Mix strip, Musician-only deeper controls', () => {
  const html = buildShellHtml(new SketchpadEngine(), 'light', 'major');
  assert.match(html, /data-mz-ux="simple"/);
  assert.match(html, /data-mz-ux="musician"/);
  assert.match(html, /id="mz-style-cycle"/);
  assert.match(html, /id="mz-style-cycle-name"/);
  assert.match(html, /id="mz-mix"/);
  for (const id of ['mz-mix-vox', 'mz-mix-drums', 'mz-mix-bass', 'mz-mix-chops']) {
    assert.match(html, new RegExp(`id="${id}"`));
  }
  assert.match(html, /id="mz-mix-vox"[^>]*value="1"/);
  assert.match(html, new RegExp(`id="mz-mix-drums"[^>]*value="${DEFAULT_BAND_VOLUME}"`));
  assert.ok(html.includes('mz-musician-only'));
  assert.ok(html.includes('id="mz-styles"'));
  assert.ok(html.includes('id="mz-studio-toggle"'));
  const css = readFileSync(new URL('../src/styles/mz.css', import.meta.url), 'utf8');
  assert.match(css, /data-ux-mode='simple'/);
  assert.match(css, /max-width:\s*640px/);
  const ctl = readFileSync(new URL('../src/ui/shellController.js', import.meta.url), 'utf8');
  assert.match(ctl, /switchStyle/);
  assert.match(ctl, /styleCycleTarget/);
  assert.match(ctl, /setVocalMix/);
});

test('Mix strip defaults keep vocals forward and write through the existing gain setters', () => {
  const e = new SketchpadEngine();
  assert.equal(e.vocalMixLevel(), DEFAULT_VOCAL_VOLUME);
  assert.ok(e.vocalMixLevel() > e.drumVolume);
  assert.equal(e.drumVolume, DEFAULT_BAND_VOLUME);

  const heard = [];
  e.onState = () => heard.push({ drums: e.drumVolume, bass: e.bassVolume, chops: e.chopVolume, vox: e.vocalMixLevel() });
  e.setDrumVolume(0.2);
  e.setBassVolume(0.25);
  e.setChopVolume(0.3);
  e.setVocalMix(0.9);
  assert.equal(e.drumVolume, 0.2);
  assert.equal(e.bassVolume, 0.25);
  assert.equal(e.chopVolume, 0.3);
  assert.equal(e.tracks[0].volume, 0.9);
  assert.equal(e.vocalMixLevel(), 0.9);
  assert.ok(heard.length >= 4);

  e.setDrumVolume(0.41);
  e.setVocalMix(0.77);
  assert.equal(e.drumVolume, 0.41);
  assert.equal(e.vocalMixLevel(), 0.77);
});

test('style switch during playback restarts on bar 1 beat 1; stopped stays stopped', async () => {
  const e = new SketchpadEngine();
  e._rampMix = async () => {};
  let halted = 0;
  let played = 0;
  const realHalt = e._haltTransport.bind(e);
  e._haltTransport = () => {
    halted += 1;
    e.playing = false;
    e._currentStep = 0;
  };
  e.play = async () => {
    played += 1;
    e.playing = true;
    e._currentStep = 0;
  };

  e.playing = false;
  e._currentStep = 11;
  await e.switchStyle('techno');
  assert.equal(e.styleId, 'techno');
  assert.equal(e.playing, false);
  assert.equal(played, 0);
  assert.equal(halted, 0);

  e.playing = true;
  e._currentStep = 11;
  const beats = [];
  e.onBeat = (step, bar, beat) => beats.push([step, bar, beat]);
  await e.switchStyle('ska');
  assert.equal(e.styleId, 'ska');
  assert.equal(halted, 1);
  assert.equal(played, 1);
  assert.equal(e.playing, true);
  assert.equal(e._currentStep, 0);
  assert.deepEqual(beats.at(-1), [0, 1, 1]);

  e._currentStep = 9;
  await e.restartFromBarOne({ fadeSec: 0.01 });
  assert.equal(e._currentStep, 0);
  assert.equal(played, 2);

  // restore so a later accidental call cannot leak
  e._haltTransport = realHalt;
});

test('rapid back-to-back switchStyle calls while playing keep the latest style and restore mix gain once', async () => {
  const e = new SketchpadEngine();
  const gain = {
    value: 1,
    cancelScheduledValues() {},
    setValueAtTime(v) {
      this.value = v;
    },
    linearRampToValueAtTime(v) {
      this.value = v;
    },
  };
  e.mixBus = { gain };
  e.ctx = { currentTime: 0 };
  e.playing = true;
  e._currentStep = 11;

  let halted = 0;
  let played = 0;
  let fadeOuts = 0;
  let fadeIns = 0;
  e._rampMix = async (to) => {
    if (to === 0) fadeOuts += 1;
    if (to === 1) fadeIns += 1;
    gain.value = to;
    await new Promise((r) => setTimeout(r, 12));
  };
  e._haltTransport = () => {
    halted += 1;
    e.playing = false;
    e._currentStep = 0;
  };
  e.play = async () => {
    played += 1;
    e.playing = true;
    e._currentStep = 0;
  };

  const first = e.switchStyle('techno', { fadeSec: 0.01 });
  const second = e.switchStyle('ska', { fadeSec: 0.01 });
  const third = e.switchStyle('house', { fadeSec: 0.01 });
  const profiles = await Promise.all([first, second, third]);

  assert.equal(e.styleId, 'house');
  assert.equal(profiles.at(-1).id, 'house');
  assert.equal(e.playing, true, 'playback must not drop after rapid taps');
  assert.equal(e._currentStep, 0);
  assert.equal(gain.value, 1, 'mixBus.gain must be restored to 1');
  assert.ok(played >= 1, 'playback must restart');
  assert.ok(halted >= 1, 'transport must halt before the restart');
  assert.ok(fadeIns >= 1);
  assert.equal(e._styleSwitchLock, null);
  assert.equal(e._styleSwitchResume, false);

  // A tap that lands just after halt (playing already false) must still resume.
  e.playing = true;
  gain.value = 1;
  const mid = e.switchStyle('techno', { fadeSec: 0.01 });
  await new Promise((r) => setTimeout(r, 4));
  e.playing = false; // simulate the in-flight halt window
  const late = e.switchStyle('ska', { fadeSec: 0.01 });
  await Promise.all([mid, late]);
  assert.equal(e.styleId, 'ska');
  assert.equal(e.playing, true);
  assert.equal(gain.value, 1);
});

test('Beat Guide accents: beat 1 downbeat, 6/8 beat 4 secondary pulse, other meters stay crisp', () => {
  const four = guideLedsHtml('4/4');
  assert.match(four, /mz-guide-led beat down" data-guide-step="0"/);
  assert.match(four, /mz-guide-led beat" data-guide-step="4"/);
  assert.equal((four.match(/ down/g) || []).length, 1);
  assert.equal((four.match(/ mid/g) || []).length, 0);

  const three = guideLedsHtml('3/4');
  assert.match(three, /data-guide-step="0"/);
  assert.equal((three.match(/ down/g) || []).length, 1);
  assert.equal((three.match(/ mid/g) || []).length, 0);

  const two = guideLedsHtml('2/4');
  assert.equal((two.match(/ down/g) || []).length, 1);
  assert.equal((two.match(/ mid/g) || []).length, 0);

  const six = guideLedsHtml('6/8');
  assert.match(six, /mz-guide-led beat down" data-guide-step="0"/);
  assert.match(six, /mz-guide-led beat mid" data-guide-step="6"/);
  assert.equal((six.match(/ mid/g) || []).length, 1);

  const css = readFileSync(new URL('../src/styles/mz.css', import.meta.url), 'utf8');
  assert.match(css, /\.mz-guide-led\.down/);
  assert.match(css, /\.mz-guide-led\.mid/);
  assert.match(css, /mz-downbeat-flash/);
  assert.match(css, /mz-midbeat-pulse/);
  assert.match(css, /height:\s*52px/);
  const guide = readFileSync(new URL('../src/ui/beatGuide.js', import.meta.url), 'utf8');
  assert.match(guide, /classList\.add\('flash'\)/);
});
