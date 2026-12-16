// Sound, all synthesised in the browser: a composed waltz theme played by a small synthetic ensemble, and a few quiet interface sounds. Nothing is downloaded.
const KEY = 'fjallmark.sound', KEY_VOL = 'fjallmark.volume';
type Sfx = 'click' | 'ok' | 'bad' | 'alert';
type Ctx = BaseAudioContext;

const read = <T>(k: string, d: T): T => { try { const v = localStorage.getItem(k); return v === null ? d : (JSON.parse(v) as T); } catch { return d; } };
const save = (k: string, v: unknown): void => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode: lasts for this visit */ } };
let on = (() => { try { return localStorage.getItem(KEY) !== 'off'; } catch { return true; } })();
const vol = read(KEY_VOL, { music: 0.6, effects: 0.6 });

const hz = (midi: number) => 440 * 2 ** ((midi - 69) / 12);
const BEAT = 60 / 80; const BAR = 3 * BEAT; // a slow waltz, three beats to the bar

// ---- The score, in D dorian (the mode of many Nordic folk tunes). Chords by name, melodies as [midi note, beats]. ----
const CH: Record<string, number[]> = { Dm: [38, 50, 57, 62, 65], C: [36, 48, 55, 60, 64], G: [43, 50, 55, 59, 62], F: [41, 48, 53, 57, 60], Am: [33, 52, 57, 60, 64] };
type Tune = [number, number][];
interface Part { chords: string[]; tune: Tune }
const A: Part = { chords: ['Dm', 'Dm', 'C', 'G', 'Dm', 'F', 'C', 'Am', 'Dm', 'Dm', 'C', 'G', 'F', 'C', 'Am', 'Dm'],
  tune: [[69, 2], [74, 1], [77, 2], [76, 1], [76, 1], [74, 1], [72, 1], [74, 3], [69, 2], [74, 1], [77, 2], [81, 1], [79, 1], [77, 1], [76, 1], [76, 3],
    [77, 2], [76, 1], [74, 2], [77, 1], [76, 1], [74, 1], [72, 1], [71, 2], [74, 1], [72, 2], [69, 1], [67, 1], [72, 1], [76, 1], [76, 1], [74, 1], [72, 1], [74, 3]] };
const B: Part = { chords: ['Dm', 'Dm', 'C', 'G', 'Dm', 'F', 'C', 'Am', 'F', 'C', 'Dm', 'Am', 'F', 'G', 'Am', 'Dm'],
  tune: [[74, 1], [77, 1], [81, 1], [81, 2], [79, 1], [79, 1], [76, 1], [72, 1], [74, 2], [71, 1], [74, 1], [77, 1], [81, 1], [84, 2], [81, 1], [79, 1], [81, 1], [79, 1], [76, 3],
    [77, 2], [81, 1], [79, 2], [76, 1], [77, 1], [76, 1], [74, 1], [72, 2], [76, 1], [69, 1], [72, 1], [77, 1], [74, 2], [71, 1], [72, 1], [76, 1], [74, 1], [74, 3]] };
const BRIDGE: Part = { chords: ['Dm', 'F', 'C', 'G', 'Dm', 'F', 'Am', 'Dm'], tune: [] };

/** A small hall, made from decaying noise, so the instruments sit in a room and not inside the listener's head. */
function hall(ctx: Ctx): ConvolverNode {
  const len = Math.floor(ctx.sampleRate * 3.2); const buf = ctx.createBuffer(2, len, ctx.sampleRate); let s = 12345;
  for (let c = 0; c < 2; c++) { const d = buf.getChannelData(c); let lp = 0; for (let i = 0; i < len; i++) { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; const n = s / 2147483648 - 1; const t = i / len; lp += (n - lp) * (0.5 - 0.42 * t); d[i] = lp * (1 - t) ** 3.2 * (i < 400 ? i / 400 : 1); } }
  const cv = ctx.createConvolver(); cv.buffer = buf; return cv;
}

