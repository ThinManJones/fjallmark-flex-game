// Paints the terrain away from the page, so the title card stays responsive while the map loads. Asked for a band of rows,
// it paints just that band: several of these run at once and the page fits the bands together (terrainPool.ts).
import { paintTerrain } from './terrain.ts';
import { useMap } from '../sim/world.ts';
self.onmessage = (e: MessageEvent<{ scale: number; mapSeed?: number; band?: [number, number]; id?: number; rough?: boolean }>) => {
  useMap(e.data.mapSeed ?? 0);
  const { land, snow } = paintTerrain(e.data.scale, e.data.band, e.data.rough);
  const a = (land as unknown as OffscreenCanvas).transferToImageBitmap(), b = (snow as unknown as OffscreenCanvas).transferToImageBitmap();
  (self as unknown as Worker).postMessage({ land: a, snow: b, band: e.data.band, id: e.data.id }, [a, b]);
};
