// The grid company (DSO) game, headless: the player owns the wires under all ten towns. Its books live in
// sim.utility (plain data, saved with the game); its decisions reach the world through playerGrid, a GridOperator.
import { LOCALE, loc } from '../i18n/i18n.ts';
import * as D from './data.ts';
import * as G from './dsoData.ts';
import { bonusBlock, bonusOn, extraSites, joinBlock, joinCost, joinMw, marketDepth, startJoinBonus, startProviderBonus, steer, type TownBoost } from './dsoMarket.ts';
import { MATTERS, type MatterOption, type MatterTown } from './dsoMatters.ts';
import { breakRisk, breaksToday, type Condition, conditionOf, dealTrafos, enoughTo, refurbishCost, sizeCost, wearYears, type Trafo, type TrafoSize } from './dsoTrafo.ts';
import { PEER_MOVES, movesOf, peerMoves, type PeerMove } from './dsoPeers.ts';
import { GRID_TECH, GRID_TECH_EFFECT, has, researchView, techBlock, type GridResearch, type GridTech } from './dsoResearch.ts';
import { candidate, desksOf, develop, devFull, devIn, FORCE, FORCE_ROLES, FORCE_RULES, forcePay, hireBlock, leaderFor, memberOf, monthsFor, powerOf, rowIds, type ForceMember, type ForceRole, type TaskForce } from './dsoForce.ts';
import { clueOf, lookBlock, looksFor, seriousness, strikeBlock, type Clue, type Spot } from './dsoVisits.ts';
import { careful, newGame } from './bots.ts';
import { Rng } from './rng.ts';
import type { GridOperator } from './grid.ts';
import type { Simulation, TownState } from './sim.ts';

export type DsoAction =
  /** Order a new transformer for a town, in one of three sizes (30% larger if not said). Ready in January, some years after this one. */
  | { type: 'reinforce'; town: string; size?: TrafoSize }
  /** Give a town's old transformer new oil and windings: some years off its age, once. */
  | { type: 'refurbish'; town: string }
  /** Standing order for October: MW of local flexibility to tender in a town, and the ceiling (kr per MW and season). 0 MW: none. */
  | { type: 'tender'; town: string; mw: number; ceiling?: number }
  | { type: 'crews'; level: G.CrewLevel }
  /** How far past a transformer's limit to connect new load, as a share of the limit. */
  | { type: 'connect'; share: number }
  /** Open local flexibility markets early with a pilot (from PILOT.fromYear). */
  | { type: 'pilot' }
  /** Bring in a peak tariff in a town: a one-off cost, a lower peak from next January. */
  | { type: 'peakTariff'; town: string }
  /** Pay homes and firms in a town to become flexible, or pay providers more for what they win in its tenders. */
  | { type: 'joinBonus'; town: string }
  | { type: 'providerBonus'; town: string }
  /** Book Fjällkraft's hydro to hold load off a town near the dam next winter. */
  | { type: 'hydro'; town: string }
  /** Pay extra to get a transformer on order a year sooner. */
  | { type: 'rush'; town: string }
  /** Offer a waiting big customer a flexible agreement, or make one that has one firm once there is room. */
  | { type: 'offerFlex'; id: number } | { type: 'makeFirm'; id: number }
  /** Look into a waiting big customer (one sign for each thing), or strike one off the queue as only on paper. */
  | { type: 'look'; id: number; spot: Spot } | { type: 'strike'; id: number }
  /** Start a research project, paid at once. */
  | { type: 'research'; id: GridTech }
  /** The task force: hire one of the two people on offer for a desk, let someone go, or send the flex developer to a town. */
  | { type: 'hireForce'; role: ForceRole; own: boolean } | { type: 'leaveForce'; role: ForceRole } | { type: 'post'; town: string }
  /** Answer a decision card. */
  | { type: 'answer'; id: number; choice: string }
  /** Lobby the regulator to cover more than what flexibility costs (a reward on top, once flexibility is covered at all). */
  | { type: 'lobbyFlex' };

/** A big customer asking to connect. Paper requests (real false) never get built: they withdraw after their patience
 * runs out, or when their turn comes. The player cannot tell them apart while they wait. */
export interface BigRequest { id: number; year: number; town: string; mw: number; real: boolean; patience: number; status: 'waiting' | 'connected' | 'withdrawn'; connectedYear?: number; /** Connected on a flexible agreement: cut first when the transformer is overloaded. */ flexible?: boolean; /** What you have looked into so far. */ looks?: Spot[]; /** It was struck off, appealed and won: it is serious. */ proven?: boolean; /** It asked after the capacity map was public, when fewer are only on paper. */ mapped?: boolean }

/** A decision put to the player. Unanswered by `until` (an hour), it takes its fallback. */
export interface DsoCard {
  id: number; kind: 'request' | 'storm' | 'cold' | 'flood' | 'matter' | 'breakdown' | 'offer'; /** '' if it is not about a town. */ town: string; /** Whose offer from another company it is. */ role?: ForceRole; hour: number; until: number; title: string; text: string;
  options: { key: string; label: string; cost: number; about: string; /** Shown under the label instead of the price. */ note?: string; block?: string; odds?: number }[];
  fallback: string; reqId?: number;
  /** An everyday matter: which one, and the MW it is about. */
  matter?: string; mw?: number;
  /** A storm's toll, so extra crews can take part of it back. */
  storm?: { minutes: number; compensation: number; towns: number; hours: number; customers: number; /** Absent in older saves: a gale. */ kind?: G.StormKind; /** The company asked for crews. */ neighbour?: string };
}

export interface Project { town: string; orderedYear: number; readyYear: number; cost: number; spent: number; rushed?: boolean; /** Its limit against the old one's (absent: 30% larger). */ factor?: number }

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
  /** The loan and the lenders' limit when the year closed, kr (missing in years closed by older versions). */
  debt?: number; debtLimit?: number;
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
  /** Each town's transformer: when it was built, and refurbished. */
  trafo: Record<string, Trafo>;
  /** Hour before which no new cold-snap card is raised for a town. */
  coldQuiet: Record<string, number>;
  /** Year from which a town's peak tariff works. */
  peakTariff: Record<string, number>;
  /** Bonuses that grow a town's local market. */
  boost: Record<string, TownBoost>;
  /** Hydro support booked from Fjällkraft per town: the winter it covers (the year it starts in November) and MW. */
  hydro: Record<string, { year: number; mw: number }>;
  /** Towns whose substation was raised above the spring floods. */
  raised: Record<string, boolean>;
  /** Towns whose peak tariff has already taken its share off the load connected there. */
  shaved: Record<string, boolean>;
  /** Towns whose lines are underground, out of reach of storms, and MW of connections bought back per town. */
  buried: Record<string, boolean>; released: Record<string, number>;
  /** Months in which big customers ask this year; the year each everyday matter last came up, and the hour the next is due. */
  arrivals: number[]; matters: Record<string, number>; nextMatter: number;
  /** What the other grid companies have done to catch up. */
  peerMoves?: PeerMove[];
  /** The hour before which nobody on the task force gets another offer. */
  nextOffer?: number;
  /** An autumn storm has already asked for a decision in the first year. */
  firstStorm?: boolean;
  /** Our crews are worn out after double shifts until this hour; a neighbour owes us a favour for crews we lent. */
  tiredUntil?: number; favour?: boolean;
  /** The managing director's background (absent in older saves: none). */
  director?: G.DirectorPerk;
  /** Research in use, and the projects under way (absent in older saves: none). */
  research?: GridResearch;
  /** The task force (absent in older saves: nobody yet). */
  force?: TaskForce;
  /** How hard the run is (absent in older saves: medium). */
  level?: D.Difficulty;
  /** Reward on top of covered flexibility costs (0.1 = the cap covers 110%), won by lobbying, and lobbying attempts so far. */
  flexReward: number; lobbied: number;
  /** State of the grid company's own random stream (storms), so the rest of the world keeps its luck. */
  rng: number;
}

/** What the run's difficulty changes. */
export const levelOf = (u: UtilityState): G.Level => G.LEVELS[u.level ?? 'medium'];
/** A repair or crew price at this difficulty, kr. */
const price = (u: UtilityState, kr: number): number => kr * levelOf(u).events;
/** The regulator's allowed return in a year, and the penalty per MW waiting. */
const waccOf = (u: UtilityState, year: number): number => G.WACC[G.periodOf(year)] + levelOf(u).wacc;
const queueKr = (u: UtilityState): number => G.QUEUE_PENALTY.krPerMwYear * levelOf(u).queue;
const perkOf = (u?: UtilityState): Partial<(typeof G.DIRECTORS)[G.DirectorPerk]> => (u?.director ? G.DIRECTORS[u.director] : {});
const interestOf = (u: UtilityState, year: number): number => G.interestRate(year) - (perkOf(u).interest ?? 0);
/** The share a peak tariff takes off a town's peak, and the prices a flexibility pioneer or an old lineman pays less for. */
const peakCut = (u?: UtilityState): number => perkOf(u).peakCut ?? G.PEAK_TARIFF.cut;
const flexPrice = (u: UtilityState): number => perkOf(u).flexPrice ?? 1;
const tariffCost = (u: UtilityState, t: TownState): number => G.PEAK_TARIFF.krPerMwLimit * t.limitMw * flexPrice(u);
const refitCost = (u: UtilityState, t: TownState): number => refurbishCost(t.limitMw) * (perkOf(u).refurbish ?? 1);
/** The most of a transformer that may be on flexible agreements. */
const flexShare = (u: UtilityState): number => (has(u, 'control') ? GRID_TECH_EFFECT.flexShare : G.FLEX_AGREEMENT.maxShareOfLimit);
/** Years a new transformer takes after the year it is ordered: a digital grid model takes one off the larger ones. */
const leadOf = (u: UtilityState, size: TrafoSize = 'mid'): number => G.TRAFO.sizes[size].leadYears - (size !== 'same' && has(u, 'model') ? GRID_TECH_EFFECT.planYears : 0);
/** The chance that a town's transformer breaks down within a year: sensors catch some of the faults in time. */
const riskOf = (u: UtilityState, x: Trafo, year: number): number => breakRisk(x, year) * (has(u, 'sensors') ? GRID_TECH_EFFECT.breakRisk : 1) * (1 - powerOf(u, 'data'));
/** What a big customer pays to connect, kr. */
const bigFee = (u: UtilityState, mw: number): number => mw * G.REQUESTS.feeKrPerMw * (perkOf(u).fees ?? 1);
/** Load the January rule allows in a town: the share of its limit you set (a digital planner finds a little more), plus the flexibility secured there. MW. */
const roomOf = (u: UtilityState, t: TownState): number => t.limitMw * (u.connectShare + powerOf(u, 'planner')) + (u.secured[t.spec.id] ?? 0);
const rngOf = (u: UtilityState): Rng => { const r = new Rng(0); (r as unknown as { s: number }).s = u.rng; return r; };
const keepRng = (u: UtilityState, r: Rng): void => { u.rng = (r as unknown as { s: number }).s; };
const between = (r: Rng, [a, b]: [number, number]): number => a + (b - a) * r.next();
const monthIndex = (s: Simulation): number => s.year * 12 + s.month;

