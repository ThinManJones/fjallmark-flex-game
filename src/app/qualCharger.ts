// The charging depot's activation test, run by your own people: the system operator's test signal asks the depot to
// cut a set load within a ramp window, hold it, then restore. The player throttles charging bays (full, half, paused).
// The twist is the timetable: every vehicle has a departure time and a charge it must leave with, so a bay paused too
// long sends a bus out short. When a vehicle leaves, its bay's cut leaves with it, and a fresh vehicle pulls in a few
// seconds later. Scored on how much of the hold the measured cut stays inside the band, with penalties for a late ramp,
// vehicles that leave short and a slow restore.
import { loc } from '../i18n/i18n.ts';
import { Rng } from '../sim/rng.ts';
import type { QualGame } from './qualTypes.ts';
import { sound } from './sound.ts';
import { testSounds } from './qualSound.ts';
import './qualCharger.css';

const RAMP = 9, HOLD_END = 38, END = 44; // seconds of real time: ramp 0..9, hold 9..38, restore 38..44
const BAND = 0.15, METER_TAU = 0.5, BAYS = 5, TIGHT = 4, EASY = 12;
const LEVEL = [1, 0.5, 0] as const; const LEVEL_WORD = [loc('Full'), loc('Half'), loc('Paused')];

interface Vehicle { bus: boolean; soc: number; goal: number; fill: number; depart: number }
interface Bay { kw: number; bus: boolean; v: Vehicle | null; level: 0 | 1 | 2; back: number; shorts: number; flash: number }

const bus = `<svg viewBox="0 0 28 16" class="veh" aria-hidden="true"><rect x="1" y="2" width="26" height="10" rx="2"/><path class="win" d="M4 4h4v4H4zM10 4h4v4h-4zM16 4h4v4h-4zM22 4h3v6h-3z"/><circle cx="7" cy="13" r="2"/><circle cx="21" cy="13" r="2"/></svg>`;
const van = `<svg viewBox="0 0 28 16" class="veh" aria-hidden="true"><path d="M2 4a2 2 0 012-2h13l5 4 4 1.5V12H2z"/><path class="win" d="M17.5 3.5l3.6 3H17.5z"/><circle cx="8" cy="13" r="2"/><circle cx="20" cy="13" r="2"/></svg>`;
const clock = `<svg viewBox="0 0 12 12" class="clk" aria-hidden="true"><circle cx="6" cy="6" r="5"/><path d="M6 3v3l2 1.5"/></svg>`;

/** A vehicle with `slack` seconds of pause to spare before `depart` (seconds from the start). */
function vehicle(rng: Rng, isBus: boolean, depart: number, slack: number): Vehicle {
  const goal = 0.8 + Math.round(rng.next() * 2) * 0.05;
  const fill = 0.012 + rng.next() * 0.008; // charge per second at full power
  const soc = Math.max(0.05, goal - fill * Math.max(1, depart - slack));
  return { bus: isBus, soc, goal, fill, depart };
}

/** The depot: one vehicle that cannot wait, two that can for a while, two that can wait all test. */
function makeDepot(rng: Rng, target: number): Bay[] {
  const u = target / 2.2; const kw = (k: number) => Math.max(5, Math.round((k * u) / 5) * 5);
  const plan: { bus: boolean; kind: 'urgent' | 'mid' | 'free' }[] = [
    { bus: false, kind: 'urgent' },
    { bus: true, kind: 'mid' }, { bus: false, kind: 'mid' },
    { bus: true, kind: 'free' }, { bus: false, kind: 'free' },
  ];
  for (let i = plan.length - 1; i > 0; i--) { const j = Math.floor(rng.next() * (i + 1)); [plan[i], plan[j]] = [plan[j], plan[i]]; }
  return plan.map((p) => {
    const depart = p.kind === 'urgent' ? 10 + rng.next() * 10 : p.kind === 'mid' ? 13 + rng.next() * 13 : END + 8 + rng.next() * 30;
    const slack = p.kind === 'urgent' ? 0.6 + rng.next() * 1.6 : p.kind === 'mid' ? 7 + rng.next() * 7 : depart;
    return { kw: kw(p.bus ? 1.4 : 0.7), bus: p.bus, v: vehicle(rng, p.bus, Math.round(depart), slack), level: 0, back: 0, shorts: 0, flash: 0 };
  });
}

