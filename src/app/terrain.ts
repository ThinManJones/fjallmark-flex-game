// Paints the fictional region once onto a canvas: sea, coast, farmland, forests, bog, rivers, lakes and a mountain range, plus a snow layer.
import { GEO, HUBS, TOWNS, WORLD } from '../sim/data.ts';

const hash = (x: number, y: number, s: number) => { let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(s + GEO.salt, 2147483647); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
const smooth = (t: number) => t * t * (3 - 2 * t);
function noise(x: number, y: number, s: number): number {
  const xi = Math.floor(x), yi = Math.floor(y), fx = smooth(x - xi), fy = smooth(y - yi);
  const a = hash(xi, yi, s), b = hash(xi + 1, yi, s), c = hash(xi, yi + 1, s), d = hash(xi + 1, yi + 1, s);
  return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
}
function fbm(x: number, y: number, s: number, oct = 5): number { let v = 0, a = 0.5, n = 0; for (let i = 0; i < oct; i++) { v += a * noise(x, y, s + i); n += a; x *= 2; y *= 2; a *= 0.5; } return v / n; }
const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x));

/** The coast before skerries and towns: positive on land, negative at sea, in world units. */
function coastBase(x0: number, y0: number, roundTips = true): number {
  // Warp the coordinates so the coast wanders instead of following straight edges.
  const x = x0 + 190 * (fbm(x0 / 520, y0 / 520, 101, 4) - 0.5) + 46 * (fbm(x0 / 130, y0 / 130, 102, 3) - 0.5);
  const y = y0 + 190 * (fbm(x0 / 520, y0 / 520, 103, 4) - 0.5) + 46 * (fbm(x0 / 130, y0 / 130, 104, 3) - 0.5);
  // Straight coasts joined by broad rounded capes.
  const R = GEO.capeR; let v = 1e9;
  for (const c of GEO.coast) { const d = c.a * x + c.b * y + c.c; v = v < R && d < R ? R - Math.hypot(R - v, R - d) : Math.min(v, d); }
  // Bays and fjords.
  for (const b of GEO.bays) v = Math.min(v, Math.hypot((x0 - b.x) * b.sx, (y0 - b.y) * b.sy) - b.r);
  for (const f of GEO.fjords) {
    const s = (x0 - f.ox) * f.ux + (y0 - f.oy) * f.uy; const n = -(x0 - f.ox) * f.uy + (y0 - f.oy) * f.ux;
    if (!roundTips) {
      // The first random maps cut the fjord off square at its head; the world generator still sees it that way (see coastValue).
      if (s >= f.len - 10) continue;
      const width = f.w * (1 - s / f.len) + 7; const centre = f.amp * Math.sin((s + f.ph) / f.per) + f.slope * s + f.off; v = Math.min(v, Math.abs(n - centre) - width);
      continue;
    }
    // The head ends in a rounded cove: past the old square cut the water is a half disc around the end of the centre line,
    // so the shore and its beach run round the end instead of stopping in a straight edge.
    const end = f.len - 10; const sc = Math.min(s, end);
    const width = f.w * (1 - sc / f.len) + 7; const centre = f.amp * Math.sin((sc + f.ph) / f.per) + f.slope * sc + f.off;
    v = Math.min(v, s <= end ? Math.abs(n - centre) - width : Math.hypot(n - centre, s - end) - width);
  }
  // Islands.
  for (const is of GEO.islands) { const dx = x0 - is.x, dy = y0 - is.y; v = Math.max(v, is.r + 18 * fbm(Math.atan2(dy, dx) * 1.3 + 9, 0.5, 31, 3) - Math.hypot(dx * 0.8, dy * 1.1)); }
  return v;
}
/**
 * The land before the towns are set on it, as the world generator sees it. Kept exactly as it was when random maps
 * were first made (a saved game rebuilds its map from this), skerries and all.
 */
export function coastValue(x0: number, y0: number): number {
  let v = coastBase(x0, y0, false);
  if (v < -8 && v > -170) { const sk = fbm(x0 / 34, y0 / 34, 111, 3) - 0.72 - Math.abs(v) / 1200; if (sk > 0) v = Math.max(v, sk * 160); }
  return v;
}
/**
 * Skerries along the coast, for the painter, which works them out per pixel (sampled on the coarse grid they came out as
 * squares and straight slivers). The sea floor rises smoothly to each one, and they fade out at the edges of the band
 * where they may sit. Returns the value they lift the sea to (very negative where there are none); `base` is coastBase.
 */
