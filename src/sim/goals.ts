// Goals from the board: three open targets at a time for the company run by a person, each with a deadline and a reward.
// Pure rules here; sim.ts calls boardGoals() once a month and pays out. Rivals never get goals.
import { loc } from '../i18n/i18n.ts';
import type { Simulation, Company } from './sim.ts';
import * as D from './data.ts';

export type GoalUnit = 'MW' | 'kr' | 'n' | 'flag';
export interface Perk { signs?: number; interest?: number; fees?: number }
/** One open goal, kept on the company. deadline is a month index (year × 12 + month): the goal fails once that month has passed. */
export interface Goal { id: string; title: string; text: string; set: number; deadline: number; now: number; target: number; unit: GoalUnit; reward: number; perk?: Perk; /** Penalties booked up to the start of the winter (winter goal only). */ mark?: number; winterYear?: number }
export interface GoalView { id: string; title: string; text: string; now: number; target: number; unit: GoalUnit; reward: number; perk?: string; due: string; monthsLeft: number }

interface Spec {
  id: string; title: string; text: string; unit: GoalUnit; target: number;
  /** Months from when it is set until the deadline; 'year' = end of the current year (next year if set after June). */
  months: number | 'year';
  /** Reward in kr, before the era factor. */ reward: number; perk?: Perk;
  /** Offered only after these goals are done. */ after?: string[];
  eligible?: (s: Simulation, c: Company) => boolean;
  /** Progress measured now. For year-end goals (yearEnd true) it is read on 1 January for the year that just ended. */
  measure: (s: Simulation, c: Company, g: Goal) => number;
  yearEnd?: boolean;
  /** Lower is better (e.g. penalties): done when measure ≤ target at the deadline. */
  atDeadline?: boolean;
}

const led = (c: Company, year: number, k: string) => (c.ledger[year] as unknown as Record<string, number> | undefined)?.[k] ?? 0;
const yearResult = (c: Company, year: number) => Object.values((c.ledger[year] ?? {}) as Record<string, number>).reduce((n, v) => n + v, 0);
const towns = (c: Company) => D.TOWNS.filter((t) => D.ASSET_TYPES.some((a) => c.holdings[t.id][a] > 0)).length;
const serving = (c: Company) => new Set(D.TOWNS.flatMap((t) => D.ASSET_TYPES.filter((a) => c.holdings[t.id][a] > 0).map((a) => c.assign[t.id][a]))).size;
const winterWon = (s: Simulation, c: Company) => (s.winterAlloc.FM3[c.id] ?? 0) + (s.winterAlloc.FM4[c.id] ?? 0);
const localWon = (s: Simulation, c: Company) => s.towns.reduce((n, t) => n + (t.alloc[c.id] ?? 0), 0);
const rank = (s: Simulation, c: Company) => s.companies.filter((x) => s.active(x)).sort((a, b) => s.companyValue(b) - s.companyValue(a)).indexOf(c) + 1;
const MARKETS = ['winter', 'fast', 'local', 'conditional', 'arbitrage'];

