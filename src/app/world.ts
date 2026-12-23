// Two menus that used to crowd the side panel: the rivals (league table and takeovers) and policy (reforms, lobbying, the frequency reserve market).
import { loc, show } from '../i18n/i18n.ts';
import { END_YEAR, FAST_RESERVE_NEED_MW, FINANCE, ROLES, ROLE_IDS, START_YEAR, TAKEOVER, TEAM, TRAITS, PERKS, type Role, type Perk, type Founder } from '../sim/data.ts';
import { COMPANY_COLORS } from './mapview.ts';
import type { Snapshot, ToWorker } from './protocol.ts';
import { when, brings, css, esc, icon, memberTitle, money, mwOf, roleBadge, traitChip } from './ui.ts';
import { portrait } from './portrait.ts'; import { founderFace } from './founder.ts';
import { persona } from '../sim/rivals.ts';

export interface Sheet { open(): void; close(): void; toggle(): void; isOpen(): boolean; update(s: Snapshot): void }

/** A centred sheet that redraws while open and confirms costly buttons with a second press. */
export function sheet(id: string, render: (s: Snapshot, armed: string) => string, act: (key: string) => void, seen?: (s: Snapshot) => void): Sheet {
  const root = document.createElement('div'); root.id = id; root.className = 'modal'; document.body.appendChild(root);
  let isOpen = false; let armed = ''; let snap: Snapshot | undefined; let last = '';
  const paint = (): void => {
    root.classList.toggle('open', isOpen); if (!isOpen || !snap) return;
    const html = render(snap, armed); if (html === last) return; last = html;
    const top = root.querySelector('.sheet')?.scrollTop ?? 0; root.innerHTML = loc`<div class="sheet"><button class="x" data-close aria-label="Close">${icon('x')}</button>${html}</div>`; root.querySelector('.sheet')!.scrollTop = top;
  };
  root.addEventListener('pointerdown', (e) => {
    const t = e.target as HTMLElement;
    if (t === root || t.closest('[data-close]')) { api.close(); return; }
    const b = t.closest<HTMLButtonElement>('button[data-confirm]');
    if (b && !b.disabled) { const k = b.dataset.confirm!; if (armed === k) { armed = ''; act(k); } else armed = k; paint(); return; }
    const d = t.closest<HTMLButtonElement>('button[data-do]');
    if (d && !d.disabled) { armed = ''; act(d.dataset.do!); paint(); return; }
    if (armed) { armed = ''; paint(); }
  });
  window.addEventListener('keydown', (e) => { if (e.key === 'Escape' && isOpen) api.close(); });
  const api: Sheet = {
    open(): void { isOpen = true; last = ''; paint(); }, close(): void { isOpen = false; armed = ''; paint(); },
    toggle(): void { if (isOpen) api.close(); else api.open(); }, isOpen: () => isOpen,
    update(s: Snapshot): void { snap = s; seen?.(s); if (isOpen) paint(); },
  };
  return api;
}

/** Companies in league order: trading ones by value, then the ones that are gone. */
export const ranked = (s: Snapshot) => [...s.companies].filter((c) => c.active || c.bankrupt || c.acquiredBy).sort((a, b) => Number(b.active) - Number(a.active) || b.value - a.value);

