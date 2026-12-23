// Rivals that fight back. From 2019 a player who is clearly ahead meets an organised answer: the strongest rival gets investors behind
// it, later it buys the next strongest, and every spring it goes after the town that earns you most. Only a hand-run company is chased.
import { loc } from '../i18n/i18n.ts';
import * as D from './data.ts';
import type { Company, Simulation } from './sim.ts';

export const CHASE = {
  /** Never before this year. */ from: 2019,
  /** You are "ahead" when your value is this many times the strongest rival's, and at least this much, kr. */ ahead: 1.25, minValue: 7_000_000,
  /** Bank credit the investors stand behind, as a share of your value and never less than min. Credit, not cash: it is worth nothing until it is used. */ backing: { share: 0.5, min: 8_000_000 },
  /** From this year the leading rival may buy the next one, if you are this far ahead of it. */ merger: { from: 2021, ahead: 1.4 },
  /** Customers it courts in the town it picks each spring: the first year, and how many more each year after. */ raid: { month: 2, first: 2, perYear: 0.5, max: 5, loyal: 0.35 },
} as const;
/** Kept on the simulation: plain data, so it saves as it is. */
export interface ChaseState { /** The rival leading the chase, and since when. */ leader?: string; since?: number; merged?: string; /** Town picked this spring. */ target?: string; targetYear?: number }

const rivalsOf = (sim: Simulation): Company[] => sim.companies.filter((c) => c.bot && sim.active(c)).sort((a, b) => sim.companyValue(b) - sim.companyValue(a));

/** Each January: does somebody take up the chase, and does it grow by buying? Returns the news to print; merge carries out a purchase. */
export function chaseJanuary(sim: Simulation, me: Company, st: ChaseState, merge: (buyer: Company, target: Company) => void): string[] {
  const out: string[] = []; if (sim.year < CHASE.from) return out;
  const value = sim.companyValue(me); let rivals = rivalsOf(sim); if (!rivals.length) { st.leader = undefined; return out; }
  let lead = rivals.find((c) => c.id === st.leader);
  if (!lead) {
    if (value < CHASE.minValue || value < CHASE.ahead * sim.companyValue(rivals[0])) return out;
    lead = rivals[0]; st.leader = lead.id; st.since = sim.year; lead.aggression = Math.max(3, lead.aggression * 2);
    out.push(loc`Investors back ${lead.name}: "${me.name} should not have this market to itself." It now has the money to bid for the big projects and to court your customers.`);
  }
  // The investors keep pace with you, so the chase does not end when you double your value.
  const credit = Math.round(Math.max(CHASE.backing.min, CHASE.backing.share * value) / 100_000) * 100_000;
  if (credit > lead.ease.credit) { lead.creditLine += credit - lead.ease.credit; lead.ease.credit = credit; }
  if (!st.merged && sim.year >= CHASE.merger.from && rivals.length > 1 && value > CHASE.merger.ahead * sim.companyValue(lead)) {
    const target = rivals.find((c) => c !== lead)!; st.merged = target.id; merge(lead, target);
    out.push(loc`${lead.name} buys ${target.name} with its investors' money. Customers, batteries and people move into one company, and there is one rival fewer to undercut it.`);
  }
  return out;
}

/** The town where your customers earn most, which has at least two of them. */
export function raidTown(sim: Simulation, me: Company): string | undefined {
  const worth = (id: string): number => D.SITE_TYPES.reduce((n, a) => n + me.holdings[id][a] * Math.max(0, sim.estimateYearly(id, a, me)), 0);
  return D.TOWNS.map((t) => t.id).filter((id) => D.SITE_TYPES.reduce((n, a) => n + me.holdings[id][a], 0) >= 2).sort((a, b) => worth(b) - worth(a))[0];
}
export const raidSize = (sim: Simulation, st: ChaseState): number => Math.min(CHASE.raid.max, Math.floor(CHASE.raid.first + CHASE.raid.perYear * (sim.year - (st.since ?? sim.year))));
