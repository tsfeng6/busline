import { memo, useEffect, useRef, useState } from 'react';
import { Layers, MapPin, Navigation, SlidersHorizontal } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { QQGroupLink } from '../../components/QQIcon';
import type { MapMode, StationDisplayMode } from '../../types/map';
import { BUS_CATEGORIES, BUS_CATEGORY_MAP_STYLES, type BusCategory } from '../../utils/routeTags';
import type { LineColorMode } from './useMapPreferences';

const control = 'flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-xl transition-colors';
const idle = 'text-m3-on-surface hover:bg-m3-surface-container hover:text-m3-primary';
const selected = 'bg-m3-primary-container text-m3-on-primary-container';
const menu = 'absolute right-full mr-3 grid w-max gap-1 rounded-2xl border border-m3-outline-variant/70 bg-m3-surface p-1 shadow-lg';

interface MapControlsProps {
  visible: boolean;
  hideOnMobile: boolean;
  mapMode: MapMode;
  setMapMode: (mode: MapMode) => void;
  stationMode: StationDisplayMode;
  setStationMode: (mode: StationDisplayMode) => void;
  lineColorMode: LineColorMode;
  setLineColorMode: (mode: LineColorMode) => void;
  visibleCategories: BusCategory[] | null;
  setVisibleCategories: (categories: BusCategory[] | null) => void;
  handleLocate: () => void;
}

