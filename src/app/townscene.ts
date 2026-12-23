/**
 * The town close-up: a painted top-down scene of one town, with every customer site, battery plot and meeting place as a clickable lot.
 * Each town has its own shape (harbour, river, cove, island, ring, crossroads...): roads, water and landmarks come from a hand-drawn sketch per town,
 * and the lots are set along those streets by a small placer, so no two towns share a grid.
 * The static town is painted once per show() (and again for snow); each frame adds ownership, progress, glow, light and a little motion.
 */
import { loc } from '../i18n/i18n.ts';
import type { TownSpec } from '../sim/data.ts';
import { SCENE_H, SCENE_W, type BigSite, type Lot, type LotKind, type LotState, type SceneState, type SiteAsset, type TownLayout } from './townTypes.ts';
import { bigScale, drawPlaque, paintBig } from './townBig.ts';

export type RGB = [number, number, number];
type P = [number, number];
export const rgba = (c: RGB, a = 1) => `rgba(${Math.round(c[0])},${Math.round(c[1])},${Math.round(c[2])},${a})`;
const mix = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const shade = (c: RGB, f: number): RGB => (f > 0 ? mix(c, [255, 255, 255], f) : mix(c, [0, 0, 0], -f));
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const hexRgb = (h: string): RGB => { const s = h.replace('#', ''); const n = parseInt(s.length === 3 ? s.split('').map((x) => x + x).join('') : s.slice(0, 6), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
const pick = <T,>(rnd: () => number, a: T[]): T => a[Math.floor(rnd() * a.length) % a.length];

function hash(str: string): number { let h = 2166136261; for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
function seeded(seed: number): () => number {
  let s = (seed >>> 0) || 0x9e3779b9;
  return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
}

// ---------- palette: warm Nordic summer ----------
const MEADOW: RGB = [160, 184, 104], LUSH: RGB = [132, 170, 90], DRY: RGB = [192, 188, 120], GARDEN: RGB = [150, 188, 104];
const CONIFER: RGB = [44, 86, 62], CONIFER_LIT: RGB = [96, 136, 80], BROADLEAF: RGB = [84, 130, 62], BROADLEAF_LIT: RGB = [148, 180, 92], BIRCH: RGB = [128, 168, 84], BIRCH_LIT: RGB = [196, 214, 124];
const ROAD: RGB = [150, 144, 132], ROAD_EDGE: RGB = [110, 102, 88], STREET: RGB = [208, 192, 154], LANE: RGB = [224, 210, 172], PAVING: RGB = [214, 202, 176], COBBLE: RGB = [196, 182, 156], GRAVEL: RGB = [186, 176, 150];
const ASPHALT: RGB = [112, 112, 110], YARD: RGB = [194, 180, 144];
const SEA_TURQ: RGB = [128, 198, 184], SEA_TEAL: RGB = [72, 148, 162], SEA_BLUE: RGB = [44, 102, 136], LAKE: RGB = [64, 116, 136], LAKE_SHALLOW: RGB = [110, 160, 160];
const SAND: RGB = [220, 204, 156], STONE: RGB = [168, 162, 150], ROCK: RGB = [150, 148, 142], EARTH: RGB = [166, 150, 112];
const SNOW: RGB = [244, 246, 248], SNOW_SHADE: RGB = [196, 210, 230], ICE: RGB = [212, 226, 236];
/** House walls as seen on the sunny south side: falu red most of all, then ochre, cream, pale blue, yellow, white and sage. */
const WALLS: RGB[] = [[160, 56, 44], [160, 56, 44], [152, 50, 40], [216, 168, 86], [238, 226, 196], [170, 198, 214], [236, 210, 140], [244, 242, 234], [172, 188, 152]];
/** Roofs are darker: slate, black tin, brick red, moss green. */
const ROOFS: RGB[] = [[156, 74, 56], [172, 86, 62], [138, 66, 52], [96, 62, 54], [82, 80, 88], [74, 92, 84], [184, 100, 70]];
const SHADOW = 'rgba(30,30,40,0.26)';
const CHROME = '#141d1c';
/** The painting runs this far past the scene on every side, so a host of any shape shows countryside instead of bars. */
const EXT = 320;
/** The part of the scene the view is fitted to: all lots, with a little air. */
const FOCUS = { x: 40, y: 60, w: 1520, h: 900 };
/** Lots stay inside this box. */
const BX0 = 60, BY0 = 80, BX1 = 1540, BY1 = 940;

// ---------- geometry ----------
/** A smooth curve through control points (Catmull-Rom), sampled about every `step` px. */
function spline(ctrl: P[], closed = false, step = 12): P[] {
  const n = ctrl.length; const out: P[] = [];
  const at = (i: number) => (closed ? ctrl[(i + n) % n] : ctrl[clamp(i, 0, n - 1)]);
  const f = (a: number, b: number, c: number, d: number, t: number) => 0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (-a + 3 * b - 3 * c + d) * t * t * t);
  for (let i = 0; i < (closed ? n : n - 1); i++) {
    const p0 = at(i - 1), p1 = at(i), p2 = at(i + 1), p3 = at(i + 2); const k = Math.max(2, Math.ceil(Math.hypot(p2[0] - p1[0], p2[1] - p1[1]) / step));
    for (let j = 0; j < k; j++) { const t = j / k; out.push([f(p0[0], p1[0], p2[0], p3[0], t), f(p0[1], p1[1], p2[1], p3[1], t)]); }
  }
  out.push(closed ? [out[0][0], out[0][1]] : [ctrl[n - 1][0], ctrl[n - 1][1]]);
  return out;
}
/** Mark every cell whose centre is inside the rings (even-odd), a row at a time. */
function scanFill(a: Uint8Array, rings: P[][]): void {
  for (let j = 0; j < GY; j++) {
    const y = cellY(j); const xs: number[] = [];
    for (const r of rings) for (let i = 0, k = r.length - 1; i < r.length; k = i++) { const [xi, yi] = r[i], [xk, yk] = r[k]; if ((yi > y) !== (yk > y)) xs.push(((xk - xi) * (y - yi)) / (yk - yi) + xi); }
    xs.sort((p, q) => p - q);
    for (let n = 0; n + 1 < xs.length; n += 2) { const i0 = Math.max(0, Math.ceil((xs[n] + EXT) / C - 0.5)), i1 = Math.min(GX - 1, Math.floor((xs[n + 1] + EXT) / C - 0.5)); for (let i = i0; i <= i1; i++) a[j * GX + i] = 1; }
  }
}
/** A lumpy ellipse as control points. */
function blob(cx: number, cy: number, rx: number, ry: number, seed: number, n = 12, wob = 0.14): P[] {
  const r = seeded(seed); const out: P[] = [];
  for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2; const k = 1 + (r() - 0.5) * 2 * wob; out.push([cx + Math.cos(a) * rx * k, cy + Math.sin(a) * ry * k]); }
  return out;
}

// ---------- a coarse grid over the whole painting, for placing lots and houses ----------
const C = 8, GX = Math.ceil((SCENE_W + 2 * EXT) / C), GY = Math.ceil((SCENE_H + 2 * EXT) / C);
const ci = (x: number) => clamp(Math.floor((x + EXT) / C), 0, GX - 1), cj = (y: number) => clamp(Math.floor((y + EXT) / C), 0, GY - 1);
const cellX = (i: number) => -EXT + (i + 0.5) * C, cellY = (j: number) => -EXT + (j + 0.5) * C;
function stamp(a: Uint8Array, pts: P[], r: number): void {
  r = Math.max(r, C * 0.72);
  for (let s = 1; s < pts.length; s++) {
    const [ax, ay] = pts[s - 1], [bx, by] = pts[s]; const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / (C / 2)));
    for (let k = 0; k <= n; k++) {
      const x = ax + ((bx - ax) * k) / n, y = ay + ((by - ay) * k) / n;
      for (let j = cj(y - r); j <= cj(y + r); j++) for (let i = ci(x - r); i <= ci(x + r); i++) { const dx = cellX(i) - x, dy = cellY(j) - y; if (dx * dx + dy * dy <= r * r) a[j * GX + i] = 1; }
    }
  }
}
function fillCells(a: Uint8Array, x0: number, y0: number, x1: number, y1: number): void { for (let j = cj(y0); j <= cj(y1 - 0.01); j++) for (let i = ci(x0); i <= ci(x1 - 0.01); i++) a[j * GX + i] = 1; }
function anyCells(a: Uint8Array, x0: number, y0: number, x1: number, y1: number): boolean { for (let j = cj(y0); j <= cj(y1 - 0.01); j++) for (let i = ci(x0); i <= ci(x1 - 0.01); i++) if (a[j * GX + i]) return true; return false; }
function sat(a: Uint8Array): Int32Array {
  const W = GX + 1; const s = new Int32Array(W * (GY + 1));
  for (let j = 0; j < GY; j++) { let row = 0; for (let i = 0; i < GX; i++) { row += a[j * GX + i]; s[(j + 1) * W + i + 1] = s[j * W + i + 1] + row; } }
  return s;
}
function rsum(s: Int32Array, x0: number, y0: number, x1: number, y1: number): number {
  const W = GX + 1; const i0 = ci(x0), j0 = cj(y0), i1 = ci(x1 - 0.01), j1 = cj(y1 - 0.01);
  return s[(j1 + 1) * W + i1 + 1] - s[j0 * W + i1 + 1] - s[(j1 + 1) * W + i0] + s[j0 * W + i0];
}
/** Distance in px from every cell to the nearest set cell (two-pass chamfer). */
function chamfer(src: Uint8Array): Float32Array {
  const d = new Float32Array(GX * GY); const D = C, E = C * 1.414;
  for (let k = 0; k < d.length; k++) d[k] = src[k] ? 0 : 1e6;
  for (let j = 0; j < GY; j++) for (let i = 0; i < GX; i++) {
    const k = j * GX + i; let v = d[k];
    if (i > 0) v = Math.min(v, d[k - 1] + D); if (j > 0) { v = Math.min(v, d[k - GX] + D); if (i > 0) v = Math.min(v, d[k - GX - 1] + E); if (i < GX - 1) v = Math.min(v, d[k - GX + 1] + E); }
    d[k] = v;
  }
  for (let j = GY - 1; j >= 0; j--) for (let i = GX - 1; i >= 0; i--) {
    const k = j * GX + i; let v = d[k];
    if (i < GX - 1) v = Math.min(v, d[k + 1] + D); if (j < GY - 1) { v = Math.min(v, d[k + GX] + D); if (i < GX - 1) v = Math.min(v, d[k + GX + 1] + E); if (i > 0) v = Math.min(v, d[k + GX - 1] + E); }
    d[k] = v;
  }
  return d;
}

// ---------- town sketches ----------
interface Road { pts: P[]; w: number; kind: 'main' | 'street' | 'lane'; dead: boolean }
interface WaterBody { kind: 'sea' | 'lake'; rings: P[][] }
interface River { pts: P[]; w: number; rapids?: [number, number] }
interface Area { kind: 'green' | 'allotment' | 'rocks'; x: number; y: number; w: number; h: number }
interface Targets { square: P; church: P; townhall: P; substation: P; gridoffice: P; sports: P; station?: P; mill?: P; industry: P[]; freezer: P[]; ev: P[]; heatpump: P[]; /** Places with a backup generator; near the public buildings when not given. */ genset?: P[] }
interface Feat {
  name: string; roads: Road[]; rail: P[] | null; water: WaterBody[]; rivers: River[]; piers: { pts: P[]; w: number }[]; quays: P[][]; skerries: P[]; areas: Area[];
  rocky: boolean; birch: number; fields: number; t: Targets; industry: string[];
}
const RW = { main: 18, street: 13, lane: 9 };
const rd = (kind: Road['kind'], ...ctrl: P[]): Road => ({ pts: spline(ctrl), w: RW[kind], kind, dead: false });
const dead = (kind: Road['kind'], ...ctrl: P[]): Road => ({ ...rd(kind, ...ctrl), dead: true });
const loop = (kind: Road['kind'], ctrl: P[]): Road => ({ pts: spline(ctrl, true), w: RW[kind], kind, dead: false });
const FAR = 2600;
/** Sea on one side of a shore line; `side` lists far-away corners that close the polygon on the water side. */
const sea = (shore: P[], ...side: P[]): WaterBody => ({ kind: 'sea', rings: [[...spline(shore), ...side]] });
const lake = (cx: number, cy: number, rx: number, ry: number, seed: number): WaterBody => ({ kind: 'lake', rings: [spline(blob(cx, cy, rx, ry, seed), true)] });
const riv = (w: number, ...ctrl: P[]): River => ({ pts: spline(ctrl), w });
const base = (name: string, t: Targets, roads: Road[], more: Partial<Feat> = {}): Feat => ({ name, roads, rail: null, water: [], rivers: [], piers: [], quays: [], skerries: [], areas: [], rocky: false, birch: 0.3, fields: 1, t, industry: ['sawmill'], ...more });

