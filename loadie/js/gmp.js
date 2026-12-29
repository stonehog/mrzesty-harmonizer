/**
 * Read GRT/GMP .grtload files and GMP simulation-result JSON/XML.
 * Format reader only — no GMP solver code. Modeled numbers are display-only.
 */

import { child, children, decodeUri, localName, parseXml, walk } from "./xml.js?v=ldrev20261229";

export const GRAINS_TO_KG = 0.00006479891;
export const GRAMS_TO_GRAINS = 15.4323584;
export const MPS_TO_FPS = 1.0 / 0.3048;
export const BAR_TO_PSI = 14.5037738;
export const MM_TO_IN = 1.0 / 25.4;
export const M_TO_IN = 1000.0 / 25.4;
export const CM3_TO_H2O_GR = 15.40135474;
export const M3_TO_CM3 = 1.0e6;
export const KG_TO_G = 1000.0;

const KNOWN_UNITS = {
  bar: "bar",
  psi: "psi",
  "m/s": "m/s",
  "ft/s": "ft/s",
  fps: "fps",
  gr: "gr",
  grain: "gr",
  grains: "gr",
  g: "g",
  ms: "ms",
  "%": "%",
};
const NO_VALUE = new Set(["", "-", "—", "–", "invalid", "n/a", "na", "none", "null"]);

export function detectKind(text, filename = "") {
  const raw = String(text || "");
  const low = raw.toLowerCase();
  if (low.includes("<gordonsreloadingtool")) {
    return low.includes("<innerballistikinput") ? "grtload" : "gmp_results";
  }
  const stripped = raw.trim();
  if (stripped.startsWith("{") || stripped.startsWith("[")) {
    try {
      const obj = JSON.parse(raw);
      if (looksLikeGmpJson(obj)) return "gmp_results";
    } catch {
      return null;
    }
  }
  const ext = String(filename || "").toLowerCase();
  if (ext.endsWith(".grtload") && low.includes("<gordonsreloadingtool")) {
    return low.includes("<innerballistikinput") ? "grtload" : "gmp_results";
  }
  return null;
}

function looksLikeGmpJson(obj) {
  if (Array.isArray(obj)) {
    return obj.length && obj.every((x) => x && typeof x === "object") && obj.some((x) => x.results || x.charge || x.PeakPressure);
  }
  if (!obj || typeof obj !== "object") return false;
  if (obj.InnerBallistikInput) return false;
  if (obj.ladder || obj.results) return true;
  if (obj.caliber && (obj.gun || obj.projectile || obj.propellant)) return true;
  if (obj.PeakPressure || obj.BulletLeadTime) return true;
  return false;
}

export function parseUnitString(text) {
  const raw = text == null ? "" : String(text).trim();
  if (NO_VALUE.has(raw.toLowerCase())) return { raw, value: null, unit: null, missing: true };
  const m = raw.match(/^([+-]?(?:\d+(?:\.\d*)?|\.\d+))\s*(.*)$/);
  if (!m) return { raw, value: null, unit: null, missing: false, label: raw };
  const num = Number(m[1]);
  const unitRaw = (m[2] || "").trim();
  if (!unitRaw) return { raw, value: num, unit: null, missing: false };
  const key = unitRaw.toLowerCase().replace(/\s+/g, "");
  if (!KNOWN_UNITS[key]) {
    throw new Error(`GMP result unit '${unitRaw}' is not supported (bar, psi, m/s, ft/s, fps, gr, grain, g, ms, %). Value was '${raw}'.`);
  }
  return { raw, value: num, unit: KNOWN_UNITS[key], missing: false };
}

function toGrains(parsed) {
  if (parsed.missing || parsed.value == null) return null;
  if (parsed.unit == null || parsed.unit === "gr") return Math.round(parsed.value * 100) / 100;
  if (parsed.unit === "g") return Math.round(parsed.value * GRAMS_TO_GRAINS * 100) / 100;
  throw new Error(`Charge unit '${parsed.unit}' is not grains or grams.`);
}
function toPsi(parsed) {
  if (parsed.missing || parsed.value == null) return null;
  if (parsed.unit == null || parsed.unit === "psi") return parsed.value;
  if (parsed.unit === "bar") return parsed.value * BAR_TO_PSI;
  throw new Error(`Pressure unit '${parsed.unit}' is not bar or psi.`);
}
function toFps(parsed) {
  if (parsed.missing || parsed.value == null) return null;
  if (parsed.unit == null || parsed.unit === "fps" || parsed.unit === "ft/s") return parsed.value;
  if (parsed.unit === "m/s") return parsed.value * MPS_TO_FPS;
  throw new Error(`Velocity unit '${parsed.unit}' is not m/s, ft/s or fps.`);
}
function toMs(parsed) {
  if (parsed.missing || parsed.value == null) return null;
  if (parsed.unit != null && parsed.unit !== "ms") throw new Error(`Time unit '${parsed.unit}' is not ms.`);
  return parsed.value;
}
function toPct(parsed) {
  if (parsed.missing || parsed.value == null) return null;
  if (parsed.unit != null && parsed.unit !== "%") throw new Error(`Ratio unit '${parsed.unit}' is not %.`);
  return parsed.value;
}

