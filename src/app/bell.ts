// Dispatches: the news of the region, kept behind a bell in the top bar. A badge counts what arrived since it was last opened.
import { loc } from '../i18n/i18n.ts';
import { esc, icon, when } from './ui.ts';

interface Item { date: string; kind: string; text: string; own?: boolean }
type Filter = 'all' | 'company' | 'market' | 'grid' | 'world';
const FILTERS: [Filter, string, string][] = [['all', loc('All news'), 'bell'], ['company', loc('Your company'), 'company'], ['market', loc('Markets'), 'markets'], ['grid', loc('Grid'), 'bolt'], ['world', loc('The region'), 'policy']];
const GROUP: Record<string, Filter> = { company: 'company', loss: 'company', ops: 'company', market: 'market', grid: 'grid', world: 'world' };
const KIND_ICON: Record<string, string> = { company: 'company', loss: 'who', ops: 'gear', market: 'markets', grid: 'bolt', world: 'policy' };

export function createBell(btn: HTMLElement, drawer: HTMLElement): { add(events: Item[]): void; clear(): void; close(): void; isOpen(): boolean } {
  const items: Item[] = []; let open = false; let unread = 0; let filter: Filter = 'all'; let seen = 0;
  const badge = btn.querySelector<HTMLElement>('em')!;
  const paint = (): void => {
    badge.textContent = unread ? (unread > 9 ? '9+' : String(unread)) : ''; btn.classList.toggle('on', open); drawer.className = open ? 'open' : '';
    if (!open) return;
    const shown = items.filter((i) => filter === 'all' || GROUP[i.kind] === filter);
    drawer.innerHTML = loc`<div class="bell-head"><h2>${icon('bell')}Dispatches</h2><button class="x" data-close aria-label="Close">${icon('x')}</button></div>
      <div class="bell-f">${FILTERS.map(([k, l, i]) => `<button data-f="${k}" class="medal${k === filter ? ' on' : ''}" title="${l}" aria-label="${l}">${icon(i)}</button>`).join('')}<b>${FILTERS.find(([k]) => k === filter)![1]}</b></div>
      <ol>${shown.length ? shown.map((i, n) => `<li class="${i.kind}${filter === 'all' && n < seen ? ' new' : ''}"><span class="ki">${icon(KIND_ICON[i.kind] ?? 'bell')}</span><div><time>${when(i.date)}</time>${esc(i.text)}</div></li>`).join('') : loc('<li class="none">Nothing here yet.</li>')}</ol>`;
  };
  btn.addEventListener('click', (e) => { e.stopPropagation(); open = !open; if (open) { seen = unread; unread = 0; } paint(); });
  drawer.addEventListener('pointerdown', (e) => {
    e.stopPropagation(); const t = e.target as HTMLElement;
    if (t.closest('[data-close]')) { open = false; paint(); return; }
    const f = t.closest<HTMLElement>('[data-f]'); if (f) { filter = f.dataset.f as Filter; const top = 0; paint(); drawer.querySelector('ol')!.scrollTop = top; }
  });
  window.addEventListener('pointerdown', (e) => { if (open && !(e.target as HTMLElement).closest('#bell-btn')) { open = false; paint(); } });
  window.addEventListener('keydown', (e) => { if (e.key === 'Escape' && open) { open = false; paint(); } });
  return {
    add(events: Item[]): void {
      if (!events.length) return;
      for (const e of events) { items.unshift(e); if (e.own || (e.kind !== 'world' && e.kind !== 'grid')) unread++; }
      if (items.length > 150) items.length = 150;
      if (open) { seen += events.length; unread = 0; const ol = drawer.querySelector('ol'); const top = ol?.scrollTop ?? 0; paint(); const now = drawer.querySelector('ol'); if (now) now.scrollTop = top; } else paint();
    },
    clear(): void { items.length = 0; unread = 0; seen = 0; paint(); },
    close(): void { if (open) { open = false; paint(); } },
    isOpen: () => open,
  };
}
