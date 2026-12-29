/**
 * Printable US Letter (8.5 × 11 in) vector target pack.
 * Coordinates are inches. Loadie never invents a powder charge; labels come
 * only from the shooter's Step 3 sheet (or stay as Dot N).
 */

export const PAGE_W = 8.5;
export const PAGE_H = 11;
export const PAGE_MARGIN = 0.25;
export const CAL_BAR_IN = 5.0;

export const AIM_COLORS = {
  red: { id: "red", label: "Red", fill: "#d91e18" },
  green: { id: "green", label: "Green", fill: "#00a651" },
  bw: { id: "bw", label: "Black outline (B&W)", fill: "none" },
};

export function resolveAimColor(id) {
  return AIM_COLORS[id] || AIM_COLORS.red;
}

export const LAYOUTS = {
  ladder: { id: "ladder", label: "Ladder Target (1 POA)", dots: 1 },
  confirm2: { id: "confirm2", label: "Confirmation Target (2 POA)", dots: 2 },
  multi6: { id: "multi6", label: "Multi-Dot 6-dot sheet", dots: 6 },
  multi9: { id: "multi9", label: "Multi-Dot 9-dot sheet", dots: 9 },
};

const CAL = { x0: 1.75, x1: 6.75, y: 1.78 };

export function calBarGeometry() {
  return {
    knownInches: CAL_BAR_IN,
    y: CAL.y,
    a: { x: CAL.x0, y: CAL.y },
    b: { x: CAL.x1, y: CAL.y },
  };
}

export const SUPPORTED_DOT_COUNTS = [1, 2, 6, 9];

export function layoutDotCount(layout, customCount) {
  if (layout === "ladder") return 1;
  if (layout === "confirm2") return 2;
  if (layout === "multi6") return 6;
  if (layout === "multi9") return 9;
  if (layout === "custom") {
    const n = Math.trunc(Number(customCount) || 0);
    if (n === 2 || n === 6 || n === 9) return n;
    return 6;
  }
  return 1;
}

export function nearestSupportedDotCount(n) {
  const v = Math.trunc(Number(n) || 6);
  if (v <= 1) return 1;
  if (v === 2) return 2;
  if (v === 9) return 9;
  return 6;
}

export function targetControlsFromLayout(layout, customCount) {
  const n = layoutDotCount(layout, customCount);
  if (n <= 1) return { targetMode: "single", dotCount: 1, targetLayout: "ladder" };
  const supported = nearestSupportedDotCount(n);
  const targetLayout = supported === 2 ? "confirm2" : supported === 9 ? "multi9" : "multi6";
  return { targetMode: "multi", dotCount: supported, targetLayout };
}

export function layoutFromTargetControls(mode, dotCount) {
  if (mode !== "multi") return "ladder";
  const n = nearestSupportedDotCount(dotCount);
  if (n === 2) return "confirm2";
  if (n === 9) return "multi9";
  return "multi6";
}

export function layoutPositions(layout, customCount) {
  const n = layoutDotCount(layout, customCount);
  if (n === 1) {
    return [{ n: 1, cx: 4.25, cy: 6.55, half: 0.5, inner: 0.25 }];
  }
  if (n === 2) {
    return [
      { n: 1, cx: 2.55, cy: 6.55, half: 0.8, inner: 0.3 },
      { n: 2, cx: 5.95, cy: 6.55, half: 0.8, inner: 0.3 },
    ];
  }
  const cols = n <= 6 ? 2 : 3;
  const rows = Math.ceil(n / cols);
  const left = 0.45;
  const top = 2.2;
  const width = 7.6;
  const height = 8.7;
  const cw = width / cols;
  const ch = height / rows;
  const half = n <= 6 ? 0.5 : 0.42;
  const inner = n <= 6 ? 0.25 : 0.21;
  const dots = [];
  for (let i = 0; i < n; i++) {
    const c = i % cols;
    const r = Math.floor(i / cols);
    dots.push({
      n: i + 1,
      cx: left + cw * (c + 0.5),
      cy: top + ch * (r + 0.42),
      half,
      inner,
    });
  }
  return dots;
}

