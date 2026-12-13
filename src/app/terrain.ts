// Paints the fictional region once onto a canvas: sea, coast, forest, lakes, mountains, plus a snow layer.
import { HUBS, TOWNS, WORLD } from '../sim/data.ts';

const hash = (x: number, y: number, s: number) => { let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(s, 2147483647); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
const smooth = (t: number) => t * t * (3 - 2 * t);
function noise(x: number, y: number, s: number): number {
  const xi = Math.floor(x), yi = Math.floor(y), fx = smooth(x - xi), fy = smooth(y - yi);
  const a = hash(xi, yi, s), b = hash(xi + 1, yi, s), c = hash(xi, yi + 1, s), d = hash(xi + 1, yi + 1, s);
  return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
}
function fbm(x: number, y: number, s: number, oct = 5): number { let v = 0, a = 0.5, n = 0; for (let i = 0; i < oct; i++) { v += a * noise(x, y, s + i); n += a; x *= 2; y *= 2; a *= 0.5; } return v / n; }
const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x));

const SITES = [...TOWNS, ...HUBS];
/** Signed distance-like value: positive on land, negative at sea, in world units. */
export function landValue(x0: number, y0: number): number {
  // Warp the coordinates so the coast wanders instead of following straight edges.
  const x = x0 + 190 * (fbm(x0 / 520, y0 / 520, 101, 4) - 0.5) + 46 * (fbm(x0 / 130, y0 / 130, 102, 3) - 0.5);
  const y = y0 + 190 * (fbm(x0 / 520, y0 / 520, 103, 4) - 0.5) + 46 * (fbm(x0 / 130, y0 / 130, 104, 3) - 0.5);
  // A west coast leaning north-east and a south coast leaning down to the east, joined by a broad rounded cape.
  const west = x - (300 - 0.22 * (y - 500)); const south = 860 + 0.1 * (x - 800) - y; const R = 330;
  let v = west < R && south < R ? R - Math.hypot(R - west, R - south) : Math.min(west, south);
  // A wide bay south of Stålvik and a long fjord towards Norrsund.
  v = Math.min(v, Math.hypot((x0 - 300) * 0.9, y0 - 800) - 150);
  if (x0 < 610) { const width = 34 * (1 - (x0 - 200) / 420) + 7; const centre = 215 + 30 * Math.sin(x0 / 90) + 0.1 * (x0 - 240); v = Math.min(v, Math.abs(y0 - centre) - width); }
  // The island of Skärö, plus skerries scattered along the coast.
  const dx = x0 - 772, dy = y0 - 915; const island = 54 + 18 * fbm(Math.atan2(dy, dx) * 1.3 + 9, 0.5, 31, 3) - Math.hypot(dx * 0.8, dy * 1.1);
  v = Math.max(v, island);
  if (v < -8 && v > -170) { const sk = fbm(x0 / 34, y0 / 34, 111, 3) - 0.69 - Math.abs(v) / 1500; if (sk > 0) v = Math.max(v, sk * 160); }
  // Every town and hub stands on solid ground.
  for (const s of SITES) v = Math.max(v, 46 - Math.hypot(s.x - x0, s.y - y0));
  return v;
}
export function elevation(x: number, y: number): number {
  const east = clamp((x - 650) / 950); const north = clamp(1 - y / 1000);
  return clamp(0.08 + 0.5 * east * east + 0.22 * north * east + 0.42 * (fbm(x / 210, y / 210, 41, 5) - 0.35) + 0.1 * fbm(x / 50, y / 50, 42, 3));
}
/** The painted area extends past the playable world so panning never shows a blank edge. */
export const PAINT = { x0: -500, y0: -300, x1: WORLD.width + 500, y1: WORLD.height + 300 };

/**
 * Two passes. The slow shape functions are sampled on a coarse grid, then every output pixel interpolates
 * that grid and applies the colour thresholds itself, so coasts and lake shores come out sharp at any size.
 */
