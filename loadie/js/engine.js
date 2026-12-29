/**
 * Chris Long MASTER MODEL OBT + Nodie Daily Driver / Sports Car / Top Fuel windows.
 * Math matches uploads/engine.py and Nodie's targets.py. Velocity targets only — never charge weights.
 */

import { getCartridgeSpec, hasPressureModel } from "./cartridges.js?v=ldrev20261229";

export const OBT_ODD_COEFFS = [4.42642857e-03, 2.84942857e-02, -3.18785714e-03, 2.91180952e-02];
export const OBT_EVEN_COEFFS = [4.40803571e-03, 2.68380952e-02, -2.40148810e-03, 4.39015873e-02];

export const OBT_NODE_SPECS = [
  [3.0, "Node 3", "Fast / Light-Bullet Node"],
  [3.5, "Node 3.5 (Half)", "Half-Node (High Speed)"],
  [4.0, "Node 4", "High-Velocity Full Node"],
  [4.5, "Node 4.5 (Half)", "Upper Hunting / Match Half-Node"],
  [5.0, "Node 5", "Primary Accuracy Full Node (Most Popular)"],
  [5.5, "Node 5.5 (Half)", "Mild Half-Node"],
  [6.0, "Node 6", "Mild / Low-Pressure Full Node"],
  [6.5, "Node 6.5 (Half)", "Low-Velocity Half-Node"],
  [7.0, "Node 7", "Sub-Max / Reduced Load Full Node"],
];

/** Shared Loadie / Nodie contour labels. Import still accepts older strings. */
export const CONTOUR_CHOICES = ["Light / Sporter", "Medium", "Heavy", "Bull", "Carbon"];

const CONTOUR_FACTORS = {
  sporter: 0.985,
  light: 0.985,
  medium: 1.0,
  heavy: 1.015,
  bull: 1.015,
  carbon: 1.0,
};

const CONTOUR_LABELS = {
  sporter: "Light / Sporter",
  light: "Light / Sporter",
  medium: "Medium",
  heavy: "Heavy",
  bull: "Bull",
  carbon: "Carbon",
};

export function pyRound(value, digits = 0) {
  const n = Number(value);
  if (!Number.isFinite(n)) return n;
  const m = 10 ** digits;
  const scaled = n * m;
  const sign = scaled < 0 ? -1 : 1;
  const abs = Math.abs(scaled);
  const floor = Math.floor(abs + 1e-12);
  const frac = abs - floor;
  let rounded;
  if (Math.abs(frac - 0.5) < 1e-9) rounded = floor % 2 === 0 ? floor : floor + 1;
  else rounded = Math.round(abs);
  return (sign * rounded) / m;
}

export function obtMasterModelMs(nodeN, barrelLengthIn) {
  const n = Number(nodeN);
  if (Math.abs(n - Math.round(n)) > 1e-9) {
    throw new Error("MASTER MODEL coefficients are defined for integer node numbers.");
  }
  const nInt = Math.round(n);
  const [a, b, c, d] = nInt % 2 === 0 ? OBT_EVEN_COEFFS : OBT_ODD_COEFFS;
  return (a * nInt + b) * Number(barrelLengthIn) + c * nInt + d;
}

export function obtNodeTimeMs(nodeN, barrelLengthIn) {
  const n = Number(nodeN);
  const doubled = n * 2.0;
  if (Math.abs(doubled - Math.round(doubled)) > 1e-9) {
    throw new Error("Node number must be an integer or half-integer.");
  }
  if (Math.abs(n - Math.round(n)) <= 1e-9) return obtMasterModelMs(Math.round(n), barrelLengthIn);
  const lo = Math.floor(n);
  const hi = Math.ceil(n);
  return 0.5 * (obtMasterModelMs(lo, barrelLengthIn) + obtMasterModelMs(hi, barrelLengthIn));
}

export function barrelLengthAdjustFps(spec, barrelLengthIn) {
  const t = Number(spec.saami_test_barrel_in);
  const b = Number(barrelLengthIn);
  if (spec.fps_per_inch != null) return (b - t) * Number(spec.fps_per_inch);
  const rule = spec.fps_per_inch_rule || {};
  if (b >= t) return (b - t) * Number(rule.long_fps_per_in || 0);
  const short = Number(rule.short_fps_per_in ?? 45);
  const sub16 = Number(rule.short_below_16_fps_per_in ?? 110);
  const upper = t - Math.max(b, Math.min(t, 16));
  const lower = Math.max(0, Math.min(t, 16) - b);
  return -(upper * short + lower * sub16);
}

