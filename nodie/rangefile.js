// Nodie range-file helpers (phase 1): the velocity graph (plain SVG) and the .xlsx workbook builder.
// Pure functions, no DOM needed: the page, the static build and the Node test-suite all load this same file.
const rfEsc = s => String(s ?? '').replace(/[&<>"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const rfNodeName = n => String(n).replace(' (Half)', '\u00bd').replace('.5\u00bd', '\u00bd');

const CHART_THEMES = {
  dark:  { bg: '#161618', text: '#f4f4f5', muted: '#a1a1aa', grid: '#2a2a2e', axis: '#3a3a40', accent: '#7aa2ff', hunt: '#fbbf24',
           good: '#4ade80', warn: '#fbbf24', bad: '#f87171', fuel: '#fb923c', win: 0.16 },
  light: { bg: '#ffffff', text: '#111827', muted: '#4b5563', grid: '#e5e7eb', axis: '#9ca3af', accent: '#2563eb', hunt: '#b45309',
           good: '#16a34a', warn: '#d97706', bad: '#dc2626', fuel: '#c2410c', win: 0.20 },
};
const numFmt1 = n => Number(n).toLocaleString(undefined, { minimumFractionDigits: 1, maximumFractionDigits: 1 });

function niceTicks(lo, hi, target) {
  const span = hi - lo, raw = span / Math.max(1, target);
  const mag = Math.pow(10, Math.floor(Math.log10(raw))), f = raw / mag;
  const step = (f < 1.5 ? 1 : f < 3.5 ? 2 : f < 7.5 ? 5 : 10) * mag;
  const out = []; for (let v = Math.ceil(lo / step) * step; v <= hi + 1e-9; v += step) out.push(+v.toFixed(6));
  return out;
}

// c: one entry of export.charts. theme: 'dark' | 'light'. Returns an SVG string.
function buildChartSVG(c, theme, W = 720, Hh = 380) {
  const T = CHART_THEMES[theme] || CHART_THEMES.dark;
  const L = 62, R = 128, Tp = 46, B = 62, pw = W - L - R, ph = Hh - Tp - B;
  const gmpPts = (c.gmp_modeled || []).filter(p => p && p.v != null);
  const ys = [...c.shots.map(s => s.v), ...c.points.flatMap(p => [p.min, p.max]), ...gmpPts.map(p => p.v)];
  let y0 = Math.min(...ys), y1 = Math.max(...ys);
  for (const w of c.windows) if (w.pick) { y0 = Math.min(y0, w.lo); y1 = Math.max(y1, w.hi); }
  const pad = Math.max(12, (y1 - y0) * 0.08); y0 -= pad; y1 += pad;
  const xv = [...c.shots.map(s => s.x)];
  let x0 = Math.min(...xv), x1 = Math.max(...xv);
  if (c.mode === 'shot') { x0 = Math.min(x0, 1) - 0.5; x1 = Math.max(x1, 1) + 0.5; }
  else if (x1 - x0 < 1e-9) { x0 -= 0.5; x1 += 0.5; }
  else { const px = (x1 - x0) * 0.06; x0 -= px; x1 += px; }
  const X = v => L + (v - x0) / (x1 - x0) * pw, Y = v => Tp + (1 - (v - y0) / (y1 - y0)) * ph;
  const e = rfEsc, f0 = v => Number(v).toLocaleString(undefined, { maximumFractionDigits: 0 });
  let g = '';
  // gridlines + y ticks
  for (const t of niceTicks(y0, y1, 6)) g += `<line x1="${L}" x2="${L + pw}" y1="${Y(t)}" y2="${Y(t)}" stroke="${T.grid}"/><text x="${L - 8}" y="${Y(t) + 4}" text-anchor="end" font-size="11" fill="${T.muted}">${f0(t)}</text>`;
  // x ticks
  let xt;
  if (c.mode === 'shot') xt = c.shots.length <= 14 ? c.shots.map(s => s.x) : niceTicks(x0, x1, 8);
  else { const u = [...new Set(c.shots.map(s => s.x))].sort((a, b) => a - b); xt = u.length <= 14 ? u : niceTicks(x0, x1, 8); }
  for (const t of xt) g += `<line x1="${X(t)}" x2="${X(t)}" y1="${Tp + ph}" y2="${Tp + ph + 4}" stroke="${T.axis}"/><text x="${X(t)}" y="${Tp + ph + 17}" text-anchor="middle" font-size="11" fill="${T.muted}">${c.mode === 'shot' ? t : numFmt1(t)}</text>`;
  // node windows (clipped to the plot)
  let wins = '', labels = '';
  for (const w of c.windows) {
    if (w.hi < y0 || w.lo > y1) continue;
    const top = Math.max(Tp, Y(w.hi)), bot = Math.min(Tp + ph, Y(w.lo)), col = T[w.level];
    const pickCol = w.pick.includes('Top Fuel') ? T.fuel : (w.pick.includes('Sports Car') && !w.pick.includes('Daily') ? T.hunt : T.accent);
    wins += `<rect x="${L}" y="${top}" width="${pw}" height="${Math.max(2, bot - top)}" fill="${col}" fill-opacity="${w.pick ? T.win * 1.9 : T.win}"${w.pick ? ` stroke="${pickCol}" stroke-width="1.5" stroke-dasharray="5 3"` : ''}><title>${e(rfNodeName(w.node))}: ${f0(w.lo)}–${f0(w.hi)} fps · ~${Math.round(w.pct)}% of max${w.over_limit ? ' · over the limit' : ''}${w.pick ? ' · ' + e(w.pick) : ''}</title></rect>`;
    const cy = Math.min(Tp + ph - 4, Math.max(Tp + 9, Y(w.center)));
    labels += `<text x="${L + pw + 8}" y="${cy + (w.pick ? -1 : 4)}" font-size="${w.pick ? 12 : 11}" font-weight="${w.pick ? 700 : 400}" fill="${w.pick ? pickCol : T.muted}">${e(rfNodeName(w.node))}${w.over_limit ? ' ✕' : ''}</text>`;
    if (w.pick) labels += `<text x="${L + pw + 8}" y="${cy + 12}" font-size="11" font-weight="600" fill="${pickCol}">${e(w.pick)}</text>`;
  }
  // data
  let data = '';
  if (c.mode === 'shot' && c.avg_line && c.avg_line.avg_fps != null) {
    const a = c.avg_line;
    if (a.es_fps != null) data += `<rect x="${L}" y="${Y(a.max_fps)}" width="${pw}" height="${Math.max(1, Y(a.min_fps) - Y(a.max_fps))}" fill="${T.accent}" fill-opacity=".10"/>`;
    data += `<line x1="${L}" x2="${L + pw}" y1="${Y(a.avg_fps)}" y2="${Y(a.avg_fps)}" stroke="${T.accent}" stroke-width="1.5" stroke-dasharray="6 4"/><text x="${L + 6}" y="${Y(a.avg_fps) - 5}" font-size="11" fill="${T.accent}">avg ${numFmt1(a.avg_fps)}${a.es_fps != null ? ` · ES ${numFmt1(a.es_fps)}` : ''}${a.sd_fps != null ? ` · SD ${numFmt1(a.sd_fps)}` : ''}</text>`;
  }
  if (c.mode === 'shot') {
    const br = c.breaks || [];
    for (const b of br) data += `<line x1="${X(b)}" x2="${X(b)}" y1="${Tp}" y2="${Tp + ph}" stroke="${T.axis}" stroke-dasharray="3 4" stroke-opacity=".7"/>`;
    if (c.shots.length > 1) {
      let seg = [], segs = [];
      for (let i = 0; i < c.shots.length; i++) {
        if (i > 0 && br.includes(c.shots[i].x - 0.5)) { segs.push(seg); seg = []; }
        seg.push(c.shots[i]);
      }
      segs.push(seg);
      for (const s of segs) if (s.length > 1)
        data += `<polyline fill="none" stroke="${T.accent}" stroke-opacity=".7" stroke-width="1.4" points="${s.map(p => `${X(p.x)},${Y(p.v)}`).join(' ')}"/>`;
    }
  }
  if (c.points.length > 1) data += `<polyline fill="none" stroke="${T.accent}" stroke-opacity=".45" stroke-width="1.5" points="${c.points.map(p => `${X(p.x)},${Y(p.avg)}`).join(' ')}"/>`;
  for (const s of c.shots) data += s.ex
    ? `<circle cx="${X(s.x)}" cy="${Y(s.v)}" r="3" fill="none" stroke="${T.muted}" stroke-width="1"><title>Shot ${s.n} · ${numFmt1(s.v)} fps (excluded)</title></circle>`
    : `<circle cx="${X(s.x)}" cy="${Y(s.v)}" r="2.6" fill="${T.muted}" fill-opacity=".75"><title>Shot ${s.n} · ${numFmt1(s.v)} fps</title></circle>`;
  for (const p of c.points) {
    const tip = `${numFmt1(p.x)} gr · avg ${numFmt1(p.avg)} fps · n ${p.n}` + (p.es != null ? ` · ES ${numFmt1(p.es)}` : '') + (p.sd != null ? ` · SD ${numFmt1(p.sd)}` : '');
    if (p.n >= 2) data += `<line x1="${X(p.x)}" x2="${X(p.x)}" y1="${Y(p.min)}" y2="${Y(p.max)}" stroke="${T.accent}" stroke-width="2"/><line x1="${X(p.x) - 5}" x2="${X(p.x) + 5}" y1="${Y(p.min)}" y2="${Y(p.min)}" stroke="${T.accent}" stroke-width="2"/><line x1="${X(p.x) - 5}" x2="${X(p.x) + 5}" y1="${Y(p.max)}" y2="${Y(p.max)}" stroke="${T.accent}" stroke-width="2"/>`;
    data += `<circle cx="${X(p.x)}" cy="${Y(p.avg)}" r="5" fill="${T.accent}" stroke="${T.bg}" stroke-width="1.5"><title>${e(tip)}</title></circle>`;
  }
  // GMP modeled muzzle velocity: fired charges only, visually distinct, display-only.
  const gmpCol = T.fuel;
  if (gmpPts.length) {
    if (c.mode === 'shot') {
      for (const p of gmpPts) {
        data += `<line x1="${L}" x2="${L + pw}" y1="${Y(p.v)}" y2="${Y(p.v)}" stroke="${gmpCol}" stroke-width="1.6" stroke-dasharray="5 4"/>`;
        data += `<circle cx="${L + pw - 10}" cy="${Y(p.v)}" r="5" fill="none" stroke="${gmpCol}" stroke-width="1.8"><title>GMP modeled ${numFmt1(p.v)} fps at ${numFmt1(p.charge_gr)} gr (display only)</title></circle>`;
        data += `<text x="${L + pw - 18}" y="${Y(p.v) - 8}" text-anchor="end" font-size="11" fill="${gmpCol}">GMP modeled ${numFmt1(p.v)} fps</text>`;
      }
    } else {
      if (gmpPts.length > 1) data += `<polyline fill="none" stroke="${gmpCol}" stroke-width="1.7" stroke-dasharray="6 4" points="${gmpPts.map(p => `${X(p.x != null ? p.x : p.charge_gr)},${Y(p.v)}`).join(' ')}"/>`;
      for (const p of gmpPts) {
        const x = p.x != null ? p.x : p.charge_gr;
        data += `<circle cx="${X(x)}" cy="${Y(p.v)}" r="5.5" fill="none" stroke="${gmpCol}" stroke-width="1.8"><title>GMP modeled ${numFmt1(p.v)} fps at ${numFmt1(p.charge_gr)} gr (display only)</title></circle>`;
      }
    }
  }
  const hasGmp = gmpPts.length > 0;
  const Hh2 = hasGmp ? Hh + 16 : Hh;
  const ly = Hh2 - (hasGmp ? 26 : 12);
  const ly2 = Hh2 - 10;
  const hasWin = (c.windows || []).length > 0;  // basic cartridges have no node windows
  const shotMode = c.mode === 'shot';
  const avgLegend = (c.avg_line && c.avg_line.sd_fps != null) ? 'Average · ES, then SD' : 'Average · ES';
  const gmpLegend = hasGmp ? `<g font-size="11" fill="${T.muted}"><circle cx="${L + 4}" cy="${ly2 - 4}" r="4.5" fill="none" stroke="${gmpCol}" stroke-width="1.8"/><line x1="${L + 14}" x2="${L + 36}" y1="${ly2 - 4}" y2="${ly2 - 4}" stroke="${gmpCol}" stroke-width="1.6" stroke-dasharray="5 4"/><text x="${L + 42}" y="${ly2}">GMP modeled (display only, fired charges)</text></g>` : '';
  const legend = shotMode ? `<g font-size="11" fill="${T.muted}">
    <circle cx="${L + 4}" cy="${ly - 4}" r="2.6" fill="${T.muted}"/><line x1="${L + 12}" x2="${L + 28}" y1="${ly - 4}" y2="${ly - 4}" stroke="${T.accent}" stroke-opacity=".7" stroke-width="1.4"/><text x="${L + 32}" y="${ly}">Each shot (firing order)</text>
    <line x1="${L + 178}" x2="${L + 202}" y1="${ly - 4}" y2="${ly - 4}" stroke="${T.accent}" stroke-width="1.5" stroke-dasharray="6 4"/><text x="${L + 208}" y="${ly}">${avgLegend}</text>
    ${hasWin ? `<rect x="${L + 360}" y="${ly - 9}" width="14" height="10" fill="${T.good}" fill-opacity=".35"/><rect x="${L + 376}" y="${ly - 9}" width="14" height="10" fill="${T.warn}" fill-opacity=".35"/><rect x="${L + 392}" y="${ly - 9}" width="14" height="10" fill="${T.bad}" fill-opacity=".35"/><text x="${L + 412}" y="${ly}">Node windows (ok / near limit / over)</text>` : ''}</g>${gmpLegend}`
  : `<g font-size="11" fill="${T.muted}">
    <circle cx="${L + 4}" cy="${ly - 4}" r="4.5" fill="${T.accent}"/><text x="${L + 14}" y="${ly}">Average</text>
    <line x1="${L + 78}" x2="${L + 78}" y1="${ly - 10}" y2="${ly + 1}" stroke="${T.accent}" stroke-width="2"/><text x="${L + 86}" y="${ly}">ES (slowest to fastest)</text>
    <circle cx="${L + 232}" cy="${ly - 4}" r="2.6" fill="${T.muted}"/><text x="${L + 240}" y="${ly}">Each shot</text>
    ${hasWin ? `<rect x="${L + 306}" y="${ly - 9}" width="14" height="10" fill="${T.good}" fill-opacity=".35"/><rect x="${L + 322}" y="${ly - 9}" width="14" height="10" fill="${T.warn}" fill-opacity=".35"/><rect x="${L + 338}" y="${ly - 9}" width="14" height="10" fill="${T.bad}" fill-opacity=".35"/><text x="${L + 358}" y="${ly}">Node windows (ok / near limit / over)</text>` : ''}</g>${gmpLegend}`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${Hh2}" width="${W}" height="${Hh2}" font-family="-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif" role="img" aria-label="${e(c.title)} velocity graph">
  <rect width="${W}" height="${Hh2}" fill="${T.bg}"/>
  <text x="${L}" y="20" font-size="15" font-weight="700" fill="${T.text}">${e(c.title)}</text>
  ${hasWin ? `<text x="${L}" y="36" font-size="11" fill="${T.muted}">Node windows placed for ${e(c.temp_basis)}</text>` : ''}
  <defs><clipPath id="clip${theme}"><rect x="${L}" y="${Tp}" width="${pw}" height="${ph}"/></clipPath></defs>
  ${g}<g clip-path="url(#clip${theme})">${wins}${data}</g>
  <rect x="${L}" y="${Tp}" width="${pw}" height="${ph}" fill="none" stroke="${T.axis}"/>
  ${labels}
  <text x="${L + pw / 2}" y="${Tp + ph + 36}" text-anchor="middle" font-size="12" fill="${T.muted}">${e(c.x_label)}</text>
  <text transform="translate(14 ${Tp + ph / 2}) rotate(-90)" text-anchor="middle" font-size="12" fill="${T.muted}">Velocity (fps)</text>
  ${legend}</svg>`;
}

// Phase 3: small drop chart. c = {kind:'drop', title, zero_yd, points:[{x: yd, y: drop in, zone}]}.
function buildDropSVG(c, theme, W = 720, Hh = 300) {
  const T = CHART_THEMES[theme] || CHART_THEMES.dark;
  const L = 62, R = 24, Tp = 46, B = 48, pw = W - L - R, ph = Hh - Tp - B, e = rfEsc;
  const pts = c.points; if (!pts.length) return '';
  const x1 = Math.max(...pts.map(p => p.x)) || 100;
  let y0 = Math.min(0, ...pts.map(p => p.y)), y1 = Math.max(0, ...pts.map(p => p.y));
  const pad = Math.max(2, (y1 - y0) * 0.08); y0 -= pad; y1 += pad;
  const X = v => L + v / x1 * pw, Y = v => Tp + (1 - (v - y0) / (y1 - y0)) * ph;
  let g = '';
  for (const t of niceTicks(y0, y1, 6)) g += `<line x1="${L}" x2="${L + pw}" y1="${Y(t)}" y2="${Y(t)}" stroke="${T.grid}"/><text x="${L - 8}" y="${Y(t) + 4}" text-anchor="end" font-size="11" fill="${T.muted}">${t}</text>`;
  for (const t of niceTicks(0, x1, 10)) g += `<text x="${X(t)}" y="${Tp + ph + 18}" text-anchor="middle" font-size="11" fill="${T.muted}">${t}</text>`;
  g += `<line x1="${L}" x2="${L + pw}" y1="${Y(0)}" y2="${Y(0)}" stroke="${T.muted}" stroke-dasharray="5 4"/><text x="${L + pw - 4}" y="${Y(0) - 6}" text-anchor="end" font-size="11" fill="${T.muted}">line of sight · zero ${e(c.zero_yd)} yd</text>`;
  const line = pts.map(p => `${X(p.x).toFixed(1)},${Y(p.y).toFixed(1)}`).join(' ');
  let dots = '';
  for (const p of pts) if (p.x > 0) dots += `<circle cx="${X(p.x)}" cy="${Y(p.y)}" r="3" fill="${p.zone ? T.warn : T.accent}"><title>${p.x} yd · ${p.y} in${p.zone ? ' · ' + p.zone : ''}</title></circle>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${Hh}" width="${W}" height="${Hh}" font-family="-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif" role="img" aria-label="Drop chart">
  <rect width="${W}" height="${Hh}" fill="${T.bg}"/>
  <text x="${L}" y="20" font-size="15" font-weight="700" fill="${T.text}">Drop (in) \u00b7 ${e(c.title)}</text>
  <text x="${L}" y="36" font-size="11" fill="${T.muted}">Estimate \u2014 confirm on paper. Orange dots: near or below the speed of sound.</text>
  ${g}<rect x="${L}" y="${Tp}" width="${pw}" height="${ph}" fill="none" stroke="${T.axis}"/>
  <polyline fill="none" stroke="${T.accent}" stroke-width="2.2" points="${line}"/>${dots}
  <text x="${L + pw / 2}" y="${Tp + ph + 38}" text-anchor="middle" font-size="12" fill="${T.muted}">Range (yd)</text></svg>`;
}

// Phase 3: add the Ballistics tab (sheet spec + drop chart from /api/ballistics) to a copy of the export.
function withBallistics(ex, b) {
  if (!b || !b.sheet) return ex;
  const sheet = { ...b.sheet, images: [{ chart: ex.charts.length, col: 0, row: b.sheet.rows.length + 1, w: 720, h: 300 }] };
  return { ...ex, charts: [...ex.charts, b.chart], sheets: [...ex.sheets, sheet] };
}
function chartSVG(c, theme, W, Hh) { return c && c.kind === 'drop' ? buildDropSVG(c, theme, W, Hh) : buildChartSVG(c, theme, W, Hh); }

// Build the workbook from the plain-data spec in export.sheets (see nodefinder/rangefile.py).
async function buildRangeWorkbook(ex, deps) {
  const ExcelJS = deps.ExcelJS, chartToPng = deps.chartToPng;
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Nodie'; wb.created = new Date();
  const pngs = await Promise.all(ex.charts.map(c => chartToPng(c)));
  for (const sh of ex.sheets) {
    const ws = wb.addWorksheet(sh.name, { views: sh.freeze_rows ? [{ state: 'frozen', ySplit: sh.freeze_rows }] : [] });
    ws.columns = sh.cols.map(c => ({ width: c.w }));
    sh.rows.forEach((r, ri) => {
      const row = ws.getRow(ri + 1);
      r.forEach((cell, ci) => {
        if (cell === null || cell === undefined) return;
        const x = row.getCell(ci + 1), o = (typeof cell === 'object') ? cell : { v: cell };
        x.value = (o.v === '' ? null : o.v);
        if (o.z) x.numFmt = o.z;
        if (o.b || o.i || o.color) x.font = { bold: !!o.b, italic: !!o.i, color: o.color ? { argb: 'FF' + o.color } : undefined };
        if (o.fill) x.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF' + o.fill } };
        if (o.wrap) x.alignment = { wrapText: true, vertical: 'middle' };
        else if (ri > 0 && (sh.left_cols || []).includes(ci)) x.alignment = { horizontal: 'left', vertical: 'top', wrapText: true };
      });
      row.commit && row.commit();
    });
    if (sh.autofilter) ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: sh.autofilter.rows, column: sh.autofilter.cols } };
    for (const im of sh.images || []) {
      const id = wb.addImage({ base64: pngs[im.chart], extension: 'png' });
      ws.addImage(id, { tl: { col: im.col, row: im.row }, ext: { width: im.w, height: im.h } });
    }
  }
  return wb;
}


if (typeof module !== 'undefined' && module.exports) module.exports = { buildChartSVG, buildDropSVG, withBallistics, chartSVG, buildRangeWorkbook, niceTicks, CHART_THEMES };
