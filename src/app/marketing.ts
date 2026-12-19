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

const SHORT: Record<MarketingKind, string> = { doors: 'Door-to-door', meeting: 'Town meeting', sponsor: 'Sponsor club', partner: 'Grid study' };
/** Marketing as a strip in the town pane: one button per option with its price or what is running, and a link to the details.
 * A press asks for a second press (the page's risk confirmation), since each option costs money at once. */
export function marketingStrip(s: Snapshot, town: string): string {
  const m = s.player.marketing?.[town]; if (!m || !s.player.manual) return '';
  const good = Math.round(m.goodwill * 100);
  const btn = (k: MarketingKind): string => {
    const M = MARKETING[k]; const o = m.options[k];
    const running = k === 'doors' ? m.doors > 0 : k === 'meeting' ? m.loyalUntil > s.hour : k === 'sponsor' ? m.brandUntil > s.hour : false;
    const status = running ? (k === 'doors' ? `${m.doors} signings left` : `until ${when(k === 'meeting' ? m.loyalUntil : m.brandUntil)}`) : o.block === 'used recently' ? `again ${when(o.nextHour)}` : o.block || money(o.cost);
    const confirm = `${M.label} in ${TOWNS.find((t) => t.id === town)?.name ?? town} for ${money(o.cost)}: ${M.effect}`;
    return `<button class="mkb${running ? ' on' : ''}" data-act="market:${town}:${k}" ${o.block ? 'disabled' : ''} data-risk="${esc(confirm)}" title="${esc(M.label + ': ' + M.effect)}">${icon(ICON[k])}<span><b>${SHORT[k]}</b><small>${esc(status)}</small></span></button>`;
  };
  return `<div class="mkstrip"><div class="mkhead"><h3>Marketing</h3><span title="Grid company goodwill here: lifts peak-shaving income">Goodwill <b>${good}%</b></span><button class="link" data-act="dlg:marketing:${town}">Details</button></div><div class="mkrow">${MARKETING_KINDS.map(btn).join('')}</div></div>`;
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

/** One marketing option as a full-width action row for the town view: what it does, what is running, and its price. */
export function marketingAction(s: Snapshot, town: string, k: MarketingKind): string {
  const m = s.player.marketing?.[town]; if (!m || !s.player.manual) return '';
  const M = MARKETING[k]; const o = m.options[k];
  const running = k === 'doors' ? m.doors > 0 : k === 'meeting' ? m.loyalUntil > s.hour : k === 'sponsor' ? m.brandUntil > s.hour : false;
  const status = running ? (k === 'doors' ? `${m.doors} extra visits left this month` : `running until ${when(k === 'meeting' ? m.loyalUntil : m.brandUntil)}`) : '';
  const why = o.block === 'used recently' ? `again ${when(o.nextHour)}` : o.block;
  const confirm = `${M.label} in ${TOWNS.find((t) => t.id === town)?.name ?? town} for ${money(o.cost)}: ${M.effect}`;
  return `<div class="tvact${running ? ' on' : ''}">${icon(ICON[k], 'aico')}<div><b>${esc(M.label)}</b><p>${esc(M.effect)}</p>${status ? `<span class="pos">${esc(status)}</span>` : ''}</div>
    <button class="mkb" data-act="market:${town}:${k}" ${o.block ? 'disabled' : ''} data-risk="${esc(confirm)}">${o.block ? esc(why) : `<b>${k === 'partner' ? 'Start' : k === 'doors' ? 'Send' : k === 'meeting' ? 'Hold' : 'Sponsor'}</b><small>${money(o.cost)}</small>`}</button></div>`;
}
