/**
 * Vocal / overdub tracks — buffers that play together on the loop frame.
 */
import { foldTake } from './takeGrid.js';
import { DEFAULT_VOCAL_VOLUME } from './mixLevels.js';

export class VocalTrack {
  /**
   * @param {string} name
   */
  constructor(name) {
    this.name = name;
    /** @type {Float32Array | null} */
    this.samples = null;
    this.sampleRate = 44100;
    /** @type {AudioBuffer | null} */
    this.buffer = null;
    this.mute = false;
    this.volume = DEFAULT_VOCAL_VOLUME;
    this.armed = false;
    this.revision = 0;
    /** Untouched take as recorded (v0.5.2 Beat Sync is non-destructive). */
    /** @type {Float32Array | null} */
    this.rawSamples = null;
    /** Last Beat Sync result info (null = raw take in use). */
    this.syncInfo = null;
    /** v0.5.5: tempo of the click/groove the take was sung against (0 = sung freely). */
    this.clickBpm = 0;
    /** v0.5.5: bars in the record frame when the click was running (0 = phrase take). */
    this.clickBars = 0;
    /** v0.5.5: samples of pre-roll kept before beat 1 in a click take's raw capture. */
    this.clickLead = 0;
    /**
     * v0.5.8 grid-locked take: loop length in samples (0 = legacy take). The raw capture is
     * [clickLead pre-roll][one loop][short tail], with sample `clickLead` on the bar-1 downbeat.
     */
    this.gridLoop = 0;
    /** v0.5.8: what Auto-align vocal did to this take (null = nothing / off). */
    this.alignInfo = null;
    /** v0.5.9 Vocal timing: lossless per-lane nudge in ms (-300..+300), reset by a new take. */
    this.timingMs = 0;
    /** The timing already baked into `samples` (so the original can always be rebuilt). */
    this.timingBakedMs = 0;
    /** `samples` before Vocal timing (a reference, not a copy; rebuilt on demand after a load). */
    this.preTiming = null;
    /** v0.5.9: round-trip latency (ms) that placed this take (so a new Sync check can re-fit it). */
    this.compMs = null;
  }

  get hasRaw() {
    return !!(this.rawSamples && this.rawSamples.length > 0);
  }

  /**
   * Store the untouched take. Playback uses `samples`, which the engine fills with either
   * this raw take or the beat-synced version.
   * @param {Float32Array} samples
   */
  setRaw(samples, click = {}) {
    this.rawSamples = samples;
    this.syncInfo = null;
    this.clickBpm = Number(click.bpm) > 0 ? Number(click.bpm) : 0;
    this.clickBars = Number(click.bars) > 0 ? Number(click.bars) : 0;
    this.clickLead = Number(click.lead) > 0 ? Math.round(Number(click.lead)) : 0;
    this.gridLoop = Number(click.loop) > 0 ? Math.round(Number(click.loop)) : 0;
    this.alignInfo = null;
    this.timingMs = 0;
    this.timingBakedMs = 0;
    this.preTiming = null;
    this.compMs = null;
  }

  /** The take as heard with Beat Sync off: beat 1 at sample 0. */
  get playRaw() {
    if (!this.rawSamples) return this.rawSamples;
    // v0.5.8: grid-locked take — pre-roll wraps to the loop end, tail onto the loop start.
    if (this.gridLoop > 0) return foldTake(this.rawSamples, this.clickLead, this.gridLoop, this.sampleRate || 44100);
    return this.clickLead ? this.rawSamples.subarray(Math.min(this.clickLead, this.rawSamples.length)) : this.rawSamples;
  }

  get hasAudio() {
    return !!(this.samples && this.samples.length > 0);
  }

  get durationSec() {
    if (!this.samples) return 0;
    return this.samples.length / this.sampleRate;
  }

  /**
   * @param {AudioContext | OfflineAudioContext} ctx
   * @param {Float32Array} samples
   * @param {number} sampleRate
   */
  setSamples(ctx, samples, sampleRate) {
    this.samples = samples;
    this.sampleRate = sampleRate;
    this.revision += 1;
    if (!samples || samples.length === 0) {
      this.buffer = null;
      return;
    }
    const buf = ctx.createBuffer(1, samples.length, sampleRate);
    buf.getChannelData(0).set(samples);
    this.buffer = buf;
  }

  clear() {
    this.samples = null;
    this.rawSamples = null;
    this.syncInfo = null;
    this.clickBpm = 0;
    this.clickBars = 0;
    this.clickLead = 0;
    this.gridLoop = 0;
    this.alignInfo = null;
    this.timingMs = 0;
    this.timingBakedMs = 0;
    this.preTiming = null;
    this.compMs = null;
    this.buffer = null;
    this.sampleRate = 44100;
    this.revision += 1;
  }

  /**
   * Snapshot for IndexedDB (no AudioBuffer).
   */
  toJSON() {
    return {
      name: this.name,
      mute: this.mute,
      volume: this.volume,
      sampleRate: this.sampleRate,
      samples: this.samples,
      rawSamples: this.rawSamples && this.rawSamples !== this.samples ? this.rawSamples : null,
      syncInfo: this.syncInfo,
      clickBpm: this.clickBpm || 0,
      clickBars: this.clickBars || 0,
      clickLead: this.clickLead || 0,
      gridLoop: this.gridLoop || 0,
      timingMs: this.timingMs || 0,
      compMs: Number.isFinite(this.compMs) ? this.compMs : null,
    };
  }
}

/**
 * Pin a looping source to the musical loop length so a 1-sample buffer mismatch
 * cannot compound across wraps. `loopEnd` is clamped to the buffer duration.
 * @param {AudioBufferSourceNode} src
 * @param {boolean} loop
 * @param {number} [loopSeconds]
 * @param {number} [bufferDuration]
 */
export function pinLoopRegion(src, loop, loopSeconds, bufferDuration) {
  if (!src) return;
  src.loop = !!loop;
  if (!loop) return;
  src.loopStart = 0;
  const dur = Number(bufferDuration);
  const want = Number(loopSeconds);
  if (Number.isFinite(want) && want > 0) {
    src.loopEnd = Number.isFinite(dur) && dur > 0 ? Math.min(want, dur) : want;
  } else if (Number.isFinite(dur) && dur > 0) {
    src.loopEnd = dur;
  }
}

/**
 * Start a buffer on the mix, optionally looping.
 * @param {AudioContext} ctx
 * @param {VocalTrack} track
 * @param {GainNode} dest
 * @param {number} when
 * @param {boolean} loop
 * @param {number} [loopSeconds] musical loop length; pins `loopEnd` when looping
 * @returns {AudioBufferSourceNode | null}
 */
export function startTrackSource(ctx, track, dest, when, loop, loopSeconds) {
  if (!track.buffer || track.mute) return null;
  dest.gain.setTargetAtTime(track.volume, ctx.currentTime, 0.01);
  const src = ctx.createBufferSource();
  src.buffer = track.buffer;
  pinLoopRegion(src, loop, loopSeconds, track.buffer.duration);
  src.connect(dest);
  src.start(when);
  return src;
}
