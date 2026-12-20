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
  /** How far past a transformer's limit to connect new load, as a share of the limit. */
  | { type: 'connect'; share: number }
  /** Open local flexibility markets early with a pilot (from PILOT.fromYear). */
  | { type: 'pilot' }
  /** Bring in a peak tariff in a town: a one-off cost, a lower peak from next January. */
  | { type: 'peakTariff'; town: string }
  /** Book Fjällkraft's hydro to hold load off a town near the dam next winter. */
  | { type: 'hydro'; town: string }
  /** Pay extra to get a transformer on order a year sooner. */
  | { type: 'rush'; town: string }
  /** Answer a decision card. */
  | { type: 'answer'; id: number; choice: string }
  /** Lobby the regulator to cover more than what flexibility costs (a reward on top, once flexibility is covered at all). */
  | { type: 'lobbyFlex' };

/** A big customer asking to connect. Paper requests (real false) never get built: they withdraw after their patience
 * runs out, or when their turn comes. The player cannot tell them apart while they wait. */
export interface BigRequest { id: number; year: number; town: string; mw: number; real: boolean; patience: number; status: 'waiting' | 'connected' | 'withdrawn'; connectedYear?: number; /** Connected on a flexible agreement: cut first when the transformer is overloaded. */ flexible?: boolean }

/** A decision put to the player. Unanswered by `until` (an hour), it takes its fallback. */
export interface DsoCard {
  id: number; kind: 'request' | 'storm' | 'cold' | 'flood'; town: string; hour: number; until: number; title: string; text: string;
  options: { key: string; label: string; cost: number; about: string; block?: string; odds?: number }[];
  fallback: string; reqId?: number;
  /** A storm's toll, so extra crews can take part of it back. */
  storm?: { minutes: number; compensation: number; towns: number; hours: number; customers: number };
}

export interface Project { town: string; orderedYear: number; readyYear: number; cost: number; spent: number; rushed?: boolean }

/** One year of the grid company's books, kr unless named otherwise. */
export interface DsoYear {
  /** Bills: always exactly what the regulator allows (settled at the end of the year). */
  year: number; tariffs: number; opex: number; reinvest: number; capex: number; interest: number;
  flex: number; storms: number; compensation: number;
  /** The regulator's penalty for load left waiting, and MWh cut from customers on flexible agreements. */
  penalty?: number; curtailedMwh?: number;
  /** What the regulator allowed for the year, and the reliability part of it. */
  allowed: number; quality: number;
  /** Minutes without power per customer, MWh cut. */
  saidi: number; shedMwh: number; customers: number; fees: number;
  /** Load waiting to be connected at the start of the year, MW. */
  queueMw: number;
  /** Wanted peak load in all towns at the start of the year, MW. */
  wantedMw: number;
  /** Highest total load of the year, MW (what the subscription to Riksnätet is measured against). */
  peakMw?: number;
}

export interface UtilityState {
  name: string;
  /** Net debt (cash is negative debt). The lenders allow up to GRID.debtLimitShare of the grid's value. */
  debt: number; rab: number; monthsOverLimit: number; bankrupt: boolean;
  crews: G.CrewLevel; connectShare: number;
  /** Flexibility won in each town's latest local tender, MW: it lets the company connect that much more. */
  secured: Record<string, number>;
  /** Steady growth connected in each town, MW: never taken back. */
  organic: Record<string, number>;
  /** Big connection requests on top of steady growth, all years so far. */
  requests: BigRequest[];
  projects: Project[];
  tender: Record<string, { mw: number; ceiling: number }>;
  /** Billing basis for the year: what the company expects the regulator to allow, kr per year. Settled exactly at the end of the year. */
  expected: number;
  cur: DsoYear; books: DsoYear[];
  minutes: number; peakMw: number;
  /** Owners' stake at the start, for the score. */
  startEquity: number;
  /** A pilot opened local markets early; the innovation grant runs until local markets would have opened anyway. */
  pilot: boolean;
  /** Decisions waiting for the player, and the last card number used. */
  cards: DsoCard[]; cardSeq: number;
  /** Emergency measures running in a town after a cold-snap card, until an hour. */
  townMode: Record<string, { mode: 'spot' | 'hot'; until: number }>;
  /** Hour before which no new cold-snap card is raised for a town. */
  coldQuiet: Record<string, number>;
  /** Year from which a town's peak tariff works. */
  peakTariff: Record<string, number>;
  /** Hydro support booked from Fjällkraft per town: the winter it covers (the year it starts in November) and MW. */
  hydro: Record<string, { year: number; mw: number }>;
  /** Towns whose substation was raised above the spring floods. */
  raised: Record<string, boolean>;
  /** Reward on top of covered flexibility costs (0.1 = the cap covers 110%), won by lobbying, and lobbying attempts so far. */
  flexReward: number; lobbied: number;
  /** State of the grid company's own random stream (storms), so the rest of the world keeps its luck. */
  rng: number;
}

const rngOf = (u: UtilityState): Rng => { const r = new Rng(0); (r as unknown as { s: number }).s = u.rng; return r; };
const keepRng = (u: UtilityState, r: Rng): void => { u.rng = (r as unknown as { s: number }).s; };
const between = (r: Rng, [a, b]: [number, number]): number => a + (b - a) * r.next();
const monthIndex = (s: Simulation): number => s.year * 12 + s.month;

