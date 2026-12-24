// World and balance data for the MVP region. Money is in kronor (kr).
// Values marked WIKI are anchored in flex-wiki (flexnavet.se); the rest are design assumptions.

import { loc } from '../i18n/i18n.ts';
import type { DirectorPerk } from './dsoData.ts';
export type AssetType = 'industry' | 'freezer' | 'genset' | 'heatpump' | 'ev' | 'battery';
export const ASSET_TYPES: AssetType[] = ['industry', 'freezer', 'genset', 'heatpump', 'ev', 'battery'];
/** Everything that is a customer's: all but the company's own batteries. */
export const SITE_TYPES = ['industry', 'freezer', 'genset', 'heatpump', 'ev'] as const;

export interface AssetSpec {
  label: string;
  mw: number;            // controllable power per site or cluster
  firstYear: number;     // general availability
  recruitCost: number;   // kr per site (batteries use BATTERY_CAPEX instead)
  share: number;         // FSP share of gross income. WIKI: 20% aggregator fee for households
  fastFactor: number;    // share of mw that counts in the frequency containment reserve (FCR) (0 = not eligible)
  fastFromYear: number;  // year the type can first be remote-controlled fast enough
  slow: boolean;         // eligible for the winter peak reserve
  tariffService: boolean;// earns the peak-tariff savings fee
  hours: number;         // how long it can sustain a local activation per day
  reliability: [number, number]; // before 2017 (phone and spreadsheet era), from 2017
  winterOnly: boolean;
  /** How much of its flexible power lands on the town's evening peak, against a flat industrial load (1). Heat pumps run hardest on
   * cold evenings and their houses hold heat for an hour or two; chargers can pause for exactly the evening hours. So a little of
   * their power cuts the transformer's peak as much as more of a factory's. WIKI: household power tariffs, smart charging. */
  peakFit?: number;
}

export const ASSETS: Record<AssetType, AssetSpec> = {
  industry: { label: loc('Industrial load'), mw: 5, firstYear: 2012, recruitCost: 400_000, share: 0.4, fastFactor: 0, fastFromYear: 9999, slow: true, tariffService: true, hours: 2, reliability: [0.85, 0.95], winterOnly: false },
  freezer: { label: loc('Freezer warehouse'), mw: 0.3, firstYear: 2012, recruitCost: 60_000, share: 0.35, fastFactor: 0.5, fastFromYear: 2017, slow: false, tariffService: true, hours: 1, reliability: [0.9, 0.97], winterOnly: false },
  // Hospitals, waterworks and phone exchanges own diesel sets that stand still all year. They run for hours and hit the evening peak whole,
  // but start too slowly for the frequency reserve, and somebody has to pay for the fuel (see FUEL_CRISIS).
  genset: { label: loc('Backup generator'), mw: 0.5, firstYear: 2014, recruitCost: 110_000, share: 0.5, fastFactor: 0, fastFromYear: 9999, slow: false, tariffService: true, hours: 4, reliability: [0.94, 0.97], winterOnly: false, peakFit: 2.4 },
  heatpump: { label: loc('Heat pump cluster (100 homes)'), mw: 0.2, firstYear: 2017, recruitCost: 100_000, share: 0.2, fastFactor: 0.3, fastFromYear: 2017, slow: false, tariffService: true, hours: 2, reliability: [0.93, 0.93], winterOnly: true, peakFit: 2.5 },
  ev: { label: loc('EV charger cluster (50 chargers)'), mw: 0.25, firstYear: 2019, recruitCost: 100_000, share: 0.2, fastFactor: 0.4, fastFromYear: 2019, slow: false, tariffService: true, hours: 2, reliability: [0.9, 0.9], winterOnly: false, peakFit: 2.2 },
  battery: { label: loc('Grid battery (owned), in 0.25 MW / 0.25 MWh modules'), mw: 0.25, firstYear: 2014, recruitCost: 0, share: 1, fastFactor: 1, fastFromYear: 2017, slow: false, tariffService: false, hours: 1, reliability: [0.99, 0.99], winterOnly: false },
};

/** A group of sites (one town, one asset type) serves exactly one product at a time. */
export type Product = 'tariff' | 'winter' | 'fast' | 'local' | 'conditional' | 'trade';
export const PRODUCTS: Product[] = ['tariff', 'winter', 'fast', 'local', 'conditional', 'trade'];
/** A label as it reads inside a sentence: lower case, with abbreviations kept. */
export const inText = (label: string): string => label.toLowerCase().replace(/\bev\b/g, 'EV').replace(/\bfcr\b/g, loc('FCR'));
export const PRODUCT_LABEL: Record<Product, string> = { tariff: loc('Tariff savings'), winter: loc('Winter peak reserve'), fast: loc('Frequency reserve (FCR)'), local: loc('Local flexibility market'), conditional: loc('Conditional agreement'), trade: loc('Trading and balancing') };
export type ResearchId = string;
export interface ResearchSpec { name: string; description: string; effect: string; /** Price with your research engineers; full = list price. */ cost: number; full?: number; months: number; availableFrom: number; requires?: ResearchId[] }
/** Latest result of one seasonal tender. bid is a fraction of the ceiling price. */
export interface TenderResult { year: number; market: 'winter' | 'local'; key: string; name: string; needMw: number; ceilingKrPerMw: number; offers: { company: string; name: string; offeredMw: number; bid: number; wonMw: number; /** MW offered beyond the single-supplier cap, which could not win. */ cappedMw?: number }[] }
export type ResearchState = 'done' | 'active' | 'available' | 'needs' | 'future' | 'standard';
export interface ResearchView { id: ResearchId; name: string; description: string; effect: string; /** Price with your research engineers; full = list price. */ cost: number; full?: number; months: number; availableFrom: number; standardFrom: number; requires: ResearchId[]; state: ResearchState; /** Open before its release year (research engineer). */ early?: boolean; /** What it would touch in the company as it stands; left out once it is in use. */ fact?: string; /** Rivals that have developed it themselves. */ rivals?: string[] }

export const START_YEAR = 2012;
export const END_YEAR = 2030; // inclusive

const byYear = (table: Record<number, number>) => (year: number): number => {
  const ys = Object.keys(table).map(Number).sort((a, b) => a - b);
  if (year <= ys[0]) return table[ys[0]];
  if (year >= ys[ys.length - 1]) return table[ys[ys.length - 1]];
  for (let i = 0; i < ys.length - 1; i++) {
    if (year >= ys[i] && year <= ys[i + 1]) {
      const f = (year - ys[i]) / (ys[i + 1] - ys[i]);
      return table[ys[i]] + f * (table[ys[i + 1]] - table[ys[i]]);
    }
  }
  return table[ys[0]];
};

/** Battery price, kr per 1 MW / 1 MWh unit. Assumption. */
export const batteryCapex = byYear({ 2014: 12_000_000, 2017: 8_000_000, 2019: 6_000_000, 2021: 4_500_000, 2023: 3_800_000, 2026: 2_800_000, 2030: 2_200_000 });
export const BATTERY_UPKEEP = 100_000; // kr per year per MW
/** Batteries are counted in modules of this many MW (and MWh): holdings, orders, plots and incidents count modules. Prices, upkeep, resale, leases and cables are quoted per MW. */
export const MODULE_MW = 0.25;
export const MODULES_PER_MW = 4;
/** Sizes a person can order: a small battery costs more per MW, a large one less. */
export const BATTERY_SIZES = [
  { id: 'small', label: loc('Small'), modules: 1, priceFactor: 1.25 },
  { id: 'standard', label: loc('Standard'), modules: 4, priceFactor: 1 },
  { id: 'large', label: loc('Large'), modules: 8, priceFactor: 0.92 },
] as const;
/** Price of one order of this many modules, kr (before any cable). */
export const batteryOrderCost = (year: number, modules: number): number => modules * MODULE_MW * batteryCapex(year) * (modules >= 8 ? 0.92 : modules >= 4 ? 1 : 1.25);
/** What a used, operating battery fetches when sold, kr per MW. */
export const batteryResale = (year: number): number => 0.45 * batteryCapex(year);
/** Ending a customer contract early costs this share of the signing cost. */
export const RELEASE_FEE_SHARE = 0.2;

/** Frequency reserve: unsaturated value in kr per MW per year. WIKI: ~4.5M theoretical at 2021-23 prices. */
export const fastReserveBase = byYear({ 2017: 1_500_000, 2018: 1_800_000, 2019: 2_200_000, 2020: 2_800_000, 2021: 3_500_000, 2026: 3_500_000 });
/** Year the frequency reserve opens in a game without regulatory uncertainty; each game draws its own date around it (see REFORMS). */
export const FAST_RESERVE_OPENS = 2017;
export type ReformId = 'fast' | 'local' | 'conditional';
/** Market reforms. Each game draws the real date within spreadMonths of the base year; companies only ever see the nearest year. */
export const REFORMS: Record<ReformId, { name: string; short: string; baseYear: number; opened: string }> = {
  fast: { name: loc('Frequency reserve opens to batteries and loads'), short: loc('the frequency reserve'), baseYear: 2017, opened: loc('Riksnätet opens the frequency containment reserve (FCR) to batteries, and to aggregated loads that pass prequalification.') },
  local: { name: loc('Local flexibility markets'), short: loc('local flexibility markets'), baseYear: 2019, opened: loc('Grid companies may now buy local flexibility where transformers run hot.') },
  conditional: { name: loc('Conditional connection agreements'), short: loc('conditional agreements'), baseYear: 2022, opened: loc('Grid companies may now sign conditional agreements (villkorade avtal) where transformers are strained: a fixed fee for accepting curtailment on their signal, and a smaller need to buy on the local market.') },
};
/**
 * Conditional agreements (villkorade avtal, flexible connection agreements). WIKI: the customer pre-commits to curtailment on the grid company's
 * signal in return for a cheaper or larger connection; the local market is used first and the agreement is the unpaid backstop; missing a call is fined.
 * krPerMwYear is the fixed fee shared with the customer. relief is the share of conditional MW the grid company deducts from what it tenders locally.
 */
