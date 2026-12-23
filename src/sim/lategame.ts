// The late game: newcomers that take the place of fallen rivals, and the price crisis of 2021 to 2023.
// Kept out of sim.ts so the simulation only needs a few small hooks. Nothing here touches 2012 to 2018.
import { loc } from '../i18n/i18n.ts';
import type { CompanyInit, Simulation } from './sim.ts';
import { END_YEAR } from './data.ts';

/** The price crisis, fictionalised after the Nordic winter of 2022. Month indexes are year * 12 + month (0 = January). */
export const CRISIS = {
  /** Dry autumn and dear gas: prices start to climb. */ start: 2021 * 12 + 8,
  /** Full crisis from here... */ peakFrom: 2022 * 12 + 6,
  /** ...to here. */ peakTo: 2022 * 12 + 11,
  /** Over when spring comes. */ end: 2023 * 12 + 4,
  /** At full strength: extra wholesale price, more on still days and in the southern zone. */ price: 0.8, southExtra: 0.3,
  /** Extra pay in the frequency reserve, and extra penalty for a failed delivery, at full strength. */ fast: 0.5, penalties: 0.6,
  /** Extra yearly interest on credit in use, at full strength (the central bank raises its rate). */ interest: 0.035,
} as const;

/** How hard the crisis bites this month: 0 outside it, 1 at its worst. */
export function crisisLevel(monthIndex: number): number {
  const C = CRISIS;
  if (monthIndex < C.start || monthIndex >= C.end) return 0;
  if (monthIndex < C.peakFrom) return 0.3 + (0.7 * (monthIndex - C.start)) / (C.peakFrom - C.start);
  if (monthIndex <= C.peakTo) return 1;
  return 1 - (monthIndex - C.peakTo) / (C.end - C.peakTo);
}

/** What the world hears as the crisis moves. */
export const CRISIS_NEWS: Record<number, string> = {
  [CRISIS.start]: loc('Energy crisis looming: a dry summer has left the reservoirs low and gas on the continent costs three times last year. Prices in the south are the highest in a decade, and every reserve market is short.'),
  [CRISIS.peakFrom]: loc('Energy crisis: wholesale power passes 3 kr per kWh on still evenings in the south. The government promises households support, the central bank raises its rate, and Riksnätet, the national grid, pays record prices for every megawatt that can hold the frequency. A failed delivery now costs dearly.'),
  [CRISIS.peakTo + 1]: loc('A mild January and full gas stores on the continent: the energy crisis eases, and prices begin to fall back.'),
  [CRISIS.end]: loc('The energy crisis is over. Prices are back near their old level, and the country has learned what a flexible megawatt is worth.'),
};

/** Share of the full frequency reserve price paid when supply is this many MW against a need of needMw.
 * Before 2019 the old rule holds: full price until supply passes the need. From 2019 the price already sags as the market
 * fills up (from 70% of the need, to 85% of the price at the need), so every battery the player adds pushes the price down for all, the player's own included. */
export function fastSaturation(supply: number, needMw: number, exponent: number, year: number): number {
  const x = Math.max(1, supply) / needMw;
  if (year < 2019) return Math.pow(Math.min(1, 1 / x), exponent);
  const SOFT = 0.7, AT_NEED = 0.85;
  if (x <= SOFT) return 1;
  if (x <= 1) return 1 - ((1 - AT_NEED) * (x - SOFT)) / (1 - SOFT);
  return AT_NEED * Math.pow(1 / x, exponent);
}

/** A company that may enter the market to take the place of a fallen rival. bot is filled in by bots.ts. */
export interface EntrantSpec extends CompanyInit { /** Never before this year. */ from: number; pitch: string }

/** At most this many newcomers in one run. */
export const MAX_ENTRANTS = 2;
/** Never before this month, so the early game (2012 to 2018) plays as before. */
export const ENTRANTS_FROM = 2019 * 12;

function hash(t: string): number { let h = 2166136261; for (let i = 0; i < t.length; i++) { h ^= t.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }

/** State kept on the simulation (plain data, so it saves and loads as it is). */
export interface LateState { fallen: string[]; queue: { id: string; month: number }[]; entered: string[] }
export const newLateState = (): LateState => ({ fallen: [], queue: [], entered: [] });

/** Once a month: notes rivals that fell, and lets a newcomer in when its time has come. */
export function lateMonth(sim: Simulation, pool: EntrantSpec[], st: LateState, monthIndex: number, say: (text: string) => void): void {
  const news = CRISIS_NEWS[monthIndex]; if (news) say(news);
  if (!pool.length) return;
  for (const c of sim.companies) {
    if (!c.bot || !(c.bankrupt || c.acquiredBy) || st.fallen.includes(c.id)) continue;
    st.fallen.push(c.id);
    if (st.entered.length + st.queue.length >= MAX_ENTRANTS) continue;
    const spec = pool.find((e) => !st.entered.includes(e.id) && !st.queue.some((q) => q.id === e.id) && !sim.companies.some((x) => x.id === e.id)); if (!spec) continue;
    // Six to eighteen months to raise money and hire, never before the newcomer's own year.
    const delay = 6 + (hash(c.id + spec.id + monthIndex) % 13);
    st.queue.push({ id: spec.id, month: Math.max(monthIndex + delay, spec.from * 12, ENTRANTS_FROM) });
  }
  for (const q of [...st.queue]) {
    if (q.month > monthIndex) continue;
    st.queue.splice(st.queue.indexOf(q), 1);
    const spec = pool.find((e) => e.id === q.id); if (!spec) continue;
    // Investors put in less the fewer years are left: a newcomer must not top the table on unspent seed money.
    const year = Math.floor(monthIndex / 12); const left = Math.min(1, Math.max(0.3, (END_YEAR + 1 - year) / 8));
    sim.addCompany({ ...spec, cash: Math.round(((spec.cash ?? 10_000_000) * left) / 100_000) * 100_000, startYear: year });
    st.entered.push(spec.id);
    say(loc`${spec.name} enters the market. ${spec.pitch}`);
  }
}
