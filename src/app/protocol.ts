import type { VentureView } from '../sim/ventures.ts';
import type { AssetType, Candidate, Difficulty, Founder, Incident, MarketingKind, Member, Outcome, Product, ResearchId, ResearchView, TenderResult } from '../sim/data.ts';
export type { Product, ResearchId, ResearchView, TenderResult } from '../sim/data.ts';
import type { Action, Ledger, Pending, Negotiation, ReformView, ProspectView, PlotView, HydroView } from '../sim/sim.ts';
import type { GoalView } from '../sim/goals.ts';
import type { Role } from '../sim/grid.ts';
import type { DsoAction, DsoView } from '../sim/dso.ts';
export type { ReformView } from '../sim/sim.ts';
export type { ProspectView as ProspectSnap } from '../sim/sim.ts';
export type { Care } from '../sim/prospects.ts';
/** The player's marketing in one town: what is running, door-to-door signings left this month, and each option's price and why it cannot be bought now ('' = it can). */
export interface MarketingSnap { loyalUntil: number; brandUntil: number; doors: number; goodwill: number; options: Record<MarketingKind, { cost: number; block: string; nextHour: number }> }
export interface PlayerSnap { manual: boolean; /** The person running the company (hand-run games started since founders came in). */ founder?: Founder; /** Marketing per town. */ marketing: Record<string, MarketingSnap>; /** Founders and all-rounders. */ staff: number; staffRequired: number; recruitsLeft: number; /** Visits the founders and all-rounders have left this month (sales people count their own). */ foundersLeft: number;
  /** Hired specialists and this month's candidates; everyone employed; portfolio the team can run (in all-rounders); contracts it can sign a month; salaries per month, kr. */
  team: Member[]; candidates: Candidate[]; headcount: number; opsCap: number; signCap: number; wages: number;
  /** Share of the list price paid for signing and lobbying (1 = full price), and extra market income (0.08 = 8%). */
  feeFactor: number; /** Signing fees against the usual, from what the lab has developed. */ techFees: Record<AssetType, number>; marketBonus: number; /** Share of list price and months research takes (research engineers). */ researchFactor: number;
  /** Salaries are withheld; kr owed to the team; months the freeze has lasted. */
  payFrozen: boolean; backPay: number; frozenMonths: number;
  /** What came of the latest decision. */
  outcome?: Outcome;
  /** Bank credit this year (kr), what the bank would grant at the next January review, and the yearly interest rate on the credit in use right now. */ creditLimit: number; creditNext: number; interestRate: number; /** Total clawed back by buyers so far, kr. */ clawbacks: number; /** Price of the player's next lobbying attempt, kr. */ lobbyCost: number; batteryPrice: number; /** Net kr earned per town and asset type, this year so far and last year. */
  perf: Record<string, Record<AssetType, { thisYear: number; lastYear: number }>>; batteryResale: number; releaseFeeShare: number;
  /** Signed or ordered, not yet earning. readyHour is on the same clock as Snapshot.hour. */
  /** The product chosen for each group (town, asset type), including a change that waits for the next month start. */
  assign: Record<string, Record<AssetType, Product>>;
  /** The product each group is earning from right now. Differs from assign while a change is waiting. */
  assignNow: Record<string, Record<AssetType, Product>>;
  /** Where the autopilot would put each free group today and the yearly gain per site of that move, kr (the same rule the autopilot uses). */
  placement?: Record<string, Partial<Record<AssetType, { best: Product; gain: number }>>>;
  /** Bids as a fraction (0.3 to 1) of the ceiling price: winter by zone, local by town id. */
  bids: { winter: Record<'FM3' | 'FM4', number>; local: Record<string, number> };
  /** Groups committed to a seasonal contract until the season ends; they cannot be reassigned. */
  locked: Record<string, Record<AssetType, boolean>>;
  /** Goals from the board: the open ones, how many have been met, and the lasting perks won so far. */
  goals: GoalView[]; goalsDone: number; goalPerks: string[];
  techLeader?: number; research: { done: ResearchId[]; active?: { id: ResearchId; startHour: number; readyHour: number }; also?: { id: ResearchId; startHour: number; readyHour: number } }; /** Projects that may run at once. */ researchSlots: number;
  pipeline: Pending[]; /** Customers that have given notice. */ negotiations: Negotiation[]; /** Operational events waiting for a decision, and how long standby or extra effort still lasts (hour numbers). */ incidents: Incident[]; /** Running totals for the end-of-run summary. */ stats: { customersLost: number; customersWon: number; incidents: number; takeovers: string[]; peakMw: number; clawbacks: number }; /** Market autopilot: whether the company has the tool, and whether it is switched on. */ autopilot: { has: boolean; on: boolean }; readyUntil: number; pushUntil: number; ledgers: Record<number, Ledger>; cashAtYearEnd: Record<number, number> }
