// The grid company's end-of-run report: the counterpart of summary.ts, drawn from the closed years and the regulator's table.
import { LOCALE, loc } from '../i18n/i18n.ts';
import { DIFFICULTY, END_YEAR, START_YEAR } from '../sim/data.ts';
import { QUALITY } from '../sim/dsoData.ts';
import { loanHistory, yearCosts, yearResult } from '../sim/dsoYears.ts';
import type { DsoView, DsoYear } from '../sim/dso.ts';
import type { Snapshot } from './protocol.ts';
import { esc, money as small, townName } from './ui.ts';

const money = (kr: number): string => (Math.abs(kr) >= 1e8 ? loc`${Math.round(Math.abs(kr) / 1e6).toLocaleString(LOCALE)} Mkr` : small(Math.abs(kr)));
const signed = (kr: number): string => `${kr < 0 ? '−' : '+'}${money(kr)}`;
const sum = (ys: DsoYear[], f: (y: DsoYear) => number): number => ys.reduce((n, y) => n + f(y), 0);
const ORDINAL = ['first', 'second', 'third', 'fourth', 'fifth', 'last'];
const and = (xs: string[]): string => (xs.length < 2 ? xs[0] ?? '' : loc`${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);
const DIMS = { value: loc('the value it created'), bill: loc('its bills'), saidi: loc('keeping the lights on'), queue: loc('connecting those who asked') } as const;
type Dim = keyof typeof DIMS;

/** The loan year by year, against what the lenders allowed. */
function chart(g: DsoView, ys: DsoYear[]): string {
  const loan = loanHistory(ys, g.debt); const limit = ys.map((y, i) => y.debtLimit ?? (i === ys.length - 1 ? g.debtLimit : undefined));
  const W = 520, H = 176, L = 58, R = 14, T = 12, B = 24; const all = [...loan, ...limit.filter((v): v is number => v !== undefined)];
  const lo = Math.min(...all) * 0.9, hi = Math.max(...all) * 1.03; const X = (i: number): number => L + (i * (W - L - R)) / Math.max(1, ys.length - 1), Y = (v: number): number => T + (1 - (v - lo) / (hi - lo)) * (H - T - B);
  const path = (vs: (number | undefined)[]): string => vs.map((v, i) => (v === undefined ? '' : `${i && vs[i - 1] !== undefined ? 'L' : 'M'}${X(i).toFixed(1)} ${Y(v).toFixed(1)}`)).join(' ');
  return loc`<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="The loan and the lenders' limit at each year end">
    ${[hi / 1.03, lo / 0.9].map((v) => `<text x="${L - 8}" y="${(Y(v) + 4).toFixed(1)}" text-anchor="end">${Math.round(v / 1e6).toLocaleString(LOCALE)}</text>`).join('')}
    <path class="zero" fill="none" d="${path(limit)}"/><path class="line" d="${path(loan)}"/>
    ${loan.map((v, i) => loc`<circle cx="${X(i).toFixed(1)}" cy="${Y(v).toFixed(1)}" r="3.5"><title>End of ${ys[i].year}: loan ${money(v)}</title></circle>`).join('')}
    ${ys.map((y, i) => (i % 2 === 0 ? `<text x="${X(i).toFixed(1)}" y="${H - 6}" text-anchor="middle">${y.year}</text>` : '')).join('')}</svg>`;
}

function story(g: DsoView, ys: DsoYear[]): string {
  const me = g.league.find((r) => r.you)!; const dims = (Object.keys(DIMS) as Dim[]).sort((a, b) => me.points[b] - me.points[a]); const out: string[] = [];
  const [top, low] = [dims[0], dims[3]];
  out.push(loc`The company did best on ${DIMS[top]}, ${me.points[top]} of 50 points, and worst on ${DIMS[low]}, ${me.points[low]}.`);
  const dark = [...ys].sort((a, b) => b.saidi - a.saidi)[0]; if (dark) out.push(loc`${dark.year} was the darkest year: ${Math.round(dark.saidi)} minutes without power per customer, against a norm of ${QUALITY.normMinutes}.`);
  const built = g.towns.filter((t) => t.trafo.built > START_YEAR).map((t) => townName(t.id)); out.push(built.length ? loc`New transformers hum in ${and(built)}.` : loc('Not one transformer was replaced.'));
  const flex = sum(ys, (y) => y.flex); const fines = sum(ys, (y) => y.penalty ?? 0);
  if (flex > 1e6 || fines > 1e6) out.push(`${flex > 1e6 ? loc`Flexibility cost ${money(flex)} over the run` : loc('You hardly bought any flexibility')}${fines > 1e6 ? loc`, and fines for the queue ${money(fines)}` : loc(', and the queue cost next to nothing in fines')}.`);
  const moves = g.league.flatMap((r) => r.moves ?? []); const first = [...moves].sort((a, b) => a.year - b.year)[0]; if (moves.length) out.push(loc`The others made ${moves.length} ${moves.length === 1 ? 'move' : 'moves'} to catch up with you. The first came in ${first.year}: ${esc(first.name)} ${esc(first.text)}.`);
  return out.map((x) => `<p>${x}</p>`).join('');
}

export function gridSummary(s: Snapshot): string {
  const g = s.grid!; const ys = g.books; const at = g.league.findIndex((r) => r.you); const me = g.league[at]; const next = g.league[at === 0 ? 1 : at - 1];
  const title = at === 0 ? (me.total >= 140 ? loc('The model grid company') : loc('Best in the country')) : at === 1 ? loc('Runner-up') : at <= 3 ? loc('A decent grid') : at === 4 ? loc('Room for improvement') : loc('The regulator is not impressed');
  const verdict = loc`${esc(g.name)} finishes ${ORDINAL[at]} of ${g.league.length} with ${me.total} points, ${at === 0 ? loc`${me.total - next.total} ahead of` : loc`${next.total - me.total} behind`} ${esc(next.name)}. Difficulty: ${DIFFICULTY[g.level].label.toLowerCase()}.`;
  const kv = (label: string, value: string, cls = ''): string => `<div class="fig"><small>${label}</small><b class="${cls}">${value}</b></div>`;
  const row = (label: string, value: string): string => `<div class="kv"><span>${label}</span><b>${value}</b></div>`;
  const best = [...ys].sort((a, b) => yearResult(b) - yearResult(a)); const cost: [string, number][] = [[loc('Running the grid'), sum(ys, (y) => y.opex + y.reinvest)], [loc('Interest'), sum(ys, (y) => y.interest)], [loc('Storms and compensation'), sum(ys, (y) => y.storms + y.compensation)], [loc('Flexibility'), sum(ys, (y) => y.flex)], [loc('Fines for the queue'), sum(ys, (y) => y.penalty ?? 0)]];
  const all = Math.max(1, sum(ys, yearCosts)); const colour = ['#3f8fc4', '#c98a3a', '#d3c2f5', '#9a7bd8', '#d0563f'];
  const bars = cost.map(([l, v], i) => `<div class="irow"><span>${l}</span><div class="itrack"><i style="width:${((v / all) * 100).toFixed(1)}%;background:${colour[i]}"></i></div><b>${money(v)}</b></div>`).join('');
  const connected = g.towns.flatMap((t) => t.connected); const team = g.force.list.filter((d) => d.member).length; const tech = g.research.items.filter((x) => x.state === 'done');
  return loc`<div class="sheet grid">
    <div class="hero"><small>The grid under Fjällmark, ${START_YEAR} to ${END_YEAR}</small><h2>${title}</h2><p>${verdict}</p></div>
    <div class="figs">${kv(loc('Points'), String(me.total))}${kv(loc('Value created'), signed(g.created), g.created < 0 ? 'neg' : 'pos')}${kv(loc('Average bill'), loc`${Math.round(me.bill).toLocaleString(LOCALE)} kr`)}${kv(loc('Minutes off'), loc`${Math.round(me.saidi)} a year`)}${kv(loc('Best year'), best.length ? `${best[0].year} · ${signed(yearResult(best[0]))}` : '–')}${kv(loc('Customers'), loc`${Math.round(g.customers / 1000)} thousand`)}</div>
    <div class="cols"><div><h3 title="Mkr at each year end. Dashed: what the lenders allow.">The loan, Mkr</h3>${chart(g, ys)}<h3>What shaped this run</h3><div class="story">${story(g, ys)}</div></div>
      <div><h3>The regulator's table</h3><table><tr><th></th><th class="l">Grid company</th><th>Value</th><th>Bill</th><th>Off</th><th>Queue</th><th>Points</th></tr>${g.league.map((r, i) => `<tr class="${r.you ? 'me' : ''}"><td>${i + 1}</td><td class="l">${esc(r.name)}</td><td>${r.points.value}</td><td>${r.points.bill}</td><td>${r.points.saidi}</td><td>${r.points.queue}</td><td><b>${r.total}</b></td></tr>`).join('')}</table>
      <h3>Where the money went</h3>${bars}</div></div>
    <div class="along"><h3>Along the way</h3><div class="acols">${row(loc('Big customers connected'), String(connected.length))}${row(loc('Still waiting'), loc`${g.queueMw.toFixed(1)} MW`)}${row(loc('Load cut in cold snaps'), loc`${Math.round(sum(ys, (y) => y.shedMwh))} MWh`)}${row(loc('Research in use'), loc`${tech.length} of ${g.research.items.length}`)}${row(loc('Task force'), team ? loc`${team} ${team === 1 ? 'person' : 'people'}` : loc('nobody'))}${row(loc('Local markets'), loc`${g.towns.filter((t) => t.securedMw > 0.05).length} towns`)}</div></div>
    <div class="foot"><button class="primary" data-again>Play again</button><button data-close>Close and look at the map</button></div></div>`;
}
