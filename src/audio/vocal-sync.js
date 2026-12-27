/**
 * Vocal-to-tempo sync (v0.5.2, retuned for real voices in v0.5.4, click-locked in v0.5.5) — pure DSP, no Web Audio.
 *
 * v0.5.4: onsets come from analyzeVoice() (vocal-band energy flux + pitch/voicing gate with
 * hysteresis), the voiced span ends at the last sung release (stop-button lag and room tone
 * are dropped), and tempo is phase-locked: every candidate BPM/phase is scored by how tightly
 * every strong onset lands on an eighth-note grid, then refined by weighted least squares.
 * Beat 1 goes on the first strong downbeat (pickups wrap to the end of the loop).
 *
 * 1. detectFirstOnset: 10ms-frame RMS envelope, noise floor + relative threshold, ~15ms pre-roll.
 * 2. estimateTempo: onset-strength autocorrelation (comb over 1–4 beat lags) + bar-fit bonus,
 *    searched over 72–144 BPM.
 * 3. wsolaStretch: pitch-preserving WSOLA time-stretch with exact output length.
 * 4. syncTake: builds the loop-ready, beat-1-aligned take for 'voice' (Match Voice) or
 *    'lock' (Lock to Beat). The raw take is never modified.
 */

export const SYNC_MODES = ['off', 'voice', 'lock'];
export const MIN_SYNC_BPM = 70;
export const MAX_SYNC_BPM = 145;
/** Stretch limits sit just outside the octave-fold window [1/√2, √2] ≈ [0.707, 1.414]. */
export const MIN_STRETCH = 0.68;
export const MAX_STRETCH = 1.45;
export const CLICK_OFFSET_LIMIT = 0.12;
const PREROLL_MS = 15;
export const NUDGE_LIMIT_MS = 100;
import { analyzeVoice } from './voice-analysis.js';

const BAR_CHOICES = [1, 2, 4, 8];
const RELEASE_MS = 120;
const FRAME_MS = 10;
const HOP_MS = 5;

/**
 * RMS envelope: 10ms frames on a 5ms hop.
 * @param {Float32Array} x
 * @param {number} sr
 */
export function rmsEnvelope(x, sr, frameMs = FRAME_MS, hopMs = HOP_MS) {
  const frame = Math.max(1, Math.round((sr * frameMs) / 1000));
  const hop = Math.max(1, Math.round((sr * hopMs) / 1000));
  const n = x.length < frame ? (x.length ? 1 : 0) : Math.floor((x.length - frame) / hop) + 1;
  const env = new Float32Array(n);
  for (let f = 0; f < n; f++) {
    const s = f * hop;
    const e = Math.min(x.length, s + frame);
    let acc = 0;
    for (let i = s; i < e; i++) acc += x[i] * x[i];
    env[f] = Math.sqrt(acc / Math.max(1, e - s));
  }
  return { env, hop, frame };
}

function percentile(arr, p) {
  if (!arr.length) return 0;
  const sorted = Float32Array.from(arr).sort();
  return sorted[Math.min(sorted.length - 1, Math.floor(p * (sorted.length - 1)))];
}

/** Noise floor / threshold analysis shared by onset + offset detection. */
function levels(env) {
  let peak = 0;
  for (let i = 0; i < env.length; i++) if (env[i] > peak) peak = env[i];
  const noise = percentile(env, 0.1);
  const threshold = Math.max(noise * 4, peak * 0.06, 1e-4);
  return { peak, noise, threshold };
}

/**
 * First real sung attack (sample index, already moved back by the pre-roll).
 * @returns {{ onsetSample: number, attackSample: number, noise: number, threshold: number, found: boolean }}
 */
export function detectFirstOnset(x, sr, opts = {}) {
  const prerollMs = opts.prerollMs ?? PREROLL_MS;
  const v = opts.analysis || analyzeVoice(x, sr);
  if (!v.found) return { onsetSample: 0, attackSample: 0, noise: v.noise, threshold: v.on, found: false };
  const attack = v.onsets[0].sample;
  const onsetSample = Math.max(0, attack - Math.round((sr * prerollMs) / 1000));
  return { onsetSample, attackSample: attack, noise: v.noise, threshold: v.on, found: true };
}

/** End of the sung phrase (last clean release + short tail) — ignores the stop-button lag. */
export function detectLastOffset(x, sr, opts = {}) {
  const releaseMs = opts.releaseMs ?? RELEASE_MS;
  const v = opts.analysis || analyzeVoice(x, sr);
  if (!v.found) return x.length;
  return Math.min(x.length, v.voicedEnd + Math.round((sr * releaseMs) / 1000));
}

/** Sung onset times (seconds). */
export function detectOnsets(x, sr, opts = {}) {
  const v = opts.analysis || analyzeVoice(x, sr);
  return v.onsets.map((o) => o.time);
}

const GRID_SIGMA = 0.025;

