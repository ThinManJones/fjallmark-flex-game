import './report.css';
import { persona, personaLine } from '../sim/rivals.ts';
import type { Snapshot } from './protocol.ts';
import { TOWNS } from '../sim/data.ts';
/** Town names for the letters page: the biggest towns of the map in play. */
const town = (i: number): string => [...TOWNS].sort((a, b) => b.peakMw - a.peakMw)[i % TOWNS.length]?.name ?? 'the valley';

type Ev = Snapshot['events'][number];
type Company = Snapshot['companies'][number];

const INCOME: [string, string][] = [['winter', 'Winter peak reserve'], ['tariff', 'Peak-tariff savings'], ['fast', 'Frequency reserve (FCR)'], ['local', 'Local flexibility'], ['conditional', 'Conditional agreements'], ['arbitrage', 'Trading and balancing'], ['grants', 'Board bonuses and grants']];
const COSTS: [string, string][] = [['lobbying', 'Lobbying'], ['marketing', 'Marketing'], ['penalties', 'Penalties and incidents'], ['staff', 'Staff'], ['overhead', 'Office and systems'], ['upkeep', 'Service and upkeep'], ['interest', 'Interest'], ['recruit', 'Signing customers'], ['capex', 'Investments'], ['research', 'Research']];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
const money = (kr: number) => (Math.abs(kr) >= 1e6 ? (Math.abs(kr) / 1e6).toFixed(1) + ' Mkr' : Math.round(Math.abs(kr) / 1000) + ' kkr');
const signed = (kr: number) => (Math.round(kr / 1000) === 0 ? '0 kkr' : (kr < 0 ? '−' : '+') + money(kr));
const tone = (kr: number) => (kr < -500 ? 'neg' : kr > 500 ? 'pos' : '');
const deg = (t: number) => `${t < 0 ? '−' : ''}${Math.abs(t)} °C`;
const worth = (c: Company) => (c as { value?: number }).value ?? c.cash;

/** What the closed year looked like, gathered from the snapshot that opens the new year and the events seen along the way. */
interface Facts {
  year: number; me: string; ledger: Record<string, number>; income: number; costs: number; result: number; cash: number; cashBefore: number;
  coldest?: number; overload?: number; bankrupt: string[]; takeovers: string[]; openings: string[]; lost: number; penalties: number;
  /** Late game: companies that entered the market this year (their announcements), and the energy crisis news of the year. */ entrants: string[]; crisis: string[];
  /** Place in the league table (1 = first), number of companies trading, and the name of the leader. */
  rank: number; of: number; leader: string; /** Rivals the player bought this year; research finished this year; customers won from rivals this year. */
  bought: string[]; research: string[]; won: number; mw: number; headcount: number; /** A rival still trading, for colour, and who runs it. */ rival?: string; rivalCeo?: string;
  /** One or two rivals' chief executives quoted in character (see sim/rivals.ts). */ rivalsSay: string[];
}

