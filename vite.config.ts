import { defineConfig } from 'vite';
import { terrainKey } from './scripts/terrainKey.ts';
export default defineConfig({ base: './', build: { target: 'es2022', chunkSizeWarningLimit: 1500 }, worker: { format: 'es' }, define: { __TERRAIN_KEY__: JSON.stringify(terrainKey()) } });
