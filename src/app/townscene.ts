/**
 * The town close-up: a painted top-down scene of one town, with every customer site, battery plot and meeting place as a clickable lot.
 * The static town is painted once per show() (and again for snow); each frame adds ownership, progress, glow, light and a little motion.
 */
import type { TownSpec } from '../sim/data.ts';
import { SCENE_H, SCENE_W, type Lot, type LotKind, type LotState, type SceneState, type SiteAsset, type TownLayout } from './townTypes.ts';

type RGB = [number, number, number];
const rgba = (c: RGB, a = 1) => `rgba(${Math.round(c[0])},${Math.round(c[1])},${Math.round(c[2])},${a})`;
const mix = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const shade = (c: RGB, f: number): RGB => (f > 0 ? mix(c, [255, 255, 255], f) : mix(c, [0, 0, 0], -f));
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const hexRgb = (h: string): RGB => { const s = h.replace('#', ''); const n = parseInt(s.length === 3 ? s.split('').map((x) => x + x).join('') : s.slice(0, 6), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };

function hash(str: string): number { let h = 2166136261; for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
function seeded(seed: number): () => number {
  let s = (seed >>> 0) || 0x9e3779b9;
  return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
}

// ---------- palette (shared with the world map's painted look) ----------
const MEADOW: RGB = [150, 176, 98], LUSH: RGB = [126, 166, 88], DRY: RGB = [176, 178, 110], GARDEN: RGB = [138, 176, 96];
const CONIFER: RGB = [46, 88, 64], CONIFER_LIT: RGB = [98, 138, 82], BROADLEAF: RGB = [86, 130, 64], BROADLEAF_LIT: RGB = [146, 178, 92];
const ROAD: RGB = [150, 146, 136], ROAD_EDGE: RGB = [98, 94, 84], LANE: RGB = [226, 216, 190], PAVING: RGB = [214, 204, 180], GRAVEL: RGB = [184, 174, 150];
const ASPHALT: RGB = [104, 108, 110], YARD: RGB = [190, 176, 140];
const SEA_TURQ: RGB = [124, 194, 182], SEA_TEAL: RGB = [70, 146, 160], SEA_BLUE: RGB = [40, 98, 132], SAND: RGB = [214, 198, 150], STONE: RGB = [160, 156, 146];
const SNOW: RGB = [244, 246, 248], SNOW_SHADE: RGB = [196, 210, 230];
const ROOFS: RGB[] = [[180, 80, 60], [168, 70, 58], [199, 86, 63], [201, 143, 78], [111, 125, 132], [140, 154, 146], [214, 199, 162], [180, 80, 60]];
const SHADOW = 'rgba(24,32,30,0.30)';
const CHROME = '#141d1c';
/** The painting runs this far past the scene on every side, so a host of any shape shows countryside instead of bars. */
const EXT = 320;
/** The part of the scene the view is fitted to: all lots, with a little air. */
const FOCUS = { x: 40, y: 60, w: 1520, h: 900 };

// ---------- layout ----------
const SIZE: Record<string, [number, number]> = {
  industry: [230, 150], freezer: [156, 70], heatpump: [150, 100], ev: [110, 72],
  substation: [170, 120], plot: [100, 75], gridoffice: [120, 80], townhall: [140, 95], sports: [240, 150], square: [110, 95], church: [90, 70],
};
interface Item { key: string; kind: LotKind | 'square' | 'church'; asset?: SiteAsset; slot?: number; w: number; h: number; x: number; y: number }
interface Row { y: number; h: number; w: number; items: Item[] }
class Pack {
  rows: Row[] = [];
  constructor(public x0: number, public y0: number, public x1: number, public y1: number, public role: string) {}
  place(it: Item): boolean {
    const G = 16; const W = this.x1 - this.x0, H = this.y1 - this.y0; const row = this.rows[this.rows.length - 1];
    if (row && row.w + G + it.w <= W && row.y + Math.max(row.h, it.h) <= H) { it.x = row.w + G; row.w += G + it.w; row.h = Math.max(row.h, it.h); row.items.push(it); return true; }
    const y = row ? row.y + row.h + G : 0;
    if (it.w > W || y + it.h > H) return false;
    it.x = 0; this.rows.push({ y, h: it.h, w: it.w, items: [it] }); return true;
  }
  /** Centre the rows in the block and each item in its row. */
  finish(): Item[] {
    const G = 16; const W = this.x1 - this.x0, H = this.y1 - this.y0; const out: Item[] = [];
    const total = this.rows.reduce((n, r) => n + r.h, 0) + G * Math.max(0, this.rows.length - 1);
    const spare = H - total; const gapY = this.rows.length > 1 ? G + Math.min(26, spare / (this.rows.length - 1)) : G; const used = this.rows.reduce((n, r) => n + r.h, 0) + gapY * Math.max(0, this.rows.length - 1);
    let y = this.y0 + (H - used) / 2;
    for (const r of this.rows) {
      const extra = W - r.w; const gx = r.items.length > 1 ? Math.min(30, extra / (r.items.length - 1)) : 0; const rw = r.w + gx * (r.items.length - 1);
      let x = this.x0 + (W - rw) / 2;
      for (const it of r.items) { it.x = x; it.y = y + (r.h - it.h) / 2; x += it.w + 16 + gx; out.push(it); }
      y += r.h + gapY;
    }
    return out;
  }
}
interface Plan {
  spec: TownSpec; seed: number; coastal: boolean; mirror: boolean;
  /** Road centre lines: N-S roads at xs[1..3], E-W roads at ys[1..2]; main street is ys[1], main cross street xs[2]. */
  xs: number[]; ys: number[]; bottom: number;
  lots: Lot[]; deco: Item[]; blocks: Pack[]; industryKind: Record<number, string>;
}
const planCache = new Map<string, Plan>();
const isCoastal = (spec: TownSpec) => /hamn|skärö|gråvik/i.test(spec.name);

function plan(spec: TownSpec): Plan {
  const hit = planCache.get(spec.id); if (hit) return hit;
  const seed = hash(spec.id + spec.name); const rnd = seeded(seed);
  const coastal = isCoastal(spec); const mirror = rnd() < 0.5;
  const j = () => (rnd() - 0.5) * 50, k = () => (rnd() - 0.5) * 30;
  const xs = [60, 430 + j(), 800 + j(), 1170 + j(), 1540];
  const bottom = coastal ? 840 : 940;
  const ys = coastal ? [80, 345 + k(), 600 + k(), bottom] : [80, 372 + k(), 655 + k(), bottom];
  const M = 20; const blocks: Record<string, Pack> = {};
  const role = (r: number, c: number) => (r === 0 && c === 3 ? 'grid' : c === 3 || (r === 2 && c === 2) ? 'industrial' : (r === 1 && (c === 1 || c === 2)) ? 'centre' : 'homes');
  for (let r = 0; r < 3; r++) for (let c = 0; c < 4; c++) {
    blocks[`${r},${c}`] = new Pack(c === 0 ? 60 : xs[c] + M, r === 0 ? 80 : ys[r] + M, c === 3 ? 1540 : xs[c + 1] - M, r === 2 ? bottom : ys[r + 1] - M, role(r, c));
  }
  const prefs: Record<string, string[]> = {
    substation: ['0,3'], gridoffice: ['0,3', '0,2'], plot: ['0,3', '1,3'], square: ['1,1'], townhall: ['1,1', '1,2'], church: ['0,2', '1,2', '0,1'],
    sports: coastal ? ['0,0', '0,1'] : ['2,0', '2,1'],
    industry: ['1,3', '2,3', '2,2'],
    freezer: coastal ? ['2,2', '2,3', '2,1', '1,2', '1,3'] : ['2,3', '2,2', '1,2', '2,1', '1,3'],
    ev: ['1,2', '2,1', '1,1', '0,2', '2,2', '1,0'],
    heatpump: ['0,0', '0,1', '1,0', '2,0', '2,1', '0,2', '1,1'],
  };
  const items: Item[] = [];
  const put = (it: Item) => {
    const order = [...(prefs[it.asset ?? it.kind] ?? []), ...Object.keys(blocks)];
    for (const b of order) if (blocks[b].place(it)) { items.push(it); return; }
    // Nothing had room: shrink a little and try again (never happens with the shipped towns).
    it.w *= 0.85; it.h *= 0.85; for (const b of order) if (blocks[b].place(it)) { items.push(it); return; }
  };
  const mk = (kind: Item['kind'], key: string, asset?: SiteAsset, slot?: number): Item => { const [w, h] = SIZE[asset ?? kind]; return { key, kind, asset, slot, w, h, x: 0, y: 0 }; };
  put(mk('substation', 'substation')); put(mk('gridoffice', 'gridoffice'));
  for (let i = 0; i < 3; i++) put(mk('plot', `plot:${i}`));
  put(mk('square', 'square')); put(mk('townhall', 'townhall')); put(mk('church', 'church')); put(mk('sports', 'sports'));
  for (const a of ['industry', 'freezer', 'ev', 'heatpump'] as SiteAsset[]) for (let i = 0; i < spec.sites[a]; i++) put(mk('site', `${a}:${i}`, a, i));
  const placed = Object.values(blocks).flatMap((b) => b.finish());
  const fx = (x: number, w: number) => (mirror ? SCENE_W - x - w : x);
  for (const it of placed) it.x = fx(it.x, it.w);
  if (mirror) { for (const b of Object.values(blocks)) { const a = SCENE_W - b.x1, z = SCENE_W - b.x0; b.x0 = a; b.x1 = z; } xs.reverse(); for (let i = 0; i < xs.length; i++) xs[i] = SCENE_W - xs[i]; }
  const lots: Lot[] = []; const deco: Item[] = []; const industryKind: Record<number, string> = {};
  for (const it of placed) {
    if (it.kind === 'square' || it.kind === 'church') { deco.push(it); continue; }
    lots.push({ id: it.key, kind: it.kind as LotKind, asset: it.asset, slot: it.slot, x: Math.round(it.x), y: Math.round(it.y), w: Math.round(it.w), h: Math.round(it.h) });
    if (it.asset === 'industry') industryKind[it.slot!] = ['sawmill', 'paper', 'dairy', 'foundry'][(seed + it.slot! * 7) % 4];
  }
  const p: Plan = { spec, seed, coastal, mirror, xs, ys, bottom, lots, deco, blocks: Object.values(blocks), industryKind };
  planCache.set(spec.id, p); return p;
}

/** The lots of one town, the same every time for the same town. */
export function layoutTown(spec: TownSpec): TownLayout { return { spec, lots: plan(spec).lots.map((l) => ({ ...l })) }; }

// ---------- static painting ----------
interface Painted { canvas: HTMLCanvasElement; lights: [number, number, number][]; chimneys: [number, number][]; mainPath: [number, number][]; crossPath: [number, number][]; boats: [number, number][] }

/** Smooth wobble for a road: a few low sine terms from the seed. */
function wobble(rnd: () => number): (t: number) => number { const a = rnd() * 6, b = rnd() * 6, A = 4 + rnd() * 5, B = 2 + rnd() * 3; return (t) => Math.sin(t / 210 + a) * A + Math.sin(t / 97 + b) * B; }

function paintTown(p: Plan, R: number, snow: boolean): Painted {
  const cv = document.createElement('canvas'); cv.width = Math.round((SCENE_W + 2 * EXT) * R); cv.height = Math.round((SCENE_H + 2 * EXT) * R);
  const g = cv.getContext('2d')!; g.scale(R, R); g.translate(EXT, EXT); g.lineCap = 'round'; g.lineJoin = 'round';
  const rnd = seeded(p.seed ^ 0x5bd1e995);
  const S = (c: RGB, amt = 0.72) => (snow ? mix(c, SNOW, amt) : c);
  const lights: [number, number, number][] = []; const chimneys: [number, number][] = []; const boats: [number, number][] = [];
  const shoreY = (x: number) => p.bottom + 34 + Math.sin(x / 130 + p.seed) * 10 + Math.sin(x / 47) * 4;

  // Ground: meadow with soft patches.
  g.fillStyle = rgba(S(MEADOW, 0.86)); g.fillRect(-EXT, -EXT, SCENE_W + 2 * EXT, SCENE_H + 2 * EXT);
  // Fields out in the countryside, beyond the town.
  const FIELDS: RGB[] = [[168, 188, 106], [216, 202, 132], [206, 186, 124], [124, 162, 90], [188, 192, 122]];
  for (let i = 0; i < 46; i++) {
    const x = -EXT + rnd() * (SCENE_W + 2 * EXT), y = -EXT + rnd() * (SCENE_H + 2 * EXT), w = 120 + rnd() * 160, h = 80 + rnd() * 110;
    if (x + w > 20 && x < SCENE_W - 20 && y + h > 40 && y < SCENE_H - 30) continue;
    g.fillStyle = rgba(snow ? mix(SNOW, SNOW_SHADE, rnd() * 0.4) : FIELDS[Math.floor(rnd() * FIELDS.length)], 0.8); g.save(); g.translate(x + w / 2, y + h / 2); g.rotate((rnd() - 0.5) * 0.3); roundRect(g, -w / 2, -h / 2, w, h, 6); g.fill();
    if (!snow) { g.strokeStyle = 'rgba(92,124,70,0.55)'; g.lineWidth = 3; g.stroke(); g.strokeStyle = 'rgba(255,255,255,0.08)'; g.lineWidth = 1; for (let k = -h / 2 + 8; k < h / 2; k += 8) { g.beginPath(); g.moveTo(-w / 2 + 4, k); g.lineTo(w / 2 - 4, k); g.stroke(); } }
    g.restore();
  }
  for (let i = 0; i < 380; i++) {
    const x = -EXT + rnd() * (SCENE_W + 2 * EXT), y = -EXT + rnd() * (SCENE_H + 2 * EXT), r = 30 + rnd() * 90; const c = [LUSH, DRY, MEADOW, GARDEN][Math.floor(rnd() * 4)];
    g.fillStyle = rgba(snow ? (rnd() < 0.5 ? SNOW_SHADE : SNOW) : c, snow ? 0.22 : 0.28); g.beginPath(); g.ellipse(x, y, r, r * (0.5 + rnd() * 0.4), rnd() * 3, 0, Math.PI * 2); g.fill();
  }
  // Built-up blocks: gardens for homes, gravel for industry, paving in the centre.
  for (const b of p.blocks) {
    const c = b.role === 'industrial' ? YARD : b.role === 'grid' ? GRAVEL : b.role === 'centre' ? PAVING : GARDEN;
    g.fillStyle = rgba(S(c, b.role === 'homes' ? 0.8 : 0.55), b.role === 'homes' ? 0.55 : 0.5); roundRect(g, b.x0 - 6, b.y0 - 6, b.x1 - b.x0 + 12, b.y1 - b.y0 + 12, 14); g.fill();
  }
  // Water for coastal towns, with a sand rim.
  if (p.coastal) {
    const X0 = -EXT - 10, X1 = SCENE_W + EXT + 10, YB = SCENE_H + EXT + 10;
    g.beginPath(); g.moveTo(X0, YB); for (let x = X0; x <= X1; x += 10) g.lineTo(x, shoreY(x) - 6); g.lineTo(X1, YB); g.closePath(); g.fillStyle = rgba(S(SAND, 0.5)); g.fill();
    g.beginPath(); g.moveTo(X0, YB); for (let x = X0; x <= X1; x += 10) g.lineTo(x, shoreY(x)); g.lineTo(X1, YB); g.closePath();
    const wg = g.createLinearGradient(0, p.bottom + 20, 0, SCENE_H + 120); wg.addColorStop(0, rgba(snow ? mix(SEA_TURQ, SNOW_SHADE, 0.4) : SEA_TURQ)); wg.addColorStop(0.35, rgba(SEA_TEAL)); wg.addColorStop(1, rgba(SEA_BLUE)); g.fillStyle = wg; g.fill();
    g.strokeStyle = 'rgba(240,246,240,0.55)'; g.lineWidth = 1.6; g.beginPath(); for (let x = X0; x <= X1; x += 10) { if (x === X0) g.moveTo(x, shoreY(x) + 3); else g.lineTo(x, shoreY(x) + 3); } g.stroke();
    for (let i = 0; i < 70; i++) { const x = -EXT + rnd() * (SCENE_W + 2 * EXT), y = p.bottom + 70 + rnd() * 300; g.strokeStyle = 'rgba(230,244,240,0.25)'; g.lineWidth = 1.2; g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + 9, y - 3, x + 18, y); g.stroke(); }
  }
  // Forest round the edges and in clumps, drawn after roads so crowns overhang them.
  const roadsH: [number, number][][] = []; const roadsV: [number, number][][] = [];
  for (let i = 1; i <= 2; i++) { const w = wobble(rnd); const pts: [number, number][] = []; for (let x = -EXT - 20; x <= SCENE_W + EXT + 20; x += 20) pts.push([x, p.ys[i] + w(x)]); roadsH.push(pts); }
  for (let i = 1; i <= 3; i++) { const w = wobble(rnd); const pts: [number, number][] = []; const end = p.coastal ? p.bottom + 40 : SCENE_H + EXT + 20; for (let y = -EXT - 20; y <= end; y += 20) pts.push([p.xs[i] + w(y) * 0.6, y]); roadsV.push(pts); }
  const road = (pts: [number, number][], width: number, main: boolean) => {
    const line = () => { g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); };
    line(); g.strokeStyle = rgba(S(ROAD_EDGE, 0.45), 0.55); g.lineWidth = width + 5; g.stroke();
    line(); g.strokeStyle = rgba(snow ? [206, 210, 214] : main ? ROAD : LANE); g.lineWidth = width; g.stroke();
    if (main) { line(); g.setLineDash([14, 16]); g.strokeStyle = 'rgba(244,238,220,0.75)'; g.lineWidth = 1.6; g.stroke(); g.setLineDash([]); }
  };
  roadsV.forEach((pts, i) => road(pts, i === 1 ? 22 : 17, i === 1));
  roadsH.forEach((pts, i) => road(pts, i === 0 ? 22 : 17, i === 0));
  // Quays where the streets meet the water.
  if (p.coastal) for (let i = 1; i <= 3; i++) {
    const x = p.xs[i]; const y = shoreY(x) - 8; g.fillStyle = SHADOW; g.fillRect(x - 34 + 4, y + 4, 68, 58);
    g.fillStyle = rgba(S(STONE, 0.4)); g.fillRect(x - 34, y, 68, 58); g.strokeStyle = 'rgba(60,58,52,0.5)'; g.lineWidth = 1; g.strokeRect(x - 34, y, 68, 58);
    for (let b = 0; b < 4; b++) { g.fillStyle = '#3b3a36'; g.beginPath(); g.arc(x - 30 + b * 20, y + 55, 1.8, 0, Math.PI * 2); g.fill(); }
    if (i !== 2) boats.push([x + 52, y + 40]);
  }
  // Power lines: from the substation north out of the scene, and one east to the industrial area.
  const sub = p.lots.find((l) => l.kind === 'substation')!;
  const pylons = (x0: number, y0: number, x1: number, y1: number) => {
    const n = Math.max(2, Math.round(Math.hypot(x1 - x0, y1 - y0) / 95)); const pts: [number, number][] = [];
    for (let i = 0; i <= n; i++) pts.push([x0 + ((x1 - x0) * i) / n, y0 + ((y1 - y0) * i) / n]);
    for (const off of [-4, 4]) { g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(x + off, y) : g.moveTo(x + off, y))); g.strokeStyle = 'rgba(40,44,46,0.55)'; g.lineWidth = 0.9; g.stroke(); }
    for (const [x, y] of pts.slice(1)) { g.fillStyle = 'rgba(24,32,30,0.25)'; g.fillRect(x - 5 + 3, y - 2 + 4, 10, 4); g.strokeStyle = '#4a4e50'; g.lineWidth = 1.6; g.beginPath(); g.moveTo(x - 6, y); g.lineTo(x + 6, y); g.moveTo(x, y - 3); g.lineTo(x, y + 3); g.stroke(); }
  };
  pylons(sub.x + sub.w * 0.3, sub.y + 10, sub.x + sub.w * 0.3 - 90, -EXT - 20);
  pylons(sub.x + sub.w * 0.7, sub.y + 10, sub.x + sub.w * 0.7 + (p.mirror ? -260 : 260), -EXT - 20);

  // Lots and decorations.
  const lotsAndDeco: { kind: string; x: number; y: number; w: number; h: number; asset?: SiteAsset; slot?: number; id: string }[] = [...p.lots, ...p.deco.map((d) => ({ kind: d.kind, x: d.x, y: d.y, w: d.w, h: d.h, id: d.key }))];
  const occupied = lotsAndDeco.map((l) => [l.x - 10, l.y - 10, l.x + l.w + 10, l.y + l.h + 10]);
  const ctx: PaintCtx = { g, rnd, snow, S, lights, chimneys };
  for (const l of lotsAndDeco) {
    if (l.kind === 'site' && l.asset === 'industry') paintIndustry(ctx, l, p.industryKind[l.slot!] ?? 'sawmill');
    else if (l.kind === 'site' && l.asset === 'freezer') paintFreezer(ctx, l);
    else if (l.kind === 'site' && l.asset === 'heatpump') paintHomes(ctx, l);
    else if (l.kind === 'site' && l.asset === 'ev') paintParking(ctx, l);
    else if (l.kind === 'substation') paintSubstation(ctx, l);
    else if (l.kind === 'plot') paintPlot(ctx, l);
    else if (l.kind === 'gridoffice') paintOffice(ctx, l);
    else if (l.kind === 'townhall') paintTownhall(ctx, l);
    else if (l.kind === 'sports') paintSports(ctx, l);
    else if (l.kind === 'square') paintSquare(ctx, l);
    else if (l.kind === 'church') paintChurch(ctx, l);
  }
  // Filler houses and trees in what is left of each block, so the town feels lived in.
  const free = (x0: number, y0: number, x1: number, y1: number) => occupied.every(([a, b, c, d]) => x1 < a || x0 > c || y1 < b || y0 > d);
  const near = (pts: [number, number][][], x: number, y: number, d: number, vertical: boolean) => pts.some((pp) => pp.some(([px, py]) => Math.abs(vertical ? px - x : py - y) < d && Math.abs(vertical ? py - y : px - x) < 20));
  const onRoad = (x: number, y: number, d: number) => near(roadsH, x, y, d, false) || near(roadsV, x, y, d, true);
  // Every lot you can click gets a faint pale rim, so it reads as a place, not scenery.
  for (const l of p.lots) { g.strokeStyle = snow ? 'rgba(70,84,96,0.4)' : 'rgba(255,252,240,0.45)'; g.lineWidth = 1.6; g.setLineDash([6, 4]); roundRect(g, l.x - 3, l.y - 3, l.w + 6, l.h + 6, 7); g.stroke(); g.setLineDash([]); }
  // Houses face the streets: a row on each side of every road, gaps where lots, crossings or water are.
  const inTown = (x: number, y: number) => x > 40 && x < SCENE_W - 40 && y > 60 && y < (p.coastal ? p.bottom + 10 : SCENE_H - 40);
  const frontage = (pts: [number, number][], vertical: boolean) => {
    let acc = 0;
    for (let i = 1; i < pts.length; i++) {
      const [ax, ay] = pts[i - 1], [bx, by] = pts[i]; const seg = Math.hypot(bx - ax, by - ay); acc += seg;
      if (acc < 30 + rnd() * 10) continue; acc = 0;
      const tx = (bx - ax) / seg, ty = (by - ay) / seg;
      for (const side of [-1, 1]) {
        const town = inTown(bx, by); if (!town && rnd() < 0.8) continue; if (rnd() < 0.15) continue;
        const along = 22 + rnd() * 9, depth = 15 + rnd() * 4; const off = 14 + depth / 2 + rnd() * 3;
        const cx = bx - ty * off * side, cy = by + tx * off * side; const w = vertical ? depth : along, h = vertical ? along : depth; const x = cx - w / 2, y = cy - h / 2;
        if (!free(x - 3, y - 3, x + w + 3, y + h + 3)) continue;
        if (vertical ? near(roadsH, cx, cy, 30, false) : near(roadsV, cx, cy, 30, true)) continue;
        if (p.coastal && y + h > shoreY(cx) - 10) continue;
        occupied.push([x - 2, y - 2, x + w + 2, y + h + 2]);
        house(ctx, x, y, w, h, ROOFS[Math.floor(rnd() * ROOFS.length)], !vertical);
        if (rnd() < 0.5) { const gx = cx - ty * side * (depth + 4), gy = cy + tx * side * (depth + 4); if (free(gx - 5, gy - 5, gx + 5, gy + 5)) tree(ctx, gx, gy, 5 + rnd() * 2.5, rnd() < 0.4); }
      }
    }
  };
  roadsH.forEach((pts) => frontage(pts, false)); roadsV.forEach((pts) => frontage(pts, true));
  // Gardens, sheds and trees in what is left inside the blocks.
  for (const b of p.blocks) {
    const n = Math.round(((b.x1 - b.x0) * (b.y1 - b.y0)) / (b.role === 'homes' ? 2600 : b.role === 'centre' ? 2600 : 5200));
    for (let i = 0; i < n * 3 && i < 300; i++) {
      const w = b.role === 'centre' ? 26 + rnd() * 14 : 20 + rnd() * 10, h = 15 + rnd() * 6; const x = b.x0 + rnd() * (b.x1 - b.x0 - w), y = b.y0 + rnd() * (b.y1 - b.y0 - h);
      if (!free(x - 4, y - 4, x + w + 4, y + h + 4) || onRoad(x + w / 2, y + h / 2, 24)) continue;
      occupied.push([x - 3, y - 3, x + w + 3, y + h + 3]);
      if (b.role === 'industrial' || b.role === 'grid' ? rnd() < 0.8 : rnd() < 0.55) { tree(ctx, x + w / 2, y + h / 2, 7 + rnd() * 4, rnd() < 0.6); continue; }
      house(ctx, x, y, w, h, ROOFS[Math.floor(rnd() * ROOFS.length)], w > h);
    }
  }
  // Forest round the edges, and a few groves in the open.
  for (let i = 0; i < 5200; i++) {
    const x = -EXT + rnd() * (SCENE_W + 2 * EXT), y = -EXT + rnd() * (SCENE_H + 2 * EXT); const edge = x < 52 || x > SCENE_W - 52 || y < 66 || (!p.coastal && y > SCENE_H - 54);
    const outside = x < -10 || x > SCENE_W + 10 || y < 20 || y > SCENE_H + 10; const grove = !edge && rnd() < 0.025;
    if (outside && rnd() < 0.25) continue;
    if (!edge && !grove) continue;
    if (p.coastal && y > shoreY(x) - 14) continue;
    if (onRoad(x, y, 18) || !free(x - 4, y - 4, x + 4, y + 4)) continue;
    tree(ctx, x, y, 7 + rnd() * 6, rnd() < 0.7);
  }
  const mainPath = roadsH[0].map(([x, y]) => [x, y] as [number, number]); const crossPath = roadsV[1].map(([x, y]) => [x, y] as [number, number]);
  return { canvas: cv, lights, chimneys, mainPath, crossPath, boats };
}

