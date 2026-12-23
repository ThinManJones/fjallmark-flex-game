// The customers behind each town's sites: who they are, who you talk to, and what makes them say yes.
// Everything here is derived from the town, the asset type and the slot number, so it needs no saving.
import { loc } from '../i18n/i18n.ts';
import { TOWNS, type AssetType } from './data.ts';
import { Rng } from './rng.ts';

export type SiteAsset = Exclude<AssetType, 'battery'>;
/** What a customer cares about most. Pitching to it is what wins them. */
export type Care = 'savings' | 'comfort' | 'green' | 'certainty';
export const CARES: Care[] = ['savings', 'comfort', 'green', 'certainty'];
export const CARE_LABEL: Record<Care, string> = { savings: loc('Lower bills'), comfort: loc('Nothing noticeable'), green: loc('Helping the town'), certainty: loc('A sure income') };
export interface Prospect { name: string; contact: string; role: string; care: Care; line: string }

const hash = (s: string): number => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };
/** A fixed shuffle of a list, the same every time for the same key. */
function shuffled<T>(list: T[], key: string): T[] {
  const r = new Rng(hash(key)); const out = [...list];
  for (let i = out.length - 1; i > 0; i--) { const j = Math.floor(r.next() * (i + 1)) % (i + 1); [out[i], out[j]] = [out[j], out[i]]; }
  return out;
}

// {T} is the town's name. Each list is longer than the most sites any town has of that type.
const NAMES: Record<SiteAsset, string[]> = {
  industry: [loc('{T} sawmill'), loc('{T} paper mill'), loc('Nordberg rolling mill'), loc('{T} pulp works'), loc('Fjällmark Cement kiln'), loc('{T} smelter'), loc('Hällström foundry'), loc('{T} brick works')],
  freezer: [loc('{T} dairy cold store'), loc('Nordfrys warehouse'), loc('Fiskeby frozen fish store'), loc('{T} ice rink'), loc('Kylhuset logistics'), loc('Bärgården berry freezers'), loc('Coop cold store {T}'), loc('{T} meat packers'), loc('Isberga ice cream plant'), loc('Havsfrukt freezer quay'), loc('Polarlager depot'), loc('{T} school kitchen freezers')],
  genset: [loc('{T} hospital'), loc('{T} waterworks'), loc('Fjälltele exchange'), loc('{T} care home'), loc('Radio mast {T}'), loc('Sewage works {T}'), loc('{T} fire station')],
  heatpump: [loc('Björkgården housing co-op'), loc('Granbacken homes'), loc('Solsidan terraces'), loc('Älvkanten flats'), loc('Tallåsen housing co-op'), loc('Ekhagen row houses'), loc('Lingonvägen homes'), loc('Måsens housing co-op'), loc('Stenbacka terraces'), loc('Rönnvägen flats'), loc('Hagaliden homes'), loc('Kyrkbacken housing co-op'), loc('Sjöudden villas'), loc('Furulund homes')],
  ev: [loc('Torget charging hub'), loc('{T} bus depot'), loc('Hamnparken chargers'), loc('{T} taxi depot'), loc('Köpcentrum car park'), loc('Station car park {T}'), loc('{T} hospital car park'), loc('Postens van depot'), loc('Idrottsplatsen chargers'), loc('Kommunhuset fleet'), loc('Färjeläget chargers'), 'Snabbladd {T}'],
};
const ROLES: Record<SiteAsset, string[]> = {
  industry: [loc('site manager'), loc('energy manager'), loc('plant director'), loc('owner')],
  freezer: [loc('facilities manager'), loc('owner'), loc('operations manager'), loc('site manager')],
  genset: [loc('technical manager'), loc('duty engineer'), loc('head of operations'), 'caretaker'],
  heatpump: [loc('co-op chair'), loc('property manager'), loc('co-op treasurer'), 'caretaker'],
  ev: [loc('fleet manager'), loc('owner'), loc('depot manager'), loc('property manager')],
};
const FIRST = ['Maja', 'Erik', 'Astrid', 'Lars', 'Ingrid', 'Johan', 'Sigrid', 'Nils', 'Karin', 'Per', 'Elin', 'Olof', 'Hanna', 'Gustav', 'Lena', 'Anders', 'Saga', 'Mats', 'Frida', 'Björn', 'Tove', 'Henrik', 'Ebba', 'Arvid'];
/** First names for your own staff, kept apart from customers' names. Tagged by gender, so portraits match the person. */
export const STAFF_WOMEN = ['Linnea', 'Agnes', 'Matilda', 'Ida', 'Klara', 'Wilma', 'Alva', 'Märta', 'Signe', 'Greta'];
export const STAFF_MEN = ['Viktor', 'Oskar', 'Axel', 'Hugo', 'Emil', 'Ludvig', 'Sixten', 'Måns', 'Edvin', 'Folke'];
/** Names the title card offers for the founder when you let the dice decide. Tagged by gender, so the portrait matches. */
/** More men for the grid company's task force. */
export const STAFF_MEN_TOO = ['Anton', 'Isak', 'Love', 'Valter', 'Melker', 'Tage', 'Hilding', 'Birger'];
export const FOUNDER_WOMEN = ['Sofia', 'Elsa', 'Vera', 'Ellen', 'Stina', 'Ylva', 'Britt', 'Moa'];
export const FOUNDER_MEN = ['Fredrik', 'Karl', 'Magnus', 'Jonas', 'Tor', 'Pontus', 'Rasmus', 'Bengt'];
export const FOUNDER_LAST = ['Lindgren', 'Bergström', 'Holmberg', 'Ekdahl', 'Sjöberg', 'Nyberg', 'Forsman', 'Lundqvist', 'Wester', 'Dahlin'];
/** Women's first names in FIRST (the rest are men's), STAFF_WOMEN and FOUNDER_WOMEN, so portraits match the person. */
const WOMEN = new Set(['Maja', 'Astrid', 'Ingrid', 'Sigrid', 'Karin', 'Elin', 'Hanna', 'Lena', 'Saga', 'Frida', 'Tove', 'Ebba', ...STAFF_WOMEN, ...FOUNDER_WOMEN]);
const MEN = new Set(['Erik', 'Lars', 'Johan', 'Nils', 'Per', 'Olof', 'Gustav', 'Anders', 'Mats', 'Björn', 'Henrik', 'Arvid', ...STAFF_MEN, ...FOUNDER_MEN]);
/** A first name the game knows: true for a woman, false for a man, undefined for a name it has never seen. */
export const knownWoman = (name: string): boolean | undefined => { const f = name.trim().split(' ')[0]; return WOMEN.has(f) ? true : MEN.has(f) ? false : undefined; };
/** Whether a contact ("First Last") is a woman, by the first name. */
export const isWoman = (contact: string): boolean => WOMEN.has(contact.split(' ')[0]);
export const LAST = ['Lund', 'Berg', 'Holm', 'Sjöberg', 'Nyström', 'Ek', 'Lindqvist', 'Forsberg', 'Åberg', 'Dahl', 'Strand', 'Hägg', 'Wikström', 'Falk', 'Norén', 'Sandberg', 'Ljung', 'Bergman', 'Öhman', 'Granlund'];
/** How likely each care is for a kind of customer, in CARES order. */
const CARE_WEIGHT: Record<SiteAsset, number[]> = { industry: [4, 3, 1, 3], freezer: [3, 3, 2, 2], genset: [2, 3, 2, 4], heatpump: [2, 4, 3, 1], ev: [2, 1, 4, 3] };
// What they say when you first walk in. It hints at what they care about without naming it.
const LINES: Record<Care, string[]> = {
  savings: [loc('Our electricity bill is the biggest cost we have after wages.'), loc('If it lowers what we pay the grid company, I am listening.'), loc('Show me what it is worth per year, not slogans.'), loc('Every krona counts here. Times are tight.')],
  comfort: [loc('Whatever you do, nobody here may notice a thing.'), loc('Our work comes first. If anything stops here, we lose more than you could ever pay.'), loc('If the people who rely on us notice anything at all, the deal is off.'), loc('I do not want a single complaint on my desk.')],
  green: [loc('Our owners want us to help the energy transition, and to be seen doing it.'), loc('We put solar panels on the roof last year. What is the next step?'), loc('If this helps the town keep the lights on, we want to be part of it.'), loc('The young people here care about the climate. So do I.')],
  certainty: [loc('I need to know what we get each month, not maybe.'), loc('We signed with an energy company once and it went bust. Who are you?'), loc('A fixed sum in the contract. That is what the board will sign.'), loc('I have heard a lot of promises. What is guaranteed?')],
};

