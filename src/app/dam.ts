// Fjällkraft's dam: the reservoir that sets the incumbent's winter bid, and the dispatch chief you can get to know.
// Goodwill buys a hint of the coming bid (a band on a price scale, never a number) and, later, a winter hedge.
import { HYDRO, START_YEAR, WINTER_RESERVE } from '../sim/data.ts';
import { portrait } from './portrait.ts';
import type { Snapshot, ToWorker } from './protocol.ts';
import { esc, icon, money } from './ui.ts';
import { sheet, type Sheet } from './world.ts';
import './dam.css';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const monthOf = (h: number) => `${MONTHS[Math.min(11, Math.floor((h % 8760) / 730))]} ${START_YEAR + Math.floor(h / 8760)}`;
export const waterWord = (w: number) => (w < 0.35 ? 'Low' : w > 0.75 ? 'Brimming' : 'Normal');
const pct = (x: number) => `${Math.round(x * 100)}%`;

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
  const band = h.hint ? `<i class="band" style="left:${x(h.hint.lo)};width:calc(${x(h.hint.hi)} - ${x(h.hint.lo)})" title="Where the chief expects Fjällkraft's bid to land"></i>` : '';
  const last = `<i class="tick last" style="left:${x(h.lastBid)}" title="Fjällkraft's bid last winter: ${pct(h.lastBid)} of the ceiling"><b>last winter</b></i>`;
  const hedge = h.hedgeOffer !== undefined ? `<i class="tick hedge" style="left:${x(h.hedgeOffer)}" title="Hedge price: ${pct(h.hedgeOffer)} of the ceiling"><b>hedge</b></i>` : '';
  return `<div class="dscale"><div class="rail">${band}${last}${hedge}</div><div class="ends"><span>55% of the ceiling</span><span>100%</span></div></div>`;
}

/** Past winters: the water after the melt (blue column) and what Fjällkraft bid (gold dot). */
function history(h: Snapshot['hydro']): string {
  if (h.log.length < 2) return '<p class="dnote">After two winters you can see here how the water and the bids move together.</p>';
  const W = 250, H = 74, n = h.log.length, cw = W / n;
  const by = (b: number) => H - 6 - ((Math.max(0.55, b) - 0.55) / 0.45) * (H - 14);
  const cols = h.log.map((r, i) => `<rect x="${(i * cw + cw * 0.22).toFixed(1)}" y="${(H - 4 - r.water * (H - 14)).toFixed(1)}" width="${(cw * 0.56).toFixed(1)}" height="${(r.water * (H - 14)).toFixed(1)}" class="wcol"><title>${r.year}: water ${waterWord(r.water).toLowerCase()}, bid ${pct(r.bid)}</title></rect>`).join('');
  const line = h.log.map((r, i) => `${i ? 'L' : 'M'}${(i * cw + cw / 2).toFixed(1)} ${by(r.bid).toFixed(1)}`).join(' ');
  const dots = h.log.map((r, i) => `<circle cx="${(i * cw + cw / 2).toFixed(1)}" cy="${by(r.bid).toFixed(1)}" r="3.2" class="bdot"/>`).join('');
  const years = h.log.map((r, i) => `<text x="${(i * cw + cw / 2).toFixed(1)}" y="${H + 11}">${String(r.year).slice(2)}</text>`).join('');
  return `<svg viewBox="0 0 ${W} ${H + 14}" class="dhist">${cols}<path d="${line}" class="bline"/>${dots}${years}</svg><div class="dleg"><span><i class="w"></i>Water after the melt</span><span><i class="b"></i>Fjällkraft's bid</span></div>`;
}

function quote(s: Snapshot): string {
  const h = s.hydro; const melt = s.month >= HYDRO.meltMonth;
  if (h.goodwill < HYDRO.hint.from) return 'We run rivers here, not favours. Come back when we know each other a little.';
  if (!melt) return 'Ask me again after the melt in June. Until then the snow keeps its secrets.';
  if (s.month > 10) return h.hedge ? 'The deal stands. Whatever the tender did, you get what we agreed.' : 'The tender is done for this year. Come and see me after next spring.';
  return h.water < 0.35 ? 'A dry melt. Every cubic metre I hold back now is worth more in February, and the price will say so.'
    : h.water > 0.75 ? 'We will be spilling by July. I would rather sell megawatts cheap than pour water over the crest.'
      : 'A normal year. Normal years are the hardest to read, for us too.';
}

