// Gets the terrain picture as early as possible: main.ts calls loadTerrain() as soon as the page starts, and the map view
// picks up the same promise when it is built. Fastest source first: the bake shipped with the game (standard map), a copy
// kept in this browser from an earlier visit (random maps), or painting it now on every core, rough first so the map is
// up in a moment; the full detail follows (detail()) and is kept in the browser for next time.
import { PAINT, paintTerrain } from './terrain.ts';
import { bakedFits, loadBaked } from './bakedTerrain.ts';
import { canPool, terrainPool, type Pool } from './terrainPool.ts';
import { cachedMap, storeMap } from './terrainCache.ts';
import { currentMap } from '../sim/world.ts';

declare const __TERRAIN_KEY__: string;
type Pic = HTMLCanvasElement | ImageBitmap;
export interface Terrain { land: Pic; snow: Pic | Promise<Pic>; how: string; ms: number; /** Only for a rough picture: paints the full one. */ detail?: () => Promise<{ land: Pic; snow: Pic }> }

let started: Promise<Terrain> | null = null;
/** The scale the picture is wanted at: twice world resolution, where the graphics card holds a texture that wide. */
export function terrainScale(): number {
  const maxTex = (() => { try { const gl = document.createElement('canvas').getContext('webgl'); return gl ? (gl.getParameter(gl.MAX_TEXTURE_SIZE) as number) : 4096; } catch { return 4096; } })();
  return Math.min(2, (maxTex - 2) / (PAINT.x1 - PAINT.x0));
}
export function loadTerrain(): Promise<Terrain> { return (started ??= begin()); }

async function begin(): Promise<Terrain> {
  const t0 = performance.now(); const scale = terrainScale(); const width = Math.round((PAINT.x1 - PAINT.x0) * scale); const seed = currentMap();
  const done = (t: Omit<Terrain, 'ms'>): Terrain => { const r = { ...t, ms: performance.now() - t0 }; console.info(`terrain ${r.how} in ${r.ms.toFixed(0)} ms`); return r; };
  if (bakedFits()) {
    try { return done({ ...(await loadBaked(width)), how: 'loaded' }); } catch (e) { console.warn('baked terrain failed, painting instead', e); }
  }
  const key = `${typeof __TERRAIN_KEY__ !== 'undefined' ? __TERRAIN_KEY__ : 'dev'}:${seed}:${width}`;
  const kept = await cachedMap(key).catch(() => null);
  if (kept) {
    try { const snow = createImageBitmap(kept.snow); snow.catch(() => {}); return done({ land: await createImageBitmap(kept.land), snow, how: 'from the browser' }); }
    catch (e) { console.warn('kept terrain unreadable, painting', e); }
  }
  if (!canPool()) return done({ ...paintTerrain(scale), how: 'painted here' });
  let pool: Pool | null = terrainPool(seed);
  const quick = Math.min(scale, 0.32);
  try {
    const rough = await pool.paint(quick, true);
    const detail = async () => {
      try {
        const full = await pool!.paint(scale, false);
        // Keep it for the next visit; encoding runs off the main thread.
        const enc = (c: HTMLCanvasElement) => new Promise<Blob>((ok, fail) => c.toBlob((bl) => (bl ? ok(bl) : fail(new Error('encode'))), 'image/webp', 0.9));
        setTimeout(() => { Promise.all([enc(full.land), enc(full.snow)]).then(([l, s]) => storeMap(key, l, s)).catch((e) => console.warn('terrain not kept', e)); }, 1500);
        return full;
      } finally { pool?.close(); pool = null; }
    };
    return done({ ...rough, how: `roughed out at ${quick}`, detail });
  } catch (e) {
    console.warn('painting on workers failed, painting here', e); pool?.close();
    return done({ ...paintTerrain(scale), how: 'painted here' });
  }
}