export const GOALS: Spec[] = [
  { id: 'mw10', title: loc('Sign your first 10 MW'), text: loc('The board wants proof that customers will sign. Hold 10 MW of working flexibility.'), unit: 'MW', target: 10, months: 'year', reward: 250_000, measure: (s, c) => s.totalMw(c) },
  { id: 'towns3', title: loc('Work in three towns'), text: loc('One town is a pilot, three is a business. Hold assets in three towns.'), unit: 'n', target: 3, months: 'year', reward: 200_000, measure: (_s, c) => towns(c) },
  { id: 'winter', title: loc('Win in the winter reserve'), text: loc('Win capacity in a winter peak reserve tender. Bids are opened on 1 November.'), unit: 'MW', target: 0.1, months: 14, reward: 300_000, measure: (s, c) => winterWon(s, c) },
  { id: 'tariff1', title: loc('Earn 1 Mkr from tariff savings this year'), text: loc('Show the grid companies that peak shaving pays: 1 Mkr of tariff savings in one calendar year.'), unit: 'kr', target: 1_000_000, months: 'year', reward: 350_000, after: ['mw10'], measure: (s, c) => led(c, s.year, 'tariff') },
  { id: 'mw25', title: loc('Hold 25 MW'), text: loc('Grow the portfolio to 25 MW. The board rewards it with a larger sales budget.'), unit: 'MW', target: 25, months: 24, reward: 300_000, perk: { signs: 1 }, after: ['mw10'], measure: (s, c) => s.totalMw(c) },
  { id: 'profit', title: loc('Finish the year in profit'), text: loc('End the calendar year with a positive result. The bank lowers its rate for a company that pays its way.'), unit: 'flag', target: 1, months: 'year', reward: 200_000, perk: { interest: 0.01 }, after: ['mw10'], yearEnd: true, measure: (s, c) => (yearResult(c, s.year - 1) > 0 ? 1 : 0) },
  { id: 'clean', title: loc('A clean winter'), text: loc('Deliver every call from December to February without a single penalty, with capacity sold in the winter reserve.'), unit: 'kr', target: 0, months: 'year', reward: 400_000, eligible: (s, c) => s.month >= 9 && s.month <= 10 && winterWon(s, c) > 0, atDeadline: true, measure: (s, c, g) => Math.max(0, -(penaltiesSince(s, c, g))) },
  { id: 'towns5', title: loc('Hold assets in five towns'), text: loc('Spread the risk across the region. The board pays for a sales office that makes every signing cheaper.'), unit: 'n', target: 5, months: 24, reward: 250_000, perk: { fees: 0.1 }, after: ['towns3'], measure: (_s, c) => towns(c) },
  { id: 'team', title: loc('Hire a specialist'), text: loc('Bring in someone who knows one thing better than the founders: an operator, a seller, an analyst, a business developer or a research engineer.'), unit: 'n', target: 1, months: 12, reward: 150_000, eligible: (s) => s.year >= 2013, measure: (_s, c) => c.team.length },
  { id: 'research3', title: loc('Finish three research projects'), text: loc('Tools are what will set you apart. Have three research projects of your own done.'), unit: 'n', target: 3, months: 30, reward: 400_000, measure: (_s, c) => c.research.done.length },
  { id: 'fast', title: loc('Earn from frequency reserve'), text: loc('The TSO now buys frequency containment reserve (FCR). Earn 250 kkr from it within a year.'), unit: 'kr', target: 250_000, months: 12, reward: 400_000, eligible: (s) => s.reformOpen('fast'), measure: (s, c, g) => sinceSet(s, c, g, ['fast']) },
  { id: 'local', title: loc('Sell in a local market'), text: loc('Win megawatts in a local flexibility market run by the grid company.'), unit: 'MW', target: 0.1, months: 14, reward: 400_000, eligible: (s) => s.reformOpen('local'), measure: (s, c) => localWon(s, c) },
  { id: 'battery', title: loc('Operate a battery'), text: loc('Put a grid battery to work. It is the fastest asset on the grid.'), unit: 'n', target: 1, months: 24, reward: 500_000, eligible: (s) => s.year >= 2016, measure: (s, c) => s.count(c, 'battery') },
  { id: 'stack3', title: loc('Serve three products at once'), text: loc('Value stacking: have groups working for three different products at the same time.'), unit: 'n', target: 3, months: 18, reward: 450_000, eligible: (s) => s.year >= 2015, after: ['mw25'], measure: (_s, c) => serving(c) },
  { id: 'mw50', title: loc('Hold 50 MW'), text: loc('A portfolio of 50 MW makes you a name Riksnätet knows.'), unit: 'MW', target: 50, months: 30, reward: 600_000, perk: { signs: 1 }, after: ['mw25'], measure: (s, c) => s.totalMw(c) },
  { id: 'markets3', title: loc('Earn 3 Mkr from markets in a year'), text: loc('Reserves, local markets and trading together: 3 Mkr in one calendar year.'), unit: 'kr', target: 3_000_000, months: 'year', reward: 600_000, eligible: (s) => s.year >= 2017, measure: (s, c) => MARKETS.reduce((n, k) => n + led(c, s.year, k), 0) },
  { id: 'first', title: loc('Lead the league'), text: loc('Be the most valuable company in the region on the first of a month.'), unit: 'flag', target: 1, months: 36, reward: 700_000, eligible: (s) => s.year >= 2014 && s.companies.filter((x) => s.active(x)).length > 1, measure: (s, c) => (rank(s, c) === 1 ? 1 : 0) },
  { id: 'cond', title: loc('Sign a conditional agreement'), text: loc('Put a group under a conditional agreement where the grid is strained.'), unit: 'MW', target: 0.1, months: 18, reward: 400_000, eligible: (s) => s.reformOpen('conditional'), measure: (_s, c) => D.TOWNS.reduce((n, t) => n + D.ASSET_TYPES.reduce((m, a) => m + (c.assign[t.id][a] === 'conditional' ? c.holdings[t.id][a] * D.ASSETS[a].mw : 0), 0), 0) },
  { id: 'mw80', title: loc('Hold 80 MW'), text: loc('The largest portfolio the region has seen. The board will remember it.'), unit: 'MW', target: 80, months: 36, reward: 900_000, after: ['mw50'], measure: (s, c) => s.totalMw(c) },
  { id: 'projects3', title: loc('Own three big projects'), text: loc('Ferries, turbines, steel: hold a stake in three big projects at the same time.'), unit: 'n', target: 3, months: 30, reward: 800_000, eligible: (s) => s.year >= 2026, measure: (_s, c) => c.ventures?.length ?? 0 },
  { id: 'markets10', title: loc('Earn 10 Mkr from markets in a year'), text: loc('Reserves, local markets and trading together: 10 Mkr in one calendar year, now that everybody else sells there too.'), unit: 'kr', target: 10_000_000, months: 'year', reward: 900_000, eligible: (s) => s.year >= 2026, after: ['markets3'], measure: (s, c) => MARKETS.reduce((n, k) => n + led(c, s.year, k), 0) },
  { id: 'value150', title: loc('Be worth 150 Mkr'), text: loc('Cash, customers, batteries and projects together: a company worth 150 Mkr.'), unit: 'kr', target: 150_000_000, months: 36, reward: 1_000_000, eligible: (s) => s.year >= 2026, after: ['first'], measure: (s, c) => s.companyValue(c) },
];
const SPEC = new Map(GOALS.map((g) => [g.id, g]));