function render(s: Snapshot, armed: string): string {
  const h = s.hydro; const me = s.companies[0]; const can = s.player.manual && !me.bankrupt && !s.ending;
  const H = HYDRO; const word = waterWord(h.water);
  const lunchOff = !can ? 'Not available' : h.lunchHour > s.hour ? `Again in ${monthOf(h.lunchHour)}` : me.cash - H.lunch.cost < -s.player.creditLimit ? 'No credit' : '';
  const dataOff = !can ? 'Not available' : !h.canData ? 'Needs hourly remote metering' : h.dataHour > s.hour ? `Again in ${monthOf(h.dataHour)}` : '';
  const gw = `<div class="dgood" title="Goodwill with the dispatch chief. It fades a little every month."><span class="lab">Goodwill</span><div class="mw"><div class="meter"><i style="width:${h.goodwill}%"></i><b style="left:${H.hint.from}%"></b><b style="left:${H.hedge.from}%"></b></div><div class="ml"><span style="left:${H.hint.from}%" title="The chief hints at the coming bid">hint</span><span style="left:${H.hedge.from}%" title="Fjällkraft offers a winter hedge">hedge</span></div></div></div>`;
  const acts = `<div class="dacts"><button data-do="lunch" ${lunchOff ? 'disabled' : ''} title="${esc(lunchOff || 'A long lunch by the turbine hall')}">${lunchOff ? esc(lunchOff) : `<b>Take her to lunch</b><small>${money(H.lunch.cost)}</small>`}</button><button data-do="data" ${dataOff ? 'disabled' : ''} title="${esc(dataOff || 'Your hourly load data helps their planning')}">${dataOff ? esc(dataOff) : `<b>Share your load data</b><small>free, once a year</small>`}</button></div>`;
  const bidNote = h.hint ? `The chief expects Fjällkraft's bid in the gold band. Bid under it to win the tender.`
    : s.month < H.meltMonth ? 'The bid is decided after the melt in June.' : s.month > 10 ? 'This year\'s tender is done.' : h.goodwill < H.hint.from ? 'More goodwill and the chief will hint where the bid lands.' : '';
  // The hedge: a fixed price for a share of your winter megawatts, agreed before the tender.
  let deal: string;
  if (h.hedge) deal = `<div class="ddeal done">${icon('handshake')}<div><b>Hedged for this winter</b><small>Fjällkraft pays ${pct(h.hedge.price)} of the ceiling for ${h.hedge.share === 1 ? 'all' : 'half'} of your winter reserve megawatts, whatever the tender does.</small></div></div>`;
  else if (h.hedgeOffer !== undefined) {
    const est = (share: number) => money(h.hedgeOffer! * WINTER_RESERVE.krPerMwSeason * h.winterMw * share);
    const btn = (share: number, label: string) => { const k = `hedge:${share}`; const off = !can ? 'Not available' : h.winterMw <= 0 ? 'No megawatts in the winter reserve' : '';
      return `<button data-confirm="${k}" class="${armed === k ? 'risk' : ''}" ${off ? 'disabled' : ''} title="${esc(off)}">${off ? esc(off) : armed === k ? '<b>Press again to agree</b>' : `<b>${label}</b><small>about ${est(share)} a season</small>`}</button>`; };
    deal = `<div class="ddeal">${icon('handshake')}<div><b>Winter hedge at ${pct(h.hedgeOffer)} of the ceiling</b><small>Fjällkraft buys a share of your winter megawatts at a fixed price before the tender. Safe in a wet year, a loss in a dry one. Open until 31 October.</small></div><div class="dbtns">${btn(0.5, 'Hedge half')}${btn(1, 'Hedge all')}</div></div>`;
  } else deal = `<div class="ddeal off">${icon('handshake')}<div><b>Winter hedge</b><small>${h.goodwill < H.hedge.from ? 'With more goodwill Fjällkraft offers to buy your winter megawatts at a fixed price, before the tender.' : 'Offered from 1 June to 31 October, once a year.'}</small></div></div>`;
  return `<h2>${icon('bolt')}Fjällkraft's dam</h2>
    <div class="dtop">
      <div class="dres">${tank(h.level)}<div class="dwater"><small>Water year ${h.waterYear}</small><b class="w-${word.toLowerCase()}">${word}</b><span>Dry years, Fjällkraft holds water back and bids high. Wet years, it bids low.</span></div></div>
      <div class="dchief"><div class="who"><span class="face">${portrait(h.chief)}</span><div><b>${esc(h.chief)}</b><small>Dispatch chief, Fjällkraft</small></div></div>
        <div class="say">${esc(quote(s))}</div>${gw}${acts}</div>
    </div>
    <div class="dbid"><div class="dbh"><b>Fjällkraft's winter bid</b><small>${esc(bidNote)}</small></div>${scale(h)}</div>
    <div class="dlow"><div class="dhistw"><b class="cap">Past winters</b>${history(h)}</div>${deal}</div>`;
}

export function createDam(send: (m: ToWorker) => void): Sheet {
  return sheet('dam', render, (key) => {
    const [kind, share] = key.split(':') as ['lunch' | 'data' | 'hedge', string?];
    send({ type: 'act', action: { type: 'hydro', kind, ...(share ? { share: Number(share) } : {}) } });
  });
}
