// Sound, all synthesised in the browser: a composed waltz theme played by a small synthetic ensemble, and a few quiet interface sounds. Nothing is downloaded.
const KEY = 'fjallmark.sound', KEY_VOL = 'fjallmark.volume', KEY_TRACK = 'fjallmark.track';
/** Interface sounds, and the mini games' own: countdown tick, phase chime, in-band tone and out-of-band buzz, relay clunk,
 * bus horn (and a sad one for a vehicle that leaves short), clamp click, energise thump, fanfare for a clean job, thud for a botch. */
export type Sfx = 'click' | 'ok' | 'bad' | 'alert' | 'coin' | 'tick' | 'phase' | 'band' | 'buzz' | 'relay' | 'horn' | 'hornSad' | 'clamp' | 'thump' | 'fanfare' | 'thud';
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

interface Band { ctx: Ctx; dry: GainNode; wet: GainNode; /** The clock the players schedule against. */ now: () => number }
/** Bowed strings: two detuned saws through a dark filter, slow in and slow out. */
function strings(b: Band, midi: number, t: number, dur: number, v: number, att = 1.1, rel = 1.4): void {
  const { ctx } = b; const g = ctx.createGain(), f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 520 + midi * 6; f.Q.value = 0.4;
  g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(v, t + att); g.gain.setValueAtTime(v, Math.max(t + att, t + dur - 0.3)); g.gain.linearRampToValueAtTime(0.0001, t + dur + rel);
  for (const det of [-7, 7]) { const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = hz(midi); o.detune.value = det; o.connect(f); o.start(t); o.stop(t + dur + rel + 0.1); }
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

type Tick = () => void;
const lcg = (seed: number) => { let s = seed; return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; }; };
/** Fjällmark Waltz: theme, theme again on the harp, second theme, a quiet bridge, and round again with small changes. */
function waltz(b: Band, start: number): Tick {
  const rnd = lcg(20120101);
  const FORM: [Part, Lead][] = [[BRIDGE, 'none'], [A, 'flute'], [A, 'harp'], [B, 'flute'], [BRIDGE, 'none'], [A, 'flute'], [B, 'harp'], [A, 'flute']];
  let next = start; let i = 0;
  return () => { while (next < b.now() + 3) { const [p, lead] = FORM[i % FORM.length]; next = playPart(b, p, Math.max(next, b.now() + 0.1), i >= FORM.length && lead !== 'none' && rnd() < 0.3 ? (lead === 'flute' ? 'harp' : 'flute') : lead, rnd) + (p === BRIDGE ? 0 : BEAT); i++; } };
}

/**
 * Northern Lights: slow ambience with a direction. Eight written chords in D dorian, fifteen seconds each, where the voices move
 * by step and hold what they share; the texture is thin at the start, widens and climbs to the fifth chord and thins again.
 * A four-note figure on the harp (D E A G) opens every second chord, and the flute answers it now and then with one long note.
 */
