/**
 * MrZesty v0.5.6 Beat Pad — pure data helpers (no Web Audio, no DOM).
 *
 * A pad is a 16-step, one-bar drum grid with 7 rows (kick, snare, clap, hat, open hat, rim,
 * shaker), a sound kit, a tempo and an optional swing. padToDrumPattern() turns it into the same
 * 32-step drum-pattern shape the built-in styles use, so the arranger, Beat Sync, the live
 * scheduler and WAV export all treat "My Beat" exactly like a built-in beat.
 */

export const PAD_STEPS = 16;
export const PAD_ID = 'pad';
export const PAD_STORAGE_KEY = 'mz-beatpads';
export const PAD_MAX_SAVED = 24;

export const PAD_ROWS = [
  { id: 'kick', label: 'Kick', short: 'K' },
  { id: 'snare', label: 'Snare', short: 'S' },
  { id: 'clap', label: 'Clap', short: 'C' },
  { id: 'hat', label: 'Hi-hat', short: 'H' },
  { id: 'open', label: 'Open hat', short: 'O' },
  { id: 'rim', label: 'Rim', short: 'R' },
  { id: 'shaker', label: 'Shaker', short: 'Sh' },
  { id: 'scratch', label: 'Scratch', short: 'Sc' },
];
export const PAD_ROW_IDS = PAD_ROWS.map((r) => r.id);

/** Sound kits for the pad (keys of STYLE_KITS in kits.js). */
export const PAD_KITS = [
  { id: 'pad808', label: '808' },
  { id: 'padboombap', label: 'Boom Bap' },
  { id: 'padhouse', label: 'House' },
  { id: 'padlive', label: 'Live Kit' },
];
export const PAD_KIT_IDS = PAD_KITS.map((k) => k.id);

/** Swing amounts for the Swing button (engine swing units). */
export const PAD_SWING = { off: 0, on: 0.22 };

const grid = (s) => s.replace(/\s+/g, '').split('').map((c) => (c === 'x' ? 1 : 0));

/** Starter patterns: a quick way in for people who have never programmed a beat. */
export const PAD_PRESETS = [
  {
    id: 'basic',
    name: 'Basic beat',
    kit: 'padlive',
    bpm: 96,
    rows: {
      kick: grid('x... .... x.x. ....'),
      snare: grid('.... x... .... x...'),
      hat: grid('x.x. x.x. x.x. x.x.'),
    },
  },
  {
    id: 'trap',
    name: 'Trap',
    kit: 'pad808',
    bpm: 140,
    rows: {
      kick: grid('x... .... ..x. ....'),
      snare: grid('.... .... x... ....'),
      clap: grid('.... .... x... ....'),
      hat: grid('x.xx x.x. x.xx x.xx'),
      open: grid('.... ...x .... ....'),
    },
  },
  {
    id: 'boombap',
    name: 'Boom bap',
    kit: 'padboombap',
    bpm: 90,
    swing: true,
    rows: {
      kick: grid('x... ...x ..x. ....'),
      snare: grid('.... x... .... x...'),
      hat: grid('x.x. x.x. x.x. x.x.'),
      rim: grid('.... .... .... ..x.'),
    },
  },
  {
    id: 'house',
    name: 'Four on the floor',
    kit: 'padhouse',
    bpm: 124,
    rows: {
      kick: grid('x... x... x... x...'),
      clap: grid('.... x... .... x...'),
      open: grid('..x. ..x. ..x. ..x.'),
      shaker: grid('.xxx .xxx .xxx .xxx'),
    },
  },
  {
    id: 'reggaeton',
    name: 'Reggaeton',
    kit: 'pad808',
    bpm: 95,
    rows: {
      kick: grid('x... x... x... x...'),
      snare: grid('...x ..x. ...x ..x.'),
      hat: grid('x.x. x.x. x.x. x.x.'),
      rim: grid('...x ..x. ...x ..x.'),
    },
  },
  { id: 'empty', name: 'Empty (start fresh)', kit: 'pad808', bpm: 100, rows: {} },
];

function cleanRow(row) {
  const out = new Array(PAD_STEPS).fill(0);
  if (Array.isArray(row)) for (let i = 0; i < PAD_STEPS; i++) out[i] = row[i] ? 1 : 0;
  return out;
}

/** A blank (or preset-based) pad. */
export function emptyPad(presetId) {
  const p = PAD_PRESETS.find((x) => x.id === presetId);
  return normalizePad(p ? { name: p.name, kit: p.kit, bpm: p.bpm, swing: !!p.swing, rows: p.rows } : {});
}

