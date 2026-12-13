// Page wiring: top bar, lenses, news feed, side panel and the link to the simulation worker.
import { ASSETS, FAST_RESERVE_NEED_MW, HUBS, TOWNS } from '../sim/data.ts';
import { PLAYER_BOTS } from '../sim/bots.ts';
import { COMPANY_COLORS, MapView, type Lens } from './mapview.ts';
import type { Snapshot, ToWorker } from './protocol.ts';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const money = (kr: number) => (Math.abs(kr) >= 1e6 ? `${(kr / 1e6).toFixed(1)} Mkr` : `${Math.round(kr / 1000)} kkr`);
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const css = (c: number) => '#' + c.toString(16).padStart(6, '0');

const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
const send = (m: ToWorker) => worker.postMessage(m);
const map = new MapView();
let snap: Snapshot | undefined; let speed = 168; let strategy = 'timed'; let seed = 1; let lastPanel = 0;

const SPEEDS: [string, number][] = [['Pause', 0], ['Day / s', 24], ['Week / s', 168], ['Month / s', 720], ['Year / 2 s', 4380]];
const LENSES: [Lens, string, string, string, [string, string]][] = [
  ['loading', 'Grid loading', 'How hard each line and transformer is working. Dots move faster as load rises.', 'linear-gradient(90deg,#5fa8b5,#9cc7a0,#e9c35c,#d6583f)', ['idle', 'at limit']],
  ['price', 'Prices', 'Wholesale price in each zone, and towns where the grid company is buying local flexibility.', 'linear-gradient(90deg,#6fae8a,#e9c35c,#d6583f)', ['0', '1,300 kr/MWh']],
  ['potential', 'Flexibility potential', 'Flexible customers nobody has signed yet. Bigger halo, more megawatts.', 'linear-gradient(90deg,#8fbf7a33,#8fbf7a)', ['little', 'a lot']],
  ['contracts', 'Contracts', 'Who controls the flexibility in each town.', `linear-gradient(90deg,${css(COMPANY_COLORS.player)} 0 33%,${css(COMPANY_COLORS.fjordflex)} 33% 66%,${css(COMPANY_COLORS.voltbjorn)} 66%)`, ['you · Fjordflex · Voltbjörn', '']],
];

function buildChrome(): void {
  $('topbar').innerHTML = `<span class="brand">Fjällmark</span><span class="date" id="date"></span>
    <span class="speed" id="speed">${SPEEDS.map(([l, v]) => `<button data-v="${v}">${l}</button>`).join('')}</span>
    <span class="stat"><small>Your cash</small><b id="s-cash"></b></span><span class="stat"><small>Portfolio</small><b id="s-mw"></b></span>
    <span class="stat"><small>Temperature</small><b id="s-temp"></b></span><span class="stat"><small>Fast reserve / MW</small><b id="s-fast"></b></span>
    <span class="spacer"></span>
    <span class="stat"><small>Your company is played by</small><select id="strategy">${Object.entries(PLAYER_BOTS).map(([k, v]) => `<option value="${k}">${esc(v.label)}</option>`).join('')}</select></span>
    <button id="restart" title="Restart from 2012 with new weather and luck">Restart</button>`;
  $('lenses').innerHTML = '<span>Map lens</span>' + LENSES.map(([k, l]) => `<button data-l="${k}">${l}</button>`).join('');
  const legend = document.createElement('div'); legend.id = 'legend'; $('map').appendChild(legend);
  $('speed').addEventListener('click', (e) => { const b = (e.target as HTMLElement).closest('button'); if (!b) return; speed = Number(b.dataset.v); send({ type: 'speed', hoursPerSecond: speed }); paintButtons(); });
  $('lenses').addEventListener('click', (e) => { const b = (e.target as HTMLElement).closest('button'); if (!b) return; map.lens = b.dataset.l as Lens; paintButtons(); });
  ($('strategy') as HTMLSelectElement).value = strategy;
  $('strategy').addEventListener('change', (e) => { strategy = (e.target as HTMLSelectElement).value; start(); });
  $('restart').addEventListener('click', () => { seed = 1 + Math.floor(Math.random() * 9999); start(); });
  window.addEventListener('keydown', (e) => { if (e.code === 'Space') { e.preventDefault(); speed = speed ? 0 : 168; send({ type: 'speed', hoursPerSecond: speed }); paintButtons(); } });
  paintButtons();
}
function paintButtons(): void {
  for (const b of $('speed').querySelectorAll('button')) b.classList.toggle('on', Number(b.dataset.v) === speed);
  for (const b of $('lenses').querySelectorAll('button')) b.classList.toggle('on', b.dataset.l === map.lens);
  const L = LENSES.find((l) => l[0] === map.lens)!;
  $('legend').innerHTML = `<b>${L[1]}</b><div>${L[2]}</div><div class="ramp" style="background:${L[3]}"></div><div class="ends"><span>${L[4][0]}</span><span>${L[4][1]}</span></div>`;
}
function start(): void { $('feed-list').innerHTML = ''; send({ type: 'start', seed, strategy }); send({ type: 'speed', hoursPerSecond: speed }); }

