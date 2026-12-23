// Energibladet in the grid company game: the same paper every 1 January, written about the wires instead of the market.
// The page's life (pausing, the archive, closing) is in report.ts; this file only writes one issue.
import { LOCALE, loc, an } from '../i18n/i18n.ts';
import { isReady, NEWS } from './newsText.ts';
import { END_YEAR } from '../sim/data.ts';
import { PEERS, QUALITY } from '../sim/dsoData.ts';
import type { DsoView, DsoYear } from '../sim/dso.ts';
import { FORCE } from '../sim/dsoForce.ts';
import { GRID_TECH } from '../sim/dsoResearch.ts';
import { yearCosts, yearResult } from '../sim/dsoYears.ts';
import { ALMANAC, TAGLINES, deg, esc, hash, money as small, pick, town } from './paper.ts';
import type { Snapshot } from './protocol.ts';
import { townName } from './ui.ts';

const money = (kr: number): string => (Math.abs(kr) >= 1e8 ? loc`${Math.round(Math.abs(kr) / 1e6).toLocaleString(LOCALE)} Mkr` : small(kr));
const signed = (kr: number): string => (Math.abs(kr) < 500 ? loc('0 kr') : `${kr < 0 ? '−' : '+'}${money(kr)}`);
/** Every town's transformer limit, MW: compared a year later to see what was built. */
export const limitsOf = (s: Snapshot): Record<string, number> => Object.fromEntries((s.grid?.towns ?? []).map((t) => [t.id, t.limitMw]));

