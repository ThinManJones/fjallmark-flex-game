// Scripted strategies. They stand in for the player in headless tests and drive the computer rivals.
import { loc } from '../i18n/i18n.ts';
import * as D from './data.ts';
import type { Action, Bot, Company, Simulation } from './sim.ts';

type Small = 'industry' | 'freezer' | 'genset' | 'heatpump' | 'ev';

/** Towns ordered by how stressed their transformer is: congested towns have local markets. */
const townsByStress = (sim: Simulation): string[] =>
  [...sim.towns].sort((a, b) => b.demandMw / b.limitMw + (b.marketOpen ? 1 : 0) - (a.demandMw / a.limitMw + (a.marketOpen ? 1 : 0))).map((t) => t.spec.id);

function recruitUpTo(sim: Simulation, me: Company, asset: Small, target: number, perMonth: number, buffer = 500_000, order: (sim: Simulation) => string[] = townsByStress, minEstimate = -Infinity): Action[] {
  const out: Action[] = [];
  let need = Math.min(perMonth, target - sim.count(me, asset) - sim.pending(me, asset));
  if (need <= 0 || sim.year < D.ASSETS[asset].firstYear) return out;
  let cash = me.cash;
  for (const town of order(sim)) {
    if (need <= 0) break;
    const n = Math.min(need, sim.freeSites(town, asset));
    if (sim.estimateYearly(town, asset, me) < minEstimate) continue;
    if (n <= 0 || cash - n * D.ASSETS[asset].recruitCost < buffer - sim.creditLimit(me) * 0.4) continue;
    out.push({ type: 'recruit', town, asset, count: n }); need -= n; cash -= n * D.ASSETS[asset].recruitCost;
  }
  return out;
}
const staffUp = (sim: Simulation, me: Company): Action => ({ type: 'setStaff', staff: sim.staffRequired(me) });

/** Kr a site must be expected to earn per year before it is worth a share of an employee's time. */
const WORTH_IT = 55_000;
/** Grid-aware: signs only where the expected income covers its share of staff, most strained towns first. */
const pick = (sim: Simulation, me: Company, asset: Small, target: number): Action[] => recruitUpTo(sim, me, asset, target, 1, 500_000, townsByStress, WORTH_IT);
/** Signs customers where the grid needs them but never touches assignments, bids or research after that. */
export const carefulStatic: Bot = (sim, me) => [
  staffUp(sim, me),
  ...pick(sim, me, 'industry', 5),
  ...pick(sim, me, 'freezer', 20),
  ...pick(sim, me, 'genset', 12),
  ...pick(sim, me, 'heatpump', 30),
  ...pick(sim, me, 'ev', 20),
];

