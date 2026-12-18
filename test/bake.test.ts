import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { terrainKey } from '../scripts/terrainKey.ts';

test('the baked map pictures match the current painter and map data (run npm run bake after changing them)', () => {
  const meta = JSON.parse(readFileSync(new URL('../src/app/baked/terrain.json', import.meta.url), 'utf8'));
  assert.equal(meta.key, terrainKey(), 'src/app/terrain.ts or the towns, hubs or world changed: the game will paint the map live (slow) until npm run bake is run');
});