interface Band { ctx: Ctx; dry: GainNode; wet: GainNode }
/** Bowed strings: two detuned saws through a dark filter, slow in and slow out. */
function strings(b: Band, midi: number, t: number, dur: number, v: number): void {
  const { ctx } = b; const g = ctx.createGain(), f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 520 + midi * 6; f.Q.value = 0.4;
  g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(v, t + 1.1); g.gain.setValueAtTime(v, t + dur - 0.3); g.gain.linearRampToValueAtTime(0.0001, t + dur + 1.4);
  for (const det of [-7, 7]) { const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = hz(midi); o.detune.value = det; o.connect(f); o.start(t); o.stop(t + dur + 1.5); }
  f.connect(g); g.connect(b.dry); g.connect(b.wet);
}
/** A plucked string (harp, or the dry end of a nyckelharpa): bright at the start, closing quickly. */
function pluck(b: Band, midi: number, t: number, v: number, len = 1.6): void {
  const { ctx } = b; const g = ctx.createGain(), f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.setValueAtTime(3200, t); f.frequency.exponentialRampToValueAtTime(500, t + 0.5);
  g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(v, t + 0.006); g.gain.exponentialRampToValueAtTime(0.0001, t + len);
  const o = ctx.createOscillator(); o.type = 'triangle'; o.frequency.value = hz(midi); const o2 = ctx.createOscillator(); o2.type = 'sine'; o2.frequency.value = hz(midi) * 2; const g2 = ctx.createGain(); g2.gain.value = 0.25;
  o.connect(f); o2.connect(g2); g2.connect(f); f.connect(g); g.connect(b.dry); g.connect(b.wet); o.start(t); o2.start(t); o.stop(t + len + 0.05); o2.stop(t + len + 0.05);
}
/** A wooden flute: a sine with a little octave and fifth, a soft start, and vibrato that arrives late on long notes. */
function flute(b: Band, midi: number, t: number, dur: number, v: number): void {
  const { ctx } = b; const g = ctx.createGain(); const end = t + dur;
  g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(v, t + 0.09); g.gain.setValueAtTime(v * 0.85, Math.max(t + 0.1, end - 0.12)); g.gain.linearRampToValueAtTime(0.0001, end + 0.25);
  const lfo = ctx.createOscillator(); lfo.frequency.value = 5; const depth = ctx.createGain(); depth.gain.setValueAtTime(0, t); depth.gain.linearRampToValueAtTime(dur > 1 ? 9 : 2, t + Math.min(dur, 1.2)); lfo.connect(depth); lfo.start(t); lfo.stop(end + 0.3);
  for (const [mul, amp] of [[1, 1], [2, 0.22], [3, 0.07]]) { const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = hz(midi) * mul; depth.connect(o.detune); const a = ctx.createGain(); a.gain.value = amp; o.connect(a); a.connect(g); o.start(t); o.stop(end + 0.3); }
  g.connect(b.dry); g.connect(b.wet);
}
function bass(b: Band, midi: number, t: number, dur: number, v: number): void {
  const { ctx } = b; const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(v, t + 0.08); g.gain.exponentialRampToValueAtTime(v * 0.4, t + dur); g.gain.linearRampToValueAtTime(0.0001, t + dur + 0.4);
  const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = hz(midi); o.connect(g); g.connect(b.dry); o.start(t); o.stop(t + dur + 0.5);
}

type Lead = 'flute' | 'harp' | 'none';
/** Schedules one part at time t and returns when it ends. */
function playPart(b: Band, p: Part, t: number, lead: Lead, rnd: () => number, arp = true): number {
  p.chords.forEach((name, i) => {
    const c = CH[name]; const t0 = t + i * BAR; const held = p.chords[i + 1] === name ? 0 : 1;
    if (i === 0 || p.chords[i - 1] !== name) { const bars = 1 + (p.chords[i + 1] === name ? 1 : 0); for (const m of c.slice(1)) strings(b, m, t0, bars * BAR, 0.02); }
    bass(b, c[0], t0, BAR * 0.9, 0.11); if (held && rnd() < 0.5) bass(b, c[0] + 7, t0 + 2 * BEAT, BEAT * 0.8, 0.05);
    // The waltz figure on the harp: low, then up through the chord, a little uneven like a hand would play it.
    if (arp) [c[1], c[3], c[4], c[3] + 12, c[4], c[3]].forEach((m, k) => { if (k % 2 === 0 || rnd() < 0.75) pluck(b, m + 12, t0 + k * (BEAT / 2) + (rnd() - 0.5) * 0.015, (k === 0 ? 0.045 : 0.028) * (0.85 + rnd() * 0.3)); });
  });
  let at = t;
  if (lead !== 'none') for (const [m, beats] of p.tune) { const d = beats * BEAT; if (lead === 'flute') flute(b, m, at + (rnd() - 0.5) * 0.02, d * 0.94, 0.075); else pluck(b, m + 12, at + (rnd() - 0.5) * 0.02, 0.07, Math.max(1.4, d + 0.9)); at += d; }
  return t + p.chords.length * BAR;
}

