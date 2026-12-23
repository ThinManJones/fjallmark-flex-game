// The town close-up: walk the streets of one town, meet its customers and pitch to them, pick a battery plot, and visit
// the town hall, the sports ground and the grid company. The painter is townscene.ts; this module turns a snapshot into
// what the painter shows and into the card beside the building you picked. Buttons carry data-act and go through main's onAct.
import { loc, show } from '../i18n/i18n.ts';
import { ASSETS, BATTERY_SIZES, MODULE_MW, OPS, PERKS, PITCH as ODDS, PLOTS, PRODUCT_LABEL, TOWNS, batteryOrderCost, leadMonths } from '../sim/data.ts';
import { closeBonus, visitsLeft } from '../sim/staff.ts';
import { CARES, CARE_LABEL, type Care } from '../sim/prospects.ts';
import { portrait } from './portrait.ts'; import { founderFace } from './founder.ts';
import type { ProspectView } from '../sim/sim.ts';
import { COMPANY_COLORS } from './mapview.ts';
import { marketingAction } from './marketing.ts';
import type { Snapshot, TownSnap } from './protocol.ts';
import { TownScene, layoutTown } from './townscene.ts';
import type { LotState, SceneState, SiteAsset, TownLayout } from './townTypes.ts';
import type { DsoTown } from './dsoUi.ts';
import { css, esc, gvWord, icon, money, mwOf } from './ui.ts';
import './townscene.css'; import './townview.css';

