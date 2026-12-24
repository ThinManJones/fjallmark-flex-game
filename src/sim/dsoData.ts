// Numbers for the grid company (DSO) game. Fictional, but shaped like the Swedish setup the Flexnavet wiki
// describes: a revenue cap set per four-year period, a return on the grid's value that favours copper,
// flexibility costs that pass through once the regulator approves the products, a quality incentive on
// outage minutes, and a subscription to the national grid with steep overrun fees.

import { loc } from '../i18n/i18n.ts';
import type { Difficulty } from './data.ts';

/** Regulatory periods, by first year. The run holds four whole periods and the start of a fifth. */
export const PERIODS = [2012, 2016, 2020, 2024, 2028];
export const periodOf = (year: number): number => PERIODS.filter((p) => p <= year).pop() ?? PERIODS[0];

/** Allowed real return on the grid's value, per period. It falls in 2020, the way Sweden's did before the courts raised it. */
export const WACC: Record<number, number> = { 2012: 0.045, 2016: 0.04, 2020: 0.03, 2024: 0.04, 2028: 0.04 };

/** What the grid company pays on its debt, by year: cheap money until the 2022 crisis. */
export const interestRate = (year: number): number => (year < 2022 ? 0.025 : year === 2022 ? 0.04 : 0.045);

export const GRID = {
  /** Households and firms per MW of a town's peak. */
  customersPerMw: 300,
  /** The grid's value per MW of transformer limit at the start (replacement value). */
  assetKrPerMw: 5_000_000,
  /** Years over which the grid wears out; the company reinvests as much each year, so the value holds. */
  lifeYears: 40,
  /** Debt at the start as a share of the grid's value, and the most the lenders allow. */
  startDebtShare: 0.7,
  debtLimitShare: 0.8,
  /** Over the limit for this many month ends in a row: bankrupt. */
  monthsOverLimitToBankrupt: 3,
  /** Running costs the regulator allows per customer and year at the start; the allowance shrinks by the efficiency requirement each year of a period. */
  opexPerCustomer: 1_200,
  efficiencyPerYear: 0.01,
  /** New load is connected each January up to this share of a town's transformer limit, plus the flexibility secured there. The player may set it within the bounds. */
  connectShare: 1.0, connectMin: 0.9, connectMax: 1.15,
} as const;

export type CrewLevel = 'lean' | 'normal' | 'strong';
export const CREWS: Record<CrewLevel, { label: string; opex: number; outage: number }> = {
  lean: { label: loc('Lean'), opex: 0.94, outage: 1.5 },
  normal: { label: loc('Usual'), opex: 1, outage: 1 },
  strong: { label: loc('Strong'), opex: 1.06, outage: 0.65 },
};

/** A new transformer for a town: a fixed part and a part per MW added. Ready in January, leadYears after the year it is ordered. */
export const REINFORCE = { fixedKr: 40_000_000, perMwKr: 4_000_000, leadYears: 3, factor: 1.3 };
export const reinforceCost = (limitMw: number, factor = REINFORCE.factor): number => REINFORCE.fixedKr + REINFORCE.perMwKr * limitMw * (factor - 1);
/** Transformers grow old. Up to `soundYears` of age one never breaks down by itself; after that the yearly chance climbs. A new one comes in
 * three sizes: a like-for-like one is quick to get, a larger one takes as long as REINFORCE says. Refurbishing one takes years off its age, once. */
export type TrafoSize = 'same' | 'mid' | 'big';
export const TRAFO = {
  builtYears: [1966, 1970, 1973, 1977, 1981, 1985, 1988, 1992, 1997, 2003],
  soundYears: 35, riskPerYear: 0.01, maxRisk: 0.3, /** From this yearly chance it counts as worn out. */ wornFrom: 0.08, quietStartDays: 60,
  /** By month (Jan..Dec): cold and load break them. */ monthWeight: [2, 1.8, 1.3, 0.8, 0.6, 0.6, 0.6, 0.6, 0.8, 1, 1.3, 1.6],
  sizes: { same: { factor: 1, leadYears: 1 }, mid: { factor: REINFORCE.factor, leadYears: REINFORCE.leadYears }, big: { factor: 1.6, leadYears: REINFORCE.leadYears } } as Record<TrafoSize, { factor: number; leadYears: number }>,
  sameFixedKr: 20_000_000, samePerMwKr: 400_000,
  refurbishKrPerMw: 200_000, refurbishYears: 12,
};
/** A transformer that breaks down: hours before a hired one stands in, and with a repair on site instead; what each costs. After a repair it holds for a year at least. */
export const BREAKDOWN = { hours: 4, repairHours: 12, repairKr: 10_000_000, hireKr: 18_000_000, soundDays: 365 };