function gridScore(onsets, period, phase, wsum) {
  const half = period / 2;
  let s = 0;
  let beats = 0;
  for (const o of onsets) {
    const k = Math.round((o.time - phase) / half);
    const d = o.time - phase - k * half;
    const g = Math.exp(-(d * d) / (2 * GRID_SIGMA * GRID_SIGMA));
    const onBeat = (k & 1) === 0;
    s += o.w * g * (onBeat ? 1 : 0.6);
    if (onBeat) beats += o.w * g;
  }
  return { s: s / wsum, beats: beats / wsum };
}

/**
 * Phase-locked tempo fit over sung onsets.
 *
 * Onsets may carry a `group` (a phrase after a long free pause). Every phrase shares one tempo
 * but gets its own grid phase, so a singer who pauses "off the grid" between lines still gets
 * the right BPM (syncTake then snaps later phrases onto the first phrase's grid).
 * @param {Array<{ time: number, w: number, group?: number }>} onsets
 * @returns {{ bpm: number, phase: number, confidence: number, groupPhases: Map<number, number> }|null}
 */
export function fitTempoGrid(onsets, opts = {}) {
  const minBpm = opts.minBpm ?? MIN_SYNC_BPM;
  const maxBpm = opts.maxBpm ?? MAX_SYNC_BPM;
  if (!onsets || onsets.length < 3) return null;
  const t0 = onsets[0].time;
  // Phrases with fewer than 3 syllables share the previous phrase's phase.
  const raw = onsets.map((o) => ({ time: o.time - t0, w: o.w, g: o.group ?? 0 }));
  const counts = new Map();
  for (const o of raw) counts.set(o.g, (counts.get(o.g) || 0) + 1);
  let cur = raw[0].g;
  for (const o of raw) {
    if (o.g !== cur && counts.get(o.g) >= 3) cur = o.g;
    o.g = cur;
  }
  const groups = [...new Set(raw.map((o) => o.g))].map((g) => raw.filter((o) => o.g === g));
  const span = raw[raw.length - 1].time;
  const wsum = raw.reduce((a, o) => a + o.w, 0);
  let best = null;
  for (let bpm = minBpm; bpm <= maxBpm + 1e-9; bpm += 0.25) {
    const P = 60 / bpm;
    // Chance level of a random onset landing near this grid; denser grids must beat it.
    const chance = Math.min(1, (GRID_SIGMA * Math.sqrt(2 * Math.PI)) / (P / 2)) * 0.8 * (1 + 0.03 * (groups.length - 1));
    const beatsInSpan = Math.max(1, span / P);
    let total = 0;
    let beatsTot = 0;
    const phases = [];
    for (const gr of groups) {
      let gb = null;
      for (let ph = 0; ph < P; ph += P / 60) {
        const r = gridScore(gr, P, ph, wsum);
        if (!gb || r.s > gb.s) gb = { ...r, ph };
      }
      total += gb.s;
      beatsTot += gb.beats;
      phases.push(gb.ph);
    }
    const cover = Math.min(1, (beatsTot * raw.length) / (beatsInSpan + 1));
    const score = total - chance + 0.15 * cover;
    if (!best || score > best.score) best = { bpm, phases, score };
  }
  // Weighted least squares on the eighth grid: one shared period, one intercept per phrase.
  let P = 60 / best.bpm;
  let phases = best.phases.slice();
  for (let iter = 0; iter < 3; iter++) {
    let num = 0;
    let den = 0;
    const stats = groups.map((gr, gi) => {
      const pts = [];
      for (const o of gr) {
        const k = Math.round((o.time - phases[gi]) / (P / 2));
        const d = o.time - phases[gi] - (k * P) / 2;
        if (Math.abs(d) <= 0.08) pts.push({ k, t: o.time, w: o.w });
      }
      const sw = pts.reduce((a, q) => a + q.w, 0);
      const kb = sw ? pts.reduce((a, q) => a + q.w * q.k, 0) / sw : 0;
      const tb = sw ? pts.reduce((a, q) => a + q.w * q.t, 0) / sw : 0;
      for (const q of pts) {
        num += q.w * (q.k - kb) * (q.t - tb);
        den += q.w * (q.k - kb) ** 2;
      }
      return { sw, kb, tb };
    });
    if (den < 1e-9) break;
    const nb = (2 * num) / den;
    if (!(nb > 60 / (maxBpm * 1.05) && nb < 60 / (minBpm * 0.95))) break;
    P = nb;
    phases = stats.map((st, gi) => (st.sw ? st.tb - (st.kb * P) / 2 : phases[gi]));
  }
  let conf = 0;
  groups.forEach((gr, gi) => {
    conf += gridScore(gr, P, phases[gi], wsum).s;
  });
  const groupPhases = new Map();
  groups.forEach((gr, gi) => groupPhases.set(gr[0].g, phases[gi] + t0));
  return { bpm: 60 / P, phase: phases[0] + t0, confidence: Math.max(0, Math.min(1, conf)), groupPhases, groupOf: raw.map((o) => o.g) };
}

/**
 * Tag each onset with its phrase: a new phrase starts after ≥ PHRASE_GAP_SEC of silence.
 * (v0.5.5: was 0.45 s, which split a plain "1, 2, 3, 4" count into one phrase per word.)
 */
