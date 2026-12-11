import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import {defineConfig} from 'vite';
import { viteGeometryDebug } from './src/server/viteGeometryDebug';

export default defineConfig({
  base: './',
  build: {
    rollupOptions: { input: { map: path.resolve(__dirname, 'index.html'), game: path.resolve(__dirname, 'game/index.html'),
      edit: path.resolve(__dirname, 'edit/index.html'), admin: path.resolve(__dirname, 'admin/index.html') } },
  },
  plugins: [react(), tailwindcss(), viteGeometryDebug()],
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
