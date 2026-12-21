// Research window: the tech tree, laid out by requirement depth with connector lines. Owns its own modal element and styles.
import { icon as uiIcon } from './ui.ts';
import './research.css';
import { RESEARCH_BONUS, START_YEAR } from '../sim/data.ts';
import type { Snapshot, ToWorker } from './protocol.ts';

type Item = Snapshot['research'][number];

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const money = (kr: number) => (Math.abs(kr) >= 1e6 ? `${(kr / 1e6).toFixed(1)} Mkr` : Math.abs(kr) < 500 ? '0 kr' : `${Math.round(kr / 1000)} kkr`);
const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const when = (h: number) => `${SHORT_MONTHS[Math.min(11, Math.floor((h % 8760) / 730))]} ${START_YEAR + Math.floor(h / 8760)}`;

type Project = NonNullable<Snapshot['player']['research']['active']>;
/** The projects the player is running, first started first. */
const running = (s: Snapshot): Project[] => [s.player.research?.active, s.player.research?.also].filter((p): p is Project => !!p);
/** Share done, 0 to 1, of a project. */
function progress(s: Snapshot, a: Project | undefined = running(s)[0]): number {
  if (!a) return 0;
  return Math.min(1, Math.max(0, (s.hour - a.startHour) / Math.max(1, a.readyHour - a.startHour)));
}
const nameOf = (s: Snapshot, id: string) => s.research.find((r) => r.id === id)?.name ?? id;

/** One line of HTML for the side panel. */
export function researchSummary(s: Snapshot): string {
  const now = running(s);
  if (now.length) return `Research: ${now.map((a) => `<b>${esc(nameOf(s, a.id))}</b> ${(progress(s, a) * 100).toFixed(0)}%, ready ${when(a.readyHour)}`).join('; ')}`;
  const n = (s.research ?? []).filter((r) => r.state === 'available').length;
  return n ? `No research under way. <b>${n}</b> ${n === 1 ? 'project is' : 'projects are'} available.` : 'No research under way.';
}

