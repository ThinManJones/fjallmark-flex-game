import { loc } from '../i18n/i18n.ts';
import { isReady, NEWS } from './newsText.ts';
import './report.css';
import { persona, personaLine } from '../sim/rivals.ts';
import type { Snapshot } from './protocol.ts';
import { runKey } from './savegame.ts';
import { ALMANAC, CLOSERS, TAGLINES, deg, esc, hash, money, pick, signed, town } from './paper.ts';
import { gridIssue, limitsOf } from './dsoReport.ts';
type Ev = Snapshot['events'][number];
type Company = Snapshot['companies'][number];

const INCOME: [string, string][] = [['winter', loc('Winter peak reserve')], ['tariff', loc('Peak-tariff savings')], ['fast', loc('Frequency reserve (FCR)')], ['local', loc('Local flexibility')], ['conditional', loc('Conditional agreements')], ['arbitrage', loc('Trading and balancing')], ['ventures', loc('Big projects')], ['grants', loc('Board bonuses and grants')]];
const COSTS: [string, string][] = [['lobbying', loc('Lobbying')], ['marketing', loc('Marketing')], ['penalties', loc('Penalties and incidents')], ['staff', loc('Staff')], ['overhead', loc('Office and systems')], ['upkeep', loc('Service and upkeep')], ['interest', loc('Interest')], ['recruit', loc('Signing customers')], ['capex', loc('Batteries and big projects')], ['research', loc('Research')]];
const MONTHS = [loc('January'), loc('February'), loc('March'), loc('April'), loc('May'), loc('June'), loc('July'), loc('August'), loc('September'), loc('October'), loc('November'), loc('December')];

const tone = (kr: number) => (kr < -500 ? 'neg' : kr > 500 ? 'pos' : '');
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

