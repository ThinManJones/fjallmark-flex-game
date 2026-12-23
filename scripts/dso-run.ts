// Headless runs of the grid company (DSO) game with scripted players, for balancing.
//   npx tsx scripts/dso-run.ts [players] [seeds] [--years]
//   players: comma list of idle, copper, flex, mixed, reckless (default all); seeds: "1-8" (default 1-4)
import * as D from '../src/sim/data.ts';
import * as G from '../src/sim/dsoData.ts';
import { type DsoCard, dsoAct, dsoLeague, damTowns, dsoScore, newGridGame, organicMw, promisedMw, townOutlook, townQueue, wantedMw, type DsoBot, type UtilityState } from '../src/sim/dso.ts';
import { looksFor, seriousness } from '../src/sim/dsoVisits.ts';
import { FORCE_ROLES, hireBlock, type ForceRole } from '../src/sim/dsoForce.ts';
import { GRID_TECH_IDS, techBlock, type GridTech } from '../src/sim/dsoResearch.ts';
import { breakRisk } from '../src/sim/dsoTrafo.ts';
import type { Simulation, TownState } from '../src/sim/sim.ts';

/** Flexibility to tender in a town: enough to connect what waits, up to a quarter of the transformer. */
const tenderFor = (sim: Simulation, u: UtilityState, t: TownState) => Math.min(0.25 * t.limitMw, Math.max(0, wantedMw(t, sim.year + 1, u) - t.limitMw * u.connectShare));
const tenders = (sim: Simulation, u: UtilityState) => (sim.month === 8 ? sim.towns.map((t) => ({ type: 'tender' as const, town: t.spec.id, mw: tenderFor(sim, u, t) })) : []);
const build = (sim: Simulation, u: UtilityState, past: number) => (sim.month === 0 ? sim.towns.filter((t) => !t.reinforceYear && townOutlook(sim, u, t, G.REINFORCE.leadYears + 1) > past).map((t) => ({ type: 'reinforce' as const, town: t.spec.id })) : []);

