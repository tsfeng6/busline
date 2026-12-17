import { useEffect, type Dispatch, type RefObject, type SetStateAction } from 'react';
import type { BusLine } from '../../types';
import type { GameHistoryItem, GameState, UnansweredQuestion } from '../../types/game';
import type { MapMode } from '../../types/map';
import type { Point, PublishedCity } from '../../utils/localTransit';
import type { GameMode } from '../../utils/offlineGame';
import type { RankedPuzzle } from '../../utils/rankedGame';
import type { LatLngPoint } from '../../utils/routeDrawingGraph';
import { loadGameCity } from '../../utils/publishedTransit';
import { contestRules, type ContestRules } from '../../utils/contestRules';
import { contestRouteColors } from '../../utils/contestRouteColors';
import type { AMapMap, AMapNamespace, AMapOverlay, AMapOverlayGroup } from '../../types/amap';

type GameOverlay = AMapOverlay;
type GameMapSdk = AMapNamespace;
type GameOverlayGroup = AMapOverlayGroup;
type ReviewMap = AMapMap;

type GameMapOptions = {
  gameHistory: GameHistoryItem[];
  reviewIndex: number;
  setReviewNetworkStatus: (status: string) => void;
  gameState: GameState;
  setGameHistory: Dispatch<SetStateAction<GameHistoryItem[]>>;
  showMinigameModal: boolean;
  mapInstance: ReviewMap | null;
  setCountyGameMask: (center?: Point, radius?: number) => void;
  setMapMode: (mode: MapMode) => void;
  reviewShowBasemap: boolean;
  setReviewHoveredStop: (name: string | null) => void;
  reviewShowStops: boolean;
  lineGroupRef: RefObject<GameOverlayGroup | null>;
  markerGroupRef: RefObject<GameOverlayGroup | null>;
  renderBusLine: (line: BusLine, sdk: GameMapSdk, map: ReviewMap, clear: boolean, markers: boolean, fit: boolean, color: string) => void;
  lineThickness: 'thick' | 'thin';
  gameCatalog: PublishedCity[];
  gameMode: GameMode | null;
  gameHints: { usedOnQuestion: number };
  gameRulesRef: RefObject<ContestRules | null>;
  currentGameQuestionRef: RefObject<UnansweredQuestion | null>;
  gameLoading: boolean;
  localGameDrawing: RankedPuzzle['drawing'] | null;
  gameAnswerPanelRef: RefObject<HTMLDivElement | null>;
  setAmapGameDrawing: (drawing: RankedPuzzle['drawing'] | null) => void;
  resetReviewMap: () => void;
};

