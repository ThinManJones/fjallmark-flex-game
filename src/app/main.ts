// Page wiring: top bar, town list, map overlays, side panel and the link to the simulation worker.
// The map is chosen first, before any module below reads the towns.
import { MAP_SEED, carried, rememberMap, switchMap, type Carry } from './mapChoice.ts';
import { LANG, LOCALE, type Lang, loc, nth, rememberLanguage, show } from '../i18n/i18n.ts';
import { NEWS } from './newsText.ts';
import { randomMapNumber } from '../sim/world.ts';
// The terrain picture is fetched or painted from the first moment, while the rest of the page starts up.
import { loadTerrain } from './terrainLoad.ts';
import { paintMapThumb } from './introMap.ts';
import { createDsoUi, dsoNews, dsoStop } from './dsoUi.ts';
import type { Role } from '../sim/grid.ts';
import { salesEdge } from '../sim/staff.ts';
loadTerrain();
import { initTooltips } from './tooltip.ts'; initTooltips(); // every hover hint as a game plaque, never the browser's own
import { steadyDialogs } from './steady.ts'; steadyDialogs(); // dialogs keep their top edge while their content changes
import { initSound, sound, TRACKS } from './sound.ts';
import { inText, ASSETS, PERKS, POACH, RETENTION, ASSET_TYPES, SITE_TYPES, DIFFICULTIES, DIFFICULTY, END_YEAR, FINANCE, HUBS, ROLES, START_YEAR, TEAM, TOWNS, MODULE_MW, MODULES_PER_MW, leadMonths } from '../sim/data.ts';
import { GRID, LEVELS, WACC } from '../sim/dsoData.ts';
import type { AssetType, Difficulty, Founder, MarketingKind } from '../sim/data.ts';
import type { Action, LedgerKey } from '../sim/sim.ts';
import { COMPANY_COLORS, MapView, type Lens } from './mapview.ts';
import type { Snapshot, ToWorker } from './protocol.ts';
import { createMarkets } from './markets.ts';
import { clearSave, lastRole, rememberRole, savedAgo, storeSave, storedSave, useRun } from './savegame.ts';
import type { SaveMessage } from './protocol.ts';
import { createResearch } from './research.ts';
import { createSummary } from './summary.ts';
import { createReport } from './report.ts'; import { createGuide } from './guide.ts';
import { createQualGame } from './qualgame.ts';
import { $, css, esc, gvLevel, gvWord, icon, MEDAL_ICONS, medalSvg, memberTitle, money, mwOf, oddsBar, pips, roleBadge } from './ui.ts';
import { INCOME, renderFinance as drawFinance } from './finance.ts';
import { createAdvisor } from './advisor.ts'; import { createTownView } from './townview.ts'; import { createTutorial } from './tutorial.ts';
import { createFloaters } from './floaters.ts'; import { portrait as face } from './portrait.ts'; import { persona, personaLine } from '../sim/rivals.ts';
import { goalsCard, goalsSheet } from './goals.ts'; import { marketingChips, marketingSheet } from './marketing.ts';
import { createScores, lastDifficulty, lastName, rememberDifficulty, rememberName } from './scores.ts'; import { createTowns } from './towns.ts'; import { createBell } from './bell.ts'; import { createPolicy, createRivals, createTeam, ranked, sheet } from './world.ts'; import { createDam } from './dam.ts'; import { createDamBadge } from './damBadge.ts'; import { createGoHere } from './goHere.ts'; import { founderFace, founderPicker } from './founder.ts'; import { townOrder, chev } from './townview.ts';

const MONTHS = [loc('January'), loc('February'), loc('March'), loc('April'), loc('May'), loc('June'), loc('July'), loc('August'), loc('September'), loc('October'), loc('November'), loc('December')];

// The worker writes the news and the cards, so it is told the language by its name.
const worker = LANG === 'sv' ? new Worker(new URL('./worker.ts', import.meta.url), { type: 'module', name: 'sv' }) : new Worker(new URL('./worker.ts', import.meta.url), { type: 'module', name: 'en' });
const send = (m: ToWorker) => worker.postMessage(m);
// Besides the save at every game month, the game is saved when the page is hidden or closed (only a run played by hand is kept).
const saveNow = (): void => { if (started) send({ type: 'save' }); };
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') saveNow(); });
window.addEventListener('pagehide', saveNow);
const map = new MapView();
const markets = createMarkets(send, (t) => { toast(t, false, 9000); sound.play('ok'); }); const research = createResearch(send, () => { if (snap?.role === 'dso') { dso.show('force'); return; } research.close(); team.open(); if (snap) team.update(snap); }); const summary = createSummary(() => $('restart').click());
const report = createReport((v) => { speed = v; send({ type: 'speed', hoursPerSecond: v }); paintButtons(); }, () => speed);
const guide = createGuide(() => snap?.role === 'dso');
/** Income and news rising from the towns on the map. */
const floaters = createFloaters($('map'), (id) => map.screenOf(id), () => speed, () => sound.play('coin'));
const scores = createScores(); const qualGame = createQualGame((id, choice, score) => send({ type: 'act', action: { type: 'respond', id, choice, ...(score !== undefined ? { score } : {}) } })); const rivals = createRivals(send); const policy = createPolicy(send); const team = createTeam(send, () => { team.close(); research.open(); if (snap) research.update(snap); }); const dam = createDam(send); const damBadge = createDamBadge($('map'), (x, y) => map.screenAt(x, y), () => { if (snap?.role === 'dso') dso.hydro(); else if (snap) { dam.open(); dam.update(snap); } }); const goals = sheet('goals', (s) => goalsSheet(s), () => {});
let towns!: ReturnType<typeof createTowns>; let bell: ReturnType<typeof createBell>;
/** Cash at each month start, for the sparkline in the company view. */
let hist: { k: number; cash: number }[] = [];
let snap: Snapshot | undefined; let speed = 168; const strategy = 'manual'; let financeOpen = false; let portfolioOpen = false; let seed = 1; let lastPanel = 0; /** Speed to return to once the player has answered the event that paused the game. */ let resumeSpeed = 0;

