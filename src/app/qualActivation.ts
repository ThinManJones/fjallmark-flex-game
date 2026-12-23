// The freezer warehouse's prequalification test, run by your own people: the system operator's test signal asks the
// site to cut a set load within a ramp window, hold it, then restore. The player switches cold-room compressors off
// and on by hand; a room left off too long warms past -18 °C and the goods are at risk. Scored on how much of the hold
// the measured cut stays inside the band, with penalties for a late ramp, a warm room and a slow restore.
import { loc, show } from '../i18n/i18n.ts';
import { Rng } from '../sim/rng.ts';
import type { QualGame } from './qualTypes.ts';
import { sound } from './sound.ts';
import { testSounds } from './qualSound.ts';
import './qualActivation.css';

const RAMP = 6, HOLD_END = 32, END = 36; // seconds of real time: ramp 0..6, hold 6..32, restore 32..36
const LIMIT = -18, FLOOR = -25, BAND = 0.1, SURGE = 0.3, SURGE_S = 1.5, METER_TAU = 0.5;

interface Room { kw: number; temp: number; warm: number; cool: number; on: boolean; surge: number; over: boolean; overs: number }

/** Compressor sizes for the target: several on/off subsets must land in the band, and none of the rooms alone. */
function makeRooms(rng: Rng, target: number): Room[] {
  for (let tries = 0; ; tries++) {
    const kw = Array.from({ length: 6 }, () => Math.round((target * (0.22 + rng.next() * 0.38)) / 5) * 5);
    let fits = 0;
    for (let m = 1; m < 64; m++) { let s = 0; for (let i = 0; i < 6; i++) if (m & (1 << i)) s += kw[i]; if (Math.abs(s - target) <= target * BAND * 0.8) fits++; }
    if ((fits >= 5 && Math.max(...kw) < target * 0.9) || tries > 200) {
      // One or two rooms start close to the limit (doors opened for a delivery), so no room can stay off for the whole hold.
      const warmIdx = new Set([Math.floor(rng.next() * 6), Math.floor(rng.next() * 6)]);
      return kw.map((k, i) => ({ kw: k, temp: warmIdx.has(i) ? -19.6 - rng.next() * 0.9 : -21.5 - rng.next() * 2.5, warm: 0.3 + rng.next() * 0.25, cool: 0.65 + rng.next() * 0.2, on: true, surge: 0, over: false, overs: 0 }));
    }
  }
}

const fan = `<svg viewBox="0 0 24 24" class="fan" aria-hidden="true"><circle cx="12" cy="12" r="2.2"/><path d="M12 9.8c0-4 1-6.6 3.4-6.6 2 0 2.3 2.4.6 4.2-1.2 1.2-2.6 1.8-4 2.4zM14.2 12c4 0 6.6 1 6.6 3.4 0 2-2.4 2.3-4.2.6-1.2-1.2-1.8-2.6-2.4-4zM12 14.2c0 4-1 6.6-3.4 6.6-2 0-2.3-2.4-.6-4.2 1.2-1.2 2.6-1.8 4-2.4zM9.8 12c-4 0-6.6-1-6.6-3.4 0-2 2.4-2.3 4.2-.6 1.2 1.2 1.8 2.6 2.4 4z"/></svg>`;

