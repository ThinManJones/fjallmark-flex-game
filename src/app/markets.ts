// Markets window: which product each asset group serves, and the bids in the seasonal tenders.
import { loc, show } from '../i18n/i18n.ts';
import './markets.css';
import { ASSETS, ASSET_TYPES, PRODUCTS, PRODUCT_LABEL, TOWNS, WINTER_RESERVE, type AssetType, type Product } from '../sim/data.ts';
import type { Snapshot, ToWorker } from './protocol.ts';
import { COMPANY_COLORS } from './mapview.ts';
import { css, icon, medalSvg } from './ui.ts';

type Zone = 'FM3' | 'FM4';
type Tender = Snapshot['tenders'][number];
interface Group { town: string; name: string; asset: AssetType; n: number; mw: number; cur: Product; best: Product | null; bestKr: number; curKr: number; locked: boolean; est: Record<Product, number | null> }

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const money = (kr: number) => (Math.abs(kr) >= 1e6 ? loc`${(kr / 1e6).toFixed(1)} Mkr` : Math.abs(kr) < 500 ? loc('0 kr') : loc`${Math.round(kr / 1000)} kkr`);
const signed = (kr: number) => `${kr < 0 ? '−' : '+'}${money(Math.abs(kr))}`;
const short = (label: string) => label.replace(/ \(.*/, '');
const pct = (f: number) => show(`${Math.round(f * 100)}%`);
const CHIP_LABEL: Record<Product, string> = { tariff: loc('Tariff savings'), winter: loc('Winter reserve'), fast: loc('FCR'), local: loc('Local market'), conditional: loc('Conditional'), trade: loc('Trading') };
/** The same in a cell of the board, where two words do not fit. */
const CELL_LABEL: Record<Product, string> = { tariff: loc('Tariffs'), winter: loc('Winter'), fast: loc('FCR'), local: loc('Local'), conditional: loc('Conditional'), trade: loc('Trading') };
/** The board's column heads, short enough for its narrow columns. */
const COLUMN: Record<AssetType, string> = { industry: loc('Industrial'), freezer: loc('Freezer'), genset: loc('Backup'), heatpump: loc('Heat'), ev: loc('EV'), battery: loc('Battery') };

/** Why a product cannot be chosen for this asset right now. */
function reason(asset: AssetType, product: Product, s: Snapshot): string {
  const year = s.year; const expected = (id: 'fast' | 'local') => s.reforms.find((r) => r.id === id)?.expectedYear ?? year;
  const A = ASSETS[asset];
  if (product === 'winter') return asset === 'industry' ? loc('not available') : loc('industry only');
  if (product === 'trade') return asset === 'battery' ? loc('not available') : loc('batteries only');
  if (product === 'tariff') return A.tariffService ? loc('not available') : loc('no tariff to cut');
  if (product === 'fast') return !A.fastFactor ? loc('too slow') : !s.fastOpen ? loc`expected ${Math.max(expected('fast'), asset === 'battery' ? 0 : A.fastFromYear)}` : asset !== 'battery' && year < A.fastFromYear ? loc`from ${A.fastFromYear}` : loc('not qualified yet');
  if (product === 'local' && !s.localOpen) return loc`expected ${expected('local')}`;
  if (product === 'conditional') { const r = s.reforms.find((x) => x.id === 'conditional'); return asset === 'battery' ? loc('loads only') : r && !r.opened ? loc`expected ${r.expectedYear}` : loc('grid not strained'); }
  return loc('not available');
}

function groups(s: Snapshot): Group[] {
  const out: Group[] = [];
  for (const t of s.towns) {
    const mine = t.holdings.player; if (!mine) continue;
    const name = TOWNS.find((x) => x.id === t.id)!.name;
    for (const a of ASSET_TYPES) {
      const n = mine[a] ?? 0; if (n <= 0) continue;
      const est = t.estimateByProduct?.[a] ?? ({} as Record<Product, number | null>);
      const cur = s.player.assign?.[t.id]?.[a];
      // "Best" is where the autopilot would put the group today; winter and local tenders only take offers in October.
      const pl = s.player.placement?.[t.id]?.[a]; const best: Product | null = pl ? pl.best : cur;
      const curKr = est[cur] ?? 0; const bestKr = pl && pl.best !== cur && pl.gain * n >= 2000 ? curKr + pl.gain : curKr;
      out.push({ town: t.id, name, asset: a, n, mw: n * ASSETS[a].mw, cur, best: pl && pl.best !== cur && pl.gain * n >= 2000 ? best : cur, bestKr, curKr, locked: !!s.player.locked?.[t.id]?.[a], est });
    }
  }
  return out;
}

// ---------- tender arithmetic, the same rules as the simulation ----------
interface Offer { id: string; name: string; mw: number; bid: number }
/** Who wins what: cheapest first, equal bids share, a company never above cap (the incumbent is exempt). */
function clearing(offers: Offer[], needMw: number, capMw: number): Map<string, number> {
  const live = offers.filter((o) => o.mw > 0.001).map((o) => ({ ...o, mw: o.id === 'incumbent' ? o.mw : Math.min(o.mw, capMw) })).sort((a, b) => a.bid - b.bid || (a.id === 'incumbent' ? 1 : 0) - (b.id === 'incumbent' ? 1 : 0));
  const won = new Map<string, number>(); let left = needMw;
  for (let i = 0; i < live.length;) {
    let j = i; let mw = 0; while (j < live.length && Math.abs(live[j].bid - live[i].bid) < 1e-9) mw += live[j++].mw;
    const f = mw > 0 ? Math.min(1, Math.max(0, left) / mw) : 0;
    for (let k = i; k < j; k++) won.set(live[k].id, live[k].mw * f);
    left -= mw * f; i = j;
  }
  return won;
}
/** The other bidders of a past tender, as a guess at the next one. */
const others = (t: Tender | undefined): Offer[] => (t ? t.offers.filter((o) => o.company !== 'player').map((o) => ({ id: o.company, name: o.name, mw: o.offeredMw, bid: o.bid })) : []);
/** The bid that would have earned most against those rivals, in whole per cent. */
function bestBid(rivals: Offer[], needMw: number, capMw: number, myMw: number): { bid: number; kr: number } {
  let best = { bid: 1, kr: -1 };
  for (let b = 100; b >= 30; b--) { const won = clearing([...rivals, { id: 'player', name: loc('You'), mw: myMw, bid: b / 100 }], needMw, capMw).get('player') ?? 0; const kr = won * (b / 100); if (kr > best.kr + 1e-9) best = { bid: b / 100, kr }; }
  return best;
}

/** The small discoveries of the trade. Each is found by doing it, never by reading about it. */
const TRICKS: { id: string; name: string; hint: string; found: string }[] = [
  { id: 'wire', name: loc('Under the wire'), hint: loc('Fjällkraft\'s plants always offer the whole need. Their price is on last year\'s ladder.'), found: loc('You won winter megawatts by bidding at most three points under Fjällkraft.') },
  { id: 'idle', name: loc('No megawatt idle'), hint: loc('A megawatt that cannot win a tender could be earning somewhere else.'), found: loc('You offered no more than you could win in a winter tender, and won all of it.') },
  { id: 'short', name: loc('Sellers\' market'), hint: loc('When less is offered than the buyer needs, who sets the price?'), found: loc('You won a tender at 95% of the ceiling or more.') },
  { id: 'called', name: loc('Called it'), hint: loc('After each tender the ladder shows what the perfect bid would have been.'), found: loc('Your bid was within two points of the best possible one.') },
  { id: 'clean', name: loc('Clean sheet'), hint: loc('Prices move every year. The best home for a group moves with them.'), found: loc('Three or more groups, and every one on its best product.') },
  { id: 'stack', name: loc('Value stacking'), hint: loc('One portfolio, several buyers.'), found: loc('You earned from four different products at the same time.') },
];

/** What a group misses in a year by not being on its best product, kr. */
const gapOf = (g: Group): number => (g.best && g.best !== g.cur ? Math.max(0, g.bestKr - g.curKr) * g.n : 0);

type Page = 'tenders' | 'groups' | 'tricks';
const PAGES: [Page, string, string, string][] = [
  ['tenders', loc('Tenders'), loc('your bids for the winter'), medalSvg('<path d="M4 20V12h4v8M10 20V8h4v12M16 20V4h4v16"/>')],
  ['groups', loc('Customer groups'), loc('which product each group serves'), medalSvg('<rect x="4" y="4" width="7" height="7" rx="1.5"/><rect x="13" y="4" width="7" height="7" rx="1.5"/><rect x="4" y="13" width="7" height="7" rx="1.5"/><path d="M13.5 16.5h6M16.5 13.5v6"/>')],
  ['tricks', loc('Tricks of the trade'), loc('what you have found out'), medalSvg('<path d="M9.5 18h5M10.5 21h3M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.200 1 2.100h5c0-.9.4-1.600 1-2.100A6 6 0 0 0 12 3z"/>')],
];

export function createMarkets(send: (m: ToWorker) => void, notify: (text: string) => void = () => {}): { open(): void; close(): void; toggle(): void; isOpen(): boolean; update(s: Snapshot): void; clearTricks(): void } {
  const root = document.createElement('div'); root.id = 'markets'; document.body.appendChild(root);
  let isOpen = false; let snap: Snapshot | undefined; let dragging = false; let lastRender = 0;
  /** The page shown, and the tender and the group picked on theirs. */
  let page: Page = 'tenders'; let tender = ''; let group = '';
  /** Bids and assignments sent but not yet confirmed by a snapshot, so the controls do not jump back. */
  const sentBids = new Map<string, number>(); const sentAssign = new Map<string, Product>();
  /** Tricks found in this game, with the year. Kept in the browser with the save, so Continue remembers them; a new game clears them. */
  const TRICKS_KEY = 'fjallmark.tricks.v1';
  const found = new Map<string, number>((() => { try { const v = JSON.parse(localStorage.getItem(TRICKS_KEY) ?? '[]'); return Array.isArray(v) ? v : []; } catch { return []; } })()); let fresh = new Set<string>();
  const keep = (): void => { try { localStorage.setItem(TRICKS_KEY, JSON.stringify([...found])); } catch { /* storage blocked: remembered for this page only */ } };
  /** What each tender card needs to redraw its ladder while the slider moves. */
  const ctx = new Map<string, { rivals: Offer[]; need: number; cap: number; myMw: number; ceiling: number; guess: boolean }>();

  /** Megawatts that cannot win, in words, per tender. */
  const spares = new Map<string, string>();

  const bidOf = (s: Snapshot, market: 'winter' | 'local', key: string): number => {
    const k = `${market}:${key}`; const real = (market === 'winter' ? s.player.bids?.winter?.[key as Zone] : s.player.bids?.local?.[key]) ?? 0.9;
    const mine = sentBids.get(k);
    if (mine !== undefined) { if (Math.abs(mine - real) < 0.005) sentBids.delete(k); else return mine; }
    return real;
  };
  const capOf = (market: 'winter' | 'local', need: number) => (market === 'winter' ? need * WINTER_RESERVE.maxShare : Infinity);
  const placed = (gs: Group[]) => ({ now: gs.reduce((n, g) => n + g.curKr * g.n, 0), best: gs.reduce((n, g) => n + Math.max(g.curKr, g.bestKr) * g.n, 0) });

  /** Looks for tricks the player has just pulled off. */
  function detect(s: Snapshot): void {
    if (!s.player.manual) return;
    const got = (id: string) => { if (!found.has(id)) { found.set(id, s.year); fresh.add(id); keep(); const t = TRICKS.find((x) => x.id === id)!; notify(loc`Trick of the trade found: ${t.name}. ${t.found}`); } };
    for (const t of s.tenders ?? []) {
      const me = t.offers.find((o) => o.company === 'player'); if (!me || me.wonMw < 0.01) continue;
      const cap = capOf(t.market, t.needMw); const inc = t.offers.find((o) => o.company === 'incumbent');
      if (t.market === 'winter' && inc && me.bid <= inc.bid + 1e-9 && inc.bid - me.bid <= 0.031) got('wire');
      if (t.market === 'winter' && !(me.cappedMw ?? 0) && me.wonMw >= me.offeredMw - 0.01) got('idle');
      if (me.bid >= 0.95 - 1e-9) got('short');
      const b = bestBid(others(t), t.needMw, cap, me.offeredMw); if (b.kr > 0 && me.wonMw * me.bid >= b.kr - 1e-6 || (b.kr > 0 && Math.abs(b.bid - me.bid) <= 0.021 && me.wonMw * me.bid >= b.kr * 0.9)) got('called');
    }
    const gs = groups(s); const p = placed(gs);
    if (gs.length >= 3 && p.best - p.now < 500) got('clean');
    if (new Set(gs.map((g) => s.player.assignNow?.[g.town]?.[g.asset] ?? g.cur)).size >= 4) got('stack');
  }

  // ---------- the price ladder ----------
  function ladder(key: string, level: number): string {
    const c = ctx.get(key)!; const W = 336, H = 140, L = 30, B = 24, T = 18; const mine = Math.min(c.myMw, c.cap);
    const offers: Offer[] = [...c.rivals, ...(c.myMw > 0.01 ? [{ id: 'player', name: loc('You'), mw: c.myMw, bid: level }] : [])];
    const won = clearing(offers, c.need, c.cap);
    const sorted = offers.map((o) => ({ ...o, show: o.id === 'incumbent' ? o.mw : Math.min(o.mw, c.cap) })).sort((a, b) => a.bid - b.bid || (a.id === 'incumbent' ? 1 : 0) - (b.id === 'incumbent' ? 1 : 0));
    const total = sorted.reduce((n, o) => n + o.show, 0); const span = Math.max(c.need * 1.35, Math.min(total, c.need * 2.2), 1);
    const x = (mw: number) => L + (Math.min(mw, span) / span) * (W - L - 6); const y = (bid: number) => T + (1 - (bid - 0.25) / 0.75) * (H - T - B);
    let at = 0; let bars = '';
    for (const o of sorted) {
      const w = won.get(o.id) ?? 0; const x0 = x(at), xw = x(at + w), x1 = x(at + o.show); const col = o.id === 'player' ? 'var(--amber)' : o.id === 'incumbent' ? '#8fa3ad' : css(COMPANY_COLORS[o.id] ?? 0x999999);
      if (xw > x0 + 0.3) bars += `<rect x="${x0.toFixed(1)}" y="${y(o.bid).toFixed(1)}" width="${(xw - x0).toFixed(1)}" height="${(H - B - y(o.bid)).toFixed(1)}" fill="${col}" opacity="${o.id === 'player' ? 1 : 0.8}"/>`;
      if (x1 > xw + 0.3) bars += `<rect x="${xw.toFixed(1)}" y="${y(o.bid).toFixed(1)}" width="${(x1 - xw).toFixed(1)}" height="${(H - B - y(o.bid)).toFixed(1)}" fill="${col}" opacity=".16" stroke="${col}" stroke-opacity=".55" stroke-dasharray="3 3"/>`;
      if (x1 - x0 > 26) bars += `<text x="${((x0 + x1) / 2).toFixed(1)}" y="${(y(o.bid) - 4).toFixed(1)}" text-anchor="middle" class="${o.id === 'player' ? 'me' : ''}">${pct(o.bid)}</text>`;
      at += o.show;
    }
    const grid = [0.4, 0.6, 0.8, 1].map((b) => `<line x1="${L}" x2="${W - 6}" y1="${y(b).toFixed(1)}" y2="${y(b).toFixed(1)}" class="g"/><text x="${L - 5}" y="${(y(b) + 4).toFixed(1)}" text-anchor="end">${Math.round(b * 100)}</text>`).join('');
    const nx = x(c.need).toFixed(1);
    // Keep the need label inside the box: centred on its line unless the line sits near an edge.
    const nxv = x(c.need), half = 44; const nAnchor = nxv - half < 2 ? 'start' : nxv + half > W - 2 ? 'end' : 'middle'; const nAt = nAnchor === 'start' ? Math.max(2, nxv - 6) : nAnchor === 'end' ? Math.min(W - 2, nxv + 6) : nxv;
    const svg = loc`<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Price ladder: offers from cheapest to dearest, and how far the buyer's need reaches">${grid}${bars}
      <line x1="${nx}" x2="${nx}" y1="${T - 4}" y2="${H - B}" class="need"/><text x="${nAt.toFixed(1)}" y="${H - 8}" text-anchor="${nAnchor}" class="needt">${c.need > 0.05 ? loc`need ${c.need.toFixed(1)} MW` : loc('no need yet')}</text><line x1="${L}" x2="${W - 6}" y1="${H - B}" y2="${H - B}" class="ax"/></svg>`;
    const legend = [...sorted].sort((a, b) => (a.id === 'player' ? 0 : a.id === 'incumbent' ? 2 : 1) - (b.id === 'player' ? 0 : b.id === 'incumbent' ? 2 : 1) || a.name.localeCompare(b.name)).map((o) => `<span><i style="background:${o.id === 'player' ? 'var(--amber)' : o.id === 'incumbent' ? '#8fa3ad' : css(COMPANY_COLORS[o.id] ?? 0x999999)}"></i>${esc(o.id === 'player' ? loc('You') : o.name.replace(loc(' reserve plants'), ''))}</span>`).join('');
    const w = won.get('player') ?? 0; const kr = w * level * c.ceiling;
    const fore = c.myMw < 0.01 ? loc('Assign a group to this product to take part.')
      : c.need <= 0 ? loc('No tender is announced here at the moment.')
      : loc`${c.guess ? loc('If the others bid as last time') : loc('With no rival bids known yet')}: you win <b>${w.toFixed(1)} of ${mine.toFixed(1)} MW</b> and earn <b class="${kr > 0 ? 'pos' : 'neg'}">${money(kr)}</b>.`;
    return loc`<div class="lsvg">${svg}</div><div class="lg">${legend}<span class="dim">solid wins, dashed is left over</span></div><div class="fore">${fore}</div>`;
  }

  function hindsight(t: Tender | undefined): string {
    if (!t) return loc('<div class="reading note">No tender held here yet. The first one is a leap in the dark.</div>');
    const me = t.offers.find((o) => o.company === 'player');
    if (!me || me.offeredMw < 0.01) return loc`<div class="reading note">${t.year}: you did not take part.</div>`;
    const cap = capOf(t.market, t.needMw); const b = bestBid(others(t), t.needMw, cap, me.offeredMw); const got = me.wonMw * me.bid; const miss = (b.kr - got) * t.ceilingKrPerMw;
    const capped = me.cappedMw ?? 0;
    const head = loc`${t.year}: you bid ${pct(me.bid)} and won ${me.wonMw.toFixed(1)} of ${me.offeredMw.toFixed(1)} MW, ${money(got * t.ceilingKrPerMw)}.`;
    const verdict = miss < 1000 ? loc('<b class="pos">The perfect bid.</b>') : miss < 0.08 * b.kr * t.ceilingKrPerMw ? loc`<b class="pos">Close.</b> ${pct(b.bid)} would have earned ${money(miss)} more.` : loc`In hindsight ${pct(b.bid)} was the bid: <b class="neg">${money(miss)}</b> more.`;
    return `<div class="reading">${head} ${verdict}${capped > 0.01 ? loc` <span class="neg">${capped.toFixed(1)} MW stood above the ${Math.round(WINTER_RESERVE.maxShare * 100)}% limit and earned nothing all season.</span>` : ''}</div>`;
  }

  function tenderCard(s: Snapshot, gs: Group[], market: 'winter' | 'local', key: string, title: string, sub: string, needMw: number, ceiling: number, mine: Group[]): string {
    const level = bidOf(s, market, key); const last = s.tenders?.find((t) => t.market === market && t.key === key); const myMw = mine.reduce((n, g) => n + g.mw, 0);
    const cap = capOf(market, needMw); const k = `${market}:${key}`;
    const rivals = others(last); if (market === 'winter' && !rivals.some((o) => o.id === 'incumbent')) rivals.push({ id: 'incumbent', name: 'Fjällkraft', mw: needMw, bid: WINTER_RESERVE.incumbent.start });
    ctx.set(k, { rivals, need: needMw, cap, myMw, ceiling, guess: !!last });
    // Megawatts above the limit cannot win: point at groups that could leave without costing a winning megawatt.
    let spare = ''; const over = myMw - cap;
    if (market === 'winter' && over > 0.01) {
      const movable = mine.filter((g) => !g.locked && g.best && g.best !== 'winter' && g.est.tariff !== null && g.est.tariff !== undefined).sort((a, b) => (b.est.tariff ?? 0) - (a.est.tariff ?? 0));
      const g = movable[0];
      if (!movable.length) spare = loc`<div class="spare calm"><span><b>Only ${cap.toFixed(1)} of your ${myMw.toFixed(1)} MW can win here.</b> The rest sits idle this season, but the group still earns more here than anywhere else.</span></div>`;
      else spare = loc`<div class="spare"><span><b>${over.toFixed(1)} MW too many.</b> One company may win ${cap.toFixed(1)} MW here, so the rest cannot earn.</span>${g && sentAssign.get(`${g.town}:${g.asset}`) !== 'tariff' ? loc`<button data-assign="${g.town}:${g.asset}:tariff" title="Takes effect next month">Move ${esc(g.name)} to tariff savings · ${signed((g.est.tariff ?? 0) * g.n)}/yr</button>` : ''}</div>`;
    }
    void gs; spares.set(k, spare);
    return loc`<div class="tender"><h4>${esc(title)}<small>${esc(sub)}</small></h4>
      <div class="facts"><span><small>Buyer needs</small><b>${needMw > 0 ? loc`${needMw.toFixed(1)} MW` : loc('nothing yet')}</b></span><span><small>Ceiling</small><b>${money(ceiling)}/MW</b></span>${market === 'winter' ? loc`<span><small title="No supplier may win more than this in one zone">Your limit</small><b>${cap.toFixed(1)} MW</b></span>` : ''}<span><small>You offer</small><b class="${over > 0.01 && market === 'winter' ? 'neg' : ''}">${myMw.toFixed(1)} MW</b></span></div>
      <div class="bidline"><span>Your bid</span><b data-bidtext>${pct(level)} · ${money(level * ceiling)}/MW</b><input type="range" min="30" max="100" step="1" value="${Math.round(level * 100)}" data-bid="${k}" aria-label="Bid as a share of the ceiling price"></div>
      <div class="ladder" data-ladder="${k}">${ladder(k, level)}</div>
      ${hindsight(last)}</div>`;
  }

  /** The tenders page: every tender as one row, and the picked one in full beside them, so the page never scrolls. */
  function tenders(s: Snapshot, gs: Group[]): string {
    const next = loc`November ${s.month < 10 ? s.year : s.year + 1}`; const cards: { k: string; name: string; when: string; need: number; mw: number; html: string }[] = []; ctx.clear();
    for (const z of ['FM3', 'FM4'] as const) {
      const mine = gs.filter((g) => g.asset === 'industry' && g.cur === 'winter' && TOWNS.find((t) => t.id === g.town)!.zone === z);
      const need = WINTER_RESERVE.mwBoughtByZone[z];
      cards.push({ k: `winter:${z}`, name: loc`Winter reserve, ${z}`, when: loc('December to February'), need, mw: mine.reduce((n, g) => n + g.mw, 0), html: tenderCard(s, gs, 'winter', z, loc`Winter peak reserve, zone ${z}`, loc('December to February'), need, s.winterCeiling ?? 0, mine) });
    }
    for (const t of s.towns) {
      const mine = gs.filter((g) => g.town === t.id && g.cur === 'local');
      const had = s.tenders?.some((x) => x.market === 'local' && x.key === t.id);
      if (!t.marketOpen && !mine.length && !had) continue;
      const name = TOWNS.find((x) => x.id === t.id)!.name;
      const need = t.marketOpen ? t.needMw : 0; const when = t.marketOpen ? loc('open this winter') : loc('no market at the moment');
      cards.push({ k: `local:${t.id}`, name: loc`Local, ${name}`, when, need, mw: mine.reduce((n, g) => n + g.mw, 0), html: tenderCard(s, gs, 'local', t.id, loc`Local market, ${name}`, when, need, t.localCeiling ?? 0, mine) });
    }
    const shown = cards.find((c) => c.k === tender) ?? [...cards].sort((x, y) => y.mw - x.mw)[0];
    const rows = cards.map((c) => {
      const x = ctx.get(c.k)!; const bid = bidOf(s, c.k.startsWith('winter') ? 'winter' : 'local', c.k.split(':')[1]); const taking = c.mw > 0.01 && c.need > 0;
      const won = taking ? clearing([...x.rivals, { id: 'player', name: loc('You'), mw: c.mw, bid }], x.need, x.cap).get('player') ?? 0 : 0;
      return `<button class="trow${c === shown ? ' on' : ''}${c.mw > 0.01 ? '' : ' out'}" data-tender="${c.k}" aria-pressed="${c === shown}"><span class="nm"><b>${esc(c.name)}</b><small>${c.need > 0 ? loc`needs ${c.need.toFixed(1)} MW` : loc('no need now')}</small></span>
        <span class="mw">${c.mw > 0.01 ? loc`<b>${c.mw.toFixed(1)} MW</b><small>your offer</small>` : loc('<small>you take no part</small>')}</span><span class="kr">${taking ? loc`<b class="${won > 0 ? 'pos' : 'neg'}">${money(won * bid * x.ceiling)}</b><small>at ${pct(bid)}</small>` : ''}</span></button>`;
    }).join('');
    return loc`<div class="note">Sealed bids, opened in <b>${next}</b>. The cheapest offers win until the buyer's need is filled, and each winner is paid its own bid.</div>
      <div class="split"><div class="tlist">${rows}${spares.get(shown.k) ?? ''}</div>${shown.html}</div>`;
  }

  /** One group in full: what each product would pay, and the button for each. */
  function groupCard(s: Snapshot, g: Group): string {
    const queued = sentAssign.get(`${g.town}:${g.asset}`); const later: string[] = []; const top = Math.max(1, ...PRODUCTS.map((p) => (g.est[p] ?? 0) * g.n));
    const opts = PRODUCTS.map((p) => {
      const v = g.est[p]; const ok = v !== null && v !== undefined; const on = g.cur === p;
      if (!ok) { const why = reason(g.asset, p, s); if (/expected|from |not qualified|väntas|från |inte kvalificerad/.test(why)) later.push(`${CHIP_LABEL[p]} ${why}`); return ''; }
      const kr = v! * g.n; const cls = ['opt', `p-${p}`, on ? 'on' : '', g.best === p ? 'best' : '', queued === p && !on ? 'next' : ''].filter(Boolean).join(' ');
      const tag = on ? loc('now') : queued === p ? loc('from next month') : g.best === p ? loc('best now') : '';
      return `<button class="${cls}" data-assign="${g.town}:${g.asset}:${p}" ${g.locked || on ? 'disabled' : ''} title="${esc(PRODUCT_LABEL[p])}"><span class="nm">${CHIP_LABEL[p]}${tag ? `<small>${tag}</small>` : ''}</span><span class="bar"><i style="width:${(Math.max(0, kr) / top * 100).toFixed(0)}%"></i></span><span class="v ${kr < 0 ? 'neg' : ''}">${kr < 0 ? '−' : ''}${money(Math.abs(kr))}</span></button>`;
    }).join('');
    const gap = gapOf(g);
    return loc`<div class="grp${gap > 500 ? ' off' : ''}"><div class="gh"><b>${esc(g.name)}</b><span>${g.asset === 'battery' ? loc('Grid battery') : `${short(ASSETS[g.asset].label)} · ${g.n} ${g.n === 1 ? loc('site') : loc('sites')}`} · ${g.mw.toFixed(g.mw < 1 ? 2 : 1)} MW</span>${g.locked ? loc('<span class="lock" title="It won a seasonal tender and is committed until the season ends">season</span>') : gap > 500 ? loc`<em class="neg">${money(gap)} a year missed</em>` : loc('<em class="pos">well placed</em>')}</div>
      <div class="opts">${opts}</div>${later.length ? loc`<div class="later">Later: ${later.map(esc).join(' · ')}</div>` : ''}
      <div class="later">What the whole group would earn in a year at today's prices. A change takes effect next month.</div></div>`;
  }

  /** The groups page: towns down, customer types across, and the picked group in full beside the board. */
  function allocation(s: Snapshot, gs: Group[]): string {
    if (!gs.length) return loc('<div class="note">You have no operating assets yet. Sign customers in a town; once they pass their tests they appear here and you choose which product each group serves.</div>');
    const movable = gs.filter((g) => !g.locked && gapOf(g) > 0 && g.bestKr - g.curKr > 500).length;
    const shown = gs.find((g) => `${g.town}:${g.asset}` === group) ?? [...gs].sort((a, b) => gapOf(b) - gapOf(a) || b.curKr * b.n - a.curKr * a.n)[0];
    const types = ASSET_TYPES.filter((a) => gs.some((g) => g.asset === a)); const places = TOWNS.filter((t) => gs.some((g) => g.town === t.id));
    const cell = (g: Group | undefined): string => {
      if (!g) return '<span class="cell none"></span>'; const next = sentAssign.get(`${g.town}:${g.asset}`); const off = gapOf(g) > 500 && !g.locked;
      return `<button class="cell${g === shown ? ' on' : ''}${off ? ' off' : ''}" data-group="${g.town}:${g.asset}" aria-pressed="${g === shown}" title="${esc(loc`${g.name}, ${g.asset === 'battery' ? loc('grid battery') : `${g.n} ${g.n === 1 ? loc('site') : loc('sites')}`}, ${g.mw.toFixed(g.mw < 1 ? 2 : 1)} MW${off ? loc`. ${money(gapOf(g))} a year missed.` : g.locked ? loc('. Committed until the season ends.') : ''}`)}"><i class="d p-${next ?? g.cur}"></i><span><b>${CELL_LABEL[next ?? g.cur]}</b><small>${money(Math.max(0, g.curKr * g.n))}</small></span></button>`;
    };
    return loc`${autopilot(s)}<div class="split"><div class="board" style="--n:${types.length}"><span></span>${types.map((a) => `<span class="bh">${icon(a, 'aico')}${a === 'battery' ? loc('Battery') : COLUMN[a]}</span>`).join('')}
      ${places.map((t) => `<span class="bt">${esc(t.name)}</span>${types.map((a) => cell(gs.find((g) => g.town === t.id && g.asset === a))).join('')}`).join('')}
      <div class="grptools"><button data-best ${movable ? '' : 'disabled'}>Move every group to what pays best${movable ? ` (${movable})` : ''}</button></div></div>${groupCard(s, shown)}</div>`;
  }

  function score(s: Snapshot, gs: Group[]): string {
    const p = placed(gs); const f = p.best > 0 ? Math.max(0, Math.min(1, p.now / p.best)) : 1; const led = s.player.ledgers?.[s.year] as Record<string, number> | undefined;
    const earned = led ? ['winter', 'tariff', 'fast', 'local', 'conditional', 'arbitrage', 'ventures'].reduce((n, k) => n + (led[k] ?? 0), 0) : 0;
    const word = !gs.length ? loc('Nothing to place yet') : f > 0.995 ? loc('Perfectly placed') : f > 0.9 ? loc('Nearly there') : f > 0.7 ? loc('Money on the table') : loc('Badly placed');
    return loc`<div class="score"><div class="tile"><small>Earned in ${s.year}</small><b>${money(earned)}</b></div>
      <div class="tile"><small>Placed as now, a year</small><b>${gs.length ? money(p.now) : '–'}</b></div>
      <div class="tile place ${f > 0.995 && gs.length ? 'full' : ''}"><small>Placement</small><b>${gs.length ? pct(f) : '–'} <span>${word}</span></b><div class="m"><i style="width:${(f * 100).toFixed(0)}%"></i></div>${p.best - p.now > 500 ? loc`<em>${money(p.best - p.now)} a year more is within reach</em>` : ''}</div>
      <div class="tile"><small>Tricks of the trade</small><b>${found.size} <span>of ${TRICKS.length} found</span></b></div></div>`;
  }

  function notebook(): string {
    const items = TRICKS.map((t) => { const y = found.get(t.id);
      return `<div class="trick${y ? ' got' : ''}${fresh.has(t.id) ? ' new' : ''}"><span class="mk">${y ? '✓' : '?'}</span><div><b>${y ? esc(t.name) : loc('Not found yet')}${y ? `<small>${y}</small>` : ''}</b><span>${esc(y ? t.found : t.hint)}</span></div></div>`; }).join('');
    return loc`<div class="note">Nobody teaches these. You find them by trying things in the tenders and watching what happens.</div><div class="tricks">${items}</div>`;
  }

  function autopilot(s: Snapshot): string {
    const ap = s.player.autopilot; if (!s.player.manual) return '';
    if (!ap?.has) return loc('<div class="note">Tired of moving groups by hand? The <b>Portfolio optimiser</b> research (from 2018) does it for you every month.</div>');
    return loc`<div class="note autop ${ap.on ? 'on' : ''}"><span><b>Autopilot is ${ap.on ? 'on' : 'off'}.</b> ${ap.on ? loc('Each month it moves every free group to the product that pays best, and into the tenders in October. A choice you make by hand lasts until its next pass. Bids are still yours to set.') : loc('You assign every group yourself.')}</span><button data-auto="${ap.on ? 'off' : 'on'}">${ap.on ? loc('Switch off') : loc('Switch on')}</button></div>`;
  }
  function render(): void {
    root.className = isOpen ? 'open' : '';
    if (!isOpen || !snap || dragging) return;
    lastRender = performance.now();
    const s = snap; const gs = groups(s);
    for (const [k, p] of sentAssign) { const [town, asset] = k.split(':'); if (s.player.assign?.[town]?.[asset as AssetType] === p) sentAssign.delete(k); }
    const body = page === 'tenders' ? tenders(s, gs) : page === 'groups' ? allocation(s, gs) : notebook();
    const wait = gs.filter((g) => !g.locked && gapOf(g) > 500).length;
    const tabs = PAGES.map(([p, label, about, ic]) => `<button data-page="${p}" class="medal${page === p ? ' on' : ''}" title="${label}: ${about}" aria-label="${label}">${ic}${p === 'groups' && wait ? '<em class="dot"></em>' : ''}</button>`).join('');
    root.innerHTML = loc`<div class="sheet"><div class="mtabs">${tabs}</div><button class="x" data-close aria-label="Close">${icon('x')}</button><h2>${icon('markets')}Markets<small>${PAGES.find((x) => x[0] === page)![1]}</small></h2>${score(s, gs)}<div class="mpage">${body}</div></div>`;
  }

  const assign = (town: string, asset: AssetType, product: Product): void => {
    sentAssign.set(`${town}:${asset}`, product);
    send({ type: 'act', action: { type: 'assign', town, asset, product } });
  };
  root.addEventListener('pointerdown', (e) => {
    const t = e.target as HTMLElement;
    if (t === root || t.closest('[data-close]')) { api.close(); return; }
    if (t.closest('input[type=range]')) { hold(); return; }
    if (!snap) return;
    const tab = t.closest<HTMLElement>('[data-page]'); if (tab) { page = tab.dataset.page as Page; render(); return; }
    const row = t.closest<HTMLElement>('[data-tender]'); if (row) { tender = row.dataset.tender!; render(); return; }
    const cell = t.closest<HTMLElement>('[data-group]'); if (cell) { group = cell.dataset.group!; render(); return; }
    const auto = t.closest<HTMLButtonElement>('button[data-auto]'); if (auto) { send({ type: 'act', action: { type: 'autoAssign', on: auto.dataset.auto === 'on' } }); return; }
    const chip = t.closest<HTMLButtonElement>('button[data-assign]');
    if (chip && !chip.disabled) { const [town, asset, product] = chip.dataset.assign!.split(':'); assign(town, asset as AssetType, product as Product); render(); return; }
    const best = t.closest<HTMLButtonElement>('button[data-best]');
    if (best && !best.disabled) { for (const g of groups(snap)) if (!g.locked && g.best && g.best !== g.cur && g.bestKr - g.curKr > 500) assign(g.town, g.asset, g.best); render(); }
  });
  // The ladder and the forecast follow the slider; the bid itself is sent once, when the slider is released.
  root.addEventListener('input', (e) => {
    const r = e.target as HTMLInputElement; if (!r.dataset?.bid) return; const c = ctx.get(r.dataset.bid); if (!c) return;
    const level = Number(r.value) / 100; const card = r.closest('.tender');
    const text = card?.querySelector('[data-bidtext]'); if (text) text.textContent = loc`${pct(level)} · ${money(level * c.ceiling)}/MW`;
    const lad = card?.querySelector('[data-ladder]');
    if (lad) { const tmp = document.createElement('div'); tmp.innerHTML = ladder(r.dataset.bid, level); for (const sel of ['.lsvg', '.fore']) { const from = tmp.querySelector(sel), to = lad.querySelector(sel); if (from && to) to.replaceChildren(...from.childNodes); } }
    hold();
  });
  root.addEventListener('change', (e) => {
    const r = e.target as HTMLInputElement; if (!r.dataset?.bid) return;
    const [market, key] = r.dataset.bid.split(':'); const level = Math.min(1, Math.max(0.3, Number(r.value) / 100));
    sentBids.set(r.dataset.bid, level);
    send({ type: 'act', action: { type: 'bid', market: market as 'winter' | 'local', key, level } });
    held = false; clearTimeout(holdTimer); dragging = false;
  });
  // While a bid is being dragged the window is never redrawn. A cancelled pointer (touch, pen) does not end the hold by itself: it ends shortly after the last movement.
  let held = false; let holdTimer = 0;
  function hold(): void { dragging = true; held = true; clearTimeout(holdTimer); holdTimer = window.setTimeout(() => { if (!held) dragging = false; }, 900); }
  const release = (): void => { held = false; if (dragging) { clearTimeout(holdTimer); holdTimer = window.setTimeout(() => { dragging = false; }, 250); } };
  window.addEventListener('pointerup', release); window.addEventListener('pointercancel', () => { held = false; clearTimeout(holdTimer); holdTimer = window.setTimeout(() => { dragging = false; }, 900); });

  const api = {
    clearTricks(): void { found.clear(); fresh.clear(); keep(); },
    open(): void { isOpen = true; render(); },
    close(): void { isOpen = false; dragging = false; fresh = new Set(); render(); },
    toggle(): void { if (isOpen) api.close(); else api.open(); },
    isOpen: (): boolean => isOpen,
    update(s: Snapshot): void {
      snap = s; detect(s); if (!isOpen) return;
      // Redraw at most a few times a second, and at once when a snapshot answers one of the player's actions.
      if (s.result || performance.now() - lastRender > 300) render();
    },
  };
  return api;
}
