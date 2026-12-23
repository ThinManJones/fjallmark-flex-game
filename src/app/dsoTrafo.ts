// A town's transformer, for the grid company: how old it is, how long its limit lasts against the load that is wanted, and the
// four things to do about it (refurbish it, or a new one in three sizes). Opened from a town's transformer card.
import { loc, show } from '../i18n/i18n.ts';
import { END_YEAR, TOWNS } from '../sim/data.ts';
import { TRAFO } from '../sim/dsoData.ts';
import type { DsoTownView, TrafoOffer } from '../sim/dso.ts';
import type { Snapshot } from './protocol.ts';
import { chev } from './townview.ts';
import { esc, icon, money, oddsBar } from './ui.ts';
import './dsoTrafo.css';

const name = (id: string): string => TOWNS.find((t) => t.id === id)?.name ?? id;
const mw = (x: number): string => loc`${x.toFixed(0)} MW`;
const WORD = { sound: loc('in good shape'), ageing: loc('getting old'), worn: loc('worn out') } as const;
/** One line for the pane's button: when it was built, and its condition once that matters. */
export const trafoLine = (t: DsoTownView): string => loc`Built ${t.trafo.built}${t.trafo.refurbished && t.trafo.condition !== 'worn' ? loc(', refurbished') : t.trafo.condition === 'sound' ? '' : `, ${WORD[t.trafo.condition]}`}`;

/** A power transformer drawn from the side. `size` 1 is today's; `wear` 0 to 1 fades the paint, streaks it with rust and leaves oil on the ground. */
function art(size: number, wear: number, id: string): string {
  const w = 74 + 46 * (size - 0.6), h = 42 + 26 * (size - 0.6); const x = 100 - w / 2, y = 96 - h; const mix = (a: number[], b: number[]) => `rgb(${a.map((v, i) => Math.round(v + (b[i] - v) * wear)).join(',')})`;
  const body = mix([118, 150, 146], [128, 116, 92]), dark = mix([70, 96, 94], [82, 70, 54]), light = mix([168, 196, 190], [166, 150, 120]);
  const fins = Math.round(w / 9); const fw = (w - 10) / fins;
  const rust = Array.from({ length: Math.round(wear * 9) }, (_, i) => { const rx = x + 6 + ((i * 37) % (w - 14)), ry = y + 4 + ((i * 23) % (h - 22)); return `<path d="M${rx.toFixed(1)} ${ry.toFixed(1)}q3 -3 6 0l-1 ${7 + (i * 5) % 11}q-2 3 -3 0z" fill="#8a4a24" opacity=".75"/>`; }).join('');
  const bush = [0.24, 0.5, 0.76].map((f) => { const bx = x + w * f; return `<path d="M${bx} ${y}V${y - 20}" stroke="#d9d2bd" stroke-width="3"/>${[0, 5, 10].map((d) => `<rect x="${bx - 4.5}" y="${y - 17 + d}" width="9" height="3" rx="1.5" fill="${mix([150, 84, 58], [112, 70, 52])}"/>`).join('')}<path d="M${bx} ${y - 20}V${y - 27}" stroke="#8fa39c" stroke-width="1.4"/><circle cx="${bx}" cy="${y - 27}" r="1.8" fill="#cfd8d2"/>`; }).join('');
  return `<svg class="tart" viewBox="0 0 200 116" aria-hidden="true"><defs><linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${light}"/><stop offset=".25" stop-color="${body}"/><stop offset="1" stop-color="${dark}"/></linearGradient></defs>
    <ellipse cx="100" cy="106" rx="${w * 0.72}" ry="6" fill="#0007"/><rect x="${x - 10}" y="98" width="${w + 20}" height="7" rx="1.5" fill="#8b9088"/><rect x="${x - 10}" y="98" width="${w + 20}" height="2" fill="#b4b9ae"/>
    ${wear > 0.55 ? `<path d="M${x + w * 0.6} 100q9 -3 20 0q8 5 -4 6q-18 2 -16 -6z" fill="#120d08" opacity=".85"/>` : ''}${bush}
    <rect x="${x + w * 0.1}" y="${y - 12}" width="${w * 0.1}" height="12" fill="${dark}"/><rect x="${x - 8}" y="${y - 20}" width="${w * 0.24}" height="10" rx="5" fill="url(#${id})" stroke="#0f1917" stroke-width="1"/>
    <rect x="${x}" y="${y}" width="${w}" height="${h}" rx="2.5" fill="url(#${id})" stroke="#0f1917" stroke-width="1.2"/><rect x="${x - 3}" y="${y}" width="${w + 6}" height="5" rx="1.5" fill="${light}" stroke="#0f1917" stroke-width=".8"/>
    ${Array.from({ length: fins }, (_, i) => `<rect x="${(x + 5 + i * fw).toFixed(1)}" y="${y + 11}" width="${(fw * 0.62).toFixed(1)}" height="${h - 15}" rx="1" fill="${dark}"/><rect x="${(x + 5 + i * fw).toFixed(1)}" y="${y + 11}" width="1.2" height="${h - 15}" fill="${light}" opacity=".55"/>`).join('')}${rust}</svg>`;
}

