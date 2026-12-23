// The meter job at an industrial site, done by your own people instead of a hired installer.
// Three current-transformer clamps must sit on the phase their meter input takes its voltage from, arrow toward the
// load. A clamp on the wrong phase reads about minus half that phase (120° out), a reversed clamp reads negative.
// The player only sees the readings after energising, and has three checks and 45 seconds.
import { loc, show } from '../i18n/i18n.ts';
import { Rng } from '../sim/rng.ts';
import type { QualGame } from './qualTypes.ts';
import { sound } from './sound.ts';
import './qualMeter.css';

const TIME = 45, CHECKS = 3;
const CABLE_X = [90, 200, 310]; const CLAMP_Y = 128;
const PHASE_COL = ['#8a5a36', '#2b2b2b', '#8e9396']; // brown, black, grey: the Nordic phase colours
const TAG_COL = ['#f0c36c', '#6fc7b8', '#e0869a']; // clamp 1, 2, 3 and their meter inputs
const INPUT_Y = [92, 128, 164];

interface Clamp { cable: number; down: boolean }

export const meterGame: QualGame = (host, opts) => {
  const rng = new Rng(opts.seed * 7 + 3);
  // Per-phase load: uneven enough that the readings tell the phases apart.
  let w: number[] = [];
  for (let k = 0; k < 20; k++) {
    w = [0, 1, 2].map(() => 0.7 + rng.next() * 0.6); const s = w.reduce((a, b) => a + b, 0); w = w.map((x) => x / s);
    const sorted = [...w].sort((a, b) => a - b); if (sorted[1] - sorted[0] > 0.04 && sorted[2] - sorted[1] > 0.04) break;
  }
  const load = w.map((x) => x * opts.mw);
  // Clamp i belongs on cable i, arrow down. Start scrambled, with at least two clamps wrong.
  let clamps: Clamp[] = [];
  for (let k = 0; k < 50; k++) {
    const perm = [0, 1, 2]; for (let i = 2; i > 0; i--) { const j = Math.floor(rng.next() * (i + 1)); [perm[i], perm[j]] = [perm[j], perm[i]]; }
    clamps = perm.map((c) => ({ cable: c, down: rng.next() < 0.5 }));
    if (clamps.filter((c, i) => c.cable !== i || !c.down).length >= 2 && clamps.some((c, i) => c.cable !== i)) break;
  }
  const big = opts.mw >= 1; const unit = big ? loc('MW') : 'kW'; const f = (v: number) => show(big ? v.toFixed(2) : (v * 1000).toFixed(0));
  const sign = (v: number) => `${v < 0 ? '−' : '+'}${f(Math.abs(v))}`;
  const readOf = (i: number, cs = clamps) => { const c = cs[i]; return load[c.cable] * (c.cable === i ? 1 : -0.5) * (c.down ? 1 : -1); };

  let checksLeft = CHECKS; let reading: number[] | null = null; let stale = false; let over = false; let left = TIME; const t0 = performance.now();
  const siteWord = opts.site.split(' ').slice(-1)[0] || loc('site');
  const root = document.createElement('div'); root.className = 'qm';
  root.innerHTML = loc`
    <div class="qm-top"><span class="qm-plaque">Clamp each phase to the meter input with the same number. Arrows point the way power flows: down, from the grid to the ${esc(siteWord)}. Click a clamp to turn it, drag it to another cable to swap.</span></div>
    <div class="qm-say"><b>${esc(opts.contact)}:</b> <i>“The old meter came off this morning. Our electrician says the rest is up to you.”</i></div>
    <svg class="qm-board" viewBox="0 0 600 232" width="600" height="232"></svg>
    <div class="qm-foot"><span class="qm-checks"></span><span class="qm-time"></span><span class="qm-msg"></span><button class="qm-go">Energise and check</button></div>`;
  host.appendChild(root);
  const svg = root.querySelector('svg')!, msg = root.querySelector<HTMLElement>('.qm-msg')!, go = root.querySelector<HTMLButtonElement>('.qm-go')!;
  const checksEl = root.querySelector<HTMLElement>('.qm-checks')!, timeEl = root.querySelector<HTMLElement>('.qm-time')!;

  let drag: { i: number; x0: number; dx: number; moved: boolean } | null = null;
  function draw(): void {
    const p: string[] = [];
    p.push(`<defs><linearGradient id="qmMeter" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2c3b37"/><stop offset="1" stop-color="#18221f"/></linearGradient>
      <marker id="qmArr" viewBox="0 0 10 10" refX="5" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="#ece6d6"/></marker></defs>`);
    // Supply and load ends.
    p.push(loc`<rect x="40" y="20" width="320" height="8" rx="2" fill="#4a5a55"/><text x="200" y="14" class="lb" text-anchor="middle">▼ From the grid</text>`);
    p.push(loc`<rect x="40" y="206" width="320" height="18" rx="3" fill="#3b4a46"/><text x="200" y="219" class="lb dark" text-anchor="middle">To the ${esc(siteWord)}  ▼</text>`);
    CABLE_X.forEach((x, k) => {
      p.push(`<line x1="${x}" y1="24" x2="${x}" y2="206" stroke="#0c1312" stroke-width="11" stroke-linecap="round"/><line x1="${x}" y1="24" x2="${x}" y2="206" stroke="${PHASE_COL[k]}" stroke-width="8"/>`);
      p.push(`<rect x="${x - 34}" y="38" width="68" height="38" rx="4" fill="#141d1cee" stroke="#6d5a2c"/><text x="${x}" y="55" class="ph" text-anchor="middle">L${k + 1}</text><text x="${x}" y="70" class="lb" text-anchor="middle">${f(load[k])} ${unit}</text>`);
    });
    // Meter box with three inputs; each input takes its voltage from the phase with the same number.
    p.push(`<rect x="410" y="20" width="178" height="204" rx="8" fill="url(#qmMeter)" stroke="#6d5a2c" stroke-width="1.5"/><rect x="414" y="24" width="170" height="196" rx="6" fill="none" stroke="#f0c36c44"/>`);
    p.push(loc`<text x="499" y="46" class="mt" text-anchor="middle">Meter</text>`);
    INPUT_Y.forEach((y, i) => {
      const r = reading ? reading[i] : null; const ok = reading && clamps[i].cable === i && clamps[i].down;
      p.push(loc`<circle cx="418" cy="${y}" r="6" fill="${TAG_COL[i]}" stroke="#0c1312" stroke-width="1.5"/><text x="432" y="${y + 4.5}" class="in">${i + 1} · V from L${i + 1}</text>`);
      p.push(`<text x="578" y="${y + 4.5}" class="rd ${r === null ? 'off' : stale ? 'stale' : ok ? 'good' : 'bad'}" text-anchor="end">${r === null ? '— —' : sign(r)}</text>`);
    });
    const total = reading ? reading.reduce((a, b) => a + b, 0) : null;
    p.push(loc`<line x1="424" y1="184" x2="574" y2="184" stroke="#6d5a2c"/><text x="430" y="205" class="in">Total</text>`);
    p.push(`<text x="578" y="206" class="tot ${total === null ? 'off' : stale ? 'stale' : Math.abs(total - opts.mw) < 1e-6 ? 'good' : 'bad'}" text-anchor="end">${total === null ? loc('not energised') : `${sign(total)} ${unit}`}</text>`);
    // Wires from each clamp to its input, then the clamps on top.
    clamps.forEach((c, i) => {
      const x = CABLE_X[c.cable] + (drag?.i === i ? drag.dx : 0) + 14 + i * 3; const lane = 162 + i * 13; const ix = 380 + i * 8;
      const d = `M${x},${CLAMP_Y + 20} V${lane - 6} Q${x},${lane} ${x + 6},${lane} H${ix - 6} Q${ix},${lane} ${ix},${lane - 6} V${INPUT_Y[i] + 6} Q${ix},${INPUT_Y[i]} ${ix + 6},${INPUT_Y[i]} H412`;
      p.push(`<path d="${d}" fill="none" stroke="#0c1312" stroke-width="4.5"/><path d="${d}" fill="none" stroke="${TAG_COL[i]}" stroke-width="2.2" stroke-dasharray="${i === 1 ? '6 3' : i === 2 ? '2 3' : 'none'}"/>`);
    });
    clamps.forEach((c, i) => {
      const x = CABLE_X[c.cable] + (drag?.i === i ? drag.dx : 0); const y = CLAMP_Y;
      p.push(`<g class="clamp${drag?.i === i ? ' lift' : ''}" data-i="${i}" transform="translate(${x},${y})">
        <rect x="-22" y="-20" width="44" height="40" rx="9" fill="#1d2826" stroke="${TAG_COL[i]}" stroke-width="3"/>
        <rect x="-16" y="-14" width="32" height="28" rx="6" fill="none" stroke="#ffffff22"/>
        <line x1="0" y1="${c.down ? -11 : 11}" x2="0" y2="${c.down ? 7 : -7}" stroke="#ece6d6" stroke-width="2.6" marker-end="url(#qmArr)"/>
        <circle cx="-14" cy="-13" r="8" fill="${TAG_COL[i]}" stroke="#0c1312" stroke-width="1.2"/><text x="-14" y="-9" class="num" text-anchor="middle">${i + 1}</text></g>`);
    });
    svg.innerHTML = p.join('');
    checksEl.innerHTML = loc`Checks ${Array.from({ length: CHECKS }, (_, k) => `<i class="${k < checksLeft ? 'on' : ''}"></i>`).join('')}`;
    paintTime();
    go.disabled = over;
  }

  function paintTime(): void { const t = `${Math.max(0, Math.ceil(left))} s`; if (timeEl.textContent !== t) timeEl.textContent = t; timeEl.classList.toggle('low', left <= 10); }
  const right = () => clamps.every((c, i) => c.cable === i && c.down);
  function finish(passedOnCheck: number): void {
    if (over) return; over = true; clearInterval(tick); draw();
    const used = Math.min(TIME, (performance.now() - t0) / 1000); let score: number; let note: string;
    const total = clamps.reduce((a, _, i) => a + readOf(i), 0); const pct = Math.round((total / opts.mw) * 100);
    if (passedOnCheck) {
      score = Math.max(0.4, 1 - 0.15 * (passedOnCheck - 1) - 0.1 * (used / TIME));
      note = passedOnCheck === 1 ? loc`Clean job: the meter read the full load on the first check, in ${Math.max(1, Math.round(used))} ${Math.round(used) <= 1 ? 'second' : 'seconds'}.` : loc`The meter read the full load on check ${passedOnCheck} of ${CHECKS}, after some rewiring.`;
    } else {
      const good = clamps.filter((c, i) => c.cable === i && c.down).length; const phase = clamps.filter((c, i) => c.cable !== i).length; const rev = clamps.filter((c, i) => c.cable === i && !c.down).length;
      score = 0.12 * good;
      const bits = [phase ? loc`${words(phase)} ${phase === 1 ? 'clamp was' : 'clamps were'} on the wrong phase` : '', rev ? loc`${words(rev)} ${rev === 1 ? 'clamp was' : 'clamps were'} on backwards` : ''].filter(Boolean);
      note = loc`${cap(bits.join(loc(' and ')))}; the meter read ${pct}% of the load.`;
    }
    msg.textContent = passedOnCheck ? loc('Reads true. The test can go ahead.') : left <= 0 ? loc('Out of time.') : loc('Out of checks.');
    msg.className = `qm-msg ${passedOnCheck ? 'good' : 'bad'}`;
    doneTimer = window.setTimeout(() => opts.done(Math.round(score * 100) / 100, note), 1400);
  }
  let doneTimer = 0;
  go.addEventListener('click', () => {
    if (over || checksLeft <= 0) return; checksLeft--; reading = clamps.map((_, i) => readOf(i)); stale = false; sound.play('thump');
    if (right()) { draw(); finish(CHECKS - checksLeft); return; }
    window.setTimeout(() => { if (!over) sound.play('buzz'); }, 380);
    msg.textContent = checksLeft ? loc('Something reads wrong. Look at each input.') : ''; msg.className = 'qm-msg bad';
    draw(); if (!checksLeft) finish(0);
  });
  let lastTick = Infinity;
  const tick = window.setInterval(() => { if (over) return; left = TIME - (performance.now() - t0) / 1000; const sec = Math.ceil(left); if (sec <= 3 && sec >= 1 && sec < lastTick) { lastTick = sec; sound.play('tick'); } if (left <= 0) { left = 0; reading = clamps.map((_, i) => readOf(i)); stale = false; finish(right() ? CHECKS - checksLeft + 1 : 0); return; } paintTime(); }, 250);

  // Pointer: a click turns the clamp, a drag moves it to another cable (swapping with the clamp there).
  const toSvgX = (e: PointerEvent) => { const r = svg.getBoundingClientRect(); return ((e.clientX - r.left) / r.width) * 600; };
  const onDown = (e: PointerEvent) => {
    if (over) return; const g = (e.target as Element).closest<SVGGElement>('.clamp'); if (!g) return;
    drag = { i: Number(g.dataset.i), x0: toSvgX(e), dx: 0, moved: false }; svg.setPointerCapture(e.pointerId); e.preventDefault();
  };
  const onMove = (e: PointerEvent) => { if (!drag) return; drag.dx = toSvgX(e) - drag.x0; if (Math.abs(drag.dx) > 6) drag.moved = true; if (drag.moved) draw(); };
  const onUp = (e: PointerEvent) => {
    if (!drag) return; const d = drag; drag = null; try { svg.releasePointerCapture(e.pointerId); } catch { /* already released */ }
    const c = clamps[d.i]; sound.play('clamp');
    if (!d.moved) c.down = !c.down;
    else {
      const x = CABLE_X[c.cable] + d.dx; let best = c.cable; let bd = Infinity; CABLE_X.forEach((cx, k) => { const dd = Math.abs(cx - x); if (dd < bd) { bd = dd; best = k; } });
      if (best !== c.cable && bd < 60) { const other = clamps.find((o) => o.cable === best); if (other) other.cable = c.cable; c.cable = best; }
    }
    if (reading) stale = true; if (!over) { msg.textContent = reading ? loc('Readings are from the last check.') : ''; msg.className = 'qm-msg'; } draw();
  };
  svg.addEventListener('pointerdown', onDown); svg.addEventListener('pointermove', onMove); svg.addEventListener('pointerup', onUp); svg.addEventListener('pointercancel', onUp);
  draw();
  return () => { over = true; clearInterval(tick); clearTimeout(doneTimer); svg.removeEventListener('pointerdown', onDown); svg.removeEventListener('pointermove', onMove); svg.removeEventListener('pointerup', onUp); svg.removeEventListener('pointercancel', onUp); root.remove(); };
};

function esc(s: string): string { return s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`); }
function words(n: number): string { return [loc('no'), loc('one'), loc('two'), loc('three')][n] ?? String(n); }
function cap(s: string): string { return s.charAt(0).toUpperCase() + s.slice(1); }