const SKETCH: Record<string, () => Feat> = {
  // Tallfors: a mill town where the railway and the high road cross a river at its rapids.
  T01: () => {
    const river = riv(46, [1010, -400], [960, 60], [1020, 260], [958, 470], [1010, 700], [952, 900], [990, 1400]); river.rapids = [0.22, 0.36];
    return base(loc('Mill town at the rapids'), {
      square: [500, 400], church: [330, 380], townhall: [480, 570], substation: [1230, 120], gridoffice: [1400, 560], sports: [400, 870], station: [470, 230],
      industry: [[1150, 330], [820, 640]], freezer: [[780, 300], [1350, 310], [260, 320]], ev: [[720, 560], [400, 640], [1130, 540]],
      heatpump: [[220, 660], [420, 740], [740, 830], [1200, 760], [1400, 680], [800, 120], [1420, 860]],
    }, [
      rd('main', [-400, 560], [250, 520], [620, 470], [990, 470], [1300, 430], [1600, 380], [2000, 360]),
      rd('street', [600, -400], [620, 180], [620, 470], [580, 760], [640, 1400]),
      rd('street', [990, 470], [1180, 640], [1250, 900], [1300, 1400]),
      dead('lane', [250, 520], [215, 740], [300, 880]), dead('lane', [620, 320], [400, 300], [210, 330]),
      dead('lane', [1300, 430], [1420, 260], [1400, 130]), dead('lane', [580, 760], [760, 790], [860, 850]),
    ], { rivers: [river], rail: spline([[-400, 220], [300, 190], [800, 200], [1200, 240], [1600, 230], [2000, 180]]), areas: [{ kind: 'allotment', x: 270, y: 560, w: 150, h: 96 }], birch: 0.2, industry: ['sawmill', 'paper'] });
  },
  // Norrsund: a long bridge across the sound, the main street along the shore and the church on the point.
  T02: () => base(loc('Bridge town on the sound'), {
    square: [820, 330], church: [990, 300], townhall: [680, 560], substation: [1420, 860], gridoffice: [1200, 620], sports: [260, 860],
    industry: [[300, 200]], freezer: [[1260, 380], [520, 260]], ev: [[960, 540], [560, 340]], heatpump: [[380, 540], [560, 640], [420, 800], [1060, 660], [1300, 730]],
  }, [
    rd('main', [-400, 380], [300, 400], [700, 440], [900, 400], [1060, 260], [1200, 90], [1360, -400]),
    rd('street', [700, 440], [1100, 500], [1500, 470], [2000, 480]),
    rd('street', [900, 400], [860, 700], [900, 1400]),
    rd('street', [300, 400], [260, 700], [180, 1000], [150, 1400]),
    dead('lane', [860, 700], [1100, 760], [1250, 880]), dead('lane', [700, 440], [620, 690], [500, 790]), dead('lane', [1500, 470], [1450, 700]),
  ], {
    water: [{ kind: 'sea', rings: [[...spline([[440, -400], [560, -120], [820, 100], [1100, 200], [1400, 245], [1700, 255], [2000, 275]]), [FAR, -FAR]], spline(blob(1720, -220, 220, 120, 7), true)] }],
    piers: [{ pts: [[1180, 260], [1210, 170]], w: 10 }, { pts: [[730, 50], [700, -40]], w: 10 }], birch: 0.4, industry: ['dairy'],
  }),
  // Isfjärd: a narrow bay from the west, the town round its head, a switchback road up to the church on the rock.
  T03: () => base(loc('Bay-head town under the rock'), {
    square: [850, 590], church: [1080, 220], townhall: [930, 650], substation: [1420, 150], gridoffice: [1300, 640], sports: [560, 870],
    industry: [[1330, 780]], freezer: [[430, 250], [360, 770]], ev: [[880, 400], [1110, 620]], heatpump: [[700, 830], [1090, 390], [1400, 420], [240, 180], [1000, 860]],
  }, [
    rd('main', [-400, 250], [200, 270], [540, 340], [760, 500], [1100, 480], [1500, 540], [2000, 520]),
    rd('street', [760, 500], [560, 690], [200, 760], [-400, 820]),
    rd('street', [1000, 490], [960, 340], [1120, 280], [1040, 160], [1160, -400]),
    rd('street', [1220, 505], [1160, 760], [1260, 1400]),
    dead('lane', [540, 340], [560, 140]), dead('lane', [1500, 540], [1460, 780]),
  ], {
    water: [sea([[-400, 300], [60, 320], [260, 380], [420, 405], [560, 455], [655, 515], [610, 580], [460, 598], [300, 640], [100, 690], [-400, 740]], [-FAR, 740], [-FAR, 300])],
    piers: [{ pts: [[420, 420], [400, 470]], w: 8 }, { pts: [[300, 650], [310, 600]], w: 8 }], skerries: [[260, 520], [120, 500], [-120, 540]],
    areas: [{ kind: 'rocks', x: 1300, y: 250, w: 100, h: 74 }, { kind: 'rocks', x: 250, y: 860, w: 120, h: 70 }, { kind: 'rocks', x: 820, y: 800, w: 80, h: 60 }],
    rocky: true, birch: 0.45, fields: 0.6,
  }),
  // Stålvik: a planned steel town, avenues out from a round centre, the works and the station by the railway.
  T04: () => {
    const cx = 760, cy = 500; const ring: P[] = []; for (let i = 0; i < 12; i++) { const a = (i / 12) * Math.PI * 2; ring.push([cx + Math.cos(a) * 320, cy + Math.sin(a) * 235]); }
    return base(loc('Steel town round a ring'), {
      square: [700, 440], church: [840, 410], townhall: [690, 570], substation: [1440, 880], gridoffice: [1180, 470], sports: [240, 820], station: [1000, 190],
      industry: [[1260, 210], [1430, 400]], freezer: [[1250, 700], [1400, 640], [1330, 850], [1130, 830], [1100, 690], [1480, 760], [1260, 570], [980, 860]],
      ev: [[560, 380], [950, 380], [560, 640], [960, 640], [420, 300], [1100, 380], [420, 700], [620, 840]],
      heatpump: [[200, 250], [360, 170], [560, 170], [180, 620], [430, 880], [180, 430], [820, 860], [880, 170], [380, 480], [700, 140]],
    }, [
      rd('main', [-400, 470], [200, 480], [470, 500], [760, 500], [1050, 520], [1400, 560], [2000, 560]),
      rd('street', [700, -400], [720, 280], [760, 500], [800, 720], [880, 1400]),
      loop('street', ring),
      rd('lane', [760, 500], [560, 660], [300, 900], [100, 1400]),
      dead('lane', [1050, 520], [1150, 720], [1300, 810], [1460, 780]),
      dead('lane', [470, 500], [300, 300], [260, 140]),
    ], { rail: spline([[400, -400], [1000, 140], [1300, 300], [1600, 420], [2000, 500]]), birch: 0.25, fields: 0.7, industry: ['foundry', 'foundry'] });
  },
  // Stålvik hamn: a fishing harbour on a curved bay, cold stores along the quay, the town climbing the hill behind.
  T05: () => base(loc('Fishing harbour on the bay'), {
    square: [820, 590], church: [470, 200], townhall: [720, 510], substation: [130, 600], gridoffice: [420, 620], sports: [880, 180],
    industry: [[1170, 260]], freezer: [[560, 790], [800, 760], [1040, 700], [1230, 620], [330, 830], [1300, 470]],
    ev: [[700, 540], [1000, 480], [460, 540], [1160, 380], [330, 300]], heatpump: [[320, 420], [560, 320], [760, 330], [200, 160]],
  }, [
    rd('main', [-400, 740], [300, 750], [650, 680], [950, 620], [1170, 550], [1310, 420], [1400, 200], [1450, -400]),
    rd('street', [650, 680], [560, 440], [620, 220], [580, -400]),
    rd('street', [300, 750], [260, 480], [160, 200], [100, -400]),
    dead('lane', [950, 620], [930, 420], [1060, 300]), rd('lane', [560, 440], [260, 480]), dead('lane', [620, 220], [900, 170]),
  ], {
    water: [sea([[-400, 900], [300, 915], [650, 850], [950, 790], [1200, 730], [1390, 600], [1490, 380], [1550, 140], [1600, -400]], [FAR, -FAR], [FAR, FAR], [-400, FAR])],
    quays: [[[440, 880], [650, 838], [950, 778], [1190, 718], [1360, 612]]],
    piers: [{ pts: [[1500, 590], [1400, 760], [1240, 860]], w: 14 }, { pts: [[700, 845], [720, 950]], w: 18 }, { pts: [[1010, 790], [1050, 900]], w: 18 }, { pts: [[1300, 680], [1390, 740]], w: 12 }],
    birch: 0.35, fields: 0.6, industry: ['dairy'],
  }),
  // Gråvik: a round cove with grey rock, the village ringed round the water.
  T06: () => base(loc('Village round a rocky cove'), {
    square: [700, 330], church: [1300, 760], townhall: [560, 320], substation: [1420, 140], gridoffice: [1290, 560], sports: [250, 180],
    industry: [], freezer: [[480, 760], [1150, 770], [300, 760], [1420, 640]], ev: [[900, 290], [340, 600], [1140, 350], [640, 180], [1050, 180]],
    heatpump: [[180, 700], [300, 440], [1300, 340], [1450, 480], [520, 500], [140, 860], [1000, 140], [440, 180]],
  }, [
    rd('main', [-400, 860], [380, 840], [480, 620], [600, 450], [820, 400], [1060, 450], [1160, 640], [1230, 820], [1500, 860], [2000, 850]),
    rd('street', [820, 400], [790, 200], [860, -400]),
    dead('lane', [480, 620], [250, 520], [120, 330]), dead('lane', [1060, 450], [1320, 420], [1450, 250]), dead('lane', [790, 200], [550, 190], [350, 140]),
  ], {
    water: [sea([[-400, 960], [400, 940], [560, 860], [600, 700], [660, 560], [800, 505], [960, 545], [1040, 680], [1080, 860], [1300, 930], [2000, 950]], [FAR, FAR], [-FAR, FAR])],
    piers: [{ pts: [[612, 720], [690, 705]], w: 10 }, { pts: [[1050, 700], [975, 690]], w: 10 }, { pts: [[800, 508], [805, 570]], w: 9 }],
    skerries: [[300, 1010], [1160, 1010], [760, 1060], [1500, 1040], [60, 1080]], areas: [{ kind: 'rocks', x: 1080, y: 880, w: 110, h: 50 }, { kind: 'rocks', x: 470, y: 880, w: 90, h: 50 }],
    rocky: true, birch: 0.4, fields: 0.7,
  }),
  // Kvarnlid: a hillside village on a mill stream, with a millpond, allotments and a winding road.
  T07: () => base(loc('Hillside village on the mill stream'), {
    square: [600, 390], church: [470, 220], townhall: [800, 340], substation: [1450, 880], gridoffice: [1310, 690], sports: [230, 180], mill: [930, 520],
    industry: [], freezer: [[1100, 720], [330, 890]], ev: [[810, 610], [560, 240], [1360, 420]], heatpump: [[150, 580], [900, 790], [1450, 300], [880, 200], [1050, 860], [180, 800]],
  }, [
    rd('main', [-400, 400], [250, 430], [480, 320], [700, 470], [900, 430], [1200, 560], [1500, 520], [2000, 600]),
    rd('street', [650, -400], [680, 200], [700, 470], [650, 760], [720, 1400]),
    dead('lane', [800, 452], [850, 300], [960, 190]), dead('lane', [250, 430], [220, 700]), dead('lane', [1200, 560], [1250, 800], [1150, 900]),
  ], {
    water: [lake(1160, 290, 150, 90, 71)], rivers: [riv(26, [2000, 120], [1500, 160], [1270, 270]), riv(24, [1075, 325], [1030, 350], [880, 470], [760, 560], [600, 650], [350, 800], [-400, 920])],
    areas: [{ kind: 'allotment', x: 380, y: 545, w: 170, h: 100 }], birch: 0.5, fields: 1.2,
  }),
  // Björkhamn: a birch-lined harbour town on a bay, marina pontoons, the shore street and streets fanning inland.
  T08: () => base(loc('Birch harbour with a marina'), {
    square: [600, 560], church: [570, 300], townhall: [720, 650], substation: [1450, 120], gridoffice: [1060, 500], sports: [950, 150],
    industry: [[1440, 450]], freezer: [[620, 770], [1000, 780], [1450, 800], [1170, 760], [1300, 720], [820, 720], [1480, 620]],
    ev: [[500, 420], [720, 480], [1000, 300], [1300, 250], [760, 200], [1400, 350], [960, 600]],
    heatpump: [[460, 140], [650, 150], [420, 320], [1250, 520], [1100, 150], [1450, 220], [1060, 680], [1320, 470], [620, 410]],
  }, [
    rd('main', [220, -400], [300, 200], [380, 460], [470, 700], [800, 820], [1200, 870], [2000, 885]),
    rd('street', [380, 460], [800, 420], [1200, 380], [1600, 300], [2000, 280]),
    rd('street', [1200, 380], [1160, -400]),
    rd('lane', [800, 420], [880, 640], [900, 820]), rd('lane', [1200, 380], [1320, 620], [1350, 860]),
    dead('lane', [800, 420], [760, 180], [600, 120]), dead('lane', [1600, 300], [1480, 560], [1500, 700]),
  ], {
    water: [sea([[120, -400], [150, 100], [250, 330], [200, 560], [330, 780], [640, 905], [1000, 955], [1300, 968], [2000, 975]], [FAR, FAR], [-FAR, FAR], [-FAR, -400])],
    quays: [[[520, 860], [700, 914], [900, 944]]],
    piers: [{ pts: [[232, 420], [120, 430]], w: 8 }, { pts: [[226, 480], [114, 492]], w: 8 }, { pts: [[214, 540], [104, 556]], w: 8 }, { pts: [[205, 600], [90, 620]], w: 9 }, { pts: [[260, 700], [150, 750]], w: 9 }, { pts: [[600, 890], [580, 990]], w: 12 }, { pts: [[860, 945], [870, 1030]], w: 12 }],
    birch: 0.8, fields: 0.6,
  }),
  // Solnäs: farm country, two roads meeting at a village green with a maypole, a lake with a beach to the north-east.
  T09: () => base(loc('Crossroads village by the lake'), {
    square: [880, 600], church: [880, 420], townhall: [620, 640], substation: [180, 180], gridoffice: [500, 470], sports: [1220, 820],
    industry: [], freezer: [[250, 720], [1320, 760], [150, 500], [1000, 860]], ev: [[600, 720], [960, 700], [480, 390], [1300, 540], [1000, 470], [420, 640]],
    heatpump: [[400, 290], [580, 230], [950, 260], [340, 820], [1180, 460], [1420, 820], [600, 860], [1000, 150]],
  }, [
    rd('main', [-400, 620], [350, 580], [760, 520], [1100, 600], [1500, 640], [2000, 700]),
    rd('street', [700, -400], [740, 250], [760, 520], [820, 800], [760, 1400]),
    dead('lane', [760, 520], [1000, 400], [1180, 330]), dead('lane', [350, 580], [300, 820]), dead('lane', [1100, 600], [1150, 840]),
    dead('lane', [740, 250], [480, 230], [300, 280]), dead('lane', [1500, 640], [1480, 860]),
  ], { water: [lake(1500, 40, 380, 250, 93)], areas: [{ kind: 'green', x: 618, y: 404, w: 104, h: 82 }], birch: 0.5, fields: 1.6 }),
  // Skärö: an island village with a causeway to the mainland and a little harbour on the south side.
  T10: () => base(loc('Island village with a causeway'), {
    square: [760, 600], church: [1000, 220], townhall: [900, 620], substation: [1320, 380], gridoffice: [500, 450], sports: [500, 260],
    industry: [], freezer: [[700, 820], [1000, 800]], ev: [[600, 650], [1100, 460]], heatpump: [[400, 560], [1060, 660], [640, 300], [1250, 520], [320, 720]],
  }, [
    loop('street', [[400, 300], [800, 220], [1200, 290], [1320, 560], [1060, 780], [650, 800], [330, 660], [270, 450]]),
    rd('main', [1200, 290], [1450, 210], [1700, 60], [2000, -200]),
    rd('lane', [800, 220], [790, 500], [650, 800]),
    dead('lane', [790, 500], [1050, 560]), dead('lane', [330, 660], [200, 560]),
  ], {
    water: [{ kind: 'sea', rings: [[[-FAR, -FAR], [FAR, -FAR], [FAR, FAR], [-FAR, FAR]], spline([[130, 330], [300, 170], [520, 140], [700, 90], [900, 130], [1100, 100], [1300, 190], [1440, 270], [1500, 420], [1545, 560], [1430, 700], [1300, 830], [1150, 880], [950, 965], [800, 930], [620, 960], [450, 925], [300, 850], [180, 760], [110, 620], [80, 470]], true), [...spline([[1560, -400], [1640, 0], [1800, 160], [2000, 260]]), [FAR, FAR * 0.1], [FAR, -FAR]]] }],
    piers: [{ pts: [[700, 935], [690, 1010]], w: 12 }, { pts: [[920, 935], [940, 1010]], w: 12 }, { pts: [[470, 915], [420, 980]], w: 9 }],
    skerries: [[1640, 720], [1700, 880], [180, 980], [40, 220], [1560, 990], [300, 40], [-120, 600]], areas: [{ kind: 'rocks', x: 1370, y: 600, w: 80, h: 60 }],
    rocky: true, birch: 0.4, fields: 0.5,
  }),
};
/** A town without a sketch gets a plain crossroads village. */
const fallback = (): Feat => base(loc('Crossroads village'), {
  square: [800, 430], church: [960, 400], townhall: [650, 560], substation: [1420, 150], gridoffice: [1200, 620], sports: [260, 820],
  industry: [[1300, 300]], freezer: [[1200, 760], [400, 760], [1000, 840]], ev: [[700, 300], [950, 600], [500, 450]], heatpump: [[300, 300], [520, 200], [1100, 220], [300, 620], [700, 820], [1350, 500]],
}, [rd('main', [-400, 520], [400, 500], [800, 500], [1200, 470], [2000, 520]), rd('street', [780, -400], [800, 500], [760, 1400]), dead('lane', [400, 500], [380, 800]), dead('lane', [1200, 470], [1250, 760])]);

// ---------- layout ----------
const SIZE: Record<string, [number, number]> = {
  industry: [230, 150], freezer: [150, 68], genset: [112, 70], heatpump: [140, 94], ev: [106, 70],
  substation: [170, 120], plot: [100, 75], gridoffice: [120, 80], townhall: [140, 95], sports: [240, 150], square: [116, 96], church: [96, 74], station: [120, 40], mill: [70, 54],
};
/** Ground for a big customer, and how many a town has room for. */
const BIG = { w: 200, h: 130, max: 8 };
interface Deco { key: string; kind: 'square' | 'church' | 'station' | 'mill'; x: number; y: number; w: number; h: number }
interface Plan {
  spec: TownSpec; seed: number; feat: Feat; lots: Lot[]; deco: Deco[]; industryKind: Record<number, string>;
  /** Grid layers: water; road and rail cores; what a house may not stand on; what counts as built-up. */
  water: Uint8Array; hard: Uint8Array; built: Uint8Array;
  /** Ground kept free for big customers (the grid company's view only). */ ground: Lot[]; grid: boolean;
}
const planCache = new Map<string, Plan>();
type Need = 'road' | 'rail' | 'any' | null;