const SPEEDS: [string, number][] = [[loc('Pause'), 0], [loc('Day'), 24], [loc('Week'), 168], [loc('Month'), 720], [loc('Year'), 4380]];
const LENSES: [Lens, string, string, string, [string, string]][] = [
  ['loading', loc('Grid loading'), loc('How hard each line and transformer is working. Bar: typical load. Tick: recent peak. Notch: the limit. Pause for exact figures.'), 'linear-gradient(90deg,#2f7fd0,#f2f2f2,#ff9a2e,#e0261c)', [loc('idle'), loc('at limit')]],
  ['price', loc('Prices'), loc('Wholesale price in each zone, and towns where the grid company is buying local flexibility.'), 'linear-gradient(90deg,#f1e4ff,#a66bff,#4a1fb8)', ['0', loc('1,300 kr/MWh')]],
  ['potential', loc('Flexibility potential'), loc('Flexible customers nobody has signed yet. Bigger halo, more megawatts.'), 'linear-gradient(90deg,#25d6e833,#25d6e8)', [loc('little'), loc('a lot')]],
  ['value', loc('Grid value'), loc('Where helping the grid pays. Strained transformers pay more for flexibility.'), 'linear-gradient(90deg,#cfd4d2,#ff4fa3,#b3002d)', [loc('little'), loc('a lot')]],
  ['queue', loc('Waiting to connect'), loc('Load waiting for room on your transformers. Bigger halo, more megawatts.'), 'linear-gradient(90deg,#e2a94b33,#e2a94b)', [loc('nobody'), loc('a lot')]],
  ['contracts', loc('Contracts'), loc('Who controls the flexibility in each town.'), `linear-gradient(90deg,${css(COMPANY_COLORS.player)} 0 25%,${css(COMPANY_COLORS.fjordflex)} 25% 50%,${css(COMPANY_COLORS.voltbjorn)} 50% 75%,${css(COMPANY_COLORS.kilowatt)} 75%)`, [loc('you · Fjordflex · Voltbjörn · Kilowatt'), '']],
];
/** Width of the town panel that slides over the map's left edge, px. */
const TOWN_PANEL_W = 360;
// David: the town pane can be tucked away and brought back when needed. The choice sticks between towns and sessions.
const PANE_KEY = 'fjallmark.townpane.hidden';
let paneHidden = (() => { try { return localStorage.getItem(PANE_KEY) === '1'; } catch { return false; } })();
const paneW = (): number => (paneHidden ? 0 : TOWN_PANEL_W);
const CHEV = (d: string) => `<svg class="chev" viewBox="0 0 10 16" aria-hidden="true"><path d="${d}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
function paintPaneTab(): void {
  const tab = document.getElementById('tptab'); if (!tab) return;
  const name = map?.selected ? TOWNS.find((t) => t.id === map.selected)?.name ?? '' : '';
  $('map').classList.toggle('tp-hidden', paneHidden);
  const html = paneHidden ? `${CHEV('M3 2l5 6-5 6')}<span>${esc(name)}</span>` : CHEV('M7 2L2 8l5 6');
  if (tab.innerHTML !== html) tab.innerHTML = html;
  tab.title = paneHidden ? loc`Show the ${name} pane` : loc('Hide the town pane');
}
function setPane(hide: boolean): void { paneHidden = hide; try { localStorage.setItem(PANE_KEY, hide ? '1' : '0'); } catch { /* storage blocked: remembered for this page only */ } paintPaneTab(); if (!hide && map?.selected) map.focus(map.selected, TOWN_PANEL_W); }
const LENS_ICON: Record<Lens, string> = { loading: 'lensLoading', price: 'lensPrice', potential: 'lensPotential', value: 'lensValue', queue: 'bolt', contracts: 'lensContracts' };
const navIcon = icon;
const SPEED_TIPS: Record<number, string> = { 0: loc('Pause (space or 1)'), 24: loc('One day per second (2)'), 168: loc('One week per second (3)'), 720: loc('One month per second (4)'), 4380: loc('Half a year per second (5)') };
/** Pause bars, then one to four play chevrons as time runs faster. */
function speedIcon(v: number): string {
  const n = v === 0 ? 0 : v <= 24 ? 1 : v <= 168 ? 2 : v <= 720 ? 3 : 4; const w = n ? 7 + n * 5 : 12;
  const body = n ? Array.from({ length: n }, (_, i) => `<path d="M${3 + i * 5} 3l5 5-5 5"/>`).join('') : '<path d="M4 3v10M9 3v10"/>';
  return `<svg class="sp" viewBox="0 0 ${w} 16" width="${w}" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
}
function buildChrome(): void {
  const nav = (id: string, ic: string, label: string, tip: string, extra = '') => `<button id="${id}" title="${tip}">${navIcon(ic)}<span class="lbl">${label}</span>${extra}</button>`;
  $('topbar').innerHTML = loc`<span class="brand">${navIcon('brand')}Fjällmark</span>
    <span class="clock"><span class="date" id="date"></span><span class="speed" id="speed">${SPEEDS.map(([l, v]) => `<button data-v="${v}" title="${SPEED_TIPS[v]}">${speedIcon(v)}<span>${l}</span></button>`).join('')}</span></span>
    <span class="stat cash" title="Your cash. Negative means you are using bank credit.">${navIcon('coin')}<span><small>Cash</small><b id="s-cash"></b></span></span><span class="stat mw" title="Flexibility you have operational">${navIcon('bolt')}<span><small>Portfolio</small><b id="s-mw"></b></span></span>
    <span class="spacer"></span>
    <span class="nav">${nav('portfolio-btn', 'assets', loc('Assets'), loc('Every group of assets you hold, worst first'))}${nav('markets-btn', 'markets', loc('Markets'), loc('Choose which product each asset group serves, and set your bids'))}<button id="research-btn" title="Tools and technology">${navIcon('research')}<span class="rlabel"><span id="r-name">Research</span><i class="rprog" id="r-prog"><i></i></i></span><em id="r-badge"></em></button>${nav('finance-btn', 'finance', loc('Finances'), loc('Income, costs and cash year by year'))}${nav('rivals-btn', 'rivals', loc('Rivals'), loc('League table and takeovers'))}${nav('policy-btn', 'policy', loc('Policy'), loc('Reforms, lobbying and the frequency reserve market'))}</span>
    <span class="tools"><button id="bell-btn" class="icon-only" title="Dispatches: news from the region" aria-label="Dispatches">${navIcon('bell')}<em></em></button><button id="sound-btn" class="icon-only" aria-haspopup="true" title="Music and sound: ${sound.isOn() ? 'on' : 'off'}" aria-label="Music and sound">${navIcon(sound.isOn() ? 'soundOn' : 'soundOff')}</button><button id="menu-btn" class="icon-only" title="Game menu" aria-label="Game menu">${navIcon('gear')}</button></span>`;
  const menu = document.createElement('div'); menu.id = 'menu';
  menu.innerHTML = loc`<button id="guide-btn">${navIcon('guide')}Encyclopedia</button><button id="reports-btn">${navIcon('news')}Yearly reports</button><button id="scores-btn">${navIcon('rivals')}High scores</button><button id="lang-btn" lang="${OTHER_LANG}">${navIcon('globe')}${SWITCH_TEXT}</button><button id="restart" title="Start again from 2012 with new weather and luck">${navIcon('restart')}New game</button>`;
  document.body.appendChild(menu);
  const drawer = document.createElement('div'); drawer.id = 'bell'; document.body.appendChild(drawer);
  bell = createBell($('bell-btn'), drawer);
  initSound();
  { // The speaker button opens a small panel: volume for music and for effects, and a switch for all sound.
    const pop = document.createElement('div'); pop.id = 'soundpop'; document.body.appendChild(pop); const btn = $('sound-btn');
    const paintBtn = (): void => { const v = sound.isOn(); btn.innerHTML = navIcon(v ? 'soundOn' : 'soundOff'); btn.title = loc`Music and sound: ${v ? 'on' : 'off'}`; btn.classList.toggle('off', !v); };
    const paintPop = (): void => { const v = sound.volume(); const on = sound.isOn();
      pop.innerHTML = loc`<label><span>Music</span><input type="range" min="0" max="100" step="1" value="${Math.round(v.music * 100)}" data-vol="music" aria-label="Music volume"><b>${Math.round(v.music * 100)}</b></label>
        <label><span>Effects</span><input type="range" min="0" max="100" step="1" value="${Math.round(v.effects * 100)}" data-vol="effects" aria-label="Effects volume"><b>${Math.round(v.effects * 100)}</b></label>
        <div class="tracks" role="radiogroup" aria-label="Music track">${TRACKS.map((t) => `<button role="radio" aria-checked="${t.id === sound.track()}" data-track="${t.id}" class="${t.id === sound.track() ? 'on' : ''}"><b>${t.name}</b></button>`).join('')}</div>
        <button id="sound-mute" aria-pressed="${!on}">${navIcon(on ? 'soundOff' : 'soundOn')}${on ? loc('Turn all sound off') : loc('Turn sound on')}</button>`; };
    btn.addEventListener('click', (e) => { e.stopPropagation(); pop.classList.toggle('open'); btn.classList.toggle('on', pop.classList.contains('open')); if (pop.classList.contains('open')) paintPop(); });
    pop.addEventListener('input', (e) => { const t = e.target as HTMLInputElement; const k = t.dataset.vol as 'music' | 'effects' | undefined; if (!k) return; sound.setVolume(k, Number(t.value) / 100); t.nextElementSibling!.textContent = t.value; if (!sound.isOn()) { sound.setOn(true); paintBtn(); paintPop(); } });
    pop.addEventListener('change', (e) => { if ((e.target as HTMLInputElement).dataset.vol === 'effects') sound.play('ok'); });
    pop.addEventListener('click', (e) => { const tr = (e.target as HTMLElement).closest<HTMLElement>('[data-track]'); if (tr) { if (!sound.isOn()) { sound.setOn(true); paintBtn(); } sound.setTrack(tr.dataset.track!); paintPop(); return; } if (!(e.target as HTMLElement).closest('#sound-mute')) return; sound.setOn(!sound.isOn()); paintBtn(); paintPop(); if (sound.isOn()) sound.play('ok'); });
    window.addEventListener('pointerdown', (e) => { if (!(e.target as HTMLElement).closest('#soundpop, #sound-btn')) { pop.classList.remove('open'); btn.classList.remove('on'); } });
    paintBtn();
  }
  towns = createTowns($('towns'), (id) => { map.selected = id; if (id) map.focus(id, paneW()); if (snap) { renderPanel(snap); towns.update(snap, map.selected); } });
  const lenses = document.createElement('div'); lenses.id = 'lenses'; lenses.innerHTML = LENSES.map(([k, l]) => `<button data-l="${k}" data-label="${l}" aria-label="${l}">${icon(LENS_ICON[k])}</button>`).join(''); $('map').appendChild(lenses);
  const hud = document.createElement('div'); hud.id = 'hud'; $('map').appendChild(hud);
  const townPanel = document.createElement('div'); townPanel.id = 'townpanel'; townPanel.className = 'side'; $('map').appendChild(townPanel); $('panel').classList.add('side');
  const paneTab = document.createElement('button'); paneTab.id = 'tptab'; $('map').appendChild(paneTab);
  paneTab.addEventListener('pointerdown', (e) => { e.stopPropagation(); setPane(!paneHidden); });
  const legend = document.createElement('div'); legend.id = 'legend'; $('map').appendChild(legend);
  const alerts = document.createElement('div'); alerts.id = 'alerts'; $('map').appendChild(alerts);
  alerts.addEventListener('pointerdown', (e) => {
    if ((e.target as HTMLElement).closest('button[data-out]')) { e.stopPropagation(); outcomeSeen = snap?.player.outcome?.id ?? outcomeSeen; alertsKey = ''; if (snap) { renderAlerts(snap); resumeIfClear(snap); } return; }
    const bi = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-inc]'); if (bi && !bi.disabled) { e.stopPropagation(); const [id, choice] = bi.dataset.inc!.split(':'); const qi = snap?.player.incidents.find((x) => x.id === Number(id)); if (qi?.kind === 'qual' && choice === 'diy') { qualGame.open(qi, qi.pay ?? 0); return; } send({ type: 'act', action: { type: 'respond', id: Number(id), choice } }); return; }
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-neg]'); if (!b || b.disabled) return; e.stopPropagation();
    const [id, choice] = b.dataset.neg!.split(':');
    send({ type: 'act', action: { type: 'negotiate', id: Number(id), choice: choice as 'bonus' | 'talk' | 'release' } });
  });
  for (const el of [lenses, hud, legend]) el.addEventListener('pointerdown', (e) => e.stopPropagation());
  $('speed').addEventListener('click', (e) => { const b = (e.target as HTMLElement).closest('button'); if (!b) return; speed = Number(b.dataset.v); resumeSpeed = 0; send({ type: 'speed', hoursPerSecond: speed }); paintButtons(); });
  lenses.addEventListener('click', (e) => { const b = (e.target as HTMLElement).closest('button'); if (!b) return; map.lens = b.dataset.l as Lens; paintButtons(); });
  $('restart').addEventListener('click', () => { menu.className = ''; $('menu-btn').classList.remove('on'); if (speed) { speed = 0; send({ type: 'speed', hoursPerSecond: 0 }); paintButtons(); } intro(); });
  $('reports-btn').addEventListener('click', () => { menu.className = ''; $('menu-btn').classList.remove('on'); if (report.hasArchive()) report.openArchive(); else toast(loc('No yearly report yet. Energibladet comes out every 1 January.'), false, 4500); });
  $('lang-btn').addEventListener('click', () => { menu.className = ''; $('menu-btn').classList.remove('on'); toLanguage(OTHER_LANG, { resume: started }); });
  $('scores-btn').addEventListener('click', () => { menu.className = ''; $('menu-btn').classList.remove('on'); scores.open(); });
  $('menu-btn').addEventListener('click', (e) => { e.stopPropagation(); menu.classList.toggle('open'); $('menu-btn').classList.toggle('on', menu.classList.contains('open')); });
  window.addEventListener('pointerdown', (e) => { if (!(e.target as HTMLElement).closest('#menu, #menu-btn')) { menu.className = ''; $('menu-btn').classList.remove('on'); } });
  window.addEventListener('keydown', (e) => { const t = e.target as HTMLElement; if (/^(INPUT|SELECT|TEXTAREA)$/.test(t.tagName)) return; if (document.getElementById('intro') || qualGame.isOpen()) return; const n = Number(e.key); if (n >= 1 && n <= SPEEDS.length && !e.ctrlKey && !e.metaKey && !e.altKey) { speed = SPEEDS[n - 1][1]; resumeSpeed = 0; send({ type: 'speed', hoursPerSecond: speed }); paintButtons(); return; } if (e.code === 'Space' && !/^(INPUT|SELECT|TEXTAREA)$/.test(t.tagName)) { e.preventDefault(); speed = speed ? 0 : 168; send({ type: 'speed', hoursPerSecond: speed }); paintButtons(); } });
  window.addEventListener('keydown', (e) => { if (e.key !== 'Escape' || !document.querySelector('#menu.open, #soundpop.open')) return; menu.className = ''; $('menu-btn').classList.remove('on'); $('soundpop').classList.remove('open'); $('sound-btn').classList.remove('on'); e.stopImmediatePropagation(); }, true);
  $('guide-btn').addEventListener('click', () => { menu.className = ''; $('menu-btn').classList.remove('on'); guide.toggle(); });
  $('finance-btn').addEventListener('click', () => { financeOpen = !financeOpen; renderFinance(); });
  $('markets-btn').addEventListener('click', () => { markets.toggle(); if (snap) markets.update(snap); });
  $('research-btn').addEventListener('click', () => { research.toggle(); if (snap) research.update(snap); });
  $('rivals-btn').addEventListener('click', () => { rivals.toggle(); if (snap) rivals.update(snap); });
  $('policy-btn').addEventListener('click', () => { policy.toggle(); if (snap) policy.update(snap); });
  $('finance').addEventListener('pointerdown', (e) => { if (e.target === $('finance') || (e.target as HTMLElement).closest('[data-close]')) { financeOpen = false; renderFinance(); } });
  // pointerdown, not click: the panel is redrawn several times a second and a click can lose its button halfway.
  const onAct = (e: PointerEvent): void => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-act], .tile[data-act]'); if (!b || b.disabled || !snap) return;
    const [kind, a, b2, b3] = b.dataset.act!.split(':');
    if (kind === 'home') { map.selected = undefined; renderPanel(snap); towns.update(snap, undefined); return; }
    if (kind === 'finance') { financeOpen = true; renderFinance(); return; }
    if (kind === 'portfolio') { portfolioOpen = true; renderPortfolio(); return; }
    if (kind === 'markets') { markets.open(); markets.update(snap); return; }
    if (kind === 'research') { research.open(); research.update(snap); return; }
    if (kind === 'rivals') { rivals.open(); rivals.update(snap); return; }
    if (kind === 'policy') { policy.open(); policy.update(snap); return; }
    if (kind === 'team') { team.open(); team.update(snap); return; }
    if (kind === 'goals') { goals.open(); goals.update(snap); return; }
    if (kind === 'enter') { townView.open(a, b2 ? `${b2}:${b3}` : undefined); return; }
    if (kind === 'visit') { const t = snap.towns.find((x) => x.id === a); const p = t?.prospects.find((x) => x.asset === b2 && !x.owner && !x.block) ?? t?.prospects.find((x) => x.asset === b2 && !x.owner); townView.open(a, p ? `${p.asset}:${p.slot}` : undefined); return; }
    if (kind === 'pitch') { sound.play('click'); const by = b.dataset.act!.split(':')[5]; send({ type: 'act', action: { type: 'pitch', town: a, asset: b2 as 'industry', slot: Number(b3), angle: b.dataset.act!.split(':')[4] as 'savings', ...(by !== undefined ? { by: Number(by) } : {}) } }); return; }
    if (kind === 'dlg') { dlg = { kind: a as 'poach' | 'marketing', town: b2 }; renderTownDialog(); return; }
    const action: Action = kind === 'staff' ? { type: 'setStaff', staff: snap.player.staff + Number(a) }
      : kind === 'battery' ? { type: 'buyBattery', town: a, count: b3 ? Number(b3) : MODULES_PER_MW, plot: b2 ? Number(b2) : undefined }
      : kind === 'sell' ? { type: 'sellBattery', town: a, count: b3 ? Number(b3) : Math.min(MODULES_PER_MW, snap.towns.find((t) => t.id === a)?.holdings.player?.battery ?? 1), plot: b2 ? Number(b2) : undefined }
      : kind === 'release' ? { type: 'release', town: a, asset: b2 as 'industry', count: 1 }
      : kind === 'poach' ? { type: 'poach', from: b3, town: a, asset: b2 as 'industry' }
      : kind === 'market' ? { type: 'market', town: a, kind: b2 as MarketingKind }
      : { type: 'recruit', town: a, asset: b2 as 'industry', count: 1 };
    // An order that would take the company past its credit limit before it earns needs a second press.
    const risk = b.dataset.risk;
    if (risk && armed !== b.dataset.act) { arm(b.dataset.act!, b.dataset.confirm ?? loc('Press again to confirm')); clearTimeout(armTimer); armTimer = window.setTimeout(() => arm(''), 6000); toast(risk + loc(' Press again to go ahead.'), !b.classList.contains('mkb') && !b.hasAttribute('data-calm'), 6000); return; }
    arm('');
    send({ type: 'act', action });
  };
  $('postmortem').addEventListener('pointerdown', (e) => {
    const t = e.target as HTMLElement;
    if (t.closest('[data-restart]')) { $('postmortem').className = ''; $('restart').click(); }
    else if (t === $('postmortem') || t.closest('[data-close]')) $('postmortem').className = '';
  });
  $('panel').addEventListener('pointerdown', onAct); onActRef = onAct;
  townPanel.addEventListener('pointerdown', (e) => { e.stopPropagation(); const st = (e.target as HTMLElement).closest<HTMLElement>('[data-step]'); if (st) { const id = st.dataset.step!; map.selected = id; map.focus(id, paneW()); if (snap) { renderPanel(snap); towns.update(snap, id); } return; } onAct(e); });
  townPanel.addEventListener('wheel', (e) => e.stopPropagation(), { passive: true });
  // Escape closes the big sheets too (Markets, Research, Assets, Finances), unless a dialog or the encyclopedia sits on top.
  window.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || document.querySelector('.modal.open, #guide.open, #qualgame.open')) return;
    if (research.isOpen()) research.close(); else if (markets.isOpen()) markets.close(); else if (portfolioOpen) { portfolioOpen = false; renderPortfolio(); } else if (financeOpen) { financeOpen = false; renderFinance(); } else return;
    e.stopImmediatePropagation();
  }, true);
  window.addEventListener('keydown', (e) => { if (e.key === 'Escape' && map.selected && snap && !document.querySelector('.modal.open, #finance.open, #portfolio.open, #markets.open, #research.open, #guide.open, #bell.open, #menu.open')) { map.selected = undefined; renderPanel(snap); towns.update(snap, undefined); } });
  $('portfolio-btn').addEventListener('click', () => { portfolioOpen = !portfolioOpen; renderPortfolio(); });
  $('portfolio').addEventListener('pointerdown', (e) => {
    if (e.target === $('portfolio') || (e.target as HTMLElement).closest('[data-close]')) { portfolioOpen = false; renderPortfolio(); return; }
    onAct(e);
  });
  paintButtons();
}

