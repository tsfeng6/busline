import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import crypto from 'node:crypto';
import path from 'path';
import {defineConfig} from 'vite';
import { viteGeometryDebug } from './src/server/viteGeometryDebug';

const buildId = crypto.randomUUID();

export default defineConfig({
  define: { __BUSLINE_BUILD__: JSON.stringify(buildId) },
  base: './',
  build: {
    rollupOptions: {
      input: {
        map: path.resolve(__dirname, 'index.html'),
        game: path.resolve(__dirname, 'game/index.html'),
        edit: path.resolve(__dirname, 'edit/index.html'),
        admin: path.resolve(__dirname, 'admin/index.html'),
      },
      output: {
        manualChunks(id) {
          if (id.includes('node_modules/motion') || id.includes('node_modules/framer-motion')) {
            return 'vendor-motion';
          }
          if (id.includes('node_modules/lucide-react')) {
            return 'vendor-icons';
          }
          if (id.includes('node_modules/@amap')) {
            return 'vendor-amap';
          }
        },
      },
    },
  },
  plugins: [react(), tailwindcss(), viteGeometryDebug(), {
    name: 'busline-version',
    apply: 'build',
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'version.json', source: JSON.stringify({ buildId }) });
    },
  }],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, '.'),
    },
  },
  server: {
    hmr: process.env.DISABLE_HMR !== 'true',
    allowedHosts: true,
  },
});