const LIGHTS: { bass: number; v: number[]; inner: number; level: number }[] = [
  { bass: 38, v: [50, 57, 64, 65], inner: 77, level: 0.5 },   // D minor 9
  { bass: 41, v: [48, 57, 64, 65], inner: 76, level: 0.62 },  // F major 7: only the lowest voice steps down
  { bass: 33, v: [48, 55, 64, 67], inner: 79, level: 0.78 },  // A minor 7
  { bass: 36, v: [48, 55, 62, 67], inner: 76, level: 0.92 },  // C add 9
  { bass: 35, v: [47, 55, 62, 67], inner: 74, level: 1 },     // G over B, the widest point
  { bass: 40, v: [47, 55, 64, 67], inner: 76, level: 0.85 },  // E minor 7
  { bass: 41, v: [45, 57, 64, 65], inner: 77, level: 0.68 },  // F major 7
  { bass: 43, v: [47, 55, 62, 67], inner: 74, level: 0.55 },  // G, which leans home to D minor
];
const CALL = [74, 76, 81, 79]; // D E A G
/** What the flute says back after the chord with that index, if it speaks this time round. */
const ANSWER: Record<number, number[]> = { 1: [81], 3: [79, 76], 5: [83], 7: [74, 76] };
function ambience(b: Band, start: number): Tick {
  const rnd = lcg(71); const LEN = 15; let next = start; let i = 0;
  return () => { while (next < b.now() + 3) {
    const k = i % LIGHTS.length; const round = Math.floor(i / LIGHTS.length); const c = LIGHTS[k]; const t = Math.max(next, b.now() + 0.1); const lv = c.level;
    // The chord: four voices swelling for five seconds and fading for seven, so each melts into the next. The top voice waits when the texture is thin.
    c.v.forEach((m, n) => { if (n === 2 && lv < 0.6) return; strings(b, m, t + n * 0.5, LEN - 3, 0.021 * (0.7 + 0.3 * lv), 5, 7); });
    // Towards the widest point the upper voices are doubled an octave higher.
    if (lv > 0.75) for (const m of c.v.slice(2)) strings(b, m + 12, t + 2.5, LEN - 5, 0.009 * lv, 5, 6);
    // One inner line that moves by step from chord to chord, entering late so it is heard as a line of its own.
    strings(b, c.inner, t + 5, LEN - 4, 0.012, 4, 6);
    bass(b, c.bass, t, LEN, 0.1); if (lv > 0.6) bass(b, c.bass + 12, t + 0.6, LEN - 1, 0.03);
    // The call on the harp: whole at the start of each pair of chords, an octave up at the widest point, only its first three notes on the way home.
    if (k % 2 === 0) { const up = k === 4 ? 12 : 0; const notes = k === 6 ? CALL.slice(0, 3) : CALL; notes.forEach((m, n) => pluck(b, m + up, t + 2 + n * (k === 6 ? 1.5 : 1.15) + (rnd() - 0.5) * 0.03, 0.036 - n * 0.003, 5)); }
    // The answer on the flute: two of the four possible answers each time round, turn and turn about, so the piece is recognised without being learnt by heart.
    else if ((k === 1 || k === 5) === (round % 2 === 0)) ANSWER[k].forEach((m, n, a) => flute(b, m, t + 4 + n * 3.2, a.length > 1 ? 3 : 6, 0.03));
    next = t + LEN; i++;
  } };
}

/**
 * Midsummer Reel: a dance tune in G major, four beats to the bar at 112, in two eight-bar strains that are each played twice (AABB).
 * Each strain is built from two-bar ideas (a, a again a step away, something new, a cadence), stops half-way on D and comes home to G.
 * Melodies as [midi note, eighths]; 0 is a rest. The last two eighths of a strain are the upbeat (D, F sharp) into whatever follows.
 */
const RCH: Record<string, number[]> = { G: [43, 55, 59, 62, 67], C: [36, 52, 55, 60, 64], D: [38, 54, 57, 62, 66], Em: [40, 52, 55, 59, 64] };
const UPBEAT: Tune = [[74, 1], [78, 1]];
const RA: Part = { chords: ['G', 'G', 'C', 'D', 'G', 'Em', 'D', 'G'], tune: [
  [79, 2], [83, 1], [81, 1], [79, 2], [74, 2],                              // a: G, up to B and back, down to D
  [74, 1], [76, 1], [79, 2], [74, 2], [71, 2],
  [79, 2], [84, 1], [83, 1], [79, 2], [76, 2],                              // a again over C
  [78, 1], [79, 1], [81, 2], [78, 2], [74, 2],                              // and a stop on D: the question
  [83, 1], [81, 1], [79, 1], [81, 1], [83, 1], [86, 1], [83, 1], [79, 1],   // something new: running eighths
  [76, 1], [79, 1], [83, 1], [79, 1], [76, 1], [79, 1], [78, 1], [76, 1],
  [74, 1], [78, 1], [81, 2], [84, 1], [81, 1], [78, 2],                     // the cadence
  [79, 3], [74, 1], [79, 2], ...UPBEAT] };
const RB: Part = { chords: ['Em', 'C', 'G', 'D', 'Em', 'C', 'D', 'G'], tune: [
  [83, 2], [88, 1], [86, 1], [83, 2], [79, 2],                              // the same rhythm as a, a third higher and in the minor
  [84, 2], [83, 1], [81, 1], [79, 2], [76, 2],
  [74, 1], [79, 1], [83, 2], [86, 2], [83, 2],                              // climbing through G
  [81, 2], [78, 1], [81, 1], [86, 4],                                       // to a held high D
  [83, 2], [88, 1], [86, 1], [83, 2], [79, 2],
  [88, 1], [86, 1], [84, 1], [83, 1], [81, 1], [79, 1], [76, 1], [79, 1],   // and all the way down again
  [78, 1], [81, 1], [86, 1], [84, 1], [81, 1], [78, 1], [74, 1], [78, 1],
  [79, 3], [74, 1], [79, 2], ...UPBEAT] };