function headline(f: Facts): { head: string; story: string } {
  const hours = f.overload ? `${f.overload} ${f.overload === 1 ? loc('hour') : loc('hours')}` : loc('not a single hour');
  const weather = f.coldest !== undefined ? pick(f, 'weather', [
    loc`The coldest hour of ${f.year} reached ${deg(f.coldest)}, and the region's transformers ran above their rating for ${hours}.`,
    loc`The thermometer bottomed out at ${deg(f.coldest)} this year, and the transformers spent ${hours} above their rating.`,
    loc`For the record: ${deg(f.coldest)} at the coldest, and ${f.overload ? hours + loc(' of overload') : loc('no overload')} on the region's transformers.`,
    loc`The weather desk notes a low of ${deg(f.coldest)} and ${f.overload ? hours : loc('no hours')} with transformers over their limit.`,
    loc`Winter gave us ${deg(f.coldest)} at its worst, and the grid answered with ${f.overload ? hours + loc(' of overload') : loc('no overload at all')}.`])
    : pick(f, 'weather0', [loc`${f.year} passed without weather worth a headline.`, loc`The weather in ${f.year} gave the editor nothing to work with.`, loc`No storm, no cold snap: ${f.year} was a year for the accountants.`, loc`The barometer was the dullest instrument in the valley in ${f.year}.`]);
  const bank = f.cash < 0 ? loc('a debt of ') + money(f.cash) : money(f.cash) + loc(' in the bank');
  const mine = pick(f, 'mine', [
    loc`${f.me} closed the year with a result of ${signed(f.result)} and ${bank}.`,
    loc`The books of ${f.me} show ${signed(f.result)} for the year, and ${bank}.`,
    loc`${f.me} ends ${f.year} with ${bank}, after a result of ${signed(f.result)}.`,
    loc`At ${f.me} the year's result was ${signed(f.result)}, which leaves ${bank}.`,
    loc`${f.me} reports ${signed(f.result)} for ${f.year}. The company now has ${bank}.`]);
  const place = f.of > 1 ? pick(f, 'place', f.rank === 1
    ? [loc`It leads the league table of ${f.of}.`, loc`No company in the valley is worth more.`, loc`It tops the table for now.`, loc`The others are looking at its back.`]
    : f.rank === f.of ? [loc`It is last of ${f.of} in the league table.`, loc`It props up the table, behind ${f.leader}.`, loc`Every rival is ahead of it.`, loc`The table, read from the bottom, starts with it.`]
      : [loc`It is number ${f.rank} of ${f.of}, behind ${f.leader}.`, loc`${f.leader} leads; ${f.me} is number ${f.rank}.`, loc`It sits in place ${f.rank} of ${f.of}.`, loc`The lead belongs to ${f.leader}.`]) : '';
  const mineAnd = place ? `${mine} ${place}` : mine;
  if (f.bankrupt.length) { const n = f.bankrupt[0]; const own = n === f.me;
    return { head: own ? pick(f, 'hb', [loc`${n} files for bankruptcy`, loc`The end of the road for ${n}`, loc`${n} closes its doors`, loc`Creditors take the keys at ${n}`]) : pick(f, 'hb2', [loc`${n} goes under`, loc`${n} is bankrupt`, loc`Lights out at ${n}`, loc`${n} runs out of money`, loc`One company fewer: ${n} folds`]),
      story: `${pick(f, 'sb', [loc`${n} was declared bankrupt during ${f.year}, and its customers are free to sign elsewhere.`, loc`The district court declared ${n} bankrupt in ${f.year}. Its contracts lapsed the same day.`, loc`${n} could not pay its bills in ${f.year}, and the administrator has released every customer.`, loc`After months of rumours, ${n} went bankrupt in ${f.year}. Its customers are on the market again.`])} ${own ? weather : mineAnd}` }; }
  if (f.bought.length) return { head: pick(f, 'hbuy', [loc`${f.me} buys ${f.bought[0]}`, loc`${f.bought[0]} swallowed by ${f.me}`, loc`${f.me} takes over ${f.bought[0]}`, loc`One sign comes down: ${f.bought[0]} is sold`]), story: `${f.takeovers[0] ?? ''} ${pick(f, 'sbuy', [loc('The staff at the bought company learned of it from this newspaper.'), loc('The competition authority looked at the deal for an afternoon and went home.'), loc('Customers will notice a new logo on the invoice and, it is hoped, nothing else.'), loc('The seller\'s owners are said to be relieved.')])} ${mine}`.trim() };
  if (f.takeovers.length) return { head: pick(f, 'hto', [loc('Takeover redraws the map'), loc('A rival changes hands'), loc('Fewer names on the league table'), loc('Consolidation reaches the valley')]), story: `${f.takeovers[0]} ${mineAnd}` };
  const peak = f.crisis.find((t) => NEWS.crisisNow.test(t));
  if (peak) return { head: pick(f, 'hcrisis', [loc('Energy crisis grips the valley'), loc('Power at record prices'), loc('The winter the meters spun'), loc('Crisis: every megawatt counts')]),
    story: `${pick(f, 'scrisis', [loc('Wholesale power cost more this year than anyone in the trade has seen.'), loc('Prices in the south broke every record, and the reserve markets paid like never before.'), loc('It was the year flexibility stopped being a conference topic.'), loc('Households turned down the heat; Riksnätet paid whatever it took to keep the frequency.')])} ${mineAnd}` };
  if (f.crisis.length && f.crisis.some((t) => NEWS.crisisAhead.test(t))) return { head: pick(f, 'hlooming', [loc('Dry reservoirs, dear gas: a hard winter ahead'), loc('Prices climb as the reservoirs empty'), loc('Storm clouds over the power market')]),
    story: `${pick(f, 'slooming', [loc('A dry summer and dear gas on the continent sent prices climbing in the autumn.'), loc('The reservoirs ended the summer low, and the price curve turned steeply upward.'), loc('Traders speak of a crisis winter. The rest of us check our meters.')])} ${mineAnd}` };
  if (f.entrants.length) { const n = f.entrants[0].split(NEWS.entrant)[0];
    return { head: pick(f, 'hnew', [loc`${n} joins the race`, loc`A new name in the valley: ${n}`, loc`${n} enters with deep pockets`, loc`Newcomer ${n} sets up shop`]), story: `${f.entrants[0]} ${mineAnd}` }; }
  if (f.openings.length) return { head: pick(f, 'hop', [loc('A new market opens'), loc('New rules, new money'), loc('The rulebook grows a chapter'), loc('A door opens for flexibility'), loc('Reform arrives at last')]), story: `${f.openings[0]} ${mineAnd}` };
  if (f.result < 0 && f.cash < 0) return { head: pick(f, 'hdebt', [loc`${f.me} ends the year in debt`, loc`Red ink at ${f.me}`, loc`${f.me} leans on the bank`, loc`A hard year leaves ${f.me} owing`]), story: `${mineAnd} ${weather}` };
  if ((f.overload ?? 0) >= 40) return { head: pick(f, 'hover', [loc`Transformers overloaded for ${f.overload} hours`, loc`${f.overload} hours over the limit`, loc`The grid ran hot for ${f.overload} hours`, loc`Overload: ${f.overload} hours and counting`]), story: `${weather} ${pick(f, 'sover', [loc('Energitillsynen has asked the grid companies to explain how they intend to get through next winter.'), loc('The grid companies say reinforcement is planned. They said so last year too.'), loc('Energitillsynen calls the figure "not a surprise", which is not the same as acceptable.'), loc('A transformer in the south was cooled with garden hoses for an evening, sources say.')])}` };
  if ((f.coldest ?? 0) <= -24) return { head: pick(f, 'hcold', [loc`Cold snap of ${deg(f.coldest!)} tests the grid`, loc`${deg(f.coldest!)}: the valley shivers`, loc`A winter to remember at ${deg(f.coldest!)}`, loc`Deep cold, ${deg(f.coldest!)}, and every heater on`]), story: `${weather} ${mineAnd}` };
  if (f.penalties > Math.max(100_000, f.income * 0.25)) return { head: pick(f, 'hpen', [loc('Missed deliveries prove costly'), loc('Promises not kept, penalties paid'), loc('A year of fines'), loc('The price of not delivering')]), story: loc`${f.me} paid ${money(f.penalties)} in penalties and incident costs during ${f.year}. ${weather}` };
  if (f.research.length) return { head: pick(f, 'hres', [loc`${f.me} has a new tool`, loc`Out of the workshop at ${f.me}`, loc`Development pays off, says ${f.me}`, loc`${f.me} finishes its homework`]), story: loc`${f.me} completed ${f.research.join(loc(' and '))} in ${f.year}. ${mineAnd}` };
  if (f.result > 0 && f.rank === 1 && f.of > 1) return { head: pick(f, 'hlead', [loc`${f.me} stays in front`, loc`Profit of ${money(f.result)} for the market leader`, loc`${f.me} leads, and earns ${money(f.result)}`, loc`Nobody catches ${f.me}`]), story: `${mineAnd} ${weather}` };
  if (f.result > 0) return { head: pick(f, 'hprofit', [loc`${f.me} reports a profit of ${money(f.result)}`, loc`A good year for ${f.me}`, loc`${f.me} in the black by ${money(f.result)}`, loc`${money(f.result)} to the good at ${f.me}`, loc`Flexibility pays, says ${f.me}`]), story: `${mineAnd} ${weather}` };
  if (f.income < 1000) return { head: pick(f, 'hnew', [loc('Newcomer still waiting for its first income'), loc('All costs, no income yet'), loc('A company with a name and no revenue'), loc('Still waiting for the first krona')]), story: `${mine} ${weather}` };
  return { head: pick(f, 'hlean', [loc('A lean year for flexibility'), loc('Thin margins in the valley'), loc('More work than money'), loc`${f.me} slips into the red`, loc('A year to forget, say the accountants')]), story: `${mineAnd} ${weather}` };
}

