// The guided first year: four short steps for a new company, each finished by doing the thing (walk into a strained town,
// sign a factory, look at the winter tender in Markets, mind the cash). A gold card counts the steps and four gold corner
// brackets pulse around the button to press. It never comes back once finished or skipped, also after a reload (the state
// lives in localStorage per run and is cleared when a new game starts). Only for a company run by a person. The grid company
// has four steps of its own (gridView): its tightest town, that town's transformer, the task force, and the loan.
import { loc } from '../i18n/i18n.ts';
import { START_YEAR, TOWNS } from '../sim/data.ts';
import { runKey } from './savegame.ts';
import type { Snapshot } from './protocol.ts';
import { esc } from './ui.ts';
import './tutorial.css';

const KEY = 'fjallmark.guide.v1';
const STEPS = 4; const HOURS_MONTH = 730;
interface State { step: number; done: boolean; town?: string; since?: number; sawMarkets?: boolean; /** The grid company's pages opened: a town's transformer, and the task force. */ sawTrafo?: boolean; sawForce?: boolean }
export interface TutorialHooks { town(id: string): void; enter(id: string): void; townOpen(): string | null; markets(): void; /** The town whose pane is open. */ selected(): string | undefined; force(): void }
export interface Tutorial { update(s: Snapshot): void; clear(): void; /** Reads this run's own progress. */ reload(): void; active(): boolean }

const load = (): State | null => { try { const v = JSON.parse(localStorage.getItem(runKey(KEY)) ?? 'null'); return v && typeof v.step === 'number' ? (v as State) : null; } catch { return null; } };
const COMPASS = '<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M15.5 8.5l-2 5-5 2 2-5z"/></svg>';
const townName = (id?: string) => TOWNS.find((t) => t.id === id)?.name ?? loc('the town');