/** The product a group will serve next month. */
const planned = (c: Company, town: string, asset: D.AssetType): D.Product => c.assignNext[town][asset] ?? c.assign[town][asset];
/** Moves every unlocked group to the product that pays best for the coming months. */
export function autoAssign(sim: Simulation, me: Company): Action[] {
  const out: Action[] = [];
  for (const t of D.TOWNS) for (const a of D.ASSET_TYPES) {
    if (!me.holdings[t.id][a] || sim.locked(me, t.id, a)) continue;
    const best = sim.bestProduct(me, t.id, a);
    if (best !== planned(me, t.id, a)) out.push({ type: 'assign', town: t.id, asset: a, product: best });
  }
  return out;
}
/** Bids in October: the ceiling when nobody competes, lower the more MW is chasing the need. undercut is the company's own extra discount. */
export function autoBid(sim: Simulation, me: Company, undercut: number): Action[] {
  if (sim.month !== 9) return [];
  const out: Action[] = [];
  const level = (offered: number, need: number) => (offered <= need + 1e-6 ? 1 : Math.max(D.BID.min, 0.92 - 0.3 * Math.min(1, offered / need - 1) - undercut));
  for (const z of ['FM3', 'FM4'] as const) {
    const offered = sim.companies.reduce((n, c) => n + (sim.active(c) ? D.TOWNS.reduce((m, t) => m + (t.zone === z && planned(c, t.id, 'industry') === 'winter' ? c.holdings[t.id].industry * D.ASSETS.industry.mw : 0), 0) : 0), 0);
    // The reserve plants always offer the whole need, so a company only wins below their price: aim a little under last year's.
    const underIncumbent = Math.max(D.BID.min, sim.incumbentBid[z] - D.WINTER_RESERVE.expectedDiscount - undercut);
    out.push({ type: 'bid', market: 'winter', key: z, level: Math.min(level(offered, D.WINTER_RESERVE.mwBoughtByZone[z]), underIncumbent) });
  }
  for (const t of sim.towns) {
    if (!t.announced) continue;
    const offered = sim.companies.reduce((n, c) => n + (sim.active(c) ? D.ASSET_TYPES.reduce((m, a) => m + (planned(c, t.spec.id, a) === 'local' ? c.holdings[t.spec.id][a] * D.ASSETS[a].mw : 0), 0) : 0), 0);
    out.push({ type: 'bid', market: 'local', key: t.spec.id, level: level(offered, t.needMw) });
  }
  return out;
}
/** Starts the first technology in the list that is open and affordable with a cash buffer left over. */
export function autoResearch(sim: Simulation, me: Company, order: D.ResearchId[], buffer: number): Action[] {
  if (me.research.active) return [];
  for (const id of order) {
    const r = D.RESEARCH[id];
    if (sim.has(me, id) || (id === 'gridForming' && !sim.count(me, 'battery')) || D.tooLate(sim.hour, r.months) || sim.year < r.availableFrom || (r.requires ?? []).some((q) => !sim.has(me, q))) continue;
    if (me.cash - D.researchCost(id, sim.year) < buffer) return [];
    return [{ type: 'research', id }];
  }
  return [];
}
const RESEARCH_ORDER: D.ResearchId[] = ['metering', 'platform', 'fastPrequal', 'forecasting', 'optimizer', 'onboarding', 'trading', 'twoWay', 'cloud', 'gridForming', 'agent', 'v2g'];
/** Grid-aware customers, plus the running work: reassign every group to its best product, bid to win, and invest in tools. */
export const careful: Bot = (sim, me) => [
  ...carefulStatic(sim, me),
  ...autoAssign(sim, me),
  ...autoBid(sim, me, 0.06),
  ...autoResearch(sim, me, RESEARCH_ORDER, 1_200_000),
];

const buyBatteries = (sim: Simulation, me: Company, n: number): Action[] => {
  const town = townsByStress(sim).find((id) => sim.town(id).spec.zone === 'FM4') ?? 'T04';
  return n > 0 ? [{ type: 'buyBattery', town, count: n * D.MODULES_PER_MW }] : [];
};

