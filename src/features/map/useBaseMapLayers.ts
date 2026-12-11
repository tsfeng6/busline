import { useEffect, type RefObject } from 'react';
import type { GameState } from '../../types/game';
import type { GameMode } from '../../utils/offlineGame';

type BaseMap = {
  getLayers(): { setOpacity(value: number): void }[];
  setFeatures(features: string[]): void;
  setMapStyle(style: string): void;
};
export type BaseTileLayer = { setMap(map: BaseMap | null): void };
type TileLayerConstructor = new (options: { zIndex: number }) => BaseTileLayer;
type BaseMapSdk = { TileLayer?: { Satellite?: TileLayerConstructor; RoadNet?: TileLayerConstructor } };

type BaseMapOptions = {
  mapInstance: BaseMap | null;
  showBaseMap: boolean;
  useSatelliteMap: boolean;
  gamePage: boolean;
  gameState: GameState;
  gameMode: GameMode | null;
  satelliteLayerRef: RefObject<BaseTileLayer | null>;
  roadNetLayerRef: RefObject<BaseTileLayer | null>;
};

export function useBaseMapLayers({
  mapInstance, showBaseMap, useSatelliteMap, gamePage, gameState, gameMode, satelliteLayerRef, roadNetLayerRef,
}: BaseMapOptions) {
  useEffect(() => {
    if (!mapInstance) return;
    try {
      const AMap = (window as Window & { AMap?: BaseMapSdk }).AMap;
      const layers = mapInstance.getLayers();

      if (AMap && AMap.TileLayer) {
        if (!satelliteLayerRef.current && AMap.TileLayer.Satellite) {
          satelliteLayerRef.current = new AMap.TileLayer.Satellite({ zIndex: 1 });
        }
        if (!roadNetLayerRef.current && AMap.TileLayer.RoadNet) {
          roadNetLayerRef.current = new AMap.TileLayer.RoadNet({ zIndex: 2 });
        }
      }

      const satLayer = satelliteLayerRef.current;
      const roadNetLayer = roadNetLayerRef.current;

      if (!showBaseMap) {
        // Completely hidden: hide satellite, hide vector tiles
        if (satLayer) {
          try { satLayer.setMap(null); } catch (e) {}
        }
        if (roadNetLayer) {
          try { roadNetLayer.setMap(null); } catch (e) {}
        }
        if (layers[0]) layers[0].setOpacity(0);
        mapInstance.setFeatures([]);
        mapInstance.setMapStyle('amap://styles/whitesmoke');
      } else if (useSatelliteMap) {
        // Satellite mode: show satellite and roadnet layers
        if (layers[0]) layers[0].setOpacity(0);
        mapInstance.setFeatures([]);
        if (satLayer) {
          try { satLayer.setMap(mapInstance); } catch (e) {}
        }
        if (roadNetLayer) {
          try { roadNetLayer.setMap(mapInstance); } catch (e) {}
        }
      } else {
        // Standard vector base map
        if (satLayer) {
          try { satLayer.setMap(null); } catch (e) {}
        }
        if (roadNetLayer) {
          try { roadNetLayer.setMap(null); } catch (e) {}
        }
        if (layers[0]) layers[0].setOpacity(1);
        const hideMapLabels = gamePage && gameState === 'playing' && gameMode !== 'accessibility';
        mapInstance.setFeatures(hideMapLabels ? ['bg', 'road', 'building'] : ['bg', 'point', 'road', 'building']);
        mapInstance.setMapStyle('amap://styles/light');
      }
    } catch (e) {
      // Ignore errors if map is being destroyed
    }
  }, [showBaseMap, useSatelliteMap, mapInstance, gamePage, gameState, gameMode, satelliteLayerRef, roadNetLayerRef]);
}
