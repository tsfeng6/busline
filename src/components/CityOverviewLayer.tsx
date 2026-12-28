import { memo, useEffect, useRef } from 'react';
import { CITY_DETAIL_ZOOM, overviewTileLookup, validTileIndex } from '../utils/cityOverview';
import { BUS_CATEGORIES, BUS_CATEGORY_MAP_STYLES, type BusCategory } from '../utils/routeTags';
import { loadPublishedOverview } from '../utils/publishedTransit';

const EMPTY_TILE = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
const OVERVIEW_OPACITY = .8;
const SINGLE_COLOR_HEX = '#346DB3';
const SINGLE_COLOR_RGB: [number, number, number] = [52, 109, 179];

function hexToRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

const CATEGORY_PALETTE: [number, number, number][] = BUS_CATEGORIES.map((cat) => hexToRgb(BUS_CATEGORY_MAP_STYLES[cat].color));

export const CityOverviewLayer = memo(function CityOverviewLayer({
  map,
  enabled,
  detailReady,
  subdued = false,
  monochrome = false,
  visibleCategories = null,
}: {
  map: any;
  enabled: boolean;
  detailReady: boolean;
  subdued?: boolean;
  monochrome?: boolean;
  visibleCategories?: BusCategory[] | null;
}) {
  const layerRef = useRef<any>(null);
  const opacity = useRef(OVERVIEW_OPACITY);
  const detail = useRef(detailReady);
  const customStyle = monochrome || Boolean(visibleCategories);
  const customRef = useRef(customStyle);
  const monoRef = useRef(monochrome);
  const categoriesRef = useRef(visibleCategories);
  const target = subdued ? .2 : OVERVIEW_OPACITY;
  const overviewOpacity = useRef(target);
  overviewOpacity.current = target;
  detail.current = detailReady;
  customRef.current = customStyle;
  monoRef.current = monochrome;
  categoriesRef.current = visibleCategories;

  const applyStyle = (layer: any) => {
    if (!layer) return;
    const cats = categoriesRef.current;
    if (cats && cats.length > 0 && cats.length < BUS_CATEGORIES.length) {
      const allowed = BUS_CATEGORIES.map((c) => cats.includes(c));
      layer.setTintColor?.(null);
      layer.setCategoryFilter?.({
        palette: CATEGORY_PALETTE,
        allowed,
        tint: monoRef.current ? SINGLE_COLOR_RGB : undefined,
      });
    } else {
      layer.setCategoryFilter?.(null);
      layer.setTintColor?.(monoRef.current ? SINGLE_COLOR_HEX : null);
    }
  };

  useEffect(() => {
    applyStyle(layerRef.current);
  }, [monochrome, visibleCategories]);

  useEffect(() => {
    const layer = layerRef.current;
    if (!layer) return;
    const zoom = map?.getZoom?.() ?? 0;
    const hideForDetail = detailReady && (customStyle ? zoom >= 9 : zoom >= CITY_DETAIL_ZOOM);
    if (!hideForDetail) {
      opacity.current = target;
      layer.show?.();
      layer.setOpacity(opacity.current);
      return;
    }
    const from = opacity.current;
    if (!from) return;
    let frame: number;
    const start = performance.now();
    const fade = (now: number) => {
      const remaining = Math.max(0, 1 - (now - start) / 140);
      opacity.current = remaining * from;
      layer.setOpacity(opacity.current);
      if (remaining > 0) frame = requestAnimationFrame(fade);
    };
    frame = requestAnimationFrame(fade);
    return () => cancelAnimationFrame(frame);
  }, [detailReady, map, target, customStyle]);

  useEffect(() => {
    const AMap = window.AMap;
    if (!map || !enabled || !AMap?.TileLayer) return;
    let disposed = false;
    let layer: any;
    const syncZoomVisibility = () => {
      if (!layer || disposed) return;
      const minZoom = customRef.current ? 9 : CITY_DETAIL_ZOOM;
      if ((map.getZoom?.() ?? 0) < minZoom && opacity.current === 0) {
        opacity.current = overviewOpacity.current;
        layer.show?.();
        layer.setOpacity(opacity.current);
      }
    };
    map.on?.('zoomend', syncZoomVisibility);
    map.on?.('resize', syncZoomVisibility);
    void loadPublishedOverview().then(data => {
      if (disposed || data.schemaVersion !== 3 || !validTileIndex(data.tiles)) return;
      const index = data.tiles;
      const version = overviewTileLookup(index);
      const minZoom = customRef.current ? 9 : CITY_DETAIL_ZOOM;
      const hideForDetail = detail.current && (map.getZoom?.() ?? 0) >= minZoom;
      opacity.current = hideForDetail ? 0 : overviewOpacity.current;
      layer = new AMap.TileLayer({
        getTileUrl(x: number, y: number, z: number) {
          const key = `${z}/${x}/${y}`;
          const digest = version(z, x, y);
          return digest === undefined ? EMPTY_TILE : `${import.meta.env.BASE_URL}city-data/v2/${index.base}/${key}.png?v=${digest}&q=hd2`;
        },
        tileSize: 256,
        zooms: [2, 30],
        dataZooms: [index.minZoom, index.maxZoom],
        zIndex: 4,
        opacity: opacity.current,
      });
      layerRef.current = layer;
      applyStyle(layer);
      map.add(layer);
    }).catch(() => {});
    return () => {
      disposed = true;
      map.off?.('zoomend', syncZoomVisibility);
      map.off?.('resize', syncZoomVisibility);
      if (layer) map.remove(layer);
      if (layerRef.current === layer) layerRef.current = null;
    };
  }, [map, enabled]);
  return null;
});
