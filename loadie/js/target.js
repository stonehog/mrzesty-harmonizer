/** Target geometry: scale calibration, inches/MOA, mean radius, dispersion, adjacent-charge clusters. */

import { groupStats } from "./stats.js?v=ldrev20261229";

export const MOA_INCHES_AT_100YD = 1.0471975512;

export const CALIBRATION_PRESETS = {
  loadieBar: { id: "loadieBar", label: '5.0" Loadie bar', inches: 5.0 },
  grid: { id: "grid", label: '1.0" grid', inches: 1.0 },
  cardboardDot: { id: "cardboardDot", label: '0.5" dot (cardboard)', inches: 0.5 },
};

export function inchesPerPixel(p1, p2, knownInches) {
  const dx = p2.x - p1.x;
  const dy = p2.y - p1.y;
  const px = Math.hypot(dx, dy);
  if (px < 1e-6) throw new Error("Calibration points are too close together.");
  if (!(knownInches > 0)) throw new Error("Enter the known distance between the two calibration points.");
  return knownInches / px;
}

export function pixelToInches(pt, poa, scale) {
  return {
    x: (pt.x - poa.x) * scale,
    y: (poa.y - pt.y) * scale, // image y grows downward; target +Y is up
  };
}

export function inchesToMoa(inches, rangeYd) {
  const r = Number(rangeYd) || 100;
  return inches / ((r / 100) * MOA_INCHES_AT_100YD);
}

