/**
 * v0.5.6 Beat Pad card (Stage 2): a 7 × 16 step grid, kit, tempo, swing, live pads with
 * optional tap recording, starter patterns, and save / load in this browser.
 * The pad drives drum pattern 'pad' in the engine, so "Use as my beat" puts it under the
 * vocal exactly like a built-in style (Beat Sync, Feel, Density, export all apply).
 */

import {
  PAD_ROWS,
  PAD_KITS,
  PAD_PRESETS,
  PAD_STEPS,
  emptyPad,
  normalizePad,
  togglePadStep,
  setPadStep,
  loadSavedPads,
  savePad,
  deleteSavedPad,
  padIsEmpty,
} from '../audio/beatPad.js';
import { tip } from './tips.js';

const CURRENT_KEY = 'mz-beatpad-current';

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');

export function beatPadHtml() {
  const cols = Array.from({ length: PAD_STEPS }, (_, s) => s);
  return `
      <section class="mz-card mz-pad" id="mz-pad" aria-labelledby="mz-h-pad">
        <div class="mz-pad-head">
          <h3 id="mz-h-pad" class="mz-h">Beat Pad ${tip('beatPad')}<span class="mz-h-sub">make your own beat</span></h3>
          <button type="button" id="mz-pad-toggle" class="mz-pillbtn" aria-expanded="false" aria-controls="mz-pad-body">Open Beat Pad</button>
        </div>
        <div id="mz-pad-body" class="mz-pad-body hidden">
          <div class="mz-pad-bar">
            <label class="mz-pad-field"><span>Start from ${tip('padPresets')}</span>
              <select id="mz-pad-preset" class="mz-select" aria-label="Starter beat">
                <option value="">Pick a starter…</option>
                ${PAD_PRESETS.map((p) => `<option value="${p.id}">${esc(p.name)}</option>`).join('')}
              </select>
            </label>
            <div class="mz-pad-field"><span>Kit ${tip('padKit')}</span>
              <div class="mz-segs" role="radiogroup" aria-label="Beat Pad kit">
                ${PAD_KITS.map((k) => `<button type="button" class="mz-seg" role="radio" aria-checked="false" data-pad-kit="${k.id}">${esc(k.label)}</button>`).join('')}
              </div>
            </div>
            <div class="mz-pad-field"><span>Tempo ${tip('padBpm')}</span>
              <div class="mz-pad-bpm" role="group" aria-label="Beat Pad tempo">
                <button type="button" class="mz-seg" id="mz-pad-slower" aria-label="Slower">&minus;</button>
                <strong id="mz-pad-bpm">100</strong><small>BPM</small>
                <button type="button" class="mz-seg" id="mz-pad-faster" aria-label="Faster">+</button>
              </div>
            </div>
            <div class="mz-pad-field"><span>Swing ${tip('padSwing')}</span>
              <button type="button" id="mz-pad-swing" class="mz-switch" role="switch" aria-checked="false" aria-label="Swing"><span></span></button>
            </div>
          </div>

          <p class="mz-pad-swipe">Swipe the grid sideways to see all 16 steps.</p>
          <div class="mz-pad-gridwrap">
            <div class="mz-pad-grid" id="mz-pad-grid" role="grid" aria-label="Beat Pad steps">
              <div class="mz-pad-row mz-pad-nums" role="row">
                <span class="mz-pad-label">${tip('padGrid')}</span>
                ${cols.map((s) => `<span class="mz-pad-num${s % 4 === 0 ? ' beat' : ''}" data-pad-col="${s}" aria-hidden="true">${s % 4 === 0 ? s / 4 + 1 : '·'}</span>`).join('')}
              </div>
              ${PAD_ROWS.map(
                (r) => `
              <div class="mz-pad-row" role="row" data-pad-row="${r.id}">
                <span class="mz-pad-label" role="rowheader">${esc(r.label)}</span>
                ${cols
                  .map(
                    (s) =>
                      `<button type="button" role="gridcell" class="mz-pad-cell${s % 4 === 0 ? ' beat' : ''}" data-pad-cell="${r.id}:${s}" data-pad-col="${s}" aria-pressed="false" aria-label="${esc(r.label)} step ${s + 1}"></button>`
                  )
                  .join('')}
              </div>`
              ).join('')}
            </div>
          </div>

          <div class="mz-pad-live">
            <div class="mz-pad-livehead"><strong>Live pads ${tip('padLive')}</strong>
              <button type="button" id="mz-pad-rec" class="mz-chip" aria-pressed="false"><span class="mz-dot"></span>Record taps</button>${tip('padRecord')}
            </div>
            <div class="mz-pad-hits" role="group" aria-label="Live drum pads">
              ${PAD_ROWS.map((r) => `<button type="button" class="mz-pad-hit" data-pad-hit="${r.id}">${esc(r.label)}</button>`).join('')}
            </div>
          </div>

          <div class="mz-pad-actions">
            <button type="button" id="mz-pad-use" class="mz-primary">Use as my beat</button>${tip('padUse')}
            <button type="button" id="mz-pad-play" class="mz-pillbtn" aria-label="Play">&#9654; Play</button>
            <span class="mz-pad-band"><span>With band</span>
              <button type="button" id="mz-pad-band" class="mz-switch" role="switch" aria-checked="true" aria-label="With band"><span></span></button>${tip('padBand')}
            </span>
            <button type="button" id="mz-pad-clear" class="mz-pillbtn">Clear</button>${tip('padClear')}
          </div>

          <div class="mz-pad-save">
            <input type="text" id="mz-pad-name" class="mz-input" maxlength="40" value="My Beat" aria-label="Beat name" />
            <button type="button" id="mz-pad-save" class="mz-pillbtn">Save</button>
            <select id="mz-pad-saved" class="mz-select" aria-label="Saved beats"><option value="">Saved beats…</option></select>
            <button type="button" id="mz-pad-load" class="mz-pillbtn" disabled>Load</button>
            <button type="button" id="mz-pad-del" class="mz-pillbtn" disabled>Delete</button>${tip('padSave')}
          </div>
          <p class="mz-pad-status" id="mz-pad-status" role="status" aria-live="polite"></p>
        </div>
      </section>`;
}

