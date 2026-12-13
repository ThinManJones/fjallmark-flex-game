// Draws the region and the grid with PixiJS. Reads snapshots; knows nothing about game rules.
import { Application, Container, Graphics, Sprite, Text, Texture } from 'pixi.js';
import { BACKBONE, HUBS, TOWNS, WORLD } from '../sim/data.ts';
import { PAINT, paintTerrain } from './terrain.ts';
import type { Snapshot } from './protocol.ts';

export type Lens = 'loading' | 'price' | 'potential' | 'contracts' | 'value';
export const COMPANY_COLORS: Record<string, number> = { player: 0xe2a94b, fjordflex: 0x7fb2c9, voltbjorn: 0xb79be0 };
const hex = (c: number) => [(c >> 16) & 255, (c >> 8) & 255, c & 255];
const lerp = (a: number, b: number, t: number) => { const A = hex(a), B = hex(b); t = Math.min(1, Math.max(0, t)); return (Math.round(A[0] + (B[0] - A[0]) * t) << 16) | (Math.round(A[1] + (B[1] - A[1]) * t) << 8) | Math.round(A[2] + (B[2] - A[2]) * t); };
export function loadingColor(r: number): number { return r < 0.6 ? lerp(0x5fa8b5, 0x9cc7a0, r / 0.6) : r < 0.85 ? lerp(0x9cc7a0, 0xe9c35c, (r - 0.6) / 0.25) : r < 1 ? lerp(0xe9c35c, 0xd6583f, (r - 0.85) / 0.15) : 0xff6a4a; }
/** Grid value 0.1 to 2: muted green when peak shaving is worth little, amber around 1, red from 1.5. */
export function valueColor(v: number): number { return v < 1 ? lerp(0x7f9a8a, 0xe9c35c, (v - 0.1) / 0.9) : lerp(0xe9c35c, 0xd6583f, (v - 1) / 0.5); }
const valueWord = (v: number) => (v < 0.4 ? 'low' : v < 0.9 ? 'medium' : v < 1.5 ? 'high' : 'very high');
export function priceColor(p: number): number { return p < 400 ? lerp(0x6fae8a, 0xe9c35c, p / 400) : lerp(0xe9c35c, 0xd6583f, (p - 400) / 900); }
const POS: Record<string, { x: number; y: number }> = Object.fromEntries([...TOWNS, ...HUBS, BACKBONE.source].map((n) => [n.id, { x: n.x, y: n.y }]));
const label = (text: string, size: number, fill: number, italic = false) => new Text({ text, style: { fontFamily: 'Georgia, "Iowan Old Style", serif', fontSize: size, fill, fontStyle: italic ? 'italic' : 'normal', letterSpacing: 1.2, stroke: { color: 0x10181a, width: 2, join: 'round' } }, resolution: 3 });

export class MapView {
  private app = new Application(); private world = new Container();
  private snowSprite!: Sprite; private zones = new Graphics(); private lines = new Graphics(); private nodes = new Graphics(); private plates = new Graphics(); private labels = new Container();
  private townText: Record<string, { name: Text; value: Text }> = {}; private zoneText: Record<string, Text> = {};
  private snap?: Snapshot; private snowiness = 0; private t = 0; private dragged = false;
  lens: Lens = 'loading'; selected?: string; onSelect: (id?: string) => void = () => {};