function inputsOf(section) {
  const out = {};
  if (!section) return out;
  walk(section, (el) => {
    if (localName(el.tag).toLowerCase() !== "input") return;
    const name = el.attrs.name;
    if (!name) return;
    out[name] = {
      value: decodeUri(el.attrs.value || ""),
      unit: String(el.attrs.unit || "").trim(),
      method: String(el.attrs.method || el.attrs.descr || "").trim(),
    };
  });
  return out;
}
function numField(fields, name) {
  const rec = fields[name];
  if (!rec) return null;
  const s = String(rec.value || "").trim().replace(",", ".");
  if (!s) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}
function txtField(fields, name) {
  return String((fields[name] || {}).value || "").trim();
}

function parseMeasurement(meas, fallbackIndex, filename) {
  const index = Number(meas.attrs.index || fallbackIndex) || fallbackIndex;
  const title = decodeUri(meas.attrs.title || "") || `Measurement ${index}`;
  const shots = [];
  for (const chg of children(meas, "charge")) {
    let chargeGr = null;
    const rawKg = String(chg.attrs.value || "").trim();
    if (rawKg) {
      const kg = Number(rawKg);
      if (Number.isFinite(kg)) chargeGr = Math.round((kg / GRAINS_TO_KG) * 100) / 100;
    }
    for (const shot of children(chg, "shot")) {
      const mps = Number(shot.attrs.velocity);
      if (!Number.isFinite(mps) || mps <= 0) continue;
      shots.push({
        velocity_fps: mps * MPS_TO_FPS,
        velocity_mps: mps,
        charge_gr: chargeGr,
      });
    }
  }
  return { index, title, shots, filename };
}

