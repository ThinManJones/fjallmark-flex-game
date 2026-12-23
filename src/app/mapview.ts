// Draws the region and the grid with PixiJS. Reads snapshots; knows nothing about game rules.
import { loc } from '../i18n/i18n.ts';
import { Application, Container, Graphics, Sprite, Text, Texture } from 'pixi.js';
import { BACKBONE, GEO, HUBS, TOWNS, WORLD } from '../sim/data.ts';
import { PAINT } from './terrain.ts';
import { loadTerrain } from './terrainLoad.ts';
import { Ambient, type Roof } from './ambient.ts';
import type { Snapshot } from './protocol.ts';
import { hydroState, nearDam } from './dsoHydro.ts';

export type Lens = 'loading' | 'price' | 'potential' | 'contracts' | 'value' | 'queue';
export const COMPANY_COLORS: Record<string, number> = { player: 0xffb020, fjordflex: 0x2fa8ff, voltbjorn: 0xd05cff, kilowatt: 0x3ddc97, nordvolt: 0xff6b5c, hemkraft: 0xff8fd0, bryggan: 0xb4e05a };
const hex = (c: number) => [(c >> 16) & 255, (c >> 8) & 255, c & 255];
const lerp = (a: number, b: number, t: number) => { const A = hex(a), B = hex(b); t = Math.min(1, Math.max(0, t)); return (Math.round(A[0] + (B[0] - A[0]) * t) << 16) | (Math.round(A[1] + (B[1] - A[1]) * t) << 8) | Math.round(A[2] + (B[2] - A[2]) * t); };
// Each lens has its own hue family so they cannot be mistaken for each other or for the green terrain.
/** Loading: blue (idle) to white to orange to red (at limit). */
export function loadingColor(r: number): number { return r < 0.55 ? lerp(0x2f7fd0, 0xf2f2f2, Math.max(0, r - 0.2) / 0.35) : r < 0.85 ? lerp(0xf2f2f2, 0xff9a2e, (r - 0.55) / 0.3) : r < 1 ? lerp(0xff9a2e, 0xe0261c, (r - 0.85) / 0.15) : 0xff2a1a; }
/** Grid value 0.1 to 2: muted green when peak shaving is worth little, amber around 1, red from 1.5. */
/** Grid value: grey (little) to hot pink to crimson (a lot). */
export function loadWord(peak: number): string { return peak < 0.6 ? loc('Calm') : peak < 0.85 ? loc('Busy') : peak < 1 ? loc('Strained') : loc('Overloaded'); }
export function valueColor(v: number): number { return v < 0.9 ? lerp(0xcfd4d2, 0xff4fa3, Math.max(0, v - 0.1) / 0.8) : lerp(0xff4fa3, 0xb3002d, Math.min(1, (v - 0.9) / 0.8)); }
const valueWord = (v: number) => (v < 0.4 ? loc('low') : v < 0.9 ? loc('medium') : v < 1.5 ? loc('high') : loc('very high'));
/** Price: pale lilac (cheap) to deep violet (expensive). */
export function priceColor(p: number): number { return p < 500 ? lerp(0xf1e4ff, 0xa66bff, p / 500) : lerp(0xa66bff, 0x4a1fb8, Math.min(1, (p - 500) / 800)); }
const POS: Record<string, { x: number; y: number }> = Object.fromEntries([...TOWNS, ...HUBS, BACKBONE.source].map((n) => [n.id, { x: n.x, y: n.y }]));
// Labels live in a screen-space layer, so their size on screen is the same at every zoom.
const label = (text: string, size: number, fill: number, italic = false) => new Text({ text, style: { fontFamily: 'Fraunces, Georgia, serif', fontSize: size, fill, fontStyle: italic ? 'italic' : 'normal', letterSpacing: 1, stroke: { color: 0x10181a, width: 2, join: 'round' } }, resolution: Math.max(2, Math.ceil(window.devicePixelRatio || 1) * 2) });
/** Where a town's label sits relative to its node, so neighbours do not collide. */

