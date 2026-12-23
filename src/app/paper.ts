// What both editions of Energibladet share: number formats, the way a wording is picked, and the texts that belong to the year.
import { TOWNS } from '../sim/data.ts';
/** Town names for the letters page: the biggest towns of the map in play. */
export const town = (i: number): string => [...TOWNS].sort((a, b) => b.peakMw - a.peakMw)[i % TOWNS.length]?.name ?? 'the valley';


export const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
export const money = (kr: number) => (Math.abs(kr) >= 1e6 ? (Math.abs(kr) / 1e6).toFixed(1) + ' Mkr' : Math.abs(kr) < 500 ? '0 kr' : Math.round(Math.abs(kr) / 1000) + ' kkr');
export const signed = (kr: number) => (Math.round(kr / 1000) === 0 ? '0 kkr' : (kr < 0 ? '−' : '+') + money(kr));
export const deg = (t: number) => `${t < 0 ? '−' : ''}${Math.abs(t)} °C`;

/** Text is chosen from the year and the company name, never at random: the page redraws, and the same issue must read the same every time. Each year moves one step along every list, so two issues in a row never share a wording. */
export function hash(t: string): number { let h = 2166136261; for (let i = 0; i < t.length; i++) { h ^= t.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
export function pick<T>(f: { me: string; year: number }, salt: string, list: T[]): T { return list[(hash(f.me + '|' + salt) + f.year) % list.length]; }

export const TAGLINES = ['Trade news for the valley\'s wires, meters and those who live off them', 'Read in control rooms, canteens and the back seats of service vans', 'Independent of every grid company, and of most good advice', 'Kilowatts, kronor and the people who count them', 'Printed on the first of January, whatever the weather', 'For those who know what a transformer costs, and those who are about to find out'];
export const CLOSERS = ['Next issue: 1 January, as always.', 'The editor thanks the readers who wrote in, and the one who telephoned.', 'Corrections from last year\'s issue are available on request.', 'The crossword is cancelled again. The meter readings took the space.', `Printed in ${town(0)}. Read, we are told, mostly in the sauna.`, 'Subscriptions renew themselves. So does winter.'];

/** One short item per year, in step with how the Nordic power market really changed. */
export const ALMANAC: Record<number, string[]> = {
  2012: ['Most meters in Fjällmark are still read once a month, by a person, in the rain.', 'Fjällkraft\'s hydro plants keep the frequency, as they have since the editor was a boy.'],
  2013: ['The first hourly meters are going up in the towns. The old readers are being retrained as installers.', 'A wet autumn filled the reservoirs, and power was cheap enough to complain about.'],
  2014: ['Wind turbines are rising on the ridges. Fjällkraft calls them "a supplement".', `Three new heat pumps were counted on one street in ${town(5)}. The street transformer has been informed.`],
  2015: ['Spot prices hit their lowest in a decade. The producers held a meeting; nobody would say what about.', 'The word "aggregator" appeared in a government inquiry for the first time, on page 214.'],
  2016: ['Riksnätet is said to be testing whether a freezer can do a power plant\'s job.', 'A second wind farm was approved offshore. The fishermen have been promised it will be quiet.'],
  2017: ['Electric cars are now common enough that the co-op has put up a charging post. One post.', 'Hourly settlement is spreading. Nobody misses the monthly estimate, except those who gained from it.'],
  2018: ['A dry summer emptied the reservoirs, and prices doubled by August.', 'Battery prices fell again. A container of them now costs less than the fence around it, almost.'],
  2019: ['Grid companies in the south report queues: new factories are told to wait years for a connection.', 'The frequency reserve is the talk of every conference. The coffee at those conferences has not improved.'],
  2020: ['A quiet year on the roads and a strange one on the grid: demand fell, then came back all at once.', 'Riksnätet bought its first reserve from batteries. The hydro engineers attended the ceremony politely.'],
  2021: ['Prices in the south pulled away from the north in the autumn. The valley sits, as usual, on the border.', 'Fifteen-minute settlement has been postponed. This is the third time it has been postponed.'],
  2022: ['Power prices broke every record. Readers are asked not to send the editor their bills.', 'Flexibility went from a conference topic to a kitchen-table one in a single winter.'],
  2023: ['So many batteries now sell frequency reserve that the price has begun to sag.', 'Grid companies are offering connections "on conditions". The conditions run to eleven pages.'],
  2024: ['The reserve markets are crowded. Those who arrived early are reminded that they were early.', 'Negative prices on a windy Sunday: for six hours, power in Fjällmark cost less than nothing.'],
  2025: ['Fifteen-minute settlement arrived at last. The clocks were right; some of the software was not.', 'Every second new house has a battery in the garage and an opinion about tariffs.'],
  2026: ['The old-timers say a megawatt used to be worth something. They are, for once, correct.', 'Fjällkraft has opened a flexibility desk. It is on the same corridor as the hydro engineers, at the far end.'],
};