export function parseGrtload(text, filename = "upload.grtload") {
  const root = parseXml(text);
  if (localName(root.tag) !== "GordonsReloadingTool") {
    throw new Error(`'${filename}' is not a GRT/GMP load file.`);
  }
  const inner = child(root, "InnerBallistikInput");
  if (!inner) {
    throw new Error(`'${filename}' looks like a GMP results file, not a .grtload.`);
  }
  const cal = inputsOf(child(inner, "caliber"));
  const gun = inputsOf(child(inner, "gun"));
  const proj = inputsOf(child(inner, "projectile"));
  const prop = inputsOf(child(inner, "propellant"));

  const cartridgeName = txtField(cal, "CaliberName");
  const casevol = numField(cal, "casevol");
  const casevolUnit = ((cal.casevol || {}).unit || "cm3").toLowerCase();
  let caseVolCm3 = null;
  let caseH2o = null;
  if (casevol != null) {
    caseVolCm3 = casevolUnit === "m3" || casevolUnit === "m³" ? casevol * M3_TO_CM3 : casevol;
    caseH2o = Math.round(caseVolCm3 * CM3_TO_H2O_GR * 100) / 100;
  }
  const pmax = numField(cal, "pMaxZul");
  const pmaxUnit = ((cal.pMaxZul || {}).unit || "bar").toLowerCase();
  let pmaxPsi = null;
  let pmaxBar = null;
  if (pmax != null) {
    if (pmaxUnit === "psi") {
      pmaxPsi = pmax;
      pmaxBar = pmax / BAR_TO_PSI;
    } else {
      pmaxBar = pmax;
      pmaxPsi = pmax * BAR_TO_PSI;
    }
  }
  const barrelMm = numField(gun, "xe");
  const twistMm = numField(gun, "twistlen");
  let twist = null;
  if (twistMm && twistMm > 0) {
    const twistIn = twistMm * MM_TO_IN;
    twist = `1:${twistIn.toFixed(2)}`.replace(/0+$/, "").replace(/\.$/, "");
  }
  const bulletG = numField(proj, "mp");
  const powder = [txtField(prop, "mname"), txtField(prop, "pname")].filter(Boolean).join(" ").trim();
  const titleEl = child(inner, "title");
  const title = decodeUri(((titleEl && titleEl.text) || "").trim()) || filename;
  const chargeGr = chargeFromPropellant(prop) ?? chargeFromMeasurements(inner);
  const density = densityFromPropellant(prop);
  const fillPct = estimateCaseFillPct(chargeGr, density, caseVolCm3);
  const appendix = child(inner, "appendix") || child(inner, "Appendix");
  const measurements = [];
  if (appendix) {
    const measNodes = children(appendix, "Measurement").concat(children(appendix, "measurements"));
    measNodes.forEach((meas, i) => measurements.push(parseMeasurement(meas, i + 1, filename)));
  }
  const shots = measurements.flatMap((m) => m.shots);
  const notes = [];
  const oalMm = numField(cal, "oal");
  if (oalMm) {
    notes.push(
      `Cartridge spec OAL in the GRT file is ${(oalMm * MM_TO_IN).toFixed(3)} in. That is the cartridge length, not your loaded COAL, so it was not copied into a seating field.`,
    );
  }
  return {
    kind: "grtload",
    filename,
    meta: {
      source: "grtload",
      filename,
      cartridge_name: cartridgeName,
      case_h2o_gr: caseH2o,
      case_vol_cm3: caseVolCm3 == null ? null : Math.round(caseVolCm3 * 10000) / 10000,
      max_pressure_psi: pmaxPsi == null ? null : Math.round(pmaxPsi),
      max_pressure_bar: pmaxBar,
      rifle_name: txtField(gun, "GunName"),
      barrel_length_in: barrelMm ? Math.round(barrelMm * MM_TO_IN * 100) / 100 : null,
      twist,
      bullet_name: txtField(proj, "ProjectileName"),
      bullet_weight_gr: bulletG ? Math.round(bulletG * GRAMS_TO_GRAINS * 10) / 10 : null,
      powder_name: powder,
      powder_lot: txtField(prop, "lotid"),
      title,
      charge_gr: chargeGr,
      powder_density: density,
      case_fill_pct: fillPct,
      notes,
    },
    measurements,
    shots,
  };
}

function massToGrains(value, unit) {
  if (value == null || !Number.isFinite(value)) return null;
  const u = String(unit || "").trim().toLowerCase();
  if (u === "kg") return Math.round((value / GRAINS_TO_KG) * 100) / 100;
  if (u === "g") return Math.round(value * GRAMS_TO_GRAINS * 100) / 100;
  if (u === "gr" || u === "grain" || u === "grains") return Math.round(value * 100) / 100;
  if (!u) {
    if (value > 0 && value < 0.05) return Math.round((value / GRAINS_TO_KG) * 100) / 100;
    if (value >= 0.05 && value < 8) return Math.round(value * GRAMS_TO_GRAINS * 100) / 100;
    return Math.round(value * 100) / 100;
  }
  return null;
}

function chargeFromPropellant(fields) {
  for (const key of ["mc", "charge", "menge", "mprop", "weight", "mass", "Charge"]) {
    const rec = fields[key];
    if (!rec) continue;
    const n = numField(fields, key);
    const gr = massToGrains(n, rec.unit);
    if (gr != null) return gr;
  }
  return null;
}

function chargeFromMeasurements(inner) {
  const appendix = child(inner, "appendix");
  if (!appendix) return null;
  for (const meas of children(appendix, "Measurement")) {
    for (const chg of children(meas, "charge")) {
      const rawKg = String(chg.attrs.value || "").trim();
      if (!rawKg) continue;
      const kg = Number(rawKg);
      if (Number.isFinite(kg) && kg > 0) return Math.round((kg / GRAINS_TO_KG) * 100) / 100;
    }
  }
  return null;
}

function densityFromPropellant(fields) {
  for (const key of ["pcd", "rho", "density", "bulkdensity", "bulkDensity", "schuettdichte"]) {
    const rec = fields[key];
    if (!rec) continue;
    const n = numField(fields, key);
    if (n == null) continue;
    const u = String(rec.unit || "").toLowerCase().replace("³", "3");
    if (u.includes("kg")) return n / 1000;
    return n;
  }
  return null;
}

