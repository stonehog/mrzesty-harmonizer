/**
 * v0.5 two-stage shell: Stage 1 "Capture" (one Record button) and Stage 2 "Experiment"
 * (styles, harmonizer, doubler, key, bass octave, creator export). The complete v0.4.4
 * Studio Console is mounted unchanged inside the collapsed "Studio Controls" drawer, so every
 * existing control keeps working.
 */

import { BASS_ROOTS, BASS_OCTAVES, STYLE_PROFILES } from '../audio/kits.js';
import { SCALE_TYPES, buildConsoleHtml, escapeHtml } from './consoleTemplate.js';
import { STUDIO_TABS } from './stage.js';
import { BAND_FEELS } from '../audio/groove.js';
import { EXPORT_PRESETS, CREDIT_TEXT, VENMO_URL, VENMO_HANDLE } from '../audio/backingTrack.js';
import { tip } from './tips.js';
import { beatPadHtml } from './beatPadUi.js';

/** One style button (Stage 2 picker). */
function styleButton(sp) {
  return `
            <button type="button" class="mz-style" role="radio" aria-checked="false" data-mz-style="${sp.id}" title="${escapeHtml(sp.title)} (${sp.defaultBpm} BPM)">
              <span class="mz-style-name">${escapeHtml(sp.shortName)}</span>
              <span class="mz-style-badge">${escapeHtml(sp.badge)}</span>
            </button>`;
}

/** v0.5.6: originals first, then the new beats, then "My Beat" from the Beat Pad. */
function styleGrid() {
  const originals = STYLE_PROFILES.filter((s) => s.group !== 'beats');
  const beats = STYLE_PROFILES.filter((s) => s.group === 'beats');
  return `
          <p class="mz-style-group">MrZesty originals</p>
          ${originals.map(styleButton).join('')}
          <p class="mz-style-group">New beats ${tip('newBeats')}</p>
          ${beats.map(styleButton).join('')}
          <p class="mz-style-group">Your own ${tip('myBeat')}</p>
            <button type="button" class="mz-style mz-style-mine" role="radio" aria-checked="false" id="mz-mybeat" title="Your Beat Pad pattern">
              <span class="mz-style-name">My Beat</span>
              <span class="mz-style-badge">From your Beat Pad</span>
            </button>`;
}

export { VENMO_URL };

/** Compact voicing choices for the Harmonizer (Chromatic Lock stays in Studio Controls). */
export const VOICING_CHOICES = [
  { id: 'major', label: 'Bright', hint: 'Major 3rd + 5th' },
  { id: 'minor', label: 'Moody', hint: 'Minor 3rd + 5th' },
  { id: 'sixth', label: 'Soulful', hint: '3rd + 6th' },
  { id: 'power', label: 'Open', hint: '4th + 5th' },
].filter((c) => SCALE_TYPES.some((s) => s.id === c.id));

const DONATE_LINK = `<a class="mz-donate" href="${VENMO_URL}" target="_blank" rel="noopener noreferrer" title="Support MrZesty via Venmo ${VENMO_HANDLE}">Donate</a>`;

