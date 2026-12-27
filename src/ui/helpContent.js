/**
 * Plain-language walkthrough used by the in-app Help sheet and HOW-TO-USE.md (v0.5.7).
 * Written so a non-technical person can follow it, one step at a time.
 */

export const HELP_TITLE = 'How to use MrZesty';

export const HELP_INTRO =
  'MrZesty is a small music sketchpad that runs in your web browser. Sing a short idea, try it with different band styles, add harmonies, and save a backing track for TikTok or Instagram. You do not need to install anything or make an account. Quick help is built in: tap the small “i” next to any button or setting for a one-line explanation of what it does and when to use it. This page is the long version.';

export const SUPPORT_URL = 'https://www.venmo.com/u/stonehog';

export const HELP_STEPS = [
  {
    group: 'Step 1 · Capture',
    title: '1. Tap Record',
    body: 'When MrZesty opens you see one big red Record button. Tap it and sing or hum. There is nothing to turn on first: the sound switches on by itself the moment you tap. The first time, your browser asks to use the microphone (the mic on your computer, phone, or headset). Choose Allow. If you chose Block by accident, look for a small microphone icon in the address bar and switch it to Allow, then try again. Right under the Record button is the Beat guide: a row of lights, one per 16th note of a bar (16 in 4/4, fewer in 3/4, 6/8 and 2/4), with taller marks on the beats. The light moves with the click and the beat during the count-in (a copy also appears under the big 4-3-2-1 count-in numbers) and while you record, so you have something to watch and sing to. The screen also flashes on each count (brightest on beat 1); the Flash button turns that off. It reads the audio clock, so if you switch tabs and come back it shows the right step straight away.',
  },
  {
    group: 'Step 1 · Capture',
    title: '2. Count-in, tempo and Try Demo',
    body: 'Count-in is on by default. You hear one bar of clicks counted down to 1 (four clicks, 4-3-2-1, in 4/4) so you can start singing on the first beat; tap the Count-in chip to turn it off. Time signature, next to Loop, is 4/4 unless you pick 3/4, 6/8 or 2/4. That choice sets the count-in, the click, the length of a bar and the band’s groove. 6/8 counts six eighths (6-5-4-3-2-1) with accents on 1 and 4. Pick it before you record; once you have a take it stays until you use Start from Scratch. BPM means beats per minute, how fast the beat is. Tap the Tap button along with a song you have in mind to set it, before your first take. The take is one short loop. It stops by itself when the loop is full, or tap the button again to stop sooner. Want to hear the styles first? Tap Try Demo to jump ahead without recording, or Open Studio to go straight to all the controls. Theme: the button in the top-right corner cycles Auto → Light → Dark. Auto follows your device’s light or dark setting, and your choice is remembered in this browser. Loop length: next to BPM, choose 2 bars or 4 bars (4 is the default, the same as before). It sets how long each take and the loop are, for every style including My Beat from the Beat Pad. Pick it before you record; once you have a take it stays as it was until you use Start from Scratch. Click: Soft, Normal or Loud sets how loud the count-in and metronome clicks are (Normal is louder than before), and the last count-in click (“1”) is always accented: higher and a little louder.',
  },
  {
    group: 'Step 2 · Experiment',
    title: '3. Pick a style',
    body: 'As soon as your take ends, the Experiment screen opens and your loop plays. Simple mode (the default on a small phone) keeps Record, Play, one Style button, Mix, New Groove and Feel: tap Style to hear the next band, tap New Groove for a new bassline and chops, and pick Half, Normal or Double. Musician mode shows every style pad. Under Pick a style, tap any style. The eight MrZesty originals are Trip-Hop, Noir Rap, Techno, Alt-Rock, Acid Jazz, Brown Sound, Art-Funk and Ska. Under New beats there are twelve more: Trap (140 BPM), Drill (142), Phonk (130), Boom Bap (90), Lo-Fi (78), Reggaeton (95), Afrobeats (106), House (124), Jersey Club (140), G-Funk (94), Downtempo (92) and Emo Indie (86). Under Indian styles there are three more: Bhangra (102) with dhol, clap, tumbi and a light tanpura drone; Raga Groove (88) with tabla, tanpura and sitar; and Qawwali (108) with dholak, group claps, harmonium and a warm tanpura drone. Trip-Hop, Acid Jazz and Downtempo now drop in a short record scratch now and then, at the end of the loop on some grooves. Each one is a ready-made band with drums, bass and chords, and you hear your voice with it right away. My Beat, at the end, plays the beat you made on the Beat Pad (see step 9). Use Play or Pause at the top. New Take takes you back to the Record screen if you want to sing it again.',
  },
  {
    group: 'Step 2 · Experiment',
    title: '4. New Take, Redo last take and Start from Scratch',
    body: 'New Take goes back to the Record screen but does not delete anything: your recordings, the band and your settings stay, and the loop plays again while you record, so you hear them. The next recording goes into the armed vocal lane (Vox 1 unless you armed another in Studio Controls → Vocals & Mix). If that lane already has a recording, the new take replaces it when it finishes, and while you sing the old take in that lane is silenced so you do not hear yourself twice. To add a new layer on top instead, open Studio Controls → Vocals & Mix and tap Arm on an empty lane (there are three: Vox 1, 2 and 3). The Record screen tells you which lane the next recording goes into. New Take and Redo last take sit side by side on one row. Redo last take deletes only your most recent recording and goes back to Record so you can sing it again; your other recordings stay. Start from Scratch (the red-outlined button, now at the top beside Play) asks you to confirm, then throws away all recordings and puts every setting back to how the app opens. Saved Beat Pad beats are kept.',
  },
  {
    group: 'Step 2 · Experiment',
    title: '5. Harmonizer and Doubler',
    body: 'Both are added after you record, so your original take is never changed. Turn on Harmonizer to add extra voices that sing along with you, then choose a voicing: Bright (major 3rd and 5th), Moody (minor 3rd and 5th), Soulful (3rd and 6th), or Open (4th and 5th). Turn on Doubler to add a slightly different second copy of your voice, which sounds thicker, like a studio double. You can use either one or both.',
  },
  {
    group: 'Step 2 · Experiment',
    title: '6. Beat Sync (lines your voice up with the beat)',

    body: 'Did you start a little late, or sing a bit faster or slower than the band? Beat Sync fixes it for you, and it is on by itself after every first take. It listens for the words you actually sing (breaths, mic bumps and the quiet bit after you tap Stop are ignored), works out your tempo from where every strong word lands, and puts your first strong beat right on beat 1. If you start with a pickup, like “and-a” before the first big word, that pickup plays just before beat 1, the way it would in a real song. If you sang along to the count-in, the click or the band (the usual way), Beat Sync does not guess where you started. Your take is placed from the count-in: the very start of your take is the first beat you saw on the chaser, with only the fixed delay of your headphones and mic corrected. If you waited and started singing late, the silence before your first word stays silence, and a word sung right on or a hair before beat 1 is kept, never cut (the readout shows something like Locked to your click · 100 BPM · grid-locked). Match Voice is the choice that listens for your first word and moves it to beat 1, so use Lock to Beat when you want your take exactly where you sang it. Then pick how it should fit: Match Voice changes the band to your speed (the readout shows something like Synced · 96 BPM), and Lock to Beat keeps the band at its speed and gently squeezes or stretches your take to fit, without making your voice higher or lower. With Lock to Beat on, changing the style or BPM re-fits your take automatically. Tap Beat Sync off to hear your original take exactly as you sang it; nothing is ever lost. Auto-align vocal, just below Beat Sync, is off by default. Turn it on and, if your first strong word is a little off a beat step, the take is nudged up to 75 ms (never more than half a step) so that word lands on the nearest step. The readout tells you how far it moved (for example Moved +34 ms to the nearest step), nothing is trimmed, and Undo (or turning it off) puts the take back exactly where you sang it. Your choice is remembered in this browser. Sync check (in the menu at the top, and under Your voice) fixes takes that sound off-beat on Bluetooth headphones or AirPods. They play sound a moment late, and their mic is late too, and a browser can’t always tell the app by how much. The check starts with a 4-3-2-1 count-in (lower clicks, not measured), then plays ten bright clicks and you sing “ta” on each one (or tap the screen, or let the mic listen to your speakers). It finds the typical delay, ignoring any answers that were far off, and then places your takes by that measured delay. It is saved in this browser for the headphones you used; run it again when you change headphones. The app offers it the first time you record, and shows a gentle reminder if your headphones look like Bluetooth. Vocal timing, also under Your voice, slides a take earlier or later in 5 ms steps (up to 300 ms) while it loops, so you can hear the change right away; Reset puts it back exactly as recorded, and nothing is ever cut. Auto-align vocal works after your Sync check, so it nudges from the corrected position. Voice Key Sync, just below it, listens to the notes you sang and puts the band in your key (the readout shows something like Key Synced · D or Key Synced · A minor). For fine-tuning, open Studio Controls, go to Vocals & Mix, and use Vocal timing & sync: the Timing nudge slider moves your voice up to 100 ms earlier or later, and Re-align starts the detection over.',
  },
  {
    group: 'Step 2 · Experiment',
    title: '6b. Mix the band and your voice',
    body: 'On The band card, four sliders set Vocals, Drums, Bass and Chops. Vocals start louder than the band. Move them while the loop plays; Studio Controls faders stay in sync. Simple mode keeps these sliders, plus New Groove, Feel and Density, and hides Key, Bass octave and Auto Lick until you switch to Musician.',
  },
  {
    group: 'Step 2 · Experiment',
    title: '7. Feel, Density, New Groove and Auto Lick',
    body: 'These change the band, never your voice. Feel, Density and New Groove sit on The band card in both Simple and Musician. Feel works like Music Memos: Half makes the band half-time (the snare moves to beat 3, the bass and chords slow down and leave lots of room, great for moody or slow lines), Normal is the style as written, and Double makes it double-time (twice the drum and bass motion, great for upbeat lines). Density is Sparse, Normal or Dense: Sparse strips the band back so your voice has lots of air, Normal is the style’s usual groove, and Dense is busy with fills. Tap Sparse, Normal or Dense while the loop plays and the band changes on the next step, without jumping back to beat 1. The same choice stays in sync with Density in Studio Controls. Your singing stays exactly the same speed and in the same place. Every new take also gets its own bassline and chord part, shown as Groove #1 to #8; tap New Groove while the loop plays to hear the next one, and keep the one you like. Auto Lick (off until you turn it on) listens for the quiet gaps and breaths between your phrases and plays a short, soft answer of two to four notes in your key, only where you are not singing. If there are no gaps yet, it plays a small lick at the end of the loop instead.',
  },
  {
    group: 'Step 2 · Experiment',
    title: '8. Key and Bass octave',
    body: 'With Voice Key Sync on, the band plays in the key you sang, so you do not have to pick one. The bass and chords stay on the same home note you sang, in major or minor to match your line, and they follow a slightly sharp or flat take so the band stays in tune with your voice. The readout beside Key looks like G maj (+18¢) or A min (−22¢). If the take has no clear key, the band keeps the last key. You can still pick a Key by hand (C, D, E and so on); doing that turns Voice Key Sync off and puts the band back at concert pitch, and tapping Voice Key Sync back on returns the band to your sung key. Bass octave moves the bass lower (-1), normal (0) or higher (+1).',
  },
  {
    group: 'Step 2 · Experiment',
    title: '9. Make your own beat (Beat Pad)',
    body: 'Under the styles, tap Open Beat Pad. Each row is a drum (Kick, Snare, Clap, Hi-hat, Open hat, Rim, Shaker, Scratch) and each of the 16 squares is a sixteenth of a bar, so every group of four squares is one beat. Tap a square to light it up, tap again to turn it off. Not sure where to start? Pick a starter (Basic beat, Trap, Boom bap, Four on the floor, Reggaeton) and change it. Kit changes the drum sounds (808, Boom Bap, House, Live Kit), Tempo sets the speed, and Swing gives it a bounce. The big Live pads play a drum the moment you tap them; turn on Record taps and, while your beat plays, each tap is written into the nearest square. Tap Use as my beat (or the My Beat style button) to put it under your voice: the bass and keys come from the last style you picked, or turn With band off for just your drums. It works with Beat Sync, Feel, Density, New Groove and every export, just like a built-in style. Save keeps your beat in this browser (Load and Delete are next to it), and your latest grid is remembered for next time.',
  },
  {
    group: 'Studio Controls',
    title: '10. Open Studio Controls',
    body: 'Under the Export button, tap Studio Controls for the full set of controls. They are split into four pages so you only see one thing at a time. Tap a tab at the top to switch pages. Play and Stop stay at the top of every page.',
  },
  {
    group: 'Studio Controls',
    title: '11. Drums page',
    body: 'Tempo & swing sets BPM (turn Lock on to keep the speed when you change style), the loop length in bars, and swing (how loose or straight the beat feels). Density chooses how much the band plays: Sparse strips the band back to long root notes, one or two open chords per bar and a simple beat, so your voice has lots of air; Normal is each style’s signature groove; Dense is the full band, with octave jumps and passing notes in the bass, quick 16th-note chord figures, busier hi-hats and percussion, and a drum fill with a bass walk in bar 4 that leads back to the top. Drum kit switches the drums on or off, mutes them, sets their level, and lets you mix any drum pattern with any bass. Style and Half / Normal / Double feel are on the Experiment screen, so they are not repeated here.',
  },
  {
    group: 'Studio Controls',
    title: '12. Bass & Chops page',
    body: 'Groove & lick has New Groove, Auto Lick and Voice Key Sync. Chops & keys is the chord part that plays with the band: switch it on or off, mute it, set its level, and pick its Voice: Auto (the style’s own sound), Rhodes (warm electric piano), Piano (acoustic stabs), Funk Gtr (clean, short guitar skank), Organ (B3-style drawbar swell), Synth (pad / pluck with a filter sweep) or Vibes (soft mallets). Auto Lick plays in the same voice, and saved ideas, WAV export and TikTok / IG exports all keep it. Bass has its own on, mute and level controls, eight bass patterns, the key (C to B), the octave (-1, 0, +1), and the bass voice (Auto, Upright, Electric, 808, 808 Slide, Synth).',
  },
  {
    group: 'Studio Controls',
    title: '13. Harmonizer & Effects page',
    body: 'This is the detailed version of the Harmonizer and Doubler. Engage FX turns them on. Source feed chooses which voice lane (Vox 1, 2, 3, or all) gets the effects. One-tap presets: Double Only, Double + Triad, Harmony Only. The Doubler has a Mix level and a width (Subtle, Classic, Wide). Under Harmony you choose the key and voicing type, balance your Dry lead against the Wet FX, and set up to three harmony voices, each with its own interval, level and pan (left to right).',
  },
  {
    group: 'Studio Controls',
    title: '14. Vocals & Mix page',
    body: 'Record a take records into the armed lane, with Loop and Click (a metronome) switches and Count-in. Vocal timing & sync sets Beat Sync to Off, Match Voice or Lock to Beat, shows what it did (for example Trimmed 180ms lead-in · Detected 94 BPM), and has the Timing nudge slider (-100 to +100 ms) and a Re-align button. Vox 1-3 & mic holds your three vocal lanes: tap Arm to choose where the next take goes, use the lane slider to make it quieter, Mute to hide it, Clear to erase it, and Harmonize to send it to the effects. Tap Mic Check, sing, and raise Mic Gain until the Input meter moves well, but stop if Clip lights up; turn Mic Check off when you are done. Auto-Level evens out each take for you. The band starts quieter than your vocal: drums, bass and chops open lower than they used to, and the kick’s compressor does not duck your voice, so the take stays in front. Raise those faders if you want the band closer. Below that, Mix & session has the master level, Save Idea (kept in this browser on this device), Export WAV (a standard sound file of the whole mix), saved ideas you can load or delete, Reset, and Lite. If playback sounds choppy, turn Lite on: it turns down on-screen motion and live echo so the computer can keep the beat steady.',
  },
  {
    group: 'Share it',
    title: '15. Export for TikTok / IG Story',
    body: 'Tap Export for TikTok / IG Story. Choose a length: 15s (Story or TikTok quick), 30s (TikTok or Reels), 60s (extended), or 1x Loop (your loop at its original length). For 15, 30 and 60 seconds the music repeats to fill the time and fades out smoothly at the end, so it drops cleanly into TikTok, Instagram or CapCut. It is audio only, and includes your voice, any harmonies and doubling, and the band. Tap Download WAV to save it. On phones that allow it you also see Share Audio, to send it straight to an app. Tap Copy credit to copy "Made with mrzesty.com" and paste it into your post so friends can find the tool.',
  },
  {
    group: 'Share it',
    title: '16. Support MrZesty',
    body: 'MrZesty is free. If it helps you make something, you can tip or donate on Venmo to @stonehog. Look for Donate at the top of the page, or Tip @stonehog on Venmo in the export sheet.',
    link: { href: SUPPORT_URL, label: 'venmo.com/u/stonehog' },
  },
];

