// The cards of the close-up town view in the grid company game: who stands at the edge of town wanting power, the people
// behind it, and the substation. dsoUi.ts owns the numbers' formats and the buttons' actions; this module lays them out.
import { LOCALE, loc } from '../i18n/i18n.ts';
import * as G from '../sim/dsoData.ts';
import type { DsoCustomer, DsoTownView, DsoView } from '../sim/dso.ts';
import { LAST, STAFF_MEN, STAFF_WOMEN } from '../sim/prospects.ts';
import { SPOT_IDS, SPOTS } from '../sim/dsoVisits.ts';
import { portrait } from './portrait.ts';
import type { Snapshot } from './protocol.ts';
import type { BigSite } from './townTypes.ts';
import { esc, icon, money, oddsBar } from './ui.ts';
import './dsoVisits.css';

const ICON: Record<string, string> = { 'Data centre': 'server', 'Truck charging hub': 'ev', 'Bus depot': 'ev', 'Ferry charger': 'ev', 'Cold store': 'freezer', 'District heating boiler': 'heatpump', 'Heat pump plant': 'heatpump', 'Greenhouse park': 'temp', 'Fish farm': 'drop' };
const iconOf = (name: string): string => Object.entries(ICON).find(([k]) => loc(k) === name)?.[1] ?? 'industry';
const mw1 = (x: number): string => loc`${x.toFixed(1)} MW`;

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
  return { name: `${pick([...STAFF_WOMEN, ...STAFF_MEN], n * 7 + 3)} ${pick(LAST, n * 11 + 5)}`, role: pick([loc('Project manager'), loc('Site manager'), loc('Head of energy'), loc('Plant director')], n) };
};
const SAYS = {
  waiting: [loc('We have the land and the money. What we lack is a cable.'), loc('The diggers are booked. When can you say yes?'), loc('Another town has called us. We would rather build here.'), loc('Every month in your queue costs us a month of sales.')],
  long: [loc('We asked you years ago. The sign out here has faded.'), loc('The board asks me every quarter why the field is still empty.'), loc('My grandchildren may see this place built, at this pace.')],
  building: [loc('Mind the crane. We start up in a few months.'), loc('The power is in. Now we only need walls.'), loc('Half the town came to see the first machine arrive.')],
  flexible: [loc('We can take a cold evening off now and then. Just warn us.'), loc('The cuts are fine so far. The empty field was worse.'), loc('We planned for a few dark evenings a year. Keep it at that.')],
  firm: [loc('Power every hour of the year. Nobody here thinks about it any more.'), loc('We hired forty people from town last year.'), loc('It just works. That is the best thing I can say about a grid company.')],
};

/** With nothing picked: the transformer in one line, and everyone big in town. */
export function townOverview(s: Snapshot, t: DsoTownView, capBar: string, name: string): string {
  const all = bigOf(t); 
  const shown = all.slice(0, 7);
  return loc`<div class="tvc-h">${icon('town', 'aico')}<div><h3>${esc(name)}</h3><span>${Math.round(t.customers / 1000)} thousand customers on your wires</span></div></div>
    <button class="tvrow sub" data-tv-lot="substation" title="Order a transformer, a peak tariff or flexibility for the winter">${icon('lensLoading', 'aico')}<span><b>Substation</b><small>Connected ${t.promisedMw.toFixed(0)} of ${t.limitMw.toFixed(0)} MW${t.project ? loc` · new one ${t.project.readyYear}` : ''}</small>${capBar}</span></button>
    <h4>Big customers</h4>${shown.map(({ q, phase }) => `<button class="tvrow" data-tv-lot="big:${q.id}">${icon(iconOf(q.name), 'aico')}<span><b>${esc(q.name)}</b><small>${mw1(q.mw)} · ${phase === 'waiting' ? loc`asked in ${q.year}` : phase === 'building' ? loc('still building') : loc`since ${q.year}`}</small></span><em class="${phase === 'waiting' ? 'warnc' : q.flexible ? 'flx' : 'firm'}">${phase === 'waiting' ? loc('Waiting') : q.flexible ? loc('Flexible') : loc('Firm')}</em></button>`).join('')}
    ${all.length ? '' : loc('<div class="fine">No factory, depot or data centre has asked for power here yet. When one does, it stakes out its field at the edge of town.</div>')}${all.length > shown.length ? loc`<div class="fine">And ${all.length - shown.length} more.</div>` : ''}`;
}

