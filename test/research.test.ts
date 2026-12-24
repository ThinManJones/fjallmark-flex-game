import test from 'node:test';
import assert from 'node:assert/strict';
import * as D from '../src/sim/data.ts';
import { Simulation } from '../src/sim/sim.ts';
import { newGame } from '../src/sim/bots.ts';
import { loadGame, saveGame } from '../src/sim/save.ts';

const fresh = () => { const sim = new Simulation({ seed: 5, companies: [{ id: 'player', name: 'You', cash: 20_000_000 }, { id: 'fjordflex', name: 'Fjordflex' }] }); for (const c of sim.companies) c.ops.last = { cold: 1e9, fault: 1e9, request: 1e9, dilemma: 1e9, bid: 1e9, raise: 1e9, chance: 1e9, qual: 1e9 }; sim.step(); return sim; };

test('a research engineer cuts the price and the months of a project', () => {
  const a = fresh(), b = fresh(); const pa = a.companies[0], pb = b.companies[0];
  const m = b.join(pb, 'researcher', 'senior');
  assert.ok((m.research ?? 0) >= 0.3 * 0.99, 'a senior cuts about 30%');
  const cash = [pa.cash, pb.cash];
  assert.ok(a.act(pa, { type: 'research', id: 'metering' })); assert.ok(b.act(pb, { type: 'research', id: 'metering' }));
  const paid = [cash[0] - pa.cash, cash[1] - pb.cash];
  assert.ok(paid[1] < paid[0] * 0.75, `cheaper: ${paid}`);
  const len = (c: typeof pa) => c.research.active!.readyHour - c.research.active!.startHour;
  assert.ok(len(pb) < len(pa) * 0.8, 'sooner');
  const v = b.researchView(pb).find((r) => r.id === 'metering')!;
  assert.ok((v.full ?? 0) > v.cost);
});

test('hiring a research engineer mid-project speeds up the time left, keeping progress', () => {
  const s = fresh(); const p = s.companies[0];
  assert.ok(s.act(p, { type: 'research', id: 'metering' }));
  const r = p.research.active!; const ready0 = r.readyHour;
  for (let i = 0; i < 730; i++) s.step();
  const f0 = (s.hour - r.startHour) / (r.readyHour - r.startHour);
  s.join(p, 'researcher', 'senior', 'steady'); for (let i = 0; i < 24; i++) s.step();
  const r1 = p.research.active!; const f1 = (s.hour - r1.startHour) / (r1.readyHour - r1.startHour);
  assert.ok(r1.readyHour < ready0 - 500, 'finishes earlier');
  assert.ok(Math.abs(f1 - f0) < 0.01, `progress kept ${f0} ${f1}`);
  assert.ok(D.ROLE_IDS.includes('researcher'));
});

test('a research engineer runs two projects at once and opens technologies a year early', () => {
  const s = fresh(); const p = s.companies[0];
  assert.equal(s.act(p, { type: 'research', id: 'fastPrequal' }), false, 'arrives 2016');
  assert.ok(s.act(p, { type: 'research', id: 'metering' }));
  assert.equal(s.act(p, { type: 'research', id: 'forecasting' }), false, 'one slot without an engineer');
  s.join(p, 'researcher', 'junior');
  while (!p.research.done.includes('metering')) s.step();
  while (s.year < 2014) s.step();
  // Baselines and forecasts arrive in 2015; with an engineer they open in 2014 and run beside the control platform.
  assert.equal(s.researchView(p).find((r) => r.id === 'forecasting')!.early, true);
  p.cash = 20_000_000;
  assert.ok(s.act(p, { type: 'research', id: 'forecasting' }), 'a year early');
  assert.ok(s.act(p, { type: 'research', id: 'platform' }), 'second slot');
  assert.ok(p.research.active && p.research.also, 'two at once');
  const third = s.researchView(p).find((r) => r.state === 'available');
  if (third) assert.equal(s.act(p, { type: 'research', id: third.id }), false, 'no third');
  while (p.research.active || p.research.also) s.step();
  assert.ok(p.research.done.includes('platform') && p.research.done.includes('forecasting'));
});

test('the lab has three rows of four, each a chain, and every technology is in one of them', () => {
  assert.deepEqual(D.LAB_ROWS.flatMap((r) => r.techs).sort(), [...D.RESEARCH_IDS].sort());
  for (const row of D.LAB_ROWS) {
    assert.equal(row.techs.length, 4);
    row.techs.forEach((id, i) => { if (i) assert.deepEqual(D.RESEARCH[id].requires, [row.techs[i - 1]], id); });
  }
});

test('a specialist leads their own row only: faster, at the same price', () => {
  const s = fresh(); const p = s.companies[0]; const view = (id: string) => s.researchView(p).find((r) => r.id === id)!;
  const before = { platform: view('platform'), metering: view('metering') };
  s.join(p, 'operator', 'junior'); const junior = view('platform').months; s.join(p, 'operator', 'senior');
  assert.ok(junior < before.platform.months); assert.ok(view('platform').months < junior, 'the senior takes over');
  assert.equal(view('platform').cost, before.platform.cost); assert.equal(view('metering').months, before.metering.months);
  s.join(p, 'sales', 'senior'); assert.ok(view('metering').months < before.metering.months);
});