export const CONDITIONAL = { krPerMwYear: 160_000, relief: 0.7, minLoading: 0.85, penaltyKrPerMwh: 25_000, maxCallHoursPerDay: 3, minTenderMw: 0.5 };
export const REFORM_IDS = Object.keys(REFORMS) as ReformId[];
/** Lobbying moves a reform that has not opened yet. Each attempt by the same company costs more; nobody can push a date further than maxShiftMonths from its base year. */
export const LOBBY = { spreadMonths: 12, firstCost: 600_000, costStep: 200_000, shiftMonths: [3, 9] as [number, number], maxShiftMonths: 24 };
export const lobbyCost = (timesBefore: number): number => LOBBY.firstCost + LOBBY.costStep * timesBefore;
export const FAST_RESERVE_NEED_MW = 60;       // regional share of the TSO need. WIKI: need is flat over time
export const FAST_SATURATION_EXPONENT = 1.3;
/** Frequency reserve supply from everyone who is not a modelled company (hydro, other batteries), MW. WIKI: ~8x overhang by 2026. */
export const backgroundFastSupply = byYear({ 2017: 5, 2018: 10, 2019: 15, 2020: 22, 2021: 35, 2022: 55, 2023: 95, 2024: 170, 2025: 260, 2026: 350, 2030: 450 });
export const DISTURBANCES_PER_YEAR = 35;      // events that call the frequency reserve
export const FAST_PENALTY_HOURS = 24;         // a failed MW loses this many hours of availability pay

/** Winter peak reserve: seasonal tender for slow loads, Dec-Feb. Assumption. */
/** The reserve is bought per zone: the south (FM4) is the deficit area and buys most. */
export const WINTER_RESERVE = { mwBought: 24, mwBoughtByZone: { FM3: 6, FM4: 18 } as Record<'FM3' | 'FM4', number>, krPerMwSeason: 400_000, activationKrPerMwh: 2_000, penaltyKrPerMwh: 5_000, scarcityLoadRatio: 0.9,
  /** No company may win more than this share of a zone's need: the system operator will not depend on one supplier. */
  maxShare: 0.6,
  /** Fjällkraft's reserve power plants offer the whole need in every tender. Their price drifts from year to year between these bounds (fractions of the ceiling) and is only known once the tender is held. */
  incumbent: { id: 'incumbent', name: loc('Fjällkraft reserve plants'), start: 0.85, min: 0.62, max: 0.97, drift: 0.08 },
  /** How far under last year's incumbent price a company should expect to bid to win. */
  expectedDiscount: 0.06 };
/** Peak-tariff savings service, kr per MW per year gross. Assumption. */
export const TARIFF_SAVING_KR_PER_MW_YEAR = 260_000;
/** Peak shaving is worth more where the transformer is strained. Input: last year's highest loading (1 = at the limit). */
export const gridValue = (peakLoading: number): number => Math.min(2, Math.max(0.1, (peakLoading - 0.7) / 0.2));
/** Yearly cost per signed site for control equipment, metering and customer care, kr. */
export const SERVICE_COST: Record<AssetType, number> = { industry: 40_000, freezer: 10_000, genset: 20_000, heatpump: 12_000, ev: 10_000, battery: 0 };
/** Diesel in the energy crisis: the running cost of a backup generator rises by this many times itself at its worst. */
export const FUEL_CRISIS = 1.5;
/** What the news says in January of the year a new kind of customer can be signed. */
export const NEW_CUSTOMERS: Partial<Record<AssetType, string>> = {
  genset: loc('New customers: after a long autumn storm, hospitals, waterworks and phone exchanges may let their backup generators run for the grid as well. They sit idle all year and can cut a strained evening for hours, but they drink diesel.'),
  heatpump: loc('New customers: heat pumps with a control box are now common enough that housing co-ops can be signed a hundred homes at a time.'),
  ev: loc('New customers: charging depots and car parks with fifty chargers or more are open to being steered.'),
};
/** Months from signature (or order) until the asset earns: installation, prequalification and testing; delivery and grid connection for batteries. */
export const leadMonths = (asset: AssetType, year: number): number =>
  asset === 'battery' ? (year < 2020 ? 12 : 9) : { industry: 6, freezer: 3, genset: 4, heatpump: 4, ev: 3 }[asset] - (year >= 2020 ? 1 : 0);
/** Chance that the prequalification test fails once, which costs a retest. */
export const QUALIFY = { failChance: [0.3, 0.12], retestMonths: 2 };
/**
 * Now and then a new industrial site or freezer warehouse asks whether you will fit the meter and run the test yourselves
 * (hand-run company only). Doing it saves part of the signing fee: all of it for a clean job, half for a fiddly one; a botched
 * job fails the test. Scores come from the mini games in the browser (0..1).
 */
/** Do-it-yourself qualification jobs (hand-run company only): how often a new group offers one, and the fee kept per site
 * (per 0.25 MW module for batteries: 80 kkr a MW for running the frequency reserve test yourselves). */
export const QUALJOB = { chance: { industry: 0.5, freezer: 0.35, battery: 0.5, ev: 0.4 } as Record<string, number>, save: { industry: 120_000, freezer: 20_000, battery: 20_000, ev: 25_000 } as Record<string, number>, clean: 0.75, pass: 0.4 };

/** Local flexibility market. krPerMwSeason is the tender ceiling (WIKI: 236,000 SEK/MW/season was a typical cleared price); 2,350-3,800 SEK/MWh activation; ~16,000 at a hotspot. */
/** tariffKeep: a group called at the town's peak also trims its customer's own peak, so it keeps part of the tariff saving (more with the optimizer). */
export const LOCAL_MARKET = { opens: 2019, tariffKeep: 0.5, tariffKeepOptimizer: 0.8, krPerMwSeason: 400_000, activationKrPerMwh: 3_000, hotspotActivationKrPerMwh: 16_000, penaltyKrPerMwh: 6_000, maxCallHoursPerDay: 2, openAboveLoading: 0.95 };
/** Battery plots in every town, for a company run by a person. Beside the substation the lease is dear but the connection quick;
 * further out the land is cheap, a cable must be laid and the grid company takes longer to connect it. */
/** Battery plots per town: lease kr per MW and year, cable kr per MW, extra months, room in MW. */
export const PLOTS = [
  { name: loc('Beside the substation'), lease: 80_000, cable: 0, months: 0, cap: 2 },
  { name: loc('By the goods yard'), lease: 40_000, cable: 150_000, months: 2, cap: 3 },
  { name: loc('Edge of the industrial area'), lease: 15_000, cable: 400_000, months: 5, cap: 4 },
];
/** The grid company's connection queue: behind a transformer that ran above strainedAbove it studies every connection first; goodwill shortens the wait. */
export const PLOT_QUEUE = { strainedAbove: 0.95, strainedMonths: 3, goodwillCut: 0.5 };
export const DSO = { connectionCapOverLimit: 1.08, reinforceAfterUnservedHours: 20, reinforceLeadYears: 4, reinforceFactor: 1.3 };

export const FINANCE = { startCash: 5_000_000, /** A company run by a person starts with more, to carry it to the first winter payout. */ handStartCash: 7_000_000, creditLimit: 5_000_000, /** The bank adds this share of what contracts and batteries are worth, re-rated once a year. */ creditAssetShare: 0.5, /** Yearly interest on used credit: from interestBase on the first krona to interestBase + interestSlope with the whole limit drawn. */ interest: 0.06, interestBase: 0.05, interestSlope: 0.05, staffCostPerYear: 700_000, overheadPerYear: 150_000, monthsBelowLimitToBankrupt: 3, sitesPerStaff: 15, mwPerStaff: 20, founders: 2, recruitsPerStaffPerMonth: 2 };
export const CHURN = { basePerMonth: 0.004, perActivationHour: 0.0005 };
/** Customers only leave for another company's offer. The holder can match it (always works), talk them round (a gamble) or let them go. */
/** Marketing in one town, for the hand-run company: each option works on a different lever and has a cool-down before it can be repeated there. */
export type MarketingKind = 'meeting' | 'sponsor' | 'partner' | 'doors';
export const MARKETING_KINDS: MarketingKind[] = ['doors', 'meeting', 'sponsor', 'partner'];
export const MARKETING: Record<MarketingKind, { label: string; lead: string; effect: string; cost: number; months: number; cooldownMonths: number; needsCustomers?: boolean }> = {
  doors: { label: loc('Door-to-door campaign'), lead: loc('Two weeks of knocking on factory gates and warehouse doors.'), effect: loc('Four more customer visits here this month, on top of what your team can manage.'), cost: 100_000, months: 1, cooldownMonths: 6 },
  meeting: { label: loc('Town meeting and coffee'), lead: loc('An evening in the community hall: what flexibility is, and what it pays.'), effect: loc('For a year, rivals here tempt your customers about a third as often, and talking a wavering customer round works more often.'), cost: 80_000, months: 12, cooldownMonths: 12, needsCustomers: true },
  sponsor: { label: loc('Sponsor the local club'), lead: loc('Your name on the ice-hockey shirts and the midsummer stage.'), effect: loc('For two years, signing fees here are 30% lower and fewer new customers fail their first test.'), cost: 220_000, months: 24, cooldownMonths: 24 },
  partner: { label: loc('Joint study with the grid company'), lead: loc('Your analysts and theirs, one winter of data, one shared report.'), effect: loc('Goodwill with the grid company here rises by 35 points: peak-shaving income here goes up, fading as goodwill does.'), cost: 300_000, months: 0, cooldownMonths: 12, needsCustomers: true },
};
/** Fjällkraft's hydro dam. The spring melt sets how full the reservoir is for the year (0 dry, 1 brimming); Fjällkraft
 * bids high in the winter tender after a dry melt (the water is worth more held back) and low after a wet one.
 * Its dispatch chief can be visited at the dam: goodwill buys a hint of the coming bid and joint deals (hand-run company only). */
