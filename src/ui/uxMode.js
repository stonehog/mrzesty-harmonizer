/**
 * Simple / Musician interface mode.
 * Saved per device. Until the user picks one, small phone screens open in Simple.
 */

import { STYLE_PROFILES, getStyleProfile } from '../audio/kits.js';

export const UX_MODE_KEY = 'mrzesty.uxMode';
export const UX_SIMPLE = 'simple';
export const UX_MUSICIAN = 'musician';
/** Matches the requested small-phone default (and sits inside the app's 700px layout break). */
export const SIMPLE_PHONE_MAX_PX = 640;
/** Short fade used when a style change restarts playback on bar 1, beat 1. */
export const STYLE_SWITCH_FADE_SEC = 0.01;

export function isUxMode(value) {
  return value === UX_SIMPLE || value === UX_MUSICIAN;
}

export function defaultUxMode(width) {
  const w = Number(width);
  return Number.isFinite(w) && w <= SIMPLE_PHONE_MAX_PX ? UX_SIMPLE : UX_MUSICIAN;
}

/**
 * @param {{ saved?: string | null, width?: number }} o
 * @returns {'simple' | 'musician'}
 */
export function resolveUxMode({ saved, width } = {}) {
  if (isUxMode(saved)) return saved;
  return defaultUxMode(width);
}

export function readSavedUxMode(storage) {
  try {
    const v = storage?.getItem?.(UX_MODE_KEY);
    return isUxMode(v) ? v : null;
  } catch {
    return null;
  }
}

export function saveUxMode(mode, storage) {
  if (!isUxMode(mode)) return false;
  try {
    storage?.setItem?.(UX_MODE_KEY, mode);
    return true;
  } catch {
    return false;
  }
}

export function styleCycleIds() {
  return STYLE_PROFILES.map((s) => s.id);
}

/** Next built-in style after `currentId`. Unknown / My Beat starts the cycle at the first style. */
export function nextStyleId(currentId, ids = styleCycleIds()) {
  if (!ids.length) return currentId;
  const i = ids.indexOf(currentId);
  if (i < 0) return ids[0];
  return ids[(i + 1) % ids.length];
}

/** True when drums, bass or chops are already sounding as the band. */
export function bandIsActive(engine) {
  return !!(engine?.drumsOn || engine?.bassOn || engine?.chopsOn);
}

/**
 * Simple-screen Style tap target. Before the band is on, the first tap starts
 * Trip-Hop instead of skipping ahead to Noir Rap. Later taps advance normally.
 */
export function styleCycleTarget(engine, ids = styleCycleIds()) {
  if (!bandIsActive(engine)) return ids[0] || 'triphop';
  const current = engine?.usingBeatPad?.() ? '' : engine?.styleId || engine?.drumPatternId;
  return nextStyleId(current, ids);
}

export function currentStyleLabel(engine) {
  if (engine?.usingBeatPad?.()) return 'My Beat';
  const id = engine?.styleId || engine?.drumPatternId || 'triphop';
  try {
    return getStyleProfile(id).shortName;
  } catch {
    return 'Trip-Hop';
  }
}
