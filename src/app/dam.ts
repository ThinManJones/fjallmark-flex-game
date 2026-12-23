// Fjällkraft's dam: the reservoir that sets the incumbent's winter bid, and the dispatch chief you can get to know.
// Goodwill buys a hint of the coming bid (a band on a price scale, never a number) and, later, a winter hedge.
import { loc, show, upper } from '../i18n/i18n.ts';
import { BATTERY_SIZES, HYDRO, MODULE_MW, START_YEAR, WINTER_RESERVE, leadMonths } from '../sim/data.ts';
import { portrait } from './portrait.ts';
import type { Snapshot, ToWorker } from './protocol.ts';
import { esc, icon, money } from './ui.ts';
import { sheet, type Sheet } from './world.ts';
import './dam.css';

const MONTHS = [loc('January'), loc('February'), loc('March'), loc('April'), loc('May'), loc('June'), loc('July'), loc('August'), loc('September'), loc('October'), loc('November'), loc('December')];
const monthOf = (h: number) => `${MONTHS[Math.min(11, Math.floor((h % 8760) / 730))]} ${START_YEAR + Math.floor(h / 8760)}`;
const waterMark = (w: number) => (w < 0.35 ? 'low' : w > 0.75 ? 'brimming' : 'normal');
export const waterWord = (w: number) => ({ low: loc('Low'), brimming: loc('Brimming'), normal: loc('Normal') })[waterMark(w)];
const pct = (x: number) => show(`${Math.round(x * 100)}%`);

/** A cross-section of the reservoir: valley sides, water up to the level, the dam wall on the right. */
function tank(level: number): string {
  const top = 22, bottom = 142, y = bottom - (bottom - top) * Math.max(0.02, Math.min(1, level));
  const xl = (yy: number) => 14 + ((yy - top) / (bottom - top)) * 34; // the valley side slopes in towards the bottom
  const marks = [0.35, 0.75].map((m) => { const my = bottom - (bottom - top) * m; return `<line x1="${xl(my) - 4}" y1="${my}" x2="150" y2="${my}" class="mk"/>`; }).join('');
  return `<svg viewBox="0 0 190 160" class="tank" aria-hidden="true">
    <path d="M0 6 L14 ${top} L48 ${bottom} L150 ${bottom} L150 158 L0 158 Z" class="rock"/>
    <path d="M${xl(y)} ${y} L48 ${bottom} L150 ${bottom} L150 ${y} Z" class="water"/>
    <path d="M${xl(y)} ${y} L150 ${y}" class="surf"/>${marks}
    <path d="M150 14 L166 14 L184 158 L150 158 Z" class="wall"/><path d="M150 14 L166 14" class="crest"/>
    ${[40, 70, 100, 130].map((yy) => `<line x1="${152 + yy * 0.02}" y1="${yy}" x2="${164 + yy * 0.12}" y2="${yy}" class="joint"/>`).join('')}
  </svg>`;
}

/** Fjällkraft's bid on a price scale from 55% to 100% of the ceiling: the hint band, last winter's bid and the hedge price. */
function scale(h: Snapshot['hydro']): string {
  const lo = 0.55, x = (v: number) => `${(((Math.max(lo, Math.min(1, v)) - lo) / (1 - lo)) * 100).toFixed(1)}%`;
  const band = h.hint ? loc`<i class="band" style="left:${x(h.hint.lo)};width:calc(${x(h.hint.hi)} - ${x(h.hint.lo)})" title="Where the chief expects Fjällkraft's bid to land"></i>` : '';
  const last = loc`<i class="tick last" style="left:${x(h.lastBid)}" title="Fjällkraft's bid last winter: ${pct(h.lastBid)} of the ceiling"><b>last winter</b></i>`;
  const hedge = h.hedgeOffer !== undefined ? loc`<i class="tick hedge" style="left:${x(h.hedgeOffer)}" title="Hedge price: ${pct(h.hedgeOffer)} of the ceiling"><b>hedge</b></i>` : '';
  return loc`<div class="dscale"><div class="rail">${band}${last}${hedge}</div><div class="ends"><span>55% of the ceiling</span><span>100%</span></div></div>`;
}

