// Finances window: a chart of every year, where the money came from and went, and the yearly table.
import { loc, show } from '../i18n/i18n.ts';
import type { Snapshot } from './protocol.ts';
import type { LedgerKey } from '../sim/sim.ts';
import { FINANCE, START_YEAR, END_YEAR } from '../sim/data.ts';
import { icon, money } from './ui.ts';

export const INCOME: [LedgerKey, string, string][] = [['winter', loc('Winter reserve'), '#7fb2c9'], ['tariff', loc('Tariff savings'), '#8fbf7a'], ['fast', loc('FCR'), '#e2a94b'], ['local', loc('Local flexibility'), '#ff7fb5'], ['conditional', loc('Conditional'), '#5fd0c0'], ['arbitrage', loc('Trading and balancing'), '#b79bff'], ['ventures', loc('Big projects'), '#e07b54'], ['grants', loc('Board bonuses'), '#e8d27a']];
const COSTS: [LedgerKey, string, string][] = [['staff', loc('Salaries'), '#d6583f'], ['capex', loc('Batteries and big projects'), '#b0703c'], ['upkeep', loc('Equipment and upkeep'), '#c98a5a'], ['recruit', loc('Signing customers'), '#d9a37a'], ['research', loc('Research'), '#9a8fc0'], ['overhead', loc('Office and systems'), '#8c9a94'], ['penalties', loc('Penalties and clawbacks'), '#e58aa0'], ['interest', loc('Interest on overdraft'), '#a35a5a'], ['lobbying', loc('Lobbying'), '#6f8fa0'], ['marketing', loc('Marketing'), '#c9a86a']];
const ROWS: [LedgerKey, string][] = [['winter', loc('Winter peak reserve')], ['tariff', loc('Tariff savings service')], ['fast', loc('Frequency reserve (FCR)')], ['local', loc('Local flexibility markets')], ['conditional', loc('Conditional agreements')], ['arbitrage', loc('Trading and balancing')], ['ventures', loc('Big projects')],
  ['penalties', loc('Penalties and clawbacks')], ['staff', loc('Salaries')], ['overhead', loc('Office and systems')], ['upkeep', loc('Equipment and battery upkeep')], ['interest', loc('Interest on overdraft')], ['recruit', loc('Signing customers')], ['research', loc('Research')], ['lobbying', loc('Lobbying')], ['marketing', loc('Marketing')], ['capex', loc('Batteries and projects bought')], ['grants', loc('Board bonuses and grants')]];
const cell = (kr: number) => (Math.abs(kr) < 500 ? '<td class="zero">·</td>' : `<td class="${kr < 0 ? 'neg' : ''}">${show((kr / 1e6).toFixed(2))}</td>`);
const mk = (kr: number) => { const a = Math.abs(kr) / 1e6; return show(`${kr < 0 ? '−' : ''}${a >= 10 ? a.toFixed(0) : a.toFixed(1)}`); };
/** A round step that gives about four grid lines up to max (kr). */
const step = (max: number) => { const raw = max / 4; const p = 10 ** Math.floor(Math.log10(Math.max(1, raw))); return [1, 2, 5, 10].map((m) => m * p).find((s) => s >= raw) ?? 10 * p; };

type Period = 'year' | 'run';
let period: Period = 'run'; let wired = false;

