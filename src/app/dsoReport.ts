// Energibladet in the grid company game: the same paper every 1 January, written about the wires instead of the market.
// The page's life (pausing, the archive, closing) is in report.ts; this file only writes one issue.
import { END_YEAR } from '../sim/data.ts';
import { PEERS, QUALITY } from '../sim/dsoData.ts';
import type { DsoView, DsoYear } from '../sim/dso.ts';
import { FORCE } from '../sim/dsoForce.ts';
import { GRID_TECH } from '../sim/dsoResearch.ts';
import { yearCosts, yearResult } from '../sim/dsoYears.ts';
import { ALMANAC, TAGLINES, deg, esc, hash, money as small, pick, town } from './paper.ts';
import type { Snapshot } from './protocol.ts';
import { townName } from './ui.ts';

const money = (kr: number): string => (Math.abs(kr) >= 1e8 ? `${Math.round(Math.abs(kr) / 1e6).toLocaleString('en')} Mkr` : small(kr));
const signed = (kr: number): string => (Math.abs(kr) < 500 ? '0 kr' : `${kr < 0 ? '−' : '+'}${money(kr)}`);
/** Every town's transformer limit, MW: compared a year later to see what was built. */
export const limitsOf = (s: Snapshot): Record<string, number> => Object.fromEntries((s.grid?.towns ?? []).map((t) => [t.id, t.limitMw]));

interface Facts {
  me: string; year: number; y: DsoYear; result: number; rank: number; of: number; leader: string;
  coldest?: number; storm?: { name: string; towns: string; thousand: number }; storms: number; failed: string[]; built: string[]; research: string[]; opened: string[];
  waiting: number; asker?: { name: string; town: string }; helper?: { name: string; job: string };
}
type Ev = Snapshot['events'][number];
const and = (xs: string[]): string => (xs.length < 2 ? xs[0] ?? '' : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);

function gather(s: Snapshot, g: DsoView, y: DsoYear, seen: Ev[], limits: Record<string, number>): Facts {
  const year = y.year; const grid = seen.filter((e) => e.kind === 'grid' || e.kind === 'loss').map((e) => e.text);
  const storms = grid.map((t) => t.match(/^(.+?): (.+)\. (\d+) thousand customers out/)).filter((m) => !!m).map((m) => ({ name: m![1], towns: m![2], thousand: Number(m![3]) })).sort((a, b) => b.thousand - a.thousand);
  const closing = seen.map((e) => e.text.match(/^(\d{4}) closes\. Coldest hour (-?\d+) °C/)).find((m) => m && Number(m[1]) === year);
  const wait = g.towns.flatMap((t) => t.requests.map((q) => ({ name: q.name, town: townName(t.id), year: q.year }))).sort((a, b) => a.year - b.year)[0]; const m = g.force.list.filter((d) => d.member); const h = m.length ? m[year % m.length].member! : undefined;
  return {
    me: g.name, year, y, result: yearResult(y), rank: g.league.findIndex((r) => r.you) + 1, of: g.league.length, leader: g.league[0].name,
    ...(closing ? { coldest: Number(closing[2]) } : {}), ...(storms[0] ? { storm: storms[0] } : {}), storms: storms.length,
    failed: grid.map((t) => t.match(/^The transformer in (.+?) (?:breaks down|fails under)/)?.[1]).filter((x): x is string => !!x),
    // Dynamic rating lifts every limit a little; a new transformer lifts one by a third or more.
    built: g.towns.filter((t) => limits[t.id] && t.limitMw > limits[t.id] * 1.15).map((t) => townName(t.id)),
    research: Object.values(GRID_TECH).filter((T) => grid.some((t) => t.startsWith(`Research done: ${T.name}.`))).map((T) => T.name),
    opened: seen.filter((e) => e.kind === 'market' && /\bopens\b|may now buy/.test(e.text)).map((e) => e.text),
    waiting: g.queueMw, ...(wait ? { asker: wait } : {}), ...(h ? { helper: { name: h.name, job: FORCE[h.role].label.toLowerCase() } } : {}),
  };
}