export const HYDRO = {
  fill: { mean: 0.55, spread: 0.32, carry: 0.35, min: 0.08, max: 1 },
  /** Month the melt is measured and the year's bid decided (0 = January): 1 June. */
  meltMonth: 5,
  /** How much of next winter's bid follows the water rather than last year's bid, and the price noise around it. */
  bidWeight: 0.7, noise: 0.035,
  /** Where Fjällkraft's bid lands for a bone-dry and a brimming year, as a fraction of the ceiling. */
  dryBid: 0.97, wetBid: 0.62,
  /** Goodwill (0..100) fades by this much a month. */
  decay: 2,
  lunch: { cost: 15_000, gain: 15, months: 3 },
  /** Sharing your load data needs hourly metering. */
  data: { gain: 20, months: 12 },
  /** From this goodwill the chief hints at the coming bid; the band narrows from wide to narrow as goodwill rises to 100. */
  hint: { from: 20, wide: 0.3, narrow: 0.05 },
  /** Winter hedge: from this goodwill, 1 June to 31 October, Fjällkraft buys a share of your winter megawatts at a fixed price
   * (fraction of the ceiling), before the tender. The price creeps up with goodwill. */
  hedge: { from: 40, price: 0.79, bonus: 0.03, shares: [0.5, 1] as number[], lastMonth: 9 },
  /** Battery at the dam's switchyard (from this goodwill): it smooths the turbines, and Fjällkraft pays a fixed fee per MW and year
   * for the rest of the game instead of the market. No land lease; a connection fee per MW; connected this many months after the
   * order (no grid queue); room for cap modules (0.25 MW each). */
  dam: { from: 50, fee: 900_000, connect: 120_000, months: 4, cap: 8 },
  /** Spring flood: in a year whose water reaches `wet`, the reservoir spills in these months (4 = May). Night power is almost free:
   * a hand-run company's trading batteries earn tradeBoost times as much, the switchyard battery earns damBonus per MW and month,
   * and the chief asks once a season for help soaking up the surplus (pay per MW of flexible loads and batteries, at least min;
   * goodwill up; the customers are called extra hours). */
  flood: { wet: 0.72, months: [4, 5] as number[], tradeBoost: 2, damBonus: 40_000, call: { from: 20, krPerMw: 12_000, min: 20_000, goodwill: 10, fatigue: 8 } },
  /** Dry winter: after a melt below `below`, the reservoir is short all winter. From December to February the chief asks once a
   * winter for help saving water: hold flexible loads (industry, freezers, heat pumps, chargers) back at the morning and evening
   * peaks so the turbines can run less. Batteries do not count: they only move energy, the dam still has to make it. Pay per MW
   * of those loads (at least min), goodwill up, and the customers are called extra hours. */
  dry: { below: 0.35, months: [11, 0, 1] as number[], call: { from: 20, krPerMw: 10_000, min: 25_000, goodwill: 10, fatigue: 8 } },
  chief: 'Ingrid Wallén',
};
export const MARKETING_EFFECT = { loyalOffers: 0.35, loyalTalk: 0.25, brandFees: 0.7, brandTests: 0.5, partnerGoodwill: 0.35, doorsSigns: 4 };
/** Pitching to one named customer (hand-run company). Chance of yes = (right ? right : wrong) + interestWeight × (interest − startInterest) + goodwill × goodwill + loyal/branded bonuses + sales people − rivalPenalty × share of these sites a rival holds; clamped to [minYes, maxYes].
 *  Of the rest, laterShare say "come back next month" (interest up), the others say no and will not see you for coolMonths. A sales specialist reads people: with one on the team you know what a customer cares about before the first visit. */
export const PITCH = { startInterest: 0.45, right: 0.6, wrong: 0.2, interestWeight: 0.5, goodwill: 0.15, loyal: 0.05, branded: 0.1, rivalPenalty: 0.15, minYes: 0.05, maxYes: 0.95, laterShare: 0.55, laterInterest: 0.2, noInterest: -0.1, coolMonths: 6 };
/** How hot flexibility is in a town (0..1): half from the year (word spreads from 2016, full by 2024), half from how hard its transformer
 * worked at last year's peak (from 80% loading, full at 110%). Hot towns make customers keener to sign, and rivals court them harder
 * (hand-run company only): pitch odds up to +pitch, rival offers up to ×(1+offers), a matching bonus up to ×(1+keepCost), talks up to −talk. */
export const HEAT = { fromYear: 2016, years: 8, stressFrom: 0.8, stressSpan: 0.3, pitch: 0.15, offers: 1, keepCost: 1, talk: 0.15 };
export const RETENTION = { noticeMonths: 1, bonusShare: 0.5, talkChance: { offer: 0.5, fatigue: 0.3 } };
/** Poaching a rival's customer: the offer costs this share of the normal signing cost, a failed offer loses failLossShare of it, and the switch takes switchMonths. */
export const POACH = { costShare: 1.5, successChance: 0.6, failLossShare: 0.35, switchMonths: 1 };

/** Wholesale price level per year, kr per MWh. Loosely follows real Nordic history; from 2027 an assumption: new industry slowly uses up the cheap power. */
export const priceLevel = byYear({ 2012: 320, 2015: 220, 2018: 450, 2020: 180, 2021: 650, 2022: 1200, 2023: 600, 2024: 420, 2026: 520, 2028: 480, 2030: 600 });

export interface TownSpec { x: number; y: number; id: string; name: string; zone: 'FM3' | 'FM4'; hub: string; peakMw: number; limitMw: number; growth: number; hotspot?: boolean; /** Which town close-up to draw (a standard town's id); the town's own id when absent. */ scene?: string; sites: Record<Exclude<AssetType, 'battery'>, number> }
export interface HubSpec { x: number; y: number; id: string; name: string; zone: 'FM3' | 'FM4'; limitMw: number }

export const HUBS: HubSpec[] = [
  { id: 'H1', x: 900, y: 300, name: 'Tallfors regional', zone: 'FM3', limitMw: 190 },
  { id: 'H2', x: 620, y: 520, name: 'Stålvik regional', zone: 'FM4', limitMw: 330 },
  { id: 'H3', x: 1060, y: 730, name: 'Björkhamn regional', zone: 'FM4', limitMw: 250 },
];

export const TOWNS: TownSpec[] = [
  { id: 'T01', x: 985, y: 205, name: 'Tallfors', zone: 'FM3', hub: 'H1', peakMw: 55, limitMw: 75, growth: 0.010, sites: { industry: 2, freezer: 3, genset: 2, heatpump: 6, ev: 3 } },
  { id: 'T02', x: 640, y: 160, name: 'Norrsund', zone: 'FM3', hub: 'H1', peakMw: 40, limitMw: 52, growth: 0.012, sites: { industry: 1, freezer: 2, genset: 2, heatpump: 5, ev: 2 } },
  { id: 'T03', x: 1215, y: 335, name: 'Isfjärd', zone: 'FM3', hub: 'H1', peakMw: 30, limitMw: 36, growth: 0.022, sites: { industry: 1, freezer: 2, genset: 1, heatpump: 4, ev: 2 } },
  { id: 'T04', x: 520, y: 575, name: 'Stålvik', zone: 'FM4', hub: 'H2', peakMw: 120, limitMw: 150, growth: 0.015, sites: { industry: 2, freezer: 8, genset: 4, heatpump: 10, ev: 8 } },
  { id: 'T05', x: 415, y: 640, name: 'Stålvik hamn', zone: 'FM4', hub: 'H2', peakMw: 70, limitMw: 80, growth: 0.030, hotspot: true, sites: { industry: 1, freezer: 6, genset: 3, heatpump: 4, ev: 5 } },
  { id: 'T06', x: 705, y: 665, name: 'Gråvik', zone: 'FM4', hub: 'H2', peakMw: 45, limitMw: 55, growth: 0.024, sites: { industry: 0, freezer: 4, genset: 2, heatpump: 8, ev: 5 } },
  { id: 'T07', x: 825, y: 495, name: 'Kvarnlid', zone: 'FM4', hub: 'H2', peakMw: 35, limitMw: 46, growth: 0.012, sites: { industry: 0, freezer: 2, genset: 1, heatpump: 6, ev: 3 } },
  { id: 'T08', x: 985, y: 815, name: 'Björkhamn', zone: 'FM4', hub: 'H3', peakMw: 90, limitMw: 108, growth: 0.020, sites: { industry: 1, freezer: 7, genset: 4, heatpump: 9, ev: 7 } },
  { id: 'T09', x: 1190, y: 715, name: 'Solnäs', zone: 'FM4', hub: 'H3', peakMw: 50, limitMw: 58, growth: 0.027, sites: { industry: 0, freezer: 4, genset: 2, heatpump: 8, ev: 6 } },
  { id: 'T10', x: 770, y: 905, name: 'Skärö', zone: 'FM4', hub: 'H3', peakMw: 25, limitMw: 32, growth: 0.015, sites: { industry: 0, freezer: 2, genset: 1, heatpump: 5, ev: 2 } },
];

/** Map size in world units, and the transmission backbone drawn on it (flows on it are not simulated yet). */
export const WORLD = { width: 1600, height: 1000, zoneBorderY: 410 };
export const BACKBONE = { source: { id: 'TS', name: loc('Fjällkraft hydro'), x: 1120, y: 95 }, path: ['TS', 'H1', 'H2', 'H3'], limitsMw: [700, 560, 240] };

