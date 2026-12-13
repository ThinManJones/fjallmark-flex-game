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
const mix = (a: number[], b: number[], t: number) => a.map((v, i) => v + (b[i] - v) * clamp(t));

/** Signed distance-like value: positive on land, negative at sea, in world units. */
export function landValue(x: number, y: number): number {
  const west = x - (245 + 120 * fbm(y / 230, 3.1, 11, 4) + 18 * fbm(y / 40, 1.7, 12, 3));
  const south = 835 + 45 * fbm(x / 260, 7.7, 21, 4) + 14 * fbm(x / 45, 2.2, 22, 3) - y;
  let v = Math.min(west, south);
  // A fjord cutting in from the west towards Norrsund.
  if (x < 600) { const width = 30 * (1 - (x - 240) / 380) + 6; const centre = 205 + 26 * Math.sin(x / 85) + 0.06 * (x - 240); v = Math.min(v, Math.abs(y - centre) - width); }
  // The island of Skärö off the south coast.
  const dx = x - 772, dy = y - 915; const island = 52 + 16 * fbm(Math.atan2(dy, dx) * 1.3 + 9, 0.5, 31, 3) - Math.hypot(dx * 0.8, dy * 1.15);
  return Math.max(v, island);
}
export function elevation(x: number, y: number): number {
  const east = clamp((x - 650) / 950); const north = clamp(1 - y / 1000);
  return clamp(0.08 + 0.5 * east * east + 0.22 * north * east + 0.42 * (fbm(x / 210, y / 210, 41, 5) - 0.35) + 0.1 * fbm(x / 50, y / 50, 42, 3));
}
const SITES = [...TOWNS, ...HUBS];
function isLake(x: number, y: number, e: number): boolean {
  if (e > 0.42 || fbm(x / 120, y / 120, 55, 4) > 0.3) return false;
  return !SITES.some((s) => Math.hypot(s.x - x, s.y - y) < 55);
}

/** The painted area extends past the playable world so panning never shows a blank edge. */
export const PAINT = { x0: -500, y0: -300, x1: WORLD.width + 500, y1: WORLD.height + 300 };
export function paintTerrain(scale = 0.4): { land: HTMLCanvasElement; snow: HTMLCanvasElement } {
  const w = Math.round((PAINT.x1 - PAINT.x0) * scale), h = Math.round((PAINT.y1 - PAINT.y0) * scale);
  const make = () => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
  const land = make(), snow = make();
  const lctx = land.getContext('2d')!, sctx = snow.getContext('2d')!;
  const L = lctx.createImageData(w, h), S = sctx.createImageData(w, h);
  const deep = [38, 66, 84], shallow = [78, 122, 136], shore = [196, 186, 150], low = [98, 124, 84], forest = [66, 98, 72], high = [128, 128, 112], rock = [164, 160, 150], peak = [232, 234, 230], lake = [84, 128, 146];
  for (let py = 0; py < h; py++) for (let px = 0; px < w; px++) {
    const x = PAINT.x0 + (px + 0.5) / scale, y = PAINT.y0 + (py + 0.5) / scale; const i = (py * w + px) * 4;
    const v = landValue(x, y); let c: number[]; let snowA = 0;
    if (v < 0) {
      c = mix(shallow, deep, -v / 110);
      const wave = fbm(x / 26, y / 9, 61, 3); c = c.map((k) => k + (wave - 0.5) * 10);
      if (v > -5) c = mix(c, [150, 180, 184], 0.45);
    } else {
      const e = elevation(x, y);
      if (isLake(x, y, e)) { c = lake.map((k) => k + (fbm(x / 20, y / 8, 62, 2) - 0.5) * 10); snowA = 0.75; }
      else {
        c = e < 0.3 ? mix(low, forest, e / 0.3) : e < 0.55 ? mix(forest, high, (e - 0.3) / 0.25) : e < 0.75 ? mix(high, rock, (e - 0.55) / 0.2) : mix(rock, peak, (e - 0.75) / 0.15);
        if (v < 7) c = mix(shore, c, v / 7);
        const light = (elevation(x - 5, y - 5) - elevation(x + 5, y + 5)) * 420;
        const grain = (fbm(x / 7, y / 7, 71, 2) - 0.5) * 22 + (hash(px, py, 72) - 0.5) * 8;
        const trees = e < 0.55 && fbm(x / 3.5, y / 3.5, 73, 2) > 0.58 ? -12 : 0;
        c = c.map((k) => k + light + grain + trees);
        snowA = clamp(0.72 + e * 0.5 + (fbm(x / 30, y / 30, 74, 3) - 0.5) * 0.3 + (trees ? -0.22 : 0), 0, 0.96);
      }
    }
    L.data[i] = c[0]; L.data[i + 1] = c[1]; L.data[i + 2] = c[2]; L.data[i + 3] = 255;
    const sh = v >= 0 ? clamp((elevation(x - 5, y - 5) - elevation(x + 5, y + 5)) * 260, -22, 14) : 0;
    S.data[i] = 236 + sh; S.data[i + 1] = 240 + sh; S.data[i + 2] = 244 + sh; S.data[i + 3] = Math.round(snowA * 255);
  }
  lctx.putImageData(L, 0, 0); sctx.putImageData(S, 0, 0);
  return { land, snow };
}