/** Careful, plus one battery each January 2018-2021 once the frequency reserve is open, on credit when the bank allows it with some room to spare. */
export const timedBatteries: Bot = (sim, me) => [
  ...careful(sim, me),
  ...(sim.month === 0 && sim.reformOpen('fast') && sim.year >= 2018 && sim.year <= 2021 && me.cash - D.batteryCapex(sim.year) > -0.85 * sim.creditLimit(me) ? buyBatteries(sim, me, 1) : []),
];
/** Careful, plus three batteries each January 2022-2024: arriving after the crowd. */
export const lateRush: Bot = (sim, me) => [
  ...careful(sim, me),
  ...(sim.month === 0 && sim.year >= 2022 && sim.year <= 2024 ? buyBatteries(sim, me, 3) : []),
];
/** Buys batteries in 2014 and 2015, years before any market pays for them. */
export const earlyBatteries: Bot = (sim, me) => [
  ...(sim.year < 2014 ? careful(sim, me) : [staffUp(sim, me)]),
  ...(sim.month === 0 && (sim.year === 2014 || sim.year === 2015) ? buyBatteries(sim, me, 1) : []),
];
/** Towns with the most spare transformer capacity first: the opposite of looking for where the grid needs help. */
const townsByLeastStress = (sim: Simulation): string[] => [...sim.towns].sort((a, b) => a.stress - b.stress).map((t) => t.spec.id);
/** Signs every customer it can reach, starting where the grid is least strained, and hires to keep up. */
export const anywhere: Bot = (sim, me) => {
  const perMonth = me.staff * D.FINANCE.recruitsPerStaffPerMonth;
  return [
    { type: 'setStaff', staff: Math.max(sim.staffRequired(me), D.FINANCE.founders + Math.floor((sim.sites(me) + sim.pending(me)) / D.FINANCE.sitesPerStaff)) },
    ...D.SITE_TYPES.flatMap((a) => recruitUpTo(sim, me, a, 999, perMonth, 500_000, townsByLeastStress)),
  ];
};
/** Signs one industrial contract and then does nothing. */
export const idle: Bot = (sim, me) => (sim.hour === 0 ? [{ type: 'recruit', town: 'T01', asset: 'industry', count: 1 }] : []);

// ----- computer rivals -----
/** Fjordflex: a grid-aware aggregator that competes for the same customers in the strained towns. */
const rivalPick = (sim: Simulation, me: Company, asset: Small, target: number, buffer: number): Action[] => recruitUpTo(sim, me, asset, target, 1, buffer, townsByStress, WORTH_IT);
export const rivalAggregator: Bot = (sim, me) => [
  staffUp(sim, me),
  ...rivalPick(sim, me, 'industry', 5, 1_000_000),
  ...rivalPick(sim, me, 'freezer', 14, 1_000_000),
  ...rivalPick(sim, me, 'genset', 6, 1_000_000),
  ...rivalPick(sim, me, 'heatpump', 18, 1_000_000),
  ...rivalPick(sim, me, 'ev', 12, 1_000_000),
  ...autoAssign(sim, me),
  ...autoBid(sim, me, 0.03),
  ...autoResearch(sim, me, ['metering', 'platform', 'fastPrequal', 'forecasting', 'onboarding', 'optimizer', 'twoWay', 'gridForming'], 2_000_000),
  // Its loads earn in the winter reserve and local markets; batteries in the frequency reserve are competition it would rather meet later.
  ...(sim.month === 0 && sim.year === 2015 && !sim.reformOpen('fast') && me.cash > 6_000_000 ? [{ type: 'lobby', reform: 'fast', direction: 'slower' } as Action] : []),
];
/** Voltbjörn: a few well-placed customers, and batteries while one is expected to pay back within five years. */
export const rivalBatteryInvestor: Bot = (sim, me) => {
  const out: Action[] = [staffUp(sim, me), ...rivalPick(sim, me, 'industry', 2, 2_000_000), ...rivalPick(sim, me, 'freezer', 12, 2_000_000), ...rivalPick(sim, me, 'ev', 10, 2_000_000), ...autoAssign(sim, me), ...autoBid(sim, me, 0), ...(sim.count(me, 'battery') > 0 ? autoResearch(sim, me, ['forecasting', 'optimizer', 'trading', 'agent'], 1_000_000) : [])];
  const capex = D.batteryCapex(sim.year);
  const town = townsByStress(sim).find((id) => sim.town(id).spec.zone === 'FM4') ?? 'T04';
  // Batteries earn nothing until the frequency reserve opens, so it pays to hurry the ministry along.
  if (sim.month === 0 && !sim.reformOpen('fast') && me.lobbied < 1 && me.cash > 5_000_000) out.push({ type: 'lobby', reform: 'fast', direction: 'faster' });
  if (sim.reformOpen('fast') && sim.year <= 2021 && sim.month % 3 === 0 && sim.estimateYearly(town, 'battery', me) * D.MODULES_PER_MW * 5 > capex && me.cash - capex > -0.8 * sim.creditLimit(me)) out.push({ type: 'buyBattery', town, count: D.MODULES_PER_MW });
  return out;
};

