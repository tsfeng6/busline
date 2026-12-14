import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import crypto from 'node:crypto';
import path from 'path';
import {defineConfig, loadEnv, type Plugin} from 'vite';
import { viteGeometryDebug } from './src/server/viteGeometryDebug';

const buildId = crypto.randomUUID();

function viteTiandituDevProxy(env: Record<string, string>): Plugin {
  const serverTk = () => (env.TIANDITU_SERVER_TK || env.TIANDITU_WEB_TK || env.VITE_TIANDITU_TK || '').trim();
  const webTk = () => (env.TIANDITU_WEB_TK || env.VITE_TIANDITU_TK || '').trim();
  return {
    name: 'busline-tianditu-dev-proxy',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        if (!req.url || !req.url.startsWith('/route-editor/map/tianditu')) return next();
        const url = new URL(req.url, 'http://127.0.0.1');
        if (url.pathname === '/route-editor/map/tianditu-config') {
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.end(JSON.stringify({ tk: webTk() || null }));
          return;
        }
        const tk = serverTk();
        if (!tk) {
          res.statusCode = 503;
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.end(JSON.stringify({ error: '请在 .env.local 中配置 TIANDITU_SERVER_TK 或 VITE_TIANDITU_TK' }));
          return;
        }
        try {
          if (url.pathname === '/route-editor/map/tianditu/drive') {
            const postStr = url.searchParams.get('postStr') || '';
            const upstream = await fetch(`https://api.tianditu.gov.cn/drive?postStr=${encodeURIComponent(postStr)}&type=search&tk=${encodeURIComponent(tk)}`, {
              headers: { Referer: 'https://busline.cc/' },
              signal: AbortSignal.timeout(8000),
            });
            const text = await upstream.text();
            const routeMatch = text.match(/<routelatlon>([\s\S]*?)<\/routelatlon>/i);
            const distMatch = text.match(/<distance>([\s\S]*?)<\/distance>/i);
            const durMatch = text.match(/<duration>([\s\S]*?)<\/duration>/i);
            const coords = routeMatch?.[1]
              ? routeMatch[1].trim().split(';').map(pair => pair.split(',').map(Number)).filter(([x, y]) => Number.isFinite(x) && Number.isFinite(y))
              : [];
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            res.end(JSON.stringify({
              coords,
              distanceKm: distMatch ? Number(distMatch[1]) : null,
              durationSec: durMatch ? Number(durMatch[1]) : null,
            }));
            return;
          }
          if (url.pathname === '/route-editor/map/tianditu/geocoder') {
            const postStr = url.searchParams.get('postStr') || '';
            const upstream = await fetch(`https://api.tianditu.gov.cn/geocoder?postStr=${encodeURIComponent(postStr)}&type=geocode&tk=${encodeURIComponent(tk)}`, {
              headers: { Referer: 'https://busline.cc/' },
              signal: AbortSignal.timeout(8000),
            });
            res.statusCode = upstream.status;
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            res.end(await upstream.text());
            return;
          }
          if (url.pathname === '/route-editor/map/tianditu/search') {
            const postStr = url.searchParams.get('postStr') || '';
            const upstream = await fetch(`https://api.tianditu.gov.cn/v2/search?postStr=${encodeURIComponent(postStr)}&type=query&tk=${encodeURIComponent(tk)}`, {
              headers: { Referer: 'https://busline.cc/' },
              signal: AbortSignal.timeout(8000),
            });
            res.statusCode = upstream.status;
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            res.end(await upstream.text());
            return;
          }
          if (url.pathname === '/route-editor/map/tianditu/administrative') {
            const keyword = url.searchParams.get('keyword') || '';
            const upstream = await fetch(`https://api.tianditu.gov.cn/v2/administrative?keyword=${encodeURIComponent(keyword)}&childLevel=1&extensions=true&tk=${encodeURIComponent(tk)}`, {
              headers: { Referer: 'https://busline.cc/' },
              signal: AbortSignal.timeout(8000),
            });
            res.statusCode = upstream.status;
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            res.end(await upstream.text());
            return;
          }
        } catch (err) {
          res.statusCode = 502;
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.end(JSON.stringify({ error: err instanceof Error ? err.message : '天地图代理请求失败' }));
          return;
        }
        next();
      });
    },
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  return {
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
            if (id.includes('node_modules/maplibre-gl')) {
              return 'vendor-maplibre';
            }
          },
        },
      },
    },
    plugins: [react(), tailwindcss(), viteGeometryDebug(), viteTiandituDevProxy(env), {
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
      proxy: {
        '/city-data': {
          target: 'https://busline.cc',
          changeOrigin: true,
        },
        '/route-editor/search': {
          target: 'https://busline.cc',
          changeOrigin: true,
        },
        '/openfreemap': {
          target: 'https://busline.cc',
          changeOrigin: true,
        },
      },
    },
  };
});