function plan(spec: TownSpec, grid = false): Plan {
  const cacheKey = grid ? `${spec.id}:grid` : spec.id; const hit = planCache.get(cacheKey); if (hit) return hit;
  const seed = hash(spec.id + spec.name); const rnd = seeded(seed);
  const feat = (SKETCH[spec.scene ?? spec.id] ?? fallback)();
  const N = GX * GY; const water = new Uint8Array(N), road = new Uint8Array(N), rail = new Uint8Array(N), block = new Uint8Array(N), hard = new Uint8Array(N), built = new Uint8Array(N);
  // Water: seas and lakes cell by cell, rivers stamped along their line.
  for (const wb of feat.water) scanFill(water, wb.rings);
  for (const r of feat.rivers) stamp(water, r.pts, r.w / 2);
  for (const r of feat.roads) { stamp(road, r.pts, r.w / 2); stamp(block, r.pts, r.w / 2 + 7); }
  if (feat.rail) { stamp(rail, feat.rail, 6); stamp(block, feat.rail, 15); }
  // Lots and houses keep two cells clear of the shore, so nothing stands on the beach.
  for (let j = 0; j < GY; j++) for (let i = 0; i < GX; i++) if (water[j * GX + i]) for (let dj = -2; dj <= 2; dj++) for (let di = -2; di <= 2; di++) { const a = i + di, b = j + dj; if (a >= 0 && a < GX && b >= 0 && b < GY) { block[b * GX + a] = 1; hard[b * GX + a] = 1; } }
  for (const q of feat.quays) stamp(hard, spline(q), 15);
  for (const a of feat.areas) { fillCells(block, a.x - 6, a.y - 6, a.x + a.w + 6, a.y + a.h + 6); fillCells(hard, a.x, a.y, a.x + a.w, a.y + a.h); fillCells(built, a.x, a.y, a.x + a.w, a.y + a.h); }
  for (let k = 0; k < N; k++) { if (water[k] || road[k] || rail[k]) hard[k] = 1; if (road[k]) built[k] = 1; }
  let bs = sat(block); const rs = sat(road), ls = sat(rail);
  const findSpot = (w: number, h: number, t: P, need: Need, gap: number): P | null => {
    let best: P | null = null, bd = Infinity; const F = 34;
    // Candidate top-left corners on an 8 px lattice, searched in growing square rings round the target, until no ring can beat the best.
    const ix0 = Math.ceil(BX0 / 8), ix1 = Math.floor((BX1 - w) / 8), iy0 = Math.ceil(BY0 / 8), iy1 = Math.floor((BY1 - h) / 8);
    const tx = clamp(Math.round((t[0] - w / 2) / 8), ix0, ix1), ty = clamp(Math.round((t[1] - h / 2) / 8), iy0, iy1);
    const maxK = Math.max(tx - ix0, ix1 - tx, ty - iy0, iy1 - ty);
    const test = (ix: number, iy: number) => {
      if (iy < iy0 || iy > iy1 || ix < ix0 || ix > ix1) return;
      const x = ix * 8, y = iy * 8; const d = Math.hypot(x + w / 2 - t[0], y + h / 2 - t[1]); if (d >= bd) return;
      if (rsum(bs, x - gap, y - gap, x + w + gap, y + h + gap) > 0) return;
      const nearRoad = need === 'road' || need === 'any' ? rsum(rs, x - F, y - F, x + w + F, y + h + F) > 0 : true, nearRail = need === 'rail' || need === 'any' ? rsum(ls, x - 24, y - 24, x + w + 24, y + h + 24) > 0 : true;
      if (need === 'any' ? !nearRoad && !nearRail : !nearRoad || !nearRail) return;
      bd = d; best = [x, y];
    };
    for (let k = 0; k <= maxK; k++) {
      if ((k - 1) * 8 > bd) break;
      for (let ix = tx - k; ix <= tx + k; ix++) { test(ix, ty - k); if (k) test(ix, ty + k); }
      for (let iy = ty - k + 1; iy <= ty + k - 1; iy++) { test(tx - k, iy); test(tx + k, iy); }
    }
    return best;
  };
  const lots: Lot[] = []; const deco: Deco[] = []; const industryKind: Record<number, string> = {};
  const put = (key: string, kind: LotKind | Deco['kind'], t: P, need: Need, asset?: SiteAsset, slot?: number) => {
    let [w, h] = SIZE[asset ?? kind]; const tt: P = [t[0] + (rnd() - 0.5) * 30, t[1] + (rnd() - 0.5) * 30];
    let at: P | null = null;
    for (const [nd, gap, k] of [[need, 8, 1], [null, 8, 1], [null, 5, 1], [need, 6, 0.88], [null, 4, 0.88], [null, 4, 0.76], [null, 2, 0.66]] as [Need, number, number][]) {
      at = findSpot(Math.round(w * k), Math.round(h * k), tt, nd, gap); if (at) { w = Math.round(w * k); h = Math.round(h * k); break; }
    }
    if (!at && grid && kind === 'site') return; // only scenery in the grid company's view
    if (!at) throw new Error(`townscene: no room for ${key} in ${spec.name}`);
    const [x, y] = at; fillCells(block, x, y, x + w, y + h); fillCells(hard, x, y, x + w, y + h); fillCells(built, x, y, x + w, y + h); bs = sat(block);
    if (kind === 'square' || kind === 'church' || kind === 'station' || kind === 'mill') deco.push({ key, kind, x, y, w, h });
    else lots.push({ id: key, kind, asset, slot, x, y, w, h });
  };
  const T = feat.t; const at = (list: P[], i: number): P => (list.length ? list[i % list.length] : T.square);
  put('square', 'square', T.square, 'road'); put('church', 'church', T.church, 'road');
  if (feat.rail && T.station) put('station', 'station', T.station, 'rail');
  if (T.mill) put('mill', 'mill', T.mill, null);
  for (let i = 0; i < spec.sites.industry; i++) put(`industry:${i}`, 'site', at(T.industry, i), 'any', 'industry', i);
  put('townhall', 'townhall', T.townhall, 'road'); put('substation', 'substation', T.substation, null);
  if (!grid) for (let i = 0; i < 3; i++) put(`plot:${i}`, 'plot', T.substation, null);
  put('gridoffice', 'gridoffice', T.gridoffice, 'road'); put('sports', 'sports', T.sports, null);
  // In the grid company's view, fields for big customers come before the small customers' yards.
  const ground: Lot[] = [];
  if (grid) {
    const near = [...T.industry, T.substation, ...T.freezer, T.sports, ...T.heatpump, ...T.ev];
    for (let i = 0; ground.length < BIG.max && i < near.length * 3; i++) for (const [need, gap, k] of [['road', 12, 1], ['road', 8, 0.88], [null, 8, 0.88], [null, 6, 0.75]] as [Need, number, number][]) {
      const w = Math.round(BIG.w * k), h = Math.round(BIG.h * k); const spot = findSpot(w, h, near[i % near.length], need, gap); if (!spot) continue;
      const [x, y] = spot; fillCells(block, x, y, x + w, y + h); fillCells(hard, x, y, x + w, y + h); fillCells(built, x, y, x + w, y + h); bs = sat(block); ground.push({ id: `ground:${ground.length}`, kind: 'big', slot: ground.length, x, y, w, h }); break;
    }
  }
  for (const a of ['freezer', 'ev', 'heatpump'] as SiteAsset[]) for (let i = 0; i < spec.sites[a]; i++) put(`${a}:${i}`, 'site', at(T[a as 'freezer'], i), 'road', a, i);
  // Hospitals, waterworks and exchanges: on the edges of the town's public places, so the older customers keep their ground.
  { const G: P[] = T.genset ?? [T.sports, T.townhall, T.gridoffice, T.church]; for (let i = 0; i < spec.sites.genset; i++) put(`genset:${i}`, 'site', at(G, i), 'road', 'genset', i); }
  // plot:0 is the one nearest the substation.
  const sub = lots.find((l) => l.kind === 'substation')!; const sc: P = [sub.x + sub.w / 2, sub.y + sub.h / 2];
  const plots = lots.filter((l) => l.kind === 'plot').sort((a, b) => Math.hypot(a.x + a.w / 2 - sc[0], a.y + a.h / 2 - sc[1]) - Math.hypot(b.x + b.w / 2 - sc[0], b.y + b.h / 2 - sc[1]));
  plots.forEach((l, i) => (l.id = `plot:${i}`));
  lots.sort((a, b) => order(a) - order(b));
  for (let i = 0; i < spec.sites.industry; i++) industryKind[i] = feat.industry[i % feat.industry.length];
  const p: Plan = { spec, seed, feat, lots, deco, industryKind, water, hard, built, ground, grid };
  planCache.set(cacheKey, p); return p;
}
const KIND_ORDER = ['substation', 'gridoffice', 'plot', 'townhall', 'sports', 'site'];
function order(l: Lot): number { return KIND_ORDER.indexOf(l.kind) * 1000 + (l.kind === 'plot' ? Number(l.id.slice(5)) : l.kind === 'site' ? ['industry', 'freezer', 'ev', 'heatpump', 'genset'].indexOf(l.asset!) * 100 + (l.slot ?? 0) : 0); }

/** The lots of one town, the same every time for the same town. */
export function layoutTown(spec: TownSpec, grid = false): TownLayout {
  const lots = plan(spec, grid).lots.map((l) => ({ ...l }));
  return grid ? { spec, grid, lots: lots.filter((l) => l.kind === 'substation') } : { spec, lots };
}

// ---------- static painting ----------
interface Painted { canvas: HTMLCanvasElement; lights: [number, number, number][]; chimneys: [number, number][]; paths: P[][]; rail: P[] | null; boats: [number, number][] }
export interface PaintCtx { g: CanvasRenderingContext2D; rnd: () => number; snow: boolean; S: (c: RGB, amt?: number) => RGB; lights: [number, number, number][]; chimneys: [number, number][]; birch: number }
export type Box = { x: number; y: number; w: number; h: number };
type TreeKind = boolean | 'birch' | 'fruit';

const pathOf = (g: CanvasRenderingContext2D, pts: P[]) => { g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); };
const ringsPath = (g: CanvasRenderingContext2D, rings: P[][]) => { g.beginPath(); for (const r of rings) { r.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.closePath(); } };

