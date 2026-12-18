// The header of a saved game: readable without loading the simulation (the title card uses it).
import type { Difficulty } from './data.ts';

export const SAVE_VERSION = 1;
export interface SaveMeta { name: string; difficulty: Difficulty; date: string; year: number; cash: number }

/** Reads the header of a save without rebuilding the game; undefined if it is not a save this version can load. */
export function readSaveMeta(json: string | null | undefined): SaveMeta | undefined {
  if (!json) return undefined;
  try { const f = JSON.parse(json) as { version?: number; meta?: SaveMeta; state?: unknown }; return f && f.version === SAVE_VERSION && f.meta && f.state ? f.meta : undefined; } catch { return undefined; }
}