/** Past winters: the water after the melt (blue column) and what Fjällkraft bid (gold dot). */
function history(h: Snapshot['hydro']): string {
  if (h.log.length < 2) return loc('<p class="dnote">After two winters you can see here how the water and the bids move together.</p>');
  const W = 250, H = 74, n = h.log.length, cw = W / n;
  const by = (b: number) => H - 6 - ((Math.max(0.55, b) - 0.55) / 0.45) * (H - 14);
  const cols = h.log.map((r, i) => loc`<rect x="${(i * cw + cw * 0.22).toFixed(1)}" y="${(H - 4 - r.water * (H - 14)).toFixed(1)}" width="${(cw * 0.56).toFixed(1)}" height="${(r.water * (H - 14)).toFixed(1)}" class="wcol"><title>${r.year}: water ${waterWord(r.water).toLowerCase()}, bid ${pct(r.bid)}</title></rect>`).join('');
  const line = h.log.map((r, i) => `${i ? 'L' : 'M'}${(i * cw + cw / 2).toFixed(1)} ${by(r.bid).toFixed(1)}`).join(' ');
  const dots = h.log.map((r, i) => `<circle cx="${(i * cw + cw / 2).toFixed(1)}" cy="${by(r.bid).toFixed(1)}" r="3.2" class="bdot"/>`).join('');
  const years = h.log.map((r, i) => `<text x="${(i * cw + cw / 2).toFixed(1)}" y="${H + 11}">${String(r.year).slice(2)}</text>`).join('');
  return loc`<svg viewBox="0 0 ${W} ${H + 14}" class="dhist">${cols}<path d="${line}" class="bline"/>${dots}${years}</svg><div class="dleg"><span><i class="w"></i>Water after the melt</span><span><i class="b"></i>Fjällkraft's bid</span></div>`;
}

function quote(s: Snapshot): string {
  const h = s.hydro; const melt = s.month >= HYDRO.meltMonth;
  if (h.goodwill < HYDRO.hint.from) return loc('We run rivers here, not favours. Come back when we know each other a little.');
  if (!melt) return loc('Ask me again after the melt in June. Until then the snow keeps its secrets.');
  if (s.month > 10) return h.hedge ? loc('The deal stands. Whatever the tender did, you get what we agreed.') : loc('The tender is done for this year. Come and see me after next spring.');
  return h.water < 0.35 ? loc('A dry melt. Every cubic metre I hold back now is worth more in February, and the price will say so.')
    : h.water > 0.75 ? loc('We will be spilling by July. I would rather sell megawatts cheap than pour water over the crest.')
      : loc('A normal year. Normal years are the hardest to read, for us too.');
}

/** The switchyard beside the dam wall from above: room for eight battery modules, yours lit, ordered ones dashed. */
function yard(have: number, onOrder: number): string {
  const H = HYDRO.dam; const slot = (i: number) => { const x = 18 + (i % 4) * 30, y = 74 + Math.floor(i / 4) * 34;
    const cls = i < have ? 'mod on' : i < have + onOrder ? 'mod ord' : 'mod';
    return `<g class="${cls}"><rect x="${x}" y="${y}" width="24" height="26" rx="2"/>${i < have ? `<path d="M${x + 7} ${y + 13}h10M${x + 12} ${y + 8}v10" class="plus"/>` : ''}</g>`; };
  return `<svg viewBox="0 0 190 150" class="yard" aria-hidden="true">
    <path d="M0 0 H190 V40 H0 Z" class="res"/><path d="M0 40 H190 V52 H0 Z" class="wall"/><path d="M0 40 H190" class="crest"/>
    <rect x="8" y="64" width="${4 * 30 + 4}" height="80" rx="3" class="pad"/>${Array.from({ length: H.cap }, (_, i) => slot(i)).join('')}
    <rect x="144" y="66" width="36" height="30" rx="2" class="tx"/><path d="M150 81h24M162 72v18" class="txl"/>
    <path d="M162 96 V138 M144 138 H190" class="line"/><path d="M126 108 H144" class="line"/>
    <path d="M60 52 V64 M110 52 V64" class="pipe"/>
  </svg>`;
}

