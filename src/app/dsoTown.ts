// The cards of the close-up town view in the grid company game: who stands at the edge of town wanting power, the people
// behind it, and the substation. dsoUi.ts owns the numbers' formats and the buttons' actions; this module lays them out.
import * as G from '../sim/dsoData.ts';
import type { DsoCustomer, DsoTownView, DsoView } from '../sim/dso.ts';
import { LAST, STAFF_MEN, STAFF_WOMEN } from '../sim/prospects.ts';
import { portrait } from './portrait.ts';
import type { Snapshot } from './protocol.ts';
import type { BigSite } from './townTypes.ts';
import { esc, icon, money } from './ui.ts';

const ICON: Record<string, string> = { 'Data centre': 'server', 'Truck charging hub': 'ev', 'Bus depot': 'ev', 'Ferry charger': 'ev', 'Cold store': 'freezer', 'District heating boiler': 'heatpump', 'Heat pump plant': 'heatpump', 'Greenhouse park': 'temp', 'Fish farm': 'drop' };
const iconOf = (name: string): string => ICON[name] ?? 'industry';
const mw1 = (x: number): string => `${x.toFixed(1)} MW`;

/** Everyone big in a town, those who wait first. */
export const bigOf = (t: DsoTownView): { q: DsoCustomer; phase: BigSite['phase'] }[] => {
  const on = [...t.connected.filter((q) => q.flexible), ...t.connected.filter((q) => !q.flexible)];
  return [...t.requests.map((q) => ({ q, phase: 'waiting' as const })), ...on.map((q) => ({ q, phase: q.building ? 'building' as const : 'running' as const }))];
};
export const bigSites = (t: DsoTownView): BigSite[] => bigOf(t).map(({ q, phase }) => ({ id: `big:${q.id}`, order: q.order, name: q.name, mw: q.mw, phase, terms: phase === 'waiting' ? 'waiting' : q.flexible ? 'flexible' : 'firm' }));
const find = (t: DsoTownView, lot: string) => bigOf(t).find(({ q }) => `big:${q.id}` === lot);
export const bigName = (t: DsoTownView, lot: string): string => { const x = find(t, lot); return x ? x.q.name : ''; };

const pick = <T,>(xs: readonly T[], n: number): T => xs[((n % xs.length) + xs.length) % xs.length];
/** The person in charge of a big customer: the same one every time. */
const contactOf = (q: DsoCustomer): { name: string; role: string } => {
  const n = q.id * 13 + Math.round(q.mw * 10);
  return { name: `${pick([...STAFF_WOMEN, ...STAFF_MEN], n * 7 + 3)} ${pick(LAST, n * 11 + 5)}`, role: pick(['Project manager', 'Site manager', 'Head of energy', 'Plant director'], n) };
};
const SAYS = {
  waiting: ['We have the land and the money. What we lack is a cable.', 'The diggers are booked. When can you say yes?', 'Another town has called us. We would rather build here.', 'Every month in your queue costs us a month of sales.'],
  long: ['We asked you years ago. The sign out here has faded.', 'The board asks me every quarter why the field is still empty.', 'My grandchildren may see this place built, at this pace.'],
  building: ['Mind the crane. We start up in a few months.', 'The power is in. Now we only need walls.', 'Half the town came to see the first machine arrive.'],
  flexible: ['We can take a cold evening off now and then. Just warn us.', 'The cuts are fine so far. The empty field was worse.', 'We planned for a few dark evenings a year. Keep it at that.'],
  firm: ['Power every hour of the year. Nobody here thinks about it any more.', 'We hired forty people from town last year.', 'It just works. That is the best thing I can say about a grid company.'],
};