export function buildShellHtml(engine, currentFinish, scaleTypeId) {
  return `
  <div class="mz" id="mz" data-stage="capture">
    <header class="mz-head" role="banner">
      <div class="mz-word" aria-label="MrZesty">Mr<b>Zesty</b></div>
      <nav class="mz-nav" aria-label="Site">
        <button type="button" id="mz-help" class="mz-link">Help</button>
        ${DONATE_LINK}
      </nav>
    </header>

    <main class="mz-stage mz-capture" id="mz-capture" aria-label="Capture">
      <div class="mz-rec-wrap">
        <div class="mz-ring" id="mz-ring" aria-hidden="true"></div>
        <button type="button" id="mz-rec" class="mz-rec" aria-label="Record your voice"><span class="mz-rec-mark"></span></button>
        <span class="mz-rec-tip">${tip('record')}</span>
      </div>
      <h2 class="mz-prompt" id="mz-prompt">Tap to record your voice</h2>
      <p class="mz-sub" id="mz-sub">Sing or hum. MrZesty records one short loop, then lets you try styles.</p>
      <p class="mz-status" id="mz-status" role="status" aria-live="polite"></p>

      <div class="mz-strip" role="group" aria-label="Recording options">
        <button type="button" id="mz-countin" class="mz-chip" aria-pressed="true" title="One bar of quiet clicks (4-3-2-1) before the take starts">
          <span class="mz-dot"></span>Count-in
        </button>${tip('countin')}
        <div class="mz-bpm" title="Tempo of the loop">
          <span class="mz-cap">BPM ${tip('bpm')}</span><strong id="mz-bpm">90</strong>
          <button type="button" id="mz-tap" class="mz-chip mz-chip-small">Tap</button>${tip('tap')}
        </div>
      </div>

      <div class="mz-escape">
        <button type="button" id="mz-demo" class="mz-link">Try Demo</button>${tip('demo')}
        <span aria-hidden="true">·</span>
        <button type="button" id="mz-open-studio" class="mz-link">Open Studio</button>${tip('openStudio')}
        <span id="mz-back-sep" class="hidden" aria-hidden="true">·</span>
        <button type="button" id="mz-back-take" class="mz-link hidden">Back to your take</button>
      </div>
    </main>

    <main class="mz-stage mz-experiment" id="mz-experiment" aria-label="Experiment">
      <div class="mz-transport" role="group" aria-label="Playback">
        <button type="button" id="mz-play" class="mz-play" aria-label="Play">
          <span class="mz-play-icon" aria-hidden="true"></span><span id="mz-play-label">Play</span>
        </button>${tip('play')}
        <span class="mz-loop-pill" id="mz-loop-pill" title="Your take loops while you experiment">
          <span class="mz-loop-glyph" aria-hidden="true">&#8635;</span><span id="mz-loop-text">Looping</span>
        </span>${tip('loop')}
        <button type="button" id="mz-newtake" class="mz-btn-ghost">&#9679; New Take</button>${tip('newTake')}
      </div>

      <section class="mz-card" aria-labelledby="mz-h-style">
        <h3 id="mz-h-style" class="mz-h">Pick a style ${tip('style')}<span class="mz-h-sub">tap one to hear it</span></h3>
        <div class="mz-styles" id="mz-styles" role="radiogroup" aria-label="Musical style">
          ${styleGrid()}
        </div>
      </section>
${beatPadHtml()}

      <div class="mz-grid2">
        <section class="mz-card" aria-labelledby="mz-h-voice">
          <h3 id="mz-h-voice" class="mz-h">Your voice</h3>
          <div class="mz-row">
            <div class="mz-row-text"><strong>Harmonizer ${tip('harmonizer')}</strong><span>Stack harmony voices on your take</span></div>
            <button type="button" id="mz-harm" class="mz-switch" role="switch" aria-checked="false" aria-label="Harmonizer"><span></span></button>
          </div>
          <div class="mz-voicing hidden" id="mz-voicing" role="radiogroup" aria-label="Harmony voicing">
            <span class="mz-voicing-tip">${tip('voicing')}</span>
            ${VOICING_CHOICES.map(
              (c) => `<button type="button" class="mz-seg" role="radio" aria-checked="false" data-mz-voicing="${c.id}" title="${c.hint}">${c.label}</button>`
            ).join('')}
          </div>
          <div class="mz-row">
            <div class="mz-row-text"><strong>Doubler ${tip('doubler')}</strong><span>Thicken it, like a studio double</span></div>
            <button type="button" id="mz-dbl" class="mz-switch" role="switch" aria-checked="false" aria-label="Doubler"><span></span></button>
          </div>
          <div class="mz-row">
            <div class="mz-row-text"><strong>Beat Sync ${tip('beatSync')}</strong><span id="mz-sync-readout">Lines your take up with the beat</span></div>
            <button type="button" id="mz-sync" class="mz-switch" role="switch" aria-checked="false" aria-label="Beat Sync"><span></span></button>
          </div>
          <div class="mz-voicing mz-sync-modes hidden" id="mz-sync-modes" role="radiogroup" aria-label="Beat Sync mode">
            <button type="button" class="mz-seg" role="radio" aria-checked="false" data-mz-sync="voice" title="The band changes tempo to match how you sang">Match Voice</button>
            <button type="button" class="mz-seg" role="radio" aria-checked="false" data-mz-sync="lock" title="Keep the band's tempo and gently fit your take to it">Lock to Beat</button>
            <span class="mz-voicing-tip">${tip('syncModes')}</span>
          </div>
          <div class="mz-row">
            <div class="mz-row-text"><strong>Voice Key Sync ${tip('keySync')}</strong><span id="mz-keysync-readout">The band plays in the key you sing in</span></div>
            <button type="button" id="mz-keysync" class="mz-switch" role="switch" aria-checked="true" aria-label="Voice Key Sync"><span></span></button>
          </div>
        </section>

        <section class="mz-card" aria-labelledby="mz-h-band">
          <h3 id="mz-h-band" class="mz-h">The band</h3>
          <div class="mz-row">
            <div class="mz-row-text"><strong>Key ${tip('key')}</strong><span id="mz-key-sub">Pick one by hand (turns Voice Key Sync off)</span></div>
            <select id="mz-key" class="mz-select" aria-label="Key">
              ${BASS_ROOTS.map((r) => `<option value="${r.semitones}">${escapeHtml(r.id.replace('b', '♭').replace('#', '♯'))}</option>`).join('')}
            </select>
          </div>
          <div class="mz-row">
            <div class="mz-row-text"><strong>Bass octave ${tip('bassOctave')}</strong><span>Lower or higher bass</span></div>
            <div class="mz-segs" role="radiogroup" aria-label="Bass octave">
              ${BASS_OCTAVES.map(
                (o) => `<button type="button" class="mz-seg" role="radio" aria-checked="false" data-mz-oct="${o.id}">${escapeHtml(o.label)}</button>`
              ).join('')}
            </div>
          </div>
          <div class="mz-row mz-row-feel">
            <div class="mz-row-text"><strong>Feel ${tip('feel')}</strong><span>Half or double time</span></div>
            ${bandFeelSegs()}
          </div>
          <div class="mz-row">
            <div class="mz-row-text"><strong>Groove ${tip('groove')}</strong><span class="mz-groove-label">Groove #1</span></div>
            <button type="button" id="mz-newgroove" class="mz-pillbtn" data-mz-action="newgroove" aria-label="New Groove: next bassline and chops">New Groove</button>
          </div>
          <div class="mz-row">
            <div class="mz-row-text"><strong>Auto Lick ${tip('autoLick')}</strong><span>Answers your voice in the gaps</span></div>
            <button type="button" id="mz-autolick" class="mz-switch" role="switch" aria-checked="false" aria-label="Auto Lick" data-mz-action="autolick"><span></span></button>
          </div>
        </section>
      </div>

      <div class="mz-export-wrap">
        <button type="button" id="mz-export-open" class="mz-export-cta">
          <span>Export for TikTok / IG Story</span><small>Audio backing track · 15s, 30s, 60s</small>
        </button>${tip('export')}
      </div>

      <section class="mz-studio-wrap">
        <button type="button" id="mz-studio-toggle" class="mz-studio-toggle" aria-expanded="false" aria-controls="mz-studio">
          <span>Studio Controls</span><small>Drums, bass &amp; chops, harmonizer &amp; effects, vocals &amp; mix</small><i aria-hidden="true">&#9662;</i>
        </button>${tip('studio')}
        <div id="mz-studio" class="mz-studio hidden" role="region" aria-label="Studio Controls">
          <div class="mzs">
            <div class="mzs-top">
              <div class="mzs-transport" id="mzs-transport" role="group" aria-label="Studio transport"></div>
              <div class="mzs-status" id="mzs-status"></div>
            </div>
            <div class="mzs-tabs" id="mzs-tabs" role="tablist" aria-label="Studio Controls pages">
              ${STUDIO_TABS.map(
                (t, i) => `<button type="button" role="tab" class="mzs-tab${i === 0 ? ' active' : ''}" id="mzs-tab-${t.id}" data-mzs-tab="${t.id}" aria-selected="${i === 0}" aria-controls="mzs-panel-${t.id}" tabindex="${i === 0 ? 0 : -1}">${escapeHtml(t.label)}</button>`
              ).join('')}
            </div>
            ${STUDIO_TABS.map(
              (t, i) => `<div class="mzs-panel${i === 0 ? '' : ' hidden'}" id="mzs-panel-${t.id}" role="tabpanel" aria-labelledby="mzs-tab-${t.id}" data-mzs-panel="${t.id}"></div>`
            ).join('')}
            <div class="mzs-legacy hidden" id="mzs-legacy" aria-hidden="true">
              ${buildConsoleHtml(engine, currentFinish, scaleTypeId)}
            </div>
          </div>
        </div>
      </section>
    </main>

    <footer class="mz-foot">
      <span>MrZesty v0.5.6</span><span aria-hidden="true">·</span>
      <a href="${VENMO_URL}" target="_blank" rel="noopener noreferrer">Support via Venmo ${VENMO_HANDLE}</a>
    </footer>

    <div class="mz-sheet-backdrop hidden" id="mz-sheet" role="dialog" aria-modal="true" aria-labelledby="mz-sheet-title">
      <div class="mz-sheet">
        <div class="mz-sheet-head">
          <h2 id="mz-sheet-title">Export backing track</h2>
          <button type="button" id="mz-sheet-close" class="mz-link" aria-label="Close export">Close</button>
        </div>
        <p class="mz-sheet-lead" id="mz-sheet-lead">Audio only. Drop it under a TikTok, Reel or Story.</p>
        <p class="mz-sheet-len">Length ${tip('exportLength')}</p>
        <div class="mz-presets" id="mz-presets" role="radiogroup" aria-label="Length">
          ${EXPORT_PRESETS.map(
            (p, i) => `
            <button type="button" class="mz-preset${i === 1 ? ' active' : ''}" role="radio" aria-checked="${i === 1}" data-mz-preset="${p.id}">
              <strong>${escapeHtml(p.label)}</strong><span>${escapeHtml(p.caption)}</span>
            </button>`
          ).join('')}
        </div>
        <div class="mz-sheet-actions">
          <button type="button" id="mz-dl" class="mz-primary">Download WAV</button>
          <button type="button" id="mz-share" class="mz-secondary hidden">Share Audio</button>
        </div>
        <p class="mz-sheet-status" id="mz-sheet-status" role="status" aria-live="polite"></p>
        <div class="mz-credit">
          <div><span class="mz-cap">Credit ${tip('credit')}</span><code id="mz-credit-text">${CREDIT_TEXT}</code></div>
          <button type="button" id="mz-copy-credit" class="mz-secondary">Copy credit</button>
        </div>
        <p class="mz-tip"><a href="${VENMO_URL}" target="_blank" rel="noopener noreferrer">Tip ${VENMO_HANDLE} on Venmo</a></p>
      </div>
    </div>
  </div>`;
}

/** Half · Normal · Double segmented pill (shared by Stage 2 and Studio Controls). */
export function bandFeelSegs() {
  return `<div class="mz-segs" role="radiogroup" aria-label="Band feel">${BAND_FEELS.map(
    (f) => `<button type="button" class="mz-seg" role="radio" aria-checked="false" data-mz-feel="${f.id}" title="${escapeHtml(f.title)}">${f.label}</button>`
  ).join('')}</div>`;
}