function paintTown(p: Plan, R: number, snow: boolean): Painted {
  const cv = document.createElement('canvas'); cv.width = Math.round((SCENE_W + 2 * EXT) * R); cv.height = Math.round((SCENE_H + 2 * EXT) * R);
  const g = cv.getContext('2d')!; g.scale(R, R); g.translate(EXT, EXT); g.lineCap = 'round'; g.lineJoin = 'round';
  const rnd = seeded(p.seed ^ 0x5bd1e995); const f = p.feat;
  const S = (c: RGB, amt = 0.72) => (snow ? mix(c, SNOW, amt) : c);
  const lights: [number, number, number][] = []; const chimneys: [number, number][] = []; const boats: [number, number][] = [];
  const ctx: PaintCtx = { g, rnd, snow, S, lights, chimneys, birch: f.birch };
  const occ = new Uint8Array(p.hard); const dist = chamfer(p.built);
  const free = (x0: number, y0: number, x1: number, y1: number) => !anyCells(occ, x0, y0, x1, y1);
  const take = (x0: number, y0: number, x1: number, y1: number) => fillCells(occ, x0, y0, x1, y1);
  const dAt = (x: number, y: number) => dist[cj(y) * GX + ci(x)];
  const wet = (x: number, y: number) => p.water[cj(y) * GX + ci(x)] === 1;
  const X0 = -EXT, Y0 = -EXT, W = SCENE_W + 2 * EXT, H = SCENE_H + 2 * EXT;
  const sq = p.deco.find((d) => d.kind === 'square')!; const heart: P = [sq.x + sq.w / 2, sq.y + sq.h / 2];
  const trees: [number, number, number, number][] = [];
  const treeKind = (conifer: number) => (rnd() < conifer ? 0 : rnd() < f.birch ? 2 : 1);

  // Ground: warm meadow with soft patches, lighter towards the north-west light.
  const lg = g.createLinearGradient(X0, Y0, X0 + W, Y0 + H); lg.addColorStop(0, rgba(S(shade(MEADOW, 0.1), 0.86))); lg.addColorStop(0.5, rgba(S(MEADOW, 0.86))); lg.addColorStop(1, rgba(S(shade(MEADOW, -0.08), 0.86)));
  g.fillStyle = lg; g.fillRect(X0, Y0, W, H);
  for (let i = 0; i < 150; i++) {
    const x = X0 + rnd() * W, y = Y0 + rnd() * H, r = 30 + rnd() * 90; const c = pick(rnd, [LUSH, DRY, MEADOW, GARDEN]);
    g.fillStyle = rgba(snow ? (rnd() < 0.5 ? SNOW_SHADE : SNOW) : c, snow ? 0.22 : 0.3); g.beginPath(); g.ellipse(x, y, r, r * (0.5 + rnd() * 0.4), rnd() * 3, 0, Math.PI * 2); g.fill();
  }
  // Fields and pastures in the open country, with fences, bales and a red barn now and then.
  const CROPS: RGB[] = [[216, 200, 128], [170, 192, 104], [226, 206, 98], [176, 148, 108], [196, 204, 126], [150, 182, 96]];
  for (let i = 0, n = Math.round(110 * f.fields); i < n; i++) {
    const w = 100 + rnd() * 140, h = 64 + rnd() * 90; const x = X0 + rnd() * (W - w), y = Y0 + rnd() * (H - h);
    if (dAt(x + w / 2, y + h / 2) < 70 || !free(x, y, x + w, y + h)) continue;
    take(x, y, x + w, y + h); const crop = pick(rnd, CROPS); const pasture = crop === CROPS[5];
    g.fillStyle = rgba(snow ? mix(SNOW, SNOW_SHADE, rnd() * 0.35) : crop, 0.92); roundRect(g, x, y, w, h, 5); g.fill();
    if (!snow && !pasture) { g.strokeStyle = 'rgba(255,255,255,0.10)'; g.lineWidth = 1.2; const vert = rnd() < 0.5; g.beginPath(); if (vert) for (let k = x + 6; k < x + w - 3; k += 6) { g.moveTo(k, y + 3); g.lineTo(k, y + h - 3); } else for (let k = y + 6; k < y + h - 3; k += 6) { g.moveTo(x + 3, k); g.lineTo(x + w - 3, k); } g.stroke(); }
    g.strokeStyle = snow ? 'rgba(120,110,96,0.45)' : 'rgba(120,96,70,0.55)'; g.lineWidth = 1; g.setLineDash([4, 3]); roundRect(g, x + 1, y + 1, w - 2, h - 2, 5); g.stroke(); g.setLineDash([]);
    if (pasture && !snow) for (let k = 0; k < 6 + rnd() * 6; k++) { const sx = x + 8 + rnd() * (w - 16), sy = y + 8 + rnd() * (h - 16); g.fillStyle = 'rgba(30,40,30,0.25)'; g.beginPath(); g.ellipse(sx + 1.5, sy + 1.5, 3, 2, 0, 0, Math.PI * 2); g.fill(); g.fillStyle = rnd() < 0.7 ? '#f4f0e6' : '#5a4a3e'; g.beginPath(); g.ellipse(sx, sy, 3, 2, 0, 0, Math.PI * 2); g.fill(); }
    else if (!snow && rnd() < 0.5) for (let k = 0; k < 3 + rnd() * 5; k++) { const bx = x + 10 + rnd() * (w - 20), by = y + 10 + rnd() * (h - 20); g.fillStyle = 'rgba(30,40,30,0.3)'; g.beginPath(); g.arc(bx + 1.5, by + 1.8, 3.4, 0, Math.PI * 2); g.fill(); g.fillStyle = '#f6f4ee'; g.beginPath(); g.arc(bx, by, 3.4, 0, Math.PI * 2); g.fill(); }
    if (rnd() < 0.22) { const bw = 34, bh = 22, bx = x + (rnd() < 0.5 ? -bw - 6 : w + 6), by = y + rnd() * (h - bh); if (free(bx, by, bx + bw, by + bh)) { take(bx, by, bx + bw, by + bh); house(ctx, bx, by, bw, bh, true, WALLS[0], [70, 66, 70]); } }
  }
  // Village green, allotments, granite outcrops.
  for (const a of f.areas) paintArea(ctx, a);
  // Water: sandy or rocky rim, shallows near the shore, deeper colour further out; rivers with banks; rapids foam.
  // Sandy or rocky rims first, then the rivers over them, then the open water on top: a river runs into a lake or the sea
  // through a gap in the beach instead of ending on top of the water.
  for (const wb of f.water) { ringsPath(g, wb.rings); g.strokeStyle = rgba(S(f.rocky ? STONE : SAND, 0.5)); g.lineWidth = 22; g.stroke(); }
  const mouths: [number, number, number][] = [];
  for (const r of f.rivers) {
    pathOf(g, r.pts); g.strokeStyle = rgba(S(EARTH, 0.5)); g.lineWidth = r.w + 10; g.stroke();
    pathOf(g, r.pts); g.strokeStyle = rgba(snow ? ICE : [84, 138, 152]); g.lineWidth = r.w; g.stroke();
    pathOf(g, r.pts); g.strokeStyle = snow ? 'rgba(255,255,255,0.7)' : 'rgba(150,200,196,0.55)'; g.lineWidth = r.w * 0.45; g.stroke();
    if (r.rapids) {
      const a = Math.floor(r.pts.length * r.rapids[0]), b = Math.floor(r.pts.length * r.rapids[1]);
      for (let i = a; i < b; i++) for (let k = 0; k < 3; k++) { const [x, y] = r.pts[i]; const ox = (rnd() - 0.5) * r.w * 0.8, oy = (rnd() - 0.5) * 8; g.fillStyle = `rgba(250,252,250,${0.5 + rnd() * 0.4})`; g.beginPath(); g.ellipse(x + ox, y + oy, 3 + rnd() * 4, 1.5 + rnd() * 1.5, rnd(), 0, Math.PI * 2); g.fill(); }
      for (let i = a; i < b; i += 3) { const [x, y] = r.pts[i]; for (const s of [-1, 1]) rock(ctx, x + s * (r.w / 2 + 2 + rnd() * 4), y + (rnd() - 0.5) * 10, 4 + rnd() * 5); }
    }
    // Where the river meets open water: the shore line is left open there.
    for (const wb of f.water) { for (let i = 1; i < r.pts.length; i++) { const inA = inRings(wb.rings, r.pts[i - 1]), inB = inRings(wb.rings, r.pts[i]); if (inA !== inB) mouths.push([(r.pts[i - 1][0] + r.pts[i][0]) / 2, (r.pts[i - 1][1] + r.pts[i][1]) / 2, r.w]); } }
  }
  for (const wb of f.water) {
    const lakeLike = wb.kind === 'lake'; const iced = snow && lakeLike;
    ringsPath(g, wb.rings); g.fillStyle = rgba(iced ? ICE : lakeLike ? LAKE : snow ? mix(SEA_BLUE, [40, 70, 96], 0.3) : SEA_BLUE); g.fill('evenodd');
    g.save(); ringsPath(g, wb.rings); g.clip('evenodd');
    if (iced) { ringsPath(g, wb.rings); g.strokeStyle = 'rgba(250,252,255,0.8)'; g.lineWidth = 40; g.stroke(); }
    else {
      const bands: [number, RGB, number][] = lakeLike ? [[70, LAKE_SHALLOW, 0.45], [26, [150, 190, 176], 0.5]] : snow ? [[170, [70, 120, 140], 0.7], [80, [120, 160, 172], 0.6], [26, [200, 222, 230], 0.6]] : [[170, SEA_TEAL, 0.75], [80, SEA_TURQ, 0.7], [26, [170, 220, 204], 0.55]];
      for (const [wd, col, a] of bands) { ringsPath(g, wb.rings); g.strokeStyle = rgba(col, a); g.lineWidth = wd; g.stroke(); }
      // The bright waterline stops at river mouths.
      g.save(); g.beginPath(); g.rect(X0, Y0, W, H); for (const [mx, my, mw] of mouths) { g.moveTo(mx + mw, my); g.arc(mx, my, mw, 0, Math.PI * 2); } g.clip('evenodd');
      ringsPath(g, wb.rings); g.strokeStyle = snow ? 'rgba(236,244,250,0.9)' : 'rgba(244,250,244,0.6)'; g.lineWidth = snow ? 6 : 2.2; g.stroke(); g.restore();
      g.strokeStyle = 'rgba(232,246,242,0.22)'; g.lineWidth = 1.2; g.beginPath();
      for (let i = 0; i < 260; i++) { const x = X0 + rnd() * W, y = Y0 + rnd() * H; if (!wet(x, y) || !wet(x + 18, y)) continue; g.moveTo(x, y); g.quadraticCurveTo(x + 9, y - 3, x + 18, y); }
      g.stroke();
    }
    g.restore();
  }
  // Stone quays along the harbour front, with bollards on the water side.
  for (const q of f.quays) {
    const pts = spline(q);
    g.save(); g.translate(3, 5); pathOf(g, pts); g.strokeStyle = 'rgba(10,30,40,0.3)'; g.lineWidth = 30; g.stroke(); g.restore();
    pathOf(g, pts); g.strokeStyle = rgba(S([128, 122, 112], 0.4)); g.lineWidth = 32; g.stroke();
    pathOf(g, pts); g.strokeStyle = rgba(S([196, 188, 170], 0.45)); g.lineWidth = 27; g.stroke();
    pathOf(g, pts); g.strokeStyle = 'rgba(120,110,96,0.25)'; g.lineWidth = 22; g.setLineDash([1, 7]); g.stroke(); g.setLineDash([]);
    for (let i = 2; i < pts.length - 1; i += 2) { const [ax, ay] = pts[i - 1], [bx, by] = pts[i]; const L = Math.hypot(bx - ax, by - ay) || 1; for (const sd of [-1, 1]) { const x = bx - ((by - ay) / L) * 12 * sd, y = by + ((bx - ax) / L) * 12 * sd; if (wet(x - ((by - ay) / L) * 10 * sd, y + ((bx - ax) / L) * 10 * sd)) { g.fillStyle = '#3b3a36'; g.beginPath(); g.arc(x, y, 1.6, 0, Math.PI * 2); g.fill(); if (rnd() < 0.3) boats.push([x - ((by - ay) / L) * 20 * sd, y + ((bx - ax) / L) * 20 * sd]); } } }
  }
  // Rocky shores and skerries.
  if (f.rocky) for (let i = 0; i < 1400; i++) {
    const x = X0 + rnd() * W, y = Y0 + rnd() * H; if (wet(x, y) || !(wet(x + 12, y) || wet(x - 12, y) || wet(x, y + 12) || wet(x, y - 12))) continue; if (anyCells(occ, x - 3, y - 3, x + 3, y + 3) && !wet(x, y)) { if (rnd() < 0.7) continue; }
    rock(ctx, x, y, 5 + rnd() * 10);
  }
  for (const [x, y] of f.skerries) { for (let k = 0; k < 4; k++) rock(ctx, x + (rnd() - 0.5) * 30, y + (rnd() - 0.5) * 18, 8 + rnd() * 10); if (!snow) { g.strokeStyle = 'rgba(240,248,244,0.5)'; g.lineWidth = 1.4; g.beginPath(); g.ellipse(x, y, 30, 18, 0, 0, Math.PI * 2); g.stroke(); } }
  // Railway: ballast, sleepers, two rails; a deck where it crosses water.
  if (f.rail) {
    bridges(ctx, f.rail, 12, wet);
    pathOf(g, f.rail); g.strokeStyle = rgba(S([150, 140, 126], 0.4)); g.lineWidth = 14; g.stroke();
    pathOf(g, f.rail); g.strokeStyle = rgba(S([104, 82, 64], 0.3)); g.lineWidth = 10; g.setLineDash([2, 4]); g.stroke(); g.setLineDash([]);
    pathOf(g, f.rail); g.strokeStyle = 'rgba(70,70,74,0.95)'; g.lineWidth = 6.4; g.stroke();
    pathOf(g, f.rail); g.strokeStyle = rgba(S([150, 140, 126], 0.4)); g.lineWidth = 3.4; g.stroke();
  }
  // Roads: bridges first, then the verge, then the surface; a dashed centre line on the main road; turning circles at dead ends.
  const ordered = [...f.roads].sort((a, b) => a.w - b.w);
  for (const r of ordered) bridges(ctx, r.pts, r.w, wet);
  const surface = (r: Road): RGB => (snow ? [212, 214, 218] : r.kind === 'main' ? ROAD : r.kind === 'street' ? STREET : LANE);
  for (const r of ordered) { pathOf(g, r.pts); g.strokeStyle = rgba(S(ROAD_EDGE, 0.45), 0.5); g.lineWidth = r.w + 4; g.stroke(); if (r.dead) { const [x, y] = r.pts[r.pts.length - 1]; g.fillStyle = rgba(S(ROAD_EDGE, 0.45), 0.5); g.beginPath(); g.arc(x, y, r.w * 1.1 + 2, 0, Math.PI * 2); g.fill(); } }
  for (const r of ordered) { pathOf(g, r.pts); g.strokeStyle = rgba(surface(r)); g.lineWidth = r.w; g.stroke(); if (r.dead) { const [x, y] = r.pts[r.pts.length - 1]; g.fillStyle = rgba(surface(r)); g.beginPath(); g.arc(x, y, r.w * 1.1, 0, Math.PI * 2); g.fill(); } }
  for (const r of f.roads) if (r.kind === 'main') { pathOf(g, r.pts); g.setLineDash([12, 14]); g.strokeStyle = snow ? 'rgba(160,160,160,0.5)' : 'rgba(246,240,222,0.75)'; g.lineWidth = 1.4; g.stroke(); g.setLineDash([]); }
  // Piers and jetties, with boats moored alongside.
  for (const pr of f.piers) {
    g.save(); g.translate(4, 5); pathOf(g, pr.pts); g.strokeStyle = 'rgba(20,40,50,0.28)'; g.lineWidth = pr.w; g.lineCap = 'butt'; g.stroke(); g.restore();
    pathOf(g, pr.pts); g.lineCap = 'butt'; g.strokeStyle = rgba(S(pr.w > 13 ? STONE : [176, 150, 116], 0.5)); g.lineWidth = pr.w; g.stroke();
    if (pr.w <= 13) { pathOf(g, pr.pts); g.strokeStyle = 'rgba(90,70,50,0.35)'; g.lineWidth = pr.w - 2; g.setLineDash([1, 3]); g.stroke(); g.setLineDash([]); }
    g.lineCap = 'round';
    for (let i = 1; i < pr.pts.length; i++) {
      const [ax, ay] = pr.pts[i - 1], [bx, by] = pr.pts[i]; const len = Math.hypot(bx - ax, by - ay); const nx = -(by - ay) / len, ny = (bx - ax) / len;
      for (let s = 0.35; s < 1; s += 0.45) for (const side of [-1, 1]) { if (rnd() < 0.35) continue; const x = ax + (bx - ax) * s + nx * side * (pr.w / 2 + 9), y = ay + (by - ay) * s + ny * side * (pr.w / 2 + 9); if (wet(x, y)) boats.push([x, y]); }
    }
  }
  // Power lines from the substation, away from the town.
  const sub = p.lots.find((l) => l.kind === 'substation')!;
  { const sx = sub.x + sub.w / 2, sy = sub.y + sub.h / 2; let dx = sx - heart[0], dy = sy - heart[1]; const L = Math.hypot(dx, dy) || 1; dx /= L; dy /= L;
    for (const turn of [-0.35, 0.3]) { const a = Math.atan2(dy, dx) + turn; pylons(ctx, sx + Math.cos(a) * 30, sy + Math.sin(a) * 30, sx + Math.cos(a) * 1500, sy + Math.sin(a) * 1500); } }
  // Lots and landmarks.
  for (const l of p.lots) {
    if (l.kind === 'site' && l.asset === 'industry') paintIndustry(ctx, l, p.industryKind[l.slot!] ?? 'sawmill');
    else if (l.kind === 'site' && l.asset === 'freezer') paintFreezer(ctx, l);
    else if (l.kind === 'site' && l.asset === 'genset') paintGenset(ctx, l);
    else if (l.kind === 'site' && l.asset === 'heatpump') paintHomes(ctx, l);
    else if (l.kind === 'site' && l.asset === 'ev') paintParking(ctx, l);
    else if (l.kind === 'substation') paintSubstation(ctx, l);
    else if (l.kind === 'plot') paintPlot(ctx, l);
    else if (l.kind === 'gridoffice') paintOffice(ctx, l);
    else if (l.kind === 'townhall') paintTownhall(ctx, l);
    else if (l.kind === 'sports') paintSports(ctx, l);
  }
  for (const d of p.deco) { if (d.kind === 'square') paintSquare(ctx, d); else if (d.kind === 'church') paintChurch(ctx, d); else if (d.kind === 'station') paintStation(ctx, d); else paintMill(ctx, d); }
  // Every lot you can click gets a faint pale rim, so it reads as a place, not scenery.
  for (const l of p.lots) if (!p.grid || l.kind === 'substation') { g.strokeStyle = snow ? 'rgba(70,84,96,0.4)' : 'rgba(255,252,240,0.5)'; g.lineWidth = 1.6; g.setLineDash([6, 4]); roundRect(g, l.x - 3, l.y - 3, l.w + 6, l.h + 6, 7); g.stroke(); g.setLineDash([]); }
  for (const l of p.lots) take(l.x - 6, l.y - 6, l.x + l.w + 6, l.y + l.h + 6);
  for (const d of p.deco) take(d.x - 4, d.y - 4, d.x + d.w + 4, d.y + d.h + 4);
  // Houses face the streets, each with a garden behind: denser near the heart of town, a farm here and there further out.
  const people: P[] = [];
  for (const r of f.roads) {
    let acc = 0; const step = r.kind === 'main' ? 30 : 27;
    for (let i = 1; i < r.pts.length; i++) {
      const [ax, ay] = r.pts[i - 1], [bx, by] = r.pts[i]; const seg = Math.hypot(bx - ax, by - ay); acc += seg; if (acc < step + rnd() * 10) continue; acc = 0;
      const tx = (bx - ax) / seg, ty = (by - ay) / seg; const horiz = Math.abs(tx) > Math.abs(ty);
      const dh = Math.hypot(bx - heart[0], by - heart[1]); const inside = bx > 20 && bx < SCENE_W - 20 && by > 30 && by < SCENE_H - 20;
      const chance = inside ? clamp(1.25 - dh / 900, 0.35, 0.95) : 0.1;
      for (const side of [-1, 1]) {
        if (rnd() > chance) continue;
        const along = 20 + rnd() * 10, depth = 14 + rnd() * 5; const off = r.w / 2 + 5 + depth / 2;
        const cx = bx - ty * off * side, cy = by + tx * off * side; const w = horiz ? along : depth, h = horiz ? depth : along; const x = cx - w / 2, y = cy - h / 2;
        if (!free(x + 1, y + 1, x + w - 1, y + h - 1) || wet(cx, cy)) continue;
        // The garden behind the house, away from the street.
        const gd = 14 + rnd() * 12; const gx = horiz ? x - 2 : side * -ty > 0 ? x + w : x - gd, gy = horiz ? (side * tx > 0 ? y + h : y - gd) : y - 2; const gw = horiz ? w + 4 : gd, gh = horiz ? gd : h + 4;
        const hasGarden = inside && free(gx + 1, gy + 1, gx + gw - 1, gy + gh - 1) && !wet(gx + gw / 2, gy + gh / 2);
        take(x, y, x + w, y + h); if (hasGarden) { take(gx, gy, gx + gw, gy + gh); garden(ctx, gx, gy, gw, gh); }
        house(ctx, x, y, w, h, horiz);
        if (inside && dh < 420 && rnd() < 0.35) people.push([bx + tx * (rnd() - 0.5) * 20 - ty * (r.w / 2 + 2) * side, by + ty * (rnd() - 0.5) * 20 + tx * (r.w / 2 + 2) * side]);
      }
    }
  }
  // Infill near town: gardens, orchards and the odd house; forest further out, thicker the further from anything built.
  for (let i = 0; i < 2600; i++) {
    const x = rnd() * SCENE_W, y = rnd() * SCENE_H; const d = dAt(x, y); if (d < 16 || d > 90 || wet(x, y)) continue;
    if (d < 60 && rnd() < 0.1) { const w = 18 + rnd() * 8, h = 14 + rnd() * 4; if (!free(x - 3, y - 3, x + w + 3, y + h + 3)) continue; take(x - 2, y - 2, x + w + 2, y + h + 2); house(ctx, x, y, w, h, w > h); }
    else if (free(x - 3, y - 3, x + 3, y + 3)) trees.push([x, y, 5 + rnd() * 3, rnd() < 0.3 ? 3 : treeKind(0.3)]);
  }
  for (let j = Y0; j < Y0 + H; j += 22) for (let i = X0; i < X0 + W; i += 22) {
    const x = i + rnd() * 22, y = j + rnd() * 22; const d = dAt(x, y); const edge = x < 30 || x > SCENE_W - 30 || y < 40 || y > SCENE_H - 24;
    const far = x < -110 || x > SCENE_W + 110 || y < -110 || y > SCENE_H + 110; // rarely on screen: a lighter forest is enough
    const pr = (clamp((d - 70) / 130, 0, 0.9) + (edge && d > 30 ? 0.25 : 0)) * (far ? 0.45 : 1); if (rnd() > pr || wet(x, y) || !free(x - 3, y - 3, x + 3, y + 3)) continue;
    trees.push([x, y, 8 + rnd() * 6, treeKind(0.62)]);
  }
  flushTrees(ctx, trees, R);
  // People out and about near the middle of town, and a few bikes.
  for (const [x, y] of people) person(ctx, x, y);
  const paths = f.roads.filter((r) => r.kind !== 'lane').sort((a, b) => (b.kind === 'main' ? 1 : 0) - (a.kind === 'main' ? 1 : 0)).map((r) => r.pts);
  return { canvas: cv, lights, chimneys, paths, rail: f.rail, boats: snow ? boats.filter(() => rnd() < 0.5) : boats };
}

