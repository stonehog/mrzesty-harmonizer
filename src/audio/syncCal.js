/**
 * v0.5.9 "Sync check": measure how late the app's sound reaches the singer and how late the
 * singer's voice reaches the app (Bluetooth headphones can add 150-300 ms that no browser
 * reports), then use that measured round trip when placing takes.
 *
 * Pure math + a tiny localStorage store (no Web Audio here, so it is all unit-tested):
 *   - assignToClicks     pair taps / sung onsets with the click they answer
 *   - robustOffset       median offset with outliers rejected, plus a quality verdict
 *   - calibrationFromOffset  split a measured offset into output / input / round trip
 *   - detectEnergyOnsets sung "ta" (or a click heard by the mic) -> onset times
 *   - estimateClockOffset    map performance.now() onto the audio clock for tap times
 *   - routeKey / looksBluetooth / latencyWarning / store helpers
 */

/** Click spacing: 0.75 s keeps a delay of up to ~0.6 s unambiguous (taps are matched to the click before them). */
export const SYNC_PERIOD_SEC = 0.75;
/** Total clicks played; the first WARMUP are ignored while the singer locks on. */
export const SYNC_CLICKS = 10;
export const SYNC_WARMUP = 2;
/** Largest round trip we will store / apply (s). */
export const MAX_ROUND_TRIP_SEC = 0.6;
/** A tap/onset earlier than this before a click is matched to the click before it. */
export const MATCH_EARLY_SEC = 0.15;
export const MIN_VALID_RESPONSES = 4;
export const SPREAD_OK_MS = 45;
/**
 * v0.5.10 count-in before the measured clicks: 4 lower "count" clicks (4-3-2-1) so the singer is
 * ready when the first measured click comes. Never measured.
 */
export const SYNC_COUNT_IN = 4;
export const SYNC_LEAD_SEC = 0.6;
/** Brian's AirPods measurements (222-250 ms): starting estimate for the visuals on Bluetooth. */
export const BLUETOOTH_ESTIMATE_MS = 230;
const STORE_KEY = 'mz-sync-cal';
const OFFERED_KEY = 'mz-sync-offered';
const DISMISS_KEY = 'mz-sync-nudge-off';

const median = (a) => {
  const s = [...a].sort((x, y) => x - y);
  const n = s.length;
  if (!n) return NaN;
  return n % 2 ? s[(n - 1) >> 1] : (s[n / 2 - 1] + s[n / 2]) / 2;
};

/** Click times (audio clock) for a sync check starting at `start`. */
export function syncClickTimes(start, n = SYNC_CLICKS, period = SYNC_PERIOD_SEC) {
  return Array.from({ length: n }, (_, i) => start + i * period);
}

/**
 * Pair each response time (tap / onset) with the click it answers and return the offsets
 * (seconds, positive = after the click). A response belongs to the latest click that is at most
 * MATCH_EARLY_SEC in its future, so anything from -0.15 s up to one period after a click counts
 * for that click. Responses before the warm-up clicks, or outside the click run, are ignored.
 * @returns {number[]}
 */
export function assignToClicks(clicks, responses, { warmup = SYNC_WARMUP, early = MATCH_EARLY_SEC } = {}) {
  const out = [];
  if (!clicks.length) return out;
  const period = clicks.length > 1 ? clicks[1] - clicks[0] : SYNC_PERIOD_SEC;
  for (const r of responses) {
    if (!Number.isFinite(r)) continue;
    let k = Math.floor((r - clicks[0] + early) / period);
    if (k < warmup || k >= clicks.length) continue;
    out.push(r - clicks[k]);
  }
  return out;
}

/**
 * Median with outliers rejected: repeatedly drop values farther than max(35 ms, 3 robust sigmas)
 * from the median, then take the median of what is left.
 * @param {number[]} offsetsSec
 * @returns {{ offsetMs: number, kept: number, rejected: number, spreadMs: number, ok: boolean, reason: string }}
 */
