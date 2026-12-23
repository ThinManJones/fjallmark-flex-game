// Fjällkraft's hydro, for the grid company: a page behind the dam's plaque on the map. It shows on a map which three towns the
// dam's river stations reach, when they can be booked and when they run, and books them town by town.
import { loc, show } from '../i18n/i18n.ts';
import { BACKBONE, GEO, HYDRO, TOWNS } from '../sim/data.ts';
import { HYDRO_SUPPORT } from '../sim/dsoData.ts';
import type { DsoTownView, DsoView } from '../sim/dso.ts';
import type { Snapshot } from './protocol.ts';
import { mapThumb, thumbPoint, THUMB } from './introMap.ts';
import { esc, icon, money } from './ui.ts';
import './dsoHydro.css';

type Near = DsoTownView & { hydro: NonNullable<DsoTownView['hydro']> };
const spec = (id: string) => TOWNS.find((t) => t.id === id)!;
/** The towns the dam reaches, nearest first. */
export const nearDam = (g: DsoView): Near[] => { const d = (id: string) => { const t = spec(id); return Math.hypot(t.x - GEO.dam.x, t.y - GEO.dam.y); }; return g.towns.filter((t): t is Near => !!t.hydro).sort((a, b) => d(a.id) - d(b.id)); };
/** "Skärö, Isfjärd and Kvarnlid". */
export const listed = (names: string[]): string => (names.length < 2 ? names.join('') : loc`${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`);
export const townNames = (list: { id: string }[]): string => listed(list.map((t) => spec(t.id).name));
/** Where a town stands with its hydro: on offer, booked for the winter ahead, running now, or closed for the season. */
export const hydroState = (t: Near, s: Snapshot): 'offer' | 'booked' | 'running' | 'closed' => (t.hydro.now > 0 ? 'running' : t.hydro.booked?.year === s.year && s.month < 10 ? 'booked' : t.hydro.block ? 'closed' : 'offer');
export const waterLevel = (h: Near['hydro']): string => (h.spilling ? 'spilling' : h.water < HYDRO_SUPPORT.dryBelow ? 'low' : h.water >= HYDRO.flood.wet ? 'brimming' : 'normal');

/** The country as painted, with the rivers from the dam to the towns they help. */
function reach(near: Near[], s: Snapshot): string {
  const src = thumbPoint(BACKBONE.source.x, BACKBONE.source.y); const pts = near.map((t) => ({ t, ...thumbPoint(spec(t.id).x, spec(t.id).y) }));
  const pic = mapThumb(); const river = (p: { x: number; y: number }, i: number) => { const mx = (src.x + p.x) / 2, my = (src.y + p.y) / 2; const bend = (i % 2 ? -1 : 1) * 0.12; return `M${src.x.toFixed(1)} ${src.y.toFixed(1)}Q${(mx - (p.y - src.y) * bend).toFixed(1)} ${(my + (p.x - src.x) * bend).toFixed(1)} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`; };
  const halo = pts.map((p) => `<circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="46" fill="#000"/>`).join('') + `<circle cx="${src.x.toFixed(1)}" cy="${src.y.toFixed(1)}" r="40" fill="#000"/>` + pts.map((p, i) => `<path d="${river(p, i)}" stroke="#000" stroke-width="30" fill="none"/>`).join('');
  // Names go below their town, or wherever there is room beside it: towns can lie close together on a random map.
  const taken = [src, ...pts].map((p) => ({ x: p.x - 15, y: p.y - 15, w: 30, h: 30 }));
  const label = (x: number, y: number, name: string): string => {
    const w = name.length * 10 + 16, h = 25; const spots = [[x - w / 2, y + 14], [x - w / 2, y - 14 - h], [x + 19, y - h / 2], [x - 19 - w, y - h / 2], [x - w / 2, y + 42]].map(([X, Y]) => ({ x: Math.max(4, Math.min(THUMB.w - w - 4, X)), y: Math.max(4, Math.min(THUMB.h - h - 4, Y)), w, h }));
    const cover = (r: typeof spots[0]) => taken.reduce((n, o) => n + Math.max(0, Math.min(r.x + r.w, o.x + o.w) - Math.max(r.x, o.x)) * Math.max(0, Math.min(r.y + r.h, o.y + o.h) - Math.max(r.y, o.y)), 0);
    const at = spots.reduce((best, r) => (cover(r) < cover(best) ? r : best)); taken.push(at);
    return `<g class="lb"><rect x="${at.x.toFixed(1)}" y="${at.y.toFixed(1)}" width="${w}" height="${h}" rx="5"/><text x="${(at.x + w / 2).toFixed(1)}" y="${(at.y + 18).toFixed(1)}" text-anchor="middle">${esc(name)}</text></g>`;
  };
  return loc`<svg class="hreach" viewBox="0 0 ${THUMB.w} ${THUMB.h}" role="img" aria-label="The dam reaches ${townNames(near)}"><defs><filter id="hblur"><feGaussianBlur stdDeviation="14"/></filter><mask id="hmask"><rect width="100%" height="100%" fill="#fff"/><g filter="url(#hblur)">${halo}</g></mask></defs>
    ${pic ? `<image href="${pic}" width="${THUMB.w}" height="${THUMB.h}"/>` : ''}<rect width="100%" height="100%" class="shade" mask="url(#hmask)"/>
    ${pts.map((p, i) => `<path d="${river(p, i)}" class="riv0"/><path d="${river(p, i)}" class="riv s-${hydroState(p.t, s)}"/>`).join('')}
    <g class="dm" transform="translate(${src.x.toFixed(1)} ${src.y.toFixed(1)})"><path d="M-15 0a15 15 0 0 1 30 0z" class="wat"/><path d="M-17 0h34l-5 11h-24z" class="wall"/></g>
    ${pts.map((p) => `<circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="13" class="ring s-${hydroState(p.t, s)}"/>`).join('')}${pts.map((p) => label(p.x, p.y, spec(p.t.id).name)).join('')}</svg>`;
}

