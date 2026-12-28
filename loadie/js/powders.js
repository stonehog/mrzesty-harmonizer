/**
 * Curated powder catalog grounded on Tim Johnson's List of Viable Powders
 * (Fast → Slowest). Candidate lists are burn-rate matched to the cartridge.
 * Starting points only — never charge weights.
 */

export const BURN_TIERS = [
  { id: "very_fast", label: "Very Fast", min: 1, max: 5 },
  { id: "fast", label: "Fast", min: 6, max: 11 },
  { id: "medium_fast", label: "Medium-Fast", min: 12, max: 18 },
  { id: "medium_slow", label: "Medium-Slow", min: 19, max: 23 },
  { id: "slow", label: "Slow", min: 24, max: 27 },
  { id: "very_slow", label: "Very Slow", min: 28, max: 33 },
  { id: "ultra_slow", label: "Ultra Slow", min: 34, max: 36 },
];

const NOTE = "Verify every powder in a current published manual and, if you use it, in GMP. Loadie never suggests a charge weight.";

/** Rank follows Tim Johnson's Fast → Slowest list. Extra Grendel-class powders sit in their burn-rate slots. */
export const POWDER_CATALOG = [
  { name: "Hodgdon H110", aliases: ["H110", "Winchester 296", "W296"], rank: 0, temp: "Pistol/carbine powder; follow published min/max strictly." },
  { name: "Vihtavuori N110", aliases: ["N110"], rank: 0, temp: "Fast carbine powder; confirm bullet-weight data." },
  { name: "Hodgdon Lil'Gun", aliases: ["LilGun", "Lil Gun"], rank: 0, temp: "Short-barrel candidate; never exceed published max." },
  { name: "Hodgdon CFE BLK", aliases: ["CFE BLK", "CFEBLK"], rank: 1, temp: "Often screened for heavier .300 BLK bullets." },
  { name: "Accurate 1680", aliases: ["AA 1680", "A1680"], rank: 1, temp: "Common .300 BLK / small-case candidate." },
  { name: "Accurate LT-30", aliases: ["LT-30", "LT30"], rank: 1, temp: "Very fast Accurate powder." },
  { name: "Accurate LT-32", aliases: ["LT-32", "LT32"], rank: 2, temp: "Often used in .223 match loads." },
  { name: "IMR 4198", aliases: ["IMR4198"], rank: 3, temp: "Very fast rifle powder." },
  { name: "Hodgdon H4198", aliases: ["H4198"], rank: 4, temp: "Very fast rifle powder." },
  { name: "Vihtavuori N120", aliases: ["N120", "VV N120"], rank: 5, temp: "N-series; still verify lot notes." },
  { name: "Vihtavuori N130", aliases: ["N130", "VV N130"], rank: 6, temp: "Fast N-series powder." },
  { name: "Hodgdon H322", aliases: ["H322"], rank: 7, temp: "Fast extruded powder used in small cases." },
  { name: "Accurate 2015BR", aliases: ["AA 2015BR", "2015BR", "AA2015BR"], rank: 8, temp: "Fast ball powder for small cases." },
  { name: "Vihtavuori N133", aliases: ["N133", "VV N133"], rank: 9, temp: "Fast N-series; common Grendel candidate." },
  { name: "Hodgdon Benchmark", aliases: ["Benchmark"], rank: 10, temp: "Fast Extreme-line powder." },
  { name: "Hodgdon H335", aliases: ["H335"], rank: 10, temp: "Fast ball powder for AR-length barrels." },
  { name: "Accurate 2520", aliases: ["AA 2520", "A2520", "Accurate 2520"], rank: 10, temp: "Ball powder; watch temperature swing." },
  { name: "Hodgdon CFE 223", aliases: ["CFE 223", "CFE223"], rank: 10, temp: "Copper-fouling eraser ball powder for .223 / Grendel class." },
  { name: "Hodgdon Leverevolution", aliases: ["LeverEvolution", "Leverevolution"], rank: 10, temp: "Often screened in Grendel and lever guns." },
  { name: "Accurate TAC", aliases: ["TAC", "AA TAC"], rank: 11, temp: "Fast ball powder for AR cartridges." },
  { name: "IMR 8208 XBR", aliases: ["8208 XBR", "8208XBR", "IMR8208"], rank: 11, temp: "Fast extruded match powder." },
  { name: "Hodgdon H4895", aliases: ["H4895"], rank: 12, temp: "Extreme line; medium-fast." },
  { name: "IMR 4895", aliases: ["IMR4895"], rank: 13, temp: "Medium-fast extruded powder." },
  { name: "Vihtavuori N135", aliases: ["N135", "VV N135"], rank: 14, temp: "Medium-fast N-series." },
  { name: "IMR 4064", aliases: ["IMR4064"], rank: 15, temp: "Medium-fast extruded powder." },
  { name: "Vihtavuori N140", aliases: ["N140", "VV N140"], rank: 16, temp: "Medium-fast N-series." },
  { name: "Western Powders AR-Comp", aliases: ["AR-Comp", "AR Comp", "ARComp"], rank: 16, temp: "Medium-fast powder for AR cartridges." },
  { name: "Vihtavuori N530", aliases: ["N530", "VV N530"], rank: 16, temp: "Medium-fast; often screened in Grendel." },
  { name: "Hodgdon Varget", aliases: ["Varget"], rank: 17, temp: "Hodgdon Extreme line: relatively temperature stable." },
  { name: "Vihtavuori N540", aliases: ["N540", "VV N540"], rank: 18, temp: "Top of the medium-fast band." },
  { name: "Vihtavuori N150", aliases: ["N150", "VV N150"], rank: 19, temp: "Start of the medium-slow band." },
  { name: "Vihtavuori N550", aliases: ["N550", "VV N550"], rank: 20, temp: "Medium-slow N-series." },
  { name: "Alliant Reloder 16", aliases: ["Reloder 16", "RL16"], rank: 20, temp: "Medium-slow; confirm temperature notes." },
  { name: "Hodgdon H4350", aliases: ["H4350"], rank: 21, temp: "Hodgdon Extreme: relatively temperature stable." },
  { name: "Hodgdon Hybrid 100V", aliases: ["Hybrid 100V", "Hybrid100V", "100V"], rank: 21, temp: "Medium-slow hybrid; too slow for Grendel-class cases." },
  { name: "Alliant StaBALL 6.5", aliases: ["StaBALL 6.5", "Staball 6.5"], rank: 21, temp: "Marketed as temperature stable; still confirm." },
  { name: "Vihtavuori N160", aliases: ["N160", "VV N160"], rank: 22, temp: "Medium-slow N-series." },
  { name: "Vihtavuori N555", aliases: ["N555", "VV N555"], rank: 23, temp: "Medium-slow N-series." },
  { name: "Vihtavuori N165", aliases: ["N165", "VV N165"], rank: 24, temp: "Slow N-series." },
  { name: "Vihtavuori N560", aliases: ["N560", "VV N560"], rank: 25, temp: "Slow N-series." },
  { name: "Hodgdon H4831SC", aliases: ["H4831SC", "H4831"], rank: 26, temp: "Extreme line short-cut." },
  { name: "IMR 7828SSC", aliases: ["7828SSC", "IMR 7828"], rank: 27, temp: "Slow short-cut powder." },
  { name: "Vihtavuori N170", aliases: ["N170", "VV N170"], rank: 28, temp: "Very slow N-series." },
  { name: "Hodgdon H1000", aliases: ["H1000"], rank: 29, temp: "Very slow Extreme powder." },
  { name: "Retumbo", aliases: ["Hodgdon Retumbo"], rank: 30, temp: "Very slow magnum powder." },
  { name: "Vihtavuori N565", aliases: ["N565", "VV N565"], rank: 31, temp: "Very slow N-series." },
  { name: "Alliant Reloder 26", aliases: ["Reloder 26", "RL26"], rank: 31, temp: "Slow magnum powder." },
  { name: "Vihtavuori N568", aliases: ["N568", "VV N568"], rank: 32, temp: "Very slow N-series." },
  { name: "Vihtavuori N570", aliases: ["N570", "VV N570"], rank: 33, temp: "Usually for heavier bullets and longer barrels." },
  { name: "Alliant Reloder 33", aliases: ["Reloder 33", "RL33"], rank: 33, temp: "Very slow magnum powder." },
  { name: "Vihtavuori 24N41", aliases: ["24N41"], rank: 34, temp: "Ultra-slow; magnum / BMG class." },
  { name: "Hodgdon H50BMG", aliases: ["H50BMG"], rank: 35, temp: "Ultra-slow BMG powder." },
  { name: "Vihtavuori 20N29", aliases: ["20N29"], rank: 36, temp: "Ultra-slow; magnum / BMG class." },
];