export function robustOffset(offsetsSec, { minValid = MIN_VALID_RESPONSES, spreadOkMs = SPREAD_OK_MS } = {}) {
  let xs = offsetsSec.filter(Number.isFinite).map((v) => v * 1000);
  const total = xs.length;
  if (total < minValid) {
    return { offsetMs: NaN, kept: total, rejected: 0, spreadMs: NaN, ok: false, reason: 'too-few' };
  }
  for (let iter = 0; iter < 5; iter++) {
    const m = median(xs);
    const mad = median(xs.map((v) => Math.abs(v - m)));
    const limit = Math.max(35, 3 * 1.4826 * mad);
    const next = xs.filter((v) => Math.abs(v - m) <= limit);
    if (next.length === xs.length || next.length < 3) break;
    xs = next;
  }
  const m = median(xs);
  const spreadMs = 1.4826 * median(xs.map((v) => Math.abs(v - m)));
  const kept = xs.length;
  const enough = kept >= minValid;
  const steady = spreadMs <= spreadOkMs;
  return {
    offsetMs: Math.round(m),
    kept,
    rejected: total - kept,
    spreadMs: Math.round(spreadMs * 10) / 10,
    ok: enough && steady,
    reason: !enough ? 'too-few' : !steady ? 'uneven' : 'ok',
  };
}

/**
 * Turn a measured offset into what the engine uses.
 *  - 'tap':    you tap when you HEAR the click → the offset is the output delay; the mic's
 *              (input) delay is added from the browser's figure or a typical 15 ms.
 *  - 'sing' / 'listen': the mic hears you (or the speakers) → the offset is already the whole
 *              round trip; the output share is round trip minus the input estimate.
 * @returns {{ roundTripMs: number, outputMs: number, inputMs: number }}
 */
export function calibrationFromOffset(offsetMs, mode, inputGuessMs = 15) {
  const clamp = (v) => Math.max(0, Math.min(MAX_ROUND_TRIP_SEC * 1000, Math.round(v)));
  const inp = Math.max(0, Number(inputGuessMs) || 0);
  if (mode === 'tap') {
    const out = clamp(offsetMs);
    return { roundTripMs: clamp(out + inp), outputMs: out, inputMs: inp };
  }
  const rt = clamp(offsetMs);
  const inShare = Math.min(inp, Math.round(rt * 0.5));
  return { roundTripMs: rt, outputMs: rt - inShare, inputMs: inShare };
}

/**
 * Energy onsets: 5 ms RMS frames, a noise floor from the quiet frames, rising edges that jump
 * well above it, at least `refractorySec` apart. Used for a sung "ta" and for clicks heard by
 * the mic (speaker mode). Returns times in seconds from sample 0.
 */
export function detectEnergyOnsets(x, sr, { refractorySec = 0.25, minAbs = 0.01 } = {}) {
  const hop = Math.max(1, Math.round(sr * 0.005));
  const n = Math.floor(x.length / hop);
  if (n < 8) return [];
  const env = new Float32Array(n);
  for (let f = 0; f < n; f++) {
    let a = 0;
    for (let i = f * hop; i < (f + 1) * hop; i++) a += x[i] * x[i];
    env[f] = Math.sqrt(a / hop);
  }
  const sorted = Array.from(env).sort((p, q) => p - q);
  const floor = sorted[Math.floor(sorted.length * 0.3)] || 0;
  const peak = sorted[sorted.length - 1] || 0;
  const thr = Math.max(minAbs, floor * 4, peak * 0.25);
  const out = [];
  let last = -1e9;
  for (let f = 2; f < n; f++) {
    if (env[f] >= thr && env[f - 1] < thr) {
      // walk back to where the rise began so the onset is the attack, not the threshold crossing
      let s = f;
      while (s > 1 && env[s - 1] < env[s] && env[s - 1] > floor * 1.5) s--;
      const t = (s * hop) / sr;
      if (t - last >= refractorySec) {
        out.push(t);
        last = t;
      }
    }
  }
  return out;
}

/**
 * performance.now()/1000 → audio-clock seconds. `currentTime` only ticks in render blocks (and
 * lags on iOS), so each sample under-reads; the largest difference is the closest to the truth.
 * @param {Array<[number, number]>} samples [audioTimeSec, perfTimeSec]
 */
export function estimateClockOffset(samples) {
  let best = -Infinity;
  for (const [a, p] of samples) {
    const d = a - p;
    if (Number.isFinite(d) && d > best) best = d;
  }
  return Number.isFinite(best) ? best : 0;
}

