import test from 'node:test';
import assert from 'node:assert/strict';
import { newGame, PLAYER_BOTS } from '../src/sim/bots.ts';
import * as D from '../src/sim/data.ts';
import { Simulation } from '../src/sim/sim.ts';

const play = (seed: number, key: string) => newGame(seed, PLAYER_BOTS[key].bot).run();
const cache = new Map<string, ReturnType<typeof play>>();
const game = (seed: number, key: string) => { const id = `${seed}:${key}`; if (!cache.has(id)) cache.set(id, play(seed, key)); return cache.get(id)!; };

test('same seed gives the same game', () => {
  const a = play(7, 'careful').company('player'); const b = play(7, 'careful').company('player');
  assert.equal(a.cash, b.cash); assert.deepEqual(a.ledger, b.ledger);
});
test('different seeds give different games', () => {
  assert.notEqual(game(1, 'careful').company('player').cash, game(2, 'careful').company('player').cash);
});
for (const seed of [1, 2, 3]) {
  test(`seed ${seed}: careful play survives and grows`, () => {
    const p = game(seed, 'careful').company('player');
    assert.equal(p.bankrupt, false); assert.ok(p.cash > 10_000_000);
    assert.ok(Math.min(...Object.values(p.cashAtYearEnd)) > -D.FINANCE.creditLimit, 'never beyond the credit limit');
    assert.ok(p.cashAtYearEnd[2016] < D.FINANCE.startCash, 'the early years are tight');
  });
  test(`seed ${seed}: batteries bought before the market opens are a dangerous bet`, () => {
    const p = game(seed, 'early').company('player');
    // With the tighter economy the bank usually refuses the loan outright; either way the bet never pays.
    assert.ok(p.cash < game(seed, 'timed').company('player').cash);
    const sim = newGame(seed); while (sim.year < 2015) sim.step();
    for (const t of D.TOWNS) assert.ok(sim.estimateYearly(t.id, 'battery') < 0, 'a battery loses money every year before the fast reserve opens');
  });
  test(`seed ${seed}: timing ranks the strategies`, () => {
    const cash = (k: string) => game(seed, k).company('player').cash;
    // Only a company the bank lends to before 2021 can buy in time; one that gets its first battery in 2021 is a late buyer that missed the local markets' first customers.
    const timed = game(seed, 'timed').company('player'); const onTime = [2018, 2019, 2020].some((y) => (timed.ledger[y]?.capex ?? 0) < 0);
    if (onTime) assert.ok(cash('timed') > cash('careful'), 'well-timed batteries beat no batteries');
    // Bought after the crowd, they take until the end of the decade to earn their price back.
    const by2026 = (k: string) => game(seed, k).company('player').cashAtYearEnd[2026];
    assert.ok(by2026('careful') > by2026('late'), 'late batteries are still behind none at the end of 2026');
    assert.ok(cash('idle') < 0, 'doing nothing ends in debt');
  });
  test(`seed ${seed}: seeking out strained grids beats signing anyone anywhere`, () => {
    const aware = game(seed, 'careful').company('player'); const blind = game(seed, 'anywhere').company('player');
    assert.ok(blind.bankrupt || blind.cash < 0.5 * aware.cash);
    for (const y of [2013, 2014, 2015, 2016]) if (blind.ledger[y]) assert.ok(Object.values(blind.ledger[y]).reduce((a, b) => a + b, 0) < 0, `signing anywhere loses money in ${y}`);
  });
  test(`seed ${seed}: working the portfolio beats signing and forgetting`, () => {
    const worked = game(seed, 'careful').company('player'); const left = game(seed, 'static').company('player');
    assert.ok(left.cash < 0.75 * worked.cash, `${left.cash} vs ${worked.cash}: reassigning, bidding and research must pay`);
  });
  test(`seed ${seed}: the fast reserve saturates`, () => {
    const s = game(seed, 'careful').stats; const y = (n: number) => s.find((x) => x.year === n)!;
    assert.ok(y(2026).fastKrPerMwYear < 0.25 * y(2021).fastKrPerMwYear);
    assert.ok(y(2026).fastSupplyMw > 5 * 60);
  });
  test(`seed ${seed}: congestion appears and local markets open`, () => {
    const s = game(seed, 'careful').stats;
    assert.equal(s.filter((x) => x.year < 2017).reduce((n, x) => n + x.overloadHours, 0), 0);
    assert.ok(s.some((x) => x.localMarkets > 0));
  });
}

test('a signed contract earns nothing until it is qualified and tested', () => {
  const sim = newGame(5); const me = sim.company('player'); sim.step();
  assert.equal(sim.act(me, { type: 'recruit', town: 'T05', asset: 'industry', count: 1 }), true);
  const lead = D.leadMonths('industry', 2012) * 730;
  assert.equal(sim.pending(me, 'industry', 'T05'), 1); assert.equal(sim.freeSites('T05', 'industry'), D.TOWNS.find((t) => t.id === 'T05')!.sites.industry - 1);
  while (sim.hour < lead - 24) sim.step();
  assert.equal(me.holdings.T05.industry, 0); assert.equal(sim.pending(me), 1);
  const l = me.ledger[2012]; assert.equal(l.winter + l.tariff + l.fast + l.local, 0);
  while (sim.hour < lead + D.QUALIFY.retestMonths * 730 + 48) sim.step();
  assert.equal(me.holdings.T05.industry, 1); assert.equal(sim.pending(me), 0);
});
test('an ordered battery is connected only after its delivery time', () => {
  const sim = newGame(5); const me = sim.company('player');
  while (sim.year < 2014) sim.step();
  me.cash = 20_000_000; const t0 = sim.hour;
  assert.equal(sim.act(me, { type: 'buyBattery', town: 'T04', count: 1 }), true);
  const lead = D.leadMonths('battery', 2014) * 730;
  while (sim.hour < t0 + lead - 24) sim.step();
  assert.equal(me.holdings.T04.battery, 0); assert.equal(sim.pending(me, 'battery'), 1);
  while (sim.hour < t0 + lead + 48) sim.step();
  assert.equal(me.holdings.T04.battery, 1); assert.equal(sim.pending(me, 'battery'), 0);
});
test('peak shaving is worth more where the transformer is strained', () => {
  const sim = newGame(5); sim.step();
  assert.ok(sim.gridValue('T05') > 2 * sim.gridValue('T01'));
  assert.ok(sim.estimateYearly('T05', 'freezer') > sim.estimateYearly('T01', 'freezer'));
});

test('site performance adds up to the ledger', () => {
  const sim = newGame(1, PLAYER_BOTS.careful.bot); const me = sim.company('player');
  while (sim.year < 2023) sim.step();
  let sum = 0; for (const t of D.TOWNS) for (const a of D.ASSET_TYPES) sum += me.perf[t.id][a].lastYear;
  const l = me.ledger[2022]; const ledger = l.winter + l.tariff + l.fast + l.local + l.conditional + l.arbitrage + l.penalties + l.upkeep;
  assert.ok(Math.abs(ledger) > 1_000_000); assert.ok(Math.abs(sum - ledger) < 1, `${sum} vs ${ledger}`);
});
test('contracts can be ended and batteries sold', () => {
  const sim = newGame(5); const me = sim.company('player'); sim.step();
  sim.act(me, { type: 'recruit', town: 'T05', asset: 'freezer', count: 2 });
  let cash = me.cash;
  assert.equal(sim.act(me, { type: 'release', town: 'T05', asset: 'freezer', count: 1 }), true);
  assert.equal(sim.pending(me, 'freezer', 'T05'), 1); assert.equal(me.cash, cash - D.RELEASE_FEE_SHARE * D.ASSETS.freezer.recruitCost);
  while (sim.pending(me) > 0) sim.step();
  assert.equal(me.holdings.T05.freezer, 1);
  assert.equal(sim.act(me, { type: 'release', town: 'T05', asset: 'freezer', count: 5 }), true);
  assert.equal(me.holdings.T05.freezer, 0);
  assert.equal(sim.act(me, { type: 'release', town: 'T05', asset: 'freezer', count: 1 }), false);
  while (sim.year < 2018) sim.step();
  me.cash = 20_000_000; sim.act(me, { type: 'buyBattery', town: 'T04', count: D.MODULES_PER_MW });
  assert.equal(sim.act(me, { type: 'sellBattery', town: 'T04', count: D.MODULES_PER_MW }), false, 'a battery on order cannot be sold');
  while (sim.pending(me, 'battery') > 0) sim.step();
  cash = me.cash;
  assert.equal(sim.act(me, { type: 'sellBattery', town: 'T04', count: D.MODULES_PER_MW }), true);
  assert.equal(me.holdings.T04.battery, 0); assert.equal(me.cash, cash + D.batteryResale(sim.year));
});

// ---------- value stacking, bidding and research ----------
/** A world with companies that only do what the test tells them. */
/** Companies run by hand, with operations incidents held off so that market tests are not disturbed by a random fault. */
const bare = (...ids: string[]) => { const sim = new Simulation({ seed: 3, companies: ids.map((id) => ({ id, name: id.toUpperCase(), cash: 20_000_000 })) }); for (const c of sim.companies) c.ops.last = { cold: 1e9, fault: 1e9, request: 1e9, dilemma: 1e9, bid: 1e9, raise: 1e9, chance: 1e9, qual: 1e9 }; return sim; };
const MONTH_START_DAY = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334];
/** Runs up to, but not into, the first hour of a month: the next step() does that month's start-of-month work. */
const until = (sim: Simulation, year: number, month = 0) => { const h = (year - D.START_YEAR) * 8760 + MONTH_START_DAY[month] * 24; while (sim.hour < h) sim.step(); };
const income = (l: Record<string, number>) => ({ winter: l.winter, tariff: l.tariff, fast: l.fast, local: l.local, trade: l.arbitrage });

