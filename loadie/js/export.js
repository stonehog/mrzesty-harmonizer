/** Nodie CSV and .grtload export. Charges come only from the shooter's session. */

import { GRAINS_TO_KG } from "./gmp.js?v=ldrev20261229";

function csvEscape(v) {
  let s = v == null ? "" : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  if (/[",\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

export function buildNodieCsv(session) {
  const shots = session.shots || [];
  const lines = ["Shot #,Charge (gr),Velocity (fps),Notes"];
  for (const s of shots) {
    const notes = [
      s.notes || "",
      s.pressure_flat_primer ? "flat primer" : "",
      s.pressure_ejector ? "ejector mark" : "",
      s.pressure_bolt ? "heavy bolt lift" : "",
    ]
      .filter(Boolean)
      .join("; ");
    lines.push(
      [s.shot_num, s.charge_gr == null ? "" : Number(s.charge_gr).toFixed(2), s.velocity_fps == null ? "" : s.velocity_fps, notes]
        .map(csvEscape)
        .join(","),
    );
  }
  return lines.join("\n") + "\n";
}

function xmlEsc(s) {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function uri(s) {
  return encodeURIComponent(String(s ?? ""));
}

export function buildGrtloadXml(session, spec) {
  const cart = session.cartridge || (spec && spec.name) || "Unknown";
  const bWt = Number(session.bulletWeight) || 0;
  const bLenMm = session.barrelLength ? Math.round(Number(session.barrelLength) * 25.4 * 1000) / 1000 : null;
  const powder = String(session.powder || "").trim();
  const shots = session.shots || [];
  const lines = [];
  lines.push(`<?xml version="1.0" encoding="utf-8"?>`);
  lines.push(`<GordonsReloadingTool version="2021.2030-NIGHTLY">`);
  lines.push(`  <InnerBallistikInput>`);
  lines.push(`    <title>${uri(`${cart} ${bWt}gr - Loadie Export`)}</title>`);
  lines.push(`    <caliber>`);
  lines.push(`      <input name="CaliberName" value="${uri(cart)}" unit="" type="string"/>`);
  if (spec && spec.coal_in) lines.push(`      <input name="oal" value="${(spec.coal_in * 25.4).toFixed(3)}" unit="mm" type="decimal"/>`);
  if (spec && spec.case_len_in) lines.push(`      <input name="caselen" value="${(spec.case_len_in * 25.4).toFixed(3)}" unit="mm" type="decimal"/>`);
  const h2o = session.h2o || (spec && spec.case_h2o_gr);
  if (h2o) {
    const cm3 = spec && spec.case_vol_cm3 && !session.h2o ? spec.case_vol_cm3 : Number(h2o) / 15.40135474;
    lines.push(`      <input name="casevol" value="${Number(cm3).toFixed(4)}" unit="cm3" type="decimal"/>`);
  }
  if (spec && spec.bullet_dia_in) lines.push(`      <input name="Dz" value="${(spec.bullet_dia_in * 25.4).toFixed(4)}" unit="mm" type="decimal"/>`);
  if (spec && spec.saami_max_psi) lines.push(`      <input name="pMaxZul" value="${(spec.saami_max_psi * 0.06894757).toFixed(2)}" unit="bar" type="decimal"/>`);
  lines.push(`    </caliber>`);
  lines.push(`    <gun>`);
  if (session.rifleName) lines.push(`      <input name="GunName" value="${uri(session.rifleName)}" unit="" type="string"/>`);
  if (bLenMm) lines.push(`      <input name="xe" value="${bLenMm}" unit="mm" type="decimal" descr="barrel length"/>`);
  if (session.twist) {
    const m = String(session.twist).match(/1\s*[:\-]\s*([\d.]+)/);
    if (m) lines.push(`      <input name="twistlen" value="${(Number(m[1]) * 25.4).toFixed(3)}" unit="mm" type="decimal"/>`);
  }
  lines.push(`    </gun>`);
  lines.push(`    <projectile>`);
  if (session.bulletName) lines.push(`      <input name="ProjectileName" value="${uri(session.bulletName)}" unit="" type="string"/>`);
  if (spec && spec.bullet_dia_in) lines.push(`      <input name="Dbul" value="${(spec.bullet_dia_in * 25.4).toFixed(4)}" unit="mm" type="decimal"/>`);
  if (bWt) lines.push(`      <input name="mp" value="${(bWt * 0.06479891).toFixed(5)}" unit="g" type="decimal"/>`);
  lines.push(`    </projectile>`);
  lines.push(`    <propellant>`);
  if (powder) lines.push(`      <input name="pname" value="${uri(powder)}" unit="" type="string"/>`);
  else lines.push(`      <input name="pname" value="" unit="" type="string"/>`);
  lines.push(`    </propellant>`);
  lines.push(`    <appendix>`);
  lines.push(`      <Measurement index="1" showinreport="true" title="${uri("Loadie session")}">`);
  const byChg = new Map();
  for (const s of shots) {
    const c = s.charge_gr == null ? 0 : Number(s.charge_gr);
    if (!byChg.has(c)) byChg.set(c, []);
    byChg.get(c).push(s);
  }
  for (const [chg, list] of byChg) {
    const kg = chg * GRAINS_TO_KG;
    const label = chg > 0 ? `${chg.toFixed(2)}gr` : "Unassigned";
    lines.push(
      `        <charge name="${uri(label)}" showinreport="true" expanded="true" value="${kg.toFixed(12)}">`,
    );
    list.forEach((s, i) => {
      const fps = s.velocity_fps;
      const mps = fps != null && Number.isFinite(Number(fps)) ? Number(fps) * 0.3048 : 0;
      lines.push(`          <shot name="${uri(`Shot ${s.shot_num || i + 1}`)}" velocity="${mps.toFixed(6)}" pressure="0"/>`);
    });
    lines.push(`        </charge>`);
  }
  lines.push(`      </Measurement>`);
  lines.push(`    </appendix>`);
  lines.push(`  </InnerBallistikInput>`);
  lines.push(`</GordonsReloadingTool>`);
  return lines.join("\n") + "\n";
}

export function downloadText(filename, text, mime = "text/plain") {
  const blob = new Blob([text], { type: mime });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
