/**
 * Wires the v0.5 two-stage shell to the engine and to the existing Studio Console.
 * The console's own handlers stay authoritative; the simple controls here either call the
 * engine directly or "press" the matching console control.
 */

import { mountSyncCheck } from './syncCheckUi.js';
import { syncMeterChrome } from './meterChrome.js';
import { BASS_ROOTS, getStyleProfile } from '../audio/kits.js';
import {
  getExportPreset,
  backingFileName,
  buildBackingTrack,
  canShareFile,
  CREDIT_TEXT,
} from '../audio/backingTrack.js';
import {
  stageReducer,
  STUDIO_TABS,
  initialStageState,
  STAGE_CAPTURE,
  STAGE_EXPERIMENT,
  tapTempoBpm,
} from './stage.js';
import { SCALE_TYPES } from './consoleTemplate.js';
import { tip, mountTips } from './tips.js';
import { mountBeatPad } from './beatPadUi.js';
import { mountBeatGuide } from './beatGuide.js';
import { mountTheme } from './theme.js';
import {
  UX_SIMPLE,
  UX_MUSICIAN,
  resolveUxMode,
  readSavedUxMode,
  saveUxMode,
  currentStyleLabel,
  styleCycleTarget,
} from './uxMode.js';

/** v0.5.6: inline tip next to each Studio card title. */
export const STUDIO_CARD_TIPS = {
  'Tempo & swing': 'tempoSwing',
  Density: 'density',
  'Drum kit': 'drumKit',
  'Groove & lick': 'grooveLick',
  'Chops & keys': 'chopsKeys',
  Bass: 'bass',
  'Harmonizer & Effects': 'fx',
  'Record a take': 'recordTake',
  'Vox 1–3 & mic': 'vox',
  'Mix & session': 'mix',
};

/**
 * @param {object} o
 * @param {HTMLElement} o.root
 * @param {import('../audio/engine.js').SketchpadEngine} o.engine
 * @param {() => Promise<void>} o.powerUp      initialise audio (idempotent)
 * @param {() => Promise<void>} o.toggleRecord start / stop a take
 * @param {() => boolean} o.isReady
 * @param {(n: number) => number} o.meterPercent
 */
/**
 * Re-home the v0.4.4 console controls into the four Studio pages. Nodes are moved, never
 * cloned, so every id / data attribute / event handler keeps working.
 */
export function buildStudioPages(root) {
  const q = (s) => root.querySelector(s);
  const panel = (id) => q(`[data-mzs-panel="${id}"]`);
  const card = (title, sub, ...nodes) => {
    const c = document.createElement('section');
    c.className = 'mzs-card';
    const h = document.createElement('div');
    h.className = 'mzs-card-head';
    const t = STUDIO_CARD_TIPS[title];
    h.innerHTML = `<h3>${title.replace('&', '&amp;')}${t ? ' ' + tip(t) : ''}</h3>${sub ? `<span>${sub}</span>` : ''}`;
    c.appendChild(h);
    for (const n of nodes.flat()) if (n) c.appendChild(n);
    return c;
  };
  const cards = (nodes) => nodes.filter(Boolean);
  const htmlCard = (title, sub, html) => {
    const c = card(title, sub);
    c.insertAdjacentHTML('beforeend', html);
    return c;
  };
  const drumCards = q('.drawer-grid')?.querySelectorAll('.drawer-card') || [];
  // v0.5.4: the old text-prompt style interpreter is gone (style pads + drum / bass pickers cover it).
  const ideasCard = drumCards[0];
  ideasCard?.querySelector('.drawer-card-head')?.remove();

  q('#mzs-transport')?.append(...cards([q('#btn-play'), q('#btn-stop')]));
  q('#mzs-status')?.append(...cards([q('#status')]));

  panel('drums')?.append(
    card('Tempo & swing', 'Speed, loop length and swing', q('.lcd-master')),
    card('Density', 'Sparse, Normal or Dense: how much the band plays', q('#variation-pills')),
    card('Drum kit', 'Pick a beat, set the level', q('.drum-module'), q('.step-chaser-strip')),
  );
  panel('bass')?.append(
    htmlCard(
      'Groove & lick',
      'A new bassline and chops on every take',
      `<div class="mzs-groove">
        <div class="mzs-line"><span class="mz-groove-label">Groove #1</span>
          <button type="button" id="mzs-newgroove" class="mz-pillbtn" data-mz-action="newgroove">New Groove</button></div>
        <div class="mzs-line"><span>Auto Lick <small>answers your voice in the gaps</small></span>
          <button type="button" id="mzs-autolick" class="mz-switch" role="switch" aria-checked="false" aria-label="Auto Lick" data-mz-action="autolick"><span></span></button></div>
        <div class="mzs-line"><span>Voice Key Sync <small id="mzs-keysync-readout">band follows the key you sing in</small></span>
          <button type="button" id="mzs-keysync" class="mz-switch" role="switch" aria-checked="true" aria-label="Voice Key Sync" data-mz-action="keysync"><span></span></button></div>
      </div>`,
    ),
    card('Chops & keys', 'Pick a voice: Rhodes, piano, funk guitar, organ, synth or vibes', q('.chop-module')),
    card('Bass', 'Pattern, key, octave and voice', q('.bass-module')),
  );
  panel('fx')?.append(
    card('Harmonizer & Effects', 'Added after you record. Your original take stays untouched.', q('.harmonizer-rack')),
  );
  panel('vocals')?.append(
    card('Record a take', 'Into the armed Vox lane', q('#btn-rec'), q('#auto-loop')?.closest('label'), q('#metro')?.closest('label'), q('#count-in-toggle')),
    syncCard(),
    card('Vox 1–3 & mic', 'Arm a lane, set the mic, watch the pitch', q('.tape-console')),
    card('Mix & session', 'Master level, saved ideas, export', q('.master-fader-mini'), q('#btn-save-top'), q('#btn-export-top'), q('#dl-link'), q('#btn-reset'), q('#lite-toggle'), ideasCard, q('#save-status')),
  );
}

