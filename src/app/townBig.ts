// Big customers in the close-up of a grid company town: data centres, factories and depots on their own ground at the
// edge of town. Someone who waits has only a staked-out field and a sign; someone connected this year is still building.
import { loc } from '../i18n/i18n.ts';
import type { BigSite, Lot } from './townTypes.ts';
import { flatRoof, gable, lorry, paintFreezer, paintIndustry, rgba, roundRect, shadowRect, tank, tower, tree, yard, type Box, type PaintCtx, type RGB } from './townscene.ts';

/** How much of its ground a customer takes, from its size in MW. */
export const bigScale = (mw: number): number => (mw >= 12 ? 1 : mw >= 6 ? 0.88 : 0.74);

const YARD: RGB = [172, 168, 158], TAR: RGB = [118, 120, 124], EARTH: RGB = [178, 154, 116];

/** Rows of round fans on a roof. */
function fans(c: PaintCtx, x: number, y: number, w: number, h: number, cols: number, rows: number): void {
  const { g } = c; const r = Math.min(w / cols, h / rows) * 0.34;
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
    const cx = x + (w * (i + 0.5)) / cols, cy = y + (h * (j + 0.5)) / rows;
    g.fillStyle = '#8d979c'; g.fillRect(cx - r * 1.25, cy - r * 1.25, r * 2.5, r * 2.5); g.fillStyle = '#39444a'; g.beginPath(); g.arc(cx, cy, r, 0, 7); g.fill();
    g.strokeStyle = '#a9b4b8'; g.lineWidth = 0.8; g.beginPath(); g.moveTo(cx - r * 0.8, cy); g.lineTo(cx + r * 0.8, cy); g.moveTo(cx, cy - r * 0.8); g.lineTo(cx, cy + r * 0.8); g.stroke();
  }
}
function bus(c: PaintCtx, x: number, y: number, col: string): void {
  const { g } = c; shadowRect(g, x, y, 12, 32, 2); g.fillStyle = col; roundRect(g, x, y, 12, 32, 2.5); g.fill(); g.fillStyle = 'rgba(30,42,52,0.75)'; g.fillRect(x + 1.5, y + 2, 9, 4); g.fillStyle = 'rgba(255,255,255,0.4)'; g.fillRect(x + 2, y + 9, 8, 18);
}
function pipe(c: PaintCtx, pts: [number, number][]): void {
  const { g } = c; for (const [w, col] of [[4.5, 'rgba(30,36,38,0.35)'], [3, '#c9ced0']] as const) { g.strokeStyle = col; g.lineWidth = w; g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.stroke(); }
}
const glow = (c: PaintCtx, l: Box, n: number): void => { for (let i = 0; i < n; i++) c.lights.push([l.x + 12 + c.rnd() * (l.w - 24), l.y + 12 + c.rnd() * (l.h - 24), 1]); };