function yardQuote(s: Snapshot): string {
  const h = s.hydro;
  if (h.dry.on) return h.dry.block === 'answered' ? loc('Thank you. The peaks were lower this week, and the water stays behind the wall for February.') : loc('The reservoir is low and the winter is long. Every megawatt your customers hold back at the peaks is water I keep.');
  if (h.flood.on) return h.flood.block === 'answered' ? loc('Thank you. Every megawatt you pulled tonight is water that did not go over the crest.') : loc('We are spilling. If your customers can run hard at night, I will pay for every megawatt you take off my hands.');
  if (h.dam.modules) return loc('Your battery steadies my turbines on the cold mornings. Fewer stops and starts means less wear on the runners.');
  if (h.goodwill < HYDRO.dam.from) return loc('There is room in our switchyard. I only let in people I trust with my turbines.');
  return loc('Put a battery in our switchyard and I pay you every month to smooth my turbines. No land, no queue for the grid.');
}

/** The second page: a battery at the switchyard on Fjällkraft's terms, and the season's call: spring flood or dry winter. */
function yardPage(s: Snapshot, armed: string, can: boolean, gw: string): string {
  const h = s.hydro; const d = h.dam; const H = HYDRO.dam; const F = HYDRO.flood;
  const mw = (m: number) => loc`${Number((m * MODULE_MW).toFixed(2))} MW`;
  const months = Math.max(H.months, leadMonths('battery', s.year) - 5);
  const have = d.modules + d.onOrder;
  const owned = d.modules || d.onOrder ? loc`<b>${mw(d.modules)}</b> of ${mw(H.cap)} connected${d.onOrder ? loc`<small>${mw(d.onOrder)} ready in ${monthOf(d.nextHour)}</small>` : ''}` : loc`<b>Room for ${mw(H.cap)}</b><small>Nothing of yours here yet</small>`;
  const word = (b: string) => (b === loc('not for scripts') ? loc('Not available') : b === loc('more goodwill needed') ? loc('More goodwill needed') : b === loc('no room') ? loc('No room left') : b === loc('no credit') ? loc('No credit') : upper(b));
  const btns = BATTERY_SIZES.map((z, i) => { const k = `battery:${z.modules}`; const off = !can ? loc('Not available') : word(d.blocks[i]); const on = armed === k;
    return `<button data-confirm="${k}" class="${on ? 'risk' : ''}" ${off ? 'disabled' : ''} title="${esc(off || loc`${z.label}: ${mw(z.modules)}, connected in about ${months} months`)}"><b>${on ? loc('Press again to buy') : `${z.label} ${mw(z.modules)}`}</b><small>${off ? esc(off) : money(d.prices[i])}</small></button>`; }).join('');
  const terms = loc`<ul class="yterms"><li><b>${money(H.fee)}</b><small>a year per MW from Fjällkraft</small></li><li><b>No lease</b><small>their land, their switchyard</small></li><li><b>${money(H.connect)}</b><small>connection per MW</small></li><li><b>${months} months</b><small>to connect, no grid queue</small></li></ul>`;
  const lock = h.goodwill < H.from && !have ? loc`<p class="dnote">The chief opens the switchyard at the second mark on the goodwill meter.</p>` : '';
  let flood: string;
  const f = h.flood;
  if (f.on) { const k = 'flood'; const off = !can ? loc('Not available') : f.block === 'answered' ? loc('Done this spring') : f.block === loc('more goodwill needed') ? loc('More goodwill needed') : f.block === loc('no night load') ? loc('Nothing to run at night') : f.block ? loc('Not available') : '';
    const gain = f.batteryMw > 0 ? loc`Your trading batteries earn twice as much${d.modules > 0 ? loc`, and the switchyard battery earns ${money(F.damBonus)} a month per MW on top` : ''}.` : f.mw > 0 ? loc('Freezers, heat pumps and chargers can soak it up if the chief calls. Batteries would earn twice as much now.') : loc('Freezers, heat pumps, chargers and batteries could soak it up. You have none yet, so this flood passes you by.'); const on = armed === k;
    flood = loc`<div class="yflood on"><div class="wave"></div><div><b>Spring flood: the reservoir is spilling</b><small>Until July, night power is almost free. ${gain}</small></div>
      <button data-confirm="${k}" class="${on ? 'risk' : ''}" ${off ? 'disabled' : ''} title="${esc(off === loc('Nothing to run at night') ? loc('The chief pays per MW of freezers, heat pumps, chargers and batteries. You have none yet.') : off || loc('Run freezers, heat pumps, chargers and batteries hard at night. Your customers will feel it.'))}"><b>${on ? loc('Press again to agree') : loc('Soak up the spill')}</b><small>${off ? esc(off) : loc`Fjällkraft pays ${money(f.pay)}`}</small></button></div>`;
  } else if (h.dry.on) { const w = h.dry; const k = 'dry'; const on = armed === k;
    const off = !can ? loc('Not available') : w.block === 'answered' ? loc('Done this winter') : w.block === loc('more goodwill needed') ? loc('More goodwill needed') : w.block === loc('no flexible load') ? loc('Nothing to hold back') : w.block ? loc('Not available') : '';
    const have = w.mw > 0 ? loc`Your ${Number(w.mw.toFixed(1))} MW of industry, freezers, heat pumps and chargers can help if the chief calls.` : loc('Industry, freezers, heat pumps and chargers could help. You have none yet.');
    flood = loc`<div class="yflood dry on"><div class="wave"></div><div><b>Dry winter: the reservoir is low</b><small>Until March, every peak costs Fjällkraft water. ${have}</small></div>
      <button data-confirm="${k}" class="${on ? 'risk' : ''}" ${off ? 'disabled' : ''} title="${esc(off === loc('Nothing to hold back') ? loc('The chief pays per MW of industry, freezers, heat pumps and chargers. Batteries only move energy, so they do not count.') : off || loc('Hold your flexible loads back at the morning and evening peaks for a week. Your customers will feel it.'))}"><b>${on ? loc('Press again to agree') : loc('Save the water')}</b><small>${off ? esc(off) : loc`Fjällkraft pays ${money(w.pay)}`}</small></button></div>`;
  } else flood = `<div class="yflood"><div class="wave"></div><div><b>${h.dry.coming ? loc('Dry winter ahead') : loc('Spring flood')}</b><small>${h.dry.coming ? loc('A thin melt: from December to February the reservoir runs low, and the chief may ask you to hold load back at the peaks.') : f.wet && s.month < F.months[0] ? loc('A wet melt is coming: the reservoir will spill in May and June. Night power will be almost free.') : loc('In a wet year the reservoir spills in May and June. In a dry one it runs low all winter. Either way the chief may ask for help.')}</small></div></div>`;
  return loc`<div class="dtop">
      <div class="dres">${yard(d.modules, d.onOrder)}<div class="dwater yown"><small>Switchyard</small><span>${owned}</span></div></div>
      <div class="dchief"><div class="who">${portrait(h.chief)}<div class="say"><div class="nm"><b>${esc(h.chief)}</b><span>Dispatch chief, Fjällkraft</span></div><q>${esc(yardQuote(s))}</q></div></div>${gw}</div>
    </div>
    <div class="ydeal">${icon('battery')}<div><b>A battery in the switchyard</b><small>Fjällkraft pays a fixed fee to smooth its turbines, whatever the reserve market does.</small></div>${terms}${lock}<div class="ybtns">${btns}</div></div>
    ${flood}`;
}

