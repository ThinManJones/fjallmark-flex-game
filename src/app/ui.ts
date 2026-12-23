// Small helpers shared by the page modules: element lookup, escaping, money and the line-icon set.
export const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
export const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
export const money = (kr: number) => (Math.abs(kr) >= 1e6 ? loc`${(kr / 1e6).toFixed(1)} Mkr` : Math.abs(kr) < 500 ? loc('0 kr') : loc`${Math.round(kr / 1000)} kkr`);
export const css = (c: number) => '#' + c.toString(16).padStart(6, '0');

/** Line icons (24 x 24, stroke only), in the same style as the research tree. */
export const ICONS: Record<string, string> = {
  soundOn: '<path d="M4 10v4h3l5 4V6l-5 4z"/><path d="M15.500 9a4 4 0 010 6M18 6.500a8 8 0 010 11"/>',
  soundOff: '<path d="M4 10v4h3l5 4V6l-5 4z"/><path d="M16 9.500l5 5M21 9.500l-5 5"/>',
  guide: '<path d="M4 5a2 2 0 012-2h13v16H6a2 2 0 00-2 2z"/><path d="M4 21V5M9 8h6M9 12h4"/>',
  brand: '<path d="M13 2L5 13h6l-1 9 8-12h-6z"/>',
  coin: '<circle cx="12" cy="12" r="8.5"/><path d="M9 9.5h6M9 9.5v5.5M9 12.3h4.5"/>',
  assets: '<path d="M3 20V10l5 3V10l5 3V5h4v15z"/><path d="M3 20h18"/>',
  markets: '<path d="M4 20V4M4 20h16"/><path d="M7 15l4-4 3 2 5-6"/><path d="M16 7h3v3"/>',
  research: '<path d="M9 3h6M10 3v6l-5 9a2 2 0 002 3h10a2 2 0 002-3l-5-9V3"/><path d="M7.5 15h9"/>',
  finance: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 10h18M7 15h4"/>',
  who: '<circle cx="12" cy="8" r="3.5"/><path d="M5 20c1-4 4-6 7-6s6 2 7 6"/>',
  globe: '<circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17M12 3.5c3 2.6 3.8 5.4 3.8 8.5s-.8 5.9-3.8 8.5c-3-2.6-3.8-5.4-3.8-8.5S9 6.1 12 3.5z"/>',
  restart: '<path d="M4 12a8 8 0 108-8H7"/><path d="M10 1L7 4l3 3"/>',
  bell: '<path d="M6 16V11a6 6 0 0112 0v5l2 2H4z"/><path d="M10 20a2 2 0 004 0"/>',
  gear: '<path d="M10.15 5.04 L10.38 2.54 L13.62 2.54 L13.85 5.04 L15.61 5.77 L17.54 4.16 L19.84 6.46 L18.23 8.39 L18.96 10.15 L21.46 10.38 L21.46 13.62 L18.96 13.85 L18.23 15.61 L19.84 17.54 L17.54 19.84 L15.61 18.23 L13.85 18.96 L13.62 21.46 L10.38 21.46 L10.15 18.96 L8.39 18.23 L6.46 19.84 L4.16 17.54 L5.77 15.61 L5.04 13.85 L2.54 13.62 L2.54 10.38 L5.04 10.15 L5.77 8.39 L4.16 6.46 L6.46 4.16 L8.39 5.77Z" stroke-linejoin="round"/><circle cx="12" cy="12" r="3"/>',
  rivals: '<path d="M7 4h10v4a5 5 0 01-10 0z"/><path d="M7 5H4v1a3 3 0 003 3M17 5h3v1a3 3 0 01-3 3M12 13v4M8 20h8M9 17h6"/>',
  policy: '<path d="M3 9l9-5 9 5z"/><path d="M5 9v8M9.5 9v8M14.5 9v8M19 9v8M3 20h18M4 17h16"/>',
  company: '<path d="M4 21V6l8-3v18M12 9h8v12M3 21h18"/><path d="M7 8v0M7 12v0M7 16v0M16 13v0M16 17v0"/>',
  town: '<path d="M3 21V11l5-4 5 4v10M13 21V8l4-3 4 3v13M2 21h20"/><path d="M7 21v-4h2v4"/>',
  team: '<circle cx="9" cy="8" r="3"/><path d="M3 20c.6-3.6 3-5.5 6-5.5s5.4 1.9 6 5.5"/><circle cx="17" cy="9" r="2.3"/><path d="M16.5 14.200c2.5.300 4 1.9 4.5 4.8"/>',
  pipeline: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7v5l3.5 2"/>',
  lensLoading: '<path d="M4 16a8 8 0 0116 0"/><path d="M12 16l4-6"/><path d="M3 20h18"/>',
  lensPrice: '<path d="M3 12V4h8l10 10-8 8z"/><circle cx="8" cy="9" r="1.5"/>',
  lensPotential: '<circle cx="12" cy="12" r="2.5"/><circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="9.5" stroke-dasharray="2 3"/>',
  lensValue: '<path d="M12 21s-7-5.5-7-11a7 7 0 0114 0c0 5.5-7 11-7 11z"/><path d="M12 7v6M9.5 9h4a1.5 1.5 0 010 3h-3"/>',
  lensContracts: '<path d="M5 21V4M5 5h11l-2 3.5 2 3.500H5"/>',
  server: '<rect x="4" y="4" width="16" height="6.5" rx="1.5"/><rect x="4" y="13.5" width="16" height="6.5" rx="1.5"/><path d="M7.5 7.200h.1M7.5 16.800h.1M12 7.200h5M12 16.800h5"/>',
  drop: '<path d="M12 3c3.6 4.6 6 7.9 6 11a6 6 0 0 1-12 0c0-3.1 2.4-6.4 6-11z"/><path d="M8.2 15.2c1.3.9 2.5.9 3.8 0s2.5-.9 3.8 0"/>',
  temp: '<path d="M10 14V5a2 2 0 014 0v9a4 4 0 11-4 0z"/><path d="M12 11v5"/>',
  wind: '<path d="M3 9h10a3 3 0 10-3-3M3 14h15a3 3 0 11-3 3M3 19h6"/>',
  bolt: '<path d="M13 2L5 13h6l-1 9 8-12h-6z"/>',
  gavel: '<path d="M13 4l6 6M10 7l6 6M8.5 8.500l6 6M12 12l-8 8M14 21h7"/>',
  x: '<path d="M6 6l12 12M18 6L6 18"/>',
  wrench: '<path d="M14.7 6.3a1 1 0 000 1.4l1.6 1.6a1 1 0 001.4 0l3.770-3.770a6 6 0 01-7.940 7.940l-6.910 6.910a2.120 2.120 0 01-3-3l6.910-6.910a6 6 0 017.940-7.940z"/>',
  handshake: '<path d="M2 8l4-2 5 2-3 3.500a1.5 1.5 0 002.200 2L12 12"/><path d="M22 8l-4-2-4 1.500-2.500 2.500"/><path d="M12 12l4.500 4.500a1.4 1.4 0 01-2 2L13 17M14.500 18.500a1.4 1.4 0 01-2 2L10 18M2 8v7l3 1 4.500 4a1.4 1.4 0 002-2M22 8v7l-3.500 1.5"/>',
  chart: '<path d="M4 20V4M4 20h16"/><path d="M8 16v-4M12 16V8M16 16v-6"/><path d="M7 8l4-3 4 2 4-3"/>',
  briefcase: '<rect x="3" y="7" width="18" height="13" rx="2"/><path d="M9 7V5a2 2 0 012-2h2a2 2 0 012 2v2M3 12.500h18M11 12v2h2v-2"/>',
  news: '<path d="M4 5h13v14a1 1 0 001 1H6a2 2 0 01-2-2z"/><path d="M17 9h3v9a1.500 1.500 0 01-3 0M7 9h7M7 12.500h7M7 16h4"/>',
  clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7v5l3.5 2"/>',
  industry: '<path d="M3 20V10l5 3V10l5 3V5h4v15z"/><path d="M3 20h18"/>',
  freezer: '<path d="M12 3v18M4.2 7.500l15.6 9M19.8 7.500l-15.6 9"/><path d="M9.5 4.500L12 7l2.5-2.500M9.5 19.500L12 17l2.5 2.5"/>',
  genset: '<rect x="3" y="8" width="14" height="10" rx="1.500"/><path d="M6 18v2M14 18v2M17 11h2a1.500 1.500 0 001.500-1.500V5M7 8V5.500h4V8"/><path d="M10.500 10.500L8.500 13h3l-2 2.500"/>',
  heatpump: '<rect x="3" y="6" width="18" height="12" rx="2"/><circle cx="9" cy="12" r="3.2"/><path d="M15.5 10h2.500M15.5 14h2.5"/>',
  ev: '<path d="M4 16v-4l2-5h9l3 5h1a1 1 0 011 1v3h-2M4 16h2M10 16h5"/><circle cx="8" cy="16.5" r="1.8"/><circle cx="17" cy="16.5" r="1.8"/>',
  battery: '<rect x="3" y="7" width="16" height="10" rx="2"/><path d="M21 10.500v3M10 9.500L8 12h3l-2 2.5"/>',
};
export const icon = (k: string, cls = 'ico') => `<svg class="${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[k] ?? ''}</svg>`;
/** A round gold-rimmed medallion holding a line icon: the game's way to pick between options (never text tabs). */
const MONTHS = [loc('January'), loc('February'), loc('March'), loc('April'), loc('May'), loc('June'), loc('July'), loc('August'), loc('September'), loc('October'), loc('November'), loc('December')];
/** '2021-06' as 'June 2021'. */
export const when = (d: string): string => { const m = /^(\d{4})-(\d\d)$/.exec(d); return m ? `${MONTHS[Number(m[2]) - 1]} ${m[1]}` : d; };
export const medalSvg = (inner: string) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${inner}</svg>`;
const gem = (x: number, y: number) => `<path d="M${x} ${y - 5}l3.6 5-3.6 5-3.6-5z" fill="currentColor" fill-opacity=".35"/>`;
/** Icons for the medallion pickers: difficulty as one to three gems, the two maps, and the town list's sort orders. */
export const MEDAL_ICONS: Record<string, string> = {
  easy: gem(12, 12), medium: gem(7.8, 12) + gem(16.2, 12), hard: gem(5.6, 14.5) + gem(12, 9.5) + gem(18.4, 14.5),
  std: '<path d="M2.5 19l6.5-11 4 6 3-4 5.5 9z"/><path d="M7.4 10.6l1.6 1.4 1.4-1.6"/>',
  rnd: '<rect x="4" y="4" width="16" height="16" rx="3.5"/><circle cx="8.5" cy="8.5" r="1.1" fill="currentColor"/><circle cx="12" cy="12" r="1.1" fill="currentColor"/><circle cx="15.5" cy="15.5" r="1.1" fill="currentColor"/>',
  value: '<circle cx="12" cy="12" r="8"/><path d="M12 7v10M9.5 9.5c0-1.2 1.1-2 2.5-2s2.5.8 2.5 2-1.1 1.7-2.5 2.2-2.5 1-2.5 2.3 1.1 2 2.5 2 2.5-.8 2.5-2"/>',
  free: '<rect x="4" y="4" width="16" height="16" rx="2" stroke-dasharray="3 2.4"/><path d="M12 8.5v7M8.5 12h7"/>',
  mine: '<path d="M6.5 21V3.5"/><path d="M6.5 4.5h11l-2.6 4 2.6 4h-11" fill="currentColor" fill-opacity=".3"/>',
  name: '<path d="M4 17l3.2-9 3.2 9M5.2 14h4"/><path d="M14 9h5.5L14 17h5.5"/>',
};
/** Four pips for a 0 to 3 level, such as grid value. */
export const pips = (level: number, n = 4) => `<span class="pips lv${level}">${Array.from({ length: n }, (_, i) => `<i class="${i <= level ? 'on' : ''}"></i>`).join('')}</span>`;
export const gvLevel = (v: number) => (v < 0.4 ? 0 : v < 0.9 ? 1 : v < 1.5 ? 2 : 3);
export const gvWord = (v: number) => [loc('low'), loc('medium'), loc('high'), loc('very high')][gvLevel(v)];

import { loc } from '../i18n/i18n.ts';
import { LAB_LEAD, LAB_ROWS, ROLES, SALES, TOWNS, TRAITS, type Level, type Role } from '../sim/data.ts';
/** The kind of customer a sales person knows best, in words. */
const KNACK_LABEL: Record<string, string> = { industry: loc('industrial sites'), freezer: loc('cold stores'), genset: loc('backup generators'), heatpump: loc('housing co-ops'), ev: loc('charging depots') };
/** A team role as a round badge: its own icon and its own colour, so neither carries the meaning alone. */
export const roleBadge = (role: Role | 'all' | 'founder', cls = '') => `<span class="rb r-${role} ${cls}" title="${role === 'all' ? loc('All-rounder') : role === 'founder' ? loc('Founder') : ROLES[role].label}">${icon(role === 'all' || role === 'founder' ? 'who' : ROLES[role].icon)}</span>`;
/** What a specialist adds, in plain numbers. */
export function brings(m: { role?: Role; level?: Level; ops: number; signs: number; market: number; fees: number; research?: number; close?: number; knack?: string; reads?: boolean; won?: number }): string[] {
  const out: string[] = [];
  if (m.ops) out.push(loc`Runs as much portfolio as ${m.ops} all-rounders`);
  if (m.role === 'sales') {
    const exp = Math.min(SALES.learnMax, (m.won ?? 0) * SALES.learn);
    out.push(loc`Closes +${Math.round(((m.close ?? 0) + exp) * 100)}% on their visits${exp ? loc` (${Math.round(exp * 100)} from experience)` : ''}`);
    if (m.knack) out.push(loc`Best with ${KNACK_LABEL[m.knack] ?? m.knack}: +${Math.round(SALES.knack * 100)}% more there`);
    if (m.reads) out.push(loc('Reads what a customer cares about before you meet them'));
    out.push(loc`${m.signs} visits a month${m.won ? loc`, ${m.won} signed so far` : ''}`);
  } else if (m.signs) out.push(loc`Makes ${m.signs} customer ${m.signs === 1 ? 'visit' : 'visits'} a month`);
  if (m.market) out.push(loc`+${Math.round(m.market * 100)}% income from reserves, local markets and trading`);
  if (m.fees) out.push(loc`−${Math.round(m.fees * 100)}% on signing fees and lobbying`);
  if (m.research) out.push(loc`Research projects cost ${Math.round(m.research * 100)}% less and finish ${Math.round(m.research * 100)}% sooner`);
  const row = LAB_ROWS.find((r) => r.role === m.role); if (row && m.level) out.push(loc`Leads ${row.name.toLowerCase()} research: ${Math.round((1 - LAB_LEAD[m.level]) * 100)}% less time`);
  return out;
}
export const memberTitle = (m: { role: Role; level: string }) => `${m.level === 'senior' ? loc('Senior') : loc('Junior')} ${ROLES[m.role].label.toLowerCase()}`;
export const traitChip = (t: keyof typeof TRAITS) => (t === 'steady' ? '' : `<i class="trait t-${t}" title="${TRAITS[t].blurb}">${TRAITS[t].label}</i>`);

/** A chance as a short bar with quarter ticks, never a number (the number is only for screen readers). */
export const oddsBar = (p: number, cls = ''): string => loc`<span class="obar ${cls}" role="img" aria-label="${Math.round(p * 100)}% chance"><i style="width:${Math.round(Math.max(0, Math.min(1, p)) * 100)}%"></i></span>`;

/** Battery modules (0.25 MW each) as megawatts, e.g. 6 → "1.5 MW". */
export const mwOf = (modules: number): string => loc`${Number((modules * 0.25).toFixed(2))} MW`;
export const townName = (id: string): string => TOWNS.find((t) => t.id === id)?.name ?? id;
