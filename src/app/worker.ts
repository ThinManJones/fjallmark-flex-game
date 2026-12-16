// Runs the simulation off the main thread and posts snapshots for drawing.
import { newGame, PLAYER_BOTS } from '../sim/bots.ts';
import * as D from '../sim/data.ts';
import type { Action, Simulation } from '../sim/sim.ts';
import type { Snapshot, ToWorker } from './protocol.ts';

let sim: Simulation | undefined; let seenIncident = 0; let seenOffer = 0; let seenOutcome = 0; let manual = true; let speed = 0; let carry = 0; let sent = 0; let last = performance.now();
const MONTH_START = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334];

function snapshot(s: Simulation, result?: { ok: boolean; action: Action }): Snapshot {
  const me = s.companies[0];
  const smalls = ['industry', 'freezer', 'heatpump', 'ev'] as const;
  const events = s.events.slice(sent); sent = s.events.length;
  return {
    hour: s.hour, year: Math.min(s.year, D.END_YEAR), month: s.month, day: s.dayOfYear - MONTH_START[s.month] + 1, hourOfDay: s.hourOfDay, finished: s.finished,
    temp: s.temp, wind: s.wind, price: { ...s.price }, loadRatio: { ...s.loadRatio },
    fastKrPerMwYear: s.fastPriceHour * 8760, fastSupplyMw: s.fastSupplyMw, fastOpen: s.reformOpen('fast'), localOpen: s.reformOpen('local'), reforms: s.reformList(),
    towns: s.towns.map((t) => {
      const freeSites = Object.fromEntries(smalls.map((a) => [a, s.year >= D.ASSETS[a].firstYear ? s.freeSites(t.spec.id, a) : 0]));
      return {
        id: t.spec.id, demandMw: t.demandMw, limitMw: t.limitMw, marketOpen: t.marketOpen, needMw: t.needMw, activeNow: t.activeNow, reinforceYear: t.reinforceYear,
        freeSites, freeMw: smalls.reduce((n, a) => n + freeSites[a] * D.ASSETS[a].mw, 0),
        mwByCompany: Object.fromEntries(s.companies.map((c) => [c.id, D.ASSET_TYPES.reduce((n, a) => n + c.holdings[t.spec.id][a] * D.ASSETS[a].mw, 0)])),
        holdings: Object.fromEntries(s.companies.map((c) => [c.id, { ...c.holdings[t.spec.id] }])),
        stress: t.stress, gridValue: s.gridValue(t.spec.id), goodwill: me.ops.goodwill[t.spec.id] ?? 0,
        estimate: Object.fromEntries(D.ASSET_TYPES.map((a) => [a, s.estimateYearly(t.spec.id, a, me)])) as Record<D.AssetType, number>,
        estimateByProduct: Object.fromEntries(D.ASSET_TYPES.map((a) => [a, s.estimateByProduct(t.spec.id, a, me)])) as Record<D.AssetType, Record<D.Product, number | null>>,
        localCeiling: D.LOCAL_MARKET.krPerMwSeason, localAnnounced: !!t.announced, conditionalOffered: s.conditionalOffered(t.spec.id), conditionalMw: s.conditionalMw(t.spec.id),
        pendingMine: Object.fromEntries(D.ASSET_TYPES.map((a) => [a, s.pending(me, a, t.spec.id)])) as Record<D.AssetType, number>,
      };
    }),
    companies: s.companies.map((c) => {
      const l = c.ledger[s.year] ?? c.ledger[s.year - 1];
      const income12 = l ? l.winter + l.tariff + l.fast + l.local + l.arbitrage : 0;
      return { id: c.id, name: c.name, cash: c.cash, mw: s.totalMw(c), sites: s.sites(c), batteries: s.count(c, 'battery'), staff: s.headcount(c), bankrupt: c.bankrupt, active: s.active(c), income12, value: s.companyValue(c), assetValue: s.assetValue(c), startYear: c.startYear, distressed: c !== me && s.distressed(c), takeoverPrice: c !== me && s.active(c) ? s.takeoverCost(c) : 0, ownersPrice: c !== me && s.active(c) ? s.takeoverPrice(c) : 0, orders: c.pipeline.reduce((n, p) => n + p.count, 0), acquiredBy: c.acquiredBy };
    }),
    player: { manual, staff: me.staff, staffRequired: s.staffRequired(me), recruitsLeft: Math.max(0, s.signCap(me) - me.recruitsThisMonth), team: me.team, candidates: me.candidates, headcount: s.headcount(me), opsCap: s.opsCap(me), signCap: s.signCap(me), wages: s.wageBill(me), feeFactor: s.feeFactor(me), marketBonus: s.marketBonus(me), payFrozen: me.payFrozen, backPay: me.backPay, frozenMonths: me.frozenMonths, outcome: manual ? me.outcome : undefined, creditLimit: s.creditLimit(me), creditNext: s.ratedCredit(me), interestRate: s.interestRate(me), clawbacks: me.stats.clawbacks, lobbyCost: s.lobbyCost(me), batteryPrice: D.batteryCapex(s.year), pipeline: me.pipeline, negotiations: me.negotiations, incidents: manual ? me.incidents : [], stats: { ...me.stats, peakMw: Math.max(me.stats.peakMw, s.totalMw(me)) }, autopilot: { has: s.has(me, 'autopilot'), on: !!me.autoAssign }, readyUntil: me.ops.readyUntil, pushUntil: me.ops.pushUntil,
      assign: Object.fromEntries(D.TOWNS.map((t) => [t.id, { ...me.assign[t.id], ...me.assignNext[t.id] }])) as Record<string, Record<D.AssetType, D.Product>>,
      assignNow: me.assign, bids: me.bids,
      locked: Object.fromEntries(D.TOWNS.map((t) => [t.id, Object.fromEntries(D.ASSET_TYPES.map((a) => [a, s.locked(me, t.id, a)]))])) as Record<string, Record<D.AssetType, boolean>>,
      techLeader: me.techLeader, research: me.research, perf: me.perf, batteryResale: D.batteryResale(s.year), releaseFeeShare: D.RELEASE_FEE_SHARE, ledgers: me.ledger, cashAtYearEnd: me.cashAtYearEnd },
    tenders: s.tenders, winterCeiling: D.WINTER_RESERVE.krPerMwSeason, winterNeedMw: D.WINTER_RESERVE.mwBoughtByZone, research: s.researchView(me),
    result, events,
    ending: me.acquiredBy ? { kind: 'sold', buyer: me.acquiredBy, price: me.soldFor } : s.finished ? { kind: 'finished' } : undefined,
  };
}