/** The whole piece as an endless sequence of parts: theme, theme again on the harp, second theme, a quiet bridge, and round again with small changes. */
function makePlayer(b: Band, start: number): () => void {
  let s = 20120101; const rnd = () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
  const FORM: [Part, Lead][] = [[BRIDGE, 'none'], [A, 'flute'], [A, 'harp'], [B, 'flute'], [BRIDGE, 'none'], [A, 'flute'], [B, 'harp'], [A, 'flute']];
  let next = start; let i = 0;
  return () => { while (next < b.ctx.currentTime + 3) { const [p, lead] = FORM[i % FORM.length]; next = playPart(b, p, Math.max(next, b.ctx.currentTime + 0.1), i >= FORM.length && lead !== 'none' && rnd() < 0.3 ? (lead === 'flute' ? 'harp' : 'flute') : lead, rnd) + (p === BRIDGE ? 0 : BEAT); i++; } };
}
function makeBand(ctx: Ctx, out: AudioNode): Band {
  const dry = ctx.createGain(); dry.gain.value = 1.3; dry.connect(out); const wet = ctx.createGain(); wet.gain.value = 0.9; const cv = hall(ctx); wet.connect(cv); cv.connect(out); return { ctx, dry, wet };
}
/** Renders the first seconds of the music without playing it and reports its loudness: used by checks, not by the game. */
export async function measureMusic(seconds = 60): Promise<{ peak: number; rms: number }> {
  const off = new OfflineAudioContext(2, 44100 * seconds, 44100); const g = off.createGain(); g.gain.value = vol.music; g.connect(off.destination);
  const band = makeBand(off, g); let t = 0.3; let s = 1; const rnd = () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
  for (const [p, lead] of [[BRIDGE, 'none'], [A, 'flute'], [B, 'harp']] as [Part, Lead][]) t = playPart(band, p, t, lead, rnd);
  const buf = await off.startRendering(); const d = buf.getChannelData(0); let peak = 0, sq = 0; for (let i = 0; i < d.length; i++) { const a = Math.abs(d[i]); if (a > peak) peak = a; sq += a * a; }
  return { peak, rms: Math.sqrt(sq / d.length) };
}

let ctx: AudioContext | undefined; let master: GainNode, music: GainNode, sfx: GainNode; let tick: (() => void) | undefined; let timer = 0;
function setup(): void {
  const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext; if (!AC) return;
  ctx = new AC();
  const limit = ctx.createDynamicsCompressor(); limit.threshold.value = -14; limit.ratio.value = 6; limit.connect(ctx.destination);
  master = ctx.createGain(); master.gain.value = on ? 1 : 0; master.connect(limit);
  music = ctx.createGain(); music.gain.value = vol.music; music.connect(master);
  sfx = ctx.createGain(); sfx.gain.value = vol.effects; sfx.connect(master);
}
function startMusic(): void { if (!ctx || timer) return; tick ??= makePlayer(makeBand(ctx, music), ctx.currentTime + 0.4); tick(); timer = window.setInterval(tick, 1000); }

/** A short interface sound. */
function play(kind: Sfx): void {
  if (!ctx || !on || ctx.state !== 'running') return; const t = ctx.currentTime;
  const blip = (f0: number, f1: number, at: number, dur: number, v: number, type: OscillatorType = 'sine') => {
    const o = ctx!.createOscillator(), g = ctx!.createGain(); o.type = type; o.frequency.setValueAtTime(f0, t + at); o.frequency.exponentialRampToValueAtTime(f1, t + at + dur);
    g.gain.setValueAtTime(0.0001, t + at); g.gain.linearRampToValueAtTime(v, t + at + 0.004); g.gain.exponentialRampToValueAtTime(0.0001, t + at + dur);
    o.connect(g); g.connect(sfx); o.start(t + at); o.stop(t + at + dur + 0.02);
  };
  if (kind === 'click') blip(1250, 700, 0, 0.045, 0.1, 'triangle');
  else if (kind === 'ok') { blip(hz(74), hz(74), 0, 0.16, 0.12); blip(hz(81), hz(81), 0.09, 0.26, 0.12); }
  else if (kind === 'bad') blip(220, 130, 0, 0.22, 0.16, 'triangle');
  else { blip(hz(81), hz(81), 0, 0.5, 0.11); blip(hz(77), hz(77), 0.16, 0.6, 0.1); blip(hz(74), hz(74), 0.32, 0.9, 0.1); }
}

/** Browsers only allow sound after the first press, so everything starts there. */
function wake(): void {
  if (!on) return; if (!ctx) setup(); if (!ctx) return;
  if (ctx.state === 'suspended') void ctx.resume();
  startMusic();
}
function setOn(v: boolean): void {
  on = v; try { localStorage.setItem(KEY, v ? 'on' : 'off'); } catch { /* private mode */ }
  if (v) { wake(); if (ctx) master.gain.setTargetAtTime(1, ctx.currentTime, 0.2); }
  // Muted, the piece keeps its place silently, so it carries on from there when switched back on.
  else if (ctx) master.gain.setTargetAtTime(0, ctx.currentTime, 0.08);
}
function setVolume(which: 'music' | 'effects', v: number): void {
  vol[which] = Math.min(1, Math.max(0, v)); save(KEY_VOL, vol);
  if (ctx) (which === 'music' ? music : sfx).gain.setTargetAtTime(vol[which], ctx.currentTime, 0.05);
}

/** Every enabled button gives a soft click; the page asks for the other sounds by name. */
export function initSound(): void {
  window.addEventListener('pointerdown', (e) => { wake(); const b = (e.target as HTMLElement).closest?.('button, [role="button"], select'); if (b && !(b as HTMLButtonElement).disabled) play('click'); }, true);
  window.addEventListener('keydown', () => wake(), { capture: true, once: true });
  document.addEventListener('visibilitychange', () => { if (!ctx) return; if (document.hidden) void ctx.suspend(); else if (on) void ctx.resume(); });
}
export const sound = { play, isOn: () => on, setOn, volume: () => ({ ...vol }), setVolume };
