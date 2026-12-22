/**
 * Song meter. BPM stays the quarter note in every signature.
 * A step is always a 16th note (60/BPM/4), so the scheduler, swing and
 * vocal grid keep one clock. Only the number of steps in a bar changes.
 *
 * 4/4 → 16 steps, clicks on quarters, count-in 4-3-2-1
 * 3/4 → 12 steps, clicks on quarters, count-in 3-2-1 (waltz)
 * 2/4 →  8 steps, clicks on quarters, count-in 2-1 (march)
 * 6/8 → 12 steps, clicks on eighths, count-in 6-5-4-3-2-1
 *        (two dotted-quarter beats; accents on 1 and 4)
 */

export const TIME_SIGNATURES = [
  {
    id: '4/4',
    label: '4/4',
    stepsPerBar: 16,
    stepsPerClick: 4,
    clicks: [4, 3, 2, 1],
    strongSteps: [0],
    mediumSteps: [],
    beats: [
      { n: 1, strong: true },
      { n: 2, strong: false },
      { n: 3, strong: false },
      { n: 4, strong: false },
    ],
    blurb: 'Four quarter notes — the usual bar.',
  },
  {
    id: '3/4',
    label: '3/4',
    stepsPerBar: 12,
    stepsPerClick: 4,
    clicks: [3, 2, 1],
    strongSteps: [0],
    mediumSteps: [],
    beats: [
      { n: 1, strong: true },
      { n: 2, strong: false },
      { n: 3, strong: false },
    ],
    blurb: 'Three quarter notes — a waltz.',
  },
  {
    id: '6/8',
    label: '6/8',
    stepsPerBar: 12,
    stepsPerClick: 2,
    clicks: [6, 5, 4, 3, 2, 1],
    strongSteps: [0],
    mediumSteps: [6],
    beats: [
      { n: 1, strong: true },
      { n: 2, strong: false },
      { n: 3, strong: false },
      { n: 4, strong: true },
      { n: 5, strong: false },
      { n: 6, strong: false },
    ],
    blurb: 'Six eighth notes — two big beats, accents on 1 and 4.',
  },
  {
    id: '2/4',
    label: '2/4',
    stepsPerBar: 8,
    stepsPerClick: 4,
    clicks: [2, 1],
    strongSteps: [0],
    mediumSteps: [],
    beats: [
      { n: 1, strong: true },
      { n: 2, strong: false },
    ],
    blurb: 'Two quarter notes — a march.',
  },
];

const BY_ID = Object.fromEntries(TIME_SIGNATURES.map((m) => [m.id, m]));
export const DEFAULT_TIME_SIGNATURE = '4/4';

/** @param {string | { id?: string } | null | undefined} id */
export function resolveMeter(id) {
  const key = id && typeof id === 'object' ? id.id : id;
  return BY_ID[key] || BY_ID[DEFAULT_TIME_SIGNATURE];
}

/** Quarter-note length of one bar (4/4 → 4, 3/4 → 3, 2/4 → 2, 6/8 → 3). */
export function quarterNotesPerBar(id) {
  return resolveMeter(id).stepsPerBar / 4;
}

export function countInLabel(id) {
  return resolveMeter(id).clicks.join('-');
}

/** Seconds in one bar at this BPM (quarter-note BPM). */
export function barLengthSeconds(bpm, id) {
  const m = resolveMeter(id);
  const quarter = 60 / Math.max(1, Number(bpm) || 120);
  return quarter * (m.stepsPerBar / 4);
}

/**
 * Metronome event for this step, or null when the step is not a click.
 * Accent = musical downbeat. Medium = the second big beat of 6/8.
 * @returns {{ accent: boolean, medium: boolean } | null}
 */
export function metronomeClick(stepInBar, id) {
  const m = resolveMeter(id);
  const step = ((Number(stepInBar) % m.stepsPerBar) + m.stepsPerBar) % m.stepsPerBar;
  if (step % m.stepsPerClick !== 0) return null;
  return {
    accent: m.strongSteps.includes(step),
    medium: m.mediumSteps.includes(step),
  };
}

function emptyDrum() {
  return { k: 0, s: 0, h: 0, p: 0, c: 0, x: 0 };
}

function copyDrum(d) {
  return {
    k: d?.k || 0,
    s: d?.s || 0,
    h: d?.h || 0,
    p: d?.p || 0,
    c: d?.c || 0,
    x: d?.x || 0,
  };
}

function cloneBass(n) {
  return n ? { semi: n.semi, gate: n.gate, vel: n.vel } : null;
}

function cloneChop(c) {
  return c ? { ivs: c.ivs.slice(), vel: c.vel, durMul: c.durMul } : null;
}

function backbeat(d) {
  return Math.max(d?.s || 0, d?.c || 0);
}

function capGates(bass, len) {
  for (let i = 0; i < bass.length; i++) {
    if (!bass[i]) continue;
    const room = Math.max(0.8, len - i - 0.15);
    bass[i] = { ...bass[i], gate: Math.max(0.8, Math.min(bass[i].gate, room)) };
  }
}

