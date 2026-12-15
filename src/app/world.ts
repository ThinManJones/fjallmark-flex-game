// Two menus that used to crowd the side panel: the rivals (league table and takeovers) and policy (reforms, lobbying, the fast reserve market).
import { END_YEAR, FAST_RESERVE_NEED_MW, START_YEAR } from '../sim/data.ts';
import { COMPANY_COLORS } from './mapview.ts';
import type { Snapshot, ToWorker } from './protocol.ts';
import { css, esc, icon, money } from './ui.ts';

interface Sheet { open(): void; close(): void; toggle(): void; isOpen(): boolean; update(s: Snapshot): void }

/** A centred sheet that redraws while open and confirms costly buttons with a second press. */
function sheet(id: string, render: (s: Snapshot, armed: string) => string, act: (key: string) => void): Sheet {
  const root = document.createElement('div'); root.id = id; root.className = 'modal'; document.body.appendChild(root);
  let isOpen = false; let armed = ''; let snap: Snapshot | undefined; let last = '';
  const paint = (): void => {
    root.classList.toggle('open', isOpen); if (!isOpen || !snap) return;
    const html = render(snap, armed); if (html === last) return; last = html;
    const top = root.querySelector('.sheet')?.scrollTop ?? 0; root.innerHTML = `<div class="sheet"><button class="x" data-close aria-label="Close">${icon('x')}</button>${html}</div>`; root.querySelector('.sheet')!.scrollTop = top;
  };
  root.addEventListener('pointerdown', (e) => {
    const t = e.target as HTMLElement;
    if (t === root || t.closest('[data-close]')) { api.close(); return; }
    const b = t.closest<HTMLButtonElement>('button[data-confirm]');
    if (b && !b.disabled) { const k = b.dataset.confirm!; if (armed === k) { armed = ''; act(k); } else armed = k; paint(); return; }
    if (armed) { armed = ''; paint(); }
  });
  window.addEventListener('keydown', (e) => { if (e.key === 'Escape' && isOpen) api.close(); });
  const api: Sheet = {
    open(): void { isOpen = true; last = ''; paint(); }, close(): void { isOpen = false; armed = ''; paint(); },
    toggle(): void { if (isOpen) api.close(); else api.open(); }, isOpen: () => isOpen,
    update(s: Snapshot): void { snap = s; if (isOpen) paint(); },
  };
  return api;
}

/** Companies in league order: trading ones by value, then the ones that are gone. */
export const ranked = (s: Snapshot) => [...s.companies].filter((c) => c.active || c.bankrupt || c.acquiredBy).sort((a, b) => Number(b.active) - Number(a.active) || b.value - a.value);

export function createRivals(send: (m: ToWorker) => void): Sheet {
  return sheet('rivals', (s, armed) => {
    const me = s.companies[0]; const canBuy = s.player.manual && !me.bankrupt && !s.ending; const list = ranked(s);
    const max = Math.max(1e6, ...list.filter((c) => c.active).map((c) => c.value));
    const cards = list.map((c, i) => {
      const gone = c.bankrupt || !!c.acquiredBy; const you = c.id === 'player'; const col = css(COMPANY_COLORS[c.id] ?? 0x999999);
      const poor = me.cash - c.takeoverPrice < -s.player.creditLimit; const isArmed = armed === c.id;
      const cashW = Math.max(0, c.cash) / max * 100; const assetW = Math.max(0, c.assetValue) / max * 100;
      const take = canBuy && !you && c.active ? `<div class="take"><small>${c.distressed ? 'Short of cash, so it is for sale at asset value.' : 'Healthy, so its owners want a hostile premium.'}</small>
        <button data-confirm="${c.id}" class="${isArmed ? 'risk' : ''}" ${poor ? 'disabled' : ''} title="You get its contracts, batteries and orders. Its cash or debt is counted in the price.">${poor ? `Take over · ${money(c.takeoverPrice)} (no credit)` : isArmed ? `Confirm takeover · ${money(c.takeoverPrice)}` : `Take over · ${money(c.takeoverPrice)}`}</button></div>` : '';
      return `<div class="rival${gone ? ' gone' : ''}${you ? ' you' : ''}"><span class="rank">${gone ? '–' : i + 1}</span><div class="rbody">
        <div class="rhead"><b><i class="dot" style="background:${col}"></i>${esc(c.name)}${you ? ' <small>(you)</small>' : ''}</b><span class="rval">${c.acquiredBy ? `bought by ${esc(c.acquiredBy)}` : c.bankrupt ? 'bankrupt' : money(c.value)}</span></div>
        ${gone ? '' : `<div class="vbar" title="Cash ${money(c.cash)} · contracts, batteries and orders ${money(c.assetValue)}"><i style="width:${cashW.toFixed(1)}%;background:${col}"></i><i class="as" style="width:${assetW.toFixed(1)}%;background:${col}"></i></div>
        <div class="rstats"><span><small>Cash</small><b class="${c.cash < 0 ? 'neg' : ''}">${money(c.cash)}</b></span><span><small>Portfolio</small><b>${c.mw.toFixed(1)} MW</b></span><span><small>Sites</small><b>${c.sites}</b></span><span><small>Batteries</small><b>${c.batteries}</b></span><span><small>Staff</small><b>${c.staff}</b></span><span><small>Income, 12 mo</small><b>${money(c.income12)}</b></span></div>${take}`}</div></div>`;
    }).join('');
    return `<h2>${icon('rivals')}Rivals</h2><div class="note">Ranked on company value: cash (solid) plus what the contracts, batteries and orders would fetch (lighter).</div>${cards}`;
  }, (target) => send({ type: 'act', action: { type: 'takeover', target } }));
}