export function caseVolumeFactor(spec, caseH2oGr) {
  if (!spec.case_h2o_gr) return 1.0;
  const h2o = caseH2oGr && caseH2oGr > 5 ? Number(caseH2oGr) : Number(spec.case_h2o_gr);
  return (Number(spec.case_h2o_gr) / h2o) ** 1.4;
}

export function contourKey(contour) {
  const c = String(contour || "medium").toLowerCase().trim();
  if (!c) return "medium";
  if (c.includes("carbon")) return "carbon";
  if (c.includes("bull") && !c.includes("heavy")) return "bull";
  if (c.includes("heavy")) return "heavy";
  if (c.includes("medium")) return "medium";
  if (c.includes("light") || c.includes("sport") || c === "sporter") return "sporter";
  if (c.includes("bull")) return "bull";
  return "medium";
}

/** Map saved/imported contour strings onto the shared Loadie / Nodie list. */
export function canonicalContourLabel(contour) {
  const raw = String(contour || "").trim();
  if (!raw) return "";
  return CONTOUR_LABELS[contourKey(raw)] || "";
}

export function contourVelocityNote(contour) {
  const key = contourKey(contour);
  if (key === "carbon") {
    return "Carbon uses the same velocity factor as Medium. Cooling is longer because the bore can stay hot while the outside feels cool.";
  }
  if (key === "bull") {
    return "Bull uses the same velocity factor as Heavy. Cooling is longer because a bull barrel holds heat.";
  }
  return "";
}

export function contourVelocityScale(contour) {
  const f = CONTOUR_FACTORS[contourKey(contour)] ?? 1.0;
  return f ** -0.82;
}

export function computeObtNodes(db, cartridgeName, bulletWeightGr, barrelLengthIn, measuredAvgFps = null) {
  const spec = getCartridgeSpec(db, cartridgeName);
  const bLen = Math.max(6, Math.min(36, Number(barrelLengthIn)));
  const bWt = Math.max(20, Math.min(400, Number(bulletWeightGr)));
  if (!hasPressureModel(spec)) {
    return {
      formula_used: "Not available for this cartridge (basic entry: no published reference load).",
      is_estimate: true,
      nodes: [],
      closest_node: null,
      available: false,
      obt_times_only: OBT_NODE_SPECS.map(([nodeN, label, desc]) => ({
        node: label,
        is_full_node: !label.includes("Half"),
        time_ms: pyRound(obtNodeTimeMs(nodeN, bLen), 4),
        description: desc,
      })),
    };
  }

  const massRatio = (spec.ref_bullet_gr / bWt) ** 0.42;
  const vRefNode5 = (spec.ref_vel_24in_fps * massRatio + barrelLengthAdjustFps(spec, bLen)) * 0.985;
  const tNode5 = obtNodeTimeMs(5.0, bLen);
  const cObt = vRefNode5 * tNode5 ** 0.82;

  const nodes = [];
  let closest = null;
  let minDiff = 1e9;
  for (const [nodeN, label, desc] of OBT_NODE_SPECS) {
    const tExact = obtNodeTimeMs(nodeN, bLen);
    const vCenter = pyRound(cObt / tExact ** 0.82, 0);
    const vLow = Math.trunc(vCenter - 12);
    const vHigh = Math.trunc(vCenter + 12);
    const entry = {
      node: label,
      is_full_node: !label.includes("Half"),
      time_ms: pyRound(tExact, 4),
      target_fps: Math.trunc(vCenter),
      window_fps: `${vLow} – ${vHigh} fps`,
      window_low: vLow,
      window_high: vHigh,
      description: desc,
      delta_from_measured_fps: measuredAvgFps != null ? pyRound(measuredAvgFps - vCenter, 1) : null,
    };
    nodes.push(entry);
    if (measuredAvgFps != null && Math.abs(measuredAvgFps - vCenter) < minDiff) {
      minDiff = Math.abs(measuredAvgFps - vCenter);
      closest = entry;
    }
  }
  return {
    formula_used:
      "Chris Long OBT MASTER MODEL: OBT = (A×N + B)×L + C×N + D, with separate odd-node and even-node coefficients. " +
      "Half-node times are the midpoint of the neighbouring integer-node times. " +
      "Target velocity window is an ESTIMATE mapped via V_node ≈ V_ref(Node 5, L, bullet_wt) × (t_Node5 / t_node)^0.82 (±12 fps window).",
    is_estimate: true,
    nodes,
    closest_node: closest,
    available: true,
  };
}