  async init(el: HTMLElement): Promise<void> {
    const t0 = performance.now(); const painted = paintTerrain(); console.info(`terrain painted in ${(performance.now() - t0).toFixed(0)} ms`);
    await this.app.init({ resizeTo: el, antialias: true, background: 0x2c4759, resolution: Math.min(2, window.devicePixelRatio || 1), autoDensity: true });
    el.appendChild(this.app.canvas);
    const { land, snow } = painted;
    const place = (sp: Sprite) => { sp.position.set(PAINT.x0, PAINT.y0); sp.width = PAINT.x1 - PAINT.x0; sp.height = PAINT.y1 - PAINT.y0; return sp; };
    const landSprite = place(new Sprite(Texture.from(land)));
    this.snowSprite = place(new Sprite(Texture.from(snow))); this.snowSprite.alpha = 0;
    this.world.addChild(landSprite, this.snowSprite, this.zones, this.lines, this.nodes, this.plates, this.labels);
    this.app.stage.addChild(this.world);
    for (const z of ['FM3', 'FM4']) { const t = label('', 19, 0xece6d6, true); t.alpha = 0.9; this.zoneText[z] = t; this.labels.addChild(t); }
    this.zoneText.FM3.anchor.set(1, 1); this.zoneText.FM4.anchor.set(1, 0); this.zoneText.FM3.position.set(1140, 398); this.zoneText.FM4.position.set(1140, 422);
    const src = label(BACKBONE.source.name.toUpperCase(), 12.5, 0xd5e2dc); src.anchor.set(0.5, 1); src.position.set(BACKBONE.source.x, BACKBONE.source.y - 14); this.labels.addChild(src);
    for (const t of TOWNS) {
      const name = label(t.name.toUpperCase(), t.peakMw > 80 ? 17 : 14, 0xf6f1e3); name.anchor.set(0.5, 0);
      const value = label('', 12.5, 0xf0c36c); value.anchor.set(0.5, 0);
      this.townText[t.id] = { name, value }; this.labels.addChild(name, value);
    }
    this.fit(el); this.clampView(el); this.bind(el);
    window.addEventListener('resize', () => this.clampView(el));
    this.app.ticker.add((tk) => { this.t += tk.deltaMS / 1000; this.draw(); });
  }
  setSnapshot(s: Snapshot): void { this.snap = s; }
  private radius(peak: number): number { return 5 + Math.sqrt(peak) * 0.95; }

