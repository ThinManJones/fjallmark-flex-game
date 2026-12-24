// High scores: one line per finished run, kept in the browser. A run counts when it ends by itself: the timeline runs out, the company is sold, or it goes bankrupt.
import { LANG, LOCALE, loc, nth } from '../i18n/i18n.ts';
import type { Snapshot } from './protocol.ts';
import { esc, icon, money as small } from './ui.ts';
import { DIFFICULTY, END_YEAR, type Difficulty } from '../sim/data.ts';

export interface Score { name: string; value: number; mw: number; year: number; end: 'finished' | 'sold' | 'bankrupt'; rank: number; of: number; at: number; level?: Difficulty; /** Missing for a flexibility company. */ role?: 'dso'; /** The regulator's points, for a grid company. */ points?: number }
const money = (kr: number): string => (Math.abs(kr) >= 1e8 ? loc`${Math.round(kr / 1e6).toLocaleString(LOCALE)} Mkr` : small(kr)).replace('-', '−');
const rate = (r: Score): number => (r.role === 'dso' ? r.points ?? 0 : r.value);
/** The best 40 of each kind are kept, so runs of one kind never push out the other. */
const best = (list: Score[]): Score[] => { const of = (dso: boolean) => list.filter((x) => (x.role === 'dso') === dso).sort((a, b) => rate(b) - rate(a) || b.value - a.value).slice(0, 40); return [...of(false), ...of(true)]; };
const KEY = 'fjallmark.scores.v1'; const NAME_KEY = 'fjallmark.company';
let memory: Score[] = []; let stored = true;
function load(): Score[] { try { const raw = localStorage.getItem(KEY); return raw ? (JSON.parse(raw) as Score[]) : memory; } catch { stored = false; return memory; } }
function save(list: Score[]): void { memory = list; try { localStorage.setItem(KEY, JSON.stringify(list)); } catch { stored = false; } }
export const lastName = (): string => { try { return localStorage.getItem(NAME_KEY) ?? ''; } catch { return ''; } };
const LEVEL_KEY = 'fjallmark.difficulty';
export const lastDifficulty = (): Difficulty => { try { const v = localStorage.getItem(LEVEL_KEY) as Difficulty | null; return v && DIFFICULTY[v] ? v : 'medium'; } catch { return 'medium'; } };
export const rememberDifficulty = (d: Difficulty): void => { try { localStorage.setItem(LEVEL_KEY, d); } catch { /* no storage */ } };
export const rememberName = (n: string): void => { try { localStorage.setItem(NAME_KEY, n); } catch { /* no storage */ } };

const END_WORD: Record<Score['end'], string> = { finished: loc('ran to the end'), sold: loc('taken over'), bankrupt: loc('bankrupt') };

