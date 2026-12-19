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
