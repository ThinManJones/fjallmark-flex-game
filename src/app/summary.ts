// End-of-run report: how the game went, shown once when the timeline ends or the company is sold. Owns its own modal element and styles.
import { loc, nth } from '../i18n/i18n.ts';
import { END_YEAR, START_YEAR } from '../sim/data.ts';
import './summary.css';
import type { Snapshot } from './protocol.ts';
import { gridSummary } from './dsoSummary.ts';

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const money = (kr: number) => (Math.abs(kr) >= 1e6 ? loc`${(kr / 1e6).toFixed(1)} Mkr` : Math.abs(kr) < 500 ? loc('0 kr') : loc`${Math.round(kr / 1000)} kkr`);
const signed = (kr: number) => (kr < 0 ? '−' : '+') + money(Math.abs(kr));

const INCOME: [string, string, string][] = [['winter', loc('Winter peak reserve'), '#7fb2c9'], ['tariff', loc('Tariff savings'), '#8fbf7a'], ['fast', loc('Frequency reserve (FCR)'), '#e2a94b'], ['local', loc('Local flexibility'), '#ff7fb5'], ['conditional', loc('Conditional agreements'), '#5fd0c0'], ['arbitrage', loc('Trading and balancing'), '#b79bff'], ['ventures', loc('Big projects'), '#e07b54'], ['grants', loc('Board bonuses and grants'), '#e8d27a']];
const COSTS: [string, string][] = [['lobbying', loc('Lobbying')], ['marketing', loc('Marketing')], ['staff', loc('Salaries')], ['overhead', loc('Office and systems')], ['upkeep', loc('Equipment, service and repairs')], ['recruit', loc('Signing customers')], ['capex', loc('Batteries and big projects')], ['research', loc('Research')], ['penalties', loc('Penalties for failed delivery')], ['interest', loc('Interest on overdraft')]];
const ORDINAL = ['first', 'second', 'third', 'fourth', 'fifth'];

interface Facts { years: number[]; byYear: Record<number, number>; totals: Record<string, number>; net: number; best: number; worst: number; rank: number; alive: number; cash: number }

function facts(s: Snapshot): Facts {
  const L = s.player.ledgers ?? {}; const years = Object.keys(L).map(Number).sort((a, b) => a - b);
  const totals: Record<string, number> = {}; const byYear: Record<number, number> = {};
  for (const y of years) { byYear[y] = 0; for (const [k, v] of Object.entries(L[y] as unknown as Record<string, number>)) { totals[k] = (totals[k] ?? 0) + v; byYear[y] += v; } }
  const net = years.reduce((n, y) => n + byYear[y], 0);
  const best = years.reduce((b, y) => (byYear[y] > byYear[b] ? y : b), years[0]); const worst = years.reduce((b, y) => (byYear[y] < byYear[b] ? y : b), years[0]);
  const me = s.companies[0]; const out = (c: Snapshot['companies'][number]) => c.bankrupt || !!c.acquiredBy;
  const cash = s.ending?.kind === 'sold' ? me.cash : me.cash;
  const rank = out(me) ? s.companies.length : 1 + s.companies.filter((c) => c !== me && !out(c) && c.value > me.value).length;
  return { years, byYear, totals, net, best, worst, rank, alive: s.companies.filter((c) => c !== me && !out(c)).length, cash };
}

