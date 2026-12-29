import { buildCartridgeDb, cartridgeMismatchWarning, getCartridgeSpec, resolveCartridge, searchCartridges } from "./cartridges.js?v=ldrev20261229";
import { canonicalContourLabel, computeVelocityWindows, contourVelocityNote, coolingCadence, targetSeatedMeasurement } from "./engine.js?v=ldrev20261229";
import { applyGrtloadMeta, clearComparisonCards, comparisonCardCartridge, detectKind, grtloadComparisonCard, parseGmpResults, parseGrtload, removeComparisonCard, scorePowderFile } from "./gmp.js?v=ldrev20261229";
import { candidatePowders } from "./powders.js?v=ldrev20261229";
import { assignDotsFromCharges, buildLadderFromImportedCharges, buildLadderFromUser } from "./ladder.js?v=ldrev20261229";
import { sessionVelocityStats, SD_NOTE } from "./stats.js?v=ldrev20261229";
import {
  applyShotOffsets,
  clusterColors,
  colorForDot,
  detectSweetSpots,
  groupMetrics,
  inchesPerPixel,
  perDotStats,
  sharedPoaOverlayPoints,
  shotDot,
} from "./target.js?v=ldrev20261229";
import { buildGrtloadXml, buildNodieCsv, downloadText } from "./export.js?v=ldrev20261229";
import { SAMPLE, sampleTargetDataUrl } from "./sampleTarget.js?v=ldrev20261229";
import { SAMPLE6, sampleMultiTargetDataUrl } from "./sampleMultiTarget.js?v=ldrev20261229";
import { buildTargetSheets, buildTargetSvg, headerFromSession, layoutFromTargetControls, nearestSupportedDotCount, sheetCountForShots, targetControlsFromLayout, targetSvgFilename } from "./printTargets.js?v=ldrev20261229";
import { STORE_KEY, clearPersistedSession } from "./sessionStore.js?v=ldrev20261229";
import { defaultSession, emptySession, escapeHtml, finiteAttr, sanitizeGmpScores, sanitizeSession } from "./sanitize.js?v=ldrev20261229";

const STORE = STORE_KEY;

const $ = (id) => document.getElementById(id);
const state = {
  db: null,
  session: defaultSession(),
  windows: null,
  gmpScores: [],
  importedCharges: [],
  gmpStatus: "",
  plot: {
    img: null,
    mode: "cal1",
    cal: [],
    poa: null,
    poas: {},
    nextDot: 1,
    scale: null,
    zoom: 1,
    panX: 0,
    panY: 0,
    history: [],
  },
  analysisSheet: 0,
  step: 1,
};

function blankToEmpty(value) {
  return value == null ? "" : value;
}

function numOrBlank(value) {
  const text = String(value ?? "").trim();
  if (!text) return "";
  const n = Number(text);
  return Number.isFinite(n) ? n : "";
}

function showErr(msg) {
  const el = $("err");
  if (!msg) {
    el.classList.remove("on");
    el.textContent = "";
    return;
  }
  el.classList.add("on");
  el.textContent = msg;
}

function readForm() {
  const s = state.session;
  s.rifleName = $("rifleName").value.trim();
  s.cartridge = $("cartridge").value.trim();
  s.barrelLength = numOrBlank($("barrelLength").value);
  s.contour = canonicalContourLabel($("contour").value);
  s.twist = $("twist").value.trim();
  s.h2o = $("h2o").value;
  s.bulletName = $("bulletName").value.trim();
  s.bulletWeight = numOrBlank($("bulletWeight").value);
  s.landsType = $("landsType").value;
  s.lands = $("lands").value;
  s.jump = $("jump").value;
  s.brass = $("brass").value.trim();
  s.firings = $("firings").value;
  s.primer = $("primer").value.trim();
  s.powder = $("powder").value.trim();
  s.startCharge = $("startCharge").value;
  s.maxCharge = $("maxCharge").value;
  s.increment = $("increment").value;
  s.shotsPer = $("shotsPer").value;
  s.seatNote = $("seatNote").value.trim();
  s.powdersToTest = $("powdersToTest").value.trim();
  s.rangeYd = Number($("rangeYd").value) || 100;
  s.targetMode = $("targetMode").value || "multi";
  s.dotCount = $("dotCount").value || "6";
  s.customDots = nearestSupportedDotCount($("dotCount").value || 6);
  s.targetLayout = $("targetLayout3").value || "multi6";
  s.aimColor = ($("aimColor3") && $("aimColor3").value) || "red";
  s.sessionDate = ($("sessionDate3") && $("sessionDate3").value) || "";
  s.brassCheck = {};
  document.querySelectorAll("#brassCheck input").forEach((inp) => {
    s.brassCheck[inp.dataset.k] = inp.checked;
  });
}

function writeForm() {
  const s = state.session;
  $("rifleName").value = s.rifleName || "";
  $("cartridge").value = s.cartridge || "";
  $("barrelLength").value = blankToEmpty(s.barrelLength);
  $("contour").value = canonicalContourLabel(s.contour) || "";
  $("twist").value = s.twist || "";
  $("h2o").value = blankToEmpty(s.h2o);
  $("bulletName").value = s.bulletName || "";
  $("bulletWeight").value = blankToEmpty(s.bulletWeight);
  $("landsType").value = s.landsType || "CBTO";
  $("lands").value = blankToEmpty(s.lands);
  $("jump").value = blankToEmpty(s.jump);
  $("brass").value = s.brass || "";
  $("firings").value = blankToEmpty(s.firings);
  $("primer").value = s.primer || "";
  $("powder").value = s.powder || "";
  $("startCharge").value = blankToEmpty(s.startCharge);
  $("maxCharge").value = blankToEmpty(s.maxCharge);
  $("increment").value = blankToEmpty(s.increment);
  $("shotsPer").value = s.shotsPer ?? 1;
  $("seatNote").value = s.seatNote || "";
  $("powdersToTest").value = s.powdersToTest || s.powder || "";
  $("rangeYd").value = s.rangeYd ?? 100;
  $("targetMode").value = s.targetMode || "multi";
  {
    const rawDots = s.dotCount === "custom" ? s.customDots : s.dotCount || 6;
    const mapped = nearestSupportedDotCount(rawDots);
    $("dotCount").value = String(mapped === 1 ? 6 : mapped);
  }
  $("targetLayout3").value = s.targetLayout || "multi6";
  $("aimColor3").value = s.aimColor || "red";
  $("sessionDate3").value = s.sessionDate || "";
  $("targetDist3").value = s.rangeYd ?? 100;
  document.querySelectorAll("#brassCheck input").forEach((inp) => {
    inp.checked = !!(s.brassCheck && s.brassCheck[inp.dataset.k]);
  });
}

function persist() {
  readForm();
  const dump = { ...state.session, shots: state.session.shots, gmpScores: state.gmpScores };
  localStorage.setItem(STORE, JSON.stringify(dump));
}

function applySanitizedSession(raw) {
  const clean = sanitizeSession(raw);
  state.gmpScores = sanitizeGmpScores(clean.gmpScores);
  delete clean.gmpScores;
  state.session = clean;
}

function loadStored() {
  try {
    const raw = localStorage.getItem(STORE);
    if (!raw) return;
    const obj = JSON.parse(raw);
    if (!obj || typeof obj !== "object" || Array.isArray(obj)) return;
    applySanitizedSession(obj);
  } catch {
    /* ignore */
  }
}

const STEP_LABELS = {
  1: "Rifle setup",
  2: "Windows & powders",
  3: "Bench sheet",
  4: "Target analysis",
  5: "Handoff to Nodie",
};