/** Steady growth: the peak a town would have this year from households and small firms alone, MW. */
export const organicMw = (t: TownState, year: number, u?: UtilityState): number => t.spec.peakMw * Math.pow(1 + t.spec.growth, year - D.START_YEAR) * ((u?.peakTariff?.[t.spec.id] ?? 9999) <= year ? 1 - G.PEAK_TARIFF.cut : 1);
const waiting = (u: UtilityState, town?: string): BigRequest[] => u.requests.filter((q) => q.status === 'waiting' && (!town || q.town === town));
const connectedReqs = (u: UtilityState, town: string): BigRequest[] => u.requests.filter((q) => q.status === 'connected' && q.town === town);
/** The peak a town would have this year if everyone who asked were connected, MW (paper requests included: nobody can tell them apart yet). */
export const wantedMw = (t: TownState, year: number, u?: UtilityState): number => organicMw(t, year, u) + (u ? [...waiting(u, t.spec.id), ...connectedReqs(u, t.spec.id)].reduce((n, q) => n + q.mw, 0) : 0);
/** Capacity promised firmly in a town: steady growth connected plus big customers connected without a flexible agreement, MW. */
const firmMw = (u: UtilityState, town: string): number => (u.organic[town] ?? 0) + connectedReqs(u, town).filter((q) => !q.flexible).reduce((n, q) => n + q.mw, 0);
/** MW connected on flexible agreements in a town. */
export const flexibleMw = (u: UtilityState, town: string): number => connectedReqs(u, town).filter((q) => q.flexible).reduce((n, q) => n + q.mw, 0);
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
    u.organic[id] = Math.max(before, Math.min(organicMw(t, sim.year, u), room - connectedReqs(u, id).filter((q) => !q.flexible).reduce((n, q) => n + q.mw, 0)));
    fee(u.organic[id] - before);
    for (const q of waiting(u, id).sort((a, b) => a.year - b.year)) {
      if (!q.real && sim.year - q.year >= q.patience) { q.status = 'withdrawn'; continue; }
      if (firmMw(u, id) + q.mw > room) continue;
      if (!q.real) { q.status = 'withdrawn'; continue; }
      q.status = 'connected'; q.connectedYear = sim.year; fee(q.mw);
    }
  }
}
export const queueMw = (sim: Simulation, u: UtilityState): number => sim.towns.reduce((n, t) => n + townQueue(sim, u, t), 0);
/** Load waiting in one town, MW, and how far its wanted peak will be past its transformer limit in some years (1 = at the limit). */
export const townQueue = (sim: Simulation, u: UtilityState, t: TownState): number => Math.max(0, organicMw(t, sim.year, u) - (u.organic[t.spec.id] ?? 0)) + waiting(u, t.spec.id).reduce((n, q) => n + q.mw, 0);
export const townOutlook = (sim: Simulation, u: UtilityState, t: TownState, years: number): number => wantedMw(t, sim.year + years, u) / t.limitMw;
/** New big requests each January, from the company's own random stream. */
function newRequests(sim: Simulation, u: UtilityState): void {
  const r = rngOf(u); const R = G.REQUESTS;
  for (let i = 0; i < R.perYear(sim.year); i++) {
    const weights = sim.towns.map((t) => t.spec.peakMw * (1 + 20 * t.spec.growth)); let x = r.next() * weights.reduce((a, b) => a + b, 0);
    const t = sim.towns[weights.findIndex((w) => (x -= w) < 0)] ?? sim.towns[0];
    const mw = Math.round(between(r, R.mw) * 10) / 10;
    const real = r.next() < R.realShare; const patience = Math.round(between(r, R.patience));
    const q: BigRequest = { id: u.requests.length + 1, year: sim.year, town: t.spec.id, mw, real, patience, status: 'waiting' };
    u.requests.push(q);
  }
  keepRng(u, r);
}

const HOURS_DAY = 24;
function addCard(sim: Simulation, u: UtilityState, c: Omit<DsoCard, 'id' | 'hour'>): void {
  u.cards.push({ ...c, id: ++u.cardSeq, hour: sim.hour });
}
/** A town can take a new transformer order: none on the way, and it would be ready before the end. */
const canBuild = (sim: Simulation, t: TownState, faster = 0): string => (t.reinforceYear ? `New transformer due ${t.reinforceYear}` : sim.year + 1 + G.REINFORCE.leadYears - faster > D.END_YEAR + 1 ? 'Would not be ready before the end' : '');

function requestCard(sim: Simulation, u: UtilityState, q: BigRequest, t: TownState): void {
  const name = requestKind(q); const fee = q.mw * G.REQUESTS.feeKrPerMw;
  const flexRoom = G.FLEX_AGREEMENT.maxShareOfLimit * t.limitMw - flexibleMw(u, t.spec.id);
  const cofund = G.reinforceCost(t.limitMw) * (1 - G.COFUND.share);
  addCard(sim, u, {
    kind: 'request', town: t.spec.id, reqId: q.id, until: sim.hour + G.CARDS.requestDays * HOURS_DAY, fallback: 'queue',
    title: `${name}, ${t.spec.name}`,
    text: `It wants ${q.mw.toFixed(1)} MW. The transformer in ${t.spec.name} is ${Math.round(t.limitMw)} MW and ${Math.round(wantedMw(t, sim.year, u))} MW is wanted already. Some requests are only on paper: those never sign anything.`,
    options: [
      { key: 'queue', label: 'Put it in the queue', cost: 0, about: 'It is connected in a January when there is room. You pay a penalty for every MW that waits.' },
      { key: 'flexible', label: 'Flexible agreement', cost: 0, about: `Connect it now. It pays ${Math.round(G.FLEX_AGREEMENT.feeShare * 100)}% of the usual fee (${Math.round(fee * G.FLEX_AGREEMENT.feeShare / 1e6)} Mkr), and you may cut it on overloaded evenings for ${G.FLEX_AGREEMENT.cutKrPerMwh.toLocaleString('en')} kr per MWh instead of an outage.`, ...(flexRoom < q.mw ? { block: 'Too much on flexible agreements here' } : {}) },
      { key: 'cofund', label: 'Ask it to co-fund a transformer', cost: cofund, about: `It pays ${Math.round(G.COFUND.share * 100)}% of a new transformer, which is ready a year sooner. A customer that is only on paper withdraws.`, ...(canBuild(sim, t, G.COFUND.fasterYears) ? { block: canBuild(sim, t, G.COFUND.fasterYears) } : {}) },
    ],
  });
}