export function burnTier(rank) {
  if (rank == null) return { id: "unknown", label: "Unranked" };
  if (rank <= 0) return { id: "very_fast", label: "Very Fast" };
  return BURN_TIERS.find((t) => rank >= t.min && rank <= t.max) || { id: "unknown", label: "Unranked" };
}

export function expansionRatio(spec) {
  const h2o = Number(spec && spec.case_h2o_gr);
  const dia = Number(spec && spec.bullet_dia_in);
  if (!(h2o > 0) || !(dia > 0)) return null;
  const area = Math.PI * (dia / 2) ** 2;
  return h2o / area;
}

function normName(s) {
  return String(s || "")
    .toLowerCase()
    .replace(/vihtavuori|hodgdon|accurate|alliant|imr|western powders|shooters world/g, "")
    .replace(/[^a-z0-9]+/g, "");
}

export function findCatalogPowder(name) {
  const want = normName(name);
  if (!want) return null;
  return (
    POWDER_CATALOG.find((p) => normName(p.name) === want || (p.aliases || []).some((a) => normName(a) === want)) ||
    POWDER_CATALOG.find((p) => want.includes(normName(p.name)) || (p.aliases || []).some((a) => want.includes(normName(a)) && normName(a).length >= 3)) ||
    null
  );
}

