// The map of Fjällmark: the standard hand-made one, or a random one drawn from a map number.
// A world is applied by rewriting TOWNS, HUBS, BACKBONE, WORLD and GEO in place, so every module that imported them sees the new map.
// The simulation only reads the towns; positions, coasts and rivers are for the map painter.
import { loc } from '../i18n/i18n.ts';
import * as D from './data.ts';
import { Rng } from './rng.ts';
import { coastValue, mountainMask } from '../app/terrain.ts';

export interface WorldDef { seed: number; towns: D.TownSpec[]; hubs: D.HubSpec[]; backbone: typeof D.BACKBONE; zoneBorderY: number; geo: D.Geo }
type Pt = { x: number; y: number };

const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x)) as T;
const STANDARD: WorldDef = { seed: 0, towns: clone(D.TOWNS), hubs: clone(D.HUBS), backbone: clone(D.BACKBONE), zoneBorderY: D.WORLD.zoneBorderY, geo: clone(D.GEO) };
let current = 0;

/** The map now in use: 0 for the standard map, otherwise the random map's number. */
export const currentMap = (): number => current;

function setGeo(g: D.Geo): void { for (const k of Object.keys(D.GEO)) delete (D.GEO as unknown as Record<string, unknown>)[k]; Object.assign(D.GEO, clone(g)); }
export function applyWorld(w: WorldDef): void {
  D.TOWNS.splice(0, D.TOWNS.length, ...clone(w.towns)); D.HUBS.splice(0, D.HUBS.length, ...clone(w.hubs));
  Object.assign(D.BACKBONE, clone(w.backbone)); D.WORLD.zoneBorderY = w.zoneBorderY; setGeo(w.geo); current = w.seed;
}
/** Switch to a map: 0 (or nothing) is the standard map. Cheap when the map is already in use. */
export function useMap(seed = 0): void { seed = Math.max(0, Math.floor(seed) || 0); if (seed === current) return; applyWorld(seed ? generateWorld(seed) : STANDARD); }
/** A fresh random map number, 1 to 99 999. */
export const randomMapNumber = (): number => 1 + Math.floor(Math.random() * 99_999);

// ---------- names ----------
const PRE = ['Björk', 'Tall', 'Gran', 'Ek', 'Ask', 'Al', 'Lind', 'Asp', 'Sjö', 'Älv', 'Fors', 'Berg', 'Ny', 'Norr', 'Sör', 'Väst', 'Öst', 'Hed', 'Sand', 'Lång', 'Kall', 'Ljus', 'Hög', 'Röd', 'Silver', 'Kvarn', 'Hammar', 'Kopp', 'Järn', 'Vit', 'Svart', 'Ren', 'Ulv', 'Björn', 'Örn', 'Tran', 'Hjort', 'Sol', 'Myr', 'Grå', 'Gull', 'Fager', 'Bred', 'Klar', 'Rönn', 'Hassel', 'Lönn', 'Ström', 'Säl', 'Varg', 'Sik', 'Lax', 'Furu', 'Hav', 'Skog'];
const SUF = {
  coast: ['hamn', 'vik', 'sund', 'näs', 'strand', 'udden', 'fjärd', 'kil', 'viken', 'bukt'],
  island: ['ö', 'holm', 'skär', 'ön'],
  river: ['fors', 'å', 'ström', 'bro', 'älv', 'forsen', 'åker'],
  inland: ['by', 'lid', 'dal', 'torp', 'mo', 'ås', 'berg', 'sjö', 'hed', 'köping', 'stad', 'tuna', 'bruk', 'heden', 'malm'],
};

// ---------- geometry ----------
const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);
function segDist(p: Pt, a: Pt, b: Pt): number { const dx = b.x - a.x, dy = b.y - a.y; const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1))); return Math.hypot(p.x - a.x - dx * t, p.y - a.y - dy * t); }
const polyDist = (p: Pt, pts: [number, number][]) => { let d = 1e9; for (let i = 1; i < pts.length; i++) d = Math.min(d, segDist(p, { x: pts[i - 1][0], y: pts[i - 1][1] }, { x: pts[i][0], y: pts[i][1] })); return d; };

/** A random map. The same number always gives the same map. */
export function generateWorld(seed: number): WorldDef {
  const before = clone(D.GEO);
  try {
    for (let attempt = 0; attempt < 40; attempt++) { const w = tryWorld(seed, attempt); if (w) return w; }
    throw new Error(loc`no map could be drawn for number ${seed}`);
  } finally { setGeo(before); }
}