function stormCard(sim: Simulation, u: UtilityState, storm: NonNullable<DsoCard['storm']>, names: string[]): void {
  addCard(sim, u, {
    kind: 'storm', town: sim.towns.find((t) => t.spec.name === names[0])?.spec.id ?? sim.towns[0].spec.id, until: sim.hour + G.CARDS.stormDays * HOURS_DAY, fallback: 'wait', storm,
    title: `Storm over ${names.join(', ')}`,
    text: `${Math.round(storm.customers / 1000)} thousand customers are without power, for up to ${Math.round(storm.hours)} hours with the crews you have.${storm.hours > G.STORMS.compensateAfterHours ? ` Past ${G.STORMS.compensateAfterHours} hours every customer is owed compensation.` : ''}`,
    options: [
      { key: 'crews', label: 'Call in extra crews', cost: G.STORM_CREWS.krPerTown * storm.towns, about: `Contractors from the south: outages ${Math.round(G.STORM_CREWS.cut * 100)}% shorter.` },
      { key: 'wait', label: 'Work with our own crews', cost: 0, about: 'No extra cost. The outage runs its course.' },
    ],
  });
}

function coldCard(sim: Simulation, u: UtilityState, t: TownState, mw: number): void {
  const C = G.COLD;
  u.coldQuiet[t.spec.id] = sim.hour + C.quietDays * HOURS_DAY;
  addCard(sim, u, {
    kind: 'cold', town: t.spec.id, until: sim.hour + G.CARDS.coldDays * HOURS_DAY, fallback: 'cut',
    title: `Cold snap in ${t.spec.name}`,
    text: `The transformer in ${t.spec.name} is ${Math.round(t.demandMw)} MW against a limit of ${Math.round(t.limitMw)} MW. The cold is expected to last a few days.`,
    options: [
      { key: 'spot', label: 'Buy emergency flexibility', cost: mw * 4 * C.days * C.spotKrPerMwh, about: `Pay large customers ${C.spotKrPerMwh.toLocaleString('en')} kr per MWh to hold back for ${C.days} days. Nobody loses power.` },
      { key: 'hot', label: 'Run the transformer hot', cost: 0, odds: 1 - C.hotFailChance, about: `Nobody loses power for ${C.days} days, unless it fails: then the whole town is dark for about ${C.failHours} hours and the repair costs ${Math.round(C.repairKr / 1e6)} Mkr.` },
      { key: 'cut', label: 'Cut load in turns', cost: 0, about: 'Rolling cuts on the coldest evenings: minutes without power, and the regulator deducts for every MWh cut.' },
    ],
  });
}

/** Carries out the player's answer to a card (or the fallback when time runs out). */
function floodCard(sim: Simulation, u: UtilityState): void {
  const F = G.FLOOD; const water = sim.waterOf(sim.year); const wet = D.HYDRO.flood.wet;
  const open = damTowns(sim).filter((id) => !u.raised[id]); if (!open.length) return;
  const r = rngOf(u); const id = open[Math.floor(r.next() * open.length)]; keepRng(u, r);
  const t = sim.towns.find((x) => x.spec.id === id)!;
  const chance = F.chance[0] + (F.chance[1] - F.chance[0]) * Math.min(1, (water - wet) / (1 - wet));
  addCard(sim, u, {
    kind: 'flood', town: id, until: sim.hour + F.days * HOURS_DAY, fallback: 'wait',
    title: `Spring flood, ${t.spec.name}`,
    text: `Fjällkraft's reservoir is spilling after a wet melt, and the river is rising toward the substation in ${t.spec.name}. If the water gets in, the town is dark for a day and the switchgear must be rebuilt.`,
    options: [
      { key: 'sandbags', label: 'Sandbags and pumps', cost: F.sandbagsKr, odds: 1 - F.sandbagChance, about: 'Crews wall the substation in. The river will very likely stay out this spring.' },
      { key: 'raise', label: 'Raise the switchgear', cost: F.raiseKr, about: `Lift the switchgear above the flood line. ${t.spec.name} is safe from spring floods for good.` },
      { key: 'wait', label: 'Watch and wait', cost: 0, odds: 1 - chance, about: `It may crest below the substation. If it does not, ${t.spec.name} is dark for a day and the repair costs ${Math.round(F.repairKr / 1e6)} Mkr.` },
    ],
  });
}

