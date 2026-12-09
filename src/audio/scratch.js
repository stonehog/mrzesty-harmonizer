/**
 * MrZesty v0.5.7 record scratches — synthesized in Web Audio (no samples, no licensing issues).
 *
 * A scratch is a tone + band-passed noise whose pitch follows the record being pushed forward
 * and pulled back by hand (a few direction changes per second), chopped by the crossfader
 * (quick on/off gates). Three variants:
 *   1 baby  — two quick back-and-forth wipes
 *   2 chirp — faster, brighter, fader chops on every pull
 *   3 drag  — slow long pull forward then a snap back
 */

export const SCRATCH_VARIANTS = [
  { id: 1, name: 'baby' },
  { id: 2, name: 'chirp' },
  { id: 3, name: 'drag' },
];

/** Direction pattern: [time fraction, pitch ratio] points; sign changes = record direction. */
const MOVES = {
  1: { dur: 0.26, pts: [[0, 0.55], [0.22, 1.35], [0.5, 0.6], [0.76, 1.3], [1, 0.5]], chops: [[0.25, 0.34], [0.52, 0.6], [0.8, 0.88]], base: 520 },
  2: { dur: 0.34, pts: [[0, 0.7], [0.14, 1.8], [0.3, 0.8], [0.46, 1.9], [0.62, 0.85], [0.78, 1.7], [1, 0.6]], chops: [[0.15, 0.29], [0.47, 0.61], [0.79, 0.92]], base: 640 },
  3: { dur: 0.55, pts: [[0, 0.35], [0.62, 1.15], [0.72, 1.6], [1, 0.45]], chops: [[0.64, 0.7]], base: 460 },
};

function curve(pts, n = 48) {
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = i / (n - 1);
    let k = 0;
    while (k < pts.length - 2 && pts[k + 1][0] < x) k++;
    const [x0, y0] = pts[k];
    const [x1, y1] = pts[k + 1];
    const t = x1 > x0 ? (x - x0) / (x1 - x0) : 0;
    out[i] = y0 + (y1 - y0) * t;
  }
  return out;
}

function noiseBuffer(ctx, seconds) {
  const len = Math.max(1, Math.floor(ctx.sampleRate * seconds));
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
  return buf;
}

/** Smooth pitch curve when the context supports it; a few exponential ramps otherwise. */
function setCurve(param, values, t0, dur) {
  if (typeof param.setValueCurveAtTime === 'function') {
    try {
      param.setValueCurveAtTime(values, t0, dur);
      return;
    } catch {
      /* fall through */
    }
  }
  const n = 6;
  for (let k = 0; k < n; k++) {
    const v = values[Math.round((k * (values.length - 1)) / (n - 1))];
    param.exponentialRampToValueAtTime(Math.max(20, v), t0 + ((k + 1) / n) * dur);
  }
}

/**
 * Play a scratch.
 * @param {BaseAudioContext} ctx
 * @param {AudioNode} dest
 * @param {number} time
 * @param {number} [variant=1] 1 baby | 2 chirp | 3 drag
 * @param {number} [vel=1]
 */
export function playScratch(ctx, dest, time, variant = 1, vel = 1) {
  if (!ctx || !dest || typeof ctx.createGain !== 'function') return false;
  const m = MOVES[variant] || MOVES[1];
  const t0 = Math.max(time, ctx.currentTime || 0);
  const dur = m.dur;
  const v = Math.max(0.1, Math.min(1.3, vel));

  const out = ctx.createGain();
  const env = out.gain;
  env.setValueAtTime(0.0001, t0);
  env.linearRampToValueAtTime(0.55 * v, t0 + 0.008);
  // Crossfader chops: drop to silence and snap back.
  for (const [a, b] of m.chops) {
    const ta = t0 + a * dur;
    const tb = t0 + b * dur;
    env.setValueAtTime(0.55 * v, ta - 0.003);
    env.linearRampToValueAtTime(0.0001, ta);
    env.setValueAtTime(0.0001, tb - 0.003);
    env.linearRampToValueAtTime(0.55 * v, tb);
  }
  env.setValueAtTime(0.55 * v, t0 + dur - 0.03);
  env.linearRampToValueAtTime(0.0001, t0 + dur);
  out.connect(dest);

  const ratios = curve(m.pts);
  const toneCurve = Float32Array.from(ratios, (r) => m.base * r);
  const bpCurve = Float32Array.from(ratios, (r) => Math.min(7000, m.base * 2.4 * r));

  // Tone: saw with a soft low-pass (the "needle" tone).
  const osc = ctx.createOscillator();
  osc.type = 'sawtooth';
  setCurve(osc.frequency, toneCurve, t0, dur);
  const lp = ctx.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.setValueAtTime(3200, t0);
  const tg = ctx.createGain();
  tg.gain.setValueAtTime(0.32, t0);
  osc.connect(lp);
  lp.connect(tg);
  tg.connect(out);

  // Noise: resonant band-pass sweeping with the same hand motion (vinyl hiss / groove grit).
  const noise = ctx.createBufferSource();
  noise.buffer = noiseBuffer(ctx, dur + 0.05);
  const bp = ctx.createBiquadFilter();
  bp.type = 'bandpass';
  bp.Q.setValueAtTime(3.2, t0);
  setCurve(bp.frequency, bpCurve, t0, dur);
  const ng = ctx.createGain();
  ng.gain.setValueAtTime(0.75, t0);
  noise.connect(bp);
  bp.connect(ng);
  ng.connect(out);

  osc.start(t0);
  noise.start(t0);
  osc.stop(t0 + dur + 0.02);
  noise.stop(t0 + dur + 0.02);
  return true;
}
