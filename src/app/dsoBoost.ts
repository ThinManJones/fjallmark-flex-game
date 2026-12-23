// Growing a town's local market, for the grid company: where its flexibility stops short (nobody has asked the customers, or the
// providers sell elsewhere), and one bonus for each. Opened from a town's local flexibility card.
import { loc } from '../i18n/i18n.ts';
import { TOWNS } from '../sim/data.ts';
import { JOIN_BONUS, PROVIDER_BONUS } from '../sim/dsoData.ts';
import type { DsoTownView } from '../sim/dso.ts';
import type { Snapshot } from './protocol.ts';
import { chev } from './townview.ts';
import { esc, icon, money } from './ui.ts';
import './dsoBoost.css';

const mw = (x: number): string => loc`${x.toFixed(1)} MW`;
const name = (id: string): string => TOWNS.find((t) => t.id === id)?.name ?? id;
/** Where the market here is thin: too little signed for what is wanted, or signed but not offered. */
export function thinAt(t: DsoTownView): 'join' | 'provider' | '' {
  const m = t.market; const want = t.tender.mw; if (want < 0.5 || (m.offeredMw ?? 0) >= want) return '';
  return m.signedMw < want * 0.9 ? 'join' : 'provider';
}
/** One line under the pane's button: what was offered against what is wanted, or what is under way. */
export const boostLine = (t: DsoTownView): string => {
  const on = [t.market.joinBlock === loc('Customers are joining') ? loc('customers joining') : '', t.market.bonusOn ? loc('provider bonus') : ''].filter(Boolean).join(' · ');
  return on ? on.charAt(0).toUpperCase() + on.slice(1) : loc`${mw(t.market.signedMw)} signed of ${mw(t.market.couldMw)} in town`;
};

export function boostSheet(s: Snapshot, town: string, armed: string): string {
  const t = s.grid!.towns.find((x) => x.id === town) ?? s.grid!.towns[0]; const m = t.market; const want = t.tender.mw; const thin = thinAt(t);
  const scale = Math.max(m.couldMw + (m.joinBlock ? 0 : m.joinMw), want, m.offeredMw ?? 0, 1) * 1.04; const w = (x: number) => `${(x / scale * 100).toFixed(1)}%`;
  const bar = (label: string, tip: string, v: number | undefined, cls: string, extra = '') => `<div class="bstep" title="${esc(`${label}: ${tip}`)}"><span>${label}</span><div class="btrack"><i class="${cls}" style="width:${w(v ?? 0)}"></i>${extra}${want ? `<u style="left:${w(want)}"></u>` : ''}</div><b>${v === undefined ? '–' : mw(v)}</b></div>`;
  const key = (k: string) => `${k}:${t.id}`;
  const card = (k: string, ic: string, title: string, text: string, effect: string, price: string, block: string, label: string, ask: string, pick: boolean) => { const on = armed === key(k);
    return `<section class="bcard${pick ? ' pick' : ''}"><h3><span class="medal sm">${icon(ic)}</span>${title}</h3><p>${text}</p><div class="kv"><span>${effect}</span></div>
      <button class="order${on ? ' risk' : ''}" ${block ? 'disabled' : `data-confirm="${key(k)}"`}><b>${on ? ask : label}</b><small>${block ? esc(block) : price}</small></button></section>`; };
  const say = !want ? loc('Set how much to buy on the town’s card first. Then you can see if the market here is big enough.')
    : !thin ? loc`Providers offer enough here for the ${mw(want)} you want.`
    : thin === 'join' ? loc`You want ${mw(want)}. Too few customers here have signed with a provider to give you that.`
    : loc`You want ${mw(want)}. The flexibility is signed, but the providers sell it elsewhere.`;
  return loc`<div class="bstepper"><button class="x tstep" data-do="step:-1" aria-label="Previous town">${chev('M7 2L2 8l5 6')}</button><button class="x tstep" data-do="step:1" aria-label="Next town">${chev('M3 2l5 6-5 6')}</button></div><h2>${icon('handshake')}Local market, ${esc(name(t.id))}</h2>
    <p class="lede">${say}</p>
    <div class="bladder">${bar(loc('In town'), loc('homes, firms and industry that could be flexible'), m.couldMw, 'could', m.joinBlock ? '' : `<i class="more" style="left:${w(m.couldMw)};width:${w(m.joinMw)}"></i>`)}
      ${bar(loc('Signed'), loc('under contract with a provider, or being connected'), m.signedMw, 'signed')}
      ${bar(loc('Offered'), loc('what providers put into the last tender here'), m.offeredMw, 'offered')}
      ${bar(loc('Bought'), loc('what you won in the last tender here. It is called at most two hours an evening'), m.wonMw, 'bought')}</div>
    <div class="fine bkeyl">${want ? loc('<u></u>What you want to buy') : ''}${m.joinBlock ? '' : loc('<i class="more"></i>What a join bonus would add')}</div>
    <div class="bcards">
      ${card('joinBonus', 'town', loc('Join bonus'), loc('Pay homes and firms to become flexible. Providers sign them for free for a year.'), loc`About ${mw(m.joinMw)} more in town, for good`, loc`Round ${Math.min(m.rounds + 1, JOIN_BONUS.rounds)} of ${JOIN_BONUS.rounds}`, m.joinBlock, loc`Pay ${money(m.joinCost)}`, loc`${money(m.joinCost)}? Again`, thin === 'join')}
      ${card('providerBonus', 'coin', loc('Provider bonus'), loc('Pay providers more for what they win here. They bring sites they sell elsewhere, and sign more.'), loc`Works from the next tender, for ${PROVIDER_BONUS.winters} winters`, loc('Paid with the tender'), m.bonusBlock, loc`Pay ${Math.round(PROVIDER_BONUS.share * 100)}% more`, loc`${PROVIDER_BONUS.winters} winters? Again`, thin === 'provider')}
    </div>`;
}
