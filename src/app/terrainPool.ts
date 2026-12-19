// Paints the terrain with one worker per processor core, each on its own band of rows, and fits the bands together.
// The bands match the single-painter picture pixel for pixel (terrain.ts works out its coarse grids per band).
import { PAINT, terrainHeight } from './terrain.ts';

export interface Layers { land: HTMLCanvasElement; snow: HTMLCanvasElement }
export interface Pool { paint(scale: number, rough?: boolean): Promise<Layers>; close(): void }

export function canPool(): boolean { return typeof Worker !== 'undefined' && typeof OffscreenCanvas !== 'undefined' && typeof createImageBitmap === 'function'; }

export function terrainPool(mapSeed: number): Pool {
  const n = Math.max(2, Math.min(8, (navigator.hardwareConcurrency || 4)));
  const workers = Array.from({ length: n }, () => new Worker(new URL('./terrainWorker.ts', import.meta.url), { type: 'module' }));
  let seq = 0; let closed = false;
  const job = (w: Worker, scale: number, band: [number, number], rough: boolean): Promise<{ land: ImageBitmap; snow: ImageBitmap }> => new Promise((ok, fail) => {
    const id = ++seq;
    const onMsg = (e: MessageEvent) => { if (e.data?.id !== id) return; w.removeEventListener('message', onMsg); w.removeEventListener('error', onErr); ok(e.data); };
    const onErr = (e: ErrorEvent) => { w.removeEventListener('message', onMsg); w.removeEventListener('error', onErr); fail(e); };
    w.addEventListener('message', onMsg); w.addEventListener('error', onErr);
    w.postMessage({ scale, mapSeed, band, id, rough });
  });
  return {
    async paint(scale, rough = false) {
      if (closed) throw new Error('pool closed');
      const W = Math.round((PAINT.x1 - PAINT.x0) * scale), H = terrainHeight(scale);
      const mk = () => { const c = document.createElement('canvas'); c.width = W; c.height = H; return c; };
      const land = mk(), snow = mk(); const lg = land.getContext('2d')!, sg = snow.getContext('2d')!;
      // Each worker owns a region of rows (it keeps the coarse grids it worked out for that region between passes) cut into
      // a few bands; a worker that runs out of its own bands helps with another's, so nobody waits on a slow region.
      const per = 3; const region = Array.from({ length: n + 1 }, (_, i) => Math.round((H * i) / n));
      const bands: { b: [number, number]; owner: number; taken: boolean }[] = [];
      for (let w = 0; w < n; w++) for (let q = 0; q < per; q++) { const a = region[w], z = region[w + 1]; bands.push({ b: [a + Math.round(((z - a) * q) / per), a + Math.round(((z - a) * (q + 1)) / per)], owner: w, taken: false }); }
      const take = (w: number) => { const own = bands.find((x) => !x.taken && x.owner === w) ?? [...bands].reverse().find((x) => !x.taken); if (own) own.taken = true; return own; };
      await Promise.all(workers.map(async (wk, w) => {
        for (let it = take(w); it; it = take(w)) {
          const r = await job(wk, scale, it.b, rough);
          lg.drawImage(r.land, 0, it.b[0]); sg.drawImage(r.snow, 0, it.b[0]); r.land.close(); r.snow.close();
        }
      }));
      return { land, snow };
    },
    close() { closed = true; for (const w of workers) w.terminate(); },
  };
}
