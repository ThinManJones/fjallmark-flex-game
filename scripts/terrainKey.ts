// A fingerprint of everything the terrain painting depends on: the painter's source and the map data it reads (how many customers a town has is not painted on the map).
// The baked map images carry the key they were painted with; the game only uses them while the key still matches.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { GEO, HUBS, TOWNS, WORLD } from '../src/sim/data.ts';

export function terrainKey(root = new URL('..', import.meta.url)): string {
  const src = readFileSync(new URL('src/app/terrain.ts', root), 'utf8');
  return createHash('sha1').update(src).update(JSON.stringify({ HUBS, TOWNS: TOWNS.map(({ sites: _sites, ...t }) => t), WORLD, GEO })).digest('hex').slice(0, 16);
}
