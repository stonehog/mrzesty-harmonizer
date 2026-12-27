/**
 * MrZesty v0.5.3 groove arranger — pure, deterministic, no Web Audio.
 *
 * buildArrangement() turns a style's 2-bar drum / bass / chop patterns into a 4-bar cycle of
 * per-16th events after applying, in order:
 *   1. Groove variation (grooveSeed): seed 0 = the style's signature line; seeds 1–7 generate
 *      new scale-aware basslines and chop rhythms over a seeded chord progression.
 *   2. Band feel: 'half' (pattern read at half speed → snare on beat 3, half-speed bass/chops),
 *      'normal', or 'double' (two source steps per 16th → snare on the "and"s, 16th hats).
 *   3. Arrangement density: 'sparse' | 'core' | 'busy' (shown as Sparse / Normal / Dense),
 *      including a bar-4 turnaround fill in Dense.
 * buildLick() finds quiet gaps in the vocal and places a short key-matched answer phrase there.
 *
 * Only the band changes: the step clock (BPM), loop length and the vocal buffer are untouched.
 */

import { getDrumPattern, getBassPattern, chopPatternFor, STEPS_PER_BAR } from './kits.js';
import { NEW_STYLE_SCALES, NEW_LICK_INSTRUMENTS } from './beats-v056.js';
import { V057_STYLE_SCALES, V057_LICK_INSTRUMENTS } from './beats-v057.js';
import { V0514_STYLE_SCALES, V0514_LICK_INSTRUMENTS } from './beats-v0514.js';

export const BAND_FEELS = [
  { id: 'half', label: 'Half', title: 'Half-time: snare on beat 3, roomy and heavy' },
  { id: 'normal', label: 'Normal', title: 'The style’s standard feel' },
  { id: 'double', label: 'Double', title: 'Double-time: driving, twice the motion' },
];
export const GROOVE_COUNT = 8;
export const CYCLE_BARS = 4;

const SCALES = {
  minor: [0, 2, 3, 5, 7, 8, 10],
  phrygian: [0, 1, 3, 5, 7, 8, 10],
  dorian: [0, 2, 3, 5, 7, 9, 10],
  mixolydian: [0, 2, 4, 5, 7, 9, 10],
  major: [0, 2, 4, 5, 7, 9, 11],
};

export const STYLE_SCALES = {
  triphop: 'minor',
  noirrap: 'minor',
  techno: 'phrygian',
  altrock: 'mixolydian',
  acidjazz: 'dorian',
  ween: 'mixolydian',
  byrne: 'dorian',
  ska: 'major',
  ...NEW_STYLE_SCALES,
  ...V057_STYLE_SCALES,
  ...V0514_STYLE_SCALES,
};

/** Scale-degree chord roots for bar 1 / bar 2 of each 2-bar groove (seed 0 = signature line). */
const PROGRESSIONS = [
  [0, 0],
  [0, 5],
  [0, 3],
  [0, 6],
  [0, 4],
  [0, 2],
  [3, 4],
  [5, 6],
];

/** Generic 2-bar chop rhythms (step positions in 32). */
const CHOP_RHYTHMS = [
  null,
  [6, 14, 22, 30],
  [2, 6, 10, 14, 18, 22, 26, 30],
  [0, 10, 16, 26],
  [3, 6, 11, 19, 22, 27],
  [0, 3, 8, 11, 16, 19, 24, 27],
  [4, 12, 20, 28],
  [0, 6, 12, 16, 22, 28],
];
/** Ska keeps its offbeat identity: variations move the double upstrokes around. */
const SKA_RHYTHMS = [
  null,
  [2, 6, 10, 14, 18, 22, 26, 30],
  [2, 3, 6, 10, 11, 14, 18, 19, 22, 26, 27, 30],
  [2, 6, 7, 10, 14, 15, 18, 22, 23, 26, 30, 31],
  [2, 6, 10, 14, 15, 18, 22, 26, 30, 31],
  [6, 14, 22, 30, 3, 11, 19, 27],
  [2, 6, 10, 14, 18, 22, 26, 28, 30],
  [2, 5, 6, 10, 13, 14, 18, 21, 22, 26, 29, 30],
];

