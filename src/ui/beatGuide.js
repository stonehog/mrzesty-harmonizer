/**
 * v0.5.7 recording guide: a copy of the Studio "16-step pocket chaser" under the Record button.
 * It reads the position from the audio clock every animation frame (engine.guidePosition()), so
 * it stays in sync with the click and the beat, and snaps to the right step when the page comes
 * back from the background (rAF pauses while hidden; the audio clock does not).
 *
 * v0.5.12: full-screen count flash on each beat during count-in and recording, driven by the
 * same audio clock. Flash can be turned off per device; reduced-motion uses a static edge pulse.
 */
import { resolveMeter } from '../audio/meter.js';

export const FLASH_STORAGE_KEY = 'mrzesty.beatFlash';
export const FLASH_DECAY_MS = 90;

/** Default on. `'0'` is the only stored off value. */
export function readFlashEnabled(storage = globalThis.localStorage) {
  try {
    return storage?.getItem(FLASH_STORAGE_KEY) !== '0';
  } catch {
    return true;
  }
}

export function saveFlashEnabled(on, storage = globalThis.localStorage) {
  try {
    storage?.setItem(FLASH_STORAGE_KEY, on ? '1' : '0');
    return true;
  } catch {
    return false;
  }
}

/**
 * Screen-flash kind for a 1-based beat.
 * Beat 1 = downbeat wash; 6/8 beat 4 = secondary accent; other counts = clean secondary flash.
 * @returns {'down' | 'mid' | 'beat' | null}
 */
export function countFlashKind(beat, meterId = '4/4') {
  const n = Number(beat) || 0;
  if (n < 1) return null;
  if (n === 1) return 'down';
  const m = resolveMeter(meterId);
  const step = (n - 1) * m.stepsPerClick;
  if (m.mediumSteps.includes(step) || m.beats.some((b) => b.n === n && b.strong)) return 'mid';
  return 'beat';
}

/** Flash only while counting in or recording, and only when the beat number changes. */
export function shouldCountFlash({ phase, recording, beat, lastBeat, enabled }) {
  if (!enabled) return false;
  if (!(phase === 'countin' || recording)) return false;
  const n = Number(beat) || 0;
  return n >= 1 && n !== lastBeat;
}

function prefersReducedMotion() {
  try {
    return !!globalThis.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
  } catch {
    return false;
  }
}

function cancelAnims(el) {
  try {
    el.getAnimations?.().forEach((a) => a.cancel());
  } catch {
    /* */
  }
}

/**
 * GPU-friendly flash: Web Animations opacity on a fixed overlay (no layout read).
 * Reduced motion: a short static edge highlight instead of a full-screen wash.
 */
export function playCountFlash(el, kind, { reducedMotion = prefersReducedMotion(), decayMs = FLASH_DECAY_MS } = {}) {
  if (!el || !kind) return;
  cancelAnims(el);
  el.classList.remove('mz-flash-down', 'mz-flash-beat', 'mz-flash-mid', 'is-reduced');
  el.dataset.kind = kind;
  if (reducedMotion) {
    el.classList.add('is-reduced', kind === 'down' ? 'mz-flash-down' : kind === 'mid' ? 'mz-flash-mid' : 'mz-flash-beat');
    el.style.opacity = '1';
    const hide = () => {
      el.style.opacity = '0';
    };
    if (typeof el.animate === 'function') {
      const anim = el.animate([{ opacity: 1 }, { opacity: 1 }], { duration: decayMs, easing: 'linear' });
      anim.onfinish = hide;
    } else if (typeof setTimeout === 'function') {
      setTimeout(hide, decayMs);
    } else {
      hide();
    }
    return;
  }
  const cls = kind === 'down' ? 'mz-flash-down' : kind === 'mid' ? 'mz-flash-mid' : 'mz-flash-beat';
  el.classList.add(cls);
  const peak = kind === 'down' ? 0.78 : kind === 'mid' ? 0.5 : 0.34;
  if (typeof el.animate === 'function') {
    el.animate([{ opacity: peak }, { opacity: 0 }], { duration: decayMs, easing: 'ease-out', fill: 'forwards' });
  } else {
    el.style.opacity = String(peak);
    const clear = () => {
      el.style.opacity = '0';
    };
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => requestAnimationFrame(clear));
    else clear();
  }
}

function pulseLed(led) {
  if (!led) return;
  cancelAnims(led);
  led.classList.remove('flash');
  led.classList.add('flash');
  if (prefersReducedMotion() || typeof led.animate !== 'function') return;
  const down = led.classList.contains('down');
  led.animate(
    [
      { transform: down ? 'scaleY(1.16)' : 'scaleY(1.1)', filter: down ? 'brightness(1.55)' : 'brightness(1.35)' },
      { transform: 'scaleY(1)', filter: 'brightness(1)' },
    ],
    { duration: FLASH_DECAY_MS, easing: 'ease-out' },
  );
}