export interface TownSnap { /** The town's named customers, one per site, as the player sees them. */ prospects: ProspectView[]; /** The player's battery plots here (D.PLOTS order). */ plots: PlotView[]; id: string; demandMw: number; limitMw: number; marketOpen: boolean; needMw: number; activeNow: boolean; reinforceYear?: number; freeMw: number; freeSites: Record<string, number>; mwByCompany: Record<string, number>; holdings: Record<string, Record<AssetType, number>>;
  /** Last year's highest transformer loading (1 = at limit) and the income multiplier it gives peak shaving (0.1 to 2). */
  stress: number; gridValue: number;
  /** The grid company's goodwill towards the player here, 0 to 1; it lifts peak-shaving income. */
  goodwill: number;
  /** Rough net kr per year of one more site of each type here, at today's prices. */
  estimate: Record<AssetType, number>;
  /** Net kr per site per year for each product at today's prices; null when not eligible now. */
  /** How hot flexibility is here, 0..1: keener customers, fiercer rivals. */ heat?: number;
  estimateByProduct: Record<AssetType, Record<Product, number | null>>;
  /** Ceiling price of the local market tender here, kr per MW per season. */
  localCeiling: number;
  /** The grid company has announced a tender here for 1 November (set during October); needMw is then the MW it will buy. */
  localAnnounced: boolean;
  /** The grid company offers conditional agreements here now, and the MW all companies have under one. */
  conditionalOffered: boolean; conditionalMw: number;
  /** The player's sites and batteries here that are signed or ordered but not yet earning. */
  pendingMine: Record<AssetType, number> }
export interface CompanySnap { id: string; name: string; cash: number; mw: number; sites: number; batteries: number; staff: number; bankrupt: boolean; active: boolean; income12: number; /** Cash plus what contracts, batteries and orders would fetch, kr: the league table ranks by it. */ value: number; /** What the contracts, batteries and orders alone would fetch, kr. */ assetValue: number; startYear: number;
  /** Short of cash: the player can buy this rival for takeoverPrice (kr). */ distressed: boolean; /** All the buyer pays: owners' price plus debt taken on. */ takeoverPrice: number; ownersPrice: number; /** Sites and batteries on order, not yet working. */ orders: number; /** Name of the company that bought it; it no longer trades. */ acquiredBy?: string }
export interface Snapshot {
  /** Which side the player plays: the flexibility provider or the grid company. */
  role: Role;
  /** The grid company as its player sees it (grid company games only). */
  grid?: DsoView;
  /** Set when this snapshot answers a grid company decision. */
  dsoResult?: { ok: boolean; action: DsoAction };
  /** The game stopped by itself because an event needs the player's decision. */
  autoPaused?: boolean;
  /** Set once the run is over for the player: the timeline ended, or the company was sold to a rival. (Bankruptcy has its own post-mortem.) */
  ending?: { kind: 'finished' | 'sold'; buyer?: string; price?: number };
  hour: number; year: number; month: number; day: number; hourOfDay: number; finished: boolean;
  temp: number; wind: number; price: { FM3: number; FM4: number }; loadRatio: { FM3: number; FM4: number };
  /** Energy crisis strength, 0 (none) to 1 (worst), see lategame.ts. */ crisis: number;
  fastKrPerMwYear: number; fastSupplyMw: number; fastOpen: boolean; localOpen: boolean;
  /** Market reforms as the public knows them: the expected year, never the exact date, until they have opened. */
  reforms: ReformView[];
  towns: TownSnap[]; companies: CompanySnap[]; player: PlayerSnap;
  /** Big projects with an owner (ventures.ts), and the rival that leads the chase after the player with the town it goes for next March. */
  ventures: VentureView[]; chase: { leader?: string; next?: string };
  /** Latest result of each seasonal tender (winter reserve per zone, local market per town). */
  tenders: TenderResult[];
  /** Fjällkraft's dam: reservoir, goodwill, hint and hedge. */
  hydro: HydroView;
  /** Ceiling price of the winter reserve tender, kr per MW per season. */
  winterCeiling: number;
  /** MW the winter reserve buys per zone. */
  winterNeedMw: Record<'FM3' | 'FM4', number>;
  /** The technology list from the player's point of view. */
  research: ResearchView[];
  /** Set when this snapshot answers a player action. */
  result?: { ok: boolean; action: Action };
  events: { date: string; kind: string; text: string; own?: boolean }[];
}
export type ToWorker = { type: 'start'; seed: number; strategy: string; name?: string; /** Who runs the company, and their perk. */ founder?: Founder; difficulty?: Difficulty; /** Random map number; 0 or absent for the standard map. */ mapSeed?: number; /** The player started this run (not the game behind the title card), so it is saved. */ keep?: boolean; /** Which side to play; absent: the flexibility company. */ role?: Role } | { type: 'speed'; hoursPerSecond: number } | { type: 'act'; action: Action } | /** A decision of the grid company (grid company games only). */ { type: 'dso'; action: DsoAction } | /** Restore a game from a save string; the worker answers with a snapshot, or with a SaveMessage whose error is set. */ { type: 'load'; data: string } | /** Ask for a save of the game now (the page is being hidden). */ { type: 'save' } | /** Development builds only: runs a snippet against the simulation, to stage a situation for a screenshot. */ { type: 'dev'; fn: string };
/** Sent by the worker instead of a snapshot: a save of the running game to keep (null: forget the stored one, the run has ended). */
export interface SaveMessage { save: string | null; error?: string; /** Whose save is dropped, when save is null. */ role?: Role }