function yearsChart(s: Snapshot, years: number[]): string {
  const p = s.player; const W = 836, H = 250, L = 46, R = 10, T = 14, B = 26; const led = (y: number, k: LedgerKey) => p.ledgers[y]?.[k] ?? 0;
  const rows = years.map((y) => { const inc = INCOME.map(([k, , c]) => ({ c, v: Math.max(0, led(y, k)) })); const up = inc.reduce((n, x) => n + x.v, 0);
    const net = ROWS.reduce((n, [k]) => n + led(y, k), 0); return { y, inc, up, down: up - net, net }; });
  const hi = Math.max(1e6, ...rows.map((r) => r.up)); const lo = Math.max(1e6, ...rows.map((r) => r.down)); const st = step(Math.max(hi, lo));
  const top = Math.ceil(hi / st) * st, bot = Math.ceil(lo / st) * st; const ph = H - T - B; const Y = (v: number) => T + ((top - v) / (top + bot)) * ph;
  const slots = END_YEAR - START_YEAR + 1; const sw = (W - L - R) / slots; const bw = Math.min(30, sw * 0.62);
  let g = ''; for (let v = -bot; v <= top + 1; v += st) g += `<line x1="${L}" x2="${W - R}" y1="${Y(v).toFixed(1)}" y2="${Y(v).toFixed(1)}" class="${v === 0 ? 'zero' : 'grid'}"/><text x="${L - 7}" y="${(Y(v) + 4).toFixed(1)}" class="ax" text-anchor="end">${mk(v)}</text>`;
  let bars = ''; let pts = '';
  for (let i = 0; i < slots; i++) { const y = START_YEAR + i; const cx = L + sw * (i + 0.5); const r = rows.find((x) => x.y === y);
    bars += `<text x="${cx.toFixed(1)}" y="${H - 7}" class="ax${r ? '' : ' dim'}${y === s.year ? ' now' : ''}" text-anchor="middle">${i % 2 === 0 || slots <= 10 ? y : `’${String(y).slice(2)}`}</text>`;
    if (!r) continue; let acc = 0;
    for (const x of r.inc) { if (x.v < 500) continue; const y1 = Y(acc + x.v), y0 = Y(acc); bars += `<rect x="${(cx - bw / 2).toFixed(1)}" y="${y1.toFixed(1)}" width="${bw.toFixed(1)}" height="${Math.max(0.5, y0 - y1).toFixed(1)}" fill="${x.c}"/>`; acc += x.v; }
    if (r.down > 500) bars += `<rect x="${(cx - bw / 2).toFixed(1)}" y="${Y(0).toFixed(1)}" width="${bw.toFixed(1)}" height="${Math.max(0.5, Y(-r.down) - Y(0)).toFixed(1)}" class="cost"/>`;
    pts += `${pts ? ' ' : ''}${cx.toFixed(1)},${Y(Math.max(-bot, Math.min(top, r.net))).toFixed(1)}`;
  }
  const dots = pts.split(' ').filter(Boolean).map((q) => { const [x, y] = q.split(','); return `<circle cx="${x}" cy="${y}" r="3.2" class="netdot"/>`; }).join('');
  return loc`<svg class="fchart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Income, costs and result per year">${g}${bars}${rows.length > 1 ? `<polyline points="${pts}" class="netline"/>` : ''}${dots}</svg>
    <div class="fkey">${INCOME.filter(([k]) => years.some((y) => led(y, k) > 500)).map(([, l, c]) => `<span><i style="background:${c}"></i>${l}</span>`).join('')}<span><i class="cost"></i>All costs</span><span><i class="net"></i>Result</span></div>`;
}

function donut(parts: { l: string; c: string; v: number }[], total: number, mid: string): string {
  const R = 54, r = 33, C = 62; let a = -Math.PI / 2; let d = '';
  const pt = (rad: number, ang: number) => `${(C + rad * Math.cos(ang)).toFixed(2)} ${(C + rad * Math.sin(ang)).toFixed(2)}`;
  if (total < 500) d = `<circle cx="${C}" cy="${C}" r="${(R + r) / 2}" fill="none" stroke="#24322f" stroke-width="${R - r}"/>`;
  else for (const x of parts) { const f = x.v / total; if (f <= 0) continue;
    if (f > 0.999) { d += `<circle cx="${C}" cy="${C}" r="${(R + r) / 2}" fill="none" stroke="${x.c}" stroke-width="${R - r}"/>`; break; }
    const b = a + f * Math.PI * 2; const big = f > 0.5 ? 1 : 0;
    d += `<path d="M${pt(R, a)}A${R} ${R} 0 ${big} 1 ${pt(R, b)}L${pt(r, b)}A${r} ${r} 0 ${big} 0 ${pt(r, a)}Z" fill="${x.c}" stroke="#1c2927" stroke-width="1"/>`; a = b; }
  return loc`<svg class="donut" viewBox="0 0 124 124" role="img" aria-label="${mid}">${d}<text x="${C}" y="${C - 2}" text-anchor="middle" class="dv">${total < 500 ? '–' : mk(total)}</text><text x="${C}" y="${C + 14}" text-anchor="middle" class="du">Mkr</text></svg>`;
}