test('a group earns only from the product it is assigned to', () => {
  const sim = bare('a', 'b'); const a = sim.company('a'); const b = sim.company('b'); sim.step();
  a.holdings.T05.industry = 1; a.assign.T05.industry = 'tariff';
  b.holdings.T04.industry = 1; b.assign.T04.industry = 'winter';
  until(sim, 2014);
  const ia = income(a.ledger[2013]); const ib = income(b.ledger[2013]);
  assert.ok(ia.tariff > 100_000); assert.equal(ia.winter, 0); assert.equal(ia.fast + ia.local + ia.trade, 0);
  assert.ok(ib.winter > 100_000); assert.equal(ib.tariff, 0); assert.equal(ib.fast + ib.local + ib.trade, 0);
});
test('a change of product waits for the next month, and ineligible products are refused', () => {
  const sim = bare('a'); const a = sim.company('a'); sim.step();
  a.holdings.T05.industry = 1; a.assign.T05.industry = 'tariff';
  assert.equal(sim.act(a, { type: 'assign', town: 'T05', asset: 'industry', product: 'fast' }), false);
  assert.equal(sim.act(a, { type: 'assign', town: 'T05', asset: 'industry', product: 'trade' }), false);
  assert.equal(sim.act(a, { type: 'assign', town: 'T05', asset: 'industry', product: 'local' }), false, 'no local markets before 2019');
  assert.equal(sim.act(a, { type: 'assign', town: 'T05', asset: 'industry', product: 'winter' }), true);
  assert.equal(a.assign.T05.industry, 'tariff');
  until(sim, 2012, 1); sim.step();
  assert.equal(a.assign.T05.industry, 'winter');
});
test('tenders are pay-as-bid: the cheapest win, losers earn nothing, winners are locked for the season', () => {
  const sim = bare('a', 'b', 'c'); const [a, b, c] = ['a', 'b', 'c'].map((id) => sim.company(id)); sim.step();
  a.holdings.T04.industry = 2; a.assign.T04.industry = 'winter';
  b.holdings.T05.industry = 1; b.assign.T05.industry = 'winter'; b.holdings.T08.industry = 1; b.assign.T08.industry = 'winter';
  c.holdings.T06.industry = 2; c.assign.T06.industry = 'winter';
  assert.equal(sim.act(a, { type: 'bid', market: 'winter', key: 'FM4', level: 0.5 }), true);
  assert.equal(sim.act(b, { type: 'bid', market: 'winter', key: 'FM4', level: 0.6 }), true); // under the reserve plants, which never go below 0.62
  assert.equal(sim.act(c, { type: 'bid', market: 'winter', key: 'FM4', level: 1 }), true);
  until(sim, 2012, 10); sim.step();
  const t = sim.tenders.find((x) => x.market === 'winter' && x.key === 'FM4')!;
  const need = D.WINTER_RESERVE.mwBoughtByZone.FM4; assert.equal(t.needMw, need); assert.equal(t.ceilingKrPerMw, D.WINTER_RESERVE.krPerMwSeason);
  const won = Object.fromEntries(t.offers.map((o) => [o.company, o.wonMw]));
  assert.equal(won.a, 10); assert.equal(won.b, need - 10); assert.equal(won.c, 0); assert.equal(won.incumbent, 0, 'the reserve plants were undercut for the whole need');
  assert.equal(sim.locked(a, 'T04', 'industry'), true); assert.equal(sim.locked(c, 'T06', 'industry'), false);
  assert.equal(sim.act(a, { type: 'assign', town: 'T04', asset: 'industry', product: 'tariff' }), false, 'locked');
  assert.equal(sim.act(c, { type: 'assign', town: 'T06', asset: 'industry', product: 'tariff' }), true, 'the loser may move on');
  const before = { a: a.ledger[2012].winter, b: b.ledger[2012].winter };
  until(sim, 2013, 3);
  const season = (x: typeof a) => x.ledger[2012].winter + x.ledger[2013].winter;
  assert.equal(season(c), 0);
  // Availability pay is bid x ceiling x share per won MW; activations in scarce hours come on top.
  const base = (mw: number, bid: number) => mw * bid * D.WINTER_RESERVE.krPerMwSeason * D.ASSETS.industry.share;
  assert.ok(season(a) - before.a >= base(10, 0.5) - 1 && season(a) - before.a < base(10, 0.5) * 1.5, `a earned ${season(a) - before.a}`);
  assert.ok(season(b) - before.b >= base(need - 10, 0.6) - 1 && season(b) - before.b < base(need - 10, 0.6) * 1.5);
  assert.equal(sim.locked(a, 'T04', 'industry'), false, 'free again after the season');
  assert.equal(sim.act(a, { type: 'assign', town: 'T04', asset: 'industry', product: 'tariff' }), true);
});
test('equal bids share the need pro rata', () => {
  const sim = bare('a', 'b'); const a = sim.company('a'); const b = sim.company('b'); sim.step();
  a.holdings.T04.industry = 4; a.assign.T04.industry = 'winter'; b.holdings.T05.industry = 2; b.assign.T05.industry = 'winter';
  until(sim, 2012, 10); sim.step();
  const need = D.WINTER_RESERVE.mwBoughtByZone.FM4;
  // Nobody may hold more than maxShare of the need, so a's 20 MW competes as its capped amount.
  const capA = D.WINTER_RESERVE.maxShare * need; assert.ok(capA < 20 && capA + 10 > need);
  assert.ok(Math.abs(sim.winterAlloc.FM4.a - (need * capA) / (capA + 10)) < 1e-9); assert.ok(Math.abs(sim.winterAlloc.FM4.b - (need * 10) / (capA + 10)) < 1e-9);
});
test('bids are kept within bounds', () => {
  const sim = bare('a'); const a = sim.company('a'); sim.step();
  assert.equal(a.bids.winter.FM4, D.BID.default);
  assert.equal(sim.act(a, { type: 'bid', market: 'winter', key: 'FM4', level: 5 }), true); assert.equal(a.bids.winter.FM4, D.BID.max);
  assert.equal(sim.act(a, { type: 'bid', market: 'local', key: 'T05', level: 0 }), true); assert.equal(a.bids.local.T05, D.BID.min);
  assert.equal(sim.act(a, { type: 'bid', market: 'local', key: 'nowhere', level: 0.5 }), false);
  assert.equal(sim.act(a, { type: 'bid', market: 'winter', key: 'FM9', level: 0.5 }), false);
  assert.equal(sim.act(a, { type: 'bid', market: 'winter', key: 'FM4', level: NaN }), false);
});
test('local markets are announced in October, tendered in November and pay only assigned groups', () => {
  const sim = bare('a', 'b'); const a = sim.company('a'); const b = sim.company('b');
  let town: string | undefined;
  while (!town && !sim.finished) { sim.step(); if (sim.month === 9) town = sim.towns.find((t) => t.announced)?.spec.id; }
  assert.ok(town, 'some town gets a local tender'); assert.ok(sim.year >= D.LOCAL_MARKET.opens);
  const y = sim.year;
  a.holdings[town!].freezer = 3; b.holdings[town!].freezer = 3; b.assign[town!].freezer = 'tariff';
  assert.ok((sim.estimateByProduct(town!, 'freezer', a).local ?? 0) > -D.SERVICE_COST.freezer);
  assert.equal(sim.act(a, { type: 'assign', town: town!, asset: 'freezer', product: 'local' }), true);
  until(sim, y, 11);
  assert.ok(a.ledger[y].local > 0); assert.equal(b.ledger[y].local, 0);
  assert.equal(sim.locked(a, town!, 'freezer'), true);
});
test('research costs money, takes time and then changes the company', () => {
  const sim = bare('a'); const a = sim.company('a'); sim.step();
  for (const t of ['T04', 'T05', 'T08']) a.holdings[t].freezer = 10;
  const staff = sim.staffRequired(a); const cash = a.cash;
  assert.equal(sim.act(a, { type: 'research', id: 'platform' }), false, 'not on the market in 2012');
  assert.equal(sim.act(a, { type: 'research', id: 'nonsense' }), false);
  assert.equal(sim.act(a, { type: 'research', id: 'metering' }), true);
  assert.equal(a.cash, cash - D.RESEARCH.metering.cost); assert.equal(a.ledger[2012].research, -D.RESEARCH.metering.cost);
  assert.equal(sim.act(a, { type: 'research', id: 'metering' }), false, 'already under way');
  assert.equal(sim.has(a, 'metering'), false);
  while (sim.hour < D.RESEARCH.metering.months * 730 + 48) sim.step();
  assert.equal(sim.has(a, 'metering'), true); assert.equal(a.research.active, undefined);
  until(sim, 2014);
  assert.equal(sim.act(a, { type: 'research', id: 'platform' }), true);
  assert.equal(sim.act(a, { type: 'research', id: 'forecasting' }), false, 'one project at a time');
  until(sim, 2015);
  assert.equal(sim.has(a, 'platform'), true); assert.ok(sim.staffRequired(a) < staff, 'the platform lets fewer people run the same portfolio');
});
test('research has requirements, and technology becomes standard for free', () => {
  const sim = bare('a'); const a = sim.company('a'); until(sim, 2014);
  assert.equal(sim.act(a, { type: 'research', id: 'platform' }), false, 'needs metering first');
  assert.equal(sim.researchView(a).find((r) => r.id === 'platform')!.state, 'needs');
  assert.ok(D.researchCost('metering', 2014) < D.RESEARCH.metering.cost, 'older technology is cheaper');
  until(sim, D.standardFrom('metering'));
  assert.equal(sim.has(a, 'metering'), true); assert.equal(D.researchCost('metering', sim.year), 0);
  assert.equal(sim.researchView(a).find((r) => r.id === 'metering')!.state, 'standard');
  assert.equal(sim.act(a, { type: 'research', id: 'metering' }), false, 'nothing left to buy');
  assert.equal(a.ledger[sim.year]?.research ?? 0, 0);
});
test('loads need prequalification research for the fast reserve, batteries do not', () => {
  const sim = bare('a', 'b'); const a = sim.company('a'); const b = sim.company('b'); until(sim, 2017);
  for (const c of [a, b]) { c.holdings.T04.freezer = 5; c.holdings.T04.battery = 1; }
  b.research.done.push('metering', 'platform', 'fastPrequal');
  assert.equal(sim.act(a, { type: 'assign', town: 'T04', asset: 'freezer', product: 'fast' }), false);
  assert.equal(sim.estimateByProduct('T04', 'freezer', a).fast, null);
  assert.equal(sim.act(a, { type: 'assign', town: 'T04', asset: 'battery', product: 'fast' }), true);
  assert.equal(sim.act(b, { type: 'assign', town: 'T04', asset: 'freezer', product: 'fast' }), true);
  until(sim, 2018);
  assert.ok(b.perf.T04.freezer.lastYear > a.perf.T04.freezer.lastYear);
  assert.ok(a.ledger[2017].fast > 0, 'the battery earns in the fast reserve');
  until(sim, D.standardFrom('fastPrequal'));
  assert.equal(sim.act(a, { type: 'assign', town: 'T04', asset: 'freezer', product: 'fast' }), true, 'standard for everyone by then');
});

