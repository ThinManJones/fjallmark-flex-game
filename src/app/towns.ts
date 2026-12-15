// Left-hand pane: every town in the region as a row to pick, with the few facts that decide where to go next.
import { TOWNS } from '../sim/data.ts';
import type { Snapshot } from './protocol.ts';
import { esc, gvLevel, gvWord, icon, pips } from './ui.ts';

type Sort = 'value' | 'free' | 'mine' | 'name';
const SORTS: [Sort, string, string][] = [['value', 'Value', 'Where helping the grid pays most'], ['free', 'Free', 'Most unsigned flexibility'], ['mine', 'Yours', 'Where you hold the most'], ['name', 'A–Z', 'By name']];

export function createTowns(el: HTMLElement, onPick: (id?: string) => void): { update(s: Snapshot, selected?: string): void } {
  let sort: Sort = 'value'; let last = ''; let snap: Snapshot | undefined; let sel: string | undefined;
  el.innerHTML = `<div class="pane-head"><h2>${icon('town')}Towns</h2><div class="seg" id="town-sort">${SORTS.map(([k, l, t]) => `<button data-sort="${k}" title="${t}">${l}</button>`).join('')}</div></div><div class="town-list" id="town-list"></div>`;
  const list = el.querySelector<HTMLElement>('#town-list')!;
  // pointerdown, not click: rows are redrawn while the game runs.
  el.addEventListener('pointerdown', (e) => {
    const t = e.target as HTMLElement; const s = t.closest<HTMLElement>('[data-sort]');
    if (s) { sort = s.dataset.sort as Sort; last = ''; if (snap) api.update(snap, sel); return; }
    const row = t.closest<HTMLElement>('[data-town]'); if (!row) return;
    onPick(row.dataset.town || undefined);
  });
  const api = {
    update(s: Snapshot, selected?: string): void {
      snap = s; sel = selected;
      const rows = s.towns.map((t) => {
        const spec = TOWNS.find((x) => x.id === t.id)!; const mine = t.mwByCompany.player ?? 0;
        const rival = Object.entries(t.mwByCompany).reduce((n, [k, v]) => n + (k === 'player' ? 0 : v), 0);
        const pend = Object.values(t.pendingMine).reduce((n, v) => n + v, 0);
        return { t, spec, mine, rival, pend };
      });
      rows.sort((a, b) => sort === 'name' ? a.spec.name.localeCompare(b.spec.name, 'sv') : sort === 'free' ? b.t.freeMw - a.t.freeMw : sort === 'mine' ? b.mine - a.mine || b.pend - a.pend || b.t.gridValue - a.t.gridValue : b.t.gridValue - a.t.gridValue);
      const maxMw = Math.max(1, ...rows.map((r) => r.mine + r.rival + r.t.freeMw));
      const html = `<button class="town-row home${selected ? '' : ' on'}" data-town="">${icon('company')}<span class="tn">Your company</span><small>overview</small></button>` + rows.map(({ t, spec, mine, rival, pend }) => {
        const lv = gvLevel(t.gridValue); const peak = Math.min(1.25, t.stress);
        const badge = t.activeNow ? `<em class="bd hot" title="Local flexibility is being called right now">called</em>` : t.marketOpen ? `<em class="bd mk" title="Local flexibility market open this winter">market</em>` : t.localAnnounced ? `<em class="bd mk" title="Tender announced for 1 November">tender</em>` : '';
        const w = (mw: number) => `${(100 * mw / maxMw).toFixed(1)}%`;
        return `<button class="town-row${selected === t.id ? ' on' : ''}" data-town="${t.id}">
          <span class="tn">${esc(spec.name)}<i class="zone">${spec.zone}</i></span>
          <span class="tv" title="Grid value: ${gvWord(t.gridValue)}. Peak loading last year ${(t.stress * 100).toFixed(0)}% of the transformer limit.">${pips(lv)}<span class="peak"><i class="${peak > 1 ? 'over' : peak > 0.85 ? 'warn' : ''}" style="width:${(peak / 1.25 * 100).toFixed(0)}%"></i><u></u></span></span>
          <span class="tshare" title="Yours ${mine.toFixed(1)} MW · rivals ${rival.toFixed(1)} MW · unsigned ${t.freeMw.toFixed(1)} MW"><i class="me" style="width:${w(mine)}"></i><i class="rv" style="width:${w(rival)}"></i><i class="fr" style="width:${w(t.freeMw)}"></i></span>
          <span class="tm"><span>${badge}${mine > 0.05 ? `<b>${mine.toFixed(1)} MW</b> yours` : 'none yours'}${pend ? ` · ${pend} pending` : ''}</span><span>${t.freeMw.toFixed(1)} free</span></span></button>`;
      }).join('');
      if (html !== last) { last = html; const top = list.scrollTop; list.innerHTML = html; list.scrollTop = top; }
      for (const b of el.querySelectorAll<HTMLElement>('[data-sort]')) b.classList.toggle('on', b.dataset.sort === sort);
    },
  };
  return api;
}