export function skerry(x0: number, y0: number, base: number): number {
  if (!(base < -8 && base > -170)) return -1e9;
  const sk = fbm(x0 / 34, y0 / 34, 111, 3) - 0.72 - Math.abs(base) / 1200; const fade = smooth(clamp((base + 170) / 45)) * smooth(clamp((-8 - base) / 14));
  return (sk > 0 ? sk * 160 : sk * 1000) - (1 - fade) * 400;
}
/** The coast with every town and hub on solid ground, without skerries. */
function siteLand(x0: number, y0: number, base: number): number {
  let v = base;
  for (const s of TOWNS) v = Math.max(v, 46 - Math.hypot(s.x - x0, s.y - y0));
  for (const s of HUBS) v = Math.max(v, 46 - Math.hypot(s.x - x0, s.y - y0));
  return v;
}
/** Signed distance-like value: positive on land, negative at sea, in world units. Every town and hub stands on solid ground. */
export function landValue(x0: number, y0: number): number { const b = coastBase(x0, y0); return Math.max(siteLand(x0, y0, b), skerry(x0, y0, b)); }
/** 0 in the lowlands, 1 in the mountain range that fills the north-east. */
export const mountainMask = (x: number, y: number): number => { const m = GEO.mountain; return smooth(clamp((x - m.x) * m.dx + (y - m.y) * m.dy)); };
const siteDistance = (x: number, y: number) => { let d = 1e9; for (const s of TOWNS) d = Math.min(d, Math.hypot(s.x - x, s.y - y)); for (const s of HUBS) d = Math.min(d, Math.hypot(s.x - x, s.y - y)); return d; };
export function elevation(x: number, y: number): number {
  const m = mountainMask(x, y);
  const ridge = 1 - Math.abs(2 * fbm(x / 190, y / 190, 43, 5) - 1);
  let e = 0.1 + 0.2 * (fbm(x / 230, y / 230, 41, 4) - 0.4) + m * (0.2 + 0.66 * ridge * ridge) + 0.05 * (fbm(x / 45, y / 45, 42, 3) - 0.5);
  // Towns and substations sit on valley floors.
  if (e > 0.12) e = 0.12 + (e - 0.12) * (0.3 + 0.7 * smooth(clamp(siteDistance(x, y) / 150)));
  return clamp(e);
}
/** The painted area extends past the playable world so panning never shows a blank edge. */
export const PAINT = { x0: -500, y0: -300, x1: WORLD.width + 500, y1: WORLD.height + 300 };

function riverSegments(): Float32Array {
  const out: number[] = [];
  GEO.rivers.forEach(({ k: kind, pts }, r) => {
    const n = pts.length; const P = (i: number) => pts[Math.max(0, Math.min(n - 1, i))];
    let prev: [number, number, number] | undefined;
    for (let i = 0; i < n - 1; i++) for (let s = 0; s < 20; s++) {
      const t = s / 20; const a = P(i - 1), b = P(i), c = P(i + 1), d = P(i + 2);
      const cr = (k: 0 | 1) => 0.5 * (2 * b[k] + (c[k] - a[k]) * t + (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * t * t + (3 * b[k] - a[k] - 3 * c[k] + d[k]) * t * t * t);
      const u = (i + t) / (n - 1); const x = cr(0), y = cr(1);
      const tx = c[0] - b[0], ty = c[1] - b[1], tl = Math.hypot(tx, ty) || 1;
      const amp = kind < 2 ? 1 : kind === 2 ? 0.55 * Math.sin(Math.PI * Math.min(1, u * 1.15)) : 0.3 * Math.sin(Math.PI * u); // tributaries straighten out where they join
      const wob = amp * (13 * Math.sin(u * 37 + r * 2.1) + 7 * Math.sin(u * 83 + r)); // meanders
      let wd = kind === 3 ? 2 : kind === 2 ? 1.1 + 1.1 * u : (kind === 1 ? 1.8 : 2.2) + 2.8 * u;
      if (r === 0) wd += 7 * Math.exp(-(((x - GEO.reservoir.x) ** 2 + (y - GEO.reservoir.y) ** 2) / 1500)); // the reservoir behind the hydro dam
      const cur: [number, number, number] = [x - (ty / tl) * wob, y + (tx / tl) * wob, wd];
      if (prev) out.push(prev[0], prev[1], cur[0], cur[1], prev[2], cur[2]);
      prev = cur;
    }
    out.push(1e6, 1e6, 1e6 + 1, 1e6, 0, 0); // a far-away spacer so segment windows never bridge two rivers
  });
  return new Float32Array(out);
}

/** A tiling value-noise table: several times cheaper per sample than hashing, which matters at millions of pixels. */
const TB = new Float32Array(65536); for (let i = 0; i < 65536; i++) TB[i] = hash(i & 255, i >> 8, 977);
function tn(x: number, y: number, s: number): number {
  const xf = Math.floor(x), yf = Math.floor(y); let fx = x - xf, fy = y - yf; fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy);
  const xi = (xf + s * 57) & 255, yi = (yf + s * 113) & 255; const x1 = (xi + 1) & 255, r0 = yi << 8, r1 = ((yi + 1) & 255) << 8;
  const a = TB[r0 | xi], b = TB[r0 | x1], c = TB[r1 | xi], d = TB[r1 | x1];
  return a + (b - a) * fx + (c - a + (a - b - c + d) * fx) * fy;
}