test('a customer that gives notice can be kept with a bonus, let go, or leaves when ignored', () => {
  const sim = newGame(5); const me = sim.company('player');
  me.holdings.T05.freezer = 3;
  const notice = (id: number) => me.negotiations.push({ id, town: 'T05', asset: 'freezer', rival: 'fjordflex', reason: 'offer', calledHours: 0, deadlineHour: sim.hour + 730 });
  notice(1); notice(2); notice(3);
  const cash = me.cash;
  assert.equal(sim.act(me, { type: 'negotiate', id: 1, choice: 'bonus' }), true);
  assert.equal(me.holdings.T05.freezer, 3); assert.ok(me.cash < cash, 'the bonus costs money');
  assert.equal(sim.act(me, { type: 'negotiate', id: 2, choice: 'release' }), true);
  assert.equal(me.holdings.T05.freezer, 2);
  assert.equal(sim.act(me, { type: 'negotiate', id: 99, choice: 'bonus' }), false);
  for (let i = 0; i < 800; i++) sim.step();
  assert.ok(me.holdings.T05.freezer <= 1, 'the ignored notice ran out and the customer left');
  assert.equal(me.negotiations.filter((n) => n.id === 3).length, 0);
});

test('poaching takes a customer from a rival or loses part of the offer', () => {
  const sim = newGame(6); const me = sim.company('player'); const rival = sim.company('fjordflex');
  for (let i = 0; i < 8760 + 48; i++) sim.step(); // Fjordflex starts in 2013
  rival.holdings.T05.freezer = 6; me.staff = 10;
  assert.equal(sim.act(me, { type: 'poach', from: 'voltbjorn', town: 'T05', asset: 'freezer' }), false, 'that rival is not in business yet');
  let won = 0, lostOffers = 0;
  for (let k = 0; k < 6; k++) { const before = rival.holdings.T05.freezer; const cash = me.cash; assert.equal(sim.act(me, { type: 'poach', from: 'fjordflex', town: 'T05', asset: 'freezer' }), true); if (rival.holdings.T05.freezer < before) won++; else { lostOffers++; assert.ok(me.cash < cash && cash - me.cash < 60_000 * 1.5); } }
  assert.equal(won + lostOffers, 6); assert.ok(won >= 1 && won <= 6);
  assert.equal(sim.pending(me, 'freezer', 'T05'), won);
  for (let i = 0; i < 800; i++) sim.step();
  assert.ok(me.holdings.T05.freezer >= won - 1, 'poached customers are operating after the switch');
});

// ---------- operations ----------
function opsGame(seed = 5): { sim: Simulation; me: Simulation['companies'][number] } {
  const sim = new Simulation({ seed, companies: [{ id: 'player', name: 'You' }, { id: 'r', name: 'Rival', bot: () => [] }] });
  const me = sim.companies[0];
  me.holdings.T05.freezer = 4; me.holdings.T05.industry = 1; me.holdings.T04.battery = D.MODULES_PER_MW;
  sim.step();
  return { sim, me };
}
test('operations: a fault takes sites out of service and a technician brings them back fast', () => {
  const { sim, me } = opsGame();
  const before = sim.sites(me); const inc = sim.raise(me, 'fault')!;
  assert.ok(inc && inc.count! > 0);
  assert.equal(sim.sites(me), before - (inc.asset === 'battery' ? inc.count! / D.MODULES_PER_MW : inc.count!), 'a battery counts as one site, whatever its modules');
  const cash = me.cash;
  assert.ok(sim.act(me, { type: 'respond', id: inc.id, choice: 'fix' }));
  assert.ok(me.cash < cash); assert.equal(me.incidents.length, 0);
  me.ops.last.fault = 1e9; me.ops.last.cold = 1e9; me.ops.last.request = 1e9; // no new incidents while we wait
  for (let i = 0; i < 24 * 9; i++) sim.step();
  assert.equal(me.holdings[inc.town!][inc.asset!] + 0, inc.asset === 'battery' ? D.MODULES_PER_MW : inc.asset === 'freezer' ? 4 : 1);
});
test('operations: an unanswered incident takes the cautious default at the deadline', () => {
  const { sim, me } = opsGame();
  const inc = sim.raise(me, 'fault')!; const cash = me.cash;
  me.ops.last.cold = 1e9; me.ops.last.request = 1e9;
  for (let i = 0; i < 24 * 5; i++) sim.step();
  assert.equal(me.incidents.filter((i) => i.id === inc.id).length, 0);
  assert.ok(me.pipeline.some((p) => p.repair), 'still waiting for the service round');
  assert.ok(me.cash <= cash, 'no technician was paid for, only running costs');
});
test('operations: accepting a grid request pays and builds goodwill', () => {
  const { sim, me } = opsGame();
  const inc = sim.raise(me, 'request', 'T05')!; const cash = me.cash;
  assert.ok(inc.pay! > 0);
  assert.ok(sim.act(me, { type: 'respond', id: inc.id, choice: 'accept' }));
  assert.equal(me.cash, cash + inc.pay!);
  assert.ok(me.ops.goodwill.T05 > 0);
  assert.equal(sim.act(me, { type: 'respond', id: inc.id, choice: 'accept' }), false, 'cannot answer twice');
});
test('operations: standby costs money and sets the window; scripted companies get no incidents', () => {
  const { sim, me } = opsGame();
  const inc = sim.raise(me, 'cold', 'T05')!; const cash = me.cash;
  assert.ok(sim.act(me, { type: 'respond', id: inc.id, choice: 'ready' }));
  assert.ok(me.cash < cash); assert.ok(me.ops.readyUntil > sim.hour);
  const g = newGame(3, PLAYER_BOTS.careful.bot); for (let i = 0; i < 8760 * 3; i++) g.step();
  assert.equal(g.companies.every((c) => c.incidents.length === 0), true);
  assert.equal(g.events.some((e) => e.kind === 'ops'), false);
});
test('operations: a hand-run company meets a few incidents a year, not a flood', () => {
  const { sim, me } = opsGame(9);
  let n = 0; const seen = new Set<number>();
  for (let i = 0; i < 8760 * 6; i++) { sim.step(); me.cash = 5e6; for (const x of me.incidents) if (!seen.has(x.id)) { seen.add(x.id); n++; } if (sim.sites(me) < 3) me.holdings.T05.freezer = 4; }
  assert.ok(n >= 6 && n <= 30, `incidents in six years: ${n}`);
});

test('market autopilot: needs the research, then moves a misplaced group at the month start', () => {
  const sim = new Simulation({ seed: 4, companies: [{ id: 'player', name: 'You' }] }); const me = sim.companies[0];
  sim.step();
  assert.equal(sim.act(me, { type: 'autoAssign', on: true }), false, 'not researched yet');
  me.research.done.push('optimizer'); me.holdings.T05.industry = 2; me.assign.T05.industry = 'tariff';
  const best = sim.bestProduct(me, 'T05', 'industry');
  const worse = D.PRODUCTS.find((p) => p !== best && sim.canServe(me, 'industry', p));
  if (worse) me.assign.T05.industry = worse;
  assert.ok(sim.act(me, { type: 'autoAssign', on: true }));
  me.ops.last.fault = 1e9; me.ops.last.cold = 1e9; me.ops.last.request = 1e9;
  for (let i = 0; i < 24 * 62; i++) sim.step();
  assert.equal(me.assign.T05.industry, sim.bestProduct(me, 'T05', 'industry'));
  assert.ok(sim.act(me, { type: 'autoAssign', on: false })); assert.equal(me.autoAssign, false);
});

test('operations: every fault type fits its texts and comes with a faster paid way out', () => {
  for (const f of D.FAULTS) {
    assert.ok(f.fixDays < f.waitDays, f.key); assert.ok(f.cost > 0 && f.assets.length > 0, f.key);
    assert.ok(f.text.includes('{mw}') && f.title.length > 5, f.key);
  }
  const seen = new Set<string>();
  for (let seed = 1; seed <= 40; seed++) {
    const sim = new Simulation({ seed, companies: [{ id: 'player', name: 'You' }] }); const me = sim.companies[0];
    for (let i = 0; i < 8760 * 7; i += 8760) sim.hour = i; sim.step(); // 2018, so every type can occur
    me.holdings.T05.freezer = 4; me.holdings.T05.industry = 2; me.holdings.T04.battery = D.MODULES_PER_MW; me.holdings.T06.heatpump = 3; me.holdings.T06.ev = 2;
    const inc = sim.raise(me, 'fault')!; seen.add(inc.fault!);
    assert.ok(!/[{}]/.test(inc.title + inc.text), inc.text);
  }
  assert.ok(seen.size >= 7, `fault types seen: ${[...seen].join(', ')}`);
});

