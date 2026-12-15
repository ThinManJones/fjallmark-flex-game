// Paints the terrain away from the page, so the title card stays responsive while the map loads.
import { paintTerrain } from './terrain.ts';
self.onmessage = (e: MessageEvent<{ scale: number }>) => {
  const { land, snow } = paintTerrain(e.data.scale);
  const a = (land as unknown as OffscreenCanvas).transferToImageBitmap(), b = (snow as unknown as OffscreenCanvas).transferToImageBitmap();
  (self as unknown as Worker).postMessage({ land: a, snow: b }, [a, b]);
};
