// Runs the simulation off the main thread and posts snapshots for drawing.
import { ventureViews } from '../sim/ventures.ts';
import { raidTown } from '../sim/fightback.ts';
import { newGame, PLAYER_BOTS } from '../sim/bots.ts';
import * as D from '../sim/data.ts';
import { goalPerks, goalViews } from '../sim/goals.ts';
import type { Action, Simulation } from '../sim/sim.ts';
import type { MarketingSnap, SaveMessage, Snapshot, ToWorker } from './protocol.ts';
import { loadGame, readSaveMeta, saveGame } from '../sim/save.ts';
import { autumnPause, dsoAct, dsoView, newGridGame } from '../sim/dso.ts';

let sim: Simulation | undefined; let seenCard = 0; let seenIncident = 0; let seenOffer = 0; let seenOutcome = 0; let manual = true; let speed = 0; let carry = 0; let sent = 0; let last = performance.now();
/** Save state: the difficulty the run was started at, the month last saved, and whether the run has ended (its save is then dropped). */
let difficulty: D.Difficulty = 'medium'; let savedMonth = -1; let ended = false; let keep = false;
/** The clock stops: the timeline ended, the player's company was sold, or the grid company went bankrupt. */
function over(s: Simulation): boolean { return s.finished || (s.utility ? s.utility.bankrupt : !!s.companies[0].acquiredBy); }
function autosave(force = false): void {
  if (!sim || !manual || !keep) return;
  if (over(sim) || (!sim.utility && sim.companies[0].bankrupt)) { if (!ended) { ended = true; postMessage({ save: null, role: sim.role } satisfies SaveMessage); } return; }
  const k = sim.year * 12 + sim.month; if (!force && k === savedMonth) return; savedMonth = k;
  postMessage({ save: saveGame(sim, difficulty) } satisfies SaveMessage);
}
const MONTH_START = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334];

