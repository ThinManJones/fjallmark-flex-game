// Advisor: one short, current piece of advice for the player, chosen from the snapshot, with a button that does the thing.
// It talks a lot in the first years and goes quiet once the company runs itself; warnings always get through.
import { loc, an, upper } from '../i18n/i18n.ts';
import { inText, ASSETS, ASSET_TYPES, SITE_TYPES, RESEARCH, START_YEAR, TOWNS, tooLate, type AssetType, type Product } from '../sim/data.ts';
import type { LedgerKey } from '../sim/sim.ts';
import { gridTips } from './dsoAdvisor.ts';
import { runKey } from './savegame.ts';
import type { Snapshot } from './protocol.ts';
import { esc, gvWord, money } from './ui.ts';

export type AdvisorWindow = 'markets' | 'research' | 'team' | 'finance' | /* the grid company's */ 'network' | 'force' | 'regulator' | 'books';
export interface AdvisorHooks { town(id: string): void; open(w: AdvisorWindow): void; /** While the guided first year runs, only warnings get through. */ quiet?: () => boolean }
type Act = { kind: 'town'; id: string } | { kind: 'open'; w: AdvisorWindow };
/** warn: always shown. news: shown also to experienced players. tip: only while the player is finding their feet. */
export interface Tip { key: string; level: 'warn' | 'news' | 'tip'; title: string; text: string; label?: string; act?: Act }

const KEY = 'fjallmark.advisor';
const HOURS_DAY = 24; const HOURS_MONTH = 730; const HOURS_YEAR = 8760;
const MONTHS = [loc('January'), loc('February'), loc('March'), loc('April'), loc('May'), loc('June'), loc('July'), loc('August'), loc('September'), loc('October'), loc('November'), loc('December')];
const RECURRING: LedgerKey[] = ['winter', 'tariff', 'fast', 'local', 'conditional', 'arbitrage', 'ventures', 'penalties', 'staff', 'overhead', 'upkeep', 'interest'];
/** Research worth doing first, in the order a good player tends to take it. */
const RESEARCH_ORDER = ['metering', 'platform', 'fastPrequal', 'forecasting', 'optimizer', 'onboarding', 'twoWay', 'trading', 'cloud', 'gridForming', 'agent', 'v2g'];
const PRODUCT_NAME: Record<Product, string> = { tariff: loc('tariff savings'), winter: loc('the winter reserve'), fast: loc('the frequency reserve'), local: loc('a local market'), conditional: loc('a conditional agreement'), trade: loc('trading and balancing') };
const SHORT: Record<AssetType, string> = { industry: loc('industrial load'), freezer: loc('freezer warehouse'), genset: loc('backup generator'), heatpump: loc('heat pump cluster'), ev: loc('EV charger cluster'), battery: loc('grid battery') };
const REFORM_TEXT: Record<string, string> = {
  fast: loc('Riksnätet now buys the frequency reserve from batteries, and from freezers, heat pumps and EV chargers once you have the prequalification research. It pays well while few can deliver it.'),
  local: loc('Grid companies now buy flexibility where their transformers run hot. Towns with a market show it in Markets; you bid each October for the winter.'),
  conditional: loc('Grid companies can now offer a fixed fee to loads that accept being cut in strained towns. No tender, but calls are unpaid and a miss is fined.'),
};
const townName = (id: string) => TOWNS.find((t) => t.id === id)?.name ?? id;
const when = (h: number) => `${MONTHS[Math.min(11, Math.floor((h % HOURS_YEAR) / HOURS_MONTH))]} ${START_YEAR + Math.floor(h / HOURS_YEAR)}`;
const months = (n: number) => (n < 1.5 ? loc('about a month') : n < 23.5 ? loc`about ${Math.round(n)} months` : loc`about ${(n / 12).toFixed(n < 120 ? 1 : 0)} years`);
const BULB = '<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 18h6M10 21h4"/><path d="M12 3a6 6 0 00-3.6 10.8c.7.6 1.1 1.300 1.1 2.200V17h5v-1c0-.9.4-1.600 1.100-2.200A6 6 0 0012 3z"/></svg>';
const WARN = '<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l10 18H2z"/><path d="M12 10v5M12 18v.01"/></svg>';

/** The company's result per month over roughly the last twelve months, without signing fees and battery purchases. */
function monthlyNet(s: Snapshot): number {
  const sum = (y: number) => RECURRING.reduce((n, k) => n + (s.player.ledgers[y]?.[k] ?? 0), 0);
  const m = (s.hour % HOURS_YEAR) / HOURS_MONTH;
  return s.player.ledgers[s.year - 1] ? (sum(s.year - 1) * (12 - m) / 12 + sum(s.year)) / 12 : sum(s.year) / Math.max(1, m);
}
const operating = (s: Snapshot) => s.towns.reduce((n, t) => n + (ASSET_TYPES).reduce((k, a) => k + (t.holdings.player?.[a] ?? 0), 0), 0);

