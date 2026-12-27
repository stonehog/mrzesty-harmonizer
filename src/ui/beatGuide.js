/**
 * v0.5.7 recording guide: a copy of the Studio "16-step pocket chaser" under the Record button.
 * It reads the position from the audio clock every animation frame (engine.guidePosition()), so
 * it stays in sync with the click and the beat, and snaps to the right step when the page comes
 * back from the background (rAF pauses while hidden; the audio clock does not).
 */
export function mountBeatGuide({ root, engine }) {
  // The count-in shows a big 4-3-2-1 overlay that covers the page, so the overlay carries a copy
  // of the same strip (#mz-guide-overlay); both are painted together.
  const readout = root.querySelector('#mz-guide-readout');
  const count = root.querySelector('#mz-guide-count');
  const guide = root.querySelector('#mz-guide');
  if (!guide) return null;
  let lastStep = -2;
  let lastPhase = '';
  let lastCount = -1;
  let raf = 0;

  function ledSets() {
    const leds = [...root.querySelectorAll('#mz-guide [data-guide-step]')];
    const overlayGuide = document.querySelector('#mz-guide-overlay');
    const overlayLeds = overlayGuide ? [...overlayGuide.querySelectorAll('[data-guide-step]')] : [];
    return [leds, overlayLeds];
  }

  function paint() {
    const pos = engine.guidePosition ? engine.guidePosition() : { phase: 'idle', step: -1 };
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
            // Restart the downbeat / 6/8 beat-4 pulse even if the same LED stays lit across a wrap.
            void led.offsetWidth;
            led.classList.add('flash');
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
