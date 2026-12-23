// The task force page of the grid company: four kinds of desk side by side. An empty desk shows the two people you can choose
// between, one from your own staff and one from outside; a taken one shows who sits there, what they do and what they lead.
import { START_YEAR } from '../sim/data.ts';
import type { DsoView, ForceDesk } from '../sim/dso.ts';
import { FORCE, FORCE_RULES, type ForceMember, type ForceRole } from '../sim/dsoForce.ts';
import { GRID_TECH } from '../sim/dsoResearch.ts';
import { portrait } from './portrait.ts';
import { icon as techIcon, leadShare } from './research.ts';
import { esc, icon, money } from './ui.ts';
import './dsoForce.css';

const pct = (x: number): string => `${Math.round(x * 1000) / 10}%`;
/** What someone does every day, by how good they are. */
export function jobLine(role: ForceRole, pips: number): string {
  const p = FORCE[role].power[pips - 1];
  return { automation: `Storm outages ${pct(p)} shorter`, data: `Breakdowns ${pct(p)} rarer`, planner: `Room for ${pct(p)} more load in every town`, flexdev: `Wins over ${p} MW a month` }[role];
}
const SKILL = ['New to the work', 'Good at it', 'One of the best'];
const gems = (pips: number): string => `<span class="gems" title="${SKILL[pips - 1]}. One more for every ${FORCE_RULES.yearsPerPip} years here" aria-label="Skill ${pips} of 3">${[1, 2, 3].map((i) => `<i class="${i <= pips ? 'on' : ''}"></i>`).join('')}</span>`;
const pay = (m: ForceMember): string => `${money(m.salary)} a year`;