function title(s: Snapshot, f: Facts): { title: string; verdict: string } {
  const me = s.companies[0]; const e = s.ending;
  if (e?.kind === 'sold') return { title: loc('Sold'), verdict: loc`You sold the company to ${esc(e.buyer ?? loc('a rival'))}${e.price ? loc` for ${money(e.price)}` : ''} in ${s.year}. The run ends here.` };
  if (me.bankrupt) return { title: loc('Bankrupt'), verdict: loc`The company did not survive to the end of ${END_YEAR}.` };
  const t = f.rank === 1 ? (me.value > 30e6 ? loc('Market leader') : me.value > 10e6 ? loc('Leading aggregator') : me.value > 0 ? loc('First among the small') : loc('Last one standing')) : me.value > 15e6 ? loc('Solid aggregator') : me.value > 3e6 ? loc('Steady business') : me.value > 0 ? loc('Survivor') : loc('In the red');
  const place = f.rank === 1 ? loc`You finish first of ${s.companies.length} companies` : loc`You finish ${ORDINAL[f.rank - 1] ?? nth(f.rank)} of ${s.companies.length} companies`;
  return { title: t, verdict: loc`${place}: the company is worth ${money(me.value)}, with ${money(f.cash)} in the bank.` };
}

function chart(s: Snapshot, f: Facts): string {
  const C = s.player.cashAtYearEnd ?? {}; const pts = Object.keys(C).map(Number).sort((a, b) => a - b).map((y) => ({ y, v: C[y] }));
  if (pts.length < 2) return loc('<div class="muted">Too short a run for a chart.</div>');
  const W = 520, H = 190, L = 58, R = 14, T = 12, B = 24;
  const lo = Math.min(0, ...pts.map((p) => p.v)), hi = Math.max(0, ...pts.map((p) => p.v)); const span = hi - lo || 1;
  const X = (i: number) => L + (i * (W - L - R)) / (pts.length - 1), Y = (v: number) => T + (1 - (v - lo) / span) * (H - T - B);
  const line = pts.map((p, i) => `${i ? 'L' : 'M'}${X(i).toFixed(1)} ${Y(p.v).toFixed(1)}`).join(' ');
  const area = `${line} L${X(pts.length - 1).toFixed(1)} ${Y(0).toFixed(1)} L${X(0).toFixed(1)} ${Y(0).toFixed(1)} Z`;
  const dots = pts.map((p, i) => loc`<circle cx="${X(i).toFixed(1)}" cy="${Y(p.v).toFixed(1)}" r="${p.y === f.best || p.y === f.worst ? 4.5 : 3.5}" class="${p.v < 0 ? 'neg' : ''}"><title>End of ${p.y}: ${money(p.v)}</title></circle>`).join('');
  const xl = pts.map((p, i) => (i === 0 || i === pts.length - 1 || (pts.length > 8 ? i % 3 === 0 && i < pts.length - 2 : true) ? `<text x="${X(i).toFixed(1)}" y="${H - 6}" text-anchor="middle">${p.y}</text>` : '')).join('');
  return loc`<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Cash at each year end">
    <line class="zero" x1="${L}" x2="${W - R}" y1="${Y(0).toFixed(1)}" y2="${Y(0).toFixed(1)}"/>
    ${hi > span * 0.12 ? `<text x="${L - 8}" y="${(Y(hi) + 4).toFixed(1)}" text-anchor="end">${money(hi)}</text>` : ''}<text x="${L - 8}" y="${(Y(0) + 4).toFixed(1)}" text-anchor="end">0</text>${lo < -span * 0.12 ? `<text x="${L - 8}" y="${(Y(lo) + 4).toFixed(1)}" text-anchor="end">${money(lo)}</text>` : ''}
    <path class="area" d="${area}"/><path class="line" d="${line}"/>${dots}${xl}</svg>`;
}