/** Outage minutes and the quality incentive. */
export const QUALITY = {
  /** Minutes without power per customer and year that the regulator counts as normal. */
  normMinutes: 90,
  /** Minutes lost per customer each year to ordinary faults, before storms and load shedding, with normal crews. */
  baseMinutes: 55,
  /** Kronor per customer-minute above or below the norm, and the largest adjustment as a share of the cap. */
  krPerMinute: 2,
  maxShare: 0.03,
  /** Cost to society of each MWh cut, counted against the grid company like the quality incentive. */
  shedKrPerMwh: 40_000,
};

/** Storms: chance per day by month (Jan..Dec), heaviest in October and November (SMHI's list of named storms), with thunder in high summer. */
export const STORMS = {
  dailyChance: [0.008, 0.005, 0.003, 0.001, 0.001, 0.003, 0.005, 0.004, 0.004, 0.016, 0.016, 0.008],
  towns: [1, 4] as [number, number],
  share: [0.05, 0.3] as [number, number],
  /** Hours out with normal crews; the cube makes most storms short and a few very long. */
  hours: [2, 36] as [number, number],
  /** Customers out longer than this are owed compensation. */
  compensateAfterHours: 12,
  compensationKr: 1_000,
  repairKrPerTown: 1_500_000,
};

/** Big connection requests on top of each town's steady growth: data centres, factories, depots, housing. More of them as
 * electrification picks up. Each customer pays a connection fee per MW when connected. */
export const REQUESTS = {
  perYear: (year: number): number => (year < 2016 ? 1 : year < 2020 ? 2 : 3),
  mw: [2, 18] as [number, number],
  /** Share of requests that are real; the rest are paper and withdraw after this many years in the queue (or when their turn comes). */
  realShare: 0.55, patience: [1, 4] as [number, number],
  /** Years a connected big customer takes to reach its full load. */
  rampYears: 2,
  feeKrPerMw: 1_500_000,
  /** Months they ask in (0 = January): February to October, so they meet an open desk. */
  months: [1, 9] as [number, number],
  /** The first one asks in March of the first year, is real, and does not fit: this many MW too much for the town. */
  first: { month: 2, overMw: [1, 4] as [number, number], minMw: 8 },
};

/** A pilot opens local flexibility markets in the whole region early. The platform costs money up front, and an
 * innovation grant pays part of what the pilot buys until the year local markets would have come anyway. */
export const PILOT = { fromYear: 2016, platformKr: 8_000_000, grantShare: 0.5 };

/** Lobbying the regulator for a flexibility reward in the next period's cap: a share of flex spending added on top.
 * Each attempt costs more; each may work; at each period start the copper lobby may take a step back. */
export const FLEX_LOBBY = { firstKr: 3_000_000, stepKr: 1_000_000, chance: 0.5, step: 0.1, max: 0.3, counterChance: 0.4 };

/** Other grid companies the regulator compares you with. Their results are drawn around a typical company's. */
export const PEERS = {
  names: ['Västkustens Nät', 'Norrdalens Elnät', 'Sjöbygdens Energi', 'Kustbandets Nät', 'Älvdalsnätet'],
  /** Mean and spread of value created for the owners over the whole run (kr), average bill per customer (kr/yr),
   * minutes without power per customer and year, share of wanted load left waiting. */
  value: [1_550_000_000, 150_000_000], bill: [2_380, 40], saidi: [110, 20], queue: [0.035, 0.015],
  /** Points per dimension: 25 for the peer average plus this many for each spread better, within 0 to 50. */
  pointsPerSpread: 10,
};

/** From this year the regulator covers what grid companies pay for flexibility, in full. */
export const FLEX_COVERED_FROM = 2021;

/** Decisions put to the player as cards; a card left unanswered takes its fallback when time runs out. */
export const CARDS = { requestDays: 20, stormDays: 2, coldDays: 1, matterDays: 10, breakdownDays: 2 };
/** Everyday matters (dsoMatters.ts): days from the start to the first, and from one to the next, before and after `lateFrom`. */
export const MATTER_PACE = { firstDays: [95, 125] as [number, number], gapDays: [85, 150] as [number, number], lateGapDays: [140, 230] as [number, number], lateFrom: 2017,
  /** Spare connections offered, MW. */ spareMw: [2, 5] as [number, number] };
/** The first autumn always brings one real storm: the day of the year it comes at the latest (12 November), and its hours without power. */
export const FIRST_STORM = { dayOfYear: 315, hours: [13, 20] as [number, number], towns: 3 };
/** Connecting a big customer now on a flexible agreement: it pays part of the usual fee, does not count against the room
 * in January, and is cut first on overloaded evenings, for a small compensation per MWh instead of an outage. */