function answer(sim: Simulation, u: UtilityState, c: DsoCard, choice: string): boolean {
  const o = c.options.find((x) => x.key === choice); if (!o || o.block) return false;
  u.cards = u.cards.filter((x) => x.id !== c.id);
  const t = sim.towns.find((x) => x.spec.id === c.town)!;
  if (c.kind === 'request') {
    const q = u.requests.find((x) => x.id === c.reqId); if (!q || q.status !== 'waiting') return true;
    if (choice === 'flexible' || choice === 'cofund') {
      if (!q.real) { q.status = 'withdrawn'; sim.events.push({ hour: sim.hour, date: `${sim.year}`, kind: 'grid', text: `The ${requestKind(q).toLowerCase()} in ${t.spec.name} withdraws: it was never ready to sign.` }); return true; }
    }
    if (choice === 'flexible') { q.status = 'connected'; q.connectedYear = sim.year; q.flexible = true; const kr = q.mw * G.REQUESTS.feeKrPerMw * G.FLEX_AGREEMENT.feeShare; u.debt -= kr; u.cur.fees += kr; }
    if (choice === 'cofund') {
      const ready = sim.year + 1 + G.REINFORCE.leadYears - G.COFUND.fasterYears; t.reinforceYear = ready;
      u.projects.push({ town: t.spec.id, orderedYear: sim.year, readyYear: ready, cost: o.cost, spent: 0 });
    }
    return true;
  }
  if (c.kind === 'storm' && c.storm && choice === 'crews') {
    const st = c.storm; spend(u, 'storms', o.cost);
    u.minutes = Math.max(0, u.minutes - st.minutes * G.STORM_CREWS.cut);
    if (st.compensation > 0 && st.hours * (1 - G.STORM_CREWS.cut) <= G.STORMS.compensateAfterHours) { u.debt -= st.compensation; u.cur.compensation -= st.compensation; }
    return true;
  }
  if (c.kind === 'flood') {
    const F = G.FLOOD; const odds = o.odds ?? 1;
    if (choice === 'raise') { spend(u, 'storms', F.raiseKr); u.raised[t.spec.id] = true; return true; }
    if (choice === 'sandbags') spend(u, 'storms', F.sandbagsKr);
    const r = rngOf(u); const dry = r.next() < odds; keepRng(u, r);
    if (!dry) {
      u.minutes += townCustomers(sim, t) * F.hours * 60; spend(u, 'storms', F.repairKr);
      sim.events.push({ hour: sim.hour, date: `${sim.year}`, kind: 'loss', text: `The river reaches the substation in ${t.spec.name}. The town is dark for a day and the switchgear must be rebuilt.` });
    } else sim.events.push({ hour: sim.hour, date: `${sim.year}`, kind: 'grid', text: `The river crests below the substation in ${t.spec.name}.` });
    return true;
  }
  if (c.kind === 'cold' && choice !== 'cut') {
    u.townMode[t.spec.id] = { mode: choice as 'spot' | 'hot', until: sim.hour + G.COLD.days * HOURS_DAY };
    if (choice === 'hot') {
      const r = rngOf(u); const fails = r.next() < G.COLD.hotFailChance; keepRng(u, r);
      if (fails) {
        u.minutes += townCustomers(sim, t) * G.COLD.failHours * 60; spend(u, 'storms', G.COLD.repairKr); delete u.townMode[t.spec.id];
        sim.events.push({ hour: sim.hour, date: `${sim.year}`, kind: 'loss', text: `The transformer in ${t.spec.name} fails under the strain. The town is dark for ${G.COLD.failHours} hours.` });
      }
    }
  }
  return true;
}

/** Brings a grid company saved before decision cards up to date. */
export function upgradeUtility(u: UtilityState): void {
  u.cards ??= []; u.cardSeq ??= 0; u.townMode ??= {}; u.coldQuiet ??= {}; u.peakTariff ??= {}; u.hydro ??= {}; u.raised ??= {};
}
/** The towns closest to Fjällkraft's dam, where its small hydro stations can help and the spring floods reach. */
export const damTowns = (sim: Simulation): string[] => [...sim.towns].sort((a, b) => Math.hypot(a.spec.x - D.GEO.dam.x, a.spec.y - D.GEO.dam.y) - Math.hypot(b.spec.x - D.GEO.dam.x, b.spec.y - D.GEO.dam.y)).slice(0, G.HYDRO_SUPPORT.towns).map((t) => t.spec.id);
/** What Fjällkraft offers a town near the dam for the coming winter after this year's melt: MW and price per MW. */
export function hydroOffer(sim: Simulation, t: TownState): { mw: number; krPerMw: number; water: number } {
  const H = G.HYDRO_SUPPORT; const water = sim.waterOf(sim.month >= H.fromMonth ? sim.year : sim.year - 1);
  return { mw: Math.round(t.limitMw * H.shareOfLimit * (water < H.dryBelow ? H.dryShare : 1)), krPerMw: Math.round((H.wetKrPerMw + (H.dryKrPerMw - H.wetKrPerMw) * (1 - water)) / 1000) * 1000, water };
}
/** Hydro support working in a town now (November to March of a booked winter), MW. */
export function hydroNow(sim: Simulation, u: UtilityState, town: string): number {
  const h = u.hydro[town]; if (!h) return 0;
  return (sim.month >= 10 && h.year === sim.year) || (sim.month <= 2 && h.year === sim.year - 1) ? h.mw : 0;
}
function hydroBlock(sim: Simulation, u: UtilityState, t: TownState): string {
  const H = G.HYDRO_SUPPORT;
  if (u.bankrupt) return 'Bankrupt';
  if (u.hydro[t.spec.id]?.year === sim.year) return `Booked for this winter`;
  if (sim.month < H.fromMonth || sim.month > H.lastMonth) return sim.month > H.lastMonth ? 'Offered again after the June melt' : 'Offered after the melt in June';
  return '';
}
export const customers = (sim: Simulation, year = sim.year): number => sim.towns.reduce((n, t) => n + townCustomers(sim, t, year), 0);
export const debtLimit = (u: UtilityState): number => u.rab * G.GRID.debtLimitShare;
/** What the company is worth to its owners: the grid's value, with work in progress at what it has cost so far, less what it owes. */
export const equity = (u: UtilityState): number => u.rab + u.projects.reduce((n, p) => n + p.spent, 0) - u.debt;

