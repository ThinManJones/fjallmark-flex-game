// How a grid company grows a town's local market. Two things keep a market thin: few customers there are flexible at all, and the
// providers sell what they have signed elsewhere. A join bonus works on the first, a provider bonus on the second.
import { loc } from '../i18n/i18n.ts';
import * as D from './data.ts';
import * as G from './dsoData.ts';
import { devIn } from './dsoForce.ts';
import type { UtilityState } from './dso.ts';
import type { Action, Company, Simulation, TownState } from './sim.ts';

type Small = 'freezer' | 'heatpump' | 'ev';
const SMALL: Small[] = ['heatpump', 'ev', 'freezer'];
const SITES = ['industry', ...SMALL] as const;

/** What a town has had: rounds of the join bonus (the sites they brought, and the hour until which signing is free), and the last winter of the provider bonus (the year it starts in). */
export interface TownBoost { rounds: number; sites: Partial<Record<Small, number>>; freeUntil: number; bonusTo?: number; /** MW of customers a flex developer has won over here. */ dev?: number }

export const joinMw = (t: TownState): number => G.JOIN_BONUS.shareOfLimit * t.limitMw;
/** The next round's price: later rounds have to persuade those who said no. */
export const joinCost = (u: UtilityState, t: TownState): number => Math.round((joinMw(t) * G.JOIN_BONUS.krPerMw * G.JOIN_BONUS.dearer ** (u.boost[t.spec.id]?.rounds ?? 0) * (u.director ? G.DIRECTORS[u.director].flexPrice ?? 1 : 1)) / 10_000) * 10_000;
/** The coming winter, or the one that is running, by the year it starts in. */
const winterOf = (sim: Simulation): number => (sim.month <= 2 ? sim.year - 1 : sim.year);
export const bonusOn = (sim: Simulation, u: UtilityState, town: string): boolean => (u.boost[town]?.bonusTo ?? 0) >= winterOf(sim);
const joining = (sim: Simulation, u: UtilityState, town: string): boolean => (u.boost[town]?.freeUntil ?? 0) > sim.hour;

export function joinBlock(sim: Simulation, u: UtilityState, town: string): string {
  if (u.bankrupt) return loc('Bankrupt'); if (!sim.reformOpen('local')) return loc('No local market yet');
  if (joining(sim, u, town)) return loc('Customers are joining'); if ((u.boost[town]?.rounds ?? 0) >= G.JOIN_BONUS.rounds) return loc('Everyone has been asked');
  return sim.year >= D.END_YEAR ? loc('Too late to pay off') : '';
}
export function bonusBlock(sim: Simulation, u: UtilityState, town: string): string {
  if (u.bankrupt) return loc('Bankrupt'); if (!sim.reformOpen('local')) return loc('No local market yet');
  if (bonusOn(sim, u, town)) return loc`Runs to March ${u.boost[town].bonusTo! + 1}`;
  return sim.year >= D.END_YEAR && sim.month > 9 ? loc('Too late to pay off') : '';
}

/** Customers come forward: the megawatts are split over the kinds of small site, and signing them costs the providers nothing for a year. */
export function startJoinBonus(sim: Simulation, u: UtilityState, t: TownState): void {
  const b = (u.boost[t.spec.id] ??= { rounds: 0, sites: {}, freeUntil: 0 }); b.rounds++; b.freeUntil = sim.hour + G.JOIN_BONUS.freeMonths * 730;
  for (const a of SMALL) b.sites[a] = (b.sites[a] ?? 0) + Math.max(1, Math.round((joinMw(t) * G.JOIN_BONUS.mix[a]) / D.ASSETS[a].mw));
}
export function startProviderBonus(sim: Simulation, u: UtilityState, t: TownState): void {
  // From November it is the next winter's tender that it can still change.
  const first = sim.month > 9 ? sim.year + 1 : sim.year; (u.boost[t.spec.id] ??= { rounds: 0, sites: {}, freeUntil: 0 }).bonusTo = first + G.PROVIDER_BONUS.winters - 1;
}

export const extraSites = (u: UtilityState | undefined, town: string, asset: string): number => u?.boost?.[town]?.sites[asset as Small] ?? 0;
/** MW of a town that could be flexible, is signed by a provider (or being connected), and was offered in the last tender. */
export function marketDepth(sim: Simulation, town: string): { couldMw: number; signedMw: number; offeredMw?: number; wonMw?: number } {
  const free = SITES.reduce((n, a) => n + (sim.year >= D.ASSETS[a].firstYear ? Math.max(0, sim.freeSites(town, a)) * D.ASSETS[a].mw : 0), 0);
  const signedMw = sim.companies.reduce((n, c) => (sim.active(c) ? n + D.ASSET_TYPES.reduce((m, a) => m + (c.holdings[town][a] + sim.pending(c, a, town)) * D.ASSETS[a].mw, 0) : n), 0);
  const last = [...sim.tenders].reverse().find((x) => x.market === 'local' && x.key === town);
  return { couldMw: free + signedMw, signedMw, ...(last ? { offeredMw: last.offers.reduce((n, o) => n + o.offeredMw, 0), wonMw: last.offers.reduce((n, o) => n + o.wonMw, 0) } : {}) };
}

/** What the bonuses make a provider do on top of its own plans, once a month: sign in the towns that pay for it, and in October bring its sites there to the local tender. */
export function steer(sim: Simulation, u: UtilityState, c: Company): Action[] {
  const out: Action[] = []; if (u.bankrupt) return out;
  for (const t of sim.towns) {
    const id = t.spec.id; const join = joining(sim, u, id) || devIn(u, id), bonus = bonusOn(sim, u, id); if (!join && !bonus) continue;
    let n = join ? G.JOIN_BONUS.signsPerMonth : G.PROVIDER_BONUS.signsPerMonth;
    for (const a of SMALL) { if (n <= 0 || sim.year < D.ASSETS[a].firstYear) continue; const k = Math.min(n, sim.freeSites(id, a)); if (k > 0) { out.push({ type: 'recruit', town: id, asset: a, count: k }); n -= k; } }
    if (!bonus || sim.month !== 9 || !t.announced) continue;
    // Providers fill the tender in turn, so nobody moves a site there that could not win.
    const planned = (o: Company, a: D.AssetType) => o.assignNext[id][a] ?? o.assign[id][a];
    let have = sim.companies.reduce((m, o) => m + (sim.active(o) ? D.ASSET_TYPES.reduce((q, a) => q + (planned(o, a) === 'local' ? o.holdings[id][a] * D.ASSETS[a].mw : 0), 0) : 0), 0);
    for (const a of [...D.ASSET_TYPES].sort((x, y) => D.ASSETS[x].mw - D.ASSETS[y].mw)) {
      if (have >= t.needMw || !c.holdings[id][a] || planned(c, a) === 'local' || sim.locked(c, id, a) || !sim.canServe(c, a, 'local')) continue;
      out.push({ type: 'assign', town: id, asset: a, product: 'local' }); have += c.holdings[id][a] * D.ASSETS[a].mw;
    }
  }
  return out;
}
