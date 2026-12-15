// World and balance data for the MVP region. Money is in kronor (kr).
// Values marked WIKI are anchored in flex-wiki (flexnavet.se); the rest are design assumptions.

export type AssetType = 'industry' | 'freezer' | 'heatpump' | 'ev' | 'battery';
export const ASSET_TYPES: AssetType[] = ['industry', 'freezer', 'heatpump', 'ev', 'battery'];

export interface AssetSpec {
  label: string;
  mw: number;            // controllable power per site or cluster
  firstYear: number;     // general availability
  recruitCost: number;   // kr per site (batteries use BATTERY_CAPEX instead)
  share: number;         // FSP share of gross income. WIKI: 20% aggregator fee for households
  fastFactor: number;    // share of mw that counts in the fast frequency reserve (0 = not eligible)
  fastFromYear: number;  // year the type can first be remote-controlled fast enough
  slow: boolean;         // eligible for the winter peak reserve
  tariffService: boolean;// earns the peak-tariff savings fee
  hours: number;         // how long it can sustain a local activation per day
  reliability: [number, number]; // before 2017 (phone and spreadsheet era), from 2017
  winterOnly: boolean;
}

export const ASSETS: Record<AssetType, AssetSpec> = {
  industry: { label: 'Industrial load', mw: 5, firstYear: 2012, recruitCost: 400_000, share: 0.4, fastFactor: 0, fastFromYear: 9999, slow: true, tariffService: true, hours: 2, reliability: [0.85, 0.95], winterOnly: false },
  freezer: { label: 'Freezer warehouse', mw: 0.3, firstYear: 2012, recruitCost: 60_000, share: 0.35, fastFactor: 0.5, fastFromYear: 2017, slow: false, tariffService: true, hours: 1, reliability: [0.9, 0.97], winterOnly: false },
  heatpump: { label: 'Heat pump cluster (100 homes)', mw: 0.2, firstYear: 2017, recruitCost: 150_000, share: 0.2, fastFactor: 0.3, fastFromYear: 2017, slow: false, tariffService: false, hours: 2, reliability: [0.93, 0.93], winterOnly: true },
  ev: { label: 'EV charger cluster (50 chargers)', mw: 0.25, firstYear: 2019, recruitCost: 100_000, share: 0.2, fastFactor: 0.4, fastFromYear: 2019, slow: false, tariffService: false, hours: 2, reliability: [0.9, 0.9], winterOnly: false },
  battery: { label: 'Grid battery 1 MW / 1 MWh (owned)', mw: 1, firstYear: 2014, recruitCost: 0, share: 1, fastFactor: 1, fastFromYear: 2017, slow: false, tariffService: false, hours: 1, reliability: [0.99, 0.99], winterOnly: false },
};

/** A group of sites (one town, one asset type) serves exactly one product at a time. */
export type Product = 'tariff' | 'winter' | 'fast' | 'local' | 'conditional' | 'trade';
export const PRODUCTS: Product[] = ['tariff', 'winter', 'fast', 'local', 'conditional', 'trade'];
export const PRODUCT_LABEL: Record<Product, string> = { tariff: 'Tariff savings', winter: 'Winter peak reserve', fast: 'Fast frequency reserve', local: 'Local flexibility market', conditional: 'Conditional agreement', trade: 'Price trading' };
export type ResearchId = string;
export interface ResearchSpec { name: string; description: string; effect: string; cost: number; months: number; availableFrom: number; requires?: ResearchId[] }
/** Latest result of one seasonal tender. bid is a fraction of the ceiling price. */
export interface TenderResult { year: number; market: 'winter' | 'local'; key: string; name: string; needMw: number; ceilingKrPerMw: number; offers: { company: string; name: string; offeredMw: number; bid: number; wonMw: number; /** MW offered beyond the single-supplier cap, which could not win. */ cappedMw?: number }[] }
export type ResearchState = 'done' | 'active' | 'available' | 'needs' | 'future' | 'standard';
export interface ResearchView { id: ResearchId; name: string; description: string; effect: string; cost: number; months: number; availableFrom: number; standardFrom: number; requires: ResearchId[]; state: ResearchState }

