/** Cartridge-class / burn-rate candidate powders. Starting points only — never charge weights. */

export const POWDER_CLASSES = {
  tiny: {
    label: "Small / Hornet-class",
    band: "Fast rifle (about N120–H4198 / 1680)",
    powders: [
      { name: "Hodgdon H4198 / IMR 4198", burn: "Fast", temp: "Moderate temp sensitivity; confirm with the maker's data." },
      { name: "Accurate 1680", burn: "Fast", temp: "Often used in small cases; check published data." },
      { name: "Vihtavuori N120 / N130", burn: "Fast to medium-fast", temp: "N-series is generally stable; still verify lot notes." },
      { name: "Alliant Reloder 7", burn: "Medium-fast", temp: "Can be temp sensitive; measure your own lot if possible." },
    ],
  },
  varmint: {
    label: ".22 / .204 varmint",
    band: "Medium (about Varget–H4350 / N140–N150)",
    powders: [
      { name: "Hodgdon Varget", burn: "Medium", temp: "Hodgdon Extreme line: relatively temperature stable." },
      { name: "Hodgdon H4895", burn: "Medium", temp: "Extreme line; commonly screened in .223 / .22-250 class." },
      { name: "Vihtavuori N140 / N150", burn: "Medium", temp: "Generally stable; confirm with published manuals." },
      { name: "Accurate 2520", burn: "Medium ball", temp: "Ball powders can move more with temperature." },
    ],
  },
  creed_65: {
    label: "6mm / 6.5 Creedmoor-class",
    band: "Medium-slow (about H4350–N555)",
    powders: [
      { name: "Hodgdon H4350", burn: "Medium-slow", temp: "Hodgdon Extreme: relatively temperature stable." },
      { name: "Hodgdon Varget", burn: "Medium", temp: "Often screened with lighter 6.5 bullets; Extreme line." },
      { name: "Vihtavuori N550 / N555", burn: "Medium-slow", temp: "Generally stable; verify burn and fill in GMP." },
      { name: "Alliant Reloder 16 / StaBALL 6.5", burn: "Medium-slow", temp: "StaBALL is marketed as temperature stable; still confirm." },
      { name: "Hodgdon Hybrid 100V", burn: "Medium-slow hybrid", temp: "Check the maker's temperature notes for your lot." },
    ],
  },
  short_action_30: {
    label: ".308 / short-action .30",
    band: "Medium (about Varget–N150 / 4064)",
    powders: [
      { name: "Hodgdon Varget", burn: "Medium", temp: "Hodgdon Extreme: relatively temperature stable." },
      { name: "Hodgdon H4895", burn: "Medium", temp: "Extreme line; classic 168 gr candidate." },
      { name: "Vihtavuori N140 / N150", burn: "Medium", temp: "Generally stable; confirm with published manuals." },
      { name: "IMR 4064 / IMR 4166", burn: "Medium", temp: "Enduron 4166 is marketed as temperature stable." },
      { name: "Shooters World Match Rifle", burn: "Medium ball", temp: "Ball powder; watch temperature swing." },
    ],
  },
  prc_magnum: {
    label: "PRC / short magnum",
    band: "Slow (about H4831SC–N565 / Retumbo)",
    powders: [
      { name: "Hodgdon H4831SC", burn: "Slow", temp: "Extreme line short-cut; relatively temperature stable." },
      { name: "Vihtavuori N560 / N565", burn: "Slow", temp: "Generally stable; verify burn % in GMP for your barrel." },
      { name: "Hodgdon H1000 / Retumbo", burn: "Slow to very slow", temp: "Often screened with heavier bullets; check manuals." },
      { name: "Alliant Reloder 26 / 23", burn: "Slow", temp: "Confirm temperature notes with Alliant data." },
      { name: "Vihtavuori N570", burn: "Very slow", temp: "Usually for heavier bullets and longer barrels." },
    ],
  },
  large_magnum: {
    label: "Large magnum (.300 WM / .338 class)",
    band: "Slow to very slow (about H1000–Retumbo / N570)",
    powders: [
      { name: "Hodgdon H1000 / Retumbo", burn: "Very slow", temp: "Extreme / Retumbo notes vary; read the current manual." },
      { name: "Vihtavuori N560 / N165", burn: "Slow", temp: "Generally stable; confirm fill and burn in GMP." },
      { name: "Alliant Reloder 26 / 33", burn: "Very slow", temp: "Check Alliant temperature guidance." },
      { name: "IMR 7977 Enduron", burn: "Slow", temp: "Enduron line is marketed as temperature stable." },
      { name: "Hodgdon H4831SC", burn: "Slow", temp: "Sometimes screened in shorter magnum barrels." },
    ],
  },
  blackout: {
    label: ".300 Blackout / pistol-caliber rifle",
    band: "Fast pistol / carbine (about H110–N110 / CFE BLK)",
    powders: [
      { name: "Hodgdon H110 / Winchester 296", burn: "Fast", temp: "Can be temp sensitive; follow published min/max strictly." },
      { name: "Vihtavuori N110", burn: "Fast", temp: "Confirm with Vihtavuori data for your bullet weight." },
      { name: "Hodgdon CFE BLK", burn: "Fast", temp: "Often screened for heavier 300 BLK bullets." },
      { name: "Accurate 1680", burn: "Fast", temp: "Common 300 BLK candidate; check published data." },
      { name: "Hodgdon Lil'Gun", burn: "Fast", temp: "Short-barrel candidate; never exceed published max." },
    ],
  },
  straight_wall: {
    label: "Straight-wall / lever",
    band: "Fast to medium pistol/rifle (about H110–IMR 4198)",
    powders: [
      { name: "Hodgdon H110 / Lil'Gun", burn: "Fast", temp: "Follow published data; these cases are pressure-sensitive." },
      { name: "Accurate 1680", burn: "Fast", temp: "Check the cartridge-specific manual." },
      { name: "IMR 4198 / H4198", burn: "Medium-fast", temp: "Sometimes listed for .45-70 class; confirm the exact cartridge." },
      { name: "Hodgdon LeverEvolution", burn: "Medium", temp: "Lever-gun candidate; verify the published table." },
    ],
  },
};

