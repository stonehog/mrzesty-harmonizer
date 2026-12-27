/**
 * v0.5.15: Simple mode keeps New Groove and Feel on The band card, next to Mix.
 * Key, Bass octave and Auto Lick stay Musician-only.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { SketchpadEngine } from '../src/audio/engine.js';
import { buildShellHtml } from '../src/ui/shellTemplate.js';
import { TIPS } from '../src/ui/tips.js';
import { HELP_STEPS, helpMarkdown } from '../src/ui/helpContent.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const html = buildShellHtml(new SketchpadEngine(), 'light', 'major');
const css = readFileSync(join(ROOT, 'src/styles/mz.css'), 'utf8');
const ctl = readFileSync(join(ROOT, 'src/ui/shellController.js'), 'utf8');

function bandCard(markup) {
  const start = markup.indexOf('aria-labelledby="mz-h-band"');
  assert.ok(start >= 0, 'The band card is present');
  const end = markup.indexOf('</section>', start);
  assert.ok(end > start, 'The band card closes');
  return markup.slice(start, end);
}

function rowAround(card, needle) {
  const at = card.indexOf(needle);
  assert.ok(at >= 0, `missing ${needle} in The band card`);
  const before = card.slice(0, at);
  const opens = [...before.matchAll(/<div class="mz-row(?: [^"]*)?">/g)];
  assert.ok(opens.length, `no mz-row around ${needle}`);
  const rowStart = opens[opens.length - 1].index;
  const nextRow = card.slice(at).search(/<div class="mz-row(?: [^"]*)?">/);
  const rowEnd = nextRow >= 0 ? at + nextRow : card.length;
  return card.slice(rowStart, rowEnd);
}

test('Simple mode CSS still hides Musician-only rows, and Feel / New Groove are not in that set', () => {
  assert.match(css, /data-ux-mode='simple'\] \.mz-musician-only/);
  assert.match(css, /html\[data-mz-ux='simple'\] \.mz-musician-only/);
  const card = bandCard(html);
  const feelRow = rowAround(card, 'data-mz-feel="half"');
  const grooveRow = rowAround(card, 'id="mz-newgroove"');
  assert.doesNotMatch(feelRow, /mz-musician-only/);
  assert.doesNotMatch(grooveRow, /mz-musician-only/);
  assert.match(feelRow, /mz-row-feel/);
  assert.match(grooveRow, /mz-groove-label/);
  assert.match(html, /id="mz-newgroove"/);
  for (const feel of ['half', 'normal', 'double']) {
    assert.match(html, new RegExp(`data-mz-feel="${feel}"`));
  }
});

test('Feel and New Groove live in The band card directly under the Mix strip', () => {
  const card = bandCard(html);
  const mixAt = card.indexOf('id="mz-mix"');
  const feelAt = card.indexOf('data-mz-feel="half"');
  const grooveAt = card.indexOf('id="mz-newgroove"');
  const keyAt = card.indexOf('id="mz-key"');
  const octAt = card.indexOf('data-mz-oct=');
  const lickAt = card.indexOf('id="mz-autolick"');
  assert.ok(mixAt >= 0 && feelAt > mixAt, 'Feel follows Mix');
  assert.ok(grooveAt > feelAt, 'New Groove follows Feel');
  assert.ok(keyAt > grooveAt, 'Key stays after New Groove');
  assert.ok(octAt > keyAt, 'Bass octave stays after Key');
  assert.ok(lickAt > octAt, 'Auto Lick stays after Bass octave');
  assert.match(css, /\.mz-mix \+ \.mz-row/);
  assert.match(css, /max-width:\s*390px/);
});

test('Key, Bass octave and Auto Lick stay Musician-only', () => {
  const card = bandCard(html);
  assert.match(rowAround(card, 'id="mz-key"'), /mz-musician-only/);
  assert.match(rowAround(card, 'data-mz-oct='), /mz-musician-only/);
  assert.match(rowAround(card, 'id="mz-autolick"'), /mz-musician-only/);
});

test('Feel and New Groove stay interactive: not disabled, and the shared click path is not gated by Simple mode', () => {
  const card = bandCard(html);
  assert.doesNotMatch(card, /id="mz-newgroove"[^>]*disabled/);
  assert.doesNotMatch(card, /data-mz-feel="[^"]+"[^>]*disabled/);
  assert.match(ctl, /data-mz-feel/);
  assert.match(ctl, /setBandFeel/);
  assert.match(ctl, /newgroove/);
  assert.match(ctl, /engine\.newGroove\(\)/);
  const clickAt = ctl.indexOf("root.addEventListener('click'");
  const feelAt = ctl.indexOf("closest('[data-mz-feel]')");
  const grooveAt = ctl.indexOf("dataset.mzAction === 'newgroove'");
  assert.ok(clickAt >= 0 && feelAt > clickAt && grooveAt > clickAt);
  const feelBlock = ctl.slice(feelAt, feelAt + 180);
  const grooveBlock = ctl.slice(grooveAt, grooveAt + 120);
  assert.doesNotMatch(feelBlock, /uxMode|UX_SIMPLE|musician-only/);
  assert.doesNotMatch(grooveBlock, /uxMode|UX_SIMPLE|musician-only/);
});

test('tapping Feel or New Groove updates radio state, Groove #N and the live arrangement', () => {
  const e = new SketchpadEngine();
  assert.equal(e.bandFeel, 'normal');
  assert.equal(e.grooveLabel(), 'Groove #1');
  const before = e.arrangement();

  e.setBandFeel('half');
  assert.equal(e.bandFeel, 'half');
  e.setBandFeel('double');
  assert.equal(e.bandFeel, 'double');
  e.setBandFeel('normal');
  assert.equal(e.bandFeel, 'normal');

  const seed = e.newGroove();
  assert.equal(seed, 1);
  assert.equal(e.grooveLabel(), 'Groove #2');
  const after = e.arrangement();
  assert.notEqual(JSON.stringify(after.bass || after), JSON.stringify(before.bass || before));
});

test('Simple-mode copy mentions New Groove and Feel with Record, Play, Style and Mix', () => {
  const tip = TIPS.uxMode[1];
  for (const word of ['Record', 'Play', 'Style', 'Mix', 'New Groove', 'Feel']) {
    assert.ok(tip.includes(word), 'uxMode tip missing ' + word);
  }
  const simple = HELP_STEPS.find((s) => /Simple mode/.test(s.body) && /New Groove/.test(s.body) && /Feel/.test(s.body));
  assert.ok(simple, 'help Simple-mode description mentions New Groove and Feel');
  for (const word of ['Record', 'Play', 'Style', 'Mix']) {
    assert.ok(simple.body.includes(word), 'Simple help missing ' + word);
  }
  const md = helpMarkdown();
  assert.match(md, /Simple mode[\s\S]*New Groove[\s\S]*Feel/);
  assert.equal(readFileSync(join(ROOT, 'HOW-TO-USE.md'), 'utf8'), md);
});

test('package version is 0.5.15', () => {
  const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
  assert.equal(pkg.version, '0.5.15');
  assert.match(html, /MrZesty v0\.5\.15/);
});