export function createPolicy(send: (m: ToWorker) => void): Sheet {
  return sheet('policy', (s, armed) => {
    const p = s.player; const me = s.companies[0]; const canAct = p.manual && !me.bankrupt && !s.ending; const poor = me.cash - p.lobbyCost < -p.creditLimit;
    const span = END_YEAR + 1 - START_YEAR; const now = (s.hour / 8760) / span * 100; const at = (y: number) => ((y + 0.5 - START_YEAR) / span * 100).toFixed(1);
    const years = Array.from({ length: span }, (_, i) => START_YEAR + i);
    const reforms = s.reforms.map((r) => {
      const btn = (dir: 'faster' | 'slower', label: string) => { const id = `${r.id}:${dir}`; const on = armed === id; return `<button data-confirm="${id}" class="${on ? 'risk' : ''}" ${poor ? 'disabled' : ''} title="Moves the date by roughly half a year, give or take. Nobody can move it more than two years from the original plan.">${on ? `Confirm · ${money(p.lobbyCost)}` : label}</button>`; };
      return `<div class="reform${r.opened ? ' done' : ''}"><div class="rhead"><b>${esc(r.name)}</b><span>${r.opened ? `in force${r.openedAt ? ' since ' + r.openedAt : ''}` : `expected around ${r.expectedYear}`}</span></div>
        <div class="tl"><i class="past" style="width:${now.toFixed(1)}%"></i>${r.opened ? '' : `<u style="left:${at(r.expectedYear)}%"></u>`}<div class="ticks">${years.map((y) => `<span>${y % 2 === 0 ? "'" + String(y).slice(2) : ''}</span>`).join('')}</div></div>
        ${!r.opened && canAct ? `<div class="lobby">${btn('faster', 'Lobby for earlier')}${btn('slower', 'Lobby for later')}</div>` : ''}</div>`;
    }).join('');
    const sat = s.fastOpen ? Math.min(1, FAST_RESERVE_NEED_MW / Math.max(1, s.fastSupplyMw)) : 0; const scale = Math.max(FAST_RESERVE_NEED_MW * 1.5, s.fastSupplyMw * 1.1);
    const fast = s.fastOpen ? `<div class="supply"><i style="width:${(s.fastSupplyMw / scale * 100).toFixed(1)}%;background:${sat < 0.5 ? 'var(--red)' : sat < 1 ? 'var(--amber)' : 'var(--green)'}"></i><u style="left:${(FAST_RESERVE_NEED_MW / scale * 100).toFixed(1)}%"><span>need ${FAST_RESERVE_NEED_MW} MW</span></u></div>
      <div class="note">${s.fastSupplyMw.toFixed(0)} MW is offered. ${sat < 1 ? `Only ${(sat * 100).toFixed(0)}% of that is needed, so the price is falling.` : 'That is below the need, so the price holds.'} A megawatt earns about ${money(s.fastKrPerMwYear)} a year now.</div>`
      : `<div class="note">Opens to batteries and aggregated loads around ${s.reforms.find((r) => r.id === 'fast')?.expectedYear ?? ''}. Until then hydro plants provide it.</div>`;
    const open = s.reforms.some((r) => !r.opened);
    return `<h2>${icon('policy')}Policy and markets</h2><h3>Reforms</h3>${reforms}
      ${open ? `<div class="note">The ministry has not fixed the dates, and rivals lobby too.${canAct ? ` Your next attempt costs ${money(p.lobbyCost)}${poor ? ' (no credit)' : ''}, and each one costs more.` : ''}</div>` : ''}
      <h3>Fast frequency reserve</h3>${fast}`;
  }, (id) => { const [reform, direction] = id.split(':') as ['fast' | 'local' | 'conditional', 'faster' | 'slower']; send({ type: 'act', action: { type: 'lobby', reform, direction } }); });
}
