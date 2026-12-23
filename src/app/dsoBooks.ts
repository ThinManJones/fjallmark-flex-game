// The grid company's Books: two pages, charts of every year (income against costs, the loan, storms, outages, the queue)
// and the yearly table. Everything is drawn from the closed years plus the year so far.
import { LOCALE, loc, show } from '../i18n/i18n.ts';
import { END_YEAR, START_YEAR } from '../sim/data.ts';
import { QUALITY } from '../sim/dsoData.ts';
import { loanHistory, yearCosts, yearResult } from '../sim/dsoYears.ts';
import type { DsoView, DsoYear } from '../sim/dso.ts';
import type { Snapshot } from './protocol.ts';
import { icon, medalSvg, money as small } from './ui.ts';
import './dsoBooks.css';

/** Money, with whole millions once the sums are large. */
const money = (kr: number): string => (Math.abs(kr) >= 1e8 ? loc`${Math.round(kr / 1e6).toLocaleString(LOCALE)} Mkr` : small(kr));
const signed = (kr: number): string => `${kr < 0 ? '−' : '+'}${money(Math.abs(kr))}`;

export type BooksPage = 'charts' | 'table';

// ------------------------------------------------------------------ drawing
const W = 282, L = 40, R = 4, T = 8, B = 20;
const YEARS = END_YEAR - START_YEAR + 1;
const C = { running: '#3f8fc4', interest: '#c98a3a', other: '#8f6fd0', left: '#3fa66a', storms: '#d3c2f5', flex: '#9a7bd8', fine: '#d0563f', plain: '#a9b5a6' };
/** A round step that gives about three grid lines up to max. */
const step = (max: number): number => { const raw = max / 3; const p = 10 ** Math.floor(Math.log10(raw)); return [1, 2, 2.5, 5, 10].map((m) => m * p).find((s) => s >= raw * 0.999) ?? 10 * p; };
const f = (n: number): string => n.toFixed(1);

interface Seg { v: number; c: string }
interface Col { year: number; segs: Seg[]; tip: string; now: boolean; mark?: number }
interface Line { pts: [number, number][]; cls: string; dots?: boolean }

/** Columns per year on one axis, with optional lines over them. Every year of the run has its place from the start. */
function plot(o: { w: number; h: number; max: number; label: string; cols: Col[]; lines?: Line[]; level?: number; tick?: (v: number) => string; empty?: string }): string {
  const { w, h } = o; const st = step(o.max); const top = Math.ceil((o.max / st) * 0.999) * st; const ph = h - T - B;
  const Y = (v: number): number => T + (1 - Math.max(0, Math.min(1, v / top))) * ph; const sw = (w - L - R) / YEARS; const X = (year: number): number => L + sw * (year - START_YEAR + 0.5); const bw = Math.min(22, Math.round(sw * 0.66));
  const tick = o.tick ?? ((v: number) => Math.round(v).toLocaleString(LOCALE));
  let g = ''; for (let v = 0; v <= top * 1.001; v += st) g += `<line x1="${L}" x2="${w - R}" y1="${f(Y(v))}" y2="${f(Y(v))}" class="${v ? 'grid' : 'zero'}"/><text x="${L - 6}" y="${f(Y(v) + 4)}" text-anchor="end">${tick(v)}</text>`;
  const every = sw > 34 ? 1 : 4; for (let i = 0; i < YEARS; i += every) g += `<text x="${f(X(START_YEAR + i))}" y="${h - 4}" text-anchor="middle">${START_YEAR + i}</text>`;
  let cols = '';
  for (const c of o.cols) {
    const x = X(c.year) - bw / 2; let acc = 0; let bars = ''; const segs = c.segs.filter((s) => s.v > 0 && (s.v / top) * ph >= 0.4);
    segs.forEach((s, i) => { const y0 = Y(acc), y1 = Y(acc + s.v); const last = i === segs.length - 1; const hh = Math.max(1, y0 - y1 - (last ? 0 : 1.5)); const yy = y0 - hh; const r = last ? Math.min(3, hh) : 0;
      bars += `<path d="M${f(x)} ${f(y0)}V${f(yy + r)}Q${f(x)} ${f(yy)} ${f(x + r)} ${f(yy)}H${f(x + bw - r)}Q${f(x + bw)} ${f(yy)} ${f(x + bw)} ${f(yy + r)}V${f(y0)}Z" fill="${s.c}"/>`; acc += s.v; });
    if (c.mark) bars += `<line x1="${f(x - 3)}" x2="${f(x + bw + 3)}" y1="${f(Y(c.mark))}" y2="${f(Y(c.mark))}" class="mark"/>`;
    cols += `<g class="yr${c.now ? ' now' : ''}"><rect x="${f(X(c.year) - sw / 2)}" y="${T}" width="${f(sw)}" height="${ph}" class="band"/>${bars}<title>${c.tip}</title></g>`;
  }
  const lines = (o.lines ?? []).map((l) => { const p = l.pts.map(([y, v]) => `${f(X(y))},${f(Y(v))}`); const dots = l.dots || p.length === 1 ? l.pts.slice(-1).map(([y, v]) => `<circle cx="${f(X(y))}" cy="${f(Y(v))}" r="4" class="${l.cls}"/>`).join('') : ''; return `${p.length > 1 ? `<polyline points="${p.join(' ')}" class="${l.cls}"/>` : ''}${dots}`; }).join('');
  const level = o.level === undefined ? '' : `<line x1="${L}" x2="${w - R}" y1="${f(Y(o.level))}" y2="${f(Y(o.level))}" class="limit"/>`;
  const empty = o.empty ? `<text x="${(L + w - R) / 2}" y="${f(T + ph * 0.84)}" text-anchor="middle" class="empty">${o.empty}</text>` : '';
  return `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" role="img" aria-label="${o.label}">${g}${cols}<g class="over">${level}${lines}</g>${empty}</svg>`;
}
const key = (list: [string, string, string?][]): string => `<div class="bkey">${list.map(([c, l, k]) => `<span><i class="${k ?? ''}"${c ? ` style="background:${c}"` : ''}></i>${l}</span>`).join('')}</div>`;
const box = (h: string, unit: string, tip: string, body: string, cls = ''): string => `<section class="bbox ${cls}"><h3 title="${h}: ${tip}">${h} <small>${unit}</small></h3>${body}</section>`;