/** Towns that will need more flexibility than is likely to be offered (asked in February, so signing is done by November). */
const thin = (sim: Simulation, u: UtilityState) => (sim.month === 1 && sim.reformOpen('local') ? sim.towns.filter((t) => { const need = tenderFor(sim, u, t); const last = sim.tenders.filter((x) => x.market === 'local' && x.key === t.spec.id).pop(); return need > 1.5 && need > 1.2 * (last?.offers.reduce((n, o) => n + o.offeredMw, 0) ?? 0); }) : []);
export const PLAYERS: Record<string, DsoBot> = {
  idle: () => [],
  /** Builds a transformer wherever wanted load four years out passes the limit; buys no flexibility. */
  copper: (sim, u) => [...build(sim, u, 1)],
  /** Never builds; tenders for what waits, connects a little past the limit. */
  flex: (sim, u) => [...(sim.year === 2012 && sim.month === 1 ? [{ type: 'connect' as const, share: 1.05 }] : []), ...tenders(sim, u)],
  /** Tenders for what waits, builds only where flexibility will not be enough. */
  mixed: (sim, u) => [...tenders(sim, u), ...build(sim, u, sim.reformOpen('local') ? Number(process.env.PAST ?? 1.2) : 1.05)],
  /** Mixed, plus a pilot market as soon as it may, and lobbying for a flex reward before each new period. */
  smart: (sim, u) => [...PLAYERS.mixed(sim, u), ...(sim.year >= G.PILOT.fromYear && sim.month === 1 ? [{ type: 'pilot' as const }] : []), ...((sim.year === 2020 || sim.year === 2023) && sim.month === 6 ? [{ type: 'lobbyFlex' as const }, { type: 'lobbyFlex' as const }] : [])],
  /** Copper with strong crews, and smart with strong crews: the best of each school. */
  copperStrong: (sim, u) => [...PLAYERS.copper(sim, u), ...(sim.year === 2012 && sim.month === 1 ? [{ type: 'crews' as const, level: 'strong' as const }] : [])],
  smartStrong: (sim, u) => [...PLAYERS.smart(sim, u), ...(sim.year === 2012 && sim.month === 1 ? [{ type: 'crews' as const, level: 'strong' as const }] : [])],
  /** Waits out the paper: builds only for steady growth and requests that have stayed two years, buys flexibility for the rest, opens a pilot and lobbies. */
  patient: (sim, u) => {
    const firm = (t: TownState, years: number) => organicMw(t, sim.year + years) + u.requests.filter((q) => q.town === t.spec.id && (q.status === 'connected' || (q.status === 'waiting' && sim.year - q.year >= 2))).reduce((n, q) => n + q.mw, 0);
    return [...tenders(sim, u),
      ...(sim.month === 0 ? sim.towns.filter((t) => !t.reinforceYear && firm(t, G.REINFORCE.leadYears + 1) / t.limitMw > 1.02).map((t) => ({ type: 'reinforce' as const, town: t.spec.id })) : []),
      ...(sim.year >= G.PILOT.fromYear && sim.month === 1 ? [{ type: 'pilot' as const }] : []),
      ...((sim.year === 2020 || sim.year === 2023) && sim.month === 6 ? [{ type: 'lobbyFlex' as const }, { type: 'lobbyFlex' as const }] : [])];
  },
  /** Mixed with lean crews: cheaper, longer outages. */
  lean: (sim, u) => [...PLAYERS.mixed(sim, u), ...(sim.year === 2012 && sim.month === 1 ? [{ type: 'crews' as const, level: 'lean' as const }] : [])],
  /** Mixed with strong crews. */
  strong: (sim, u) => [...PLAYERS.mixed(sim, u), ...(sim.year === 2012 && sim.month === 1 ? [{ type: 'crews' as const, level: 'strong' as const }] : [])],
  /** Mixed, plus a peak tariff in every town that will be over its limit in four years. */
  tariffs: (sim, u) => [...PLAYERS.mixed(sim, u), ...(sim.month === 1 ? sim.towns.filter((t) => !u.peakTariff[t.spec.id] && townOutlook(sim, u, t, 4) > 1).map((t) => ({ type: 'peakTariff' as const, town: t.spec.id })) : [])],
  /** Flex, but it grows the market where last winter's offers fell short: each bonus on its own, and both. */
  joins: (sim, u) => [...PLAYERS.mixed(sim, u), ...thin(sim, u).map((t) => ({ type: 'joinBonus' as const, town: t.spec.id }))],
  bonuses: (sim, u) => [...PLAYERS.mixed(sim, u), ...thin(sim, u).map((t) => ({ type: 'providerBonus' as const, town: t.spec.id }))],
  booster: (sim, u) => [...PLAYERS.mixed(sim, u), ...thin(sim, u).flatMap((t) => [{ type: 'joinBonus' as const, town: t.spec.id }, { type: 'providerBonus' as const, town: t.spec.id }])],
  boosterFlex: (sim, u) => [...PLAYERS.flex(sim, u), ...thin(sim, u).flatMap((t) => [{ type: 'joinBonus' as const, town: t.spec.id }, { type: 'providerBonus' as const, town: t.spec.id }])],
  /** Mixed, and it looks after its transformers: refurbishes old ones, swaps worn ones for the same size, or both; the last always builds two sizes up. */
  refurb: (sim, u) => [...PLAYERS.mixed(sim, u), ...(sim.month === 4 ? sim.towns.filter((t) => breakRisk(u.trafo[t.spec.id], sim.year) > 0.02).map((t) => ({ type: 'refurbish' as const, town: t.spec.id })) : [])],
  renew: (sim, u) => [...PLAYERS.mixed(sim, u), ...(sim.month === 1 ? sim.towns.filter((t) => !t.reinforceYear && breakRisk(u.trafo[t.spec.id], sim.year + 2) >= 0.08).slice(0, 1).map((t) => ({ type: 'reinforce' as const, town: t.spec.id, size: 'same' as const })) : [])],
  keeper: (sim, u) => [...PLAYERS.refurb(sim, u), ...PLAYERS.renew(sim, u).filter((a) => a.type === 'reinforce' && a.size === 'same')],
  bigger: (sim, u) => PLAYERS.mixed(sim, u).map((a) => (a.type === 'reinforce' ? { ...a, size: 'big' as const } : a)),
  copperBig: (sim, u) => PLAYERS.copper(sim, u).map((a) => (a.type === 'reinforce' ? { ...a, size: 'big' as const } : a)),
  /** Mixed, running transformers hot in cold snaps. */
  hot: (sim, u) => PLAYERS.mixed(sim, u),
  /** Mixed, and books Fjällkraft's hydro each July in the dam towns that are tight. */
  hydro: (sim, u) => [...PLAYERS.mixed(sim, u), ...(sim.month === 6 ? damTowns(sim).filter((id) => townOutlook(sim, u, sim.towns.find((t) => t.spec.id === id)!, 1) > 0.95).map((town) => ({ type: 'hydro' as const, town })) : [])],
  /** Mixed, and rushes a transformer when its town has more than 3 MW waiting. */
  rusher: (sim, u) => [...PLAYERS.mixed(sim, u), ...(sim.month === 1 ? u.projects.filter((p) => !p.rushed && townQueue(sim, u, sim.towns.find((t) => t.spec.id === p.town)!) > 3).map((p) => ({ type: 'rush' as const, town: p.town })) : [])],
  /** Mixed with peak tariffs, and it looks into everyone who waits: the ones that seem to be on paper are struck off. The second strikes off blindly after one look. */
  looker: (sim, u) => [...PLAYERS.tariffs(sim, u), ...u.requests.filter((q) => q.status === 'waiting' && !q.proven).flatMap((q) => { const n = q.looks?.length ?? 0; const next = (['bank', 'council', 'others'] as const)[n]; return next && n < looksFor(u) ? [{ type: 'look' as const, id: q.id, spot: next }] : seriousness(sim.seed, q, sim.year) < 0.35 ? [{ type: 'strike' as const, id: q.id }] : []; })],
  striker: (sim, u) => [...PLAYERS.tariffs(sim, u), ...u.requests.filter((q) => q.status === 'waiting' && !q.proven).map((q) => (q.looks ? { type: 'strike' as const, id: q.id } : { type: 'look' as const, id: q.id, spot: 'ground' as const }))],
  /** Tariffs, and always a research project under way: LAB names them in order, or all in the order they can be started. */
  lab: (sim, u) => [...PLAYERS.tariffs(sim, u), ...(process.env.LAB ? process.env.LAB.split(',') as GridTech[] : GRID_TECH_IDS).filter((id) => !techBlock(sim, u, id)).slice(0, 1).map((id) => ({ type: 'research' as const, id }))],
  /** Lab, with a task force: FORCE names the desks in order, OWN=1 takes people from the own staff, else from outside. */
  force: (sim, u) => [...((process.env.FORCE?.split(',') ?? FORCE_ROLES) as ForceRole[]).filter((role) => !hireBlock(u, role)).slice(0, 1).map((role) => ({ type: 'hireForce' as const, role, own: !!process.env.OWN })), ...PLAYERS.tariffs(sim, u), ...(process.env.LAB ? process.env.LAB.split(',') as GridTech[] : GRID_TECH_IDS).map((id) => ({ type: 'research' as const, id }))],
  /** Builds everywhere in its first months. */
  reckless: (sim, u) => [...(sim.year === 2012 && sim.month === 1 ? [...sim.towns.map((t) => ({ type: 'reinforce' as const, town: t.spec.id }))] : [])],
};

