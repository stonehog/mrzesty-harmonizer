import { buildCartridgeDb, getCartridgeSpec, resolveCartridge, searchCartridges } from "./cartridges.js";
import { computeVelocityWindows, coolingCadence, targetSeatedMeasurement } from "./engine.js";
import { applyGrtloadMeta, detectKind, parseGmpResults, parseGrtload, scorePowderFile } from "./gmp.js";
import { candidatePowders } from "./powders.js";
import { buildLadderFromImportedCharges, buildLadderFromUser } from "./ladder.js";
import { sessionVelocityStats, SD_NOTE } from "./stats.js";
import { clusterColors, detectSweetSpots, groupMetrics, inchesPerPixel, pixelToInches } from "./target.js";
import { buildGrtloadXml, buildNodieCsv, downloadText } from "./export.js";
import { SAMPLE, sampleTargetDataUrl } from "./sampleTarget.js";

const STORE = "loadie.v1.session";

const $ = (id) => document.getElementById(id);
const state = {
  db: null,
  session: defaultSession(),
  windows: null,
  gmpScores: [],
  importedCharges: [],
  plot: {
    img: null,
    mode: "cal1",
    cal: [],
    poa: null,
    scale: null,
    zoom: 1,
    panX: 0,
    panY: 0,
    history: [],
  },
};

function defaultSession() {
  return {
    rifleName: "",
    cartridge: "6.5 Creedmoor",
    barrelLength: 24,
    contour: "Medium",
    twist: "",
    h2o: "",
    bulletName: "",
    bulletWeight: 140,
    landsType: "CBTO",
    lands: "",
    jump: 0.02,
    brass: "",
    firings: 0,
    primer: "",
    powder: "",
    brassCheck: {},
    startCharge: "",
    maxCharge: "",
    increment: 0.2,
    shotsPer: 1,
    seatNote: "",
    powdersToTest: "",
    rangeYd: 100,
    shots: [],
    ladderSource: null,
  };
}

function showErr(msg) {
  const el = $("err");
  if (!msg) {
    el.style.display = "none";
    el.textContent = "";
    return;
  }
  el.style.display = "block";
  el.textContent = msg;
}

function readForm() {
  const s = state.session;
  s.rifleName = $("rifleName").value.trim();
  s.cartridge = $("cartridge").value.trim();
  s.barrelLength = Number($("barrelLength").value);
  s.contour = $("contour").value;
  s.twist = $("twist").value.trim();
  s.h2o = $("h2o").value;
  s.bulletName = $("bulletName").value.trim();
  s.bulletWeight = Number($("bulletWeight").value);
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
  s.brassCheck = {};
  document.querySelectorAll("#brassCheck input").forEach((inp) => {
    s.brassCheck[inp.dataset.k] = inp.checked;
  });
}

function writeForm() {
  const s = state.session;
  $("rifleName").value = s.rifleName || "";
  $("cartridge").value = s.cartridge || "";
  $("barrelLength").value = s.barrelLength ?? 24;
  $("contour").value = s.contour || "Medium";
  $("twist").value = s.twist || "";
  $("h2o").value = s.h2o ?? "";
  $("bulletName").value = s.bulletName || "";
  $("bulletWeight").value = s.bulletWeight ?? "";
  $("landsType").value = s.landsType || "CBTO";
  $("lands").value = s.lands ?? "";
  $("jump").value = s.jump ?? 0.02;
  $("brass").value = s.brass || "";
  $("firings").value = s.firings ?? 0;
  $("primer").value = s.primer || "";
  $("powder").value = s.powder || "";
  $("startCharge").value = s.startCharge ?? "";
  $("maxCharge").value = s.maxCharge ?? "";
  $("increment").value = s.increment ?? 0.2;
  $("shotsPer").value = s.shotsPer ?? 1;
  $("seatNote").value = s.seatNote || "";
  $("powdersToTest").value = s.powdersToTest || s.powder || "";
  $("rangeYd").value = s.rangeYd ?? 100;
  document.querySelectorAll("#brassCheck input").forEach((inp) => {
    inp.checked = !!(s.brassCheck && s.brassCheck[inp.dataset.k]);
  });
}