/** DOM event timestamps are relative to timeOrigin, or (old Safari) epoch milliseconds. */
export function eventTimeToPerfSec(ts, timeOrigin = 0) {
  const t = Number(ts);
  if (!Number.isFinite(t)) return NaN;
  return (t > 1e12 && timeOrigin ? t - timeOrigin : t) / 1000;
}

// ---------------------------------------------------------------- route + warning

const BT_RE = /airpods|bluetooth|beats|buds|bose|jabra|wh-1000|wf-1000|sony|hands-?free|headset|earbud|pixel buds|powerbeats|sennheiser momentum|galaxy/i;

/** True when a device label looks like a Bluetooth headset / AirPods. */
export function looksBluetooth(label) {
  return !!label && BT_RE.test(String(label));
}

/** Stable key for "which headphones / speakers + mic am I using" (labels only exist after mic permission). */
export function routeKey(outputLabel, inputLabel) {
  const norm = (s) => String(s || '').toLowerCase().replace(/\s+/g, ' ').replace(/\(.*?\)/g, '').trim();
  const o = norm(outputLabel);
  const i = norm(inputLabel);
  return o || i ? o + '|' + i : 'default';
}

/**
 * Should we nudge toward the sync check? Only when this route has no saved sync check.
 * @param {{ outputLatency?: number, baseLatency?: number, outputLabel?: string, inputLabel?: string,
 *   calibrated?: boolean, dismissed?: boolean, webkit?: boolean }} o
 * @returns {null | { reason: 'bluetooth' | 'implausible', text: string }}
 */
export function latencyWarning(o) {
  if (o.calibrated || o.dismissed) return null;
  if (looksBluetooth(o.outputLabel) || looksBluetooth(o.inputLabel)) {
    return {
      reason: 'bluetooth',
      text: 'Bluetooth headphones delay sound, and your browser can’t tell us by how much. Run a quick Sync check so your takes line up with what you hear.',
    };
  }
  const out = Number(o.outputLatency);
  const base = Number(o.baseLatency);
  const reported = (Number.isFinite(out) && out > 0 ? out : 0) || (Number.isFinite(base) && base > 0 ? base : 0);
  const implausible = !reported || reported < 0.004 || reported > 0.45;
  if (implausible && (o.webkit || !reported)) {
    return {
      reason: 'implausible',
      text: 'This browser doesn’t report how late your headphones play. If your takes sound off-beat, run a quick Sync check to fix it.',
    };
  }
  return null;
}

// ---------------------------------------------------------------- storage

function store(s) {
  if (s) return s;
  try {
    return globalThis.localStorage || null;
  } catch {
    return null;
  }
}

/** @returns {{ v: 1, byRoute: Record<string, object>, last: string }} */
export function loadCalStore(s) {
  const st = store(s);
  try {
    const j = JSON.parse(st?.getItem(STORE_KEY) || 'null');
    if (j && j.v === 1 && j.byRoute && typeof j.byRoute === 'object') return j;
  } catch {
    /* ignore */
  }
  return { v: 1, byRoute: {}, last: '' };
}

/**
 * Save a sync check for a route.
 * @param {string} key  route key ('default' when the browser can't tell the route)
 * @param {{ roundTripMs: number, outputMs: number, inputMs: number, mode: string, spreadMs?: number, label?: string }} cal
 */
export function saveCalibration(key, cal, s) {
  const st = store(s);
  const data = loadCalStore(st);
  data.byRoute[key] = { ...cal, at: Date.now() };
  data.last = key;
  try {
    st?.setItem(STORE_KEY, JSON.stringify(data));
  } catch {
    /* ignore */
  }
  return data.byRoute[key];
}

/**
 * Saved sync check for this route. When the route can't be detected ('default') the one saved
 * value is used; when it can, only that route's own value is (a different headset needs its own).
 */
export function lookupCalibration(key, s) {
  return loadCalStore(s).byRoute[key] || null;
}

export function clearCalibration(key, s) {
  const st = store(s);
  const data = loadCalStore(st);
  if (key) delete data.byRoute[key];
  else data.byRoute = {};
  try {
    st?.setItem(STORE_KEY, JSON.stringify(data));
  } catch {
    /* ignore */
  }
}