/** The year from June to May: when it can be booked, when it runs, and today. */
function calendar(s: Snapshot): string {
  const L = ['J', 'F', 'M', 'A', 'M', 'J', 'J', 'A', 'S', 'O', 'N', 'D']; const order = [5, 6, 7, 8, 9, 10, 11, 0, 1, 2, 3, 4];
  return loc`<div class="hcal"><span class="w book">Book it, pay now</span><span class="w run">It runs every evening peak</span><span class="w wait">Snow melts</span>${order.map((m) => `<i class="${m >= 5 && m <= 9 ? 'book' : m >= 10 || m <= 2 ? 'run' : 'wait'}${m === s.month ? ' now' : ''}">${L[m]}</i>`).join('')}</div>`;
}

export function hydroSheet(s: Snapshot, armed: string): string {
  const g = s.grid!; const near = nearDam(g); const year = s.month <= 2 ? s.year : s.year + 1; const pct = (x: number) => show(`${Math.round(x * 100)}%`); const first = near[0]?.hydro; const level = first ? waterLevel(first) : 'normal';
  const card = (t: Near): string => {
    const h = t.hydro; const st = hydroState(t, s); const key = `hydro:${t.id}`; const on = armed === key; const cost = h.mw * h.krPerMw; const mw = st === 'running' ? h.now : st === 'booked' ? h.booked!.mw : h.mw;
    const cut = mw / t.limitMw; const scale = 1.4; const w = (x: number) => `${(Math.max(0, Math.min(scale, x)) / scale * 100).toFixed(1)}%`; const live = st === 'running' || st === 'booked';
    return loc`<section class="htown s-${st}"><h3><button class="tlink" data-do="town:${t.id}" title="Go to ${esc(spec(t.id).name)}">${esc(spec(t.id).name)}</button><small>${t.limitMw.toFixed(0)} MW</small></h3>
      <div class="hpk" title="Expected peak in ${year}: ${pct(t.winterPeak)} of the transformer without hydro${st === 'closed' ? '' : loc`, ${pct(Math.max(0, t.winterPeak - cut))} with ${mw} MW of it`}"><span>Peak in ${year}</span><b class="${t.winterPeak - (live ? cut : 0) > 1.005 ? 'neg' : ''}">${pct(t.winterPeak - (live ? cut : 0))}</b></div>
      <span class="hbar"><i class="base" style="width:${w(t.winterPeak - cut)}"></i><i class="cut s-${st}" style="left:${w(t.winterPeak - cut)};width:${w(Math.min(scale, t.winterPeak) - (t.winterPeak - cut))}"></i><u style="left:${w(1)}"></u></span>
      <button class="order${on ? ' risk' : ''}" ${st === 'offer' ? `data-confirm="${key}"` : 'disabled'}><b>${st === 'running' ? loc`${mw} MW running` : st === 'booked' ? loc`${mw} MW booked` : on ? loc`${money(cost)}? Again` : st === 'closed' ? loc('Book hydro') : loc`Book ${mw} MW`}</b><small>${st === 'running' ? loc('until April') : st === 'booked' ? loc('from November') : st === 'closed' ? esc(h.block) : loc`${money(cost)}, November to March`}</small></button></section>`;
  };
  return loc`<h2>${icon('drop')}Fjällkraft hydro</h2>
    <div class="htop">${reach(near, s)}<div class="hhow"><p>Fjällkraft has small power stations on the rivers below its dam. Book them, and they run at the evening peak and take load off your transformer.</p>
      <p>The rivers only reach <b>the three towns closest to the dam</b>. Everywhere else you need a transformer, a peak tariff or local flexibility.</p>
      ${calendar(s)}
      <p class="fine">Booked megawatts also count as room for new customers in January. The snow melt sets the price: cheap after a wet spring, dear and half as much after a dry one. ${s.month < 5 || !first ? loc('The price for next winter is set in June.') : loc`This year’s water: <b>${level}</b>, ${money(first.krPerMw)} a MW.`}</p></div></div>
    <div class="htowns">${near.map(card).join('')}</div>
    <div class="fine hkey"><i class="base"></i>Evening peak on the coldest days <i class="cut"></i>What hydro takes off it <u></u>Transformer limit</div>`;
}