/** With nothing picked: the transformer in one line, and everyone big in town. */
export function townOverview(s: Snapshot, t: DsoTownView, capBar: string, name: string): string {
  const all = bigOf(t); 
  const shown = all.slice(0, 7);
  return `<div class="tvc-h">${icon('town', 'aico')}<div><h3>${esc(name)}</h3><span>${Math.round(t.customers / 1000)} thousand customers on your wires</span></div></div>
    <button class="tvrow sub" data-tv-lot="substation" title="Order a transformer, a peak tariff or flexibility for the winter">${icon('lensLoading', 'aico')}<span><b>Substation</b><small>Connected ${t.promisedMw.toFixed(0)} of ${t.limitMw.toFixed(0)} MW${t.project ? ` · new one ${t.project.readyYear}` : ''}</small>${capBar}</span></button>
    <h4>Big customers</h4>${shown.map(({ q, phase }) => `<button class="tvrow" data-tv-lot="big:${q.id}">${icon(iconOf(q.name), 'aico')}<span><b>${esc(q.name)}</b><small>${mw1(q.mw)} · ${phase === 'waiting' ? `asked in ${q.year}` : phase === 'building' ? 'still building' : `since ${q.year}`}</small></span><em class="${phase === 'waiting' ? 'warnc' : q.flexible ? 'flx' : 'firm'}">${phase === 'waiting' ? 'Waiting' : q.flexible ? 'Flexible' : 'Firm'}</em></button>`).join('')}
    ${all.length ? '' : '<div class="fine">No factory, depot or data centre has asked for power here yet. When one does, it stakes out its field at the edge of town.</div>'}${all.length > shown.length ? `<div class="fine">And ${all.length - shown.length} more.</div>` : ''}`;
}

/** One big customer: who runs it, its terms, and the next step you can take. */
export function bigCard(s: Snapshot, g: DsoView, t: DsoTownView, lot: string): string {
  const hit = find(t, lot); if (!hit) return '<div class="fine">They have given up and taken down the sign.</div>';
  const { q, phase } = hit; const who = contactOf(q); const wait = phase === 'waiting'; const years = s.year - q.year;
  const say = pick(wait && years >= 2 ? SAYS.long : SAYS[phase !== 'running' ? phase : q.flexible ? 'flexible' : 'firm'], q.id * 5 + q.year);
  const fine = q.mw * G.QUEUE_PENALTY.krPerMwYear * G.LEVELS[g.level].queue;
  const act = wait ? { key: `flex:${q.id}`, label: 'Flexible agreement', tip: `Connect it now and take half the fee. It is the first to be cut on overloaded evenings, for ${G.FLEX_AGREEMENT.cutKrPerMwh.toLocaleString('en')} kr per MWh. If it is only on paper it withdraws.` }
    : q.flexible ? { key: `firm:${q.id}`, label: 'Make it firm', tip: 'It pays the rest of the fee, counts against the transformer like everyone else, and is no longer cut first.' } : undefined;
  return `<div class="tvc-h">${icon(iconOf(q.name), 'aico')}<div><h3>${esc(q.name)}</h3><span>${mw1(q.mw)} · ${wait ? 'waiting to connect' : `${q.flexible ? 'on a flexible agreement' : 'firmly connected'}${phase === 'building' ? ', still building' : ''}`}</span></div></div>
    <div class="who">${portrait(who.name)}<div class="say"><div class="nm"><b>${esc(who.name)}</b><span>${who.role}</span></div><q>${esc(say)}</q></div></div>
    <div class="kv"><span>${wait ? 'Asked in' : 'Connected in'}</span><b>${q.year}</b>${wait ? `<span title="Every December the regulator fines you for load left waiting">Fine while it waits</span><b class="neg">${money(fine)} a year</b><span title="Each January new load is connected as long as there is room for it">Room for more in January</span><b>${mw1(t.freeMw)}</b>` : `<span>On cold evenings</span><b>${q.flexible ? 'cut first' : 'never cut first'}</b>`}
      ${wait || q.flexible ? `<span title="At most a quarter of a transformer may be on such terms">Flexible in town</span><b>${t.flexibleMw.toFixed(1)} of ${mw1(t.flexLimitMw)}</b>` : ''}</div>
    ${act ? `<button class="order wide" data-dso="${act.key}" ${q.block ? 'disabled' : ''} title="${esc(act.tip)}"><b>${act.label}</b><small>${q.block ? esc(q.block) : `pays you ${money(q.fee)}`}</small></button>` : ''}
    ${wait ? `<div class="tvs">${t.project ? `A new transformer is on its way, ready in January ${t.project.readyYear}.` : 'A new transformer or flexibility for the winter makes room too: see the substation.'}</div>` : ''}`;
}
