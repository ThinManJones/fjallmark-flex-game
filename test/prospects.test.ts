import test from 'node:test';
import assert from 'node:assert/strict';
import * as D from '../src/sim/data.ts';
import { Simulation } from '../src/sim/sim.ts';
import { prospect, CARES, type Care, type SiteAsset } from '../src/sim/prospects.ts';
import { loadGame, saveGame } from '../src/sim/save.ts';
import { newGame, PLAYER_BOTS } from '../src/sim/bots.ts';

/** A hand-run company with money and no surprise events. */
const fresh = (seed = 3) => { const sim = new Simulation({ seed, companies: [{ id: 'player', name: 'You', cash: 20_000_000 }, { id: 'fjordflex', name: 'Fjordflex' }] }); for (const c of sim.companies) c.ops.last = { cold: 1e9, fault: 1e9, request: 1e9, dilemma: 1e9, bid: 1e9, raise: 1e9, chance: 1e9, qual: 1e9 }; sim.step(); return sim; };
const ASSETS: SiteAsset[] = ['industry', 'freezer', 'genset', 'heatpump', 'ev'];
const wrong = (c: Care): Care => CARES.find((x) => x !== c)!;

test('prospects: every customer has a name, a contact and a care, the same each time, and no name repeats in a town', () => {
  for (const t of D.TOWNS) {
    const names = new Set<string>(); const people = new Set<string>();
    for (const a of ASSETS) for (let i = 0; i < t.sites[a]; i++) {
      const p = prospect(t.id, a, i); assert.deepEqual(p, prospect(t.id, a, i));
      assert.ok(p.name && p.contact && p.role && p.line && CARES.includes(p.care));
      assert.ok(!names.has(p.name), `${p.name} twice in ${t.name}`); names.add(p.name);
      assert.ok(!people.has(p.contact), `${p.contact} twice in ${t.name}`); people.add(p.contact);
    }
  }
});

test('prospects: slots follow holdings and stay put when a rival signs', () => {
  const sim = fresh(); const [me, rival] = sim.companies;
  assert.ok(sim.act(me, { type: 'recruit', town: 'T04', asset: 'freezer', count: 2 }));
  const before = [...sim.slotOwners('T04', 'freezer')];
  assert.deepEqual(before.slice(0, 2), ['player', 'player']);
  assert.ok(sim.act(rival, { type: 'recruit', town: 'T04', asset: 'freezer', count: 1 }));
  const after = sim.slotOwners('T04', 'freezer');
  assert.deepEqual(after.slice(0, 2), ['player', 'player']); assert.equal(after.filter((x) => x === 'fjordflex').length, 1);
  // Giving one up frees one of the company's own slots; the rival keeps its customer.
  assert.ok(sim.act(me, { type: 'release', town: 'T04', asset: 'freezer', count: 1 }));
  const later = sim.slotOwners('T04', 'freezer');
  assert.equal(later.filter((x) => x === 'player').length, 1); assert.equal(later.indexOf('fjordflex'), after.indexOf('fjordflex'));
});

test('prospects: pitching to what the customer cares about wins far more often', () => {
  let right = 0, wrongYes = 0; const n = 300;
  for (let k = 0; k < n; k++) for (const good of [true, false]) {
    const sim = fresh(100 + k); const me = sim.companies[0]; const care = prospect('T04', 'freezer', 3).care;
    assert.ok(sim.act(me, { type: 'pitch', town: 'T04', asset: 'freezer', slot: 3, angle: good ? care : wrong(care) }));
    const yes = me.prospects!['T04:freezer:3'].last === 'yes'; if (good) right += +yes; else wrongYes += +yes;
  }
  assert.ok(right / n > 0.5 && wrongYes / n < 0.3, `${right} vs ${wrongYes} of ${n}`);
  const sim = fresh(); const me = sim.companies[0]; const care = prospect('T04', 'freezer', 3).care;
  assert.ok(sim.pitchOdds(me, 'T04', 'freezer', 3, care) - sim.pitchOdds(me, 'T04', 'freezer', 3, wrong(care)) > 0.3);
});