const RINTRO: Part = { chords: ['G', 'G', 'C', 'D'], tune: [[0, 30], ...UPBEAT] };
const RTURN: Part = { chords: ['Em', 'D'], tune: [[0, 14], ...UPBEAT] };
const G_MAJOR = [0, 2, 4, 6, 7, 9, 11].map((x) => (x + 7) % 12); // pitch classes of the scale, from G
/** The note a third below in the key, for the second voice. */
const thirdBelow = (m: number): number => { for (let d = 3; d <= 4; d++) if (G_MAJOR.includes((m - d) % 12)) return m - d; return m - 3; };
type Voicing = 'flute' | 'harp' | 'duet' | 'full' | 'none';
function reel(b: Band, start: number): Tick {
  const rnd = lcg(624); const Q = 60 / 112, E = Q / 2, RBAR = 4 * Q;
  /** level 0: bass and off-beat harp; 1: running harp and string chops; 2: held strings and a walking bass as well. */
  const part = (p: Part, t: number, lead: Voicing, level: number, closing = false): number => {
    p.chords.forEach((name, i) => {
      const c = RCH[name]; const t0 = t + i * RBAR;
      bass(b, c[0], t0, Q * 1.6, 0.12); bass(b, c[0] + 7, t0 + 2 * Q, Q * 1.4, 0.085);
      if (level >= 2) { bass(b, c[0] + 12, t0 + 3 * Q, Q * 0.8, 0.05); for (const m of c.slice(1, 4)) strings(b, m, t0, RBAR, 0.013, 0.3, 0.5); }
      // Off-beat chops on the strings give the lift of a dance tune.
      if (level >= 1) for (const beat of [1, 3]) for (const m of c.slice(2)) strings(b, m + 12, t0 + beat * Q, 0.12, 0.011, 0.02, 0.16);
      if (level === 0) [c[3], c[4], c[3], c[4]].forEach((m, k) => pluck(b, m + 12, t0 + (2 * k + 1) * E + (rnd() - 0.5) * 0.01, 0.034, 0.7));
      else [c[1], c[3], c[2], c[3], c[4], c[3], c[2], c[3]].forEach((m, k) => pluck(b, m + 12, t0 + k * E + (rnd() - 0.5) * 0.01, (k % 4 === 0 ? 0.04 : 0.026) * (0.85 + rnd() * 0.3), 0.9));
    });
    // A strain that closes a round holds its last note; otherwise it ends on the upbeat into the next.
    const tune = closing ? [...p.tune.slice(0, -3), [79, 4] as [number, number]] : p.tune; let at = t;
    if (lead !== 'none') for (const [m, n] of tune) {
      const d = n * E; const j = (rnd() - 0.5) * 0.012;
      if (m) {
        if (lead === 'harp') pluck(b, m, at + j, 0.085, Math.max(0.9, d + 0.5)); else flute(b, m, at + j, d * 0.86, 0.07);
        if (lead === 'duet' || lead === 'full') pluck(b, thirdBelow(m), at + j + 0.006, 0.05, Math.max(0.8, d + 0.4));
        if (lead === 'full' && n >= 2) pluck(b, m - 12, at + j, 0.035, d + 0.4);
      }
      at += d;
    }
    return t + p.chords.length * RBAR;
  };
  // Intro, then AABB twice with a growing band, a two-bar turn between the rounds; the second round opens with the harp alone on the tune.
  const FORM: [Part, Voicing, number, boolean?][] = [[RINTRO, 'flute', 0], [RA, 'flute', 0], [RA, 'duet', 1], [RB, 'flute', 1], [RB, 'duet', 2, true], [RTURN, 'flute', 0],
    [RA, 'harp', 1], [RA, 'duet', 1], [RB, 'duet', 2], [RB, 'full', 2, true], [RTURN, 'flute', 0]];
  let next = start; let i = 0;
  return () => { while (next < b.now() + 3) { const [p, lead, level, closing] = FORM[i < FORM.length ? i : 1 + ((i - 1) % (FORM.length - 1))]; next = part(p, Math.max(next, b.now() + 0.1), lead, level, !!closing); i++; } };
}

