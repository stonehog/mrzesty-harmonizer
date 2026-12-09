/**
 * v0.5.9 Sync check runner (the Web Audio side). It plays SYNC_CLICKS clicks and collects the
 * answers: screen taps ('tap'), or the mic hearing the singer's "ta" ('sing') or the clicks
 * themselves ('listen', for speakers). The maths lives in syncCal.js.
 */
import { MicCapture, applyMicGainAndLimit } from './recorder.js';
import { triggerClick } from './kits.js';
import {
  SYNC_CLICKS,
  SYNC_PERIOD_SEC,
  syncClickTimes,
  assignToClicks,
  robustOffset,
  calibrationFromOffset,
  detectEnergyOnsets,
  estimateClockOffset,
  eventTimeToPerfSec,
} from './syncCal.js';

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
    this.running = false;
    this.cancelled = false;
    this._timer = 0;
    this._capture = null;
    this._nodes = [];
  }

  /** Which click (1-based) the singer is on right now, from what they hear. 0 before the first. */
  currentClick() {
    const e = this.engine;
    if (!this.running || !e.ctx || !this.clicks.length) return 0;
    const heard = e.ctx.currentTime - e.heardLatencySec();
    return Math.max(0, Math.min(SYNC_CLICKS, Math.floor((heard - this.clicks[0]) / SYNC_PERIOD_SEC) + 1));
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
    }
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

    const t0 = ctx.currentTime + 1.0;
    this.clicks = syncClickTimes(t0);
    const out = ctx.createGain();
    out.gain.value = 1;
    out.connect(e.masterGain || ctx.destination);
    for (const t of this.clicks) {
      const node = triggerClick(ctx, out, t, false, { gain: 0.6, duration: 0.035 });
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
      responses = this.taps.map((p) => p + off);
    } else {
      const cap = this._capture;
      const startSec = cap && cap.startFrame >= 0 ? cap.startFrame / ctx.sampleRate : captureStartCtx;
      const res = cap?.stop();
      this._capture = null;
      if (res) responses = detectEnergyOnsets(res.samples, res.sampleRate).map((t) => startSec + t);
    }
    this._cleanup();
    return computeSyncResult({ mode: this.mode, clicks: this.clicks, responses, inputGuessMs: e._reportedInputMs() });
  }
}
