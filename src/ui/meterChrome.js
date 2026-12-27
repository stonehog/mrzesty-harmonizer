/**
 * Beat-guide LEDs, studio step chaser and beat dots follow the song meter.
 * 4/4 keeps the original 16-step markup (beat marks every 4 steps).
 */
import { resolveMeter } from '../audio/meter.js';

export function guideLedsHtml(meter) {
  const m = resolveMeter(meter);
  return Array.from({ length: m.stepsPerBar }, (_, s) => {
    const beat = s % m.stepsPerClick === 0;
    const down = m.strongSteps.includes(s);
    const mid = m.mediumSteps.includes(s);
    return `<span class="mz-guide-led${beat ? ' beat' : ''}${down ? ' down' : ''}${mid ? ' mid' : ''}" data-guide-step="${s}"></span>`;
  }).join('');
}

export function chaserLedsHtml(meter) {
  const m = resolveMeter(meter);
  const compound = m.mediumSteps.length > 0;
  return Array.from({ length: m.stepsPerBar }, (_, s) => {
    const click = s % m.stepsPerClick === 0;
    const accent = m.strongSteps.includes(s) || m.mediumSteps.includes(s);
    // Simple meters mark every click. 6/8 marks each eighth, and beats 1 and 4 stronger.
    const cls = compound ? (accent ? ' downbeat' : click ? ' beat' : '') : click ? ' downbeat' : '';
    return `<span class="step-led${cls}" data-step="${s}" title="Step ${s + 1}"></span>`;
  }).join('');
}

export function beatDotsHtml(meter) {
  const m = resolveMeter(meter);
  return m.beats
    .map((b) => `<span class="dot${b.strong ? ' strong' : ''}" data-beat="${b.n}">${b.n}</span>`)
    .join('');
}

function needsPaint(box, meterId, childCount) {
  return box.dataset.meter !== meterId || box.children.length !== childCount;
}

/** Rebuild strips when the meter changes (3/4 and 6/8 share 12 steps but not the accents). */
export function syncMeterChrome(root, meter, locked = false) {
  if (!root) return;
  const m = resolveMeter(meter);
  root.querySelectorAll('.mz-guide-leds').forEach((box) => {
    box.style.setProperty('--guide-steps', String(m.stepsPerBar));
    if (needsPaint(box, m.id, m.stepsPerBar)) {
      box.dataset.meter = m.id;
      box.innerHTML = guideLedsHtml(m);
    }
  });
  const chaser = root.querySelector('#step-leds');
  if (chaser) {
    chaser.style.setProperty('--guide-steps', String(m.stepsPerBar));
    if (needsPaint(chaser, m.id, m.stepsPerBar)) {
      chaser.dataset.meter = m.id;
      chaser.innerHTML = chaserLedsHtml(m);
    }
  }
  const beats = root.querySelector('#beats');
  if (beats && needsPaint(beats, m.id, m.beats.length)) {
    beats.dataset.meter = m.id;
    beats.innerHTML = beatDotsHtml(m);
  }
  const readout = root.querySelector('#chaser-readout');
  if (readout && !root.querySelector('.step-led.active')) {
    readout.textContent = `STEP 01 / ${String(m.stepsPerBar).padStart(2, '0')}`;
  }
  const guideRead = root.querySelector('#mz-guide-readout');
  if (guideRead && !root.querySelector('#mz-guide .mz-guide-led.active')) {
    guideRead.textContent = `Step 01 / ${String(m.stepsPerBar).padStart(2, '0')}`;
  }
  const guide = root.querySelector('#mz-guide');
  if (guide) guide.setAttribute('aria-label', `Beat guide: ${m.stepsPerBar} steps per bar, ${m.label}`);
  const strip = root.querySelector('.step-chaser-strip');
  if (strip) strip.setAttribute('aria-label', `${m.stepsPerBar}-step groove chaser, ${m.label}`);
  const caption = root.querySelector('.lcd-bars .lcd-caption');
  if (caption) caption.textContent = `BARS (${m.label})`;
  root.querySelectorAll('[data-mz-meter], [data-meter-pill]').forEach((btn) => {
    const id = btn.dataset.mzMeter || btn.dataset.meterPill;
    const on = id === m.id;
    btn.classList.toggle('active', on);
    if (btn.hasAttribute('aria-checked')) btn.setAttribute('aria-checked', on ? 'true' : 'false');
    const own = resolveMeter(id);
    btn.title = locked
      ? `Time signature stays at ${m.label} because you already recorded. Start from Scratch to change it.`
      : own.blurb;
  });
}
