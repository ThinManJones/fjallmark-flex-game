// The living layer of the map: weather, light, water, traffic and small signs of grid activity.
// Everything here is decoration driven by the snapshot and by real time; it never changes game state.
import { Container, Graphics, Sprite, Texture } from 'pixi.js';
import { BACKBONE, HUBS, TOWNS } from '../sim/data.ts';
import { PAINT, elevation, landValue } from './terrain.ts';
import type { Snapshot } from './protocol.ts';

export interface AmbientView { scale: number; x: number; y: number; w: number; h: number; lens: string }
export interface Roof { x: number; y: number; town: string }

const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const sstep = (a: number, b: number, x: number) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const rgb = (c: number) => [(c >> 16) & 255, (c >> 8) & 255, c & 255];
const mixColor = (a: number, b: number, t: number) => { const A = rgb(a), B = rgb(b); t = clamp(t); return (Math.round(mix(A[0], B[0], t)) << 16) | (Math.round(mix(A[1], B[1], t)) << 8) | Math.round(mix(A[2], B[2], t)); };
function seeded(seed: number): () => number { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
/** Same colour ramp as the loading lens, kept local so this file does not depend on the map view. */
const loadTint = (r: number) => (r < 0.55 ? mixColor(0x2f7fd0, 0xf2f2f2, (r - 0.2) / 0.35) : r < 0.85 ? mixColor(0xf2f2f2, 0xff9a2e, (r - 0.55) / 0.3) : mixColor(0xff9a2e, 0xff2a1a, (r - 0.85) / 0.15));
const COMPANY: Record<string, number> = { player: 0xffb020, fjordflex: 0x2fa8ff, voltbjorn: 0xd05cff };
const POS: Record<string, { x: number; y: number }> = Object.fromEntries([...TOWNS, ...HUBS, BACKBONE.source].map((n) => [n.id, { x: n.x, y: n.y }]));
const TOWN = Object.fromEntries(TOWNS.map((t) => [t.id, t]));
const nodeRadius = (peak: number) => 5 + Math.sqrt(peak) * 0.95;

function tex(w: number, h: number, draw: (c: CanvasRenderingContext2D) => void): Texture {
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h; draw(cv.getContext('2d')!); return Texture.from(cv);
}
function radial(size: number, stops: [number, number][]): Texture {
  return tex(size, size, (c) => { const g = c.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2); for (const [o, a] of stops) g.addColorStop(o, `rgba(255,255,255,${a})`); c.fillStyle = g; c.fillRect(0, 0, size, size); });
}
function cloudTex(seed: number, wisp: boolean): Texture {
  const rnd = seeded(seed); const S = 256;
  return tex(S, S, (c) => {
    for (let i = 0; i < (wisp ? 26 : 18); i++) {
      const a = rnd() * Math.PI * 2, d = rnd() ** 0.8 * S * 0.27; const x = S / 2 + Math.cos(a) * d * (wisp ? 1.35 : 1.1), y = S / 2 + Math.sin(a) * d * (wisp ? 0.45 : 0.8); const r = S * (wisp ? 0.05 + rnd() * 0.09 : 0.1 + rnd() * 0.13);
      const g = c.createRadialGradient(x, y, 0, x, y, r); g.addColorStop(0, `rgba(255,255,255,${wisp ? 0.34 : 0.6})`); g.addColorStop(0.55, 'rgba(255,255,255,0.22)'); g.addColorStop(1, 'rgba(255,255,255,0)');
      c.fillStyle = g; c.fillRect(x - r, y - r, 2 * r, 2 * r);
    }
  });
}

interface Car { sp: Sprite; lamp: Sprite; road: number; u: number; dir: number; speed: number }
interface Boat { box: Container; wake: Sprite; lamp: Sprite; x: number; y: number; tx: number; ty: number; speed: number; wait: number; ferry?: { a: [number, number]; b: [number, number]; at: 0 | 1 } }
interface Puff { sp: Sprite; x: number; y: number; vx: number; vy: number; age: number; life: number; size: number }
interface Flake { sp: Sprite; x: number; y: number; z: number; ph: number }
interface Spark { sp: Sprite; x: number; y: number; vx: number; vy: number; age: number; life: number }
interface Shadow { sp: Sprite; cloud?: Sprite; x: number; y: number; w: number; h: number; k: number }
interface TownFx { glow: Sprite; crane: Container; jib: Sprite; works: Container; lamp: Sprite; batteries: Sprite[]; flash: Sprite; wasActive: boolean; sparkDebt: number; smokeDebt: number; chimneys: [number, number][] }

export class Ambient {
  /** Under the zone wash: tints, surf, glints, roads. */ readonly ground = new Container();
  /** Over the settlements and under the power lines: traffic, smoke, shadows, night, lights. */ readonly mid = new Container();
  /** Over the nodes: activity markers and high clouds. */ readonly top = new Container();
  /** Screen space, under the labels: snow and rain. */ readonly screen = new Container();
  /** For the map view and for tests: how dark it is (0 to 1) and how much of the day cycle is shown. */
  dark = 0; cycle = 1; frameMs = 0;

  private t = 0; private lensK = 1; private lastHour = -1; private lastHourAt = 0; private rate = 0;
  private cloudiness = 0.3; private windX = 1; private windY = -0.2; private windSpeed = 0.35; private warm = 0; private precip = 0; private snowing = true; private autumnK = 0;
  private gx0 = PAINT.x0; private gy0 = PAINT.y0; private step = 4; private gw = 0; private gh = 0; private lv!: Float32Array;
  private autumn!: Sprite; private surf: Sprite[] = []; private glints: { sp: Sprite; ph: number; sp2: number }[] = [];
  private roads: { pts: [number, number][]; len: number }[] = []; private cars: Car[] = []; private boats: Boat[] = [];
  private rotors: { sp: Sprite; k: number }[] = []; private puffs: Puff[] = []; private shadows: Shadow[] = [];
  private night!: Sprite; private dusk!: Sprite; private lights: { sp: Sprite; town: string; th: number; ph: number; a: number }[] = []; private lamps: Sprite[] = [];
  private lineGlow: { sp: Sprite; ids: string[]; limit: number; town?: string }[] = []; private fx: Record<string, TownFx> = {};
  private sparks: Spark[] = []; private flakes: Flake[] = []; private birds: { box: Container; wings: Sprite[]; x: number; y: number; vx: number; vy: number; wait: number } | undefined;
  private texDot = radial(32, [[0, 1], [0.35, 0.75], [1, 0]]); private texGlow = radial(64, [[0, 1], [0.25, 0.55], [0.6, 0.14], [1, 0]]);
  private texPuff = radial(64, [[0, 0.95], [0.45, 0.6], [0.8, 0.15], [1, 0]]);
  private texStreak = tex(4, 32, (c) => { const g = c.createLinearGradient(0, 0, 0, 32); g.addColorStop(0, 'rgba(255,255,255,0)'); g.addColorStop(1, 'rgba(255,255,255,0.9)'); c.fillStyle = g; c.fillRect(1, 0, 2, 32); });

