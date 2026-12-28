import { useEffect, useState } from 'react';
import type { MapMode, StationDisplayMode } from '../../types/map';
import { BUS_CATEGORIES, type BusCategory } from '../../utils/routeTags';

export type LineColorMode = 'category' | 'single';

export function useMapPreferences(gamePage: boolean, onStationMode: (mode: StationDisplayMode) => void) {
  const [mapMode, setMapMode] = useState<MapMode>(() => {
    const saved = localStorage.getItem('app_map_mode');
    if (saved === 'normal' || saved === 'satellite' || saved === 'blank') return saved;
    if (localStorage.getItem('app_use_satellite_map') === 'true') return 'satellite';
    if (localStorage.getItem('app_show_basemap') === 'false') return 'blank';
    return 'normal';
  });

  const [stationMode, setStationMode] = useState<StationDisplayMode>(() => {
    // Older clients persisted 'all' even when the user never opened the menu.
    const saved = localStorage.getItem('app_station_mode_v2');
    const legacy = localStorage.getItem('app_station_mode');
    if (saved === 'detail' || saved === 'all' || saved === 'terminal' || saved === 'none') return saved;
    if (legacy === 'terminal' || legacy === 'none' || legacy === 'detail') return legacy;
    if (localStorage.getItem('app_show_stations') === 'false') return 'none';
    return 'detail';
  });

  const [lineColorMode, setLineColorMode] = useState<LineColorMode>(() => {
    const saved = localStorage.getItem('app_line_color_mode');
    return saved === 'single' ? 'single' : 'category';
  });

  const [visibleCategories, setVisibleCategories] = useState<BusCategory[] | null>(() => {
    try {
      const raw = localStorage.getItem('app_visible_categories');
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return null;
      const valid = parsed.filter((c): c is BusCategory => (BUS_CATEGORIES as readonly string[]).includes(c));
      return valid.length > 0 && valid.length < BUS_CATEGORIES.length ? valid : null;
    } catch {
      return null;
    }
  });

  const showBaseMap = mapMode !== 'blank';
  const setShowBaseMap = (val: boolean | ((p: boolean) => boolean)) => {
    setMapMode(prev => {
      const nextBool = typeof val === 'function' ? val(prev !== 'blank') : val;
      return nextBool ? (prev === 'satellite' ? 'satellite' : 'normal') : 'blank';
    });
  };

  const useSatelliteMap = mapMode === 'satellite';
  const setUseSatelliteMap = (val: boolean | ((p: boolean) => boolean)) => {
    setMapMode(prev => {
      const nextBool = typeof val === 'function' ? val(prev === 'satellite') : val;
      return nextBool ? 'satellite' : 'normal';
    });
  };

  const showStations = stationMode !== 'none';
  const setShowStations = (val: boolean | ((p: boolean) => boolean)) => {
    setStationMode(prev => {
      const nextBool = typeof val === 'function' ? val(prev !== 'none') : val;
      return nextBool ? 'detail' : 'none';
    });
  };

  useEffect(() => {
    if (gamePage) return;
    localStorage.setItem('app_map_mode', mapMode);
    localStorage.setItem('app_show_basemap', String(mapMode !== 'blank'));
    localStorage.setItem('app_use_satellite_map', String(mapMode === 'satellite'));
  }, [gamePage, mapMode]);

  useEffect(() => {
    localStorage.setItem('app_station_mode_v2', stationMode);
    localStorage.setItem('app_show_stations', String(stationMode !== 'none'));
    onStationMode(stationMode);
  }, [stationMode]);

  useEffect(() => {
    if (gamePage) return;
    localStorage.setItem('app_line_color_mode', lineColorMode);
  }, [gamePage, lineColorMode]);

  useEffect(() => {
    if (gamePage) return;
    if (visibleCategories === null) localStorage.removeItem('app_visible_categories');
    else localStorage.setItem('app_visible_categories', JSON.stringify(visibleCategories));
  }, [gamePage, visibleCategories]);

  return {
    mapMode, setMapMode, stationMode, setStationMode, showBaseMap, setShowBaseMap,
    useSatelliteMap, setUseSatelliteMap, showStations, setShowStations,
    lineColorMode, setLineColorMode, visibleCategories, setVisibleCategories,
  };
}