export const MapControls = memo(function MapControls({
  visible, hideOnMobile, mapMode, setMapMode, stationMode, setStationMode,
  lineColorMode, setLineColorMode, visibleCategories, setVisibleCategories, handleLocate,
}: MapControlsProps) {
  const [mapOrbMenu, setMapOrbMenu] = useState<'station' | 'basemap' | 'transit' | null>(null);
  const mapOrbRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!mapOrbMenu) return;
    const closeOnOutside = (event: PointerEvent) => {
      if (mapOrbRef.current && !mapOrbRef.current.contains(event.target as Node)) setMapOrbMenu(null);
    };
    window.addEventListener('pointerdown', closeOnOutside, true);
    return () => window.removeEventListener('pointerdown', closeOnOutside, true);
  }, [mapOrbMenu]);

  if (!visible) return null;

  const isFiltered = visibleCategories !== null;
  const transitCustomized = lineColorMode === 'single' || isFiltered;

  function toggleCategory(cat: BusCategory) {
    const current = visibleCategories ?? [...BUS_CATEGORIES];
    const has = current.includes(cat);
    const next = has ? current.filter((c) => c !== cat) : [...current, cat];
    if (next.length === 0 || next.length === BUS_CATEGORIES.length) {
      setVisibleCategories(null);
    } else {
      setVisibleCategories(next);
    }
  }

  return (
    <div ref={mapOrbRef} className={`fixed bottom-[calc(var(--busline-dock-clearance)+1.75rem)] md:bottom-6 right-4 md:right-6 z-30 flex flex-col items-end gap-1 rounded-2xl border border-m3-outline-variant/70 bg-m3-surface p-1 shadow-lg pointer-events-auto ${hideOnMobile ? 'hidden md:flex' : ''}`}>
      {/* QQ 群 */}
      <QQGroupLink className={`${control} text-[#0788C4] hover:bg-sky-50`} onClick={() => setMapOrbMenu(null)} />

      {/* 线路图配色与种类筛选 */}
      <div className="relative flex items-center">
        <AnimatePresence>
          {mapOrbMenu === 'transit' && (
            <motion.div
              initial={{ opacity: 0, x: 8, scale: 0.94 }}
              animate={{ opacity: 1, x: 0, scale: 1 }}
              exit={{ opacity: 0, x: 8, scale: 0.94 }}
              transition={{ duration: 0.14 }}
              className="absolute right-full bottom-0 mr-3 w-64 rounded-2xl border border-m3-outline-variant/70 bg-m3-surface p-3 shadow-xl space-y-3"
            >
              <div className="space-y-1.5">
                <div className="text-[11px] font-bold text-slate-500">线路图配色</div>
                <div className="grid grid-cols-2 gap-1 rounded-xl bg-m3-surface-container p-1">
                  {([
                    { id: 'category' as const, label: '分类配色' },
                    { id: 'single' as const, label: '单色线路' },
                  ]).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setLineColorMode(opt.id)}
                      className={`rounded-lg px-2.5 py-1.5 text-xs font-bold transition-colors cursor-pointer ${
                        lineColorMode === opt.id
                          ? 'bg-m3-primary text-m3-on-primary shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold text-slate-500">按线路种类筛选</span>
                  {isFiltered && (
                    <button
                      type="button"
                      onClick={() => setVisibleCategories(null)}
                      className="text-[11px] font-bold text-m3-primary hover:underline cursor-pointer"
                    >
                      显示全部
                    </button>
                  )}
                </div>
                <div className="space-y-1">
                  {BUS_CATEGORIES.map((cat) => {
                    const active = visibleCategories === null || visibleCategories.includes(cat);
                    const dotColor = lineColorMode === 'single' ? '#346DB3' : BUS_CATEGORY_MAP_STYLES[cat].color;
                    return (
                      <div key={cat} className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => toggleCategory(cat)}
                          className={`flex flex-1 items-center gap-2 rounded-xl px-2.5 py-1.5 text-left text-xs font-semibold transition-colors cursor-pointer ${
                            active
                              ? 'bg-m3-surface-container-low text-slate-800 hover:bg-m3-surface-container'
                              : 'text-slate-400 hover:bg-m3-surface-container/50'
                          }`}
                        >
                          <span
                            className="h-2.5 w-2.5 shrink-0 rounded-full transition-opacity"
                            style={{ backgroundColor: dotColor, opacity: active ? 1 : 0.25 }}
                          />
                          <span className="truncate">{cat}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setVisibleCategories([cat])}
                          className="shrink-0 rounded-lg px-2 py-1 text-[11px] font-bold text-m3-primary hover:bg-m3-primary-container/60 cursor-pointer"
                          title={`仅查看${cat}`}
                        >
                          仅看
                        </button>
                      </div>
                    );
                  })}
                </div>
                <p className="text-[10px] leading-relaxed text-slate-400">
                  单色模式与种类筛选支持城市全览至街区级实时生效。
                </p>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
        <button
          type="button"
          aria-label="线路图样式与种类筛选"
          aria-expanded={mapOrbMenu === 'transit'}
          onClick={() => setMapOrbMenu(prev => prev === 'transit' ? null : 'transit')}
          className={`${control} relative ${
            mapOrbMenu === 'transit' || transitCustomized
              ? selected
              : idle
          }`}
          title="线路图配色与种类筛选"
        >
          <SlidersHorizontal className="w-5 h-5" />
          {isFiltered && (
            <span className="absolute top-1.5 right-1.5 h-2 w-2 rounded-full bg-m3-primary ring-2 ring-m3-surface" />
          )}
        </button>
      </div>

      {/* 底图样式切换 */}
      <div className="relative flex items-center">
        <AnimatePresence>
          {mapOrbMenu === 'basemap' && (
            <motion.div
              initial={{ opacity: 0, x: 8, scale: 0.94 }}
              animate={{ opacity: 1, x: 0, scale: 1 }}
              exit={{ opacity: 0, x: 8, scale: 0.94 }}
              transition={{ duration: 0.14 }}
              className={`${menu} grid-cols-1`}
            >
              {([
                { id: 'normal' as const, label: '正常底图' },
                { id: 'satellite' as const, label: '卫星底图' },
                { id: 'blank' as const, label: '空白底图' },
              ]).map(option => (
                <button
                  key={option.id}
                  type="button"
                  onClick={() => { setMapMode(option.id); setMapOrbMenu(null); }}
                  className={`whitespace-nowrap rounded-xl px-3 py-2.5 text-xs font-semibold transition-colors cursor-pointer ${
                    mapMode === option.id
                      ? 'bg-m3-primary text-m3-on-primary shadow-xs'
                      : 'text-slate-600 hover:bg-m3-surface-container-high hover:text-slate-900'
                  }`}
                >
                  {option.label}
                </button>
              ))}
            </motion.div>
          )}
        </AnimatePresence>
        <button
          type="button"
          aria-label="切换底图样式"
          aria-expanded={mapOrbMenu === 'basemap'}
          onClick={() => setMapOrbMenu(prev => prev === 'basemap' ? null : 'basemap')}
          className={`${control} ${
            mapOrbMenu === 'basemap' || mapMode !== 'normal'
              ? selected
              : idle
          }`}
          title={`底图样式：${mapMode === 'normal' ? '正常底图' : mapMode === 'satellite' ? '卫星底图' : '空白底图'}`}
        >
          <Layers className="w-5 h-5" />
        </button>
      </div>

      {/* 站点显示切换 */}
      <div className="relative flex items-center">
        <AnimatePresence>
          {mapOrbMenu === 'station' && (
            <motion.div
              initial={{ opacity: 0, x: 8, scale: 0.94 }}
              animate={{ opacity: 1, x: 0, scale: 1 }}
              exit={{ opacity: 0, x: 8, scale: 0.94 }}
              transition={{ duration: 0.14 }}
              className={`${menu} grid-cols-2`}
            >
              {([
                { id: 'detail' as const, label: '详细数据' },
                { id: 'all' as const, label: '精简数据' },
                { id: 'terminal' as const, label: '仅终点站' },
                { id: 'none' as const, label: '不显示' },
              ]).map(option => (
                <button
                  key={option.id}
                  type="button"
                  onClick={() => { setStationMode(option.id); setMapOrbMenu(null); }}
                  className={`whitespace-nowrap rounded-xl px-3 py-2.5 text-xs font-semibold transition-colors cursor-pointer ${
                    stationMode === option.id
                      ? 'bg-m3-primary text-m3-on-primary shadow-xs'
                      : 'text-slate-600 hover:bg-m3-surface-container-high hover:text-slate-900'
                  }`}
                >
                  {option.label}
                </button>
              ))}
            </motion.div>
          )}
        </AnimatePresence>
        <button
          type="button"
          aria-label="切换站点显示"
          aria-expanded={mapOrbMenu === 'station'}
          onClick={() => setMapOrbMenu(prev => prev === 'station' ? null : 'station')}
          className={`${control} ${
            mapOrbMenu === 'station' || stationMode !== 'detail'
              ? selected
              : idle
          }`}
          title={`站点显示：${stationMode === 'detail' ? '详细数据' : stationMode === 'all' ? '精简数据' : stationMode === 'terminal' ? '仅终点站' : '不显示'}`}
        >
          <MapPin className="w-5 h-5" />
        </button>
      </div>

      {/* 定位当前位置 */}
      <button
        type="button"
        onClick={handleLocate}
        className={`${control} ${idle} bg-m3-primary-container/40`}
        title="定位当前位置"
      >
        <Navigation className="w-5 h-5 text-m3-primary fill-current" />
      </button>
    </div>
  );
});
