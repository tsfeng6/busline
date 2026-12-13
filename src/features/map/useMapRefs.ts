import { useRef } from 'react';
import type { ViewportRoute, ViewportTransitSelection } from '../../components/ViewportTransitLayer';
import type { BusLine } from '../../types';
import type { AMapEvent, AMapMap, AMapMarker, AMapNamespace, AMapOverlay, AMapOverlayGroup } from '../../types/amap';
import type { lazyStopMarker } from '../../utils/lazyStopMarker';
import type { DrawingGroup } from '../editor/useDrawingLayer';
import type { BaseTileLayer } from './useBaseMapLayers';

export function useMapRefs() {
  const mapRef = useRef<AMapMap | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const mapDockRef = useRef<HTMLElement>(null);
  const markerGroupRef = useRef<AMapOverlayGroup | null>(null);
  const lineGroupRef = useRef<AMapOverlayGroup | null>(null);
  const selectionMarkerRef = useRef<AMapMarker | null>(null);
  const geocoderRef = useRef<NonNullable<AMapNamespace['Geocoder']> extends new (...args: never[]) => infer R ? R | null : null>(null);
  const roadOverlaysRef = useRef<AMapOverlay[]>([]);
  const communityRoutesRef = useRef<AMapOverlay | null>(null);
  const roadStopMarkersRef = useRef<ReturnType<typeof lazyStopMarker>[]>([]);
  const activeRawMarkersRef = useRef<ReturnType<typeof lazyStopMarker>[]>([]);
  const roadStopsDataRef = useRef<Map<string, any>>(new Map());
  const activeBusLinePolylineRef = useRef<AMapOverlay | null>(null);
  const allMapStopsRef = useRef<Map<string, any>>(new Map());
  const fetchedLinesCache = useRef<Map<string, BusLine>>(new Map());
  const stopCountCacheRef = useRef<Map<string, number>>(new Map());
  const searchVersionRef = useRef<number>(0);
  const isClearedRef = useRef<boolean>(false);
  const selectedViewportRoutesRef = useRef<ViewportRoute[]>([]);
  const viewportSelectionRef = useRef<ViewportTransitSelection | null>(null);
  const mapClickHandlerRef = useRef<((e: AMapEvent) => void) | null>(null);
  const defaultMapClickHandlerRef = useRef<((e: AMapEvent) => void) | null>(null);
  const satelliteLayerRef = useRef<BaseTileLayer | null>(null);
  const roadNetLayerRef = useRef<BaseTileLayer | null>(null);
  const drawingGroupRef = useRef<DrawingGroup | null>(null);
  const countyMaskRef = useRef<AMapOverlay | null>(null);

  return {
    mapRef,
    containerRef,
    mapDockRef,
    markerGroupRef,
    lineGroupRef,
    selectionMarkerRef,
    geocoderRef,
    roadOverlaysRef,
    communityRoutesRef,
    roadStopMarkersRef,
    activeRawMarkersRef,
    roadStopsDataRef,
    activeBusLinePolylineRef,
    allMapStopsRef,
    fetchedLinesCache,
    stopCountCacheRef,
    searchVersionRef,
    isClearedRef,
    selectedViewportRoutesRef,
    viewportSelectionRef,
    mapClickHandlerRef,
    defaultMapClickHandlerRef,
    satelliteLayerRef,
    roadNetLayerRef,
    drawingGroupRef,
    countyMaskRef,
  };
}