/** Small deterministic PRNG (mulberry32). */
export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hashStr(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

export function grooveIndex(seed) {
  const n = Math.floor(Number(seed) || 0);
  return ((n % GROOVE_COUNT) + GROOVE_COUNT) % GROOVE_COUNT;
}

export function grooveLabel(seed) {
  return 'Groove #' + (grooveIndex(seed) + 1);
}

/** A different groove than `seed`, picked at random (used when a new take starts). */
export function rollGrooveSeed(seed, rand = Math.random) {
  const cur = grooveIndex(seed);
  return (cur + 1 + Math.floor(rand() * (GROOVE_COUNT - 1))) % GROOVE_COUNT;
}

export function scaleFor(style, scaleName) {
  return SCALES[scaleName || STYLE_SCALES[style] || 'minor'] || SCALES.minor;
}

const SCALE_PCS = {
  minor: SCALES.minor,
  phrygian: SCALES.phrygian,
  dorian: SCALES.dorian,
  mixolydian: SCALES.mixolydian,
  major: SCALES.major,
};

/**
 * Move a signature-pattern interval onto `scale` when it would clash
 * (minor 3rd → major 3rd, ♭2 → 2, and the reverse for a minor vocal).
 */
export function adaptSemiToScale(semi, scale) {
  if (semi === undefined || semi <= -90 || !scale) return semi;
  const pc = ((semi % 12) + 12) % 12;
  if (scale.includes(pc)) return semi;
  const prefer = {
    1: [2, 0],
    3: [4, 2, 5],
    4: [3, 5, 2],
    6: [5, 7],
    8: [9, 7, 10],
    9: [8, 7, 10],
    10: [11, 9, 0],
    11: [10, 0, 9],
  };
  let mapped = pc;
  for (const cand of prefer[pc] || []) {
    if (scale.includes(cand)) {
      mapped = cand;
      break;
    }
  }
  if (mapped === pc) {
    let best = scale[0];
    let bestD = 99;
    for (const s of scale) {
      const d = Math.min(Math.abs(s - pc), 12 - Math.abs(s - pc));
      if (d < bestD) {
        bestD = d;
        best = s;
      }
    }
    mapped = best;
  }
  return semi + (mapped - pc);
}

function adaptBass32(bass32, scale) {
  return {
    notes: bass32.notes.map((n) => (n > -90 ? adaptSemiToScale(n, scale) : n)),
    gates: bass32.gates,
    vels: bass32.vels,
  };
}

function adaptChops32(chops32, scale) {
  if (!chops32) return null;
  return {
    steps: chops32.steps.map((ivs) => (ivs ? ivs.map((iv) => adaptSemiToScale(iv, scale)) : null)),
  };
}

/** Semitones above the root for a (possibly negative / >7) scale degree. */
export function degreeSemi(scale, d) {
  const o = Math.floor(d / 7);
  const i = ((d % 7) + 7) % 7;
  return scale[i] + 12 * o;
}

function chordSemis(scale, root, size) {
  const out = [];
  for (let k = 0; k < size; k++) out.push(degreeSemi(scale, root + 2 * k));
  return out;
}

// ------------------------------------------------------------------ 2-bar variation (seeded)

function bassOnsets(p) {
  const on = [];
  for (let i = 0; i < p.notes.length; i++) if (p.notes[i] > -90) on.push(i);
  return on;
}

/** Seeded bassline over 32 steps: keeps the style's rhythmic density, new contour + rhythm. */
function variedBass(pattern, style, seedIdx, scaleName) {
  const src = { notes: pattern.notes.slice(0, 32), gates: (pattern.gates || []).slice(0, 32), vels: (pattern.vels || []).slice(0, 32) };
  while (src.notes.length < 32) src.notes.push(...src.notes.slice(0, 32 - src.notes.length));
  if (seedIdx === 0) return src;
  const r = rng(hashStr(style + ':bass:' + seedIdx));
  const scale = scaleFor(style, scaleName);
  const prog = PROGRESSIONS[seedIdx];
  // Rhythm: displace / drop / add onsets on top of the original pattern.
  const orig = bassOnsets(src);
  const set = new Set([0, 16]);
  for (const s of orig) {
    if (s === 0 || s === 16) continue;
    const roll = r();
    if (roll < 0.18) continue; // drop
    if (roll < 0.55) {
      const shift = [-2, -1, 1, 2][Math.floor(r() * 4)];
      const t = Math.max(1, Math.min(31, s + shift));
      set.add(t);
    } else set.add(s);
  }
  const adds = 1 + Math.floor(r() * 3);
  for (let k = 0; k < adds; k++) set.add(2 * Math.floor(r() * 16));
  const onsets = [...set].sort((a, b) => a - b);
  const notes = new Array(32).fill(-99);
  const gates = new Array(32).fill(0);
  const vels = new Array(32).fill(0);
  let deg = 0;
  onsets.forEach((s, idx) => {
    const barRoot = prog[Math.floor(s / 16) % 2];
    const strong = s % 8 === 0;
    if (s % 16 === 0) deg = barRoot;
    else if (strong) deg = barRoot + [0, 2, 4][Math.floor(r() * 3)];
    else {
      const step = [-2, -1, 1, 1, 2, 3, -3, 4][Math.floor(r() * 8)];
      deg = Math.max(-3, Math.min(8, deg + step));
    }
    notes[s] = degreeSemi(scale, deg);
    const next = onsets[idx + 1] ?? 32;
    gates[s] = Math.max(0.9, Math.min(4.5, (next - s) * 0.85));
    vels[s] = strong ? 1.05 : 0.86 + r() * 0.12;
  });
  return { notes, gates, vels };
}

/** Seeded chops over 32 steps: new rhythm + progression voicings. */
function variedChops(chopPattern, style, seedIdx, bassVar, scaleName) {
  if (!chopPattern) return null;
  const base = {
    steps: chopPattern.steps.slice(0, 32).map((v) => (v ? chopPattern.voicings[v] || chopPattern.voicings[1] : null)),
  };
  if (seedIdx === 0) return base;
  const r = rng(hashStr(style + ':chop:' + seedIdx));
  const scale = scaleFor(style, scaleName);
  const prog = PROGRESSIONS[seedIdx];
  const sizes = Object.values(chopPattern.voicings).map((v) => v.length);
  const size = Math.max(...sizes);
  const rhythm = (style === 'ska' ? SKA_RHYTHMS : CHOP_RHYTHMS)[seedIdx];
  const steps = new Array(32).fill(null);
  const inversion = Math.floor(r() * 3);
  for (const s of rhythm) {
    const chordRoot = prog[Math.floor(s / 16) % 2];
    let ivs = chordSemis(scale, chordRoot, Math.max(3, size));
    for (let k = 0; k < inversion; k++) ivs = [...ivs.slice(1), ivs[0] + 12];
    if (size === 1) ivs = [ivs[Math.floor(r() * ivs.length)]];
    steps[s] = ivs;
  }
  void bassVar;
  return { steps };
}

// ------------------------------------------------------------------ band feel (32 → 64 steps)

function emptyDrum() {
  return { k: 0, s: 0, h: 0, p: 0, c: 0, x: 0 };
}

function applyFeel(drum32, bass32, chops32, feel) {
  const N = 64;
  const drums = Array.from({ length: N }, emptyDrum);
  const bass = new Array(N).fill(null);
  const chops = new Array(N).fill(null);
  const d = (i) => ({
    k: drum32.kick[i] || 0,
    s: drum32.snare[i] || 0,
    h: drum32.hat[i] || 0,
    p: drum32.perc ? drum32.perc[i] || 0 : 0,
    c: drum32.clap ? drum32.clap[i] || 0 : 0,
    x: drum32.scratch ? drum32.scratch[i] || 0 : 0,
  });
  const b = (i) => (bass32.notes[i] > -90 ? { semi: bass32.notes[i], gate: bass32.gates[i] || 1.6, vel: bass32.vels[i] || 1 } : null);
  const c = (i) => (chops32 && chops32.steps[i] ? { ivs: chops32.steps[i], vel: 0.9, durMul: 1 } : null);
  if (feel === 'half') {
    for (let i = 0; i < 32; i++) {
      drums[2 * i] = d(i);
      const bn = b(i);
      if (bn) bass[2 * i] = { ...bn, gate: bn.gate * 2 };
      const cn = c(i);
      if (cn) chops[2 * i] = { ...cn, durMul: 1.6 };
    }
    // Half-time weight: kick on 1 of every bar, keep the 8th-note hat pulse alive.
    for (let bar = 0; bar < 4; bar++) {
      const o = bar * 16;
      drums[o].k = Math.max(drums[o].k, 1.05);
      for (let s = 0; s < 16; s += 2) if (!drums[o + s].h) drums[o + s].h = 0.42;
    }
  } else if (feel === 'double') {
    for (let i = 0; i < 16; i++) {
      const a = d(2 * i);
      const z = d(2 * i + 1);
      const merged = { k: Math.max(a.k, z.k), s: Math.max(a.s, z.s), h: Math.max(a.h, z.h), p: a.p || z.p, c: Math.max(a.c, z.c), x: a.x || z.x };
      const bn = b(2 * i) || b(2 * i + 1);
      const cn = c(2 * i) || c(2 * i + 1);
      for (let t = 0; t < 4; t++) {
        const j = t * 16 + i;
        const dd = { ...merged };
        if (dd.h < 1.5) dd.h = Math.max(dd.h, i % 2 === 0 ? 0.62 : 0.44); // energized 16th hats
        drums[j] = dd;
        if (bn) bass[j] = { ...bn, gate: Math.max(0.8, bn.gate / 2) };
        if (cn) chops[j] = { ...cn, durMul: 0.6 };
      }
    }
  } else {
    for (let i = 0; i < 64; i++) {
      drums[i] = d(i % 32);
      bass[i] = b(i % 32);
      chops[i] = c(i % 32);
    }
  }
  return { drums, bass, chops };
}

// ------------------------------------------------------------------ density

function barRootSemi(bass, bar, fallback = 0) {
  for (let s = bar * 16; s < bar * 16 + 16; s++) if (bass[s]) return bass[s].semi;
  return fallback;
}

function makeSparse(arr, feel) {
  const { drums, bass, chops } = arr;
  for (let bar = 0; bar < 4; bar++) {
    const o = bar * 16;
    const root = barRootSemi(bass, bar, 0);
    // Drums: kick on 1 (+ one answer kick in Normal / Double), backbeats only, quarter hats.
    const kicks = [];
    const snares = [];
    for (let s = 0; s < 16; s++) {
      if (drums[o + s].k >= 0.85) kicks.push([s, drums[o + s].k]);
      // Backbeats: a snare and/or a clap (Beat Pad claps count as backbeats too).
      const bb = Math.max(drums[o + s].s, drums[o + s].c || 0);
      if (bb >= 0.78) snares.push([s, bb, drums[o + s].s, drums[o + s].c || 0]);
    }
    const scratches = Array.from({ length: 16 }, (_, s) => drums[o + s].x || 0);
    for (let s = 0; s < 16; s++) drums[o + s] = emptyDrum();
    // v0.5.7: scratches the user placed on the Beat Pad stay, even in Sparse.
    scratches.forEach((x, s) => (drums[o + s].x = x));
    drums[o].k = 1.08;
    if (feel !== 'half') {
      const answer = kicks.filter(([s]) => s >= 8).sort((a, b) => b[1] - a[1])[0];
      if (answer) drums[o + answer[0]].k = answer[1];
    }
    snares.sort((a, b) => b[1] - a[1]).slice(0, feel === 'double' ? 2 : feel === 'half' ? 1 : 2).forEach(([s, , sv, cv]) => {
      drums[o + s].s = sv;
      drums[o + s].c = cv;
    });
    for (let s = 0; s < 16; s += feel === 'half' ? 8 : 4) drums[o + s].h = 0.45;
    // Bass: sustained roots.
    for (let s = 0; s < 16; s++) bass[o + s] = null;
    if (feel === 'half') bass[o] = { semi: root, gate: 14, vel: 1.05 };
    else if (feel === 'double') for (let s = 0; s < 16; s += 4) bass[o + s] = { semi: s === 8 ? root + 7 : root, gate: 3.4, vel: s ? 0.9 : 1.05 };
    else {
      bass[o] = { semi: root, gate: 7.2, vel: 1.05 };
      bass[o + 8] = { semi: bar % 2 ? root + 7 : root, gate: 7.2, vel: 0.92 };
    }
    // Chops: 1–2 wide open stabs per bar, held long.
    const voicing = chops.slice(o, o + 16).find(Boolean) || chops.find(Boolean);
    for (let s = 0; s < 16; s++) chops[o + s] = null;
    if (voicing) {
      const wide = { ivs: [...voicing.ivs, voicing.ivs[0] + 12], vel: 0.78, durMul: 2.6 };
      chops[o] = wide;
      if (feel !== 'half') chops[o + (bar % 2 ? 10 : 8)] = { ...wide, vel: 0.68 };
    }
  }
}

function makeDense(arr, feel, scale, seed, cycleBars) {
  const { drums, bass, chops } = arr;
  const r = rng(hashStr('dense:' + seed));
  for (let i = 0; i < 64; i++) {
    const s = i % 16;
    const dr = drums[i];
    if (!dr.h) dr.h = s % 2 ? 0.38 : 0.55; // full 16th hat layer
    if (!dr.s && (s === 7 || s === 15 || s === 9) && r() < 0.8) dr.s = 0.34; // ghost snares
    if (!dr.k && s === 14 && r() < 0.7) dr.k = 0.74; // kick push into the next bar
    if (!dr.p && s % 4 === 2) dr.p = s === 10 ? 2 : 1; // offbeat percussion layer
  }
  // Bass: octave leaps + passing notes.
  const on = [];
  for (let i = 0; i < 64; i++) if (bass[i]) on.push(i);
  for (let k = 0; k < on.length; k++) {
    const i = on[k];
    const n = bass[i];
    if (i % 4 === 2 && n.semi <= 7) bass[i] = { ...n, semi: n.semi + 12, gate: Math.min(n.gate, 1.4) };
  }
  for (let k = 0; k < on.length; k++) {
    const i = on[k];
    const next = on[k + 1] ?? 64;
    const target = bass[next % 64] || bass[on[0]];
    if (next - i >= 3 && !bass[next - 1] && target) {
      const t = target.semi;
      const dir = t >= bass[i].semi ? -1 : 1;
      // nearest scale tone one step away from the target (approach note)
      let best = t + dir;
      for (let d = -14; d <= 21; d++) {
        const s = degreeSemi(scale, d);
        if (Math.sign(t - s) === -dir && Math.abs(t - s) <= 2 && s !== t) best = s;
      }
      bass[next - 1] = { semi: best, gate: 0.9, vel: 0.84 };
      bass[i] = { ...bass[i], gate: Math.min(bass[i].gate, next - 1 - i) };
    }
  }
  // Chops: syncopated 16th arps on top.
  const arpSlots = [3, 6, 9, 11, 14];
  for (let bar = 0; bar < 4; bar++) {
    const o = bar * 16;
    const v = chops.slice(o, o + 16).find(Boolean) || chops.find(Boolean);
    if (!v) continue;
    let n = 0;
    for (const s of arpSlots) {
      if (chops[o + s]) continue;
      chops[o + s] = { ivs: [v.ivs[n % v.ivs.length] + (n % 3 === 2 ? 12 : 0)], vel: 0.62, durMul: 0.45 };
      n++;
    }
  }
  // Bar-4 turnaround (last bar of the cycle): drum fill + bass walk back to bar 1.
  const last = (cycleBars - 1) * 16;
  for (let s = 8; s < 16; s++) {
    const dr = drums[last + s];
    dr.s = 0.42 + (0.6 * (s - 8)) / 7;
    dr.h = 0;
    dr.p = s % 2 ? 2 : 0;
    dr.k = s === 8 || s === 12 ? 0.95 : 0;
  }
  drums[0].h = 2; // open-hat lift on the downbeat after the fill
  const up = r() < 0.5;
  const walk = up ? [4, 5, 6] : [9, 8, 7];
  for (let s = 8; s < 16; s++) bass[last + s] = null;
  bass[last + 8] = { semi: degreeSemi(scale, up ? 3 : 10), gate: 1.8, vel: 0.95 };
  walk.forEach((deg, k) => {
    bass[last + 10 + 2 * k] = { semi: degreeSemi(scale, deg), gate: 1.8, vel: 0.92 + k * 0.04 };
  });
  const v = chops.slice(last, last + 16).find(Boolean);
  if (v) {
    chops[last + 14] = { ivs: v.ivs, vel: 0.85, durMul: 0.5 };
    chops[last + 15] = { ivs: v.ivs, vel: 0.95, durMul: 0.5 };
  }
  void feel;
}

/**
 * @param {{ drumPatternId: string, bassPatternId: string, variation?: string, bandFeel?: string,
 *   grooveSeed?: number, bars?: number, scaleName?: string }} o
 * @returns {{ steps: number, cycleBars: number, drums: object[], bass: (object|null)[], chops: (object|null)[],
 *   chopPattern: object|null, key: string }}
 */
export function buildArrangement(o) {
  // v0.5.6: o.padPattern (a Beat Pad) supplies the drums when drumPatternId is 'pad'.
  const drumPattern = getDrumPattern(o.drumPatternId, o.padPattern);
  const bassPattern = getBassPattern(o.bassPatternId);
  const chopPattern = chopPatternFor(o.drumPatternId, o.bassPatternId);
  const variation = ['sparse', 'core', 'busy'].includes(o.variation) ? o.variation : 'core';
  const feel = ['half', 'normal', 'double'].includes(o.bandFeel) ? o.bandFeel : 'normal';
  const seedIdx = grooveIndex(o.grooveSeed);
  const cycleBars = Math.max(1, Math.min(CYCLE_BARS, Number(o.bars) || CYCLE_BARS));
  const bStyle = bassPattern.style || bassPattern.id;
  const nativeScale = STYLE_SCALES[bStyle] || 'minor';
  const scaleName = o.scaleName && SCALE_PCS[o.scaleName] ? o.scaleName : nativeScale;
  const scale = scaleFor(bStyle, scaleName);

  const pad32 = (a) => {
    const out = (a || []).slice(0, 32);
    while (out.length < 32) out.push(...(a || [0]).slice(0, 32 - out.length));
    return out;
  };
  const drum32 = {
    kick: pad32(drumPattern.kick),
    snare: pad32(drumPattern.snare),
    hat: pad32(drumPattern.hat),
    perc: drumPattern.perc ? pad32(drumPattern.perc) : null,
    clap: drumPattern.clap ? pad32(drumPattern.clap) : null,
    scratch: drumPattern.scratch ? pad32(drumPattern.scratch) : null,
  };
  let bass32 = variedBass(bassPattern, bStyle, seedIdx, scaleName);
  let chops32 = variedChops(chopPattern, bStyle, seedIdx, bass32, scaleName);
  // Seed 0 keeps the style's signature line; remap clash tones when Voice Key Sync
  // asks for a different major/minor colour than the style was written in.
  if (seedIdx === 0 && scaleName !== nativeScale) {
    bass32 = adaptBass32(bass32, scale);
    chops32 = adaptChops32(chops32, scale);
  }
  const arr = applyFeel(drum32, bass32, chops32, feel);
  if (variation === 'sparse') makeSparse(arr, feel);
  else if (variation === 'busy') makeDense(arr, feel, scale, seedIdx * 31 + hashStr(bStyle), cycleBars);
  // v0.5.7: an occasional record-scratch fill at the end of the cycle (Trip-Hop, Acid Jazz,
  // Downtempo) on some groove variations only, so it stays a surprise.
  if (variation !== 'sparse') addScratchFill(arr, drumPattern.style || drumPattern.id, seedIdx, cycleBars);

  const steps = cycleBars * STEPS_PER_BAR;
  return {
    steps,
    cycleBars,
    drums: arr.drums.slice(0, steps),
    bass: arr.bass.slice(0, steps),
    chops: arr.chops.slice(0, steps),
    chopPattern,
    drumStyle: drumPattern.style || drumPattern.id,
    bassStyle: bStyle,
    scale,
    scaleName,
    key: [o.drumPatternId, o.bassPatternId, variation, feel, seedIdx, cycleBars, scaleName].join('|'),
  };
}

/** Styles that get an occasional scratch fill, and the groove variations (0–7) that have it. */
export const SCRATCH_FILL_STYLES = ['triphop', 'acidjazz', 'downtempo'];
const SCRATCH_FILL_SEEDS = [2, 5];

function addScratchFill(arr, style, seedIdx, cycleBars) {
  if (!SCRATCH_FILL_STYLES.includes(style) || !SCRATCH_FILL_SEEDS.includes(seedIdx)) return;
  const last = (cycleBars - 1) * 16;
  const step = seedIdx === 5 ? 14 : 12; // beat 4 or the "&" of 4 in the last bar
  const dr = arr.drums[last + step];
  if (dr && !dr.x) dr.x = seedIdx === 5 ? 2 : 1;
}

/** Event counts for tests / readouts. */
export function arrangementStats(a) {
  let drumHits = 0;
  let bassNotes = 0;
  let chopHits = 0;
  const pitches = new Set();
  let lastBarEvents = 0;
  const lastBar = (a.cycleBars - 1) * 16;
  for (let i = 0; i < a.steps; i++) {
    const d = a.drums[i];
    const n = (d.k > 0) + (d.s > 0) + (d.h > 0) + (d.p > 0) + (d.c > 0) + (d.x > 0);
    drumHits += n;
    if (a.bass[i]) {
      bassNotes++;
      pitches.add(a.bass[i].semi);
    }
    if (a.chops[i]) chopHits++;
    if (i >= lastBar) lastBarEvents += n + (a.bass[i] ? 1 : 0) + (a.chops[i] ? 1 : 0);
  }
  return { drumHits, bassNotes, chopHits, bassPitchVariety: pitches.size, lastBarEvents, total: drumHits + bassNotes + chopHits };
}

// ------------------------------------------------------------------ Auto Lick

const LICK_MOTIFS = [
  [4, 2, 0],
  [0, 2, 4],
  [7, 6, 4, 2],
  [2, 4, 5, 4],
  [4, 3, 2, 0],
  [0, 4, 7],
  [5, 4, 2, 0],
  [2, 1, 0, 1],
];

/** Quiet windows (seconds) in a vocal take: RMS below a relative threshold for ≥ minGapSec. */
export function findVocalGaps(samples, sr, opts = {}) {
  const minGap = opts.minGapSec ?? 0.35;
  const lenSec = opts.loopSec ?? (samples ? samples.length / sr : 0);
  if (!samples || !samples.length) return [];
  const hop = Math.round(sr * 0.01);
  const frames = Math.floor(samples.length / hop);
  const env = new Float32Array(frames);
  let peak = 0;
  for (let f = 0; f < frames; f++) {
    let acc = 0;
    for (let i = f * hop; i < (f + 1) * hop; i++) acc += samples[i] * samples[i];
    env[f] = Math.sqrt(acc / hop);
    if (env[f] > peak) peak = env[f];
  }
  if (peak < 1e-4) return [];
  const thr = Math.max(peak * 0.1, 0.003);
  const gaps = [];
  let start = -1;
  const endF = Math.min(frames, Math.floor(lenSec / 0.01));
  for (let f = 0; f <= endF; f++) {
    const quiet = f < endF ? env[f] < thr : false;
    if (quiet && start < 0) start = f;
    if (!quiet && start >= 0) {
      const a = start * 0.01;
      const b = f < endF ? f * 0.01 : lenSec;
      if (b - a >= minGap) gaps.push([a, b]);
      start = -1;
    }
  }
  return gaps;
}

/**
 * Call-and-response lick events.
 * @param {{ vocal?: Float32Array|null, sampleRate?: number, bpm: number, bars: number, style?: string,
 *   grooveSeed?: number, bandFeel?: string }} o
 * @returns {Array<{ step: number, semi: number, durSteps: number, vel: number, fallback?: boolean }>}
 */
export function buildLick(o) {
  const stepsPerBar = Math.max(1, Number(o.stepsPerBar) || 16);
  const stepSec = 60 / o.bpm / 4;
  const loopSteps = Math.max(stepsPerBar, (o.bars || 4) * stepsPerBar);
  const loopSec = loopSteps * stepSec;
  const feel = o.bandFeel || 'normal';
  const spacing = feel === 'double' ? 1 : feel === 'half' ? 3 : 2;
  const scale = scaleFor(o.style || 'triphop', o.scaleName);
  const seedIdx = grooveIndex(o.grooveSeed);
  const gaps = o.vocal ? findVocalGaps(o.vocal, o.sampleRate || 44100, { loopSec }) : [];
  const events = [];
  let lastBar = -1;
  gaps.forEach(([a, b], gi) => {
    const first = Math.ceil((a + 0.06) / stepSec);
    const endStep = Math.floor((b - 0.2) / stepSec); // last step a lick note may start on
    const room = endStep - first;
    if (room < spacing) return;
    const bar = Math.floor(first / stepsPerBar);
    if (bar === lastBar) return; // at most one answer per bar keeps it tasteful
    const motif = LICK_MOTIFS[(seedIdx + gi) % LICK_MOTIFS.length];
    const n = Math.max(2, Math.min(motif.length, Math.floor(room / spacing) + 1, 4));
    for (let k = 0; k < n; k++) {
      const step = first + k * spacing;
      if (step >= loopSteps) break;
      const durSteps = Math.max(0.25, Math.min(spacing * 0.9, (b - 0.12) / stepSec - step));
      events.push({ step, semi: degreeSemi(scale, motif[k]), durSteps, vel: 0.5 + 0.08 * (k === 0) });
    }
    lastBar = bar;
  });
  if (!events.length && (!o.vocal || !gaps.length)) {
    // Fallback: a soft turnaround lick on the last beats of the loop.
    const motif = LICK_MOTIFS[seedIdx % LICK_MOTIFS.length].slice(0, 3);
    const start = loopSteps - motif.length * spacing;
    motif.forEach((deg, k) => {
      events.push({ step: start + k * spacing, semi: degreeSemi(scale, deg), durSteps: spacing * 0.9, vel: 0.42, fallback: true });
    });
  }
  return events;
}

/** MIDI note for a lick event in the selected key (register around C5). */
export function lickMidi(semi, bassRootSemis = 0) {
  const rootPc = (((45 + bassRootSemis) % 12) + 12) % 12; // same root as bassRootMidi()
  let midi = 60 + rootPc + semi;
  while (midi < 60) midi += 12;
  while (midi > 84) midi -= 12;
  return midi;
}

/** v0.5.8: styles whose default keys voice changed, so Auto Lick follows it. */
const DEFAULT_VOICE_LICKS = { triphop: 'rhodes' };

export function lickInstrument(style) {
  if (DEFAULT_VOICE_LICKS[style]) return DEFAULT_VOICE_LICKS[style];
  if (NEW_LICK_INSTRUMENTS[style] || V057_LICK_INSTRUMENTS[style] || V0514_LICK_INSTRUMENTS[style]) {
    return NEW_LICK_INSTRUMENTS[style] || V057_LICK_INSTRUMENTS[style] || V0514_LICK_INSTRUMENTS[style];
  }
  return ['ska', 'altrock', 'ween', 'byrne'].includes(style) ? 'eguitar' : 'vibes';
}
