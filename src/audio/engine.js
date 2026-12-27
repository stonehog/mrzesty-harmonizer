/**
 * MrZesty sketchpad engine — loop frame, multi-track vocals,
 * sampled style kits (8 styles, groove swing, bass key / octave / voice, chops/keys lane),
 * post-recording formant harmonizer + vocal doubler, mixdown.
 *
 * Vocal track buffers are always dry mic captures. Harmony and doubling operate
 * strictly post-recording on the recorded vocal tracks (Vox 1–3 or All Vox).
 */

import {
  TAIL_SEC,
  splitHead,
  takeHeadSamples,
  leadMaxSamples,
  rotateLoop,
  firstStrongOnsetSec,
  autoAlignNudge,
  AUTO_ALIGN_WINDOW_SEC,
  DEFAULT_INPUT_LATENCY_SEC,
  shiftTake,
  clampTimingMs,
} from './takeGrid.js';
import {
  MAX_ROUND_TRIP_SEC,
  routeKey,
  looksBluetooth,
  latencyWarning,
  lookupCalibration,
  saveCalibration,
  clearCalibration,
  wasOffered,
  markOffered,
  isNudgeDismissed,
  dismissNudge,
  calibrationFromOffset,
  visualDelayEstimate,
} from './syncCal.js';
import { PAD_ID, PAD_SWING, normalizePad, quantizeTap } from './beatPad.js';

/** v0.5.7 click loudness levels (metro bus gain). "Normal" is louder than v0.5.6's fixed 0.55. */
export const CLICK_LEVELS = [
  { id: 'soft', label: 'Soft', gain: 0.45 },
  { id: 'normal', label: 'Normal', gain: 0.8 },
  { id: 'loud', label: 'Loud', gain: 1.3 },
];
const CLICK_LEVEL_KEY = 'mz-click-level';
export function clickLevelGain(id) {
  return (CLICK_LEVELS.find((l) => l.id === id) || CLICK_LEVELS[1]).gain;
}
/** iOS browsers (Safari, Brave, Chrome…) all run on WebKit; so does desktop Safari. */
export function isWebKitBrowser(nav) {
  const ua = String(nav?.userAgent || '');
  if (/iPhone|iPad|iPod/.test(ua)) return true;
  if (/Macintosh/.test(ua) && Number(nav?.maxTouchPoints) > 1) return true;
  return /AppleWebKit/.test(ua) && !/Chrome|Chromium|CriOS|Edg|OPR|Firefox|FxiOS/.test(ua);
}

const AUTO_ALIGN_KEY = 'mz-auto-align';
function loadAutoAlign() {
  try {
    return globalThis.localStorage?.getItem(AUTO_ALIGN_KEY) === '1';
  } catch {
    return false;
  }
}
function saveAutoAlign(on) {
  try {
    globalThis.localStorage?.setItem(AUTO_ALIGN_KEY, on ? '1' : '0');
  } catch {
    /* ignore */
  }
}
function loadClickLevel() {
  try {
    const v = globalThis.localStorage?.getItem(CLICK_LEVEL_KEY);
    if (CLICK_LEVELS.some((l) => l.id === v)) return v;
  } catch {
    /* ignore */
  }
  return 'normal';
}
import {
  MicCapture,
  encodeWav,
  DEFAULT_MIC_GAIN_DB,
  applyMicGainAndLimit,
  peakNormalize,
  peakOf,
  peakDb,
  softLimitSample,
  dbToGain,
  AUTO_LEVEL_TARGET_DBFS,
  prepareCaptureWorklet,
} from './recorder.js';
import { VocalTrack, startTrackSource, pinLoopRegion } from './tracks.js';
import {
  getDrumPattern,
  getBassPattern,
  chopPatternFor,
  playPadSound,
  setPadPattern as installPadPattern,
  getPadPattern,
  getStyleProfile,
  scheduleStepHits,
  triggerClick,
  CHOP_VOICE_IDS,
  lickVoiceInstrument,
} from './kits.js';
import {
  resolveMeter,
  applyMeter,
  countInLabel,
  quarterNotesPerBar,
  DEFAULT_TIME_SIGNATURE,
} from './meter.js';
import {
  DEFAULT_BAND_VOLUME,
  DEFAULT_VOCAL_VOLUME,
  BAND_LIMITER,
  MIX_LIMITER,
  applyLimiter,
} from './mixLevels.js';
import {
  detectVoiceKey,
  bandRootForKey,
  bandScaleForKey,
  bandTuningCents,
  formatSungKey,
  KEY_CONFIDENCE_MIN,
} from './voice-key.js';
import { STYLE_SCALES } from './groove.js';
import {
  countInPlan,
  countInNumberAt,
} from './countIn.js';
import { loadSampleBank, samplesReady, setFxReturn, setFxEnabled, setFxLaneLevel } from './sampler.js';
import { buildBackingTrack } from './backingTrack.js';
import { bounceMix } from './mixdown.js';
import { syncTake, syncReadout, NUDGE_LIMIT_MS } from './vocal-sync.js';
import {
  buildArrangement,
  buildLick,
  lickMidi,
  lickInstrument,
  grooveLabel,
  grooveIndex,
  rollGrooveSeed,
  GROOVE_COUNT,
} from './groove.js';
import { HarmonizerModule } from '../modules/harmonizer.js';
import { createTickClock, scheduleAheadFor, lateStepsToSkip, pageInBackground } from './tickClock.js';

const TRACK_COUNT = 3;
/** Scheduler tick (ms) and how far ahead each tick books hits (s). The tick only books
 * the handful of 16th-notes that fall inside the window, so it stays well under 1 ms. */
export const LOOKAHEAD_MS = 25;
export { SCHEDULE_AHEAD, SCHEDULE_AHEAD_LITE, SCHEDULE_AHEAD_HIDDEN } from './tickClock.js';
/** Wait this long after the last vox fader move before re-rendering All Vox harmony. */
const HARMONY_RERENDER_DEBOUNCE_MS = 400;
/** Never compensate more than this much output latency on a take (s). */
const MAX_LATENCY_COMP = 0.3;
/** v0.5.5: pre-roll kept before beat 1 in click takes (Beat Sync wraps it as a pickup). */
const CLICK_LEAD_SEC = 0.15;
const PHRASE_MAX_SEC = 60;

export class SketchpadEngine {
  constructor() {
    /** @type {AudioContext | null} */
    this.ctx = null;
    this.ready = false;

    this.bpm = 84;
    this.bars = 4;
    /** '4/4' | '3/4' | '6/8' | '2/4'. Locked once a take exists. */
    this.timeSignature = DEFAULT_TIME_SIGNATURE;
    this.autoLoop = true;
    this.metronome = false;
    /** Groove swing: 0.0 (straight) to 0.65 (deep shuffle). 0.50 = 2:1 triplet swing. */
    this.swing = 0.30;
    /** Serializes overlapping switchStyle() calls so rapid taps cannot mute or drop playback. */
    this._styleSwitchLock = null;
    this._pendingStyleSwitch = null;
    this._styleSwitchResume = false;
    this._styleSwitchProfile = null;

    this.playing = false;
    this.recording = false;
    this.armedIndex = 0;
    /** v0.5.7 click loudness: 'soft' | 'normal' | 'loud' (remembered in this browser). */
    this.clickLevel = loadClickLevel();
    /** 1 = one bar of clicks before a take; 0 = start right away. Default on. */
    this.countInBars = 1;
    this.countingIn = false;
    this.countInNumber = 0;
    /** Audio-clock time the take should line up with (record downbeat). */
    this._recAlignTime = 0;
    this._countInBeats = null;
    this._countInNodes = [];
    this._wasPlayingBeforeRecord = false;

    this.tracks = Array.from({ length: TRACK_COUNT }, (_, i) => new VocalTrack('Vox ' + (i + 1)));
    this.tracks[0].armed = true;

    this.drumsOn = false;
    this.bassOn = false;
    this.drumsMute = false;
    this.bassMute = false;
    this.drumVolume = DEFAULT_BAND_VOLUME;
    this.bassVolume = DEFAULT_BAND_VOLUME;
    this.chopsOn = false;
    this.chopsMute = false;
    this.chopVolume = DEFAULT_BAND_VOLUME;
    this.styleId = 'triphop';
    this.drumPatternId = 'triphop';
    this.bassPatternId = 'triphop';
    /** Groove density variation: 'sparse' | 'core' | 'busy' */
    this.variation = 'core';
    /** When true, switching styles keeps current BPM even if no vocals are recorded */
    this.lockTempo = false;
    /** Semitone offset from A for bass root key (shared with harmonizer Scale Key) */
    this.bassRootSemis = 0;
    /** Bass octave shift: -1 | 0 | +1 */
    this.bassOctave = 0;
    /** Bass voice override: 'auto' | 'upright' | 'electric' | '808' | '808slide' | 'synth' */
    this.bassVoice = 'auto';
    /** v0.5.4 Chops & Keys voice: 'auto' | 'rhodes' | 'piano' | 'guitar' | 'organ' | 'synth' | 'vibes' */
    this.chopsVoice = 'auto';
    /** v0.5.4 Voice Key Sync: band root follows the key you sang in (manual Key turns it off). */
    this.keySync = true;
    /** @type {null | { pc: number, mode: string, name: string, label: string, confidence: number, tuningCents?: number, histogram?: number[], bandPc?: number, bandName?: string, relative?: boolean }} */
    this.voiceKey = null;
    this._voiceKeyRev = null;
    /** Applied band micro-tuning in cents (0 when Voice Key Sync is off or inside the deadband). */
    this.bandTuningCents = 0;
    /** Adapted band scale while Voice Key Sync is on; null = style's native scale. */
    this.bandScaleName = null;
    /** 'ok' | 'low' | 'none' — last lead-take key detection. */
    this._keyDetectStatus = 'none';
    /** Sample bank status: 'idle' | 'loading' | 'ready' | 'fallback' */
    this.sampleStatus = 'idle';
    this.masterVolume = 0.7;
    /** Lite mode: no live reverb/delay, longer lookahead, 'playback' latency at audio start. */
    this.liteMode = false;
    /** Capture path actually used for the last take: 'worklet' | 'scriptprocessor'. */
    this.captureMode = 'none';
    this._useWorklet = false;

    /** Mic pre-amp in dB, applied before the take is written (0..+24). */
    this.micGainDb = DEFAULT_MIC_GAIN_DB;
    /** Peak-normalize each finished take to -3 dBFS before harmony / doubler. */
    this.micAutoLevel = true;
    /** Keep the mic open for the input meter after the first permission grant. */
    this.micMonitor = false;
    this._micClipUntil = 0;
    /** @type {AnalyserNode | null} */
    this.micAnalyser = null;
    /** @type {Float32Array | null} */
    this._micMeterBuf = null;
    /** @type {GainNode | null} */
    this._micSilent = null;

    /** @type {GainNode | null} */
    this.masterGain = null;
    /** @type {GainNode | null} */
    this.mixBus = null;
    /** @type {GainNode | null} */
    this.drumGain = null;
    /** @type {GainNode | null} */
    this.bassGain = null;
    /** @type {GainNode | null} */
    this.chopGain = null;
    /** @type {GainNode | null} */
    this.metroGain = null;
    /** @type {GainNode[]} */
    this.trackGains = [];

    /** @type {MediaStream | null} */
    this.stream = null;
    /** @type {MediaStreamAudioSourceNode | null} */
    this.micSource = null;
    /** @type {MicCapture | null} */
    this.capture = null;

    /** @type {HarmonizerModule | null} */
    this.harmonizer = null;

    this._timer = 0;
    this._nextNoteTime = 0;
    this._currentStep = 0;
    this._playStart = 0;
    this._recStartTime = 0;
    /** @type {AudioBufferSourceNode[]} */
    this._sources = [];
    this._phraseStopAt = 0;
    this.ideaId = null;
    this.ideaName = 'Untitled idea';

    /** @type {((info: object) => void) | null} */
    this.onPitch = null;
    /** @type {((step: number, bar: number, beat: number) => void) | null} */
    this.onBeat = null;
    /** v0.5.6 scheduler diagnostics (background-tab smoothness). */
    this.schedStats = { ticks: 0, booked: 0, lateSteps: 0, skippedSteps: 0, maxLateMs: 0, maxGapMs: 0, lastTick: 0, background: false };
    this._beatQueue = [];
    this._gate = null;
    this._clock = null;
    /** @type {((n: number) => void) | null} */
    this.onCountIn = null;
    /** @type {(() => void) | null} */
    this.onState = null;
    /** @type {((msg: string) => void) | null} */
    this.onStatus = null;

    /** v0.5.2 Beat Sync: auto-align the lead take to beat 1 and the groove tempo. */
    this.beatSync = true;
    /** 'voice' = Match Voice (groove follows singer), 'lock' = Lock to Beat (stretch singer). */
    this.syncMode = 'voice';
    /** User picked a mode explicitly. Default stays Match Voice; grid-lock still applies until then. */
    this._syncModeChosen = false;
    /** Timing nudge applied after alignment, -100..+100 ms. */
    this.syncNudgeMs = 0;
    /** Track whose take defines the groove (first take recorded into an empty idea). */
    this.syncTrackIndex = -1;

    /** v0.5.3 band feel: 'half' | 'normal' | 'double' (band only — the vocal is untouched). */
    this.bandFeel = 'normal';
    /** v0.5.3 groove variation (0..7 → Groove #1..#8); rolled fresh for every new take. */
    this.grooveSeed = 0;
    /** v0.5.3 Auto Lick: short call-and-response phrases in the vocal's quiet gaps. */
    this.autoLick = false;
    this._arrCache = null;
    this._lickCache = null;
    /** v0.5.6 Beat Pad: the pad behind drum pattern 'pad' ("My Beat"). */
    this.padPattern = getPadPattern();
    this._padRev = 0;
    /** v0.5.7: lane that received the most recent take (for "Redo last take"). */
    this._lastRecordedLane = -1;
    this._replacedLane = -1;
    /** v0.5.8 Auto-align vocal (off by default, remembered in this browser). */
    this.autoAlign = loadAutoAlign();
    this._draining = false;
    /** v0.5.9: which headphones / speakers + mic are in use (labels appear after mic permission). */
    this.route = { key: 'default', outputLabel: '', inputLabel: '', bluetooth: false };
  }

  // ---------------------------------------------------------------- Sync check (v0.5.9)

  /** Look at the output / input device labels (needs mic permission once) and remember the route. */
  async refreshRoute() {
    let outputLabel = '';
    let inputLabel = '';
    try {
      const tr = this.stream?.getAudioTracks?.()[0];
      inputLabel = tr?.label || '';
      const devs = (await globalThis.navigator?.mediaDevices?.enumerateDevices?.()) || [];
      const sink = typeof this.ctx?.sinkId === 'string' ? this.ctx.sinkId : '';
      const outs = devs.filter((d) => d.kind === 'audiooutput');
      const pick = outs.find((d) => sink && d.deviceId === sink) || outs.find((d) => d.deviceId === 'default') || outs[0];
      outputLabel = pick?.label || '';
      if (!inputLabel) {
        const ins = devs.filter((d) => d.kind === 'audioinput');
        inputLabel = (ins.find((d) => d.deviceId === 'default') || ins[0])?.label || '';
      }
    } catch {
      /* labels are best-effort */
    }
    this._setRoute(outputLabel, inputLabel);
    return this.route;
  }

