import { memo, useEffect, useRef, useState } from 'react';
import { Layers, MapPin, Navigation } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { QQIcon } from '../../components/QQIcon';
import type { MapMode, StationDisplayMode } from '../../types/map';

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
  onOpenGroup: () => void;
  handleLocate: () => void;
}

export const MapControls = memo(function MapControls({
  visible, hideOnMobile, mapMode, setMapMode, stationMode, setStationMode, onOpenGroup, handleLocate,
}: MapControlsProps) {
  const [mapOrbMenu, setMapOrbMenu] = useState<'station' | 'basemap' | null>(null);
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
  return (
    <div ref={mapOrbRef} className={`fixed bottom-[calc(var(--busline-dock-clearance)+1.75rem)] md:bottom-6 right-4 md:right-6 z-30 flex flex-col items-end gap-1 rounded-2xl border border-m3-outline-variant/70 bg-m3-surface p-1 shadow-lg pointer-events-auto ${hideOnMobile ? 'hidden md:flex' : ''}`}>
      {/* QQ 群 */}
      <button
        type="button"
        aria-label="加入 QQ 群"
        onClick={() => { setMapOrbMenu(null); onOpenGroup(); }}
        className={`${control} text-[#0788C4] hover:bg-sky-50`}
        title="加入 QQ 群"
      >
        <QQIcon className="w-5 h-5" />
      </button>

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
