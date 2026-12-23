// The task force: a few named people the managing director picks to modernise a grid company that has always built and mended.
// One of each kind at most, and only so many desks. Each leads the research in their own row, faster and beside the other rows,
// and has a daily job as well. Someone from your own staff is cheap, loyal and new to the work; someone from outside is good at once.
import { loc } from '../i18n/i18n.ts';
import * as D from './data.ts';
import { GRID_TECH, GRID_TECH_IDS, type GridTech } from './dsoResearch.ts';
import type { TownBoost } from './dsoMarket.ts';
import type { UtilityState } from './dso.ts';
import { FOUNDER_WOMEN, LAST, STAFF_MEN, STAFF_MEN_TOO, STAFF_WOMEN } from './prospects.ts';
import { Rng } from './rng.ts';
import type { Simulation } from './sim.ts';

export type ForceRole = 'automation' | 'data' | 'planner' | 'flexdev';
export interface ForceSpec { label: string; icon: string; about: string; /** The first project of the research row they lead (the flex developer leads none). */ row?: GridTech; /** The daily job, at one, two and three pips. */ power: [number, number, number];
  /** Where people of this kind come from, and what they say. */ own: [string, string][]; hired: [string, string][] }
export const FORCE: Record<ForceRole, ForceSpec> = {
  automation: { label: loc('Automation engineer'), icon: 'wrench', about: loc('Keeps the switches and the crews in step on stormy nights.'), row: 'switches', power: [0.08, 0.14, 0.2],
    own: [[loc('your storm crew'), loc('I have climbed every pole you own. Let the poles do the work.')], [loc('your control room'), loc('Ten years of nights here. Half the calls could answer themselves.')]],
    hired: [[loc('a car factory'), loc('Our robots never drove into the forest to flip a switch.')], [loc('the railway'), loc('We moved trains from a desk in 1995. You can move a switch.')]] },
  data: { label: loc('Data analyst'), icon: 'chart', about: loc('Reads the meters every morning and finds the transformer that is about to give up.'), row: 'sensors', power: [0.3, 0.45, 0.6],
    own: [[loc('your meter readers'), loc('I have read these meters on foot. I know which ones lie.')], [loc('your billing office'), loc('The numbers were there all along. Nobody asked.')]],
    hired: [[loc('the weather service'), loc('We forecast clouds. Your load is easier.')], [loc('a games studio'), loc('I used to guess what ten million players would do. Try me.')]] },
  planner: { label: loc('Digital planner'), icon: 'town', about: loc('Counts what customers really use, not what they once asked for, and finds room others miss.'), row: 'model', power: [0.015, 0.025, 0.035],
    own: [[loc('your drawing office'), loc('I drew most of these substations. On paper, sadly.')], [loc('your permit desk'), loc('I know why it takes three years. It does not have to.')]],
    hired: [[loc('a map company'), loc('You still have cables that exist on one sheet of paper.')], [loc('a consultancy'), loc('I made these plans for your neighbours. Yours will be better.')]] },
  flexdev: { label: loc('Flex developer'), icon: 'handshake', about: loc('Gets homes and firms to become flexible, one town at a time. Draws up agreements for free.'), power: [0.25, 0.4, 0.55],
    own: [[loc('your customer service'), loc('They ring me about their bills. I may as well offer them something.')], [loc('your sales of wood and poles'), loc('I can sell anything to a farmer. Even waiting.')]],
    hired: [[loc('a flex company down south'), loc('I have signed four hundred freezers. They are nicer than people.')], [loc('a heat pump maker'), loc('I know where every heat pump in the country lives.')]] },
};
export const FORCE_ROLES = Object.keys(FORCE) as ForceRole[];
export const FORCE_RULES = {
  /** Desks to start with; one more once this many projects are in use. */ desks: 3, moreAt: 4,
  /** kr per year with tools and travel, by pips when hired; people from outside cost more. */ salary: [1_000_000, 1_300_000, 1_600_000], outside: 1.15,
  /** Years on the job for each further pip. */ yearsPerPip: 3,
  /** A led project's months, by pips. */ leadMonths: [0.85, 0.7, 0.6],
  /** Leaving pay, as a share of a year's salary. */ leaving: 0.5,
  /** Someone hired from outside gets an offer now and then: chance a day once they have stayed so long. */ offerAfterDays: 500, offerPerDay: 1 / 500, raise: 0.15, bonusKr: 600_000, bonusOdds: 0.6, days: 14,
  /** What big customers pay on top for a flexible agreement that a flex developer has talked through with them, by pips. */ agreement: [0.15, 0.25, 0.35],
  /** The most a flex developer can grow a town's market by, as a share of its transformer. */ townShare: 0.15,
};
export interface ForceMember { role: ForceRole; name: string; own: boolean; from: string; says: string; pips: number; /** kr per year. */ salary: number; sinceHour: number; /** The flex developer's town, and MW of customers won there but not yet a whole site. */ town?: string; part?: number }
export interface TaskForce { members: ForceMember[]; /** How many of each kind have been hired, so the next candidates are new people. */ hired: Partial<Record<ForceRole, number>> }