function story(s: Snapshot, f: Facts): string {
  const out: string[] = []; const t = f.totals;
  const inc = INCOME.map(([k, l]) => ({ l, v: t[k] ?? 0 })).sort((a, b) => b.v - a.v); const sum = inc.reduce((n, x) => n + Math.max(0, x.v), 0);
  if (sum > 0) out.push(loc`${inc[0].l} was your largest source of income: ${money(inc[0].v)}, ${Math.round((inc[0].v / sum) * 100)}% of everything you earned${inc[1].v > 0 ? loc`, ahead of ${inc[1].l.toLowerCase()} at ${money(inc[1].v)}` : ''}.`);
  else out.push(loc('The company never earned an income from the grid.'));
  if (f.years.length) {
    const L = (s.player.ledgers[f.worst] ?? {}) as unknown as Record<string, number>;
    const c = COSTS.map(([k, l]) => ({ l, v: L[k] ?? 0 })).sort((a, b) => a.v - b.v)[0];
    out.push(f.byYear[f.worst] < 0 ? loc`${f.worst} was the hardest year, ${money(-f.byYear[f.worst])} in the red, and ${c.l.toLowerCase()} was the heaviest cost at ${money(-c.v)}.` : loc`Every year ended in profit; the weakest was ${f.worst} at ${signed(f.byYear[f.worst])}.`);
  }
  const rivals = s.companies.slice(1); const gone = rivals.filter((c) => c.bankrupt || c.acquiredBy);
  if (rivals.length) out.push(gone.length === 0 ? loc`${rivals.map((c) => esc(c.name)).join(', ').replace(/, ([^,]*)$/, loc(' and $1'))} stayed in business to the end.` : gone.length === rivals.length ? loc`No rival made it to the end: ${gone.map((c) => `${esc(c.name)} ${c.acquiredBy ? loc('was bought by ') + esc(c.acquiredBy) : loc('went bankrupt')}`).join(', ')}.` : loc`${gone.map((c) => `${esc(c.name)} ${c.acquiredBy ? loc('was bought by ') + esc(c.acquiredBy) : loc('went bankrupt')}`).join(loc(' and '))}; ${rivals.filter((c) => !gone.includes(c)).map((c) => esc(c.name)).join(loc(' and '))} survived.`);
  return out.map((x) => `<p>${x}</p>`).join('');
}