// ---------- winter tender: incumbent and single-supplier cap ----------
test('winter tender: the reserve plants take what companies bid above them', () => {
  const sim = bare('a', 'b'); const a = sim.company('a'); const b = sim.company('b'); sim.step();
  a.holdings.T04.industry = 1; a.assign.T04.industry = 'winter'; b.holdings.T05.industry = 1; b.assign.T05.industry = 'winter';
  sim.act(a, { type: 'bid', market: 'winter', key: 'FM4', level: 1 }); sim.act(b, { type: 'bid', market: 'winter', key: 'FM4', level: 0.5 });
  until(sim, 2012, 10); sim.step();
  const t = sim.tenders.find((x) => x.market === 'winter' && x.key === 'FM4')!; const need = D.WINTER_RESERVE.mwBoughtByZone.FM4;
  const inc = t.offers.find((o) => o.company === 'incumbent')!; const I = D.WINTER_RESERVE.incumbent;
  assert.ok(inc && inc.bid >= I.min && inc.bid <= I.max && inc.bid === sim.incumbentBid.FM4);
  assert.equal(inc.offeredMw, need); assert.equal(inc.wonMw, need - 5, 'everything the cheap company could not cover');
  assert.equal(sim.winterAlloc.FM4.b, 5); assert.equal(sim.winterAlloc.FM4.a ?? 0, 0, 'a bid above the reserve plants wins nothing');
  assert.equal(sim.winterAlloc.FM4.incumbent, undefined, 'the incumbent is not a company and is paid nothing here');
  until(sim, 2013, 3); assert.equal((a.ledger[2012]?.winter ?? 0) + (a.ledger[2013]?.winter ?? 0), 0);
});
test('winter tender: no company wins more than its capped share, however much it holds', () => {
  const sim = bare('a'); const a = sim.company('a'); sim.step();
  a.holdings.T04.industry = 6; a.assign.T04.industry = 'winter';
  sim.act(a, { type: 'bid', market: 'winter', key: 'FM4', level: 0.4 });
  until(sim, 2012, 10); sim.step();
  const W = D.WINTER_RESERVE; const cap = W.maxShare * W.mwBoughtByZone.FM4;
  assert.ok(Math.abs(sim.winterAlloc.FM4.a - cap) < 1e-9, `won ${sim.winterAlloc.FM4.a}`);
  const t = sim.tenders.find((x) => x.market === 'winter' && x.key === 'FM4')!;
  assert.ok(Math.abs(t.offers.find((o) => o.company === 'a')!.cappedMw! - (30 - cap)) < 1e-9);
  assert.ok(Math.abs(t.offers.find((o) => o.company === 'incumbent')!.wonMw - (W.mwBoughtByZone.FM4 - cap)) < 1e-9);
  // And the estimate tells a company that more industry beyond the cap earns no winter income.
  const more = sim.estimateByProduct('T05', 'industry', a).winter!; const fresh = sim.estimateByProduct('T05', 'industry').winter!;
  assert.ok(more < fresh);
});

// ---------- harder operations ----------
test('operations: the quick fix is priced against what waiting would lose', () => {
  for (let seed = 1; seed <= 12; seed++) {
    const sim = new Simulation({ seed, companies: [{ id: 'player', name: 'You' }] }); const me = sim.companies[0]; sim.step();
    me.holdings.T05.industry = 3;
    // Priced on what each site earned before the fault took some of them out (the rest of the group may earn more per site afterwards).
    const each = sim.estimateYearly('T05', 'industry', me);
    const inc = sim.raise(me, 'fault', 'T05', 'link')!; assert.equal(inc.fault, 'link');
    const F = D.FAULTS.find((f) => f.key === 'link')!; const loss = (each * inc.count! * F.waitDays) / 365;
    const cost = inc.options.find((o) => o.key === 'fix')!.cost!; const [lo, hi] = D.OPS.fault.fixShareOfLoss;
    assert.ok(cost >= Math.floor((loss * lo) / 1000) * 1000 && cost <= Math.ceil((loss * hi) / 1000) * 1000 + F.cost * 2, `fix ${cost} for a loss of ${loss}`);
    assert.ok(/income is lost/.test(inc.options[0].detail));
  }
  // More megawatts at stake cost more to rescue: the same fault on a freezer group is far cheaper than on industry.
  const avg = (asset: 'industry' | 'freezer') => { let t = 0; for (let seed = 1; seed <= 10; seed++) { const sim = new Simulation({ seed, companies: [{ id: 'player', name: 'You' }] }); const me = sim.companies[0]; sim.step(); me.holdings.T05[asset] = 2; t += sim.raise(me, 'fault', 'T05', 'staff')!.options.find((o) => o.key === 'fix')!.cost!; } return t / 10; };
  assert.ok(avg('industry') > 2 * avg('freezer'));
});
test('operations: every dilemma option hurts, none is free, and the default can always be taken', () => {
  assert.ok(D.DILEMMAS.length >= 6);
  for (const S of D.DILEMMAS) {
    assert.ok(S.options.length >= 2 && S.options.length <= 3, S.key);
    assert.equal(S.options[0].effect.costMonths, undefined, `${S.key}: the default must not need money up front`);
    for (const o of S.options) for (const luck of [0, 1]) {
      const sim = new Simulation({ seed: 21, companies: [{ id: 'player', name: 'You', cash: 3_000_000 }, { id: 'r', name: 'Rival', bot: () => [] }] }); const me = sim.companies[0];
      me.holdings.T05.industry = 2; me.holdings.T05.freezer = 4; me.holdings.T06.heatpump = 3; me.holdings.T04.battery = 1; me.staff = 3; sim.step();
      const inc = sim.raise(me, 'dilemma', undefined, S.key)!; assert.equal(inc.dilemma, S.key);
      assert.ok(!/[{}]/.test(inc.title + inc.text + inc.options.map((x) => x.detail).join('')), inc.text);
      // Force the gamble both ways.
      (sim.rng as unknown as { chance: (p: number) => boolean }).chance = () => luck === 1;
      const before = { cash: me.cash, sites: sim.sites(me), staff: me.staff, out: me.pipeline.length };
      assert.ok(sim.act(me, { type: 'respond', id: inc.id, choice: o.key }), `${S.key}/${o.key}`);
      const worse = me.cash < before.cash || sim.sites(me) < before.sites || me.staff < before.staff || me.pipeline.length > before.out;
      const gamble = !!o.effect.chance && Object.keys(o.effect.chance.lucky).length === 0;
      if (luck === 0 || !gamble) assert.ok(worse, `${S.key}/${o.key} must cost something`);
      const opt = inc.options.find((x) => x.key === o.key)!; if (o.effect.costMonths) assert.ok(opt.cost! >= o.effect.floor!, `${S.key}/${o.key} has a real price`);
    }
  }
});
test('operations: dilemmas reach a hand-run company about once a year and never a scripted one', () => {
  const { sim, me } = opsGame(13); let n = 0; const seen = new Set<number>();
  for (let i = 0; i < 8760 * 6; i++) { sim.step(); me.cash = 5e6; if (sim.sites(me) < 6) { me.holdings.T05.freezer = 4; me.holdings.T05.industry = 2; } for (const x of me.incidents) if (x.kind === 'dilemma' && !seen.has(x.id)) { seen.add(x.id); n++; } }
  assert.ok(n >= 3 && n <= 8, `dilemmas in six years: ${n}`);
  const g = game(3, 'careful'); assert.equal(g.events.some((e) => e.kind === 'ops'), false); assert.equal(g.companies.every((c) => c.incidents.length === 0), true);
});

// ---------- takeovers ----------
test('takeover: a distressed rival sells at asset value and its assets move to the buyer', () => {
  const sim = bare('a', 'b'); const [a, b] = sim.companies; sim.step();
  b.holdings.T04.freezer = 5; b.holdings.T08.battery = 1; b.cash = 300_000;
  assert.equal(sim.distressed(b), true);
  const price = sim.takeoverPrice(b); const cash = a.cash; const mw = sim.totalMw(b);
  assert.ok(sim.act(a, { type: 'takeover', target: 'b' }));
  assert.equal(a.cash, cash - price + 300_000);
  assert.equal(a.holdings.T04.freezer, 5); assert.equal(a.holdings.T08.battery, 1); assert.equal(sim.totalMw(b), 0); assert.ok(mw > 0);
  assert.equal(sim.active(b), false); assert.equal(b.acquiredBy, a.name); assert.deepEqual(a.stats.takeovers, [b.name]);
  assert.equal(sim.act(a, { type: 'takeover', target: 'b' }), false, 'already bought');
});
test('takeover: a healthy rival costs a hostile premium, and an unaffordable bid is refused', () => {
  const sim = bare('a', 'b'); const [a, b] = sim.companies; sim.step();
  b.holdings.T04.industry = 4;
  b.cash = 300_000; const cheap = sim.takeoverPrice(b);
  b.cash = 6_000_000; const dear = sim.takeoverPrice(b);
  assert.ok(dear - 6_000_000 > 2 * (cheap - 300_000), `${dear} vs ${cheap}`);
  a.cash = 0; assert.equal(sim.act(a, { type: 'takeover', target: 'b' }), false);
});
test('takeover: a hand-run company deep in credit gets a bid; selling ends its run, selling a town buys time', () => {
  const mk = () => { const sim = new Simulation({ seed: 6, companies: [{ id: 'player', name: 'You' }, { id: 'r', name: 'Rival', bot: () => [], cash: 30_000_000 }] }); const me = sim.companies[0]; me.ops.last = { cold: 1e9, fault: 1e9, request: 1e9, dilemma: 1e9, bid: -1e9, raise: 1e9, chance: 1e9, qual: 1e9 }; me.holdings.T05.freezer = 4; me.holdings.T04.industry = 2; me.cash = -D.FINANCE.creditLimit * 0.8; for (let i = 0; i < 24 * 40 && !me.incidents.length; i++) sim.step(); return { sim, me }; };
  { const { sim, me } = mk(); const inc = me.incidents.find((i) => i.kind === 'bid')!; assert.ok(inc, 'a bid arrives');
    assert.ok(sim.act(me, { type: 'respond', id: inc.id, choice: 'sell' }));
    assert.equal(me.acquiredBy, 'Rival'); assert.equal(sim.sites(me), 0); assert.equal(sim.active(me), false); assert.ok(sim.sites(sim.companies[1]) >= 6); }
  { const { sim, me } = mk(); const inc = me.incidents.find((i) => i.kind === 'bid')!; const cash = me.cash; const sites = sim.sites(me);
    assert.ok(sim.act(me, { type: 'respond', id: inc.id, choice: 'part' }));
    assert.ok(me.cash > cash); assert.ok(sim.sites(me) < sites && sim.sites(me) > 0); assert.equal(me.acquiredBy, undefined); }
});

