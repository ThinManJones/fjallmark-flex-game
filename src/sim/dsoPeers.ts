// The other grid companies watch whoever leads the regulator's table. Each January that you are first, the closest of them make a
// move: they copy one of your research projects, or work on the column where you are furthest ahead. A move is for good.
import { loc } from '../i18n/i18n.ts';
import { GRID_TECH, has, type GridTech } from './dsoResearch.ts';
import type { Difficulty } from './data.ts';
import type { LeagueRow, UtilityState } from './dso.ts';

export type LeagueColumn = 'value' | 'bill' | 'saidi' | 'queue';
export interface PeerMove { name: string; year: number; column: LeagueColumn; /** What was done, as shown beside the name and in the news. */ text: string; tech?: GridTech }
/** From the third January: before that the table is mostly luck. Points a move is worth, how many of them move a year, and the most one makes in a run. */
export const PEER_MOVES = { from: 2014, points: 6, level: { easy: { movers: 1, most: 1 }, medium: { movers: 2, most: 2 }, hard: { movers: 3, most: 5 } } as Record<Difficulty, { movers: number; most: number }> };
/** The column each project shows up in when somebody else copies it. */
const COPIES: Record<GridTech, LeagueColumn> = { switches: 'saidi', selfheal: 'saidi', drones: 'bill', sensors: 'saidi', rating: 'queue', forecast: 'bill', model: 'queue', map: 'queue', control: 'queue', islands: 'saidi', renewal: 'value', hubs: 'queue' };
const OWN: Record<LeagueColumn, string[]> = {
  value: [loc('sells its head office and invests in the grid'), loc('brings in a new owner with patient money')],
  bill: [loc('cuts its running costs and lowers its bills'), loc('shares its workshop with a neighbour')],
  saidi: [loc('doubles its storm crews'), loc('buries its worst lines')],
  queue: [loc('buys flexibility, as you do'), loc('orders three transformers at once')],
};
export const movesOf = (u: UtilityState, name: string): PeerMove[] => (u.peerMoves ?? []).filter((m) => m.name === name);

/** The moves the others make this January, given the table as it stands: none unless you are first. */
export function peerMoves(u: UtilityState, league: LeagueRow[], year: number): PeerMove[] {
  if (year < PEER_MOVES.from || !league[0]?.you) return [];
  const me = league[0]; const L = PEER_MOVES.level[u.level ?? 'medium']; const out: PeerMove[] = [];
  for (const p of league.filter((r) => !r.you && movesOf(u, r.name).length < L.most).slice(0, L.movers)) {
    const taken = new Set([...(u.peerMoves ?? []), ...out].map((m) => m.text));
    const columns = (Object.keys(OWN) as LeagueColumn[]).filter((c) => p.points[c] < 50).sort((a, b) => (me.points[b] - p.points[b]) - (me.points[a] - p.points[a]));
    for (const column of columns) {
      const tech = (Object.keys(COPIES) as GridTech[]).find((id) => COPIES[id] === column && has(u, id) && !taken.has(copyText(id)));
      const text = tech ? copyText(tech) : OWN[column].find((t) => !taken.has(t)); if (!text) continue;
      out.push({ name: p.name, year, column, text, ...(tech ? { tech } : {}) }); break;
    }
  }
  return out;
}
const copyText = (id: GridTech): string => loc`copies your ${GRID_TECH[id].name.toLowerCase()}`;