function snapshot(s: Simulation, result?: { ok: boolean; action: Action }): Snapshot {
  const me = s.companies[0];
  const smalls = D.SITE_TYPES;
  const events = s.events.slice(sent); sent = s.events.length;
  return {
    hour: s.hour, year: Math.min(s.year, D.END_YEAR), month: s.month, day: s.dayOfYear - MONTH_START[s.month] + 1, hourOfDay: s.hourOfDay, finished: s.finished,
    temp: s.temp, wind: s.wind, price: { ...s.price }, loadRatio: { ...s.loadRatio }, crisis: s.crisis(),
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
        heat: s.heat(t.spec.id), estimateByProduct: Object.fromEntries(D.ASSET_TYPES.map((a) => [a, s.estimateByProduct(t.spec.id, a, me)])) as Record<D.AssetType, Record<D.Product, number | null>>,
        localCeiling: D.LOCAL_MARKET.krPerMwSeason, localAnnounced: !!t.announced, conditionalOffered: s.conditionalOffered(t.spec.id), conditionalMw: s.conditionalMw(t.spec.id),
        prospects: s.prospectList(me, t.spec.id), plots: s.plotView(me, t.spec.id),
        pendingMine: Object.fromEntries(D.ASSET_TYPES.map((a) => [a, s.pending(me, a, t.spec.id)])) as Record<D.AssetType, number>,
      };
    }),
    companies: s.companies.map((c) => {
      const l = c.ledger[s.year] ?? c.ledger[s.year - 1];
      const income12 = l ? l.winter + l.tariff + l.fast + l.local + l.conditional + l.arbitrage + (l.ventures ?? 0) : 0;
      return { id: c.id, name: c.name, cash: c.cash, mw: s.totalMw(c), sites: s.sites(c), batteries: s.count(c, 'battery'), staff: s.headcount(c), bankrupt: c.bankrupt, active: s.active(c), income12, value: s.companyValue(c), assetValue: s.assetValue(c), startYear: c.startYear, distressed: c !== me && s.distressed(c), takeoverPrice: c !== me && s.active(c) ? s.takeoverCost(c) : 0, ownersPrice: c !== me && s.active(c) ? s.takeoverPrice(c) : 0, orders: c.pipeline.reduce((n, p) => n + p.count, 0), acquiredBy: c.acquiredBy };
    }),
    player: { manual, ...(me.founder ? { founder: me.founder } : {}), marketing: Object.fromEntries(D.TOWNS.map((t) => { const m = me.marketing?.[t.id]; return [t.id, { loyalUntil: m?.loyalUntil ?? 0, brandUntil: m?.brandUntil ?? 0, doors: s.doorsLeft(me, t.id), goodwill: me.ops.goodwill[t.id] ?? 0,
      options: Object.fromEntries(D.MARKETING_KINDS.map((k) => [k, { cost: s.marketingCost(me, k), block: s.marketingBlock(me, t.id, k), nextHour: m?.next[k] ?? 0 }])) as MarketingSnap['options'] }]; })), staff: me.staff, staffRequired: s.staffRequired(me), recruitsLeft: Math.min(Math.max(0, s.signCap(me) - me.recruitsThisMonth), s.foundersLeft(me) + me.team.reduce((n, m) => n + (m.role === 'sales' ? Math.max(0, m.signs - (m.used ?? 0)) : 0), 0)), foundersLeft: s.foundersLeft(me), team: me.team, candidates: me.candidates, headcount: s.headcount(me), opsCap: s.opsCap(me), signCap: s.signCap(me), wages: s.wageBill(me), feeFactor: s.feeFactor(me), techFees: Object.fromEntries(D.ASSET_TYPES.map((a) => [a, s.techFees(me, a)])) as Record<D.AssetType, number>, researchFactor: s.researchFactor(me), researchSlots: s.researchSlots(me), marketBonus: s.marketBonus(me), payFrozen: me.payFrozen, backPay: me.backPay, frozenMonths: me.frozenMonths, outcome: manual ? me.outcome : undefined, creditLimit: s.creditLimit(me), creditNext: s.ratedCredit(me), interestRate: s.interestRate(me), clawbacks: me.stats.clawbacks, lobbyCost: s.lobbyCost(me), batteryPrice: D.batteryCapex(s.year), pipeline: me.pipeline, negotiations: me.negotiations, incidents: manual ? me.incidents : [], stats: { ...me.stats, peakMw: Math.max(me.stats.peakMw, s.totalMw(me)) }, autopilot: { has: s.has(me, 'optimizer'), on: !!me.autoAssign }, readyUntil: me.ops.readyUntil, pushUntil: me.ops.pushUntil,
      assign: Object.fromEntries(D.TOWNS.map((t) => [t.id, { ...me.assign[t.id], ...me.assignNext[t.id] }])) as Record<string, Record<D.AssetType, D.Product>>,
      assignNow: me.assign, bids: me.bids,
      placement: Object.fromEntries(D.TOWNS.map((t) => [t.id, Object.fromEntries(D.ASSET_TYPES.filter((a) => me.holdings[t.id][a] > 0 && !s.locked(me, t.id, a)).map((a) => [a, s.placementNow(me, t.id, a)]))])) as Record<string, Partial<Record<D.AssetType, { best: D.Product; gain: number }>>>,
      locked: Object.fromEntries(D.TOWNS.map((t) => [t.id, Object.fromEntries(D.ASSET_TYPES.map((a) => [a, s.locked(me, t.id, a)]))])) as Record<string, Record<D.AssetType, boolean>>,
      goals: goalViews(s, me), goalsDone: me.goalsDone?.length ?? 0, goalPerks: goalPerks(me), techLeader: me.techLeader, research: me.research, perf: me.perf, batteryResale: D.batteryResale(s.year), releaseFeeShare: D.RELEASE_FEE_SHARE, ledgers: me.ledger, cashAtYearEnd: me.cashAtYearEnd },
    ventures: ventureViews(s), chase: { leader: s.chase.leader, ...(s.chase.leader && s.month <= 1 && s.year > (s.chase.targetYear ?? 0) ? { next: raidTown(s, me) } : {}) },
    tenders: s.tenders, hydro: s.hydroView(me), winterCeiling: D.WINTER_RESERVE.krPerMwSeason, winterNeedMw: D.WINTER_RESERVE.mwBoughtByZone, research: s.researchView(me),
    result, events,
    role: s.role, ...(s.utility ? { grid: dsoView(s) } : {}),
    ending: s.utility ? (s.finished ? { kind: 'finished' } : undefined) : me.acquiredBy ? { kind: 'sold', buyer: me.acquiredBy, price: me.soldFor } : s.finished ? { kind: 'finished' } : undefined,
  };
}

