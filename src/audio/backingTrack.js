/**
 * Creator backing-track export: timed loop + fade-out of the rendered full mix.
 * Pure helpers (no Web Audio) so they are unit-testable; the app renders one loop of the
 * mix with the existing bounceMix pipeline and then calls `loopToDuration`.
 */

import { encodeWav } from './recorder.js';

export const FADE_OUT_SEC = 0.4;

/** Creator-sized duration presets. `seconds: null` means "1x loop, original length". */
export const EXPORT_PRESETS = [
  { id: '15s', label: '15s', caption: 'IG Story · TikTok Quick', seconds: 15 },
  { id: '30s', label: '30s', caption: 'TikTok · Reels', seconds: 30 },
  { id: '60s', label: '60s', caption: 'Extended', seconds: 60 },
  { id: 'loop', label: '1x Loop', caption: 'Original length', seconds: null },
];

export const CREDIT_TEXT = 'Made with mrzesty.com';
export const VENMO_URL = 'https://www.venmo.com/u/stonehog';
export const VENMO_HANDLE = '@stonehog';

export function getExportPreset(id) {
  return EXPORT_PRESETS.find((p) => p.id === id) || EXPORT_PRESETS[1];
}

/**
 * Repeat `samples` end to end until exactly `round(targetSec * sampleRate)` samples exist,
 * then apply a linear fade-out over the final `fadeSec` (clamped to the clip length).
 * With `targetSec == null` the loop is returned unchanged (a copy), with no fade.
 *
 * @param {Float32Array} samples one rendered loop
 * @param {number} sampleRate
 * @param {number | null} targetSec
 * @param {number} [fadeSec=FADE_OUT_SEC]
 * @returns {Float32Array}
 */
export function loopToDuration(samples, sampleRate, targetSec, fadeSec = FADE_OUT_SEC) {
  if (!samples || samples.length === 0) return new Float32Array(0);
  if (targetSec == null) return Float32Array.from(samples);
  const total = Math.max(1, Math.round(targetSec * sampleRate));
  const out = new Float32Array(total);
  const n = samples.length;
  for (let i = 0; i < total; i += n) {
    const chunk = Math.min(n, total - i);
    out.set(chunk === n ? samples : samples.subarray(0, chunk), i);
  }
  const fadeLen = Math.min(total, Math.max(0, Math.round(fadeSec * sampleRate)));
  for (let k = 0; k < fadeLen; k++) {
    // 1 at the first faded sample, falling to 0 at the very last sample.
    out[total - fadeLen + k] *= fadeLen > 1 ? 1 - k / (fadeLen - 1) : 0;
  }
  return out;
}

/** e.g. `mrzesty-trip-hop-30s.wav` */
export function backingFileName(styleName, presetId) {
  const slug =
    String(styleName || 'mix')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'mix';
  const preset = getExportPreset(presetId);
  return `mrzesty-${slug}-${preset.id === 'loop' ? 'loop' : preset.id}.wav`;
}

/**
 * @param {{ samples: Float32Array, sampleRate: number }} rendered one-loop render
 * @param {string} presetId
 * @returns {{ blob: Blob, durationSec: number, samples: Float32Array }}
 */
export function buildBackingTrack(rendered, presetId) {
  const preset = getExportPreset(presetId);
  const samples = loopToDuration(rendered.samples, rendered.sampleRate, preset.seconds);
  const wav = encodeWav(samples, rendered.sampleRate);
  return {
    blob: new Blob([wav], { type: 'audio/wav' }),
    durationSec: samples.length / rendered.sampleRate,
    samples,
  };
}

/** True when the browser can share the given file via the Web Share API. */
export function canShareFile(nav, file) {
  try {
    return !!(nav && typeof nav.share === 'function' && typeof nav.canShare === 'function' && nav.canShare({ files: [file] }));
  } catch {
    return false;
  }
}
