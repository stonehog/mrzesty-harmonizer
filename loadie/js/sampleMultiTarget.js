/** Built-in 6-dot sample target photo with a 5.0 in calibration bar. */

import { calBarGeometry, headerFromSession, labelsFromShots, layoutPositions, PAGE_H, PAGE_W } from "./printTargets.js?v=ldrev20261229";

export const SAMPLE6_PX_PER_IN = 100;

function inch(n) {
  return n * SAMPLE6_PX_PER_IN;
}

const DOTS = layoutPositions("multi6");
const CAL = calBarGeometry();

/** Two shots per dot. Dots 3–4 sit in a tight shared-POA cluster. */
const OFFSETS = {
  1: [
    { dx: 0.42, dy: 0.55 },
    { dx: 0.36, dy: 0.48 },
  ],
  2: [
    { dx: 0.28, dy: 0.34 },
    { dx: 0.22, dy: 0.29 },
  ],
  3: [
    { dx: 0.04, dy: 0.05 },
    { dx: -0.03, dy: 0.02 },
  ],
  4: [
    { dx: 0.05, dy: -0.02 },
    { dx: -0.02, dy: 0.04 },
  ],
  5: [
    { dx: -0.22, dy: -0.30 },
    { dx: -0.28, dy: -0.36 },
  ],
  6: [
    { dx: -0.38, dy: -0.50 },
    { dx: -0.44, dy: -0.56 },
  ],
};

function buildShots() {
  const shots = [];
  let n = 1;
  for (const dot of DOTS) {
    for (const off of OFFSETS[dot.n]) {
      shots.push({
        n,
        dot: dot.n,
        x: inch(dot.cx + off.dx),
        y: inch(dot.cy - off.dy),
        dx: off.dx,
        dy: off.dy,
      });
      n += 1;
    }
  }
  return shots;
}

export const SAMPLE6 = {
  width: Math.round(PAGE_W * SAMPLE6_PX_PER_IN),
  height: Math.round(PAGE_H * SAMPLE6_PX_PER_IN),
  pxPerInch: SAMPLE6_PX_PER_IN,
  knownInches: 5.0,
  calA: { x: inch(CAL.a.x), y: inch(CAL.a.y) },
  calB: { x: inch(CAL.b.x), y: inch(CAL.b.y) },
  poas: Object.fromEntries(DOTS.map((d) => [d.n, { x: inch(d.cx), y: inch(d.cy) }])),
  dots: DOTS.map((d) => ({ n: d.n, x: inch(d.cx), y: inch(d.cy) })),
  shots: buildShots(),
};

function drawDiamond(ctx, cx, cy, half) {
  ctx.beginPath();
  ctx.moveTo(cx, cy - half);
  ctx.lineTo(cx + half, cy);
  ctx.lineTo(cx, cy + half);
  ctx.lineTo(cx - half, cy);
  ctx.closePath();
  ctx.stroke();
}

