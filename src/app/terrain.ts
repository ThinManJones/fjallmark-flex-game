// Paints the fictional region once onto a canvas: sea, coast, farmland, forests, bog, rivers, lakes and a mountain range, plus a snow layer.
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
/** 0 in the lowlands, 1 in the mountain range that fills the north-east. */
const mountainMask = (x: number, y: number) => smooth(clamp(((x - 780) / 700) * 0.75 + ((430 - y) / 600) * 0.55));
const siteDistance = (x: number, y: number) => { let d = 1e9; for (const s of SITES) d = Math.min(d, Math.hypot(s.x - x, s.y - y)); return d; };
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

/** Rivers as meandering centre lines from the mountains to the sea: [x, y, half width]. */
const RIVER_COURSES: [number, number][][] = [
  [[1340, -160], [1215, 10], [1150, 85], [1075, 150], [1035, 215], [960, 262], [868, 345], [770, 418], [705, 505], [662, 600], [575, 690], [480, 752], [395, 792], [300, 810]],
  [[1820, 470], [1560, 520], [1400, 575], [1275, 655], [1150, 742], [1075, 850], [1030, 930], [1010, 1010]],
  [[760, -240], [700, -60], [672, 70], [640, 120], [585, 205], [540, 222]],
  [[1500, 130], [1390, 215], [1290, 300], [1160, 330], [1040, 300], [960, 262]],
];
function riverSegments(): Float32Array {
  const out: number[] = [];
  RIVER_COURSES.forEach((pts, r) => {
    const n = pts.length; const P = (i: number) => pts[Math.max(0, Math.min(n - 1, i))];
    let prev: [number, number, number] | undefined;
    for (let i = 0; i < n - 1; i++) for (let s = 0; s < 8; s++) {
      const t = s / 8; const a = P(i - 1), b = P(i), c = P(i + 1), d = P(i + 2);
      const cr = (k: 0 | 1) => 0.5 * (2 * b[k] + (c[k] - a[k]) * t + (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * t * t + (3 * b[k] - a[k] - 3 * c[k] + d[k]) * t * t * t);
      const u = (i + t) / (n - 1); const x = cr(0), y = cr(1);
      const tx = c[0] - b[0], ty = c[1] - b[1], tl = Math.hypot(tx, ty) || 1;
      const wob = 13 * Math.sin(u * 37 + r * 2.1) + 7 * Math.sin(u * 83 + r); // meanders
      const cur: [number, number, number] = [x - (ty / tl) * wob, y + (tx / tl) * wob, (r === 3 || r === 2 ? 1.3 : 1.6) + 2.4 * u];
      if (prev) out.push(prev[0], prev[1], cur[0], cur[1], prev[2], cur[2]);
      prev = cur;
    }
  });
  return new Float32Array(out);
}

const FIELD_TONES = [[160, 158, 100], [134, 148, 90], [172, 164, 112], [120, 140, 84], [148, 132, 94], [150, 158, 104]];

/**
 * Two passes. The slow shape functions are sampled on a coarse grid, then every output pixel interpolates
 * that grid and applies the colour thresholds itself, so coasts, shores and land-cover edges come out sharp at any size.
 */
export function paintTerrain(scale = 1.25): { land: HTMLCanvasElement; snow: HTMLCanvasElement } {
  const G = 5; // world units per coarse cell
  const gw = Math.ceil((PAINT.x1 - PAINT.x0) / G) + 2, gh = Math.ceil((PAINT.y1 - PAINT.y0) / G) + 2; const N = gw * gh;
  const V = new Float32Array(N), E = new Float32Array(N), K = new Float32Array(N), Li = new Float32Array(N), R = new Float32Array(N);
  const C = new Float32Array(N), B = new Float32Array(N), F = new Float32Array(N), WX = new Float32Array(N), WY = new Float32Array(N);
  const segs = riverSegments(); const ns = segs.length / 6;
  /** Distance to the nearest river bank (negative inside the water). */
  const riverAt = (x: number, y: number): number => {
    let best = 1e9;
    for (let q = 0; q < ns; q++) {
      const o = q * 6; const ax = segs[o], ay = segs[o + 1], bx = segs[o + 2], by = segs[o + 3];
      const dx = bx - ax, dy = by - ay; let t = ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy); t = t < 0 ? 0 : t > 1 ? 1 : t;
      const d = Math.hypot(x - ax - dx * t, y - ay - dy * t) - (segs[o + 4] + (segs[o + 5] - segs[o + 4]) * t);
      if (d < best) best = d;
    }
    return best;
  };
  for (let j = 0; j < gh; j++) for (let i = 0, lb = 0; i < gw; i++) {
    const x = PAINT.x0 + i * G, y = PAINT.y0 + j * G; const k = j * gw + i;
    // Far from any river a lower bound is enough, which skips most of the exact distance work.
    lb = lb - G > 110 ? lb - G : riverAt(x, y);
    const v = (V[k] = landValue(x, y)); const rd = (R[k] = lb);
    let e = elevation(x, y); if (e > 0.1) e = 0.1 + (e - 0.1) * (0.3 + 0.7 * smooth(clamp(rd / 90))); // rivers run in valleys
    E[k] = e;
    let town = 1e9; for (const s of TOWNS) town = Math.min(town, Math.hypot(s.x - x, s.y - y));
    const site = siteDistance(x, y);
    K[k] = Math.min(0.3 - fbm(x / 120, y / 120, 55, 4), 0.42 - e * 1.6, (v - 18) / 200, (site - 55) / 200); // positive inside a lake
    C[k] = fbm(x / 150, y / 150, 57, 3) + 0.5 * e + 0.12 * clamp(1 - y / 1000); // conifer above ~0.56, mixed woodland below
    B[k] = fbm(x / 95, y / 95, 58, 3); // heath and bog where high
    F[k] = Math.max(0.9 - town / 105, (y - 380) / 1400 + fbm(x / 150, y / 150, 82, 3) - 0.8) + 0.4 * (fbm(x / 60, y / 60, 81, 2) - 0.5) - Math.max(0, e - 0.2) * 3.5;
    WX[k] = 60 * (fbm(x / 260, y / 260, 91, 2) - 0.5); WY[k] = 60 * (fbm(x / 260, y / 260, 92, 2) - 0.5);
  }
  // Hillshade with the light in the north-west.
  for (let j = 1; j < gh - 1; j++) for (let i = 1; i < gw - 1; i++) { const k = j * gw + i; Li[k] = (E[k - gw - 1] - E[k + gw + 1]) * 0.7 + (E[k - 1] - E[k + 1]) * 0.35 + (E[k - gw] - E[k + gw]) * 0.35; }

  const w = Math.round((PAINT.x1 - PAINT.x0) * scale), h = Math.round((PAINT.y1 - PAINT.y0) * scale);
  const make = () => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
  const land = make(), snow = make();
  const lctx = land.getContext('2d')!, sctx = snow.getContext('2d')!;
  const L = lctx.createImageData(w, h), S = sctx.createImageData(w, h);
  const deep = [30, 58, 82], mid = [56, 98, 118], shallow = [104, 150, 152], sand = [204, 190, 146], stone = [150, 146, 136];
  const conifer = [52, 82, 60], mixed = [98, 126, 74], meadow = [136, 150, 88], heath = [138, 124, 84], bog = [108, 110, 76];
  const fell = [146, 142, 104], rock = [142, 136, 128], peak = [240, 242, 240], lakeShore = [112, 156, 166], lakeMid = [66, 112, 138], lakeDeep = [44, 84, 116], river = [84, 132, 152];
  const c = [0, 0, 0];
  const set = (a: number[]) => { c[0] = a[0]; c[1] = a[1]; c[2] = a[2]; };
  const blend = (a: number[], b: number[], t: number) => { t = t < 0 ? 0 : t > 1 ? 1 : t; c[0] = a[0] + (b[0] - a[0]) * t; c[1] = a[1] + (b[1] - a[1]) * t; c[2] = a[2] + (b[2] - a[2]) * t; };
  const into = (b: number[], t: number) => { t = t < 0 ? 0 : t > 1 ? 1 : t; c[0] += (b[0] - c[0]) * t; c[1] += (b[1] - c[1]) * t; c[2] += (b[2] - c[2]) * t; };
  const add = (d: number) => { c[0] += d; c[1] += d; c[2] += d; };
  let rv = 0; let k = 0, w00 = 0, w10 = 0, w01 = 0, w11 = 0;
  const at = (A: Float32Array) => A[k] * w00 + A[k + 1] * w10 + A[k + gw] * w01 + A[k + gw + 1] * w11;
  const cx = WORLD.width / 2, cy = WORLD.height / 2; const cosA = Math.cos(0.32), sinA = Math.sin(0.32);
  for (let py = 0; py < h; py++) {
    const y = PAINT.y0 + (py + 0.5) / scale; const gy = (y - PAINT.y0) / G; const j = Math.floor(gy); const fy = gy - j;
    for (let px = 0; px < w; px++) {
      const x = PAINT.x0 + (px + 0.5) / scale; const gx = (x - PAINT.x0) / G; const i = Math.floor(gx); const fx = gx - i;
      k = j * gw + i; w00 = (1 - fx) * (1 - fy); w10 = fx * (1 - fy); w01 = (1 - fx) * fy; w11 = fx * fy;
      const v = at(V); const o = (py * w + px) * 4; let snowA = 0, shade = 0;
      if (v < 0) {
        if (v > -26) blend(shallow, mid, -v / 26); else blend(mid, deep, (-v - 26) / 150);
        const wave = (noise(x / 26, y / 6, 61) - 0.5) * 11 + (noise(x / 5, y / 2.2, 63) - 0.5) * 5; add(wave);
        if (v > -3.2) into([196, 216, 212], 0.7 * (1 + v / 3.2)); // surf
        else if (v > -60 && noise(x / 9, y / 3, 64) > 0.83 - 0.1 * (1 + v / 60)) add(9); // wave crests near the coast
      } else {
        const lk = at(K); const rd = at(R);
        const fine = noise(x / 2.4, y / 2.4, 73); // shared fine texture: tree crowns, stones, edge jitter
        if (lk > 0) {
          if (lk < 0.012) blend(lakeShore, lakeMid, lk / 0.012); else blend(lakeMid, lakeDeep, (lk - 0.012) / 0.09);
          add((noise(x / 20, y / 5, 62) - 0.5) * 9);
          if (lk < 0.004) into([44, 62, 64], 0.55);
          snowA = 0.8;
        } else if (rd < 12 && (rv = riverAt(x, y)) < 0) {
          const d = rv; set(river); add((fine - 0.5) * 8); if (d > -0.9) into([44, 66, 70], 0.55);
          snowA = 0.35;
        } else {
          const e = at(E) + (fine - 0.5) * 0.035; const li = at(Li);
          const jit = (fine - 0.5) * 0.03 + (noise(x / 7, y / 7, 76) - 0.5) * 0.16; // ragged but crisp cover edges
          let trees = 0; let snowBase = 0.86;
          if (e > 0.8) { set(peak); add((fine - 0.5) * 10); snowBase = 0.98; }
          else if (e > 0.62) { blend(rock, [176, 172, 166], (e - 0.62) / 0.18); add((fine - 0.5) * 26 + (noise(x / 6, y / 6, 77) - 0.5) * 16); snowBase = 0.7; }
          else if (e > 0.5) { blend(fell, rock, (e - 0.5) / 0.14); add((fine - 0.5) * 16); if (fine > 0.74) add(-14); snowBase = 0.92; }
          else if (at(F) + jit * 1.6 > 0 && v > 7) {
            // Farmland: a warped patchwork of strips, some left as woodlots.
            const u0 = x + at(WX), v0 = y + at(WY); const a = u0 * cosA + v0 * sinA, b = v0 * cosA - u0 * sinA;
            const row = Math.floor(b / 9); const fr = b / 9 - row; const len = 11 + 13 * hash(row, 3, 5); const aa = (a + 40 * hash(row, 9, 6)) / len; const col = Math.floor(aa); const fc = aa - col;
            const pick = hash(col, row, 7);
            if (pick > 0.84) { set(mixed); trees = 1; }
            else {
              set(FIELD_TONES[Math.floor(pick * 6.66) % 6]); add((hash(col, row, 8) - 0.5) * 14 + (fine - 0.5) * 7 + ((b * 1.9) % 2 < 1 ? 2.5 : -2.5)); // furrows
              if (fr < 0.12 || fc * len < 1.1) into([84, 102, 66], 0.55); // hedges and tracks
              snowBase = 0.96;
            }
          } else {
            const bg = at(B) + jit;
            if (bg > 0.64 && e < 0.4) { blend(bog, heath, (bg - 0.64) / 0.08); add((fine - 0.5) * 18); if (fine > 0.8) into([70, 96, 110], 0.5); snowBase = 0.95; }
            else if (at(C) + jit > 0.56) { set(conifer); into([64, 86, 70], (e - 0.3) / 0.3); trees = 2; }
            else { set(mixed); if (noise(x / 16, y / 16, 78) > 0.66) into(meadow, 0.8); else trees = 1; }
          }
          if (trees) {
            // Emboss the crown texture so the canopy looks lit from the north-west.
            const f2 = noise((x + 0.9) / 2.4, (y + 0.9) / 2.4, 73); const amp = trees === 2 ? 70 : 52;
            add((fine - f2) * amp + (fine > 0.66 ? -9 : 4)); snowBase -= trees === 2 ? 0.3 : 0.2;
          }
          add((noise(x / 38, y / 38, 71) - 0.5) * 12); // broad tonal variation
          if (v < 5 + jit * 14) { if (noise(x / 13, y / 13, 79) > 0.6) { set(stone); add((fine - 0.5) * 30); } else { set(sand); add((fine - 0.5) * 12); } snowBase = 0.8; }
          if (rd < 2.2) into(sand, 0.45 * (1 - rd / 2.2)); // gravel banks
          const light = li * (e > 0.45 ? 900 : 620); const lc = light < -62 ? -62 : light > 54 ? 54 : light;
          c[0] += lc * 1.04; c[1] += lc; c[2] += lc * 0.86; // warm light, cool shadow
          if (v < 1.2) into([48, 60, 58], 0.5); // a fine dark shoreline
          snowA = snowBase + (noise(x / 28, y / 28, 74) - 0.5) * 0.14 - (e > 0.62 && e < 0.8 ? Math.min(0.3, Math.abs(li) * 6) : 0);
          snowA = snowA < 0 ? 0 : snowA > 0.97 ? 0.97 : snowA;
          shade = Math.max(-34, Math.min(12, li * 520));
        }
      }
      // Old-atlas finish: slight vignette and paper grain.
      const rx = (x - cx) / 1500, ry = (y - cy) / 1100; const vig = 1 - 0.2 * Math.min(1, rx * rx + ry * ry); const grain = ((Math.imul(px * 7919 + py * 104729, 2654435761) >>> 24) - 128) * 0.02;
      L.data[o] = c[0] * vig + grain; L.data[o + 1] = c[1] * vig + grain; L.data[o + 2] = c[2] * vig + grain; L.data[o + 3] = 255;
      S.data[o] = 238 + shade; S.data[o + 1] = 241 + shade; S.data[o + 2] = 246 + shade * 0.8; S.data[o + 3] = snowA * 255;
    }
  }
  lctx.putImageData(L, 0, 0); sctx.putImageData(S, 0, 0);
  return { land, snow };
}
