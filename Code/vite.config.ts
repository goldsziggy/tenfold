import { defineConfig } from 'vitest/config';

export default defineConfig({
  base: './',
  esbuild: {
    legalComments: 'none',
  },
  build: {
    outDir: 'dist/web',
    assetsDir: 'assets',
    sourcemap: false,
    target: 'es2020',
    assetsInlineLimit: 4096,
  },
  server: {
    host: '127.0.0.1',
    port: 5174,
  },
  preview: {
    host: '127.0.0.1',
    port: 4174,
  },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
  },
});
