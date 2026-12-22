/**
 * Shared shapes for the town close-up view.
 * townscene.ts paints a town and reports which lot was hovered or picked; townview.ts (the controller in main) decides what a pick does.
 */
import type { AssetType, TownSpec } from '../sim/data.ts';

export type SiteAsset = Exclude<AssetType, 'battery'>;
/** Everything you can click in a town. A site is one customer (one of spec.sites[asset]); a plot is a place for a grid battery. */
export type LotKind = 'site' | 'plot' | 'substation' | 'townhall' | 'sports' | 'gridoffice' | 'big';
export interface Lot {
  /** 'industry:0', 'freezer:3', 'plot:1', 'substation', 'townhall', 'sports', 'gridoffice', 'big:12' (a big customer in the grid company game, by its number). */
  id: string; kind: LotKind; asset?: SiteAsset; slot?: number;
  /** Footprint in scene units (the scene is SCENE_W × SCENE_H, y down); the painter may draw roofs and yards around it, but picking uses this box. */
  x: number; y: number; w: number; h: number;
}
export const SCENE_W = 1600, SCENE_H = 1000;

/** What a lot looks like right now. Missing = a free, unknown building drawn in its plain style. */
export interface LotState {
  /** Hex colour of the company holding it (player amber), or undefined when free. */
  owner?: string;
  /** Signed or ordered but not running yet: draw scaffolding / a progress ring, 0 to 1. */
  progress?: number;
  /** The player holds it. */
  mine?: boolean;
  /** Being dispatched right now (glow / lights). */
  active?: boolean;
  /** A small badge over the lot, at most ~3 characters or one symbol: '!' for something to do, '2' for two batteries. */
  badge?: string;
  /** The player cannot act on it right now (cool-down): drawn a little faded. */
  dim?: boolean;
}
/** A big customer of the grid company, on its own ground at the edge of town. `order` (its number among all who ever asked here) decides which ground. */
export interface BigSite { id: string; order: number; name: string; mw: number; phase: 'waiting' | 'building' | 'running'; terms: 'waiting' | 'flexible' | 'firm' }
export interface SceneState {
  /** Big customers to draw; only in a layout made for the grid company. */
  big?: BigSite[];
  lots: Record<string, LotState>;
  /** Transformer loading now, 1 = at its limit. */
  loading: number;
  /** Local flexibility market running this winter. */
  marketOpen: boolean;
  /** Hour of day 0 to 23 and month 0 to 11, for light and snow. */
  hourOfDay: number; month: number;
}
/** `grid`: the grid company's view of the town, with ground kept free for big customers and only its own places to click. */
export interface TownLayout { spec: TownSpec; lots: Lot[]; grid?: boolean }