/** Steady growth: the peak a town would have this year from households and small firms alone, MW. */
export const organicMw = (t: TownState, year: number, u?: UtilityState): number => t.spec.peakMw * Math.pow(1 + t.spec.growth, year - D.START_YEAR) * ((u?.peakTariff?.[t.spec.id] ?? 9999) <= year ? 1 - peakCut(u) : 1) - (u?.released?.[t.spec.id] ?? 0);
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
  const u = sim.utility; const id = t.spec.id;
  // A peak tariff or a connection bought back lowers the peak, not the number of homes behind it.
  const homes = u ? ((u.organic[id] ?? 0) + (u.released[id] ?? 0)) / (u.shaved[id] ? 1 - peakCut(u) : 1) : t.spec.peakMw;
  return Math.round((homes + (u ? promisedMw(u, id) - (u.organic[id] ?? 0) : 0)) * G.GRID.customersPerMw);
}
const news = (sim: Simulation, kind: 'grid' | 'loss' | 'market', text: string): void => { sim.events.push({ hour: sim.hour, date: sim.dateLabel(), kind, text, own: true }); };
/** The load a town really draws at its design peak: steady growth connected, plus big customers as they ramp up. */
export function designPeak(sim: Simulation, u: UtilityState, t: TownState): number {
  return (u.organic[t.spec.id] ?? 0) + connectedReqs(u, t.spec.id).reduce((n, q) => n + q.mw * Math.min(1, (sim.year - (q.connectedYear ?? sim.year) + 1) / G.REQUESTS.rampYears), 0);
}
/** Connect what the policy allows this January: up to the share of the limit plus secured flexibility. Steady growth first,
 * then big requests oldest first. A paper request whose turn comes, or whose patience runs out, is withdrawn. */
function connect(sim: Simulation, u: UtilityState): void {
  const paid = (kr: number): void => { u.debt -= kr; u.cur.fees += kr; };
  for (const t of sim.towns) {
    const id = t.spec.id; const room = roomOf(u, t);
    if ((u.peakTariff[id] ?? 9999) <= sim.year && !u.shaved[id]) { const back = u.released[id] ?? 0; u.organic[id] = ((u.organic[id] ?? 0) + back) * (1 - peakCut(u)) - back; u.shaved[id] = true; }
    const before = u.organic[id] ?? 0;
    u.organic[id] = Math.max(before, Math.min(organicMw(t, sim.year, u), room - connectedReqs(u, id).filter((q) => !q.flexible).reduce((n, q) => n + q.mw, 0)));
    paid((u.organic[id] - before) * G.REQUESTS.feeKrPerMw);
    for (const q of waiting(u, id).sort((a, b) => a.year - b.year)) {
      if (!q.real && sim.year - q.year > q.patience) { q.status = 'withdrawn'; continue; }
      if (firmMw(u, id) + q.mw > room) continue;
      if (!q.real) { q.status = 'withdrawn'; continue; }
      q.status = 'connected'; q.connectedYear = sim.year; paid(bigFee(u, q.mw));
    }
  }
}
export const queueMw = (sim: Simulation, u: UtilityState): number => sim.towns.reduce((n, t) => n + townQueue(sim, u, t), 0);
/** Load waiting in one town, MW, and how far its wanted peak will be past its transformer limit in some years (1 = at the limit). */
export const townQueue = (sim: Simulation, u: UtilityState, t: TownState): number => Math.max(0, organicMw(t, sim.year, u) - (u.organic[t.spec.id] ?? 0)) + waiting(u, t.spec.id).reduce((n, q) => n + q.mw, 0);
export const townOutlook = (sim: Simulation, u: UtilityState, t: TownState, years: number): number => wantedMw(t, sim.year + years, u) / t.limitMw;
/** Draws the months of this year's big requests, from the company's own random stream. The first year has one, and it is scripted. */
function planRequests(sim: Simulation, u: UtilityState): void {
  const R = G.REQUESTS; if (sim.year === D.START_YEAR) { u.arrivals = [R.first.month]; return; }
  const r = rngOf(u); const left = Array.from({ length: R.months[1] - R.months[0] + 1 }, (_, i) => R.months[0] + i);
  u.arrivals = Array.from({ length: R.perYear(sim.year) }, () => left.splice(Math.floor(r.next() * left.length), 1)[0]).sort((a, b) => a - b); keepRng(u, r);
}
/** A big customer asks for a connection. If it fits, it simply waits for January; if not, the player has to choose. */
function newRequest(sim: Simulation, u: UtilityState): void {
  const r = rngOf(u); const R = G.REQUESTS; const first = sim.year === D.START_YEAR; const map = has(u, 'map');
  const next = (t: TownState): number => Math.max(u.organic[t.spec.id] ?? 0, organicMw(t, sim.year + 1, u)) + [...waiting(u, t.spec.id), ...connectedReqs(u, t.spec.id).filter((q) => !q.flexible)].reduce((n, q) => n + q.mw, 0);
  let t: TownState; let mw: number; let real = true; let patience = R.patience[1];
  if (first) {
    t = [...sim.towns].sort((a, b) => next(b) / b.limitMw - next(a) / a.limitMw)[0];
    mw = Math.max(R.first.minMw, t.limitMw - next(t) + between(r, R.first.overMw));
  } else {
    const pull = (x: TownState): number => (map && next(x) + G.REQUESTS.mw[0] * 4 <= roomOf(u, x) ? GRID_TECH_EFFECT.roomPull : 1);
    const weights = sim.towns.map((x) => x.spec.peakMw * (1 + 20 * x.spec.growth) * pull(x)); let x = r.next() * weights.reduce((a, b) => a + b, 0);
    t = sim.towns[weights.findIndex((w) => (x -= w) < 0)] ?? sim.towns[0];
    mw = between(r, R.mw) * (has(u, 'hubs') ? GRID_TECH_EFFECT.hubMw : 1); real = r.next() < (map ? GRID_TECH_EFFECT.realShare : R.realShare); patience = Math.round(between(r, R.patience));
  }
  keepRng(u, r);
  const q: BigRequest = { id: u.requests.length + 1, year: sim.year, town: t.spec.id, mw: Math.round(mw * 10) / 10, real, patience, status: 'waiting', ...(map ? { mapped: true } : {}) };
  const room = roomOf(u, t);
  const fits = next(t) + q.mw <= room; u.requests.push(q);
  if (fits) news(sim, 'grid', loc`${requestKind(q)}, ${t.spec.name}: asks for ${q.mw.toFixed(1)} MW. There is room, so it connects in January.`);
  else requestCard(sim, u, q, t);
}

const HOURS_DAY = 24;
function addCard(sim: Simulation, u: UtilityState, c: Omit<DsoCard, 'id' | 'hour'>): void {
  u.cards.push({ ...c, id: ++u.cardSeq, hour: sim.hour });
}
/** A town can take a new transformer order: none on the way, and it would be ready before the end. */
const canBuild = (sim: Simulation, t: TownState, faster = 0, lead = leadOf(sim.utility!)): string => (t.reinforceYear ? loc`New one due ${t.reinforceYear}` : sim.year + 1 + lead - faster > D.END_YEAR ? loc('Too late to finish') : '');

/** Why a big customer cannot be put on a flexible agreement now, or its agreement made firm ('' = it can). */
const flexBlock = (u: UtilityState, t: TownState, mw: number): string => (u.bankrupt ? loc('Bankrupt') : flexShare(u) * t.limitMw - flexibleMw(u, t.spec.id) < mw ? loc`At the ${Math.round(flexShare(u) * 100)}% limit` : '');
const firmBlock = (u: UtilityState, t: TownState, mw: number): string => (u.bankrupt ? loc('Bankrupt') : firmMw(u, t.spec.id) + mw > roomOf(u, t) ? loc('No room yet') : '');
/** What it costs to draw up a flexible agreement: nothing with a flex developer on the task force, kr. */
const drawUp = (u: UtilityState): number => (memberOf(u, 'flexdev') ? 0 : G.FLEX_AGREEMENT.drawUpKr);
/** The part of the connection fee paid when a flexible agreement is signed, and the rest when it is made firm, kr. */
const flexFee = (u: UtilityState, mw: number): number => bigFee(u, mw) * G.FLEX_AGREEMENT.feeShare * (1 + (memberOf(u, 'flexdev') ? FORCE_RULES.agreement[memberOf(u, 'flexdev')!.pips - 1] : 0));
const firmFee = (u: UtilityState, mw: number): number => bigFee(u, mw) * (1 - G.FLEX_AGREEMENT.feeShare);
/** Whoever stood in the queue in January leaves it now, and is not fined for in December. A paper request is gone for good. */
function leaveQueue(sim: Simulation, u: UtilityState, q: BigRequest): void {
  if (q.year < sim.year) u.cur.queueMw = Math.max(0, u.cur.queueMw - q.mw);
  if (!q.real) { q.status = 'withdrawn'; if (q.year < sim.year) u.cur.wantedMw -= q.mw; }
}
/** What it costs to strike off a customer who turns out to be serious, kr. */
const wrongFine = (u: UtilityState, q: BigRequest): number => q.mw * G.VISIT.wrongKrPerMw * levelOf(u).queue;
/** Connects a waiting customer on a flexible agreement. One that is only on paper withdraws instead. */
function signFlexible(sim: Simulation, u: UtilityState, q: BigRequest, t: TownState): void {
  const name = `${requestKind(q)}, ${t.spec.name}`;
  leaveQueue(sim, u, q); const work = drawUp(u); spend(u, 'opex', work);
  if (!q.real) { news(sim, 'grid', loc`${name}: it withdraws. The project was only on paper${work ? loc`, and the agreement cost ${mkr(work)} to draw up` : ''}.`); return; }
  q.status = 'connected'; q.connectedYear = sim.year; q.flexible = true;
  const kr = flexFee(u, q.mw); u.debt -= kr; u.cur.fees += kr;
  news(sim, 'grid', loc`${name}: connected on a flexible agreement, ${q.mw.toFixed(1)} MW.`);
}

/** Why an option on a card cannot be picked right now ('' = it can): things may have changed since the card came up. */
function optionBlock(sim: Simulation, u: UtilityState, c: DsoCard, key: string): string {
  if (c.matter === 'bargain' && key === 'buy') return canBuild(sim, sim.towns.find((x) => x.spec.id === c.town)!, G.COFUND.fasterYears);
  if (c.kind === 'breakdown' && key === 'replace') { const t = sim.towns.find((x) => x.spec.id === c.town)!; return t.reinforceYear ? loc`New one due ${t.reinforceYear}` : spareYear(sim) > D.END_YEAR ? loc('Too late to finish') : ''; }
  if (c.kind !== 'request') return '';
  const t = sim.towns.find((x) => x.spec.id === c.town)!; const q = u.requests.find((x) => x.id === c.reqId);
  if (key === 'flexible' && q) return flexBlock(u, t, q.mw);
  if (key === 'cofund') return canBuild(sim, t, G.COFUND.fasterYears);
  return '';
}
const mkr = (kr: number): string => loc`${(kr / 1e6).toFixed(kr < 1e7 ? 1 : 0)} Mkr`;

