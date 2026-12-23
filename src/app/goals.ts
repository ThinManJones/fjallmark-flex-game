// The board's goals as a card in the company panel: three targets, each with progress, deadline and reward.
import { loc } from '../i18n/i18n.ts';
import type { Snapshot } from './protocol.ts';
import type { GoalView } from '../sim/goals.ts';
import { esc, money } from './ui.ts';

const FLAG = '<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 21V4"/><path d="M5 4h11l-2 4 2 4H5"/></svg>';

function amount(g: GoalView): { text: string; share: number; tone: string } {
  if (g.id === 'clean') return g.now > 500 ? { text: loc`${money(g.now)} in penalties`, share: 0, tone: 'bad' } : { text: loc('no penalties so far'), share: 1, tone: 'good' };
  if (g.id === 'profit') return { text: loc('judged on 31 December'), share: 0, tone: '' };
  if (g.unit === 'flag') return { text: g.now >= 1 ? 'done' : loc('not yet'), share: g.now >= 1 ? 1 : 0, tone: '' };
  const share = Math.max(0, Math.min(1, g.now / Math.max(1e-9, g.target)));
  if (g.unit === 'MW') return { text: g.target < 1 ? (g.now > 0 ? 'won' : loc('not yet')) : loc`${g.now.toFixed(1)} of ${g.target} MW`, share, tone: '' };
  if (g.unit === 'kr') return { text: loc`${money(Math.max(0, g.now))} of ${money(g.target)}`, share, tone: '' };
  return { text: loc`${Math.floor(g.now)} of ${g.target}`, share, tone: '' };
}

/** The board's goals in the company panel: one line each, the full terms in the Goals dialog. */
export function goalsCard(s: Snapshot): string {
  const p = s.player; if (!p.manual || !p.goals) return '';
  const rows = p.goals.map((g) => {
    const a = amount(g); const late = g.monthsLeft <= 2;
    return `<div class="goal" title="${esc(g.text)}"><div class="gt"><b>${esc(g.title)}</b><span class="${late ? 'neg' : ''}">${g.monthsLeft <= 12 ? loc`${g.monthsLeft} mo` : esc(g.due)}</span></div><div class="vb gb"><i class="${a.tone}" style="width:${(a.share * 100).toFixed(0)}%"></i></div></div>`;
  }).join('');
  return loc`<div class="card tile goals" data-act="goals" title="Open the board's goals"><div class="ctitle"><span>${FLAG}Board goals</span><b title="Goals met so far">${p.goalsDone ? loc`${p.goalsDone} met` : ''}</b></div>${rows || loc('<div class="tw">The board is setting new goals.</div>')}</div>`;
}

/** The Goals dialog: every goal with its progress, deadline, reward and what it means. */
export function goalsSheet(s: Snapshot): string {
  const p = s.player; if (!p.goals) return loc('<h2>Board goals</h2><p class="note">No goals while a script runs the company.</p>');
  const rows = p.goals.map((g) => {
    const a = amount(g); const late = g.monthsLeft <= 2;
    return loc`<div class="goal"><div class="gt"><b>${esc(g.title)}</b><i class="rw">+${money(g.reward)}${g.perk ? ` · ${esc(g.perk)}` : ''}</i></div>
      <p class="gx">${esc(g.text)}</p>
      <div class="vb gb"><i class="${a.tone}" style="width:${(a.share * 100).toFixed(0)}%"></i></div>
      <div class="fine"><span class="${a.tone === 'bad' ? 'neg' : ''}">${a.text}</span><span class="${late ? 'neg' : ''}">by ${esc(g.due)}${g.monthsLeft <= 12 ? loc` · ${g.monthsLeft} mo left` : ''}</span></div></div>`;
  }).join('');
  const perks = p.goalPerks.length ? loc`<h3>Earned so far</h3><div class="perks">${p.goalPerks.map((x) => `<i class="perk gp">${esc(x)}</i>`).join('')}</div>` : '';
  return loc`<h2>${FLAG}Goals from the board</h2><p class="lede">The board sets three goals at a time. Meet one before its date for the cash reward and a lasting perk; a new goal takes its place.${p.goalsDone ? loc` You have met ${p.goalsDone} so far.` : ''}</p><div class="card goals big">${rows || loc('<div class="note">The board is setting new goals.</div>')}</div>${perks}`;
}