type Rect = { x: number; y: number; w: number; h: number };
const overlap = (a: Rect, b: Rect) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
/** Falu red, brick, ochre, slate and a few pale roofs: a Nordic village palette. */
const ROOFS = [0xb4503c, 0xa8463a, 0xc7563f, 0xc98f4e, 0x6f7d84, 0x8c9a92, 0xd6c7a2, 0xb4503c];
function seeded(seed: number): () => number { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

export class MapView {
  private app = new Application(); private world = new Container();
  /** Vertical squash of the ground plane: 1 is straight down, lower is a view from the south. */
  private tiltNow = 1; tilted = false;
  /** Game speed in hours per second, set by the page. While time runs, loading is shown as a calm average with a slowly falling peak. */
  speed = 0; private dt = 0; private sm: Record<string, { m: number; p: number }> = {};
  private smooth(key: string, raw: number): { m: number; p: number } {
    const o = this.sm[key] ?? (this.sm[key] = { m: raw, p: raw }); const run = this.speed > 0;
    o.m += (raw - o.m) * Math.min(1, this.dt / (run ? 2.5 : 0.25));
    o.p = Math.max(o.m, run ? Math.max(raw, o.p - (o.p - o.m) * Math.min(1, this.dt / 8)) : o.p - (o.p - raw) * Math.min(1, this.dt / 0.25));
    return o;
  }
  private snowSprite!: Sprite; private landSprite!: Sprite; private zones = new Graphics(); private settlements = new Graphics(); private lines = new Graphics(); private nodes = new Graphics();
  private overlay = new Container(); private plates = new Graphics(); private labels = new Container(); private el!: HTMLElement;
  private hubText: Record<string, Text> = {}; private srcText!: Text; private tsoText!: Text; private scaleText!: Text; private labelRects: Record<string, Rect[]> = {};
  private townText: Record<string, { name: Text; value: Text }> = {}; private zoneText: Record<string, Text> = {};
  private ambient!: Ambient; private roofs: Roof[] = [];
  private snap?: Snapshot; private snowiness = 0; private t = 0; private dragged = false;
  lens: Lens = 'loading'; selected?: string; onSelect: (id?: string) => void = () => {};

  async init(el: HTMLElement): Promise<void> {
    // The picture was asked for when the page started (terrainLoad.ts); the renderer starts up meanwhile.
    const t0 = performance.now(); const terrain = loadTerrain();
    await this.app.init({ resizeTo: el, antialias: true, background: 0x2c4759, resolution: Math.min(2, window.devicePixelRatio || 1), autoDensity: true });
    el.appendChild(this.app.canvas); this.el = el;
    const painted = await terrain; const { land, snow } = painted;
    const place = (sp: Sprite) => { sp.position.set(PAINT.x0, PAINT.y0); sp.width = PAINT.x1 - PAINT.x0; sp.height = PAINT.y1 - PAINT.y0; return sp; };
    // Mipmaps keep the fine texture smooth, not grainy, when the whole map is in view.
    function smoothTex(c: HTMLCanvasElement | ImageBitmap): Texture { const t = Texture.from(c); t.source.autoGenerateMipmaps = true; t.source.scaleMode = 'linear'; t.source.mipmapFilter = 'linear'; t.source.maxAnisotropy = 4; return t; }
    const landSprite = this.landSprite = place(new Sprite(smoothTex(land)));
    this.snowSprite = place(new Sprite(snow instanceof Promise ? Texture.EMPTY : smoothTex(snow))); this.snowSprite.alpha = 0;
    // A snow layer that arrives later fades in from nothing rather than popping in.
    if (snow instanceof Promise) snow.then((b) => { this.snowSprite.texture = smoothTex(b); place(this.snowSprite); this.snowiness = 0; }).catch(() => {});
    this.drawSettlements();
    // A rough picture is replaced by the full one once that is painted, a moment after the map is up.
    if (painted.detail) { const detail = painted.detail; setTimeout(() => detail().then((full) => {
      this.landSprite.texture.destroy(true); this.landSprite.texture = smoothTex(full.land); place(this.landSprite);
      const old = this.snowSprite.texture; this.snowSprite.texture = smoothTex(full.snow); place(this.snowSprite); if (old !== Texture.EMPTY) old.destroy(true);
      console.info(`terrain detail after ${(performance.now() - t0).toFixed(0)} ms`);
    }).catch((e) => console.warn('full terrain failed; keeping the rough one', e)), 300); }
    // The ambient layer sits in four places: on the ground, between the towns and the grid, over the nodes, and in screen space under the labels.
    const amb = this.ambient = new Ambient(this.roofs);
    this.world.addChild(landSprite, this.snowSprite, amb.ground, this.zones, this.settlements, amb.mid, this.lines, this.nodes, amb.top);
    this.overlay.addChild(this.plates, this.labels);
    this.app.stage.addChild(this.world, amb.screen, this.overlay);
    for (const z of ['FM3', 'FM4']) { const t = label('', 15, 0xece6d6, true); t.alpha = 0.95; this.zoneText[z] = t; this.labels.addChild(t); }
    this.srcText = label(BACKBONE.source.name.toUpperCase(), 12.5, 0xd5e2dc); this.labels.addChild(this.srcText);
    this.tsoText = label('RIKSNÄTET 400 kV', 11.5, 0xd5e2dc, true); this.labels.addChild(this.tsoText);
    for (const h of HUBS) { const t = label(h.name, 12, 0xd5e2dc, true); this.hubText[h.id] = t; this.labels.addChild(t); }
    this.scaleText = label('50 km', 11.5, 0xece6d6); this.labels.addChild(this.scaleText);
    for (const t of TOWNS) {
      const name = label(t.name.toUpperCase(), t.peakMw > 80 ? 17 : 15, 0xf6f1e3);
      const value = label('', 12.5, 0xf0c36c);
      this.townText[t.id] = { name, value }; this.labels.addChild(name, value);
    }
    this.fit(el); this.clampView(el); this.bind(el);
    window.addEventListener('resize', () => this.clampView(el));
    this.app.ticker.add((tk) => {
      const dt = tk.deltaMS / 1000; this.t += dt; this.dt = dt; this.stepTilt(el, dt); this.stepPan(el, dt); this.draw();
      this.ambient.update(this.snap, dt, { scale: this.world.scale.x, x: this.world.x, y: this.world.y, w: el.clientWidth, h: el.clientHeight, lens: this.lens });
      if (this.snap) { el.dataset.hour = String(this.snap.hourOfDay); el.dataset.ambientMs = this.ambient.frameMs.toFixed(2); el.dataset.dark = this.ambient.dark.toFixed(2); }
    });
  }
  setSnapshot(s: Snapshot): void { this.snap = s; }
  private radius(peak: number): number { return 5 + Math.sqrt(peak) * 0.95; }
  /** Small villages drawn once: streets from the centre, gabled houses along them, a church, gardens and trees. Bigger towns get more of everything. */
  private drawSettlements(): void {
    const g = this.settlements;
    const quad = (pts: number[], color: number, alpha = 1) => g.poly(pts).fill({ color, alpha });
    const shade = (c: number, f: number) => { const A = hex(c); const m = (v: number) => Math.max(0, Math.min(255, Math.round(f > 0 ? v + (255 - v) * f : v * (1 + f)))); return (m(A[0]) << 16) | (m(A[1]) << 8) | m(A[2]); };
    /** A rotated box as a flat polygon: centre, half sizes and the long-axis direction. */
    const box = (x: number, y: number, hw: number, hh: number, ux: number, uy: number) => { const vx = -uy, vy = ux; return [x - ux * hw - vx * hh, y - uy * hw - vy * hh, x + ux * hw - vx * hh, y + uy * hw - vy * hh, x + ux * hw + vx * hh, y + uy * hw + vy * hh, x - ux * hw + vx * hh, y - uy * hw + vy * hh]; };
    const trees: [number, number, number][] = [];
    for (const t of TOWNS) {
      const rnd = seeded(t.x * 31 + t.y * 17); const R = 16 + Math.sqrt(t.peakMw) * 4.2; const node = this.radius(t.peakMw);
      // Soft built-up ground: overlapping pale blobs so the edge of town is irregular.
      for (let i = 0; i < 9; i++) { const a = rnd() * Math.PI * 2, d = rnd() * R * 0.55; g.ellipse(t.x + Math.cos(a) * d, t.y + Math.sin(a) * d * 0.8, R * (0.45 + rnd() * 0.3), R * (0.35 + rnd() * 0.25)).fill({ color: 0xe4dac0, alpha: 0.07 }); }
      // Streets: three to five gently curving roads leaving the centre.
      const nStreets = 3 + Math.min(2, Math.floor(t.peakMw / 50)); const a0 = rnd() * Math.PI * 2; const streets: { ax: number; ay: number; cx: number; cy: number; bx: number; by: number }[] = [];
      for (let s = 0; s < nStreets; s++) {
        const a = a0 + (s / nStreets) * Math.PI * 2 + (rnd() - 0.5) * 0.6; const L = R * (1.15 + rnd() * 0.4); const bend = (rnd() - 0.5) * 0.7;
        const st = { ax: t.x, ay: t.y, cx: t.x + Math.cos(a + bend) * L * 0.55, cy: t.y + Math.sin(a + bend) * L * 0.55 * 0.85, bx: t.x + Math.cos(a) * L, by: t.y + Math.sin(a) * L * 0.85 };
        streets.push(st);
        g.moveTo(st.ax, st.ay).quadraticCurveTo(st.cx, st.cy, st.bx, st.by).stroke({ width: 3.4, color: 0x6b6150, alpha: 0.35, cap: 'round' });
        g.moveTo(st.ax, st.ay).quadraticCurveTo(st.cx, st.cy, st.bx, st.by).stroke({ width: 2.1, color: 0xf2ead6, alpha: 0.9, cap: 'round' });
      }
      // Houses on both sides of each street, denser near the centre, each with a lit and a shaded roof slope.
      const houses: number[][] = [];
      for (const st of streets) {
        const len = Math.hypot(st.bx - st.ax, st.by - st.ay);
        for (let u = 0.1; u < 0.98; u += (7 + rnd() * 3) / len) {
          const q = 1 - u; const x = q * q * st.ax + 2 * q * u * st.cx + u * u * st.bx, y = q * q * st.ay + 2 * q * u * st.cy + u * u * st.by;
          let tx = 2 * q * (st.cx - st.ax) + 2 * u * (st.bx - st.cx), ty = 2 * q * (st.cy - st.ay) + 2 * u * (st.by - st.cy); const tl = Math.hypot(tx, ty) || 1; tx /= tl; ty /= tl;
          for (const side of [-1, 1]) {
            if (rnd() > 1.25 - u * 0.55) continue;
            const off = 5.6 + rnd() * 1.4; const hx = x - ty * off * side, hy = y + tx * off * side;
            if (Math.hypot(hx - t.x, hy - t.y) < node + 5) continue;
            const hw = 2.7 + rnd() * 1.5, hh = 1.9 + rnd() * 0.7; houses.push([hx, hy, hw, hh, tx, ty, rnd()]);
            if (rnd() < 0.55) trees.push([hx - ty * side * (hh + 3.2) + tx * (rnd() - 0.5) * 4, hy + tx * side * (hh + 3.2) + ty * (rnd() - 0.5) * 4, 1.8 + rnd() * 1.1]);
          }
        }
      }
      for (const [hx, hy, hw, hh, ux, uy] of houses) quad(box(hx + 0.9, hy + 1.1, hw + 0.2, hh + 0.2, ux, uy), 0x1d2421, 0.3); // shadows first
      for (const [hx, hy, hw, hh, ux, uy, c] of houses) {
        const base = ROOFS[Math.floor(c * ROOFS.length)]; const vx = -uy, vy = ux;
        // The slope facing the north-west light is lighter.
        const litFirst = vx * -0.7 + vy * -0.7 < 0;
        quad([hx - ux * hw - vx * hh, hy - uy * hw - vy * hh, hx + ux * hw - vx * hh, hy + uy * hw - vy * hh, hx + ux * hw, hy + uy * hw, hx - ux * hw, hy - uy * hw], shade(base, litFirst ? -0.22 : 0.18));
        quad([hx - ux * hw, hy - uy * hw, hx + ux * hw, hy + uy * hw, hx + ux * hw + vx * hh, hy + uy * hw + vy * hh, hx - ux * hw + vx * hh, hy - uy * hw + vy * hh], shade(base, litFirst ? 0.18 : -0.22));
        g.moveTo(hx - ux * hw, hy - uy * hw).lineTo(hx + ux * hw, hy + uy * hw).stroke({ width: 0.45, color: shade(base, 0.45), alpha: 0.9 });
        g.poly(box(hx, hy, hw, hh, ux, uy)).stroke({ width: 0.4, color: 0x2a2320, alpha: 0.55 });
        this.roofs.push({ x: hx, y: hy, town: t.id });
      }
      // A white church with a red roof and a square tower, a little off the centre.
      { const a = rnd() * Math.PI * 2; const cx = t.x + Math.cos(a) * (node + 12), cy = t.y + Math.sin(a) * (node + 12) * 0.85; const ux = Math.cos(a + 1.3), uy = Math.sin(a + 1.3);
        quad(box(cx + 1.2, cy + 1.5, 6.2, 3.1, ux, uy), 0x1d2421, 0.32);
        const vx = -uy, vy = ux;
        quad([cx - ux * 5.6 - vx * 2.8, cy - uy * 5.6 - vy * 2.8, cx + ux * 5.6 - vx * 2.8, cy + uy * 5.6 - vy * 2.8, cx + ux * 5.6, cy + uy * 5.6, cx - ux * 5.6, cy - uy * 5.6], 0xc06a52);
        quad([cx - ux * 5.6, cy - uy * 5.6, cx + ux * 5.6, cy + uy * 5.6, cx + ux * 5.6 + vx * 2.8, cy + uy * 5.6 + vy * 2.8, cx - ux * 5.6 + vx * 2.8, cy - uy * 5.6 + vy * 2.8], 0x8e4436);
        const tx = cx - ux * 7.8, ty = cy - uy * 7.8; quad(box(tx + 0.8, ty + 1, 2.6, 2.6, ux, uy), 0x1d2421, 0.35);
        quad(box(tx, ty, 2.5, 2.5, ux, uy), 0xf3eee0); g.poly(box(tx, ty, 2.5, 2.5, ux, uy)).stroke({ width: 0.4, color: 0x2a2320, alpha: 0.7 });
        g.circle(tx, ty, 1.2).fill({ color: 0x4a6d68 });
        this.roofs.push({ x: cx, y: cy, town: t.id }); }
      // Gardens and copses on the outskirts.
      for (let i = 0; i < 7 + t.peakMw * 0.1; i++) { const a = rnd() * Math.PI * 2, d = R * (0.7 + rnd() * 0.6); const x = t.x + Math.cos(a) * d, y = t.y + Math.sin(a) * d * 0.85; for (let j = 0; j < 3; j++) trees.push([x + (rnd() - 0.5) * 8, y + (rnd() - 0.5) * 7, 2 + rnd() * 1.6]); }
    }
    // Round, friendly tree crowns: a soft shadow, the crown and a sunlit highlight.
    for (const [x, y, r] of trees) g.circle(x + r * 0.45, y + r * 0.55, r).fill({ color: 0x1d2a1f, alpha: 0.3 });
    for (const [x, y, r] of trees) { g.circle(x, y, r).fill({ color: 0x5f8a4a }); g.circle(x - r * 0.3, y - r * 0.32, r * 0.55).fill({ color: 0x8fb569, alpha: 0.9 }); }
  }
  /** A line with a dark casing and pylons at regular steps. */
  private powerLine(a: { x: number; y: number }, b: { x: number; y: number }, color: number, alpha: number, width: number, double: boolean): void {
    const g = this.lines; const len = Math.hypot(b.x - a.x, b.y - a.y); const ux = (b.x - a.x) / len, uy = (b.y - a.y) / len; const nx = -uy, ny = ux;
    const off = double ? width * 1.1 : 0;
    for (const o of double ? [-off, off] : [0]) {
      g.moveTo(a.x + nx * o, a.y + ny * o).lineTo(b.x + nx * o, b.y + ny * o).stroke({ width: width + 1.6, color: 0x10181a, alpha: 0.6, cap: 'round' });
      g.moveTo(a.x + nx * o, a.y + ny * o).lineTo(b.x + nx * o, b.y + ny * o).stroke({ width, color, alpha, cap: 'round' });
    }
    const step = double ? 46 : 38; const arm = off + width + 2.5;
    for (let d = step / 2; d < len - 8; d += step) {
      const x = a.x + ux * d, y = a.y + uy * d;
      // A slim pylon: a cross-arm with a small mast and a soft shadow on the ground.
      g.moveTo(x - nx * arm + 1, y - ny * arm + 1.3).lineTo(x + nx * arm + 1, y + ny * arm + 1.3).stroke({ width: 1.6, color: 0x10181a, alpha: 0.25 });
      g.moveTo(x - nx * arm, y - ny * arm).lineTo(x + nx * arm, y + ny * arm).stroke({ width: 1.3, color: 0x2a3333, alpha: 0.85, cap: 'round' });
      g.circle(x, y, double ? 1.8 : 1.4).fill({ color: 0xf1ebdc }).stroke({ width: 0.8, color: 0x2a3333 });
    }
  }

  /** Where a town sits on screen right now, in pixels from the map's top-left corner; undefined before the map is ready. */
  screenOf(id: string): { x: number; y: number } | undefined {
    const t = TOWNS.find((x) => x.id === id); if (!t || !this.el) return undefined;
    return { x: t.x * this.world.scale.x + this.world.x, y: t.y * this.world.scale.y + this.world.y };
  }
  /** How big a town's dot is on screen right now, in pixels. */
  dotRadius(id: string): number { const t = TOWNS.find((x) => x.id === id); return t ? this.radius(t.peakMw) * this.world.scale.x : 0; }
  /** Where a map point sits on screen right now; undefined before the map is ready. */
  screenAt(x: number, y: number): { x: number; y: number } | undefined { if (!this.el) return undefined; return { x: x * this.world.scale.x + this.world.x, y: y * this.world.scale.y + this.world.y }; }
  private panTo?: { x: number; y: number };
  /** Glide the view so the town sits near the middle, unless it is already comfortably on screen. */
  focus(id: string, leftPad = 0): void {
    const t = TOWNS.find((x) => x.id === id); if (!t || !this.el) return; const w = this.el.clientWidth, h = this.el.clientHeight; const free = w - leftPad;
    const sx = t.x * this.world.scale.x + this.world.x, sy = t.y * this.world.scale.y + this.world.y;
    // A town the panel would cover, but otherwise in view, is only nudged clear of it, label and all: the map keeps its place.
    if (leftPad && sx > -40 && sx < leftPad + 130 && sy > h * 0.12 && sy < h * 0.85) { this.panTo = { x: this.world.x + (leftPad + 160 - sx), y: this.world.y }; return; }
    if (sx > leftPad + Math.min(130, free * 0.2) && sx < w - 90 && sy > h * 0.12 && sy < h * 0.85) { this.panTo = undefined; return; }
    this.panTo = { x: leftPad + free / 2 - t.x * this.world.scale.x, y: h * 0.46 - t.y * this.world.scale.y };
  }
  private stepPan(el: HTMLElement, dt: number): void {
    const p = this.panTo; if (!p) return; const k = Math.min(1, dt * 7); const bx = this.world.x, by = this.world.y;
    this.world.position.set(bx + (p.x - bx) * k, by + (p.y - by) * k); this.clampView(el);
    if (Math.hypot(this.world.x - bx, this.world.y - by) < 0.3) this.panTo = undefined;
  }
  private fit(el: HTMLElement): void {
    const s = Math.max(0.5, Math.min(el.clientWidth / 1010, el.clientHeight / 965));
    this.world.scale.set(s, s * this.tiltNow); this.world.position.set(el.clientWidth / 2 - 800 * s, el.clientHeight / 2 - 528 * s * this.tiltNow);
  }
  /** Keep the painted area covering the view at every zoom and pan. */
  private clampView(el: HTMLElement): void {
    const w = el.clientWidth, h = el.clientHeight; const T = this.tiltNow; const min = Math.max(w / (PAINT.x1 - PAINT.x0), h / ((PAINT.y1 - PAINT.y0) * T));
    if (this.world.scale.x < min) this.world.scale.set(min, min * T);
    const k = this.world.scale.x, ky = k * T;
    this.world.x = Math.min(-PAINT.x0 * k, Math.max(w - PAINT.x1 * k, this.world.x));
    this.world.y = Math.min(-PAINT.y0 * ky, Math.max(h - PAINT.y1 * ky, this.world.y));
  }
  /** Eases between the straight-down and the tilted view, keeping the middle of the screen in place. */
  private stepTilt(el: HTMLElement, dt: number): void {
    const target = this.tilted ? 0.62 : 1; if (Math.abs(target - this.tiltNow) < 0.001) return;
    const h = el.clientHeight; const mid = (h / 2 - this.world.y) / this.world.scale.y;
    this.tiltNow += (target - this.tiltNow) * Math.min(1, dt * 6); if (Math.abs(target - this.tiltNow) < 0.002) this.tiltNow = target;
    this.world.scale.y = this.world.scale.x * this.tiltNow; this.world.y = h / 2 - mid * this.world.scale.y; this.clampView(el);
  }
  private bind(el: HTMLElement): void {
    let down: { x: number; y: number; wx: number; wy: number } | undefined;
    el.addEventListener('pointerdown', (e) => { this.panTo = undefined; down = { x: e.clientX, y: e.clientY, wx: this.world.x, wy: this.world.y }; this.dragged = false; });
    window.addEventListener('pointermove', (e) => { if (!down) return; const dx = e.clientX - down.x, dy = e.clientY - down.y; if (Math.hypot(dx, dy) > 4) this.dragged = true; if (this.dragged) { this.world.position.set(down.wx + dx, down.wy + dy); this.clampView(el); } });
    window.addEventListener('pointerup', (e) => {
      if (down && !this.dragged) {
        const r = el.getBoundingClientRect(); const x = (e.clientX - r.left - this.world.x) / this.world.scale.x, y = (e.clientY - r.top - this.world.y) / this.world.scale.y;
        const sx = e.clientX - r.left, sy = e.clientY - r.top;
        const hit = TOWNS.find((t) => Math.hypot(t.x - x, t.y - y) < this.radius(t.peakMw) + 10) ?? TOWNS.find((t) => (this.labelRects[t.id] ?? []).some((b) => sx >= b.x && sx <= b.x + b.w && sy >= b.y && sy <= b.y + b.h));
        this.selected = hit?.id; this.onSelect(this.selected);
      }
      down = undefined;
    });
    el.addEventListener('wheel', (e) => {
      e.preventDefault(); this.panTo = undefined; const r = el.getBoundingClientRect(); const mx = e.clientX - r.left, my = e.clientY - r.top;
      const old = this.world.scale.x; const next = Math.min(2.6, Math.max(0.35, old * (e.deltaY < 0 ? 1.12 : 1 / 1.12)));
      this.world.position.set(mx - ((mx - this.world.x) / old) * next, my - ((my - this.world.y) / old) * next); this.world.scale.set(next, next * this.tiltNow); this.clampView(el);
    }, { passive: false });
  }

  private flow(a: { x: number; y: number }, b: { x: number; y: number }, loading: number, color: number, width: number): void {
    const g = this.lines; const len = Math.hypot(b.x - a.x, b.y - a.y); const gap = 26; const speed = 8 + 46 * Math.min(1.3, loading);
    for (let d = (this.t * speed) % gap; d < len; d += gap) { const f = d / len; g.circle(a.x + (b.x - a.x) * f, a.y + (b.y - a.y) * f, width * 0.55).fill({ color, alpha: 0.95 }); }
  }

  private draw(): void {
    const s = this.snap; if (!s) return;
    const cold = Math.min(1, Math.max(0, (3 - s.temp) / 8)); this.snowiness += (cold - this.snowiness) * 0.04; this.snowSprite.alpha = this.snowiness * 0.8;
    const byId = Object.fromEntries(s.towns.map((t) => [t.id, t]));
    const z = this.zones.clear(); const g = this.lines.clear(); const n = this.nodes.clear(); const pl = this.plates.clear();
    const k = this.world.scale.x; const W = this.el.clientWidth, H = this.el.clientHeight;
    const sx = (x: number) => Math.round(this.world.x + x * k), sy = (y: number) => Math.round(this.world.y + y * k * this.tiltNow);
    /** Puts a text at a screen position (ax, ay = anchor 0..1) and returns its plate rectangle. */
    const put = (t: Text, x: number, y: number, ax: number, ay: number): Rect => { t.anchor.set(ax, ay); t.position.set(x, y); return { x: x - ax * t.width - 7, y: y - ay * t.height - 2, w: t.width + 14, h: t.height + 4 }; };
    const plate = (b: Rect, alpha = 0.82) => pl.roundRect(b.x, b.y, b.w, b.h, 4).fill({ color: 0x121b1b, alpha }).stroke({ width: 1, color: 0x3a4f4a, alpha: 0.9 });
    const lens = this.lens; const neutral = 0xd9d2bd;

    // Zone tint and border.
    if (lens !== 'loading') z.rect(PAINT.x0, PAINT.y0, PAINT.x1 - PAINT.x0, PAINT.y1 - PAINT.y0).fill({ color: 0x0c1314, alpha: 0.3 });
    if (lens === 'price') {
      z.rect(PAINT.x0, PAINT.y0, PAINT.x1 - PAINT.x0, WORLD.zoneBorderY - PAINT.y0).fill({ color: priceColor(s.price.FM3), alpha: 0.34 });
      z.rect(PAINT.x0, WORLD.zoneBorderY, PAINT.x1 - PAINT.x0, PAINT.y1 - WORLD.zoneBorderY).fill({ color: priceColor(s.price.FM4), alpha: 0.34 });
    }
    for (let x = PAINT.x0; x < PAINT.x1; x += 22) z.moveTo(x, WORLD.zoneBorderY).lineTo(x + 11, WORLD.zoneBorderY).stroke({ width: 2, color: 0x1a2526, alpha: lens === 'price' ? 0.8 : 0.3 });
    this.zoneText.FM3.text = lens === 'price' ? loc`Zone FM3 · ${Math.round(s.price.FM3 / 10) * 10} kr/MWh` : loc('Zone FM3'); this.zoneText.FM4.text = lens === 'price' ? loc`Zone FM4 · ${Math.round(s.price.FM4 / 10) * 10} kr/MWh` : loc('Zone FM4');
    const zy = Math.min(H - 40, Math.max(40, sy(WORLD.zoneBorderY)));
    plate(put(this.zoneText.FM3, 62, zy - 6, 0, 1), 0.7); plate(put(this.zoneText.FM4, 62, zy + 6, 0, 0), 0.7);

    // Transmission backbone. Loading here is indicative: flows between hubs are not simulated yet.
    const total = s.towns.reduce((a, t) => a + t.demandMw, 0);
    const fm4 = s.towns.filter((t) => TOWNS.find((x) => x.id === t.id)!.zone === 'FM4').reduce((a, t) => a + t.demandMw, 0);
    const h3 = s.towns.filter((t) => TOWNS.find((x) => x.id === t.id)!.hub === 'H3').reduce((a, t) => a + t.demandMw, 0);
    [total, fm4, h3].forEach((mw, i) => {
      const a = POS[BACKBONE.path[i]], b = POS[BACKBONE.path[i + 1]]; const r = this.smooth('b' + i, mw / BACKBONE.limitsMw[i]).m; const c = lens === 'loading' ? loadingColor(r) : neutral;
      this.powerLine(a, b, c, lens === 'loading' ? 1 : 0.75, 2.2, true);
      if (lens === 'loading') this.flow(a, b, r, 0xfff6dd, 2.4);
    });
    // Regional lines.
    for (const t of TOWNS) {
      const a = POS[t.hub], b = POS[t.id]; const r = this.smooth(t.id, byId[t.id].demandMw / byId[t.id].limitMw).m; const c = lens === 'loading' ? loadingColor(r) : neutral;
      this.powerLine(a, b, c, lens === 'loading' ? 1 : 0.75, 2, false);
      if (lens === 'loading') this.flow(a, b, r, 0xfff6dd, 2);
    }
    // The grid company's game: the rivers from the dam to the towns its stations can help. Dotted while on offer, whole once booked.
    if (s.grid) nearDam(s.grid).forEach((t, i) => {
      const a = BACKBONE.source, b = POS[t.id]; const st = hydroState(t, s); const bend = (i % 2 ? -1 : 1) * 0.12; const cx = (a.x + b.x) / 2 - (b.y - a.y) * bend, cy = (a.y + b.y) / 2 + (b.x - a.x) * bend;
      const at = (f: number) => ({ x: (1 - f) ** 2 * a.x + 2 * f * (1 - f) * cx + f * f * b.x, y: (1 - f) ** 2 * a.y + 2 * f * (1 - f) * cy + f * f * b.y });
      const steps = Math.max(8, Math.round(Math.hypot(b.x - a.x, b.y - a.y) / 13)); const whole = st === 'booked' || st === 'running'; const alpha = st === 'closed' ? 0.45 : 0.95;
      if (whole) { g.moveTo(a.x, a.y).quadraticCurveTo(cx, cy, b.x, b.y).stroke({ width: 7, color: 0x0d2530, alpha: 0.6 }); g.moveTo(a.x, a.y).quadraticCurveTo(cx, cy, b.x, b.y).stroke({ width: 3.5, color: 0x7cc4ea, alpha }); }
      else for (let j = 1; j < steps; j++) { const p = at(j / steps); g.circle(p.x, p.y, 3.6).fill({ color: 0x0d2530, alpha: alpha * 0.6 }); g.circle(p.x, p.y, 2.3).fill({ color: 0x7cc4ea, alpha }); }
      n.circle(b.x, b.y, this.radius(TOWNS.find((x) => x.id === t.id)!.peakMw) + 6).stroke({ width: 2, color: 0x7cc4ea, alpha });
    });
    // Source and hubs.
    // Hydro source: a reservoir held by a dam wall.
    const src = BACKBONE.source;
    n.moveTo(src.x - 17, src.y - 2).arc(src.x, src.y - 2, 17, Math.PI, 0).closePath().fill({ color: 0x6fa9c9 }).stroke({ width: 2, color: 0x10181a });
    for (const o of [-8, 0, 8]) n.moveTo(src.x + o - 3, src.y - 9 + Math.abs(o) * 0.3).lineTo(src.x + o + 3, src.y - 9 + Math.abs(o) * 0.3).stroke({ width: 1.2, color: 0xe6f1f5, alpha: 0.9 });
    n.poly([src.x - 19, src.y - 3, src.x + 19, src.y - 3, src.x + 14, src.y + 9, src.x - 14, src.y + 9]).fill({ color: 0xcfc8b2 }).stroke({ width: 2, color: 0x10181a });
    for (const o of [-8, 0, 8]) n.rect(src.x + o - 1.5, src.y + 1, 3, 5).fill({ color: 0x10181a });
    plate(put(this.srcText, sx(src.x) - 26 * Math.max(0.7, k), sy(src.y) - 2, 1, 0.5));
    // Substations: a fenced yard with busbars.
    for (const h of HUBS) {
      const mw = s.towns.filter((t) => TOWNS.find((x) => x.id === t.id)!.hub === h.id).reduce((a, t) => a + t.demandMw, 0);
      n.roundRect(h.x - 12, h.y - 12, 24, 24, 3).fill({ color: 0x1a2526 }).stroke({ width: 2, color: 0xe9e2cf });
      n.rect(h.x - 8, h.y - 8, 16, 16).fill({ color: lens === 'loading' ? loadingColor(this.smooth(h.id, mw / h.limitMw).m) : 0xcfc8b2 });
      for (const o of [-4, 0, 4]) n.moveTo(h.x + o, h.y - 6).lineTo(h.x + o, h.y + 6).stroke({ width: 1.6, color: 0x10181a });
      n.moveTo(h.x - 6, h.y).lineTo(h.x + 6, h.y).stroke({ width: 1.6, color: 0x10181a });
    }
    // Towns.
    const pulse = 0.5 + 0.5 * Math.sin(this.t * 5);
    for (const t of TOWNS) {
      const d = byId[t.id]; const r = this.radius(t.peakMw); const sm = this.sm[t.id] ?? { m: d.demandMw / d.limitMw, p: d.demandMw / d.limitMw }; const loading = sm.m; const active = this.smooth('a' + t.id, d.activeNow ? 1 : 0).m > 0.12; let value = '';
      if (lens === 'potential' && d.freeMw > 0) n.circle(t.x, t.y, r + 4 + Math.sqrt(d.freeMw) * 9).fill({ color: 0x25d6e8, alpha: 0.32 }).stroke({ width: 2, color: 0x25d6e8, alpha: 0.95 });
      const waits = lens === 'queue' ? s.grid?.towns.find((x) => x.id === t.id)?.queueMw ?? 0 : 0;
      if (waits > 0.05) n.circle(t.x, t.y, r + 4 + Math.sqrt(waits) * 6).fill({ color: 0xe2a94b, alpha: 0.32 }).stroke({ width: 2, color: 0xe2a94b, alpha: 0.95 });
      if (lens === 'contracts') {
        const sum = Object.values(d.mwByCompany).reduce((a, b) => a + b, 0); const R = r + 5 + Math.sqrt(sum) * 5; let a0 = -Math.PI / 2;
        for (const [id, mw] of Object.entries(d.mwByCompany)) { if (mw <= 0) continue; const a1 = a0 + (mw / sum) * Math.PI * 2; n.moveTo(t.x, t.y).arc(t.x, t.y, R, a0, a1).closePath().fill({ color: COMPANY_COLORS[id] ?? 0x999999, alpha: 0.85 }).stroke({ width: 1, color: 0x10181a }); a0 = a1; }
        value = sum > 0 ? loc`${sum.toFixed(1)} MW contracted` : '';
      }
      if (lens === 'value') { const c = valueColor(d.gridValue); n.circle(t.x, t.y, r + 4 + d.gridValue * 14).fill({ color: c, alpha: 0.38 }).stroke({ width: 2, color: c, alpha: 0.95 }); value = loc`peak ${(d.stress * 100).toFixed(0)}% · value ${valueWord(d.gridValue)}`; }
      if (active || sm.p > 1) n.circle(t.x, t.y, r + 6 + pulse * 7).stroke({ width: 2.5, color: active ? 0xe2a94b : 0xff6a4a, alpha: 0.9 - pulse * 0.6 });
      const ring = lens === 'loading' ? loadingColor(loading) : lens === 'price' ? priceColor(s.price[t.zone]) : lens === 'value' ? valueColor(d.gridValue) : 0x2b3a37;
      n.circle(t.x + 1.2, t.y + 1.8, r + 1).fill({ color: 0x10181a, alpha: 0.3 });
      n.circle(t.x, t.y, r).fill({ color: 0xf1ead8 }).stroke({ width: lens === 'loading' || lens === 'value' ? 4 : 2.5, color: ring });
      n.circle(t.x, t.y, r * 0.38).fill({ color: 0x2b3a37 });
      if (this.selected === t.id) n.circle(t.x, t.y, r + 5).stroke({ width: 2, color: 0xffffff });
      if (d.marketOpen) n.poly([t.x + r + 3, t.y - r - 9, t.x + r + 9, t.y - r - 3, t.x + r + 3, t.y - r + 3, t.x + r - 3, t.y - r - 3]).fill({ color: 0xe2a94b }).stroke({ width: 1.5, color: 0x10181a });
      // Hollow ring to the lower left: the player has sites or batteries here still in qualification or on order.
      if (s.role !== 'dso' && Object.values(d.pendingMine).some((k) => k > 0)) n.circle(t.x - r - 5, t.y + r - 1, 4).fill({ color: 0x10181a, alpha: 0.7 }).stroke({ width: 2, color: COMPANY_COLORS.player });
      if (lens === 'loading') value = loadWord(sm.p) + (this.speed > 0 ? '' : loc` · ${(d.demandMw / d.limitMw * 100).toFixed(0)}% now`);
      if (lens === 'potential') value = d.freeMw > 0 ? loc`${d.freeMw.toFixed(1)} MW unsigned` : loc('fully signed');
      if (lens === 'queue') value = waits > 0.05 ? loc`${waits.toFixed(1)} MW waiting` : loc('nobody waiting');
      if (lens === 'price') value = d.marketOpen ? loc`local market · ${d.needMw.toFixed(1)} MW wanted` : '';
      this.townText[t.id].value.text = value;
    }
    // Town labels in screen space: names first, then second lines where they do not cover a neighbour.
    const placed: Rect[] = []; const second: (() => void)[] = [];
    const nodeRects = TOWNS.map((t) => { const r = this.radius(t.peakMw) * k; return { id: t.id, x: sx(t.x) - r, y: sy(t.y) - r, w: 2 * r, h: 2 * r }; });
    for (const t of TOWNS) {
      const tx = this.townText[t.id]; const r = this.radius(t.peakMw) * k + 7; const above = GEO.labelAbove.includes(t.id); const X = sx(t.x);
      const nb = put(tx.name, X, sy(t.y) + (above ? -r : r), 0.5, above ? 1 : 0);
      const has = !!tx.value.text && k >= 0.55;
      // Above the node the second line sits closest to it, so the name moves up to make room.
      if (above && has) { nb.y -= tx.value.height + 5; tx.name.y -= tx.value.height + 5; }
      plate(nb); placed.push(nb); this.labelRects[t.id] = [nb];
      second.push(() => {
        tx.value.visible = false; if (!has) return;
        const vb = put(tx.value, X, above ? nb.y + nb.h + 3 : nb.y + nb.h + 3, 0.5, 0);
        const gauge = lens === 'loading'; if (gauge) { const w = Math.max(vb.w, 104); vb.x -= (w - vb.w) / 2; vb.w = w; vb.h += 9; }
        if (placed.some((b) => b !== nb && overlap(b, vb)) || nodeRects.some((b) => b.id !== t.id && overlap(b, vb))) return;
        tx.value.visible = true; plate(vb);
        if (gauge) {
          // Gauge from 0 to 120% of the transformer limit: bar = typical load, tick = recent peak, notch = the limit.
          const o = this.sm[t.id]; const gx = vb.x + 8, gw = vb.w - 16, gy = vb.y + vb.h - 9; const f = (v: number) => gx + gw * Math.min(1, Math.max(0, v / 1.2));
          pl.roundRect(gx, gy, gw, 5, 2.5).fill({ color: 0x2c3b38 });
          pl.roundRect(gx, gy, Math.max(3, f(o.m) - gx), 5, 2.5).fill({ color: loadingColor(o.m) });
          pl.rect(f(o.p) - 1.5, gy - 2, 3, 9).fill({ color: loadingColor(o.p) }).stroke({ width: 1, color: 0x10181a });
          pl.rect(f(1) - 0.5, gy - 2, 1, 9).fill({ color: 0xf6f1e3, alpha: 0.75 });
        } placed.push(vb); this.labelRects[t.id].push(vb);
      });
    }
    for (const f of second) f();
    // Substation names go wherever there is room beside the yard; otherwise they wait until the player zooms in.
    for (const h of HUBS) {
      const ht = this.hubText[h.id]; ht.visible = false; const d = 15 * k + 5;
      for (const [dx, dy, ax, ay] of [[1, -1, 0, 1], [-1, -1, 1, 1], [1, 1, 0, 0], [-1, 1, 1, 0], [0, -1.5, 0.5, 1], [0, 1.5, 0.5, 0]]) {
        const b = put(ht, sx(h.x) + dx * d, sy(h.y) + dy * d, ax, ay);
        if (placed.some((o) => overlap(o, b)) || nodeRects.some((o) => overlap(o, b))) continue;
        ht.visible = true; plate(b, 0.7); placed.push(b); break;
      }
    }
    // The backbone's owner, beside one of its spans, so the line from the dam does not read as Fjällkraft's.
    {
      const tt = this.tsoText; tt.visible = false;
      for (const i of [1, 2, 0]) for (const f of [0.5, 0.4, 0.6, 0.3, 0.7]) for (const [dy, ay] of [[-8, 1], [8, 0]]) {
        if (tt.visible) break; const a = POS[BACKBONE.path[i]], b = POS[BACKBONE.path[i + 1]];
        const r = put(tt, sx(a.x + (b.x - a.x) * f), sy(a.y + (b.y - a.y) * f) + dy, 0.5, ay);
        if (placed.some((o) => overlap(o, r)) || nodeRects.some((o) => overlap(o, r))) continue;
        tt.visible = true; plate(r, 0.7); placed.push(r);
      }
    }
    // Scale bar, bottom right. One map unit is a quarter of a kilometre.
    const units = k > 1.3 ? 80 : 200; this.scaleText.text = `${units / 4} km`;
    const bar = units * k; const bx = W - 18 - bar, by = H - 18;
    // It gives way to a town's label rather than being printed over it.
    const sr = { x: bx - 10, y: by - 24, w: bar + 20, h: 34 }; this.scaleText.visible = !placed.some((o) => overlap(o, sr)); if (!this.scaleText.visible) return;
    plate(sr, 0.6);
    pl.moveTo(bx, by - 5).lineTo(bx, by).lineTo(bx + bar, by).lineTo(bx + bar, by - 5).stroke({ width: 2, color: 0xece6d6 });
    put(this.scaleText, bx + bar / 2, by - 4, 0.5, 1);
  }
}