/** The best customer to sign today: quickest payback among the offers the player can actually take. */
function bestOffer(s: Snapshot): { town: string; asset: AssetType; est: number; fee: number; payback: number; gv: number } | undefined {
  let best: ReturnType<typeof bestOffer>;
  for (const t of s.towns) for (const a of SITE_TYPES) {
    if (s.year < ASSETS[a].firstYear || (t.freeSites[a] ?? 0) <= 0) continue;
    const est = t.estimate[a]; const fee = ASSETS[a].recruitCost * s.player.feeFactor * s.player.techFees[a]; if (est <= 0) continue;
    const payback = (fee / est) * 12;
    if (!best || payback < best.payback) best = { town: t.id, asset: a, est, fee, payback, gv: t.gridValue };
  }
  return best;
}

/** What every group would gain by moving to its best product now, ignoring groups committed to a tender. */
function placement(s: Snapshot): { gap: number; groups: number; example?: { town: string; asset: AssetType; to: Product; kr: number } } {
  let gap = 0, groups = 0; let example: ReturnType<typeof placement>['example'];
  for (const t of s.towns) for (const a of ASSET_TYPES) {
    const n = t.holdings.player?.[a] ?? 0; if (!n || s.player.locked?.[t.id]?.[a]) continue;
    const est = t.estimateByProduct?.[a]; const cur = s.player.assign?.[t.id]?.[a]; if (!est || !cur) continue;
    // The same rule as the autopilot: seasonal tenders only count in October, when they take offers.
    const pl = s.player.placement?.[t.id]?.[a]; if (!pl || pl.best === cur || pl.gain * n < 2000) continue;
    const best = pl.best; const kr = pl.gain * n;
    gap += kr; groups++; if (!example || kr > example.kr) example = { town: t.id, asset: a, to: best, kr };
  }
  return { gap, groups, example };
}