export const START_YEAR = 2012;
export const END_YEAR = 2026; // inclusive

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
export const batteryCapex = byYear({ 2014: 12_000_000, 2017: 8_000_000, 2019: 6_000_000, 2021: 4_500_000, 2023: 3_800_000, 2026: 2_800_000 });
export const BATTERY_UPKEEP = 100_000; // kr per year
/** What a used, operating battery fetches when sold, kr. */
export const batteryResale = (year: number): number => 0.45 * batteryCapex(year);
/** Ending a customer contract early costs this share of the signing cost. */
export const RELEASE_FEE_SHARE = 0.2;

/** Fast reserve: unsaturated value in kr per MW per year. WIKI: ~4.5M theoretical at 2021-23 prices. */
export const fastReserveBase = byYear({ 2017: 1_500_000, 2018: 1_800_000, 2019: 2_200_000, 2020: 2_800_000, 2021: 3_500_000, 2026: 3_500_000 });
/** Year the fast reserve opens in a game without regulatory uncertainty; each game draws its own date around it (see REFORMS). */
export const FAST_RESERVE_OPENS = 2017;
export type ReformId = 'fast' | 'local' | 'conditional';
/** Market reforms. Each game draws the real date within spreadMonths of the base year; companies only ever see the nearest year. */
export const REFORMS: Record<ReformId, { name: string; short: string; baseYear: number; opened: string }> = {
  fast: { name: 'Fast reserve opens to batteries and loads', short: 'the fast reserve', baseYear: 2017, opened: 'Riksnätet opens the fast frequency reserve to batteries, and to aggregated loads that pass prequalification.' },
  local: { name: 'Local flexibility markets', short: 'local flexibility markets', baseYear: 2019, opened: 'Grid companies may now buy local flexibility where transformers run hot.' },
  conditional: { name: 'Conditional connection agreements', short: 'conditional agreements', baseYear: 2022, opened: 'Grid companies may now sign conditional agreements (villkorade avtal) where transformers are strained: a fixed fee for accepting curtailment on their signal, and a smaller need to buy on the local market.' },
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
/** Fast reserve supply from everyone who is not a modelled company (hydro, other batteries), MW. WIKI: ~8x overhang by 2026. */
export const backgroundFastSupply = byYear({ 2017: 5, 2018: 10, 2019: 15, 2020: 22, 2021: 35, 2022: 55, 2023: 95, 2024: 170, 2025: 260, 2026: 350 });
export const DISTURBANCES_PER_YEAR = 35;      // events that call the fast reserve
export const FAST_PENALTY_HOURS = 24;         // a failed MW loses this many hours of availability pay

/** Winter peak reserve: seasonal tender for slow loads, Dec-Feb. Assumption. */
/** The reserve is bought per zone: the south (FM4) is the deficit area and buys most. */
export const WINTER_RESERVE = { mwBought: 24, mwBoughtByZone: { FM3: 6, FM4: 18 } as Record<'FM3' | 'FM4', number>, krPerMwSeason: 400_000, activationKrPerMwh: 2_000, penaltyKrPerMwh: 5_000, scarcityLoadRatio: 0.9,
  /** No company may win more than this share of a zone's need: the system operator will not depend on one supplier. */
  maxShare: 0.6,
  /** Fjällkraft's reserve power plants offer the whole need in every tender. Their price drifts from year to year between these bounds (fractions of the ceiling) and is only known once the tender is held. */
  incumbent: { id: 'incumbent', name: 'Fjällkraft reserve plants', start: 0.85, min: 0.62, max: 0.97, drift: 0.08 },
  /** How far under last year's incumbent price a company should expect to bid to win. */
  expectedDiscount: 0.06 };
/** Peak-tariff savings service, kr per MW per year gross. Assumption. */
export const TARIFF_SAVING_KR_PER_MW_YEAR = 260_000;
/** Peak shaving is worth more where the transformer is strained. Input: last year's highest loading (1 = at the limit). */
export const gridValue = (peakLoading: number): number => Math.min(2, Math.max(0.1, (peakLoading - 0.7) / 0.2));
/** Yearly cost per signed site for control equipment, metering and customer care, kr. */
export const SERVICE_COST: Record<AssetType, number> = { industry: 40_000, freezer: 10_000, heatpump: 12_000, ev: 10_000, battery: 0 };
/** Months from signature (or order) until the asset earns: installation, prequalification and testing; delivery and grid connection for batteries. */
export const leadMonths = (asset: AssetType, year: number): number =>
  asset === 'battery' ? (year < 2020 ? 12 : 9) : { industry: 6, freezer: 3, heatpump: 4, ev: 3 }[asset] - (year >= 2020 ? 1 : 0);
/** Chance that the prequalification test fails once, which costs a retest. */
export const QUALIFY = { failChance: [0.3, 0.12], retestMonths: 2 };

/** Local flexibility market. krPerMwSeason is the tender ceiling (WIKI: 236,000 SEK/MW/season was a typical cleared price); 2,350-3,800 SEK/MWh activation; ~16,000 at a hotspot. */
export const LOCAL_MARKET = { opens: 2019, krPerMwSeason: 400_000, activationKrPerMwh: 3_000, hotspotActivationKrPerMwh: 16_000, penaltyKrPerMwh: 6_000, maxCallHoursPerDay: 2, openAboveLoading: 0.95 };
export const DSO = { connectionCapOverLimit: 1.08, reinforceAfterUnservedHours: 20, reinforceLeadYears: 4, reinforceFactor: 1.3 };

export const FINANCE = { startCash: 5_000_000, creditLimit: 5_000_000, /** The bank adds this share of what contracts and batteries are worth, re-rated once a year. */ creditAssetShare: 0.5, /** Yearly interest on used credit: from interestBase on the first krona to interestBase + interestSlope with the whole limit drawn. */ interest: 0.06, interestBase: 0.05, interestSlope: 0.05, staffCostPerYear: 700_000, overheadPerYear: 150_000, monthsBelowLimitToBankrupt: 3, sitesPerStaff: 15, mwPerStaff: 20, founders: 2, recruitsPerStaffPerMonth: 2 };
export const CHURN = { basePerMonth: 0.004, perActivationHour: 0.0005 };
/** Customers only leave for another company's offer. The holder can match it (always works), talk them round (a gamble) or let them go. */
export const RETENTION = { noticeMonths: 1, bonusShare: 0.5, talkChance: { offer: 0.5, fatigue: 0.3 } };
/** Poaching a rival's customer: the offer costs this share of the normal signing cost, a failed offer loses failLossShare of it, and the switch takes switchMonths. */
export const POACH = { costShare: 1.5, successChance: 0.6, failLossShare: 0.35, switchMonths: 1 };

/** Wholesale price level per year, kr per MWh. Loosely follows real Nordic history. */
export const priceLevel = byYear({ 2012: 320, 2015: 220, 2018: 450, 2020: 180, 2021: 650, 2022: 1200, 2023: 600, 2024: 420, 2026: 520 });

export interface TownSpec { x: number; y: number; id: string; name: string; zone: 'FM3' | 'FM4'; hub: string; peakMw: number; limitMw: number; growth: number; hotspot?: boolean; sites: Record<Exclude<AssetType, 'battery'>, number> }
export interface HubSpec { x: number; y: number; id: string; name: string; zone: 'FM3' | 'FM4'; limitMw: number }

export const HUBS: HubSpec[] = [
  { id: 'H1', x: 900, y: 300, name: 'Tallfors regional', zone: 'FM3', limitMw: 190 },
  { id: 'H2', x: 620, y: 520, name: 'Stålvik regional', zone: 'FM4', limitMw: 330 },
  { id: 'H3', x: 1060, y: 730, name: 'Björkhamn regional', zone: 'FM4', limitMw: 250 },
];

export const TOWNS: TownSpec[] = [
  { id: 'T01', x: 985, y: 205, name: 'Tallfors', zone: 'FM3', hub: 'H1', peakMw: 55, limitMw: 75, growth: 0.010, sites: { industry: 2, freezer: 3, heatpump: 6, ev: 3 } },
  { id: 'T02', x: 640, y: 160, name: 'Norrsund', zone: 'FM3', hub: 'H1', peakMw: 40, limitMw: 52, growth: 0.012, sites: { industry: 1, freezer: 2, heatpump: 5, ev: 2 } },
  { id: 'T03', x: 1215, y: 335, name: 'Isfjärd', zone: 'FM3', hub: 'H1', peakMw: 30, limitMw: 36, growth: 0.022, sites: { industry: 1, freezer: 2, heatpump: 4, ev: 2 } },
  { id: 'T04', x: 520, y: 575, name: 'Stålvik', zone: 'FM4', hub: 'H2', peakMw: 120, limitMw: 150, growth: 0.015, sites: { industry: 2, freezer: 8, heatpump: 10, ev: 8 } },
  { id: 'T05', x: 415, y: 640, name: 'Stålvik hamn', zone: 'FM4', hub: 'H2', peakMw: 70, limitMw: 80, growth: 0.030, hotspot: true, sites: { industry: 1, freezer: 6, heatpump: 4, ev: 5 } },
  { id: 'T06', x: 705, y: 665, name: 'Gråvik', zone: 'FM4', hub: 'H2', peakMw: 45, limitMw: 55, growth: 0.024, sites: { industry: 0, freezer: 4, heatpump: 8, ev: 5 } },
  { id: 'T07', x: 825, y: 495, name: 'Kvarnlid', zone: 'FM4', hub: 'H2', peakMw: 35, limitMw: 46, growth: 0.012, sites: { industry: 0, freezer: 2, heatpump: 6, ev: 3 } },
  { id: 'T08', x: 985, y: 815, name: 'Björkhamn', zone: 'FM4', hub: 'H3', peakMw: 90, limitMw: 108, growth: 0.020, sites: { industry: 1, freezer: 7, heatpump: 9, ev: 7 } },
  { id: 'T09', x: 1190, y: 715, name: 'Solnäs', zone: 'FM4', hub: 'H3', peakMw: 50, limitMw: 58, growth: 0.027, sites: { industry: 0, freezer: 4, heatpump: 8, ev: 6 } },
  { id: 'T10', x: 770, y: 905, name: 'Skärö', zone: 'FM4', hub: 'H3', peakMw: 25, limitMw: 32, growth: 0.015, sites: { industry: 0, freezer: 2, heatpump: 5, ev: 2 } },
];

/** Map size in world units, and the transmission backbone drawn on it (flows on it are not simulated yet). */
export const WORLD = { width: 1600, height: 1000, zoneBorderY: 410 };
export const BACKBONE = { source: { id: 'TS', name: 'Fjällkraft hydro', x: 1120, y: 95 }, path: ['TS', 'H1', 'H2', 'H3'], limitsMw: [700, 560, 240] };

// ---------- value stacking and bidding ----------
/** krPerMwSeason in WINTER_RESERVE and LOCAL_MARKET are ceiling prices: tenders are pay-as-bid at a fraction of them. */
export const BID = { min: 0.3, max: 1, default: 0.7 };
/** Whether an asset type can serve a product at all in a given year (research may still be needed for loads in the fast reserve). */
/** open says which reforms have happened in this game; without it the base years apply. Batteries are ready the day the fast reserve opens, loads once their controls are fast enough. */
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

// ---------- research ----------
export const GENERAL_AVAILABILITY_YEARS = 5;
export const RESEARCH: Record<ResearchId, ResearchSpec> = {
  metering: { name: 'Hourly remote metering', description: 'Replace monthly manual readings with hourly remote meters at every customer.', effect: 'Customers deliver far more reliably when called, so fewer penalties.', cost: 600_000, months: 6, availableFrom: 2012 },
  platform: { name: 'Control platform', description: 'One system to dispatch every site instead of phone calls and spreadsheets.', effect: 'Each employee can run twice as many sites and megawatts.', cost: 1_800_000, months: 9, availableFrom: 2014, requires: ['metering'] },
  baseline: { name: 'Verified baselines and submetering', description: 'A meter on the flexible load itself, and a baseline method the buyers have signed off.', effect: 'Buyers can no longer claw back part of a season\'s pay from the winter reserve or a local market, and delivery audits become mild.', cost: 500_000, months: 6, availableFrom: 2015, requires: ['metering'] },
  forecasting: { name: 'Load and weather forecasting', description: 'Predict what each customer can deliver before promising it.', effect: 'Halves delivery shortfalls and the customer fatigue from activations.', cost: 400_000, months: 5, availableFrom: 2015, requires: ['metering'] },
  fastPrequal: { name: 'Fast reserve prequalification for loads', description: 'Sub-second control and the test regime Riksnätet demands of aggregated loads.', effect: 'Freezers, heat pumps and EV chargers may be assigned to the fast frequency reserve. Batteries never need this.', cost: 1_800_000, months: 8, availableFrom: 2016, requires: ['platform'] },
  onboarding: { name: 'Digital onboarding', description: 'Standard hardware kits and remote commissioning for new customers.', effect: 'Installation and testing of new customers take 40% less time and tests fail half as often.', cost: 500_000, months: 5, availableFrom: 2018, requires: ['platform'] },
  trading: { name: 'Battery trading algorithms', description: 'Automated bidding of batteries against hourly prices.', effect: 'Price trading earns 2.5 times more, and batteries in the fast reserve also trade on the side.', cost: 400_000, months: 4, availableFrom: 2018, requires: ['forecasting'] },
  autopilot: { name: 'Market autopilot', description: 'Rules that watch prices and tenders and move each group of sites without anyone lifting a finger.', effect: 'Each month every group moves to the product that pays best, and into the seasonal tenders in October. Switch it on or off in Markets.', cost: 500_000, months: 4, availableFrom: 2017, requires: ['platform'] },
  optimizer: { name: 'Portfolio optimiser', description: 'Co-optimises each site across products hour by hour.', effect: 'Groups in the fast reserve or a local market also earn half of their tariff savings: true value stacking.', cost: 2_000_000, months: 9, availableFrom: 2019, requires: ['platform', 'forecasting'] },
};
export const RESEARCH_IDS: ResearchId[] = Object.keys(RESEARCH);
/** The year a technology becomes standard for everyone, free of charge. */
export const standardFrom = (id: ResearchId): number => RESEARCH[id].availableFrom + GENERAL_AVAILABILITY_YEARS;
/** A technology gets cheaper every year after it appears, and is free once standard. */
export const researchCost = (id: ResearchId, year: number): number =>
  year >= standardFrom(id) ? 0 : Math.round(RESEARCH[id].cost * Math.max(0.4, 1 - 0.15 * Math.max(0, year - RESEARCH[id].availableFrom)));

/** Operations: things that happen to a company run by a person, each with a choice to make. Scripted companies are not affected. */
export const OPS = {
  /** Hours to answer before the cautious default is taken. */
  deadlineHours: 72,
  cold: { noiseBelow: -6, cooldownDays: 150, days: 10, readyCostPerStaff: 18_000, readyCostPerSite: 2_500, readyShortfall: 0.2, pushBonus: 0.4, pushFatigue: 2.5 },
  fault: { chancePerDay: 1 / 240, cooldownDays: 60, /** The paid fix costs this share of the income that waiting would lose, drawn per incident, never less than the table's base price. */ fixShareOfLoss: [0.7, 1.5] },
  dilemma: { chancePerDay: 1 / 90, cooldownDays: 270, minSites: 4 },
  request: { loadingAbove: 0.88, cooldownDays: 120, hours: 18, krPerMwh: 1400, counterFactor: 2, counterChance: 0.45, fatigueHours: 6, goodwill: 0.25, goodwillLossOnCounter: 0.1, tariffBonusAtFullGoodwill: 0.25, goodwillDecayPerYear: 0.3 },
};
/** One way things break. Texts may use {what} (the affected sites), {town} and {mw}. cost is kr, scaled by the square root of the number of sites. */
export interface FaultSpec { key: string; assets: AssetType[]; fromYear?: number; /** 'one' site, 'half' of the group or 'all' of it. */ hit: 'one' | 'half' | 'all'; title: string; text: string;
  waitLabel: string; waitDays: number; fixLabel: string; fixDays: number; cost: number;
  /** A third, uncertain way out. */ third?: { label: string; detail: string; needs?: ResearchId; chance: number; okDays: number; failDays: number } }
const SITES: AssetType[] = ['industry', 'freezer', 'heatpump', 'ev'];
export const FAULTS: FaultSpec[] = [
  { key: 'link', assets: SITES, hit: 'half', title: 'Control link down in {town}', text: 'The control link to {what} in {town} has failed. {mw} MW earns nothing until it works again.',
    waitLabel: 'Wait for the service round', waitDays: 24, fixLabel: 'Send a technician now', fixDays: 2, cost: 7_000,
    third: { label: 'Try a remote reset', detail: 'Free with your control platform.', needs: 'platform', chance: 0.7, okDays: 0, failDays: 7 } },
  { key: 'storm', assets: SITES, hit: 'all', title: 'Storm damage around {town}', text: 'A storm has brought down lines around {town}. {what} are without power or contact, and {mw} MW is out.',
    waitLabel: 'Wait for the grid company to restore power', waitDays: 6, fixLabel: 'Rent mobile links and generators', fixDays: 1, cost: 9_000 },
  { key: 'modem', assets: ['freezer', 'heatpump', 'ev'], fromYear: 2018, hit: 'all', title: 'Old mobile network switched off', text: 'The mobile operator has shut down its old network, and the modems at {what} in {town} have lost contact. {mw} MW is out.',
    waitLabel: "Wait for the supplier's free replacement", waitDays: 35, fixLabel: 'Buy new modems today', fixDays: 4, cost: 9_000 },
  { key: 'firmware', assets: ['heatpump', 'ev'], fromYear: 2017, hit: 'all', title: 'Firmware update breaks control in {town}', text: 'The manufacturer pushed a firmware update overnight and {what} in {town} no longer answer your signals. {mw} MW is out.',
    waitLabel: "Wait for the manufacturer's patch", waitDays: 18, fixLabel: 'Pay an integrator for a workaround', fixDays: 3, cost: 12_000,
    third: { label: 'Roll back the update remotely', detail: 'Free with your control platform.', needs: 'platform', chance: 0.6, okDays: 0, failDays: 10 } },
  { key: 'compressor', assets: ['freezer'], hit: 'one', title: 'Compressor breakdown in {town}', text: 'A compressor has failed at a freezer warehouse in {town}. The owner will not let it flex until the cold chain is safe again. {mw} MW is out.',
    waitLabel: 'Let the owner repair it', waitDays: 30, fixLabel: 'Share the repair bill to speed it up', fixDays: 5, cost: 15_000 },
  { key: 'rebuild', assets: ['industry'], hit: 'one', title: 'Production line rebuild in {town}', text: 'A plant in {town} is rebuilding a production line and says it cannot shed load during the works. {mw} MW is out.',
    waitLabel: 'Accept the pause', waitDays: 45, fixLabel: 'Pay for a bypass so another line can flex', fixDays: 7, cost: 40_000,
    third: { label: 'Negotiate a shorter pause', detail: 'Costs nothing but a favour.', chance: 0.5, okDays: 15, failDays: 45 } },
  { key: 'staff', assets: ['industry', 'freezer'], hit: 'one', title: 'New shift manager in {town} refuses calls', text: 'A new shift manager at a customer in {town} hangs up on dispatch: nobody told them about the contract. {mw} MW does not respond.',
    waitLabel: 'Send the paperwork again', waitDays: 14, fixLabel: 'Visit and train the shift', fixDays: 2, cost: 8_000 },
  { key: 'inverter', assets: ['battery'], hit: 'one', title: 'Inverter fault in {town}', text: 'The inverter of your grid battery in {town} has failed. {mw} MW earns nothing until it is replaced.',
    waitLabel: 'Wait for the warranty repair', waitDays: 24, fixLabel: 'Fly in a spare inverter', fixDays: 2, cost: 60_000 },
  { key: 'cooling', assets: ['battery'], hit: 'one', title: 'Battery overheating in {town}', text: 'The battery container in {town} overheated. The fire inspector has shut it until the cooling is approved. {mw} MW is out.',
    waitLabel: 'Wait for an inspection slot', waitDays: 40, fixLabel: 'Upgrade the cooling and pay for a priority inspection', fixDays: 6, cost: 90_000 },
  { key: 'relay', assets: ['battery'], hit: 'one', title: 'Battery disconnected in {town}', text: 'A protection relay tripped and cut your battery in {town} off from the grid. {mw} MW is out.',
    waitLabel: "Wait for the grid company's technician", waitDays: 9, fixLabel: 'Pay the call-out fee', fixDays: 1, cost: 12_000,
    third: { label: 'Try a remote reset', detail: 'Free with your control platform.', needs: 'platform', chance: 0.8, okDays: 0, failDays: 9 } },
];
/** Buying a rival, and rivals bidding for a company that is deep in bank credit. */
export const TAKEOVER = {
  /** A rival with less cash than this is in distress and can be bought at asset value. */
  distressCash: 2_000_000,
  /** Share of the signing cost a contract is worth to a buyer; batteries count at resale value. */
  siteValueShare: 0.7, baseValue: 1_000_000,
  /** A healthy rival can still be bought, at this multiple of its value. */
  hostilePremium: 2.5,
  /** A rival bids for a hand-run company once it has used this share of its bank credit; at most one bid per cooldown. */
  bidWhenCreditUsed: 0.5, bidCooldownDays: 300, bidValueShare: 0.6,
};
/** Without verified baselines, a buyer may dispute a season's deliveries afterwards and take back part of what it paid for that season. */
export const CLAWBACK = { chance: 0.4, share: [0.1, 0.3] as [number, number], minKr: 15_000,
  reasons: ['the meters could not tell the response from the ordinary swings in load', 'the baseline was set from too few days', 'the rebound after each activation was counted against the delivery', 'two sites behind one meter were paid as if each had delivered'] };
/** How much milder a delivery audit is for a company with verified baselines. */
export const AUDIT_WITH_BASELINE = { costFactor: 0.35, luck: 0.85, outFactor: 0.33 };
export type IncidentKind = 'cold' | 'fault' | 'request' | 'dilemma' | 'bid';
export interface IncidentOption { key: string; label: string; detail: string; cost?: number }
/** Something that needs a decision. The first option is the cautious default taken when the deadline passes. */
export interface Incident { id: number; kind: IncidentKind; title: string; text: string; town?: string; asset?: AssetType; count?: number; /** Which FAULTS entry this is. */ fault?: string; /** Which DILEMMAS entry this is, and the company's monthly income when it arose (costs scale with it). */ dilemma?: string; scale?: number; /** The company had verified baselines, so the audit is mild. */ soft?: boolean; mw?: number; pay?: number; options: IncidentOption[]; startHour: number; deadlineHour: number }

/** What one answer to a dilemma does. Costs are months of the company's average income, never below floor (kr). */
export interface Effect { costMonths?: number; floor?: number; /** Customers of the affected group that leave for good. */ loseSites?: number;
  /** Days out of service for share (default all) of the affected group, or for exactly outCount sites. */ outDays?: number; outShare?: number; outCount?: number;
  /** Days the whole portfolio is out of service. */ allOutDays?: number; /** Employees that leave. */ staffLost?: number; /** Extra activation hours' worth of wear on every customer type. */ fatigue?: number;
  /** A gamble: with probability p the lucky effect applies, otherwise the unlucky one. */ chance?: { p: number; lucky: Effect; unlucky: Effect } }
/** A choice between bad options. The first option carries no price up front, so it can always be taken, and is the default at the deadline. Texts may use {what}, {town} and {rival}. */
export interface DilemmaSpec { key: string; /** The group it strikes: the largest of these asset types, or the whole company. */ target: AssetType[] | 'company'; title: string; text: string;
  options: { key: string; label: string; lead: string; effect: Effect }[] }
export const DILEMMAS: DilemmaSpec[] = [
  { key: 'share', target: ['industry'], title: 'A plant in {town} wants a bigger share', text: 'The owner of an industrial customer in {town} has seen what flexibility pays and wants a larger cut, or the plant stops taking your calls.', options: [
    { key: 'refuse', label: 'Refuse and hope they stay', lead: 'They may be bluffing.', effect: { chance: { p: 0.5, lucky: {}, unlucky: { loseSites: 1 } } } },
    { key: 'pay', label: 'Pay a one-off bonus', lead: 'They stay.', effect: { costMonths: 1.2, floor: 120_000 } },
    { key: 'pause', label: 'Offer two months without calls', lead: 'They stay, but earn you nothing meanwhile.', effect: { outDays: 60, outCount: 1 } } ] },
  { key: 'audit', target: ['industry', 'freezer', 'heatpump', 'ev'], title: 'Delivery audit in {town}', text: 'The grid company has audited {what} in {town} and claims you were paid for megawatts that never showed up.', options: [
    { key: 'contest', label: 'Contest the claim', lead: 'Your meter data might hold up.', effect: { chance: { p: 0.4, lucky: {}, unlucky: { costMonths: 2.4, floor: 200_000 } } } },
    { key: 'pay', label: 'Pay the claim', lead: 'The matter is closed.', effect: { costMonths: 1.2, floor: 100_000 } },
    { key: 'suspend', label: 'Accept a suspension instead', lead: 'No money changes hands.', effect: { outDays: 45 } } ] },
  { key: 'cyber', target: 'company', title: 'Intruder in the dispatch system', text: 'Someone has been inside your dispatch system. Nothing has been switched yet, but nobody can say what they left behind.', options: [
    { key: 'carry', label: 'Carry on and watch the logs', lead: 'It may have been nothing.', effect: { chance: { p: 0.45, lucky: {}, unlucky: { costMonths: 2, floor: 200_000, loseSites: 2 } } } },
    { key: 'shutdown', label: 'Shut everything down and rebuild', lead: 'Safe, and slow.', effect: { allOutDays: 14 } },
    { key: 'consultants', label: 'Fly in security consultants', lead: 'Cleaned up over a weekend.', effect: { costMonths: 1.5, floor: 150_000 } } ] },
  { key: 'engineer', target: 'company', title: 'Your lead engineer has an offer', text: '{rival} has offered your lead engineer a job. Several customers deal with nobody else.', options: [
    { key: 'letgo', label: 'Wish them well', lead: 'The customers they looked after follow them out.', effect: { staffLost: 1, loseSites: 2 } },
    { key: 'counter', label: 'Make a counter-offer', lead: 'They stay.', effect: { costMonths: 1, floor: 100_000 } },
    { key: 'promise', label: 'Promise a stake in the company later', lead: 'Words are cheap, and sometimes they work.', effect: { chance: { p: 0.5, lucky: {}, unlucky: { staffLost: 1, loseSites: 2, fatigue: 10 } } } } ] },
  { key: 'supplier', target: ['freezer', 'heatpump', 'ev', 'industry'], title: 'Control box maker bankrupt', text: 'The maker of the control boxes at {what} in {town} has gone bankrupt, and half the boxes fail the new certification.', options: [
    { key: 'limp', label: 'Run with what still passes', lead: 'The rest wait for a new supplier.', effect: { outDays: 60, outShare: 0.5 } },
    { key: 'replace', label: 'Replace every box now', lead: 'New hardware within the week.', effect: { costMonths: 1.5, floor: 120_000 } },
    { key: 'used', label: 'Buy second-hand boxes', lead: 'Cheaper, if they pass.', effect: { costMonths: 0.5, floor: 40_000, chance: { p: 0.6, lucky: {}, unlucky: { outDays: 60, outShare: 0.5 } } } } ] },
  { key: 'union', target: ['industry', 'freezer'], title: 'Union objects in {town}', text: 'The union at one of your customers in {town} objects to night-time activations and threatens to stop the contract.', options: [
    { key: 'refuse', label: 'Hold to the contract', lead: 'The customer sides with its staff.', effect: { loseSites: 1 } },
    { key: 'compensate', label: 'Pay shift compensation', lead: 'Everyone keeps working.', effect: { costMonths: 0.8, floor: 80_000 } },
    { key: 'renegotiate', label: 'Stop calls while you renegotiate', lead: 'It takes a month and a half.', effect: { outDays: 45, outCount: 1 } } ] },
  { key: 'rules', target: 'company', title: 'New data protection rules', text: 'New rules on metering data come into force: every customer contract must be signed again before you may control the site.', options: [
    { key: 'slow', label: 'Re-sign them yourselves', lead: 'Nothing runs until the paperwork is done.', effect: { allOutDays: 10 } },
    { key: 'lawyers', label: 'Hire a law firm to do it in days', lead: 'No interruption.', effect: { costMonths: 1.2, floor: 120_000 } },
    { key: 'ignore', label: 'Carry on and sign as contracts come up', lead: 'The regulator may not look.', effect: { chance: { p: 0.5, lucky: {}, unlucky: { costMonths: 2.5, floor: 250_000 } } } } ] },
];