function persist() {
  readForm();
  const dump = { ...state.session, shots: state.session.shots, gmpScores: state.gmpScores };
  localStorage.setItem(STORE, JSON.stringify(dump));
}

function loadStored() {
  try {
    const raw = localStorage.getItem(STORE);
    if (!raw) return;
    const obj = JSON.parse(raw);
    state.session = { ...defaultSession(), ...obj };
    state.gmpScores = obj.gmpScores || [];
  } catch {
    /* ignore */
  }
}

function setStep(n) {
  document.querySelectorAll(".tab").forEach((t) => t.classList.toggle("on", t.dataset.step === String(n)));
  document.querySelectorAll(".panel").forEach((p) => p.classList.toggle("on", p.id === `panel-${n}`));
  if (n === 2) renderWindows();
  if (n === 3) renderSheet();
  if (n === 4) {
    renderManual();
    renderMetrics();
    drawPlot();
  }
  if (n === 5) renderHandoff();
}

function updateCooling() {
  const c = coolingCadence($("contour").value);
  $("coolNote").innerHTML = `<strong>Cooling cadence (${$("contour").value}):</strong> ${c.between} ${c.string}`;
}

function updateSeated() {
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
  const cls = badge === "pass" ? "good" : badge === "marginal" ? "warn" : "bad";
  return `<span class="pill ${cls}">${badge}</span>`;
}

function renderWindows() {
  readForm();
  const spec = resolveCartridge(state.db, state.session.cartridge) || getCartridgeSpec(state.db, state.session.cartridge || "6.5 Creedmoor");
  state.session.cartridge = spec.name.startsWith("Other:") ? state.session.cartridge : spec.name;
  $("cartridge").value = state.session.cartridge;
  const win = computeVelocityWindows(state.db, {
    cartridge: spec.name,
    bulletWeightGr: state.session.bulletWeight || spec.default_bullet_gr || 140,
    barrelLengthIn: state.session.barrelLength || spec.default_barrel_in || 24,
    barrelContour: state.session.contour,
    caseH2oGr: state.session.h2o ? Number(state.session.h2o) : null,
  });
  state.windows = win;
  const box = $("windowsBox");
  if (!win.available) {
    const times = (win.obt.obt_times_only || [])
      .map((n) => `<tr><td>${n.node}</td><td>${n.time_ms} ms</td><td>${n.description}</td></tr>`)
      .join("");
    box.innerHTML = `<p class="note">${win.picks.basic_note}</p>
      <div class="scroll"><table class="tbl"><thead><tr><th>Node</th><th>OBT time</th><th></th></tr></thead><tbody>${times}</tbody></table></div>`;
  } else {
    const card = (kind, row, note, fuel) => {
      if (!row) return `<div class="pick ${fuel ? "fuel" : ""}"><div class="kind">${kind}</div><p class="muted">${note || "No window"}</p></div>`;
      return `<div class="pick ${fuel ? "fuel" : ""}"><div class="kind">${kind}</div>
        <div class="speed">${row.target_fps_59f} <small>fps</small></div>
        <div class="muted">${row.node} · ${row.window_fps}</div>
        <div>Est. ${row.est_psi.toLocaleString()} psi · ${row.pct_of_limit}% of max</div>
        ${note ? `<p class="note">${note}</p>` : ""}</div>`;
    };
    const rows = win.targets
      .map(
        (r) => `<tr class="${r.over_limit ? "muted" : ""}"><td>${r.node}</td><td>${r.time_ms} ms</td><td>${r.window_fps}</td>
        <td>${r.est_psi.toLocaleString()}</td><td>${r.pct_of_limit}%</td><td>${r.over_limit ? "Over limit" : ""}</td></tr>`,
      )
      .join("");
    box.innerHTML = `<div class="picks">
      ${card("Daily Driver", win.picks.daily_driver, win.picks.daily_note)}
      ${card("Sports Car", win.picks.sports_car, win.picks.sports_car_note)}
      ${card("Top Fuel", win.picks.top_fuel, win.picks.top_fuel_note, true)}
    </div>
    <p class="note">${win.policy}</p>
    <div class="scroll"><table class="tbl"><thead><tr><th>Node</th><th>OBT</th><th>Window</th><th>Est. psi</th><th>% max</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>`;
  }

  const cand = candidatePowders(spec);
  $("powderBox").innerHTML = `<p class="note"><strong>${cand.class_label}</strong> · burn-rate band: ${cand.burn_band}. ${cand.note}</p>` +
    cand.powders
      .map((p) => `<div class="powder-card"><strong>${p.name}</strong> · ${p.burn}<div class="muted">${p.temp}</div></div>`)
      .join("");
  renderGmp();
}