export const PHRASE_GAP_SEC = 0.8;
export function tagPhrases(analysis, minGapSec = PHRASE_GAP_SEC) {
  const { notes, onsets, hopSec } = analysis;
  const starts = [];
  let g = 0;
  notes.forEach((n, i) => {
    if (i > 0 && (n.start - notes[i - 1].end) * hopSec >= minGapSec) g++;
    starts.push({ t: n.start * hopSec, g, gapStart: i > 0 ? notes[i - 1].end * hopSec : 0 });
  });
  for (const o of onsets) {
    let grp = 0;
    for (const st of starts) if (st.t <= o.time + 0.03) grp = st.g;
    o.group = grp;
  }
  // Gap (silence) before each phrase, for snapping.
  const gaps = new Map();
  for (const st of starts) if (st.g > 0 && !gaps.has(st.g)) gaps.set(st.g, [st.gapStart, st.t]);
  return gaps;
}

/**
 * First strong downbeat (seconds) on the fitted grid. A syllable on an off-beat eighth, or a
 * weak on-beat syllable right before a stronger one, is treated as a pickup.
 */
export function chooseDownbeat(onsets, grid) {
  const P = 60 / grid.bpm;
  const first = onsets[0];
  const pos = (t) => (t - grid.phase) / (P / 2);
  const k0 = Math.round(pos(first.time));
  let beatIdx = (k0 & 1) === 0 ? k0 / 2 : (k0 + 1) / 2; // off-beat → next beat
  const next = onsets[1];
  if ((k0 & 1) === 0 && next) {
    const kn = Math.round(pos(next.time));
    if (kn === k0 + 2 && next.w > first.w * 1.6) beatIdx = kn / 2;
  }
  return grid.phase + beatIdx * P;
}

/**
 * Tempo of the sung phrase.
 * @returns {{ bpm: number, confidence: number, phraseSec: number, bars: number, phase?: number }}
 */
export function estimateTempo(x, sr, opts = {}) {
  const minBpm = opts.minBpm ?? MIN_SYNC_BPM;
  const maxBpm = opts.maxBpm ?? MAX_SYNC_BPM;
  const v = opts.analysis || analyzeVoice(x, sr);
  const start = opts.start ?? (v.found ? v.voicedStart : 0);
  const end = opts.end ?? (v.found ? v.voicedEnd : x.length);
  const phraseSec = Math.max(0, (end - start) / sr);
  let grid = null;
  if (v.found) {
    tagPhrases(v);
    // One shared grid first. Separate per-phrase phases are only used when they fit clearly
    // better (a singer who paused off the beat) — on a steady count they just add freedom
    // that bends the tempo estimate (v0.5.5).
    const single = fitTempoGrid(v.onsets.map((o) => ({ ...o, group: 0 })), { minBpm, maxBpm });
    const grouped = new Set(v.onsets.map((o) => o.group)).size > 1 ? fitTempoGrid(v.onsets, { minBpm, maxBpm }) : null;
    grid = grouped && (!single || grouped.confidence > single.confidence + 0.1) ? grouped : single;
  }
  if (!grid || grid.confidence < 0.2) {
    // Not confident: estimate from the spacing between syllables, never from the phrase length
    // divided into bars (v0.5.4 bug: N·4/phraseSec drifts whenever the take has a tail).
    const bpm = v.found ? ioiTempo(v.onsets, minBpm, maxBpm) : 0;
    return { bpm, confidence: grid ? grid.confidence * 0.5 : 0, phraseSec, bars: nearestBars(phraseSec, bpm || 96) };
  }
  return {
    bpm: Math.round(grid.bpm * 10) / 10,
    confidence: grid.confidence,
    phraseSec,
    bars: nearestBars(phraseSec, grid.bpm),
    phase: grid.phase,
    grid,
  };
}

/** Median inter-onset interval, octave-folded into range. 0 if there is too little to go on. */
export function ioiTempo(onsets, minBpm = MIN_SYNC_BPM, maxBpm = MAX_SYNC_BPM) {
  const iois = [];
  for (let i = 1; i < onsets.length; i++) {
    const d = onsets[i].time - onsets[i - 1].time;
    if (d > 0.12 && d < 1.5) iois.push(d);
  }
  if (iois.length < 3) return 0;
  iois.sort((a, b) => a - b);
  let bpm = 60 / iois[iois.length >> 1];
  while (bpm > maxBpm) bpm /= 2;
  while (bpm < minBpm) bpm *= 2;
  return bpm;
}

/** Quarter notes in a bar. 4/4 is 4; 3/4 is 3; 2/4 is 2; 6/8 is 3 (not 6). */
function quarterBeatsOf(opts) {
  const q = Number(opts && opts.quarterBeats);
  if (q === 2 || q === 3 || q === 4) return q;
  return 4;
}

function barSeconds(bpm, quarterBeats = 4) {
  return (quarterBeats * 60) / bpm;
}

/** Bar count (1/2/4/8) whose length is closest to the phrase at this BPM. */
export function nearestBars(phraseSec, bpm) {
  const bars = phraseSec / barSeconds(bpm);
  let best = 1;
  for (const b of BAR_CHOICES) {
    if (Math.abs(Math.log(b / Math.max(bars, 1e-3))) < Math.abs(Math.log(best / Math.max(bars, 1e-3)))) best = b;
  }
  return best;
}