/** Even-odd point-in-polygon over a body's rings. */
function inRings(rings: P[][], [x, y]: P): boolean {
  let inside = false;
  for (const ring of rings) for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) { const [xi, yi] = ring[i], [xj, yj] = ring[j]; if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside; }
  return inside;
}
/** Stone decks (with a shadow on the water) wherever a line crosses water. */
function bridges(c: PaintCtx, pts: P[], w: number, wet: (x: number, y: number) => boolean): void {
  const { g, S } = c; let run: P[] = [];
  const flush = () => {
    if (run.length > 1) {
      g.save(); g.translate(4, 6); pathOf(g, run); g.strokeStyle = 'rgba(10,30,40,0.3)'; g.lineWidth = w + 8; g.lineCap = 'butt'; g.stroke(); g.restore();
      // Piers under the deck, then the deck with a parapet on each side.
      let acc = 0; for (let i = 1; i < run.length; i++) { const [ax, ay] = run[i - 1], [bx, by] = run[i]; const L = Math.hypot(bx - ax, by - ay); acc += L; if (acc < 46 || i === run.length - 1) continue; acc = 0; const nx = -(by - ay) / (L || 1), ny = (bx - ax) / (L || 1); g.fillStyle = 'rgba(10,30,40,0.35)'; g.beginPath(); g.ellipse(bx + 5, by + 8, 4, 4, 0, 0, Math.PI * 2); g.fill(); g.strokeStyle = rgba(S([110, 104, 96], 0.4)); g.lineWidth = 5; g.beginPath(); g.moveTo(bx + nx * (w / 2 + 7), by + ny * (w / 2 + 7)); g.lineTo(bx - nx * (w / 2 + 7), by - ny * (w / 2 + 7)); g.stroke(); }
      pathOf(g, run); g.lineCap = 'butt'; g.strokeStyle = rgba(S([96, 90, 82], 0.4)); g.lineWidth = w + 11; g.stroke(); g.strokeStyle = rgba(S([214, 206, 190], 0.45)); g.lineWidth = w + 7; g.stroke(); g.strokeStyle = rgba(S([120, 112, 100], 0.4)); g.lineWidth = w + 3; g.stroke(); g.lineCap = 'round';
    }
    run = [];
  };
  for (let i = 0; i < pts.length; i++) { const [x, y] = pts[i]; if (wet(x, y)) { if (!run.length && i > 0) run.push(pts[i - 1]); run.push(pts[i]); } else if (run.length) { run.push(pts[i]); flush(); } }
  flush();
}
function pylons(c: PaintCtx, x0: number, y0: number, x1: number, y1: number): void {
  const { g } = c; const n = Math.max(2, Math.round(Math.hypot(x1 - x0, y1 - y0) / 95)); const pts: P[] = [];
  for (let i = 0; i <= n; i++) pts.push([x0 + ((x1 - x0) * i) / n, y0 + ((y1 - y0) * i) / n]);
  const nx = -(y1 - y0) / Math.hypot(x1 - x0, y1 - y0), ny = (x1 - x0) / Math.hypot(x1 - x0, y1 - y0);
  for (const off of [-4, 4]) { g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(x + nx * off, y + ny * off) : g.moveTo(x + nx * off, y + ny * off))); g.strokeStyle = 'rgba(40,44,46,0.5)'; g.lineWidth = 0.9; g.stroke(); }
  for (const [x, y] of pts.slice(1)) { g.fillStyle = 'rgba(24,32,30,0.22)'; g.fillRect(x - 5 + 3, y - 2 + 4, 10, 4); g.strokeStyle = '#4a4e50'; g.lineWidth = 1.6; g.beginPath(); g.moveTo(x - nx * 7, y - ny * 7); g.lineTo(x + nx * 7, y + ny * 7); g.stroke(); }
}
function rock(c: PaintCtx, x: number, y: number, r: number): void {
  const { g, snow, rnd } = c;
  g.fillStyle = 'rgba(30,36,40,0.25)'; g.beginPath(); g.ellipse(x + r * 0.3, y + r * 0.35, r, r * 0.7, 0.3, 0, Math.PI * 2); g.fill();
  g.fillStyle = rgba(shade(ROCK, (rnd() - 0.5) * 0.2)); g.beginPath(); g.ellipse(x, y, r, r * 0.72, rnd() * 3, 0, Math.PI * 2); g.fill();
  g.fillStyle = snow ? 'rgba(250,252,255,0.85)' : 'rgba(214,210,198,0.7)'; g.beginPath(); g.ellipse(x - r * 0.25, y - r * 0.22, r * 0.55, r * 0.36, 0.4, 0, Math.PI * 2); g.fill();
  if (!snow && rnd() < 0.5) { g.fillStyle = 'rgba(190,196,120,0.6)'; g.beginPath(); g.arc(x + r * 0.3, y, r * 0.18, 0, Math.PI * 2); g.fill(); }
}
function garden(c: PaintCtx, x: number, y: number, w: number, h: number): void {
  const { g, rnd, snow } = c;
  g.fillStyle = rgba(snow ? [238, 242, 246] : shade(GARDEN, 0.08)); g.fillRect(x, y, w, h);
  g.strokeStyle = snow ? 'rgba(150,140,130,0.35)' : 'rgba(250,248,240,0.38)'; g.lineWidth = 0.8; g.setLineDash([2, 1.5]); g.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1); g.setLineDash([]);
  const k = rnd();
  if (k < 0.45) tree(c, x + w * (0.3 + rnd() * 0.4), y + h * (0.3 + rnd() * 0.4), 3.6 + rnd() * 1.6, 'fruit');
  else if (k < 0.8 && !snow) { const FL = ['#e26a6a', '#f2c94c', '#f4f0f4', '#c47ad8', '#ef8f4a']; for (let i = 0; i < 6; i++) { g.fillStyle = FL[Math.floor(rnd() * FL.length)]; g.beginPath(); g.arc(x + 2.5 + rnd() * (w - 5), y + 2.5 + rnd() * (h - 5), 1.2, 0, Math.PI * 2); g.fill(); } }
  else { const sw = Math.min(8, w * 0.4), sh = Math.min(6, h * 0.4); gable(c, x + w - sw - 2, y + 2, sw, sh, [154, 56, 44]); }
}
function person(c: PaintCtx, x: number, y: number): void {
  const { g, rnd } = c; const COL = ['#c94c3c', '#3d6f96', '#e8c24a', '#f2efe6', '#5f8f5a', '#7a5a9a', '#2e3336'];
  if (rnd() < 0.25) { g.strokeStyle = '#2e3336'; g.lineWidth = 0.8; const a = rnd() * Math.PI; g.beginPath(); g.moveTo(x - Math.cos(a) * 3.5, y - Math.sin(a) * 3.5); g.lineTo(x + Math.cos(a) * 3.5, y + Math.sin(a) * 3.5); g.stroke(); }
  g.fillStyle = 'rgba(20,28,26,0.3)'; g.beginPath(); g.ellipse(x + 1.6, y + 1.6, 1.8, 1.4, 0, 0, Math.PI * 2); g.fill();
  g.fillStyle = COL[Math.floor(rnd() * COL.length)]; g.beginPath(); g.arc(x, y, 1.8, 0, Math.PI * 2); g.fill();
  g.fillStyle = '#e8c8a8'; g.beginPath(); g.arc(x - 0.3, y - 0.4, 0.9, 0, Math.PI * 2); g.fill();
}
function paintArea(c: PaintCtx, a: Area): void {
  const { g, rnd, snow, S } = c; const { x, y, w, h } = a;
  if (a.kind === 'green') {
    g.fillStyle = rgba(S([170, 200, 110], 0.8)); roundRect(g, x, y, w, h, 18); g.fill();
    g.strokeStyle = rgba(S(LANE, 0.4)); g.lineWidth = 3; g.beginPath(); g.moveTo(x + 6, y + 6); g.lineTo(x + w - 6, y + h - 6); g.moveTo(x + w - 6, y + 6); g.lineTo(x + 6, y + h - 6); g.stroke();
    // The maypole: its long shadow shows the cross and the two wreaths.
    const mx = x + w / 2, my = y + h / 2; g.strokeStyle = 'rgba(30,40,30,0.35)'; g.lineWidth = 1.6; g.beginPath(); g.moveTo(mx, my); g.lineTo(mx + 26, my + 20); g.moveTo(mx + 12, my + 3); g.lineTo(mx + 6, my + 15); g.stroke();
    g.beginPath(); g.arc(mx + 9, my + 13, 3, 0, Math.PI * 2); g.stroke();
    g.fillStyle = snow ? '#8a7a6a' : '#6f8f4a'; g.beginPath(); g.arc(mx, my, 3, 0, Math.PI * 2); g.fill(); g.fillStyle = '#e8d8a8'; g.beginPath(); g.arc(mx, my, 1.4, 0, Math.PI * 2); g.fill();
    for (const [tx, ty] of [[x + 12, y + 12], [x + w - 12, y + 14], [x + 14, y + h - 12]]) tree(c, tx, ty, 7, 'birch');
    for (let i = 0; i < 7; i++) person(c, x + 16 + rnd() * (w - 32), y + 16 + rnd() * (h - 32));
  } else if (a.kind === 'allotment') {
    g.fillStyle = rgba(S([150, 176, 100], 0.8)); roundRect(g, x, y, w, h, 6); g.fill();
    const cols = 6, rows = 3; const cw = (w - 8) / cols, rh = (h - 8) / rows; const VEG: RGB[] = [[110, 150, 70], [150, 120, 84], [180, 190, 100], [96, 140, 76], [170, 140, 100]];
    for (let r = 0; r < rows; r++) for (let k = 0; k < cols; k++) {
      const px = x + 4 + k * cw + 1.5, py = y + 4 + r * rh + 1.5, pw = cw - 3, ph = rh - 3;
      g.fillStyle = rgba(S(pick(rnd, VEG), 0.82)); g.fillRect(px, py, pw, ph);
      if (!snow) { g.strokeStyle = 'rgba(70,90,40,0.4)'; g.lineWidth = 0.8; g.beginPath(); for (let s = px + 3; s < px + pw - 1; s += 3.5) { g.moveTo(s, py + 2); g.lineTo(s, py + ph * 0.6); } g.stroke(); }
      if (rnd() < 0.45) gable(c, px + pw - 9, py + ph - 8, 8, 6, pick(rnd, [WALLS[0], WALLS[3], WALLS[5], WALLS[8]]));
    }
    g.strokeStyle = rgba(S([80, 112, 60], 0.5)); g.lineWidth = 3; roundRect(g, x + 1, y + 1, w - 2, h - 2, 6); g.stroke();
  } else {
    for (let i = 0; i < 9; i++) rock(c, x + w * 0.15 + rnd() * w * 0.7, y + h * 0.15 + rnd() * h * 0.7, 10 + rnd() * 12);
    for (let i = 0; i < 4; i++) tree(c, x + rnd() * w, y + rnd() * h, 6 + rnd() * 3, true);
  }
}

