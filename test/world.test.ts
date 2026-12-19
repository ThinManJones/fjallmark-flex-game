import test from 'node:test';
import assert from 'node:assert/strict';
import * as D from '../src/sim/data.ts';
import { currentMap, generateWorld, useMap } from '../src/sim/world.ts';
import { coastValue } from '../src/app/terrain.ts';
import { newGame } from '../src/sim/bots.ts';
import { loadGame, saveGame } from '../src/sim/save.ts';

const STANDARD = JSON.stringify({ T: D.TOWNS, H: D.HUBS, B: D.BACKBONE, W: D.WORLD, G: D.GEO });

test('random maps: same number, same map; ten towns in the usual structure, apart and on land', () => {
  assert.equal(JSON.stringify(generateWorld(4242)), JSON.stringify(generateWorld(4242)));
  assert.notEqual(JSON.stringify(generateWorld(1).towns), JSON.stringify(generateWorld(2).towns));
  for (let seed = 1; seed <= 40; seed++) {
    const w = generateWorld(seed);
    assert.deepEqual(w.towns.map((t) => t.id), D.TOWNS.map((t) => t.id), `map ${seed}: ids`);
    assert.deepEqual(w.towns.map((t) => t.zone), D.TOWNS.map((t) => t.zone), `map ${seed}: zones`);
    assert.deepEqual(w.hubs.map((h) => h.id), ['H1', 'H2', 'H3']);
    assert.equal(new Set(w.towns.map((t) => t.name)).size, 10, `map ${seed}: names unique`);
    assert.ok(w.towns.filter((t) => t.hotspot).length === 1, `map ${seed}: one hotspot`);
    for (const t of w.towns) {
      assert.ok(t.x > 90 && t.x < 1510 && t.y > 90 && t.y < 960, `map ${seed}: ${t.name} in bounds`);
      assert.ok(t.zone === 'FM3' ? t.y < w.zoneBorderY : t.y > w.zoneBorderY, `map ${seed}: ${t.name} on its side of the zone border`);
      assert.ok(t.limitMw > t.peakMw && t.peakMw > 10, `map ${seed}: ${t.name} sizes`);
      for (const u of w.towns) if (u !== t) assert.ok(Math.hypot(u.x - t.x, u.y - t.y) > 130, `map ${seed}: ${t.name} and ${u.name} apart`);
    }
    assert.ok(w.geo.rivers.length >= 3 && w.geo.roads.length >= 9, `map ${seed}: rivers and roads`);
  }
  // Generating leaves the map in use alone.
  assert.equal(JSON.stringify({ T: D.TOWNS, H: D.HUBS, B: D.BACKBONE, W: D.WORLD, G: D.GEO }), STANDARD);
});

test('random maps: towns stand on land of the map they belong to', () => {
  for (const seed of [3, 17, 99]) {
    useMap(seed); assert.equal(currentMap(), seed);
    for (const t of D.TOWNS) assert.ok(t.scene === 'T10' || coastValue(t.x, t.y) > 15, `map ${seed}: ${t.name} on land`);
  }
  useMap(0); assert.equal(currentMap(), 0);
  assert.equal(JSON.stringify({ T: D.TOWNS, H: D.HUBS, B: D.BACKBONE, W: D.WORLD, G: D.GEO }), STANDARD, 'the standard map comes back exactly');
});

test('a game on a random map saves and loads on that map', () => {
  const sim = newGame(5, undefined, 'You', 'medium', 321);
  assert.equal(sim.mapSeed, 321);
  const names = sim.towns.map((t) => t.spec.name);
  for (let i = 0; i < 24 * 40; i++) sim.step();
  const json = saveGame(sim);
  useMap(0); // as on a page that opened on the standard map
  const back = loadGame(json);
  assert.equal(back.meta.mapSeed, 321); assert.equal(back.sim.mapSeed, 321);
  assert.deepEqual(back.sim.towns.map((t) => t.spec.name), names);
  assert.equal(currentMap(), 321);
  useMap(0);
  assert.equal(newGame(5).mapSeed, 0); assert.equal(D.TOWNS[3].name, 'Stålvik');
});