export function estimateCaseFillPct(chargeGr, densityGcm3, caseVolCm3) {
  if (!(chargeGr > 0) || !(densityGcm3 > 0) || !(caseVolCm3 > 0)) return null;
  const powderCm3 = (chargeGr / GRAMS_TO_GRAINS) / densityGcm3;
  return Math.round((1000 * powderCm3) / caseVolCm3) / 10;
}

export function comparisonCardCartridge(card) {
  const metaName = card && card.meta && card.meta.cartridge_name;
  const rowName = card && card.rows && card.rows[0] && card.rows[0].cartridge;
  const raw = String(metaName || rowName || "").trim();
  return raw === "—" ? "" : raw;
}

export function removeComparisonCard(cards, filename) {
  return (cards || []).filter((g) => g.filename !== filename);
}

export function clearComparisonCards() {
  return [];
}

export function grtloadComparisonCard(parsed) {
  const meta = parsed.meta || {};
  const charge = meta.charge_gr ?? (parsed.shots[0] && parsed.shots[0].charge_gr) ?? null;
  return {
    filename: parsed.filename,
    title: meta.title || parsed.filename,
    powder_name: meta.powder_name || "—",
    source: "grt_input",
    label: "GRT input",
    overall: "unknown",
    meta,
    rows: [
      {
        charge_gr: charge,
        burn_ratio_pct: null,
        load_ratio_pct: meta.case_fill_pct,
        peak_psi: null,
        pct_of_max: null,
        cartridge: meta.cartridge_name || "—",
        bullet: [meta.bullet_name, meta.bullet_weight_gr ? `${meta.bullet_weight_gr} gr` : ""].filter(Boolean).join(" ") || "—",
        burn_badge: "unknown",
        fill_badge: meta.case_fill_pct == null ? "unknown" : "unknown",
        pressure_badge: "unknown",
        overall: "unknown",
        label: "GRT input",
      },
    ],
  };
}

function jsonValueText(item) {
  if (item == null) return "";
  if (typeof item !== "object") return String(item);
  const val = item.value;
  const unit = item.unit;
  if (val == null) return "";
  if (unit && String(unit).trim() && !String(val).includes(String(unit).trim())) return `${val} ${unit}`.trim();
  return String(val);
}

function resultMapFromJson(results) {
  if (!results) return {};
  if (Array.isArray(results)) {
    const out = {};
    for (const item of results) if (item && item.name) out[item.name] = jsonValueText(item);
    return out;
  }
  if (typeof results === "object") {
    if (Array.isArray(results.value)) {
      const out = {};
      for (const item of results.value) if (item && item.name) out[item.name] = jsonValueText(item);
      return out;
    }
    return { ...results };
  }
  return {};
}

function fieldText(results, name) {
  const v = results[name];
  if (v && typeof v === "object") return jsonValueText(v);
  return v;
}

function normalizeResultRow(chargeRaw, results, messages) {
  const chargeParsed = parseUnitString(typeof chargeRaw === "object" ? jsonValueText(chargeRaw) : chargeRaw);
  let chargeGr;
  if (chargeParsed.value != null && chargeParsed.unit == null && !chargeParsed.missing) chargeGr = Math.round(chargeParsed.value * 100) / 100;
  else chargeGr = toGrains(chargeParsed);

  const peak = parseUnitString(fieldText(results, "PeakPressure"));
  const mv = parseUnitString(fieldText(results, "MuzzleVelocity"));
  const load = parseUnitString(fieldText(results, "LoadRatio"));
  const burn = parseUnitString(fieldText(results, "BurnRatio"));
  const peakPsi = toPsi(peak);
  const fps = toFps(mv);
  return {
    charge_gr: chargeGr,
    peak_psi: peakPsi == null ? null : Math.round(peakPsi),
    muzzle_fps: fps == null ? null : Math.round(fps * 10) / 10,
    load_ratio_pct: toPct(load),
    burn_ratio_pct: toPct(burn),
    obt_node: fieldText(results, "OptimalBarrelTimeNode") || null,
    messages: messages || [],
    label: "GMP modeled",
  };
}

