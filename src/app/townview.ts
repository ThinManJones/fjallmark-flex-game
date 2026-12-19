// The town close-up: walk the streets of one town, meet its customers and pitch to them, pick a battery plot, and visit
// the town hall, the sports ground and the grid company. The painter is townscene.ts; this module turns a snapshot into
// what the painter shows and into the card beside the building you picked. Buttons carry data-act and go through main's onAct.
import { ASSETS, OPS, PLOTS, PRODUCT_LABEL, TOWNS, leadMonths } from '../sim/data.ts';
import { CARES, CARE_LABEL, isWoman, type Care } from '../sim/prospects.ts';
import type { ProspectView } from '../sim/sim.ts';
import { COMPANY_COLORS } from './mapview.ts';
import { marketingAction } from './marketing.ts';
import type { Snapshot, TownSnap } from './protocol.ts';
import { TownScene, layoutTown } from './townscene.ts';
import type { LotState, SceneState, SiteAsset, TownLayout } from './townTypes.ts';
import { css, esc, gvWord, icon, money } from './ui.ts';
import './townscene.css'; import './townview.css';

/** What the player says when pitching to each care. */
const PITCH: Record<Care, { label: string; say: string }> = {
  savings: { label: 'Talk money', say: 'Lower bills and a share of what the flexibility earns.' },
  comfort: { label: 'Promise no fuss', say: 'Short, rare calls they will hardly notice. Production comes first.' },
  green: { label: 'Talk about the town', say: 'Help the grid here, so the town can grow without new lines.' },
  certainty: { label: 'Offer a fixed fee', say: 'A fixed payment every month, whatever the markets do.' },
};
const KIND_LABEL: Record<SiteAsset, string> = { industry: 'Industrial site', freezer: 'Cold store', heatpump: 'Heat pumps, about 100 homes', ev: 'EV chargers, about 50' };
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const when = (h: number) => `${MONTHS[Math.min(11, Math.floor((h % 8760) / 730))]} ${2012 + Math.floor(h / 8760)}`;
const pct = (x: number) => `${Math.round(x * 100)}%`;
const PLAYER = '#e0a23a';

export interface TownView { open(town: string, lot?: string): void; close(): void; isOpen(): boolean; town(): string | null; update(s: Snapshot): void }