function charts(s: Snapshot, g: DsoView, ys: DsoYear[]): string {
  const M = 1e6; const isNow = (y: DsoYear) => !s.finished && y === g.cur; const name = (y: DsoYear) => `${y.year}${isNow(y) ? loc(' so far') : ''}`;
  const max = (v: number[], least: number) => Math.max(least, ...v); const wide = W * 2 + 38;
  const income = (y: DsoYear) => y.tariffs + y.fees; const storm = (y: DsoYear) => y.storms + y.compensation; const other = (y: DsoYear) => storm(y) + y.flex + (y.penalty ?? 0); const run = (y: DsoYear) => y.opex + y.reinvest;
  const main = plot({ w: wide, h: 176, max: max(ys.map((y) => Math.max(income(y), yearCosts(y)) / M), 400), label: loc('Income and costs per year'), cols: ys.map((y) => ({
    year: y.year, now: isNow(y), mark: income(y) / M, segs: [{ v: run(y) / M, c: C.running }, { v: y.interest / M, c: C.interest }, { v: other(y) / M, c: C.other }, { v: yearResult(y) / M, c: C.left }],
    tip: loc`${name(y)}: Income ${money(income(y))}. Running ${money(run(y))}, interest ${money(y.interest)}, storms, flexibility and fines ${money(other(y))}. Result ${signed(yearResult(y))}.` })) });
  const loan = loanHistory(ys, g.debt); const limit = ys.map((y) => (isNow(y) ? g.debtLimit : y.debtLimit)); const known = ys.flatMap((y, i) => (limit[i] === undefined ? [] : [[y.year, limit[i]! / M] as [number, number]]));
  const debt = plot({ w: W, h: 176, max: max([...loan, ...known.map(([, v]) => v * M)].map((v) => v / M), 400), label: loc('Loan and what the lenders allow, per year'), lines: [{ pts: known, cls: 'limit' }, { pts: ys.map((y, i) => [y.year, loan[i] / M]), cls: 'loan', dots: true }],
    cols: ys.map((y, i) => ({ year: y.year, now: false, segs: [], tip: loc`${name(y)}: Loan ${money(loan[i])}${limit[i] === undefined ? '' : loc` of ${money(limit[i]!)} allowed`}. New building took ${money(y.capex)}, the result gave ${signed(yearResult(y))}.` })) });
  const extra = plot({ w: W, h: 142, max: max(ys.map((y) => other(y) / M), 12), label: loc('Storms, flexibility and fines per year'), cols: ys.map((y) => ({ year: y.year, now: isNow(y), segs: [{ v: storm(y) / M, c: C.storms }, { v: y.flex / M, c: C.flex }, { v: (y.penalty ?? 0) / M, c: C.fine }],
    tip: loc`${name(y)}: Storms ${money(storm(y))}, flexibility ${money(y.flex)}, fines for the queue ${money(y.penalty ?? 0)}.` })) });
  const closed = ys.filter((y) => !isNow(y));
  const minutes = plot({ w: W, h: 142, max: max(closed.map((y) => y.saidi), 120), label: loc('Minutes without power per customer and year'), level: QUALITY.normMinutes, empty: closed.length ? '' : loc`First figure in January ${START_YEAR + 1}`,
    cols: closed.map((y) => ({ year: y.year, now: false, segs: [{ v: y.saidi, c: C.plain }], tip: loc`${y.year}: ${Math.round(y.saidi)} minutes without power per customer. ${Math.round(y.saidi) <= QUALITY.normMinutes ? loc('Within what the regulator expects.') : loc('More than the regulator expects.')}` })) });
  const waiting = ys.some((y) => y.queueMw > 0.05);
  const queue = plot({ w: W, h: 142, max: max(ys.map((y) => y.queueMw), 9), label: loc('Load waiting in January, MW'), empty: waiting ? '' : loc('Nobody has had to wait'),
    cols: ys.map((y) => ({ year: y.year, now: false, segs: [{ v: y.queueMw, c: C.plain }], tip: `${y.year}: ${y.queueMw > 0.05 ? loc`${y.queueMw.toFixed(1)} MW waiting in January. Fine in December: ${isNow(y) ? loc('not due yet') : money(y.penalty ?? 0)}.` : loc('Nobody waiting in January.')}` })) });
  return `<div class="bcharts">
    ${box(loc('Income and costs'), loc('Mkr a year'), loc('What customers paid, and where it went. New transformers are paid with the loan, so they are not here.'), main + key([[C.running, loc('Running')], [C.interest, loc('Interest')], [C.other, loc('Storms, flexibility, fines')], [C.left, loc('Left over')], ['', loc('Income'), 'mark']]), 'wide')}
    ${box(loc('Loan'), loc('Mkr at year end'), loc('New transformers push it up, a good result brings it down.'), debt + key([['', loc('Loan'), 'loan'], ['', loc('Lenders’ limit'), 'limit']]))}
    ${box(loc('Storms, flexibility, fines'), loc('Mkr a year'), loc('The costs your own choices move the most.'), extra + key([[C.storms, loc('Storms')], [C.flex, loc('Flexibility')], [C.fine, loc('Fines')]]))}
    ${box(loc('Minutes off'), loc('per customer'), loc('Fewer than the norm earns a bonus next year, more costs you.'), minutes + key([['', loc`Regulator’s norm, ${QUALITY.normMinutes}`, 'limit']]))}
    ${box(loc('Queue'), loc('MW in January'), loc('Load the grid has no room for. The regulator fines it every December.'), queue + key([[C.plain, loc('Waiting to connect')]]))}
  </div>`;
}