/** Coerce any stored / user-supplied pad into the canonical shape. */
export function normalizePad(raw = {}) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const rows = {};
  for (const id of PAD_ROW_IDS) rows[id] = cleanRow(r.rows ? r.rows[id] : null);
  const bpm = Math.round(Number(r.bpm));
  return {
    v: 1,
    id: typeof r.id === 'string' && r.id ? r.id.slice(0, 40) : '',
    name: typeof r.name === 'string' && r.name.trim() ? r.name.trim().slice(0, 40) : 'My Beat',
    kit: PAD_KIT_IDS.includes(r.kit) ? r.kit : 'pad808',
    bpm: Number.isFinite(bpm) && bpm > 0 ? Math.max(60, Math.min(180, bpm)) : 100,
    swing: !!r.swing,
    rows,
  };
}

/** Immutable toggle of one cell. */
export function togglePadStep(pad, rowId, step) {
  const p = normalizePad(pad);
  if (!PAD_ROW_IDS.includes(rowId) || step < 0 || step >= PAD_STEPS) return p;
  p.rows[rowId][step] = p.rows[rowId][step] ? 0 : 1;
  return p;
}

/** Immutable set of one cell (used by live-pad recording). */
export function setPadStep(pad, rowId, step, on = true) {
  const p = normalizePad(pad);
  if (!PAD_ROW_IDS.includes(rowId) || step < 0 || step >= PAD_STEPS) return p;
  p.rows[rowId][step] = on ? 1 : 0;
  return p;
}

export function padHitCount(pad) {
  const p = normalizePad(pad);
  return PAD_ROW_IDS.reduce((n, id) => n + p.rows[id].reduce((a, b) => a + b, 0), 0);
}

export function padIsEmpty(pad) {
  return padHitCount(pad) === 0;
}

/**
 * Convert a pad to a built-in-shaped drum pattern (32 steps = 2 identical bars).
 * Lanes: kick / snare (≥ 0.5 = main hit) / clap / hat (≥ 1.5 = open) / perc (1 rim, 2 shaker, 3 both).
 */
export function padToDrumPattern(pad) {
  const p = normalizePad(pad);
  const kick = [];
  const snare = [];
  const clap = [];
  const hat = [];
  const perc = [];
  const scratch = [];
  for (let i = 0; i < 32; i++) {
    const s = i % PAD_STEPS;
    const onBeat = s % 4 === 0;
    const on8 = s % 2 === 0;
    kick.push(p.rows.kick[s] ? (onBeat ? 1.05 : 0.9) : 0);
    snare.push(p.rows.snare[s] ? (onBeat ? 1.0 : 0.82) : 0);
    clap.push(p.rows.clap[s] ? (onBeat ? 0.95 : 0.8) : 0);
    hat.push(p.rows.open[s] ? 2 : p.rows.hat[s] ? (onBeat ? 0.68 : on8 ? 0.56 : 0.42) : 0);
    perc.push((p.rows.rim[s] ? 1 : 0) + (p.rows.shaker[s] ? 2 : 0));
    scratch.push(p.rows.scratch[s] ? 1 : 0);
  }
  return {
    id: PAD_ID,
    name: p.name,
    custom: true,
    style: p.kit,
    defaultSwing: p.swing ? PAD_SWING.on : PAD_SWING.off,
    kick,
    snare,
    clap,
    hat,
    perc,
    scratch,
  };
}

/** Which 16th of the pad bar a live tap lands on (nearest step, wraps at the bar line). */
export function quantizeTap(t, loopStart, stepSec) {
  if (!(stepSec > 0) || !Number.isFinite(t) || !Number.isFinite(loopStart)) return 0;
  const n = Math.round((t - loopStart) / stepSec);
  return ((n % PAD_STEPS) + PAD_STEPS) % PAD_STEPS;
}

// ------------------------------------------------------------------ saved pads (localStorage)

export function loadSavedPads(storage = globalThis.localStorage) {
  try {
    const raw = storage?.getItem(PAD_STORAGE_KEY);
    const list = raw ? JSON.parse(raw) : [];
    return Array.isArray(list) ? list.map(normalizePad).filter((p) => p.id) : [];
  } catch {
    return [];
  }
}

function writePads(list, storage) {
  try {
    storage?.setItem(PAD_STORAGE_KEY, JSON.stringify(list.slice(0, PAD_MAX_SAVED)));
    return true;
  } catch {
    return false;
  }
}

/** Save (insert or replace by id) and return the stored pad. Newest first. */
export function savePad(pad, storage = globalThis.localStorage, now = Date.now()) {
  const p = normalizePad(pad);
  if (!p.id) p.id = 'pad-' + now.toString(36) + '-' + Math.floor(Math.random() * 1e6).toString(36);
  const list = loadSavedPads(storage).filter((x) => x.id !== p.id);
  list.unshift(p);
  writePads(list, storage);
  return p;
}

export function deleteSavedPad(id, storage = globalThis.localStorage) {
  const list = loadSavedPads(storage).filter((x) => x.id !== id);
  writePads(list, storage);
  return list;
}
