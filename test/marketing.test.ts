import test from 'node:test';
import assert from 'node:assert/strict';
import * as D from '../src/sim/data.ts';
import { Simulation } from '../src/sim/sim.ts';
import { loadGame, saveGame } from '../src/sim/save.ts';

/** A hand-run company with money and no surprise events. */
const fresh = (seed = 3) => { const sim = new Simulation({ seed, companies: [{ id: 'player', name: 'You', cash: 20_000_000 }, { id: 'fjordflex', name: 'Fjordflex' }] }); for (const c of sim.companies) c.ops.last = { cold: 1e9, fault: 1e9, request: 1e9, dilemma: 1e9, bid: 1e9, raise: 1e9, chance: 1e9, qual: 1e9 }; sim.step(); return sim; };

test('marketing: door-to-door signs beyond the team in that town only, and is used first', () => {
  const sim = fresh(); const me = sim.companies[0]; const cap = sim.signCap(me);
  assert.ok(sim.act(me, { type: 'market', town: 'T04', kind: 'doors' }));
  assert.equal(me.ledger[sim.year].marketing, -sim.marketingCost(me, 'doors'));
  let signed = 0; while (sim.act(me, { type: 'recruit', town: 'T04', asset: 'freezer', count: 1 })) signed++;
  assert.equal(signed, cap + D.MARKETING_EFFECT.doorsSigns);
  assert.equal(sim.doorsLeft(me, 'T04'), 0);
  // Another town only gets the team's own signings, which the campaign left untouched until it ran out.
  assert.equal(sim.act(me, { type: 'recruit', town: 'T01', asset: 'freezer', count: 1 }), false);
  // It cannot be repeated straight away.
  assert.equal(sim.marketingBlock(me, 'T04', 'doors'), 'used recently');
  assert.equal(sim.act(me, { type: 'market', town: 'T04', kind: 'doors' }), false);
});

test('marketing: a sponsorship makes signing cheaper in its town; a joint study needs customers and lifts goodwill', () => {
  const sim = fresh(); const me = sim.companies[0];
  const fee = () => { const before = me.cash; assert.ok(sim.act(me, { type: 'recruit', town: 'T02', asset: 'freezer', count: 1 })); return before - me.cash; };
  const plain = fee(); assert.ok(sim.act(me, { type: 'market', town: 'T02', kind: 'sponsor' })); const cheap = fee();
  assert.ok(Math.abs(cheap - plain * D.MARKETING_EFFECT.brandFees) < 1, `${cheap} vs ${plain}`);
  assert.equal(sim.marketingBlock(me, 'T03', 'partner'), 'no customers here');
  me.holdings.T03.industry = 2; const g = me.ops.goodwill.T03 ?? 0;
  assert.ok(sim.act(me, { type: 'market', town: 'T03', kind: 'partner' }));
  assert.ok(Math.abs((me.ops.goodwill.T03 ?? 0) - Math.min(1, g + D.MARKETING_EFFECT.partnerGoodwill)) < 1e-9);
  // Scripts and bots cannot use it.
  (sim.companies[1] as { bot?: unknown }).bot = { decide() {} };
  assert.equal(sim.act(sim.companies[1], { type: 'market', town: 'T02', kind: 'doors' }), false);
});

test('marketing: a town meeting cuts how often rivals court your customers there', () => {
  let without = 0, withMeeting = 0;
  for (let seed = 1; seed <= 6; seed++) for (const meet of [false, true]) {
    const sim = fresh(seed); const me = sim.companies[0]; me.holdings.T05.freezer = 30;
    if (meet) assert.ok(sim.act(me, { type: 'market', town: 'T05', kind: 'meeting' }));
    let n = 0; const seen = new Set<number>();
    for (let h = 0; h < 730 * 11; h++) { sim.step(); for (const x of me.negotiations) if (x.town === 'T05' && !seen.has(x.id)) { seen.add(x.id); n++; } me.negotiations = []; me.holdings.T05.freezer = 30; }
    if (meet) withMeeting += n; else without += n;
  }
  assert.ok(without >= 6 && withMeeting < without * 0.6, `without ${without}, with a meeting ${withMeeting}`);
});

test('marketing survives a save and a load', () => {
  const sim = fresh(); const me = sim.companies[0];
  assert.ok(sim.act(me, { type: 'market', town: 'T04', kind: 'sponsor' }));
  const back = loadGame(saveGame(sim)).sim; const you = back.companies[0];
  assert.ok(back.branded(you, 'T04')); assert.equal(back.marketingBlock(you, 'T04', 'sponsor'), 'used recently');
});

test('marketing works in a game saved before marketing existed', () => {
  const sim = fresh(); const json = saveGame(sim);
  const old = JSON.parse(json); const me = old.state.companies[0]; delete me.marketing; for (const y of Object.keys(me.ledger)) delete me.ledger[y].marketing;
  const back = loadGame(JSON.stringify(old)).sim; const you = back.companies[0];
  assert.ok(back.act(you, { type: 'market', town: 'T04', kind: 'doors' }));
  assert.ok(Number.isFinite(you.ledger[back.year].marketing) && you.ledger[back.year].marketing < 0);
});