const short = (label: string) => label.replace(/ \(.*/, '');
const LANGS: [Lang, string][] = [['en', 'English'], ['sv', 'Svenska']];
/** The menu offers the language the page is not in, written in that language. */
const OTHER_LANG: Lang = LANG === 'sv' ? 'en' : 'sv'; const SWITCH_TEXT = LANG === 'sv' ? 'Play in English' : 'Spela på svenska';
const SHORT_MONTHS = [loc('Jan'), loc('Feb'), loc('Mar'), loc('Apr'), loc('May'), loc('Jun'), loc('Jul'), loc('Aug'), loc('Sep'), loc('Oct'), loc('Nov'), loc('Dec')];
const dayLabel = (h: number) => { const d = Math.floor((h % 8760) / 24); const m = MONTH_FIRST.findLastIndex((x) => d >= x); return `${d - MONTH_FIRST[m] + 1} ${SHORT_MONTHS[m]}`; };
const MONTH_FIRST = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334];
const readyLabel = (h: number) => `${SHORT_MONTHS[Math.min(11, Math.floor((h % 8760) / 730))]} ${START_YEAR + Math.floor(h / 8760)}`;
const perYear = (kr: number) => loc`<span class="${kr < 0 ? 'neg' : 'pos'}">≈ ${kr < 0 ? '−' : '+'}${money(Math.abs(kr))}/yr</span>`;
let armed = ''; let armTimer = 0;
/** The button waiting for its second press wears a gold "press again" face. Panels redraw several times a second, so the face is a
 * style rule keyed to the button's action rather than a class on one element: it survives every redraw. */
const armStyle = document.head.appendChild(document.createElement('style'));
function arm(act: string, say = ''): void {
  armed = act;
  armStyle.textContent = act ? `[data-risk][data-act="${CSS.escape(act)}"] { position: relative; } [data-risk][data-act="${CSS.escape(act)}"]::after { content: ${JSON.stringify(say)}; } [data-risk][data-act="${CSS.escape(act)}"]::after { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; padding: 0 6px; text-align: center; line-height: 1.15; font-size: 13px; font-weight: 700; color: #1d1405; background: linear-gradient(180deg, #f6d48a, #c9953e); box-shadow: inset 0 0 0 1px #fff3, 0 0 12px #f0c36c88; border-radius: inherit; animation: armpulse .9s ease-in-out infinite alternate; pointer-events: none; }` : '';
} let wasBankrupt = false;
const RECURRING: LedgerKey[] = ['winter', 'tariff', 'fast', 'local', 'conditional', 'arbitrage', 'ventures', 'penalties', 'staff', 'overhead', 'upkeep', 'interest'];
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
  return loc`Risky: you are losing ${money(-net)} a month, so this would take you past the credit limit in about ${when} months, before it earns anything in ${months}.`;
}
function postMortem(s: Snapshot): void {
  const p = s.player; const years = Object.keys(p.ledgers).map(Number).sort((a, b) => a - b);
  const total = (k: LedgerKey) => years.reduce((n, y) => n + (p.ledgers[y][k] ?? 0), 0);
  const income = (['winter', 'tariff', 'fast', 'local', 'conditional', 'arbitrage', 'ventures'] as LedgerKey[]).reduce((n, k) => n + total(k), 0);
  const bought = -years.reduce((n, y) => n + Math.min(0, p.ledgers[y].capex), 0);
  const costs = LEDGER_ROWS.slice(7).map(([k, l]) => ({ l, kr: k === 'capex' ? bought : -total(k) })).filter((c) => c.kr > 500).sort((a, b) => b.kr - a.kr);
  const spent = costs.reduce((n, c) => n + c.kr, 0);
  const why: string[] = [];
  if (bought > 0.3 * spent) why.push(loc`Batteries took ${money(bought)}, ${(100 * bought / spent).toFixed(0)}% of everything you spent. The frequency reserve, trading and balancing brought in ${money(total('fast') + total('arbitrage'))} in all. A battery earns nothing during delivery and little before the frequency reserve opens (${fastYear(s)}).`);
  if (-total('staff') > income) why.push(loc`Salaries of ${money(-total('staff'))} were higher than your total income of ${money(income)}. The portfolio was too small, or in towns that pay too little, to carry the team.`);
  if (-total('penalties') > 0.15 * income) why.push(loc`Penalties for failed delivery cost ${money(-total('penalties'))}. Understaffing and early, unreliable equipment are the usual causes.`);
  if (-total('interest') > 0.08 * spent) why.push(loc`Interest on the overdraft cost ${money(-total('interest'))}: the company lived on credit for a long time.`);
  if (-total('recruit') > income) why.push(loc`You spent ${money(-total('recruit'))} signing customers and earned ${money(income)} from them. Contracts in towns with spare grid capacity rarely pay back.`);
  if (!why.length) why.push(loc('No single cause stands out: running costs stayed a little above income for too long.'));
  const shown = years.slice(-8); const net = (y: number) => LEDGER_ROWS.reduce((n, [k]) => n + (p.ledgers[y]?.[k] ?? 0), 0);
  $('postmortem').className = 'open';
  $('postmortem').innerHTML = loc`<div class="sheet"><button class="x" data-close aria-label="Close">${icon('x')}</button><h2>Bankrupt in ${MONTHS[s.month]} ${s.year}</h2>
    <div class="note">The bank called in the loan after three months beyond the credit limit of ${money(p.creditLimit)}.</div>
    <h3>What sank the company</h3>${why.map((w) => `<p>${w}</p>`).join('')}
    <h3>Where the money went</h3><div class="kv"><span>Total income</span><b>${money(income)}</b></div>${costs.slice(0, 5).map((c) => `<div class="kv"><span>${c.l}</span><b class="neg">−${money(c.kr)}</b></div>`).join('')}
    <h3>Year by year, million kronor</h3><table><tr><th></th>${shown.map((y) => `<th>${y}</th>`).join('')}</tr>
    <tr><td>Result</td>${shown.map((y) => cell(net(y))).join('')}</tr><tr><td>Cash at year end</td>${shown.map((y) => cell(p.cashAtYearEnd[y] ?? s.companies[0].cash)).join('')}</tr></table>
    <button class="wide primary" data-restart>Start a new company</button></div>`;
}
let toastTimer = 0; let toastPlacer = 0;
/** Centres a toast on the open part of the map, beside the legend where there is room for it; over a sheet it is centred on the screen. */
function placeToast(t: HTMLElement): void {
  const m = $('map').getBoundingClientRect(); const lg = $('legend').offsetWidth + 24; let left = m.left + (map.selected ? paneW() : 0) + 12; let right = m.right - 12; let wide = false;
  if (document.querySelector('.modal.open, #finance.open, #portfolio.open, #markets.open, #research.open, #guide.open, #qualgame.open, #townview.open')) { left = 24; const card = document.querySelector('.modal.open') ? null : document.querySelector('#townview.open .tv-card'); right = (card ? card.getBoundingClientRect().left : innerWidth) - 24; }
  else if (right - left - lg >= 360) left += lg; else wide = true;
  document.body.classList.toggle('toast-wide', wide); t.style.left = `${(left + right) / 2}px`; t.style.maxWidth = `${Math.min(620, right - left)}px`;
  // Advice and the guided steps sit in the same corner: the toast goes above them, never over them.
  const box = left > 24 ? [...document.querySelectorAll('#advisor, #guide-card')].map((e) => e.getBoundingClientRect()).filter((r) => r.height > 0 && r.right > left).sort((a, b) => a.top - b.top)[0] : undefined;
  t.style.bottom = box ? `${innerHeight - box.top + 10}px` : '';
}
function toast(text: string, bad = false, ms = 2600): void {
  const t = $('toast'); t.textContent = text; t.className = bad ? 'show bad' : 'show'; if (bad) sound.play('bad');
  placeToast(t); clearTimeout(toastTimer); clearInterval(toastPlacer);
  // Sheets, panes and advice may open while it shows, so it keeps finding its place.
  toastPlacer = window.setInterval(() => placeToast(t), 150);
  toastTimer = window.setTimeout(() => { clearInterval(toastPlacer); t.classList.remove('show'); document.body.classList.remove('toast-wide'); }, ms);
}
/** Once every card that paused the game has been answered, time runs again at the speed it had. */
function resumeIfClear(s: Snapshot): void { if (resumeSpeed && !s.player.incidents.length && !s.player.negotiations.length && !outcomeOpen(s)) { speed = resumeSpeed; resumeSpeed = 0; send({ type: 'speed', hoursPerSecond: speed }); paintButtons(); } }
function announce(s: Snapshot): void {
  const r = s.result; if (!r) return; const a = r.action;
  if (a.type === 'bid') return;
  if (a.type === 'setStaff') { if (r.ok && a.staff !== lastStaff) toast(a.staff > lastStaff ? loc('An all-rounder joins the team.') : loc('An all-rounder leaves the team.')); return; }
  if (a.type === 'hire' || a.type === 'dismiss' || a.type === 'headhunt' || a.type === 'freezePay') {
    const e = s.events[s.events.length - 1]; const fail = { hire: loc('That hire could not be made: no credit, or salaries are frozen.'), dismiss: loc('You cannot afford the severance.'), headhunt: loc('The headhunter could not be paid.'), freezePay: a.type === 'freezePay' && a.on ? loc('Salaries can only be frozen while your cash is negative.') : loc('You cannot pay the back pay yet.') }[a.type];
    toast(r.ok && e ? e.text : fail, !r.ok, 5000); return;
  }
  if (a.type === 'takeover') { const e = s.events[s.events.length - 1]; toast(r.ok && e ? e.text : loc('You cannot afford that takeover.'), !r.ok, 6000); return; }
  if (a.type === 'pitch') { const e = s.events[s.events.length - 1]; const no = NEWS.refused.test(e?.text ?? ''); toast(r.ok && e ? e.text : loc('That visit could not be made.'), !r.ok || no, 6500); if (r.ok) sound.play(NEWS.signed.test(e?.text ?? '') ? 'ok' : no ? 'bad' : 'click'); return; }
  if (a.type === 'market') { const e = s.events[s.events.length - 1]; toast(r.ok && e ? e.text : loc('That campaign could not be paid for here now.'), !r.ok, 5000); if (r.ok) sound.play('coin'); return; }
  if (a.type === 'lobby') { const e = s.events[s.events.length - 1]; toast(r.ok && e ? e.text : loc('The lobbying could not be paid for, or the reform has already happened.'), !r.ok, 6000); return; }
  if (a.type === 'autoAssign') { toast(r.ok ? (a.on ? loc('Autopilot on: groups move to the best-paying product each month.') : loc('Autopilot off: you assign groups yourself.')) : loc('You need the Portfolio optimiser research first.'), !r.ok); return; }
  if (a.type === 'respond') { if (!r.ok) toast(loc('You cannot afford that.'), true, 5000); else resumeIfClear(s); return; }
  if (a.type === 'negotiate') { resumeIfClear(s); const e = s.events[s.events.length - 1]; toast(r.ok && e ? e.text : loc('You cannot afford that bonus.'), !r.ok || e?.kind === 'loss', 4500); return; }
  if (a.type === 'research') { const r0 = s.research.find((x) => x.id === a.id); toast(r.ok ? loc`Research started: ${r0?.name ?? a.id}, ready in about ${r0?.months ?? '?'} months.` : loc('That research could not be started.'), !r.ok); return; }
  if (a.type === 'hydro') { const e = s.events[s.events.length - 1]; toast(r.ok ? (a.kind === 'lunch' ? loc('Lunch with the dispatch chief: goodwill at the dam rises.') : a.kind === 'data' ? loc('Load data shared with Fjällkraft: goodwill at the dam rises.') : e?.text ?? loc('Hedge agreed.')) : loc('That cannot be done at the dam right now.'), !r.ok, 4500); if (r.ok) sound.play(a.kind === 'hedge' ? 'coin' : 'ok'); return; }
  const town = TOWNS.find((t) => t.id === a.town)!.name;
  if (a.type === 'poach') { const e = s.events[s.events.length - 1]; toast(r.ok && e ? e.text : loc('The offer could not be made.'), !r.ok || NEWS.matched.test(e?.text ?? ''), 4500); return; }
  if (a.type === 'assign') { if (!r.ok) toast(loc`That group in ${town} cannot switch product now.`, true); return; }
  if (a.type === 'release') { toast(r.ok ? loc`Contract ended: ${short(ASSETS[a.asset].label)} in ${town}.` : loc('The contract could not be ended.'), !r.ok); return; }
  if (a.type === 'sellBattery') { toast(r.ok ? loc`${mwOf(a.count)} of battery sold in ${town} for ${money(s.player.batteryResale * a.count * MODULE_MW)}.` : loc('The battery could not be sold.'), !r.ok); return; }
  if (a.type === 'recruit') toast(r.ok ? loc`Signed: ${short(ASSETS[a.asset].label)} in ${town}. Qualification and testing take ~${leadMonths(a.asset, s.year)} months.` : loc('The contract could not be signed.'), !r.ok);
  else { const e = s.events[s.events.length - 1]; toast(r.ok ? (a.plot !== undefined && e ? e.text : loc`Grid battery ordered for ${town}, delivery ~${leadMonths('battery', s.year)} months.`) : loc('The battery could not be bought.'), !r.ok); }
}

const LEDGER_ROWS: [LedgerKey, string][] = [['winter', loc('Winter peak reserve')], ['tariff', loc('Tariff savings service')], ['fast', loc('Frequency reserve (FCR)')], ['local', loc('Local flexibility markets')], ['conditional', loc('Conditional agreements')], ['arbitrage', loc('Trading and balancing')], ['ventures', loc('Big projects')],
  ['penalties', loc('Penalties and clawbacks')], ['staff', loc('Salaries')], ['overhead', loc('Office and systems')], ['upkeep', loc('Equipment and battery upkeep')], ['interest', loc('Interest on overdraft')], ['recruit', loc('Signing customers')], ['research', loc('Research')], ['lobbying', loc('Lobbying')], ['marketing', loc('Marketing')], ['capex', loc('Batteries and projects bought')], ['grants', loc('Board bonuses and grants')]];
