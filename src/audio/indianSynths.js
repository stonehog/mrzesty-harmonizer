/**
 * v0.5.14 Indian-style Web Audio voices.
 * Used when the CC0 sample bank is unavailable (Node tests, failed fetch) and as the
 * live/export fallback so Bhangra, Raga Groove and Qawwali still play.
 * Pure oscillators / noise — no extra sample files.
 */

function noiseBurst(ctx, dest, time, dur, amp, hpHz) {
  const src = ctx.createBufferSource();
  const len = Math.max(1, Math.floor(ctx.sampleRate * Math.max(0.03, dur)));
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
  src.buffer = buf;
  const hp = ctx.createBiquadFilter();
  hp.type = 'highpass';
  hp.frequency.setValueAtTime(hpHz, time);
  const g = ctx.createGain();
  g.gain.setValueAtTime(Math.max(0.0001, amp), time);
  g.gain.exponentialRampToValueAtTime(0.0001, time + dur);
  src.connect(hp);
  hp.connect(g);
  g.connect(dest);
  src.start(time);
  src.stop(time + dur + 0.02);
}

function tone(ctx, dest, time, type, f0, f1, amp, dur) {
  const osc = ctx.createOscillator();
  osc.type = type;
  osc.frequency.setValueAtTime(Math.max(20, f0), time);
  if (f1 && f1 !== f0) osc.frequency.exponentialRampToValueAtTime(Math.max(20, f1), time + Math.min(0.12, dur));
  const g = ctx.createGain();
  g.gain.setValueAtTime(Math.max(0.0001, amp), time);
  g.gain.exponentialRampToValueAtTime(0.0001, time + dur);
  osc.connect(g);
  g.connect(dest);
  osc.start(time);
  osc.stop(time + dur + 0.02);
}

/** Dhol dagga: deep pitched boom. */
export function synthDholDagga(ctx, dest, time, vel = 1) {
  const v = Math.max(0.15, Math.min(1.25, vel));
  tone(ctx, dest, time, 'sine', 92, 48, 0.72 * v, 0.32);
  tone(ctx, dest, time, 'triangle', 140, 70, 0.18 * v, 0.08);
}

/** Dhol tilli: crisp high slap. */
export function synthDholTilli(ctx, dest, time, vel = 1) {
  const v = Math.max(0.15, Math.min(1.25, vel));
  noiseBurst(ctx, dest, time, 0.09, 0.28 * v, 1800);
  tone(ctx, dest, time, 'triangle', 420, 180, 0.16 * v, 0.06);
}

/** Chimta-style metallic shimmer. */
export function synthChimta(ctx, dest, time, vel = 1) {
  const v = Math.max(0.1, Math.min(1.2, vel));
  noiseBurst(ctx, dest, time, 0.16, 0.12 * v, 4200);
  tone(ctx, dest, time, 'square', 2480, 2100, 0.04 * v, 0.12);
}

/** Tabla bayan: bass with a short upward pitch scoop. */
export function synthTablaBayan(ctx, dest, time, vel = 1) {
  const v = Math.max(0.15, Math.min(1.25, vel));
  const osc = ctx.createOscillator();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(78, time);
  osc.frequency.exponentialRampToValueAtTime(118, time + 0.07);
  osc.frequency.exponentialRampToValueAtTime(62, time + 0.28);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, time);
  g.gain.exponentialRampToValueAtTime(0.62 * v, time + 0.012);
  g.gain.exponentialRampToValueAtTime(0.0001, time + 0.34);
  osc.connect(g);
  g.connect(dest);
  osc.start(time);
  osc.stop(time + 0.36);
}

/** Tabla dayan: crisp resonant stroke. */
export function synthTablaDayan(ctx, dest, time, vel = 1, ghost = false) {
  const v = Math.max(0.12, Math.min(1.25, vel));
  const f = ghost ? 280 : 330;
  tone(ctx, dest, time, 'sine', f, f * 0.92, (ghost ? 0.16 : 0.28) * v, ghost ? 0.08 : 0.16);
  noiseBurst(ctx, dest, time, ghost ? 0.04 : 0.07, (ghost ? 0.08 : 0.14) * v, 1600);
}

/** Dholak two-head voices. */
export function synthDholak(ctx, dest, time, vel = 1, head = 'bass') {
  const v = Math.max(0.15, Math.min(1.25, vel));
  if (head === 'treble') {
    tone(ctx, dest, time, 'triangle', 310, 190, 0.22 * v, 0.11);
    noiseBurst(ctx, dest, time, 0.06, 0.12 * v, 1400);
  } else {
    tone(ctx, dest, time, 'sine', 110, 62, 0.58 * v, 0.24);
  }
}

/** Lightly micro-spread layered handclaps for a group feel. */
export function synthGroupClap(ctx, dest, time, vel = 1) {
  const v = Math.max(0.15, Math.min(1.2, vel));
  noiseBurst(ctx, dest, time, 0.08, 0.22 * v, 900);
  noiseBurst(ctx, dest, time + 0.012, 0.07, 0.16 * v, 1100);
  noiseBurst(ctx, dest, time + 0.023, 0.09, 0.12 * v, 800);
}

