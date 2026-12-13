import test from 'node:test';
import assert from 'node:assert/strict';
import { newGame, PLAYER_BOTS } from '../src/sim/bots.ts';
import * as D from '../src/sim/data.ts';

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
    assert.ok(cash('timed') > cash('careful'), 'well-timed batteries beat no batteries');
    assert.ok(cash('careful') > cash('late'), 'late batteries do worse than none');
    assert.ok(cash('idle') < 0, 'doing nothing ends in debt');
  });
  test(`seed ${seed}: seeking out strained grids beats signing anyone anywhere`, () => {
    const aware = game(seed, 'careful').company('player'); const blind = game(seed, 'anywhere').company('player');
    assert.ok(blind.bankrupt || blind.cash < 0.5 * aware.cash);
    for (const y of [2013, 2014, 2015, 2016]) if (blind.ledger[y]) assert.ok(Object.values(blind.ledger[y]).reduce((a, b) => a + b, 0) < 0, `signing anywhere loses money in ${y}`);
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
  const l = me.ledger[2022]; const ledger = l.winter + l.tariff + l.fast + l.local + l.arbitrage + l.penalties + l.upkeep;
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
  me.cash = 20_000_000; sim.act(me, { type: 'buyBattery', town: 'T04', count: 1 });
  assert.equal(sim.act(me, { type: 'sellBattery', town: 'T04', count: 1 }), false, 'a battery on order cannot be sold');
  while (sim.pending(me, 'battery') > 0) sim.step();
  cash = me.cash;
  assert.equal(sim.act(me, { type: 'sellBattery', town: 'T04', count: 1 }), true);
  assert.equal(me.holdings.T04.battery, 0); assert.equal(me.cash, cash + D.batteryResale(sim.year));
});