function xmlEsc(s) {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function fmt(n) {
  return (Math.round(n * 1000) / 1000).toString();
}

export function headerFromSession(session = {}, extras = {}) {
  const shots = session.shots || [];
  const charges = shots.map((s) => Number(s.charge_gr)).filter((c) => Number.isFinite(c));
  const chargeRange = charges.length
    ? `${Math.min(...charges).toFixed(2)}–${Math.max(...charges).toFixed(2)} gr`
    : "—";
  const date = extras.date || session.sessionDate || new Date().toISOString().slice(0, 10);
  const distance = extras.distance || session.rangeYd || 100;
  return {
    rifle: session.rifleName || "—",
    cartridge: session.cartridge || "—",
    bullet: [session.bulletName, session.bulletWeight ? `${session.bulletWeight} gr` : ""]
      .filter(Boolean)
      .join(" ") || "—",
    powder: session.powdersToTest || session.powder || "—",
    chargeRange,
    seating: session.seatNote || "—",
    date,
    distance: `${distance} yd`,
  };
}

function uniqueChargeLabels(shots) {
  const charges = [];
  for (const s of shots || []) {
    if (s.charge_gr == null || !Number.isFinite(Number(s.charge_gr))) continue;
    const key = Number(s.charge_gr).toFixed(2);
    if (!charges.includes(key)) charges.push(key);
  }
  return charges;
}

export function formatDotChargeLabel(charges) {
  if (!charges || !charges.length) return "";
  if (charges.length >= 3) {
    const nums = charges.map(Number);
    return `${Math.min(...nums).toFixed(2)}–${Math.max(...nums).toFixed(2)} gr`;
  }
  return `${charges.join("/")} gr`;
}

function distributeChargesAcrossDots(charges, totalDots) {
  const n = Math.max(1, Math.trunc(Number(totalDots) || charges.length || 1));
  const byDot = Array.from({ length: n }, () => []);
  charges.forEach((charge, idx) => {
    const dot = Math.min(idx + 1, n);
    byDot[dot - 1].push(charge);
  });
  return byDot;
}

export function totalPrintDots(shots, dotsPerSheet) {
  const per = Math.max(1, Math.trunc(Number(dotsPerSheet) || 1));
  const list = shots || [];
  const distinct = uniqueChargeLabels(list.filter((s) => s.charge_gr != null && Number.isFinite(Number(s.charge_gr))));
  let maxDot = 1;
  for (const s of list) {
    const d = Math.trunc(Number(s.target_dot) || 1);
    if (d > maxDot) maxDot = d;
  }
  return Math.max(per, distinct.length, maxDot);
}

export function sheetCountForShots(shots, dotsPerSheet) {
  const per = Math.max(1, Math.trunc(Number(dotsPerSheet) || 1));
  return Math.max(1, Math.ceil(totalPrintDots(shots, per) / per));
}

export function labelsFromShots(shots, powder, dotCount, startDot = 1) {
  const n = Math.max(1, Math.trunc(Number(dotCount) || 1));
  const start = Math.max(1, Math.trunc(Number(startDot) || 1));
  const list = shots || [];
  const charged = list.filter((s) => s.charge_gr != null && Number.isFinite(Number(s.charge_gr)));
  const distinct = uniqueChargeLabels(charged);
  const allOnDot1 = charged.length > 0 && charged.every((s) => Number(s.target_dot || 1) === 1);
  const totalDots = Math.max(n, distinct.length, totalPrintDots(list, n));
  const fallback = (n > 1 || start > 1) && allOnDot1 && distinct.length > 1;
  const fallbackDots = fallback ? distributeChargesAcrossDots(distinct, Math.max(totalDots, distinct.length)) : null;
  const labels = [];
  for (let i = 0; i < n; i++) {
    const d = start + i;
    let charges;
    if (n === 1 && start === 1) charges = distinct;
    else if (fallbackDots) charges = fallbackDots[d - 1] || [];
    else charges = uniqueChargeLabels(list.filter((s) => Number(s.target_dot || 1) === d));
    const bits = [`Dot ${d}`];
    const chargeText = formatDotChargeLabel(charges);
    if (chargeText) bits.push(chargeText);
    if (powder) bits.push(powder);
    labels.push({
      dot: d,
      text: bits.join(" · "),
      charges,
    });
  }
  return labels;
}

function diamondPoints(cx, cy, half) {
  return `${fmt(cx)},${fmt(cy - half)} ${fmt(cx + half)},${fmt(cy)} ${fmt(cx)},${fmt(cy + half)} ${fmt(cx - half)},${fmt(cy)}`;
}

function aimingMark(dot, aimColor = "red") {
  const { cx, cy, half, inner, n } = dot;
  const color = resolveAimColor(aimColor);
  const filled = color.fill !== "none";
  const pip = filled ? "#fff" : "#111";
  const o = half + 0.05;
  const arm = 0.11;
  const brackets = [
    `M ${fmt(cx - arm)} ${fmt(cy - o + arm * 0.15)} L ${fmt(cx)} ${fmt(cy - o - arm)} L ${fmt(cx + arm)} ${fmt(cy - o + arm * 0.15)}`,
    `M ${fmt(cx - arm)} ${fmt(cy + o - arm * 0.15)} L ${fmt(cx)} ${fmt(cy + o + arm)} L ${fmt(cx + arm)} ${fmt(cy + o - arm * 0.15)}`,
    `M ${fmt(cx - o + arm * 0.15)} ${fmt(cy - arm)} L ${fmt(cx - o - arm)} ${fmt(cy)} L ${fmt(cx - o + arm * 0.15)} ${fmt(cy + arm)}`,
    `M ${fmt(cx + o - arm * 0.15)} ${fmt(cy - arm)} L ${fmt(cx + o + arm)} ${fmt(cy)} L ${fmt(cx + o - arm * 0.15)} ${fmt(cy + arm)}`,
  ];
  return `
    <g class="aim" data-dot="${n}" data-cx="${fmt(cx)}" data-cy="${fmt(cy)}" data-aim-color="${color.id}" data-aim-fill="${color.fill}">
      <polygon points="${diamondPoints(cx, cy, half)}" fill="none" stroke="#111" stroke-width="0.018"/>
      <polygon class="aim-fill" points="${diamondPoints(cx, cy, inner)}" fill="${color.fill}" stroke="#111" stroke-width="0.012"/>
      <line x1="${fmt(cx - inner * 0.55)}" y1="${fmt(cy)}" x2="${fmt(cx + inner * 0.55)}" y2="${fmt(cy)}" stroke="${pip}" stroke-width="0.008"/>
      <line x1="${fmt(cx)}" y1="${fmt(cy - inner * 0.55)}" x2="${fmt(cx)}" y2="${fmt(cy + inner * 0.55)}" stroke="${pip}" stroke-width="0.008"/>
      ${brackets.map((d) => `<path d="${d}" fill="none" stroke="#111" stroke-width="0.016"/>`).join("")}
      <circle cx="${fmt(cx)}" cy="${fmt(cy)}" r="0.016" fill="${pip}" stroke="#111" stroke-width="0.006"/>
    </g>`;
}

function gridLines() {
  const lines = [];
  for (let x = PAGE_MARGIN; x <= PAGE_W - PAGE_MARGIN + 1e-9; x += 1) {
    lines.push(
      `<line x1="${fmt(x)}" y1="2.12" x2="${fmt(x)}" y2="${fmt(PAGE_H - PAGE_MARGIN)}" stroke="#c8c2b4" stroke-width="0.008"/>`,
    );
  }
  for (let y = 3; y <= PAGE_H - PAGE_MARGIN + 1e-9; y += 1) {
    lines.push(
      `<line x1="${fmt(PAGE_MARGIN)}" y1="${fmt(y)}" x2="${fmt(PAGE_W - PAGE_MARGIN)}" y2="${fmt(y)}" stroke="#c8c2b4" stroke-width="0.008"/>`,
    );
  }
  return `<g class="grid" data-grid-in="1.0">${lines.join("")}</g>`;
}

function calibrationBar() {
  const { a, b, y } = calBarGeometry();
  const ticks = [];
  for (let i = 0; i <= 5; i++) {
    const x = a.x + i;
    const major = i === 0 || i === 5;
    ticks.push(
      `<line x1="${fmt(x)}" y1="${fmt(y - (major ? 0.16 : 0.11))}" x2="${fmt(x)}" y2="${fmt(y + (major ? 0.16 : 0.11))}" stroke="#111" stroke-width="${major ? 0.02 : 0.014}"/>`,
    );
    ticks.push(
      `<text x="${fmt(x)}" y="${fmt(y + 0.32)}" text-anchor="middle" font-size="0.11" font-family="ui-sans-serif, system-ui, sans-serif" fill="#111">${i}"</text>`,
    );
  }
  const cross = (p) => `
    <g class="cal-end" data-x="${fmt(p.x)}" data-y="${fmt(p.y)}">
      <line x1="${fmt(p.x - 0.12)}" y1="${fmt(p.y)}" x2="${fmt(p.x + 0.12)}" y2="${fmt(p.y)}" stroke="#111" stroke-width="0.018"/>
      <line x1="${fmt(p.x)}" y1="${fmt(p.y - 0.12)}" x2="${fmt(p.x)}" y2="${fmt(p.y + 0.12)}" stroke="#111" stroke-width="0.018"/>
    </g>`;
  return `
    <g class="cal-bar" data-cal-inches="5.0" data-x0="${fmt(a.x)}" data-x1="${fmt(b.x)}" data-y="${fmt(y)}">
      <text x="${fmt(PAGE_W / 2)}" y="${fmt(y - 0.24)}" text-anchor="middle" font-size="0.11" font-family="ui-sans-serif, system-ui, sans-serif" fill="#111">5.0&quot; calibration bar — click the end crosshairs in Step 4</text>
      <line x1="${fmt(a.x)}" y1="${fmt(y)}" x2="${fmt(b.x)}" y2="${fmt(y)}" stroke="#111" stroke-width="0.035"/>
      ${ticks.join("")}
      ${cross(a)}
      ${cross(b)}
    </g>`;
}

function headerBlock(header, layoutLabel, sheetLabel) {
  const h = header || {};
  const line = (y, text, size = 0.125, weight = "500") =>
    `<text x="${fmt(PAGE_MARGIN + 0.05)}" y="${fmt(y)}" font-size="${size}" font-weight="${weight}" font-family="ui-sans-serif, system-ui, sans-serif" fill="#111">${xmlEsc(text)}</text>`;
  const title = sheetLabel ? `Loadie target pack  ·  ${layoutLabel}  ·  ${sheetLabel}` : `Loadie target pack  ·  ${layoutLabel}`;
  return `
    <g class="session-header" data-rifle="${xmlEsc(h.rifle)}" data-cartridge="${xmlEsc(h.cartridge)}">
      ${line(0.44, title, 0.16, "700")}
      ${line(0.62, `Rifle: ${h.rifle || "—"}     Cartridge: ${h.cartridge || "—"}`)}
      ${line(0.78, `Bullet: ${h.bullet || "—"}     Powder: ${h.powder || "—"}`)}
      ${line(0.94, `Charge range: ${h.chargeRange || "—"}     Seating: ${h.seating || "—"}`)}
      ${line(1.10, `Date: ${h.date || "—"}     Distance: ${h.distance || "—"}`)}
      ${line(1.28, `Print at 100% / Actual Size — do not use Fit to Page. The 5.0" bar must measure 5.0".`, 0.105, "600")}
    </g>`;
}

export function buildTargetSvg({
  layout = "ladder",
  customCount = 6,
  session = {},
  header = null,
  labels = null,
  date = null,
  aimColor = "red",
  sheetIndex = 0,
  sheetCount = 1,
} = {}) {
  const layoutId = LAYOUTS[layout] ? layout : layout === "custom" ? nearestSupportedDotCount(customCount) === 9 ? "multi9" : nearestSupportedDotCount(customCount) === 2 ? "confirm2" : "multi6" : "ladder";
  const dots = layoutPositions(layoutId, customCount);
  const n = dots.length;
  const sheets = Math.max(1, Math.trunc(Number(sheetCount) || 1));
  const sheet = Math.max(0, Math.min(sheets - 1, Math.trunc(Number(sheetIndex) || 0)));
  const startDot = sheet * n + 1;
  const layoutLabel =
    (LAYOUTS[layoutId] && LAYOUTS[layoutId].label) || `Multi-Dot ${n}-dot sheet`;
  const sheetLabel = sheets > 1 ? `Sheet ${sheet + 1} of ${sheets}` : "";
  const hdr = header || headerFromSession(session, { date });
  const powder = session.powdersToTest || session.powder || "";
  const labs = labels || labelsFromShots(session.shots || [], powder, n, startDot);
  const marks = dots
    .map((dot, i) => {
      const globalDot = startDot + i;
      const lab = labs.find((l) => l.dot === globalDot) || { text: `Dot ${globalDot}` };
      const labelY = dot.cy + dot.half + 0.28;
      const mark = aimingMark({ ...dot, n: globalDot }, aimColor);
      return `${mark}
      <text x="${fmt(dot.cx)}" y="${fmt(labelY)}" text-anchor="middle" font-size="0.12" font-weight="700" font-family="ui-sans-serif, system-ui, sans-serif" fill="#111">${xmlEsc(lab.text)}</text>`;
    })
    .join("");

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="8.5in" height="11in" viewBox="0 0 8.5 11" data-layout="${layoutId}" data-dot-count="${n}" data-sheet="${sheet + 1}" data-sheet-count="${sheets}" data-start-dot="${startDot}" data-cal-inches="5.0" data-aim-color="${resolveAimColor(aimColor).id}">
  <rect x="0" y="0" width="8.5" height="11" fill="#fff"/>
  <rect x="${PAGE_MARGIN}" y="${PAGE_MARGIN}" width="${PAGE_W - PAGE_MARGIN * 2}" height="${PAGE_H - PAGE_MARGIN * 2}" fill="none" stroke="#ddd" stroke-width="0.01"/>
  ${headerBlock(hdr, layoutLabel, sheetLabel)}
  ${calibrationBar()}
  ${gridLines()}
  ${marks}
  <text x="${fmt(PAGE_W / 2)}" y="${fmt(PAGE_H - 0.12)}" text-anchor="middle" font-size="0.09" font-family="ui-sans-serif, system-ui, sans-serif" fill="#333">Loadie · MIT · print at 100% / Actual Size · 1.0&quot; grid · high-vis center diamonds${sheetLabel ? ` · ${xmlEsc(sheetLabel)}` : ""}</text>
</svg>
`;
}

export function buildTargetSheets(opts = {}) {
  const layout = opts.layout || "ladder";
  const customCount = opts.customCount;
  const session = opts.session || {};
  const per = layoutDotCount(layout, customCount);
  const sheets = sheetCountForShots(session.shots || [], per);
  const out = [];
  for (let i = 0; i < sheets; i++) {
    out.push(
      buildTargetSvg({
        ...opts,
        layout,
        customCount,
        session,
        sheetIndex: i,
        sheetCount: sheets,
      }),
    );
  }
  return out;
}

export function targetSvgFilename(layout, customCount, sheetCount = 1) {
  const n = layoutDotCount(layout, customCount);
  const sheets = Math.max(1, Math.trunc(Number(sheetCount) || 1));
  const suffix = sheets > 1 ? `-${sheets}sheets` : "";
  if (n === 1) return `loadie-ladder-target${suffix}.svg`;
  if (n === 2) return `loadie-confirmation-target${suffix}.svg`;
  return `loadie-multidot-${n}${suffix}.svg`;
}