export function drawSampleMultiTarget(canvas, session = {}) {
  const ctx = canvas.getContext("2d");
  const W = SAMPLE6.width;
  const H = SAMPLE6.height;
  canvas.width = W;
  canvas.height = H;
  ctx.fillStyle = "#f7f4ec";
  ctx.fillRect(0, 0, W, H);

  ctx.strokeStyle = "#d5d0c4";
  ctx.lineWidth = 1;
  for (let x = 0; x <= W; x += SAMPLE6_PX_PER_IN) {
    ctx.beginPath();
    ctx.moveTo(x + 0.5, inch(2.12));
    ctx.lineTo(x + 0.5, H);
    ctx.stroke();
  }
  for (let y = inch(3); y <= H; y += SAMPLE6_PX_PER_IN) {
    ctx.beginPath();
    ctx.moveTo(0, y + 0.5);
    ctx.lineTo(W, y + 0.5);
    ctx.stroke();
  }

  const header = headerFromSession(session);
  ctx.fillStyle = "#111";
  ctx.font = "bold 18px sans-serif";
  ctx.fillText("Loadie 6-dot sample  ·  5.0 in calibration bar", inch(0.3), inch(0.42));
  ctx.font = "14px sans-serif";
  ctx.fillText(`Rifle: ${header.rifle}    Cartridge: ${header.cartridge}`, inch(0.3), inch(0.62));
  ctx.fillText(`Bullet: ${header.bullet}    Powder: ${header.powder}`, inch(0.3), inch(0.78));
  ctx.fillText(`Charge range: ${header.chargeRange}    Seating: ${header.seating}`, inch(0.3), inch(0.94));
  ctx.fillText(`Date: ${header.date}    Distance: ${header.distance}`, inch(0.3), inch(1.10));
  ctx.font = "12px sans-serif";
  ctx.fillText('Print / photo note: calibrate the 5.0" bar end-to-end.', inch(0.3), inch(1.26));

  const y = inch(CAL.y);
  ctx.strokeStyle = "#111";
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(inch(CAL.a.x), y);
  ctx.lineTo(inch(CAL.b.x), y);
  ctx.stroke();
  ctx.lineWidth = 2;
  for (let i = 0; i <= 5; i++) {
    const x = inch(CAL.a.x + i);
    ctx.beginPath();
    ctx.moveTo(x, y - 14);
    ctx.lineTo(x, y + 14);
    ctx.stroke();
    ctx.fillStyle = "#111";
    ctx.font = "12px sans-serif";
    ctx.textAlign = "center";
    ctx.fillText(`${i}"`, x, y + 30);
    ctx.textAlign = "left";
  }
  for (const p of [CAL.a, CAL.b]) {
    const x = inch(p.x);
    ctx.beginPath();
    ctx.moveTo(x - 12, y);
    ctx.lineTo(x + 12, y);
    ctx.moveTo(x, y - 12);
    ctx.lineTo(x, y + 12);
    ctx.stroke();
  }

  const labels = labelsFromShots(session.shots || [], session.powdersToTest || session.powder || "", 6);
  for (const dot of DOTS) {
    const cx = inch(dot.cx);
    const cy = inch(dot.cy);
    ctx.strokeStyle = "#111";
    ctx.lineWidth = 2;
    drawDiamond(ctx, cx, cy, inch(dot.half));
    ctx.fillStyle = session.aimColor === "green" ? "#00a651" : session.aimColor === "bw" ? "#f7f4ec" : "#d91e18";
    ctx.beginPath();
    ctx.moveTo(cx, cy - inch(dot.inner));
    ctx.lineTo(cx + inch(dot.inner), cy);
    ctx.lineTo(cx, cy + inch(dot.inner));
    ctx.lineTo(cx - inch(dot.inner), cy);
    ctx.closePath();
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = "#111";
    drawDiamond(ctx, cx, cy, inch(dot.inner));
    ctx.strokeStyle = session.aimColor === "bw" ? "#111" : "#fff";
    ctx.beginPath();
    ctx.moveTo(cx - 8, cy);
    ctx.lineTo(cx + 8, cy);
    ctx.moveTo(cx, cy - 8);
    ctx.lineTo(cx, cy + 8);
    ctx.stroke();
    ctx.fillStyle = session.aimColor === "bw" ? "#111" : "#fff";
    ctx.beginPath();
    ctx.arc(cx, cy, 2.2, 0, Math.PI * 2);
    ctx.fill();
    const lab = labels.find((l) => l.dot === dot.n);
    ctx.font = "bold 13px sans-serif";
    ctx.textAlign = "center";
    ctx.fillText(lab ? lab.text : `Dot ${dot.n}`, cx, cy + inch(dot.half) + 22);
    ctx.textAlign = "left";
  }

  for (const s of SAMPLE6.shots) {
    ctx.fillStyle = "#1f1f1f";
    ctx.beginPath();
    ctx.arc(s.x, s.y, 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#6b7280";
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.arc(s.x, s.y, 8, 0, Math.PI * 2);
    ctx.stroke();
  }
  return canvas;
}

export function sampleMultiTargetDataUrl(session = {}) {
  const c = document.createElement("canvas");
  drawSampleMultiTarget(c, session);
  return c.toDataURL("image/png");
}