function opexAllowance(sim: Simulation, _u: UtilityState, year = sim.year): number {
  return customers(sim, year) * G.GRID.opexPerCustomer * Math.pow(1 - G.GRID.efficiencyPerYear, year - G.periodOf(year));
}

/** The cap for a whole year at today's grid value and costs, before pass-throughs and quality. */
function baseCap(sim: Simulation, u: UtilityState, year = sim.year): number {
  return G.WACC[G.periodOf(year)] * u.rab + u.rab / G.GRID.lifeYears + opexAllowance(sim, u, year);
}

function newYear(sim: Simulation, year = sim.year): DsoYear {
  return { year, tariffs: 0, opex: 0, reinvest: 0, capex: 0, interest: 0, flex: 0, storms: 0, compensation: 0, penalty: 0, curtailedMwh: 0, allowed: 0, quality: 0, saidi: 0, shedMwh: 0, customers: customers(sim, year), queueMw: 0, wantedMw: 0, fees: 0 };
}

export function newUtility(sim: Simulation, name = 'Fjällmark Elnät'): UtilityState {
  const rab = sim.towns.reduce((n, t) => n + t.limitMw * G.GRID.assetKrPerMw, 0);
  const u: UtilityState = {
    name, debt: rab * G.GRID.startDebtShare, rab, monthsOverLimit: 0, bankrupt: false, crews: 'normal', connectShare: G.GRID.connectShare, requests: [], pilot: false, flexReward: 0, lobbied: 0, cards: [], cardSeq: 0, townMode: {}, coldQuiet: {}, peakTariff: {}, hydro: {}, raised: {}, startEquity: rab * (1 - G.GRID.startDebtShare),
    organic: Object.fromEntries(sim.towns.map((t) => [t.spec.id, Math.min(t.spec.peakMw, t.limitMw * D.DSO.connectionCapOverLimit)])), secured: {},
    projects: [], tender: {}, expected: 0,
    cur: undefined as unknown as DsoYear, books: [], minutes: 0, peakMw: 0, rng: (sim.seed * 2246822519 + 97) >>> 0,
  };
  u.cur = newYear(sim);
  u.expected = baseCap(sim, u);
  return u;
}

const u$ = (sim: Simulation): UtilityState => sim.utility!;
const spend = (u: UtilityState, key: keyof DsoYear, kr: number): void => { u.debt += kr; (u.cur[key] as number) += kr; };
/** From this year the regulator covers what the company pays for flexibility. */
export const flexCovered = (year: number): boolean => year >= G.FLEX_COVERED_FROM;

/** The grid company's decisions about the wires, made by the player. */
export const playerGrid: GridOperator = {
  orderReinforcement: () => undefined, // ordered by the 'reinforce' action instead
  tenderNeed: (sim, t) => (sim.reformOpen('local') ? sim.utility?.tender[t.spec.id]?.mw ?? 0 : 0),
  tenderCeiling: (sim, t) => sim.utility?.tender[t.spec.id]?.ceiling ?? D.LOCAL_MARKET.krPerMwSeason,
  designPeak: (sim, t) => designPeak(sim, sim.utility!, t),

  hour(sim) {
    const u = u$(sim); if (u.bankrupt) return;
    if (sim.hourOfDay === 0) storms(sim, u);
    for (const c of u.cards) if (c.until <= sim.hour) answer(sim, u, c, c.fallback);
    const total = sim.towns.reduce((n, t) => n + t.demandMw, 0);
    if (total > u.peakMw) u.peakMw = total;
  },

  shed(sim, t, mw) {
    const u = u$(sim); if (u.bankrupt) return;
    const id = t.spec.id; const mode = u.townMode[id];
    mw -= hydroNow(sim, u, id); if (mw < 0.05) return; // Fjällkraft's station runs at the peak
    if (mode && mode.until > sim.hour) { if (mode.mode === 'spot') spend(u, 'flex', mw * G.COLD.spotKrPerMwh); return; }
    // Customers on flexible agreements are cut first, for a small compensation instead of an outage.
    const cut = Math.min(mw, connectedReqs(u, id).filter((q) => q.flexible).reduce((n, q) => n + q.mw * Math.min(1, (sim.year - (q.connectedYear ?? sim.year) + 1) / G.REQUESTS.rampYears), 0));
    if (cut > 0) { spend(u, 'compensation', cut * G.FLEX_AGREEMENT.cutKrPerMwh); u.cur.curtailedMwh = (u.cur.curtailedMwh ?? 0) + cut; mw -= cut; if (mw < 0.05) return; }
    if ((u.coldQuiet[id] ?? 0) <= sim.hour && !u.cards.some((c) => c.kind === 'cold' && c.town === id)) coldCard(sim, u, t, mw);
    u.cur.shedMwh += mw;
    u.minutes += (mw / Math.max(1, t.demandMw)) * townCustomers(sim, t) * 60;
  },

  flexPaid(sim, _t, kr) { const u = u$(sim); spend(u, 'flex', u.pilot && sim.year < D.REFORMS.local.baseYear ? kr * (1 - G.PILOT.grantShare) : kr); },

  monthStart(sim) {
    const u = u$(sim); if (u.bankrupt) return;
    if (sim.month === 0) {
      for (const p of u.projects) if (p.readyYear === sim.year) { if (p.spent < p.cost) { spend(u, 'capex', p.cost - p.spent); p.spent = p.cost; } u.rab += p.cost; }
      u.projects = u.projects.filter((p) => p.readyYear > sim.year);
      if (sim.year > D.START_YEAR) newRequests(sim, u);
      connect(sim, u);
      for (const q of u.requests) if (q.year === sim.year && q.status === 'waiting') requestCard(sim, u, q, sim.towns.find((t) => t.spec.id === q.town)!);
      u.cur.queueMw = queueMw(sim, u); u.cur.wantedMw = sim.towns.reduce((n, t) => n + wantedMw(t, sim.year, u), 0); u.cur.customers = customers(sim);
    }
    if (sim.month === 10) for (const t of sim.towns) u.secured[t.spec.id] = (t.marketOpen ? Object.values(t.alloc).reduce((n, mw) => n + mw, 0) : 0) + hydroNow(sim, u, t.spec.id);
    if (sim.month === D.HYDRO.flood.months[0] && sim.waterOf(sim.year) >= D.HYDRO.flood.wet) floodCard(sim, u);
    const billed = u.expected / 12;
    u.debt -= billed; u.cur.tariffs += billed;
    spend(u, 'opex', (opexAllowance(sim, u) * G.CREWS[u.crews].opex) / 12);
    spend(u, 'reinvest', u.rab / G.GRID.lifeYears / 12);
    spend(u, 'interest', (Math.max(0, u.debt) * G.interestRate(sim.year)) / 12);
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
    const q = G.QUALITY;
    y.quality = Math.max(-q.maxShare * base, Math.min(q.maxShare * base, (q.normMinutes - y.saidi) * q.krPerMinute * n)) - y.shedMwh * q.shedKrPerMwh;
    y.allowed = base + y.quality + flexCover(sim.year, u) * y.flex;
    spend(u, 'penalty', (y.queueMw ?? 0) * G.QUEUE_PENALTY.krPerMwYear);
    // Bills are trued up to exactly what the regulator allows.
    const settle = y.allowed - y.tariffs; u.debt -= settle; y.tariffs += settle;
    y.peakMw = u.peakMw; u.books.push(y);
    u.minutes = 0; u.peakMw = 0;
    const next = sim.year + 1;
    u.cur = newYear(sim, next);
    u.expected = baseCap(sim, u, next) + y.quality + flexCover(next, u) * y.flex;
  },
};

