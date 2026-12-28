/** ES always. SD only for a single-charge group of 10+ shots. */

export const SD_MIN_SHOTS = 10;
export const SD_NOTE =
  "SD is shown only for groups of 10 or more shots of the same charge. For smaller groups, or for totals that mix charges, judge by ES.";

export function sampleSd(vals) {
  if (!vals || vals.length < 2) return null;
  const n = vals.length;
  const mean = vals.reduce((a, b) => a + b, 0) / n;
  const ss = vals.reduce((a, v) => a + (v - mean) ** 2, 0);
  return Math.sqrt(ss / (n - 1));
}

export function groupStats(vals, { singleCharge = true } = {}) {
  const n = vals.length;
  if (!n) return { n: 0, avg: null, es: null, sd: null, min: null, max: null };
  const min = Math.min(...vals);
  const max = Math.max(...vals);
  const avg = vals.reduce((a, b) => a + b, 0) / n;
  const es = n >= 2 ? max - min : null;
  const sdOk = singleCharge && n >= SD_MIN_SHOTS;
  const sd = sdOk ? sampleSd(vals) : null;
  return {
    n,
    avg: Math.round(avg * 10) / 10,
    es: es == null ? null : Math.round(es * 10) / 10,
    sd: sd == null ? null : Math.round(sd * 10) / 10,
    min: Math.round(min * 10) / 10,
    max: Math.round(max * 10) / 10,
    sd_shown: sdOk,
  };
}

export function sessionVelocityStats(shots) {
  const withV = shots.filter((s) => s.velocity_fps != null && Number.isFinite(Number(s.velocity_fps)));
  const charges = new Set(withV.map((s) => (s.charge_gr == null ? "none" : Number(s.charge_gr).toFixed(2))));
  const single = charges.size <= 1;
  return groupStats(
    withV.map((s) => Number(s.velocity_fps)),
    { singleCharge: single },
  );
}