/**
 * The shape of the land the map painter follows. Distances are in world units; the standard map's values are below,
 * and a random map (sim/world.ts) replaces them in place.
 */
export interface Geo {
  /** Mixed into every noise lookup of the painter: 0 for the standard map. */
  salt: number;
  /** Straight coasts as a*x + b*y + c (positive on land), joined by rounded capes of radius R. */
  coast: { a: number; b: number; c: number }[]; capeR: number;
  /** Round bays: sea within r of the point, after scaling the offsets by sx and sy. */
  bays: { x: number; y: number; sx: number; sy: number; r: number }[];
  /** Fjords: a channel from the mouth o running inland along u for len, narrowing from w, winding by amp. */
  fjords: { ox: number; oy: number; ux: number; uy: number; len: number; w: number; amp: number; ph: number; per: number; slope: number; off: number }[];
  /** Islands with a ragged edge, about r across. */
  islands: { x: number; y: number; r: number }[];
  /** Mountains rise along (dx, dy) from the point (x, y): the mask is (p - point)·d, clamped and smoothed. */
  mountain: { x: number; y: number; dx: number; dy: number };
  /** River centre lines from source to mouth; k 0 a big river, 1 a smaller one, 2 a tributary, 3 a delta arm. */
  rivers: { k: 0 | 1 | 2 | 3; pts: [number, number][] }[];
  /** The hydro dam on the first river and the reservoir behind it. */
  dam: { x: number; y: number }; reservoir: { x: number; y: number };
  /** Country roads between towns (routes over water are dropped when drawn). */
  roads: [string, string][];
  /** Wind turbines (x, y, at sea), and the yard and wood-pole line that bring the land farm's power to a town. */
  wind: { sites: [number, number, boolean][]; yard: { x: number; y: number }; via: { x: number; y: number }; feed: { x: number; y: number } };
  /** A ferry from an island town to a mainland town. */
  ferry?: [string, string];
  /** Towns whose map label sits above the dot rather than below. */
  labelAbove: string[];
}
export const GEO: Geo = {
  salt: 0,
  coast: [{ a: 1, b: 0.22, c: -410 }, { a: 0.1, b: -1, c: 780 }], capeR: 330,
  bays: [{ x: 300, y: 800, sx: 0.9, sy: 1, r: 150 }],
  fjords: [{ ox: 200, oy: 215, ux: 1, uy: 0, len: 420, w: 34, amp: 30, ph: 200, per: 90, slope: 0.1, off: -4 }],
  islands: [{ x: 772, y: 915, r: 54 }],
  mountain: { x: 780, y: 430, dx: 0.75 / 700, dy: -0.55 / 600 },
  rivers: [
    { k: 0, pts: [[1340, -160], [1215, 10], [1150, 85], [1075, 150], [1035, 215], [960, 262], [868, 345], [770, 418], [705, 505], [662, 600], [575, 690], [480, 752], [395, 792], [300, 810]] },
    { k: 0, pts: [[1820, 470], [1560, 520], [1400, 575], [1275, 655], [1150, 742], [1075, 850], [1030, 930], [1010, 1010]] },
    { k: 1, pts: [[760, -240], [700, -60], [672, 70], [640, 120], [585, 205], [540, 222]] },
    { k: 1, pts: [[1500, 130], [1390, 215], [1290, 300], [1160, 330], [1040, 300], [960, 262]] },
    { k: 2, pts: [[1560, -120], [1440, -60], [1330, -30], [1240, -10]] },
    { k: 2, pts: [[470, 335], [560, 372], [660, 392], [770, 418]] },
    { k: 2, pts: [[1345, 450], [1325, 540], [1300, 610], [1275, 655]] },
    { k: 2, pts: [[960, 668], [870, 625], [770, 612], [662, 600]] },
    { k: 2, pts: [[1330, 905], [1240, 850], [1160, 800], [1150, 742]] },
    { k: 2, pts: [[905, 60], [960, 130], [1010, 180], [1035, 215]] },
    { k: 3, pts: [[540, 718], [500, 778], [462, 812], [425, 835]] },
    { k: 3, pts: [[522, 730], [470, 722], [438, 742], [405, 748]] },
  ],
  dam: { x: 1135, y: 95 }, reservoir: { x: 1205, y: 22 },
  roads: [['T04', 'T05'], ['T04', 'T06'], ['T06', 'T07'], ['T07', 'T01'], ['T01', 'T02'], ['T01', 'T03'], ['T06', 'T08'], ['T08', 'T09'], ['T07', 'T09'], ['T04', 'T02'], ['T07', 'T03']],
  wind: { sites: [[1262, 512, false], [1296, 494, false], [1330, 512, false], [1300, 548, false], [1352, 478, false], [560, 925, true], [600, 948, true], [640, 928, true], [585, 985, true], [630, 975, true]], yard: { x: 1290, y: 572 }, via: { x: 1262, y: 640 }, feed: { x: 1190, y: 715 } },
  ferry: ['T10', 'T08'],
  labelAbove: ['T04', 'T07'],
};

// ---------- value stacking and bidding ----------
/** krPerMwSeason in WINTER_RESERVE and LOCAL_MARKET are ceiling prices: tenders are pay-as-bid at a fraction of them. */
export const BID = { min: 0.3, max: 1, default: 0.7 };
/** Whether an asset type can serve a product at all in a given year (research may still be needed for loads in the frequency reserve). */
/** open says which reforms have happened in this game; without it the base years apply. Batteries are ready the day the frequency reserve opens, loads once their controls are fast enough. */
export function eligible(asset: AssetType, product: Product, year: number, open?: Record<ReformId, boolean>): boolean {
  const A = ASSETS[asset];
  if (product === 'winter') return asset === 'industry';
  if (product === 'fast') return A.fastFactor > 0 && (open ? open.fast && (asset === 'battery' || year >= A.fastFromYear) : year >= Math.max(FAST_RESERVE_OPENS, A.fastFromYear));
  if (product === 'local') return open ? open.local : year >= LOCAL_MARKET.opens;
  if (product === 'conditional') return asset !== 'battery' && (open ? !!open.conditional : year >= REFORMS.conditional.baseYear);
  if (product === 'tariff') return A.tariffService;
  return asset === 'battery';
}
/** Price trading: share of the daily price spread a 1 MWh battery captures, before and after trading algorithms. */
export const TRADE = { capture: 1.5, algoFactor: 2.5, whileInFastShare: 0.4 };
/** The battery's second act: balancing capacity and energy (aFRR from about 2020, mFRR capacity from 2024), kr per MW per year,
 * earned by batteries placed in trading and balancing. WIKI: Swedish 1h battery revenue was still ~2.4 MSEK/MW in 2025 after FCR
 * had saturated, the business having moved to energy-paying markets (Nordic Battery Revenue Trends 2023-2026). Kept lower here.
 * After 2026 it is an assumption: the crowd that filled the frequency reserve arrives here too, and the price sags. */
export const balancingKrPerMwYear = byYear({ 2019: 0, 2020: 150_000, 2022: 350_000, 2024: 600_000, 2026: 650_000, 2028: 450_000, 2030: 300_000 });