  _setRoute(outputLabel, inputLabel) {
    const key = routeKey(outputLabel, inputLabel);
    const changed = key !== this.route.key;
    this.route = {
      key,
      outputLabel: outputLabel || '',
      inputLabel: inputLabel || '',
      bluetooth: looksBluetooth(outputLabel) || looksBluetooth(inputLabel),
    };
    if (changed) this._emitState();
  }

  /** The saved Sync check for the current route, or null. */
  calibration() {
    return lookupCalibration(this.route.key);
  }

  /** Save a Sync check result for this route (offsetMs measured by 'tap' | 'sing' | 'listen'). */
  setCalibration(offsetMs, mode, spreadMs) {
    const parts = calibrationFromOffset(offsetMs, mode, this._reportedInputMs());
    const label = [this.route.outputLabel, this.route.inputLabel].filter(Boolean).join(' + ');
    const saved = saveCalibration(this.route.key, { ...parts, offsetMs, mode, spreadMs, label });
    this._emitState();
    return saved;
  }

  clearCalibration() {
    clearCalibration(this.route.key);
    this._emitState();
  }

  _reportedInputMs() {
    return Math.round((this.inputLatencySec() || DEFAULT_INPUT_LATENCY_SEC) * 1000);
  }

  /**
   * Latency compensation for takes and the chaser: the saved Sync check when there is one,
   * otherwise what the browser reports (which iOS WebKit and Bluetooth often get wrong).
   * @returns {{ outSec: number, inSec: number, totalSec: number, source: 'calibrated' | 'reported', maxSec: number }}
   */
  latencyComp() {
    const cal = this.calibration();
    if (cal && Number.isFinite(cal.roundTripMs)) {
      const outSec = Math.max(0, cal.outputMs) / 1000;
      const inSec = Math.max(0, cal.inputMs) / 1000;
      return { outSec, inSec, totalSec: outSec + inSec, source: 'calibrated', maxSec: MAX_ROUND_TRIP_SEC };
    }
    const outSec = Number(this.ctx?.outputLatency) || Number(this.ctx?.baseLatency) || 0;
    const inSec = this.inputLatencySec();
    return { outSec, inSec, totalSec: outSec + inSec, source: 'reported', maxSec: MAX_LATENCY_COMP };
  }

  /** How late the singer hears what the engine schedules (for the chaser and the count-in numbers). */
  heardLatencySec() {
    const cal = this.calibration();
    if (cal && Number.isFinite(cal.outputMs)) return Math.max(0, cal.outputMs) / 1000;
    return Number(this.ctx?.outputLatency) || Number(this.ctx?.baseLatency) || 0;
  }

  /**
   * v0.5.10: output delay for the Sync check visuals (count-in numbers, progress dots). Saved
   * Sync check first, else ~230 ms on a Bluetooth-looking route, else the browser's figure.
   * Visuals only; take placement uses latencyComp().
   */
  syncVisualDelaySec() {
    const cal = this.calibration();
    return visualDelayEstimate({
      calibratedOutputMs: cal && Number.isFinite(cal.outputMs) ? cal.outputMs : NaN,
      bluetooth: !!this.route?.bluetooth,
      reportedOutSec: Number(this.ctx?.outputLatency) || Number(this.ctx?.baseLatency) || 0,
    });
  }

  /** A gentle nudge toward the Sync check, or null. */
  syncNudge() {
    if (!this.ctx) return null;
    const nav = globalThis.navigator;
    return latencyWarning({
      outputLatency: this.ctx.outputLatency,
      baseLatency: this.ctx.baseLatency,
      outputLabel: this.route.outputLabel,
      inputLabel: this.route.inputLabel,
      calibrated: !!this.calibration(),
      dismissed: isNudgeDismissed(this.route.key),
      webkit: isWebKitBrowser(nav),
    });
  }

  dismissSyncNudge() {
    dismissNudge(this.route.key);
    this._emitState();
  }

  /** Offer the Sync check the first time someone records (and never again once answered). */
  shouldOfferSyncCheck() {
    return !this.calibration() && !wasOffered();
  }

  skipSyncOffer() {
    markOffered();
  }

  /**
   * After a new Sync check, move takes recorded under the old numbers by the difference, using
   * each take's Vocal timing (so it is still lossless and can be reset).
   * @returns {number} how many takes were moved
   */
  refitTakesToCalibration() {
    const total = Math.round(this.latencyComp().totalSec * 1000);
    let n = 0;
    this.tracks.forEach((t, i) => {
      if (!t.hasAudio || !Number.isFinite(t.compMs)) return;
      const delta = total - t.compMs;
      if (Math.abs(delta) < 10) return;
      t.compMs = total;
      this.setLaneTiming(i, t.timingMs - delta, { quiet: true });
      n += 1;
    });
    if (n) this._status('Moved ' + n + (n === 1 ? ' take' : ' takes') + ' to match your Sync check');
    this._emitState();
    return n;
  }

  // ---------------------------------------------------------------- Vocal timing (v0.5.9)

  /** Apply a lane's Vocal timing to finished loop samples; remembers the untouched version. */
  _applyTiming(track, samples) {
    track.preTiming = samples;
    track.timingBakedMs = track.timingMs || 0;
    if (!samples?.length || !track.timingMs) return samples;
    const sr = track.sampleRate || (this.ctx ? this.ctx.sampleRate : 44100);
    return shiftTake(samples, Math.round((track.timingMs / 1000) * sr), !!this.autoLoop);
  }

  /**
   * Nudge one lane earlier / later (-300..+300 ms, 5 ms steps). Lossless: always rebuilt from the
   * untouched take, never from an already-shifted copy. Heard right away while looping.
   */
  setLaneTiming(index, ms, opts = {}) {
    const t = this.tracks[index];
    if (!t) return 0;
    t.timingMs = clampTimingMs(ms);
    if (!t.hasAudio) return t.timingMs;
    const sr = t.sampleRate || (this.ctx ? this.ctx.sampleRate : 44100);
    const circ = !!this.autoLoop;
    let base = t.preTiming && t.preTiming.length === t.samples.length ? t.preTiming : null;
    if (!base) base = shiftTake(t.samples, -Math.round(((t.timingBakedMs || 0) / 1000) * sr), circ);
    t.preTiming = base;
    t.timingBakedMs = t.timingMs;
    const out = t.timingMs ? shiftTake(base, Math.round((t.timingMs / 1000) * sr), circ) : base;
    if (this.ctx) t.setSamples(this.ctx, out, sr);
    else t.setSamples({ createBuffer: (c, l, r) => ({ length: l, getChannelData: () => new Float32Array(l) }) }, out, sr);
    t.preTiming = base;
    if (this.playing && this.ctx) {
      this._stopTrackPlayback();
      this._startTrackPlayback(this._playStart);
    }
    if (!opts.quiet) {
      this._status(t.timingMs ? 'Vocal timing ' + (t.timingMs > 0 ? '+' : '') + t.timingMs + ' ms · ' + t.name : 'Vocal timing reset · ' + t.name);
      this._emitState();
    }
    return t.timingMs;
  }

  resetLaneTiming(index) {
    return this.setLaneTiming(index, 0);
  }

  /** Lane the Vocal timing slider controls: the last recorded take, else the first with audio. */
  timingLane() {
    const last = this.tracks[this._lastRecordedLane];
    if (last?.hasAudio) return this._lastRecordedLane;
    return this.tracks.findIndex((t) => t.hasAudio);
  }

  // ---------------------------------------------------------------- Auto-align vocal (v0.5.8)

  /** Turn Auto-align vocal on/off. Takes stay grid-locked either way; this only nudges them. */
  setAutoAlign(on) {
    this.autoAlign = !!on;
    saveAutoAlign(this.autoAlign);
    this._refreshAlign();
    this._status(
      this.autoAlign
        ? 'Auto-align vocal on — ' + this.alignReadout()
        : 'Auto-align vocal off — takes sit exactly on the grid',
    );
    this._emitState();
  }

  /** Undo the nudge (turns Auto-align off and puts every take back on the raw grid). */
  undoAutoAlign() {
    if (!this.autoAlign) return;
    this.setAutoAlign(false);
  }

  /** The take that the Auto-align readout talks about. */
  _alignTarget() {
    const last = this.tracks[this._lastRecordedLane];
    if (last && last.hasRaw && last.gridLoop > 0) return last;
    return this.tracks.find((t) => t.hasRaw && t.gridLoop > 0) || null;
  }

  /** @returns {{ on: boolean, hasTake: boolean, applied: boolean, nudgeMs: number, onsetMs: number|null }} */
  alignState() {
    const t = this._alignTarget();
    const a = t?.alignInfo || null;
    return {
      on: !!this.autoAlign,
      hasTake: !!t,
      applied: !!a?.applied,
      nudgeMs: a?.nudgeMs || 0,
      onsetMs: a && Number.isFinite(a.onsetMs) ? a.onsetMs : null,
      silent: !!a?.silent,
      windowMs: Math.round(AUTO_ALIGN_WINDOW_SEC * 1000),
    };
  }

  alignReadout() {
    const a = this.alignState();
    const w = a.windowMs;
    if (!a.on) return 'Off — your take stays exactly where you sang it against the beat';
    if (!a.hasTake) return 'On — will nudge your next take (up to ±' + w + ' ms) to the nearest step';
    if (a.silent) return 'On — no clear vocal found, nothing moved';
    if (a.applied) return 'Moved ' + (a.nudgeMs > 0 ? '+' : '') + a.nudgeMs + ' ms to the nearest step';
    if (a.onsetMs != null && Math.abs(a.onsetMs) < 8000) return 'On — already on a step, nothing moved';
    return 'On — nothing moved';
  }

  /** First strong onset of a grid take (seconds from its downbeat), cached per capture. */
  _takeOnsetSec(track) {
    if (track._onsetRaw === track.rawSamples) return track._onsetVal;
    const sr = track.sampleRate || (this.ctx ? this.ctx.sampleRate : 44100);
    let v = null;
    try {
      v = firstStrongOnsetSec(track.rawSamples, sr, track.clickLead || 0);
    } catch {
      v = null;
    }
    track._onsetRaw = track.rawSamples;
    track._onsetVal = v;
    return v;
  }

  /**
   * Auto-align: rotate a finished grid take so its first strong onset lands on the nearest 16th
   * step, but only inside a small window. A lossless circular shift — nothing is trimmed.
   */
  _alignSamples(track, samples, ratio = 1, bpm = this.bpm) {
    track.alignInfo = null;
    if (!this.autoAlign || !(track.gridLoop > 0) || !samples?.length) return samples;
    const sr = track.sampleRate || (this.ctx ? this.ctx.sampleRate : 44100);
    const onset = this._takeOnsetSec(track);
    if (onset == null) {
      track.alignInfo = { applied: false, silent: true, nudgeMs: 0, onsetMs: null };
      return samples;
    }
    const o = onset * ratio;
    const n = autoAlignNudge(o, 60 / bpm / 4);
    if (!n) {
      track.alignInfo = { applied: false, nudgeMs: 0, onsetMs: Math.round(o * 1000) };
      return samples;
    }
    track.alignInfo = {
      applied: true,
      nudgeMs: Math.round(n.nudgeSec * 1000),
      onsetMs: Math.round(o * 1000),
      step: n.step,
    };
    return rotateLoop(samples, Math.round(n.nudgeSec * sr));
  }

  /** The samples a grid-locked lane plays: the folded take, optionally nudged. */
  _gridLaneSamples(track) {
    return this._applyTiming(track, this._alignSamples(track, track.playRaw, 1, this.bpm));
  }

  /** Re-render every grid take after the toggle changed. */
  _refreshAlign() {
    let syncDone = false;
    const sidx = this.syncTrackIndex;
    this.tracks.forEach((t, i) => {
      if (!t.hasRaw || !(t.gridLoop > 0)) return;
      if (i === sidx && this.beatSync) return; // re-rendered by _resync below
      if (this.ctx) {
        t.setSamples(this.ctx, this._gridLaneSamples(t), t.sampleRate);
        this._fitTrackToLoop(t);
      }
    });
    const lead = this.tracks[sidx];
    if (lead && lead.hasRaw && lead.gridLoop > 0 && this.beatSync) {
      this._resync({ keepTempo: true, keepBars: true });
      syncDone = true;
    }
    if (!syncDone && this.playing && this.ctx) {
      this._stopTrackPlayback();
      this._startTrackPlayback(this._playStart);
    }
  }

  /** Whether new takes are grid-locked: on whenever the loop frame is on, unless Match Voice was chosen. */
  _gridLockedNow() {
    return !!this.autoLoop && !(this._syncModeChosen && this.syncMode === 'voice');
  }

  /** Input device delay (s): the browser's figure when it gives one, else a typical estimate. */
  inputLatencySec() {
    try {
      const tr = this.stream?.getAudioTracks?.()[0];
      const l = Number(tr?.getSettings?.().latency);
      if (Number.isFinite(l) && l > 0 && l < 0.5) return l;
    } catch {
      /* */
    }
    return this.stream ? DEFAULT_INPUT_LATENCY_SEC : 0;
  }

  // ---------------------------------------------------------------- Beat Pad (v0.5.6)

  /** Update the Beat Pad pattern (live: the next step that plays uses it). */
  setPadPattern(pad) {
    this.padPattern = normalizePad(pad);
    installPadPattern(this.padPattern);
    this._padRev += 1;
    this._arrCache = null;
    if (this.drumPatternId === PAD_ID) this.swing = this.padPattern.swing ? PAD_SWING.on : PAD_SWING.off;
    this._emitState();
    return this.padPattern;
  }

  /**
   * Use the Beat Pad as the beat under your bars. Bass & keys stay with the current style.
   * Tempo follows the pad unless your recorded take holds it (same rules as picking a style).
   */
  useBeatPad(pad, opts = {}) {
    if (pad) this.setPadPattern(pad);
    this.drumPatternId = PAD_ID;
    this.styleId = PAD_ID;
    this.swing = this.padPattern.swing ? PAD_SWING.on : PAD_SWING.off;
    this._arrCache = null;
    const lockSync = this._syncActive() && this.syncMode === 'lock' && this._onlySyncTrackHasAudio();
    const canChangeTempo = opts.forceBpm || (!this.lockTempo && (!this.hasRecordedVocals() || lockSync));
    if (canChangeTempo && opts.keepTempo !== true) {
      const before = this.bpm;
      this.bpm = Math.max(40, Math.min(200, this.padPattern.bpm));
      if (this._syncActive() && this.bpm !== before) {
        if (this.syncMode === 'voice') this.syncMode = 'lock';
        this._resync({ keepTempo: true });
      }
    }
    if (opts.enableKits !== false) this.drumsOn = true;
    if (typeof opts.withBand === 'boolean') {
      this.bassOn = opts.withBand;
      this.chopsOn = opts.withBand;
    }
    this._status('Beat: My Beat (' + this.bpm + ' BPM' + (canChangeTempo ? '' : ', locked to vocal take') + ')');
    this._emitState();
    return canChangeTempo;
  }