const cell = (kr: number) => (Math.abs(kr) < 500 ? '<td class="zero">·</td>' : `<td class="${kr < 0 ? 'neg' : ''}">${show((kr / 1e6).toFixed(2))}</td>`);
function renderFinance(): void { drawFinance($('finance'), snap, financeOpen, renderFinance); }
const gvClass = (v: number) => `gv${v < 0.4 ? 0 : v < 0.9 ? 1 : v < 1.5 ? 2 : 3}`;
const result = (kr: number, blank = false) => (blank || Math.abs(kr) < 500 ? '<td class="zero">·</td>' : `<td class="${kr < 0 ? 'neg' : 'pos'}">${kr < 0 ? '−' : '+'}${money(Math.abs(kr))}</td>`);
/** Sites in a group: a battery of four modules is one site. */
const siteN = (a: AssetType, n: number): number => (a === 'battery' ? Math.round((n / MODULES_PER_MW) * 100) / 100 : n);
const releaseFee = (s: Snapshot, a: AssetType) => ASSETS[a].recruitCost * s.player.releaseFeeShare;
/** The big projects the player owns, above the towns: what each earns now, what a buyer would pay for it, and what moves it. */
function projectRows(s: Snapshot): string {
  const mine = s.ventures.filter((v) => v.owner === 'player'); if (!mine.length) return '';
  return `<div class="projects">${mine.map((v) => `<div class="project">${icon('briefcase', 'aico')}<div><b>${esc(v.name)}</b><small>${esc(v.swing)}</small></div><span><small>${v.ready ? loc('Earns now') : loc('Will earn')}</small><b class="pos">${perYear(v.yearly)}</b></span><span><small>${v.ready ? loc('Worth') : loc('Starts')}</small><b>${v.ready ? money(v.value) : readyLabel(v.readyHour)}</b></span></div>`).join('')}</div>`;
}
/** Asset and portfolio overview: every town and asset type the player holds, worst performers first. */
function renderPortfolio(): void {
  const el = $('portfolio'); el.className = portfolioOpen ? 'open' : ''; if (!portfolioOpen || !snap) return;
  const s = snap; const p = s.player; const scroll = el.querySelector('.sheet')?.scrollTop ?? 0;
  const groups = s.towns.flatMap((t) => ASSET_TYPES.map((a) => {
    const n = t.holdings.player?.[a] ?? 0; const pend = t.pendingMine[a] ?? 0; const f = p.perf?.[t.id]?.[a] ?? { thisYear: 0, lastYear: 0 };
    // Rank on last year's result per site; a group with no full year yet is ranked on the year so far.
    const basis = Math.abs(f.lastYear) >= 500 ? f.lastYear : f.thisYear;
    return { t, a, n, pend, f, hasLast: Math.abs(f.lastYear) >= 500, rank: n ? basis / siteN(a, n) : 0, name: TOWNS.find((x) => x.id === t.id)!.name };
  })).filter((g) => g.n + g.pend > 0).sort((x, y) => (x.n ? 0 : 1) - (y.n ? 0 : 1) || x.rank - y.rank);
  const label = (a: AssetType) => (a === 'battery' ? loc('Grid battery') : short(ASSETS[a].label));
  let body: string;
  if (!groups.length) body = loc('<div class="note">You hold no assets yet. Click a town on the map to sign flexible customers or order a battery.</div>');
  else {
    const totals = ASSET_TYPES.map((a) => { const g = groups.filter((x) => x.a === a); return { a, n: g.reduce((k, x) => k + x.n, 0), pend: g.reduce((k, x) => k + x.pend, 0), last: g.reduce((k, x) => k + x.f.lastYear, 0), now: g.reduce((k, x) => k + x.f.thisYear, 0) }; }).filter((x) => x.n + x.pend > 0);
    const sum = (f: (x: (typeof totals)[number]) => number) => totals.reduce((k, x) => k + f(x), 0);
    const running = groups.filter((g) => g.n > 0); const worst = running[0]; const best = running[running.length - 1];
    const verdict = running.length < 2 || best.rank === worst.rank ? '' : loc`<div class="note">Best per site: <b class="pos">${label(best.a)} in ${esc(best.name)}</b> (${money(best.rank)} each). Worst: <b class="${worst.rank < 0 ? 'neg' : ''}">${label(worst.a)} in ${esc(worst.name)}</b> (${money(worst.rank)} each).</div>`;
    const rows = groups.map((g) => {
      const A = ASSETS[g.a]; const bat = g.a === 'battery';
      const btn = bat ? `<button data-act="sell:${g.t.id}" ${g.n ? '' : 'disabled'}>${g.n ? loc`Sell ${mwOf(Math.min(MODULES_PER_MW, g.n))} · ${money(p.batteryResale * Math.min(MODULES_PER_MW, g.n) * MODULE_MW)}` : loc('on order')}</button>`
        : `<button data-act="release:${g.t.id}:${g.a}" ${g.n ? '' : 'disabled'}>${g.n ? loc`End contract · fee ${money(releaseFee(s, g.a))}` : loc('in qualification')}</button>`;
      return `<tr class="${g.n && g.rank < -500 ? 'loser' : g.n && g.rank > 500 ? 'winner' : ''}"><td>${esc(g.name)}</td><td class="l">${label(g.a)}</td><td>${bat ? mwOf(g.n) : g.n}${g.pend ? `<small> +${bat ? mwOf(g.pend) : g.pend} ${bat ? loc('on order') : loc('in qualification')}</small><div class="pcell">${pipeFor(s, g.t.id, g.a).slice(0, 1).map((q) => pipeBar(q, s)).join('')}</div>` : ''}</td><td>${show((g.n * A.mw).toFixed(1))}</td>
        <td class="${gvClass(g.t.gridValue)}">${gvWord(g.t.gridValue)}</td>${result(g.f.lastYear, !g.hasLast)}${result(g.f.thisYear)}${result(g.t.estimate[g.a] * (bat ? MODULES_PER_MW : 1))}<td>${btn}</td></tr>`;
    }).join('');
    body = loc`<table class="totals"><tr><th>Asset type</th><th>Sites</th><th>MW</th><th>Result ${s.year - 1}</th><th>${s.year} so far</th></tr>
      ${totals.map((x) => `<tr><td>${label(x.a)}</td><td>${siteN(x.a, x.n)}${x.pend ? `<small> +${siteN(x.a, x.pend)}</small>` : ''}</td><td>${show((x.n * ASSETS[x.a].mw).toFixed(1))}</td>${result(x.last)}${result(x.now)}</tr>`).join('')}
      <tr class="total"><td>All assets</td><td>${sum((x) => siteN(x.a, x.n))}</td><td>${show(sum((x) => x.n * ASSETS[x.a].mw).toFixed(1))}</td>${result(sum((x) => x.last))}${result(sum((x) => x.now))}</tr></table>${verdict}
      <table class="groups"><tr><th>Town</th><th class="l">Asset</th><th>Sites</th><th>MW</th><th>Grid value</th><th>Result ${s.year - 1}</th><th>${s.year} so far</th><th>Expected / site / yr</th><th></th></tr>${rows}</table>
      <div class="note">Results are income from all products minus penalties and running costs for that group; salaries and office are not included. Ending a contract costs ${(p.releaseFeeShare * 100).toFixed(0)}% of its signing cost. A used battery sells for ${money(p.batteryResale)} per MW today.</div>`;
  }
  el.innerHTML = loc`<div class="sheet"><button class="x" data-close aria-label="Close">${icon('x')}</button><h2>${icon('assets')}Assets and portfolio</h2>${projectRows(s)}<div class="note">Worst performers first.</div>${body}</div>`;
  el.querySelector('.sheet')!.scrollTop = scroll;
}
function paintButtons(): void {
  const dsoGame = snap?.role === 'dso'; if (map.lens === (dsoGame ? 'value' : 'queue')) map.lens = 'loading';
  for (const b of $('speed').querySelectorAll('button')) b.classList.toggle('on', Number(b.dataset.v) === speed);
  map.speed = speed; for (const b of $('lenses').querySelectorAll('button')) b.classList.toggle('on', b.id === 'tilt-btn' ? map.tilted : b.dataset.l === map.lens);
  const L = LENSES.find((l) => l[0] === map.lens)!;
  $('legend').innerHTML = `<b>${L[1]}</b><div>${dsoGame && L[0] === 'price' ? loc('Wholesale price in each zone, and towns where you are buying local flexibility.') : L[2]}</div><div class="ramp" style="background:${L[3]}"></div><div class="ends"><span>${dsoGame ? L[4][0].replace(loc('you'), 'Norrsken') : L[4][0]}</span><span>${L[4][1]}</span></div>`;
}
function start(): void { outcomeSeen = 0; alertsKey = ''; bell.clear(); hist = []; scores.reset(difficulty); map.selected = undefined; send({ type: 'start', seed, strategy, name: companyName, difficulty, mapSeed: MAP_SEED, keep: started, ...(founder ? { founder } : {}), ...(role === 'dso' ? { role } : {}) }); send({ type: 'speed', hoursPerSecond: speed }); }

function renderTop(s: Snapshot): void {
  const me = s.companies[0];
  $('date').textContent = s.finished ? loc`End of ${END_YEAR}` : `${s.day} ${MONTHS[s.month]} ${s.year}`;
  $('s-cash').textContent = me.bankrupt ? loc('Bankrupt') : money(me.cash); $('s-cash').style.color = me.cash < 0 ? 'var(--red)' : '';
  $('s-mw').textContent = loc`${me.mw.toFixed(1)} MW · ${Math.round(me.sites)} sites`;
  // Research in the top bar: the running project with its progress, or how many are ready to start.
  const act = s.player.research?.active; const btn = $('research-btn');
  if (act && s.player.manual) {
    const f = Math.min(1, Math.max(0, (s.hour - act.startHour) / Math.max(1, act.readyHour - act.startHour)));
    const name = s.research.find((r) => r.id === act.id)?.name ?? loc('Research'); 
    $('r-name').textContent = `${s.player.research.also ? '+1 · ' : ''}${name}`; ($('r-prog').firstElementChild as HTMLElement).style.width = `${(f * 100).toFixed(0)}%`;
    btn.classList.add('busy'); btn.title = loc`${name}: ${(f * 100).toFixed(0)}% done`; $('r-badge').textContent = '';
  } else {
    const n = s.player.manual ? s.research.filter((r) => r.state === 'available').length : 0;
    $('r-name').textContent = loc('Research'); btn.classList.remove('busy'); btn.title = n ? loc`Tools and technology: ${n} ready to start` : loc('Tools and technology'); $('r-badge').textContent = n ? String(n) : '';
  }
}
function addEvents(s: Snapshot): void {
  if (s.role === 'dso') { bell.add(s.events.filter(dsoNews)); return; }
  bell.add(s.events);
  for (const e of s.events) if (e.kind === 'loss' && s.player.manual && !s.result) toast(e.text.split(/[:.] /)[0] + '.', true, 5000);
}
/** Weather and prices as chips on the map. They are rounded and refreshed slowly so they stay readable at any speed. */
let hudAt = 0; let hudLast = '';
function renderHud(s: Snapshot): void {
  const now = performance.now(); if (speed !== 0 && now - hudAt < 1500) return; hudAt = now;
  const w = s.wind < 0.2 ? loc('calm') : s.wind < 0.5 ? loc('breezy') : s.wind < 0.8 ? loc('windy') : loc('gale'); const t = Math.round(s.temp); const r10 = (v: number) => Math.round(v / 10) * 10;
  const html = loc`<span class="chip${t <= -8 ? ' cold' : ''}" title="Temperature. Cold evenings strain the grid.">${icon('temp')}${t > 0 ? '+' : t < 0 ? '−' : ''}${Math.abs(t)}°</span><span class="chip" title="Wind output ${(s.wind * 100).toFixed(0)}% of capacity. Wind pushes the wholesale price down.">${icon('wind')}${w}</span>
    <span class="chip price${s.crisis > 0 ? ' crisis' : ''}" title="Wholesale price in the northern and southern zone, kr/MWh${s.crisis > 0 ? loc('. Energy crisis: power, credit and failed deliveries all cost more, and the frequency reserve pays record prices.') : ''}">${icon('lensPrice')}<small>FM3</small>${r10(s.price.FM3)}<small>FM4</small>${r10(s.price.FM4)}${s.crisis > 0 ? `<b class="crisis-tag">${s.crisis >= 0.95 ? loc('Energy crisis') : loc('Crisis')}</b>` : ''}</span>`;
  if (html !== hudLast) { hudLast = html; $('hud').innerHTML = html; }
}