// ---------- research ----------
export const GENERAL_AVAILABILITY_YEARS = 5;
/** Grid-forming batteries: paid for steadying the grid, kr per MW of battery a year. An assumption: such services are only now being bought. */
export const STABILITY_KR = 120_000;
/** Self-learning trading: what batteries earn from price swings, on top of automated balancing. */
export const AGENT_TRADE = 1.3;
/** Self-learning trading: what sharper bids add, as a share of market income. */
export const AGENT_BONUS = 0.05;
export const RESEARCH: Record<ResearchId, ResearchSpec> = {
  metering: { name: loc('Hourly remote metering'), description: loc('Replace monthly manual readings with hourly remote meters at every customer.'), effect: loc('Customers deliver far more reliably when called, so fewer penalties.'), cost: 400_000, months: 6, availableFrom: 2012 },
  platform: { name: loc('Control platform'), description: loc('One system to dispatch every site instead of phone calls and spreadsheets.'), effect: loc('Each employee can run twice as many sites and megawatts.'), cost: 1_800_000, months: 9, availableFrom: 2014, requires: ['metering'] },
  forecasting: { name: loc('Baselines and forecasts'), description: loc('A baseline method the buyers have signed off, and a forecast of what each customer can deliver before it is promised. Halves shortfalls and customer fatigue, buyers can no longer dispute a season afterwards, and you can promise more from the same sites.'), effect: loc('Halves missed deliveries, ends clawbacks, and buyers pay 5% more.'), cost: 700_000, months: 6, availableFrom: 2015, requires: ['metering'] },
  fastPrequal: { name: loc('Frequency prequalification'), description: loc('Sub-second control and the test regime Riksnätet demands of aggregated loads. Batteries never need this.'), effect: loc('Freezers, heat pumps and EV chargers may join the frequency reserve (FCR).'), cost: 1_800_000, months: 8, availableFrom: 2016, requires: ['platform'] },
  onboarding: { name: loc('Digital onboarding'), description: loc('Standard hardware kits and remote commissioning for new customers. Tests fail half as often.'), effect: loc('New customers cost 25% less to sign, and are installed 40% sooner.'), cost: 500_000, months: 5, availableFrom: 2017, requires: ['metering'] },
  optimizer: { name: loc('Portfolio optimiser'), description: loc('Watches prices and tenders, moves each group of sites to the product that pays best every month, and stacks tariff savings on top of a reserve or a local market. Switch the autopilot on or off in Markets.'), effect: loc('Moves groups for you, and sites in a reserve or local market keep half their tariff savings.'), cost: 1_200_000, months: 8, availableFrom: 2018, requires: ['forecasting'] },
  trading: { name: loc('Automated balancing'), description: loc('Algorithms that trade batteries against hourly prices and sell short bursts from every other site as balancing energy, whatever product it is in.'), effect: loc('Batteries trade 2.5 times better, and all other sites sell balancing energy on the side.'), cost: 1_500_000, months: 7, availableFrom: 2020, requires: ['optimizer'] },
  cloud: { name: loc('Cloud connections'), description: loc('Heat pumps and chargers join through their makers\' own cloud services, with no box to install and no service visits.'), effect: loc('Heat pumps and EV chargers cost half as much to sign, and nothing to run.'), cost: 500_000, months: 6, availableFrom: 2020, requires: ['onboarding'] },
  twoWay: { name: loc('Two-way control'), description: loc('Riksnätet starts to buy the reserve in both directions. Sites that can also use more power when the grid has too much are paid twice for the same hour.'), effect: loc('Everything you have in the frequency reserve earns 20% more.'), cost: 1_200_000, months: 8, availableFrom: 2021, requires: ['fastPrequal'] },
  v2g: { name: loc('Vehicle-to-grid'), description: loc('Chargers that run both ways. A parked car can lend the grid some of its battery and still be full in the morning.'), effect: loc('Parked cars give power back: EV chargers earn balancing pay like a battery of their size.'), cost: 1_000_000, months: 8, availableFrom: 2024, requires: ['cloud'] },
  gridForming: { name: loc('Grid-forming batteries'), description: loc('New software lets a battery hold the voltage and the beat of the grid by itself, as the big turbines used to. Riksnätet pays for that as more of the power comes from wind.'), effect: loc`Every battery earns ${Math.round(STABILITY_KR / 1000)} kkr more per MW a year, whatever it does.`, cost: 1_500_000, months: 9, availableFrom: 2025, requires: ['twoWay'] },
  agent: { name: loc('Self-learning trading'), description: loc('A model that has read every hour of prices since the market opened, and learns from its own mistakes overnight.'), effect: loc`Batteries trade ${Math.round((AGENT_TRADE - 1) * 100)}% better, and the markets pay ${Math.round(AGENT_BONUS * 100)}% more for sharper bids.`, cost: 1_200_000, months: 8, availableFrom: 2026, requires: ['trading'] },
};
/** Automated balancing: what a load earns on the side, as a share of the balancing price a battery gets. */
export const BALANCING_SIDE = 0.1;
/** Vehicle-to-grid: the same share for EV chargers on top, a full battery's worth. */
export const V2G_SIDE = 0.9;
/** Baselines and forecasts: what buyers pay on top, as a share of market income. */
export const FORECAST_BONUS = 0.05;
/** Digital onboarding: signing fees and installation time against the usual. */
export const ONBOARDING = { fees: 0.75, months: 0.6 };
/** Cloud connections: signing fees and running costs against the usual, for these customers. */
export const CLOUD = { fees: 0.5, service: 0, assets: ['heatpump', 'ev'] as AssetType[] };
/** Two-way control: the frequency reserve bought in both directions. */
export const TWO_WAY = 1.2;
/** Technologies from older saves that are now part of another one. */
export const MERGED_TECH: Record<string, ResearchId> = { baseline: 'forecasting', autopilot: 'optimizer' };
/** The lab's three chains, top to bottom as the research window shows them. Remote metering, in the middle one, starts all three. A specialist of the row's role leads its projects. */
export const LAB_ROWS: { name: string; role: Role; techs: ResearchId[] }[] = [
  { name: loc('Control'), role: 'operator', techs: ['platform', 'fastPrequal', 'twoWay', 'gridForming'] },
  { name: loc('Customers'), role: 'sales', techs: ['metering', 'onboarding', 'cloud', 'v2g'] },
  { name: loc('Trading'), role: 'analyst', techs: ['forecasting', 'optimizer', 'trading', 'agent'] },
];
/** Share of the usual months a project takes when the row has a leader. */
export const LAB_LEAD: Record<Level, number> = { junior: 0.8, senior: 0.65 };
export const labRow = (id: ResearchId) => LAB_ROWS.find((r) => r.techs.includes(id))!;
/** Who on the team leads a row: the most senior of its role, the longest serving first. */
export const labLeader = <M extends { role: Role; level: Level }>(team: M[], role: Role): M | undefined => team.find((m) => m.role === role && m.level === 'senior') ?? team.find((m) => m.role === role);
export const RESEARCH_IDS: ResearchId[] = Object.keys(RESEARCH);
/** The year a technology becomes standard for everyone, free of charge. */
export const standardFrom = (id: ResearchId): number => RESEARCH[id].availableFrom + GENERAL_AVAILABILITY_YEARS;
/** A technology gets cheaper every year after it appears, and is free once standard. */
export const researchCost = (id: ResearchId, year: number): number =>
  year >= standardFrom(id) ? 0 : Math.round(RESEARCH[id].cost * Math.max(0.4, 1 - 0.15 * Math.max(0, year - RESEARCH[id].availableFrom)));

/** A project that takes this many months would not be ready before the run ends. */
export const tooLate = (hour: number, months: number): boolean => hour + months * 730 >= (END_YEAR + 1 - START_YEAR) * 8760;

/** Operations: things that happen to a company run by a person, each with a choice to make. Scripted companies are not affected. */
export const OPS = {
  /** Hours to answer before the cautious default is taken. */
  deadlineHours: 72,
  cold: { noiseBelow: -6, cooldownDays: 150, days: 10, readyCostPerStaff: 18_000, readyCostPerSite: 2_500, readyShortfall: 0.2, pushBonus: 0.4, pushFatigue: 2.5 },
  fault: { chancePerDay: 1 / 240, cooldownDays: 60, /** The paid fix costs this share of the income that waiting would lose, drawn per incident, never less than the table's base price. */ fixShareOfLoss: [0.5, 1.1] },
  dilemma: { chancePerDay: 1 / 90, cooldownDays: 270, minSites: 4 },
  request: { loadingAbove: 0.88, cooldownDays: 120, hours: 18, krPerMwh: 1400, counterFactor: 2, counterChance: 0.45, fatigueHours: 6, goodwill: 0.25, goodwillLossOnCounter: 0.1, tariffBonusAtFullGoodwill: 0.25, goodwillDecayPerYear: 0.3 },
};
/** One way things break. Texts may use {what} (the affected sites), {town} and {mw}. cost is kr, scaled by the square root of the number of sites. */
export interface FaultSpec { key: string; assets: AssetType[]; fromYear?: number; /** 'one' site, 'half' of the group or 'all' of it. */ hit: 'one' | 'half' | 'all'; title: string; text: string;
  waitLabel: string; waitDays: number; fixLabel: string; fixDays: number; cost: number;
  /** A third, uncertain way out. */ third?: { label: string; detail: string; needs?: ResearchId; chance: number; okDays: number; failDays: number } }