type Letter = { text: string; from: string };
function letters(f: Facts): Letter[] {
  const must: Letter[] = []; const may: Letter[] = [];
  const h = f.overload ?? 0; const hrs = loc`${h} overload ${h === 1 ? 'hour' : 'hours'}`;
  const L = (to: Letter[], salt: string, from: string | string[], texts: string[]): void => { to.push({ from: Array.isArray(from) ? pick(f, salt + 'f', from) : from, text: pick(f, salt, texts) }); };
  L(h >= 20 ? must : may, 'sup', loc('Energitillsynen, supervision unit'), h === 0
    ? [loc('We recorded no transformer overload in the region this year. We do not expect this to continue without effort.'), loc('No overload was recorded this year. We have checked the instruments, and they work.'), loc('A year without overload. We have filed it under "exceptions".'), loc('Zero overload hours. We congratulate nobody in particular and remind everybody in general.')]
    : h < 20 ? [loc`We recorded ${hrs} this year. This is within what we tolerate, and we will keep counting.`, loc`Our count for the year is ${hrs}. We consider this a warning delivered politely.`, loc`${h === 1 ? loc('One hour') : loc`${h} hours`} above rating this year. The grid companies have been sent a letter, and this is a copy of its tone.`, loc`We note ${hrs}. It is not many. It is not none.`]
      : [loc`We recorded ${hrs} this year. We remind all parties that a transformer does not improve with age or with hope.`, loc`Our count is ${hrs}. We would like to see plans, and by plans we do not mean brochures.`, loc`${h} hours above rating. Flexibility was invented for this. We suggest someone buys some.`, loc`After ${hrs} we have stopped using the word "incident" and started using the word "pattern".`]);
  if (f.lost > 0) L(must, 'lost', [loc('Manager, freezer warehouse'), loc('Site manager, sawmill'), loc('Owner, greenhouse')], [
    loc`${f.lost === 1 ? loc('A neighbour of mine has') : loc('Several of my neighbours have')} changed provider this year. Nobody here is angry; the other offer was simply read out louder.`,
    loc`We moved our contract this year. ${f.me} was not bad. The other company called us back the same day, that is all.`,
    loc('I was offered a better share and I took it. I would do the same with potatoes.'),
    loc`A word to ${f.me}: if you only telephone when you need our megawatts, expect us to answer someone else.`]);
  else if (f.penalties > 60_000) L(must, 'pen', [loc('Manager, freezer warehouse'), loc('Foreman, paper mill'), loc('Caretaker, sports hall')], [
    loc('We were told the freezers would hardly notice. The freezers noticed, and so did the fish.'),
    loc('The machine was meant to pause for ten minutes. It paused for ninety. I have kept the logbook, should anyone ask.'),
    loc('Flexibility, we were told, is invisible. I can report that it is visible from the ice rink.'),
    loc('I do not mind being switched off. I mind finding out from the temperature.')]);
  if (f.cash < 0) L(must, 'debt', loc('Your bank, corporate desk'), [
    loc`Your account stands at −${money(f.cash)}. Interest runs daily, including on public holidays. We look forward to hearing your plan.`,
    loc`We write regarding a balance of −${money(f.cash)}. The credit is there to be used. It is also there to be repaid.`,
    loc`A balance of −${money(f.cash)} has been noted by this desk, and by the desk above it.`,
    loc`Regarding your overdraft of ${money(f.cash)}: we remain patient. Our patience is reviewed each January.`]);
  if (f.bought.length) L(must, 'bought', [loc`Former employee, ${f.bought[0]}`, loc`A customer of ${f.bought[0]}`], [
    loc`So we belong to ${f.me} now. The coffee machine has been removed already. We take that as a sign of the times.`,
    loc`I signed with ${f.bought[0]} and woke up with ${f.me}. I am told nothing changes. I have been told that before.`,
    loc('New owner, new logo, same transformer. I will judge by the invoice.'),
    loc`Could ${f.me} at least keep the old telephone number? Some of us had learned it.`]);
  if (f.research.length) L(may, 'res', [loc`An engineer in ${town(0)}`, loc('Lecturer, the technical college'), loc('A retired control-room operator')], [
    loc`I hear ${f.me} has finished ${f.research[0]}. In my day we did that with a telephone and a clipboard, and it took two men.`,
    loc`Congratulations to ${f.me} on ${f.research[0]}. May I ask when the rest of us are allowed to see it work?`,
    loc`${f.research[0]}, they call it. I have read the brochure twice and I believe I now understand the title.`,
    loc`Good to see someone in the valley build something. ${f.research[0]} will be standard one day, and nobody will remember who paid for it.`]);
  if (f.rank === 1 && f.of > 1) L(may, 'lead', [f.rival ? loc`A shareholder in ${f.rival}` : loc('A shareholder elsewhere'), loc`A reader in ${town(2)}`, loc('Chair, the local business club')], [
    loc`${f.me} is on top of the table. I remind readers that tables are printed every year.`,
    loc`One company is getting rather large. I have nothing against ${f.me}. I simply remember when there was a choice.`,
    loc`We would like to invite the manager of ${f.me} to speak at our lunch. The subject is free. The lunch is not.`,
    loc`First place suits ${f.me}, I suppose. Somebody has to pay for the Christmas lights.`]);
  else if (f.rank === f.of && f.of > 1) L(may, 'last', [loc`A reader in ${town(2)}`, loc('Your accountant'), loc('A well-wisher')], [
    loc`Somebody has to be last, and this year it is ${f.me}. I say this as a customer and with affection.`,
    loc`I have looked at the league table from every angle. ${f.me} is at the bottom from all of them.`,
    loc`Chin up, ${f.me}. ${f.leader} was small once, too.`,
    loc('The table is not everything. It is, however, printed on the front page.')]);
  if (f.won > 0) L(may, 'won', [loc('A newly signed customer'), loc('Owner, cold store')], [
    loc`I changed to ${f.me} this year. The offer was better and the salesman knew what a compressor was.`,
    loc`We left our old provider for ${f.me}. Nobody at the old place has called to ask why.`,
    loc`${f.me} made us an offer in March. In April we were customers. I mention it for those who think this industry is slow.`,
    loc('I was won over, as they say. I would like it noted that I can be won back.')]);
  if ((f.coldest ?? 0) <= -22) L(may, 'cold', [loc('A reader in the valley'), loc`District nurse, ${town(6)}`, loc('A dog owner')], [
    loc`At ${deg(f.coldest!)} the lights stayed on. I do not know whom to thank, so I thank everyone.`,
    loc`It was ${deg(f.coldest!)} on my porch and the radiators were warm. Whoever arranged that may keep doing it.`,
    loc`${deg(f.coldest!)}. The car did not start, the pipes froze, and the electricity worked. One out of three.`,
    loc('In the cold week my heat pump was turned down for an hour. I wore a jumper. I would like the jumper mentioned.')]);
  L(may, 'bank', loc('Your bank, corporate desk'), f.result > 0
    ? [loc`We note a positive result of ${money(f.result)}. We have no comment, which you may take as praise.`, loc`A result of ${money(f.result)}. This desk has, unusually, nothing to add.`, loc`We have read your figures: ${money(f.result)} to the good. Do call if you wish to borrow more.`, loc`Profit of ${money(f.result)} noted. The corporate desk sends its regards and a new brochure.`]
    : [loc`We note a result of ${signed(f.result)}. We have a comment, and will deliver it in person.`, loc`A result of ${signed(f.result)}. We suggest a meeting. We suggest it firmly.`, loc('We have read your figures. We have read them twice, hoping for a different ending.'), loc`Regarding ${signed(f.result)} for the year: one such year is weather. Two is climate.`]);
  L(may, 'reader', [loc('A reader in the valley'), loc`A pensioner in ${town(5)}`, loc('A schoolteacher'), loc('Chair, the allotment society')], [
    loc('My heat pump was switched off for an hour in January and I was promised I would not feel it. I did not feel it. I would still like to be asked.'),
    loc('Can somebody explain what flexibility is, in fewer words than the leaflet? I have read the leaflet.'),
    loc`My grandson says he works "in flexibility" at ${f.me}. We are proud, and we would like to know what he does.`,
    loc('They put a new meter in my hall. It blinks. Nobody has told me whether blinking is good.'),
    loc`${f.headcount} people now work at ${f.me}, I am told. In my day a power company was a man and a ladder.`,
    loc('The street lights went out for a minute in November. I assume that was flexibility. If not, I apologise to flexibility.')]);
  may.push(pick(f, 'grid', [
    { from: loc('Planner, the grid company'), text: f.mw >= 5 ? loc`With ${f.mw.toFixed(0)} MW under contract, ${f.me} is now large enough that we look it up before we plan a winter.` : loc`We have heard of ${f.me}. We have not yet had reason to telephone.` },
    { from: loc('Fjällkraft, communications'), text: loc('We welcome all new actors on the market, and we keep our power plants ready in case they are needed.') },
    { from: f.rival ? `${f.rivalCeo ?? loc('The managing director')}, ${f.rival}` : loc('A competitor'), text: loc`We wish ${f.me} every success, in the towns where we are not active.` },
    { from: loc('Planner, the grid company'), text: loc('Flexibility is welcome. A new transformer would also be welcome. We would rather not have to choose.') }]));
  // The must-haves first, then fill up from the rest, starting at a place that moves each year.
  const start = (hash(f.me + '|order') + f.year) % may.length;
  const rest = may.map((_, i) => may[(start + i) % may.length]);
  return [...must, ...rest].filter((l, i, all) => all.findIndex((x) => x.from === l.from) === i).slice(0, 3);
}

