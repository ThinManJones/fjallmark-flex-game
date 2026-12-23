// The grid company game on screen: top bar figures, the company pane, the town pane, the town list and the sheets.
// Everything here reads Snapshot.grid (sim/dso.ts dsoView) and sends { type: 'dso' } decisions back to the worker.
import { LOCALE, loc, nth, show } from '../i18n/i18n.ts';
import { NEWS } from './newsText.ts';
import { DIFFICULTY, END_YEAR, LOCAL_MARKET, REFORMS, START_YEAR, TOWNS } from '../sim/data.ts';
import { NO_ROOM } from '../sim/dsoResearch.ts';
import * as G from '../sim/dsoData.ts';
import { MATTERS } from '../sim/dsoMatters.ts';
import type { DsoTownView, DsoView, DsoYear, LeagueRow } from '../sim/dso.ts';
import type { DsoAction } from '../sim/dso.ts';
import type { Spot } from '../sim/dsoVisits.ts';
import type { Snapshot, ToWorker } from './protocol.ts';
import { $, esc, icon, MEDAL_ICONS, medalSvg, money as small, oddsBar, townName } from './ui.ts';
import { founderFace, storedFounder } from './founder.ts';
import { sheet, type Sheet } from './world.ts';
import { bigCard, bigName, bigSites, feeLine, flexTip, townOverview } from './dsoTown.ts';
import type { BigSite } from './townTypes.ts';
import { booksSheet, type BooksPage } from './dsoBooks.ts';
import { forceSheet, forceTile } from './dsoForce.ts';
import { portrait } from './portrait.ts';
import type { ForceRole } from '../sim/dsoForce.ts';
import { boostLine, boostSheet, thinAt } from './dsoBoost.ts';
import { trafoLine, trafoSheet } from './dsoTrafo.ts';
import { hydroSheet, nearDam, townNames, waterLevel } from './dsoHydro.ts';
import { yearResult } from '../sim/dsoYears.ts';
import './dso.css';

/** What the close-up town view shows in this game. */
export interface DsoTown {
  sites(s: Snapshot, town: string): BigSite[]; name(s: Snapshot, town: string, lot: string): string;
  /** MW waiting, the header's chips, and the card for a place picked ('' = the overview). */
  waiting(s: Snapshot, town: string): number; chips(s: Snapshot, town: string): string; card(s: Snapshot, town: string, lot: string): string;
}
export interface DsoUi {
  town: DsoTown;
  /** A press on one of this game's buttons, wherever it is drawn. */
  click(e: PointerEvent): void;
  /** Moves the decision cards on top of the map or the town view. */
  deck(host: HTMLElement): void;
  /** Every snapshot of a grid company game: top bar, open sheets, the end of the run. */
  update(s: Snapshot): void;
  /** The company pane and, with a town picked, the town pane. */
  panels(s: Snapshot, selected?: string): void;
  /** The town list on the left. */
  townList(s: Snapshot, selected?: string): void;
  /** Fjällkraft's hydro, from the dam on the map. */
  hydro(): void;
  /** Opens one of the grid company's pages. */ show(sheet: string): void;
  /** The town order for the steppers in the town pane. */
  order(s: Snapshot): string[];
}

/** Money, with whole millions once the sums are large (a grid company deals in hundreds of them). */
const t1 = (x: number): string => x.toFixed(1);
const money = (kr: number): string => (Math.abs(kr) >= 1e8 ? loc`${Math.round(kr / 1e6).toLocaleString(LOCALE)} Mkr` : small(kr));
const mw = (x: number, d = 0): string => loc`${x.toFixed(d)} MW`;
const pct = (x: number): string => show(`${Math.round(x * 100)}%`);
const signed = (kr: number): string => `${kr < 0 ? '−' : '+'}${money(Math.abs(kr))}`;
const ord = nth;
const CREW_ICON: Record<G.CrewLevel, string> = { lean: MEDAL_ICONS.easy, normal: MEDAL_ICONS.medium, strong: MEDAL_ICONS.hard };
const CREW_ABOUT: Record<G.CrewLevel, string> = {
  lean: loc('Fewer crews on call: running costs −6%, but outages last half as long again.'),
  normal: loc('The usual crews: running costs and outage times as the regulator expects.'),
  strong: loc('More crews on call: running costs +6%, outages a third shorter.'),
};
/** "Sep 2014", from an hour of the run. */
const hourMonth = (h: number): string => `${MONTHS[Math.min(11, Math.floor((h % 8760) / 730))].slice(0, 3)} ${START_YEAR + Math.floor(h / 8760)}`;
const MONTHS = [loc('January'), loc('February'), loc('March'), loc('April'), loc('May'), loc('June'), loc('July'), loc('August'), loc('September'), loc('October'), loc('November'), loc('December')];

/** Colour of a peak against the limit: red well past it, amber just past it. */
const peakTone = (share: number): string => (share > 1.1 ? 'neg' : share > 1 ? 'warnc' : '');
const FORECAST = loc('Counts steady growth and everyone who has asked so far. New big customers come on top.');
/** Peak this year against the transformer limit: promised capacity as the bar, wanted load as a ghost, the limit as a notch. */
function capBar(t: DsoTownView): string {
  const scale = Math.max(t.limitMw * 1.3, t.wantedMw * 1.05, t.roomMw * 1.05);
  const w = (x: number) => `${(Math.min(1, x / scale) * 100).toFixed(1)}%`;
  const over = t.designMw > t.limitMw;
  return loc`<span class="capbar" title="Connected ${mw(t.promisedMw)} · wanted ${mw(t.wantedMw)} · limit ${mw(t.limitMw)}"><i class="want" style="width:${w(t.wantedMw)}"></i><i class="prom${over ? ' over' : t.designMw > t.limitMw * 0.9 ? ' warn' : ''}" style="width:${w(t.promisedMw)}"></i><u style="left:${w(t.limitMw)}"></u></span>`;
}

