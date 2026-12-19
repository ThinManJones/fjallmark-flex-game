import test from 'node:test';
import assert from 'node:assert/strict';
import * as D from '../src/sim/data.ts';
import { Simulation } from '../src/sim/sim.ts';

const fresh = (seed = 4) => { const sim = new Simulation({ seed, companies: [{ id: 'player', name: 'You', cash: 20_000_000 }, { id: 'fjordflex', name: 'Fjordflex' }] }); for (const c of sim.companies) c.ops.last = { cold: 1e9, fault: 1e9, request: 1e9, dilemma: 1e9, bid: 1e9, raise: 1e9, chance: 1e9, qual: 1e9 }; sim.step(); return sim; };
const until = (s: Simulation, year: number, month: number) => { while (s.year < year || (s.year === year && s.month < month)) s.step(); };

test('the water steers Fjällkraft: dry years bid high, wet years low', () => {
  const pts: [number, number][] = [];
  for (let seed = 1; seed <= 6; seed++) { const s = new Simulation({ seed, companies: [] }); for (let y = 2012; y <= 2026; y++) { s.year = y; s.month = 5; (s as unknown as { planIncumbent(): void }).planIncumbent(); pts.push([s.waterOf(y), s.incumbentNext!.bid.FM4]); s.incumbentBid = { ...s.incumbentNext!.bid }; } }
  const dry = pts.filter(([w]) => w < 0.35).map(([, b]) => b), wet = pts.filter(([w]) => w > 0.75).map(([, b]) => b);
  const avg = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length;
  assert.ok(dry.length > 3 && wet.length > 3, `${dry.length} dry, ${wet.length} wet`);
  assert.ok(avg(dry) > avg(wet) + 0.12, `dry ${avg(dry)} wet ${avg(wet)}`);
  assert.equal(new Simulation({ seed: 3, companies: [] }).water.join(), new Simulation({ seed: 3, companies: [] }).water.join(), 'deterministic');
});

test('lunch and data build goodwill, which opens a hint around the real bid and a hedge', () => {
  const s = fresh(); const p = s.companies[0];
  assert.ok(s.act(p, { type: 'hydro', kind: 'lunch' }));
  assert.equal(s.act(p, { type: 'hydro', kind: 'lunch' }), false, 'cool-down');
  assert.equal(s.act(p, { type: 'hydro', kind: 'data' }), false, 'needs metering');
  p.research.done.push('metering'); assert.ok(s.act(p, { type: 'hydro', kind: 'data' }));
  p.hydro!.goodwill = 80;
  until(s, 2012, 6); p.hydro!.goodwill = 80;
  const h = s.hydroHint(p)!; const bid = (s.incumbentNext!.bid.FM3 + s.incumbentNext!.bid.FM4) / 2;
  assert.ok(h && h.lo <= bid + 0.02 && h.hi >= bid - 0.02, `hint ${h?.lo}-${h?.hi} around ${bid}`);
  assert.ok(h.hi - h.lo < 0.2);
  const price = s.hedgeOffer(p)!; assert.ok(price >= D.HYDRO.hedge.price);
  assert.ok(s.act(p, { type: 'hydro', kind: 'hedge', share: 1 })); assert.equal(s.hedgeOffer(p), undefined, 'one hedge a year');
});

test('hedged winter megawatts are paid the fixed price whatever the tender does', () => {
  const s = fresh(); const p = s.companies[0];
  for (const t of D.TOWNS) if (t.zone === 'FM4' && t.sites.industry > 0) { p.holdings[t.id].industry = Math.min(2, t.sites.industry); p.assign[t.id].industry = 'winter'; }
  p.bids.winter.FM4 = 1; // bids the ceiling, so it wins nothing in the tender itself
  until(s, 2012, 6); p.hydro = { goodwill: 60, lunchHour: 0, dataHour: 0 };
  const price = s.hedgeOffer(p)!; assert.ok(s.act(p, { type: 'hydro', kind: 'hedge', share: 1 }));
  const mw = s.winterMw(p, 'FM4'); assert.ok(mw > 0);
  until(s, 2012, 11);
  const cap = D.WINTER_RESERVE.maxShare * D.WINTER_RESERVE.mwBoughtByZone.FM4;
  assert.ok(Math.abs((s.winterAlloc.FM4.player ?? 0) - Math.min(mw, cap)) < 0.11, `alloc ${s.winterAlloc.FM4.player} of ${mw}`);
  assert.ok(Math.abs((s.winterPaid.FM4.player ?? 0) - price * D.WINTER_RESERVE.krPerMwSeason) < 1);
});