export const HELP_TIPS_TITLE = 'Tips for a better recording';

export const HELP_TIPS = [
  'Use wired headphones, and the microphone on your computer or a small audio interface. Wireless earbuds and AirPods often drop to a lower-quality sound when their microphone is on.',
  'Record in a quiet room, and sit close enough to the mic that you do not have to shout.',
  'The count-in clicks are short and quiet so they are less likely to leak into the take if you are listening on speakers. Headphones are still the better choice.',
  'You can use this page on an iPhone or iPad in Safari. Open it with an address that starts with https so the microphone is allowed.',
  'You can switch to another app or tab while a loop plays; the beat keeps going smoothly in the background. Controls you change while away take effect when you come back.',
];

const esc = (s) =>
  String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

/** Build the in-app help body as HTML (plain paragraphs, no extra libraries). */
export function helpBodyHtml() {
  let lastGroup = '';
  const steps = HELP_STEPS.map((s) => {
    const head = s.group && s.group !== lastGroup ? `<h4 class="help-group">${esc(s.group)}</h4>` : '';
    lastGroup = s.group || lastGroup;
    const link = s.link
      ? ` <a href="${esc(s.link.href)}" target="_blank" rel="noopener noreferrer">${esc(s.link.label)}</a>`
      : '';
    return `${head}<section class="help-step"><h3>${esc(s.title)}</h3><p>${esc(s.body)}${link}</p></section>`;
  }).join('');
  const tips = HELP_TIPS.map((t) => `<li>${esc(t)}</li>`).join('');
  return `<p class="help-intro">${esc(HELP_INTRO)}</p>${steps}<h4 class="help-group">Tips</h4><section class="help-step"><h3>${esc(
    HELP_TIPS_TITLE,
  )}</h3><ul class="help-tips">${tips}</ul></section>`;
}

/** Markdown source for HOW-TO-USE.md, kept in sync with the in-app Help. */
export function helpMarkdown() {
  let lastGroup = '';
  const steps = HELP_STEPS.map((s) => {
    const head = s.group && s.group !== lastGroup ? `## ${s.group}\n\n` : '';
    lastGroup = s.group || lastGroup;
    const link = s.link ? ` ${s.link.href}` : '';
    return `${head}### ${s.title}\n\n${s.body}${link}`;
  }).join('\n\n');
  const tips = HELP_TIPS.map((t) => `- ${t}`).join('\n');
  return `# ${HELP_TITLE}\n\n${HELP_INTRO}\n\n${steps}\n\n## Tips\n\n### ${HELP_TIPS_TITLE}\n\n${tips}\n`;
}