function setStep(n) {
  const step = Math.max(1, Math.min(5, Number(n) || 1));
  state.step = step;
  document.querySelectorAll(".tab").forEach((t) => t.classList.toggle("on", t.dataset.step === String(step)));
  document.querySelectorAll(".panel").forEach((p) => p.classList.toggle("on", p.id === `panel-${step}`));
  if ($("stepStatus")) $("stepStatus").textContent = `Step ${step} of 5 · ${STEP_LABELS[step]}`;
  if (step === 2) renderWindows();
  if (step === 3) {
    renderSheet();
    renderTargetPack();
  }
  if (step === 4) {
    syncAnalysisSheetPicker();
    renderManual();
    renderMetrics();
    drawPlot();
    syncModebar();
  }
  if (step === 5) renderHandoff();
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function updateCooling() {
  const contour = $("contour").value;
  if (!contour) {
    $("coolNote").textContent = "Choose a barrel contour to see a cooling cadence.";
    return;
  }
  const c = coolingCadence(contour);
  const extra = contourVelocityNote(contour);
  $("coolNote").innerHTML = `<strong>Cooling cadence (${escapeHtml(canonicalContourLabel(contour) || contour)}):</strong> ${escapeHtml(c.between)} ${escapeHtml(c.string)}${extra ? ` ${escapeHtml(extra)}` : ""}`;
}

function updateSeated() {
  if ($("lands").value === "" || $("jump").value === "") {
    $("seatedNote").textContent = "Target seated measurement appears here after you enter lands and jump.";
    return;
  }
  const seated = targetSeatedMeasurement($("lands").value, $("jump").value);
  if (seated == null) {
    $("seatedNote").textContent = "Target seated measurement appears here after you enter lands and jump.";
    return;
  }
  $("seatedNote").textContent = `Target seated ${$("landsType").value}: ${seated.toFixed(3)} in  (${$("lands").value} lands − ${Number($("jump").value).toFixed(3)}" jump).`;
}

function renderCartList(q) {
  const list = $("cartList");
  const hits = searchCartridges(state.db, q);
  list.innerHTML = "";
  if (!hits.length) {
    list.hidden = true;
    return;
  }
  hits.forEach((spec) => {
    const li = document.createElement("li");
    li.textContent = spec.label + (spec.calibrated ? " · calibrated" : spec.status === "full" ? "" : " · basic");
    li.addEventListener("mousedown", (e) => {
      e.preventDefault();
      $("cartridge").value = spec.name;
      if (!$("bulletWeight").value && spec.default_bullet_gr) $("bulletWeight").value = spec.default_bullet_gr;
      if (!$("barrelLength").value && spec.default_barrel_in) $("barrelLength").value = spec.default_barrel_in;
      $("cartStatus").textContent = `${spec.label}: MAP ${spec.saami_max_psi ? spec.saami_max_psi.toLocaleString() + " psi" : "n/a"}. ${spec.source_note || ""}`;
      list.hidden = true;
      persist();
    });
    list.appendChild(li);
  });
  list.hidden = false;
}

function pill(badge) {
  const allowed = badge === "pass" || badge === "marginal" || badge === "fail" || badge === "unknown" ? badge : "unknown";
  const cls = allowed === "pass" ? "good" : allowed === "marginal" ? "warn" : "bad";
  return `<span class="pill ${cls}">${escapeHtml(allowed)}</span>`;
}

function safeColor(color) {
  return /^#[0-9a-fA-F]{6}$/.test(String(color || "")) ? color : "#7aa2ff";
}

function dash(v) {
  return v == null || v === "" ? "—" : v;
}

function chargeText(v) {
  if (v == null || v === "") return "—";
  return Number.isFinite(Number(v)) ? Number(v).toFixed(2) : "—";
}

function assumedWindowInputs(spec) {
  const assumed = [];
  let bulletWeightGr = state.session.bulletWeight;
  if (bulletWeightGr === "" || bulletWeightGr == null) {
    bulletWeightGr = spec.default_bullet_gr || 140;
    assumed.push(
      spec.default_bullet_gr
        ? `bullet weight ${bulletWeightGr} gr (cartridge default)`
        : `bullet weight ${bulletWeightGr} gr (Loadie fallback)`,
    );
  }
  let barrelLengthIn = state.session.barrelLength;
  if (barrelLengthIn === "" || barrelLengthIn == null) {
    barrelLengthIn = spec.default_barrel_in || 24;
    assumed.push(
      spec.default_barrel_in
        ? `barrel length ${barrelLengthIn}" (cartridge default)`
        : `barrel length ${barrelLengthIn}" (Loadie fallback)`,
    );
  }
  return { bulletWeightGr, barrelLengthIn, assumed };
}

function renderAssumeNote(assumed) {
  const el = $("assumeNote");
  if (!el) return;
  if (!assumed || !assumed.length) {
    el.hidden = true;
    el.textContent = "";
    return;
  }
  el.hidden = false;
  el.textContent = `Using assumed values because Step 1 is blank: ${assumed.join("; ")}. These velocity windows are estimates only, not charge recommendations.`;
}

function renderWindows() {
  readForm();
  if (!String(state.session.cartridge || "").trim()) {
    $("windowsBox").innerHTML = `<p class="note">Enter a cartridge in Step 1 to see velocity windows.</p>`;
    $("powderBox").innerHTML = `<p class="note">Enter a cartridge in Step 1 to see candidate powders.</p>`;
    renderAssumeNote([]);
    renderGmp();
    return;
  }
  const spec = resolveCartridge(state.db, state.session.cartridge) || getCartridgeSpec(state.db, state.session.cartridge);
  state.session.cartridge = spec.name.startsWith("Other:") ? state.session.cartridge : spec.name;
  $("cartridge").value = state.session.cartridge;
  const inputs = assumedWindowInputs(spec);
  renderAssumeNote(inputs.assumed);
  const win = computeVelocityWindows(state.db, {
    cartridge: spec.name,
    bulletWeightGr: inputs.bulletWeightGr,
    barrelLengthIn: inputs.barrelLengthIn,
    barrelContour: state.session.contour,
    caseH2oGr: state.session.h2o ? Number(state.session.h2o) : null,
  });
  state.windows = win;
  const box = $("windowsBox");
  if (!win.available) {
    const times = (win.obt.obt_times_only || [])
      .map((n) => `<tr><td>${escapeHtml(n.node)}</td><td>${escapeHtml(n.time_ms)} ms</td><td>${escapeHtml(n.description)}</td></tr>`)
      .join("");
    box.innerHTML = `<p class="note">${escapeHtml(win.picks.basic_note)}</p>
      <div class="scroll"><table class="tbl"><thead><tr><th>Node</th><th>OBT time</th><th></th></tr></thead><tbody>${times}</tbody></table></div>`;
  } else {
    const card = (kind, row, note, fuel, extraClass = "") => {
      const cls = ["pick", fuel ? "fuel" : "", extraClass].filter(Boolean).join(" ");
      if (!row) return `<div class="${cls}"><div class="kind">${escapeHtml(kind)}</div><p class="muted">${escapeHtml(note || "No window")}</p></div>`;
      return `<div class="${cls}"><div class="kind">${escapeHtml(kind)}</div>
        <div class="speed">${escapeHtml(row.target_fps_59f)} <small>fps</small></div>
        <div class="muted">${escapeHtml(row.node)} · ${escapeHtml(row.window_fps)}</div>
        <div>Est. ${escapeHtml(row.est_psi.toLocaleString())} psi · ${escapeHtml(row.pct_of_limit)}% of max</div>
        ${note ? `<p class="note">${escapeHtml(note)}</p>` : ""}</div>`;
    };
    const rows = win.targets
      .map(
        (r) => `<tr class="${r.over_limit ? "muted" : ""}"><td>${escapeHtml(r.node)}</td><td>${escapeHtml(r.time_ms)} ms</td><td>${escapeHtml(r.window_fps)}</td>
        <td>${escapeHtml(r.est_psi.toLocaleString())}</td><td>${escapeHtml(r.pct_of_limit)}%</td><td>${r.over_limit ? "Over limit" : ""}</td></tr>`,
      )
      .join("");
    const daily = win.picks.daily_driver;
    const sports = win.picks.sports_car;
    const samePick =
      daily &&
      sports &&
      daily.node === sports.node &&
      daily.target_fps_59f === sports.target_fps_59f;
    const picksHtml = samePick
      ? `${card(
          "Daily Driver & Sports Car",
          daily,
          "Both Daily Driver and Sports Car land on this same node and speed for this rifle, so Loadie shows one velocity window.",
          false,
          "unified",
        )}
      ${card("Top Fuel", win.picks.top_fuel, win.picks.top_fuel_note, true)}`
      : `${card("Daily Driver", daily, win.picks.daily_note)}
      ${card("Sports Car", sports, win.picks.sports_car_note)}
      ${card("Top Fuel", win.picks.top_fuel, win.picks.top_fuel_note, true)}`;
    box.innerHTML = `<div class="picks">
      ${picksHtml}
    </div>
    <p class="note">${escapeHtml(win.policy)}</p>
    <div class="scroll"><table class="tbl"><thead><tr><th>Node</th><th>OBT</th><th>Window</th><th>Est. psi</th><th>% max</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>`;
  }

  const cand = candidatePowders(spec);
  $("powderBox").innerHTML = `<p class="note"><strong>${escapeHtml(cand.class_label)}</strong> · burn-rate band: ${escapeHtml(cand.burn_band)}. ${escapeHtml(cand.note)}</p>` +
    cand.powders
      .map((p) => `<div class="powder-card"><strong>${escapeHtml(p.name)}</strong> · <span class="badge">${escapeHtml(p.burn_tier || p.burn)}</span><div class="muted">${escapeHtml(p.temp)}</div></div>`)
      .join("");
  renderGmp();
}

function setGmpStatus(msg, isErr = false) {
  state.gmpStatus = msg || "";
  const el = $("gmpStatus");
  if (!el) return;
  el.hidden = !msg;
  el.textContent = msg || "";
  el.classList.toggle("bad", !!isErr);
}

function sessionCartridgeName() {
  return (($("cartridge") && $("cartridge").value) || state.session.cartridge || "").trim();
}

function cardMismatch(card) {
  return cartridgeMismatchWarning(state.db, comparisonCardCartridge(card), sessionCartridgeName());
}

function syncGmpChrome() {
  const clearBtn = $("clearGmp");
  const hasCards = state.gmpScores.length > 0;
  if (clearBtn) {
    clearBtn.hidden = !hasCards;
    clearBtn.disabled = !hasCards;
  }
  const banner = $("gmpMismatch");
  if (!banner) return;
  const mismatches = state.gmpScores.map(cardMismatch).filter(Boolean);
  if (!mismatches.length) {
    banner.hidden = true;
    banner.textContent = "";
    return;
  }
  const sessionCart = sessionCartridgeName() || "the current cartridge";
  banner.hidden = false;
  banner.textContent =
    mismatches.length === 1
      ? `Cartridge mismatch: 1 comparison card does not match Step 1 (${sessionCart}).`
      : `Cartridge mismatch: ${mismatches.length} comparison cards do not match Step 1 (${sessionCart}).`;
}

function clearGmpComparison() {
  state.gmpScores = clearComparisonCards();
  state.importedCharges = [];
  setGmpStatus("");
  persist();
  renderGmp();
}

function removeGmpCard(filename) {
  state.gmpScores = removeComparisonCard(state.gmpScores, filename);
  if (!state.gmpScores.length) {
    state.importedCharges = [];
    setGmpStatus("");
  }
  persist();
  renderGmp();
}

function renderGmp() {
  const box = $("gmpBox");
  if (state.gmpStatus) setGmpStatus(state.gmpStatus, false);
  syncGmpChrome();
  if (!state.gmpScores.length) {
    box.innerHTML = `<p class="note">No GMP files loaded yet.</p>`;
    return;
  }
  box.innerHTML = state.gmpScores
    .map((p) => {
      const isGrt = p.source === "grt_input";
      const mismatch = cardMismatch(p);
      const rows = p.rows
        .map((r) => {
          if (isGrt) {
            return `<tr>
              <td>${escapeHtml(p.title || p.filename)}</td>
              <td>${escapeHtml(p.powder_name || "—")}</td>
              <td>${escapeHtml(dash(r.charge_gr))}</td>
              <td>${escapeHtml(r.cartridge || "—")} · ${escapeHtml(r.bullet || "—")}</td>
              <td>${escapeHtml(dash(r.load_ratio_pct))}</td>
              <td>—</td>
              <td><span class="badge">GRT input</span></td>
            </tr>`;
          }
          return `<tr><td>${escapeHtml(dash(r.charge_gr))}</td><td>${escapeHtml(dash(r.burn_ratio_pct))} ${pill(r.burn_badge)}</td>
          <td>${escapeHtml(dash(r.load_ratio_pct))} ${pill(r.fill_badge)}</td>
          <td>${escapeHtml(dash(r.peak_psi))} / ${escapeHtml(dash(r.pct_of_max))}% ${pill(r.pressure_badge)}</td>
          <td>${pill(r.overall)}</td></tr>`;
        })
        .join("");
      const removeBtn = `<button type="button" class="btn gmp-remove" data-filename="${escapeHtml(p.filename || "")}" aria-label="Remove ${escapeHtml(p.powder_name || p.filename)}">×</button>`;
      const warn = mismatch ? `<p class="gmp-mismatch-badge">${escapeHtml(mismatch.message)}</p>` : "";
      if (isGrt) {
        return `<div class="powder-card${mismatch ? " mismatch" : ""}">
        <div class="gmp-card-head"><div><strong>${escapeHtml(p.powder_name)}</strong>
        <span class="badge">GRT input</span>
        <div class="muted">${escapeHtml(p.filename)}</div></div>${removeBtn}</div>
        ${warn}
        <div class="scroll"><table class="tbl"><thead><tr><th>File / title</th><th>Powder</th><th>Charge (gr)</th><th>Cartridge / bullet</th><th>Fill %</th><th>Burn %</th><th>Source</th></tr></thead><tbody>${rows}</tbody></table></div></div>`;
      }
      return `<div class="powder-card${mismatch ? " mismatch" : ""}">
        <div class="gmp-card-head"><div><strong>${escapeHtml(p.powder_name)}</strong> ${pill(p.overall)}
        <span class="badge gmp">${escapeHtml(p.label || "GMP modeled — display only")}</span></div>${removeBtn}</div>
        ${warn}
        <div class="scroll"><table class="tbl"><thead><tr><th>Charge (from file)</th><th>Burn %</th><th>Fill %</th><th>Peak psi / % max</th><th>Score</th></tr></thead><tbody>${rows}</tbody></table></div></div>`;
    })
    .join("");
}

function renderSheet() {
  const shots = state.session.shots || [];
  if (!shots.length) {
    $("sheetBox").innerHTML = `<p class="note">No sheet yet. Enter your published charges and build the ladder.</p>`;
    return;
  }
  const s = state.session;
  const rows = shots
    .map(
      (sh, i) => `<tr>
      <td>#${escapeHtml(finiteAttr(sh.shot_num) || String(i + 1))}</td>
      <td>${escapeHtml(chargeText(sh.charge_gr))}</td>
      <td><input data-i="${i}" data-f="target_dot" type="number" min="1" max="80" step="1" value="${escapeHtml(finiteAttr(sh.target_dot) || "1")}" /></td>
      <td><input data-i="${i}" data-f="velocity_fps" type="number" step="0.1" value="${escapeHtml(finiteAttr(sh.velocity_fps))}" /></td>
      <td><input data-i="${i}" data-f="pressure_flat_primer" type="checkbox" ${sh.pressure_flat_primer ? "checked" : ""} /></td>
      <td><input data-i="${i}" data-f="pressure_ejector" type="checkbox" ${sh.pressure_ejector ? "checked" : ""} /></td>
      <td><input data-i="${i}" data-f="pressure_bolt" type="checkbox" ${sh.pressure_bolt ? "checked" : ""} /></td>
      <td><input data-i="${i}" data-f="notes" type="text" value="${escapeHtml(sh.notes || "")}" /></td>
    </tr>`,
    )
    .join("");
  $("sheetBox").innerHTML = `<div class="sheet-print">
    <h3>Bench &amp; Range Sheet</h3>
    <p>${escapeHtml(s.rifleName || "Rifle")} · ${escapeHtml(s.cartridge)} · ${escapeHtml(s.bulletName || "")} ${escapeHtml(s.bulletWeight || "")} gr · ${escapeHtml(s.barrelLength)}" ${escapeHtml(s.contour)}<br/>
    Powder: ${escapeHtml(s.powdersToTest || s.powder || "—")} · Brass: ${escapeHtml(s.brass || "—")} · Primer: ${escapeHtml(s.primer || "—")} · Seating: ${escapeHtml(s.seatNote || "—")}<br/>
    Charges on this sheet came from ${s.ladderSource === "imported" ? "your imported GMP / GRT file" : "the start / max / increment you entered"}.</p>
    <div class="scroll"><table class="tbl" id="shotTable"><thead><tr>
      <th>Shot</th><th>Charge (gr)</th><th>Dot #</th><th>Velocity (fps)</th><th>Flat primer</th><th>Ejector</th><th>Heavy bolt</th><th>Notes</th>
    </tr></thead><tbody>${rows}</tbody></table></div></div>`;
  $("shotTable").querySelectorAll("input").forEach((inp) => {
    inp.addEventListener("change", () => {
      const sh = state.session.shots[Number(inp.dataset.i)];
      if (inp.type === "checkbox") sh[inp.dataset.f] = inp.checked;
      else if (inp.dataset.f === "velocity_fps") sh.velocity_fps = inp.value === "" ? null : Number(inp.value);
      else if (inp.dataset.f === "target_dot") sh.target_dot = Math.max(1, Math.trunc(Number(inp.value) || 1));
      else sh[inp.dataset.f] = inp.value;
      persist();
      renderTargetPack();
    });
  });
}

function isMulti() {
  return (state.session.targetMode || $("targetMode")?.value) === "multi";
}

function activeDotCount() {
  if (!isMulti()) return 1;
  const sel = $("dotCount") ? $("dotCount").value : state.session.dotCount;
  return nearestSupportedDotCount(sel || 6);
}

function currentLayout() {
  return ($("targetLayout3") && $("targetLayout3").value) || state.session.targetLayout || "multi6";
}

function syncLayoutControls(layout) {
  if ($("targetLayout3")) $("targetLayout3").value = layout;
  state.session.targetLayout = layout;
}

function printSheetCount() {
  return sheetCountForShots(state.session.shots || [], isMulti() ? activeDotCount() : 1);
}

function analysisSheetIndex() {
  const sheets = printSheetCount();
  const idx = Math.max(0, Math.trunc(Number(state.analysisSheet) || 0));
  return Math.min(sheets - 1, idx);
}

function analysisDotRange() {
  const per = isMulti() ? activeDotCount() : 1;
  const start = analysisSheetIndex() * per + 1;
  return { start, end: start + per - 1, per };
}

function syncAnalysisSheetPicker() {
  const row = $("sheetPickRow");
  const sel = $("analysisSheet");
  if (!row || !sel) return;
  const sheets = printSheetCount();
  if (!isMulti() || sheets <= 1) {
    row.hidden = true;
    state.analysisSheet = 0;
    return;
  }
  row.hidden = false;
  const current = analysisSheetIndex();
  sel.innerHTML = Array.from({ length: sheets }, (_, i) => `<option value="${i}">Sheet ${i + 1} of ${sheets}</option>`).join("");
  sel.value = String(current);
  state.analysisSheet = current;
}

function snapshotPlot() {
  const p = state.plot;
  return JSON.stringify({
    cal: p.cal,
    poa: p.poa,
    poas: p.poas,
    nextDot: p.nextDot,
    shots: state.session.shots.map((s) => ({ n: s.shot_num, px: s.px, py: s.py })),
  });
}

function canvasPoint(evt) {
  const canvas = $("plot");
  const rect = canvas.getBoundingClientRect();
  const x = ((evt.clientX - rect.left) / rect.width) * canvas.width;
  const y = ((evt.clientY - rect.top) / rect.height) * canvas.height;
  const p = state.plot;
  return { x: (x - p.panX) / p.zoom, y: (y - p.panY) / p.zoom };
}

function imageToClient(ix, iy) {
  const canvas = $("plot");
  const rect = canvas.getBoundingClientRect();
  const p = state.plot;
  const x = ix * p.zoom + p.panX;
  const y = iy * p.zoom + p.panY;
  return {
    clientX: rect.left + (x / canvas.width) * rect.width,
    clientY: rect.top + (y / canvas.height) * rect.height,
  };
}

function drawPlot() {
  const canvas = $("plot");
  const ctx = canvas.getContext("2d");
  const p = state.plot;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = "#111";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.setTransform(p.zoom, 0, 0, p.zoom, p.panX, p.panY);
  if (p.img) ctx.drawImage(p.img, 0, 0, canvas.width, canvas.height);
  const mark = (pt, color, label) => {
    if (!pt) return;
    ctx.strokeStyle = color;
    ctx.lineWidth = 2 / p.zoom;
    ctx.beginPath();
    ctx.moveTo(pt.x - 12, pt.y);
    ctx.lineTo(pt.x + 12, pt.y);
    ctx.moveTo(pt.x, pt.y - 12);
    ctx.lineTo(pt.x, pt.y + 12);
    ctx.stroke();
    if (label) {
      ctx.fillStyle = color;
      ctx.font = `${14 / p.zoom}px sans-serif`;
      ctx.fillText(label, pt.x + 8, pt.y - 8);
    }
  };
  p.cal.forEach((c, i) => mark(c, "#fbbf24", `C${i + 1}`));
  if (isMulti()) {
    for (const [dot, poa] of Object.entries(p.poas || {})) {
      mark(poa, colorForDot(dot), `D${dot}`);
    }
  } else {
    mark(p.poa, "#7aa2ff", "POA");
  }
  const colored = clusterColors(state.session.shots || []);
  for (const s of state.session.shots || []) {
    if (s.px == null) continue;
    const col = isMulti()
      ? colorForDot(shotDot(s))
      : (colored.find((c) => c.shot_num === s.shot_num) || {}).color || "#4ade80";
    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.arc(s.px, s.py, 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#fff";
    ctx.font = `${13 / p.zoom}px sans-serif`;
    ctx.fillText(`#${s.shot_num} ${s.charge_gr != null ? Number(s.charge_gr).toFixed(1) : ""}`, s.px + 8, s.py - 8);
  }
  if (!isMulti() && p.poa && p.scale) {
    const m = groupMetrics(state.session.shots || [], state.session.rangeYd);
    if (m.center && m.extreme_spread_in) {
      ctx.strokeStyle = "rgba(122,162,255,.8)";
      ctx.beginPath();
      ctx.arc(p.poa.x + m.center.x / p.scale, p.poa.y - m.center.y / p.scale, (m.extreme_spread_in / 2) / p.scale, 0, Math.PI * 2);
      ctx.stroke();
    }
  }
}

function nextShotIndex() {
  return (state.session.shots || []).findIndex((s) => s.px == null);
}

function applyShotPixel(shot, pt) {
  const p = state.plot;
  shot.px = pt.x;
  shot.py = pt.y;
  applyShotOffsets([shot], {
    poa: p.poa,
    poas: p.poas,
    scale: p.scale,
    mode: isMulti() ? "multi" : "single",
  });
}

function refreshPlottedOffsets() {
  applyShotOffsets(state.session.shots || [], {
    poa: state.plot.poa,
    poas: state.plot.poas,
    scale: state.plot.scale,
    mode: isMulti() ? "multi" : "single",
  });
}

function nextUnsetDot() {
  const { start, end } = analysisDotRange();
  for (let d = start; d <= end; d++) {
    if (!state.plot.poas[d]) return d;
  }
  return 0;
}

function onPlotClick(evt) {
  if (!state.plot.img) return;
  const pt = canvasPoint(evt);
  const p = state.plot;
  p.history.push(snapshotPlot());
  if (p.mode === "cal1") {
    p.cal = [pt];
    p.mode = "cal2";
    $("plotHint").textContent = "Click the second calibration point.";
  } else if (p.mode === "cal2") {
    p.cal[1] = pt;
    try {
      p.scale = inchesPerPixel(p.cal[0], p.cal[1], Number($("knownIn").value) || 5);
      p.mode = "poa";
      if (isMulti()) {
        p.nextDot = nextUnsetDot() || 1;
        $("plotHint").textContent = `Scale set: ${(1 / p.scale).toFixed(1)} px/in. Click Dot ${p.nextDot} POA.`;
      } else {
        $("plotHint").textContent = `Scale set: ${(1 / p.scale).toFixed(1)} px/in. Click POA.`;
      }
    } catch (e) {
      showErr(e.message);
    }
  } else if (p.mode === "poa") {
    if (isMulti()) {
      const dot = p.nextDot || nextUnsetDot() || 1;
      p.poas[dot] = pt;
      if (dot === 1) p.poa = pt;
      const next = nextUnsetDot();
      if (next) {
        p.nextDot = next;
        $("plotHint").textContent = `Click Dot ${next} POA.`;
      } else {
        p.mode = "shot";
        const left = nextShotIndex();
        const shot = left >= 0 ? state.session.shots[left] : null;
        $("plotHint").textContent = shot
          ? `Click shot #${shot.shot_num} (Dot ${shotDot(shot)}).`
          : "All dot POAs set. Build the bench sheet, then click shots.";
      }
      refreshPlottedOffsets();
    } else {
      p.poa = pt;
      p.mode = "shot";
      $("plotHint").textContent = "Click shot #1, then each later shot in firing order.";
      refreshPlottedOffsets();
    }
  } else if (p.mode === "shot") {
    if (!state.session.shots.length) {
      showErr("Build the bench sheet first so shots have numbers and charges.");
      return;
    }
    const idx = nextShotIndex();
    if (idx < 0) {
      showErr("All shots are plotted. Undo or clear to re-click.");
      return;
    }
    const shot = state.session.shots[idx];
    if (isMulti() && !p.poas[shotDot(shot)]) {
      showErr(`Set Dot ${shotDot(shot)} POA before plotting shot #${shot.shot_num}.`);
      return;
    }
    applyShotPixel(shot, pt);
    const left = nextShotIndex();
    if (left < 0) $("plotHint").textContent = "All shots plotted.";
    else {
      const nxt = state.session.shots[left];
      $("plotHint").textContent = isMulti()
        ? `Click shot #${nxt.shot_num} (Dot ${shotDot(nxt)}).`
        : `Click shot #${nxt.shot_num}.`;
    }
  }
  syncModebar();
  persist();
  drawPlot();
  renderManual();
  renderMetrics();
}

function loadImageFromUrl(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = url;
  });
}

