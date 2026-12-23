// The founder on the title card: your own name, a face to go with it and one perk from your past. A die draws all three.
import { loc } from '../i18n/i18n.ts';
import { PERKS, PERK_IDS, type Founder, type Perk } from '../sim/data.ts';
import { DIRECTORS, DIRECTOR_IDS, type DirectorPerk } from '../sim/dsoData.ts';
import { FOUNDER_LAST, FOUNDER_MEN, FOUNDER_WOMEN, knownWoman } from '../sim/prospects.ts';
import { portrait } from './portrait.ts';
import { esc } from './ui.ts';

const KEY = 'fjallmark.founder.v1';
const FACES = 4; // faces per name and look; the arrows step through these for a woman, then for a man (or the other way round)

const pick = <T>(xs: readonly T[]): T => xs[Math.floor(Math.random() * xs.length)];
export function randomFounder(): Founder {
  const woman = Math.random() < 0.5;
  return { name: `${pick(woman ? FOUNDER_WOMEN : FOUNDER_MEN)} ${pick(FOUNDER_LAST)}`, face: Math.floor(Math.random() * FACES), woman, perk: pick(PERK_IDS), grid: pick(DIRECTOR_IDS) };
}
export function storedFounder(): Founder {
  try { const f = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Founder | null; if (f && typeof f.name === 'string' && f.perk in PERKS) return { ...f, grid: f.grid && f.grid in DIRECTORS ? f.grid : 'lineman' }; } catch { /* a broken entry draws a new founder */ }
  return randomFounder();
}
const keep = (f: Founder): void => { try { localStorage.setItem(KEY, JSON.stringify(f)); } catch { /* private mode */ } };

/** The founder's face anywhere in the game. */
export const founderFace = (f: Founder): string => portrait(f.name, { woman: f.woman, face: f.face });