/** Progress bar, current stage and expected operational date for something signed or ordered. */
function pipeBar(q: Snapshot['player']['pipeline'][number], s: Snapshot): string {
  const f = Math.min(1, Math.max(0, (s.hour - q.startHour) / Math.max(1, q.readyHour - q.startHour)));
  if (q.repair) return loc`<div class="pbar retest"><i style="width:${(f * 100).toFixed(0)}%"></i></div><div class="pmeta"><span>Out of service</span><span>back ${dayLabel(q.readyHour)}</span></div>`;
  const stage = q.retested ? loc('Retest after a failed test') : q.asset === 'battery' ? (f < 0.6 ? loc('Delivery') : f < 0.9 ? loc('Grid connection') : loc('Commissioning')) : f < 0.4 ? loc('Installation') : f < 0.75 ? loc('Prequalification') : loc('Testing');
  return loc`<div class="pbar${q.retested ? ' retest' : ''}"><i style="width:${(f * 100).toFixed(0)}%"></i></div><div class="pmeta"><span>${stage} · ${(f * 100).toFixed(0)}%</span><span>operational ${readyLabel(q.readyHour)}</span></div>`;
}
const pipeFor = (s: Snapshot, town: string, asset: string) => s.player.pipeline.filter((q) => q.town === town && q.asset === asset).sort((a, b) => a.readyHour - b.readyHour);
/** Cards on the map for customers that have given notice. */
let alertsKey = ''; /** The outcome card the player has already closed. */ let outcomeSeen = 0; let lastStaff = FINANCE.founders;
const outcomeOpen = (s: Snapshot): boolean => s.player.manual && !!s.player.outcome && s.player.outcome.id !== outcomeSeen;
/** Sales people lift the odds of poaching and of talking a customer into staying. */
const salesOdds = (s: Snapshot): number => salesEdge(s.player.team, TEAM.salesOdds, TEAM.salesOddsMax);
/** A big project: its three figures side by side, then the bids in one row, so the whole deal is read at a glance. */
function dealCard(s: Snapshot, i: Snapshot['player']['incidents'][number], days: number, face: string): string {
  const d = i.deal!; const cash = s.companies[0].cash; const fig = (label: string, value: string, note: string) => `<span><small>${label}</small><b>${value}</b><em>${note}</em></span>`;
  const others = d.others.length > 1 ? loc`${d.others.slice(0, -1).join(', ')} and ${d.others[d.others.length - 1]}` : d.others[0] ?? loc('Nobody'); const [pass, ...bids] = i.options;
  return loc`<div class="alert ops scene deal"><div class="sc-head">${face}<div><em>Big project · game paused</em><span class="who">${esc(i.who?.label ?? '')}</span></div><span class="due" title="If you do not answer in time, you stay out">${icon('clock')}${days} ${days === 1 ? loc('day') : loc('days')}</span></div>
    ${i.quote ? `<blockquote>“${esc(i.quote)}”</blockquote>` : ''}<b>${esc(i.title.replace(NEWS.bigProject, ''))}</b><small>${esc(i.text)}</small>
    <div class="figs">${fig(loc('Price'), money(d.price), loc('list price'))}${fig(loc('Earns'), loc`${money(d.yearly)}/yr`, loc`from ${d.from}`)}${fig(loc('Still worth'), money(d.end), loc`when ${END_YEAR} ends`)}</div>
    <div class="dline ${d.fits ? 'yes' : ''}">${icon(d.fits ? 'handshake' : 'who')}<span>${esc(d.fit)}</span></div><div class="dline">${icon('rivals')}<span>Also bidding: ${esc(others)}</span></div>
    <div class="opts bids">${bids.map((o) => { const poor = cash - (o.cost ?? 0) < -s.player.creditLimit;
      return loc`<button data-inc="${i.id}:${o.key}" ${poor ? 'disabled' : ''} title="${esc(poor ? loc('Not enough cash and credit') : o.detail)}"><span>${esc(o.label)}</span><b>${money(o.cost ?? 0)}</b><i class="odds" title="Chance that nobody bids more"><u><u style="width:${o.odds ?? 0}%"></u></u></i></button>`; }).join('')}</div>
    <div class="opts"><button data-inc="${i.id}:${pass.key}"><span>${esc(pass.label)}</span><small>${esc(pass.detail)}</small></button></div></div>`;
}
function renderAlerts(s: Snapshot): void {
  const p = s.player; const list = p.manual ? p.negotiations : [];
  const incs = p.manual ? p.incidents : [];
  const out = outcomeOpen(s) ? p.outcome : undefined;
  const TONE = { threat: loc('Trouble'), chance: loc('Opening'), people: loc('Team') } as const;
  const portrait = (w?: { icon: string; label: string }) => `<span class="portrait">${icon(w?.icon ?? 'bell')}</span>`;
  const outHtml = out ? loc`<div class="alert ops scene outcome o-${out.tone}"><div class="sc-head">${portrait(out.who)}<div><em>${out.tone === 'good' ? loc('It went well') : out.tone === 'bad' ? loc('It went badly') : loc('What happened')}</em><span class="who">${esc(out.title)}</span></div></div>
      <div class="chose">You chose: <b>${esc(out.choice)}</b></div><small>${esc(out.text)}</small><div class="opts"><button data-out="1" class="go"><span>Continue</span></button></div></div>` : '';
  const incHtml = out ? '' : incs.map((i) => { const tone = i.tone ?? 'threat'; const days = Math.max(0, Math.ceil((i.deadlineHour - s.hour) / 24));
    if (i.deal) return dealCard(s, i, days, portrait(i.who));
    return loc`<div class="alert ops scene tone-${tone}"><div class="sc-head">${portrait(i.who)}<div><em>${TONE[tone]} · game paused</em><span class="who">${esc(i.who?.label ?? loc('Operations'))}</span></div><span class="due" title="If you do not answer in time, the option marked “if you do not answer” is taken">${icon('clock')}${days} ${days === 1 ? loc('day') : loc('days')}</span></div>
      ${i.quote ? `<blockquote>“${esc(i.quote)}”</blockquote>` : ''}<b>${esc(i.title)}</b><small>${esc(i.text)}</small>
      <div class="opts">${i.options.map((o) => { const poor = !!o.cost && s.companies[0].cash - o.cost < -p.creditLimit;
        const stakes = `${o.cost ? `<i class="cost">${money(o.cost)}</i>` : loc('<i class="free">no cost</i>')}${o.odds !== undefined ? loc`<i class="odds" title="Chance that it goes well"><u><u style="width:${o.odds}%"></u></u></i>` : ''}${o.needs ? loc`<i class="role r-${o.needs}">${icon(ROLES[o.needs].icon)}thanks to your ${ROLES[o.needs].label.toLowerCase()}</i>` : ''}${o.fallback ? loc('<i class="fallback" title="This is what happens if the deadline passes">if you do not answer</i>') : ''}`;
        return `<button data-inc="${i.id}:${o.key}" ${poor ? 'disabled' : ''}><span>${esc(o.label)}</span><span class="stakes">${stakes}</span><small>${esc(o.detail)}</small></button>`; }).join('')}</div></div>`; }).join('');
  const html = outHtml + incHtml + list.slice(0, 4).map((n, k) => {
    // The first offer carries a word from the rival's chief executive; the rest stay short so the pane does not scroll.
    const ceo = k === 0 ? persona(n.rival) : undefined; const said = ceo ? personaLine(n.rival, '', 'courting', n.id) : undefined;
    const A = ASSETS[n.asset]; const t = s.towns.find((x) => x.id === n.town)!; const name = TOWNS.find((x) => x.id === n.town)!.name;
    const bonus = n.keep ?? RETENTION.bonusShare * A.recruitCost; const days = Math.max(0, Math.ceil((n.deadlineHour - s.hour) / 24));
    const chance = Math.min(0.95, (n.talk ?? RETENTION.talkChance[n.reason]) + salesOdds(s)); const worth = t.estimate[n.asset];
    const poor = s.companies[0].cash - bonus < -p.creditLimit;
    return loc`<div class="alert"><b>${esc(s.companies.find((c) => c.id === n.rival)?.name ?? loc('A rival'))} is courting your ${inText(short(A.label))} in ${esc(name)}</b>
      <small>${n.reason === 'fatigue' ? loc`You called it ${n.calledHours} hours last month, so it is hard to persuade.` : (t.heat ?? 0) > 0.5 ? loc('Flex pays well here now, and rivals bid high for customers.') : loc('They were offered a better share.')}</small>
      <div class="ameta"><i>${A.mw} MW</i><i>${perYear(worth)}</i><i class="${days <= 7 ? 'late' : ''}">${days} ${days === 1 ? loc('day') : loc('days')} left</i></div>
      ${ceo && said ? `<div class="aceo">${face(ceo.ceo)}<div class="say"><div class="nm"><b>${esc(ceo.ceo)}</b><span>${esc(s.companies.find((c) => c.id === n.rival)?.name ?? '')}</span></div><q>${esc(said)}</q></div></div>` : ''}
      <div class="row negs"><button data-neg="${n.id}:bonus" ${poor ? 'disabled' : ''} title="${poor ? loc('Not enough credit') : loc('They stay for certain.')}"><b>Match offer</b><small>${poor ? loc('No credit') : money(bonus)}</small></button><button data-neg="${n.id}:talk" title="Free, but it may fail and then they leave."><b>Talk</b><small>${oddsBar(chance)}</small></button><button data-neg="${n.id}:release" title="They move to the rival now, at no cost to you."><b>Let go</b><small>no cost</small></button></div></div>`;
  }).join('') + (list.length > 4 ? loc`<div class="alert more">and ${list.length - 4} more waiting</div>` : '');
  const key = (out ? 'o' + out.id : '') + incs.map((i) => 'i' + i.id).join(',') + list.map((n) => n.id).join(',') + '|' + Math.floor(s.hour / 24) + '|' + Math.round(s.companies[0].cash / 1e4);
  if (key !== alertsKey) { alertsKey = key; $('alerts').innerHTML = html; }
}
/** Cash month by month as a small line, with the zero line when the company has been in debt. */
const person = (cls: string) => `<svg class="pp ${cls}" viewBox="0 0 12 16" aria-hidden="true"><circle cx="6" cy="4" r="3"/><path d="M0.5 16c0-4.5 2.2-7 5.5-7s5.5 2.5 5.5 7z"/></svg>`;
function companyBlock(s: Snapshot): string {
  // A dashboard that fits without scrolling: one compact tile per subject, and each tile opens the dialog that holds the details.
  const p = s.player; const me = s.companies[0];
  const order = ranked(s).filter((c) => c.active); const rank = order.findIndex((c) => c.id === 'player') + 1;
  const place = rank && order.length > 1 ? loc`${nth(rank)} of ${order.length} by value` : rank ? loc('no rivals trading') : '';
  const head = `<div class="phead"><div><h2>${p.founder ? `<span class="fhead" title="${esc(loc`${p.founder.name}, founder · ${PERKS[p.founder.perk].label}: ${PERKS[p.founder.perk].about}`)}">${founderFace(p.founder)}</span>` : icon('company')}${esc(me.name)}</h2><span class="chips">${me.bankrupt ? loc('<i class="bad">bankrupt</i>') : place ? loc`<button class="chip" data-act="rivals" title="League table and takeovers">${icon('rivals')}${place}</button>` : ''}${p.manual ? '' : loc('<i>run by script</i>')}</span></div></div>`;
  if (me.bankrupt) return head + loc('<div class="card"><div class="note warn">Bankrupt. Open the game menu and start a new game to try again.</div></div>');
  const net = monthlyNet(s); const used = Math.max(0, -me.cash); const usedShare = Math.min(1, used / Math.max(1, p.creditLimit)); const left = me.cash + p.creditLimit;
  const months = net < 0 ? Math.floor(left / -net) : 999;
  const money2 = (kr: number) => `${kr < 0 ? '−' : ''}${money(Math.abs(kr))}`;
  // One warning line at most per tile: the most urgent one.
  const cashWarn = months < 36 ? loc`<div class="tw neg">Credit runs out in ${months} months at this rate</div>` : Math.abs(p.creditNext - p.creditLimit) >= 100_000 ? loc`<div class="tw${p.creditNext < p.creditLimit ? ' warnc' : ''}">January: bank ${p.creditNext > p.creditLimit ? 'raises' : 'cuts'} credit to ~${money(p.creditNext)}</div>` : '';
  const cash = loc`<div class="card tile" data-act="finance" title="Open Finances"><div class="duo"><div><small>Cash</small><b class="${me.cash < 0 ? 'neg' : ''}">${money2(me.cash)}</b></div><div title="Average over roughly the last twelve months, without one-off purchases"><small>Result per month</small><b class="${net < 0 ? 'neg' : net < 500 ? '' : 'pos'}">${Math.abs(net) < 500 ? '' : net < 0 ? '−' : '+'}${money(Math.abs(net))}</b></div></div>
    <div class="meter-row" title="The bank lends against contracts and batteries and reviews the limit every January. Interest ${(p.interestRate * 100).toFixed(1)}%, climbing the more you use. Three months beyond the limit means bankruptcy."><span>Credit</span><span class="meter${usedShare > 0.75 ? ' bad' : usedShare > 0.4 ? ' warn' : ''}"><i style="width:${(usedShare * 100).toFixed(0)}%"></i></span><b>${used ? loc`${money(used)} of ${money(p.creditLimit)}` : loc`${money(p.creditLimit)} free`}</b></div>
    ${cashWarn}</div>`;
  const under = p.opsCap < p.staffRequired; const opsScale = Math.max(p.opsCap, p.staffRequired, 1);
  const teamWarn = p.payFrozen ? loc`<div class="tw neg">Salaries frozen, ${money(p.backPay)} owed</div>` : under ? loc('<div class="tw neg">Understaffed: more missed deliveries</div>') : '';
  const team = loc`<div class="card tile" ${p.manual ? loc('data-act="team" title="Hire and manage"') : ''}><div class="ctitle"><span>${icon('team')}Team</span><b>${p.headcount} ${p.headcount === 1 ? 'person' : 'people'} · ${money(p.wages)}/mo</b></div>
    <div class="meter-row" title="How much portfolio the team can run, against what your sites and megawatts need"><span>Operations</span><span class="meter${under ? ' bad' : ' good'}"><i style="width:${(Math.min(p.opsCap, opsScale) / opsScale * 100).toFixed(0)}%"></i></span><b class="${under ? 'neg' : ''}">${p.opsCap} of ${p.staffRequired}</b></div>
    ${p.manual ? loc`<div class="meter-row" title="Customer visits the team can still make this month (${p.signCap} a month)"><span>Visits left</span><span class="slots">${Array.from({ length: Math.min(Math.max(p.recruitsLeft, p.signCap), 16) }, (_, i) => `<i class="${i < p.recruitsLeft ? 'on' : ''}"></i>`).join('')}</span><b>${p.recruitsLeft}</b></div>` : ''}
    ${teamWarn}</div>`;
  // Income as one stacked bar: the split by market is in Markets and Finances.
  const m = (s.hour % 8760) / 730; const last12 = (k: LedgerKey) => (p.ledgers[s.year - 1]?.[k] ?? 0) * (p.ledgers[s.year - 1] ? (12 - m) / 12 : 0) + (p.ledgers[s.year]?.[k] ?? 0);
  const mix = INCOME.filter(([k]) => k !== 'grants');
  const parts = mix.map(([k, l, c]) => ({ l, c, v: Math.max(0, last12(k)) })).filter((x) => x.v >= 500); const total = parts.reduce((n, x) => n + x.v, 0);
  const income = loc`<div class="card tile" data-act="markets" title="Open Markets"><div class="ctitle"><span>${icon('markets')}Income, 12 months</span><b>${total ? money(total) : '–'}</b></div>
    ${total ? `<div class="mixbar">${parts.map((x) => `<i style="width:${(x.v / total * 100).toFixed(1)}%;background:${x.c}" title="${x.l}: ${money(x.v)}"></i>`).join('')}</div><div class="mixkey">${[...parts].sort((a, b) => b.v - a.v).slice(0, 3).map((x) => `<span><i class="dot" style="background:${x.c}"></i>${x.l} ${show(`${Math.round(x.v / total * 100)}%`)}</span>`).join('')}</div>` : loc('<div class="tw">No market income yet. Sign customers, then place them in Markets.</div>')}
    </div>`;
  const pipe = [...p.pipeline].sort((a, b) => a.readyHour - b.readyHour); const nx = pipe[0];
  const pipeline = loc`<div class="card tile" data-act="portfolio" title="Open Assets"><div class="ctitle"><span>${icon('pipeline')}On the way</span><b>${pipe.length || ''}</b></div>${nx ? loc`<div class="kv pipe"><span>Next: ${nx.asset === 'battery' ? loc`Grid battery ${mwOf(nx.count)}` : `${nx.count > 1 ? nx.count + ' × ' : ''}${short(ASSETS[nx.asset].label)}`}, ${esc(TOWNS.find((t) => t.id === nx.town)!.name)}</span></div>${pipeBar(nx, s)}` : loc('<div class="tw">Nothing on order. Pick a town on the left to sign customers.</div>')}</div>`;
  return head + cash + goalsCard(s) + team + income + pipeline;
}