  constructor(roofs: Roof[]) {
    const t0 = performance.now();
    this.sampleLand(); this.buildGround(); this.buildTraffic(); this.buildSky(); this.buildLights(roofs); this.buildGrid(); this.buildWeather();
    console.info(`ambient layer built in ${(performance.now() - t0).toFixed(0)} ms`);
  }

  // ---- construction -------------------------------------------------------------------------------------------
  private sampleLand(): void {
    const s = this.step; this.gw = Math.ceil((PAINT.x1 - PAINT.x0) / s) + 1; this.gh = Math.ceil((PAINT.y1 - PAINT.y0) / s) + 1; this.lv = new Float32Array(this.gw * this.gh);
    for (let j = 0; j < this.gh; j++) for (let i = 0; i < this.gw; i++) this.lv[j * this.gw + i] = landValue(this.gx0 + i * s, this.gy0 + j * s);
  }
  /** Land value from the sampled grid (nearest cell). Positive on land. */
  private land(x: number, y: number): number {
    const i = clamp(Math.round((x - this.gx0) / this.step), 0, this.gw - 1), j = clamp(Math.round((y - this.gy0) / this.step), 0, this.gh - 1); return this.lv[j * this.gw + i];
  }
  private seaClear(x0: number, y0: number, x1: number, y1: number, margin: number): boolean {
    const n = Math.ceil(Math.hypot(x1 - x0, y1 - y0) / 7); for (let i = 0; i <= n; i++) if (this.land(mix(x0, x1, i / n), mix(y0, y1, i / n)) > -margin) return false; return true;
  }
  private place(sp: Sprite): Sprite { sp.position.set(PAINT.x0, PAINT.y0); sp.width = PAINT.x1 - PAINT.x0; sp.height = PAINT.y1 - PAINT.y0; return sp; }

