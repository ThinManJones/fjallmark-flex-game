// The terrain painted ahead of time (npm run bake) and shipped as two WebP pictures: decoding them takes a fraction of a second,
// painting takes several. Used only while the painter and the map data are unchanged since the bake; otherwise the map is painted live.
import meta from './baked/terrain.json';
import { currentMap } from '../sim/world.ts';

declare const __TERRAIN_KEY__: string;
const LAND = new URL('./baked/land.webp', import.meta.url).href;
const SNOW = new URL('./baked/snow.webp', import.meta.url).href;

export const bakedFits = (): boolean => currentMap() === 0 && typeof __TERRAIN_KEY__ !== 'undefined' && meta.key === __TERRAIN_KEY__ && typeof createImageBitmap === 'function';

/** Fetch and decode one baked layer, shrunk to the given width if the graphics card cannot hold the full size. */
async function layer(url: string, width: number): Promise<ImageBitmap> {
  const blob = await (await fetch(url)).blob(); if (!blob.size) throw new Error('empty terrain picture');
  return width < meta.width ? createImageBitmap(blob, { resizeWidth: width, resizeHeight: Math.round(meta.height * width / meta.width), resizeQuality: 'high' }) : createImageBitmap(blob);
}
/** The land at once, the snow layer as a promise of its own: snow is invisible until the first cold spell, so the map need not wait for it. */
export async function loadBaked(width: number): Promise<{ land: ImageBitmap; snow: Promise<ImageBitmap> }> {
  const snow = layer(SNOW, width); snow.catch(() => {});
  return { land: await layer(LAND, width), snow };
}