function requestCard(sim: Simulation, u: UtilityState, q: BigRequest, t: TownState): void {
  const name = requestKind(q);
  const cofund = G.reinforceCost(t.limitMw) * (1 - G.COFUND.share);
  addCard(sim, u, {
    kind: 'request', town: t.spec.id, reqId: q.id, until: sim.hour + G.CARDS.requestDays * HOURS_DAY, fallback: 'queue',
    title: `${name}, ${t.spec.name}`,
    text: loc`It wants ${q.mw.toFixed(1)} MW. The transformer in ${t.spec.name} is ${Math.round(t.limitMw)} MW and ${Math.round(wantedMw(t, sim.year, u) - q.mw)} MW is wanted already. Some requests are only on paper. Walk into town to look into this one.`,
    options: [
      { key: 'queue', label: loc('Put it in the queue'), cost: 0, note: loc`${mkr(q.mw * queueKr(u))} penalty a year`, about: loc('It is connected in the first January with room for it. For every year it starts in the queue, the regulator fines you in December.') },
      { key: 'flexible', label: loc('Flexible agreement'), cost: 0, note: `${drawUp(u) ? loc`costs ${drawUp(u) / 1e6}, pays` : loc('pays you')} ${mkr(flexFee(u, q.mw))}`, about: loc`Connect it now. It pays about half the usual fee, and is the first to be cut on overloaded evenings, for ${G.FLEX_AGREEMENT.cutKrPerMwh.toLocaleString(LOCALE)} kr per MWh. At most ${Math.round(flexShare(u) * 100)}% of a transformer may be on such terms. ${drawUp(u) ? loc`Drawing it up costs ${mkr(drawUp(u))}, also if the customer turns out to be only on paper.` : loc('Your flex developer draws it up for free.')}` },
      { key: 'cofund', label: loc('Share a transformer'), cost: cofund, about: loc`The customer pays ${Math.round(G.COFUND.share * 100)}% of a new transformer for ${t.spec.name} and you pay the rest while it is built. It is ready in January ${sim.year + 1 + leadOf(u) - G.COFUND.fasterYears}, a year sooner than usual. A customer that is only on paper withdraws.` },
    ],
  });
}

const neighbourOf = (sim: Simulation): string => G.PEERS.names[(sim.seed + sim.year) % G.PEERS.names.length];
/** The share of a storm's minutes one way of fighting it saves, and the chance that it works out. */
const stormCut = (u: UtilityState, way: G.StormWay): number => (way === 'overtime' ? G.OVERTIME.cut[u.crews] : G.STORM_WAYS[way].cut);
const stormOdds = (u: UtilityState, way: G.StormWay): number => (way === 'neighbour' && u.favour ? G.FAVOUR_ODDS : G.STORM_WAYS[way].odds ?? 1);
/** Compensation a way of fighting it saves: all of it if the lights are back in time. Generators spare the ones they reach. */
function compensationSaved(u: UtilityState, st: NonNullable<DsoCard['storm']>, way: G.StormWay): number {
  if (!st.compensation) return 0;
  return way === 'generators' ? st.compensation * stormCut(u, way) : st.hours * (1 - stormCut(u, way)) <= G.STORMS.compensateAfterHours ? st.compensation : 0;
}
function stormCard(sim: Simulation, u: UtilityState, storm: NonNullable<DsoCard['storm']>, names: string[], ways: G.StormWay[]): void {
  const K = G.STORM_KINDS[storm.kind ?? 'gale']; const nb = storm.neighbour!;
  const option = (way: G.StormWay): DsoCard['options'][number] => {
    const W = G.STORM_WAYS[way]; const odds = stormOdds(u, way); const saved = compensationSaved(u, storm, way); const hours = Math.round(storm.hours * (1 - stormCut(u, way)));
    const spared = saved > 0 && way !== 'generators' ? loc`, soon enough that no compensation is owed (${mkr(saved)} saved)` : '';
    const text: Record<G.StormWay, [string, string]> = {
      crews: [loc('Call in extra crews'), loc`Contractors from the south work beside yours. The lights are back after ${hours} hours${spared}.`],
      overtime: [loc('Own crews, double shifts'), loc`Your ${G.CREWS[u.crews].label.toLowerCase()} crews work through the night, and the lights are back after ${hours} hours${spared}. They are worn out for two months afterwards, and a new storm would last longer.`],
      neighbour: [loc`Ask ${nb} for crews`, loc`${u.favour ? loc`They owe you for the crews you lent. ` : ''}If they can spare any, the lights are back after ${hours} hours${spared}. You pay only if they come.`],
      helicopter: [loc('Helicopter along the lines'), loc`It finds every break from the air, and the lights are back after ${hours} hours${spared}. In fog it stays on the ground, and you pay all the same.`],
      generators: [loc('Mobile generators'), loc`The repairs take as long as they take, but lorries with generators give power to ${Math.round(stormCut(u, way) * 100)}% of those in the dark${saved > 0 ? loc`, who are then owed nothing (${mkr(saved)} saved)` : ''}.`],
    };
    return { key: way, label: text[way][0], cost: price(u, W.krPerTown) * storm.towns, about: text[way][1], ...(odds < 1 ? { odds } : {}) };
  };
  const tired = (u.tiredUntil ?? 0) > sim.hour;
  addCard(sim, u, {
    kind: 'storm', town: sim.towns.find((t) => t.spec.name === names[0])?.spec.id ?? sim.towns[0].spec.id, until: sim.hour + G.CARDS.stormDays * HOURS_DAY, fallback: 'wait', storm,
    title: loc`${K.name} over ${names.join(', ')}`,
    text: loc`${K.scene} ${Math.round(storm.customers / 1000)} thousand customers are without power, for up to ${Math.round(storm.hours)} hours with ${tired ? loc('your worn-out crews') : loc('the crews you have')}.${storm.hours > G.STORMS.compensateAfterHours ? loc` Past ${G.STORMS.compensateAfterHours} hours every customer is owed compensation.` : ''}`,
    options: [
      ...ways.map(option),
      { key: 'wait', label: loc('Own crews, usual shifts'), cost: 0, ...(storm.compensation > 0 ? { note: loc`${mkr(storm.compensation)} compensation` } : {}), about: loc('The outage runs its course.') },
    ],
  });
}
/** Carries out one way of fighting a storm. */
function fightStorm(sim: Simulation, u: UtilityState, st: NonNullable<DsoCard['storm']>, way: G.StormWay, cost: number, odds = 1): void {
  let ok = true; if (odds < 1) { const r = rngOf(u); ok = r.next() < odds; keepRng(u, r); }
  const nb = st.neighbour ?? loc('The neighbour'); const cut = stormCut(u, way); const hours = Math.round(st.hours); const now = Math.round(st.hours * (1 - cut));
  if (way === 'neighbour') delete u.favour;
  if (ok || way !== 'neighbour') spend(u, 'storms', cost);
  if (!ok) { news(sim, 'grid', way === 'neighbour' ? loc`${nb} has storm damage of its own and sends nobody. It takes ${hours} hours, and costs nothing extra.` : loc`Fog keeps the helicopter on the ground. It takes the full ${hours} hours.`); return; }
  u.minutes = Math.max(0, u.minutes - st.minutes * cut);
  const saved = compensationSaved(u, st, way); if (saved) { u.debt -= saved; u.cur.compensation -= saved; }
  if (way === 'overtime') u.tiredUntil = sim.hour + G.OVERTIME.tiredDays * HOURS_DAY;
  const lights = loc`the last lights are back after ${now} hours instead of ${hours}.`; const none = saved && way !== 'generators' ? loc(' No compensation is owed.') : '';
  news(sim, 'grid', way === 'crews' ? loc`Extra crews arrive: ${lights}${none}` : way === 'overtime' ? loc`Your crews work through the night: ${lights}${none} They need two months to recover.`
    : way === 'neighbour' ? loc`${nb} sends its crews: ${lights}${none}` : way === 'helicopter' ? loc`The helicopter finds every break: ${lights}${none}` : loc`Generators hum in the streets while the lines are mended.${saved ? loc` ${mkr(saved)} less compensation is owed.` : ''}`);
}

const trafoOf = (u: UtilityState, town: string): Trafo => u.trafo[town];
/** The chance that a transformer run hot gives way: an old one adds its own yearly chance of breaking down. */
const hotFail = (sim: Simulation, u: UtilityState, t: TownState): number => G.COLD.hotFailChance + riskOf(u, trafoOf(u, t.spec.id), sim.year);
/** The year a spare transformer from the common reserve can be in place: next January, or the one after if that is weeks away. */
const spareYear = (sim: Simulation): number => sim.year + (sim.month > 8 ? 2 : 1);

/** An old transformer gives up. A hired one can stand in within hours; the question is what to do with the wreck. */
function breakdown(sim: Simulation, u: UtilityState, t: TownState): void {
  const B = G.BREAKDOWN; const id = t.spec.id; const x = trafoOf(u, id); const name = t.spec.name; const p = u.projects.find((q) => q.town === id);
  u.minutes += townCustomers(sim, t) * B.hours * 60; x.soundUntil = sim.hour + B.soundDays * HOURS_DAY; delete u.townMode[id];
  news(sim, 'loss', loc`The transformer in ${name} breaks down. It was built in ${x.built}. The whole town is dark.`);
  addCard(sim, u, {
    kind: 'breakdown', town: id, until: sim.hour + G.CARDS.breakdownDays * HOURS_DAY, fallback: 'repair', title: loc`Transformer down, ${name}`,
    text: loc`The transformer in ${name} has burnt out after ${sim.year - x.built} years, and ${Math.round(townCustomers(sim, t) / 1000)} thousand customers are without power. ${p ? loc`The new one is not due until January ${p.readyYear}.` : loc('Something has to carry the town until it works again.')}`,
    options: [
      { key: 'repair', label: loc('Repair it on site'), cost: price(u, B.repairKr), about: loc`The town is dark for ${B.repairHours} hours. Then the old transformer runs again, as old as before. It should hold for a year.` },
      { key: 'hire', label: loc('Hire one meanwhile'), cost: price(u, B.hireKr), about: loc`A transformer on a lorry gives the town power after ${B.hours} hours, while the old one is mended. It is as old as before, and should hold for a year.` },
      { key: 'replace', label: loc('Replace it for good'), cost: price(u, B.repairKr) + sizeCost('same', t.limitMw), about: loc`The hired one stays until a new transformer of the same size is in place, in January ${spareYear(sim)}. The town is dark for ${B.hours} hours. ${mkr(price(u, B.repairKr))} is the hire, and the rest is paid while it is built.` },
    ],
  });
}

function coldCard(sim: Simulation, u: UtilityState, t: TownState, mw: number): void {
  const C = G.COLD;
  u.coldQuiet[t.spec.id] = sim.hour + C.quietDays * HOURS_DAY;
  addCard(sim, u, {
    kind: 'cold', town: t.spec.id, until: sim.hour + G.CARDS.coldDays * HOURS_DAY, fallback: 'cut',
    title: loc`Cold snap in ${t.spec.name}`,
    text: loc`The transformer in ${t.spec.name} carries ${t.demandMw.toFixed(1)} MW and is built for ${t.limitMw.toFixed(1)}. The forecast says ${C.days} more days like this.`,
    options: [
      { key: 'spot', label: loc('Buy emergency flexibility'), cost: mw * 4 * C.days * C.spotKrPerMwh, note: loc`about ${mkr(Math.max(1e5, mw * 4 * C.days * C.spotKrPerMwh))}`, about: loc`Pay large customers ${C.spotKrPerMwh.toLocaleString(LOCALE)} kr per MWh to hold back for ${C.days} days. Nobody loses power.` },
      { key: 'hot', label: loc('Run the transformer hot'), cost: 0, odds: 1 - hotFail(sim, u, t), about: loc`Nobody loses power for ${C.days} days, unless it fails${conditionOf(trafoOf(u, t.spec.id), sim.year) === 'sound' ? '' : loc`, and it was built in ${trafoOf(u, t.spec.id).built}`}: then the whole town is dark for about ${C.failHours} hours and the repair costs ${mkr(price(u, C.repairKr))}.` },
      { key: 'cut', label: loc('Cut load in turns'), cost: 0, note: loc`${Math.round(G.QUALITY.shedKrPerMwh / 1000)} kkr per MWh cut`, about: loc('Rolling cuts on the coldest evenings: minutes without power, and the regulator deducts for every MWh.') },
    ],
  });
}