interface PaintCtx { g: CanvasRenderingContext2D; rnd: () => number; snow: boolean; S: (c: RGB, amt?: number) => RGB; lights: [number, number, number][]; chimneys: [number, number][] }
type Box = { x: number; y: number; w: number; h: number };

function roundRect(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
}
function shadowRect(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, d = 5): void { g.fillStyle = SHADOW; g.fillRect(x + d, y + d * 1.2, w, h); }
/** A gabled roof seen from above: the slope facing the north-west light is lighter. */
function gable(c: PaintCtx, x: number, y: number, w: number, h: number, col: RGB, ridgeAlong = w >= h): void {
  const { g, snow } = c; const base = snow ? mix(col, [236, 240, 244], 0.7) : col;
  shadowRect(g, x, y, w, h, Math.min(6, 2 + Math.min(w, h) * 0.12));
  if (ridgeAlong) { g.fillStyle = rgba(shade(base, 0.16)); g.fillRect(x, y, w, h / 2); g.fillStyle = rgba(shade(base, -0.2)); g.fillRect(x, y + h / 2, w, h / 2); g.strokeStyle = rgba(shade(base, 0.4)); g.lineWidth = 1; g.beginPath(); g.moveTo(x + 1, y + h / 2); g.lineTo(x + w - 1, y + h / 2); g.stroke(); }
  else { g.fillStyle = rgba(shade(base, 0.16)); g.fillRect(x, y, w / 2, h); g.fillStyle = rgba(shade(base, -0.2)); g.fillRect(x + w / 2, y, w / 2, h); g.strokeStyle = rgba(shade(base, 0.4)); g.lineWidth = 1; g.beginPath(); g.moveTo(x + w / 2, y + 1); g.lineTo(x + w / 2, y + h - 1); g.stroke(); }
  g.strokeStyle = 'rgba(40,32,28,0.5)'; g.lineWidth = 0.8; g.strokeRect(x, y, w, h);
}
function flatRoof(c: PaintCtx, x: number, y: number, w: number, h: number, col: RGB, ribs = 0): void {
  const { g, snow } = c; const base = snow ? mix(col, [238, 242, 246], 0.6) : col;
  shadowRect(g, x, y, w, h, 6); g.fillStyle = rgba(base); g.fillRect(x, y, w, h);
  g.strokeStyle = rgba(shade(base, 0.3)); g.lineWidth = 2; g.strokeRect(x + 2, y + 2, w - 4, h - 4);
  g.strokeStyle = 'rgba(40,40,40,0.45)'; g.lineWidth = 0.8; g.strokeRect(x, y, w, h);
  if (ribs) { g.strokeStyle = rgba(shade(base, -0.12)); g.lineWidth = 1; for (let i = 1; i < ribs; i++) { const xx = x + (w * i) / ribs; g.beginPath(); g.moveTo(xx, y + 3); g.lineTo(xx, y + h - 3); g.stroke(); } }
}
function house(c: PaintCtx, x: number, y: number, w: number, h: number, col: RGB, along: boolean): void {
  gable(c, x, y, w, h, col, along); c.lights.push([x + c.rnd() * w, y + c.rnd() * h, 0.7 + c.rnd() * 0.3]);
}
function tree(c: PaintCtx, x: number, y: number, r: number, conifer: boolean): void {
  const { g, snow } = c;
  g.fillStyle = 'rgba(24,34,28,0.30)'; g.beginPath(); g.ellipse(x + r * 0.45, y + r * 0.55, r, r * 0.85, 0, 0, Math.PI * 2); g.fill();
  const dark = conifer ? CONIFER : BROADLEAF, lit = conifer ? CONIFER_LIT : BROADLEAF_LIT;
  if (snow && !conifer) { g.strokeStyle = 'rgba(112,100,88,0.75)'; g.lineWidth = 1; g.beginPath(); for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2 + x; g.moveTo(x, y); g.lineTo(x + Math.cos(a) * r * 0.9, y + Math.sin(a) * r * 0.9); } g.stroke(); g.fillStyle = 'rgba(112,100,88,0.35)'; g.beginPath(); g.arc(x, y, r * 0.8, 0, Math.PI * 2); g.fill(); return; }
  g.fillStyle = rgba(dark); g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
  g.fillStyle = rgba(snow ? [236, 242, 246] : lit, snow ? 0.85 : 0.9); g.beginPath(); g.arc(x - r * 0.3, y - r * 0.3, r * 0.55, 0, Math.PI * 2); g.fill();
}
function yard(c: PaintCtx, l: Box, col: RGB, fence = true, r = 8): void {
  const { g, S } = c; g.fillStyle = rgba(S(col, 0.78)); roundRect(g, l.x, l.y, l.w, l.h, r); g.fill();
  if (fence) { g.strokeStyle = 'rgba(70,66,58,0.45)'; g.lineWidth = 1.2; g.setLineDash([3, 3]); roundRect(g, l.x + 1.5, l.y + 1.5, l.w - 3, l.h - 3, r); g.stroke(); g.setLineDash([]); }
}
function paintIndustry(c: PaintCtx, l: Box, kind: string): void {
  const { g, rnd, lights, chimneys } = c; const { x, y, w, h } = l;
  yard(c, l, kind === 'dairy' ? [196, 190, 170] : YARD);
  if (kind === 'sawmill') {
    gable(c, x + 14, y + 16, w * 0.55, h * 0.42, [168, 70, 58]);
    gable(c, x + 14, y + 22 + h * 0.42, w * 0.3, h * 0.3, [150, 110, 80]);
    // Log piles: stacked stripes.
    for (let i = 0; i < 4; i++) { const px = x + w * 0.66 + (i % 2) * 36, py = y + 18 + Math.floor(i / 2) * 44; shadowRect(g, px, py, 30, 32, 3); for (let s = 0; s < 6; s++) { g.fillStyle = rgba(c.S(s % 2 ? [150, 108, 70] : [176, 132, 88], 0.5)); g.fillRect(px, py + s * 5.3, 30, 5); } }
    chimneys.push([x + 14 + w * 0.5, y + 22]); tower(c, x + 14 + w * 0.5, y + 22, 5);
  } else if (kind === 'paper') {
    flatRoof(c, x + 12, y + 14, w * 0.62, h * 0.55, [150, 156, 160], 6);
    flatRoof(c, x + 12, y + 22 + h * 0.55, w * 0.4, h * 0.28, [176, 172, 160]);
    for (let i = 0; i < 2; i++) tank(c, x + w * 0.8 + i * 0, y + 36 + i * 52, 18, [220, 222, 218]);
    chimneys.push([x + w * 0.55, y + h * 0.75]); tower(c, x + w * 0.55, y + h * 0.75, 7);
  } else if (kind === 'dairy') {
    flatRoof(c, x + 14, y + 18, w * 0.5, h * 0.62, [232, 230, 222], 4);
    for (let i = 0; i < 3; i++) tank(c, x + w * 0.66 + i * 24, y + 38, 11, [236, 238, 236]);
    gable(c, x + w * 0.62, y + h * 0.58, w * 0.3, h * 0.3, [111, 125, 132]);
    chimneys.push([x + 26, y + 24]); tower(c, x + 26, y + 24, 4);
  } else {
    flatRoof(c, x + 12, y + 14, w * 0.7, h * 0.5, [96, 98, 102], 5);
    gable(c, x + 12, y + 20 + h * 0.5, w * 0.45, h * 0.32, [120, 88, 72]);
    for (let i = 0; i < 2; i++) { const cx = x + w * 0.86, cy = y + 30 + i * 36; chimneys.push([cx, cy]); tower(c, cx, cy, 6); }
    // Ore heaps.
    for (let i = 0; i < 2; i++) { g.fillStyle = rgba(c.S([110, 100, 96], 0.6)); g.beginPath(); g.ellipse(x + w * 0.66 + i * 26, y + h * 0.78, 14, 10, 0, 0, Math.PI * 2); g.fill(); }
  }
  // A lorry in the yard.
  lorry(c, x + w - 46, y + h - 22, rnd() < 0.5 ? [64, 104, 140] : [170, 60, 50]);
  for (let i = 0; i < 6; i++) lights.push([x + 16 + rnd() * w * 0.6, y + 16 + rnd() * h * 0.7, 1]);
}
function tower(c: PaintCtx, x: number, y: number, r: number): void {
  const { g } = c; g.fillStyle = 'rgba(24,32,30,0.32)'; g.beginPath(); g.ellipse(x + r * 2.2, y + r * 2.6, r, r * 0.8, 0.7, 0, Math.PI * 2); g.fill();
  g.fillStyle = '#7c6f66'; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill(); g.fillStyle = '#2d2724'; g.beginPath(); g.arc(x, y, r * 0.55, 0, Math.PI * 2); g.fill();
}
function tank(c: PaintCtx, x: number, y: number, r: number, col: RGB): void {
  const { g } = c; g.fillStyle = 'rgba(24,32,30,0.30)'; g.beginPath(); g.arc(x + 4, y + 5, r, 0, Math.PI * 2); g.fill();
  const gr = g.createRadialGradient(x - r * 0.35, y - r * 0.35, r * 0.1, x, y, r); gr.addColorStop(0, rgba(shade(col, 0.4))); gr.addColorStop(1, rgba(shade(col, -0.22)));
  g.fillStyle = gr; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill(); g.strokeStyle = 'rgba(40,40,40,0.45)'; g.lineWidth = 0.8; g.stroke();
}
function lorry(c: PaintCtx, x: number, y: number, cab: RGB): void {
  const { g } = c; shadowRect(g, x, y, 34, 11, 2); g.fillStyle = '#e8e6e0'; g.fillRect(x, y, 26, 11); g.fillStyle = rgba(cab); g.fillRect(x + 26, y + 1, 8, 9); g.strokeStyle = 'rgba(40,40,40,0.5)'; g.lineWidth = 0.6; g.strokeRect(x, y, 34, 11);
}
function car(g: CanvasRenderingContext2D, x: number, y: number, ang: number, col: string): void {
  g.save(); g.translate(x, y); g.rotate(ang); g.fillStyle = 'rgba(20,28,26,0.3)'; g.fillRect(-6 + 1.5, -3 + 2, 12, 6);
  g.fillStyle = col; roundRect(g, -6, -3, 12, 6, 2); g.fill(); g.fillStyle = 'rgba(30,40,50,0.55)'; g.fillRect(-1, -2.4, 3.5, 4.8); g.restore();
}
function paintFreezer(c: PaintCtx, l: Box): void {
  const { g, rnd, lights } = c; const { x, y, w, h } = l;
  yard(c, l, [150, 152, 150], false, 6);
  flatRoof(c, x + 6, y + 6, w - 12, h * 0.58, [222, 228, 232], 8);
  // Loading docks along the yard side, and refrigerated trucks.
  for (let i = 0; i < 6; i++) { g.fillStyle = '#3c4244'; g.fillRect(x + 14 + i * ((w - 30) / 6), y + 6 + h * 0.58, 10, 4); }
  for (let i = 0; i < 2; i++) if (rnd() < 0.8) lorry(c, x + 16 + i * 60 + rnd() * 10, y + h - 18, [64 + i * 60, 110, 150]);
  g.fillStyle = 'rgba(120,180,210,0.9)'; g.fillRect(x + w - 26, y + 12, 12, 8); // cooling units
  for (let i = 0; i < 3; i++) lights.push([x + 10 + rnd() * (w - 20), y + h * 0.66, 1]);
}
function paintHomes(c: PaintCtx, l: Box): void {
  const { g, rnd } = c; const { x, y, w, h } = l;
  yard(c, l, GARDEN, false, 10);
  // A lane through the middle and houses on both sides, each with a small heat pump unit.
  g.strokeStyle = rgba(c.snow ? [214, 216, 220] : LANE); g.lineWidth = 6; g.beginPath(); g.moveTo(x + 4, y + h / 2); g.lineTo(x + w - 4, y + h / 2); g.stroke();
  const n = 4; const cw = (w - 12) / n;
  for (const side of [0, 1]) for (let i = 0; i < n; i++) {
    const hw = cw * 0.66, hh = h * 0.24; const hx = x + 6 + i * cw + (cw - hw) / 2 + (rnd() - 0.5) * 4; const hy = side ? y + h / 2 + 8 : y + h / 2 - 8 - hh;
    house(c, hx, hy, hw, hh, ROOFS[Math.floor(rnd() * ROOFS.length)], true);
    g.fillStyle = '#eef0ee'; g.fillRect(hx + hw + 1, side ? hy + 2 : hy + hh - 6, 4, 4); g.strokeStyle = 'rgba(40,40,40,0.5)'; g.lineWidth = 0.5; g.strokeRect(hx + hw + 1, side ? hy + 2 : hy + hh - 6, 4, 4);
    if (rnd() < 0.5) tree(c, hx + hw * 0.5 + (rnd() - 0.5) * hw, side ? y + h - 7 : y + 7, 4.5 + rnd() * 2, rnd() < 0.4);
  }
}
function paintParking(c: PaintCtx, l: Box): void {
  const { g, rnd, lights, snow } = c; const { x, y, w, h } = l;
  g.fillStyle = rgba(snow ? [176, 180, 184] : ASPHALT); roundRect(g, x, y, w, h, 5); g.fill();
  g.strokeStyle = 'rgba(240,240,232,0.7)'; g.lineWidth = 1; const bays = 6; const bw = (w - 10) / bays;
  for (const row of [0, 1]) for (let i = 0; i <= bays; i++) { const xx = x + 5 + i * bw; const y0 = row ? y + h - 22 : y + 4; g.beginPath(); g.moveTo(xx, y0); g.lineTo(xx, y0 + 18); g.stroke(); }
  // Chargers between the rows: posts with a green light.
  for (let i = 0; i < bays; i++) { const cx = x + 5 + (i + 0.5) * bw, cy = y + h / 2; g.fillStyle = '#2c3436'; g.fillRect(cx - 2, cy - 3, 4, 6); g.fillStyle = '#7fe0a0'; g.fillRect(cx - 1, cy - 2, 2, 2); lights.push([cx, cy, 0.5]); }
  const cols = ['#c94c3c', '#e8e6e0', '#3d5f86', '#2e3336', '#8a9aa2', '#d8b04a'];
  for (const row of [0, 1]) for (let i = 0; i < bays; i++) if (rnd() < 0.55) car(g, x + 5 + (i + 0.5) * bw, row ? y + h - 13 : y + 13, Math.PI / 2, cols[Math.floor(rnd() * cols.length)]);
}
function paintSubstation(c: PaintCtx, l: Box): void {
  const { g, lights } = c; const { x, y, w, h } = l;
  yard(c, l, GRAVEL, false, 4);
  g.strokeStyle = 'rgba(60,64,66,0.8)'; g.lineWidth = 1.2; g.setLineDash([2, 2]); g.strokeRect(x + 3, y + 3, w - 6, h - 6); g.setLineDash([]);
  // Busbars and three transformers with cooling fins.
  g.strokeStyle = '#5c6264'; g.lineWidth = 1.4; for (const yy of [y + 18, y + 26]) { g.beginPath(); g.moveTo(x + 12, yy); g.lineTo(x + w - 12, yy); g.stroke(); }
  for (let i = 0; i < 3; i++) {
    const tx = x + 16 + i * ((w - 32) / 3), ty = y + 40; const tw = (w - 32) / 3 - 12;
    shadowRect(g, tx, ty, tw, 36, 4); g.fillStyle = '#8a9296'; g.fillRect(tx, ty, tw, 36); g.fillStyle = '#a7aeb2'; g.fillRect(tx + 3, ty + 3, tw - 6, 30);
    g.strokeStyle = '#6a7276'; g.lineWidth = 1; for (let f = 1; f < 6; f++) { g.beginPath(); g.moveTo(tx + 3, ty + 3 + f * 5); g.lineTo(tx + tw - 3, ty + 3 + f * 5); g.stroke(); }
    g.strokeStyle = '#5c6264'; g.lineWidth = 1; g.beginPath(); g.moveTo(tx + tw / 2, ty); g.lineTo(tx + tw / 2, y + 26); g.stroke();
  }
  flatRoof(c, x + 14, y + h - 30, 44, 22, [196, 186, 160]);
  lights.push([x + 30, y + h - 20, 1]);
}
function paintPlot(c: PaintCtx, l: Box): void {
  const { g, rnd, snow } = c; const { x, y, w, h } = l;
  g.fillStyle = rgba(snow ? [226, 230, 234] : [172, 168, 120], 0.9); roundRect(g, x, y, w, h, 4); g.fill();
  for (let i = 0; i < 14; i++) { g.fillStyle = rgba(snow ? SNOW_SHADE : [150, 150, 100], 0.4); g.beginPath(); g.ellipse(x + 8 + rnd() * (w - 16), y + 8 + rnd() * (h - 16), 6 + rnd() * 8, 3 + rnd() * 4, rnd() * 3, 0, Math.PI * 2); g.fill(); }
  // Surveyor's stakes at the corners and a gravel track in.
  g.strokeStyle = rgba(snow ? [190, 194, 198] : GRAVEL); g.lineWidth = 5; g.beginPath(); g.moveTo(x + w / 2, y + h); g.lineTo(x + w / 2, y + h * 0.62); g.stroke();
  for (const [sx, sy] of [[x + 4, y + 4], [x + w - 4, y + 4], [x + 4, y + h - 4], [x + w - 4, y + h - 4]]) { g.fillStyle = '#f2efe6'; g.fillRect(sx - 1.5, sy - 1.5, 3, 3); g.fillStyle = '#e07a3a'; g.fillRect(sx - 1.5, sy - 1.5, 3, 1.2); }
}
function paintOffice(c: PaintCtx, l: Box): void {
  const { g, lights } = c; const { x, y, w, h } = l;
  yard(c, l, GARDEN, false, 8);
  flatRoof(c, x + 10, y + 10, w * 0.6, h * 0.62, [88, 108, 112], 0);
  // Solar panels on the roof.
  g.fillStyle = '#2f4256'; for (let i = 0; i < 4; i++) g.fillRect(x + 16 + i * ((w * 0.6 - 14) / 4), y + 16, (w * 0.6 - 14) / 4 - 3, 10);
  g.fillStyle = rgba(c.snow ? [190, 194, 198] : ASPHALT); g.fillRect(x + w * 0.7, y + 8, w * 0.26, h - 16);
  car(g, x + w * 0.83, y + 22, Math.PI / 2, '#e8e6e0'); car(g, x + w * 0.83, y + 44, Math.PI / 2, '#3d5f86');
  for (let i = 0; i < 3; i++) lights.push([x + 16 + i * 18, y + h * 0.6, 1]);
}
function paintTownhall(c: PaintCtx, l: Box): void {
  const { g, lights } = c; const { x, y, w, h } = l;
  yard(c, l, PAVING, false, 6);
  gable(c, x + 12, y + 14, w - 24, h * 0.52, [88, 112, 104]);
  gable(c, x + w / 2 - 14, y + 14 + h * 0.52, 28, 22, [88, 112, 104], false);
  // Flagpole with a pennant.
  g.strokeStyle = '#e8e4da'; g.lineWidth = 1.4; g.beginPath(); g.moveTo(x + w - 14, y + h - 8); g.lineTo(x + w - 14, y + h - 30); g.stroke();
  g.fillStyle = '#e2a94b'; g.beginPath(); g.moveTo(x + w - 14, y + h - 30); g.lineTo(x + w - 2, y + h - 27); g.lineTo(x + w - 14, y + h - 24); g.fill();
  for (let i = 0; i < 5; i++) lights.push([x + 18 + i * ((w - 36) / 4), y + 20 + h * 0.2, 1]);
}
function paintSquare(c: PaintCtx, l: Box): void {
  const { g, rnd } = c; const { x, y, w, h } = l;
  g.fillStyle = rgba(c.S(PAVING, 0.5)); roundRect(g, x, y, w, h, 4); g.fill();
  g.strokeStyle = 'rgba(150,138,116,0.35)'; g.lineWidth = 0.7; for (let i = 6; i < w; i += 8) { g.beginPath(); g.moveTo(x + i, y + 2); g.lineTo(x + i, y + h - 2); g.stroke(); }
  g.fillStyle = rgba(c.snow ? [200, 214, 226] : [120, 176, 190]); g.beginPath(); g.arc(x + w / 2, y + h / 2, 11, 0, Math.PI * 2); g.fill(); g.strokeStyle = '#d8d0bc'; g.lineWidth = 2.5; g.stroke();
  // Market stalls with striped awnings.
  const awn = ['#c94c3c', '#3d6f96', '#d8b04a', '#5f8f5a'];
  for (let i = 0; i < 4; i++) { const sx = x + 8 + i * 24, sy = y + h - 22; shadowRect(g, sx, sy, 18, 12, 2); g.fillStyle = awn[i]; g.fillRect(sx, sy, 18, 12); g.fillStyle = 'rgba(255,255,255,0.55)'; g.fillRect(sx + 6, sy, 6, 12); }
  for (const [tx, ty] of [[x + 10, y + 10], [x + w - 10, y + 10]]) tree(c, tx, ty, 7 + rnd() * 2, false);
}
function paintChurch(c: PaintCtx, l: Box): void {
  const { g, lights } = c; const { x, y, w, h } = l;
  yard(c, l, GARDEN, false, 6);
  for (let i = 0; i < 10; i++) { g.fillStyle = '#d8d6ce'; g.fillRect(x + 8 + (i % 5) * 9, y + h - 18 + Math.floor(i / 5) * 8, 4, 3); }
  gable(c, x + 26, y + 12, w - 36, h * 0.42, [192, 106, 82]);
  { const tx = x + 10, ty = y + 14, ts = 18, mx = tx + ts / 2, my = ty + ts / 2; shadowRect(g, tx, ty, ts, ts, 5);
    const faces: [number, number, number, number, RGB][] = [[tx, ty, tx + ts, ty, [214, 120, 96]], [tx, ty, tx, ty + ts, [200, 110, 88]], [tx + ts, ty, tx + ts, ty + ts, [150, 72, 58]], [tx, ty + ts, tx + ts, ty + ts, [128, 60, 50]]];
    for (const [ax, ay, bx, by, col] of faces) { g.fillStyle = rgba(c.snow ? mix(col, [236, 240, 244], 0.6) : col); g.beginPath(); g.moveTo(ax, ay); g.lineTo(bx, by); g.lineTo(mx, my); g.closePath(); g.fill(); }
    g.strokeStyle = 'rgba(40,30,26,0.5)'; g.lineWidth = 0.8; g.strokeRect(tx, ty, ts, ts); }
  lights.push([x + 40, y + 24, 0.8]);
}
function paintSports(c: PaintCtx, l: Box): void {
  const { g, snow, lights } = c; const { x, y, w, h } = l;
  // Running track round a striped pitch, and a small stand.
  g.fillStyle = rgba(snow ? [222, 226, 232] : [194, 104, 82]); roundRect(g, x + 4, y + 4, w - 8, h - 30, (h - 30) / 2); g.fill();
  const px = x + 30, py = y + 16, pw = w - 60, ph = h - 54;
  for (let i = 0; i < 8; i++) { g.fillStyle = rgba(snow ? (i % 2 ? [236, 240, 244] : [226, 232, 238]) : (i % 2 ? [118, 168, 86] : [128, 178, 94])); g.fillRect(px + (pw / 8) * i, py, pw / 8 + 0.5, ph); }
  g.strokeStyle = 'rgba(250,250,244,0.85)'; g.lineWidth = 1.2; g.strokeRect(px + 3, py + 3, pw - 6, ph - 6); g.beginPath(); g.moveTo(px + pw / 2, py + 3); g.lineTo(px + pw / 2, py + ph - 3); g.stroke(); g.beginPath(); g.arc(px + pw / 2, py + ph / 2, 10, 0, Math.PI * 2); g.stroke();
  gable(c, x + w / 2 - 50, y + h - 22, 100, 16, [111, 125, 132]);
  for (const sx of [x + 8, x + w - 8]) { lights.push([sx, y + 8, 1]); lights.push([sx, y + h - 34, 1]); g.fillStyle = '#4a4e50'; g.fillRect(sx - 1.5, y + 6, 3, 3); g.fillRect(sx - 1.5, y + h - 36, 3, 3); }
}

