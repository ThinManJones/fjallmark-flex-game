// Numbers for the grid company (DSO) game. Fictional, but shaped like the Swedish setup the Flexnavet wiki
// describes: a revenue cap set per four-year period, a return on the grid's value that favours copper,
// flexibility costs that pass through once the regulator approves the products, a quality incentive on
// outage minutes, and a subscription to the national grid with steep overrun fees.

/** Regulatory periods, by first year. The run holds three whole periods and the start of a fourth. */
export const PERIODS = [2012, 2016, 2020, 2024];
export const periodOf = (year: number): number => PERIODS.filter((p) => p <= year).pop() ?? PERIODS[0];

/** Allowed real return on the grid's value, per period. It falls in 2020, the way Sweden's did before the courts raised it. */
export const WACC: Record<number, number> = { 2012: 0.06, 2016: 0.05, 2020: 0.035, 2024: 0.05 };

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
  startDebtShare: 0.62,
  debtLimitShare: 0.8,
  /** Over the limit for this many month ends in a row: bankrupt. */
  monthsOverLimitToBankrupt: 3,
  /** Running costs the regulator allows per customer and year at the start; the allowance shrinks by the efficiency requirement each year of a period. */
  opexPerCustomer: 1_200,
  efficiencyPerYear: 0.01,
  /** Billing more than the cap by more than this share over a period is clawed back, with a penalty on the excess. */
  billingTolerance: 0.05,
  clawbackPenalty: 0.1,
  /** The owners take this share of each year's cash surplus (tariffs less running costs, interest and reinvestment) as a dividend. */
  dividendShare: 0.7,
  /** New load is connected each January up to this share of a town's transformer limit, plus the flexibility secured there. The player may set it within the bounds. */
  connectShare: 1.0, connectMin: 0.9, connectMax: 1.15,
  /** The player may bill between these shares of the expected cap. */
  tariffMin: 0.85,
  tariffMax: 1.15,
} as const;

export type CrewLevel = 'lean' | 'normal' | 'strong';
export const CREWS: Record<CrewLevel, { label: string; opex: number; outage: number }> = {
  lean: { label: 'Lean', opex: 0.88, outage: 1.5 },
  normal: { label: 'Normal', opex: 1, outage: 1 },
  strong: { label: 'Strong', opex: 1.12, outage: 0.65 },
};

/** A new transformer for a town: a fixed part and a part per MW added. Ready in January, leadYears after the year it is ordered. */
export const REINFORCE = { fixedKr: 40_000_000, perMwKr: 4_000_000, leadYears: 3, factor: 1.3 };
export const reinforceCost = (limitMw: number): number => REINFORCE.fixedKr + REINFORCE.perMwKr * limitMw * (REINFORCE.factor - 1);

/** Subscription to Riksnätet, per kW and year, and the overrun fee per MWh by the hour of overrun that day (CoordiNet's 560 / 1,400 / 2,800). */
export const SUBSCRIPTION = { krPerKwYear: 150, overrunKrPerMwh: [560, 1_400, 2_800] };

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

/** Storms: chance per day by month (Jan..Dec), heaviest in October and November (SMHI's list of named storms). */
export const STORMS = {
  dailyChance: [0.008, 0.005, 0.003, 0.001, 0.001, 0.001, 0.002, 0.002, 0.004, 0.016, 0.016, 0.008],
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
  /** Mean and spread of owners' value at the end as a multiple of equity at the start, average bill per customer (kr/yr),
   * minutes without power per customer and year, share of wanted load left waiting. */
  value: [2.35, 0.2], bill: [3_000, 60], saidi: [115, 20], queue: [0.06, 0.025],
  /** Points per dimension: 25 for the peer average plus this many for each spread better, within 0 to 50. */
  pointsPerSpread: 10,
};

/** When the regulator starts passing approved flexibility costs straight through the cap (drawn around this year). */
export const FLEX_PASS_THROUGH = { baseYear: 2021, spreadMonths: 12 };
