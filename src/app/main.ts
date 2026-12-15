// Page wiring: top bar, lenses, news feed, side panel and the link to the simulation worker.
import { ASSETS, POACH, RETENTION, ASSET_TYPES, FAST_RESERVE_NEED_MW, FINANCE, HUBS, START_YEAR, TOWNS, leadMonths } from '../sim/data.ts';
import type { AssetType } from '../sim/data.ts';
import type { Action, LedgerKey } from '../sim/sim.ts';
import { PLAYER_BOTS } from '../sim/bots.ts';
import { COMPANY_COLORS, MapView, type Lens } from './mapview.ts';
import type { Snapshot, ToWorker } from './protocol.ts';
import { createMarkets } from './markets.ts';
import { createResearch, researchSummary } from './research.ts';
import { createSummary } from './summary.ts';
import { createReport } from './report.ts'; import { createGuide } from './guide.ts';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const money = (kr: number) => (Math.abs(kr) >= 1e6 ? `${(kr / 1e6).toFixed(1)} Mkr` : `${Math.round(kr / 1000)} kkr`);
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const css = (c: number) => '#' + c.toString(16).padStart(6, '0');

const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
const send = (m: ToWorker) => worker.postMessage(m);
const map = new MapView();
const markets = createMarkets(send); const research = createResearch(send); const summary = createSummary(() => $('restart').click());
const report = createReport((v) => { speed = v; send({ type: 'speed', hoursPerSecond: v }); paintButtons(); }, () => speed);
const guide = createGuide();
/** Rival the player has pressed Buy on once; a second press confirms. */
let takeArmed = '';
/** The lobbying button pressed once ('fast:faster'), waiting for the confirming press. */
let lobbyArmed = '';
let snap: Snapshot | undefined; let speed = 168; let strategy = 'manual'; let financeOpen = false; let portfolioOpen = false; let seed = 1; let lastPanel = 0; /** Speed to return to once the player has answered the event that paused the game. */ let resumeSpeed = 0;

const SPEEDS: [string, number][] = [['Pause', 0], ['Day', 24], ['Week', 168], ['Month', 720], ['Year', 4380]];
const LENSES: [Lens, string, string, string, [string, string]][] = [
  ['loading', 'Grid loading', 'How hard each line and transformer is working. Bar: typical load. Tick: recent peak. Notch: the limit. Pause for exact figures.', 'linear-gradient(90deg,#2f7fd0,#f2f2f2,#ff9a2e,#e0261c)', ['idle', 'at limit']],
  ['price', 'Prices', 'Wholesale price in each zone, and towns where the grid company is buying local flexibility.', 'linear-gradient(90deg,#f1e4ff,#a66bff,#4a1fb8)', ['0', '1,300 kr/MWh']],
  ['potential', 'Flexibility potential', 'Flexible customers nobody has signed yet. Bigger halo, more megawatts.', 'linear-gradient(90deg,#25d6e833,#25d6e8)', ['little', 'a lot']],
  ['value', 'Grid value', 'Where helping the grid pays. Strained transformers pay more for flexibility.', 'linear-gradient(90deg,#cfd4d2,#ff4fa3,#b3002d)', ['little', 'a lot']],
  ['contracts', 'Contracts', 'Who controls the flexibility in each town.', `linear-gradient(90deg,${css(COMPANY_COLORS.player)} 0 25%,${css(COMPANY_COLORS.fjordflex)} 25% 50%,${css(COMPANY_COLORS.voltbjorn)} 50% 75%,${css(COMPANY_COLORS.kilowatt)} 75%)`, ['you · Fjordflex · Voltbjörn · Kilowatt', '']],
];

