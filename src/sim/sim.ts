// Headless hourly simulation of the Fjällmark MVP region. No rendering, no browser APIs.
import { LANG, loc, show, upper } from '../i18n/i18n.ts';
import { BIDS, VENTURES, auction, ventureCard, ventureSpec, ventureYearly, venturesValue, type Venture } from './ventures.ts';
import { CHASE, chaseJanuary, raidSize, raidTown, type ChaseState } from './fightback.ts';
import { labFact } from './labFacts.ts';
import { Rng } from './rng.ts';
import * as D from './data.ts';
import { CRISIS, crisisLevel, fastSaturation, lateMonth, newLateState, type EntrantSpec } from './lategame.ts';
import { boardGoals, perkText, type Goal, type Perk } from './goals.ts';
import { prospect, type Care, type SiteAsset } from './prospects.ts';
import { closeBonus, dress, salesEdge, visitsLeft } from './staff.ts';
import { scriptedGrid, type GridOperator, type Role } from './grid.ts';
import type { UtilityState } from './dso.ts';
const SITE_ASSETS: SiteAsset[] = [...D.SITE_TYPES];
import type { AssetType, Effect, Incident, IncidentKind, Product, ResearchId, ResearchView, TenderResult } from './data.ts';

type Zone = 'FM3' | 'FM4';
const ZONES: Zone[] = ['FM3', 'FM4'];

export type Action =
  | { type: 'recruit'; town: string; asset: Exclude<AssetType, 'battery'>; count: number }
  | { type: 'buyBattery'; town: string; count: number; /** Hand-run company: which battery plot (see D.PLOTS). */ plot?: number }
  | { type: 'release'; town: string; asset: Exclude<AssetType, 'battery'>; count: number }
  | { type: 'sellBattery'; town: string; count: number; plot?: number }
  | { type: 'setStaff'; staff: number }
  | { type: 'hire'; id: number }
  | { type: 'dismiss'; id: number }
  | { type: 'headhunt'; role: D.Role }
  | { type: 'freezePay'; on: boolean }
  | { type: 'assign'; town: string; asset: AssetType; product: Product }
  | { type: 'bid'; market: 'winter' | 'local'; key: string; level: number }
  | { type: 'research'; id: ResearchId }
  | { type: 'hydro'; kind: 'lunch' | 'data' | 'hedge' | 'battery' | 'flood' | 'dry'; share?: number; /** Battery at the switchyard: 0.25 MW modules. */ modules?: number }
  | { type: 'negotiate'; id: number; choice: 'bonus' | 'talk' | 'release' }
  | { type: 'poach'; from: string; town: string; asset: Exclude<AssetType, 'battery'> }
  | { type: 'respond'; id: number; choice: string; /** A mini game's result, 0..1 (qualification jobs). */ score?: number }
  | { type: 'autoAssign'; on: boolean }
  | { type: 'takeover'; target: string }
  | { type: 'lobby'; reform: D.ReformId; direction: 'faster' | 'slower' }
  | { type: 'market'; town: string; kind: D.MarketingKind }
  /** Visit one named customer and pitch to what you think they care about (hand-run company only). */
  | { type: 'pitch'; town: string; asset: SiteAsset; slot: number; angle: Care; /** The sales person who goes (Member id); left out, a founder or the door-to-door team goes. */ by?: number };

/** A customer that has an offer from a rival and moves there at deadlineHour unless the company keeps it. 'fatigue': it was called so often that it is hard to persuade. */
export interface Negotiation { id: number; town: string; asset: Exclude<AssetType, 'battery'>; rival: string; reason: 'offer' | 'fatigue'; calledHours: number; deadlineHour: number; /** What matching the offer costs, kr, and the chance that talking keeps them before sales help (hot towns: dearer, harder). */ keep?: number; talk?: number }

export type Bot = (sim: Simulation, me: Company) => Action[];

export const LEDGER_KEYS = ['winter', 'tariff', 'fast', 'local', 'conditional', 'arbitrage', 'penalties', 'staff', 'overhead', 'upkeep', 'interest', 'recruit', 'capex', 'research', 'lobbying', 'marketing', 'grants', 'ventures'] as const;
/** One company's marketing in one town. Hours, except doorsMonth (year × 12 + month). */
export interface TownMarketing { loyalUntil: number; brandUntil: number; doorsMonth: number; doorsLeft: number; next: Partial<Record<D.MarketingKind, number>> }
export type LedgerKey = (typeof LEDGER_KEYS)[number];
export type Ledger = Record<LedgerKey, number>;
const emptyLedger = (): Ledger => Object.fromEntries(LEDGER_KEYS.map((k) => [k, 0])) as Ledger;

const INCOME_KEYS = new Set<string>(['winter', 'tariff', 'fast', 'local', 'conditional', 'arbitrage']);
export interface HydroView { level: number; water: number; waterYear: number; chief: string; goodwill: number; lunchHour: number; dataHour: number; canData: boolean; hint?: { lo: number; hi: number }; hedgeOffer?: number; hedge?: { year: number; share: number; price: number }; lastBid: number; log: { year: number; water: number; bid: number }[]; winterMw: number;
  /** The switchyard battery: modules running and on order, when the next order connects, the fee per MW and year, the price of each size (kr, BATTERY_SIZES order) and why it cannot be ordered ('' if it can). */
  dam: { modules: number; onOrder: number; nextHour: number; fee: number; prices: number[]; blocks: string[] };
  /** Spring flood: spilling now, this year's melt is wet, months of the flood, and the chief's call (pay, or why not). */
  flood: { on: boolean; wet: boolean; pay: number; block: string; /** MW that can run hard at night, and how much of it is batteries. */ mw: number; batteryMw: number };
  /** Dry winter: the chief's call is open now, a dry melt means one is coming this winter, its pay (or why not), and the MW of loads that count. */
  dry: { on: boolean; coming: boolean; pay: number; block: string; mw: number } }
export interface HydroTies { goodwill: number; lunchHour: number; dataHour: number; hedge?: { year: number; share: number; price: number };
  /** Battery modules running at the dam's switchyard, and orders still being connected. */ dam?: number; damOrders?: { modules: number; readyHour: number }[];
  /** Year the chief's flood call was answered. */ floodYear?: number;
  /** Melt year of the dry winter whose call was answered. */ dryYear?: number }
/** A research project under way. */
export interface Project { id: ResearchId; startHour: number; readyHour: number; /** Pace factor (researchPace) the remaining time was last set with; old saves lack it (1). */ pace?: number }
export interface Company {
  id: string; name: string; cash: number; /** Founders and all-rounders. Specialists are in team. */ staff: number; startYear: number;
  /** Hired specialists, and the people who could be hired this month. */
  team: D.Member[]; candidates: D.Candidate[];
  /** Salaries are withheld (only possible with negative cash); what is owed, and for how many months. */
  payFrozen: boolean; backPay: number; frozenMonths: number;
  /** What came of the latest decision. */
  outcome?: D.Outcome;
  holdings: Record<string, Record<AssetType, number>>;
  ledger: Record<number, Ledger>;
  cashAtYearEnd: Record<number, number>;
  fatigue: Record<AssetType, number>;
  /** Signed or ordered, not yet earning. */
  pipeline: Pending[];
  /** Customers holding a rival's offer (only companies run by a person negotiate; scripted ones have plain turnover). */
  negotiations: Negotiation[];
  /** Operational events waiting for a decision (only companies run by a person get them). */
  incidents: Incident[];
  /** Temporary effects of those decisions, and the grid company's goodwill per town (0 to 1). */
  ops: { readyUntil: number; pushUntil: number; goodwill: Record<string, number>; last: Record<Exclude<IncidentKind, 'venture'>, number> };
  /** Net kr earned by each group of sites (all products minus penalties, service cost and battery upkeep), by town and type. */
  perf: Record<string, Record<AssetType, { thisYear: number; lastYear: number }>>;
  /** The one product each group (town, asset type) serves right now. */
  assign: Record<string, Record<AssetType, Product>>;
  /** Changes of product that take effect at the next month start. */
  assignNext: Record<string, Partial<Record<AssetType, Product>>>;
  /** Groups whose product was chosen by someone (player or script) rather than by the default at commissioning. */
  assigned: Record<string, Partial<Record<AssetType, boolean>>>;
  /** Bids as a fraction of the ceiling price. */
  bids: { winter: Record<Zone, number>; local: Record<string, number> };
  /** The autopilot is switched on (it only works once the Portfolio optimiser is done or standard). */
  autoAssign?: boolean;
  research: { done: ResearchId[]; active?: Project; /** A second project, run alongside the first while a research engineer is on the team. */ also?: Project };
  recruitsThisMonth: number; monthsBelow: number; bankrupt: boolean; bankruptAt?: string;
  /** Name of the company that bought this one; it no longer trades. For a hand-run company the run ends with the sale. */
  acquiredBy?: string; soldFor?: number;
  /** Running totals for the end-of-run summary. */
  stats: { customersLost: number; customersWon: number; incidents: number; takeovers: string[]; peakMw: number; clawbacks: number };
  /** Bank credit, re-rated every January from what the company owns. */
  creditLine: number;
  /** Times this company has lobbied; each one costs more. */
  lobbied: number;
  /** Income this season per market (availability and activations), which a buyer may dispute afterwards. */
  seasonIncome: { winter: number; local: number };
  /** How eagerly it courts other companies' customers (weight when a rival makes an offer). */
  aggression: number;
  /** Share of the going wage it pays (a family firm works cheap). */
  wageFactor: number;
  /** Year the company completed all research and was named technology leader. */
  techLeader?: number;
  /** Goals from the board (hand-run company only): open goals, ids met, ids ever offered, and lasting perks won. */
  goals?: Goal[]; goalsDone?: string[]; goalsTried?: string[]; perks?: Perk;
  /** Marketing per town (hand-run company): until when each effect lasts, door-to-door signings left this month, and when each option may be used again. Missing in saves from before marketing. */
  marketing?: Record<string, TownMarketing>;
  /** Big projects it owns (ventures.ts). Missing until the first one, and in older saves. */
  ventures?: Venture[];
  /** The person who runs a hand-run company, and the background perk they chose. */
  founder?: D.Founder;
  /** Relations with Fjällkraft's dam (hand-run company): goodwill 0..100, when lunch and data sharing may be repeated, and this year's winter hedge. */
  hydro?: HydroTies;
  /** What the hand-run company knows about each named customer, by 'town:asset:slot'. Missing in saves from before the town view. */
  prospects?: Record<string, ProspectMemory>;
  /** Batteries (running and on order) on each plot per town, hand-run company. Missing in saves from before plots. */
  plots?: Record<string, number[]>;
  /** Difficulty levers: multipliers on income and event prices, and extra bank credit. */
  ease: { income: number; events: number; credit: number; fees: number };
  bot?: Bot;
}
export interface Pending { town: string; asset: AssetType; count: number; /** When it was signed or ordered. */ startHour: number; readyHour: number; retested?: boolean; /** The named site it was signed at (pitches). */ slot?: number; /** The do-it-yourself question was settled. */ qual?: boolean; /** Sites or batteries that are out of service and come back at readyHour. */ repair?: boolean; /** Comes back without a line in the dispatches. */ quiet?: boolean }
export interface CompanyInit { id: string; name: string; founder?: D.Founder; bot?: Bot; startYear?: number; cash?: number; aggression?: number; wageFactor?: number; /** Difficulty levers; left out, everything is at medium. */ ease?: Partial<D.Ease> }
/** A market reform as everyone sees it: the real month stays with the regulator. */
export interface ReformView { id: D.ReformId; name: string; expectedYear: number; opened: boolean; openedAt?: string }

/** One named customer as a company sees it. care and odds are null until it has met them (or has a sales specialist); block says why it cannot pitch now ('' = it can). */
export interface ProspectView { asset: SiteAsset; slot: number; name: string; contact: string; role: string; line: string; care: Care | null; owner: string | null; pending: boolean; interest: number; met: boolean; coolUntil?: number; last?: 'yes' | 'later' | 'no'; /** Whether the last pitch hit what they care about, so a no can be told apart from a wrong pitch. */ lastFit?: boolean; block: string; fee: number; /** Chance of a yes per angle with the best visitor free now (null until you know what they care about). */ odds: Record<Care, number> | null;
  /** The same before the visitor's own skill and before clamping, so the page can show the odds for whoever you send. */ baseOdds: Record<Care, number> | null }
/** The hand-run company's dealings with one named customer. Hours. */
/** One battery plot as the hand-run company sees it: its batteries there, room, yearly lease per battery, one-off cable, months from order to running, and why it cannot order there now. */
export interface PlotView { mine: number; cap: number; lease: number; cable: number; months: number; block: string }
export interface ProspectMemory { met: boolean; interest: number; coolUntil?: number; last?: 'yes' | 'later' | 'no'; /** What the last pitch was about. */ angle?: Care; /** When they said yes, so the newest signings show as not running yet. */ signedHour?: number }

export interface TownState {
  /** Which company holds each site, by asset type and slot (company id or null). Missing in old saves: rebuilt from holdings by reconcileSlots. */
  slots?: Partial<Record<SiteAsset, (string | null)[]>>;
  spec: D.TownSpec; limitMw: number; demandMw: number; seasonMaxLoading: number;
  marketOpen: boolean; needMw: number; /** Highest loading today so far, and over the whole of yesterday. */ dayMax: number; prevDayMax: number; alloc: Record<string, number>; /** kr per MW per season each winner is paid (pay-as-bid). */ paid: Record<string, number>; budgetMwh: Record<string, number>;
  callsToday: number; /** Hours the conditional agreements have been called today. */ condCallsToday?: number; activeNow: boolean; /** Highest loading last year and so far this year. */ stress: number; yearMax: number; everOpen?: boolean; /** The grid company has announced a tender for the coming winter. */ announced?: boolean; warnedYear?: number; unservedHoursYear: number; overloadHoursYear: number; reinforceYear?: number;
}
export interface YearStats {
  year: number; fastKrPerMwYear: number; fastSupplyMw: number; priceFM3: number; priceFM4: number;
  overloadHours: number; unservedHours: number; localMarkets: number; minTemp: number; disturbances: number; scarcityHours: number;
}

const MONTH_DAYS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
const MONTH_START = MONTH_DAYS.map((_, i) => MONTH_DAYS.slice(0, i).reduce((a, b) => a + b, 0));
const HOURS_PER_YEAR = 8760;
const PROFILE = [0.72, 0.72, 0.72, 0.72, 0.72, 0.72, 0.85, 1, 1, 1, 0.92, 0.92, 0.92, 0.92, 0.92, 0.92, 1, 1, 1, 1, 0.88, 0.88, 0.88, 0.78];
const PLURAL_SV: Record<AssetType, string> = { industry: 'industrilaster', freezer: 'fryslager', genset: 'reservaggregat', heatpump: 'värmepumpsgrupper', ev: 'laddstolpsgrupper', battery: 'nätbatterier' };
const low = (x: string): string => x.charAt(0).toLowerCase() + x.slice(1);
const cap = (x: string): string => x[0].toUpperCase() + x.slice(1);
const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));
const WINTER_SEASON_HOURS = (31 + 31 + 28) * 24;
const LOCAL_SEASON_HOURS = (30 + 31 + 31 + 28 + 31) * 24;

const softEffect = (e: D.Effect): D.Effect => { const A = D.AUDIT_WITH_BASELINE; return { ...e, ...(e.costMonths ? { costMonths: e.costMonths * A.costFactor, floor: (e.floor ?? 0) * A.costFactor } : {}), ...(e.outDays ? { outDays: Math.round(e.outDays * A.outFactor) } : {}), ...(e.chance ? { chance: { p: A.luck, lucky: softEffect(e.chance.lucky), unlucky: softEffect(e.chance.unlucky) } } : {}) }; };
const softAudit = (S: D.DilemmaSpec): D.DilemmaSpec => ({ ...S, options: S.options.map((o) => ({ ...o, effect: softEffect(o.effect) })) });

/** Battery modules as megawatts, for messages: '0.25 MW', '1 MW'. */
const mwText = (modules: number): string => loc`${Number((modules * D.MODULE_MW).toFixed(2))} MW`;

export class Simulation {
  readonly rng: Rng;
  /** Its own stream, so the incumbent's bids do not shift the weather of a seed. */
  private readonly tenderRng: Rng;
  /** Regulation and audits draw from their own stream too. */
  private readonly policyRng: Rng;
  /** When each reform takes effect, as a month count (year * 12 + month). Hidden: see reformList(). */
  private reformMonth: Record<D.ReformId, number>;
  private reformOpenedAt: Partial<Record<D.ReformId, string>> = {};
  hour = 0;
  year = D.START_YEAR; month = 0; dayOfYear = 0; hourOfDay = 0;
  temp = 0; wind = 0.35; private tempNoise = 0; private windNoise = 0;
  price: Record<'FM3' | 'FM4', number> = { FM3: 0, FM4: 0 };
  private dayMin = { FM3: Infinity, FM4: Infinity }; private dayMax = { FM3: 0, FM4: 0 };
  fastPriceHour = 0; fastSupplyMw = 0;
  winterAlloc: Record<Zone, Record<string, number>> = { FM3: {}, FM4: {} };
  /** kr per MW per season each winter-reserve winner is paid (pay-as-bid). */
  winterPaid: Record<Zone, Record<string, number>> = { FM3: {}, FM4: {} };
  /** What Fjällkraft's reserve plants bid in the latest winter tender, as a fraction of the ceiling. Next year's bid drifts from here. */
  incumbentBid: Record<Zone, number> = { FM3: D.WINTER_RESERVE.incumbent.start, FM4: D.WINTER_RESERVE.incumbent.start };
  /** Reservoir fill after each spring melt, from 2011 (index 0) on: drawn up front from its own stream, so the water does not move any other luck. */
  water: number[] = [];
  /** Fjällkraft's bid for the coming winter tender, decided at the melt; and where the chief's hint band sits around it (0..1). */
  incumbentNext?: { year: number; bid: Record<Zone, number>; skew: number };
  /** Each winter tender's water and Fjällkraft's bid (average of the zones), for the chart at the dam. */
  hydroLog: { year: number; water: number; bid: number }[] = [];
  /** Batteries are counted in 0.25 MW modules (saves without this flag counted whole 1 MW batteries). */
  batteryModules = true;
  /** Latest result of each seasonal tender. */
  tenders: TenderResult[] = [];
  /** Average daily price spread a battery can trade on, kr per MWh, over the last full year per zone. */
  private spreadSum: Record<Zone, number> = { FM3: 0, FM4: 0 }; private spreadLast: Record<Zone, number> = { FM3: 60, FM4: 60 };
  private scarcityCallsToday = { FM3: 0, FM4: 0 };
  companies: Company[] = [];
  towns: TownState[];
  stats: YearStats[] = [];
  /** Things worth telling the player, newest last. */
  events: { hour: number; date: string; kind: 'market' | 'grid' | 'company' | 'world' | 'loss' | 'ops'; text: string; /** News about the grid company the player runs. */ own?: boolean }[] = [];
  private say(kind: 'market' | 'grid' | 'company' | 'world' | 'loss' | 'ops', text: string): void { this.events.push({ hour: this.hour, date: this.dateLabel(), kind, text }); }
  private cur!: YearStats; private fastSupplySum = 0;

  /** varyReforms: draw each reform's date around its base year (a real game); otherwise the base years apply exactly. */
  /** Newcomers, arrivals queued and rivals already replaced (see lategame.ts). */
  late = newLateState();
  /** The rival that leads the chase after a player who is ahead (fightback.ts). */
  chase: ChaseState = {};
  /** Big projects already put up for sale (ventures.ts), and their own dice. */
  venturesOffered: string[] = [];
  private ventureRng = new Rng(1019);
  /** Companies that may enter late in the game. Not enumerable: it holds bots (functions), and a saved game must not try to store it. */
  declare readonly entrantPool: EntrantSpec[];
  /** The seed the game was made from; a saved game is rebuilt from it. */
  seed = 1;
  /** The map this game is played on: 0 for the standard map, otherwise a random map's number (sim/world.ts). */
  mapSeed = 0;
  /** Which side the player plays. Saves from before roles lack it and are FSP games. */
  role: Role = 'fsp';
  /** The player's grid company in a DSO game (dso.ts); absent in FSP games. */
  declare utility?: UtilityState;
  /** Who decides about the wires (see grid.ts). Not enumerable: it holds functions, and a saved game is rebuilt with the one its role needs. */
  declare grid: GridOperator;
  constructor(opts: { seed: number; companies: CompanyInit[]; varyReforms?: boolean; /** Newcomers that may replace fallen rivals from 2019 on. */ entrants?: EntrantSpec[]; role?: Role; grid?: GridOperator }) {
    Object.defineProperty(this, 'entrantPool', { value: opts.entrants ?? [], enumerable: false });
    Object.defineProperty(this, 'grid', { value: opts.grid ?? scriptedGrid, enumerable: false, writable: true });
    if (opts.role) this.role = opts.role;
    this.seed = opts.seed; this.rng = new Rng(opts.seed); this.ventureRng = new Rng(opts.seed * 32452843 + 53); this.tenderRng = new Rng(opts.seed * 7919 + 101); this.policyRng = new Rng(opts.seed * 104729 + 13); this.peopleRng = new Rng(opts.seed * 2750159 + 7); this.pitchRng = new Rng(opts.seed * 49979687 + 17); this.qualRng = new Rng(opts.seed * 15485863 + 29);
    { const F = D.HYDRO.fill; const wr = new Rng(opts.seed * 3571 + 41); let w = F.mean; for (let y = D.START_YEAR - 1; y <= D.END_YEAR; y++) { w = clamp(F.mean + (w - F.mean) * F.carry + (wr.next() * 2 - 1) * F.spread, F.min, F.max); this.water.push(Math.round(w * 100) / 100); } }
    // Reforms added after the first two draw from their own generators, so earlier games keep their dates and their luck.
    this.reformMonth = Object.fromEntries(D.REFORM_IDS.map((id, i) => [id, D.REFORMS[id].baseYear * 12 + (opts.varyReforms ? Math.round(((i < 2 ? this.policyRng : new Rng(opts.seed * 15485863 + 29 + i)).next() * 2 - 1) * D.LOBBY.spreadMonths) : 0)])) as Record<D.ReformId, number>;
    this.towns = D.TOWNS.map((spec) => ({ spec, limitMw: spec.limitMw, demandMw: 0, seasonMaxLoading: 0, marketOpen: false, needMw: 0, dayMax: 0, prevDayMax: 0, alloc: {}, paid: {}, budgetMwh: {}, callsToday: 0, activeNow: false, stress: spec.peakMw / spec.limitMw, yearMax: 0, unservedHoursYear: 0, overloadHoursYear: 0 }));
    for (const c of opts.companies) {
      this.companies.push({
        id: c.id, name: c.name, cash: c.cash ?? c.ease?.cash ?? D.FINANCE.startCash, staff: D.FINANCE.founders, team: [], candidates: [], payFrozen: false, backPay: 0, frozenMonths: 0, startYear: c.startYear ?? D.START_YEAR,
        holdings: Object.fromEntries(D.TOWNS.map((t) => [t.id, { industry: 0, freezer: 0, genset: 0, heatpump: 0, ev: 0, battery: 0 }])),
        ledger: {}, cashAtYearEnd: {}, fatigue: { industry: 0, freezer: 0, genset: 0, heatpump: 0, ev: 0, battery: 0 },
        pipeline: [], negotiations: [], incidents: [], ops: { readyUntil: 0, pushUntil: 0, goodwill: c.founder && D.PERKS[c.founder.perk].goodwill ? Object.fromEntries(D.TOWNS.map((t) => [t.id, D.PERKS[c.founder!.perk].goodwill!])) : {}, last: { cold: -1e9, fault: -1e9, request: -1e9, dilemma: 0, bid: -1e9, raise: 0, chance: 0, qual: -1e9 } }, perf: Object.fromEntries(D.TOWNS.map((t) => [t.id, Object.fromEntries(D.ASSET_TYPES.map((a) => [a, { thisYear: 0, lastYear: 0 }]))])) as Company['perf'],
        assign: Object.fromEntries(D.TOWNS.map((t) => [t.id, { industry: 'tariff', freezer: 'tariff', genset: 'tariff', heatpump: 'local', ev: 'local', battery: 'trade' }])) as Company['assign'],
        assignNext: Object.fromEntries(D.TOWNS.map((t) => [t.id, {}])), assigned: Object.fromEntries(D.TOWNS.map((t) => [t.id, {}])),
        bids: { winter: { FM3: D.BID.default, FM4: D.BID.default }, local: Object.fromEntries(D.TOWNS.map((t) => [t.id, D.BID.default])) },
        research: { done: [] },
        recruitsThisMonth: 0, monthsBelow: 0, bankrupt: false, bot: c.bot, stats: { customersLost: 0, customersWon: 0, incidents: 0, takeovers: [], peakMw: 0, clawbacks: 0 },
        creditLine: D.FINANCE.creditLimit + (c.ease?.credit ?? 0), lobbied: 0, seasonIncome: { winter: 0, local: 0 }, aggression: c.aggression ?? 1, wageFactor: (c.wageFactor ?? 1) * (c.ease?.wages ?? 1) * (c.founder ? D.PERKS[c.founder.perk].wages ?? 1 : 1), ...(c.founder ? { founder: c.founder } : {}), ...(c.founder && D.PERKS[c.founder.perk].dam ? { hydro: { goodwill: D.PERKS[c.founder.perk].dam!, lunchHour: 0, dataHour: 0 } } : {}),
        ease: { income: c.ease?.income ?? 1, events: c.ease?.events ?? 1, credit: c.ease?.credit ?? 0, fees: c.ease?.fees ?? 1 },
      });
    }
    this.newYearStats();
    this.say('world', loc('January 2012. Meters are read monthly, dispatch is done by phone, and hydro plants keep the frequency.'));
  }