function fitBpmToBars(phraseSec, guess, minBpm, maxBpm) {
  if (phraseSec <= 0) return guess;
  let best = guess;
  let err = Infinity;
  for (const b of BAR_CHOICES) {
    const bpm = (b * 4 * 60) / phraseSec;
    if (bpm < minBpm || bpm > maxBpm) continue;
    const e = Math.abs(bpm - guess);
    if (e < err) {
      err = e;
      best = bpm;
    }
  }
  return best;
}

/**
 * Pick the loop bar count for a stretched phrase, preferring a ratio near 1 (0.85–1.18)
 * and never outside 0.68–1.45. ratio = loop length / phrase length.
 */
export function chooseBars(phraseSec, bpm, opts = {}) {
  const bar = barSeconds(bpm);
  let best = null;
  for (const b of BAR_CHOICES) {
    const ratio = (b * bar) / Math.max(phraseSec, 1e-3);
    const inRange = ratio >= MIN_STRETCH && ratio <= MAX_STRETCH;
    const preferred = ratio >= 0.85 && ratio <= 1.18;
    const cost = Math.abs(Math.log(ratio)) - (preferred ? 1 : 0) - (inRange ? 1 : 0);
    if (!best || cost < best.cost) best = { bars: b, ratio, cost, inRange };
  }
  return { bars: best.bars, ratio: clampRatio(best.ratio) };
}

export function clampRatio(r) {
  return Math.max(MIN_STRETCH, Math.min(MAX_STRETCH, r));
}

/**
 * WSOLA time-stretch (pitch preserved). Output has exactly `targetLength` samples.
 * @param {Float32Array} x
 * @param {number} sr
 * @param {number} targetLength
 */
export function wsolaStretch(x, sr, targetLength, opts = {}) {
  const outLen = Math.max(0, Math.round(targetLength));
  const out = new Float32Array(outLen);
  if (!x.length || !outLen) return out;
  const alpha = outLen / x.length;
  if (Math.abs(alpha - 1) < 1e-4) {
    out.set(x.subarray(0, outLen));
    return out;
  }
  const N = Math.max(64, 2 * Math.round((sr * (opts.frameMs ?? 40)) / 2000));
  const Hs = N / 2;
  const Ha = Hs / alpha;
  const delta = Math.round((sr * (opts.toleranceMs ?? 10)) / 1000);
  const win = new Float32Array(N);
  for (let i = 0; i < N; i++) win[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N);
  const norm = new Float32Array(outLen + N);
  const acc = new Float32Array(outLen + N);
  const get = (i) => (i >= 0 && i < x.length ? x[i] : 0);
  const stride = Math.max(1, Math.round(sr / 12000));

  let prevPos = 0; // where the previous frame was taken from in the input
  const frames = Math.ceil(outLen / Hs) + 1;
  for (let k = 0; k < frames; k++) {
    const outPos = k * Hs;
    let pos;
    if (k === 0) {
      pos = 0;
    } else {
      const nominal = Math.round(k * Ha);
      const natural = prevPos + Hs; // natural continuation of the last copied frame
      let bestOff = 0;
      let bestC = -Infinity;
      for (let d = -delta; d <= delta; d++) {
        const cand = nominal + d;
        let c = 0;
        for (let i = 0; i < N; i += stride) c += get(natural + i) * get(cand + i) * win[i];
        if (c > bestC) {
          bestC = c;
          bestOff = d;
        }
      }
      pos = nominal + bestOff;
    }
    for (let i = 0; i < N; i++) {
      const o = outPos + i;
      if (o >= acc.length) break;
      acc[o] += get(pos + i) * win[i];
      norm[o] += win[i];
    }
    prevPos = pos;
  }
  for (let i = 0; i < outLen; i++) {
    const v = norm[i] > 1e-9 ? acc[i] / norm[i] : i < Hs ? get(i) : 0;
    out[i] = Number.isFinite(v) ? v : 0;
  }
  return out;
}

/**
 * Move later phrases onto the first phrase's eighth-note grid by trimming or padding the
 * silence just before each one (never touching sung audio).
 * @returns {{ samples: Float32Array, moves: number[] } | null}
 */