function renderTop(s: Snapshot): void {
  const me = s.companies[0];
  $('date').textContent = s.finished ? 'End of 2026' : `${s.day} ${MONTHS[s.month]} ${s.year}`;
  $('s-cash').textContent = me.bankrupt ? 'Bankrupt' : money(me.cash); $('s-cash').style.color = me.cash < 0 ? 'var(--red)' : '';
  $('s-mw').textContent = `${me.mw.toFixed(1)} MW · ${me.sites} sites`;
  $('s-temp').textContent = `${s.temp.toFixed(0)} °C`;
  $('s-fast').textContent = s.fastOpen ? money(s.fastKrPerMwYear) : 'not open yet';
}
function addEvents(s: Snapshot): void {
  const list = $('feed-list');
  for (const e of s.events) { const li = document.createElement('li'); li.className = e.kind; li.innerHTML = `<time>${e.date}</time>${esc(e.text)}`; list.prepend(li); }
  while (list.children.length > 60) list.lastChild!.remove();
}
function renderPanel(s: Snapshot): void {
  const sel = map.selected && s.towns.find((t) => t.id === map.selected);
  if (!sel) {
    const rows = [...s.companies].filter((c) => c.active || c.bankrupt).sort((a, b) => b.cash - a.cash)
      .map((c) => `<tr class="${c.bankrupt ? 'dead' : ''}"><td><i class="dot" style="background:${css(COMPANY_COLORS[c.id] ?? 0x999999)}"></i>${esc(c.id === 'player' ? 'You' : c.name)}</td><td>${money(c.cash)}</td><td>${c.mw.toFixed(0)}</td><td>${c.batteries}</td></tr>`).join('');
    const sat = s.fastOpen ? Math.min(1, FAST_RESERVE_NEED_MW / Math.max(1, s.fastSupplyMw)) : 0;
    $('panel').innerHTML = `<h2>League table</h2><table><tr><th>Company</th><th>Cash</th><th>MW</th><th>Batteries</th></tr>${rows}</table>
      <h3>Fast frequency reserve</h3>${s.fastOpen ? `<div class="kv"><span>Supply offered</span><b>${s.fastSupplyMw.toFixed(0)} MW</b></div><div class="kv"><span>Riksnätet needs</span><b>${FAST_RESERVE_NEED_MW} MW</b></div>
      <div class="bar"><i style="width:${(sat * 100).toFixed(0)}%;background:${sat < 0.5 ? 'var(--red)' : sat < 1 ? 'var(--amber)' : 'var(--green)'}"></i></div><div class="note">${sat < 1 ? `Oversupplied: only ${(sat * 100).toFixed(0)}% of what is offered is needed, so the price is falling.` : 'Supply is below need, so the price holds.'}</div>` : '<div class="note">Opens to batteries and aggregated loads in 2017. Until then hydro plants provide it.</div>'}
      <h3>Wholesale price</h3><div class="kv"><span>Zone FM3 (north)</span><b>${s.price.FM3.toFixed(0)} kr/MWh</b></div><div class="kv"><span>Zone FM4 (south)</span><b>${s.price.FM4.toFixed(0)} kr/MWh</b></div>
      <h3>Weather</h3><div class="kv"><span>Temperature</span><b>${s.temp.toFixed(1)} °C</b></div><div class="kv"><span>Wind output</span><b>${(s.wind * 100).toFixed(0)}%</b></div>
      <p class="note">Prototype: your company is run by the script chosen in the top bar. Click a town for details. Drag to pan, scroll to zoom, space to pause.</p>`;
    return;
  }
  const spec = TOWNS.find((t) => t.id === sel.id)!; const hub = HUBS.find((h) => h.id === spec.hub)!; const load = sel.demandMw / sel.limitMw;
  const col = load > 1 ? 'var(--red)' : load > 0.85 ? 'var(--amber)' : 'var(--green)';
  const free = (['industry', 'freezer', 'heatpump', 'ev'] as const).map((a) => `<tr><td>${ASSETS[a].label}</td><td>${sel.freeSites[a]} of ${spec.sites[a]}</td><td>${(sel.freeSites[a] * ASSETS[a].mw).toFixed(1)}</td></tr>`).join('');
  const held = s.companies.filter((c) => sel.mwByCompany[c.id] > 0).map((c) => `<tr><td><i class="dot" style="background:${css(COMPANY_COLORS[c.id] ?? 0x999999)}"></i>${esc(c.id === 'player' ? 'You' : c.name)}</td><td>${sel.holdings[c.id].battery}</td><td>${sel.mwByCompany[c.id].toFixed(1)}</td></tr>`).join('');
  $('panel').innerHTML = `<h2>${esc(spec.name)}</h2><div class="kv"><span>Price zone</span><b>${spec.zone}</b></div><div class="kv"><span>Fed from</span><b>${esc(hub.name)}</b></div>
    <h3>Transformer</h3><div class="kv"><span>Load now</span><b>${sel.demandMw.toFixed(0)} of ${sel.limitMw.toFixed(0)} MW</b></div><div class="bar"><i style="width:${Math.min(100, load * 100).toFixed(0)}%;background:${col}"></i></div>
    <div class="note">${sel.activeNow ? 'Local flexibility is being called right now.' : load > 1 ? 'Overloaded.' : sel.marketOpen ? `Local market open this winter. The grid company wants ${sel.needMw.toFixed(1)} MW.` : 'No local market here at the moment.'}${sel.reinforceYear ? ` A new transformer is due in ${sel.reinforceYear}.` : ''}</div>
    <h3>Unsigned flexible customers</h3><table><tr><th>Type</th><th>Free</th><th>MW</th></tr>${free}</table>
    <h3>Contracted here</h3>${held ? `<table><tr><th>Company</th><th>Batteries</th><th>MW</th></tr>${held}</table>` : '<div class="note">Nobody yet.</div>'}
    <p class="note">Click empty map to return to the league table.</p>`;
}

worker.onmessage = (e: MessageEvent<Snapshot>) => {
  snap = e.data; map.setSnapshot(snap); renderTop(snap); addEvents(snap);
  const now = performance.now(); if (now - lastPanel > 250) { lastPanel = now; renderPanel(snap); }
};
buildChrome();
map.onSelect = () => { if (snap) renderPanel(snap); };
// Let the loading text paint before the terrain is generated, which blocks for a moment.
requestAnimationFrame(() => setTimeout(() => map.init($('map')).then(() => { $('loading')?.remove(); start(); }), 30));