export function classifyCartridge(spec) {
  const name = `${spec.name || ""} ${spec.label || ""}`.toLowerCase();
  const dia = Number(spec.bullet_dia_in) || 0;
  const caseLen = Number(spec.case_len_in) || 0;
  if (/blackout|blk|whisper|350 legend|450 bushmaster|44 mag|45-70|444 marlin|450 marlin|38-55|30-30|32 win|38-40|44-40|405 win|348 win|356 win|358 win|360 buck/.test(name)) {
    if (/30-30|32 win|38-55|38-40|44-40|405|348|45-70|444|450 marlin|356|358|360/.test(name)) return "straight_wall";
    return "blackout";
  }
  if (/hornet|bee|fireball|22 advanced|17 /.test(name) || (dia && dia < 0.2)) return "tiny";
  if (/prc|wsm|saum|rum|ultra mag|norma mag|nosler|weatherby|lapua magnum|steyr|lott|rigby|nitro/.test(name) || caseLen >= 2.4) {
    if (/300 winchester magnum|300 wm|338|375|416|458|340 weatherby|30 nosler|28 nosler|26 nosler|27 nosler/.test(name)) return "large_magnum";
    return "prc_magnum";
  }
  if (/6\.5|6mm|243|240|25-06|257|260| creedmoor| grendel| arc| gt\b/.test(name) || (dia >= 0.24 && dia <= 0.278 && caseLen < 2.2)) {
    return "creed_65";
  }
  if (dia >= 0.3 && dia < 0.34 && caseLen < 2.3) return "short_action_30";
  if (dia && dia <= 0.23) return "varmint";
  if (dia >= 0.33) return "large_magnum";
  return "short_action_30";
}

export function candidatePowders(spec) {
  const cls = classifyCartridge(spec);
  const table = POWDER_CLASSES[cls];
  const fromTable = (spec.candidate_powders || []).map((p) => ({
    name: p.name,
    burn: table.band,
    temp: p.notes || "Verify in published manuals / GMP.",
    source: "cartridge table",
  }));
  const curated = table.powders.map((p) => ({ ...p, source: "class reference" }));
  const seen = new Set();
  const merged = [];
  for (const p of [...fromTable, ...curated]) {
    const key = p.name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    merged.push(p);
  }
  return {
    class_id: cls,
    class_label: table.label,
    burn_band: table.band,
    note: "Starting candidates to evaluate. Verify every powder in a current published manual and, if you use it, in GMP. Loadie never suggests a charge weight.",
    powders: merged,
  };
}