// ---------- reforms and lobbying ----------
test('reforms: each game draws its own dates within a year of the plan, and only the nearest year is public', () => {
  const years = new Set<number>();
  for (let seed = 1; seed <= 12; seed++) {
    const r = newGame(seed).reformList();
    for (const x of r) { assert.equal(x.opened, false); assert.ok(Math.abs(x.expectedYear - D.REFORMS[x.id].baseYear) <= 1, `${x.id} seed ${seed}: ${x.expectedYear}`); }
    years.add(r[0].expectedYear * 10_000 + r[1].expectedYear);
  }
  assert.ok(years.size >= 3, 'seeds give different expectations');
  // A simulation built without the game setup keeps the plan exactly.
  assert.deepEqual(bare('a').reformList().map((x) => x.expectedYear), [2017, 2019, 2022]);
});
for (const seed of [1, 2, 3]) test(`seed ${seed}: both reforms open within two years of the plan, and the markets follow them`, () => {
  const sim = game(seed, 'careful');
  for (const r of sim.reformList()) {
    assert.ok(r.opened && r.openedAt, `${r.id} opened`); const [y, m] = r.openedAt!.split('-').map(Number); const off = y * 12 + m - 1 - D.REFORMS[r.id].baseYear * 12;
    assert.ok(Math.abs(off) <= D.LOBBY.maxShiftMonths, `${r.id} opened ${r.openedAt}`);
  }
  const fast = Number(sim.reformList()[0].openedAt!.slice(0, 4));
  assert.equal(sim.stats.filter((s) => s.year < fast).reduce((n, s) => n + s.fastKrPerMwYear, 0), 0, 'no fast reserve income before it opens');
  assert.ok(sim.stats.find((s) => s.year === fast + 1)!.fastKrPerMwYear > 0);
});
test('lobbying: moves a reform, costs more each time, stops at two years from the plan and at the opening', () => {
  const sim = bare('a', 'b'); const [a, b] = sim.companies; sim.step();
  const cash = a.cash; assert.equal(sim.lobbyCost(a), D.LOBBY.firstCost);
  assert.ok(sim.act(a, { type: 'lobby', reform: 'local', direction: 'slower' }));
  assert.equal(a.cash, cash - D.LOBBY.firstCost); assert.equal(sim.lobbyCost(a), D.LOBBY.firstCost + D.LOBBY.costStep); assert.equal(sim.lobbyCost(b), D.LOBBY.firstCost, 'the price rises per company');
  assert.ok(sim.act(a, { type: 'lobby', reform: 'local', direction: 'slower' }));
  assert.ok(sim.expectedYear('local') >= 2019 && sim.expectedYear('local') <= 2021); assert.equal(a.ledger[2012].lobbying, -(2 * D.LOBBY.firstCost + D.LOBBY.costStep));
  assert.ok(sim.events.some((e) => /You lobby for a later start of local flexibility markets/.test(e.text)));
  // Enough pushes hit the limit: two years before the plan, never more.
  for (let k = 0; k < 9; k++) assert.ok(sim.act(b, { type: 'lobby', reform: 'fast', direction: 'faster' }));
  assert.equal(sim.expectedYear('fast'), 2015);
  until(sim, 2014, 11); assert.equal(sim.reformOpen('fast'), false); assert.equal(sim.canServe(a, 'battery', 'fast'), false);
  until(sim, 2015, 0); sim.step(); assert.equal(sim.reformOpen('fast'), true); assert.equal(sim.reformList()[0].openedAt, '2015-01'); assert.equal(sim.canServe(a, 'battery', 'fast'), true);
  const c2 = b.cash; assert.equal(sim.act(b, { type: 'lobby', reform: 'fast', direction: 'slower' }), false, 'an opened reform cannot be moved'); assert.equal(b.cash, c2);
  b.cash = -sim.creditLimit(b); assert.equal(sim.act(b, { type: 'lobby', reform: 'local', direction: 'faster' }), false, 'no credit, no lobbying');
  until(sim, 2021, 1); assert.equal(sim.reformOpen('local'), true, 'two pushes cannot delay it past 2020');
});
test('lobbying: rivals do it too, and say so', () => {
  const said = [1, 2, 3].flatMap((seed) => game(seed, 'careful').events.filter((e) => /lobbies for/.test(e.text)).map((e) => e.text));
  assert.ok(said.some((t) => /^Voltbjörn lobbies for an earlier start of the frequency reserve/.test(t)), said.join(' | '));
});

// ---------- third rival and company value ----------
test('Kilowatt & Söner: starts in 2014, trades, survives, and is a different company from Fjordflex', () => {
  for (const seed of [1, 2, 3]) {
    const sim = game(seed, 'careful'); const k = sim.company('kilowatt'); const f = sim.company('fjordflex');
    assert.equal(k.startYear, 2014); assert.equal(k.ledger[2013], undefined, 'not in business before 2014');
    assert.equal(k.bankrupt, false); assert.ok(sim.sites(k) >= 10, `sites ${sim.sites(k)}`);
    const income = Object.values(k.ledger).reduce((n, l) => n + l.winter + l.tariff + l.fast + l.local + l.arbitrage, 0); assert.ok(income > 3_000_000, `income ${income}`);
    // The discounter lives on small sites and half wages; Fjordflex on industrial plants.
    assert.ok(sim.count(k, 'industry') < sim.count(f, 'industry')); assert.ok(k.wageFactor < f.wageFactor); assert.ok(k.aggression > f.aggression);
    for (const t of sim.tenders) { const kb = t.offers.find((o) => o.name === k.name)?.bid; const fb = t.offers.find((o) => o.name === f.name)?.bid; if (kb !== undefined && fb !== undefined) assert.ok(kb <= fb, `${t.name}: Kilowatt ${kb}, Fjordflex ${fb}`); }
  }
});
test('company value: cash plus what the assets would fetch, for every company', () => {
  const sim = bare('a', 'b', 'c'); const [a, b, c] = sim.companies; sim.step();
  a.cash = 5_000_000; b.cash = 6_000_000; c.cash = 1_000_000; a.holdings.T04.industry = 5; a.holdings.T04.battery = D.MODULES_PER_MW;
  assert.equal(sim.companyValue(a), a.cash + sim.assetValue(a)); assert.equal(sim.companyValue(b), b.cash);
  assert.equal(sim.assetValue(a), 5 * D.ASSETS.industry.recruitCost * D.TAKEOVER.siteValueShare + D.batteryResale(sim.year));
  const ranked = [...sim.companies].sort((x, y) => sim.companyValue(y) - sim.companyValue(x)).map((x) => x.id);
  assert.deepEqual(ranked, ['a', 'b', 'c'], 'assets outrank a slightly fuller till');
});
test('a rival that courts a hand-run company is not always the same one', () => {
  const sim = new Simulation({ seed: 4, companies: [{ id: 'player', name: 'You', cash: 50_000_000 }, { id: 'r1', name: 'R1', bot: () => [] }, { id: 'r2', name: 'R2', bot: () => [], cash: 1_000_000 }, { id: 'r3', name: 'R3', bot: () => [], aggression: 2.5 }] });
  const me = sim.companies[0]; me.ops.last = { cold: 1e9, fault: 1e9, request: 1e9, dilemma: 1e9, bid: 1e9, raise: 1e9, chance: 1e9, qual: 1e9 }; me.staff = 12;
  for (const t of D.TOWNS) me.holdings[t.id].freezer = 6;
  const seen = new Set<string>(); let y = 0;
  while (sim.year < 2016) { sim.step(); for (const n of me.negotiations) seen.add(n.rival); if (sim.year !== y) { y = sim.year; for (const t of D.TOWNS) me.holdings[t.id].freezer = 6; } }
  assert.ok(seen.size >= 2, [...seen].join(','));
});

// ---------- bank credit ----------
test('bank credit: reviewed each January against the assets, and interest climbs with the share in use', () => {
  const sim = bare('a', 'b'); const [a, b] = sim.companies; sim.step();
  assert.equal(sim.creditLimit(a), D.FINANCE.creditLimit, 'a new company gets the base credit');
  a.holdings.T04.battery = 3; a.holdings.T04.industry = 2;
  assert.equal(sim.creditLimit(a), D.FINANCE.creditLimit, 'nothing changes before the review'); assert.ok(sim.ratedCredit(a) > D.FINANCE.creditLimit);
  until(sim, 2013, 0); sim.step();
  const expected = D.FINANCE.creditLimit + D.FINANCE.creditAssetShare * sim.assetValue(a);
  assert.ok(Math.abs(sim.creditLimit(a) - expected) <= 50_000, `${sim.creditLimit(a)} vs ${expected}`); assert.equal(sim.creditLimit(b), D.FINANCE.creditLimit);
  // A purchase the base credit would refuse goes through on the higher limit.
  a.cash = -D.FINANCE.creditLimit; b.cash = -D.FINANCE.creditLimit;
  assert.equal(sim.act(a, { type: 'recruit', town: 'T05', asset: 'freezer', count: 1 }), true); assert.equal(sim.act(b, { type: 'recruit', town: 'T05', asset: 'freezer', count: 1 }), false);
  // Interest: the base rate on the first krona, more the deeper in.
  a.cash = 1; assert.equal(sim.interestRate(a), D.FINANCE.interestBase);
  a.cash = -0.2 * sim.creditLimit(a); const low = sim.interestRate(a); a.cash = -0.9 * sim.creditLimit(a); const high = sim.interestRate(a);
  assert.ok(low > D.FINANCE.interestBase && high > low + 0.02 && high <= D.FINANCE.interestBase + D.FINANCE.interestSlope * 1.2, `${low} ${high}`);
  const paid = (c: typeof a) => { c.ledger[sim.year].interest = 0; const m = sim.month; while (sim.month === m) sim.step(); return -c.ledger[2013].interest; };
  a.holdings.T04.battery = 0; a.holdings.T04.industry = 0; a.pipeline = []; a.cash = -1_000_000; b.cash = -4_500_000; b.pipeline = [];
  const pa = paid(a) / 1_000_000; b.ledger[2013].interest = 0; b.cash = -4_500_000; const pb = paid(b) / 4_500_000;
  assert.ok(pb > pa * 1.3, `per krona borrowed: ${pa} light, ${pb} heavy`);
  // The limit falls again when the assets are gone.
  until(sim, 2014, 0); sim.step(); assert.equal(sim.creditLimit(a), D.FINANCE.creditLimit);
});

