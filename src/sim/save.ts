// Saving and restoring a running game. The simulation is plain data apart from its random generators,
// the bots that run the rivals, and the town specs it points at; those are rebuilt from a fresh game.
import { translateTexts, translator } from '../i18n/carry.ts';
import { LANG, type Lang, loc } from '../i18n/i18n.ts';
import { careful, newGame } from './bots.ts';
import { playerGrid, upgradeUtility } from './dso.ts';
import * as D from './data.ts';
import { dress } from './staff.ts';
import { Rng } from './rng.ts';
import type { Simulation } from './sim.ts';

export { SAVE_VERSION, readSaveMeta, type SaveMeta } from './saveMeta.ts';
import { SAVE_VERSION, type SaveMeta } from './saveMeta.ts';
interface SaveFile { version: number; /** The language its texts are in; saves from before Swedish have none and are in English. */ lang?: Lang; meta: SaveMeta; state: Record<string, unknown> }

// JSON has no Infinity or NaN; the simulation uses Infinity for "no value yet".
const NONFINITE = '$nonfinite';
const replacer = (_k: string, v: unknown) => (typeof v === 'number' && !Number.isFinite(v) ? { [NONFINITE]: String(v) } : v);
const reviver = (_k: string, v: unknown) => (v && typeof v === 'object' && NONFINITE in (v as object) ? Number((v as Record<string, string>)[NONFINITE]) : v);

const MONTHS = [loc('January'), loc('February'), loc('March'), loc('April'), loc('May'), loc('June'), loc('July'), loc('August'), loc('September'), loc('October'), loc('November'), loc('December')];
const rngState = (r: Rng): number => (r as unknown as { s: number }).s;
const setRngState = (r: Rng, s: number): void => { (r as unknown as { s: number }).s = s >>> 0; };

/** The whole game as a string. Only games run by a person can be restored: the player's company must have no bot. */
export function saveGame(sim: Simulation, difficulty: D.Difficulty = 'medium'): string {
  const me = sim.companies[0];
  const state: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(sim)) {
    if (v instanceof Rng) state[k] = { $rng: rngState(v) };
    else if (k === 'companies') state[k] = (v as Simulation['companies']).map(({ bot: _bot, ...c }) => c);
    else if (k === 'towns') state[k] = (v as Simulation['towns']).map(({ spec, ...t }) => ({ ...t, specId: spec.id }));
    else state[k] = v;
  }
  const file: SaveFile = { version: SAVE_VERSION, lang: LANG, meta: { name: sim.utility?.name ?? me.name, difficulty, date: `${MONTHS[sim.month]} ${sim.year}`, year: sim.year, cash: sim.utility ? -sim.utility.debt : me.cash, ...(sim.mapSeed ? { mapSeed: sim.mapSeed } : {}), ...(sim.role === 'dso' ? { role: 'dso' as const } : {}) }, state };
  return JSON.stringify(file, replacer);
}

/** Rebuilds a game from saveGame's string. Throws if the save is from another version or damaged. */
export function loadGame(json: string): { sim: Simulation; meta: SaveMeta } {
  const f = JSON.parse(json, reviver) as SaveFile;
  if (!f || f.version !== SAVE_VERSION || !f.state) throw new Error(loc`This save is from another version of the game (${f?.version ?? loc('unknown')}).`);
  if ((f.lang ?? 'en') !== LANG) {
    const tr = translator(LANG); const st = f.state as { events?: unknown; tenders?: unknown; companies?: Record<string, unknown>[]; utility?: Record<string, unknown> }; const me = st.companies?.[0];
    const { name: _name, ...grid } = st.utility ?? {}; for (const part of [st.events, st.tenders, me?.goals, me?.incidents, me?.outcome, ...Object.values(grid)]) translateTexts(part, tr);
  }
  const fresh = newGame(Number((f.state as { seed?: number }).seed) || 1, undefined, f.meta.name, f.meta.difficulty, Number((f.state as { mapSeed?: number }).mapSeed) || 0);
  const freshWater = fresh.water;
  const target = fresh as unknown as Record<string, unknown>;
  for (const [k, v] of Object.entries(f.state)) {
    const now = target[k];
    if (now instanceof Rng) { setRngState(now, (v as { $rng: number }).$rng); continue; }
    if (k === 'companies') {
      const bots = new Map(fresh.companies.map((c) => [c.id, c.bot]));
      // Staff saved before people had names and sales skills get them now, the same ones every time.
      const seed = Number((f.state as { seed?: number }).seed) || 1;
      target[k] = (v as Simulation['companies']).map((c) => ({ ...c, team: (c.team ?? []).map((m) => dress(seed, m)), candidates: (c.candidates ?? []).map((m) => dress(seed, m)), bot: c.id === 'player' ? undefined : bots.get(c.id) ?? fresh.entrantBot(c.id) }));
      continue;
    }
    if (k === 'towns') {
      target[k] = (v as ({ specId: string } & Record<string, unknown>)[]).map(({ specId, ...t }) => ({ ...t, spec: D.TOWNS.find((x) => x.id === specId)! }));
      continue;
    }
    target[k] = v;
  }
  // The water is drawn for the whole run: a save from when the run ended sooner gets the years it lacks, the same ones a new game would.
  const water = f.state.water as number[] | undefined; if (water && water.length < freshWater.length) fresh.water = [...water, ...freshWater.slice(water.length)];
  // Saves from before battery modules held whole 1 MW batteries: each becomes four 0.25 MW modules.
  if (!(f.state as { batteryModules?: boolean }).batteryModules) {
    for (const c of fresh.companies) {
      for (const t of Object.values(c.holdings)) t.battery *= D.MODULES_PER_MW;
      for (const p of c.pipeline) if (p.asset === 'battery') p.count *= D.MODULES_PER_MW;
      for (const arr of Object.values(c.plots ?? {})) for (let i = 0; i < arr.length; i++) arr[i] *= D.MODULES_PER_MW;
    }
    fresh.batteryModules = true;
  }
  // Kinds of customer added since the save was made: nobody has signed any yet.
  for (const c of fresh.companies) {
    for (const a of D.ASSET_TYPES) {
      c.fatigue[a] ??= 0;
      for (const t of D.TOWNS) { c.holdings[t.id][a] ??= 0; c.assign[t.id][a] ??= 'tariff'; c.perf[t.id][a] ??= { thisYear: 0, lastYear: 0 }; }
    }
  }
  // Technologies that have since become part of another: whoever had one, or was building it, has or builds the whole.
  for (const c of fresh.companies) {
    c.research.done = [...new Set(c.research.done.map((id) => D.MERGED_TECH[id] ?? id))].filter((id) => D.RESEARCH[id]);
    for (const slot of ['active', 'also'] as const) { const p = c.research[slot]; if (!p) continue; p.id = D.MERGED_TECH[p.id] ?? p.id; if (!D.RESEARCH[p.id] || c.research.done.includes(p.id) || (slot === 'also' && c.research.active?.id === p.id)) c.research[slot] = undefined; }
  }
  // In a grid company game the player runs the wires; the first FSP is the computer's.
  if (fresh.role === 'dso') { fresh.grid = playerGrid; fresh.companies[0].bot = careful; if (fresh.utility) upgradeUtility(fresh.utility, fresh); }
  // The running year's statistics are the last entry of the list, the same object.
  const stats = target.stats as { year: number }[]; const cur = target.cur as { year: number } | undefined;
  if (stats?.length && cur && stats[stats.length - 1].year === cur.year) target.cur = stats[stats.length - 1];
  return { sim: fresh, meta: f.meta };
}
