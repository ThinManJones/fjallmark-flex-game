// High scores: one line per finished run, kept in the browser. A run counts when it ends by itself: the timeline runs out, the company is sold, or it goes bankrupt.
import type { Snapshot } from './protocol.ts';
import { esc, icon, money } from './ui.ts';
import { DIFFICULTY, type Difficulty } from '../sim/data.ts';

export interface Score { name: string; value: number; mw: number; year: number; end: 'finished' | 'sold' | 'bankrupt'; rank: number; of: number; at: number; level?: Difficulty }
const KEY = 'fjallmark.scores.v1'; const NAME_KEY = 'fjallmark.company';
let memory: Score[] = []; let stored = true;
function load(): Score[] { try { const raw = localStorage.getItem(KEY); return raw ? (JSON.parse(raw) as Score[]) : memory; } catch { stored = false; return memory; } }
function save(list: Score[]): void { memory = list; try { localStorage.setItem(KEY, JSON.stringify(list)); } catch { stored = false; } }
export const lastName = (): string => { try { return localStorage.getItem(NAME_KEY) ?? ''; } catch { return ''; } };
const LEVEL_KEY = 'fjallmark.difficulty';
export const lastDifficulty = (): Difficulty => { try { const v = localStorage.getItem(LEVEL_KEY) as Difficulty | null; return v && DIFFICULTY[v] ? v : 'medium'; } catch { return 'medium'; } };
export const rememberDifficulty = (d: Difficulty): void => { try { localStorage.setItem(LEVEL_KEY, d); } catch { /* no storage */ } };
export const rememberName = (n: string): void => { try { localStorage.setItem(NAME_KEY, n); } catch { /* no storage */ } };

const END_WORD: Record<Score['end'], string> = { finished: 'ran to the end', sold: 'taken over', bankrupt: 'bankrupt' };

export function createScores(): { record(s: Snapshot): void; reset(level?: Difficulty): void; open(): void; close(): void; isOpen(): boolean } {
  const root = document.createElement('div'); root.id = 'scores'; root.className = 'modal'; document.body.appendChild(root);
  let isOpen = false; let done = false; let latest = 0; let level: Difficulty = 'medium';
  const paint = (): void => {
    root.classList.toggle('open', isOpen); if (!isOpen) return;
    const list = load().slice().sort((a, b) => b.value - a.value).slice(0, 15);
    const rows = list.map((r, i) => `<tr class="${r.at === latest ? 'new' : ''}"><td class="pos">${i + 1}</td><td class="l"><b>${esc(r.name)}</b></td><td class="l"><span class="lvl ${r.level ?? 'medium'}">${DIFFICULTY[r.level ?? 'medium'].label}</span></td><td>${r.end === 'bankrupt' ? '–' : money(r.value)}</td><td>${r.mw.toFixed(1)} MW</td><td class="l">${END_WORD[r.end]} ${r.year}${r.end === 'finished' ? ` · ${['1st', '2nd', '3rd', '4th'][r.rank - 1] ?? r.rank + 'th'} of ${r.of}` : ''}</td><td class="l dim">${new Date(r.at).toLocaleDateString()}</td></tr>`).join('');
    root.innerHTML = `<div class="sheet"><button class="x" data-close aria-label="Close">${icon('x')}</button><h2>${icon('rivals')}High scores</h2>
      <div class="note">Company value at the end of each run you played yourself. ${stored ? 'Kept in this browser.' : 'This browser does not allow saving, so the list lasts until the page is closed.'}</div>
      ${list.length ? `<table class="scores"><tr><th></th><th class="l">Company</th><th class="l">Level</th><th>Value</th><th>Portfolio</th><th class="l">Ending</th><th class="l">Played</th></tr>${rows}</table>` : '<div class="note">No finished runs yet. A run is listed when it reaches the end of 2026, is taken over, or goes bankrupt.</div>'}</div>`;
  };
  root.addEventListener('pointerdown', (e) => { const t = e.target as HTMLElement; if (t === root || t.closest('[data-close]')) { isOpen = false; paint(); } });
  window.addEventListener('keydown', (e) => { if (e.key === 'Escape' && isOpen) { isOpen = false; paint(); } });
  return {
    /** Call with every snapshot: writes the run to the list once, when it ends. */
    record(s: Snapshot): void {
      if (done || !s.player.manual) return; const me = s.companies[0];
      const end: Score['end'] | undefined = me.bankrupt ? 'bankrupt' : s.ending?.kind;
      if (!end) return; done = true;
      const trading = s.companies.filter((c) => c.active).sort((a, b) => b.value - a.value);
      latest = Date.now();
      const value = end === 'bankrupt' ? 0 : end === 'sold' ? (s.ending?.price ?? me.value) : me.value;
      save([...load(), { name: me.name, value, mw: end === 'finished' ? me.mw : s.player.stats.peakMw, year: s.year, end, rank: Math.max(1, trading.findIndex((c) => c.id === 'player') + 1), of: Math.max(1, trading.length), at: latest, level }].sort((a, b) => b.value - a.value).slice(0, 50));
      if (isOpen) paint();
    },
    reset(l: Difficulty = 'medium'): void { done = false; level = l; },
    open(): void { isOpen = true; paint(); }, close(): void { isOpen = false; paint(); }, isOpen: () => isOpen,
  };
}
