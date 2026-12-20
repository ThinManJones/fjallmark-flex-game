// The grid company game on screen: top bar figures, the company pane, the town pane, the town list and the sheets.
// Everything here reads Snapshot.grid (sim/dso.ts dsoView) and sends { type: 'dso' } decisions back to the worker.
import { END_YEAR, LOCAL_MARKET, REFORMS, START_YEAR, TOWNS } from '../sim/data.ts';
import * as G from '../sim/dsoData.ts';
import type { DsoTownView, DsoView, DsoYear, LeagueRow } from '../sim/dso.ts';
import type { DsoAction } from '../sim/dso.ts';
import type { Snapshot, ToWorker } from './protocol.ts';
import { $, esc, icon, MEDAL_ICONS, medalSvg, money as small, oddsBar } from './ui.ts';
import { sheet, type Sheet } from './world.ts';
import './dso.css';

export interface DsoUi {
  /** Every snapshot of a grid company game: top bar, open sheets, the end of the run. */
  update(s: Snapshot): void;
  /** The company pane and, with a town picked, the town pane. */
  panels(s: Snapshot, selected?: string): void;
  /** The town list on the left. */
  townList(s: Snapshot, selected?: string): void;
  /** The town order for the steppers in the town pane. */
  order(s: Snapshot): string[];
}

/** Money, with whole millions once the sums are large (a grid company deals in hundreds of them). */
const money = (kr: number): string => (Math.abs(kr) >= 1e8 ? `${Math.round(kr / 1e6).toLocaleString('en')} Mkr` : small(kr));
const townName = (id: string): string => TOWNS.find((t) => t.id === id)?.name ?? id;
const mw = (x: number, d = 0): string => `${x.toFixed(d)} MW`;
const pct = (x: number): string => `${Math.round(x * 100)}%`;
const signed = (kr: number): string => `${kr < 0 ? '−' : '+'}${money(Math.abs(kr))}`;
const ord = (n: number): string => ['1st', '2nd', '3rd', '4th', '5th', '6th'][n - 1] ?? `${n}th`;
const CREW_ICON: Record<G.CrewLevel, string> = { lean: MEDAL_ICONS.easy, normal: MEDAL_ICONS.medium, strong: MEDAL_ICONS.hard };
const CREW_ABOUT: Record<G.CrewLevel, string> = {
  lean: 'Fewer crews on call: running costs −12%, but outages last half as long again.',
  normal: 'The usual crews: running costs and outage times as the regulator expects.',
  strong: 'More crews on call: running costs +12%, outages a third shorter.',
};
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** Costs of a year, kr: everything but the bills and connection fees. */
export const yearCosts = (y: DsoYear): number => y.opex + y.reinvest + y.interest + y.subscription + y.overrun + y.flex + y.storms + y.compensation + y.clawback;
/** A year's result before dividends, kr. */
export const yearResult = (y: DsoYear): number => y.tariffs + y.fees - yearCosts(y);

/** Peak this year against the transformer limit: promised capacity as the bar, wanted load as a ghost, the limit as a notch. */
function capBar(t: DsoTownView): string {
  const scale = Math.max(t.limitMw * 1.3, t.wantedMw * 1.05, t.roomMw * 1.05);
  const w = (x: number) => `${(Math.min(1, x / scale) * 100).toFixed(1)}%`;
  const over = t.designMw > t.limitMw;
  return `<span class="capbar" title="Connected ${mw(t.promisedMw)} · wanted ${mw(t.wantedMw)} · limit ${mw(t.limitMw)}"><i class="want" style="width:${w(t.wantedMw)}"></i><i class="prom${over ? ' over' : t.designMw > t.limitMw * 0.9 ? ' warn' : ''}" style="width:${w(t.promisedMw)}"></i><u style="left:${w(t.limitMw)}"></u></span>`;
}