const PERK_ICON: Record<Perk | DirectorPerk, string> = {
  seller: '<path d="M4 13l4-4 3 2 5-5 4 4-7 7-3-2-3 3z" fill="currentColor" opacity=".25"/><path d="M3 12l5-5 3 2 4-4M21 12l-4-4M8 16l2 2M11 14l2 2M14 12l2 2M5 15l5 5 9-9" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>',
  trader: '<path d="M3 19h18" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/><path d="M4 15l5-5 4 3 7-7" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/><path d="M15 6h5v5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>',
  frugal: '<circle cx="12" cy="12" r="8" fill="currentColor" opacity=".2"/><circle cx="12" cy="12" r="8" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M14.5 9.2c-.6-.8-1.5-1.2-2.5-1.2-1.4 0-2.5.8-2.5 2s1.1 1.6 2.5 2 2.5.8 2.5 2-1.1 2-2.5 2c-1 0-1.9-.4-2.5-1.2M12 6.5v11" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>',
  lineman: '<path d="M7 21h10M12 3v18M6 6.5h12M7.5 10.5h9" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/><path d="M7 6.5V4.5M17 6.5V4.5M8.5 10.5v-2M15.5 10.5v-2" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><path d="M2.5 8c3 1.5 6 1 9.5-1.5 3.5 2.5 6.5 3 9.5 1.5" fill="none" stroke="currentColor" stroke-width="1.2" opacity=".6"/>',
  banker: '<path d="M3 9l9-5 9 5z" fill="currentColor" opacity=".25"/><path d="M3 9l9-5 9 5zM5.5 9v8M10 9v8M14 9v8M18.5 9v8M3 20h18M4 17h16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>',
  dealer: '<path d="M4 13l4-4 3 2 5-5 4 4-7 7-3-2-3 3z" fill="currentColor" opacity=".25"/><path d="M3 12l5-5 3 2 4-4M21 12l-4-4M8 16l2 2M11 14l2 2M14 12l2 2M5 15l5 5 9-9" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>',
  pioneer: '<path d="M3 19c3 0 4-3 5.5-7h7c1.5 4 2.5 7 5.5 7z" fill="currentColor" opacity=".25"/><path d="M3 19c3 0 4-3 5.5-7h7c1.5 4 2.5 7 5.5 7" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/><path d="M9.5 9C10.5 6 11 4.5 12 4.5S13.5 6 14.5 9" fill="none" stroke="currentColor" stroke-width="1.5" stroke-dasharray="2 2.2" stroke-linecap="round"/>',
  engineer: '<path d="M12 2l3 6h-2l2 5h-2l2 5H9l2-5H9l2-5H9z" fill="currentColor" opacity=".25"/><path d="M7 21h10M12 18v3M12 3L8 18h8z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path d="M9.6 12h4.8M10.6 8h2.8" stroke="currentColor" stroke-width="1.4"/>',
};
const perkIcon = (p: Perk | DirectorPerk): string => `<svg viewBox="0 0 24 24" aria-hidden="true">${PERK_ICON[p]}</svg>`;
const DIE = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="3.5" width="17" height="17" rx="3.5" fill="currentColor" opacity=".18"/><rect x="3.5" y="3.5" width="17" height="17" rx="3.5" fill="none" stroke="currentColor" stroke-width="1.6"/><circle cx="8.5" cy="8.5" r="1.5" fill="currentColor"/><circle cx="15.5" cy="8.5" r="1.5" fill="currentColor"/><circle cx="12" cy="12" r="1.5" fill="currentColor"/><circle cx="8.5" cy="15.5" r="1.5" fill="currentColor"/><circle cx="15.5" cy="15.5" r="1.5" fill="currentColor"/></svg>';
const ARROW = (d: string) => `<svg viewBox="0 0 10 16" aria-hidden="true"><path d="${d}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

/** The founder block for the title card. Returns its markup and a function that wires it up once it is in the page. */
export function founderPicker(): { html: string; mount(root: HTMLElement): void; value(): Founder } {
  let f = storedFounder();
  const html = loc`<div class="founder"><span class="cap"><span class="p-fsp">You, the founder</span><span class="p-dso">You, the managing director</span></span>
    <div class="frow"><div class="fface"><button type="button" class="farr" data-f="prev" title="Another face">${ARROW('M7 2L2 8l5 6')}</button><span class="fpic"></span><button type="button" class="farr" data-f="next" title="Another face">${ARROW('M3 2l5 6-5 6')}</button></div>
      <div class="fmain"><input id="f-name" maxlength="28" autocomplete="off" spellcheck="false" aria-label="Your name">
      </div>
      <button type="button" class="fdie" data-f="dice" title="Let the dice decide: name, face and background">${DIE}</button></div>
    </div>
    <div class="bg p-fsp"><span class="cap">Your background</span><div class="perks" role="radiogroup" aria-label="Your background">${PERK_IDS.map((p) => `<button type="button" role="radio" class="perk" data-perk="${p}">${perkIcon(p)}<b>${PERKS[p].label}</b></button>`).join('')}</div><em class="fabout"></em></div>
    <div class="bg p-dso"><span class="cap">Your background</span><div class="perks" role="radiogroup" aria-label="Your background">${DIRECTOR_IDS.map((p) => `<button type="button" role="radio" class="perk" data-gperk="${p}">${perkIcon(p)}<b>${DIRECTORS[p].label}</b></button>`).join('')}</div><em class="fabout"></em></div>`;
  let root: HTMLElement | undefined;
  const paint = (): void => {
    if (!root) return;
    root.querySelector('.fpic')!.innerHTML = founderFace(f);
    const input = root.querySelector<HTMLInputElement>('#f-name')!; if (input.value !== f.name) input.value = f.name;
    root.querySelectorAll<HTMLElement>('[data-perk]').forEach((b) => { const on = b.dataset.perk === f.perk; b.classList.toggle('on', on); b.setAttribute('aria-checked', String(on)); });
    root.querySelectorAll<HTMLElement>('[data-gperk]').forEach((b) => { const on = b.dataset.gperk === f.grid; b.classList.toggle('on', on); b.setAttribute('aria-checked', String(on)); });
    root.querySelector('.p-fsp .fabout')!.textContent = PERKS[f.perk].about; root.querySelector('.p-dso .fabout')!.textContent = DIRECTORS[f.grid ?? 'lineman'].about;
    keep(f);
  };
  return {
    html,
    mount(el) {
      root = el.querySelector<HTMLElement>('.iright') ?? undefined; if (!root) return;
      root.addEventListener('click', (e) => {
        const t = e.target as HTMLElement; const perk = t.closest<HTMLElement>('[data-perk]')?.dataset.perk as Perk | undefined;
        if (perk) { f = { ...f, perk }; paint(); return; }
        const grid = t.closest<HTMLElement>('[data-gperk]')?.dataset.gperk as DirectorPerk | undefined; if (grid) { f = { ...f, grid }; paint(); return; }
        const act = t.closest<HTMLElement>('[data-f]')?.dataset.f; if (!act) return;
        if (act === 'dice') f = randomFounder();
        else {
          // Step through the faces of one look, then of the other, so a name the game misreads can still get the right face.
          const at = (f.woman ? 0 : FACES) + f.face; const n = (at + (act === 'next' ? 1 : -1) + 2 * FACES) % (2 * FACES);
          f = { ...f, woman: n < FACES, face: n % FACES };
        }
        paint();
      });
      const input = root.querySelector<HTMLInputElement>('#f-name')!;
      input.addEventListener('keydown', (e) => e.stopPropagation());
      input.addEventListener('input', () => {
        const name = input.value.replace(/\s+/g, ' ').slice(0, 28); const w = knownWoman(name);
        f = { ...f, name, ...(w !== undefined ? { woman: w } : {}) }; root!.querySelector('.fpic')!.innerHTML = founderFace(f); keep(f);
      });
      paint();
    },
    value() { const name = f.name.trim() || randomFounder().name; return { ...f, name }; },
  };
}
