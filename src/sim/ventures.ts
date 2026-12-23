// The big projects of the late game: six one-off deals between 2019 and 2024, each too large for the first years' money.
// You bid once, against your rivals and an outside fund. The winner earns from it every month, and the stake loses value with age.
// Only a hand-run company is asked, so a run played by scripts is the same as before.
import * as D from './data.ts';
import { crisisLevel } from './lategame.ts';
import { Rng } from './rng.ts';
import type { Company, Simulation } from './sim.ts';

export interface VentureSpec {
  id: string; name: string; /** Offered on the first of this month (0 = January). */ year: number; month: number;
  /** List price, kr. */ price: number;
  /** Yearly income in an ordinary year, as a share of the list price. */ yields: number;
  /** Share of its value the stake loses each year. */ fades: number;
  /** Months from the deal until it earns. */ months: number;
  who: D.Speaker; quote: string; about: string;
  /** What makes it worth more in the right hands: the words, and whether a company has it. */
  fit: { label: string; plus: number; has: (sim: Simulation, c: Company) => boolean };
  /** What moves the income from year to year: the words for the card, and the factor right now. */
  swing: { label: string; now: (sim: Simulation) => number };
}
/** A big project a company owns. */
export interface Venture { id: string; paid: number; boughtHour: number; readyHour: number }
export interface VentureView { id: string; name: string; value: number; yearly: number; readyHour: number; ready: boolean; owner: string; fits: boolean; swing: string }

const M = 1e6;
const crisis = (sim: Simulation): number => crisisLevel(sim.year * 12 + sim.month);
const water = (sim: Simulation): number => sim.water[Math.max(0, (sim.month >= D.HYDRO.meltMonth ? sim.year : sim.year - 1) - D.START_YEAR + 1)] ?? 0.55;

export const VENTURES: VentureSpec[] = [
  { id: 'ferries', name: 'Ferry quay chargers', year: 2019, month: 3, price: 4 * M, yields: 0.27, fades: 0.1, months: 4,
    who: { icon: 'ev', label: 'The ferry company' }, quote: 'The boats go electric in the summer. Somebody has to charge them without blowing the fuses.',
    about: 'Ten years of steering the chargers for the electric ferries.',
    fit: { label: 'charger or heat pump customers', plus: 0.3, has: (sim, c) => sim.count(c, 'ev') + sim.count(c, 'heatpump') >= 3 },
    swing: { label: 'Steady income, whatever the markets do.', now: () => 1 } },
  { id: 'datacentre', name: 'Data centre standby power', year: 2020, month: 2, price: 7 * M, yields: 0.31, fades: 0.14, months: 5,
    who: { icon: 'bolt', label: 'The data centre\'s energy manager' }, quote: 'We have batteries for a power cut that never comes. I would like them to earn their keep.',
    about: 'The right to run the data centre\'s standby batteries in the frequency reserve.',
    fit: { label: 'fast prequalification', plus: 0.25, has: (sim, c) => sim.has(c, 'fastPrequal') },
    swing: { label: 'Rich while the frequency reserve is short of sellers, thin once it fills up.', now: (sim) => (sim.year <= 2022 ? 1.15 + 0.5 * crisis(sim) : sim.year === 2023 ? 0.85 : 0.6) } },
  { id: 'boiler', name: 'District heating boiler', year: 2021, month: 1, price: 12 * M, yields: 0.31, fades: 0.09, months: 6,
    who: { icon: 'heatpump', label: 'The district heating works' }, quote: 'When power is cheap we heat the town with it. When it is dear we burn wood chips. You tell us which.',
    about: 'Half of an electric boiler that heats the town when power is cheap.',
    fit: { label: 'forecasts and baselines', plus: 0.25, has: (sim, c) => sim.has(c, 'forecasting') },
    swing: { label: 'Earns on cheap power, and almost nothing while power is dear.', now: (sim) => 1.1 - 0.9 * crisis(sim) } },
  { id: 'turbine', name: 'A turbine at the dam', year: 2022, month: 1, price: 18 * M, yields: 0.26, fades: 0.06, months: 5,
    who: { icon: 'bolt', label: 'Fjällkraft\'s finance director' }, quote: 'We are rebuilding turbine three and would rather share the bill than borrow at these rates.',
    about: 'A share in a rebuilt turbine, paid by the water that runs through it.',
    fit: { label: 'the dispatch chief\'s trust', plus: 0.3, has: (_sim, c) => (c.hydro?.goodwill ?? 0) >= D.HYDRO.hint.from },
    swing: { label: 'Earns most in wet years and when power is dear.', now: (sim) => 0.65 + 0.6 * water(sim) + 0.8 * crisis(sim) } },
  { id: 'park', name: 'Battery park by the hub', year: 2023, month: 1, price: 24 * M, yields: 0.29, fades: 0.15, months: 8,
    who: { icon: 'battery', label: 'A developer short of money' }, quote: 'The foundations are poured, the containers are at sea, and my bank has stopped answering.',
    about: 'Twelve megawatts of half-built batteries, sold before they are finished.',
    fit: { label: 'automated balancing', plus: 0.35, has: (sim, c) => sim.has(c, 'trading') },
    swing: { label: 'The reserve is crowded by now, so it lives on trading. Batteries lose value fast.', now: () => 0.9 } },
  { id: 'steel', name: 'Hydrogen for the steelworks', year: 2024, month: 1, price: 32 * M, yields: 0.26, fades: 0.04, months: 9,
    who: { icon: 'industry', label: 'The steelworks\' board' }, quote: 'The electrolyser will be the largest load in the region. We want one partner to run it, not five.',
    about: 'A stake in the plant that makes hydrogen when power is cheap, with a twenty-year contract.',
    fit: { label: 'four industrial customers', plus: 0.25, has: (sim, c) => sim.count(c, 'industry') >= 4 },
    swing: { label: 'Slow to start, but it keeps its value.', now: () => 1 } },
];
export const ventureSpec = (id: string): VentureSpec => VENTURES.find((v) => v.id === id)!;