export const activationGame: QualGame = (host, opts) => {
  const rng = new Rng(opts.seed);
  const target = Math.round(opts.mw * 1000); // kW
  const rooms = makeRooms(rng, target);
  const yMax = Math.max(target * 1.6, rooms.reduce((s, r) => s + r.kw, 0) * 0.75);
  const root = document.createElement('div'); root.className = 'qa';
  root.innerHTML = loc`
    <div class="qa-top">
      <div class="qa-brief"><b>Activation test</b><span>Cut <em>${target} kW</em> in ${RAMP} s, hold it in the gold band, then restore. No room above ${LIMIT} °C.</span></div>
      <div class="qa-phase"><span class="ph">Ready</span><span class="tm">${END} s</span></div>
    </div>
    <p class="qa-quote"><span class="gem"></span><span><b>${esc(opts.contact)}:</b> <q>Rooms off by turns, please. The ice cream does not care about the grid.</q></span></p>
    <div class="qa-mid">
      <div class="qa-trace"><canvas></canvas><div class="qa-start"><button type="button">Start test</button><small>Click a room, or press 1 to 6, to switch its compressor.</small></div></div>
      <div class="qa-read"><small>Measured cut</small><strong class="cut">0</strong><span class="unit">kW</span><small class="tg">target ${target} ± ${Math.round(target * BAND)}</small><div class="qa-gauge"><i class="band"></i><i class="needle"></i></div></div>
    </div>
    <div class="qa-rooms">${rooms.map((r, i) => loc`<button type="button" class="qa-room" data-state="run" data-i="${i}" disabled><span class="nm">${fan}Room ${i + 1}</span><span class="tp"></span><span class="ln"><span class="kw">${r.kw} kW</span><span class="st">Running</span></span><span class="th"><i></i><b></b></span></button>`).join('')}</div>`;
  host.appendChild(root);

  const $ = <T extends Element>(s: string) => root.querySelector<T>(s)!;
  const canvas = $<HTMLCanvasElement>('canvas'); const g = canvas.getContext('2d')!;
  const btns = [...root.querySelectorAll<HTMLButtonElement>('.qa-room')];
  const phEl = $<HTMLElement>('.ph'), tmEl = $<HTMLElement>('.tm'), cutEl = $<HTMLElement>('.cut'), needle = $<HTMLElement>('.needle'), startEl = $<HTMLElement>('.qa-start');
  $<HTMLElement>('.band').style.cssText = `left:${((target * (1 - BAND)) / yMax) * 100}%;width:${((target * 2 * BAND) / yMax) * 100}%`;

  let running = false, finished = false, t = 0, last = 0, raf = 0, measured = 0;
  let inBand = 0, firstIn = -1, restoreOk = false;
  const trace: [number, number][] = [];

  const actual = (): number => rooms.reduce((s, r) => s + (r.on ? -r.surge * SURGE * r.kw : r.kw), 0);
  const toggle = (i: number): void => {
    if (!running || finished) return; const r = rooms[i]; r.on = !r.on; if (r.on) r.surge = 1; sound.play('relay'); paintRooms();
  };
  const paintRooms = (): void => rooms.forEach((r, i) => {
    const b = btns[i]; b.dataset.state = r.on ? 'run' : 'off';
    const risk = r.temp > LIMIT ? 'hot' : r.temp > LIMIT - 1.2 ? 'warm' : 'cold'; b.dataset.risk = risk;
    b.querySelector<HTMLElement>('.tp')!.textContent = `${show(r.temp.toFixed(1))} °C`;
    b.querySelector<HTMLElement>('.st')!.textContent = r.on ? (r.surge > 0 ? loc('Starting') : loc('On')) : loc('Off');
    // The thermometer: -25 at the bottom, -16 at the top, with the limit marked.
    b.querySelector<HTMLElement>('.th i')!.style.height = `${Math.max(0, Math.min(1, (r.temp - FLOOR) / 9)) * 100}%`;
  });
  const dims = (): { w: number; h: number } => { const w = canvas.clientWidth, h = canvas.clientHeight; const dpr = window.devicePixelRatio || 1; if (canvas.width !== Math.round(w * dpr)) { canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr); } g.setTransform(dpr, 0, 0, dpr, 0, 0); return { w, h }; };

  const draw = (): void => {
    const { w, h } = dims(); const L = 34, R = 8, T = 8, B = 20; const pw = w - L - R, ph = h - T - B;
    const X = (s: number) => L + (s / END) * pw, Y = (kw: number) => T + ph - (Math.max(-yMax * 0.1, Math.min(yMax, kw)) / yMax) * ph;
    g.clearRect(0, 0, w, h);
    g.fillStyle = '#0d1514'; g.fillRect(L, T, pw, ph);
    // Phases: ramp window, hold band, restore band near zero.
    g.fillStyle = 'rgba(127,178,201,0.08)'; g.fillRect(X(0), T, X(RAMP) - X(0), ph); g.fillRect(X(HOLD_END), T, X(END) - X(HOLD_END), ph);
    g.fillStyle = 'rgba(240,195,108,0.2)'; g.fillRect(X(RAMP), Y(target * (1 + BAND)), X(HOLD_END) - X(RAMP), Y(target * (1 - BAND)) - Y(target * (1 + BAND)));
    g.strokeStyle = 'rgba(240,195,108,0.85)'; g.lineWidth = 1.2; g.setLineDash([5, 4]); g.beginPath(); g.moveTo(X(0), Y(0)); g.lineTo(X(RAMP), Y(target)); g.lineTo(X(HOLD_END), Y(target)); g.lineTo(X(END), Y(0)); g.stroke(); g.setLineDash([]);
    g.fillStyle = 'rgba(240,195,108,0.12)'; g.fillRect(X(HOLD_END), Y(target * BAND), X(END) - X(HOLD_END), Y(-target * BAND * 0.01) - Y(target * BAND));
    // Axes and labels.
    g.strokeStyle = '#3a4f4a'; g.lineWidth = 1; g.strokeRect(L + 0.5, T + 0.5, pw - 1, ph - 1);
    g.fillStyle = '#9fb0a6'; g.font = "11.5px 'Figtree', 'Segoe UI', system-ui, sans-serif"; g.textAlign = 'right'; g.textBaseline = 'middle';
    for (const kw of [0, target]) g.fillText(String(kw), L - 4, Y(kw));
    g.textAlign = 'center'; g.textBaseline = 'top';
    for (const [s, label] of [[RAMP / 2, 'ramp'], [(RAMP + HOLD_END) / 2, 'hold'], [(HOLD_END + END) / 2, 'restore']] as const) g.fillText(loc(label), X(s), T + ph + 4);
    // The measured cut.
    if (trace.length > 1) {
      g.strokeStyle = '#5fc4b8'; g.lineWidth = 2.2; g.lineJoin = 'round'; g.beginPath(); trace.forEach(([s, kw], i) => (i ? g.lineTo(X(s), Y(kw)) : g.moveTo(X(s), Y(kw)))); g.stroke();
      const [s, kw] = trace[trace.length - 1]; g.fillStyle = '#e8fffb'; g.beginPath(); g.arc(X(s), Y(kw), 3, 0, Math.PI * 2); g.fill();
    }
    if (running || finished) { g.strokeStyle = 'rgba(236,230,214,0.35)'; g.beginPath(); g.moveTo(X(t) + 0.5, T); g.lineTo(X(t) + 0.5, T + ph); g.stroke(); }
  };

  const step = (dt: number): void => {
    t = Math.min(END, t + dt);
    for (const r of rooms) {
      r.temp = r.on ? Math.max(FLOOR, r.temp - r.cool * dt) : r.temp + r.warm * dt;
      r.surge = Math.max(0, r.surge - dt / SURGE_S);
      if (r.temp > LIMIT && !r.over) { r.over = true; r.overs++; } else if (r.temp <= LIMIT - 0.3) r.over = false;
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
    const left = !running && !finished ? END : finished ? 0 : t < RAMP ? RAMP - t : t < HOLD_END ? HOLD_END - t : END - t;
    phEl.textContent = loc(phase); tmEl.textContent = `${Math.ceil(left)} s`; root.dataset.phase = phase.toLowerCase().replace(' ', '-');
    cutEl.textContent = String(Math.round(Math.max(0, measured)));
    const ok = Math.abs(measured - target) <= target * BAND; cutEl.classList.toggle('ok', ok && t > 0 && t <= HOLD_END);
    snd.update(phase, left, running && t > RAMP && t <= HOLD_END ? ok : null);
    needle.style.left = `${(Math.max(0, Math.min(yMax, measured)) / yMax) * 100}%`;
  };
  const finish = (): void => {
    finished = true; running = false; btns.forEach((b) => (b.disabled = true));
    const held = inBand / (HOLD_END - RAMP); const overs = rooms.reduce((s, r) => s + r.overs, 0);
    const late = firstIn < 0 || firstIn > RAMP; const score = Math.max(0, Math.min(1, held - 0.12 * Math.min(4, overs) - (late ? 0.1 : 0) - (restoreOk ? 0 : 0.1)));
    const warmRooms = rooms.map((r, i) => (r.overs ? i + 1 : 0)).filter(Boolean);
    const bits = [loc`You held the cut for ${Math.round(held * 100)}% of the test`];
    if (warmRooms.length) bits.push(loc`${warmRooms.length === 1 ? loc`room ${warmRooms[0]}` : loc`rooms ${warmRooms.join(loc(' and '))}`} went over ${LIMIT} °C`);
    if (late && firstIn >= 0) bits.push(loc('the ramp was late')); else if (firstIn < 0) bits.push(loc('the cut never reached the band'));
    if (!restoreOk) bits.push(loc('the load was not back in time'));
    paintHud(); draw();
    opts.done(Math.round(score * 100) / 100, `${bits.join('; ')}.`);
  };
  const loop = (now: number): void => {
    raf = requestAnimationFrame(loop); let dt = Math.min(0.5, (now - last) / 1000); last = now;
    // Real time, in small steps, so a slow frame rate does not stretch the test.
    if (running) { while (dt > 0 && t < END) { const d = Math.min(0.05, dt); step(d); dt -= d; } if (t >= END) finish(); }
    paintRooms(); paintHud(); draw();
    if (finished) cancelAnimationFrame(raf);
  };

  const onStart = (): void => { if (running || finished) return; running = true; startEl.hidden = true; btns.forEach((b) => (b.disabled = false)); last = performance.now(); };
  const onClick = (e: Event): void => { const b = (e.target as HTMLElement).closest<HTMLElement>('.qa-room'); if (b) toggle(Number(b.dataset.i)); };
  const onKey = (e: KeyboardEvent): void => { const n = Number(e.key); if (n >= 1 && n <= 6 && running) { e.preventDefault(); e.stopPropagation(); toggle(n - 1); } };
  $<HTMLButtonElement>('.qa-start button').addEventListener('click', onStart);
  root.addEventListener('pointerdown', onClick);
  window.addEventListener('keydown', onKey, true);
  paintRooms(); paintHud(); last = performance.now(); raf = requestAnimationFrame(loop);

  return () => { cancelAnimationFrame(raf); running = false; window.removeEventListener('keydown', onKey, true); root.removeEventListener('pointerdown', onClick); root.remove(); };
};

function esc(s: string): string { return s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`); }