export const FLEX_AGREEMENT = { feeShare: 0.5, cutKrPerMwh: 3_000, maxShareOfLimit: 0.25, /** Lawyers and studies, paid also when the customer turns out to be only on paper. */ drawUpKr: 1_000_000 };
/** Asking a big customer to pay part of a new transformer: it is ready a year sooner. Paper requests withdraw. */
export const COFUND = { share: 0.4, fasterYears: 1 };
/** Kinds of storm. `weight` is by month (Jan..Dec); hours and share multiply the usual toll; two of the `ways` are open each time. */
export type StormKind = 'gale' | 'snow' | 'ice' | 'thunder';
export type StormWay = 'crews' | 'overtime' | 'neighbour' | 'helicopter' | 'generators';
export const STORM_KINDS: Record<StormKind, { name: string; weight: number[]; hours: number; share: number; scene: string; ways: StormWay[] }> = {
  gale: { name: loc('Storm'), weight: [3, 3, 2, 1, 0, 0, 0, 1, 3, 4, 4, 3], hours: 1, share: 1, scene: loc('Trees lie over the lines.'), ways: ['crews', 'overtime', 'neighbour'] },
  snow: { name: loc('Wet snow'), weight: [2, 2, 2, 1, 0, 0, 0, 0, 0, 1, 2, 2], hours: 1.2, share: 0.75, scene: loc('Snow has bent the forest over the lines, and the roads in are blocked.'), ways: ['helicopter', 'overtime', 'crews'] },
  ice: { name: loc('Freezing rain'), weight: [1, 1, 1, 0, 0, 0, 0, 0, 0, 0, 1, 1], hours: 1.1, share: 0.9, scene: loc('Ice as thick as an arm has pulled the lines down.'), ways: ['generators', 'crews', 'neighbour'] },
  thunder: { name: loc('Lightning'), weight: [0, 0, 0, 0, 1, 1, 1, 1, 0, 0, 0, 0], hours: 0.8, share: 1.2, scene: loc('Lightning has burnt out switchgear.'), ways: ['generators', 'overtime', 'neighbour'] },
};
/** Ways to shorten a storm's outage: price per town hit, the share of the minutes saved, and the chance that it works out (1 if absent). */
export const STORM_WAYS: Record<StormWay, { krPerTown: number; cut: number; odds?: number }> = {
  crews: { krPerTown: 3_000_000, cut: 0.5 },
  /** Own crews on double shifts: how much they manage depends on how many there are (OVERTIME.cut). */
  overtime: { krPerTown: 1_000_000, cut: 0.3 },
  /** Paid only if they come. */
  neighbour: { krPerTown: 1_200_000, cut: 0.45, odds: 0.5 },
  /** Paid even if fog keeps it on the ground. */
  helicopter: { krPerTown: 2_800_000, cut: 0.65, odds: 0.7 },
  /** The lines take as long as ever, but half of those in the dark get power from a lorry meanwhile. */
  generators: { krPerTown: 2_400_000, cut: 0.4 },
};
/** Double shifts: the share saved with each size of crew; afterwards the crews are worn out, and storms last longer until they have rested. */
export const OVERTIME = { cut: { lean: 0.15, normal: 0.3, strong: 0.45 } as Record<CrewLevel, number>, tiredDays: 60, tiredHours: 1.3 };
/** Chance that a neighbour sends crews if you lent them yours since you last asked. */
export const FAVOUR_ODDS = 0.9;
/** Storms shorter than this, in hours, ask for no decision. */
export const STORM_CARD_HOURS = 6;
/** Cold-snap overloads: buy emergency flexibility at a high price for a few days, or run the transformer hot and risk a failure. */
export const COLD = { spotKrPerMwh: 9_000, days: 3, /** For a sound one; an old one adds its yearly chance of breaking down. */ hotFailChance: 0.1, failHours: 16, repairKr: 15_000_000, quietDays: 20 };
/** A bonus to homes and firms in a town that become flexible: each round brings forward this share of the transformer limit in small sites
 * (split by kind), which providers sign for free for a year. A second round costs more; after that everyone has been asked. */
