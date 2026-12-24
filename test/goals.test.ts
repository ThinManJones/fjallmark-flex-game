import test from 'node:test';
import assert from 'node:assert/strict';
import { newGame, PLAYER_BOTS } from '../src/sim/bots.ts';
import { boardGoals } from '../src/sim/goals.ts';
import * as D from '../src/sim/data.ts';
import type { Simulation } from '../src/sim/sim.ts';

const toNextMonth = (sim: Simulation) => { const m = sim.month; while (sim.month === m) sim.step(); };

test('goals: the hand-run company gets three, rivals and scripted players none', () => {
  const sim = newGame(3, undefined, 'Me'); sim.step();
  assert.equal(sim.companies[0].goals?.length, 3);
  for (let i = 0; i < 26; i++) toNextMonth(sim); // into 2014, when every rival is trading
  for (const c of sim.companies.slice(1)) { assert.equal(c.goals, undefined); assert.equal(c.perks, undefined); }
  const bot = newGame(3, PLAYER_BOTS.careful.bot, 'Bot'); for (let i = 0; i < 3; i++) toNextMonth(bot);
  assert.equal(bot.companies[0].goals, undefined);
});

test('goals: meeting one pays once, refills to three, and a perk sticks', () => {
  const sim = newGame(4, undefined, 'Me'); sim.step(); const me = sim.companies[0];
  assert.ok(me.goals!.some((g) => g.id === 'mw10'));
  const reward = me.goals!.find((g) => g.id === 'mw10')!.reward; const cash = me.cash;
  me.holdings.T04.industry += 2; // 10 MW
  toNextMonth(sim);
  assert.deepEqual(me.goalsDone, ['mw10']); assert.equal(me.goals!.length, 3); assert.ok(!me.goals!.some((g) => g.id === 'mw10'));
  assert.equal(me.ledger[sim.year].grants, reward); assert.equal(me.outcome?.tone, 'good');
  assert.ok(me.cash > cash + reward - 300_000, 'bonus paid (minus a month of costs)');
  toNextMonth(sim); assert.equal(me.ledger[sim.year].grants, reward, 'paid only once');
  // A perk: hold 25 MW once it is offered.
  me.goals = me.goals!.filter((g) => g.id !== 'mw25'); me.goalsTried = me.goalsTried!.filter((id) => id !== 'mw25');
  me.goals.pop(); const caps = sim.signCap(me); toNextMonth(sim);
  assert.ok(me.goals!.some((g) => g.id === 'mw25'), 'mw25 offered once mw10 is done');
  me.holdings.T01.industry += 3; toNextMonth(sim);
  assert.ok(me.goalsDone!.includes('mw25')); assert.equal(sim.signCap(me), caps + 1);
});

test('goals: a goal past its deadline expires without cost and is replaced', () => {
  const sim = newGame(5, undefined, 'Me'); sim.step(); const me = sim.companies[0];
  const g = me.goals![0]; g.deadline = sim.year * 12 + sim.month - 1; const cash = me.cash; const grants = me.ledger[sim.year]?.grants ?? 0;
  toNextMonth(sim);
  assert.ok(!me.goals!.some((x) => x.id === g.id)); assert.equal(me.goals!.length, 3);
  assert.equal(me.ledger[sim.year]?.grants ?? 0, grants); assert.ok(me.cash <= cash);
  assert.ok(sim.events.some((e) => e.text.includes('was not reached in time')));
});

test('goals: lasting perks lower interest and signing fees', () => {
  const sim = newGame(6, undefined, 'Me'); const me = sim.companies[0];
  me.cash = -1_000_000; const r = sim.interestRate(me); const f = sim.feeFactor(me);
  me.perks = { interest: 0.01, fees: 0.1 };
  assert.ok(Math.abs(sim.interestRate(me) - (r - 0.01)) < 1e-9); assert.ok(Math.abs(sim.feeFactor(me) - f * 0.9) < 1e-9);
  void D;
});

test('goals: no deadline lies beyond the end of the run', () => {
  const s = newGame(1, undefined, 'Me', 'medium'); const me = s.companies[0]; s.year = D.END_YEAR; s.month = 3; s.hour = (D.END_YEAR - D.START_YEAR) * 8760 + 24 * 91;
  me.goals = []; boardGoals(s, me, () => 0.5); assert.ok(me.goals.length > 0); for (const g of me.goals) assert.ok(g.deadline <= D.END_YEAR * 12 + 11, g.id);
});