export function snapPhrases(raw, sr, analysis, grid) {
  const gaps = tagPhrases(analysis);
  const half = 30 / grid.bpm;
  const moves = [];
  const edits = [];
  // Every edit shifts all later audio, so each later phrase only needs the *remaining*
  // correction. v0.5.4 applied each phrase's full offset on top of the earlier edits, so the
  // corrections piled up phrase after phrase — the vocal slid late against the band.
  let moved = 0; // seconds of shift already applied to everything after the last edit
  const ordered = [...grid.groupPhases].filter(([g]) => gaps.has(g)).sort((a, b) => gaps.get(a[0])[0] - gaps.get(b[0])[0]);
  for (const [g, phase] of ordered) {
    let d = (phase - grid.phase) % half;
    if (d > half / 2) d -= half;
    if (d < -half / 2) d += half;
    // Desired total displacement of this phrase is −d; earlier edits already moved it by `moved`.
    let need = (-d - moved) % half;
    if (need > half / 2) need -= half;
    if (need < -half / 2) need += half;
    const [gs, ge] = gaps.get(g);
    if (Math.abs(need) < 0.004 || ge - gs < Math.abs(need) + 0.1) continue;
    // need < 0: phrase is late → remove silence; need > 0: pad silence.
    edits.push({ at: Math.round(((gs + ge) / 2) * sr), n: Math.round(-need * sr) });
    moved += -Math.round(-need * sr) / sr;
    moves.push(Math.round(need * 1000));
  }
  if (!edits.length) return null;
  edits.sort((a, b) => a.at - b.at);
  const parts = [];
  let pos = 0;
  let len = 0;
  for (const e of edits) {
    parts.push(raw.subarray(pos, e.at));
    len += e.at - pos;
    if (e.n > 0) pos = e.at + e.n;
    else {
      const pad = raw.subarray(Math.max(0, e.at + e.n), e.at); // repeat a bit of room tone
      parts.push(pad);
      len += pad.length;
      pos = e.at;
    }
  }
  parts.push(raw.subarray(pos));
  len += raw.length - pos;
  const out = new Float32Array(len);
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return { samples: out, moves };
}

/**
 * End of the sung content for bar fitting. A syllable that only starts in the last 0.3 s of the
 * take was cut off by the stop button (or is the next bar's "one" bleeding in): it must not
 * double the loop length — it is faded out at the loop end instead.
 */
function contentEnd(analysis, len, sr) {
  const { notes, hopSec } = analysis;
  if (!notes || !notes.length) return analysis.voicedEnd;
  const cut = len / sr - 0.3;
  let end = 0;
  for (const n of notes) if (n.start * hopSec < cut) end = Math.max(end, Math.round(n.end * hopSec * sr));
  return end > 0 ? Math.min(end, analysis.voicedEnd) : analysis.voicedEnd;
}

/** Fraction of an onset's 8th-grid residual (seconds, in (−half/2, half/2]). */
function gridResidual(t, phase, half) {
  let d = (t - phase) % half;
  if (d > half / 2) d -= half;
  if (d <= -half / 2) d += half;
  return d;
}

/**
 * Take recorded against the click (metronome, band or count-in): the capture already starts on
 * beat 1 of the record frame and the tempo is known. Keep the click tempo exactly — no tempo
 * detection, no phrase snapping, no pickup reinterpretation — and only remove one constant
 * offset (mic/latency or the singer sitting a hair behind). Returns null when the voice clearly
 * did not follow the click (count-in only, then the singer drifted): the free path handles it.
 */
function clickSync(raw, sr, analysis, onset, opts, mode, nudgeMs) {
  const clickBpm = opts.clickBpm;
  const bpmIn = opts.bpm || clickBpm;
  // Beat 1 of the record frame sits `lead` seconds into the take (a short pre-roll is kept so a
  // "one" sung a hair early keeps its attack; it wraps to the loop end as a pickup).
  const lead = Math.max(0, Number(opts.clickLeadSec) || 0);
  const P = 60 / clickBpm;
  const half = P / 2;
  const strong = analysis.onsets.filter((o) => o.w >= 0.25);
  const pts = strong.length >= 3 ? strong : analysis.onsets;
  // Verify the take actually follows the click.
  const free = pts.length >= 4 ? fitTempoGrid(pts.map((o) => ({ ...o, group: 0 }))) : null;
  if (free && free.confidence >= 0.35) {
    let r = free.bpm / clickBpm;
    while (r > Math.SQRT2) r /= 2;
    while (r < Math.SQRT1_2) r *= 2;
    if (Math.abs(r - 1) > 0.04) return null;
  }
  // One global offset: weighted median of the residuals against the click's 8th grid.
  let offset = 0;
  if (pts.length) {
    const rs = pts.map((o) => ({ d: gridResidual(o.time, lead, half), q: gridResidual(o.time, lead, P), w: o.w })).sort((a, b) => a.d - b.d);
    const wt = rs.reduce((a, q) => a + q.w, 0);
    let acc = 0;
    for (const q of rs) {
      acc += q.w;
      if (acc >= wt / 2) {
        offset = q.d;
        break;
      }
    }
    offset = Math.max(-CLICK_OFFSET_LIMIT, Math.min(CLICK_OFFSET_LIMIT, offset));
    const within = rs.filter((q) => Math.abs(q.d - offset) < 0.06).reduce((a, q) => a + q.w, 0);
    if (pts.length >= 4 && within < 0.5 * wt) return null;
    // Words that sit on the click's off-beats (half a beat away) did not follow the click.
    const onBeat = rs.filter((q) => Math.abs(q.q - offset) < 0.06).reduce((a, q) => a + q.w, 0);
    if (pts.length >= 4 && onBeat < within - onBeat) return null;
  }

  let ratio;
  let bpm;
  if (mode === 'voice') {
    bpm = clickBpm;
    ratio = 1;
  } else {
    bpm = bpmIn;
    let r = clickBpm / bpmIn;
    while (r > Math.SQRT2) r /= 2;
    while (r < Math.SQRT1_2) r *= 2;
    ratio = clampRatio(r);
  }
  // Bars: the record frame, re-expressed at the output tempo (half/double-time folds).
  // Phrase take (no fixed frame): the smallest bar count that holds the sung content.
  const q = quarterBeatsOf(opts);
  const sungSec = contentEnd(analysis, raw.length, sr) / sr - lead - offset;
  const frameBars = opts.clickBars || BAR_CHOICES.find((b) => b * q * P >= sungSec - 0.3 * P) || 8;
  let bars = opts.fixedBars;
  if (!bars) {
    const want = (frameBars * ratio * bpm) / clickBpm;
    bars = BAR_CHOICES.reduce((a, b) => (Math.abs(b - want) < Math.abs(a - want) ? b : a), BAR_CHOICES[0]);
  }
  const loopLen = Math.round(bars * barSeconds(bpm, q) * sr);
  const body = Math.abs(ratio - 1) > 0.0005 ? wsolaStretch(raw, sr, Math.round(raw.length * ratio)) : Float32Array.from(raw);
  const shift = Math.round((nudgeMs / 1000 - (lead + offset) * ratio) * sr);
  const out = placeLoop(body, loopLen, shift, sr, false);
  return {
    samples: out,
    bpm,
    bars,
    info: {
      mode,
      clickLocked: true,
      clickBpm,
      attackSample: onset.attackSample,
      downbeatSample: 0,
      trimMs: 0,
      offsetMs: Math.round(offset * 1000),
      pickupMs: 0,
      detectedBpm: clickBpm,
      detectedBpmExact: free ? Math.round(free.bpm * 100) / 100 : clickBpm,
      confidence: free ? Math.round(free.confidence * 100) / 100 : 1,
      ratio: Math.round(ratio * 1000) / 1000,
      nudgeMs,
      bars,
      bpm,
      phraseSec: Math.round((raw.length / sr) * 100) / 100,
      phrasesSnapped: 0,
    },
  };
}


