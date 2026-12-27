/**
 * MrZesty v0.5.14 — three Indian styles: Bhangra, Raga Groove (Hindustani) and Qawwali.
 * Drum / bass / chop data merged into the style catalog in kits.js. Kits point at CC0
 * one-shots (see SAMPLES-LICENSES.md); synth fallbacks live in indianSynths.js.
 */

export const V0514_STYLE_PROFILES = [
  {
    id: 'bhangra',
    level: 21,
    group: 'indian',
    shortName: 'Bhangra',
    title: 'Punjabi Dhol Chaal',
    badge: 'DHOL CHAAL',
    defaultBpm: 102,
    defaultSwing: 0.4,
    defaultRootSemis: -2,
    harmonyPreset: 'double-triad',
    timbreDesc:
      'Lively swung Punjabi chaal: full warm dhol dagga boom + tilli slap carrying the low-end groove, clap / chimta shimmer, a light smooth tanpura drone tucked underneath, and a bright tumbi pluck with space for the vocal',
  },
  {
    id: 'ragagroove',
    level: 22,
    group: 'indian',
    shortName: 'Raga Groove',
    title: 'Hindustani Teentaal Groove',
    badge: 'TEENTAAL',
    defaultBpm: 88,
    defaultSwing: 0.08,
    defaultRootSemis: 0,
    harmonyPreset: 'double-triad',
    timbreDesc:
      'Meditative tabla bayan + root-tuned dayan, warm Sa–Pa tanpura drone tucked under the vocal, and sparse sitar plucks locked to the singer’s key',
  },
  {
    id: 'qawwali',
    level: 23,
    group: 'indian',
    shortName: 'Qawwali',
    title: 'Devotional Dholak & Harmonium',
    badge: 'MEHFIL',
    defaultBpm: 108,
    defaultSwing: 0.06,
    defaultRootSemis: -4,
    harmonyPreset: 'double-triad',
    timbreDesc:
      'Driving dholak two-head groove with warm fuller bass-head weight, layered group handclaps, a smooth tanpura drone sustaining under the dholak and mid harmonium chords carved so the lead vocal stays forward',
  },
];

export const V0514_DRUM_PATTERNS = [
  {
    id: 'bhangra',
    level: 21,
    style: 'bhangra',
    name: '21 · Bhangra (Punjabi Dhol Chaal)',
    defaultSwing: 0.4,
    defaultBpm: 102,
    kick: [
      1.12, 0, 0, 0.62, 0, 0, 0.88, 0, 1.05, 0, 0, 0.58, 0.7, 0, 0.92, 0,
      1.12, 0, 0, 0.62, 0, 0, 0.88, 0, 1.05, 0, 0.66, 0.58, 0.72, 0, 0.94, 0.5,
    ],
    snare: [
      0, 0, 0.98, 0, 0, 0.72, 0, 0.4, 0, 0, 1.02, 0, 0, 0.78, 0, 0.55,
      0, 0, 0.98, 0, 0, 0.72, 0, 0.42, 0, 0, 1.02, 0, 0.46, 0.8, 0, 0.58,
    ],
    hat: [
      0.42, 0, 0.55, 0, 0.4, 0, 0.58, 0.28, 0.42, 0, 0.55, 0, 0.4, 0, 0.6, 0.3,
      0.42, 0, 0.55, 0, 0.4, 0, 0.58, 0.28, 0.42, 0, 0.55, 0, 0.4, 0.26, 0.62, 0.32,
    ],
    perc: [
      0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 2,
      0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 2, 0,
    ],
    clap: [
      0, 0, 0, 0, 0.95, 0, 0, 0, 0, 0, 0, 0, 0.98, 0, 0, 0,
      0, 0, 0, 0, 0.95, 0, 0, 0, 0, 0, 0, 0, 0.98, 0, 0, 0.4,
    ],
  },
  {
    id: 'ragagroove',
    level: 22,
    style: 'ragagroove',
    name: '22 · Raga Groove (Hindustani Teentaal)',
    defaultSwing: 0.08,
    defaultBpm: 88,
    // Teentaal-inspired 16-step map: sam on 1, bayan answers, khali space around beat 3.
    kick: [
      1.08, 0, 0, 0, 0.72, 0, 0, 0, 0, 0, 0, 0, 0.88, 0, 0, 0,
      1.05, 0, 0, 0, 0.7, 0, 0, 0.42, 0, 0, 0, 0, 0.9, 0, 0, 0.38,
    ],
    snare: [
      0.96, 0, 0.52, 0, 0.82, 0, 0.48, 0, 0.9, 0, 0.5, 0, 0.7, 0, 0.55, 0.36,
      0.94, 0, 0.5, 0, 0.8, 0, 0.46, 0, 0.88, 0, 0.52, 0, 0.72, 0, 0.58, 0.4,
    ],
    hat: [
      0.34, 0, 0.28, 0, 0.32, 0, 0.26, 0, 0.34, 0, 0.28, 0, 0.32, 0, 0.3, 0,
      0.34, 0, 0.28, 0, 0.32, 0, 0.26, 0, 0.34, 0, 0.28, 0, 0.32, 0, 0.3, 0.22,
    ],
    perc: [
      0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 2, 0, 0, 0, 0, 0,
      0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 2, 0, 0, 1, 0, 0,
    ],
  },
  {
    id: 'qawwali',
    level: 23,
    style: 'qawwali',
    name: '23 · Qawwali (Devotional Dholak)',
    defaultSwing: 0.06,
    defaultBpm: 108,
    kick: [
      1.1, 0, 0, 0.55, 0, 0, 0.7, 0, 1.05, 0, 0, 0.52, 0, 0.62, 0.78, 0,
      1.1, 0, 0, 0.55, 0, 0, 0.7, 0, 1.05, 0, 0.58, 0.52, 0, 0.64, 0.8, 0.46,
    ],
    snare: [
      0, 0.42, 0.7, 0, 0.88, 0, 0.5, 0.4, 0, 0.44, 0.72, 0, 0.9, 0, 0.52, 0.46,
      0, 0.42, 0.7, 0, 0.88, 0, 0.5, 0.4, 0, 0.44, 0.72, 0, 0.92, 0.38, 0.55, 0.5,
    ],
    hat: [
      0.36, 0.28, 0.4, 0.26, 0.38, 0.28, 0.42, 0.3, 0.36, 0.28, 0.4, 0.26, 0.38, 0.28, 0.44, 0.32,
      0.36, 0.28, 0.4, 0.26, 0.38, 0.28, 0.42, 0.3, 0.36, 0.28, 0.4, 0.26, 0.38, 0.3, 0.46, 0.34,
    ],
    perc: [
      0, 0, 0, 0, 1, 0, 0, 2, 0, 0, 0, 0, 1, 0, 2, 0,
      0, 0, 0, 0, 1, 0, 0, 2, 0, 0, 0, 0, 1, 0, 2, 1,
    ],
    clap: [
      0, 0, 0, 0, 1.02, 0, 0, 0.55, 0, 0, 0, 0, 1.05, 0, 0.48, 0,
      0, 0, 0, 0, 1.02, 0, 0.42, 0.58, 0, 0, 0, 0, 1.08, 0, 0.5, 0.44,
    ],
  },
];

