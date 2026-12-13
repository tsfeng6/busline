import { useEffect, useRef, useState } from 'react';
import type { AMapMap, AMapOverlay, AMapOverlayGroup } from '../../types/amap';
import type { RouteComparison } from '../../types/editorReview';
import type { DraftPreview } from './RouteEditPanel';

export interface UseEditorMapOverlaysOptions {
  editorPage: boolean;
  reviewing: boolean;
  mapInstance: AMapMap | null;
}

export function useEditorMapOverlays({ editorPage, reviewing, mapInstance }: UseEditorMapOverlaysOptions) {
  const [reviewComparison, setReviewComparison] = useState<RouteComparison | null>(null);
  const [reviewView, setReviewView] = useState<'both' | 'before' | 'after'>('both');
  const [draftPreviews, setDraftPreviews] = useState<DraftPreview[]>([]);
  const draftPreviewGroupRef = useRef<AMapOverlayGroup | null>(null);
  const draftPreviewFitRef = useRef('');

  useEffect(() => {
    if (!editorPage) setDraftPreviews([]);
  }, [editorPage]);

  useEffect(() => {
    const map = mapInstance;
    const AMap = window.AMap;
    if (!map || !AMap) return;
    if (!draftPreviewGroupRef.current) {
      draftPreviewGroupRef.current = new AMap.OverlayGroup();
      map.add(draftPreviewGroupRef.current);
    }
    draftPreviewGroupRef.current.clearOverlays();
    draftPreviewFitRef.current = '';
    if (!draftPreviews.length) return;
    const overlays: AMapOverlay[] = [];
    const polylines: AMapOverlay[] = [];
    for (const preview of draftPreviews) {
      const path = preview.line.path || [];
      if (path.length < 2) continue;
      const polyline = new AMap.Polyline({
        path,
        strokeColor: preview.color,
        strokeWeight: 6,
        strokeOpacity: 0.95,
        isOutline: true,
        outlineColor: '#ffffff',
        borderWeight: 1.5,
        zIndex: 120,
        lineJoin: 'round',
        lineCap: 'round',
      });
      polylines.push(polyline);
      overlays.push(polyline);
      for (const stop of preview.line.via_stops || []) {
        overlays.push(new AMap.CircleMarker({
          center: [stop.location.lng, stop.location.lat],
          radius: 4,
          fillColor: preview.color,
          fillOpacity: 1,
          strokeColor: '#ffffff',
          strokeWeight: 1.5,
          zIndex: 121,
        }));
      }
    }
    draftPreviewGroupRef.current.addOverlays(overlays);
    const key = draftPreviews.map(preview => preview.id).join('|');
    if (key !== draftPreviewFitRef.current && polylines.length) {
      draftPreviewFitRef.current = key;
      map.setFitView(polylines, false, [60, 60, 160, 60]);
    }
  }, [draftPreviews, mapInstance]);

  useEffect(() => {
    const AMap = window.AMap;
    if (!reviewing || !reviewComparison || !mapInstance || !AMap) return;
    const info = new AMap.InfoWindow({ offset: new AMap.Pixel(0, -8) });
    const showPreviewInfo = (title: string, details: string, lnglat: unknown) => {
      const content = document.createElement('div');
      const heading = document.createElement('strong');
      const text = document.createElement('p');
      heading.textContent = title;
      text.textContent = details;
      content.append(heading, text);
      info.setContent(content);
      info.open(mapInstance, lnglat);
    };
    const versions = [
      { line: reviewComparison.old, color: '#AE6363', visible: reviewView !== 'after', previous: true },
      { line: reviewComparison.proposed, color: '#346DB3', visible: reviewView !== 'before', previous: false },
    ];
    const overlays = versions.flatMap(({ line, color, visible, previous }) => {
      if (!line || !visible || !line.path?.length) return [];
      const caption = previous ? '修改前' : '修改后';
      const path = new AMap.Polyline({
        path: line.path,
        strokeColor: color,
        strokeWeight: previous ? 8 : 5,
        strokeStyle: previous ? 'dashed' : 'solid',
        zIndex: previous ? 130 : 131,
        bubble: true,
      });
      path.on('click', event =>
        showPreviewInfo(line.name, `${caption} · 首末班 ${line.stime || '—'} / ${line.etime || '—'}`, event.lnglat));
      const stops = (line.via_stops ?? []).map(stop => {
        const center = [stop.location.lng, stop.location.lat];
        const marker = new AMap.CircleMarker({
          center,
          radius: previous ? 5 : 4,
          fillColor: color,
          strokeColor: '#fff',
          strokeWeight: 1,
          fillOpacity: 1,
          zIndex: 132,
          bubble: true,
        });
        marker.on('click', () => showPreviewInfo(stop.name, `${caption} · ${line.name}`, center));
        return marker;
      });
      return [path, ...stops];
    });
    if (!overlays.length) return;
    mapInstance.add(overlays);
    return () => { info.close(); mapInstance.remove(overlays); };
  }, [reviewing, reviewComparison, reviewView, mapInstance]);

  useEffect(() => {
    if (reviewComparison && !reviewComparison.proposed && reviewView === 'after') {
      setReviewView('both');
    }
  }, [reviewComparison, reviewView]);

  useEffect(() => {
    const AMap = window.AMap;
    if (!reviewing || !reviewComparison || !mapInstance || !AMap) return;
    const points = (reviewComparison.old?.path ?? []).concat(reviewComparison.proposed?.path ?? []);
    if (!points.length) return;
    const [west, south, east, north] = points.reduce(
      ([w, s, e, n], [lng, lat]) => [Math.min(w, lng), Math.min(s, lat), Math.max(e, lng), Math.max(n, lat)],
      [Infinity, Infinity, -Infinity, -Infinity],
    );
    mapInstance.setBounds(new AMap.Bounds([west, south], [east, north]), false, [58, 42, 38, 42]);
  }, [reviewing, reviewComparison, mapInstance]);

  return {
    reviewComparison,
    setReviewComparison,
    reviewView,
    setReviewView,
    draftPreviews,
    setDraftPreviews,
  };
}