  private buildGround(): void {
    const { gw, gh, lv } = this;
    // Autumn colour on the lowland woods and fields, in patches.
    const rnd = seeded(77); const aw = Math.ceil(gw / 2), ah = Math.ceil(gh / 2);
    const coarse = 26; const cw = Math.ceil(aw / coarse) + 2, ch = Math.ceil(ah / coarse) + 2; const lattice = Float32Array.from({ length: cw * ch }, () => rnd());
    const patch = (i: number, j: number) => { const fx = i / coarse, fy = j / coarse; const x = Math.floor(fx), y = Math.floor(fy); const u = fx - x, v = fy - y; const su = u * u * (3 - 2 * u), sv = v * v * (3 - 2 * v); const at = (a: number, b: number) => lattice[b * cw + a]; return mix(mix(at(x, y), at(x + 1, y), su), mix(at(x, y + 1), at(x + 1, y + 1), su), sv); };
    this.autumn = this.place(new Sprite(tex(aw, ah, (c) => {
      const img = c.createImageData(aw, ah); const d = img.data;
      for (let j = 0; j < ah; j++) for (let i = 0; i < aw; i++) {
        const v = lv[Math.min(gh - 1, j * 2) * gw + Math.min(gw - 1, i * 2)]; if (v < 6) continue;
        const e = elevation(this.gx0 + i * 2 * this.step, this.gy0 + j * 2 * this.step); const p = patch(i, j);
        const a = sstep(6, 30, v) * (1 - sstep(0.26, 0.42, e)) * (0.35 + 0.65 * sstep(0.3, 0.7, p)); const o = (j * aw + i) * 4;
        d[o] = 214 + 30 * (p - 0.5); d[o + 1] = 128 + 60 * (p - 0.5); d[o + 2] = 38; d[o + 3] = 255 * a;
      }
      c.putImageData(img, 0, 0);
    })));
    this.autumn.alpha = 0; this.ground.addChild(this.autumn);
    // Surf: two bands of foam along the shore that take turns, so the swell seems to run in.
    for (const [near, far] of [[-1, -8], [-6, -16]]) {
      const sp = this.place(new Sprite(tex(gw, gh, (c) => {
        const img = c.createImageData(gw, gh); const d = img.data; const mid = (near + far) / 2, half = (near - far) / 2;
        for (let k = 0; k < gw * gh; k++) { const a = 1 - Math.abs(lv[k] - mid) / half; if (a <= 0) continue; const o = k * 4; d[o] = 240; d[o + 1] = 248; d[o + 2] = 250; d[o + 3] = 255 * a * a * (3 - 2 * a); }
        c.putImageData(img, 0, 0);
      })));
      sp.alpha = 0; this.surf.push(sp); this.ground.addChild(sp);
    }
    // Glints on open water.
    const glint = tex(48, 12, (c) => { c.translate(24, 6); c.scale(1, 0.25); const g = c.createRadialGradient(0, 0, 0, 0, 0, 24); g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.4, 'rgba(255,255,255,0.5)'); g.addColorStop(1, 'rgba(255,255,255,0)'); c.fillStyle = g; c.fillRect(-24, -24, 48, 48); });
    const r2 = seeded(5);
    for (let n = 0, guard = 0; n < 190 && guard < 6000; guard++) {
      const x = -120 + r2() * 1840, y = -80 + r2() * 1180; if (this.land(x, y) > -7) continue;
      const sp = new Sprite(glint); sp.anchor.set(0.5); sp.position.set(x, y); sp.width = 8 + r2() * 11; sp.height = 1.7 + r2() * 1; sp.alpha = 0; sp.blendMode = 'add';
      this.glints.push({ sp, ph: r2() * 20, sp2: 0.35 + r2() * 0.5 }); this.ground.addChild(sp); n++;
    }
    // Country roads between neighbouring towns, drawn once. Routes that would cross water are dropped.
    const g = new Graphics(); const r3 = seeded(12);
    for (const [a, b] of [['T04', 'T05'], ['T04', 'T06'], ['T06', 'T07'], ['T07', 'T01'], ['T01', 'T02'], ['T01', 'T03'], ['T06', 'T08'], ['T08', 'T09'], ['T07', 'T09'], ['T04', 'T02'], ['T07', 'T03']]) {
      const A = POS[a], B = POS[b]; const len = Math.hypot(B.x - A.x, B.y - A.y); const nx = -(B.y - A.y) / len, ny = (B.x - A.x) / len;
      for (const bend of [0.14, -0.14, 0.05, 0.26, -0.26]) {
        const amp = len * bend * (0.7 + 0.6 * r3()); const ph = r3() * 6; const pts: [number, number][] = []; const N = Math.max(12, Math.round(len / 14));
        for (let i = 0; i <= N; i++) { const u = i / N; const o = amp * Math.sin(Math.PI * u) + 7 * Math.sin(u * 9 + ph) * Math.sin(Math.PI * u); pts.push([mix(A.x, B.x, u) + nx * o, mix(A.y, B.y, u) + ny * o]); }
        if (pts.some((p) => this.land(p[0], p[1]) < 5)) continue;
        let L = 0; for (let i = 1; i < pts.length; i++) L += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
        this.roads.push({ pts, len: L });
        for (const [w, c, al] of [[2.6, 0x2a2a22, 0.28], [1.3, 0xe6dcc2, 0.62]] as const) { g.moveTo(pts[0][0], pts[0][1]); for (const p of pts.slice(1)) g.lineTo(p[0], p[1]); g.stroke({ width: w, color: c, alpha: al, join: 'round', cap: 'round' }); }
        break;
      }
    }
    this.ground.addChild(g);
  }

  private buildTraffic(): void {
    const rnd = seeded(404);
    // Wind turbines on a ridge in the east and in the shallows south-west of Skärö.
    const towers = new Graphics(); const boatLayer = new Container(); const carLayer = new Container(); const rotorLayer = new Container(); const smokeLayer = new Container();
    const rotor = tex(128, 128, (c) => { c.translate(64, 64); for (let i = 0; i < 3; i++) { c.rotate((Math.PI * 2) / 3); c.beginPath(); c.moveTo(-3, 0); c.quadraticCurveTo(-9, -26, -1.5, -60); c.lineTo(1.5, -60); c.quadraticCurveTo(6, -24, 3, 0); c.closePath(); c.fillStyle = '#f4f3ea'; c.fill(); c.lineWidth = 3; c.strokeStyle = 'rgba(22,30,32,0.85)'; c.stroke(); } c.beginPath(); c.arc(0, 0, 7, 0, 7); c.fillStyle = '#f4f3ea'; c.fill(); c.stroke(); });
    const sites: [number, number, boolean][] = [[1262, 512, false], [1296, 494, false], [1330, 512, false], [1300, 548, false], [1352, 478, false], [560, 925, true], [600, 948, true], [640, 928, true], [585, 985, true], [630, 975, true]];
    // The wind farm on land feeds the grid: collector cables to a small yard, then a wood-pole line down to Solnäs.
    const yard = { x: 1290, y: 572 }, feedTo = { x: 1190, y: 715 };
    const wire = (x0: number, y0: number, x1: number, y1: number, w: number) => { towers.moveTo(x0, y0).lineTo(x1, y1).stroke({ width: w + 1.6, color: 0x10181a, alpha: 0.7 }); towers.moveTo(x0, y0).lineTo(x1, y1).stroke({ width: w, color: 0xd9d2bd, alpha: 0.95 }); };
    for (const [x, y, sea] of sites) if (!sea && this.land(x, y) >= 14) wire(x, y, yard.x, yard.y, 0.9);
    { const via = { x: 1262, y: 640 }; const pts = [yard, via, feedTo];
      for (let i = 0; i < 2; i++) { const p = pts[i], q = pts[i + 1]; wire(p.x, p.y, q.x, q.y, 1.4); const len = Math.hypot(q.x - p.x, q.y - p.y), ux = (q.x - p.x) / len, uy = (q.y - p.y) / len;
        for (let d = 14; d < len - 10; d += 24) { const x = p.x + ux * d, y = p.y + uy * d; towers.moveTo(x + uy * 3.2, y - ux * 3.2).lineTo(x - uy * 3.2, y + ux * 3.2).stroke({ width: 1.4, color: 0x10181a, alpha: 0.9 }); } }
      towers.roundRect(yard.x - 6, yard.y - 5, 12, 10, 2).fill({ color: 0x1a2526 }).stroke({ width: 1.2, color: 0xe9e2cf }); towers.rect(yard.x - 3.5, yard.y - 2.5, 7, 5).fill({ color: 0xcfc8b2 }); }
    for (const [x, y, sea] of sites) {
      const v = this.land(x, y); if (sea ? v > -14 : v < 14) continue;
      const H = 15; towers.ellipse(x + 5, y + 1.5, 7, 1.6).fill({ color: 0x10181a, alpha: 0.28 });
      if (sea) towers.ellipse(x, y, 3.4, 1.5).fill({ color: 0xe8c24a }).stroke({ width: 0.7, color: 0x10181a });
      towers.moveTo(x, y).lineTo(x, y - H).stroke({ width: 3, color: 0x10181a, alpha: 0.85 }); towers.moveTo(x, y).lineTo(x, y - H).stroke({ width: 1.5, color: 0xf1efe4 });
      const sp = new Sprite(rotor); sp.anchor.set(0.5); sp.position.set(x, y - H); sp.width = sp.height = 22; sp.rotation = rnd() * 6; this.rotors.push({ sp, k: 0.85 + rnd() * 0.3 }); rotorLayer.addChild(sp);
    }
    // Cars and lorries.
    const car = tex(24, 12, (c) => { c.fillStyle = '#fff'; c.strokeStyle = 'rgba(16,24,26,0.9)'; c.lineWidth = 2; c.beginPath(); c.roundRect(1.5, 1.5, 21, 9, 3); c.fill(); c.stroke(); c.fillStyle = 'rgba(16,24,26,0.55)'; c.fillRect(13, 3, 4, 6); });
    const tints = [0xf3efe2, 0xd9503c, 0xf0c04a, 0x9fc4d8, 0xe9e2cf, 0x7e8c8a];
    if (this.roads.length) for (let i = 0; i < 20; i++) {
      const sp = new Sprite(car); sp.anchor.set(0.5); const lorry = rnd() < 0.3; sp.width = lorry ? 6.4 : 4.6; sp.height = lorry ? 2.8 : 2.4; sp.tint = tints[Math.floor(rnd() * tints.length)];
      const lamp = new Sprite(this.texGlow); lamp.anchor.set(0.5); lamp.width = lamp.height = 9; lamp.tint = 0xfff0c0; lamp.blendMode = 'add'; lamp.alpha = 0;
      this.cars.push({ sp, lamp, road: Math.floor(rnd() * this.roads.length), u: rnd(), dir: rnd() < 0.5 ? 1 : -1, speed: 9 + rnd() * 7 }); carLayer.addChild(sp);
    }
    // Boats: a ferry to Skärö and a few fishing boats.
    const hull = tex(64, 28, (c) => { c.fillStyle = '#f5f1e4'; c.strokeStyle = 'rgba(16,24,26,0.95)'; c.lineWidth = 3; c.beginPath(); c.moveTo(4, 5); c.lineTo(42, 4); c.quadraticCurveTo(58, 8, 61, 14); c.quadraticCurveTo(58, 20, 42, 24); c.lineTo(4, 23); c.closePath(); c.fill(); c.stroke(); c.fillStyle = '#b8523f'; c.fillRect(14, 9, 18, 10); c.strokeRect(14, 9, 18, 10); });
    const wake = tex(64, 32, (c) => { const g = c.createLinearGradient(64, 0, 0, 0); g.addColorStop(0, 'rgba(255,255,255,0.85)'); g.addColorStop(1, 'rgba(255,255,255,0)'); c.fillStyle = g; c.beginPath(); c.moveTo(64, 16); c.lineTo(0, 1); c.lineTo(14, 16); c.lineTo(0, 31); c.closePath(); c.fill(); });
    const makeBoat = (len: number): Boat => {
      const box = new Container(); const w = new Sprite(wake); w.anchor.set(1, 0.5); w.width = len * 2.4; w.height = len * 0.95; w.position.set(-len * 0.3, 0); w.alpha = 0.5;
      const h = new Sprite(hull); h.anchor.set(0.5); h.width = len; h.height = len * 0.42; box.addChild(w, h); boatLayer.addChild(box);
      const lamp = new Sprite(this.texGlow); lamp.anchor.set(0.5); lamp.width = lamp.height = len * 1.5; lamp.tint = 0xffe2a0; lamp.blendMode = 'add'; lamp.alpha = 0;
      return { box, wake: w, lamp, x: 0, y: 0, tx: 0, ty: 0, speed: 7, wait: 0 };
    };
    // Ferry berths: walk from the island towards Björkhamn until the water starts, then until it ends.
    { const A = POS.T10, B = POS.T08; const L = Math.hypot(B.x - A.x, B.y - A.y); const ux = (B.x - A.x) / L, uy = (B.y - A.y) / L; let d = 0; while (d < L && this.land(A.x + ux * d, A.y + uy * d) > -5) d += 2; const d0 = d; while (d < L && this.land(A.x + ux * d, A.y + uy * d) <= -5) d += 2;
      if (d - d0 > 20 && d < L) { const f = makeBoat(12); f.ferry = { a: [A.x + ux * (d0 + 2), A.y + uy * (d0 + 2)], b: [A.x + ux * (d - 3), A.y + uy * (d - 3)], at: 0 }; [f.x, f.y] = f.ferry.a; [f.tx, f.ty] = f.ferry.b; f.speed = 9; this.boats.push(f); } }
    for (let i = 0; i < 6; i++) { const b = makeBoat(7 + rnd() * 3); b.speed = 4.5 + rnd() * 4; for (let k = 0; k < 200; k++) { const x = 150 + rnd() * 1300, y = 60 + rnd() * 980; if (this.land(x, y) < -20) { b.x = b.tx = x; b.y = b.ty = y; break; } } if (b.x || b.y) this.boats.push(b); else b.box.destroy(); }
    // Chimneys of the industrial towns, and a pool of smoke puffs.
    const stacks = new Graphics();
    for (const t of TOWNS) {
      const n = t.sites.industry >= 2 ? 2 : t.sites.industry === 1 && t.peakMw > 60 ? 1 : 0; const R = 16 + Math.sqrt(t.peakMw) * 4.2; const chimneys: [number, number][] = []; const r = seeded(t.x + t.y * 3);
      for (let i = 0; i < n; i++) { const a = 2.4 + r() * 1.6 + i * 0.5; const x = t.x + Math.cos(a) * R * 0.95, y = t.y + Math.sin(a) * R * 0.7; chimneys.push([x, y - 7]);
        stacks.rect(x - 3.5, y - 1, 7, 4).fill({ color: 0x7c6a5c }).stroke({ width: 0.7, color: 0x10181a }); stacks.rect(x - 1.1, y - 7, 2.2, 7).fill({ color: 0xd8d0bd }).stroke({ width: 0.7, color: 0x10181a }); stacks.rect(x - 1.1, y - 7, 2.2, 1.6).fill({ color: 0xb8443a }); }
      this.fx[t.id] = { chimneys } as TownFx;
    }
    for (let i = 0; i < 90; i++) { const sp = new Sprite(this.texPuff); sp.anchor.set(0.5); sp.visible = false; smokeLayer.addChild(sp); this.puffs.push({ sp, x: 0, y: 0, vx: 0, vy: 0, age: 1, life: 1, size: 1 }); }
    this.mid.addChild(boatLayer, carLayer, towers, rotorLayer, stacks, smokeLayer);
  }

  private buildSky(): void {
    const soft = [cloudTex(1, false), cloudTex(2, false), cloudTex(3, false)]; const wisp = [cloudTex(8, true), cloudTex(9, true)]; const rnd = seeded(91);
    const shadowLayer = new Container(); const cloudLayer = new Container();
    for (let i = 0; i < 9; i++) {
      const w = 420 + rnd() * 460, h = w * (0.55 + rnd() * 0.3); const sp = new Sprite(soft[i % 3]); sp.anchor.set(0.5); sp.width = w; sp.height = h; sp.tint = 0x1a2a46; sp.rotation = (rnd() - 0.5) * 0.8;
      const s: Shadow = { sp, x: PAINT.x0 + rnd() * (PAINT.x1 - PAINT.x0), y: PAINT.y0 + rnd() * (PAINT.y1 - PAINT.y0), w, h, k: 0.8 + rnd() * 0.4 }; shadowLayer.addChild(sp);
      if (i % 3 === 0) { const c = new Sprite(wisp[i % 2]); c.anchor.set(0.5); c.width = w * 1.15; c.height = h * 0.9; c.rotation = sp.rotation; s.cloud = c; cloudLayer.addChild(c); }
      this.shadows.push(s);
    }
    // Night and golden hour multiply the land with a colour instead of veiling it, so it keeps its contrast and never turns grey.
    this.night = this.place(new Sprite(Texture.WHITE)); this.night.tint = 0xffffff; this.night.alpha = 0; this.night.blendMode = 'multiply';
    this.dusk = this.place(new Sprite(Texture.WHITE)); this.dusk.tint = 0xffa24e; this.dusk.alpha = 0; this.dusk.blendMode = 'add';
    this.mid.addChild(shadowLayer, this.night, this.dusk); this.top.addChild(cloudLayer);
    // A small flock that crosses the map now and then.
    const bird = tex(24, 12, (c) => { c.strokeStyle = 'rgba(20,26,28,0.95)'; c.lineWidth = 2.2; c.lineCap = 'round'; c.beginPath(); c.moveTo(2, 9); c.quadraticCurveTo(8, 1, 12, 7); c.quadraticCurveTo(16, 1, 22, 9); c.stroke(); });
    const box = new Container(); const wings: Sprite[] = [];
    for (let i = 0; i < 7; i++) { const sp = new Sprite(bird); sp.anchor.set(0.5); sp.width = 6.5; sp.height = 3.2; const row = Math.ceil(i / 2), side = i % 2 ? 1 : -1; sp.position.set(-row * 7 + (rnd() - 0.5) * 3, side * row * 5 + (rnd() - 0.5) * 3); wings.push(sp); box.addChild(sp); }
    box.visible = false; this.top.addChild(box); this.birds = { box, wings, x: 0, y: 0, vx: 0, vy: 0, wait: 6 };
  }

  private buildLights(roofs: Roof[]): void {
    const glowLayer = new Container(); const lightLayer = new Container(); const rnd = seeded(2024);
    for (const t of TOWNS) {
      const R = 16 + Math.sqrt(t.peakMw) * 4.2; const glow = new Sprite(this.texGlow); glow.anchor.set(0.5); glow.position.set(t.x, t.y); glow.width = R * 4.6; glow.height = R * 3.8; glow.tint = 0xffa850; glow.blendMode = 'add'; glow.alpha = 0;
      this.fx[t.id].glow = glow; glowLayer.addChild(glow);
    }
    roofs.forEach((r, i) => {
      if (i % 5 === 4) return;
      const sp = new Sprite(this.texDot); sp.anchor.set(0.5); sp.position.set(r.x, r.y); sp.width = sp.height = 4.2 + rnd() * 2.6; sp.tint = [0xffd27a, 0xffc35e, 0xffe3a6, 0xffb84d][Math.floor(rnd() * 4)]; sp.blendMode = 'add'; sp.alpha = 0;
      this.lights.push({ sp, town: r.town, th: rnd(), ph: rnd() * 30, a: 0 }); lightLayer.addChild(sp);
    });
    const lamp = (x: number, y: number, size: number, tint: number) => { const sp = new Sprite(this.texGlow); sp.anchor.set(0.5); sp.position.set(x, y); sp.width = sp.height = size; sp.tint = tint; sp.blendMode = 'add'; sp.alpha = 0; this.lamps.push(sp); lightLayer.addChild(sp); };
    for (const h of HUBS) { lamp(h.x, h.y, 70, 0x9fc8ff); for (const [dx, dy] of [[-13, -13], [13, -13], [-13, 13], [13, 13]]) lamp(h.x + dx, h.y + dy, 11, 0xdff0ff); }
    const s = BACKBONE.source; lamp(s.x, s.y + 2, 90, 0xffc070); for (const o of [-15, -7.5, 0, 7.5, 15]) lamp(s.x + o, s.y + 10, 9, 0xffe6b0);
    for (const c of this.cars) lightLayer.addChild(c.lamp); for (const b of this.boats) lightLayer.addChild(b.lamp);
    for (const r of this.rotors) lamp(r.sp.x, r.sp.y, 7, 0xff5040);
    this.mid.addChild(glowLayer, lightLayer);
  }

  private buildGrid(): void {
    // A soft halo under each line, coloured and brightened by its loading.
    const strip = tex(8, 32, (c) => { const g = c.createLinearGradient(0, 0, 0, 32); g.addColorStop(0, 'rgba(255,255,255,0)'); g.addColorStop(0.5, 'rgba(255,255,255,1)'); g.addColorStop(1, 'rgba(255,255,255,0)'); c.fillStyle = g; c.fillRect(0, 0, 8, 32); });
    const glowLayer = new Container();
    const add = (a: string, b: string, limit: number, ids: string[], town?: string) => { const A = POS[a], B = POS[b]; const sp = new Sprite(strip); sp.anchor.set(0, 0.5); sp.position.set(A.x, A.y); sp.rotation = Math.atan2(B.y - A.y, B.x - A.x); sp.width = Math.hypot(B.x - A.x, B.y - A.y); sp.height = town ? 20 : 30; sp.blendMode = 'add'; sp.alpha = 0; glowLayer.addChild(sp); this.lineGlow.push({ sp, ids, limit, town }); };
    const all = TOWNS.map((t) => t.id), fm4 = TOWNS.filter((t) => t.zone === 'FM4').map((t) => t.id), h3 = TOWNS.filter((t) => t.hub === 'H3').map((t) => t.id);
    [all, fm4, h3].forEach((ids, i) => add(BACKBONE.path[i], BACKBONE.path[i + 1], BACKBONE.limitsMw[i], ids));
    for (const t of TOWNS) add(t.hub, t.id, 0, [t.id], t.id);
    this.mid.addChild(glowLayer);
    // Markers beside each town: crane (the player is building), batteries by owner, and transformer works.
    const mast = tex(48, 80, (c) => { c.strokeStyle = 'rgba(16,24,26,0.95)'; c.lineWidth = 7; c.beginPath(); c.moveTo(24, 78); c.lineTo(24, 8); c.stroke(); c.strokeStyle = '#f2b52e'; c.lineWidth = 3.5; c.beginPath(); c.moveTo(24, 78); c.lineTo(24, 8); c.stroke(); c.fillStyle = '#3a3f3c'; c.fillRect(12, 72, 24, 7); });
    const jibT = tex(96, 28, (c) => { c.lineCap = 'round'; for (const [col, w] of [['rgba(16,24,26,0.95)', 7], ['#f2b52e', 3.5]] as const) { c.strokeStyle = col; c.lineWidth = w; c.beginPath(); c.moveTo(22, 7); c.lineTo(92, 7); c.stroke(); } c.strokeStyle = 'rgba(16,24,26,0.95)'; c.lineWidth = 1.6; c.beginPath(); c.moveTo(76, 8); c.lineTo(76, 24); c.stroke(); c.fillStyle = '#d9d2bd'; c.fillRect(72, 20, 8, 6); c.strokeRect(72, 20, 8, 6); c.fillStyle = '#3a3f3c'; c.fillRect(18, 3, 12, 9); });
    const battery = tex(40, 56, (c) => { c.fillStyle = 'rgba(16,24,26,0.95)'; c.beginPath(); c.roundRect(13, 1, 14, 8, 2); c.fill(); c.beginPath(); c.roundRect(3, 6, 34, 48, 6); c.fill(); c.fillStyle = '#fff'; c.beginPath(); c.roundRect(7, 10, 26, 40, 3); c.fill(); c.fillStyle = 'rgba(16,24,26,0.9)'; c.beginPath(); c.moveTo(23, 14); c.lineTo(13, 32); c.lineTo(19.5, 32); c.lineTo(17, 46); c.lineTo(27, 27); c.lineTo(20.5, 27); c.closePath(); c.fill(); });
    const works = tex(64, 56, (c) => { c.lineJoin = 'round'; c.beginPath(); c.moveTo(32, 5); c.lineTo(60, 51); c.lineTo(4, 51); c.closePath(); c.fillStyle = '#f2b52e'; c.fill(); c.lineWidth = 5; c.strokeStyle = 'rgba(16,24,26,0.95)'; c.stroke(); c.fillStyle = 'rgba(16,24,26,0.95)'; c.fillRect(22, 30, 20, 13); c.fillRect(25, 24, 3, 7); c.fillRect(30.5, 24, 3, 7); c.fillRect(36, 24, 3, 7); });
    const markers = new Container(); const sparkLayer = new Container();
    for (const t of TOWNS) {
      const f = this.fx[t.id]; const r = nodeRadius(t.peakMw);
      f.crane = new Container(); f.crane.position.set(t.x - r - 13, t.y + 4); const m = new Sprite(mast); m.anchor.set(0.5, 1); m.width = 10.8; m.height = 18; f.jib = new Sprite(jibT); f.jib.anchor.set(24 / 96, 7 / 28); f.jib.width = 19; f.jib.height = 5.6; f.jib.position.set(0, -16.5); f.crane.addChild(m, f.jib); f.crane.visible = false;
      f.works = new Container(); f.works.position.set(t.x - r - 9, t.y - r - 6); const w = new Sprite(works); w.anchor.set(0.5); w.width = 13; w.height = 11.4; f.lamp = new Sprite(this.texGlow); f.lamp.anchor.set(0.5); f.lamp.width = f.lamp.height = 26; f.lamp.tint = 0xffb020; f.lamp.blendMode = 'add'; f.works.addChild(f.lamp, w); f.works.visible = false;
      f.batteries = [0, 1, 2].map(() => { const b = new Sprite(battery); b.anchor.set(0.5); b.width = 7; b.height = 9.8; b.visible = false; markers.addChild(b); return b; });
      f.flash = new Sprite(this.texGlow); f.flash.anchor.set(0.5); f.flash.position.set(t.x, t.y); f.flash.tint = 0xffc45a; f.flash.blendMode = 'add'; f.flash.alpha = 0; sparkLayer.addChild(f.flash);
      f.wasActive = false; f.sparkDebt = 0; f.smokeDebt = 0; markers.addChild(f.crane, f.works);
    }
    for (let i = 0; i < 70; i++) { const sp = new Sprite(this.texDot); sp.anchor.set(0.5); sp.blendMode = 'add'; sp.tint = 0xffd070; sp.visible = false; sparkLayer.addChild(sp); this.sparks.push({ sp, x: 0, y: 0, vx: 0, vy: 0, age: 1, life: 1 }); }
    this.top.addChildAt(sparkLayer, 0); this.top.addChildAt(markers, 1);
  }

  private buildWeather(): void {
    const rnd = seeded(31);
    for (let i = 0; i < 320; i++) { const sp = new Sprite(this.texDot); sp.anchor.set(0.5); sp.visible = false; this.screen.addChild(sp); this.flakes.push({ sp, x: rnd(), y: rnd(), z: 0.45 + rnd() * 0.55, ph: rnd() * 30 }); }
  }

  // ---- per frame ----------------------------------------------------------------------------------------------
  update(snap: Snapshot | undefined, dt: number, view: AmbientView): void {
    if (!snap) return;
    const f0 = performance.now(); dt = Math.min(dt, 0.1); this.t += dt; const t = this.t; const ease = (tau: number) => 1 - Math.exp(-dt / tau);
    const plain = view.lens === 'loading'; this.lensK += ((plain ? 1 : 0) - this.lensK) * ease(0.25); const L = this.lensK; const deco = 0.3 + 0.7 * L;

    // How fast the calendar runs, in game hours per real second. The day cycle is only shown when it is slow enough to follow.
    const now = performance.now();
    if (this.lastHour < 0) { this.lastHour = snap.hour; this.lastHourAt = now; }
    else if (snap.hour !== this.lastHour) { const inst = Math.abs(snap.hour - this.lastHour) / Math.max(0.016, (now - this.lastHourAt) / 1000); this.rate += (inst - this.rate) * 0.35; this.lastHour = snap.hour; this.lastHourAt = now; }
    else if (now - this.lastHourAt > 500) this.rate *= 1 - ease(0.3);
    const cycleTarget = 1 - sstep(30, 130, this.rate); this.cycle += (cycleTarget - this.cycle) * ease(0.5);

    // Sun: day length follows the season (about 5.5 h at midwinter, 18.5 h at midsummer).
    const season = Math.cos(((snap.month + (snap.day - 1) / 30 - 5.7) / 12) * Math.PI * 2); const winter = clamp(0.5 - 0.5 * season);
    const dayLen = 12 + 6.5 * season; const sun = Math.cos(clamp(((snap.hourOfDay - 12) / dayLen) * Math.PI, -Math.PI, Math.PI));
    const darkNow = sstep(0.14, -0.3, sun) * mix(0.5, 1, winter); const glowNow = Math.exp(-(((sun - 0.04) / 0.2) ** 2));
    // At speed the cycle is replaced by a steady seasonal mood: a touch of blue dusk in midwinter, clear in summer.
    const darkTarget = mix(0.12 * winter, darkNow, this.cycle); this.dark += (darkTarget - this.dark) * ease(0.22); this.warm += (glowNow * this.cycle - this.warm) * ease(0.22);
    const dark = this.dark;
    // Moonlit blue that deepens with the dark (at most about 45% brightness), warmed towards amber at sunrise and sunset; a crisp cool cast on winter days.
    const nk = dark * (0.3 + 0.7 * L); const golden = this.warm * L * (1 - dark * 0.5);
    let shade = mixColor(0xffffff, 0x8796c4, sstep(0, 0.35, nk)); shade = mixColor(shade, 0x56649a, sstep(0.35, 1, nk));
    shade = mixColor(shade, 0xffc68a, golden * 0.55); shade = mixColor(shade, 0xeef3ff, winter * (1 - nk) * 0.6);
    this.night.tint = shade; this.night.alpha = 1; this.dusk.alpha = golden * 0.07; this.night.visible = shade !== 0xffffff; this.dusk.visible = this.dusk.alpha > 0.004;

    // Weather follows the wind: a windy day is a grey one.
    const cloudTarget = clamp(0.1 + 1.05 * snap.wind); this.cloudiness += (cloudTarget - this.cloudiness) * ease(1.4); const cloud = this.cloudiness;
    this.windSpeed += (snap.wind - this.windSpeed) * ease(1.2);
    const dirTarget = -0.3 + 0.55 * Math.sin(snap.hour / 310) + 0.3 * Math.sin(snap.hour / 97 + 1); const cur = Math.atan2(this.windY, this.windX); const dir = cur + (dirTarget - cur) * ease(2.5); this.windX = Math.cos(dir); this.windY = Math.sin(dir);
    const drift = 7 + 42 * this.windSpeed; const wx = this.windX * drift, wy = this.windY * drift;

    // Ground: autumn colour, surf, glints.
    const doy = snap.month + (snap.day - 1) / 30; const autumnTarget = sstep(7.9, 8.5, doy) * (1 - sstep(9.8, 10.4, doy)) * (snap.temp > -2 ? 1 : 0.3); this.autumnK += (autumnTarget - this.autumnK) * ease(0.8); this.autumn.alpha = this.autumnK * 0.44; this.autumn.visible = this.autumnK > 0.01;
    const frozen = sstep(-3, -9, snap.temp); const swell = 0.5 + 0.5 * Math.sin(t * 0.9);
    this.surf[0].alpha = deco * (0.16 + 0.34 * swell) * (0.6 + 0.6 * this.windSpeed) * (1 - 0.5 * frozen); this.surf[1].alpha = deco * (0.05 + 0.2 * (1 - swell)) * (0.6 + 0.6 * this.windSpeed) * (1 - 0.5 * frozen);
    const sunny = (1 - 0.6 * cloud) * (1 - dark * 0.75) * deco;
    for (const g of this.glints) { const p = Math.sin(t * g.sp2 * 2.2 + g.ph); g.sp.alpha = p > 0 ? p * p * 0.95 * sunny : 0; g.sp.x += wx * dt * 0.05; }

    // Clouds and their shadows.
    const spanX = PAINT.x1 - PAINT.x0 + 900, spanY = PAINT.y1 - PAINT.y0 + 700;
    for (const s of this.shadows) {
      s.x += wx * s.k * dt; s.y += wy * s.k * dt;
      if (s.x > PAINT.x1 + 450) s.x -= spanX; if (s.x < PAINT.x0 - 450) s.x += spanX; if (s.y > PAINT.y1 + 350) s.y -= spanY; if (s.y < PAINT.y0 - 350) s.y += spanY;
      s.sp.position.set(s.x, s.y); s.sp.alpha = (0.07 + 0.17 * cloud) * (0.3 + 0.7 * L) * (1 - dark * 0.7);
      if (s.cloud) { s.cloud.position.set(s.x - 70, s.y - 95); s.cloud.alpha = (0.1 + 0.3 * cloud) * L; s.cloud.tint = mixColor(0xffffff, 0x9fb0d8, dark); }
    }

    // Towns: lights, smoke, markers.
    const byId: Record<string, Snapshot['towns'][number]> = {}; for (const d of snap.towns) byId[d.id] = d;
    const h = snap.hourOfDay; const awake = mix(0.75, h >= 6 && h < 23 ? 1 : h >= 23 ? 0.6 : 0.4, this.cycle);
    const lit: Record<string, number> = {};
    for (const tw of TOWNS) {
      const d = byId[tw.id]; const f = this.fx[tw.id]; if (!d) continue; const load = clamp(d.demandMw / d.limitMw, 0, 1.2); const r = nodeRadius(tw.peakMw);
      lit[tw.id] = sstep(0.1, 0.55, dark) * awake * (0.35 + 0.65 * load);
      f.glow.alpha = dark * (0.2 + 0.36 * load) * awake * (0.3 + 0.7 * L);
      // Smoke from the works, more of it when the town draws more power.
      f.smokeDebt += f.chimneys.length ? dt * (1.6 + 3.2 * load) : 0;
      while (f.smokeDebt > 1) { f.smokeDebt -= 1; const c = f.chimneys[Math.floor(Math.random() * f.chimneys.length)]; const p = this.puffs.find((q) => q.age >= q.life); if (!p) break; p.x = c[0]; p.y = c[1]; p.vx = wx * 0.42 + (Math.random() - 0.5) * 3; p.vy = wy * 0.42 - 3.5 + (Math.random() - 0.5) * 2; p.age = 0; p.life = 3.5 + Math.random() * 2.5; p.size = 4 + Math.random() * 3; p.sp.visible = true; }
      // Markers.
      const building = Object.values(d.pendingMine).some((n) => n > 0); f.crane.visible = building; if (building) f.jib.scale.x = (19 / 96) * Math.cos(t * 0.45 + tw.x);
      f.works.visible = d.reinforceYear !== undefined; if (f.works.visible) f.lamp.alpha = 0.25 + 0.55 * (0.5 + 0.5 * Math.sin(t * 4));
      let n = 0; for (const [id, own] of Object.entries(d.holdings)) { if (!(own.battery > 0) || n > 2) continue; const b = f.batteries[n]; b.visible = true; b.tint = COMPANY[id] ?? 0xbbbbbb; b.position.set(tw.x + r + 8 + n * 7.6, tw.y + 3); n++; }
      for (let i = n; i < 3; i++) f.batteries[i].visible = false;
      // A flash and a spray of sparks while local flexibility is being called.
      if (d.activeNow && !f.wasActive) { f.flash.alpha = 0.9; f.flash.width = f.flash.height = r * 2; } f.wasActive = d.activeNow;
      if (f.flash.alpha > 0) { f.flash.alpha = Math.max(0, f.flash.alpha - dt * 1.3); f.flash.width = f.flash.height = f.flash.width + dt * 70; }
      if (d.activeNow) { f.sparkDebt += dt * 14; while (f.sparkDebt > 1) { f.sparkDebt -= 1; const s = this.sparks.find((q) => q.age >= q.life); if (!s) break; const a = Math.random() * Math.PI * 2; const v = 16 + Math.random() * 20; s.x = tw.x + Math.cos(a) * r; s.y = tw.y + Math.sin(a) * r; s.vx = Math.cos(a) * v; s.vy = Math.sin(a) * v; s.age = 0; s.life = 0.5 + Math.random() * 0.5; s.sp.visible = true; } }
    }
    for (const l of this.lights) { const on = l.th < (lit[l.town] ?? 0) ? 0.78 + 0.14 * Math.sin(t * 1.3 + l.ph) : 0; l.a += (on - l.a) * ease(0.35); l.sp.alpha = l.a * (0.35 + 0.65 * L); }
    const lampA = sstep(0.12, 0.5, dark) * (0.35 + 0.65 * L); this.lamps.forEach((sp, i) => { sp.alpha = lampA * (sp.width > 40 ? 0.3 : sp.width < 8 ? 0.5 + 0.5 * Math.sin(t * 2.2 + i) : 0.9); });
    const smokeTint = mixColor(mixColor(0xcfcac0, 0xffffff, sstep(4, -8, snap.temp)), 0x5a6480, dark * 0.8);
    for (const p of this.puffs) { if (p.age >= p.life) { p.sp.visible = false; continue; } p.age += dt; p.x += p.vx * dt; p.y += p.vy * dt; p.vy *= 1 - dt * 0.25; const u = p.age / p.life; p.sp.position.set(p.x, p.y); p.sp.width = p.sp.height = p.size * (1 + 3.6 * u); p.sp.alpha = 0.8 * Math.min(1, u * 8) * (1 - u) ** 1.3 * deco; p.sp.tint = smokeTint; }
    for (const s of this.sparks) { if (s.age >= s.life) { s.sp.visible = false; continue; } s.age += dt; s.x += s.vx * dt; s.y += s.vy * dt; const u = s.age / s.life; s.sp.position.set(s.x, s.y); s.sp.width = s.sp.height = 4.5 * (1 - 0.5 * u); s.sp.alpha = 1 - u; }

    // Line halos. Lines glow with their loading in the loading lens, and faintly after dark.
    for (const l of this.lineGlow) {
      let mw = 0; for (const id of l.ids) mw += byId[id]?.demandMw ?? 0; const r = mw / (l.town ? byId[l.town]?.limitMw ?? 1 : l.limit);
      const hot = sstep(0.6, 1.05, r); l.sp.tint = loadTint(r); l.sp.alpha = L * (0.1 * dark + hot * (0.42 + 0.14 * Math.sin(t * (2 + 3 * hot) + l.sp.x)));
    }

    // Turbines turn with the wind and stop in a calm.
    const spin = this.windSpeed < 0.06 ? 0 : 0.5 + 5.2 * this.windSpeed; for (const r of this.rotors) { r.sp.rotation += spin * r.k * dt; r.sp.alpha = 0.55 + 0.45 * L; r.sp.tint = mixColor(0xffffff, 0x7f8db0, dark * 0.8); }

    // Road traffic: fewer cars at night.
    const carTint = dark * 0.7; const traffic = mix(1, 0.45, sstep(0.3, 0.8, dark) * (1 - awake * 0.5));
    this.cars.forEach((c, i) => {
      const road = this.roads[c.road]; c.u += (c.dir * c.speed * dt) / road.len;
      if (c.u > 1 || c.u < 0) { c.road = Math.floor(Math.random() * this.roads.length); c.dir = Math.random() < 0.5 ? 1 : -1; c.u = c.dir > 0 ? 0 : 1; }
      const pts = this.roads[c.road].pts; const f = c.u * (pts.length - 1); const k = Math.min(pts.length - 2, Math.floor(f)); const a = pts[k], b = pts[k + 1]; const ang = Math.atan2(b[1] - a[1], b[0] - a[0]); const nx = -Math.sin(ang) * c.dir, ny = Math.cos(ang) * c.dir;
      const x = mix(a[0], b[0], f - k) + nx * 0.9, y = mix(a[1], b[1], f - k) + ny * 0.9; const show = i / this.cars.length < traffic;
      c.sp.visible = show; c.sp.position.set(x, y); c.sp.rotation = ang + (c.dir < 0 ? Math.PI : 0); c.sp.alpha = deco; c.sp.tint = mixColor(0xffffff, 0x56607c, carTint);
      c.lamp.visible = show; c.lamp.position.set(x + Math.cos(c.sp.rotation) * 3, y + Math.sin(c.sp.rotation) * 3); c.lamp.alpha = sstep(0.15, 0.5, dark) * 0.9 * deco;
    });

    // Boats. Fishing boats wander between open-water points; the ferry shuttles to the island. In hard frost they stay in.
    for (const b of this.boats) {
      const dx = b.tx - b.x, dy = b.ty - b.y; const dist = Math.hypot(dx, dy); let moving = false;
      if (b.wait > 0) b.wait -= dt;
      else if (dist < 1.5) {
        if (b.ferry) { b.ferry.at = b.ferry.at ? 0 : 1; [b.tx, b.ty] = b.ferry.at ? b.ferry.a : b.ferry.b; b.wait = 5; }
        else { b.wait = 2 + Math.random() * 7; for (let k = 0; k < 12; k++) { const a = Math.random() * Math.PI * 2, d = 120 + Math.random() * 420; const x = b.x + Math.cos(a) * d, y = b.y + Math.sin(a) * d; if (x > 120 && x < 1500 && y > 30 && y < 1060 && this.seaClear(b.x, b.y, x, y, 12)) { b.tx = x; b.ty = y; break; } } }
      } else if (!(frozen > 0.9 && !b.ferry)) { const v = Math.min(dist, b.speed * dt); b.x += (dx / dist) * v; b.y += (dy / dist) * v; const target = Math.atan2(dy, dx); let da = target - b.box.rotation; while (da > Math.PI) da -= 2 * Math.PI; while (da < -Math.PI) da += 2 * Math.PI; b.box.rotation += da * ease(0.5); moving = true; }
      b.box.position.set(b.x, b.y + 0.4 * Math.sin(t * 1.4 + b.x)); b.box.alpha = deco; b.wake.alpha += ((moving ? 0.55 : 0) - b.wake.alpha) * ease(0.6);
      (b.box.children[1] as Sprite).tint = mixColor(0xffffff, 0x5f6a88, dark * 0.75); b.lamp.position.set(b.x, b.y); b.lamp.alpha = sstep(0.15, 0.5, dark) * 0.85 * deco;
    }

    // Birds, by day and in fair weather.
    const bd = this.birds;
    if (bd) {
      if (!bd.box.visible) { bd.wait -= dt; if (bd.wait < 0 && dark < 0.2 && this.precip < 0.2 && L > 0.9) { const a = dir + (Math.random() - 0.5) * 1.2 + (Math.random() < 0.5 ? Math.PI : 0); const cx = (view.w / 2 - view.x) / view.scale, cy = (view.h / 2 - view.y) / view.scale; const reach = Math.hypot(view.w, view.h) / view.scale / 2 + 60; const off = (Math.random() - 0.5) * reach; bd.vx = Math.cos(a) * 34; bd.vy = Math.sin(a) * 34; bd.x = cx - Math.cos(a) * reach - Math.sin(a) * off; bd.y = cy - Math.sin(a) * reach + Math.cos(a) * off; bd.box.rotation = a; bd.box.visible = true; bd.wait = (2 * reach) / 34; } }
      else { bd.x += bd.vx * dt; bd.y += bd.vy * dt; bd.wait -= dt; bd.box.position.set(bd.x, bd.y); bd.box.alpha = 0.8 * L; bd.wings.forEach((w, i) => { w.height = 3.2 * (0.45 + 0.55 * Math.abs(Math.sin(t * 7 + i * 1.7))); }); if (bd.wait < 0) { bd.box.visible = false; bd.wait = 14 + Math.random() * 30; } }
    }

    // Snow and rain fall in screen space, so flakes keep their size at every zoom.
    const wet = sstep(0.42, 0.72, cloud); const wantSnow = snap.temp < 1; if (this.precip < 0.03) this.snowing = wantSnow;
    const precipTarget = this.snowing === wantSnow ? wet * (this.snowing ? 1 : sstep(0.5, 0.75, cloud)) : 0; this.precip += (precipTarget - this.precip) * ease(0.9);
    const count = Math.round(this.precip * this.flakes.length); const W = view.w + 80, H = view.h + 80; const slant = this.windX * (0.35 + this.windSpeed);
    for (let i = 0; i < this.flakes.length; i++) {
      const f = this.flakes[i]; if (i >= count) { f.sp.visible = false; continue; }
      if (this.snowing) { f.x += ((slant * 70 + 16 * Math.sin(t * 1.1 + f.ph)) * f.z * dt) / W; f.y += ((34 + 46 * f.z) * dt) / H; f.sp.texture = this.texDot; f.sp.rotation = 0; f.sp.width = f.sp.height = 2.2 + 3.6 * f.z; f.sp.alpha = (0.45 + 0.5 * f.z) * deco; f.sp.tint = mixColor(0xffffff, 0xaab8dc, dark * 0.6); }
      else { const vx = slant * 300, vy = 760 * (0.6 + 0.4 * f.z); f.x += (vx * dt) / W; f.y += (vy * dt) / H; f.sp.texture = this.texStreak; f.sp.rotation = Math.atan2(vy, vx) - Math.PI / 2; f.sp.width = 1.4; f.sp.height = 11 + 12 * f.z; f.sp.alpha = (0.16 + 0.22 * f.z) * deco; f.sp.tint = 0xd4e2ee; }
      f.x -= Math.floor(f.x); f.y -= Math.floor(f.y); f.sp.visible = true; f.sp.position.set(f.x * W - 40, f.y * H - 40);
    }
    this.frameMs += (performance.now() - f0 - this.frameMs) * 0.05;
  }
}
