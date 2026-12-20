// Headless runs of the grid company (DSO) game with scripted players, for balancing.
//   npx tsx scripts/dso-run.ts [players] [seeds] [--years]
//   players: comma list of idle, copper, flex, mixed, reckless (default all); seeds: "1-8" (default 1-4)
import * as D from '../src/sim/data.ts';
import * as G from '../src/sim/dsoData.ts';
import { dsoAct, dsoLeague, dsoScore, newGridGame, organicMw, promisedMw, townOutlook, wantedMw, type DsoBot, type UtilityState } from '../src/sim/dso.ts';
import type { Simulation, TownState } from '../src/sim/sim.ts';

const subscribe: DsoBot = (sim, u) => (sim.month === 8 ? [{ type: 'subscribe', mw: Math.round(Math.max(u.peakMw, sim.towns.reduce((n, t) => n + t.demandMw, 0)) * 1.03) }] : []);
/** Flexibility to tender in a town: enough to connect what waits, up to a quarter of the transformer. */
const tenderFor = (sim: Simulation, u: UtilityState, t: TownState) => Math.min(0.25 * t.limitMw, Math.max(0, wantedMw(t, sim.year + 1, u) - t.limitMw * u.connectShare));
const tenders = (sim: Simulation, u: UtilityState) => (sim.month === 8 ? sim.towns.map((t) => ({ type: 'tender' as const, town: t.spec.id, mw: tenderFor(sim, u, t) })) : []);
const build = (sim: Simulation, u: UtilityState, past: number) => (sim.month === 0 ? sim.towns.filter((t) => !t.reinforceYear && townOutlook(sim, u, t, G.REINFORCE.leadYears + 1) > past).map((t) => ({ type: 'reinforce' as const, town: t.spec.id })) : []);

export const PLAYERS: Record<string, DsoBot> = {
  idle: () => [],
  /** Builds a transformer wherever wanted load four years out passes the limit; buys no flexibility. */
  copper: (sim, u) => [...subscribe(sim, u), ...build(sim, u, 1)],
  /** Never builds; tenders for what waits, connects a little past the limit. */
  flex: (sim, u) => [...subscribe(sim, u), ...(sim.year === 2012 && sim.month === 1 ? [{ type: 'connect' as const, share: 1.05 }] : []), ...tenders(sim, u)],
  /** Tenders for what waits, builds only where flexibility will not be enough. */
  mixed: (sim, u) => [...subscribe(sim, u), ...tenders(sim, u), ...build(sim, u, sim.reformOpen('local') ? Number(process.env.PAST ?? 1.2) : 1.05)],
  /** Mixed, plus a pilot market as soon as it may, and lobbying for a flex reward before each new period. */
  smart: (sim, u) => [...PLAYERS.mixed(sim, u), ...(sim.year >= G.PILOT.fromYear && sim.month === 1 ? [{ type: 'pilot' as const }] : []), ...(G.PERIODS.includes(sim.year + 1) && sim.month === 6 ? [{ type: 'lobbyFlex' as const }, { type: 'lobbyFlex' as const }] : [])],
  /** Copper with strong crews, and smart with strong crews: the best of each school. */
  copperStrong: (sim, u) => [...PLAYERS.copper(sim, u), ...(sim.year === 2012 && sim.month === 1 ? [{ type: 'crews' as const, level: 'strong' as const }] : [])],
  smartStrong: (sim, u) => [...PLAYERS.smart(sim, u), ...(sim.year === 2012 && sim.month === 1 ? [{ type: 'crews' as const, level: 'strong' as const }] : [])],
  /** Waits out the paper: builds only for steady growth and requests that have stayed two years, buys flexibility for the rest, opens a pilot and lobbies. */
  patient: (sim, u) => {
    const firm = (t: TownState, years: number) => organicMw(t, sim.year + years) + u.requests.filter((q) => q.town === t.spec.id && (q.status === 'connected' || (q.status === 'waiting' && sim.year - q.year >= 2))).reduce((n, q) => n + q.mw, 0);
    return [...subscribe(sim, u), ...tenders(sim, u),
      ...(sim.month === 0 ? sim.towns.filter((t) => !t.reinforceYear && firm(t, G.REINFORCE.leadYears + 1) / t.limitMw > 1.02).map((t) => ({ type: 'reinforce' as const, town: t.spec.id })) : []),
      ...(sim.year >= G.PILOT.fromYear && sim.month === 1 ? [{ type: 'pilot' as const }] : []),
      ...(G.PERIODS.includes(sim.year + 1) && sim.month === 6 ? [{ type: 'lobbyFlex' as const }, { type: 'lobbyFlex' as const }] : [])];
  },
  /** Mixed with lean crews: cheaper, longer outages. */
  lean: (sim, u) => [...PLAYERS.mixed(sim, u), ...(sim.year === 2012 && sim.month === 1 ? [{ type: 'crews' as const, level: 'lean' as const }] : [])],
  /** Mixed with strong crews. */
  strong: (sim, u) => [...PLAYERS.mixed(sim, u), ...(sim.year === 2012 && sim.month === 1 ? [{ type: 'crews' as const, level: 'strong' as const }] : [])],
  /** Builds everywhere in its first months and bills the most it may. */
  reckless: (sim, u) => [...subscribe(sim, u), ...(sim.year === 2012 && sim.month === 1 ? [{ type: 'tariff' as const, level: G.GRID.tariffMax }, ...sim.towns.map((t) => ({ type: 'reinforce' as const, town: t.spec.id }))] : [])],
};