interface Facts {
  me: string; year: number; y: DsoYear; result: number; rank: number; of: number; leader: string;
  coldest?: number; storm?: { name: string; towns: string; thousand: number }; storms: number; failed: string[]; built: string[]; research: string[]; opened: string[];
  waiting: number; asker?: { name: string; town: string }; helper?: { name: string; job: string };
}
type Ev = Snapshot['events'][number];
const and = (xs: string[]): string => (xs.length < 2 ? xs[0] ?? '' : loc`${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);

function gather(s: Snapshot, g: DsoView, y: DsoYear, seen: Ev[], limits: Record<string, number>): Facts {
  const year = y.year; const grid = seen.filter((e) => e.kind === 'grid' || e.kind === 'loss').map((e) => e.text);
  const storms = grid.map((t) => t.match(NEWS.storm)).filter((m) => !!m).map((m) => ({ name: m![1], towns: m![2], thousand: Number(m![3]) })).sort((a, b) => b.thousand - a.thousand);
  const closing = seen.map((e) => e.text.match(NEWS.closing)).find((m) => m && Number(m[1]) === year);
  const wait = g.towns.flatMap((t) => t.requests.map((q) => ({ name: q.name, town: townName(t.id), year: q.year }))).sort((a, b) => a.year - b.year)[0]; const m = g.force.list.filter((d) => d.member); const h = m.length ? m[year % m.length].member! : undefined;
  return {
    me: g.name, year, y, result: yearResult(y), rank: g.league.findIndex((r) => r.you) + 1, of: g.league.length, leader: g.league[0].name,
    ...(closing ? { coldest: Number(closing[2]) } : {}), ...(storms[0] ? { storm: storms[0] } : {}), storms: storms.length,
    failed: grid.map((t) => t.match(NEWS.transformerDown)?.[1]).filter((x): x is string => !!x),
    // Dynamic rating lifts every limit a little; a new transformer lifts one by a third or more.
    built: g.towns.filter((t) => limits[t.id] && t.limitMw > limits[t.id] * 1.15).map((t) => townName(t.id)),
    research: Object.values(GRID_TECH).filter((T) => grid.some((t) => isReady(t, T.name))).map((T) => T.name),
    opened: seen.filter((e) => e.kind === 'market' && NEWS.opening.test(e.text)).map((e) => e.text),
    waiting: g.queueMw, ...(wait ? { asker: wait } : {}), ...(h ? { helper: { name: h.name, job: FORCE[h.role].label.toLowerCase() } } : {}),
  };
}

function headline(f: Facts): { head: string; story: string } {
  const { y } = f; const min = Math.round(y.saidi); const norm = QUALITY.normMinutes;
  const books = pick(f, 'mine', [loc`${f.me} closed the year with a result of ${signed(f.result)}.`, loc`The books of ${f.me} show ${signed(f.result)} for the year.`, loc`The year's result at ${f.me} was ${signed(f.result)}.`]);
  const light = min <= norm ? pick(f, 'light', [loc`The average customer was without power for ${min} minutes, fewer than the regulator's norm of ${norm}.`, loc`${min} minutes in the dark per customer: better than the ${norm} the regulator asks for.`])
    : pick(f, 'dark', [loc`The average customer sat in the dark for ${min} minutes, and the regulator thinks ${norm} is enough.`, loc`${min} minutes without power per customer, against a norm of ${norm}. The regulator has noticed.`]);
  const place = f.rank === 1 ? pick(f, 'p1', [loc('No grid company in the country is ranked higher.'), loc('It leads the regulator\'s table.')]) : f.rank === f.of ? loc`It is last of ${f.of} in the regulator's table.` : pick(f, 'p', [loc`It is number ${f.rank} of ${f.of} in the regulator's table, where ${f.leader} leads.`, loc`${f.leader} leads the regulator's table; ${f.me} is number ${f.rank}.`]);
  if (f.failed.length) { const t = f.failed[0]; return { head: pick(f, 'hf', [loc`${t} goes dark`, loc`Transformer gives up in ${t}`, loc`One bang, and ${t} was dark`]), story: `${pick(f, 'sf', [loc('It had stood there longer than most of its neighbours, and one day it had done enough.'), loc('The bang was heard across the river. The silence after it was heard further.')])} ${light} ${books}` }; }
  if (f.storm && f.storm.thousand >= 8) return { head: pick(f, 'hs', [loc`${f.storm.thousand},000 customers lose their light`, loc`${f.storm.name} brings down the lines`, loc('The night the trees won')]), story: loc`${f.storm.name} hit ${f.storm.towns}${f.storms > 1 ? loc`, the worst of ${f.storms} storms this year` : ''}. ${light} ${books}` };
  if (y.shedMwh > 20) return { head: pick(f, 'hc', [loc('The grid was not big enough'), loc('Power cut on the coldest evenings'), loc('Too much load, too little transformer')]), story: loc`${Math.round(y.shedMwh)} MWh had to be cut when transformers ran over their limit. ${pick(f, 'sc', [loc('Nobody had been asked beforehand.'), loc('The dinners affected have not been counted.')])} ${books}` };
  if (f.waiting > 15) return { head: pick(f, 'hq', [loc`${Math.round(f.waiting)} megawatts are waiting for a plug`, loc('The queue to the grid grows'), loc('Factories asked to wait')]), story: loc`${pick(f, 'sq', [loc('Those who want to build here are told that the wires are full.'), loc('The mayor calls it a brake on the region. The planners call it a Tuesday.')])} ${f.waiting.toFixed(0)} MW stand in line at the turn of the year${f.asker ? loc`, among them ${some(f.asker.name)} in ${f.asker.town}` : ''}. ${books}` };
  if (f.built.length) return { head: pick(f, 'hb', [loc`${f.built[0]} gets a new transformer`, loc`Room at last in ${f.built[0]}`, loc`A bigger box in ${f.built[0]}`]), story: loc`${pick(f, 'sb', [loc('It arrived at night, at walking pace, with a police car before and after.'), loc('It weighs as much as a whale and hums a little lower than the old one.')])} ${and(f.built)} can now connect more load. ${books} ${place}` };
  if (f.research.length) return { head: pick(f, 'hr', [loc`${f.me} tries something new`, loc`${f.research[0]}: it works`, loc('The grid learns a new trick')]), story: loc`${and(f.research)} went into use during ${f.year}. ${light} ${books}` };
  if (f.rank === 1) return { head: pick(f, 'h1', [loc`${f.me} tops the table`, loc`Nobody runs a grid like ${f.me}`, loc`First place for ${f.me}`]), story: `${light} ${books} ${place}` };
  if (min > norm) return { head: pick(f, 'hd', [loc('Too many dark minutes'), loc`${min} minutes without power`, loc('Candles sold well this year')]), story: `${light} ${books} ${place}` };
  return { head: pick(f, 'hn', [loc('A quiet year on the wires'), loc('The lights stayed on'), loc`${f.me} keeps the power flowing`, loc('Nothing fell down')]), story: `${light} ${books} ${place}` };
}
const some = (w: string): string => an(w.charAt(0).toLowerCase() + w.slice(1));