function siMeta(obj) {
  const cal = obj.caliber || obj.caliberspec || {};
  const gun = obj.gun || {};
  const proj = obj.projectile || {};
  const prop = obj.propellant || {};
  const g = (d, ...names) => {
    for (const n of names) {
      if (d[n] != null && d[n] !== "") return d[n];
      for (const [k, v] of Object.entries(d)) if (k.toLowerCase() === n.toLowerCase() && v != null && v !== "") return v;
    }
    return null;
  };
  const fnum = (v) => {
    if (v == null || v === "") return null;
    const n = Number(String(decodeUri(String(v))).replace(",", "."));
    return Number.isFinite(n) ? n : null;
  };
  const name = g(cal, "CaliberName", "name");
  const casevol = fnum(g(cal, "casevol"));
  const mp = fnum(g(proj, "mp"));
  const xe = fnum(g(gun, "xe"));
  const powder = g(prop, "pname", "mname", "name");
  return {
    cartridge_name: typeof name === "string" ? decodeUri(name) : "",
    case_h2o_gr: casevol == null ? null : Math.round(casevol * M3_TO_CM3 * CM3_TO_H2O_GR * 100) / 100,
    max_pressure_psi: fnum(g(cal, "pMaxZul")) == null ? null : Math.round(fnum(g(cal, "pMaxZul")) * BAR_TO_PSI),
    barrel_length_in: xe == null ? null : Math.round(xe * M_TO_IN * 100) / 100,
    bullet_weight_gr: mp == null ? null : Math.round(mp * KG_TO_G * GRAMS_TO_GRAINS * 10) / 10,
    bullet_name: decodeUri(String(g(proj, "ProjectileName", "name") || "")),
    powder_name: typeof powder === "string" ? decodeUri(powder) : "",
    rifle_name: decodeUri(String(g(gun, "GunName") || "")),
  };
}

function rowsFromJson(obj) {
  let items = [];
  let meta = {};
  if (Array.isArray(obj)) items = obj.filter((x) => x && typeof x === "object");
  else if (obj && typeof obj === "object") {
    meta = siMeta(obj);
    if (Array.isArray(obj.ladder) && obj.ladder.length) items = obj.ladder.filter((x) => x && typeof x === "object");
    else items = [obj];
  }
  const rows = [];
  for (const it of items) {
    const results = resultMapFromJson(it.results);
    for (const k of ["charge", "PeakPressure", "MuzzleVelocity", "LoadRatio", "BurnRatio", "OptimalBarrelTimeNode"]) {
      if (results[k] == null && it[k] != null && k !== "results") results[k] = it[k];
    }
    rows.push(normalizeResultRow(results.charge ?? it.charge, results, []));
  }
  return { rows, meta };
}

function xmlSectionMap(el) {
  const out = {};
  if (!el) return out;
  Object.assign(out, Object.fromEntries(Object.entries(inputsOf(el)).map(([k, v]) => [k, v.value])));
  for (const c of el.children || []) {
    if (localName(c.tag).toLowerCase() === "input") continue;
    if (c.attrs.name && c.attrs.value != null) out[c.attrs.name] = decodeUri(c.attrs.value);
    else if ((c.text || "").trim()) out[localName(c.tag)] = decodeUri(c.text.trim());
    else if (c.attrs.value != null) out[localName(c.tag)] = decodeUri(c.attrs.value);
  }
  return out;
}

function xmlResultsMap(el) {
  const out = {};
  if (!el) return out;
  walk(el, (c) => {
    if (c === el) return;
    const name = c.attrs.name || (!["value", "results", "result"].includes(localName(c.tag).toLowerCase()) ? localName(c.tag) : null);
    if (!name) return;
    if (c.attrs.value != null) {
      const unit = c.attrs.unit || "";
      out[name] = unit ? `${c.attrs.value} ${unit}`.trim() : String(c.attrs.value);
    } else if ((c.text || "").trim()) out[name] = c.text.trim();
  });
  return out;
}

function rowsFromXml(text, filename) {
  const root = parseXml(text);
  if (child(root, "InnerBallistikInput")) {
    throw new Error(`'${filename}' is a .grtload, not a GMP simulation-results export.`);
  }
  const mapping = {
    caliber: xmlSectionMap(child(root, "caliber") || child(root, "caliberspec")),
    gun: xmlSectionMap(child(root, "gun")),
    projectile: xmlSectionMap(child(root, "projectile")),
    propellant: xmlSectionMap(child(root, "propellant")),
  };
  const meta = siMeta(mapping);
  const ladders = children(root, "ladder");
  const items = ladders.length ? ladders : [root];
  const rows = [];
  for (const el of items) {
    const resultsEl = child(el, "results") || el;
    const results = xmlResultsMap(resultsEl);
    let chargeRaw = results.charge || el.attrs.charge;
    const chgEl = child(el, "charge");
    if (chargeRaw == null && chgEl) {
      chargeRaw = chgEl.attrs.value || (chgEl.text || "").trim();
      if (chgEl.attrs.unit && chargeRaw && !String(chargeRaw).includes(chgEl.attrs.unit)) chargeRaw = `${chargeRaw} ${chgEl.attrs.unit}`;
    }
    rows.push(normalizeResultRow(chargeRaw, results, []));
  }
  return { rows, meta };
}

