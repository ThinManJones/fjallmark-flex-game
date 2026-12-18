// Marketing in one town: four options, each pulling a different lever (more signings now, loyal customers, cheaper signing, grid goodwill).
import { MARKETING, MARKETING_KINDS, OPS, TOWNS, type MarketingKind } from '../sim/data.ts';
import type { Snapshot } from './protocol.ts';
import { esc, icon, money } from './ui.ts';

const ICON: Record<MarketingKind, string> = { doors: 'briefcase', meeting: 'team', sponsor: 'rivals', partner: 'handshake' };
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const when = (h: number) => `${MONTHS[Math.min(11, Math.floor((h % 8760) / 730))]} ${2012 + Math.floor(h / 8760)}`;

/** What is running in a town, as short chips for the town pane. */
export function marketingChips(s: Snapshot, town: string): string[] {
  const m = s.player.marketing?.[town]; if (!m) return [];
  const out: string[] = [];
  if (m.doors > 0) out.push(`${m.doors} door-to-door signings left`);
  if (m.loyalUntil > s.hour) out.push(`loyal until ${when(m.loyalUntil)}`);
  if (m.brandUntil > s.hour) out.push(`sponsor until ${when(m.brandUntil)}`);
  return out;
}

/** The Marketing dialog for one town. Buttons carry data-act="market:<town>:<kind>". */
export function marketingSheet(s: Snapshot, town: string): string {
  const m = s.player.marketing?.[town]; const name = TOWNS.find((t) => t.id === town)?.name ?? town;
  if (!m || !s.player.manual) return `<h2>Marketing in ${esc(name)}</h2><div class="note">Only for a company you run yourself.</div>`;
  const good = Math.round(m.goodwill * 100); const bonus = Math.round(m.goodwill * OPS.request.tariffBonusAtFullGoodwill * 100);
  const status = [`Grid company goodwill <b>${good}%</b>${bonus ? ` (peak-shaving income here +${bonus}%)` : ''}`, ...marketingChips(s, town).map((c) => c[0].toUpperCase() + c.slice(1))];
  const cards = MARKETING_KINDS.map((k) => {
    const M = MARKETING[k]; const o = m.options[k];
    const why = o.block === 'used recently' ? `again ${when(o.nextHour)}` : o.block;
    const lasts = k === 'doors' ? 'this month' : k === 'partner' ? 'goodwill fades 30 points a year' : `${M.months} months`;
    return `<div class="mkt${o.block ? ' off' : ''}">${icon(ICON[k], 'aico')}<div class="mb" title="${esc(M.lead)}"><b>${M.label}</b><p class="me">${esc(M.effect)}</p><span class="mm">${lasts} · repeat after ${M.cooldownMonths} months</span></div>
      <button data-act="market:${town}:${k}" ${o.block ? 'disabled' : ''}>${o.block ? esc(why) : `<b>${k === 'partner' ? 'Start' : k === 'doors' ? 'Send' : k === 'meeting' ? 'Hold' : 'Sponsor'}</b><small>${money(o.cost)}</small>`}</button></div>`;
  }).join('');
  return `<h2>${icon('town')}Marketing in ${esc(name)}</h2><p class="lede">Each option pulls a different lever, so pick the town where it pays.</p>
    <div class="mstat">${status.map((x) => `<span>${x}</span>`).join('')}</div>${cards}`;
}