function pluck(ctx, dest, time, freq, dur, vel, gain, hp, harmonics) {
  const v = Math.max(0.12, Math.min(1.2, vel));
  const peak = gain * v;
  const out = ctx.createGain();
  const filter = ctx.createBiquadFilter();
  filter.type = 'highpass';
  filter.frequency.setValueAtTime(hp, time);
  const lp = ctx.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.setValueAtTime(Math.min(9000, freq * 10), time);
  lp.frequency.exponentialRampToValueAtTime(Math.max(400, freq * 2.4), time + Math.min(0.28, dur));
  filter.connect(lp);
  lp.connect(out);
  out.connect(dest);
  const oscs = [];
  harmonics.forEach(([ratio, amp], i) => {
    const osc = ctx.createOscillator();
    osc.type = i === 0 ? 'sawtooth' : 'sine';
    osc.frequency.setValueAtTime(freq * ratio, time);
    const g = ctx.createGain();
    g.gain.setValueAtTime(amp, time);
    osc.connect(g);
    g.connect(filter);
    oscs.push(osc);
  });
  const end = time + Math.max(0.08, dur);
  out.gain.setValueAtTime(0.0001, time);
  out.gain.linearRampToValueAtTime(peak, time + 0.004);
  out.gain.exponentialRampToValueAtTime(peak * 0.28, time + Math.min(dur, 0.22));
  out.gain.exponentialRampToValueAtTime(0.0001, end);
  for (const osc of oscs) {
    osc.start(time);
    osc.stop(end + 0.03);
  }
}

/** Bright tumbi pluck, high-passed so vocal mids stay clear. */
export function synthTumbi(ctx, dest, time, freq, dur = 0.28, vel = 0.9, gain = 0.16) {
  pluck(ctx, dest, time, Math.max(180, freq), dur, vel, gain, 450, [
    [1, 0.55],
    [2, 0.28],
    [3, 0.16],
    [4.02, 0.08],
  ]);
}

/** Sitar-style pluck with jawari upper harmonics. */
export function synthSitar(ctx, dest, time, freq, dur = 0.55, vel = 0.9, gain = 0.14) {
  pluck(ctx, dest, time, Math.max(90, freq), dur, vel, gain, 180, [
    [1, 0.42],
    [2, 0.34],
    [3, 0.22],
    [4.01, 0.12],
    [5.03, 0.07],
  ]);
}

/** Warm tanpura Sa–Pa drone, softly low-passed under the vocal. */
export function synthTanpura(ctx, dest, time, freq, dur = 0.8, vel = 0.8, gain = 0.11) {
  const v = Math.max(0.12, Math.min(1.1, vel));
  const f = Math.max(40, freq);
  const peak = gain * v;
  const lp = ctx.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.setValueAtTime(780, time);
  const out = ctx.createGain();
  lp.connect(out);
  out.connect(dest);
  const oscs = [];
  for (const [ratio, amp] of [
    [1, 0.7],
    [1.5, 0.38],
    [2, 0.22],
    [3, 0.08],
  ]) {
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(f * ratio, time);
    const g = ctx.createGain();
    g.gain.setValueAtTime(amp, time);
    osc.connect(g);
    g.connect(lp);
    oscs.push(osc);
  }
  const end = time + Math.max(0.2, dur);
  out.gain.setValueAtTime(0.0001, time);
  out.gain.linearRampToValueAtTime(peak, time + 0.04);
  out.gain.setValueAtTime(peak, Math.max(time + 0.05, end - 0.12));
  out.gain.linearRampToValueAtTime(0.0001, end);
  for (const osc of oscs) {
    osc.start(time);
    osc.stop(end + 0.03);
  }
}

/** Woody low-sitar / surbahar-style bass pluck, low-passed so it locks with the dhol chaal. */
export function synthSitarBass(ctx, dest, time, freq, dur = 0.42, vel = 0.95, gain = 0.16) {
  const v = Math.max(0.12, Math.min(1.2, vel));
  const f = Math.max(36, freq);
  const peak = gain * v;
  const lp = ctx.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.setValueAtTime(1200, time);
  lp.Q.setValueAtTime(0.7, time);
  const out = ctx.createGain();
  lp.connect(out);
  out.connect(dest);
  const oscs = [];
  for (const [ratio, amp, type] of [
    [1, 0.62, 'triangle'],
    [2, 0.28, 'sine'],
    [3, 0.12, 'sine'],
    [4.01, 0.06, 'sine'],
  ]) {
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(f * ratio, time);
    const g = ctx.createGain();
    g.gain.setValueAtTime(amp, time);
    osc.connect(g);
    g.connect(lp);
    oscs.push(osc);
  }
  const end = time + Math.max(0.1, dur);
  out.gain.setValueAtTime(0.0001, time);
  out.gain.linearRampToValueAtTime(peak, time + 0.006);
  out.gain.exponentialRampToValueAtTime(peak * 0.32, time + Math.min(dur, 0.18));
  out.gain.exponentialRampToValueAtTime(0.0001, end);
  for (const osc of oscs) {
    osc.start(time);
    osc.stop(end + 0.03);
  }
}

