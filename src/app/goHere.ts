// "Walk in" beside the picked town's dot on the map: one press from the map into the town close-up.
import { loc } from '../i18n/i18n.ts';
import type { MapView } from './mapview.ts';
import { icon } from './ui.ts';

export function createGoHere(host: HTMLElement, map: MapView, can: () => string | undefined, go: (id: string) => void): void {
  const el = document.createElement('button'); el.id = 'gohere'; el.type = 'button'; el.hidden = true;
  el.innerHTML = loc`${icon('town')}<span>Walk in</span>`; el.title = loc('Walk into the town (Enter)');
  host.appendChild(el);
  el.addEventListener('pointerdown', (e) => { e.stopPropagation(); const id = can(); if (id) go(id); });
  const frame = (): void => {
    const id = can(); const p = id ? map.screenOf(id) : undefined;
    el.hidden = !p;
    // Right of the dot, level with it: town names sit above or below the dot, so the side stays clear.
    if (id && p) el.style.transform = `translate(${(p.x + map.dotRadius(id) + 9).toFixed(1)}px, ${p.y.toFixed(1)}px) translate(0, -50%)`;
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}
