import { useEffect, type RefObject } from 'react';
import type { AMapEvent, AMapMap, AMapNamespace } from '../../types/amap';
import { findMapCity, loadMapCityBoundaries } from '../../utils/mapCityBoundaries';
import { getLatLng } from '../../utils/mapGeometry';
import { mapStartupMessage, type StartupStage } from './mapStartupError';
import { loadTencentMapSdk } from './tencentEngine/mapEngine';

type MapClickEvent = AMapEvent;
type MapClickHandler = (event: MapClickEvent) => void;
type Layer = { setMap(map: null): void };
type LifecycleMap = AMapMap;
type MapSdk = AMapNamespace;

type MapLifecycleOptions = {
  gamePage: boolean;
  containerRef: RefObject<HTMLDivElement | null>;
  mapRef: RefObject<LifecycleMap | null>;
  initialZoom: number;
  setMapInstance: (map: LifecycleMap) => void;
  setLoading: (loading: boolean) => void;
  setCurrentCity: (city: string) => void;
  setZoomLevel: (zoom: number) => void;
  markerGroupRef: RefObject<object | null>;
  lineGroupRef: RefObject<object | null>;
  priorityCoverageRef: RefObject<object | null>;
  satelliteLayerRef: RefObject<Layer | null>;
  roadNetLayerRef: RefObject<Layer | null>;
  syncVisibleStopsRef: RefObject<() => void>;
  defaultMapClickHandlerRef: RefObject<MapClickHandler | null>;
  mapClickHandlerRef: RefObject<MapClickHandler | null>;
  mapKeyForPage: (signal: AbortSignal) => Promise<string>;
  setApiErrorNotification: (message: string) => void;
  onMapClick: (event: MapClickEvent, map: LifecycleMap) => void;
};

export function useMapLifecycle({
  gamePage, containerRef, mapRef, initialZoom, setMapInstance, setLoading, setCurrentCity, setZoomLevel,
  markerGroupRef, lineGroupRef, priorityCoverageRef, satelliteLayerRef, roadNetLayerRef,
  syncVisibleStopsRef, defaultMapClickHandlerRef, mapClickHandlerRef,
  mapKeyForPage, setApiErrorNotification, onMapClick,
}: MapLifecycleOptions) {
  // The page owns a single map instance. Interactive values are read through refs.
  useEffect(() => {
    let map: LifecycleMap;
    let disposed = false;

    let stage: StartupStage = 'config';
    const configController = new AbortController();
    const configTimeout = window.setTimeout(() => configController.abort(), 12000);
    void mapKeyForPage(configController.signal).then(async key => {
      window.clearTimeout(configTimeout);
      if (disposed) return null;
      if (!key) throw Error('地图配置不可用');
      stage = 'sdk';
      const sdk = await loadTencentMapSdk(key);
      if (disposed) return null;
      window.AMap = sdk;
      return sdk;
    }).then((sdk: MapSdk | null) => {
      if (disposed || !sdk) return;
      const savedCenter = localStorage.getItem('map_center');
      let initialCenter = [116.331398, 39.717646];
      if (savedCenter) {
        try {
          initialCenter = JSON.parse(savedCenter);
          if (!Array.isArray(initialCenter) || initialCenter.length < 2) {
            initialCenter = [116.331398, 39.717646];
          }
        } catch (e) {
          console.error('Invalid saved map center', e);
        }
      }
      const savedZoom = localStorage.getItem('map_zoom');
      const zoom = savedZoom ? parseFloat(savedZoom) : initialZoom;

      stage = 'map';
      map = new sdk.Map(containerRef.current as HTMLElement, {
        center: initialCenter,
        zoom,
        viewMode: '2D',
        mapStyle: 'busline-light',
        features: ['bg', 'point', 'road', 'building'],
        lang: 'zh_cn'
      });

      stage = 'layers';
      mapRef.current = map;
      setMapInstance(map);

      let boundaries: Awaited<ReturnType<typeof loadMapCityBoundaries>> | undefined;
      const updateMapCity = () => {
        if (!boundaries) return;
        const city = findMapCity(boundaries, getLatLng(map.getCenter()));
        setCurrentCity(city?.name ?? '全国');
      };
      if (!gamePage) {
        void loadMapCityBoundaries().then(data => {
          if (disposed) return;
          boundaries = data;
          updateMapCity();
        }).catch(() => {});
      }
      // Initialize groups for high performance clearing/adding
      markerGroupRef.current = new sdk.OverlayGroup();
      lineGroupRef.current = new sdk.OverlayGroup();
      priorityCoverageRef.current = new sdk.OverlayGroup();
      map.add([markerGroupRef.current, lineGroupRef.current, priorityCoverageRef.current]);

      setLoading(false);

      const saveMapState = () => {
        if (gamePage || !map) return;
        const center = map.getCenter();
        const zoom = map.getZoom();
        localStorage.setItem('map_center', JSON.stringify([center.lng, center.lat]));
        localStorage.setItem('map_zoom', zoom.toString());
      };

      map.on('moveend', () => {
        syncVisibleStopsRef.current();
        updateMapCity();
        saveMapState();
      });

      map.on('zoomend', () => {
        syncVisibleStopsRef.current();
        updateMapCity();
        const newZoom = map.getZoom();
        setZoomLevel(newZoom);
        saveMapState();
      });

      const defaultClickHandler = (event: MapClickEvent) => onMapClick(event, map);
      defaultMapClickHandlerRef.current = defaultClickHandler;
      mapClickHandlerRef.current = defaultClickHandler;
      map.on('click', defaultClickHandler);
    }).catch(e => {
      if (disposed) return;
      window.clearTimeout(configTimeout);
      console.error('Tencent map engine init error:', stage, e);
      setLoading(false);
      setApiErrorNotification(mapStartupMessage(stage, e, configController.signal.aborted));
    });

    return () => {
      disposed = true;
      configController.abort();
      window.clearTimeout(configTimeout);
      if (map) {
        if (satelliteLayerRef.current) {
          try {
            satelliteLayerRef.current.setMap(null);
          } catch {
            // Ignore satellite layer detach error during map destroy
          }
          satelliteLayerRef.current = null;
        }
        if (roadNetLayerRef.current) {
          try {
            roadNetLayerRef.current.setMap(null);
          } catch {
            // Ignore roadNet layer detach error during map destroy
          }
          roadNetLayerRef.current = null;
        }
        if (mapClickHandlerRef.current) map.off('click', mapClickHandlerRef.current);
        map.destroy();
        if (mapRef.current === map) mapRef.current = null;
      }
    };
  }, []);
}