export function createTownView(opts: { onAct: (e: PointerEvent) => void; onClose: () => void }): TownView {
  const el = document.createElement('div'); el.id = 'townview'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', 'Town view');
  el.innerHTML = `<div class="tv-head"></div><div class="tv-scene"></div><div class="tv-card side" hidden></div><div class="tv-tip gtip pin" hidden></div>`;
  document.body.appendChild(el);
  const head = el.querySelector<HTMLElement>('.tv-head')!, host = el.querySelector<HTMLElement>('.tv-scene')!, card = el.querySelector<HTMLElement>('.tv-card')!, tip = el.querySelector<HTMLElement>('.tv-tip')!;
  let scene: TownScene | null = null; let layout: TownLayout | null = null; let townId: string | null = null; let picked: string | null = null; let hover: string | null = null; let spot: string | null = null;
  let snap: Snapshot | null = null; let cardKey = ''; let headKey = '';

  // Like a city screen: the view takes the whole window below the top bar, with the card docked on the right.
  const place = (): void => {
    const b = document.getElementById('map')?.getBoundingClientRect(); if (!b) return;
    Object.assign(el.style, { left: '0px', top: `${b.top}px`, width: '100vw', height: `${window.innerHeight - b.top}px` });
  };
  window.addEventListener('resize', () => { if (townId) place(); });
  for (const n of [head, card]) {
    n.addEventListener('pointerdown', (e) => {
      e.stopPropagation(); const t = e.target as HTMLElement;
      if (t.closest('[data-tv-close]')) { view.close(); return; }
      const g = t.closest<HTMLElement>('[data-tv-lot]'); if (g) { pick(g.dataset.tvLot!); return; }
      opts.onAct(e);
    });
    n.addEventListener('wheel', (e) => e.stopPropagation(), { passive: true });
  }
  // A row in the card that names a building lights that building up in the scene while the pointer is on it.
  const spotOn = (id: string | null): void => { if (id === spot) return; spot = id; scene?.spotlight(id); showTip(); };
  card.addEventListener('pointerover', (e) => { const r = (e.target as HTMLElement).closest<HTMLElement>('.tvrow[data-tv-lot]'); spotOn(r?.dataset.tvLot || null); });
  card.addEventListener('pointerleave', () => spotOn(null));
  window.addEventListener('keydown', (e) => {
    if (!townId || e.key !== 'Escape' || document.querySelector('.modal.open, #finance.open, #portfolio.open, #markets.open, #research.open, #guide.open, #bell.open, #menu.open, #towndlg.open')) return;
    e.stopImmediatePropagation(); if (picked) pick(null); else view.close();
  }, true);

  const town = (): TownSnap | undefined => snap?.towns.find((t) => t.id === townId);
  const spec = () => TOWNS.find((t) => t.id === townId)!;
  const prospectOf = (lot: string): ProspectView | undefined => { const [a, n] = lot.split(':'); return town()?.prospects.find((p) => p.asset === a && p.slot === Number(n)); };
  const ownerColor = (id: string | null | undefined) => (!id ? undefined : id === 'player' ? PLAYER : css(COMPANY_COLORS[id] ?? 0x999999));
  const ownerName = (id: string) => snap?.companies.find((c) => c.id === id)?.name ?? id;

  function pick(lot: string | null): void {
    picked = lot; scene?.select(lot); cardKey = ''; if (snap) render(snap);
  }
  function sceneState(s: Snapshot, t: TownSnap): SceneState {
    const lots: Record<string, LotState> = {};
    for (const p of t.prospects) {
      const st: LotState = {}; if (p.owner) { st.owner = ownerColor(p.owner); st.mine = p.owner === 'player'; st.active = t.activeNow && !p.pending; }
      if (p.pending && p.owner === 'player') { const q = s.player.pipeline.filter((x) => x.town === t.id && x.asset === p.asset).sort((a, b) => a.readyHour - b.readyHour)[0]; st.progress = q ? Math.max(0.05, Math.min(0.95, (s.hour - q.startHour) / Math.max(1, q.readyHour - q.startHour))) : 0.5; }
      else if (p.pending) st.progress = 0.5;
      if (!p.owner && p.coolUntil) st.dim = true;
      if (!p.owner && p.last === 'later' && !p.block) st.badge = '!';
      lots[`${p.asset}:${p.slot}`] = st;
    }
    const onOrder = s.player.pipeline.filter((x) => x.town === t.id && x.asset === 'battery').reduce((n, q) => n + q.count, 0);
    let pend = onOrder;
    t.plots.forEach((pl, i) => {
      if (!pl.mine) { if (pl.block === 'plot full') lots[`plot:${i}`] = { dim: true }; return; }
      // The newest orders sit on the cheapest plots, which is where a fresh order most often goes; good enough for scaffolding.
      const waiting = Math.min(pend, pl.mine); pend -= waiting;
      lots[`plot:${i}`] = { owner: PLAYER, mine: true, badge: String(Math.min(9, pl.mine)), progress: waiting >= pl.mine ? 0.5 : undefined, active: t.activeNow };
    });
    const load = t.demandMw / t.limitMw;
    lots.substation = { badge: t.marketOpen || t.localAnnounced ? 'kr' : undefined, active: t.activeNow };
    lots.gridoffice = { badge: t.conditionalOffered && !t.marketOpen ? '!' : undefined };
    const day = Math.floor((s.hour % 8760) / 24);
    return { lots, loading: load, marketOpen: t.marketOpen, hourOfDay: s.hour % 24, month: Math.min(11, Math.floor(day / 30.42)) };
  }

  function renderHead(s: Snapshot, t: TownSnap): void {
    const sp = spec(); const load = t.demandMw / t.limitMw; const mk = s.player.marketing?.[t.id];
    const visits = Math.max(0, s.player.recruitsLeft) + (mk?.doors ?? 0);
    const market = t.activeNow ? '<i class="hot">flexibility called now</i>' : t.marketOpen ? `<i class="mk">local market open · ${t.needMw.toFixed(1)} MW</i>` : t.localAnnounced ? `<i class="mk">tender 1 Nov · ${t.needMw.toFixed(1)} MW</i>` : '';
    const key = `${t.id}|${Math.round(load * 50)}|${market}|${visits}|${Math.round(t.goodwill * 100)}`; if (key === headKey) return; headKey = key;
    head.innerHTML = `<div class="tvt">${icon('town')}<b>${esc(sp.name)}</b><span class="chips"><i>Zone ${sp.zone}</i><i title="How much the grid here pays for cutting peaks">grid value ${gvWord(t.gridValue)}</i>${market}</span></div>
      <div class="tvg" title="Transformer loading now"><span>Transformer</span><span class="gauge"><i class="${load > 1 ? 'over' : load > 0.85 ? 'warn' : ''}" style="width:${Math.min(100, (load / 1.25) * 100).toFixed(0)}%"></i><u></u></span><b>${pct(load)}</b></div>
      <div class="tvv" title="Customer visits your team can make this month, door-to-door included"><span>Visits left</span><b class="${visits ? '' : 'neg'}">${visits}</b></div>
      <button class="tvx" data-tv-close title="Back to the map (Esc)">${icon('x')}<span>Map</span></button>`;
  }

  /** A small painted bust for the person you talk to: coat and hair colours come from the name, so the same person always looks the same. */
  function portrait(name: string): string {
    let h = 7; for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
    const bit = (k: number, n: number) => Math.floor(h / n ** k) % n;
    const coat = ['#3f5f7a', '#7a4f45', '#4e6b52', '#6b5a7e', '#8a7140', '#3f6166', '#5a5f68'][bit(0, 7)];
    const skin = ['#f0d0b0', '#e2b48e', '#c99470', '#a8734f'][bit(1, 4)];
    const hair = ['#2b2420', '#5a3c26', '#9a6e3c', '#c9a46a', '#8e8a86', '#d8d4cc'][bit(2, 6)];
    // Women: long, bun or bob; men: short, thinning or cropped, sometimes a beard.
    const woman = isWoman(name); const style = woman ? [1, 2, 5][bit(3, 3)] : [0, 3, 4][bit(3, 3)];
    const beard = !woman && bit(4, 3) === 0, glasses = bit(5, 4) === 0;
    const sky = ['#5d7f86', '#6f7f63', '#7c6f5f', '#5f6f86'][bit(6, 4)];
    const shade = 'rgba(80,40,20,.28)';
    const back = style === 5 ? `<path d="M20.5 27C19.5 13 44.5 13 43.5 27L44.5 38.5Q32 41 19.5 38.5Z" fill="${hair}"/>` : style === 1 ? `<path d="M20 27C19 12 45 12 44 27L46 46H18Z" fill="${hair}"/>` : style === 2 ? `<circle cx="32" cy="15.5" r="5.5" fill="${hair}"/>` : '';
    const top = style === 0 ? `<path d="M21.6 26C20.5 13.5 43.5 13.5 42.4 26C41 21 37.5 18.8 31 19.6C27.5 20 24 22 21.6 26Z" fill="${hair}"/>`
      : style === 1 || style === 5 ? `<path d="M21.5 27C22 15 42 15 42.5 27C40 20.5 35 19.5 31.5 20C27 20.5 24 23 21.5 27Z" fill="${hair}"/>`
      : style === 2 ? `<path d="M21.8 25C22 15.5 42 15.5 42.2 25C39 20.5 25 20.5 21.8 25Z" fill="${hair}"/>`
      : style === 3 ? `<path d="M21.4 30C20.6 24 21.5 21 23.6 19.6L24.4 27ZM42.6 30C43.4 24 42.5 21 40.4 19.6L39.6 27Z" fill="${hair}"/>`
      : `<path d="M21.6 26.5C20.8 15 43.2 15 42.4 26.5C40.5 22 37 20.6 32 20.6S23.5 22 21.6 26.5Z" fill="${hair}"/>`;
    return `<svg class="face" viewBox="0 0 64 64" aria-hidden="true"><defs><radialGradient id="pb${h}" cx="40%" cy="30%" r="75%"><stop offset="0" stop-color="${sky}"/><stop offset="1" stop-color="#16201e"/></radialGradient><clipPath id="pc${h}"><circle cx="32" cy="32" r="29"/></clipPath></defs>
      <circle cx="32" cy="32" r="31" fill="#0b1110"/><g clip-path="url(#pc${h})"><rect width="64" height="64" fill="url(#pb${h})"/>${back}
      <path d="M6 66C7 51 17 45 32 45S57 51 58 66Z" fill="${coat}"/><path d="M27.5 37h9v9.5l-4.5 3-4.5-3Z" fill="${skin}"/><path d="M27.5 41.5q4.5 2.5 9 0v-3h-9Z" fill="${shade}"/>
      <path d="M25 45.5l7 9 7-9-3.5-1-3.5 5-3.5-5Z" fill="#efe6cf"/><path d="M25 45.5l7 9-3 5-7-12Zm14 0l-7 9 3 5 7-12Z" fill="#0003"/>
      <circle cx="21.8" cy="29" r="2.6" fill="${skin}"/><circle cx="42.2" cy="29" r="2.6" fill="${skin}"/><ellipse cx="32" cy="28" rx="10.2" ry="12" fill="${skin}"/>
      <path d="M32 40c-5.5 0-9.5-4-10.1-9.5 2 5 5.5 7.5 10.1 7.5s8.1-2.5 10.1-7.5C41.5 36 37.5 40 32 40Z" fill="${shade}"/>
      ${beard ? `<path d="M22 29.5C22.5 41.5 41.5 41.5 42 29.5C40 36.5 37 37.6 32 37.6S24 36.5 22 29.5Z" fill="${hair}"/>` : ''}
      <circle cx="27.6" cy="28.6" r="1.25" fill="#231a14"/><circle cx="36.4" cy="28.6" r="1.25" fill="#231a14"/>
      <path d="M25.6 25.4q2-1.1 4-.3M34.4 25.1q2-.8 4 .3" stroke="${hair === '#d8d4cc' ? '#8e8a86' : hair}" stroke-width="1.2" fill="none" stroke-linecap="round"/>
      <path d="M32 29.5l-1.2 3.3h2" stroke="rgba(90,50,30,.45)" stroke-width="1" fill="none" stroke-linecap="round"/>
      <circle cx="26.3" cy="32.6" r="2" fill="#e07a6a" opacity=".22"/><circle cx="37.7" cy="32.6" r="2" fill="#e07a6a" opacity=".22"/>
      <path d="M29 35.4q3 2 6 0" stroke="#8a4a3a" stroke-width="1.2" fill="none" stroke-linecap="round"/>
      ${glasses ? '<g fill="none" stroke="#2a2522" stroke-width="1.1"><circle cx="27.6" cy="28.6" r="3.2"/><circle cx="36.4" cy="28.6" r="3.2"/><path d="M30.8 28.4h2.4"/></g>' : ''}
      ${top}</g><circle cx="32" cy="32" r="29.5" fill="none" stroke="var(--gold)" stroke-width="2.2"/><circle cx="32" cy="32" r="31.2" fill="none" stroke="#000" stroke-opacity=".6" stroke-width="1.2"/></svg>`;
  }

  function siteCard(s: Snapshot, t: TownSnap, p: ProspectView): string {
    const A = ASSETS[p.asset]; const est = t.estimate[p.asset];
    const top = `<div class="tvc-h">${icon(p.asset, 'aico')}<div><h3>${esc(p.name)}</h3><span>${KIND_LABEL[p.asset]} · ${A.mw} MW</span></div></div>
      <div class="who">${portrait(p.contact)}<div class="say"><div class="nm"><b>${esc(p.contact)}</b><span>${esc(p.role)}</span></div><q>${esc(p.line)}</q></div></div>`;
    if (p.owner && p.owner !== 'player') return `${top}<div class="tvs" style="--c:${ownerColor(p.owner)}">With <b>${esc(ownerName(p.owner))}</b>${p.pending ? ', still qualifying' : ''}.</div>
      <button class="wide" data-act="dlg:poach:${t.id}">${icon('handshake')}Make an offer to win them over</button>`;
    if (p.owner === 'player') {
      const prod = s.player.assign[t.id]?.[p.asset]; const perf = s.player.perf[t.id]?.[p.asset];
      const q = s.player.pipeline.filter((x) => x.town === t.id && x.asset === p.asset).sort((a, b) => a.readyHour - b.readyHour)[0];
      // Until something in this group has qualified there is nothing to place in a market yet.
      const live = (t.holdings.player?.[p.asset] ?? 0) > 0;
      return `${top}<div class="tvs" style="--c:${PLAYER}">${p.pending ? `Your customer, in qualification${q ? `, running from ${when(q.readyHour)}` : ''}.` : 'Your customer.'}</div>
        ${live ? `<div class="kv"><span>Serves</span><b>${prod ? PRODUCT_LABEL[prod] : '–'}</b><span>${esc(KIND_LABEL[p.asset].split(',')[0])} group here, this year</span><b class="${(perf?.thisYear ?? 0) < 0 ? 'neg' : 'pos'}">${money(perf?.thisYear ?? 0)}</b></div>
        <button class="wide" data-act="markets">${icon('markets')}Choose what the group serves</button>` : '<div class="tvs">Once they have qualified you choose which market they serve, in Markets.</div>'}`;
    }
    const known = !!p.odds; const blocked = p.block;
    const mood = p.interest >= 0.6 ? 'keen' : p.interest >= 0.4 ? 'open' : 'wary';
    const last = p.last === 'later' ? `<div class="tvs warn">They asked you to come back${p.block ? '' : ' now that a new month has started'}.</div>` : p.last === 'no' && p.coolUntil ? `<div class="tvs bad">They said no. Not ready to see you again until ${when(p.coolUntil)}.</div>` : '';
    const angles = CARES.map((c) => {
      const o = p.odds?.[c]; const best = known && p.care === c;
      return `<button class="pitch${best ? ' best' : ''}" data-act="pitch:${t.id}:${p.asset}:${p.slot}:${c}" ${blocked ? 'disabled' : ''} title="${esc(PITCH[c].say)}"><b>${PITCH[c].label}</b><small>${known && o !== undefined ? `${pct(o)} yes` : esc(PITCH[c].say.split('.')[0])}</small></button>`;
    }).join('');
    const reveal = known ? `<div class="care">Cares about: <b>${CARE_LABEL[p.care!]}</b></div>` : `<div class="care dim">You have not met them yet. What they say is your best clue, or hire a sales person to read people.</div>`;
    return `${top}${last}<div class="kv"><span>Worth to you</span><b class="${est < 0 ? 'neg' : 'pos'}">~${money(est)}/yr</b><span>Signing fee</span><b>${money(p.fee)}</b><span>Ready</span><b>~${leadMonths(p.asset, s.year)} months after yes</b><span>Mood</span><b>${mood}</b></div>
      ${reveal}<div class="pitches">${angles}</div>${blocked ? `<div class="tvs dim">${esc(blocked === 'no visits left this month' ? 'No visits left this month. Door-to-door at the town hall adds four.' : blocked === 'not ready to see you' ? `Not ready to see you until ${when(p.coolUntil ?? s.hour)}.` : blocked[0].toUpperCase() + blocked.slice(1) + '.')}</div>` : '<div class="fine">A visit uses one of this month\'s visits, whatever they answer. The fee is paid only on a yes.</div>'}`;
  }
  function plotCard(s: Snapshot, t: TownSnap, i: number): string {
    const P = PLOTS[i]; const v = t.plots[i]; const me = s.companies[0]; const price = s.player.batteryPrice + v.cable;
    const why = me.bankrupt ? 'bankrupt' : v.block;
    const net = t.estimate.battery - v.lease;
    const top = `<div class="tvc-h">${icon('battery', 'aico')}<div><h3>${esc(P.name)}</h3><span>Battery plot ${i + 1} · room for ${v.cap}</span></div></div>`;
    const queue = v.months - leadMonths('battery', s.year) - P.months;
    return `${top}<div class="kv"><span>Land lease</span><b>${money(v.lease)}/yr per battery</b><span>Cable to the substation</span><b>${v.cable ? money(v.cable) : 'none needed'}</b><span>Running after</span><b>~${v.months} months</b><span>Worth to you</span><b class="${net < 0 ? 'neg' : 'pos'}">~${money(net)}/yr after lease</b><span>Yours on this plot</span><b>${v.mine} of ${v.cap}</b></div>
      <div class="fine">${queue > 0 ? `The transformer here is strained, so the grid company studies each connection first: ${queue} of those months are its queue. Goodwill shortens it.` : 'The grid company can connect here without a study.'}</div>
      ${!s.fastOpen ? '<div class="tvs warn">A battery earns little before the fast reserve opens.</div>' : ''}
      <button class="wide" data-calm data-act="battery:${t.id}:${i}" ${why ? 'disabled' : ''} data-risk="${esc(`A 1 MW battery on ${P.name.toLowerCase()} in ${spec().name}: ${money(price)} now, ${money(v.lease)} a year in lease, running in ~${v.months} months.`)}">${icon('battery')}${why ? esc(why) : `Order a battery here · ${money(price)}`}</button>
      ${v.mine && (t.holdings.player?.battery ?? 0) > 0 ? `<button class="wide" data-calm data-act="sell:${t.id}:${i}" data-risk="${esc(`Sell one battery from this plot for ${money(s.player.batteryResale)}?`)}">Sell one from this plot · ${money(s.player.batteryResale)}</button>` : ''}`;
  }
  function rivalBatteries(t: TownSnap): string {
    const r = Object.entries(t.holdings).filter(([id, h]) => id !== 'player' && h.battery > 0).map(([id, h]) => `<b style="color:${ownerColor(id)}">${esc(ownerName(id))}</b> ${h.battery}`);
    return r.length ? `<div class="tvs">Rival batteries here: ${r.join(', ')}.</div>` : '';
  }
  function placeCard(s: Snapshot, t: TownSnap, lot: string): string {
    const load = t.demandMw / t.limitMw;
    if (lot === 'substation') return `<div class="tvc-h">${icon('lensLoading', 'aico')}<div><h3>Substation</h3><span>${t.limitMw.toFixed(0)} MW transformer</span></div></div>
      <div class="kv"><span>Load now</span><b class="${load > 1 ? 'neg' : ''}">${t.demandMw.toFixed(0)} MW (${pct(load)})</b><span>Peak last year</span><b>${pct(t.stress)}</b><span>Grid value</span><b>${gvWord(t.gridValue)}</b>${t.reinforceYear ? `<span>New transformer</span><b class="warnc">${t.reinforceYear}</b>` : ''}</div>
      ${rivalBatteries(t)}<div class="fine">The harder this transformer works at its peak, the more your customers here earn for easing it.</div>
      ${t.marketOpen || t.localAnnounced ? `<div class="tvs">${t.marketOpen ? 'The local flexibility market is open this winter' : 'A local tender closes on 1 November'}: ${t.needMw.toFixed(1)} MW wanted.</div><button class="wide" data-act="markets">${icon('markets')}Bid in Markets</button>` : ''}`;
    if (lot === 'gridoffice') return `<div class="tvc-h">${icon('handshake', 'aico')}<div><h3>Grid company office</h3><span>The people who run the local grid</span></div></div>
      <div class="kv"><span>Goodwill</span><b>${pct(t.goodwill)}</b><span>Peak-shaving bonus</span><b class="pos">+${Math.round(t.goodwill * OPS.request.tariffBonusAtFullGoodwill * 100)}%</b><span>Local market</span><b>${t.marketOpen ? `open, ${t.needMw.toFixed(1)} MW` : t.localAnnounced ? 'tender 1 Nov' : 'none'}</b><span>Conditional deals</span><b>${t.conditionalOffered ? 'offered' : 'not here'}</b></div>
      ${marketingAction(s, t.id, 'partner')}${t.marketOpen || t.localAnnounced || t.conditionalOffered ? `<button class="wide" data-act="markets">${icon('markets')}Tenders and agreements in Markets</button>` : ''}`;
    if (lot === 'townhall') return `<div class="tvc-h">${icon('town', 'aico')}<div><h3>Town hall</h3><span>Where the town talks things over</span></div></div>${marketingAction(s, t.id, 'meeting')}${marketingAction(s, t.id, 'doors')}`;
    return `<div class="tvc-h">${icon('rivals', 'aico')}<div><h3>Sports ground</h3><span>Home of the local club</span></div></div>${marketingAction(s, t.id, 'sponsor')}`;
  }
  /** With nothing picked: who is in town, and where to start. */
  function overview(s: Snapshot, t: TownSnap): string {
    const free = t.prospects.filter((p) => !p.owner && s.year >= ASSETS[p.asset].firstYear); const mine = t.prospects.filter((p) => p.owner === 'player').length;
    const back = free.filter((p) => p.last === 'later' && !p.block);
    const row = (p: ProspectView) => `<button class="tvrow" data-tv-lot="${p.asset}:${p.slot}">${icon(p.asset, 'aico')}<span><b>${esc(p.name)}</b><small>${esc(p.contact)} · ~${money(t.estimate[p.asset])}/yr</small></span>${p.odds ? `<em>${pct(Math.max(...Object.values(p.odds)))}</em>` : ''}</button>`;
    const best = [...free].filter((p) => !p.block || p.block === 'no visits left this month').sort((a, b) => t.estimate[b.asset] - t.estimate[a.asset]).slice(0, 4);
    return `<div class="tvc-h">${icon('town', 'aico')}<div><h3>${esc(spec().name)}</h3><span>${mine} of your customers · ${free.length} not signed by anyone</span></div></div>
      ${back.length ? `<h4>Asked you to come back</h4>${back.map(row).join('')}` : ''}${best.length ? `<h4>Worth a visit</h4>${best.map(row).join('')}` : '<div class="fine">Every customer here has signed with someone.</div>'}
      <div class="fine">Click a building to meet the people inside. Battery plots are by the substation; the town hall, sports ground and grid office are where you meet the town.</div>`;
  }
  function render(s: Snapshot): void {
    const t = town(); if (!t || !scene) return;
    scene.update(sceneState(s, t)); renderHead(s, t);
    const lot = picked; const p = lot && lot.includes(':') && !lot.startsWith('plot') ? prospectOf(lot) : undefined;
    const html = !lot ? overview(s, t) : p ? siteCard(s, t, p) : lot.startsWith('plot:') ? plotCard(s, t, Number(lot.split(':')[1])) : placeCard(s, t, lot);
    const body = `${lot ? `<button class="back" data-tv-lot="" title="Back to the town overview">${icon('x')}</button>` : ''}${html}`;
    if (body !== cardKey) { const top = card.scrollTop; card.innerHTML = body; card.scrollTop = top; cardKey = body; if (spot && !card.querySelector(`.tvrow[data-tv-lot="${spot}"]`)) spotOn(null); }
    card.hidden = false;
  }
  scene = null;
  const view: TownView = {
    open(id, lot) {
      if (townId !== id) { townId = id; layout = layoutTown(TOWNS.find((t) => t.id === id)!); scene?.destroy(); host.innerHTML = ''; scene = new TownScene(host); scene.show(layout);
        scene.onPick((l) => pick(l === picked ? null : l));
        scene.onHover((l) => { hover = l; showTip(); }); }
      el.classList.add('open'); place(); picked = null; pick(lot ?? null); headKey = '';
      if (snap) render(snap);
    },
    close() { if (!townId) return; el.classList.remove('open'); townId = null; picked = null; spot = null; scene?.destroy(); scene = null; host.innerHTML = ''; tip.hidden = true; opts.onClose(); },
    isOpen: () => !!townId, town: () => townId,
    update(s) { snap = s; if (townId) render(s); },
  };
  // Hover: a one-line name tag above the building.
  function showTip(): void {
    const on = spot ?? hover;
    if (!on || !scene || !townId) { tip.hidden = true; return; }
    const r = scene.screenRect(on); const t = town(); if (!r || !t) { tip.hidden = true; return; }
    const p = on.includes(':') && !on.startsWith('plot') ? prospectOf(on) : undefined;
    const text = p ? `${p.name}${p.owner ? ` · ${p.owner === 'player' ? 'yours' : ownerName(p.owner)}` : ''}` : on.startsWith('plot') ? 'Battery plot' : on === 'substation' ? 'Substation' : on === 'gridoffice' ? 'Grid company office' : on === 'townhall' ? 'Town hall' : 'Sports ground';
    tip.textContent = text; tip.hidden = false;
    const hr = host.getBoundingClientRect(), er = el.getBoundingClientRect();
    const half = tip.offsetWidth / 2 + 8; tip.style.left = `${hr.left - er.left + Math.min(Math.max(r.x + r.w / 2, half), hr.width - half)}px`; tip.style.top = `${hr.top - er.top + r.y - 60}px`;
  }
  return view;
}