export const JOIN_BONUS = { shareOfLimit: 0.08, krPerMw: 400_000, dearer: 1.6, rounds: 2, freeMonths: 12, signsPerMonth: 3, mix: { heatpump: 0.4, ev: 0.35, freezer: 0.25 } };
/** A bonus to the providers on everything they win in a town's tender, for some winters: they bring sites there that sell elsewhere, and sign more. */
export const PROVIDER_BONUS = { share: 0.25, winters: 2, signsPerMonth: 1 };
/** A peak tariff in a town: one-off price per MW of transformer limit (meters, billing, information), and the share it shaves off the peak from next year. */
export const PEAK_TARIFF = { krPerMwLimit: 150_000, cut: 0.08 };
/** The regulator's penalty for slow connections, per MW waiting at the start of a year. */
export const QUEUE_PENALTY = { krPerMwYear: 600_000 };
/** Fjällkraft's small hydro stations near the dam can run at the evening peak and hold load off the towns closest to the dam.
 * After the spring melt (June to October) the grid company may book this for the coming winter (November to March), paid up
 * front as flexibility. How much is on offer and its price follow the water: cheap after a wet melt, dear and half as much after
 * a dry one (the water is worth more held back). Booked MW count as room for new connections next January. */
export const HYDRO_SUPPORT = { towns: 3, shareOfLimit: 0.2, dryBelow: 0.35, dryShare: 0.5, wetKrPerMw: 150_000, dryKrPerMw: 450_000, fromMonth: 5, lastMonth: 9 };
/** Spring flood: after a wet melt the river rises toward a substation near the dam in May. Sandbags make a flood unlikely;
 * raising the switchgear keeps that town safe for good; waiting risks a day in the dark and a big repair. */
export const FLOOD = { days: 10, sandbagsKr: 2_000_000, sandbagChance: 0.1, raiseKr: 10_000_000, chance: [0.25, 0.6] as [number, number], hours: 24, repairKr: 20_000_000 };
/** Rushing a transformer on order: overtime and air freight, an extra share of its price that the regulator does not count as grid. Once per project, a year sooner. */
export const RUSH = { share: 0.1 };

/** Looking into a waiting big customer: how many things you may ask about before they lose patience, and the fine per MW for striking off one that was serious (it then keeps its place). */
export const VISIT = { looks: 2, wrongKrPerMw: 1_000_000 };
/** The managing director's background, picked on the title card. Each is worth about the same: a small, steady edge. */
export type DirectorPerk = 'lineman' | 'banker' | 'dealer' | 'pioneer';
export const DIRECTORS: Record<DirectorPerk, { label: string; about: string; /** Multiplier on storm hours, and on the price of refurbishing a transformer. */ storm?: number; refurbish?: number; /** Taken off the loan's interest rate. */ interest?: number;
  /** Multiplier on what big customers pay to connect, and extra things to look into. */ fees?: number; looks?: number; /** A peak tariff's share off the peak, and multiplier on the price of peak tariffs, join bonuses and a pilot market. */ peakCut?: number; flexPrice?: number }> = {
  lineman: { label: loc('Old lineman'), about: loc('You know every pole. Storm outages are a fifth shorter, and refurbishing a transformer costs half.'), storm: 0.8, refurbish: 0.5 },
  banker: { label: loc('Banker'), about: loc('The lenders trust you: the interest on the loan is 0.2 points lower, every year.'), interest: 0.002 },
  dealer: { label: loc('Deal maker'), about: loc('Big customers pay a quarter more to connect, and you may look into three things about each of them instead of two.'), fees: 1.25, looks: 1 },
  pioneer: { label: loc('Flex pioneer'), about: loc('Peak tariffs take 10% off the peak instead of 8%. Peak tariffs, join bonuses and a pilot market cost you half.'), peakCut: 0.1, flexPrice: 0.5 },
};
export const DIRECTOR_IDS = Object.keys(DIRECTORS) as DirectorPerk[];

/** Difficulty for the grid company. Medium is the game as designed; the other companies in the league live under the same regulator, so their value and bills move with it. */
export interface Level { /** Debt at the start as a share of the grid's value (the limit stays). */ startDebt: number; /** Added to the regulator's allowed return, in every period. */ wacc: number; /** Multipliers on the queue penalty, and on the price of repairs, storms and extra crews. */ queue: number; events: number; /** The league's typical company: value created (kr) and bill (kr/yr). */ peerValue: number; peerBill: number; about: string }
export const LEVELS: Record<Difficulty, Level> = {
  easy: { startDebt: 0.62, wacc: 0.005, queue: 0.5, events: 0.6, peerValue: 2_300_000_000, peerBill: 2_465, about: loc('A small loan, a kind regulator and cheap repairs. Room to learn and to make mistakes.') },
  medium: { startDebt: GRID.startDebtShare, wacc: 0, queue: 1, events: 1, peerValue: PEERS.value[0], peerBill: PEERS.bill[0], about: loc('The game as designed: building and buying flexibility at the right time pays off.') },
  hard: { startDebt: 0.72, wacc: -0.007, queue: 1.5, events: 1.3, peerValue: 600_000_000, peerBill: 2_260, about: loc('Close to the loan limit under a strict regulator. Standing still ends in bankruptcy.') },
};
