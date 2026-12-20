// The grid company (DSO) game, headless: the player owns the wires under all ten towns. Its books live in
// sim.utility (plain data, saved with the game); its decisions reach the world through playerGrid, a GridOperator.
import * as D from './data.ts';
import * as G from './dsoData.ts';
import { careful, newGame } from './bots.ts';
import { Rng } from './rng.ts';
import type { GridOperator } from './grid.ts';
import type { Simulation, TownState } from './sim.ts';

export type DsoAction =
  /** Order a new transformer for a town (ready in January, REINFORCE.leadYears after this year). */
  | { type: 'reinforce'; town: string }
  /** Standing order for October: MW of local flexibility to tender in a town, and the ceiling (kr per MW and season). 0 MW: none. */
  | { type: 'tender'; town: string; mw: number; ceiling?: number }
  | { type: 'crews'; level: G.CrewLevel }
  /** Share of the expected cap to bill from now on. */
  | { type: 'tariff'; level: number }
  /** Subscription to Riksnätet for next year, MW. */
  | { type: 'subscribe'; mw: number }
  /** How far past a transformer's limit to connect new load, as a share of the limit. */
  | { type: 'connect'; share: number }
  /** Open local flexibility markets early with a pilot (from PILOT.fromYear). */
  | { type: 'pilot' }
  /** Lobby the regulator for a flexibility reward in the next period's cap. */
  | { type: 'lobbyFlex' };

/** A big customer asking to connect. Paper requests (real false) never get built: they withdraw after their patience
 * runs out, or when their turn comes. The player cannot tell them apart while they wait. */
export interface BigRequest { id: number; year: number; town: string; mw: number; real: boolean; patience: number; status: 'waiting' | 'connected' | 'withdrawn'; connectedYear?: number }

export interface Project { town: string; orderedYear: number; readyYear: number; cost: number; spent: number }

/** One year of the grid company's books, kr unless named otherwise. */
export interface DsoYear {
  year: number; tariffs: number; opex: number; reinvest: number; capex: number; interest: number;
  subscription: number; overrun: number; flex: number; storms: number; compensation: number; clawback: number; dividend: number;
  /** What the regulator allowed for the year, and the quality part of it. */
  allowed: number; quality: number;
  /** Minutes without power per customer, MWh cut, hours over the subscription. */
  saidi: number; shedMwh: number; overrunHours: number; customers: number; fees: number;
  /** Load waiting to be connected at the start of the year, MW. */
  queueMw: number;
  /** Wanted peak load in all towns at the start of the year, MW. */
  wantedMw: number;
}

export interface UtilityState {
  name: string;
  /** Net debt (cash is negative debt). The lenders allow up to GRID.debtLimitShare of the grid's value. */
  debt: number; rab: number; monthsOverLimit: number; bankrupt: boolean;
  crews: G.CrewLevel; tariffLevel: number; connectShare: number;
  /** Flexibility won in each town's latest local tender, MW: it lets the company connect that much more. */
  secured: Record<string, number>;
  /** Steady growth connected in each town, MW: never taken back. */
  organic: Record<string, number>;
  /** Big connection requests on top of steady growth, all years so far. */
  requests: BigRequest[];
  subscriptionMw: number; subscriptionNext: number;
  projects: Project[];
  tender: Record<string, { mw: number; ceiling: number }>;
  /** Billing basis for the year: the cap the company expects, kr per year. */
  expected: number;
  /** The running period: first year, billed and allowed so far, and what is carried in from the last one (+ may bill more). */
  period: { start: number; billed: number; allowed: number; carry: number };
  /** Month index from which approved flexibility costs pass through the cap. */
  flexPassFrom: number;
  cur: DsoYear; books: DsoYear[];
  minutes: number; overrunToday: number; peakMw: number;
  /** Owners' stake at the start, for the score. */
  startEquity: number;
  /** A pilot opened local markets early; the innovation grant runs until local markets would have opened anyway. */
  pilot: boolean;
  /** Share of flexibility spending the regulator adds to the cap this period, what lobbying has won for the next one, and lobbying attempts so far. */
  flexReward: number; flexPush: number; lobbied: number;
  /** State of the grid company's own random stream (storms), so the rest of the world keeps its luck. */
  rng: number;
}