function splitPowderNames(name) {
  return String(name || "")
    .split(/\s*\/\s*/)
    .map((s) => s.trim())
    .filter(Boolean);
}

export function powderWindow(spec) {
  const name = `${spec.name || ""} ${spec.label || ""} ${(spec.aliases || []).join(" ")}`.toLowerCase();
  const dia = Number(spec.bullet_dia_in) || 0;
  const h2o = Number(spec.case_h2o_gr) || 0;
  const er = expansionRatio(spec);

  if (/blackout|300 blk|300blk|whisper|350 legend|450 bushmaster/.test(name) || (h2o && h2o < 28 && dia >= 0.3)) {
    return {
      id: "blackout",
      label: ".300 Blackout / pistol-caliber rifle",
      band: "Very Fast pistol / carbine powders",
      minRank: 0,
      maxRank: 5,
      exclude: [],
    };
  }
  if (/30-30|32 win|38-55|38-40|44-40|405|348|45-70|444|450 marlin|356 win|358 win|360 buck|straight/.test(name)) {
    return {
      id: "straight_wall",
      label: "Straight-wall / lever",
      band: "Very Fast to Fast",
      minRank: 0,
      maxRank: 11,
      exclude: [],
    };
  }
  if (/hornet|bee|fireball/.test(name) || (dia && dia < 0.2)) {
    return {
      id: "tiny",
      label: "Small / Hornet-class",
      band: "Very Fast to Fast (LT-30 through N130)",
      minRank: 1,
      maxRank: 8,
      exclude: [],
    };
  }
  if (
    /grendel|6mm arc|6 arc|\.22 arc|22 arc|6mm gt|6 gt/.test(name) ||
    (dia >= 0.24 && dia <= 0.28 && h2o > 0 && h2o < 42)
  ) {
    return {
      id: "grendel",
      label: "6.5 Grendel-class",
      band: "Fast to Medium-Fast, up to N540 (Varget and slower excluded)",
      minRank: 6,
      maxRank: 18,
      exclude: ["varget", "n150", "n550", "h4350", "n160", "n555", "hybrid100v", "hybrid 100v"],
    };
  }
  if (/prc|wsm|saum|rum|ultra mag|norma mag|nosler|weatherby|lapua magnum|300 winchester magnum|300 wm|338|375|416|458/.test(name) || h2o >= 70 || (er && er >= 1150)) {
    return {
      id: "magnum",
      label: "PRC / magnum",
      band: "Slow to Very Slow",
      minRank: 24,
      maxRank: 33,
      exclude: [],
    };
  }
  if ((dia && dia <= 0.23) || /223|5\.56|22-250|220 swift|204 rug/.test(name)) {
    return {
      id: "varmint",
      label: ".22 / .204 varmint",
      band: "Fast to Medium-Fast (through N540 / Varget)",
      minRank: 6,
      maxRank: 18,
      exclude: [],
    };
  }
  if (dia >= 0.3 && dia < 0.34 && (!h2o || h2o < 65)) {
    return {
      id: "short_action_30",
      label: ".308 / short-action .30",
      band: "Medium-Fast to Medium-Slow (H4895 through N150 / H4350)",
      minRank: 12,
      maxRank: 21,
      exclude: [],
    };
  }
  if (/6\.5|6mm|243|260|creedmoor|7mm-08|280/.test(name) || (dia >= 0.24 && dia <= 0.29)) {
    return {
      id: "creed_65",
      label: "6mm / 6.5 Creedmoor-class",
      band: "Medium-Fast to Medium-Slow (N140 through N555)",
      minRank: 14,
      maxRank: 23,
      exclude: [],
    };
  }
  return {
    id: "short_action_30",
    label: ".308 / short-action .30",
    band: "Medium-Fast to Medium-Slow",
    minRank: 12,
    maxRank: 21,
    exclude: [],
  };
}