  // ---------- public helpers (also used by bots and, later, the interface) ----------
  get finished(): boolean { return this.year > D.END_YEAR; }
  /** Adds a company in the middle of a game (a newcomer); it starts with everything a company has at the start. */
  addCompany(init: CompanyInit): Company { const c = new Simulation({ seed: 1, companies: [init] }).companies[0]; this.companies.push(c); return c; }
  /** The scripted behaviour of a company, by id, for companies that joined late (to re-attach after loading a saved game). */
  entrantBot(id: string): Bot | undefined { return this.entrantPool.find((e) => e.id === id)?.bot; }
  /** How hard the energy crisis bites right now: 0 outside it, 1 at its worst. */
  crisis(): number { return crisisLevel(this.monthIndex); }
  active(c: Company): boolean { return !c.bankrupt && !c.acquiredBy && this.year >= c.startYear; }
  /** What a company's contracts, batteries and orders are worth to a buyer, kr. */
  assetValue(c: Company): number {
    const T = D.TAKEOVER; let v = 0;
    const one = (a: AssetType) => (a === 'battery' ? D.batteryResale(this.year) * D.MODULE_MW : D.ASSETS[a].recruitCost * T.siteValueShare);
    for (const t of D.TOWNS) for (const a of D.ASSET_TYPES) v += c.holdings[t.id][a] * one(a);
    for (const p of c.pipeline) v += p.count * one(p.asset) * 0.5;
    v += venturesValue(this, c);
    if (c.hydro) v += ((c.hydro.dam ?? 0) + 0.5 * (c.hydro.damOrders ?? []).reduce((n, o) => n + o.modules, 0)) * one('battery'); // the switchyard battery
    return v;
  }
  /** Cash plus what the contracts, batteries and orders would fetch: the measure the league table ranks by. */
  companyValue(c: Company): number { return c.cash - c.backPay + this.assetValue(c); }
  /** How far below zero the bank lets this company go. */
  creditLimit(c: Company): number { return c.creditLine; }
  /** What the bank would grant today; the limit itself only changes at the yearly review. */
  ratedCredit(c: Company): number { return Math.round((D.FINANCE.creditLimit + c.ease.credit + D.FINANCE.creditAssetShare * this.assetValue(c)) / 100_000) * 100_000; }
  /** Yearly interest on the credit in use: the deeper into the limit, the dearer. */
  interestRate(c: Company): number { const F = D.FINANCE; return Math.max(0.01, F.interestBase - (c.perks?.interest ?? 0)) + F.interestSlope * clamp(-c.cash / this.creditLimit(c), 0, 1.2) + CRISIS.interest * crisisLevel(this.monthIndex); }
  private get monthIndex(): number { return this.year * 12 + this.month; }
  reformOpen(id: D.ReformId): boolean { return this.monthIndex >= this.reformMonth[id]; }
  /** Opens a reform from this month on, if it has not opened yet (a grid company's pilot does this for local markets). */
  openReformNow(id: D.ReformId): void { if (!this.reformOpen(id)) this.reformMonth[id] = this.monthIndex; }
  /** Reforms as the public knows them: the year the opening is expected, to the nearest year. */
  reformList(): ReformView[] { return D.REFORM_IDS.map((id) => ({ id, name: D.REFORMS[id].name, expectedYear: this.expectedYear(id), opened: this.reformOpen(id), openedAt: this.reformOpenedAt[id] })); }
  expectedYear(id: D.ReformId): number { return this.reformOpen(id) ? Math.floor(this.reformMonth[id] / 12) : Math.max(this.year, Math.round(this.reformMonth[id] / 12)); }
  lobbyCost(c: Company): number { return Math.round((D.lobbyCost(c.lobbied) * this.feeFactor(c)) / 1000) * 1000; }
  distressed(c: Company): boolean { return this.active(c) && c.cash < D.TAKEOVER.distressCash; }
  /** What it costs another company to take this one over, cash and debts included. */
  takeoverPrice(c: Company): number { const T = D.TAKEOVER; return Math.max(0, Math.round(((this.assetValue(c) + T.baseValue) * (this.distressed(c) ? 1 : T.hostilePremium) + c.cash) / 10_000) * 10_000); }
  /** What a buyer pays in all for c: the owners' price plus any debt it takes on. */
  takeoverCost(c: Company): number { return this.takeoverPrice(c) - c.cash; }
  /** Moves everything one company holds to another. */
  private absorb(buyer: Company, target: Company): void {
    for (const t of D.TOWNS) for (const a of D.ASSET_TYPES) {
      const n = target.holdings[t.id][a]; if (!n) continue;
      if (!buyer.holdings[t.id][a]) { buyer.assign[t.id][a] = target.assign[t.id][a]; delete buyer.assignNext[t.id][a]; }
      buyer.holdings[t.id][a] += n; target.holdings[t.id][a] = 0;
    }
    buyer.pipeline.push(...target.pipeline); target.pipeline = [];
    if (target.ventures?.length) { (buyer.ventures ??= []).push(...target.ventures); target.ventures = []; }
    // Capacity already sold in this season's tenders follows the assets.
    for (const z of ZONES) if (this.winterAlloc[z][target.id]) { const mw = this.winterAlloc[z][target.id], kr = this.winterPaid[z][target.id] ?? 0; const have = this.winterAlloc[z][buyer.id] ?? 0; this.winterPaid[z][buyer.id] = have + mw ? ((this.winterPaid[z][buyer.id] ?? 0) * have + kr * mw) / (have + mw) : 0; this.winterAlloc[z][buyer.id] = have + mw; delete this.winterAlloc[z][target.id]; }
    for (const t of this.towns) if (t.alloc[target.id]) { const mw = t.alloc[target.id], kr = t.paid[target.id] ?? 0; const have = t.alloc[buyer.id] ?? 0; t.paid[buyer.id] = ((t.paid[buyer.id] ?? 0) * have + kr * mw) / (have + mw); t.alloc[buyer.id] = have + mw; delete t.alloc[target.id]; }
    target.negotiations = []; target.incidents = []; target.research.active = undefined; target.research.also = undefined;
  }
  company(id: string): Company { return this.companies.find((c) => c.id === id)!; }
  count(c: Company, asset: AssetType): number { return D.TOWNS.reduce((n, t) => n + c.holdings[t.id][asset], 0); }
  /** Sites and batteries; a battery counts as one site per MW (old saves held 1 MW batteries). */
  sites(c: Company): number { return D.ASSET_TYPES.reduce((n, a) => n + this.count(c, a) / (a === 'battery' ? D.MODULES_PER_MW : 1), 0); }
  totalMw(c: Company): number { return D.ASSET_TYPES.reduce((n, a) => n + this.count(c, a) * D.ASSETS[a].mw, 0); }
  // ---------- the team ----------
  private peopleRng: Rng; private memberSeq = 0;
  /** Pitches have their own dice, so a person's visits never change the rest of the game's luck. */
  private pitchRng: Rng; private qualRng: Rng;
  headcount(c: Company): number { return c.staff + c.team.length; }
  /** How much portfolio the team can look after, in all-rounders. */
  opsCap(c: Company): number { return c.staff + c.team.reduce((n, m) => n + m.ops, 0); }
  /** Contracts the team can sign in a month. */
  signCap(c: Company): number { return c.staff * D.FINANCE.recruitsPerStaffPerMonth + c.team.reduce((n, m) => n + m.signs, 0) + (c.perks?.signs ?? 0) + (c.founder ? D.PERKS[c.founder.perk].signs ?? 0 : 0); }
  /** Extra income from tenders, reserves and trading thanks to market experts. */
  marketBonus(c: Company): number { return Math.min(D.TEAM.maxMarket, c.team.reduce((n, m) => n + m.market, 0)) + (c.techLeader ? D.RESEARCH_BONUS.market : 0) + (!c.bot && this.has(c, 'forecasting') ? D.FORECAST_BONUS : 0) + (!c.bot && this.has(c, 'agent') ? D.AGENT_BONUS : 0) + (c.founder ? D.PERKS[c.founder.perk].market ?? 0 : 0); }
  /** What a signing fee or a lobbying round costs, as a share of the list price. */
  /** A company's marketing in a town, created on first use. */
  marketing(c: Company, town: string): TownMarketing { const m = (c.marketing ??= {}); return (m[town] ??= { loyalUntil: 0, brandUntil: 0, doorsMonth: -1, doorsLeft: 0, next: {} }); }
  loyal(c: Company, town: string): boolean { return !c.bot && (c.marketing?.[town]?.loyalUntil ?? 0) > this.hour; }
  branded(c: Company, town: string): boolean { return !c.bot && (c.marketing?.[town]?.brandUntil ?? 0) > this.hour; }
  /** Signings a door-to-door campaign still allows in this town this month, beyond the team's capacity. */
  doorsLeft(c: Company, town: string): number { const m = c.marketing?.[town]; return m && m.doorsMonth === this.monthIndex ? m.doorsLeft : 0; }
  /** What a marketing option costs this company now. */
  marketingCost(c: Company, kind: D.MarketingKind): number { return Math.round((D.MARKETING[kind].cost * this.feeFactor(c)) / 1000) * 1000; }
  /** Why a marketing option cannot be bought in a town now, or '' if it can. */
  marketingBlock(c: Company, town: string, kind: D.MarketingKind): string {
    const M = D.MARKETING[kind]; const m = c.marketing?.[town];
    if (c.bot) return loc('not for scripts');
    if ((m?.next[kind] ?? 0) > this.hour) return loc('used recently');
    if (M.needsCustomers && !D.ASSET_TYPES.some((a) => a !== 'battery' && c.holdings[town][a] > 0)) return loc('no customers here');
    if (kind === 'doors' && !SITE_ASSETS.some((a) => this.year >= D.ASSETS[a].firstYear && this.freeSites(town, a) > 0)) return loc('nobody left to sign');
    if (c.cash - this.marketingCost(c, kind) < -this.creditLimit(c)) return loc('no credit');
    return '';
  }
  /** Share of the full price and months a research project takes with this company's research engineers (1 = none). */
  researchFactor(c: Company): number { return 1 - Math.min(D.TEAM.maxResearch, c.team.reduce((n, m) => n + (m.research ?? 0), 0)); }
  /** Reservoir fill (0..1) after the melt of this year; before June the year before's water still counts. */
  waterOf(year: number): number { return this.water[Math.max(0, Math.min(this.water.length - 1, year - (D.START_YEAR - 1)))] ?? D.HYDRO.fill.mean; }
  /** The water that sets this year's winter bid: this year's melt from June, last year's before it. */
  waterNow(): number { return this.waterOf(this.month >= D.HYDRO.meltMonth ? this.year : this.year - 1); }
  /** Decides Fjällkraft's coming winter bid from the water: dry years high, wet years low. Draws the same tender numbers as before, only earlier. */
  private planIncumbent(): void {
    const H = D.HYDRO, I = D.WINTER_RESERVE.incumbent; const target = H.wetBid + (H.dryBid - H.wetBid) * (1 - this.waterOf(this.year));
    const bid = {} as Record<Zone, number>;
    for (const z of ZONES) bid[z] = Math.round(clamp(this.incumbentBid[z] * (1 - H.bidWeight) + target * H.bidWeight + (this.tenderRng.next() * 2 - 1) * H.noise, I.min, I.max) * 100) / 100;
    this.incumbentNext = { year: this.year, bid, skew: new Rng(this.seed * 911 + this.year * 7).next() };
  }
  /** Everything the dam dialog and the map badge show. */
  hydroView(c: Company): HydroView {
    const H = D.HYDRO; const since = (this.month - H.meltMonth + 12) % 12; const waterYear = this.month >= H.meltMonth ? this.year : this.year - 1; const water = this.waterOf(waterYear);
    const t = c.hydro; const offer = this.hedgeOffer(c);
    return { level: Math.round(water * (1 - (0.5 * since) / 11) * 100) / 100, water, waterYear, chief: H.chief, goodwill: Math.round(t?.goodwill ?? 0), lunchHour: t?.lunchHour ?? 0, dataHour: t?.dataHour ?? 0,
      canData: this.has(c, 'metering'), hint: this.hydroHint(c), ...(offer !== undefined ? { hedgeOffer: offer } : {}), ...(t?.hedge?.year === this.year ? { hedge: t.hedge } : {}),
      lastBid: Math.round(((this.incumbentBid.FM3 + this.incumbentBid.FM4) / 2) * 100) / 100, log: this.hydroLog.slice(-8), // The hedge is agreed in summer, when industry earns more on tariffs and sits there until the October tender,
      // so count every qualified industrial megawatt that can go into the winter reserve, not today's assignment.
      winterMw: D.TOWNS.reduce((n, t) => n + c.holdings[t.id].industry, 0) * D.ASSETS.industry.mw,
      dam: { modules: t?.dam ?? 0, onOrder: (t?.damOrders ?? []).reduce((n, o) => n + o.modules, 0), nextHour: (t?.damOrders ?? []).reduce((m, o) => (m && m < o.readyHour ? m : o.readyHour), 0),
        fee: H.dam.fee, prices: D.BATTERY_SIZES.map((z) => this.damPrice(z.modules)), blocks: D.BATTERY_SIZES.map((z) => this.damBlock(c, z.modules)) },
      flood: { on: this.floodNow(), wet: this.waterOf(this.year) >= H.flood.wet, pay: this.floodPay(c), block: this.floodBlock(c), mw: this.floodMw(c), batteryMw: this.floodMw(c, true) },
      dry: { on: this.dryNow(), coming: this.month >= H.meltMonth && this.month < H.dry.months[0] && this.waterOf(this.year) < H.dry.below, pay: this.dryPay(c), block: this.dryBlock(c), mw: this.dryMw(c) } };
  }
  /** The reservoir spills: a wet year's flood months (May and June). */
  floodNow(): boolean { const F = D.HYDRO.flood; return F.months.includes(this.month) && this.waterOf(this.year) >= F.wet; }
  /** What a battery of this many modules costs at the switchyard: the battery and its connection, no land. */
  damPrice(modules: number): number { return D.batteryOrderCost(this.year, modules) + modules * D.MODULE_MW * D.HYDRO.dam.connect; }
  /** Why the company cannot order this many modules at the switchyard now, or ''. */
  damBlock(c: Company, modules: number): string {
    const H = D.HYDRO.dam; const t = c.hydro; const have = (t?.dam ?? 0) + (t?.damOrders ?? []).reduce((n, o) => n + o.modules, 0);
    if (c.bot) return loc('not for scripts'); if (this.year < D.ASSETS.battery.firstYear) return loc`from ${D.ASSETS.battery.firstYear}`;
    if ((t?.goodwill ?? 0) < H.from && !have) return loc('more goodwill needed');
    if (have + modules > H.cap) return loc('no room'); if (c.cash - this.damPrice(modules) < -this.creditLimit(c)) return loc('no credit'); return '';
  }
  /** What the chief pays for soaking up the flood: per MW of freezers, heat pumps, chargers and batteries. */
  floodPay(c: Company): number {
    const F = D.HYDRO.flood.call; const mw = this.floodMw(c);
    return mw > 0 ? Math.round(Math.max(F.min, mw * F.krPerMw) / 1000) * 1000 : 0;
  }
  /** MW that can soak up night power in a flood: freezers, heat pumps, chargers and batteries (or batteries alone). */
  floodMw(c: Company, batteriesOnly = false): number {
    let mw = (c.hydro?.dam ?? 0) * D.MODULE_MW;
    for (const t of D.TOWNS) for (const a of (batteriesOnly ? ['battery'] : ['freezer', 'heatpump', 'ev', 'battery']) as ('freezer' | 'heatpump' | 'ev' | 'battery')[]) mw += c.holdings[t.id][a] * D.ASSETS[a].mw;
    return mw;
  }
  /** Why the chief's flood call cannot be answered now, or ''. */
  floodBlock(c: Company): string {
    if (c.bot) return loc('not for scripts'); if (!this.floodNow()) return loc('no flood'); if (c.hydro?.floodYear === this.year) return 'answered';
    if (this.floodMw(c) <= 0) return loc('no night load');
    if ((c.hydro?.goodwill ?? 0) < D.HYDRO.flood.call.from) return loc('more goodwill needed'); return '';
  }
  /** The melt that sets this winter's water: December follows this year's June melt, January and February last year's. */
  dryKey(): number { return this.month >= D.HYDRO.meltMonth ? this.year : this.year - 1; }
  /** A dry winter: December to February after a melt that left the reservoir low. */
  dryNow(): boolean { const W = D.HYDRO.dry; return W.months.includes(this.month) && this.waterOf(this.dryKey()) < W.below; }
  /** MW of flexible loads that can be held back at the winter peaks: every customer's load (no batteries). */
  dryMw(c: Company): number {
    let mw = 0; for (const t of D.TOWNS) for (const a of SITE_ASSETS) mw += c.holdings[t.id][a] * D.ASSETS[a].mw;
    return mw;
  }
  /** What the chief pays for holding load back through a dry winter's peaks. */
  dryPay(c: Company): number { const W = D.HYDRO.dry.call; const mw = this.dryMw(c); return mw > 0 ? Math.round(Math.max(W.min, mw * W.krPerMw) / 1000) * 1000 : 0; }
  /** Why the chief's dry-winter call cannot be answered now, or ''. */
  dryBlock(c: Company): string {
    if (c.bot) return loc('not for scripts'); if (!this.dryNow()) return loc('no dry winter'); if (c.hydro?.dryYear === this.dryKey()) return 'answered';
    if (this.dryMw(c) <= 0) return loc('no flexible load');
    if ((c.hydro?.goodwill ?? 0) < D.HYDRO.dry.call.from) return loc('more goodwill needed'); return '';
  }
  /** Once a month: connect switchyard batteries, pay their fee and upkeep (and the flood bonus), and announce a spring flood. */
  private hydroMonth(): void {
    const H = D.HYDRO;
    if (this.month === H.flood.months[0] && this.waterOf(this.year) >= H.flood.wet) this.say('world', loc`Spring flood: Fjällkraft's reservoir is spilling. Through June, night power is almost free.`);
    // Only told where someone plays by hand: script-only runs keep their event log as it was.
    if (this.month === H.dry.months[0] && this.dryNow() && this.companies.some((c) => !c.bot)) this.say('world', loc`Dry winter: Fjällkraft's reservoir is low after a thin melt. Every megawatt held back at the peaks is water saved for February.`);
    for (const c of this.companies) {
      const t = c.hydro; if (!t || c.bot || !this.active(c)) continue;
      for (const o of t.damOrders ?? []) if (o.readyHour <= this.hour) { t.dam = (t.dam ?? 0) + o.modules; this.say('company', loc`${c.name}'s ${Number((o.modules * D.MODULE_MW).toFixed(2))} MW battery at Fjällkraft's switchyard is connected. Fjällkraft pays ${this.kkr(H.dam.fee)} per MW a year for it.`); }
      if (t.damOrders) { t.damOrders = t.damOrders.filter((o) => o.readyHour > this.hour); if (!t.damOrders.length) delete t.damOrders; }
      const mw = (t.dam ?? 0) * D.MODULE_MW; if (!mw) continue;
      this.pay(c, 'fast', (mw * H.dam.fee) / 12); this.pay(c, 'upkeep', (-mw * D.BATTERY_UPKEEP) / 12);
      if (this.floodNow()) this.pay(c, 'arbitrage', mw * H.flood.damBonus);
    }
  }
  hydroTies(c: Company): HydroTies { return (c.hydro ??= { goodwill: c.founder ? D.PERKS[c.founder.perk].dam ?? 0 : 0, lunchHour: 0, dataHour: 0 }); }
  /** The chief's hint of the coming winter bid (fractions of the ceiling), once goodwill allows and the melt is in. */
  hydroHint(c: Company): { lo: number; hi: number } | undefined {
    const H = D.HYDRO.hint; const g = c.hydro?.goodwill ?? 0; const n = this.incumbentNext;
    if (c.bot || g < H.from || !n || n.year !== this.year || this.month < D.HYDRO.meltMonth || this.month > 10) return undefined;
    const bid = (n.bid.FM3 + n.bid.FM4) / 2; const w = H.wide - ((H.wide - H.narrow) * (g - H.from)) / (100 - H.from);
    const lo = clamp(bid - w * (0.2 + 0.6 * n.skew), 0, 1); return { lo: Math.round(lo * 100) / 100, hi: Math.round(Math.min(1, lo + w) * 100) / 100 };
  }
  /** Fixed price Fjällkraft offers for hedged winter megawatts this year, or undefined when no hedge is on offer. */
  hedgeOffer(c: Company): number | undefined {
    const H = D.HYDRO.hedge; const t = c.hydro; if (c.bot || !t || t.goodwill < H.from || this.month < D.HYDRO.meltMonth || this.month > H.lastMonth || t.hedge?.year === this.year) return undefined;
    return Math.round((H.price + (H.bonus * (t.goodwill - H.from)) / (100 - H.from)) * 100) / 100;
  }
  /** Projects that may run at once: two with a research engineer on the team. */
  researchSlots(c: Company): number { return c.team.some((m) => m.role === 'researcher') ? 2 : 1; }
  /** Years before release a technology may be started: one with a research engineer. */
  researchEarly(c: Company): number { return c.team.some((m) => m.role === 'researcher') ? D.TEAM.researchEarly : 0; }
  projects(c: Company): Project[] { return [c.research.active, c.research.also].filter((p): p is Project => !!p); }
  researchCostFor(c: Company, id: ResearchId): number { return Math.round((D.researchCost(id, this.year) * this.researchFactor(c)) / 1000) * 1000; }
  /** Share of the usual months a project takes: research engineers, and a specialist leading its row. */
  researchPace(c: Company, id: ResearchId): number { const lead = D.labLeader(c.team, D.labRow(id).role); return this.researchFactor(c) * (lead ? D.LAB_LEAD[lead.level] : 1); }
  researchMonthsFor(c: Company, id: ResearchId): number { return Math.max(1, Math.round(D.RESEARCH[id].months * this.researchPace(c, id) * 2) / 2); }
  feeFactor(c: Company): number { return c.ease.fees * (c.founder ? D.PERKS[c.founder.perk].fees ?? 1 : 1) * (1 - (c.perks?.fees ?? 0)) * (1 -Math.min(D.TEAM.maxFees, c.team.reduce((n, m) => n + m.fees, 0))); }
  private salesOdds(c: Company): number { return salesEdge(c.team, D.TEAM.salesOdds, D.TEAM.salesOddsMax); }
  /** Visits the founders and all-rounders (and the board's perks) have left this month: what is not a sales person's own. */
  foundersLeft(c: Company): number {
    const own = c.team.reduce((n, m) => n + (m.role === 'sales' ? m.signs : 0), 0); const used = c.team.reduce((n, m) => n + (m.role === 'sales' ? m.used ?? 0 : 0), 0);
    return Math.max(0, Math.min(this.signCap(c) - own - (c.recruitsThisMonth - used), this.signCap(c) - c.recruitsThisMonth));
  }
  /** A sales person who can still make a visit this month. */
  private visitor(c: Company, id: number | undefined): D.Member | undefined { return id === undefined ? undefined : c.team.find((m) => m.id === id && m.role === 'sales' && visitsLeft(m) > 0); }
  /** Who could visit this customer now: sales people with visits left (best for this customer first), then 0 for a founder or door-to-door. */
  visitors(c: Company, townId: string, asset: SiteAsset): { id: number; bonus: number }[] {
    const out = c.team.filter((m) => m.role === 'sales' && visitsLeft(m) > 0).map((m) => ({ id: m.id, bonus: closeBonus(m, asset) })).sort((a, b) => b.bonus - a.bonus);
    if (this.foundersLeft(c) + this.doorsLeft(c, townId) > 0) out.push({ id: 0, bonus: 0 });
    return out;
  }
  hasRole(c: Company, role: D.Role): boolean { return c.team.some((m) => m.role === role); }
  /** Salaries per month, kr. */
  wageBill(c: Company): number { return ((c.staff * D.FINANCE.staffCostPerYear + c.team.reduce((n, m) => n + m.salary, 0)) * c.wageFactor) / 12; }
  private memberName(m: { role: D.Role; level: D.Level; name?: string }, article = false): string { const l = `${loc(m.level)}${LANG === 'sv' && !article ? 'a' : ''} ${D.ROLES[m.role].label.toLowerCase()}${m.name ? ` ${m.name}` : ''}`; return !article ? l : LANG === 'sv' ? upper(l) : `A ${l}`; }
  /** Draws someone who could be hired. Public so tests can stage one. */
  candidate(role?: D.Role, level?: D.Level, trait?: D.Trait): D.Candidate {
    const T = D.TEAM; const r = this.peopleRng; const ro = role ?? D.ROLE_IDS[Math.floor(r.next() * D.ROLE_IDS.length) % D.ROLE_IDS.length]; const R = D.ROLES[ro];
    const lv = level ?? (r.chance(T.seniorChance) ? 'senior' : 'junior'); const x = r.next(); const tr = trait ?? (x < 0.25 ? 'loyal' : x < 0.5 ? 'ambitious' : 'steady'); const i = lv === 'senior' ? 1 : 0; const pw = D.TRAITS[tr].power;
    const salary = Math.round((R.salary * (lv === 'senior' ? T.seniorSalary : T.juniorSalary) * (1 + (r.next() * 2 - 1) * T.salarySpread)) / 10_000) * 10_000;
    return dress(this.seed, { id: ++this.memberSeq, role: ro, level: lv, trait: tr, salary, ops: Math.round(R.ops[i] * pw * 2) / 2, signs: Math.round(R.signs[i] * pw), market: Math.round(R.market[i] * pw * 100) / 100, fees: Math.round(R.fees[i] * pw * 100) / 100, ...(R.research ? { research: Math.round(R.research[i] * pw * 100) / 100 } : {}), fee: Math.round((salary * T.hireFeeShare) / 1000) * 1000 });
  }
  /** Adds a specialist straight to the team (events and tests). */
  join(c: Company, role: D.Role, level: D.Level = 'junior', trait: D.Trait = 'steady'): D.Member { const { fee: _fee, ...m } = this.candidate(role, level, trait); const mem = { ...m, sinceHour: this.hour, askedHour: this.hour, hired: m.salary }; c.team.push(mem); return mem; }
  private renewCandidates(c: Company): void {
    const roles = [...D.ROLE_IDS]; const out: D.Candidate[] = [];
    while (out.length < D.TEAM.candidates && roles.length) out.push(this.candidate(roles.splice(Math.floor(this.peopleRng.next() * roles.length) % roles.length, 1)[0]));
    c.candidates = [...c.candidates.filter((x) => x.from && (x.untilHour ?? 0) > this.hour), ...out];
  }
  private resign(c: Company, m: D.Member, why: string): void {
    c.team = c.team.filter((x) => x !== m); c.incidents = c.incidents.filter((i) => i.member !== m.id);
    this.say('loss', loc`Your ${this.memberName(m)} resigns: ${why}`);
  }
  private thaw(c: Company, how: string): void {
    const owed = c.backPay; c.payFrozen = false; c.backPay = 0; c.frozenMonths = 0;
    if (owed > 0) { c.cash -= owed; this.book(c, 'staff', -owed); }
    this.say('company', loc`${how}: ${this.kkr(owed)} in back pay.`);
  }
  /** Month end: salaries, or the consequences of not paying them. */
  private payroll(c: Company): void {
    const T = D.TEAM; const wages = this.wageBill(c);
    if (!c.payFrozen) {
      this.pay(c, 'staff', -wages);
      // Someone who was refused a raise may still walk out.
      if (!c.bot) for (const m of c.team.filter((x) => x.sour)) if (this.peopleRng.chance(T.raise.sourQuitPerMonth * D.TRAITS[m.trait].quit)) this.resign(c, m, loc('they never forgot the raise you refused.'));
      return;
    }
    c.backPay += wages; c.frozenMonths++;
    const p = T.freeze.quitPerMonth + T.freeze.quitStep * (c.frozenMonths - 1);
    for (const m of [...c.team]) if (this.peopleRng.chance(Math.min(0.9, p * D.TRAITS[m.trait].quit))) {
      // Whoever leaves is owed their share at once.
      const owed = (m.salary * c.wageFactor * c.frozenMonths) / 12; const paid = Math.min(c.backPay, owed); c.backPay -= paid; c.cash -= paid; this.book(c, 'staff', -paid);
      this.resign(c, m, loc`no salary for ${c.frozenMonths} ${c.frozenMonths === 1 ? 'month' : 'months'}. You must pay the ${this.kkr(paid)} owed at once.`);
    }
    for (let i = c.staff - D.FINANCE.founders; i > 0; i--) if (this.peopleRng.chance(Math.min(0.9, p))) { c.staff--; this.say('loss', loc('An all-rounder resigns over the unpaid salaries.')); }
    if (c.frozenMonths >= T.freeze.maxMonths) this.thaw(c, loc`After ${T.freeze.maxMonths} months the union takes you to court and you must pay`);
    else if (c.cash > c.backPay) this.thaw(c, loc('The cash is back, so the freeze ends and you pay'));
  }