const rngOf = (u: UtilityState): Rng => { const r = new Rng(0); (r as unknown as { s: number }).s = u.rng; return r; };
const keepRng = (u: UtilityState, r: Rng): void => { u.rng = (r as unknown as { s: number }).s; };
const between = (r: Rng, [a, b]: [number, number]): number => a + (b - a) * r.next();
const monthIndex = (s: Simulation): number => s.year * 12 + s.month;

/** Steady growth: the peak a town would have this year from households and small firms alone, MW. */
export const organicMw = (t: TownState, year: number): number => t.spec.peakMw * Math.pow(1 + t.spec.growth, year - D.START_YEAR);
const waiting = (u: UtilityState, town?: string): BigRequest[] => u.requests.filter((q) => q.status === 'waiting' && (!town || q.town === town));
const connectedReqs = (u: UtilityState, town: string): BigRequest[] => u.requests.filter((q) => q.status === 'connected' && q.town === town);
/** The peak a town would have this year if everyone who asked were connected, MW (paper requests included: nobody can tell them apart yet). */
export const wantedMw = (t: TownState, year: number, u?: UtilityState): number => organicMw(t, year) + (u ? [...waiting(u, t.spec.id), ...connectedReqs(u, t.spec.id)].reduce((n, q) => n + q.mw, 0) : 0);
/** Capacity promised in a town: steady growth connected so far plus the big customers connected, MW. */
export const promisedMw = (u: UtilityState, town: string): number => (u.organic[town] ?? 0) + connectedReqs(u, town).reduce((n, q) => n + q.mw, 0);
export function townCustomers(sim: Simulation, t: TownState, _year = sim.year): number {
  return Math.round((sim.utility ? promisedMw(sim.utility, t.spec.id) : t.spec.peakMw) * G.GRID.customersPerMw);
}
/** The load a town really draws at its design peak: steady growth connected, plus big customers as they ramp up. */
export function designPeak(sim: Simulation, u: UtilityState, t: TownState): number {
  return (u.organic[t.spec.id] ?? 0) + connectedReqs(u, t.spec.id).reduce((n, q) => n + q.mw * Math.min(1, (sim.year - (q.connectedYear ?? sim.year) + 1) / G.REQUESTS.rampYears), 0);
}
/** Connect what the policy allows this January: up to the share of the limit plus secured flexibility. Steady growth first,
 * then big requests oldest first. A paper request whose turn comes, or whose patience runs out, is withdrawn. */
function connect(sim: Simulation, u: UtilityState): void {
  const fee = (mw: number): void => { const kr = mw * G.REQUESTS.feeKrPerMw; u.debt -= kr; u.cur.fees += kr; };
  for (const t of sim.towns) {
    const id = t.spec.id; const room = t.limitMw * u.connectShare + (u.secured[id] ?? 0);
    const before = u.organic[id] ?? 0;
    u.organic[id] = Math.max(before, Math.min(organicMw(t, sim.year), room - connectedReqs(u, id).reduce((n, q) => n + q.mw, 0)));
    fee(u.organic[id] - before);
    for (const q of waiting(u, id).sort((a, b) => a.year - b.year)) {
      if (!q.real && sim.year - q.year >= q.patience) { q.status = 'withdrawn'; continue; }
      if (promisedMw(u, id) + q.mw > room) continue;
      if (!q.real) { q.status = 'withdrawn'; continue; }
      q.status = 'connected'; q.connectedYear = sim.year; fee(q.mw);
    }
  }
}
export const queueMw = (sim: Simulation, u: UtilityState): number => sim.towns.reduce((n, t) => n + townQueue(sim, u, t), 0);
/** Load waiting in one town, MW, and how far its wanted peak will be past its transformer limit in some years (1 = at the limit). */
export const townQueue = (sim: Simulation, u: UtilityState, t: TownState): number => Math.max(0, organicMw(t, sim.year) - (u.organic[t.spec.id] ?? 0)) + waiting(u, t.spec.id).reduce((n, q) => n + q.mw, 0);
export const townOutlook = (sim: Simulation, u: UtilityState, t: TownState, years: number): number => wantedMw(t, sim.year + years, u) / t.limitMw;
/** New big requests each January, from the company's own random stream. */
function newRequests(sim: Simulation, u: UtilityState): void {
  const r = rngOf(u); const R = G.REQUESTS;
  for (let i = 0; i < R.perYear(sim.year); i++) {
    const weights = sim.towns.map((t) => t.spec.peakMw * (1 + 20 * t.spec.growth)); let x = r.next() * weights.reduce((a, b) => a + b, 0);
    const t = sim.towns[weights.findIndex((w) => (x -= w) < 0)] ?? sim.towns[0];
    const mw = Math.round(between(r, R.mw) * 10) / 10;
    const real = r.next() < R.realShare; const patience = Math.round(between(r, R.patience));
    u.requests.push({ id: u.requests.length + 1, year: sim.year, town: t.spec.id, mw, real, patience, status: 'waiting' });
  }
  keepRng(u, r);
}
export const customers = (sim: Simulation, year = sim.year): number => sim.towns.reduce((n, t) => n + townCustomers(sim, t, year), 0);
export const debtLimit = (u: UtilityState): number => u.rab * G.GRID.debtLimitShare;
/** What the company is worth to its owners: the grid's value, with work in progress at what it has cost so far, less what it owes. */
export const equity = (u: UtilityState): number => u.rab + u.projects.reduce((n, p) => n + p.spent, 0) - u.debt;