/** Share of flexibility costs the regulator allows in the cap: none before it covers them, then all plus any reward. */
const flexCover = (year: number, u: UtilityState): number => (flexCovered(year) ? 1 + u.flexReward : 0);

function storms(sim: Simulation, u: UtilityState): void {
  const S = G.STORMS; const r = rngOf(u);
  if (r.next() < S.dailyChance[sim.month]) {
    const k = Math.round(between(r, S.towns)); const hit = [...sim.towns].sort(() => r.next() - 0.5).slice(0, k);
    const hours = (S.hours[0] + (S.hours[1] - S.hours[0]) * Math.pow(r.next(), 3)) * G.CREWS[u.crews].outage;
    let out = 0; let minutes = 0;
    for (const t of hit) { const c = townCustomers(sim, t) * between(r, S.share); out += c; minutes += c * hours * 60; }
    u.minutes += minutes;
    spend(u, 'storms', S.repairKrPerTown * k);
    const comp = hours > S.compensateAfterHours ? out * S.compensationKr : 0;
    if (comp) spend(u, 'compensation', comp);
    if (hours >= G.STORM_CREWS.minHours) stormCard(sim, u, { minutes, compensation: comp, towns: k, hours, customers: out }, hit.map((t) => t.spec.name));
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
  if (a.type === 'answer') { const c = u.cards.find((x) => x.id === a.id); return c ? answer(sim, u, c, a.choice) : false; }
  if (a.type === 'hydro') {
    const t = sim.towns.find((x) => x.spec.id === a.town); if (!t || !damTowns(sim).includes(a.town) || hydroBlock(sim, u, t)) return false;
    const o = hydroOffer(sim, t); if (o.mw <= 0) return false;
    spend(u, 'flex', o.mw * o.krPerMw); u.hydro[a.town] = { year: sim.year, mw: o.mw };
    return true;
  }
  if (a.type === 'rush') {
    const t = sim.towns.find((x) => x.spec.id === a.town); const p = u.projects.find((x) => x.town === a.town);
    if (!t || !p || p.rushed || p.readyYear <= sim.year + 1) return false;
    spend(u, 'capex', p.cost * G.RUSH.share); p.rushed = true; p.readyYear -= 1; t.reinforceYear = p.readyYear;
    return true;
  }
  if (a.type === 'peakTariff') {
    const t = sim.towns.find((x) => x.spec.id === a.town); if (!t || u.peakTariff[a.town]) return false;
    spend(u, 'capex', G.PEAK_TARIFF.krPerMwLimit * t.limitMw); u.peakTariff[a.town] = sim.year + 1;
    return true;
  }
  if (a.type === 'pilot') {
    if (u.pilot || sim.year < G.PILOT.fromYear || sim.reformOpen('local')) return false;
    u.pilot = true; spend(u, 'capex', G.PILOT.platformKr); u.rab += G.PILOT.platformKr; sim.openReformNow('local');
    sim.events.push({ hour: sim.hour, date: `${sim.year}`, kind: 'market', text: `${u.name} opens a pilot local flexibility market. Flexibility providers may now offer local megawatts in every town.` });
    return true;
  }
  if (a.type === 'lobbyFlex') {
    if (u.flexReward >= G.FLEX_LOBBY.max) return false;
    const cost = lobbyFlexCost(u); spend(u, 'opex', cost); u.lobbied++;
    const r = rngOf(u); const ok = r.next() < G.FLEX_LOBBY.chance; keepRng(u, r);
    if (ok) u.flexReward = Math.min(G.FLEX_LOBBY.max, u.flexReward + G.FLEX_LOBBY.step);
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
/** Value created for the owners so far: what the company is worth now (grid plus work in progress, less debt) over what it was worth at the start, kr. */
export const valueCreated = (u: UtilityState): number => equity(u) - u.startEquity;

export function dsoScore(u: UtilityState): { equity: number; created: number; billPerCustomer: number; saidi: number; shedMwh: number; queueMw: number } {
  const b = u.books; const n = b.length || 1;
  return { equity: equity(u), created: valueCreated(u), queueMw: b.reduce((s, y) => s + y.queueMw, 0) / n, billPerCustomer: b.reduce((s, y) => s + y.tariffs / y.customers, 0) / n, saidi: b.reduce((s, y) => s + y.saidi, 0) / n, shedMwh: b.reduce((s, y) => s + y.shedMwh, 0) };
}

export interface LeagueRow { name: string; you: boolean; value: number; bill: number; saidi: number; queue: number; points: { value: number; bill: number; saidi: number; queue: number }; total: number }

/** The end of a run as the regulator's league table: you and the other grid companies, scored on value created for the
 * owners (kr), the average bill, minutes without power and the share of wanted load left waiting. */
export function dsoLeague(sim: Simulation): LeagueRow[] {
  const u = sim.utility!; const P = G.PEERS; const b = u.books; const n = b.length || 1;
  // Value is created over the whole run, so part way through it the other companies are where they would be by then.
  const done = Math.max(1 / 15, Math.min(1, b.length / (D.END_YEAR + 1 - D.START_YEAR)));
  const PV = [P.value[0] * done, P.value[1] * done];
  const pts = (x: number, [mean, sd]: number[], lowerIsBetter: boolean): number => Math.round(Math.min(50, Math.max(0, 25 + P.pointsPerSpread * ((lowerIsBetter ? mean - x : x - mean) / sd))));
  const row = (name: string, you: boolean, value: number, bill: number, saidi: number, queue: number): LeagueRow => {
    const points = { value: pts(value, PV, false), bill: pts(bill, P.bill, true), saidi: pts(saidi, P.saidi, true), queue: pts(queue, P.queue, true) };
    return { name, you, value, bill, saidi, queue, points, total: points.value + points.bill + points.saidi + points.queue };
  };
  const s = dsoScore(u);
  const mine = u.bankrupt ? { ...row(u.name, true, 0, s.billPerCustomer, s.saidi, 1), points: { value: 0, bill: 0, saidi: 0, queue: 0 }, total: 0 } : row(u.name, true, s.created, s.billPerCustomer, s.saidi, b.reduce((q, y) => q + (y.wantedMw ? y.queueMw / y.wantedMw : 0), 0) / n);
  const r = new Rng(sim.seed * 7727 + 3);
  const draw = ([mean, sd]: number[]): number => mean + sd * r.normal();
  const peers = P.names.map((name) => row(name, false, draw(P.value) * done, draw(P.bill), Math.max(40, draw(P.saidi)), Math.max(0, draw(P.queue))));
  return [mine, ...peers].sort((a, b2) => b2.total - a.total);
}

const REQUEST_KINDS: { min: number; name: string }[] = [
  { min: 12, name: 'Data centre' }, { min: 12, name: 'Battery factory' }, { min: 12, name: 'Hydrogen plant' }, { min: 12, name: 'Steel works electrifies' },
  { min: 6, name: 'Truck charging hub' }, { min: 6, name: 'Bus depot' }, { min: 6, name: 'District heating boiler' }, { min: 6, name: 'Paper mill electrifies' },
  { min: 0, name: 'Cold store' }, { min: 0, name: 'Fish farm' }, { min: 0, name: 'Heat pump plant' }, { min: 0, name: 'Ferry charger' }, { min: 0, name: 'Greenhouses' },
];
/** A name for a big request, from its size and number: data only, so it never touches the game's luck. */
export function requestKind(q: BigRequest): string {
  const fit = REQUEST_KINDS.filter((k) => q.mw >= k.min && (k.min > 0 || q.mw < 6) && (k.min !== 6 || q.mw < 12));
  return fit[(q.id * 7 + Math.round(q.mw * 10)) % fit.length].name;
}

export interface DsoTownView {
  id: string; limitMw: number; demandMw: number;
  /** Capacity promised (steady growth and big customers connected), what it really draws at the design peak this year, and what everyone asking would draw. MW. */
  promisedMw: number; designMw: number; wantedMw: number;
  /** How far the wanted peak will be past the limit in three years (1 = at the limit). */
  outlook3: number;
  /** What the January connection rule allows here: the limit times the connection share, plus secured flexibility. MW. */
  roomMw: number; securedMw: number;
  /** Waiting: steady growth not yet connected, and the big requests. */
  queueMw: number; organicWaitMw: number;
  requests: { id: number; name: string; mw: number; year: number }[];
  /** Big customers connected here so far. */ connected: { id: number; name: string; mw: number; year: number }[];
  tender: { mw: number; ceiling: number };
  project?: { readyYear: number; cost: number; spent: number; rushCost: number; rushBlock: string };
  /** Fjällkraft's hydro support, for towns near the dam: what is offered now, what is booked, and why it cannot be booked now. */
  hydro?: { mw: number; krPerMw: number; water: number; booked?: { year: number; mw: number }; now: number; block: string; raised: boolean };
  reinforceCost: number; customers: number; stress: number;
  /** MW connected on flexible agreements; the peak tariff (year it works from, and its price). */
  flexibleMw: number; peakTariffFrom?: number; peakTariffCost: number;
  /** Why a new transformer cannot be ordered now ('' = it can). */
  reinforceBlock: string;
}
export interface DsoView {
  name: string; bankrupt: boolean;
  /** The loan (net debt) and what the lenders allow; months in a row over it. */
  debt: number; debtLimit: number; monthsOverLimit: number;
  /** Grid value, what the company is worth to its owners, and the value created since the start. */
  rab: number; equity: number; created: number;
  crews: G.CrewLevel; connectShare: number; peakMw: number;
  /** What the regulator is expected to allow this year (billed month by month, trued up in December). */
  expected: number; wacc: number; interestRate: number;
  /** What it is made of, kr per year: the grid (return and depreciation), running costs, last year's reliability bonus or penalty, flexibility covered. */
  cap: { grid: number; opex: number; quality: number; flex: number };
  /** The year from which the regulator covers flexibility costs, whether it does now, the reward on top won by lobbying, and the next attempt's price. */
  flexFrom: number; flexCovered: boolean; flexReward: number; lobbyCost: number;
  pilot: boolean; pilotBlock: string; localOpen: boolean;
  cur: DsoYear; books: DsoYear[]; customers: number; queueMw: number;
  /** Decisions waiting for the player, oldest first. */
  cards: DsoCard[];
  towns: DsoTownView[]; league: LeagueRow[];
}

/** Everything the grid company player sees, as plain data for the screen. */
export function dsoView(sim: Simulation): DsoView | undefined {
  const u = sim.utility; if (!u) return undefined;
  const last = u.books[u.books.length - 1];
  const named = (q: BigRequest) => ({ id: q.id, name: requestKind(q), mw: q.mw, year: q.year });
  const near = damTowns(sim);
  const towns = sim.towns.map((t): DsoTownView => {
    const id = t.spec.id; const p = u.projects.find((x) => x.town === id);
    const ready = sim.year + 1 + G.REINFORCE.leadYears;
    return {
      id, limitMw: t.limitMw, demandMw: t.demandMw, promisedMw: promisedMw(u, id), designMw: designPeak(sim, u, t), wantedMw: wantedMw(t, sim.year, u),
      outlook3: townOutlook(sim, u, t, 3), roomMw: t.limitMw * u.connectShare + (u.secured[id] ?? 0), securedMw: u.secured[id] ?? 0,
      queueMw: townQueue(sim, u, t), organicWaitMw: Math.max(0, organicMw(t, sim.year, u) - (u.organic[id] ?? 0)),
      requests: waiting(u, id).sort((a, b) => a.year - b.year).map(named), connected: connectedReqs(u, id).map(named),
      tender: u.tender[id] ?? { mw: 0, ceiling: D.LOCAL_MARKET.krPerMwSeason },
      ...(p ? { project: { readyYear: p.readyYear, cost: p.cost, spent: p.spent, rushCost: p.cost * G.RUSH.share, rushBlock: u.bankrupt ? 'Bankrupt' : p.rushed ? 'Rushed already' : p.readyYear <= sim.year + 1 ? 'Due next January' : '' } } : {}),
      ...(near.includes(id) ? { hydro: { ...hydroOffer(sim, t), ...(u.hydro[id] ? { booked: u.hydro[id] } : {}), now: hydroNow(sim, u, id), block: hydroBlock(sim, u, t), raised: !!u.raised[id] } } : {}),
      reinforceCost: G.reinforceCost(t.limitMw), customers: townCustomers(sim, t), stress: t.stress,
      flexibleMw: flexibleMw(u, id), peakTariffCost: G.PEAK_TARIFF.krPerMwLimit * t.limitMw, ...(u.peakTariff[id] ? { peakTariffFrom: u.peakTariff[id] } : {}),
      reinforceBlock: u.bankrupt ? 'Bankrupt' : t.reinforceYear ? `New transformer due ${t.reinforceYear}` : ready > D.END_YEAR + 1 ? 'Would not be ready before the end' : '',
    };
  });
  const wacc = G.WACC[G.periodOf(sim.year)];
  return {
    name: u.name, bankrupt: u.bankrupt, debt: u.debt, debtLimit: debtLimit(u), monthsOverLimit: u.monthsOverLimit, rab: u.rab, equity: equity(u), created: valueCreated(u),
    crews: u.crews, connectShare: u.connectShare, peakMw: u.peakMw,
    expected: u.expected, wacc, interestRate: G.interestRate(sim.year),
    cap: { grid: wacc * u.rab + u.rab / G.GRID.lifeYears, opex: opexAllowance(sim, u), quality: last?.quality ?? 0, flex: last ? flexCover(sim.year, u) * last.flex : 0 },
    flexFrom: G.FLEX_COVERED_FROM, flexCovered: flexCovered(sim.year), flexReward: u.flexReward, lobbyCost: lobbyFlexCost(u),
    pilot: u.pilot, pilotBlock: u.pilot ? 'Pilot running' : sim.reformOpen('local') ? 'Local markets are open' : sim.year < G.PILOT.fromYear ? `From ${G.PILOT.fromYear}` : u.bankrupt ? 'Bankrupt' : '',
    localOpen: sim.reformOpen('local'),
    cards: u.cards, cur: u.cur, books: u.books, customers: customers(sim), queueMw: queueMw(sim, u), towns, league: dsoLeague(sim),
  };
}