function floodCard(sim: Simulation, u: UtilityState): void {
  const F = G.FLOOD; const water = sim.waterOf(sim.year); const wet = D.HYDRO.flood.wet;
  const open = damTowns(sim).filter((id) => !u.raised[id]); if (!open.length) return;
  const r = rngOf(u); const id = open[Math.floor(r.next() * open.length)]; keepRng(u, r);
  const t = sim.towns.find((x) => x.spec.id === id)!;
  const chance = F.chance[0] + (F.chance[1] - F.chance[0]) * Math.min(1, (water - wet) / (1 - wet));
  addCard(sim, u, {
    kind: 'flood', town: id, until: sim.hour + F.days * HOURS_DAY, fallback: 'wait',
    title: loc`Spring flood, ${t.spec.name}`,
    text: loc`Fjällkraft's reservoir is spilling after a wet melt, and the river is rising toward the substation in ${t.spec.name}. If the water gets in, the town is dark for a day and the switchgear must be rebuilt.`,
    options: [
      { key: 'sandbags', label: loc('Sandbags and pumps'), cost: price(u, F.sandbagsKr), odds: 1 - F.sandbagChance, about: loc('Crews wall the substation in. The river will very likely stay out this spring.') },
      { key: 'raise', label: loc('Raise the switchgear'), cost: price(u, F.raiseKr), about: loc`Lift the switchgear above the flood line. ${t.spec.name} is safe from spring floods for good.` },
      { key: 'wait', label: loc('Watch and wait'), cost: 0, odds: 1 - chance, about: loc`It may crest below the substation. If it does not, ${t.spec.name} is dark for a day and the repair costs ${mkr(price(u, F.repairKr))}.` },
    ],
  });
}

/** The town as an everyday matter sees it, and the options it gives. */
function matterTown(sim: Simulation, u: UtilityState, t: TownState, mw: number): MatterTown {
  return { name: t.spec.name, limitMw: t.limitMw, customers: townCustomers(sim, t), neighbour: neighbourOf(sim), mw, transformerKr: G.reinforceCost(t.limitMw), price: levelOf(u).events };
}
/** Brings up an everyday matter that fits the month and has not come up for a while. False if none does. */
function matterCard(sim: Simulation, u: UtilityState): boolean {
  const r = rngOf(u); const tight = [...sim.towns].sort((a, b) => townOutlook(sim, u, b, 3) - townOutlook(sim, u, a, 3));
  const towns = (key: string): TownState[] => (key === 'bury' ? sim.towns.filter((t) => !u.buried[t.spec.id]) : key === 'trees' ? sim.towns.filter((t) => !u.buried[t.spec.id])
    : key === 'switchgear' ? sim.towns.filter((t) => sim.year - trafoOf(u, t.spec.id).built >= 28) : key === 'spare' ? tight.slice(0, 5) : key === 'bargain' ? tight.filter((t) => !canBuild(sim, t, G.COFUND.fasterYears) && townOutlook(sim, u, t, 3) > 0.92).slice(0, 2) : sim.towns);
  const keys = Object.keys(MATTERS).filter((k) => MATTERS[k].months.includes(sim.month) && sim.year - (u.matters[k] ?? -99) >= MATTERS[k].every && towns(k).length);
  if (!keys.length) return false;
  // The ones that have waited longest come first, with luck between them.
  const oldest = Math.min(...keys.map((k) => u.matters[k] ?? 0)); const pick = keys.filter((k) => (u.matters[k] ?? 0) <= oldest + 1);
  const key = pick[Math.floor(r.next() * pick.length)]; const list = towns(key); const t = list[Math.floor(r.next() * list.length)];
  const mw = Math.round(between(r, G.MATTER_PACE.spareMw) * 10) / 10; keepRng(u, r);
  const spec = MATTERS[key]; const m = matterTown(sim, u, t, mw); u.matters[key] = sim.year;
  addCard(sim, u, {
    kind: 'matter', matter: key, mw, town: t.spec.id, until: sim.hour + G.CARDS.matterDays * HOURS_DAY, fallback: spec.fallback, title: spec.title(m), text: spec.text(m),
    options: spec.options(m).map(({ key: k, label, cost, about, odds, pays }) => ({ key: k, label, cost, about, ...(odds !== undefined ? { odds } : {}), ...(pays ? { note: loc`pays you ${mkr(pays)}` } : {}) })),
  });
  return true;
}
function answerMatter(sim: Simulation, u: UtilityState, c: DsoCard, t: TownState, choice: string): void {
  const o: MatterOption = MATTERS[c.matter!].options(matterTown(sim, u, t, c.mw ?? 0)).find((x) => x.key === choice)!; const id = t.spec.id;
  const dark = (x: { share: number; hours: number }): void => { u.minutes += townCustomers(sim, t) * x.share * x.hours * 60; };
  if (o.effect === 'transformer') {
    const ready = sim.year + 1 + leadOf(u) - G.COFUND.fasterYears; t.reinforceYear = ready;
    u.projects.push({ town: id, orderedYear: sim.year, readyYear: ready, cost: o.cost, spent: 0 });
  } else if (o.cost) spend(u, o.effect ? 'capex' : 'storms', o.cost);
  if (o.pays) { u.debt -= o.pays; u.cur.fees += o.pays; }
  if (o.effect === 'bury') u.buried[id] = true;
  if (o.effect === 'release') { u.released[id] = (u.released[id] ?? 0) + (c.mw ?? 0); u.organic[id] = Math.max(0, (u.organic[id] ?? 0) - (c.mw ?? 0)); }
  if (o.out) dark(o.out);
  let ok = true;
  if (o.odds !== undefined && o.fail) { const r = rngOf(u); ok = r.next() < o.odds; keepRng(u, r); }
  if (!ok) { dark(o.fail!); spend(u, 'storms', o.fail!.repairKr); }
  if (c.matter === 'lend' && ok && choice === 'lend') u.favour = true;
  const text = ok ? o.done : o.fail!.news; if (text) news(sim, ok ? 'grid' : 'loss', c.matter === 'lend' && ok ? text : `${t.spec.name}: ${text}`);
}

/** Carries out the player's answer to a card (or the fallback when time runs out). */
function answer(sim: Simulation, u: UtilityState, c: DsoCard, choice: string): boolean {
  const o = c.options.find((x) => x.key === choice); if (!o || optionBlock(sim, u, c, choice)) return false;
  u.cards = u.cards.filter((x) => x.id !== c.id);
  if (c.kind === 'offer') {
    const m = memberOf(u, c.role!); if (!m) return true; let stays = choice === 'raise';
    if (choice === 'raise') m.salary += o.cost;
    if (choice === 'bonus') { spend(u, 'opex', o.cost); const r = rngOf(u); stays = r.next() < (o.odds ?? 1); keepRng(u, r); }
    if (!stays) leave(u, m.role);
    news(sim, stays || choice === 'go' ? 'grid' : 'loss', stays ? loc`${m.name} stays on the task force.` : loc`${m.name} leaves the task force${choice === 'bonus' ? loc(' all the same') : ''}. The desk is free.`); return true;
  }
  const t = sim.towns.find((x) => x.spec.id === c.town)!;
  const town = t.spec.name;
  if (c.kind === 'request') {
    const q = u.requests.find((x) => x.id === c.reqId); if (!q || q.status !== 'waiting' || choice === 'queue') return true;
    const name = requestKind(q);
    if (choice === 'flexible') { signFlexible(sim, u, q, t); return true; }
    if (!q.real) { q.status = 'withdrawn'; news(sim, 'grid', loc`${name}, ${town}: it withdraws. The project was only on paper.`); return true; }
    if (choice === 'cofund') {
      const ready = sim.year + 1 + leadOf(u) - G.COFUND.fasterYears; t.reinforceYear = ready;
      u.projects.push({ town: t.spec.id, orderedYear: sim.year, readyYear: ready, cost: o.cost, spent: 0 });
      news(sim, 'grid', loc`${name}, ${town}: it signs. The shared transformer is ready in January ${ready}.`);
    }
    return true;
  }
  if (c.kind === 'matter') { answerMatter(sim, u, c, t, choice); return true; }
  if (c.kind === 'storm') { if (c.storm && choice !== 'wait') fightStorm(sim, u, c.storm, choice as G.StormWay, o.cost, o.odds); return true; }
  if (c.kind === 'flood') {
    const F = G.FLOOD; const odds = o.odds ?? 1;
    if (choice === 'raise') { spend(u, 'storms', o.cost); u.raised[t.spec.id] = true; news(sim, 'grid', loc`The switchgear in ${town} is lifted above the flood line, for good.`); return true; }
    if (choice === 'sandbags') spend(u, 'storms', o.cost);
    const r = rngOf(u); const dry = r.next() < odds; keepRng(u, r);
    if (!dry) {
      u.minutes += townCustomers(sim, t) * F.hours * 60; spend(u, 'storms', price(u, F.repairKr));
      news(sim, 'loss', loc`The river reaches the substation in ${t.spec.name}. The town is dark for a day and the switchgear must be rebuilt.`);
    } else news(sim, 'grid', loc`The river crests below the substation in ${t.spec.name}.`);
    return true;
  }
  if (c.kind === 'breakdown') {
    const B = G.BREAKDOWN; const x = trafoOf(u, t.spec.id);
    if (choice === 'replace') {
      const ready = spareYear(sim); spend(u, 'storms', price(u, B.repairKr)); t.reinforceYear = ready; x.soundUntil = (ready - D.START_YEAR) * 365 * HOURS_DAY;
      u.projects.push({ town: t.spec.id, orderedYear: sim.year, readyYear: ready, cost: sizeCost('same', t.limitMw), spent: 0, factor: 1 });
      news(sim, 'grid', loc`${town}: a hired transformer carries the town until the new one arrives in January ${ready}.`); return true;
    }
    spend(u, 'storms', o.cost); if (choice === 'repair') u.minutes += townCustomers(sim, t) * (B.repairHours - B.hours) * 60;
    news(sim, 'grid', choice === 'repair' ? loc`${town}: the old transformer runs again after ${B.repairHours} hours.` : loc`${town}: a transformer on a lorry carries the town while the old one is mended.`); return true;
  }
  if (c.kind === 'cold' && choice !== 'cut') {
    u.townMode[t.spec.id] = { mode: choice as 'spot' | 'hot', until: sim.hour + G.COLD.days * HOURS_DAY };
    if (choice === 'hot') {
      const r = rngOf(u); const fails = r.next() >= (o.odds ?? 1); keepRng(u, r);
      if (!fails) news(sim, 'grid', loc`The transformer in ${town} is running hot, and holding.`);
      if (fails) {
        u.minutes += townCustomers(sim, t) * G.COLD.failHours * 60; spend(u, 'storms', price(u, G.COLD.repairKr)); delete u.townMode[t.spec.id];
        news(sim, 'loss', loc`The transformer in ${t.spec.name} fails under the strain. The town is dark for ${G.COLD.failHours} hours.`);
      }
    }
    if (choice === 'spot') news(sim, 'grid', loc`Large customers in ${town} hold back for ${G.COLD.days} days. Nobody loses power.`);
  }
  return true;
}

