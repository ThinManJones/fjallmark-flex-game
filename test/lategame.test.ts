import test from 'node:test';
import assert from 'node:assert/strict';
import { newGame, PLAYER_BOTS, entrants } from '../src/sim/bots.ts';
import { CRISIS, crisisLevel, fastSaturation, MAX_ENTRANTS } from '../src/sim/lategame.ts';
import * as D from '../src/sim/data.ts';
import { Simulation } from '../src/sim/sim.ts';

const runTo = (sim: Simulation, year: number, month = 0) => { while (sim.year < year || (sim.year === year && sim.month < month)) sim.step(); };

test('late game: a newcomer enters after a rival is bought, never before 2019, at most two per run', () => {
  const sim = newGame(4, PLAYER_BOTS.careful.bot, 'P'); const me = sim.companies[0];
  runTo(sim, 2020, 1);
  me.cash += 80e6;
  for (const id of ['fjordflex', 'voltbjorn', 'kilowatt']) assert.ok(sim.act(me, { type: 'takeover', target: id }), id);
  const before = sim.companies.length;
  runTo(sim, 2022, 6);
  const added = sim.companies.slice(before);
  assert.equal(added.length, MAX_ENTRANTS);
  for (const c of added) { assert.ok(sim.active(c), c.id); assert.ok(c.bot, 'a newcomer plays by script'); assert.ok(c.startYear >= 2020); }
  assert.ok(sim.events.some((e) => /enters the market/.test(e.text)));
  // Bots are not stored on the game state, but can be found again by id (for loading a saved game).
  for (const c of added) assert.equal(sim.entrantBot(c.id), c.bot);
  assert.ok(!Object.keys(sim).includes('entrantPool'));
});

test('late game: a rival that falls early is replaced no sooner than 2019', () => {
  const sim = newGame(2, PLAYER_BOTS.careful.bot, 'P'); const me = sim.companies[0];
  runTo(sim, 2016, 3); me.cash += 40e6; assert.ok(sim.act(me, { type: 'takeover', target: 'kilowatt' }));
  runTo(sim, 2018, 11); assert.equal(sim.companies.length, 4, 'nobody new before 2019');
  runTo(sim, 2022, 0); assert.equal(sim.companies.length, 5);
  const c = sim.companies[4]; assert.ok(c.startYear >= Math.max(2019, entrants(2).find((e) => e.id === c.id)!.from));
});

test('energy crisis: prices in 2022 far above 2020, dearer credit at its peak, gone again in 2024', () => {
  assert.equal(crisisLevel(2020 * 12 + 6), 0); assert.equal(crisisLevel(2022 * 12 + 9), 1); assert.equal(crisisLevel(2024 * 12), 0);
  assert.ok(crisisLevel(CRISIS.start) > 0 && crisisLevel(CRISIS.start) < 1);
  const sim = newGame(3, PLAYER_BOTS.careful.bot, 'P');
  runTo(sim, 2025, 0);
  const y = (n: number) => sim.stats.find((s) => s.year === n)!;
  assert.ok(y(2022).priceFM4 > 5 * y(2020).priceFM4, `${y(2022).priceFM4} vs ${y(2020).priceFM4}`);
  assert.ok(y(2022).priceFM4 > 1.6 * D.priceLevel(2022), 'the crisis adds to the price level of the year');
  assert.ok(y(2024).priceFM4 < 2 * D.priceLevel(2024));
  assert.ok(sim.events.some((e) => /Energy crisis looming/.test(e.text)) && sim.events.some((e) => /crisis is over/.test(e.text)));
});

test('fast reserve: the price sags as the market fills from 2019, unchanged before', () => {
  assert.equal(fastSaturation(30, 60, 1.3, 2018), 1);
  assert.equal(fastSaturation(30, 60, 1.3, 2021), 1);
  assert.ok(fastSaturation(55, 60, 1.3, 2021) < 0.92);
  assert.ok(fastSaturation(120, 60, 1.3, 2018) > fastSaturation(120, 60, 1.3, 2021));
});

test('late game: nothing changes from 2012 to 2018', () => {
  const a = newGame(5, PLAYER_BOTS.timed.bot, 'P');
  const b = new Simulation({ seed: 5, companies: a.companies.map((c) => ({ id: c.id, name: c.name, bot: c.bot, startYear: c.startYear, cash: c.cash, aggression: c.aggression, wageFactor: c.wageFactor, ease: { credit: c.ease.credit } })), varyReforms: true });
  runTo(a, 2019, 0); runTo(b, 2019, 0);
  for (let i = 0; i < a.companies.length; i++) assert.equal(Math.round(a.companies[i].cash), Math.round(b.companies[i].cash), a.companies[i].id);
  assert.deepEqual(a.stats.map((s) => Math.round(s.priceFM4)), b.stats.map((s) => Math.round(s.priceFM4)));
});