const KINDS: Record<string, (c: PaintCtx, l: Box) => void> = {
  'Data centre': (c, { x, y, w, h }) => {
    yard(c, { x, y, w, h }, YARD, true, 5);
    for (let i = 0; i < 2; i++) { const yy = y + 12 + i * h * 0.41; flatRoof(c, x + 12, yy, w * 0.76, h * 0.33, [226, 230, 232], 0); fans(c, x + 20, yy + 5, w * 0.76 - 16, h * 0.33 - 10, 9, 2); c.g.fillStyle = '#3fb3c6'; c.g.fillRect(x + 12, yy + h * 0.33 - 3, w * 0.76, 3); }
    for (let i = 0; i < 5; i++) { const yy = y + 14 + i * h * 0.155; shadowRect(c.g, x + w * 0.84, yy, w * 0.11, h * 0.1, 2); c.g.fillStyle = '#5f7a68'; c.g.fillRect(x + w * 0.84, yy, w * 0.11, h * 0.1); c.g.fillStyle = '#48604f'; c.g.fillRect(x + w * 0.84, yy, 4, h * 0.1); }
  },
  'Battery factory': (c, { x, y, w, h }) => {
    const { g } = c; yard(c, { x, y, w, h }, YARD, true, 5); flatRoof(c, x + 10, y + 10, w * 0.8, h * 0.52, [206, 214, 216], 0);
    for (let i = 0; i < 6; i++) { g.fillStyle = 'rgba(126,178,204,0.85)'; g.fillRect(x + 20 + i * w * 0.128, y + 17, w * 0.085, h * 0.36); }
    g.fillStyle = '#4c9a6a'; g.fillRect(x + 10, y + 10 + h * 0.52 - 5, w * 0.8, 5);
    flatRoof(c, x + 10, y + h * 0.66, w * 0.42, h * 0.24, [150, 160, 166], 5); for (let i = 0; i < 3; i++) tank(c, x + w * 0.6 + i * w * 0.115, y + h * 0.78, h * 0.075, [232, 234, 232]);
    lorry(c, x + w - 42, y + h - 17, [76, 154, 106]);
  },
  'Hydrogen plant': (c, { x, y, w, h }) => {
    yard(c, { x, y, w, h }, [186, 186, 180], true, 5); flatRoof(c, x + 12, y + 12, w * 0.4, h * 0.42, [196, 208, 216], 7);
    pipe(c, [[x + w * 0.42, y + h * 0.3], [x + w * 0.56, y + h * 0.3], [x + w * 0.56, y + h * 0.76], [x + w * 0.88, y + h * 0.76]]); pipe(c, [[x + w * 0.56, y + h * 0.42], [x + w * 0.9, y + h * 0.42]]);
    for (let i = 0; i < 3; i++) tank(c, x + w * 0.64 + i * w * 0.125, y + h * 0.25, h * 0.095, [240, 242, 244]);
    for (let i = 0; i < 4; i++) { const yy = y + h * 0.54 + i * h * 0.095; shadowRect(c.g, x + w * 0.62, yy, w * 0.3, h * 0.07, 2); c.g.fillStyle = '#eef0f0'; roundRect(c.g, x + w * 0.62, yy, w * 0.3, h * 0.07, 4); c.g.fill(); c.g.fillStyle = '#c0463a'; c.g.fillRect(x + w * 0.66, yy, 3, h * 0.07); }
    gable(c, x + 12, y + h * 0.64, w * 0.3, h * 0.24, [96, 112, 124]);
  },
  'Electric steel works': (c, { x, y, w, h }) => {
    const { g } = c; yard(c, { x, y, w, h }, [150, 144, 136], true, 5); flatRoof(c, x + 10, y + 10, w * 0.72, h * 0.34, [84, 88, 94], 9); flatRoof(c, x + 10, y + 14 + h * 0.34, w * 0.52, h * 0.3, [122, 86, 70], 6);
    const gl = g.createRadialGradient(x + w * 0.66, y + h * 0.6, 1, x + w * 0.66, y + h * 0.6, 13); gl.addColorStop(0, '#ffdf8a'); gl.addColorStop(0.5, '#f0873a'); gl.addColorStop(1, 'rgba(200,70,30,0)'); g.fillStyle = gl; g.fillRect(x + w * 0.66 - 13, y + h * 0.6 - 13, 26, 26);
    for (let i = 0; i < 2; i++) { const cy = y + 20 + i * h * 0.24; c.chimneys.push([x + w * 0.88, cy]); tower(c, x + w * 0.88, cy, 6.5); }
    for (let i = 0; i < 4; i++) { g.fillStyle = rgba(c.S(i % 2 ? [104, 96, 92] : [140, 84, 58], 0.5)); g.beginPath(); g.ellipse(x + w * (0.16 + i * 0.13), y + h * 0.86, 12, 8, 0, 0, 7); g.fill(); }
    lorry(c, x + w - 44, y + h - 18, [170, 60, 50]);
  },
  'Truck charging hub': (c, { x, y, w, h }) => {
    const { g } = c; yard(c, { x, y, w, h }, TAR, false, 6);
    for (let i = 0; i < 4; i++) { const yy = y + 12 + i * h * 0.19; g.strokeStyle = 'rgba(245,242,230,0.8)'; g.lineWidth = 1; g.beginPath(); g.moveTo(x + 10, yy + 15); g.lineTo(x + w * 0.52, yy + 15); g.stroke(); g.fillStyle = '#3fb37a'; g.fillRect(x + 9, yy + 1, 4, 9); if (i !== 2) lorry(c, x + 18, yy, [[64, 104, 140], [170, 60, 50], [220, 170, 60], [90, 130, 90]][i] as RGB); }
    flatRoof(c, x + w * 0.6, y + 12, w * 0.14, h * 0.62, [232, 236, 238], 0); g.fillStyle = '#3fb37a'; g.fillRect(x + w * 0.6, y + 12, 3, h * 0.62);
    gable(c, x + w * 0.8, y + h * 0.16, w * 0.15, h * 0.4, [160, 70, 56]); lorry(c, x + w * 0.5, y + h - 18, [70, 90, 110]);
  },
  'Bus depot': (c, { x, y, w, h }) => {
    yard(c, { x, y, w, h }, TAR, true, 5); flatRoof(c, x + 10, y + 10, w * 0.86, h * 0.3, [210, 204, 190], 8);
    const cols = ['#c0463a', '#c0463a', '#3d78a6', '#c0463a', '#3d78a6']; const n = Math.floor((w * 0.86) / 19); for (let i = 0; i < n; i++) if (i % 5 !== 3) { bus(c, x + 14 + i * 19, y + h * 0.5, cols[i % 5]); c.g.fillStyle = '#3fb37a'; c.g.fillRect(x + 18 + i * 19, y + h * 0.5 - 6, 4, 4); }
  },
  'District heating boiler': (c, { x, y, w, h }) => {
    yard(c, { x, y, w, h }, YARD, true, 5); flatRoof(c, x + 12, y + 12, w * 0.46, h * 0.56, [176, 92, 70], 0); flatRoof(c, x + 12, y + h * 0.74, w * 0.3, h * 0.16, [150, 156, 160], 4);
    tank(c, x + w * 0.76, y + h * 0.38, h * 0.24, [236, 232, 222]); pipe(c, [[x + w * 0.5, y + h * 0.5], [x + w * 0.62, y + h * 0.5]]); pipe(c, [[x + w * 0.76, y + h * 0.62], [x + w * 0.76, y + h - 4]]);
    c.chimneys.push([x + w * 0.4, y + h * 0.3]); tower(c, x + w * 0.4, y + h * 0.3, 6);
  },
  'Electric paper mill': (c, l) => paintIndustry(c, l, 'paper'),
  'Cold store': (c, l) => paintFreezer(c, l),
  'Fish farm': (c, { x, y, w, h }) => {
    const { g } = c; yard(c, { x, y, w, h }, [176, 180, 172], true, 5); const r = Math.min(w * 0.11, h * 0.19);
    for (let j = 0; j < 2; j++) for (let i = 0; i < 3; i++) { const cx = x + w * (0.16 + i * 0.235), cy = y + h * (0.28 + j * 0.44); shadowRect(g, cx - r * 0.5, cy - r * 0.4, r, r, 3); g.fillStyle = '#d5dad8'; g.beginPath(); g.arc(cx, cy, r, 0, 7); g.fill(); g.fillStyle = '#2f7f92'; g.beginPath(); g.arc(cx, cy, r * 0.82, 0, 7); g.fill(); g.strokeStyle = 'rgba(200,236,240,0.7)'; g.lineWidth = 1; g.beginPath(); g.arc(cx, cy, r * 0.5, 0.4, 2.4); g.stroke(); }
    gable(c, x + w * 0.77, y + 10, w * 0.17, h * 0.74, [70, 104, 124]);
  },
  'Heat pump plant': (c, { x, y, w, h }) => {
    yard(c, { x, y, w, h }, YARD, true, 5); gable(c, x + 10, y + 10, w * 0.42, h * 0.66, [160, 70, 56]); flatRoof(c, x + w * 0.56, y + 10, w * 0.36, h * 0.66, [196, 202, 204], 0); fans(c, x + w * 0.58, y + 14, w * 0.32, h * 0.6, 3, 3);
    pipe(c, [[x + 14, y + h * 0.88], [x + w - 8, y + h * 0.88]]); pipe(c, [[x + w * 0.74, y + h * 0.72], [x + w * 0.74, y + h * 0.88]]);
  },
  'Ferry charger': (c, { x, y, w, h }) => {
    const { g } = c; yard(c, { x, y, w, h }, TAR, false, 5); for (let i = 0; i < 4; i++) { const xx = x + 10 + (i % 2) * w * 0.3, yy = y + 10 + Math.floor(i / 2) * h * 0.25; shadowRect(g, xx, yy, w * 0.26, h * 0.17, 3); g.fillStyle = '#eceae4'; g.fillRect(xx, yy, w * 0.26, h * 0.17); g.fillStyle = '#3d78a6'; g.fillRect(xx, yy + h * 0.17 - 3, w * 0.26, 3); }
    flatRoof(c, x + 10, y + h * 0.62, w * 0.44, h * 0.26, [62, 104, 138], 4); tower(c, x + w * 0.78, y + h * 0.3, 7); pipe(c, [[x + w * 0.78, y + h * 0.3], [x + w * 0.78, y + h * 0.7], [x + w * 0.96, y + h * 0.7]]); g.fillStyle = '#e0a23a'; g.fillRect(x + w * 0.74, y + h * 0.66, w * 0.08, h * 0.1);
  },
  'Greenhouse park': (c, { x, y, w, h }) => {
    const { g } = c; yard(c, { x, y, w, h }, [150, 168, 116], false, 5); const n = 4; const bh = (h - 16) / n;
    for (let i = 0; i < n; i++) { const yy = y + 8 + i * bh; shadowRect(g, x + 8, yy, w * 0.78, bh - 5, 3); g.fillStyle = '#cfe6dc'; g.fillRect(x + 8, yy, w * 0.78, bh - 5); g.fillStyle = 'rgba(96,160,92,0.55)'; g.fillRect(x + 11, yy + 3, w * 0.78 - 6, bh * 0.28); g.fillRect(x + 11, yy + bh * 0.48, w * 0.78 - 6, bh * 0.24); g.strokeStyle = 'rgba(255,255,255,0.9)'; g.lineWidth = 0.8; for (let k = 0; k <= 12; k++) { const xx = x + 8 + (w * 0.78 * k) / 12; g.beginPath(); g.moveTo(xx, yy); g.lineTo(xx, yy + bh - 5); g.stroke(); } for (let k = 0; k < 7; k++) c.lights.push([x + 14 + k * w * 0.11, yy + bh / 2, 1.2]); }
    gable(c, x + w * 0.86, y + 10, w * 0.1, h * 0.4, [160, 70, 56]);
  },
};