export function roundRect(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  r = Math.min(r, w / 2, h / 2);
  g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
}
export function shadowRect(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, d = 5): void { g.fillStyle = SHADOW; g.fillRect(x + d, y + d * 1.2, w, h); }
/** A gabled roof seen from above: the slope facing the north-west light is lighter. */
export function gable(c: PaintCtx, x: number, y: number, w: number, h: number, col: RGB, ridgeAlong = w >= h, shadow = true): void {
  const { g, snow } = c; const base = snow ? mix(col, [236, 240, 244], 0.72) : col;
  if (shadow) shadowRect(g, x, y, w, h, Math.min(6, 2 + Math.min(w, h) * 0.12));
  if (ridgeAlong) { g.fillStyle = rgba(shade(base, 0.18)); g.fillRect(x, y, w, h / 2); g.fillStyle = rgba(shade(base, -0.16)); g.fillRect(x, y + h / 2, w, h / 2); g.strokeStyle = rgba(shade(base, 0.4)); g.lineWidth = 1; g.beginPath(); g.moveTo(x + 1, y + h / 2); g.lineTo(x + w - 1, y + h / 2); g.stroke(); }
  else { g.fillStyle = rgba(shade(base, 0.18)); g.fillRect(x, y, w / 2, h); g.fillStyle = rgba(shade(base, -0.16)); g.fillRect(x + w / 2, y, w / 2, h); g.strokeStyle = rgba(shade(base, 0.4)); g.lineWidth = 1; g.beginPath(); g.moveTo(x + w / 2, y + 1); g.lineTo(x + w / 2, y + h - 1); g.stroke(); }
  g.strokeStyle = 'rgba(40,32,28,0.45)'; g.lineWidth = 0.7; g.strokeRect(x, y, w, h);
}
export function flatRoof(c: PaintCtx, x: number, y: number, w: number, h: number, col: RGB, ribs = 0): void {
  const { g, snow } = c; const base = snow ? mix(col, [238, 242, 246], 0.6) : col;
  shadowRect(g, x, y, w, h, 6); g.fillStyle = rgba(base); g.fillRect(x, y, w, h);
  g.strokeStyle = rgba(shade(base, 0.3)); g.lineWidth = 2; g.strokeRect(x + 2, y + 2, w - 4, h - 4);
  g.strokeStyle = 'rgba(40,40,40,0.45)'; g.lineWidth = 0.8; g.strokeRect(x, y, w, h);
  if (ribs) { g.strokeStyle = rgba(shade(base, -0.12)); g.lineWidth = 1; for (let i = 1; i < ribs; i++) { const xx = x + (w * i) / ribs; g.beginPath(); g.moveTo(xx, y + 3); g.lineTo(xx, y + h - 3); g.stroke(); } }
}
/** A house seen from above and a little from the south: dark roof, and below it the sunny wall with white corners and windows. */
function house(c: PaintCtx, x: number, y: number, w: number, h: number, along: boolean, wall?: RGB, roof?: RGB): void {
  const { g, rnd } = c; const wl = wall ?? pick(rnd, WALLS); const rf = roof ?? (wl === WALLS[0] || wl === WALLS[2] ? pick(rnd, [ROOFS[3], ROOFS[4], ROOFS[5], [70, 66, 72] as RGB]) : pick(rnd, ROOFS));
  const fh = clamp(h * 0.3, 3.5, 9); const rh = h - fh;
  shadowRect(g, x, y, w, h, Math.min(5, 2 + Math.min(w, h) * 0.1));
  g.fillStyle = rgba(wl); g.fillRect(x, y + rh, w, fh);
  g.fillStyle = 'rgba(250,248,240,0.95)'; g.fillRect(x, y + rh, 1.1, fh); g.fillRect(x + w - 1.1, y + rh, 1.1, fh);
  const n = Math.max(1, Math.floor((w - 4) / 7)); const ww = 2.6, wh = Math.max(1.6, fh - 2.6);
  for (let k = 0; k < n; k++) { const wx = x + 2 + ((k + 0.5) * (w - 4)) / n - ww / 2; g.fillStyle = '#f4f0e4'; g.fillRect(wx - 0.6, y + rh + 1, ww + 1.2, wh + 0.6); g.fillStyle = '#3e4a54'; g.fillRect(wx, y + rh + 1.3, ww, wh); }
  gable(c, x - 0.5, y, w + 1, rh + 0.5, rf, along, false);
  c.lights.push([x + rnd() * w, y + rh + fh / 2, 0.7 + rnd() * 0.3]);
}
export function tree(c: PaintCtx, x: number, y: number, r: number, kind: TreeKind): void {
  const { g, snow } = c; const conifer = kind === true;
  g.fillStyle = 'rgba(24,34,28,0.28)'; g.beginPath(); g.ellipse(x + r * 0.45, y + r * 0.55, r, r * 0.85, 0, 0, Math.PI * 2); g.fill();
  if (snow && !conifer) { g.fillStyle = 'rgba(112,100,88,0.38)'; g.beginPath(); g.arc(x, y, r * 0.85, 0, Math.PI * 2); g.fill(); return; }
  const dark = conifer ? CONIFER : kind === 'birch' ? BIRCH : BROADLEAF, lit = conifer ? CONIFER_LIT : kind === 'birch' ? BIRCH_LIT : BROADLEAF_LIT;
  g.fillStyle = rgba(dark); g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
  g.fillStyle = rgba(snow ? [236, 242, 246] : lit, snow ? 0.85 : 0.9); g.beginPath(); g.arc(x - r * 0.3, y - r * 0.3, r * 0.55, 0, Math.PI * 2); g.fill();
  if (kind === 'fruit' && !snow) { g.fillStyle = '#d8483a'; for (let i = 0; i < 4; i++) { const a = i * 1.7 + x; g.beginPath(); g.arc(x + Math.cos(a) * r * 0.6, y + Math.sin(a) * r * 0.6, 0.9, 0, Math.PI * 2); g.fill(); } }
}
/** Many trees at once, stamped from small pre-drawn sprites (kind 0 pine, 1 leaf, 2 birch, 3 fruit), top to bottom so lower crowns overlap higher ones. */
function flushTrees(c: PaintCtx, all: [number, number, number, number][], R: number): void {
  const { g, snow } = c; all.sort((a, b) => a[1] - b[1]);
  for (const [x, y, r, k] of all) { const rr = Math.round(r); const sp = treeSprite(k, rr, snow, R); const o = rr * 1.25; g.drawImage(sp, x - o, y - o, o * 2.4, o * 2.4); }
}
const sprites = new Map<string, HTMLCanvasElement>();
function treeSprite(k: number, r: number, snow: boolean, R: number): HTMLCanvasElement {
  const key = `${k}|${r}|${snow}|${R}`; const hit = sprites.get(key); if (hit) return hit;
  const o = r * 1.25, size = o * 2.4; const cv = document.createElement('canvas'); cv.width = cv.height = Math.ceil(size * R);
  const g = cv.getContext('2d')!; g.scale(R, R); g.translate(o, o);
  tree({ g, rnd: () => 0.5, snow, S: (x) => x, lights: [], chimneys: [], birch: 0 }, 0, 0, r, k === 0 ? true : k === 2 ? 'birch' : k === 3 ? 'fruit' : false);
  sprites.set(key, cv); return cv;
}
export function yard(c: PaintCtx, l: Box, col: RGB, fence = true, r = 8): void {
  const { g, S } = c; g.fillStyle = rgba(S(col, 0.78)); roundRect(g, l.x, l.y, l.w, l.h, r); g.fill();
  if (fence) { g.strokeStyle = 'rgba(70,66,58,0.45)'; g.lineWidth = 1.2; g.setLineDash([3, 3]); roundRect(g, l.x + 1.5, l.y + 1.5, l.w - 3, l.h - 3, r); g.stroke(); g.setLineDash([]); }
}
export function paintIndustry(c: PaintCtx, l: Box, kind: string): void {
  const { g, rnd, lights, chimneys } = c; const { x, y, w, h } = l;
  yard(c, l, kind === 'dairy' ? [204, 196, 174] : YARD);
  if (kind === 'sawmill') {
    gable(c, x + 14, y + 16, w * 0.55, h * 0.42, [160, 56, 44]);
    gable(c, x + 14, y + 22 + h * 0.42, w * 0.3, h * 0.3, [150, 110, 80]);
    // Log piles: stacked stripes.
    for (let i = 0; i < 4; i++) { const px = x + w * 0.66 + (i % 2) * 36, py = y + 18 + Math.floor(i / 2) * 44; shadowRect(g, px, py, 30, 32, 3); for (let s = 0; s < 6; s++) { g.fillStyle = rgba(c.S(s % 2 ? [150, 108, 70] : [176, 132, 88], 0.5)); g.fillRect(px, py + s * 5.3, 30, 5); } }
    chimneys.push([x + 14 + w * 0.5, y + 22]); tower(c, x + 14 + w * 0.5, y + 22, 5);
  } else if (kind === 'paper') {
    flatRoof(c, x + 12, y + 14, w * 0.62, h * 0.55, [150, 156, 160], 6);
    flatRoof(c, x + 12, y + 22 + h * 0.55, w * 0.4, h * 0.28, [176, 172, 160]);
    for (let i = 0; i < 2; i++) tank(c, x + w * 0.8, y + 36 + i * 52, 18, [220, 222, 218]);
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
  lorry(c, x + w - 46, y + h - 22, rnd() < 0.5 ? [64, 104, 140] : [170, 60, 50]);
  for (let i = 0; i < 6; i++) lights.push([x + 16 + rnd() * w * 0.6, y + 16 + rnd() * h * 0.7, 1]);
}
export function tower(c: PaintCtx, x: number, y: number, r: number): void {
  const { g } = c; g.fillStyle = 'rgba(24,32,30,0.32)'; g.beginPath(); g.ellipse(x + r * 2.2, y + r * 2.6, r, r * 0.8, 0.7, 0, Math.PI * 2); g.fill();
  g.fillStyle = '#7c6f66'; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill(); g.fillStyle = '#2d2724'; g.beginPath(); g.arc(x, y, r * 0.55, 0, Math.PI * 2); g.fill();
}
export function tank(c: PaintCtx, x: number, y: number, r: number, col: RGB): void {
  const { g } = c; g.fillStyle = 'rgba(24,32,30,0.30)'; g.beginPath(); g.arc(x + 4, y + 5, r, 0, Math.PI * 2); g.fill();
  const gr = g.createRadialGradient(x - r * 0.35, y - r * 0.35, r * 0.1, x, y, r); gr.addColorStop(0, rgba(shade(col, 0.4))); gr.addColorStop(1, rgba(shade(col, -0.22)));
  g.fillStyle = gr; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill(); g.strokeStyle = 'rgba(40,40,40,0.45)'; g.lineWidth = 0.8; g.stroke();
}
export function lorry(c: PaintCtx, x: number, y: number, cab: RGB): void {
  const { g } = c; shadowRect(g, x, y, 34, 11, 2); g.fillStyle = '#e8e6e0'; g.fillRect(x, y, 26, 11); g.fillStyle = rgba(cab); g.fillRect(x + 26, y + 1, 8, 9); g.strokeStyle = 'rgba(40,40,40,0.5)'; g.lineWidth = 0.6; g.strokeRect(x, y, 34, 11);
}
function car(g: CanvasRenderingContext2D, x: number, y: number, ang: number, col: string): void {
  g.save(); g.translate(x, y); g.rotate(ang); g.fillStyle = 'rgba(20,28,26,0.3)'; g.fillRect(-6 + 1.5, -3 + 2, 12, 6);
  g.fillStyle = col; roundRect(g, -6, -3, 12, 6, 2); g.fill(); g.fillStyle = 'rgba(30,40,50,0.55)'; g.fillRect(-1, -2.4, 3.5, 4.8); g.restore();
}
export function paintFreezer(c: PaintCtx, l: Box): void {
  const { g, rnd, lights } = c; const { x, y, w, h } = l;
  yard(c, l, [160, 160, 154], false, 6);
  flatRoof(c, x + 6, y + 6, w - 12, h * 0.58, [224, 230, 234], 8);
  g.fillStyle = rgba(c.S([70, 110, 150], 0.3)); g.fillRect(x + 6, y + 6 + h * 0.58 - 4, w - 12, 4);
  for (let i = 0; i < 6; i++) { g.fillStyle = '#3c4244'; g.fillRect(x + 14 + i * ((w - 30) / 6), y + 6 + h * 0.58, 10, 4); }
  for (let i = 0; i < 2; i++) if (rnd() < 0.8) lorry(c, x + 16 + i * 60 + rnd() * 10, y + h - 18, [64 + i * 60, 110, 150]);
  g.fillStyle = 'rgba(120,180,210,0.9)'; g.fillRect(x + w - 26, y + 12, 12, 8);
  for (let i = 0; i < 3; i++) lights.push([x + 10 + rnd() * (w - 20), y + h * 0.66, 1]);
}
/** A public building (hospital, waterworks, exchange) with its diesel set in a container by the gable: a tank, a stack and a red cable drum. */
function paintGenset(c: PaintCtx, l: Box): void {
  const { g, lights, chimneys } = c; const { x, y, w, h } = l;
  yard(c, l, [172, 170, 160], false, 6);
  flatRoof(c, x + 6, y + 6, w * 0.6, h * 0.62, [232, 226, 214], 9);
  g.fillStyle = '#fff'; g.fillRect(x + 6 + w * 0.3 - 9, y + 6 + h * 0.31 - 9, 18, 18); g.fillStyle = '#4f7fa8'; g.fillRect(x + 6 + w * 0.3 - 2.5, y + 6 + h * 0.31 - 7, 5, 14); g.fillRect(x + 6 + w * 0.3 - 7, y + 6 + h * 0.31 - 2.5, 14, 5);
  const cx = x + w * 0.7, cy = y + 10, cw = w * 0.24, ch = h * 0.5;
  g.fillStyle = 'rgba(20,30,30,0.3)'; g.fillRect(cx + 3, cy + 4, cw, ch); g.fillStyle = rgba(c.S([206, 152, 52], 0.35)); g.fillRect(cx, cy, cw, ch);
  g.strokeStyle = 'rgba(60,40,16,0.5)'; g.lineWidth = 1; for (let i = 1; i < 6; i++) { g.beginPath(); g.moveTo(cx + 2, cy + (ch / 6) * i); g.lineTo(cx + cw - 2, cy + (ch / 6) * i); g.stroke(); }
  g.fillStyle = '#2f3436'; g.beginPath(); g.arc(cx + cw - 7, cy + 7, 4, 0, Math.PI * 2); g.fill(); chimneys.push([cx + cw - 7, cy + 7]);
  g.fillStyle = rgba(c.S([176, 184, 188], 0.3)); roundRect(g, cx, cy + ch + 6, cw, 12, 6); g.fill();
  lorry(c, x + 16, y + h - 16, [150, 60, 50]);
  lights.push([x + 14, y + h * 0.74, 1], [cx + cw / 2, cy + ch + 3, 1]);
}
function paintHomes(c: PaintCtx, l: Box): void {
  const { g, rnd } = c; const { x, y, w, h } = l;
  yard(c, l, GARDEN, false, 10);
  // A gravel lane through the middle and houses on both sides, each with a garden and a small heat pump unit.
  g.strokeStyle = rgba(c.snow ? [214, 216, 220] : LANE); g.lineWidth = 7; g.beginPath(); g.moveTo(x + 4, y + h / 2); g.lineTo(x + w - 4, y + h / 2); g.stroke();
  const n = 4; const cw = (w - 12) / n;
  for (const side of [0, 1]) for (let i = 0; i < n; i++) {
    const hw = cw * 0.68, hh = h * 0.26; const hx = x + 6 + i * cw + (cw - hw) / 2 + (rnd() - 0.5) * 3; const hy = side ? y + h / 2 + 7 : y + h / 2 - 7 - hh;
    const gy = side ? hy + hh + 1 : y + 3, gh = side ? y + h - 3 - (hy + hh + 1) : hy - 1 - (y + 3);
    if (gh > 4) garden(c, x + 6 + i * cw + 1, gy, cw - 2, gh);
    house(c, hx, hy, hw, hh, true);
    g.fillStyle = '#eef0ee'; g.fillRect(hx + hw + 1, side ? hy + 2 : hy + hh - 6, 4, 4); g.strokeStyle = 'rgba(40,40,40,0.5)'; g.lineWidth = 0.5; g.strokeRect(hx + hw + 1, side ? hy + 2 : hy + hh - 6, 4, 4);
  }
}
function paintParking(c: PaintCtx, l: Box): void {
  const { g, rnd, lights, snow } = c; const { x, y, w, h } = l;
  g.fillStyle = rgba(snow ? [176, 180, 184] : ASPHALT); roundRect(g, x, y, w, h, 5); g.fill();
  g.strokeStyle = 'rgba(240,240,232,0.7)'; g.lineWidth = 1; const bays = 6; const bw = (w - 10) / bays;
  for (const row of [0, 1]) for (let i = 0; i <= bays; i++) { const xx = x + 5 + i * bw; const y0 = row ? y + h - 22 : y + 4; g.beginPath(); g.moveTo(xx, y0); g.lineTo(xx, y0 + 18); g.stroke(); }
  g.fillStyle = rgba(c.S([120, 160, 84], 0.7)); g.fillRect(x + 4, y + h / 2 - 3, w - 8, 6);
  for (let i = 0; i < bays; i++) { const cx = x + 5 + (i + 0.5) * bw, cy = y + h / 2; g.fillStyle = '#2c3436'; g.fillRect(cx - 2, cy - 3, 4, 6); g.fillStyle = '#7fe0a0'; g.fillRect(cx - 1, cy - 2, 2, 2); lights.push([cx, cy, 0.5]); }
  const cols = ['#c94c3c', '#e8e6e0', '#3d5f86', '#2e3336', '#8a9aa2', '#d8b04a'];
  for (const row of [0, 1]) for (let i = 0; i < bays; i++) if (rnd() < 0.55) car(g, x + 5 + (i + 0.5) * bw, row ? y + h - 13 : y + 13, Math.PI / 2, cols[Math.floor(rnd() * cols.length)]);
}
function paintSubstation(c: PaintCtx, l: Box): void {
  const { g, lights } = c; const { x, y, w, h } = l;
  yard(c, l, GRAVEL, false, 4);
  g.strokeStyle = 'rgba(60,64,66,0.8)'; g.lineWidth = 1.2; g.setLineDash([2, 2]); g.strokeRect(x + 3, y + 3, w - 6, h - 6); g.setLineDash([]);
  g.strokeStyle = '#5c6264'; g.lineWidth = 1.4; for (const yy of [y + 18, y + 26]) { g.beginPath(); g.moveTo(x + 12, yy); g.lineTo(x + w - 12, yy); g.stroke(); }
  for (let i = 0; i < 3; i++) {
    const tx = x + 16 + i * ((w - 32) / 3), ty = y + 40; const tw = (w - 32) / 3 - 12;
    shadowRect(g, tx, ty, tw, 36, 4); g.fillStyle = '#8a9296'; g.fillRect(tx, ty, tw, 36); g.fillStyle = '#a7aeb2'; g.fillRect(tx + 3, ty + 3, tw - 6, 30);
    g.strokeStyle = '#6a7276'; g.lineWidth = 1; for (let k = 1; k < 6; k++) { g.beginPath(); g.moveTo(tx + 3, ty + 3 + k * 5); g.lineTo(tx + tw - 3, ty + 3 + k * 5); g.stroke(); }
    g.strokeStyle = '#5c6264'; g.lineWidth = 1; g.beginPath(); g.moveTo(tx + tw / 2, ty); g.lineTo(tx + tw / 2, y + 26); g.stroke();
  }
  house(c, x + 14, y + h - 32, 44, 24, true, [196, 186, 160], [96, 98, 104]);
  lights.push([x + 30, y + h - 20, 1]);
}
function paintPlot(c: PaintCtx, l: Box): void {
  const { g, rnd, snow } = c; const { x, y, w, h } = l;
  g.fillStyle = rgba(snow ? [226, 230, 234] : [184, 176, 122], 0.9); roundRect(g, x, y, w, h, 4); g.fill();
  for (let i = 0; i < 14; i++) { g.fillStyle = rgba(snow ? SNOW_SHADE : [160, 160, 104], 0.4); g.beginPath(); g.ellipse(x + 8 + rnd() * (w - 16), y + 8 + rnd() * (h - 16), 6 + rnd() * 8, 3 + rnd() * 4, rnd() * 3, 0, Math.PI * 2); g.fill(); }
  g.strokeStyle = rgba(snow ? [190, 194, 198] : GRAVEL); g.lineWidth = 5; g.beginPath(); g.moveTo(x + w / 2, y + h); g.lineTo(x + w / 2, y + h * 0.62); g.stroke();
  for (const [sx, sy] of [[x + 4, y + 4], [x + w - 4, y + 4], [x + 4, y + h - 4], [x + w - 4, y + h - 4]]) { g.fillStyle = '#f2efe6'; g.fillRect(sx - 1.5, sy - 1.5, 3, 3); g.fillStyle = '#e07a3a'; g.fillRect(sx - 1.5, sy - 1.5, 3, 1.2); }
}
function paintOffice(c: PaintCtx, l: Box): void {
  const { g, lights } = c; const { x, y, w, h } = l;
  yard(c, l, GARDEN, false, 8);
  house(c, x + 8, y + 8, w * 0.62, h * 0.7, true, [236, 226, 196], [62, 76, 84]);
  g.fillStyle = '#2f4256'; for (let i = 0; i < 4; i++) g.fillRect(x + 12 + i * ((w * 0.62 - 10) / 4), y + 12, (w * 0.62 - 10) / 4 - 3, 9);
  g.fillStyle = rgba(c.snow ? [190, 194, 198] : ASPHALT); g.fillRect(x + w * 0.74, y + 8, w * 0.22, h - 16);
  car(g, x + w * 0.85, y + 22, Math.PI / 2, '#e8e6e0'); car(g, x + w * 0.85, y + 44, Math.PI / 2, '#3d5f86');
  tree(c, x + 14, y + h - 10, 6, 'birch');
  for (let i = 0; i < 3; i++) lights.push([x + 16 + i * 18, y + h * 0.6, 1]);
}
function paintTownhall(c: PaintCtx, l: Box): void {
  const { g, lights } = c; const { x, y, w, h } = l;
  yard(c, l, COBBLE, false, 6);
  house(c, x + 12, y + 10, w - 24, h * 0.62, true, [222, 176, 96], [82, 120, 108]);
  gable(c, x + w / 2 - 12, y + 4, 24, 16, [82, 120, 108], false);
  g.strokeStyle = '#e8e4da'; g.lineWidth = 1.4; g.beginPath(); g.moveTo(x + w - 14, y + h - 8); g.lineTo(x + w - 14, y + h - 30); g.stroke();
  g.fillStyle = '#e2a94b'; g.beginPath(); g.moveTo(x + w - 14, y + h - 30); g.lineTo(x + w - 2, y + h - 27); g.lineTo(x + w - 14, y + h - 24); g.fill();
  for (const tx of [x + 14, x + w - 34]) tree(c, tx, y + h - 12, 6, 'birch');
  for (let i = 0; i < 5; i++) lights.push([x + 18 + i * ((w - 36) / 4), y + 10 + h * 0.55, 1]);
}
function paintSquare(c: PaintCtx, l: Box): void {
  const { g, rnd, snow } = c; const { x, y, w, h } = l;
  g.fillStyle = rgba(c.S(COBBLE, 0.5)); roundRect(g, x, y, w, h, 6); g.fill();
  g.strokeStyle = 'rgba(140,124,100,0.35)'; g.lineWidth = 0.7; const cx = x + w / 2, cy = y + h / 2;
  for (let r = 10; r < Math.max(w, h) * 0.7; r += 6) { g.save(); roundRect(g, x, y, w, h, 6); g.clip(); g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2); g.stroke(); g.restore(); }
  g.fillStyle = rgba(snow ? [200, 214, 226] : [120, 176, 190]); g.beginPath(); g.arc(cx, cy, 10, 0, Math.PI * 2); g.fill(); g.strokeStyle = '#e0d8c4'; g.lineWidth = 2.5; g.stroke();
  // Market stalls with striped awnings and a couple of parasols.
  const awn = ['#c94c3c', '#3d6f96', '#d8b04a', '#5f8f5a'];
  for (let i = 0; i < 4; i++) { const sx = x + 8 + i * ((w - 16) / 4), sy = y + h - 22; shadowRect(g, sx, sy, 20, 12, 2); g.fillStyle = awn[i]; g.fillRect(sx, sy, 20, 12); g.fillStyle = 'rgba(255,255,255,0.6)'; g.fillRect(sx + 4, sy, 4, 12); g.fillRect(sx + 12, sy, 4, 12); }
  for (const [px, py, col] of [[x + 26, y + 26, '#e2a94b'], [x + w - 28, y + 30, '#c94c3c']] as [number, number, string][]) {
    g.fillStyle = 'rgba(24,32,30,0.25)'; g.beginPath(); g.arc(px + 3, py + 4, 9, 0, Math.PI * 2); g.fill();
    g.fillStyle = col; g.beginPath(); g.arc(px, py, 9, 0, Math.PI * 2); g.fill(); g.strokeStyle = 'rgba(255,255,255,0.7)'; g.lineWidth = 1; g.beginPath(); for (let k = 0; k < 4; k++) { const a = (k * Math.PI) / 4; g.moveTo(px - Math.cos(a) * 9, py - Math.sin(a) * 9); g.lineTo(px + Math.cos(a) * 9, py + Math.sin(a) * 9); } g.stroke();
  }
  for (const [tx, ty] of [[x + 9, y + 9], [x + w - 9, y + 9]]) tree(c, tx, ty, 7 + rnd() * 2, 'birch');
  for (let i = 0; i < 12; i++) person(c, x + 12 + rnd() * (w - 24), y + 14 + rnd() * (h - 40));
}
function paintChurch(c: PaintCtx, l: Box): void {
  const { g, lights, rnd } = c; const { x, y, w, h } = l;
  yard(c, l, GARDEN, false, 8);
  g.strokeStyle = rgba(c.S(STONE, 0.4)); g.lineWidth = 2.5; roundRect(g, x + 2, y + 2, w - 4, h - 4, 8); g.stroke();
  for (let i = 0; i < 12; i++) { g.fillStyle = '#d8d6ce'; g.fillRect(x + 10 + (i % 6) * 8, y + h - 20 + Math.floor(i / 6) * 8, 4, 3); }
  house(c, x + 30, y + 12, w - 40, h * 0.5, true, [246, 244, 236], [120, 124, 132]);
  // The tower: a square base and a tall spire, seen from above as four faces.
  { const tx = x + 12, ty = y + 13, ts = 18, mx = tx + ts / 2, my = ty + ts / 2;
    g.fillStyle = 'rgba(30,30,40,0.3)'; g.beginPath(); g.moveTo(tx + ts, ty + 4); g.lineTo(mx + 26, my + 30); g.lineTo(tx + 4, ty + ts); g.closePath(); g.fill();
    const faces: [number, number, number, number, RGB][] = [[tx, ty, tx + ts, ty, [96, 96, 104]], [tx, ty, tx, ty + ts, [86, 86, 94]], [tx + ts, ty, tx + ts, ty + ts, [52, 52, 60]], [tx, ty + ts, tx + ts, ty + ts, [44, 44, 52]]];
    for (const [ax, ay, bx, by, col] of faces) { g.fillStyle = rgba(c.snow ? mix(col, [236, 240, 244], 0.6) : col); g.beginPath(); g.moveTo(ax, ay); g.lineTo(bx, by); g.lineTo(mx, my); g.closePath(); g.fill(); }
    g.fillStyle = '#e2c060'; g.beginPath(); g.arc(mx, my, 1.4, 0, Math.PI * 2); g.fill();
    g.strokeStyle = 'rgba(40,30,26,0.5)'; g.lineWidth = 0.8; g.strokeRect(tx, ty, ts, ts); }
  for (let i = 0; i < 3; i++) tree(c, x + w - 10 - rnd() * 20, y + h - 10 - rnd() * 8, 6 + rnd() * 2, rnd() < 0.5 ? 'birch' : false);
  lights.push([x + 46, y + 28, 0.8]);
}
function paintStation(c: PaintCtx, l: Box): void {
  const { g, lights } = c; const { x, y, w, h } = l;
  g.fillStyle = rgba(c.S(PAVING, 0.5)); g.fillRect(x, y, w, h);
  g.fillStyle = 'rgba(250,240,200,0.8)'; g.fillRect(x, y + 1, w, 1.4);
  house(c, x + w * 0.3, y + 6, w * 0.42, h - 10, true, [214, 168, 86], [104, 60, 52]);
  g.fillStyle = 'rgba(30,30,40,0.3)'; g.fillRect(x + 8, y + 8, w * 0.18, 6); g.fillStyle = rgba(c.S([92, 104, 110], 0.6)); g.fillRect(x + 6, y + 6, w * 0.18, 6);
  for (let i = 0; i < 5; i++) person(c, x + 6 + c.rnd() * (w - 12), y + 3 + c.rnd() * 4);
  lights.push([x + w / 2, y + h / 2, 1]); lights.push([x + 10, y + 4, 0.8]); lights.push([x + w - 10, y + 4, 0.8]);
}
function paintMill(c: PaintCtx, l: Box): void {
  const { g, snow } = c; const { x, y, w, h } = l;
  house(c, x + 4, y + 6, w - 22, h - 14, false, WALLS[0], [70, 66, 70]);
  const wx = x + w - 10, wy = y + h / 2; g.fillStyle = 'rgba(30,30,40,0.3)'; g.fillRect(wx - 2, wy - 12, 8, 26);
  g.fillStyle = rgba(snow ? [150, 130, 110] : [120, 88, 60]); g.fillRect(wx - 4, wy - 14, 7, 28); g.strokeStyle = 'rgba(60,40,30,0.8)'; g.lineWidth = 0.8; for (let k = -12; k <= 12; k += 4) { g.beginPath(); g.moveTo(wx - 4, wy + k); g.lineTo(wx + 3, wy + k); g.stroke(); }
  if (!snow) { g.fillStyle = 'rgba(250,252,250,0.6)'; g.beginPath(); g.ellipse(wx + 6, wy + 12, 6, 3, 0, 0, Math.PI * 2); g.fill(); }
}
function paintSports(c: PaintCtx, l: Box): void {
  const { g, snow, lights, rnd } = c; const { x, y, w, h } = l;
  g.fillStyle = rgba(snow ? [222, 226, 232] : [194, 104, 82]); roundRect(g, x + 4, y + 4, w - 8, h - 30, (h - 30) / 2); g.fill();
  const px = x + 30, py = y + 16, pw = w - 60, ph = h - 54;
  for (let i = 0; i < 8; i++) { g.fillStyle = rgba(snow ? (i % 2 ? [236, 240, 244] : [226, 232, 238]) : (i % 2 ? [118, 168, 86] : [128, 178, 94])); g.fillRect(px + (pw / 8) * i, py, pw / 8 + 0.5, ph); }
  g.strokeStyle = 'rgba(250,250,244,0.85)'; g.lineWidth = 1.2; g.strokeRect(px + 3, py + 3, pw - 6, ph - 6); g.beginPath(); g.moveTo(px + pw / 2, py + 3); g.lineTo(px + pw / 2, py + ph - 3); g.stroke(); g.beginPath(); g.arc(px + pw / 2, py + ph / 2, 10, 0, Math.PI * 2); g.stroke();
  if (!snow) for (let i = 0; i < 10; i++) { const tx = px + 10 + rnd() * (pw - 20), ty = py + 8 + rnd() * (ph - 16); g.fillStyle = i % 2 ? '#c94c3c' : '#f2efe6'; g.beginPath(); g.arc(tx, ty, 1.7, 0, Math.PI * 2); g.fill(); }
  house(c, x + w / 2 - 50, y + h - 24, 100, 18, true, [170, 198, 214], [88, 90, 96]);
  for (const sx of [x + 8, x + w - 8]) { lights.push([sx, y + 8, 1]); lights.push([sx, y + h - 34, 1]); g.fillStyle = '#4a4e50'; g.fillRect(sx - 1.5, y + 6, 3, 3); g.fillRect(sx - 1.5, y + h - 36, 3, 3); }
}