// ---------- the live scene ----------
interface Puff { x: number; y: number; age: number; life: number; r: number }
interface Car { path: [number, number][]; len: number[]; total: number; s: number; speed: number; col: string; dir: 1 | -1 }

export class TownScene {
  private canvas = document.createElement('canvas'); private g: CanvasRenderingContext2D;
  private layout: TownLayout | null = null; private plan: Plan | null = null;
  private painted: { summer?: Painted; winter?: Painted; R: number } = { R: 0 };
  private state: SceneState = { lots: {}, loading: 0, marketOpen: false, hourOfDay: 12, month: 6 };
  private hoverCb: ((id: string | null) => void) | null = null; private pickCb: ((id: string) => void) | null = null;
  private hover: string | null = null; private selected: string | null = null;
  private fit = { s: 1, ox: 0, oy: 0, w: 0, h: 0, dpr: 1 };
  private ro: ResizeObserver; private raf = 0; private last = 0; private t = 0; private running = false;
  private dark = -1; private shownLoading = -1; private puffs: Puff[] = []; private cars: Car[] = []; private puffClock = 0;
  private down: { x: number; y: number } | null = null;

  constructor(private host: HTMLElement) {
    host.classList.add('townscene'); this.g = this.canvas.getContext('2d')!; host.appendChild(this.canvas);
    this.ro = new ResizeObserver(() => this.resize()); this.ro.observe(host);
    this.canvas.addEventListener('pointermove', (e) => this.move(e));
    this.canvas.addEventListener('pointerleave', () => this.setHover(null));
    this.canvas.addEventListener('pointerdown', (e) => { this.down = { x: e.clientX, y: e.clientY }; });
    this.canvas.addEventListener('pointerup', (e) => {
      const d = this.down; this.down = null; if (!d || Math.hypot(e.clientX - d.x, e.clientY - d.y) > 6) return;
      const id = this.lotAt(e); if (id && this.pickCb) this.pickCb(id);
    });
    this.resize();
  }
  show(layout: TownLayout): void {
    this.layout = layout; this.plan = plan(layout.spec); this.painted = { R: 0 }; this.puffs = []; this.hover = null; this.selected = null;
    this.ensurePaint(); this.makeCars(); this.start();
  }
  update(state: SceneState): void { this.state = state; if (this.layout) { this.ensurePaint(); this.start(); } }
  onHover(cb: (lotId: string | null) => void): void { this.hoverCb = cb; }
  onPick(cb: (lotId: string) => void): void { this.pickCb = cb; }
  select(lotId: string | null): void { this.selected = lotId; }
  /** Where a lot is on screen, in css px relative to the host. */
  screenRect(lotId: string): { x: number; y: number; w: number; h: number } | null {
    const l = this.layout?.lots.find((x) => x.id === lotId); if (!l) return null; const f = this.fit;
    return { x: f.ox + l.x * f.s, y: f.oy + l.y * f.s, w: l.w * f.s, h: l.h * f.s };
  }
  destroy(): void { this.running = false; cancelAnimationFrame(this.raf); this.ro.disconnect(); this.canvas.remove(); this.host.classList.remove('townscene'); }

