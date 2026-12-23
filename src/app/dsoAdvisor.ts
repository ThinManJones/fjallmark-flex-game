// The advisor in the grid company game: the same card and rules as advisor.ts, with advice about the wires. Most urgent first.
import { LOCALE, loc, show } from '../i18n/i18n.ts';
import { END_YEAR, LOCAL_MARKET } from '../sim/data.ts';
import { GRID } from '../sim/dsoData.ts';
import type { Tip } from './advisor.ts';
import type { Snapshot } from './protocol.ts';
import { money as small, townName } from './ui.ts';

const mw = (x: number, d = 0): string => loc`${x.toFixed(d)} MW`;
const pct = (x: number): string => show(`${Math.round(x * 100)}%`);
const money = (kr: number): string => (Math.abs(kr) >= 1e8 ? loc`${Math.round(kr / 1e6).toLocaleString(LOCALE)} Mkr` : small(kr));

export function gridTips(s: Snapshot): Tip[] {
  const g = s.grid!; const out: Tip[] = []; const room = g.debtLimit - g.debt; const share = g.debt / Math.max(1, g.debtLimit);
  if (g.monthsOverLimit) { const left = Math.max(1, GRID.monthsOverLimitToBankrupt - g.monthsOverLimit); out.push({ key: 'over', level: 'warn', title: loc('The loan is over the limit'), text: loc`You owe ${money(-room)} more than the lenders allow, and they close the company in ${left} month${left === 1 ? '' : 's'}. Order nothing new, take the fees of customers you can connect, and wait for a finished transformer to lift the limit.`, label: loc('Open Books'), act: { kind: 'open', w: 'books' } }); }
  else if (share > 0.96 && s.year > 2012) out.push({ key: 'near', level: 'warn', title: loc('Little left to borrow'), text: loc`Only ${money(room)} of loan is left. A storm or a transformer order can take you over the limit. New transformers count towards it first when they stand in the grid.`, label: loc('Open Books'), act: { kind: 'open', w: 'books' } });

  // Before winter: the towns that will not manage as they are.
  const winter = s.month === 0 ? s.year : s.year + 1; const tight = [...g.towns].filter((t) => t.winterPeak > 1.01).sort((a, b) => b.winterPeak - a.winterPeak)[0];
  if (tight && s.month >= 5 && s.month <= 9) {
    const way = tight.hydro && !tight.hydro.block ? loc('It lies near the dam, so Fjällkraft can hold load back for it: book hydro before the end of October.') : g.localOpen ? loc`Ask for ${mw(Math.max(1, Math.ceil((tight.winterPeak - 1) * tight.limitMw)))} in its local tender before 1 November.` : !tight.peakTariffBlock ? loc('A peak tariff there moves some of the load away from the worst hours.') : loc('Take care with flexible agreements there: they are the first to be cut when it gets too much.');
    out.push({ key: `tight-${tight.id}-${winter}`, level: 'warn', title: loc`${townName(tight.id)} is too small for the winter`, text: loc`The peak in winter ${winter} is expected to reach ${pct(tight.winterPeak)} of what its transformer can take. ${way}`, label: loc`Show ${townName(tight.id)}`, act: { kind: 'town', id: tight.id } });
  }

  for (const r of s.reforms) if (r.opened && r.id === 'local') out.push({ key: 'reform-local', level: 'news', title: loc('New: local flexibility'), text: loc`You may now buy flexibility town by town. Set how many megawatts you want and the most you pay in each tight town. The tender runs every 1 November and pays at most ${money(LOCAL_MARKET.krPerMwSeason)} per MW for a winter.`, label: loc('Open Network'), act: { kind: 'open', w: 'network' } });
  if (g.flexCovered && s.year <= g.flexFrom + 1) out.push({ key: 'covered', level: 'news', title: loc('New: flexibility is paid for'), text: loc`From ${g.flexFrom} the regulator lets you bill customers for the flexibility you buy. It no longer eats your result, so it can stand in for a transformer for some years.`, label: loc('Open Regulator'), act: { kind: 'open', w: 'regulator' } });
  const worn = g.towns.filter((t) => t.trafo.condition === 'worn' && !t.project && t.trafo.risk > 0.12).sort((a, b) => b.trafo.risk - a.trafo.risk)[0];
  if (worn) out.push({ key: `worn-${worn.id}`, level: 'news', title: loc`Worn transformer in ${townName(worn.id)}`, text: loc`It was built in ${worn.trafo.built}, and each year now it may break down and leave the town dark. ${worn.trafo.refurbish.block ? loc('A new one is the only cure.') : loc`New oil and windings cost ${money(worn.trafo.refurbish.cost)} and make it twelve years younger. A new one lasts.`}`, label: loc`Show ${townName(worn.id)}`, act: { kind: 'town', id: worn.id } });

  // Three years ahead is what a larger transformer needs.
  const next = [...g.towns].filter((t) => !t.project && t.outlook3 > 1 && t.trafo.sizes.some((z) => !z.block && z.factor > 1 && z.cost < room * 0.8)).sort((a, b) => b.outlook3 - a.outlook3)[0];
  if (next && s.year + 3 <= END_YEAR) out.push({ key: `build-${next.id}`, level: 'tip', title: loc`${townName(next.id)} is running out of room`, text: loc`In ${s.year + 3} its peak is expected at ${pct(next.outlook3)} of the limit. A larger transformer takes about three years, so the time to order is now. "Renew it" in the town shows how long each size is enough.`, label: loc`Show ${townName(next.id)}`, act: { kind: 'town', id: next.id } });
  const ask = g.towns.flatMap((t) => t.requests.map((q) => ({ t, q }))).filter((x) => !x.q.block && x.q.look && (x.q.look.proven || x.q.look.serious > 0.6)).sort((a, b) => b.q.fee - a.q.fee)[0];
  if (ask) out.push({ key: `ask-${ask.q.id}`, level: 'tip', title: loc`${ask.q.name} is waiting in ${townName(ask.t.id)}`, text: loc`It wants ${mw(ask.q.mw, 1)} and there is no room for a firm connection. On a flexible agreement it can start now and pay ${money(ask.q.fee)}: it is simply the first to be cut on overloaded evenings.`, label: loc`Show ${townName(ask.t.id)}`, act: { kind: 'town', id: ask.t.id } });
  const lab = g.research.items.filter((r) => r.state === 'available' && !r.block).sort((a, b) => a.cost - b.cost)[0];
  if (lab && lab.cost < room * 0.5) out.push({ key: `lab-${lab.id}`, level: 'tip', title: loc`${lab.name} can be started`, text: loc`${lab.effect} It costs ${money(lab.cost)}, takes ${lab.months} months, and what it gives lasts for the rest of the run.`, label: loc('Open Research'), act: { kind: 'open', w: 'research' } });
  const free = g.force.desks - g.force.taken;
  if (free > 0 && s.hour > 24 * 90) out.push({ key: `desk-${g.force.desks}-${s.year}`, level: 'tip', title: free === 1 ? loc('A desk stands empty') : loc`${free} desks stand empty`, text: loc('Someone on the task force leads research beside the consultants and does a job every day too. New people offer themselves each January.'), label: loc('Open Task force'), act: { kind: 'open', w: 'force' } });
  if (!g.pilot && !g.pilotBlock && g.pilotCost < room * 0.3 && g.towns.some((t) => t.outlook3 > 1)) out.push({ key: 'pilot', level: 'tip', title: loc('You can be first with flexibility'), text: loc`A pilot market lets you buy local flexibility before the rules open for everyone. It costs ${money(g.pilotCost)}, and helps towns whose transformer comes too late.`, label: loc('Open Regulator'), act: { kind: 'open', w: 'regulator' } });
  return out;
}
