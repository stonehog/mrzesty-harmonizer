/** Cartridge lookup matching Nodie's engine.resolve_cartridge_entry / GRT parenthetical names. */

export const CUSTOM_PREFIX = "Other: ";

export function normCart(s) {
  return String(s || "").toLowerCase().replace(/[^a-z0-9]/g, "");
}

const STD_SUFFIX_RE = /[\s,;:\-–—]*(?:saami|c\.?\s*i\.?\s*p\.?)\s*$/i;
const PAREN_RE = /\(([^)]*)\)/g;

function stripStandardSuffix(text) {
  return String(text || "").trim().replace(STD_SUFFIX_RE, "").replace(/^[.\s-]+|[.\s-]+$/g, "");
}

export function cartridgeLookupCandidates(name) {
  let raw = String(name || "").trim();
  if (raw.startsWith(CUSTOM_PREFIX)) raw = raw.slice(CUSTOM_PREFIX.length).trim();
  if (!raw) return [];
  const out = [];

  function add(text) {
    const s = String(text || "").trim().replace(/\s+/g, " ");
    if (!s) return;
    const variants = [s, stripStandardSuffix(s)];
    const extra = [];
    for (const v of variants) {
      extra.push(v);
      extra.push(v.replace(/(\d)\s+mm\b/gi, "$1mm"));
      extra.push(v.replace(/(\d),(\d)/g, "$1.$2"));
    }
    for (let v of extra) {
      v = String(v || "").trim().replace(/\s+/g, " ").replace(/^[.\s-]+|[.\s-]+$/g, "");
      if (v && !out.includes(v)) out.push(v);
    }
  }

  add(raw);
  add(raw.replace(PAREN_RE, " "));
  PAREN_RE.lastIndex = 0;
  let m;
  const innerRe = /\(([^)]*)\)/g;
  while ((m = innerRe.exec(raw))) {
    add(m[1]);
    for (const part of m[1].split(/(?<!\d),(?!\d)|[;/]/)) add(part);
  }
  return out;
}

export function buildCartridgeDb(tableJson, originalsJson) {
  const db = {};
  for (const [k, spec] of Object.entries(originalsJson || {})) {
    db[k] = { ...spec, name: spec.name || k };
  }
  for (const e of tableJson.cartridges || []) {
    if (db[e.name]) continue;
    db[e.name] = { ...e, calibrated: false };
  }
  return db;
}

function exactHits(db, want) {
  if (!want) return [];
  const hits = [];
  const seen = new Set();
  for (const spec of Object.values(db)) {
    const names = new Set([normCart(spec.name), normCart(spec.label)]);
    for (const a of spec.aliases || []) names.add(normCart(a));
    if (names.has(want) && !seen.has(spec.name)) {
      seen.add(spec.name);
      hits.push(spec);
    }
  }
  return hits;
}

export function resolveCartridge(db, name) {
  const raw = String(name || "").trim();
  if (!raw) return null;
  if (db[raw]) return db[raw];
  const stripped = raw.startsWith(CUSTOM_PREFIX) ? raw.slice(CUSTOM_PREFIX.length) : raw;
  const hits = exactHits(db, normCart(stripped));
  if (hits.length === 1) return hits[0];
  const candidates = cartridgeLookupCandidates(stripped);
  if (!candidates.length) return null;
  const primaryHits = [];
  const primaryText = stripped.replace(/\(([^)]*)\)/g, " ");
  for (const cand of cartridgeLookupCandidates(primaryText).concat([primaryText])) {
    const found = exactHits(db, normCart(cand));
    if (found.length === 1 && !primaryHits.includes(found[0])) primaryHits.push(found[0]);
    else if (found.length > 1) return null;
  }
  if (primaryHits.length === 1) return primaryHits[0];
  if (primaryHits.length > 1) return null;
  const aliasHits = [];
  for (const cand of candidates) {
    const found = exactHits(db, normCart(cand));
    if (found.length > 1) return null;
    if (found.length === 1 && !aliasHits.includes(found[0])) aliasHits.push(found[0]);
  }
  if (aliasHits.length === 1) return aliasHits[0];
  return null;
}

