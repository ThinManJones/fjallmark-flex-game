// Research for the grid company: twelve projects in three chains, paid when they start. Each changes one thing for good.
// Consultants run one at a time; the task force (dsoForce.ts) runs more beside it.
import { loc } from '../i18n/i18n.ts';
import * as D from './data.ts';
import { leaderFor, monthsFor } from './dsoForce.ts';
import type { UtilityState } from './dso.ts';
import type { Simulation } from './sim.ts';

export type GridTech = 'switches' | 'selfheal' | 'drones' | 'sensors' | 'rating' | 'forecast' | 'model' | 'map' | 'control' | 'islands' | 'renewal' | 'hubs';
export interface GridTechSpec { name: string; about: string; effect: string; /** What the news says when it is in use. */ done: string; cost: number; months: number; from: number; needs?: GridTech[] }
/** The size of each effect. */
export const GRID_TECH_EFFECT = {
  /** Minutes without power a year from ordinary faults that remote switches save. */ switchMinutes: 8,
  /** Multipliers on storm hours, running costs and the chance of a breakdown. */ stormHours: 0.8, opex: 0.98, breakRisk: 0.6,
  /** Extra load every transformer carries. */ rating: 0.05, /** Extra work done by each MW of flexibility secured for the winter. */ forecast: 0.25,
  /** Years off a larger transformer's delivery. */ planYears: 1, /** Share of big customers that are serious, and how much likelier they are to ask where there is room. */ realShare: 0.65, roomPull: 2,
  /** The most of a transformer that may be on flexible agreements. */ flexShare: 0.4,
  /** Share of customers a storm still reaches, of the yearly renewal still needed, and of the power a new big customer still asks for. */ stormReach: 0.7, renewal: 0.92, hubMw: 0.8,
};
const E = GRID_TECH_EFFECT; const pct = (x: number): string => `${Math.round(x * 100)}%`;
export const GRID_TECH: Record<GridTech, GridTechSpec> = {
  switches: { name: loc('Remote-controlled switches'), about: loc('Switches in the forest that the control room can open and close, so nobody has to drive out to find the right pole.'), effect: loc`Everyday faults are cut off from the desk: ${E.switchMinutes} fewer minutes without power a year.`, done: loc('Everyday faults are cut off from the control room.'), cost: 20_000_000, months: 9, from: 2012 },
  sensors: { name: loc('Substation sensors'), about: loc('Meters for load, heat and gas in the oil in every substation.'), effect: loc`You see a fault coming: transformers break down ${pct(1 - E.breakRisk)} less often.`, done: loc('Your transformers warn you before they fail.'), cost: 18_000_000, months: 8, from: 2012 },
  model: { name: loc('Digital grid model'), about: loc('Every pole, cable and transformer in one model, so a new substation can be drawn and applied for at the desk.'), effect: loc('Larger transformers ordered from then on are ready a year sooner.'), done: loc('Larger transformers ordered from now on are ready a year sooner.'), cost: 15_000_000, months: 10, from: 2013 },
  selfheal: { name: loc('Self-healing grid'), about: loc('The switches talk to each other: the grid finds the broken stretch and feeds the rest from another way.'), effect: loc`Most customers get their power back by themselves: storm outages are ${pct(1 - E.stormHours)} shorter.`, done: loc('Storm outages are a fifth shorter.'), cost: 35_000_000, months: 12, from: 2015, needs: ['switches'] },
  rating: { name: loc('Dynamic rating'), about: loc('Cold air cools a transformer. With sensors you know how much more than its plate it can carry on a winter evening.'), effect: loc`Every transformer can take ${pct(E.rating)} more load, the ones you build later too.`, done: loc`Every transformer can take ${pct(E.rating)} more load.`, cost: 30_000_000, months: 9, from: 2016, needs: ['sensors'] },
  map: { name: loc('Public capacity map'), about: loc('A map on your web site that shows where in the region there is room for more.'), effect: loc('Big customers more often ask where there is room, and fewer of them are only on paper.'), done: loc('Big customers can see where there is room before they ask.'), cost: 15_000_000, months: 6, from: 2015, needs: ['model'] },
  drones: { name: loc('Drone inspections'), about: loc('Drones fly along the lines and a computer looks through the pictures for bad poles and leaning trees.'), effect: loc`Fewer trips on foot and by helicopter: running costs are ${pct(1 - E.opex)} lower.`, done: loc`Running costs are ${pct(1 - E.opex)} lower.`, cost: 20_000_000, months: 8, from: 2017, needs: ['selfheal'] },
  forecast: { name: loc('Load forecasts'), about: loc('Weather, prices and sensors together tell you which hour will be the worst, so you call on flexibility just then.'), effect: loc`Each MW of flexibility bought for the winter, hydro too, does the work of ${1 + E.forecast} MW.`, done: loc`From next winter each MW of flexibility does the work of ${1 + E.forecast} MW.`, cost: 15_000_000, months: 8, from: 2018, needs: ['rating'] },
  control: { name: loc('Direct control'), about: loc('The control room can turn down customers with flexible agreements itself, second by second.'), effect: loc`Up to ${pct(E.flexShare)} of a transformer may be on flexible agreements, not just a quarter.`, done: loc`Up to ${pct(E.flexShare)} of a transformer may be on flexible agreements.`, cost: 15_000_000, months: 8, from: 2018, needs: ['map'] },
  islands: { name: loc('Island operation'), about: loc('Batteries, solar roofs and small hydro keep a part of town running on its own while the line to it is down.'), effect: loc`When a storm cuts the line, parts of the town run on: ${pct(1 - E.stormReach)} fewer customers lose power.`, done: loc`Storms put out the lights for ${pct(1 - E.stormReach)} fewer customers.`, cost: 40_000_000, months: 12, from: 2021, needs: ['drones'] },
  renewal: { name: loc('Renewal by condition'), about: loc('Ten years of sensor data show what is really worn out, so sound poles and cables stay up instead of being changed by age.'), effect: loc`You replace what is worn, not what is old: yearly renewal costs ${pct(1 - E.renewal)} less.`, done: loc`Yearly renewal costs ${pct(1 - E.renewal)} less.`, cost: 25_000_000, months: 9, from: 2022, needs: ['forecast'] },
  hubs: { name: loc('Energy hubs'), about: loc('Neighbouring factories, depots and data halls share batteries and take turns at the peak, behind one connection.'), effect: loc`Big customers share batteries and take turns: new ones ask for ${pct(1 - E.hubMw)} less power.`, done: loc`New big customers ask for ${pct(1 - E.hubMw)} less power.`, cost: 25_000_000, months: 10, from: 2022, needs: ['control'] },
};
/** How many of the twelve your control room and your people can run: which ones is your choice. */
export const GRID_ROOM = 7;
export const NO_ROOM = loc('No place left');
export const GRID_TECH_IDS = Object.keys(GRID_TECH) as GridTech[];
export interface GridRun { id: GridTech; startHour: number; readyHour: number; /** Led by someone on the task force, not by consultants. */ led?: boolean }
export interface GridResearch { done: GridTech[]; runs: GridRun[] }