/** Brings a grid company saved before decision cards up to date. */
export function upgradeUtility(u: UtilityState, sim: Simulation): void {
  u.cards ??= []; u.cardSeq ??= 0; u.townMode ??= {}; u.coldQuiet ??= {}; u.peakTariff ??= {}; u.boost ??= {}; u.hydro ??= {}; u.raised ??= {}; u.shaved ??= {};
  u.buried ??= {}; u.released ??= {}; u.arrivals ??= []; u.matters ??= {}; u.nextMatter ??= 0;
  // Saved when research had one project at a time.
  { const old = u.research as (GridResearch & { active?: GridResearch['runs'][number] }) | undefined; if (old && !old.runs) { old.runs = old.active ? [old.active] : []; delete old.active; } }
  // Saved before transformers had an age: those that are larger than at the start have been replaced since.
  if (!u.trafo) { u.trafo = dealTrafos(sim.seed, sim.towns.map((t) => t.spec.id)); for (const t of sim.towns) if (t.limitMw > t.spec.limitMw * 1.01) u.trafo[t.spec.id].built = Math.max(2012, sim.year - 2); }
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
  if (u.bankrupt) return loc('Bankrupt');
  if (u.hydro[t.spec.id]?.year === sim.year) return loc('Booked for the winter');
  if (sim.month < H.fromMonth || sim.month > H.lastMonth) return sim.year >= D.END_YEAR && sim.month > H.lastMonth ? loc('No more winters to book') : loc('Offered from June');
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
  return waccOf(u, year) * u.rab + u.rab / G.GRID.lifeYears + opexAllowance(sim, u, year);
}

function newYear(sim: Simulation, year = sim.year): DsoYear {
  return { year, tariffs: 0, opex: 0, reinvest: 0, capex: 0, interest: 0, flex: 0, storms: 0, compensation: 0, penalty: 0, curtailedMwh: 0, allowed: 0, quality: 0, saidi: 0, shedMwh: 0, customers: customers(sim, year), queueMw: 0, wantedMw: 0, fees: 0 };
}

export function newUtility(sim: Simulation, name = 'Fjällmark Elnät', level: D.Difficulty = 'medium'): UtilityState {
  const startDebt = G.LEVELS[level].startDebt;
  const rab = sim.towns.reduce((n, t) => n + t.limitMw * G.GRID.assetKrPerMw, 0);
  const u: UtilityState = {
    name, level, debt: rab * startDebt, rab, monthsOverLimit: 0, bankrupt: false, crews: 'normal', connectShare: G.GRID.connectShare, requests: [], pilot: false, flexReward: 0, lobbied: 0, cards: [], cardSeq: 0, townMode: {}, coldQuiet: {}, trafo: dealTrafos(sim.seed, sim.towns.map((t) => t.spec.id)), peakTariff: {}, boost: {}, hydro: {}, raised: {}, shaved: {}, buried: {}, released: {}, arrivals: [G.REQUESTS.first.month], matters: {}, nextMatter: 0, startEquity: rab * (1 - startDebt),
    organic: Object.fromEntries(sim.towns.map((t) => [t.spec.id, Math.min(t.spec.peakMw, t.limitMw * D.DSO.connectionCapOverLimit)])), secured: {},
    projects: [], tender: {}, expected: 0,
    cur: undefined as unknown as DsoYear, books: [], minutes: 0, peakMw: 0, rng: (sim.seed * 2246822519 + 97) >>> 0,
  };
  u.cur = newYear(sim);
  u.expected = baseCap(sim, u);
  const r = rngOf(u); u.nextMatter = Math.round(between(r, G.MATTER_PACE.firstDays)) * HOURS_DAY; keepRng(u, r);
  return u;
}

const u$ = (sim: Simulation): UtilityState => sim.utility!;
const spend = (u: UtilityState, key: keyof DsoYear, kr: number): void => { u.debt += kr; (u.cur[key] as number) += kr; };
/** From this year the regulator covers what the company pays for flexibility. */
export const flexCovered = (year: number): boolean => year >= G.FLEX_COVERED_FROM;

/** The grid company's decisions about the wires, made by the player. */
export const playerGrid: GridOperator = {
  orderReinforcement: () => undefined, // ordered by the 'reinforce' action instead
  reinforceFactor: (sim, t) => sim.utility?.projects.find((p) => p.town === t.spec.id)?.factor ?? G.REINFORCE.factor,
  tenderNeed: (sim, t) => (sim.reformOpen('local') ? sim.utility?.tender[t.spec.id]?.mw ?? 0 : 0),
  // With a provider bonus every price in the tender is lifted by it; bids stay shares of the ceiling.
  tenderCeiling: (sim, t) => (sim.utility?.tender[t.spec.id]?.ceiling ?? D.LOCAL_MARKET.krPerMwSeason) * (sim.utility && bonusOn(sim, sim.utility, t.spec.id) ? 1 + G.PROVIDER_BONUS.share : 1),
  extraSites: (sim, town, asset) => extraSites(sim.utility, town, asset),
  signingShare: (sim, town) => ((sim.utility?.boost[town]?.freeUntil ?? 0) > sim.hour || (sim.utility && devIn(sim.utility, town)) ? 0 : 1),
  steer: (sim, c) => (sim.utility ? steer(sim, sim.utility, c) : []),
  designPeak: (sim, t) => designPeak(sim, sim.utility!, t),

  hour(sim) {
    const u = u$(sim); if (u.bankrupt) return;
    if (sim.hourOfDay === 0) {
      for (const x of [...(u.research?.runs ?? [])]) if (sim.hour >= x.readyHour) finishResearch(sim, u, x.id);
      forceDay(sim, u);
      storms(sim, u);
      sim.towns.forEach((t, i) => { const x = trafoOf(u, t.spec.id); if ((x.soundUntil ?? 0) <= sim.hour && breaksToday(sim.seed, sim.hour, sim.month, i, riskOf(u, x, sim.year))) breakdown(sim, u, t); });
      // One thing at a time: a matter waits while another card is open, and until something fits the season.
      if (sim.hour >= u.nextMatter && !u.cards.length && !(sim.year === D.END_YEAR && sim.month === 11) && matterCard(sim, u)) {
        const r = rngOf(u); u.nextMatter = sim.hour + Math.round(between(r, sim.year < G.MATTER_PACE.lateFrom ? G.MATTER_PACE.gapDays : G.MATTER_PACE.lateGapDays)) * HOURS_DAY; keepRng(u, r);
      }
    }
    for (const c of u.cards) if (c.until <= sim.hour) answer(sim, u, c, c.fallback);
    const total = sim.towns.reduce((n, t) => n + t.demandMw, 0);
    if (total > u.peakMw) u.peakMw = total;
  },

  shed(sim, t, mw) {
    const u = u$(sim); if (u.bankrupt) return;
    const id = t.spec.id; const mode = u.townMode[id];
    if (has(u, 'forecast') && (sim.month >= 10 || sim.month <= 2)) mw -= (u.secured[id] ?? 0) * (1 - 1 / (1 + GRID_TECH_EFFECT.forecast)); // called on just when it counts
    mw -= hydroNow(sim, u, id); if (mw < 0.05) return; // Fjällkraft's station runs at the peak
    if (mode && mode.until > sim.hour && mode.mode === 'hot') return;
    // Customers on flexible agreements are cut first, for a small compensation instead of an outage.
    const cut = Math.min(mw, connectedReqs(u, id).filter((q) => q.flexible).reduce((n, q) => n + q.mw * Math.min(1, (sim.year - (q.connectedYear ?? sim.year) + 1) / G.REQUESTS.rampYears), 0));
    if (cut > 0) { spend(u, 'compensation', cut * G.FLEX_AGREEMENT.cutKrPerMwh); u.cur.curtailedMwh = (u.cur.curtailedMwh ?? 0) + cut; mw -= cut; if (mw < 0.05) return; }
    if (mode && mode.until > sim.hour) { spend(u, 'flex', mw * G.COLD.spotKrPerMwh); return; }
    if ((u.coldQuiet[id] ?? 0) <= sim.hour && !u.cards.some((c) => c.kind === 'cold' && c.town === id)) coldCard(sim, u, t, mw);
    u.cur.shedMwh += mw;
    u.minutes += (mw / Math.max(1, t.demandMw)) * townCustomers(sim, t) * 60;
  },

  flexPaid(sim, _t, kr) { const u = u$(sim); spend(u, 'flex', u.pilot && sim.year < D.REFORMS.local.baseYear ? kr * (1 - G.PILOT.grantShare) : kr); },

  monthStart(sim) {
    const u = u$(sim); if (u.bankrupt) return;
    if (sim.month === 0) {
      for (const p of u.projects) if (p.readyYear === sim.year) { if (p.spent < p.cost) { spend(u, 'capex', p.cost - p.spent); p.spent = p.cost; } u.rab += p.cost; u.trafo[p.town] = { built: sim.year }; }
      u.projects = u.projects.filter((p) => p.readyYear > sim.year);
      planRequests(sim, u);
      connect(sim, u);
      const moves = peerMoves(u, dsoLeague(sim), sim.year);
      if (moves.length) { u.peerMoves = [...(u.peerMoves ?? []), ...moves]; news(sim, 'market', loc`You lead the regulator's table, and the others answer. ${moves.map((m) => `${m.name} ${m.text}`).join('. ')}.`); }
      u.cur.queueMw = queueMw(sim, u); u.cur.wantedMw = sim.towns.reduce((n, t) => n + wantedMw(t, sim.year, u), 0); u.cur.customers = customers(sim);
    }
    for (const m of u.arrivals) if (m === sim.month) newRequest(sim, u);
    if (sim.month === 10) for (const t of sim.towns) u.secured[t.spec.id] = ((t.marketOpen ? Object.values(t.alloc).reduce((n, mw) => n + mw, 0) : 0) + hydroNow(sim, u, t.spec.id)) * (has(u, 'forecast') ? 1 + GRID_TECH_EFFECT.forecast : 1);
    if (sim.month === D.HYDRO.flood.months[0] && sim.waterOf(sim.year) >= D.HYDRO.flood.wet) floodCard(sim, u);
    const billed = u.expected / 12;
    u.debt -= billed; u.cur.tariffs += billed;
    spend(u, 'opex', (opexAllowance(sim, u) * G.CREWS[u.crews].opex * (has(u, 'drones') ? GRID_TECH_EFFECT.opex : 1)) / 12);
    spend(u, 'opex', forcePay(u) / 12);
    if (develop(sim, u)) {
      const m = memberOf(u, 'flexdev')!; const was = m.town!; m.town = thinTown(sim, u);
      if (m.town !== was) { const name = (id: string): string => sim.towns.find((t) => t.spec.id === id)!.spec.name; news(sim, 'market', loc`Task force: ${m.name} has asked everyone in ${name(was)} and goes on to ${name(m.town)}.`); }
    }
    spend(u, 'reinvest', (u.rab / G.GRID.lifeYears / 12) * (has(u, 'renewal') ? GRID_TECH_EFFECT.renewal : 1));
    spend(u, 'interest', (Math.max(0, u.debt) * interestOf(u, sim.year)) / 12);
    // Paid in equal parts over the months left, also when it was ordered late in a year or rushed.
    for (const p of u.projects) { const m = (p.cost - p.spent) / Math.max(1, (p.readyYear - sim.year) * 12 - sim.month); p.spent += m; spend(u, 'capex', m); }
    if (u.debt > debtLimit(u)) { if (++u.monthsOverLimit >= G.GRID.monthsOverLimitToBankrupt) { u.bankrupt = true; news(sim, 'loss', loc`${u.name} cannot pay its lenders and goes bankrupt.`); } }
    else u.monthsOverLimit = 0;
  },

  yearEnd(sim) {
    const u = u$(sim); const y = u.cur;
    const n = customers(sim);
    u.minutes += n * (G.QUALITY.baseMinutes - (has(u, 'switches') ? GRID_TECH_EFFECT.switchMinutes : 0)) * G.CREWS[u.crews].outage;
    y.saidi = u.minutes / n;
    const base = baseCap(sim, u);
    const q = G.QUALITY;
    y.quality = Math.max(-q.maxShare * base, Math.min(q.maxShare * base, (q.normMinutes - y.saidi) * q.krPerMinute * n)) - y.shedMwh * q.shedKrPerMwh;
    y.allowed = base + y.quality + flexCover(sim.year, u) * y.flex;
    spend(u, 'penalty', (y.queueMw ?? 0) * queueKr(u));
    // Bills are trued up to exactly what the regulator allows.
    const settle = y.allowed - y.tariffs; u.debt -= settle; y.tariffs += settle;
    y.peakMw = u.peakMw; y.debt = u.debt; y.debtLimit = debtLimit(u); u.books.push(y);
    u.minutes = 0; u.peakMw = 0;
    const next = sim.year + 1;
    u.cur = newYear(sim, next);
    u.expected = baseCap(sim, u, next) + y.quality + flexCover(next, u) * y.flex;
  },
};

