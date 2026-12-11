import AMapLoader from '@amap/amap-jsapi-loader';
import { useEffect, type RefObject } from 'react';
import { findMapCity, loadMapCityBoundaries } from '../../utils/mapCityBoundaries';
import { getLatLng } from '../../utils/mapGeometry';
import type { TimelineOverlayEntry } from '../../utils/timeline';

type MapClickEvent = { lnglat?: unknown };
type MapClickHandler = (event: MapClickEvent) => void;
type Layer = { setMap(map: null): void };
type TimelineLayer = Omit<TimelineOverlayEntry, 'overlay'> & {
  overlay: TimelineOverlayEntry['overlay'] & { destroy?: () => void };
};

type LifecycleMap = {
  getCenter(): { lng: number; lat: number };
  getZoom(): number;
  add(layers: unknown[]): void;
  on(event: 'moveend' | 'zoomend', handler: () => void): void;
  on(event: 'click', handler: MapClickHandler): void;
  off(event: 'click', handler: MapClickHandler): void;
  destroy(): void;
};

type MapSdk = {
  Map: new (container: HTMLDivElement | null, options: {
    center: number[]; zoom: number; viewMode: '2D'; mapStyle: string; features: string[]; lang: string;
  }) => LifecycleMap;
  OverlayGroup: new () => object;
};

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
  roadViewportCleanupRef: RefObject<(() => void) | null>;
  timelineOverlaysRef: RefObject<TimelineLayer[]>;
  mapKeyForPage: (signal: AbortSignal) => Promise<string>;
  setApiErrorNotification: (message: string) => void;
  onMapClick: (event: MapClickEvent, map: LifecycleMap) => void;
};

export function useMapLifecycle({
  gamePage, containerRef, mapRef, initialZoom, setMapInstance, setLoading, setCurrentCity, setZoomLevel,
  markerGroupRef, lineGroupRef, priorityCoverageRef, satelliteLayerRef, roadNetLayerRef,
  syncVisibleStopsRef, defaultMapClickHandlerRef, mapClickHandlerRef, roadViewportCleanupRef, timelineOverlaysRef,
  mapKeyForPage, setApiErrorNotification, onMapClick,
}: MapLifecycleOptions) {
  // The page owns a single map instance. Interactive values are read through refs.
  useEffect(() => {
    let map: LifecycleMap;
    let disposed = false;

    const configController = new AbortController();
    const configTimeout = window.setTimeout(() => configController.abort(), 2500);
    void mapKeyForPage(configController.signal).then(key => {
      window.clearTimeout(configTimeout);
      if (disposed) return null;
      return AMapLoader.load({
        key,
        version: '2.0',
        plugins: gamePage ? [] : ['AMap.Scale', 'AMap.ToolBar', 'AMap.Geocoder', 'AMap.Geolocation', 'AMap.Driving', 'AMap.Walking'],
      });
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

      map = new sdk.Map(containerRef.current, {
        center: initialCenter,
        zoom,
        viewMode: '2D',
        mapStyle: 'amap://styles/light',
        features: ['bg', 'point', 'road', 'building'],
        lang: 'zh_cn'
      });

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
      console.error('AMapLoader load error:', e);
      setLoading(false);
      setApiErrorNotification('公共高德地图服务暂时不可用，请稍后刷新。');
    });

    return () => {
      disposed = true;
      configController.abort();
      window.clearTimeout(configTimeout);
      if (map) {
        if (satelliteLayerRef.current) {
          try { satelliteLayerRef.current.setMap(null); } catch (e) {}
          satelliteLayerRef.current = null;
        }
        if (roadNetLayerRef.current) {
          try { roadNetLayerRef.current.setMap(null); } catch (e) {}
          roadNetLayerRef.current = null;
        }
        if (mapClickHandlerRef.current) map.off('click', mapClickHandlerRef.current);
        roadViewportCleanupRef.current?.();
        timelineOverlaysRef.current.forEach(entry => entry.overlay.destroy?.());
        timelineOverlaysRef.current = [];
        map.destroy();
        if (mapRef.current === map) mapRef.current = null;
      }
    };
  }, []);
}