let page: 'water' | 'yard' = 'water';

function render(s: Snapshot, armed: string): string {
  const h = s.hydro; const me = s.companies[0]; const can = s.player.manual && !me.bankrupt && !s.ending;
  const H = HYDRO; const word = waterWord(h.water);
  const lunchOff = !can ? loc('Not available') : h.lunchHour > s.hour ? loc`Again in ${monthOf(h.lunchHour)}` : me.cash - H.lunch.cost < -s.player.creditLimit ? loc('No credit') : '';
  const dataOff = !can ? loc('Not available') : !h.canData ? loc('Needs hourly remote metering') : h.dataHour > s.hour ? loc`Again in ${monthOf(h.dataHour)}` : '';
  const gwOf = (marks: [number, string, string][]) => loc`<div class="dgood" title="Goodwill with the dispatch chief. It fades a little every month."><span class="lab">Goodwill</span><div class="mw"><div class="meter"><i style="width:${h.goodwill}%"></i>${marks.map(([v]) => `<b style="left:${v}%"></b>`).join('')}</div><div class="ml">${marks.map(([v, l, t]) => `<span style="left:${v}%" title="${t}">${l}</span>`).join('')}</div></div></div>`;
  const gw = page === 'yard' ? gwOf([[H.flood.call.from, 'calls', loc('The chief calls you in a spring flood or a dry winter')], [H.dam.from, 'switchyard', loc('Room for your battery in the switchyard')]])
    : gwOf([[H.hint.from, 'hint', loc('The chief hints at the coming bid')], [H.hedge.from, 'hedge', loc('Fjällkraft offers a winter hedge')]]);
  const flooding = (h.flood.on && !h.flood.block) || (h.dry.on && !h.dry.block);
  // Two medallions instead of website tabs: the reservoir and the switchyard. Their names are in the tooltips.
  const DROP = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3c3.6 4.6 6 7.9 6 11a6 6 0 0 1-12 0c0-3.1 2.4-6.4 6-11z" fill="currentColor" opacity=".22"/><path d="M12 3c3.6 4.6 6 7.9 6 11a6 6 0 0 1-12 0c0-3.1 2.4-6.4 6-11z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/><path d="M8.2 15.2c1.3.9 2.5.9 3.8 0s2.5-.9 3.8 0" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>';
  const YARD = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="8" width="14" height="10" rx="1.5" fill="currentColor" opacity=".22"/><rect x="4" y="8" width="14" height="10" rx="1.5" fill="none" stroke="currentColor" stroke-width="1.7"/><path d="M18 11.5h2v3h-2" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/><path d="M12 9.8l-2.6 4h2.4l-1 3.2 3.4-4.6h-2.4l1.2-2.6z" fill="currentColor"/><path d="M7 8V5M15 8V5" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>';
  const tabs = loc`<div class="dtabs"><button data-do="tab:water" class="medal${page === 'water' ? ' on' : ''}" title="Water and bids: the reservoir, Fjällkraft's winter bid and the hedge" aria-label="Water and bids">${DROP}</button><button data-do="tab:yard" class="medal${page === 'yard' ? ' on' : ''}" title="Switchyard and seasons: a battery at the dam, the spring flood and the dry winter${flooding ? (h.dry.on ? loc('. The chief needs help saving water now.') : loc('. The reservoir is spilling now.')) : ''}" aria-label="Switchyard and seasons">${YARD}${flooding ? '<em class="dot"></em>' : ''}</button></div>`;
  // Both tabs carry the goodwill actions: goodwill opens the switchyard and the flood call as much as the hints and the hedge.
  const acts = loc`<div class="dacts"><button data-do="lunch" ${lunchOff ? 'disabled' : ''} title="${esc(lunchOff || loc('A long lunch by the turbine hall'))}"><b>Take her to lunch</b><small>${lunchOff ? esc(lunchOff) : money(H.lunch.cost)}</small></button><button data-do="data" ${dataOff ? 'disabled' : ''} title="${esc(dataOff || loc('Your hourly load data helps their planning'))}"><b>Share your load data</b><small>${dataOff ? esc(dataOff) : loc('free, once a year')}</small></button></div>`;
  if (page === 'yard') return loc`<h2>${icon('bolt')}Fjällkraft's dam</h2>${tabs}${yardPage(s, armed, can, gw + acts)}`;
  const bidNote = h.hint ? loc`The chief expects Fjällkraft's bid in the gold band. Bid under it to win the tender.`
    : s.month < H.meltMonth ? loc('The bid is decided after the melt in June.') : s.month > 10 ? loc('This year\'s tender is done.') : h.goodwill < H.hint.from ? loc('More goodwill and the chief will hint where the bid lands.') : '';
  // The hedge: a fixed price for a share of your winter megawatts, agreed before the tender.
  let deal: string;
  if (h.hedge) deal = loc`<div class="ddeal done">${icon('handshake')}<div><b>Hedged for this winter</b><small>Fjällkraft pays ${pct(h.hedge.price)} of the ceiling for ${h.hedge.share === 1 ? 'all' : 'half'} of your winter reserve megawatts, whatever the tender does.</small></div></div>`;
  else if (h.hedgeOffer !== undefined) {
    const est = (share: number) => money(h.hedgeOffer! * WINTER_RESERVE.krPerMwSeason * h.winterMw * share);
    const btn = (share: number, label: string) => { const k = `hedge:${share}`; const off = !can ? loc('Not available') : h.winterMw <= 0 ? loc('No industrial load qualified yet') : '';
      return `<button data-confirm="${k}" class="${armed === k ? 'risk' : ''}" ${off ? 'disabled' : ''} title="${esc(off)}">${armed === k && !off ? loc('<b>Press again to agree</b>') : `<b>${label}</b><small>${off ? esc(off) : loc`about ${est(share)} a season`}</small>`}</button>`; };
    deal = loc`<div class="ddeal">${icon('handshake')}<div><b>Winter hedge at ${pct(h.hedgeOffer)} of the ceiling</b><small>Fjällkraft buys a share of the industrial MW you put in the October tender, at a fixed price. You have ${Math.round(h.winterMw)} MW qualified. Safe in a wet year, a loss in a dry one. Open until 31 October.</small></div><div class="dbtns">${btn(0.5, loc('Hedge half'))}${btn(1, loc('Hedge all'))}</div></div>`;
  } else deal = loc`<div class="ddeal off">${icon('handshake')}<div><b>Winter hedge</b><small>${h.goodwill < H.hedge.from ? loc('With more goodwill Fjällkraft offers to buy your winter megawatts at a fixed price, before the tender.') : loc('Offered from 1 June to 31 October, once a year.')}</small></div></div>`;
  return loc`<h2>${icon('bolt')}Fjällkraft's dam</h2>${tabs}
    <div class="dtop">
      <div class="dres">${tank(h.level)}<div class="dwater"><small>Water year ${h.waterYear}</small><b class="w-${waterMark(h.water)}">${word}</b><span>Dry years, Fjällkraft holds water back and bids high. Wet years, it bids low.</span></div></div>
      <div class="dchief"><div class="who">${portrait(h.chief)}<div class="say"><div class="nm"><b>${esc(h.chief)}</b><span>Dispatch chief, Fjällkraft</span></div><q>${esc(quote(s))}</q></div></div>${gw}${acts}</div>
    </div>
    <div class="dbid"><div class="dbh"><b>Fjällkraft's winter bid</b><small>${esc(bidNote)}</small></div>${scale(h)}</div>
    <div class="dlow"><div class="dhistw"><b class="cap">Past winters</b>${history(h)}</div>${deal}</div>`;
}

export function createDam(send: (m: ToWorker) => void): Sheet {
  return sheet('dam', render, (key) => {
    const [kind, arg] = key.split(':') as ['lunch' | 'data' | 'hedge' | 'battery' | 'flood' | 'dry' | 'tab', string?];
    if (kind === 'tab') { page = arg === 'yard' ? 'yard' : 'water'; return; }
    send({ type: 'act', action: { type: 'hydro', kind, ...(kind === 'hedge' ? { share: Number(arg) } : kind === 'battery' ? { modules: Number(arg) } : {}) } });
  });
}