/**
 * v0.5.8 grid-locked take (the default for takes sung against the count-in / click / band):
 * the capture already starts a fixed, latency-compensated pre-roll before bar 1, so sample
 * `lead` IS the downbeat the chaser shows. There is NO onset detection, offset estimate or
 * phrase snapping — silence before the first word stays silence, and a word sung a little early
 * (inside the pre-roll) wraps to the loop end as a pickup instead of being cut. Only the
 * optional manual nudge moves it. The raw take is never modified.
 */
function gridSync(raw, sr, analysis, onset, opts, mode, nudgeMs) {
  const clickBpm = opts.clickBpm;
  const bpmIn = opts.bpm || clickBpm;
  const lead = Math.max(0, Number(opts.clickLeadSec) || 0);
  let ratio;
  let bpm;
  if (mode === 'voice') {
    bpm = clickBpm;
    ratio = 1;
  } else {
    bpm = bpmIn;
    let r = clickBpm / bpmIn;
    while (r > Math.SQRT2) r /= 2;
    while (r < Math.SQRT1_2) r *= 2;
    ratio = clampRatio(r);
  }
  const P = 60 / clickBpm;
  const q = quarterBeatsOf(opts);
  const sungSec = Math.max(0, contentEnd(analysis, raw.length, sr) / sr - lead);
  const frameBars = opts.clickBars || BAR_CHOICES.find((b) => b * q * P >= sungSec - 0.3 * P) || 8;
  let bars = opts.fixedBars;
  if (!bars) {
    const want = (frameBars * ratio * bpm) / clickBpm;
    bars = BAR_CHOICES.reduce((a, b) => (Math.abs(b - want) < Math.abs(a - want) ? b : a), BAR_CHOICES[0]);
  }
  const loopLen = Math.round(bars * barSeconds(bpm, q) * sr);
  const body = Math.abs(ratio - 1) > 0.0005 ? wsolaStretch(raw, sr, Math.round(raw.length * ratio)) : Float32Array.from(raw);
  const fin = Math.min(body.length, Math.round(sr * 0.005));
  for (let i = 0; i < fin; i++) body[i] *= i / fin;
  const shift = Math.round((nudgeMs / 1000 - lead * ratio) * sr);
  const out = placeLoop(body, loopLen, shift, sr, false, Math.round(0.3 * sr));
  return {
    samples: out,
    bpm,
    bars,
    info: {
      mode,
      clickLocked: true,
      gridLocked: true,
      clickBpm,
      attackSample: onset.attackSample,
      downbeatSample: 0,
      trimMs: 0,
      offsetMs: 0,
      pickupMs: 0,
      leadMs: Math.round(lead * 1000),
      detectedBpm: clickBpm,
      detectedBpmExact: clickBpm,
      confidence: 1,
      ratio: Math.round(ratio * 1000) / 1000,
      nudgeMs,
      bars,
      bpm,
      phraseSec: Math.round((raw.length / sr) * 100) / 100,
      phrasesSnapped: 0,
      silent: !onset.found,
    },
  };
}

/**
 * Lay `body` into a loop of loopLen samples starting at `shift`. Audio before 0 wraps to the
 * loop end (pickups); audio past the loop end is cut with a short fade. Optional fade-in.
 */