function split(s: Snapshot, years: number[]): string {
  const p = s.player; const ys = period === 'year' ? [s.year] : years; const sum = (k: LedgerKey) => ys.reduce((n, y) => n + (p.ledgers[y]?.[k] ?? 0), 0);
  const inc = INCOME.map(([k, l, c]) => ({ l, c, v: Math.max(0, sum(k)) })).filter((x) => x.v > 500).sort((a, b) => b.v - a.v); const incT = inc.reduce((n, x) => n + x.v, 0);
  const cost = COSTS.map(([k, l, c]) => ({ l, c, v: Math.max(0, -sum(k)) })).filter((x) => x.v > 500).sort((a, b) => b.v - a.v); const costT = cost.reduce((n, x) => n + x.v, 0);
  const legend = (list: typeof inc, tot: number) => (list.length ? list.map((x) => `<div class="lg"><i style="background:${x.c}"></i><span>${x.l}</span><b>${money(x.v)}</b><em>${show(`${Math.round((x.v / tot) * 100)}%`)}</em></div>`).join('') : loc('<div class="note">Nothing yet.</div>'));
  const max = Math.max(1, ...cost.map((x) => x.v));
  const bars = cost.length ? cost.map((x) => `<div class="hb"><span>${x.l}</span><div class="track"><i style="width:${Math.max(1.5, (x.v / max) * 100).toFixed(1)}%;background:${x.c}"></i></div><b>${money(x.v)}</b></div>`).join('') : loc('<div class="note">Nothing yet.</div>');
  const res = incT - costT;
  return loc`<div class="fsplit"><div class="fbox"><h3>Income by product</h3><div class="pie">${donut(inc, incT, loc('Income by product'))}<div class="lgs">${legend(inc, incT)}</div></div></div>
    <div class="fbox"><h3>Where the money went <small>${money(costT)}</small></h3><div class="hbs">${bars}</div>
    <div class="fres ${res < 0 ? 'neg' : 'pos'}"><span>Result ${period === 'year' ? loc`${s.year} so far` : loc`${ys[0]} to ${s.year}`}</span><b>${res < 0 ? '−' : '+'}${money(Math.abs(res))}</b></div></div></div>`;
}

export function renderFinance(el: HTMLElement, snap: Snapshot | undefined, open: boolean, redraw: () => void): void {
  if (!wired) { wired = true; el.addEventListener('pointerdown', (e) => { const b = (e.target as HTMLElement).closest<HTMLElement>('[data-period]'); if (b) { period = b.dataset.period as Period; redraw(); } }); }
  el.className = open ? 'open' : ''; if (!open || !snap) return;
  const s = snap; const p = s.player; const years: number[] = []; for (let y = START_YEAR; y <= s.year; y++) years.push(y);
  const shown = years.slice(-8); const net = (y: number) => ROWS.reduce((n, [k]) => n + (p.ledgers[y]?.[k] ?? 0), 0);
  const row = (label: string, f: (y: number) => number, cls = '') => `<tr class="${cls}"><td>${label}</td>${shown.map((y) => cell(f(y))).join('')}</tr>`;
  const top = el.querySelector('.sheet')?.scrollTop ?? 0;
  const seg = (k: Period, l: string) => `<button data-period="${k}" class="${period === k ? 'on' : ''}">${l}</button>`;
  el.innerHTML = loc`<div class="sheet"><button class="x" data-close aria-label="Close">${icon('x')}</button><h2>${icon('finance')}Finances of your company</h2>
    <h3>Year by year <small>million kronor; ${s.year} is the year so far</small></h3>${yearsChart(s, years)}
    <div class="fbar"><span>Show</span><div class="seg">${seg('run', loc('Whole run'))}${seg('year', loc`${s.year} so far`)}</div></div>${split(s, years)}
    <h3>The books <small>million kronor per year</small></h3>
    <table><tr><th></th>${shown.map((y) => `<th>${y}</th>`).join('')}</tr>
    <tr class="group"><td colspan="${shown.length + 1}">Income</td></tr>${ROWS.slice(0, 7).map(([k, l]) => row(l, (y) => p.ledgers[y]?.[k] ?? 0)).join('')}
    <tr class="group"><td colspan="${shown.length + 1}">Costs</td></tr>${ROWS.slice(7).map(([k, l]) => row(l, (y) => p.ledgers[y]?.[k] ?? 0)).join('')}
    ${row(loc('Result'), net, 'total')}${row(loc('Cash at year end'), (y) => p.cashAtYearEnd[y] ?? (y === s.year ? s.companies[0].cash : 0), 'total')}</table>
    <div class="note">The bank lends up to ${money(p.creditLimit)} this year, more as your contracts and batteries grow, at ${(FINANCE.interestBase * 100).toFixed(0)} to ${((FINANCE.interestBase + FINANCE.interestSlope) * 100).toFixed(0)}% interest depending on how much of it you use. Three months beyond the limit means bankruptcy.</div></div>`;
  const now = el.querySelector('.sheet'); if (now) now.scrollTop = top;
}
