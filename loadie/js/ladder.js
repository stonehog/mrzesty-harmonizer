/**
 * Bench/range ladder from the shooter's own start, max, and increment,
 * or from charges already present in an imported GMP / .grtload file.
 * Never invents a charge that the shooter (or their imported file) did not supply.
 */

export function roundCharge(gr) {
  return Math.round(Number(gr) * 100) / 100;
}

export function buildLadderFromUser({ startCharge, maxCharge, increment, shotsPerCharge = 1 }) {
  const start = Number(startCharge);
  const max = Number(maxCharge);
  const step = Number(increment);
  const per = Math.max(1, Math.trunc(Number(shotsPerCharge) || 1));
  if (![start, max, step].every((n) => Number.isFinite(n))) {
    throw new Error("Enter your published start charge, max charge, and increment.");
  }
  if (step <= 0) throw new Error("Increment must be greater than zero.");
  if (max < start) throw new Error("Max charge must be at least the start charge.");
  const charges = [];
  const nSteps = Math.floor((max - start) / step + 1e-9) + 1;
  if (nSteps > 80) throw new Error("That ladder is too long. Use a larger increment or a shorter span.");
  for (let i = 0; i < nSteps; i++) {
    const c = roundCharge(start + i * step);
    if (c - max > 1e-9) break;
    charges.push(c);
  }
  if (!charges.length) throw new Error("No ladder steps could be built from those numbers.");
  if (Math.abs(charges[charges.length - 1] - roundCharge(max)) > 1e-9 && charges[charges.length - 1] < max) {
    // Do not invent a max step that the increment does not land on.
  }
  return expandShots(charges, per, "user");
}

export function buildLadderFromImportedCharges(charges, shotsPerCharge = 1) {
  const uniq = [];
  for (const c of charges || []) {
    if (c == null || !Number.isFinite(Number(c))) continue;
    const v = roundCharge(c);
    if (!uniq.some((x) => Math.abs(x - v) < 1e-9)) uniq.push(v);
  }
  uniq.sort((a, b) => a - b);
  if (!uniq.length) throw new Error("The imported file has no charge weights to place on the sheet.");
  return expandShots(uniq, Math.max(1, Math.trunc(Number(shotsPerCharge) || 1)), "imported");
}

function expandShots(charges, per, source) {
  const shots = [];
  let n = 1;
  for (const charge of charges) {
    for (let k = 0; k < per; k++) {
      shots.push({
        shot_num: n++,
        charge_gr: charge,
        target_dot: 1,
        velocity_fps: null,
        pressure_flat_primer: false,
        pressure_ejector: false,
        pressure_bolt: false,
        notes: "",
        x_in: null,
        y_in: null,
        plotted: false,
      });
    }
  }
  return {
    source,
    charges,
    shots_per_charge: per,
    shots,
    invented: false,
  };
}

export function ladderUsesOnlyAllowedCharges(ladder, allowed) {
  const allow = new Set((allowed || []).map((c) => roundCharge(c).toFixed(2)));
  return (ladder.shots || []).every((s) => allow.has(roundCharge(s.charge_gr).toFixed(2)));
}

export function userLadderCharges(start, max, increment) {
  return buildLadderFromUser({ startCharge: start, maxCharge: max, increment, shotsPerCharge: 1 }).charges;
}

/** Assign Dot # from unique charges already on the sheet. Never invents a charge. */
export function assignDotsFromCharges(shots, { mode = "single", dotCount = 1 } = {}) {
  const list = shots || [];
  if (mode !== "multi") {
    for (const s of list) s.target_dot = 1;
    return list;
  }
  // dotCount is the printable dots-per-sheet; numbering stays continuous across sheets.
  void dotCount;
  const charges = [];
  for (const s of list) {
    if (s.charge_gr == null || !Number.isFinite(Number(s.charge_gr))) continue;
    const key = roundCharge(s.charge_gr).toFixed(2);
    if (!charges.includes(key)) charges.push(key);
  }
  for (const s of list) {
    if (s.charge_gr == null || !Number.isFinite(Number(s.charge_gr))) {
      s.target_dot = 1;
      continue;
    }
    const idx = charges.indexOf(roundCharge(s.charge_gr).toFixed(2));
    // Continuous numbering across printable sheets. Pagination happens at print time.
    s.target_dot = idx + 1;
  }
  return list;
}

/** Unique charges already on the sheet, in ladder order. Never invents a charge. */
export function uniqueSheetCharges(shots) {
  const charges = [];
  for (const s of shots || []) {
    if (s.charge_gr == null || !Number.isFinite(Number(s.charge_gr))) continue;
    const key = roundCharge(s.charge_gr).toFixed(2);
    if (!charges.includes(key)) charges.push(key);
  }
  return charges;
}

export function maxAssignedDot(shots) {
  let max = 1;
  for (const s of shots || []) {
    const d = Math.trunc(Number(s.target_dot) || 1);
    if (d > max) max = d;
  }
  return max;
}