function table(s: Snapshot, ys: DsoYear[]): string {
  const k = (kr: number) => (kr ? money(kr) : '–');
  const row = (y: DsoYear, now: boolean) => `<tr class="${now ? 'now' : ''}"><td>${y.year}${now ? loc(' <small>so far</small>') : ''}</td><td>${money(y.tariffs + y.fees)}</td><td>${money(y.opex + y.reinvest)}</td><td>${money(y.interest)}</td><td>${k(y.storms + y.compensation)}</td><td>${k(y.flex)}</td><td class="${y.penalty ? 'neg' : ''}">${k(y.penalty ?? 0)}</td><td class="${yearResult(y) < 0 ? 'neg' : 'pos'}">${signed(yearResult(y))}</td><td>${k(y.capex)}</td><td>${now ? '–' : Math.round(y.saidi)}</td><td class="${y.shedMwh > 0 ? 'neg' : ''}">${y.shedMwh ? y.shedMwh.toFixed(0) : '–'}</td><td>${show(y.queueMw.toFixed(1))}</td></tr>`;
  return loc`<table class="dtab books"><tr><th>Year</th><th title="Bills (what the regulator allowed) and connection fees">Income</th><th title="Crews, upkeep and replacing worn grid">Running</th><th>Interest</th><th title="Repairs and compensation">Storms</th><th title="Local flexibility bought">Flexibility</th><th title="The regulator's fine for load left waiting, paid in December">Fines</th><th>Result</th><th title="Paid for new transformers, peak tariffs and the pilot">Building</th><th title="Minutes without power per customer">Minutes off</th><th title="Load cut, MWh">Cut</th><th title="Load waiting in January, MW">Queue</th></tr>
    ${ys.map((y, i) => row(y, !s.finished && i === ys.length - 1)).join('')}</table>`;
}

const CHARTS = medalSvg('<path d="M4 20h16M7 16v-4M12 16V6M17 16V9"/>');
const TABLE = medalSvg('<rect x="4" y="5" width="16" height="14" rx="1.5"/><path d="M4 10h16M4 14.5h16M10 5v14"/>');

export function booksSheet(s: Snapshot, page: BooksPage): string {
  const g = s.grid!; const ys = s.finished ? g.books : [...g.books, g.cur];
  const medal = (p: BooksPage, ic: string, label: string, tip: string) => `<button data-do="page:${p}" class="medal${page === p ? ' on' : ''}" title="${label}: ${tip}" aria-label="${label}">${ic}</button>`;
  return loc`<div class="btabs">${medal('charts', CHARTS, loc('Charts'), loc('every year at a glance'))}${medal('table', TABLE, loc('Table'), loc('every figure, year by year'))}</div><h2>${icon('finance')}Books</h2>
    <div class="bpage">${page === 'charts' ? charts(s, g, ys) : table(s, ys)}</div>
    <div class="duo dfoot"><div><small>Value created</small><b class="${g.created < 0 ? 'neg' : ''}">${signed(g.created)}</b></div><div><small>Loan</small><b>${money(g.debt)} of ${money(g.debtLimit)}</b></div></div>`;
}