/** How a player answers decision cards: the first option it likes that is open, else the card's fallback. */
type Policy = (c: DsoCard, sim: Simulation) => string[];
const open = (c: DsoCard, keys: string[]) => keys.filter((k) => c.options.some((o) => o.key === k && !o.block));
const matter = (c: DsoCard, sim: Simulation): string[] => (c.matter === 'bury' ? (sim.year < 2018 ? ['bury'] : ['no']) : ['patch', 'fell', 'generators', 'buy', 'lend', 'rush']);
export const POLICIES: Record<string, Policy> = {
  copper: (c, sim) => (c.kind === 'matter' ? matter(c, sim) : c.kind === 'request' ? ['cofund'] : c.kind === 'flood' ? ['raise'] : []),
  flex: (c, sim) => (c.kind === 'matter' ? matter(c, sim) : c.kind === 'request' ? ['flexible'] : c.kind === 'cold' ? ['spot'] : ['crews', 'generators', 'overtime', 'helicopter']),
  mixed: (c, sim) => (c.kind === 'breakdown' ? (process.env.BREAK ?? 'hire').split(',') : c.kind === 'matter' ? matter(c, sim) : c.kind === 'request' ? ['flexible', 'cofund'] : c.kind === 'cold' ? ['spot'] : c.kind === 'flood' ? ['sandbags'] : (c.storm?.hours ?? 0) > 12 ? ['crews', 'generators', 'overtime', 'helicopter'] : []),
  hot: (c) => (c.kind === 'request' ? ['flexible', 'cofund'] : c.kind === 'cold' ? ['hot'] : []),
};
const POLICY_OF: Record<string, string> = { copper: 'copper', copperStrong: 'copper', flex: 'flex', mixed: 'mixed', smart: 'mixed', smartStrong: 'mixed', patient: 'mixed', lean: 'mixed', strong: 'mixed', tariffs: 'mixed', lab: 'mixed', force: 'mixed', looker: 'mixed', striker: 'mixed', refurb: 'mixed', renew: 'mixed', keeper: 'mixed', bigger: 'mixed', copperBig: 'copper', hot: 'hot', hydro: 'mixed', rusher: 'mixed', joins: 'mixed', bonuses: 'mixed', booster: 'mixed', boosterFlex: 'flex' };

