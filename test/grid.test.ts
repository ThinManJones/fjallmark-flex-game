import test from 'node:test';
import assert from 'node:assert/strict';
import { careful, newGame } from '../src/sim/bots.ts';
import * as D from '../src/sim/data.ts';
import { scriptedGrid, type GridOperator } from '../src/sim/grid.ts';
import { loadGame, saveGame } from '../src/sim/save.ts';
import type { Simulation } from '../src/sim/sim.ts';

const runTo = (sim: Simulation, year: number): void => { while (!sim.finished && sim.year < year) sim.step(); };

test('grid seam: a new game is an FSP game run by the scripted grid company', () => {
  const sim = newGame(3, careful);
  assert.equal(sim.role, 'fsp');
  assert.equal(sim.grid, scriptedGrid);
  assert.ok(!Object.keys(sim).includes('grid'), 'the operator holds functions and must stay out of saves');
});

test('grid seam: the operator decides tenders, their ceiling and reinforcements', () => {
  const base = newGame(2, careful); runTo(base, 2026);
  const local = (s: Simulation) => s.tenders.filter((t) => t.market === 'local');
  assert.ok(local(base).length > 0, 'the scripted grid company tenders by 2026');

  const silent: GridOperator = { ...scriptedGrid, orderReinforcement: () => undefined, tenderNeed: () => 0, tenderCeiling: () => 0 };
  const quiet = newGame(2, careful); quiet.grid = silent; runTo(quiet, 2026);
  assert.equal(local(quiet).length, 0, 'no need, no local tender');
  for (const t of quiet.towns) assert.equal(t.limitMw, t.spec.limitMw, `${t.spec.id} keeps its transformer`);

  const eager: GridOperator = { ...scriptedGrid, orderReinforcement: (s, t) => (t.spec.id === 'T04' && s.year === 2012 ? 2014 : undefined) };
  const built = newGame(2, careful); built.grid = eager; runTo(built, 2015);
  const t04 = built.towns.find((t) => t.spec.id === 'T04')!;
  assert.ok(Math.abs(t04.limitMw - t04.spec.limitMw * D.DSO.reinforceFactor) < 1e-9, 'the ordered transformer is energised in January 2014');
  assert.ok(built.towns.filter((t) => t !== t04).every((t) => t.limitMw === t.spec.limitMw));

  const half: GridOperator = { ...scriptedGrid, tenderCeiling: () => D.LOCAL_MARKET.krPerMwSeason / 2 };
  const cheap = newGame(2, careful); cheap.grid = half; runTo(cheap, 2026);
  assert.ok(local(cheap).length > 0);
  for (const t of local(cheap)) assert.equal(t.ceilingKrPerMw, D.LOCAL_MARKET.krPerMwSeason / 2);
});

test('grid seam: the role survives a save, and older saves load as FSP games', () => {
  const a = newGame(4); runTo(a, 2013);
  a.role = 'dso';
  assert.equal(loadGame(saveGame(a)).sim.role, 'dso');
  const old = JSON.parse(saveGame(a)); delete old.state.role;
  const b = loadGame(JSON.stringify(old)).sim;
  assert.equal(b.role, 'fsp'); assert.equal(b.grid, scriptedGrid);
});
