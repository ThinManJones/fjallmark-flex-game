// Everyday matters that land on the grid company's desk between storms and big connection requests: small decisions
// about one town, spread over the calm months. Data only: dso.ts decides when one comes up and carries out the answer.

import { loc } from '../i18n/i18n.ts';
export interface MatterTown {
  name: string; limitMw: number; customers: number;
  /** A neighbouring grid company's name. */ neighbour: string;
  /** MW on offer (spare connections), and kr for a new transformer here. */ mw: number; transformerKr: number;
  /** What repairs and crews cost here, against medium difficulty. */ price: number;
}
/** What an answer does: nothing, unless it names an effect. With odds, `fail` is what happens when they go against you. */
export interface MatterOption {
  key: string; label: string; cost: number; about: string; note?: string; odds?: number;
  /** Share of the town left dark, and for how long, in any case. */ out?: { share: number; hours: number };
  /** Money the company is paid, kr. */ pays?: number;
  effect?: 'bury' | 'release' | 'transformer';
  /** The news afterwards ('' = none). */ done: string;
  fail?: { share: number; hours: number; repairKr: number; news: string };
}
export interface MatterSpec {
  /** Months it can come up in (0 = January). */ months: number[];
  /** Years before the same matter may come back. */ every: number;
  /** Line icon on the card. */ icon: string;
  title: (t: MatterTown) => string; text: (t: MatterTown) => string;
  /** What happens when nobody answers. */ fallback: string;
  options: (t: MatterTown) => MatterOption[];
}

const M = 1e6;
const thousand = (n: number): string => (n < 1500 ? loc('a thousand') : loc`${Math.round(n / 1000)} thousand`);
/** A repair price at this difficulty, kr, and as text. */
const at = (t: MatterTown, mkr: number): number => mkr * M * t.price;
const say = (t: MatterTown, mkr: number): string => loc`${Number((mkr * t.price).toFixed(1))} Mkr`;
const ANY = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];