  private snowy(): boolean { const m = this.state.month; return m === 11 || m <= 2; }
  private wantR(): number { return clamp(Math.ceil(this.fit.s * this.fit.dpr * 4) / 4, 1, 1.5); }
  private ensurePaint(): void {
    if (!this.plan) return; const R = this.wantR();
    if (R > this.painted.R * 1.25 || R < this.painted.R * 0.6) this.painted = { R };
    const key = this.snowy() ? 'winter' : 'summer';
    if (!this.painted[key]) this.painted[key] = paintTown(this.plan, this.painted.R, key === 'winter');
  }
  private resize(): void {
    const w = this.host.clientWidth, h = this.host.clientHeight, dpr = window.devicePixelRatio || 1;
    this.canvas.width = Math.max(1, Math.round(w * dpr)); this.canvas.height = Math.max(1, Math.round(h * dpr));
    const s = Math.min(w / FOCUS.w, h / FOCUS.h) || 1; this.fit = { s, ox: w / 2 - (FOCUS.x + FOCUS.w / 2) * s, oy: h / 2 - (FOCUS.y + FOCUS.h / 2) * s, w, h, dpr };
    if (this.layout) { this.ensurePaint(); this.draw(); }
  }
  private start(): void {
    if (this.running || !this.host.isConnected) return; this.running = true; this.last = performance.now();
    const loop = (now: number) => {
      if (!this.running) return; if (!this.host.isConnected) { this.running = false; return; }
      this.raf = requestAnimationFrame(loop);
      if (now - this.last < 30) return; const dt = Math.min(0.1, (now - this.last) / 1000); this.last = now; this.t += dt;
      this.step(dt); this.draw();
    };
    this.raf = requestAnimationFrame(loop);
  }
  private toScene(e: PointerEvent): [number, number] { const r = this.canvas.getBoundingClientRect(); return [(e.clientX - r.left - this.fit.ox) / this.fit.s, (e.clientY - r.top - this.fit.oy) / this.fit.s]; }
  private lotAt(e: PointerEvent): string | null {
    if (!this.layout) return null; const [x, y] = this.toScene(e);
    for (let i = this.layout.lots.length - 1; i >= 0; i--) { const l = this.layout.lots[i]; if (x >= l.x - 4 && x <= l.x + l.w + 4 && y >= l.y - 4 && y <= l.y + l.h + 4) return l.id; }
    return null;
  }
  private move(e: PointerEvent): void { this.setHover(this.lotAt(e)); }
  private setHover(id: string | null): void { if (id === this.hover) return; this.hover = id; this.canvas.style.cursor = id ? 'pointer' : 'default'; this.hoverCb?.(id); }

