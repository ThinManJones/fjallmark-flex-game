// Reading the grid company's closed years: costs, results and the loan year by year (no rules here, only sums).
import type { DsoYear } from './dso.ts';

/** Costs of a year, kr: running the grid, interest, storms and flexibility (new transformers are investments, not costs). */
export const yearCosts = (y: DsoYear): number => y.opex + y.reinvest + y.interest + y.flex + y.storms + y.compensation + (y.penalty ?? 0);
/** A year's result, kr. */
export const yearResult = (y: DsoYear): number => y.tariffs + y.fees - yearCosts(y);
/** The loan at the end of each year, kr, ending at `now`. Years closed before it was written down are worked back from the money that moved. */
export function loanHistory(years: DsoYear[], now: number): number[] {
  const out: number[] = []; let after = now;
  for (let i = years.length - 1; i >= 0; i--) { out[i] = years[i].debt ?? after; after = out[i] + yearResult(years[i]) - years[i].capex; }
  return out;
}
