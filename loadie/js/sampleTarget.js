/** Built-in realistic synthetic sample target with a 1.00 in grid. */

export const SAMPLE = {
  size: 1000,
  pxPerInch: 80,
  poa: { x: 500, y: 500 },
  knownInches: 1.0,
  // Two calibration points: a 1.00 in grid square (80 px).
  calA: { x: 180, y: 180 },
  calB: { x: 260, y: 180 },
  shots: [
    { n: 1, x: 500 + 0.82 * 80, y: 500 - 1.15 * 80 },
    { n: 2, x: 500 + 0.61 * 80, y: 500 - 0.88 * 80 },
    { n: 3, x: 500 + 0.38 * 80, y: 500 - 0.52 * 80 },
    { n: 4, x: 500 + 0.18 * 80, y: 500 - 0.22 * 80 },
    { n: 5, x: 500 + 0.05 * 80, y: 500 - 0.07 * 80 },
    { n: 6, x: 500 - 0.04 * 80, y: 500 + 0.02 * 80 },
    { n: 7, x: 500 + 0.06 * 80, y: 500 + 0.03 * 80 },
    { n: 8, x: 500 + 0.28 * 80, y: 500 + 0.42 * 80 },
    { n: 9, x: 500 + 0.51 * 80, y: 500 + 0.74 * 80 },
    { n: 10, x: 500 + 0.73 * 80, y: 500 + 1.05 * 80 },
  ],
};

export function drawSampleTarget(canvas) {
  const ctx = canvas.getContext("2d");
  const S = SAMPLE.size;
  canvas.width = S;
  canvas.height = S;
  ctx.fillStyle = "#f3efe4";
  ctx.fillRect(0, 0, S, S);
  ctx.strokeStyle = "#d6d0c2";
  ctx.lineWidth = 1;
  for (let x = 0; x <= S; x += SAMPLE.pxPerInch) {
    ctx.beginPath(); ctx.moveTo(x + 0.5, 0); ctx.lineTo(x + 0.5, S); ctx.stroke();
  }
  for (let y = 0; y <= S; y += SAMPLE.pxPerInch) {
    ctx.beginPath(); ctx.moveTo(0, y + 0.5); ctx.lineTo(S, y + 0.5); ctx.stroke();
  }
  // scoring rings
  const rings = [
    [4.2, "#111"], [3.4, "#111"], [2.6, "#111"], [1.8, "#b91c1c"], [1.1, "#b91c1c"], [0.45, "#111"],
  ];
  ctx.lineWidth = 2;
  for (const [rIn, color] of rings) {
    ctx.strokeStyle = color;
    ctx.beginPath();
    ctx.arc(SAMPLE.poa.x, SAMPLE.poa.y, rIn * SAMPLE.pxPerInch, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.fillStyle = "#111";
  ctx.beginPath();
  ctx.arc(SAMPLE.poa.x, SAMPLE.poa.y, 4, 0, Math.PI * 2);
  ctx.fill();
  // bullet holes
  for (const s of SAMPLE.shots) {
    ctx.fillStyle = "#1f1f1f";
    ctx.beginPath();
    ctx.arc(s.x, s.y, 7, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#6b7280";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(s.x, s.y, 9, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.fillStyle = "#444";
  ctx.font = "20px sans-serif";
  ctx.fillText("Loadie sample target · 1.00 in grid · 100 yd", 24, 36);
  return canvas;
}

export function sampleTargetDataUrl() {
  const c = document.createElement("canvas");
  drawSampleTarget(c);
  return c.toDataURL("image/png");
}
