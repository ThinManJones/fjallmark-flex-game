// A small plaque beside Fjällkraft's dam on the map: how full the reservoir is, and a door into the dam dialog.
import { loc } from '../i18n/i18n.ts';
import { BACKBONE } from '../sim/data.ts';
import { waterWord } from './dam.ts';
import { hydroState, nearDam, townNames } from './dsoHydro.ts';
import type { Snapshot } from './protocol.ts';

type Where = (x: number, y: number) => { x: number; y: number } | undefined;

export function createDamBadge(map: HTMLElement, where: Where, open: () => void): { update(s: Snapshot): void } {
  const el = document.createElement('button'); el.id = 'dambadge'; el.type = 'button'; el.title = loc("Fjällkraft's dam: the reservoir and the dispatch chief");
  el.innerHTML = loc('<span class="gauge"><i></i></span><span class="txt"><small>Reservoir</small><b></b></span><em class="ping" hidden></em>');
  map.appendChild(el);
  el.addEventListener('pointerdown', (e) => { e.stopPropagation(); open(); });
  const fill = el.querySelector<HTMLElement>('.gauge i')!, word = el.querySelector<HTMLElement>('b')!, ping = el.querySelector<HTMLElement>('.ping')!, head = el.querySelector<HTMLElement>('small')!; let lastTip = '';
  const frame = (): void => {
    const src = BACKBONE.source; const p = where(src.x, src.y);
    // Hung below the dam, so the map's top edge and its chips never cover it.
    if (p) el.style.transform = `translate(${p.x.toFixed(1)}px, ${(p.y + 26).toFixed(1)}px) translate(-50%, 0)`;
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
  return {
    update(s: Snapshot): void {
      const g = s.role === 'dso' ? s.grid : undefined;
      if (g) {
        const near = nearDam(g); const states = near.map((t) => hydroState(t, s)); const count = (k: string) => states.filter((x) => x === k).length;
        const offer = count('offer'), taken = count('booked') + count('running');
        fill.style.height = `${Math.round((s.hydro?.level ?? near[0]?.hydro.water ?? 0.5) * 100)}%`; head.textContent = loc('Hydro'); word.textContent = offer ? loc('Book now') : count('running') ? loc`Runs in ${taken}` : taken ? loc`${taken} booked` : loc('From June');
        ping.hidden = !near.some((t, i) => states[i] === 'offer' && t.winterPeak > 0.97); const tip = loc`Fjällkraft hydro: reaches the three towns closest to the dam, ${townNames(near)}. Book it from June to October`; if (tip !== lastTip) { lastTip = tip; el.title = tip; }
        return;
      }
      const h = s.hydro; if (!h) return; head.textContent = loc('Reservoir');
      fill.style.height = `${Math.round(h.level * 100)}%`; word.textContent = waterWord(h.water);
      // A gold mark while there is something to collect at the dam: a hint of the bid, an open hedge, a spring flood to soak up, or a dry winter's call to save water.
      ping.hidden = !(s.player.manual && (h.hedgeOffer !== undefined || (h.hint && s.month >= 5 && s.month <= 9) || (h.flood?.on && !h.flood.block) || (h.dry?.on && !h.dry.block)));
    },
  };
}