/** The annual report: pauses the game at each new year and shows the year just closed as a newspaper front page. */
const ARCHIVE_KEY = 'fjallmark.reports.v1';
/** Every issue of this run, kept so the player can read last year's paper again, also after a reload. */
function loadArchive(): { year: number; html: string }[] { try { const a = JSON.parse(localStorage.getItem(runKey(ARCHIVE_KEY)) ?? '[]'); return Array.isArray(a) ? a : []; } catch { return []; } }
function storeArchive(a: { year: number; html: string }[]): void { try { localStorage.setItem(runKey(ARCHIVE_KEY), JSON.stringify(a)); } catch { /* storage full or blocked: the archive lives for this page only */ } }

export function createReport(setSpeed: (hoursPerSecond: number) => void, getSpeed: () => number): { update(s: Snapshot): void; isOpen(): boolean; openArchive(year?: number): void; clearArchive(): void; /** Reads this run's own issues, once it is known which company is played. */ reload(): void; hasArchive(): boolean } {
  const el = document.createElement('div'); el.id = 'report'; document.body.appendChild(el);
  let lastHour = -1; let lastYear = -1; let seen: Ev[] = []; let lostAtStart = 0; let wonAtStart = 0; let limits: Record<string, number> = {}; let speedBefore = 0; let open = false;
  let facts: Facts | undefined; let last: Snapshot | undefined; let body = ''; let issue = '';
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
  const issues = (current: number): string => archive.length ? loc`<span class="issues" role="tablist" aria-label="Issues">${archive.map((x) => loc`<button class="iss${x.year === current ? ' on' : ''}" data-issue="${x.year}" title="The year ${x.year} in review">${x.year}</button>`).join('')}</span>` : '';
  function paintArchive(): void {
    const it = archive.find((x) => x.year === reading) ?? archive[archive.length - 1]; if (!it) return; reading = it.year;
    const top = el.querySelector('.sheet')?.scrollTop ?? 0;
    el.innerHTML = loc`<div class="sheet archive" role="dialog" aria-label="Annual report ${it.year}">${it.html}<div class="foot"><span>Earlier issues ${issues(it.year)}</span><button data-continue>Close</button></div></div>`;
    el.querySelector('.sheet')!.scrollTop = top;
  }

  function gather(s: Snapshot, year: number): Facts {
    const ledger = (s.player.ledgers[year] ?? {}) as unknown as Record<string, number>;
    const sum = (rows: [string, string][]) => rows.reduce((n, [k]) => n + (ledger[k] ?? 0), 0);
    const income = sum(INCOME); const costs = sum(COSTS); const me = s.companies[0];
    const cash = s.player.cashAtYearEnd?.[year] ?? me.cash; const cashBefore = s.player.cashAtYearEnd?.[year - 1] ?? cash - income - costs;
    const closing = seen.map((e) => e.text.match(NEWS.closing)).find((m) => m && Number(m[1]) === year);
    const names = s.companies.map((c) => c.name); const trading = s.companies.filter((c) => c.active || c === me).sort((a, b) => worth(b) - worth(a));
    return {
      year, me: me.name, ledger, income, costs, result: income + costs, cash, cashBefore,
      coldest: closing ? Number(closing[2]) : undefined, overload: closing ? Number(closing[3]) : undefined,
      bankrupt: names.filter((n) => seen.some((e) => e.text.startsWith(n) && NEWS.bankrupt.test(e.text))),
      takeovers: seen.filter((e) => NEWS.takeover.test(e.text)).map((e) => e.text),
      entrants: seen.filter((e) => NEWS.entrant.test(e.text)).map((e) => e.text), crisis: seen.filter((e) => e.kind === 'world' && NEWS.crisis.test(e.text)).map((e) => e.text),
      openings: [], lost: Math.max(0, s.player.stats.customersLost - lostAtStart), penalties: Math.max(0, -(ledger.penalties ?? 0)),
      rank: Math.max(1, trading.indexOf(me) + 1), of: Math.max(1, trading.length), leader: trading[0]?.name ?? me.name,
      bought: s.player.stats.takeovers.filter((n) => seen.some((e) => e.text.startsWith(me.name) && e.text.includes(n) && NEWS.takeover.test(e.text))),
      research: s.research.filter((r) => seen.some((e) => isReady(e.text, r.name))).map((r) => r.name),
      won: Math.max(0, s.player.stats.customersWon - wonAtStart), mw: me.mw, headcount: s.player.headcount, rival: trading.find((c) => c !== me)?.name, rivalCeo: persona(trading.find((c) => c !== me)?.id ?? '')?.ceo,
      // The leading rival always has its say; a second one every other year, in turn.
      rivalsSay: trading.filter((c) => c !== me && c.active && persona(c.id)).filter((_, i, all) => i === 0 || (i === 1 + (year % Math.max(1, all.length - 1)) && year % 2 === 0)).slice(0, 2).map((c) => personaLine(c.id, c.name, 'news', year + hash(c.id))!),
    };
  }

  function paint(): void {
    const f = facts!; const s = last!; if (issue) { body = issue; frame(f, s); return; }
    const { head, story } = headline(f);
    const rows = (list: [string, string][]) => list.filter(([k]) => Math.abs(f.ledger[k] ?? 0) >= 500).map(([k, l]) => `<tr><td>${l}</td><td>${signed(f.ledger[k])}</td></tr>`).join('');
    const table = s.companies.filter((c) => c.active || c.bankrupt || !!c.acquiredBy || c === s.companies[0]).sort((a, b) => Number(a.bankrupt) - Number(b.bankrupt) || worth(b) - worth(a));
    const hasValue = s.companies.some((c) => (c as { value?: number }).value !== undefined);
    const fresh = s.research.filter((r) => r.availableFrom === f.year + 1 || r.standardFrom === f.year + 1);
    const news = [...f.crisis.map((t) => `<li>${esc(t)}</li>`), ...f.entrants.map((t) => `<li>${esc(t)}</li>`), ...f.openings.map((t) => `<li>${esc(t)}</li>`), ...fresh.map((r) => `<li><b>${esc(r.name)}</b> ${r.standardFrom === f.year + 1 ? loc('is now standard for every company') : loc('can now be developed')}.</li>`)];
    body = loc`<div class="mast"><h1>Fjällmarks Energiblad</h1><p>${esc(pick(f, 'tag', TAGLINES))}</p></div>
      <div class="dateline"><span>${pick(f, 'issue', [loc('New Year issue'), loc('Annual issue'), loc('First issue of the year'), loc('Year-end review')])}</span><span>1 January ${f.year + 1}</span><span>The year ${f.year} in review</span></div>
      <div class="cols"><div>
        <h2>${esc(head)}</h2><p class="story">${esc(story)}</p>
        <h3>Letters to the editor</h3>${letters(f).map((l) => `<p class="letter">“${esc(l.text)}”<i>— ${esc(l.from)}</i></p>`).join('')}
        ${f.rivalsSay.length ? `<h3>${pick(f, 'rivh', [loc('The competition'), loc('Rivals in their own words'), loc('Heard from the competition'), loc('What the rivals say')])}</h3>${f.rivalsSay.map((t) => `<p class="letter">${esc(t)}</p>`).join('')}` : ''}
        ${news.length ? loc`<h3>New this year</h3><ul>${news.join('')}</ul>` : ''}
        ${ALMANAC[f.year] ? `<h3>${pick(f, 'brief', [loc('In brief'), loc('Heard in the valley'), loc('Notes from the year'), loc('Elsewhere in Fjällmark')])}</h3><p class="letter">${esc(pick(f, 'alm', ALMANAC[f.year]))}</p>` : ''}
      </div><div>
        <h3>${esc(f.me)}: result for ${f.year}</h3>
        <table>${rows(INCOME) || loc('<tr><td class="muted">No income yet</td><td></td></tr>')}<tr class="total"><td>Income</td><td>${signed(f.income)}</td></tr>${rows(COSTS)}<tr class="total"><td>Costs</td><td>${signed(f.costs)}</td></tr>
        <tr class="total"><td>Result</td><td class="${tone(f.result)}">${signed(f.result)}</td></tr>
        <tr><td>Cash at year end <span class="muted">(${signed(f.cash - f.cashBefore)} in the year)</span></td><td class="${f.cash < 0 ? 'neg' : ''}">${f.cash < 0 ? '−' : ''}${money(f.cash)}</td></tr></table>
        <h3>League table</h3>
        <table>${table.map((c, i) => loc`<tr class="${c === s.companies[0] ? 'me' : ''}${c.bankrupt ? ' out' : ''}"><td>${c.bankrupt ? '–' : i + 1}. ${esc(c.name)}${c.bankrupt ? loc(' (bankrupt)') : ''}</td><td>${c.mw.toFixed(1)} MW</td><td>${worth(c) < 0 ? '−' : ''}${money(worth(c))}</td></tr>`).join('')}</table>
        <p class="muted" style="margin:3px 0 0;font:13px 'Figtree','Segoe UI',system-ui,sans-serif">Ranked by ${hasValue ? loc('company value') : loc('cash')}.</p>
      </div></div>`;
    frame(f, s);
  }
  /** The paper on the screen, with the foot under it. */
  function frame(f: Facts, s: Snapshot): void {
    const earlier = archive.filter((x) => x.year !== f.year);
    el.innerHTML = loc`<div class="sheet" role="dialog" aria-label="Annual report ${f.year}">${body}
      <div class="foot"><span>${esc(pick(f, 'close', CLOSERS))} The game is paused while you read; it is now ${MONTHS[s.month] ?? ''} ${s.year}.${earlier.length ? loc` <button class="lnk" data-issue="${earlier[earlier.length - 1].year}">Earlier issues</button>` : ''}</span><button data-continue>Continue</button></div></div>`;
  }

  return {
    isOpen: () => open,
    hasArchive: () => archive.length > 0,
    clearArchive(): void { archive = []; storeArchive(archive); },
    reload(): void { archive = loadArchive(); },
    openArchive(year?: number): void {
      if (open || !archive.length) return;
      speedBefore = getSpeed(); setSpeed(0); open = true; reading = year ?? archive[archive.length - 1].year; paintArchive(); el.classList.add('open');
    },
    update(s: Snapshot): void {
      // A jump of more than four months (the fastest speed moves about two per tick) is a loaded save, not time passing: no new issue for it (the old ones are in the archive).
      const restarted = lastHour < 0 || s.hour < lastHour || s.hour - lastHour > 24 * 120; lastHour = s.hour; last = s;
      if (restarted) { if (open) { open = false; reading = -1; el.classList.remove('open'); } lastYear = s.year; seen = []; lostAtStart = s.player.stats.customersLost; wonAtStart = s.player.stats.customersWon; limits = limitsOf(s); return; }
      if (s.events.length) seen.push(...s.events);
      if (open && facts && reading < 0) { // Market openings are announced in the first days of the new year: add them as they arrive.
        const more = s.events.filter((e) => e.kind === 'market' && NEWS.opening.test(e.text)).map((e) => e.text).filter((t) => !facts!.openings.includes(t));
        if (more.length) { facts.openings.push(...more); paint(); }
        return;
      }
      if (s.year <= lastYear) return;
      const closed = s.year - 1; lastYear = s.year;
      if (s.player.manual && !s.finished && !s.ending && !s.grid?.bankrupt) {
        facts = gather(s, closed); issue = s.grid ? gridIssue(s, closed, seen, limits) : '';
        facts.openings = s.events.filter((e) => e.kind === 'market' && NEWS.opening.test(e.text)).map((e) => e.text);
        speedBefore = getSpeed(); setSpeed(0); open = true; paint(); el.classList.add('open');
      }
      seen = []; lostAtStart = s.player.stats.customersLost; wonAtStart = s.player.stats.customersWon; limits = limitsOf(s);
    },
  };
}