  staffRequired(c: Company): number { const k = this.has(c, 'platform') ? 2 : 1; return D.FINANCE.founders + Math.floor(this.sites(c) / (D.FINANCE.sitesPerStaff * k)) + Math.floor(this.totalMw(c) / (D.FINANCE.mwPerStaff * k)); }
  /** True once the company has finished the research, or the technology has become standard for everyone. */
  has(c: Company, id: ResearchId): boolean { return c.research.done.includes(id) || this.year >= D.standardFrom(id); }
  /** Months from signature or order until the asset earns, for this company. */
  leadMonthsFor(c: Company, asset: AssetType): number { const m = D.leadMonths(asset, this.year); return asset !== 'battery' && this.has(c, 'onboarding') ? Math.max(1, Math.round(m * D.ONBOARDING.months)) : m; }
  /** Whether this company may put this asset type in this product now. Loads need prequalification research for the frequency reserve. */
  canServe(c: Company | undefined, asset: AssetType, product: Product): boolean {
    if (!D.eligible(asset, product, this.year, { fast: this.reformOpen('fast'), local: this.reformOpen('local'), conditional: this.reformOpen('conditional') })) return false;
    return !(product === 'fast' && asset !== 'battery' && c && !this.has(c, 'fastPrequal'));
  }
  /** A group that won MW in a seasonal tender is committed until the season ends. */
  locked(c: Company, townId: string, asset: AssetType): boolean {
    if (!c.holdings[townId][asset]) return false;
    const t = this.town(townId); const p = c.assign[townId][asset];
    if (p === 'winter') return (this.winterAlloc[t.spec.zone][c.id] ?? 0) > 0;
    if (p === 'local') return t.marketOpen && (t.alloc[c.id] ?? 0) > 0;
    return false;
  }
  /** MW of industry a company has assigned to the winter reserve in a zone. */
  winterMw(c: Company, zone: Zone): number { return D.TOWNS.reduce((n, t) => n + (t.zone === zone && c.assign[t.id].industry === 'winter' ? c.holdings[t.id].industry : 0), 0) * D.ASSETS.industry.mw; }
  /** The technology list as one company sees it. */
  researchView(c: Company): ResearchView[] {
    return D.RESEARCH_IDS.map((id) => {
      const r = D.RESEARCH[id]; const requires = r.requires ?? [];
      const state: ResearchView['state'] = c.research.done.includes(id) ? 'done' : this.year >= D.standardFrom(id) ? 'standard' : this.projects(c).some((p) => p.id === id) ? 'active'
        : this.year < r.availableFrom - this.researchEarly(c) ? 'future' : requires.some((q) => !this.has(c, q)) ? 'needs' : 'available';
      return { id, name: r.name, description: r.description, effect: r.effect, cost: this.researchCostFor(c, id), full: D.researchCost(id, this.year), months: this.researchMonthsFor(c, id), availableFrom: r.availableFrom, standardFrom: D.standardFrom(id), requires, state, early: state !== 'done' && state !== 'standard' && this.year < r.availableFrom,
        ...(state === 'done' || state === 'standard' ? {} : { fact: labFact(this, c, id), rivals: this.companies.filter((x) => x !== c && this.active(x) && x.research.done.includes(id)).map((x) => x.name) }) };
    });
  }
  freeSites(townId: string, asset: Exclude<AssetType, 'battery'>): number {
    const spec = D.TOWNS.find((t) => t.id === townId)!;
    return spec.sites[asset] + (this.grid.extraSites?.(this, townId, asset) ?? 0) - this.companies.reduce((n, c) => n + c.holdings[townId][asset] + this.pending(c, asset, townId), 0);
  }
  // ---------- named customers ----------
  /** Makes each company's share of a town's sites match what it holds and has signed, keeping everyone where they are when it can:
   *  a company with too many gives up its highest slots, one with too few takes the lowest free ones. Old saves have no slots and get them here. */
  reconcileSlots(t: TownState): void {
    const slots = (t.slots ??= {});
    for (const a of SITE_ASSETS) {
      const n = t.spec.sites[a]; const row = (slots[a] ??= []);
      while (row.length < n) row.push(null); row.length = n;
      const want = new Map(this.companies.map((c) => [c.id, c.holdings[t.spec.id][a] + this.pending(c, a, t.spec.id)]));
      const have = new Map<string, number>(); for (const id of row) if (id) have.set(id, (have.get(id) ?? 0) + 1);
      for (let i = n - 1; i >= 0; i--) { const id = row[i]; if (!id) continue; const h = have.get(id)!; if (h > (want.get(id) ?? 0)) { row[i] = null; have.set(id, h - 1); } }
      for (const c of this.companies) { let k = (want.get(c.id) ?? 0) - (have.get(c.id) ?? 0); for (let i = 0; i < n && k > 0; i++) if (!row[i]) { row[i] = c.id; k--; } }
    }
  }
  /** The hand-run company's batteries per plot in a town, kept equal to what it holds and has on order there (old saves: cheapest plots first). */
  plotCounts(c: Company, townId: string): number[] {
    const arr = ((c.plots ??= {})[townId] ??= D.PLOTS.map(() => 0)); const total = c.holdings[townId].battery + this.pending(c, 'battery', townId);
    let diff = total - arr.reduce((n, x) => n + x, 0);
    for (let i = D.PLOTS.length - 1; diff > 0 && i >= 0; i--) { const k = Math.min(diff, Math.max(0, D.PLOTS[i].cap * D.MODULES_PER_MW - arr[i])); arr[i] += k; diff -= k; }
    if (diff > 0) arr[D.PLOTS.length - 1] += diff;
    for (let i = 0; diff < 0 && i < arr.length; i++) { const k = Math.min(-diff, arr[i]); arr[i] -= k; diff += k; }
    return arr;
  }
  /** Months from order to running on a plot: delivery, the plot's own works, and the grid company's queue. */
  plotMonths(c: Company, townId: string, plot: number): number {
    const Q = D.PLOT_QUEUE; const t = this.town(townId);
    const queue = (t.stress > Q.strainedAbove ? Q.strainedMonths : 0) * (1 - Q.goodwillCut * (c.ops.goodwill[townId] ?? 0));
    return this.leadMonthsFor(c, 'battery') + Math.round(D.PLOTS[plot].months + queue);
  }
  plotView(c: Company, townId: string): PlotView[] {
    const arr = this.plotCounts(c, townId);
    return D.PLOTS.map((P, i) => {
      const room = P.cap * D.MODULES_PER_MW - arr[i]; const cost = D.batteryOrderCost(this.year, 1) + P.cable * D.MODULE_MW;
      const block = c.bot ? loc('not for scripts') : this.year < D.ASSETS.battery.firstYear ? loc`from ${D.ASSETS.battery.firstYear}` : room <= 0 ? loc('plot full') : c.cash - cost < -this.creditLimit(c) ? loc('no credit') : '';
      return { mine: arr[i], cap: P.cap * D.MODULES_PER_MW, lease: P.lease, cable: P.cable, months: this.plotMonths(c, townId, i), block };
    });
  }
  /** Who holds each site of one type in a town (company id or null). */
  slotOwners(townId: string, asset: SiteAsset): (string | null)[] { const t = this.town(townId); this.reconcileSlots(t); return t.slots![asset]!; }
  /** What the hand-run company knows about a customer; a fresh record (not stored) if it has never met them. */
  prospectMemory(c: Company, townId: string, asset: SiteAsset, slot: number): ProspectMemory { return c.prospects?.[`${townId}:${asset}:${slot}`] ?? { met: false, interest: D.PITCH.startInterest }; }
  /** The company knows what a customer cares about: it has met them, or a sales specialist read them. */
  knowsCare(c: Company, townId: string, asset: SiteAsset, slot: number): boolean { return this.prospectMemory(c, townId, asset, slot).met || c.team.some((m) => m.role === 'sales' && m.reads); }
  /** Chance that a pitch with this angle gets a yes. */
  pitchOdds(c: Company, townId: string, asset: SiteAsset, slot: number, angle: Care, by?: number): number {
    const m = this.visitor(c, by) ?? c.team.find((x) => x.id === by && x.role === 'sales');
    return clamp(this.baseOdds(c, townId, asset, slot, angle) + (m ? closeBonus(m, asset) : this.founderClose(c)), D.PITCH.minYes, D.PITCH.maxYes);
  }
  /** The founder's own edge when they make the visit themselves. */
  founderClose(c: Company): number { return c.founder ? D.PERKS[c.founder.perk].close ?? 0 : 0;
  }
  /** The chance of a yes before the visitor's own skill, not clamped. */
  /** How hot flexibility is in a town, 0..1: the year and last year's peak loading (see D.HEAT). */
  heat(townId: string): number {
    const H = D.HEAT; const t = this.town(townId);
    return 0.5 * clamp((this.year - H.fromYear) / H.years, 0, 1) + 0.5 * clamp((t.stress - H.stressFrom) / H.stressSpan, 0, 1);
  }
  baseOdds(c: Company, townId: string, asset: SiteAsset, slot: number, angle: Care): number {
    const P = D.PITCH; const mem = this.prospectMemory(c, townId, asset, slot); const row = this.slotOwners(townId, asset);
    const rivals = row.filter((id) => id && id !== c.id).length / Math.max(1, row.length);
    const p = (angle === prospect(townId, asset, slot).care ? P.right : P.wrong) + P.interestWeight * (mem.interest - P.startInterest) + P.goodwill * (c.ops.goodwill[townId] ?? 0)
      + (this.loyal(c, townId) ? P.loyal : 0) + (this.branded(c, townId) ? P.branded : 0) - P.rivalPenalty * rivals + D.HEAT.pitch * this.heat(townId);
    return p;
  }
  /** Why the company cannot pitch to this customer now, or '' if it can. */
  pitchBlock(c: Company, townId: string, asset: SiteAsset, slot: number, by?: number): string {
    if (c.bot) return loc('not for scripts');
    const spec = D.ASSETS[asset]; const t = this.town(townId);
    if (!t || slot < 0 || slot >= t.spec.sites[asset] || !Number.isInteger(slot)) return loc('no such customer');
    if (this.year < spec.firstYear) return loc`not before ${spec.firstYear}`;
    const owner = this.slotOwners(townId, asset)[slot]; if (owner) return owner === c.id ? loc('already yours') : loc('with a rival');
    if ((this.prospectMemory(c, townId, asset, slot).coolUntil ?? 0) > this.hour) return loc('not ready to see you');
    if (by !== undefined && by !== 0) { if (!this.visitor(c, by)) return loc('no visits left for them this month'); }
    else if (by === 0 ? this.foundersLeft(c) + this.doorsLeft(c, townId) <= 0 : !this.visitors(c, townId, asset).length) return loc('no visits left this month');
    if (c.cash - this.signingFee(c, townId, asset) < -this.creditLimit(c)) return loc('no credit');
    return '';
  }
  /** What signing one site of this type here costs this company. */
  /** Heat pumps and chargers join through their makers' clouds: cheaper to sign, and nothing to service. */
  cloudFor(c: Company, asset: AssetType): boolean { return D.CLOUD.assets.includes(asset) && this.has(c, 'cloud'); }
  /** Signing fees against the usual, from what the lab has developed. */
  techFees(c: Company, asset: AssetType): number { return (this.has(c, 'onboarding') ? D.ONBOARDING.fees : 1) * (this.cloudFor(c, asset) ? D.CLOUD.fees : 1); }
  /** Running cost of one site, kr a year. */
  serviceCost(asset: AssetType, c?: Company): number { return D.SERVICE_COST[asset] * (asset === 'genset' ? 1 + D.FUEL_CRISIS * this.crisis() : 1) * (c && this.cloudFor(c, asset) ? D.CLOUD.service : 1); }
  signingFee(c: Company, townId: string, asset: SiteAsset): number { return D.ASSETS[asset].recruitCost * this.feeFactor(c) * this.techFees(c, asset) * (this.branded(c, townId) ? D.MARKETING_EFFECT.brandFees : 1); }
  /** Every named customer in a town as the given company sees it. */
  prospectList(c: Company, townId: string): ProspectView[] {
    const out: ProspectView[] = [];
    for (const a of SITE_ASSETS) {
      const row = this.slotOwners(townId, a);
      // The newest signings of each holder are the ones not running yet.
      const pending = new Set<number>();
      for (const o of this.companies) {
        let p = this.pending(o, a, townId); if (!p) continue;
        const mine = row.map((id, i) => (id === o.id ? i : -1)).filter((i) => i >= 0)
          .sort((x, y) => (o.prospects?.[`${townId}:${a}:${y}`]?.signedHour ?? -1) - (o.prospects?.[`${townId}:${a}:${x}`]?.signedHour ?? -1) || y - x);
        for (const i of mine) { if (p-- <= 0) break; pending.add(i); }
      }
      const best = this.visitors(c, townId, a)[0]?.id || undefined;
      row.forEach((owner, slot) => {
        const who = prospect(townId, a, slot); const mem = this.prospectMemory(c, townId, a, slot); const known = this.knowsCare(c, townId, a, slot);
        out.push({ asset: a, slot, name: who.name, contact: who.contact, role: who.role, line: who.line, care: known ? who.care : null, owner, pending: pending.has(slot), interest: mem.interest, met: mem.met,
          coolUntil: mem.coolUntil && mem.coolUntil > this.hour ? mem.coolUntil : undefined, last: mem.last, ...(mem.angle ? { lastFit: mem.angle === who.care } : {}), block: this.pitchBlock(c, townId, a, slot), fee: this.signingFee(c, townId, a),
          odds: known ? Object.fromEntries((['savings', 'comfort', 'green', 'certainty'] as Care[]).map((g) => [g, this.pitchOdds(c, townId, a, slot, g, best)])) as Record<Care, number> : null,
          baseOdds: known ? Object.fromEntries((['savings', 'comfort', 'green', 'certainty'] as Care[]).map((g) => [g, this.baseOdds(c, townId, a, slot, g)])) as Record<Care, number> : null });
      });
    }
    return out;
  }
  private nextMonthHour(): number { return (this.year - D.START_YEAR) * HOURS_PER_YEAR + (this.month < 11 ? MONTH_START[this.month + 1] : 365) * 24; }
  /** Sites signed or batteries ordered that are not earning yet. */
  pending(c: Company, asset?: AssetType, townId?: string): number { return c.pipeline.reduce((n, p) => n + ((!asset || p.asset === asset) && (!townId || p.town === townId) ? p.count : 0), 0); }
  /** The grid company offers conditional agreements only behind transformers that ran close to their limit last year. */
  conditionalOffered(townId: string): boolean { return this.reformOpen('conditional') && this.town(townId).stress >= D.CONDITIONAL.minLoading; }
  /** MW under conditional agreement behind one transformer: one company's, or everybody's. */
  conditionalMw(townId: string, only?: Company): number {
    let mw = 0;
    for (const c of only ? [only] : this.companies) { if (!this.active(c)) continue; for (const a of D.ASSET_TYPES) if (c.assign[townId][a] === 'conditional') mw += c.holdings[townId][a] * D.ASSETS[a].mw; }
    return mw;
  }
  gridValue(townId: string): number { return D.gridValue(this.town(townId).stress); }
  /** Net kr per site per year in each product at today's prices; null where the asset cannot serve the product now. Pass a company to respect its research. */
  private planning = false; private planCache?: { key: string; plan: { groups: Record<string, { mw: number; winter: boolean; frac: number }>; room: Record<Zone, number> } };
  /** What one industrial site earns in the winter reserve per year, before service cost, if a group of mw from c is offered and none of it is over the limit. */
  private winterGross(c: Company, z: Zone, mw: number): number {
    const W = D.WINTER_RESERVE; const A = D.ASSETS.industry;
    const others = this.companies.reduce((n, o) => n + (o !== c && this.active(o) ? this.winterMw(o, z) : 0), 0);
    const price = clamp(this.incumbentBid[z] - W.expectedDiscount, D.BID.min, D.BID.max);
    return A.mw * A.share * W.krPerMwSeason * price * Math.min(1, W.mwBoughtByZone[z] / (others + mw));
  }
  /** The best split of a company's industrial groups between the winter reserve and everything else, zone by zone:
   * groups that gain most from the reserve go first, until the most one company may win is filled. Groups committed for the season stay where they are. */
  winterPlan(c: Company): { groups: Record<string, { mw: number; winter: boolean; frac: number }>; room: Record<Zone, number> } {
    const A = D.ASSETS.industry; const cost = D.SERVICE_COST.industry;
    const key = `${this.hour}:${c.id}:${D.TOWNS.map((t) => `${c.holdings[t.id].industry}${this.locked(c, t.id, 'industry') ? c.assign[t.id].industry[0] : ''}`).join(',')}`;
    if (this.planCache?.key === key) return this.planCache.plan;
    const groups: Record<string, { mw: number; winter: boolean; frac: number }> = {}; const room = {} as Record<Zone, number>;
    this.planning = true;
    try {
      for (const z of ZONES) {
        const cap = D.WINTER_RESERVE.maxShare * D.WINTER_RESERVE.mwBoughtByZone[z]; let used = 0;
        const cands: { id: string; mw: number; gross: number; alt: number }[] = [];
        for (const t of D.TOWNS) {
          if (t.zone !== z || !c.holdings[t.id].industry) continue;
          const mw = c.holdings[t.id].industry * A.mw;
          if (this.locked(c, t.id, 'industry')) { const on = c.assign[t.id].industry === 'winter'; groups[t.id] = { mw, winter: on, frac: on ? Math.min(1, Math.max(0, cap - used) / mw) : 0 }; if (on) used += mw; continue; }
          const e = this.estimateByProduct(t.id, 'industry', c); let alt = -cost;
          for (const p of D.PRODUCTS) if (p !== 'winter' && e[p] !== null && e[p]! > alt) alt = e[p]!;
          cands.push({ id: t.id, mw, gross: this.winterGross(c, z, mw) * c.ease.income, alt });
        }
        cands.sort((a, b) => b.gross - b.alt - (a.gross - a.alt));
        for (const g of cands) {
          const frac = Math.min(1, Math.max(0, cap - used) / g.mw); const on = g.gross * frac - cost > g.alt + 1;
          groups[g.id] = { mw: g.mw, winter: on, frac: on ? frac : 0 }; if (on) used += Math.min(g.mw, cap - used);
        }
        room[z] = Math.max(0, cap - used);
      }
    } finally { this.planning = false; }
    const plan = { groups, room }; this.planCache = { key, plan }; return plan;
  }
  /** Share of the tariff saving a group keeps while it holds MW in a local market: its calls land on the town's peak, which also trims its own. */
  localTariffKeep(c: Company): number { return this.has(c, 'optimizer') ? D.LOCAL_MARKET.tariffKeepOptimizer : D.LOCAL_MARKET.tariffKeep; }
  /** What one site earns beside its product, kr a year: loads sell balancing energy, more of it from cars that give power back, and grid-forming batteries steady the grid. */
  balancingSide(c: Company, asset: AssetType): number {
    if (asset === 'battery') return this.has(c, 'gridForming') ? D.MODULE_MW * D.STABILITY_KR : 0;
    const A = D.ASSETS[asset]; const part = (this.has(c, 'trading') ? D.BALANCING_SIDE : 0) + (asset === 'ev' && this.has(c, 'v2g') ? D.V2G_SIDE : 0);
    return A.mw * A.share * part * D.balancingKrPerMwYear(this.year);
  }
  /** How much better than by hand a company's batteries trade the daily price swings. */
  tradeFactor(c: Company): number { return (this.has(c, 'trading') ? D.TRADE.algoFactor : 1) * (this.has(c, 'agent') ? D.AGENT_TRADE : 1); }
  estimateByProduct(townId: string, asset: AssetType, c?: Company): Record<Product, number | null> {
    const t = this.town(townId); const A = D.ASSETS[asset]; const z = t.spec.zone;
    const cost = this.serviceCost(asset, c) + (asset === 'battery' ? D.BATTERY_UPKEEP * D.MODULE_MW : 0);
    const out = { tariff: null, winter: null, fast: null, local: null, conditional: null, trade: null } as Record<Product, number | null>;
    const tariff = A.tariffService ? A.mw * A.share * (A.peakFit ?? 1) * D.TARIFF_SAVING_KR_PER_MW_YEAR * this.gridValue(townId) : 0;
    const side = c && this.has(c, 'optimizer') ? 0.5 * tariff : 0;
    const trade = asset === 'battery' ? this.spreadLast[z] * 365 * D.TRADE.capture * D.MODULE_MW * (c ? this.tradeFactor(c) : 1) : 0;
    const balancing = asset === 'battery' ? D.MODULE_MW * D.balancingKrPerMwYear(this.year) : 0; const extra = c ? this.balancingSide(c, asset) : 0;
    if (this.canServe(c, asset, 'tariff')) out.tariff = tariff - cost;
    if (this.canServe(c, asset, 'winter')) {
      const W = D.WINTER_RESERVE;
      if (c && !c.bot && !this.planning) {
        // A person's groups are planned together: only as many megawatts as one company may win go to the reserve.
        const plan = this.winterPlan(c); const g = plan.groups[townId]; const mw = g ? g.mw : A.mw;
        const frac = g?.winter ? g.frac : Math.min(1, plan.room[z] / mw);
        out.winter = this.winterGross(c, z, mw) * frac - cost;
      } else {
        const offered = this.companies.reduce((n, o) => n + (this.active(o) ? this.winterMw(o, z) : 0), 0);
        // To win, a company must undercut the reserve plants, and nobody may hold more than maxShare of the need.
        const price = clamp(this.incumbentBid[z] - W.expectedDiscount, D.BID.min, D.BID.max); const own = c ? this.winterMw(c, z) : 0;
        out.winter = A.mw * A.share * W.krPerMwSeason * price * Math.min(1, W.mwBoughtByZone[z] / (offered + A.mw), (W.maxShare * W.mwBoughtByZone[z]) / (own + A.mw)) - cost;
      }
    }
    if (this.canServe(c, asset, 'fast')) {
      const rate = this.reformOpen('fast') ? (D.fastReserveBase(this.year) * fastSaturation(this.fastSupplyMw || D.backgroundFastSupply(this.year), D.FAST_RESERVE_NEED_MW, D.FAST_SATURATION_EXPONENT, this.year)) : 0;
      out.fast = A.mw * A.fastFactor * (A.winterOnly ? 0.5 : 1) * rate * A.share * (c && this.has(c, 'twoWay') ? D.TWO_WAY : 1) + side + (c && this.has(c, 'trading') ? D.TRADE.whileInFastShare * trade : 0) - cost;
    }
    if (this.canServe(c, asset, 'local')) {
      let kr = 0;
      if (t.marketOpen || t.announced) {
        const L = D.LOCAL_MARKET; const offered = this.companies.reduce((n, o) => n + (this.active(o) ? this.localCapacity(o, t).mw : 0), 0);
        kr = A.mw * A.share * L.krPerMwSeason * 0.85 * Math.min(1, t.needMw / (offered + A.mw));
      }
      out.local = kr + tariff * (c ? this.localTariffKeep(c) : D.LOCAL_MARKET.tariffKeep) - cost;
    }
    if (this.canServe(c, asset, 'conditional') && this.conditionalOffered(townId)) out.conditional = A.mw * A.share * D.CONDITIONAL.krPerMwYear + side - cost;
    if (this.canServe(c, asset, 'trade')) out.trade = trade + balancing - cost;
    if (extra) for (const p of D.PRODUCTS) { const v = out[p]; if (v !== null) out[p] = v + extra; }
    const k = c?.ease.income ?? 1; if (k !== 1) for (const p of D.PRODUCTS) { const v = out[p]; if (v !== null) out[p] = (v + cost) * k - cost; }
    return out;
  }
  /** Rough yearly income of one more site of this type here at today's prices in its best product, net of its running cost. */
  estimateYearly(townId: string, asset: AssetType, c?: Company): number {
    const e = this.estimateByProduct(townId, asset, c); let best = -Infinity;
    for (const p of D.PRODUCTS) { const v = e[p]; if (v !== null && v > best) best = v; }
    return best === -Infinity ? -this.serviceCost(asset, c) : best;
  }
  /** The product worth most for this group over the coming months: seasonal tenders only count in October, before they are held. */
  /** Where the autopilot would put a group today, and how much a year that move gains over the product it is planned for, kr per site
   * (seasonal products count only in October, when the winter and local tenders take offers). The advisor and Markets use this too,
   * so "money on the table" never disagrees with the autopilot. */
  placementNow(c: Company, townId: string, asset: AssetType): { best: Product; gain: number } {
    const best = this.bestProduct(c, townId, asset); const planned = c.assignNext[townId][asset] ?? c.assign[townId][asset];
    if (best === planned) return { best, gain: 0 };
    const e = this.estimateByProduct(townId, asset, c); const cost = this.serviceCost(asset, c) + (asset === 'battery' ? D.BATTERY_UPKEEP * D.MODULE_MW : 0);
    const val = (p: Product): number => { if (e[p] === null) return 0; let v = e[p]! + cost; if (p === 'winter' || p === 'local') { if (this.month !== 9) v = 0; } else if (this.month === 9) v *= 5 / 12; return v; };
    return { best, gain: Math.max(0, val(best) - val(planned)) };
  }
  bestProduct(c: Company, townId: string, asset: AssetType): Product {
    const e = this.estimateByProduct(townId, asset, c); let best: Product = c.assign[townId][asset]; let top = -Infinity;
    const cost = this.serviceCost(asset, c) + (asset === 'battery' ? D.BATTERY_UPKEEP * D.MODULE_MW : 0);
    for (const p of D.PRODUCTS) {
      if (e[p] === null) continue;
      let v = e[p]! + cost;
      if (p === 'winter' || p === 'local') { if (this.month !== 9) v = 0; }
      else if (this.month === 9) v *= 5 / 12;
      if (v > top + 1) { top = v; best = p; }
    }
    return best;
  }
  town(id: string): TownState { return this.towns.find((t) => t.spec.id === id)!; }
  /** What one MW in the frequency reserve earned over the last full year, kr. */
  lastFastKrPerMwYear(): number { return this.stats.length ? this.stats[this.stats.length - 1].fastKrPerMwYear : 0; }
  dateLabel(): string { return `${this.year}-${String(this.month + 1).padStart(2, '0')}`; }