function placeLoop(body, loopLen, shift, sr, fadeHead = true, wrapTailMax = 0) {
  if (fadeHead) {
    const fadeIn = Math.min(body.length, Math.round((sr * PREROLL_MS) / 1000));
    for (let i = 0; i < fadeIn; i++) body[i] *= i / fadeIn;
  }
  const fadeOut = Math.min(body.length, Math.round(sr * 0.04));
  for (let i = 0; i < fadeOut; i++) body[body.length - 1 - i] *= i / fadeOut;
  const out = new Float32Array(loopLen);
  let truncated = false;
  let lastIdx = loopLen;
  for (let j = 0; j < body.length; j++) {
    const idx = j + shift;
    if (idx < 0) continue;
    if (idx >= loopLen) {
      // v0.5.8 grid-locked take: a short tail past the loop end wraps onto the loop start
      // (a word ringing past bar 4 is kept, not clipped).
      if (wrapTailMax > 0 && idx - loopLen < wrapTailMax) {
        out[idx - loopLen] += body[j];
        continue;
      }
      truncated = true;
      break;
    }
    out[idx] = body[j];
    lastIdx = idx;
  }
  if (truncated) {
    const f = Math.min(lastIdx + 1, Math.round(sr * 0.02));
    for (let i = 0; i < f; i++) out[lastIdx - i] *= i / f;
  }
  for (let j = 0; j < body.length && j + shift < 0; j++) {
    const idx = j + shift + loopLen;
    if (idx >= 0 && idx < loopLen) out[idx] += body[j];
  }
  return out;
}

/**
 * Build the synced take. Raw samples are never modified.
 * @param {Float32Array} raw
 * @param {number} sr
 * @param {{ mode: 'off'|'voice'|'lock', bpm: number, bars?: number, nudgeMs?: number, fixedBars?: number }} opts
 * @returns {{ samples: Float32Array, bpm: number, bars: number, info: object }}
 */
export function syncTake(raw, sr, opts) {
  const mode = SYNC_MODES.includes(opts.mode) ? opts.mode : 'off';
  const bpmIn = opts.bpm || 90;
  const barsIn = opts.bars || 4;
  const nudgeMs = Math.max(-NUDGE_LIMIT_MS, Math.min(NUDGE_LIMIT_MS, Number(opts.nudgeMs) || 0));
  if (!raw || !raw.length || mode === 'off') {
    return {
      samples: raw,
      bpm: bpmIn,
      bars: barsIn,
      info: { mode: 'off', trimMs: 0, detectedBpm: 0, ratio: 1, nudgeMs: 0, confidence: 0 },
    };
  }
  const analysis = analyzeVoice(raw, sr);
  const onset = detectFirstOnset(raw, sr, { analysis });
  if (opts.gridLocked && opts.clickBpm > 0) {
    return gridSync(raw, sr, analysis, onset, opts, mode, nudgeMs);
  }
  if (!onset.found) {
    return {
      samples: raw,
      bpm: bpmIn,
      bars: barsIn,
      info: { mode, trimMs: 0, detectedBpm: 0, ratio: 1, nudgeMs, confidence: 0, silent: true },
    };
  }
  if (opts.clickBpm > 0) {
    const locked = clickSync(raw, sr, analysis, onset, opts, mode, nudgeMs);
    if (locked) return locked;
    // The voice did not follow the click: analyse it freely, but keep the record frame's bars.
    if (opts.clickBars && !opts.fixedBars) opts = { ...opts, fixedBars: opts.clickBars };
  }
  const end = Math.max(onset.attackSample + 1, detectLastOffset(raw, sr, { analysis }));
  const tempo = estimateTempo(raw, sr, { analysis, start: onset.attackSample, end });
  const confident = !!tempo.grid;
  // Phrases sung after a free pause: nudge each one (inside its silent gap) onto the first
  // phrase's grid, then sync the snapped copy. The raw take itself is never changed.
  if (confident && !opts._snapped && tempo.grid.groupPhases.size > 1) {
    const snapped = snapPhrases(raw, sr, analysis, tempo.grid);
    if (snapped) return syncTake(snapped.samples, sr, { ...opts, _snapped: snapped.moves });
  }
  // Beat 1 = first strong downbeat on the sung grid (pickups play before it, wrapped).
  const downbeatSec = confident ? chooseDownbeat(analysis.onsets, tempo.grid) : onset.attackSample / sr;
  // Beat 1 may sit a little before the first audible onset (a word cut at the capture start or a
  // late first syllable): keep the grid point and pad, rather than dragging the grid onto the
  // late syllable (v0.5.4 clamped it, which shifted every later beat early).
  const downbeat = Math.max(onset.onsetSample - Math.round(0.25 * sr), Math.min(end - 1, Math.round(downbeatSec * sr)));
  const pickupSec = Math.max(0, (downbeat - onset.onsetSample) / sr);
  const phraseSec = (end - onset.onsetSample) / sr;
  // What must fit in the loop: the sung part after beat 1 (to the last clean release) plus the
  // pickup that wraps in front of it. Release tails may overlap the pickup a little.
  const afterDownSec = Math.max(0, (contentEnd(analysis, raw.length, sr) - downbeat) / sr);
  const aligned = raw.subarray(onset.onsetSample, end);
  const q = quarterBeatsOf(opts);
  const fits = (b, beatSec, r) => b * q * beatSec >= (afterDownSec + pickupSec) * r - 0.3 * beatSec;

  let bpm = bpmIn;
  let bars;
  let ratio;
  if (mode === 'voice') {
    // Not confident: syllable spacing, else keep the groove tempo — never phrase length ÷ bars.
    const detected = confident ? tempo.grid.bpm : tempo.bpm || bpmIn;
    bpm = Math.max(MIN_SYNC_BPM, Math.min(MAX_SYNC_BPM, Math.round(detected)));
    // The groove runs at a whole BPM: nudge the vocal by the tiny difference so it never drifts.
    ratio = detected / bpm;
    if (opts.fixedBars) bars = opts.fixedBars;
    else bars = BAR_CHOICES.find((b) => fits(b, 60 / bpm, ratio)) || 8;
  } else {
    // Lock to Beat: scale the singer's beat onto the groove beat.
    let r = confident ? tempo.grid.bpm / bpmIn : 1;
    // Octave-fold so we never time-stretch by ~2× (half/double-time feel).
    while (r > Math.SQRT2) r /= 2;
    while (r < Math.SQRT1_2) r *= 2;
    // Not confident: no stretch at all (v0.5.4 stretched the phrase span to fill whole bars,
    // which slowed a take with a tail and slid every later beat late).
    ratio = clampRatio(r);
    if (opts.fixedBars) bars = opts.fixedBars;
    else bars = BAR_CHOICES.find((b) => fits(b, 60 / bpmIn, ratio)) || 8;
  }

  const loopLen = Math.round(bars * barSeconds(bpm, q) * sr);
  const stretchedLen = Math.round(aligned.length * ratio);
  const body = Math.abs(ratio - 1) > 0.0005 ? wsolaStretch(aligned, sr, stretchedLen) : Float32Array.from(aligned);

  // Place the downbeat on beat 1: pre-roll, pickup notes (and any negative nudge) wrap to
  // the very end of the loop, where they play as a pickup into the next downbeat.
  const preSamples = Math.round((downbeat - onset.onsetSample) * ratio);
  const shift = Math.round((nudgeMs / 1000) * sr) - preSamples;
  const out = placeLoop(body, loopLen, shift, sr, true);

  return {
    samples: out,
    bpm,
    bars,
    info: {
      mode,
      attackSample: onset.attackSample,
      downbeatSample: downbeat,
      trimMs: Math.round((onset.attackSample / sr) * 1000),
      pickupMs: Math.round((downbeat - onset.attackSample) / sr * 1000),
      detectedBpm: Math.round(tempo.bpm),
      detectedBpmExact: Math.round((confident ? tempo.grid.bpm : tempo.bpm) * 100) / 100,
      confidence: Math.round(tempo.confidence * 100) / 100,
      ratio: Math.round(ratio * 1000) / 1000,
      nudgeMs,
      bars,
      bpm,
      phraseSec: Math.round(phraseSec * 100) / 100,
      phrasesSnapped: opts._snapped ? opts._snapped.length : 0,
    },
  };
}