/** Kilowatt & Söner: a family firm on half wages. Signs small sites for margins the others turn down, bids far under everyone in the tenders, and courts other companies' customers. */
export const rivalDiscounter: Bot = (sim, me) => {
  const thin = 22_000;
  const grab = (asset: Small, target: number) => recruitUpTo(sim, me, asset, target, 2, 200_000, townsByStress, thin);
  const out: Action[] = [staffUp(sim, me), ...grab('industry', 2), ...grab('freezer', 18), ...grab('genset', 6), ...grab('heatpump', 18), ...grab('ev', 12), ...autoAssign(sim, me), ...autoBid(sim, me, 0.12),
    ...autoResearch(sim, me, ['metering', 'forecasting'], 2_500_000), ...autoResearch(sim, me, ['platform', 'fastPrequal'], 5_000_000)];
  // Every quarter it raids a small site from a scripted company. People who run their own company are courted through offers
  // they can answer instead (see the month end).
  if (sim.month % 3 === 1 && me.cash > 1_500_000) {
    const prey = sim.companies.filter((c) => c !== me && c.bot && sim.active(c)).flatMap((c) => D.TOWNS.flatMap((t) => (['freezer', 'heatpump', 'ev'] as const).filter((a) => c.holdings[t.id][a] > 0).map((a) => ({ c, t, a, worth: sim.estimateYearly(t.id, a, me) }))))
      .filter((x) => x.worth > thin).sort((x, y) => y.worth - x.worth)[0];
    if (prey) out.push({ type: 'poach', from: prey.c.id, town: prey.t.id, asset: prey.a });
  }
  return out;
};

// ----- newcomers (late game, see lategame.ts) -----
/** Nordvolt: backed by a utility, builds grid batteries as long as one pays back within six years, with no end date. */
export const entrantBatteryBuilder: Bot = (sim, me) => {
  const out: Action[] = [staffUp(sim, me), ...rivalPick(sim, me, 'industry', 1, 3_000_000), ...autoAssign(sim, me), ...autoBid(sim, me, 0.02), ...autoResearch(sim, me, ['forecasting', 'fastPrequal', 'optimizer', 'trading', 'agent'], 3_000_000)];
  const capex = D.batteryCapex(sim.year);
  const town = townsByStress(sim).find((id) => sim.town(id).spec.zone === 'FM4') ?? 'T04';
  if (sim.reformOpen('fast') && sim.month % 3 === 1 && sim.count(me, 'battery') + sim.pending(me, 'battery') < 10 * D.MODULES_PER_MW && sim.estimateYearly(town, 'battery', me) * D.MODULES_PER_MW * 6 > capex && me.cash > capex * 0.6) out.push({ type: 'buyBattery', town, count: D.MODULES_PER_MW });
  return out;
};
/** Hemkraft: an app for households. Signs heat pumps and EV chargers two a month wherever they earn a little, and lives on volume. */
export const entrantHouseholds: Bot = (sim, me) => {
  const grab = (asset: Small, target: number) => recruitUpTo(sim, me, asset, target, 2, 800_000, townsByStress, 30_000);
  return [staffUp(sim, me), ...grab('heatpump', 36), ...grab('ev', 30), ...grab('freezer', 10), ...autoAssign(sim, me), ...autoBid(sim, me, 0.05),
    ...autoResearch(sim, me, ['metering', 'platform', 'onboarding', 'cloud', 'forecasting', 'fastPrequal', 'v2g'], 2_000_000)];
};
/** Bryggan Flex: a trading house. A few batteries in the dearer southern zone, traded hard against the hourly price. */
export const entrantTrader: Bot = (sim, me) => {
  const out: Action[] = [staffUp(sim, me), ...autoAssign(sim, me), ...autoBid(sim, me, 0.04), ...autoResearch(sim, me, ['forecasting', 'optimizer', 'trading', 'agent'], 1_500_000)];
  const capex = D.batteryCapex(sim.year);
  const town = [...sim.towns].filter((t) => t.spec.zone === 'FM4').sort((a, b) => b.demandMw / b.limitMw - a.demandMw / a.limitMw)[0]?.spec.id ?? 'T04';
  if (sim.month % 6 === 2 && sim.count(me, 'battery') + sim.pending(me, 'battery') < 6 * D.MODULES_PER_MW && me.cash > capex * 1.2) out.push({ type: 'buyBattery', town, count: D.MODULES_PER_MW });
  return out;
};
/** Newcomers that may take a fallen rival's place, in the order this game will call on them. */
export function entrants(seed: number): EntrantSpec[] {
  const all: EntrantSpec[] = [
    { id: 'nordvolt', name: 'Nordvolt', bot: entrantBatteryBuilder, cash: 12_000_000, from: 2019, pitch: loc('Backed by a southern utility, it plans to build grid batteries "for as long as the grid needs them".') },
    { id: 'hemkraft', name: 'Hemkraft', bot: entrantHouseholds, cash: 8_000_000, aggression: 1.5, from: 2020, pitch: loc('An app that pays households to let it steer their heat pumps and car chargers. It wants ten thousand homes by Christmas.') },
    { id: 'bryggan', name: 'Bryggan Flex', bot: entrantTrader, cash: 9_000_000, from: 2021, pitch: loc('A trading house from the coast that buys batteries to trade the hourly price. "Volatility is our friend," says its founder.') },
  ];
  const k = seed % all.length; return [...all.slice(k), ...all.slice(0, k)];
}

