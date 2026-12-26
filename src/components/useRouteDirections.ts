import { cachedDirections, loadMapDirections } from '../utils/mapDirections';
import { useEffect, useState } from 'react';
import { routeEditRequest, type RouteDirection } from '../utils/routeEditClient';

export const directionKey = (direction: Pick<RouteDirection, 'id' | 'name'>) => direction.id || direction.name;

export function directionLabel(direction: RouteDirection) {
  return direction.startStop && direction.endStop ? `${direction.startStop} → ${direction.endStop}` : direction.name;
}

export function useRouteDirections(city?: string, name?: string, mapView = false) {
  const [result, setResult] = useState<{ key: string; directions?: RouteDirection[]; error?: string }>();
  const [revision, setRevision] = useState(0);
  const key = JSON.stringify([city, name, revision, mapView]);
  useEffect(() => {
    if (!city || city === '全国' || !name) return;
    const controller = new AbortController();
    const request = mapView
      ? loadMapDirections(city, name)
      : routeEditRequest<{ directions: RouteDirection[] }>(
        '/search/directions?' + new URLSearchParams({ city, name }), undefined, controller.signal,
      ).then(data => data.directions);
    request.then(directions => { if (!controller.signal.aborted) setResult({ key, directions }); })
      .catch(error => { if (!controller.signal.aborted) setResult({ key, error: error.message }); });
    return () => controller.abort();
  }, [city, name, key, mapView]);
  const cached = mapView && city && name ? cachedDirections(city, name) : undefined;
  return { ...(result?.key === key ? result : { directions: cached, error: undefined }), retry: () => setRevision(value => value + 1) };
}
