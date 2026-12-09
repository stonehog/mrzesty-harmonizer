/**
 * v0.5.9/v0.5.10 Sync check runner (the Web Audio side). It plays a 4-3-2-1 count-in (lower
 * count clicks, never measured), then SYNC_CLICKS measured clicks, and collects the
 * answers: screen taps ('tap'), or the mic hearing the singer's "ta" ('sing') or the clicks
 * themselves ('listen', for speakers). The maths lives in syncCal.js.
 */
import { MicCapture, applyMicGainAndLimit } from './recorder.js';
import { triggerClick } from './kits.js';
import {
  SYNC_CLICKS,
  SYNC_PERIOD_SEC,
  assignToClicks,
  robustOffset,
  calibrationFromOffset,
  detectEnergyOnsets,
  estimateClockOffset,
  eventTimeToPerfSec,
  SYNC_COUNT_IN,
  SYNC_LEAD_SEC,
  syncTimeline,
  syncDisplayAt,
  dropCountInTaps,
} from './syncCal.js';

/** Count-in clicks are lower and longer; measured clicks are the usual bright short click. */
export const COUNT_IN_FREQ = 392;
export const MEASURED_FREQ = 880;

export const SYNC_MODES = [
  { id: 'sing', label: 'Sing “ta”', hint: 'Best. Sing “ta” on each click. This also measures your mic’s delay.' },
  { id: 'tap', label: 'Tap the screen', hint: 'Tap on each click you hear. No mic needed.' },
  { id: 'listen', label: 'Speakers: listen', hint: 'Stay quiet. The mic listens to the clicks from your speakers.' },
];

/**
 * Turn the collected answers into a result. Pure, so it is unit-tested with made-up clicks.
 * @param {{ mode: 'tap' | 'sing' | 'listen', clicks: number[], responses: number[], inputGuessMs?: number }} o
 */
export function computeSyncResult({ mode, clicks, responses, inputGuessMs = 15 }) {
  const offsets = assignToClicks(clicks, responses);
  const r = robustOffset(offsets);
  const cal = Number.isFinite(r.offsetMs) ? calibrationFromOffset(r.offsetMs, mode, inputGuessMs) : null;
  return { ...r, mode, responses: offsets.length, cal };
}

export class SyncCheckSession {
  /** @param {import('./engine.js').SketchpadEngine} engine @param {'tap'|'sing'|'listen'} mode */
  constructor(engine, mode = 'sing') {
    this.engine = engine;
    this.mode = mode;
    this.taps = [];
    this.clockSamples = [];
    this.clicks = [];
    this.timeline = null;
    this.running = false;
    this.cancelled = false;
    this._timer = 0;
    this._capture = null;
    this._nodes = [];
  }

  /**
   * What the screen should show right now, lined up with what the singer hears.
   * `displayDelaySec` (from engine.syncVisualDelaySec) shifts the visuals by the output delay.
   */
  display(displayDelaySec) {
    if (!this.running || !this.engine.ctx || !this.timeline) return null;
    const d = Number.isFinite(displayDelaySec) ? displayDelaySec : this.engine.heardLatencySec();
    return syncDisplayAt(this.engine.ctx.currentTime - d, this.timeline);
  }

  /** Which measured click (1-based) the singer is on right now, from what they hear. 0 before the first. */
  currentClick() {
    const d = this.display();
    return d && (d.phase === 'go' || d.phase === 'done') ? d.measuredHeard : 0;
  }

  /** Feed a pointer event's timeStamp (tap mode). */
  tap(eventTimeStamp) {
    if (!this.running) return;
    const origin = globalThis.performance?.timeOrigin || 0;
    const t = eventTimeToPerfSec(eventTimeStamp, origin);
    if (Number.isFinite(t)) this.taps.push(t);
  }

  cancel() {
    this.cancelled = true;
    this._cleanup();
  }

  _cleanup() {
    this.running = false;
    clearInterval(this._timer);
    try {
      this._capture?.stop();
    } catch {
      /* */
    }
    this._capture = null;
    for (const n of this._nodes) {
      try {
        n.osc.stop();
      } catch {
        /* already stopped */
      }
      try {
        // v0.5.10: also silence clicks that are scheduled but not started yet (e.g. the count-in).
        n.osc.disconnect();
        n.gain?.disconnect();
      } catch {
        /* */
      }
    }
    try {
      this._out?.disconnect();
    } catch {
      /* */
    }
    this._out = null;
    this._nodes = [];
    this.engine.releaseMicIfIdle?.();
  }

  /** @returns {Promise<ReturnType<typeof computeSyncResult> & { cancelled?: boolean }>} */
  async run() {
    const e = this.engine;
    await e.init();
    const ctx = e.ctx;
    if (this.mode !== 'tap') await e.ensureMic();
    await e.refreshRoute();
    try {
      await ctx.resume?.();
    } catch {
      /* */
    }
    this.running = true;
    const sample = () => this.clockSamples.push([ctx.currentTime, performance.now() / 1000]);
    sample();
    this._timer = setInterval(sample, 15);

    this.timeline = syncTimeline(ctx.currentTime + SYNC_LEAD_SEC, { countIn: SYNC_COUNT_IN });
    this.clicks = this.timeline.measuredTimes;
    const t0 = this.clicks[0];
    const out = ctx.createGain();
    out.gain.value = 1;
    out.connect(e.masterGain || ctx.destination);
    this._out = out;
    // Count-in: 4 lower, softer count clicks (392 Hz) so they are clearly not the measured ones.
    for (const t of this.timeline.countInTimes) {
      const node = triggerClick(ctx, out, t, false, { freq: COUNT_IN_FREQ, gain: 0.45, duration: 0.09 });
      if (node) this._nodes.push(node);
    }
    for (const t of this.clicks) {
      const node = triggerClick(ctx, out, t, false, { freq: MEASURED_FREQ, gain: 0.6, duration: 0.035 });
      if (node) this._nodes.push(node);
    }
    const spanSec = t0 - ctx.currentTime + SYNC_CLICKS * SYNC_PERIOD_SEC + 1.0;
    let captureStartCtx = ctx.currentTime;
    if (this.mode !== 'tap') {
      const cap = new MicCapture(ctx, e.micSource, { useWorklet: e._useWorklet });
      cap.process = (input) => applyMicGainAndLimit(input, e.micGainDb);
      cap.start(spanSec + 0.5);
      this._capture = cap;
      captureStartCtx = ctx.currentTime;
    }
    await new Promise((r) => setTimeout(r, Math.round(spanSec * 1000)));
    if (this.cancelled) return { cancelled: true, ok: false, reason: 'cancelled', mode: this.mode };

    let responses = [];
    if (this.mode === 'tap') {
      const off = estimateClockOffset(this.clockSamples);
      // v0.5.10: taps on the 4-3-2-1 count-in clicks are never answers.
      responses = dropCountInTaps(this.clicks, this.taps.map((p) => p + off));
    } else {
      const cap = this._capture;
      const startSec = cap && cap.startFrame >= 0 ? cap.startFrame / ctx.sampleRate : captureStartCtx;
      const res = cap?.stop();
      this._capture = null;
      if (res) responses = detectEnergyOnsets(res.samples, res.sampleRate).map((t) => startSec + t);
    }
    this._cleanup();
    // Onsets of the count-in clicks (speaker mode) or "ta"s sung on them are dropped as well.
    responses = dropCountInTaps(this.clicks, responses);
    return computeSyncResult({ mode: this.mode, clicks: this.clicks, responses, inputGuessMs: e._reportedInputMs() });
  }
}