export const V0514_BASS_PATTERNS = [
  {
    id: 'bhangra',
    level: 21,
    style: 'bhangra',
    name: '21 · Bhangra Tanpura / Root Pulse',
    notes: [
      0, -99, -99, -99, -99, -99, -99, -99, 7, -99, -99, -99, -99, -99, -99, -99,
      0, -99, -99, -99, -99, -99, -99, -99, 7, -99, -99, -99, 0, -99, -99, -99,
    ],
    gates: [
      7.6, 0, 0, 0, 0, 0, 0, 0, 7.6, 0, 0, 0, 0, 0, 0, 0,
      7.6, 0, 0, 0, 0, 0, 0, 0, 6.4, 0, 0, 0, 3.4, 0, 0, 0,
    ],
    vels: [
      0.78, 0, 0, 0, 0, 0, 0, 0, 0.7, 0, 0, 0, 0, 0, 0, 0,
      0.78, 0, 0, 0, 0, 0, 0, 0, 0.7, 0, 0, 0, 0.66, 0, 0, 0,
    ],
  },
  {
    id: 'ragagroove',
    level: 22,
    style: 'ragagroove',
    name: '22 · Raga Groove Tanpura / Root Pulse',
    notes: [
      0, -99, -99, -99, -99, -99, -99, -99, 7, -99, -99, -99, -99, -99, -99, -99,
      0, -99, -99, -99, -99, -99, -99, -99, 7, -99, -99, -99, 0, -99, -99, -99,
    ],
    gates: [
      7.4, 0, 0, 0, 0, 0, 0, 0, 7.4, 0, 0, 0, 0, 0, 0, 0,
      7.4, 0, 0, 0, 0, 0, 0, 0, 6.2, 0, 0, 0, 3.2, 0, 0, 0,
    ],
    vels: [
      0.82, 0, 0, 0, 0, 0, 0, 0, 0.74, 0, 0, 0, 0, 0, 0, 0,
      0.82, 0, 0, 0, 0, 0, 0, 0, 0.74, 0, 0, 0, 0.7, 0, 0, 0,
    ],
  },
  {
    id: 'qawwali',
    level: 23,
    style: 'qawwali',
    name: '23 · Qawwali Tanpura / Root Pulse',
    notes: [
      0, -99, -99, -99, -99, -99, -99, -99, 7, -99, -99, -99, -99, -99, -99, -99,
      0, -99, -99, -99, -99, -99, -99, -99, 7, -99, -99, -99, 0, -99, -99, -99,
    ],
    gates: [
      7.8, 0, 0, 0, 0, 0, 0, 0, 7.8, 0, 0, 0, 0, 0, 0, 0,
      7.8, 0, 0, 0, 0, 0, 0, 0, 6.6, 0, 0, 0, 3.6, 0, 0, 0,
    ],
    vels: [
      0.8, 0, 0, 0, 0, 0, 0, 0, 0.72, 0, 0, 0, 0, 0, 0, 0,
      0.8, 0, 0, 0, 0, 0, 0, 0, 0.72, 0, 0, 0, 0.68, 0, 0, 0,
    ],
  },
];