/** Text is chosen from the year and the company name, never at random: the page redraws, and the same issue must read the same every time. Each year moves one step along every list, so two issues in a row never share a wording. */
function hash(t: string): number { let h = 2166136261; for (let i = 0; i < t.length; i++) { h ^= t.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
function pick<T>(f: Facts, salt: string, list: T[]): T { return list[(hash(f.me + '|' + salt) + f.year) % list.length]; }

const TAGLINES = ['Trade news for the valley\'s wires, meters and those who live off them', 'Read in control rooms, canteens and the back seats of service vans', 'Independent of every grid company, and of most good advice', 'Kilowatts, kronor and the people who count them', 'Printed on the first of January, whatever the weather', 'For those who know what a transformer costs, and those who are about to find out'];
const CLOSERS = ['Next issue: 1 January, as always.', 'The editor thanks the readers who wrote in, and the one who telephoned.', 'Corrections from last year\'s issue are available on request.', 'The crossword is cancelled again. The meter readings took the space.', `Printed in ${town(0)}. Read, we are told, mostly in the sauna.`, 'Subscriptions renew themselves. So does winter.'];

/** One short item per year, in step with how the Nordic power market really changed. */
const ALMANAC: Record<number, string[]> = {
  2012: ['Most meters in Fjällmark are still read once a month, by a person, in the rain.', 'Fjällkraft\'s hydro plants keep the frequency, as they have since the editor was a boy.'],
  2013: ['The first hourly meters are going up in the towns. The old readers are being retrained as installers.', 'A wet autumn filled the reservoirs, and power was cheap enough to complain about.'],
  2014: ['Wind turbines are rising on the ridges. Fjällkraft calls them "a supplement".', `Three new heat pumps were counted on one street in ${town(5)}. The street transformer has been informed.`],
  2015: ['Spot prices hit their lowest in a decade. The producers held a meeting; nobody would say what about.', 'The word "aggregator" appeared in a government inquiry for the first time, on page 214.'],
  2016: ['The system operator is said to be testing whether a freezer can do a power plant\'s job.', 'A second wind farm was approved offshore. The fishermen have been promised it will be quiet.'],
  2017: ['Electric cars are now common enough that the co-op has put up a charging post. One post.', 'Hourly settlement is spreading. Nobody misses the monthly estimate, except those who gained from it.'],
  2018: ['A dry summer emptied the reservoirs, and prices doubled by August.', 'Battery prices fell again. A container of them now costs less than the fence around it, almost.'],
  2019: ['Grid companies in the south report queues: new factories are told to wait years for a connection.', 'The frequency reserve is the talk of every conference. The coffee at those conferences has not improved.'],
  2020: ['A quiet year on the roads and a strange one on the grid: demand fell, then came back all at once.', 'The system operator bought its first reserve from batteries. The hydro engineers attended the ceremony politely.'],
  2021: ['Prices in the south pulled away from the north in the autumn. The valley sits, as usual, on the border.', 'Fifteen-minute settlement has been postponed. This is the third time it has been postponed.'],
  2022: ['Power prices broke every record. Readers are asked not to send the editor their bills.', 'Flexibility went from a conference topic to a kitchen-table one in a single winter.'],
  2023: ['So many batteries now sell frequency reserve that the price has begun to sag.', 'Grid companies are offering connections "on conditions". The conditions run to eleven pages.'],
  2024: ['The reserve markets are crowded. Those who arrived early are reminded that they were early.', 'Negative prices on a windy Sunday: for six hours, power in Fjällmark cost less than nothing.'],
  2025: ['Fifteen-minute settlement arrived at last. The clocks were right; some of the software was not.', 'Every second new house has a battery in the garage and an opinion about tariffs.'],
  2026: ['The old-timers say a megawatt used to be worth something. They are, for once, correct.', 'Fjällkraft has opened a flexibility desk. It is on the same corridor as the hydro engineers, at the far end.'],
};

function headline(f: Facts): { head: string; story: string } {
  const hours = f.overload ? `${f.overload} ${f.overload === 1 ? 'hour' : 'hours'}` : 'not a single hour';
  const weather = f.coldest !== undefined ? pick(f, 'weather', [
    `The coldest hour of ${f.year} reached ${deg(f.coldest)}, and the region's transformers ran above their rating for ${hours}.`,
    `The thermometer bottomed out at ${deg(f.coldest)} this year, and the transformers spent ${hours} above their rating.`,
    `For the record: ${deg(f.coldest)} at the coldest, and ${f.overload ? hours + ' of overload' : 'no overload'} on the region's transformers.`,
    `The weather desk notes a low of ${deg(f.coldest)} and ${f.overload ? hours : 'no hours'} with transformers over their limit.`,
    `Winter gave us ${deg(f.coldest)} at its worst, and the grid answered with ${f.overload ? hours + ' of overload' : 'no overload at all'}.`])
    : pick(f, 'weather0', [`${f.year} passed without weather worth a headline.`, `The weather in ${f.year} gave the editor nothing to work with.`, `No storm, no cold snap: ${f.year} was a year for the accountants.`, `The barometer was the dullest instrument in the valley in ${f.year}.`]);
  const bank = f.cash < 0 ? 'a debt of ' + money(f.cash) : money(f.cash) + ' in the bank';
  const mine = pick(f, 'mine', [
    `${f.me} closed the year with a result of ${signed(f.result)} and ${bank}.`,
    `The books of ${f.me} show ${signed(f.result)} for the year, and ${bank}.`,
    `${f.me} ends ${f.year} with ${bank}, after a result of ${signed(f.result)}.`,
    `At ${f.me} the year's result was ${signed(f.result)}, which leaves ${bank}.`,
    `${f.me} reports ${signed(f.result)} for ${f.year}. The company now has ${bank}.`]);
  const place = f.of > 1 ? pick(f, 'place', f.rank === 1
    ? [`It leads the league table of ${f.of}.`, `No company in the valley is worth more.`, `It tops the table for now.`, `The others are looking at its back.`]
    : f.rank === f.of ? [`It is last of ${f.of} in the league table.`, `It props up the table, behind ${f.leader}.`, `Every rival is ahead of it.`, `The table, read from the bottom, starts with it.`]
      : [`It is number ${f.rank} of ${f.of}, behind ${f.leader}.`, `${f.leader} leads; ${f.me} is number ${f.rank}.`, `It sits in place ${f.rank} of ${f.of}.`, `The lead belongs to ${f.leader}.`]) : '';
  const mineAnd = place ? `${mine} ${place}` : mine;
  if (f.bankrupt.length) { const n = f.bankrupt[0]; const own = n === f.me;
    return { head: own ? pick(f, 'hb', [`${n} files for bankruptcy`, `The end of the road for ${n}`, `${n} closes its doors`, `Creditors take the keys at ${n}`]) : pick(f, 'hb2', [`${n} goes under`, `${n} is bankrupt`, `Lights out at ${n}`, `${n} runs out of money`, `One company fewer: ${n} folds`]),
      story: `${pick(f, 'sb', [`${n} was declared bankrupt during ${f.year}, and its customers are free to sign elsewhere.`, `The district court declared ${n} bankrupt in ${f.year}. Its contracts lapsed the same day.`, `${n} could not pay its bills in ${f.year}, and the administrator has released every customer.`, `After months of rumours, ${n} went bankrupt in ${f.year}. Its customers are on the market again.`])} ${own ? weather : mineAnd}` }; }
  if (f.bought.length) return { head: pick(f, 'hbuy', [`${f.me} buys ${f.bought[0]}`, `${f.bought[0]} swallowed by ${f.me}`, `${f.me} takes over ${f.bought[0]}`, `One sign comes down: ${f.bought[0]} is sold`]), story: `${f.takeovers[0] ?? ''} ${pick(f, 'sbuy', ['The staff at the bought company learned of it from this newspaper.', 'The competition authority looked at the deal for an afternoon and went home.', 'Customers will notice a new logo on the invoice and, it is hoped, nothing else.', 'The seller\'s owners are said to be relieved.'])} ${mine}`.trim() };
  if (f.takeovers.length) return { head: pick(f, 'hto', ['Takeover redraws the map', 'A rival changes hands', 'Fewer names on the league table', 'Consolidation reaches the valley']), story: `${f.takeovers[0]} ${mineAnd}` };
  const peak = f.crisis.find((t) => /^Energy crisis:/.test(t));
  if (peak) return { head: pick(f, 'hcrisis', ['Energy crisis grips the valley', 'Power at record prices', 'The winter the meters spun', 'Crisis: every megawatt counts']),
    story: `${pick(f, 'scrisis', ['Wholesale power cost more this year than anyone in the trade has seen.', 'Prices in the south broke every record, and the reserve markets paid like never before.', 'It was the year flexibility stopped being a conference topic.', 'Households turned down the heat; the system operator paid whatever it took to keep the frequency.'])} ${mineAnd}` };
  if (f.crisis.length && f.crisis.some((t) => /looming/.test(t))) return { head: pick(f, 'hlooming', ['Dry reservoirs, dear gas: a hard winter ahead', 'Prices climb as the reservoirs empty', 'Storm clouds over the power market']),
    story: `${pick(f, 'slooming', ['A dry summer and dear gas on the continent sent prices climbing in the autumn.', 'The reservoirs ended the summer low, and the price curve turned steeply upward.', 'Traders speak of a crisis winter. The rest of us check our meters.'])} ${mineAnd}` };
  if (f.entrants.length) { const n = f.entrants[0].split(' enters the market.')[0];
    return { head: pick(f, 'hnew', [`${n} joins the race`, `A new name in the valley: ${n}`, `${n} enters with deep pockets`, `Newcomer ${n} sets up shop`]), story: `${f.entrants[0]} ${mineAnd}` }; }
  if (f.openings.length) return { head: pick(f, 'hop', ['A new market opens', 'New rules, new money', 'The rulebook grows a chapter', 'A door opens for flexibility', 'Reform arrives at last']), story: `${f.openings[0]} ${mineAnd}` };
  if (f.result < 0 && f.cash < 0) return { head: pick(f, 'hdebt', [`${f.me} ends the year in debt`, `Red ink at ${f.me}`, `${f.me} leans on the bank`, `A hard year leaves ${f.me} owing`]), story: `${mineAnd} ${weather}` };
  if ((f.overload ?? 0) >= 40) return { head: pick(f, 'hover', [`Transformers overloaded for ${f.overload} hours`, `${f.overload} hours over the limit`, `The grid ran hot for ${f.overload} hours`, `Overload: ${f.overload} hours and counting`]), story: `${weather} ${pick(f, 'sover', ['Energitillsynen has asked the grid companies to explain how they intend to get through next winter.', 'The grid companies say reinforcement is planned. They said so last year too.', 'Energitillsynen calls the figure "not a surprise", which is not the same as acceptable.', 'A transformer in the south was cooled with garden hoses for an evening, sources say.'])}` };
  if ((f.coldest ?? 0) <= -24) return { head: pick(f, 'hcold', [`Cold snap of ${deg(f.coldest!)} tests the grid`, `${deg(f.coldest!)}: the valley shivers`, `A winter to remember at ${deg(f.coldest!)}`, `Deep cold, ${deg(f.coldest!)}, and every heater on`]), story: `${weather} ${mineAnd}` };
  if (f.penalties > Math.max(100_000, f.income * 0.25)) return { head: pick(f, 'hpen', ['Missed deliveries prove costly', 'Promises not kept, penalties paid', 'A year of fines', 'The price of not delivering']), story: `${f.me} paid ${money(f.penalties)} in penalties and incident costs during ${f.year}. ${weather}` };
  if (f.research.length) return { head: pick(f, 'hres', [`${f.me} has a new tool`, `Out of the workshop at ${f.me}`, `Development pays off, says ${f.me}`, `${f.me} finishes its homework`]), story: `${f.me} completed ${f.research.join(' and ')} in ${f.year}. ${mineAnd}` };
  if (f.result > 0 && f.rank === 1 && f.of > 1) return { head: pick(f, 'hlead', [`${f.me} stays in front`, `Profit of ${money(f.result)} for the market leader`, `${f.me} leads, and earns ${money(f.result)}`, `Nobody catches ${f.me}`]), story: `${mineAnd} ${weather}` };
  if (f.result > 0) return { head: pick(f, 'hprofit', [`${f.me} reports a profit of ${money(f.result)}`, `A good year for ${f.me}`, `${f.me} in the black by ${money(f.result)}`, `${money(f.result)} to the good at ${f.me}`, `Flexibility pays, says ${f.me}`]), story: `${mineAnd} ${weather}` };
  if (f.income < 1000) return { head: pick(f, 'hnew', ['Newcomer still waiting for its first income', 'All costs, no income yet', 'A company with a name and no revenue', 'Still waiting for the first krona']), story: `${mine} ${weather}` };
  return { head: pick(f, 'hlean', ['A lean year for flexibility', 'Thin margins in the valley', 'More work than money', `${f.me} slips into the red`, 'A year to forget, say the accountants']), story: `${mineAnd} ${weather}` };
}

type Letter = { text: string; from: string };
function letters(f: Facts): Letter[] {
  const must: Letter[] = []; const may: Letter[] = [];
  const h = f.overload ?? 0; const hrs = `${h} overload ${h === 1 ? 'hour' : 'hours'}`;
  const L = (to: Letter[], salt: string, from: string | string[], texts: string[]): void => { to.push({ from: Array.isArray(from) ? pick(f, salt + 'f', from) : from, text: pick(f, salt, texts) }); };
  L(h >= 20 ? must : may, 'sup', 'Energitillsynen, supervision unit', h === 0
    ? ['We recorded no transformer overload in the region this year. We do not expect this to continue without effort.', 'No overload was recorded this year. We have checked the instruments, and they work.', 'A year without overload. We have filed it under "exceptions".', 'Zero overload hours. We congratulate nobody in particular and remind everybody in general.']
    : h < 20 ? [`We recorded ${hrs} this year. This is within what we tolerate, and we will keep counting.`, `Our count for the year is ${hrs}. We consider this a warning delivered politely.`, `${h === 1 ? 'One hour' : h + ' hours'} above rating this year. The grid companies have been sent a letter, and this is a copy of its tone.`, `We note ${hrs}. It is not many. It is not none.`]
      : [`We recorded ${hrs} this year. We remind all parties that a transformer does not improve with age or with hope.`, `Our count is ${hrs}. We would like to see plans, and by plans we do not mean brochures.`, `${h} hours above rating. Flexibility was invented for this. We suggest someone buys some.`, `After ${hrs} we have stopped using the word "incident" and started using the word "pattern".`]);
  if (f.lost > 0) L(must, 'lost', ['Manager, freezer warehouse', 'Site manager, sawmill', 'Owner, greenhouse'], [
    `${f.lost === 1 ? 'A neighbour of mine has' : 'Several of my neighbours have'} changed provider this year. Nobody here is angry; the other offer was simply read out louder.`,
    `We moved our contract this year. ${f.me} was not bad. The other company called us back the same day, that is all.`,
    'I was offered a better share and I took it. I would do the same with potatoes.',
    `A word to ${f.me}: if you only telephone when you need our megawatts, expect us to answer someone else.`]);
  else if (f.penalties > 60_000) L(must, 'pen', ['Manager, freezer warehouse', 'Foreman, paper mill', 'Caretaker, sports hall'], [
    'We were told the freezers would hardly notice. The freezers noticed, and so did the fish.',
    'The machine was meant to pause for ten minutes. It paused for ninety. I have kept the logbook, should anyone ask.',
    'Flexibility, we were told, is invisible. I can report that it is visible from the ice rink.',
    'I do not mind being switched off. I mind finding out from the temperature.']);
  if (f.cash < 0) L(must, 'debt', 'Your bank, corporate desk', [
    `Your account stands at −${money(f.cash)}. Interest runs daily, including on public holidays. We look forward to hearing your plan.`,
    `We write regarding a balance of −${money(f.cash)}. The credit is there to be used. It is also there to be repaid.`,
    `A balance of −${money(f.cash)} has been noted by this desk, and by the desk above it.`,
    `Regarding your overdraft of ${money(f.cash)}: we remain patient. Our patience is reviewed each January.`]);
  if (f.bought.length) L(must, 'bought', [`Former employee, ${f.bought[0]}`, `A customer of ${f.bought[0]}`], [
    `So we belong to ${f.me} now. The coffee machine has been removed already. We take that as a sign of the times.`,
    `I signed with ${f.bought[0]} and woke up with ${f.me}. I am told nothing changes. I have been told that before.`,
    'New owner, new logo, same transformer. I will judge by the invoice.',
    `Could ${f.me} at least keep the old telephone number? Some of us had learned it.`]);
  if (f.research.length) L(may, 'res', [`An engineer in ${town(0)}`, 'Lecturer, the technical college', 'A retired control-room operator'], [
    `I hear ${f.me} has finished ${f.research[0]}. In my day we did that with a telephone and a clipboard, and it took two men.`,
    `Congratulations to ${f.me} on ${f.research[0]}. May I ask when the rest of us are allowed to see it work?`,
    `${f.research[0]}, they call it. I have read the brochure twice and I believe I now understand the title.`,
    `Good to see someone in the valley build something. ${f.research[0]} will be standard one day, and nobody will remember who paid for it.`]);
  if (f.rank === 1 && f.of > 1) L(may, 'lead', [f.rival ? `A shareholder in ${f.rival}` : 'A shareholder elsewhere', `A reader in ${town(2)}`, 'Chair, the local business club'], [
    `${f.me} is on top of the table. I remind readers that tables are printed every year.`,
    `One company is getting rather large. I have nothing against ${f.me}. I simply remember when there was a choice.`,
    `We would like to invite the manager of ${f.me} to speak at our lunch. The subject is free. The lunch is not.`,
    `First place suits ${f.me}, I suppose. Somebody has to pay for the Christmas lights.`]);
  else if (f.rank === f.of && f.of > 1) L(may, 'last', [`A reader in ${town(2)}`, 'Your accountant', 'A well-wisher'], [
    `Somebody has to be last, and this year it is ${f.me}. I say this as a customer and with affection.`,
    `I have looked at the league table from every angle. ${f.me} is at the bottom from all of them.`,
    `Chin up, ${f.me}. ${f.leader} was small once, too.`,
    'The table is not everything. It is, however, printed on the front page.']);
  if (f.won > 0) L(may, 'won', ['A newly signed customer', 'Owner, cold store'], [
    `I changed to ${f.me} this year. The offer was better and the salesman knew what a compressor was.`,
    `We left our old provider for ${f.me}. Nobody at the old place has called to ask why.`,
    `${f.me} made us an offer in March. In April we were customers. I mention it for those who think this industry is slow.`,
    'I was won over, as they say. I would like it noted that I can be won back.']);
  if ((f.coldest ?? 0) <= -22) L(may, 'cold', ['A reader in the valley', `District nurse, ${town(6)}`, 'A dog owner'], [
    `At ${deg(f.coldest!)} the lights stayed on. I do not know whom to thank, so I thank everyone.`,
    `It was ${deg(f.coldest!)} on my porch and the radiators were warm. Whoever arranged that may keep doing it.`,
    `${deg(f.coldest!)}. The car did not start, the pipes froze, and the electricity worked. One out of three.`,
    'In the cold week my heat pump was turned down for an hour. I wore a jumper. I would like the jumper mentioned.']);
  L(may, 'bank', 'Your bank, corporate desk', f.result > 0
    ? [`We note a positive result of ${money(f.result)}. We have no comment, which you may take as praise.`, `A result of ${money(f.result)}. This desk has, unusually, nothing to add.`, `We have read your figures: ${money(f.result)} to the good. Do call if you wish to borrow more.`, `Profit of ${money(f.result)} noted. The corporate desk sends its regards and a new brochure.`]
    : [`We note a result of ${signed(f.result)}. We have a comment, and will deliver it in person.`, `A result of ${signed(f.result)}. We suggest a meeting. We suggest it firmly.`, 'We have read your figures. We have read them twice, hoping for a different ending.', `Regarding ${signed(f.result)} for the year: one such year is weather. Two is climate.`]);
  L(may, 'reader', ['A reader in the valley', `A pensioner in ${town(5)}`, 'A schoolteacher', 'Chair, the allotment society'], [
    'My heat pump was switched off for an hour in January and I was promised I would not feel it. I did not feel it. I would still like to be asked.',
    'Can somebody explain what flexibility is, in fewer words than the leaflet? I have read the leaflet.',
    `My grandson says he works "in flexibility" at ${f.me}. We are proud, and we would like to know what he does.`,
    'They put a new meter in my hall. It blinks. Nobody has told me whether blinking is good.',
    `${f.headcount} people now work at ${f.me}, I am told. In my day a power company was a man and a ladder.`,
    'The street lights went out for a minute in November. I assume that was flexibility. If not, I apologise to flexibility.']);
  may.push(pick(f, 'grid', [
    { from: 'Planner, the grid company', text: f.mw >= 5 ? `With ${f.mw.toFixed(0)} MW under contract, ${f.me} is now large enough that we look it up before we plan a winter.` : `We have heard of ${f.me}. We have not yet had reason to telephone.` },
    { from: 'Fjällkraft, communications', text: 'We welcome all new actors on the market, and we keep our power plants ready in case they are needed.' },
    { from: f.rival ? `${f.rivalCeo ?? 'The managing director'}, ${f.rival}` : 'A competitor', text: `We wish ${f.me} every success, in the towns where we are not active.` },
    { from: 'Planner, the grid company', text: 'Flexibility is welcome. A new transformer would also be welcome. We would rather not have to choose.' }]));
  // The must-haves first, then fill up from the rest, starting at a place that moves each year.
  const start = (hash(f.me + '|order') + f.year) % may.length;
  const rest = may.map((_, i) => may[(start + i) % may.length]);
  return [...must, ...rest].filter((l, i, all) => all.findIndex((x) => x.from === l.from) === i).slice(0, 3);
}

/** The annual report: pauses the game at each new year and shows the year just closed as a newspaper front page. */
const ARCHIVE_KEY = 'fjallmark.reports.v1';
/** Every issue of this run, kept so the player can read last year's paper again, also after a reload. */
function loadArchive(): { year: number; html: string }[] { try { const a = JSON.parse(localStorage.getItem(ARCHIVE_KEY) ?? '[]'); return Array.isArray(a) ? a : []; } catch { return []; } }
function storeArchive(a: { year: number; html: string }[]): void { try { localStorage.setItem(ARCHIVE_KEY, JSON.stringify(a)); } catch { /* storage full or blocked: the archive lives for this page only */ } }

export function createReport(setSpeed: (hoursPerSecond: number) => void, getSpeed: () => number): { update(s: Snapshot): void; isOpen(): boolean; openArchive(year?: number): void; clearArchive(): void; hasArchive(): boolean } {
  const el = document.createElement('div'); el.id = 'report'; document.body.appendChild(el);
  let lastHour = -1; let lastYear = -1; let seen: Ev[] = []; let lostAtStart = 0; let wonAtStart = 0; let speedBefore = 0; let open = false;
  let facts: Facts | undefined; let last: Snapshot | undefined; let body = '';
  let archive = loadArchive(); let reading = -1; // the year shown from the archive, or -1 for this year's new issue

  /** Keep the issue just read; a later issue of the same year (a reloaded game) replaces it. */
  function file(): void { if (!facts || !body) return; archive = [...archive.filter((x) => x.year !== facts!.year), { year: facts.year, html: body }].sort((a, b) => a.year - b.year); storeArchive(archive); }
  function close(): void { if (!open) return; if (reading < 0) file(); open = false; reading = -1; el.classList.remove('open'); setSpeed(speedBefore); }
  el.addEventListener('pointerdown', (e) => { if (e.target === el) close(); });
  el.addEventListener('click', (e) => {
    const t = e.target as HTMLElement;
    if (t.closest('button[data-continue]')) { close(); return; }
    const y = t.closest<HTMLElement>('[data-issue]'); if (y) { if (reading < 0) file(); reading = Number(y.dataset.issue); paintArchive(); }
  });
  window.addEventListener('keydown', (e) => {
    if (!open) return;
    if (e.key === 'Escape' || e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); close(); }
    else if (e.code === 'Space') { e.preventDefault(); e.stopPropagation(); }
    else if (reading >= 0 && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) { const i = archive.findIndex((x) => x.year === reading) + (e.key === 'ArrowLeft' ? -1 : 1); if (archive[i]) { reading = archive[i].year; paintArchive(); } e.preventDefault(); e.stopPropagation(); }
  }, true);
  /** The row of earlier issues at the foot of the paper. */
  const issues = (current: number): string => archive.length ? `<span class="issues" role="tablist" aria-label="Issues">${archive.map((x) => `<button class="iss${x.year === current ? ' on' : ''}" data-issue="${x.year}" title="The year ${x.year} in review">${x.year}</button>`).join('')}</span>` : '';
  function paintArchive(): void {
    const it = archive.find((x) => x.year === reading) ?? archive[archive.length - 1]; if (!it) return; reading = it.year;
    const top = el.querySelector('.sheet')?.scrollTop ?? 0;
    el.innerHTML = `<div class="sheet archive" role="dialog" aria-label="Annual report ${it.year}">${it.html}<div class="foot"><span>Earlier issues ${issues(it.year)}</span><button data-continue>Close</button></div></div>`;
    el.querySelector('.sheet')!.scrollTop = top;
  }

  function gather(s: Snapshot, year: number): Facts {
    const ledger = (s.player.ledgers[year] ?? {}) as unknown as Record<string, number>;
    const sum = (rows: [string, string][]) => rows.reduce((n, [k]) => n + (ledger[k] ?? 0), 0);
    const income = sum(INCOME); const costs = sum(COSTS); const me = s.companies[0];
    const cash = s.player.cashAtYearEnd?.[year] ?? me.cash; const cashBefore = s.player.cashAtYearEnd?.[year - 1] ?? cash - income - costs;
    const closing = seen.map((e) => e.text.match(/^(\d{4}) closes\. Coldest hour (-?\d+) °C, (\d+) transformer/)).find((m) => m && Number(m[1]) === year);
    const names = s.companies.map((c) => c.name); const trading = s.companies.filter((c) => c.active || c === me).sort((a, b) => worth(b) - worth(a));
    return {
      year, me: me.name, ledger, income, costs, result: income + costs, cash, cashBefore,
      coldest: closing ? Number(closing[2]) : undefined, overload: closing ? Number(closing[3]) : undefined,
      bankrupt: names.filter((n) => seen.some((e) => e.text.includes(`${n} is declared bankrupt`))),
      takeovers: seen.filter((e) => /buys the struggling|wins a hostile bid for/.test(e.text)).map((e) => e.text),
      entrants: seen.filter((e) => / enters the market\./.test(e.text)).map((e) => e.text), crisis: seen.filter((e) => e.kind === 'world' && /energy crisis/i.test(e.text)).map((e) => e.text),
      openings: [], lost: Math.max(0, s.player.stats.customersLost - lostAtStart), penalties: Math.max(0, -(ledger.penalties ?? 0)),
      rank: Math.max(1, trading.indexOf(me) + 1), of: Math.max(1, trading.length), leader: trading[0]?.name ?? me.name,
      bought: s.player.stats.takeovers.filter((n) => seen.some((e) => e.text.startsWith(me.name) && e.text.includes(n) && /buys the struggling|wins a hostile bid for/.test(e.text))),
      research: s.research.filter((r) => seen.some((e) => e.text.startsWith(`${r.name} is ready.`))).map((r) => r.name),
      won: Math.max(0, s.player.stats.customersWon - wonAtStart), mw: me.mw, headcount: s.player.headcount, rival: trading.find((c) => c !== me)?.name, rivalCeo: persona(trading.find((c) => c !== me)?.id ?? '')?.ceo,
      // The leading rival always has its say; a second one every other year, in turn.
      rivalsSay: trading.filter((c) => c !== me && c.active && persona(c.id)).filter((_, i, all) => i === 0 || (i === 1 + (year % Math.max(1, all.length - 1)) && year % 2 === 0)).slice(0, 2).map((c) => personaLine(c.id, c.name, 'news', year + hash(c.id))!),
    };
  }

  function paint(): void {
    const f = facts!; const s = last!; const { head, story } = headline(f);
    const rows = (list: [string, string][]) => list.filter(([k]) => Math.abs(f.ledger[k] ?? 0) >= 500).map(([k, l]) => `<tr><td>${l}</td><td>${signed(f.ledger[k])}</td></tr>`).join('');
    const table = s.companies.filter((c) => c.active || c.bankrupt || !!c.acquiredBy || c === s.companies[0]).sort((a, b) => Number(a.bankrupt) - Number(b.bankrupt) || worth(b) - worth(a));
    const hasValue = s.companies.some((c) => (c as { value?: number }).value !== undefined);
    const fresh = s.research.filter((r) => r.availableFrom === f.year + 1 || r.standardFrom === f.year + 1);
    const news = [...f.crisis.map((t) => `<li>${esc(t)}</li>`), ...f.entrants.map((t) => `<li>${esc(t)}</li>`), ...f.openings.map((t) => `<li>${esc(t)}</li>`), ...fresh.map((r) => `<li><b>${esc(r.name)}</b> ${r.standardFrom === f.year + 1 ? 'is now standard for every company' : 'can now be developed'}.</li>`)];
    body = `<div class="mast"><h1>Fjällmarks Energiblad</h1><p>${esc(pick(f, 'tag', TAGLINES))}</p></div>
      <div class="dateline"><span>${pick(f, 'issue', ['New Year issue', 'Annual issue', 'First issue of the year', 'Year-end review'])}</span><span>1 January ${f.year + 1}</span><span>The year ${f.year} in review</span></div>
      <div class="cols"><div>
        <h2>${esc(head)}</h2><p class="story">${esc(story)}</p>
        <h3>Letters to the editor</h3>${letters(f).map((l) => `<p class="letter">“${esc(l.text)}”<i>— ${esc(l.from)}</i></p>`).join('')}
        ${f.rivalsSay.length ? `<h3>${pick(f, 'rivh', ['The competition', 'Rivals in their own words', 'Heard from the competition', 'What the rivals say'])}</h3>${f.rivalsSay.map((t) => `<p class="letter">${esc(t)}</p>`).join('')}` : ''}
        ${news.length ? `<h3>New this year</h3><ul>${news.join('')}</ul>` : ''}
        ${ALMANAC[f.year] ? `<h3>${pick(f, 'brief', ['In brief', 'Heard in the valley', 'Notes from the year', 'Elsewhere in Fjällmark'])}</h3><p class="letter">${esc(pick(f, 'alm', ALMANAC[f.year]))}</p>` : ''}
      </div><div>
        <h3>${esc(f.me)}: result for ${f.year}</h3>
        <table>${rows(INCOME) || '<tr><td class="muted">No income yet</td><td></td></tr>'}<tr class="total"><td>Income</td><td>${signed(f.income)}</td></tr>${rows(COSTS)}<tr class="total"><td>Costs</td><td>${signed(f.costs)}</td></tr>
        <tr class="total"><td>Result</td><td class="${tone(f.result)}">${signed(f.result)}</td></tr>
        <tr><td>Cash at year end <span class="muted">(${signed(f.cash - f.cashBefore)} in the year)</span></td><td class="${f.cash < 0 ? 'neg' : ''}">${f.cash < 0 ? '−' : ''}${money(f.cash)}</td></tr></table>
        <h3>League table</h3>
        <table>${table.map((c, i) => `<tr class="${c === s.companies[0] ? 'me' : ''}${c.bankrupt ? ' out' : ''}"><td>${c.bankrupt ? '–' : i + 1}. ${esc(c.name)}${c.bankrupt ? ' (bankrupt)' : ''}</td><td>${c.mw.toFixed(1)} MW</td><td>${worth(c) < 0 ? '−' : ''}${money(worth(c))}</td></tr>`).join('')}</table>
        <p class="muted" style="margin:3px 0 0;font:13px 'Figtree','Segoe UI',system-ui,sans-serif">Ranked by ${hasValue ? 'company value' : 'cash'}.</p>
      </div></div>`;
    const earlier = archive.filter((x) => x.year !== f.year);
    el.innerHTML = `<div class="sheet" role="dialog" aria-label="Annual report ${f.year}">${body}
      <div class="foot"><span>${esc(pick(f, 'close', CLOSERS))} The game is paused while you read; it is now ${MONTHS[s.month] ?? ''} ${s.year}.${earlier.length ? ` <button class="lnk" data-issue="${earlier[earlier.length - 1].year}">Earlier issues</button>` : ''}</span><button data-continue>Continue</button></div></div>`;
  }

  return {
    isOpen: () => open,
    hasArchive: () => archive.length > 0,
    clearArchive(): void { archive = []; storeArchive(archive); },
    openArchive(year?: number): void {
      if (open || !archive.length) return;
      speedBefore = getSpeed(); setSpeed(0); open = true; reading = year ?? archive[archive.length - 1].year; paintArchive(); el.classList.add('open');
    },
    update(s: Snapshot): void {
      // A jump of more than four months (the fastest speed moves about two per tick) is a loaded save, not time passing: no new issue for it (the old ones are in the archive).
      const restarted = lastHour < 0 || s.hour < lastHour || s.hour - lastHour > 24 * 120; lastHour = s.hour; last = s;
      if (restarted) { if (open) { open = false; reading = -1; el.classList.remove('open'); } lastYear = s.year; seen = []; lostAtStart = s.player.stats.customersLost; wonAtStart = s.player.stats.customersWon; return; }
      if (s.events.length) seen.push(...s.events);
      if (open && facts && reading < 0) { // Market openings are announced in the first days of the new year: add them as they arrive.
        const more = s.events.filter((e) => e.kind === 'market' && /\bopens\b|may now buy/.test(e.text)).map((e) => e.text).filter((t) => !facts!.openings.includes(t));
        if (more.length) { facts.openings.push(...more); paint(); }
        return;
      }
      if (s.year <= lastYear) return;
      const closed = s.year - 1; lastYear = s.year;
      if (s.player.manual && !s.finished && !s.ending) {
        facts = gather(s, closed);
        facts.openings = s.events.filter((e) => e.kind === 'market' && /\bopens\b|may now buy/.test(e.text)).map((e) => e.text);
        speedBefore = getSpeed(); setSpeed(0); open = true; paint(); el.classList.add('open');
      }
      seen = []; lostAtStart = s.player.stats.customersLost; wonAtStart = s.player.stats.customersWon;
    },
  };
}