function placeScratch(drums, srcDrums, slot) {
  const hit = srcDrums.find((d) => d && d.x);
  if (hit && drums[slot] && !drums[slot].x) drums[slot].x = hit.x;
}

/** One 4/4 bar (16 steps) sliced out of an arrangement. */
function barSlice(arr, bar) {
  const o = bar * 16;
  return {
    drums: Array.from({ length: 16 }, (_, s) => copyDrum(arr.drums[o + s])),
    bass: Array.from({ length: 16 }, (_, s) => cloneBass(arr.bass[o + s])),
    chops: Array.from({ length: 16 }, (_, s) => cloneChop(arr.chops[o + s])),
  };
}

/**
 * 3/4: keep beats 1–3. A 4/4 backbeat on 2 (and 4, if 2 is empty) stays on
 * beat 2; if beat 3 is not already a kick-heavy downbeat, echo a softer
 * backbeat there so the bar goes boom-chick-chick instead of dying early.
 */
function project34(src) {
  const drums = src.drums.slice(0, 12).map(copyDrum);
  const bass = src.bass.slice(0, 12).map(cloneBass);
  const chops = src.chops.slice(0, 12).map(cloneChop);
  const beat4 = src.drums[12];
  const beat3Open = backbeat(drums[8]) < 0.45 && (drums[8].k || 0) < 0.8;
  if (backbeat(drums[4]) >= 0.5 && beat3Open) {
    drums[8].s = Math.max(drums[8].s, drums[4].s * 0.82);
    drums[8].c = Math.max(drums[8].c, (drums[4].c || 0) * 0.82);
  }
  if (backbeat(drums[4]) < 0.45 && backbeat(beat4) >= 0.5) {
    drums[4].s = Math.max(drums[4].s, beat4.s);
    drums[4].c = Math.max(drums[4].c, beat4.c || 0);
    if (backbeat(drums[8]) < 0.45 && (drums[8].k || 0) < 0.8) {
      drums[8].s = Math.max(drums[8].s, beat4.s * 0.82);
      drums[8].c = Math.max(drums[8].c, (beat4.c || 0) * 0.82);
    }
  }
  if ((beat4.h || 0) >= 1.5 && drums[8].h < 1.5 && drums[10].h < 1.5) drums[10].h = beat4.h;
  if (!bass.slice(8, 12).some(Boolean) && src.bass[12]) {
    bass[8] = { ...cloneBass(src.bass[12]), gate: Math.min(src.bass[12].gate, 3.6) };
  }
  if (!chops.slice(0, 12).some(Boolean) && src.chops[12]) chops[8] = cloneChop(src.chops[12]);
  placeScratch(drums, src.drums, 10);
  capGates(bass, 12);
  return { drums, bass, chops };
}

/**
 * 2/4: beats 1 and 2. A half-time snare that lived on beat 3, or a backbeat
 * that lived on beat 4, folds onto beat 2 so the march still has an answer.
 */
function project24(src) {
  const drums = src.drums.slice(0, 8).map(copyDrum);
  const bass = src.bass.slice(0, 8).map(cloneBass);
  const chops = src.chops.slice(0, 8).map(cloneChop);
  if (backbeat(drums[4]) < 0.45) {
    const from3 = src.drums[8];
    const from4 = src.drums[12];
    const donor = backbeat(from4) >= backbeat(from3) ? from4 : from3;
    if (backbeat(donor) >= 0.5) {
      drums[4].s = Math.max(drums[4].s, donor.s);
      drums[4].c = Math.max(drums[4].c, donor.c || 0);
    }
  }
  if (!drums[4].h) drums[4].h = src.drums[4].h || src.drums[8].h || (src.drums[0].h ? src.drums[0].h * 0.85 : 0);
  if (!bass.some(Boolean)) {
    const note = src.bass.find(Boolean);
    if (note) bass[0] = { ...cloneBass(note), gate: Math.min(note.gate, 7.2) };
  }
  if (!chops.some(Boolean)) {
    const ch = src.chops.find(Boolean);
    if (ch) chops[0] = cloneChop(ch);
  }
  placeScratch(drums, src.drums, 6);
  capGates(bass, 8);
  return { drums, bass, chops };
}

function snapEighth(step) {
  const even = step - (step % 2);
  return Math.max(0, Math.min(10, even));
}

/**
 * 6/8: two dotted-quarter beats. Kick (or the style's downbeat) on step 0,
 * the 4/4 backbeat on step 6 (the "4"), hats on the eighths. Four-on-the-floor
 * becomes a kick on both big beats plus a soft pickup, not four quarter-note
 * kicks squeezed into a compound bar.
 */
