import test from 'node:test';
import assert from 'node:assert/strict';
import * as D from '../src/sim/data.ts';
import { Simulation } from '../src/sim/sim.ts';

const fresh = (seed = 4) => { const sim = new Simulation({ seed, companies: [{ id: 'player', name: 'You', cash: 20_000_000 }, { id: 'fjordflex', name: 'Fjordflex' }] }); for (const c of sim.companies) c.ops.last = { cold: 1e9, fault: 1e9, request: 1e9, dilemma: 1e9, bid: 1e9, raise: 1e9, chance: 1e9, qual: 1e9 }; sim.step(); return sim; };
/** Step to the first hour of exactly this month (year and month both move at the turn of a year, one step apart). */
const at = (s: Simulation, year: number, month: number) => { while (!(s.year === year && s.month === month)) s.step(); };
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

test('a battery at the switchyard: needs goodwill, no lease, a quick connection and a fixed fee from Fjällkraft', () => {
  const s = fresh(); const p = s.companies[0]; until(s, 2020, 1); p.cash = 20_000_000;
  const t = s.hydroTies(p); t.goodwill = 10;
  assert.equal(s.act(p, { type: 'hydro', kind: 'battery', modules: 4 }), false, 'too little goodwill');
  t.goodwill = D.HYDRO.dam.from;
  const cash = p.cash; assert.ok(s.act(p, { type: 'hydro', kind: 'battery', modules: 4 }));
  assert.equal(Math.round(cash - p.cash), Math.round(D.batteryOrderCost(s.year, 4) + D.HYDRO.dam.connect));
  assert.equal(s.act(p, { type: 'hydro', kind: 'battery', modules: 8 }), false, 'the switchyard has room for 2 MW');
  const ready = t.damOrders![0].readyHour; assert.ok(ready - s.hour <= 8 * 730, 'faster than a plot by the substation');
  const v0 = s.assetValue(p); assert.ok(v0 > 0, 'an order counts in the company value');
  while (s.hour < ready + 730 * 2) { s.step(); p.cash = 20_000_000; p.incidents = []; }
  assert.equal(t.dam, 4); assert.equal(t.damOrders, undefined);
  // Two whole months of fee: 1 MW × fee / 12 each, booked as fast reserve income.
  const y = s.year; const before = p.ledger[y].fast; const m = s.month; while (s.month === m) s.step(); const m2 = s.month; while (s.month === m2) s.step();
  if (s.year === y) assert.ok(Math.abs(p.ledger[y].fast - before - 2 * D.HYDRO.dam.fee / 12 * (1 + s.marketBonus(p))) < 2, `${p.ledger[y].fast - before}`);
  assert.ok(s.assetValue(p) >= D.batteryResale(s.year) - 1);
});

test('spring flood: only in wet years, in May and June; the chief calls once and pays per flexible MW', () => {
  const s = fresh(); const p = s.companies[0];
  let wet = 0; for (let y = 2013; y <= 2026; y++) if (s.waterOf(y) >= D.HYDRO.flood.wet) { wet = y; break; }
  assert.ok(wet, 'some wet year in the run');
  at(s, wet, 4); assert.ok(s.floodNow()); s.hydroTies(p).goodwill = 30; p.holdings.T04.freezer = 4;
  assert.equal(s.floodBlock(p), ''); const cash = p.cash; const pay = s.floodPay(p); const fat = p.fatigue.freezer;
  assert.ok(s.act(p, { type: 'hydro', kind: 'flood' })); assert.ok(p.cash - cash >= pay - 1 && pay >= D.HYDRO.flood.call.min);
  assert.ok(p.fatigue.freezer > fat, 'the customers are called extra hours');
  assert.equal(s.act(p, { type: 'hydro', kind: 'flood' }), false, 'once a season');
  at(s, wet, 6); assert.equal(s.floodNow(), false, 'over by July');
  const bot = s.companies[1]; bot.bot = () => []; s.year = wet; s.month = 4; assert.equal(s.floodBlock(bot), 'not for scripts'); assert.equal(s.damBlock(bot, 1), 'not for scripts');
});