function tryWorld(seed: number, attempt: number): WorldDef | undefined {
  const rng = new Rng((seed * 7919 + attempt * 104_729 + 17) >>> 0);
  const r = (a: number, b: number) => a + (b - a) * rng.next();
  const ri = (a: number, b: number) => Math.floor(r(a, b + 1));
  const pick = <T>(xs: readonly T[]): T => xs[Math.floor(rng.next() * xs.length)];
  const shuffle = <T>(xs: T[]): T[] => { for (let i = xs.length - 1; i > 0; i--) { const j = Math.floor(rng.next() * (i + 1)); [xs[i], xs[j]] = [xs[j], xs[i]]; } return xs; };

  // ---- Coasts: the south is always sea; the west, the east or both may be too. Mountains rise away from the sea, always in the north.
  const layout = pick(['west', 'west', 'east', 'east', 'both', 'south'] as const);
  const coast: D.Geo['coast'] = []; const edges: { kind: 'west' | 'east' | 'south'; at: (u: number) => Pt; out: Pt }[] = [];
  if (layout === 'west' || layout === 'both') {
    const X0 = layout === 'both' ? r(170, 250) : r(200, 320), t = r(-0.25, 0.18);
    coast.push({ a: 1, b: -t, c: -X0 + 500 * t }); const n = Math.hypot(1, t);
    edges.push({ kind: 'west', at: (u) => { const y = 380 + u * 480; return { x: X0 + t * (y - 500), y }; }, out: { x: -1 / n, y: t / n } });
  }
  { const Y0 = layout === 'south' ? r(790, 850) : r(820, 890), s = r(-0.12, 0.12);
    coast.push({ a: s, b: -1, c: Y0 - 800 * s }); const n = Math.hypot(1, s);
    edges.push({ kind: 'south', at: (u) => { const x = 220 + u * 1160; return { x, y: Y0 + s * (x - 800) }; }, out: { x: -s / n, y: 1 / n } }); }
  if (layout === 'east' || layout === 'both') {
    const X1 = layout === 'both' ? r(1350, 1430) : r(1290, 1400), t = r(-0.18, 0.25);
    coast.push({ a: -1, b: t, c: X1 - 500 * t }); const n = Math.hypot(1, t);
    edges.push({ kind: 'east', at: (u) => { const y = 380 + u * 480; return { x: X1 + t * (y - 500), y }; }, out: { x: 1 / n, y: -t / n } });
  }
  const side = layout === 'west' ? pick(['ne', 'ne', 'n'] as const) : layout === 'east' ? pick(['nw', 'nw', 'n'] as const) : layout === 'both' ? 'n' : pick(['n', 'ne', 'nw'] as const);
  const mountain = side === 'n' ? { x: r(700, 900), y: r(390, 440), dx: r(-0.0002, 0.0002), dy: -r(0.0019, 0.0024) }
    : { x: r(700, 900), y: r(380, 460), dx: (side === 'ne' ? 1 : -1) * r(0.0009, 0.0012), dy: -r(0.0008, 0.0011) };
  const bays: D.Geo['bays'] = []; const fjords: D.Geo['fjords'] = []; const islands: D.Geo['islands'] = [];
  for (let i = 0, n = ri(1, layout === 'south' ? 3 : 2); i < n; i++) {
    const e = pick(edges); const p = e.at(r(0.1, 0.9)); const R = r(90, 165); const k = r(-0.35, 0.2);
    bays.push({ x: p.x + e.out.x * R * k, y: p.y + e.out.y * R * k, sx: r(0.8, 1.2), sy: r(0.8, 1.2), r: R });
  }
  for (let i = 0, n = ri(0, 2); i < n; i++) {
    const e = pick(edges); const p = e.at(r(0.15, 0.85)); const a = Math.atan2(-e.out.y, -e.out.x) + r(-0.45, 0.45);
    fjords.push({ ox: p.x + e.out.x * 70, oy: p.y + e.out.y * 70, ux: Math.cos(a), uy: Math.sin(a), len: r(300, 440), w: r(20, 32), amp: r(8, 28), ph: r(0, 600), per: r(60, 110), slope: r(-0.12, 0.12), off: 0 });
  }
  // An island town off the south coast in most maps, and a few small islands.
  const south = edges.find((e) => e.kind === 'south')!;
  const islandTown = rng.next() < 0.65 ? (() => { const p = south.at(r(0.2, 0.8)); const d = r(115, 150); return { x: p.x + south.out.x * d, y: p.y + south.out.y * d }; })() : undefined;
  if (islandTown) islands.push({ x: islandTown.x, y: islandTown.y, r: r(46, 58) });
  for (let i = 0, n = ri(0, 2); i < n; i++) { const e = pick(edges); const p = e.at(r(0.05, 0.95)); const d = r(70, 190); islands.push({ x: p.x + e.out.x * d, y: p.y + e.out.y * d, r: r(18, 34) }); }

  const geo: D.Geo = { salt: 1 + ((seed * 13 + attempt) % 9973), coast, capeR: r(230, 360), bays, fjords, islands, mountain, rivers: [], dam: { x: 0, y: 0 }, reservoir: { x: 0, y: 0 }, roads: [], wind: { sites: [], yard: { x: 0, y: 0 }, via: { x: 0, y: 0 }, feed: { x: 0, y: 0 } }, labelAbove: [] };
  setGeo(geo);
  const land = (p: Pt) => coastValue(p.x, p.y);
  const zb = Math.round(r(380, 440));

  // ---- Substations and towns. Three towns in the north (FM3) round one substation, seven in the south (FM4) round two.
  const inBounds = (p: Pt) => p.x > 100 && p.x < 1500 && p.y > 95 && p.y < 950;
  const findSpot = (ok: (p: Pt) => boolean, box: [number, number, number, number], tries = 400): Pt | undefined => { for (let i = 0; i < tries; i++) { const p = { x: r(box[0], box[1]), y: r(box[2], box[3]) }; if (ok(p)) return p; } return undefined; };
  const solid = (p: Pt, m = 80) => inBounds(p) && land(p) > m && mountainMask(p.x, p.y) < 0.5;
  const H1 = findSpot((p) => solid(p), [380, 1220, 210, zb - 70]); if (!H1) return undefined;
  const Hb = findSpot((p) => solid(p), [300, 1300, zb + 90, 760]); if (!Hb) return undefined;
  const Hc = findSpot((p) => solid(p) && dist(p, Hb) > 400 && dist(p, Hb) < 760, [250, 1350, zb + 90, 800]); if (!Hc) return undefined;
  const [H2, H3] = dist(Hb, H1) <= dist(Hc, H1) ? [Hb, Hc] : [Hc, Hb];
  const hubsAt = [H1, H2, H3];
  const towns: (Pt & { hub: number; island?: boolean })[] = [];
  const fm3 = (p: Pt) => p.y < zb - 70, fm4 = (p: Pt) => p.y > zb + 70;
  const free = (p: Pt) => towns.every((t) => dist(t, p) > 140 && (Math.abs(t.y - p.y) > 60 || Math.abs(t.x - p.x) > 190)) && hubsAt.every((h) => dist(h, p) > 70);
  if (islandTown) { if (!fm4(islandTown) || !inBounds(islandTown) || islandTown.y > 960) return undefined; const hub = dist(islandTown, H2) < dist(islandTown, H3) ? 1 : 2; if (dist(islandTown, hubsAt[hub]) > 360) return undefined; towns.push({ ...islandTown, hub, island: true }); }
  const want = [3, 4, 3];
  for (let h = 0; h < 3; h++) {
    const H = hubsAt[h];
    while (towns.filter((t) => t.hub === h).length < want[h]) {
      let found: Pt | undefined;
      for (let i = 0; i < 300 && !found; i++) {
        const a = r(0, Math.PI * 2), d = r(110, 290); const p = { x: H.x + Math.cos(a) * d, y: H.y + Math.sin(a) * d };
        if (!inBounds(p) || land(p) < 28 || mountainMask(p.x, p.y) > 0.55 || !free(p)) continue;
        if (h === 0 ? !fm3(p) : !fm4(p)) continue;
        if (h > 0 && dist(p, hubsAt[3 - h]) < dist(p, H)) continue; // a southern town hangs on the nearer southern substation
        found = p;
      }
      if (!found) return undefined;
      towns.push({ ...found, hub: h });
    }
  }
  if (!towns.every((t) => t.island || land(t) > 20)) return undefined;

  // ---- Rivers: two big ones from the mountains to the sea, smaller ones joining them, and short tributaries.
  const toSea = (head: Pt, target: Pt, k: 0 | 1, join = false): D.Geo['rivers'][number] | undefined => {
    const L = dist(head, target); const n = Math.max(4, Math.round(L / 85)); const ph = r(0, 6), amp = r(25, 60);
    const nx = -(target.y - head.y) / L, ny = (target.x - head.x) / L; const pts: [number, number][] = [];
    for (let i = 0; i <= n; i++) {
      const u = i / n; const o = amp * Math.sin(u * Math.PI * r(1.2, 2.2) + ph) * Math.sin(Math.PI * u) + r(-18, 18) * Math.sin(Math.PI * u);
      const p = { x: head.x + (target.x - head.x) * u + nx * o, y: head.y + (target.y - head.y) * u + ny * o };
      // Keep clear of towns and substations: the river passes by, not through.
      for (const s of [...towns, ...hubsAt]) { const d = dist(p, s); if (d < 62) { const f = (62 - d) / Math.max(1, d); p.x += (p.x - s.x) * f; p.y += (p.y - s.y) * f; } }
      pts.push([Math.round(p.x), Math.round(p.y)]);
      if (!join && i > 1 && land(p) < -45) break; // reached the sea
    }
    if (!join && land({ x: pts[pts.length - 1][0], y: pts[pts.length - 1][1] }) > -20) return undefined;
    return { k, pts };
  };
  const mouthOn = (avoid?: Pt) => { for (let i = 0; i < 60; i++) { const e = pick(edges); const p = e.at(r(0.05, 0.95)); const q = { x: p.x + e.out.x * 160, y: p.y + e.out.y * 160 }; if (!avoid || dist(q, avoid) > 380) return q; } return undefined; };
  const topHead = (avoidX?: number): Pt => { let best: Pt = { x: 800, y: -170 }, bv = -1; for (let i = 0; i < 24; i++) { const x = r(150, 1450); if (avoidX !== undefined && Math.abs(x - avoidX) < 380) continue; const v = mountainMask(x, 60) + r(0, 0.35); if (v > bv) { bv = v; best = { x, y: -170 }; } } return best; };
  const rivers: D.Geo['rivers'] = [];
  const h0 = topHead(); const m0 = mouthOn(); if (!m0) return undefined;
  const main = toSea(h0, m0, 0); if (!main) return undefined; rivers.push(main);
  const sideHead = (): Pt => side === 'ne' && layout !== 'east' && layout !== 'both' ? { x: 1820, y: r(260, 520) } : side === 'nw' && layout !== 'west' && layout !== 'both' ? { x: -220, y: r(260, 520) } : topHead(h0.x);
  const m1 = mouthOn({ x: main.pts[main.pts.length - 1][0], y: main.pts[main.pts.length - 1][1] });
  const second = m1 ? toSea(sideHead(), m1, 0) : undefined; if (second) rivers.push(second);
  const midOf = (rv: D.Geo['rivers'][number]) => { const i = Math.floor(rv.pts.length * r(0.3, 0.6)); return { x: rv.pts[i][0], y: rv.pts[i][1] }; };
  for (let i = 0, n = ri(1, 2); i < n; i++) { const tgt = midOf(pick(rivers)); const head = { x: tgt.x + r(-520, 520), y: -200 }; const rv = toSea(head, tgt, 1, true); if (rv) rivers.push(rv); }
  for (let i = 0, n = ri(3, 5), guard = 0; i < n && guard < 40; guard++) {
    const tgt = midOf(pick(rivers)); const a = r(0, Math.PI * 2), d = r(170, 300); const head = { x: tgt.x + Math.cos(a) * d, y: tgt.y + Math.sin(a) * d };
    if (land(head) < 70) continue; const rv = toSea(head, tgt, 1, true); if (!rv || rv.pts.some(([x, y]) => land({ x, y }) < 0)) continue; rv.k = 2; rivers.push(rv); i++;
  }
  // The hydro dam sits where the first river leaves the high ground, near the top of the map.
  let dam: Pt | undefined, reservoir: Pt | undefined;
  for (let i = 1; i < main.pts.length; i++) {
    const [ax, ay] = main.pts[i - 1], [bx, by] = main.pts[i];
    if (ay < 95 && by >= 95) { const u = (95 - ay) / (by - ay); dam = { x: ax + (bx - ax) * u, y: 95 }; const back = Math.max(0, i - 2); reservoir = { x: (main.pts[back][0] + ax) / 2, y: Math.max(-60, (main.pts[back][1] + ay) / 2) }; break; }
  }
  if (!dam || !reservoir || dam.x < 160 || dam.x > 1440) return undefined;
  geo.rivers = rivers; geo.dam = { x: Math.round(dam.x), y: dam.y }; geo.reservoir = { x: Math.round(reservoir.x), y: Math.round(reservoir.y) };

  // ---- What each town is like, which decides its name and the close-up drawn for it.
  const near = (p: Pt) => { let v = 1e9; for (let i = 0; i < 12; i++) { const a = (i / 12) * Math.PI * 2; v = Math.min(v, land({ x: p.x + Math.cos(a) * 100, y: p.y + Math.sin(a) * 100 })); } return v; };
  const kind = towns.map((t) => t.island ? 'island' : near(t) < 0 ? 'coast' : rivers.some((rv) => rv.k < 2 && polyDist(t, rv.pts) < 70) ? 'river' : 'inland') as ('island' | 'coast' | 'river' | 'inland')[];

  // ---- Town sizes come from the standard towns of the same zone, shuffled and varied a little; the island takes the smallest.
  const std = STANDARD.towns;
  const north = shuffle(std.filter((t) => t.zone === 'FM3'));
  const southArch = std.filter((t) => t.zone === 'FM4'); const smallest = southArch.reduce((a, b) => (b.peakMw < a.peakMw ? b : a));
  const hotspotArch = southArch.find((t) => t.hotspot);
  const southIdx = towns.map((_, i) => i).filter((i) => towns[i].hub > 0);
  const arch: D.TownSpec[] = new Array(towns.length);
  let pool = southArch.slice();
  const take = (a: D.TownSpec, i: number) => { arch[i] = a; pool = pool.filter((x) => x !== a); };
  for (const i of southIdx) if (kind[i] === 'island') take(smallest, i);
  if (hotspotArch && pool.includes(hotspotArch)) { const c = shuffle(southIdx.filter((i) => !arch[i] && kind[i] === 'coast')); const i = c[0] ?? shuffle(southIdx.filter((j) => !arch[j]))[0]; if (i !== undefined) take(hotspotArch, i); }
  shuffle(pool.slice()).forEach((a) => { const i = southIdx.find((j) => !arch[j]); if (i !== undefined) take(a, i); });
  towns.forEach((t, i) => { if (t.hub === 0) arch[i] = north.pop()!; });

  // ---- Ids in the usual order (north first, then the nearer southern substation), names and close-ups.
  const order = towns.map((_, i) => i).sort((a, b) => towns[a].hub - towns[b].hub || arch[b].peakMw - arch[a].peakMw);
  const used = new Set<string>(['Fjällkraft', 'Fjordflex', 'Voltbjörn', ...STANDARD.towns.map((t) => t.name)]); const usedPre = new Set<string>();
  const nameFor = (k: (typeof kind)[number]): string => {
    for (let i = 0; i < 400; i++) { const p = pick(PRE), s = pick(SUF[k]); const n = p + s; if (usedPre.has(p) || p.toLowerCase().endsWith(s) || used.has(n) || /(.)\1\1/.test(n.toLowerCase())) continue; used.add(n); usedPre.add(p); return n; }
    return `${pick(PRE)}by ${used.size}`;
  };
  const SCENES = { coast: shuffle(['T05', 'T08', 'T03', 'T06', 'T02']), river: shuffle(['T01', 'T07']), inland: shuffle(['T09', 'T07', 'T01']) };
  const used2: Record<string, number> = { coast: 0, river: 0, inland: 0 };
  const jitter = (n: number, cap: number) => Math.max(1, Math.min(cap, n + (rng.next() < 0.3 ? -1 : rng.next() < 0.45 ? 1 : 0)));
  const specs: D.TownSpec[] = order.map((i, n) => {
    const t = towns[i], a = arch[i], k = kind[i];
    const peak = Math.round(a.peakMw * r(0.88, 1.12)); const limit = Math.max(peak + 3, Math.round(peak * (a.limitMw / a.peakMw) * r(0.96, 1.04)));
    const scene = k === 'island' ? 'T10' : a.sites.industry >= 2 && a.peakMw >= 100 ? 'T04' : SCENES[k][used2[k]++ % SCENES[k].length];
    return {
      id: `T${String(n + 1).padStart(2, '0')}`, x: Math.round(t.x), y: Math.round(t.y), name: nameFor(k), zone: t.hub === 0 ? 'FM3' : 'FM4', hub: `H${t.hub + 1}`,
      peakMw: peak, limitMw: limit, growth: Math.round(a.growth * r(0.8, 1.2) * 1000) / 1000, ...(a.hotspot ? { hotspot: true } : {}), scene,
      sites: { industry: a.sites.industry, freezer: jitter(a.sites.freezer, 8), genset: a.sites.genset, heatpump: jitter(a.sites.heatpump, 10), ev: jitter(a.sites.ev, 8) },
    };
  });
  const hubs: D.HubSpec[] = hubsAt.map((h, i) => {
    const mine = specs.filter((t) => t.hub === `H${i + 1}`); const nearest = mine.reduce((a, b) => (dist(b, h) < dist(a, h) ? b : a));
    return { id: `H${i + 1}`, x: Math.round(h.x), y: Math.round(h.y), name: `${nearest.name} regional`, zone: i === 0 ? 'FM3' : 'FM4', limitMw: Math.round((mine.reduce((s, t) => s + t.peakMw, 0) * r(1.25, 1.5)) / 10) * 10 };
  });
  const sum = (f: (t: D.TownSpec) => boolean) => specs.filter(f).reduce((s, t) => s + t.peakMw, 0);
  const backbone = { source: { id: 'TS', name: loc('Fjällkraft hydro'), x: Math.round(dam.x - 15), y: 95 }, path: ['TS', 'H1', 'H2', 'H3'],
    limitsMw: [Math.round(sum(() => true) * 1.25 / 10) * 10, Math.round(sum((t) => t.zone === 'FM4') * 1.29 / 10) * 10, Math.round(sum((t) => t.hub === 'H3') * 1.45 / 10) * 10] };

  // ---- Roads to the two nearest towns, a ferry to the island, a wind farm on a ridge and one at sea, and label sides.
  const isle = specs.find((t) => t.scene === 'T10' && towns[order[specs.indexOf(t)]].island);
  const roads = new Map<string, [string, string]>();
  for (const t of specs) { if (t === isle) continue; for (const u of specs.filter((u) => u !== t && u !== isle).sort((a, b) => dist(a, t) - dist(b, t)).slice(0, 2)) { const key = [t.id, u.id].sort().join(); roads.set(key, [t.id, u.id]); } }
  geo.roads = [...roads.values()];
  if (isle) { const m = specs.filter((t) => t !== isle).reduce((a, b) => (dist(b, isle) < dist(a, isle) ? b : a)); geo.ferry = [isle.id, m.id]; }
  const clear = (p: Pt, d: number) => [...specs, ...hubs].every((s) => dist(s, p) > d);
  const farm = findSpot((p) => land(p) > 110 && mountainMask(p.x, p.y) > 0.15 && mountainMask(p.x, p.y) < 0.65 && clear(p, 130), [200, 1400, 150, 850], 600)
    ?? findSpot((p) => land(p) > 90 && clear(p, 100), [150, 1450, 120, 900], 600);
  const sites: [number, number, boolean][] = [];
  if (farm) {
    for (const [dx, dy] of [[-30, 8], [0, -10], [32, 8], [4, 40], [56, -26]]) sites.push([Math.round(farm.x + dx), Math.round(farm.y + dy), false]);
    const town = specs.filter((t) => t !== isle).reduce((a, b) => (dist(b, farm) < dist(a, farm) ? b : a)); const L = dist(town, farm);
    const yard = { x: Math.round(farm.x + ((town.x - farm.x) / L) * 60), y: Math.round(farm.y + ((town.y - farm.y) / L) * 60) };
    const via = { x: Math.round((yard.x + town.x) / 2 + r(-25, 25)), y: Math.round((yard.y + town.y) / 2 + r(-25, 25)) };
    geo.wind = { sites, yard, via, feed: { x: town.x, y: town.y } };
  } else { const t = specs[0]; geo.wind = { sites, yard: { x: t.x + 40, y: t.y - 40 }, via: { x: t.x + 20, y: t.y - 20 }, feed: { x: t.x, y: t.y } }; }
  for (let i = 0; i < 30; i++) { const p = south.at(r(0.1, 0.9)); const q = { x: p.x + south.out.x * 110, y: p.y + south.out.y * 110 }; if (land(q) < -40 && clear(q, 120) && geo.islands.every((is) => dist(is, q) > is.r + 60)) { for (const [dx, dy] of [[-40, 0], [0, 23], [40, 3], [-15, 60], [30, 50]]) sites.push([Math.round(q.x + dx), Math.round(q.y + dy), true]); break; } }
  geo.labelAbove = specs.filter((t) => specs.some((u) => u !== t && Math.abs(u.x - t.x) < 140 && u.y - t.y > 0 && u.y - t.y < 100)).map((t) => t.id);

  return { seed, towns: specs, hubs, backbone, zoneBorderY: zb, geo };
}