/** Vocal Timing & Sync card (v0.5.2) for the Vocals & Mix page. */
function syncCard() {
  const c = document.createElement('section');
  c.className = 'mzs-card mzs-sync';
  c.innerHTML = `
    <div class="mzs-card-head"><h3>Vocal timing &amp; sync ${tip('vocalSync')}</h3><span>Lines your take up with beat 1 and the groove tempo</span></div>
    <div class="mzs-sync-modes" role="radiogroup" aria-label="Sync mode">
      <button type="button" class="mz-seg" role="radio" aria-checked="false" data-mzs-sync="off">Off</button>
      <button type="button" class="mz-seg active" role="radio" aria-checked="true" data-mzs-sync="voice">Match Voice</button>
      <button type="button" class="mz-seg" role="radio" aria-checked="false" data-mzs-sync="lock">Lock to Beat</button>
    </div>
    <p class="mzs-sync-readout" id="mzs-sync-readout" aria-live="polite">Record a take to sync it</p>
    <label class="mzs-nudge">
      <span>Timing nudge</span>
      <input type="range" id="mzs-nudge" min="-100" max="100" step="5" value="0" aria-label="Timing nudge in milliseconds" />
      <output id="mzs-nudge-val">0 ms</output>
    </label>
    <button type="button" class="mzs-btn" id="mzs-realign">Re-align</button>`;
  return c;
}

