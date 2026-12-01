import { defineConfig } from 'vite';
import { rendererViteConfig } from './vite.shared.ts';

export default defineConfig({
  ...rendererViteConfig(),
  base: './',
  define: { 'process.env.NODE_ENV': JSON.stringify('production') },
  build: {
    outDir: 'dist',
    emptyOutDir: false,
    sourcemap: true,
    lib: {
      entry: 'src/renderer/shell/entry.tsx',
      formats: ['iife'],
      name: 'HenshinRenderer',
      fileName: () => 'renderer.js',
      cssFileName: 'style',
    },
  },
});
