import test from 'node:test';
import assert from 'node:assert/strict';
import * as D from '../src/sim/data.ts';
import { Simulation } from '../src/sim/sim.ts';

/** A plain game in 2020, with one town made strained and one calm. */
function at2020() {
  const sim = new Simulation({ seed: 3, companies: [{ id: 'player', name: 'You', cash: 50_000_000 }] }); const me = sim.companies[0];
  me.ops.last = { cold: 1e9, fault: 1e9, request: 1e9, dilemma: 1e9, bid: 1e9, raise: 1e9, chance: 1e9, qual: 1e9 };
  while (sim.year < 2020) { sim.step(); me.incidents = []; }
  sim.town('T05').stress = 1.05; sim.town('T01').stress = 0.72;
  return { sim, me };
}

test('niche: heat pumps and EV chargers cut the evening peak, so they pay in strained towns and not in calm ones', () => {
  const { sim, me } = at2020();
  for (const a of ['heatpump', 'ev'] as const) {
    assert.ok(sim.canServe(me, a, 'tariff'), `${a} can offer peak shaving`);
    const hot = sim.estimateByProduct('T05', a, me).tariff!, calm = sim.estimateByProduct('T01', a, me).tariff!;
    assert.ok(hot > 15_000, `${a} in a strained town: ${hot}`); assert.ok(calm < 0, `${a} in a calm town: ${calm}`);
    // Worth it, but a factory still earns more per megawatt in the same town.
    const perMw = (x: D.AssetType) => sim.estimateByProduct('T05', x, me).tariff! / D.ASSETS[x].mw;
    assert.ok(perMw(a) < perMw('industry'), `${a} ${perMw(a)} vs industry ${perMw('industry')} per MW`);
    assert.ok(hot * 5 > D.ASSETS[a].recruitCost, `${a} pays back its signing within five years in a strained town`);
  }
});

test('niche: a heat pump group on peak shaving is paid by the same rule as its estimate', () => {
  const { sim, me } = at2020();
  me.holdings.T05.heatpump = 4; me.assign.T05.heatpump = 'tariff'; me.assigned.T05.heatpump = true; me.ops.goodwill.T05 = 0;
  const month = () => { const m = sim.month; while (sim.month === m) sim.step(); for (let h = 0; h < 48; h++) sim.step(); };
  month(); const before = me.ledger[sim.year]?.tariff ?? 0; month();
  const paid = (me.ledger[sim.year]?.tariff ?? 0) - before;
  const A = D.ASSETS.heatpump; const want = (4 * A.mw * A.share * A.peakFit! * D.TARIFF_SAVING_KR_PER_MW_YEAR * sim.gridValue('T05')) / 12;
  assert.ok(paid > 0 && Math.abs(paid - want) < 1, `paid ${paid}, rule ${want}`);
  assert.ok(Math.abs(want * 12 / 4 - (sim.estimateByProduct('T05', 'heatpump', me).tariff! + D.SERVICE_COST.heatpump)) < 1, 'the estimate uses the same rule');
});
