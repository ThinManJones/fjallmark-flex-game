// Markets window: which product each asset group serves, and the bids in the seasonal tenders.
import './markets.css';
import { ASSETS, ASSET_TYPES, PRODUCTS, PRODUCT_LABEL, TOWNS, WINTER_RESERVE, type AssetType, type Product } from '../sim/data.ts';
import type { Snapshot, ToWorker } from './protocol.ts';

type Zone = 'FM3' | 'FM4';
type Tender = Snapshot['tenders'][number];
interface Group { town: string; name: string; asset: AssetType; n: number; mw: number; cur: Product; best: Product | null; bestKr: number; curKr: number; locked: boolean; est: Record<Product, number | null> }

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const money = (kr: number) => (Math.abs(kr) >= 1e6 ? `${(kr / 1e6).toFixed(1)} Mkr` : `${Math.round(kr / 1000)} kkr`);
const signed = (kr: number) => `${kr < 0 ? '−' : '+'}${money(Math.abs(kr))}`;
const short = (label: string) => label.replace(/ \(.*/, '');
const pct = (f: number) => `${Math.round(f * 100)}%`;
const CHIP_LABEL: Record<Product, string> = { tariff: 'Tariff savings', winter: 'Winter reserve', fast: 'Fast reserve', local: 'Local market', conditional: 'Conditional', trade: 'Price trading' };

/** Why a product cannot be chosen for this asset right now. */
function reason(asset: AssetType, product: Product, s: Snapshot): string {
  const year = s.year; const expected = (id: 'fast' | 'local') => s.reforms.find((r) => r.id === id)?.expectedYear ?? year;
  const A = ASSETS[asset];
  if (product === 'winter') return asset === 'industry' ? 'not available' : 'industry only';
  if (product === 'trade') return asset === 'battery' ? 'not available' : 'batteries only';
  if (product === 'tariff') return A.tariffService ? 'not available' : 'no tariff to cut';
  if (product === 'fast') return !A.fastFactor ? 'too slow' : !s.fastOpen ? `expected ${Math.max(expected('fast'), asset === 'battery' ? 0 : A.fastFromYear)}` : asset !== 'battery' && year < A.fastFromYear ? `from ${A.fastFromYear}` : 'not qualified yet';
  if (product === 'local' && !s.localOpen) return `expected ${expected('local')}`;
  if (product === 'conditional') { const r = s.reforms.find((x) => x.id === 'conditional'); return asset === 'battery' ? 'loads only' : r && !r.opened ? `expected ${r.expectedYear}` : 'grid not strained'; }
  return 'not available';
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
      let best: Product | null = null; let bestKr = -Infinity;
      for (const p of PRODUCTS) { const v = est[p]; if (v !== null && v !== undefined && v > bestKr) { bestKr = v; best = p; } }
      const curKr = est[cur] ?? 0;
      out.push({ town: t.id, name, asset: a, n, mw: n * ASSETS[a].mw, cur, best, bestKr: best ? bestKr : 0, curKr, locked: !!s.player.locked?.[t.id]?.[a], est });
    }
  }
  return out;
}