export function paintTerrain(scale = 1.25): { land: HTMLCanvasElement; snow: HTMLCanvasElement } {
  const G = 5; // world units per coarse cell
  const gw = Math.ceil((PAINT.x1 - PAINT.x0) / G) + 2, gh = Math.ceil((PAINT.y1 - PAINT.y0) / G) + 2;
  const V = new Float32Array(gw * gh), E = new Float32Array(gw * gh), K = new Float32Array(gw * gh), Li = new Float32Array(gw * gh);
  for (let j = 0; j < gh; j++) for (let i = 0; i < gw; i++) {
    const x = PAINT.x0 + i * G, y = PAINT.y0 + j * G; const k = j * gw + i;
    const v = (V[k] = landValue(x, y)); const e = (E[k] = elevation(x, y));
    Li[k] = elevation(x - 5, y - 5) - elevation(x + 5, y + 5);
    let site = 1e9; for (const s of SITES) site = Math.min(site, Math.hypot(s.x - x, s.y - y));
    K[k] = Math.min(0.3 - fbm(x / 120, y / 120, 55, 4), 0.42 - e, (v - 18) / 200, (site - 55) / 200); // positive inside a lake
  }
  const w = Math.round((PAINT.x1 - PAINT.x0) * scale), h = Math.round((PAINT.y1 - PAINT.y0) * scale);
  const make = () => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
  const land = make(), snow = make();
  const lctx = land.getContext('2d')!, sctx = snow.getContext('2d')!;
  const L = lctx.createImageData(w, h), S = sctx.createImageData(w, h);
  const deep = [38, 66, 84], shallow = [78, 122, 136], shore = [196, 186, 150], low = [98, 124, 84], forest = [66, 98, 72], high = [128, 128, 112], rock = [164, 160, 150], peak = [232, 234, 230], lake = [84, 128, 146];
  const c = [0, 0, 0];
  const set = (a: number[]) => { c[0] = a[0]; c[1] = a[1]; c[2] = a[2]; };
  const blend = (a: number[], b: number[], t: number) => { t = t < 0 ? 0 : t > 1 ? 1 : t; c[0] = a[0] + (b[0] - a[0]) * t; c[1] = a[1] + (b[1] - a[1]) * t; c[2] = a[2] + (b[2] - a[2]) * t; };
  const into = (b: number[], t: number) => { t = t < 0 ? 0 : t > 1 ? 1 : t; c[0] += (b[0] - c[0]) * t; c[1] += (b[1] - c[1]) * t; c[2] += (b[2] - c[2]) * t; };
  for (let py = 0; py < h; py++) {
    const y = PAINT.y0 + (py + 0.5) / scale; const gy = (y - PAINT.y0) / G; const j = Math.floor(gy); const fy = gy - j;
    for (let px = 0; px < w; px++) {
      const x = PAINT.x0 + (px + 0.5) / scale; const gx = (x - PAINT.x0) / G; const i = Math.floor(gx); const fx = gx - i;
      const k = j * gw + i; const w00 = (1 - fx) * (1 - fy), w10 = fx * (1 - fy), w01 = (1 - fx) * fy, w11 = fx * fy;
      const at = (F: Float32Array) => F[k] * w00 + F[k + 1] * w10 + F[k + gw] * w01 + F[k + gw + 1] * w11;
      const v = at(V); const o = (py * w + px) * 4; let snowA = 0, shade = 0;
      if (v < 0) {
        blend(shallow, deep, -v / 110);
        const wave = (noise(x / 22, y / 7, 61) - 0.5) * 9 + (noise(x / 5, y / 2.2, 63) - 0.5) * 4; c[0] += wave; c[1] += wave; c[2] += wave;
        if (v > -4) into([168, 196, 198], 0.55 * (1 + v / 4));
      } else {
        const e = at(E); const lk = at(K);
        if (lk > 0) {
          set(lake); const wave = (noise(x / 18, y / 6, 62) - 0.5) * 9; c[0] += wave; c[1] += wave; c[2] += wave;
          if (lk < 0.012) into([60, 92, 104], 0.6); snowA = 0.78;
        } else {
          if (e < 0.3) blend(low, forest, e / 0.3); else if (e < 0.55) blend(forest, high, (e - 0.3) / 0.25); else if (e < 0.75) blend(high, rock, (e - 0.55) / 0.2); else blend(rock, peak, (e - 0.75) / 0.15);
          if (v < 6) { const keep = [c[0], c[1], c[2]]; set(shore); into(keep, v / 6); }
          const light = at(Li) * 420;
          const trees = e < 0.55 && noise(x / 2.6, y / 2.6, 73) + 0.35 * noise(x / 9, y / 9, 75) > 0.78;
          const grain = (noise(x / 14, y / 14, 71) - 0.5) * 16 + (noise(x / 1.6, y / 1.6, 72) - 0.5) * 9 + (trees ? -13 : 0);
          c[0] += light + grain; c[1] += light + grain; c[2] += light + grain;
          if (v < 1.2) into([52, 62, 58], 0.5); // a fine dark shoreline
          snowA = 0.7 + e * 0.5 + (noise(x / 28, y / 28, 74) - 0.5) * 0.3 + (trees ? -0.24 : 0); snowA = snowA < 0 ? 0 : snowA > 0.96 ? 0.96 : snowA;
          shade = Math.max(-22, Math.min(14, at(Li) * 260));
        }
      }
      L.data[o] = c[0]; L.data[o + 1] = c[1]; L.data[o + 2] = c[2]; L.data[o + 3] = 255;
      S.data[o] = 236 + shade; S.data[o + 1] = 240 + shade; S.data[o + 2] = 244 + shade; S.data[o + 3] = snowA * 255;
    }
  }
  lctx.putImageData(L, 0, 0); sctx.putImageData(S, 0, 0);
  return { land, snow };
}
