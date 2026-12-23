// Which map this page shows. It is settled before any other module reads the towns (main.ts imports this first):
// a page holds one map, and changing the map reloads the page.
import { useMap } from '../sim/world.ts';
import { lastRole, storedSave } from './savegame.ts';

const NEXT = 'fjallmark.mapnext.v1', LAST = 'fjallmark.map.v1', CARRY = 'fjallmark.mapcarry.v1';
/** What the title card had filled in before a map change reloaded the page. */
export interface Carry { name?: string; level?: string; resume?: boolean }

function choose(): number {
  try {
    const next = localStorage.getItem(NEXT); if (next !== null) { localStorage.removeItem(NEXT); return Number(next) || 0; }
    const saved = storedSave(lastRole()); if (saved) return saved.meta.mapSeed ?? 0;
    return Number(localStorage.getItem(LAST)) || 0;
  } catch { return 0; }
}
/** 0 for the standard map, otherwise the random map's number. */
export const MAP_SEED = choose();
useMap(MAP_SEED);
export const carried: Carry = (() => { try { const c = localStorage.getItem(CARRY); localStorage.removeItem(CARRY); return c ? (JSON.parse(c) as Carry) : {}; } catch { return {}; } })();

/** Remember the map a run is played on, so the next visit opens on it. */
export function rememberMap(): void { try { localStorage.setItem(LAST, String(MAP_SEED)); } catch { /* no storage */ } }
/** Reload the page on another map, keeping what the title card had filled in. */
export function switchMap(seed: number, carry: Carry = {}): void {
  try { localStorage.setItem(NEXT, String(seed)); localStorage.setItem(CARRY, JSON.stringify(carry)); } catch { /* no storage: the reload keeps the map */ }
  location.reload();
}