// ---------- baselines and clawbacks ----------
test('clawback: without agreed baselines a season in the winter reserve may be disputed; with them, never', () => {
  const sim = bare('a', 'b'); const [a, b] = sim.companies; sim.step();
  b.research.done.push('forecasting');
  for (const c of [a, b]) { c.staff = 6; c.holdings[c === a ? 'T04' : 'T05'].industry = 1; c.assign[c === a ? 'T04' : 'T05'].industry = 'winter'; c.bids.winter.FM3 = 0.4; c.bids.winter.FM4 = 0.4; }
  // Keep the one plant each: this test is about the settlement, not about customers moving.
  const keep = (toYear: number) => { while (sim.year < toYear || sim.month < 6) { sim.step(); if (sim.hourOfDay === 0) { a.holdings.T04.industry = 1; b.holdings.T05.industry = 1; a.negotiations = []; b.negotiations = []; a.pipeline = []; b.pipeline = []; } } };
  keep(2019);
  const winter = (c: typeof a) => Object.values(c.ledger).reduce((n, l) => n + l.winter, 0);
  assert.ok(winter(a) > 1_000_000 && winter(b) > 1_000_000, 'both earn in the winter reserve');
  assert.ok(a.stats.clawbacks > 0, 'the company without baselines is clawed back at least once'); assert.equal(b.stats.clawbacks, 0);
  assert.ok(a.stats.clawbacks < 0.35 * winter(a), 'a share of the pay, not all of it');
  const told = sim.events.filter((e) => /claws back/.test(e.text));
  assert.ok(told.length > 0 && told.every((e) => /pay for the season: .+\. Agreed baselines would have settled it\./.test(e.text)), told[0]?.text);
  // Once baselines are standard equipment nobody is clawed back.
  const before = a.stats.clawbacks; keep(2023); assert.equal(a.stats.clawbacks, before);
});
test('baseline research: on the list from 2015, needs metering, and makes a delivery audit mild', () => {
  const R = D.RESEARCH.forecasting; assert.equal(R.availableFrom, 2015); assert.deepEqual(R.requires, ['metering']);
  const mk = (withBaseline: boolean) => { const sim = bare('a'); const a = sim.companies[0]; sim.step(); a.holdings.T05.freezer = 8; if (withBaseline) a.research.done.push('forecasting'); until(sim, 2013, 0); return { sim, a, inc: sim.raise(a, 'dilemma', undefined, 'audit')! }; };
  const hard = mk(false); const soft = mk(true);
  const cost = (x: typeof hard) => x.inc.options.find((o) => o.key === 'pay')!.cost!;
  assert.ok(cost(soft) < 0.5 * cost(hard), `${cost(soft)} vs ${cost(hard)}`); assert.ok(/agreed baselines/.test(soft.inc.text) && !/agreed baselines/.test(hard.inc.text));
  const cash = soft.a.cash; assert.ok(soft.sim.act(soft.a, { type: 'respond', id: soft.inc.id, choice: 'pay' })); assert.equal(cash - soft.a.cash, cost(soft), 'the mild price is the one charged');
});

// ---------- conditional agreements (villkorade avtal) ----------
test('conditional agreements: closed before the reform, then a fixed fee only where the grid is strained', () => {
  const sim = bare('a'); const a = sim.company('a'); sim.step();
  a.holdings.T05.industry = 1; a.holdings.T10.industry = 1;
  assert.equal(sim.act(a, { type: 'assign', town: 'T05', asset: 'industry', product: 'conditional' }), false, 'not before the reform');
  until(sim, 2022, 1);
  sim.town('T05').stress = 1; sim.town('T10').stress = 0.5;
  assert.equal(sim.act(a, { type: 'assign', town: 'T10', asset: 'industry', product: 'conditional' }), false, 'not where the transformer has room');
  assert.equal(sim.act(a, { type: 'assign', town: 'T05', asset: 'industry', product: 'conditional' }), true);
  assert.equal(sim.act(a, { type: 'assign', town: 'T05', asset: 'battery', product: 'conditional' }), false, 'loads only');
  const perSiteYear = D.ASSETS.industry.mw * D.ASSETS.industry.share * D.CONDITIONAL.krPerMwYear;
  assert.equal(sim.estimateByProduct('T10', 'industry', a).conditional, null);
  assert.ok(Math.abs(sim.estimateByProduct('T05', 'industry', a).conditional! - (perSiteYear - D.SERVICE_COST.industry)) < 1);
  a.assign.T05.industry = 'conditional'; until(sim, 2022, 6);
  const got = a.ledger[2022].conditional; assert.ok(got >= 3 * perSiteYear / 12 - 1, `fee paid monthly: ${got}`);
  assert.ok(Math.abs(got / (perSiteYear / 12) - Math.round(got / (perSiteYear / 12))) < 1e-6, 'a whole number of monthly fees');
});
test('conditional agreements shrink the local tender, or replace it', () => {
  const need = (sites: number) => {
    const sim = bare('a'); const a = sim.company('a'); until(sim, 2022, 9);
    const t = sim.town('T05'); t.stress = 1; t.seasonMaxLoading = 1.05; a.holdings.T05.industry = sites; a.assign.T05.industry = 'conditional';
    for (const o of sim.towns) if (o !== t) o.seasonMaxLoading = 0;
    sim.step(); return { need: t.needMw, announced: !!t.announced, raw: (1.05 - D.LOCAL_MARKET.openAboveLoading) * t.limitMw * 1.2 };
  };
  const none = need(0); assert.equal(none.announced, true); assert.ok(Math.abs(none.need - none.raw) < 1e-6);
  const one = need(1); assert.ok(Math.abs(one.need - (one.raw - D.CONDITIONAL.relief * D.ASSETS.industry.mw)) < 1e-6, `${one.need}`);
  const many = need(4); assert.equal(many.need, 0); assert.equal(many.announced, false, 'no tender when conditional agreements cover the need');
});

