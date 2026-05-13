import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

const polyhavenProxy = {
  target: 'https://api.polyhaven.com',
  changeOrigin: true,
  secure: true,
  headers: {
    'User-Agent': 'promontis-pom/0.1.0 (local development; https://polyhaven.com/our-api)',
  },
  rewrite: (path: string) => path.replace(/^\/polyhaven-api/, ''),
};

const pbrpxApiProxy = {
  target: 'https://api.pbrpx.com',
  changeOrigin: true,
  secure: true,
  rewrite: (path: string) => path.replace(/^\/pbrpx-api/, ''),
};

const pbrpxAssetProxy = {
  target: 'https://asset.pbrpx.com',
  changeOrigin: true,
  secure: true,
  rewrite: (path: string) => path.replace(/^\/pbrpx-assets/, ''),
};

export default defineConfig(({ mode }) => ({
  root: 'demo',
  base: mode === 'production' ? process.env.VITE_BASE_PATH ?? '/' : '/',
  publicDir: false,
  plugins: [react(), tailwindcss()],
  build: {
    outDir: '../dist-demo',
    emptyOutDir: true,
  },
  server: {
    host: '0.0.0.0',
    proxy: {
      '/polyhaven-api': polyhavenProxy,
      '/pbrpx-api': pbrpxApiProxy,
      '/pbrpx-assets': pbrpxAssetProxy,
    },
  },
  preview: {
    host: '0.0.0.0',
    proxy: {
      '/polyhaven-api': polyhavenProxy,
      '/pbrpx-api': pbrpxApiProxy,
      '/pbrpx-assets': pbrpxAssetProxy,
    },
  },
}));