/** Every piece of advice that applies right now, most urgent first. */
function tips(s: Snapshot, quietGrowUntil: number): Tip[] {
  const p = s.player; const me = s.companies[0]; const out: Tip[] = [];
  const net = monthlyNet(s); const room = me.cash + p.creditLimit; const sites = operating(s); const pend = p.pipeline.length;

  // Warnings
  if (net < -20_000 && room / -net < 6) {
    const m = Math.max(0, Math.floor(room / -net));
    out.push({ key: 'runway', level: 'warn', title: m <= 1 ? loc('The bank is about to step in') : loc`Credit runs out in ${months(m)}`, text: loc`You are losing ${money(-net)} a month and have ${money(Math.max(0, room))} of cash and credit left. Three months past the credit limit and the bank closes the company. Stop signing, and look at what costs most in Finances.`, label: loc('Open Finances'), act: { kind: 'open', w: 'finance' } });
  }
  if (p.payFrozen) out.push({ key: 'frozen', level: 'warn', title: loc('Salaries are frozen'), text: loc`Each month without pay someone may walk out, and ${money(p.backPay)} is owed already. Lift the freeze as soon as the cash allows.`, label: loc('Open the team'), act: { kind: 'open', w: 'team' } });
  if (p.opsCap < p.staffRequired) out.push({ key: 'ops', level: 'warn', title: loc('Too few hands for the portfolio'), text: loc`Your team can run ${p.opsCap} of the ${p.staffRequired} people's worth of sites it has. Sites nobody runs miss their calls, and missed calls cost penalties and customers. An operator or an all-rounder fixes it.`, label: loc('Hire'), act: { kind: 'open', w: 'team' } });
  const neg = p.negotiations[0];
  if (neg) {
    const rival = s.companies.find((c) => c.id === neg.rival)?.name ?? loc('A rival'); const days = Math.max(0, Math.ceil((neg.deadlineHour - s.hour) / HOURS_DAY));
    const worth = s.towns.find((t) => t.id === neg.town)?.estimate[neg.asset] ?? 0;
    out.push({ key: `neg${neg.id}`, level: 'warn', title: loc`${rival} is after one of your customers`, text: loc`Your ${SHORT[neg.asset]} in ${townName(neg.town)} earns about ${money(worth)} a year. Answer within ${days} days, or it simply leaves. Matching costs money but is certain; talking is free but can fail.`, label: loc`Show ${townName(neg.town)}`, act: { kind: 'town', id: neg.town } });
  }

  // News: a market has opened.
  for (const r of s.reforms) if (r.opened && REFORM_TEXT[r.id]) out.push({ key: `reform-${r.id}`, level: 'news', title: loc`New: ${inText(r.name)}`, text: REFORM_TEXT[r.id] + loc(' Check which of your groups would earn more there.'), label: loc('Open Markets'), act: { kind: 'open', w: 'markets' } });

  // The leading rival's spring raid: a town meeting beforehand is the answer, so say it while there is still time.
  if (s.chase.next && s.month <= 1) { const r = s.companies.find((c) => c.id === s.chase.leader)?.name ?? loc('A rival'); const t = s.chase.next;
    if ((p.marketing?.[t]?.loyalUntil ?? 0) <= s.hour + 60 * HOURS_DAY) out.push({ key: `raid${s.year}`, level: 'news', title: loc`${r} is coming for ${townName(t)}`, text: loc`In March it will court your best customers there. Hold a town meeting in ${townName(t)} before then and most of them will not even listen.`, label: loc`Show ${townName(t)}`, act: { kind: 'town', id: t } }); }

  // Tips
  // The winter tender: October is the month to set the bid.
  const winterMw = s.towns.reduce((n, t) => n + ((p.assign?.[t.id]?.industry === 'winter' ? (t.holdings.player?.industry ?? 0) : 0) * ASSETS.industry.mw), 0);
  if (s.month === 9 && (winterMw > 0 || (s.towns.some((t) => t.holdings.player?.industry)))) {
    const inc = (s.tenders ?? []).filter((t) => t.market === 'winter').map((t) => t.offers.find((o) => o.company === 'incumbent')?.bid).filter((b): b is number => b !== undefined);
    const low = inc.length ? Math.round(Math.min(...inc) * 100) : 0;
    const local = s.towns.filter((t) => t.localAnnounced && Object.values(t.holdings.player ?? {}).some((n) => n > 0)).map((t) => townName(t.id));
    out.push({ key: `tender${s.year}`, level: 'tip', title: loc('Tenders on 1 November'), text: loc`${winterMw > 0 ? loc`You offer ${winterMw.toFixed(0)} MW in the winter reserve.` : loc('None of your industrial load is in the winter reserve yet: assign it in Markets first.')} Fjällkraft's plants always offer the whole need${low ? loc`, and bid ${low}% last time` : ''}: a bid a point or two under theirs wins, a bid above theirs wins nothing. No company may win more than 60% of a zone.${local.length ? loc` ${local.join(loc(' and '))} also ${local.length > 1 ? 'hold' : 'holds'} a local tender.` : ''}`, label: loc('Set your bids'), act: { kind: 'open', w: 'markets' } });
  }
  const offer = bestOffer(s);
  if (!sites && !pend && offer) {
    const t = s.towns.find((x) => x.id === offer.town)!;
    out.push({ key: 'first', level: 'tip', title: loc`Start in ${townName(offer.town)}`, text: loc`Strained grids pay most for flexibility, and nothing pays back faster today than ${an(SHORT[offer.asset])} here (grid value ${gvWord(t.gridValue)}): about ${money(offer.est)} a year for a ${money(offer.fee)} fee, back in ${months(offer.payback)}. Sign one, then let time run.`, label: loc`Show ${townName(offer.town)}`, act: { kind: 'town', id: offer.town } });
  }
  const industry = s.towns.reduce((n, t) => n + (t.holdings.player?.industry ?? 0) + (t.pendingMine?.industry ?? 0), 0);
  if ((sites || pend) && offer && s.hour >= quietGrowUntil && s.year <= 2015 && p.recruitsLeft > 0 && offer.payback <= 24 && me.cash - offer.fee > 600_000 && net > -150_000 && industry < 8) {
    out.push({ key: 'grow', level: 'tip', title: loc`Next customer: ${townName(offer.town)}`, text: loc`${upper(an(SHORT[offer.asset]))} there pays back in ${months(offer.payback)} (${money(offer.est)} a year for ${money(offer.fee)}). One new customer a month keeps a cash cushion while the others qualify; signing many at once is how most young companies go under.`, label: loc`Show ${townName(offer.town)}`, act: { kind: 'town', id: offer.town } });
  }
  if (!sites && pend) {
    const first = [...p.pipeline].sort((a, b) => a.readyHour - b.readyHour)[0];
    out.push({ key: 'waiting', level: 'tip', title: loc('Your first customer is in testing'), text: loc`The ${first.asset === 'battery' ? loc('battery') : SHORT[first.asset]} in ${townName(first.town)} should be earning from ${when(first.readyHour)}. Until then the company only costs money, so keep enough cash. Once it works, Markets is where you choose what it earns from: tariff savings all year, or the winter reserve tendered every November.`, label: loc('Open Markets'), act: { kind: 'open', w: 'markets' } });
  }
  const pl = placement(s);
  if (pl.gap > 30_000 && pl.example) out.push({ key: 'placement', level: pl.gap > 300_000 ? 'news' : 'tip', title: loc`${money(pl.gap)} a year left on the table`, text: loc`${pl.groups === 1 ? loc('One group earns') : loc`${pl.groups} groups earn`} less than they could at today's prices. For example, ${SHORT[pl.example.asset]} in ${townName(pl.example.town)} would earn ${money(pl.example.kr)} more a year in ${PRODUCT_NAME[pl.example.to]}. Prices move every year, so it pays to look each month.`, label: loc('Open Markets'), act: { kind: 'open', w: 'markets' } });
  if (!p.research.active && !p.research.also && (sites >= 2 || s.year >= 2013)) {
    const avail = s.research.filter((r) => r.state === 'available' && !tooLate(s.hour, r.months) && (r.id !== 'gridForming' || s.towns.some((t) => t.holdings.player?.battery))).sort((a, b) => RESEARCH_ORDER.indexOf(a.id) - RESEARCH_ORDER.indexOf(b.id));
    const r = avail[0];
    if (r && me.cash - r.cost > 1_000_000 && net > -60_000) out.push({ key: 'research', level: 'tip', title: loc('The research desk is idle'), text: loc`${r.name} costs ${money(r.cost)} and takes ${r.months} months. ${RESEARCH[r.id]?.effect ?? r.effect} Every technology gets cheaper each year, but being early is what buys the advantage.`, label: loc('Open Research'), act: { kind: 'open', w: 'research' } });
  }
  if (s.fastOpen && s.year >= 2017 && s.year <= 2022 && !s.towns.some((t) => (t.holdings.player?.battery ?? 0) + (t.pendingMine?.battery ?? 0) > 0) && me.cash > 1.5 * p.batteryPrice) {
    let bt: { id: string; est: number } | undefined; for (const t of s.towns) if (!bt || t.estimate.battery * 4 > bt.est) bt = { id: t.id, est: t.estimate.battery * 4 }; // per MW
    if (bt && bt.est > 0 && p.batteryPrice / bt.est < 6) out.push({ key: 'battery', level: 'tip', title: loc('Batteries earn their keep now'), text: loc`With the frequency reserve open, a 1 MW grid battery in ${townName(bt.id)} earns about ${money(bt.est)} a year for ${money(p.batteryPrice)}, paid back in ${months((p.batteryPrice / bt.est) * 12)}. Short of cash? A small 0.25 MW battery gets you started. Delivery takes a while, so order before prices fall as rivals pile in.`, label: loc`Show ${townName(bt.id)}`, act: { kind: 'town', id: bt.id } });
  }
  return out;
}