/** Penalties booked since the winter goal was set (a negative number, or 0). */
function penaltiesSince(s: Simulation, c: Company, g: Goal): number {
  const y0 = g.winterYear ?? s.year; let n = 0;
  for (let y = y0; y <= s.year; y++) n += led(c, y, 'penalties');
  return n - (g.mark ?? 0);
}
/** Income from these ledger keys since the goal was set. */
function sinceSet(s: Simulation, c: Company, g: Goal, keys: string[]): number {
  const y0 = Math.floor(g.set / 12); let n = 0;
  for (let y = y0; y <= s.year; y++) for (const k of keys) n += led(c, y, k);
  return n - (g.mark ?? 0);
}

/** Rewards grow with the era: money is worth less to a company that is larger later on. */
export const eraFactor = (year: number) => 1 + Math.max(0, year - D.START_YEAR) * 0.06;
const monthIndex = (s: Simulation) => s.year * 12 + s.month;
export const perkText = (p?: Perk) => (!p ? '' : p.signs ? loc`+${p.signs} signing a month` : p.interest ? loc`interest −${Math.round(p.interest * 100)} point` : p.fees ? loc`signing fees −${Math.round(p.fees * 100)}%` : '');

function open(s: Simulation, c: Company, spec: Spec): Goal {
  const m = monthIndex(s);
  const deadline = spec.months === 'year' ? (s.month > 6 ? s.year + 1 : s.year) * 12 + 11 : m + spec.months - 1;
  const g: Goal = { id: spec.id, title: spec.title, text: spec.text, set: m, deadline, now: 0, target: spec.target, unit: spec.unit, reward: Math.round((spec.reward * eraFactor(s.year)) / 10_000) * 10_000, ...(spec.perk ? { perk: spec.perk } : {}) };
  if (spec.id === 'clean') { g.winterYear = s.year; g.mark = led(c, s.year, 'penalties'); g.deadline = (s.year + 1) * 12 + 1; }
  if (spec.id === 'fast') g.mark = sinceSet(s, c, { ...g, mark: 0 }, ['fast']);
  if (spec.id === 'profit') g.deadline = s.year * 12 + 11;
  // No deadline after the run is over.
  g.deadline = Math.min(g.deadline, D.END_YEAR * 12 + 11);
  return g;
}