function run(seed: number, bot: DsoBot, policy?: Policy): Simulation {
  const sim = newGridGame(seed, { level: (process.env.LEVEL as D.Difficulty) || 'medium', director: process.env.BOSS as G.DirectorPerk | undefined }); let seen = 0;
  while (!sim.finished && !sim.utility!.bankrupt) {
    const m = sim.month; sim.step(); const u = sim.utility!;
    if (sim.month !== m && sim.hourOfDay === 0) for (const a of bot(sim, u)) dsoAct(sim, a);
    if (policy && u.cardSeq > seen) { seen = u.cardSeq; for (const c of [...u.cards]) { const k = open(c, policy(c, sim))[0]; if (k) dsoAct(sim, { type: 'answer', id: c.id, choice: k }); } }
  }
  return sim;
}

const M = (kr: number) => (kr / 1e6).toFixed(0).padStart(6);
const args = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const names = (args[0] ?? Object.keys(PLAYERS).join(',')).split(',');
const [a, b] = (args[1] ?? '1-4').split('-').map(Number); const seeds = Array.from({ length: (b ?? a) - a + 1 }, (_, i) => a + i);
const years = process.argv.includes('--years');

if (process.argv[1]?.endsWith("dso-run.ts")) for (const name of names) {
  const rows = seeds.map((seed) => { const sim = run(seed, PLAYERS[name], POLICY_OF[name] ? POLICIES[POLICY_OF[name]] : undefined); return { seed, sim, u: sim.utility!, s: dsoScore(sim.utility!) }; });
  if (years) {
    const { u } = rows[0];
    console.log(`\n${name}, seed ${rows[0].seed}\n year tariffs   opex  reinv  capex  inter   flex storms allowed quality  saidi  shedMWh  queue    debt`);
    let debt = u.books.length ? 0 : 0;
    for (const y of u.books) { debt += y.opex + y.reinvest + y.capex + y.interest + y.flex + y.storms + y.compensation - y.tariffs - y.fees; console.log(` ${y.year}${M(y.tariffs)} ${M(y.opex)} ${M(y.reinvest)} ${M(y.capex)} ${M(y.interest)} ${M(y.flex)} ${M(y.storms + y.compensation)} ${M(y.allowed)} ${M(y.quality)} ${y.saidi.toFixed(0).padStart(6)} ${y.shedMwh.toFixed(0).padStart(8)} ${y.queueMw.toFixed(1).padStart(6)} ${M(debt)}`); }
  }
  const avg = (f: (r: typeof rows[number], i: number) => number) => rows.reduce((n, r, i) => n + f(r, i), 0) / rows.length;
  const league = rows.map((r) => dsoLeague(r.sim)); const me = league.map((l) => l.find((x) => x.you)!);
  const place = league.map((l) => l.findIndex((x) => x.you) + 1);
  const scoreLine = (`${''.padEnd(9)} score ${avg((_, i) => me[i].total).toFixed(0)} (value ${avg((_, i) => me[i].points.value).toFixed(0)}, bill ${avg((_, i) => me[i].points.bill).toFixed(0)}, outages ${avg((_, i) => me[i].points.saidi).toFixed(0)}, queue ${avg((_, i) => me[i].points.queue).toFixed(0)})  place ${avg((_, i) => place[i]).toFixed(1)} of 6  first ${place.filter((p) => p === 1).length}/${rows.length}`);
  const dead = rows.filter((r) => r.u.bankrupt).map((r) => `${r.seed}:${r.sim.year}`);
  console.log(`${name.padEnd(9)} created ${M(avg((r) => r.s.created))} Mkr (sd ${M(Math.sqrt(avg((r) => (r.s.created - avg((x) => x.s.created)) ** 2)))})  bill ${avg((r) => r.s.billPerCustomer).toFixed(0)} kr/yr  saidi ${avg((r) => r.s.saidi).toFixed(0)} min  shed ${avg((r) => r.s.shedMwh).toFixed(0)} MWh  queue ${avg((r) => r.s.queueMw).toFixed(0)} MW  debt/limit ${avg((r) => r.u.debt / (r.u.rab * G.GRID.debtLimitShare)).toFixed(2)}${dead.length ? `  BANKRUPT ${dead.join(' ')}` : ''}`);
  console.log(scoreLine);
}
void D;
