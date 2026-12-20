import test from 'node:test';
import assert from 'node:assert/strict';
import { Simulation } from '../src/sim/sim.ts';
import * as D from '../src/sim/data.ts';

/** First seed (from 1) whose water has a dry melt in a year before the end, and that year. */
function dryRun(): { seed: number; year: number } {
  for (let seed = 1; seed < 200; seed++) {
    const sim = new Simulation({ seed, companies: [{ id: 'player', name: 'You' }] });
    for (let y = D.START_YEAR; y < D.END_YEAR - 1; y++) if (sim.waterOf(y) < D.HYDRO.dry.below && sim.waterOf(y + 1) >= D.HYDRO.dry.below) return { seed, year: y };
  }
  throw new Error('no dry melt');
}
const until = (sim: Simulation, year: number, month: number): void => { const h = (year - D.START_YEAR) * 8760 + [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334][month] * 24; while (sim.hour <= h) sim.step(); };

test('dry winter: the chief calls only from December to February after a dry melt, pays for loads, once a winter', () => {
  const { seed, year } = dryRun();
  const sim = new Simulation({ seed, companies: [{ id: 'player', name: 'You' }] }); const me = sim.companies[0];
  until(sim, year, 10);
  assert.ok(!sim.dryNow(), 'not in November'); assert.ok(sim.hydroView(me).dry.coming, 'but it is coming');
  until(sim, year, 11); assert.ok(sim.dryNow(), 'December after a dry melt');
  assert.ok(sim.events.some((e) => e.text.startsWith('Dry winter')), 'the world hears of it');
  assert.equal(sim.dryBlock(me), 'no flexible load'); assert.equal(sim.dryPay(me), 0);
  me.holdings.T04.battery = 4; assert.equal(sim.dryMw(me), 0, 'batteries only move energy');
  me.holdings.T04.industry = 1; me.holdings.T05.freezer = 2;
  assert.equal(sim.dryMw(me), D.ASSETS.industry.mw + 2 * D.ASSETS.freezer.mw);
  assert.equal(sim.dryBlock(me), 'more goodwill needed');
  sim.hydroTies(me).goodwill = 30; assert.equal(sim.dryBlock(me), '');
  const pay = sim.dryPay(me); assert.ok(pay >= D.HYDRO.dry.call.min);
  const cash = me.cash; const fat = me.fatigue.industry;
  assert.ok(sim.act(me, { type: 'hydro', kind: 'dry' }));
  assert.ok(me.cash > cash, 'paid'); assert.equal(sim.hydroTies(me).goodwill, 30 + D.HYDRO.dry.call.goodwill); assert.ok(me.fatigue.industry > fat, 'customers feel it');
  assert.ok(!sim.act(me, { type: 'hydro', kind: 'dry' }), 'once a winter');
  until(sim, year + 1, 1); assert.ok(sim.dryNow(), 'still dry in February'); assert.equal(sim.dryBlock(me), 'answered', 'the same winter');
  until(sim, year + 1, 2); assert.ok(!sim.dryNow(), 'over in March');
});

test('dry winter: never in a wet winter, never for scripts', () => {
  const sim = new Simulation({ seed: 3, companies: [{ id: 'player', name: 'You' }, { id: 'bot', name: 'Bot', bot: true } as never] });
  const bot = sim.companies[1]; bot.holdings.T04.industry = 2;
  (sim as unknown as { dryNow: () => boolean }).dryNow = () => true;
  assert.equal(sim.dryBlock(bot), 'not for scripts');
  const wet = new Simulation({ seed: 3, companies: [{ id: 'player', name: 'You' }] });
  for (let y = D.START_YEAR; y < D.END_YEAR; y++) if (wet.waterOf(y) >= D.HYDRO.dry.below) { until(wet, y, 11); assert.ok(!wet.dryNow()); assert.equal(wet.dryBlock(wet.companies[0]), 'no dry winter'); return; }
});