function offer(d: ForceDesk, m: ForceMember): string {
  return `<div class="foffer"><div class="fp">${portrait(m.name)}<div><b>${esc(m.name)}</b><small>${m.own ? '<em>Your own staff</em>' : '<em class="out">From outside</em>'}${gems(m.pips)}</small></div></div>
    <q>${esc(m.says)}</q><p title="${m.own ? 'Never gets offers from other companies' : 'May get offers from other companies after a year or two'}">From ${esc(m.from)}</p>
    <button data-do="hire:${d.role}:${m.own ? 'own' : 'out'}" ${d.block ? 'disabled' : ''} title="${esc(jobLine(d.role, m.pips))}"><b>Hire</b><small>${d.block ? esc(d.block) : pay(m)}</small></button></div>`;
}
function seated(d: ForceDesk, m: ForceMember, armed: string, townName: (id: string) => string, when: (h: number) => string, ready: Record<string, number>, open: boolean): string {
  const key = `leave:${d.role}`; const on = armed === key; const row = FORCE[d.role].row;
  const lead = row ? `<div class="fbox"><h4>Leading now</h4><b>${d.project ? esc(GRID_TECH[d.project].name) : 'No project now'}</b>${d.project ? `<span>ready ${when(ready[d.project])}</span>` : '<button class="link" data-do="research">Open research</button>'}</div>`
    : `<div class="fbox"><h4>Works in</h4><div class="fstep"><button class="mini" data-do="post:-1" aria-label="Previous town">‹</button><b>${esc(townName(m.town ?? ''))}</b><button class="mini" data-do="post:1" aria-label="Next town">›</button></div><span title="${open ? 'Customers they have persuaded here, of those who can be persuaded' : 'The rules must allow local flexibility first, or a pilot: see Regulator'}">${!open ? 'starts when local flexibility opens' : d.won ? `${d.won.mw.toFixed(1)} of ${d.won.of.toFixed(1)} MW won over` : ''}</span></div>`;
  return `<div class="fseat">${portrait(m.name)}<b class="nm">${esc(m.name)}</b><small>From ${esc(m.from)}, since ${START_YEAR + Math.floor(m.sinceHour / 8760)}</small>${gems(m.pips)}
    <div class="says"><q>${esc(m.says)}</q></div><div class="fbox"><h4>Every day</h4><b>${jobLine(d.role, m.pips)}</b>${row ? '' : `<span>Flexible agreements pay ${pct(FORCE_RULES.agreement[m.pips - 1])} more</span>`}</div>${lead}
    <button data-confirm="${key}" class="fgo${on ? ' risk' : ''}" title="${esc(`${m.name} leaves today with half a year's pay. The desk is free, and a project they lead goes on with consultants.`)}"><b>${on ? 'Press again' : 'Let go'}</b><small>${on ? `costs ${money(d.leaving)}` : pay(m)}</small></button></div>`;
}
export function forceSheet(g: DsoView, armed: string, townName: (id: string) => string, when: (h: number) => string): string {
  const f = g.force; const ready = Object.fromEntries(g.research.runs.map((r) => [r.id, r.readyHour])); const n = Math.max(FORCE_RULES.desks + 1, f.desks);
  return `<h2>${icon('team')}Task force</h2>
    <div class="fbar"><span class="fdesks">${Array.from({ length: n }, (_, i) => `<i class="${i < f.taken ? 'on' : i < f.desks ? '' : 'shut'}"></i>`).join('')}</span><b>${f.taken} of ${f.desks} desks taken</b><span>${f.moreIn ? `A fourth desk opens when ${f.moreIn} more research project${f.moreIn === 1 ? ' is' : 's are'} in use.` : 'Room for one of each kind.'}</span><span class="fpay">Pay <b>${f.pay ? pay({ salary: f.pay } as ForceMember) : 'nothing yet'}</b></span></div>
    <div class="fcols">${f.list.map((d) => `<section class="${d.member ? 'taken' : ''}"><header><span class="medal">${icon(FORCE[d.role].icon)}</span><b>${FORCE[d.role].label}</b></header><p class="about">${esc(FORCE[d.role].about)}</p>${rowStrip(g, d)}${d.member ? seated(d, d.member, armed, townName, when, ready, g.localOpen) : `<div class="foffers">${d.offers.map((m) => offer(d, m)).join('')}</div>`}</section>`).join('')}</div>
    <div class="fine">The three small icons are the research row each desk leads: those projects go faster, and run beside what consultants do. New people offer themselves every January.</div>`;
}
/** The research row a desk leads, as the three projects in it. */
function rowStrip(g: DsoView, d: ForceDesk): string {
  const row = FORCE[d.role].row; if (!row) return '<div class="frow none"><small>Leads no research, works in the towns</small></div>';
  const ids = [row]; for (;;) { const next = g.research.items.find((x) => x.requires.includes(ids[ids.length - 1])); if (!next) break; ids.push(next.id); }
  return `<button class="frow" data-do="research" title="${d.member ? 'Leads' : 'Would lead'} ${ids.map((id) => esc(GRID_TECH[id].name)).join(', ')}"><small>Leads</small>${ids.map((id) => { const x = g.research.items.find((y) => y.id === id)!; return `<span class="ri ${x.state}">${techIcon(id)}</span>`; }).join('<i></i>')}<em>${d.member ? `${leadShare(d.member.pips)} faster` : `up to ${leadShare(3)}`}</em><u aria-hidden="true">›</u></button>`;
}
/** The company pane's card: who sits at the desks. */
export function forceTile(g: DsoView): string {
  const f = g.force; const who = f.list.filter((d) => d.member).map((d) => d.member!);
  return `<div class="card tile ftile" data-dso="open:force" title="Open the task force"><div class="ctitle"><span>${icon('team')}Task force</span><span class="faces">${who.map((m) => `<span title="${esc(`${m.name}, ${FORCE[m.role].label.toLowerCase()}`)}">${portrait(m.name)}</span>`).join('')}${Array.from({ length: f.desks - who.length }, () => '<i title="An empty desk"></i>').join('')}</span></div></div>`;
}
