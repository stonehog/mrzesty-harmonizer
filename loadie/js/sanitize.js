/** HTML escaping and session type checks for Loadie restore/import. */

import { canonicalContourLabel } from "./engine.js?v=ldrev20261229";

const BLOCKED_KEYS = new Set(["__proto__", "constructor", "prototype"]);

const STRING_FIELDS = [
  "rifleName",
  "cartridge",
  "contour",
  "twist",
  "bulletName",
  "landsType",
  "brass",
  "primer",
  "powder",
  "seatNote",
  "powdersToTest",
  "targetMode",
  "targetLayout",
  "aimColor",
  "sessionDate",
];

const NUMBER_OR_BLANK_FIELDS = [
  "barrelLength",
  "h2o",
  "bulletWeight",
  "lands",
  "jump",
  "firings",
  "startCharge",
  "maxCharge",
  "increment",
];

export function escapeHtml(s) {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function finiteAttr(v) {
  if (v == null || v === "") return "";
  return Number.isFinite(Number(v)) ? String(Number(v)) : "";
}

export function emptySession() {
  return {
    rifleName: "",
    cartridge: "",
    barrelLength: "",
    contour: "",
    twist: "",
    h2o: "",
    bulletName: "",
    bulletWeight: "",
    landsType: "CBTO",
    lands: "",
    jump: "",
    brass: "",
    firings: "",
    primer: "",
    powder: "",
    brassCheck: {},
    startCharge: "",
    maxCharge: "",
    increment: "",
    shotsPer: 1,
    seatNote: "",
    powdersToTest: "",
    rangeYd: 100,
    shots: [],
    ladderSource: null,
    targetMode: "multi",
    dotCount: 6,
    customDots: 6,
    targetLayout: "multi6",
    aimColor: "red",
    sessionDate: "",
  };
}

export function defaultSession() {
  return emptySession();
}

function isPlainObject(value) {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function asString(value) {
  if (value == null) return "";
  const t = typeof value;
  if (t === "string" || t === "number" || t === "boolean") return String(value);
  return "";
}

function asNumberOrBlank(value) {
  if (value == null || value === "") return "";
  if (typeof value !== "number" && typeof value !== "string") return "";
  const n = Number(value);
  return Number.isFinite(n) ? n : "";
}

function asFiniteOrNull(value) {
  if (value == null || value === "") return null;
  if (typeof value !== "number" && typeof value !== "string") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function asBool(value) {
  return value === true;
}

function ownEntries(obj) {
  if (!isPlainObject(obj)) return [];
  return Object.entries(obj).filter(([key]) => !BLOCKED_KEYS.has(key));
}

function sanitizeBrassCheck(raw) {
  const out = {};
  for (const [key, value] of ownEntries(raw)) {
    if (!/^[A-Za-z0-9_]+$/.test(key)) continue;
    out[key] = asBool(value);
  }
  return out;
}

function sanitizeShot(raw, index) {
  const src = isPlainObject(raw) ? raw : {};
  const shotNum = asFiniteOrNull(src.shot_num);
  const targetDot = asFiniteOrNull(src.target_dot);
  return {
    shot_num: shotNum == null ? index + 1 : Math.max(1, Math.trunc(shotNum)),
    charge_gr: asFiniteOrNull(src.charge_gr),
    target_dot: targetDot == null ? 1 : Math.max(1, Math.trunc(targetDot)),
    velocity_fps: asFiniteOrNull(src.velocity_fps),
    pressure_flat_primer: asBool(src.pressure_flat_primer),
    pressure_ejector: asBool(src.pressure_ejector),
    pressure_bolt: asBool(src.pressure_bolt),
    notes: asString(src.notes),
    x_in: asFiniteOrNull(src.x_in),
    y_in: asFiniteOrNull(src.y_in),
    plotted: asBool(src.plotted),
  };
}

function sanitizeMeta(raw) {
  const src = isPlainObject(raw) ? raw : {};
  const out = {};
  for (const [key, value] of ownEntries(src)) {
    if (typeof value === "string" || typeof value === "number" || typeof value === "boolean" || value == null) {
      out[key] = value == null ? null : typeof value === "string" ? value : value;
    }
  }
  return out;
}

function sanitizeGmpRow(raw) {
  if (!isPlainObject(raw)) return null;
  return {
    charge_gr: asFiniteOrNull(raw.charge_gr),
    burn_ratio_pct: asFiniteOrNull(raw.burn_ratio_pct),
    load_ratio_pct: asFiniteOrNull(raw.load_ratio_pct),
    peak_psi: asFiniteOrNull(raw.peak_psi),
    pct_of_max: asFiniteOrNull(raw.pct_of_max),
    muzzle_fps: asFiniteOrNull(raw.muzzle_fps),
    cartridge: asString(raw.cartridge),
    bullet: asString(raw.bullet),
    burn_badge: asString(raw.burn_badge) || "unknown",
    fill_badge: asString(raw.fill_badge) || "unknown",
    pressure_badge: asString(raw.pressure_badge) || "unknown",
    overall: asString(raw.overall) || "unknown",
    label: asString(raw.label),
  };
}

export function sanitizeGmpScores(raw) {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((card) => {
      if (!isPlainObject(card)) return null;
      const rows = Array.isArray(card.rows) ? card.rows.map(sanitizeGmpRow).filter(Boolean) : [];
      return {
        filename: asString(card.filename),
        title: asString(card.title),
        powder_name: asString(card.powder_name),
        source: card.source === "grt_input" ? "grt_input" : "gmp_sim",
        label: asString(card.label),
        overall: asString(card.overall) || "unknown",
        meta: sanitizeMeta(card.meta),
        rows,
      };
    })
    .filter(Boolean);
}

export function sanitizeSession(raw) {
  const out = defaultSession();
  if (!isPlainObject(raw)) return out;
  const src = Object.fromEntries(ownEntries(raw));

  for (const key of STRING_FIELDS) {
    if (key in src) out[key] = asString(src[key]);
  }
  if ("contour" in src) out.contour = canonicalContourLabel(out.contour);
  for (const key of NUMBER_OR_BLANK_FIELDS) {
    if (key in src) out[key] = asNumberOrBlank(src[key]);
  }

  if ("shotsPer" in src) {
    const n = asFiniteOrNull(src.shotsPer);
    out.shotsPer = n == null ? 1 : Math.max(1, Math.trunc(n));
  }
  if ("rangeYd" in src) {
    const n = asFiniteOrNull(src.rangeYd);
    out.rangeYd = n == null ? 100 : n;
  }
  if ("customDots" in src) {
    const n = asFiniteOrNull(src.customDots);
    const v = n == null ? 6 : Math.trunc(n);
    out.customDots = v === 2 || v === 9 ? v : 6;
  }
  if ("dotCount" in src) {
    if (src.dotCount === "custom") {
      out.dotCount = out.customDots === 2 || out.customDots === 9 ? out.customDots : 6;
    } else {
      const n = asFiniteOrNull(src.dotCount);
      const v = n == null ? 6 : Math.trunc(n);
      out.dotCount = v === 1 || v === 2 || v === 9 ? v : 6;
    }
  }
  if (src.landsType !== "COAL" && src.landsType !== "CBTO" && "landsType" in src) out.landsType = "CBTO";
  if ("targetMode" in src) out.targetMode = src.targetMode === "single" ? "single" : "multi";
  if ("targetLayout" in src) {
    out.targetLayout = ["ladder", "confirm2", "multi6", "multi9"].includes(src.targetLayout) ? src.targetLayout : "multi6";
  }
  if ("aimColor" in src) out.aimColor = ["red", "green", "bw"].includes(src.aimColor) ? src.aimColor : "red";
  if ("ladderSource" in src) {
    out.ladderSource = src.ladderSource === "imported" || src.ladderSource === "user" ? src.ladderSource : null;
  }
  out.brassCheck = sanitizeBrassCheck(src.brassCheck);
  out.shots = Array.isArray(src.shots) ? src.shots.map(sanitizeShot) : [];
  out.gmpScores = sanitizeGmpScores(src.gmpScores);
  return out;
}
