import test from 'node:test';
import assert from 'node:assert/strict';
import * as D from '../src/sim/data.ts';
import { Simulation } from '../src/sim/sim.ts';

/** A hand-run company with a few industrial and freezer groups waiting for their tests, and no other events. */
function setup(seed = 3) {
  const sim = new Simulation({ seed, companies: [{ id: 'player', name: 'You', cash: 20_000_000 }] });
  const c = sim.company('player');
  c.ops.last = { cold: 1e9, fault: 1e9, request: 1e9, dilemma: 1e9, bid: 1e9, raise: 1e9, chance: 1e9, qual: -1e9 };
  sim.step();
  for (let i = 0; i < 8; i++) c.pipeline.push({ town: D.TOWNS[i % D.TOWNS.length].id, asset: i % 2 ? 'freezer' : 'industry', count: 1, startHour: sim.hour - i, readyHour: sim.hour + 24 });
  for (let h = 0; h < 72 && !c.incidents.length; h++) sim.step();
  return { sim, c };
}

test('qualification job: sometimes asks, holds the group, and pays back part of the fee for a clean job', () => {
  const { sim, c } = setup(); const inc = c.incidents.find((i) => i.kind === 'qual');
  assert.ok(inc, 'a qualification job should turn up among 8 groups'); assert.ok(inc.site && inc.game && inc.options.some((o) => o.key === 'diy'));
  const p = c.pipeline.find((q) => q.startHour === inc.signed && q.town === inc.town)!; assert.ok(p.readyHour > inc.deadlineHour, 'the group waits for the answer');
  const cash = c.cash; assert.ok(sim.act(c, { type: 'respond', id: inc.id, choice: 'diy', score: 0.9 }));
  const save = D.QUALJOB.save[inc.asset!]; assert.equal(c.cash - cash, save); assert.equal(p.readyHour, sim.hour); assert.ok(p.retested, 'a clean job skips the chance of failing');
  assert.equal(c.outcome?.tone, 'good');
});

test('qualification job: a botched job fails the test; no answer books the installer', () => {
  const a = setup(); const inc = a.c.incidents.find((i) => i.kind === 'qual')!; const cash = a.c.cash;
  a.sim.act(a.c, { type: 'respond', id: inc.id, choice: 'diy', score: 0.1 });
  const p = a.c.pipeline.find((q) => q.startHour === inc.signed && q.town === inc.town)!;
  assert.equal(a.c.cash, cash); assert.equal(p.readyHour, a.sim.hour + D.QUALIFY.retestMonths * 730);
  const b = setup(); const inc2 = b.c.incidents.find((i) => i.kind === 'qual')!;
  while (b.c.incidents.includes(inc2)) b.sim.step();
  const q = b.c.pipeline.find((x) => x.startHour === inc2.signed && x.town === inc2.town);
  assert.ok(!q || q.readyHour <= b.sim.hour + D.QUALIFY.retestMonths * 730, 'the installer path goes to the normal test');
  assert.match(b.c.outcome?.choice ?? '', /installer|test firm/);
});

test('qualification job: bots never get one', () => {
  const sim = new Simulation({ seed: 5, companies: [{ id: 'b', name: 'Bot', bot: () => [] }] }); const c = sim.company('b'); sim.step();
  for (let i = 0; i < 8; i++) c.pipeline.push({ town: D.TOWNS[i].id, asset: 'industry', count: 1, startHour: sim.hour, readyHour: sim.hour + 24 });
  for (let h = 0; h < 24 * 5; h++) sim.step();
  assert.ok(!sim.companies.some((c) => c.incidents.some((i) => i.kind === 'qual')));
});

test('qualification job: batteries get the frequency test and charging depots the charger game', () => {
  const games = new Set<string>();
  for (let seed = 1; seed <= 12 && games.size < 2; seed++) {
    for (const asset of ['battery', 'ev'] as const) {
      const sim = new Simulation({ seed, companies: [{ id: 'player', name: 'You', cash: 20_000_000 }] }); const c = sim.company('player');
      c.ops.last = { cold: 1e9, fault: 1e9, request: 1e9, dilemma: 1e9, bid: 1e9, raise: 1e9, chance: 1e9, qual: -1e9 }; sim.step();
      c.pipeline.push({ town: 'T04', asset, count: 4, startHour: sim.hour, readyHour: sim.hour + 24 });
      for (let h = 0; h < 72 && !c.incidents.length; h++) sim.step();
      const inc = c.incidents.find((i) => i.kind === 'qual'); if (!inc) continue;
      games.add(inc.game!); assert.equal(inc.game, asset === 'battery' ? 'battery' : 'charger');
      assert.equal(inc.pay, D.QUALJOB.save[asset] * 4); assert.ok(!/[{}]|undefined/.test(inc.title + inc.text + inc.quote), inc.text);
    }
  }
  assert.equal(games.size, 2, `games seen: ${[...games].join(', ')}`);
});