// ---------- the live scene ----------
interface Puff { x: number; y: number; age: number; life: number; r: number }
interface Car { path: [number, number][]; len: number[]; total: number; s: number; speed: number; col: string; dir: 1 | -1 }

interface BigArt { key: string; canvas: HTMLCanvasElement; site: BigSite; lot: Lot; lights: [number, number, number][]; chimneys: [number, number][] }
/** Room round a big customer's picture for shadows and a crane. */
const ART = 16;

export class TownScene {
  private big: BigArt[] = [];
  private canvas = document.createElement('canvas'); private g: CanvasRenderingContext2D;
  private layout: TownLayout | null = null; private plan: Plan | null = null;
  private painted: { summer?: Painted; winter?: Painted; R: number } = { R: 0 };
  private state: SceneState = { lots: {}, loading: 0, marketOpen: false, hourOfDay: 12, month: 6 };
  private hoverCb: ((id: string | null) => void) | null = null; private pickCb: ((id: string | null) => void) | null = null;
  private hover: string | null = null; private selected: string | null = null;
  /** A building picked out from outside the scene (a row in the card); it wins over the pointer's hover. */
  private spot: string | null = null; private focusId: string | null = null; private focusA = 0; private veilA = 0;
  private fit = { s: 1, ox: 0, oy: 0, w: 0, h: 0, dpr: 1 };
  private ro: ResizeObserver; private raf = 0; private last = 0; private t = 0; private running = false;
  private dark = -1; private shownLoading = -1; private puffs: Puff[] = []; private cars: Car[] = []; private puffClock = 0;
  private down: { x: number; y: number } | null = null; private train: Car | null = null;