/** A field with survey stakes, the outline of what is planned, a cabin and a sign by the road. */
function paintWaiting(c: PaintCtx, l: Box): void {
  const { g, S } = c; const { x, y, w, h } = l;
  g.fillStyle = rgba(S([198, 186, 132], 0.8)); roundRect(g, x, y, w, h, 6); g.fill();
  for (let i = 0; i < 9; i++) { g.fillStyle = rgba(S(EARTH, 0.6), 0.55); g.beginPath(); g.ellipse(x + 16 + c.rnd() * (w - 32), y + 14 + c.rnd() * (h - 28), 10 + c.rnd() * 12, 4 + c.rnd() * 5, c.rnd() * 3, 0, 7); g.fill(); }
  // The planned building, marked out with lime.
  const px = x + w * 0.14, py = y + h * 0.16, pw = w * 0.56, ph = h * 0.52;
  g.fillStyle = 'rgba(255,255,255,0.16)'; g.fillRect(px, py, pw, ph); g.strokeStyle = c.snow ? 'rgba(56,84,120,0.9)' : 'rgba(255,255,255,0.95)'; g.lineWidth = 2; g.setLineDash([7, 5]); g.strokeRect(px, py, pw, ph); g.beginPath(); g.moveTo(px + pw * 0.6, py); g.lineTo(px + pw * 0.6, py + ph); g.stroke(); g.setLineDash([]);
  for (const [sx, sy] of [[x + 6, y + 6], [x + w / 2, y + 4], [x + w - 6, y + 6], [x + w - 6, y + h - 6], [x + w / 2, y + h - 5], [x + 6, y + h - 6]]) { g.fillStyle = '#f2efe6'; g.fillRect(sx - 1.5, sy - 5, 3, 9); g.fillStyle = '#e07a3a'; g.fillRect(sx - 1.5, sy - 5, 3, 3.4); }
  g.strokeStyle = 'rgba(224,122,58,0.7)'; g.lineWidth = 1; g.strokeRect(x + 6, y + 6, w - 12, h - 12);
  // Cabin and signboard.
  shadowRect(g, x + w * 0.78, y + h * 0.2, w * 0.15, h * 0.15, 3); g.fillStyle = '#e8e4d8'; g.fillRect(x + w * 0.78, y + h * 0.2, w * 0.15, h * 0.15); g.fillStyle = '#3d5f86'; g.fillRect(x + w * 0.78, y + h * 0.2, w * 0.15, 3);
  shadowRect(g, x + w * 0.74, y + h * 0.56, 34, 20, 3); g.fillStyle = '#26373a'; g.fillRect(x + w * 0.74, y + h * 0.56, 34, 20); g.strokeStyle = '#f0c36c'; g.lineWidth = 1.2; g.strokeRect(x + w * 0.74 + 1, y + h * 0.56 + 1, 32, 18);
  g.fillStyle = '#f0c36c'; g.fillRect(x + w * 0.74 + 5, y + h * 0.56 + 5, 24, 2.4); g.fillRect(x + w * 0.74 + 5, y + h * 0.56 + 10, 16, 2.4); g.fillStyle = '#7a6040'; g.fillRect(x + w * 0.74 + 4, y + h * 0.56 + 20, 2.5, 6); g.fillRect(x + w * 0.74 + 27, y + h * 0.56 + 20, 2.5, 6);
}
/** Still going up: scaffolding over half of it, and a tower crane. */
function paintCrane(c: PaintCtx, l: Box): void {
  const { g } = c; const { x, y, w, h } = l;
  g.save(); g.beginPath(); g.rect(x + w * 0.42, y + 6, w * 0.5, h - 12); g.clip(); g.fillStyle = 'rgba(178,154,116,0.62)'; g.fillRect(x + w * 0.42, y, w * 0.5, h); g.strokeStyle = 'rgba(250,214,130,0.9)'; g.lineWidth = 1.3; for (let k = 0; k < 9; k++) { g.beginPath(); g.moveTo(x + w * 0.42 + k * w * 0.063, y); g.lineTo(x + w * 0.42 + k * w * 0.063, y + h); g.stroke(); } for (let k = 0; k < 7; k++) { g.beginPath(); g.moveTo(x + w * 0.42, y + k * h * 0.16); g.lineTo(x + w, y + k * h * 0.16); g.stroke(); } g.restore();
  const cx = x + w * 0.66, cy = y + h * 0.5; for (const [dx, col, lw] of [[7, 'rgba(20,28,26,0.3)', 5], [0, '#e0a23a', 4.5]] as const) { g.strokeStyle = col; g.lineWidth = lw; g.beginPath(); g.moveTo(cx - w * 0.16 + dx, cy + h * 0.13 + dx); g.lineTo(cx + w * 0.3 + dx, cy - h * 0.26 + dx); g.stroke(); }
  g.fillStyle = '#b87f24'; g.fillRect(cx - 5, cy - 5, 10, 10); g.fillStyle = '#5c6264'; g.fillRect(cx - w * 0.16 - 5, cy + h * 0.13 - 4, 10, 9);
}

