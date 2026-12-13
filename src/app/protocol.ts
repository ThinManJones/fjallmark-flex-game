import type { AssetType } from '../sim/data.ts';
export interface TownSnap { id: string; demandMw: number; limitMw: number; marketOpen: boolean; needMw: number; activeNow: boolean; reinforceYear?: number; freeMw: number; freeSites: Record<string, number>; mwByCompany: Record<string, number>; holdings: Record<string, Record<AssetType, number>> }
export interface CompanySnap { id: string; name: string; cash: number; mw: number; sites: number; batteries: number; staff: number; bankrupt: boolean; active: boolean; income12: number }
export interface Snapshot {
  hour: number; year: number; month: number; day: number; hourOfDay: number; finished: boolean;
  temp: number; wind: number; price: { FM3: number; FM4: number }; loadRatio: { FM3: number; FM4: number };
  fastKrPerMwYear: number; fastSupplyMw: number; fastOpen: boolean;
  towns: TownSnap[]; companies: CompanySnap[];
  events: { date: string; kind: string; text: string }[];
}
export type ToWorker = { type: 'start'; seed: number; strategy: string } | { type: 'speed'; hoursPerSecond: number };