type Letter = { text: string; from: string };
function letters(f: Facts): Letter[] {
  const must: Letter[] = []; const may: Letter[] = []; const min = Math.round(f.y.saidi); const { y } = f; const bill = Math.round(y.tariffs / Math.max(1, y.customers) / 10) * 10;
  const L = (to: Letter[], salt: string, from: string | string[], texts: string[]): void => { to.push({ from: Array.isArray(from) ? pick(f, salt + 'f', from) : from, text: pick(f, salt, texts) }); };
  /** Letters whose text only fits its own writer. */
  const own = (to: Letter[], salt: string, pairs: [string, string][]): void => { const [from, text] = pick(f, salt, pairs); to.push({ from, text }); };
  L(must, 'sup', loc('Energitillsynen, supervision unit'), min > QUALITY.normMinutes
    ? [loc`We counted ${min} minutes without power per customer. Our norm is ${QUALITY.normMinutes}. The difference will be found on next year's income.`, loc`${min} minutes. We have checked the clock, and the clock is fine.`, loc`Our norm is ${QUALITY.normMinutes} minutes and your year had ${min}. We suggest spades, saws or sensors, in any order.`]
    : [loc`${min} minutes without power per customer. We have nothing to add, and would like it noted that this is rare.`, loc`We counted ${min} minutes. The norm is ${QUALITY.normMinutes}. A small reward follows, and no speech.`, loc`Your year had ${min} dark minutes. Somebody over there owns a chainsaw and uses it.`]);
  if (f.asker && f.waiting > 1) L(must, 'ask', loc`Project manager, ${f.asker.name.toLowerCase()}, ${f.asker.town}`, [loc('We have the land, the money and the staff. We are only missing the electricity.'), loc('We asked for a connection and were given a place in the queue. We had pictured something with more current in it.'), loc('I have learned the word "transformer" in four languages while waiting. Please connect us before I start on the fifth.'), loc('We would gladly switch off on cold evenings, if somebody would only switch us on first.')]);
  if (f.storm) L(must, 'storm', [loc`A reader in ${f.storm.towns.split(', ')[0]}`, loc('Chair, the village association'), loc('A dairy farmer')], [loc('The power was gone all night. We talked to each other. We would prefer not to do so again this winter.'), loc`I met the repair crew from ${f.me} at four in the morning. They were wet to the knees and still said good morning.`, loc('Our freezer has now been full twice this year, and empty twice.'), loc('A spruce fell on the line, as it does every autumn. I would like to nominate it for early retirement.')]);
  if (f.failed.length) L(must, 'fail', loc`A reader in ${f.failed[0]}`, [loc('I thought it was thunder. It was the substation.'), loc('The transformer was older than my husband, and made the same sound at the end.')]);
  if (y.shedMwh > 20) own(must, 'shed', [[loc('A father of three'), loc('The power was cut while the potatoes were half done. I have questions, and half-done potatoes.')], [loc('Owner, pizzeria'), loc('I understand that the grid was full. So was my restaurant.')]]);
  if (f.helper) L(may, 'force', `${f.helper.name}, ${f.helper.job}, ${f.me}`, [loc('They gave me a desk, a budget and a corridor full of people who have always done it differently. It is going well.'), loc('Last month an old fitter asked me to show him the screen again. I have framed the coffee cup.'), loc('We are asked if the new tools really work. They do. Nobody has noticed, which is how you can tell.')]);
  if (f.research.length) own(may, 'res', [[loc('A retired control-room operator'), loc`${f.research[0]}, they call it. In my day that was a man named Rune, and he had a bicycle.`], [loc('Lecturer, the technical college'), loc`So ${f.me} has ${f.research[0].charAt(0).toLowerCase() + f.research[0].slice(1)} now. I would like to see it, and to press something.`]]);
  if (f.built.length) L(may, 'built', loc`A neighbour of the substation, ${f.built[0]}`, [loc('The new transformer hums in B flat. The old one was closer to A. We are adjusting the choir.'), loc('They were three years building it and two days asking if the fence was in our way. It is.')]);
  if (y.flex > 200_000) own(may, 'flex', [[loc('Manager, freezer warehouse'), loc`${f.me} paid us to do less on cold evenings. It is the best job we have ever had.`], [loc('Caretaker, sports hall'), loc('The grid company has bought our silence, one evening at a time. We recommend it.')]]);
  L(may, 'bill', [loc('A pensioner'), loc`A reader in ${town(3)}`, loc('Treasurer, the tennis club')], [loc`I pay ${bill.toLocaleString(LOCALE)} kr a year for wires. They are good wires. I would like to visit them.`, loc`The grid bill came to ${bill.toLocaleString(LOCALE)} kr. The electricity is extra, I am told, as if one could eat the plate.`, loc`${bill.toLocaleString(LOCALE)} kr a year, and the lamp works. I have paid more for lamps that did not.`]);
  L(may, 'bank', loc('Your lenders, infrastructure desk'), f.result > 0 ? [loc`A result of ${money(f.result)}. We like grids. They stay where we left them.`, loc`We note ${money(f.result)} to the good, and that nothing has been moved out of the country.`] : [loc`A result of ${signed(f.result)}. We lend against copper, not against hope.`, loc`${signed(f.result)}. We would like to look at the transformers, all of them, slowly.`]);
  own(may, 'reader', [[loc('A reader in the valley'), loc('A man came and looked at the pole outside my house. He nodded at it. I have felt safer since.')], [loc('A schoolteacher'), loc('My class visited the control room. The children asked what happens if you press the red one. So did I.')], [loc('A summer resident'), loc('Thank you for clearing the trees under the line. The view now includes my neighbour.')], [loc('Chair, the allotment society'), loc('Who decides where the poles go? I ask as someone with one in the rhubarb.')]]);
  const start = (hash(f.me + '|order') + f.year) % may.length;
  return [...must, ...may.map((_, i) => may[(start + i) % may.length])].filter((l, i, all) => all.findIndex((x) => x.from === l.from) === i).slice(0, 3);
}
/** The other grid companies, one a year. */
const NEIGHBOURS = [loc('We share a border and a chainsaw with them. Both work.'), loc('We were asked how we compare. We compare well in the parts we chose to mention.'), loc('Our transformers are newer. Our coffee is not. We hear it is the other way round over there.'), loc('We have no queue. We have a waiting list, which is written in a nicer font.'), loc('If they need crews in the next storm, they know our number. It is engaged during storms.')];

