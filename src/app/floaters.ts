// Map feedback: what the company earned and what just happened rises from the town it happened in, then fades.
// Calm by design: income is gathered per town and shown at most every few seconds, fewer towns at the faster speeds.
import { loc } from '../i18n/i18n.ts';
import { NEWS } from './newsText.ts';
import { ASSETS, TOWNS, type AssetType } from '../sim/data.ts';
import { COMPANY_COLORS } from './mapview.ts';
import type { Snapshot } from './protocol.ts';
import { css, esc, mwOf } from './ui.ts';

type Where = (id: string) => { x: number; y: number } | undefined;
interface Float { el: HTMLElement; town: string; born: number; life: number; dy: number; lift: number; ring?: boolean }

const money = (kr: number) => { const a = Math.abs(kr); return a >= 1e6 ? loc`${(a / 1e6).toFixed(1)} Mkr` : loc`${Math.round(a / 1000)} kkr`; };
/** Least wall time between two rounds of income figures, ms. */
const ROUND_MS = 2600;
/** Smallest monthly result worth showing, kr. */
const MIN_KR = 5000;

export function createFloaters(map: HTMLElement, where: Where, speed: () => number, coin: () => void = () => {}): { update(s: Snapshot): void; clear(): void } {
  const layer = document.createElement('div'); layer.id = 'floaters'; layer.setAttribute('aria-hidden', 'true'); map.appendChild(layer);
  const live: Float[] = []; let raf = 0;
  // Memory of the last snapshot, to see what changed.
  let lastHour = -1; let monthKey = -1; let perfAt: Record<string, number> = {}; let perfYear = 0;
  let mw: Record<string, number> = {}; let bat: Record<string, number> = {}; let tenderSeen: Record<string, number> = {};
  /** Income gathered since the last round, per town; and when the last round went up. */
  let pending: Record<string, number> = {}; let lastRound = 0;

  const frame = (): void => {
    const now = performance.now();
    for (let i = live.length - 1; i >= 0; i--) {
      const f = live[i]; const k = (now - f.born) / f.life;
      if (k >= 1) { f.el.remove(); live.splice(i, 1); continue; }
      const p = where(f.town); if (!p) continue;
      // Ease up quickly, then hang and fade.
      const rise = 1 - Math.pow(1 - Math.min(1, k * 1.6), 3);
      if (f.ring) { f.el.style.transform = `translate(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px) translate(-50%, -50%)`; f.el.style.opacity = String(1 - k); continue; }
      f.el.style.transform = `translate(${p.x.toFixed(1)}px, ${(p.y - f.lift - f.dy - rise * 30).toFixed(1)}px) translate(-50%, -100%)`;
      f.el.style.opacity = String(k < 0.08 ? k / 0.08 : k > 0.7 ? Math.max(0, (1 - k) / 0.3) : 1);
    }
    raf = live.length ? requestAnimationFrame(frame) : 0;
  };
  const add = (town: string, html: string, cls: string, life = 2600, ring?: string): void => {
    // Several notes from one town stack upwards instead of covering each other.
    const stack = live.filter((f) => !f.ring && f.town === town && performance.now() - f.born < f.life * 0.7).length;
    const el = document.createElement('div'); el.className = `floater ${cls}`; el.innerHTML = html; layer.appendChild(el);
    live.push({ el, town, born: performance.now(), life, dy: stack * 22, lift: 16 });
    if (ring) {
      const r = document.createElement('div'); r.className = 'floater-ring'; r.style.setProperty('--c', ring); layer.appendChild(r);
      live.push({ el: r, town, born: performance.now(), life: 1400, dy: 0, lift: 0, ring: true });
    }
    if (!raf) raf = requestAnimationFrame(frame);
  };
  const clear = (): void => { for (const f of live) f.el.remove(); live.length = 0; pending = {}; };

  const townSum = (s: Snapshot, id: string, key: 'thisYear' | 'lastYear') => { const p = s.player.perf?.[id]; return p ? (Object.keys(p) as AssetType[]).reduce((n, a) => n + (p[a]?.[key] ?? 0), 0) : 0; };
  const townOf = (text: string) => TOWNS.find((t) => text.includes(` in ${t.name}`) || text.includes(` i ${t.name}`))?.id;

  function reset(s: Snapshot): void {
    clear(); monthKey = s.year * 12 + s.month; perfYear = s.year; lastRound = 0;
    perfAt = Object.fromEntries(TOWNS.map((t) => [t.id, townSum(s, t.id, 'thisYear')]));
    mw = Object.fromEntries(s.towns.map((t) => [t.id, t.mwByCompany.player ?? 0]));
    bat = Object.fromEntries(s.towns.map((t) => [t.id, t.holdings.player?.battery ?? 0]));
    tenderSeen = Object.fromEntries((s.tenders ?? []).map((t) => [`${t.market}:${t.key}`, t.year]));
  }

  function update(s: Snapshot): void {
    if (s.hour < lastHour || lastHour < 0) { reset(s); lastHour = s.hour; return; }
    lastHour = s.hour;
    const v = speed(); const running = v > 0;
    if (!s.player.manual) { reset(s); return; }

    // 1. Income: what each town earned since the last month start, gathered until a round is due.
    const key = s.year * 12 + s.month;
    if (key !== monthKey) {
      const newYear = s.year !== perfYear;
      for (const t of TOWNS) {
        const now = townSum(s, t.id, 'thisYear');
        // Across New Year, last year's figure holds what was earned up to 31 December.
        const delta = newYear ? townSum(s, t.id, 'lastYear') - (perfAt[t.id] ?? 0) + now : now - (perfAt[t.id] ?? 0);
        perfAt[t.id] = now; if (Math.abs(delta) > 1) pending[t.id] = (pending[t.id] ?? 0) + delta;
      }
      monthKey = key; perfYear = s.year;
    }
    const due = performance.now() - lastRound > ROUND_MS;
    if (due && Object.keys(pending).length && running) {
      // At Month speed only the five biggest movers, at Year speed the top three, so the map never turns into a ticker.
      const top = v >= 4000 ? 3 : v >= 700 ? 5 : 10;
      const list = Object.entries(pending).filter(([, kr]) => Math.abs(kr) >= MIN_KR).sort((a, b) => Math.abs(b[1]) - Math.abs(a[1])).slice(0, top);
      for (const [id, kr] of list) add(id, `${kr < 0 ? '−' : '+'}${money(kr)}`, kr < 0 ? 'loss' : 'gain');
      if (list.some(([, kr]) => kr > 0) && v <= 720) coin();
      pending = {}; lastRound = performance.now();
    }

    // 2. What happened: megawatts coming online, batteries connected, customers lost, tenders won.
    for (const t of s.towns) {
      const now = t.mwByCompany.player ?? 0; const was = mw[t.id] ?? 0; const b = t.holdings.player?.battery ?? 0; const wasB = bat[t.id] ?? 0;
      if (b > wasB) add(t.id, loc`<b>${mwOf(b - wasB)} battery online</b>`, 'event', 3600, 'var(--amber)');
      const smallUp = now - was - (b - wasB) * ASSETS.battery.mw;
      if (smallUp > 0.05) add(t.id, loc`<b>+${smallUp.toFixed(smallUp < 1 ? 1 : 0)} MW online</b>`, 'event', 3400, 'var(--green)');
      mw[t.id] = now; bat[t.id] = b;
    }
    for (const e of s.events ?? []) {
      if (e.kind !== 'loss') continue;
      const m = NEWS.moved.exec(e.text) ?? NEWS.soldTown.exec(e.text); if (!m) continue;
      const town = townOf(e.text); if (!town) continue;
      const rival = s.companies.find((c) => c.name === m[1]); const col = rival ? css(COMPANY_COLORS[rival.id] ?? 0x999999) : 'var(--red)';
      add(town, `<b>${m[2] ? loc`−${m[2]} MW` : loc('Sold')}</b> <span class="to"><i style="background:${col}"></i>${esc(m[1])}</span>`, 'lost', 4200, col);
    }
    for (const t of s.tenders ?? []) {
      const k = `${t.market}:${t.key}`; if (tenderSeen[k] === t.year) continue; tenderSeen[k] = t.year;
      const me = t.offers.find((o) => o.company === 'player'); if (!me || me.offeredMw < 0.01) continue;
      let town = t.market === 'local' ? t.key : undefined;
      if (!town) {
        // A zone tender rises from the town with most of the player's megawatts in that zone.
        const inZone = TOWNS.filter((x) => x.zone === t.key); const best = inZone.map((x) => ({ id: x.id, mw: s.towns.find((y) => y.id === x.id)?.mwByCompany.player ?? 0 })).sort((a, b) => b.mw - a.mw)[0];
        town = best?.id ?? inZone[0]?.id;
      }
      if (!town) continue;
      const what = t.market === 'winter' ? loc`winter reserve ${t.key}` : loc('local market');
      if (me.wonMw > 0.01) add(town, loc`<b>Won ${me.wonMw.toFixed(1)} MW</b> <span>${what}</span>`, 'event won', 4400, 'var(--amber)');
      else add(town, loc`<b>Lost the tender</b> <span>${what}</span>`, 'lost', 4000);
    }
  }
  return { update, clear };
}
