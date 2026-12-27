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
import { TIME_SIGNATURES } from '../audio/meter.js';
import { guideLedsHtml } from './meterChrome.js';
import { DEFAULT_BAND_VOLUME, DEFAULT_VOCAL_VOLUME } from '../audio/mixLevels.js';

function meterPills(engine) {
  const cur = engine.timeSignature || '4/4';
  return TIME_SIGNATURES.map(
    (m) =>
      `<button type="button" class="mz-chip mz-chip-small" role="radio" aria-checked="${m.id === cur ? 'true' : 'false'}" data-mz-meter="${m.id}" title="${m.blurb}">${m.label}</button>`,
  ).join('');
}

/** One style button (Stage 2 picker). */
function styleButton(sp) {
  return `
            <button type="button" class="mz-style" role="radio" aria-checked="false" data-mz-style="${sp.id}" title="${escapeHtml(sp.title)} (${sp.defaultBpm} BPM)">
              <span class="mz-style-name">${escapeHtml(sp.shortName)}</span>
              <span class="mz-style-badge">${escapeHtml(sp.badge)}</span>
            </button>`;
}

/** v0.5.6: originals first, then the new beats, then Indian styles, then "My Beat". */
function styleGrid() {
  const originals = STYLE_PROFILES.filter((s) => s.group !== 'beats' && s.group !== 'indian');
  const beats = STYLE_PROFILES.filter((s) => s.group === 'beats');
  const indian = STYLE_PROFILES.filter((s) => s.group === 'indian');
  return `
          <p class="mz-style-group">MrZesty originals</p>
          ${originals.map(styleButton).join('')}
          <p class="mz-style-group">New beats ${tip('newBeats')}</p>
          ${beats.map(styleButton).join('')}
          <p class="mz-style-group">Indian styles ${tip('indianStyles')}</p>
          ${indian.map(styleButton).join('')}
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
  <div class="mz" id="mz" data-stage="capture" data-ux-mode="musician">
    <div class="mz-count-flash" id="mz-count-flash" aria-hidden="true"></div>
    <header class="mz-head" role="banner">
      <div class="mz-head-brand">
        <div class="mz-word" aria-label="MrZesty">Mr<b>Zesty</b></div>
        <div class="mz-ux" role="radiogroup" aria-label="Interface mode">
          <button type="button" class="mz-chip mz-chip-small" role="radio" aria-checked="false" data-mz-ux="simple">Simple</button>
          <button type="button" class="mz-chip mz-chip-small" role="radio" aria-checked="true" data-mz-ux="musician">Musician</button>
          ${tip('uxMode')}
        </div>
      </div>
      <nav class="mz-nav" aria-label="Site">
        <button type="button" id="mz-theme" class="mz-link mz-theme-btn" data-theme-mode="system" aria-label="Theme: Auto. Tap to change.">
          <svg class="mz-ico mz-ico-sun" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2.5M12 19.5V22M2 12h2.5M19.5 12H22M4.9 4.9l1.8 1.8M17.3 17.3l1.8 1.8M4.9 19.1l1.8-1.8M17.3 6.7l1.8-1.8"/></svg>
          <svg class="mz-ico mz-ico-moon" viewBox="0 0 24 24" aria-hidden="true"><path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z"/></svg>
          <span class="mz-theme-label">Auto</span>
        </button>
        <span class="mz-navitem"><button type="button" id="mz-sync-open" class="mz-link">Sync check</button>${tip('syncCheck')}</span>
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

      <div class="mz-guide" id="mz-guide" aria-label="Beat guide: 16 steps per bar, 4/4">
        <div class="mz-guide-head">
          <span class="mz-guide-label">Beat guide ${tip('beatGuide')}</span>
          <span class="mz-guide-readout" id="mz-guide-readout">Step 01 / 16</span>
        </div>
        <div class="mz-guide-leds" id="mz-guide-leds" aria-hidden="true">
          ${guideLedsHtml(engine.timeSignature || '4/4')}
        </div>
        <div class="mz-guide-count" id="mz-guide-count" aria-live="off"></div>
      </div>
      <h2 class="mz-prompt" id="mz-prompt">Tap to record your voice</h2>
      <p class="mz-sub" id="mz-sub">Sing or hum. MrZesty records one short loop, then lets you try styles.</p>
      <p class="mz-status" id="mz-status" role="status" aria-live="polite"></p>

      <div class="mz-strip" role="group" aria-label="Recording options">
        <button type="button" id="mz-countin" class="mz-chip" aria-pressed="true" title="One bar of clicks counted down to 1 (4-3-2-1 in 4/4) before the take starts; the last click is accented">
          <span class="mz-dot"></span>Count-in
        </button>${tip('countin')}
        <button type="button" id="mz-flash" class="mz-chip" aria-pressed="true" title="Flash the screen on every beat while you count in and record. Turn it off in a dark room.">
          <span class="mz-dot"></span>Flash
        </button>${tip('beatFlash')}
        <div class="mz-bpm mz-musician-only" title="Tempo of the loop">
          <span class="mz-cap">BPM ${tip('bpm')}</span><strong id="mz-bpm">90</strong>
          <button type="button" id="mz-tap" class="mz-chip mz-chip-small">Tap</button>${tip('tap')}
        </div>
        <div class="mz-loopsel" role="radiogroup" aria-label="Loop length">
          <span class="mz-cap">Loop ${tip('loopLength')}</span>
          <button type="button" class="mz-chip mz-chip-small" role="radio" aria-checked="false" data-mz-bars="2">2 bars</button>
          <button type="button" class="mz-chip mz-chip-small" role="radio" aria-checked="true" data-mz-bars="4">4 bars</button>
        </div>
        <div class="mz-loopsel mz-meter mz-musician-only" role="radiogroup" aria-label="Time signature">
          <span class="mz-cap">Time ${tip('timeSignature')}</span>
          ${meterPills(engine)}
        </div>
        <div class="mz-loopsel mz-clicks" role="radiogroup" aria-label="Click volume">
          <span class="mz-cap">Click ${tip('clickVolume')}</span>
          ${['soft', 'normal', 'loud'].map((id) => `<button type="button" class="mz-chip mz-chip-small" role="radio" aria-checked="${id === 'normal'}" data-mz-click="${id}">${id[0].toUpperCase() + id.slice(1)}</button>`).join('')}
        </div>
      </div>

      <div class="mz-escape">
        <button type="button" id="mz-demo" class="mz-link">Try Demo</button>${tip('demo')}
        <span class="mz-musician-only" aria-hidden="true">·</span>
        <button type="button" id="mz-open-studio" class="mz-link mz-musician-only">Open Studio</button><span class="mz-musician-only">${tip('openStudio')}</span>
        <span id="mz-back-sep" class="hidden" aria-hidden="true">·</span>
        <button type="button" id="mz-back-take" class="mz-link hidden">Back to your take</button>
      </div>
      <div class="mz-lane-note" id="mz-lane-note" role="status" aria-live="polite"></div>
      <div class="mz-sync-nudge hidden" id="mz-sync-nudge" role="note">
        <p id="mz-sync-nudge-text"></p>
        <div class="mz-sync-nudge-actions">
          <button type="button" id="mz-sync-nudge-run" class="mz-pillbtn">Run Sync check</button>
          <button type="button" id="mz-sync-nudge-off" class="mz-link">Not now</button>
        </div>
      </div>
      <div class="mz-session mz-session-capture hidden" id="mz-capture-session" role="group" aria-label="Takes and session">
        <button type="button" id="mz-redo-capture" class="mz-pillbtn" data-mz-redo>&#8634; Redo last take</button>${tip('redo')}
        <span class="mz-session-gap" aria-hidden="true"></span>
        <button type="button" id="mz-scratch-capture" class="mz-danger" data-mz-scratch>Start from Scratch</button>${tip('startScratch')}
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
        <button type="button" id="mz-scratch" class="mz-danger">Start from Scratch</button>${tip('startScratch')}
        <div class="mz-loopsel mz-loopsel-stage2" role="radiogroup" aria-label="Loop length">
          <span class="mz-cap">Loop ${tip('loopLength')}</span>
          <button type="button" class="mz-chip mz-chip-small" role="radio" aria-checked="false" data-mz-bars="2">2 bars</button>
          <button type="button" class="mz-chip mz-chip-small" role="radio" aria-checked="true" data-mz-bars="4">4 bars</button>
        </div>
        <div class="mz-loopsel mz-meter mz-musician-only" role="radiogroup" aria-label="Time signature">
          <span class="mz-cap">Time ${tip('timeSignature')}</span>
          ${meterPills(engine)}
        </div>
      </div>
      <div class="mz-session mz-session-takes" role="group" aria-label="Takes">
        <button type="button" id="mz-newtake" class="mz-btn-ghost">&#9679; New Take</button>${tip('newTake')}
        <button type="button" id="mz-redo" class="mz-pillbtn">&#8634; Redo last take</button>${tip('redo')}
      </div>

      <section class="mz-card" aria-labelledby="mz-h-style">
        <h3 id="mz-h-style" class="mz-h">Pick a style ${tip('style')}<span class="mz-h-sub">tap one to hear it</span></h3>
        <div class="mz-style-cycle-wrap mz-simple-only">
          <button type="button" id="mz-style-cycle" class="mz-style-cycle" aria-label="Style: Trip-Hop. Tap for the next style.">
            <span class="mz-style-cycle-kicker">Style</span>
            <strong id="mz-style-cycle-name">Trip-Hop</strong>
            <span class="mz-style-cycle-hint">Tap for next</span>
          </button>${tip('styleCycle')}
        </div>
        <div class="mz-styles mz-musician-only" id="mz-styles" role="radiogroup" aria-label="Musical style">
          ${styleGrid()}
        </div>
      </section>
      <div class="mz-musician-only">
${beatPadHtml()}
      </div>

      <div class="mz-grid2">
        <section class="mz-card mz-musician-only" aria-labelledby="mz-h-voice">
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
            <button type="button" class="mz-seg active" role="radio" aria-checked="true" data-mz-sync="voice" title="The band changes tempo to match how you sang">Match Voice</button>
            <button type="button" class="mz-seg" role="radio" aria-checked="false" data-mz-sync="lock" title="Keep the band's tempo and gently fit your take to it">Lock to Beat</button>
            <span class="mz-voicing-tip">${tip('syncModes')}</span>
          </div>
          <div class="mz-row" id="mz-align-row">
            <div class="mz-row-text"><strong>Auto-align vocal ${tip('autoAlign')}</strong><span id="mz-align-readout">Off — your take stays exactly where you sang it against the beat</span></div>
            <button type="button" id="mz-align-undo" class="mz-link hidden">Undo</button>
            <button type="button" id="mz-align" class="mz-switch" role="switch" aria-checked="false" aria-label="Auto-align vocal"><span></span></button>
          </div>
          <div class="mz-row mz-row-timing" id="mz-timing-row">
            <div class="mz-row-text"><strong>Vocal timing ${tip('vocalTiming')}</strong><span id="mz-timing-readout">Record a take to nudge it earlier or later</span></div>
            <select id="mz-timing-lane" class="mz-select hidden" aria-label="Which take to nudge"></select>
            <button type="button" id="mz-timing-reset" class="mz-link hidden">Reset</button>
          </div>
          <div class="mz-timing-slider" id="mz-timing-slider">
            <span aria-hidden="true">Earlier</span>
            <input type="range" id="mz-timing" min="-300" max="300" step="5" value="0" disabled aria-label="Vocal timing in milliseconds, negative is earlier" />
            <span aria-hidden="true">Later</span>
          </div>
          <div class="mz-row" id="mz-sync-row">
            <div class="mz-row-text"><strong>Sync check ${tip('syncCheck')}</strong><span id="mz-sync-cal-readout">Not run yet. Fixes off-beat takes on Bluetooth headphones.</span></div>
            <button type="button" id="mz-sync-run" class="mz-pillbtn">Run</button>
          </div>
          <div class="mz-row">
            <div class="mz-row-text"><strong>Voice Key Sync ${tip('keySync')}</strong><span id="mz-keysync-readout">The band plays in the key you sing in</span></div>
            <button type="button" id="mz-keysync" class="mz-switch" role="switch" aria-checked="true" aria-label="Voice Key Sync"><span></span></button>
          </div>
        </section>

        <section class="mz-card" aria-labelledby="mz-h-band">
          <h3 id="mz-h-band" class="mz-h">The band ${tip('bandMix')}</h3>
          <div class="mz-mix" id="mz-mix" role="group" aria-label="Mix">
            <label class="mz-mix-fader">
              <span>Vocals</span>
              <input type="range" id="mz-mix-vox" min="0" max="1" step="0.01" value="${DEFAULT_VOCAL_VOLUME}" aria-label="Vocals mix" />
            </label>
            <label class="mz-mix-fader">
              <span>Drums</span>
              <input type="range" id="mz-mix-drums" min="0" max="1" step="0.01" value="${engine.drumVolume ?? DEFAULT_BAND_VOLUME}" aria-label="Drums mix" />
            </label>
            <label class="mz-mix-fader">
              <span>Bass</span>
              <input type="range" id="mz-mix-bass" min="0" max="1" step="0.01" value="${engine.bassVolume ?? DEFAULT_BAND_VOLUME}" aria-label="Bass mix" />
            </label>
            <label class="mz-mix-fader">
              <span>Chops</span>
              <input type="range" id="mz-mix-chops" min="0" max="1" step="0.01" value="${engine.chopVolume ?? DEFAULT_BAND_VOLUME}" aria-label="Chops mix" />
            </label>
          </div>
          <div class="mz-row mz-row-feel">
            <div class="mz-row-text"><strong>Feel ${tip('feel')}</strong><span>Half or double time</span></div>
            ${bandFeelSegs()}
          </div>
          <div class="mz-row mz-row-density">
            <div class="mz-row-text"><strong>Density ${tip('density')}</strong><span>Sparse, Normal or Dense</span></div>
            ${densitySegs()}
          </div>
          <div class="mz-row mz-row-groove">
            <div class="mz-row-text"><strong>Groove ${tip('groove')}</strong><span class="mz-groove-label">Groove #1</span></div>
            <button type="button" id="mz-newgroove" class="mz-pillbtn" data-mz-action="newgroove" aria-label="New Groove: next bassline and chops">New Groove</button>
          </div>
          <div class="mz-row mz-musician-only">
            <div class="mz-row-text"><strong>Key ${tip('key')}</strong><span id="mz-key-sub">Pick one by hand (turns Voice Key Sync off)</span></div>
            <select id="mz-key" class="mz-select" aria-label="Key">
              ${BASS_ROOTS.map((r) => `<option value="${r.semitones}">${escapeHtml(r.id.replace('b', '♭').replace('#', '♯'))}</option>`).join('')}
            </select>
          </div>
          <div class="mz-row mz-musician-only">
            <div class="mz-row-text"><strong>Bass octave ${tip('bassOctave')}</strong><span>Lower or higher bass</span></div>
            <div class="mz-segs" role="radiogroup" aria-label="Bass octave">
              ${BASS_OCTAVES.map(
                (o) => `<button type="button" class="mz-seg" role="radio" aria-checked="false" data-mz-oct="${o.id}">${escapeHtml(o.label)}</button>`
              ).join('')}
            </div>
          </div>
          <div class="mz-row mz-musician-only">
            <div class="mz-row-text"><strong>Auto Lick ${tip('autoLick')}</strong><span>Answers your voice in the gaps</span></div>
            <button type="button" id="mz-autolick" class="mz-switch" role="switch" aria-checked="false" aria-label="Auto Lick" data-mz-action="autolick"><span></span></button>
          </div>
        </section>
      </div>

      <div class="mz-export-wrap">
        <div class="mz-actions" role="group" aria-label="Save and share">
          <button type="button" id="mz-export-open" class="mz-action">
            <svg class="mz-ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v12m0 0l-4.5-4.5M12 15l4.5-4.5"/><path d="M4 17v2.5A1.5 1.5 0 0 0 5.5 21h13a1.5 1.5 0 0 0 1.5-1.5V17"/></svg>
            <span>Export</span>
          </button>
          <button type="button" id="mz-share-main" class="mz-action hidden">
            <svg class="mz-ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 15V3m0 0L7.5 7.5M12 3l4.5 4.5"/><path d="M4 13v6.5A1.5 1.5 0 0 0 5.5 21h13a1.5 1.5 0 0 0 1.5-1.5V13"/></svg>
            <span>Share</span>
          </button>${tip('export')}
          <span class="mz-actions-note">Audio backing track · 15s, 30s, 60s · TikTok / IG Story</span>
        </div>
      </div>

      <section class="mz-studio-wrap mz-musician-only">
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
      <span>MrZesty v0.5.17</span><span aria-hidden="true">·</span>
      <a href="${VENMO_URL}" target="_blank" rel="noopener noreferrer">Support via Venmo ${VENMO_HANDLE}</a>
    </footer>

    <div class="mz-sheet-backdrop hidden" id="mz-sync-sheet" role="dialog" aria-modal="true" aria-labelledby="mz-sync-title">
      <div class="mz-sheet">
        <div class="mz-sheet-head">
          <h2 id="mz-sync-title">Sync check</h2>
          <button type="button" id="mz-sync-close" class="mz-link" aria-label="Close Sync check">Close</button>
        </div>
        <p class="mz-sheet-lead" id="mz-sync-lead">Takes can land late when your headphones (especially Bluetooth or AirPods) delay the sound. This short test (a 4-3-2-1 count-in, then the clicks) measures that delay so your takes line up with what you hear.</p>
        <div id="mz-sync-pick">
          <div class="mz-sync-picker" role="radiogroup" aria-label="How to check">
            <button type="button" class="mz-preset active" role="radio" aria-checked="true" data-mz-syncmode="sing"><strong>Sing “ta”</strong><span>Best. Also measures your mic’s delay.</span></button>
            <button type="button" class="mz-preset" role="radio" aria-checked="false" data-mz-syncmode="tap"><strong>Tap the screen</strong><span>No mic needed.</span></button>
            <button type="button" class="mz-preset" role="radio" aria-checked="false" data-mz-syncmode="listen"><strong>Speakers: listen</strong><span>Stay quiet. The mic hears the clicks.</span></button>
          </div>
          <p class="mz-sync-route" id="mz-sync-route"></p>
        </div>
        <div class="mz-sync-live hidden" id="mz-sync-live" aria-live="polite">
          <div class="mz-sync-stage" id="mz-sync-stage">
            <div class="mz-sync-bignum" id="mz-sync-bignum" aria-hidden="true">4</div>
          </div>
          <div class="mz-sync-dots" id="mz-sync-dots" role="img" aria-label="Measured clicks"></div>
          <p class="mz-sync-count" id="mz-sync-count">Get ready…</p>
          <button type="button" id="mz-sync-tap" class="mz-sync-tap hidden">Tap on each click</button>
        </div>
        <div class="mz-sync-result hidden" id="mz-sync-result" role="status" aria-live="polite"></div>
        <div class="mz-sheet-actions" id="mz-sync-actions">
          <button type="button" id="mz-sync-start" class="mz-primary">Start Sync check</button>
          <button type="button" id="mz-sync-apply" class="mz-secondary hidden">Move my current take to match</button>
          <button type="button" id="mz-sync-skip" class="mz-secondary hidden">Skip for now</button>
          <button type="button" id="mz-sync-clear" class="mz-link hidden">Use my browser’s value instead</button>
        </div>
        <p class="mz-sheet-status" id="mz-sync-status" role="status" aria-live="polite"></p>
      </div>
    </div>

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
          <button type="button" id="mz-dl" class="mz-primary mz-iconbtn">
            <svg class="mz-ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v12m0 0l-4.5-4.5M12 15l4.5-4.5"/><path d="M4 17v2.5A1.5 1.5 0 0 0 5.5 21h13a1.5 1.5 0 0 0 1.5-1.5V17"/></svg>
            <span>Download WAV</span>
          </button>
          <button type="button" id="mz-share" class="mz-secondary mz-iconbtn hidden">
            <svg class="mz-ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 15V3m0 0L7.5 7.5M12 3l4.5 4.5"/><path d="M4 13v6.5A1.5 1.5 0 0 0 5.5 21h13a1.5 1.5 0 0 0 1.5-1.5V13"/></svg>
            <span>Share</span>
          </button>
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

/** Sparse · Normal · Dense, synced with engine.variation and Studio #variation-pills. */
export function densitySegs() {
  return `<div class="mz-segs" role="radiogroup" aria-label="Density">${[
    { id: 'sparse', label: 'Sparse' },
    { id: 'core', label: 'Normal' },
    { id: 'busy', label: 'Dense' },
  ]
    .map(
      (d) =>
        `<button type="button" class="mz-seg" role="radio" aria-checked="${d.id === 'core' ? 'true' : 'false'}" data-mz-density="${d.id}">${d.label}</button>`
    )
    .join('')}</div>`;
}
