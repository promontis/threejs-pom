import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

const polyhavenProxy = {
  target: 'https://api.polyhaven.com',
  changeOrigin: true,
  secure: true,
  headers: {
    'User-Agent': 'oprit-three-webgpu-parallax/0.0.0 (local development; https://polyhaven.com/our-api)',
  },
  rewrite: (path: string) => path.replace(/^\/polyhaven-api/, ''),
};

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    host: '0.0.0.0',
    proxy: {
      '/polyhaven-api': polyhavenProxy,
    },
  },
  preview: {
    host: '0.0.0.0',
    proxy: {
      '/polyhaven-api': polyhavenProxy,
    },
  },
});
