/**
 * v0.5.6 UI: inline "i" tips at each control, the grouped style picker with the new beats and
 * "My Beat", and the Beat Pad card markup.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { TIPS, tip, tipIdsIn } from '../src/ui/tips.js';
import { buildShellHtml } from '../src/ui/shellTemplate.js';
import { beatPadHtml } from '../src/ui/beatPadUi.js';
import { STUDIO_CARD_TIPS } from '../src/ui/shellController.js';
import { SketchpadEngine } from '../src/audio/engine.js';
import { STYLE_PROFILES } from '../src/audio/kits.js';
import { PAD_ROWS, PAD_KITS } from '../src/audio/beatPad.js';
import { helpMarkdown } from '../src/ui/helpContent.js';

const html = buildShellHtml(new SketchpadEngine(), 'light', 'major');

test('every tip is short plain text: a title and 1–2 sentences', () => {
  for (const [id, [title, text]] of Object.entries(TIPS)) {
    assert.ok(title && title.length <= 40, id);
    const sentences = text.split(/(?<=[.!?])\s+/).filter(Boolean);
    assert.ok(sentences.length >= 1 && sentences.length <= 2, `${id}: ${sentences.length} sentences`);
    assert.ok(text.length <= 220, `${id} is ${text.length} chars`);
  }
  assert.equal(tip('nope'), '');
  assert.match(tip('record'), /data-tip="record"[^>]*aria-label="What is Record\?"/);
});

test('Stage 1, Stage 2, Beat Pad and export each carry their own tips', () => {
  const ids = new Set(tipIdsIn(html));
  for (const id of [
    'record', 'countin', 'bpm', 'tap', 'demo', 'openStudio',
    'play', 'newTake', 'style', 'newBeats', 'myBeat', 'harmonizer', 'voicing', 'doubler', 'beatSync', 'syncModes', 'keySync', 'key',
    'bassOctave', 'feel', 'density', 'groove', 'autoLick', 'export', 'studio',
    'beatPad', 'padGrid', 'padKit', 'padBpm', 'padSwing', 'padLive', 'padRecord', 'padPresets', 'padUse', 'padBand', 'padSave', 'padClear',
    'exportLength', 'credit', 'uxMode', 'styleCycle', 'bandMix',
  ]) {
    assert.ok(ids.has(id), 'missing tip: ' + id);
  }
  for (const id of ids) assert.ok(TIPS[id], 'unknown tip id ' + id);
  // Studio Controls cards get tips too.
  for (const id of Object.values(STUDIO_CARD_TIPS)) assert.ok(TIPS[id], id);
  const ctl = readFileSync(new URL('../src/ui/shellController.js', import.meta.url), 'utf8');
  assert.match(ctl, /tip\('vocalSync'\)/);
  assert.match(ctl, /mountTips\(root\)/);
  // Every tip text is used somewhere.
  const used = new Set([...ids, ...Object.values(STUDIO_CARD_TIPS), 'vocalSync']);
  for (const id of Object.keys(TIPS)) assert.ok(used.has(id), 'unused tip ' + id);
});

test('tips are never nested inside another button (tap-safe on mobile)', () => {
  const re = /<\/?button\b[^>]*>/g;
  let depth = 0;
  let m;
  while ((m = re.exec(html))) {
    if (m[0].startsWith('</')) depth--;
    else {
      if (/data-tip=/.test(m[0])) assert.equal(depth, 0, 'tip inside a button near ' + html.slice(m.index - 80, m.index));
      depth++;
    }
  }
  assert.equal(depth, 0);
});

test('tip popover: tap opens, tap again / outside / Escape closes', () => {
  const src = readFileSync(new URL('../src/ui/tips.js', import.meta.url), 'utf8');
  assert.match(src, /addEventListener\(\s*'click'/);
  assert.match(src, /'Escape'/);
  assert.match(src, /aria-expanded/);
  assert.match(src, /preventDefault\(\)/);
  const css = readFileSync(new URL('../src/styles/mz.css', import.meta.url), 'utf8');
  assert.match(css, /\.mz-tipbtn::after\s*{[^}]*inset:\s*-10px/, '40px tap target');
});

test('style picker: originals, the twelve new beats, and My Beat', () => {
  assert.equal((html.match(/data-mz-style="/g) || []).length, STYLE_PROFILES.length);
  assert.match(html, /MrZesty originals/);
  assert.match(html, /New beats/);
  assert.match(html, /id="mz-mybeat"/);
  const iOrig = html.indexOf('MrZesty originals');
  const iNew = html.indexOf('New beats');
  assert.ok(iOrig < html.indexOf('data-mz-style="ska"') && html.indexOf('data-mz-style="ska"') < iNew);
  assert.ok(iNew < html.indexOf('data-mz-style="trap"'));
  assert.match(html, /MrZesty v0\.5\.\d+/);
});

test('Beat Pad card: 7 rows × 16 steps, kits, live pads, use / save controls', () => {
  const pad = beatPadHtml();
  assert.equal((pad.match(/data-pad-cell="/g) || []).length, PAD_ROWS.length * 16);
  assert.equal((pad.match(/data-pad-hit="/g) || []).length, PAD_ROWS.length);
  assert.equal((pad.match(/data-pad-kit="/g) || []).length, PAD_KITS.length);
  for (const id of ['mz-pad-use', 'mz-pad-play', 'mz-pad-save', 'mz-pad-load', 'mz-pad-del', 'mz-pad-rec', 'mz-pad-band', 'mz-pad-clear', 'mz-pad-preset', 'mz-pad-swing']) {
    assert.match(pad, new RegExp(`id="${id}"`), id);
  }
  assert.ok(html.includes('id="mz-pad"'), 'pad card is on Stage 2');
  assert.ok(html.indexOf('id="mz-pad"') < html.indexOf('id="mz-h-voice"'), 'right under the styles');
});

test('Help covers the new beats, Beat Pad, inline tips and background playback', () => {
  const md = helpMarkdown();
  for (const n of ['Make your own beat (Beat Pad)', 'Trap', 'Jersey Club', 'G-Funk', 'Record taps', 'Use as my beat', 'tap the small “i”', 'background']) {
    assert.ok(md.includes(n), 'help missing ' + n);
  }
  assert.equal(readFileSync(new URL('../HOW-TO-USE.md', import.meta.url), 'utf8'), md);
});