test('prospects: a visit uses the month\'s signings whatever the answer; held, cooling or unknown customers are refused', () => {
  const sim = fresh(); const me = sim.companies[0]; const cap = sim.signCap(me);
  assert.ok(cap < 8, `cap ${cap}`);
  let visits = 0; for (let slot = 0; slot < 8; slot++) if (sim.act(me, { type: 'pitch', town: 'T04', asset: 'freezer', slot, angle: 'savings' })) visits++;
  assert.equal(visits, cap); assert.equal(me.recruitsThisMonth, cap);
  assert.equal(sim.pitchBlock(me, 'T04', 'freezer', 7), 'no visits left this month');
  // Those who did not say yes cannot be seen again this month.
  const turned = Object.entries(me.prospects!).find(([, m]) => m.last !== 'yes');
  if (turned) { const slot = Number(turned[0].split(':')[2]); assert.equal(sim.pitchBlock(me, 'T04', 'freezer', slot), 'not ready to see you'); }
  const s2 = fresh(); const you = s2.companies[0]; const rival = s2.companies[1];
  assert.ok(s2.act(rival, { type: 'recruit', town: 'T04', asset: 'freezer', count: 1 }));
  const held = s2.slotOwners('T04', 'freezer').indexOf('fjordflex');
  assert.equal(s2.pitchBlock(you, 'T04', 'freezer', held), 'with a rival'); assert.equal(s2.act(you, { type: 'pitch', town: 'T04', asset: 'freezer', slot: held, angle: 'savings' }), false);
  assert.equal(s2.act(you, { type: 'pitch', town: 'T04', asset: 'freezer', slot: 99, angle: 'savings' }), false);
  you.prospects = { 'T04:freezer:5': { met: true, interest: 0.3, coolUntil: s2.hour + 1000, last: 'no' } };
  assert.equal(s2.pitchBlock(you, 'T04', 'freezer', 5), 'not ready to see you');
  // Scripts keep the old way of signing.
  (rival as { bot?: unknown }).bot = () => [];
  assert.equal(s2.act(rival, { type: 'pitch', town: 'T04', asset: 'freezer', slot: 6, angle: 'savings' }), false);
});

test('prospects: a yes signs exactly that customer, charges the fee and starts the lead time; meeting reveals what they care about', () => {
  for (let seed = 1; seed < 60; seed++) {
    const sim = fresh(seed); const me = sim.companies[0]; const care = prospect('T05', 'freezer', 4).care;
    assert.equal(sim.prospectList(me, 'T05').find((p) => p.asset === 'freezer' && p.slot === 4)!.care, null);
    const cash = me.cash; const fee = sim.signingFee(me, 'T05', 'freezer');
    assert.ok(sim.act(me, { type: 'pitch', town: 'T05', asset: 'freezer', slot: 4, angle: care }));
    const view = sim.prospectList(me, 'T05').find((p) => p.asset === 'freezer' && p.slot === 4)!;
    assert.equal(view.care, care); assert.ok(view.odds);
    if (me.prospects!['T05:freezer:4'].last !== 'yes') { assert.equal(me.cash, cash); continue; }
    assert.ok(Math.abs(cash - me.cash - fee) < 1); assert.equal(me.ledger[sim.year].recruit, -fee);
    assert.equal(sim.slotOwners('T05', 'freezer')[4], 'player'); assert.equal(sim.slotOwners('T05', 'freezer').filter((x) => x === 'player').length, 1);
    assert.equal(sim.pending(me, 'freezer', 'T05'), 1); assert.ok(view.pending); assert.equal(view.owner, 'player');
    return;
  }
  assert.fail('no yes in 59 tries');
});

test('prospects: a senior sales person reads what a customer cares about before the first visit', () => {
  const sim = fresh(); const me = sim.companies[0];
  assert.equal(sim.knowsCare(me, 'T04', 'ev', 1), false);
  sim.join(me, 'sales', 'senior');
  assert.equal(sim.knowsCare(me, 'T04', 'ev', 1), true);
});

test('sales: people have names, and closing skill varies by person and level', () => {
  const sim = fresh(); const juniors = Array.from({ length: 30 }, () => sim.candidate('sales', 'junior', 'steady')); const seniors = Array.from({ length: 30 }, () => sim.candidate('sales', 'senior', 'steady'));
  for (const m of [...juniors, ...seniors]) { assert.match(m.name ?? '', /^\S+ \S+$/); assert.ok(m.knack && m.close !== undefined); }
  const cj = juniors.map((m) => m.close!); const cs = seniors.map((m) => m.close!);
  assert.ok(Math.max(...cj) - Math.min(...cj) >= 0.05, 'juniors differ');
  assert.ok(cs.reduce((a, b) => a + b) / cs.length > cj.reduce((a, b) => a + b) / cj.length + 0.05, 'seniors close better on average');
  assert.ok(seniors.every((m) => m.reads) && juniors.some((m) => !m.reads));
  assert.equal(sim.candidate('operator').close, undefined);
});

