// The late game around a hand-run company: big projects, the rival that leads the chase, and the backup generators of the quiet years.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as D from '../src/sim/data.ts';
import { newGame } from '../src/sim/bots.ts';
import { loadGame, saveGame } from '../src/sim/save.ts';
import { CHASE, raidTown } from '../src/sim/fightback.ts';
import { VENTURES, auction, ventureSpec, ventureValue, ventureYearly } from '../src/sim/ventures.ts';
import { Rng } from '../src/sim/rng.ts';
import type { Simulation } from '../src/sim/sim.ts';

/** A hand-run game moved to a January without playing the years before it. */
function at(year: number, cash: number, seed = 5): Simulation {
  const s = newGame(seed, undefined, 'Nordflex', 'medium'); s.year = year; s.month = 11; s.hour = (year - D.START_YEAR) * 8760 - 24; s.dayOfYear = 364; s.hourOfDay = 0; s.year = year - 1; s.companies[0].cash = cash; return s;
}
const run = (s: Simulation, days: number): void => { for (let h = 0; h < days * 24; h++) s.step(); };

test('backup generators can be signed from 2014, never sell the frequency reserve, and cost more to run in the energy crisis', () => {
  const s = newGame(1, undefined, 'Me', 'medium'); const me = s.companies[0];
  assert.equal(s.act(me, { type: 'recruit', town: 'T04', asset: 'genset', count: 1 }), false);
  s.year = 2014; assert.ok(s.act(me, { type: 'recruit', town: 'T04', asset: 'genset', count: 1 })); assert.equal(s.pending(me, 'genset', 'T04'), 1);
  s.year = 2021; me.research.done = [...D.RESEARCH_IDS]; assert.equal(s.canServe(me, 'genset', 'fast'), false);
  const calm = s.serviceCost('genset', me); s.year = 2022; s.month = 10; assert.ok(s.serviceCost('genset', me) > 2 * calm);
  for (const t of D.TOWNS) assert.ok(t.sites.genset >= 1);
});

test('a big project: only the winner pays, it earns every month once ready, and it counts in the company value', () => {
  const s = at(2024, 60e6); const me = s.companies[0]; run(s, 2); me.incidents = [];
  const S = ventureSpec('steel'); const inc = s.offerVenture(me, 'steel'); const cash = me.cash; const value = s.companyValue(me);
  assert.equal(inc.options.filter((o) => o.fallback).length, 1); assert.equal(inc.options.find((o) => o.fallback)!.key, 'pass');
  const odds = inc.options.slice(1).map((o) => o.odds!); assert.ok(odds[0] <= odds[1] && odds[1] <= odds[2] && odds[2] > 60);
  let won = false; for (let k = 0; k < 6 && !won; k++) { const card = k ? s.offerVenture(me, 'steel') : inc; const before = me.cash; assert.ok(s.act(me, { type: 'respond', id: card.id, choice: 'win' })); won = !!me.ventures?.length; if (!won) assert.equal(me.cash, before, 'a lost bid costs nothing'); }
  assert.ok(won); assert.ok(Math.abs(cash - me.cash - S.price * 1.35) < 1); assert.ok(s.companyValue(me) < value, 'overbidding costs value at once');
  assert.ok(Math.abs(ventureValue(s, me.ventures![0]) - S.price) < 1);
  me.ventures![0].readyHour = s.hour; run(s, 40); assert.ok((me.ledger[2024].ventures ?? 0) > 0.9 * ventureYearly(s, me, 'steel') / 12); assert.ok(ventureValue(s, me.ventures![0]) < S.price);
});

test('a big project nobody answers goes to somebody else, and the odds on the card match the auction', () => {
  const s = at(2023, 60e6); const me = s.companies[0]; run(s, 2); me.incidents = []; const inc = s.offerVenture(me, 'park'); const shown = inc.options.find((o) => o.key === 'more')!.odds! / 100;
  const r = new Rng(9); let n = 0; for (let i = 0; i < 4000; i++) if (auction(s, r, 'park', 1.15).you) n++;
  assert.ok(Math.abs(n / 4000 - shown) < 0.03, `${n / 4000} against ${shown}`);
  run(s, 16); assert.ok(!me.incidents.some((i) => i.venture === 'park')); assert.equal(me.ventures?.length ?? 0, 0);
});

test('a player far ahead gets a rival with investors behind it, which later buys another and raids a town each March', () => {
  const s = at(2021, 30e6); const me = s.companies[0]; for (const t of ['T05', 'T04']) { me.holdings[t].freezer = 4; me.holdings[t].ev = 3; }
  const cash = Object.fromEntries(s.companies.map((c) => [c.id, c.cash])); run(s, 3);
  const lead = s.companies.find((c) => c.id === s.chase.leader)!; assert.ok(lead); assert.ok(s.creditLimit(lead) >= CHASE.backing.min); assert.ok(lead.cash <= Math.max(...Object.values(cash)) + 12e6, 'backing is credit, not a gift');
  assert.ok(s.chase.merged); assert.equal(s.company(s.chase.merged!).acquiredBy, lead.name);
  const town = raidTown(s, me)!; run(s, 62); assert.equal(s.chase.target, town); assert.ok(me.negotiations.filter((n) => n.town === town && n.rival === lead.id).length >= 2);
});

test('nobody is chased before 2019, or while the player is behind, and scripted games see none of it', () => {
  const early = at(2018, 40e6); run(early, 70); assert.equal(early.chase.leader, undefined); assert.equal(early.venturesOffered.length, 0);
  const behind = at(2021, 2e6); run(behind, 3); assert.equal(behind.chase.leader, undefined);
});

test('saves keep projects and the chase, and a save from before them loads', () => {
  const s = at(2022, 40e6); const me = s.companies[0]; run(s, 2); me.incidents = []; me.ventures = [{ id: VENTURES[0].id, paid: 4e6, boughtHour: s.hour - 8760, readyHour: s.hour - 5000 }];
  const back = loadGame(saveGame(s)).sim; assert.deepEqual(back.companies[0].ventures, me.ventures); assert.deepEqual(back.chase, s.chase);
  const old = JSON.parse(saveGame(s)); for (const k of ['chase', 'venturesOffered', 'ventureRng']) delete old.state[k];
  for (const c of old.state.companies) { delete c.ventures; for (const y of Object.values(c.ledger) as Record<string, number>[]) delete y.ventures; delete c.fatigue.genset; for (const t of D.TOWNS) { delete c.holdings[t.id].genset; delete c.assign[t.id].genset; delete c.perf[t.id].genset; } }
  const o = loadGame(JSON.stringify(old)).sim; run(o, 70); assert.ok(Number.isFinite(o.companyValue(o.companies[0]))); for (const c of o.companies) assert.ok(Number.isFinite(c.cash));
});

test('big projects keep coming until near the end: one a year from 2026 to 2028, each earning before the run is over', () => {
  for (const y of [2026, 2027, 2028]) assert.equal(VENTURES.filter((v) => v.year === y).length, 1);
  for (const v of VENTURES) assert.ok(v.year + (v.month + v.months) / 12 < D.END_YEAR, `${v.id} earns for at least a year`);
  const s = at(2028, 200e6); const me = s.companies[0]; run(s, 40); assert.ok(me.incidents.some((i) => i.venture === 'mine'));
  me.incidents = []; const card = s.offerVenture(me, 'mine'); assert.equal(card.deal!.fits, false); me.ventures = ['steel', 'homes'].map((id) => ({ id, paid: 1, boughtHour: s.hour, readyHour: s.hour }));
  assert.equal(s.offerVenture(me, 'mine').deal!.fits, true);
});