/** Share of flexibility costs the regulator allows in the cap: none before it covers them, then all plus any reward. */
const flexCover = (year: number, u: UtilityState): number => (flexCovered(year) ? 1 + u.flexReward : 0);

/** A project is ready: it is in use from today. */
function finishResearch(sim: Simulation, u: UtilityState, id: GridTech): void {
  const before = desksOf(u); u.research = { done: [...(u.research?.done ?? []), id], runs: (u.research?.runs ?? []).filter((x) => x.id !== id) };
  if (id === 'rating') for (const t of sim.towns) t.limitMw *= 1 + GRID_TECH_EFFECT.rating;
  news(sim, 'grid', loc`Research done: ${GRID_TECH[id].name}. ${GRID_TECH[id].done}${desksOf(u) > before ? loc(' There is room for one more on the task force.') : ''}`);
}

/** The task force grows with the work, and someone hired from outside gets an offer from another company now and then. */
function forceDay(sim: Simulation, u: UtilityState): void {
  const F = FORCE_RULES;
  for (const m of u.force?.members ?? []) {
    const days = Math.floor((sim.hour - m.sinceHour) / HOURS_DAY);
    if (m.pips < 3 && days > 0 && days % (F.yearsPerPip * 365) === 0) { m.pips++; news(sim, 'grid', loc`Task force: ${m.name} has grown into the job${m.pips === 3 ? loc(' and is one of the best in the country') : ''}.`); }
    if (m.own || sim.hour < (u.nextOffer ?? 0) || days < F.offerAfterDays || u.cards.length) continue;
    const r = rngOf(u); const call = r.next() < F.offerPerDay; keepRng(u, r); if (!call) continue;
    u.nextOffer = sim.hour + F.offerAfterDays * HOURS_DAY; const more = Math.round((m.salary * F.raise) / 100_000) * 100_000; const from = neighbourOf(sim); const first = m.name.split(' ')[0];
    addCard(sim, u, {
      kind: 'offer', town: '', role: m.role, until: sim.hour + F.days * HOURS_DAY, fallback: 'raise', title: loc`${m.name} has an offer`,
      text: loc`${from} wants your ${FORCE[m.role].label.toLowerCase()}. ${first} has worked here since ${D.START_YEAR + Math.floor(m.sinceHour / 8760)}, and says the choice is yours.`,
      options: [
        { key: 'raise', label: loc('Match the offer'), cost: more, note: loc`${mkr(more)} more a year`, about: loc`${first} stays, with higher pay from now on.` },
        { key: 'bonus', label: loc('A bonus and a talk'), cost: F.bonusKr, odds: F.bonusOdds, about: loc`You pay once and hope it is enough. If not, ${first} takes the bonus and leaves.` },
        { key: 'go', label: loc('Wish them luck'), cost: 0, about: loc`${first} leaves today. The desk is free, and their projects go to consultants.` },
      ],
    });
  }
}
/** Someone leaves the task force: what they led goes on with consultants. */
function leave(u: UtilityState, role: ForceRole): void {
  if (!u.force) return; u.force.members = u.force.members.filter((m) => m.role !== role); u.cards = u.cards.filter((c) => c.kind !== 'offer' || c.role !== role);
  for (const x of u.research?.runs ?? []) if (rowIds(role).includes(x.id)) delete x.led;
}
/** The town that needs a flex developer the most: the tightest one where not everyone has been asked. */
const thinTown = (sim: Simulation, u: UtilityState): string => { const left = sim.towns.filter((t) => !devFull(u.boost[t.spec.id], t.limitMw)); return [...(left.length ? left : sim.towns)].sort((a, b) => townOutlook(sim, u, b, 2) - townOutlook(sim, u, a, 2))[0].spec.id; };

function storms(sim: Simulation, u: UtilityState): void {
  const S = G.STORMS; const r = rngOf(u);
  // The first autumn always has one storm worth deciding on.
  const F = G.FIRST_STORM; const due = sim.year === D.START_YEAR && sim.dayOfYear === F.dayOfYear && !u.firstStorm;
  if (r.next() < S.dailyChance[sim.month] || due) {
    const k = due ? F.towns : Math.round(between(r, S.towns)); const struck = [...sim.towns].sort(() => r.next() - 0.5).slice(0, k);
    const hit = struck.filter((t) => !u.buried[t.spec.id]);
    // What kind of weather it is decides how bad it gets and what can be done about it.
    const kinds = Object.keys(G.STORM_KINDS) as G.StormKind[]; const weights = kinds.map((x) => G.STORM_KINDS[x].weight[sim.month]); let roll = r.next() * weights.reduce((n, w) => n + w, 0);
    const kind = due ? 'gale' : kinds.find((_, i) => (roll -= weights[i]) < 0) ?? 'gale'; const K = G.STORM_KINDS[kind];
    const hours = K.hours * ((u.tiredUntil ?? 0) > sim.hour ? G.OVERTIME.tiredHours : 1) * (due ? between(r, F.hours) : S.hours[0] + (S.hours[1] - S.hours[0]) * Math.pow(r.next(), 3)) * G.CREWS[u.crews].outage * (perkOf(u).storm ?? 1) * (has(u, 'selfheal') ? GRID_TECH_EFFECT.stormHours : 1) * (1 - powerOf(u, 'automation'));
    if (!hit.length) { keepRng(u, r); news(sim, 'grid', loc`${K.name} over ${struck.map((t) => t.spec.name).join(', ')}. The lines are underground, and nobody notices.`); return; }
    let out = 0; let minutes = 0;
    for (const t of hit) { const c = townCustomers(sim, t) * between(r, S.share) * K.share * (has(u, 'islands') ? GRID_TECH_EFFECT.stormReach : 1); out += c; minutes += c * hours * 60; }
    u.minutes += minutes;
    spend(u, 'storms', price(u, S.repairKrPerTown) * hit.length);
    const comp = hours > S.compensateAfterHours ? out * S.compensationKr : 0;
    if (comp) spend(u, 'compensation', comp);
    if (hours >= G.STORM_CARD_HOURS && sim.month >= 8) u.firstStorm = true;
    if (hours >= G.STORM_CARD_HOURS) {
      // Two of the three ways are open this time; the first storm always has the plain ones.
      const shut = due ? 2 : Math.floor(r.next() * K.ways.length);
      stormCard(sim, u, { minutes, compensation: comp, towns: hit.length, hours, customers: out, kind, neighbour: neighbourOf(sim) }, hit.map((t) => t.spec.name), K.ways.filter((_, i) => i !== shut));
    }
    news(sim, 'grid', loc`${K.name}: ${hit.map((t) => t.spec.name).join(', ')}. ${Math.round(out / 1000)} thousand customers out for up to ${Math.round(hours)} hours.`);
  }
  keepRng(u, r);
}

/** Why a town cannot get a peak tariff now ('' = it can). */
const tariffBlock = (sim: Simulation, u: UtilityState, town: string): string => (u.bankrupt ? loc('Bankrupt') : u.peakTariff[town] ? loc`In use from ${u.peakTariff[town]}` : sim.year >= D.END_YEAR ? loc('Too late to start') : '');

/** Why a town's transformer cannot be refurbished now ('' = it can). */
function refurbishBlock(sim: Simulation, u: UtilityState, t: TownState): string {
  const x = trafoOf(u, t.spec.id);
  return u.bankrupt ? loc('Bankrupt') : t.reinforceYear ? loc`New one due ${t.reinforceYear}` : x.refurbished ? loc`Done in ${x.refurbished}` : wearYears(x, sim.year) < G.TRAFO.refurbishYears * 2 ? loc('Too young to need it') : '';
}

