import test from 'node:test';
import assert from 'node:assert/strict';
import { newGame } from '../src/sim/bots.ts';
import * as D from '../src/sim/data.ts';
import { loadGame, readSaveMeta, saveGame, SAVE_VERSION } from '../src/sim/save.ts';
import type { Action, Simulation } from '../src/sim/sim.ts';

const DAY = 24;
/** A hand-run player that signs a few customers and answers every decision the same way. */
function play(sim: Simulation, days: number): void {
  const me = sim.companies[0];
  for (let h = 0; h < days * DAY && !sim.finished; h++) {
    const month = sim.month; sim.step();
    if (sim.month !== month && me.cash > 2_000_000) {
      for (const t of ['T04', 'T01', 'T07']) sim.act(me, { type: 'recruit', town: t, asset: 'industry', count: 1 } as Action);
      sim.act(me, { type: 'assign', town: 'T04', asset: 'industry', product: 'winter' } as Action);
    }
    for (const i of [...me.incidents]) sim.act(me, { type: 'respond', id: i.id, choice: i.options[0].key } as Action);
    for (const n of [...me.negotiations]) sim.act(me, { type: 'negotiate', id: n.id, choice: 'talk' } as Action);
  }
}
const fingerprint = (sim: Simulation) => JSON.stringify({ hour: sim.hour, events: sim.events.slice(-40), companies: sim.companies.map((c) => ({ id: c.id, cash: Math.round(c.cash), mw: sim.totalMw(c), sites: sim.sites(c), team: c.team.length, bankrupt: c.bankrupt })), tenders: sim.tenders });

test('save and load: a restored game plays on exactly like the original', () => {
  const a = newGame(42, undefined, 'Test Kraft', 'hard');
  play(a, 2 * 365);
  assert.ok(a.sites(a.companies[0]) > 0, 'the player has customers before the save');
  const json = saveGame(a, 'hard');
  const meta = readSaveMeta(json); assert.ok(meta); assert.equal(meta!.name, 'Test Kraft'); assert.equal(meta!.difficulty, 'hard');
  const { sim: b } = loadGame(json);
  assert.equal(fingerprint(a), fingerprint(b));
  play(a, 400); play(b, 400);
  assert.equal(fingerprint(a), fingerprint(b));
  assert.equal(b.companies[0].ease.income, D.DIFFICULTY.hard.income);
  assert.ok(b.companies.slice(1).every((c) => typeof c.bot === 'function'), 'rivals get their bots back');
});

test('save and load: another version or a damaged save is refused', () => {
  const json = saveGame(newGame(3, undefined, 'X'));
  const other = JSON.stringify({ ...JSON.parse(json), version: SAVE_VERSION + 1 });
  assert.equal(readSaveMeta(other), undefined); assert.throws(() => loadGame(other));
  assert.equal(readSaveMeta('{not json'), undefined); assert.equal(readSaveMeta(null), undefined);
});

test('save: a game with a newcomer rival and board goals restores both, and keeps running the same', async () => {
  const { newGame } = await import('../src/sim/bots.ts'); const { saveGame, loadGame } = await import('../src/sim/save.ts');
  const sim = newGame(11, undefined, 'Saver', 'medium'); const me = sim.companies[0];
  while (sim.year < 2019) sim.step();
  const rival = sim.companies[1]; rival.cash = -5_000_000; me.cash = 60_000_000; sim.act(me, { type: 'takeover', target: rival.id });
  while (sim.companies.length < 5 && sim.year < 2023) sim.step();
  assert.ok(sim.companies.length >= 5, 'a newcomer entered');
  const copy = loadGame(saveGame(sim)).sim; const n = sim.companies.length - 1;
  assert.equal(copy.companies[n].id, sim.companies[n].id); assert.ok(copy.companies[n].bot, 'newcomer keeps its bot');
  assert.deepEqual(copy.companies[0].goals, me.goals);
  for (let i = 0; i < 24 * 200; i++) { sim.step(); copy.step(); }
  assert.deepEqual(copy.companies.map((c) => Math.round(c.cash)), sim.companies.map((c) => Math.round(c.cash)));
});

test('save and load: a save from when the run ended in 2026 plays on to the new end, with the water a new game would have', () => {
  const a = newGame(8, undefined, 'Test Kraft'); const old = JSON.parse(saveGame(a)); old.state.water = old.state.water.slice(0, 2026 - D.START_YEAR + 2);
  const b = loadGame(JSON.stringify(old)).sim; assert.deepEqual(b.water, a.water); assert.equal(b.water.length, D.END_YEAR - D.START_YEAR + 2);
});