/** The load that is wanted, year by year, against today's limit and the two larger ones. */
function chart(s: Snapshot, t: DsoTownView): string {
  const W = 400, H = 172, L = 8, R = 92, T = 12, B = 24; const ys = t.trafo.wanted; const from = s.year; const n = Math.max(1, END_YEAR - from);
  const big = t.trafo.sizes.filter((o) => o.factor > 1); const top = Math.max(...ys, ...big.map((o) => o.limitMw)) * 1.04; const low = Math.min(...ys, t.limitMw) * 0.8;
  const X = (y: number) => L + ((y - from) / n) * (W - L - R), Y = (v: number) => T + (1 - (v - low) / (top - low)) * (H - T - B);
  const line = ys.map((v, i) => `${i ? 'L' : 'M'}${X(from + i).toFixed(1)} ${Y(v).toFixed(1)}`).join('');
  const lim = (v: number, a: number, cls: string, label: string) => (a > END_YEAR ? '' : `<path class="${cls}" d="M${X(a).toFixed(1)} ${Y(v).toFixed(1)}H${W - R + 6}"/><text x="${W - R + 11}" y="${(Y(v) + 4).toFixed(1)}">${label}</text>`);
  const step = n > 8 ? 4 : n > 4 ? 2 : 1; const marks = Array.from({ length: n + 1 }, (_, i) => from + i).filter((y) => (y - from) % step === 0);
  return loc`<svg class="tchart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Wanted load to ${END_YEAR} against the limits">
    ${marks.map((y) => `<path class="grid" d="M${X(y).toFixed(1)} ${T}V${H - B}"/><text class="yr" x="${X(y).toFixed(1)}" y="${H - 6}" text-anchor="${y === from ? 'start' : 'middle'}">${y}</text>`).join('')}
    ${lim(t.limitMw, from, 'now', loc`Today ${mw(t.limitMw)}`)}${big.map((o) => lim(o.limitMw, o.readyYear, 'new', `${show(`+${Math.round((o.factor - 1) * 100)}%`)} ${mw(o.limitMw)}`)).join('')}<path class="load" d="${line}"/></svg>`;
}

export function trafoSheet(s: Snapshot, town: string, armed: string): string {
  const g = s.grid!; const t = g.towns.find((x) => x.id === town) ?? g.towns[0]; const x = t.trafo; const age = s.year - x.built; const wear = (risk: number, years: number) => Math.min(1, Math.max(0, years / 60) * 0.5 + risk * 2.4);
  const lasts = (to: number | undefined): string => (to === undefined ? loc('Too small for what is wanted') : to >= END_YEAR ? loc('Big enough to the end') : loc`Big enough to ${to}`);
  const room = Math.max(0, g.debtLimit - g.debt);
  const card = (key: string, title: string, pic: string, lines: string[], tip: string, cost: number, block: string, label: string): string => { const on = armed === key;
    return `<section class="tcard" title="${esc(tip)}">${pic}<h3>${title}</h3>${lines.map((l) => `<span>${l}</span>`).join('')}<button class="order${on ? ' risk' : ''}" ${block ? 'disabled' : `data-confirm="${key}"`}><b>${on ? loc`${money(cost)}? Again` : label}</b><small>${block ? esc(block) : money(cost)}</small></button></section>`; };
  const offer = (o: TrafoOffer): string => card(`size-${o.size}:${t.id}`, o.factor === 1 ? loc('Same size') : loc`${Math.round((o.factor - 1) * 100)}% larger`, art(o.factor * 0.8, 0, `ta-${o.size}`), [loc`${mw(o.limitMw)}, January ${o.readyYear}`, lasts(o.enoughTo)],
    loc`${o.factor === 1 ? loc('A standard unit on the same foundations: quick to get, no extra room.') : loc('New foundations and heavier cables.')} You pay month by month while it is built, and it adds to the grid's value once it is in.${o.cost > room ? loc(' It costs more than the lenders will lend you today.') : ''}`, o.cost, o.block, loc('Order'));
  const R = x.refurbish;
  return loc`<div class="bstepper"><button class="x tstep" data-do="step:-1" aria-label="Previous town">${chev('M7 2L2 8l5 6')}</button><button class="x tstep" data-do="step:1" aria-label="Next town">${chev('M3 2l5 6-5 6')}</button></div><h2>${icon('lensLoading')}Transformer, ${esc(name(t.id))}</h2>
    <div class="ttop"><div class="tnow">${art(0.95, wear(x.risk, age - (x.refurbished ? TRAFO.refurbishYears : 0)), 'ta-now')}<div class="plate"><b>${mw(t.limitMw)}</b><span>Built ${x.built}${x.refurbished ? loc`, refurbished ${x.refurbished}` : ''}</span></div>
        <div class="tcond"><span>${age} years old, ${WORD[x.condition]}</span></div><div class="tcond" title="After ${TRAFO.soundYears} years the risk of a breakdown grows every year. Most happen in the cold months, and the whole town goes dark."><span>Holds this year</span>${oddsBar(1 - x.risk, x.condition === 'worn' ? 'bad' : '')}</div></div>
      <div class="tplot"><h3>Load that is wanted, and what each size can carry</h3>${chart(s, t)}</div></div>
    <div class="tcards">${card(`refurbish:${t.id}`, loc('Refurbish'), art(0.8, wear(R.risk, age - TRAFO.refurbishYears) * 0.6, 'ta-ref'), [loc`Still ${mw(t.limitMw)}, at once`, loc`Runs ${TRAFO.refurbishYears} years younger`], loc('New oil and new windings in the old tank. It counts as upkeep, so it adds nothing to the grid\'s value, and it can be done once.'), R.cost, R.block, loc('Refurbish'))}${x.sizes.map(offer).join('')}</div>
    <div class="fine tfoot">You can borrow ${money(room)} more. The load counts steady growth and everyone who has asked so far.</div>`;
}