self.onmessage = (e: MessageEvent<ToWorker>) => {
  const m = e.data;
  if (m.type === 'start') { manual = !PLAYER_BOTS[m.strategy]; difficulty = m.difficulty ?? 'medium'; sim = m.role === 'dso' ? newGridGame(m.seed, { name: m.name || undefined, mapSeed: m.mapSeed ?? 0, level: difficulty, director: m.founder?.grid }) : newGame(m.seed, PLAYER_BOTS[m.strategy]?.bot, m.name || undefined, difficulty, m.mapSeed ?? 0, PLAYER_BOTS[m.strategy] ? undefined : m.founder); sent = 0; ended = false; savedMonth = -1; keep = !!m.keep; carry = 0; seenIncident = 0; seenOffer = 0; seenOutcome = 0; seenCard = 0; sim.step(); postMessage(snapshot(sim)); }
  else if (m.type === 'act') { if (sim && !sim.finished) { const ok = sim.act(sim.companies[0], m.action); seenOutcome = sim.companies[0].outcome?.id ?? seenOutcome; postMessage(snapshot(sim, { ok, action: m.action })); if (ok && speed <= 0) autosave(true); } }
  else if (m.type === 'dso') { if (sim && !over(sim)) { const ok = dsoAct(sim, m.action); const snap = snapshot(sim); snap.dsoResult = { ok, action: m.action }; postMessage(snap); if (ok && speed <= 0) autosave(true); } }
  else if (m.type === 'load') {
    try {
      const r = loadGame(m.data); sim = r.sim; difficulty = r.meta.difficulty; manual = true; ended = false; keep = true; speed = 0; carry = 0;
      // Older news is not replayed; decisions already on screen do not stop the clock again.
      sent = Math.max(0, sim.events.length - 30); const me = sim.companies[0];
      seenIncident = me.incidents.reduce((n, i) => Math.max(n, i.id), 0); seenOffer = me.negotiations.reduce((n, x) => Math.max(n, x.id), 0); seenOutcome = me.outcome?.id ?? 0;
      savedMonth = sim.year * 12 + sim.month; seenCard = sim.utility?.cardSeq ?? 0; postMessage(snapshot(sim));
    } catch (err) { postMessage({ save: null, role: readSaveMeta(m.data)?.role ?? 'fsp', error: err instanceof Error ? err.message : String(err) } satisfies SaveMessage); }
  }
  else if (m.type === 'save') autosave(true);
  else if (m.type === 'dev') { if (import.meta.env.DEV && sim) { new Function('sim', 'D', m.fn)(sim, D); postMessage(snapshot(sim)); } }
  // Pausing also saves, so a reload right after a pause loses nothing.
  else { speed = m.hoursPerSecond; if (speed <= 0) autosave(true); }
};

setInterval(() => {
  const now = performance.now(); const dt = Math.min(0.25, (now - last) / 1000); last = now;
  if (!sim || over(sim) || speed <= 0) return;
  carry += speed * dt;
  const n = Math.min(Math.floor(carry), 1500); carry -= Math.floor(carry);
  if (n <= 0) return;
  // A new event that needs a decision stops the clock, so it cannot rush past at Month speed.
  let stopped = false;
  for (let i = 0; i < n && !over(sim); i++) {
    sim.step();
    const inc = sim.companies[0].incidents; const newest = inc.length ? inc[inc.length - 1].id : 0;
    // A rival's offer to one of the player's customers stops the clock too.
    const offer = sim.companies[0].negotiations.reduce((m, x) => Math.max(m, x.id), 0);
    // So does a decision that the deadline took for the player.
    const out = sim.companies[0].outcome?.id ?? 0;
    // A new decision card for the grid company stops the clock too.
    if (sim.utility && manual && sim.utility.cardSeq > seenCard) { seenCard = sim.utility.cardSeq; stopped = true; speed = 0; carry = 0; break; }
    // The grid company stops at the two moments that need it: January (new requests, last year's books) and October (last month to book hydro and set the November tenders).
    if (sim.utility && manual && sim.hourOfDay === 0 && sim.dayOfYear === MONTH_START[sim.month] && (sim.month === 9 ? autumnPause(sim) : sim.month === 0 && sim.year > D.START_YEAR)) { stopped = true; speed = 0; carry = 0; break; }
    if (manual && (newest > seenIncident || offer > seenOffer || out !== seenOutcome)) { seenIncident = Math.max(seenIncident, newest); seenOffer = Math.max(seenOffer, offer); seenOutcome = out; stopped = true; speed = 0; carry = 0; break; }
  }
  const snap = snapshot(sim); if (stopped) snap.autoPaused = true; postMessage(snap);
  autosave();
}, 50);