export function dsoAct(sim: Simulation, a: DsoAction): boolean {
  const u = sim.utility; if (!u || u.bankrupt) return false;
  if (a.type === 'reinforce') {
    const t = sim.towns.find((x) => x.spec.id === a.town); if (!t || t.reinforceYear) return false;
    const size = a.size ?? 'mid'; const S = G.TRAFO.sizes[size]; if (canBuild(sim, t, 0, leadOf(u, size))) return false;
    t.reinforceYear = sim.year + 1 + leadOf(u, size);
    u.projects.push({ town: a.town, orderedYear: sim.year, readyYear: t.reinforceYear, cost: sizeCost(size, t.limitMw), spent: 0, factor: S.factor });
    return true;
  }
  if (a.type === 'refurbish') {
    const t = sim.towns.find((x) => x.spec.id === a.town); if (!t || refurbishBlock(sim, u, t)) return false;
    spend(u, 'reinvest', refitCost(u, t)); u.trafo[a.town].refurbished = sim.year;
    news(sim, 'grid', loc`The transformer in ${t.spec.name} gets new oil and new windings. It runs like one ${G.TRAFO.refurbishYears} years younger.`);
    return true;
  }
  if (a.type === 'research') {
    if (techBlock(sim, u, a.id)) return false; const T = GRID_TECH[a.id];
    spend(u, 'opex', T.cost); u.research = { done: u.research?.done ?? [], runs: [...(u.research?.runs ?? []), { id: a.id, startHour: sim.hour, readyHour: sim.hour + monthsFor(u, a.id) * 730, ...(leaderFor(u, a.id) ? { led: true } : {}) }] };
    return true;
  }
  if (a.type === 'hireForce') {
    if (!FORCE[a.role] || hireBlock(u, a.role)) return false; const m = candidate(sim, u, a.role, a.own); const f = (u.force ??= { members: [], hired: {} });
    f.members.push(m); f.hired[a.role] = (f.hired[a.role] ?? 0) + 1; if (a.role === 'flexdev') m.town = thinTown(sim, u);
    // A project that consultants run in this row is handed over.
    for (const x of u.research?.runs ?? []) if (rowIds(a.role).includes(x.id)) x.led = true;
    return true;
  }
  if (a.type === 'leaveForce') {
    const m = memberOf(u, a.role); if (!m) return false; spend(u, 'opex', m.salary * FORCE_RULES.leaving); leave(u, a.role); return true;
  }
  if (a.type === 'post') { const m = memberOf(u, 'flexdev'); if (!m || !sim.towns.some((t) => t.spec.id === a.town)) return false; m.town = a.town; return true; }
  if (a.type === 'tender') { u.tender[a.town] = { mw: Math.max(0, a.mw), ceiling: a.ceiling ?? D.LOCAL_MARKET.krPerMwSeason }; return true; }
  if (a.type === 'crews') { u.crews = a.level; return true; }
  if (a.type === 'answer') { const c = u.cards.find((x) => x.id === a.id); return c ? answer(sim, u, c, a.choice) : false; }
  if (a.type === 'offerFlex' || a.type === 'makeFirm') {
    const q = u.requests.find((x) => x.id === a.id); const t = q && sim.towns.find((x) => x.spec.id === q.town); if (!q || !t) return false;
    if (a.type === 'offerFlex') {
      if (q.status !== 'waiting' || flexBlock(u, t, q.mw)) return false;
      u.cards = u.cards.filter((c) => c.reqId !== q.id); signFlexible(sim, u, q, t); return true;
    }
    if (q.status !== 'connected' || !q.flexible || firmBlock(u, t, q.mw)) return false;
    q.flexible = false; const kr = firmFee(u, q.mw); u.debt -= kr; u.cur.fees += kr;
    news(sim, 'grid', loc`${requestKind(q)}, ${t.spec.name}: the connection is firm now, ${q.mw.toFixed(1)} MW.`);
    return true;
  }
  if (a.type === 'look' || a.type === 'strike') {
    const q = u.requests.find((x) => x.id === a.id); if (!q) return false; const town = sim.towns.find((x) => x.spec.id === q.town)!.spec.name;
    if (a.type === 'look') { if (lookBlock(u, q, a.spot)) return false; (q.looks ??= []).push(a.spot); return true; }
    if (strikeBlock(u, q)) return false;
    if (q.real) { const kr = wrongFine(u, q); q.proven = true; spend(u, 'penalty', kr); news(sim, 'loss', loc`${requestKind(q)}, ${town}: it appeals, and wins. The regulator fines you ${mkr(kr)}, and it keeps its place in the queue.`); return true; }
    leaveQueue(sim, u, q); u.cards = u.cards.filter((c) => c.reqId !== q.id);
    news(sim, 'grid', loc`${requestKind(q)}, ${town}: struck off the queue. Nobody protests. It was only on paper.`);
    return true;
  }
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
    const t = sim.towns.find((x) => x.spec.id === a.town); if (!t || tariffBlock(sim, u, a.town)) return false;
    spend(u, 'capex', tariffCost(u, t)); u.peakTariff[a.town] = sim.year + 1;
    return true;
  }
  if (a.type === 'joinBonus' || a.type === 'providerBonus') {
    const t = sim.towns.find((x) => x.spec.id === a.town); if (!t) return false;
    if (a.type === 'joinBonus') {
      if (joinBlock(sim, u, a.town)) return false;
      spend(u, 'flex', joinCost(u, t)); startJoinBonus(sim, u, t);
      news(sim, 'market', loc`${u.name} pays homes and firms in ${t.spec.name} to become flexible. About ${joinMw(t).toFixed(1)} MW more is there for providers to sign, free of charge for a year.`);
    } else {
      if (bonusBlock(sim, u, a.town)) return false;
      startProviderBonus(sim, u, t);
      news(sim, 'market', loc`${u.name} adds ${Math.round(G.PROVIDER_BONUS.share * 100)}% to every winning bid in ${t.spec.name} for ${G.PROVIDER_BONUS.winters} winters. Providers look at the town again.`);
    }
    return true;
  }
  if (a.type === 'pilot') {
    if (u.pilot || sim.year < G.PILOT.fromYear || sim.reformOpen('local')) return false;
    u.pilot = true; spend(u, 'capex', G.PILOT.platformKr * flexPrice(u)); u.rab += G.PILOT.platformKr * flexPrice(u); sim.openReformNow('local');
    news(sim, 'market', loc`${u.name} opens a pilot local flexibility market. Flexibility providers may now offer local megawatts in every town.`);
    return true;
  }
  if (a.type === 'lobbyFlex') {
    if (u.flexReward >= G.FLEX_LOBBY.max) return false;
    const cost = lobbyFlexCost(u); spend(u, 'opex', cost); u.lobbied++;
    const r = rngOf(u); const ok = r.next() < G.FLEX_LOBBY.chance; keepRng(u, r);
    if (ok) u.flexReward = Math.min(G.FLEX_LOBBY.max, u.flexReward + G.FLEX_LOBBY.step);
    news(sim, ok ? 'grid' : 'loss', ok ? loc`The regulator agrees: flexibility earns a reward of ${Math.round(u.flexReward * 100)}% on top of its cost.` : loc('The regulator listens politely and changes nothing.'));
    return true;
  }
  if (a.type === 'connect') { u.connectShare = Math.min(G.GRID.connectMax, Math.max(G.GRID.connectMin, a.share)); return true; }
  return false;
}

export const lobbyFlexCost = (u: UtilityState): number => G.FLEX_LOBBY.firstKr + G.FLEX_LOBBY.stepKr * u.lobbied;

/** A grid company player script: asked on the first of every month. */
export type DsoBot = (sim: Simulation, u: UtilityState) => DsoAction[];

/** A DSO game: the player is the grid company; every FSP is run by the computer, the first one by the strong FSP playbook. */
export function newGridGame(seed: number, opts: { name?: string; mapSeed?: number; level?: D.Difficulty; director?: G.DirectorPerk } = {}): Simulation {
  const sim = newGame(seed, careful, 'Norrsken Flex', 'medium', opts.mapSeed ?? 0);
  sim.role = 'dso'; sim.grid = playerGrid; sim.utility = newUtility(sim, opts.name, opts.level); if (opts.director) sim.utility.director = opts.director;
  return sim;
}

/** Value created for the owners so far: what the company is worth now (grid plus work in progress, less debt) over what it was worth at the start, kr. */
export const valueCreated = (u: UtilityState): number => equity(u) - u.startEquity;

/** The score at the end of a run: what the company is worth, what customers paid, and how often the power was off. */
export function dsoScore(u: UtilityState): { equity: number; created: number; billPerCustomer: number; saidi: number; shedMwh: number; queueMw: number } {
  const b = u.books; const n = b.length || 1;
  return { equity: equity(u), created: valueCreated(u), queueMw: b.reduce((s, y) => s + y.queueMw, 0) / n, billPerCustomer: b.reduce((s, y) => s + y.tariffs / y.customers, 0) / n, saidi: b.reduce((s, y) => s + y.saidi, 0) / n, shedMwh: b.reduce((s, y) => s + y.shedMwh, 0) };
}

export interface LeagueRow { name: string; you: boolean; value: number; bill: number; saidi: number; queue: number; points: { value: number; bill: number; saidi: number; queue: number }; total: number; /** What this company has done to catch up with you, oldest first. */ moves?: PeerMove[] }

/** The end of a run as the regulator's league table: you and the other grid companies, scored on value created for the
 * owners (kr), the average bill, minutes without power and the share of wanted load left waiting. */
export function dsoLeague(sim: Simulation): LeagueRow[] {
  const u = sim.utility!; const P = G.PEERS; const b = u.books; const n = b.length || 1;
  // Value is created over the whole run, so part way through it the other companies are where they would be by then.
  const run = D.END_YEAR + 1 - D.START_YEAR; const done = Math.max(1, Math.min(run, b.length)) / run;
  const L = levelOf(u); const PW = [L.peerValue, P.value[1]]; const PV = [PW[0] * done, PW[1] * done]; const PB = [L.peerBill, P.bill[1]];
  const pts = (x: number, [mean, sd]: number[], lowerIsBetter: boolean): number => Math.round(Math.min(50, Math.max(0, 25 + P.pointsPerSpread * ((lowerIsBetter ? mean - x : x - mean) / sd))));
  const row = (name: string, you: boolean, value: number, bill: number, saidi: number, queue: number): LeagueRow => {
    const points = { value: pts(value, PV, false), bill: pts(bill, PB, true), saidi: pts(saidi, P.saidi, true), queue: pts(queue, P.queue, true) };
    return { name, you, value, bill, saidi, queue, points, total: points.value + points.bill + points.saidi + points.queue };
  };
  const s = dsoScore(u);
  const mine = u.bankrupt ? { ...row(u.name, true, 0, s.billPerCustomer, s.saidi, 1), points: { value: 0, bill: 0, saidi: 0, queue: 0 }, total: 0 } : row(u.name, true, s.created, s.billPerCustomer, s.saidi, b.reduce((q, y) => q + (y.wantedMw ? y.queueMw / y.wantedMw : 0), 0) / n);
  const r = new Rng(sim.seed * 7727 + 3);
  const draw = ([mean, sd]: number[]): number => mean + sd * r.normal();
  const peers = P.names.map((name) => {
    const moves = movesOf(u, name); const step = (c: keyof LeagueRow['points'], sd: number): number => (moves.filter((m) => m.column === c).length * PEER_MOVES.points * sd) / P.pointsPerSpread;
    return { ...row(name, false, (draw(PW) + step('value', PW[1])) * done, draw(PB) - step('bill', PB[1]), Math.max(40, draw(P.saidi) - step('saidi', P.saidi[1])), Math.max(0, draw(P.queue) - step('queue', P.queue[1]))), ...(moves.length ? { moves } : {}) };
  });
  return [mine, ...peers].sort((a, b2) => b2.total - a.total);
}

const REQUEST_KINDS: { min: number; name: string }[] = [
  { min: 12, name: loc('Data centre') }, { min: 12, name: loc('Battery factory') }, { min: 12, name: loc('Hydrogen plant') }, { min: 12, name: loc('Electric steel works') },
  { min: 6, name: loc('Truck charging hub') }, { min: 6, name: loc('Bus depot') }, { min: 6, name: loc('District heating boiler') }, { min: 6, name: loc('Electric paper mill') },
  { min: 0, name: loc('Cold store') }, { min: 0, name: loc('Fish farm') }, { min: 0, name: loc('Heat pump plant') }, { min: 0, name: loc('Ferry charger') }, { min: 0, name: loc('Greenhouse park') },
];
/** A name for a big request, from its size and number: data only, so it never touches the game's luck. */
export function requestKind(q: BigRequest): string {
  const fit = REQUEST_KINDS.filter((k) => q.mw >= k.min && (k.min > 0 || q.mw < 6) && (k.min !== 6 || q.mw < 12));
  return fit[(q.id * 7 + Math.round(q.mw * 10)) % fit.length].name;
}

/** A big customer on the screen: what its next step pays (a flexible agreement while it waits, a firm connection once it has one), and why it cannot be taken now. */
export interface DsoCustomer { id: number; name: string; mw: number; year: number; flexible?: boolean; fee: number; block: string; /** Its number among everyone who has asked in this town, which gives it its ground there. */ order: number; /** Connected this year, and still being built. */ building?: boolean;
  /** While it waits: what you have seen of it, how many things you may still look into, how serious it seems (0 to 1), and striking it off the queue. */
  look?: { clues: Clue[]; left: number; serious: number; proven: boolean; strikeBlock: string; fine: number } }