export function mountBeatGuide({ root, engine }) {
  // The count-in shows a big 4-3-2-1 overlay that covers the page, so the overlay carries a copy
  // of the same strip (#mz-guide-overlay); both are painted together.
  const readout = root.querySelector('#mz-guide-readout');
  const count = root.querySelector('#mz-guide-count');
  const guide = root.querySelector('#mz-guide');
  if (!guide) return null;
  const flashEl = root.querySelector('#mz-count-flash') || document.querySelector('#mz-count-flash');
  const flashBtn = root.querySelector('#mz-flash');
  let lastStep = -2;
  let lastPhase = '';
  let lastCount = -1;
  let lastBeat = -1;
  let raf = 0;
  let flashOn = readFlashEnabled();

  function syncFlashBtn() {
    if (!flashBtn) return;
    flashBtn.setAttribute('aria-pressed', flashOn ? 'true' : 'false');
    flashBtn.classList.toggle('is-on', flashOn);
  }
  syncFlashBtn();
  flashBtn?.addEventListener('click', () => {
    flashOn = !flashOn;
    saveFlashEnabled(flashOn);
    syncFlashBtn();
    if (!flashOn && flashEl) {
      cancelAnims(flashEl);
      flashEl.style.opacity = '0';
      flashEl.classList.remove('mz-flash-down', 'mz-flash-beat', 'mz-flash-mid', 'is-reduced');
    }
  });

  function ledSets() {
    const leds = [...root.querySelectorAll('#mz-guide [data-guide-step]')];
    const overlayGuide = document.querySelector('#mz-guide-overlay');
    const overlayLeds = overlayGuide ? [...overlayGuide.querySelectorAll('[data-guide-step]')] : [];
    return [leds, overlayLeds];
  }

  function paint() {
    const pos = engine.guidePosition ? engine.guidePosition() : { phase: 'idle', step: -1, beat: 0 };
    const step = pos.phase === 'idle' ? -1 : pos.step;
    const sets = ledSets();
    const steps = engine.stepsPerBar ? engine.stepsPerBar() : 16;
    const current = step >= 0 ? sets[0][step] : null;
    const missing = step >= 0 && (!current || !current.classList.contains('active'));
    if (step !== lastStep || missing) {
      for (const set of sets) {
        if (lastStep >= 0 && set[lastStep]) {
          set[lastStep].classList.remove('active', 'flash');
        }
        if (step >= 0 && set[step]) {
          const led = set[step];
          led.classList.remove('flash');
          led.classList.add('active');
          if (led.classList.contains('down') || led.classList.contains('mid')) {
            pulseLed(led);
          }
        }
      }
      if (readout) readout.textContent = `Step ${String(Math.max(0, step) + 1).padStart(2, '0')} / ${String(steps).padStart(2, '0')}`;
      lastStep = step;
    }
    if (pos.phase !== lastPhase) {
      guide.dataset.phase = pos.phase;
      const overlayGuide = document.querySelector('#mz-guide-overlay');
      if (overlayGuide) overlayGuide.dataset.phase = pos.phase;
      lastPhase = pos.phase;
    }
    const c = pos.phase === 'countin' ? pos.countIn : 0;
    if (c !== lastCount) {
      if (count) count.textContent = c ? String(c) : '';
      lastCount = c;
    }

    const live = pos.phase === 'countin' || !!engine.recording;
    const beat = live ? pos.beat : 0;
    if (shouldCountFlash({ phase: pos.phase, recording: engine.recording, beat, lastBeat, enabled: flashOn })) {
      playCountFlash(flashEl, countFlashKind(beat, engine.timeSignature || '4/4'));
    }
    lastBeat = live ? beat : -1;
  }

  function loop() {
    raf = 0;
    paint();
    if (engine.playing || engine.countingIn || engine.recording) raf = requestAnimationFrame(loop);
  }

  function kick() {
    if (!raf) raf = requestAnimationFrame(loop);
    paint();
  }

  // Coming back from the background: repaint from the audio clock right away and restart the
  // frame loop (a suspended page can drop its pending animation frame).
  document.addEventListener('visibilitychange', kick);
  window.addEventListener('focus', kick);
  window.addEventListener('pageshow', kick);
  // Safety net: while anything is running, check ~10×/s that the lit LED matches the audio
  // clock and fix it if a frame was skipped, so the guide can never stay stale.
  setInterval(() => {
    if (!(engine.playing || engine.countingIn || engine.recording)) return;
    const pos = engine.guidePosition ? engine.guidePosition() : null;
    const want = pos && pos.phase !== 'idle' ? pos.step : -1;
    if (want !== lastStep || !raf) kick();
  }, 100);
  return { kick, paint };
}
