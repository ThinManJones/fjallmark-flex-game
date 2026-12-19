import test from 'node:test';
import assert from 'node:assert/strict';
import * as D from '../src/sim/data.ts';
import { Simulation } from '../src/sim/sim.ts';
import { loadGame, saveGame } from '../src/sim/save.ts';

/** A hand-run company with money, no surprise events, in 2018 when batteries are on sale. */
const at2018 = (seed = 3) => {
  const sim = new Simulation({ seed, companies: [{ id: 'player', name: 'You', cash: 60_000_000 }] });
  const calm = () => { for (const c of sim.companies) c.ops.last = { cold: 1e9, fault: 1e9, request: 1e9, dilemma: 1e9, bid: 1e9, raise: 1e9, chance: 1e9, qual: 1e9 }; };
  calm(); while (sim.year < 2018) { sim.step(); sim.companies[0].cash = 60_000_000; sim.companies[0].incidents = []; }
  return sim;
};

test('plots: a far plot costs a cable and takes longer; a near one connects sooner', () => {
  const sim = at2018(); const me = sim.companies[0]; const town = 'T08';
  const cash = me.cash;
  assert.ok(sim.act(me, { type: 'buyBattery', town, count: 4, plot: 2 }));
  assert.equal(Math.round(cash - me.cash), Math.round(D.batteryCapex(sim.year) + D.PLOTS[2].cable));
  const far = me.pipeline[me.pipeline.length - 1];
  assert.ok(sim.act(me, { type: 'buyBattery', town, count: 4, plot: 0 }));
  const near = me.pipeline[me.pipeline.length - 1];
  assert.ok(far.readyHour - far.startHour > near.readyHour - near.startHour, 'the far plot waits longer');
  assert.deepEqual(sim.plotCounts(me, town), [4, 0, 4], 'counted in 0.25 MW modules');
});

test('plots: a full plot refuses more, and selling clears the plot you name', () => {
  const sim = at2018(); const me = sim.companies[0]; const town = 'T04';
  for (let i = 0; i < D.PLOTS[0].cap; i++) assert.ok(sim.act(me, { type: 'buyBattery', town, count: 4, plot: 0 }));
  assert.equal(sim.act(me, { type: 'buyBattery', town, count: 4, plot: 0 }), false);
  assert.equal(sim.plotView(me, town)[0].block, 'plot full');
  assert.ok(sim.act(me, { type: 'buyBattery', town, count: 4, plot: 1 }));
  // Let them arrive, then sell the one on plot 1.
  me.holdings[town].battery += me.pipeline.filter((p) => p.asset === 'battery').reduce((n, p) => n + p.count, 0); me.pipeline = me.pipeline.filter((p) => p.asset !== 'battery');
  assert.ok(sim.act(me, { type: 'sellBattery', town, count: 4, plot: 1 }));
  assert.deepEqual(sim.plotCounts(me, town), [8, 0, 0]);
});

test('plots: the lease is paid every month, dearer beside the substation', () => {
  const lease = (plot: number) => {
    const sim = at2018(5); const me = sim.companies[0];
    assert.ok(sim.act(me, { type: 'buyBattery', town: 'T02', count: 4, plot }));
    const y = sim.year; const before = me.ledger[y].upkeep;
    for (let i = 0; i < 2; i++) { const m = sim.month; while (sim.month === m) sim.step(); }
    assert.equal(sim.year, y); return before - me.ledger[y].upkeep;
  };
  const near = lease(0), far = lease(2);
  assert.ok(near > far, `${near} vs ${far}`);
  const perMonth = (D.PLOTS[0].lease - D.PLOTS[2].lease) / 12; const months = Math.round((near - far) / perMonth);
  assert.ok(months >= 1 && Math.abs(near - far - months * perMonth) < 1, `whole months of the lease difference: ${near} vs ${far}`);
  assert.ok(Math.abs(far - months * D.PLOTS[2].lease / 12) < 1, 'the far plot pays its own lease');
});

test('plots: a strained transformer puts connections in a queue, and goodwill shortens it', () => {
  const sim = at2018(); const me = sim.companies[0];
  const [strained, calm] = [sim.towns[0], sim.towns[1]]; strained.stress = D.PLOT_QUEUE.strainedAbove + 0.1; calm.stress = D.PLOT_QUEUE.strainedAbove - 0.2;
  me.ops.goodwill[strained.spec.id] = 0; me.ops.goodwill[calm.spec.id] = 0;
  assert.equal(sim.plotMonths(me, strained.spec.id, 0) - sim.plotMonths(me, calm.spec.id, 0), D.PLOT_QUEUE.strainedMonths);
  me.ops.goodwill[strained.spec.id] = 1;
  assert.ok(sim.plotMonths(me, strained.spec.id, 0) < sim.plotMonths(me, calm.spec.id, 0) + D.PLOT_QUEUE.strainedMonths);
});

test('plots: batteries from before plots are placed on the cheapest land, and plots survive a save', () => {
  const sim = at2018(); const me = sim.companies[0];
  me.holdings.T05.battery = 5 * D.MODULES_PER_MW; delete me.plots;
  assert.deepEqual(sim.plotCounts(me, 'T05'), [0, 4, 16]);
  const back = loadGame(saveGame(sim)).sim;
  assert.deepEqual(back.plotCounts(back.companies[0], 'T05'), [0, 4, 16]);
});

test('plots: scripted companies buy batteries as before', () => {
  const sim = new Simulation({ seed: 4, companies: [{ id: 'player', name: 'You', cash: 60_000_000, bot: () => [] }] });
  while (sim.year < 2018) sim.step();
  const me = sim.companies[0]; const cash = me.cash;
  assert.ok(sim.act(me, { type: 'buyBattery', town: 'T04', count: 4, plot: 2 }));
  assert.equal(Math.round(cash - me.cash), Math.round(D.batteryCapex(sim.year)), 'no cable for a script');
});

test('plots: a small battery fits early budgets, a large one is cheaper per MW', () => {
  const sim = at2018(); const me = sim.companies[0]; const town = 'T08';
  const pay = (count: number) => { const cash = me.cash; assert.ok(sim.act(me, { type: 'buyBattery', town, count, plot: 2 })); return cash - me.cash; };
  const small = pay(1), standard = pay(4), large = pay(8);
  assert.ok(small < standard / 3, 'a small battery costs well under a standard one');
  assert.ok(small * 4 > standard && large / 2 < standard, 'per MW: small dearer, large cheaper');
});