// Palette. One warm, slightly muted family so the whole sheet reads as a single painting.
const SEA_TURQ = [124, 194, 182], SEA_TEAL = [70, 146, 160], SEA_BLUE = [36, 92, 126], SEA_NAVY = [20, 50, 84], FOAM = [232, 240, 234], FLAT = [150, 152, 124];
const SAND = [214, 198, 150], SAND_WET = [176, 164, 124], CLIFF = [96, 90, 84], CLIFF_LIT = [168, 158, 142];
const LAKE_REED = [128, 172, 150], LAKE_MID = [70, 132, 160], LAKE_DEEP = [40, 92, 134], REED = [134, 142, 76], RIVER = [92, 156, 182], RIVER_DEEP = [58, 116, 156];
const MEADOW = [144, 170, 92], MEADOW_DRY = [172, 176, 106], LUSH = [122, 166, 86], CLEARCUT = [164, 170, 110];
const CONIFER = [46, 88, 64], CONIFER_LIT = [98, 138, 82], BROADLEAF = [86, 130, 64], BROADLEAF_LIT = [146, 178, 92], BIRCH = [168, 182, 98];
const BOG = [142, 146, 94], HEATH = [172, 160, 116], POOL = [74, 96, 104], SEDGE = [168, 160, 100];
const FELL = [152, 150, 100], FELL_HIGH = [150, 138, 110], ROCK = [140, 134, 128], ROCK_HIGH = [190, 186, 178], SCREE = [176, 170, 158];
const SNOW_LIT = [252, 251, 246], SNOW_SHADE = [186, 204, 232], GLACIER = [204, 226, 236], CREVASSE = [140, 180, 212];
const SILT = [126, 180, 164], SHORE_DARK = [46, 62, 60], FOREST_FLOOR = [104, 130, 80]; const SHALLOW = [178, 222, 206], LAKE_RIM = [158, 204, 196];
const HEDGE = [92, 124, 70], MARGIN = [158, 184, 104], TRACK = [190, 174, 134], ROOF = [150, 72, 58], ROOF_GREY = [92, 96, 100], YARD = [184, 168, 128];
/** Crops: pasture, young green, wheat, pale stubble, ochre, ploughed fallow, deep clover. */
const FIELD_TONES = [[146, 174, 94], [168, 188, 106], [216, 202, 132], [224, 212, 160], [206, 186, 124], [182, 158, 120], [124, 162, 90], [188, 192, 122]];

/**
 * Two passes. The slow shape functions are sampled on a coarse grid, then every output pixel interpolates
 * that grid and applies the colour thresholds itself, so coasts, shores and land-cover edges come out sharp at any size.
 */
type Coarse = { key: string; done: Uint8Array; V: Float32Array; E: Float32Array; K: Float32Array; R: Float32Array; C: Float32Array; B: Float32Array; F: Float32Array; WX: Float32Array; WY: Float32Array; NS: Int32Array; segs: Float32Array; VC: Float32Array };
const coarseKept = new Map<string, Coarse>();
/** Height in pixels of the whole picture at a scale (the bands a painter is asked for are slices of it). */
export const terrainHeight = (scale: number): number => Math.round((PAINT.y1 - PAINT.y0) * scale);
/**
 * Paints the terrain, or one band of rows of it (py0..py1): the coarse grids are only worked out for the rows the band
 * needs, so several workers can each paint a band at once and the pieces fit together pixel for pixel.
 */