  private fit(el: HTMLElement): void {
    const s = Math.max(0.5, Math.min(el.clientWidth / 1000, el.clientHeight / 900));
    this.world.scale.set(s); this.world.position.set(el.clientWidth / 2 - 810 * s, el.clientHeight / 2 - 520 * s);
  }
  /** Keep the painted area covering the view at every zoom and pan. */
  private clampView(el: HTMLElement): void {
    const w = el.clientWidth, h = el.clientHeight; const min = Math.max(w / (PAINT.x1 - PAINT.x0), h / (PAINT.y1 - PAINT.y0));
    if (this.world.scale.x < min) this.world.scale.set(min);
    const k = this.world.scale.x;
    this.world.x = Math.min(-PAINT.x0 * k, Math.max(w - PAINT.x1 * k, this.world.x));
    this.world.y = Math.min(-PAINT.y0 * k, Math.max(h - PAINT.y1 * k, this.world.y));
  }
  private bind(el: HTMLElement): void {
    let down: { x: number; y: number; wx: number; wy: number } | undefined;
    el.addEventListener('pointerdown', (e) => { down = { x: e.clientX, y: e.clientY, wx: this.world.x, wy: this.world.y }; this.dragged = false; });
    window.addEventListener('pointermove', (e) => { if (!down) return; const dx = e.clientX - down.x, dy = e.clientY - down.y; if (Math.hypot(dx, dy) > 4) this.dragged = true; if (this.dragged) { this.world.position.set(down.wx + dx, down.wy + dy); this.clampView(el); } });
    window.addEventListener('pointerup', (e) => {
      if (down && !this.dragged) {
        const r = el.getBoundingClientRect(); const x = (e.clientX - r.left - this.world.x) / this.world.scale.x, y = (e.clientY - r.top - this.world.y) / this.world.scale.y;
        const hit = TOWNS.find((t) => Math.hypot(t.x - x, t.y - y) < this.radius(t.peakMw) + 10);
        this.selected = hit?.id; this.onSelect(this.selected);
      }
      down = undefined;
    });
    el.addEventListener('wheel', (e) => {
      e.preventDefault(); const r = el.getBoundingClientRect(); const mx = e.clientX - r.left, my = e.clientY - r.top;
      const old = this.world.scale.x; const next = Math.min(2.6, Math.max(0.35, old * (e.deltaY < 0 ? 1.12 : 1 / 1.12)));
      this.world.position.set(mx - ((mx - this.world.x) / old) * next, my - ((my - this.world.y) / old) * next); this.world.scale.set(next); this.clampView(el);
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
    const plate = (t: Text) => { if (!t.text) return; const b = t.getBounds(); const k = this.world.scale.x; const w = b.width / k, h = b.height / k; const x = (b.x - this.world.x) / k, y = (b.y - this.world.y) / k; pl.roundRect(x - 6, y - 1, w + 12, h + 2, 4).fill({ color: 0x121b1b, alpha: 0.78 }); };
    const lens = this.lens; const neutral = 0xd9d2bd;

    // Zone tint and border.
    if (lens === 'price') {
      z.rect(PAINT.x0, PAINT.y0, PAINT.x1 - PAINT.x0, WORLD.zoneBorderY - PAINT.y0).fill({ color: priceColor(s.price.FM3), alpha: 0.2 });
      z.rect(PAINT.x0, WORLD.zoneBorderY, PAINT.x1 - PAINT.x0, PAINT.y1 - WORLD.zoneBorderY).fill({ color: priceColor(s.price.FM4), alpha: 0.2 });
    }
    for (let x = PAINT.x0; x < PAINT.x1; x += 22) z.moveTo(x, WORLD.zoneBorderY).lineTo(x + 11, WORLD.zoneBorderY).stroke({ width: 2, color: 0x1a2526, alpha: lens === 'price' ? 0.8 : 0.3 });
    this.zoneText.FM3.text = lens === 'price' ? `Zone FM3 · ${s.price.FM3.toFixed(0)} kr/MWh` : 'Zone FM3'; this.zoneText.FM4.text = lens === 'price' ? `Zone FM4 · ${s.price.FM4.toFixed(0)} kr/MWh` : 'Zone FM4';
    plate(this.zoneText.FM3); plate(this.zoneText.FM4);

    // Transmission backbone. Loading here is indicative: flows between hubs are not simulated yet.
    const total = s.towns.reduce((a, t) => a + t.demandMw, 0);
    const fm4 = s.towns.filter((t) => TOWNS.find((x) => x.id === t.id)!.zone === 'FM4').reduce((a, t) => a + t.demandMw, 0);
    const h3 = s.towns.filter((t) => TOWNS.find((x) => x.id === t.id)!.hub === 'H3').reduce((a, t) => a + t.demandMw, 0);
    [total, fm4, h3].forEach((mw, i) => {
      const a = POS[BACKBONE.path[i]], b = POS[BACKBONE.path[i + 1]]; const r = mw / BACKBONE.limitsMw[i]; const c = lens === 'loading' ? loadingColor(r) : neutral;
      g.moveTo(a.x, a.y).lineTo(b.x, b.y).stroke({ width: 9, color: 0x10181a, alpha: 0.85 });
      g.moveTo(a.x, a.y).lineTo(b.x, b.y).stroke({ width: 5, color: c, alpha: lens === 'loading' ? 1 : 0.6 });
      if (lens === 'loading') this.flow(a, b, r, 0xfff6dd, 3);
    });
    // Regional lines.
    for (const t of TOWNS) {
      const a = POS[t.hub], b = POS[t.id]; const r = byId[t.id].demandMw / byId[t.id].limitMw; const c = lens === 'loading' ? loadingColor(r) : neutral;
      g.moveTo(a.x, a.y).lineTo(b.x, b.y).stroke({ width: 6, color: 0x10181a, alpha: 0.85 });
      g.moveTo(a.x, a.y).lineTo(b.x, b.y).stroke({ width: 3, color: c, alpha: lens === 'loading' ? 1 : 0.6 });
      if (lens === 'loading') this.flow(a, b, r, 0xfff6dd, 2);
    }
    // Source and hubs.
    const src = BACKBONE.source; n.poly([src.x, src.y - 11, src.x + 10, src.y + 8, src.x - 10, src.y + 8]).fill({ color: 0x7fb2c9 }).stroke({ width: 2, color: 0x10181a });
    for (const h of HUBS) {
      const mw = s.towns.filter((t) => TOWNS.find((x) => x.id === t.id)!.hub === h.id).reduce((a, t) => a + t.demandMw, 0);
      n.rect(h.x - 7, h.y - 7, 14, 14).fill({ color: lens === 'loading' ? loadingColor(mw / h.limitMw) : 0xcfc8b2 }).stroke({ width: 2, color: 0x10181a });
    }
    // Towns.
    const pulse = 0.5 + 0.5 * Math.sin(this.t * 5);
    for (const t of TOWNS) {
      const d = byId[t.id]; const r = this.radius(t.peakMw); const loading = d.demandMw / d.limitMw; let value = '';
      if (lens === 'potential' && d.freeMw > 0) n.circle(t.x, t.y, r + 4 + Math.sqrt(d.freeMw) * 9).fill({ color: 0x8fbf7a, alpha: 0.28 }).stroke({ width: 1.5, color: 0x8fbf7a, alpha: 0.8 });
      if (lens === 'contracts') {
        const sum = Object.values(d.mwByCompany).reduce((a, b) => a + b, 0); const R = r + 5 + Math.sqrt(sum) * 5; let a0 = -Math.PI / 2;
        for (const [id, mw] of Object.entries(d.mwByCompany)) { if (mw <= 0) continue; const a1 = a0 + (mw / sum) * Math.PI * 2; n.moveTo(t.x, t.y).arc(t.x, t.y, R, a0, a1).closePath().fill({ color: COMPANY_COLORS[id] ?? 0x999999, alpha: 0.85 }).stroke({ width: 1, color: 0x10181a }); a0 = a1; }
        value = sum > 0 ? `${sum.toFixed(1)} MW contracted` : '';
      }
      if (lens === 'value') { const c = valueColor(d.gridValue); n.circle(t.x, t.y, r + 4 + d.gridValue * 14).fill({ color: c, alpha: 0.3 }).stroke({ width: 1.5, color: c, alpha: 0.85 }); value = `peak ${(d.stress * 100).toFixed(0)}% · value ${valueWord(d.gridValue)}`; }
      if (d.activeNow || loading > 1) n.circle(t.x, t.y, r + 6 + pulse * 7).stroke({ width: 2.5, color: d.activeNow ? 0xe2a94b : 0xff6a4a, alpha: 0.9 - pulse * 0.6 });
      const ring = lens === 'loading' ? loadingColor(loading) : lens === 'price' ? priceColor(s.price[t.zone]) : lens === 'value' ? valueColor(d.gridValue) : 0x2b3a37;
      n.circle(t.x, t.y, r).fill({ color: 0xf1ead8 }).stroke({ width: lens === 'loading' || lens === 'value' ? 4 : 2.5, color: ring });
      n.circle(t.x, t.y, r * 0.38).fill({ color: 0x2b3a37 });
      if (this.selected === t.id) n.circle(t.x, t.y, r + 5).stroke({ width: 2, color: 0xffffff });
      if (d.marketOpen) n.poly([t.x + r + 3, t.y - r - 9, t.x + r + 9, t.y - r - 3, t.x + r + 3, t.y - r + 3, t.x + r - 3, t.y - r - 3]).fill({ color: 0xe2a94b }).stroke({ width: 1.5, color: 0x10181a });
      // Hollow ring to the lower left: the player has sites or batteries here still in qualification or on order.
      if (Object.values(d.pendingMine).some((k) => k > 0)) n.circle(t.x - r - 5, t.y + r - 1, 4).fill({ color: 0x10181a, alpha: 0.7 }).stroke({ width: 2, color: COMPANY_COLORS.player });
      if (lens === 'loading') value = `${(loading * 100).toFixed(0)}% of ${d.limitMw.toFixed(0)} MW`;
      if (lens === 'potential') value = d.freeMw > 0 ? `${d.freeMw.toFixed(1)} MW unsigned` : 'fully signed';
      if (lens === 'price') value = d.marketOpen ? `local market · ${d.needMw.toFixed(1)} MW wanted` : '';
      const tx = this.townText[t.id]; tx.name.position.set(t.x, t.y + r + 5); tx.value.text = value; tx.value.position.set(t.x, t.y + r + 5 + tx.name.height + 1);
      plate(tx.name); plate(tx.value);
    }
  }
}