/** How long the signing fee or purchase takes to earn back at today's prices: the quickest check of whether an offer is worth it. */
function payback(cost: number, est: number): string {
  if (cost <= 0) return ''; if (est <= 0) return loc('<span class="opay bad" title="Earns less than it costs to run at today\'s prices">loses money</span>');
  const y = cost / est; const txt = y < 1 ? loc`${Math.max(1, Math.round(y * 12))} mo` : loc`${y < 10 ? y.toFixed(1) : Math.round(y)} yr`;
  return loc`<span class="opay${y > 4 ? ' bad' : y > 2 ? ' warn' : ' good'}" title="Time for the fee to earn itself back at today's prices${y > 4 ? loc(': a weak deal') : ''}">back in ${txt}</span>`;
}
/** One purchasable thing as a compact card: name and yearly result, one line of terms, one line of what is here, and the button. */
function offerCard(o: { ico: string; name: string; tip?: string; mw: string; est: number; lead: string; sub: string; act: string; verb: string; cost: number; why: string; risk: string }): string {
  return loc`<div class="offer c">${icon(o.ico, 'aico')}<div class="ob"><div class="ot"><b title="${esc(o.tip ?? '')}">${o.name}</b><span class="est ${o.est < 0 ? 'neg' : 'pos'}" title="Expected result per year at today's prices">${Math.abs(o.est) < 500 ? loc('±0 kkr') : `${o.est < 0 ? '−' : '+'}${money(Math.abs(o.est))}`}/yr</span></div>
    <div class="os"><span title="Size, and how long until it earns">${o.mw} · ${o.lead}</span>${payback(o.cost, o.est)}</div>
    <div class="oa">${o.sub}</div></div>
    <button data-act="${o.act}" ${o.why ? 'disabled' : ''} ${o.risk}>${o.why ? o.why : `<b>${o.verb}</b><small>${o.verb === 'Visit' ? loc`fee ${money(o.cost)}` : money(o.cost)}</small>`}</button></div>`;
}
/** Offers the player can make to rivals' customers in this town. */
function poachBlock(s: Snapshot, townId: string): string {
  const p = s.player; const me = s.companies[0]; if (!p.manual || me.bankrupt) return '';
  const t = s.towns.find((x) => x.id === townId)!; let rows = '';
  for (const c of s.companies) {
    if (c.id === 'player' || !c.active) continue;
    for (const a of SITE_TYPES) {
      const n = t.holdings[c.id]?.[a] ?? 0; if (!n) continue;
      const A = ASSETS[a]; const cost = POACH.costShare * A.recruitCost * p.feeFactor;
      const why = p.recruitsLeft <= 0 ? loc('sales team busy') : me.cash - cost < -p.creditLimit ? loc('no credit') : '';
      rows += offerCard({ ico: a, name: short(A.label), tip: A.label, mw: loc`${A.mw} MW`, est: t.estimate[a], lead: loc`chance ${oddsBar(Math.min(0.95, POACH.successChance + salesOdds(s)))}`,
        sub: loc`<span><i class="dot" style="background:${css(COMPANY_COLORS[c.id] ?? 0x999999)}"></i>${n} with ${esc(c.name)}</span><span title="What a failed offer costs">fail −${money(cost * POACH.failLossShare)}</span>`,
        act: `poach:${townId}:${a}:${c.id}`, verb: loc('Offer'), cost, why, risk: riskAttr(s, why, cost, POACH.switchMonths) });
    }
  }
  return rows;
}
/** One row under the offers: the rivals' customers here, opening the offers dialog. */
function townActions(s: Snapshot, townId: string): string {
  if (!s.player.manual || s.companies[0].bankrupt) return '';
  const t = s.towns.find((x) => x.id === townId)!; let n = 0;
  for (const c of s.companies) if (c.id !== 'player' && c.active) for (const a of SITE_TYPES) n += t.holdings[c.id]?.[a] ?? 0;
  return n ? loc`<div class="tacts"><button class="rowlink" data-act="dlg:poach:${townId}" title="Make offers to rivals' customers here">${icon('handshake')}<span>${n} ${n === 1 ? 'customer' : 'customers'} here with rivals</span><b>Make an offer ›</b></button></div>` : '';
}
let dlg: { kind: 'poach' | 'marketing'; town: string } | undefined;
function renderTownDialog(): void {
  let el = document.getElementById('towndlg'); if (!el) { el = document.createElement('div'); el.id = 'towndlg'; el.className = 'modal'; document.body.appendChild(el);
    el.addEventListener('pointerdown', (e) => { if (e.target === el || (e.target as HTMLElement).closest('[data-close]')) { dlg = undefined; renderTownDialog(); return; } onActRef?.(e); });
    window.addEventListener('keydown', (e) => { if (e.key === 'Escape' && dlg) { dlg = undefined; renderTownDialog(); } }); }
  el.classList.toggle('open', !!dlg && !!snap); if (!dlg || !snap) return;
  const name = TOWNS.find((t) => t.id === dlg!.town)!.name; const top = el.querySelector('.sheet')?.scrollTop ?? 0;
  const body = dlg.kind === 'marketing' ? marketingSheet(snap, dlg.town) : loc`<h2>${icon('handshake')}Win customers from rivals, ${esc(name)}</h2><p class="lede">An offer costs part of a signing fee and may fail. A won customer switches to you after the notice period and keeps earning where it is.</p>${poachBlock(snap, dlg.town) || loc('<div class="note">No rival customers here any more.</div>')}`;
  el.dataset.kind = dlg.kind; el.innerHTML = loc`<div class="sheet side"><button class="x" data-close aria-label="Close">${icon('x')}</button>${body}</div>`;
  el.querySelector('.sheet')!.scrollTop = top;
}
let onActRef: ((e: PointerEvent) => void) | undefined;
function riskAttr(s: Snapshot, why: string, cost: number, months: number): string {
  const r = why ? '' : orderRisk(s, cost, months);
  return r ? `class="risky" data-risk="${esc(r)}" title="${esc(r)}"` : '';
}
/** Small squares for the sites of one type in a town: yours, yours in qualification, taken by rivals, and free. */
function siteDots(mine: number, pend: number, free: number, total: number, cool = 0): string {
  const taken = Math.max(0, total - mine - pend - free); const ready = Math.max(0, free - cool); const cap = 24; const k = total > cap ? cap / total : 1;
  const run = (n: number, cls: string) => `<i class="${cls}"></i>`.repeat(Math.max(0, Math.round(n * k)));
  return loc`<span class="sites" title="${mine} yours${pend ? loc`, ${pend} in qualification` : ''}, ${taken} with rivals, ${ready} ready to see you${cool ? loc`, ${cool} not ready yet` : ''} of ${total}">${run(mine, 'me')}${run(pend, 'pd')}${run(taken, 'rv')}${run(ready, 'fr')}${run(cool, 'cl')}</span>`;
}
/** The town pane for a company run by hand: what the town holds, at a glance. Every action happens inside the town view;
 * a row only opens the town at that kind of customer. */
function townSummary(s: Snapshot, townId: string): string {
  const t = s.towns.find((x) => x.id === townId)!; const spec = TOWNS.find((x) => x.id === townId)!; const mine = t.holdings.player;
  const mk = s.player.marketing?.[townId]; const visits = Math.max(0, s.player.recruitsLeft) + (mk?.doors ?? 0);
  const back = t.prospects.filter((p) => !p.owner && p.last === 'later' && !p.block).length;
  const row = (a: (typeof SITE_TYPES)[number]) => {
    const A = ASSETS[a]; const free = t.freeSites[a]; const total = spec.sites[a]; const pend = t.pendingMine[a];
    if (!total) return '';
    if (s.year < A.firstYear) return loc`<div class="trow2 off">${icon(a, 'aico')}<b>${short(A.label)}</b><span>from ${A.firstYear}</span></div>`;
    // Free customers who turned you down or asked you to come back later are not ready to see you yet: shown apart, so a trip into town is not wasted.
    const waiting = t.prospects.filter((p) => p.asset === a && !p.owner && p.coolUntil); const cool = Math.min(free, waiting.length); const ready = free - cool;
    const next = cool ? Math.min(...waiting.map((p) => p.coolUntil!)) : 0;
    const note = ready ? loc`${ready} ready${cool ? loc` · ${cool} later` : ''}` : cool ? loc`none ready until ${readyLabel(next)}` : loc('none free');
    return `<button class="trow2${!ready && cool ? ' cool' : ''}" data-act="visit:${townId}:${a}" title="${esc(!ready && cool ? loc`Every free ${inText(short(A.label))} here has said no or asked you to wait. The first will see you again in ${readyLabel(next)}.` : loc`Open the town at a ${inText(short(A.label))}`)}">${icon(a, 'aico')}<span class="tn"><b>${short(A.label)}</b>${siteDots(mine[a], pend, free, total, cool)}</span>
      <span class="tv"><b class="${!ready ? '' : t.estimate[a] < 0 ? 'neg' : 'pos'}">${ready ? loc`${t.estimate[a] < 0 ? '−' : '+'}${money(Math.abs(t.estimate[a]))}/yr` : '–'}</b><small>${note}${mine[a] + pend ? loc` · ${mine[a] + pend} yours` : ''}</small></span></button>`;
  };
  const B = ASSETS.battery; const used = t.plots.reduce((n, p) => n + p.mine, 0) * MODULE_MW; const room = t.plots.reduce((n, p) => n + p.cap, 0) * MODULE_MW;
  const battery = s.year < B.firstYear ? loc`<div class="trow2 off">${icon('battery', 'aico')}<b>Battery plots</b><span>from ${B.firstYear}</span></div>`
    : loc`<button class="trow2" data-act="enter:${townId}:plot:${Math.max(0, t.plots.findIndex((x) => !x.block))}" title="Open the town at its battery plots">${icon('battery', 'aico')}<span class="tn"><b>Battery plots</b><small>${+used.toFixed(2)} of ${room} MW yours${coming(s, townId, 'battery')}</small></span>
      <span class="tv"><b class="${t.estimate.battery < 0 ? 'neg' : 'pos'}">${t.estimate.battery < 0 ? '−' : '+'}${money(Math.abs(t.estimate.battery * MODULES_PER_MW))}/yr</b><small>per MW</small></span></button>`;
  const chips = marketingChips(s, townId);
  const people = loc`<div class="tsum"><span>${icon('team')}Visits left <b class="${visits ? '' : 'neg'}">${visits}</b></span>${back ? loc`<span class="mk">${back} asked you back</span>` : ''}<span>Goodwill <b>${Math.round((mk?.goodwill ?? t.goodwill) * 100)}%</b></span>${chips.length ? `<span class="pos">${esc(chips.join(' · '))}</span>` : ''}</div>`;
  return loc`<button class="enterbig" data-act="enter:${townId}">${icon('town')}<span><b>Walk into ${esc(spec.name)}</b><small>Meet customers, pick battery plots, see the town hall and the grid company</small></span></button>
    ${people}<h3>Customers and plots</h3><div class="trows">${SITE_TYPES.map(row).join('')}${battery}</div>`;
}
/** Sites of one type on their way in a town, in a few words; the progress bars are in Assets. */
function coming(s: Snapshot, town: string, asset: string): string {
  const q = pipeFor(s, town, asset); if (!q.length) return ''; const n = q.reduce((m, x) => m + x.count, 0); const out = q.filter((x) => x.repair).reduce((m, x) => m + x.count, 0);
  const k = (c: number) => (asset === 'battery' ? mwOf(c) : String(c));
  return ` · <span class="cm" title="${q.map((x) => `${k(x.count)} ${x.repair ? loc('out of service, back') : loc('operational')} ${readyLabel(x.readyHour)}`).join('; ')}">${out === n ? loc`${k(n)} under repair` : loc`${k(n)} on the way`}</span>`;
}
const fastYear = (s: Snapshot): number => s.reforms.find((r) => r.id === 'fast')?.expectedYear ?? s.year;
function renderPanel(s: Snapshot): void {
  if (s.role === 'dso') { dso.panels(s, map.selected); paintPaneTab(); return; }
  delete $('panel').dataset.h; delete $('townpanel').dataset.h;
  const sel = map.selected && s.towns.find((t) => t.id === map.selected);
  { const c = $('panel'); const ctop = c.scrollTop; c.innerHTML = companyBlock(s); c.scrollTop = ctop; }
  const el = $('townpanel'); const top = el.scrollTop; const key = sel ? sel.id : '';
  $('map').classList.toggle('town-open', !!sel);
  paintPaneTab();
  if (!sel) { panelKey = ''; return; }
  const spec = TOWNS.find((t) => t.id === sel.id)!; const hub = HUBS.find((h) => h.id === spec.hub)!; const load = sel.demandMw / sel.limitMw;
  const peak = Math.min(1.25, sel.stress); const lv = gvLevel(sel.gridValue);
  const status = sel.activeNow ? loc('<i class="hot">flexibility called now</i>') : sel.marketOpen ? loc`<i class="mk" title="Local flexibility market open this winter">local market · ${sel.needMw.toFixed(1)} MW</i>` : sel.localAnnounced ? loc`<i class="mk" title="Local tender on 1 November">tender 1 Nov · ${sel.needMw.toFixed(1)} MW</i>` : ''
  const cond = sel.conditionalOffered ? loc`<i class="mk" title="The grid company offers conditional agreements here. Assign a group to one in Markets.">conditional${sel.conditionalMw > 0.05 ? loc` · ${sel.conditionalMw.toFixed(1)} MW` : ''}</i>` : '';
  const free = SITE_TYPES.map((a) => loc`<tr><td>${short(ASSETS[a].label)}</td><td>${sel.freeSites[a]} of ${spec.sites[a]}</td><td>${(sel.freeSites[a] * ASSETS[a].mw).toFixed(1)}</td></tr>`).join('');
  el.innerHTML = loc`<div class="phead tp"><h2>${icon('town')}${esc(spec.name)}</h2>${(() => { const o = townOrder(s); const at = o.indexOf(sel.id); const pv = o[(at - 1 + o.length) % o.length], nx = o[(at + 1) % o.length]; const nm = (id: string) => esc(TOWNS.find((x) => x.id === id)!.name);
      return loc`<button class="x tstep" data-step="${pv}" title="Previous town: ${nm(pv)}">${chev('M7 2L2 8l5 6')}</button><button class="x tstep" data-step="${nx}" title="Next town: ${nm(nx)}">${chev('M3 2l5 6-5 6')}</button>`; })()}<button class="x" data-act="home" title="Close (Esc)" aria-label="Close">${icon('x')}</button><span class="chips"><i title="Fed from ${esc(hub.name)}">Zone ${spec.zone}</i>${status}${cond}</span></div>
    <div class="card"><div class="ctitle"><span>${icon('lensLoading')}Transformer</span><b class="${load > 1 ? 'neg' : ''}">${speed === 0 ? loc`${sel.demandMw.toFixed(0)} of ${sel.limitMw.toFixed(0)} MW now` : loc`${sel.limitMw.toFixed(0)} MW limit`}</b></div>
      <div class="gauge" title="Highest loading last year, against the transformer limit"><i class="${peak > 1 ? 'over' : peak > 0.85 ? 'warn' : ''}" style="width:${(peak / 1.25 * 100).toFixed(0)}%"></i><u></u></div>
      <div class="fine tline"><span>Peak last year ${(sel.stress * 100).toFixed(0)}%${sel.reinforceYear ? loc` · <span class="warnc">new transformer ${sel.reinforceYear}</span>` : ''}</span><span class="gvi" title="Cutting peaks pays more where the transformer is strained, so the same customer earns more here than in a town with spare capacity.">Grid value ${pips(lv)}<b class="gv${lv}">${gvWord(sel.gridValue)}</b></span></div>
      ${sel.goodwill > 0 ? loc`<div class="meter-row" title="Goodwill with the grid company lifts your peak-shaving income here"><span>Goodwill</span><span class="meter good"><i style="width:${Math.round(sel.goodwill * 100)}%"></i></span><b class="pos">+${Math.round(sel.goodwill * 25)}%</b></div>` : ''}</div>
    ${s.player.manual ? townSummary(s, sel.id) : loc`<h3>Unsigned flexible customers</h3><table><tr><th>Type</th><th>Free</th><th>MW</th></tr>${free}</table>`}
    ${townActions(s, sel.id)}`;
  el.scrollTop = key === panelKey ? top : 0; panelKey = key;
}
let panelKey = '';

