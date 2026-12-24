import test from 'node:test';
import assert from 'node:assert/strict';
import { type DsoCard, dsoAct, dsoLeague, dsoView, equity, newGridGame, damTowns, debtLimit, hydroNow, organicMw, playerGrid, promisedMw, queueMw, requestKind, upgradeUtility } from '../src/sim/dso.ts';
import { GRID_TECH, GRID_TECH_IDS, NO_ROOM } from '../src/sim/dsoResearch.ts';
import { PEER_MOVES, peerMoves } from '../src/sim/dsoPeers.ts';
import * as D from '../src/sim/data.ts';
import * as G from '../src/sim/dsoData.ts';
import { loanHistory } from '../src/sim/dsoYears.ts';
import { breakRisk, conditionOf, sizeCost } from '../src/sim/dsoTrafo.ts';
import { clueOf, SPOT_IDS } from '../src/sim/dsoVisits.ts';
import { marketDepth } from '../src/sim/dsoMarket.ts';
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
  until(r, D.END_YEAR + 1);
  assert.ok(r.utility!.bankrupt, 'the lenders stop it');
  const idle = newGridGame(1); until(idle, 2024);
  assert.ok(queueMw(idle, idle.utility!) > 20, 'customers wait when nobody builds or buys flexibility');
});