export function createDsoUi(o: { send: (m: ToWorker) => void; select: (id?: string) => void; restart: () => void; toast: (text: string, bad?: boolean, ms?: number) => void }): DsoUi {
  const act = (action: DsoAction): void => o.send({ type: 'dso', action });
  let armed = ''; let armTimer = 0; let snap: Snapshot | undefined; let sel: string | undefined;
  const arm = (k: string): void => { armed = k; clearTimeout(armTimer); if (k) armTimer = window.setTimeout(() => { armed = ''; if (snap) api.panels(snap, sel); }, 6000); };

  // Top bar: two figures and five buttons of its own; the flexibility company's are hidden by the role-dso class.
  const nav = document.querySelector('#topbar .nav')!;
  const navBtn = (id: string, ic: string, label: string, tip: string) => `<button id="${id}" class="dso" title="${tip}">${icon(ic)}<span class="lbl">${label}</span></button>`;
  nav.insertAdjacentHTML('beforeend', navBtn('dn-network', 'town', 'Network', 'Every town: capacity, queue, new transformers and tenders')
    + navBtn('dn-company', 'wrench', 'Company', 'Crews, connections and the subscription to Riksnätet')
    + navBtn('dn-regulator', 'gavel', 'Regulator', 'The revenue cap, your tariffs and the rules on flexibility')
    + navBtn('dn-books', 'finance', 'Books', 'Year by year: bills, costs, dividends, outages and the queue')
    + navBtn('dn-league', 'rivals', 'League', 'The regulator\'s league table of grid companies'));
  document.querySelector('#topbar .stat.mw')!.insertAdjacentHTML('afterend', `<span class="stat dso room" title="How much more the lenders will lend. Three months past the limit means bankruptcy.">${icon('coin')}<span><small>Debt room</small><b id="d-room"></b></span></span><span class="stat dso queue" title="Load waiting to be connected">${icon('bolt')}<span><small>Queue</small><b id="d-queue"></b></span></span>`);

  // ------------------------------------------------------------------ sheets
  const network = sheet('d-net', (s) => networkSheet(s), (k) => { const [kind, id] = k.split(':'); if (kind === 'town') { network.close(); o.select(id); } });
  const company = sheet('d-co', (s, a) => companySheet(s, a), (k) => {
    const [kind, v] = k.split(':'); const g = snap?.grid; if (!g) return;
    if (kind === 'crews') act({ type: 'crews', level: v as G.CrewLevel });
    else if (kind === 'connect') act({ type: 'connect', share: Math.round((g.connectShare + Number(v)) * 100) / 100 });
    else if (kind === 'sub') act({ type: 'subscribe', mw: g.subscriptionNext + Number(v) });
  });
  const regulator = sheet('d-reg', (s, a) => regulatorSheet(s, a), (k) => {
    const [kind, v] = k.split(':'); const g = snap?.grid; if (!g) return;
    if (kind === 'tariff') act({ type: 'tariff', level: Math.round((g.tariffLevel + Number(v)) * 100) / 100 });
    else if (kind === 'lobby') act({ type: 'lobbyFlex' });
    else if (kind === 'pilot') act({ type: 'pilot' });
  });
  const books = sheet('d-books', (s) => booksSheet(s), () => {});
  const league = sheet('d-league', (s) => leagueSheet(s), (k) => { if (k === 'restart') { league.close(); o.restart(); } });
  const sheets: Record<string, Sheet> = { network, company, regulator, books, league };
  const open = (k: string): void => { const sh = sheets[k]; if (!sh || !snap) return; for (const x of Object.values(sheets)) if (x !== sh) x.close(); sh.update(snap); sh.open(); };
  for (const k of Object.keys(sheets)) $(`dn-${k}`).addEventListener('click', () => (sheets[k].isOpen() ? sheets[k].close() : open(k)));

  // Panes: pointerdown, as the panes are redrawn while time runs.
  const onPane = (e: PointerEvent): void => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('[data-dso]'); if (!b || (b as HTMLButtonElement).disabled || !snap?.grid) return;
    const [kind, a, v] = b.dataset.dso!.split(':'); const g = snap.grid;
    if (kind === 'open') { open(a); return; }
    if (kind === 'reinforce') {
      if (armed !== b.dataset.dso) { arm(b.dataset.dso!); api.panels(snap, sel); return; }
      arm(''); act({ type: 'reinforce', town: a }); return;
    }
    const t = g.towns.find((x) => x.id === a);
    if (kind === 'tmw' && t) { act({ type: 'tender', town: a, mw: Math.max(0, t.tender.mw + Number(v)), ceiling: t.tender.ceiling }); return; }
    if (kind === 'tceil' && t) { const c = Math.min(1, Math.max(0.4, Math.round((t.tender.ceiling / LOCAL_MARKET.krPerMwSeason + Number(v)) * 10) / 10)); act({ type: 'tender', town: a, mw: t.tender.mw, ceiling: c * LOCAL_MARKET.krPerMwSeason }); return; }
  };
  $('panel').addEventListener('pointerdown', onPane); $('townpanel').addEventListener('pointerdown', onPane);
  window.addEventListener('pointerdown', (e) => { if (armed && !(e.target as HTMLElement).closest('[data-dso^="reinforce"]')) { arm(''); if (snap) api.panels(snap, sel); } });

  // ------------------------------------------------------------------ end of the run
  const end = document.createElement('div'); end.id = 'd-end'; end.className = 'modal'; document.body.appendChild(end);
  end.addEventListener('pointerdown', (e) => { const t = e.target as HTMLElement; if (t.closest('[data-restart]')) { end.classList.remove('open'); o.restart(); } else if (t === end || t.closest('[data-close]')) end.classList.remove('open'); });
  let endShown = '';
  const showEnd = (s: Snapshot): void => {
    const g = s.grid!; const key = g.bankrupt ? `b${s.year}` : s.finished ? 'f' : ''; if (!key || key === endShown) return; endShown = key;
    if (s.finished) { open('league'); return; }
    const y = g.books[g.books.length - 1];
    end.innerHTML = `<div class="sheet"><button class="x" data-close aria-label="Close">${icon('x')}</button><h2>${icon('coin')}${esc(g.name)} is bankrupt</h2>
      <p class="lede">The lenders called in the loans in ${MONTHS[s.month]} ${s.year}: debt of ${money(g.debt)} against a limit of ${money(g.debtLimit)}, three months in a row.</p>
      <p class="lede">${y && yearResult(y) < 0 ? `The last full year lost ${money(-yearResult(y))}.` : ''} New transformers are paid while they are built, but only earn once they are in the grid. Order them a few at a time, and keep the tariffs near the cap.</p>
      <div class="foot"><button data-restart class="go">New game</button></div></div>`;
    end.classList.add('open');
  };

  // ------------------------------------------------------------------ the company pane and the town pane
  function companyPane(s: Snapshot, g: DsoView): string {
    const me = g.league.findIndex((r) => r.you) + 1;
    const head = `<div class="phead"><div><h2>${icon('company')}${esc(g.name)}</h2><span class="chips">${g.bankrupt ? '<i class="bad">bankrupt</i>' : `<button class="chip" data-dso="open:league" title="The regulator's league table">${icon('rivals')}${ord(me)} of ${g.league.length}</button>`}<i title="Households and firms on your wires">${Math.round(g.customers / 1000)}k customers</i></span></div></div>`;
    if (g.bankrupt) return head + '<div class="card"><div class="note warn">Bankrupt. Open the game menu and start a new game to try again.</div></div>';
    const share = g.debt / Math.max(1, g.debtLimit);
    const lendWarn = g.monthsOverLimit ? `<div class="tw neg">Over the limit: bankrupt after ${G.GRID.monthsOverLimitToBankrupt - g.monthsOverLimit} more month${G.GRID.monthsOverLimitToBankrupt - g.monthsOverLimit === 1 ? '' : 's'}</div>` : share > 0.92 ? '<div class="tw warnc">Close to the lenders\' limit</div>' : '';
    const lenders = `<div class="card tile" data-dso="open:books" title="Open the books"><div class="duo"><div title="The grid as the regulator values it"><small>Grid value</small><b>${money(g.rab)}</b></div><div title="What the owners hold: grid value and work in progress, less debt"><small>Owners' stake</small><b class="${g.equity < g.startEquity ? 'neg' : ''}">${money(g.equity)}</b></div></div>
      <div class="meter-row" title="Net debt against what the lenders allow (${pct(G.GRID.debtLimitShare)} of the grid's value). Interest ${(g.interestRate * 100).toFixed(1)}%."><span>Debt</span><span class="meter${share > 0.95 ? ' bad' : share > 0.88 ? ' warn' : ''}"><i style="width:${(Math.min(1, share) * 100).toFixed(0)}%"></i></span><b>${money(g.debt)} of ${money(g.debtLimit)}</b></div>${lendWarn}</div>`;
    const billedShare = g.period.allowed > 0 ? g.period.billed / g.period.allowed : g.tariffLevel;
    const cap = `<div class="card tile" data-dso="open:regulator" title="Open the regulator"><div class="ctitle"><span>${icon('gavel')}Revenue cap ${g.period.start}–${String(g.period.end).slice(2)}</span><b>Tariffs ${pct(g.tariffLevel)}</b></div>
      <div class="meter-row" title="Billed so far in this period against what the regulator has allowed so far (full years only). Over by more than ${pct(G.GRID.billingTolerance)} at the end of the period is clawed back with a penalty."><span>Billed</span><span class="meter${billedShare > 1 + G.GRID.billingTolerance ? ' bad' : billedShare > 1 ? ' warn' : ' good'}"><i style="width:${(Math.min(1.2, billedShare) / 1.2 * 100).toFixed(0)}%"></i></span><b>${g.period.allowed > 0 ? `${pct(billedShare)} of cap` : 'new period'}</b></div>
      <div class="tw">${g.flexPasses ? `Flexibility passes through the cap${g.flexReward ? `, plus a ${pct(g.flexReward)} reward` : ''}` : `Flexibility costs are not in the cap yet (expected ${g.flexPassYear})`}</div></div>`;
    const qMax = Math.max(1, ...g.towns.map((t) => t.queueMw));
    const worst = [...g.towns].sort((a, b) => b.queueMw - a.queueMw).filter((t) => t.queueMw > 0.05).slice(0, 3);
    const queue = `<div class="card tile" data-dso="open:network" title="Open the network"><div class="ctitle"><span>${icon('bolt')}Waiting to connect</span><b class="${g.queueMw > 20 ? 'neg' : ''}">${mw(g.queueMw, 1)}</b></div>
      ${worst.length ? worst.map((t) => `<div class="qrow"><span>${esc(townName(t.id))}</span><span class="meter${t.queueMw > 6 ? ' bad' : ' warn'}"><i style="width:${(t.queueMw / qMax * 100).toFixed(0)}%"></i></span><b>${mw(t.queueMw, 1)}</b></div>`).join('') : '<div class="tw">Everyone who asked is connected.</div>'}</div>`;
    const y = g.cur; const saidiSoFar = y.customers ? y.saidi : 0;
    const supply = `<div class="card tile" data-dso="open:company" title="Open the company"><div class="ctitle"><span>${icon('wrench')}Supply ${s.year}</span><b>${G.CREWS[g.crews].label} crews</b></div>
      <div class="duo"><div title="Storms this year: repairs and compensation"><small>Storms</small><b>${money(y.storms + y.compensation)}</b></div><div title="Load cut when transformers were overloaded this year"><small>Load cut</small><b class="${y.shedMwh > 0 ? 'neg' : ''}">${y.shedMwh.toFixed(0)} MWh</b></div></div>
      <div class="meter-row" title="Highest total load this year against the subscription to Riksnätet. Every hour over it costs an overrun fee."><span>Riksnätet</span><span class="meter${g.peakMw > g.subscriptionMw ? ' bad' : g.peakMw > g.subscriptionMw * 0.95 ? ' warn' : ''}"><i style="width:${(Math.min(1, g.peakMw / Math.max(1, g.subscriptionMw)) * 100).toFixed(0)}%"></i></span><b>${g.peakMw.toFixed(0)} of ${g.subscriptionMw} MW</b></div>
      ${y.overrunHours ? `<div class="tw neg">${y.overrunHours} hours over the subscription: ${money(y.overrun)}</div>` : saidiSoFar ? '' : ''}</div>`;
    return head + lenders + cap + queue + supply;
  }

  function townPane(s: Snapshot, g: DsoView, t: DsoTownView, steps: string): string {
    const spec = TOWNS.find((x) => x.id === t.id)!; const snapT = s.towns.find((x) => x.id === t.id)!;
    const load = t.demandMw / t.limitMw;
    const chips = `${snapT.marketOpen ? `<i class="mk" title="Local flexibility bought for this winter">local market · ${snapT.needMw.toFixed(1)} MW</i>` : ''}${snapT.activeNow ? '<i class="hot">flexibility called now</i>' : ''}`;
    const p = t.project;
    const order = (() => {
      if (p) return `<div class="proj"><div class="kv"><span>New transformer, ready January ${p.readyYear}</span><b>${money(p.cost)}</b></div><div class="pbar"><i style="width:${(p.spent / p.cost * 100).toFixed(0)}%"></i></div><div class="fine">${money(p.spent)} paid so far. The limit rises by ${pct(G.REINFORCE.factor - 1)} when it is in.</div></div>`;
      const key = `reinforce:${t.id}`; const on = armed === key; const ready = s.year + 1 + G.REINFORCE.leadYears;
      const head = g.debt + t.reinforceCost > g.debtLimit ? ' Past the lenders\' limit unless the bills catch up.' : '';
      return `<button class="wide order${on ? ' risk' : ''}" data-dso="${key}" ${t.reinforceBlock ? 'disabled' : ''} title="${esc(`Raises the limit by ${pct(G.REINFORCE.factor - 1)}, ready January ${ready}. Paid month by month while it is built; it joins the grid's value when it is in.${head}`)}"><b>${on ? `Order for ${money(t.reinforceCost)}? Press again` : 'Order a new transformer'}</b><small>${t.reinforceBlock ? esc(t.reinforceBlock) : `${money(t.reinforceCost)} · ready ${ready}`}</small></button>`;
    })();
    const transformer = `<div class="card"><div class="ctitle"><span>${icon('lensLoading')}Transformer</span><b class="${load > 1 ? 'neg' : ''}">${t.demandMw.toFixed(0)} of ${t.limitMw.toFixed(0)} MW now</b></div>
      ${capBar(t)}<div class="fine tline"><span>Connected ${mw(t.promisedMw)} · wanted ${mw(t.wantedMw)}</span><span class="${t.outlook3 > 1.1 ? 'neg' : t.outlook3 > 1 ? 'warnc' : ''}" title="Wanted peak in three years against today's limit">${s.year + 3}: ${pct(t.outlook3)}</span></div>${order}</div>`;
    const list = t.requests.slice(0, 3);
    const queue = `<div class="card"><div class="ctitle"><span>${icon('bolt')}Waiting to connect</span><b>${mw(t.queueMw, 1)}</b></div>
      ${t.organicWaitMw > 0.05 ? `<div class="kv"><span>Homes and small firms</span><b>${mw(t.organicWaitMw, 1)}</b></div>` : ''}
      ${list.map((q) => `<div class="kv"><span>${esc(q.name)} <small>since ${q.year}</small></span><b>${mw(q.mw, 1)}</b></div>`).join('')}${t.requests.length > list.length ? `<div class="fine">and ${t.requests.length - list.length} more</div>` : ''}
      ${!t.queueMw ? '<div class="fine">Nobody is waiting here.</div>' : ''}
      <div class="fine" title="Each January new load is connected up to the connection share of the limit, plus flexibility secured in last winter's tender. Some big requests are only on paper and withdraw.">Room in January: ${mw(t.roomMw, 1)}${t.securedMw > 0.05 ? `, ${mw(t.securedMw, 1)} of it from flexibility` : ''}</div></div>`;
    const tr = s.tenders.filter((x) => x.market === 'local' && x.key === t.id).pop();
    const won = tr ? tr.offers.reduce((n, x) => n + x.wonMw, 0) : 0;
    const paid = tr && won > 0 ? tr.offers.reduce((n, x) => n + x.wonMw * x.bid * tr.ceilingKrPerMw, 0) / won : 0;
    const over = Math.max(0, t.designMw - t.limitMw);
    const flex = g.localOpen ? `<div class="card"><div class="ctitle"><span>${icon('handshake')}Local flexibility</span><b>tender 1 Nov</b></div>
      <div class="trow"><span title="Megawatts to buy in this winter's tender. Flexibility providers bid; what is won can be called on cold evenings, and it counts as room for new connections next January.">Buy</span><span class="stepper"><button class="mini" data-dso="tmw:${t.id}:-1" ${t.tender.mw <= 0 ? 'disabled' : ''} aria-label="One MW less">−</button><b>${mw(t.tender.mw)}</b><button class="mini" data-dso="tmw:${t.id}:1" aria-label="One MW more">+</button></span></div>
      <div class="trow"><span title="The highest price you accept, per MW and season">Ceiling</span><span class="stepper"><button class="mini" data-dso="tceil:${t.id}:-0.1" ${t.tender.ceiling <= LOCAL_MARKET.krPerMwSeason * 0.4 + 1 ? 'disabled' : ''} aria-label="Lower">−</button><b>${money(t.tender.ceiling)}</b><button class="mini" data-dso="tceil:${t.id}:0.1" ${t.tender.ceiling >= LOCAL_MARKET.krPerMwSeason - 1 ? 'disabled' : ''} aria-label="Higher">+</button></span></div>
      <div class="fine">${over > 0.05 ? `Peak over the limit this year: about ${mw(over, 1)}. ` : ''}${tr ? `Last tender: ${won.toFixed(1)} of ${tr.needMw.toFixed(1)} MW won${won ? ` at ${money(paid)} a MW` : ''}.` : 'No tender here yet.'}</div></div>`
      : `<div class="card"><div class="ctitle"><span>${icon('handshake')}Local flexibility</span><b>not yet</b></div><div class="fine">Local markets open around ${REFORMS.local.baseYear}${s.year >= G.PILOT.fromYear ? ', or now with a pilot' : ''}. <button class="link" data-dso="open:regulator">Regulator</button></div></div>`;
    return `<div class="phead tp"><h2>${icon('town')}${esc(spec.name)}</h2>${steps}<button class="x" data-act="home" title="Close (Esc)" aria-label="Close">${icon('x')}</button><span class="chips"><i title="Households and firms on the wires here">${Math.round(t.customers / 1000)}k customers</i>${chips}</span></div>${transformer}${queue}${flex}`;
  }

  // ------------------------------------------------------------------ sheets
  function networkSheet(s: Snapshot): string {
    const g = s.grid!; const rows = api.order(s).map((id) => g.towns.find((t) => t.id === id)!);
    return `<h2>${icon('town')}Network</h2><p class="lede">Your wires under all ten towns. Each January new load is connected up to ${pct(g.connectShare)} of a transformer's limit, plus flexibility secured in the winter tender. The rest waits.</p>
      <table class="dtab"><tr><th>Town</th><th>Limit</th><th>Connected and wanted</th><th>${s.year + 3}</th><th>Waiting</th><th>New transformer</th><th>Tender</th></tr>
      ${rows.map((t) => `<tr class="pick"><td><button class="tlink" data-do="town:${t.id}">${esc(townName(t.id))}</button></td><td>${mw(t.limitMw)}</td><td class="cb">${capBar(t)}</td><td class="${t.outlook3 > 1.1 ? 'neg' : t.outlook3 > 1 ? 'warnc' : ''}">${pct(t.outlook3)}</td><td>${t.queueMw > 0.05 ? mw(t.queueMw, 1) : '–'}</td><td>${t.project ? `ready ${t.project.readyYear}` : '–'}</td><td>${g.localOpen && t.tender.mw ? mw(t.tender.mw) : '–'}</td></tr>`).join('')}</table>
      <div class="fine">Bar: connected load, wanted load behind it, and the notch at the transformer limit. Pick a town to act there.</div>`;
  }

  function companySheet(s: Snapshot, _a: string): string {
    const g = s.grid!; const last = g.books[g.books.length - 1];
    const crews = (Object.keys(G.CREWS) as G.CrewLevel[]).map((k) => `<button type="button" role="radio" aria-checked="${g.crews === k}" class="pickm${g.crews === k ? ' on' : ''}" data-do="crews:${k}" title="${CREW_ABOUT[k]}"><span class="medal">${medalSvg(CREW_ICON[k])}</span><b>${G.CREWS[k].label}</b></button>`).join('');
    const step = (key: string, value: string, lo: boolean, hi: boolean) => `<span class="stepper"><button class="mini" data-do="${key}:-${key === 'sub' ? 5 : 0.05}" ${lo ? 'disabled' : ''} aria-label="Less">−</button><b>${value}</b><button class="mini" data-do="${key}:${key === 'sub' ? 5 : 0.05}" ${hi ? 'disabled' : ''} aria-label="More">+</button></span>`;
    return `<h2>${icon('wrench')}Company</h2>
      <div class="dgrid"><section><h3>Repair crews</h3><div class="medals">${crews}</div><p class="fine">${CREW_ABOUT[g.crews]}</p></section>
      <section><h3>Connecting new load</h3><div class="trow"><span>Up to</span>${step('connect', `${pct(g.connectShare)} of the limit`, g.connectShare <= G.GRID.connectMin + 0.001, g.connectShare >= G.GRID.connectMax - 0.001)}</div>
        <p class="fine">Past ${pct(1)} the queue shrinks, but cold evenings overload transformers: load is cut and the regulator deducts ${money(G.QUALITY.shedKrPerMwh)} per MWh. Below it, more people wait.</p></section>
      <section><h3>Subscription to Riksnätet, ${s.year + 1}</h3><div class="trow"><span>Subscribe</span>${step('sub', mw(g.subscriptionNext), g.subscriptionNext <= 5, false)}</div>
        <p class="fine">This year ${g.subscriptionMw} MW, peak so far ${mw(g.peakMw)}${last?.peakMw ? `, last year ${mw(last.peakMw)}` : ''}. ${G.SUBSCRIPTION.krPerKwYear} kr per kW a year, passed through the cap. Each hour over it costs ${G.SUBSCRIPTION.overrunKrPerMwh.map((x) => x.toLocaleString('en')).join(' / ')} kr per MWh, rising through the day.</p></section></div>`;
  }

  function regulatorSheet(s: Snapshot, a: string): string {
    const g = s.grid!; const c = g.cap;
    const periods = G.PERIODS.map((y, i) => { const e = (G.PERIODS[i + 1] ?? END_YEAR + 1) - 1; const now = y === g.period.start; const past = e < s.year;
      return `<div class="per${now ? ' now' : past ? ' past' : ''}"><b>${y}–${String(e).slice(2)}</b><small>${past || now ? `return ${(G.WACC[y] * 100).toFixed(1)}%` : 'not set yet'}</small></div>`; }).join('');
    const part = (label: string, kr: number, tip: string) => `<div class="kv" title="${tip}"><span>${label}</span><b class="${kr < 0 ? 'neg' : ''}">${kr < 0 ? '−' : ''}${money(Math.abs(kr))}</b></div>`;
    const billedShare = g.period.allowed > 0 ? g.period.billed / g.period.allowed : 0;
    const tariffBtn = (d: number) => `<button class="mini" data-do="tariff:${d}" ${(d < 0 ? g.tariffLevel <= G.GRID.tariffMin + 0.001 : g.tariffLevel >= G.GRID.tariffMax - 0.001) ? 'disabled' : ''} aria-label="${d < 0 ? 'Lower' : 'Higher'}">${d < 0 ? '−' : '+'}</button>`;
    const lobbyKey = 'lobby:1'; const pilotKey = 'pilot:1';
    const lobby = `<button data-confirm="${lobbyKey}" class="${a === lobbyKey ? 'risk' : ''}" ${g.bankrupt || g.flexPush >= G.FLEX_LOBBY.max ? 'disabled' : ''} title="Argue for a reward on flexibility spending in the next period's cap. Each attempt costs more; the copper lobby may win some of it back when the period is set."><b>${a === lobbyKey ? `Spend ${money(g.lobbyCost)}? Press again` : 'Lobby for a flexibility reward'}</b><small>${g.flexPush >= G.FLEX_LOBBY.max ? 'At the most the regulator will give' : `${money(g.lobbyCost)} · ${oddsBar(G.FLEX_LOBBY.chance)}`}</small></button>`;
    const pilot = `<button data-confirm="${pilotKey}" class="${a === pilotKey ? 'risk' : ''}" ${g.pilotBlock ? 'disabled' : ''} title="Build a market platform and open local flexibility markets in every town now. Half of what you pay for flexibility is covered by an innovation grant until ${REFORMS.local.baseYear}."><b>${a === pilotKey ? `Build for ${money(G.PILOT.platformKr)}? Press again` : 'Open a pilot local market'}</b><small>${g.pilotBlock ? esc(g.pilotBlock) : `${money(G.PILOT.platformKr)} platform · ${pct(G.PILOT.grantShare)} grant`}</small></button>`;
    return `<h2>${icon('gavel')}Regulator</h2>
      <div class="pers">${periods}</div>
      <div class="dgrid"><section><h3>The cap this year</h3>
        ${part('Return on the grid', c.ret, `${(g.wacc * 100).toFixed(1)}% on a grid value of ${money(g.rab)}`)}${part('Depreciation', c.dep, `The grid's value over ${G.GRID.lifeYears} years`)}${part('Running costs', c.opex, `Per customer, ${pct(G.GRID.efficiencyPerYear)} less each year of the period`)}${part('Riksnätet, passed through', c.sub, 'The subscription is passed through to customers')}
        ${c.flex ? part('Flexibility, passed through', c.flex, 'Last year\'s flexibility costs') : ''}${c.quality ? part('Quality, last year', c.quality, `Fewer minutes without power than ${G.QUALITY.normMinutes} a year earns a bonus; more costs. Load cut costs ${money(G.QUALITY.shedKrPerMwh)} per MWh.`) : ''}${c.carry ? part('Catching up', c.carry, 'Under-billing in the last period, spread over this one') : ''}
        <div class="kv tot"><span>Expected cap</span><b>${money(g.expected)}</b></div></section>
      <section><h3>Your tariffs</h3><div class="trow"><span>Bill</span><span class="stepper">${tariffBtn(-0.05)}<b>${pct(g.tariffLevel)} of the cap</b>${tariffBtn(0.05)}</span></div>
        <div class="meter-row" title="Billed against allowed so far in this period"><span>So far</span><span class="meter${billedShare > 1 + G.GRID.billingTolerance ? ' bad' : billedShare > 1 ? ' warn' : ' good'}"><i style="width:${(Math.min(1.2, billedShare) / 1.2 * 100).toFixed(0)}%"></i></span><b>${g.period.allowed ? `${money(g.period.billed)} of ${money(g.period.allowed)}` : 'new period'}</b></div>
        <p class="fine">The period ends in ${g.period.end}. Over the cap by more than ${pct(G.GRID.billingTolerance)} then, and the excess goes back to customers with ${pct(G.GRID.clawbackPenalty)} on top. Under it, only ${pct(G.GRID.billingTolerance)} may be caught up. Lower bills help your league place.</p>
        <h3>Flexibility</h3><p class="fine">${g.flexPasses ? 'Approved flexibility costs now pass through the cap.' : `Flexibility costs come out of your margin until the regulator passes them through, expected around ${g.flexPassYear}.`}${g.flexReward ? ` This period they earn a ${pct(g.flexReward)} reward on top.` : ''}${g.flexPush > g.flexReward ? ` Lobbying has won ${pct(g.flexPush)} for the next period, if it holds.` : ''}</p>
        <div class="dacts">${lobby}${g.localOpen && !g.pilot ? '' : pilot}</div></section></div>`;
  }

  function booksSheet(s: Snapshot): string {
    const g = s.grid!; const ys = [...g.books, g.cur];
    const row = (y: DsoYear, now: boolean) => `<tr class="${now ? 'now' : ''}"><td>${y.year}${now ? ' <small>so far</small>' : ''}</td><td>${money(y.tariffs + y.fees)}</td><td>${money(yearCosts(y) - y.flex)}</td><td>${y.flex ? money(y.flex) : '–'}</td><td class="${yearResult(y) < 0 ? 'neg' : 'pos'}">${signed(yearResult(y))}</td><td>${y.dividend ? money(y.dividend) : '–'}</td><td>${now ? '–' : Math.round(y.saidi)}</td><td class="${y.shedMwh > 0 ? 'neg' : ''}">${y.shedMwh ? y.shedMwh.toFixed(0) : '–'}</td><td>${y.queueMw.toFixed(1)}</td></tr>`;
    return `<h2>${icon('finance')}Books</h2>
      <table class="dtab books"><tr><th>Year</th><th title="Tariffs and connection fees">Billed</th><th title="Running costs, reinvestment, interest, Riksnätet, storms and clawbacks">Costs</th><th title="Local flexibility bought">Flexibility</th><th>Result</th><th title="Paid to the owners: ${pct(G.GRID.dividendShare)} of each year's surplus">To owners</th><th title="Minutes without power per customer">Minutes off</th><th title="Load cut, MWh">Cut</th><th title="Load waiting in January, MW">Queue</th></tr>
      ${ys.map((y, i) => row(y, i === ys.length - 1)).join('')}</table>
      <div class="duo dfoot"><div><small>Paid to owners</small><b>${money(g.dividends)}</b></div><div><small>Owners' stake</small><b>${money(g.equity)}</b></div></div>`;
  }

  function leagueSheet(s: Snapshot): string {
    const g = s.grid!; const final = s.finished;
    const cell = (v: string, p: number) => `<td><span>${v}</span><i class="lp" style="--p:${p / 50}" title="${p} of 50 points"></i></td>`;
    const r = (x: LeagueRow, i: number) => `<tr class="${x.you ? 'you' : ''}"><td>${i + 1}</td><td>${esc(x.name)}</td>${cell(`×${x.value.toFixed(2)}`, x.points.value)}${cell(`${Math.round(x.bill).toLocaleString('en')} kr`, x.points.bill)}${cell(String(Math.round(x.saidi)), x.points.saidi)}${cell(pct(x.queue), x.points.queue)}<td class="tot">${x.total}</td></tr>`;
    return `<h2>${icon('rivals')}${final ? 'Final standings' : 'League table'}</h2><p class="lede">${final ? `The regulator's verdict on ${START_YEAR}–${END_YEAR}.` : 'The regulator compares grid companies every year.'} Each column gives up to 50 points: 25 is the average company.</p>
      <table class="dtab league"><tr><th></th><th>Grid company</th><th title="Owners' stake plus dividends, as a multiple of the stake in ${START_YEAR}">Owners' value</th><th title="Average bill per customer and year">Bill</th><th title="Minutes without power per customer and year">Minutes off</th><th title="Share of wanted load left waiting">Queue</th><th>Points</th></tr>
      ${g.league.map(r).join('')}</table>${final ? '<div class="foot"><button class="go" data-do="restart">New game</button></div>' : ''}`;
  }

  // ------------------------------------------------------------------ api
  let lastTop = ''; let pausedAt = -1;
  const api: DsoUi = {
    order(s) { const g = s.grid; if (!g) return s.towns.map((t) => t.id); return [...g.towns].sort((a, b) => b.outlook3 - a.outlook3 || a.id.localeCompare(b.id)).map((t) => t.id); },
    update(s) {
      snap = s; const g = s.grid; if (!g) return;
      const top = `${g.bankrupt ? 'Bankrupt' : money(Math.max(0, g.debtLimit - g.debt))}|${mw(g.queueMw, 1)}|${g.debt > g.debtLimit}`;
      if (top !== lastTop) { lastTop = top; const [room, q, red] = top.split('|'); $('d-room').textContent = room; $('d-room').style.color = red === 'true' || g.bankrupt ? 'var(--red)' : ''; $('d-queue').textContent = q; }
      for (const sh of Object.values(sheets)) sh.update(s);
      if (s.autoPaused && s.hour !== pausedAt) {
        pausedAt = s.hour;
        if (s.month === 0) { const fresh = g.towns.reduce((n, t) => n + t.requests.filter((q) => q.year === s.year).length, 0); const y = g.books[g.books.length - 1]; o.toast(`${s.year} begins. ${fresh ? `${fresh} new connection request${fresh === 1 ? '' : 's'}. ` : ''}${y ? `Last year: ${signed(yearResult(y))}, ${Math.round(y.saidi)} minutes off per customer.` : ''}`, false, 8000); }
        else if (s.month === 9) o.toast('Local tenders go out on 1 November. Set how much flexibility to buy in each town.', false, 8000);
      }
      if (s.dsoResult && !s.dsoResult.ok) o.toast('That cannot be done now.', true);
      showEnd(s);
    },
    panels(s, selected) {
      snap = s; sel = selected; const g = s.grid; if (!g) return;
      const c = $('panel'); const html = companyPane(s, g); if (c.dataset.h !== html) { c.dataset.h = html; c.innerHTML = html; }
      const el = $('townpanel'); const t = selected ? g.towns.find((x) => x.id === selected) : undefined;
      $('map').classList.toggle('town-open', !!t);
      if (!t) { el.dataset.h = ''; return; }
      const o2 = api.order(s); const at = o2.indexOf(t.id); const pv = o2[(at - 1 + o2.length) % o2.length], nx = o2[(at + 1) % o2.length];
      const chev = (d: string) => `<svg class="chev" viewBox="0 0 10 16" aria-hidden="true"><path d="${d}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
      const steps = `<button class="x tstep" data-step="${pv}" title="Previous town: ${esc(townName(pv))}">${chev('M7 2L2 8l5 6')}</button><button class="x tstep" data-step="${nx}" title="Next town: ${esc(townName(nx))}">${chev('M3 2l5 6-5 6')}</button>`;
      const html2 = townPane(s, g, t, steps); if (el.dataset.h !== html2) { const top2 = el.scrollTop; el.dataset.h = html2; el.innerHTML = html2; el.scrollTop = top2; }
    },
    townList(s, selected) {
      const g = s.grid; const list = document.getElementById('town-list'); if (!g || !list) return;
      const html = api.order(s).map((id) => {
        const t = g.towns.find((x) => x.id === id)!; const spec = TOWNS.find((x) => x.id === id)!; const snapT = s.towns.find((x) => x.id === id)!;
        const badge = t.project ? `<em class="bd mk" title="New transformer ready ${t.project.readyYear}">${t.project.readyYear}</em>` : snapT.marketOpen ? '<em class="bd mk" title="Local flexibility bought for this winter">market</em>' : '';
        return `<button class="town-row d${selected === id ? ' on' : ''}" data-town="${id}"><span class="tn">${esc(spec.name)}<i class="zone">${spec.zone}</i></span>
          <span class="tv" title="Wanted peak in ${s.year + 3} against today's limit"><b class="${t.outlook3 > 1.1 ? 'neg' : t.outlook3 > 1 ? 'warnc' : ''}">${pct(t.outlook3)}</b></span>${capBar(t)}
          <span class="tm"><span>${badge}${t.queueMw > 0.05 ? `<b>${mw(t.queueMw, 1)}</b> waiting` : 'nobody waiting'}</span><span>${mw(t.limitMw)}</span></span></button>`;
      }).join('');
      if (list.dataset.h !== html) { list.dataset.h = html; const top = list.scrollTop; list.innerHTML = html; list.scrollTop = top; }
    },
  };
  return api;
}

/** The switch in the game menu that shows the grid company on the title card (a test of the new role). */
export const DSO_SWITCH = 'fjallmark.dso.v1';
export const dsoSwitchOn = (): boolean => localStorage.getItem(DSO_SWITCH) === '1';
