// Game tooltips. Every hover hint in the game uses one look: a dark plaque with a gold rim, chamfered corners and a gem,
// never the browser's own grey box. Elements keep writing `title="..."` (or `data-tip`); the titles are moved to data-tip
// as soon as they appear, so the browser never shows its own tooltip, and one plaque follows the pointer instead.
// A short lead ("Grid value: medium. Peak loading...") becomes the plaque's title line in Fraunces.
import './tooltip.css';

// Hover intent: a plaque only shows once the pointer has rested on a hint, so sweeping across the UI stays quiet.
const SHOW_MS = 650;  // rest before the first plaque
const WARM_MS = 300;  // rest before the next one, when a plaque was showing a moment ago
const WARM_FOR = 900; // how long after a plaque closes the shorter wait applies
const STILL_PX = 4;   // movement below this counts as resting

/** Title line and body from one hint: a short first clause before ": " or ". " leads, the rest is the body. */
export function splitTip(text: string): { head?: string; body: string } {
  const m = /^(.{2,34}?)(?::\s|\.\s)(.+)$/s.exec(text.trim());
  if (!m) return { body: text.trim() };
  const body = m[2].trim(); return { head: m[1].trim(), body: body.charAt(0).toUpperCase() + body.slice(1) };
}

/** Moves native titles (and SVG <title> children) to data-tip, so only the game's plaque ever shows. */
function adopt(el: Element): void {
  const t = el.getAttribute('title');
  if (t !== null) {
    el.removeAttribute('title'); if (t.trim()) el.setAttribute('data-tip', t);
    if (!el.getAttribute('aria-label') && !el.textContent?.trim() && t.trim()) el.setAttribute('aria-label', t);
  }
  if (el instanceof SVGElement && el.tagName !== 'title') { const st = Array.from(el.children).find((c) => c.tagName === 'title'); if (st) { el.setAttribute('data-tip', st.textContent ?? ''); st.remove(); } }
}
function adoptAll(root: ParentNode): void {
  if (root instanceof Element) adopt(root);
  root.querySelectorAll('[title]').forEach(adopt);
  root.querySelectorAll('svg title').forEach((st) => { const p = st.parentElement; if (p && p.tagName !== 'svg') { p.setAttribute('data-tip', st.textContent ?? ''); st.remove(); } });
}

let started = false;
export function initTooltips(): void {
  if (started) return; started = true;
  const tip = document.createElement('div'); tip.className = 'gtip'; tip.setAttribute('role', 'tooltip'); tip.hidden = true; document.body.appendChild(tip);
  let target: Element | null = null; let px = 0, py = 0; let timer = 0; let lastHidden = 0; let shownText = '';

  adoptAll(document.body);
  new MutationObserver((list) => {
    for (const m of list) {
      if (m.type === 'attributes') { if (m.target instanceof Element && m.target.hasAttribute('title')) adopt(m.target); continue; }
      m.addedNodes.forEach((n) => { if (n instanceof Element) adoptAll(n); });
    }
  }).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['title'] });

  const place = (): void => {
    const r = tip.getBoundingClientRect(); const W = window.innerWidth, H = window.innerHeight; const m = 8;
    let x = px + 14, y = py + 20;
    if (x + r.width > W - m) x = Math.max(m, px - r.width - 10);
    if (y + r.height > H - m) y = Math.max(m, py - r.height - 12);
    tip.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
  };
  const paint = (text: string): void => {
    if (text === shownText && !tip.hidden) return; shownText = text;
    const { head, body } = splitTip(text); tip.replaceChildren();
    if (head) { const b = document.createElement('b'); b.textContent = head; tip.appendChild(b); }
    const s = document.createElement('span'); s.textContent = body; tip.appendChild(s);
  };
  const hide = (): void => { clearTimeout(timer); if (!tip.hidden) lastHidden = performance.now(); tip.hidden = true; target = null; shownText = ''; };
  const show = (el: Element): void => { const text = el.getAttribute('data-tip'); if (!text) { hide(); return; } paint(text); tip.hidden = false; place(); };
  const pick = (el: Element | null): Element | null => { const t = el?.closest('[data-tip],[title]') ?? null; if (t) adopt(t); return t?.getAttribute('data-tip') ? t : null; };

  let restX = 0, restY = 0;
  const wait = (): void => {
    clearTimeout(timer);
    const ms = performance.now() - lastHidden < WARM_FOR ? WARM_MS : SHOW_MS;
    timer = window.setTimeout(() => { if (target && target.isConnected) show(target); }, ms);
  };
  const consider = (el: Element | null, moved: boolean): void => {
    const t = pick(el);
    // The same hint on a freshly re-rendered element counts as the same: keep the plaque (or the wait for it) going.
    const same = t === target || (!!t && !!target && t.getAttribute('data-tip') === target.getAttribute('data-tip'));
    if (same) { target = t; if (!t) return; if (!tip.hidden) show(t); else if (moved) wait(); return; }
    // A different hint (or none): close the plaque at once and wait for the pointer to rest again.
    hide(); target = t;
    if (t) wait();
  };
  document.addEventListener('pointermove', (e) => {
    px = e.clientX; py = e.clientY;
    const moved = Math.abs(px - restX) > STILL_PX || Math.abs(py - restY) > STILL_PX; if (moved) { restX = px; restY = py; }
    consider(e.target as Element, moved); if (!tip.hidden) place();
  }, { passive: true, capture: true });
  document.addEventListener('pointerdown', () => hide(), { capture: true });
  document.addEventListener('pointerleave', () => hide());
  window.addEventListener('blur', () => hide()); window.addEventListener('wheel', () => hide(), { passive: true });
  // Panels re-render several times a second: when the hovered element is replaced, find what is under the pointer now.
  window.setInterval(() => { if (target && !target.isConnected) consider(document.elementFromPoint(px, py), false); }, 120);
}