export const MATTERS: Record<string, MatterSpec> = {
  digger: {
    months: [3, 4, 5, 6, 7, 8], every: 3, icon: 'wrench', fallback: 'slow',
    title: (t) => loc`Cable cut, ${t.name}`,
    text: (t) => loc`An excavator has gone straight through a main cable in ${t.name}. ${thousand(t.customers * 0.15).replace(/^./, (c) => c.toUpperCase())} customers are without power.`,
    options: (t) => [
      { key: 'rush', label: loc('Repair through the night'), cost: at(t, 2), out: { share: 0.15, hours: 3 }, about: loc('Two crews and a hired cable splicer. Everyone has power again in about 3 hours.'), done: loc('The cable is spliced in 3 hours.') },
      { key: 'slow', label: loc('Repair by daylight'), cost: at(t, 0.4), out: { share: 0.15, hours: 11 }, about: loc('The usual crew starts in the morning. The power is back after about 11 hours, and the minutes count in the regulator\'s yearly reckoning.'), done: loc('The cable is spliced after 11 hours.') },
    ],
  },
  switchgear: {
    months: ANY, every: 3, icon: 'gear', fallback: 'wait',
    title: (t) => loc`Worn switchgear, ${t.name}`,
    text: (t) => loc`Inspectors have found cracked insulation in the substation in ${t.name}. If it gives way, more than half the town goes dark.`,
    options: (t) => {
      const fail = { share: 0.6, hours: 10, repairKr: at(t, 8) };
      const news = loc('The switchgear fails. More than half the town is dark for 10 hours.');
      return [
        { key: 'fix', label: loc('Replace it'), cost: at(t, 5), about: loc('New switchgear. The problem is gone.'), done: loc('New switchgear is in place.') },
        { key: 'patch', label: loc('Patch it'), cost: at(t, 1.5), odds: 0.85, about: loc`Fresh insulation over the cracks. If it fails anyway, the town is dark for 10 hours and the repair costs ${say(t, 8)}.`, done: loc('The patched switchgear holds.'), fail: { ...fail, news } },
        { key: 'wait', label: loc('Leave it'), cost: 0, odds: 0.55, about: loc`It has held for thirty years. If it fails, the town is dark for 10 hours and the repair costs ${say(t, 8)}.`, done: loc('The old switchgear holds.'), fail: { ...fail, news } },
      ];
    },
  },
  trees: {
    months: [6, 7, 8], every: 3, icon: 'wind', fallback: 'wait',
    title: (t) => loc`Leaning spruces, ${t.name}`,
    text: (t) => loc`After weeks of rain the forest outside ${t.name} is leaning over your lines. The autumn winds are not far off.`,
    options: (t) => [
      { key: 'fell', label: loc('Clear the lines'), cost: at(t, 3), about: loc('Widen the line corridor before the autumn. Nothing will fall on it this year.'), done: loc('The line corridor is cleared.') },
      { key: 'wait', label: loc('Leave the forest'), cost: 0, odds: 0.6, about: loc`If the trees come down, two in five homes are dark for 8 hours and the repair costs ${say(t, 3)}.`, done: loc('The spruces are still standing.'), fail: { share: 0.4, hours: 8, repairKr: at(t, 3), news: loc('The spruces come down over the lines. Two in five homes are dark for 8 hours.') } },
    ],
  },
  race: {
    months: [0, 1, 2], every: 4, icon: 'news', fallback: 'wait',
    title: (t) => loc`Ski race, ${t.name}`,
    text: (t) => loc`The big ski race in ${t.name} is on live television this weekend. If the floodlights go out, the whole country sees it.`,
    options: (t) => [
      { key: 'generators', label: loc('Hire backup power'), cost: at(t, 1.2), about: loc('Mobile generators by the finish line. The race goes ahead whatever happens.'), done: loc('The race goes off without a flicker.') },
      { key: 'wait', label: loc('Trust the grid'), cost: 0, odds: 0.8, about: loc`If the overload trips the grid, the town is dark for 2 hours and the organisers want ${say(t, 4)}.`, done: loc('The race goes off without a flicker.'), fail: { share: 1, hours: 2, repairKr: at(t, 4), news: loc`The floodlights go out on live television. The town is dark for 2 hours and the organisers want ${say(t, 4)}.` } },
    ],
  },
  bury: {
    months: [2, 3, 4, 5, 6], every: 2, icon: 'town', fallback: 'no',
    title: (t) => loc`Open trenches, ${t.name}`,
    text: (t) => loc`The council in ${t.name} is digging up its roads for new water pipes. Your overhead lines could go into the same trenches, at half the usual price.`,
    options: (t) => [
      { key: 'bury', label: loc('Bury the lines'), cost: 0.3 * M * t.limitMw, effect: 'bury', about: loc`Storms never reach ${t.name} again: no outages, no repairs, no compensation.`, done: loc('The lines go underground. Storms cannot reach them any more.') },
      { key: 'no', label: loc('Keep the poles'), cost: 0, about: loc('The trenches are filled in again and the offer is gone.'), done: '' },
    ],
  },
  spare: {
    months: ANY, every: 2, icon: 'industry', fallback: 'no',
    title: (t) => loc`Sawmill offer, ${t.name}`,
    text: (t) => loc`The sawmill in ${t.name} is going down to one shift. It offers to give back ${t.mw.toFixed(1)} MW of its connection, for good.`,
    options: (t) => [
      { key: 'buy', label: loc('Buy it back'), cost: 1.6 * M * t.mw, effect: 'release', about: loc`Frees ${t.mw.toFixed(1)} MW on the transformer at once, for others to connect to.`, done: loc`The sawmill gives back ${t.mw.toFixed(1)} MW of its connection.` },
      { key: 'no', label: loc('Decline'), cost: 0, about: loc('The sawmill keeps its connection.'), done: '' },
    ],
  },
  lend: {
    months: [0, 1, 9, 10], every: 3, icon: 'handshake', fallback: 'no',
    title: () => loc('Neighbours in trouble'),
    text: (t) => loc`A storm has hit ${t.neighbour}, and they ask to borrow half your crews for a week. The weather is unsettled at home too, most of all around ${t.name}.`,
    options: (t) => [
      { key: 'lend', label: loc('Lend the crews'), cost: 0, pays: 3 * M, odds: 0.75, about: loc`${t.neighbour} pays 3 Mkr. If the wind turns, ${t.name} waits 10 hours for the crews to come back.`, done: loc`The crews come home from ${t.neighbour} with thanks and 3 Mkr.`, fail: { share: 0.3, hours: 10, repairKr: at(t, 1.5), news: loc('The wind turns while the crews are away. Almost a third of the town is dark for 10 hours.') } },
      { key: 'no', label: loc('Keep them home'), cost: 0, about: loc('The crews stay where they are.'), done: '' },
    ],
  },
  bargain: {
    months: ANY, every: 4, icon: 'coin', fallback: 'no',
    title: (t) => loc`Unclaimed transformer, ${t.name}`,
    text: (t) => loc`A factory abroad has a finished transformer that nobody collected. It would fit ${t.name}, a quarter off the price and a year sooner than usual.`,
    options: (t) => [
      { key: 'buy', label: loc('Take it'), cost: 0.75 * t.transformerKr, effect: 'transformer', about: loc`The new transformer for ${t.name}, paid while it is installed.`, done: loc('The unclaimed transformer is on its way.') },
      { key: 'no', label: loc('Let it go'), cost: 0, about: loc('Someone else will take it.'), done: '' },
    ],
  },
};