test('dso: paper requests never connect; real ones do and add load', () => {
  const sim = newGridGame(5); until(sim, D.END_YEAR + 1);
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
  until(sim, D.END_YEAR + 1);
  const league = dsoLeague(sim);
  assert.equal(league.length, 6); assert.equal(league.filter((r) => r.you).length, 1);
  const r = newGridGame(1); until(r, 2012, 1);
  for (const t of r.towns) dsoAct(r, { type: 'reinforce', town: t.spec.id });
  until(r, D.END_YEAR + 1);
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

/** Plays on until a card of this kind is waiting (or the run ends). */
const cardOf = (sim: Simulation, kind: string, year = 2026) => {
  const h = (year - 2012) * 8760;
  for (;;) { const c = sim.utility!.cards.find((x) => x.kind === kind); if (c || sim.finished || sim.hour > h) return c; sim.step(); }
};

test('dso: a big request asks you; a flexible agreement connects a real one at once, a paper one withdraws', () => {
  let real = 0, paper = 0;
  for (let seed = 1; seed <= 12 && !(real && paper); seed++) {
    const sim = newGridGame(seed); const u = sim.utility!;
    const first = cardOf(sim, 'request'); assert.ok(first, `seed ${seed} has a big request`);
    // The first one is always real: put it in the queue on every other seed and take the next.
    if (seed % 2) dsoAct(sim, { type: 'answer', id: first.id, choice: 'queue' }); const c = seed % 2 ? cardOf(sim, 'request') : first; if (!c) continue;
    assert.deepEqual(c.options.map((o) => o.key).sort(), ['cofund', 'flexible', 'queue']);
    if (dsoView(sim)!.cards.find((x) => x.id === c.id)!.options.find((o) => o.key === 'flexible')!.block) { assert.ok(!dsoAct(sim, { type: 'answer', id: c.id, choice: 'flexible' }), 'a blocked option cannot be picked'); continue; }
    const q = u.requests.find((x) => x.id === c.reqId)!; const fees = u.cur.fees;
    assert.ok(dsoAct(sim, { type: 'answer', id: c.id, choice: 'flexible' }));
    assert.ok(!u.cards.some((x) => x.id === c.id), 'the card is gone');
    if (q.real) { real++; assert.equal(q.status, 'connected'); assert.ok(q.flexible); assert.ok(u.cur.fees > fees, 'half the fee is paid'); }
    else { paper++; assert.equal(q.status, 'withdrawn'); }
  }
  assert.ok(real && paper, 'both kinds were seen');
});

test('dso: an unanswered card takes its fallback; a customer who pays part gets a transformer a year sooner', () => {
  const sim = newGridGame(5); const u = sim.utility!;
  const c = cardOf(sim, 'request')!; const q = u.requests.find((x) => x.id === c.reqId)!;
  while (u.cards.some((x) => x.id === c.id)) sim.step();
  assert.ok(sim.hour >= c.until, 'it stays until its deadline'); assert.equal(q.status, 'waiting', 'the fallback is the queue');
  for (let seed = 1; seed < 12; seed++) {
    const s = newGridGame(seed); const v = s.utility!; const d = cardOf(s, 'request')!;
    const r = v.requests.find((x) => x.id === d.reqId)!; const t = s.towns.find((x) => x.spec.id === d.town)!;
    if (!r.real || t.reinforceYear) continue;
    assert.ok(dsoAct(s, { type: 'answer', id: d.id, choice: 'cofund' }));
    const p = v.projects.find((x) => x.town === d.town)!; assert.ok(p, 'a transformer is on order');
    assert.equal(p.readyYear - p.orderedYear, 1 + G.REINFORCE.leadYears - G.COFUND.fasterYears);
    assert.equal(p.cost, d.options.find((o) => o.key === 'cofund')!.cost);
    return;
  }
  assert.fail('no real request on a town without a project');
});

test('dso: a peak tariff cuts the town peak from next year; waiting load is fined in December', () => {
  const sim = newGridGame(2); const u = sim.utility!; until(sim, 2013);
  const t = sim.towns.find((x) => x.spec.id === 'T04')!; const debt = u.debt;
  assert.ok(dsoAct(sim, { type: 'peakTariff', town: 'T04' }));
  assert.ok(!dsoAct(sim, { type: 'peakTariff', town: 'T04' }), 'only once');
  assert.equal(u.debt - debt, G.PEAK_TARIFF.krPerMwLimit * t.limitMw);
  assert.equal(organicMw(t, 2013, u), organicMw(t, 2013));
  assert.ok(Math.abs(organicMw(t, 2014, u) - organicMw(t, 2014) * (1 - G.PEAK_TARIFF.cut)) < 1e-9);
  until(sim, 2019);
  for (const y of u.books.slice(1)) assert.ok(Math.abs((y.penalty ?? 0) - y.queueMw * G.QUEUE_PENALTY.krPerMwYear) < 1, `${y.year} penalty`);
  assert.ok(u.books.some((y) => (y.penalty ?? 0) > 0), 'standing still costs money');
});

test('dso: storms and cold snaps ask for a decision; a save from before cards plays on', () => {
  const sim = newGridGame(4); const u = sim.utility!;
  const st = cardOf(sim, 'storm'); assert.ok(st?.storm, 'a long storm brings a card');
  const minutes = u.minutes; assert.ok(dsoAct(sim, { type: 'answer', id: st.id, choice: 'crews' }));
  assert.ok(u.minutes < minutes, 'extra crews shorten the outage');
  const cold = cardOf(sim, 'cold');
  if (cold) { assert.ok(dsoAct(sim, { type: 'answer', id: cold.id, choice: 'spot' })); assert.equal(u.townMode[cold.town]?.mode, 'spot'); }
  const old = newGridGame(6); until(old, 2013);
  const v = old.utility! as unknown as Record<string, unknown>;
  for (const k of ['cards', 'cardSeq', 'townMode', 'coldQuiet', 'peakTariff', 'buried', 'released', 'arrivals', 'matters', 'nextMatter']) delete v[k];
  const { sim: b } = loadGame(saveGame(old));
  assert.deepEqual(b.utility!.cards, []); assert.deepEqual(b.utility!.peakTariff, {});
  until(b, 2015); assert.equal(b.utility!.books.length, 3);
  upgradeUtility(b.utility!, b);
});

test('dso: Fjällkraft hydro near the dam is priced by the melt, counts as room and holds load off in winter', () => {
  const sim = newGridGame(3); const u = sim.utility!; until(sim, 2014, 6);
  const near = damTowns(sim); assert.equal(near.length, G.HYDRO_SUPPORT.towns);
  const far = sim.towns.find((t) => !near.includes(t.spec.id))!.spec.id;
  assert.ok(!dsoAct(sim, { type: 'hydro', town: far }), 'only towns near the dam');
  const view = dsoView(sim)!; const tv = view.towns.find((t) => t.id === near[0])!;
  assert.ok(tv.hydro && tv.hydro.mw > 0 && !tv.hydro.block); assert.ok(!view.towns.find((t) => t.id === far)!.hydro);
  const w = sim.waterOf(2014); const H = G.HYDRO_SUPPORT;
  assert.equal(tv.hydro.krPerMw, Math.round((H.wetKrPerMw + (H.dryKrPerMw - H.wetKrPerMw) * (1 - w)) / 1000) * 1000);
  const flex = u.cur.flex;
  assert.ok(dsoAct(sim, { type: 'hydro', town: near[0] })); assert.ok(!dsoAct(sim, { type: 'hydro', town: near[0] }), 'once a winter');
  assert.equal(u.cur.flex - flex, tv.hydro.mw * tv.hydro.krPerMw);
  assert.equal(hydroNow(sim, u, near[0]), 0, 'not before November');
  until(sim, 2014, 11); assert.equal(hydroNow(sim, u, near[0]), tv.hydro.mw); assert.ok((u.secured[near[0]] ?? 0) >= tv.hydro.mw, 'room next January');
  until(sim, 2015, 2); assert.equal(hydroNow(sim, u, near[0]), tv.hydro.mw, 'through March');
  until(sim, 2015, 3); assert.equal(hydroNow(sim, u, near[0]), 0);
});

test('dso: a wet melt brings a flood card near the dam; raising the switchgear keeps a town safe; a rush makes a transformer a year sooner', () => {
  let sim: Simulation | undefined;
  for (let seed = 1; seed < 30 && !sim; seed++) { const s = newGridGame(seed); for (let y = 2012; y <= 2018; y++) if (s.waterOf(y) >= 0.72) { until(s, y, 4); sim = s; break; } }
  assert.ok(sim, 'a seed with a wet year'); const u = sim.utility!;
  const c = u.cards.find((x) => x.kind === 'flood'); assert.ok(c, 'a flood card in May');
  assert.ok(damTowns(sim).includes(c.town));
  const wait = c.options.find((o) => o.key === 'wait')!; assert.ok(wait.odds! >= 0.4 && wait.odds! <= 0.75);
  assert.ok(dsoAct(sim, { type: 'answer', id: c.id, choice: 'raise' })); assert.ok(u.raised[c.town]);
  const t = sim.towns.find((x) => x.spec.id === 'T05')!;
  assert.ok(dsoAct(sim, { type: 'reinforce', town: 'T05' }));
  const p = u.projects.find((x) => x.town === 'T05')!; const ready = p.readyYear;
  assert.ok(dsoAct(sim, { type: 'rush', town: 'T05' })); assert.ok(!dsoAct(sim, { type: 'rush', town: 'T05' }), 'once');
  assert.equal(p.readyYear, ready - 1); assert.equal(t.reinforceYear, ready - 1);
  const rab = u.rab; until(sim, ready - 1, 1);
  assert.ok(u.rab >= rab + p.cost - 1, 'it joins the grid a year sooner, fully paid'); assert.ok(!u.projects.includes(p));
});

test('dso: the first year asks for decisions: a big customer in March that does not fit, everyday matters, a real storm in autumn', () => {
  for (let seed = 1; seed <= 6; seed++) {
    const sim = newGridGame(seed); const u = sim.utility!; const seen = new Map<number, string>(); const autumn: number[] = [];
    while (sim.year === 2012) { sim.step(); for (const c of u.cards) if (!seen.has(c.id)) { seen.set(c.id, c.kind); if (c.kind === 'storm' && sim.month >= 8) autumn.push(c.storm!.hours); } }
    const kinds = [...seen.values()]; assert.ok(kinds.length >= 4, `seed ${seed}: ${kinds}`);
    assert.equal(kinds.filter((k) => k === 'request').length, 1); assert.ok(kinds.filter((k) => k === 'matter').length >= 2); assert.ok(autumn.length, `seed ${seed}: an autumn storm`);
    const q = u.requests[0]; const t = sim.towns.find((x) => x.spec.id === q.town)!;
    assert.ok(q.real); assert.ok(q.mw + organicMw(t, 2013, u) > t.limitMw, 'it does not fit');
  }
});

test('dso: everyday matters do what they say', () => {
  const done = new Set<string>();
  for (let seed = 1; seed <= 8 && done.size < 8; seed++) {
    const sim = newGridGame(seed); const u = sim.utility!;
    while (!sim.finished && done.size < 8) {
      const c = cardOf(sim, 'matter'); if (!c) break;
      const t = sim.towns.find((x) => x.spec.id === c.town)!; const o = c.options[0]; const debt = u.debt, fees = u.cur.fees, load = promisedMw(u, c.town), minutes = u.minutes;
      assert.ok(c.options.some((x) => x.key === c.fallback && x.cost < 1e6), 'the fallback is cheap');
      if (dsoView(sim)!.cards.find((x) => x.id === c.id)!.options[0].block) { assert.ok(dsoAct(sim, { type: 'answer', id: c.id, choice: c.fallback })); continue; }
      assert.ok(dsoAct(sim, { type: 'answer', id: c.id, choice: o.key })); assert.ok(!u.cards.some((x) => x.id === c.id)); done.add(c.matter!);
      if (c.matter === 'bargain') { const p = u.projects.find((x) => x.town === c.town)!; assert.equal(p.cost, o.cost); assert.equal(t.reinforceYear, p.readyYear); }
      else if (c.matter === 'lend') assert.ok(u.cur.fees > fees);
      else assert.ok(Math.abs(u.debt - debt - o.cost) < 1, `${c.matter} costs what it says`);
      if (c.matter === 'spare') { assert.ok(Math.abs(load - promisedMw(u, c.town) - c.mw!) < 1e-6); assert.ok(organicMw(t, sim.year, u) < organicMw(t, sim.year)); }
      if (c.matter === 'bury') assert.ok(dsoView(sim)!.towns.find((x) => x.id === c.town)!.buried);
      if (c.matter === 'digger') assert.ok(u.minutes > minutes);
    }
  }
  assert.equal(done.size, 8, [...done].join());
});

test('dso: easy starts with more loan room and a kinder regulator, hard with less; the level is saved', () => {
  const [easy, medium, hard] = (['easy', 'medium', 'hard'] as const).map((level) => { const sim = newGridGame(3, { level }); until(sim, 2014); return sim; });
  const room = (s: Simulation) => debtLimit(s.utility!) - s.utility!.debt;
  assert.ok(room(easy) > room(medium) && room(medium) > room(hard) && room(hard) > 0);
  const v = (s: Simulation) => dsoView(s)!; assert.ok(v(easy).wacc > v(medium).wacc && v(medium).wacc > v(hard).wacc);
  const plain = newGridGame(3); until(plain, 2014); assert.deepEqual(plain.utility, medium.utility, 'medium is the default');
  for (const [s, k] of [[easy, 0.5], [hard, 1.5]] as const) for (const y of s.utility!.books) assert.ok(Math.abs((y.penalty ?? 0) - y.queueMw * G.QUEUE_PENALTY.krPerMwYear * k) < 1);
  const { sim: b, meta } = loadGame(saveGame(hard, 'hard')); assert.equal(meta.difficulty, 'hard'); assert.equal(dsoView(b)!.level, 'hard');
  assert.ok(dsoLeague(easy).filter((r) => !r.you).every((r, i) => r.value > dsoLeague(hard).filter((x) => !x.you).find((x) => x.name === r.name)!.value));
});

test('dso: a waiting customer can be offered a flexible agreement later, and it becomes firm once there is room', () => {
  const sim = newGridGame(2); const u = sim.utility!; const c = cardOf(sim, 'request')!; const id = c.reqId!; const q = u.requests.find((x) => x.id === id)!; assert.ok(q.real);
  assert.ok(!dsoAct(sim, { type: 'makeFirm', id }), 'not connected yet');
  dsoAct(sim, { type: 'answer', id: c.id, choice: 'queue' }); until(sim, 2013, 2);
  const fees = u.cur.fees; const queue = u.cur.queueMw; assert.equal(q.status, 'waiting'); assert.ok(queue >= q.mw);
  assert.ok(dsoAct(sim, { type: 'offerFlex', id })); assert.ok(q.flexible); assert.ok(!dsoAct(sim, { type: 'offerFlex', id }), 'once');
  assert.ok(Math.abs(queue - u.cur.queueMw - q.mw) < 1e-6, 'it leaves the queue');
  assert.ok(!dsoAct(sim, { type: 'makeFirm', id }), 'no room yet'); assert.equal(dsoView(sim)!.towns.find((t) => t.id === q.town)!.connected[0].block, 'No room yet');
  assert.ok(dsoAct(sim, { type: 'reinforce', town: q.town })); until(sim, 2017, 1);
  assert.ok(dsoAct(sim, { type: 'makeFirm', id })); assert.ok(!q.flexible); assert.equal(q.status, 'connected');
  const full = q.mw * G.REQUESTS.feeKrPerMw; assert.ok(u.books[1].fees >= fees + full * G.FLEX_AGREEMENT.feeShare - 1, 'half when it signs'); assert.ok(u.cur.fees >= full * (1 - G.FLEX_AGREEMENT.feeShare) - 1, 'the rest when it is firm');
  const open = cardOf(sim, 'request')!; if (!dsoView(sim)!.cards.find((x) => x.id === open.id)!.options.find((o) => o.key === 'flexible')!.block) { assert.ok(dsoAct(sim, { type: 'offerFlex', id: open.reqId! })); assert.ok(!u.cards.some((x) => x.id === open.id), 'its card goes too'); }
});

test('dso: storms never reach a town with buried lines', () => {
  const sim = newGridGame(4); const u = sim.utility!; for (const t of sim.towns.slice(1)) u.buried[t.spec.id] = true;
  const name = sim.towns[0].spec.name; const seen = new Set<number>();
  while (sim.year < 2018) { sim.step(); for (const c of u.cards) if (c.kind === 'storm' && !seen.has(c.id)) { seen.add(c.id); assert.ok(c.title.endsWith(` over ${name}`), c.title); assert.equal(c.storm!.towns, 1); } }
  assert.ok(sim.events.some((e) => /underground, and nobody notices/.test(e.text)));
});

test('dso: an open card never allows a second transformer in a town, or one that comes too late', () => {
  const sim = newGridGame(5); const u = sim.utility!; const c = cardOf(sim, 'request')!;
  assert.ok(dsoAct(sim, { type: 'reinforce', town: c.town }));
  assert.ok(dsoView(sim)!.cards.find((x) => x.id === c.id)!.options.find((o) => o.key === 'cofund')!.block, 'the open card knows about the order');
  assert.ok(!dsoAct(sim, { type: 'answer', id: c.id, choice: 'cofund' })); assert.equal(u.projects.filter((p) => p.town === c.town).length, 1);
  const late = newGridGame(5); until(late, D.END_YEAR - G.REINFORCE.leadYears, 1);
  assert.ok(!dsoAct(late, { type: 'reinforce', town: 'T08' }), 'ready only after the end');
});

test('dso: a transformer is paid in equal parts, and a peak tariff takes load already connected off the peak', () => {
  const sim = newGridGame(2); const u = sim.utility!; until(sim, 2013, 1); assert.ok(dsoAct(sim, { type: 'reinforce', town: 'T05' }));
  const p = u.projects.find((x) => x.town === 'T05')!; const parts: number[] = [];
  for (let m = 2; m < 12; m++) { const s = p.spent; until(sim, 2013, m); parts.push(p.spent - s); }
  assert.ok(Math.max(...parts) - Math.min(...parts) < p.cost * 0.002, parts.map(Math.round).join());
  const a = newGridGame(2), b = newGridGame(2); until(a, 2014, 6); until(b, 2014, 6); assert.ok(dsoAct(b, { type: 'peakTariff', town: 'T04' })); until(a, 2015, 1); until(b, 2015, 1);
  assert.ok(promisedMw(b.utility!, 'T04') < promisedMw(a.utility!, 'T04') * 0.97, 'the connected load falls');
});

test("dso: New Year's first hour reads 1 January, and news carries its month", () => {
  const sim = newGridGame(1); while (sim.hour < 8760) sim.step();
  assert.deepEqual([sim.year, sim.month, sim.dayOfYear], [2013, 0, 0]); assert.equal(sim.dateLabel(), '2013-01');
  until(sim, 2016); assert.ok(sim.events.every((e) => /^\d{4}-\d\d$/.test(e.date)), 'every date has the same form');
});

test('dso: storms come in kinds with different ways out; double shifts wear the crews out, and a favour makes neighbours come', () => {
  const kinds = new Set<string>(), ways = new Set<string>();
  for (const seed of [1, 2, 3]) {
    const sim = newGridGame(seed); const u = sim.utility!;
    while (sim.year < 2022) { sim.step(); for (const c of [...u.cards]) if (c.kind === 'storm') { kinds.add(c.storm!.kind!); assert.equal(c.options.length, 3); assert.equal(c.options[2].key, 'wait'); for (const o of c.options) ways.add(o.key); dsoAct(sim, { type: 'answer', id: c.id, choice: 'wait' }); } }
  }
  assert.deepEqual([...kinds].sort(), ['gale', 'ice', 'snow', 'thunder']); assert.equal(ways.size, 6);
  const until2 = (want: string): { sim: Simulation; card: DsoCard } => {
    for (let seed = 1; seed < 20; seed++) { const sim = newGridGame(seed); while (sim.year < 2018) { sim.step(); const c = sim.utility!.cards.find((x) => x.kind === 'storm' && x.options.some((o) => o.key === want)); if (c) return { sim, card: c }; } }
    throw new Error(`no storm with ${want}`);
  };
  const a = until2('overtime'); const ua = a.sim.utility!; const m = ua.minutes, spent = ua.cur.storms; assert.ok(dsoAct(a.sim, { type: 'answer', id: a.card.id, choice: 'overtime' }));
  assert.ok(ua.minutes < m && ua.cur.storms > spent && ua.tiredUntil! > a.sim.hour);
  const b = until2('neighbour'); const ub = b.sim.utility!; ub.favour = true; const cost = ub.cur.storms; const mb = ub.minutes;
  assert.ok(dsoAct(b.sim, { type: 'answer', id: b.card.id, choice: 'neighbour' })); assert.equal(ub.favour, undefined);
  assert.equal(ub.cur.storms > cost, ub.minutes < mb, 'a neighbour is paid only if its crews come');
});

test('dso: the loan of every year can be worked back from the books alone, as for years closed by older versions', () => {
  const sim = newGridGame(5); const u = sim.utility!; dsoAct(sim, { type: 'reinforce', town: 'T05' }); until(sim, 2017, 5);
  const real = loanHistory([...u.books, u.cur], u.debt); assert.equal(real[real.length - 1], u.debt); assert.deepEqual(real.slice(0, -1), u.books.map((y) => y.debt));
  const old = [...u.books, u.cur].map((y) => ({ ...y, debt: undefined })); loanHistory(old, u.debt).forEach((v, i) => assert.ok(Math.abs(v - real[i]) < 1, `year ${2012 + i}: ${v} against ${real[i]}`));
});

test('dso: a join bonus brings flexible customers into a town, and a provider bonus brings their offers to its tender', () => {
  const play = (boost: ('joinBonus' | 'providerBonus')[]) => {
    const sim = newGridGame(2); const u = sim.utility!; until(sim, 2016, 1); assert.ok(dsoAct(sim, { type: 'pilot' })); until(sim, 2018, 1); dsoAct(sim, { type: 'tender', town: 'T10', mw: 10 });
    const before = marketDepth(sim, 'T10').couldMw, flex = u.cur.flex; for (const type of boost) { assert.ok(dsoAct(sim, { type, town: 'T10' })); assert.equal(dsoAct(sim, { type, town: 'T10' }), false, 'not twice at once'); }
    const after = marketDepth(sim, 'T10').couldMw, paid = u.cur.flex - flex; until(sim, 2019, 11); return { before, after, paid, end: marketDepth(sim, 'T10') };
  };
  const none = play([]), join = play(['joinBonus']), both = play(['joinBonus', 'providerBonus']);
  assert.ok(join.after > join.before + 1.5 && join.paid > 0); assert.ok(join.end.signedMw > none.end.signedMw + 1); assert.ok((both.end.offeredMw ?? 0) > (none.end.offeredMw ?? 0) + 1);
});

test('dso: transformers age; a new one comes in three sizes, and a refurbishment takes years off once', () => {
  const sim = newGridGame(2); until(sim, 2012, 1); const u = sim.utility!;
  assert.deepEqual(Object.values(u.trafo).map((x) => x.built).sort(), [...G.TRAFO.builtYears], 'the same ten years, dealt to the towns');
  const old = sim.towns.find((t) => u.trafo[t.spec.id].built === 1966)!; const young = sim.towns.find((t) => u.trafo[t.spec.id].built === 2003)!;
  assert.equal(conditionOf(u.trafo[old.spec.id], 2012), 'worn'); assert.equal(breakRisk(u.trafo[young.spec.id], 2012), 0);
  assert.ok(dsoAct(sim, { type: 'refurbish', town: old.spec.id })); assert.ok(breakRisk(u.trafo[old.spec.id], 2012) < 0.02);
  assert.ok(!dsoAct(sim, { type: 'refurbish', town: old.spec.id }), 'only once'); assert.ok(!dsoAct(sim, { type: 'refurbish', town: young.spec.id }), 'a young one does not need it');
  const other = sim.towns.find((t) => u.trafo[t.spec.id].built === 1970)!; const l1 = old.limitMw, l2 = other.limitMw;
  assert.ok(sizeCost('same', l1) < sizeCost('mid', l1) && sizeCost('mid', l1) < sizeCost('big', l1));
  assert.ok(dsoAct(sim, { type: 'reinforce', town: old.spec.id, size: 'same' })); assert.ok(dsoAct(sim, { type: 'reinforce', town: other.spec.id, size: 'big' }));
  until(sim, 2014, 1); assert.equal(old.limitMw, l1); assert.equal(u.trafo[old.spec.id].built, 2014); assert.ok(!u.trafo[old.spec.id].refurbished);
  until(sim, 2016, 1); assert.ok(Math.abs(other.limitMw - l2 * 1.6) < 1e-9); assert.equal(u.trafo[other.spec.id].built, 2016);
  const v = dsoView(sim)!.towns.find((t) => t.id === other.spec.id)!.trafo; assert.equal(v.sizes.length, 3); assert.equal(v.wanted.length, D.END_YEAR - 2016 + 1); assert.equal(v.condition, 'sound');
});

test('dso: an old transformer breaks down; you repair it, hire one, or replace it for good', () => {
  let seen = 0;
  for (let seed = 1; seed <= 8 && seen < 3; seed++) {
    const sim = newGridGame(seed); const u = sim.utility!; const c = cardOf(sim, 'breakdown', 2022); if (!c) continue;
    const t = sim.towns.find((x) => x.spec.id === c.town)!; const x = u.trafo[c.town]; const choice = ['repair', 'hire', 'replace'][seen++]; const { minutes } = u; const { storms } = u.cur; const limit = t.limitMw;
    assert.ok(x.built < 2012 - 15); assert.deepEqual(c.options.map((o) => o.key), ['repair', 'hire', 'replace']);
    assert.ok(dsoAct(sim, { type: 'answer', id: c.id, choice })); assert.ok(u.cur.storms > storms); assert.equal(u.minutes > minutes, choice === 'repair', 'only a repair on site keeps the town dark longer');
    assert.ok(x.soundUntil! >= sim.hour + 300 * 24, 'it holds for a while');
    if (choice === 'replace') { const ready = t.reinforceYear!; assert.ok(ready <= sim.year + 2); until(sim, ready, 1); assert.equal(t.limitMw, limit); assert.equal(u.trafo[c.town].built, ready); }
  }
  assert.equal(seen, 3, 'breakdowns happen');
});

test('dso: a game saved before transformers had an age gets one', () => {
  const a = newGridGame(3); until(a, 2016, 1); const { sim: b } = loadGame(saveGame(a)); const u = b.utility!;
  delete (u as Partial<typeof u>).trafo; b.towns[0].limitMw *= 1.3; upgradeUtility(u, b);
  assert.equal(Object.keys(u.trafo).length, 10); assert.ok(u.trafo[b.towns[0].spec.id].built >= 2012); b.step();
});

test('dso: you look into a waiting customer; the signs lean the right way, and striking off a serious one costs you', () => {
  let good = [0, 0], n = [0, 0], struck = 0, wrong = 0;
  for (let seed = 1; seed <= 6; seed++) {
    const sim = newGridGame(seed); until(sim, 2020, 11); const u = sim.utility!;
    for (const q of u.requests) for (const s of SPOT_IDS) { const i = q.real ? 1 : 0; n[i]++; if (clueOf(sim.seed, q, s).good) good[i]++; }
    for (const q of u.requests.filter((x) => x.status === 'waiting').slice(0, 3)) {
      assert.ok(!dsoAct(sim, { type: 'strike', id: q.id }), 'look first');
      assert.ok(dsoAct(sim, { type: 'look', id: q.id, spot: 'bank' })); assert.ok(!dsoAct(sim, { type: 'look', id: q.id, spot: 'bank' }), 'once each'); assert.ok(dsoAct(sim, { type: 'look', id: q.id, spot: 'others' }));
      assert.ok(!dsoAct(sim, { type: 'look', id: q.id, spot: 'ground' }), 'two questions');
      const v = dsoView(sim)!.towns.flatMap((t) => t.requests).find((x) => x.id === q.id)!.look!; assert.equal(v.clues.length, 2); assert.equal(v.left, 0); assert.ok(v.serious > 0 && v.serious <= 1); if (v.serious === 1) assert.ok(q.real, 'only a serious one waits this long');
      const { debt } = u; const queued = queueMw(sim, u); assert.ok(dsoAct(sim, { type: 'strike', id: q.id }));
      if (q.real) { wrong++; assert.equal(q.status, 'waiting'); assert.ok(u.debt > debt); assert.ok(!dsoAct(sim, { type: 'strike', id: q.id }), 'it has proved itself'); }
      else { struck++; assert.equal(q.status, 'withdrawn'); assert.equal(u.debt, debt); assert.ok(queueMw(sim, u) < queued); }
    }
  }
  assert.ok(good[1] / n[1] > good[0] / n[0] + 0.2, `${good} of ${n}`); assert.ok(struck && wrong);
});

test('dso: the director\'s background gives a steady edge', () => {
  const run = (director?: G.DirectorPerk) => { const sim = newGridGame(3, director ? { director } : {}); until(sim, 2013, 1); return sim; };
  const [plain, banker, lineman, pioneer, dealer] = [run(), run('banker'), run('lineman'), run('pioneer'), run('dealer')]; const v = (s: Simulation) => dsoView(s)!; const old = (s: Simulation) => v(s).towns[0];
  assert.ok(v(banker).interestRate < v(plain).interestRate); assert.ok(banker.utility!.debt < plain.utility!.debt);
  assert.ok(lineman.utility!.books[0].saidi < plain.utility!.books[0].saidi); assert.ok(old(lineman).trafo.refurbish.cost < old(plain).trafo.refurbish.cost);
  assert.ok(old(pioneer).peakTariffCost < old(plain).peakTariffCost); assert.ok(v(pioneer).peakCut > v(plain).peakCut); assert.ok(v(pioneer).pilotCost < v(plain).pilotCost);
  assert.equal(loadGame(saveGame(dealer)).sim.utility!.director, 'dealer'); assert.equal(v(plain).director, undefined);
});

test('dso: drawing up a flexible agreement costs the same for a serious customer and one on paper', () => {
  let real = 0, paper = 0;
  for (let seed = 1; seed <= 8 && !(real && paper); seed++) {
    const sim = newGridGame(seed); until(sim, 2018, 3); const u = sim.utility!;
    for (const q of u.requests.filter((x) => x.status === 'waiting')) {
      const { opex } = u.cur; if (!dsoAct(sim, { type: 'offerFlex', id: q.id })) continue;
      assert.equal(u.cur.opex - opex, G.FLEX_AGREEMENT.drawUpKr); if (q.real) real++; else { paper++; assert.equal(q.status, 'withdrawn'); }
    }
  }
  assert.ok(real && paper);
});

test('dso: research runs one project at a time, follows its chains, and changes how the grid works', () => {
  const sim = newGridGame(3); const plain = newGridGame(3); const u = sim.utility!; until(sim, 2012, 1); until(plain, 2012, 1);
  assert.ok(!dsoAct(sim, { type: 'research', id: 'selfheal' }), 'not yet'); assert.ok(!dsoAct(sim, { type: 'research', id: 'model' }), 'from 2013');
  const { debt } = u; assert.ok(dsoAct(sim, { type: 'research', id: 'sensors' })); assert.equal(u.debt - debt, GRID_TECH.sensors.cost); assert.ok(!dsoAct(sim, { type: 'research', id: 'switches' }), 'one at a time');
  const saved = loadGame(saveGame(sim)).sim.utility!; assert.deepEqual(saved.research, u.research);
  until(sim, 2013, 1); until(plain, 2013, 1); assert.deepEqual(u.research!.done, ['sensors']);
  const risk = (s: Simulation) => dsoView(s)!.towns.reduce((n, t) => n + t.trafo.risk, 0); assert.ok(risk(sim) < risk(plain) * 0.7);
  // In use from here on: more load on every transformer, a larger one a year sooner, and more on flexible agreements.
  const t = sim.towns[0]; const limit = t.limitMw; const view = dsoView(sim)!.towns[0]; const mid = view.trafo.sizes.find((x) => x.size === 'mid')!.readyYear;
  u.research = { done: ['sensors', 'model', 'map', 'control'], runs: [{ id: 'rating', startHour: sim.hour, readyHour: sim.hour + 24 }] }; until(sim, 2013, 2);
  assert.ok(Math.abs(t.limitMw / limit - 1.05) < 1e-9); const v = dsoView(sim)!; assert.equal(v.towns[0].trafo.sizes.find((x) => x.size === 'mid')!.readyYear, mid - 1); assert.equal(v.flexShare, 0.4);
  assert.ok(dsoAct(sim, { type: 'reinforce', town: t.spec.id })); assert.equal(t.reinforceYear, mid - 1);
});

test('dso: the task force has three desks, leads research beside the consultants, and does a daily job', () => {
  const sim = newGridGame(3); const u = sim.utility!; until(sim, 2013, 1); const desk = (role: string) => dsoView(sim)!.force.list.find((d) => d.role === role)!;
  const offers = dsoView(sim)!.force.list.flatMap((d) => d.offers); assert.equal(offers.length, 8); assert.equal(new Set(offers.map((m) => m.name.split(' ')[0])).size, 8, 'eight different people'); assert.deepEqual(dsoView(sim)!.force.list.flatMap((d) => d.offers), offers, 'the same people all year');
  // Consultants take one project; a data analyst takes over the sensors row and frees them for another.
  assert.ok(dsoAct(sim, { type: 'research', id: 'sensors' })); assert.ok(!dsoAct(sim, { type: 'research', id: 'switches' }));
  const plain = dsoView(sim)!.towns.reduce((n, t) => n + t.trafo.risk, 0); assert.ok(dsoAct(sim, { type: 'hireForce', role: 'data', own: false })); assert.ok(dsoView(sim)!.towns.reduce((n, t) => n + t.trafo.risk, 0) < plain);
  assert.equal(u.research!.runs[0].led, true); assert.ok(dsoAct(sim, { type: 'research', id: 'switches' })); assert.ok(!dsoAct(sim, { type: 'research', id: 'model' }), 'consultants are busy');
  const months = dsoView(sim)!.research.items.find((x) => x.id === 'model')!.months; const room = dsoView(sim)!.towns[0].roomMw;
  assert.ok(dsoAct(sim, { type: 'hireForce', role: 'planner', own: true })); assert.ok(!dsoAct(sim, { type: 'hireForce', role: 'planner', own: false }), 'one of each'); assert.ok(dsoView(sim)!.research.items.find((x) => x.id === 'model')!.months < months); assert.ok(dsoView(sim)!.towns[0].roomMw > room);
  assert.ok(dsoAct(sim, { type: 'research', id: 'model' })); assert.equal(u.research!.runs.length, 3);
  assert.ok(dsoAct(sim, { type: 'hireForce', role: 'flexdev', own: true })); assert.equal(dsoView(sim)!.drawUpKr, 0); assert.ok(!dsoAct(sim, { type: 'hireForce', role: 'automation', own: true }), 'three desks');
  assert.deepEqual(loadGame(saveGame(sim)).sim.utility!.force, u.force);
  assert.ok(dsoAct(sim, { type: 'leaveForce', role: 'data' })); assert.equal(u.research!.runs.find((x) => x.id === 'sensors')!.led, undefined); assert.equal(desk('data').offers.length, 2);
  u.research!.done.push('sensors', 'selfheal', 'map', 'drones'); assert.equal(dsoView(sim)!.force.desks, 4);
  const own = u.force!.members.find((m) => m.role === 'planner')!; until(sim, 2016, 2); assert.equal(own.pips, 2, 'three years on the job');
});

test('dso: a flex developer wins over customers in one town at a time, and people from outside get offers', () => {
  const sim = newGridGame(2); const u = sim.utility!; until(sim, 2016, 1); dsoAct(sim, { type: 'pilot' }); assert.ok(dsoAct(sim, { type: 'hireForce', role: 'flexdev', own: false })); assert.ok(dsoAct(sim, { type: 'post', town: 'T03' }));
  const could = dsoView(sim)!.towns.find((t) => t.id === 'T03')!.market.couldMw; until(sim, 2017, 1); assert.ok(u.boost.T03.dev! > 2); assert.ok(dsoView(sim)!.towns.find((t) => t.id === 'T03')!.market.couldMw > could);
  const c = cardOf(sim, 'offer')!; assert.ok(c, 'an offer comes in the end'); const { salary, name } = u.force!.members[0];
  assert.ok(dsoAct(sim, { type: 'answer', id: c.id, choice: 'raise' })); assert.ok(u.force!.members[0].salary > salary); assert.equal(u.force!.members[0].name, name);
  const c2 = cardOf(sim, 'offer'); if (c2) { assert.ok(dsoAct(sim, { type: 'answer', id: c2.id, choice: 'go' })); assert.equal(u.force!.members.length, 0); }
});

test('dso: a game saved with one research project at a time carries on', () => {
  const sim = newGridGame(3); until(sim, 2012, 2); const u = sim.utility!; (u as { research?: unknown }).research = { done: ['switches'], active: { id: 'sensors', startHour: 0, readyHour: sim.hour + 48 } };
  upgradeUtility(u, sim); assert.equal(u.research!.runs.length, 1); until(sim, 2012, 3); assert.deepEqual(u.research, { done: ['switches', 'sensors'], runs: [] });
});

test('dso: the control room has room for seven of the twelve projects, and an older game keeps the ones it has', () => {
  const sim = newGridGame(2); until(sim, 2019, 1); const u = sim.utility!; u.research = { done: ['switches', 'selfheal', 'sensors', 'rating', 'model', 'drones'], runs: [] };
  assert.ok(dsoAct(sim, { type: 'research', id: 'map' })); const items = dsoView(sim)!.research.items; for (const id of ['islands', 'forecast', 'control']) assert.equal(items.find((x) => x.id === id)!.block, NO_ROOM);
  assert.equal(items.find((x) => x.id === 'map')!.block, 'Under way'); assert.ok(!dsoAct(sim, { type: 'research', id: 'forecast' }));
  u.research = { done: [...GRID_TECH_IDS], runs: [] }; const back = loadGame(saveGame(sim)).sim.utility!; assert.equal(back.research!.done.length, GRID_TECH_IDS.length);
});

test('dso: the projects of the 2020s change what their cards say', () => {
  const run = (done: string[]) => { const sim = newGridGame(2); until(sim, 2023, 0); const u = sim.utility!; u.research = { done: done as never, runs: [] }; const before = u.cur.reinvest; until(sim, 2023, 11); return { u, renewed: u.cur.reinvest - before }; };
  const plain = run([]), all = run(['islands', 'renewal', 'hubs']);
  assert.ok(Math.abs(all.renewed / plain.renewed - 0.92) < 0.005, 'renewal by condition'); assert.ok(all.u.minutes < plain.u.minutes, 'island operation');
  const mw = (x: typeof plain) => x.u.requests.filter((q) => q.year === 2023).map((q) => q.mw); assert.ok(mw(plain).length && mw(all).length === mw(plain).length); mw(plain).forEach((m, i) => assert.ok(Math.abs(mw(all)[i] - m * 0.8) < 0.11, `${mw(all)} ${mw(plain)}`));
});

test('dso: the closest companies answer whoever leads the table, each only so many times, and it moves the table', () => {
  const sim = newGridGame(4); until(sim, 2012, 2); const u = sim.utility!; u.research = { done: ['switches', 'drones', 'map'], runs: [] };
  const table = dsoLeague(sim); const led = [...table].map((r) => (r.you ? { ...r, total: 200, points: { value: 50, bill: 50, saidi: 50, queue: 50 } } : r)).sort((a, b) => b.total - a.total);
  assert.deepEqual(peerMoves(u, led, 2013), [], 'not before the third January'); assert.deepEqual(peerMoves(u, [...led].reverse(), 2018), [], 'nor when you are behind');
  const L = PEER_MOVES.level.medium; const all: ReturnType<typeof peerMoves> = [];
  for (let y = 2014; y <= 2026; y++) { const now = peerMoves(u, led, y); assert.ok(now.length <= L.movers); all.push(...now); u.peerMoves = [...all]; }
  assert.equal(new Set(all.map((m) => m.text)).size, all.length, 'never the same move twice'); for (const m of all) assert.ok(all.filter((x) => x.name === m.name).length <= L.most); assert.ok(all.length >= 4);
  assert.ok(all.some((m) => m.tech), 'somebody copies your research'); const after = dsoLeague(sim); const m = all[0]; const row = (rows: typeof table, name: string) => rows.find((r) => r.name === name)!;
  assert.ok(row(after, m.name).total > row(table, m.name).total); assert.ok(row(after, m.name).moves!.length > 0); assert.deepEqual(loadGame(saveGame(sim)).sim.utility!.peerMoves, u.peerMoves);
  assert.ok(PEER_MOVES.level.easy.most < L.most && L.most < PEER_MOVES.level.hard.most);
});