/** A rival's chief executive: painted portrait and a parchment bubble with name, role, motto and the company's style. */
function ceoPiece(id: string): string {
  const p = persona(id); if (!p) return '';
  return `<div class="rceo" title="${esc(p.about)}">${portrait(p.ceo)}<div class="say"><div class="nm"><b>${esc(p.ceo)}</b><span>${esc(p.role)}</span></div><q>${esc(p.motto)}</q></div></div>`;
}
const FOUNDER_SAYS: Record<Perk, string> = { seller: loc('People sign with people. I make the visits myself.'), trader: loc('Buy the dip, sell the peak, sleep at night.'), frugal: loc('Every krona we keep is a krona we earn.'), engineer: loc('I know these substations. I helped build half of them.') };
/** Your own founder on your card, in the same speech bubble the rivals' chiefs get. */
function founderPiece(f: Founder): string {
  return loc`<div class="rceo" title="${esc(`${PERKS[f.perk].label}: ${PERKS[f.perk].about}`)}">${founderFace(f)}<div class="say"><div class="nm"><b>${esc(f.name)}</b><span>Founder · ${esc(PERKS[f.perk].label)}</span></div><q>${esc(FOUNDER_SAYS[f.perk])}</q></div></div>`;
}
function styleChips(id: string): string {
  const p = persona(id); if (!p) return '';
  return `<span class="rstyle">${p.style.map((t, i) => `<i class="${i ? '' : 'lead'}">${esc(t)}</i>`).join('')}</span>`;
}
/** The rival investors have put behind the chase: a red chip beside its headline. */
const chaseChip = (id: string): string => loc`<span class="rstyle"><i class="chase" title="Investors stand behind it: it bids for the big projects, buys rivals, and each March it courts your customers in the town that earns you most">Leads the chase</i>${persona(id) ? `<i class="lead">${esc(persona(id)!.style[0])}</i>` : ''}</span>`;
/** The big projects a company owns, as gold-rimmed tags. */
function projects(s: Snapshot, id: string): string {
  const own = s.ventures.filter((v) => v.owner === id); if (!own.length) return '';
  return `<div class="rproj">${own.map((v) => `<span title="${esc(loc`${v.ready ? loc('Earns') : loc('Will earn')} about ${money(v.yearly)} a year, worth ${money(v.value)}. ${v.swing}`)}">${icon('briefcase')}${esc(v.name)}</span>`).join('')}</div>`;
}
export function createRivals(send: (m: ToWorker) => void): Sheet {
  return sheet('rivals', (s, armed) => {
    const me = s.companies[0]; const canBuy = s.player.manual && !me.bankrupt && !s.ending; const list = ranked(s);
    const max = Math.max(1e6, ...list.filter((c) => c.active).map((c) => c.value));
    const cards = list.map((c, i) => {
      const gone = c.bankrupt || !!c.acquiredBy; const you = c.id === 'player'; const col = css(COMPANY_COLORS[c.id] ?? 0x999999);
      const poor = me.cash - c.takeoverPrice < -s.player.creditLimit; const isArmed = armed === c.id;
      const cashW = Math.max(0, c.cash) / max * 100; const assetW = Math.max(0, c.assetValue) / max * 100;
      const terms = loc`${c.cash < 0 ? loc`You pay its owners ${money(c.ownersPrice)} and take on its debt of ${money(-c.cash)}.` : loc`Its ${money(c.cash)} in cash comes with it.`}${c.orders && !c.sites && !c.batteries ? loc` It has nothing working yet, but ${c.orders} on order.` : ''} ${TAKEOVER.staffOffered} of its people offer to join you without a hiring fee.`;
      const take = canBuy && !you && c.active ? `<div class="take"><small>${c.distressed ? loc('Short of cash: for sale at asset value.') : loc('Healthy: owners want a premium.')}</small>
        <button data-confirm="${c.id}" class="${isArmed ? 'risk' : ''}" ${poor ? 'disabled' : ''} title="${esc(loc`You get its contracts, batteries and orders. ${terms} The amount is everything you pay, its debt included.`)}">${poor ? loc`Take over · ${money(c.takeoverPrice)} (no credit)` : isArmed ? loc`Confirm takeover · ${money(c.takeoverPrice)}` : loc`Take over · ${money(c.takeoverPrice)}`}</button></div>` : '';
      return `<div class="rival${gone ? ' gone' : ''}${you ? ' you' : ''}"><span class="rank">${gone ? '–' : i + 1}</span><div class="rbody">
        <div class="rhead"><b><i class="dot" style="background:${col}"></i>${esc(c.name)}${you ? loc(' <small>(you)</small>') : ''}</b>${gone || you ? '' : s.chase.leader === c.id ? chaseChip(c.id) : styleChips(c.id)}<span class="rval">${c.acquiredBy ? loc`bought by ${esc(c.acquiredBy)}` : c.bankrupt ? loc('bankrupt') : money(c.value)}</span></div>
        ${gone ? '' : you ? (s.player.founder ? founderPiece(s.player.founder) : '') : ceoPiece(c.id)}${gone ? '' : loc`<div class="vbar" title="Cash ${money(c.cash)} · contracts, batteries and orders ${money(c.assetValue)}"><i style="width:${cashW.toFixed(1)}%;background:${col}"></i><i class="as" style="width:${assetW.toFixed(1)}%;background:${col}"></i></div>
        <div class="rstats"><span><small>Cash</small><b class="${c.cash < 0 ? 'neg' : ''}">${money(c.cash)}</b></span><span><small>Portfolio</small><b>${c.mw.toFixed(1)} MW</b></span><span><small>Sites</small><b>${Math.round(c.sites)}</b></span><span><small>Batteries</small><b>${mwOf(c.batteries)}</b></span><span><small>Staff</small><b>${c.staff}</b></span><span><small>Income, 12 mo</small><b>${money(c.income12)}</b></span></div>${projects(s, c.id)}${take}`}</div></div>`;
    }).join('');
    return loc`<h2>${icon('rivals')}Rivals</h2><div class="note">Ranked on company value: cash (solid) plus what the contracts, batteries and projects would fetch (lighter).</div><div class="rgrid">${cards}</div>`;
  }, (target) => send({ type: 'act', action: { type: 'takeover', target } }));
}