const R = FORCE_RULES;
export const memberOf = (u: UtilityState | undefined, role: ForceRole): ForceMember | undefined => u?.force?.members.find((m) => m.role === role);
/** What someone's daily job is worth now (0 without them). */
export const powerOf = (u: UtilityState | undefined, role: ForceRole): number => { const m = memberOf(u, role); return m ? FORCE[role].power[m.pips - 1] : 0; };
export const desksOf = (u: UtilityState): number => R.desks + ((u.research?.done.length ?? 0) >= R.moreAt ? 1 : 0);
/** Who leads the row a project stands in. */
const rowOf = (id: GridTech): GridTech => { let x = id; while (GRID_TECH[x].needs?.length) x = GRID_TECH[x].needs![0]; return x; };
export const leaderFor = (u: UtilityState | undefined, id: GridTech): ForceMember | undefined => { const row = rowOf(id); return u?.force?.members.find((m) => FORCE[m.role].row === row); };
export const monthsFor = (u: UtilityState, id: GridTech): number => { const m = leaderFor(u, id); return Math.max(1, Math.round(GRID_TECH[id].months * (m ? R.leadMonths[m.pips - 1] : 1))); };
export const rowIds = (role: ForceRole): GridTech[] => (FORCE[role].row ? GRID_TECH_IDS.filter((x) => rowOf(x) === FORCE[role].row) : []);

/** The two people you may choose between for a desk this year: one from your own staff, one from outside. The same all year, and drawn apart from the game's luck. */
export function candidate(sim: Simulation, u: UtilityState, role: ForceRole, own: boolean): ForceMember {
  const S = FORCE[role]; const i = FORCE_ROLES.indexOf(role); const n = u.force?.hired[role] ?? 0;
  const r = new Rng((Math.imul(sim.seed + 11, 73856093) ^ Math.imul(sim.year, 19349663) ^ Math.imul(i * 2 + (own ? 1 : 0) + 1, 83492791) ^ Math.imul(n + 1, 2654435761)) >>> 0); r.next();
  const pick = <T,>(xs: T[]): T => xs[Math.floor(r.next() * xs.length)];
  // Each desk and each door draws from its own part of the list, so no two people on the page share a first name.
  const slot = i * 2 + (own ? 1 : 0); const first = [...STAFF_WOMEN, ...FOUNDER_WOMEN, ...STAFF_MEN, ...STAFF_MEN_TOO].filter((_, k) => k % (FORCE_ROLES.length * 2) === slot);
  const [from, says] = pick(own ? S.own : S.hired); const pips = own ? 1 : r.next() < 0.3 ? 3 : 2;
  return { role, own, name: `${pick(first)} ${pick(LAST)}`, from, says, pips, salary: Math.round((R.salary[pips - 1] * (own ? 1 : R.outside)) / 100_000) * 100_000, sinceHour: sim.hour };
}
export function hireBlock(u: UtilityState, role: ForceRole): string {
  return u.bankrupt ? loc('Bankrupt') : memberOf(u, role) ? loc('The desk is taken') : (u.force?.members.length ?? 0) >= desksOf(u) ? loc`All ${desksOf(u)} desks are taken` : '';
}
/** Everyone's pay for a year, kr. */
export const forcePay = (u: UtilityState): number => (u.force?.members ?? []).reduce((n, m) => n + m.salary, 0);

type Small = 'heatpump' | 'ev' | 'freezer';
const SMALL: Small[] = ['heatpump', 'freezer', 'ev'];
const townCap = (limitMw: number): number => limitMw * R.townShare;
export const devFull = (b: TownBoost | undefined, limitMw: number): boolean => (b?.dev ?? 0) >= townCap(limitMw) - 0.05;
export const devIn = (u: UtilityState, town: string): boolean => memberOf(u, 'flexdev')?.town === town;
/** A month of a flex developer's work: sites that are ready to be signed. Returns true when everyone in the town has been asked. */
export function develop(sim: Simulation, u: UtilityState): boolean {
  const m = memberOf(u, 'flexdev'); const t = m && sim.towns.find((x) => x.spec.id === m.town); if (!m || !t || !sim.reformOpen('local')) return false;
  const b = (u.boost[t.spec.id] ??= { rounds: 0, sites: {}, freeUntil: 0 }); if (devFull(b, t.limitMw)) return true;
  m.part = (m.part ?? 0) + powerOf(u, 'flexdev');
  for (let k = 0; k < 8; k++) {
    const open = SMALL.filter((a) => sim.year >= D.ASSETS[a].firstYear); const a = open.sort((x, y) => (b.sites[x] ?? 0) - (b.sites[y] ?? 0))[0]; if (!a || m.part < D.ASSETS[a].mw) break;
    m.part -= D.ASSETS[a].mw; b.sites[a] = (b.sites[a] ?? 0) + 1; b.dev = (b.dev ?? 0) + D.ASSETS[a].mw;
  }
  return devFull(b, t.limitMw);
}