export function wasOffered(s) {
  try {
    return store(s)?.getItem(OFFERED_KEY) === '1';
  } catch {
    return false;
  }
}
export function markOffered(s) {
  try {
    store(s)?.setItem(OFFERED_KEY, '1');
  } catch {
    /* ignore */
  }
}
export function isNudgeDismissed(key, s) {
  try {
    const j = JSON.parse(store(s)?.getItem(DISMISS_KEY) || '{}');
    return !!j[key];
  } catch {
    return false;
  }
}
export function dismissNudge(key, s) {
  const st = store(s);
  try {
    const j = JSON.parse(st?.getItem(DISMISS_KEY) || '{}');
    j[key] = 1;
    st?.setItem(DISMISS_KEY, JSON.stringify(j));
  } catch {
    /* ignore */
  }
}

// ---------------------------------------------------------------- v0.5.10 count-in + display

/**
 * The whole sync-check timeline (audio-clock seconds).
 *  - countIn: 4 lower count clicks, numbers 4, 3, 2, 1
 *  - measured: the SYNC_CLICKS measured clicks; measured[0] is one period after the "1"
 * @param {number} firstCountIn audio-clock time of the "4"
 */
export function syncTimeline(firstCountIn, { countIn = SYNC_COUNT_IN, measured = SYNC_CLICKS, period = SYNC_PERIOD_SEC } = {}) {
  const countInTimes = Array.from({ length: countIn }, (_, i) => firstCountIn + i * period);
  const measuredTimes = syncClickTimes(firstCountIn + countIn * period, measured, period);
  return { countInTimes, measuredTimes, period };
}

/**
 * What the sync-check screen shows at the moment the singer HEARS (audio clock minus output delay).
 *  - 'ready'   before the "4" is heard
 *  - 'countin' countNumber 4..1
 *  - 'go'      measured clicks; measuredHeard = how many have been heard (0..n), dots fill
 *  - 'done'    one period after the last measured click
 */
export function syncDisplayAt(heardSec, timeline) {
  const { countInTimes, measuredTimes, period } = timeline;
  const nCount = countInTimes.length;
  const nMeas = measuredTimes.length;
  const base = { countNumber: 0, measuredHeard: 0, measuredTotal: nMeas };
  if (!Number.isFinite(heardSec) || !nCount || heardSec < countInTimes[0]) return { phase: 'ready', ...base };
  const firstMeasured = measuredTimes[0];
  if (heardSec < firstMeasured) {
    let idx = 0;
    for (let i = 0; i < nCount; i++) if (heardSec + 1e-9 >= countInTimes[i]) idx = i;
    return { phase: 'countin', ...base, countNumber: nCount - idx };
  }
  let heard = 0;
  for (let i = 0; i < nMeas; i++) if (heardSec + 1e-9 >= measuredTimes[i]) heard = i + 1;
  const end = measuredTimes[nMeas - 1] + period;
  return { phase: heardSec >= end ? 'done' : 'go', ...base, measuredHeard: heard };
}

/**
 * Output delay used to line the sync-check visuals up with what is heard:
 * the saved Sync check's output share, else ~230 ms when the route looks like Bluetooth
 * (Brian measured 222-250 ms), else what the browser reports. Visuals only: take placement
 * still uses latencyComp() and never this estimate.
 */
export function visualDelayEstimate({ calibratedOutputMs, bluetooth, reportedOutSec } = {}) {
  if (Number.isFinite(calibratedOutputMs)) return { sec: Math.max(0, calibratedOutputMs) / 1000, source: 'calibrated' };
  if (bluetooth) return { sec: BLUETOOTH_ESTIMATE_MS / 1000, source: 'bluetooth-estimate' };
  const r = Number(reportedOutSec);
  return { sec: Number.isFinite(r) && r > 0 ? r : 0, source: 'reported' };
}

/**
 * Taps made during the count-in are not answers. Drop anything that belongs to a count-in click,
 * i.e. earlier than MATCH_EARLY_SEC before the first measured click.
 */
export function dropCountInTaps(measuredClicks, taps, early = MATCH_EARLY_SEC) {
  if (!measuredClicks.length) return taps.filter(Number.isFinite);
  const cutoff = measuredClicks[0] - early;
  return taps.filter((t) => Number.isFinite(t) && t >= cutoff);
}