export function createPolicy(send: (m: ToWorker) => void): Sheet {
  return sheet('policy', (s, armed) => {
    const p = s.player; const me = s.companies[0]; const canAct = p.manual && !me.bankrupt && !s.ending; const poor = me.cash - p.lobbyCost < -p.creditLimit;
    const span = END_YEAR + 1 - START_YEAR; const now = (s.hour / 8760) / span * 100; const at = (y: number) => ((y + 0.5 - START_YEAR) / span * 100).toFixed(1);
    const years = Array.from({ length: span }, (_, i) => START_YEAR + i);
    const reforms = s.reforms.map((r) => {
      const btn = (dir: 'faster' | 'slower', label: string) => { const id = `${r.id}:${dir}`; const on = armed === id; return loc`<button data-confirm="${id}" class="${on ? 'risk' : ''}" ${poor ? 'disabled' : ''} title="Moves the date by roughly half a year, give or take. Nobody can move it more than two years from the original plan.">${on ? loc`Confirm · ${money(p.lobbyCost)}` : label}</button>`; };
      return `<div class="reform${r.opened ? ' done' : ''}"><div class="rhead"><b>${esc(r.name)}</b><span>${r.opened ? loc`in force${r.openedAt ? loc` since ${when(r.openedAt)}` : ''}` : loc`expected around ${r.expectedYear}`}</span></div>
        <div class="tl"><i class="past" style="width:${now.toFixed(1)}%"></i>${r.opened ? '' : `<u style="left:${at(r.expectedYear)}%"></u>`}<div class="ticks">${years.map((y) => `<span>${y % 2 === 0 ? "'" + String(y).slice(2) : ''}</span>`).join('')}</div></div>
        ${!r.opened && canAct ? `<div class="lobby">${btn('faster', loc('Lobby for earlier'))}${btn('slower', loc('Lobby for later'))}</div>` : ''}</div>`;
    }).join('');
    const sat = s.fastOpen ? Math.min(1, FAST_RESERVE_NEED_MW / Math.max(1, s.fastSupplyMw)) : 0; const scale = Math.max(FAST_RESERVE_NEED_MW * 1.5, s.fastSupplyMw * 1.1);
    const fast = s.fastOpen ? loc`<div class="supply"><i style="width:${(s.fastSupplyMw / scale * 100).toFixed(1)}%;background:${sat < 0.5 ? 'var(--red)' : sat < 1 ? 'var(--amber)' : 'var(--green)'}"></i><u style="left:${(FAST_RESERVE_NEED_MW / scale * 100).toFixed(1)}%"><span>need ${FAST_RESERVE_NEED_MW} MW</span></u></div>
      <div class="note">${s.fastSupplyMw.toFixed(0)} MW is offered. ${sat < 1 ? loc`Only ${(sat * 100).toFixed(0)}% of that is needed, so the price is falling.` : loc('That is below the need, so the price holds.')} A megawatt earns about ${money(s.fastKrPerMwYear)} a year now.</div>`
      : loc`<div class="note">Opens to batteries and aggregated loads around ${s.reforms.find((r) => r.id === 'fast')?.expectedYear ?? ''}. Until then hydro plants provide it.</div>`;
    const open = s.reforms.some((r) => !r.opened);
    return loc`<h2>${icon('policy')}Policy and markets</h2><h3>Reforms</h3>${reforms}
      ${open ? loc`<div class="note">The ministry has not fixed the dates, and rivals lobby too.${canAct ? loc` Your next attempt costs ${money(p.lobbyCost)}${poor ? loc(' (no credit)') : ''}, and each one costs more.` : ''}</div>` : ''}
      <h3>Frequency reserve (FCR)</h3>${fast}`;
  }, (id) => { const [reform, direction] = id.split(':') as ['fast' | 'local' | 'conditional', 'faster' | 'slower']; send({ type: 'act', action: { type: 'lobby', reform, direction } }); });
}