/**
 * @param {object} o
 * @param {HTMLElement} o.root
 * @param {import('../audio/engine.js').SketchpadEngine} o.engine
 * @param {() => Promise<void>} o.powerUp
 * @param {() => void} o.onChange   refresh the rest of the shell
 * @param {Storage} [o.storage]
 */
export function mountBeatPad({ root, engine, powerUp, onChange, storage = globalThis.localStorage }) {
  const $ = (s) => root.querySelector(s);
  const card = $('#mz-pad');
  if (!card) return null;
  const body = $('#mz-pad-body');
  const toggle = $('#mz-pad-toggle');
  const status = $('#mz-pad-status');
  let recTaps = false;
  let withBand = true;
  let pad = restore();
  engine.setPadPattern(pad);

  function restore() {
    try {
      const raw = storage?.getItem(CURRENT_KEY);
      if (raw) return normalizePad(JSON.parse(raw));
    } catch {
      /* ignore */
    }
    return engine.padPattern ? normalizePad(engine.padPattern) : emptyPad('basic');
  }

  function persist() {
    try {
      storage?.setItem(CURRENT_KEY, JSON.stringify(pad));
    } catch {
      /* private mode: fine */
    }
  }

  function say(msg) {
    status.textContent = msg;
  }

  function commit(next, msg) {
    pad = normalizePad(next);
    engine.setPadPattern(pad);
    if (engine.usingBeatPad() && engine.bpm !== pad.bpm && !engine.hasRecordedVocals()) engine.setBpm(pad.bpm);
    persist();
    render();
    if (msg) say(msg);
    onChange?.();
  }

  function render() {
    for (const r of PAD_ROWS) {
      for (let s = 0; s < PAD_STEPS; s++) {
        const c = card.querySelector(`[data-pad-cell="${r.id}:${s}"]`);
        const on = !!pad.rows[r.id][s];
        c.classList.toggle('on', on);
        c.setAttribute('aria-pressed', on ? 'true' : 'false');
      }
    }
    card.querySelectorAll('[data-pad-kit]').forEach((b) => {
      const on = b.dataset.padKit === pad.kit;
      b.classList.toggle('active', on);
      b.setAttribute('aria-checked', on ? 'true' : 'false');
    });
    $('#mz-pad-bpm').textContent = String(pad.bpm);
    setSwitch($('#mz-pad-swing'), pad.swing);
    setSwitch($('#mz-pad-band'), withBand);
    const recBtn = $('#mz-pad-rec');
    recBtn.setAttribute('aria-pressed', recTaps ? 'true' : 'false');
    recBtn.classList.toggle('on', recTaps);
    if (document.activeElement !== $('#mz-pad-name')) $('#mz-pad-name').value = pad.name;
    syncTransport();
  }

  function syncTransport() {
    const playing = engine.playing && engine.usingBeatPad();
    const b = $('#mz-pad-play');
    b.innerHTML = playing ? '&#10073;&#10073; Pause' : '&#9654; Play';
    b.setAttribute('aria-label', playing ? 'Pause' : 'Play');
    $('#mz-pad-use').classList.toggle('active', engine.usingBeatPad());
    $('#mz-pad-use').textContent = engine.usingBeatPad() ? 'Using my beat ✓' : 'Use as my beat';
  }

  function setSwitch(el, on) {
    el.setAttribute('aria-checked', on ? 'true' : 'false');
    el.classList.toggle('on', !!on);
  }

  function refreshSaved(selectId = '') {
    const sel = $('#mz-pad-saved');
    const list = loadSavedPads(storage);
    sel.innerHTML =
      `<option value="">${list.length ? 'Saved beats…' : 'No saved beats yet'}</option>` +
      list.map((p) => `<option value="${esc(p.id)}"${p.id === selectId ? ' selected' : ''}>${esc(p.name)} · ${p.bpm} BPM</option>`).join('');
    $('#mz-pad-load').disabled = !sel.value;
    $('#mz-pad-del').disabled = !sel.value;
  }

  async function ensureAudio() {
    try {
      await powerUp?.();
      return true;
    } catch (err) {
      say(err?.message || String(err));
      return false;
    }
  }

  async function useIt(play = true) {
    if (!(await ensureAudio())) return;
    const wasPlaying = !!engine.playing;
    const tempoMoved = engine.useBeatPad(pad, { withBand });
    if (wasPlaying) await engine.restartFromBarOne();
    else if (play) await engine.play();
    say(
      padIsEmpty(pad)
        ? 'Your grid is empty. Tap some squares or pick a starter.'
        : tempoMoved
          ? `Playing your beat at ${engine.bpm} BPM.`
          : `Playing your beat at ${engine.bpm} BPM (kept your take’s tempo).`
    );
    onChange?.();
    syncTransport();
  }

  function setOpen(open) {
    body.classList.toggle('hidden', !open);
    toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
    toggle.textContent = open ? 'Close Beat Pad' : 'Open Beat Pad';
  }

  toggle.addEventListener('click', () => setOpen(body.classList.contains('hidden')));

  $('#mz-pad-grid').addEventListener('click', (e) => {
    const c = e.target.closest('[data-pad-cell]');
    if (!c) return;
    const [row, s] = c.dataset.padCell.split(':');
    const next = togglePadStep(pad, row, Number(s));
    if (next.rows[row][Number(s)] && engine.ctx && !engine.playing) engine.playPadHit(row, pad.kit);
    commit(next);
  });

  card.addEventListener('click', (e) => {
    const k = e.target.closest('[data-pad-kit]');
    if (k) {
      commit({ ...pad, kit: k.dataset.padKit }, '');
      if (engine.ctx) engine.playPadHit('kick', pad.kit);
    }
  });

  $('#mz-pad-preset').addEventListener('change', (e) => {
    const id = e.target.value;
    if (!id) return;
    const p = emptyPad(id);
    commit({ ...p, id: '' }, `Loaded the “${p.name}” starter. Change any squares you like.`);
    e.target.value = '';
  });

  $('#mz-pad-slower').addEventListener('click', () => commit({ ...pad, bpm: pad.bpm - 2 }));
  $('#mz-pad-faster').addEventListener('click', () => commit({ ...pad, bpm: pad.bpm + 2 }));
  $('#mz-pad-swing').addEventListener('click', () => commit({ ...pad, swing: !pad.swing }));
  $('#mz-pad-band').addEventListener('click', () => {
    withBand = !withBand;
    if (engine.usingBeatPad()) {
      engine.bassOn = withBand;
      engine.chopsOn = withBand;
      engine._emitState?.();
    }
    render();
    onChange?.();
  });
  $('#mz-pad-clear').addEventListener('click', () => commit({ ...emptyPad('empty'), kit: pad.kit, bpm: pad.bpm, swing: pad.swing, name: pad.name, id: pad.id }, 'Cleared.'));
  $('#mz-pad-rec').addEventListener('click', () => {
    recTaps = !recTaps;
    render();
    say(recTaps ? 'Tap the live pads while your beat plays: each tap lands on the nearest square.' : '');
  });

  // Live pads: pointerdown for low latency on touch; click covers keyboards.
  async function hit(row, fromPointer) {
    if (!engine.ctx && !(await ensureAudio())) return;
    engine.playPadHit(row, pad.kit);
    const b = card.querySelector(`[data-pad-hit="${row}"]`);
    b?.classList.add('hit');
    setTimeout(() => b?.classList.remove('hit'), 110);
    if (recTaps && engine.playing && engine.usingBeatPad()) {
      const s = engine.padStepNow();
      if (s >= 0) commit(setPadStep(pad, row, s, true));
    }
    void fromPointer;
  }
  let lastPointer = 0;
  const hits = card.querySelector('.mz-pad-hits');
  hits.addEventListener('pointerdown', (e) => {
    const b = e.target.closest('[data-pad-hit]');
    if (!b) return;
    lastPointer = performance.now();
    hit(b.dataset.padHit, true);
  });
  hits.addEventListener('click', (e) => {
    const b = e.target.closest('[data-pad-hit]');
    if (!b || performance.now() - lastPointer < 600) return;
    hit(b.dataset.padHit, false);
  });

  $('#mz-pad-use').addEventListener('click', () => useIt(true));
  $('#mz-pad-play').addEventListener('click', async () => {
    if (engine.playing && engine.usingBeatPad()) {
      engine.stop();
      syncTransport();
      onChange?.();
      return;
    }
    await useIt(true);
  });

  $('#mz-pad-name').addEventListener('change', (e) => commit({ ...pad, name: e.target.value }));
  $('#mz-pad-save').addEventListener('click', () => {
    const saved = savePad({ ...pad, name: $('#mz-pad-name').value }, storage);
    pad = saved;
    persist();
    refreshSaved(saved.id);
    render();
    say(`Saved “${saved.name}” in this browser.`);
  });
  $('#mz-pad-saved').addEventListener('change', () => {
    const v = $('#mz-pad-saved').value;
    $('#mz-pad-load').disabled = !v;
    $('#mz-pad-del').disabled = !v;
  });
  $('#mz-pad-load').addEventListener('click', () => {
    const p = loadSavedPads(storage).find((x) => x.id === $('#mz-pad-saved').value);
    if (p) commit(p, `Loaded “${p.name}”.`);
  });
  $('#mz-pad-del').addEventListener('click', () => {
    const id = $('#mz-pad-saved').value;
    const p = loadSavedPads(storage).find((x) => x.id === id);
    if (!p || !confirm(`Delete the saved beat “${p.name}”?`)) return;
    deleteSavedPad(id, storage);
    if (pad.id === id) pad = { ...pad, id: '' };
    refreshSaved();
    say('Deleted.');
  });

  // Playhead: light the column that is sounding (follows the audio clock via onBeat).
  let lastCol = -1;
  const prevOnBeat = engine.onBeat;
  engine.onBeat = (step, bar, beat) => {
    prevOnBeat?.(step, bar, beat);
    const spb = engine.stepsPerBar ? engine.stepsPerBar() : PAD_STEPS;
    const stepInBar = ((Number(step) % spb) + spb) % spb;
    const col = engine.playing && engine.usingBeatPad() && !body.classList.contains('hidden') && stepInBar < PAD_STEPS ? stepInBar : -1;
    if (col === lastCol) return;
    if (lastCol >= 0) card.querySelectorAll(`[data-pad-col="${lastCol}"]`).forEach((el) => el.classList.remove('now'));
    if (col >= 0) card.querySelectorAll(`[data-pad-col="${col}"]`).forEach((el) => el.classList.add('now'));
    lastCol = col;
  };

  refreshSaved();
  render();
  setOpen(false);

  return {
    sync() {
      if (lastCol >= 0 && !(engine.playing && engine.usingBeatPad())) {
        card.querySelectorAll(`[data-pad-col="${lastCol}"]`).forEach((el) => el.classList.remove('now'));
        lastCol = -1;
      }
      syncTransport();
    },
    open: () => setOpen(true),
    useIt,
    getPad: () => pad,
  };
}