export function paintBig(c: PaintCtx, l: Lot, name: string, phase: BigSite['phase']): void {
  if (phase === 'waiting') { paintWaiting(c, l); return; }
  const kind = Object.keys(KINDS).find((k) => loc(k) === name) ?? 'Heat pump plant'; KINDS[kind](c, l); if (kind !== 'Greenhouse park') glow(c, l, 8);
  if (phase === 'building') paintCrane(c, l); else for (const [dx, k] of [[5, 'birch'], [l.w - 8, true]] as const) tree(c, l.x + dx, l.y + l.h - 3, 6, k);
}

/** The plaque under a big customer: its size, and the terms it is on, at the same size on screen at any zoom (u = scene units per pixel). */
export function drawPlaque(g: CanvasRenderingContext2D, l: Lot, u: number, mw: number, terms: BigSite['terms']): void {
  const text = loc`${mw < 10 ? mw.toFixed(1) : Math.round(mw)} MW`; g.font = `600 ${13 * u}px 'Figtree', 'Segoe UI', system-ui, sans-serif`;
  const h = 23 * u, w = g.measureText(text).width + 34 * u; const x = l.x + l.w / 2 - w / 2, y = l.y + l.h - h * 0.45; const cut = 5 * u;
  const col = terms === 'waiting' ? '#f0c36c' : terms === 'flexible' ? '#6fd0c4' : '#b9c6c0';
  const shape = (d: number): void => { g.beginPath(); g.moveTo(x + cut + d, y + d); g.lineTo(x + w - cut + d, y + d); g.lineTo(x + w + d, y + cut + d); g.lineTo(x + w + d, y + h - cut + d); g.lineTo(x + w - cut + d, y + h + d); g.lineTo(x + cut + d, y + h + d); g.lineTo(x + d, y + h - cut + d); g.lineTo(x + d, y + cut + d); g.closePath(); };
  g.fillStyle = 'rgba(0,0,0,0.45)'; shape(2 * u); g.fill(); g.fillStyle = '#1b2826'; shape(0); g.fill(); g.strokeStyle = col; g.lineWidth = 1.5 * u; g.stroke();
  // Hourglass, wave or bolt.
  const cx = x + 14 * u, cy = y + h / 2; g.strokeStyle = col; g.fillStyle = col; g.lineWidth = 1.7 * u; g.beginPath();
  if (terms === 'waiting') { g.moveTo(cx - 4 * u, cy - 5.5 * u); g.lineTo(cx + 4 * u, cy - 5.5 * u); g.lineTo(cx - 4 * u, cy + 5.5 * u); g.lineTo(cx + 4 * u, cy + 5.5 * u); g.closePath(); g.stroke(); }
  else if (terms === 'flexible') { g.moveTo(cx - 6 * u, cy + 1 * u); g.bezierCurveTo(cx - 3 * u, cy - 8 * u, cx - 1 * u, cy - 6 * u, cx, cy); g.bezierCurveTo(cx + 1 * u, cy + 6 * u, cx + 3 * u, cy + 8 * u, cx + 6 * u, cy - 1 * u); g.stroke(); }
  else { g.moveTo(cx + 1.5 * u, cy - 6.5 * u); g.lineTo(cx - 4 * u, cy + 1 * u); g.lineTo(cx, cy + 1 * u); g.lineTo(cx - 1.5 * u, cy + 6.5 * u); g.lineTo(cx + 4 * u, cy - 1 * u); g.lineTo(cx, cy - 1 * u); g.closePath(); g.fill(); }
  g.fillStyle = '#f2eee4'; g.textAlign = 'left'; g.textBaseline = 'middle'; g.fillText(text, x + 25 * u, cy + 1 * u);
}