  usingBeatPad() {
    return this.drumPatternId === PAD_ID;
  }

  // ---------------------------------------------------------------- v0.5.7 takes: layering, redo, start fresh

  /** Lanes that hold a recording, in lane order. */
  recordedLanes() {
    return this.tracks.map((t, i) => (t.hasAudio ? i : -1)).filter((i) => i >= 0);
  }

  /** Index of the lane a new recording would go into right now (= the armed lane). */
  nextRecordLane() {
    return this.armedIndex;
  }

  /**
   * After a take lands, arm the next empty lane (if any) so the next recording is a new layer
   * instead of overwriting the take you just made. Three lanes exist (Vox 1–3).
   */
  _armNextEmptyLane() {
    const n = this.tracks.length;
    for (let k = 1; k <= n; k++) {
      const i = (this.armedIndex + k) % n;
      if (!this.tracks[i].hasAudio) {
        this.armTrack(i);
        return i;
      }
    }
    return this.armedIndex; // all lanes full: the next take replaces the one in the armed lane
  }

  /** True when every vocal lane holds a recording. */
  allLanesFull() {
    return this.tracks.every((t) => t.hasAudio);
  }

  /**
   * Redo the last take: throw away the recording in the most recently recorded lane and arm
   * that lane so the next Record redoes just that one. Other lanes and the band stay.
   */
  redoLastTake() {
    let idx = this._lastRecordedLane;
    if (!(idx >= 0) || !this.tracks[idx]?.hasAudio) {
      const lanes = this.recordedLanes();
      idx = lanes.length ? lanes[lanes.length - 1] : -1;
    }
    if (idx < 0) return -1;
    if (this.recording || this.countingIn) this._abortRecord();
    this.stop();
    this.clearTrack(idx);
    this.armTrack(idx);
    this._lastRecordedLane = -1;
    if (!this.hasRecordedVocals()) {
      this.syncTrackIndex = -1;
      this.armTrack(0);
      idx = 0;
    }
    this._status('Removed ' + this.tracks[idx].name + ' · tap Record to redo it');
    this._emitState();
    return idx;
  }

  /**
   * Start from Scratch: stop everything, throw away all takes and put every setting back to
   * how the app opens. Saved Beat Pad beats (localStorage) are untouched.
   */
  startFresh() {
    if (this.recording || this.countingIn) this._abortRecord();
    this.stop();
    this.tracks.forEach((t, i) => {
      t.clear();
      t.mute = false;
      t.volume = DEFAULT_VOCAL_VOLUME;
      const g = this.trackGains[i];
      if (g && this.ctx) g.gain.setTargetAtTime(t.volume, this.ctx.currentTime, 0.02);
    });
    this.armTrack(0);
    this._lastRecordedLane = -1;
    this.syncTrackIndex = -1;
    this.syncNudgeMs = 0;
    this.syncMode = 'voice';
    this._syncModeChosen = false;
    this.beatSync = true;
    this.bpm = 84;
    this.bars = 4;
    this.timeSignature = DEFAULT_TIME_SIGNATURE;
    this.autoLoop = true;
    this.metronome = false;
    this.swing = 0.3;
    this.lockTempo = false;
    this.drumsOn = false;
    this.bassOn = false;
    this.chopsOn = false;
    this.drumsMute = false;
    this.bassMute = false;
    this.chopsMute = false;
    this.drumVolume = DEFAULT_BAND_VOLUME;
    this.bassVolume = DEFAULT_BAND_VOLUME;
    this.chopVolume = DEFAULT_BAND_VOLUME;
    this.styleId = 'triphop';
    this.drumPatternId = 'triphop';
    this.bassPatternId = 'triphop';
    this.variation = 'core';
    this.bandFeel = 'normal';
    this.grooveSeed = 0;
    this.autoLick = false;
    this.bassRootSemis = 0;
    this.bassOctave = 0;
    this.bassVoice = 'auto';
    this.chopsVoice = 'auto';
    this.keySync = true;
    this.voiceKey = null;
    this._voiceKeyRev = null;
    this.bandTuningCents = 0;
    this.bandScaleName = null;
    this._keyDetectStatus = 'none';
    this.setMasterVolume(0.7);
    this.ideaId = null;
    this.ideaName = 'Untitled idea';
    this._arrCache = null;
    this._lickCache = null;
    if (this.harmonizer) {
      this.harmonizer.setEnabled(false);
      this.harmonizer.stopPlayback?.();
    }
    this._routeHarmonyInput();
    this._status('Fresh start · tap Record to sing');
    this._emitState();
  }

  /** Live pad: play one drum sound now through the drum lane. */
  playPadHit(row, kitId = this.padPattern.kit) {
    if (!this.ctx || !this.drumGain) return false;
    return playPadSound(this.ctx, this.drumGain, kitId, row, this.ctx.currentTime, 1);
  }

  /** Which pad column (0–15) is sounding right now, for recording live taps; −1 when stopped. */
  padStepNow() {
    if (!this.playing || !this.ctx) return -1;
    const stepSec = this.stepSeconds();
    const heard = this.ctx.currentTime - (this.ctx.outputLatency || this.ctx.baseLatency || 0);
    return quantizeTap(heard, this._nextNoteTime - this._currentStep * stepSec, stepSec);
  }

  // ---------------------------------------------------------------- Groove (v0.5.3)

  /** Current band arrangement (memoized; rebuilt when style / feel / density / groove change). */
  arrangement() {
    const padRev = this.drumPatternId === PAD_ID ? this._padRev : -1;
    const scaleName = this.keySync ? this.bandScaleName : null;
    const key = [this.drumPatternId, this.bassPatternId, this.variation, this.bandFeel, grooveIndex(this.grooveSeed), Math.min(4, this.bars), padRev, this.timeSignature, scaleName || ''].join('|');
    if (!this._arrCache || this._arrCache.key !== key) {
      const built = buildArrangement({
        drumPatternId: this.drumPatternId,
        bassPatternId: this.bassPatternId,
        variation: this.variation,
        bandFeel: this.bandFeel,
        grooveSeed: this.grooveSeed,
        bars: this.bars,
        padPattern: this.padPattern,
        scaleName: scaleName || undefined,
      });
      this._arrCache = applyMeter(built, this.timeSignature);
      this._arrCache.key = key;
    }
    return this._arrCache;
  }

  _lickTrack() {
    const i = this.syncTrackIndex >= 0 ? this.syncTrackIndex : 0;
    return this.tracks[i];
  }

  /**
   * Auto Lick plan: array indexed by loop step → hits for that step (null when Auto Lick is off).
   * Rebuilt when the vocal, groove, key, feel, tempo or loop length change.
   */
  lickPlan() {
    if (!this.autoLick) return null;
    const t = this._lickTrack();
    const style = this.bassPatternId;
    const scaleName = this.keySync ? this.bandScaleName : null;
    const key = [t?.revision ?? -1, grooveIndex(this.grooveSeed), this.bandFeel, this.bpm, this.bars, style, this.bassRootSemis, this.chopsVoice, this.timeSignature, scaleName || ''].join('|');
    if (this._lickCache && this._lickCache.key === key) return this._lickCache.plan;
    const events = buildLick({
      vocal: t?.hasAudio ? t.samples : null,
      sampleRate: t?.sampleRate || 44100,
      bpm: this.bpm,
      bars: this.bars,
      style,
      grooveSeed: this.grooveSeed,
      bandFeel: this.bandFeel,
      stepsPerBar: this.stepsPerBar(),
      scaleName: scaleName || undefined,
    });
    const stepSec = this.stepSeconds();
    const loopSteps = this.bars * this.stepsPerBar();
    const plan = Array.from({ length: loopSteps }, () => null);
    const instrument = lickVoiceInstrument(lickInstrument(getBassPattern(style).style || style), this.chopsVoice);
    for (const e of events) {
      if (e.step < 0 || e.step >= loopSteps) continue;
      (plan[e.step] ||= []).push({
        midi: lickMidi(e.semi, this.bassRootSemis),
        durSec: e.durSteps * stepSec,
        vel: e.vel,
        instrument,
        fallback: !!e.fallback,
      });
    }
    this._lickCache = { key, plan, events };
    return plan;
  }

  lickEvents() {
    this.lickPlan();
    return this.autoLick && this._lickCache ? this._lickCache.events : [];
  }

  /** @param {'half'|'normal'|'double'} feel */
  setBandFeel(feel) {
    if (!['half', 'normal', 'double'].includes(feel)) return;
    this.bandFeel = feel;
    this._status('Band feel: ' + (feel === 'half' ? 'Half-time' : feel === 'double' ? 'Double-time' : 'Normal') + ' · your vocal stays as sung');
    this._emitState();
  }

  /** Next groove variation (Groove #1..#8, wraps). */
  newGroove() {
    this.grooveSeed = (grooveIndex(this.grooveSeed) + 1) % GROOVE_COUNT;
    this._status(grooveLabel(this.grooveSeed) + ' · new bassline & chops');
    this._emitState();
    return this.grooveSeed;
  }

  grooveLabel() {
    return grooveLabel(this.grooveSeed);
  }

  setAutoLick(on) {
    this.autoLick = !!on;
    this._lickCache = null;
    if (this.autoLick) {
      const ev = this.lickEvents();
      const answers = ev.filter((e) => !e.fallback).length;
      this._status(
        answers
          ? 'Auto Lick: ' + answers + ' notes answering your vocal in its gaps'
          : 'Auto Lick: no clear gaps yet · soft turnaround lick on the last beat',
      );
    } else this._status('Auto Lick off');
    this._emitState();
  }

  meterSpec() {
    return resolveMeter(this.timeSignature);
  }

  stepsPerBar() {
    return this.meterSpec().stepsPerBar;
  }

  /** Loop / frame length in seconds: bars × the meter's quarter-note length × (60 / BPM). */
  loopSeconds() {
    return (60 / this.bpm) * quarterNotesPerBar(this.timeSignature) * this.bars;
  }

  /** One 16th note. BPM is the quarter note in every meter. */
  stepSeconds() {
    return 60 / this.bpm / 4;
  }

  /**
   * Pick a time signature. Refused once a take exists (the recorded loop would
   * no longer match the bar) and while a take is counting in or recording.
   * @returns {'ok'|'same'|'locked'|'busy'}
   */
  setTimeSignature(id) {
    const next = resolveMeter(id).id;
    if (next === this.timeSignature) return 'same';
    if (this.recording || this.countingIn) return 'busy';
    if (this.hasRecordedVocals()) return 'locked';
    this.timeSignature = next;
    this._lickCache = null;
    const m = this.meterSpec();
    this._status(m.label + ' · count-in ' + countInLabel(m.id) + ' · ' + m.blurb);
    this._emitState();
    return 'ok';
  }

  get isRecording() {
    return this.recording;
  }

  _emitState() {
    this.onState?.();
  }

  _status(msg) {
    this.onStatus?.(msg);
  }

  async init() {
    if (this.ready && this.ctx) {
      if (this.ctx.state === 'suspended') await this.ctx.resume();
      return;
    }

    const AC = window.AudioContext || window.webkitAudioContext;
    // 'interactive' (small buffers) by default; Lite asks for 'playback' (bigger, steadier
    // buffers). Takes are latency-compensated either way, so vocal sync is unaffected.
    try {
      this.ctx = new AC({ latencyHint: this.liteMode ? 'playback' : 'interactive' });
    } catch {
      this.ctx = new AC();
    }
    this.latencyHint = this.liteMode ? 'playback' : 'interactive';
    // iOS / iPadOS Safari 16.4+: play Web Audio even with the silent switch on.
    setAudioSession('playback');
    unlockAudio(this.ctx); // must run synchronously inside the first tap on iOS
    if (this.ctx.state === 'suspended') await this.ctx.resume();

    this.masterGain = this.ctx.createGain();
    this.masterGain.gain.value = this.masterVolume;
    this.masterGain.connect(this.ctx.destination);

    this.mixBus = this.ctx.createGain();
    // Safety limiter on the sum only. The band has its own compressor so a kick
    // does not duck the vocal.
    this.busLimiter = createBusLimiter(this.ctx);
    this.mixBus.connect(this.busLimiter);
    this.busLimiter.connect(this.masterGain);

    this.vocalBus = this.ctx.createGain();
    this.vocalBus.gain.value = 1;
    this.vocalBus.connect(this.mixBus);

    this.bandBus = this.ctx.createGain();
    this.bandBus.gain.value = 1;
    this.bandLimiter = createBandLimiter(this.ctx);
    this.bandBus.connect(this.bandLimiter);
    this.bandLimiter.connect(this.mixBus);
    // Reverb + delay return into the band, so the room is limited with the band.
    setFxReturn(this.ctx, this.bandBus);
    setFxEnabled(this.ctx, !this.liteMode);

    this.drumGain = this.ctx.createGain();
    this.drumGain.gain.value = this.drumsMute ? 0 : this.drumVolume;
    this.drumGain.connect(this.bandBus);

    this.bassGain = this.ctx.createGain();
    this.bassGain.gain.value = this.bassMute ? 0 : this.bassVolume;
    this.bassGain.connect(this.bandBus);

    this.chopGain = this.ctx.createGain();
    this.chopGain.gain.value = this.chopsMute ? 0 : this.chopVolume;
    this.chopGain.connect(this.bandBus);

    this.metroGain = this.ctx.createGain();
    this.metroGain.gain.value = clickLevelGain(this.clickLevel);
    this.metroGain.connect(this.masterGain);

    this.trackGains = this.tracks.map((t) => {
      const g = this.ctx.createGain();
      g.gain.value = t.volume;
      g.connect(this.vocalBus);
      return g;
    });

    this.harmonizer = new HarmonizerModule(this.ctx, this.vocalBus);
    this.harmonizer.onPitch = (info) => this.onPitch?.(info);
    await this.harmonizer.init();

    this._applyKitGains();
    // Recording runs on the audio thread (AudioWorklet) when the browser supports it.
    this._useWorklet = await prepareCaptureWorklet(this.ctx);

    this.ready = true;
    this._watchPageState();
    this._emitState();
    await this.loadSamples();
  }