export function createMarkets(send: (m: ToWorker) => void): { open(): void; close(): void; toggle(): void; isOpen(): boolean; update(s: Snapshot): void } {
  const root = document.createElement('div'); root.id = 'markets'; document.body.appendChild(root);
  let isOpen = false; let snap: Snapshot | undefined; let dragging = false; let lastRender = 0;
  /** Bids and assignments sent but not yet confirmed by a snapshot, so the controls do not jump back. */
  const sentBids = new Map<string, number>(); const sentAssign = new Map<string, Product>();

  const bidOf = (s: Snapshot, market: 'winter' | 'local', key: string): number => {
    const k = `${market}:${key}`; const real = (market === 'winter' ? s.player.bids?.winter?.[key as Zone] : s.player.bids?.local?.[key]) ?? 0.9;
    const mine = sentBids.get(k);
    if (mine !== undefined) { if (Math.abs(mine - real) < 0.005) sentBids.delete(k); else return mine; }
    return real;
  };

  function allocation(s: Snapshot, gs: Group[]): string {
    if (!gs.length) return '<div class="note">You have no operating assets yet. Sign customers in a town; once they pass their tests they appear here and you choose which product each group serves.</div>';
    const left = gs.reduce((n, g) => n + (g.best && g.best !== g.cur ? Math.max(0, g.bestKr - g.curKr) * g.n : 0), 0);
    const movable = gs.filter((g) => !g.locked && g.best && g.best !== g.cur && g.bestKr - g.curKr > 500).length;
    const rows = [...gs].sort((a, b) => (b.bestKr - b.curKr) * b.n - (a.bestKr - a.curKr) * a.n).map((g) => {
      const queued = sentAssign.get(`${g.town}:${g.asset}`);
      const chips = PRODUCTS.map((p) => {
        const v = g.est[p]; const ok = v !== null && v !== undefined; const on = g.cur === p;
        const cls = ['chip', on ? 'on' : '', ok && g.best === p ? 'best' : '', queued === p && !on ? 'next' : ''].filter(Boolean).join(' ');
        const sub = ok ? `<span class="v ${v! < 0 ? 'neg' : 'pos'}">${signed(v!)}/site/yr</span>` : `<small>${reason(g.asset, p, s)}</small>`;
        const tag = on ? ' · now' : queued === p ? ' · next month' : ok && g.best === p ? ' · best' : '';
        return `<button class="${cls}" data-assign="${g.town}:${g.asset}:${p}" ${!ok || g.locked || on ? 'disabled' : ''} title="${esc(PRODUCT_LABEL[p])}">${CHIP_LABEL[p]}<small>${tag.slice(3)}</small>${sub}</button>`;
      }).join('');
      const gap = g.best && g.best !== g.cur ? Math.max(0, g.bestKr - g.curKr) * g.n : 0;
      return `<tr><td class="l">${esc(g.name)}</td><td class="l">${short(ASSETS[g.asset].label)}${g.locked ? '<span class="lock" title="This group won capacity in a seasonal tender and is committed until the season ends.">committed</span>' : ''}</td>
        <td>${g.n}</td><td>${g.mw.toFixed(1)}</td><td class="l"><div class="chips">${chips}</div></td><td class="${gap > 500 ? 'neg' : 'zero'}">${gap > 500 ? `−${money(gap)}` : '·'}</td></tr>`;
    }).join('');
    return `<div class="lead"><div>${left > 500 ? `You are leaving about <b class="neg">${money(left)}</b> a year on the table.` : '<b class="pos">Every group serves its best product at today\'s prices.</b>'}</div>
      <button data-best ${movable ? '' : 'disabled'}>Assign all to best${movable ? ` (${movable})` : ''}</button></div>
      <div class="note">Each group serves one product at a time. A change takes effect at the start of next month. Groups that won a seasonal tender stay committed until the season ends.${s.reforms.find((r) => r.id === 'conditional')?.opened ? ' A conditional agreement pays a fixed fee with no tender, but its calls are unpaid, a missed call is fined, and every megawatt under one shrinks the local tender in that town.' : ''}</div>
      <table><tr><th class="l">Town</th><th class="l">Asset</th><th>Sites</th><th>MW</th><th class="l">Product, expected result per site per year</th><th>Left on table / yr</th></tr>${rows}</table>`;
  }

  function reading(t: Tender | undefined): string {
    if (!t) return '<div class="reading note">No tender held yet.</div>';
    const me = t.offers.find((o) => o.company === 'player');
    const rows = [...t.offers].sort((a, b) => a.bid - b.bid).map((o) => `<tr class="${o.company === 'player' ? 'me' : ''}"><td>${esc(o.company === 'player' ? 'You' : o.name)}</td><td>${o.offeredMw.toFixed(1)} MW</td><td>${pct(o.bid)}</td><td>${o.wonMw.toFixed(1)} MW</td></tr>`).join('');
    let line = '<div class="reading">You did not offer anything.</div>';
    if (me && me.offeredMw > 0.01) {
      const winners = t.offers.filter((o) => o.company !== 'player' && o.wonMw > 0.01).sort((a, b) => a.bid - b.bid);
      if (me.wonMw >= me.offeredMw - 0.01) {
        const room = t.offers.reduce((n, o) => n + o.offeredMw, 0) <= t.needMw + 0.01;
        line = `<div class="reading good">You bid ${pct(me.bid)} and won all ${me.wonMw.toFixed(1)} MW.${room && me.bid < 0.99 ? ' Less was offered than needed, so a higher bid would also have won.' : ''}</div>`;
      } else if (me.wonMw > 0.01) {
        // Say why the rest did not win: the single-supplier cap, a cheaper rival, or simply no more need.
        const cheaper = winners.filter((w) => w.bid < me.bid - 1e-9); const dearer = winners.filter((w) => w.bid >= me.bid - 1e-9); const rest = (me.offeredMw - me.wonMw).toFixed(1);
        const why = (me.cappedMw ?? 0) > 0.01 ? `No company may win more than ${Math.round(WINTER_RESERVE.maxShare * 100)}% of the need, so ${rest} MW of yours could not win at any price${dearer.length ? `, and the rest of the need went to ${esc(dearer[0].name)} at its higher bid of ${pct(dearer[0].bid)}` : ''}.`
          : cheaper.length ? `${esc(cheaper[0].name)} bid lower, ${pct(cheaper[0].bid)}, and was taken first, so ${rest} MW of yours were not needed.` : `The buyer needed no more, so ${rest} MW of yours were left over.`;
        line = `<div class="reading">You bid ${pct(me.bid)} and won ${me.wonMw.toFixed(1)} of ${me.offeredMw.toFixed(1)} MW. ${why} Megawatts that do not win earn nothing from this product this season.</div>`;
      }
      else line = `<div class="reading bad">You bid ${pct(me.bid)} and lost${winners.length ? ` to ${winners.map((w) => `${esc(w.name)} at ${pct(w.bid)}`).join(' and ')}` : ''}. Those megawatts earn nothing from this product this season.</div>`;
    }
    return `<table><tr><th>${t.year} tender</th><th>Offered</th><th title="Bid price as a share of the ceiling price: lower is cheaper">Bid</th><th>Won</th></tr>${rows || '<tr><td colspan="4" class="zero">No offers.</td></tr>'}</table>${line}`;
  }

  function tenderCard(s: Snapshot, market: 'winter' | 'local', key: string, title: string, sub: string, needMw: number, ceiling: number, myMw: number): string {
    const level = bidOf(s, market, key); const last = s.tenders?.find((t) => t.market === market && t.key === key);
    return `<div class="tender"><h4>${esc(title)}<small>${esc(sub)}</small></h4>
      <div class="kv"><span>Buyer needs</span><b>${needMw > 0 ? `${needMw.toFixed(1)} MW` : 'nothing yet'}</b></div>
      <div class="kv"><span>Ceiling price</span><b>${money(ceiling)} / MW / season</b></div>
      ${market === 'winter' ? `<div class="kv"><span>Most one company may win</span><b>${(needMw * WINTER_RESERVE.maxShare).toFixed(1)} MW</b></div><div class="kv"><span>Fjällkraft's reserve plants bid</span><b>${(() => { const inc = last?.offers.find((o) => o.company === 'incumbent'); return inc ? `${pct(inc.bid)} last time` : 'unknown, about 85%'; })()}</b></div>` : ''}
      <div class="kv"><span>You have assigned</span><b>${myMw.toFixed(1)} MW</b></div>
      <input type="range" min="30" max="100" step="1" value="${Math.round(level * 100)}" data-bid="${market}:${key}" data-ceiling="${ceiling}" data-mw="${market === 'winter' ? Math.min(myMw, needMw * WINTER_RESERVE.maxShare) : Math.min(myMw, needMw)}" aria-label="Bid as a share of the ceiling price">
      <div class="bidline"><span>Your bid</span><b data-bidtext>${bidText(level, ceiling, market === 'winter' ? Math.min(myMw, needMw * WINTER_RESERVE.maxShare) : Math.min(myMw, needMw))}</b></div>
      ${reading(last)}</div>`;
  }
  const bidText = (level: number, ceiling: number, mw: number) => `${pct(level)} · ${money(level * ceiling)} / MW${mw > 0.01 ? ` · at most ${money(level * ceiling * mw)} for ${mw.toFixed(1)} MW` : ''}`;

  function tenders(s: Snapshot, gs: Group[]): string {
    const next = `November ${s.month < 10 ? s.year : s.year + 1}`;
    const cards: string[] = [];
    for (const z of ['FM3', 'FM4'] as const) {
      const mw = gs.filter((g) => g.asset === 'industry' && g.cur === 'winter' && TOWNS.find((t) => t.id === g.town)!.zone === z).reduce((n, g) => n + g.mw, 0);
      cards.push(tenderCard(s, 'winter', z, `Winter peak reserve, zone ${z}`, 'December to February', WINTER_RESERVE.mwBoughtByZone[z], s.winterCeiling ?? 0, mw));
    }
    for (const t of s.towns) {
      const mw = gs.filter((g) => g.town === t.id && g.cur === 'local').reduce((n, g) => n + g.mw, 0);
      const had = s.tenders?.some((x) => x.market === 'local' && x.key === t.id);
      if (!t.marketOpen && mw <= 0 && !had) continue;
      const name = TOWNS.find((x) => x.id === t.id)!.name;
      cards.push(tenderCard(s, 'local', t.id, `Local market, ${name}`, t.marketOpen ? 'open this winter' : 'no market at the moment', t.marketOpen ? t.needMw : 0, t.localCeiling ?? 0, mw));
    }
    return `<div class="note">Tenders are held at the start of November; the next is in <b>${next}</b>. You offer the megawatts assigned to the product at your bid. The cheapest bids win first and are paid what they bid. A low bid wins but earns less; megawatts that lose earn nothing from that product for the season. In the winter reserve, Fjällkraft's power plants always offer the full need, so you only win what you bid below them, and their price moves a little each year.</div>
      <div class="tenders">${cards.join('')}</div>`;
  }

  function autopilot(s: Snapshot): string {
    const ap = s.player.autopilot; if (!s.player.manual) return '';
    if (!ap?.has) return '<div class="note">Tired of moving groups by hand? The <b>Market autopilot</b> research (from 2017) does it for you every month.</div>';
    return `<div class="note autop ${ap.on ? 'on' : ''}"><span><b>Market autopilot is ${ap.on ? 'on' : 'off'}.</b> ${ap.on ? 'Each month it moves every free group to the product that pays best, and into the tenders in October. A choice you make by hand lasts until its next pass. Bids are still yours to set.' : 'You assign every group yourself.'}</span><button data-auto="${ap.on ? 'off' : 'on'}">${ap.on ? 'Switch off' : 'Switch on'}</button></div>`;
  }
  function render(): void {
    root.className = isOpen ? 'open' : '';
    if (!isOpen || !snap || dragging) return;
    lastRender = performance.now();
    const s = snap; const gs = groups(s);
    for (const [k, p] of sentAssign) { const [town, asset] = k.split(':'); if (s.player.assign?.[town]?.[asset as AssetType] === p) sentAssign.delete(k); }
    const sheet = root.querySelector('.sheet'); const top = sheet ? sheet.scrollTop : 0;
    root.innerHTML = `<div class="sheet"><button class="close" data-close>Close</button><h2>Markets</h2>
      <h3>Where each asset group works</h3>${autopilot(s)}${allocation(s, gs)}
      <h3>Seasonal tenders and your bids</h3>${tenders(s, gs)}</div>`;
    const now = root.querySelector('.sheet'); if (now) now.scrollTop = top;
  }

  const assign = (town: string, asset: AssetType, product: Product): void => {
    sentAssign.set(`${town}:${asset}`, product);
    send({ type: 'act', action: { type: 'assign', town, asset, product } });
  };
  root.addEventListener('pointerdown', (e) => {
    const t = e.target as HTMLElement;
    if (t === root || t.closest('[data-close]')) { api.close(); return; }
    if (t.closest('input[type=range]')) { dragging = true; return; }
    if (!snap) return;
    const auto = t.closest<HTMLButtonElement>('button[data-auto]'); if (auto) { send({ type: 'act', action: { type: 'autoAssign', on: auto.dataset.auto === 'on' } }); return; }
    const chip = t.closest<HTMLButtonElement>('button[data-assign]');
    if (chip && !chip.disabled) { const [town, asset, product] = chip.dataset.assign!.split(':'); assign(town, asset as AssetType, product as Product); render(); return; }
    const best = t.closest<HTMLButtonElement>('button[data-best]');
    if (best && !best.disabled) { for (const g of groups(snap)) if (!g.locked && g.best && g.best !== g.cur && g.bestKr - g.curKr > 500) assign(g.town, g.asset, g.best); render(); }
  });
  // Live text while the slider moves; the bid itself is sent once, when the slider is released.
  root.addEventListener('input', (e) => {
    const r = e.target as HTMLInputElement; if (!r.dataset?.bid) return;
    const text = r.closest('.tender')?.querySelector('[data-bidtext]');
    if (text) text.textContent = bidText(Number(r.value) / 100, Number(r.dataset.ceiling), Number(r.dataset.mw));
  });
  root.addEventListener('change', (e) => {
    const r = e.target as HTMLInputElement; if (!r.dataset?.bid) return;
    const [market, key] = r.dataset.bid.split(':'); const level = Math.min(1, Math.max(0.3, Number(r.value) / 100));
    sentBids.set(r.dataset.bid, level);
    send({ type: 'act', action: { type: 'bid', market: market as 'winter' | 'local', key, level } });
    dragging = false;
  });
  const release = (): void => { if (dragging) setTimeout(() => { dragging = false; }, 0); };
  window.addEventListener('pointerup', release); window.addEventListener('pointercancel', release);

  const api = {
    open(): void { isOpen = true; render(); },
    close(): void { isOpen = false; dragging = false; render(); },
    toggle(): void { if (isOpen) api.close(); else api.open(); },
    isOpen: (): boolean => isOpen,
    update(s: Snapshot): void {
      snap = s; if (!isOpen) return;
      // Redraw at most a few times a second, and at once when a snapshot answers one of the player's actions.
      if (s.result || performance.now() - lastRender > 300) render();
    },
  };
  return api;
}