/** What a bid pays, against the list price. */
export const BIDS = [{ key: 'list', factor: 1, label: 'List price' }, { key: 'more', factor: 1.15, label: '15% more' }, { key: 'win', factor: 1.35, label: '35% more' }] as const;
/** What the others are ready to pay, against the list price: a rival between lo and hi, the fund a little less. The rival leading the chase (fightback.ts) goes higher. */
const RIVAL = { lo: 0.85, hi: 1.25 }, FUND = { lo: 0.75, hi: 1.12 }, CHASER = 0.12;
export const FUND_NAME = 'a pension fund';

/** What a stake would fetch today, kr. It fades from the day it was bought, on the list price, whatever was paid. */
export function ventureValue(sim: Simulation, v: Venture): number { const S = ventureSpec(v.id); return S.price * Math.pow(1 - S.fades, (sim.hour - v.boughtHour) / 8760); }
/** Income a year at today's conditions, kr. */
export function ventureYearly(sim: Simulation, c: Company, id: string): number { const S = ventureSpec(id); return S.price * S.yields * S.swing.now(sim) * (S.fit.has(sim, c) ? 1 + S.fit.plus : 1); }
export const venturesValue = (sim: Simulation, c: Company): number => (c.ventures ?? []).reduce((n, v) => n + ventureValue(sim, v), 0);

interface Bidder { c?: Company; lo: number; hi: number }
/** Who else wants it: rivals that can raise the list price, and the fund. */
function bidders(sim: Simulation, S: VentureSpec): Bidder[] {
  const out: Bidder[] = [{ ...FUND }];
  for (const c of sim.companies) {
    if (!c.bot || !sim.active(c)) continue; const purse = (c.cash + 0.85 * sim.creditLimit(c)) / S.price; if (purse < 1) continue;
    const up = sim.chase.leader === c.id ? CHASER : 0;
    out.push({ c, lo: RIVAL.lo + up, hi: Math.min(purse, RIVAL.hi + up) });
  }
  return out;
}
/** The chance that nobody goes above this level. */
const chanceAt = (list: Bidder[], level: number): number => list.reduce((p, b) => p * Math.min(1, Math.max(0, (level - b.lo) / Math.max(0.01, b.hi - b.lo))), 1);

const mkr = (n: number): string => `${(n / M).toFixed(1).replace(/\.0$/, '')} Mkr`;
const monthName = (hour: number): string => { const M12 = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']; return `${M12[Math.min(11, Math.floor((hour % 8760) / 730))]} ${D.START_YEAR + Math.floor(hour / 8760)}`; };

/** The decision card for one project. */
export function ventureCard(sim: Simulation, c: Company, id: string, incidentId: number): D.Incident {
  const S = ventureSpec(id); const list = bidders(sim, S); const fits = S.fit.has(sim, c);
  return { id: incidentId, kind: 'venture', venture: id, startHour: sim.hour, deadlineHour: sim.hour + 24 * 14, tone: 'chance', who: S.who, quote: S.quote,
    title: `Big project: ${S.name}`, text: `${S.about} ${S.swing.label}`,
    deal: { price: S.price, yearly: ventureYearly(sim, c, id), from: monthName(sim.hour + S.months * 730), end: S.price * Math.pow(1 - S.fades, D.END_YEAR + 1 - S.year - S.month / 12),
      fit: fits ? `You have ${S.fit.label}: ${Math.round(S.fit.plus * 100)}% more income, counted here.` : `With ${S.fit.label} it earns ${Math.round(S.fit.plus * 100)}% more.`, fits, others: list.map((x) => x.c?.name ?? FUND_NAME).reverse() },
    options: [
      { key: 'pass', label: 'Stay out', detail: 'Whoever bids most of the others gets it.', fallback: true },
      ...BIDS.map((x) => ({ key: x.key, label: x.label, cost: Math.round(S.price * x.factor), odds: Math.round(chanceAt(list, x.factor) * 100),
        detail: x.key === 'list' ? 'You pay only if you win.' : `${mkr(S.price * (x.factor - 1))} over its value, paid only if you win.` })),
    ] };
}

/** Holds the auction. level: what the player bid against the list price, or 0. Returns who won and what they pay. */
export function auction(sim: Simulation, rng: Rng, id: string, level: number): { winner?: Company; you: boolean; fund: boolean; price: number } {
  const S = ventureSpec(id); let top: Bidder | undefined, high = 0;
  for (const b of bidders(sim, S)) { const x = b.lo + (b.hi - b.lo) * rng.next(); if (x > high) { high = x; top = b; } }
  if (level > 0 && level >= high) return { you: true, fund: false, price: Math.round(S.price * level) };
  return { you: false, winner: top?.c, fund: !!top && !top.c, price: Math.round((S.price * high) / 1000) * 1000 };
}

/** The projects as the player sees them on the rivals and assets pages: who owns each, and what it earns for them. */
export function ventureViews(sim: Simulation): VentureView[] {
  return sim.companies.filter((c) => sim.active(c)).flatMap((c) => (c.ventures ?? []).map((v) => { const S = ventureSpec(v.id);
    return { id: v.id, name: S.name, value: ventureValue(sim, v), yearly: ventureYearly(sim, c, v.id), readyHour: v.readyHour, ready: v.readyHour <= sim.hour, owner: c.id, fits: S.fit.has(sim, c), swing: S.swing.label }; }));
}
