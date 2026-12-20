// The grid company's decisions about the wires: when a town gets a new transformer, and what local
// flexibility it tenders for each winter. In the FSP game a script makes them (scriptedGrid, the game as it
// has always been). In the DSO game the player will make them, through another GridOperator.
import * as D from './data.ts';
import type { Simulation, TownState } from './sim.ts';

/** Which side of the table the player sits on: the flexibility provider (FSP) or the grid company (DSO). */
export type Role = 'fsp' | 'dso';
export const ROLE_IDS: Role[] = ['fsp', 'dso'];

export interface GridOperator {
  /** At the close of a year, after its overload hours are counted: the year a new transformer for this town is to be
   * ready (it is energised that January), or undefined to order none. Only asked while none is on order. */
  orderReinforcement(sim: Simulation, t: TownState): number | undefined;
  /** In October: MW of local flexibility to tender in this town for the coming winter, before conditional agreements
   * take their share; 0 for no tender. */
  tenderNeed(sim: Simulation, t: TownState): number;
  /** The local tender's ceiling price in this town, kr per MW and season. */
  tenderCeiling(sim: Simulation, t: TownState): number;
}

/** The grid company of the FSP game: it reinforces a town after a winter with too many hours it could not serve,
 * and once local markets are allowed it tenders where last season's loading ran high. */
export const scriptedGrid: GridOperator = {
  orderReinforcement: (sim, t) => (t.unservedHoursYear > D.DSO.reinforceAfterUnservedHours ? sim.year + 1 + D.DSO.reinforceLeadYears : undefined),
  tenderNeed: (sim, t) => (sim.reformOpen('local') && t.seasonMaxLoading > D.LOCAL_MARKET.openAboveLoading ? Math.max(1, (t.seasonMaxLoading - D.LOCAL_MARKET.openAboveLoading) * t.limitMw * 1.2) : 0),
  tenderCeiling: () => D.LOCAL_MARKET.krPerMwSeason,
};