/** Monthly pass: updates progress, returns goals that were met and goals that ran out, and tops the list up to three. */
export function boardGoals(s: Simulation, c: Company, rng: () => number): { met: Goal[]; missed: Goal[]; added: Goal[] } {
  const list = (c.goals ??= []); const done = (c.goalsDone ??= []); const tried = (c.goalsTried ??= []);
  const m = monthIndex(s); const met: Goal[] = []; const missed: Goal[] = [];
  for (const g of [...list]) {
    const spec = SPEC.get(g.id); if (!spec) { list.splice(list.indexOf(g), 1); continue; }
    if (spec.yearEnd) {
      // Read on 1 January for the year just ended.
      if (s.month === 0 && Math.floor(g.deadline / 12) === s.year - 1) { g.now = spec.measure(s, c, g); (g.now >= g.target ? met : missed).push(g); }
      continue;
    }
    g.now = spec.measure(s, c, g);
    if (spec.atDeadline) { if (m > g.deadline) (g.now <= g.target ? met : missed).push(g); continue; }
    if (g.now >= g.target) met.push(g); else if (m > g.deadline) missed.push(g);
  }
  for (const g of [...met, ...missed]) list.splice(list.indexOf(g), 1);
  for (const g of met) done.push(g.id);
  const added: Goal[] = [];
  if (list.length < 3) {
    const pool = GOALS.filter((spec) => !done.includes(spec.id) && !list.some((g) => g.id === spec.id) && !missed.some((g) => g.id === spec.id)
      && (spec.after ?? []).every((id) => done.includes(id)) && (spec.eligible?.(s, c) ?? true) && (!spec.yearEnd || s.month <= 9));
    // Goals never tried come first, in list order, so the early game reads as a story; retries of missed goals come later.
    const fresh = pool.filter((spec) => !tried.includes(spec.id)); const again = pool.filter((spec) => tried.includes(spec.id));
    const pick = [...fresh, ...again.sort(() => rng() - 0.5)];
    for (const spec of pick) {
      if (list.length >= 3) break;
      // A goal already met the moment it is set is no target: skip it for now.
      const g = open(s, c, spec); if (!spec.yearEnd && !spec.atDeadline && spec.measure(s, c, g) >= spec.target) continue;
      g.now = spec.yearEnd ? 0 : spec.measure(s, c, g); list.push(g); added.push(g); if (!tried.includes(spec.id)) tried.push(spec.id);
    }
  }
  return { met, missed, added };
}

export function goalViews(s: Simulation, c: Company): GoalView[] {
  const m = monthIndex(s);
  return (c.goals ?? []).map((g) => {
    // Progress is read live, so the bar moves the moment a customer signs; the payout still waits for the monthly review.
    const spec = SPEC.get(g.id); const now = spec && !spec.yearEnd ? spec.measure(s, c, g) : g.now;
    const y = Math.floor(g.deadline / 12), mo = g.deadline % 12;
    const due = mo === 11 ? loc`end of ${y}` : `${[loc('January'), loc('February'), loc('March'), loc('April'), loc('May'), loc('June'), loc('July'), loc('August'), loc('September'), loc('October'), loc('November'), loc('December')][mo]} ${y}`;
    return { id: g.id, title: g.title, text: g.text, now, target: g.target, unit: g.unit, reward: g.reward, ...(g.perk ? { perk: perkText(g.perk) } : {}), due, monthsLeft: g.deadline - m + 1 };
  });
}

/** The lasting perks a company has won from the board, in words. */
export function goalPerks(c: Company): string[] {
  const p = c.perks; if (!p) return [];
  return [p.signs ? loc`+${p.signs} signing${p.signs > 1 ? 's' : ''} a month` : '', p.interest ? loc`interest −${Math.round(p.interest * 100)} point${p.interest > 0.015 ? 's' : ''}` : '', p.fees ? loc`signing fees −${Math.round(p.fees * 100)}%` : ''].filter(Boolean);
}