export function estimatePsiAtVelocity(db, cartridgeName, bulletWeightGr, barrelLengthIn, velocityFps, caseH2oGr = null) {
  const spec = getCartridgeSpec(db, cartridgeName);
  if (!hasPressureModel(spec)) throw new Error(`No pressure model for ${cartridgeName}`);
  const bLen = Math.max(6, Math.min(36, Number(barrelLengthIn)));
  const bWt = Math.max(20, Math.min(400, Number(bulletWeightGr)));
  const vRef = spec.ref_vel_24in_fps * (spec.ref_bullet_gr / bWt) ** 0.42 + barrelLengthAdjustFps(spec, bLen);
  const vol = caseVolumeFactor(spec, caseH2oGr);
  const v = Math.max(400, Number(velocityFps));
  return Math.trunc(pyRound(spec.ref_psi * (v / vRef) ** 2.35 * vol, -2));
}

function selectPicks(inLimit, dailyBandPct = [85, 90], huntingMaxPct = 95) {
  const lo = Number(dailyBandPct[0]);
  const hi = Number(dailyBandPct[1]);
  const dailyPool = inLimit.filter((r) => r.pct_of_limit <= huntingMaxPct);
  let daily = null;
  if (dailyPool.length) {
    const dist = (r) => {
      const p = r.pct_of_limit;
      return lo <= p && p <= hi ? 0 : Math.min(Math.abs(p - lo), Math.abs(p - hi));
    };
    daily = dailyPool.reduce((best, r) => {
      if (!best) return r;
      const d = dist(r) - dist(best);
      if (d < 0) return r;
      if (d === 0 && r.is_full_node && !best.is_full_node) return r;
      return best;
    }, null);
  }
  const huntPool = inLimit.filter((r) => r.pct_of_limit <= huntingMaxPct);
  const hunting = huntPool.length
    ? huntPool.reduce((best, r) => (r.target_fps_59f > best.target_fps_59f ? r : best))
    : null;
  const dIn = daily != null && lo <= daily.pct_of_limit && daily.pct_of_limit <= hi;
  return {
    daily_driver: daily,
    daily_in_band: dIn,
    daily_note:
      daily == null
        ? "No node falls under the Sports Car cap; no Daily Driver pick."
        : dIn
          ? ""
          : `No node falls inside ${lo}-${hi}% of limit; nearest is shown.`,
    hunting,
    hunting_note: hunting ? "" : `No node is at or below ${huntingMaxPct}% of the limit.`,
    daily_band_pct: [lo, hi],
    hunting_max_pct: huntingMaxPct,
  };
}