// Line icons for the top bar (24 x 24, stroke only), in the same style as the research tree.
const NAV_ICONS: Record<string, string> = {
  guide: '<path d="M4 5a2 2 0 012-2h13v16H6a2 2 0 00-2 2z"/><path d="M4 21V5M9 8h6M9 12h4"/>',
  brand: '<path d="M13 2L5 13h6l-1 9 8-12h-6z"/>',
  coin: '<circle cx="12" cy="12" r="8.5"/><path d="M9 9.5h6M9 9.5v5.5M9 12.3h4.5"/>',
  assets: '<path d="M3 20V10l5 3V10l5 3V5h4v15z"/><path d="M3 20h18"/>',
  markets: '<path d="M4 20V4M4 20h16"/><path d="M7 15l4-4 3 2 5-6"/><path d="M16 7h3v3"/>',
  research: '<path d="M9 3h6M10 3v6l-5 9a2 2 0 002 3h10a2 2 0 002-3l-5-9V3"/><path d="M7.5 15h9"/>',
  finance: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 10h18M7 15h4"/>',
  who: '<circle cx="12" cy="8" r="3.5"/><path d="M5 20c1-4 4-6 7-6s6 2 7 6"/>',
  restart: '<path d="M4 12a8 8 0 108-8H7"/><path d="M10 1L7 4l3 3"/>',
};
const navIcon = (k: string) => `<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${NAV_ICONS[k]}</svg>`;
const SPEED_TIPS: Record<number, string> = { 0: 'Pause (space)', 24: 'One day per second', 168: 'One week per second', 720: 'One month per second', 4380: 'Half a year per second' };
/** Pause bars, then one to four play chevrons as time runs faster. */
function speedIcon(v: number): string {
  const n = v === 0 ? 0 : v <= 24 ? 1 : v <= 168 ? 2 : v <= 720 ? 3 : 4; const w = n ? 7 + n * 5 : 12;
  const body = n ? Array.from({ length: n }, (_, i) => `<path d="M${3 + i * 5} 3l5 5-5 5"/>`).join('') : '<path d="M4 3v10M9 3v10"/>';
  return `<svg class="sp" viewBox="0 0 ${w} 16" width="${w}" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
}
function buildChrome(): void {
  $('topbar').innerHTML = `<span class="brand">${navIcon('brand')}Fjällmark</span><span class="date" id="date"></span>
    <span class="speed" id="speed">${SPEEDS.map(([l, v]) => `<button data-v="${v}" title="${SPEED_TIPS[v]}">${speedIcon(v)}<span>${l}</span></button>`).join('')}</span>
    <span class="stat cash">${navIcon('coin')}<span><small>Your cash</small><b id="s-cash"></b></span></span><span class="stat"><small>Portfolio</small><b id="s-mw"></b></span>
    <span class="spacer"></span>
    <span class="nav"><button id="portfolio-btn" title="Every group of assets you hold, worst first">${navIcon('assets')}Assets</button><button id="markets-btn" title="Choose which product each asset group serves, and set your bids">${navIcon('markets')}Markets</button><button id="research-btn" title="Tools and technology">${navIcon('research')}<span class="rlabel"><span id="r-name">Research</span><i class="rprog" id="r-prog"><i></i></i></span><em id="r-badge"></em></button><button id="finance-btn" title="Income, costs and cash year by year">${navIcon('finance')}Finances</button><button id="guide-btn" class="icon-only" title="Encyclopedia: how flexibility works, with links to flex-wiki" aria-label="Encyclopedia">${navIcon('guide')}<span>Guide</span></button></span>
    <span class="who" title="Who runs your company: you, or a script">${navIcon('who')}<select id="strategy"><option value="manual">You</option>${Object.entries(PLAYER_BOTS).map(([k, v]) => `<option value="${k}">${esc(v.label)}</option>`).join('')}</select></span>
    <button id="restart" class="icon-only" title="Restart from 2012 with new weather and luck" aria-label="Restart">${navIcon('restart')}<span>Restart</span></button>`;
  $('lenses').innerHTML = '<span>Map lens</span>' + LENSES.map(([k, l]) => `<button data-l="${k}">${l}</button>`).join('');
  const legend = document.createElement('div'); legend.id = 'legend'; $('map').appendChild(legend);
  const alerts = document.createElement('div'); alerts.id = 'alerts'; $('map').appendChild(alerts);
  alerts.addEventListener('pointerdown', (e) => {
    const bi = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-inc]'); if (bi && !bi.disabled) { e.stopPropagation(); const [id, choice] = bi.dataset.inc!.split(':'); send({ type: 'act', action: { type: 'respond', id: Number(id), choice } }); return; }
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-neg]'); if (!b || b.disabled) return; e.stopPropagation();
    const [id, choice] = b.dataset.neg!.split(':');
    send({ type: 'act', action: { type: 'negotiate', id: Number(id), choice: choice as 'bonus' | 'talk' | 'release' } });
  });
  $('speed').addEventListener('click', (e) => { const b = (e.target as HTMLElement).closest('button'); if (!b) return; speed = Number(b.dataset.v); resumeSpeed = 0; send({ type: 'speed', hoursPerSecond: speed }); paintButtons(); });
  $('lenses').addEventListener('click', (e) => { const b = (e.target as HTMLElement).closest('button'); if (!b) return; if (b.id === 'tilt-btn') { map.tilted = !map.tilted; try { localStorage.setItem('tilt', map.tilted ? '1' : ''); } catch { /* no storage */ } } else map.lens = b.dataset.l as Lens; paintButtons(); });
  ($('strategy') as HTMLSelectElement).value = strategy;
  $('strategy').addEventListener('change', (e) => { strategy = (e.target as HTMLSelectElement).value; start(); });
  $('restart').addEventListener('click', () => { seed = 1 + Math.floor(Math.random() * 9999); start(); });
  window.addEventListener('keydown', (e) => { if (e.code === 'Space') { e.preventDefault(); speed = speed ? 0 : 168; send({ type: 'speed', hoursPerSecond: speed }); paintButtons(); } });
  $('guide-btn').addEventListener('click', () => guide.toggle());
  $('finance-btn').addEventListener('click', () => { financeOpen = !financeOpen; renderFinance(); });
  $('markets-btn').addEventListener('click', () => { markets.toggle(); if (snap) markets.update(snap); });
  $('research-btn').addEventListener('click', () => { research.toggle(); if (snap) research.update(snap); });
  $('finance').addEventListener('pointerdown', (e) => { if (e.target === $('finance') || (e.target as HTMLElement).closest('[data-close]')) { financeOpen = false; renderFinance(); } });
  // pointerdown, not click: the panel is redrawn several times a second and a click can lose its button halfway.
  const onAct = (e: PointerEvent): void => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-act]'); if (!b || b.disabled || !snap) return;
    const [kind, a, b2, b3] = b.dataset.act!.split(':');
    if (kind === 'finance') { financeOpen = true; renderFinance(); return; }
    if (kind === 'portfolio') { portfolioOpen = true; renderPortfolio(); return; }
    if (kind === 'markets') { markets.open(); markets.update(snap); return; }
    if (kind === 'research') { research.open(); research.update(snap); return; }
    const action: Action = kind === 'staff' ? { type: 'setStaff', staff: snap.player.staff + Number(a) }
      : kind === 'battery' ? { type: 'buyBattery', town: a, count: 1 }
      : kind === 'sell' ? { type: 'sellBattery', town: a, count: 1 }
      : kind === 'release' ? { type: 'release', town: a, asset: b2 as 'industry', count: 1 }
      : kind === 'poach' ? { type: 'poach', from: b3, town: a, asset: b2 as 'industry' }
      : { type: 'recruit', town: a, asset: b2 as 'industry', count: 1 };
    // An order that would take the company past its credit limit before it earns needs a second press.
    const risk = b.dataset.risk;
    if (risk && armed !== b.dataset.act) { armed = b.dataset.act!; clearTimeout(armTimer); armTimer = window.setTimeout(() => { armed = ''; }, 6000); toast(risk + ' Press again to go ahead.', true, 6000); return; }
    armed = '';
    send({ type: 'act', action });
  };
  $('postmortem').addEventListener('pointerdown', (e) => {
    const t = e.target as HTMLElement;
    if (t.closest('[data-restart]')) { $('postmortem').className = ''; seed = 1 + Math.floor(Math.random() * 9999); start(); }
    else if (t === $('postmortem') || t.closest('[data-close]')) $('postmortem').className = '';
  });
  $('panel').addEventListener('pointerdown', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-take]');
    if (b && !b.disabled) { e.stopPropagation(); lobbyArmed = ''; const id = b.dataset.take!; if (takeArmed === id) { takeArmed = ''; send({ type: 'act', action: { type: 'takeover', target: id } }); } else { takeArmed = id; if (snap) renderPanel(snap); } return; }
    const l = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-lobby]');
    if (l && !l.disabled) { e.stopPropagation(); takeArmed = ''; const id = l.dataset.lobby!; if (lobbyArmed === id) { lobbyArmed = ''; const [reform, direction] = id.split(':') as ['fast' | 'local', 'faster' | 'slower']; send({ type: 'act', action: { type: 'lobby', reform, direction } }); } else { lobbyArmed = id; if (snap) renderPanel(snap); } return; }
    if (takeArmed) takeArmed = ''; if (lobbyArmed) lobbyArmed = '';
    onAct(e);
  });
  $('portfolio-btn').addEventListener('click', () => { portfolioOpen = !portfolioOpen; renderPortfolio(); });
  $('portfolio').addEventListener('pointerdown', (e) => {
    if (e.target === $('portfolio') || (e.target as HTMLElement).closest('[data-close]')) { portfolioOpen = false; renderPortfolio(); return; }
    onAct(e);
  });
  paintButtons();
}
const short = (label: string) => label.replace(/ \(.*/, '');
const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const dayLabel = (h: number) => { const d = Math.floor((h % 8760) / 24); const m = MONTH_FIRST.findLastIndex((x) => d >= x); return `${d - MONTH_FIRST[m] + 1} ${SHORT_MONTHS[m]}`; };
const MONTH_FIRST = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334];
const readyLabel = (h: number) => `${SHORT_MONTHS[Math.min(11, Math.floor((h % 8760) / 730))]} ${START_YEAR + Math.floor(h / 8760)}`;
const perYear = (kr: number) => `<span class="${kr < 0 ? 'neg' : 'pos'}">≈ ${kr < 0 ? '−' : '+'}${money(Math.abs(kr))}/yr</span>`;
let armed = ''; let armTimer = 0; let wasBankrupt = false;
const RECURRING: LedgerKey[] = ['winter', 'tariff', 'fast', 'local', 'arbitrage', 'penalties', 'staff', 'overhead', 'upkeep', 'interest'];
/** The company's result per month over roughly the last twelve months, without one-off signing and battery purchases. */
function monthlyNet(s: Snapshot): number {
  const sum = (y: number) => RECURRING.reduce((n, k) => n + (s.player.ledgers[y]?.[k] ?? 0), 0);
  const m = (s.hour % 8760) / 730;
  return s.player.ledgers[s.year - 1] ? (sum(s.year - 1) * (12 - m) / 12 + sum(s.year)) / 12 : sum(s.year) / Math.max(1, m);
}
/** A warning when paying this now, then waiting out its lead time at the current monthly result, would pass the credit limit. */
function orderRisk(s: Snapshot, cost: number, months: number): string {
  const net = monthlyNet(s); const cash = s.companies[0].cash; const low = cash - cost + Math.min(0, net) * months;
  if (low >= -s.player.creditLimit) return '';
  const left = cash - cost + s.player.creditLimit; const when = net < 0 ? Math.max(0, Math.floor(left / -net)) : 0;
  return `Risky: you are losing ${money(-net)} a month, so this would take you past the credit limit in about ${when} months, before it earns anything in ${months}.`;
}
function postMortem(s: Snapshot): void {
  const p = s.player; const years = Object.keys(p.ledgers).map(Number).sort((a, b) => a - b);
  const total = (k: LedgerKey) => years.reduce((n, y) => n + (p.ledgers[y][k] ?? 0), 0);
  const income = (['winter', 'tariff', 'fast', 'local', 'arbitrage'] as LedgerKey[]).reduce((n, k) => n + total(k), 0);
  const bought = -years.reduce((n, y) => n + Math.min(0, p.ledgers[y].capex), 0);
  const costs = LEDGER_ROWS.slice(5).map(([k, l]) => ({ l, kr: k === 'capex' ? bought : -total(k) })).filter((c) => c.kr > 500).sort((a, b) => b.kr - a.kr);
  const spent = costs.reduce((n, c) => n + c.kr, 0);
  const why: string[] = [];
  if (bought > 0.3 * spent) why.push(`Batteries took ${money(bought)}, ${(100 * bought / spent).toFixed(0)}% of everything you spent. The fast reserve and price trading brought in ${money(total('fast') + total('arbitrage'))} in all. A battery earns nothing during delivery and little before the fast reserve opens (${fastYear(s)}).`);
  if (-total('staff') > income) why.push(`Salaries of ${money(-total('staff'))} were higher than your total income of ${money(income)}. The portfolio was too small, or in towns that pay too little, to carry the team.`);
  if (-total('penalties') > 0.15 * income) why.push(`Penalties for failed delivery cost ${money(-total('penalties'))}. Understaffing and early, unreliable equipment are the usual causes.`);
  if (-total('interest') > 0.08 * spent) why.push(`Interest on the overdraft cost ${money(-total('interest'))}: the company lived on credit for a long time.`);
  if (-total('recruit') > income) why.push(`You spent ${money(-total('recruit'))} signing customers and earned ${money(income)} from them. Contracts in towns with spare grid capacity rarely pay back.`);
  if (!why.length) why.push('No single cause stands out: running costs stayed a little above income for too long.');
  const shown = years.slice(-8); const net = (y: number) => LEDGER_ROWS.reduce((n, [k]) => n + (p.ledgers[y]?.[k] ?? 0), 0);
  $('postmortem').className = 'open';
  $('postmortem').innerHTML = `<div class="sheet"><button class="close" data-close>Close</button><h2>Bankrupt in ${MONTHS[s.month]} ${s.year}</h2>
    <div class="note">The bank called in the loan after three months beyond the credit limit of ${money(p.creditLimit)}.</div>
    <h3>What sank the company</h3>${why.map((w) => `<p>${w}</p>`).join('')}
    <h3>Where the money went</h3><div class="kv"><span>Total income</span><b>${money(income)}</b></div>${costs.slice(0, 5).map((c) => `<div class="kv"><span>${c.l}</span><b class="neg">−${money(c.kr)}</b></div>`).join('')}
    <h3>Year by year, million kronor</h3><table><tr><th></th>${shown.map((y) => `<th>${y}</th>`).join('')}</tr>
    <tr><td>Result</td>${shown.map((y) => cell(net(y))).join('')}</tr><tr><td>Cash at year end</td>${shown.map((y) => cell(p.cashAtYearEnd[y] ?? s.companies[0].cash)).join('')}</tr></table>
    <button class="wide" data-restart>Start a new company</button></div>`;
}
let toastTimer = 0;
function toast(text: string, bad = false, ms = 2600): void {
  const t = $('toast'); t.textContent = text; t.className = bad ? 'show bad' : 'show';
  clearTimeout(toastTimer); toastTimer = window.setTimeout(() => { t.className = ''; }, ms);
}
/** Once every card that paused the game has been answered, time runs again at the speed it had. */
function resumeIfClear(s: Snapshot): void { if (resumeSpeed && !s.player.incidents.length && !s.player.negotiations.length) { speed = resumeSpeed; resumeSpeed = 0; send({ type: 'speed', hoursPerSecond: speed }); paintButtons(); } }
function announce(s: Snapshot): void {
  const r = s.result; if (!r) return; const a = r.action;
  if (a.type === 'setStaff' || a.type === 'bid') return;
  if (a.type === 'takeover') { const e = s.events[s.events.length - 1]; toast(r.ok && e ? e.text : 'You cannot afford that takeover.', !r.ok, 6000); return; }
  if (a.type === 'lobby') { const e = s.events[s.events.length - 1]; toast(r.ok && e ? e.text : 'The lobbying could not be paid for, or the reform has already happened.', !r.ok, 6000); return; }
  if (a.type === 'autoAssign') { toast(r.ok ? (a.on ? 'Autopilot on: groups move to the best-paying product each month.' : 'Autopilot off: you assign groups yourself.') : 'You need the Market autopilot research first.', !r.ok); return; }
  if (a.type === 'respond') { const e = s.events[s.events.length - 1]; toast(r.ok && e ? e.text : 'You cannot afford that.', !r.ok, 5000); if (r.ok) resumeIfClear(s); return; }
  if (a.type === 'negotiate') { resumeIfClear(s); const e = s.events[s.events.length - 1]; toast(r.ok && e ? e.text : 'You cannot afford that bonus.', !r.ok || e?.kind === 'loss', 4500); return; }
  if (a.type === 'research') { const r0 = s.research.find((x) => x.id === a.id); toast(r.ok ? `Research started: ${r0?.name ?? a.id}, ready in about ${r0?.months ?? '?'} months.` : 'That research could not be started.', !r.ok); return; }
  const town = TOWNS.find((t) => t.id === a.town)!.name;
  if (a.type === 'poach') { const e = s.events[s.events.length - 1]; toast(r.ok && e ? e.text : 'The offer could not be made.', !r.ok || /matched your offer/.test(e?.text ?? ''), 4500); return; }
  if (a.type === 'assign') { if (!r.ok) toast(`That group in ${town} cannot switch product now.`, true); return; }
  if (a.type === 'release') { toast(r.ok ? `Contract ended: ${short(ASSETS[a.asset].label)} in ${town}.` : 'The contract could not be ended.', !r.ok); return; }
  if (a.type === 'sellBattery') { toast(r.ok ? `Battery sold in ${town} for ${money(s.player.batteryResale)}.` : 'The battery could not be sold.', !r.ok); return; }
  if (a.type === 'recruit') toast(r.ok ? `Signed: ${short(ASSETS[a.asset].label)} in ${town}. Qualification and testing take ~${leadMonths(a.asset, s.year)} months.` : 'The contract could not be signed.', !r.ok);
  else toast(r.ok ? `Grid battery ordered for ${town}, delivery ~${leadMonths('battery', s.year)} months.` : 'The battery could not be bought.', !r.ok);
}

const LEDGER_ROWS: [LedgerKey, string][] = [['winter', 'Winter peak reserve'], ['tariff', 'Tariff savings service'], ['fast', 'Fast frequency reserve'], ['local', 'Local flexibility markets'], ['arbitrage', 'Battery price trading'],
  ['penalties', 'Penalties and clawbacks'], ['staff', 'Salaries'], ['overhead', 'Office and systems'], ['upkeep', 'Equipment and battery upkeep'], ['interest', 'Interest on overdraft'], ['recruit', 'Signing customers'], ['research', 'Research'], ['lobbying', 'Lobbying'], ['capex', 'Batteries bought']];
const cell = (kr: number) => (Math.abs(kr) < 500 ? '<td class="zero">·</td>' : `<td class="${kr < 0 ? 'neg' : ''}">${(kr / 1e6).toFixed(2)}</td>`);
function renderFinance(): void {
  const el = $('finance'); el.className = financeOpen ? 'open' : ''; if (!financeOpen || !snap) return;
  const p = snap.player; const years: number[] = []; for (let y = START_YEAR; y <= snap.year; y++) years.push(y);
  const shown = years.slice(-8);
  const net = (y: number) => LEDGER_ROWS.reduce((n, [k]) => n + (p.ledgers[y]?.[k] ?? 0), 0);
  const row = (label: string, f: (y: number) => number, cls = '') => `<tr class="${cls}"><td>${label}</td>${shown.map((y) => cell(f(y))).join('')}</tr>`;
  el.innerHTML = `<div class="sheet"><button class="close" data-close>Close</button><h2>Finances of your company</h2>
    <div class="note">Million kronor per year. ${snap.year} is the year so far.</div>
    <table><tr><th></th>${shown.map((y) => `<th>${y}</th>`).join('')}</tr>
    <tr class="group"><td colspan="${shown.length + 1}">Income</td></tr>${LEDGER_ROWS.slice(0, 5).map(([k, l]) => row(l, (y) => p.ledgers[y]?.[k] ?? 0)).join('')}
    <tr class="group"><td colspan="${shown.length + 1}">Costs</td></tr>${LEDGER_ROWS.slice(5).map(([k, l]) => row(l, (y) => p.ledgers[y]?.[k] ?? 0)).join('')}
    ${row('Result', net, 'total')}${row('Cash at year end', (y) => p.cashAtYearEnd[y] ?? (y === snap!.year ? snap!.companies[0].cash : 0), 'total')}</table>
    <div class="note">The bank lends up to ${money(p.creditLimit)} this year, more as your contracts and batteries grow, at ${(FINANCE.interestBase * 100).toFixed(0)} to ${((FINANCE.interestBase + FINANCE.interestSlope) * 100).toFixed(0)}% interest depending on how much of it you use. Three months beyond the limit means bankruptcy.</div></div>`;
}
const gvWord = (v: number) => (v < 0.4 ? 'low' : v < 0.9 ? 'medium' : v < 1.5 ? 'high' : 'very high');
const gvClass = (v: number) => `gv${v < 0.4 ? 0 : v < 0.9 ? 1 : v < 1.5 ? 2 : 3}`;
const result = (kr: number, blank = false) => (blank || Math.abs(kr) < 500 ? '<td class="zero">·</td>' : `<td class="${kr < 0 ? 'neg' : 'pos'}">${kr < 0 ? '−' : '+'}${money(Math.abs(kr))}</td>`);
const releaseFee = (s: Snapshot, a: AssetType) => ASSETS[a].recruitCost * s.player.releaseFeeShare;
/** Asset and portfolio overview: every town and asset type the player holds, worst performers first. */
function renderPortfolio(): void {
  const el = $('portfolio'); el.className = portfolioOpen ? 'open' : ''; if (!portfolioOpen || !snap) return;
  const s = snap; const p = s.player; const scroll = el.querySelector('.sheet')?.scrollTop ?? 0;
  const groups = s.towns.flatMap((t) => ASSET_TYPES.map((a) => {
    const n = t.holdings.player?.[a] ?? 0; const pend = t.pendingMine[a] ?? 0; const f = p.perf?.[t.id]?.[a] ?? { thisYear: 0, lastYear: 0 };
    // Rank on last year's result per site; a group with no full year yet is ranked on the year so far.
    const basis = Math.abs(f.lastYear) >= 500 ? f.lastYear : f.thisYear;
    return { t, a, n, pend, f, hasLast: Math.abs(f.lastYear) >= 500, rank: n ? basis / n : 0, name: TOWNS.find((x) => x.id === t.id)!.name };
  })).filter((g) => g.n + g.pend > 0).sort((x, y) => (x.n ? 0 : 1) - (y.n ? 0 : 1) || x.rank - y.rank);
  const label = (a: AssetType) => (a === 'battery' ? 'Grid battery' : short(ASSETS[a].label));
  let body: string;
  if (!groups.length) body = '<div class="note">You hold no assets yet. Click a town on the map to sign flexible customers or order a battery.</div>';
  else {
    const totals = ASSET_TYPES.map((a) => { const g = groups.filter((x) => x.a === a); return { a, n: g.reduce((k, x) => k + x.n, 0), pend: g.reduce((k, x) => k + x.pend, 0), last: g.reduce((k, x) => k + x.f.lastYear, 0), now: g.reduce((k, x) => k + x.f.thisYear, 0) }; }).filter((x) => x.n + x.pend > 0);
    const sum = (f: (x: (typeof totals)[number]) => number) => totals.reduce((k, x) => k + f(x), 0);
    const running = groups.filter((g) => g.n > 0); const worst = running[0]; const best = running[running.length - 1];
    const verdict = running.length < 2 ? '' : `<div class="note">Best per site: <b class="pos">${label(best.a)} in ${esc(best.name)}</b> (${money(best.rank)} each). Worst: <b class="${worst.rank < 0 ? 'neg' : ''}">${label(worst.a)} in ${esc(worst.name)}</b> (${money(worst.rank)} each).</div>`;
    const rows = groups.map((g) => {
      const A = ASSETS[g.a]; const bat = g.a === 'battery';
      const btn = bat ? `<button data-act="sell:${g.t.id}" ${g.n ? '' : 'disabled'}>${g.n ? `Sell · ${money(p.batteryResale)}` : 'on order'}</button>`
        : `<button data-act="release:${g.t.id}:${g.a}" ${g.n ? '' : 'disabled'}>${g.n ? `End contract · fee ${money(releaseFee(s, g.a))}` : 'in qualification'}</button>`;
      return `<tr class="${g.n && g.rank < -500 ? 'loser' : g.n && g.rank > 500 ? 'winner' : ''}"><td>${esc(g.name)}</td><td class="l">${label(g.a)}</td><td>${g.n}${g.pend ? `<small> +${g.pend} ${bat ? 'on order' : 'in qualification'}</small><div class="pcell">${pipeFor(s, g.t.id, g.a).slice(0, 1).map((q) => pipeBar(q, s)).join('')}</div>` : ''}</td><td>${(g.n * A.mw).toFixed(1)}</td>
        <td class="${gvClass(g.t.gridValue)}">${gvWord(g.t.gridValue)}</td>${result(g.f.lastYear, !g.hasLast)}${result(g.f.thisYear)}${result(g.t.estimate[g.a])}<td>${btn}</td></tr>`;
    }).join('');
    body = `<table class="totals"><tr><th>Asset type</th><th>Sites</th><th>MW</th><th>Result ${s.year - 1}</th><th>${s.year} so far</th></tr>
      ${totals.map((x) => `<tr><td>${label(x.a)}</td><td>${x.n}${x.pend ? `<small> +${x.pend}</small>` : ''}</td><td>${(x.n * ASSETS[x.a].mw).toFixed(1)}</td>${result(x.last)}${result(x.now)}</tr>`).join('')}
      <tr class="total"><td>All assets</td><td>${sum((x) => x.n)}</td><td>${sum((x) => x.n * ASSETS[x.a].mw).toFixed(1)}</td>${result(sum((x) => x.last))}${result(sum((x) => x.now))}</tr></table>${verdict}
      <table class="groups"><tr><th>Town</th><th class="l">Asset</th><th>Sites</th><th>MW</th><th>Grid value</th><th>Result ${s.year - 1}</th><th>${s.year} so far</th><th>Expected / site / yr</th><th></th></tr>${rows}</table>
      <div class="note">Results are income from all products minus penalties and running costs for that group; salaries and office are not included. Ending a contract costs ${(p.releaseFeeShare * 100).toFixed(0)}% of its signing cost. A used battery sells for ${money(p.batteryResale)} today.</div>`;
  }
  el.innerHTML = `<div class="sheet"><button class="close" data-close>Close</button><h2>Assets and portfolio</h2><div class="note">Worst performers first.</div>${body}</div>`;
  el.querySelector('.sheet')!.scrollTop = scroll;
}
function paintButtons(): void {
  for (const b of $('speed').querySelectorAll('button')) b.classList.toggle('on', Number(b.dataset.v) === speed);
  map.speed = speed; for (const b of $('lenses').querySelectorAll('button')) b.classList.toggle('on', b.id === 'tilt-btn' ? map.tilted : b.dataset.l === map.lens);
  const L = LENSES.find((l) => l[0] === map.lens)!;
  $('legend').innerHTML = `<b>${L[1]}</b><div>${L[2]}</div><div class="ramp" style="background:${L[3]}"></div><div class="ends"><span>${L[4][0]}</span><span>${L[4][1]}</span></div>`;
}
function start(): void { $('feed-list').innerHTML = ''; send({ type: 'start', seed, strategy }); send({ type: 'speed', hoursPerSecond: speed }); }

function renderTop(s: Snapshot): void {
  const me = s.companies[0];
  $('date').textContent = s.finished ? 'End of 2026' : `${s.day} ${MONTHS[s.month]} ${s.year}`;
  $('s-cash').textContent = me.bankrupt ? 'Bankrupt' : money(me.cash); $('s-cash').style.color = me.cash < 0 ? 'var(--red)' : '';
  $('s-mw').textContent = `${me.mw.toFixed(1)} MW · ${me.sites} sites`;
  // Research in the top bar: the running project with its progress, or how many are ready to start.
  const act = s.player.research?.active; const btn = $('research-btn');
  if (act && s.player.manual) {
    const f = Math.min(1, Math.max(0, (s.hour - act.startHour) / Math.max(1, act.readyHour - act.startHour)));
    const name = s.research.find((r) => r.id === act.id)?.name ?? 'Research'; const shown = name.length > 14 ? name.slice(0, 13).trimEnd() + '…' : name;
    $('r-name').textContent = `${shown} ${(f * 100).toFixed(0)}%`; ($('r-prog').firstElementChild as HTMLElement).style.width = `${(f * 100).toFixed(0)}%`;
    btn.classList.add('busy'); btn.title = `${name}: ${(f * 100).toFixed(0)}% done`; $('r-badge').textContent = '';
  } else {
    const n = s.player.manual ? s.research.filter((r) => r.state === 'available').length : 0;
    $('r-name').textContent = 'Research'; btn.classList.remove('busy'); btn.title = n ? `Tools and technology: ${n} ready to start` : 'Tools and technology'; $('r-badge').textContent = n ? String(n) : '';
  }
}
function addEvents(s: Snapshot): void {
  const list = $('feed-list');
  for (const e of s.events) { const li = document.createElement('li'); li.className = e.kind; li.innerHTML = `<time>${e.date}</time>${esc(e.text)}`; list.prepend(li); if (e.kind === 'loss' && s.player.manual && !s.result) toast(e.text.split(/[:.] /)[0] + '.', true, 5000); }
  while (list.children.length > 60) list.lastChild!.remove();
}
/** Progress bar, current stage and expected operational date for something signed or ordered. */
function pipeBar(q: Snapshot['player']['pipeline'][number], s: Snapshot): string {
  const f = Math.min(1, Math.max(0, (s.hour - q.startHour) / Math.max(1, q.readyHour - q.startHour)));
  if (q.repair) return `<div class="pbar retest"><i style="width:${(f * 100).toFixed(0)}%"></i></div><div class="pmeta"><span>Out of service</span><span>back ${dayLabel(q.readyHour)}</span></div>`;
  const stage = q.retested ? 'Retest after a failed test' : q.asset === 'battery' ? (f < 0.6 ? 'Delivery' : f < 0.9 ? 'Grid connection' : 'Commissioning') : f < 0.4 ? 'Installation' : f < 0.75 ? 'Prequalification' : 'Testing';
  return `<div class="pbar${q.retested ? ' retest' : ''}"><i style="width:${(f * 100).toFixed(0)}%"></i></div><div class="pmeta"><span>${stage} · ${(f * 100).toFixed(0)}%</span><span>operational ${readyLabel(q.readyHour)}</span></div>`;
}
const pipeFor = (s: Snapshot, town: string, asset: string) => s.player.pipeline.filter((q) => q.town === town && q.asset === asset).sort((a, b) => a.readyHour - b.readyHour);
function runway(s: Snapshot): string {
  const net = monthlyNet(s); const left = s.companies[0].cash + s.player.creditLimit;
  const row = `<div class="kv"><span>Result per month, last 12</span><b class="${net < 0 ? 'neg' : 'pos'}">${net < 0 ? '−' : '+'}${money(Math.abs(net))}</b></div>`;
  if (net >= 0) return row;
  const months = Math.floor(left / -net);
  return row + `<div class="kv"><span>Months until the credit limit</span><b class="${months < 18 ? 'neg' : ''}">${months > 120 ? '10+ years' : months}</b></div>`;
}
/** Cards on the map for customers that have given notice. */
let alertsKey = '';
function renderAlerts(s: Snapshot): void {
  const p = s.player; const list = p.manual ? p.negotiations : [];
  const incs = p.manual ? p.incidents : [];
  const incHtml = incs.map((i) => `<div class="alert ops"><em>Operations · game paused</em><b>${esc(i.title)}</b><small>${esc(i.text)}</small>
      <div class="opts">${i.options.map((o) => { const poor = !!o.cost && s.companies[0].cash - o.cost < -p.creditLimit; return `<button data-inc="${i.id}:${o.key}" ${poor ? 'disabled' : ''}><span>${esc(o.label)}${o.cost ? ' · ' + money(o.cost) : ''}</span><small>${esc(o.detail)}</small></button>`; }).join('')}</div></div>`).join('');
  const html = incHtml + list.slice(0, 4).map((n) => {
    const A = ASSETS[n.asset]; const t = s.towns.find((x) => x.id === n.town)!; const name = TOWNS.find((x) => x.id === n.town)!.name;
    const bonus = RETENTION.bonusShare * A.recruitCost; const days = Math.max(0, Math.ceil((n.deadlineHour - s.hour) / 24));
    const chance = Math.round(RETENTION.talkChance[n.reason] * 100); const worth = t.estimate[n.asset];
    const poor = s.companies[0].cash - bonus < -p.creditLimit;
    return `<div class="alert"><b>${esc(s.companies.find((c) => c.id === n.rival)?.name ?? 'A rival')} is courting your ${short(A.label).toLowerCase()} in ${esc(name)}</b>
      <small>${n.reason === 'fatigue' ? `You called it ${n.calledHours} hours last month, so it is hard to persuade.` : 'They were offered a better share.'} ${A.mw} MW, worth about ${perYear(worth)} here. ${days} days left.</small>
      <div class="row"><button data-neg="${n.id}:bonus" ${poor ? 'disabled' : ''} title="They stay for certain.">Match offer · ${money(bonus)}</button><button data-neg="${n.id}:talk" title="Free, but it may fail and then they leave.">Talk · ${chance}% chance</button><button data-neg="${n.id}:release" title="They move to the rival now, at no cost to you.">Let go</button></div></div>`;
  }).join('') + (list.length > 4 ? `<div class="alert more">and ${list.length - 4} more waiting</div>` : '');
  const key = incs.map((i) => 'i' + i.id).join(',') + list.map((n) => n.id).join(',') + '|' + Math.floor(s.hour / 24) + '|' + Math.round(s.companies[0].cash / 1e4);
  if (key !== alertsKey) { alertsKey = key; $('alerts').innerHTML = html; }
}
function companyBlock(s: Snapshot): string {
  const p = s.player; const me = s.companies[0]; if (!p.manual) return '';
  if (me.bankrupt) return '<h2>Your company</h2><div class="note warn">Bankrupt. Press Restart to try again.</div>';
  const monthly = (p.staff * FINANCE.staffCostPerYear + FINANCE.overheadPerYear) / 12;
  return `<h2>Your company</h2><div class="kv"><span>Cash</span><b>${money(me.cash)}</b></div><div class="kv"><span>Bank credit left</span><b>${money(Math.max(0, me.cash + p.creditLimit) - Math.max(0, me.cash))} of ${money(p.creditLimit)}</b></div>
    <div class="kv" title="The bank lends more against contracts and batteries, and reviews the limit every January. Interest climbs the more of the limit you use."><span>Interest on credit${me.cash < 0 ? '' : ' if used'}</span><b class="${p.interestRate > 0.08 ? 'neg' : ''}">${(p.interestRate * 100).toFixed(1)}%</b></div>${Math.abs(p.creditNext - p.creditLimit) >= 100_000 ? `<div class="note${p.creditNext < p.creditLimit ? ' warn' : ''}">At the January review the bank will ${p.creditNext > p.creditLimit ? 'raise' : 'cut'} your credit to about ${money(p.creditNext)}.</div>` : ''}
    <div class="kv"><span>Staff</span><b><button class="mini" data-act="staff:-1" ${p.staff <= FINANCE.founders ? 'disabled' : ''}>−</button> ${p.staff} <button class="mini" data-act="staff:1">+</button></b></div>
    <div class="kv"><span>Needed to run the portfolio</span><b>${p.staffRequired}</b></div><div class="kv"><span>Contracts you can still sign this month</span><b>${p.recruitsLeft}</b></div>
    ${runway(s)}<div class="kv"><span>Salaries and office per month</span><b>${money(monthly)}</b></div>
    ${s.hour < p.readyUntil ? `<div class="note">Team on standby until ${dayLabel(p.readyUntil)}: fewer missed deliveries.</div>` : ''}${s.hour < p.pushUntil ? `<div class="note">Customers give extra until ${dayLabel(p.pushUntil)}: activations pay more, but they tire faster.</div>` : ''}
    ${p.staff < p.staffRequired ? '<div class="note warn">Understaffed: customers fail to deliver more often, which costs penalties.</div>' : ''}
    <div class="note">${researchSummary(s)}</div>
    <h3>Pipeline</h3>${p.pipeline.length ? [...p.pipeline].sort((a, b) => a.readyHour - b.readyHour).map((q) => `<div class="kv pipe"><span>${q.count > 1 ? q.count + ' × ' : ''}${q.asset === 'battery' ? 'Grid battery' : short(ASSETS[q.asset].label)}, ${esc(TOWNS.find((t) => t.id === q.town)!.name)}</span></div>${pipeBar(q, s)}`).join('') : '<div class="note">Nothing in qualification or on order.</div>'}<h3></h3>`;
}
/** Offers the player can make to rivals' customers in this town. */
function poachBlock(s: Snapshot, townId: string): string {
  const p = s.player; const me = s.companies[0]; if (!p.manual || me.bankrupt) return '';
  const t = s.towns.find((x) => x.id === townId)!; let rows = '';
  for (const c of s.companies) {
    if (c.id === 'player' || !c.active) continue;
    for (const a of ['industry', 'freezer', 'heatpump', 'ev'] as const) {
      const n = t.holdings[c.id]?.[a] ?? 0; if (!n) continue;
      const A = ASSETS[a]; const cost = POACH.costShare * A.recruitCost;
      const why = p.recruitsLeft <= 0 ? 'sales team busy' : me.cash - cost < -p.creditLimit ? 'no credit' : '';
      rows += `<div class="offer"><div><b>${short(A.label)} <span class="from">from ${esc(c.name)}</span></b><small>${n} here · ${A.mw} MW each · ${perYear(t.estimate[a])} for you · ${Math.round(POACH.successChance * 100)}% chance, a failed offer costs ${money(cost * POACH.failLossShare)}</small></div>
        <button data-act="poach:${townId}:${a}:${c.id}" ${why ? 'disabled' : ''} ${riskAttr(s, why, cost, POACH.switchMonths)}>${why || `Offer · ${money(cost)}`}</button></div>`;
    }
  }
  return rows ? `<h3>Win customers from rivals</h3>${rows}` : '';
}
function riskAttr(s: Snapshot, why: string, cost: number, months: number): string {
  const r = why ? '' : orderRisk(s, cost, months);
  return r ? `class="risky" data-risk="${esc(r)}" title="${esc(r)}"` : '';
}
function offers(s: Snapshot, townId: string): string {
  const t = s.towns.find((x) => x.id === townId)!; const p = s.player; const me = s.companies[0]; const mine = t.holdings.player;
  const room = (cost: number) => me.cash - cost >= -p.creditLimit;
  const rows = (['industry', 'freezer', 'heatpump', 'ev'] as const).map((a) => {
    const A = ASSETS[a]; const free = t.freeSites[a]; const total = TOWNS.find((x) => x.id === townId)!.sites[a];
    const why = me.bankrupt ? 'bankrupt' : s.year < A.firstYear ? `from ${A.firstYear}` : free <= 0 ? 'none left' : p.recruitsLeft <= 0 ? 'sales team busy' : !room(A.recruitCost) ? 'no credit' : '';
    const pend = t.pendingMine[a];
    return `<div class="offer"><div><b>${A.label}</b><small>${A.mw} MW each · ${free} of ${total} free · you have ${mine[a]}${mine[a] ? ` <button class="link" data-act="release:${townId}:${a}" title="End one contract for a fee of ${money(releaseFee(s, a))}">End one</button>` : ''}${pend ? ` · ${pend} in qualification` : ''}</small>${pipeFor(s, townId, a).map((q) => pipeBar(q, s)).join('')}
      <small>${perYear(t.estimate[a])} at today's prices · earning after ~${leadMonths(a, s.year)} months of installation and testing</small></div><button data-act="recruit:${townId}:${a}" ${why ? 'disabled' : ''} ${riskAttr(s, why, A.recruitCost, leadMonths(a, s.year))}>${why || `Sign · ${money(A.recruitCost)}`}</button></div>`;
  }).join('');
  const B = ASSETS.battery; const why = me.bankrupt ? 'bankrupt' : s.year < B.firstYear ? `from ${B.firstYear}` : !room(p.batteryPrice) ? 'no credit' : '';
  return `${rows}<div class="offer"><div><b>Grid battery, 1 MW</b><small>You own it · you have ${mine.battery} here${mine.battery ? ` <button class="link" data-act="sell:${townId}" title="Sell one battery for ${money(p.batteryResale)}">Sell one</button>` : ''}${t.pendingMine.battery ? ` · ${t.pendingMine.battery} on order` : ''}${!s.fastOpen ? ` · earns little before the fast reserve opens, expected ${fastYear(s)}` : ''}</small>${pipeFor(s, townId, 'battery').map((q) => pipeBar(q, s)).join('')}
      <small>${perYear(t.estimate.battery)} at today's prices · delivery and connection ~${leadMonths('battery', s.year)} months</small></div><button data-act="battery:${townId}" ${why ? 'disabled' : ''} ${riskAttr(s, why, p.batteryPrice, leadMonths('battery', s.year))}>${why || `Buy · ${money(p.batteryPrice)}`}</button></div>
    ${p.recruitsLeft <= 0 ? '<div class="note">Each employee can sign two contracts a month. Hire staff from the company view to sign faster.</div>' : ''}`;
}
const fastYear = (s: Snapshot): number => s.reforms.find((r) => r.id === 'fast')?.expectedYear ?? s.year;
/** The reforms everyone is waiting for, and the buttons to push their dates. */
function regulation(s: Snapshot, canAct: boolean): string {
  const p = s.player; const me = s.companies[0]; const poor = me.cash - p.lobbyCost < -p.creditLimit;
  const rows = s.reforms.map((r) => {
    if (r.opened) return `<div class="kv"><span>${esc(r.name)}</span><b class="pos">in force${r.openedAt ? ' since ' + r.openedAt : ''}</b></div>`;
    const btn = (dir: 'faster' | 'slower', label: string) => { const id = `${r.id}:${dir}`; const armed = lobbyArmed === id; return `<button data-lobby="${id}" class="${armed ? 'risk' : ''}" ${poor ? 'disabled' : ''} title="Moves the date by roughly half a year, give or take. Nobody can move it more than two years from the original plan.">${armed ? `Confirm · ${money(p.lobbyCost)}` : label}</button>`; };
    return `<div class="kv"><span>${esc(r.name)}</span><b>expected around ${r.expectedYear}</b></div>${canAct ? `<div class="lobby">${btn('faster', 'Lobby for earlier')}${btn('slower', 'Lobby for later')}</div>` : ''}`;
  }).join('');
  const open = s.reforms.some((r) => !r.opened);
  return `<h3>Regulation</h3>${rows}${open ? `<div class="note">The ministry has not fixed the dates, and rivals lobby too.${canAct ? ` Your next attempt costs ${money(p.lobbyCost)}${poor ? ' (no credit)' : ''}; each one costs more.` : ''}</div>` : ''}`;
}
function renderPanel(s: Snapshot): void {
  const sel = map.selected && s.towns.find((t) => t.id === map.selected);
  if (!sel) {
    const me = s.companies[0]; const canBuy = s.player.manual && !me.bankrupt && !s.ending;
    const rows = [...s.companies].filter((c) => c.active || c.bankrupt || c.acquiredBy).sort((a, b) => Number(b.active) - Number(a.active) || b.value - a.value)
      .map((c) => {
        const gone = c.bankrupt || !!c.acquiredBy; const poor = me.cash - c.takeoverPrice < -s.player.creditLimit; const armed = takeArmed === c.id;
        const buy = canBuy && c.id !== 'player' && c.active ? `<tr class="take"><td colspan="5"><small>${c.distressed ? 'Short of cash: for sale at asset value.' : 'Healthy: its owners want a hostile premium.'}</small><button data-take="${c.id}" class="${armed ? 'risk' : ''}" ${poor ? 'disabled' : ''} title="You get its contracts, batteries and orders. Its cash or debt is counted in the price.">${poor ? `Take over · ${money(c.takeoverPrice)} (no credit)` : armed ? `Confirm takeover · ${money(c.takeoverPrice)}` : `Take over · ${money(c.takeoverPrice)}`}</button></td></tr>` : '';
        return `<tr class="${gone ? 'dead' : ''}"><td><i class="dot" style="background:${css(COMPANY_COLORS[c.id] ?? 0x999999)}"></i>${esc(c.id === 'player' ? 'You' : c.name)}</td><td>${c.acquiredBy ? 'bought' : c.bankrupt ? 'bankrupt' : money(c.value)}</td><td>${gone ? '' : money(c.cash)}</td><td>${c.mw.toFixed(0)}</td><td>${c.batteries}</td></tr>${buy}`;
      }).join('');
    const sat = s.fastOpen ? Math.min(1, FAST_RESERVE_NEED_MW / Math.max(1, s.fastSupplyMw)) : 0;
    $('panel').innerHTML = `${companyBlock(s)}<h2>League table</h2><table class="league"><tr><th>Company</th><th title="Cash plus what the contracts, batteries and orders would fetch">Value</th><th>Cash</th><th>MW</th><th title="Grid batteries">Batt.</th></tr>${rows}</table>${regulation(s, canBuy)}
      <h3>Fast frequency reserve</h3>${s.fastOpen ? `<div class="kv"><span>Supply offered</span><b>${s.fastSupplyMw.toFixed(0)} MW</b></div><div class="kv"><span>Riksnätet needs</span><b>${FAST_RESERVE_NEED_MW} MW</b></div>
      <div class="bar"><i style="width:${(sat * 100).toFixed(0)}%;background:${sat < 0.5 ? 'var(--red)' : sat < 1 ? 'var(--amber)' : 'var(--green)'}"></i></div><div class="note">${sat < 1 ? `Oversupplied: only ${(sat * 100).toFixed(0)}% of what is offered is needed, so the price is falling.` : 'Supply is below need, so the price holds.'}</div>` : `<div class="note">Opens to batteries and aggregated loads around ${s.reforms.find((r) => r.id === 'fast')?.expectedYear ?? ''}; the ministry has not set the date. Until then hydro plants provide it.</div>`}
      <h3>Wholesale price</h3><div class="kv"><span>Zone FM3 (north)</span><b>${s.price.FM3.toFixed(0)} kr/MWh</b></div><div class="kv"><span>Zone FM4 (south)</span><b>${s.price.FM4.toFixed(0)} kr/MWh</b></div>
      <h3>Weather</h3><div class="kv"><span>Temperature</span><b>${s.temp.toFixed(1)} °C</b></div><div class="kv"><span>Wind output</span><b>${(s.wind * 100).toFixed(0)}%</b></div>
      <p class="note">${s.player.manual ? 'Click a town to sign customers or place a battery.' : 'Your company is run by the script chosen in the top bar. Pick "You" there to play yourself.'} Drag to pan, scroll to zoom, space to pause.</p>`;
    return;
  }
  const spec = TOWNS.find((t) => t.id === sel.id)!; const hub = HUBS.find((h) => h.id === spec.hub)!; const load = sel.demandMw / sel.limitMw;
  const col = load > 1 ? 'var(--red)' : load > 0.85 ? 'var(--amber)' : 'var(--green)';
  const free = (['industry', 'freezer', 'heatpump', 'ev'] as const).map((a) => `<tr><td>${ASSETS[a].label}</td><td>${sel.freeSites[a]} of ${spec.sites[a]}</td><td>${(sel.freeSites[a] * ASSETS[a].mw).toFixed(1)}</td></tr>`).join('');
  const held = s.companies.filter((c) => sel.mwByCompany[c.id] > 0).map((c) => `<tr><td><i class="dot" style="background:${css(COMPANY_COLORS[c.id] ?? 0x999999)}"></i>${esc(c.id === 'player' ? 'You' : c.name)}</td><td>${sel.holdings[c.id].battery}</td><td>${sel.mwByCompany[c.id].toFixed(1)}</td></tr>`).join('');
  $('panel').innerHTML = `<h2>${esc(spec.name)}</h2><div class="kv"><span>Price zone</span><b>${spec.zone}</b></div><div class="kv"><span>Fed from</span><b>${esc(hub.name)}</b></div>
    <h3>Transformer</h3><div class="kv"><span>Load now</span><b>${sel.demandMw.toFixed(0)} of ${sel.limitMw.toFixed(0)} MW</b></div><div class="bar"><i style="width:${Math.min(100, load * 100).toFixed(0)}%;background:${col}"></i></div>
    <div class="note">${sel.activeNow ? 'Local flexibility is being called right now.' : load > 1 ? 'Overloaded.' : sel.marketOpen ? `Local market open this winter. The grid company wants ${sel.needMw.toFixed(1)} MW.` : 'No local market here at the moment.'}${sel.reinforceYear ? ` A new transformer is due in ${sel.reinforceYear}.` : ''}</div>
    ${sel.goodwill > 0 ? `<div class="kv"><span>Grid company's goodwill</span><b class="pos">${Math.round(sel.goodwill * 100)}% · +${Math.round(sel.goodwill * 25)}% peak-shaving income</b></div>` : ''}<h3>Grid value</h3><div class="kv"><span>Helping the grid here pays</span><b class="gv${sel.gridValue < 0.4 ? 0 : sel.gridValue < 0.9 ? 1 : sel.gridValue < 1.5 ? 2 : 3}">${sel.gridValue < 0.4 ? 'low' : sel.gridValue < 0.9 ? 'medium' : sel.gridValue < 1.5 ? 'high' : 'very high'}</b></div>
    <div class="kv"><span>Peak loading last year</span><b>${(sel.stress * 100).toFixed(0)}%</b></div><div class="note">Cutting peaks pays more where the transformer is strained, so the same customer earns more here than in a town with spare capacity.</div>
    <h3>${s.player.manual ? 'Sign flexible customers' : 'Unsigned flexible customers'}</h3>${s.player.manual ? offers(s, sel.id) : `<table><tr><th>Type</th><th>Free</th><th>MW</th></tr>${free}</table>`}
    ${poachBlock(s, sel.id)}<h3>Contracted here</h3>${held ? `<table><tr><th>Company</th><th>Batteries</th><th>MW</th></tr>${held}</table>` : '<div class="note">Nobody yet.</div>'}
    <p class="note">Click empty map to return to the league table.</p>`;
}

worker.onmessage = (e: MessageEvent<Snapshot>) => {
  snap = e.data; { const b = snap.companies[0].bankrupt; if (b && !wasBankrupt && snap.player.manual) postMortem(snap); wasBankrupt = b; }
  if (snap.autoPaused) { resumeSpeed = speed || resumeSpeed; speed = 0; paintButtons(); const i = snap.player.incidents[snap.player.incidents.length - 1] ?? snap.player.negotiations[snap.player.negotiations.length - 1]; if (i?.town) { map.selected = i.town; renderPanel(snap); } }
  map.setSnapshot(snap); renderTop(snap); addEvents(snap); announce(snap);
  const now = performance.now(); if (snap.result || now - lastPanel > 250) { lastPanel = now; renderPanel(snap); if (financeOpen) renderFinance(); if (portfolioOpen) renderPortfolio(); }
  markets.update(snap); research.update(snap); renderAlerts(snap); summary.update(snap); report.update(snap);
};
buildChrome();
map.onSelect = () => { if (snap) renderPanel(snap); };
// Let the loading text paint before the terrain is generated, which blocks for a moment.
requestAnimationFrame(() => setTimeout(() => map.init($('map')).then(() => { $('loading')?.remove(); start(); }), 30));