export const has = (u: UtilityState | undefined, id: GridTech): boolean => !!u?.research?.done.includes(id);
export const placesTaken = (u: UtilityState): number => (u.research?.done.length ?? 0) + (u.research?.runs.length ?? 0);
/** Why a project cannot be started now ('' = it can). Consultants take one at a time; someone on the task force runs their own row beside that. */
export function techBlock(sim: Simulation, u: UtilityState, id: GridTech): string {
  const T = GRID_TECH[id]; const runs = u.research?.runs ?? []; if (!T) return loc('Unknown'); const led = !!leaderFor(u, id);
  const missing = (T.needs ?? []).filter((x) => !has(u, x));
  return u.bankrupt ? loc('Bankrupt') : has(u, id) ? loc('In use') : runs.some((x) => x.id === id) ? loc('Under way') : placesTaken(u) >= GRID_ROOM ? NO_ROOM : sim.year < T.from ? loc`From ${T.from}` : missing.length ? loc`Needs ${missing.map((x) => GRID_TECH[x].name).join(loc(' and '))}` : !led && runs.some((x) => !x.led) ? loc('Consultants are busy') : D.tooLate(sim.hour, monthsFor(u, id)) ? loc('Too late to finish') : '';
}
/** One project on the screen. */
export interface GridTechView { id: GridTech; name: string; description: string; effect: string; cost: number; months: number; availableFrom: number; requires: GridTech[]; state: 'done' | 'active' | 'available' | 'needs' | 'future'; block: string; /** Who on the task force leads this row. */ lead?: string; run?: GridRun }
export function researchView(sim: Simulation, u: UtilityState): { items: GridTechView[]; runs: GridRun[] } {
  return {
    items: GRID_TECH_IDS.map((id) => {
      const T = GRID_TECH[id]; const needs = T.needs ?? [];
      const run = u.research?.runs.find((x) => x.id === id); const lead = leaderFor(u, id)?.name;
      const state = has(u, id) ? 'done' : run ? 'active' : sim.year < T.from ? 'future' : needs.every((x) => has(u, x)) ? 'available' : 'needs';
      return { id, name: T.name, description: T.about, effect: T.effect, cost: T.cost, months: monthsFor(u, id), availableFrom: T.from, requires: needs, state, block: techBlock(sim, u, id), ...(lead ? { lead } : {}), ...(run ? { run } : {}) };
    }), runs: u.research?.runs ?? [],
  };
}