async function setPlotImage(url) {
  const img = await loadImageFromUrl(url);
  const canvas = $("plot");
  canvas.width = img.naturalWidth || img.width;
  canvas.height = img.naturalHeight || img.height;
  state.plot.img = img;
  state.plot.zoom = 1;
  state.plot.panX = 0;
  state.plot.panY = 0;
  drawPlot();
}

function renderManual() {
  const shots = state.session.shots || [];
  if (!shots.length) {
    $("manualBox").innerHTML = `<p class="note">Build the bench sheet first.</p>`;
    return;
  }
  const rows = shots
    .map(
      (s, i) => `<tr>
      <td>#${escapeHtml(finiteAttr(s.shot_num) || String(i + 1))}</td><td>${escapeHtml(s.charge_gr != null ? chargeText(s.charge_gr) : "")}</td>
      <td>${escapeHtml(finiteAttr(shotDot(s)) || "1")}</td>
      <td><input data-i="${i}" data-f="x_in" type="number" step="0.001" value="${escapeHtml(finiteAttr(s.x_in))}" /></td>
      <td><input data-i="${i}" data-f="y_in" type="number" step="0.001" value="${escapeHtml(finiteAttr(s.y_in))}" /></td>
      <td><input data-i="${i}" data-f="velocity_fps" type="number" step="0.1" value="${escapeHtml(finiteAttr(s.velocity_fps))}" /></td>
      <td>${escapeHtml([s.pressure_flat_primer && "flat", s.pressure_ejector && "ejector", s.pressure_bolt && "bolt"].filter(Boolean).join(", ") || "—")}</td>
    </tr>`,
    )
    .join("");
  $("manualBox").innerHTML = `<table class="tbl"><thead><tr><th>Shot</th><th>Charge</th><th>Dot #</th><th>X (in)</th><th>Y (in)</th><th>fps</th><th>Pressure signs</th></tr></thead><tbody>${rows}</tbody></table>`;
  $("manualBox").querySelectorAll("input").forEach((inp) => {
    inp.addEventListener("change", () => {
      const s = state.session.shots[Number(inp.dataset.i)];
      s[inp.dataset.f] = inp.value === "" ? null : Number(inp.value);
      persist();
      renderMetrics();
      drawPlot();
    });
  });
}

