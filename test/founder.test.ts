import test from 'node:test';
import assert from 'node:assert/strict';
import * as D from '../src/sim/data.ts';
import { Simulation } from '../src/sim/sim.ts';
import { prospect } from '../src/sim/prospects.ts';

const game = (perk?: D.Perk) => {
  const founder = perk ? { name: 'Ylva Wester', face: 0, woman: true, perk } : undefined;
  const sim = new Simulation({ seed: 5, companies: [{ id: 'player', name: 'You', ...(founder ? { founder } : {}) }] });
  return { sim, me: sim.companies[0] };
};

test('founder perks: each gives its small edge, and a company without a founder is unchanged', () => {
  const plain = game(); const care = prospect('T04', 'industry', 0).care;
  const base = plain.sim.pitchOdds(plain.me, 'T04', 'industry', 0, care);
  const sell = game('seller'); assert.ok(Math.abs(sell.sim.pitchOdds(sell.me, 'T04', 'industry', 0, care) - Math.min(D.PITCH.maxYes, base + 0.1)) < 1e-9, 'a born seller closes more often on their own visits');
  const frugal = game('frugal'); assert.equal(frugal.me.wageFactor, plain.me.wageFactor * 0.9);
  const trader = game('trader'); assert.ok(Math.abs(trader.sim.marketBonus(trader.me) - plain.sim.marketBonus(plain.me) - 0.05) < 1e-9); assert.equal(sell.sim.signCap(sell.me), plain.sim.signCap(plain.me) + 1, 'and one extra visit a month');
  const eng = game('engineer'); assert.equal(eng.me.ops.goodwill.T04, 0.25); assert.equal(eng.me.hydro?.goodwill, 30);
  assert.ok(Math.abs(sell.sim.feeFactor(sell.me) - plain.sim.feeFactor(plain.me) * 0.75) < 1e-9, 'a born seller pays a quarter less in signing fees');
  const pay = (g: ReturnType<typeof game>) => { const before = g.me.cash; (g.sim as any).pay(g.me, 'tariff', 100_000); return g.me.cash - before; };
  assert.ok(Math.abs(pay(eng) - pay(game()) * 1.1) < 1e-6, 'a grid engineer earns 10% more from tariff savings');
  assert.equal(plain.me.founder, undefined); assert.equal(plain.me.hydro, undefined);
});
