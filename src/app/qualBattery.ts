// The grid battery's FCR-N (frequency containment reserve, normal operation) prequalification, run by your own people: the system operator's test
// signal steps the grid frequency up and down, and the battery must answer in proportion (full export at 49.90 Hz,
// full import at 50.10 Hz, the FCR-N droop) inside a tolerance band. The catch is the charge: the test leans on under-frequency, so a
// battery that follows the middle of the band runs flat before the end. Riding the low edge of the band saves charge,
// but the signal jitters, so ride it too close and you drop out. Scored on time in band, minus time with the charge
// outside the safe zone.
import { loc, show } from '../i18n/i18n.ts';
import { Rng } from '../sim/rng.ts';
import type { QualGame } from './qualTypes.ts';
import { sound } from './sound.ts';
import { testSounds } from './qualSound.ts';
import './qualBattery.css';

const END = 40, SETTLE = 2, TAIL = 3; // seconds: settle at 50 Hz, the signal steps, then back to 50 Hz
const FULL_HZ = 0.1, DEAD_HZ = 0.01, TOL = 0.24, GRACE = 1.8, TAU = 0.25;
const SAFE_LO = 0.2, SAFE_HI = 0.8, HARD_LO = 0.04, HARD_HI = 0.96;

interface Step { t0: number; dev: number } // dev: frequency minus 50, Hz

/** The test signal: mostly dips below 50 Hz, a couple of rises, leaning hard enough that a centred battery runs flat. */
function makeSignal(rng: Rng): { steps: Step[]; lean: number } {
  const t1 = END - TAIL, n = 8, len = (t1 - SETTLE) / n;
  for (let tries = 0; ; tries++) {
    const devs = Array.from({ length: n }, () => (rng.next() < 0.68 ? -(0.03 + rng.next() * 0.07) : 0.02 + rng.next() * 0.05));
    devs.forEach((d, i) => (devs[i] = Math.round(d * 200) / 200));
    const lean = devs.reduce((s, d) => s + Math.max(-1, Math.min(1, -d / FULL_HZ)), 0) / n;
    const rises = devs.filter((d) => d > 0).length;
    if ((lean >= 0.3 && lean <= 0.44 && rises >= 2 && devs.some((d) => d <= -0.085)) || tries > 300) {
      const steps: Step[] = [{ t0: 0, dev: 0 }, ...devs.map((dev, i) => ({ t0: SETTLE + i * len, dev })), { t0: t1, dev: 0 }];
      return { steps, lean };
    }
  }
}

