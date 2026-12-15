// Sound, all synthesised in the browser: a slow generated soundtrack and a few quiet interface sounds. Nothing is downloaded.
const KEY = 'fjallmark.sound';
type Sfx = 'click' | 'ok' | 'bad' | 'alert';

let ctx: AudioContext | undefined; let master: GainNode, music: GainNode, sfx: GainNode, echo: DelayNode;
let on = (() => { try { return localStorage.getItem(KEY) !== 'off'; } catch { return true; } })();
let timer = 0; let nextBar = 0; let bar = 0; let seed = 20120101;
const rnd = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
const hz = (midi: number) => 440 * 2 ** ((midi - 69) / 12);

/** D dorian, a mode common in Nordic folk tunes: four slow chords and the notes a melody may rest on over each. */
const CHORDS: { pad: number[]; bass: number; tune: number[] }[] = [
  { pad: [62, 65, 69, 72], bass: 38, tune: [74, 77, 81, 76, 72] },   // D minor 7
  { pad: [60, 64, 67, 71], bass: 36, tune: [72, 76, 79, 74, 71] },   // C major 7
  { pad: [57, 60, 64, 67], bass: 33, tune: [72, 76, 69, 79, 74] },   // A minor 7
  { pad: [55, 59, 62, 69], bass: 43, tune: [74, 71, 79, 81, 76] },   // G add 9
  { pad: [58, 62, 65, 69], bass: 34, tune: [77, 74, 81, 72, 69] },   // B flat major 7, the borrowed dark chord
  { pad: [57, 61, 64, 67], bass: 33, tune: [76, 73, 79, 81, 69] },   // A 7, leaning home
];
const ORDER = [0, 1, 2, 3, 0, 1, 4, 5];
const BAR = 8; // seconds per chord

function setup(): void {
  const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext; if (!AC) return;
  ctx = new AC();
  master = ctx.createGain(); master.gain.value = on ? 1 : 0; master.connect(ctx.destination);
  music = ctx.createGain(); music.gain.value = 0.5; music.connect(master);
  sfx = ctx.createGain(); sfx.gain.value = 0.55; sfx.connect(master);
  // A soft echo gives the few notes some room.
  echo = ctx.createDelay(1.5); echo.delayTime.value = 0.47; const fb = ctx.createGain(); fb.gain.value = 0.36; const damp = ctx.createBiquadFilter(); damp.type = 'lowpass'; damp.frequency.value = 1800;
  echo.connect(damp); damp.connect(fb); fb.connect(echo); damp.connect(music);
}

/** One note: a couple of slightly detuned voices through a low-pass filter, with slow or quick envelopes. */
function note(midi: number, t: number, dur: number, vol: number, kind: 'pad' | 'pluck' | 'bass'): void {
  if (!ctx) return; const g = ctx.createGain(); const f = ctx.createBiquadFilter(); f.type = 'lowpass';
  const att = kind === 'pad' ? 2.4 : kind === 'bass' ? 1.2 : 0.008; const rel = kind === 'pluck' ? dur : 3;
  f.frequency.value = kind === 'pad' ? 900 : kind === 'bass' ? 260 : 2600;
  g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(vol, t + att);
  if (kind === 'pluck') g.gain.exponentialRampToValueAtTime(0.0001, t + rel); else { g.gain.setValueAtTime(vol, t + dur); g.gain.linearRampToValueAtTime(0.0001, t + dur + rel); }
  const end = t + (kind === 'pluck' ? rel : dur + rel) + 0.1;
  for (const det of kind === 'pluck' ? [0] : [-6, 6]) { const o = ctx.createOscillator(); o.type = kind === 'pad' ? 'triangle' : 'sine'; o.frequency.value = hz(midi); o.detune.value = det; o.connect(f); o.start(t); o.stop(end); }
  f.connect(g); g.connect(music); if (kind === 'pluck') g.connect(echo);
}

