// The saved game in this browser: one slot, written by the worker every game month and when the page is hidden.
import { readSaveMeta, type SaveMeta } from '../sim/saveMeta.ts';

const KEY = 'fjallmark.save.v1';
interface Slot { at: number; data: string }

export function storedSave(): { meta: SaveMeta; at: number; data: string } | undefined {
  try {
    const raw = localStorage.getItem(KEY); if (!raw) return undefined;
    const slot = JSON.parse(raw) as Slot; const meta = readSaveMeta(slot?.data);
    return meta ? { meta, at: slot.at, data: slot.data } : undefined;
  } catch { return undefined; }
}
export function storeSave(data: string): void { try { localStorage.setItem(KEY, JSON.stringify({ at: Date.now(), data } satisfies Slot)); } catch { /* storage full or blocked: the game runs on without a save */ } }
export function clearSave(): void { try { localStorage.removeItem(KEY); } catch { /* no storage */ } }

/** "just now", "5 minutes ago", "yesterday", "3 days ago". */
export function savedAgo(at: number, now = Date.now()): string {
  const min = Math.round((now - at) / 60_000);
  if (min < 1) return 'just now'; if (min < 60) return `${min} minute${min === 1 ? '' : 's'} ago`;
  const h = Math.round(min / 60); if (h < 24) return `${h} hour${h === 1 ? '' : 's'} ago`;
  const d = Math.round(h / 24); return d === 1 ? 'yesterday' : `${d} days ago`;
}
