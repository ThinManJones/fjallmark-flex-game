import type { AssetType } from '../sim/data.ts';
import type { Action, Ledger, Pending } from '../sim/sim.ts';
export interface PlayerSnap { manual: boolean; staff: number; staffRequired: number; recruitsLeft: number; creditLimit: number; batteryPrice: number; /** Net kr earned per town and asset type, this year so far and last year. */
  perf: Record<string, Record<AssetType, { thisYear: number; lastYear: number }>>; batteryResale: number; releaseFeeShare: number;
  /** Signed or ordered, not yet earning. readyHour is on the same clock as Snapshot.hour. */
  pipeline: Pending[]; ledgers: Record<number, Ledger>; cashAtYearEnd: Record<number, number> }
export interface TownSnap { id: string; demandMw: number; limitMw: number; marketOpen: boolean; needMw: number; activeNow: boolean; reinforceYear?: number; freeMw: number; freeSites: Record<string, number>; mwByCompany: Record<string, number>; holdings: Record<string, Record<AssetType, number>>;
  /** Last year's highest transformer loading (1 = at limit) and the income multiplier it gives peak shaving (0.1 to 2). */
  stress: number; gridValue: number;
  /** Rough net kr per year of one more site of each type here, at today's prices. */
  estimate: Record<AssetType, number>;
  /** The player's sites and batteries here that are signed or ordered but not yet earning. */
  pendingMine: Record<AssetType, number> }
export interface CompanySnap { id: string; name: string; cash: number; mw: number; sites: number; batteries: number; staff: number; bankrupt: boolean; active: boolean; income12: number }
export interface Snapshot {
  hour: number; year: number; month: number; day: number; hourOfDay: number; finished: boolean;
  temp: number; wind: number; price: { FM3: number; FM4: number }; loadRatio: { FM3: number; FM4: number };
  fastKrPerMwYear: number; fastSupplyMw: number; fastOpen: boolean;
  towns: TownSnap[]; companies: CompanySnap[]; player: PlayerSnap;
  /** Set when this snapshot answers a player action. */
  result?: { ok: boolean; action: Action };
  events: { date: string; kind: string; text: string }[];
}
export type ToWorker = { type: 'start'; seed: number; strategy: string } | { type: 'speed'; hoursPerSecond: number } | { type: 'act'; action: Action };