export interface Track { id: string; name: string; about: string; make: (b: Band, start: number) => Tick }
export const TRACKS: Track[] = [
  { id: 'waltz', name: 'Fjällmark Waltz', about: 'A slow waltz for flute and harp', make: waltz },
  { id: 'lights', name: 'Northern Lights', about: 'Slow ambience around a four-note call', make: ambience },
  { id: 'reel', name: 'Midsummer Reel', about: 'A dance tune for the same players', make: reel },
];
let hallBuf: { ctx: Ctx; cv: AudioBuffer } | undefined;
function makeBand(ctx: Ctx, out: AudioNode): Band {
  const dry = ctx.createGain(); dry.gain.value = 1.3; dry.connect(out); const wet = ctx.createGain(); wet.gain.value = 0.9;
  if (hallBuf?.ctx !== ctx) hallBuf = { ctx, cv: hall(ctx).buffer! };
  const cv = ctx.createConvolver(); cv.buffer = hallBuf.cv; wet.connect(cv); cv.connect(out); return { ctx, dry, wet, now: () => ctx.currentTime };
}
/** Renders the first seconds of a track without playing it and reports its loudness: used by checks, not by the game. */
export async function measureMusic(id = 'waltz', seconds = 60): Promise<{ peak: number; rms: number }> {
  const off = new OfflineAudioContext(2, 44100 * seconds, 44100); const g = off.createGain(); g.gain.value = 0.6; g.connect(off.destination);
  // Offline there is no clock to follow, so pretend the whole stretch is "soon" and schedule it in one go.
  const band = makeBand(off, g); let clock = 0; const tick = (TRACKS.find((t) => t.id === id) ?? TRACKS[0]).make({ ...band, now: () => clock }, 0.3); for (; clock < seconds; clock += 1) tick();
  const buf = await off.startRendering(); const d = buf.getChannelData(0); let peak = 0, sq = 0; for (let i = 0; i < d.length; i++) { const a = Math.abs(d[i]); if (a > peak) peak = a; sq += a * a; }
  return { peak, rms: Math.sqrt(sq / d.length) };
}

let ctx: AudioContext | undefined; let master: GainNode, music: GainNode, sfx: GainNode; let tick: Tick | undefined; let timer = 0; let bus: GainNode | undefined;
let trackId = read(KEY_TRACK, 'waltz'); if (!TRACKS.some((t) => t.id === trackId)) trackId = 'waltz';
function setup(): void {
  const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext; if (!AC) return;
  ctx = new AC();
  const limit = ctx.createDynamicsCompressor(); limit.threshold.value = -14; limit.ratio.value = 6; limit.connect(ctx.destination);
  master = ctx.createGain(); master.gain.value = on ? 1 : 0; master.connect(limit);
  music = ctx.createGain(); music.gain.value = vol.music; music.connect(master);
  sfx = ctx.createGain(); sfx.gain.value = vol.effects; sfx.connect(master);
}
function startMusic(): void {
  if (!ctx || timer) return;
  bus = ctx.createGain(); bus.gain.setValueAtTime(0.0001, ctx.currentTime); bus.gain.linearRampToValueAtTime(1, ctx.currentTime + 0.6); bus.connect(music);
  tick = (TRACKS.find((t) => t.id === trackId) ?? TRACKS[0]).make(makeBand(ctx, bus), ctx.currentTime + 0.4); tick(); timer = window.setInterval(tick, 1000);
}
/** Fades the playing track out (notes already scheduled die away with it) and starts the chosen one. */
function setTrack(id: string): void {
  if (!TRACKS.some((t) => t.id === id)) return; const same = id === trackId; trackId = id; save(KEY_TRACK, id);
  if (!ctx || (same && timer)) return;
  clearInterval(timer); timer = 0; const old = bus;
  if (old) { old.gain.cancelScheduledValues(ctx.currentTime); old.gain.setTargetAtTime(0, ctx.currentTime, 0.25); window.setTimeout(() => old.disconnect(), 2500); }
  if (on) startMusic();
}

