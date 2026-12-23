// Your own staff as people: a name for everyone, and for sales people the skills that decide whether a visit ends in a signature.
// Everything here is drawn from the game seed and the person's id, not from the game's dice, so it never shifts other events
// and a save from before these fields gets the same people back.
import { Rng } from './rng.ts';
import { SALES, TRAITS, type Member, type Role, type Level, type Trait } from './data.ts';
import { LAST, STAFF_MEN, STAFF_WOMEN, type SiteAsset } from './prospects.ts';

const KNACKS: SiteAsset[] = ['industry', 'freezer', 'genset', 'heatpump', 'ev'];
type Person = { id: number; role: Role; level: Level; trait: Trait } & Pick<Member, 'name' | 'close' | 'knack' | 'reads'>;

/** Fills in a person's name and, for sales people, their closing skill, the customers they know best and whether they read people. Keeps what is already set. */
export function dress<T extends Person>(seed: number, m: T): T {
  const r = new Rng((seed * 2654435761 + m.id * 40503 + 977) >>> 0); r.next();
  const woman = r.next() < 0.5; const firsts = woman ? STAFF_WOMEN : STAFF_MEN;
  const name = `${firsts[Math.floor(r.next() * firsts.length) % firsts.length]} ${LAST[Math.floor(r.next() * LAST.length) % LAST.length]}`;
  const out: T = { ...m, name: m.name ?? name };
  if (m.role === 'sales') {
    const [lo, hi] = SALES.close[m.level]; const x = r.next(); const k = r.next(); const rd = r.next();
    out.close ??= Math.round((lo + (hi - lo) * x) * (TRAITS[m.trait].power) * 100) / 100;
    out.knack ??= KNACKS[Math.floor(k * KNACKS.length) % KNACKS.length];
    out.reads ??= m.level === 'senior' || rd < SALES.juniorReads;
  }
  return out;
}

/** What a sales person adds to the chance of a yes: skill, experience, and their knack if this is their kind of customer. */
export function closeBonus(m: Pick<Member, 'close' | 'knack' | 'won'>, asset?: SiteAsset): number {
  return (m.close ?? 0) + Math.min(SALES.learnMax, (m.won ?? 0) * SALES.learn) + (asset && m.knack === asset ? SALES.knack : 0);
}

/** Visits a person has left this month. */
export const visitsLeft = (m: Pick<Member, 'signs' | 'used'>): number => Math.max(0, m.signs - (m.used ?? 0));

/** The sales team's edge when poaching or talking a customer into staying: the best closer, plus a little per other sales person. */
export function salesEdge(team: Pick<Member, 'role' | 'close' | 'knack' | 'won'>[], per: number, max: number): number {
  const s = team.filter((m) => m.role === 'sales').map((m) => closeBonus(m)).sort((a, b) => b - a);
  return s.length ? Math.min(max, s[0] + per * (s.length - 1)) : 0;
}