export function parseGmpResults(text, filename = "results.json") {
  const kind = detectKind(text, filename);
  if (kind === "grtload") throw new Error(`'${filename}' is a .grtload, not a GMP simulation-results export.`);
  const stripped = String(text || "").trim();
  let parsed;
  if (stripped.startsWith("{") || stripped.startsWith("[")) parsed = rowsFromJson(JSON.parse(text));
  else if (stripped.toLowerCase().includes("<gordonsreloadingtool") || stripped.startsWith("<")) parsed = rowsFromXml(text, filename);
  else throw new Error(`'${filename}' is not a GMP JSON or XML simulation-results export.`);
  if (!parsed.rows.length) throw new Error(`No simulation result rows found in '${filename}'.`);
  return { kind: "gmp_results", filename, rows: parsed.rows, meta: parsed.meta };
}

function band(value, passLo, passHi, margLo, margHi) {
  if (value == null || !Number.isFinite(value)) return "unknown";
  if (value >= passLo && value <= passHi) return "pass";
  if (value >= margLo && value <= margHi) return "marginal";
  return "fail";
}

export function scoreGmpRow(row, maxPsi) {
  const burn = row.burn_ratio_pct;
  const fill = row.load_ratio_pct;
  const pct = row.peak_psi != null && maxPsi ? (100 * row.peak_psi) / maxPsi : null;
  const burnBadge = band(burn, 95, 100, 90, 100);
  const fillBadge = band(fill, 90, 100, 85, 105);
  let pressureBadge = "unknown";
  if (pct != null) {
    if (pct > 100) pressureBadge = "fail";
    else if (pct >= 95) pressureBadge = "marginal";
    else pressureBadge = "pass";
  }
  const badges = [burnBadge, fillBadge, pressureBadge];
  let overall = "pass";
  if (badges.includes("fail")) overall = "fail";
  else if (badges.includes("marginal") || badges.includes("unknown")) overall = "marginal";
  return {
    ...row,
    pct_of_max: pct == null ? null : Math.round(pct * 10) / 10,
    burn_badge: burnBadge,
    fill_badge: fillBadge,
    pressure_badge: pressureBadge,
    overall,
    display_only: true,
    label: "GMP modeled — display only",
  };
}

export function scorePowderFile(parsed, maxPsi) {
  const rows = (parsed.rows || []).map((r) => scoreGmpRow(r, maxPsi));
  const rank = { pass: 0, marginal: 1, fail: 2, unknown: 3 };
  const best = rows.slice().sort((a, b) => rank[a.overall] - rank[b.overall] || (b.burn_ratio_pct || 0) - (a.burn_ratio_pct || 0))[0] || null;
  const overall = rows.some((r) => r.overall === "pass")
    ? "pass"
    : rows.some((r) => r.overall === "marginal")
      ? "marginal"
      : "fail";
  return {
    filename: parsed.filename,
    powder_name: (parsed.meta && parsed.meta.powder_name) || parsed.filename,
    meta: parsed.meta || {},
    rows,
    best,
    overall,
    label: "GMP modeled — display only",
  };
}

export function applyGrtloadMeta(session, meta) {
  if (!meta) return session;
  const out = { ...session };
  const empty = (k) => out[k] == null || String(out[k]).trim() === "";
  if (empty("cartridge") && meta.cartridge_name) out.cartridge = meta.cartridge_name;
  if (empty("bulletWeight") && meta.bullet_weight_gr) out.bulletWeight = meta.bullet_weight_gr;
  if (empty("barrelLength") && meta.barrel_length_in) out.barrelLength = meta.barrel_length_in;
  if (empty("powder") && meta.powder_name) out.powder = meta.powder_name;
  if (empty("bulletName") && meta.bullet_name) out.bulletName = meta.bullet_name;
  if (empty("rifleName") && meta.rifle_name) out.rifleName = meta.rifle_name;
  if (empty("twist") && meta.twist) out.twist = meta.twist;
  if (empty("h2o") && meta.case_h2o_gr) out.h2o = meta.case_h2o_gr;
  return out;
}