  private makeCars(): void {
    const p = this.painted.summer ?? this.painted.winter; this.cars = []; if (!p) return;
    const mk = (path: [number, number][], speed: number, col: string, dir: 1 | -1, s0: number): Car => {
      const len: number[] = [0]; for (let i = 1; i < path.length; i++) len.push(len[i - 1] + Math.hypot(path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1]));
      const total = len[len.length - 1]; return { path, len, total, s: s0 * total, speed, col, dir };
    };
    this.cars.push(mk(p.mainPath, 46, '#c94c3c', 1, 0.1), mk(p.mainPath, 38, '#e8e6e0', -1, 0.6), mk(p.crossPath, 34, '#3d5f86', 1, 0.4));
  }
  private step(dt: number): void {
    const p = this.snowy() ? this.painted.winter : this.painted.summer; if (!p) return;
    // Light follows the clock slowly, so fast game speeds do not flicker.
    const target = darkness(this.state.hourOfDay, this.state.month); this.dark = this.dark < 0 ? target : this.dark + (target - this.dark) * Math.min(1, dt * 1.5);
    this.shownLoading = this.shownLoading < 0 ? this.state.loading : this.shownLoading + (this.state.loading - this.shownLoading) * Math.min(1, dt * 2);
    this.puffClock += dt;
    if (this.puffClock > 0.7) { this.puffClock = 0; for (const [x, y] of p.chimneys) if (this.puffs.length < 60) this.puffs.push({ x, y, age: 0, life: 5 + Math.random() * 2, r: 3 }); }
    for (const f of this.puffs) { f.age += dt; f.x += dt * 7; f.y -= dt * 9; f.r += dt * 2.6; }
    this.puffs = this.puffs.filter((f) => f.age < f.life);
    for (const c of this.cars) { c.s += c.dir * c.speed * dt; if (c.s > c.total) c.s -= c.total; if (c.s < 0) c.s += c.total; }
  }
  private carPos(c: Car): [number, number, number] {
    let i = 1; while (i < c.len.length - 1 && c.len[i] < c.s) i++;
    const a = c.path[i - 1], b = c.path[i]; const seg = c.len[i] - c.len[i - 1] || 1; const u = (c.s - c.len[i - 1]) / seg;
    const ang = Math.atan2(b[1] - a[1], b[0] - a[0]) + (c.dir < 0 ? Math.PI : 0); const off = c.dir * 4.5; // keep to the right
    const nx = -(b[1] - a[1]) / seg, ny = (b[0] - a[0]) / seg;
    return [a[0] + (b[0] - a[0]) * u + nx * off, a[1] + (b[1] - a[1]) * u + ny * off, ang];
  }
  private draw(): void {
    const g = this.g; const { s, ox, oy, dpr } = this.fit;
    g.setTransform(dpr, 0, 0, dpr, 0, 0); g.fillStyle = CHROME; g.fillRect(0, 0, this.fit.w, this.fit.h);
    const p = this.snowy() ? this.painted.winter : this.painted.summer; if (!p || !this.layout || !this.plan) return;
    g.setTransform(dpr * s, 0, 0, dpr * s, dpr * ox, dpr * oy);
    g.save(); g.beginPath(); g.rect(-EXT, -EXT, SCENE_W + 2 * EXT, SCENE_H + 2 * EXT); g.clip();
    g.imageSmoothingQuality = 'high'; g.drawImage(p.canvas, -EXT, -EXT, SCENE_W + 2 * EXT, SCENE_H + 2 * EXT);
    const dark = Math.max(0, this.dark);
    // Smoke and traffic.
    for (const f of this.puffs) { const a = 0.32 * (1 - f.age / f.life) * Math.min(1, f.age * 2); g.fillStyle = `rgba(${dark > 0.5 ? '150,156,168' : '236,236,232'},${a})`; g.beginPath(); g.arc(f.x, f.y, f.r, 0, Math.PI * 2); g.fill(); }
    for (const c of this.cars) { const [x, y, a] = this.carPos(c); car(g, x, y, a, c.col); }
    for (const [bx, by] of p.boats) { const bob = Math.sin(this.t * 0.8 + bx) * 1.2; g.save(); g.translate(bx, by + bob); g.rotate(-0.15); g.fillStyle = 'rgba(20,40,50,0.3)'; g.beginPath(); g.ellipse(3, 3, 18, 6, 0, 0, Math.PI * 2); g.fill(); g.fillStyle = '#f0ece2'; g.beginPath(); g.ellipse(0, 0, 18, 6, 0, 0, Math.PI * 2); g.fill(); g.fillStyle = '#3d5f86'; g.fillRect(-6, -3, 9, 6); g.restore(); }
    // Night: a moonlit blue wash, then warm windows.
    if (dark > 0.02) {
      g.fillStyle = `rgba(16,26,58,${0.36 * dark})`; g.fillRect(-EXT, -EXT, SCENE_W + 2 * EXT, SCENE_H + 2 * EXT);
      g.globalCompositeOperation = 'lighter';
      for (const [x, y, k] of p.lights) { const a = dark * k * 0.55; const gr = g.createRadialGradient(x, y, 0, x, y, 7); gr.addColorStop(0, `rgba(255,214,140,${a})`); gr.addColorStop(1, 'rgba(255,190,110,0)'); g.fillStyle = gr; g.fillRect(x - 7, y - 7, 14, 14); }
      for (const c of this.cars) { const [x, y, a] = this.carPos(c); const hx = x + Math.cos(a) * 12, hy = y + Math.sin(a) * 12; const gr = g.createRadialGradient(hx, hy, 0, hx, hy, 12); gr.addColorStop(0, `rgba(255,240,200,${0.5 * dark})`); gr.addColorStop(1, 'rgba(255,240,200,0)'); g.fillStyle = gr; g.fillRect(hx - 12, hy - 12, 24, 24); }
      g.globalCompositeOperation = 'source-over';
    }
    // The transformer's mood: teal when calm, amber near its limit, red over it; a slow breath, never a flicker.
    const sub = this.layout.lots.find((l) => l.kind === 'substation');
    if (sub) {
      const L = this.shownLoading; const col: RGB = L < 0.8 ? [90, 200, 190] : L <= 1 ? [226, 169, 75] : [214, 88, 63];
      const k = L < 0.8 ? 0.14 : L <= 1 ? 0.22 : 0.34; const a = k + 0.08 * Math.sin((this.t * Math.PI * 2) / (L > 1 ? 2 : 3.2));
      const cx = sub.x + sub.w / 2, cy = sub.y + sub.h / 2; const R = Math.max(sub.w, sub.h) * 0.95;
      g.globalCompositeOperation = 'lighter'; const gr = g.createRadialGradient(cx, cy, 10, cx, cy, R); gr.addColorStop(0, rgba(col, a)); gr.addColorStop(1, rgba(col, 0)); g.fillStyle = gr; g.fillRect(cx - R, cy - R, R * 2, R * 2); g.globalCompositeOperation = 'source-over';
    }
    for (const l of this.layout.lots) this.drawLot(l, this.state.lots[l.id]);
    g.restore();
    // Soft edges into the chrome.
    g.setTransform(dpr, 0, 0, dpr, 0, 0); const W = this.fit.w, H = this.fit.h, e = 46;
    for (const [x0, y0, x1, y1, rx, ry, rw, rh] of [[0, 0, e, 0, 0, 0, e, H], [W, 0, W - e, 0, W - e, 0, e, H], [0, 0, 0, e, 0, 0, W, e], [0, H, 0, H - e, 0, H - e, W, e]]) {
      const gr = g.createLinearGradient(x0, y0, x1, y1); gr.addColorStop(0, 'rgba(20,29,28,0.85)'); gr.addColorStop(1, 'rgba(20,29,28,0)'); g.fillStyle = gr; g.fillRect(rx, ry, rw, rh);
    }
  }
  private drawLot(l: Lot, st: LotState | undefined): void {
    const g = this.g; const u = 1 / this.fit.s; const pad = 3 * u; const x = l.x - pad, y = l.y - pad, w = l.w + pad * 2, h = l.h + pad * 2; const r = 5 * u;
    if (st?.dim) { g.fillStyle = 'rgba(20,28,30,0.38)'; roundRect(g, l.x, l.y, l.w, l.h, 6); g.fill(); }
    if (st?.owner) {
      const col = hexRgb(st.owner);
      if (l.kind === 'plot') this.drawBatteries(l, col, st.badge, st.progress);
      g.fillStyle = rgba(col, 0.13); roundRect(g, x, y, w, h, r); g.fill();
      g.strokeStyle = rgba(col, 0.95); g.lineWidth = (st.mine ? 2.5 : 1.8) * u; roundRect(g, x, y, w, h, r); g.stroke();
      // A small pennant on the corner in the holder's colour.
      const fx = x + 5 * u, fy = y + 1 * u; g.strokeStyle = '#f2eee4'; g.lineWidth = 1.3 * u; g.beginPath(); g.moveTo(fx, fy); g.lineTo(fx, fy - 13 * u); g.stroke();
      g.fillStyle = rgba(col); g.beginPath(); g.moveTo(fx, fy - 13 * u); g.lineTo(fx + 10 * u, fy - 10 * u); g.lineTo(fx, fy - 7 * u); g.closePath(); g.fill(); g.strokeStyle = 'rgba(20,20,20,0.5)'; g.lineWidth = 0.6 * u; g.stroke();
    }
    if (st?.progress !== undefined && st.progress < 1) {
      // Under construction: scaffold hatching and a progress ring.
      g.save(); roundRect(g, l.x, l.y, l.w, l.h, 6); g.clip(); g.strokeStyle = 'rgba(240,200,120,0.5)'; g.lineWidth = 1.2 * u; for (let i = -l.h; i < l.w; i += 7 * u) { g.beginPath(); g.moveTo(l.x + i, l.y + l.h); g.lineTo(l.x + i + l.h, l.y); g.stroke(); } g.restore();
      const cx = l.x + l.w / 2, cy = l.y + l.h / 2, R = 10 * u;
      g.fillStyle = 'rgba(20,29,28,0.78)'; g.beginPath(); g.arc(cx, cy, R + 4 * u, 0, Math.PI * 2); g.fill();
      g.strokeStyle = 'rgba(255,255,255,0.18)'; g.lineWidth = 3 * u; g.beginPath(); g.arc(cx, cy, R, 0, Math.PI * 2); g.stroke();
      g.strokeStyle = st.owner ?? '#e0a23a'; g.beginPath(); g.arc(cx, cy, R, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * clamp(st.progress, 0, 1)); g.stroke();
    }
    if (st?.active) {
      const a = 0.5 + 0.2 * Math.sin(this.t * 3); const o = 2 * u; g.strokeStyle = `rgba(255,226,150,${a})`; g.lineWidth = 5 * u; roundRect(g, x - o, y - o, w + 2 * o, h + 2 * o, r + o); g.stroke();
      g.strokeStyle = `rgba(255,244,210,${a + 0.2})`; g.lineWidth = 1.2 * u; roundRect(g, x - o, y - o, w + 2 * o, h + 2 * o, r + o); g.stroke();
    }
    if (this.hover === l.id) { g.fillStyle = 'rgba(255,250,235,0.10)'; roundRect(g, x, y, w, h, r); g.fill(); g.strokeStyle = 'rgba(255,250,235,0.9)'; g.lineWidth = 1.8 * u; roundRect(g, x, y, w, h, r); g.stroke(); }
    if (this.selected === l.id) {
      const o = 4 * u; g.strokeStyle = '#f0c36c'; g.lineWidth = 2.4 * u; g.setLineDash([8 * u, 5 * u]); g.lineDashOffset = -this.t * 10 * u; roundRect(g, x - o, y - o, w + 2 * o, h + 2 * o, r + o); g.stroke(); g.setLineDash([]); g.lineDashOffset = 0;
    }
    if (st?.badge && !(l.kind === 'plot' && /^\d+$/.test(st.badge))) {
      const bx = x + w - 3 * u, by = y + 3 * u; const text = st.badge; g.font = `600 ${12.5 * u}px "Segoe UI", system-ui, sans-serif`; const tw = Math.max(19 * u, g.measureText(text).width + 10 * u), bh = 19 * u;
      g.fillStyle = 'rgba(0,0,0,0.35)'; roundRect(g, bx - tw / 2 + u, by - bh / 2 + 2 * u, tw, bh, bh / 2); g.fill();
      g.fillStyle = text === '!' ? '#e2a94b' : '#26373a'; roundRect(g, bx - tw / 2, by - bh / 2, tw, bh, bh / 2); g.fill(); g.strokeStyle = 'rgba(255,255,255,0.7)'; g.lineWidth = u; g.stroke();
      g.fillStyle = text === '!' ? '#1b1408' : '#f2eee4'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, bx, by + 0.5);
    }
  }
  /** Battery containers on an owned plot: as many as the badge says (1 if none), up to four. */
  private drawBatteries(l: Lot, col: RGB, badge?: string, progress?: number): void {
    const g = this.g; const n = clamp(Number(badge) || 1, 1, 4); const cw = 34, ch = 14;
    for (let i = 0; i < n; i++) {
      const cx = l.x + 10 + (i % 2) * (cw + 8), cy = l.y + 12 + Math.floor(i / 2) * (ch + 10);
      if (progress !== undefined && progress < 1 && i === n - 1) { g.strokeStyle = 'rgba(240,236,226,0.7)'; g.setLineDash([3, 3]); g.lineWidth = 1; g.strokeRect(cx, cy, cw, ch); g.setLineDash([]); continue; }
      g.fillStyle = SHADOW; g.fillRect(cx + 3, cy + 4, cw, ch); g.fillStyle = '#eceae4'; g.fillRect(cx, cy, cw, ch); g.fillStyle = rgba(col); g.fillRect(cx, cy + ch - 4, cw, 4);
      g.strokeStyle = 'rgba(80,84,86,0.6)'; g.lineWidth = 0.6; for (let f = 1; f < 5; f++) { g.beginPath(); g.moveTo(cx + (cw * f) / 5, cy + 1); g.lineTo(cx + (cw * f) / 5, cy + ch - 5); g.stroke(); } g.strokeRect(cx, cy, cw, ch);
    }
  }
}

/** 0 in daylight, 1 at night; winter nights are long. hour 0 to 23, month 0 (January) to 11. */
function darkness(hour: number, month: number): number {
  const winter = (Math.cos(((month + 0.5) / 12) * Math.PI * 2) + 1) / 2;
  const rise = 4.5 + 4 * winter, set = 21.5 - 6 * winter;
  const day = clamp((hour - rise) / 1.5, 0, 1) * clamp((set - hour) / 1.5, 0, 1);
  return 1 - day;
}