let noiseBuf: { ctx: Ctx; buf: AudioBuffer } | undefined;
/** Half a second of white noise, made once per audio context (relay clunks and thuds). */
function noise(c: Ctx): AudioBuffer {
  if (noiseBuf?.ctx === c) return noiseBuf.buf;
  const buf = c.createBuffer(1, Math.floor(c.sampleRate * 0.5), c.sampleRate); const d = buf.getChannelData(0); let s = 987654;
  for (let i = 0; i < d.length; i++) { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; d[i] = s / 2147483648 - 1; }
  noiseBuf = { ctx: c, buf }; return buf;
}
/** Schedules one sound on any audio context (the live one, or an offline one when levels are measured). */
function voice(c: Ctx, out: AudioNode, t: number, kind: Sfx): void {
  const blip = (f0: number, f1: number, at: number, dur: number, v: number, type: OscillatorType = 'sine', attack = 0.004) => {
    const o = c.createOscillator(), g = c.createGain(); o.type = type; o.frequency.setValueAtTime(f0, t + at); o.frequency.exponentialRampToValueAtTime(f1, t + at + dur);
    g.gain.setValueAtTime(0.0001, t + at); g.gain.linearRampToValueAtTime(v, t + at + attack); g.gain.exponentialRampToValueAtTime(0.0001, t + at + dur);
    o.connect(g); g.connect(out); o.start(t + at); o.stop(t + at + dur + 0.02);
  };
  /** A burst of filtered noise: the mechanical part of relays, clamps and thuds. */
  const hit = (at: number, dur: number, v: number, freq: number, q = 1.2) => {
    const src = c.createBufferSource(); src.buffer = noise(c); const f = c.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = q;
    const g = c.createGain(); g.gain.setValueAtTime(v, t + at); g.gain.exponentialRampToValueAtTime(0.0001, t + at + dur);
    src.connect(f); f.connect(g); g.connect(out); src.start(t + at); src.stop(t + at + dur + 0.02);
  };
  /** Two detuned square-ish tones through a low-pass: a bus horn. */
  const horn = (f: number, at: number, dur: number, v: number, bend = 1) => {
    const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1400; const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t + at); g.gain.linearRampToValueAtTime(v, t + at + 0.03); g.gain.setValueAtTime(v, t + at + dur - 0.06); g.gain.linearRampToValueAtTime(0.0001, t + at + dur);
    for (const k of [1, 1.26]) { const o = c.createOscillator(); o.type = 'sawtooth'; o.frequency.setValueAtTime(f * k, t + at); if (bend !== 1) o.frequency.linearRampToValueAtTime(f * k * bend, t + at + dur); o.connect(lp); o.start(t + at); o.stop(t + at + dur + 0.02); }
    lp.connect(g); g.connect(out);
  };
  if (kind === 'click') blip(1250, 700, 0, 0.045, 0.1, 'triangle');
  else if (kind === 'ok') { blip(hz(74), hz(74), 0, 0.16, 0.12); blip(hz(81), hz(81), 0.09, 0.26, 0.12); }
  else if (kind === 'bad') blip(220, 130, 0, 0.22, 0.16, 'triangle');
  // Two soft high taps, well under the click: income arriving, at most once a month.
  else if (kind === 'coin') { blip(hz(93), hz(93), 0, 0.09, 0.035); blip(hz(98), hz(98), 0.06, 0.18, 0.03); }
  // Mini games. A wooden tick for the last seconds of a phase; a two-note bell when the phase changes.
  else if (kind === 'tick') blip(1800, 1500, 0, 0.03, 0.05, 'triangle');
  else if (kind === 'phase') { blip(hz(86), hz(86), 0, 0.5, 0.07); blip(hz(93), hz(93), 0.07, 0.6, 0.06); blip(hz(74), hz(74), 0, 0.4, 0.04, 'triangle'); }
  // Back in band: a soft rising fifth. Leaving it: a short low buzz, under the click in loudness.
  else if (kind === 'band') { blip(hz(79), hz(79), 0, 0.14, 0.045); blip(hz(86), hz(86), 0.06, 0.2, 0.04); }
  else if (kind === 'buzz') { blip(98, 92, 0, 0.18, 0.05, 'triangle', 0.01); blip(196, 184, 0, 0.16, 0.02, 'sawtooth', 0.01); }
  // A relay: a sharp click of noise and a small body thump.
  else if (kind === 'relay') { hit(0, 0.035, 0.22, 2600, 2); blip(180, 90, 0.004, 0.06, 0.08, 'sine'); }
  else if (kind === 'clamp') { hit(0, 0.025, 0.2, 3800, 3); hit(0.03, 0.03, 0.12, 1900, 2); }
  // Energising: a deep thump with a rising mains hum behind it.
  else if (kind === 'thump') { blip(120, 45, 0, 0.35, 0.15); hit(0, 0.12, 0.08, 300, 0.8); blip(50, 50, 0.05, 0.6, 0.05, 'triangle', 0.15); }
  // Bus horn, two tones; the sad one sags in pitch.
  else if (kind === 'horn') { horn(hz(57), 0, 0.22, 0.045); horn(hz(57), 0.3, 0.35, 0.045); }
  else if (kind === 'hornSad') horn(hz(55), 0, 0.7, 0.045, 0.82);
  // A clean job: a quick rising arpeggio in D. A botch: a dull drop.
  else if (kind === 'fanfare') { [62, 66, 69, 74].forEach((m, i) => blip(hz(m + 12), hz(m + 12), i * 0.09, i === 3 ? 0.7 : 0.22, 0.09)); blip(hz(62), hz(62), 0.27, 0.8, 0.05, 'triangle'); }
  else if (kind === 'thud') { blip(110, 40, 0, 0.5, 0.14); hit(0, 0.2, 0.1, 220, 0.7); blip(hz(50), hz(49), 0.12, 0.7, 0.06, 'triangle'); }
  else { blip(hz(81), hz(81), 0, 0.5, 0.11); blip(hz(77), hz(77), 0.16, 0.6, 0.1); blip(hz(74), hz(74), 0.32, 0.9, 0.1); }
}
/** A short sound by name. */
function play(kind: Sfx): void {
  if (!ctx || !on || ctx.state !== 'running') return;
  voice(ctx, sfx, ctx.currentTime, kind);
}
/** Renders one sound offline and reports its loudness at the default effects volume: used by checks, not by the game. */
export async function measureSfx(kind: Sfx): Promise<{ peak: number; rms: number }> {
  const off = new OfflineAudioContext(1, 44100 * 1.6, 44100); const g = off.createGain(); g.gain.value = 0.6; g.connect(off.destination);
  voice(off, g, 0.01, kind); const d = (await off.startRendering()).getChannelData(0);
  let peak = 0, sq = 0, n = 0; for (let i = 0; i < d.length; i++) { const a = Math.abs(d[i]); if (a > peak) peak = a; if (a > 1e-4) { sq += a * a; n++; } }
  return { peak, rms: Math.sqrt(sq / Math.max(1, n)) };
}
/** A low electrical hum that follows a level from −1 to 1 (the battery lever): starts quiet, glides in pitch, and fades out on stop.
 * Returns a handle that does nothing when sound is off. */