function opexAllowance(sim: Simulation, u: UtilityState, year = sim.year): number {
  return customers(sim, year) * G.GRID.opexPerCustomer * Math.pow(1 - G.GRID.efficiencyPerYear, year - u.period.start);
}

/** The cap for a whole year at today's grid value and costs, before pass-throughs and quality. */
function baseCap(sim: Simulation, u: UtilityState, year = sim.year): number {
  return G.WACC[G.periodOf(year)] * u.rab + u.rab / G.GRID.lifeYears + opexAllowance(sim, u, year);
}

function newYear(sim: Simulation, year = sim.year): DsoYear {
  return { year, tariffs: 0, opex: 0, reinvest: 0, capex: 0, interest: 0, subscription: 0, overrun: 0, flex: 0, storms: 0, compensation: 0, clawback: 0, dividend: 0, allowed: 0, quality: 0, saidi: 0, shedMwh: 0, overrunHours: 0, customers: customers(sim, year), queueMw: 0, wantedMw: 0, fees: 0 };
}

export function newUtility(sim: Simulation, name = 'Fjällmark Elnät'): UtilityState {
  const rab = sim.towns.reduce((n, t) => n + t.limitMw * G.GRID.assetKrPerMw, 0);
  const peak = sim.towns.reduce((n, t) => n + t.spec.peakMw, 0);
  const pol = new Rng(sim.seed * 6151 + 53);
  const u: UtilityState = {
    name, debt: rab * G.GRID.startDebtShare, rab, monthsOverLimit: 0, bankrupt: false, crews: 'normal', tariffLevel: 1, connectShare: G.GRID.connectShare, requests: [], pilot: false, flexReward: 0, flexPush: 0, lobbied: 0, startEquity: rab * (1 - G.GRID.startDebtShare),
    organic: Object.fromEntries(sim.towns.map((t) => [t.spec.id, Math.min(t.spec.peakMw, t.limitMw * D.DSO.connectionCapOverLimit)])), secured: {},
    subscriptionMw: Math.round(peak * 1.05), subscriptionNext: Math.round(peak * 1.05), projects: [], tender: {}, expected: 0,
    period: { start: G.PERIODS[0], billed: 0, allowed: 0, carry: 0 },
    flexPassFrom: G.FLEX_PASS_THROUGH.baseYear * 12 + Math.round((pol.next() * 2 - 1) * G.FLEX_PASS_THROUGH.spreadMonths),
    cur: undefined as unknown as DsoYear, books: [], minutes: 0, overrunToday: 0, peakMw: 0, rng: (sim.seed * 2246822519 + 97) >>> 0,
  };
  u.cur = newYear(sim);
  u.expected = baseCap(sim, u) + u.subscriptionMw * 1000 * G.SUBSCRIPTION.krPerKwYear;
  return u;
}

const u$ = (sim: Simulation): UtilityState => sim.utility!;
const spend = (u: UtilityState, key: keyof DsoYear, kr: number): void => { u.debt += kr; (u.cur[key] as number) += kr; };
const flexPasses = (sim: Simulation, u: UtilityState): boolean => monthIndex(sim) >= u.flexPassFrom;