/** The team: who works here, who could be hired this month, the headhunter and the payroll freeze. */
export function createTeam(send: (m: ToWorker) => void, openResearch: () => void): Sheet {
  return sheet('team', (s, armed) => {
    const p = s.player; const me = s.companies[0]; const can = p.manual && !me.bankrupt && !s.ending;
    const room = (kr: number) => me.cash - kr >= -p.creditLimit; const yr = (kr: number) => loc`${money(kr)} a year`;
    const confirm = (key: string, label: string, sure: string, off = '', tip = '') => `<button data-confirm="${key}" class="${armed === key ? 'risk' : ''}" ${off ? 'disabled' : ''} title="${esc(off || tip)}">${armed === key ? sure : label}</button>`;
    const stat = (ic: string, label: string, value: string, cls = '', tip = '') => `<div class="tstat ${cls}"${tip ? ` title="${tip}"` : ''}>${icon(ic)}<span><small>${label}</small><b>${value}</b></span></div>`;
    const short = p.opsCap < p.staffRequired;
    const stats = loc`<div class="tstats">${stat('wrench', loc('Operations'), loc`${p.opsCap} of ${p.staffRequired}`, short ? 'bad' : '')}${stat('handshake', loc('Visits a month'), String(p.signCap))}${stat('chart', loc('Market income'), p.marketBonus ? show(`+${Math.round(p.marketBonus * 100)}%`) : loc('no bonus'))}${stat('briefcase', loc('Signing fees'), p.feeFactor < 1 ? show(`−${Math.round((1 - p.feeFactor) * 100)}%`) : loc('list price'))}<button class="tstat" data-do="research" title="Research engineers cut the price and the months of every project. Operations engineers, sales people and market experts each lead a row of projects">${icon('research')}<span><small>Research</small><b>${p.researchFactor < 1 ? show(`−${Math.round((1 - p.researchFactor) * 100)}%`) : loc('list price')}</b></span><u aria-hidden="true">›</u></button></div>`;
    const extra = p.staff - FINANCE.founders;
    const rows = loc`<div class="trow">${roleBadge('founder')}<div class="tb" title="All-rounders: each runs a share of the portfolio and makes ${FINANCE.recruitsPerStaffPerMonth} customer visits a month, with no closing edge. They never leave."><b>${FINANCE.founders} founders</b><small>All-rounders who never leave</small></div><span class="tsal">${money(FINANCE.staffCostPerYear)}/yr each</span><span></span></div>`
      + (extra > 0 ? loc`<div class="trow">${roleBadge('all')}<div class="tb" title="Like the founders: a share of the portfolio and ${FINANCE.recruitsPerStaffPerMonth} customer visits a month each."><b>${extra} ${extra === 1 ? 'all-rounder' : 'all-rounders'}</b><small>Like the founders</small></div><span class="tsal">${money(FINANCE.staffCostPerYear)}/yr each</span>${can ? loc('<button data-do="staff:-1" title="No severance for all-rounders">Let one go</button>') : '<span></span>'}</div>` : '')
      + p.team.map((m) => { const sev = (m.salary * TEAM.severanceMonths) / 12;
        return loc`<div class="trow">${m.name ? `<span class="tface">${portrait(m.name)}${roleBadge(m.role, 'mini')}</span>` : roleBadge(m.role)}<div class="tb" title="${esc(brings(m).join(' · '))}"><b>${m.name ? esc(m.name) : memberTitle(m)}${traitChip(m.trait)}${m.sour ? loc('<i class="trait t-sour" title="Was refused a raise and may leave">Unhappy</i>') : ''}</b><small>${m.name ? memberTitle(m) : brings(m).join(' · ')}</small></div><span class="tsal">${money(m.salary)}/yr</span>${can ? confirm(`dismiss:${m.id}`, loc('Dismiss'), loc`Confirm · ${money(sev)} severance`, room(sev) ? '' : loc('No credit for the severance'), loc`Costs ${TEAM.severanceMonths} months of pay`) : '<span></span>'}</div>`; }).join('');
    const block = p.payFrozen ? loc('Not while salaries are frozen') : '';
    const cands = p.candidates.map((c) => { const off = !can ? loc('Not available') : block || (room(c.fee) ? '' : loc('No credit')); const R = ROLES[c.role];
      return loc`<div class="cand r-${c.role}"><div class="ch">${c.name ? `<span class="tface big">${portrait(c.name)}${roleBadge(c.role, 'mini')}</span>` : roleBadge(c.role, 'big')}<div><b>${c.name ? esc(c.name) : R.label}</b><span>${c.level === 'senior' ? loc('Senior') : loc('Junior')} ${c.name ? R.label.toLowerCase() : ''}</span></div></div>${c.from ? loc`<small class="tr from">From ${esc(c.from)}. Offers to stay until ${new Date(Date.UTC(START_YEAR, 0, 1) + (c.untilHour ?? 0) * 3600_000).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' })}.</small>` : ''}
        <ul>${brings(c).map((x) => `<li>${x}</li>`).join('')}</ul>${c.trait !== 'steady' ? `<div class="ctag"><i class="trait t-${c.trait}">${TRAITS[c.trait].label}</i><small class="tr">${TRAITS[c.trait].blurb}</small></div>` : ''}
        <div class="cf"><span><small>Salary</small><b>${yr(c.salary)}</b></span><button data-do="hire:${c.id}" ${off ? 'disabled' : ''} title="${esc(off)}">${off ? esc(off) : loc`<b>Hire</b><small>${c.fee ? loc`${money(c.fee)} fee` : loc('no fee')}</small>`}</button></div></div>`; }).join('');
    const all = loc`<div class="cand r-all"><div class="ch">${roleBadge('all', 'big')}<div><b>All-rounder</b><span>Always available</span></div></div>
        <ul><li>Runs as much portfolio as one founder</li><li>Makes ${FINANCE.recruitsPerStaffPerMonth} customer visits a month</li></ul>
        <div class="cf"><span><small>Salary</small><b>${yr(FINANCE.staffCostPerYear)}</b></span><button data-do="staff:1" ${can && !p.payFrozen ? '' : 'disabled'} title="${esc(block)}">${p.payFrozen ? esc(block) : loc('<b>Hire</b><small>no fee</small>')}</button></div></div>`;
    const huntOff = !can ? loc('Not available') : block ? loc('Salaries frozen') : room(TEAM.headhuntFee) ? '' : loc('No credit');
    const SHORT: Record<string, string> = { operator: loc('Operations'), sales: loc('Sales'), analyst: loc('Markets'), bizdev: loc('Business'), researcher: loc('Research') };
    const hunt = loc`<div class="hunts"><span class="hl"><b>Headhunter</b><small>Three of one kind instead of this month's list · ${money(TEAM.headhuntFee)}</small></span>${ROLE_IDS.map((r: Role) => { const k = `headhunt:${r}`; const on = armed === k;
      return `<button data-confirm="${k}" class="hb${on ? ' risk' : ''}" ${huntOff ? 'disabled' : ''} title="${esc(`${ROLES[r].label}: ${ROLES[r].blurb}`)}">${roleBadge(r, 'mini')}<b>${on ? loc('Confirm') : SHORT[r] ?? ROLES[r].label}</b>${huntOff ? `<small>${esc(huntOff)}</small>` : on ? `<small>${money(TEAM.headhuntFee)}</small>` : ''}</button>`; }).join('')}</div>`;
    const F = TEAM.freeze;
    const freeze = p.payFrozen
      ? loc`<div class="freeze on"><div title="Each month someone may resign, and whoever leaves must be paid at once. After ${F.maxMonths} months everything falls due."><b>Salaries are frozen</b><small>Month ${p.frozenMonths} of ${F.maxMonths}. You owe ${money(p.backPay)}.</small></div>${confirm('freeze:off', loc('Pay what is owed'), loc`Confirm · ${money(p.backPay)}`, room(p.backPay) ? '' : loc('No credit to pay the back pay'))}</div>`
      : loc`<div class="freeze"><div title="${me.cash < 0 ? loc`With the account overdrawn you can stop paying salaries for up to ${F.maxMonths} months. The pay is still owed. Each month every employee may resign (about ${Math.round(F.quitPerMonth * 100)} in 100 at first, rising), and after ${F.maxMonths} months the whole sum falls due at once.` : loc('The team accepts late pay from a company in trouble, not from one with money in the bank.')}"><b>Payroll freeze</b><small>${me.cash < 0 ? loc`Stop salaries for up to ${F.maxMonths} months; people may resign.` : loc('Only when your cash is negative.')}</small></div>${confirm('freeze:on', loc('Freeze salaries'), loc('Confirm the freeze'), !can ? loc('Not available') : me.cash < 0 ? '' : loc('Cash is not negative'))}</div>`;
    return loc`<h2>${icon('team')}Team</h2><div class="note">${p.headcount} ${p.headcount === 1 ? 'person' : 'people'}, ${money(p.wages)} a month in salaries. Specialists do one thing far better than an all-rounder.</div>
      <div class="tgrid"><div class="tleft">${stats}
      ${short ? loc('<div class="note warn" title="Customers fail to deliver more often, which costs penalties. Hire an operations engineer or an all-rounder.">Understaffed for operations: more failed deliveries.</div>') : ''}
      <h3>Who works here</h3><div class="trows">${rows}</div>
      ${p.manual ? loc`<h3>Payroll</h3>${freeze}` : ''}</div>
      ${p.manual ? loc`<div class="tright"><h3>This month's candidates <small>new list on the first of every month</small></h3><div class="cands">${cands}${all}</div>${hunt}</div>` : ''}</div>`;
  }, (key) => {
    const [kind, a] = key.split(':');
    if (kind === 'research') openResearch();
    else if (kind === 'staff') send({ type: 'act', action: { type: 'setStaff', staff: (last?.player.staff ?? FINANCE.founders) + Number(a) } });
    else if (kind === 'hire') send({ type: 'act', action: { type: 'hire', id: Number(a) } });
    else if (kind === 'dismiss') send({ type: 'act', action: { type: 'dismiss', id: Number(a) } });
    else if (kind === 'headhunt') send({ type: 'act', action: { type: 'headhunt', role: a as Role } });
    else if (kind === 'freeze') send({ type: 'act', action: { type: 'freezePay', on: a === 'on' } });
  }, (s) => { last = s; });
}
let last: Snapshot | undefined;
