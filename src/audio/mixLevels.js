/**
 * Vocal-vs-band gain staging.
 *
 * v0.5.x put the dry vocal, the harmonies and the whole band through one bus
 * compressor at −8 dB / 8:1. A full-scale drum hit at the old 0.85 lane fader
 * sat about 2.5 dB hotter than an auto-leveled vocal (peak −3 dBFS × 0.9),
 * and the shared compressor ducked the singer on every kick.
 *
 * The vocal bus now sums after a band-only compressor, and new sessions open
 * with the band faders lower and the vocal lane at unity.
 */

/** Previous lane defaults (v0.5.x), kept so the change can be stated in dB. */
export const LEGACY_BAND_VOLUME = 0.85;
export const LEGACY_VOCAL_VOLUME = 0.9;
export const LEGACY_LIMITER_THRESHOLD_DB = -8;
export const LEGACY_LIMITER_RATIO = 8;

/**
 * Drums, bass and chops on a new song.
 * 0.55 is 20·log10(0.55/0.85) ≈ −3.8 dB under the old fader.
 * A full-scale hit then peaks near −5.2 dBFS before the band compressor.
 */
export const DEFAULT_BAND_VOLUME = 0.55;

/**
 * Vocal lane playback trim. Auto-level still peaks the take at −3 dBFS, so
 * unity plays that peak about +0.9 dB hotter than the old 0.9 trim.
 */
export const DEFAULT_VOCAL_VOLUME = 1;

/**
 * Band-only compressor. The vocal bus does not pass through it, so a kick
 * cannot pump the singer. A −5.2 dBFS hit (the new default fader, full-scale
 * sample) is about 4.8 dB over threshold; at 2.5:1 that is ~2.9 dB of gain
 * reduction, so the hit leaves near −8 dBFS — about 5 dB under the vocal peak.
 */
export const BAND_LIMITER = {
  threshold: -10,
  knee: 6,
  ratio: 2.5,
  attack: 0.01,
  release: 0.2,
};

/**
 * Safety limiter on the sum (vocals + already-controlled band). Threshold
 * −1.5 dB, ratio 4: it only kisses real overs, instead of riding the vocal
 * the way the old −8 dB / 8:1 bus did.
 */
export const MIX_LIMITER = {
  threshold: -1.5,
  knee: 3,
  ratio: 4,
  attack: 0.002,
  release: 0.08,
};

/** 20·log10(gain / reference). */
export function gainDb(gain, reference = 1) {
  const g = Number(gain);
  const r = Number(reference);
  if (!(g > 0) || !(r > 0)) return -Infinity;
  return 20 * Math.log10(g / r);
}

/**
 * @param {DynamicsCompressorNode} node
 * @param {{ threshold: number, knee: number, ratio: number, attack: number, release: number }} spec
 */
export function applyLimiter(node, spec) {
  node.threshold.value = spec.threshold;
  node.knee.value = spec.knee;
  node.ratio.value = spec.ratio;
  node.attack.value = spec.attack;
  node.release.value = spec.release;
  return node;
}