function headline(f: Facts): { head: string; story: string } {
  const { y } = f; const min = Math.round(y.saidi); const norm = QUALITY.normMinutes;
  const books = pick(f, 'mine', [`${f.me} closed the year with a result of ${signed(f.result)}.`, `The books of ${f.me} show ${signed(f.result)} for the year.`, `The year's result at ${f.me} was ${signed(f.result)}.`]);
  const light = min <= norm ? pick(f, 'light', [`The average customer was without power for ${min} minutes, fewer than the regulator's norm of ${norm}.`, `${min} minutes in the dark per customer: better than the ${norm} the regulator asks for.`])
    : pick(f, 'dark', [`The average customer sat in the dark for ${min} minutes, and the regulator thinks ${norm} is enough.`, `${min} minutes without power per customer, against a norm of ${norm}. The regulator has noticed.`]);
  const place = f.rank === 1 ? pick(f, 'p1', ['No grid company in the country is ranked higher.', 'It leads the regulator\'s table.']) : f.rank === f.of ? `It is last of ${f.of} in the regulator's table.` : pick(f, 'p', [`It is number ${f.rank} of ${f.of} in the regulator's table, where ${f.leader} leads.`, `${f.leader} leads the regulator's table; ${f.me} is number ${f.rank}.`]);
  if (f.failed.length) { const t = f.failed[0]; return { head: pick(f, 'hf', [`${t} goes dark`, `Transformer gives up in ${t}`, `One bang, and ${t} was dark`]), story: `${pick(f, 'sf', ['It had stood there longer than most of its neighbours, and one day it had done enough.', 'The bang was heard across the river. The silence after it was heard further.'])} ${light} ${books}` }; }
  if (f.storm && f.storm.thousand >= 8) return { head: pick(f, 'hs', [`${f.storm.thousand},000 customers lose their light`, `${f.storm.name} brings down the lines`, 'The night the trees won']), story: `${f.storm.name} hit ${f.storm.towns}${f.storms > 1 ? `, the worst of ${f.storms} storms this year` : ''}. ${light} ${books}` };
  if (y.shedMwh > 20) return { head: pick(f, 'hc', ['The grid was not big enough', 'Power cut on the coldest evenings', 'Too much load, too little transformer']), story: `${Math.round(y.shedMwh)} MWh had to be cut when transformers ran over their limit. ${pick(f, 'sc', ['Nobody had been asked beforehand.', 'The dinners affected have not been counted.'])} ${books}` };
  if (f.waiting > 15) return { head: pick(f, 'hq', [`${Math.round(f.waiting)} megawatts are waiting for a plug`, 'The queue to the grid grows', 'Factories asked to wait']), story: `${pick(f, 'sq', ['Those who want to build here are told that the wires are full.', 'The mayor calls it a brake on the region. The planners call it a Tuesday.'])} ${f.waiting.toFixed(0)} MW stand in line at the turn of the year${f.asker ? `, among them ${an(f.asker.name)} in ${f.asker.town}` : ''}. ${books}` };
  if (f.built.length) return { head: pick(f, 'hb', [`${f.built[0]} gets a new transformer`, `Room at last in ${f.built[0]}`, `A bigger box in ${f.built[0]}`]), story: `${pick(f, 'sb', ['It arrived at night, at walking pace, with a police car before and after.', 'It weighs as much as a whale and hums a little lower than the old one.'])} ${and(f.built)} can now connect more load. ${books} ${place}` };
  if (f.research.length) return { head: pick(f, 'hr', [`${f.me} tries something new`, `${f.research[0]}: it works`, 'The grid learns a new trick']), story: `${and(f.research)} went into use during ${f.year}. ${light} ${books}` };
  if (f.rank === 1) return { head: pick(f, 'h1', [`${f.me} tops the table`, `Nobody runs a grid like ${f.me}`, `First place for ${f.me}`]), story: `${light} ${books} ${place}` };
  if (min > norm) return { head: pick(f, 'hd', ['Too many dark minutes', `${min} minutes without power`, 'Candles sold well this year']), story: `${light} ${books} ${place}` };
  return { head: pick(f, 'hn', ['A quiet year on the wires', 'The lights stayed on', `${f.me} keeps the power flowing`, 'Nothing fell down']), story: `${light} ${books} ${place}` };
}
const an = (w: string): string => { const x = w.charAt(0).toLowerCase() + w.slice(1); return `${/^[aeiou]/.test(x) ? 'an' : 'a'} ${x}`; };