  constructor(private host: HTMLElement) {
    host.classList.add('townscene'); this.g = this.canvas.getContext('2d')!; host.appendChild(this.canvas);
    this.ro = new ResizeObserver(() => this.resize()); this.ro.observe(host);
    this.canvas.addEventListener('pointermove', (e) => this.move(e));
    this.canvas.addEventListener('pointerleave', () => this.setHover(null));
    this.canvas.addEventListener('pointerdown', (e) => { this.down = { x: e.clientX, y: e.clientY }; });
    this.canvas.addEventListener('pointerup', (e) => {
      const d = this.down; this.down = null; if (!d || Math.hypot(e.clientX - d.x, e.clientY - d.y) > 6) return;
      // A click on open ground (no building) is a pick of nothing: back to the town overview.
      const id = this.lotAt(e); this.pickCb?.(id ?? null);
    });
    this.resize();
  }
  show(layout: TownLayout): void {
    this.layout = layout; this.plan = plan(layout.spec, layout.grid); this.big = []; this.painted = { R: 0 }; this.puffs = []; this.hover = null; this.selected = null; this.spot = null; this.focusId = null; this.focusA = 0; this.veilA = 0;
    this.ensurePaint(); this.makeCars(); this.start();
  }
  update(state: SceneState): void { this.state = state; if (this.layout) { this.ensurePaint(); this.placeBig(); this.start(); } }
  /** Gives every big customer its ground (the same as long as it is here) and paints it when something about it has changed. */
  private placeBig(): void {
    const p = this.plan, layout = this.layout; if (!p || !layout?.grid) return;
    const taken = new Set<number>(); const snow = this.snowy(), R = this.painted.R; const next: BigArt[] = [];
    for (const site of [...(this.state.big ?? [])].sort((a, b) => a.order - b.order)) {
      let i = site.order % (p.ground.length || 1); for (let n = 0; n < p.ground.length && taken.has(i); n++) i = (i + 1) % p.ground.length;
      if (!p.ground[i] || taken.has(i)) continue; taken.add(i);
      const G = p.ground[i], k = bigScale(site.mw); const w = Math.round(G.w * k), h = Math.round(G.h * k); const lot: Lot = { id: site.id, kind: 'big', x: G.x + (G.w - w) / 2, y: G.y + (G.h - h) / 2, w, h };
      const key = `${site.id}|${site.phase}|${i}|${snow}|${R}`; const had = this.big.find((b) => b.key === key); if (had) { next.push({ ...had, site }); continue; }
      const canvas = document.createElement('canvas'); canvas.width = Math.ceil((w + 2 * ART) * R); canvas.height = Math.ceil((h + 2 * ART) * R);
      const g = canvas.getContext('2d')!; g.scale(R, R); g.translate(ART - lot.x, ART - lot.y); g.lineCap = 'round'; g.lineJoin = 'round';
      const c: PaintCtx = { g, rnd: seeded(hash(site.id + p.spec.id)), snow, S: (col, amt = 0.72) => (snow ? mix(col, SNOW, amt) : col), lights: [], chimneys: [], birch: p.feat.birch };
      paintBig(c, lot, site.name, site.phase); next.push({ key, canvas, site, lot, lights: c.lights, chimneys: site.phase === 'building' ? [] : c.chimneys });
    }
    this.big = next; layout.lots = [...layout.lots.filter((l) => l.kind !== 'big'), ...next.map((b) => b.lot)];
  }
  onHover(cb: (lotId: string | null) => void): void { this.hoverCb = cb; }
  onPick(cb: (lotId: string | null) => void): void { this.pickCb = cb; }
  select(lotId: string | null): void { this.selected = lotId; }
  /** Light up one building as if the pointer were on it (null lets go). */
  spotlight(lotId: string | null): void { this.spot = lotId; }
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
    const cols = ['#c94c3c', '#e8e6e0', '#3d5f86', '#d8b04a', '#5f8f5a', '#2e3336'];
    if (p.paths[0]) this.cars.push(mk(p.paths[0], 46, cols[0], 1, 0.1), mk(p.paths[0], 38, cols[1], -1, 0.6));
    p.paths.slice(1, 5).forEach((path, i) => this.cars.push(mk(path, 30 + i * 4, cols[2 + i], i % 2 ? -1 : 1, 0.2 + i * 0.23)));
    this.train = p.rail ? mk(p.rail, 70, '#c94c3c', 1, 0) : null;
  }
  private step(dt: number): void {
    const p = this.snowy() ? this.painted.winter : this.painted.summer; if (!p) return;
    // Light follows the clock slowly, so fast game speeds do not flicker.
    const target = darkness(this.state.hourOfDay, this.state.month); this.dark = this.dark < 0 ? target : this.dark + (target - this.dark) * Math.min(1, dt * 1.5);
    this.shownLoading = this.shownLoading < 0 ? this.state.loading : this.shownLoading + (this.state.loading - this.shownLoading) * Math.min(1, dt * 2);
    // The focused building: what the card points at, else the pointer, else the selection. The veil fades in and out.
    const want = this.spot ?? this.hover ?? this.selected; if (want) this.focusId = want;
    this.focusA += ((want ? 1 : 0) - this.focusA) * Math.min(1, dt * 9);
    const veil = this.spot || this.hover ? 1 : this.selected ? 0.55 : 0; this.veilA += (veil - this.veilA) * Math.min(1, dt * 7);
    this.puffClock += dt;
    if (this.puffClock > 0.7) { this.puffClock = 0; for (const [x, y] of [...p.chimneys, ...this.big.flatMap((b) => b.chimneys)]) if (this.puffs.length < 60) this.puffs.push({ x, y, age: 0, life: 5 + Math.random() * 2, r: 3 }); }
    for (const f of this.puffs) { f.age += dt; f.x += dt * 7; f.y -= dt * 9; f.r += dt * 2.6; }
    this.puffs = this.puffs.filter((f) => f.age < f.life);
    for (const c of this.cars) { c.s += c.dir * c.speed * dt; if (c.s > c.total) c.s -= c.total; if (c.s < 0) c.s += c.total; }
    if (this.train) { this.train.s += this.train.speed * dt; if (this.train.s > this.train.total + 2600) this.train.s = 0; }
  }
  private carPos(c: Car, keep = 4.5): [number, number, number] {
    let i = 1; while (i < c.len.length - 1 && c.len[i] < c.s) i++;
    const a = c.path[i - 1], b = c.path[i]; const seg = c.len[i] - c.len[i - 1] || 1; const u = (c.s - c.len[i - 1]) / seg;
    const ang = Math.atan2(b[1] - a[1], b[0] - a[0]) + (c.dir < 0 ? Math.PI : 0); const off = c.dir * keep; // keep to the right
    const nx = -(b[1] - a[1]) / seg, ny = (b[0] - a[0]) / seg;
    return [a[0] + (b[0] - a[0]) * u + nx * off, a[1] + (b[1] - a[1]) * u + ny * off, ang];
  }
  /** A short red passenger train: an engine and three carriages, following the track (it runs off the map and comes back a while later). */
  private drawTrain(t: Car): void {
    const g = this.g;
    for (let k = 0; k < 4; k++) {
      const s = t.s - k * 30; if (s < 0 || s > t.total) continue;
      const [x, y, a] = this.carPos({ ...t, s, dir: 1 }, 0);
      g.save(); g.translate(x, y); g.rotate(a); g.fillStyle = 'rgba(20,28,26,0.3)'; g.fillRect(-13 + 3, -4.5 + 4, 27, 9);
      g.fillStyle = k === 0 ? '#3a3f44' : '#c0463a'; roundRect(g, -13, -4.5, 27, 9, 2.5); g.fill(); g.fillStyle = 'rgba(255,255,255,0.35)'; g.fillRect(-11, -4.5, 23, 2.2);
      g.fillStyle = 'rgba(40,50,60,0.6)'; for (let w = -9; w < 11; w += 5) g.fillRect(w, -1, 3, 2); g.restore();
    }
  }
  private draw(): void {
    const g = this.g; const { s, ox, oy, dpr } = this.fit;
    g.setTransform(dpr, 0, 0, dpr, 0, 0); g.fillStyle = CHROME; g.fillRect(0, 0, this.fit.w, this.fit.h);
    const p = this.snowy() ? this.painted.winter : this.painted.summer; if (!p || !this.layout || !this.plan) return;
    g.setTransform(dpr * s, 0, 0, dpr * s, dpr * ox, dpr * oy);
    g.save(); g.beginPath(); g.rect(-EXT, -EXT, SCENE_W + 2 * EXT, SCENE_H + 2 * EXT); g.clip();
    g.imageSmoothingQuality = 'high'; g.drawImage(p.canvas, -EXT, -EXT, SCENE_W + 2 * EXT, SCENE_H + 2 * EXT);
    for (const b of this.big) g.drawImage(b.canvas, b.lot.x - ART, b.lot.y - ART, b.lot.w + 2 * ART, b.lot.h + 2 * ART);
    const dark = Math.max(0, this.dark);
    // Smoke and traffic.
    for (const f of this.puffs) { const a = 0.32 * (1 - f.age / f.life) * Math.min(1, f.age * 2); g.fillStyle = `rgba(${dark > 0.5 ? '150,156,168' : '236,236,232'},${a})`; g.beginPath(); g.arc(f.x, f.y, f.r, 0, Math.PI * 2); g.fill(); }
    for (const c of this.cars) { const [x, y, a] = this.carPos(c); car(g, x, y, a, c.col); }
    if (this.train) this.drawTrain(this.train);
    for (const [bx, by] of p.boats) {
      // Fishing boats and little motor boats: a hull, a wheelhouse, rocking gently.
      const k = Math.abs(Math.round(bx * 7 + by * 3)) % 4; const L = k === 3 ? 11 : 16; const hull = ['#f0ece2', '#c94c3c', '#3d6f96', '#f0ece2'][k], cab = ['#3d5f86', '#f0ece2', '#f0ece2', '#c94c3c'][k];
      const bob = Math.sin(this.t * 0.8 + bx) * 1.2; g.save(); g.translate(bx, by + bob); g.rotate(-0.15 + ((bx * 13) % 7) * 0.08 + Math.sin(this.t * 0.6 + by) * 0.03);
      g.fillStyle = 'rgba(20,40,50,0.3)'; g.beginPath(); g.ellipse(3, 3, L, L * 0.34, 0, 0, Math.PI * 2); g.fill();
      g.fillStyle = hull; g.beginPath(); g.moveTo(-L, -L * 0.3); g.lineTo(L * 0.6, -L * 0.34); g.quadraticCurveTo(L * 1.1, 0, L * 0.6, L * 0.34); g.lineTo(-L, L * 0.3); g.closePath(); g.fill();
      g.strokeStyle = 'rgba(30,30,30,0.35)'; g.lineWidth = 0.6; g.stroke(); g.fillStyle = cab; g.fillRect(-L * 0.45, -L * 0.2, L * 0.5, L * 0.4); g.restore();
    }
    // Night: a moonlit blue wash, then warm windows.
    if (dark > 0.02) {
      g.fillStyle = `rgba(16,26,58,${0.36 * dark})`; g.fillRect(-EXT, -EXT, SCENE_W + 2 * EXT, SCENE_H + 2 * EXT);
      g.globalCompositeOperation = 'lighter';
      for (const [x, y, k] of this.big.length ? [...p.lights, ...this.big.flatMap((b) => b.lights)] : p.lights) { const a = dark * k * 0.55; const gr = g.createRadialGradient(x, y, 0, x, y, 7); gr.addColorStop(0, `rgba(255,214,140,${a})`); gr.addColorStop(1, 'rgba(255,190,110,0)'); g.fillStyle = gr; g.fillRect(x - 7, y - 7, 14, 14); }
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
    this.drawFocus();
    for (const l of this.layout.lots) this.drawBadge(l, this.state.lots[l.id]);
    for (const b of this.big) drawPlaque(g, b.lot, 1 / s, b.site.mw, b.site.terms);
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
    if (this.hover === l.id || this.spot === l.id) { g.fillStyle = 'rgba(255,244,214,0.16)'; roundRect(g, x, y, w, h, r); g.fill(); }
    if (this.selected === l.id) {
      const o = 4 * u; g.strokeStyle = '#f0c36c'; g.lineWidth = 2.4 * u; g.setLineDash([8 * u, 5 * u]); g.lineDashOffset = -this.t * 10 * u; roundRect(g, x - o, y - o, w + 2 * o, h + 2 * o, r + o); g.stroke(); g.setLineDash([]); g.lineDashOffset = 0;
    }
  }
  /**
   * A lot's badge ("!" = a customer asked you back; a number elsewhere) as a round gold token on the building's corner.
   * Drawn after the focus veil and glow, so it is never washed out, at a size that reads at any zoom.
   */
  private drawBadge(l: Lot, st: LotState | undefined): void {
    if (!st?.badge || (l.kind === 'plot' && /^\d+$/.test(st.badge))) return;
    const g = this.g; const u = 1 / this.fit.s; const pad = 3 * u; const text = st.badge; const alert = text === '!';
    const bh = 24 * u; g.font = `700 ${15 * u}px 'Figtree', 'Segoe UI', system-ui, sans-serif`; const tw = Math.max(bh, g.measureText(text).width + 12 * u);
    const bx = l.x + l.w + pad - 2 * u, by = l.y - pad + 2 * u - (alert ? 1.5 * u * Math.sin(this.t * 3) : 0);
    g.fillStyle = 'rgba(0,0,0,0.45)'; roundRect(g, bx - tw / 2 + 1.5 * u, by - bh / 2 + 2.5 * u, tw, bh, bh / 2); g.fill();
    if (alert) { const gr = g.createRadialGradient(bx - 3 * u, by - 4 * u, 1 * u, bx, by, bh * 0.7); gr.addColorStop(0, '#ffe7a8'); gr.addColorStop(0.55, '#f0c36c'); gr.addColorStop(1, '#a87a2c'); g.fillStyle = gr; }
    else g.fillStyle = '#26373a';
    roundRect(g, bx - tw / 2, by - bh / 2, tw, bh, bh / 2); g.fill();
    g.strokeStyle = alert ? '#3a2a10' : 'rgba(255,255,255,0.7)'; g.lineWidth = 1.5 * u; g.stroke();
    g.strokeStyle = 'rgba(255,248,225,0.55)'; g.lineWidth = 1 * u; roundRect(g, bx - tw / 2 + 2 * u, by - bh / 2 + 2 * u, tw - 4 * u, bh - 4 * u, bh / 2 - 2 * u); if (alert) g.stroke();
    g.fillStyle = alert ? '#2a1c06' : '#f2eee4'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, bx, by + 1 * u);
  }
  /**
   * The building in focus stands out: the rest of the town sinks under a soft veil, the building gets a warm glow and a
   * gold rim, and a gem marker bobs above its roof, so it can be found at a glance.
   */
  private drawFocus(): void {
    const id = this.focusId; const l = id ? this.layout?.lots.find((x) => x.id === id) : undefined; if (!l || this.focusA < 0.02) return;
    const g = this.g; const u = 1 / this.fit.s; const a = this.focusA; const pad = 7 * u, r = 9 * u;
    const x = l.x - pad, y = l.y - pad, w = l.w + pad * 2, h = l.h + pad * 2;
    if (this.veilA > 0.01) {
      g.fillStyle = `rgba(10,16,20,${0.5 * this.veilA * a})`; g.beginPath(); g.rect(-EXT, -EXT, SCENE_W + 2 * EXT, SCENE_H + 2 * EXT); g.roundRect(x, y, w, h, r); g.fill('evenodd');
    }
    const pulse = 0.75 + 0.25 * Math.sin(this.t * 4);
    g.save(); g.shadowColor = `rgba(255,206,110,${0.95 * a})`; g.shadowBlur = 22 * this.fit.dpr * pulse;
    g.strokeStyle = `rgba(240,195,108,${a})`; g.lineWidth = 3.4 * u; g.beginPath(); g.roundRect(x, y, w, h, r); g.stroke(); g.stroke(); g.restore();
    g.strokeStyle = `rgba(255,246,222,${0.85 * a})`; g.lineWidth = 1.1 * u; g.beginPath(); g.roundRect(x + 2.4 * u, y + 2.4 * u, w - 4.8 * u, h - 4.8 * u, r - 2 * u); g.stroke();
    // The marker: a cut gem on a short gold pin, bobbing above the roof.
    const s = 1 + 0.15 * (1 - a); const cx = x + w / 2, bob = Math.sin(this.t * 3.2) * 3.5 * u; const tipY = y - 4 * u + bob * 0.4, gy = y - 32 * u * s + bob, R = 13 * u;
    g.save(); g.globalAlpha = a;
    g.fillStyle = 'rgba(10,14,16,0.35)'; g.beginPath(); g.ellipse(cx + 2 * u, y + 1 * u, 7 * u, 2.6 * u, 0, 0, Math.PI * 2); g.fill();
    g.strokeStyle = '#2a1f0c'; g.lineWidth = 4 * u; g.beginPath(); g.moveTo(cx, gy + R * 0.8); g.lineTo(cx, tipY); g.stroke();
    g.strokeStyle = '#e8c06a'; g.lineWidth = 2 * u; g.stroke();
    g.shadowColor = 'rgba(255,200,100,0.8)'; g.shadowBlur = 12 * this.fit.dpr;
    g.beginPath(); g.moveTo(cx, gy - R); g.lineTo(cx + R * 0.85, gy); g.lineTo(cx, gy + R); g.lineTo(cx - R * 0.85, gy); g.closePath();
    const gr = g.createLinearGradient(cx - R, gy - R, cx + R, gy + R); gr.addColorStop(0, '#fff1c4'); gr.addColorStop(0.45, '#f0c36c'); gr.addColorStop(1, '#a8742c');
    g.fillStyle = gr; g.fill(); g.shadowBlur = 0; g.strokeStyle = '#2a1f0c'; g.lineWidth = 1.4 * u; g.stroke();
    g.fillStyle = 'rgba(255,255,255,0.55)'; g.beginPath(); g.moveTo(cx, gy - R + 2.5 * u); g.lineTo(cx + R * 0.38, gy - 0.5 * u); g.lineTo(cx, gy - 0.5 * u); g.closePath(); g.fill();
    g.restore();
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