function renderMetrics() {
  const shots = state.session.shots || [];
  const m = groupMetrics(shots, state.session.rangeYd);
  const vs = sessionVelocityStats(shots);
  const cell = (l, v) => `<div class="stat"><div class="l">${escapeHtml(l)}</div><div class="v">${escapeHtml(v ?? "—")}</div></div>`;
  $("metricBox").innerHTML = [
    cell("Vertical", m.vertical_in == null ? "—" : `${m.vertical_in}" / ${m.vertical_moa} MOA`),
    cell("Horizontal", m.horizontal_in == null ? "—" : `${m.horizontal_in}" / ${m.horizontal_moa} MOA`),
    cell("Extreme spread", m.extreme_spread_in == null ? "—" : `${m.extreme_spread_in}" / ${m.extreme_spread_moa} MOA`),
    cell("Mean radius", m.mean_radius_in == null ? "—" : `${m.mean_radius_in}" / ${m.mean_radius_moa} MOA`),
    cell("Velocity ES", vs.es == null ? "—" : `${vs.es} fps`),
    cell("Velocity SD", vs.sd_shown ? `${vs.sd} fps` : "shown only for 10+ shots of one charge"),
  ].join("");
  $("sdNote").textContent = SD_NOTE;
  const spots = detectSweetSpots(shots, state.session.rangeYd);
  $("sweetBox").innerHTML = spots.length
    ? spots
        .map(
          (w) => `<div class="powder-card"><strong>Shots #${escapeHtml(w.shot_from)}–#${escapeHtml(w.shot_to)}</strong> · charges ${escapeHtml(w.charge_from)}–${escapeHtml(w.charge_to)} gr
          <div>Vertical ${escapeHtml(w.vertical_moa)} MOA · mean radius ${escapeHtml(w.mean_radius_moa)} MOA${w.velocity_avg ? ` · avg ${escapeHtml(w.velocity_avg)} fps` : ""}</div>
          <div class="muted">${escapeHtml(w.note)}</div>
          ${w.pressure_flags.length ? `<div class="pill warn">Pressure signs: ${escapeHtml(w.pressure_flags.join("; "))}</div>` : ""}</div>`,
        )
        .join("")
    : `<p class="note">Plot at least three adjacent ladder shots to look for a tight POI window.</p>`;
  renderPerDot();
  drawOverlay();
}