const SITES: AssetType[] = [...SITE_TYPES];
export const FAULTS: FaultSpec[] = [
  { key: 'link', assets: SITES, hit: 'half', title: loc('Control link down in {town}'), text: loc('The control link to {what} in {town} has failed. {mw} MW earns nothing until it works again.'),
    waitLabel: loc('Wait for the service round'), waitDays: 24, fixLabel: loc('Send a technician now'), fixDays: 2, cost: 7_000,
    third: { label: loc('Try a remote reset'), detail: loc('Free with your control platform.'), needs: 'platform', chance: 0.7, okDays: 0, failDays: 7 } },
  { key: 'storm', assets: SITES, hit: 'all', title: loc('Storm damage around {town}'), text: loc('A storm has brought down lines around {town}. {what} {are} without power or contact, and {mw} MW is out.'),
    waitLabel: loc('Wait for the grid company to restore power'), waitDays: 6, fixLabel: loc('Rent mobile links and generators'), fixDays: 1, cost: 9_000 },
  { key: 'modem', assets: ['freezer', 'genset', 'heatpump', 'ev'], fromYear: 2018, hit: 'all', title: loc('Old mobile network switched off'), text: loc('The mobile operator has shut down its old network, and the modems at {what} in {town} have lost contact. {mw} MW is out.'),
    waitLabel: loc("Wait for the supplier's free replacement"), waitDays: 35, fixLabel: loc('Buy new modems today'), fixDays: 4, cost: 9_000 },
  { key: 'firmware', assets: ['heatpump', 'ev'], fromYear: 2017, hit: 'all', title: loc('Firmware update breaks control in {town}'), text: loc('The manufacturer pushed a firmware update overnight and {what} in {town} no longer answer your signals. {mw} MW is out.'),
    waitLabel: loc("Wait for the manufacturer's patch"), waitDays: 18, fixLabel: loc('Pay an integrator for a workaround'), fixDays: 3, cost: 12_000,
    third: { label: loc('Roll back the update remotely'), detail: loc('Free with your control platform.'), needs: 'platform', chance: 0.6, okDays: 0, failDays: 10 } },
  { key: 'compressor', assets: ['freezer'], hit: 'one', title: loc('Compressor breakdown in {town}'), text: loc('A compressor has failed at a freezer warehouse in {town}. The owner will not let it flex until the cold chain is safe again. {mw} MW is out.'),
    waitLabel: loc('Let the owner repair it'), waitDays: 30, fixLabel: loc('Share the repair bill to speed it up'), fixDays: 5, cost: 15_000 },
  { key: 'rebuild', assets: ['industry'], hit: 'one', title: loc('Production line rebuild in {town}'), text: loc('A plant in {town} is rebuilding a production line and says it cannot shed load during the works. {mw} MW is out.'),
    waitLabel: loc('Accept the pause'), waitDays: 45, fixLabel: loc('Pay for a bypass so another line can flex'), fixDays: 7, cost: 40_000,
    third: { label: loc('Negotiate a shorter pause'), detail: loc('Costs nothing but a favour.'), chance: 0.5, okDays: 15, failDays: 45 } },
  { key: 'staff', assets: ['industry', 'freezer'], hit: 'one', title: loc('New shift manager in {town} refuses calls'), text: loc('A new shift manager at a customer in {town} hangs up on dispatch: nobody told them about the contract. {mw} MW does not respond.'),
    waitLabel: loc('Send the paperwork again'), waitDays: 14, fixLabel: loc('Visit and train the shift'), fixDays: 2, cost: 8_000 },
  { key: 'inverter', assets: ['battery'], hit: 'one', title: loc('Inverter fault in {town}'), text: loc('The inverter of your grid battery in {town} has failed. {mw} MW earns nothing until it is replaced.'),
    waitLabel: loc('Wait for the warranty repair'), waitDays: 24, fixLabel: loc('Fly in a spare inverter'), fixDays: 2, cost: 60_000 },
  { key: 'cooling', assets: ['battery'], hit: 'one', title: loc('Battery overheating in {town}'), text: loc('The battery container in {town} overheated. The fire inspector has shut it until the cooling is approved. {mw} MW is out.'),
    waitLabel: loc('Wait for an inspection slot'), waitDays: 40, fixLabel: loc('Upgrade the cooling and pay for a priority inspection'), fixDays: 6, cost: 90_000 },
  { key: 'relay', assets: ['battery'], hit: 'one', title: loc('Battery disconnected in {town}'), text: loc('A protection relay tripped and cut your battery in {town} off from the grid. {mw} MW is out.'),
    waitLabel: loc("Wait for the grid company's technician"), waitDays: 9, fixLabel: loc('Pay the call-out fee'), fixDays: 1, cost: 12_000,
    third: { label: loc('Try a remote reset'), detail: loc('Free with your control platform.'), needs: 'platform', chance: 0.8, okDays: 0, failDays: 9 } },
];
/** Buying a rival, and rivals bidding for a company that is deep in bank credit. */
/** Reward for a hand-run company that holds this many technologies, developed or free: a one-off grant, and a lasting lift on market income. */
export const RESEARCH_BONUS = { hold: 9, grant: 1_500_000, market: 0.05 };
export const TAKEOVER = {
  /** People of a bought company who offer to stay: hired without a fee within this many days. */
  staffOffered: 2, staffDays: 90,
  /** A rival with less cash than this is in distress and can be bought at asset value. */
  distressCash: 2_000_000,
  /** Share of the signing cost a contract is worth to a buyer; batteries count at resale value. */
  siteValueShare: 0.7, baseValue: 1_000_000,
  /** A healthy rival can still be bought, at this multiple of its value. */
  hostilePremium: 2.5,
  /** A rival bids for a hand-run company once it has used this share of its bank credit; at most one bid per cooldown. */
  bidWhenCreditUsed: 0.5, bidCooldownDays: 300, bidValueShare: 0.6,
};
/** Without agreed baselines (Baselines and forecasts), a buyer may dispute a season's deliveries afterwards and take back part of what it paid for that season. */
export const CLAWBACK = { chance: 0.4, share: [0.1, 0.3] as [number, number], minKr: 15_000,
  reasons: [loc('the meters could not tell the response from the ordinary swings in load'), loc('the baseline was set from too few days'), loc('the rebound after each activation was counted against the delivery'), loc('two sites behind one meter were paid as if each had delivered')] };
/** How much milder a delivery audit is for a company with agreed baselines. */
export const AUDIT_WITH_BASELINE = { costFactor: 0.35, luck: 0.85, outFactor: 0.33 };
export type IncidentKind = 'cold' | 'fault' | 'request' | 'dilemma' | 'bid' | 'raise' | 'chance' | 'qual' | 'venture';
/** odds: chance in 100 that an uncertain option goes well. needs: the team role that opened or improved the option. */
export interface IncidentOption { key: string; label: string; detail: string; cost?: number; odds?: number; needs?: Role; /** Taken if the deadline passes without an answer. */ fallback?: boolean }
/** Who brings the matter to the company: a kind of person, never a named one. */
export interface Speaker { icon: string; label: string }
/** What came of the last decision. */
export interface Outcome { id: number; title: string; choice: string; text: string; tone: 'good' | 'bad' | 'plain'; who?: Speaker }
/** Something that needs a decision. The first option is the cautious default taken when the deadline passes. */
export interface Incident { id: number; kind: IncidentKind; /** Which big project (ventures.ts) this card is about, and its figures: list price, income a year, the month it starts and what the stake is worth when the run ends (kr), what makes it worth more to some, and who else bids. */ venture?: string; deal?: { price: number; yearly: number; from: string; end: number; fit: string; fits: boolean; others: string[] }; title: string; text: string; town?: string; asset?: AssetType; count?: number; /** Which FAULTS entry this is. */ fault?: string; /** Which DILEMMAS entry this is, and the company's monthly income when it arose (costs scale with it). */ dilemma?: string; scale?: number; /** The company had verified baselines, so the audit is mild. */ soft?: boolean; mw?: number; pay?: number; /** Who speaks, what they say, and whether it is a threat, an opening or a staff matter. */ who?: Speaker; quote?: string; tone?: 'threat' | 'chance' | 'people'; /** The employee a raise request is about. */ member?: number; /** A qualification job: the site, its contact, which mini game, and when the contract was signed (finds the pending group). */ site?: string; contact?: string; game?: 'meter' | 'activation' | 'battery' | 'charger'; signed?: number; /** Points added to the odds because someone on the team helps. */ boost?: number; options: IncidentOption[]; startHour: number; deadlineHour: number }

/** What one answer to a dilemma does. Costs are months of the company's average income, never below floor (kr). */
export interface Effect { costMonths?: number; floor?: number; /** Customers of the affected group that leave for good. */ loseSites?: number;
  /** Days out of service for share (default all) of the affected group, or for exactly outCount sites. */ outDays?: number; outShare?: number; outCount?: number;
  /** Days the whole portfolio is out of service. */ allOutDays?: number; /** Employees that leave. */ staffLost?: number; /** Money in: months of average income, never below gainFloor (kr). */ gainMonths?: number; gainFloor?: number; /** New customers of the affected type, signed at once. */ gainSites?: number; /** Goodwill with the grid company where the company is present (0 to 1, may be negative). */ goodwill?: number; /** A seasoned specialist joins the team. */ hire?: Role; /** Extra activation hours' worth of wear on every customer type. */ fatigue?: number;
  /** A gamble: with probability p the lucky effect applies, otherwise the unlucky one. */ chance?: { p: number; lucky: Effect; unlucky: Effect } }
/** A choice between bad options. The first option carries no price up front, so it can always be taken, and is the default at the deadline. Texts may use {what}, {town} and {rival}. */
export interface DilemmaSpec { key: string; /** The option taken at the deadline, when it is not the first: the one that costs time, never a customer. */ safe?: string; who?: Speaker; quote?: string; /** A team role that lifts the odds of every gamble in it by this much. */ helper?: { role: Role; p: number }; /** The group it strikes: the largest of these asset types, or the whole company. */ target: AssetType[] | 'company'; title: string; text: string;
  options: { key: string; label: string; lead: string; effect: Effect }[] }
