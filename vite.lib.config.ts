import { defineConfig } from 'vite';

export default defineConfig({
  build: {
    lib: {
      entry: {
        index: 'src/index.ts',
        pomMaterial: 'src/pomMaterial.ts',
        parallaxOcclusionUv: 'src/parallaxOcclusionUv.ts',
      },
      formats: ['es'],
    },
    rollupOptions: {
      external: [/^three(\/.*)?$/],
    },
    copyPublicDir: false,
    sourcemap: true,
    target: 'es2022',
  },
});
