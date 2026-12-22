// A small painted picture of the chosen map for the title card: the terrain as the map view will show it, with a gold dot per town.
// The terrain picture is copied once, the moment it arrives, because the map view may later swap it for a finer one and free it.
import { PAINT } from './terrain.ts';
import { HUBS, TOWNS, WORLD } from '../sim/data.ts';
import { loadTerrain } from './terrainLoad.ts';

// The picture shows the country with a little sea round it, not the whole painted margin.
const M = 90; const BOX = { x0: -M, y0: -M, x1: WORLD.width + M, y1: WORLD.height + M };
const W = 520; const H = Math.round(W * (BOX.y1 - BOX.y0) / (BOX.x1 - BOX.x0));
let shot: HTMLCanvasElement | undefined; const waiting: ((c: HTMLCanvasElement) => void)[] = [];

loadTerrain().then((t) => {
  const c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d')!;
  try { const sx = t.land.width / (PAINT.x1 - PAINT.x0); const sy = t.land.height / (PAINT.y1 - PAINT.y0); g.drawImage(t.land, (BOX.x0 - PAINT.x0) * sx, (BOX.y0 - PAINT.y0) * sy, (BOX.x1 - BOX.x0) * sx, (BOX.y1 - BOX.y0) * sy, 0, 0, W, H); } catch { g.fillStyle = '#2c4759'; g.fillRect(0, 0, W, H); }
  const px = (x: number) => (x - BOX.x0) / (BOX.x1 - BOX.x0) * W; const py = (y: number) => (y - BOX.y0) / (BOX.y1 - BOX.y0) * H;
  // Lines from each town to its hub, faint, so the picture reads as a grid and not only a landscape.
  g.strokeStyle = '#1a2422aa'; g.lineWidth = 1.6;
  for (const t of TOWNS) { const h = HUBS.find((x) => x.id === t.hub); if (!h) continue; g.beginPath(); g.moveTo(px(t.x), py(t.y)); g.lineTo(px(h.x), py(h.y)); g.stroke(); }
  for (const h of HUBS) { g.fillStyle = '#1a2422'; g.fillRect(px(h.x) - 4, py(h.y) - 4, 8, 8); g.strokeStyle = '#d9e2dc'; g.lineWidth = 1.4; g.strokeRect(px(h.x) - 4, py(h.y) - 4, 8, 8); }
  for (const t of TOWNS) {
    const r = 3.5 + Math.sqrt(t.peakMw) * 0.45; const x = px(t.x); const y = py(t.y);
    g.beginPath(); g.arc(x, y, r + 1.6, 0, Math.PI * 2); g.fillStyle = '#1b1608'; g.fill();
    const grd = g.createRadialGradient(x - r * 0.35, y - r * 0.4, 0.5, x, y, r); grd.addColorStop(0, '#fff3c4'); grd.addColorStop(0.45, '#f0c36c'); grd.addColorStop(1, '#a8782c');
    g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fillStyle = grd; g.fill();
  }
  shot = c; waiting.splice(0).forEach((f) => f(c));
}).catch(() => {});

/** The picture's size, and where a place on the map falls in it. */
export const THUMB = { w: W, h: H };
export const thumbPoint = (x: number, y: number): { x: number; y: number } => ({ x: (x - BOX.x0) / (BOX.x1 - BOX.x0) * W, y: (y - BOX.y0) / (BOX.y1 - BOX.y0) * H });
let href: string | undefined;
/** The picture as an address for an <image>, once the terrain has arrived. */
export function mapThumb(): string | undefined { if (!href && shot) { try { href = shot.toDataURL('image/jpeg', 0.92); } catch { return undefined; } } return href; }

/** Draws the map picture into a canvas on the title card, now or as soon as the terrain is ready. */
export function paintMapThumb(into: HTMLCanvasElement): void {
  into.width = W; into.height = H;
  const put = (c: HTMLCanvasElement) => { into.getContext('2d')!.drawImage(c, 0, 0); into.classList.add('ready'); };
  if (shot) put(shot); else waiting.push(put);
}
