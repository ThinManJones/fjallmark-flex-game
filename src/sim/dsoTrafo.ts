// The transformers under the towns, for the grid company: how old each one is, how likely an old one is to break down,
// and the sizes a new one comes in. The clock starts with a grid mostly built in the sixties, seventies and eighties.
import * as D from './data.ts';
import * as G from './dsoData.ts';
import { Rng } from './rng.ts';

export type TrafoSize = G.TrafoSize;
/** A town's transformer: the year it was built, the year it was last refurbished, and the hour before which it will not break down (just repaired, or a hired one stands in). */
export interface Trafo { built: number; refurbished?: number; soundUntil?: number }

/** The same ten building years in every run, dealt out to the towns by the run's seed. */
export function dealTrafos(seed: number, towns: string[]): Record<string, Trafo> {
  const r = new Rng(seed * 6151 + 29); const left = [...G.TRAFO.builtYears];
  return Object.fromEntries(towns.map((id) => [id, { built: left.splice(Math.floor(r.next() * left.length), 1)[0] ?? 1985, soundUntil: G.TRAFO.quietStartDays * 24 }]));
}
/** Years of wear: its age, less what a refurbishment gave back. */
export const wearYears = (t: Trafo, year: number): number => Math.max(0, year - t.built - (t.refurbished ? G.TRAFO.refurbishYears : 0));
/** The chance that it breaks down within a year. */
export const breakRisk = (t: Trafo, year: number): number => Math.min(G.TRAFO.maxRisk, Math.max(0, wearYears(t, year) - G.TRAFO.soundYears) * G.TRAFO.riskPerYear);
export type Condition = 'sound' | 'ageing' | 'worn';
export const conditionOf = (t: Trafo, year: number): Condition => { const p = breakRisk(t, year); return p >= G.TRAFO.wornFrom ? 'worn' : p > 0 ? 'ageing' : 'sound'; };

export const sizeCost = (size: TrafoSize, limitMw: number): number => { const s = G.TRAFO.sizes[size]; return s.factor === 1 ? G.TRAFO.sameFixedKr + G.TRAFO.samePerMwKr * limitMw : G.reinforceCost(limitMw, s.factor); };
export const refurbishCost = (limitMw: number): number => G.TRAFO.refurbishKrPerMw * limitMw;

/** Whether a town's transformer breaks down today. Its luck hangs on the run, the day and the town alone, so nothing else in the game shifts it. */
export function breaksToday(seed: number, hour: number, month: number, index: number, risk: number): boolean {
  if (risk <= 0) return false; const w = G.TRAFO.monthWeight; const day = Math.floor(hour / 24);
  const r = new Rng((Math.imul(seed + 1, 73856093) ^ Math.imul(day + 1, 19349663) ^ Math.imul(index + 1, 83492791)) >>> 0); r.next();
  return r.next() < (risk / 365) * (w[month] * 12 / w.reduce((a, b) => a + b, 0));
}
/** The last year a limit is enough for the load that is wanted, as far as anyone can see now; undefined if it already is not. */
export function enoughTo(limitMw: number, wanted: (year: number) => number, from: number): number | undefined {
  let last: number | undefined; for (let y = from; y <= D.END_YEAR; y++) { if (wanted(y) > limitMw) break; last = y; } return last;
}
