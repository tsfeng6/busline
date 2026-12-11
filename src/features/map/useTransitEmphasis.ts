import { useEffect, useRef, type RefObject } from 'react';
import { roadNetworkStyle } from '../../utils/mapPerformance';

type RoadOverlay = { setOptions(options: ReturnType<typeof roadNetworkStyle>): void };
type CommunityLayer = { setOptions(options: { strokeOpacity: number }): void };

export function useTransitEmphasis(
  foregroundTransit: boolean,
  thin: boolean,
  roadOverlays: RefObject<RoadOverlay[]>,
  communityRoutes: RefObject<CommunityLayer | null>,
) {
  const foregroundTransitRef = useRef(foregroundTransit);
  foregroundTransitRef.current = foregroundTransit;
  useEffect(() => {
    const paint = roadNetworkStyle(foregroundTransit, thin);
    for (const overlay of roadOverlays.current) overlay.setOptions(paint);
    communityRoutes.current?.setOptions({ strokeOpacity: paint.strokeOpacity });
  }, [foregroundTransit, thin, roadOverlays, communityRoutes]);
  return { foregroundTransit, foregroundTransitRef };
}