export function computeVelocityWindows(db, opts) {
  const {
    cartridge,
    bulletWeightGr,
    barrelLengthIn,
    barrelContour = "medium",
    caseH2oGr = null,
    maxPsi = null,
    dailyBandPct = [85, 90],
    huntingMaxPct = 95,
  } = opts;
  const spec = getCartridgeSpec(db, cartridge);
  const obt = computeObtNodes(db, spec.name, bulletWeightGr, barrelLengthIn);
  if (!hasPressureModel(spec)) {
    return {
      available: false,
      spec,
      obt,
      picks: {
        daily_driver: null,
        hunting: null,
        top_fuel: null,
        basic_note:
          "Sweet-spot velocity windows need a published reference load, which this cartridge doesn't have in our table. OBT barrel times still apply to your barrel length.",
      },
      targets: [],
      policy: "VELOCITY WINDOWS ONLY — no charge weights. Work up from published load data.",
    };
  }

  let limit = Number(spec.saami_max_psi);
  if (maxPsi && maxPsi > 0 && maxPsi < limit) limit = Number(maxPsi);
  const vscale = contourVelocityScale(barrelContour);
  const h2o = caseH2oGr && caseH2oGr > 5 ? caseH2oGr : spec.case_h2o_gr;
  const rows = [];
  for (const n of obt.nodes) {
    const vStd = n.target_fps * vscale;
    const psi = estimatePsiAtVelocity(db, spec.name, bulletWeightGr, barrelLengthIn, vStd, h2o);
    const pct = psi / limit;
    rows.push({
      node: n.node,
      is_full_node: n.is_full_node,
      time_ms: pyRound(n.time_ms * (CONTOUR_FACTORS[contourKey(barrelContour)] ?? 1), 4),
      target_fps: n.target_fps,
      target_fps_59f: Math.trunc(pyRound(vStd, 0)),
      window_low: Math.trunc(pyRound(vStd, 0) - 12),
      window_high: Math.trunc(pyRound(vStd, 0) + 12),
      window_fps: `${Math.trunc(pyRound(vStd, 0) - 12)} – ${Math.trunc(pyRound(vStd, 0) + 12)} fps`,
      est_psi: psi,
      pct_of_limit: pyRound(pct * 100, 1),
      over_limit: psi > limit,
      description: n.description,
    });
  }
  const ok = rows.filter((r) => !r.over_limit).sort((a, b) => b.target_fps_59f - a.target_fps_59f);
  const picks = selectPicks(
    rows.filter((r) => !r.over_limit),
    dailyBandPct,
    huntingMaxPct,
  );

  const topCands = rows
    .filter((r) => !r.over_limit && r.pct_of_limit > huntingMaxPct)
    .sort((a, b) => b.target_fps_59f - a.target_fps_59f);
  let topFuel = null;
  let topNote = "";
  if (topCands.length) {
    topFuel = {
      ...topCands[0],
      warning:
        "Top Fuel is an estimated velocity window close to the pressure limit. Pressure here is inferred from speed, not measured. Confirm with published load data, and let Nodie confirm Top Fuel only after you fire a charge that lands on this node. Stop at the first pressure sign.",
    };
    topNote =
      "Estimated window only. Loadie never names a charge for Top Fuel. Nodie shows Top Fuel only when a fired charge lands on that node and stays under the limit.";
  } else {
    topNote = `No sweet spot sits between the Sports Car cap (${huntingMaxPct}% of max) and the pressure limit.`;
  }

  return {
    available: true,
    spec,
    obt,
    picks: {
      ...picks,
      sports_car: picks.hunting,
      sports_car_note: picks.hunting_note,
      top_fuel: topFuel,
      top_fuel_note: topNote,
    },
    targets: rows,
    assumptions: {
      max_psi: Math.trunc(limit),
      contour_velocity_scale: pyRound(vscale, 4),
      case_h2o_gr: h2o || null,
    },
    policy:
      "VELOCITY WINDOWS ONLY — no charge weights. These speeds are estimates from Chris Long's OBT model and Nodie's pressure scaling. Work up from published load data.",
  };
}

export function coolingCadence(contour) {
  const key = contourKey(contour);
  const map = {
    sporter: {
      between: "Wait about 60–90 seconds between shots so the thin barrel does not heat-soak.",
      string: "After a 5-shot string, let the barrel cool 10–15 minutes before the next group.",
    },
    medium: {
      between: "Wait about 45–60 seconds between shots.",
      string: "After a 5-shot string, let the barrel cool 8–12 minutes.",
    },
    heavy: {
      between: "Wait about 30–45 seconds between shots.",
      string: "After an 8-shot string, let the barrel cool about 8 minutes.",
    },
    bull: {
      between: "A bull barrel holds heat; still wait about 30 seconds between shots.",
      string: "After a 10-shot string, let the barrel cool about 8–10 minutes.",
    },
    carbon: {
      between: "Carbon barrels can feel cool outside while the bore is hot. Wait 90+ seconds between shots.",
      string: "After a 5-shot string, give a carbon barrel a full 12–15 minutes.",
    },
  };
  return map[key] || map.medium;
}

export function targetSeatedMeasurement(landsMeasurement, jumpIn) {
  const lands = Number(landsMeasurement);
  const jump = Number(jumpIn);
  if (!Number.isFinite(lands) || !Number.isFinite(jump)) return null;
  return pyRound(lands - jump, 4);
}
