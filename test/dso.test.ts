import test from 'node:test';
import assert from 'node:assert/strict';
import { dsoAct, dsoLeague, dsoView, equity, newGridGame, playerGrid, queueMw, requestKind } from '../src/sim/dso.ts';
import * as G from '../src/sim/dsoData.ts';
import { loadGame, saveGame } from '../src/sim/save.ts';
import type { Simulation } from '../src/sim/sim.ts';

const MONTH_START = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334];
/** Runs until the first hour of the month has been played (or the run ends). */
const until = (sim: Simulation, year: number, month = 0): void => { const h = (year - 2012) * 8760 + MONTH_START[month] * 24; while (!sim.finished && !sim.utility!.bankrupt && sim.hour <= h) sim.step(); };

test('dso: a grid company game is deterministic and keeps its books', () => {
  const a = newGridGame(7); const b = newGridGame(7);
  until(a, 2015); until(b, 2015);
  assert.equal(a.role, 'dso'); assert.equal(a.grid, playerGrid);
  assert.deepEqual(a.utility, b.utility);
  const u = a.utility!;
  assert.equal(u.books.length, 3, 'three closed years');
  for (const y of u.books) { assert.ok(y.tariffs > 0 && y.opex > 0 && y.allowed > 0); assert.ok(y.saidi > 0 && y.saidi < 1000); }
  assert.ok(equity(u) > 0);
});

test('dso: a save restores the grid company, its operator and the computer-run FSP', () => {
  const a = newGridGame(3); until(a, 2013, 4);
  dsoAct(a, { type: 'reinforce', town: 'T05' });
  const { sim: b } = loadGame(saveGame(a));
  assert.equal(b.role, 'dso'); assert.equal(b.grid, playerGrid); assert.ok(b.companies[0].bot, 'the first FSP is run by the computer');
  assert.deepEqual(b.utility, a.utility);
  until(a, 2017); until(b, 2017);
  assert.deepEqual(b.utility, a.utility, 'and it plays on exactly like the original');
});

test('dso: a transformer joins the grid value when it is energised, and lets the queue connect', () => {
  const sim = newGridGame(2); until(sim, 2012, 1);
  const t = sim.towns.find((x) => x.spec.id === 'T05')!; const limit = t.limitMw; const rab = sim.utility!.rab;
  assert.ok(dsoAct(sim, { type: 'reinforce', town: 'T05' }));
  assert.equal(t.reinforceYear, 2012 + 1 + G.REINFORCE.leadYears);
  assert.ok(!dsoAct(sim, { type: 'reinforce', town: 'T05' }), 'one at a time');
  until(sim, t.reinforceYear!, 1);
  assert.ok(Math.abs(t.limitMw - limit * G.REINFORCE.factor) < 1e-9);
  assert.ok(Math.abs(sim.utility!.rab - rab - G.reinforceCost(limit)) < 1);
});

test('dso: building everywhere at once on debt goes bankrupt; standing still leaves a queue', () => {
  const r = newGridGame(1); until(r, 2012, 1);
  for (const t of r.towns) dsoAct(r, { type: 'reinforce', town: t.spec.id });
  until(r, 2027);
  assert.ok(r.utility!.bankrupt, 'the lenders stop it');
  const idle = newGridGame(1); until(idle, 2024);
  assert.ok(queueMw(idle, idle.utility!) > 20, 'customers wait when nobody builds or buys flexibility');
});

test('dso: paper requests never connect; real ones do and add load', () => {
  const sim = newGridGame(5); until(sim, 2027);
  const reqs = sim.utility!.requests;
  assert.ok(reqs.length > 20);
  assert.ok(reqs.every((q) => q.real || q.status !== 'connected'), 'paper never connects');
  assert.ok(reqs.some((q) => !q.real && q.status === 'withdrawn'), 'paper withdraws');
  assert.ok(reqs.some((q) => q.real && q.status === 'connected'), 'real customers get connected');
});

test('dso: a pilot opens local markets early; the league ranks you among five peers, bankrupt last', () => {
  const sim = newGridGame(4); until(sim, 2016, 1);
  assert.ok(!sim.reformOpen('local'));
  assert.ok(dsoAct(sim, { type: 'pilot' })); assert.ok(sim.reformOpen('local')); assert.ok(!dsoAct(sim, { type: 'pilot' }));
  until(sim, 2027);
  const league = dsoLeague(sim);
  assert.equal(league.length, 6); assert.equal(league.filter((r) => r.you).length, 1);
  const r = newGridGame(1); until(r, 2012, 1);
  for (const t of r.towns) dsoAct(r, { type: 'reinforce', town: t.spec.id });
  until(r, 2027);
  const l2 = dsoLeague(r); assert.ok(l2[l2.length - 1].you && l2[l2.length - 1].total === 0);
});

test('dso: the player view covers every town, and the league is fair part way through a run', () => {
  const sim = newGridGame(4); until(sim, 2016);
  const v = dsoView(sim)!;
  assert.equal(v.towns.length, 10); assert.equal(v.league.length, 6);
  assert.ok(Math.abs(v.queueMw - v.towns.reduce((n, t) => n + t.queueMw, 0)) < 1e-6);
  assert.ok(v.cap.grid > 0 && v.cap.opex > 0 && !v.flexCovered);
  for (const y of sim.utility!.books) assert.ok(Math.abs(y.tariffs - y.allowed) < 1, 'bills match the cap');
  // Four years in, the other companies have grown their value by about four fifteenths of a full run.
  const peers = v.league.filter((r) => !r.you);
  assert.ok(peers.every((r) => r.value < 1 + (G.PEERS.value[0] - 1) * 0.6), peers.map((r) => r.value).join());
  for (const q of sim.utility!.requests) assert.ok(requestKind(q).length > 3);
  assert.equal(dsoView(newGridGame(4, {}))!.towns.length, 10);
});