  /** Fetch + decode the bundled CC0 one-shots (drums, basses, keys). */
  async loadSamples() {
    if (!this.ctx || samplesReady()) {
      this.sampleStatus = samplesReady() ? 'ready' : this.sampleStatus;
      this._status('Audio ready · sampled kits loaded');
      return;
    }
    this.sampleStatus = 'loading';
    this._status('Loading studio samples…');
    try {
      const res = await loadSampleBank(this.ctx, (done, total) => {
        if (done % 10 === 0 || done === total) this._status(`Loading studio samples… ${done}/${total}`);
      });
      if (res.loaded > 0) {
        this.sampleStatus = 'ready';
        this._status(
          'Audio ready · ' + res.loaded + ' sampled sounds loaded' +
            (res.failed.length ? ' (' + res.failed.length + ' missing, synth fallback)' : '')
        );
      } else {
        this.sampleStatus = 'fallback';
        this._status('Audio ready · samples unavailable, using synth fallback');
      }
    } catch {
      this.sampleStatus = 'fallback';
      this._status('Audio ready · samples unavailable, using synth fallback');
    }
    this._emitState();
  }

  async ensureMic() {
    await this.init();
    if (this.stream && this.micSource) return;
    setAudioSession('play-and-record');
    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false,
        // Prefer a single channel so the capture tap is not remixed mid-take (iOS WebKit).
        channelCount: { ideal: 1 },
      },
      video: false,
    });
    this.micSource = this.ctx.createMediaStreamSource(this.stream);
    this._connectMicMeter();
    // v0.5.9: now that the browser shows device names, remember which headphones these are.
    this.refreshRoute().catch(() => {});
    if (!this._deviceListener && globalThis.navigator?.mediaDevices?.addEventListener) {
      this._deviceListener = () => this.refreshRoute().catch(() => {});
      globalThis.navigator.mediaDevices.addEventListener('devicechange', this._deviceListener);
    }
  }

  /**
   * Open the mic for the input meter without starting a take.
   * Safe to call from Enable Audio; failures are non-fatal for playback.
   */
  async startMicMonitor() {
    await this.ensureMic();
    this.micMonitor = true;
    this._emitState();
  }

  /**
   * Close the mic meter (and the mic itself unless a take is recording). Closing the mic
   * matters on Bluetooth headsets: while their mic is open, macOS holds them in low-quality
   * "call" mode, which makes playback sound thin and choppy.
   */
  stopMicMonitor() {
    this.micMonitor = false;
    this.releaseMicIfIdle();
    this._emitState();
  }

  /** True while the input meter has something to show. */
  get micMeterActive() {
    return !!(this.micAnalyser && (this.micMonitor || this.recording || this.countingIn));
  }

  /**
   * Lite mode: no live reverb / delay sends and a longer scheduler lookahead. The
   * 'playback' latency hint applies the next time audio starts (page reload).
   * @param {boolean} on
   */
  setLiteMode(on) {
    this.liteMode = !!on;
    if (this.ctx) setFxEnabled(this.ctx, !this.liteMode);
    this._emitState();
  }

  _connectMicMeter() {
    if (!this.ctx || !this.micSource) return;
    this._disconnectMicMeter();
    this.micAnalyser = this.ctx.createAnalyser();
    this.micAnalyser.fftSize = 2048;
    this.micAnalyser.smoothingTimeConstant = 0.25;
    this._micMeterBuf = new Float32Array(this.micAnalyser.fftSize);
    this._micSilent = this.ctx.createGain();
    this._micSilent.gain.value = 0;
    this.micSource.connect(this.micAnalyser);
    this.micAnalyser.connect(this._micSilent);
    this._micSilent.connect(this.ctx.destination);
  }

  _disconnectMicMeter() {
    try {
      this.micAnalyser?.disconnect();
    } catch {
      /* */
    }
    try {
      this._micSilent?.disconnect();
    } catch {
      /* */
    }
    this.micAnalyser = null;
    this._micSilent = null;
    this._micMeterBuf = null;
  }

  /**
   * Live post-gain meter for the MIC GAIN strip.
   * @returns {{ peak: number, peakDb: number, rawPeak: number, clipping: boolean, clipHold: boolean }}
   */
  getMicMeter() {
    const now = this.ctx ? this.ctx.currentTime : 0;
    let rawPeak = 0;
    if (this.micAnalyser && this._micMeterBuf) {
      this.micAnalyser.getFloatTimeDomainData(this._micMeterBuf);
      rawPeak = peakOf(this._micMeterBuf);
    }
    const postGain = rawPeak * dbToGain(this.micGainDb);
    const peak = Math.abs(softLimitSample(postGain));
    const clipping = postGain >= 0.99;
    if (clipping) this._micClipUntil = now + 0.8;
    return {
      rawPeak,
      peak,
      peakDb: peakDb(peak),
      clipping,
      clipHold: now < (this._micClipUntil || 0) || clipping,
    };
  }

  setMicGainDb(db) {
    const n = Number(db);
    this.micGainDb = Math.max(0, Math.min(24, Number.isFinite(n) ? n : DEFAULT_MIC_GAIN_DB));
  }

  setMicAutoLevel(on) {
    this.micAutoLevel = !!on;
  }

  releaseMicIfIdle() {
    if (this.recording || this.micMonitor || this.countingIn) return;
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    this._disconnectMicMeter();
    try {
      this.micSource?.disconnect();
    } catch {
      /* */
    }
    this.micSource = null;
    setAudioSession('playback');
  }

  setMasterVolume(v) {
    this.masterVolume = Math.max(0, Math.min(1, v));
    if (this.masterGain) {
      this.masterGain.gain.setTargetAtTime(this.masterVolume, this.ctx.currentTime, 0.03);
    }
  }

  setBpm(bpm) {
    const next = Math.max(40, Math.min(200, Number(bpm) || 90));
    const changed = next !== this.bpm;
    this.bpm = next;
    if (changed && this._syncActive()) {
      // You picked a tempo: keep it and stretch the take onto it.
      if (this.syncMode === 'voice') this.syncMode = 'lock';
      this._resync({ keepTempo: true });
    }
    this._emitState();
  }

  setBars(bars) {
    const next = [1, 2, 4, 8].includes(Number(bars)) ? Number(bars) : 4;
    const changed = next !== this.bars;
    this.bars = next;
    if (changed && this._syncActive()) this._resync({ fixedBars: next, keepTempo: true });
    this._emitState();
  }

  // ---------------------------------------------------------------- Beat Sync (v0.5.2)

  _syncActive() {
    const t = this.tracks[this.syncTrackIndex];
    return !!(this.beatSync && t && t.hasRaw);
  }

  /** Readout for the UI, e.g. "Synced · 96 BPM". */
  syncSummary() {
    const t = this.tracks[this.syncTrackIndex];
    if (!t || !t.hasRaw) return { active: false, label: 'Beat Sync', detail: 'Record a take to sync it' };
    if (!this.beatSync || !t.syncInfo || t.syncInfo.mode === 'off') {
      return { active: false, label: 'Off · raw take', detail: syncReadout(null) };
    }
    if (t.syncInfo.silent) return { active: false, label: 'No clear vocal · raw take', detail: syncReadout(t.syncInfo) };
    return { active: true, label: 'Synced · ' + Math.round(this.bpm) + ' BPM', detail: syncReadout(t.syncInfo) };
  }

  setBeatSync(on) {
    this.beatSync = !!on;
    this._resync({ keepTempo: !on || this.syncMode === 'lock' });
    this._status(on ? 'Beat Sync on · ' + this.syncSummary().detail : 'Beat Sync off · raw take restored');
    this._emitState();
  }

  /** @param {'off'|'voice'|'lock'} mode */
  setSyncMode(mode) {
    if (mode === 'off') return this.setBeatSync(false);
    if (mode !== 'voice' && mode !== 'lock') return;
    this.syncMode = mode;
    this._syncModeChosen = true;
    this.beatSync = true;
    this._resync({ keepTempo: mode === 'lock' });
    this._status(
      (mode === 'voice' ? 'Match Voice: groove follows you' : 'Lock to Beat: you follow the groove') +
        ' · ' +
        this.syncSummary().detail,
    );
    this._emitState();
  }

  setSyncNudge(ms) {
    this.syncNudgeMs = Math.max(-NUDGE_LIMIT_MS, Math.min(NUDGE_LIMIT_MS, Math.round(Number(ms) || 0)));
    this._resync({ keepTempo: true, keepBars: true });
    this._emitState();
  }

  /** Re-detect onset + tempo from the raw take (resets the nudge). */
  realignSync() {
    this.syncNudgeMs = 0;
    this.beatSync = true;
    this._resync({ keepTempo: this.syncMode === 'lock' });
    this._status('Re-aligned · ' + this.syncSummary().detail);
    this._emitState();
  }

  /**
   * Rebuild the lead track's playback buffer from its raw take. Everything downstream
   * (live loop, harmonizer, doubler, WAV + TikTok export, saved ideas) reads track.samples.
   * @param {{ keepTempo?: boolean, keepBars?: boolean, fixedBars?: number }} opts
   */
  _resync(opts = {}) {
    const idx = this.syncTrackIndex;
    const t = this.tracks[idx];
    if (!t || !t.hasRaw) return null;
    const sr = t.sampleRate;
    const prevBpm = this.bpm;
    const prevBars = this.bars;
    let samples = t.playRaw;
    let info = { mode: 'off' };
    if (this.beatSync) {
      // Match Voice detects the tempo; once matched (nudge, bars, re-entry) we only fine-fit.
      const mode = this.syncMode === 'voice' && !opts.keepTempo ? 'voice' : 'lock';
      const res = syncTake(t.rawSamples, sr, {
        mode,
        bpm: this.bpm,
        bars: this.bars,
        nudgeMs: this.syncNudgeMs,
        fixedBars: opts.fixedBars || (opts.keepBars ? this.bars : undefined),
        clickBpm: t.clickBpm || undefined,
        clickBars: t.clickBars || undefined,
        clickLeadSec: t.clickLead ? t.clickLead / sr : undefined,
        gridLocked: t.gridLoop > 0 && !(this._syncModeChosen && this.syncMode === 'voice'),
        quarterBeats: quarterNotesPerBar(this.timeSignature),
      });
      if (!res.info.silent || res.info.gridLocked) res.info = { ...res.info, mode: this.syncMode };
      samples = res.samples;
      info = res.info;
      if (!info.silent || info.gridLocked) {
        this.bpm = res.bpm;
        this.bars = res.bars;
      }
    }
    t.alignInfo = null;
    if (info.gridLocked || (!this.beatSync && t.gridLoop > 0)) {
      samples = this._alignSamples(t, samples, info.ratio || 1, this.bpm);
    }
    samples = this._applyTiming(t, samples);
    if (this.ctx) t.setSamples(this.ctx, samples, sr);
    else t.setSamples({ createBuffer: fakeBuffer }, samples, sr);
    t.syncInfo = info;
    this._fitTrackToLoop(t);
    this._resyncOtherLanes();
    this._routeHarmonyInput();
    if (this.playing && this.ctx) {
      if (prevBpm !== this.bpm || prevBars !== this.bars) {
        this._haltTransport();
        this.play();
      } else {
        this._stopTrackPlayback();
        this._startTrackPlayback(this._playStart);
      }
    }
    return info;
  }

  /** Exact loop length in samples at `sr` (same rounding as grid-locked takes). */
  loopSampleCount(sr = this.ctx?.sampleRate || 44100) {
    return Math.max(1, Math.round(this.loopSeconds() * sr));
  }

  /**
   * Correct a 1–2 sample rounding mismatch so loop wraps stay locked to `loopSeconds()`.
   * Larger length differences are left alone (raw / Beat Sync off takes keep their identity).
   */
  _fitTrackToLoop(track) {
    if (!this.autoLoop || !track?.samples) return;
    const want = this.loopSampleCount(track.sampleRate);
    const diff = Math.abs(track.samples.length - want);
    if (diff === 0 || diff > 2) return;
    const fitted = new Float32Array(want);
    fitted.set(track.samples.subarray(0, Math.min(track.samples.length, want)));
    if (this.ctx) track.setSamples(this.ctx, fitted, track.sampleRate);
    else track.setSamples({ createBuffer: fakeBuffer }, fitted, track.sampleRate);
  }

  /**
   * Re-stretch / re-fold every non-lead take onto the current BPM and bar count.
   * `_resync` used to rebuild only `syncTrackIndex`, so a style or tempo change left
   * later layers at the old loop length and they walked off the band.
   */
  _resyncOtherLanes() {
    this.tracks.forEach((lane, i) => {
      if (i === this.syncTrackIndex || !lane.hasRaw) return;
      const sr = lane.sampleRate;
      let samples = lane.playRaw;
      if (lane.gridLoop > 0) {
        if (this.beatSync) {
          const res = syncTake(lane.rawSamples, sr, {
            mode: 'lock',
            bpm: this.bpm,
            bars: this.bars,
            nudgeMs: 0,
            fixedBars: this.bars,
            clickBpm: lane.clickBpm || this.bpm,
            clickBars: lane.clickBars || this.bars,
            clickLeadSec: lane.clickLead ? lane.clickLead / sr : undefined,
            gridLocked: true,
            quarterBeats: quarterNotesPerBar(this.timeSignature),
          });
          samples = res.samples;
          lane.syncInfo = res.info;
          samples = this._alignSamples(lane, samples, res.info.ratio || 1, this.bpm);
        } else {
          samples = this._alignSamples(lane, lane.playRaw, 1, this.bpm);
        }
      } else if (!this.beatSync) {
        samples = lane.playRaw || lane.samples;
      }
      samples = this._applyTiming(lane, samples);
      if (this.ctx) lane.setSamples(this.ctx, samples, sr);
      else lane.setSamples({ createBuffer: fakeBuffer }, samples, sr);
      this._fitTrackToLoop(lane);
    });
  }

  setAutoLoop(on) {
    this.autoLoop = !!on;
    this._emitState();
  }

  setClickLevel(id) {
    if (!CLICK_LEVELS.some((l) => l.id === id)) return;
    this.clickLevel = id;
    try {
      globalThis.localStorage?.setItem(CLICK_LEVEL_KEY, id);
    } catch {
      /* ignore */
    }
    if (this.metroGain && this.ctx) this.metroGain.gain.setTargetAtTime(clickLevelGain(id), this.ctx.currentTime, 0.02);
    this._emitState();
  }

  /**
   * v0.5.7 recording guide: where the beat is right now, from the audio clock (not timers), so a
   * background tab that comes back shows the right step immediately.
   * @returns {{ phase: 'idle'|'countin'|'playing', step: number, beat: number, bar: number, countIn: number }}
   *   step = 16th within the bar (0–15); countIn = 4-3-2-1 during the count-in.
   */
  guidePosition() {
    const idle = { phase: 'idle', step: -1, beat: 0, bar: 0, countIn: 0 };
    if (!this.ctx) return idle;
    const heard = this.ctx.currentTime - this.heardLatencySec();
    const stepSec = this.stepSeconds();
    const m = this.meterSpec();
    const spb = m.stepsPerBar;
    if (this.countingIn && this._countInBeats && this._countInBeats.length) {
      const countStart = this._countInBeats[0].time;
      if (heard < this._recAlignTime) {
        const rel = Math.max(0, heard - countStart);
        const step = Math.min(spb - 1, Math.floor(rel / stepSec + 1e-6));
        return { phase: 'countin', step: heard < countStart ? -1 : step, beat: Math.floor(step / m.stepsPerClick) + 1, bar: 0, countIn: this.countInDisplay(heard) };
      }
    }
    if (!this.playing) return idle;
    const steps = Math.floor((heard - this._playStart) / stepSec + 1e-6);
    if (steps < 0) return idle;
    const loopSteps = Math.max(spb, this.bars * spb);
    const inLoop = this.autoLoop ? steps % loopSteps : steps;
    const step = ((inLoop % spb) + spb) % spb;
    return { phase: 'playing', step, beat: Math.floor(step / m.stepsPerClick) + 1, bar: Math.floor(inLoop / spb) + 1, countIn: 0 };
  }

  setMetronome(on) {
    this.metronome = !!on;
  }

  setSwing(swing) {
    this.swing = Math.max(0, Math.min(0.65, Number(swing) || 0));
    this._emitState();
  }

  /**
   * Manual band key. Picking a key by hand turns Voice Key Sync off (pass { fromKeySync: true }
   * for the automatic path).
   */
  setBassRoot(semitones, opts = {}) {
    this.bassRootSemis = Math.max(-12, Math.min(12, Number(semitones) || 0));
    if (!opts.fromKeySync) {
      this.keySync = false;
      this.bandTuningCents = 0;
      this.bandScaleName = null;
      this._arrCache = null;
      this._lickCache = null;
    }
    this._emitState();
  }

  /** Chops & Keys voice override (live playback, Auto Lick and exports all follow it). */
  setChopsVoice(voice) {
    this.chopsVoice = CHOP_VOICE_IDS.includes(voice) ? voice : 'auto';
    this._lickCache = null;
    this._emitState();
  }

  /** The vocal Voice Key Sync listens to: the Beat Sync lead take, else the first take with audio. */
  _keyTrack() {
    const lead = this.tracks[this.syncTrackIndex];
    if (lead?.hasAudio) return lead;
    return this.tracks.find((t) => t.hasAudio) || null;
  }

  /** Detect (cached per lead take) the key of the lead vocal. Overdubs never retune the band. */
  analyzeVoiceKey() {
    const t = this._keyTrack();
    if (!t) {
      this.voiceKey = null;
      this._voiceKeyRev = null;
      this._keyDetectStatus = 'none';
      return null;
    }
    const raw = t.rawSamples || t.samples;
    const rev = this.tracks.indexOf(t) + ':' + (t.revision ?? 0) + ':' + (raw?.length || 0);
    if (this._voiceKeyRev === rev) return this.voiceKey;
    const k = raw && raw.length ? detectVoiceKey(raw, t.sampleRate || 44100) : null;
    this._voiceKeyRev = rev;
    if (k && k.found && k.confidence >= KEY_CONFIDENCE_MIN) {
      this.voiceKey = k;
      this._keyDetectStatus = 'ok';
      return this.voiceKey;
    }
    // Low-confidence or unclear: keep the previous key instead of guessing a new root.
    this._keyDetectStatus = k && k.found ? 'low' : 'none';
    return this.voiceKey;
  }

  _styleScaleName() {
    return STYLE_SCALES[getBassPattern(this.bassPatternId).style || this.bassPatternId] || 'minor';
  }

  /** Apply the sung tonic, mode and micro-tuning to the band. */
  applyVoiceKey() {
    if (!this.keySync) return null;
    const k = this.analyzeVoiceKey();
    if (!k || this._keyDetectStatus !== 'ok') {
      this._emitState();
      return k;
    }
    const scale = this._styleScaleName();
    const band = bandRootForKey(k, scale);
    k.bandPc = band.pc;
    k.bandName = band.name;
    k.relative = false;
    const nextScale = bandScaleForKey(k, scale);
    const nextTune = bandTuningCents(k.tuningCents, true);
    if (this.bassRootSemis !== band.semis) this.bassRootSemis = band.semis;
    if (this.bandScaleName !== nextScale) this.bandScaleName = nextScale;
    this.bandTuningCents = nextTune;
    this._arrCache = null;
    this._lickCache = null;
    this._emitState();
    return k;
  }

  /** Voice Key Sync on/off. Turning it on snaps the band to your sung key right away. */
  setKeySync(on) {
    this.keySync = !!on;
    if (this.keySync) this.applyVoiceKey();
    else {
      this.bandTuningCents = 0;
      this.bandScaleName = null;
      this._arrCache = null;
      this._lickCache = null;
    }
    this._emitState();
  }

  /** Compact key label for the Key row, e.g. "G maj (+18¢)". */
  keySyncShortLabel() {
    const k = this.voiceKey;
    if (!this.keySync || !k || this._keyDetectStatus !== 'ok') return '';
    return formatSungKey(k, bandTuningCents(k.tuningCents, true));
  }

  /** e.g. "G maj (+18¢)" / "A min (−22¢)" / "No clear key — keeping the last key". */
  keySyncReadout() {
    const k = this.voiceKey || (this._keyTrack() ? this.analyzeVoiceKey() : null);
    if (!this.keySync) return k ? 'You sang in ' + formatSungKey(k, k.tuningCents) + ' · band key is manual' : 'Band key is manual';
    if (!this._keyTrack()) return 'Sing a take — the band follows your key';
    if (this._keyDetectStatus === 'low' || this._keyDetectStatus === 'none' || !k) {
      return this.voiceKey
        ? 'No clear key — keeping ' + formatSungKey(this.voiceKey, bandTuningCents(this.voiceKey.tuningCents, true))
        : 'No clear key yet — keeping the band key';
    }
    return formatSungKey(k, bandTuningCents(k.tuningCents, true));
  }

  setBassOctave(oct) {
    const n = Math.round(Number(oct) || 0);
    this.bassOctave = Math.max(-1, Math.min(1, n));
    this._emitState();
  }

  setBassVoice(voice) {
    const ok = ['auto', 'upright', 'electric', '808', '808slide', 'synth'];
    this.bassVoice = ok.includes(voice) ? voice : 'auto';
    this._emitState();
  }

  setDrumsOn(on) {
    this.drumsOn = !!on;
    this._emitState();
  }

  setBassOn(on) {
    this.bassOn = !!on;
    this._emitState();
  }

  setDrumsMute(mute) {
    this.drumsMute = !!mute;
    this._applyKitGains();
    this._emitState();
  }

  setBassMute(mute) {
    this.bassMute = !!mute;
    this._applyKitGains();
    this._emitState();
  }

  setDrumVolume(v) {
    this.drumVolume = Math.max(0, Math.min(1, v));
    this._applyKitGains();
    this._emitState();
  }

  setBassVolume(v) {
    this.bassVolume = Math.max(0, Math.min(1, v));
    this._applyKitGains();
    this._emitState();
  }

  setChopsOn(on) {
    this.chopsOn = !!on;
    this._emitState();
  }

  setChopsMute(mute) {
    this.chopsMute = !!mute;
    this._applyKitGains();
    this._emitState();
  }

  setChopVolume(v) {
    this.chopVolume = Math.max(0, Math.min(1, v));
    this._applyKitGains();
    this._emitState();
  }

  /** Mix-strip Vocals fader: average of recorded lanes, or every lane before a take. */
  vocalMixLevel() {
    const lanes = this.tracks.filter((t) => t.hasAudio);
    const src = lanes.length ? lanes : this.tracks;
    if (!src.length) return DEFAULT_VOCAL_VOLUME;
    return src.reduce((sum, t) => sum + (Number(t.volume) || 0), 0) / src.length;
  }

  /** Move every vocal lane together (primary Mix strip). Studio LVL faders stay per lane. */
  setVocalMix(v) {
    const vol = Math.max(0, Math.min(1, Number(v) || 0));
    this.tracks.forEach((_, i) => this.setTrackVolume(i, vol));
    this._emitState();
  }

  _applyKitGains() {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    if (this.drumGain) {
      this.drumGain.gain.setTargetAtTime(this.drumsMute ? 0 : this.drumVolume, now, 0.02);
    }
    if (this.bassGain) {
      this.bassGain.gain.setTargetAtTime(this.bassMute ? 0 : this.bassVolume, now, 0.02);
    }
    if (this.chopGain) {
      this.chopGain.gain.setTargetAtTime(this.chopsMute ? 0 : this.chopVolume, now, 0.02);
    }
    // Shared reverb / delay sends follow each lane's fader and mute.
    if (this.drumGain) setFxLaneLevel(this.ctx, this.drumGain, this.drumsMute ? 0 : this.drumVolume);
    if (this.bassGain) setFxLaneLevel(this.ctx, this.bassGain, this.bassMute ? 0 : this.bassVolume);
    if (this.chopGain) setFxLaneLevel(this.ctx, this.chopGain, this.chopsMute ? 0 : this.chopVolume);
  }

  setDrumPattern(id, applyDefaultSwing = true) {
    const pat = getDrumPattern(id);
    this.drumPatternId = pat.id;
    if (applyDefaultSwing && typeof pat.defaultSwing === 'number') {
      this.swing = pat.defaultSwing;
    }
    if (this.bassPatternId === this.drumPatternId) {
      this.styleId = this.drumPatternId;
    }
    this._emitState();
  }

  setBassPattern(id) {
    const pat = getBassPattern(id);
    this.bassPatternId = pat.id;
    if (this.bassPatternId === this.drumPatternId) {
      this.styleId = this.bassPatternId;
    }
    // A new bass style may change major/minor colour: keep the band on the sung key.
    if (this.keySync && this.hasRecordedVocals()) this.applyVoiceKey();
    this._emitState();
  }

  setVariation(mode) {
    if (['sparse', 'core', 'busy'].includes(mode)) {
      this.variation = mode;
      this._emitState();
    }
  }

  setLockTempo(on) {
    this.lockTempo = !!on;
    this._emitState();
  }

  hasRecordedVocals() {
    return this.tracks.some((t) => t.hasAudio);
  }

  _onlySyncTrackHasAudio() {
    return this.tracks.every((t, i) => i === this.syncTrackIndex || !t.hasAudio);
  }

  /**
   * Intelligently apply a musical style across Drums, Bass, Swing, Timbre, and (when safe) BPM.
   * Preserves recorded vocal sync by keeping current BPM if vocal tracks already exist
   * unless forceBpm is true.
   */
  applyStyle(styleId, opts = {}) {
    const profile = getStyleProfile(styleId);
    this.styleId = profile.id;
    this.drumPatternId = opts.drumPatternId ? getDrumPattern(opts.drumPatternId).id : profile.id;
    this.bassPatternId = opts.bassPatternId ? getBassPattern(opts.bassPatternId).id : profile.id;
    this.swing = typeof opts.swing === 'number' ? opts.swing : profile.defaultSwing;

    if (opts.variation && ['sparse', 'core', 'busy'].includes(opts.variation)) {
      this.variation = opts.variation;
    }

    // Lock to Beat re-stretches the take, so a new style may bring its own tempo.
    const lockSync = this._syncActive() && this.syncMode === 'lock' && this._onlySyncTrackHasAudio();
    const canChangeTempo =
      opts.forceBpm || (!this.lockTempo && (!this.hasRecordedVocals() || lockSync));
    if (canChangeTempo) {
      const targetBpm = typeof opts.bpm === 'number' ? opts.bpm : profile.defaultBpm;
      const before = this.bpm;
      this.bpm = Math.max(40, Math.min(200, targetBpm));
      if (this._syncActive() && this.bpm !== before) {
        if (this.syncMode === 'voice') this.syncMode = 'lock';
        this._resync({ keepTempo: true });
      }
    }

    if (typeof opts.bassRootSemis === 'number') {
      this.bassRootSemis = Math.max(-12, Math.min(12, opts.bassRootSemis));
    }
    // A new style may flip major/minor colour: keep the band on your sung key.
    if (this.keySync && this.hasRecordedVocals()) this.applyVoiceKey();

    if (opts.enableKits !== false) {
      this.drumsOn = true;
      this.bassOn = true;
      this.chopsOn = true;
    }

    const tempoNote = canChangeTempo
      ? this.bpm + ' BPM'
      : this.bpm + ' BPM (locked to vocal take)';
    this._status('Style: ' + profile.shortName + ' · ' + profile.title + ' (' + tempoNote + ')');
    this._emitState();
    return profile;
  }

  _mixFadeNode() {
    return this.mixBus || this.masterGain || null;
  }

  async _rampMix(to, fadeSec = 0.01) {
    const node = this._mixFadeNode();
    if (!node || !this.ctx) return;
    const fade = Math.max(0.001, Number(fadeSec) || 0.01);
    const now = this.ctx.currentTime;
    try {
      node.gain.cancelScheduledValues(now);
      node.gain.setValueAtTime(node.gain.value, now);
      node.gain.linearRampToValueAtTime(to, now + fade);
    } catch {
      try {
        node.gain.value = to;
      } catch {
        /* */
      }
    }
    await new Promise((resolve) => setTimeout(resolve, Math.round(fade * 1000)));
  }

  /**
   * Halt and restart playback from bar 1, beat 1 with a short fade so the vocal,
   * harmonizer and band stay locked after a mid-loop style or groove change.
   */
  async restartFromBarOne({ fadeSec = 0.01 } = {}) {
    if (!this.playing || this.recording || this.countingIn) return false;
    await this._rampMix(0, fadeSec);
    this._haltTransport();
    this._currentStep = 0;
    const node = this._mixFadeNode();
    if (node) {
      try {
        node.gain.value = 0;
      } catch {
        /* */
      }
    }
    await this.play();
    await this._rampMix(1, fadeSec);
    this.onBeat?.(0, 1, 1);
    return true;
  }

  /**
   * Apply a style. During playback, fade out, restart on bar 1 beat 1, fade in.
   * While stopped, apply the style and leave playback stopped.
   * Rapid overlapping calls keep the latest style, remember that playback was
   * active, and restore mix gain to 1 exactly once.
   */
  async switchStyle(styleId, opts = {}) {
    this._pendingStyleSwitch = { styleId, opts };
    if (this.playing && !this.recording && !this.countingIn) {
      this._styleSwitchResume = true;
    }
    if (!this._styleSwitchLock) {
      this._styleSwitchLock = this._runStyleSwitchQueue();
    }
    await this._styleSwitchLock;
    if (this._pendingStyleSwitch) return this.switchStyle(this._pendingStyleSwitch.styleId, this._pendingStyleSwitch.opts);
    return this._styleSwitchProfile || getStyleProfile(this.styleId);
  }

  async _runStyleSwitchQueue() {
    try {
      await this._flushStyleSwitch();
    } finally {
      this._styleSwitchLock = null;
    }
  }

  _restoreMixGain() {
    const node = this._mixFadeNode();
    if (!node) return;
    try {
      if (this.ctx) node.gain.cancelScheduledValues(this.ctx.currentTime);
    } catch {
      /* */
    }
    try {
      node.gain.value = 1;
    } catch {
      /* */
    }
  }

  async _flushStyleSwitch() {
    try {
      while (this._pendingStyleSwitch) {
        const job = this._pendingStyleSwitch;
        this._pendingStyleSwitch = null;
        const fadeSec = typeof job.opts.fadeSec === 'number' ? job.opts.fadeSec : 0.01;
        const resume =
          !!this._styleSwitchResume || (!!this.playing && !this.recording && !this.countingIn);
        if (resume) this._styleSwitchResume = true;

        if (resume && this.playing) {
          await this._rampMix(0, fadeSec);
          if (this._pendingStyleSwitch) continue;
          this._haltTransport();
          this._currentStep = 0;
        }

        this._styleSwitchProfile = this.applyStyle(job.styleId, job.opts);
        if (this._pendingStyleSwitch) continue;

        if (resume) {
          const node = this._mixFadeNode();
          if (node) {
            try {
              node.gain.value = 0;
            } catch {
              /* */
            }
          }
          if (!this.playing) await this.play();
          if (this._pendingStyleSwitch) continue;
          await this._rampMix(1, fadeSec);
          if (this._pendingStyleSwitch) {
            this._styleSwitchResume = true;
            continue;
          }
          this._restoreMixGain();
          this.onBeat?.(0, 1, 1);
          this._styleSwitchResume = false;
        }
      }
    } finally {
      if (this._styleSwitchResume && this.playing) this._restoreMixGain();
      if (!this._pendingStyleSwitch) this._styleSwitchResume = false;
    }
  }

  armTrack(index) {
    this.tracks.forEach((t, i) => {
      t.armed = i === index;
    });
    this.armedIndex = index;
    this._emitState();
  }

  setTrackMute(index, mute) {
    const t = this.tracks[index];
    if (!t) return;
    t.mute = mute;
    const g = this.trackGains[index];
    if (g && this.ctx) {
      g.gain.setTargetAtTime(mute ? 0 : t.volume, this.ctx.currentTime, 0.02);
    }
    if (this.harmonizer?.source === 'all') {
      this._routeHarmonyInput();
    }
    this._emitState();
  }

  setTrackVolume(index, volume) {
    const t = this.tracks[index];
    if (!t) return;
    t.volume = Math.max(0, Math.min(1, volume));
    const g = this.trackGains[index];
    if (g && this.ctx && !t.mute) {
      g.gain.setTargetAtTime(t.volume, this.ctx.currentTime, 0.02);
    }
    if (this.harmonizer?.source === 'all') {
      // All Vox harmony is pre-rendered from the level-weighted mix (~1 s of DSP for a
      // 3 x 11 s stack). Re-render once the fader stops moving, not on every drag tick.
      clearTimeout(this._harmRerouteTimer);
      this._harmRerouteTimer = setTimeout(() => this._routeHarmonyInput(), HARMONY_RERENDER_DEBOUNCE_MS);
    }
  }

  clearTrack(index) {
    this.tracks[index]?.clear();
    if (index === this.syncTrackIndex) this.syncTrackIndex = -1;
    this._routeHarmonyInput();
    this._emitState();
  }

  async setHarmonyEnabled(on) {
    await this.init();
    this.harmonizer.setDriveEnabled(!this.recording);
    this._routeHarmonyInput();
    this.harmonizer.setEnabled(on);
    if (on) {
      const label =
        this.harmonizer.source === 'all'
          ? 'All Vox'
          : this.tracks[this.harmonizer.trackIndex]?.name || 'Vox 1';
      const hasAudio =
        this.harmonizer.source === 'all'
          ? this.tracks.some((t) => t.hasAudio && !t.mute)
          : !!this.tracks[this.harmonizer.trackIndex]?.hasAudio;
      this._status(
        hasAudio
          ? 'Harmonizer on (' + label + ')'
          : 'Harmonizer on — record ' + label + ' first, then Play'
      );
    } else {
      this._status('Harmonizer off');
    }
    this._emitState();
  }

  async setHarmonySource(source, trackIndex = 0) {
    await this.init();
    this.harmonizer.setSource(source, trackIndex);
    this._routeHarmonyInput();
    this._emitState();
  }

  updateHarmonyVoice(index, patch) {
    this.harmonizer?.updateVoice(index, patch);
    this._emitState();
  }

  updateHarmonyDoubler(patch) {
    this.harmonizer?.updateDoubler(patch);
    this._emitState();
  }

  async applyHarmonyPreset(presetId) {
    await this.init();
    if (!this.harmonizer) return;
    this.harmonizer.applyPreset(presetId);
    this._routeHarmonyInput();
    if (!this.harmonizer.enabled) {
      this.harmonizer.setDriveEnabled(!this.recording);
      this.harmonizer.setEnabled(true);
    }
    const presetNames = {
      'double-only': 'Double Only (No Harmony)',
      'double-triad': 'Double + Triad (M3 + P5)',
      'harmony-only': 'Harmony Only (M3 + P5)',
    };
    this._status('Vocal preset: ' + (presetNames[presetId] || presetId));
    this._emitState();
  }

  setHarmonyVolume(v) {
    this.harmonizer?.setMasterVolume(v);
  }

  _routeHarmonyInput() {
    if (!this.harmonizer || !this.ctx) return;
    if (this.harmonizer.source === 'all') {
      const mixed = mixTrackSamples(this.tracks, this.ctx.sampleRate);
      const revKey =
        'all:' +
        this.tracks
          .map((t, i) => `${i}:${t.revision}:${t.mute ? 0 : t.volume.toFixed(2)}`)
          .join('|');
      this.harmonizer.setSourceAudio(mixed, this.ctx.sampleRate, revKey);
      this.harmonizer.setInput(this.harmonizer.enabled ? this.trackGains : null);
    } else {
      const idx = this.harmonizer.trackIndex;
      const t = this.tracks[idx];
      const samples = t && t.hasAudio ? t.samples : null;
      const rate = (t && t.sampleRate) || this.ctx.sampleRate;
      const revKey = `track:${idx}:r${t ? t.revision : 0}`;
      this.harmonizer.setSourceAudio(samples, rate, revKey);
      const g = this.trackGains[idx];
      this.harmonizer.setInput(this.harmonizer.enabled && g ? g : null);
    }
  }

  async play(opts = {}) {
    await this.init();
    if (this.playing) return;
    this.playing = true;
    this._currentStep = 0;
    const startAt =
      typeof opts.at === 'number' && Number.isFinite(opts.at)
        ? opts.at
        : this.ctx.currentTime + 0.05;
    this._nextNoteTime = startAt;
    this._playStart = startAt;
    this._startTrackPlayback(this._playStart);

    if (!this.autoLoop && !this.recording) {
      this._phraseStopAt = this._playStart + this._phraseDuration();
    } else {
      this._phraseStopAt = 0;
    }

    this._openBandGate();
    this._beatQueue = [];
    this._clock = createTickClock(() => this._scheduler(), LOOKAHEAD_MS);
    this._clockKind = this._clock.kind;
    this._clock.start();
    this._scheduler();
    this._status(this.autoLoop ? 'Looping' : 'Playing phrase');
    this._emitState();
  }

  stop() {
    // v0.5.8: let the last few milliseconds of the mic reach us before the take is cut, so the
    // end of the take is never clipped by pressing Stop.
    if (this.recording && !this.countingIn && this.capture && !this._draining) {
      this._draining = true;
      this._status('Finishing take…');
      setTimeout(() => {
        this._draining = false;
        this._stopNow();
      }, this._drainMs());
      return;
    }
    this._stopNow();
  }

  /** How long to keep listening after a manual stop (covers the last worklet / script chunk). */
  _drainMs() {
    return this.capture?.mode === 'scriptprocessor' ? 130 : 70;
  }

  _stopNow() {
    if (this.countingIn || this.recording) this._abortOrFinish(false);
    this._haltTransport();
    this._status('Stopped');
    this._emitState();
    this.onBeat?.(0, 1, 1);
  }

  _haltTransport() {
    this.playing = false;
    if (this._clock) {
      this._clock.stop();
      this._clock = null;
    }
    // Hits already booked ahead (up to SCHEDULE_AHEAD_HIDDEN in a background tab) stop now.
    this._closeBandGate(this.ctx ? this.ctx.currentTime : 0);
    this._beatQueue = [];
    this._stopTrackPlayback();
    this._currentStep = 0;
    this._phraseStopAt = 0;
  }

  async togglePlay() {
    if (this.playing) this.stop();
    else await this.play();
  }

  setCountIn(on) {
    this.countInBars = on ? 1 : 0;
    this._emitState();
  }

  /**
   * Current 4-3-2-1 count-in number at the audio clock, or 0 if none.
   * The UI should poll this from rAF (not a wall-clock timer).
   */
  countInDisplay(now) {
    if (!this.countingIn || !this._countInBeats) return 0;
    const t = Number.isFinite(now) ? now : this.ctx ? this.ctx.currentTime - this.heardLatencySec() : 0;
    return countInNumberAt(this._countInBeats, this._recAlignTime, t);
  }

  async record() {
    await this.init();
    if (this.countingIn) {
      const keepPlaying = this._wasPlayingBeforeRecord && this.playing;
      this._abortRecord();
      if (!keepPlaying) this._haltTransport();
      this._status('Recording canceled');
      this._emitState();
      this.onCountIn?.(0);
      return;
    }
    if (this.recording) {
      if (this._draining) return;
      this._draining = true;
      this._status('Finishing take…');
      await new Promise((r) => setTimeout(r, this._drainMs()));
      this._draining = false;
      this._finishRecord(false);
      return;
    }

    try {
      await this.ensureMic();
    } catch (err) {
      this._status(micError(err));
      throw err;
    }

    this._wasPlayingBeforeRecord = !!this.playing;

    if (this.countInBars > 0) {
      await this._startRecordWithCountIn();
      return;
    }

    if (this.playing) this.stop();
    this._wasPlayingBeforeRecord = false;
    this._beginDryCapture(this.ctx.currentTime);
    await this.play();
    this._recAlignTime = this._playStart;
    this.captureMode = this.capture?.mode || 'none';
    this._status(this._recordingStatus());
    this._emitState();
  }

  _recordingStatus() {
    const name = this.tracks[this.armedIndex].name;
    return this.autoLoop
      ? 'Recording dry ' + name + ' · one loop frame'
      : 'Recording dry ' + name + ' · phrase (tap Rec to stop)';
  }

  async _startRecordWithCountIn() {
    const now = this.ctx.currentTime;
    const plan = countInPlan({
      now,
      bpm: this.bpm,
      bars: this.bars,
      meter: this.timeSignature,
      playing: this.playing,
      playStart: this._playStart,
      autoLoop: this.autoLoop,
    });
    this.countingIn = true;
    this.countInNumber = plan.beats[0]?.number || 4;
    this._countInBeats = plan.beats;
    this._recAlignTime = plan.recordStart;
    this._scheduleCountInClicks(plan.beats);
    // Capture starts immediately; the count-in and output latency are trimmed later
    // so the take stays beat-aligned. Clicks are not in the capture graph, only
    // the speakers, and they are short and quiet to limit bleed.
    this._beginDryCapture(plan.recordStart);
    if (!this.playing) {
      await this.play({ at: plan.recordStart });
    }
    this.captureMode = this.capture?.mode || 'none';
    this._status(
      'Count-in · ' + countInLabel(this.timeSignature) + ' · start singing on the next downbeat · headphones keep the clicks out of the take'
    );
    this.onCountIn?.(this.countInDisplay());
    this._emitState();
  }

  /**
   * Open the dry mic tap. `alignTime` is the musical downbeat the take should
   * line up with; the capture buffer is long enough to include any pre-roll.
   */
  _beginDryCapture(alignTime) {
    const maxSec = this.autoLoop ? this.loopSeconds() : PHRASE_MAX_SEC;
    const now = this.ctx.currentTime;
    const preRoll = Math.max(0, alignTime - now);
    // Dry mic tap only — never the mix bus / harmony / kits.
    // Gain + soft limiter run on each chunk so the live waveform matches the take.
    this.capture = new MicCapture(this.ctx, this.micSource, { useWorklet: this._useWorklet });
    this.capture.process = (input) => applyMicGainAndLimit(input, this.micGainDb);
    this.recording = true;
    this._recStartTime = alignTime;
    // v0.5.7: re-recording into a lane that already has a take replaces it, so silence the old
    // take while you sing (other lanes and the band keep playing).
    this._silenceLaneBeingReplaced();
    this.harmonizer?.setDriveEnabled(false);
    this._captureStartCtx = now;
    const comp = this.latencyComp();
    const latTail = Math.min(comp.maxSec, comp.outSec);
    const inLat = Math.min(comp.maxSec, comp.inSec);
    // v0.5.8: a grid take needs [pre-roll + latency][one loop][tail] captured; the pre-roll
    // kept before beat 1 and the tail after bar 4 are what stop words being clipped.
    const capSec = this._gridLockedNow()
      ? preRoll + maxSec + TAIL_SEC + latTail + inLat + 0.1
      : preRoll + maxSec + 0.15 + 0.06 + latTail + inLat;
    this.capture.start(capSec, () => {
      if (this.recording) this._finishRecord(true);
    });
  }

  _scheduleCountInClicks(beats) {
    this._cancelCountInClicks();
    if (!this.ctx || !this.metroGain) return;
    for (const b of beats) {
      if (b.time < this.ctx.currentTime - 0.01) continue;
      // v0.5.7: the last count-in click ("1", right before the downbeat you sing on) is the
      // accent — higher and louder than the 4-3-2 before it — so "1" is easy to hear.
      const accent = b.number === 1;
      const node = triggerClick(this.ctx, this.metroGain, b.time, accent, {
        gain: accent ? 0.2 : b.medium ? 0.14 : 0.09,
        duration: accent ? 0.035 : 0.025,
        freq: !accent && b.medium ? 1100 : undefined,
      });
      if (node) this._countInNodes.push(node);
    }
  }

  _cancelCountInClicks() {
    for (const n of this._countInNodes) {
      try {
        n.gain.gain.cancelScheduledValues(this.ctx.currentTime);
        n.gain.gain.setValueAtTime(0, this.ctx.currentTime);
        n.osc.stop(this.ctx.currentTime);
      } catch {
        /* already finished */
      }
    }
    this._countInNodes = [];
  }

  _clearCountIn() {
    this._cancelCountInClicks();
    this.countingIn = false;
    this.countInNumber = 0;
    this._countInBeats = null;
    this.onCountIn?.(0);
  }

  _silenceLaneBeingReplaced() {
    const i = this.armedIndex;
    const t = this.tracks[i];
    const g = this.trackGains[i];
    if (!t?.hasAudio || !g || !this.ctx) return;
    this._replacedLane = i;
    g.gain.cancelScheduledValues(this.ctx.currentTime);
    g.gain.setTargetAtTime(0, this.ctx.currentTime, 0.01);
  }

  _restoreReplacedLane() {
    const i = this._replacedLane;
    this._replacedLane = -1;
    if (!(i >= 0)) return;
    const t = this.tracks[i];
    const g = this.trackGains[i];
    if (t && g && this.ctx) g.gain.setTargetAtTime(t.mute ? 0 : t.volume, this.ctx.currentTime, 0.01);
  }

  /** Stop a take or a count-in without keeping the audio. */
  _abortRecord() {
    this._clearCountIn();
    if (this.capture) {
      try {
        this.capture.stop(0, 0);
      } catch {
        /* */
      }
    }
    this.recording = false;
    this.capture = null;
    this._recAlignTime = 0;
    this.harmonizer?.setDriveEnabled(true);
    this._restoreReplacedLane();
    this.releaseMicIfIdle();
  }

  _abortOrFinish(autoStopped) {
    if (this.countingIn && !autoStopped) {
      this._abortRecord();
      return;
    }
    this._finishRecord(autoStopped);
  }

  _updateCountInClock() {
    if (!this.countingIn || !this.ctx) return;
    const n = this.countInDisplay();
    if (n !== this.countInNumber) {
      this.countInNumber = n;
      this.onCountIn?.(n);
    }
    // v0.5.9: the numbers follow what the singer hears, so wait for the heard downbeat too.
    if (this.ctx.currentTime - this.heardLatencySec() >= this._recAlignTime) {
      this._clearCountIn();
      this._status(this._recordingStatus());
      this._emitState();
    }
  }


  _finishRecord(autoStopped) {
    if (!this.recording || !this.capture) return;
    this._clearCountIn();
    // The first take into an empty idea leads the groove: keep it whole for Beat Sync.
    const leadTake = this.tracks.every((t, i) => i === this.armedIndex || !t.hasAudio);
    const syncThis = this.beatSync && leadTake;
    const sr0 = this.ctx.sampleRate;
    const grid = this._gridLockedNow();
    const head = this._takeOffsetSamples(this.capture);
    const trim = this.autoLoop && !syncThis ? Math.floor(this.loopSeconds() * sr0) : 0;
    const usedClick = this.countInBars > 0 || this.metronome || this.drumsOn;
    let clickLead = 0;
    let gridLoop = 0;
    let latePadMs = 0;
    let result;
    if (grid) {
      // v0.5.8 grid-locked take: [pre-roll][exactly one loop][tail]. Sample `clickLead` is the
      // bar-1 downbeat the chaser showed (output + input latency compensated). Nothing here
      // looks at where the singer started.
      const split = splitHead(head, leadMaxSamples(sr0, this.bpm));
      clickLead = split.lead;
      gridLoop = Math.round(this.loopSeconds() * sr0);
      latePadMs = Math.round((split.pad / sr0) * 1000);
      result = this.capture.stop(clickLead + gridLoop + Math.round(TAIL_SEC * sr0), split.skip, split.pad);
    } else {
      // Legacy (Match Voice / loop frame off): keep up to 150 ms before beat 1 for Beat Sync.
      const takeOffset = Math.max(0, head);
      clickLead = syncThis && usedClick ? Math.min(takeOffset, Math.round(CLICK_LEAD_SEC * sr0)) : 0;
      result = this.capture.stop(trim, takeOffset - clickLead);
    }
    this.recording = false;
    this.capture = null;
    this._recAlignTime = 0;

    this.harmonizer?.setDriveEnabled(true);

    let msg = 'Nothing captured';
    if (result && result.samples.length > 0) {
      const samples = result.samples;
      // Auto-level the finished take so harmonizer / doubler analysis see a loud, even signal.
      if (this.micAutoLevel) peakNormalize(samples, AUTO_LEVEL_TARGET_DBFS);
      const track = this.tracks[this.armedIndex];
      this._lastRecordedLane = this.armedIndex;
      // v0.5.5: remember the click this take was sung against. Beat Sync then keeps that
      // tempo and grid instead of re-guessing it from the voice (which drifted on counts).
      track.setRaw(
        samples,
        usedClick || grid ? { bpm: this.bpm, bars: this.autoLoop ? this.bars : 0, lead: clickLead, loop: gridLoop } : {},
      );
      track.sampleRate = result.sampleRate;
      const compNow = this.latencyComp();
      track.compMs = Math.round(compNow.totalSec * 1000);
      let synced = null;
      if (leadTake) {
        // Every new take into an empty idea gets its own bassline + chop feel.
        this.grooveSeed = rollGrooveSeed(this.grooveSeed);
      }
      if (syncThis) {
        this.syncTrackIndex = this.armedIndex;
        this.syncNudgeMs = 0;
        // Keep Match Voice as the default Beat Sync mode. Grid-lock still places a click take
        // from the count-in until the singer explicitly chooses Match Voice or Lock to Beat.
        if (!this._syncModeChosen) this.syncMode = 'voice';
        const wasPlaying = this.playing;
        this.playing = false; // restart handled below
        synced = this._resync({ keepTempo: this.syncMode === 'lock' });
        this.playing = wasPlaying;
      } else {
        if (leadTake) this.syncTrackIndex = this.armedIndex;
        track.sampleRate = result.sampleRate;
        track.setSamples(this.ctx, grid ? this._gridLaneSamples(track) : this._applyTiming(track, samples), result.sampleRate);
        this._fitTrackToLoop(track);
        this._routeHarmonyInput();
      }
      if (leadTake && this.keySync) this.applyVoiceKey();
      msg =
        'Captured dry ' +
        track.name +
        ' · ' +
        result.durationSec.toFixed(1) +
        's' +
        (autoStopped ? (this.autoLoop ? ' (frame filled)' : ' (max length)') : '') +
        (this.micAutoLevel ? ' · auto-leveled to -3 dBFS' : '') +
        (grid ? ' · grid-locked (beat 1 = the downbeat you heard)' : '') +
        (compNow.source === 'calibrated' ? ' · Sync check applied (' + track.compMs + ' ms)' : '') +
        (latePadMs > 20 ? ' · mic opened ' + latePadMs + ' ms late (padded with silence)' : '') +
        (synced && !synced.silent ? ' · Beat Sync: ' + syncReadout(synced) : '');
      if (this.playing && this.autoLoop) {
        if (synced) {
          // Tempo / loop length may have changed: restart the whole groove on beat 1.
          this._haltTransport();
          this.play();
        } else {
          this._restartOneTrack(this.armedIndex);
          this.harmonizer?.startPlayback(this._playStart, this.loopSeconds(), this.autoLoop);
        }
      }
    }

    this._restoreReplacedLane();
    this.releaseMicIfIdle();

    if (!this.autoLoop) {
      this._haltTransport();
      this.onBeat?.(0, 1, 1);
    }

    this._status(msg);
    this._emitState();
  }

  /**
   * Samples between the first captured sample and the take's downbeat (what the singer heard as
   * beat 1): the scheduled pre-roll plus output latency plus input latency. Negative when the
   * mic opened after that moment (the take is then padded with silence, never shifted early).
   * @param {MicCapture} capture
   */
  _takeOffsetSamples(capture) {
    const sr = this.ctx.sampleRate;
    const align = this._recAlignTime || this._playStart;
    const startSec =
      capture.startFrame >= 0
        ? capture.startFrame / sr
        : Number.isFinite(this._captureStartCtx) ? this._captureStartCtx : align;
    const comp = this.latencyComp();
    return takeHeadSamples({
      sampleRate: sr,
      captureStartSec: startSec,
      downbeatSec: align,
      outputLatencySec: comp.outSec,
      inputLatencySec: comp.inSec,
      maxLatencySec: comp.maxSec,
    });
  }

  _startTrackPlayback(when) {
    this._stopTrackPlayback();
    this.tracks.forEach((track, i) => {
      const g = this.trackGains[i];
      if (g) g.gain.setValueAtTime(track.mute ? 0 : track.volume, this.ctx.currentTime);
      const src = startTrackSource(this.ctx, track, g, when, this.autoLoop, this.loopSeconds());
      if (src) this._sources.push(src);
    });
    this._routeHarmonyInput();
    this.harmonizer?.startPlayback(when, this.loopSeconds(), this.autoLoop);
  }

  _restartOneTrack(index) {
    const track = this.tracks[index];
    const g = this.trackGains[index];
    if (!track?.buffer || !g) return;
    const elapsed = this.ctx.currentTime - this._playStart;
    const loop = this.loopSeconds();
    const offset =
      this.autoLoop && loop > 0 ? elapsed % Math.min(loop, track.durationSec || loop) : elapsed;
    if (!this.autoLoop && elapsed >= track.durationSec) return;
    try {
      const src = this.ctx.createBufferSource();
      src.buffer = track.buffer;
      pinLoopRegion(src, this.autoLoop, this.loopSeconds(), track.buffer.duration);
      src.connect(g);
      const startOffset = Math.max(0, Math.min(offset, track.durationSec - 0.01));
      src.start(this.ctx.currentTime, startOffset);
      this._sources.push(src);
    } catch {
      /* */
    }
  }

  _stopTrackPlayback() {
    for (const s of this._sources) {
      try {
        s.stop();
        s.disconnect();
      } catch {
        /* */
      }
    }
    this._sources = [];
    this.harmonizer?.stopPlayback();
  }

  _phraseDuration() {
    let max = 0;
    for (const t of this.tracks) {
      if (t.hasAudio) max = Math.max(max, t.durationSec);
    }
    if (max <= 0) max = this.loopSeconds();
    return max;
  }

  mixDuration() {
    if (this.autoLoop) return this.loopSeconds();
    return this._phraseDuration();
  }

  _scheduler() {
    if (!this.playing || !this.ctx) return;
    this._updateCountInClock();

    if (
      !this.autoLoop &&
      !this.recording &&
      this._phraseStopAt &&
      this.ctx.currentTime >= this._phraseStopAt
    ) {
      this.stop();
      return;
    }

    const drum = getDrumPattern(this.drumPatternId, this.padPattern);
    const bass = getBassPattern(this.bassPatternId);
    const chops = chopPatternFor(this.drumPatternId, this.bassPatternId);
    const stepSec = this.stepSeconds();
    const stepsPerBar = this.stepsPerBar();
    const stepsInLoop = this.bars * stepsPerBar;
    const arrangement = this.arrangement();
    const lick = this.lickPlan();

    const now = this.ctx.currentTime;
    const stats = this.schedStats;
    stats.ticks += 1;
    if (stats.lastTick) stats.maxGapMs = Math.max(stats.maxGapMs, (now - stats.lastTick) * 1000);
    stats.lastTick = now;
    this._drainBeats(now);
    // A stalled tick (throttled background timer) must never fire a burst of late hits:
    // skip whole steps that are already in the past and carry on in time.
    const skip = lateStepsToSkip(this._nextNoteTime, now, stepSec);
    if (skip > 0) {
      stats.skippedSteps += skip;
      stats.maxLateMs = Math.max(stats.maxLateMs, (now - this._nextNoteTime) * 1000);
      this._nextNoteTime += skip * stepSec;
      this._currentStep += skip;
      if (this.autoLoop) this._currentStep %= stepsInLoop;
    }
    const background = pageInBackground();
    stats.background = background;
    const ahead = scheduleAheadFor({ lite: this.liteMode, background });
    const gate = this._gate || {};
    while (this._nextNoteTime < now + ahead) {
      const stepInBar = ((this._currentStep % stepsPerBar) + stepsPerBar) % stepsPerBar;
      if (this._nextNoteTime < now) stats.lateSteps += 1;
      stats.booked += 1;
      scheduleStepHits({
        ctx: this.ctx,
        drumDest: gate.drum || this.drumGain,
        bassDest: gate.bass || this.bassGain,
        chopDest: gate.chop || this.chopGain,
        metroDest: gate.metro || this.metroGain,
        time: this._nextNoteTime,
        stepInBar,
        stepIndex: this._currentStep,
        drumsOn: this.drumsOn && !this.drumsMute,
        bassOn: this.bassOn && !this.bassMute,
        chopsOn: this.chopsOn && !this.chopsMute,
        metronome: this.metronome,
        drumPattern: drum,
        bassPattern: bass,
        chopPattern: chops,
        stepSec,
        swing: this.swing,
        bassRootSemis: this.bassRootSemis,
        bassOctave: this.bassOctave,
        bassVoice: this.bassVoice,
        chopsVoice: this.chopsVoice,
        variation: this.variation,
        arrangement,
        loopSteps: stepsInLoop,
        lickHits: lick ? lick[this._currentStep % stepsInLoop] : null,
        meter: this.timeSignature,
        tuningCents: this.keySync ? this.bandTuningCents : 0,
      });

      const bar = Math.floor(this._currentStep / stepsPerBar) + 1;
      const beat = Math.floor(stepInBar / this.meterSpec().stepsPerClick) + 1;
      // The UI hears about a step when it actually sounds, not when it was booked.
      this._beatQueue.push({ time: this._nextNoteTime, step: this._currentStep, bar, beat });

      this._nextNoteTime += stepSec;
      this._currentStep += 1;
      if (this.autoLoop && this._currentStep >= stepsInLoop) {
        this._currentStep = 0;
      }
    }
    this._drainBeats(now);
  }

  /** Fire queued onBeat callbacks whose step time has arrived (UI follows the audio clock). */
  _drainBeats(now) {
    const q = this._beatQueue;
    if (!q || !q.length) return;
    let last = null;
    while (q.length && q[0].time <= now + 0.005) last = q.shift();
    if (last) this.onBeat?.(last.step, last.bar, last.beat);
  }

  /**
   * Per-run band gate: every booked hit goes through it, so Stop / tempo restarts silence
   * hits that were booked ahead (a background tab books up to SCHEDULE_AHEAD_HIDDEN ahead).
   */
  _openBandGate() {
    if (!this.ctx || typeof this.ctx.createGain !== 'function' || !this.drumGain) {
      this._gate = null;
      return;
    }
    const mk = (dest) => {
      const g = this.ctx.createGain();
      g.gain.value = 1;
      g.connect(dest);
      return g;
    };
    this._gate = { drum: mk(this.drumGain), bass: mk(this.bassGain), chop: mk(this.chopGain), metro: mk(this.metroGain) };
  }

  _closeBandGate(at) {
    const gate = this._gate;
    this._gate = null;
    if (!gate || !this.ctx) return;
    const t = Math.max(this.ctx.currentTime, at || 0);
    for (const g of Object.values(gate)) {
      try {
        g.gain.cancelScheduledValues(t);
        g.gain.setValueAtTime(1, t);
        g.gain.linearRampToValueAtTime(0, t + 0.012);
      } catch {
        /* */
      }
    }
    setTimeout(() => {
      for (const g of Object.values(gate)) {
        try {
          g.disconnect();
        } catch {
          /* */
        }
      }
    }, Math.max(0, (t - this.ctx.currentTime) * 1000) + 300);
  }

  /**
   * Back in the foreground: drop hits booked far ahead (so control changes are heard right
   * away again) and re-book from the next step with the normal short window.
   */
  _rebookAhead() {
    if (!this.playing || !this.ctx || !this._beatQueue) return;
    const now = this.ctx.currentTime;
    const q = this._beatQueue;
    // Keep what a foreground tick would have booked anyway; re-book everything after it.
    const keepUntil = now + scheduleAheadFor({ lite: this.liteMode });
    const last = q[q.length - 1];
    if (!last || last.time <= keepUntil + 0.05) return; // nothing booked far ahead
    const idx = q.findIndex((e) => e.time > keepUntil);
    if (idx < 0) return;
    const from = q[idx];
    q.length = idx;
    this._closeBandGate(from.time - 0.004);
    this._openBandGate();
    this._nextNoteTime = from.time;
    this._currentStep = from.step;
    this._scheduler();
  }

  _watchPageState() {
    if (this._pageWatch || typeof document === 'undefined' || typeof window === 'undefined') return;
    this._pageWatch = () => {
      if (!this.playing) return;
      if (pageInBackground()) this._scheduler(); // book the long window right away
      else this._rebookAhead();
    };
    document.addEventListener('visibilitychange', this._pageWatch);
    window.addEventListener('blur', this._pageWatch);
    window.addEventListener('focus', this._pageWatch);
  }

  snapshot() {
    return {
      id: this.ideaId,
      name: this.ideaName,
      bpm: this.bpm,
      bars: this.bars,
      timeSignature: this.timeSignature,
      autoLoop: this.autoLoop,
      metronome: this.metronome,
      swing: this.swing,
      drumsOn: this.drumsOn,
      bassOn: this.bassOn,
      chopsOn: this.chopsOn,
      drumsMute: this.drumsMute,
      bassMute: this.bassMute,
      chopsMute: this.chopsMute,
      drumVolume: this.drumVolume,
      bassVolume: this.bassVolume,
      chopVolume: this.chopVolume,
      styleId: this.styleId,
      drumPatternId: this.drumPatternId,
      bassPatternId: this.bassPatternId,
      padPattern: normalizePad(this.padPattern),
      variation: this.variation,
      bassRootSemis: this.bassRootSemis,
      bassOctave: this.bassOctave,
      bassVoice: this.bassVoice,
      chopsVoice: this.chopsVoice,
      bandTuningCents: this.bandTuningCents,
      bandScaleName: this.bandScaleName,
      masterVolume: this.masterVolume,
      micGainDb: this.micGainDb,
      micAutoLevel: this.micAutoLevel,
      beatSync: this.beatSync,
      syncMode: this.syncMode,
      syncNudgeMs: this.syncNudgeMs,
      syncTrackIndex: this.syncTrackIndex,
      bandFeel: this.bandFeel,
      grooveSeed: this.grooveSeed,
      keySync: this.keySync,
      voiceKey: this.voiceKey,
      autoLick: this.autoLick,
      harmony: {
        enabled: !!this.harmonizer?.enabled,
        source: this.harmonizer?.source || 'track',
        trackIndex: this.harmonizer?.trackIndex || 0,
        masterVolume: this.harmonizer?.harmony.masterGain.gain.value ?? 0.6,
        doubler: this.harmonizer?.getDoublerConfig() || {
          enabled: false,
          widthCents: 15,
          volume: 0.55,
        },
        voices: this.harmonizer?.getVoiceConfigs() || [],
      },
      tracks: this.tracks.map((t) => t.toJSON()),
    };
  }

  /**
   * @param {object} idea
   */
  async applyIdea(idea) {
    await this.init();
    this.stop();
    this.ideaId = idea.id || null;
    this.ideaName = idea.name || 'Untitled idea';
    this.bpm = idea.bpm ?? 90;
    this.bars = idea.bars ?? 4;
    this.timeSignature = resolveMeter(idea.timeSignature).id;
    this.autoLoop = idea.autoLoop !== false;
    this.metronome = !!idea.metronome;
    this.swing = typeof idea.swing === 'number' ? idea.swing : 0;
    this.drumsOn = !!idea.drumsOn;
    this.bassOn = !!idea.bassOn;
    this.chopsOn = idea.chopsOn == null ? !!idea.drumsOn : !!idea.chopsOn;
    this.drumsMute = !!idea.drumsMute;
    this.bassMute = !!idea.bassMute;
    this.chopsMute = !!idea.chopsMute;
    this.drumVolume = typeof idea.drumVolume === 'number' ? idea.drumVolume : DEFAULT_BAND_VOLUME;
    this.bassVolume = typeof idea.bassVolume === 'number' ? idea.bassVolume : DEFAULT_BAND_VOLUME;
    this.chopVolume = typeof idea.chopVolume === 'number' ? idea.chopVolume : DEFAULT_BAND_VOLUME;
    if (idea.padPattern) {
      this.padPattern = normalizePad(idea.padPattern);
      installPadPattern(this.padPattern);
      this._padRev += 1;
    }
    this.drumPatternId = getDrumPattern(idea.drumPatternId || 'triphop').id;
    this.bassPatternId = getBassPattern(idea.bassPatternId || 'triphop').id;
    this.styleId = idea.styleId || this.drumPatternId;
    this.variation = ['sparse', 'core', 'busy'].includes(idea.variation) ? idea.variation : 'core';
    this.bassRootSemis = typeof idea.bassRootSemis === 'number' ? idea.bassRootSemis : 0;
    this.bassOctave = [-1, 0, 1].includes(idea.bassOctave) ? idea.bassOctave : 0;
    this.bassVoice = typeof idea.bassVoice === 'string' ? idea.bassVoice : 'auto';
    this._applyKitGains();
    if (typeof idea.masterVolume === 'number') this.setMasterVolume(idea.masterVolume);
    this.micGainDb =
      typeof idea.micGainDb === 'number' ? Math.max(0, Math.min(24, idea.micGainDb)) : DEFAULT_MIC_GAIN_DB;
    this.micAutoLevel = idea.micAutoLevel !== false;
    this.beatSync = idea.beatSync !== false;
    this.syncMode = idea.syncMode === 'lock' ? 'lock' : 'voice';
    this.syncNudgeMs = typeof idea.syncNudgeMs === 'number' ? idea.syncNudgeMs : 0;
    this.syncTrackIndex = typeof idea.syncTrackIndex === 'number' ? idea.syncTrackIndex : -1;
    this.bandFeel = ['half', 'normal', 'double'].includes(idea.bandFeel) ? idea.bandFeel : 'normal';
    this.grooveSeed = typeof idea.grooveSeed === 'number' ? grooveIndex(idea.grooveSeed) : 0;
    this.autoLick = !!idea.autoLick;
    this._lickCache = null;
    this.chopsVoice = CHOP_VOICE_IDS.includes(idea.chopsVoice) ? idea.chopsVoice : 'auto';
    this.keySync = idea.keySync !== false;
    this.voiceKey = idea.voiceKey && typeof idea.voiceKey.pc === 'number' ? { ...idea.voiceKey } : null;
    this._voiceKeyRev = null;
    this._keyDetectStatus = this.voiceKey ? 'ok' : 'none';
    this.bandTuningCents = this.keySync ? bandTuningCents(idea.bandTuningCents ?? this.voiceKey?.tuningCents, true) : 0;
    this.bandScaleName = this.keySync ? idea.bandScaleName || (this.voiceKey ? bandScaleForKey(this.voiceKey, this._styleScaleName()) : null) : null;

    this.tracks.forEach((track, i) => {
      const t = (idea.tracks || [])[i];
      if (!t) {
        track.clear();
        return;
      }
      track.name = t.name || track.name;
      track.mute = !!t.mute;
      track.volume = typeof t.volume === 'number' ? t.volume : DEFAULT_VOCAL_VOLUME;
      if (t.samples && t.samples.length) {
        track.setSamples(this.ctx, t.samples, t.sampleRate || this.ctx.sampleRate);
        track.rawSamples = t.rawSamples && t.rawSamples.length ? t.rawSamples : t.samples;
        track.syncInfo = t.syncInfo || null;
        track.clickBpm = Number(t.clickBpm) > 0 ? Number(t.clickBpm) : 0;
        track.clickBars = Number(t.clickBars) > 0 ? Number(t.clickBars) : 0;
        track.clickLead = Number(t.clickLead) > 0 ? Math.round(Number(t.clickLead)) : 0;
        track.gridLoop = Number(t.gridLoop) > 0 ? Math.round(Number(t.gridLoop)) : 0;
        track.timingMs = clampTimingMs(t.timingMs);
        track.timingBakedMs = track.timingMs; // saved samples already include it
        track.preTiming = null;
        track.compMs = Number.isFinite(t.compMs) ? t.compMs : null;
      } else {
        track.clear();
      }
      const g = this.trackGains[i];
      if (g) g.gain.value = track.mute ? 0 : track.volume;
    });

    if (idea.harmony && this.harmonizer) {
      this.harmonizer.applyVoiceConfigs(idea.harmony.voices);
      if (idea.harmony.doubler) {
        this.harmonizer.applyDoublerConfig(idea.harmony.doubler);
      }
      const savedSrc = idea.harmony.source === 'all' ? 'all' : 'track';
      this.harmonizer.setSource(savedSrc, idea.harmony.trackIndex || 0);
      if (typeof idea.harmony.masterVolume === 'number') {
        this.harmonizer.setMasterVolume(idea.harmony.masterVolume);
      }
      this._routeHarmonyInput();
      this.harmonizer.setEnabled(!!idea.harmony.enabled);
    }

    if (this.keySync && this.hasRecordedVocals()) this.applyVoiceKey();
    this._status('Loaded “' + this.ideaName + '”');
    this._emitState();
  }

  /**
   * Creator backing track: one rendered loop of the full mix (vocal + harmony/doubler + style
   * kit), repeated to the preset length (15s / 30s / 60s) with a short fade-out, or the
   * original 1x loop.
   * @param {'15s' | '30s' | '60s' | 'loop'} presetId
   */
  async exportBackingTrack(presetId) {
    const rendered = await this.exportWav();
    return buildBackingTrack(rendered, presetId);
  }

  /**
   * Bounce current idea to a WAV blob (tracks + kits + post-recording harmony/doubler if on).
   */
  async exportWav() {
    await this.init();
    return bounceMix(this.mixSpec());
  }

  /** Bounce spec for exportWav / backing-track export (uses the synced vocal buffers). */
  mixSpec() {
    const sr = this.ctx?.sampleRate || 44100;
    const duration = this.mixDuration();
    let sourceSamples = null;
    let sourceRate = sr;
    if (this.harmonizer?.enabled) {
      if (this.harmonizer.source === 'track') {
        const t = this.tracks[this.harmonizer.trackIndex];
        sourceSamples = t?.samples || null;
        sourceRate = t?.sampleRate || sourceRate;
      } else {
        sourceSamples = mixTrackSamples(this.tracks, sr);
        sourceRate = sr;
      }
    }

    return {
      sampleRate: sr,
      durationSec: duration,
      tracks: this.tracks.map((t) => ({
        buffer: t.buffer,
        mute: t.mute,
        volume: t.volume,
      })),
      drumsOn: this.drumsOn,
      bassOn: this.bassOn,
      chopsOn: this.chopsOn,
      drumsMute: this.drumsMute,
      bassMute: this.bassMute,
      chopsMute: this.chopsMute,
      drumVolume: this.drumVolume,
      bassVolume: this.bassVolume,
      chopVolume: this.chopVolume,
      drumPatternId: this.drumPatternId,
      bassPatternId: this.bassPatternId,
      padPattern: this.drumPatternId === PAD_ID ? normalizePad(this.padPattern) : null,
      variation: this.variation,
      swing: this.swing,
      bassRootSemis: this.bassRootSemis,
      bassOctave: this.bassOctave,
      bassVoice: this.bassVoice,
      chopsVoice: this.chopsVoice,
      tuningCents: this.keySync ? this.bandTuningCents : 0,
      scaleName: this.keySync ? this.bandScaleName || undefined : undefined,
      bpm: this.bpm,
      bars: this.bars,
      meter: this.timeSignature,
      autoLoop: this.autoLoop,
      bandFeel: this.bandFeel,
      grooveSeed: this.grooveSeed,
      lickPlan: this.lickPlan(),
      harmony: this.harmonizer?.enabled
        ? {
            enabled: true,
            voices: this.harmonizer.getVoiceConfigs(),
            doubler: this.harmonizer.getDoublerConfig(),
            masterVolume: this.harmonizer.harmony.masterGain.gain.value,
            sourceSamples,
            sampleRate: sourceRate,
          }
        : null,
    };
  }
}