// ---------- the team: specialists, hiring, payroll freeze, raises, openings ----------
const quiet = { cold: 1e9, fault: 1e9, request: 1e9, dilemma: 1e9, bid: 1e9, raise: 1e9, chance: 1e9, qual: 1e9 };
const sumLedger = (c: { ledger: Record<number, Record<string, number>> }, key: string) => Object.values(c.ledger).reduce((n, l) => n + (l[key] ?? 0), 0);
test('team: candidates are renewed every month for a company run by hand, never for a script', () => {
  const sim = new Simulation({ seed: 5, companies: [{ id: 'player', name: 'You' }, { id: 'r', name: 'Rival', bot: () => [] }] }); const [me, r] = sim.companies; me.ops.last = { ...quiet };
  until(sim, 2012, 1); sim.step();
  assert.equal(me.candidates.length, D.TEAM.candidates); assert.equal(new Set(me.candidates.map((x) => x.role)).size, D.TEAM.candidates, 'three different roles');
  const first = me.candidates.map((x) => x.id);
  until(sim, 2012, 2); sim.step();
  assert.ok(me.candidates.every((x) => !first.includes(x.id)), 'a new list the next month');
  assert.equal(r.candidates.length, 0); assert.equal(r.team.length, 0);
  for (const x of me.candidates) { assert.ok(x.salary > 300_000 && x.fee > 0); assert.ok(x.ops + x.signs + x.market + x.fees > 0, 'every candidate brings something'); }
});
test('team: hiring costs the fee and each role does what it says', () => {
  const sim = bare('a'); const a = sim.companies[0]; sim.step();
  const base = { ops: sim.opsCap(a), signs: sim.signCap(a), wages: sim.wageBill(a) };
  assert.equal(base.ops, D.FINANCE.founders); assert.equal(sim.marketBonus(a), 0); assert.equal(sim.feeFactor(a), 1);
  a.candidates = [sim.candidate('operator', 'junior', 'steady'), sim.candidate('sales', 'senior', 'steady'), sim.candidate('analyst', 'junior', 'steady'), sim.candidate('bizdev', 'senior', 'steady')];
  const cash = a.cash; const fees = a.candidates.reduce((n, x) => n + x.fee, 0); const pay = a.candidates.reduce((n, x) => n + x.salary, 0);
  for (const x of [...a.candidates]) assert.ok(sim.act(a, { type: 'hire', id: x.id }));
  assert.equal(a.candidates.length, 0); assert.equal(a.team.length, 4); assert.equal(sim.headcount(a), D.FINANCE.founders + 4);
  assert.ok(Math.abs(cash - a.cash - fees) < 1);
  assert.equal(sim.opsCap(a), base.ops + D.ROLES.operator.ops[0]);
  assert.equal(sim.signCap(a), base.signs + D.ROLES.sales.signs[1] + D.ROLES.bizdev.signs[1]);
  assert.ok(Math.abs(sim.marketBonus(a) - D.ROLES.analyst.market[0]) < 1e-9);
  assert.ok(Math.abs(sim.feeFactor(a) - (1 - D.ROLES.bizdev.fees[1])) < 1e-9);
  assert.ok(Math.abs(sim.wageBill(a) - base.wages - pay / 12) < 1);
  assert.equal(sim.act(a, { type: 'hire', id: 999 }), false);
  // Ceilings hold however many are hired.
  for (let i = 0; i < 8; i++) { sim.join(a, 'analyst', 'senior', 'ambitious'); sim.join(a, 'bizdev', 'senior', 'ambitious'); }
  assert.equal(sim.marketBonus(a), D.TEAM.maxMarket); assert.ok(Math.abs(sim.feeFactor(a) - (1 - D.TEAM.maxFees)) < 1e-9);
});
test('team: a business developer lowers the signing fee that is charged', () => {
  const sim = bare('a'); const a = sim.companies[0]; sim.step();
  let cash = a.cash; assert.ok(sim.act(a, { type: 'recruit', town: 'T05', asset: 'freezer', count: 1 }));
  assert.ok(Math.abs(cash - a.cash - D.ASSETS.freezer.recruitCost) < 1);
  const m = sim.join(a, 'bizdev', 'junior', 'steady'); cash = a.cash;
  assert.ok(sim.act(a, { type: 'recruit', town: 'T05', asset: 'freezer', count: 1 }));
  assert.ok(Math.abs(cash - a.cash - D.ASSETS.freezer.recruitCost * (1 - m.fees)) < 1);
  assert.ok(m.fees > 0.05);
});
test('team: a market expert lifts income from the winter reserve', () => {
  const run = (expert: boolean) => {
    const sim = bare('a'); const a = sim.companies[0]; a.holdings.T04.industry = 2; a.assign.T04.industry = 'winter'; a.bids.winter.FM3 = 0.4; a.bids.winter.FM4 = 0.4; a.staff = 4;
    if (expert) sim.join(a, 'analyst', 'senior', 'steady');
    until(sim, 2013, 4); return { winter: sumLedger(a, 'winter'), bonus: sim.marketBonus(a) };
  };
  const plain = run(false); const better = run(true);
  assert.ok(plain.winter > 0, 'the reserve pays something');
  assert.ok(Math.abs(better.winter / plain.winter - (1 + better.bonus)) < 0.001, `${better.winter} vs ${plain.winter}`);
});
test('team: letting a specialist go costs severance; founders cannot be dismissed this way', () => {
  const sim = bare('a'); const a = sim.companies[0]; sim.step();
  const m = sim.join(a, 'sales', 'senior'); const cash = a.cash;
  assert.ok(sim.act(a, { type: 'dismiss', id: m.id }));
  assert.equal(a.team.length, 0); assert.ok(Math.abs(cash - a.cash - (m.salary * D.TEAM.severanceMonths) / 12) < 1);
  assert.equal(sim.act(a, { type: 'dismiss', id: m.id }), false);
  assert.equal(a.staff, D.FINANCE.founders);
});
test('team: a headhunter finds three of one kind for a fee', () => {
  const sim = bare('a'); const a = sim.companies[0]; sim.step(); const cash = a.cash;
  assert.ok(sim.act(a, { type: 'headhunt', role: 'analyst' }));
  assert.equal(a.candidates.length, 3); assert.ok(a.candidates.every((x) => x.role === 'analyst'));
  assert.ok(a.candidates.some((x) => x.level === 'senior') && a.candidates.some((x) => x.level === 'junior'));
  assert.equal(cash - a.cash, D.TEAM.headhuntFee);
});
test('payroll freeze: only with negative cash; wages are owed, people may resign, and the debt falls due', () => {
  const sim = bare('a'); const a = sim.companies[0]; sim.step();
  assert.equal(sim.act(a, { type: 'freezePay', on: true }), false, 'not with money in the bank');
  a.cash = -1_000_000; for (let i = 0; i < 6; i++) sim.join(a, 'operator', 'junior', 'steady'); a.staff = 4;
  assert.ok(sim.act(a, { type: 'freezePay', on: true })); assert.equal(a.payFrozen, true);
  assert.equal(sim.act(a, { type: 'hire', id: 0 }), false);
  const wages = sim.wageBill(a); const staffBefore = sumLedger(a, 'staff');
  until(sim, 2012, 1); sim.step();
  assert.equal(a.frozenMonths, 1);
  // Nothing was paid except to those who walked out, and what is owed is the month's wages less their share.
  const paidOut = staffBefore - sumLedger(a, 'staff');
  assert.ok(Math.abs(a.backPay + paidOut - wages) < 1, `${a.backPay} + ${paidOut} vs ${wages}`);
  until(sim, 2012, 7); sim.step();
  assert.equal(a.payFrozen, false, 'after the limit the freeze ends'); assert.equal(a.backPay, 0);
  assert.ok(sim.headcount(a) < 10, 'six months without pay cost people');
  assert.ok(a.staff >= D.FINANCE.founders, 'founders stay');
  assert.ok(sim.events.some((e) => /resigns/.test(e.text)));
});
test('payroll freeze: lifting it pays what is owed', () => {
  const sim = bare('a'); const a = sim.companies[0]; sim.step(); a.cash = -500_000;
  assert.ok(sim.act(a, { type: 'freezePay', on: true }));
  until(sim, 2012, 2); sim.step();
  const owed = a.backPay; assert.ok(owed > 0); const cash = a.cash; const value = sim.companyValue(a);
  assert.ok(sim.act(a, { type: 'freezePay', on: false }));
  assert.ok(Math.abs(cash - a.cash - owed) < 1); assert.equal(a.backPay, 0); assert.equal(a.payFrozen, false);
  assert.ok(Math.abs(sim.companyValue(a) - value) < 1, 'back pay already counted against the value of the company');
});
test('raise request: granting lifts the salary, a bonus costs now, refusing can lose the employee', () => {
  const mk = (seed: number) => { const sim = new Simulation({ seed, companies: [{ id: 'player', name: 'You', cash: 10_000_000 }] }); const me = sim.companies[0]; me.ops.last = { ...quiet }; sim.step(); const m = sim.join(me, 'sales', 'junior', 'steady'); return { sim, me, m }; };
  { const { sim, me, m } = mk(1); const inc = sim.raise(me, 'raise', undefined, String(m.id))!; assert.equal(inc.member, m.id); assert.equal(inc.tone, 'people'); assert.ok(inc.quote && inc.who);
    assert.deepEqual(inc.options.map((o) => o.key), ['refuse', 'grant', 'bonus']); assert.equal(inc.options[0].cost, undefined);
    const pay = m.salary; assert.ok(sim.act(me, { type: 'respond', id: inc.id, choice: 'grant' })); assert.ok(m.salary > pay * 1.08); assert.equal(me.outcome?.tone, 'good'); assert.equal(me.outcome?.id, inc.id); }
  { const { sim, me, m } = mk(2); const inc = sim.raise(me, 'raise', undefined, String(m.id))!; const cash = me.cash; const pay = m.salary;
    assert.ok(sim.act(me, { type: 'respond', id: inc.id, choice: 'bonus' })); assert.equal(m.salary, pay); assert.ok(Math.abs(cash - me.cash - inc.options[2].cost!) < 1); assert.ok(inc.options[2].cost! > pay / 12); }
  let left = 0; let stayed = 0;
  for (let seed = 1; seed <= 30; seed++) { const { sim, me, m } = mk(seed); const inc = sim.raise(me, 'raise', undefined, String(m.id))!; assert.ok(sim.act(me, { type: 'respond', id: inc.id, choice: 'refuse' }));
    if (me.team.length) { stayed++; assert.equal(m.sour, true); } else { left++; assert.equal(me.outcome?.tone, 'bad'); } }
  assert.ok(left >= 3 && stayed >= 10, `${left} left, ${stayed} stayed`);
  // Nobody asks in the first year.
  const { sim, me } = mk(3); assert.equal(sim.raise(me, 'raise'), undefined);
});
test('raise request: comes by itself after a year or so with specialists on the team', () => {
  let asked = 0;
  for (let seed = 1; seed <= 4; seed++) {
    const sim = new Simulation({ seed, companies: [{ id: 'player', name: 'You', cash: 50_000_000 }] }); const me = sim.companies[0]; me.ops.last = { ...quiet, raise: 0 }; me.holdings.T05.freezer = 4; sim.step();
    sim.join(me, 'sales'); sim.join(me, 'analyst', 'senior', 'ambitious');
    until(sim, 2015, 0); if (sim.events.some((e) => /asks for a raise/.test(e.text))) asked++;
  }
  assert.ok(asked >= 3, `${asked} of 4 games saw a raise request within three years`);
});
test('openings: every one can be raised and every option answered, and the first option is free', () => {
  assert.ok(D.OPPORTUNITIES.length >= 5);
  for (const S of D.OPPORTUNITIES) {
    assert.equal(S.options[0].effect.costMonths, undefined, S.key); assert.deepEqual(S.options[0].effect, {}, `${S.key}: the first option lets it pass`);
    for (const o of S.options) for (const luck of [0, 1]) {
      const sim = new Simulation({ seed: 21, companies: [{ id: 'player', name: 'You', cash: 3_000_000 }, { id: 'r', name: 'Rival', bot: () => [] }] }); const me = sim.companies[0]; me.ops.last = { ...quiet };
      me.holdings.T05.industry = 1; me.holdings.T05.freezer = 4; me.holdings.T06.heatpump = 3; sim.step();
      const inc = sim.raise(me, 'chance', undefined, S.key)!; assert.ok(inc, S.key); assert.equal(inc.kind, 'chance'); assert.equal(inc.tone, 'chance'); assert.ok(inc.who && inc.quote, S.key);
      assert.ok(!/[{}]/.test(inc.title + inc.text + inc.quote + inc.who.label + inc.options.map((x) => x.detail).join('')), inc.text + inc.quote);
      (sim.rng as unknown as { chance: (p: number) => boolean }).chance = () => luck === 1;
      const before = { cash: me.cash, sites: sim.sites(me), team: me.team.length, good: Object.values(me.ops.goodwill).reduce((n, x) => n + x, 0) };
      assert.ok(sim.act(me, { type: 'respond', id: inc.id, choice: o.key }), `${S.key}/${o.key}`);
      assert.equal(me.incidents.length, 0); assert.equal(me.outcome?.id, inc.id); assert.ok(me.outcome!.text.length > 5, `${S.key}/${o.key}`);
      const good = Object.values(me.ops.goodwill).reduce((n, x) => n + x, 0);
      const better = me.cash > before.cash || sim.sites(me) > before.sites || me.team.length > before.team || good > before.good;
      if (o === S.options[0]) { assert.equal(me.cash, before.cash); assert.equal(sim.sites(me), before.sites); }
      else if (luck === 1 || !o.effect.chance) assert.ok(better, `${S.key}/${o.key} must be worth something when it goes well`);
      if (o.effect.chance) { const opt = inc.options.find((x) => x.key === o.key)!; assert.equal(opt.odds, Math.round(o.effect.chance.p * 100)); assert.equal(me.outcome!.tone, luck ? 'good' : 'bad'); }
    }
  }
});
test('openings: the right specialist lifts the odds, and the option says so', () => {
  const sim = new Simulation({ seed: 4, companies: [{ id: 'player', name: 'You' }] }); const me = sim.companies[0]; me.ops.last = { ...quiet }; me.holdings.T05.freezer = 4; sim.step();
  const S = D.OPPORTUNITIES.find((x) => x.key === 'grant')!; sim.join(me, S.helper!.role);
  const inc = sim.raise(me, 'chance', undefined, 'grant')!; const o = inc.options.find((x) => x.key === 'apply')!;
  assert.equal(inc.boost, S.helper!.p); assert.equal(o.needs, S.helper!.role);
  assert.equal(o.odds, Math.round((S.options.find((x) => x.key === 'apply')!.effect.chance!.p + S.helper!.p) * 100));
});
test('dilemmas: every answer leaves an outcome to show', () => {
  for (const S of D.DILEMMAS) for (const o of S.options) {
    const sim = new Simulation({ seed: 9, companies: [{ id: 'player', name: 'You', cash: 3_000_000 }, { id: 'r', name: 'Rival', bot: () => [] }] }); const me = sim.companies[0]; me.ops.last = { ...quiet };
    me.holdings.T05.industry = 2; me.holdings.T05.freezer = 4; me.staff = 3; sim.step();
    const inc = sim.raise(me, 'dilemma', undefined, S.key)!; assert.ok(inc.who && inc.quote, `${S.key} has a speaker`); assert.ok(!/[{}]/.test(inc.quote + inc.who.label));
    assert.ok(sim.act(me, { type: 'respond', id: inc.id, choice: o.key }));
    assert.equal(me.outcome?.id, inc.id); assert.equal(me.outcome?.choice, o.label); assert.ok(me.outcome!.text.length > 5);
  }
});
test('faults: an operations engineer on the team can repair it, cheaper than the contractor and sooner than waiting', () => {
  let seen = 0;
  for (const F of D.FAULTS) {
    const mk = () => { const sim = new Simulation({ seed: 8, companies: [{ id: 'player', name: 'You', cash: 20_000_000 }] }); const me = sim.companies[0]; me.ops.last = { ...quiet };
      me.holdings.T05.industry = 2; me.holdings.T05.freezer = 4; me.holdings.T06.heatpump = 3; me.holdings.T06.ev = 3; me.holdings.T04.battery = 1; me.staff = 4; until(sim, 2021, 0); sim.step(); return { sim, me }; };
    const plain = mk(); const p0 = plain.sim.raise(plain.me, 'fault', undefined, F.key)!; assert.ok(!p0.options.some((o) => o.key === 'crew'), 'no engineer, no own crew');
    const { sim, me } = mk(); sim.join(me, 'operator');
    const inc = sim.raise(me, 'fault', undefined, F.key)!; const crew = inc.options.find((o) => o.key === 'crew');
    if (inc.fault !== F.key || !crew) continue;
    seen++; assert.equal(crew.needs, 'operator'); const fix = inc.options.find((o) => o.key === 'fix')!; assert.ok(crew.cost! < fix.cost!);
    const waitReady = me.pipeline.find((q) => q.repair)!.readyHour;
    assert.ok(sim.act(me, { type: 'respond', id: inc.id, choice: 'crew' }));
    assert.ok(me.pipeline.find((q) => q.repair)!.readyHour < waitReady, F.key); assert.equal(me.outcome?.tone, 'good');
  }
  assert.ok(seen >= 3, `${seen} fault types offered the own crew`);
});
test('team: scripted companies never have specialists, candidates or frozen pay', () => {
  const sim = game(1, 'careful');
  for (const c of sim.companies) { assert.equal(c.team.length, 0); assert.equal(c.candidates.length, 0); assert.equal(c.backPay, 0); assert.equal(c.outcome, undefined); assert.equal(sim.headcount(c), c.staff); }
});