/** What the player says when pitching to each care. */
const PITCH: Record<Care, { label: string; say: string }> = {
  savings: { label: loc('Talk money'), say: loc('Lower bills and a share of what the flexibility earns.') },
  comfort: { label: loc('Promise no fuss'), say: loc('Short, rare calls they will hardly notice. Production comes first.') },
  green: { label: loc('Talk about the town'), say: loc('Help the grid here, so the town can grow without new lines.') },
  certainty: { label: loc('Offer a fixed fee'), say: loc('A fixed payment every month, whatever the markets do.') },
};
/** Towns in the town list's default order: where flexibility is worth most first. */
export const townOrder = (s: Snapshot): string[] => [...s.towns].sort((a, b) => b.gridValue - a.gridValue).map((t) => t.id);
export const chev = (d: string): string => `<svg class="chev" viewBox="0 0 10 16" aria-hidden="true"><path d="${d}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
const KIND_LABEL: Record<SiteAsset, string> = { industry: loc('Industrial site'), freezer: loc('Cold store'), genset: loc('Backup generator'), heatpump: loc('Heat pumps, about 100 homes'), ev: loc('EV chargers, about 50') };
const MONTHS = [loc('Jan'), loc('Feb'), loc('Mar'), loc('Apr'), loc('May'), loc('Jun'), loc('Jul'), loc('Aug'), loc('Sep'), loc('Oct'), loc('Nov'), loc('Dec')];
const when = (h: number) => `${MONTHS[Math.min(11, Math.floor((h % 8760) / 730))]} ${2012 + Math.floor(h / 8760)}`;
const pct = (x: number) => show(`${Math.round(x * 100)}%`);
const PLAYER = '#e0a23a';

/** Battery modules as a short badge in quarters of a MW: 1 → ¼, 6 → 1½. */
const quarters = (modules: number): string => { const w = Math.floor(modules / 4); const q = ['', '¼', '½', '¾'][modules % 4]; return w > 9 ? '9+' : `${w || !q ? w : ''}${q}`; };

export interface TownView { open(town: string, lot?: string): void; close(): void; isOpen(): boolean; town(): string | null; update(s: Snapshot): void }

export function createTownView(opts: { onAct: (e: PointerEvent) => void; onClose: () => void; onOpen?: () => void; onTown?: (id: string) => void; /** The grid company game's own town: its order of towns, header and cards. */ dso: DsoTown & { order: (s: Snapshot) => string[]; click: (e: PointerEvent) => void } }): TownView {
  const el = document.createElement('div'); el.id = 'townview'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', loc('Town view'));
  el.innerHTML = `<div class="tv-head"></div><div class="tv-scene"></div><div class="tv-card side" hidden></div><div class="tv-tip gtip pin" hidden></div>`;
  document.body.appendChild(el);
  const head = el.querySelector<HTMLElement>('.tv-head')!, host = el.querySelector<HTMLElement>('.tv-scene')!, card = el.querySelector<HTMLElement>('.tv-card')!, tip = el.querySelector<HTMLElement>('.tv-tip')!;
  let scene: TownScene | null = null; let layout: TownLayout | null = null; let townId: string | null = null; let picked: string | null = null; let hover: string | null = null; let spot: string | null = null;
  let snap: Snapshot | null = null; let cardKey = ''; let headKey = '';
  /** The sales person you chose to send (0 = a founder); unset or out of visits, the best one free goes. */
  let sender: number | undefined;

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
      const st = t.closest<HTMLElement>('[data-tv-step]'); if (st) { const id = st.dataset.tvStep!; view.open(id); opts.onTown?.(id); return; }
      const g = t.closest<HTMLElement>('[data-tv-lot]'); if (g) { pick(g.dataset.tvLot!); return; }
      const v = t.closest<HTMLElement>('[data-tv-by]'); if (v) { sender = Number(v.dataset.tvBy); cardKey = ''; if (snap) render(snap); return; }
      if (isDso()) opts.dso.click(e); else opts.onAct(e);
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

  const isDso = (): boolean => snap?.role === 'dso';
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
      if (!pl.mine) { if (pl.block === loc('plot full')) lots[`plot:${i}`] = { dim: true }; return; }
      // The newest orders sit on the cheapest plots, which is where a fresh order most often goes; good enough for scaffolding.
      const waiting = Math.min(pend, pl.mine); pend -= waiting;
      lots[`plot:${i}`] = { owner: PLAYER, mine: true, badge: quarters(pl.mine), progress: waiting >= pl.mine ? 0.5 : undefined, active: t.activeNow };
    });
    const load = t.demandMw / t.limitMw;
    lots.substation = { badge: t.marketOpen || t.localAnnounced ? 'kr' : undefined, active: t.activeNow };
    lots.gridoffice = { badge: t.conditionalOffered && !t.marketOpen ? '!' : undefined };
    const day = Math.floor((s.hour % 8760) / 24);
    return { lots, loading: load, marketOpen: t.marketOpen, hourOfDay: s.hour % 24, month: Math.min(11, Math.floor(day / 30.42)) };
  }

  function gridState(s: Snapshot, t: TownSnap): SceneState {
    const day = Math.floor((s.hour % 8760) / 24);
    return { lots: { substation: { active: t.activeNow } }, big: opts.dso.sites(s, t.id), loading: t.demandMw / t.limitMw, marketOpen: t.marketOpen, hourOfDay: s.hour % 24, month: Math.min(11, Math.floor(day / 30.42)) };
  }
  function renderHead(s: Snapshot, t: TownSnap): void {
    const grid = isDso();
    const sp = spec(); const load = t.demandMw / t.limitMw; const mk = s.player.marketing?.[t.id];
    const visits = Math.max(0, s.player.recruitsLeft) + (mk?.doors ?? 0);
    const market = t.activeNow ? loc('<i class="hot">flexibility called now</i>') : t.marketOpen ? loc`<i class="mk">local market open · ${t.needMw.toFixed(1)} MW</i>` : t.localAnnounced ? loc`<i class="mk">tender 1 Nov · ${t.needMw.toFixed(1)} MW</i>` : '';
    // Step to the neighbouring towns in the town list's order (where flex pays most first), without going back to the map.
    const order = grid ? opts.dso.order(s) : townOrder(s); const at = order.indexOf(t.id); const prev = order[(at - 1 + order.length) % order.length], next = order[(at + 1) % order.length];
    const waits = grid ? opts.dso.waiting(s, t.id).toFixed(1) : ''; const own = grid ? opts.dso.chips(s, t.id) : '';
    const key = `${waits}|${own}|${t.id}|${Math.round(load * 50)}|${market}|${visits}|${Math.round(t.goodwill * 100)}|${prev}|${next}`; if (key === headKey) return; headKey = key;
    const nm = (id: string) => esc(TOWNS.find((x) => x.id === id)!.name);
    head.innerHTML = loc`<div class="tvt"><button class="tvstep" data-tv-step="${prev}" title="Previous town: ${nm(prev)}">${chev('M7 2L2 8l5 6')}</button>${icon('town')}<b>${esc(sp.name)}</b><button class="tvstep" data-tv-step="${next}" title="Next town: ${nm(next)}">${chev('M3 2l5 6-5 6')}</button><span class="chips"><i>Zone ${sp.zone}</i>${grid ? own : loc`<i title="How much the grid here pays for cutting peaks">grid value ${gvWord(t.gridValue)}</i>${market}`}</span></div>
      <div class="tvg" title="Transformer loading now"><span>Transformer</span><span class="gauge"><i class="${load > 1 ? 'over' : load > 0.85 ? 'warn' : ''}" style="width:${Math.min(100, (load / 1.25) * 100).toFixed(0)}%"></i><u></u></span><b>${pct(load)}</b></div>
      ${grid ? loc`<div class="tvv" title="Load waiting to be connected in this town"><span>Waiting</span><b class="mwv">${waits} MW</b></div>` : loc`<div class="tvv" title="Customer visits your team can make this month, door-to-door included"><span>Visits left</span><b class="${visits ? '' : 'neg'}">${visits}</b></div>`}
      <button class="tvx" data-tv-close title="Back to the map (Esc)">${icon('x')}<span>Map</span></button>`;
  }


  /** What the contact says now: their opening line until something has happened between you, then how it went. */
  function saysNow(p: ProspectView): string {
    let h = 3; for (const ch of p.contact) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
    const one = (xs: string[]) => xs[h % xs.length];
    if (p.owner === 'player') return p.pending
      ? one([loc('Good, that is settled. When do your people come to fit the meter?'), loc('We have signed. Now show us that it works.'), loc('The board signed this morning. I hope we chose right.'), loc('Welcome aboard. Our electrician will show you where everything is.')])
      : one([loc('So far so good. Nobody here has noticed a thing.'), loc('The first payment came through. The board was pleased.'), loc('You kept your word. Come by any time.'), loc('I tell everyone at the club about you now.')]);
    if (p.owner) return one([loc`We signed with ${ownerName(p.owner)}. You would have to do better than them.`, loc`${ownerName(p.owner)} got here first. Talk to me when our contract is up.`, loc`We are with ${ownerName(p.owner)} now. They have treated us well so far.`]);
    if (p.last === 'later' && p.coolUntil) return loc('Come back next month and we can talk again.');
    if (p.last === 'later') return loc('Good to see you again. Have you thought about what we talked about?');
    if (p.last === 'no' && p.coolUntil) return p.lastFit ? one([loc('You understand what matters to us. The board just is not ready yet.'), loc('You said the right things. Ask me again when the budget is set.'), loc('I liked what I heard, but not this year. Give it some time.')]) : loc('That is not what matters to us. Give it some time.');
    if (p.last === 'no') return loc('You again. Well, I have had time to think. Go on.');
    return p.line;
  }
  function siteCard(s: Snapshot, t: TownSnap, p: ProspectView): string {
    const A = ASSETS[p.asset]; const est = t.estimate[p.asset];
    const top = loc`<div class="tvc-h">${icon(p.asset, 'aico')}<div><h3>${esc(p.name)}</h3><span>${KIND_LABEL[p.asset]} · ${A.mw} MW</span></div></div>
      <div class="who">${portrait(p.contact)}<div class="say"><div class="nm"><b>${esc(p.contact)}</b><span>${esc(p.role)}</span></div><q>${esc(saysNow(p))}</q></div></div>`;
    if (p.owner && p.owner !== 'player') return loc`${top}<div class="tvs" style="--c:${ownerColor(p.owner)}">With <b>${esc(ownerName(p.owner))}</b>${p.pending ? loc(', still qualifying') : ''}.</div>
      <button class="wide" data-act="dlg:poach:${t.id}">${icon('handshake')}Make an offer to win them over</button>`;
    if (p.owner === 'player') {
      const prod = s.player.assign[t.id]?.[p.asset]; const perf = s.player.perf[t.id]?.[p.asset];
      const q = s.player.pipeline.filter((x) => x.town === t.id && x.asset === p.asset).sort((a, b) => a.readyHour - b.readyHour)[0];
      // Until something in this group has qualified there is nothing to place in a market yet.
      const live = (t.holdings.player?.[p.asset] ?? 0) > 0;
      return `${top}<div class="tvs" style="--c:${PLAYER}">${p.pending ? loc`Your customer, in qualification${q ? loc`, running from ${when(q.readyHour)}` : ''}.` : loc('Your customer.')}</div>
        ${live ? loc`<div class="kv"><span>Serves</span><b>${prod ? PRODUCT_LABEL[prod] : '–'}</b><span>${esc(KIND_LABEL[p.asset].split(',')[0])} group here, this year</span><b class="${(perf?.thisYear ?? 0) < 0 ? 'neg' : 'pos'}">${money(perf?.thisYear ?? 0)}</b></div>
        <button class="wide" data-act="markets">${icon('markets')}Choose what the group serves</button>` : loc('<div class="tvs">Once they have qualified you choose which market they serve, in Markets.</div>')}`;
    }
    const known = !!p.odds; const blocked = p.block;
    const mood = p.interest >= 0.6 ? 'keen' : p.interest >= 0.4 ? 'open' : 'wary';
    const last = p.last === 'later' ? loc`<div class="tvs warn">They asked you to come back${p.block ? '' : loc(' now that a new month has started')}.</div>` : p.last === 'no' && p.coolUntil ? loc`<div class="tvs bad">${p.lastFit ? loc('Right pitch, but they said no this time') : loc('They said no')}. Not ready to see you again until ${when(p.coolUntil)}.</div>` : '';
    // Who goes: your sales people with visits left (best for this customer first), or a founder. Their skill moves the odds.
    const sales = s.player.team.filter((m) => m.role === 'sales');
    const doors = s.player.marketing?.[t.id]?.doors ?? 0; const own = s.player.foundersLeft + doors;
    const crew = [...sales.filter((m) => visitsLeft(m) > 0).map((m) => ({ id: m.id, name: m.name ?? loc('Sales person'), bonus: closeBonus(m, p.asset), left: visitsLeft(m), knack: m.knack === p.asset })).sort((a, b) => b.bonus - a.bonus),
      ...(own > 0 ? [{ id: 0, name: s.player.founder?.name ?? loc('Founder'), bonus: s.player.founder ? PERKS[s.player.founder.perk].close ?? 0 : 0, left: own, knack: false }] : [])];
    const goes = crew.find((v) => v.id === sender) ?? crew[0];
    const oddsFor = (c: Care): number | undefined => (p.baseOdds && goes ? Math.min(ODDS.maxYes, Math.max(ODDS.minYes, p.baseOdds[c] + goes.bonus)) : p.odds?.[c]);
    const who = sales.length && crew.length ? loc`<div class="tvwho"><span class="lb">Who goes</span><div class="vis-row">${crew.map((v) => loc`<button class="vis${v === goes ? ' on' : ''}" data-tv-by="${v.id}" title="${esc(v.id ? loc`${v.name}: ${v.bonus ? loc`+${Math.round(v.bonus * 100)}% on the chance of a yes` : loc('no edge here')}${v.knack ? loc`, knows ${KIND_LABEL[p.asset].split(',')[0].toLowerCase()} best` : ''}. ${v.left} ${v.left === 1 ? 'visit' : 'visits'} left this month.` : loc`${s.player.founder ? loc`${v.name}, the founder, or the door-to-door team` : loc('A founder or the door-to-door team')}: ${v.bonus ? loc`+${Math.round(v.bonus * 100)}% on the chance of a yes` : loc('no closing edge')}. ${v.left} ${v.left === 1 ? 'visit' : 'visits'} left.`)}">${v.id ? portrait(v.name) : s.player.founder ? founderFace(s.player.founder) : `<span class="face fd">${icon('who')}</span>`}<span><b>${esc(v.name.split(' ')[0])}</b><small>${v.bonus ? show(`+${Math.round(v.bonus * 100)}%`) : '+0'}${v.knack ? ' ★' : ''} · ${v.left} left</small></span></button>`).join('')}</div></div>` : '';
    const angles = CARES.map((c) => {
      const o = oddsFor(c); const best = known && p.care === c;
      // The label alone names the pitch; the tooltip holds the full sentence, so the two never repeat each other.
      return `<button class="pitch${best ? ' best' : ''}" data-act="pitch:${t.id}:${p.asset}:${p.slot}:${c}${goes ? `:${goes.id}` : ''}" ${blocked ? 'disabled' : ''} title="${esc(PITCH[c].say)}"><b>${PITCH[c].label}</b>${known && o !== undefined ? loc`<small><span class="odds" role="img" aria-label="${pct(o)} chance of a yes"><i style="width:${Math.round(o * 100)}%"></i></span></small>` : ''}</button>`;
    }).join('');
    const reveal = known ? loc`<div class="care">Cares about: <b>${CARE_LABEL[p.care!]}</b></div>` : loc`<div class="care dim">You have not met them yet. What they say is your best clue, or hire a sales person who reads people.</div>`;
    return loc`${top}${last}<div class="kv"><span>Worth to you</span><b class="${est < 0 ? 'neg' : 'pos'}">~${money(est)}/yr</b><span>Signing fee</span><b>${money(p.fee)}</b><span>Ready</span><b>~${leadMonths(p.asset, s.year)} months after yes</b><span>Mood</span><b>${mood}</b></div>
      ${reveal}${who}<div class="pitches">${angles}</div>${blocked === loc('not ready to see you') && last ? '' : blocked ? `<div class="tvs dim">${esc(blocked === loc('no visits left this month') ? loc('No visits left this month. Door-to-door at the town hall adds four.') : blocked === loc('not ready to see you') ? loc`Not ready to see you until ${when(p.coolUntil ?? s.hour)}.` : blocked[0].toUpperCase() + blocked.slice(1) + '.')}</div>` : loc('<div class="fine">A visit uses one of this month\'s visits, whatever they answer. The fee is paid only on a yes.</div>')}`;
  }
  function plotCard(s: Snapshot, t: TownSnap, i: number): string {
    const P = PLOTS[i]; const v = t.plots[i]; const me = s.companies[0]; const p = s.player;
    const perMw = t.estimate.battery / MODULE_MW; const net = perMw - v.lease;
    const top = loc`<div class="tvc-h">${icon('battery', 'aico')}<div><h3>${esc(P.name)}</h3><span>Battery plot ${i + 1} · room for ${mwOf(v.cap)}</span></div></div>`;
    const queue = v.months - leadMonths('battery', s.year) - P.months;
    const sizes = BATTERY_SIZES.map((z) => {
      const price = batteryOrderCost(s.year, z.modules) + z.modules * MODULE_MW * v.cable;
      const why = me.bankrupt ? loc('bankrupt') : v.block && v.block !== loc('plot full') && v.block !== loc('no credit') ? v.block : v.mine + z.modules > v.cap ? loc('no room') : me.cash - price < -p.creditLimit ? loc('no credit') : '';
      const risk = loc`A ${mwOf(z.modules)} battery on ${P.name.toLowerCase()} in ${spec().name}: ${money(price)} now, ${money(v.lease * z.modules * MODULE_MW)} a year in lease, running in ~${v.months} months.`;
      return `<button class="bsz" data-calm data-act="battery:${t.id}:${i}:${z.modules}" ${why ? 'disabled' : ''} data-risk="${esc(risk)}" data-confirm="${esc(loc`Press again to buy · ${money(price)}`)}" title="${esc(z.priceFactor > 1 ? loc('Small batteries cost more per MW') : z.priceFactor < 1 ? loc('A bulk order: cheapest per MW') : loc('The usual size'))}"><b>${z.label}</b><span>${mwOf(z.modules)}</span><small class="${why ? 'neg' : ''}">${why ? esc(why) : money(price)}</small></button>`;
    }).join('');
    const held = Math.min(v.mine, t.holdings.player?.battery ?? 0); const sell = Math.min(held, 4);
    return loc`${top}<div class="kv"><span>Land lease</span><b>${money(v.lease)}/yr per MW</b><span>Cable to the substation</span><b>${v.cable ? loc`${money(v.cable)} per MW` : loc('none needed')}</b><span>Running after</span><b>~${v.months} months</b><span>Worth per MW, after lease</span><b class="${net < 0 ? 'neg' : 'pos'}">~${money(net)}/yr</b><span>Yours on this plot</span><b>${mwOf(v.mine)} of ${mwOf(v.cap)}</b></div>
      <div class="fine">${queue > 0 ? loc`The transformer here is strained, so the grid company studies each connection first: ${queue} of those months are its queue. Goodwill shortens it.` : loc('The grid company can connect here without a study.')}</div>
      ${!s.fastOpen ? loc('<div class="tvs warn">A battery earns little before the frequency reserve opens.</div>') : ''}
      <h4>Order a battery</h4><div class="bsizes">${sizes}</div>
      ${sell ? loc`<button class="wide" data-calm data-act="sell:${t.id}:${i}:${sell}" data-confirm="Press again to sell" data-risk="${esc(loc`Sell ${mwOf(sell)} of battery from this plot for ${money(p.batteryResale * sell * MODULE_MW)}?`)}">Sell ${mwOf(sell)} from this plot · ${money(p.batteryResale * sell * MODULE_MW)}</button>` : ''}`;
  }
  function rivalBatteries(t: TownSnap): string {
    const r = Object.entries(t.holdings).filter(([id, h]) => id !== 'player' && h.battery > 0).map(([id, h]) => `<b style="color:${ownerColor(id)}">${esc(ownerName(id))}</b> ${mwOf(h.battery)}`);
    return r.length ? loc`<div class="tvs">Rival batteries here: ${r.join(', ')}.</div>` : '';
  }
  function placeCard(s: Snapshot, t: TownSnap, lot: string): string {
    const load = t.demandMw / t.limitMw;
    if (lot === 'substation') return loc`<div class="tvc-h">${icon('lensLoading', 'aico')}<div><h3>Substation</h3><span>${t.limitMw.toFixed(0)} MW transformer</span></div></div>
      <div class="kv"><span>Load now</span><b class="${load > 1 ? 'neg' : ''}">${t.demandMw.toFixed(0)} MW (${pct(load)})</b><span>Peak last year</span><b>${pct(t.stress)}</b><span>Grid value</span><b>${gvWord(t.gridValue)}</b>${t.reinforceYear ? loc`<span>New transformer</span><b class="warnc">${t.reinforceYear}</b>` : ''}</div>
      ${rivalBatteries(t)}<div class="fine">The harder this transformer works at its peak, the more your customers here earn for easing it.</div>
      ${t.marketOpen || t.localAnnounced ? loc`<div class="tvs">${t.marketOpen ? loc('The local flexibility market is open this winter') : loc('A local tender closes on 1 November')}: ${t.needMw.toFixed(1)} MW wanted.</div><button class="wide" data-act="markets">${icon('markets')}Bid in Markets</button>` : ''}`;
    if (lot === 'gridoffice') return loc`<div class="tvc-h">${icon('handshake', 'aico')}<div><h3>Grid company office</h3><span>The people who run the local grid</span></div></div>
      <div class="kv"><span>Goodwill</span><b>${pct(t.goodwill)}</b><span>Peak-shaving bonus</span><b class="pos">+${Math.round(t.goodwill * OPS.request.tariffBonusAtFullGoodwill * 100)}%</b><span>Local market</span><b>${t.marketOpen ? loc`open, ${t.needMw.toFixed(1)} MW` : t.localAnnounced ? loc('tender 1 Nov') : loc('none')}</b><span>Conditional deals</span><b>${t.conditionalOffered ? loc('offered') : loc('not here')}</b></div>
      ${marketingAction(s, t.id, 'partner')}${t.marketOpen || t.localAnnounced || t.conditionalOffered ? loc`<button class="wide" data-act="markets">${icon('markets')}Tenders and agreements in Markets</button>` : ''}`;
    if (lot === 'townhall') return loc`<div class="tvc-h">${icon('town', 'aico')}<div><h3>Town hall</h3><span>Where the town talks things over</span></div></div>${marketingAction(s, t.id, 'meeting')}${marketingAction(s, t.id, 'doors')}`;
    return loc`<div class="tvc-h">${icon('rivals', 'aico')}<div><h3>Sports ground</h3><span>Home of the local club</span></div></div>${marketingAction(s, t.id, 'sponsor')}`;
  }
  /** With nothing picked: who is in town, and where to start. */
  function overview(s: Snapshot, t: TownSnap): string {
    const free = t.prospects.filter((p) => !p.owner && s.year >= ASSETS[p.asset].firstYear); const mine = t.prospects.filter((p) => p.owner === 'player').length;
    const back = free.filter((p) => p.last === 'later' && !p.block);
    const row = (p: ProspectView) => loc`<button class="tvrow" data-tv-lot="${p.asset}:${p.slot}">${icon(p.asset, 'aico')}<span><b>${esc(p.name)}</b><small>${esc(p.contact)} · ~${money(t.estimate[p.asset])}/yr</small></span>${p.odds ? (() => { const o = Math.max(...Object.values(p.odds)); return loc`<span class="rodds" role="img" aria-label="${pct(o)} chance of a yes" title="Chance of a yes with your best pitch and visitor"><i style="width:${Math.round(o * 100)}%"></i></span>`; })() : ''}</button>`;
    const best = [...free].filter((p) => !back.includes(p) && (!p.block || p.block === loc('no visits left this month'))).sort((a, b) => t.estimate[b.asset] - t.estimate[a.asset]).slice(0, 4);
    return loc`<div class="tvc-h">${icon('town', 'aico')}<div><h3>${esc(spec().name)}</h3><span>${mine} of your customers · ${free.length} not signed by anyone</span></div></div>
      ${(t.heat ?? 0) >= 0.4 ? loc`<div class="tvs" title="Customers sign more readily when flexibility pays well here, and rivals court yours harder and dearer.">${(t.heat ?? 0) >= 0.75 ? loc('Flex is the talk of the town') : loc('Word of flex money is spreading')}: customers are keener, rivals bolder.</div>` : ''}
      ${back.length ? loc`<h4>Asked you to come back</h4>${back.map(row).join('')}` : ''}${best.length ? loc`<h4>Worth a visit</h4>${best.map(row).join('')}` : loc('<div class="fine">Every customer here has signed with someone.</div>')}
      <div class="fine">Click a building to meet the people inside. Battery plots are by the substation; the town hall, sports ground and grid office are where you meet the town.</div>`;
  }
  function render(s: Snapshot): void {
    const t = town(); if (!t || !scene) return;
    const grid = isDso(); scene.update(grid ? gridState(s, t) : sceneState(s, t)); renderHead(s, t);
    // A customer who gave up takes its sign down: back to the overview.
    if (grid && picked?.startsWith('big:') && !opts.dso.name(s, t.id, picked)) { pick(null); return; }
    const lot = picked; const p = lot && !grid && lot.includes(':') && !lot.startsWith('plot') ? prospectOf(lot) : undefined;
    const html = grid ? opts.dso.card(s, t.id, lot ?? '') : !lot ? overview(s, t) : p ? siteCard(s, t, p) : lot.startsWith('plot:') ? plotCard(s, t, Number(lot.split(':')[1])) : placeCard(s, t, lot);
    const body = `${lot ? loc`<button class="back" data-tv-lot="" title="Back to the town overview">${icon('x')}</button>` : ''}${html}`;
    if (body !== cardKey) { const top = card.scrollTop; card.innerHTML = body; card.scrollTop = top; cardKey = body; if (spot && !card.querySelector(`.tvrow[data-tv-lot="${spot}"]`)) spotOn(null); }
    card.hidden = false;
  }
  scene = null;
  const view: TownView = {
    open(id, lot) {
      if (townId !== id) { townId = id; layout = layoutTown(TOWNS.find((t) => t.id === id)!, isDso()); scene?.destroy(); host.innerHTML = ''; scene = new TownScene(host); scene.show(layout);
        scene.onPick((l) => { if (!l) { if (picked) pick(null); return; } pick(l === picked ? null : l); });
        scene.onHover((l) => { hover = l; showTip(); }); }
      if (!el.classList.contains('open')) { el.classList.add('open'); opts.onOpen?.(); } place(); picked = null; pick(lot ?? null); headKey = '';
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
    const p = on.includes(':') && !on.startsWith('plot') && !on.startsWith('big') ? prospectOf(on) : undefined;
    const text = on.startsWith('big:') ? opts.dso.name(snap!, townId, on) : p ? `${p.name}${p.owner ? ` · ${p.owner === 'player' ? loc('yours') : ownerName(p.owner)}` : ''}` : on.startsWith('plot') ? loc('Battery plot') : on === 'substation' ? loc('Substation') : on === 'gridoffice' ? loc('Grid company office') : on === 'townhall' ? loc('Town hall') : loc('Sports ground');
    tip.textContent = text; tip.hidden = false;
    const hr = host.getBoundingClientRect(), er = el.getBoundingClientRect();
    const half = tip.offsetWidth / 2 + 8; tip.style.left = `${hr.left - er.left + Math.min(Math.max(r.x + r.w / 2, half), hr.width - half)}px`; tip.style.top = `${hr.top - er.top + r.y - 60}px`;
  }
  return view;
}
