import test from 'node:test';
import assert from 'node:assert/strict';
import { Simulation } from '../src/sim/sim.ts';

test('flood call: nothing to run at night means no call and no pay', () => {
  const sim = new Simulation({ seed: 5, companies: [{ id: 'player', name: 'You' }] }); const me = sim.companies[0];
  sim.hydroTies(me).goodwill = 60;
  assert.equal(sim.floodMw(me), 0); assert.equal(sim.floodPay(me), 0);
  (sim as unknown as { floodNow: () => boolean }).floodNow = () => true;
  assert.equal(sim.floodBlock(me), 'no night load');
  me.holdings.T04.freezer = 2; assert.ok(sim.floodMw(me) > 0); assert.equal(sim.floodBlock(me), ''); assert.ok(sim.floodPay(me) > 0);
  assert.equal(sim.floodMw(me, true), 0, 'freezers are not batteries');
});