function schedule(): void {
  if (!ctx) return;
  while (nextBar < ctx.currentTime + 2.5) {
    const c = CHORDS[ORDER[bar % ORDER.length]]; const t = Math.max(nextBar, ctx.currentTime + 0.05);
    for (const m of c.pad) note(m, t, BAR - 1.5, 0.035, 'pad');
    note(c.bass, t, BAR - 2, 0.09, 'bass');
    // A sparse tune: a few notes per chord, sometimes none, so it never turns into a loop one learns by heart.
    const quiet = bar % 8 === 7 || rnd() < 0.18; let step = 0;
    if (!quiet) for (let i = 0; i < 8; i++) { if (rnd() < (i % 2 ? 0.22 : 0.5)) { step = (step + 1 + Math.floor(rnd() * 2)) % c.tune.length; note(c.tune[step] + (rnd() < 0.15 ? 12 : 0), t + i + (rnd() - 0.5) * 0.04, 2.6, 0.05 + rnd() * 0.03, 'pluck'); } }
    nextBar = t + BAR; bar++;
  }
}

function startMusic(): void { if (!ctx || timer) return; nextBar = ctx.currentTime + 0.3; schedule(); timer = window.setInterval(schedule, 1000); }
function stopMusic(): void { clearInterval(timer); timer = 0; }

/** A short interface sound. */
function play(kind: Sfx): void {
  if (!ctx || !on || ctx.state !== 'running') return; const t = ctx.currentTime;
  const blip = (f0: number, f1: number, at: number, dur: number, vol: number, type: OscillatorType = 'sine') => {
    const o = ctx!.createOscillator(), g = ctx!.createGain(); o.type = type; o.frequency.setValueAtTime(f0, t + at); o.frequency.exponentialRampToValueAtTime(f1, t + at + dur);
    g.gain.setValueAtTime(0.0001, t + at); g.gain.linearRampToValueAtTime(vol, t + at + 0.004); g.gain.exponentialRampToValueAtTime(0.0001, t + at + dur);
    o.connect(g); g.connect(sfx); o.start(t + at); o.stop(t + at + dur + 0.02);
  };
  if (kind === 'click') blip(1250, 700, 0, 0.045, 0.1, 'triangle');
  else if (kind === 'ok') { blip(hz(74), hz(74), 0, 0.16, 0.12); blip(hz(81), hz(81), 0.09, 0.26, 0.12); }
  else if (kind === 'bad') { blip(220, 130, 0, 0.22, 0.16, 'triangle'); }
  else { blip(hz(81), hz(81), 0, 0.5, 0.11); blip(hz(77), hz(77), 0.16, 0.6, 0.1); blip(hz(74), hz(74), 0.32, 0.9, 0.1); }
}

/** Browsers only allow sound after the first press, so everything starts there. */
function wake(): void {
  if (!on) return; if (!ctx) setup(); if (!ctx) return;
  if (ctx.state === 'suspended') void ctx.resume();
  startMusic();
}
function setOn(v: boolean): void {
  on = v; try { localStorage.setItem(KEY, v ? 'on' : 'off'); } catch { /* private mode: the choice lasts for this visit */ }
  if (v) { wake(); if (ctx) master.gain.setTargetAtTime(1, ctx.currentTime, 0.2); }
  else if (ctx) { master.gain.setTargetAtTime(0, ctx.currentTime, 0.08); stopMusic(); }
}

/** Every enabled button gives a soft click; the page asks for the other sounds by name. */
export function initSound(): void {
  window.addEventListener('pointerdown', (e) => { wake(); const b = (e.target as HTMLElement).closest?.('button, [role="button"], select'); if (b && !(b as HTMLButtonElement).disabled) play('click'); }, true);
  window.addEventListener('keydown', () => wake(), { capture: true, once: true });
  document.addEventListener('visibilitychange', () => { if (!ctx) return; if (document.hidden) void ctx.suspend(); else if (on) void ctx.resume(); });
}
export const sound = { play, isOn: () => on, toggle(): boolean { setOn(!on); return on; } };