export function useGameMap({
  gameHistory, reviewIndex, setReviewNetworkStatus, gameState, setGameHistory, showMinigameModal,
  mapInstance, setCountyGameMask, setMapMode, reviewShowBasemap, setReviewHoveredStop, reviewShowStops,
  lineGroupRef, markerGroupRef, renderBusLine, lineThickness, gameCatalog, gameMode, gameHints, gameRulesRef,
  currentGameQuestionRef, gameLoading, localGameDrawing, gameAnswerPanelRef, setAmapGameDrawing, resetReviewMap,
}: GameMapOptions) {
  const reviewItem = gameHistory[reviewIndex];
  useEffect(() => {
    setReviewNetworkStatus('');
    if (gameState !== 'review' || reviewItem?.mode !== 'city' || reviewItem.networkPaths) return;
    let active = true;
    setReviewNetworkStatus('正在读取复盘线网…');
    void Promise.all([loadGameCity(reviewItem.targetCity), import('../../utils/contestQuestions')]).then(([data, { createNetworkContestQuestion }]) => {
      if (!active) return;
      const { networkPaths, networkStops } = createNetworkContestQuestion('city', data, contestRules('city', ['fill']), [], '');
      setGameHistory(items => items.map(item => item === reviewItem ? { ...item, networkPaths, networkStops } : item));
    }).catch(() => {
      if (active) setReviewNetworkStatus('暂时无法读取复盘线网。');
    });
    return () => { active = false; };
  }, [gameState, reviewItem]);

  useEffect(() => {
    if (!showMinigameModal || gameState !== 'review') return;
    const item = gameHistory[reviewIndex];
    const AMap = (window as Window & { AMap?: GameMapSdk }).AMap;
    if (!item || !AMap || !mapInstance) return;

    setCountyGameMask(item.countyWindow?.center,item.countyWindow?.radius);
    setMapMode(reviewShowBasemap ? 'normal' : 'blank');
    resetReviewMap();

    if (item.mode === 'line' && item.lineInfos && item.lineInfos.length > 0) {
      const chosenLine = item.lineInfos[0];
      if (chosenLine.path?.length > 1) {
        lineGroupRef.current?.addOverlay(new AMap.Polyline({
          path: chosenLine.path, strokeColor: '#346DB3', strokeWeight: 7, showDir: true, lineJoin: 'round', lineCap: 'round', zIndex: 45,
        }));
      }
      const validStops = (chosenLine.via_stops || []).filter(st => st?.location);
      if (reviewShowStops && validStops.length > 2 && markerGroupRef.current) {
        const midStops = validStops.slice(1, validStops.length - 1);
        const stopMarkers = midStops.map(st => {
          const m = new AMap.CircleMarker({
            center: [st.location.lng, st.location.lat],
            radius: 5,
            fillColor: '#3b82f6',
            strokeColor: '#ffffff',
            strokeWeight: 1.5,
            bubble: true,
            zIndex: 65
          });
          if (st.name) {
            m.on('mouseover', () => setReviewHoveredStop(st.name));
            m.on('click', () => setReviewHoveredStop(st.name));
          }
          return m;
        });
        if (stopMarkers.length > 0) {
          markerGroupRef.current.addOverlays(stopMarkers);
        }
      }

      if (markerGroupRef.current) {
        const linePath = (chosenLine.path || []).map((point: Point | LatLngPoint): Point =>
          Array.isArray(point) ? point : [point.lng, point.lat]);
        const startPos: [number, number] | null = validStops.length > 0
          ? [validStops[0].location.lng, validStops[0].location.lat]
          : (linePath.length > 0 ? linePath[0] : null);
        const endPos: [number, number] | null = validStops.length > 1
          ? [validStops[validStops.length - 1].location.lng, validStops[validStops.length - 1].location.lat]
          : (linePath.length > 1 ? linePath[linePath.length - 1] : null);
        const isLoopOverlap = !!(
          startPos &&
          endPos &&
          Math.abs(startPos[0] - endPos[0]) < 1e-4 &&
          Math.abs(startPos[1] - endPos[1]) < 1e-4
        );
        const terminalMarkers: GameOverlay[] = [];
        if (startPos) {
          const sm = new AMap.CircleMarker({
            center: startPos,
            radius: isLoopOverlap ? 9.5 : 7.5,
            fillColor: '#16a34a',
            fillOpacity: 1,
            strokeColor: '#ffffff',
            strokeWeight: 2.2,
            bubble: true,
            zIndex: 90
          });
          if (validStops[0]?.name) {
            sm.on('mouseover', () => setReviewHoveredStop(`始发站：${validStops[0].name}`));
            sm.on('click', () => setReviewHoveredStop(`始发站：${validStops[0].name}`));
          }
          terminalMarkers.push(sm);
        }
        if (endPos) {
          const em = new AMap.CircleMarker({
            center: endPos,
            radius: isLoopOverlap ? 5.5 : 7.5,
            fillColor: '#ef4444',
            fillOpacity: 1,
            strokeColor: '#ffffff',
            strokeWeight: 2,
            bubble: true,
            zIndex: 92
          });
          const lastName = validStops[validStops.length - 1]?.name;
          if (lastName) {
            em.on('mouseover', () => setReviewHoveredStop(`终点站：${lastName}`));
            em.on('click', () => setReviewHoveredStop(`终点站：${lastName}`));
          }
          terminalMarkers.push(em);
        }
        if (terminalMarkers.length > 0) {
          markerGroupRef.current.addOverlays(terminalMarkers);
        }
      }
      const overlays = lineGroupRef.current?.getOverlays?.() || [];
      if (overlays.length > 0) {
        mapInstance.setFitView(overlays, false, [48, 170, 36, 36]);
      }
    } else if (item.mode === 'station' || item.mode === 'accessibility') {
      const lines = item.lineInfos ?? [];
      const colors = item.mode === 'accessibility' ? contestRouteColors(lines) : [];
      lines.forEach((info, index) => {
        renderBusLine(info, AMap, mapInstance, false, false, false, colors[index]);
      });
      if (reviewShowStops && item.networkStops && item.networkStops.length > 0 && markerGroupRef.current) {
        const otherMarkers = item.networkStops.map((st) => {
          const m = new AMap.CircleMarker({
            center: st.lngLat,
            radius: 4.5,
            fillColor: '#346DB3',
            strokeColor: '#ffffff',
            strokeWeight: 1.5,
            bubble: true,
            zIndex: 60
          });
          if (st.name) {
            m.on('mouseover', () => setReviewHoveredStop(st.name!));
            m.on('click', () => setReviewHoveredStop(st.name!));
          }
          return m;
        });
        markerGroupRef.current.addOverlays(otherMarkers);
      }
      if (item.targetPoint && markerGroupRef.current) {
        const tm = new AMap.CircleMarker({
          center: item.targetPoint.lngLat,
          radius: 10,
          fillColor: '#ef4444',
          strokeColor: '#ffffff',
          strokeWeight: 3,
          zIndex: 95
        });
        tm.on('mouseover', () => setReviewHoveredStop(`目标站：${item.targetPoint!.name}`));
        tm.on('click', () => setReviewHoveredStop(`目标站：${item.targetPoint!.name}`));
        markerGroupRef.current.addOverlay(tm);
      }
      const overlays = lineGroupRef.current?.getOverlays?.() || [];
      if (overlays.length > 0) {
        mapInstance.setFitView(overlays, false, [48, 170, 36, 36]);
      } else if (item.fallbackCenter) {
        mapInstance.setCenter(item.fallbackCenter);
        mapInstance.setZoom(14);
      }
    } else {
      if (item.networkPaths && item.networkPaths.length > 0 && lineGroupRef.current) {
        const netOverlay = new AMap.Polyline({
          path: item.networkPaths,
          strokeColor: '#346DB3',
          strokeWeight: lineThickness === 'thin' ? (item.mode === 'city' ? 2 : 2.5) : (item.mode === 'city' ? 3.2 : 3.8),
          strokeOpacity: 0.85,
          lineJoin: 'round',
          lineCap: 'round',
          isOutline: true,
          outlineColor: '#ffffff',
          borderWeight: 0.5,
          zIndex: 45
        });
        lineGroupRef.current.addOverlay(netOverlay);
        if (reviewShowStops && item.networkStops && item.networkStops.length > 0 && markerGroupRef.current) {
          const netStopMarkers = item.networkStops.map((st) => {
            const m = new AMap.CircleMarker({
              center: st.lngLat,
              radius: 3.5,
              fillColor: '#3b82f6',
              fillOpacity: 0.85,
              strokeColor: '#ffffff',
              strokeWeight: 1,
              bubble: true,
              zIndex: 60
            });
            if (st.name) {
              m.on('mouseover', () => setReviewHoveredStop(st.name!));
              m.on('click', () => setReviewHoveredStop(st.name!));
            }
            return m;
          });
          markerGroupRef.current.addOverlays(netStopMarkers);
        }
        if (item.mode === 'county' && item.countyWindow?.center && markerGroupRef.current) {
          const gov = new AMap.CircleMarker({
            center: item.countyWindow.center,
            radius: 9,
            fillColor: '#dc2626',
            fillOpacity: 1,
            strokeColor: '#ffffff',
            strokeWeight: 2.5,
            zIndex: 96,
          });
          gov.on('mouseover', () => setReviewHoveredStop(`县级政府：${item.targetCity}`));
          gov.on('click', () => setReviewHoveredStop(`县级政府：${item.targetCity}`));
          markerGroupRef.current.addOverlay(gov);
        }
        mapInstance.setFitView([netOverlay], false, [48, 170, 36, 36]);
      } else if (item.fallbackCenter) {
        mapInstance.setZoomAndCenter(13, item.fallbackCenter);
      } else if (item.targetCity) {
        try {
          const city = gameCatalog.find(c => c.city === item.targetCity);
          if (city) mapInstance.setZoomAndCenter(11, city.center);
        } catch {
          // Ignore AMap viewport reset error if map is unmounting
        }
      }
    }
  }, [showMinigameModal, gameState, reviewIndex, reviewShowBasemap, reviewShowStops, gameHistory, mapInstance, lineThickness]);

  const accessibilityMapRevealed = gameMode === 'accessibility' && gameHints.usedOnQuestion === 2;
  useEffect(() => {
    const rules = gameRulesRef.current;
    const question = currentGameQuestionRef.current;
    const AMap = (window as Window & { AMap?: GameMapSdk }).AMap;
    if (gameState !== 'playing' || gameLoading || !rules || !question || !AMap || !mapInstance || !localGameDrawing
      || (gameMode !== 'line' && gameMode !== 'station' && gameMode !== 'accessibility')) return;
    if (!rules.showBasemap && !accessibilityMapRevealed) return;
    let cancelled = false;
    let cleanup: (() => void) | undefined;
    void import('../../utils/contestMap').then(({ mountContestMap }) => {
      if (cancelled) return;
      const unmount = mountContestMap(mapInstance, AMap, question, gameMode, rules.showStops, gameAnswerPanelRef.current);
      if (!unmount) return;
      cleanup = unmount;
      setAmapGameDrawing(localGameDrawing);
    });
    return () => {
      cancelled = true;
      cleanup?.();
      setAmapGameDrawing(null);
    };
  }, [gameState, gameLoading, gameMode, accessibilityMapRevealed, localGameDrawing, mapInstance]);
}