function renderPerDot() {
  const box = $("multiDotBox");
  if (!box) return;
  box.hidden = !isMulti();
  if (!isMulti()) return;
  const rows = perDotStats(state.session.shots || [], state.session.rangeYd);
  if (!rows.length) {
    $("perDotBox").innerHTML = `<p class="note">Assign Dot # on the bench sheet, then plot each dot’s POA and shots.</p>`;
    $("overlayLegend").innerHTML = "";
    return;
  }
  const body = rows
    .map((r) => {
      const m = r.metrics;
      const v = r.velocity;
      const sd = v.sd_shown ? `${v.sd} fps` : "—";
      return `<tr>
        <td>Dot ${escapeHtml(r.dot)}</td>
        <td>${escapeHtml(r.plotted)}/${escapeHtml(r.n)}</td>
        <td>${escapeHtml(r.charge_label)}</td>
        <td>${m.extreme_spread_in == null ? "—" : `${escapeHtml(m.extreme_spread_in)}" / ${escapeHtml(m.extreme_spread_moa)} MOA`}</td>
        <td>${m.vertical_in == null ? "—" : `${escapeHtml(m.vertical_in)}" / ${escapeHtml(m.vertical_moa)} MOA`}</td>
        <td>${m.horizontal_in == null ? "—" : `${escapeHtml(m.horizontal_in)}" / ${escapeHtml(m.horizontal_moa)} MOA`}</td>
        <td>${m.mean_radius_in == null ? "—" : `${escapeHtml(m.mean_radius_in)}" / ${escapeHtml(m.mean_radius_moa)} MOA`}</td>
        <td>${v.avg == null ? "—" : `${escapeHtml(v.avg)} fps`}</td>
        <td>${v.es == null ? "—" : `${escapeHtml(v.es)} fps`}</td>
        <td>${escapeHtml(sd)}</td>
      </tr>`;
    })
    .join("");
  $("perDotBox").innerHTML = `<table class="tbl" id="perDotTable"><thead><tr>
    <th>Dot</th><th>Shots</th><th>Charge / label</th><th>Group size</th><th>Vertical</th><th>Horizontal</th><th>Mean radius</th><th>Vel. avg</th><th>Vel. ES</th><th>Vel. SD</th>
  </tr></thead><tbody>${body}</tbody></table>`;
  $("overlayLegend").innerHTML = rows
    .map((r) => {
      const swatch = ((Math.max(1, Number(r.dot) || 1) - 1) % 9) + 1;
      return `<span><i class="swatch swatch-${swatch}"></i>Dot ${escapeHtml(r.dot)} · ${escapeHtml(r.charge_label)}</span>`;
    })
    .join("");
}

function drawOverlay() {
  const canvas = $("overlay");
  if (!canvas) return;
  const ctx = canvas.getContext("2d");
  const W = canvas.width;
  const H = canvas.height;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = "#111";
  ctx.fillRect(0, 0, W, H);
  const cx = W / 2;
  const cy = H / 2;
  const pts = sharedPoaOverlayPoints(state.session.shots || []);
  const maxAbs = Math.max(0.6, ...pts.map((p) => Math.max(Math.abs(p.x_in), Math.abs(p.y_in))), 0.6);
  const pxPerIn = (Math.min(W, H) * 0.42) / maxAbs;
  ctx.strokeStyle = "#2a2a2e";
  ctx.lineWidth = 1;
  for (let i = -4; i <= 4; i++) {
    ctx.beginPath();
    ctx.moveTo(cx + i * pxPerIn, 20);
    ctx.lineTo(cx + i * pxPerIn, H - 20);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(20, cy + i * pxPerIn);
    ctx.lineTo(W - 20, cy + i * pxPerIn);
    ctx.stroke();
  }
  ctx.strokeStyle = "#7aa2ff";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(cx - 18, cy);
  ctx.lineTo(cx + 18, cy);
  ctx.moveTo(cx, cy - 18);
  ctx.lineTo(cx, cy + 18);
  ctx.stroke();
  ctx.fillStyle = "#a1a1aa";
  ctx.font = "13px sans-serif";
  ctx.fillText("Shared POA (0, 0)", cx + 10, cy - 10);
  ctx.fillText('1.0" grid', 16, 22);
  for (const p of pts) {
    const x = cx + p.x_in * pxPerIn;
    const y = cy - p.y_in * pxPerIn;
    ctx.fillStyle = colorForDot(p.target_dot);
    ctx.beginPath();
    ctx.arc(x, y, 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#fff";
    ctx.font = "12px sans-serif";
    ctx.fillText(`#${p.shot_num}`, x + 8, y - 6);
  }
}

function currentTargetOptions() {
  readForm();
  const layout = currentLayout();
  const dist = Number(($("targetDist3") && $("targetDist3").value) || state.session.rangeYd) || 100;
  const date = ($("sessionDate3") && $("sessionDate3").value) || state.session.sessionDate;
  state.session.rangeYd = Number($("rangeYd").value) || dist;
  const header = headerFromSession(state.session, { date, distance: dist });
  return {
    layout,
    customCount: activeDotCount(),
    session: state.session,
    header,
    date,
    aimColor: state.session.aimColor || "red",
  };
}

function currentTargetSheets() {
  return buildTargetSheets(currentTargetOptions());
}

function currentTargetSvg() {
  return currentTargetSheets()[0] || buildTargetSvg(currentTargetOptions());
}

function svgPreviewUrl(svg) {
  return "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
}

function renderTargetPack() {
  if (!$("targetPreview3")) return;
  const sheets = currentTargetSheets();
  const html = sheets
    .map((svg, i) => {
      const caption = sheets.length > 1 ? `<div class="sheet-caption">Sheet ${i + 1} of ${sheets.length}</div>` : "";
      return `<div class="sheet-block">${caption}<img alt="Printable 8.5 by 11 inch target preview, sheet ${i + 1} of ${sheets.length}" src="${escapeHtml(svgPreviewUrl(svg))}" /></div>`;
    })
    .join("");
  $("targetPreview3").innerHTML = html;
  $("targetPreview3").dataset.dotCount = String((sheets[0].match(/data-dot-count="(\d+)"/) || [])[1] || "");
  $("targetPreview3").dataset.sheetCount = String(sheets.length);
  $("targetPreview3").dataset.svg = sheets[0] || "";
}

function printTargetPack() {
  const sheets = currentTargetSheets();
  $("printTargetRoot").innerHTML = sheets
    .map((svg, i) => `<img alt="Printable target sheet ${i + 1} of ${sheets.length}" src="${escapeHtml(svgPreviewUrl(svg))}" />`)
    .join("");
  $("printTargetRoot").hidden = false;
  document.body.classList.add("print-targets");
  const cleanup = () => {
    document.body.classList.remove("print-targets");
    window.removeEventListener("afterprint", cleanup);
  };
  window.addEventListener("afterprint", cleanup);
  window.print();
}

function downloadTargetSvg() {
  const layout = currentLayout();
  const sheets = currentTargetSheets();
  if (sheets.length === 1) {
    downloadText(targetSvgFilename(layout, activeDotCount(), 1), sheets[0], "image/svg+xml");
    return;
  }
  const wrapped = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="8.5in" height="${sheets.length * 11}in" viewBox="0 0 8.5 ${sheets.length * 11}">
${sheets
  .map((svg, i) => {
    const inner = svg.replace(/^[\s\S]*?<svg[^>]*>/, "").replace(/<\/svg>\s*$/, "");
    return `<g transform="translate(0 ${i * 11})">${inner}</g>`;
  })
  .join("\n")}
</svg>
`;
  downloadText(targetSvgFilename(layout, activeDotCount(), sheets.length), wrapped, "image/svg+xml");
}

function syncModebar() {
  const p = state.plot;
  const poaLabel = isMulti() ? "3. Dot POAs" : "3. POA";
  const poaBtn = document.querySelector('#modebar .btn[data-mode="poa"]');
  if (poaBtn) poaBtn.textContent = poaLabel;
  document.querySelectorAll("#modebar .btn").forEach((b) => b.classList.toggle("on", b.dataset.mode === p.mode));
}

function applyLayoutChoice(layout) {
  const synced = targetControlsFromLayout(layout, activeDotCount());
  syncLayoutControls(synced.targetLayout);
  $("targetMode").value = synced.targetMode;
  if (synced.targetMode === "multi") {
    $("dotCount").value = String(nearestSupportedDotCount(synced.dotCount));
  }
  applyTargetMode();
}

function applyTargetMode() {
  readForm();
  const multi = isMulti();
  $("dotCount").disabled = !multi;
  const layout = layoutFromTargetControls(multi ? "multi" : "single", activeDotCount());
  if (layout) syncLayoutControls(layout);
  if (state.session.shots.length) {
    assignDotsFromCharges(state.session.shots, {
      mode: multi ? "multi" : "single",
      dotCount: multi ? activeDotCount() : 1,
    });
  }
  syncAnalysisSheetPicker();
  syncModebar();
  renderSheet();
  renderTargetPack();
  renderMetrics();
  persist();
}

function renderHandoff() {
  $("csvPreview").textContent = buildNodieCsv(state.session);
}

function hideClearNote() {
  const note = $("clearNote");
  if (!note) return;
  note.hidden = true;
}

function clearAllSession() {
  state.session = emptySession();
  state.windows = null;
  state.gmpScores = [];
  state.importedCharges = [];
  state.gmpStatus = "";
  state.plot = {
    img: null,
    mode: "cal1",
    cal: [],
    poa: null,
    poas: {},
    nextDot: 1,
    scale: null,
    zoom: 1,
    panX: 0,
    panY: 0,
    history: [],
  };
  state.analysisSheet = 0;
  writeForm();
  $("knownIn").value = "5.0";
  document.querySelectorAll("#calPresets .btn, #calPresetsMore .btn").forEach((b) => b.classList.toggle("on", b.dataset.cal === "5"));
  document.querySelectorAll('input[type="file"]').forEach((inp) => {
    inp.value = "";
  });
  const canvas = $("plot");
  if (canvas) {
    canvas.width = 1000;
    canvas.height = 1000;
  }
  if ($("plotHint")) $("plotHint").textContent = "Upload a target photo, then click the first end of the 5.0″ calibration bar.";
  if ($("multiDotBox")) $("multiDotBox").hidden = true;
  if ($("grtStatus1")) {
    $("grtStatus1").hidden = true;
    $("grtStatus1").textContent = "";
  }
  if ($("cartStatus")) {
    $("cartStatus").textContent = "Reference only, not load data. Max pressures are industry limits, not targets.";
  }
  if ($("cartList")) $("cartList").hidden = true;
  applyLayoutChoice(currentLayout());
  setGmpStatus("");
  showErr("");
  clearPersistedSession(localStorage);
  updateCooling();
  updateSeated();
  syncModebar();
  renderGmp();
  renderSheet();
  renderManual();
  renderMetrics();
  drawPlot();
  renderTargetPack();
  renderHandoff();
  setStep(1);
  const note = $("clearNote");
  if (note) {
    note.hidden = false;
    note.textContent = "Session cleared. Ready for a new rifle or .grtload file.";
  }
}

function applyParsedGrtload(parsed) {
  const filled = applyGrtloadMeta(
    {
      cartridge: $("cartridge").value,
      bulletWeight: $("bulletWeight").value,
      barrelLength: $("barrelLength").value,
      powder: $("powder").value,
      bulletName: $("bulletName").value,
      rifleName: $("rifleName").value,
      twist: $("twist").value,
      h2o: $("h2o").value,
    },
    parsed.meta,
  );
  if (parsed.meta.cartridge_name) {
    const resolved = resolveCartridge(state.db, parsed.meta.cartridge_name);
    filled.cartridge = resolved ? resolved.name : parsed.meta.cartridge_name;
  }
  $("cartridge").value = filled.cartridge || $("cartridge").value;
  if (filled.bulletWeight) $("bulletWeight").value = filled.bulletWeight;
  if (filled.barrelLength) $("barrelLength").value = filled.barrelLength;
  if (filled.powder) $("powder").value = filled.powder;
  if (filled.bulletName) $("bulletName").value = filled.bulletName;
  if (filled.rifleName) $("rifleName").value = filled.rifleName;
  if (filled.twist) $("twist").value = filled.twist;
  if (filled.h2o) $("h2o").value = filled.h2o;
  const charges = [
    parsed.meta && parsed.meta.charge_gr,
    ...(parsed.shots || []).map((s) => s.charge_gr),
  ].filter((c) => c != null);
  if (charges.length) state.importedCharges = charges;
}

async function handleFiles(files, preferGrt) {
  showErr("");
  const list = [...(files || [])].filter(Boolean);
  if (!list.length) throw new Error("No files were selected.");
  const typedCartridge = $("cartridge").value.trim();
  const spec = typedCartridge
    ? resolveCartridge(state.db, typedCartridge) || getCartridgeSpec(state.db, typedCartridge)
    : null;
  const maxPsi = spec ? spec.saami_max_psi : null;
  let grtCount = 0;
  let gmpCount = 0;
  const errors = [];
  for (const file of list) {
    try {
      const text = await file.text();
      const kind = detectKind(text, file.name);
      if (kind === "grtload") {
        const parsed = parseGrtload(text, file.name);
        applyParsedGrtload(parsed);
        if (!preferGrt) {
          const card = grtloadComparisonCard(parsed);
          state.gmpScores = state.gmpScores.filter((g) => g.filename !== file.name).concat([card]);
        }
        grtCount += 1;
        persist();
      } else if (kind === "gmp_results") {
        const parsed = parseGmpResults(text, file.name);
        const scored = scorePowderFile(parsed, maxPsi);
        scored.source = "gmp_sim";
        scored.label = "GMP modeled — display only";
        state.gmpScores = state.gmpScores.filter((g) => g.filename !== file.name).concat([scored]);
        const charges = parsed.rows.map((r) => r.charge_gr).filter((c) => c != null);
        if (charges.length) state.importedCharges = charges;
        gmpCount += 1;
      } else if (!preferGrt) {
        throw new Error(`${file.name} is not a .grtload or GMP JSON/XML results file.`);
      } else {
        throw new Error(`${file.name} is not a .grtload file.`);
      }
    } catch (err) {
      errors.push(err.message || String(err));
    }
  }
  if (!preferGrt) {
    const bits = [];
    if (grtCount) {
      bits.push(
        `Loaded ${grtCount} .grtload file${grtCount === 1 ? "" : "s"} (powder & charge imported; export GMP simulation JSON/XML for modeled burn % and pressure)`,
      );
    }
    if (gmpCount) bits.push(`Loaded ${gmpCount} GMP simulation file${gmpCount === 1 ? "" : "s"}`);
    if (errors.length) bits.push(errors.join(" "));
    setGmpStatus(bits.join(" · "), errors.length > 0 && !grtCount && !gmpCount);
    renderGmp();
  } else if (errors.length) {
    throw new Error(errors.join(" "));
  } else if (grtCount) {
    showErr("");
  }
  if (errors.length && (grtCount || gmpCount || !preferGrt)) showErr(errors.join(" "));
  else if (errors.length && preferGrt) throw new Error(errors.join(" "));
  else if (!errors.length) showErr("");
}

function bindDropZone(el, onFiles) {
  if (!el) return;
  const stop = (e) => {
    e.preventDefault();
    e.stopPropagation();
  };
  el.addEventListener("dragenter", (e) => {
    stop(e);
    el.classList.add("over");
  });
  el.addEventListener("dragover", (e) => {
    stop(e);
    if (e.dataTransfer) e.dataTransfer.dropEffect = "copy";
    el.classList.add("over");
  });
  el.addEventListener("dragleave", (e) => {
    stop(e);
    el.classList.remove("over");
  });
  el.addEventListener("drop", async (e) => {
    stop(e);
    el.classList.remove("over");
    const files = [...((e.dataTransfer && e.dataTransfer.files) || [])];
    if (files.length) await onFiles(files);
  });
}

function bindWindowFileFallback() {
  const stop = (e) => {
    if (e.dataTransfer && [...e.dataTransfer.types].includes("Files")) e.preventDefault();
  };
  window.addEventListener("dragover", stop);
  window.addEventListener("drop", async (e) => {
    if (!e.dataTransfer || !e.dataTransfer.files || !e.dataTransfer.files.length) return;
    e.preventDefault();
    const files = [...e.dataTransfer.files];
    const step2 = $("panel-2") && $("panel-2").classList.contains("on");
    try {
      await handleFiles(files, !step2);
      persist();
    } catch (err) {
      showErr(err.message);
      if (step2) setGmpStatus(err.message, true);
    }
  });
}

function bind() {
  document.querySelectorAll(".tab").forEach((t) => t.addEventListener("click", () => setStep(Number(t.dataset.step))));
  document.querySelectorAll("[data-next]").forEach((btn) =>
    btn.addEventListener("click", () => {
      persist();
      setStep(Number(btn.dataset.next));
    }),
  );
  document.querySelectorAll("[data-back]").forEach((btn) =>
    btn.addEventListener("click", () => {
      persist();
      setStep(Number(btn.dataset.back));
    }),
  );
  $("contour").addEventListener("change", () => {
    updateCooling();
    persist();
  });
  ["lands", "jump", "landsType"].forEach((id) => $(id).addEventListener("input", updateSeated));
  $("cartridge").addEventListener("input", () => renderCartList($("cartridge").value));
  $("cartridge").addEventListener("focus", () => renderCartList($("cartridge").value));
  $("cartridge").addEventListener("blur", () => setTimeout(() => ($("cartList").hidden = true), 150));
  $("clearAll").addEventListener("click", () => clearAllSession());
  $("grtFile1").addEventListener("change", async (e) => {
    try {
      hideClearNote();
      await handleFiles([...e.target.files], true);
    } catch (err) {
      showErr(err.message);
    } finally {
      e.target.value = "";
    }
  });
  $("gmpFiles").addEventListener("change", async (e) => {
    try {
      await handleFiles([...e.target.files], false);
      persist();
    } catch (err) {
      showErr(err.message);
      setGmpStatus(err.message, true);
    } finally {
      e.target.value = "";
    }
  });
  bindDropZone($("grtDrop1"), async (files) => {
    try {
      await handleFiles(files, true);
    } catch (err) {
      showErr(err.message);
    }
  });
  bindDropZone($("gmpDrop"), async (files) => {
    try {
      await handleFiles(files, false);
      persist();
    } catch (err) {
      showErr(err.message);
      setGmpStatus(err.message, true);
    }
  });
  $("clearGmp").addEventListener("click", () => clearGmpComparison());
  $("gmpBox").addEventListener("click", (e) => {
    const btn = e.target.closest(".gmp-remove");
    if (!btn) return;
    removeGmpCard(btn.dataset.filename);
  });
  bindWindowFileFallback();
  $("buildLadder").addEventListener("click", () => {
    try {
      showErr("");
      readForm();
      const ladder = buildLadderFromUser({
        startCharge: state.session.startCharge,
        maxCharge: state.session.maxCharge,
        increment: state.session.increment,
        shotsPerCharge: state.session.shotsPer,
      });
      state.session.shots = ladder.shots;
      applyLayoutChoice(currentLayout());
      assignDotsFromCharges(state.session.shots, {
        mode: isMulti() ? "multi" : "single",
        dotCount: isMulti() ? activeDotCount() : 1,
      });
      state.session.ladderSource = "user";
      persist();
      renderSheet();
      renderTargetPack();
    } catch (e) {
      showErr(e.message);
    }
  });
  $("ladderFromGmp").addEventListener("click", () => {
    try {
      showErr("");
      readForm();
      const ladder = buildLadderFromImportedCharges(state.importedCharges, state.session.shotsPer);
      state.session.shots = ladder.shots;
      applyLayoutChoice(currentLayout());
      assignDotsFromCharges(state.session.shots, {
        mode: isMulti() ? "multi" : "single",
        dotCount: isMulti() ? activeDotCount() : 1,
      });
      state.session.ladderSource = "imported";
      persist();
      renderSheet();
      renderTargetPack();
    } catch (e) {
      showErr(e.message);
    }
  });
  $("printSheet").addEventListener("click", () => {
    document.body.classList.remove("print-targets");
    window.print();
  });
  $("printTarget3").addEventListener("click", printTargetPack);
  $("dlTargetSvg3").addEventListener("click", downloadTargetSvg);
  $("targetLayout3").addEventListener("change", () => {
    applyLayoutChoice($("targetLayout3").value);
  });
  $("aimColor3").addEventListener("change", () => {
    state.session.aimColor = $("aimColor3").value;
    persist();
    renderTargetPack();
  });
  ["sessionDate3", "targetDist3"].forEach((id) =>
    $(id).addEventListener("change", () => {
      if (id === "targetDist3") $("rangeYd").value = $("targetDist3").value;
      persist();
      renderTargetPack();
    }),
  );
  $("targetMode").addEventListener("change", applyTargetMode);
  $("dotCount").addEventListener("change", applyTargetMode);
  if ($("analysisSheet")) {
    $("analysisSheet").addEventListener("change", () => {
      state.analysisSheet = Number($("analysisSheet").value) || 0;
      state.plot.mode = "cal1";
      $("plotHint").textContent = `Sheet ${state.analysisSheet + 1}: upload that sheet’s photo, then click the first end of the 5.0″ calibration bar.`;
      syncModebar();
    });
  }
  const calButtons = () => document.querySelectorAll("#calPresets .btn, #calPresetsMore .btn");
  calButtons().forEach((b) =>
    b.addEventListener("click", () => {
      $("knownIn").value = b.dataset.cal;
      calButtons().forEach((x) => x.classList.toggle("on", x === b));
      persist();
    }),
  );
  $("knownIn").addEventListener("input", () => {
    const v = String($("knownIn").value);
    calButtons().forEach((x) => x.classList.toggle("on", x.dataset.cal === v));
  });
  $("useSample").addEventListener("click", async () => {
    $("targetMode").value = "single";
    applyTargetMode();
    $("knownIn").value = "1.0";
    calButtons().forEach((x) => x.classList.toggle("on", x.dataset.cal === "1"));
    await setPlotImage(sampleTargetDataUrl());
    $("plotHint").textContent = "Sample target loaded. Calibrate the 1.00 in grid, then POA, then shots.";
  });
  $("useSample6").addEventListener("click", async () => {
    $("targetMode").value = "multi";
    $("dotCount").value = "6";
    syncLayoutControls("multi6");
    applyTargetMode();
    $("knownIn").value = "5.0";
    calButtons().forEach((x) => x.classList.toggle("on", x.dataset.cal === "5"));
    if ((state.session.shots || []).length && state.session.shots.length !== 12) {
      // Keep the shooter's charges; map existing shots onto 6 dots by charge order.
    }
    await setPlotImage(sampleMultiTargetDataUrl(state.session));
    $("plotHint").textContent = 'Sample 6-dot target loaded. Calibrate the 5.0" bar, then click Dot 1–6 POA, then shots.';
  });
  $("targetFile").addEventListener("change", async (e) => {
    const f = e.target.files[0];
    if (!f) return;
    await setPlotImage(URL.createObjectURL(f));
  });
  $("plot").addEventListener("click", onPlotClick);
  document.querySelectorAll("#modebar .btn").forEach((b) =>
    b.addEventListener("click", () => {
      state.plot.mode = b.dataset.mode;
      document.querySelectorAll("#modebar .btn").forEach((x) => x.classList.toggle("on", x === b));
    }),
  );
  $("undoPlot").addEventListener("click", () => {
    const prev = state.plot.history.pop();
    if (!prev) return;
    const snap = JSON.parse(prev);
    state.plot.cal = snap.cal;
    state.plot.poa = snap.poa;
    state.plot.poas = snap.poas || {};
    state.plot.nextDot = snap.nextDot || 1;
    for (const s of state.session.shots) {
      const old = snap.shots.find((x) => x.n === s.shot_num);
      s.px = old ? old.px : null;
      s.py = old ? old.py : null;
      if (s.px == null) {
        s.x_in = null;
        s.y_in = null;
      }
    }
    refreshPlottedOffsets();
    drawPlot();
    renderManual();
    renderMetrics();
  });
  $("resetPlot").addEventListener("click", () => {
    state.plot.cal = [];
    state.plot.poa = null;
    state.plot.poas = {};
    state.plot.nextDot = 1;
    state.plot.scale = null;
    state.plot.mode = "cal1";
    for (const s of state.session.shots) {
      s.px = s.py = s.x_in = s.y_in = null;
      s.plotted = false;
    }
    if ($("plotHint")) $("plotHint").textContent = "Click the first end of the calibration bar.";
    syncModebar();
    drawPlot();
    renderManual();
    renderMetrics();
  });
  $("zoomIn").addEventListener("click", () => {
    state.plot.zoom *= 1.2;
    drawPlot();
  });
  $("zoomOut").addEventListener("click", () => {
    state.plot.zoom /= 1.2;
    drawPlot();
  });
  $("dlCsv").addEventListener("click", () => downloadText("loadie-nodie.csv", buildNodieCsv(state.session), "text/csv"));
  $("dlGrt").addEventListener("click", () => {
    const spec = resolveCartridge(state.db, state.session.cartridge);
    downloadText("loadie-session.grtload", buildGrtloadXml(state.session, spec), "application/xml");
  });
  $("saveJson").addEventListener("click", () => {
    persist();
    downloadText("loadie-session.json", JSON.stringify(state.session, null, 2), "application/json");
  });
  $("importJson").addEventListener("change", async (e) => {
    const f = e.target.files[0];
    if (!f) return;
    try {
      const obj = JSON.parse(await f.text());
      if (!obj || typeof obj !== "object" || Array.isArray(obj)) {
        throw new Error("not a session object");
      }
      applySanitizedSession(obj);
      writeForm();
      applyLayoutChoice(state.session.targetLayout || "multi6");
      persist();
      renderGmp();
      if (state.session.shots.length) {
        renderSheet();
        renderManual();
        renderMetrics();
      }
      renderTargetPack();
      showErr("");
    } catch {
      showErr(`${f.name} is not a Loadie session JSON file.`);
    } finally {
      e.target.value = "";
    }
  });
  document.querySelectorAll("input, select, textarea").forEach((el) => el.addEventListener("change", persist));
}

async function boot() {
  const [table, originals] = await Promise.all([
    fetch("./data/cartridge_table.json").then((r) => r.json()),
    fetch("./data/originals.json").then((r) => r.json()),
  ]);
  state.db = buildCartridgeDb(table, originals);
  loadStored();
  writeForm();
  updateCooling();
  updateSeated();
  bind();
  applyLayoutChoice(currentLayout());
  renderTargetPack();
  window.LoadieTest = {
    state,
    SAMPLE,
    SAMPLE6,
    imageToClient,
    setStep,
    setPlotImage,
    sampleTargetDataUrl,
    sampleMultiTargetDataUrl,
    renderWindows,
    renderGmp,
    clearGmpComparison,
    removeGmpCard,
    clearAllSession,
    renderMetrics,
    renderTargetPack,
    currentTargetSvg,
    currentTargetSheets,
    perDotStats,
    sharedPoaOverlayPoints,
  };
}

boot().catch((e) => showErr(e.message));