/** The grid company's decisions about the wires, made by the player. */
export const playerGrid: GridOperator = {
  orderReinforcement: () => undefined, // ordered by the 'reinforce' action instead
  tenderNeed: (sim, t) => (sim.reformOpen('local') ? sim.utility?.tender[t.spec.id]?.mw ?? 0 : 0),
  tenderCeiling: (sim, t) => sim.utility?.tender[t.spec.id]?.ceiling ?? D.LOCAL_MARKET.krPerMwSeason,
  designPeak: (sim, t) => designPeak(sim, sim.utility!, t),

  hour(sim) {
    const u = u$(sim); if (u.bankrupt) return;
    if (sim.hourOfDay === 0) { u.overrunToday = 0; storms(sim, u); }
    const total = sim.towns.reduce((n, t) => n + t.demandMw, 0);
    if (total > u.peakMw) u.peakMw = total;
    const over = total - u.subscriptionMw;
    if (over > 0) {
      const fees = G.SUBSCRIPTION.overrunKrPerMwh;
      spend(u, 'overrun', over * fees[Math.min(u.overrunToday, fees.length - 1)]);
      u.overrunToday++; u.cur.overrunHours++;
    }
  },

  shed(sim, t, mw) {
    const u = u$(sim);
    u.cur.shedMwh += mw;
    u.minutes += (mw / Math.max(1, t.demandMw)) * townCustomers(sim, t) * 60;
  },

  flexPaid(sim, _t, kr) { const u = u$(sim); spend(u, 'flex', u.pilot && sim.year < D.REFORMS.local.baseYear ? kr * (1 - G.PILOT.grantShare) : kr); },

  monthStart(sim) {
    const u = u$(sim); if (u.bankrupt) return;
    if (sim.month === 0) {
      u.subscriptionMw = u.subscriptionNext;
      for (const p of u.projects) if (p.readyYear === sim.year) { u.rab += p.cost; }
      u.projects = u.projects.filter((p) => p.readyYear > sim.year);
      if (sim.year > D.START_YEAR) newRequests(sim, u);
      connect(sim, u); u.cur.queueMw = queueMw(sim, u); u.cur.wantedMw = sim.towns.reduce((n, t) => n + wantedMw(t, sim.year, u), 0); u.cur.customers = customers(sim);
    }
    if (sim.month === 10) for (const t of sim.towns) u.secured[t.spec.id] = t.marketOpen ? Object.values(t.alloc).reduce((n, mw) => n + mw, 0) : 0;
    const billed = (u.expected * u.tariffLevel) / 12;
    u.debt -= billed; u.cur.tariffs += billed; u.period.billed += billed;
    spend(u, 'opex', (opexAllowance(sim, u) * G.CREWS[u.crews].opex) / 12);
    spend(u, 'reinvest', u.rab / G.GRID.lifeYears / 12);
    spend(u, 'interest', (Math.max(0, u.debt) * G.interestRate(sim.year)) / 12);
    spend(u, 'subscription', (u.subscriptionMw * 1000 * G.SUBSCRIPTION.krPerKwYear) / 12);
    for (const p of u.projects) { const months = (p.readyYear - p.orderedYear) * 12; const m = Math.min(p.cost - p.spent, p.cost / months); p.spent += m; spend(u, 'capex', m); }
    if (u.debt > debtLimit(u)) { if (++u.monthsOverLimit >= G.GRID.monthsOverLimitToBankrupt) { u.bankrupt = true; sim.events.push({ hour: sim.hour, date: `${sim.year}`, kind: 'loss', text: `${u.name} cannot pay its lenders and goes bankrupt.` }); } }
    else u.monthsOverLimit = 0;
  },

  yearEnd(sim) {
    const u = u$(sim); const y = u.cur;
    const n = customers(sim);
    u.minutes += n * G.QUALITY.baseMinutes * G.CREWS[u.crews].outage;
    y.saidi = u.minutes / n;
    const base = baseCap(sim, u);
    const pass = y.subscription + (flexPasses(sim, u) ? y.flex : 0);
    const q = G.QUALITY;
    y.quality = Math.max(-q.maxShare * base, Math.min(q.maxShare * base, (q.normMinutes - y.saidi) * q.krPerMinute * n)) - y.shedMwh * q.shedKrPerMwh;
    y.allowed = base + pass + y.quality + u.flexReward * y.flex;
    u.period.allowed += y.allowed;
    const surplus = y.fees + y.tariffs - y.opex - y.reinvest - y.interest - y.subscription - y.overrun - y.flex - y.storms - y.compensation;
    if (surplus > 0 && !u.bankrupt) spend(u, 'dividend', surplus * G.GRID.dividendShare);
    const lastOfPeriod = G.PERIODS.includes(sim.year + 1);
    if (lastOfPeriod) {
      const over = u.period.billed - u.period.allowed - u.period.carry;
      let carry = -over;
      if (over > G.GRID.billingTolerance * u.period.allowed) { const pen = over * G.GRID.clawbackPenalty; u.debt += pen; y.clawback += pen; }
      if (carry > 0) carry = Math.min(carry, G.GRID.billingTolerance * u.period.allowed); // only a little under-billing may be caught up
      u.period = { start: sim.year + 1, billed: 0, allowed: 0, carry };
      // The new period's flexibility reward: what lobbying won, less a step if the copper lobby gets its way this time.
      const r = rngOf(u); if (u.flexPush > 0 && r.next() < G.FLEX_LOBBY.counterChance) u.flexPush = Math.max(0, u.flexPush - G.FLEX_LOBBY.step); keepRng(u, r);
      u.flexReward = Math.min(G.FLEX_LOBBY.max, u.flexPush);
    }
    u.books.push(y);
    u.minutes = 0; u.peakMw = 0;
    const next = sim.year + 1;
    u.cur = newYear(sim, next);
    u.expected = baseCap(sim, u, next) + u.subscriptionNext * 1000 * G.SUBSCRIPTION.krPerKwYear + y.quality + (flexPasses(sim, u) ? y.flex : 0) + u.period.carry / 4;
  },
};