/** What a flexible agreement means, and what its button says about the money. */
export const flexTip = (g: DsoView): string => loc`Connect it now and take about half the fee. It is the first to be cut on overloaded evenings, for ${G.FLEX_AGREEMENT.cutKrPerMwh.toLocaleString(LOCALE)} kr per MWh. ${g.drawUpKr ? loc`Drawing up the agreement costs ${g.drawUpKr / 1e6} Mkr, also if the customer turns out to be only on paper and withdraws.` : loc('Your flex developer draws it up for free. If the customer is only on paper it withdraws.')}`;
export const feeLine = (q: DsoCustomer, drawUpKr: number): string => (drawUpKr ? loc`costs ${drawUpKr / 1e6}, pays ${money(q.fee)}` : loc`pays you ${money(q.fee)}`);
/** One big customer: who runs it, its terms, and the next step you can take. */
export function bigCard(s: Snapshot, g: DsoView, t: DsoTownView, lot: string, armed = ''): string {
  const hit = find(t, lot); if (!hit) return loc('<div class="fine">They have given up and taken down the sign.</div>');
  const { q, phase } = hit; const who = contactOf(q); const wait = phase === 'waiting'; const years = s.year - q.year;
  const say = pick(wait && years >= 2 ? SAYS.long : SAYS[phase !== 'running' ? phase : q.flexible ? 'flexible' : 'firm'], q.id * 5 + q.year);
  const fine = q.mw * G.QUEUE_PENALTY.krPerMwYear * G.LEVELS[g.level].queue;
  const act = wait ? { key: `flex:${q.id}`, label: loc('Flexible agreement'), tip: flexTip(g) }
    : q.flexible ? { key: `firm:${q.id}`, label: loc('Make it firm'), tip: loc('It pays the rest of the fee, counts against the transformer like everyone else, and is no longer cut first.') } : undefined;
  return `<div class="tvc-h">${icon(iconOf(q.name), 'aico')}<div><h3>${esc(q.name)}</h3><span>${mw1(q.mw)} · ${wait ? loc('waiting to connect') : `${q.flexible ? loc('on a flexible agreement') : loc('firmly connected')}${phase === 'building' ? loc(', still building') : ''}`}</span></div></div>
    <div class="who">${portrait(who.name)}<div class="say"><div class="nm"><b>${esc(who.name)}</b><span>${who.role}</span></div><q>${esc(say)}</q></div></div>
    <div class="kv"><span>${wait ? loc('Asked in') : loc('Connected in')}</span><b>${q.year}</b>${wait ? loc`<span title="Every December the regulator fines you for load left waiting">Fine while it waits</span><b class="neg">${money(fine)} a year</b><span title="Each January new load is connected as long as there is room for it">Room for more in January</span><b>${mw1(t.freeMw)}</b>${t.project ? loc`<span>New transformer</span><b>January ${t.project.readyYear}</b>` : ''}` : loc`<span>On cold evenings</span><b>${q.flexible ? loc('cut first') : loc('never cut first')}</b>`}
      ${wait || q.flexible ? loc`<span title="At most ${Math.round(g.flexShare * 100)}% of a transformer may be on such terms">Flexible in town</span><b>${t.flexibleMw.toFixed(1)} of ${mw1(t.flexLimitMw)}</b>` : ''}</div>
    ${wait && q.look ? lookInto(q, q.look) : ''}
    <div class="tvduo">${act ? `<button class="order" data-dso="${act.key}" ${q.block ? 'disabled' : ''} title="${esc(act.tip)}"><b>${act.label}</b><small>${q.block ? esc(q.block) : feeLine(q, wait ? g.drawUpKr : 0)}</small></button>` : ''}${wait && q.look ? strike(q, q.look, armed) : ''}</div>`;
}

type Look = NonNullable<DsoCustomer['look']>;
/** Is it serious? Six things to ask about, a few of them at most, and what you have seen so far. The rows are always there, so nothing moves when a sign comes in. */
function lookInto(q: DsoCustomer, l: Look): string {
  const seen = new Map(l.clues.map((c) => [c.spot, c])); const rows = Math.max(2, l.clues.length + l.left);
  return loc`<div class="look"><h4>Is it serious?<em>${l.left ? loc`${l.left} question${l.left === 1 ? '' : 's'} left` : loc('No more questions')}</em></h4>
    <div class="spots">${SPOT_IDS.map((k) => { const c = seen.get(k); return `<button class="spot${c ? (c.good ? ' good' : ' bad') : ''}" data-dso="look:${q.id}:${k}" ${c || !l.left ? 'disabled' : ''} title="${esc(SPOTS[k].about)}">${icon(SPOTS[k].icon)}<b>${SPOTS[k].label}</b></button>`; }).join('')}</div>
    <div class="clues">${Array.from({ length: rows }, (_, i) => { const c = l.clues[i]; return `<p class="${c ? (c.good ? 'good' : 'bad') : 'none'}">${c ? esc(c.text) : ''}</p>`; }).join('')}</div>
    <div class="srow" title="From the signs you have seen, and the years it has waited: a project on paper gives up in the end. A little more than half of those who ask are serious."><span>${l.proven ? loc('It has proved itself') : loc('How serious it looks')}</span>${oddsBar(l.serious)}</div></div>`;
}
function strike(q: DsoCustomer, l: Look, armed: string): string {
  const key = `strike:${q.id}`; const on = armed === key;
  return `<button class="order${on ? ' risk' : ''}" data-dso="${key}" ${l.strikeBlock ? 'disabled' : ''} title="${esc(loc`Take it off the queue as only on paper: no more fines for it, and the forecast is smaller. If it is serious it appeals, keeps its place, and you are fined ${money(l.fine)}.`)}"><b>${on ? loc('Sure? Again') : loc('Strike it off')}</b><small>${l.strikeBlock ? esc(l.strikeBlock) : loc`${money(l.fine)} if wrong`}</small></button>`;
}
