// The grid company's decisions about the wires: when a town gets a new transformer, and what local
// flexibility it tenders for each winter. In the FSP game a script makes them (scriptedGrid, the game as it
// has always been). In the DSO game the player will make them, through another GridOperator.
import * as D from './data.ts';
import type { Action, Company, Simulation, TownState } from './sim.ts';

/** Which side of the table the player sits on: the flexibility provider (FSP) or the grid company (DSO). */
export type Role = 'fsp' | 'dso';
export const ROLE_IDS: Role[] = ['fsp', 'dso'];

export interface GridOperator {
  /** At the close of a year, after its overload hours are counted: the year a new transformer for this town is to be
   * ready (it is energised that January), or undefined to order none. Only asked while none is on order. */
  orderReinforcement(sim: Simulation, t: TownState): number | undefined;
  /** How much larger the transformer energised in a town this January is than the old one (DSO.reinforceFactor when missing). */
  reinforceFactor?(sim: Simulation, t: TownState): number;
  /** In October: MW of local flexibility to tender in this town for the coming winter, before conditional agreements
   * take their share; 0 for no tender. */
  tenderNeed(sim: Simulation, t: TownState): number;
  /** The local tender's ceiling price in this town, kr per MW and season. */
  tenderCeiling(sim: Simulation, t: TownState): number;
  /** The town's design peak this year, MW: the load connected and drawing power. Load the grid company has not let on waits in its queue. */
  designPeak(sim: Simulation, t: TownState): number;
  /** Sites in a town that became flexible because the grid company paid them to, on top of the town's own. */
  extraSites?(sim: Simulation, town: string, asset: string): number;
  /** The share of the signing fee a provider pays itself in a town (1 when missing). */
  signingShare?(sim: Simulation, town: string): number;
  /** What the grid company's bonuses make a computer-run provider do each month, after its own plans. */
  steer?(sim: Simulation, c: Company): Action[];
  // The grid company's own books. The scripted grid company keeps none; the player's does (dso.ts).
  /** Every hour, after the markets have run. */
  hour?(sim: Simulation): void;
  /** On the first of each month, after that month's tenders. */
  monthStart?(sim: Simulation): void;
  /** At the close of each year, before the towns' yearly counters are reset. */
  yearEnd?(sim: Simulation): void;
  /** Load that had to be cut in a town this hour, MW. */
  shed?(sim: Simulation, t: TownState, mw: number): void;
  /** Paid to flexibility providers in a town: a season's availability when the tender clears, or an hour's activation, kr. */
  flexPaid?(sim: Simulation, t: TownState, kr: number): void;
}

/** The grid company of the FSP game: it reinforces a town after a winter with too many hours it could not serve,
 * and once local markets are allowed it tenders where last season's loading ran high. */
export const scriptedGrid: GridOperator = {
  orderReinforcement: (sim, t) => (t.unservedHoursYear > D.DSO.reinforceAfterUnservedHours ? sim.year + 1 + D.DSO.reinforceLeadYears : undefined),
  tenderNeed: (sim, t) => (sim.reformOpen('local') && t.seasonMaxLoading > D.LOCAL_MARKET.openAboveLoading ? Math.max(1, (t.seasonMaxLoading - D.LOCAL_MARKET.openAboveLoading) * t.limitMw * 1.2) : 0),
  tenderCeiling: () => D.LOCAL_MARKET.krPerMwSeason,
  // Stops connecting new load once the design peak passes the transformer limit by a margin.
  designPeak: (sim, t) => Math.min(t.spec.peakMw * Math.pow(1 + t.spec.growth, sim.year - D.START_YEAR), t.limitMw * D.DSO.connectionCapOverLimit),
};