// Simple line icons, one per technology (24 x 24, stroke only).
const ICONS: Record<string, string> = {
  metering: '<circle cx="12" cy="13" r="8"/><path d="M12 13l4-4M7 17h10M12 5v2"/>',
  platform: '<rect x="3" y="4" width="18" height="12" rx="1.5"/><path d="M8 20h8M12 16v4M7 12l3-3 3 2 4-4"/>',
  baseline: '<path d="M3 17h18" stroke-dasharray="2.5 2.5"/><path d="M3 13c3 0 3-7 6-7s3 9 6 9 3-4 6-4"/><path d="M16 4l2 2 3.5-3.5"/>',
  forecasting: '<path d="M4 18c3-9 6-9 8-4s5 3 8-8"/><path d="M4 21h16M17 3v4M15 5h4"/>',
  fastPrequal: '<path d="M13 2L5 13h6l-1 9 8-12h-6z"/>',
  onboarding: '<rect x="4" y="9" width="10" height="10" rx="1.5"/><path d="M7 9V6a2 2 0 014 0v3M14 14h3a3 3 0 003-3V5M18 7l2-2 2 2"/>',
  trading: '<rect x="3" y="8" width="15" height="9" rx="1.5"/><path d="M18 11h3v3h-3M6 14l3-3 2 2 4-3"/>',
  autopilot: '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="2"/><path d="M12 4v6M5.2 15.5l5-2.5M18.8 15.5l-5-2.5"/>',
  optimizer: '<circle cx="5" cy="6" r="2"/><circle cx="5" cy="18" r="2"/><circle cx="19" cy="12" r="2.5"/><circle cx="12" cy="12" r="1.5"/><path d="M7 6.8l3.6 4M7 17.2l3.6-4M13.5 12h3"/>',
};
const icon = (id: string) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${ICONS[id] ?? '<circle cx="12" cy="12" r="8"/>'}</svg>`;

const CARD_W = 324, CARD_H = 168, GAP_X = 56, GAP_Y = 14;
const STATE_LABEL: Record<Item['state'], string> = { done: 'In use', standard: 'Standard for everyone', active: 'In progress', available: 'Available', needs: 'Locked', future: 'Not invented yet' };

function card(s: Snapshot, r: Item, x: number, y: number): string {
  const p = s.player; const me = s.companies[0]; const busy = running(s).length >= (p.researchSlots ?? 1); const mine = running(s).find((x) => x.id === r.id);
  const full = s.research.length ? r.cost : 0; const cut = (r.full ?? r.cost) > r.cost;
  let foot = '';
  if (r.state === 'done') foot = '<div class="foot ok">✓ Yours</div>';
  else if (r.state === 'standard') foot = `<div class="foot muted">Free for everyone since ${r.standardFrom}</div>`;
  else if (r.state === 'active' && mine) {
    const f = progress(s, mine); const active = mine;
    foot = `<div class="rbar"><i style="width:${(f * 100).toFixed(0)}%"></i></div><div class="foot"><span>${f < 0.35 ? 'Design' : f < 0.8 ? 'Development' : 'Roll-out'} · ${(f * 100).toFixed(0)}%</span><span>ready ${when(active.readyHour)}</span></div>`;
  } else if (r.state === 'future') foot = `<div class="foot muted"><span>Arrives ${r.availableFrom}</span><span>free from ${r.standardFrom}</span></div>`;
  else {
    const missing = r.requires.filter((id) => !(p.research?.done.includes(id) || s.research.find((x) => x.id === id)?.state === 'standard')).map((id) => nameOf(s, id));
    const why = me.bankrupt ? 'Bankrupt' : missing.length ? `Needs ${missing.join(' and ')}` : busy ? (running(s).length > 1 ? 'Both lab slots are busy' : 'Another project is running') : me.cash - full < -p.creditLimit ? 'No credit' : '';
    foot = `<div class="foot"><button data-research="${esc(r.id)}" ${why ? 'disabled' : ''} title="The price falls each year until ${r.standardFrom}, when it is free for everyone.">${why ? esc(why) : `Start · ${money(r.cost)}`}</button><span class="muted">${r.months} months · free from ${r.standardFrom}</span></div>`;
  }
  return `<div class="card ${r.state}" style="left:${x}px;top:${y}px;width:${CARD_W}px;height:${CARD_H}px">
    <div class="top"><span class="ico">${icon(r.id)}</span><div><h4>${esc(r.name)}</h4><span class="state">${r.early && r.state === 'available' ? '<span title="Open a year before it arrives, thanks to your research engineer">Early access</span>' : STATE_LABEL[r.state]}${cut && (r.state === 'available' || r.state === 'needs') ? ` · <b class="cut" title="Your research engineers: list price ${money(r.full ?? r.cost)}">−${Math.round((1 - r.cost / (r.full ?? r.cost)) * 100)}%</b>` : ''}</span></div><span class="year">${r.availableFrom}</span></div>
    <p class="effect" title="${esc(r.description)}">${esc(r.effect)}</p>${foot}</div>`;
}

function render(s: Snapshot): string {
  const items = s.research ?? []; const byId = new Map(items.map((r) => [r.id, r]));
  // Columns by depth in the requirement chain; rows ordered by where the parents sit, so lines cross as little as possible.
  const depth = new Map<string, number>();
  const d = (id: string): number => { if (!depth.has(id)) depth.set(id, Math.max(-1, ...(byId.get(id)?.requires ?? []).map(d)) + 1); return depth.get(id)!; };
  items.forEach((r) => d(r.id));
  const cols: Item[][] = []; for (const r of items) (cols[d(r.id)] ??= []).push(r);
  const pos = new Map<string, { x: number; y: number }>();
  const tall = Math.max(...cols.map((c) => c.length)); const H = tall * CARD_H + (tall - 1) * GAP_Y; const W = cols.length * CARD_W + (cols.length - 1) * GAP_X;
  cols.forEach((col, ci) => {
    const mid = (r: Item) => (r.requires.length ? r.requires.reduce((n, id) => n + (pos.get(id)?.y ?? 0), 0) / r.requires.length : 0);
    col.sort((a, b) => mid(a) - mid(b) || a.availableFrom - b.availableFrom);
    const h = col.length * CARD_H + (col.length - 1) * GAP_Y; const y0 = (H - h) / 2;
    col.forEach((r, i) => pos.set(r.id, { x: ci * (CARD_W + GAP_X), y: y0 + i * (CARD_H + GAP_Y) }));
  });
  const have = (id: string) => { const st = byId.get(id)?.state; return st === 'done' || st === 'standard'; };
  let links = '';
  for (const r of items) for (const id of r.requires) {
    const a = pos.get(id), b = pos.get(r.id); if (!a || !b) continue;
    const x1 = a.x + CARD_W, y1 = a.y + CARD_H / 2, x2 = b.x, y2 = b.y + CARD_H / 2, mx = (x1 + x2) / 2;
    links += `<path class="${have(id) ? 'on' : ''}" d="M${x1} ${y1} C${mx} ${y1} ${mx} ${y2} ${x2} ${y2}"/><circle class="${have(id) ? 'on' : ''}" cx="${x2}" cy="${y2}" r="3.5"/>`;
  }
  const cards = items.map((r) => card(s, r, pos.get(r.id)!.x, pos.get(r.id)!.y)).join('');
  const count = (st: Item['state']) => items.filter((r) => r.state === st).length;
  const now = running(s);
  const head = now.length ? now.map((a) => { const f = progress(s, a); return `<span class="ico big">${icon(a.id)}</span><div class="now"><span class="muted">Under way</span><b>${esc(nameOf(s, a.id))}</b></div><div class="rbar"><i style="width:${(f * 100).toFixed(0)}%"></i></div><span class="muted">${(f * 100).toFixed(0)}% · ready ${when(a.readyHour)}</span>`; }).join('<span class="gap"></span>')
      + (now.length < (s.player.researchSlots ?? 1) ? `<div class="now"><span class="muted">Second lab slot</span><b>Free</b></div>` : '')
    : `<div class="now"><span class="muted">Under way</span><b>Nothing${count('available') ? `, ${count('available')} ready to start` : ''}</b></div>`;
  return `<div class="sheet"><button class="x" data-close aria-label="Close">${uiIcon('x', 'hico')}</button><h2>${uiIcon('research', 'hico')}Research and tools</h2>
    <div class="head${now.length > 1 ? ' two' : ''}">${head}<span class="spacer"></span><span class="tally"><b>${count('done')}</b> yours</span><span class="tally"><b>${count('standard')}</b> standard</span><span class="tally"><b>${count('future')}</b> to come</span></div>
    <div class="tree" style="width:${W}px;height:${H}px"><svg width="${W}" height="${H}">${links}</svg>${cards}</div>
    ${s.player.techLeader ? `<div class="note leader"><b>Technology leader since ${s.player.techLeader}.</b> You hold every technology: the innovation agency paid a grant of ${(RESEARCH_BONUS.grant / 1e6).toFixed(1)} Mkr and your market income is ${Math.round(RESEARCH_BONUS.market * 100)}% higher.</div>` : `<div class="note leader todo"><b>Technology leader.</b> Hold every technology on this page and the innovation agency pays a grant of ${(RESEARCH_BONUS.grant / 1e6).toFixed(1)} Mkr, and your market income rises ${Math.round(RESEARCH_BONUS.market * 100)}% for the rest of the run.</div>`}
    <div class="note">One project at a time, paid when it starts. A research engineer runs two at once and starts each technology a year before it arrives. Every technology gets cheaper each year and becomes free for everyone five years after it arrives, so being early costs more and buys you the years in between.</div></div>`;
}

export function createResearch(send: (m: ToWorker) => void): { open(): void; close(): void; toggle(): void; isOpen(): boolean; update(s: Snapshot): void } {
  const el = document.createElement('div'); el.id = 'research'; document.body.appendChild(el);
  let open = false; let snap: Snapshot | undefined;
  const paint = (): void => {
    el.className = open ? 'open' : ''; if (!open || !snap) return;
    const top = el.querySelector('.sheet')?.scrollTop ?? 0;
    el.innerHTML = render(snap);
    const sheet = el.querySelector('.sheet'); if (sheet) sheet.scrollTop = top;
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