function storms(sim: Simulation, u: UtilityState): void {
  const S = G.STORMS; const r = rngOf(u);
  if (r.next() < S.dailyChance[sim.month]) {
    const k = Math.round(between(r, S.towns)); const hit = [...sim.towns].sort(() => r.next() - 0.5).slice(0, k);
    const hours = (S.hours[0] + (S.hours[1] - S.hours[0]) * Math.pow(r.next(), 3)) * G.CREWS[u.crews].outage;
    let out = 0;
    for (const t of hit) { const c = townCustomers(sim, t) * between(r, S.share); out += c; u.minutes += c * hours * 60; }
    spend(u, 'storms', S.repairKrPerTown * k);
    if (hours > S.compensateAfterHours) spend(u, 'compensation', out * S.compensationKr);
    sim.events.push({ hour: sim.hour, date: `${sim.year}`, kind: 'grid', text: `Storm: ${hit.map((t) => t.spec.name).join(', ')}. ${Math.round(out / 1000)} thousand customers out for up to ${Math.round(hours)} hours.` });
  }
  keepRng(u, r);
}

export function dsoAct(sim: Simulation, a: DsoAction): boolean {
  const u = sim.utility; if (!u || u.bankrupt) return false;
  if (a.type === 'reinforce') {
    const t = sim.towns.find((x) => x.spec.id === a.town); if (!t || t.reinforceYear) return false;
    t.reinforceYear = sim.year + 1 + G.REINFORCE.leadYears;
    if (t.reinforceYear > D.END_YEAR + 1) { t.reinforceYear = undefined; return false; }
    u.projects.push({ town: a.town, orderedYear: sim.year, readyYear: t.reinforceYear, cost: G.reinforceCost(t.limitMw), spent: 0 });
    return true;
  }
  if (a.type === 'tender') { u.tender[a.town] = { mw: Math.max(0, a.mw), ceiling: a.ceiling ?? D.LOCAL_MARKET.krPerMwSeason }; return true; }
  if (a.type === 'crews') { u.crews = a.level; return true; }
  if (a.type === 'tariff') { u.tariffLevel = Math.min(G.GRID.tariffMax, Math.max(G.GRID.tariffMin, a.level)); return true; }
  if (a.type === 'subscribe') { u.subscriptionNext = Math.max(0, Math.round(a.mw)); return true; }
  if (a.type === 'pilot') {
    if (u.pilot || sim.year < G.PILOT.fromYear || sim.reformOpen('local')) return false;
    u.pilot = true; spend(u, 'capex', G.PILOT.platformKr); u.rab += G.PILOT.platformKr; sim.openReformNow('local');
    sim.events.push({ hour: sim.hour, date: `${sim.year}`, kind: 'market', text: `${u.name} opens a pilot local flexibility market. Flexibility providers may now offer local megawatts in every town.` });
    return true;
  }
  if (a.type === 'lobbyFlex') {
    const cost = lobbyFlexCost(u); spend(u, 'opex', cost); u.lobbied++;
    const r = rngOf(u); const ok = r.next() < G.FLEX_LOBBY.chance; keepRng(u, r);
    if (ok) u.flexPush = Math.min(G.FLEX_LOBBY.max, u.flexPush + G.FLEX_LOBBY.step);
    return true;
  }
  if (a.type === 'connect') { u.connectShare = Math.min(G.GRID.connectMax, Math.max(G.GRID.connectMin, a.share)); return true; }
  return false;
}