export function mountShell({ root, engine, powerUp, toggleRecord, isReady, meterPercent }) {
  const $ = (s) => root.querySelector(s);
  const mz = $('#mz');
  buildStudioPages(root);
  const tips = mountTips(root);
  let padUi = null;
  mountTheme({ button: root.querySelector('#mz-theme') });
  const guide = mountBeatGuide({ root, engine });
  // Fixed-position overlays from the console must not live inside the (collapsed) Studio drawer.
  for (const id of ['#count-in-overlay', '#help-overlay']) {
    const el = $(id);
    if (el && mz) mz.appendChild(el);
  }
  const els = {
    rec: $('#mz-rec'),
    ring: $('#mz-ring'),
    prompt: $('#mz-prompt'),
    sub: $('#mz-sub'),
    status: $('#mz-status'),
    countIn: $('#mz-countin'),
    bpm: $('#mz-bpm'),
    tap: $('#mz-tap'),
    demo: $('#mz-demo'),
    openStudio: $('#mz-open-studio'),
    backTake: $('#mz-back-take'),
    backSep: $('#mz-back-sep'),
    play: $('#mz-play'),
    playLabel: $('#mz-play-label'),
    loopText: $('#mz-loop-text'),
    newTake: $('#mz-newtake'),
    harm: $('#mz-harm'),
    voicing: $('#mz-voicing'),
    dbl: $('#mz-dbl'),
    sync: $('#mz-sync'),
    syncModes: $('#mz-sync-modes'),
    syncReadout: $('#mz-sync-readout'),
    timing: $('#mz-timing'),
    timingReadout: $('#mz-timing-readout'),
    timingReset: $('#mz-timing-reset'),
    timingLane: $('#mz-timing-lane'),
    align: $('#mz-align'),
    alignReadout: $('#mz-align-readout'),
    alignUndo: $('#mz-align-undo'),
    key: $('#mz-key'),
    keySync: $('#mz-keysync'),
    keySyncReadout: $('#mz-keysync-readout'),
    exportOpen: $('#mz-export-open'),
    studioToggle: $('#mz-studio-toggle'),
    studio: $('#mz-studio'),
    sheet: $('#mz-sheet'),
    sheetClose: $('#mz-sheet-close'),
    sheetStatus: $('#mz-sheet-status'),
    sheetLead: $('#mz-sheet-lead'),
    dl: $('#mz-dl'),
    share: $('#mz-share'),
    copyCredit: $('#mz-copy-credit'),
    help: $('#mz-help'),
  };

  let state = initialStageState();
  let wasBusy = false;
  let pending = false;
  let revAtStart = 0;
  let voicingId = 'major';
  let ringRaf = 0;
  let taps = [];
  let selectedPreset = '30s';
  let cached = null; // { presetId, result }

  const armedTrack = () => engine.tracks[engine.armedIndex] || engine.tracks[0];
  const busy = () => !!(engine.recording || engine.countingIn);

  function dispatch(action) {
    const prev = state;
    state = stageReducer(state, action);
    if (state.stage !== prev.stage || state.studioTab !== prev.studioTab || state.exportOpen !== prev.exportOpen || state.studioOpen !== prev.studioOpen) {
      renderStage();
    }
    return prev;
  }

  function renderStage() {
    mz.dataset.stage = state.stage;
    els.sheet.classList.toggle('hidden', !state.exportOpen);
    document.body.classList.toggle('mz-sheet-open', state.exportOpen);
    els.studio.classList.toggle('hidden', !state.studioOpen);
    els.studioToggle.setAttribute('aria-expanded', state.studioOpen ? 'true' : 'false');
    els.studioToggle.classList.toggle('open', state.studioOpen);
    root.querySelectorAll('[data-mzs-tab]').forEach((b) => {
      const on = b.dataset.mzsTab === state.studioTab;
      b.classList.toggle('active', on);
      b.setAttribute('aria-selected', on ? 'true' : 'false');
      b.tabIndex = on ? 0 : -1;
    });
    root.querySelectorAll('[data-mzs-panel]').forEach((p) => {
      p.classList.toggle('hidden', p.dataset.mzsPanel !== state.studioTab);
    });
    syncAll();
    if (state.exportOpen) els.dl.focus();
  }

  function laneNote() {
    if (!engine.hasRecordedVocals()) return '';
    const i = engine.armedIndex;
    const t = engine.tracks[i];
    const n = engine.recordedLanes().length;
    if (t?.hasAudio) {
      return `Recording again replaces ${t.name}, the lane you last recorded. The band and your other recordings keep playing.` +
        (engine.allLanesFull() ? ' All 3 vocal lanes are full.' : ' To add a new layer instead, arm an empty lane in Studio Controls → Vocals & Mix.');
    }
    return `Recording now adds a new layer on ${t?.name || 'the next lane'}. Your ${n === 1 ? 'earlier recording plays' : n + ' earlier recordings play'} along.`;
  }

  function recMessage() {
    if (engine.countingIn) return ['Get ready…', 'Start singing on the downbeat. Tap again to cancel.'];
    if (engine.recording) return ['Recording… tap to stop', 'Sing or hum. It stops by itself when the loop is full.'];
    return [
      'Tap to record your voice',
      `Records one ${engine.bars}-bar loop (about ${Math.round(engine.loopSeconds())} seconds), then you pick a style.`,
    ];
  }

  // ---- v0.5.9 Vocal timing (per lane, lossless, heard right away) ----
  let syncUi = null;
  let timingPick = -1;
  function timingTarget() {
    if (timingPick >= 0 && engine.tracks[timingPick]?.hasAudio) return timingPick;
    return engine.timingLane();
  }
  function syncTiming() {
    if (!els.timing) return;
    const lanes = engine.tracks.map((t, i) => (t.hasAudio ? i : -1)).filter((i) => i >= 0);
    const lane = timingTarget();
    const t = lane >= 0 ? engine.tracks[lane] : null;
    els.timing.disabled = !t;
    els.timingLane.classList.toggle('hidden', lanes.length < 2);
    if (lanes.length >= 2) {
      els.timingLane.innerHTML = lanes.map((i) => `<option value="${i}"${i === lane ? ' selected' : ''}>${engine.tracks[i].name}</option>`).join('');
    }
    const ms = t ? t.timingMs || 0 : 0;
    if (document.activeElement !== els.timing) els.timing.value = String(ms);
    els.timingReset.classList.toggle('hidden', !ms);
    els.timingReadout.textContent = !t
      ? 'Record a take to nudge it earlier or later'
      : ms === 0
        ? 'As recorded' + (Number.isFinite(t.compMs) ? ' · placed with ' + t.compMs + ' ms delay compensation' : '')
        : (ms < 0 ? 'Earlier by ' : 'Later by ') + Math.abs(ms) + ' ms';
  }
  let timingRaf = 0;
  let timingLast = 0;
  function applyTimingNow() {
    timingRaf = 0;
    const lane = timingTarget();
    if (lane < 0) return;
    timingLast = performance.now();
    engine.setLaneTiming(lane, Number(els.timing.value));
    syncTiming();
  }
  els.timing?.addEventListener('input', () => {
    const ms = Number(els.timing.value);
    els.timingReadout.textContent = ms === 0 ? 'As recorded' : (ms < 0 ? 'Earlier by ' : 'Later by ') + Math.abs(ms) + ' ms';
    // throttle: rebuilding + restarting the loop every pixel of drag is wasteful (~12 per second is plenty)
    if (timingRaf) return;
    const wait = Math.max(0, 80 - (performance.now() - timingLast));
    timingRaf = setTimeout(applyTimingNow, wait);
  });
  els.timing?.addEventListener('change', () => {
    clearTimeout(timingRaf);
    applyTimingNow();
  });
  els.timingReset?.addEventListener('click', () => {
    const lane = timingTarget();
    if (lane >= 0) engine.resetLaneTiming(lane);
    syncAll();
  });
  els.timingLane?.addEventListener('change', () => {
    timingPick = Number(els.timingLane.value);
    syncTiming();
  });

  function syncCapture() {
    const b = busy();
    els.rec.classList.toggle('is-rec', b);
    els.rec.setAttribute('aria-label', b ? 'Stop recording' : 'Record your voice');
    els.rec.setAttribute('aria-pressed', b ? 'true' : 'false');
    const [p, s] = recMessage();
    els.prompt.textContent = p;
    els.sub.textContent = s;
    els.countIn.setAttribute('aria-pressed', engine.countInBars > 0 ? 'true' : 'false');
    els.bpm.textContent = String(engine.bpm);
    root.querySelectorAll('[data-mz-bars]').forEach((b) => setRadio(b, Number(b.dataset.mzBars) === engine.bars));
    root.querySelectorAll('[data-mz-click]').forEach((b) => setRadio(b, b.dataset.mzClick === engine.clickLevel));
    const hasTake = engine.hasRecordedVocals();
    els.backTake.classList.toggle('hidden', !hasTake);
    els.backSep.classList.toggle('hidden', !hasTake);
    // v0.5.7: say exactly where the next recording goes (replace this lane, or a new lane).
    const note = $('#mz-lane-note');
    if (note) note.textContent = b ? '' : laneNote();
    $('#mz-capture-session')?.classList.toggle('hidden', !hasTake);
    if (b) startRing();
  }

  function startRing() {
    if (ringRaf) return;
    const tick = () => {
      ringRaf = 0;
      if (!engine.recording) {
        els.ring.style.setProperty('--lvl', '0');
        return;
      }
      const lvl = engine.getMicMeter ? engine.getMicMeter() : { peak: 0 };
      els.ring.style.setProperty('--lvl', (meterPercent(lvl.peak || 0) / 100).toFixed(3));
      ringRaf = requestAnimationFrame(tick);
    };
    ringRaf = requestAnimationFrame(tick);
  }

  function voicesState() {
    const h = engine.harmonizer;
    if (!h) return { harmOn: false, dblOn: false };
    const voices = h.getVoiceConfigs();
    const dbl = h.getDoublerConfig();
    return {
      harmOn: !!h.enabled && voices.some((v) => v.enabled),
      dblOn: !!h.enabled && !!dbl?.enabled,
    };
  }

  function setSwitch(el, on) {
    el.setAttribute('aria-checked', on ? 'true' : 'false');
    el.classList.toggle('on', on);
  }

  function setRadio(btn, on) {
    btn.classList.toggle('active', on);
    btn.setAttribute('aria-checked', on ? 'true' : 'false');
  }

  function syncMixStrip() {
    const setSlider = (sel, value) => {
      const el = $(sel);
      if (el && document.activeElement !== el) el.value = String(value);
    };
    setSlider('#mz-mix-vox', engine.vocalMixLevel());
    setSlider('#mz-mix-drums', engine.drumVolume);
    setSlider('#mz-mix-bass', engine.bassVolume);
    setSlider('#mz-mix-chops', engine.chopVolume);
    const drumVol = $('#drum-vol');
    const bassVol = $('#bass-vol');
    const chopVol = $('#chop-vol');
    if (drumVol && document.activeElement !== drumVol) drumVol.value = String(engine.drumVolume);
    if (bassVol && document.activeElement !== bassVol) bassVol.value = String(engine.bassVolume);
    if (chopVol && document.activeElement !== chopVol) chopVol.value = String(engine.chopVolume);
  }

  function syncStyleCycle() {
    const name = currentStyleLabel(engine);
    const label = $('#mz-style-cycle-name');
    const btn = $('#mz-style-cycle');
    if (label) label.textContent = name;
    if (btn) btn.setAttribute('aria-label', `Style: ${name}. Tap for the next style.`);
  }

  function syncExperiment() {
    const playing = engine.playing && !engine.recording;
    els.playLabel.textContent = playing ? 'Pause' : 'Play';
    els.play.classList.toggle('playing', playing);
    els.play.setAttribute('aria-label', playing ? 'Pause' : 'Play');
    els.loopText.textContent = engine.autoLoop
      ? `Looping · ${engine.timeSignature || '4/4'} · ${engine.bars} bars · ${engine.loopSeconds().toFixed(1)}s`
      : 'Single pass';
    syncMeterChrome(root, engine.timeSignature, engine.hasRecordedVocals());
    const unified = engine.drumPatternId === engine.bassPatternId;
    root.querySelectorAll('[data-mz-style]').forEach((b) => setRadio(b, unified && b.dataset.mzStyle === engine.drumPatternId));
    const myBeat = $('#mz-mybeat');
    if (myBeat) setRadio(myBeat, engine.usingBeatPad());
    syncStyleCycle();
    syncMixStrip();
    padUi?.sync();
    const { harmOn, dblOn } = voicesState();
    setSwitch(els.harm, harmOn);
    setSwitch(els.dbl, dblOn);
    els.voicing.classList.toggle('hidden', !harmOn);
    root.querySelectorAll('[data-mz-voicing]').forEach((b) => setRadio(b, b.dataset.mzVoicing === voicingId));
    syncBeatSync();
    els.key.value = String(engine.bassRootSemis);
    syncKeySync();
    root.querySelectorAll('[data-mz-oct]').forEach((b) => setRadio(b, Number(b.dataset.mzOct) === (engine.bassOctave || 0)));
    root.querySelectorAll('[data-mz-feel]').forEach((b) => setRadio(b, b.dataset.mzFeel === engine.bandFeel));
    root.querySelectorAll('[data-mz-density]').forEach((b) => setRadio(b, b.dataset.mzDensity === (engine.variation || 'core')));
    root.querySelectorAll('.mz-groove-label').forEach((el) => {
      el.textContent = engine.grooveLabel();
    });
    root.querySelectorAll('[data-mz-action="autolick"]').forEach((el) => setSwitch(el, !!engine.autoLick));
  }

  function syncKeySync() {
    const txt = engine.keySyncReadout();
    root.querySelectorAll('#mz-keysync, #mzs-keysync').forEach((el) => setSwitch(el, !!engine.keySync));
    if (els.keySyncReadout) els.keySyncReadout.textContent = txt;
    const small = $('#mzs-keysync-readout');
    if (small) small.textContent = txt;
    const keySub = $('#mz-key-sub');
    if (keySub) {
      const beside = engine.keySync ? engine.keySyncShortLabel() : '';
      keySub.textContent = beside || 'Pick one by hand (turns Voice Key Sync off)';
    }
  }

  function syncAutoAlign() {
    if (!els.align) return;
    const a = engine.alignState();
    setSwitch(els.align, a.on);
    els.alignReadout.textContent = engine.alignReadout();
    els.alignUndo.classList.toggle('hidden', !(a.on && a.applied));
  }

  function syncBeatSync() {
    syncAutoAlign();
    syncTiming();
    syncUi?.refresh();
    const sum = engine.syncSummary();
    const has = engine.syncTrackIndex >= 0 && !!engine.tracks[engine.syncTrackIndex]?.hasRaw;
    const on = has && engine.beatSync;
    setSwitch(els.sync, on);
    els.sync.disabled = !has;
    els.syncReadout.textContent = has ? (on ? sum.label : 'Off · raw take') : 'Lines your take up with the beat';
    els.syncModes.classList.toggle('hidden', !on);
    const voiceDefault = engine.beatSync && engine.syncMode === 'voice';
    root.querySelectorAll('[data-mz-sync]').forEach((b) => {
      const checked = engine.beatSync && b.dataset.mzSync === engine.syncMode;
      setRadio(b, checked || (voiceDefault && b.dataset.mzSync === 'voice' && !has));
    });
    const mode = !engine.beatSync ? 'off' : engine.syncMode || 'voice';
    root.querySelectorAll('[data-mzs-sync]').forEach((b) => setRadio(b, b.dataset.mzsSync === mode));
    const ro = $('#mzs-sync-readout');
    if (ro) ro.textContent = has ? (on ? sum.label + ' · ' + sum.detail : sum.detail) : 'Record a take to sync it';
    const nudge = $('#mzs-nudge');
    if (nudge && document.activeElement !== nudge) nudge.value = String(engine.syncNudgeMs);
    const nv = $('#mzs-nudge-val');
    if (nv) nv.textContent = (engine.syncNudgeMs > 0 ? '+' : '') + engine.syncNudgeMs + ' ms';
    if (nudge) nudge.disabled = !on;
    const ra = $('#mzs-realign');
    if (ra) ra.disabled = !has;
  }

  function syncAll() {
    syncCapture();
    syncExperiment();
    guide?.kick();
  }

  /** Called from the app's engine.onState / onCountIn hooks. */
  function sync() {
    const b = busy();
    if (b && !wasBusy) {
      wasBusy = true;
      revAtStart = armedTrack().revision;
    } else if (!b && wasBusy && !pending) {
      wasBusy = false;
      const newTake = armedTrack().revision !== revAtStart && armedTrack().hasAudio;
      const prev = dispatch({ type: 'RECORD_END', newTake });
      if (newTake && prev.capturing) afterTake();
    }
    syncAll();
  }

  async function afterTake() {
    try {
      if (!engine.playing) await engine.play();
    } catch {
      /* status line already shows the reason */
    }
    syncAll();
  }

  function setMzStatus(msg) {
    els.status.textContent = msg || '';
  }

  // ---- Stage 1 ----
  els.rec.addEventListener('click', async () => {
    try {
      pending = true;
      if (!isReady()) await powerUp();
      // v0.5.9: offer the Sync check the first time someone records (once; Skip carries on).
      if (!busy() && syncUi && engine.shouldOfferSyncCheck()) {
        const choice = await syncUi.offer();
        if (choice !== 'skip') return;
      }
      if (!busy()) dispatch({ type: 'RECORD_START' });
      await toggleRecord();
    } catch (err) {
      setMzStatus(err?.message || String(err));
    } finally {
      pending = false;
      sync();
    }
  });

  els.countIn.addEventListener('click', () => {
    const on = !(engine.countInBars > 0);
    const box = $('#count-in');
    if (box) {
      box.checked = on;
      box.dispatchEvent(new Event('change', { bubbles: true }));
    }
    syncCapture();
  });

  els.tap.addEventListener('click', () => {
    taps.push(performance.now());
    taps = taps.slice(-8);
    const bpm = tapTempoBpm(taps);
    if (bpm && !engine.hasRecordedVocals()) {
      engine.setBpm(bpm);
      els.bpm.textContent = String(bpm);
    }
  });

  async function openStudioDirect(tryStyle) {
    try {
      if (!isReady()) await powerUp();
      dispatch({ type: 'OPEN_STUDIO' });
      if (tryStyle) {
        await engine.switchStyle(engine.styleId || 'triphop');
        if (!engine.playing) await engine.play();
      }
    } catch (err) {
      setMzStatus(err?.message || String(err));
    }
    syncAll();
  }
  els.demo.addEventListener('click', () => openStudioDirect(true));
  els.openStudio.addEventListener('click', () => openStudioDirect(false));
  els.backTake.addEventListener('click', () => dispatch({ type: 'BACK_TO_TAKE' }));
  els.help.addEventListener('click', () => $('#btn-help')?.click());

  // ---- Stage 2 ----
  els.play.addEventListener('click', () => $('#btn-play')?.click());
  els.newTake.addEventListener('click', () => {
    engine.stop();
    dispatch({ type: 'NEW_TAKE' });
    syncAll();
  });

  // v0.5.7: Redo last take / Start from Scratch.
  function redoLastTake() {
    engine.redoLastTake();
    dispatch({ type: 'NEW_TAKE' });
    syncAll();
  }
  function startFromScratch() {
    if (!confirm('Start from scratch? This throws away all your recordings and resets every setting. Saved Beat Pad beats are kept.')) return;
    engine.startFresh();
    dispatch({ type: 'START_FRESH' });
    syncAll();
  }
  $('#mz-redo')?.addEventListener('click', redoLastTake);
  root.querySelectorAll('[data-mz-redo]').forEach((b) => b.addEventListener('click', redoLastTake));
  $('#mz-scratch')?.addEventListener('click', startFromScratch);
  root.querySelectorAll('[data-mz-scratch]').forEach((b) => b.addEventListener('click', startFromScratch));

  syncUi = mountSyncCheck({ root, engine, onChange: () => syncAll() });

  // v0.5.6 Beat Pad card + "My Beat" chip.
  padUi = mountBeatPad({ root, engine, powerUp, onChange: () => syncExperiment() });
  $('#mz-mybeat')?.addEventListener('click', async () => {
    padUi?.open();
    await padUi?.useIt(true);
    syncExperiment();
  });

  async function applyUserStyle(styleId) {
    try {
      if (!isReady()) await powerUp();
      await engine.switchStyle(styleId);
      const drumPat = $('#drum-pat');
      const bassPat = $('#bass-pat');
      if (drumPat) drumPat.value = engine.drumPatternId;
      if (bassPat) bassPat.value = engine.bassPatternId;
    } catch (err) {
      setMzStatus(err?.message || String(err));
    }
    syncExperiment();
  }

  $('#mz-styles').addEventListener('click', (e) => {
    const b = e.target.closest('[data-mz-style]');
    if (!b) return;
    applyUserStyle(b.dataset.mzStyle);
  });

  $('#mz-style-cycle')?.addEventListener('click', () => {
    applyUserStyle(styleCycleTarget(engine));
  });

  const mixMap = {
    'mz-mix-vox': (v) => engine.setVocalMix(v),
    'mz-mix-drums': (v) => engine.setDrumVolume(v),
    'mz-mix-bass': (v) => engine.setBassVolume(v),
    'mz-mix-chops': (v) => engine.setChopVolume(v),
  };
  $('#mz-mix')?.addEventListener('input', (e) => {
    const t = e.target;
    const apply = mixMap[t.id];
    if (!apply) return;
    apply(Number(t.value));
    syncMixStrip();
  });

  async function applyVoices(wantHarm, wantDbl) {
    if (!engine.harmonizer) return;
    if (wantHarm && wantDbl) await engine.applyHarmonyPreset('double-triad');
    else if (wantHarm) await engine.applyHarmonyPreset('harmony-only');
    else if (wantDbl) await engine.applyHarmonyPreset('double-only');
    else await engine.setHarmonyEnabled(false);
    if (wantHarm) setVoicing(voicingId);
    syncExperiment();
  }
  els.harm.addEventListener('click', () => {
    const { harmOn, dblOn } = voicesState();
    return applyVoices(!harmOn, dblOn);
  });
  els.dbl.addEventListener('click', () => {
    const { harmOn, dblOn } = voicesState();
    return applyVoices(harmOn, !dblOn);
  });

  function setVoicing(id) {
    voicingId = id;
    const sel = $('#harm-scale-type');
    if (sel && SCALE_TYPES.some((s) => s.id === id)) {
      sel.value = id;
      sel.dispatchEvent(new Event('change', { bubbles: true }));
    }
  }
  els.voicing.addEventListener('click', (e) => {
    const b = e.target.closest('[data-mz-voicing]');
    if (!b) return;
    setVoicing(b.dataset.mzVoicing);
    syncExperiment();
  });

  els.align?.addEventListener('click', () => {
    engine.setAutoAlign(!engine.autoAlign);
    syncExperiment();
  });
  els.alignUndo?.addEventListener('click', () => {
    engine.undoAutoAlign();
    syncExperiment();
  });
  els.sync.addEventListener('click', () => {
    engine.setBeatSync(!engine.beatSync);
    syncExperiment();
  });
  els.syncModes.addEventListener('click', (e) => {
    const b = e.target.closest('[data-mz-sync]');
    if (!b) return;
    engine.setSyncMode(b.dataset.mzSync);
    syncExperiment();
  });
  root.querySelector('.mzs-sync-modes')?.addEventListener('click', (e) => {
    const b = e.target.closest('[data-mzs-sync]');
    if (!b) return;
    engine.setSyncMode(b.dataset.mzsSync);
    syncExperiment();
  });
  const nudgeEl = $('#mzs-nudge');
  nudgeEl?.addEventListener('input', () => {
    const v = Number(nudgeEl.value);
    $('#mzs-nudge-val').textContent = (v > 0 ? '+' : '') + v + ' ms';
  });
  nudgeEl?.addEventListener('change', () => {
    engine.setSyncNudge(Number(nudgeEl.value));
    syncExperiment();
  });
  $('#mzs-realign')?.addEventListener('click', () => {
    engine.realignSync();
    syncExperiment();
  });

  els.keySync?.addEventListener('click', () => {
    engine.setKeySync(!engine.keySync);
    const sel = $('#bass-root');
    if (sel) sel.value = String(engine.bassRootSemis);
    syncExperiment();
  });
  els.key.addEventListener('change', () => {
    const semi = Number(els.key.value);
    const sel = $('#bass-root');
    if (sel) sel.value = String(semi);
    engine.setBassRoot(semi); // manual key → Voice Key Sync off
    syncExperiment();
  });
  root.addEventListener('click', (e) => {
    const meterBtn = e.target.closest('[data-mz-meter]');
    if (meterBtn) {
      const result = engine.setTimeSignature(meterBtn.dataset.mzMeter);
      if (result === 'locked') {
        setMzStatus(`Time signature stays at ${engine.timeSignature} because you already recorded. Use Start from Scratch to change it.`);
      } else if (result === 'busy') {
        setMzStatus('Finish this take before changing the time signature.');
      }
      syncAll();
      return;
    }
    const barsBtn = e.target.closest('[data-mz-bars]');
    if (barsBtn) {
      const b = Number(barsBtn.dataset.mzBars);
      if (engine.hasRecordedVocals() && b !== engine.bars) {
        setMzStatus(`Loop length stays at ${engine.bars} bars because you already recorded. Use Start from Scratch to change it.`);
      } else {
        engine.setBars(b);
        const sel = $('#bars');
        if (sel) sel.value = String(b);
      }
      syncAll();
      return;
    }
    const clickBtn = e.target.closest('[data-mz-click]');
    if (clickBtn) {
      engine.setClickLevel(clickBtn.dataset.mzClick);
      syncAll();
      return;
    }
    const feel = e.target.closest('[data-mz-feel]');
    if (feel) {
      engine.setBandFeel(feel.dataset.mzFeel);
      syncExperiment();
      return;
    }
    const density = e.target.closest('[data-mz-density]');
    if (density) {
      engine.setVariation(density.dataset.mzDensity);
      syncExperiment();
      return;
    }
    const act = e.target.closest('[data-mz-action]');
    if (!act) return;
    if (act.dataset.mzAction === 'newgroove') engine.newGroove();
    else if (act.dataset.mzAction === 'keysync') engine.setKeySync(!engine.keySync);
    else if (act.dataset.mzAction === 'autolick') engine.setAutoLick(!engine.autoLick);
    syncExperiment();
  });
  root.querySelectorAll('[data-mz-oct]').forEach((b) =>
    b.addEventListener('click', () => {
      engine.setBassOctave(Number(b.dataset.mzOct));
      syncExperiment();
    })
  );

  els.studioToggle.addEventListener('click', () => dispatch({ type: 'TOGGLE_STUDIO' }));
  $('#mzs-tabs').addEventListener('click', (e) => {
    const b = e.target.closest('[data-mzs-tab]');
    if (b) dispatch({ type: 'STUDIO_TAB', tab: b.dataset.mzsTab });
  });
  $('#mzs-tabs').addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    const i = STUDIO_TABS.findIndex((t) => t.id === state.studioTab);
    const n = (i + (e.key === 'ArrowRight' ? 1 : STUDIO_TABS.length - 1)) % STUDIO_TABS.length;
    dispatch({ type: 'STUDIO_TAB', tab: STUDIO_TABS[n].id });
    $('#mzs-tab-' + STUDIO_TABS[n].id)?.focus();
    e.preventDefault();
  });

  // ---- Export sheet ----
  function closeSheet() {
    dispatch({ type: 'CLOSE_EXPORT' });
    els.exportOpen.focus();
  }
  function describeMix() {
    const { harmOn, dblOn } = voicesState();
    const parts = [];
    parts.push(engine.hasRecordedVocals() ? 'your voice' : 'no vocal yet');
    if (harmOn) parts.push('harmonies');
    if (dblOn) parts.push('doubler');
    if (engine.drumsOn || engine.bassOn || engine.chopsOn) {
      parts.push(getStyleProfile(engine.drumPatternId).shortName + ' band');
    }
    return parts.join(' + ');
  }
  function mixIsEmpty() {
    return !engine.hasRecordedVocals() && !(engine.drumsOn || engine.bassOn || engine.chopsOn);
  }
  els.exportOpen.addEventListener('click', () => {
    cached = null;
    els.sheetStatus.textContent = '';
    els.sheetLead.textContent = 'Audio only · ' + describeMix();
    const probe = typeof File === 'function' ? new File([new Uint8Array(1)], 'a.wav', { type: 'audio/wav' }) : null;
    els.share.classList.toggle('hidden', !(probe && canShareFile(navigator, probe)));
    dispatch({ type: 'OPEN_EXPORT' });
  });
  // v0.5.7: icon-first Share next to Export (only where the browser can share files). Opens the
  // export sheet so you pick a length; the sheet's Share button sends it.
  const shareMain = root.querySelector('#mz-share-main');
  if (shareMain) {
    const probe = typeof File === 'function' ? new File([new Uint8Array(1)], 'a.wav', { type: 'audio/wav' }) : null;
    shareMain.classList.toggle('hidden', !(probe && canShareFile(navigator, probe)));
    shareMain.addEventListener('click', () => {
      els.exportOpen.click();
    });
  }
  els.sheetClose.addEventListener('click', closeSheet);
  els.sheet.addEventListener('click', (e) => {
    if (e.target === els.sheet) closeSheet();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && state.exportOpen) closeSheet();
  });
  $('#mz-presets').addEventListener('click', (e) => {
    const b = e.target.closest('[data-mz-preset]');
    if (!b) return;
    selectedPreset = b.dataset.mzPreset;
    cached = null;
    root.querySelectorAll('[data-mz-preset]').forEach((x) => {
      const on = x === b;
      x.classList.toggle('active', on);
      x.setAttribute('aria-checked', on ? 'true' : 'false');
    });
  });

  async function renderBacking() {
    if (cached && cached.presetId === selectedPreset) return cached;
    if (mixIsEmpty()) throw new Error('Nothing to export yet. Record a take or pick a style first.');
    els.sheetStatus.textContent = 'Rendering mix…';
    const result = await engine.exportBackingTrack(selectedPreset);
    const style = getStyleProfile(engine.drumPatternId).shortName;
    cached = {
      presetId: selectedPreset,
      result,
      file: typeof File === 'function'
        ? new File([result.blob], backingFileName(style, selectedPreset), { type: 'audio/wav' })
        : null,
      name: backingFileName(style, selectedPreset),
    };
    return cached;
  }

  els.dl.addEventListener('click', async () => {
    els.dl.disabled = true;
    try {
      const c = await renderBacking();
      const url = URL.createObjectURL(c.result.blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = c.name;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 30000);
      els.sheetStatus.textContent = `Saved ${c.name} · ${c.result.durationSec.toFixed(1)}s`;
    } catch (err) {
      els.sheetStatus.textContent = err?.message || String(err);
    } finally {
      els.dl.disabled = false;
    }
  });

  els.share.addEventListener('click', async () => {
    els.share.disabled = true;
    try {
      const c = await renderBacking();
      if (!c.file || !canShareFile(navigator, c.file)) throw new Error('Sharing files is not supported here. Use Download WAV.');
      await navigator.share({ files: [c.file], title: 'MrZesty backing track', text: CREDIT_TEXT });
      els.sheetStatus.textContent = 'Shared.';
    } catch (err) {
      els.sheetStatus.textContent =
        err?.name === 'AbortError' ? '' : err?.name === 'NotAllowedError' ? 'Rendered. Tap Share Audio once more.' : err?.message || String(err);
    } finally {
      els.share.disabled = false;
    }
  });

  els.copyCredit.addEventListener('click', async () => {
    let ok = false;
    try {
      await navigator.clipboard.writeText(CREDIT_TEXT);
      ok = true;
    } catch {
      const ta = document.createElement('textarea');
      ta.value = CREDIT_TEXT;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      try {
        ok = document.execCommand('copy');
      } catch {
        ok = false;
      }
      ta.remove();
    }
    els.copyCredit.textContent = ok ? 'Copied ✓' : 'Copy failed';
    setTimeout(() => (els.copyCredit.textContent = 'Copy credit'), 1800);
  });

  let uxSaved = readSavedUxMode(typeof localStorage !== 'undefined' ? localStorage : null);
  let uxMode = resolveUxMode({
    saved: uxSaved,
    width: typeof window !== 'undefined' ? window.innerWidth : 1024,
  });

  function applyUxMode(mode, persist) {
    uxMode = mode === UX_SIMPLE ? UX_SIMPLE : UX_MUSICIAN;
    if (mz) mz.dataset.uxMode = uxMode;
    if (typeof document !== 'undefined') document.documentElement.setAttribute('data-mz-ux', uxMode);
    root.querySelectorAll('[data-mz-ux]').forEach((b) => setRadio(b, b.dataset.mzUx === uxMode));
    if (persist) {
      saveUxMode(uxMode, typeof localStorage !== 'undefined' ? localStorage : null);
      uxSaved = uxMode;
    }
    if (uxMode === UX_SIMPLE && state.studioOpen) dispatch({ type: 'TOGGLE_STUDIO' });
  }

  root.querySelector('.mz-ux')?.addEventListener('click', (e) => {
    const b = e.target.closest('[data-mz-ux]');
    if (!b) return;
    applyUxMode(b.dataset.mzUx, true);
  });

  if (typeof window !== 'undefined') {
    window.addEventListener('resize', () => {
      if (uxSaved) return;
      applyUxMode(resolveUxMode({ saved: null, width: window.innerWidth }), false);
    });
  }

  applyUxMode(uxMode, false);
  syncAll();
  renderStage();

  return {
    sync,
    setStatus: setMzStatus,
    getState: () => state,
    dispatch,
    tips,
    padUi,
    getUxMode: () => uxMode,
  };
}

export { STAGE_CAPTURE, STAGE_EXPERIMENT };