/** One size a new transformer comes in: its limit, price, the January it is ready, the last year it is enough, and why it cannot be ordered now. */
export interface TrafoOffer { size: TrafoSize; factor: number; limitMw: number; cost: number; readyYear: number; enoughTo?: number; block: string }
export interface DsoTownView {
  id: string; limitMw: number; demandMw: number;
  /** Capacity promised (steady growth and big customers connected), what it really draws at the design peak this year, and what everyone asking would draw. MW. */
  promisedMw: number; designMw: number; wantedMw: number;
  /** How far the wanted peak will be past the limit in three years (1 = at the limit). */
  outlook3: number;
  /** The same for this winter (January to March) or the next one, before any hydro. */
  winterPeak: number;
  /** What the January connection rule allows here: the limit times the connection share, plus secured flexibility. MW. */
  roomMw: number; securedMw: number; /** What is left of it for those who wait (flexible agreements take none), MW. */ freeMw: number;
  /** Waiting: steady growth not yet connected, and the big requests. */
  queueMw: number; organicWaitMw: number;
  requests: DsoCustomer[];
  /** Big customers connected here so far. */ connected: DsoCustomer[];
  /** The most that may be on flexible agreements here, MW. */ flexLimitMw: number;
  tender: { mw: number; ceiling: number };
  project?: { factor: number; readyYear: number; cost: number; spent: number; rushCost: number; rushBlock: string };
  /** Fjällkraft's hydro support, for towns near the dam: what is offered now, what is booked, and why it cannot be booked now. */
  hydro?: { mw: number; krPerMw: number; water: number; booked?: { year: number; mw: number }; now: number; block: string; raised: boolean; /** The spring flood is on. */ spilling: boolean };
  /** The transformer: when it was built, its condition and its chance of breaking down within a year; what a refurbishment costs and gives, and the sizes a new one comes in. */
  trafo: { built: number; refurbished?: number; condition: Condition; risk: number; refurbish: { cost: number; block: string; risk: number }; /** The last year today's limit is enough (absent: it is not enough now). */ enoughTo?: number; /** Load wanted each year from this one to the last, MW. */ wanted: number[]; sizes: TrafoOffer[] };
  customers: number; stress: number;
  /** The lines here are underground: storms cannot reach them. */ buried: boolean;
  /** MW connected on flexible agreements; the peak tariff (year it works from, and its price). */
  flexibleMw: number; peakTariffFrom?: number; peakTariffCost: number; peakTariffBlock: string;
  /** The local market here: MW that could be flexible, signed by providers, offered and won in the last tender; and the two bonuses. */
  market: { couldMw: number; signedMw: number; offeredMw?: number; wonMw?: number; joinMw: number; joinCost: number; joinBlock: string; rounds: number; bonusBlock: string; bonusOn: boolean };
}
export interface DsoView {
  name: string; bankrupt: boolean; level: D.Difficulty; director?: G.DirectorPerk;
  /** A peak tariff's share off a town's peak, and the price of a pilot market, kr. */ peakCut: number; pilotCost: number;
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
  /** False until the first year is closed: there is nothing to compare yet. */
  ranked: boolean;
  /** Decisions waiting for the player, oldest first. */
  cards: DsoCard[];
  towns: DsoTownView[]; league: LeagueRow[];
  /** Research: every project, and the one under way. */ research: ReturnType<typeof researchView>;
  /** The most of a transformer that may be on flexible agreements, and the price of drawing one up, kr. */ flexShare: number; drawUpKr: number;
  force: ForceView;
}
/** The task force on the screen: every kind of desk with who sits there, or the two people on offer. */
export interface ForceDesk { role: ForceRole; member?: ForceMember; /** From your own staff, and from outside. */ offers: ForceMember[]; block: string; /** The project they lead now. */ project?: GridTech; leaving: number; /** The flex developer's town: MW won over so far, and the most there is. */ won?: { mw: number; of: number } }
export interface ForceView { desks: number; taken: number; /** Projects in use before one more desk opens (0 = it is open). */ moreIn: number; pay: number; list: ForceDesk[] }
function forceView(sim: Simulation, u: UtilityState): ForceView {
  const members = u.force?.members ?? [];
  return {
    desks: desksOf(u), taken: members.length, moreIn: Math.max(0, FORCE_RULES.moreAt - (u.research?.done.length ?? 0)), pay: forcePay(u),
    list: FORCE_ROLES.map((role) => {
      const m = memberOf(u, role); const run = u.research?.runs.find((x) => rowIds(role).includes(x.id)); const t = m?.town ? sim.towns.find((x) => x.spec.id === m.town) : undefined;
      return { role, ...(m ? { member: m } : {}), offers: m ? [] : [candidate(sim, u, role, true), candidate(sim, u, role, false)], block: m ? '' : hireBlock(u, role), leaving: (m?.salary ?? 0) * FORCE_RULES.leaving, ...(run ? { project: run.id } : {}), ...(t ? { won: { mw: u.boost[t.spec.id]?.dev ?? 0, of: t.limitMw * FORCE_RULES.townShare } } : {}) };
    }),
  };
}

/** Something to decide before winter: tenders to set, or a town near the dam that will be tight and has no hydro booked. */
export function autumnPause(sim: Simulation): boolean {
  const u = sim.utility; if (!u) return false; if (sim.reformOpen('local')) return true;
  return damTowns(sim).some((id) => { const t = sim.towns.find((x) => x.spec.id === id)!; return !hydroBlock(sim, u, t) && townOutlook(sim, u, t, 1) > 0.97; });
}

function trafoView(sim: Simulation, u: UtilityState, t: TownState): DsoTownView['trafo'] {
  const x = trafoOf(u, t.spec.id); const wanted = (y: number): number => wantedMw(t, y, u); const now = enoughTo(t.limitMw, wanted, sim.year);
  return {
    built: x.built, ...(x.refurbished ? { refurbished: x.refurbished } : {}), condition: conditionOf(x, sim.year), risk: riskOf(u, x, sim.year), ...(now ? { enoughTo: now } : {}),
    wanted: Array.from({ length: D.END_YEAR - Math.min(sim.year, D.END_YEAR) + 1 }, (_, i) => wanted(Math.min(sim.year, D.END_YEAR) + i)),
    refurbish: { cost: refitCost(u, t), block: refurbishBlock(sim, u, t), risk: riskOf(u, { built: x.built, refurbished: sim.year }, sim.year) },
    sizes: (Object.keys(G.TRAFO.sizes) as TrafoSize[]).map((size) => {
      const S = G.TRAFO.sizes[size]; const limitMw = t.limitMw * S.factor; const readyYear = sim.year + 1 + leadOf(u, size); const to = enoughTo(limitMw, wanted, Math.min(readyYear, D.END_YEAR));
      return { size, factor: S.factor, limitMw, cost: sizeCost(size, t.limitMw), readyYear, ...(to ? { enoughTo: to } : {}), block: u.bankrupt ? loc('Bankrupt') : canBuild(sim, t, 0, leadOf(u, size)) };
    }),
  };
}

/** Everything the grid company player sees, as plain data for the screen. */
export function dsoView(sim: Simulation): DsoView | undefined {
  const u = sim.utility; if (!u) return undefined;
  const last = u.books[u.books.length - 1];
  const orders = new Map<number, number>(); { const n: Record<string, number> = {}; for (const q of u.requests) { orders.set(q.id, n[q.town] ?? 0); n[q.town] = (n[q.town] ?? 0) + 1; } }
  const named = (t: TownState) => (q: BigRequest): DsoCustomer => {
    const wait = q.status === 'waiting'; const step = wait ? flexBlock(u, t, q.mw) : q.flexible ? firmBlock(u, t, q.mw) : '';
    return { id: q.id, name: requestKind(q), mw: q.mw, year: wait ? q.year : q.connectedYear ?? q.year, ...(q.flexible ? { flexible: true } : {}), fee: wait ? flexFee(u, q.mw) : q.flexible ? firmFee(u, q.mw) : 0, block: step, order: orders.get(q.id)!, ...(q.status === 'connected' && q.connectedYear === sim.year ? { building: true } : {}),
      ...(wait ? { look: { clues: (q.looks ?? []).map((s) => clueOf(sim.seed, q, s)), left: Math.max(0, looksFor(u) - (q.looks?.length ?? 0)), serious: seriousness(sim.seed, q, sim.year), proven: !!q.proven, strikeBlock: strikeBlock(u, q), fine: wrongFine(u, q) } } : {}) };
  };
  const near = damTowns(sim);
  const towns = sim.towns.map((t): DsoTownView => {
    const id = t.spec.id; const p = u.projects.find((x) => x.town === id);
    return {
      id, limitMw: t.limitMw, demandMw: t.demandMw, promisedMw: promisedMw(u, id), designMw: designPeak(sim, u, t), wantedMw: wantedMw(t, sim.year, u),
      outlook3: townOutlook(sim, u, t, 3), winterPeak: townOutlook(sim, u, t, sim.month <= 2 ? 0 : 1), roomMw: roomOf(u, t), freeMw: Math.max(0, roomOf(u, t) - firmMw(u, id)), securedMw: u.secured[id] ?? 0,
      queueMw: townQueue(sim, u, t), organicWaitMw: Math.max(0, organicMw(t, sim.year, u) - (u.organic[id] ?? 0)),
      requests: waiting(u, id).sort((a, b) => a.year - b.year).map(named(t)), connected: connectedReqs(u, id).map(named(t)), flexLimitMw: flexShare(u) * t.limitMw,
      tender: u.tender[id] ?? { mw: 0, ceiling: D.LOCAL_MARKET.krPerMwSeason },
      ...(p ? { project: { factor: p.factor ?? G.REINFORCE.factor, readyYear: p.readyYear, cost: p.cost, spent: p.spent, rushCost: p.cost * G.RUSH.share, rushBlock: u.bankrupt ? loc('Bankrupt') : p.rushed ? loc('Rushed already') : p.readyYear <= sim.year + 1 ? loc('Due next January') : '' } } : {}),
      ...(near.includes(id) ? { hydro: { ...hydroOffer(sim, t), ...(u.hydro[id] ? { booked: u.hydro[id] } : {}), now: hydroNow(sim, u, id), block: hydroBlock(sim, u, t), raised: !!u.raised[id], spilling: sim.floodNow() } } : {}),
      trafo: trafoView(sim, u, t), customers: townCustomers(sim, t), stress: t.stress, buried: !!u.buried[id],
      market: { ...marketDepth(sim, id), joinMw: joinMw(t), joinCost: joinCost(u, t), joinBlock: joinBlock(sim, u, id), rounds: u.boost[id]?.rounds ?? 0, bonusBlock: bonusBlock(sim, u, id), bonusOn: bonusOn(sim, u, id) },
      flexibleMw: flexibleMw(u, id), peakTariffCost: tariffCost(u, t), peakTariffBlock: tariffBlock(sim, u, id), ...(u.peakTariff[id] ? { peakTariffFrom: u.peakTariff[id] } : {}),
    };
  });
  const wacc = waccOf(u, sim.year);
  return {
    name: u.name, bankrupt: u.bankrupt, level: u.level ?? 'medium', ...(u.director ? { director: u.director } : {}), peakCut: peakCut(u), pilotCost: G.PILOT.platformKr * flexPrice(u), debt: u.debt, debtLimit: debtLimit(u), monthsOverLimit: u.monthsOverLimit, rab: u.rab, equity: equity(u), created: valueCreated(u),
    crews: u.crews, connectShare: u.connectShare, peakMw: u.peakMw,
    expected: sim.finished && last ? last.allowed : u.expected, wacc, interestRate: interestOf(u, sim.year),
    cap: { grid: wacc * u.rab + u.rab / G.GRID.lifeYears, opex: opexAllowance(sim, u), quality: last?.quality ?? 0, flex: last ? flexCover(sim.year, u) * last.flex : 0 },
    flexFrom: G.FLEX_COVERED_FROM, flexCovered: flexCovered(sim.year), flexReward: u.flexReward, lobbyCost: lobbyFlexCost(u),
    pilot: u.pilot, pilotBlock: u.pilot ? loc('Pilot running') : sim.reformOpen('local') ? loc('Local markets are open') : sim.year < G.PILOT.fromYear ? loc`From ${G.PILOT.fromYear}` : u.bankrupt ? loc('Bankrupt') : '',
    localOpen: sim.reformOpen('local'),
    ranked: u.books.length > 0,
    cards: u.cards.map((c) => ({ ...c, options: c.options.map(({ block: _, ...x }) => { const block = optionBlock(sim, u, c, x.key); return block ? { ...x, block } : x; }) })),
    cur: sim.finished && last ? last : u.cur, books: u.books, customers: customers(sim), queueMw: queueMw(sim, u), towns, league: dsoLeague(sim), research: researchView(sim, u), flexShare: flexShare(u), drawUpKr: drawUp(u), force: forceView(sim, u),
  };
}