  act(c: Company, a: Action): boolean {
    if (!this.active(c)) return false;
    if (a.type === 'setStaff') { c.staff = Math.max(D.FINANCE.founders, Math.round(a.staff)); return true; }
    if (a.type === 'hire') {
      const i = c.candidates.findIndex((x) => x.id === a.id); if (i < 0) return false;
      const { fee, ...m } = c.candidates[i];
      if (c.payFrozen || c.cash - fee < -this.creditLimit(c)) return false;
      this.pay(c, 'staff', -fee); c.candidates.splice(i, 1); c.team.push({ ...m, sinceHour: this.hour, askedHour: this.hour, hired: m.salary });
      this.say('company', loc`${this.memberName(m, true)} joins ${c.name}.`); return true;
    }
    if (a.type === 'dismiss') {
      const m = c.team.find((x) => x.id === a.id); if (!m) return false;
      const cost = (m.salary * c.wageFactor * D.TEAM.severanceMonths) / 12;
      if (c.cash - cost < -this.creditLimit(c)) return false;
      // Whatever a frozen payroll owes them is settled with the severance.
      if (c.payFrozen) { const owed = Math.min(c.backPay, (m.salary * c.wageFactor * c.frozenMonths) / 12); c.backPay -= owed; c.cash -= owed; this.book(c, 'staff', -owed); }
      this.pay(c, 'staff', -cost); c.team = c.team.filter((x) => x !== m); c.incidents = c.incidents.filter((i) => i.member !== m.id);
      this.say('company', loc`You let your ${this.memberName(m)} go, with ${D.TEAM.severanceMonths} months of pay.`); return true;
    }
    if (a.type === 'headhunt') {
      if (!D.ROLES[a.role] || c.payFrozen || c.cash - D.TEAM.headhuntFee < -this.creditLimit(c)) return false;
      this.pay(c, 'staff', -D.TEAM.headhuntFee); c.candidates = [this.candidate(a.role, 'junior'), this.candidate(a.role, 'senior'), this.candidate(a.role)];
      this.say('company', loc`A headhunter finds three candidates for ${D.ROLES[a.role].label.toLowerCase()}.`); return true;
    }
    if (a.type === 'freezePay') {
      if (a.on === c.payFrozen) return false;
      if (a.on) { if (c.cash >= 0) return false; c.payFrozen = true; c.frozenMonths = 0; this.say('company', loc('You stop paying salaries until the cash is back. The team is told it will be paid later.')); return true; }
      this.thaw(c, loc('You pay the team what it is owed')); return true;
    }
    if (a.type === 'assign') {
      if (!c.assign[a.town] || !this.canServe(c, a.asset, a.product) || this.locked(c, a.town, a.asset)) return false;
      if (a.product === 'conditional' && !this.conditionalOffered(a.town)) return false;
      c.assigned[a.town][a.asset] = true;
      // Nothing is operating in the group yet, so the change needs no notice period.
      if (!c.holdings[a.town][a.asset]) { c.assign[a.town][a.asset] = a.product; delete c.assignNext[a.town][a.asset]; }
      else if (c.assign[a.town][a.asset] === a.product) delete c.assignNext[a.town][a.asset];
      else c.assignNext[a.town][a.asset] = a.product;
      return true;
    }
    if (a.type === 'bid') {
      if (!Number.isFinite(a.level)) return false;
      const level = clamp(a.level, D.BID.min, D.BID.max);
      if (a.market === 'winter') { if (a.key !== 'FM3' && a.key !== 'FM4') return false; c.bids.winter[a.key] = level; return true; }
      if (!(a.key in c.bids.local)) return false;
      c.bids.local[a.key] = level; return true;
    }
    if (a.type === 'negotiate') {
      const i = c.negotiations.findIndex((n) => n.id === a.id); if (i < 0) return false;
      const n = c.negotiations[i]; const name = this.town(n.town).spec.name; const label = this.short(n.asset);
      if (a.choice === 'bonus') {
        const cost = n.keep ?? D.RETENTION.bonusShare * D.ASSETS[n.asset].recruitCost;
        if (c.cash - cost < -this.creditLimit(c)) return false;
        c.cash -= cost; this.book(c, 'recruit', -cost); c.negotiations.splice(i, 1);
        this.say('company', loc`The ${label} in ${name} stays with you after you matched the offer.`); return true;
      }
      c.negotiations.splice(i, 1);
      if (a.choice === 'talk' && this.rng.chance(Math.min(0.95, (n.talk ?? D.RETENTION.talkChance[n.reason]) + this.salesOdds(c) + (this.loyal(c, n.town) ? D.MARKETING_EFFECT.loyalTalk : 0)))) { this.say('company', loc`You talked the ${label} in ${name} into staying.`); return true; }
      this.leave(c, n, a.choice === 'talk' ? loc('The talks failed.') : loc('You let them go.')); return true;
    }
    if (a.type === 'poach') {
      const from = this.companies.find((x) => x.id === a.from); const A = D.ASSETS[a.asset];
      if (!from || from === c || !this.active(from) || from.holdings[a.town][a.asset] <= 0) return false;
      if (c.recruitsThisMonth >= this.signCap(c)) return false;
      const cost = D.POACH.costShare * A.recruitCost * this.feeFactor(c);
      if (c.cash - cost < -this.creditLimit(c)) return false;
      c.recruitsThisMonth++;
      const name = this.town(a.town).spec.name; const label = D.inText(A.label.replace(/ \(.*/, ''));
      if (!this.rng.chance(Math.min(0.95, D.POACH.successChance + this.salesOdds(c)))) {
        const lost = cost * D.POACH.failLossShare; c.cash -= lost; this.book(c, 'recruit', -lost);
        this.say('company', loc`${from.name} matched your offer and keeps its ${label} in ${name}.`); return true;
      }
      c.cash -= cost; this.book(c, 'recruit', -cost); from.holdings[a.town][a.asset]--; c.stats.customersWon++;
      c.pipeline.push({ town: a.town, asset: a.asset, count: 1, startHour: this.hour, readyHour: this.hour + D.POACH.switchMonths * 730, retested: true });
      this.say('company', loc`${c.name} wins ${/^[aeiou]/i.test(label) ? 'an' : 'a'} ${label} in ${name} from ${from.name}. The switch takes ${D.POACH.switchMonths} month.`); return true;
    }
    if (a.type === 'hydro') {
      if (c.bot) return false; const H = D.HYDRO; const t = this.hydroTies(c);
      if (a.kind === 'lunch') { if (t.lunchHour > this.hour || c.cash - H.lunch.cost < -this.creditLimit(c)) return false; this.pay(c, 'marketing', -H.lunch.cost); t.goodwill = Math.min(100, t.goodwill + H.lunch.gain); t.lunchHour = this.hour + H.lunch.months * 730; return true; }
      if (a.kind === 'data') { if (t.dataHour > this.hour || !this.has(c, 'metering')) return false; t.goodwill = Math.min(100, t.goodwill + H.data.gain); t.dataHour = this.hour + H.data.months * 730; return true; }
      if (a.kind === 'battery') {
        const m = a.modules ?? 0; if (!D.BATTERY_SIZES.some((z) => z.modules === m) || this.damBlock(c, m)) return false;
        const cost = this.damPrice(m); c.cash -= cost; this.book(c, 'capex', -cost);
        const months = Math.max(H.dam.months, D.leadMonths('battery', this.year) - 5); (t.damOrders ??= []).push({ modules: m, readyHour: this.hour + months * 730 });
        this.say('company', loc`${c.name} orders a ${Number((m * D.MODULE_MW).toFixed(2))} MW battery for Fjällkraft's switchyard. No land to lease and no grid queue: connected in about ${months} months.`); return true;
      }
      if (a.kind === 'flood') {
        if (this.floodBlock(c)) return false; const F = H.flood.call; const pay = this.floodPay(c);
        this.pay(c, 'arbitrage', pay); t.goodwill = Math.min(100, t.goodwill + F.goodwill); t.floodYear = this.year;
        for (const k of ['freezer', 'heatpump', 'ev'] as const) c.fatigue[k] += F.fatigue;
        this.say('company', loc`${c.name} soaks up Fjällkraft's spill at night: freezers run cold, heat pumps fill their tanks and batteries charge. Fjällkraft pays ${this.kkr(pay)}.`); return true;
      }
      if (a.kind === 'dry') {
        if (this.dryBlock(c)) return false; const W = H.dry.call; const pay = this.dryPay(c);
        this.pay(c, 'arbitrage', pay); t.goodwill = Math.min(100, t.goodwill + W.goodwill); t.dryYear = this.dryKey();
        for (const k of SITE_ASSETS) c.fatigue[k] += W.fatigue;
        this.say('company', loc`${c.name} holds load back at the winter peaks so Fjällkraft can save water: furnaces wait, freezers coast and heat pumps pause. Fjällkraft pays ${this.kkr(pay)}.`); return true;
      }
      const price = this.hedgeOffer(c); const share = a.share ?? 0;
      if (price === undefined || !H.hedge.shares.includes(share)) return false;
      t.hedge = { year: this.year, share, price }; this.say('market', loc`${c.name} agrees a winter hedge with Fjällkraft: ${share === 1 ? 'all' : 'half'} of its winter reserve megawatts at ${Math.round(price * 100)}% of the ceiling, whatever the tender says.`); return true;
    }
    if (a.type === 'research') {
      const r = D.RESEARCH[a.id];
      const running = this.projects(c);
      if (!r || running.length >= this.researchSlots(c) || running.some((p) => p.id === a.id) || this.has(c, a.id) || this.year < r.availableFrom - this.researchEarly(c) || (r.requires ?? []).some((q) => !this.has(c, q))) return false;
      const cost = this.researchCostFor(c, a.id); const months = this.researchMonthsFor(c, a.id); if (D.tooLate(this.hour, months)) return false;
      if (c.cash - cost < -this.creditLimit(c)) return false;
      c.cash -= cost; this.book(c, 'research', -cost);
      const project: Project = { id: a.id, startHour: this.hour, readyHour: this.hour + Math.round(months * 730), pace: this.researchPace(c, a.id) };
      if (c.research.active) c.research.also = project; else c.research.active = project;
      if (!c.bot) this.say('company', loc`${c.name} starts developing ${D.inText(r.name)}. It takes ${months} months.`);
      return true;
    }
    const cap = this.signCap(c);
    if (a.type === 'pitch') {
      if (!D.TOWNS.some((t) => t.id === a.town) || !(a.asset in D.ASSETS) || a.asset === ('battery' as string) || !['savings', 'comfort', 'green', 'certainty'].includes(a.angle)) return false;
      // No visitor named: the best sales person free goes, else a founder or the door-to-door team.
      const by = a.by ?? (this.visitors(c, a.town, a.asset)[0]?.id || 0);
      if (this.pitchBlock(c, a.town, a.asset, a.slot, by)) return false;
      const P = D.PITCH; const who = prospect(a.town, a.asset, a.slot); const key = `${a.town}:${a.asset}:${a.slot}`;
      const seller = this.visitor(c, by || undefined);
      const odds = this.pitchOdds(c, a.town, a.asset, a.slot, a.angle, seller?.id);
      const mem = ((c.prospects ??= {})[key] ??= { met: false, interest: P.startInterest }); mem.met = true; mem.angle = a.angle as Care;
      // The visit uses the sales person's own time, or else a door-to-door slot first and then the founders' time, whatever the answer.
      if (seller) { seller.used = (seller.used ?? 0) + 1; c.recruitsThisMonth++; } else if (this.doorsLeft(c, a.town) > 0) this.marketing(c, a.town).doorsLeft--; else c.recruitsThisMonth++;
      const sname = seller?.name?.split(' ')[0];
      const r = this.pitchRng.next(); const first = who.contact.split(' ')[0];
      if (r < odds) {
        const fee = this.signingFee(c, a.town, a.asset);
        c.cash -= fee; this.book(c, 'recruit', -fee); mem.last = 'yes'; mem.signedHour = this.hour; delete mem.coolUntil;
        this.reconcileSlots(this.town(a.town));
        c.pipeline.push({ town: a.town, asset: a.asset, count: 1, startHour: this.hour, readyHour: this.hour + this.leadMonthsFor(c, a.asset) * 730, slot: a.slot });
        this.town(a.town).slots![a.asset]![a.slot] = c.id;
        if (seller) seller.won = (seller.won ?? 0) + 1;
        this.say('company', loc`${who.name} signs with ${c.name}${sname ? loc`, closed by ${sname}` : ''}. ${first}: "Let's do it."`);
      } else if ((r - odds) / (1 - odds) < P.laterShare) {
        mem.last = 'later'; mem.interest = clamp(mem.interest + P.laterInterest, 0, 1); mem.coolUntil = this.nextMonthHour();
        this.say('company', loc`${who.name} is not ready yet. ${first}: "Come back next month and we can talk again."`);
      } else {
        mem.last = 'no'; mem.interest = clamp(mem.interest + P.noInterest, 0, 1); mem.coolUntil = this.hour + P.coolMonths * 730;
        // A no after the right pitch is bad luck, not a wrong guess: the words must say which, or the odds look like a lie.
        const why = a.angle === who.care ? loc('You are right about what matters to us, but the board is not ready.') : loc('That is not what matters to us.');
        this.say('company', loc`${who.name} turns you down. ${first}: "${why}" They will not see you for ${P.coolMonths} months.`);
      }
      return true;
    }
    if (a.type === 'recruit') {
      const spec = D.ASSETS[a.asset];
      const doors = this.doorsLeft(c, a.town);
      const n = Math.min(a.count, this.freeSites(a.town, a.asset), Math.max(0, cap - c.recruitsThisMonth) + doors);
      if (this.year < spec.firstYear || n <= 0) return false;
      const cost = n * spec.recruitCost * this.feeFactor(c) * this.techFees(c, a.asset) * (this.branded(c, a.town) ? D.MARKETING_EFFECT.brandFees : 1) * (this.grid.signingShare?.(this, a.town) ?? 1);
      if (c.cash - cost < -this.creditLimit(c)) return false;
      // A door-to-door campaign's signings are used first, so the team keeps its own for other towns.
      const fromDoors = Math.min(n, doors); if (fromDoors) this.marketing(c, a.town).doorsLeft -= fromDoors;
      c.cash -= cost; this.book(c, 'recruit', -cost); c.recruitsThisMonth += n - fromDoors;
      c.pipeline.push({ town: a.town, asset: a.asset, count: n, startHour: this.hour, readyHour: this.hour + this.leadMonthsFor(c, a.asset) * 730 }); return true;
    }
    if (a.type === 'release') {
      const spec = D.ASSETS[a.asset]; const h = c.holdings[a.town];
      let left = Math.max(0, Math.floor(a.count)); let n = 0;
      const fromHoldings = Math.min(left, h[a.asset]); h[a.asset] -= fromHoldings; left -= fromHoldings; n += fromHoldings;
      for (let i = c.pipeline.length - 1; i >= 0 && left > 0; i--) {
        const p = c.pipeline[i]; if (p.town !== a.town || p.asset !== a.asset) continue;
        const k = Math.min(left, p.count); p.count -= k; left -= k; n += k;
        if (p.count <= 0) c.pipeline.splice(i, 1);
      }
      if (n <= 0) return false;
      const fee = n * spec.recruitCost * D.RELEASE_FEE_SHARE;
      c.cash -= fee; this.book(c, 'recruit', -fee);
      this.say('company', loc`${c.name} ends ${n === 1 ? loc('a contract') : loc`${n} contracts`} (${D.inText(spec.label.replace(/ \(.*/, ''))}) in ${this.town(a.town).spec.name}.`);
      return true;
    }
    if (a.type === 'respond') return this.respond(c, a.id, a.choice, a.score);
    if (a.type === 'takeover') {
      const target = this.companies.find((x) => x.id === a.target);
      if (!target || target === c || !this.active(target)) return false;
      const hostile = !this.distressed(target); const price = this.takeoverPrice(target);
      // The buyer pays the owners, and gets the cash in the till or takes on the debt.
      if (c.cash - price + target.cash < -this.creditLimit(c)) return false;
      c.cash += target.cash - price; this.book(c, 'capex', target.cash - price); target.cash = 0;
      const mw = this.totalMw(target);
      this.absorb(c, target); target.acquiredBy = c.name;
      if (!c.bot) { const T = D.TAKEOVER; for (let i = 0; i < T.staffOffered; i++) c.candidates.unshift({ ...this.candidate(), fee: 0, from: target.name, untilHour: this.hour + T.staffDays * 24 }); } c.stats.takeovers.push(target.name);
      this.say('company', loc`${c.name} ${hostile ? loc('wins a hostile bid for') : loc('buys the struggling')} ${target.name} for ${(price / 1e6).toFixed(1)} Mkr and takes over ${mw.toFixed(1)} MW.`);
      return true;
    }
    if (a.type === 'market') {
      if (!D.MARKETING[a.kind] || !D.TOWNS.some((t) => t.id === a.town) || this.marketingBlock(c, a.town, a.kind)) return false;
      const M = D.MARKETING[a.kind]; const cost = this.marketingCost(c, a.kind); const m = this.marketing(c, a.town); const E = D.MARKETING_EFFECT; const name = this.town(a.town).spec.name;
      c.cash -= cost; this.book(c, 'marketing', -cost); m.next[a.kind] = this.hour + M.cooldownMonths * 730;
      if (a.kind === 'doors') { m.doorsMonth = this.monthIndex; m.doorsLeft = E.doorsSigns; }
      if (a.kind === 'meeting') m.loyalUntil = this.hour + M.months * 730;
      if (a.kind === 'sponsor') m.brandUntil = this.hour + M.months * 730;
      if (a.kind === 'partner') c.ops.goodwill[a.town] = Math.min(1, (c.ops.goodwill[a.town] ?? 0) + E.partnerGoodwill);
      this.say('company', a.kind === 'doors' ? loc`Your people go door to door in ${name}: up to ${E.doorsSigns} more customers can sign there this month.`
        : a.kind === 'meeting' ? loc`The town meeting in ${name} fills the hall. Your customers there feel looked after for a year.`
          : a.kind === 'sponsor' ? loc`${c.name} now sponsors the club in ${name}. Signing customers there is cheaper for two years.`
            : loc`You and the grid company in ${name} publish a joint study. Its goodwill there is now ${Math.round((c.ops.goodwill[a.town] ?? 0) * 100)}%.`);
      return true;
    }
    if (a.type === 'lobby') {
      const R = D.REFORMS[a.reform]; const L = D.LOBBY; if (!R || this.reformOpen(a.reform)) return false;
      const cost = this.lobbyCost(c); if (c.cash - cost < -this.creditLimit(c)) return false;
      const base = R.baseYear * 12; const dir = a.direction === 'faster' ? -1 : 1; const before = this.reformMonth[a.reform];
      const want = Math.round(L.shiftMonths[0] + (L.shiftMonths[1] - L.shiftMonths[0]) * this.policyRng.next());
      const after = Math.max(this.monthIndex + 1, clamp(before + dir * want, base - L.maxShiftMonths, base + L.maxShiftMonths));
      c.cash -= cost; this.book(c, 'lobbying', -cost); c.lobbied++; this.reformMonth[a.reform] = after;
      const who = c.bot ? loc`${c.name} lobbies` : loc('You lobby');
      this.say('market', after === before ? loc`${who} for ${a.direction === 'faster' ? loc('an earlier') : loc('a later')} start of ${R.short}, but the ministry will not move the date any further.`
        : loc`${who} for ${a.direction === 'faster' ? loc('an earlier') : loc('a later')} start of ${R.short}. The ministry now expects it around ${this.expectedYear(a.reform)}.`);
      return true;
    }
    if (a.type === 'autoAssign') { if (!this.has(c, 'optimizer')) return false; c.autoAssign = a.on; if (a.on) this.autopilot(c); return true; }
    if (a.type === 'sellBattery') {
      const n = Math.min(Math.max(0, Math.floor(a.count)), c.holdings[a.town].battery);
      if (n <= 0) return false;
      const income = n * D.MODULE_MW * D.batteryResale(this.year);
      c.holdings[a.town].battery -= n; c.cash += income; this.book(c, 'capex', income);
      // A person chooses which plot to clear; otherwise the dearest lease goes first.
      if (!c.bot) { const arr = c.plots?.[a.town]; if (arr && a.plot !== undefined && arr[a.plot] !== undefined) arr[a.plot] -= Math.min(n, arr[a.plot]); this.plotCounts(c, a.town); }
      this.say('company', loc`${c.name} sells ${mwText(n)} of grid battery in ${this.town(a.town).spec.name}.`);
      return true;
    }
    if (this.year < D.ASSETS.battery.firstYear || a.count <= 0) return false;
    const plot = !c.bot && a.plot !== undefined && D.PLOTS[a.plot] ? a.plot : undefined;
    if (plot !== undefined && this.plotCounts(c, a.town)[plot] + a.count > D.PLOTS[plot].cap * D.MODULES_PER_MW) return false;
    const cost = D.batteryOrderCost(this.year, a.count) + (plot !== undefined ? a.count * D.MODULE_MW * D.PLOTS[plot].cable : 0);
    if (c.cash - cost < -this.creditLimit(c)) return false;
    c.cash -= cost; this.book(c, 'capex', -cost);
    const months = plot !== undefined ? this.plotMonths(c, a.town, plot) : D.leadMonths('battery', this.year);
    if (plot !== undefined) { const arr = this.plotCounts(c, a.town); arr[plot] += a.count; }
    c.pipeline.push({ town: a.town, asset: 'battery', count: a.count, startHour: this.hour, readyHour: this.hour + months * 730 });
    this.say('company', loc`${c.name} orders a ${mwText(a.count)} grid battery for ${this.town(a.town).spec.name}. Delivery and grid connection take ${months} months.`);
    return true;
  }

  run(): this { while (!this.finished) this.step(); return this; }

  // ---------- one hour ----------
  step(): void {
    const hoy = this.hour % HOURS_PER_YEAR;
    this.year = D.START_YEAR + Math.floor(this.hour / HOURS_PER_YEAR);
    if (this.finished) return;
    this.dayOfYear = Math.floor(hoy / 24); this.hourOfDay = hoy % 24;
    this.month = MONTH_START.findLastIndex((s) => this.dayOfYear >= s);
    const dayOfMonth = this.dayOfYear - MONTH_START[this.month];
    if (this.hourOfDay === 0 && dayOfMonth === 0) this.monthStart();
    if (this.hourOfDay === 0) this.dayStart();

    this.weather();
    this.demandAndPrices();
    this.fastReserve();
    this.winterReserve();
    this.localMarkets();
    this.grid.hour?.(this);

    if (this.hourOfDay === 23) {
      this.dayEnd();
      if (dayOfMonth === MONTH_DAYS[this.month] - 1) { this.monthEnd(); if (this.month === 11) this.yearEnd(); }
    }
    this.hour++;
    // The hour after New Year's Eve already belongs to 1 January: without this it would read 31 December of the new year.
    if (this.hour % HOURS_PER_YEAR === 0) { this.year = D.START_YEAR + this.hour / HOURS_PER_YEAR; if (!this.finished) { this.month = 0; this.dayOfYear = 0; this.hourOfDay = 0; } }
  }

  // A ledger from a save made before a key existed lacks it: start that key at zero.
  private book(c: Company, key: LedgerKey, amount: number): void { const l = (c.ledger[this.year] ??= emptyLedger()); l[key] = (l[key] ?? 0) + amount; }
  private pay(c: Company, key: LedgerKey, amount: number): void { if (amount > 0 && c.ease.income !== 1 && INCOME_KEYS.has(key)) amount *= c.ease.income; if (amount > 0 && key === 'tariff' && c.founder) amount *= 1 + (D.PERKS[c.founder.perk].tariff ?? 0); if (amount > 0 && (!c.bot || c.team.length || c.techLeader) && (key === 'winter' || key === 'fast' || key === 'local' || key === 'arbitrage')) amount *= 1 + this.marketBonus(c); c.cash += amount; this.book(c, key, amount); if (key === 'winter' || key === 'local') c.seasonIncome[key] += amount; }
  private attr(c: Company, townId: string, asset: AssetType, amount: number): void { c.perf[townId][asset].thisYear += amount; }
  private reliability(c: Company, asset: AssetType): number {
    const base = D.ASSETS[asset].reliability[this.has(c, 'metering') ? 1 : 0];
    const missing = Math.max(0, this.staffRequired(c) - this.opsCap(c));
    return clamp(base * (1 - 0.1 * missing), 0, 1);
  }
  /** Share of a called MW that fails to show up this time. Mean is (1 - reliability), halved with forecasting. */
  private shortfall(c: Company, asset: AssetType): number { return clamp((1 - this.reliability(c, asset)) * this.rng.next() * 2 * (this.has(c, 'forecasting') ? 0.5 : 1) * this.opsMiss(c), 0, 1); }
  /** Standby crews cut missed deliveries; asking customers for extra pays more per activation and tires them faster. */
  private opsMiss(c: Company): number { return this.hour < c.ops.readyUntil ? D.OPS.cold.readyShortfall : 1; }
  private opsBonus(c: Company): number { return this.hour < c.ops.pushUntil ? 1 + D.OPS.cold.pushBonus : 1; }
  private opsFatigue(c: Company): number { return this.hour < c.ops.pushUntil ? D.OPS.cold.pushFatigue : 1; }


  // ---------- operations: events that ask the person running a company for a decision ----------
  private incidentSeq = 0;
  private short(a: AssetType, n = 1): string { const l = D.inText(D.ASSETS[a].label.replace(/ \(.*/, '')); if (n !== 1 && LANG === 'sv') return PLURAL_SV[a]; return n === 1 || l.endsWith('s') ? l : l.endsWith('y') ? l.slice(0, -1) + 'ies' : l + 's'; }
  private kkr(n: number): string { return Math.abs(n) >= 999_500 ? loc`${(n / 1e6).toFixed(1)} Mkr` : loc`${Math.round(n / 1000)} kkr`; }
  /** Opens an incident of one kind if the situation allows it. Public so tests and scripts can stage one. */
  raise(c: Company, kind: Exclude<IncidentKind, 'venture'>, townId?: string, variant?: string): Incident | undefined {
    const O = D.OPS; const base = { id: ++this.incidentSeq, kind, startHour: this.hour, deadlineHour: this.hour + O.deadlineHours }; this.easeNow = c.ease.events;
    let inc: Incident | undefined;
    if (kind === 'cold') {
      const sites = this.sites(c); if (sites < 1) return undefined;
      // Only worth a decision when the company has something that will be called in the cold.
      if (!townId && !ZONES.some((z) => (this.winterAlloc[z][c.id] ?? 0) > 0) && !this.towns.some((t) => t.marketOpen && (t.alloc[c.id] ?? 0) > 0)) return undefined;
      const cost = this.headcount(c) * O.cold.readyCostPerStaff + sites * O.cold.readyCostPerSite;
      inc = { ...base, who: { icon: 'temp', label: loc('The weather service') }, quote: loc('Twenty-five below by Thursday, and it stays for a week.'), title: loc('Cold snap on the way'), text: loc`The forecast shows about ${O.cold.days} days of hard cold. Transformers will run hot and the winter reserve is likely to be called. How should the company meet it?`, options: [
        { key: 'normal', label: loc('Run as usual'), detail: loc('No extra cost. Deliveries miss as often as on any other day.') },
        { key: 'ready', label: loc('Put the team on standby'), detail: loc`Staff phone every site ahead of each call. Missed deliveries fall by ${Math.round((1 - O.cold.readyShortfall) * 100)}% for ${O.cold.days} days.`, cost },
        { key: 'push', label: loc('Ask customers for extra'), detail: loc`Each activation pays ${Math.round(O.cold.pushBonus * 100)}% more for ${O.cold.days} days, but customers tire ${O.cold.pushFatigue} times as fast and rivals will notice.` } ] };
    } else if (kind === 'fault') {
      const groups = D.TOWNS.flatMap((t) => D.ASSET_TYPES.filter((a) => c.holdings[t.id][a] > 0 && (!townId || t.id === townId)).map((a) => ({ t, a })));
      if (!groups.length) return undefined;
      // Bigger groups have more equipment to break.
      const w = groups.map((x) => c.holdings[x.t.id][x.a] * D.ASSETS[x.a].mw); let r = this.rng.next() * w.reduce((m, n) => m + n, 0); let gi = 0; while (gi < groups.length - 1 && r > w[gi]) r -= w[gi++];
      const g = groups[gi]; const have = c.holdings[g.t.id][g.a];
      const specs = D.FAULTS.filter((f) => f.assets.includes(g.a) && this.year >= (f.fromYear ?? 0));
      const F = specs.find((f) => f.key === variant) ?? specs[Math.floor(this.rng.next() * specs.length) % specs.length];
      const count = F.hit === 'one' ? (g.a === 'battery' ? Math.min(have, D.MODULES_PER_MW) : 1) : F.hit === 'half' ? Math.ceil(have / 2) : have;
      // The quick fix is priced against what is at stake: sometimes it is worth it, sometimes waiting is cheaper.
      const loss = (Math.max(0, this.estimateYearly(g.t.id, g.a, c)) * count * F.waitDays) / 365; const [lo, hi] = O.fault.fixShareOfLoss;
      const cost = Math.round((Math.max(F.cost * Math.sqrt(count), loss * (lo + (hi - lo) * this.rng.next())) * c.ease.events) / 1000) * 1000;
      // The sites go out of service at once; the decision is how fast they come back.
      c.holdings[g.t.id][g.a] -= count;
      c.pipeline.push({ town: g.t.id, asset: g.a, count, startHour: this.hour, readyHour: this.hour + F.waitDays * 24, repair: true });
      const what = count === 1 ? (have === 1 ? loc`your ${this.short(g.a)}` : loc`one of your ${have} ${this.short(g.a, 2)}`) : count === have ? loc`your ${count} ${this.short(g.a, 2)}` : loc`${count} of your ${have} ${this.short(g.a, 2)}`;
      const fill = (x: string) => { const y = x.replace('. {what}', `. ${cap(what)}`).replace('{what}', what).replace('{are}', count === 1 ? 'is' : 'are').replace(/\{town\}/g, g.t.name).replace('{mw}', show(Math.round(count * D.ASSETS[g.a].mw * 10) / 10)); return cap(y); };
      const third = F.third && (!F.third.needs || this.has(c, F.third.needs)) ? F.third : undefined;
      const crew = this.hasRole(c, 'operator'); const crewCost = Math.round((cost * D.TEAM.ownCrew.costShare) / 1000) * 1000; const crewDays = F.fixDays + D.TEAM.ownCrew.extraDays;
      const quotes = [loc('It went quiet twenty minutes ago. Nobody on site picks up.'), loc('We caught it on the morning check. It is not going to fix itself.'), loc('The customer called us before we called them. Not a good look.')];
      inc = { ...base, town: g.t.id, asset: g.a, count, fault: F.key, who: { icon: 'wrench', label: loc('Your duty engineer') }, quote: quotes[base.id % quotes.length], title: fill(F.title), text: fill(F.text), options: [
        { key: 'wait', label: F.waitLabel, detail: loc`Nothing to pay, but about ${this.kkr(loss)} of income is lost. Back in about ${F.waitDays} days.` },
        { key: 'fix', label: F.fixLabel, detail: loc`Back in ${F.fixDays} ${F.fixDays === 1 ? 'day' : 'days'}.`, cost },
        ...(third ? [{ key: 'try', label: third.label, odds: Math.round(third.chance * 100), detail: loc`${third.detail} ${third.okDays ? loc`If it works they are back in ${third.okDays} days` : loc('If it works they are back at once')}; otherwise back in ${third.failDays} days.` }] : []),
        ...(crew && crewDays < F.waitDays ? [{ key: 'crew', label: loc('Send your own engineer'), needs: 'operator' as D.Role, detail: loc`Your operations engineer drives out with spare parts. Back in ${crewDays} days.`, cost: crewCost }] : []) ] };
    } else if (kind === 'raise') {
      inc = this.raiseAsk(c, base, variant); if (!inc) return undefined;
    } else if (kind === 'dilemma' || kind === 'chance') {
      // Every dilemma strikes something the company actually holds: its largest group of a fitting type, or the company as a whole.
      // An opening that brings new customers needs a group with unsigned neighbours.
      const room = (t: string, a: AssetType) => kind !== 'chance' || (a !== 'battery' && this.freeSites(t, a) > 0);
      const largest = (types: AssetType[]) => D.TOWNS.flatMap((t) => types.filter((a) => c.holdings[t.id][a] > 0 && (!townId || t.id === townId) && room(t.id, a)).map((a) => ({ t, a, mw: c.holdings[t.id][a] * D.ASSETS[a].mw }))).sort((x, y) => y.mw - x.mw)[0];
      const rivalCo = this.companies.find((x) => x !== c && this.active(x));
      const fits = (kind === 'chance' ? D.OPPORTUNITIES : D.DILEMMAS).filter((d) => (!variant || d.key === variant) && (d.target === 'company' ? this.sites(c) > 0 : !!largest(d.target)) && (d.key !== 'talent' || !!rivalCo));
      if (!fits.length) return undefined;
      const S0 = fits[Math.floor((kind === 'chance' ? this.peopleRng : this.rng).next() * fits.length) % fits.length]; const soft = S0.key === 'audit' && this.has(c, 'forecasting'); const S = soft ? softAudit(S0) : S0; const g = S.target === 'company' ? undefined : largest(S.target);
      const scale = this.monthlyIncome(c); const have = g ? c.holdings[g.t.id][g.a] : this.sites(c);
      const rival = rivalCo?.name ?? loc('A rival'); const boost = S.helper && this.hasRole(c, S.helper.role) ? S.helper.p : 0;
      const what = g ? (have === 1 ? loc`your ${this.short(g.a)}` : loc`your ${have} ${this.short(g.a, 2)}`) : loc('your portfolio');
      const fill = (x: string) => { const y = x.replace(loc('One of {what}'), have === 1 ? cap(what) : loc`One of ${what}`).replace('{what}', what).replace(/\{town\}/g, g?.t.name ?? '').replace('{rival}', rival); return cap(y); };
      const plain = (x: string) => x.replace(/\{town\}/g, g?.t.name ?? '').replace('{rival}', rival);
      inc = { ...base, town: g?.t.id, asset: g?.a, count: have, dilemma: S.key, scale, ...(soft ? { soft } : {}), ...(boost ? { boost } : {}), tone: kind === 'chance' ? 'chance' : 'threat', ...(S.who ? { who: { icon: S.who.icon, label: plain(S.who.label) } } : {}), ...(S.quote ? { quote: plain(S.quote) } : {}),
        title: fill(S.title), text: fill(S.text) + (soft ? loc(' Your agreed baselines back most of your figures.') : ''), options: S.options.map((o) => {
        const cost = this.effectCost(o.effect, scale); const ch = o.effect.chance;
        return { key: o.key, label: o.label, detail: `${o.lead} ${this.describe(o.effect, scale, g?.a, have, false, boost) || (cost ? '' : loc('Nothing changes.'))}`.trim(), ...(cost ? { cost } : {}), ...(ch ? { odds: Math.round(Math.min(0.95, ch.p + boost) * 100), ...(boost ? { needs: S.helper!.role } : {}) } : {}) };
      }) };
    } else {
      const R = O.request;
      const cands = this.towns.filter((t) => (!townId || t.spec.id === townId) && (townId || t.prevDayMax > R.loadingAbove) && !(t.marketOpen && (t.alloc[c.id] ?? 0) > 0))
        .map((t) => ({ t, mw: D.ASSET_TYPES.reduce((n, a) => n + c.holdings[t.spec.id][a] * D.ASSETS[a].mw, 0) })).filter((x) => x.mw >= 0.3).sort((x, y) => y.t.prevDayMax - x.t.prevDayMax);
      if (!cands.length) return undefined;
      const { t, mw: have } = cands[0]; const mw = Math.round(Math.min(have, Math.max(0.5, (t.prevDayMax - R.loadingAbove + 0.04) * t.limitMw)) * 10) / 10;
      const pay = Math.round((mw * R.hours * R.krPerMwh * (t.spec.hotspot ? 1.5 : 1)) / 1000) * 1000;
      const boost = this.hasRole(c, 'analyst') ? D.TEAM.counterBoost : 0;
      inc = { ...base, town: t.spec.id, mw, pay, ...(boost ? { boost } : {}), tone: 'chance', who: { icon: 'bolt', label: loc`The grid planner in ${t.spec.name}` }, quote: loc('We are out of margin this week. I would rather pay you than rent a diesel set.'), title: loc`Urgent request from the grid company in ${t.spec.name}`, text: loc`The transformer in ${t.spec.name} reached ${Math.round(t.prevDayMax * 100)}% yesterday and no flexibility is contracted there. The grid company asks you for ${mw} MW over the evening peaks this week, outside any tender, for ${this.kkr(pay)}.`, options: [
        { key: 'decline', label: loc('Decline'), detail: loc('Nothing changes.') },
        { key: 'accept', label: loc`Accept ${this.kkr(pay)}`, detail: loc`Paid at once. Your customers there are called about ${R.fatigueHours} extra hours this month, and the grid company remembers: peak-shaving income in ${t.spec.name} rises while its goodwill lasts.` },
        { key: 'counter', label: loc`Ask for ${this.kkr(pay * R.counterFactor)}`, odds: Math.round((R.counterChance + boost) * 100), ...(boost ? { needs: 'analyst' as D.Role } : {}), detail: loc`${boost ? loc('Your market expert knows what a diesel set costs them. ') : ''}If they refuse, they solve it another way and think less of you.` } ] };
    }
    inc.tone ??= kind === 'raise' ? 'people' : 'threat';
    { const safe = inc.dilemma ? [...D.DILEMMAS, ...D.OPPORTUNITIES].find((d) => d.key === inc!.dilemma)?.safe : undefined; (inc.options.find((o) => o.key === safe && !o.cost) ?? inc.options[0]).fallback = true; }
    c.incidents.push(inc); c.ops.last[kind] = this.hour; c.stats.incidents++;
    this.say('ops', `${inc.title}. ${inc.text}`);
    return inc;
  }
  /** An employee asks for more money. */
  private raiseAsk(c: Company, base: { id: number; kind: IncidentKind; startHour: number; deadlineHour: number }, memberId?: string): Incident | undefined {
    const R = D.TEAM.raise;
    const room = (m: D.Member) => m.salary < (m.hired ?? m.salary) * (1 + R.raiseCap) - 1;
    const pool = memberId ? c.team.filter((m) => String(m.id) === memberId && room(m)) : c.team.filter((m) => room(m) && this.hour - m.askedHour > (m.askedHour === m.sinceHour ? R.afterDays : R.againDays) * 24);
    if (!pool.length) return undefined;
    const w = pool.map((m) => D.TRAITS[m.trait].asks); let r = this.peopleRng.next() * w.reduce((a, b) => a + b, 0); let i = 0; while (i < pool.length - 1 && r > w[i]) r -= w[i++];
    const m = pool[i]; const S = D.ROLES[m.role]; const more = Math.round((m.salary * R.raiseShare) / 10_000) * 10_000; const bonus = Math.round((m.salary * c.wageFactor * R.bonusMonths) / 12 / 1000) * 1000;
    const quit = Math.min(0.9, R.quitIfRefused * D.TRAITS[m.trait].quit * (m.sour ? 1.5 : 1)); const years = Math.max(1, Math.round((this.hour - m.sinceHour) / HOURS_PER_YEAR));
    const quotes: Record<D.Role, string> = { operator: loc('I am on call every other weekend and the portfolio has doubled. The pay has not.'), sales: loc('Look at what I signed this year. I know what other firms would pay for that.'), analyst: loc('My bids earned you more than my salary last winter. I would like to see some of it.'), bizdev: loc('The grid companies pick up when I call. That took years, and it is worth something.'), researcher: loc('Every project I run comes in early and under budget. Somebody should notice.') };
    return { ...base, member: m.id, tone: 'people', who: { icon: S.icon, label: loc`Your ${this.memberName(m)}` }, quote: quotes[m.role], title: loc`Your ${S.label.toLowerCase()} asks for a raise`,
      text: loc`After ${years} ${years === 1 ? 'year' : 'years'} with you, your ${this.memberName(m)} (${this.kkr(m.salary)} a year, ${D.TRAITS[m.trait].label.toLowerCase()}) wants ${Math.round(R.raiseShare * 100)}% more.${c.payFrozen ? loc(' With salaries frozen, the timing could not be worse.') : ''}`, options: [
        { key: 'refuse', label: loc('Refuse'), odds: Math.round((1 - quit) * 100), detail: loc('If it goes badly they resign on the spot. If they stay, they stay unhappy and may still leave later.') },
        { key: 'grant', label: loc`Grant the raise`, detail: loc`Their salary rises by ${this.kkr(more)} a year, for good. They will not ask again for a couple of years.` },
        { key: 'bonus', label: loc('Pay a one-off bonus'), detail: loc('Two months of pay now and the salary stays where it is. They will be back with the same question sooner.'), cost: bonus } ] };
  }
  /** A rival offers to buy a company that is deep in credit: sell everything, sell the best town, or refuse. */
  private raiseBid(c: Company): Incident | undefined {
    const T = D.TAKEOVER; const rival = this.companies.filter((x) => x !== c && this.active(x) && x.cash > 0).sort((x, y) => y.cash - x.cash)[0];
    if (!rival) return undefined;
    const one = (a: AssetType) => (a === 'battery' ? D.batteryResale(this.year) * D.MODULE_MW : D.ASSETS[a].recruitCost * T.siteValueShare) * (T.bidValueShare / T.siteValueShare);
    const townValue = (id: string) => D.ASSET_TYPES.reduce((n, a) => n + c.holdings[id][a] * one(a), 0);
    const best = [...D.TOWNS].sort((x, y) => townValue(y.id) - townValue(x.id))[0]; const part = Math.round(townValue(best.id) / 10_000) * 10_000;
    const whole = Math.round(Math.min(rival.cash * 0.8, D.TOWNS.reduce((n, t) => n + townValue(t.id), 0) + T.baseValue * 0.5) / 10_000) * 10_000;
    const net = whole + c.cash;
    if (whole <= 0) return undefined;
    const inc: Incident = { id: ++this.incidentSeq, kind: 'bid', startHour: this.hour, deadlineHour: this.hour + D.OPS.deadlineHours, town: part > 0 ? best.id : undefined, pay: part, scale: whole,
      title: loc`${rival.name} bids for your company`, text: loc`You have used ${Math.round((-c.cash / this.creditLimit(c)) * 100)}% of your bank credit, and ${rival.name} smells blood. It offers ${this.kkr(whole)} for the whole company${part > 0 ? loc`, or ${this.kkr(part)} for your contracts and batteries in ${best.name} alone` : ''}. The bank will not wait for ever.`, options: [
        { key: 'refuse', label: loc('Refuse and fight on'), detail: loc('Nothing changes. If you stay over the credit limit the bank closes the company and you get nothing.') },
        ...(part > 0 ? [{ key: 'part', label: loc`Sell ${best.name} for ${this.kkr(part)}`, detail: loc`Everything you hold in ${best.name} goes to ${rival.name}. The cash buys time, but you lose that income and hand a rival a foothold.` }] : []),
        { key: 'sell', label: loc`Sell the company for ${this.kkr(whole)}`, detail: loc`The run ends here. After the bank is repaid you walk away with ${net >= 0 ? this.kkr(net) : 'nothing'}.` } ] };
    c.incidents.push(inc); c.ops.last.bid = this.hour; c.stats.incidents++;
    this.say('ops', `${inc.title}. ${inc.text}`);
    return inc;
  }
  /** A new site asks whether you will fit the meter and run the test yourselves. Holds the group until answered. */
  private raiseQual(c: Company, p: Pending): void {
    const Q = D.QUALJOB; const t = this.town(p.town).spec; const a = p.asset;
    const who = p.slot !== undefined && a !== 'battery' ? prospect(p.town, a as SiteAsset, p.slot) : undefined;
    const site = who?.name ?? (a === 'battery' ? loc`${t.name} grid battery` : loc`${p.count === 1 ? loc('the new') : loc`the ${p.count} new`} ${this.short(a, p.count)} in ${t.name}`); const at = who ? loc`${site} in ${t.name}` : cap(site); const is = p.count === 1 || who ? 'is' : 'are'; const its = is === 'is' ? 'its' : 'their';
    const contact = who?.contact.split(' ')[0] ?? (a === 'battery' ? loc('Your engineer') : loc('The site manager'));
    const save = Math.round((Q.save[a] * p.count * c.ease.fees) / 1000) * 1000;
    const game = a === 'industry' ? 'meter' : a === 'battery' ? 'battery' : a === 'ev' ? 'charger' : 'activation';
    const fail = Math.round(D.QUALIFY.failChance[this.year < 2017 ? 0 : 1] * (this.has(c, 'onboarding') ? 0.5 : 1) * 100);
    const deadlineHour = this.hour + D.OPS.deadlineHours;
    const T = {
      meter: { icon: 'wrench', quote: loc('The old meter came off this morning. Your installer or your own hands, it is up to you.'), title: loc`Meter to fit at ${site}`, text: loc`${at} ${is} ready for ${its} meter and prequalification test. Fit the meter yourselves and keep up to ${this.kkr(save)} of the fee.`, firm: loc('Book the meter installer'), diy: loc('Wire the meter yourselves') },
      activation: { icon: 'freezer', quote: loc('Riksnätet wants its activation test this week. Will you run it, or send the test firm?'), title: loc`Activation test at ${site}`, text: loc`${at} ${is} ready for ${its} prequalification test. Run the activation yourselves and keep up to ${this.kkr(save)} of the fee.`, firm: loc('Send the test firm'), diy: loc('Run the test yourselves') },
      battery: { icon: 'battery', quote: loc('Riksnätet sends its frequency test signal on Thursday. We can drive the battery through it ourselves, or pay the test firm.'), title: loc`Reserve test at ${site}`, text: loc`The ${mwText(p.count)} battery in ${t.name} is connected and needs its frequency reserve prequalification. Run the frequency test yourselves and keep up to ${this.kkr(save)} of the test firm's fee.`, firm: loc('Send the test firm'), diy: loc('Run the frequency test yourselves') },
      charger: { icon: 'ev', quote: loc('The test is set for the busiest morning of the week. Every vehicle still has to leave charged.'), title: loc`Activation test at ${site}`, text: loc`${at} ${is} ready for ${its} activation test. Throttle the chargers yourselves and keep up to ${this.kkr(save)} of the fee.`, firm: loc('Send the test firm'), diy: loc('Run the test yourselves') },
    }[game];
    const firmFail = a === 'battery' ? loc('The test firm knows these batteries: the test passes as usual.') : loc`The test goes as usual: about ${fail}% of tests fail and need a retest.`;
    const inc: Incident = { id: ++this.incidentSeq, kind: 'qual', startHour: this.hour, deadlineHour, town: p.town, asset: a, count: p.count, mw: D.ASSETS[a].mw * p.count, site, contact, game, signed: p.startHour, pay: save, tone: 'chance',
      who: { icon: T.icon, label: who ? `${who.contact}, ${who.role}` : a === 'battery' ? loc`Commissioning engineer, ${t.name}` : cap(site) },
      quote: T.quote, title: T.title, text: T.text,
      options: [
        { key: 'installer', label: T.firm, detail: loc`Already paid for${a === 'battery' ? loc(' with the battery') : loc(' in the signing fee')}. ${firmFail}`, fallback: true },
        { key: 'diy', label: T.diy, detail: loc`Keep ${this.kkr(save)} for a clean job, half for a fiddly one; a clean job passes for sure. Botch it and the test fails (retest ${D.QUALIFY.retestMonths} months).` } ] };
    p.qual = true; p.readyHour = deadlineHour + 24;
    c.incidents.push(inc); c.ops.last.qual = this.hour; c.stats.incidents++;
    this.say('ops', `${inc.title}. ${inc.text}`);
  }
  private respondQual(c: Company, inc: Incident, choice: string, score?: number): boolean {
    const Q = D.QUALJOB; c.incidents = c.incidents.filter((i) => i !== inc);
    const p = c.pipeline.find((q) => !q.repair && q.town === inc.town && q.asset === inc.asset && q.startHour === inc.signed); if (!p) return true;
    const site = inc.site ?? loc('the site'); p.readyHour = this.hour;
    if (choice !== 'diy') { this.say('ops', inc.game === 'meter' ? loc`The installer fits the meter at ${site}. The test is booked.` : loc`The test firm runs the ${inc.game === 'battery' ? 'reserve' : 'activation'} test at ${site}.`); return true; }
    const sc = clamp(score ?? 0, 0, 1); const save = Math.round((Q.save[inc.asset!] * (inc.count ?? 1) * c.ease.fees) / 1000) * 1000;
    if (sc >= Q.pass) {
      const kept = sc >= Q.clean ? save : Math.round(save / 2000) * 1000; c.cash += kept; this.book(c, 'recruit', kept); p.retested = true; this.outTone = 'good';
      this.say('ops', sc >= Q.clean ? loc`Clean job at ${site}: the test passes and you keep ${this.kkr(kept)} of the fee.` : loc`It took some fiddling at ${site}, but the test passes. You keep ${this.kkr(kept)} of the fee.`);
    } else {
      p.retested = true; p.readyHour = this.hour + D.QUALIFY.retestMonths * 730; this.outTone = 'bad';
      this.say('ops', loc`Botched at ${site}: the test fails. The retest takes ${D.QUALIFY.retestMonths} months and ${inc.game === 'meter' ? loc('the installer') : loc('the test firm')} comes after all.`);
    }
    return true;
  }
  private respondBid(c: Company, inc: Incident, choice: string): boolean {
    const rival = this.companies.filter((x) => x !== c && this.active(x)).sort((x, y) => y.cash - x.cash)[0];
    c.incidents = c.incidents.filter((i) => i !== inc);
    if (!rival || choice === 'refuse') { this.say('ops', loc('You refuse the bid and fight on.')); return true; }
    if (choice === 'part' && inc.town) {
      const t = inc.town; const kr = inc.pay ?? 0;
      for (const a of D.ASSET_TYPES) { const n = c.holdings[t][a]; if (!n) continue; if (!rival.holdings[t][a]) rival.assign[t][a] = c.assign[t][a]; rival.holdings[t][a] += n; c.holdings[t][a] = 0; }
      c.negotiations = c.negotiations.filter((n) => n.town !== t);
      c.cash += kr; this.book(c, 'capex', kr); rival.cash -= kr; this.book(rival, 'capex', -kr);
      this.say('loss', loc`You sell everything in ${this.town(t).spec.name} to ${rival.name} for ${this.kkr(kr)}.`);
      return true;
    }
    const kr = inc.scale ?? 0;
    c.cash += kr; this.book(c, 'capex', kr); rival.cash -= kr; this.book(rival, 'capex', -kr);
    this.absorb(rival, c); c.acquiredBy = rival.name; c.soldFor = kr; rival.stats.takeovers.push(c.name);
    this.say('company', loc`${rival.name} buys ${c.name} for ${this.kkr(kr)}.`);
    return true;
  }
  private outTone: D.Outcome['tone'] = 'plain';
  private respond(c: Company, id: number, choice: string, score?: number): boolean {
    const inc = c.incidents.find((i) => i.id === id); const opt = inc?.options.find((o) => o.key === choice); const n = this.events.length; this.outTone = 'plain';
    if (!inc || !opt || !this.respondTo(c, inc, opt, choice, score)) return false;
    c.outcome = { id: inc.id, title: inc.title, choice: opt.label, text: this.events.slice(n).map((e) => e.text).join(' '), tone: this.outTone, ...(inc.who ? { who: inc.who } : {}) };
    return true;
  }
  private respondTo(c: Company, inc: Incident, opt: D.IncidentOption, choice: string, score?: number): boolean {
    this.easeNow = c.ease.events;
    if (inc.kind === 'bid') return this.respondBid(c, inc, choice);
    if (inc.kind === 'qual') return this.respondQual(c, inc, choice, score);
    if (inc.kind === 'venture') return this.respondVenture(c, inc, choice);
    const O = D.OPS; const cost = opt.cost ?? 0;
    if (cost && c.cash - cost < -this.creditLimit(c)) return false;
    c.incidents = c.incidents.filter((i) => i !== inc);
    if (cost) this.pay(c, inc.kind === 'raise' ? 'staff' : 'upkeep', -cost);
    const name = inc.town ? this.town(inc.town).spec.name : '';
    if (inc.kind === 'cold') {
      if (choice === 'ready') { c.ops.readyUntil = this.hour + O.cold.days * 24; this.say('ops', loc`The team is on standby for ${O.cold.days} days (${this.kkr(cost)}).`); }
      else if (choice === 'push') { c.ops.pushUntil = this.hour + O.cold.days * 24; this.say('ops', loc`Customers are asked to give extra for ${O.cold.days} days. Activations pay more; watch for rival offers.`); }
      else this.say('ops', loc('The company meets the cold snap as usual.'));
    } else if (inc.kind === 'fault') {
      const p = c.pipeline.find((q) => q.repair && q.town === inc.town && q.asset === inc.asset && q.startHour === inc.startHour);
      const F = D.FAULTS.find((f) => f.key === inc.fault) ?? D.FAULTS[0]; const days = (n: number) => `${n} ${n === 1 ? loc('day') : loc('days')}`;
      if (p && choice === 'crew') { const d = F.fixDays + D.TEAM.ownCrew.extraDays; p.readyHour = this.hour + d * 24; this.outTone = 'good'; this.say('ops', loc`Your operations engineer goes to ${name} (${this.kkr(cost)}). Back in ${days(d)}.`); }
      else if (p && choice === 'fix') { p.readyHour = this.hour + F.fixDays * 24; this.say('ops', loc`${F.fixLabel} in ${name}: ${this.kkr(cost)}. Back in ${days(F.fixDays)}.`); }
      else if (p && choice === 'try' && F.third) {
        if (this.rng.chance(F.third.chance)) { p.readyHour = this.hour + Math.max(1, F.third.okDays * 24); this.outTone = 'good'; this.say('ops', loc`${F.third.label} in ${name}: it worked. ${F.third.okDays ? loc`Back in ${days(F.third.okDays)}.` : loc('Back in service within the hour.')}`); }
        else { p.readyHour = this.hour + F.third.failDays * 24; this.outTone = 'bad'; this.say('ops', loc`${F.third.label} in ${name}: it did not work. Back in ${days(F.third.failDays)}.`); }
      } else this.say('ops', loc`${F.waitLabel} in ${name}: back in about ${days(F.waitDays)}.`);
    } else if (inc.kind === 'raise') {
      const m = c.team.find((x) => x.id === inc.member); const R = D.TEAM.raise;
      if (!m) return true;
      const who = loc`Your ${this.memberName(m)}`;
      if (choice === 'grant') { const more = Math.round((m.salary * R.raiseShare) / 10_000) * 10_000; m.salary += more; m.sour = false; m.askedHour = this.hour; this.outTone = 'good'; this.say('ops', loc`${who} gets the raise and now earns ${this.kkr(m.salary)} a year.`); }
      else if (choice === 'bonus') { m.sour = false; m.askedHour = this.hour - (R.againDays - R.afterDays) * 24; this.outTone = 'good'; this.say('ops', loc`${who} takes the bonus of ${this.kkr(cost)} and goes back to work.`); }
      else if (this.peopleRng.chance(Math.min(0.9, R.quitIfRefused * D.TRAITS[m.trait].quit * (m.sour ? 1.5 : 1)))) { this.outTone = 'bad'; this.resign(c, m, loc('you refused the raise.')); }
      else { m.sour = true; m.askedHour = this.hour; this.say('ops', loc`${who} stays, but is not happy about it.`); }
    } else if (inc.kind === 'dilemma' || inc.kind === 'chance') {
      const S1 = [...D.DILEMMAS, ...D.OPPORTUNITIES].find((d) => d.key === inc.dilemma); const S = S1 && inc.soft ? softAudit(S1) : S1; const o = S?.options.find((x) => x.key === choice);
      const done = o ? this.applyEffect(c, o.effect, inc, true) : [];
      this.say('ops', `${opt.label}${cost ? ` (${this.kkr(cost)})` : ''}. ${done.join(' ') || o?.lead || ''}`.trim());
    } else {
      const R = O.request; const t = inc.town!; const pay = inc.pay ?? 0;
      const deliver = (kr: number): void => {
        this.outTone = 'good';
        this.pay(c, 'local', kr);
        const mwHere = D.ASSET_TYPES.reduce((n, a) => n + c.holdings[t][a] * D.ASSETS[a].mw, 0);
        for (const a of D.ASSET_TYPES) { const n = c.holdings[t][a]; if (!n) continue; if (mwHere) this.attr(c, t, a, (kr * n * D.ASSETS[a].mw) / mwHere); if (a !== 'battery') c.fatigue[a] += R.fatigueHours; }
        c.ops.goodwill[t] = Math.min(1, (c.ops.goodwill[t] ?? 0) + R.goodwill);
      };
      if (choice === 'accept') { deliver(pay); this.say('ops', loc`You help the grid company in ${name} for ${this.kkr(pay)}. Its goodwill there is now ${Math.round((c.ops.goodwill[t] ?? 0) * 100)}%.`); }
      else if (choice === 'counter') {
        if (this.rng.chance(R.counterChance + (inc.boost ?? 0))) { deliver(pay * R.counterFactor); this.say('ops', loc`The grid company in ${name} agrees to ${this.kkr(pay * R.counterFactor)}.`); }
        else { c.ops.goodwill[t] = Math.max(0, (c.ops.goodwill[t] ?? 0) - R.goodwillLossOnCounter); this.outTone = 'bad'; this.say('ops', loc`The grid company in ${name} turns down your price and rents a diesel generator.`); }
      } else this.say('ops', loc`You decline the request in ${name}.`);
    }
    return true;
  }
  /** Average gross income per month: last full year if there is one, otherwise this year so far. */
  monthlyIncome(c: Company): number {
    const gross = (l?: Ledger) => (l ? l.winter + l.tariff + l.fast + l.local + l.conditional + l.arbitrage + (l.ventures ?? 0) : 0);
    const last = c.ledger[this.year - 1]; if (last && gross(last) > 0) return Math.max(gross(last) / 12, gross(c.ledger[this.year]) / (this.month + 1));
    return gross(c.ledger[this.year]) / (this.month + 1);
  }
  /** The price of an effect that is paid up front (a gamble's price is only paid if it goes wrong). */
  private gain(e: Effect, scale: number): number { return Math.round(Math.max(e.gainFloor ?? 0, (e.gainMonths ?? 0) * scale) / 1000) * 1000; }
  private easeNow = 1;
  private effectCost(e: Effect, scale: number): number { return e.costMonths ? Math.round((Math.max(e.floor ?? 0, e.costMonths * scale) * this.easeNow) / 1000) * 1000 : 0; }
  /** Says in words what an effect does, for the option text. */
  private describe(e: Effect, scale: number, asset: AssetType | undefined, have: number, inGamble = false, boost = 0): string {
    const out: string[] = []; const sites = (n: number) => `${n} ${asset ? this.short(asset, n) : n === 1 ? loc('customer') : loc('customers')}`;
    if (inGamble && e.costMonths) out.push(loc`You pay ${this.kkr(this.effectCost(e, scale))}.`);
    if (e.loseSites) out.push(loc`You lose ${sites(Math.min(e.loseSites, Math.max(1, have)))} for good.`);
    if (e.outDays) { const n = e.outCount ?? Math.max(1, Math.round(have * (e.outShare ?? 1))); out.push(loc`${sites(Math.min(n, have))} earn${Math.min(n, have) === 1 ? 's' : ''} nothing for ${e.outDays} days.`); }
    if (e.allOutDays) out.push(loc`Every site and battery is out of service for ${e.allOutDays} days.`);
    if (e.staffLost) out.push(loc`You lose ${e.staffLost === 1 ? loc('an employee') : loc`${e.staffLost} employees`}.`);
    if (e.fatigue) out.push(loc('Customers are unsettled, so rivals will come calling.'));
    if (e.gainMonths) out.push(loc`You are paid ${this.kkr(this.gain(e, scale))}.`);
    if (e.gainSites) out.push(loc`${e.gainSites === 1 ? loc('One new customer signs') : e.gainSites + loc(' new customers sign')} with no signing fee.`);
    if (e.goodwill) out.push(e.goodwill > 0 ? loc('Grid companies think better of you, which lifts peak-shaving income for a few years.') : loc('Grid companies think less of you.'));
    if (e.hire) out.push(loc`A senior, loyal ${D.ROLES[e.hire].label.toLowerCase()} joins the team on a normal salary.`);
    if (e.chance) { out.push(loc`If it goes well: ${low(this.describe(e.chance.lucky, scale, asset, have, true)) || loc('nothing more happens.')} If not: ${low(this.describe(e.chance.unlucky, scale, asset, have, true)) || loc('nothing comes of it.')}`); }
    return out.join(' ');
  }
  /** Carries out an effect on the group an incident struck (or the whole company) and returns what happened, in words. */
  private applyEffect(c: Company, e: Effect, inc: Incident, paid = false): string[] {
    const out: string[] = []; const scale = inc.scale ?? 0;
    if (e.costMonths && !paid) { const kr = this.effectCost(e, scale); this.pay(c, 'penalties', -kr); out.push(loc`It costs ${this.kkr(kr)}.`); }
    // The struck group first; a company-wide blow falls on the largest groups.
    const groups = (): { town: string; asset: AssetType }[] => inc.town && inc.asset && c.holdings[inc.town][inc.asset] > 0 ? [{ town: inc.town, asset: inc.asset }]
      : D.TOWNS.flatMap((t) => D.ASSET_TYPES.filter((a) => a !== 'battery' && c.holdings[t.id][a] > 0).map((a) => ({ town: t.id, asset: a }))).sort((x, y) => c.holdings[y.town][y.asset] * D.ASSETS[y.asset].mw - c.holdings[x.town][x.asset] * D.ASSETS[x.asset].mw);
    const park = (town: string, asset: AssetType, n: number, days: number, quiet = false): void => { if (n <= 0) return; c.holdings[town][asset] -= n; c.pipeline.push({ town, asset, count: n, startHour: this.hour, readyHour: this.hour + days * 24, repair: true, ...(quiet ? { quiet } : {}) }); };
    if (e.loseSites) {
      let left = e.loseSites; let gone = 0; let mw = 0;
      for (const g of groups()) { const n = Math.min(left, c.holdings[g.town][g.asset]); c.holdings[g.town][g.asset] -= n; left -= n; gone += n; mw += n * D.ASSETS[g.asset].mw; if (left <= 0) break; }
      if (gone) out.push(loc`${gone === 1 ? loc('A customer leaves') : gone + loc(' customers leave')}: ${Math.round(mw * 10) / 10} MW lost.`);
    }
    if (e.outDays) { const g = groups()[0]; if (g) { const have = c.holdings[g.town][g.asset]; const n = Math.min(have, e.outCount ?? Math.max(1, Math.round(have * (e.outShare ?? 1)))); park(g.town, g.asset, n, e.outDays); out.push(loc`${n} ${this.short(g.asset, n)} in ${this.town(g.town).spec.name} out of service for ${e.outDays} days.`); } }
    if (e.allOutDays) { for (const t of D.TOWNS) for (const a of D.ASSET_TYPES) park(t.id, a, c.holdings[t.id][a], e.allOutDays, true); out.push(loc`The whole portfolio is out of service for ${e.allOutDays} days.`); }
    if (e.staffLost) { const m = c.team.find((x) => x.role === 'operator') ?? c.team[0]; if (m) c.team = c.team.filter((x) => x !== m); const alone = !m && c.staff <= D.FINANCE.founders; if (!m && !alone) c.staff = Math.max(D.FINANCE.founders, c.staff - e.staffLost); out.push(m ? loc`Your ${this.memberName(m)} leaves.` : alone ? loc('The two founders stay on.') : loc('An all-rounder leaves.')); }
    if (e.gainMonths) { const kr = this.gain(e, scale); this.pay(c, 'upkeep', kr); out.push(loc`You are paid ${this.kkr(kr)}.`); this.outTone = 'good'; }
    if (e.gainSites) {
      // The struck group if it has unsigned neighbours, otherwise the largest group that does.
      const all = [...groups(), ...D.TOWNS.flatMap((t) => D.ASSET_TYPES.filter((a) => c.holdings[t.id][a] > 0).map((a) => ({ town: t.id, asset: a }))).sort((x, y) => c.holdings[y.town][y.asset] * D.ASSETS[y.asset].mw - c.holdings[x.town][x.asset] * D.ASSETS[x.asset].mw)];
      const g = all.find((x) => x.asset !== 'battery' && this.freeSites(x.town, x.asset) > 0); const n = g && g.asset !== 'battery' ? Math.min(e.gainSites, this.freeSites(g.town, g.asset)) : 0;
      if (g && n > 0) { c.holdings[g.town][g.asset] += n; c.stats.customersWon += n; out.push(loc`${n} ${this.short(g.asset, n)} in ${this.town(g.town).spec.name} ${n === 1 ? 'signs' : 'sign'} with you.`); this.outTone = 'good'; }
      else out.push(loc('There was nobody left to sign.'));
    }
    if (e.goodwill) { for (const t of D.TOWNS) if (D.ASSET_TYPES.some((a) => c.holdings[t.id][a] > 0)) c.ops.goodwill[t.id] = clamp((c.ops.goodwill[t.id] ?? 0) + e.goodwill, 0, 1); out.push(e.goodwill > 0 ? loc('Your standing with the grid companies improves.') : loc('Your standing with the grid companies suffers.')); if (e.goodwill > 0) this.outTone = 'good'; }
    if (e.hire) { const m = this.join(c, e.hire, 'senior', 'loyal'); out.push(loc`${this.memberName(m, true)} joins the team at ${this.kkr(m.salary)} a year.`); this.outTone = 'good'; }
    if (e.fatigue) for (const a of D.ASSET_TYPES) if (a !== 'battery') c.fatigue[a] += e.fatigue;
    if (e.chance) { const lucky = this.rng.chance(Math.min(0.95, e.chance.p + (inc.boost ?? 0))); const more = this.applyEffect(c, lucky ? e.chance.lucky : e.chance.unlucky, inc); this.outTone = lucky ? 'good' : 'bad'; out.push(lucky ? (more.length ? loc`It went well. ${more.join(' ')}` : loc('It went well: nothing more came of it.')) : loc`It went badly. ${more.join(' ') || loc('Nothing came of it.')}`); }
    return out;
  }
  /** Once a day: overdue incidents take their cautious default, and new ones may arise for companies run by a person. */
  private operations(): void {
    const O = D.OPS; const day = 24;
    for (const c of this.companies) {
      if (c.bot || !this.active(c)) continue;
      // The default is the first option; if the company cannot pay for it, the first one that costs nothing up front.
      for (const inc of c.incidents.filter((i) => i.deadlineHour <= this.hour)) if (!this.respond(c, inc.id, (inc.options.find((o) => o.fallback) ?? inc.options[0]).key)) this.respond(c, inc.id, (inc.options.find((o) => !o.cost) ?? inc.options[0]).key);
      if (c.incidents.length || this.sites(c) < 1) continue;
      const since = (k: keyof Company["ops"]["last"]) => (this.hour - c.ops.last[k]) / day;
      if ((this.month >= 10 || this.month <= 2) && this.tempNoise < O.cold.noiseBelow && since('cold') > O.cold.cooldownDays) { this.raise(c, 'cold'); continue; }
      if (since('request') > O.request.cooldownDays && this.raise(c, 'request')) continue;
      if (this.sites(c) >= 2 && since('fault') > O.fault.cooldownDays && this.rng.chance(O.fault.chancePerDay)) { this.raise(c, 'fault'); continue; }
      if (this.sites(c) >= O.dilemma.minSites && since('dilemma') > O.dilemma.cooldownDays && this.rng.chance(O.dilemma.chancePerDay)) { this.raise(c, 'dilemma'); continue; }
      const T = D.TEAM;
      if (c.team.length && since('raise') > T.raise.cooldownDays && this.peopleRng.chance(T.raise.chancePerDay) && this.raise(c, 'raise')) continue;
      if (this.sites(c) >= T.chance.minSites && since('chance') > T.chance.cooldownDays && this.peopleRng.chance(T.chance.chancePerDay)) this.raise(c, 'chance');
    }
  }

  private monthStart(): void {
    for (const c of this.companies) {
      c.recruitsThisMonth = 0; for (const m of c.team) if (m.used) m.used = 0;
      if (!c.bot && this.active(c)) this.renewCandidates(c);
      for (const t of D.TOWNS) for (const a of D.ASSET_TYPES) {
        const next = c.assignNext[t.id][a]; if (!next) continue;
        delete c.assignNext[t.id][a];
        if (this.canServe(c, a, next) && !this.locked(c, t.id, a)) c.assign[t.id][a] = next;
      }
    }
    if (this.month === 2) { this.winterAlloc = { FM3: {}, FM4: {} }; this.winterPaid = { FM3: {}, FM4: {} }; }
    if (this.month === 3) for (const t of this.towns) { t.marketOpen = false; t.alloc = {}; t.paid = {}; }
    if (this.month === D.HYDRO.meltMonth) { this.planIncumbent(); const w = this.waterOf(this.year); this.say('world', loc`Spring melt: Fjällkraft's reservoir is ${w < 0.35 ? loc('low. A dry year: the water is worth holding back') : w > 0.75 ? loc('brimming. A wet year: there is water to spare') : loc('at a normal level')}.`); }
    for (const c of this.companies) if (c.hydro) c.hydro.goodwill = Math.max(0, c.hydro.goodwill - D.HYDRO.decay);
    this.hydroMonth();
    if (this.month === 10) { this.runWinterTender(); this.runLocalTenders(); }
    if (this.month === 9) this.announceLocalTenders();
    for (const id of D.REFORM_IDS) if (this.monthIndex === this.reformMonth[id]) { this.reformOpenedAt[id] = this.dateLabel(); this.say('market', D.REFORMS[id].opened); }
    if (this.month === 2) this.clawback('winter');
    if (this.month === 3) this.clawback('local');
    if (this.month === 0 && this.year > D.START_YEAR) this.reviewCredit();
    if (this.month === 0) for (const k of D.SITE_TYPES) if (D.ASSETS[k].firstYear === this.year && D.NEW_CUSTOMERS[k]) this.say('world', D.NEW_CUSTOMERS[k]!);
    if (this.month === 0) for (const id of D.RESEARCH_IDS) if (D.standardFrom(id) === this.year) this.say('world', loc`${D.RESEARCH[id].name} is now standard equipment: every company has it.`);
    if (this.month === 0) for (const t of this.towns) if (t.reinforceYear === this.year) { const f = this.grid.reinforceFactor?.(this, t) ?? D.DSO.reinforceFactor; t.limitMw *= f; t.reinforceYear = undefined; t.seasonMaxLoading = 0; this.say('grid', loc`The new transformer in ${t.spec.name} is energised. ${f > 1 ? loc`Capacity is up ${Math.round((f - 1) * 100)}%.` : loc('The old one goes for scrap.')}`); }
    this.grid.monthStart?.(this);
    this.bigGame();
    lateMonth(this, this.entrantPool, this.late, this.monthIndex, (text) => this.say('world', text));
    for (const c of this.companies) if (this.active(c) && c.bot) { for (const a of c.bot(this, c)) this.act(c, a); for (const a of this.grid.steer?.(this, c) ?? []) this.act(c, a); }
    for (const c of this.companies) if (this.active(c) && !c.bot) this.boardReview(c);
    for (const c of this.companies) if (this.active(c) && !c.bot && c.autoAssign && this.has(c, 'optimizer')) this.autopilot(c);
  }
  /** The late game around a hand-run company: the chase each January, the spring raid, and the big projects as they come up for sale. */
  private bigGame(): void {
    const me = this.companies[0]; if (me.bot || !this.active(me)) return;
    if (this.month === 0) for (const text of chaseJanuary(this, me, this.chase, (buyer, target) => { this.absorb(buyer, target); buyer.cash += target.cash; this.book(buyer, 'capex', target.cash); target.cash = 0; target.acquiredBy = buyer.name; buyer.stats.takeovers.push(target.name); })) this.say('company', text);
    if (this.month === CHASE.raid.month) this.raid(me);
    for (const S of VENTURES) {
      const wait = this.monthIndex - (S.year * 12 + S.month);
      // Never on top of another decision, and never long after its time (an older save does not get them all at once).
      if (wait < 0 || wait > 3 || this.venturesOffered.includes(S.id) || me.incidents.length) continue;
      this.venturesOffered.push(S.id); this.offerVenture(me, S.id);
    }
  }
  /** Puts a big project on the table. Public so tests and scripts can stage one. */
  offerVenture(c: Company, id: string): Incident {
    const inc = ventureCard(this, c, id, ++this.incidentSeq); c.incidents.push(inc);
    this.say('ops', `${inc.title}. ${inc.text}`); return inc;
  }
  private respondVenture(c: Company, inc: Incident, choice: string): boolean {
    const S = ventureSpec(inc.venture!); const bid = BIDS.find((b) => b.key === choice);
    if (bid && c.cash - S.price * bid.factor < -this.creditLimit(c)) return false;
    c.incidents = c.incidents.filter((i) => i !== inc);
    const r = auction(this, this.ventureRng, S.id, bid?.factor ?? 0); const winner = r.you ? c : r.winner;
    if (winner) {
      winner.cash -= r.price; this.book(winner, 'capex', -r.price); if (winner.bot) winner.creditLine = Math.max(winner.creditLine, this.ratedCredit(winner));
      (winner.ventures ??= []).push({ id: S.id, paid: r.price, boughtHour: this.hour, readyHour: this.hour + S.months * 730 });
    }
    const name = S.name.replace(/^A /, 'a ').replace(/^(?!a )./, (x) => x.toLowerCase());
    this.outTone = r.you ? 'good' : bid ? 'bad' : 'plain';
    this.say('ops', r.you ? loc`You win ${name} for ${this.kkr(r.price)}. It starts earning in about ${S.months} months.`
      : `${r.winner ? loc`${r.winner.name} takes ${name} for ${this.kkr(r.price)}, and earns from it from now on.` : loc`A pension fund takes ${name} for ${this.kkr(r.price)}. None of your rivals gets it.`}${bid ? loc(' You were outbid and pay nothing.') : ''}`);
    return true;
  }
  /** The leading rival courts several customers at once in the town that earns the player most. A town meeting beforehand keeps most of them loyal. */
  private raid(c: Company): void {
    const st = this.chase; const rival = this.companies.find((x) => x.id === st.leader); if (!rival || !this.active(rival)) return;
    const town = raidTown(this, c); if (!town) return; st.target = town; st.targetYear = this.year;
    const loyal = this.loyal(c, town); const want = raidSize(this, st); let n = 0;
    const best = D.SITE_TYPES.flatMap((a) => Array.from({ length: Math.max(0, c.holdings[town][a] - c.negotiations.filter((x) => x.town === town && x.asset === a).length) }, () => a)).sort((a, b) => this.estimateYearly(town, b, c) - this.estimateYearly(town, a, c));
    for (const asset of best) {
      if (n >= want) break; if (loyal && !this.ventureRng.chance(CHASE.raid.loyal)) { n += 1; continue; }
      n++; const H = D.HEAT;
      c.negotiations.push({ id: ++this.negotiationSeq, town, asset, rival: rival.id, reason: 'offer', calledHours: 0, deadlineHour: this.hour + D.RETENTION.noticeMonths * 730,
        keep: Math.round((D.RETENTION.bonusShare * D.ASSETS[asset].recruitCost * (1 + H.keepCost * this.heat(town))) / 1000) * 1000, talk: Math.max(0.05, D.RETENTION.talkChance.offer - H.talk * this.heat(town)) });
    }
    this.say('loss', loc`${rival.name} goes after your customers in ${this.town(town).spec.name}, the town that earns you most.${loyal ? loc(' Most of them remember your town meeting and stay out of it.') : loc(' A town meeting there before March would have kept most of them loyal.')}`);
  }
  private goalRng = new Rng(1013);
  /** Goals from the board, once a month: pays for goals met, notes the ones missed, and sets new ones. */
  private boardReview(c: Company): void {
    const { met, missed, added } = boardGoals(this, c, () => this.goalRng.next());
    for (const g of met) {
      c.cash += g.reward; this.book(c, 'grants', g.reward);
      if (g.perk) { const p = (c.perks ??= {}); p.signs = (p.signs ?? 0) + (g.perk.signs ?? 0); p.interest = (p.interest ?? 0) + (g.perk.interest ?? 0); p.fees = Math.min(0.3, (p.fees ?? 0) + (g.perk.fees ?? 0)); }
      this.say('company', loc`Goal reached: ${g.title}. The board pays a bonus of ${this.kkr(g.reward)}${g.perk ? loc` and grants ${perkText(g.perk)} from now on` : ''}.`);
    }
    if (met.length) c.outcome = { id: ++this.incidentSeq, title: met.length === 1 ? loc`Goal reached: ${met[0].title}` : loc`${met.length} goals reached`, choice: loc('From the board'),
      text: loc`${met.map((g) => `${g.title}: ${this.kkr(g.reward)}${g.perk ? loc`, and ${perkText(g.perk)} for good` : ''}.`).join(' ')} The board is pleased, and has set ${added.length === 1 ? loc('a new goal') : added.length ? loc('new goals') : loc('no new goal yet')}.`, tone: 'good' };
    for (const g of missed) this.say('company', loc`The board notes that "${g.title}" was not reached in time. It may come back later.`);
    for (const g of added) if (!met.length) this.say('company', loc`New goal from the board: ${g.title}, by ${g.deadline % 12 === 11 ? loc`the end of ${Math.floor(g.deadline / 12)}` : `${Math.floor(g.deadline / 12)}`}. Reward ${this.kkr(g.reward)}.`);
  }
  /** Market autopilot: plans a move for every free group to the product that looks best now. Like any change, it applies at the next month start. */
  private autopilot(c: Company, daily = false): void {
    const moved: string[] = [];
    for (const t of D.TOWNS) for (const a of D.ASSET_TYPES) {
      if (!c.holdings[t.id][a] || this.locked(c, t.id, a)) continue;
      const { best, gain } = this.placementNow(c, t.id, a); const planned = c.assignNext[t.id][a] ?? c.assign[t.id][a];
      // Each morning it ignores moves worth less than 2 kkr a year for the group, so close prices do not make it flip back and forth.
      if (daily && gain * c.holdings[t.id][a] < 2000) continue;
      if (best !== planned && this.act(c, { type: 'assign', town: t.id, asset: a, product: best })) moved.push(loc`${this.short(a, 2)} in ${t.name} to ${D.inText(D.PRODUCT_LABEL[best])}`);
    }
    if (moved.length) this.say('company', loc`Autopilot moves ${moved.length === 1 ? moved[0] : loc`${moved.length} groups: ` + moved.slice(0, 3).join('; ') + (moved.length > 3 ? loc('; and more') : '')}.`);
  }

  private negotiationSeq = 0;
  private leave(c: Company, n: Negotiation, why: string): void {
    if (c.holdings[n.town][n.asset] <= 0) return;
    c.holdings[n.town][n.asset]--; c.stats.customersLost++;
    const rival = this.companies.find((x) => x.id === n.rival); const A = D.ASSETS[n.asset];
    // The customer moves to the rival that made the offer, if it is still in business.
    if (rival && this.active(rival)) { rival.holdings[n.town][n.asset]++; rival.cash -= A.recruitCost; this.book(rival, 'recruit', -A.recruitCost); }
    this.say('loss', loc`Your ${D.inText(A.label.replace(/ \(.*/, ''))} in ${this.town(n.town).spec.name} moved to ${rival?.name ?? loc('a rival')}: ${A.mw} MW lost. ${why}`);
  }
  /** Customers whose notice has run out leave. */
  private notices(): void {
    for (const c of this.companies) {
      if (!c.negotiations.length) continue;
      const due = c.negotiations.filter((n) => n.deadlineHour <= this.hour);
      if (!due.length) continue;
      c.negotiations = c.negotiations.filter((n) => n.deadlineHour > this.hour);
      for (const n of due) this.leave(c, n, loc('You did not answer the offer in time.'));
    }
  }
  /** Moves signed sites and ordered batteries into operation once qualified, tested or connected. */
  private commission(): void {
    for (const c of this.companies) {
      for (const slot of ['active', 'also'] as const) {
      const r = c.research[slot];
      // Hiring or losing a research engineer or the row's leader mid-project changes the pace of the time that is left; the progress made so far stays.
      if (r && r.readyHour > this.hour) { const pace = this.researchPace(c, r.id), was = r.pace ?? 1;
        if (Math.abs(pace - was) > 1e-6) { const done = (this.hour - r.startHour) / Math.max(1, r.readyHour - r.startHour); const left = Math.max(1, Math.round((r.readyHour - this.hour) * (pace / was)));
          r.readyHour = this.hour + left; r.startHour = done < 1 ? Math.round(this.hour - (done * left) / (1 - done)) : this.hour; r.pace = pace; } }
      if (r && r.readyHour <= this.hour) { c.research.done.push(r.id); c.research[slot] = undefined; if (r.id === 'optimizer') c.autoAssign = true; if (!c.bot) this.say('company', loc`${D.RESEARCH[r.id].name} is ready. ${D.RESEARCH[r.id].effect}`);
        if (!c.bot && !c.techLeader && D.RESEARCH_IDS.filter((id) => this.has(c, id)).length >= D.RESEARCH_BONUS.hold) { const B = D.RESEARCH_BONUS; c.techLeader = this.year; c.cash += B.grant; this.book(c, 'research', B.grant); this.say('company', loc`${c.name} now holds ${B.hold} of the ${D.RESEARCH_IDS.length} technologies in the trade. The innovation agency names it technology leader, with a grant of ${(B.grant / 1e6).toFixed(1)} Mkr, and buyers pay ${Math.round(B.market * 100)}% more for its market deliveries from now on.`);
          c.outcome = { id: ++this.incidentSeq, title: loc('Technology leader'), choice: loc('Every research project finished'), text: loc`The innovation agency awards ${c.name} a grant of ${(B.grant / 1e6).toFixed(1)} Mkr for holding every technology in the trade. Buyers now trust your deliveries: income from reserves, local markets and trading is ${Math.round(B.market * 100)}% higher for the rest of the run.`, tone: 'good' }; } }
      }
      if (!c.research.active && c.research.also) { c.research.active = c.research.also; c.research.also = undefined; }
      if (!c.pipeline.length) continue;
      const still: Pending[] = [];
      for (const p of c.pipeline) {
        if (p.readyHour > this.hour) { still.push(p); continue; }
        const name = this.town(p.town).spec.name; const label = this.short(p.asset);
        if (p.repair) { c.holdings[p.town][p.asset] += p.count; if (!c.bot && !p.quiet) this.say('ops', p.count === 1 ? loc`The ${label} in ${name} is back in service.` : loc`The ${p.count} ${this.short(p.asset, p.count)} in ${name} are back in service.`); continue; }
        if (!c.bot && !p.qual && !p.retested && D.QUALJOB.chance[p.asset] !== undefined && this.hour > (c.ops.last.qual ?? -1e9)) {
          p.qual = true;
          if (!c.incidents.length && this.qualRng.chance(D.QUALJOB.chance[p.asset])) { this.raiseQual(c, p); still.push(p); continue; }
        }
        if (p.asset !== 'battery' && !p.retested && this.rng.chance(D.QUALIFY.failChance[this.year < 2017 ? 0 : 1] * (this.has(c, 'onboarding') ? 0.5 : 1) * (this.branded(c, p.town) ? D.MARKETING_EFFECT.brandTests : 1))) {
          p.retested = true; p.readyHour = this.hour + D.QUALIFY.retestMonths * 730; still.push(p);
          if (!c.bot) this.say('company', loc`The ${label} in ${name} failed its prequalification test. A retest takes ${D.QUALIFY.retestMonths} months.`);
          continue;
        }
        // A new group starts in the product that looks best on the day it goes live, unless one was chosen already.
        if (!c.holdings[p.town][p.asset] && !c.assigned[p.town][p.asset]) { c.assign[p.town][p.asset] = this.bestProduct(c, p.town, p.asset); delete c.assignNext[p.town][p.asset]; }
        c.holdings[p.town][p.asset] += p.count;
        if (p.asset === 'battery') this.say('company', loc`${c.name} connects a ${mwText(p.count)} grid battery in ${name}.`);
        else if (!c.bot) this.say('company', loc`The ${label} in ${name} passed its tests and is now earning.`);
      }
      c.pipeline = still;
    }
  }

  private dayStart(): void {
    this.commission(); this.notices();
    // The market autopilot looks every morning, so a better home is planned the day it appears (moves still take effect at the month start).
    for (const c of this.companies) if (this.active(c) && !c.bot && c.autoAssign && this.has(c, 'optimizer')) this.autopilot(c, true);
    this.dayMin = { FM3: Infinity, FM4: Infinity }; this.dayMax = { FM3: 0, FM4: 0 }; this.scarcityCallsToday = { FM3: 0, FM4: 0 };
    for (const t of this.towns) { t.prevDayMax = t.dayMax; t.dayMax = 0; }
    this.operations();
    for (const t of this.towns) {
      t.callsToday = 0; t.condCallsToday = 0;
      if (!t.marketOpen) continue;
      for (const c of this.companies) {
        const alloc = t.alloc[c.id] ?? 0; if (!alloc) continue;
        const { mw, mwh } = this.localCapacity(c, t);
        t.budgetMwh[c.id] = mw > 0 ? mwh * Math.min(1, alloc / mw) : 0;
      }
    }
  }

  private weather(): void {
    this.tempNoise = 0.992 * this.tempNoise + 0.5 * this.rng.normal();
    this.windNoise = 0.98 * this.windNoise + 0.2 * this.rng.normal();
    const seasonal = 6 - 11 * Math.cos((2 * Math.PI * (this.dayOfYear - 15)) / 365);
    const daily = 2.5 * Math.cos((2 * Math.PI * (this.hourOfDay - 15)) / 24);
    this.temp = seasonal + daily + this.tempNoise;
    this.wind = clamp(0.35 + 0.2 * this.windNoise, 0, 1);
    if (this.temp < this.cur.minTemp) this.cur.minTemp = this.temp;
  }

  loadRatio: Record<'FM3' | 'FM4', number> = { FM3: 0, FM4: 0 };
  private demandAndPrices(): void {
    const years = this.year - D.START_YEAR;
    const weekend = Math.floor(this.hour / 24) % 7 >= 5 ? 0.94 : 1;
    const tf = 0.55 + 0.45 * clamp((17 - this.temp) / 37, 0, 1.25);
    const sum = { FM3: 0, FM4: 0 }; const design = { FM3: 0, FM4: 0 };
    for (const t of this.towns) {
      const grown = this.grid.designPeak(this, t);
      t.demandMw = grown * tf * PROFILE[this.hourOfDay] * weekend * (1 + 0.02 * this.rng.normal());
      sum[t.spec.zone] += t.demandMw; design[t.spec.zone] += grown;
      const loading = t.demandMw / t.limitMw;
      if (loading > t.seasonMaxLoading) t.seasonMaxLoading = loading;
      if (loading > t.yearMax) t.yearMax = loading;
      if (loading > t.dayMax) t.dayMax = loading;
    }
    for (const z of ['FM3', 'FM4'] as const) {
      const r = (this.loadRatio[z] = sum[z] / design[z]);
      let p = D.priceLevel(this.year) * (0.45 + 1.5 * r ** 3) * (1.25 - 0.5 * this.wind);
      if (z === 'FM4') p *= 1 + (this.year >= 2020 ? 0.25 * r : 0.05);
      // The energy crisis: dearer everywhere, worst on still evenings and in the south.
      const cr = crisisLevel(this.monthIndex); if (cr > 0) p *= 1 + cr * (CRISIS.price * (0.4 + (1 - this.wind)) + (z === 'FM4' ? CRISIS.southExtra : 0));
      if (r > 0.92) p *= 1 + (r - 0.92) * 12;
      this.price[z] = p;
      this.dayMin[z] = Math.min(this.dayMin[z], p); this.dayMax[z] = Math.max(this.dayMax[z], p);
    }
    this.cur.priceFM3 += this.price.FM3 / HOURS_PER_YEAR; this.cur.priceFM4 += this.price.FM4 / HOURS_PER_YEAR;
  }

  /** Frequency-reserve MW by asset type for one company right now: only groups assigned to the frequency reserve count. */
  private fastMwByType(c: Company, parts?: { town: string; asset: AssetType; mw: number }[]): Record<AssetType, number> {
    const out: Record<AssetType, number> = { industry: 0, freezer: 0, genset: 0, heatpump: 0, ev: 0, battery: 0 };
    for (const t of this.towns) {
      for (const a of D.ASSET_TYPES) {
        const s = D.ASSETS[a]; const n = c.holdings[t.spec.id][a];
        if (!n || c.assign[t.spec.id][a] !== 'fast' || !this.canServe(c, a, 'fast')) continue;
        if (s.winterOnly && this.temp > 10) continue;
        out[a] += n * s.mw * s.fastFactor; parts?.push({ town: t.spec.id, asset: a, mw: n * s.mw * s.fastFactor });
      }
    }
    return out;
  }

  private fastReserve(): void {
    this.fastPriceHour = 0; this.fastSupplyMw = 0;
    if (!this.reformOpen('fast')) return;
    const offers = this.companies.filter((c) => this.active(c)).map((c) => { const parts: { town: string; asset: AssetType; mw: number }[] = []; return { c, by: this.fastMwByType(c, parts), parts }; });
    let supply = D.backgroundFastSupply(this.year);
    for (const o of offers) for (const a of D.ASSET_TYPES) supply += o.by[a];
    const sat = fastSaturation(supply, D.FAST_RESERVE_NEED_MW, D.FAST_SATURATION_EXPONENT, this.year);
    const cr = crisisLevel(this.monthIndex);
    const price = (this.fastPriceHour = (D.fastReserveBase(this.year) / HOURS_PER_YEAR) * sat * (1 + cr * CRISIS.fast));
    this.fastSupplyMw = supply; this.cur.fastKrPerMwYear += price; this.fastSupplySum += supply;
    const disturbance = this.rng.chance(D.DISTURBANCES_PER_YEAR / HOURS_PER_YEAR);
    if (disturbance) this.cur.disturbances++;
    for (const o of offers) for (const a of D.ASSET_TYPES) {
      const mw = o.by[a]; if (!mw) continue;
      let net = mw * price * D.ASSETS[a].share * (this.has(o.c, 'twoWay') ? D.TWO_WAY : 1);
      this.pay(o.c, 'fast', net);
      if (disturbance) { const pen = -mw * this.shortfall(o.c, a) * price * D.FAST_PENALTY_HOURS * (1 + cr * CRISIS.penalties); this.pay(o.c, 'penalties', pen); net += pen; }
      for (const p of o.parts) if (p.asset === a) this.attr(o.c, p.town, a, (net * p.mw) / mw);
    }
  }

  /** Pay-as-bid clearing: cheapest bids win first until the need is filled; equal bids share what is left pro rata. */
  /** Pay-as-bid clearing, cheapest first. An offer without a company (the incumbent) takes MW but is paid nothing here. maxMw caps what any one company can win. */
  private clear(market: 'winter' | 'local', key: string, name: string, needMw: number, ceiling: number, offers: { c?: Company; id?: string; name?: string; mw: number; bid: number }[], maxMw = Infinity): { alloc: Record<string, number>; paid: Record<string, number> } {
    const alloc: Record<string, number> = {}; const paid: Record<string, number> = {}; const won: Record<string, number> = {};
    const live = offers.filter((o) => o.mw > 0).map((o) => ({ ...o, id: o.c?.id ?? o.id ?? 'other', name: o.c?.name ?? o.name ?? loc('Other'), offered: o.mw, mw: o.c ? Math.min(o.mw, maxMw) : o.mw })).sort((a, b) => a.bid - b.bid || (a.c ? 0 : 1) - (b.c ? 0 : 1));
    let left = needMw;
    for (let i = 0; i < live.length;) {
      let j = i; let mw = 0;
      while (j < live.length && Math.abs(live[j].bid - live[i].bid) < 1e-9) mw += live[j++].mw;
      const f = mw > 0 ? Math.min(1, Math.max(0, left) / mw) : 0;
      for (let k = i; k < j; k++) { won[live[k].id] = live[k].mw * f; if (live[k].c) { alloc[live[k].id] = live[k].mw * f; paid[live[k].id] = live[k].bid * ceiling; } }
      left -= mw * f; i = j;
    }
    this.tenders = this.tenders.filter((t) => !(t.market === market && t.key === key));
    this.tenders.push({ year: this.year, market, key, name, needMw, ceilingKrPerMw: ceiling, offers: live.map((o) => ({ company: o.id, name: o.name, offeredMw: o.offered, bid: o.bid, wonMw: won[o.id] ?? 0, ...(o.offered > o.mw + 1e-9 ? { cappedMw: o.offered - o.mw } : {}) })) });
    const capped = live.filter((o) => o.offered > o.mw + 1e-9);
    if (live.some((o) => o.c)) this.say('market', loc`${name}: ${live.reduce((n, o) => n + o.offered, 0).toFixed(1)} MW offered for ${needMw.toFixed(1)} MW. ` + live.map((o) => loc`${o.name} bids ${(o.bid * 100).toFixed(0)}% and wins ${(won[o.id] ?? 0).toFixed(1)} MW`).join(', ') + '.'
      + (capped.length ? loc` No supplier may hold more than ${maxMw.toFixed(1)} MW, so ${capped.map((o) => loc`${(o.offered - o.mw).toFixed(1)} MW from ${o.name}`).join(loc(' and '))} could not compete.` : ''));
    return { alloc, paid };
  }
  private runWinterTender(): void {
    const W = D.WINTER_RESERVE; const I = W.incumbent;
    for (const z of ZONES) {
      // The reserve plants' price drifts with fuel and maintenance costs; nobody knows it until the tender is opened.
      // Fjällkraft's price was set by the water at the melt (a save from before the dam decides it now).
      if (this.incumbentNext?.year !== this.year) this.planIncumbent();
      this.incumbentBid[z] = this.incumbentNext!.bid[z];
      // Hedged megawatts were sold to Fjällkraft at a fixed price before the tender: they leave the tender, and so does the need they cover.
      const cap = W.maxShare * W.mwBoughtByZone[z]; const hedged: Record<string, { mw: number; price: number }> = {};
      for (const c of this.companies) { const h = c.hydro?.hedge; if (!this.active(c) || h?.year !== this.year) continue; const mw = Math.round(Math.min(cap, h.share * this.winterMw(c, z)) * 10) / 10; if (mw > 0) hedged[c.id] = { mw, price: h.price }; }
      const hedgedMw = Object.values(hedged).reduce((n, h) => n + h.mw, 0); const need = Math.max(0, W.mwBoughtByZone[z] - hedgedMw);
      const offers: { c?: Company; id?: string; name?: string; mw: number; bid: number }[] = this.companies.filter((c) => this.active(c)).map((c) => ({ c, mw: hedged[c.id] ? Math.max(0, Math.min(this.winterMw(c, z), cap) - hedged[c.id].mw) : this.winterMw(c, z), bid: c.bids.winter[z] }));
      offers.push({ id: I.id, name: I.name, mw: need, bid: this.incumbentBid[z] });
      const r = this.clear('winter', z, loc`Winter peak reserve tender, zone ${z}`, need, W.krPerMwSeason, offers, cap);
      for (const [id, h] of Object.entries(hedged)) { const got = r.alloc[id] ?? 0; r.paid[id] = got + h.mw > 0 ? (got * (r.paid[id] ?? 0) + h.mw * h.price * W.krPerMwSeason) / (got + h.mw) : 0; r.alloc[id] = got + h.mw; }
      this.winterAlloc[z] = r.alloc; this.winterPaid[z] = r.paid;
    }
    this.hydroLog.push({ year: this.year, water: this.waterOf(this.year), bid: Math.round(((this.incumbentBid.FM3 + this.incumbentBid.FM4) / 2) * 100) / 100 });
  }
  private winterReserve(): void {
    if (!(this.month === 11 || this.month <= 1)) return;
    const W = D.WINTER_RESERVE; const share = D.ASSETS.industry.share;
    for (const z of ZONES) {
      const scarcity = this.loadRatio[z] > W.scarcityLoadRatio && this.scarcityCallsToday[z] < 4;
      if (scarcity) { this.scarcityCallsToday[z]++; if (z === 'FM4') this.cur.scarcityHours++; }
      for (const c of this.companies) {
        if (!this.active(c)) continue;
        const have = this.winterMw(c, z);
        const mw = Math.min(this.winterAlloc[z][c.id] ?? 0, have); if (!mw) continue;
        let net = (mw * (this.winterPaid[z][c.id] ?? 0) * share) / WINTER_SEASON_HOURS;
        this.pay(c, 'winter', net);
        if (scarcity) {
          const miss = mw * this.shortfall(c, 'industry');
          const act = (mw - miss) * W.activationKrPerMwh * share * this.opsBonus(c);
          this.pay(c, 'winter', act);
          this.pay(c, 'penalties', -miss * W.penaltyKrPerMwh);
          net += act - miss * W.penaltyKrPerMwh;
          c.fatigue.industry += (this.has(c, 'forecasting') ? 0.5 : 1) * this.opsFatigue(c);
        }
        const sites = have / D.ASSETS.industry.mw;
        for (const t of D.TOWNS) if (t.zone === z && c.assign[t.id].industry === 'winter' && c.holdings[t.id].industry) this.attr(c, t.id, 'industry', (net * c.holdings[t.id].industry) / sites);
      }
    }
  }

  /** Local MW, one-day energy and blended revenue share a company can put behind one town's transformer. */
  private localCapacity(c: Company, t: TownState): { mw: number; mwh: number; share: number; rel: number } {
    let mw = 0, mwh = 0, sh = 0, rel = 0;
    for (const a of D.ASSET_TYPES) {
      const s = D.ASSETS[a]; const n = c.holdings[t.spec.id][a];
      if (!n || c.assign[t.spec.id][a] !== 'local') continue;
      const m = n * s.mw; mw += m; mwh += m * s.hours; sh += m * s.share; rel += m * this.reliability(c, a);
    }
    return { mw, mwh, share: mw ? sh / mw : 0, rel: mw ? rel / mw : 1 };
  }
  /** In October the grid company says where it will buy flexibility this winter, so companies can assign assets and set bids. */
  private announceLocalTenders(): void {
    for (const t of this.towns) {
      t.needMw = Math.max(0, this.grid.tenderNeed(this, t)); t.announced = t.needMw > 0;
      // Conditional agreements are a free backstop, so the grid company tenders less, or nothing at all.
      const cond = t.announced ? this.conditionalMw(t.spec.id) : 0;
      if (cond > 0) {
        const before = t.needMw; t.needMw = Math.max(0, before - D.CONDITIONAL.relief * cond);
        if (t.needMw < D.CONDITIONAL.minTenderMw) { t.needMw = 0; t.announced = false; this.say('market', loc`No local tender in ${t.spec.name} this winter: the grid company relies on ${cond.toFixed(1)} MW of conditional agreements.`); }
        else this.say('market', loc`Conditional agreements cut the local tender in ${t.spec.name} from ${before.toFixed(1)} to ${t.needMw.toFixed(1)} MW.`);
      }
      if (t.announced) this.say('market', loc`The grid company will tender ${t.needMw.toFixed(1)} MW of local flexibility in ${t.spec.name} on 1 November.`);
      t.seasonMaxLoading = 0;
    }
  }
  private runLocalTenders(): void {
    for (const t of this.towns) {
      t.marketOpen = !!t.announced; t.announced = false; t.alloc = {}; t.paid = {};
      if (!t.marketOpen) { t.needMw = 0; continue; }
      t.everOpen = true;
      const offers = this.companies.filter((c) => this.active(c)).map((c) => ({ c, mw: this.localCapacity(c, t).mw, bid: c.bids.local[t.spec.id] }));
      const r = this.clear('local', t.spec.id, loc`Local flexibility tender in ${t.spec.name}`, t.needMw, this.grid.tenderCeiling(this, t), offers);
      t.alloc = r.alloc; t.paid = r.paid;
      this.grid.flexPaid?.(this, t, Object.keys(r.alloc).reduce((n, id) => n + r.alloc[id] * (r.paid[id] ?? 0), 0));
    }
  }
  private localMarkets(): void {
    const L = D.LOCAL_MARKET;
    for (const t of this.towns) {
      t.activeNow = false;
      const overload = t.demandMw - t.limitMw;
      if (overload > 0) {
        t.overloadHoursYear++; this.cur.overloadHours++;
        if (t.warnedYear !== this.year) { t.warnedYear = this.year; this.say('grid', loc`The transformer in ${t.spec.name} is overloaded at ${this.temp.toFixed(0)} °C.`); }
      }
      if (!t.marketOpen) { if (overload > 0) { const shed = overload - this.callConditional(t, overload); if (shed > 0.05) { t.unservedHoursYear++; this.cur.unservedHours++; this.grid.shed?.(this, t, shed); } } continue; }
      const parts = this.companies.filter((c) => this.active(c) && (t.alloc[c.id] ?? 0) > 0)
        .map((c) => { const cap = this.localCapacity(c, t); return { c, cap, alloc: Math.min(t.alloc[c.id], cap.mw) }; }).filter((p) => p.alloc > 0);
      const totalAlloc = parts.reduce((n, p) => n + p.alloc, 0);
      const spread = (c: Company, mw: number, amount: number): void => { for (const a of D.ASSET_TYPES) { const n = c.holdings[t.spec.id][a]; if (n && c.assign[t.spec.id][a] === 'local') this.attr(c, t.spec.id, a, (amount * n * D.ASSETS[a].mw) / mw); } };
      for (const p of parts) { const kr = (p.alloc * (t.paid[p.c.id] ?? 0) * p.cap.share) / LOCAL_SEASON_HOURS; this.pay(p.c, 'local', kr); spread(p.c, p.cap.mw, kr); }
      if (overload <= 0) continue;
      let delivered = 0;
      if (totalAlloc > 0 && t.callsToday < L.maxCallHoursPerDay) {
        t.callsToday++; t.activeNow = true;
        const called = Math.min(overload, totalAlloc);
        const price = t.spec.hotspot ? L.hotspotActivationKrPerMwh : L.activationKrPerMwh;
        for (const p of parts) {
          const want = (called * p.alloc) / totalAlloc;
          const miss = clamp((1 - p.cap.rel) * this.rng.next() * 2 * (this.has(p.c, 'forecasting') ? 0.5 : 1) * this.opsMiss(p.c), 0, 1); const bonus = this.opsBonus(p.c);
          const got = Math.min(want, t.budgetMwh[p.c.id] ?? 0) * (1 - miss);
          t.budgetMwh[p.c.id] = (t.budgetMwh[p.c.id] ?? 0) - got; delivered += got;
          this.pay(p.c, 'local', got * price * p.cap.share * bonus); this.grid.flexPaid?.(this, t, got * price);
          this.pay(p.c, 'penalties', -(want - got) * L.penaltyKrPerMwh);
          spread(p.c, p.cap.mw, got * price * p.cap.share * bonus - (want - got) * L.penaltyKrPerMwh);
          for (const a of D.ASSET_TYPES) if (p.c.holdings[t.spec.id][a] && p.c.assign[t.spec.id][a] === 'local') p.c.fatigue[a] += (this.has(p.c, 'forecasting') ? 0.5 : 1) * this.opsFatigue(p.c);
        }
      }
      // The market goes first; conditional agreements cover what it could not.
      if (overload - delivered > 0.05) delivered += this.callConditional(t, overload - delivered);
      if (overload - delivered > 0.05) { t.unservedHoursYear++; this.cur.unservedHours++; this.grid.shed?.(this, t, overload - delivered); }
    }
  }
  /** The grid company's signal to conditional customers: unpaid curtailment, with a fine for every MWh that does not respond. Returns MW delivered. */
  private callConditional(t: TownState, needMw: number): number {
    const C = D.CONDITIONAL; const id = t.spec.id;
    if (!this.reformOpen('conditional') || (t.condCallsToday ?? 0) >= C.maxCallHoursPerDay) return 0;
    const parts = this.companies.filter((c) => this.active(c)).map((c) => ({ c, mw: this.conditionalMw(id, c) })).filter((p) => p.mw > 0);
    const total = parts.reduce((n, p) => n + p.mw, 0); if (total <= 0) return 0;
    t.condCallsToday = (t.condCallsToday ?? 0) + 1; t.activeNow = true;
    const called = Math.min(needMw, total); let delivered = 0;
    for (const p of parts) {
      const want = (called * p.mw) / total; let rel = 0;
      for (const a of D.ASSET_TYPES) if (p.c.assign[id][a] === 'conditional') rel += p.c.holdings[id][a] * D.ASSETS[a].mw * this.reliability(p.c, a);
      const miss = clamp((1 - rel / p.mw) * this.rng.next() * 2 * (this.has(p.c, 'forecasting') ? 0.5 : 1) * this.opsMiss(p.c), 0, 1);
      const got = want * (1 - miss); delivered += got;
      const fine = (want - got) * C.penaltyKrPerMwh; this.pay(p.c, 'penalties', -fine);
      for (const a of D.ASSET_TYPES) { const n = p.c.holdings[id][a]; if (n && p.c.assign[id][a] === 'conditional') { this.attr(p.c, id, a, (-fine * n * D.ASSETS[a].mw) / p.mw); p.c.fatigue[a] += (this.has(p.c, 'forecasting') ? 0.5 : 1) * this.opsFatigue(p.c); } }
    }
    return delivered;
  }

  private dayEnd(): void {
    for (const z of ZONES) this.spreadSum[z] += Math.max(0, this.dayMax[z] * 0.9 - this.dayMin[z]);
    for (const c of this.companies) {
      if (!this.active(c)) continue;
      const algo = this.has(c, 'trading');
      for (const t of this.towns) {
        const n = c.holdings[t.spec.id].battery; if (!n) continue;
        const p = c.assign[t.spec.id].battery;
        const k = p === 'trade' ? D.TRADE.capture * this.tradeFactor(c) : p === 'fast' && algo ? D.TRADE.capture * this.tradeFactor(c) * D.TRADE.whileInFastShare : 0;
        if (!k) continue;
        const bal = p === 'trade' ? (n * D.MODULE_MW * D.balancingKrPerMwYear(this.year)) / 365 : 0;
        const kr = bal + n * D.MODULE_MW * k * Math.max(0, this.dayMax[t.spec.zone] * 0.9 - this.dayMin[t.spec.zone]) * (!c.bot && this.floodNow() ? D.HYDRO.flood.tradeBoost : 1); // spring flood: free night power
        this.pay(c, 'arbitrage', kr); this.attr(c, t.spec.id, 'battery', kr);
      }
    }
  }

  private monthEnd(): void {
    const F = D.FINANCE;
    for (const c of this.companies) {
      if (!this.active(c)) continue;
      let tariffMw = 0, service = 0, conditional = 0, side = 0;
      for (const t of this.towns) for (const a of D.ASSET_TYPES) {
        const n = c.holdings[t.spec.id][a]; if (!n) continue;
        service += n * this.serviceCost(a, c);
        let net = -(n * this.serviceCost(a, c)) / 12;
        if (a === 'battery') net -= (n * D.BATTERY_UPKEEP * D.MODULE_MW) / 12;
        const p = c.assign[t.spec.id][a];
        const part = !D.ASSETS[a].tariffService ? 0 : p === 'tariff' ? 1 : p === 'local' && this.locked(c, t.spec.id, a) ? this.localTariffKeep(c) : (p === 'fast' || p === 'local' || p === 'conditional') && this.has(c, 'optimizer') ? 0.5 : 0;
        if (p === 'conditional' && this.conditionalOffered(t.spec.id)) { const kr = (n * D.ASSETS[a].mw * D.ASSETS[a].share * D.CONDITIONAL.krPerMwYear) / 12; conditional += kr; net += kr; }
        if (part) { const mw = part * n * D.ASSETS[a].mw * D.ASSETS[a].share * (D.ASSETS[a].peakFit ?? 1) * D.gridValue(t.stress) * (1 + D.OPS.request.tariffBonusAtFullGoodwill * (c.ops.goodwill[t.spec.id] ?? 0)); tariffMw += mw; net += (mw * D.TARIFF_SAVING_KR_PER_MW_YEAR) / 12; }
        const bal = (n * this.balancingSide(c, a)) / 12; side += bal; net += bal;
        this.attr(c, t.spec.id, a, net);
      }
      if (side) this.pay(c, 'arbitrage', side);
      this.pay(c, 'tariff', (tariffMw * D.TARIFF_SAVING_KR_PER_MW_YEAR) / 12);
      if (conditional) this.pay(c, 'conditional', conditional);
      for (const v of c.ventures ?? []) if (v.readyHour <= this.hour) this.pay(c, 'ventures', ventureYearly(this, c, v.id) / 12);
      this.pay(c, 'upkeep', -service / 12);
      this.payroll(c);
      this.pay(c, 'overhead', -F.overheadPerYear / 12);
      this.pay(c, 'upkeep', (-this.count(c, 'battery') * D.BATTERY_UPKEEP * D.MODULE_MW) / 12);
      // Land leases for battery plots (company run by a person).
      if (!c.bot) for (const t of D.TOWNS) { const arr = c.plots?.[t.id]; if (!arr && !c.holdings[t.id].battery && !this.pending(c, 'battery', t.id)) continue;
        const lease = this.plotCounts(c, t.id).reduce((n, k, i) => n + k * D.PLOTS[i].lease * D.MODULE_MW, 0) / 12; if (lease) { this.pay(c, 'upkeep', -lease); this.attr(c, t.id, 'battery', -lease); } }
      if (c.cash < 0) this.pay(c, 'interest', (c.cash * this.interestRate(c)) / 12);
      for (const t of D.TOWNS) for (const a of D.ASSET_TYPES) {
        if (a === 'battery') continue;
        // A town meeting keeps a hand-run company's customers there loyal: rivals get through far less often.
        const p = (D.CHURN.basePerMonth + D.CHURN.perActivationHour * c.fatigue[a]) * (this.loyal(c, t.id) ? D.MARKETING_EFFECT.loyalOffers : 1) * (c.bot ? 1 : 1 + D.HEAT.offers * this.heat(t.id));
        let n = c.holdings[t.id][a];
        for (let i = c.holdings[t.id][a]; i > 0; i--) if (this.rng.chance(p)) n--;
        const lost = c.holdings[t.id][a] - n;
        if (!c.bot) {
          // A person runs this company: customers never just leave. A rival makes an offer and the customer gives a month's notice.
          n = c.holdings[t.id][a];
          const tired = D.CHURN.perActivationHour * c.fatigue[a] > D.CHURN.basePerMonth;
          const already = c.negotiations.filter((x) => x.town === t.id && x.asset === a).length;
          for (let k = 0; k < Math.min(lost, n - already); k++) {
            const rival = this.courtingRival(c); if (!rival) break;
            c.negotiations.push({ id: ++this.negotiationSeq, town: t.id, asset: a, rival: rival.id, reason: tired ? 'fatigue' : 'offer', calledHours: Math.round(c.fatigue[a]), deadlineHour: this.hour + D.RETENTION.noticeMonths * 730,
              keep: Math.round((D.RETENTION.bonusShare * D.ASSETS[a].recruitCost * (1 + D.HEAT.keepCost * this.heat(t.id))) / 1000) * 1000, talk: Math.max(0.05, D.RETENTION.talkChance[tired ? 'fatigue' : 'offer'] - D.HEAT.talk * this.heat(t.id)) });
            this.say('loss', loc`${rival.name} has offered your ${this.short(a)} in ${t.name} a better deal.${tired ? loc` It was called ${Math.round(c.fatigue[a])} hours this month and is tempted.` : ''} You have a month to respond.`);
          }
        }
        c.holdings[t.id][a] = n;
      }
      for (const a of D.ASSET_TYPES) c.fatigue[a] = 0;
      c.stats.peakMw = Math.max(c.stats.peakMw, this.totalMw(c));
      // A hand-run company deep in bank credit attracts a bid from the richest rival.
      if (!c.bot && !c.incidents.length && c.cash < -this.creditLimit(c) * D.TAKEOVER.bidWhenCreditUsed && (this.hour - (c.ops.last.bid ?? -1e9)) / 24 > D.TAKEOVER.bidCooldownDays) this.raiseBid(c);
      c.monthsBelow = c.cash < -this.creditLimit(c) ? c.monthsBelow + 1 : 0;
      if (c.monthsBelow >= F.monthsBelowLimitToBankrupt) {
        c.bankrupt = true; c.bankruptAt = this.dateLabel(); this.say('company', loc`${c.name} is declared bankrupt.`);
        for (const t of D.TOWNS) for (const a of D.ASSET_TYPES) c.holdings[t.id][a] = 0;
        c.pipeline = []; c.incidents = []; c.ventures = []; c.research.active = undefined; c.research.also = undefined;
      }
    }
  }

  /** Which rival makes the offer: any solvent one, the aggressive ones more often. */
  private courtingRival(c: Company): Company | undefined {
    const r = this.companies.filter((x) => x !== c && this.active(x) && x.cash > -this.creditLimit(x)); if (!r.length) return undefined;
    let pick = this.policyRng.next() * r.reduce((n, x) => n + x.aggression, 0);
    for (const x of r) { pick -= x.aggression; if (pick <= 0) return x; }
    return r[r.length - 1];
  }
  /** After a season, a buyer may dispute the activations of a company that cannot prove its baselines. */
  private clawback(market: 'winter' | 'local'): void {
    const K = D.CLAWBACK;
    for (const c of this.companies) {
      const earned = c.seasonIncome[market]; c.seasonIncome[market] = 0;
      if (!this.active(c) || earned <= 0) continue;
      // Drawn for everyone, so one company's research does not move another's luck.
      const hit = this.policyRng.chance(K.chance); const share = K.share[0] + (K.share[1] - K.share[0]) * this.policyRng.next(); const why = K.reasons[Math.floor(this.policyRng.next() * K.reasons.length) % K.reasons.length];
      const kr = Math.round((earned * share) / 1000) * 1000;
      if (!hit || this.has(c, 'forecasting') || kr < K.minKr) continue;
      this.pay(c, 'penalties', -kr); c.stats.clawbacks += kr;
      const buyer = market === 'winter' ? 'Riksnätet' : loc('The grid company');
      this.say(c.bot ? 'company' : 'loss', loc`${buyer} claws back ${this.kkr(kr)} of ${c.bot ? (LANG === 'sv' ? c.name : c.name + "'s") : 'your'} ${market === 'winter' ? loc('winter reserve') : loc('local market')} pay for the season: ${why}.${c.bot ? '' : loc(' Agreed baselines would have settled it.')}`);
    }
  }
  /** Every January the bank looks at what each company owns and sets its credit for the year. */
  private reviewCredit(): void {
    for (const c of this.companies) {
      if (!this.active(c)) continue;
      const now = this.ratedCredit(c); if (now === c.creditLine) continue;
      const up = now > c.creditLine; c.creditLine = now;
      if (!c.bot) this.say('company', loc`The bank ${up ? 'raises' : 'cuts'} your credit to ${(now / 1e6).toFixed(1)} Mkr after its yearly review of your contracts and batteries.${!up && c.cash < -now ? loc(' You are over the new limit and must get back under it within three months.') : ''}`);
    }
  }
  private newYearStats(): void {
    this.cur = { year: this.year, fastKrPerMwYear: 0, fastSupplyMw: 0, priceFM3: 0, priceFM4: 0, overloadHours: 0, unservedHours: 0, localMarkets: 0, minTemp: 99, disturbances: 0, scarcityHours: 0 };
    this.fastSupplySum = 0;
  }
  private yearEnd(): void {
    this.cur.fastSupplyMw = this.fastSupplySum / HOURS_PER_YEAR;
    for (const z of ZONES) { this.spreadLast[z] = this.spreadSum[z] / 365; this.spreadSum[z] = 0; }
    this.cur.localMarkets = this.towns.filter((t) => t.marketOpen).length;
    this.stats.push(this.cur);
    for (const c of this.companies) { for (const k of Object.keys(c.ops.goodwill)) c.ops.goodwill[k] = Math.max(0, c.ops.goodwill[k] - D.OPS.request.goodwillDecayPerYear); c.cashAtYearEnd[this.year] = c.cash; for (const t of D.TOWNS) for (const a of D.ASSET_TYPES) { const f = c.perf[t.id][a]; f.lastYear = f.thisYear; f.thisYear = 0; } }
    this.grid.yearEnd?.(this);
    this.say('world', loc`${this.year} closes. Coldest hour ${this.cur.minTemp.toFixed(0)} °C, ${this.cur.overloadHours} transformer overload hours in the region.`);
    for (const t of this.towns) {
      const ready = t.reinforceYear ? undefined : this.grid.orderReinforcement(this, t);
      if (ready !== undefined) { t.reinforceYear = ready; this.say('grid', loc`The grid company orders a new transformer for ${t.spec.name}, ready in ${t.reinforceYear}.`); }
      t.unservedHoursYear = 0; t.overloadHoursYear = 0; t.stress = t.yearMax; t.yearMax = 0;
    }
    this.year++; this.newYearStats(); this.cur.year = this.year;
  }
}