export function createDsoUi(o: { send: (m: ToWorker) => void; select: (id?: string) => void; restart: () => void; /** The research window, shared with the flexibility company. */ research: Sheet; toast: (text: string, bad?: boolean, ms?: number) => void; running: () => boolean; /** Walk into a town's close-up. */ walk: (id: string) => void; /** Redraw what else shows this game's buttons. */ repaint: () => void }): DsoUi {
  const act = (action: DsoAction): void => o.send({ type: 'dso', action });
  let armed = ''; let armTimer = 0; let snap: Snapshot | undefined; let sel: string | undefined;
  const arm = (k: string): void => { armed = k; clearTimeout(armTimer); if (k) armTimer = window.setTimeout(() => { armed = ''; repaint(); }, 6000); };

  // Top bar: two figures and five buttons of its own; the flexibility company's are hidden by the role-dso class.
  const nav = document.querySelector('#topbar .nav')!;
  const navBtn = (id: string, ic: string, label: string, tip: string) => `<button id="${id}" class="dso" title="${tip}">${icon(ic)}<span class="lbl">${label}</span></button>`;
  nav.insertAdjacentHTML('beforeend', navBtn('dn-network', 'town', loc('Network'), loc('Every town, your repair crews, and how much new load to connect'))
    + navBtn('dn-research', 'research', loc('Research'), loc('Projects that change how your grid works, for good'))
    + navBtn('dn-force', 'team', loc('Task force'), loc('The people who modernise your company'))
    + navBtn('dn-regulator', 'gavel', loc('Regulator'), loc('What you may bill, and the rules on flexibility'))
    + navBtn('dn-books', 'finance', loc('Books'), loc('Year by year: bills, costs, outages and the queue'))
    + navBtn('dn-league', 'rivals', loc('League'), loc('The regulator\'s league table of grid companies')));
  document.querySelector('#topbar .stat.mw')!.insertAdjacentHTML('afterend', loc`<span class="stat dso room" title="How much more the lenders will lend. Three months past the limit means bankruptcy.">${icon('coin')}<span><small>Loan room</small><b id="d-room"></b></span></span><span class="stat dso queue" title="Load waiting to be connected">${icon('bolt')}<span><small>Queue</small><b id="d-queue"></b></span></span>`);

  // ------------------------------------------------------------------ sheets
  const network = sheet('d-net', (s) => networkSheet(s), (k) => {
    const [kind, v] = k.split(':'); const g = snap?.grid; if (!g) return;
    if (kind === 'town') { network.close(); o.select(v); } else if (kind === 'customers') openCustomers(''); else if (kind === 'hydro') open('hydro');
    else if (kind === 'crews') act({ type: 'crews', level: v as G.CrewLevel });
    else if (kind === 'connect') act({ type: 'connect', share: Math.round((g.connectShare + Number(v)) * 100) / 100 });
  });
  const force = sheet('d-force', (s, a) => forceSheet(s.grid!, a, townName, hourMonth), (k) => {
    const [kind, v, w] = k.split(':'); const g = snap?.grid; if (!g) return;
    if (kind === 'hire') act({ type: 'hireForce', role: v as ForceRole, own: w === 'own' }); else if (kind === 'leave') act({ type: 'leaveForce', role: v as ForceRole }); else if (kind === 'research') open('research');
    else if (kind === 'post') { const ids = api.order(snap!); const at = ids.indexOf(g.force.list.find((d) => d.role === 'flexdev')?.member?.town ?? ''); act({ type: 'post', town: ids[(at + Number(v) + ids.length) % ids.length] }); }
  });
  const regulator = sheet('d-reg', (s, a) => regulatorSheet(s, a), (k) => {
    const [kind] = k.split(':'); if (!snap?.grid) return;
    if (kind === 'lobby') act({ type: 'lobbyFlex' });
    else if (kind === 'pilot') act({ type: 'pilot' });
  });
  let booksPage: BooksPage = 'charts';
  const books = sheet('d-books', (s) => booksSheet(s, booksPage), (k) => { booksPage = k.slice(5) as BooksPage; });
  const league = sheet('d-league', (s) => leagueSheet(s), (k) => { if (k === 'restart') { league.close(); o.restart(); } });
  const sheets: Record<string, Sheet> = { network, research: o.research, force, regulator, books, league };
  const open = (k: string): void => { const sh = sheets[k]; if (!sh || !snap) return; for (const x of Object.values(sheets)) if (x !== sh) x.close(); sh.update(snap); sh.open(); };
  for (const k of Object.keys(sheets)) $(`dn-${k}`).addEventListener('click', () => (sheets[k].isOpen() ? sheets[k].close() : open(k)));

  // Big customers: one town's, or everyone's. Opened from the town pane and the network, so it has no button in the top bar.
  let custTown = '';
  const customers = sheet('d-cust', (s) => customersSheet(s), (k) => {
    const [kind, v] = k.split(':');
    if (kind === 'flex') act({ type: 'offerFlex', id: Number(v) }); else if (kind === 'firm') act({ type: 'makeFirm', id: Number(v) });
    else if (kind === 'town') { customers.close(); o.select(v); } else if (kind === 'all') { custTown = ''; if (snap) customers.update(snap); }
  });
  sheets.customers = customers;
  // Fjällkraft's hydro: opened from the dam on the map, the towns it reaches and the network.
  const hydroPage = sheet('d-hydro', (s, a) => hydroSheet(s, a), (k) => { const [kind, id] = k.split(':'); if (kind === 'hydro') act({ type: 'hydro', town: id }); else if (kind === 'town') { hydroPage.close(); o.select(id); } });
  sheets.hydro = hydroPage;
  // Growing one town's local market. The arrows go through the towns in the list's order.
  let boostTown = '';
  const boostPage = sheet('d-boost', (s, a) => boostSheet(s, boostTown, a), (k) => {
    const [kind, v] = k.split(':'); if (!snap) return;
    if (kind === 'step') { const ids = api.order(snap); boostTown = ids[(ids.indexOf(boostTown) + Number(v) + ids.length) % ids.length]; } else act({ type: kind as 'joinBonus' | 'providerBonus', town: v });
  });
  sheets.boost = boostPage;
  // One town's transformer: refurbish it or order a new one. The arrows work as in the market page.
  let trafoTown = '';
  const trafoPage = sheet('d-trafo', (s, a) => trafoSheet(s, trafoTown, a), (k) => {
    const [kind, v] = k.split(':'); if (!snap) return;
    if (kind === 'step') { const ids = api.order(snap); trafoTown = ids[(ids.indexOf(trafoTown) + Number(v) + ids.length) % ids.length]; }
    else if (kind === 'refurbish') act({ type: 'refurbish', town: v }); else act({ type: 'reinforce', town: v, size: kind.slice(5) as G.TrafoSize });
  });
  sheets.trafo = trafoPage;
  const openCustomers = (town: string): void => { custTown = town; open('customers'); };

  const repaint = (): void => { if (snap) { api.panels(snap, sel); o.repaint(); } };
  // Panes: pointerdown, as the panes are redrawn while time runs.
  const onPane = (e: PointerEvent): void => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('[data-dso]'); if (!b || (b as HTMLButtonElement).disabled || !snap?.grid) return;
    const [kind, a, v] = b.dataset.dso!.split(':'); const g = snap.grid;
    if (kind === 'open') { open(a); return; }
    if (kind === 'customers') { openCustomers(a); return; }
    if (kind === 'boost') { boostTown = a; open('boost'); return; }
    if (kind === 'trafo') { trafoTown = a; open('trafo'); return; }
    if (kind === 'walk') { o.walk(a); return; }
    if (kind === 'look') { act({ type: 'look', id: Number(a), spot: v as Spot }); return; }
    if (kind === 'flex') { act({ type: 'offerFlex', id: Number(a) }); return; } if (kind === 'firm') { act({ type: 'makeFirm', id: Number(a) }); return; }
    if (kind === 'tariff' || kind === 'rush' || kind === 'hydro' || kind === 'strike') {
      if (armed !== b.dataset.dso) { arm(b.dataset.dso!); repaint(); return; }
      arm(''); act(kind === 'strike' ? { type: 'strike', id: Number(a) } : kind === 'rush' ? { type: 'rush', town: a } : kind === 'hydro' ? { type: 'hydro', town: a } : { type: 'peakTariff', town: a }); return;
    }
    const t = g.towns.find((x) => x.id === a);
    if (kind === 'tmw' && t) { act({ type: 'tender', town: a, mw: Math.max(0, t.tender.mw + Number(v)), ceiling: t.tender.ceiling }); return; }
    if (kind === 'tceil' && t) { const c = Math.min(1, Math.max(0.4, Math.round((t.tender.ceiling / LOCAL_MARKET.krPerMwSeason + Number(v)) * 10) / 10)); act({ type: 'tender', town: a, mw: t.tender.mw, ceiling: c * LOCAL_MARKET.krPerMwSeason }); return; }
  };
  $('panel').addEventListener('pointerdown', onPane); $('townpanel').addEventListener('pointerdown', onPane);
  window.addEventListener('pointerdown', (e) => { if (armed && !(e.target as HTMLElement).closest('[data-dso^="tariff"], [data-dso^="rush"], [data-dso^="hydro"], [data-dso^="strike"]')) { arm(''); repaint(); } });

  // ------------------------------------------------------------------ decision cards
  const deck = document.createElement('div'); deck.id = 'd-cards'; $('map').appendChild(deck);
  deck.addEventListener('pointerdown', (e) => {
    e.stopPropagation(); const show = (e.target as HTMLElement).closest<HTMLElement>('[data-show]'); if (show) { o.select(show.dataset.show); if (snap) paintDeck(snap); return; }
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-card]'); if (!b || b.disabled) return;
    const [id, key] = b.dataset.card!.split(':'); o.send({ type: 'dso', action: { type: 'answer', id: Number(id), choice: key } });
  });
  deck.addEventListener('wheel', (e) => e.stopPropagation(), { passive: true });
  const KIND_ICON: Record<string, string> = { request: 'bolt', storm: 'wind', cold: 'temp', flood: 'drop', breakdown: 'wrench', offer: 'team' };
  const paintDeck = (s: Snapshot): void => {
    const g = s.grid!; const c = g.cards[0];
    const html = !c || g.bankrupt || s.finished ? '' : (() => {
      const left = Math.max(0, Math.ceil((c.until - s.hour) / 24));
      const line = (x: typeof c.options[number]) => x.block ? esc(x.block) : x.odds !== undefined ? `${x.cost ? `${money(x.cost)} ` : x.note ? `${esc(x.note)} ` : ''}${oddsBar(x.odds)}` : esc(x.note ?? (x.cost ? money(x.cost) : loc('no cost')));
      const other = c.options.find((x) => x.key === c.fallback); const asks = c.role && g.force.list.find((d) => d.role === c.role)?.member?.name;
      return `<div class="dcard k-${c.kind}"><div class="dch">${asks ? portrait(asks) : `<span class="medal">${icon(c.matter ? MATTERS[c.matter].icon : KIND_ICON[c.kind] ?? 'bolt')}</span>`}<b>${esc(c.title)}</b>${g.cards.length > 1 ? loc`<em title="More decisions waiting behind this one">+${g.cards.length - 1} more</em>` : ''}</div>
        <p>${esc(c.text)}</p>
        <div class="dco">${c.options.map((x) => `<button data-card="${c.id}:${x.key}" ${x.block ? 'disabled' : ''} title="${esc(x.about)}"><b>${esc(x.label)}</b><small>${line(x)}</small></button>`).join('')}</div>
        <div class="dcf"><span>${left <= 1 ? loc('Decide today') : loc`${left} days to decide`}${other ? loc`, or: ${esc(other.label.charAt(0).toLowerCase() + other.label.slice(1))}` : ''}</span>${!c.town || sel === c.town ? '' : loc`<button class="link" data-show="${c.town}">Show ${esc(townName(c.town))}</button>`}</div></div>`;
    })();
    if (deck.dataset.h !== html) { deck.dataset.h = html; deck.innerHTML = html; }
  };

  // ------------------------------------------------------------------ end of the run
  const end = document.createElement('div'); end.id = 'd-end'; end.className = 'modal'; document.body.appendChild(end);
  end.addEventListener('pointerdown', (e) => { const t = e.target as HTMLElement; if (t.closest('[data-restart]')) { end.classList.remove('open'); o.restart(); } else if (t === end || t.closest('[data-close]')) end.classList.remove('open'); });
  let endShown = '';
  const showEnd = (s: Snapshot): void => {
    const g = s.grid!; const key = g.bankrupt ? `b${s.year}` : s.finished ? 'f' : ''; if (!key) { endShown = ''; return; } if (key === endShown) return; endShown = key;
    if (s.finished) return; // the final report (summary.ts) opens by itself
    const y = g.books[g.books.length - 1];
    end.innerHTML = loc`<div class="sheet"><button class="x" data-close aria-label="Close">${icon('x')}</button><h2>${icon('coin')}${esc(g.name)} is bankrupt</h2>
      <p class="lede">The lenders called in the loan in ${MONTHS[s.month]} ${s.year}: ${money(g.debt)} against a limit of ${money(g.debtLimit)}, three months in a row.</p>
      <p class="lede">${y && yearResult(y) < 0 ? loc`The last full year lost ${money(-yearResult(y))}.` : ''} ${y && (y.penalty ?? 0) > y.capex ? loc`Fines for customers left waiting took ${money(y.penalty ?? 0)} that year. Connect them on flexible agreements, buy flexibility, or build in time.` : loc('New transformers are paid for while they are built, but only raise the loan limit once they are in the grid. Order them a few at a time.')}</p>
      <div class="foot"><button data-restart class="go">New game</button></div></div>`;
    end.classList.add('open');
  };

  // ------------------------------------------------------------------ the company pane and the town pane
  function companyPane(s: Snapshot, g: DsoView): string {
    const me = g.league.findIndex((r) => r.you) + 1; const boss = storedFounder();
    const head = loc`<div class="phead"><div><h2><span class="fhead" title="${esc(loc`${boss.name}, managing director${g.director ? `. ${G.DIRECTORS[g.director].label}: ${G.DIRECTORS[g.director].about}` : ''}`)}">${founderFace(boss)}</span>${esc(g.name)}</h2><span class="chips">${g.bankrupt ? loc('<i class="bad">bankrupt</i>') : g.ranked ? loc`<button class="chip" data-dso="open:league" title="The regulator's league table">${icon('rivals')}${ord(me)} of ${g.league.length}</button>` : ''}<i title="Households and firms on your wires">${Math.round(g.customers / 1000)}k customers</i></span></div></div>`;
    if (g.bankrupt) return head + loc('<div class="card"><div class="note warn">Bankrupt. Open the game menu and start a new game to try again.</div></div>');
    const share = g.debt / Math.max(1, g.debtLimit); const last = g.books[g.books.length - 1];
    const lendWarn = g.monthsOverLimit ? loc`<div class="tw neg">Over the limit: bankrupt after ${G.GRID.monthsOverLimitToBankrupt - g.monthsOverLimit} more month${G.GRID.monthsOverLimitToBankrupt - g.monthsOverLimit === 1 ? '' : 's'}</div>` : share > 0.92 ? loc('<div class="tw warnc">Close to the lenders\' limit</div>') : '';
    const moneyTile = loc`<div class="card tile" data-dso="open:books" title="Open the books"><div class="duo"><div title="What the company is worth to its owners now (grid and work in progress, less the loan), against ${START_YEAR}. This is your score."><small>Value created</small><b class="${g.created < 0 ? 'neg' : ''}">${signed(g.created)}</b></div><div title="Last full year: income less running costs, interest, storms and flexibility"><small>Result ${last ? last.year : ''}</small><b class="${last && yearResult(last) < 0 ? 'neg' : ''}">${last ? signed(yearResult(last)) : '–'}</b></div></div>
      <div class="meter-row" title="The lenders allow a loan of up to ${pct(G.GRID.debtLimitShare)} of the grid's value. Interest ${(g.interestRate * 100).toFixed(1)}%."><span>Loan</span><span class="meter${share > 0.95 ? ' bad' : share > 0.88 ? ' warn' : ''}"><i style="width:${(Math.min(1, share) * 100).toFixed(0)}%"></i></span><b>${money(g.debt)} of ${money(g.debtLimit)}</b></div>${lendWarn}</div>`;
    const parts = [[loc('Grid'), g.cap.grid, '#7fb0d8'], [loc('Running costs'), g.cap.opex, '#8fc79a'], [loc('Flexibility'), Math.max(0, g.cap.flex), '#e2a94b']] as const;
    const ptot = parts.reduce((n, x) => n + x[1], 0) || 1;
    const capTile = loc`<div class="card tile" data-dso="open:regulator" title="Open the regulator"><div class="ctitle"><span>${icon('gavel')}Allowed income ${s.year}</span><b>${money(g.expected)}</b></div>
      <div class="mixbar">${parts.map(([l, v, c]) => `<i style="width:${(v / ptot * 100).toFixed(1)}%;background:${c}" title="${l}: ${money(v)}"></i>`).join('')}</div>
      <div class="tw">${g.cap.quality ? loc`Reliability ${last?.year ?? ''}: <span class="${g.cap.quality < 0 ? 'neg' : 'pos'}">${signed(g.cap.quality)}</span>. ` : ''}${g.flexCovered ? loc`Flexibility covered${g.flexReward ? loc` at ${pct(1 + g.flexReward)}` : ''}.` : loc`Flexibility covered from ${g.flexFrom}.`}</div></div>`;
    const qMax = Math.max(1, ...g.towns.map((t) => t.queueMw));
    const worst = [...g.towns].sort((a, b) => b.queueMw - a.queueMw).filter((t) => t.queueMw > 0.05).slice(0, 3);
    const queue = loc`<div class="card tile" data-dso="open:network" title="Open the network"><div class="ctitle"><span>${icon('bolt')}Waiting to connect</span><b class="${g.queueMw > 20 ? 'neg' : ''}">${mw(g.queueMw, 1)}</b></div>
      ${worst.length ? worst.map((t) => `<div class="qrow"><span>${esc(townName(t.id))}</span><span class="meter${t.queueMw > 6 ? ' bad' : ' warn'}"><i style="width:${(t.queueMw / qMax * 100).toFixed(0)}%"></i></span><b>${mw(t.queueMw, 1)}</b></div>`).join('') : loc('<div class="tw">Everyone who asked is connected.</div>')}</div>`;
    const y = g.cur;
    const supply = loc`<div class="card tile" data-dso="open:network" title="Open the network"><div class="ctitle"><span>${icon('wrench')}Supply ${s.year}</span><b>${G.CREWS[g.crews].label} crews</b></div>
      <div class="duo"><div title="Storms this year: repairs and compensation"><small>Storms</small><b>${money(y.storms + y.compensation)}</b></div><div title="Load cut when transformers were overloaded this year"><small>Load cut</small><b class="${y.shedMwh > 0 ? 'neg' : ''}">${y.shedMwh.toFixed(0)} MWh</b></div></div>
      ${last ? loc`<div class="meter-row" title="Minutes without power per customer last year. Under ${G.QUALITY.normMinutes} earns a bonus, over it costs."><span>Minutes off</span><span class="meter${last.saidi > G.QUALITY.normMinutes ? ' bad' : ' good'}"><i style="width:${(Math.min(1, last.saidi / (G.QUALITY.normMinutes * 2)) * 100).toFixed(0)}%"></i></span><b>${Math.round(last.saidi)} (norm ${G.QUALITY.normMinutes})</b></div>` : ''}</div>`;
    const runs = g.research.runs; const lab = [...runs].sort((a, b) => a.readyHour - b.readyHour)[0]; const T = lab && g.research.items.find((x) => x.id === lab.id); const ready = g.research.items.filter((x) => x.state === 'available' && x.block !== NO_ROOM).length; const left = g.research.items.some((x) => x.state !== 'done' && x.block !== NO_ROOM);
    const research = loc`<div class="card tile" data-dso="open:research" title="Open research"><div class="ctitle"><span>${icon('research')}Research</span><b class="${!lab && ready ? 'warnc' : ''}">${lab ? loc`ready ${hourMonth(lab.readyHour)}` : ready ? loc`${ready} to start` : left ? loc('nothing to start') : loc('six in use')}</b></div>
      <div class="labrow"><span>${T ? `${esc(T.name)}${runs.length > 1 ? `, +${runs.length - 1}` : ''}` : loc('Nothing under way')}</span><span class="meter"><i style="width:${lab ? Math.round(Math.min(1, (s.hour - lab.startHour) / (lab.readyHour - lab.startHour)) * 100) : 0}%"></i></span></div></div>`;
    return head + moneyTile + capTile + queue + supply + research + forceTile(g);
  }

  /** A town's cards: its name and chips, transformer, queue, local flexibility and hydro. */
  function townCards(s: Snapshot, g: DsoView, t: DsoTownView): { chips: string; transformer: string; queue: string; flex: string; hydro: string } {
    const snapT = s.towns.find((x) => x.id === t.id)!;
    const load = t.demandMw / t.limitMw;
    const chips = `${snapT.marketOpen ? loc`<i class="mk" title="Local flexibility bought for this winter">local market · ${snapT.needMw.toFixed(1)} MW</i>` : ''}${snapT.activeNow ? loc('<i class="hot">flexibility called now</i>') : ''}${t.buried ? loc('<i title="The lines here are underground. Storms cannot reach them">buried lines</i>') : ''}`;
    const p = t.project;
    const proj = p ? loc`<div class="proj"><div class="kv"><span>New one, ${mw(t.limitMw * p.factor)}, ready January ${p.readyYear}</span><b>${money(p.cost)}</b></div><div class="pbar"><i style="width:${(p.spent / p.cost * 100).toFixed(0)}%"></i></div></div>` : '';
    const rush = (() => {
      if (!p) return '';
      const key = `rush:${t.id}`; const on = armed === key;
      return `<button class="order${on ? ' risk' : ''}" data-dso="${key}" ${p.rushBlock ? 'disabled' : ''} title="${esc(loc`Overtime and air freight: the transformer is ready a year sooner, in January ${p.readyYear - 1}. The extra ${money(p.rushCost)} is a cost, not grid value.`)}"><b>${on ? loc`${money(p.rushCost)}? Again` : loc('Rush it')}</b><small>${p.rushBlock ? esc(p.rushBlock) : loc`${money(p.rushCost)} · ready ${p.readyYear - 1}`}</small></button>`;
    })();
    const order = p ? '' : loc`<button class="order" data-dso="trafo:${t.id}" title="Refurbish it, or order a new one in the size you want"><b>Renew it</b><small class="${t.trafo.condition === 'worn' ? 'worn' : ''}">${trafoLine(t)}</small></button>`;
    const tariff = (() => {
      const key = `tariff:${t.id}`; const on = armed === key; const from = s.year + 1;
      return `<button class="order${on ? ' risk' : ''}" data-dso="${key}" ${t.peakTariffBlock ? 'disabled' : ''} title="${esc(loc`Charge homes and small firms more at the peak hour. Their peak here drops ${pct(g.peakCut)} from January ${from}, which makes room for others. Meters and billing cost ${money(t.peakTariffCost)} once.`)}"><b>${on ? loc`${money(t.peakTariffCost)}? Again` : loc('Peak tariff')}</b><small>${t.peakTariffBlock ? esc(t.peakTariffBlock) : loc`${money(t.peakTariffCost)} · −${pct(g.peakCut)} peak`}</small></button>`;
    })();
    const transformer = loc`<div class="card"><div class="ctitle"><span>${icon('lensLoading')}Transformer</span><b class="${load > 1 && !o.running() ? 'neg' : ''}">${o.running() ? loc`${mw(t.limitMw)} limit` : loc`${t.demandMw.toFixed(0)} of ${t.limitMw.toFixed(0)} MW now`}</b></div>
      ${capBar(t)}<div class="fine tline"><span>${t.wantedMw - t.promisedMw > 0.5 ? loc`Connected ${t.promisedMw.toFixed(0)} of ${mw(t.wantedMw)}` : loc`Connected ${mw(t.promisedMw)}`}</span><span title="Peak load against today's transformer, if everyone who has asked is connected. ${FORECAST}">${s.year}: <b class="${peakTone(t.wantedMw / t.limitMw)}">${pct(t.wantedMw / t.limitMw)}</b> · ${s.year + 3}: <b class="${peakTone(t.outlook3)}">${pct(t.outlook3)}</b></span></div>${proj}<div class="acts2">${p ? rush : order}${tariff}</div></div>`;
    const queue = loc`<div class="card"><div class="ctitle"><span>${icon('bolt')}Waiting to connect</span><b>${mw(t.queueMw, 1)}</b></div>
      ${t.organicWaitMw > 0.05 ? loc`<div class="kv"><span>Homes and small firms</span><b>${mw(t.organicWaitMw, 1)}</b></div>` : ''}
      <div class="fine" title="Each January new load is connected up to the connection share of the limit, plus flexibility secured for the winter (tender and hydro). Some big requests are only on paper and withdraw.">Room in January: ${mw(t.freeMw, 1)}${t.securedMw > 0.05 ? loc`, ${mw(t.securedMw, 1)} by flexibility` : ''}</div>${t.requests.length || t.connected.length ? loc`<button class="order cust" data-dso="walk:${t.id}" title="Walk into town and meet them: offer flexible agreements to those who wait, and make agreements firm once there is room"><b>Big customers</b><small>${[t.requests.length ? loc`${t.requests.length} waiting, ${mw(t.requests.reduce((n, q) => n + q.mw, 0), 1)}` : '', t.connected.some((q) => q.flexible) ? loc`${mw(t.flexibleMw, 1)} flexible` : ''].filter(Boolean).join(' · ') || loc`${t.connected.length} connected`}</small></button>` : ''}</div>`;
    const tr = s.tenders.filter((x) => x.market === 'local' && x.key === t.id).pop();
    const won = tr ? tr.offers.reduce((n, x) => n + x.wonMw, 0) : 0;
    const paid = tr && won > 0 ? tr.offers.reduce((n, x) => n + x.wonMw * x.bid * tr.ceilingKrPerMw, 0) / won : 0;
    const over = Math.max(0, t.designMw - t.limitMw);
    const flex = g.localOpen ? loc`<div class="card"><div class="ctitle"><span>${icon('handshake')}Local flexibility</span><b>tender 1 Nov</b></div>
      <div class="bidrow"><span title="Megawatts to buy in this winter's tender. Flexibility providers bid; what is won can be called on cold evenings, and it counts as room for new connections next January.">Buy</span><span class="stepper"><button class="mini" data-dso="tmw:${t.id}:-1" ${t.tender.mw <= 0 ? 'disabled' : ''} aria-label="One MW less">−</button><b>${mw(t.tender.mw)}</b><button class="mini" data-dso="tmw:${t.id}:1" aria-label="One MW more">+</button></span>
        <span title="The highest price you accept, per MW and season">at</span><span class="stepper"><button class="mini" data-dso="tceil:${t.id}:-0.1" ${t.tender.ceiling <= LOCAL_MARKET.krPerMwSeason * 0.4 + 1 ? 'disabled' : ''} aria-label="Lower price">−</button><b>${money(t.tender.ceiling)}</b><button class="mini" data-dso="tceil:${t.id}:0.1" ${t.tender.ceiling >= LOCAL_MARKET.krPerMwSeason - 1 ? 'disabled' : ''} aria-label="Higher price">+</button></span></div>
      <div class="fine">${over > 0.05 ? loc`Peak over the limit this year: about ${mw(over, 1)}. ` : ''}${tr ? loc`Last tender: ${won.toFixed(1)} of ${tr.needMw.toFixed(1)} MW won${won ? loc` at ${money(paid)} a MW` : ''}.` : loc('No tender here yet.')}</div>
      <button class="order boost${thinAt(t) ? ' pick' : ''}" data-dso="boost:${t.id}" title="Pay customers to become flexible, or pay providers more to offer it here"><b>Boost the market</b><small>${boostLine(t)}</small></button></div>`
      : loc`<div class="card"><div class="ctitle"><span>${icon('handshake')}Local flexibility</span><b>not yet</b></div><div class="fine">Local markets open around ${REFORMS.local.baseYear}${s.year >= G.PILOT.fromYear ? loc(', or now with a pilot') : ''}. <button class="link" data-dso="open:regulator">Regulator</button></div></div>`;
    const h = t.hydro;
    const hydro = h ? (() => {
      const key = `hydro:${t.id}`; const on = armed === key; const cost = h.mw * h.krPerMw;
      const level = waterLevel(h);
      const booked = h.booked && h.booked.year === s.year; const state = h.now > 0 ? loc`${mw(h.now)} until April` : booked ? loc`${mw(h.booked!.mw)} from November` : loc`reservoir ${level}`;
      const tip = h.block ? loc('Each June, once the snow has melted, Fjällkraft sets a price for the coming winter: low after a wet melt, high after a dry one.') : loc`Book ${h.mw} MW from November to March at ${money(h.krPerMw)} a MW, paid now as flexibility. The price follows the melt: high after a dry one, when the water is worth holding back.`;
      return loc`<div class="card hyd"><div class="ctitle"><span>${icon('drop')}Fjällkraft hydro</span><b>${state}</b></div>
        <div class="hrow"><span class="fine" title="It counts as room for new connections in January${h.raised ? loc('. The substation here stands above the spring floods') : ''}">One of the three towns the dam reaches. <button class="link" data-dso="open:hydro">How it works</button></span>
        <button class="order${on ? ' risk' : ''}" data-dso="${key}" ${h.block ? 'disabled' : ''} title="${esc(tip)}"><b>${on ? loc`${money(cost)}? Again` : h.block ? loc('Book hydro') : loc`Book ${h.mw} MW`}</b><small>${h.block ? esc(h.block) : loc`${money(cost)} · Nov to Mar`}</small></button></div></div>`;
    })() : '';
    return { chips, transformer, queue, flex, hydro };
  }
  function townPane(s: Snapshot, g: DsoView, t: DsoTownView, steps: string): string {
    const c = townCards(s, g, t);
    return loc`<div class="phead tp"><h2>${icon('town')}${esc(townName(t.id))}</h2>${steps}<button class="x" data-act="home" title="Close (Esc)" aria-label="Close">${icon('x')}</button><span class="chips"><i title="Households and firms on the wires here">${Math.round(t.customers / 1000)}k customers</i>${c.chips}</span></div>${c.transformer}${c.queue}${c.flex}${c.hydro}`;
  }

  // ------------------------------------------------------------------ sheets
  /** The two standing orders for the whole grid: the size of the repair crews, and how full to run the transformers. */
  function netSettings(g: DsoView): string {
    const crews = (Object.keys(G.CREWS) as G.CrewLevel[]).map((k) => `<button type="button" role="radio" aria-checked="${g.crews === k}" class="pickm${g.crews === k ? ' on' : ''}" data-do="crews:${k}" title="${CREW_ABOUT[k]}"><span class="medal">${medalSvg(CREW_ICON[k])}</span><b>${G.CREWS[k].label}</b></button>`).join('');
    return loc`<div class="netset"><section><h3>Repair crews</h3><div class="ns"><div class="medals">${crews}</div><p class="fine">${CREW_ABOUT[g.crews]}</p></div></section>
      <section><h3>Connecting new load each January</h3><div class="ns"><span class="stepper"><button class="mini" data-do="connect:-0.05" ${g.connectShare <= G.GRID.connectMin + 0.001 ? 'disabled' : ''} aria-label="Less">−</button><b>${pct(g.connectShare)}<small>of the limit</small></b><button class="mini" data-do="connect:0.05" ${g.connectShare >= G.GRID.connectMax - 0.001 ? 'disabled' : ''} aria-label="More">+</button></span>
        <p class="fine" title="Cut load costs you ${money(G.QUALITY.shedKrPerMwh)} per MWh">${g.connectShare > 1.001 ? loc('Past the limit fewer wait, but cold evenings overload transformers and load is cut.') : g.connectShare < 0.999 ? loc('Below the limit there is a margin on cold evenings, but more people wait.') : loc('Up to the limit, plus flexibility secured for the winter. The rest waits.')}</p></div></section></div>`;
  }
  function networkSheet(s: Snapshot): string {
    const g = s.grid!; const rows = api.order(s).map((id) => g.towns.find((t) => t.id === id)!);
    return loc`<h2>${icon('town')}Network</h2>${netSettings(g)}
      <table class="dtab"><tr><th>Town</th><th>Limit</th><th title="An old transformer breaks down more often. Red: worn out">Built</th><th>Connected and wanted</th><th title="${FORECAST}">Peak in ${s.year + 3}</th><th>Waiting</th><th>New transformer</th><th>Tender</th></tr>
      ${rows.map((t) => `<tr class="pick"><td><button class="tlink" data-do="town:${t.id}">${esc(townName(t.id))}</button></td><td>${mw(t.limitMw)}</td><td class="${t.trafo.condition === 'worn' ? 'neg' : ''}">${t.trafo.built}</td><td class="cb">${capBar(t)}</td><td class="${peakTone(t.outlook3)}">${pct(t.outlook3)}</td><td>${t.queueMw > 0.05 ? mw(t.queueMw, 1) : '–'}</td><td>${t.project ? loc`ready ${t.project.readyYear}` : '–'}</td><td>${g.localOpen && t.tender.mw ? mw(t.tender.mw) : '–'}</td></tr>`).join('')}</table>
      <div class="fine">Bar: connected load, wanted load behind it, and the notch at the transformer limit. Pick a town to act there. <button class="link" data-do="customers">See all big customers</button><br>Fjällkraft's hydro reaches only ${townNames(nearDam(g))}. <button class="link" data-do="hydro">Book hydro</button></div>`;
  }
  function customersSheet(s: Snapshot): string {
    const g = s.grid!; const list = api.order(s).map((id) => g.towns.find((t) => t.id === id)!).filter((t) => !custTown || t.id === custTown);
    const one = custTown ? list[0] : undefined;
    const rows = list.flatMap((t) => [
      ...t.requests.map((q) => ({ t, q, state: loc('Waiting'), key: 'flex', act: loc('Flexible agreement'), tip: flexTip(g) })),
      ...t.connected.filter((q) => q.flexible).map((q) => ({ t, q, state: loc('Flexible'), key: 'firm', act: loc('Make it firm'), tip: loc('It pays the rest of the fee, counts against the transformer like everyone else, and is no longer cut first.') })),
      ...t.connected.filter((q) => !q.flexible).map((q) => ({ t, q, state: loc('Firm'), key: '', act: '', tip: '' }))]);
    const cut = g.cur.curtailedMwh ?? 0;
    return loc`<h2>${icon('handshake')}Big customers${one ? `, ${esc(townName(one.id))}` : ''}</h2>
      <p class="lede">A flexible agreement connects a customer at once, even without room. It is cut first when the transformer is overloaded. ${one ? loc`Here ${t1(one.flexibleMw)} of at most ${mw(one.flexLimitMw, 1)} may be on such terms.` : loc`At most ${pct(g.flexShare)} of each transformer may be on such terms.`} ${cut >= 0.5 ? loc`Cut so far this year: ${Math.round(cut)} MWh.` : loc('Nobody has been cut this year.')}</p>
      ${rows.length ? loc`<table class="dtab cust"><tr>${one ? '' : '<th>Town</th>'}<th>Customer</th><th>Size</th><th>Terms</th><th>Since</th><th></th></tr>
      ${rows.map(({ t, q, state, key, act: label, tip }) => `<tr>${one ? '' : `<td><button class="tlink" data-do="town:${t.id}">${esc(townName(t.id))}</button></td>`}<td>${esc(q.name)}</td><td>${mw(q.mw, 1)}</td><td class="${state === loc('Waiting') ? 'warnc' : state === loc('Flexible') ? 'pos' : ''}">${state}${q.look?.clues.length ? loc`<span class="srs" title="How serious it looks, from what you have seen">${oddsBar(q.look.serious)}</span>` : ''}</td><td>${q.year}</td><td>${key ? `<button class="order" data-do="${key}:${q.id}" ${q.block ? 'disabled' : ''} title="${esc(tip)}"><b>${label}</b><small>${q.block ? esc(q.block) : feeLine(q, key === 'flex' ? g.drawUpKr : 0)}</small></button>` : ''}</td></tr>`).join('')}</table>` : loc`<div class="fine">No big customers ${one ? 'here ' : ''}yet.</div>`}
      ${one ? loc('<div class="fine"><button class="link" data-do="all">Show every town</button></div>') : ''}`;
  }

  function regulatorSheet(s: Snapshot, a: string): string {
    const g = s.grid!; const c = g.cap;
    const part = (label: string, kr: number, tip: string) => `<div class="kv" title="${tip}"><span>${label}</span><b class="${kr < 0 ? 'neg' : ''}">${kr < 0 ? '−' : ''}${money(Math.abs(kr))}</b></div>`;
    const lobbyKey = 'lobby:1'; const pilotKey = 'pilot:1'; const maxed = g.flexReward >= G.FLEX_LOBBY.max - 1e-9;
    const lobby = loc`<button data-confirm="${lobbyKey}" class="${a === lobbyKey ? 'risk' : ''}" ${g.bankrupt || maxed ? 'disabled' : ''} title="Argue that flexibility deserves a reward: the cap then covers more than it costs. Each attempt costs more."><b>${a === lobbyKey ? loc`Spend ${money(g.lobbyCost)}? Press again` : loc('Lobby for a flexibility reward')}</b><small>${maxed ? loc('At the most the regulator will give') : `${money(g.lobbyCost)} · ${oddsBar(G.FLEX_LOBBY.chance)}`}</small></button>`;
    const pilot = loc`<button data-confirm="${pilotKey}" class="${a === pilotKey ? 'risk' : ''}" ${g.pilotBlock ? 'disabled' : ''} title="Build a market platform and open local flexibility markets in every town now. Half of what you pay for flexibility is covered by an innovation grant until ${REFORMS.local.baseYear}."><b>${a === pilotKey ? loc`Build for ${money(g.pilotCost)}? Press again` : loc('Open a pilot local market')}</b><small>${g.pilotBlock ? esc(g.pilotBlock) : loc`${money(g.pilotCost)} platform · ${pct(G.PILOT.grantShare)} grant`}</small></button>`;
    return loc`<h2>${icon('gavel')}Regulator</h2><p class="lede">You bill your customers exactly what the regulator allows each year. Building grid raises it; outages and cut load lower it.</p>
      <div class="dgrid"><section><h3>Allowed income ${s.year}</h3>
        ${part(loc('Grid'), c.grid, loc`A return of ${(g.wacc * 100).toFixed(1)}% on a grid value of ${money(g.rab)}, plus its wear. The return is set every four years.`)}${part(loc('Running costs'), c.opex, loc`Per customer, ${pct(G.GRID.efficiencyPerYear)} less each year until the return is set again`)}
        ${c.quality ? part(loc`Reliability ${s.year - 1}`, c.quality, loc`Under ${G.QUALITY.normMinutes} minutes without power per customer earns a bonus; more costs. Cut load costs ${money(G.QUALITY.shedKrPerMwh)} per MWh.`) : ''}${c.flex ? part(loc('Flexibility'), c.flex, loc('What you paid for flexibility last year, covered')) : ''}
        <div class="kv tot"><span>Total</span><b>${money(g.expected)}</b></div></section>
      <section><h3>Flexibility</h3><p class="fine">${g.flexCovered ? loc`The cap covers what you pay for local flexibility${g.flexReward ? loc`, at ${pct(1 + g.flexReward)}` : ''}.` : loc`Until ${g.flexFrom} what you pay for flexibility comes out of your result. From ${g.flexFrom} the cap covers it${g.flexReward ? loc`, at ${pct(1 + g.flexReward)}` : ''}.`}</p>
        <div class="dacts">${lobby}${g.localOpen && !g.pilot ? '' : pilot}</div></section></div>`;
  }

  function leagueSheet(s: Snapshot): string {
    const g = s.grid!; const final = s.finished;
    if (!g.ranked) return loc`<h2>${icon('rivals')}League table</h2><p class="lede">The regulator compares six grid companies once a year: value created, the average bill, minutes without power and the queue. The first table comes in January ${START_YEAR + 1}.</p>`;
    const cell = (v: string, p: number) => loc`<td><span>${v}</span><i class="lp" style="--p:${p / 50}" title="${p} of 50 points"></i></td>`;
    const r = (x: LeagueRow, i: number) => `<tr class="${x.you ? 'you' : ''}"><td>${i + 1}</td><td>${esc(x.name)}${x.moves?.length ? `<small title="${esc(x.moves.map((m) => `${m.year}: ${m.text}`).join('\n'))}">${x.moves[x.moves.length - 1].year}: ${esc(x.moves[x.moves.length - 1].text)}</small>` : ''}</td>${cell(signed(x.value), x.points.value)}${cell(loc`${Math.round(x.bill).toLocaleString(LOCALE)} kr`, x.points.bill)}${cell(String(Math.round(x.saidi)), x.points.saidi)}${cell(pct(x.queue), x.points.queue)}<td class="tot">${x.total}</td></tr>`;
    return loc`<h2>${icon('rivals')}${final ? loc('Final standings') : loc('League table')}</h2><p class="lede">${final ? loc`The regulator's verdict on ${START_YEAR}–${END_YEAR}, difficulty ${DIFFICULTY[g.level].label.toLowerCase()}.` : loc('The regulator compares grid companies every year.')} Each column gives up to 50 points: 25 is the average company.${final ? '' : loc(' Lead it in January, and the ones behind you make a move to catch up.')}</p>
      <table class="dtab league"><tr><th></th><th>Grid company</th><th title="What the company is worth to its owners now, against ${START_YEAR}">Value created</th><th title="Average bill per customer and year">Bill</th><th title="Minutes without power per customer and year">Minutes off</th><th title="Share of wanted load left waiting">Queue</th><th>Points</th></tr>
      ${g.league.map(r).join('')}</table>${final ? loc('<div class="foot"><button class="go" data-do="restart">New game</button></div>') : ''}`;
  }

  // ------------------------------------------------------------------ api
  let lastTop = ''; let pausedAt = -1; let lastMonth = -1;
  /** What came of a decision, in words. */
  const said = (s: Snapshot, r: NonNullable<Snapshot['dsoResult']>): void => {
    const a = r.action; if (a.type === 'look' && r.ok) return; if (!r.ok) { o.toast(loc('That cannot be done now.'), true); return; }
    const news = s.events.filter((e) => e.own).pop(); if (news) { o.toast(news.text, news.kind === 'loss', 6000); return; }
    if (a.type === 'answer') { const quiet: Record<string, string> = { queue: loc('It joins the queue.'), cut: loc('Load is cut in turns until the cold lets go.'), wait: loc('Your own crews carry on.') }; if (quiet[a.choice]) o.toast(quiet[a.choice]); return; }
    const t = 'town' in a ? s.grid!.towns.find((x) => x.id === a.town) : undefined; const name = t ? townName(t.id) : '';
    if (a.type === 'reinforce' && t?.project) o.toast(loc`New transformer for ${name} ordered, ready in January ${t.project.readyYear}.`);
    else if (a.type === 'research') { const T = s.grid!.research.items.find((x) => x.id === a.id); if (T?.run) o.toast(loc`Research started: ${T.name}, ready in ${hourMonth(T.run.readyHour)}.`); }
    else if (a.type === 'hireForce') { const m = s.grid!.force.list.find((d) => d.role === a.role)?.member; if (m) o.toast(loc`${m.name} joins the task force.`); }
    else if (a.type === 'leaveForce') o.toast(loc('The desk is free.'));
    else if (a.type === 'refurbish') o.toast(loc`The transformer in ${name} has new oil and new windings.`);
    else if (a.type === 'rush' && t?.project) o.toast(loc`The transformer for ${name} is now due in January ${t.project.readyYear}.`);
    else if (a.type === 'joinBonus' && t) o.toast(loc`Homes and firms in ${name} can join: about ${mw(t.market.joinMw, 1)} more for providers to sign.`);
    else if (a.type === 'providerBonus' && t) o.toast(loc`Providers get a quarter more for what they win in ${name}, for ${G.PROVIDER_BONUS.winters} winters.`);
    else if (a.type === 'peakTariff' && t) o.toast(loc`${name} gets a peak tariff from January ${t.peakTariffFrom}.`);
    else if (a.type === 'hydro' && t?.hydro?.booked) o.toast(loc`${mw(t.hydro.booked.mw)} of hydro booked for ${name}, November to March.`);
  };
  const api: DsoUi = {
    click: onPane,
    deck: (host) => { host.appendChild(deck); },
    town: {
      sites: (s, id) => { const t = s.grid?.towns.find((x) => x.id === id); return t ? bigSites(t) : []; },
      name: (s, id, lot) => { const t = s.grid?.towns.find((x) => x.id === id); return t ? bigName(t, lot) : ''; },
      waiting: (s, id) => s.grid?.towns.find((x) => x.id === id)?.queueMw ?? 0,
      chips: (s, id) => { const g = s.grid; const t = g?.towns.find((x) => x.id === id); return g && t ? townCards(s, g, t).chips : ''; },
      card: (s, id, lot) => {
        const g = s.grid; const t = g?.towns.find((x) => x.id === id); if (!g || !t) return '';
        if (!lot) return townOverview(s, t, capBar(t), townName(id));
        if (lot.startsWith('big:')) return bigCard(s, g, t, lot, armed);
        const c = townCards(s, g, t); return loc`<div class="tvc-h">${icon('lensLoading', 'aico')}<div><h3>Substation</h3><span>${mw(t.limitMw)}, built ${t.trafo.built}</span></div></div>${c.transformer}${c.flex}${c.hydro}`;
      },
    },
    order(s) { const g = s.grid; if (!g) return s.towns.map((t) => t.id); return [...g.towns].sort((a, b) => b.outlook3 - a.outlook3 || a.id.localeCompare(b.id)).map((t) => t.id); },
    update(s) {
      snap = s; const g = s.grid; if (!g) return;
      const top = `${g.bankrupt ? loc('Bankrupt') : money(Math.max(0, g.debtLimit - g.debt))}|${mw(g.queueMw, 1)}|${g.debt > g.debtLimit}`;
      if (top !== lastTop) { lastTop = top; const [room, q, red] = top.split('|'); $('d-room').textContent = room; $('d-room').style.color = red === 'true' || g.bankrupt ? 'var(--red)' : ''; $('d-queue').textContent = q; }
      for (const sh of Object.values(sheets)) sh.update(s);
      paintDeck(s);
      if (s.hour < pausedAt) pausedAt = -1;
      // The first of June each year: the price is set. Said the first summer, and later when one of the towns will be tight.
      if (s.month === 5 && lastMonth === 4) { const near = nearDam(g); if (s.year === START_YEAR || near.some((t) => t.winterPeak > 0.97)) o.toast(loc`The snow has melted and Fjällkraft has set its price for the winter. Hydro can be booked until October for the towns near the dam: ${townNames(near)}.`, false, 9000); }
      lastMonth = s.month;
      if (s.autoPaused && s.hour !== pausedAt && dsoStop(s)) {
        pausedAt = s.hour;
        // On 1 January the newspaper opens instead (report.ts).
        if (s.month !== 0) { const free = nearDam(g).filter((t) => !t.hydro.block); const hydro = free.length ? loc`This is the last month to book hydro for ${townNames(free)}.` : ''; o.toast(loc`Winter is coming. ${g.localOpen ? loc('Set the local tenders before 1 November. ') : ''}${hydro}`.trim(), false, 8000); }
      } else if (!s.dsoResult) { const bad = s.events.find((e) => e.own && e.kind === 'loss'); const lab = bad ? undefined : s.events.find((e) => e.own && NEWS.ownNews.test(e.text)); if (bad) o.toast(bad.text, true, 7000); else if (lab) o.toast(lab.text, false, 8000); }
      if (s.dsoResult) said(s, s.dsoResult);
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
      const steps = loc`<button class="x tstep" data-step="${pv}" title="Previous town: ${esc(townName(pv))}">${chev('M7 2L2 8l5 6')}</button><button class="x tstep" data-step="${nx}" title="Next town: ${esc(townName(nx))}">${chev('M3 2l5 6-5 6')}</button>`;
      const html2 = townPane(s, g, t, steps); if (el.dataset.h !== html2) { const top2 = el.scrollTop; el.dataset.h = html2; el.innerHTML = html2; el.scrollTop = top2; }
    },
    hydro(): void { open('hydro'); },
    show(sheet): void { open(sheet); },
    townList(s, selected) {
      const g = s.grid; const list = document.getElementById('town-list'); if (!g || !list) return;
      const html = api.order(s).map((id) => {
        const t = g.towns.find((x) => x.id === id)!; const spec = TOWNS.find((x) => x.id === id)!; const snapT = s.towns.find((x) => x.id === id)!;
        const badge = t.project ? loc`<em class="bd mk" title="New transformer ready ${t.project.readyYear}">${t.project.readyYear}</em>` : t.trafo.condition === 'worn' ? loc`<em class="bd old" title="The transformer is from ${t.trafo.built} and worn out: it may break down">worn</em>` : snapT.marketOpen ? loc('<em class="bd mk" title="Local flexibility bought for this winter">market</em>') : '';
        return loc`<button class="town-row d${selected === id ? ' on' : ''}" data-town="${id}"><span class="tn">${esc(spec.name)}<i class="zone">${spec.zone}</i></span>
          <span class="tv" title="Expected peak in ${s.year + 3} against today's transformer. ${FORECAST}"><small>${s.year + 3}</small><b class="${peakTone(t.outlook3)}">${pct(t.outlook3)}</b></span>${capBar(t)}
          <span class="tm"><span>${badge}${t.queueMw > 0.05 ? loc`<b>${mw(t.queueMw, 1)}</b> waiting` : loc('nobody waiting')}</span><span>${t.hydro ? loc`<i class="dam" title="Near the dam: Fjällkraft's hydro can take load off this town in winter">${icon('drop')}</i>` : ''}${mw(t.limitMw)}</span></span></button>`;
      }).join('');
      if (list.dataset.h !== html) { list.dataset.h = html; const top = list.scrollTop; list.innerHTML = html; list.scrollTop = top; }
    },
  };
  return api;
}

/** The moments the clock stops for planning: 1 January and 1 October. Other stops are for a decision card. */
export const dsoStop = (s: Snapshot): boolean => s.day === 1 && (s.month === 0 || s.month === 9);
/** The news a grid company cares about: its own, the grid's, the weather's and the results of its tenders, not who signed which freezer. */
export const dsoNews = (e: Snapshot['events'][number]): boolean => !!e.own || (e.kind === 'grid' && !NEWS.gridRoutine.test(e.text)) || (e.kind === 'world' && !NEWS.standard.test(e.text)) || (e.kind === 'market' && !NEWS.tenderRoutine.test(e.text));