/** Minimal AudioBuffer stand-in when no AudioContext exists yet (tests / pre-init). */
function fakeBuffer(channels, length, sampleRate) {
  const data = new Float32Array(length);
  return { numberOfChannels: channels, length, sampleRate, duration: length / sampleRate, getChannelData: () => data };
}

/**
 * Soft bus limiter (DynamicsCompressor) shared by live playback and the offline bounce.
 * @param {BaseAudioContext} ctx
 */
export function createBusLimiter(ctx) {
  return applyLimiter(ctx.createDynamicsCompressor(), MIX_LIMITER);
}

/** Band-only compressor. Vocals do not pass through this node. */
export function createBandLimiter(ctx) {
  return applyLimiter(ctx.createDynamicsCompressor(), BAND_LIMITER);
}

/** Safari Audio Session API (no-op elsewhere). */
function setAudioSession(type) {
  try {
    if (typeof navigator !== 'undefined' && navigator.audioSession) navigator.audioSession.type = type;
  } catch {
    /* not supported */
  }
}

/**
 * iOS Safari unlock: play a 1-sample silent buffer inside the user gesture.
 * @param {AudioContext} ctx
 */
function unlockAudio(ctx) {
  try {
    const b = ctx.createBuffer(1, 1, ctx.sampleRate);
    const s = ctx.createBufferSource();
    s.buffer = b;
    s.connect(ctx.destination);
    s.start(0);
  } catch {
    /* */
  }
}

function micError(err) {
  if (err && (err.name === 'NotAllowedError' || err.name === 'PermissionDeniedError')) {
    return 'Microphone permission denied. Allow mic access and try again.';
  }
  return 'Could not start mic: ' + (err && err.message ? err.message : err);
}

/**
 * Mix unmuted vocal track samples for All Vox harmony/doubling.
 * @param {VocalTrack[]} tracks
 * @param {number} sr
 */
function mixTrackSamples(tracks, sr) {
  let max = 0;
  const usable = [];
  for (const t of tracks) {
    if (!t.hasAudio || t.mute) continue;
    usable.push(t);
    max = Math.max(max, t.samples.length);
  }
  if (max === 0) return null;
  const out = new Float32Array(max);
  for (const t of usable) {
    const src = t.samples;
    const vol = t.volume;
    for (let i = 0; i < src.length; i++) out[i] += src[i] * vol;
  }
  void sr;
  return out;
}

export { encodeWav };
