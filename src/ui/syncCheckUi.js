/**
 * v0.5.9 Sync check sheet + Bluetooth nudge + Vocal timing slider (Stage 2).
 * The measuring lives in audio/syncCheck.js and the maths in audio/syncCal.js.
 */
import { SyncCheckSession } from '../audio/syncCheck.js';
import { SYNC_CLICKS, SYNC_WARMUP } from '../audio/syncCal.js';

const PROMPTS = {
  sing: 'Sing “ta” on every bright click',
  tap: 'Tap the button on every bright click',
  listen: 'Stay quiet — the mic is listening to the clicks',
};
/** Big words shown once the measured clicks begin. */
const GO = { sing: 'Sing “ta” now', tap: 'Tap now', listen: 'Listening…' };

/** Plain-words description of a round trip. */
export function describeDelay(ms) {
  if (!(ms > 0)) return 'almost no delay';
  if (ms < 40) return 'about ' + ms + ' ms (small)';
  if (ms < 120) return 'about ' + ms + ' ms';
  return 'about ' + ms + ' ms (Bluetooth-sized)';
}

export function mountSyncCheck({ root, engine, onChange }) {
  const $ = (s) => root.querySelector(s);
  const el = {
    sheet: $('#mz-sync-sheet'),
    close: $('#mz-sync-close'),
    lead: $('#mz-sync-lead'),
    pick: $('#mz-sync-pick'),
    route: $('#mz-sync-route'),
    live: $('#mz-sync-live'),
    count: $('#mz-sync-count'),
    bignum: $('#mz-sync-bignum'),
    dots: $('#mz-sync-dots'),
    tap: $('#mz-sync-tap'),
    result: $('#mz-sync-result'),
    start: $('#mz-sync-start'),
    apply: $('#mz-sync-apply'),
    skip: $('#mz-sync-skip'),
    clear: $('#mz-sync-clear'),
    status: $('#mz-sync-status'),
    nudge: $('#mz-sync-nudge'),
    nudgeText: $('#mz-sync-nudge-text'),
    nudgeRun: $('#mz-sync-nudge-run'),
    nudgeOff: $('#mz-sync-nudge-off'),
    calReadout: $('#mz-sync-cal-readout'),
    runBtn: $('#mz-sync-run'),
    openBtn: $('#mz-sync-open'),
  };
  if (!el.sheet) return { open() {}, offer: async () => 'skip', refresh() {} };

  let mode = 'sing';
  let session = null;
  let timer = 0;
  let resolveOffer = null;
  let offerMode = false;
  let pendingResult = null;
  let current = 'pick';

  const show = (node, on) => node?.classList.toggle('hidden', !on);

  function routeText() {
    const r = engine.route;
    const name = [r.outputLabel, r.inputLabel].filter(Boolean).join(' + ');
    const cal = engine.calibration();
    const bits = [];
    bits.push(name ? 'Using: ' + name + (r.bluetooth ? ' (Bluetooth)' : '') + '.' : 'Headphones or speakers: your browser doesn’t say which, so one saved value is used.');
    if (cal) bits.push('Saved: ' + describeDelay(cal.roundTripMs) + '.');
    bits.push('Run this again whenever you change headphones.');
    return bits.join(' ');
  }

  function setMode(m) {
    mode = m;
    root.querySelectorAll('[data-mz-syncmode]').forEach((b) => {
      const on = b.dataset.mzSyncmode === m;
      b.classList.toggle('active', on);
      b.setAttribute('aria-checked', on ? 'true' : 'false');
    });
  }

  function view(name) {
    current = name;
    show(el.pick, name === 'pick');
    show(el.live, name === 'live');
    show(el.result, name === 'result');
    show(el.start, name === 'pick' || name === 'result');
    show(el.skip, offerMode && name === 'pick');
    show(el.clear, name === 'pick' && !!engine.calibration());
    if (name !== 'result') show(el.apply, false);
    el.start.textContent = name === 'result' ? 'Run it again' : 'Start Sync check';
    el.start.disabled = false;
  }

  function open({ offer = false } = {}) {
    offerMode = offer;
    pendingResult = null;
    el.status.textContent = '';
    el.route.textContent = routeText();
    view('pick');
    el.sheet.classList.remove('hidden');
    document.body.classList.add('mz-sheet-open');
    // Names of headphones appear once the mic has been allowed; refresh quietly.
    engine.refreshRoute().then(() => {
      el.route.textContent = routeText();
    }).catch(() => {});
  }

  function close(reason = 'closed') {
    stopSession();
    el.sheet.classList.add('hidden');
    document.body.classList.remove('mz-sheet-open');
    const r = resolveOffer;
    resolveOffer = null;
    offerMode = false;
    if (r) r(reason);
    refresh();
  }

  /** First-record offer: resolves 'skip' (carry on recording) or 'closed' (stay on the Record screen). */
  function offer() {
    return new Promise((resolve) => {
      resolveOffer = resolve;
      open({ offer: true });
    });
  }

  function stopSession() {
    clearInterval(timer);
    timer = 0;
    if (session) session.cancel();
    session = null;
  }


  function buildDots() {
    if (!el.dots) return;
    el.dots.innerHTML = '';
    for (let i = 0; i < SYNC_CLICKS; i++) {
      const d = document.createElement('span');
      d.className = 'mz-sync-dot' + (i < SYNC_WARMUP ? ' warm' : '');
      el.dots.appendChild(d);
    }
  }

  let lastBig = '';
  /** Draw the count-in number / go words and the progress dots for the current heard moment. */
  function renderLive(d) {
    const phase = d?.phase || 'ready';
    let big;
    let cls = '';
    let sub;
    if (phase === 'countin') {
      big = String(d.countNumber);
      sub = 'Count-in: wait for the bright clicks';
    } else if (phase === 'go' || phase === 'done') {
      big = GO[mode];
      cls = 'go';
      sub =
        'Measured click ' + Math.max(1, d.measuredHeard) + ' of ' + SYNC_CLICKS +
        (d.measuredHeard <= SYNC_WARMUP ? ' · first 2 are practice' : '');
    } else {
      big = 'Get ready';
      cls = 'ready';
      sub = 'A 4-3-2-1 count-in comes first (lower clicks). Then ' + PROMPTS[mode].replace(/^./, (c) => c.toLowerCase()) + '.';
    }
    if (el.bignum && big !== lastBig) {
      el.bignum.textContent = big;
      el.bignum.className = 'mz-sync-bignum' + (cls ? ' ' + cls : '');
      if (phase === 'countin') {
        el.bignum.classList.remove('tick');
        void el.bignum.offsetWidth;
        el.bignum.classList.add('tick');
      }
      lastBig = big;
    }
    if (el.count && el.count.textContent !== sub) el.count.textContent = sub;
    if (el.dots) {
      const filled = d && (phase === 'go' || phase === 'done') ? d.measuredHeard : 0;
      [...el.dots.children].forEach((dot, i) => dot.classList.toggle('on', i < filled));
      el.dots.setAttribute('aria-label', filled + ' of ' + SYNC_CLICKS + ' measured clicks');
    }
  }

  function takesToRefit() {
    const total = Math.round(engine.latencyComp().totalSec * 1000);
    return engine.tracks.filter((t) => t.hasAudio && Number.isFinite(t.compMs) && Math.abs(total - t.compMs) >= 10).length;
  }

  function showResult(res) {
    pendingResult = res;
    view('result');
    const cal = res.cal;
    let html;
    if (res.ok && cal) {
      engine.setCalibration(res.offsetMs, res.mode, res.spreadMs);
      const where = engine.route.outputLabel || engine.route.inputLabel;
      html =
        '<strong>Done.</strong> Your setup adds ' + describeDelay(cal.roundTripMs) +
        '. I’ll allow for that when placing your takes.<br><small>Steady to within ±' + Math.round(res.spreadMs) + ' ms · used ' + res.kept + ' of ' + (res.kept + res.rejected) + ' answers' +
        (where ? ' · saved for ' + where : ' · saved for this browser') + '</small>';
      show(el.apply, takesToRefit() > 0);
    } else if (res.reason === 'too-few') {
      html = '<strong>I only caught ' + (res.kept || 0) + ' answers.</strong> I need at least 4. ' +
        (res.mode === 'tap' ? 'Tap on each click you hear.' : res.mode === 'sing' ? 'Sing a clear, loud “ta” on each click, or try Tap the screen.' : 'Turn the volume up a little so the mic can hear the clicks.');
    } else {
      html = '<strong>That was a bit uneven</strong> (±' + Math.round(res.spreadMs) + ' ms), so I didn’t save it. Try again, answering each click as steadily as you can. ' +
        '<button type="button" class="mz-link" id="mz-sync-keep">Use ' + res.offsetMs + ' ms anyway</button>';
    }
    el.result.innerHTML = html;
    el.sheet.querySelector('#mz-sync-keep')?.addEventListener('click', () => {
      engine.setCalibration(res.offsetMs, res.mode, res.spreadMs);
      el.result.innerHTML = '<strong>Saved</strong> ' + res.offsetMs + ' ms.';
      show(el.apply, takesToRefit() > 0);
      onChange?.();
    });
    onChange?.();
  }

  async function start() {
    // From a result, "Run it again" first lets you pick how (sing / tap / speakers) again.
    if (current === 'result') {
      view('pick');
      el.status.textContent = '';
      return;
    }
    if (engine.recording || engine.countingIn) {
      el.status.textContent = 'Finish or cancel your recording first, then run the Sync check.';
      return;
    }
    if (engine.playing) engine.stop();
    el.status.textContent = '';
    view('live');
    show(el.tap, mode === 'tap');
    el.count.textContent = 'Get ready… ' + PROMPTS[mode];
    session = new SyncCheckSession(engine, mode);
    buildDots();
    lastBig = '';
    renderLive(null);
    timer = setInterval(() => {
      const sess = session;
      if (!sess) return;
      renderLive(sess.display(engine.syncVisualDelaySec().sec));
    }, 30);
    try {
      const res = await session.run();
      clearInterval(timer);
      timer = 0;
      const was = session;
      session = null;
      if (res.cancelled || was?.cancelled) return;
      showResult(res);
    } catch (err) {
      clearInterval(timer);
      timer = 0;
      session = null;
      view('pick');
      el.status.textContent = /denied|NotAllowed|Permission/i.test(String(err?.name || err?.message))
        ? 'The mic is blocked. Allow it in your browser, or use “Tap the screen”.'
        : err?.message || String(err);
    }
  }

  // ---- events
  root.querySelectorAll('[data-mz-syncmode]').forEach((b) => b.addEventListener('click', () => setMode(b.dataset.mzSyncmode)));
  el.start.addEventListener('click', start);
  el.close.addEventListener('click', () => close('closed'));
  el.sheet.addEventListener('click', (e) => {
    if (e.target === el.sheet) close('closed');
  });
  el.skip.addEventListener('click', () => {
    engine.skipSyncOffer();
    close('skip');
  });
  el.clear.addEventListener('click', () => {
    engine.clearCalibration();
    el.route.textContent = routeText();
    view('pick');
    el.status.textContent = 'Back to your browser’s own value.';
    onChange?.();
  });
  el.apply.addEventListener('click', () => {
    const n = engine.refitTakesToCalibration();
    el.status.textContent = n ? 'Moved ' + n + (n === 1 ? ' take' : ' takes') + '. You can fine-tune with Vocal timing.' : 'Nothing to move.';
    show(el.apply, false);
    onChange?.();
  });
  const tapHandler = (e) => {
    if (!session) return;
    e.preventDefault();
    session.tap(e.timeStamp);
    el.tap.classList.add('hit');
    setTimeout(() => el.tap.classList.remove('hit'), 90);
  };
  el.tap.addEventListener('pointerdown', tapHandler);
  el.tap.addEventListener('keydown', (e) => {
    if (e.key === ' ' || e.key === 'Enter') tapHandler(e);
  });
  el.sheet.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') close('closed');
  });
  const openFromUi = () => open();
  el.openBtn?.addEventListener('click', openFromUi);
  el.runBtn?.addEventListener('click', openFromUi);
  el.nudgeRun?.addEventListener('click', openFromUi);
  el.nudgeOff?.addEventListener('click', () => {
    engine.dismissSyncNudge();
    refresh();
  });

  /** Update the Stage 1 nudge and the Stage 2 readout. */
  function refresh() {
    const cal = engine.calibration();
    const n = engine.syncNudge();
    if (el.nudge) {
      show(el.nudge, !!n);
      if (n) el.nudgeText.textContent = n.text;
    }
    if (el.calReadout) {
      el.calReadout.textContent = cal
        ? 'Measured ' + describeDelay(cal.roundTripMs) + (engine.route.outputLabel ? ' · ' + engine.route.outputLabel : '') + '. Re-run when you change headphones.'
        : n
          ? 'Recommended: ' + (n.reason === 'bluetooth' ? 'your headphones look like Bluetooth.' : 'this browser can’t report your headphone delay.')
          : 'Not run yet. Fixes off-beat takes on Bluetooth headphones.';
    }
    if (el.runBtn) el.runBtn.textContent = cal ? 'Re-run' : 'Run';
  }

  return { open, offer, refresh, close };
}