worker.onmessage = (e: MessageEvent<Snapshot | SaveMessage>) => {
  if ('save' in e.data) { const m = e.data; if (afterSave) setTimeout(afterSave, 0); if (m.error) { toast(loc`The saved game could not be loaded: ${m.error}`, true, 8000); clearSave(m.role ?? 'fsp'); intro(); } else if (m.save) storeSave(m.save); else clearSave(m.role ?? 'fsp'); return; }
  snap = e.data; document.body.classList.toggle('role-dso', snap.role === 'dso');
  if (snap.role === 'dso') {
    if (snap.autoPaused) { sound.play('alert'); resumeSpeed = snap.grid!.cards.length && !dsoStop(snap) ? speed || resumeSpeed : 0; speed = 0; paintButtons(); }
    // The clock runs on at its old speed once the last card is answered.
    else if (resumeSpeed && snap.dsoResult?.ok && !snap.grid!.cards.length) { speed = resumeSpeed; resumeSpeed = 0; send({ type: 'speed', hoursPerSecond: speed }); paintButtons(); }
    map.setSnapshot(snap); renderTop(snap); addEvents(snap); renderHud(snap);
    const now = performance.now(); if (snap.autoPaused || snap.dsoResult || now - lastPanel > 250) { lastPanel = now; renderPanel(snap); towns.update(snap, map.selected); townView.update(snap); damBadge.update(snap); }
    dso.update(snap); scores.record(snap); summary.update(snap); report.update(snap); advisor.update(snap); tutorial.update(snap); return;
  }
  { const b = snap.companies[0].bankrupt; if (b && !wasBankrupt && snap.player.manual) postMortem(snap); wasBankrupt = b; }
  { const k = snap.year * 12 + snap.month; if (hist[hist.length - 1]?.k !== k) hist.push({ k, cash: snap.companies[0].cash }); }
  let force = false;
  // A pause is when the player reads the panel, so it is always redrawn from this last snapshot.
  if (snap.autoPaused) force = true;
  if (snap.autoPaused) { sound.play('alert'); resumeSpeed = speed || resumeSpeed; speed = 0; paintButtons(); const i = snap.player.incidents[snap.player.incidents.length - 1] ?? snap.player.negotiations[snap.player.negotiations.length - 1]; if (i?.town) { map.selected = i.town; map.focus(i.town, paneW()); force = true; } }
  map.setSnapshot(snap); floaters.update(snap); renderTop(snap); addEvents(snap); announce(snap); lastStaff = snap.player.staff; renderHud(snap);
  const now = performance.now(); if (force || snap.result || now - lastPanel > 250) { lastPanel = now; renderPanel(snap); towns.update(snap, map.selected); townView.update(snap); rivals.update(snap); policy.update(snap); team.update(snap); dam.update(snap); damBadge.update(snap); goals.update(snap); if (financeOpen) renderFinance(); if (portfolioOpen) renderPortfolio(); if (dlg) renderTownDialog(); }
  scores.record(snap); markets.update(snap); research.update(snap); renderAlerts(snap); summary.update(snap); report.update(snap); advisor.update(snap); tutorial.update(snap);
};
document.documentElement.lang = LANG;
buildChrome();
const pickTown = (id?: string): void => { map.selected = id; if (id) { if (paneHidden) setPane(false); map.focus(id, paneW()); } if (snap) { renderPanel(snap); towns.update(snap, id); } };
const dso = createDsoUi({ research, send, select: (id) => { pickTown(id); if (id && townView.isOpen()) townView.open(id); }, walk: (id) => { map.selected = id; townView.open(id); }, repaint: () => { if (snap) townView.update(snap); }, restart: () => $('restart').click(), toast, running: () => speed > 0 });
{ const fsp = towns.update.bind(towns); towns.update = (s, sel) => { if (s.role === 'dso') dso.townList(s, sel); else fsp(s, sel); }; }
const townView = createTownView({ onAct: (e) => onActRef?.(e), dso: { ...dso.town, order: dso.order, click: dso.click }, onOpen: () => dso.deck(document.getElementById('townview')!), onClose: () => { dso.deck($('map')); if (snap) { renderPanel(snap); towns.update(snap, map.selected); } }, onTown: (id) => { map.selected = id; } });
/** Towns can be walked into in a game you run by hand: as either company. */
const canWalk = (): boolean => !!snap && (snap.role === 'dso' ? !snap.grid?.bankrupt : snap.player.manual);
createGoHere($('map'), map, () => (map.selected && canWalk() && !townView.isOpen() ? map.selected : undefined), (id) => townView.open(id));
window.addEventListener('keydown', (e) => { if (e.key === 'Enter' && map.selected && !townView.isOpen() && canWalk() && !(e.target as HTMLElement).closest('input, textarea, button, select') && !document.querySelector('#intro, .modal.open')) townView.open(map.selected); });
const tutorial = createTutorial({
  town: (id) => { if (paneHidden) setPane(false); map.selected = id; map.focus(id, paneW()); if (snap) { renderPanel(snap); towns.update(snap, id); } },
  enter: (id) => { map.selected = id; townView.open(id); },
  townOpen: () => (townView.isOpen() ? townView.town() : null),
  markets: () => { if (snap) { markets.open(); markets.update(snap); } },
  selected: () => map.selected, force: () => dso.show('force'),
});
const advisor = createAdvisor($('map'), {
  quiet: () => tutorial.active(),
  town: (id) => { if (paneHidden) setPane(false); map.selected = id; map.focus(id, paneW()); if (snap) { renderPanel(snap); towns.update(snap, id); } },
  open: (w) => { if (!snap) return; if (snap.role === 'dso') { dso.show(w); return; } if (w === 'markets') { markets.open(); markets.update(snap); } else if (w === 'research') { research.open(); research.update(snap); } else if (w === 'team') { team.open(); team.update(snap); } else { financeOpen = true; renderFinance(); } },
});
if (import.meta.env.DEV) (window as unknown as { dev: (fn: string) => void }).dev = (fn) => send({ type: 'dev', fn });
if (import.meta.env.DEV) (window as unknown as { townView: typeof townView }).townView = townView;
map.onSelect = () => { if (map.selected) map.focus(map.selected, TOWN_PANEL_W); if (snap) { renderPanel(snap); towns.update(snap, map.selected); } };
const NAME_IDEAS = ['Nordflex', 'Älvkraft Flex', 'Fjällflex', `${TOWNS[3].name} Effekt`, 'Lagom Megawatt', 'Norrsken Flex', 'Tallkraft', `${TOWNS[2].name} Energi`];
let mapReady = false;
/** Who runs the company in the run being started (from the title card). */
let founder: Founder | undefined;
/** What a difficulty changes, as four small plaques: green where it is kinder than the game as designed, red where it is harsher. */
function terms(d: Difficulty, dsoRole = false): string {
  const e = DIFFICULTY[d]; const base = DIFFICULTY.medium;
  const pct = (m: number) => (m === 1 ? loc('Standard') : show(`${m > 1 ? '+' : '−'}${Math.round(Math.abs(m - 1) * 100)}%`));
  const tone = (better: boolean, same: boolean) => (same ? '' : better ? ' up' : ' down');
  const credit = e.credit === 0 ? loc('Standard') : `${e.credit > 0 ? '+' : '−'}${money(Math.abs(e.credit))}`;
  const cell = (k: string, v: string, t: string, tip = '') => `<div class="term${t}"${tip ? ` title="${tip}"` : ''}><small>${k}</small><b>${v}</b></div>`;
  if (dsoRole) {
    const l = LEVELS[d]; const m = LEVELS.medium; const share = (x: number) => show(`${Number((x * 100).toFixed(1))}%`);
    return cell(loc('Loan'), share(l.startDebt), tone(l.startDebt < m.startDebt, l.startDebt === m.startDebt), loc`What the company owes at the start, as a share of the grid's value. The lenders allow ${share(GRID.debtLimitShare)}.`)
      + cell(loc('Return'), share(WACC[START_YEAR] + l.wacc), tone(l.wacc > 0, l.wacc === 0), loc("What the regulator lets you earn on the grid's value in the first four years."))
      + cell(loc('Fines'), pct(l.queue), tone(l.queue < 1, l.queue === 1), loc('What each waiting megawatt costs you in December.')) + cell(loc('Repairs'), pct(l.events), tone(l.events < 1, l.events === 1), loc('The price of storms, breakdowns and extra crews.'));
  }
  return cell(loc('Cash'), money(e.cash), tone(e.cash > base.cash, e.cash === base.cash)) + cell(loc('Credit'), credit, tone(e.credit > 0, e.credit === 0))
    + cell(loc('Wages'), pct(e.wages), tone(e.wages < 1, e.wages === 1)) + cell(loc('Income'), pct(e.income), tone(e.income > 1, e.income === 1));
}
/** Title card: shown while the map is painted and before every new run. The player names the company, and time stands still until Start. */
function intro(): void {
  clearTimeout(toastTimer); clearInterval(toastPlacer); $('toast').className = ''; document.body.classList.remove('toast-wide');
  document.getElementById('intro')?.remove();
  const el = document.createElement('div'); el.id = 'intro'; const again = !!snap && mapReady && started;
  const about = (d: Difficulty, dsoRole: boolean) => `${DIFFICULTY[d].label}: ${dsoRole ? LEVELS[d].about : DIFFICULTY[d].about}`;
  const step = (ic: string, h: string, p: string) => `<div class="istep" title="${h}: ${p}"><span class="medal sm">${icon(ic)}</span><b>${h}</b></div>`;
  const idea = NAME_IDEAS[Math.floor(Math.random() * NAME_IDEAS.length)];
  const fp = founderPicker();
  let pick: Role = lastRole();
  // Each company has its own save. The one being played right now is not offered: "Back to the current game" leads there.
  const saves = { fsp: storedSave('fsp'), dso: storedSave('dso') }; if (again) saves[role] = undefined;
  let saved = saves[pick];
  const roleBtn = (r: Role, ic: string, h: string, p: string) => `<button type="button" role="radio" data-role="${r}" class="rolep"><span class="medal">${icon(ic)}</span><span><b>${h}</b><small>${p}</small></span>${again && r === role ? loc('<em>Playing now</em>') : saves[r] ? loc('<em>Saved game</em>') : ''}</button>`;
  const roles = loc`<div class="roles" role="radiogroup" aria-label="Who you run">${roleBtn('fsp', 'bolt', loc('A flexibility company'), loc`Start small, sign customers whose demand can bend, and sell that where the grid needs it most.`)}${roleBtn('dso', 'lensLoading', loc('A grid company'), loc`Take over the wires under all ten towns, connect everyone who asks, and keep the lights on.`)}</div>`;
  // One frame for both companies: the choice and the way in span the card, the game's settings stand left and you right.
  el.innerHTML = loc`<div class="sheet"><div class="ihead"><small>An electricity tycoon, ${START_YEAR} to ${END_YEAR}</small><h1>Fjällmark</h1><div class="langs" role="radiogroup" aria-label="Language">${LANGS.map(([l, name]) => `<button type="button" role="radio" data-lang="${l}" lang="${l}" aria-checked="${l === LANG}" class="medal${l === LANG ? ' on' : ''}" title="${name}" aria-label="${name}">${l.toUpperCase()}</button>`).join('')}</div></div>
    ${roles}
    <div class="isteps p-fsp">${step('town', loc('Find strained towns'), loc('Towns with a high grid value pay more for the same customer.'))}${step('markets', loc('Place your megawatts'), loc('Reserves, tariffs and local markets pay differently, and the rules change over the years.'))}${step('coin', loc('Stay solvent'), loc('Customers take months to qualify and batteries are bought on credit. The only way to lose is bankruptcy.'))}</div>
    <div class="isteps p-dso">${step('bolt', loc('Connect the region'), loc('Every January new load is connected up to what your transformers allow. The rest waits in the queue.'))}${step('lensLoading', loc('Build or buy flexibility'), loc('A new transformer takes years and much money. Flexible agreements help from the start, and local markets open around 2019.'))}${step('gavel', loc('Live within the cap'), loc('The regulator caps what you may bill, and ranks you against five other grid companies on value created, bills, outages and the queue. Three months with more debt than the lenders allow, and you are bankrupt.'))}</div>
    <div class="icols"><div class="ileft">
    <div class="level" role="radiogroup" aria-label="Difficulty"><span class="cap">Difficulty</span><div class="medals">${DIFFICULTIES.map((d) => `<button type="button" role="radio" data-level="${d}" aria-checked="${d === difficulty}" class="pickm${d === difficulty ? ' on' : ''}" title="${about(d, pick === 'dso')}"><span class="medal">${medalSvg(MEDAL_ICONS[d])}</span><b>${DIFFICULTY[d].label}</b></button>`).join('')}</div>
      <div class="terms" id="intro-terms">${terms(difficulty, pick === 'dso')}</div></div>
    <div class="mapsel" role="radiogroup" aria-label="Map"><span class="cap">Map</span><div class="mrow"><div class="mpick"><button type="button" role="radio" data-map="std" aria-checked="${!MAP_SEED}" class="pickm${MAP_SEED ? '' : ' on'}"><span class="medal">${medalSvg(MEDAL_ICONS.std)}</span><b>Fjällmark</b></button><button type="button" role="radio" data-map="rnd" aria-checked="${!!MAP_SEED}" class="pickm${MAP_SEED ? ' on' : ''}"><span class="medal">${medalSvg(MEDAL_ICONS.rnd)}</span><b>Random</b></button></div>
      <div class="mthumb"><canvas id="intro-thumb" aria-label="The map"></canvas><em id="intro-map">${MAP_SEED ? loc`Map no. ${MAP_SEED} · <button type="button" class="link" id="intro-reroll">draw another</button>` : loc('The same country every time')}</em></div></div></div>
    </div><div class="iright">
    <label class="name"><span class="cap">Name your company</span><input id="intro-name" maxlength="24" autocomplete="off" spellcheck="false" placeholder="${esc(idea)}" value="${esc(lastName())}"></label>
    ${fp.html}
    </div></div>
    <div class="ifoot">${mapReady ? '' : loc('<div class="loadbar" id="intro-load" role="status"><div class="bar"><i></i></div><span>Painting the map…</span></div>')}
    <div class="igo"><button id="intro-continue" class="continue"></button><button id="intro-go"></button></div>${again ? loc('<button class="link" id="intro-cancel">Back to the current game</button>') : ''}</div></div>`;
  document.body.appendChild(el); fp.mount(el); paintMapThumb(el.querySelector<HTMLCanvasElement>('#intro-thumb')!);
  const input = el.querySelector<HTMLInputElement>('#intro-name')!;
  let replaceArmed = false;
  const go = (): void => {
    // A saved game is only replaced on a second press.
    const loses = saved?.meta.name ?? (again && pick === role ? companyName : '');
    if (loses && !replaceArmed) { replaceArmed = true; const b = el.querySelector<HTMLButtonElement>('#intro-go')!; b.classList.add('risk'); b.textContent = loc`Replace ${loses}? Press again`; return; }
    if (!mapReady) { startWhenReady = true; (el.querySelector('#intro-go') as HTMLButtonElement).textContent = loc('Starting when the map is ready…'); return; } const typed = input.value.trim().replace(/\s+/g, ' ').slice(0, 24); companyName = typed || idea; if (typed) rememberName(typed); difficulty = level; rememberDifficulty(level); founder = fp.value(); const wasRole = role; role = pick; if (role === 'dso' && !typed) companyName = 'Fjällmark Elnät';
    // The run being left is saved where its company's save lives, before the new one takes the clock.
    if (again && role !== wasRole) send({ type: 'save' });
    clearSave(role); rememberRole(role); useRun(role); rememberMap();
    el.remove(); started = true; townView.close(); report.clearArchive(); if (role === 'fsp') markets.clearTricks(); advisor.clear(); tutorial.clear(); seed = 1 + Math.floor(Math.random() * 9999); speed = 0; resumeSpeed = 0; $('postmortem').className = ''; start(); paintButtons();
    toast(role === 'dso' ? loc`${companyName} owns the grid. Paused: pick a town, then press space or 2 to 5 to let time run.` : loc`${companyName} is in business. Paused: pick a town, then press space or 2 to 5 to let time run.`, false, 7000);
  };
  let level: Difficulty = carried.level && carried.level in DIFFICULTY ? (carried.level as Difficulty) : difficulty;
  el.querySelectorAll<HTMLButtonElement>('[data-level]').forEach((b) => b.addEventListener('click', () => { level = b.dataset.level as Difficulty; el.querySelectorAll<HTMLButtonElement>('[data-level]').forEach((o) => { o.classList.toggle('on', o === b); o.setAttribute('aria-checked', String(o === b)); }); el.querySelector('#intro-terms')!.innerHTML = terms(level, pick === 'dso'); }));
  el.querySelector('#intro-go')!.addEventListener('click', go);
  const paintRole = (): void => {
    saved = saves[pick]; el.querySelector('.sheet')!.classList.toggle('returning', !!saved);
    const c = el.querySelector<HTMLButtonElement>('#intro-continue')!; c.hidden = !saved; el.querySelector('#intro-go')!.classList.toggle('second', !!saved); el.querySelector('#intro-go')!.classList.remove('risk');
    if (saved) { const m = saved.meta; const tip = loc`Saved ${savedAgo(saved.at)}`; if (c.dataset.tip) c.dataset.tip = tip; else c.title = tip; c.innerHTML = loc`<b>Continue ${esc(m.name)}</b><span>${esc(m.date)} · ${m.role === 'dso' ? loc`${Math.round(-m.cash / 1e6).toLocaleString(LOCALE)} Mkr in debt` : loc`${money(m.cash)} in the bank`} · ${DIFFICULTY[m.difficulty]?.label ?? loc('Medium')}</span>`; }
    el.querySelector('.sheet')!.classList.toggle('dso', pick === 'dso');
    el.querySelectorAll<HTMLButtonElement>('[data-role]').forEach((b) => { b.classList.toggle('on', b.dataset.role === pick); b.setAttribute('aria-checked', String(b.dataset.role === pick)); });
    el.querySelector('#intro-terms')!.innerHTML = terms(level, pick === 'dso');
    el.querySelectorAll<HTMLButtonElement>('[data-level]').forEach((b) => { const t = about(b.dataset.level as Difficulty, pick === 'dso'); if (b.dataset.tip) b.dataset.tip = t; else b.title = t; });
    input.placeholder = pick === 'dso' ? 'Fjällmark Elnät' : idea;
    const b = el.querySelector<HTMLButtonElement>('#intro-go')!; if (!replaceArmed && !startWhenReady) b.textContent = saved ? loc('Start a new game') : pick === 'dso' ? loc('Take over the grid') : loc('Start the company');
  };
  el.querySelectorAll<HTMLButtonElement>('[data-role]').forEach((b) => b.addEventListener('click', () => { pick = b.dataset.role as Role; if (!again) rememberRole(pick); replaceArmed = false; paintRole(); }));
  paintRole();
  // A page holds one map: another map reloads the page, after saving the run in progress.
  const toMap = (n: number, extra: Carry = {}): void => { rememberRole(pick); el.querySelectorAll<HTMLButtonElement>('button').forEach((b) => (b.disabled = true)); const em = el.querySelector('#intro-map'); if (em) em.textContent = n ? loc('Drawing a new map…') : loc('Unrolling the map of Fjällmark…'); reloadTo(n, { name: input.value, level, ...extra }); };
  el.querySelectorAll<HTMLButtonElement>('[data-map]').forEach((b) => b.addEventListener('click', () => { const rnd = b.dataset.map === 'rnd'; if (rnd === !!MAP_SEED) return; toMap(rnd ? randomMapNumber() : 0); }));
  el.querySelector('#intro-reroll')?.addEventListener('click', () => toMap(randomMapNumber()));
  el.querySelectorAll<HTMLButtonElement>('[data-lang]').forEach((b) => b.addEventListener('click', () => { const l = b.dataset.lang as Lang; if (l === LANG) return; rememberRole(pick); el.querySelectorAll<HTMLButtonElement>('button').forEach((x) => (x.disabled = true)); toLanguage(l, { name: input.value, level }); }));
  if (level !== difficulty) el.querySelector<HTMLButtonElement>(`[data-level="${level}"]`)?.click();
  const resume = (): void => {
    if (!saved) return; rememberRole(pick);
    // Leaving a run for the other company's: the page starts afresh, after saving the run in progress.
    if (again || (saved.meta.mapSeed ?? 0) !== MAP_SEED) { toMap(saved.meta.mapSeed ?? 0, { resume: true }); return; }
    if (!mapReady) { startWhenReady = true; introGo = resume; (el.querySelector('#intro-continue b') as HTMLElement).textContent = loc('Continuing when the map is ready…'); return; }
    role = pick; useRun(role); report.reload(); advisor.reload(); tutorial.reload(); companyName = saved.meta.name; difficulty = saved.meta.difficulty; rememberMap(); el.remove(); started = true; townView.close(); speed = 0; resumeSpeed = 0; $('postmortem').className = '';
    outcomeSeen = 0; alertsKey = ''; bell.clear(); hist = []; scores.reset(difficulty); map.selected = undefined;
    send({ type: 'load', data: saved.data }); send({ type: 'speed', hoursPerSecond: 0 }); paintButtons();
    toast(loc`Welcome back to ${companyName}. Paused: press space or 2 to 5 to let time run.`, false, 6000);
  };
  el.querySelector('#intro-continue')?.addEventListener('click', resume);
  input.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') go(); });
  el.querySelector('#intro-cancel')?.addEventListener('click', () => el.remove());
  // What a map change carried over applies to the first title card only.
  const carry = { ...carried }; carried.name = undefined; carried.level = undefined; carried.resume = false;
  if (carry.name !== undefined) input.value = carry.name;
  introGo = go; if (carry.resume && saved) { resume(); return; }
  if (saved) el.querySelector<HTMLButtonElement>('#intro-continue')!.focus(); else input.focus();
}
/** Runs once the worker has answered a save request (a map change waits for it). */
let afterSave: (() => void) | undefined;
function reloadTo(n: number, carry: Carry, last: () => void = () => {}): void {
  if (!started || !snap?.player.manual) { last(); switchMap(n, carry); return; }
  let done = false; const go = () => { if (!done) { done = true; last(); switchMap(n, carry); } };
  afterSave = go; send({ type: 'save' }); setTimeout(go, 1500);
}
/** The other language: the page starts afresh in it, on the same map, and a run in progress goes on where it was. */
function toLanguage(l: Lang, carry: Carry): void { reloadTo(MAP_SEED, carry, () => rememberLanguage(l)); }
let startWhenReady = false; let introGo: () => void = () => {};
let started = false; let role: Role = 'fsp'; let companyName = ''; let difficulty: Difficulty = lastDifficulty();
speed = 0; intro();
// Let the loading text paint before the terrain is generated, which blocks for a moment.
/** The startup screen in index.html: a status line per real stage, and gone once the first picture of the world has arrived. */
const boot = { say(t: string): void { const e = document.getElementById('boot-status'); if (e) e.textContent = t; }, done(): void { const e = document.getElementById('boot'); if (!e) return; e.classList.add('done'); boot.say(loc('Ready')); setTimeout(() => e.remove(), 650); } };
// The title card is already up and usable; the map is painted behind it.
boot.done();
// The map's labels are drawn once onto the canvas, so its fonts must be in before they are.
const fontsIn = (): Promise<unknown> => (document.fonts ? Promise.race([Promise.all(['400 16px Fraunces', 'italic 400 16px Fraunces', '600 16px Fraunces', '400 14px Figtree', '600 14px Figtree'].map((f) => document.fonts.load(f))), new Promise((ok) => setTimeout(ok, 2500))]).catch(() => {}) : Promise.resolve());
fontsIn().then(() => map.init($('map'))).then(() => {
  $('loading')?.remove(); paintButtons(); mapReady = true; if (!startWhenReady) start();
  const l = document.getElementById('intro-load'); if (l) { l.classList.add('done'); setTimeout(() => l.remove(), 500); }
  if (startWhenReady) { startWhenReady = false; introGo(); }
});
