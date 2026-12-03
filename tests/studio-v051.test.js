import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';

import { STUDIO_TABS, stageReducer, initialStageState } from '../src/ui/stage.js';
import { buildShellHtml, VENMO_URL } from '../src/ui/shellTemplate.js';
import {
  HELP_STEPS,
  HELP_TIPS,
  SUPPORT_URL,
  helpBodyHtml,
  helpMarkdown,
} from '../src/ui/helpContent.js';

const engineStub = {
  variation: 'core', styleId: 'triphop', drumPatternId: 'triphop', bassPatternId: 'triphop',
  countInBars: 1, bpm: 90, bars: 4, swing: 0.3, bassRootSemis: 0, bassOctave: 0, bassVoice: 'auto',
  drumVolume: 0.85, bassVolume: 0.85, chopVolume: 0.85, masterVolume: 0.9, ideaName: 'x', lockTempo: false,
};
const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');

test('Studio Controls has four pages: Drums, Bass & Chops, Harmonizer & Effects, Vocals & Mix', () => {
  assert.deepEqual(STUDIO_TABS.map((t) => t.id), ['drums', 'bass', 'fx', 'vocals']);
  assert.deepEqual(STUDIO_TABS.map((t) => t.label), ['Drums', 'Bass & Chops', 'Harmonizer & Effects', 'Vocals & Mix']);
  const html = buildShellHtml(engineStub, 'light', 'major');
  assert.equal((html.match(/role="tab"/g) || []).length, 4);
  assert.equal((html.match(/role="tabpanel"/g) || []).length, 4);
  for (const t of STUDIO_TABS) {
    assert.ok(html.includes(`data-mzs-tab="${t.id}"`));
    assert.ok(html.includes(`data-mzs-panel="${t.id}"`));
  }
  // only the first page is visible by default
  assert.equal((html.match(/class="mzs-panel hidden"/g) || []).length, 3);
  assert.ok(html.includes('aria-selected="true"'));
  // the Studio drawer itself is still collapsed by default
  assert.ok(/id="mz-studio" class="mz-studio hidden"/.test(html));
});

test('every v0.4.4 console control is still in the markup (moved into pages, none dropped)', () => {
  const html = buildShellHtml(engineStub, 'light', 'major');
  const ids = [
    'bpm', 'bars', 'groove-swing', 'lock-bpm', 'style-pads', 'variation-pills', 'inline-groove-input', 'btn-inline-groove',
    'drums-on', 'drums-mute', 'drum-vol', 'drum-pads', 'chops-on', 'chops-mute', 'chop-vol', 'bass-on', 'bass-mute',
    'bass-vol', 'bass-pads', 'bass-root-keys', 'groove-prompt-input', 'btn-apply-groove', 'groove-quick-tags',
    'harm-on', 'harm-source-pills', 'preset-double-only', 'preset-double-triad', 'preset-harmony-only', 'doubler-on',
    'doubler-vol', 'doubler-width-pills', 'harm-key-select', 'harm-scale-type', 'harm-dry-vol', 'harm-vol', 'voices',
    'mic-gain', 'mic-auto-level', 'mic-check', 'mic-meter', 'tracks', 'pitch-note', 'btn-rec', 'auto-loop', 'metro',
    'count-in', 'master-vol', 'btn-save-top', 'btn-export-top', 'btn-reset', 'lite-toggle', 'idea-name', 'idea-list',
    'btn-save', 'btn-load', 'btn-delete', 'btn-export', 'btn-play', 'btn-stop', 'btn-audio', 'btn-help', 'status',
  ];
  for (const id of ids) assert.ok(html.includes(`id="${id}"`), 'missing #' + id);
  assert.ok(html.includes('data-bass-octave="-1"') && html.includes('data-bass-octave="1"'));
  assert.ok(html.includes('data-bass-voice="808slide"'));
  assert.ok(!/cumbia|shroom/i.test(html));
});

test('studio tab switching in the stage reducer', () => {
  let s = initialStageState();
  assert.equal(s.studioTab, 'drums');
  s = stageReducer(s, { type: 'STUDIO_TAB', tab: 'fx' });
  assert.equal(s.studioTab, 'fx');
  assert.equal(stageReducer(s, { type: 'STUDIO_TAB', tab: 'nope' }).studioTab, 'fx');
  s = stageReducer(s, { type: 'NEW_TAKE' });
  assert.equal(s.studioTab, 'fx'); // remembered
  s = stageReducer(s, { type: 'STUDIO_TAB', tab: 'vocals' });
  assert.equal(s.studioTab, 'vocals');
});

test('legacy dark console stylesheet is gone; light studio skin is loaded', () => {
  assert.ok(!existsSync(new URL('../src/styles/main.css', import.meta.url)));
  const idx = read('../index.html');
  assert.ok(idx.includes('src/styles/studio.css') && idx.includes('src/styles/mz.css'));
  assert.ok(!idx.includes('main.css'));
  const css = read('../src/styles/studio.css');
  assert.ok(!/wood-cheek|#0d0b09|#120e0a|--lcd-text/.test(css));
  assert.ok(css.includes('#e04832') && css.includes('#1c1c1e'));
});

test('Help reflects v0.5.x: no Enable Audio, covers every stage, tab, export and Venmo', () => {
  const html = helpBodyHtml();
  const md = helpMarkdown();
  for (const text of [html, md]) {
    assert.doesNotMatch(text, /Enable Audio/i);
    assert.doesNotMatch(text, /Unit 0\d/);
    for (const needle of [
      'Tap Record', 'Count-in', 'Tap button', 'Try Demo', 'Pick a style', 'Harmonizer', 'Doubler', 'Bright', 'Moody', 'Soulful',
      'Key', 'Bass octave', 'Studio Controls', 'Drums page', 'Bass & Chops page'.replace('&', text === html ? '&amp;' : '&'),
      'Harmonizer & Effects page'.replace('&', text === html ? '&amp;' : '&'), 'Vocals & Mix page'.replace('&', text === html ? '&amp;' : '&'),
      '15s', '30s', '60s', '1x Loop', 'Copy credit', 'Share Audio', 'Made with mrzesty.com', '@stonehog',
    ]) {
      assert.ok(text.includes(needle), 'help missing: ' + needle);
    }
  }
  assert.equal(SUPPORT_URL, VENMO_URL);
  assert.ok(html.includes(`href="${VENMO_URL}"`) && html.includes('rel="noopener noreferrer"'));
  assert.ok(!/paypal/i.test(html));
  assert.ok(HELP_STEPS.every((s) => s.title && s.body));
  assert.ok(HELP_TIPS.length >= 3);
  // HOW-TO-USE.md is generated from the same source
  assert.equal(read('../HOW-TO-USE.md'), md);
});