test('a dilemma left unanswered takes the option that costs time, not a customer', () => {
  const sim = bare('player'); const me = sim.companies[0]; me.holdings.T04.industry = 3; me.holdings.T05.freezer = 6; me.staff = 4; sim.step();
  for (const key of ['share', 'union', 'cyber']) {
    const inc = sim.raise(me, 'dilemma', undefined, key)!; const safe = D.DILEMMAS.find((d) => d.key === key)!.safe; const sites = sim.sites(me) + me.pipeline.reduce((n, p) => n + p.count, 0);
    assert.equal(inc.options.find((o) => o.fallback)?.key, safe, `${key} falls back to ${safe}`);
    const cash = me.cash; for (let i = 0; i < D.OPS.deadlineHours + 30; i++) sim.step();
    assert.equal(me.incidents.length, 0); assert.equal(sim.sites(me) + me.pipeline.reduce((n, p) => n + p.count, 0), sites, `${key}: no customer is lost by default`); assert.ok(me.cash > cash - 600_000, `${key}: nothing is paid up front by default`);
  }
});
test('raises stop a quarter above the starting salary, and a hand-run game starts with more cash', () => {
  const sim = bare('player'); const me = sim.companies[0]; const m = sim.join(me, 'analyst', 'senior', 'ambitious'); const start = m.salary;
  for (let i = 0; i < 12; i++) { const inc = sim.raise(me, 'raise', undefined, String(m.id)); if (!inc) break; sim.act(me, { type: 'respond', id: inc.id, choice: 'grant' }); }
  assert.ok(m.salary > start && m.salary <= start * (1 + D.TEAM.raise.raiseCap) + 10_000, `salary ${m.salary} stays within the cap from ${start}`);
  m.askedHour = -1e9; m.sinceHour = -2e9; assert.equal(sim.raise(me, 'raise'), undefined, 'nobody at the cap asks again');
  assert.equal(newGame(1).companies[0].cash, D.FINANCE.handStartCash);
});

test('difficulty changes only the hand-run company, and medium is the game as it was', () => {
  const at = (d: D.Difficulty) => newGame(5, undefined, 'Me', d);
  const [easy, medium, hard] = [at('easy'), at('medium'), at('hard')];
  assert.equal(medium.companies[0].cash, D.FINANCE.handStartCash);
  assert.ok(easy.companies[0].cash > medium.companies[0].cash && medium.companies[0].cash > hard.companies[0].cash);
  assert.ok(easy.creditLimit(easy.companies[0]) > medium.creditLimit(medium.companies[0]) && medium.creditLimit(medium.companies[0]) > hard.creditLimit(hard.companies[0]));
  assert.ok(easy.feeFactor(easy.companies[0]) < 1 && medium.feeFactor(medium.companies[0]) === 1);
  // The estimate a player sees follows the level, so the offer cards stay truthful.
  const est = (s: Simulation) => s.estimateYearly('T04', 'industry', s.companies[0]);
  assert.ok(est(easy) > est(medium) && est(medium) > est(hard));
  // Rivals start the same at every level, and a scripted player ignores the setting.
  for (let i = 1; i < medium.companies.length; i++) { assert.equal(easy.companies[i].cash, medium.companies[i].cash); assert.equal(hard.companies[i].wageFactor, medium.companies[i].wageFactor); }
  const bot = newGame(5, PLAYER_BOTS.careful.bot, 'Bot', 'hard').companies[0];
  assert.equal(bot.cash, D.FINANCE.startCash); assert.deepEqual(bot.ease, { income: 1, events: 1, credit: 0, fees: 1 });
});

test('takeover: debt comes off the owners\' price, and two of the bought company\'s people offer to join without a fee', () => {
  const sim = bare('a', 'b'); const [a, b] = sim.companies;
  b.cash = -1_800_000; const ev = sim.assetValue(b) + D.TAKEOVER.baseValue;
  assert.equal(sim.takeoverCost(b), Math.max(ev, 1_800_000)); assert.equal(sim.takeoverPrice(b), Math.max(0, ev - 1_800_000));
  const before = a.candidates.length; assert.ok(sim.act(a, { type: 'takeover', target: 'b' }));
  const offered = a.candidates.filter((c) => c.from === b.name); assert.equal(offered.length, D.TAKEOVER.staffOffered); assert.equal(a.candidates.length, before + offered.length);
  assert.ok(offered.every((c) => c.fee === 0)); const cash = a.cash;
  assert.ok(sim.act(a, { type: 'hire', id: offered[0].id })); assert.equal(a.cash, cash); assert.equal(a.team.length, 1);
});

test('research: holding nine technologies pays a grant once and lifts market income', () => {
  const sim = bare('a'); const a = sim.companies[0]; const ids = D.RESEARCH_IDS.slice(0, D.RESEARCH_BONUS.hold); const last = ids[ids.length - 1];
  a.research.done = ids.filter((i) => i !== last); a.research.active = { id: last, startHour: sim.hour, readyHour: sim.hour + 2 };
  const cash = a.cash; const base = sim.marketBonus(a);
  for (let i = 0; i < 30; i++) sim.step();
  assert.ok(a.techLeader); assert.equal(sim.marketBonus(a), base + D.RESEARCH_BONUS.market);
  assert.ok(a.cash > cash + D.RESEARCH_BONUS.grant - 500_000); assert.equal(a.outcome?.title, 'Technology leader');
});

test('placement: the best product for every group, taken together, never puts more in the winter reserve than one company may win', () => {
  const sim = newGame(4, undefined, 'P'); const me = sim.companies[0];
  while (sim.year < 2014 || sim.month < 9) sim.step();
  const fm3 = D.TOWNS.filter((t) => t.zone === 'FM3').map((t) => t.id);
  for (const id of fm3) { me.holdings[id].industry = 2; me.assign[id].industry = 'tariff'; }
  const cap = D.WINTER_RESERVE.maxShare * D.WINTER_RESERVE.mwBoughtByZone.FM3; const A = D.ASSETS.industry;
  const best = (id: string) => { const e = sim.estimateByProduct(id, 'industry', me); let b = 'tariff', v = -Infinity; for (const p of D.PRODUCTS) if (e[p] !== null && e[p]! > v) { v = e[p]!; b = p; } return b; };
  const toWinter = fm3.filter((id) => best(id) === 'winter');
  assert.ok(toWinter.length >= 1, 'some group should go to the reserve');
  const mw = toWinter.reduce((n, id) => n + me.holdings[id].industry * A.mw, 0);
  assert.ok(mw - Math.max(...toWinter.map((id) => me.holdings[id].industry * A.mw)) < cap, `at most one group straddles the limit (${mw} MW vs ${cap})`);
  // Moving them all as advised and asking again gives the same answer: no back and forth.
  for (const id of toWinter) me.assign[id].industry = 'winter';
  assert.deepEqual(fm3.filter((id) => best(id) === 'winter'), toWinter);
});

test('market autopilot: plans every morning, so no free group is left with a better home on any day', () => {
  for (const seed of [2, 6]) {
    const sim = new Simulation({ seed, companies: [{ id: 'player', name: 'You', cash: 50_000_000 }] }); const me = sim.companies[0];
    me.ops.last = { cold: 1e9, fault: 1e9, request: 1e9, dilemma: 1e9, bid: 1e9, raise: 1e9, chance: 1e9, qual: 1e9 };
    while (sim.year < 2019) { sim.step(); me.cash = 50_000_000; me.incidents = []; }
    me.research.done.push('optimizer'); me.autoAssign = true;
    for (const t of ['T02', 'T04', 'T05', 'T08']) { me.holdings[t].industry = 2; me.holdings[t].freezer = 4; me.holdings[t].battery = 4; }
    let worst = 0;
    for (let d = 0; d < 400; d++) {
      for (let h = 0; h < 24; h++) { sim.step(); me.cash = 50_000_000; me.incidents = []; }
      for (const t of D.TOWNS) for (const a of D.ASSET_TYPES) if (me.holdings[t.id][a] > 0 && !sim.locked(me, t.id, a)) worst = Math.max(worst, sim.placementNow(me, t.id, a).gain * me.holdings[t.id][a]);
    }
    assert.ok(worst < 2000, `seed ${seed}: a group was left ${worst} kr/yr short at the end of a day`);
  }
});