function project68(src) {
  const drums = Array.from({ length: 12 }, emptyDrum);
  const bass = Array.from({ length: 12 }, () => null);
  const chops = Array.from({ length: 12 }, () => null);
  const d = src.drums;
  const hats = d.map((x) => x.h || 0).filter((h) => h > 0 && h < 1.5);
  const hatEnergy = hats.length ? hats.reduce((a, b) => a + b, 0) / hats.length : 0;
  const open = d.some((x) => (x.h || 0) >= 1.5);

  drums[0].k = d[0].k || 0;
  if (!(drums[0].k > 0) && d.some((x) => (x.k || 0) > 0.75)) drums[0].k = 0.95;
  drums[0].h = d[0].h || 0;
  drums[0].p = d[0].p || 0;

  const candidates = [d[4], d[12], d[8]];
  let bb = candidates[0];
  for (const c of candidates) if (backbeat(c) > backbeat(bb)) bb = c;
  drums[6].s = bb.s || 0;
  drums[6].c = bb.c || 0;
  if (d[4].h && d[4].h < 1.5) drums[6].h = d[4].h;

  if (hatEnergy > 0.12) {
    for (const s of [0, 2, 4, 6, 8, 10]) {
      const strong = s === 0 || s === 6;
      const v = strong ? Math.max(drums[s].h, Math.min(0.75, hatEnergy * 1.05)) : hatEnergy * 0.7;
      if (drums[s].h < 1.5) drums[s].h = Math.max(drums[s].h, v);
    }
  }
  if (open && drums[4].h < 1.5) drums[4].h = 2;

  const onQuarters = [0, 4, 8, 12].every((s) => (d[s].k || 0) > 0.8);
  if (onQuarters) {
    drums[0].k = d[0].k;
    drums[6].k = Math.max(drums[6].k, (d[8].k || 1) * 0.95);
    drums[10].k = (d[12].k || 0.8) * 0.55;
  } else {
    let late = null;
    let early = null;
    for (let s = 1; s < 16; s++) {
      const k = d[s].k || 0;
      if (k <= 0.6) continue;
      if (s >= 8) {
        if (!late || k > late[1]) late = [s, k];
      } else if (!early || k > early[1]) early = [s, k];
    }
    if (late) drums[10].k = Math.max(drums[10].k, late[1] * 0.9);
    if (early) drums[4].k = Math.max(drums[4].k, early[1] * 0.85);
  }

  for (let s = 0; s < 16; s++) {
    if (!d[s].p) continue;
    const dst = snapEighth(Math.round((s / 16) * 12));
    if (!drums[dst].p) drums[dst].p = d[s].p;
  }
  const ghosts = d.map((x) => x.s || 0).filter((v) => v >= 0.28 && v < 0.5);
  if (ghosts.length && drums[8].s < 0.5) drums[8].s = Math.max(...ghosts);

  const notes = [];
  src.bass.forEach((n, i) => {
    if (n) notes.push({ ...n, step: i });
  });
  if (notes.length) {
    const root = notes[0];
    bass[0] = { semi: root.semi, vel: root.vel, gate: Math.min(Math.max(root.gate || 1.6, 2.4), 5.4) };
    const second = notes.find((n) => n.step >= 4 && (n.semi !== root.semi || n.step >= 8));
    if (second) {
      bass[6] = { semi: second.semi, vel: second.vel, gate: Math.min(Math.max(second.gate || 1.6, 2), 5.2) };
    }
  }

  const chopHits = [];
  src.chops.forEach((c, i) => {
    if (c) chopHits.push({ ...c, step: i });
  });
  if (chopHits.length) {
    const off = chopHits.filter((c) => c.step % 4 !== 0).length;
    if (off > chopHits.length - off) {
      const slots = [2, 4, 8, 10];
      chopHits.forEach((c, idx) => {
        const slot = slots[idx % slots.length];
        if (!chops[slot]) chops[slot] = { ivs: c.ivs.slice(), vel: c.vel, durMul: Math.min(c.durMul || 1, 0.85) };
      });
    } else {
      chops[0] = { ivs: chopHits[0].ivs.slice(), vel: chopHits[0].vel, durMul: chopHits[0].durMul || 1 };
      const later = chopHits.find((c) => c.step >= 8) || null;
      if (later && later !== chopHits[0]) {
        chops[6] = { ivs: later.ivs.slice(), vel: later.vel, durMul: later.durMul || 1 };
      }
    }
  }
  placeScratch(drums, d, 10);
  return { drums, bass, chops };
}

const PROJECT = { '3/4': project34, '2/4': project24, '6/8': project68 };

/**
 * Reflow a 4/4 arrangement (16 steps/bar) into `meter` without moving the
 * downbeat. 4/4 is returned unchanged (same object).
 * @param {object} arr buildArrangement() result
 * @param {string} meterId
 */
export function applyMeter(arr, meterId) {
  const meter = resolveMeter(meterId);
  if (!arr || meter.id === '4/4') return arr;
  const project = PROJECT[meter.id];
  const bars = Math.max(1, arr.cycleBars || 1);
  const drums = [];
  const bass = [];
  const chops = [];
  for (let bar = 0; bar < bars; bar++) {
    const shaped = project(barSlice(arr, bar));
    drums.push(...shaped.drums);
    bass.push(...shaped.bass);
    chops.push(...shaped.chops);
  }
  return {
    ...arr,
    steps: drums.length,
    drums,
    bass,
    chops,
    meter: meter.id,
    stepsPerBar: meter.stepsPerBar,
  };
}