export const PLAYER_BOTS: Record<string, { label: string; bot: Bot }> = {
  careful: { label: 'Script: sign customers, buy no batteries', bot: careful },
  static: { label: 'Script: sign customers, never reassign or research', bot: carefulStatic },
  timed: { label: 'Script: customers + a battery a year 2018-21', bot: timedBatteries },
  late: { label: 'Script: customers + late battery rush 2022-24', bot: lateRush },
  early: { label: 'Script: bet on batteries early, 2014-15', bot: earlyBatteries },
  anywhere: { label: 'Script: sign every customer anywhere, ignore the grid', bot: anywhere },
  idle: { label: 'Script: sign one contract, then do nothing', bot: idle },
};

export function newGame(seed: number, playerBot?: Bot, playerName = loc('Your company'), difficulty: D.Difficulty = 'medium', mapSeed = 0, founder?: D.Founder): Simulation {
  // The towns must be the right map's before the game is built from them.
  useMap(mapSeed);
  const sim = new SimulationCtor({ seed, companies: [
    { id: 'player', name: playerName, bot: playerBot, ...(playerBot ? {} : { ease: D.DIFFICULTY[difficulty], ...(founder ? { founder } : {}) }) },
    { id: 'fjordflex', name: 'Fjordflex', bot: rivalAggregator, startYear: 2013, cash: 10_000_000 },
    { id: 'voltbjorn', name: 'Voltbjörn', bot: rivalBatteryInvestor, startYear: 2016, cash: 10_000_000, /** A battery fund stands behind it: the bank lends against the batteries. */ ease: { credit: 6_000_000 } },
    { id: 'kilowatt', name: 'Kilowatt & Söner', bot: rivalDiscounter, startYear: 2014, cash: 7_000_000, aggression: 2.5, wageFactor: 0.5 },
  ], varyReforms: true, entrants: entrants(seed) });
  sim.mapSeed = currentMap();
  return sim;
}
import { Simulation as SimulationCtor } from './sim.ts';
import { currentMap, useMap } from './world.ts';
import type { EntrantSpec } from './lategame.ts';