function hum(): { set(level: number): void; stop(): void } {
  if (!ctx || !on || ctx.state !== 'running') return { set() { /* silent */ }, stop() { /* silent */ } };
  const c = ctx; const g = c.createGain(); g.gain.setValueAtTime(0.0001, c.currentTime); g.gain.linearRampToValueAtTime(0.02, c.currentTime + 0.4);
  const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 500; lp.connect(g); g.connect(sfx);
  const o1 = c.createOscillator(), o2 = c.createOscillator(); o1.type = 'sawtooth'; o2.type = 'triangle'; o1.frequency.value = 100; o2.frequency.value = 200.6;
  o1.connect(lp); o2.connect(lp); o1.start(); o2.start(); let done = false;
  return {
    set(level) { if (done) return; const l = Math.max(-1, Math.min(1, level)); const f = 100 * 2 ** (l * 0.5); o1.frequency.setTargetAtTime(f, c.currentTime, 0.08); o2.frequency.setTargetAtTime(f * 2.006, c.currentTime, 0.08); lp.frequency.setTargetAtTime(380 + Math.abs(l) * 520, c.currentTime, 0.1); g.gain.setTargetAtTime(0.014 + Math.abs(l) * 0.02, c.currentTime, 0.1); },
    stop() { if (done) return; done = true; g.gain.cancelScheduledValues(c.currentTime); g.gain.setTargetAtTime(0.0001, c.currentTime, 0.08); o1.stop(c.currentTime + 0.5); o2.stop(c.currentTime + 0.5); window.setTimeout(() => { g.disconnect(); }, 700); },
  };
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
export const sound = { play, hum, isOn: () => on, setOn, volume: () => ({ ...vol }), setVolume, track: () => trackId, setTrack };
