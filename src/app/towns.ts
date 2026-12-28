// Left-hand pane: every town in the region as a row to pick, with the few facts that decide where to go next.
import { loc } from '../i18n/i18n.ts';
import { TOWNS } from '../sim/data.ts';
import type { Snapshot } from './protocol.ts';
import { esc, gvLevel, gvWord, icon, MEDAL_ICONS, medalSvg, pips } from './ui.ts';

type Sort = 'value' | 'free' | 'mine' | 'name';
const SORTS: [Sort, string, string][] = [['value', loc('Value'), loc('Where helping the grid pays most')], ['free', loc('Free'), loc('Most unsigned flexibility')], ['mine', loc('Yours'), loc('Where you hold the most')], ['name', 'A–Z', loc('By name')]];

export function createTowns(el: HTMLElement, onPick: (id?: string) => void): { update(s: Snapshot, selected?: string): void } {
  let sort: Sort = 'value'; let last = ''; let snap: Snapshot | undefined; let sel: string | undefined;
  // David: the list is rarely needed and costs map room on small screens, so it folds to a thin rail and back. The choice is kept.
  const FOLD_KEY = 'fjallmark.townlist.hidden';
  const fold = (hide: boolean): void => {
    try { localStorage.setItem(FOLD_KEY, hide ? '1' : '0'); } catch { /* storage blocked: remembered for this page only */ }
    document.getElementById('app')?.classList.toggle('towns-hidden', hide);
    window.dispatchEvent(new Event('resize')); // the map canvas follows its box only on resize
  };
  const CHEV = (d: string) => `<svg class="chev" viewBox="0 0 10 16" aria-hidden="true"><path d="${d}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
  el.innerHTML = loc`<button class="tl-rail" data-fold="0" title="Show the town list">${CHEV('M3 2l5 6-5 6')}${icon('town')}<span>Towns</span></button><div class="pane-head"><h2>${icon('town')}Towns<button class="tl-fold" data-fold="1" title="Hide the town list for more map">${CHEV('M7 2L2 8l5 6')}</button></h2><div class="sortm" id="town-sort"><span class="cap" id="sort-cap"></span>${SORTS.map(([k, l, t]) => loc`<button class="medal sm" data-sort="${k}" title="${l}: ${t}" aria-label="Sort: ${l}">${medalSvg(MEDAL_ICONS[k])}</button>`).join('')}</div></div><div class="town-list" id="town-list"></div>`;
  const list = el.querySelector<HTMLElement>('#town-list')!;
  try { document.getElementById('app')?.classList.toggle('towns-hidden', localStorage.getItem(FOLD_KEY) === '1'); } catch { /* storage blocked: the list stays open */ }
  // pointerdown, not click: rows are redrawn while the game runs.
  el.addEventListener('pointerdown', (e) => {
    const t = e.target as HTMLElement; const f = t.closest<HTMLElement>('[data-fold]'); if (f) { fold(f.dataset.fold === '1'); return; }
    const s = t.closest<HTMLElement>('[data-sort]');
    if (s) { sort = s.dataset.sort as Sort; last = ''; if (snap) api.update(snap, sel); return; }
    const row = t.closest<HTMLElement>('[data-town]'); if (!row) return;
    onPick(row.dataset.town === sel ? undefined : row.dataset.town);
  });
  const api = {
    update(s: Snapshot, selected?: string): void {
      snap = s; sel = selected;
      const rows = s.towns.map((t) => {
        const spec = TOWNS.find((x) => x.id === t.id)!; const mine = t.mwByCompany.player ?? 0;
        const rival = Object.entries(t.mwByCompany).reduce((n, [k, v]) => n + (k === 'player' ? 0 : v), 0);
        const pend = Object.entries(t.pendingMine).reduce((n, [a, v]) => n + (a === 'battery' ? (v > 0 ? 1 : 0) : v), 0); // a battery order counts once, whatever its modules
        return { t, spec, mine, rival, pend };
      });
      rows.sort((a, b) => sort === 'name' ? a.spec.name.localeCompare(b.spec.name, 'sv') : sort === 'free' ? b.t.freeMw - a.t.freeMw : sort === 'mine' ? b.mine - a.mine || b.pend - a.pend || b.t.gridValue - a.t.gridValue : b.t.gridValue - a.t.gridValue);
      const maxMw = Math.max(1, ...rows.map((r) => r.mine + r.rival + r.t.freeMw));
      const html = rows.map(({ t, spec, mine, rival, pend }) => {
        const lv = gvLevel(t.gridValue); const peak = Math.min(1.25, t.stress);
        const badge = t.activeNow ? loc`<em class="bd hot" title="Local flexibility is being called right now">called</em>` : t.marketOpen ? loc`<em class="bd mk" title="Local flexibility market open this winter">market</em>` : t.localAnnounced ? loc`<em class="bd mk" title="Tender announced for 1 November">tender</em>` : '';
        const w = (mw: number) => `${(100 * mw / maxMw).toFixed(1)}%`;
        return loc`<button class="town-row${selected === t.id ? ' on' : ''}" data-town="${t.id}">
          <span class="tn">${esc(spec.name)}<i class="zone">${spec.zone}</i></span>
          <span class="tv" title="Grid value: ${gvWord(t.gridValue)}. Peak loading last year ${(t.stress * 100).toFixed(0)}% of the transformer limit.">${pips(lv)}<span class="peak"><i class="${peak > 1 ? 'over' : peak > 0.85 ? 'warn' : ''}" style="width:${(peak / 1.25 * 100).toFixed(0)}%"></i><u></u></span></span>
          <span class="tshare" title="Yours ${mine.toFixed(1)} MW · rivals ${rival.toFixed(1)} MW · unsigned ${t.freeMw.toFixed(1)} MW"><i class="me" style="width:${w(mine)}"></i><i class="rv" style="width:${w(rival)}"></i><i class="fr" style="width:${w(t.freeMw)}"></i></span>
          <span class="tm"><span>${badge}${mine > 0.05 ? loc`<b>${mine.toFixed(1)} MW</b> yours` : loc('none yours')}${pend ? loc` · ${pend} pending` : ''}</span><span>${t.freeMw.toFixed(1)} free</span></span></button>`;
      }).join('');
      if (html !== last || list.dataset.h) { delete list.dataset.h; last = html; const top = list.scrollTop; list.innerHTML = html; list.scrollTop = top; }
      for (const b of el.querySelectorAll<HTMLElement>('[data-sort]')) b.classList.toggle('on', b.dataset.sort === sort);
      const cap = el.querySelector<HTMLElement>('#sort-cap'); const lab = SORTS.find(([k]) => k === sort); if (cap && lab) cap.textContent = ({ value: loc('By value'), free: loc('Most free'), mine: loc('Yours first'), name: loc('A to Z') } as Record<string, string>)[lab[0]] ?? lab[1];
    },
  };
  return api;
}