type Letter = { text: string; from: string };
function letters(f: Facts): Letter[] {
  const must: Letter[] = []; const may: Letter[] = []; const min = Math.round(f.y.saidi); const { y } = f; const bill = Math.round(y.tariffs / Math.max(1, y.customers) / 10) * 10;
  const L = (to: Letter[], salt: string, from: string | string[], texts: string[]): void => { to.push({ from: Array.isArray(from) ? pick(f, salt + 'f', from) : from, text: pick(f, salt, texts) }); };
  /** Letters whose text only fits its own writer. */
  const own = (to: Letter[], salt: string, pairs: [string, string][]): void => { const [from, text] = pick(f, salt, pairs); to.push({ from, text }); };
  L(must, 'sup', 'Energitillsynen, supervision unit', min > QUALITY.normMinutes
    ? [`We counted ${min} minutes without power per customer. Our norm is ${QUALITY.normMinutes}. The difference will be found on next year's income.`, `${min} minutes. We have checked the clock, and the clock is fine.`, `Our norm is ${QUALITY.normMinutes} minutes and your year had ${min}. We suggest spades, saws or sensors, in any order.`]
    : [`${min} minutes without power per customer. We have nothing to add, and would like it noted that this is rare.`, `We counted ${min} minutes. The norm is ${QUALITY.normMinutes}. A small reward follows, and no speech.`, `Your year had ${min} dark minutes. Somebody over there owns a chainsaw and uses it.`]);
  if (f.asker && f.waiting > 1) L(must, 'ask', `Project manager, ${f.asker.name.toLowerCase()}, ${f.asker.town}`, ['We have the land, the money and the staff. We are only missing the electricity.', 'We asked for a connection and were given a place in the queue. We had pictured something with more current in it.', 'I have learned the word "transformer" in four languages while waiting. Please connect us before I start on the fifth.', 'We would gladly switch off on cold evenings, if somebody would only switch us on first.']);
  if (f.storm) L(must, 'storm', [`A reader in ${f.storm.towns.split(', ')[0]}`, 'Chair, the village association', 'A dairy farmer'], ['The power was gone all night. We talked to each other. We would prefer not to do so again this winter.', `I met the repair crew from ${f.me} at four in the morning. They were wet to the knees and still said good morning.`, 'Our freezer has now been full twice this year, and empty twice.', 'A spruce fell on the line, as it does every autumn. I would like to nominate it for early retirement.']);
  if (f.failed.length) L(must, 'fail', `A reader in ${f.failed[0]}`, ['I thought it was thunder. It was the substation.', 'The transformer was older than my husband, and made the same sound at the end.']);
  if (y.shedMwh > 20) own(must, 'shed', [['A father of three', 'The power was cut while the potatoes were half done. I have questions, and half-done potatoes.'], ['Owner, pizzeria', 'I understand that the grid was full. So was my restaurant.']]);
  if (f.helper) L(may, 'force', `${f.helper.name}, ${f.helper.job}, ${f.me}`, ['They gave me a desk, a budget and a corridor full of people who have always done it differently. It is going well.', 'Last month an old fitter asked me to show him the screen again. I have framed the coffee cup.', 'We are asked if the new tools really work. They do. Nobody has noticed, which is how you can tell.']);
  if (f.research.length) own(may, 'res', [['A retired control-room operator', `${f.research[0]}, they call it. In my day that was a man named Rune, and he had a bicycle.`], ['Lecturer, the technical college', `So ${f.me} has ${f.research[0].charAt(0).toLowerCase() + f.research[0].slice(1)} now. I would like to see it, and to press something.`]]);
  if (f.built.length) L(may, 'built', `A neighbour of the substation, ${f.built[0]}`, ['The new transformer hums in B flat. The old one was closer to A. We are adjusting the choir.', 'They were three years building it and two days asking if the fence was in our way. It is.']);
  if (y.flex > 200_000) own(may, 'flex', [['Manager, freezer warehouse', `${f.me} paid us to do less on cold evenings. It is the best job we have ever had.`], ['Caretaker, sports hall', 'The grid company has bought our silence, one evening at a time. We recommend it.']]);
  L(may, 'bill', ['A pensioner', `A reader in ${town(3)}`, 'Treasurer, the tennis club'], [`I pay ${bill.toLocaleString('en')} kr a year for wires. They are good wires. I would like to visit them.`, `The grid bill came to ${bill.toLocaleString('en')} kr. The electricity is extra, I am told, as if one could eat the plate.`, `${bill.toLocaleString('en')} kr a year, and the lamp works. I have paid more for lamps that did not.`]);
  L(may, 'bank', 'Your lenders, infrastructure desk', f.result > 0 ? [`A result of ${money(f.result)}. We like grids. They stay where we left them.`, `We note ${money(f.result)} to the good, and that nothing has been moved out of the country.`] : [`A result of ${signed(f.result)}. We lend against copper, not against hope.`, `${signed(f.result)}. We would like to look at the transformers, all of them, slowly.`]);
  own(may, 'reader', [['A reader in the valley', 'A man came and looked at the pole outside my house. He nodded at it. I have felt safer since.'], ['A schoolteacher', 'My class visited the control room. The children asked what happens if you press the red one. So did I.'], ['A summer resident', 'Thank you for clearing the trees under the line. The view now includes my neighbour.'], ['Chair, the allotment society', 'Who decides where the poles go? I ask as someone with one in the rhubarb.']]);
  const start = (hash(f.me + '|order') + f.year) % may.length;
  return [...must, ...may.map((_, i) => may[(start + i) % may.length])].filter((l, i, all) => all.findIndex((x) => x.from === l.from) === i).slice(0, 3);
}
/** The other grid companies, one a year. */
const NEIGHBOURS = ['We share a border and a chainsaw with them. Both work.', 'We were asked how we compare. We compare well in the parts we chose to mention.', 'Our transformers are newer. Our coffee is not. We hear it is the other way round over there.', 'We have no queue. We have a waiting list, which is written in a nicer font.', 'If they need crews in the next storm, they know our number. It is engaged during storms.'];