function excluded(powder, window) {
  const keys = [powder.name, ...(powder.aliases || [])].map(normName);
  return (window.exclude || []).some((ex) => keys.some((k) => k.includes(normName(ex))));
}

function inWindow(powder, window) {
  if (!powder) return false;
  if (powder.rank < window.minRank || powder.rank > window.maxRank) return false;
  if (excluded(powder, window)) return false;
  return true;
}

function decorate(powder, source, notes) {
  const tier = burnTier(powder.rank);
  return {
    name: powder.name,
    burn: tier.label,
    burn_tier: tier.label,
    burn_rank: powder.rank,
    temp: notes || powder.temp || NOTE,
    source,
  };
}

export function candidatePowders(spec) {
  const window = powderWindow(spec || {});
  const seen = new Set();
  const merged = [];

  const push = (powder, source, notes) => {
    if (!inWindow(powder, window)) return;
    const key = powder.name.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    merged.push(decorate(powder, source, notes));
  };

  for (const raw of spec.candidate_powders || []) {
    for (const part of splitPowderNames(raw.name)) {
      const hit = findCatalogPowder(part);
      if (hit) push(hit, "cartridge table", raw.notes);
    }
  }
  for (const powder of POWDER_CATALOG) push(powder, "burn-rate catalog");

  merged.sort((a, b) => a.burn_rank - b.burn_rank || a.name.localeCompare(b.name));
  return {
    class_id: window.id,
    class_label: window.label,
    burn_band: window.band,
    expansion_ratio: expansionRatio(spec),
    note: "Starting candidates to evaluate. " + NOTE,
    powders: merged,
  };
}

export function powderFitsCartridge(spec, powderName) {
  const window = powderWindow(spec || {});
  const hit = findCatalogPowder(powderName);
  return inWindow(hit, window);
}