test('each card says what it touches today, until it is in use', () => {
  const s = fresh(); const p = s.companies[0];
  for (const r of s.researchView(p)) assert.ok(r.fact && r.fact.length <= 42 && !/undefined|NaN/.test(r.fact), `${r.id}: ${r.fact}`);
  p.holdings.T04.freezer = 2; assert.match(s.researchView(p).find((r) => r.id === 'fastPrequal')!.fact!, /^2 of your sites/);
  s.companies[1].research.done.push('metering'); assert.deepEqual(s.researchView(p).find((r) => r.id === 'metering')!.rivals, ['Fjordflex']);
  p.research.done.push('metering'); assert.equal(s.researchView(p).find((r) => r.id === 'metering')!.fact, undefined);
});

test('the technologies of the 2020s pay as their cards say', () => {
  const at = (year: number) => { const s = fresh(); const p = s.companies[0]; while (s.year < year) { p.cash = 20_000_000; s.step(); } return { s, p }; };
  const { s, p } = at(2022); const T = 'T04'; const est = (a: D.AssetType) => s.estimateByProduct(T, a, p);
  p.research.done.push('fastPrequal'); const fee = s.signingFee(p, T, 'ev'); const plain = { fast: est('freezer').fast!, ev: est('ev').tariff!, freezer: est('freezer').tariff! };
  p.research.done.push('twoWay'); assert.ok(est('freezer').fast! > plain.fast); assert.equal(est('freezer').tariff, plain.freezer, 'only the reserve pays more');
  p.research.done.push('cloud'); assert.equal(s.signingFee(p, T, 'ev'), fee * D.CLOUD.fees); assert.ok(Math.abs(est('ev').tariff! - plain.ev - D.SERVICE_COST.ev) < 1, 'nothing to run');
  assert.equal(est('freezer').tariff, plain.freezer, 'only heat pumps and chargers');
  p.research.done.push('trading'); assert.ok(est('freezer').tariff! > plain.freezer, 'balancing energy on the side');
  // What the estimate promises is what the month pays.
  p.holdings[T].freezer = 4; p.assign[T].freezer = 'tariff'; const before = p.ledger[s.year]?.arbitrage ?? 0; const m = s.month; while (s.month === m) s.step(); const m2 = s.month; const a0 = p.ledger[s.year]?.arbitrage ?? 0; while (s.month === m2) s.step();
  const got = (p.ledger[s.year].arbitrage - a0) * 12; const want = 4 * s.balancingSide(p, 'freezer') * (1 + s.marketBonus(p)); assert.ok(before <= a0 && Math.abs(got - want) < want * 0.05, `${got} vs ${want}`);
});

test('the technologies of the late 2020s pay as their cards say', () => {
  const s = fresh(); const p = s.companies[0]; while (s.year < 2027) { p.cash = 20_000_000; s.step(); }
  const T = 'T04'; const est = (a: D.AssetType) => s.estimateByProduct(T, a, p); const was = { ev: est('ev').tariff!, freezer: est('freezer').tariff!, trade: est('battery').trade!, fast: est('battery').fast!, bonus: s.marketBonus(p) };
  p.research.done.push('v2g'); assert.ok(Math.abs(est('ev').tariff! - was.ev - D.ASSETS.ev.mw * D.ASSETS.ev.share * D.V2G_SIDE * D.balancingKrPerMwYear(2027)) < 1); assert.equal(est('freezer').tariff, was.freezer, 'only chargers');
  p.research.done.push('gridForming'); for (const k of ['trade', 'fast'] as const) assert.ok(Math.abs(est('battery')[k]! - was[k] - D.MODULE_MW * D.STABILITY_KR) < 1, k);
  const before = est('battery').trade!; p.research.done.push('agent'); assert.ok(est('battery').trade! > before); assert.ok(Math.abs(s.marketBonus(p) - was.bonus - D.AGENT_BONUS) < 1e-9);
  // The month pays the batteries what the card promises.
  p.holdings[T].battery = 4; p.holdings[T].ev = 0; p.research.done = p.research.done.filter((x) => x !== 'v2g'); assert.equal(s.balancingSide(p, 'battery') * 4, D.STABILITY_KR);
});

test('a project that would not be ready in time cannot be started', () => {
  const s = fresh(); const p = s.companies[0]; const last = (D.END_YEAR + 1 - D.START_YEAR) * 8760; assert.ok(D.tooLate(last - 5 * 730, 6)); assert.ok(!D.tooLate(last - 7 * 730, 6));
  while (s.year < D.END_YEAR || s.month < 7) { p.cash = 20_000_000; s.step(); } assert.equal(s.act(p, { type: 'research', id: 'agent' }), false);
});

test('a save with technologies that were merged keeps what they gave', () => {
  const s = newGame(7, undefined, 'Old'); const p = s.companies[0]; p.research.done.push('metering', 'baseline', 'autopilot'); p.research.active = { id: 'autopilot', startHour: 0, readyHour: 9999 }; p.research.also = { id: 'trading', startHour: 0, readyHour: 9999 };
  const c = loadGame(saveGame(s)).sim.companies[0];
  assert.deepEqual(c.research.done, ['metering', 'forecasting', 'optimizer']); assert.equal(c.research.active, undefined); assert.equal(c.research.also?.id, 'trading');
});