export const V0514_CHOP_PATTERNS = [
  {
    id: 'bhangra',
    label: 'Tumbi Pluck',
    instrument: 'tumbi',
    register: 72,
    voicings: { 1: [0], 2: [7], 3: [12] },
    steps: [
      1, 0, 0, 0, 0, 0, 2, 0, 0, 0, 1, 0, 0, 0, 0, 0,
      2, 0, 0, 0, 0, 0, 1, 0, 0, 0, 3, 0, 0, 0, 2, 0,
    ],
    dur: 0.22,
    gain: 0.18,
    hp: 450,
    lp: 6200,
    rev: 0.18,
  },
  {
    id: 'ragagroove',
    label: 'Sitar Pluck',
    instrument: 'sitar',
    register: 60,
    voicings: { 1: [0], 2: [7], 3: [4] },
    steps: [
      1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 2, 0, 0, 0, 0, 0,
      1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 3, 0, 0, 0,
    ],
    dur: 0.7,
    gain: 0.16,
    lp: 4200,
    rev: 0.42,
    dly: 0.22,
  },
  {
    id: 'qawwali',
    label: 'Harmonium Chords',
    instrument: 'harmonium',
    register: 55,
    voicings: { 1: [0, 7, 12], 2: [5, 12, 17], 3: [7, 14, 19] },
    steps: [
      1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0,
      2, 0, 0, 0, 0, 0, 0, 0, 3, 0, 0, 0, 1, 0, 0, 0,
    ],
    dur: 1.35,
    gain: 0.14,
    hp: 220,
    lp: 2400,
    rev: 0.28,
  },
];

export const V0514_STYLE_KITS = {
  bhangra: {
    kick: { s: 'dhol_dagga', g: 1.12, lp: 2200 },
    snare: { s: 'dhol_tilli', g: 0.62, hp: 500 },
    ghost: { s: 'dhol_tilli', g: 0.34, hp: 700 },
    hat: { s: 'chimta', g: 0.28, hp: 2500 },
    open: { s: 'chimta', g: 0.26, dur: 0.28, hp: 2200 },
    perc1: { s: 'clap', g: 0.42, rev: 0.18 },
    perc2: { s: 'chimta', g: 0.3, hp: 2800 },
    clap: { s: ['clap', 'clap_solo'], g: 0.5, rev: 0.22 },
    bass: { voice: 'tanpura', lp: 660, octave: -1, gain: 0.48, rev: 0.16, sustain: 1.25 },
  },
  ragagroove: {
    kick: { s: 'tabla_bayan', g: 0.95, lp: 1800 },
    snare: { s: 'tabla_dayan', g: 0.58, rootMidi: 63.17, tune: true, rev: 0.22 },
    ghost: { s: 'tabla_te', g: 0.32 },
    hat: { s: 'tabla_tas', g: 0.28 },
    open: { s: 'tabla_na', g: 0.34, dur: 0.26, rev: 0.18 },
    perc1: { s: 'tabla_dhec', g: 0.3 },
    perc2: { s: 'tabla_tas', g: 0.26 },
    clap: { s: 'clap_solo', g: 0.28 },
    bass: { voice: 'tanpura', lp: 820, octave: -1, gain: 0.72, rev: 0.2, sustain: 1.35 },
  },
  qawwali: {
    kick: { s: 'dholak_bass', g: 1.1, lp: 1800 },
    snare: { s: 'dholak_treble', g: 0.58, rev: 0.16 },
    ghost: { s: 'dholak_treble', g: 0.3 },
    hat: { s: 'dholak_treble', g: 0.26, hp: 400 },
    open: { s: 'clap_solo', g: 0.28, dur: 0.2 },
    perc1: { s: 'clap', g: 0.4, rev: 0.2 },
    perc2: { s: 'clap_solo', g: 0.36, rev: 0.18 },
    clap: { s: ['clap', 'clap_solo'], g: 0.55, rev: 0.28 },
    bass: { voice: 'tanpura', lp: 720, octave: -1, gain: 0.58, rev: 0.22, sustain: 1.35 },
  },
};

export const V0514_STYLE_SCALES = {
  bhangra: 'mixolydian',
  // Native major so Voice Key Sync never forces a ♭2 against a major vocal.
  ragagroove: 'major',
  qawwali: 'minor',
};

export const V0514_LICK_INSTRUMENTS = {
  bhangra: 'tumbi',
  ragagroove: 'sitar',
  qawwali: 'harmonium',
};
