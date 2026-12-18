import {districtIndex} from '../utils/challengeScope';
import {decodeMapCityBoundaries} from '../utils/mapCityBoundaries';
import { useId, memo, useEffect, useMemo, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { PROVINCE_CITIES } from '../data/provinceCities';
import { mercatorY } from '../utils/cityOverview';
import type { PublishedCity } from '../utils/localTransit';
import { loadMapCityBoundaries, type CityBoundary } from '../utils/mapCityBoundaries';
import { cityLabel } from '../utils/provinceChallenge';

type Props = {
  provinces: string[];
  allowedCities?:string[];
  catalog: PublishedCity[];
  excluded?: string[];
  variant: 'card' | 'detail';
  open?: boolean;
  compact?: boolean;
  featured?:boolean;
  districts?:Record<string,string[]>;
  archive?: boolean;
  onToggleCity?: (city: string) => void;
  canExcludeMore?: boolean;
};

type ProjectedBounds = { minX: number; maxX: number; minY: number; maxY: number };

const canonical = (name: string) => name.replace(/市$/, '');

function projectPoint(lng: number, lat: number): [number, number] {
  return [lng, -mercatorY(lat)];
}

function ringToPath(
  ring: { points: [number, number][] },
  toSvg: (x: number, y: number) => [number, number],
  step: number,
): string {
  const pts = ring.points;
  const n = pts.length;
  if (n < 3) return '';
  let d = '';
  for (let i = 0; i < n; i += step) {
    const [mx, my] = projectPoint(pts[i][0], pts[i][1]);
    const [sx, sy] = toSvg(mx, my);
    d += (i === 0 ? 'M' : 'L') + sx.toFixed(1) + ' ' + sy.toFixed(1);
  }
  return d + 'Z';
}

function boundariesToBounds(list: CityBoundary[]): ProjectedBounds | null {
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const city of list) {
    for (const [outer] of city.polygons) {
      const [x1, y1] = projectPoint(outer.minLng, outer.maxLat);
      const [x2, y2] = projectPoint(outer.maxLng, outer.minLat);
      if (x1 < minX) minX = x1;
      if (x2 > maxX) maxX = x2;
      if (y1 < minY) minY = y1;
      if (y2 > maxY) maxY = y2;
    }
  }
  return Number.isFinite(minX) ? { minX, maxX, minY, maxY } : null;
}

function makeProjector(bounds: ProjectedBounds, width: number, height: number, pad: number) {
  const spanX = Math.max(1e-4, bounds.maxX - bounds.minX);
  const spanY = Math.max(1e-4, bounds.maxY - bounds.minY);
  const scale = Math.min((width - pad * 2) / spanX, (height - pad * 2) / spanY);
  const ox = (width - spanX * scale) / 2 - bounds.minX * scale;
  const oy = (height - spanY * scale) / 2 - bounds.minY * scale;
  return (mx: number, my: number): [number, number] => [mx * scale + ox, my * scale + oy];
}