/** Short readout, e.g. "Trimmed 180ms lead-in · Detected 94 BPM · stretch 1.04×". */
export function syncReadout(info) {
  if (!info || info.mode === 'off') return 'Raw take — sync is off';
  if (info.silent && !info.gridLocked) return 'No clear vocal found — kept raw take';
  if (info.gridLocked) {
    const p = ['Locked to your click · ' + info.clickBpm + ' BPM', 'grid-locked'];
    if (info.silent) p.push('no clear vocal found');
    if (Math.abs(info.ratio - 1) > 0.005) p.push('stretch ' + info.ratio.toFixed(2) + '×');
    if (info.nudgeMs) p.push('nudge ' + (info.nudgeMs > 0 ? '+' : '') + info.nudgeMs + 'ms');
    return p.join(' · ');
  }
  if (info.clickLocked) {
    const p = ['Locked to your click · ' + info.clickBpm + ' BPM'];
    if (Math.abs(info.offsetMs || 0) >= 5) p.push('mic offset ' + (info.offsetMs > 0 ? '−' : '+') + Math.abs(info.offsetMs) + 'ms');
    if (Math.abs(info.ratio - 1) > 0.005) p.push('stretch ' + info.ratio.toFixed(2) + '×');
    if (info.nudgeMs) p.push('nudge ' + (info.nudgeMs > 0 ? '+' : '') + info.nudgeMs + 'ms');
    return p.join(' · ');
  }
  const parts = ['Trimmed ' + info.trimMs + 'ms lead-in', 'Detected ' + info.detectedBpm + ' BPM'];
  if (info.mode === 'lock' && Math.abs(info.ratio - 1) > 0.005) parts.push('stretch ' + info.ratio.toFixed(2) + '×');
  if (info.nudgeMs) parts.push('nudge ' + (info.nudgeMs > 0 ? '+' : '') + info.nudgeMs + 'ms');
  return parts.join(' · ');
}