const cache = new Map<string, Prospect>();
/** The customer behind one site. The same town, asset type and slot always give the same customer, and names never repeat in a town. */
export function prospect(townId: string, asset: SiteAsset, slot: number): Prospect {
  const key = `${townId}:${asset}:${slot}`; const hit = cache.get(key); if (hit) return hit;
  const town = TOWNS.find((t) => t.id === townId)?.name ?? townId;
  const names = shuffled(NAMES[asset], `${townId}:${asset}:names`);
  const name = (names[slot % names.length] + (slot >= names.length ? ` ${Math.floor(slot / names.length) + 1}` : '')).replace('{T}', town);
  // People are drawn per town, so nobody runs two places in the same town.
  const people = shuffled(FIRST.flatMap((f) => LAST.map((l) => `${f} ${l}`)), `${townId}:people`);
  const order = ['industry', 'freezer', 'heatpump', 'ev', 'genset'].indexOf(asset);
  const contact = people[(order * 40 + slot) % people.length];
  const r = new Rng(hash(key));
  const role = ROLES[asset][Math.floor(r.next() * ROLES[asset].length) % ROLES[asset].length];
  const w = CARE_WEIGHT[asset]; const total = w.reduce((a, b) => a + b, 0); let x = r.next() * total; let care: Care = CARES[CARES.length - 1];
  for (let i = 0; i < CARES.length; i++) { x -= w[i]; if (x < 0) { care = CARES[i]; break; } }
  const line = LINES[care][Math.floor(r.next() * LINES[care].length) % LINES[care].length];
  const p = { name, contact, role, care, line }; cache.set(key, p); return p;
}
