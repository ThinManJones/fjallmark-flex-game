// Research for the grid company: nine projects in three chains, one at a time, paid when they start. Each changes one thing for good.
import * as D from './data.ts';
import type { UtilityState } from './dso.ts';
import type { Simulation } from './sim.ts';

export type GridTech = 'switches' | 'selfheal' | 'drones' | 'sensors' | 'rating' | 'forecast' | 'model' | 'map' | 'control';
export interface GridTechSpec { name: string; about: string; effect: string; /** What the news says when it is in use. */ done: string; cost: number; months: number; from: number; needs?: GridTech[] }
/** The size of each effect. */
export const GRID_TECH_EFFECT = {
  /** Minutes without power a year from ordinary faults that remote switches save. */ switchMinutes: 8,
  /** Multipliers on storm hours, running costs and the chance of a breakdown. */ stormHours: 0.8, opex: 0.98, breakRisk: 0.6,
  /** Extra load every transformer carries. */ rating: 0.05, /** Extra work done by each MW of flexibility secured for the winter. */ forecast: 0.25,
  /** Years off a larger transformer's delivery. */ planYears: 1, /** Share of big customers that are serious, and how much likelier they are to ask where there is room. */ realShare: 0.65, roomPull: 2,
  /** The most of a transformer that may be on flexible agreements. */ flexShare: 0.4,
};
const E = GRID_TECH_EFFECT; const pct = (x: number): string => `${Math.round(x * 100)}%`;
export const GRID_TECH: Record<GridTech, GridTechSpec> = {
  switches: { name: 'Remote-controlled switches', about: 'Switches in the forest that the control room can open and close, so nobody has to drive out to find the right pole.', effect: `Everyday faults are cut off from the desk: ${E.switchMinutes} fewer minutes without power a year.`, done: 'Everyday faults are cut off from the control room.', cost: 20_000_000, months: 9, from: 2012 },
  sensors: { name: 'Substation sensors', about: 'Meters for load, heat and gas in the oil in every substation.', effect: `You see a fault coming: transformers break down ${pct(1 - E.breakRisk)} less often.`, done: 'Your transformers warn you before they fail.', cost: 18_000_000, months: 8, from: 2012 },
  model: { name: 'Digital grid model', about: 'Every pole, cable and transformer in one model, so a new substation can be drawn and applied for at the desk.', effect: 'Larger transformers are designed faster: ready a year sooner, for those ordered from then on.', done: 'Larger transformers ordered from now on are ready a year sooner.', cost: 15_000_000, months: 10, from: 2013 },
  selfheal: { name: 'Self-healing grid', about: 'The switches talk to each other: the grid finds the broken stretch and feeds the rest from another way.', effect: `Most customers get their power back by themselves: storm outages are ${pct(1 - E.stormHours)} shorter.`, done: 'Storm outages are a fifth shorter.', cost: 35_000_000, months: 12, from: 2015, needs: ['switches'] },
  rating: { name: 'Dynamic rating', about: 'Cold air cools a transformer. With sensors you know how much more than its plate it can carry on a winter evening.', effect: `Every transformer can take ${pct(E.rating)} more load, the ones you build later too.`, done: `Every transformer can take ${pct(E.rating)} more load.`, cost: 30_000_000, months: 9, from: 2016, needs: ['sensors'] },
  map: { name: 'Public capacity map', about: 'A map on your web site that shows where in the region there is room for more.', effect: 'Big customers more often ask where there is room, and fewer of them are only on paper.', done: 'Big customers can see where there is room before they ask.', cost: 15_000_000, months: 6, from: 2015, needs: ['model'] },
  drones: { name: 'Drone inspections', about: 'Drones fly along the lines and a computer looks through the pictures for bad poles and leaning trees.', effect: `Fewer trips on foot and by helicopter: running costs are ${pct(1 - E.opex)} lower.`, done: `Running costs are ${pct(1 - E.opex)} lower.`, cost: 20_000_000, months: 8, from: 2017, needs: ['selfheal'] },
  forecast: { name: 'Load forecasts', about: 'Weather, prices and sensors together tell you which hour will be the worst, so you call on flexibility just then.', effect: `Each MW of flexibility bought for the winter, hydro too, does the work of ${1 + E.forecast} MW.`, done: `From next winter each MW of flexibility does the work of ${1 + E.forecast} MW.`, cost: 15_000_000, months: 8, from: 2018, needs: ['rating'] },
  control: { name: 'Direct control', about: 'The control room can turn down customers with flexible agreements itself, second by second.', effect: `Up to ${pct(E.flexShare)} of a transformer may be on flexible agreements, not just a quarter.`, done: `Up to ${pct(E.flexShare)} of a transformer may be on flexible agreements.`, cost: 15_000_000, months: 8, from: 2018, needs: ['map'] },
};
export const GRID_TECH_IDS = Object.keys(GRID_TECH) as GridTech[];
export interface GridResearch { done: GridTech[]; active?: { id: GridTech; startHour: number; readyHour: number } }

export const has = (u: UtilityState | undefined, id: GridTech): boolean => !!u?.research?.done.includes(id);
/** Why a project cannot be started now ('' = it can). */
export function techBlock(sim: Simulation, u: UtilityState, id: GridTech): string {
  const T = GRID_TECH[id]; const r = u.research; if (!T) return 'Unknown';
  const missing = (T.needs ?? []).filter((x) => !has(u, x));
  return u.bankrupt ? 'Bankrupt' : has(u, id) ? 'In use' : r?.active?.id === id ? 'Under way' : sim.year < T.from ? `From ${T.from}` : missing.length ? `Needs ${missing.map((x) => GRID_TECH[x].name).join(' and ')}` : r?.active ? 'One at a time' : sim.hour + T.months * 730 >= (D.END_YEAR + 1 - D.START_YEAR) * 8760 ? 'Too late to finish' : '';
}
/** One project on the screen. */
export interface GridTechView { id: GridTech; name: string; description: string; effect: string; cost: number; months: number; availableFrom: number; requires: GridTech[]; state: 'done' | 'active' | 'available' | 'needs' | 'future'; block: string }
export function researchView(sim: Simulation, u: UtilityState): { items: GridTechView[]; active?: GridResearch['active'] } {
  return {
    items: GRID_TECH_IDS.map((id) => {
      const T = GRID_TECH[id]; const needs = T.needs ?? [];
      const state = has(u, id) ? 'done' : u.research?.active?.id === id ? 'active' : sim.year < T.from ? 'future' : needs.every((x) => has(u, x)) ? 'available' : 'needs';
      return { id, name: T.name, description: T.about, effect: T.effect, cost: T.cost, months: T.months, availableFrom: T.from, requires: needs, state, block: techBlock(sim, u, id) };
    }), ...(u.research?.active ? { active: u.research.active } : {}),
  };
}
