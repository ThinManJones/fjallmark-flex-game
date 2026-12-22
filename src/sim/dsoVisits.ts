// Looking into a big customer who waits: is it going to be built, or is it only on paper? Each thing looked into gives one sign.
// Signs lean the right way but are never certain, and they are fixed for each customer, so looking again changes nothing.
import * as G from './dsoData.ts';
import type { BigRequest, UtilityState } from './dso.ts';
import { GRID_TECH_EFFECT } from './dsoResearch.ts';
import { Rng } from './rng.ts';

export type Spot = 'ground' | 'office' | 'neighbour' | 'bank' | 'council' | 'others';
/** `real` and `paper`: how often each kind of customer shows a good sign here. Two ways to say each. */
export const SPOTS: Record<Spot, { label: string; icon: string; about: string; real: number; paper: number; good: string[]; bad: string[] }> = {
  ground: { label: 'Ground', icon: 'town', about: 'Walk the field and see what has been done to it.', real: 0.75, paper: 0.4, good: ['Survey pegs all over the field, and fresh tracks from a drilling rig.', 'The topsoil is gone and the first pipes are in.'], bad: ['Knee-high grass. The sign is all that has been built.', 'Sheep. They look up, and go on eating.'] },
  office: { label: 'Office', icon: 'company', about: 'Knock on the door of the site office.', real: 0.7, paper: 0.35, good: ['Drawings on every wall, with your cable already marked.', 'Four people at work, and the coffee is warm.'], bad: ['A folding table, one chair and last year\'s calendar.', 'Locked. The post has piled up behind the door.'] },
  neighbour: { label: 'Neighbour', icon: 'who', about: 'Ask the farmer next door what goes on here.', real: 0.7, paper: 0.4, good: ['The farmer has just sold them the last strip of land.', 'The farmer complains about their lorries, every morning at six.'], bad: ['"They come once a year, take a photo and drive off."', 'The farmer has never seen anyone here.'] },
  bank: { label: 'Bank', icon: 'coin', about: 'Ask the bank in town if it has lent them money.', real: 0.8, paper: 0.3, good: ['The bank has paid out the first part of the loan.', 'The bank manager smiles and says the money is in place.'], bad: ['The bank knows the name, but has lent them nothing.', 'The bank asked for a business plan. It is still waiting.'] },
  council: { label: 'Council', icon: 'policy', about: 'Ask at the town hall about a building permit.', real: 0.75, paper: 0.3, good: ['The building permit was granted last month.', 'The council has approved the new road to the site.'], bad: ['No permit has been asked for.', 'The application came back unsigned, and nobody has called since.'] },
  others: { label: 'Other grids', icon: 'lensLoading', about: 'Call the neighbouring grid companies and compare queues.', real: 0.8, paper: 0.35, good: ['They have asked nobody else. It is here or nowhere.', 'The neighbours were asked too, and have been told no thanks: it will be here.'], bad: ['The same project stands in the queue in three other towns.', 'A neighbour has had the same letter, with another town filled in.'] },
};
export const SPOT_IDS = Object.keys(SPOTS) as Spot[];
export interface Clue { spot: Spot; good: boolean; text: string }

export function clueOf(seed: number, q: BigRequest, spot: Spot): Clue {
  const S = SPOTS[spot]; const r = new Rng((Math.imul(seed + 7, 73856093) ^ Math.imul(q.id + 1, 19349663) ^ Math.imul(SPOT_IDS.indexOf(spot) + 1, 83492791)) >>> 0); r.next();
  const good = r.next() < (q.real ? S.real : S.paper); const say = good ? S.good : S.bad; return { spot, good, text: say[Math.floor(r.next() * say.length)] };
}
/** The share of paper requests still in the queue after so many years (their patience is drawn evenly from REQUESTS.patience and rounded). */
const PAPER_LEFT = [1, 1, 5 / 6, 1 / 2, 1 / 6];
/** How likely it is that a customer is serious, from what has been seen so far and the years it has waited. */
export function seriousness(seed: number, q: BigRequest, year: number): number {
  const left = PAPER_LEFT[Math.max(0, year - q.year)] ?? 0; if (q.proven || !left) return 1;
  const share = q.mapped ? GRID_TECH_EFFECT.realShare : G.REQUESTS.realShare;
  const odds = (q.looks ?? []).reduce((o, s) => { const S = SPOTS[s]; return o * (clueOf(seed, q, s).good ? S.real / S.paper : (1 - S.real) / (1 - S.paper)); }, share / (1 - share) / left);
  return odds / (1 + odds);
}
export const looksFor = (u: UtilityState): number => G.VISIT.looks + (u.director ? G.DIRECTORS[u.director].looks ?? 0 : 0);
export const lookBlock = (u: UtilityState, q: BigRequest, spot: Spot): string => (u.bankrupt ? 'Bankrupt' : q.status !== 'waiting' ? 'Not waiting' : q.looks?.includes(spot) ? 'Seen' : (q.looks?.length ?? 0) >= looksFor(u) ? 'No more questions' : '');
export const strikeBlock = (u: UtilityState, q: BigRequest): string => (u.bankrupt ? 'Bankrupt' : q.status !== 'waiting' ? 'Not waiting' : q.proven ? 'It has proved itself' : !q.looks?.length ? 'Look into it first' : '');
