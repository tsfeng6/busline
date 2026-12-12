import { useEffect, useState } from 'react';
import type { MapMode, StationDisplayMode } from '../../types/map';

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
  return {
    mapMode, setMapMode, stationMode, setStationMode, showBaseMap, setShowBaseMap,
    useSatelliteMap, setUseSatelliteMap, showStations, setShowStations,
  };
}
