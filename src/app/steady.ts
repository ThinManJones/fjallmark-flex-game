// Dialogs open centred on the screen, then hold their top edge for as long as they stay open. Panels redraw several times a
// second and their content can grow or shrink (a new candidate, another page, a longer line): a dialog that stayed centred
// would slide up and down with it. Now only its bottom edge moves, and the top moves up only when the bottom would leave the screen.
const OVERLAYS = '.modal, #markets, #research, #finance, #portfolio, #postmortem, #guide, #report, #summary';
const EDGE = 8;

export function steadyDialogs(): void {
  const held = new Map<HTMLElement, number>(); const watched = new WeakSet<Element>();
  const sheetOf = (root: HTMLElement) => root.querySelector<HTMLElement>(':scope > .sheet, :scope > div') ?? undefined;
  const place = (root: HTMLElement, fresh: boolean): void => {
    const s = sheetOf(root); if (!s) return; const h = s.offsetHeight; if (!h) return; const room = window.innerHeight;
    let top = held.get(root); if (fresh || top === undefined) top = Math.max(EDGE, Math.round((room - h) / 2));
    if (top + h > room - EDGE) top = Math.max(EDGE, room - EDGE - h);
    held.set(root, top); root.style.alignItems = 'start'; root.style.alignContent = 'start'; root.style.paddingTop = `${top}px`;
  };
  const sizes = new ResizeObserver((entries) => { for (const e of entries) { const root = (e.target as HTMLElement).parentElement; if (root && held.has(root)) place(root, false); } });
  const watchSheet = (root: HTMLElement) => { const s = sheetOf(root); if (s && !watched.has(s)) { watched.add(s); sizes.observe(s); } };
  const isOpen = (root: HTMLElement) => getComputedStyle(root).display !== 'none';
  const check = (root: HTMLElement): void => {
    if (isOpen(root)) { if (!held.has(root)) { root.style.paddingTop = '0'; place(root, true); } watchSheet(root); }
    else if (held.has(root)) { held.delete(root); root.style.alignItems = ''; root.style.alignContent = ''; root.style.paddingTop = ''; }
  };
  const roots = () => [...document.querySelectorAll<HTMLElement>(OVERLAYS)];
  // Opening is a class change on the overlay; a redraw replaces the sheet inside it.
  new MutationObserver((list) => {
    const touched = new Set<HTMLElement>();
    for (const m of list) { const t = m.target as HTMLElement; const root = t.matches?.(OVERLAYS) ? t : undefined; if (root) touched.add(root); }
    touched.forEach(check);
  }).observe(document.body, { subtree: true, attributes: true, attributeFilter: ['class', 'style', 'hidden'], childList: true });
  window.addEventListener('resize', () => { for (const r of roots()) if (held.has(r)) place(r, true); });
}
