// Research window: the tech tree, laid out by requirement depth with connector lines. Owns its own modal element and styles.
import { loc, an, upper } from '../i18n/i18n.ts';
import { icon as uiIcon, memberTitle } from './ui.ts';
import './research.css';
import { END_YEAR, LAB_LEAD, LAB_ROWS, RESEARCH_BONUS, ROLES, START_YEAR, labLeader, tooLate, type Level, type ResearchId } from '../sim/data.ts';
import { FORCE, FORCE_RULES } from '../sim/dsoForce.ts';
import { portrait } from './portrait.ts';
import { GRID_ROOM, NO_ROOM, type GridTech } from '../sim/dsoResearch.ts';
import type { Snapshot, ToWorker } from './protocol.ts';

type Item = Snapshot['research'][number];

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const money = (kr: number) => (Math.abs(kr) >= 1e6 ? loc`${(kr / 1e6).toFixed(1)} Mkr` : Math.abs(kr) < 500 ? loc('0 kr') : loc`${Math.round(kr / 1000)} kkr`);
const SHORT_MONTHS = [loc('Jan'), loc('Feb'), loc('Mar'), loc('Apr'), loc('May'), loc('Jun'), loc('Jul'), loc('Aug'), loc('Sep'), loc('Oct'), loc('Nov'), loc('Dec')];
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
  if (now.length) return loc`Research: ${now.map((a) => loc`<b>${esc(nameOf(s, a.id))}</b> ${(progress(s, a) * 100).toFixed(0)}%, ready ${when(a.readyHour)}`).join('; ')}`;
  const n = (s.research ?? []).filter((r) => r.state === 'available').length;
  return n ? loc`No research under way. <b>${n}</b> ${n === 1 ? 'project is' : 'projects are'} available.` : loc('No research under way.');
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
  twoWay: '<path d="M8 20V5M4.500 8.500L8 5l3.500 3.500M16 4v15M12.500 15.500L16 19l3.500-3.500"/>',
  cloud: '<path d="M7 15.500a3.500 3.500 0 01.5-7 5 5 0 019.500 1.500 2.800 2.800 0 010 5.500"/><path d="M12 12v8M9 17l3 3 3-3"/>',
  autopilot: '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="2"/><path d="M12 4v6M5.2 15.5l5-2.5M18.8 15.5l-5-2.5"/>',
  v2g: '<path d="M4 15v-3l2-5h9l2 5v3zM4 12h13"/><circle cx="7" cy="15.500" r="1.500"/><circle cx="14" cy="15.500" r="1.500"/><path d="M20.500 20V6M18.500 8l2-2.500 2 2.500M9 20h8"/>',
  gridForming: '<rect x="3" y="7" width="16" height="10" rx="1.500"/><path d="M19 10.500h2v3h-2M6 12c1.200-3 2.800-3 4 0s2.800 3 4 0"/>',
  agent: '<circle cx="12" cy="12" r="3"/><circle cx="5" cy="6" r="1.700"/><circle cx="19" cy="6" r="1.700"/><circle cx="5" cy="18" r="1.700"/><circle cx="19" cy="18" r="1.700"/><path d="M6.300 7.100l3.300 2.900M17.700 7.100l-3.300 2.900M6.300 16.900l3.300-2.900M17.700 16.900l-3.300-2.900"/>',
  islands: '<path d="M3 19c2-1.500 4-1.500 6 0s4 1.500 6 0 4-1.500 6 0M6 15V9l6-4 6 4v6"/><path d="M12.500 8.500l-2 3.500h3l-2 3.500"/>',
  renewal: '<path d="M8 21V4M4 7h8M5 11h6"/><path d="M15 9.500a4 4 0 013.500 6M20 17.500l-1.500-2-2.300 1M14 16.500a4 4 0 010-6"/>',
  hubs: '<circle cx="12" cy="12" r="2.500"/><path d="M12 9.500V6M12 14.500V18M9.500 12H6M14.500 12H18"/><rect x="10" y="2.500" width="4" height="3.500"/><rect x="10" y="18" width="4" height="3.500"/><rect x="2.500" y="10" width="3.500" height="4"/><rect x="18" y="10" width="3.500" height="4"/>',
  switches: '<path d="M3 17h5M16 17h5M8 17l7-8"/><circle cx="8" cy="17" r="1.6"/><circle cx="16" cy="17" r="1.6"/><path d="M15 4a6 6 0 016 6M15 7a3 3 0 013 3"/>',
  sensors: '<rect x="4" y="9" width="16" height="11" rx="1.5"/><path d="M8 9V5M12 9V5M16 9V5M7 15h2.5l1.5-3 2 5 1.500-2H17"/>',
  model: '<path d="M12 3l8 4.500v9L12 21l-8-4.500v-9zM4 7.500l8 4.500 8-4.500M12 12v9"/>',
  selfheal: '<path d="M20 12a8 8 0 01-14 5.300M4 12a8 8 0 0114-5.300"/><path d="M18 3v4h-4M6 21v-4h4"/><path d="M12.500 8.500l-2.500 4h4l-2.500 3.500"/>',
  rating: '<path d="M4 17a8 8 0 1116 0M12 17l4-6M6.500 13l1.500.7M12 9v1.700"/><path d="M4 20h16"/>',
  map: '<path d="M3 6l6-2 6 2 6-2v14l-6 2-6-2-6 2zM9 4v14M15 6v14"/>',
  drones: '<circle cx="5.500" cy="7" r="2.500"/><circle cx="18.500" cy="7" r="2.500"/><path d="M5.500 7l4 4M18.500 7l-4 4"/><rect x="9" y="10" width="6" height="5" rx="1.500"/><path d="M12 15v2M10 20l2-3 2 3"/>',
  forecast: '<path d="M7 15a3.500 3.500 0 01.5-7 5 5 0 019.500 1.500A3 3 0 0117 15z"/><path d="M5 20l4-2 3 1.500 3-2.500 4 1"/>',
  control: '<path d="M6 4v16M12 4v16M18 4v16"/><circle cx="6" cy="14" r="2.200" fill="#0f1716"/><circle cx="12" cy="8" r="2.200" fill="#0f1716"/><circle cx="18" cy="16" r="2.200" fill="#0f1716"/>',
  optimizer: '<circle cx="5" cy="6" r="2"/><circle cx="5" cy="18" r="2"/><circle cx="19" cy="12" r="2.5"/><circle cx="12" cy="12" r="1.5"/><path d="M7 6.8l3.6 4M7 17.2l3.6-4M13.5 12h3"/>',
};
export const icon = (id: string) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${ICONS[id] ?? '<circle cx="12" cy="12" r="8"/>'}</svg>`;

/** Air in both trees: more of it when the window is tall enough. BAND is the row's own margin around its cards, GAP the space from card to card, card what each card gains. */
const air = (): { gap: number; band: number; card: number } => (innerHeight >= 800 ? { gap: 34, band: 11, card: 14 } : { gap: 24, band: 7, card: 0 });
type Spot = { col: number; row: number };

/** Lays cards out by requirement depth, or where `at` puts them, and draws the lines between them. */
function tree<T extends { id: string; requires: string[]; availableFrom: number; state: string }>(items: T[], card: (r: T, x: number, y: number) => string, size: { w: number; h: number; gap: number; left?: number; at?: (r: T) => Spot }, rows: (y: number, first: T) => string = () => ''): string {
  const GAP_Y = air().gap; const CARD_W = size.w, CARD_H = size.h, GAP_X = size.gap, LEFT = size.left ?? 0;
  const byId = new Map(items.map((r) => [r.id, r]));
  // Columns by depth in the requirement chain; rows ordered by where the parents sit, so lines cross as little as possible.
  const depth = new Map<string, number>();
  const d = (id: string): number => { if (!depth.has(id)) depth.set(id, Math.max(-1, ...(byId.get(id)?.requires ?? []).map(d)) + 1); return depth.get(id)!; };
  items.forEach((r) => d(r.id));
  const cols: T[][] = []; for (const r of items) (cols[size.at ? size.at(r).col : d(r.id)] ??= []).push(r);
  const pos = new Map<string, { x: number; y: number }>();
  const tall = Math.max(...cols.map((c) => c.length)); const H = tall * CARD_H + (tall - 1) * GAP_Y; const W = LEFT + cols.length * CARD_W + (cols.length - 1) * GAP_X;
  cols.forEach((col, ci) => {
    const mid = (r: T) => (r.requires.length ? r.requires.reduce((n, id) => n + (pos.get(id)?.y ?? 0), 0) / r.requires.length : 0);
    col.sort((a, b) => (size.at ? size.at(a).row - size.at(b).row : mid(a) - mid(b) || a.availableFrom - b.availableFrom));
    const h = col.length * CARD_H + (col.length - 1) * GAP_Y; const y0 = (H - h) / 2;
    col.forEach((r, i) => pos.set(r.id, { x: LEFT + ci * (CARD_W + GAP_X), y: y0 + i * (CARD_H + GAP_Y) }));
  });
  const have = (id: string) => { const st = byId.get(id)?.state; return st === 'done' || st === 'standard'; };
  let links = '';
  for (const r of items) for (const id of r.requires) {
    const a = pos.get(id), b = pos.get(r.id); if (!a || !b) continue;
    const on = have(id) ? 'on' : '';
    if (a.x === b.x) { const x = a.x + CARD_W / 2, y = b.y > a.y ? b.y : b.y + CARD_H; links += `<path class="${on}" d="M${x} ${b.y > a.y ? a.y + CARD_H : a.y} V${y}"/><circle class="${on}" cx="${x}" cy="${y}" r="3.5"/>`; continue; }
    const x1 = a.x + CARD_W, y1 = a.y + CARD_H / 2, x2 = b.x, y2 = b.y + CARD_H / 2, mx = (x1 + x2) / 2;
    links += `<path class="${on}" d="M${x1} ${y1} C${mx} ${y1} ${mx} ${y2} ${x2} ${y2}"/><circle class="${on}" cx="${x2}" cy="${y2}" r="3.5"/>`;
  }
  const cards = items.map((r) => card(r, pos.get(r.id)!.x, pos.get(r.id)!.y)).join('');
  return `<div class="tree" style="width:${W}px;height:${H}px">${LEFT ? cols[0].map((r) => rows(pos.get(r.id)!.y, r)).join('') : ''}<svg width="${W}" height="${H}">${links}</svg>${cards}</div>`;
}

/** The grid company's twelve projects: no free lunch later, so each is simply started, under way or in use. */
type GridItem = NonNullable<Snapshot['grid']>['research']['items'][number];
const GRID_CARD_H = 162, LEADER_W = 124, WIRE = 16, COLUMNS = 4;
/** Four cards across, as wide as the window lets them be: the sheet has 36 px of margin on each side. */
const across = (): { w: number; gap: number } => { const gap = innerWidth >= 1500 ? 30 : 16; return { gap, w: Math.min(300, Math.floor((innerWidth * 0.98 - 78 - LEADER_W - WIRE - (COLUMNS - 1) * gap) / COLUMNS)) }; };
/** How much faster someone on the task force gets a project in their row done. */
export const leadShare = (pips: number): string => `${Math.round((1 - FORCE_RULES.leadMonths[pips - 1]) * 100)}%`;
/** The start of a row: the person who leads it, or the empty desk that would. */
interface Desk { person?: { name: string; title: string; faster: string }; role: string; icon: string; tip: string; /** Everything in the row is in use, so there is nobody left to look for. */ finished?: boolean; hire: string; off: boolean }
function plaque(d: Desk, y: number, h: number): string {
  const m = d.person;
  const inside = d.finished && !m ? loc`<small>Row complete</small><span class="ico full">✓</span>`
    : m ? loc`<small>Leads this row</small>${portrait(m.name)}<b>${esc(m.name)} <u aria-hidden="true">›</u></b><span>${m.title}</span><em>${m.faster} faster</em>`
    : loc`<small>Nobody leads it</small><span class="ico">${uiIcon(d.icon, 'hico')}</span><b>${d.role}</b><button data-people ${d.off ? 'disabled' : ''}>${d.hire}</button>`;
  return `<div class="rowband${m ? ' led' : ''}" style="top:${y - air().band}px;height:${h + 2 * air().band}px"></div>
    <div class="leader${m ? ' led' : ''}" data-people style="top:${y}px;width:${LEADER_W}px;height:${h}px" title="${esc(d.tip)}">${inside}</div><i class="wire${m ? ' led' : ''}" style="left:${LEADER_W}px;top:${y + h / 2 - 1}px"></i>`;
}
function leaderPlaque(s: Snapshot, y: number, first: string): string {
  const g = s.grid!; const d = g.force.list.find((x) => FORCE[x.role].row === first)!; const m = d.member; const role = FORCE[d.role];
  return plaque({ ...(m ? { person: { name: m.name, title: role.label, faster: leadShare(m.pips) } } : {}), role: role.label, icon: role.icon, hire: loc('Hire'), off: g.bankrupt,
    tip: m ? loc`${m.name} leads every project in this row: ${leadShare(m.pips)} faster, and beside what consultants do` : loc`A ${role.label.toLowerCase()} on your task force would lead this row ${leadShare(1)} to ${leadShare(3)} faster. Until then consultants do it, one project at a time` }, y, GRID_CARD_H + air().card);
}
function gridCard(s: Snapshot, r: GridItem, x: number, y: number, armed: string): string {
  const lab = r.run; const price = loc`${Math.round(r.cost / 1e6)} Mkr`; const terms = loc`${price} · ${r.months} months`;
  const share = lab ? Math.min(1, (s.hour - lab.startHour) / (lab.readyHour - lab.startHour)) : 0;
  const foot = r.state === 'done' ? loc('<div class="foot ok">✓ In use</div>')
    : r.state === 'active' ? loc`<div class="rbar"><i style="width:${(share * 100).toFixed(0)}%"></i></div><div class="foot"><span>${r.run?.led && r.lead ? loc`Led by ${esc(r.lead.split(' ')[0])}` : loc('With consultants')}</span><span>ready ${when(lab!.readyHour)}</span></div>`
    : r.block === NO_ROOM ? loc('<div class="foot muted"><span>Every place is taken</span></div>')
    : r.state === 'future' ? loc`<div class="foot muted"><span>Can start in ${r.availableFrom}</span><span>${terms}</span></div>`
    : r.state === 'needs' ? loc`<div class="foot muted"><span>After the one before it</span><span>${terms}</span></div>`
    : `<div class="foot"><button class="go${armed === r.id ? ' risk' : ''}" data-research="${r.id}" ${r.block ? 'disabled' : ''}>${armed === r.id ? loc`${price}? Press again` : loc`Start · ${price}`}</button><em>${r.block ? esc(r.block) : loc`${r.months} months`}</em></div>`;
  const out = r.block === NO_ROOM; const label = out ? loc('Left out') : { done: loc('In use'), active: loc('In progress'), available: loc('Available'), needs: loc('Locked'), future: loc('Not invented yet') }[r.state];
  return `<div class="card ${out ? 'needs' : r.state}" style="left:${x}px;top:${y}px;width:${across().w}px;height:${GRID_CARD_H + air().card}px">
    <div class="top"><span class="ico">${icon(r.id)}</span><div><h4>${esc(r.name)}</h4><span class="state">${label}</span></div></div>
    <p class="effect" title="${esc(r.description)}">${esc(r.effect)}</p>${foot}</div>`;
}
function renderGrid(s: Snapshot, armed: string): string {
  const { items, runs } = s.grid!.research; const n = items.filter((r) => r.state === 'available' && !r.block).length; const used = items.filter((r) => r.state === 'done').length; const taken = used + runs.length;
  const one = (r: GridItem): string => loc`<span class="ico big">${icon(r.id)}</span><div class="now"><span class="muted">ready ${when(r.run!.readyHour)}</span><b>${esc(r.name)}</b></div>`;
  const head = runs.length ? items.filter((r) => r.run).map(one).join('<span class="gap"></span>')
    : loc`<span class="ico big">${uiIcon('research', 'hico')}</span><div class="now"><span class="muted">Under way</span><b>Nothing${n ? loc`, ${n} ready to start` : ''}</b></div>`;
  return loc`<div class="sheet grid"><button class="x" data-close aria-label="Close">${uiIcon('x', 'hico')}</button>
    <div class="head"><h2>${uiIcon('research', 'hico')}Research</h2>${head}<span class="spacer"></span><span class="places" title="Your control room and your people can run ${GRID_ROOM} of the ${items.length} projects. What you start stays, so choose what suits the way you run the grid"><span class="muted">Places taken</span><span class="dots">${items.slice(0, Math.max(GRID_ROOM, taken)).map((_, i) => `<i class="${i < used ? 'on' : i < taken ? 'half' : ''}"></i>`).join('')}</span><b>${taken} of ${Math.max(GRID_ROOM, taken)}</b></span></div>
    ${tree(items, (r, x, y) => gridCard(s, r, x, y, armed), { ...across(), h: GRID_CARD_H + air().card, left: LEADER_W + WIRE }, (y, first) => leaderPlaque(s, y, first.id))}
    <div class="note">There is room for ${GRID_ROOM} of the ${items.length}, and what you start stays. Rows nobody leads are done by consultants, who take one project at a time.</div></div>`;
}

/** The flexibility company's twelve technologies, in three rows that a specialist each can lead. */
const LAB_CARD_H = 180;
const labFaster = (l: Level): string => `${Math.round((1 - LAB_LEAD[l]) * 100)}%`;
/** Beginning a sentence with a or an. */
const some = (what: string): string => upper(an(what.toLowerCase()));
function labPlaque(s: Snapshot, y: number, id: string): string {
  const row = LAB_ROWS.find((r) => r.techs.includes(id as ResearchId))!; const role = ROLES[row.role]; const p = s.player; const m = labLeader(p.team, row.role);
  const name = row.name.toLowerCase(); const finished = row.techs.every((t) => ['done', 'standard'].includes(s.research.find((r) => r.id === t)?.state ?? ''));
  return plaque({ finished, ...(m ? { person: { name: m.name ?? memberTitle(m), title: m.name ? memberTitle(m) : '', faster: labFaster(m.level) } } : {}), role: role.label, icon: role.icon, off: s.companies[0].bankrupt || !p.manual || !!s.ending,
    hire: p.candidates.some((c) => c.role === row.role) ? loc('Hire') : loc('Find one'),
    tip: finished && !m ? loc`All ${name} projects are in use` : m ? loc`The ${name} projects take ${labFaster(m.level)} less time while ${m.name ?? loc('this person')} is on your team` : loc`${some(role.label)} on your team would also lead this row: ${labFaster('junior')} less time for a junior, ${labFaster('senior')} for a senior` }, y, LAB_CARD_H + air().card);
}
function labCard(s: Snapshot, r: Item, x: number, y: number, armed: string): string {
  const p = s.player; const me = s.companies[0]; const now = running(s); const mine = now.find((a) => a.id === r.id); const price = money(r.cost);
  const missing = r.requires.filter((id) => !['done', 'standard'].includes(s.research.find((q) => q.id === id)?.state ?? '')).map((id) => nameOf(s, id));
  const why = me.bankrupt ? loc('Bankrupt') : now.length >= (p.researchSlots ?? 1) ? (now.length > 1 ? loc('Lab is full') : loc('Lab is busy')) : tooLate(s.hour, r.months) ? loc('Too late to finish') : me.cash - r.cost < -p.creditLimit ? loc('No credit') : '';
  const boss = labLeader(p.team, LAB_ROWS.find((q) => q.techs.includes(r.id))!.role)?.name;
  const kept = r.standardFrom > END_YEAR; const free = kept ? '' : loc`free ${r.standardFrom}`; let foot = '';
  if (r.state === 'done') foot = loc('<div class="foot ok">✓ Yours</div>');
  else if (r.state === 'standard') foot = loc`<div class="foot muted">Free for everyone since ${r.standardFrom}</div>`;
  else if (r.state === 'active' && mine) foot = loc`<div class="rbar"><i style="width:${(progress(s, mine) * 100).toFixed(0)}%"></i></div><div class="foot"><span>${boss ? loc`Led by ${esc(boss.split(' ')[0])}` : loc('By your founders')}</span><span>ready ${when(mine.readyHour)}</span></div>`;
  else if (r.state === 'future') foot = loc`<div class="foot muted"><span>Arrives ${r.availableFrom}</span><span>${price}${free ? ` · ${free}` : ''}</span></div>`;
  else if (r.state === 'needs') foot = loc`<div class="foot muted"><span>After ${esc(missing.join(loc(' and ')).toLowerCase())}</span><span>${price}</span></div>`;
  else foot = loc`<div class="foot"><button class="go${armed === r.id ? ' risk' : ''}" data-research="${esc(r.id)}" ${why ? 'disabled' : ''} title="${kept ? loc('The price falls each year') : loc`The price falls each year until ${r.standardFrom}, when it is free for everyone`}">${armed === r.id ? loc`${price}? Press again` : loc`Start · ${price}`}</button><em>${why || (free ? loc`${r.months} mo · ${free}` : loc`${r.months} months`)}</em></div>`;
  const label = { done: loc('In use'), standard: loc('Standard for everyone'), active: loc('In progress'), available: r.early ? loc('Early access') : loc('Available'), needs: loc('Locked'), future: loc('Not invented yet') }[r.state];
  const n = r.rivals?.length ?? 0;
  return `<div class="card ${r.state}" style="left:${x}px;top:${y}px;width:${across().w}px;height:${LAB_CARD_H + air().card}px">
    <div class="top"><span class="ico">${icon(r.id)}</span><div><h4>${esc(r.name)}</h4><span class="state">${label}${n ? loc` · <b class="riv" title="${esc(r.rivals!.join(', '))}">${n} ${n === 1 ? 'rival has' : 'rivals have'} it</b>` : ''}</span></div></div>
    <p class="effect" title="${esc(r.description)}">${esc(r.effect)}</p>${r.fact ? loc`<p class="fact">${esc(r.fact)}</p>` : ''}${foot}</div>`;
}
/** Who runs the lab: the research engineer, or the empty desk with a way to fill it. */
function labHead(s: Snapshot): string {
  const p = s.player; const m = labLeader(p.team, 'researcher'); const cut = Math.round((1 - p.researchFactor) * 100);
  if (m) return loc`<div class="boss led" data-people title="${esc(loc`${ROLES.researcher.label}s cut the price and the months of every project`)}">${m.name ? portrait(m.name) : ''}<div class="now"><span class="muted">Runs the lab</span><b>${esc(m.name ?? memberTitle(m))} <u aria-hidden="true">›</u></b></div><em>Two at once, a year early,<br>${cut}% cheaper and faster</em></div>`;
  const off = s.companies[0].bankrupt || !p.manual || !!s.ending;
  return loc`<div class="boss" data-people title="A research engineer runs two projects at once, starts each technology a year before it arrives, and cuts prices and months"><span class="ico">${uiIcon(ROLES.researcher.icon, 'hico')}</span><div class="now"><span class="muted">Nobody runs the lab</span><b>${ROLES.researcher.label}</b></div><button data-people ${off ? 'disabled' : ''}>${p.candidates.some((c) => c.role === 'researcher') ? loc('Hire') : loc('Find one')}</button></div>`;
}
function render(s: Snapshot, armed: string): string {
  const items = s.research ?? []; const now = running(s); const slots = s.player.researchSlots ?? 1;
  const have = items.filter((r) => r.state === 'done' || r.state === 'standard').length; const ready = items.filter((r) => r.state === 'available').length;
  const grant = loc`${(RESEARCH_BONUS.grant / 1e6).toFixed(1)} Mkr`; const more = loc`${Math.round(RESEARCH_BONUS.market * 100)}% more from the markets`;
  const under = loc`<div class="now"><span class="muted">Under way${slots > 1 ? loc` · ${now.length} of ${slots}` : ''}</span><b>${now.length ? now.map((a) => esc(nameOf(s, a.id))).join(', ') : loc`Nothing${ready ? loc`, ${ready} ready to start` : ''}`}</b></div>`;
  const prize = s.player.techLeader ? loc`<div class="prize won"><span class="muted">Technology leader since ${s.player.techLeader}</span><b>${more}</b></div>`
    : loc`<div class="prize" title="Hold ${RESEARCH_BONUS.hold} of the ${items.length}, developed or free, and the innovation agency names you technology leader"><span class="muted">Technology leader · ${have} of ${RESEARCH_BONUS.hold}</span><span class="dots">${items.slice(0, RESEARCH_BONUS.hold).map((_, i) => `<i class="${i < have ? 'on' : ''}"></i>`).join('')}</span><b>${grant} grant, ${more}</b></div>`;
  const spot = (r: Item): Spot => { const row = LAB_ROWS.findIndex((q) => q.techs.includes(r.id)); return { col: LAB_ROWS[row].techs.indexOf(r.id), row }; };
  return loc`<div class="sheet grid lab"><button class="x" data-close aria-label="Close">${uiIcon('x', 'hico')}</button>
    <div class="head"><h2>${uiIcon('research', 'hico')}Research</h2>${have < items.length || labLeader(s.player.team, 'researcher') ? `${labHead(s)}<span class="gap"></span>` : ''}${under}<span class="spacer"></span>${prize}</div>
    ${tree(items, (r, x, y) => labCard(s, r, x, y, armed), { ...across(), h: LAB_CARD_H + air().card, left: LEADER_W + WIRE, at: spot }, (y, first) => labPlaque(s, y, first.id))}</div>`;
}

export function createResearch(send: (m: ToWorker) => void, /** Opens the page where people are hired: the team, or the grid company's task force. */ openPeople: () => void = () => undefined): { open(): void; close(): void; toggle(): void; isOpen(): boolean; update(s: Snapshot): void } {
  const el = document.createElement('div'); el.id = 'research'; document.body.appendChild(el);
  let open = false; let snap: Snapshot | undefined; let armed = ''; let armTimer = 0; let last = '';
  const arm = (id: string): void => { armed = id; clearTimeout(armTimer); if (id) armTimer = window.setTimeout(() => { armed = ''; paint(); }, 6000); };
  const paint = (): void => {
    el.className = open ? 'open' : ''; if (!open) { armed = ''; last = ''; } if (!open || !snap) return;
    const html = snap.role === 'dso' && snap.grid ? renderGrid(snap, armed) : render(snap, armed); if (html === last) return; last = html;
    const top = el.querySelector('.sheet')?.scrollTop ?? 0;
    el.innerHTML = html;
    const sheet = el.querySelector('.sheet'); if (sheet) sheet.scrollTop = top;
  };
  // pointerdown, not click: the window is redrawn several times a second and a click can lose its button halfway.
  el.addEventListener('pointerdown', (e) => {
    const t = e.target as HTMLElement;
    if (t === el || t.closest('[data-close]')) { open = false; paint(); return; }
    if (t.closest('[data-people]')) { if (!t.closest('button:disabled')) openPeople(); return; }
    const b = t.closest<HTMLButtonElement>('button[data-research]'); if (!b || b.disabled) { if (armed) { arm(''); paint(); } return; }
    const id = b.dataset.research!; if (armed !== id) { arm(id); paint(); return; }
    arm(''); send(snap?.role === 'dso' ? { type: 'dso', action: { type: 'research', id: id as GridTech } } : { type: 'act', action: { type: 'research', id: id as ResearchId } }); paint();
  });
  return {
    open: () => { open = true; paint(); },
    close: () => { open = false; paint(); },
    toggle: () => { open = !open; paint(); },
    isOpen: () => open,
    update: (s) => { snap = s; if (open) paint(); },
  };
}
