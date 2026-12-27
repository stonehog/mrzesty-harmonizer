/**
 * v0.5.6 inline help: a small "i" button next to each control. Tap (or click / Enter) opens a
 * one-or-two-sentence popover saying what the control does and when to use it. Plain words,
 * no music jargon without a translation. The full Help page is still there for the long version.
 */

/** Tip text by id. Keep each to 1–2 short sentences: what it does, then when to use it. */
export const TIPS = {
  // ---- Stage 1: capture
  record: ['Record', 'Tap the red button and sing, hum or rap. It records one short loop, then takes you to the fun part.'],
  countin: ['Count-in', 'Plays one bar of clicks counted down to 1 (4-3-2-1 in 4/4; 3-2-1, 2-1 or six eighths in the other meters), and the last click is louder. Leave it on unless you want to start right away.'],
  beatGuide: ['Beat guide', 'Shows where the beat is: the light moves across the steps in one bar (16 in 4/4) and the taller marks are the beats. Watch it during the count-in and while you record to stay in time.'],
  beatFlash: ['Flash', 'Washes the screen on every beat while you count in and record, brightest on beat 1. Turn it off in a dark room; the Beat Guide lights still move.'],
  loopLength: ['Loop length', 'How long each take and the loop are: 2 bars is a short idea, 4 bars is the usual length. Pick it before you record; with a take already recorded it stays as it was.'],
  timeSignature: ['Time signature', 'Groups the beats: 4/4 (default), 3/4 waltz, 6/8 two big beats, or 2/4 march, and the count-in, click and band follow it. Pick it before you record; a finished take keeps it until Start from Scratch.'],
  clickVolume: ['Click volume', 'How loud the count-in and metronome clicks are. Try Loud if the click is hard to hear; the last count-in click (“1”) is always accented.'],
  bpm: ['BPM (tempo)', 'How fast the beat is, in beats per minute. 70–90 is chill, 90–110 is a normal groove, 120+ is fast.'],
  tap: ['Tap tempo', 'Tap this button in time with the song in your head and the tempo follows your taps. Do it before you record.'],
  demo: ['Try Demo', 'Jumps straight to the styles with a beat playing so you can hear what MrZesty does before you sing.'],
  openStudio: ['Open Studio', 'Skips recording and opens all the controls. Handy if you just want to play with beats or the Beat Pad.'],

  // ---- Stage 2: experiment
  play: ['Play / Pause', 'Starts or pauses the loop: your voice plus the band.'],
  loop: ['Loop', 'Shows how long your loop is. It repeats until you press Pause.'],
  newTake: ['New Take (record again)', 'Goes back to the Record screen without deleting anything. When you record again into the same lane, the new take replaces that lane’s old one; the band and your other lanes keep playing.'],
  redo: ['Redo last take', 'Deletes only your most recent recording and goes back to Record so you can sing it again. Your other recordings, the band and your settings stay.'],
  startScratch: ['Start from Scratch', 'Throws away all your recordings and puts every setting back to how the app opens, after asking you to confirm. Saved Beat Pad beats are kept.'],
  style: ['Pick a style', 'Each button is a different band: drums, bass and keys. Tap one while it plays to hear your voice in that style.'],
  newBeats: ['New beats', 'Twelve newer styles: trap, drill, phonk, boom bap, lo-fi, reggaeton, afrobeats, house, Jersey club, G-funk, downtempo and emo indie.'],
  indianStyles: ['Indian styles', 'Bhangra (dhol chaal and tanpura drone, 102), Raga Groove (tabla and tanpura, 88) and Qawwali (dholak, claps, harmonium and tanpura drone, 108).'],
  myBeat: ['My Beat', 'Plays the beat you made on the Beat Pad under your voice, with the bass and keys of the last style you picked.'],
  harmonizer: ['Harmonizer', 'Adds computer backup singers that sing along with you in harmony. Turn it on when your take sounds a bit thin.'],
  voicing: ['Harmony flavour', 'Picks how the backup voices sound: Bright is happy, Moody is sad, Soulful is smooth, Open is big and plain.'],
  doubler: ['Doubler', 'Copies your voice slightly off so it sounds like you sang it twice, the way studio vocals often are.'],
  beatSync: ['Beat Sync', 'Fits your take to the band’s beat and tempo. It places your take from the count-in, so it never guesses when you started singing.'],
  autoAlign: ['Auto-align vocal', 'Off, your take sits exactly where you sang it against the count-in, so a late start stays late. On, it nudges the take up to 75 ms so your first strong word lands on the nearest step, trimming nothing (Undo reverts).'],
  syncCheck: ['Sync check', 'Bluetooth headphones play sound a moment late, and their mic is late too, so a take can land off the beat even when you sing in time. After a 4-3-2-1 count-in it measures that delay; re-run it when you change headphones.'],
  vocalTiming: ['Vocal timing', 'Slide your take earlier or later in 5 ms steps, up to 300 ms, and hear it right away while it loops. Nothing is cut, and Reset puts it back exactly as recorded.'],
  syncModes: ['Match Voice / Lock to Beat', 'Match Voice moves the band to your speed. Lock to Beat keeps the band’s speed and gently squeezes your take to fit.'],
  keySync: ['Voice Key Sync', 'Listens to the notes you sang and makes the band play in the same key and tuning, so it doesn’t clash. Leave it on.'],
  key: ['Key', 'The musical home note the band plays in. Only change it if the band sounds off with your voice; it turns Voice Key Sync off.'],
  bassOctave: ['Bass octave', 'Moves the bass lower (rumbly) or higher (clearer). Try Low on phone speakers if the bass is too boomy.'],
  feel: ['Feel', 'Half makes the beat feel slower and heavier, Double makes it feel twice as busy. The tempo and your voice don’t change.'],
  groove: ['New Groove', 'Gives the band a new bassline and keys part in the same style. Keep tapping until you like one.'],
  autoLick: ['Auto Lick', 'Adds little instrument answers in the gaps where you aren’t singing, like a guitarist replying to you.'],
  export: ['Export', 'Makes an audio file of your loop to post under a TikTok, Reel or Story. Pick 15, 30 or 60 seconds.'],
  studio: ['Studio Controls', 'Every detailed control: drum and bass styles, volumes, effects and the 3 vocal lanes. You don’t need these to have fun.'],

  // ---- Beat Pad
  beatPad: ['Beat Pad', 'Make your own drum beat: light up squares and it plays them in a loop. Then tap “Use as my beat” to sing over it.'],
  padGrid: ['The grid', 'Each row is a drum and each square is a 16th of a bar (4 squares = 1 beat). Tap a square to turn that hit on or off.'],
  padKit: ['Kit', 'Changes the drum sounds: 808 (trap), Boom Bap (old-school hip-hop), House (dance) or Live Kit (a real drummer).'],
  padBpm: ['Pad tempo', 'How fast your beat plays. When you use it as your beat, the band follows this tempo unless your take is locked.'],
  padSwing: ['Swing', 'Makes the beat bounce a little instead of sounding robotic. Good for boom bap and lo-fi.'],
  padLive: ['Live pads', 'Tap these big pads to play drums with your fingers. Turn on “Record taps” and your taps are written into the grid while it plays.'],
  padRecord: ['Record taps', 'While the beat plays, every live-pad tap is snapped to the nearest square and added to the grid.'],
  padPresets: ['Starters', 'Ready-made beats to start from. Pick one, then change squares to make it yours.'],
  padUse: ['Use as my beat', 'Puts your pad beat under your voice instead of a style’s drums. It works with Beat Sync and Export like any style.'],
  padBand: ['With band', 'On: your drums plus the bass and keys of the last style. Off: just your drums.'],
  padSave: ['Save / load', 'Saves your beat in this browser so you can load it next time. Saved beats stay on this device only.'],
  padClear: ['Clear', 'Empties the grid so you can start from scratch.'],

  // ---- Studio Controls cards
  tempoSwing: ['Tempo & swing', 'Speed of the band, how many bars loop, and swing (a bouncy, laid-back feel).'],
  density: ['Density', 'How much the band plays: Sparse is a few hits, Normal is the usual, Dense is busy with fills.'],
  drumKit: ['Drum kit', 'Use a different style’s drums under the current bass, or turn drums off. Numbers match the style list.'],
  grooveLick: ['Groove & lick', 'New basslines and keys parts, and the Auto Lick answers in your gaps.'],
  chopsKeys: ['Chops & keys', 'The chord instrument: piano, Rhodes, guitar, organ, synth or vibes. Auto picks the style’s usual one.'],
  bass: ['Bass', 'The bass part: which style’s bassline, the key, how low it is and what instrument plays it.'],
  fx: ['Harmonizer & effects', 'Backup harmony voices, doubling and space effects. They are added on top; your original take is never changed.'],
  recordTake: ['Record a take', 'Records into the armed vocal lane. Auto loop repeats it; the metronome clicks while you record.'],
  vocalSync: ['Vocal timing', 'Fine-tune Beat Sync. Nudge moves your voice earlier or later by a few milliseconds; Re-align tries again.'],
  vox: ['Vox lanes', 'Three vocal lanes, like three tracks. Arm one to record into it; use the faders to balance them.'],
  mix: ['Mix & session', 'Overall volume, saving your idea in this browser, and exporting a full WAV.'],
  uxMode: ['Simple / Musician', 'Simple keeps Record, Play, one Style button, Mix, New Groove, Feel and Density. Musician shows every control, including Studio.'],
  styleCycle: ['Style', 'Shows the current band. Tap to try the next style, or flip to Musician to see every style at once.'],
  bandMix: ['Mix', 'Vocals start in front of the band. Slide these to turn the band down or bring your voice up without opening Studio.'],

  // ---- Export sheet
  exportLength: ['Length', 'How long the exported file is. Your loop repeats to fill it.'],
  credit: ['Credit', 'A line you can paste in your post to credit MrZesty. Optional, but appreciated.'],
};