/** One issue about the year just closed, as the page's inside. */
export function gridIssue(s: Snapshot, year: number, seen: Ev[], limits: Record<string, number>): string {
  const g = s.grid!; const y = g.books.find((b) => b.year === year) ?? g.books[g.books.length - 1]; if (!y) return '';
  const f = gather(s, g, y, seen, limits); const { head, story } = headline(f); const prev = g.books.find((b) => b.year === year - 1); const nb = PEERS.names[(hash(f.me) + year) % PEERS.names.length];
  const row = (l: string, kr: number): string => (Math.abs(kr) >= 500 ? `<tr><td>${l}</td><td>${signed(kr)}</td></tr>` : '');
  const fresh = Object.values(GRID_TECH).filter((T) => T.from === year + 1); const li = (t: string): string => `<li>${t}</li>`;
  const news = [...f.opened.map((t) => li(esc(t))), ...(g.flexFrom === year + 1 ? [li(loc('The regulator now covers what grid companies pay for <b>flexibility</b>.'))] : []), ...(f.built.length ? [li(loc`New transformer in <b>${esc(and(f.built))}</b>.`)] : []), ...fresh.map((T) => li(loc`<b>${esc(T.name)}</b> can now be developed.`))];
  // The neighbour has its say in years without news of its own.
  const neighbour = loc`<h3>${pick(f, 'nbh', [loc('Across the border'), loc('Heard from the neighbours'), loc('The other grids')])}</h3><p class="letter">“${esc(NEIGHBOURS[(hash(f.me + 'n') + year) % NEIGHBOURS.length])}”<i>— Managing director, ${esc(nb)}</i></p>`;
  return loc`<div class="mast"><h1>Fjällmarks Energiblad</h1><p>${esc(pick(f, 'tag', TAGLINES))}</p></div>
    <div class="dateline"><span>${pick(f, 'issue', [loc('New Year issue'), loc('Annual issue'), loc('First issue of the year'), loc('Year-end review')])}</span><span>1 January ${year + 1}</span><span>The year ${year} in review</span></div>
    <div class="cols"><div>
      <h2>${esc(head)}</h2><p class="story">${esc(story)}</p>
      <h3>Letters to the editor</h3>${letters(f).map((l) => `<p class="letter">“${esc(l.text)}”<i>— ${esc(l.from)}</i></p>`).join('')}
      ${news.length ? loc`<h3>New ${year + 1 > END_YEAR ? loc('this year') : loc`in ${year + 1}`}</h3><ul>${news.join('')}</ul>` : neighbour}
      ${ALMANAC[year] ? `<h3>${pick(f, 'brief', [loc('In brief'), loc('Heard in the valley'), loc('Notes from the year'), loc('Elsewhere in Fjällmark')])}</h3><p class="letter">${esc(pick(f, 'alm', ALMANAC[year]))}</p>` : ''}
    </div><div>
      <h3>${esc(f.me)}: result for ${year}</h3>
      <table>${row(loc('Bills to customers'), y.tariffs)}${row(loc('Connection fees'), y.fees)}<tr class="total"><td>Income</td><td>${signed(y.tariffs + y.fees)}</td></tr>
      ${row(loc('Running the grid'), -(y.opex + y.reinvest))}${row(loc('Interest'), -y.interest)}${row(loc('Storms and compensation'), -(y.storms + y.compensation))}${row(loc('Flexibility'), -y.flex)}${row(loc('Fines for the queue'), -(y.penalty ?? 0))}<tr class="total"><td>Costs</td><td>${signed(-yearCosts(y))}</td></tr>
      <tr class="total"><td>Result</td><td class="${f.result < 0 ? 'neg' : 'pos'}">${signed(f.result)}</td></tr>
      <tr><td>Loan at year end${prev?.debt !== undefined && y.debt !== undefined ? loc` <span class="muted">(${signed(y.debt - prev.debt)} in the year)</span>` : ''}</td><td>${money(y.debt ?? g.debt)}</td></tr></table>
      <h3>On the wires</h3>
      <table><tr><td>Minutes without power <span class="muted">(norm ${QUALITY.normMinutes})</span></td><td class="${y.saidi > QUALITY.normMinutes ? 'neg' : ''}">${Math.round(y.saidi)}</td></tr>${y.shedMwh >= 1 ? loc`<tr><td>Load cut</td><td class="neg">${Math.round(y.shedMwh)} MWh</td></tr>` : ''}<tr><td>Waiting to connect</td><td>${f.waiting.toFixed(1)} MW</td></tr>${f.coldest !== undefined ? loc`<tr><td>Coldest hour</td><td>${deg(f.coldest)}</td></tr>` : ''}</table>
      <h3>The regulator's table</h3>
      <table>${g.league.map((r, i) => loc`<tr class="${r.you ? 'me' : ''}"><td>${i + 1}. ${esc(r.name)}</td><td>${r.total} points</td></tr>`).join('')}</table>
    </div></div>`;
}
