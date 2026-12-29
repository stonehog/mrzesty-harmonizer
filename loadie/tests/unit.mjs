import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { assignDotsFromCharges, buildLadderFromUser } from "../js/ladder.js";
import { buildTargetSheets, labelsFromShots, layoutDotCount, sheetCountForShots } from "../js/printTargets.js";
import { buildGrtloadXml, buildNodieCsv } from "../js/export.js";
import { canonicalContourLabel, computeVelocityWindows, contourKey } from "../js/engine.js";
import { buildCartridgeDb } from "../js/cartridges.js";
import { sessionVelocityStats } from "../js/stats.js";
import { sanitizeSession } from "../js/sanitize.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

function ladderShots(steps) {
  const start = 38.0;
  const increment = 0.2;
  const max = start + (steps - 1) * increment;
  return buildLadderFromUser({ startCharge: start, maxCharge: max, increment, shotsPerCharge: 1 }).shots;
}

function dotsOf(shots) {
  return shots.map((s) => s.target_dot);
}

// Continuous dot numbering, no last-dot pileup.
{
  const shots = ladderShots(12);
  assignDotsFromCharges(shots, { mode: "multi", dotCount: 6 });
  assert.deepEqual(dotsOf(shots), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
}

{
  const shots = ladderShots(15);
  assignDotsFromCharges(shots, { mode: "multi", dotCount: 9 });
  assert.equal(shots[14].target_dot, 15);
  assert.equal(new Set(dotsOf(shots)).size, 15);
}

for (const [steps, layout, expectSheets] of [
  [6, "multi6", 1],
  [12, "multi6", 2],
  [15, "multi6", 3],
  [6, "multi9", 1],
  [12, "multi9", 2],
  [15, "multi9", 2],
]) {
  const shots = ladderShots(steps);
  assignDotsFromCharges(shots, { mode: "multi", dotCount: layoutDotCount(layout) });
  const sheets = buildTargetSheets({ layout, session: { shots, powdersToTest: "H4350" } });
  assert.equal(sheetCountForShots(shots, layoutDotCount(layout)), expectSheets, `${steps} on ${layout}`);
  assert.equal(sheets.length, expectSheets, `${steps} on ${layout} svg count`);
  const labels = [];
  sheets.forEach((svg, i) => {
    assert.match(svg, new RegExp(`data-sheet="${i + 1}"`));
    assert.match(svg, new RegExp(`data-sheet-count="${expectSheets}"`));
    const start = i * layoutDotCount(layout) + 1;
    assert.match(svg, new RegExp(`data-start-dot="${start}"`));
    if (expectSheets > 1) assert.match(svg, new RegExp(`Sheet ${i + 1} of ${expectSheets}`));
  });
  for (let d = 1; d <= steps; d++) {
    const hit = sheets.some((svg) => svg.includes(`Dot ${d} ·`));
    assert.equal(hit, true, `missing Dot ${d} label for ${steps} on ${layout}`);
    labels.push(d);
  }
  const lastDotLabel = sheets[sheets.length - 1].match(new RegExp(`Dot ${steps} · [^<]+`));
  assert.ok(lastDotLabel, `last dot label missing for ${steps} on ${layout}`);
  assert.equal(/–/.test(lastDotLabel[0]), false, `last dot piled charges: ${lastDotLabel[0]}`);
}

{
  const shots = ladderShots(12);
  assignDotsFromCharges(shots, { mode: "multi", dotCount: 6 });
  const sheet2 = labelsFromShots(shots, "H4350", 6, 7);
  assert.equal(sheet2[0].dot, 7);
  assert.equal(sheet2[0].charges[0], "39.20");
  assert.equal(sheet2[5].dot, 12);
}

{
  const csv = buildNodieCsv({
    shots: [{ shot_num: 1, charge_gr: 41.5, velocity_fps: 2700, notes: '=HYPERLINK("http://example.invalid","x")' }],
  });
  assert.match(csv, /"'=HYPERLINK\(""http:\/\/example.invalid"",""x""\)"/);
  const plus = buildNodieCsv({ shots: [{ shot_num: 1, charge_gr: 41.5, velocity_fps: null, notes: "+cmd" }] });
  assert.match(plus, /'\+cmd/);
  const at = buildNodieCsv({ shots: [{ shot_num: 1, charge_gr: 41.5, velocity_fps: null, notes: "@SUM(1)" }] });
  assert.match(at, /'@SUM\(1\)/);
}

{
  const xml = buildGrtloadXml({ cartridge: "6.5 Creedmoor", bulletWeight: 140, powder: "", shots: [] }, null);
  assert.equal(xml.includes("Unknown_Powder"), false);
  assert.match(xml, /name="pname" value=""/);
  const named = buildGrtloadXml({ cartridge: "6.5 Creedmoor", bulletWeight: 140, powder: "H4350", shots: [] }, null);
  assert.match(named, /H4350/);
}

assert.equal(canonicalContourLabel("Sporter"), "Light / Sporter");
assert.equal(canonicalContourLabel("Light / Sporter"), "Light / Sporter");
assert.equal(canonicalContourLabel("Medium / sporter"), "Medium");
assert.equal(canonicalContourLabel("Heavy varmint / bull"), "Heavy");
assert.equal(canonicalContourLabel("Bull"), "Bull");
assert.equal(canonicalContourLabel("Carbon"), "Carbon");
assert.equal(contourKey("Light / Sporter"), "sporter");
assert.equal(contourKey("Carbon"), "carbon");

{
  const clean = sanitizeSession({ contour: "Sporter", dotCount: "custom", customDots: 4, targetLayout: "multi6" });
  assert.equal(clean.contour, "Light / Sporter");
  assert.equal(clean.dotCount, 6);
}

{
  const table = JSON.parse(readFileSync(join(root, "data/cartridge_table.json"), "utf8"));
  const originals = JSON.parse(readFileSync(join(root, "data/originals.json"), "utf8"));
  const db = buildCartridgeDb(table, originals);
  const win = computeVelocityWindows(db, {
    cartridge: "300 BLK",
    bulletWeightGr: 110,
    barrelLengthIn: 10.5,
    barrelContour: "Medium",
  });
  assert.equal(win.available, true);
  assert.equal(win.picks.daily_driver.node, win.picks.sports_car.node);
  assert.equal(win.picks.daily_driver.target_fps_59f, win.picks.sports_car.target_fps_59f);
}

{
  const few = sessionVelocityStats([
    { charge_gr: 41.5, velocity_fps: 2700 },
    { charge_gr: 41.5, velocity_fps: 2710 },
  ]);
  assert.equal(few.es, 10);
  assert.equal(few.sd_shown, false);
  const many = sessionVelocityStats(Array.from({ length: 10 }, (_, i) => ({ charge_gr: 41.5, velocity_fps: 2700 + i })));
  assert.equal(many.sd_shown, true);
}

const html = readFileSync(join(root, "index.html"), "utf8");
assert.match(html, /Content-Security-Policy/);
assert.match(html, /css\/app\.css\?v=/);
assert.match(html, /js\/app\.js\?v=/);
assert.equal(html.includes("customDots"), false);
assert.equal(html.includes("targetPack4"), false);
assert.equal(/id="grtFile1"[^>]*accept=/.test(html), false);
assert.equal(/id="gmpFiles"[^>]*accept=/.test(html), false);

console.log("unit checks passed");