/** Warm low harmonium / shruti-style bass reed, low-passed under the vocal. */
export function synthHarmoniumBass(ctx, dest, time, freq, dur = 0.7, vel = 0.9, gain = 0.13) {
  const v = Math.max(0.12, Math.min(1.15, vel));
  const f = Math.max(36, freq);
  const peak = gain * v;
  const lp = ctx.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.setValueAtTime(800, time);
  lp.Q.setValueAtTime(0.65, time);
  const out = ctx.createGain();
  lp.connect(out);
  out.connect(dest);
  const oscs = [];
  for (const [ratio, amp, type] of [
    [1, 0.62, 'sawtooth'],
    [2, 0.2, 'sine'],
    [3, 0.08, 'sine'],
    [0.5, 0.16, 'sine'],
  ]) {
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(f * ratio, time);
    const g = ctx.createGain();
    g.gain.setValueAtTime(amp, time);
    osc.connect(g);
    g.connect(lp);
    oscs.push(osc);
  }
  const end = time + Math.max(0.18, dur);
  out.gain.setValueAtTime(0.0001, time);
  out.gain.linearRampToValueAtTime(peak, time + 0.028);
  out.gain.setValueAtTime(peak * 0.86, Math.max(time + 0.04, end - 0.1));
  out.gain.linearRampToValueAtTime(0.0001, end);
  for (const osc of oscs) {
    osc.start(time);
    osc.stop(end + 0.03);
  }
}

/** Harmonium reed chord tone with a midrange carve. */
export function synthHarmonium(ctx, dest, time, freq, dur = 0.7, vel = 0.85, gain = 0.12) {
  const v = Math.max(0.12, Math.min(1.15, vel));
  const f = Math.max(70, freq);
  const peak = gain * v;
  const hp = ctx.createBiquadFilter();
  hp.type = 'highpass';
  hp.frequency.setValueAtTime(180, time);
  const notch = ctx.createBiquadFilter();
  notch.type = 'peaking';
  notch.frequency.setValueAtTime(1800, time);
  notch.Q.setValueAtTime(1.1, time);
  notch.gain.setValueAtTime(-7, time);
  const lp = ctx.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.setValueAtTime(2600, time);
  const out = ctx.createGain();
  hp.connect(notch);
  notch.connect(lp);
  lp.connect(out);
  out.connect(dest);
  const oscs = [];
  for (const [ratio, amp, type] of [
    [1, 0.55, 'sawtooth'],
    [2, 0.22, 'sine'],
    [3, 0.1, 'sine'],
    [0.5, 0.18, 'sine'],
  ]) {
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(f * ratio, time);
    const g = ctx.createGain();
    g.gain.setValueAtTime(amp, time);
    osc.connect(g);
    g.connect(hp);
    oscs.push(osc);
  }
  const end = time + Math.max(0.16, dur);
  out.gain.setValueAtTime(0.0001, time);
  out.gain.linearRampToValueAtTime(peak, time + 0.03);
  out.gain.setValueAtTime(peak * 0.85, Math.max(time + 0.04, end - 0.08));
  out.gain.linearRampToValueAtTime(0.0001, end);
  for (const osc of oscs) {
    osc.start(time);
    osc.stop(end + 0.03);
  }
}

/** Style-aware drum fallback used by kits.js when samples are not loaded. */
export function synthIndianDrum(ctx, dest, time, lane, vel, style) {
  if (style === 'bhangra') {
    if (lane === 'kick') return synthDholDagga(ctx, dest, time, vel);
    if (lane === 'snare' || lane === 'ghost') return synthDholTilli(ctx, dest, time, vel);
    if (lane === 'hat' || lane === 'open' || lane === 'perc') return synthChimta(ctx, dest, time, vel);
    if (lane === 'clap') return synthGroupClap(ctx, dest, time, vel);
  }
  if (style === 'ragagroove') {
    if (lane === 'kick') return synthTablaBayan(ctx, dest, time, vel);
    if (lane === 'snare') return synthTablaDayan(ctx, dest, time, vel, false);
    if (lane === 'ghost') return synthTablaDayan(ctx, dest, time, vel, true);
    if (lane === 'hat' || lane === 'open' || lane === 'perc') return synthTablaDayan(ctx, dest, time, vel * 0.7, true);
  }
  if (style === 'qawwali') {
    if (lane === 'kick') return synthDholak(ctx, dest, time, vel, 'bass');
    if (lane === 'snare' || lane === 'ghost' || lane === 'hat' || lane === 'open') return synthDholak(ctx, dest, time, vel, 'treble');
    if (lane === 'clap' || lane === 'perc') return synthGroupClap(ctx, dest, time, vel);
  }
  return false;
}

export function isIndianStyle(style) {
  return style === 'bhangra' || style === 'ragagroove' || style === 'qawwali';
}