export const DILEMMAS: DilemmaSpec[] = [
  { key: 'share', safe: 'pause', who: { icon: 'industry', label: loc('A plant owner in {town}') }, quote: loc('You earn more from my furnaces than I do. That changes, or the phone stays on the hook.'), helper: { role: 'bizdev', p: 0.2 }, target: ['industry'], title: loc('A plant in {town} wants a bigger share'), text: loc('The owner of an industrial customer in {town} has seen what flexibility pays and wants a larger cut, or the plant stops taking your calls.'), options: [
    { key: 'refuse', label: loc('Refuse and hope they stay'), lead: loc('They may be bluffing.'), effect: { chance: { p: 0.5, lucky: {}, unlucky: { loseSites: 1 } } } },
    { key: 'pay', label: loc('Pay a one-off bonus'), lead: loc('They stay.'), effect: { costMonths: 1.2, floor: 120_000 } },
    { key: 'pause', label: loc('Offer two months without calls'), lead: loc('They stay, but earn you nothing meanwhile.'), effect: { outDays: 60, outCount: 1 } } ] },
  { key: 'audit', safe: 'suspend', who: { icon: 'gavel', label: loc('The grid company auditor') }, quote: loc('Your invoices say one thing and our meters another.'), helper: { role: 'analyst', p: 0.2 }, target: ['industry', 'freezer', 'heatpump', 'ev'], title: loc('Delivery audit in {town}'), text: loc('The grid company has audited {what} in {town} and claims you were paid for megawatts that never showed up.'), options: [
    { key: 'contest', label: loc('Contest the claim'), lead: loc('Your meter data might hold up.'), effect: { chance: { p: 0.4, lucky: {}, unlucky: { costMonths: 2.4, floor: 200_000 } } } },
    { key: 'pay', label: loc('Pay the claim'), lead: loc('The matter is closed.'), effect: { costMonths: 1.2, floor: 100_000 } },
    { key: 'suspend', label: loc('Accept a suspension instead'), lead: loc('No money changes hands.'), effect: { outDays: 45 } } ] },
  { key: 'cyber', safe: 'shutdown', who: { icon: 'wrench', label: loc('Your duty engineer') }, quote: loc('The login came from an address none of us know. At three in the morning.'), helper: { role: 'operator', p: 0.2 }, target: 'company', title: loc('Intruder in the dispatch system'), text: loc('Someone has been inside your dispatch system. Nothing has been switched yet, but nobody can say what they left behind.'), options: [
    { key: 'carry', label: loc('Carry on and watch the logs'), lead: loc('It may have been nothing.'), effect: { chance: { p: 0.45, lucky: {}, unlucky: { costMonths: 2, floor: 200_000, loseSites: 2 } } } },
    { key: 'shutdown', label: loc('Shut everything down and rebuild'), lead: loc('Safe, and slow.'), effect: { allOutDays: 14 } },
    { key: 'consultants', label: loc('Fly in security consultants'), lead: loc('Cleaned up over a weekend.'), effect: { costMonths: 1.5, floor: 150_000 } } ] },
  { key: 'engineer', safe: 'promise', who: { icon: 'team', label: loc('Your lead engineer') }, quote: loc('It is a good offer. I wanted you to hear it from me.'), target: 'company', title: loc('Your lead engineer has an offer'), text: loc('{rival} has offered your lead engineer a job. Several customers deal with nobody else.'), options: [
    { key: 'letgo', label: loc('Wish them well'), lead: loc('The customers they looked after follow them out.'), effect: { staffLost: 1, loseSites: 2 } },
    { key: 'counter', label: loc('Make a counter-offer'), lead: loc('They stay.'), effect: { costMonths: 1, floor: 100_000 } },
    { key: 'promise', label: loc('Promise a stake in the company later'), lead: loc('Words are cheap, and sometimes they work.'), effect: { chance: { p: 0.5, lucky: {}, unlucky: { staffLost: 1, loseSites: 2, fatigue: 10 } } } } ] },
  { key: 'supplier', who: { icon: 'gavel', label: loc('A certification inspector') }, quote: loc('Half of these would not pass today. I am sorry.'), helper: { role: 'operator', p: 0.2 }, target: ['freezer', 'heatpump', 'ev', 'industry'], title: loc('Control box maker bankrupt'), text: loc('The maker of the control boxes at {what} in {town} has gone bankrupt, and half the boxes fail the new certification.'), options: [
    { key: 'limp', label: loc('Run with what still passes'), lead: loc('The rest wait for a new supplier.'), effect: { outDays: 60, outShare: 0.5 } },
    { key: 'replace', label: loc('Replace every box now'), lead: loc('New hardware within the week.'), effect: { costMonths: 1.5, floor: 120_000 } },
    { key: 'used', label: loc('Buy second-hand boxes'), lead: loc('Cheaper, if they pass.'), effect: { costMonths: 0.5, floor: 40_000, chance: { p: 0.6, lucky: {}, unlucky: { outDays: 60, outShare: 0.5 } } } } ] },
  { key: 'union', safe: 'renegotiate', who: { icon: 'team', label: loc('The union representative') }, quote: loc('Nobody asked the night shift.'), target: ['industry', 'freezer'], title: loc('Union objects in {town}'), text: loc('The union at one of your customers in {town} objects to night-time activations and threatens to stop the contract.'), options: [
    { key: 'refuse', label: loc('Hold to the contract'), lead: loc('The customer sides with its staff.'), effect: { loseSites: 1 } },
    { key: 'compensate', label: loc('Pay shift compensation'), lead: loc('Everyone keeps working.'), effect: { costMonths: 0.8, floor: 80_000 } },
    { key: 'renegotiate', label: loc('Stop calls while you renegotiate'), lead: loc('It takes a month and a half.'), effect: { outDays: 45, outCount: 1 } } ] },
  { key: 'rules', who: { icon: 'policy', label: loc('Your lawyer') }, quote: loc('Every contract. Yes, every single one.'), helper: { role: 'bizdev', p: 0.2 }, target: 'company', title: loc('New data protection rules'), text: loc('New rules on metering data come into force: every customer contract must be signed again before you may control the site.'), options: [
    { key: 'slow', label: loc('Re-sign them yourselves'), lead: loc('Nothing runs until the paperwork is done.'), effect: { allOutDays: 10 } },
    { key: 'lawyers', label: loc('Hire a law firm to do it in days'), lead: loc('No interruption.'), effect: { costMonths: 1.2, floor: 120_000 } },
    { key: 'ignore', label: loc('Carry on and sign as contracts come up'), lead: loc('The regulator may not look.'), effect: { chance: { p: 0.5, lucky: {}, unlucky: { costMonths: 2.5, floor: 250_000 } } } } ] },
];

/** The team. Founders and all-rounders are counted in Company.staff; specialists are listed one by one. Only a company run by a person hires specialists. */
export type Role = 'operator' | 'sales' | 'analyst' | 'bizdev' | 'researcher';
export type Level = 'junior' | 'senior';
export type Trait = 'loyal' | 'ambitious' | 'steady';
export interface RoleSpec { label: string; icon: string; blurb: string; salary: number; /** Portfolio an employee can look after, in all-rounders. */ ops: [number, number]; /** Contracts signed per month. */ signs: [number, number]; /** Extra income from tenders, reserves and trading. */ market: [number, number]; /** Cut in signing fees and lobbying. */ fees: [number, number]; /** Cut in the price and the months of research projects. */ research?: [number, number] }
export const ROLES: Record<Role, RoleSpec> = {
  operator: { label: loc('Operations engineer'), icon: 'wrench', blurb: loc('Keeps sites delivering. Runs far more portfolio than an all-rounder and can repair faults with your own crew.'), salary: 600_000, ops: [1.5, 2.5], signs: [0, 0], market: [0, 0], fees: [0, 0] },
  sales: { label: loc('Sales person'), icon: 'handshake', blurb: loc('Closes deals. Each makes their own visits and lifts the chance of a yes; skill varies, and grows with every signature.'), salary: 480_000, ops: [0, 0], signs: [3, 4], market: [0, 0], fees: [0, 0] },
  analyst: { label: loc('Market expert'), icon: 'chart', blurb: loc('Reads prices and tenders. Lifts income from the winter reserve, frequency reserve, local markets and trading.'), salary: 560_000, ops: [0, 0], signs: [0, 0], market: [0.15, 0.25], fees: [0, 0] },
  bizdev: { label: loc('Business developer'), icon: 'briefcase', blurb: loc('Builds partnerships. Cuts signing fees and the cost of lobbying, and opens doors with grid companies.'), salary: 560_000, ops: [0, 0], signs: [1, 1], market: [0, 0], fees: [0.15, 0.25] },
  researcher: { label: loc('Research engineer'), icon: 'research', blurb: loc('Runs your research lab: two projects at once, each technology a year before it is released, and a cut in price and months.'), salary: 540_000, ops: [0, 0], signs: [0, 0], market: [0, 0], fees: [0, 0], research: [0.2, 0.3] },
};
export const ROLE_IDS = Object.keys(ROLES) as Role[];
export const TRAITS: Record<Trait, { label: string; blurb: string; power: number; quit: number; asks: number }> = {
  loyal: { label: loc('Loyal'), blurb: loc('Rarely asks for more and stays through hard times.'), power: 1, quit: 0.4, asks: 0.4 },
  ambitious: { label: loc('Ambitious'), blurb: loc('Delivers more, asks for raises often and leaves quickly if let down.'), power: 1.25, quit: 1.6, asks: 2 },
  steady: { label: loc('Steady'), blurb: loc('No surprises.'), power: 1, quit: 1, asks: 1 },
};
export interface Member { id: number; role: Role; level: Level; trait: Trait; /** kr per year. */ salary: number; ops: number; signs: number; market: number; fees: number;
  /** Research engineers only: cut in research price and months (old saves lack it). */ research?: number;
  /** First and last name (staff.ts dress()). */ name?: string;
  /** Sales people only: added to the chance of a yes on their visits; the kind of customer they know best (a further SALES.knack); whether they read what a customer cares about before meeting them; signatures won (experience); visits made this month. */
  close?: number; knack?: Exclude<AssetType, 'battery'>; reads?: boolean; won?: number; used?: number; sinceHour: number; /** Hour of the last raise, bonus or refusal. */ askedHour: number; /** Was refused a raise and stayed. */ sour?: boolean; /** Salary when hired, kr per year. */ hired?: number }
export interface Candidate extends Omit<Member, 'sinceHour' | 'askedHour' | 'sour' | 'hired'> { /** One-off cost of hiring, kr. */ fee: number; /** Came with a company that was taken over, and waits until this hour. */ from?: string; untilHour?: number }
/** The founder's background, picked on the title card (hand-run company only). Each is worth about the same: a small, steady edge. */
export type Perk = 'seller' | 'trader' | 'frugal' | 'engineer';
export const PERKS: Record<Perk, { label: string; about: string; close?: number; /** Extra founder visits a month. */ signs?: number; /** Multiplier on signing fees. */ fees?: number; /** Extra share of tariff-savings income. */ tariff?: number; market?: number; wages?: number; goodwill?: number; dam?: number }> = {
  seller: { label: loc('Born seller'), about: loc('Your own visits win a yes more often, you make one extra visit a month, and customers sign for a quarter less in fees.'), close: 0.1, signs: 1, fees: 0.75 },
  trader: { label: loc('Old trader'), about: loc('Reserves, local markets and trading pay you 5% more.'), market: 0.05 },
  frugal: { label: loc('Frugal'), about: loc('Every wage costs you 10% less.'), wages: 0.9 },
  engineer: { label: loc('Grid engineer'), about: loc('Your tariff-savings service earns 10% more, and the grid companies and the dam chief start out knowing you.'), tariff: 0.1, goodwill: 0.25, dam: 30 },
};
export const PERK_IDS = Object.keys(PERKS) as Perk[];
/** Who runs the hand-run company: shown on the title card, in the town view and to rivals. */
export interface Founder { name: string; face: number; woman: boolean; perk: Perk; /** Their background when they run the grid company instead. */ grid?: DirectorPerk }