export function createTutorial(hooks: TutorialHooks): Tutorial {
  const el = document.createElement('div'); el.id = 'guide-card'; el.setAttribute('role', 'status'); document.body.appendChild(el);
  const ring = document.createElement('div'); ring.id = 'guide-ring'; ring.innerHTML = '<i></i><i></i><i></i><i></i>'; document.body.appendChild(ring);
  let st: State | null = load(); let last: Snapshot | undefined; let html = ''; let target = '';
  const keep = (): void => { try { if (st) localStorage.setItem(runKey(KEY), JSON.stringify(st)); else localStorage.removeItem(runKey(KEY)); } catch { /* storage blocked: this page only */ } };
  const hide = (): void => { el.className = ''; html = ''; ring.className = ''; target = ''; };

  // A way back in from the gear menu, above New game.
  const menu = document.getElementById('menu'); const restart = document.getElementById('restart');
  const again = document.createElement('button'); again.id = 'guide-restart'; again.innerHTML = loc`${COMPASS}Guided first steps`; again.title = loc('Show the four first steps again');
  if (menu) menu.insertBefore(again, restart && restart.parentElement === menu ? restart : null);
  again.addEventListener('click', () => { st = { step: 0, done: false }; keep(); html = ''; if (menu) menu.className = ''; document.getElementById('menu-btn')?.classList.remove('on'); if (last) api.update(last); });

  el.addEventListener('pointerdown', (e) => {
    e.stopPropagation(); const b = (e.target as HTMLElement).closest<HTMLButtonElement>('button'); if (!b || !st || !last) return;
    const k = b.dataset.g;
    if (k === 'skip' || k === 'finish') { st.done = true; keep(); hide(); return; }
    if (k === 'show' && st.town) hooks.town(st.town);
    if (k === 'enter' && st.town) hooks.enter(st.town);
    if (k === 'markets') hooks.markets(); if (k === 'force') hooks.force();
  });

  const blocked = (): boolean => !!document.querySelector('#intro, .modal.open, #finance.open, #portfolio.open, #research.open, #guide.open, #report.open, #summary.open, #postmortem.open, #qualgame.open');
  const signedIndustry = (s: Snapshot): boolean => s.player.pipeline.some((p) => p.asset === 'industry') || s.towns.some((t) => (t.holdings.player?.industry ?? 0) > 0);
  /** The most strained town where a factory is still free: the best place to start. */
  const pickTown = (s: Snapshot): string => s.grid ? [...s.grid.towns].sort((a, b) => b.outlook3 - a.outlook3)[0].id : [...s.towns].filter((t) => (t.freeSites.industry ?? 0) > 0).sort((a, b) => b.gridValue - a.gridValue)[0]?.id ?? s.towns[0].id;

  /** Moves past every step the player has already done. */
  function advance(s: Snapshot): void {
    if (!st) return;
    for (let guard = 0; guard < STEPS && !st.done; guard++) {
      const was = st.step;
      if (s.grid) { if (st.step === 0 && (hooks.selected() || hooks.townOpen())) { st.step = 1; st.town = hooks.selected() ?? hooks.townOpen()!; } else if (st.step === 1 && (st.sawTrafo || s.grid.towns.some((t) => t.project))) st.step = 2; else if (st.step === 2 && (st.sawForce || s.grid.force.taken)) st.step = 3; }
      else if (st.step === 0 && (hooks.townOpen() || signedIndustry(s))) st.step = 1;
      else if (st.step === 1 && signedIndustry(s)) st.step = 2;
      else if (st.step === 2 && st.sawMarkets) st.step = 3;
      if (st.step === was) break;
      st.since = s.hour; keep();
    }
  }

  /** The text, buttons and spotlight for the current step. */
  function view(s: Snapshot): { title: string; text: string; buttons: string; spot: string } {
    const name = townName(st!.town); const nm = esc(name); const inside = hooks.townOpen();
    if (st!.step === 0) {
      const paneOpen = !!document.querySelector('#map.town-open:not(.tp-hidden)');
      return { title: loc`Walk into ${name}`, text: loc`Its transformer works hardest at the winter peak, so customers there earn the most for easing it. Open the town and step inside to meet the people who run its factories.`,
        buttons: paneOpen ? loc`<button data-g="enter" class="go">Walk in</button>` : loc`<button data-g="show" class="go">Show ${nm}</button>`, spot: paneOpen ? '#townpanel .enterbig' : '' };
    }
    if (st!.step === 1) {
      const card = document.querySelector('#townview .pitches');
      const spot = !inside ? '#townpanel .enterbig' : card ? (document.querySelector('#townview .pitch.best:not([disabled])') ? '#townview .pitch.best:not([disabled])' : '#townview .pitches') : '#townview .tvrow[data-tv-lot^="industry"]';
      const text = !inside ? loc`Factories are the strongest start: big loads that the winter reserve pays well for. Walk into a town and pick one.`
        : card ? loc`Pick the pitch that matches what they care about: their words are your clue. A visit uses one of this month's visits; you pay the signing fee only on a yes.`
          : loc`Click a factory or a mill to meet its manager. The bar shows your chances of a yes.`;
      return { title: loc('Sign your first factory'), text, buttons: inside ? '' : loc`<button data-g="enter" class="go">Walk into ${nm}</button>`, spot };
    }
    if (st!.step === 2) {
      const month = Math.floor((s.hour % 8760) / HOURS_MONTH);
      return { title: loc('The winter reserve'), text: loc`Your factory needs a few months to qualify. Industry earns most in the winter reserve, bought in a tender each ${month >= 10 ? 'autumn' : loc('October')}. Fjällkraft's hydro bids too, so bid just under it to win. Open Markets to see the tender.`,
        buttons: loc`<button data-g="markets" class="go">Open Markets</button>`, spot: '#markets-btn' };
    }
    return { title: loc('Mind the cash'), text: loc('Signing fees and wages come before any income. Keep about half a million in hand, sign about one site a month in strained towns, and let time run with the speed buttons.'),
      buttons: loc`<button data-g="finish" class="go">Finish the guide</button>`, spot: s.hour - (st!.since ?? s.hour) < HOURS_MONTH ? '#speed' : '' };
  }

  /** The grid company's four steps. */
  function gridView(s: Snapshot): { title: string; text: string; buttons: string; spot: string } {
    const g = s.grid!; const t = g.towns.find((x) => x.id === st!.town) ?? g.towns[0]; const name = townName(t.id); const nm = esc(name); const go = (k: string, label: string): string => `<button data-g="${k}" class="go">${label}</button>`;
    if (st!.step === 0) return { title: loc`Start in ${name}`, text: loc`Every town hangs on one transformer. This one is the first to run out: its peak in ${s.year + 3} is expected at ${Math.round(t.outlook3 * 100)}% of the limit. The list to the left is sorted by it.`, buttons: go('show', loc`Show ${nm}`), spot: `.town-row[data-town="${t.id}"]` };
    if (st!.step === 1) { const here = hooks.selected();
      return { title: loc('Look at its transformer'), text: loc`A larger one takes about three years, so it is ordered long before it is needed. "Renew it" shows which year each size is enough for, and how old this one is. Ordering now is up to you.`, buttons: here ? '' : go('show', loc`Show ${nm}`), spot: here ? '#townpanel [data-dso^="trafo:"]' : '' }; }
    if (st!.step === 2) return { title: loc('Pick your task force'), text: loc('Your staff know how to build and mend. Pick a few people for what is new: they lead research in their own field and do a job for you every day. Your own staff cost less, outsiders are better at once.'), buttons: go('force', loc('Open Task force')), spot: '#dn-force' };
    return { title: loc('Mind the loan'), text: loc('Transformers are built on borrowed money. Loan room in the top bar is what the lenders will still give: three months past the limit and you are bankrupt. Bills follow what the regulator allows. Now let time run.'), buttons: go('finish', loc('Finish the guide')), spot: s.hour - (st!.since ?? s.hour) < HOURS_MONTH ? '#speed' : '' };
  }

  function place(): void {
    // Sit at the bottom right of the map, or of the town scene (left of its card) when the town view is open.
    const tv = document.getElementById('townview'); const tvOpen = !!tv && getComputedStyle(tv).display !== 'none';
    const r = (tvOpen ? tv : document.getElementById('map'))?.getBoundingClientRect(); if (!r) return;
    el.style.right = `${Math.max(8, window.innerWidth - r.right + (tvOpen ? 364 + 14 : 12))}px`;
    el.style.bottom = `${Math.max(8, window.innerHeight - r.bottom + (tvOpen ? 14 : 54))}px`;
  }
  function spotlight(): void {
    const t = target ? document.querySelector<HTMLElement>(target) : null; const r = t?.getBoundingClientRect();
    if (!t || !r || r.width < 2 || r.height < 2 || !el.className) { ring.className = ''; return; }
    ring.className = 'on'; const pad = 5;
    ring.style.left = `${r.left - pad}px`; ring.style.top = `${r.top - pad}px`; ring.style.width = `${r.width + pad * 2}px`; ring.style.height = `${r.height + pad * 2}px`;
  }
  // Panels redraw and windows open while the game is paused: look again a few times a second.
  window.setInterval(() => { if (last) api.update(last); }, 300);

  const api: Tutorial = {
    active: () => !!st && !st.done,
    reload(): void { st = load(); last = undefined; hide(); },
    clear(): void { st = { step: 0, done: false }; keep(); hide(); },
    update(s: Snapshot): void {
      last = s;
      if (!st) {
        // A saved game from before the guide, or one already under way: no guide.
        const fresh = s.grid ? s.hour < 24 * 14 && !s.grid.force.taken : s.year === START_YEAR && !signedIndustry(s) && !s.player.pipeline.length && !s.towns.some((t) => Object.values(t.holdings.player ?? {}).some((n) => n > 0));
        st = fresh ? { step: 0, done: false } : { step: 0, done: true }; keep();
      }
      if (st.done || !s.player.manual || (s.grid ? s.grid.bankrupt : s.companies[0].bankrupt) || s.ending) { hide(); return; }
      if (!st.town) { st.town = pickTown(s); keep(); }
      if (st.step === 2 && document.querySelector('#markets.open')) { st.sawMarkets = true; keep(); }
      if (s.grid && !st.sawTrafo && document.querySelector('#d-trafo.open')) { st.sawTrafo = true; keep(); }
      if (s.grid && !st.sawForce && document.querySelector('#d-force.open')) { st.sawForce = true; keep(); }
      advance(s);
      if (st.done) { hide(); return; }
      if (blocked() || document.querySelector('#markets.open') || s.grid?.cards.length) { el.className = ''; ring.className = ''; return; }
      const v = s.grid ? gridView(s) : view(s); target = v.spot;
      const next = loc`<div class="g-head">${COMPASS}<b>${esc(v.title)}</b><span class="g-step">Step ${st.step + 1} of ${STEPS}</span></div><p>${esc(v.text)}</p><div class="g-row">${v.buttons}<button data-g="skip" class="link">Skip guide</button></div>`;
      if (next !== html) { el.innerHTML = next; html = next; }
      el.className = 'open'; place(); spotlight();
    },
  };
  window.addEventListener('resize', () => { if (el.className) { place(); spotlight(); } });
  return api;
}
