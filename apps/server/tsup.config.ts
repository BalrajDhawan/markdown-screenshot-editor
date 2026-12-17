import { defineConfig } from 'tsup';

export default defineConfig({
  entry: { index: 'src/index.ts', 'export-worker': 'src/export/worker/main.ts' },
  format: ['esm'],
  platform: 'node',
  target: 'node22',
  outDir: 'dist',
  clean: true,
  sourcemap: true,
  splitting: true,
  // Bundle the workspace package (TypeScript source); keep real npm deps external.
  noExternal: ['@mse/shared'],
});
