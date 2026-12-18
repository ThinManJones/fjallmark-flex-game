// Paints the terrain once in headless Chrome and saves it as WebP, so the game loads a picture instead of painting for seconds.
// Run after any change to src/app/terrain.ts or to the towns, hubs or world size: npm run bake
import { createServer } from 'vite';
import { writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { terrainKey } from './terrainKey.ts';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT ?? 'playwright');
const SCALE = 2, QUALITY = 0.9;
const server = await createServer({ server: { port: 4199, strictPort: false }, logLevel: 'error' }); await server.listen();
const url = server.resolvedUrls!.local[0];
const exe = process.env.CHROME ?? undefined;
const browser = await chromium.launch({ executablePath: exe, args: ['--no-sandbox'] });
try {
  const page = await browser.newPage(); await page.goto(url + 'src/sim/data.ts');
  // Sent as text: the compiler that runs this file would otherwise add helpers the page does not have.
  const out = await page.evaluate(`(async () => {
    const m = await import('/src/app/terrain.ts'); const t0 = performance.now(); const { land, snow } = m.paintTerrain(${SCALE});
    const enc = async (c) => { const b = await new Promise((ok) => c.toBlob(ok, 'image/webp', ${QUALITY})); const bytes = new Uint8Array(await b.arrayBuffer()); let s = ''; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000)); return btoa(s); };
    return { land: await enc(land), snow: await enc(snow), w: land.width, h: land.height, ms: Math.round(performance.now() - t0) };
  })()`) as { land: string; snow: string; w: number; h: number; ms: number };
  const dir = new URL('../src/app/baked/', import.meta.url);
  writeFileSync(new URL('land.webp', dir), Buffer.from(out.land, 'base64')); writeFileSync(new URL('snow.webp', dir), Buffer.from(out.snow, 'base64'));
  const meta = { key: terrainKey(), scale: SCALE, width: out.w, height: out.h };
  writeFileSync(new URL('terrain.json', dir), JSON.stringify(meta, null, 2) + '\n');
  console.log(`baked ${out.w}×${out.h} in ${out.ms} ms: land ${(out.land.length * 0.75 / 1e6).toFixed(2)} MB, snow ${(out.snow.length * 0.75 / 1e6).toFixed(2)} MB, key ${meta.key}`);
} finally { await browser.close(); await server.close(); }
