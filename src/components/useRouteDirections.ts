import { useEffect, useState } from 'react';
import { routeEditRequest, type RouteDirection } from '../utils/routeEditClient';

export const directionKey = (direction: Pick<RouteDirection, 'id' | 'name'>) => direction.id || direction.name;

export function directionLabel(direction: RouteDirection) {
  return direction.startStop && direction.endStop ? `${direction.startStop} → ${direction.endStop}` : direction.name;
}

export function useRouteDirections(city?: string, name?: string) {
  const [result, setResult] = useState<{ key: string; directions?: RouteDirection[]; error?: string }>();
  const [revision, setRevision] = useState(0);
  const key = JSON.stringify([city, name, revision]);
  useEffect(() => {
    if (!city || city === '全国' || !name) return;
    const controller = new AbortController();
    const query = new URLSearchParams({ city, name });
    routeEditRequest<{ directions: RouteDirection[] }>('/search/directions?' + query, undefined, controller.signal)
      .then(data => { if (!controller.signal.aborted) setResult({ key, directions: data.directions }); })
      .catch(error => { if (!controller.signal.aborted) setResult({ key, error: error.message }); });
    return () => controller.abort();
  }, [city, name, key]);
  return { ...(result?.key === key ? result : undefined), retry: () => setRevision(value => value + 1) };
}