self.onmessage = (e: MessageEvent<ToWorker>) => {
  const m = e.data;
  if (m.type === 'start') { manual = !PLAYER_BOTS[m.strategy]; sim = newGame(m.seed, PLAYER_BOTS[m.strategy]?.bot, m.name || undefined, m.difficulty ?? 'medium'); sent = 0; carry = 0; seenIncident = 0; seenOffer = 0; seenOutcome = 0; sim.step(); postMessage(snapshot(sim)); }
  else if (m.type === 'act') { if (sim && !sim.finished) { const ok = sim.act(sim.companies[0], m.action); seenOutcome = sim.companies[0].outcome?.id ?? seenOutcome; postMessage(snapshot(sim, { ok, action: m.action })); } }
  else if (m.type === 'dev') { if (import.meta.env.DEV && sim) { new Function('sim', 'D', m.fn)(sim, D); postMessage(snapshot(sim)); } }
  else speed = m.hoursPerSecond;
};

setInterval(() => {
  const now = performance.now(); const dt = Math.min(0.25, (now - last) / 1000); last = now;
  if (!sim || sim.finished || sim.companies[0].acquiredBy || speed <= 0) return;
  carry += speed * dt;
  const n = Math.min(Math.floor(carry), 1500); carry -= Math.floor(carry);
  if (n <= 0) return;
  // A new event that needs a decision stops the clock, so it cannot rush past at Month speed.
  let stopped = false;
  for (let i = 0; i < n && !sim.finished && !sim.companies[0].acquiredBy; i++) {
    sim.step();
    const inc = sim.companies[0].incidents; const newest = inc.length ? inc[inc.length - 1].id : 0;
    // A rival's offer to one of the player's customers stops the clock too.
    const offer = sim.companies[0].negotiations.reduce((m, x) => Math.max(m, x.id), 0);
    // So does a decision that the deadline took for the player.
    const out = sim.companies[0].outcome?.id ?? 0;
    if (manual && (newest > seenIncident || offer > seenOffer || out !== seenOutcome)) { seenIncident = Math.max(seenIncident, newest); seenOffer = Math.max(seenOffer, offer); seenOutcome = out; stopped = true; speed = 0; carry = 0; break; }
  }
  const snap = snapshot(sim); if (stopped) snap.autoPaused = true; postMessage(snap);
}, 50);