/** Inline "i" button for a tip id. Never put this inside another <button>. */
export function tip(id) {
  const t = TIPS[id];
  if (!t) return '';
  return `<button type="button" class="mz-tipbtn" data-tip="${id}" aria-label="What is ${escapeAttr(t[0])}?" aria-expanded="false" aria-controls="mz-tip-pop">i</button>`;
}

function escapeAttr(s) {
  return String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
}

/** Ids of every tip button in an HTML string (for tests). */
export function tipIdsIn(html) {
  return [...String(html).matchAll(/data-tip="([^"]+)"/g)].map((m) => m[1]);
}

/**
 * Wire the shared popover: one at a time; tap again, tap outside, Escape, scroll or resize closes.
 * @param {HTMLElement} root
 */
export function mountTips(root, doc = document) {
  let pop = doc.getElementById('mz-tip-pop');
  if (!pop) {
    pop = doc.createElement('div');
    pop.id = 'mz-tip-pop';
    pop.className = 'mz-tip-pop hidden';
    pop.setAttribute('role', 'tooltip');
    pop.innerHTML = '<strong class="mz-tip-title"></strong><p class="mz-tip-text"></p>';
    (root.querySelector('#mz') || root).appendChild(pop);
  }
  let openBtn = null;

  function close() {
    if (!openBtn) return;
    openBtn.setAttribute('aria-expanded', 'false');
    openBtn.classList.remove('open');
    openBtn = null;
    pop.classList.add('hidden');
  }

  function place(btn) {
    const r = btn.getBoundingClientRect();
    const vw = doc.documentElement.clientWidth || window.innerWidth;
    const vh = doc.documentElement.clientHeight || window.innerHeight;
    const w = Math.min(300, vw - 24);
    pop.style.width = w + 'px';
    let left = r.left + r.width / 2 - w / 2;
    left = Math.max(12, Math.min(vw - w - 12, left));
    pop.style.left = left + 'px';
    const h = pop.offsetHeight;
    const below = r.bottom + 8;
    const top = below + h > vh - 8 && r.top - h - 8 > 8 ? r.top - h - 8 : below;
    pop.style.top = top + 'px';
    pop.dataset.side = top < r.top ? 'above' : 'below';
  }

  function open(btn) {
    const t = TIPS[btn.dataset.tip];
    if (!t) return;
    close();
    pop.querySelector('.mz-tip-title').textContent = t[0];
    pop.querySelector('.mz-tip-text').textContent = t[1];
    pop.classList.remove('hidden');
    openBtn = btn;
    btn.setAttribute('aria-expanded', 'true');
    btn.classList.add('open');
    place(btn);
  }

  // Capture phase so a tip inside a <label> or a clickable row never toggles that control.
  root.addEventListener(
    'click',
    (e) => {
      const btn = e.target.closest?.('[data-tip]');
      if (btn) {
        e.preventDefault();
        e.stopPropagation();
        if (openBtn === btn) close();
        else open(btn);
        return;
      }
      if (openBtn && !pop.contains(e.target)) close();
    },
    true,
  );
  doc.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && openBtn) {
      const b = openBtn;
      close();
      b.focus();
    }
  });
  window.addEventListener('resize', close);
  doc.addEventListener('scroll', () => openBtn && place(openBtn), true);
  return { open, close, isOpen: () => !!openBtn };
}