export function createScores(): { record(s: Snapshot): void; reset(level?: Difficulty): void; open(): void; close(): void; isOpen(): boolean } {
  const root = document.createElement('div'); root.id = 'scores'; root.className = 'modal'; document.body.appendChild(root);
  let isOpen = false; let done = false; let latest = 0; let now = false; let level: Difficulty = 'medium'; let dso = false;
  const paint = (): void => {
    root.classList.toggle('open', isOpen); if (!isOpen) return;
    const list = best(load()).filter((r) => (r.role === 'dso') === dso).slice(0, 12); const place = (r: Score): string => loc`${nth(r.rank)} of ${r.of}`;
    const rows = list.map((r, i) => `<tr class="${r.at === latest ? 'new' : ''}"><td class="pos">${i + 1}</td><td class="l"><b>${esc(r.name)}</b></td><td class="l"><span class="lvl ${r.level ?? 'medium'}">${DIFFICULTY[r.level ?? 'medium'].label}</span></td><td>${r.end === 'bankrupt' ? '–' : dso ? loc`${r.points} points` : money(r.value)}</td><td>${dso ? (r.end === 'bankrupt' ? '–' : money(r.value)) : loc`${r.mw.toFixed(1)} MW`}</td><td class="l">${END_WORD[r.end]} ${r.year}${r.end === 'finished' ? ` · ${place(r)}` : ''}</td><td class="l dim">${new Date(r.at).toLocaleDateString(LANG === 'sv' ? 'sv' : undefined)}</td></tr>`).join('');
    const medal = (on: boolean, kind: string, ic: string, label: string): string => `<button class="pickm${on ? ' on' : ''}" data-kind="${kind}" aria-pressed="${on}"><span class="medal">${icon(ic)}</span><b>${label}</b></button>`;
    root.innerHTML = loc`<div class="sheet"><button class="x" data-close aria-label="Close">${icon('x')}</button><h2>${icon('rivals')}High scores</h2>
      <div class="kinds">${medal(!dso, 'fsp', 'bolt', loc('Flexibility companies'))}${medal(dso, 'dso', 'lensLoading', loc('Grid companies'))}</div>
      <div class="note">${dso ? loc('The regulator\'s points at the end of each run: value created, bills, outages and the queue.') : loc('Company value at the end of each run you played yourself.')} ${stored ? loc('Kept in this browser.') : loc('This browser does not allow saving, so the list lasts until the page is closed.')}</div>
      <div class="slist">${list.length ? loc`<table class="scores"><tr><th></th><th class="l">Company</th><th class="l">Level</th><th>${dso ? loc('Points') : loc('Value')}</th><th>${dso ? loc('Value created') : loc('Portfolio')}</th><th class="l">Ending</th><th class="l">Played</th></tr>${rows}</table>` : loc`<div class="note">No finished runs yet. A run is listed when it reaches the end of ${END_YEAR}${dso ? '' : loc(', is taken over,')} or goes bankrupt.</div>`}</div></div>`;
  };
  root.addEventListener('pointerdown', (e) => { const t = e.target as HTMLElement; const k = t.closest<HTMLElement>('[data-kind]'); if (k) { dso = k.dataset.kind === 'dso'; paint(); return; } if (t === root || t.closest('[data-close]')) { isOpen = false; paint(); } });
  window.addEventListener('keydown', (e) => { if (e.key === 'Escape' && isOpen) { isOpen = false; paint(); } });
  return {
    /** Call with every snapshot: writes the run to the list once, when it ends. */
    record(s: Snapshot): void {
      now = s.role === 'dso'; if (done || !s.player.manual) return; const me = s.companies[0];
      if (s.grid) {
        const g = s.grid; if (!g.bankrupt && !s.finished) return; done = true; latest = Date.now(); const at = g.league.findIndex((r) => r.you);
        save(best([...load(), { name: g.name, value: g.bankrupt ? 0 : g.created, mw: 0, year: s.year, end: g.bankrupt ? 'bankrupt' : 'finished', rank: at + 1, of: g.league.length, at: latest, level: g.level, role: 'dso', points: g.league[at].total }]));
        if (isOpen) paint(); return;
      }
      const end: Score['end'] | undefined = me.bankrupt ? 'bankrupt' : s.ending?.kind;
      if (!end) return; done = true;
      const trading = s.companies.filter((c) => c.active).sort((a, b) => b.value - a.value);
      latest = Date.now();
      const value = end === 'bankrupt' ? 0 : end === 'sold' ? (s.ending?.price ?? me.value) : me.value;
      save(best([...load(), { name: me.name, value, mw: end === 'finished' ? me.mw : s.player.stats.peakMw, year: s.year, end, rank: Math.max(1, trading.findIndex((c) => c.id === 'player') + 1), of: Math.max(1, trading.length), at: latest, level }]));
      if (isOpen) paint();
    },
    reset(l: Difficulty = 'medium'): void { done = false; level = l; },
    /** Opens on the list of the kind of company being played. */
    open(): void { isOpen = true; dso = now; paint(); }, close(): void { isOpen = false; paint(); }, isOpen: () => isOpen,
  };
}