test('sales: whoever you send decides the odds, uses their own visits, and gains experience from a yes', () => {
  const sim = fresh(); const me = sim.companies[0];
  const ace = sim.join(me, 'sales', 'senior'); ace.close = 0.2; ace.knack = 'freezer';
  const base = sim.baseOdds(me, 'T04', 'freezer', 0, 'savings');
  assert.ok(Math.abs(sim.pitchOdds(me, 'T04', 'freezer', 0, 'savings', ace.id) - Math.min(D.PITCH.maxYes, base + 0.2 + D.SALES.knack)) < 1e-9);
  assert.ok(Math.abs(sim.pitchOdds(me, 'T04', 'freezer', 0, 'savings') - Math.max(D.PITCH.minYes, base)) < 1e-9, 'a founder adds nothing');
  // The ace makes their own visits; the founders keep theirs.
  const founders = sim.foundersLeft(me); let made = 0;
  for (let slot = 0; slot < 12 && (ace.used ?? 0) < ace.signs; slot++) if (sim.act(me, { type: 'pitch', town: 'T04', asset: 'freezer', slot, angle: prospect('T04', 'freezer', slot).care, by: ace.id })) made++;
  assert.equal(made, ace.signs); assert.equal(sim.foundersLeft(me), founders);
  assert.equal(sim.act(me, { type: 'pitch', town: 'T04', asset: 'industry', slot: 0, angle: 'savings', by: ace.id }), false, 'no visits left for them');
  assert.ok((ace.won ?? 0) > 0, 'the ace closed at least one');
  // A new month gives the visits back.
  const m0 = sim.month; while (sim.month === m0) sim.step(); assert.equal(ace.used ?? 0, 0);
});

test('sales: staff saved before names and skills get the same ones back on load', () => {
  const sim = fresh(); const me = sim.companies[0]; const m = sim.join(me, 'sales', 'junior');
  const old = JSON.parse(saveGame(sim)); for (const x of old.state.companies[0].team) { delete x.name; delete x.close; delete x.knack; delete x.reads; }
  const back = loadGame(JSON.stringify(old)).sim.companies[0].team[0];
  assert.equal(back.name, m.name); assert.equal(back.close, m.close); assert.equal(back.knack, m.knack); assert.equal(back.reads, m.reads);
});

test('prospects: slots and what you know survive a save, and a save from before them loads', () => {
  const sim = fresh(); const me = sim.companies[0];
  assert.ok(sim.act(me, { type: 'pitch', town: 'T04', asset: 'freezer', slot: 2, angle: 'green' }));
  const back = loadGame(saveGame(sim)).sim; const you = back.companies[0];
  assert.deepEqual(you.prospects, me.prospects); assert.deepEqual(back.slotOwners('T04', 'freezer'), sim.slotOwners('T04', 'freezer'));
  const old = JSON.parse(saveGame(sim)); delete old.state.companies[0].prospects; for (const t of old.state.towns) delete t.slots; delete old.state.pitchRng;
  const b2 = loadGame(JSON.stringify(old)).sim; const y2 = b2.companies[0];
  assert.equal(b2.slotOwners('T04', 'freezer').filter((x) => x === 'player').length, y2.holdings.T04.freezer + b2.pending(y2, 'freezer', 'T04'));
  assert.equal(b2.prospectList(y2, 'T04').length, Object.values(D.TOWNS.find((t) => t.id === 'T04')!.sites).reduce((a, b) => a + b, 0));
  assert.ok(b2.act(y2, { type: 'pitch', town: 'T04', asset: 'freezer', slot: 6, angle: 'savings' }));
});

test('prospects: pitches have their own dice, so a scripted game is unchanged by them', () => {
  const run = () => { const s = newGame(2, PLAYER_BOTS.careful.bot); while (s.year < 2016) s.step(); return s.companies.map((c) => Math.round(c.cash)); };
  assert.deepEqual(run(), run());
});

test('hot towns: later years and strained transformers make customers keener and rivals dearer to fend off', () => {
  const sim = fresh(); const me = sim.companies[0]; const t = sim.towns.find((x) => x.spec.id === 'T04')!;
  t.stress = 0.7; const cold = sim.heat('T04'); const oddsCold = sim.baseOdds(me, 'T04', 'freezer', 0, 'savings');
  t.stress = 1.2; const hot = sim.heat('T04'); const oddsHot = sim.baseOdds(me, 'T04', 'freezer', 0, 'savings');
  assert.ok(cold < 0.01 && hot >= 0.5, `${cold} ${hot}`);
  assert.ok(Math.abs(oddsHot - oddsCold - D.HEAT.pitch * hot) < 1e-9, 'a strained town adds to the odds');
});
