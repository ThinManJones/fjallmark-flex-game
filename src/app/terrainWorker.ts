// Paints the terrain away from the page, so the title card stays responsive while the map loads.
import { paintTerrain } from './terrain.ts';
import { useMap } from '../sim/world.ts';
self.onmessage = (e: MessageEvent<{ scale: number; mapSeed?: number }>) => {
  useMap(e.data.mapSeed ?? 0);
  const { land, snow } = paintTerrain(e.data.scale);
  const a = (land as unknown as OffscreenCanvas).transferToImageBitmap(), b = (snow as unknown as OffscreenCanvas).transferToImageBitmap();
  (self as unknown as Worker).postMessage({ land: a, snow: b }, [a, b]);
};