export const batteryGame: QualGame = (host, opts) => {
  const rng = new Rng(opts.seed * 13 + 5);
  const pmax = Math.max(50, Math.round(opts.mw * 1000)); // kW
  const { steps, lean } = makeSignal(rng);
  const sigTime = END - TAIL - SETTLE;
  let soc = 0.5 + rng.next() * 0.08;
  // Drain per second at full export: following the middle of the band ends near empty, the low edge ends near 30%.
  const drain = (soc - 0.16) / (lean * sigTime); // following the middle of the band ends a little under the safe zone
  const wob = [rng.next() * 6, rng.next() * 6];

  const root = document.createElement('div'); root.className = 'qb';
  root.innerHTML = loc`
    <div class="qb-top">
      <div class="qb-brief"><b>Frequency reserve test</b><span>Follow the signal inside the gold band. Keep the charge between ${SAFE_LO * 100} and ${SAFE_HI * 100}%.</span></div>
      <div class="qb-phase"><span class="ph">Ready</span><span class="tm">${END} s</span></div>
    </div>
    <p class="qb-quote"><span class="gem"></span><span><b>${esc(opts.contact)}:</b> <q>Long dips drain it. Ride the low edge of the band.</q></span></p>
    <div class="qb-mid">
      <div class="qb-trace"><canvas></canvas><div class="qb-start"><button type="button">Start test</button><small>Drag the lever, or press ↑ and ↓, to set the battery’s power.</small></div></div>
      <div class="qb-lever"><span class="end top">Export</span><div class="qb-track"><i class="zero"></i><i class="band"></i><i class="req"></i><b class="knob"><span></span></b></div><span class="end bot">Import</span></div>
    </div>
    <div class="qb-low">
      <div class="qb-plq qb-freq"><small>Grid frequency</small><strong class="hz">50.00</strong><span class="unit">Hz</span><div class="qb-scale"><i class="mid"></i><i class="mk"></i></div></div>
      <div class="qb-plq qb-soc"><small>Battery charge</small><strong class="pc">50</strong><span class="unit">%</span><div class="qb-cell"><i class="safe"></i><i class="fill"></i></div></div>
      <div class="qb-plq qb-held"><small>In the band</small><span class="gem"></span><div class="qb-bar"><i></i></div><span class="st">Waiting</span></div>
    </div>`;
  host.appendChild(root);

  const $ = <T extends Element>(s: string) => root.querySelector<T>(s)!;
  const canvas = $<HTMLCanvasElement>('canvas'); const g = canvas.getContext('2d')!;
  const track = $<HTMLElement>('.qb-track'), knob = $<HTMLElement>('.knob'), knobTx = $<HTMLElement>('.knob span');
  const bandEl = $<HTMLElement>('.qb-track .band'), reqEl = $<HTMLElement>('.qb-track .req');
  const phEl = $<HTMLElement>('.ph'), tmEl = $<HTMLElement>('.tm'), hzEl = $<HTMLElement>('.hz'), mkEl = $<HTMLElement>('.qb-scale .mk');
  const pcEl = $<HTMLElement>('.pc'), fillEl = $<HTMLElement>('.qb-cell .fill'), heldBar = $<HTMLElement>('.qb-bar i'), heldSt = $<HTMLElement>('.qb-held .st'), startEl = $<HTMLElement>('.qb-start');
  $<HTMLElement>('.qb-cell .safe').style.cssText = `left:${SAFE_LO * 100}%;width:${(SAFE_HI - SAFE_LO) * 100}%`;

  let running = false, finished = false, t = 0, last = 0, raf = 0;
  let set = 0, power = 0; // setpoint and delivered power, as a share of pmax (+ export, - import)
  let inBand = 0, counted = 0, outside = 0, flat = 0, ok = false;
  const trace: [number, number][] = [];
  const snd = testSounds(); let hum: ReturnType<typeof sound.hum> | null = null; // the battery's inverter hum follows the power it delivers

  const stepAt = (s: number): Step => { let k = steps[0]; for (const st of steps) if (st.t0 <= s) k = st; return k; };
  const devAt = (s: number): number => { const st = stepAt(s); return st.dev === 0 ? 0 : st.dev + 0.0045 * Math.sin(s * 2.3 + wob[0]) + 0.003 * Math.sin(s * 5.1 + wob[1]); };
  const required = (dev: number): number => (Math.abs(dev) <= DEAD_HZ ? 0 : Math.max(-1, Math.min(1, -dev / FULL_HZ)));
  const sinceStep = (s: number): number => s - stepAt(s).t0;

  const step = (dt: number): void => {
    t = Math.min(END, t + dt);
    power += (set - power) * Math.min(1, dt / TAU);
    if (soc <= HARD_LO) power = Math.min(power, 0); if (soc >= HARD_HI) power = Math.max(power, 0);
    soc = Math.max(0, Math.min(1, soc - power * drain * dt));
    const req = required(devAt(t));
    ok = Math.abs(power - req) <= TOL;
    if (sinceStep(t) > GRACE) { counted += dt; if (ok) inBand += dt; }
    if (soc < SAFE_LO || soc > SAFE_HI) outside += dt;
    if (soc <= HARD_LO || soc >= HARD_HI) flat += dt;
    if (!trace.length || t - trace[trace.length - 1][0] > 0.08) trace.push([t, power]);
  };

  const dims = (): { w: number; h: number } => { const w = canvas.clientWidth, h = canvas.clientHeight; const dpr = window.devicePixelRatio || 1; if (canvas.width !== Math.round(w * dpr)) { canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr); } g.setTransform(dpr, 0, 0, dpr, 0, 0); return { w, h }; };
  const draw = (): void => {
    const { w, h } = dims(); const L = 40, R = 8, T = 8, B = 20; const pw = w - L - R, ph = h - T - B;
    const X = (s: number) => L + (s / END) * pw, Y = (p: number) => T + ph / 2 - (Math.max(-1.1, Math.min(1.1, p)) / 1.1) * (ph / 2);
    g.clearRect(0, 0, w, h);
    g.fillStyle = '#0d1514'; g.fillRect(L, T, pw, ph);
    g.strokeStyle = '#26373a'; g.lineWidth = 1; g.beginPath(); g.moveTo(L, Y(0) + 0.5); g.lineTo(L + pw, Y(0) + 0.5); g.stroke();
    // The required power: a band, and the dashed middle line. Sampled so the jitter shows.
    // Upcoming steps stay hidden: the operator does not announce them.
    const horizon = finished ? END : running ? t : 0;
    if (horizon > 0) {
    g.fillStyle = 'rgba(240,195,108,0.2)'; g.beginPath();
    const pts: [number, number][] = []; for (let s = 0; s < horizon; s += 0.1) pts.push([s, required(devAt(s))]); pts.push([horizon, required(devAt(horizon))]);
    pts.forEach(([s, r], i) => (i ? g.lineTo(X(s), Y(r + TOL)) : g.moveTo(X(s), Y(r + TOL))));
    for (let i = pts.length - 1; i >= 0; i--) g.lineTo(X(pts[i][0]), Y(pts[i][1] - TOL)); g.closePath(); g.fill();
    g.strokeStyle = 'rgba(240,195,108,0.85)'; g.lineWidth = 1.2; g.setLineDash([5, 4]); g.beginPath();
    pts.forEach(([s, r], i) => (i ? g.lineTo(X(s), Y(r)) : g.moveTo(X(s), Y(r)))); g.stroke(); g.setLineDash([]);
    }
    g.strokeStyle = '#3a4f4a'; g.strokeRect(L + 0.5, T + 0.5, pw - 1, ph - 1);
    g.fillStyle = '#9fb0a6'; g.font = "11.5px 'Figtree', 'Segoe UI', system-ui, sans-serif"; g.textAlign = 'right'; g.textBaseline = 'middle';
    g.fillText(`+${pmax}`, L - 4, Y(1)); g.fillText('0', L - 4, Y(0)); g.fillText(`−${pmax}`, L - 4, Y(-1));
    g.textAlign = 'center'; g.textBaseline = 'top';
    g.fillText(loc('settle'), X(SETTLE / 2), T + ph + 4); g.fillText(loc('test signal'), X((SETTLE + END - TAIL) / 2), T + ph + 4); g.fillText('50 Hz', X(END - TAIL / 2), T + ph + 4);
    if (trace.length > 1) {
      g.strokeStyle = '#5fc4b8'; g.lineWidth = 2.2; g.lineJoin = 'round'; g.beginPath(); trace.forEach(([s, p], i) => (i ? g.lineTo(X(s), Y(p)) : g.moveTo(X(s), Y(p)))); g.stroke();
      const [s, p] = trace[trace.length - 1]; g.fillStyle = '#e8fffb'; g.beginPath(); g.arc(X(s), Y(p), 3, 0, Math.PI * 2); g.fill();
    }
    if (running || finished) { g.strokeStyle = 'rgba(236,230,214,0.35)'; g.beginPath(); g.moveTo(X(t) + 0.5, T); g.lineTo(X(t) + 0.5, T + ph); g.stroke(); }
  };

  // The lever: +1 at the top of the track, -1 at the bottom.
  const pos = (p: number): string => `${((1 - p) / 2) * 100}%`;
  const paint = (): void => {
    const phase = !running && !finished ? 'Ready' : finished ? 'Test over' : t < SETTLE ? 'Settle' : t < END - TAIL ? 'Signal' : 'Back to 50';
    phEl.textContent = loc(phase); tmEl.textContent = `${Math.ceil(!running && !finished ? END : END - t)} s`; root.dataset.phase = phase.toLowerCase().replace(/ /g, '-');
    const dev = devAt(t), req = required(dev);
    hzEl.textContent = show((50 + dev).toFixed(2)); mkEl.style.left = `${(Math.max(-0.125, Math.min(0.125, dev)) / 0.25 + 0.5) * 100}%`;
    root.querySelector('.qb-freq')!.classList.toggle('low', dev < -DEAD_HZ); root.querySelector('.qb-freq')!.classList.toggle('high', dev > DEAD_HZ);
    bandEl.style.top = pos(Math.min(1, req + TOL)); bandEl.style.bottom = `${(1 - (1 - Math.max(-1, req - TOL)) / 2) * 100}%`; reqEl.style.top = pos(req);
    knob.style.top = pos(set); knobTx.textContent = `${set > 0.005 ? '+' : set < -0.005 ? '−' : ''}${Math.round(Math.abs(set) * pmax)}`;
    knob.classList.toggle('in', (running || finished) && Math.abs(set - req) <= TOL);
    pcEl.textContent = String(Math.round(soc * 100)); fillEl.style.width = `${soc * 100}%`;
    root.dataset.soc = soc <= HARD_LO || soc >= HARD_HI ? 'flat' : soc < SAFE_LO || soc > SAFE_HI ? 'out' : 'safe';
    const held = counted > 0 ? inBand / counted : 0; heldBar.style.width = `${held * 100}%`;
    const live = running && t >= SETTLE; root.dataset.ok = live ? (sinceStep(t) <= GRACE ? 'grace' : ok ? 'yes' : 'no') : 'idle';
    heldSt.textContent = !running && !finished ? loc('Waiting') : finished ? loc('Done') : !live ? loc('Settling') : sinceStep(t) <= GRACE ? loc('Ramping') : ok ? loc('In band') : loc('Outside');
    snd.update(phase, t < SETTLE ? SETTLE - t : t < END - TAIL ? END - TAIL - t : END - t, live && sinceStep(t) > GRACE ? ok : null); hum?.set(power);
  };

  const finish = (): void => {
    finished = true; running = false; hum?.stop(); hum = null;
    const held = counted > 0 ? inBand / counted : 0;
    const score = Math.max(0, Math.min(1, held - Math.min(0.35, outside * 0.025) - Math.min(0.2, flat * 0.05)));
    const bits = [loc`You tracked the signal for ${Math.round(held * 100)}% of the test`];
    if (flat > 0.3) bits.push(loc`the battery hit its limit for ${Math.round(flat)} s`);
    else if (outside > 0.3) bits.push(loc`the charge left the safe zone for ${Math.round(outside)} s`);
    else bits.push(loc('the charge stayed in the safe zone'));
    paint(); draw();
    opts.done(Math.round(score * 100) / 100, `${bits.join('; ')}.`);
  };
  const loop = (now: number): void => {
    raf = requestAnimationFrame(loop); let dt = Math.min(0.5, (now - last) / 1000); last = now;
    if (running) { while (dt > 0 && t < END) { const d = Math.min(0.05, dt); step(d); dt -= d; } if (t >= END) finish(); }
    paint(); draw();
    if (finished) cancelAnimationFrame(raf);
  };

  const setFromY = (clientY: number): void => { const r = track.getBoundingClientRect(); const p = 1 - ((clientY - r.top) / r.height) * 2; set = Math.round(Math.max(-1, Math.min(1, p)) * 100) / 100; };
  let dragging = false;
  const onDown = (e: PointerEvent): void => { if (!running || finished) return; dragging = true; track.setPointerCapture(e.pointerId); setFromY(e.clientY); e.preventDefault(); };
  const onMove = (e: PointerEvent): void => { if (dragging && running) setFromY(e.clientY); };
  const onUp = (): void => { dragging = false; };
  const onKey = (e: KeyboardEvent): void => {
    if (!running) return; const d = e.key === 'ArrowUp' || e.key === 'w' ? 1 : e.key === 'ArrowDown' || e.key === 's' ? -1 : 0; if (!d) return;
    e.preventDefault(); e.stopPropagation(); set = Math.round(Math.max(-1, Math.min(1, set + d * (e.shiftKey ? 0.01 : 0.05))) * 100) / 100;
  };
  const onStart = (): void => { if (running || finished) return; running = true; startEl.hidden = true; root.classList.add('live'); hum = sound.hum(); last = performance.now(); };
  $<HTMLButtonElement>('.qb-start button').addEventListener('click', onStart);
  track.addEventListener('pointerdown', onDown); track.addEventListener('pointermove', onMove); track.addEventListener('pointerup', onUp); track.addEventListener('pointercancel', onUp);
  window.addEventListener('keydown', onKey, true);
  paint(); last = performance.now(); raf = requestAnimationFrame(loop);

  return () => {
    cancelAnimationFrame(raf); running = false; hum?.stop(); hum = null; window.removeEventListener('keydown', onKey, true);
    track.removeEventListener('pointerdown', onDown); track.removeEventListener('pointermove', onMove); track.removeEventListener('pointerup', onUp); track.removeEventListener('pointercancel', onUp);
    root.remove();
  };
};

function esc(s: string): string { return s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`); }
