// Research window: the tech tree on a 2012 to 2026 timeline. Owns its own modal element and styles.
import './research.css';
import { END_YEAR, START_YEAR } from '../sim/data.ts';
import type { Snapshot, ToWorker } from './protocol.ts';

type Item = Snapshot['research'][number];

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const money = (kr: number) => (Math.abs(kr) >= 1e6 ? `${(kr / 1e6).toFixed(1)} Mkr` : `${Math.round(kr / 1000)} kkr`);
const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const when = (h: number) => `${SHORT_MONTHS[Math.min(11, Math.floor((h % 8760) / 730))]} ${START_YEAR + Math.floor(h / 8760)}`;
const SPAN = 3; // columns (years) a card covers
const YEARS = END_YEAR - START_YEAR + 1;

/** Share done, 0 to 1, of the project the player is running. */
function progress(s: Snapshot): number {
  const a = s.player.research?.active; if (!a) return 0;
  return Math.min(1, Math.max(0, (s.hour - a.startHour) / Math.max(1, a.readyHour - a.startHour)));
}
const nameOf = (s: Snapshot, id: string) => s.research.find((r) => r.id === id)?.name ?? id;

/** One line of HTML for the side panel. */
export function researchSummary(s: Snapshot): string {
  const a = s.player.research?.active;
  if (a) return `Research: <b>${esc(nameOf(s, a.id))}</b> ${(progress(s) * 100).toFixed(0)}%, ready ${when(a.readyHour)}`;
  const n = (s.research ?? []).filter((r) => r.state === 'available').length;
  return n ? `No research under way. <b>${n}</b> ${n === 1 ? 'project is' : 'projects are'} available.` : 'No research under way.';
}

function card(s: Snapshot, r: Item, col: number, row: number): string {
  const p = s.player; const me = s.companies[0]; const active = p.research?.active;
  const needs = r.requires.map((id) => { const d = p.research?.done.includes(id) || s.research.find((x) => x.id === id)?.state === 'standard'; return `<span class="chip ${d ? 'ok' : 'need'}">needs ${esc(nameOf(s, id))}${d ? ' ✓' : ''}</span>`; }).join('');
  const std = `<span class="chip" title="From this year the technology is standard: everyone has it, free of charge. Its price falls every year until then.">standard from ${r.standardFrom}</span>`;
  let state = '', body = '';
  if (r.state === 'done') state = 'In use';
  else if (r.state === 'standard') state = 'Standard for everyone';
  else if (r.state === 'active' && active) {
    const f = progress(s); state = 'In progress';
    body = `<div class="rbar"><i style="width:${(f * 100).toFixed(0)}%"></i></div><div class="pm"><span>${f < 0.35 ? 'Design' : f < 0.8 ? 'Development' : 'Roll-out'} · ${(f * 100).toFixed(0)}%</span><span>ready ${when(active.readyHour)}</span></div>`;
  } else if (r.state === 'future') { state = `Not invented yet · from ${r.availableFrom}`; body = `<div class="meta">${needs}${std}</div>`; }
  else {
    state = r.state === 'needs' ? 'Needs another project first' : 'Available';
    const why = me.bankrupt ? 'bankrupt' : r.state === 'needs' ? 'requirement missing' : active ? 'another project is running' : me.cash - r.cost < -p.creditLimit ? 'no credit' : '';
    body = `<div class="meta">${needs}${std}</div><button data-research="${esc(r.id)}" ${why ? 'disabled' : ''} title="The price falls each year until ${r.standardFrom}, when it is free for everyone.">${why || `Start · ${money(r.cost)} · ${r.months} months`}</button>`;
  }
  const c0 = Math.min(Math.max(0, col), YEARS - SPAN);
  return `<div class="card ${r.state}" style="grid-column:${c0 + 1} / span ${SPAN};grid-row:${row + 2}"><span class="state">${state}</span><h4>${esc(r.name)}</h4><p>${esc(r.description)}</p><p class="effect">${esc(r.effect)}</p>${body}</div>`;
}

function render(s: Snapshot): string {
  const items = [...(s.research ?? [])].sort((a, b) => a.availableFrom - b.availableFrom || a.name.localeCompare(b.name));
  // Greedy rows: a card goes in the first row whose previous card has ended.
  const rowEnd: number[] = []; let cards = '';
  for (const r of items) {
    const col = Math.min(Math.max(0, r.availableFrom - START_YEAR), YEARS - SPAN);
    let row = rowEnd.findIndex((e) => e <= col); if (row < 0) { row = rowEnd.length; rowEnd.push(0); }
    rowEnd[row] = col + SPAN; cards += card(s, r, col, row);
  }
  const year = Math.min(s.year, END_YEAR);
  const years = Array.from({ length: YEARS }, (_, i) => START_YEAR + i).map((y, i) => `<div class="yr ${y === year ? 'now' : y < year ? 'past' : ''}" style="grid-column:${i + 1}">${y}</div>`).join('');
  const nowX = (Math.min(s.hour, YEARS * 8760) / 8760) * 76;
  const a = s.player.research?.active; const f = progress(s);
  const head = a ? `<span>Under way: <b>${esc(nameOf(s, a.id))}</b></span><div class="rbar"><i style="width:${(f * 100).toFixed(0)}%"></i></div><span class="muted">${(f * 100).toFixed(0)}% · ready ${when(a.readyHour)}</span>`
    : `<span class="muted">No research under way.</span>`;
  return `<div class="sheet"><button class="close" data-close>Close</button><h2>Research and tools</h2>
    <div class="head">${head}</div>
    <div class="timeline"><div class="grid">${years}<div class="nowline" style="left:${nowX.toFixed(0)}px"></div>${cards}</div></div>
    <div class="note">One project at a time, paid when it starts. Each technology gets cheaper every year and becomes standard for everyone, free of charge, in the year shown. Being early costs more and buys you the years in between.</div></div>`;
}

export function createResearch(send: (m: ToWorker) => void): { open(): void; close(): void; toggle(): void; isOpen(): boolean; update(s: Snapshot): void } {
  const el = document.createElement('div'); el.id = 'research'; document.body.appendChild(el);
  let open = false; let snap: Snapshot | undefined;
  const paint = (): void => {
    el.className = open ? 'open' : ''; if (!open || !snap) return;
    const sheet = el.querySelector('.sheet'); const tl = el.querySelector('.timeline');
    const top = sheet?.scrollTop ?? 0; const left = tl?.scrollLeft ?? -1;
    el.innerHTML = render(snap);
    const sheet2 = el.querySelector('.sheet'); const tl2 = el.querySelector('.timeline');
    if (sheet2) sheet2.scrollTop = top;
    // First paint: bring the current year into view. Afterwards keep where the player scrolled.
    if (tl2) tl2.scrollLeft = left >= 0 ? left : Math.max(0, (Math.min(snap.year, END_YEAR) - START_YEAR - 2) * 76);
  };
  // pointerdown, not click: the window is redrawn several times a second and a click can lose its button halfway.
  el.addEventListener('pointerdown', (e) => {
    const t = e.target as HTMLElement;
    if (t === el || t.closest('[data-close]')) { open = false; paint(); return; }
    const b = t.closest<HTMLButtonElement>('button[data-research]'); if (!b || b.disabled) return;
    send({ type: 'act', action: { type: 'research', id: b.dataset.research! } });
  });
  return {
    open: () => { open = true; paint(); },
    close: () => { open = false; paint(); },
    toggle: () => { open = !open; paint(); },
    isOpen: () => open,
    update: (s) => { snap = s; if (open) paint(); },
  };
}