export const lobbyFlexCost = (u: UtilityState): number => G.FLEX_LOBBY.firstKr + G.FLEX_LOBBY.stepKr * u.lobbied;

/** A grid company player script: asked on the first of every month. */
export type DsoBot = (sim: Simulation, u: UtilityState) => DsoAction[];

/** A DSO game: the player is the grid company; every FSP is run by the computer, the first one by the strong FSP playbook. */
export function newGridGame(seed: number, opts: { name?: string; mapSeed?: number } = {}): Simulation {
  const sim = newGame(seed, careful, 'Norrsken Flex', 'medium', opts.mapSeed ?? 0);
  sim.role = 'dso'; sim.grid = playerGrid; sim.utility = newUtility(sim, opts.name);
  return sim;
}

/** The score at the end of a run: what the company is worth, what customers paid, and how often the power was off. */
export function dsoScore(u: UtilityState): { equity: number; dividends: number; billPerCustomer: number; saidi: number; shedMwh: number; queueMw: number } {
  const b = u.books; const n = b.length || 1;
  return { equity: equity(u), dividends: b.reduce((s, y) => s + y.dividend, 0), queueMw: b.reduce((s, y) => s + y.queueMw, 0) / n, billPerCustomer: b.reduce((s, y) => s + y.tariffs / y.customers, 0) / n, saidi: b.reduce((s, y) => s + y.saidi, 0) / n, shedMwh: b.reduce((s, y) => s + y.shedMwh, 0) };
}

export interface LeagueRow { name: string; you: boolean; value: number; bill: number; saidi: number; queue: number; points: { value: number; bill: number; saidi: number; queue: number }; total: number }

/** The end of a run as the regulator's league table: you and the other grid companies, scored on owners' value (as a
 * multiple of the stake at the start), the average bill, minutes without power and the share of wanted load left waiting. */
export function dsoLeague(sim: Simulation): LeagueRow[] {
  const u = sim.utility!; const P = G.PEERS; const b = u.books; const n = b.length || 1;
  const pts = (x: number, [mean, sd]: number[], lowerIsBetter: boolean): number => Math.round(Math.min(50, Math.max(0, 25 + P.pointsPerSpread * ((lowerIsBetter ? mean - x : x - mean) / sd))));
  const row = (name: string, you: boolean, value: number, bill: number, saidi: number, queue: number): LeagueRow => {
    const points = { value: pts(value, P.value, false), bill: pts(bill, P.bill, true), saidi: pts(saidi, P.saidi, true), queue: pts(queue, P.queue, true) };
    return { name, you, value, bill, saidi, queue, points, total: points.value + points.bill + points.saidi + points.queue };
  };
  const s = dsoScore(u);
  const mine = u.bankrupt ? { ...row(u.name, true, 0, s.billPerCustomer, s.saidi, 1), points: { value: 0, bill: 0, saidi: 0, queue: 0 }, total: 0 } : row(u.name, true, (s.equity + s.dividends) / u.startEquity, s.billPerCustomer, s.saidi, b.reduce((q, y) => q + (y.wantedMw ? y.queueMw / y.wantedMw : 0), 0) / n);
  const r = new Rng(sim.seed * 7727 + 3);
  const draw = ([mean, sd]: number[]): number => mean + sd * r.normal();
  const peers = P.names.map((name) => row(name, false, draw(P.value), draw(P.bill), Math.max(40, draw(P.saidi)), Math.max(0, draw(P.queue))));
  return [mine, ...peers].sort((a, b2) => b2.total - a.total);
}