/** One issue about the year just closed, as the page's inside. */
export function gridIssue(s: Snapshot, year: number, seen: Ev[], limits: Record<string, number>): string {
  const g = s.grid!; const y = g.books.find((b) => b.year === year) ?? g.books[g.books.length - 1]; if (!y) return '';
  const f = gather(s, g, y, seen, limits); const { head, story } = headline(f); const prev = g.books.find((b) => b.year === year - 1); const nb = PEERS.names[(hash(f.me) + year) % PEERS.names.length];
  const row = (l: string, kr: number): string => (Math.abs(kr) >= 500 ? `<tr><td>${l}</td><td>${signed(kr)}</td></tr>` : '');
  const fresh = Object.values(GRID_TECH).filter((T) => T.from === year + 1); const li = (t: string): string => `<li>${t}</li>`;
  const news = [...f.opened.map((t) => li(esc(t))), ...(g.flexFrom === year + 1 ? [li('The regulator now covers what grid companies pay for <b>flexibility</b>.')] : []), ...(f.built.length ? [li(`New transformer in <b>${esc(and(f.built))}</b>.`)] : []), ...fresh.map((T) => li(`<b>${esc(T.name)}</b> can now be developed.`))];
  // The neighbour has its say in years without news of its own.
  const neighbour = `<h3>${pick(f, 'nbh', ['Across the border', 'Heard from the neighbours', 'The other grids'])}</h3><p class="letter">“${esc(NEIGHBOURS[(hash(f.me + 'n') + year) % NEIGHBOURS.length])}”<i>— Managing director, ${esc(nb)}</i></p>`;
  return `<div class="mast"><h1>Fjällmarks Energiblad</h1><p>${esc(pick(f, 'tag', TAGLINES))}</p></div>
    <div class="dateline"><span>${pick(f, 'issue', ['New Year issue', 'Annual issue', 'First issue of the year', 'Year-end review'])}</span><span>1 January ${year + 1}</span><span>The year ${year} in review</span></div>
    <div class="cols"><div>
      <h2>${esc(head)}</h2><p class="story">${esc(story)}</p>
      <h3>Letters to the editor</h3>${letters(f).map((l) => `<p class="letter">“${esc(l.text)}”<i>— ${esc(l.from)}</i></p>`).join('')}
      ${news.length ? `<h3>New ${year + 1 > END_YEAR ? 'this year' : `in ${year + 1}`}</h3><ul>${news.join('')}</ul>` : neighbour}
      ${ALMANAC[year] ? `<h3>${pick(f, 'brief', ['In brief', 'Heard in the valley', 'Notes from the year', 'Elsewhere in Fjällmark'])}</h3><p class="letter">${esc(pick(f, 'alm', ALMANAC[year]))}</p>` : ''}
    </div><div>
      <h3>${esc(f.me)}: result for ${year}</h3>
      <table>${row('Bills to customers', y.tariffs)}${row('Connection fees', y.fees)}<tr class="total"><td>Income</td><td>${signed(y.tariffs + y.fees)}</td></tr>
      ${row('Running the grid', -(y.opex + y.reinvest))}${row('Interest', -y.interest)}${row('Storms and compensation', -(y.storms + y.compensation))}${row('Flexibility', -y.flex)}${row('Fines for the queue', -(y.penalty ?? 0))}<tr class="total"><td>Costs</td><td>${signed(-yearCosts(y))}</td></tr>
      <tr class="total"><td>Result</td><td class="${f.result < 0 ? 'neg' : 'pos'}">${signed(f.result)}</td></tr>
      <tr><td>Loan at year end${prev?.debt !== undefined && y.debt !== undefined ? ` <span class="muted">(${signed(y.debt - prev.debt)} in the year)</span>` : ''}</td><td>${money(y.debt ?? g.debt)}</td></tr></table>
      <h3>On the wires</h3>
      <table><tr><td>Minutes without power <span class="muted">(norm ${QUALITY.normMinutes})</span></td><td class="${y.saidi > QUALITY.normMinutes ? 'neg' : ''}">${Math.round(y.saidi)}</td></tr>${y.shedMwh >= 1 ? `<tr><td>Load cut</td><td class="neg">${Math.round(y.shedMwh)} MWh</td></tr>` : ''}<tr><td>Waiting to connect</td><td>${f.waiting.toFixed(1)} MW</td></tr>${f.coldest !== undefined ? `<tr><td>Coldest hour</td><td>${deg(f.coldest)}</td></tr>` : ''}</table>
      <h3>The regulator's table</h3>
      <table>${g.league.map((r, i) => `<tr class="${r.you ? 'me' : ''}"><td>${i + 1}. ${esc(r.name)}</td><td>${r.total} points</td></tr>`).join('')}</table>
    </div></div>`;
}