function renderGmp() {
  const box = $("gmpBox");
  if (!state.gmpScores.length) {
    box.innerHTML = `<p class="note">No GMP files loaded yet.</p>`;
    return;
  }
  box.innerHTML = state.gmpScores
    .map((p) => {
      const rows = p.rows
        .map(
          (r) => `<tr><td>${r.charge_gr ?? "—"}</td><td>${r.burn_ratio_pct ?? "—"} ${pill(r.burn_badge)}</td>
          <td>${r.load_ratio_pct ?? "—"} ${pill(r.fill_badge)}</td>
          <td>${r.peak_psi ?? "—"} / ${r.pct_of_max ?? "—"}% ${pill(r.pressure_badge)}</td>
          <td>${pill(r.overall)}</td></tr>`,
        )
        .join("");
      return `<div class="powder-card"><strong>${p.powder_name}</strong> ${pill(p.overall)}
        <span class="badge gmp">${p.label}</span>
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
      <td>#${sh.shot_num}</td>
      <td>${Number(sh.charge_gr).toFixed(2)}</td>
      <td>${sh.target_dot}</td>
      <td><input data-i="${i}" data-f="velocity_fps" type="number" step="0.1" value="${sh.velocity_fps ?? ""}" /></td>
      <td><input data-i="${i}" data-f="pressure_flat_primer" type="checkbox" ${sh.pressure_flat_primer ? "checked" : ""} /></td>
      <td><input data-i="${i}" data-f="pressure_ejector" type="checkbox" ${sh.pressure_ejector ? "checked" : ""} /></td>
      <td><input data-i="${i}" data-f="pressure_bolt" type="checkbox" ${sh.pressure_bolt ? "checked" : ""} /></td>
      <td><input data-i="${i}" data-f="notes" type="text" value="${sh.notes || ""}" /></td>
    </tr>`,
    )
    .join("");
  $("sheetBox").innerHTML = `<div class="sheet-print">
    <h3>Bench &amp; Range Sheet</h3>
    <p>${s.rifleName || "Rifle"} · ${s.cartridge} · ${s.bulletName || ""} ${s.bulletWeight || ""} gr · ${s.barrelLength}" ${s.contour}<br/>
    Powder: ${s.powdersToTest || s.powder || "—"} · Brass: ${s.brass || "—"} · Primer: ${s.primer || "—"} · Seating: ${s.seatNote || "—"}<br/>
    Charges on this sheet came from ${s.ladderSource === "imported" ? "your imported GMP / GRT file" : "the start / max / increment you entered"}.</p>
    <div class="scroll"><table class="tbl" id="shotTable"><thead><tr>
      <th>Shot</th><th>Charge (gr)</th><th>Dot #</th><th>Velocity (fps)</th><th>Flat primer</th><th>Ejector</th><th>Heavy bolt</th><th>Notes</th>
    </tr></thead><tbody>${rows}</tbody></table></div></div>`;
  $("shotTable").querySelectorAll("input").forEach((inp) => {
    inp.addEventListener("change", () => {
      const sh = state.session.shots[Number(inp.dataset.i)];
      if (inp.type === "checkbox") sh[inp.dataset.f] = inp.checked;
      else if (inp.dataset.f === "velocity_fps") sh.velocity_fps = inp.value === "" ? null : Number(inp.value);
      else sh[inp.dataset.f] = inp.value;
      persist();
    });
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
  mark(p.poa, "#7aa2ff", "POA");
  const colored = clusterColors(state.session.shots || []);
  for (const s of state.session.shots || []) {
    if (s.px == null) continue;
    const col = (colored.find((c) => c.shot_num === s.shot_num) || {}).color || "#4ade80";
    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.arc(s.px, s.py, 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#fff";
    ctx.font = `${13 / p.zoom}px sans-serif`;
    ctx.fillText(`#${s.shot_num} ${s.charge_gr != null ? Number(s.charge_gr).toFixed(1) : ""}`, s.px + 8, s.py - 8);
  }
  if (p.poa && p.scale) {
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
  if (p.poa && p.scale) {
    const inches = pixelToInches(pt, p.poa, p.scale);
    shot.x_in = Math.round(inches.x * 1000) / 1000;
    shot.y_in = Math.round(inches.y * 1000) / 1000;
    shot.plotted = true;
  }
}

function onPlotClick(evt) {
  if (!state.plot.img) return;
  const pt = canvasPoint(evt);
  const p = state.plot;
  p.history.push(JSON.stringify({ cal: p.cal, poa: p.poa, shots: state.session.shots.map((s) => ({ n: s.shot_num, px: s.px, py: s.py })) }));
  if (p.mode === "cal1") {
    p.cal = [pt];
    p.mode = "cal2";
    $("plotHint").textContent = "Click the second calibration point.";
  } else if (p.mode === "cal2") {
    p.cal[1] = pt;
    try {
      p.scale = inchesPerPixel(p.cal[0], p.cal[1], Number($("knownIn").value) || 1);
      p.mode = "poa";
      $("plotHint").textContent = `Scale set: ${(1 / p.scale).toFixed(1)} px/in. Click POA.`;
    } catch (e) {
      showErr(e.message);
    }
  } else if (p.mode === "poa") {
    p.poa = pt;
    p.mode = "shot";
    $("plotHint").textContent = "Click shot #1, then each later shot in firing order.";
    for (const s of state.session.shots || []) if (s.px != null) applyShotPixel(s, { x: s.px, y: s.py });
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
    applyShotPixel(state.session.shots[idx], pt);
    const left = nextShotIndex();
    $("plotHint").textContent = left < 0 ? "All shots plotted." : `Click shot #${state.session.shots[left].shot_num}.`;
  }
  document.querySelectorAll("#modebar .btn").forEach((b) => b.classList.toggle("on", b.dataset.mode === p.mode));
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
      <td>#${s.shot_num}</td><td>${s.charge_gr != null ? Number(s.charge_gr).toFixed(2) : ""}</td>
      <td><input data-i="${i}" data-f="x_in" type="number" step="0.001" value="${s.x_in ?? ""}" /></td>
      <td><input data-i="${i}" data-f="y_in" type="number" step="0.001" value="${s.y_in ?? ""}" /></td>
      <td><input data-i="${i}" data-f="velocity_fps" type="number" step="0.1" value="${s.velocity_fps ?? ""}" /></td>
      <td>${[s.pressure_flat_primer && "flat", s.pressure_ejector && "ejector", s.pressure_bolt && "bolt"].filter(Boolean).join(", ") || "—"}</td>
    </tr>`,
    )
    .join("");
  $("manualBox").innerHTML = `<table class="tbl"><thead><tr><th>Shot</th><th>Charge</th><th>X (in)</th><th>Y (in)</th><th>fps</th><th>Pressure signs</th></tr></thead><tbody>${rows}</tbody></table>`;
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
  const cell = (l, v) => `<div class="stat"><div class="l">${l}</div><div class="v">${v ?? "—"}</div></div>`;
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
          (w) => `<div class="powder-card"><strong>Shots #${w.shot_from}–#${w.shot_to}</strong> · charges ${w.charge_from}–${w.charge_to} gr
          <div>Vertical ${w.vertical_moa} MOA · mean radius ${w.mean_radius_moa} MOA${w.velocity_avg ? ` · avg ${w.velocity_avg} fps` : ""}</div>
          <div class="muted">${w.note}</div>
          ${w.pressure_flags.length ? `<div class="pill warn">Pressure signs: ${w.pressure_flags.join("; ")}</div>` : ""}</div>`,
        )
        .join("")
    : `<p class="note">Plot at least three adjacent ladder shots to look for a tight POI window.</p>`;
}

function renderHandoff() {
  $("csvPreview").textContent = buildNodieCsv(state.session);
}

async function handleFiles(files, preferGrt) {
  showErr("");
  const spec = resolveCartridge(state.db, $("cartridge").value) || getCartridgeSpec(state.db, $("cartridge").value || "6.5 Creedmoor");
  const maxPsi = spec.saami_max_psi;
  for (const file of files) {
    const text = await file.text();
    const kind = detectKind(text, file.name);
    if (kind === "grtload") {
      const parsed = parseGrtload(text, file.name);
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
      const charges = parsed.shots.map((s) => s.charge_gr).filter((c) => c != null);
      if (charges.length) state.importedCharges = charges;
      persist();
    } else if (kind === "gmp_results") {
      const parsed = parseGmpResults(text, file.name);
      const scored = scorePowderFile(parsed, maxPsi);
      state.gmpScores = state.gmpScores.filter((g) => g.filename !== file.name).concat([scored]);
      const charges = parsed.rows.map((r) => r.charge_gr).filter((c) => c != null);
      if (charges.length) state.importedCharges = charges;
    } else if (!preferGrt) {
      throw new Error(`${file.name} is not a .grtload or GMP JSON/XML results file.`);
    }
  }
  renderGmp();
}

function bind() {
  document.querySelectorAll(".tab").forEach((t) => t.addEventListener("click", () => setStep(Number(t.dataset.step))));
  $("toStep2").addEventListener("click", () => {
    persist();
    setStep(2);
  });
  $("contour").addEventListener("change", () => {
    updateCooling();
    persist();
  });
  ["lands", "jump", "landsType"].forEach((id) => $(id).addEventListener("input", updateSeated));
  $("cartridge").addEventListener("input", () => renderCartList($("cartridge").value));
  $("cartridge").addEventListener("focus", () => renderCartList($("cartridge").value));
  $("cartridge").addEventListener("blur", () => setTimeout(() => ($("cartList").hidden = true), 150));
  $("grtFile1").addEventListener("change", async (e) => {
    try {
      await handleFiles([...e.target.files], true);
    } catch (err) {
      showErr(err.message);
    }
  });
  $("gmpFiles").addEventListener("change", async (e) => {
    try {
      await handleFiles([...e.target.files], false);
      persist();
    } catch (err) {
      showErr(err.message);
    }
  });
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
      state.session.ladderSource = "user";
      persist();
      renderSheet();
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
      state.session.ladderSource = "imported";
      persist();
      renderSheet();
    } catch (e) {
      showErr(e.message);
    }
  });
  $("printSheet").addEventListener("click", () => window.print());
  $("useSample").addEventListener("click", async () => {
    await setPlotImage(sampleTargetDataUrl());
    $("plotHint").textContent = "Sample target loaded. Calibrate the 1.00 in grid, then POA, then shots.";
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
    for (const s of state.session.shots) {
      const old = snap.shots.find((x) => x.n === s.shot_num);
      s.px = old ? old.px : null;
      s.py = old ? old.py : null;
      if (s.px == null) {
        s.x_in = null;
        s.y_in = null;
      }
    }
    drawPlot();
    renderManual();
    renderMetrics();
  });
  $("resetPlot").addEventListener("click", () => {
    state.plot.cal = [];
    state.plot.poa = null;
    state.plot.scale = null;
    state.plot.mode = "cal1";
    for (const s of state.session.shots) {
      s.px = s.py = s.x_in = s.y_in = null;
      s.plotted = false;
    }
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
    state.session = { ...defaultSession(), ...JSON.parse(await f.text()) };
    writeForm();
    persist();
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
  window.LoadieTest = {
    state,
    SAMPLE,
    imageToClient,
    setStep,
    setPlotImage,
    sampleTargetDataUrl,
    renderWindows,
    renderMetrics,
  };
}

boot().catch((e) => showErr(e.message));
