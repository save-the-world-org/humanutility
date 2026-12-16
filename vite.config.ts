import { defineConfig } from 'vitest/config';

export default defineConfig({
  build: { outDir: 'dist', emptyOutDir: true, target: 'es2022' },
  // The background-removal worker imports ONNX Runtime as a module.
  worker: { format: 'es' },
  test: { include: ['src/**/*.test.ts', 'server/**/*.test.ts', 'scripts/**/*.test.mjs'], testTimeout: 60_000 },
});