export const chargerGame: QualGame = (host, opts) => {
  const rng = new Rng(opts.seed * 31 + 17);
  const target = Math.round(opts.mw * 1000); // kW
  const bays = makeDepot(rng, target);
  const yMax = Math.max(target * 1.6, bays.reduce((s, b) => s + b.kw, 0) * 0.75);
  const root = document.createElement('div'); root.className = 'qc';
  root.innerHTML = loc`
    <div class="qc-top">
      <div class="qc-brief"><b>Activation test</b><span>Cut <em>${target} kW</em> in ${RAMP} s, hold it in the band, then restore. No vehicle leaves short.</span></div>
      <div class="qc-phase"><span class="ph">Ready</span><span class="tm">${END} s</span></div>
    </div>
    <p class="qc-quote"><span class="gem"></span><span><b>${esc(opts.contact)}:</b> <q>The buses leave on time, test or no test. Mind the clocks.</q></span></p>
    <div class="qc-mid">
      <div class="qc-trace"><canvas></canvas><div class="qc-start"><button type="button">Start test</button><small>Each bay says whether its vehicle can wait. Pause the ones that can, keep charging the ones that must. Click a bay, or press 1 to ${BAYS}, to step it full, half, paused.</small></div></div>
      <div class="qc-read"><small>Measured cut</small><strong class="cut">0</strong><span class="unit">kW</span><small class="tg">target ${target} ± ${Math.round(target * BAND)}</small><div class="qc-gauge"><i class="band"></i><i class="needle"></i></div></div>
    </div>
    <div class="qc-bays">${bays.map((b, i) => loc`<button type="button" class="qc-bay" data-i="${i}" disabled><span class="hd"><b>${i + 1}</b>${b.bus ? bus : van}</span><span class="lv" title="Leaves in">${clock}<span class="dp"></span></span><span class="ch" title="Charge, and the tick it needs before it leaves"><i></i><b></b></span><span class="nd"></span><span class="st"><b></b> · ${b.kw} kW</span></button>`).join('')}</div>`;
  host.appendChild(root);

  const $ = <T extends Element>(s: string) => root.querySelector<T>(s)!;
  const canvas = $<HTMLCanvasElement>('canvas'); const g = canvas.getContext('2d')!;
  const btns = [...root.querySelectorAll<HTMLButtonElement>('.qc-bay')];
  const phEl = $<HTMLElement>('.ph'), tmEl = $<HTMLElement>('.tm'), cutEl = $<HTMLElement>('.cut'), needle = $<HTMLElement>('.needle'), startEl = $<HTMLElement>('.qc-start');
  $<HTMLElement>('.qc-gauge .band').style.cssText = `left:${((target * (1 - BAND)) / yMax) * 100}%;width:${((target * 2 * BAND) / yMax) * 100}%`;

  let running = false, finished = false, t = 0, last = 0, raf = 0, measured = 0;
  let inBand = 0, firstIn = -1, restoreOk = false, shorts = 0, left = 0;
  const trace: [number, number][] = [];

  const actual = (): number => bays.reduce((s, b) => s + (b.v ? (1 - LEVEL[b.level]) * b.kw : 0), 0);
  const margin = (v: Vehicle): number => v.depart - t - Math.max(0, v.goal - v.soc) / v.fill;
  const cycle = (i: number): void => { if (!running || finished) return; const b = bays[i]; if (!b.v) return; b.level = ((b.level + 1) % 3) as 0 | 1 | 2; sound.play('relay'); paintBays(); };
  const paintBays = (): void => bays.forEach((b, i) => {
    const el = btns[i]; const v = b.v;
    el.dataset.level = v ? String(b.level) : 'empty';
    const m = v ? margin(v) : 0; el.dataset.risk = !v ? 'none' : v.soc >= v.goal ? 'done' : m < 0 ? 'short' : m < TIGHT ? 'must' : m < EASY ? 'tight' : 'ok';
    el.querySelector<HTMLElement>('.nd')!.textContent = !v ? '' : v.soc >= v.goal ? loc('Charged') : m < 0 ? loc('Too late') : m < TIGHT ? loc('Charge!') : m < EASY ? loc('Half OK') : loc('Can wait');
    el.classList.toggle('flash', b.flash > 0);
    el.querySelector<HTMLElement>('.dp')!.textContent = v ? `${Math.max(0, Math.ceil(v.depart - t))} s` : b.flash > 0 ? loc('Short') : loc('Arriving');
    el.querySelector<HTMLElement>('.ch i')!.style.width = `${(v ? Math.min(1, v.soc) : 0) * 100}%`;
    el.querySelector<HTMLElement>('.ch b')!.style.left = `${(v ? v.goal : 0.8) * 100}%`;
    el.querySelector<HTMLElement>('.st b')!.textContent = v ? LEVEL_WORD[b.level] : loc('Empty');
  });
  const dims = (): { w: number; h: number } => { const w = canvas.clientWidth, h = canvas.clientHeight; const dpr = window.devicePixelRatio || 1; if (canvas.width !== Math.round(w * dpr)) { canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr); } g.setTransform(dpr, 0, 0, dpr, 0, 0); return { w, h }; };

  const draw = (): void => {
    const { w, h } = dims(); const L = 34, R = 8, T = 8, B = 20; const pw = w - L - R, ph = h - T - B;
    const X = (s: number) => L + (s / END) * pw, Y = (kw: number) => T + ph - (Math.max(-yMax * 0.1, Math.min(yMax, kw)) / yMax) * ph;
    g.clearRect(0, 0, w, h);
    g.fillStyle = '#0d1514'; g.fillRect(L, T, pw, ph);
    g.fillStyle = 'rgba(127,178,201,0.08)'; g.fillRect(X(0), T, X(RAMP) - X(0), ph); g.fillRect(X(HOLD_END), T, X(END) - X(HOLD_END), ph);
    g.fillStyle = 'rgba(240,195,108,0.2)'; g.fillRect(X(RAMP), Y(target * (1 + BAND)), X(HOLD_END) - X(RAMP), Y(target * (1 - BAND)) - Y(target * (1 + BAND)));
    g.strokeStyle = 'rgba(240,195,108,0.85)'; g.lineWidth = 1.2; g.setLineDash([5, 4]); g.beginPath(); g.moveTo(X(0), Y(0)); g.lineTo(X(RAMP), Y(target)); g.lineTo(X(HOLD_END), Y(target)); g.lineTo(X(END), Y(0)); g.stroke(); g.setLineDash([]);
    g.fillStyle = 'rgba(240,195,108,0.12)'; g.fillRect(X(HOLD_END), Y(target * BAND), X(END) - X(HOLD_END), Y(0) - Y(target * BAND));
    // Departures within the test, as small ticks along the top so the player sees them coming.
    g.fillStyle = 'rgba(236,230,214,0.5)';
    for (const b of bays) if (b.v && b.v.depart < END) { const x = X(b.v.depart); g.beginPath(); g.moveTo(x - 3, T + 1); g.lineTo(x + 3, T + 1); g.lineTo(x, T + 6); g.closePath(); g.fill(); }
    g.strokeStyle = '#3a4f4a'; g.lineWidth = 1; g.strokeRect(L + 0.5, T + 0.5, pw - 1, ph - 1);
    g.fillStyle = '#9fb0a6'; g.font = "11.5px 'Figtree', 'Segoe UI', system-ui, sans-serif"; g.textAlign = 'right'; g.textBaseline = 'middle';
    for (const kw of [0, target]) g.fillText(String(kw), L - 4, Y(kw));
    g.textAlign = 'center'; g.textBaseline = 'top';
    for (const [s, label] of [[RAMP / 2, 'ramp'], [(RAMP + HOLD_END) / 2, 'hold'], [(HOLD_END + END) / 2, 'restore']] as const) g.fillText(loc(label), X(s), T + ph + 4);
    if (trace.length > 1) {
      g.strokeStyle = '#5fc4b8'; g.lineWidth = 2.2; g.lineJoin = 'round'; g.beginPath(); trace.forEach(([s, kw], i) => (i ? g.lineTo(X(s), Y(kw)) : g.moveTo(X(s), Y(kw)))); g.stroke();
      const [s, kw] = trace[trace.length - 1]; g.fillStyle = '#e8fffb'; g.beginPath(); g.arc(X(s), Y(kw), 3, 0, Math.PI * 2); g.fill();
    }
    if (running || finished) { g.strokeStyle = 'rgba(236,230,214,0.35)'; g.beginPath(); g.moveTo(X(t) + 0.5, T); g.lineTo(X(t) + 0.5, T + ph); g.stroke(); }
  };

  const step = (dt: number): void => {
    t = Math.min(END, t + dt);
    for (const b of bays) {
      b.flash = Math.max(0, b.flash - dt);
      if (b.v) {
        const v = b.v; v.soc = Math.min(1, v.soc + v.fill * LEVEL[b.level] * dt);
        if (t >= v.depart) {
          const short = v.soc < v.goal - 0.004; sound.play(short ? 'hornSad' : 'horn');
          if (short) { b.shorts++; shorts++; b.flash = 2.5; }
          left++; b.v = null; b.level = 0; b.back = t + 2.5 + rng.next() * 1.5;
        }
      } else if (t >= b.back) {
        // A fresh arrival with the whole night ahead: it can wait as long as the test lasts.
        const v = vehicle(rng, b.bus, Math.round(END + 15 + rng.next() * 30), END); v.soc = Math.min(v.soc, 0.35); b.v = v; b.level = 0;
      }
    }
    measured += (actual() - measured) * Math.min(1, dt / METER_TAU);
    const ok = Math.abs(measured - target) <= target * BAND;
    if (ok && firstIn < 0) firstIn = t;
    if (t > RAMP && t <= HOLD_END && ok) inBand += dt;
    if (t >= END - 1.5) restoreOk = measured <= target * BAND;
    if (!trace.length || t - trace[trace.length - 1][0] > 0.08) trace.push([t, measured]);
  };
  const snd = testSounds();
  const paintHud = (): void => {
    const phase = !running && !finished ? 'Ready' : finished ? 'Test over' : t < RAMP ? 'Ramp' : t < HOLD_END ? 'Hold' : 'Restore';
    const rem = !running && !finished ? END : finished ? 0 : t < RAMP ? RAMP - t : t < HOLD_END ? HOLD_END - t : END - t;
    phEl.textContent = loc(phase); tmEl.textContent = `${Math.ceil(rem)} s`; root.dataset.phase = phase.toLowerCase().replace(' ', '-');
    cutEl.textContent = String(Math.round(Math.max(0, measured)));
    const ok = Math.abs(measured - target) <= target * BAND; cutEl.classList.toggle('ok', ok && t > 0 && t <= HOLD_END);
    snd.update(phase, rem, running && t > RAMP && t <= HOLD_END ? ok : null);
    needle.style.left = `${(Math.max(0, Math.min(yMax, measured)) / yMax) * 100}%`;
  };
  const finish = (): void => {
    finished = true; running = false; btns.forEach((b) => (b.disabled = true));
    const held = inBand / (HOLD_END - RAMP);
    const late = firstIn < 0 || firstIn > RAMP;
    const score = Math.max(0, Math.min(1, held - 0.15 * Math.min(4, shorts) - (late ? 0.1 : 0) - (restoreOk ? 0 : 0.1)));
    const bits = [loc`You held the cut for ${Math.round(held * 100)}% of the test`];
    const shortBays = bays.map((b, i) => (b.shorts ? i + 1 : 0)).filter(Boolean);
    if (shortBays.length) bits.push(loc`${shorts === 1 ? loc('one vehicle') : loc`${shorts} vehicles`} left short of charge (bay ${shortBays.join(loc(' and '))})`);
    else if (left) bits.push(loc`all ${left} departures left charged`);
    if (late && firstIn >= 0) bits.push(loc('the ramp was late')); else if (firstIn < 0) bits.push(loc('the cut never reached the band'));
    if (!restoreOk) bits.push(loc('the load was not back in time'));
    paintBays(); paintHud(); draw();
    opts.done(Math.round(score * 100) / 100, `${bits.join('; ')}.`);
  };
  const loop = (now: number): void => {
    raf = requestAnimationFrame(loop); let dt = Math.min(0.5, (now - last) / 1000); last = now;
    if (running) { while (dt > 0 && t < END) { const d = Math.min(0.05, dt); step(d); dt -= d; } if (t >= END) finish(); }
    paintBays(); paintHud(); draw();
    if (finished) cancelAnimationFrame(raf);
  };

  const onStart = (): void => { if (running || finished) return; running = true; startEl.hidden = true; btns.forEach((b) => (b.disabled = false)); last = performance.now(); };
  const onClick = (e: Event): void => { const b = (e.target as HTMLElement).closest<HTMLElement>('.qc-bay'); if (b) cycle(Number(b.dataset.i)); };
  const onKey = (e: KeyboardEvent): void => { const n = Number(e.key); if (n >= 1 && n <= BAYS && running) { e.preventDefault(); e.stopPropagation(); cycle(n - 1); } };
  $<HTMLButtonElement>('.qc-start button').addEventListener('click', onStart);
  root.addEventListener('pointerdown', onClick);
  window.addEventListener('keydown', onKey, true);
  paintBays(); paintHud(); last = performance.now(); raf = requestAnimationFrame(loop);

  return () => { cancelAnimationFrame(raf); running = false; window.removeEventListener('keydown', onKey, true); root.removeEventListener('pointerdown', onClick); root.remove(); };
};

function esc(s: string): string { return s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`); }
