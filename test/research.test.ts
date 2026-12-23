import test from 'node:test';
import assert from 'node:assert/strict';
import * as D from '../src/sim/data.ts';
import { Simulation } from '../src/sim/sim.ts';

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
  assert.equal(s.act(p, { type: 'research', id: 'baseline' }), false, 'baseline arrives 2015');
  assert.ok(s.act(p, { type: 'research', id: 'metering' }));
  assert.equal(s.act(p, { type: 'research', id: 'forecasting' }), false, 'one slot without an engineer');
  s.join(p, 'researcher', 'junior');
  while (!p.research.done.includes('metering')) s.step();
  while (s.year < 2014) s.step();
  // Baseline and forecasting arrive in 2015; with an engineer both open in 2014 and run side by side.
  assert.equal(s.researchView(p).find((r) => r.id === 'baseline')!.early, true);
  assert.ok(s.act(p, { type: 'research', id: 'baseline' }), 'baseline a year early');
  assert.ok(s.act(p, { type: 'research', id: 'forecasting' }), 'second slot');
  assert.ok(p.research.active && p.research.also, 'two at once');
  const third = s.researchView(p).find((r) => r.state === 'available');
  if (third) assert.equal(s.act(p, { type: 'research', id: third.id }), false, 'no third');
  while (p.research.active || p.research.also) s.step();
  assert.ok(p.research.done.includes('baseline') && p.research.done.includes('forecasting'));
});

test('the lab has three rows of three, each a chain, and every technology is in one of them', () => {
  assert.deepEqual(D.LAB_ROWS.flatMap((r) => r.techs).sort(), [...D.RESEARCH_IDS].sort());
  for (const row of D.LAB_ROWS) {
    assert.equal(row.techs.length, 3);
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
