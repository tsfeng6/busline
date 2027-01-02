import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import crypto from 'node:crypto';
import path from 'path';
import {defineConfig, loadEnv, type Plugin} from 'vite';
import { viteGeometryDebug } from './src/server/viteGeometryDebug';

const buildId = crypto.randomUUID();

function viteTencentDevProxy(env: Record<string, string>): Plugin {
  const key = () => (env.TENCENT_MAP_KEY || env.VITE_TENCENT_MAP_KEY || '').trim();
  const sk = () => (env.TENCENT_MAP_SK || '').trim();
  const buildUrl = (apiPath: string, params: Record<string, string>) => {
    const all: Record<string, string> = { ...params, key: key() };
    const sorted = Object.keys(all).sort();
    const raw = sorted.map(k => `${k}=${all[k]}`).join('&');
    const enc = sorted.map(k => `${k}=${encodeURIComponent(all[k])}`).join('&');
    const sig = sk() ? `&sig=${crypto.createHash('md5').update(`${apiPath}?${raw}${sk()}`).digest('hex')}` : '';
    return `https://apis.map.qq.com${apiPath}?${enc}${sig}`;
  };
  const decodePolyline = (raw: unknown): [number, number][] => {
    if (!Array.isArray(raw) || raw.length < 2) return [];
    const coors = raw.map(Number);
    for (let i = 2; i < coors.length; i++) coors[i] = coors[i - 2] + coors[i] / 1_000_000;
    const pts: [number, number][] = [];
    for (let i = 0; i + 1 < coors.length; i += 2) {
      if (Number.isFinite(coors[i + 1]) && Number.isFinite(coors[i])) pts.push([coors[i + 1], coors[i]]);
    }
    return pts;
  };
  return {
    name: 'busline-tencent-dev-proxy',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        if (!req.url || !req.url.startsWith('/route-editor/map/tencent')) return next();
        const url = new URL(req.url, 'http://127.0.0.1');
        if (url.pathname === '/route-editor/map/tencent-config') {
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.end(JSON.stringify({ key: key() || null }));
          return;
        }
        if (!key()) {
          res.statusCode = 503;
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.end(JSON.stringify({ error: '请在 .env.local 中配置 VITE_TENCENT_MAP_KEY' }));
          return;
        }
        try {
          if (url.pathname === '/route-editor/map/tencent/driving' || url.pathname === '/route-editor/map/tencent/walking') {
            const isWalk = url.pathname.endsWith('/walking');
            const params: Record<string, string> = {
              from: url.searchParams.get('from') || '',
              to: url.searchParams.get('to') || '',
            };
            const wp = url.searchParams.get('waypoints');
            const pol = url.searchParams.get('policy');
            if (!isWalk && wp) params.waypoints = wp;
            if (!isWalk && pol) params.policy = pol;
            const upstream = await fetch(buildUrl(isWalk ? '/ws/direction/v1/walking/' : '/ws/direction/v1/driving/', params), { signal: AbortSignal.timeout(8000) });
            const data = await upstream.json() as any;
            const route = data?.result?.routes?.[0];
            res.statusCode = data?.status === 0 ? 200 : 502;
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            res.end(JSON.stringify(data?.status === 0
              ? { coords: decodePolyline(route?.polyline), distance: Number(route?.distance ?? 0), duration: Number(route?.duration ?? 0) * 60 }
              : { error: data?.message || '腾讯地图规划失败' }));
            return;
          }
          if (url.pathname === '/route-editor/map/tencent/geocoder') {
            const upstream = await fetch(buildUrl('/ws/geocoder/v1/', { location: url.searchParams.get('location') || '', get_poi: '0' }), { signal: AbortSignal.timeout(8000) });
            res.statusCode = upstream.status;
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            res.end(await upstream.text());
            return;
          }
          if (url.pathname === '/route-editor/map/tencent/district') {
            const upstream = await fetch(buildUrl('/ws/district/v1/search', { keyword: url.searchParams.get('keyword') || '', get_polygon: '2' }), { signal: AbortSignal.timeout(8000) });
            res.statusCode = upstream.status;
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            res.end(await upstream.text());
            return;
          }
          if (url.pathname === '/route-editor/map/tencent/search') {
            const region = url.searchParams.get('region') || '';
            const upstream = await fetch(buildUrl('/ws/place/v1/search', {
              keyword: url.searchParams.get('keyword') || '',
              boundary: region ? `region(${region},0)` : 'region(全国,0)',
              page_size: '15',
            }), { signal: AbortSignal.timeout(8000) });
            res.statusCode = upstream.status;
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            res.end(await upstream.text());
            return;
          }
        } catch (err) {
          res.statusCode = 502;
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.end(JSON.stringify({ error: err instanceof Error ? err.message : '腾讯地图代理请求失败' }));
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
          },
        },
      },
    },
    plugins: [react(), tailwindcss(), viteGeometryDebug(), viteTencentDevProxy(env), {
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
          target: 'https://bus.cnlines.top',
          changeOrigin: true,
        },
        '/route-editor/search': {
          target: 'https://bus.cnlines.top',
          changeOrigin: true,
        },
      },
    },
  };
});