export function paintTerrain(scale = 1.35, band?: [number, number], rough = false): { land: HTMLCanvasElement; snow: HTMLCanvasElement } {
  // World units per coarse cell. A rough picture (shown for a moment while the full one is painted) samples half as finely.
  const G = rough ? 10 : 5; const gk = 5 / G;
  const gw = Math.ceil((PAINT.x1 - PAINT.x0) / G) + 2, gh = Math.ceil((PAINT.y1 - PAINT.y0) / G) + 2; const N = gw * gh;
  const H = terrainHeight(scale); const py0 = band ? Math.max(0, band[0]) : 0, py1 = band ? Math.min(H, band[1]) : H;
  // Coarse rows the band reads, with room for the two blur passes (±10 rows) and the hillshade.
  const rowOf = (py: number) => Math.floor((PAINT.y0 + (py + 0.5) / scale - PAINT.y0) / G);
  const jA = Math.max(0, rowOf(py0) - 12), jB = Math.min(gh, rowOf(Math.max(py0, py1 - 1)) + 14);
  // The per-cell grids do not depend on the scale, so a painter that is asked for a rough picture and then the full one
  // (or for several bands) works each coarse row out once and keeps it while the map stays the same.
  const mapKey = `${GEO.salt}|${TOWNS.map((t) => `${t.x},${t.y}`).join(';')}|${N}`;
  let coarse = coarseKept.get(mapKey);
  if (!coarse) { if (coarseKept.size > 3) coarseKept.clear(); coarse = { key: mapKey, done: new Uint8Array(gh), V: new Float32Array(N), E: new Float32Array(N), K: new Float32Array(N), R: new Float32Array(N), C: new Float32Array(N), B: new Float32Array(N), F: new Float32Array(N), WX: new Float32Array(N), WY: new Float32Array(N), NS: new Int32Array(N), segs: riverSegments(), VC: new Float32Array(N) }; coarseKept.set(mapKey, coarse); }
  const { V, E, K, R, C, B, F, WX, WY, NS, segs, done, VC } = coarse; const Li = new Float32Array(N), AO = new Float32Array(N);
  const ns = segs.length / 6;
  let nearSeg = 0;
  /** Distance to the nearest river bank (negative inside the water), over the segments q0..q1. */
  const riverAt = (x: number, y: number, q0: number, q1: number): number => {
    let best = 1e9;
    for (let q = q0; q < q1; q++) {
      const o = q * 6; const ax = segs[o], ay = segs[o + 1], bx = segs[o + 2], by = segs[o + 3];
      const dx = bx - ax, dy = by - ay; let t = ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy); t = t < 0 ? 0 : t > 1 ? 1 : t;
      const ex = x - ax - dx * t, ey = y - ay - dy * t;
      const d = Math.sqrt(ex * ex + ey * ey) - (segs[o + 4] + (segs[o + 5] - segs[o + 4]) * t);
      if (d < best) { best = d; nearSeg = q; }
    }
    return best;
  };
  for (let j = jA; j < jB; j++) if (!done[j]) for (let i = 0, lb = 0; i < gw; i++) {
    if (i === gw - 1) done[j] = 1;
    const x = PAINT.x0 + i * G, y = PAINT.y0 + j * G; const k = j * gw + i;
    // Far from any river a lower bound is enough, which skips most of the exact distance work.
    if (lb - G > 110) { lb -= G; NS[k] = -1; } else { lb = riverAt(x, y, 0, ns); NS[k] = nearSeg; }
    const cb = (VC[k] = coastBase(x, y)); const v = (V[k] = siteLand(x, y, cb)); const rd = (R[k] = lb);
    if (v < -24) { E[k] = 0.1; K[k] = -1; continue; } // open sea needs nothing else
    let e = elevation(x, y); if (e > 0.1) e = 0.1 + (e - 0.1) * (0.3 + 0.7 * smooth(clamp(rd / 90))); // rivers run in valleys
    E[k] = e;
    let town = 1e9; for (const s of TOWNS) town = Math.min(town, Math.hypot(s.x - x, s.y - y));
    const site = siteDistance(x, y);
    K[k] = Math.min(0.3 - fbm(x / 120, y / 120, 55, 4), 0.42 - e * 1.6, (v - 18) / 200, (site - 55) / 200); // positive inside a lake
    C[k] = fbm(x / 150, y / 150, 57, 3) + 0.5 * e + 0.12 * clamp(1 - y / 1000); // conifer above ~0.56, mixed woodland below
    B[k] = fbm(x / 95, y / 95, 58, 3); // heath and bog where high
    F[k] = Math.max(0.9 - town / 105, (y - 380) / 1400 + fbm(x / 150, y / 150, 82, 3) - 0.8) + 0.4 * (fbm(x / 60, y / 60, 81, 2) - 0.5) - Math.max(0, e - 0.2) * 3.5;
    WX[k] = 70 * (fbm(x / 240, y / 240, 91, 2) - 0.5); WY[k] = 70 * (fbm(x / 240, y / 240, 92, 2) - 0.5);
  }
  // Hillshade with the light in the north-west: slopes that rise towards the south-east catch it.
  for (let j = Math.max(1, jA); j < Math.min(gh - 1, jB); j++) for (let i = 1; i < gw - 1; i++) { const k = j * gw + i; Li[k] = ((E[k + gw + 1] - E[k - gw - 1]) * 0.7 + (E[k + 1] - E[k - 1]) * 0.35 + (E[k + gw] - E[k - gw]) * 0.35) * gk; }
  // Ambient occlusion: how far a spot lies below its blurred surroundings. Valleys and basins come out positive.
  { const T1 = new Float32Array(N), rad = Math.max(2, Math.round(5 * gk)), win = 2 * rad + 1; const lo = jA, hi = jB - 1;
    for (let pass = 0; pass < 2; pass++) {
      const src = pass ? AO : E;
      for (let j = lo; j <= hi; j++) { let sum = 0; const r0 = j * gw; for (let i = -rad; i <= rad; i++) sum += src[r0 + Math.min(gw - 1, Math.max(0, i))]; for (let i = 0; i < gw; i++) { T1[r0 + i] = sum / win; sum += src[r0 + Math.min(gw - 1, i + rad + 1)] - src[r0 + Math.max(0, i - rad)]; } }
      for (let i = 0; i < gw; i++) { let sum = 0; for (let j = lo - rad; j <= lo + rad; j++) sum += T1[Math.min(hi, Math.max(lo, j)) * gw + i]; for (let j = lo; j <= hi; j++) { AO[j * gw + i] = sum / win; sum += T1[Math.min(hi, j + rad + 1) * gw + i] - T1[Math.max(lo, j - rad) * gw + i]; } }
    }
    for (let k = jA * gw; k < jB * gw; k++) AO[k] -= E[k]; }

  const w = Math.round((PAINT.x1 - PAINT.x0) * scale), h = py1 - py0;
  // In a worker there is no document, so paint on an offscreen canvas there.
  const make = (): HTMLCanvasElement => { if (typeof document === 'undefined') return new OffscreenCanvas(w, h) as unknown as HTMLCanvasElement; const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
  const land = make(), snow = make();
  const lctx = land.getContext('2d')!, sctx = snow.getContext('2d')!;
  const L = lctx.createImageData(w, h), S = sctx.createImageData(w, h); const LD = L.data, SD = S.data;
  let c0 = 0, c1 = 0, c2 = 0;
  const set = (a: number[]) => { c0 = a[0]; c1 = a[1]; c2 = a[2]; };
  const blend = (a: number[], b: number[], t: number) => { t = t < 0 ? 0 : t > 1 ? 1 : t; c0 = a[0] + (b[0] - a[0]) * t; c1 = a[1] + (b[1] - a[1]) * t; c2 = a[2] + (b[2] - a[2]) * t; };
  const into = (b: number[], t: number) => { t = t < 0 ? 0 : t > 1 ? 1 : t; c0 += (b[0] - c0) * t; c1 += (b[1] - c1) * t; c2 += (b[2] - c2) * t; };
  const add = (d: number) => { c0 += d; c1 += d; c2 += d; };
  let k = 0, w00 = 0, w10 = 0, w01 = 0, w11 = 0;
  const at = (A: Float32Array) => A[k] * w00 + A[k + 1] * w10 + A[k + gw] * w01 + A[k + gw + 1] * w11;
  /** Exact river distance near a river, from the segments around the ones the four surrounding grid corners found. */
  const riverNear = (x: number, y: number): number => {
    let best = 1e9; let last = -99;
    for (let q = 0; q < 4; q++) { const s = NS[k + (q & 1) + (q >> 1) * gw]; if (s < 0 || Math.abs(s - last) < 6) continue; last = s; const d = riverAt(x, y, Math.max(0, s - 13), Math.min(ns, s + 14)); if (d < best) best = d; }
    return best;
  };
  const cx = WORLD.width / 2, cy = WORLD.height / 2; const cosA = Math.cos(0.32), sinA = Math.sin(0.32); const FA = 29, FB = 17;
  const DAMX = GEO.dam.x, DAMY = GEO.dam.y;
  for (let py = py0; py < py1; py++) {
    const y = PAINT.y0 + (py + 0.5) / scale; const gy = (y - PAINT.y0) / G; const j = Math.floor(gy); const fy = gy - j;
    for (let px = 0; px < w; px++) {
      const x = PAINT.x0 + (px + 0.5) / scale; const gx = (x - PAINT.x0) / G; const i = Math.floor(gx); const fx = gx - i;
      k = j * gw + i; w00 = (1 - fx) * (1 - fy); w10 = fx * (1 - fy); w01 = (1 - fx) * fy; w11 = fx * fy;
      let v = at(V); const o = ((py - py0) * w + px) * 4;
      if (v < -6) { const vc = at(VC); if (vc < -8 && vc > -170) { const sk = skerry(x, y, vc); if (sk > v) v = sk; } }
      let snowA = 0, s0 = 238, s1 = 242, s2 = 248; // the winter layer: its own colour and coverage per pixel
      if (v < 0) {
        // ---- Sea: turquoise shallows grading to navy, long swell from the south-west, foam along the shore.
        const d = -v;
        if (d < 22) blend(SEA_TURQ, SEA_TEAL, d / 22); else if (d < 85) blend(SEA_TEAL, SEA_BLUE, (d - 22) / 63); else blend(SEA_BLUE, SEA_NAVY, (d - 85) / 190);
        add((tn(x / 150, y / 150, 21) - 0.5) * 14);
        const off = d < 60 ? d / 60 : 1;
        const sw = Math.sin((x * 0.5 + y * 0.86) / 5.2 + 7 * tn(x / 80, y / 80, 22)); add(sw * 2.6 * off);
        if (sw > 0.9 && tn(x / 13, y / 13, 25) > 0.56) add(7 * off); // glints on the swell crests
        if (d < 46) { const rr = at(R); if (rr < 46) into(SILT, 0.5 * (1 - rr / 46) * (1 - d / 46)); } // silt fanning out from river mouths
        if (d < 9) into(SHALLOW, 0.45 * (1 - d / 9) * (1 - d / 9));
        if (d < 15) {
          const edge = tn(x / 17, y / 17, 23);
          const flats = tn(x / 58, y / 58, 24); if (flats > 0.56) { into(FLAT, Math.min(0.75, (flats - 0.56) * 9) * (1 - d / 15)); if (tn(x / 6, y / 6, 26) > 0.7) add(-9); } // tidal flats with drainage channels
          const ring = Math.sin(d * 1.15 + 5 * edge); if (ring > 0.72 && d > 3) into(FOAM, 0.3 * (1 - d / 15)); // lines of breaking waves
          if (d < 2.4 + 1.6 * edge) into(FOAM, 0.85 * (1 - d / (2.4 + 1.6 * edge)) + 0.1); // surf
        }
        // Winter: pack ice clinging to the coast.
        if (d < 26) { const ice = tn(x / 21, y / 21, 27) + (tn(x / 6, y / 6, 28) - 0.5) * 0.25 - d / 40; if (ice > 0.2) { snowA = Math.min(0.85, (ice - 0.2) * 6); s0 = 212; s1 = 228; s2 = 240; } }
      } else {
        const fine = tn(x / 2.3, y / 2.3, 3); // shared fine grain
        const lk = at(K); const rd = at(R); const rv = lk > 0 ? 99 : rd < 15 ? riverNear(x, y) : rd;
        if (lk > 0) {
          // ---- Lakes: reed-green shallows, a quick fall to deep blue, reeds along the shore.
          if (lk < 0.02) blend(LAKE_REED, LAKE_MID, lk / 0.02); else blend(LAKE_MID, LAKE_DEEP, (lk - 0.02) / 0.22);
          add((tn(x / 60, y / 60, 62) - 0.5) * 10);
          if (tn(x / 22, y / 5, 32) > 0.74) add(5); // wind streaks
          if (lk < 0.011 && tn(x / 11, y / 11, 31) > 0.5 && fine > 0.42) { set(REED); add((fine - 0.5) * 30); }
          if (lk < 0.014) into(LAKE_RIM, 0.6 * (1 - lk / 0.014)); if (lk < 0.0016) into(SHORE_DARK, 0.45);
          snowA = 0.9; const crack = Math.abs(tn(x / 26, y / 26, 33) - 0.5); const drift = tn(x / 34, y / 34, 34);
          if (drift > 0.55) { s0 = 240; s1 = 244; s2 = 248; } else { s0 = 200; s1 = 220; s2 = 236; if (crack < 0.012) { s0 = 160; s1 = 190; s2 = 216; } }
        } else if (rv < 0) {
          // ---- Rivers: a deeper channel in the middle, pale gravel bars, white water below the dam.
          blend(RIVER, RIVER_DEEP, -rv / 3.5); add((fine - 0.5) * 8);
          if (rv > -1.2 && tn(x / 9, y / 9, 35) > 0.83) { set(SAND); add((fine - 0.5) * 16); } // sandbars
          else if (rv > -0.7) into(SHORE_DARK, 0.5);
          const dam = Math.hypot(x - DAMX, y - DAMY);
          if (dam < 85 && y > DAMY - 4 && tn(x / 2.2, y / 5, 36) > 0.5 + dam / 260) into(FOAM, 0.8); // rapids
          snowA = rv < -2 ? 0.25 : 0.75; s0 = 208; s1 = 224; s2 = 238;
        } else {
          // ---- Land.
          let e = at(E); let li = at(Li); const ao = at(AO);
          const jit = (tn(x / 6.5, y / 6.5, 5) - 0.5) * 0.15 + (fine - 0.5) * 0.04; // ragged but crisp cover edges
          const broad = tn(x / 42, y / 42, 71) - 0.5;
          let dens = 0, kind = 0; // tree cover: how dense, and 1 broadleaf / 2 conifer
          let snowBase = 0.94, relief = 1, lit = true, snowy = 0;
          if (e > 0.4) {
            // Mountains get relief the coarse grid cannot hold: ridged detail and its own shading.
            const m = e > 0.56 ? 1 : (e - 0.4) / 0.16;
            const r1 = Math.abs(2 * tn(x / 15, y / 15, 9) - 1), r2 = Math.abs(2 * tn((x - 1.4) / 15, (y - 1.4) / 15, 9) - 1);
            const g1 = tn(x / 4.5, y / 4.5, 10), g2 = tn((x - 1.2) / 4.5, (y - 1.2) / 4.5, 10);
            const b1 = Math.abs(2 * tn(x / 41, y / 41, 8) - 1), b2 = Math.abs(2 * tn((x - 2) / 41, (y - 2) / 41, 8) - 1);
            e += m * (0.07 * (0.5 - b1) + 0.04 * (0.5 - r1) + 0.012 * (g1 - 0.5)); li += m * (0.5 * (b2 - b1) + 0.16 * (r2 - r1) + 0.035 * (g1 - g2));
          }
          const eh = e + jit * 0.25;
          const riparian = rv < 3.2 + jit * 22;
          let done = false;
          if (eh > 0.5) {
            done = true; relief = 1.25;
            const glacier = ao * 9 + (e - 0.62) * 2.2 + broad * 0.5; // snow gathers in high basins
            if (eh > 0.76 + broad * 0.1 || (eh > 0.6 && glacier > 0.8)) {
              snowy = 1; lit = false; blend(SNOW_LIT, SNOW_SHADE, -li * 11 - 0.04); const dk = Math.min(0.22, Math.max(0, -li * 3 - 0.12)); c0 *= 1 - dk; c1 *= 1 - dk * 0.9; c2 *= 1 - dk * 0.7;
              if (eh < 0.76 + broad * 0.1) { into(GLACIER, 0.55); if (Math.sin((x * 0.42 + y * 0.9) / 1.9 + 9 * tn(x / 30, y / 30, 12)) > 0.9) into(CREVASSE, 0.6); }
              add((fine - 0.5) * 5); snowBase = 0.98;
            } else if (eh > 0.585) {
              blend(ROCK, ROCK_HIGH, (eh - 0.585) / 0.2);
              const st = Math.sin(e * 300 + 8 * tn(x / 36, y / 36, 11)); add(st * 11 + (fine - 0.5) * 18); if (st > 0.8) add(-16); // tilted strata
              if (li > -0.004 && tn(x / 2.8, y / 2.8, 13) > 0.6) into(SCREE, 0.4); // scree fans on the gentler faces
              if (tn(x / 12, y / 12, 14) + (eh - 0.585) * 2.2 - li * 14 > 0.98) { snowy = 1; lit = false; blend(SNOW_LIT, SNOW_SHADE, -li * 11 - 0.04); } // snow patches lingering in the shade
              snowBase = 0.74;
            } else {
              blend(FELL, FELL_HIGH, (eh - 0.5) / 0.085); add((fine - 0.5) * 14 + broad * 14);
              if (tn(x / 3.4, y / 3.4, 15) > 0.74) into(ROCK, 0.7); // boulders
              dens = 0.14 * (1 - (eh - 0.5) / 0.06); kind = 1; snowBase = 0.95;
            }
          } else if (!riparian && v > 6) {
            const fv = at(F);
            if (fv > -0.13) {
              // Farmland: irregular fields from a stretched cell pattern, whole fields in or out at the edge.
              const u0 = x + at(WX), v0 = y + at(WY); const a = (u0 * cosA + v0 * sinA) / FA, b = (v0 * cosA - u0 * sinA) / FB;
              const ia = Math.floor(a), ib = Math.floor(b);
              let d1 = 1e9, d2 = 1e9, p1x = 0, p1y = 0, p2x = 0, p2y = 0, ci = 0, cj = 0, ci2 = 0, cj2 = 0;
              for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
                const qx = ia + di, qy = ib + dj;
                const sx = (qx + 0.12 + 0.76 * TB[((qy & 255) << 8) | (qx & 255)] - a) * FA, sy = (qy + 0.12 + 0.76 * TB[(((qy + 91) & 255) << 8) | ((qx + 37) & 255)] - b) * FB;
                const dd = sx * sx + sy * sy;
                if (dd < d1) { d2 = d1; p2x = p1x; p2y = p1y; ci2 = ci; cj2 = cj; d1 = dd; p1x = sx; p1y = sy; ci = qx; cj = qy; } else if (dd < d2) { d2 = dd; p2x = sx; p2y = sy; ci2 = qx; cj2 = qy; }
              }
              const idh = hash(ci, cj, 7);
              if (fv + (idh - 0.5) * 0.25 > 0) {
                done = true;
                const ed = (d2 - d1) / (2 * Math.sqrt((p2x - p1x) * (p2x - p1x) + (p2y - p1y) * (p2y - p1y)) + 0.01); // distance to the field boundary
                const pick = (idh * 97) % 1; const bh = hash(ci + ci2, cj + cj2, 17 + ci * ci2 + cj * cj2); // one value per shared boundary
                if (pick > 0.9) { set(MEADOW); dens = 0.95; kind = 1; } // woodlot
                else if (bh > 0.62 && ed < 1.5) { set(MEADOW); dens = 0.9; kind = 1; } // tree line
                else if (ed < 0.6) { if (bh < 0.22) { set(TRACK); snowBase = 0.9; } else if (ed < 0.22) { set(HEDGE); add((fine - 0.5) * 14); snowBase = 0.6; } else { set(MARGIN); add((fine - 0.5) * 8); snowBase = 0.9; } }
                else {
                  const tone = FIELD_TONES[Math.floor(pick * 8.88) % 8]; set(tone);
                  const along = idh > 0.5 ? a * FA : b * FB; const plough = tone === FIELD_TONES[5] ? 5 : 2.2;
                  add((idh - 0.5) * 10 + (fine - 0.5) * 5 + Math.sin(along * 2.1) * plough + broad * 6);
                  if (ed < 1.3) add(-5); // the headland, a touch darker
                  relief = 0.7; snowBase = 0.97;
                  if ((idh * 389) % 1 > 0.9) { // a farmstead: house, barn and yard
                    const hx = p1x + 1.6, hy = p1y - 0.6;
                    if (Math.abs(p1x) < 1.25 && Math.abs(p1y) < 0.85) { set(idh > 0.3 ? ROOF : ROOF_GREY); if (p1y < 0) add(22); relief = 0; snowBase = 0.8; }
                    else if (Math.abs(hx - 3.6) < 0.8 && Math.abs(hy) < 1.1) { set(ROOF_GREY); if (hx < 3.6) add(24); relief = 0; snowBase = 0.8; }
                    else if (d1 < 6.5 + fine * 3) { set(YARD); add((fine - 0.5) * 10); }
                  }
                }
              }
            }
          }
          if (!done) {
            // Wild land: bog and heath, conifer forest thinning towards the fells, broadleaf woods and meadow.
            const bg = at(B) + jit;
            if (riparian) { set(LUSH); dens = 0.62; kind = 1; }
            else if (bg > 0.64 && e < 0.4) {
              blend(BOG, HEATH, (bg - 0.64) / 0.09); add((fine - 0.5) * 11 + broad * 10);
              const pool = tn(x / 7, y / 7, 16) + (fine - 0.5) * 0.1; if (pool > 0.86) { set(POOL); snowBase = 0.9; } else if (pool > 0.77) into(SEDGE, 0.7); else if (tn(x / 9, y / 3, 17) > 0.72) add(-9);
              dens = 0.16; kind = 2;
            } else {
              const cv = at(C) + jit; const tl = 1 - (eh - 0.4) / 0.1; // the treeline follows the relief
              const wood = tn(x / 19, y / 19, 78) + broad * 0.5;
              if (cv > 0.5) {
                blend(MEADOW, FOREST_FLOOR, (cv - 0.5) / 0.08); kind = 2; dens = Math.min(1, (cv - 0.5) / 0.075) * (tl > 1 ? 1 : tl);
                if (tn(x / 24, y / 24, 41) > 0.83 && e < 0.4) { set(CLEARCUT); add((fine - 0.5) * 14); dens = 0.07; } // clear-cuts and glades
                if (eh > 0.4) into(FELL, (eh - 0.4) / 0.1);
              } else { blend(MEADOW, MEADOW_DRY, broad + 0.5); kind = 1; dens = (wood - 0.4) / 0.14; dens = dens > 1 ? 1 : dens; if (eh > 0.4) { into(FELL, (eh - 0.4) / 0.1); dens *= tl; } }
              if (dens < 0.5) add((fine - 0.5) * 9 + (tn(x / 11, y / 11, 79) - 0.5) * 10); // mown and grazed patches
            }
          }
          let treeAt = false;
          if (dens > 0.02) {
            // Individual round crowns on a jittered grid: each tree is present or not, lit from the north-west, with a soft shadow to the south-east.
            const cs = kind === 2 ? 2.5 : 3.3; const gx = x / cs, gy = y / cs; const ix = Math.floor(gx), iy = Math.floor(gy);
            const keep = (dens > 1 ? 1 : dens) * 0.97;
            let best = -1, bnx = 0, bny = 0, bh = 0, shadow = 0;
            for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
              const qx = ix + di, qy = iy + dj; const r0 = (qy & 255) << 8, qxi = qx & 255;
              const h1 = TB[r0 | ((qxi + 11) & 255)]; if (h1 > keep) continue;
              const h2 = TB[r0 | ((qxi + 53) & 255)], h3 = TB[(((qy + 29) & 255) << 8) | qxi], h4 = TB[(((qy + 71) & 255) << 8) | ((qxi + 3) & 255)];
              const ccx = (qx + 0.18 + 0.64 * h2) * cs, ccy = (qy + 0.18 + 0.64 * h3) * cs; const rr = cs * (kind === 2 ? 0.46 + 0.2 * h4 : 0.5 + 0.24 * h4);
              const dx = x - ccx, dy = y - ccy; const q = (dx * dx + dy * dy) / (rr * rr);
              // Of overlapping crowns, the one further south (nearer the viewer's light-side bottom) sits on top.
              if (q < 1) { const top = ccy + (1 - q) * 0.5; if (best < 0 || top > bh) { best = q; bh = top; bnx = dx / rr; bny = dy / rr; } }
              else { const sx = dx - rr * 0.42, sy = dy - rr * 0.52; if (sx * sx + sy * sy < rr * rr) shadow = 1; }
            }
            if (best >= 0) {
              treeAt = true; const grove = tn(x / 14, y / 14, 74) - 0.5; const lightK = -(bnx * 0.62 + bny * 0.78); // 1 facing the light, -1 away
              let sun = 0.5 + 0.5 * lightK * Math.sqrt(1 - best * 0.6) + grove * 0.25;
              if (kind === 2) blend(CONIFER, CONIFER_LIT, sun); else { blend(BROADLEAF, BROADLEAF_LIT, sun); if (grove > 0.12) into(BIRCH, (grove - 0.12) * 2.6); }
              if (best > 0.78) { const e2 = (best - 0.78) / 0.22; c0 *= 1 - 0.22 * e2; c1 *= 1 - 0.18 * e2; c2 *= 1 - 0.12 * e2; } // a soft dark rim
              if (lightK > 0.45 && best < 0.35) add(14 * (lightK - 0.45)); // a small sunlit highlight
              add(broad * 6); sun = sun < 0 ? 0 : sun > 1 ? 1 : sun;
              snowBase = kind === 2 ? 0.25 + sun * 0.55 : 0.6 + sun * 0.25; relief = 0.35;
            } else if (shadow) { c0 *= 0.74; c1 *= 0.79; c2 *= 0.86; snowBase *= 0.85; }
            else if (dens > 0.6) { c0 *= 0.9; c1 *= 0.93; c2 *= 0.95; } // forest floor
          }
          // Shore: sandy beaches in the bays, dark cliffs on the headlands, shingle between.
          const coast = v < 13 ? tn(x / 75, y / 75, 80) : 0;
          if (v < 13 && (v < 2.2 + 9 * (coast > 0.5 ? (coast - 0.5) * 2 : 0) + jit * 16 && !treeAt || v < 1.6)) {
            if (coast < 0.38 && e > 0.085) { blend(CLIFF, CLIFF_LIT, v / 4.5 + (fine - 0.5) * 0.5); if (tn(x / 2, y / 6, 81) > 0.66) add(-14); relief = 1.3; snowBase = 0.5; }
            else if (coast < 0.5 && tn(x / 3, y / 3, 82) > 0.52) { set(ROCK_HIGH); add((fine - 0.5) * 44 - 14); snowBase = 0.8; }
            else { blend(SAND_WET, SAND, v / 2.6); add((fine - 0.5) * 10); snowBase = 0.86; }
            lit = true; snowy = 0;
          } else if (rv < 1.6 + jit * 6 && !treeAt) { into(SAND, 0.6); } // gravel banks
          if (lit) {
            const gain = (e > 0.45 ? 1150 : 1500) * relief; let lc = li * gain; lc = lc < -64 ? -64 : lc > 50 ? 50 : lc;
            if (lc > 0) { c0 += lc * 1.08; c1 += lc; c2 += lc * 0.74; } else { c0 += lc * 1.06; c1 += lc * 0.96; c2 += lc * 0.72; } // warm light, cool blue shadow
            const occ = ao * (e > 0.45 ? 2.4 : 5); const oc = occ > 0.3 ? 0.3 : occ < -0.1 ? -0.1 : occ; c0 *= 1 - oc * 1.1; c1 *= 1 - oc; c2 *= 1 - oc * 0.8;
          }
          if (v < 0.9) into(SHORE_DARK, 0.45); // a fine dark shoreline
          // Winter coat: blue-white, shaded by the relief, thin where trees and rock break through.
          snowA = snowy ? 0.98 : snowBase + broad * 0.12 - (e > 0.585 ? Math.min(0.35, Math.abs(li) * 9) : 0);
          snowA = snowA < 0 ? 0 : snowA > 0.98 ? 0.98 : snowA;
          const sh = li * 900; const st = sh < -1 ? -1 : sh > 1 ? 1 : sh;
          if (st > 0) { s0 = 240 + st * 14; s1 = 243 + st * 10; s2 = 248 + st * 2; } else { s0 = 240 + st * 48; s1 = 243 + st * 34; s2 = 248 + st * 14; }
          const so = ao * 3; if (so > 0) { const q = so > 0.25 ? 0.25 : so; s0 *= 1 - q; s1 *= 1 - q * 0.85; s2 *= 1 - q * 0.6; }
        }
      }
      // Old-atlas finish: slight vignette and paper grain.
      const rx = (x - cx) / 1500, ry = (y - cy) / 1100; const vg = rx * rx + ry * ry; const vig = 1 - 0.08 * (vg > 1 ? 1 : vg); const grain = ((Math.imul(px * 7919 + py * 104729, 2654435761) >>> 24) - 128) * 0.01;
      LD[o] = c0 * vig + grain; LD[o + 1] = c1 * vig + grain; LD[o + 2] = c2 * vig + grain; LD[o + 3] = 255;
      SD[o] = s0; SD[o + 1] = s1; SD[o + 2] = s2; SD[o + 3] = snowA * 255;
    }
  }
  lctx.putImageData(L, 0, 0); sctx.putImageData(S, 0, 0);
  return { land, snow };
}