/** Tips already answered, kept per run so a reloaded game does not repeat them; cleared when a new game starts. */
const SNOOZE_KEY = 'fjallmark.advisor.snooze.v1';
export function createAdvisor(mapEl: HTMLElement, hooks: AdvisorHooks): { update(s: Snapshot): void; clear(): void; /** Reads this run's own answered tips. */ reload(): void } {
  const el = document.createElement('div'); el.id = 'advisor'; el.setAttribute('role', 'status'); mapEl.appendChild(el);
  let on = (() => { try { return localStorage.getItem(KEY) !== 'off'; } catch { return true; } })();
  /** Tip keys and the game hour until which each stays quiet. */
  const stored = (): [string, number][] => { try { const v = JSON.parse(localStorage.getItem(runKey(SNOOZE_KEY)) ?? '[]'); return Array.isArray(v) ? v : []; } catch { return []; } };
  const snooze = new Map<string, number>(stored());
  const keep = (): void => { try { localStorage.setItem(runKey(SNOOZE_KEY), JSON.stringify([...snooze])); } catch { /* storage blocked: remembered for this page only */ } };
  let quietGrowUntil = 0; let lastHour = -1; let html = ''; let current: Tip | undefined; let lastPaint = 0; let last: Snapshot | undefined;

  // A switch in the gear menu, above New game.
  const menu = document.getElementById('menu'); const restart = document.getElementById('restart');
  const toggle = document.createElement('button'); toggle.id = 'advisor-toggle';
  const paintToggle = (): void => { toggle.innerHTML = loc`${BULB}Advisor: ${on ? 'on' : 'off'}`; toggle.title = on ? loc('Hide the advice card') : loc('Show advice on what to do next'); };
  paintToggle(); if (menu) menu.insertBefore(toggle, restart && restart.parentElement === menu ? restart : null);
  toggle.addEventListener('click', () => { on = !on; try { localStorage.setItem(KEY, on ? 'on' : 'off'); } catch { /* no storage */ } paintToggle(); html = ''; el.className = ''; lastPaint = 0; if (last) api.update(last); if (menu) menu.className = ''; document.getElementById('menu-btn')?.classList.remove('on'); });

  el.addEventListener('pointerdown', (e) => {
    e.stopPropagation(); const b = (e.target as HTMLElement).closest<HTMLButtonElement>('button'); if (!b || !current) return;
    if (b.dataset.adv === 'ok') { snooze.set(current.key, lastHour + (current.level === 'warn' ? 30 : 120) * HOURS_DAY); keep(); html = ''; el.className = ''; lastPaint = 0; if (last) api.update(last); return; }
    const a = current.act; if (!a) return;
    if (a.kind === 'town') hooks.town(a.id); else hooks.open(a.w);
  });
  el.addEventListener('wheel', (e) => e.stopPropagation(), { passive: true });

  // Windows open and close while the game is paused, when no snapshots arrive: look again a few times a second.
  window.setInterval(() => { if (last) { lastPaint = 0; api.update(last); } }, 400);
  const blocked = (): boolean => !!document.querySelector('#intro, .modal.open, #finance.open, #portfolio.open, #markets.open, #research.open, #guide.open, #report.open, #summary.open, #postmortem.open');
  const api = {
    clear(): void { snooze.clear(); keep(); quietGrowUntil = 0; lastHour = -1; },
    reload(): void { snooze.clear(); for (const [k, v] of stored()) snooze.set(k, v); quietGrowUntil = 0; lastHour = -1; },
    update(s: Snapshot): void {
      last = s;
      if (s.hour < lastHour) { snooze.clear(); keep(); quietGrowUntil = 0; } // a new game has started
      lastHour = s.hour;
      const r = s.result; if (r?.ok && r.action.type === 'recruit') quietGrowUntil = s.hour + HOURS_MONTH - (s.hour % HOURS_MONTH) + HOURS_DAY * 3;
      const now = performance.now(); if (now - lastPaint < 250 && !r) return; lastPaint = now;
      const me = s.companies[0];
      const g = s.grid;
      if (!on || !s.player.manual || (g ? g.bankrupt || g.cards.length > 0 : me.bankrupt) || s.ending || blocked()) { if (el.className) { el.className = ''; html = ''; } return; }
      // Reforms are news only for a few months after they open.
      for (const ref of s.reforms) if (ref.opened && !snooze.has(`reform-${ref.id}`) && !snooze.has(`seen-${ref.id}`)) { snooze.set(`seen-${ref.id}`, s.hour); keep(); }
      const fresh = (t: Tip) => { const m = /^reform-(.+)$/.exec(t.key); if (m && s.hour - (snooze.get(`seen-${m[1]}`) ?? s.hour) > 120 * HOURS_DAY) return false; return (snooze.get(t.key) ?? -1) <= s.hour; };
      // Experienced players hear only what matters: warnings and news.
      const net = monthlyNet(s); const seasoned = g ? s.year >= 2018 : s.year >= 2016 || (operating(s) >= 6 && net > 0);
      const hush = hooks.quiet?.() ?? false;
      const tip = (g ? gridTips(s) : tips(s, quietGrowUntil)).find((t) => fresh(t) && (!seasoned || t.level !== 'tip') && (!hush || t.level === 'warn'));
      current = tip;
      if (!tip) { if (el.className) { el.className = ''; html = ''; } return; }
      const next = loc`<div class="adv-head">${tip.level === 'warn' ? WARN : BULB}<b>${esc(tip.title)}</b></div><p>${esc(tip.text)}</p><div class="adv-row">${tip.act ? `<button data-adv="go" class="go">${esc(tip.label ?? loc('Show me'))}</button>` : ''}<button data-adv="ok" class="link">Got it</button></div>`;
      if (next !== html) { el.innerHTML = next; html = next; }
      el.className = `open lv-${tip.level}`;
      // Stay out of the way of the event cards on the right.
      const al = document.getElementById('alerts'); if (al) { const a = al.getBoundingClientRect(), b = el.getBoundingClientRect(); if (a.height > 4 && a.bottom > b.top - 8 && a.left < b.right && a.right > b.left) el.className += ' covered'; }
    },
  };
  return api;
}