function render(s: Snapshot): string {
  const f = facts(s); const me = s.companies[0]; const { title: tt, verdict } = title(s, f); const st = s.player.stats ?? ({} as Partial<Snapshot['player']['stats']>);
  const kv = (label: string, value: string, cls = '') => `<div class="fig"><small>${label}</small><b class="${cls}">${value}</b></div>`;
  const incMax = Math.max(1, ...INCOME.map(([k]) => f.totals[k] ?? 0));
  const income = INCOME.filter(([k]) => Math.abs(f.totals[k] ?? 0) >= 500).map(([k, l, c]) => { const v = f.totals[k] ?? 0; return `<div class="irow"><span>${l}</span><div class="itrack"><i style="width:${Math.max(0, (v / incMax) * 100).toFixed(1)}%;background:${c}"></i></div><b>${money(v)}</b></div>`; }).join('');
  const costs = COSTS.map(([k, l]) => ({ l, v: f.totals[k] ?? 0 })).filter((x) => Math.abs(x.v) >= 500).sort((a, b) => a.v - b.v).map((x) => `<div class="kv"><span>${x.l}</span><b class="${x.v > 0 ? 'pos' : ''}">${x.v > 0 ? '+' : '−'}${money(Math.abs(x.v))}</b></div>`).join('');
  const order = [...s.companies].sort((a, b) => Number(a.bankrupt || !!a.acquiredBy) - Number(b.bankrupt || !!b.acquiredBy) || b.value - a.value);
  const league = order.map((c, i) => loc`<tr class="${c === me ? 'me' : ''}"><td>${i + 1}</td><td class="l">${c === me ? loc('You') : esc(c.name)}</td><td>${c.bankrupt || c.acquiredBy ? '–' : money(c.value)}</td><td>${c.mw.toFixed(1)} MW</td><td class="l ${c.bankrupt ? 'neg' : c.acquiredBy ? 'muted' : 'pos'}">${c.bankrupt ? loc('Bankrupt') : c.acquiredBy ? loc('Bought by ') + esc(c.acquiredBy) : loc('In business')}</td></tr>`).join('');
  const tech = (s.research ?? []).filter((r) => r.state === 'done' || r.state === 'standard');
  const mine = (s.player.research?.done ?? []).length;
  const takeovers = st.takeovers ?? [];
  return loc`<div class="sheet run">
    <div class="hero"><small>${s.ending?.kind === 'sold' ? `Fjällmark, ${s.year}` : loc`Fjällmark, ${START_YEAR} to ${END_YEAR}`}</small><h2>${tt}</h2><p>${verdict}</p></div>
    <div class="figs">${kv(loc('Cash at the end'), money(f.cash), f.cash < 0 ? 'neg' : '')}${kv(loc('Result over the run'), signed(f.net), f.net < 0 ? 'neg' : 'pos')}${f.years.length ? kv(loc('Best year'), `${f.best} · ${signed(f.byYear[f.best])}`) + kv(loc('Worst year'), `${f.worst} · ${signed(f.byYear[f.worst])}`, f.byYear[f.worst] < 0 ? 'neg' : '') : ''}${kv(loc('Portfolio at the end'), loc`${me.mw.toFixed(1)} MW · ${me.sites} sites`)}${kv(loc('Largest portfolio'), loc`${Math.max(st.peakMw ?? 0, me.mw).toFixed(1)} MW`)}</div>
    <div class="cols"><div><h3>Cash at each year end</h3>${chart(s, f)}
      <h3>What shaped this run</h3><div class="story">${story(s, f)}</div></div>
      <div><h3>Income by product, whole run</h3>${income}
      <h3>Costs, whole run</h3>${costs || loc('<div class="muted">None.</div>')}</div>
      <div><h3 title="Company value: cash plus what the contracts and batteries would fetch">League table, by company value</h3><table><tr><th></th><th class="l">Company</th><th>Value</th><th>Portfolio</th><th class="l">Status</th></tr>${league}</table>
        <h3>Along the way</h3>
        <div class="kv"><span>Customers won from rivals</span><b>${st.customersWon ?? 0}</b></div><div class="kv"><span>Customers lost to rivals</span><b>${st.customersLost ?? 0}</b></div>
        <div class="kv"><span>Operations events handled</span><b>${st.incidents ?? 0}</b></div>${s.player.manual ? loc`<div class="kv"><span>Goals from the board met</span><b>${s.player.goalsDone ?? 0}</b></div>` : ''}<div class="kv"><span>Rivals taken over</span><b>${takeovers.length ? takeovers.map(esc).join(', ') : loc('none')}</b></div>
        <div class="kv"><span>Research: ${mine} paid for, ${tech.length - Math.min(mine, tech.length)} had for free</span><b></b></div>
        <div class="chips">${tech.map((r) => `<span class="${r.state}">${esc(r.name)}</span>`).join('') || loc('<span class="muted">No technology in use.</span>')}</div></div></div>
    <div class="foot"><button class="primary" data-again>Play again</button><button data-close>Close and look at the map</button></div></div>`;
}

export function createSummary(onRestart: () => void): { update(s: Snapshot): void; open(): void; isOpen(): boolean } {
  const el = document.createElement('div'); el.id = 'summary'; document.body.appendChild(el);
  let open = false; let shown = false; let lastHour = -1; let snap: Snapshot | undefined;
  const paint = (): void => { el.className = open ? 'open' : ''; if (open && snap) el.innerHTML = snap.grid ? gridSummary(snap) : render(snap); };
  el.addEventListener('pointerdown', (e) => {
    const t = e.target as HTMLElement;
    if (t.closest('[data-again]')) { open = false; shown = false; lastHour = -1; paint(); onRestart(); return; }
    if (t === el || t.closest('[data-close]')) { open = false; paint(); }
  });
  return {
    update: (s) => {
      if (s.hour < lastHour) { shown = false; open = false; el.className = ''; } // a new game has started
      lastHour = s.hour; snap = s;
      if (!shown && (s.ending || s.finished)) { shown = true; open = true; paint(); }
    },
    open: () => { if (snap) { open = true; paint(); } },
    isOpen: () => open,
  };
}