export function dist(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

export function groupMetrics(shots, rangeYd = 100) {
  const pts = shots.filter((s) => s.x_in != null && s.y_in != null);
  if (!pts.length) {
    return {
      n: 0,
      vertical_in: null,
      horizontal_in: null,
      extreme_spread_in: null,
      mean_radius_in: null,
      vertical_moa: null,
      horizontal_moa: null,
      extreme_spread_moa: null,
      mean_radius_moa: null,
      center: null,
    };
  }
  const xs = pts.map((p) => p.x_in);
  const ys = pts.map((p) => p.y_in);
  const cx = xs.reduce((a, b) => a + b, 0) / pts.length;
  const cy = ys.reduce((a, b) => a + b, 0) / pts.length;
  const vertical = Math.max(...ys) - Math.min(...ys);
  const horizontal = Math.max(...xs) - Math.min(...xs);
  let es = 0;
  for (let i = 0; i < pts.length; i++) {
    for (let j = i + 1; j < pts.length; j++) {
      es = Math.max(es, dist({ x: pts[i].x_in, y: pts[i].y_in }, { x: pts[j].x_in, y: pts[j].y_in }));
    }
  }
  const mr = pts.reduce((a, p) => a + Math.hypot(p.x_in - cx, p.y_in - cy), 0) / pts.length;
  const r = (v) => Math.round(v * 1000) / 1000;
  const moa = (v) => Math.round(inchesToMoa(v, rangeYd) * 100) / 100;
  return {
    n: pts.length,
    vertical_in: r(vertical),
    horizontal_in: r(horizontal),
    extreme_spread_in: r(es),
    mean_radius_in: r(mr),
    vertical_moa: moa(vertical),
    horizontal_moa: moa(horizontal),
    extreme_spread_moa: moa(es),
    mean_radius_moa: moa(mr),
    center: { x: r(cx), y: r(cy) },
  };
}

function shotPressureFlags(s) {
  const flags = [];
  if (s.pressure_flat_primer) flags.push("flat primer");
  if (s.pressure_ejector) flags.push("ejector mark");
  if (s.pressure_bolt) flags.push("heavy bolt lift");
  return flags;
}

/**
 * Adjacent-charge sweet-spot windows: 3+ consecutive ladder shots with tight
 * vertical dispersion and consistent POI. Pressure signs on those shots are reported.
 */
export function detectSweetSpots(shots, rangeYd = 100, opts = {}) {
  const maxVertMoa = opts.maxVertMoa ?? 0.6;
  const maxMrMoa = opts.maxMrMoa ?? 0.45;
  const plotted = shots
    .filter((s) => s.x_in != null && s.y_in != null)
    .slice()
    .sort((a, b) => a.shot_num - b.shot_num);
  const windows = [];
  for (let i = 0; i < plotted.length; i++) {
    for (let j = i + 2; j < plotted.length; j++) {
      const slice = plotted.slice(i, j + 1);
      const charges = slice.map((s) => s.charge_gr).filter((c) => c != null);
      const uniqueCharges = [...new Set(charges.map((c) => Number(c).toFixed(2)))];
      if (uniqueCharges.length < 3 && slice.length >= 3) {
        // still allow a 3-shot window even if some charges repeat, but prefer adjacent charges
      }
      const m = groupMetrics(slice, rangeYd);
      if (m.vertical_moa <= maxVertMoa && m.mean_radius_moa <= maxMrMoa) {
        const flags = slice.flatMap((s) => shotPressureFlags(s).map((f) => `#${s.shot_num} ${f}`));
        const vels = slice.map((s) => s.velocity_fps).filter((v) => v != null);
        windows.push({
          shot_from: slice[0].shot_num,
          shot_to: slice[slice.length - 1].shot_num,
          n: slice.length,
          charge_from: slice[0].charge_gr,
          charge_to: slice[slice.length - 1].charge_gr,
          charges: uniqueCharges.map(Number),
          vertical_moa: m.vertical_moa,
          mean_radius_moa: m.mean_radius_moa,
          extreme_spread_moa: m.extreme_spread_moa,
          velocity_avg: vels.length ? Math.round((vels.reduce((a, b) => a + b, 0) / vels.length) * 10) / 10 : null,
          pressure_flags: flags,
          note:
            flags.length > 0
              ? "This window is tight on paper, but pressure signs were flagged. Do not treat it as a confirmed node until you inspect brass and published data."
              : "Tight adjacent-charge window. Concentrate confirmation and seating-depth work here. Loadie does not name a new charge.",
        });
      }
    }
  }
  windows.sort((a, b) => a.mean_radius_moa - b.mean_radius_moa || b.n - a.n);
  const picked = [];
  for (const w of windows) {
    if (picked.some((p) => !(w.shot_to < p.shot_from || w.shot_from > p.shot_to))) continue;
    picked.push(w);
    if (picked.length >= 3) break;
  }
  return picked;
}

export function shotDot(shot) {
  const n = Math.trunc(Number(shot && shot.target_dot));
  return n > 0 ? n : 1;
}

/** Convert a plotted pixel to inches from that shot's own POA. */
export function shotOffsetFromPoa(pt, poa, scale) {
  const inches = pixelToInches(pt, poa, scale);
  return {
    x: Math.round(inches.x * 1000) / 1000,
    y: Math.round(inches.y * 1000) / 1000,
  };
}

export function poaForShot(shot, poas, fallbackPoa) {
  const dot = shotDot(shot);
  if (poas && poas[dot]) return poas[dot];
  if (poas && poas[String(dot)]) return poas[String(dot)];
  return fallbackPoa || null;
}

/**
 * Recompute each plotted shot's inch offsets from its assigned POA.
 * Single-POA mode uses one origin; multi-dot mode uses Dot N's POA.
 */
export function applyShotOffsets(shots, { poa, poas, scale, mode = "single" } = {}) {
  if (!(scale > 0)) return shots;
  for (const s of shots || []) {
    if (s.px == null || s.py == null) continue;
    const origin = mode === "multi" ? poaForShot(s, poas, poa) : poa;
    if (!origin) continue;
    const off = shotOffsetFromPoa({ x: s.px, y: s.py }, origin, scale);
    s.x_in = off.x;
    s.y_in = off.y;
    s.plotted = true;
  }
  return shots;
}

/**
 * Shared-POA overlay points: each shot is already stored as an offset from its
 * own POA, so plotting x_in/y_in puts every dot on one (0, 0) origin.
 */
export function sharedPoaOverlayPoints(shots) {
  return (shots || [])
    .filter((s) => s.x_in != null && s.y_in != null)
    .map((s) => ({
      shot_num: s.shot_num,
      target_dot: shotDot(s),
      charge_gr: s.charge_gr,
      x_in: s.x_in,
      y_in: s.y_in,
    }));
}

export function dotsShareAlignedOffsets(a, b, tol = 0.002) {
  return Math.abs(a.x_in - b.x_in) <= tol && Math.abs(a.y_in - b.y_in) <= tol;
}

export function perDotStats(shots, rangeYd = 100) {
  const plotted = (shots || []).filter((s) => s.x_in != null && s.y_in != null);
  const dots = [...new Set((shots || []).map((s) => shotDot(s)))].sort((a, b) => a - b);
  return dots.map((dot) => {
    const group = (shots || []).filter((s) => shotDot(s) === dot);
    const plottedGroup = group.filter((s) => s.x_in != null && s.y_in != null);
    const metrics = groupMetrics(plottedGroup, rangeYd);
    const charges = [
      ...new Set(
        group
          .map((s) => s.charge_gr)
          .filter((c) => c != null && Number.isFinite(Number(c)))
          .map((c) => Number(c).toFixed(2)),
      ),
    ];
    const withV = group.filter((s) => s.velocity_fps != null && Number.isFinite(Number(s.velocity_fps)));
    const velCharges = new Set(withV.map((s) => (s.charge_gr == null ? "none" : Number(s.charge_gr).toFixed(2))));
    const velocity = groupStats(
      withV.map((s) => Number(s.velocity_fps)),
      { singleCharge: velCharges.size <= 1 },
    );
    return {
      dot,
      n: group.length,
      plotted: plottedGroup.length,
      charges,
      charge_label: charges.length ? charges.join(", ") + " gr" : "—",
      metrics,
      velocity,
    };
  }).filter((row) => row.n > 0 || plotted.some((s) => shotDot(s) === row.dot));
}

export const DOT_COLORS = ["#7aa2ff", "#4ade80", "#fbbf24", "#f472b6", "#22d3ee", "#fb7185", "#c084fc", "#34d399", "#f97316"];

export function colorForDot(dot) {
  return DOT_COLORS[(Math.max(1, Number(dot) || 1) - 1) % DOT_COLORS.length];
}

export function clusterColors(shots) {
  const plotted = shots.filter((s) => s.x_in != null && s.y_in != null);
  if (plotted.length < 2) return plotted.map((s) => ({ ...s, cluster: 0 }));
  const colors = ["#7aa2ff", "#4ade80", "#fbbf24", "#f472b6", "#22d3ee"];
  const used = [];
  return plotted.map((s) => {
    let idx = used.findIndex((c) => Math.hypot(s.x_in - c.x, s.y_in - c.y) <= 0.35);
    if (idx < 0) {
      used.push({ x: s.x_in, y: s.y_in });
      idx = used.length - 1;
    }
    return { ...s, cluster: idx, color: colors[idx % colors.length] };
  });
}
