// The saved games in this browser: one for each company the player can run, written by the worker every game month and when the page is hidden.
import { loc } from '../i18n/i18n.ts';
import { readSaveMeta, type SaveMeta } from '../sim/saveMeta.ts';

export type RunRole = 'fsp' | 'dso';
const KEY = 'fjallmark.save.v1', ROLE_KEY = 'fjallmark.role';
interface Slot { at: number; data: string }
export interface Saved { meta: SaveMeta; at: number; data: string }

/** The company last picked on the title card. */
export function lastRole(): RunRole { try { return localStorage.getItem(ROLE_KEY) === 'dso' ? 'dso' : 'fsp'; } catch { return 'fsp'; } }
export function rememberRole(r: RunRole): void { try { localStorage.setItem(ROLE_KEY, r); } catch { /* no storage */ } }

/** Whose run this is: the newspapers, answered tips and first steps are kept per company, like the save itself. */
let run: RunRole = lastRole();
export function useRun(r: RunRole): void { run = r; }
const keyFor = (k: string, r: RunRole): string => (r === 'dso' ? `${k}.dso` : k);
/** Where something that belongs to the run in progress is stored. */
export const runKey = (k: string): string => keyFor(k, run);

function read(key: string): Saved | undefined {
  try {
    const raw = localStorage.getItem(key); if (!raw) return undefined;
    const slot = JSON.parse(raw) as Slot; const meta = readSaveMeta(slot?.data);
    return meta ? { meta, at: slot.at, data: slot.data } : undefined;
  } catch { return undefined; }
}
export const storedSave = (r: RunRole): Saved | undefined => read(keyFor(KEY, r));
/** The save says itself which company it belongs to. */
export function storeSave(data: string): void { try { localStorage.setItem(keyFor(KEY, readSaveMeta(data)?.role ?? 'fsp'), JSON.stringify({ at: Date.now(), data } satisfies Slot)); } catch { /* storage full or blocked: the game runs on without a save */ } }
export function clearSave(r: RunRole): void { try { localStorage.removeItem(keyFor(KEY, r)); } catch { /* no storage */ } }

// Both companies used to share one place: a grid company game found there moves to its own, with what belongs to it.
if (read(KEY)?.meta.role === 'dso') try {
  for (const k of [KEY, 'fjallmark.reports.v1', 'fjallmark.advisor.snooze.v1', 'fjallmark.guide.v1']) { const v = localStorage.getItem(k); if (v !== null && localStorage.getItem(`${k}.dso`) === null) localStorage.setItem(`${k}.dso`, v); localStorage.removeItem(k); }
} catch { /* storage full: it stays where it is */ }

/** "just now", "5 minutes ago", "yesterday", "3 days ago". */
export function savedAgo(at: number, now = Date.now()): string {
  const min = Math.round((now - at) / 60_000);
  if (min < 1) return loc('just now'); if (min < 60) return loc`${min} minute${min === 1 ? '' : 's'} ago`;
  const h = Math.round(min / 60); if (h < 24) return loc`${h} hour${h === 1 ? '' : 's'} ago`;
  const d = Math.round(h / 24); return d === 1 ? loc('yesterday') : loc`${d} days ago`;
}
