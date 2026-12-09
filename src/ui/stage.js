/**
 * Two-stage flow state for the v0.5 interface.
 *   Stage 1 "capture":    one big Record button.
 *   Stage 2 "experiment": styles, harmonizer, doubler, key, bass octave, export, Studio drawer.
 * Pure reducer so the transitions are unit-testable without a DOM.
 */

export const STAGE_CAPTURE = 'capture';
export const STAGE_EXPERIMENT = 'experiment';

/** Studio Controls pages (v0.5.1). */
export const STUDIO_TABS = [
  { id: 'drums', label: 'Drums' },
  { id: 'bass', label: 'Bass & Chops' },
  { id: 'fx', label: 'Harmonizer & Effects' },
  { id: 'vocals', label: 'Vocals & Mix' },
];

export function initialStageState() {
  return {
    stage: STAGE_CAPTURE,
    capturing: false,
    hasTake: false,
    exportOpen: false,
    studioOpen: false,
    studioTab: STUDIO_TABS[0].id,
  };
}

/**
 * Actions:
 *  RECORD_START                 user began a take (count-in or recording)
 *  RECORD_END   { newTake }     the take finished (newTake=false when it was cancelled)
 *  OPEN_STUDIO                  skip capture ("Open Studio" / "Try Demo")
 *  NEW_TAKE                     back to capture from experiment
 *  START_FRESH                  v0.5.7 Start from Scratch: capture screen, no take
 *  BACK_TO_TAKE                 capture -> experiment when a take already exists
 *  OPEN_EXPORT / CLOSE_EXPORT   export sheet (only in experiment)
 *  TOGGLE_STUDIO                advanced drawer (only in experiment)
 *  STUDIO_TAB   { tab }         switch Studio Controls page (ignored for unknown ids)
 */
export function stageReducer(state, action) {
  switch (action.type) {
    case 'RECORD_START':
      return { ...state, capturing: true };
    case 'RECORD_END': {
      const hasTake = state.hasTake || !!action.newTake;
      if (state.capturing && action.newTake) {
        return { ...state, capturing: false, hasTake, stage: STAGE_EXPERIMENT };
      }
      return { ...state, capturing: false, hasTake };
    }
    case 'OPEN_STUDIO':
      return { ...state, stage: STAGE_EXPERIMENT, capturing: false };
    case 'BACK_TO_TAKE':
      return state.hasTake ? { ...state, stage: STAGE_EXPERIMENT } : state;
    case 'NEW_TAKE':
      return { ...state, stage: STAGE_CAPTURE, capturing: false, exportOpen: false, studioOpen: false };
    case 'START_FRESH':
      return { ...initialStageState(), studioTab: state.studioTab };
    case 'OPEN_EXPORT':
      return state.stage === STAGE_EXPERIMENT ? { ...state, exportOpen: true } : state;
    case 'CLOSE_EXPORT':
      return { ...state, exportOpen: false };
    case 'TOGGLE_STUDIO':
      return state.stage === STAGE_EXPERIMENT ? { ...state, studioOpen: !state.studioOpen } : state;
    case 'STUDIO_TAB':
      return STUDIO_TABS.some((t) => t.id === action.tab) ? { ...state, studioTab: action.tab } : state;
    default:
      return state;
  }
}

/** BPM from tap timestamps (ms). Uses the last 5 taps, ignores gaps > 2s as a restart. */
export function tapTempoBpm(taps) {
  if (!taps || taps.length < 2) return null;
  let run = [taps[taps.length - 1]];
  for (let i = taps.length - 2; i >= 0 && run.length < 5; i--) {
    if (run[0] - taps[i] > 2000) break;
    run.unshift(taps[i]);
  }
  if (run.length < 2) return null;
  const avg = (run[run.length - 1] - run[0]) / (run.length - 1);
  const bpm = Math.round(60000 / avg);
  return Math.max(40, Math.min(200, bpm));
}