export const TEAM = {
  /** Candidates on offer at a time; the list is renewed every month. */
  candidates: 3, seniorChance: 0.35, salarySpread: 0.1, juniorSalary: 0.8, seniorSalary: 1.3,
  /** Hiring costs this share of a year's salary; a headhunter finds three of one kind at once for a flat fee. */
  hireFeeShare: 1 / 12, headhuntFee: 60_000, severanceMonths: 2,
  /** Ceilings however many specialists are hired. */
  maxMarket: 0.4, maxFees: 0.45, maxResearch: 0.5, /** With a research engineer: a second project at once, and technologies open this many years before release. */ researchEarly: 1,
  /** Poaching and talking a customer into staying: the best closer's skill plus this per other sales person, at most salesOddsMax. */
  salesOdds: 0.04, salesOddsMax: 0.3,
  /** Payroll freeze: allowed when cash is negative. Each month an employee may resign; after maxMonths the back pay falls due. */
  freeze: { quitPerMonth: 0.1, quitStep: 0.05, maxMonths: 6 },
  /** Raise requests. */
  raise: { afterDays: 365, againDays: 600, cooldownDays: 200, chancePerDay: 1 / 120, raiseShare: 0.08, /** Raises stop once the salary is this far above the starting one. */ raiseCap: 0.25, bonusMonths: 2, quitIfRefused: 0.35, sourQuitPerMonth: 0.04 },
  /** Openings (good events). */
  chance: { chancePerDay: 1 / 110, cooldownDays: 170, minSites: 2 },
  /** A fault repaired by your own operations engineer: share of the contractor's price, and extra days. */
  ownCrew: { costShare: 0.3, extraDays: 1 },
  /** A market expert at the table when you ask the grid company for more. */
  counterBoost: 0.25,
};
/** How sales people differ. Closing skill is added to the chance of a yes on their own visits (founders and door-to-door add nothing): drawn per person in the level's range, ×1.25 if ambitious.
 *  Each knows one kind of customer best (+knack there), gains `learn` per signature up to `learnMax`, and seniors (and some juniors) read what a customer cares about before meeting them. */
export const SALES = { close: { junior: [0.03, 0.12] as [number, number], senior: [0.1, 0.2] as [number, number] }, knack: 0.08, learn: 0.01, learnMax: 0.06, juniorReads: 0.35 };
/** Openings: the same shape as dilemmas, but something can be won. The first option is to let it pass. */
export const OPPORTUNITIES: DilemmaSpec[] = [
  { key: 'referral', target: ['industry', 'freezer', 'heatpump', 'ev'], who: { icon: 'handshake', label: loc('A customer in {town}') }, quote: loc('My neighbour across the yard keeps asking what you pay us. Shall I send him over?'), helper: { role: 'sales', p: 0.25 },
    title: loc('A customer in {town} recommends you'), text: loc('One of {what} in {town} is pleased with the arrangement and has talked about it. The neighbours are curious.'), options: [
    { key: 'later', label: loc('Not now'), lead: loc('The moment passes.'), effect: {} },
    { key: 'sign', label: loc('Sign the neighbour'), lead: loc('A quick contract on the usual terms.'), effect: { costMonths: 0.25, floor: 40_000, gainSites: 1 } },
    { key: 'pitch', label: loc('Pitch the whole business park'), lead: loc('A week of meetings.'), effect: { costMonths: 0.3, floor: 50_000, chance: { p: 0.45, lucky: { gainSites: 3 }, unlucky: {} } } } ] },
  { key: 'pilot', target: 'company', who: { icon: 'bolt', label: loc('The grid company') }, quote: loc('We need someone who can show the board that flexibility works. Are you in?'), helper: { role: 'bizdev', p: 0.25 },
    title: loc('The grid company invites you to a pilot'), text: loc('A grid company wants to try flexibility in its planning and is looking for a partner. A pilot costs time, but they remember who helped.'), options: [
    { key: 'decline', label: loc('Decline politely'), lead: loc('Someone else takes the place.'), effect: {} },
    { key: 'join', label: loc('Join the pilot'), lead: loc('Your people spend a few weeks on it.'), effect: { costMonths: 0.4, floor: 60_000, goodwill: 0.35 } },
    { key: 'lead', label: loc('Offer to lead it, for a fee'), lead: loc('Bold.'), effect: { chance: { p: 0.45, lucky: { gainMonths: 1.5, gainFloor: 200_000, goodwill: 0.5 }, unlucky: { goodwill: -0.15 } } } } ] },
  { key: 'press', target: 'company', who: { icon: 'news', label: loc('A reporter at Fjällmarks-Posten') }, quote: loc('Our readers have never heard of flexibility. Give me something they will remember.'), helper: { role: 'sales', p: 0.2 },
    title: loc('The newspaper wants a profile'), text: loc('Fjällmarks-Posten is writing about the new energy companies and wants to interview you.'), options: [
    { key: 'decline', label: loc('No comment'), lead: loc('The article is about your rivals instead.'), effect: {} },
    { key: 'modest', label: loc('Give a careful interview'), lead: loc('Dull, and safe.'), effect: { goodwill: 0.12 } },
    { key: 'bold', label: loc('Promise the moon'), lead: loc('It makes the front page.'), effect: { chance: { p: 0.5, lucky: { gainSites: 2, goodwill: 0.2 }, unlucky: { fatigue: 40, goodwill: -0.15 } } } } ] },
  { key: 'grant', target: 'company', who: { icon: 'policy', label: loc('The Energy Agency') }, quote: loc('Applications close on Friday. Twelve pages, and a budget we can believe.'), helper: { role: 'bizdev', p: 0.25 },
    title: loc('An innovation grant is announced'), text: loc('The Energy Agency funds projects that show how flexibility can relieve the grid. Writing a good application takes work, and most are turned down.'), options: [
    { key: 'skip', label: loc('Skip it'), lead: loc('No time for paperwork.'), effect: {} },
    { key: 'apply', label: loc('Write the application yourselves'), lead: loc('Late nights.'), effect: { costMonths: 0.15, floor: 30_000, chance: { p: 0.3, lucky: { gainMonths: 2.5, gainFloor: 400_000 }, unlucky: {} } } },
    { key: 'consult', label: loc('Hire a grant writer'), lead: loc('They know what the agency wants.'), effect: { costMonths: 0.5, floor: 110_000, chance: { p: 0.55, lucky: { gainMonths: 2.5, gainFloor: 400_000 }, unlucky: {} } } } ] },
  { key: 'forward', target: 'company', who: { icon: 'chart', label: loc('A power trader') }, quote: loc('I think this winter gets ugly. Sell me your flexibility forward and we both win, or neither.'), helper: { role: 'analyst', p: 0.2 },
    title: loc('A trader offers a forward deal'), text: loc('A trading house wants to buy an option on your portfolio for the coming months. If prices swing you are paid well; if they stay flat you owe the difference.'), options: [
    { key: 'pass', label: loc('Pass'), lead: loc('You keep to what you know.'), effect: {} },
    { key: 'small', label: loc('Take a small position'), lead: loc('A toe in the water.'), effect: { chance: { p: 0.5, lucky: { gainMonths: 0.6, gainFloor: 80_000 }, unlucky: { costMonths: 0.4, floor: 50_000 } } } },
    { key: 'large', label: loc('Take a large position'), lead: loc('Real money either way.'), effect: { chance: { p: 0.5, lucky: { gainMonths: 2, gainFloor: 250_000 }, unlucky: { costMonths: 1.4, floor: 180_000 } } } } ] },
  { key: 'talent', target: 'company', who: { icon: 'team', label: loc('A seasoned specialist') }, quote: loc('I have had enough of {rival}. I would rather build something than defend it.'),
    title: loc('A specialist wants to leave {rival}'), text: loc('An experienced hand at {rival} has let it be known that they are open to offers. They are loyal to those who treat them well, and they do not come cheap.'), options: [
    { key: 'pass', label: loc('Let it be'), lead: loc('Someone else will call.'), effect: {} },
    { key: 'ops', label: loc('Offer an operations job'), lead: loc('A senior operations engineer joins.'), effect: { costMonths: 0.3, floor: 150_000, hire: 'operator' } },
    { key: 'market', label: loc('Offer a market job'), lead: loc('A senior market expert joins.'), effect: { costMonths: 0.3, floor: 150_000, hire: 'analyst' } } ] },
];

/** Difficulty applies to the company run by a person only; rivals and scripted play always run at medium. */
export type Difficulty = 'easy' | 'medium' | 'hard';
export interface Ease { /** Cash at the start, kr. */ cash: number; /** Multipliers on every income from flexibility, on salaries, and on the price of repairs and paid ways out of events. */ income: number; wages: number; events: number; /** Multiplier on the fee for signing or winning over a customer. */ fees: number; /** Extra bank credit, kr (may be negative). */ credit: number }
export const DIFFICULTY: Record<Difficulty, Ease & { label: string; about: string }> = {
  easy: { label: loc('Easy'), about: loc('More cash, better pay, cheaper staff. Room to learn and to make mistakes.'), cash: 10_000_000, income: 1.15, wages: 0.65, events: 0.6, fees: 0.65, credit: 3_000_000 },
  medium: { label: loc('Medium'), about: loc('The game as designed: careful signing and market work pay off.'), cash: FINANCE.handStartCash, income: 1, wages: 1, events: 1, fees: 1, credit: 0 },
  hard: { label: loc('Hard'), about: loc('Less cash and thinner margins. Every contract has to earn its place.'), cash: 5_000_000, income: 0.9, wages: 1.1, events: 1.25, fees: 1, credit: -1_000_000 },
};
export const DIFFICULTIES = Object.keys(DIFFICULTY) as Difficulty[];