function run(seed: number, bot: DsoBot): Simulation {
  const sim = newGridGame(seed);
  while (!sim.finished && !sim.utility!.bankrupt) {
    const m = sim.month; sim.step();
    if (sim.month !== m && sim.hourOfDay === 0) for (const a of bot(sim, sim.utility!)) dsoAct(sim, a);
  }
  return sim;
}

const M = (kr: number) => (kr / 1e6).toFixed(0).padStart(6);
const args = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const names = (args[0] ?? Object.keys(PLAYERS).join(',')).split(',');
const [a, b] = (args[1] ?? '1-4').split('-').map(Number); const seeds = Array.from({ length: (b ?? a) - a + 1 }, (_, i) => a + i);
const years = process.argv.includes('--years');

if (process.argv[1]?.endsWith("dso-run.ts")) for (const name of names) {
  const rows = seeds.map((seed) => { const sim = run(seed, PLAYERS[name]); return { seed, sim, u: sim.utility!, s: dsoScore(sim.utility!) }; });
  if (years) {
    const { u } = rows[0];
    console.log(`\n${name}, seed ${rows[0].seed}\n year tariffs   opex  reinv  capex  inter  subsc overrn   flex storms   divi allowed quality  saidi  shedMWh  queue`);
    let debt = 0;
    for (const y of u.books) { debt += y.opex + y.reinvest + y.capex + y.interest + y.subscription + y.overrun + y.flex + y.storms + y.compensation + y.clawback + y.dividend - y.tariffs; console.log(` ${y.year}${M(y.tariffs)} ${M(y.opex)} ${M(y.reinvest)} ${M(y.capex)} ${M(y.interest)} ${M(y.subscription)} ${M(y.overrun)} ${M(y.flex)} ${M(y.storms + y.compensation)} ${M(y.dividend)} ${M(y.allowed)} ${M(y.quality)} ${y.saidi.toFixed(0).padStart(6)} ${y.shedMwh.toFixed(0).padStart(8)} ${y.queueMw.toFixed(0).padStart(6)}`); }
  }
  const avg = (f: (r: typeof rows[number], i: number) => number) => rows.reduce((n, r, i) => n + f(r, i), 0) / rows.length;
  const league = rows.map((r) => dsoLeague(r.sim)); const me = league.map((l) => l.find((x) => x.you)!);
  const place = league.map((l) => l.findIndex((x) => x.you) + 1);
  const scoreLine = (`${''.padEnd(9)} score ${avg((_, i) => me[i].total).toFixed(0)} (value ${avg((_, i) => me[i].points.value).toFixed(0)}, bill ${avg((_, i) => me[i].points.bill).toFixed(0)}, outages ${avg((_, i) => me[i].points.saidi).toFixed(0)}, queue ${avg((_, i) => me[i].points.queue).toFixed(0)})  place ${avg((_, i) => place[i]).toFixed(1)} of 6  first ${place.filter((p) => p === 1).length}/${rows.length}`);
  const dead = rows.filter((r) => r.u.bankrupt).map((r) => `${r.seed}:${r.sim.year}`);
  console.log(`${name.padEnd(9)} owners ${M(avg((r) => r.s.equity + r.s.dividends))} Mkr (dividends ${M(avg((r) => r.s.dividends))})  bill ${avg((r) => r.s.billPerCustomer).toFixed(0)} kr/yr  saidi ${avg((r) => r.s.saidi).toFixed(0)} min  shed ${avg((r) => r.s.shedMwh).toFixed(0)} MWh  queue ${avg((r) => r.s.queueMw).toFixed(0)} MW  debt/limit ${avg((r) => r.u.debt / (r.u.rab * G.GRID.debtLimitShare)).toFixed(2)}${dead.length ? `  BANKRUPT ${dead.join(' ')}` : ''}`);
  console.log(scoreLine);
}
void D;