export const ChallengeRegionMap = memo(function ChallengeRegionMap({
  provinces, allowedCities,
  catalog,
  excluded = [],
  variant,
  open = false,
  compact = false, featured=false, districts,
  archive = false,
  onToggleCity,
  canExcludeMore = true,
}: Props) {
  const clip = useId().replace(/:/g,'');
  const [regions,setRegions]=useState<Record<string,CityBoundary[]>>({});
  const districtKeys=JSON.stringify(districts??{});
  useEffect(()=>{
    let alive=true;
    const scope:Record<string,string[]>=JSON.parse(districtKeys);
    setRegions({});
    void Promise.all(Object.entries(scope).map(async ([city,names])=>{
      const code=districtIndex[city]?.[0];
      if(!code||!names.length)return;
      const entries=(await import(`../data/challengeDistricts/districts-${code}.json`)).default[city] as Parameters<typeof decodeMapCityBoundaries>[0];
      const selected=decodeMapCityBoundaries(entries.filter(([name])=>names.includes(name)));
      if(alive&&selected.length)setRegions(old=>({...old,[canonical(city)]:selected}));
    })).catch(()=>{});
    return ()=>{alive=false};
  },[districtKeys]);
  const [boundaries, setBoundaries] = useState<CityBoundary[]>([]);
  const [hoveredCity, setHoveredCity] = useState<string>('');
  const reducedMotion = useReducedMotion();

  useEffect(() => {
    let active = true;
    loadMapCityBoundaries().then(list => {
      if (active) setBoundaries(list);
    }).catch(() => {});
    return () => { active = false; };
  }, []);

  const targetCityCanon = useMemo(() => {
    if(allowedCities)return new Set(allowedCities.map(canonical));
    const set = new Set<string>();
    const sourceProvinces = archive ? ['北京市', '上海市', '河北省'] : provinces;
    for (const p of sourceProvinces) {
      for (const c of PROVINCE_CITIES[p] ?? []) set.add(canonical(c));
    }
    return set;
  }, [provinces, archive,allowedCities]);

  const matchedBoundaries = useMemo(() => {
    if (!boundaries.length) return [];
    if (archive) return boundaries;
    return boundaries.filter(b => targetCityCanon.has(canonical(b.name))).flatMap(b=>regions[canonical(b.name)]??[b]);
  }, [boundaries, targetCityCanon, archive,regions]);

  const mainStage = useMemo(() => {
    const w = variant === 'card' ? 225 : 560;
    const h = variant === 'card' ? 170 : 520;
    const pad = variant === 'card' ? 14 : 36;
    const bounds = boundariesToBounds(matchedBoundaries);
    if (!bounds) return null;
    const toSvg = makeProjector(bounds, w, h, pad);
    const step = variant === 'card' ? (archive ? 6 : 3) : 2;
    const cityShapes = matchedBoundaries.map(city => {
      const label = cityLabel(city.name);
      const d = city.polygons.map(([outer]) => ringToPath(outer, toSvg, step)).filter(Boolean).join(' ');
      const [cx, cy] = toSvg(...projectPoint(city.center[0], city.center[1]));
      return { name: city.name, label, d, cx, cy };
    });

    const cityOverlays = (variant === 'detail'||featured) && !archive
      ? catalog
          .filter(item => provinces.includes(item.province) && item.thumbnail && (!featured || targetCityCanon.has(canonical(item.city))))
          .map(item => {
            const [west, south, east, north] = item.bounds;
            const [x1, y1] = toSvg(...projectPoint(west, north));
            const [x2, y2] = toSvg(...projectPoint(east, south));
            return {
              city: item.city,
              label: cityLabel(item.city),
              x: Math.min(x1, x2),
              y: Math.min(y1, y2),
              width: Math.max(1, Math.abs(x2 - x1)),
              height: Math.max(1, Math.abs(y2 - y1)),
              href: `${import.meta.env.BASE_URL}city-data/v2/${item.thumbnail}`,
              lineDirections: item.lineDirections,
            };
          })
      : [];

    return { w, h, cityShapes, cityOverlays };
  }, [matchedBoundaries, variant, archive, catalog, provinces,featured,targetCityCanon]);

  const chinaInset = useMemo(() => {
    if (variant !== 'detail' || archive || !boundaries.length) return null;
    const w = 136, h = 104, pad = 6;
    const bounds = boundariesToBounds(boundaries);
    if (!bounds) return null;
    const toSvg = makeProjector(bounds, w, h, pad);
    let bgPath = '';
    let hiPath = '';
    for (const city of boundaries) {
      const d = city.polygons.map(([outer]) => ringToPath(outer, toSvg, 10)).filter(Boolean).join(' ');
      if (targetCityCanon.has(canonical(city.name))) hiPath += d + ' ';
      else bgPath += d + ' ';
    }
    return { w, h, bgPath, hiPath };
  }, [variant, archive, boundaries, targetCityCanon]);

  if (!mainStage) {
    return (
      <div className={variant === 'card' ? 'h-40 w-full animate-pulse rounded-2xl bg-current/5' : 'h-80 w-full animate-pulse rounded-2xl bg-[#ece6d8]'} />
    );
  }

  if (variant === 'card') {
    const stroke = open ? 'rgba(255,255,255,0.88)' : 'rgba(52,109,179,0.58)';
    const fill = open ? 'rgba(255,255,255,0.16)' : 'rgba(52,109,179,0.09)';
    const dotFill = open ? '#ffffff' : '#346DB3';
    return (
      <svg viewBox={`0 0 ${mainStage.w} ${mainStage.h}`} className={`${compact ? 'h-32' : 'h-44'} w-full overflow-visible`} aria-hidden="true">
        {mainStage.cityShapes.map(shape => (
          <path
            key={shape.name}
            d={shape.d}
            fill={fill}
            stroke={stroke}
            strokeWidth={archive ? 0.65 : 1.35}
            strokeLinejoin="round"
          />
        ))}
        {featured && mainStage.cityOverlays.length<=20 && <>
          <defs><clipPath id={clip}>{mainStage.cityShapes.map(s=><path key={s.name} d={s.d}/>)}</clipPath></defs>
          <g clipPath={'url(#'+clip+')'} className="lg-network">
            {mainStage.cityOverlays.map(o=><image key={o.city} href={o.href} x={o.x} y={o.y} width={o.width} height={o.height} preserveAspectRatio="none"/>)}
          </g>
        </>}
        {!archive && mainStage.cityShapes.map(shape => (
          <circle
            key={`dot-${shape.name}`}
            cx={shape.cx}
            cy={shape.cy}
            r={mainStage.cityShapes.length > 16 ? 2.1 : 2.8}
            fill={dotFill}
            fillOpacity={open ? 0.9 : 0.72}
          />
        ))}
      </svg>
    );
  }

  const activeCount = mainStage.cityOverlays.filter(c => !excluded.includes(c.label)).length;
  const totalLines = mainStage.cityOverlays
    .filter(c => !excluded.includes(c.label))
    .reduce((sum, c) => sum + c.lineDirections, 0);

  return (
    <div className="relative flex min-h-[260px] flex-col justify-between overflow-hidden p-2 lg:sticky lg:top-4 lg:h-[min(78vh,680px)] lg:min-h-[420px]">
      {/* Subtle cartographic grid backdrop */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 opacity-30"
        style={{
          backgroundImage: 'radial-gradient(#7395b9 0.85px, transparent 0.85px)',
          backgroundSize: '18px 18px',
        }}
      />

      <div className="relative z-10 flex items-center justify-between gap-2 text-xs font-semibold text-[#475569]">
        <span>{hoveredCity || `已选 ${activeCount} 城 · ${totalLines.toLocaleString()} 条方向`}</span>
        {onToggleCity && mainStage.cityShapes.length > 1 && (
          <span className="text-[11px] text-[#64748b]">点击城市可切换排除</span>
        )}
      </div>

      <div className="relative z-10 my-auto flex flex-1 items-center justify-center py-2">
        <svg
          viewBox={`0 0 ${mainStage.w} ${mainStage.h}`}
          className="max-h-[280px] lg:max-h-[500px] w-full select-none drop-shadow-[0_12px_20px_rgba(46,85,137,0.12)]"
          role="img"
          aria-label={`${provinces.join('、')}挑战区域与公交线网图`}
        >
          {/* City administrative polygons */}
          {mainStage.cityShapes.map(shape => {
            const isExcluded = excluded.includes(shape.label);
            const interactive = Boolean(onToggleCity && mainStage.cityShapes.length > 1 && (isExcluded || canExcludeMore));
            return (
              <motion.path
                key={shape.name}
                d={shape.d}
                initial={false}
                animate={{
                  fill: isExcluded ? '#e8e2d4' : '#ffffff',
                  fillOpacity: isExcluded ? 0.55 : 0.96,
                  stroke: isExcluded ? '#cbd5e1' : '#94a3b8',
                }}
                transition={{ duration: reducedMotion ? 0 : 0.22 }}
                strokeWidth={1.3}
                strokeLinejoin="round"
                className={interactive ? 'cursor-pointer transition-opacity hover:opacity-90' : ''}
                onMouseEnter={() => setHoveredCity(isExcluded ? `${shape.label}（已排除）` : shape.label)}
                onMouseLeave={() => setHoveredCity('')}
                onClick={() => interactive && onToggleCity?.(shape.label)}
              />
            );
          })}

          {/* Real bus network overlays per city */}
          {mainStage.cityOverlays.map(ov => {
            const isExcluded = excluded.includes(ov.label);
            return (
              <motion.image
                key={`net-${ov.city}`}
                href={ov.href}
                x={ov.x}
                y={ov.y}
                width={ov.width}
                height={ov.height}
                preserveAspectRatio="none"
                pointerEvents="none"
                initial={false}
                animate={{ opacity: isExcluded ? 0.08 : 0.92 }}
                transition={{ duration: reducedMotion ? 0 : 0.28 }}
              />
            );
          })}

          {/* City center markers */}
          {mainStage.cityShapes.map(shape => {
            const isExcluded = excluded.includes(shape.label);
            return (
              <g key={`pin-${shape.name}`} pointerEvents="none">
                <circle
                  cx={shape.cx}
                  cy={shape.cy}
                  r={mainStage.cityShapes.length > 20 ? 2.6 : 3.5}
                  fill={isExcluded ? '#94a3b8' : '#162743'}
                  stroke="#ffffff"
                  strokeWidth={1.4}
                />
              </g>
            );
          })}
        </svg>
      </div>

      {/* China locator inset map */}
      {chinaInset && (
        <div className="relative z-10 flex items-end">
          <div className="rounded-2xl bg-white/60 p-2 shadow-sm backdrop-blur-lg">
            <svg viewBox={`0 0 ${chinaInset.w} ${chinaInset.h}`} className="h-[68px] w-[92px]" aria-hidden="true">
              <path d={chinaInset.bgPath} fill="#e2ddd0" stroke="#cbc4b4" strokeWidth={0.45} />
              <path d={chinaInset.hiPath} fill="#2b5fa3" stroke="#162743" strokeWidth={0.75} />
            </svg>
          </div>
        </div>
      )}
    </div>
  );
});