export function cartridgesEquivalent(db, a, b) {
  const left = String(a || "").trim();
  const right = String(b || "").trim();
  if (!left || !right || left === "—" || right === "—") return false;
  if (normCart(left) === normCart(right)) return true;
  const ra = resolveCartridge(db, left);
  const rb = resolveCartridge(db, right);
  if (ra && rb) return ra.name === rb.name;
  const namesOf = (spec) =>
    new Set([normCart(spec.name), normCart(spec.label), ...(spec.aliases || []).map(normCart)].filter(Boolean));
  if (ra && !rb) {
    const names = namesOf(ra);
    return cartridgeLookupCandidates(right).some((c) => names.has(normCart(c)));
  }
  if (rb && !ra) {
    const names = namesOf(rb);
    return cartridgeLookupCandidates(left).some((c) => names.has(normCart(c)));
  }
  const leftCands = new Set(cartridgeLookupCandidates(left).map(normCart));
  return cartridgeLookupCandidates(right).some((c) => leftCands.has(normCart(c)));
}

export function cartridgeMismatchWarning(db, importedName, sessionName) {
  const imported = String(importedName || "").trim();
  const session = String(sessionName || "").trim();
  if (!imported || imported === "—" || !session) return null;
  if (cartridgesEquivalent(db, imported, session)) return null;
  const importedResolved = resolveCartridge(db, imported);
  const sessionResolved = resolveCartridge(db, session);
  const importedLabel = (importedResolved && importedResolved.name) || imported;
  const sessionLabel = (sessionResolved && sessionResolved.name) || session;
  return {
    imported: importedLabel,
    session: sessionLabel,
    message: `Different cartridge: ${importedLabel} (Step 1 is ${sessionLabel})`,
  };
}

export function getCartridgeSpec(db, name) {
  const raw = String(name || "").trim();
  if (db[raw]) return db[raw];
  const resolved = resolveCartridge(db, raw);
  if (resolved) return resolved;
  const label = (raw.startsWith(CUSTOM_PREFIX) ? raw.slice(CUSTOM_PREFIX.length) : raw).slice(0, 60).trim();
  if (!label) throw new Error("Please type a cartridge name.");
  return {
    name: CUSTOM_PREFIX + label,
    label: label + " (not in our table)",
    status: "custom",
    standard: null,
    aliases: [],
    saami_max_psi: null,
    bullet_dia_in: null,
    case_h2o_gr: null,
    case_vol_cm3: null,
    coal_in: null,
    case_len_in: null,
    default_barrel_in: 24.0,
    saami_test_barrel_in: null,
    default_bullet_gr: null,
    common_bullets_gr: [],
    ref_bullet_gr: null,
    ref_vel_24in_fps: null,
    ref_psi: null,
    fps_per_inch: null,
    candidate_powders: [],
    calibrated: false,
    source_note: "Not in our cartridge table (wildcat or unlisted). Velocity windows need a published reference load.",
  };
}

export function hasPressureModel(spec) {
  return (spec.status || "full") === "full" && spec.ref_vel_24in_fps != null;
}

export function searchCartridges(db, query, limit = 12) {
  const q = String(query || "").trim();
  const entries = Object.values(db);
  const rank = (s) => (s.calibrated ? 0 : s.status === "full" ? 1 : 2);
  if (!q) {
    return entries
      .filter((s) => s.calibrated || s.status === "full")
      .sort((a, b) => rank(a) - rank(b) || a.label.localeCompare(b.label))
      .slice(0, 40);
  }
  const nq = normCart(q);
  const scored = [];
  for (const spec of entries) {
    const hay = [spec.name, spec.label, ...(spec.aliases || [])];
    let best = 99;
    for (const h of hay) {
      const nh = normCart(h);
      if (!nh) continue;
      if (nh === nq) best = Math.min(best, 0);
      else if (nh.startsWith(nq)) best = Math.min(best, 1);
      else if (nh.includes(nq)) best = Math.min(best, 2);
    }
    if (best < 99) scored.push({ spec, best });
  }
  scored.sort((a, b) => a.best - b.best || rank(a.spec) - rank(b.spec) || a.spec.label.localeCompare(b.spec.label));
  return scored.slice(0, limit).map((x) => x.spec);
}

export function cartridgeCount(db) {
  return Object.keys(db).length;
}
