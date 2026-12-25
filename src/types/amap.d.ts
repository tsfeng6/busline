/**
 * Minimal ambient type declarations for AMap JS SDK v2 (`window.AMap`)
 * and security config (`window._AMapSecurityConfig`).
 */

export interface AMapLngLat {
  lng: number;
  lat: number;
  getLng(): number;
  getLat(): number;
}

export type AMapLngLatLike = [number, number] | AMapLngLat;

export interface AMapPixel {
  x: number;
  y: number;
  getX(): number;
  getY(): number;
}

export interface AMapSize {
  width: number;
  height: number;
  getWidth?(): number;
  getHeight?(): number;
}

export interface AMapBounds {
  getNorthEast(): AMapLngLat;
  getSouthWest(): AMapLngLat;
  contains(point: AMapLngLatLike): boolean;
}

export interface AMapEvent {
  lnglat: AMapLngLat;
  pixel?: AMapPixel;
  target?: AMapOverlay;
  data?: Record<string, unknown>;
  originEvent?: MouseEvent | PointerEvent | TouchEvent;
  stopPropagation?(): void;
  [key: string]: unknown;
}

export interface AMapOverlay {
  setMap(map: unknown): void;
  getMap?(): AMapMap | null;
  show(): void;
  hide(): void;
  setOptions(options: Record<string, unknown>): void;
  setExtData?(data: unknown): void;
  getExtData?<T = unknown>(): T;
  getCenter?(): AMapLngLat;
  setZIndex?(zIndex: number): void;
  on(event: string, handler: (event: AMapEvent) => void): void;
  off(event: string, handler: (event: AMapEvent) => void): void;
  getBounds?(): AMapBounds;
  setPath?(path: unknown): void;
}

export interface AMapMarker extends AMapOverlay {
  setContent(content: string | HTMLElement): void;
  setPosition(position: AMapLngLatLike): void;
  getPosition?(): AMapLngLat;
  setLabel?(label: { content?: string; offset?: AMapPixel; direction?: string }): void;
  setzIndex?(zIndex: number): void;
  setTop?(isTop: boolean): void;
}

export interface AMapOverlayGroup extends AMapOverlay {
  addOverlay(overlay: unknown): void;
  addOverlays(overlays: unknown[]): void;
  removeOverlay(overlay: unknown): void;
  removeOverlays(overlays: unknown[]): void;
  clearOverlays(): void;
  getOverlays(): AMapOverlay[];
  eachOverlay?(fn: (overlay: AMapOverlay) => void): void;
}

export interface AMapInfoWindow {
  open(map: unknown, position: unknown): void;
  close(): void;
  setContent(content: string | HTMLElement): void;
  setPosition?(position: AMapLngLatLike): void;
}

export interface AMapMassMarks {
  setMap(map: unknown): void;
  setData(data: unknown[]): void;
  setStyle?(style: unknown): void;
  setOpacity?(opacity: number): void;
  clear?(): void;
  on?(event: string, handler: (event: AMapEvent) => void): void;
  off?(event: string, handler: (event: AMapEvent) => void): void;
}

export interface AMapTileLayer {
  setMap(map: unknown): void;
  setOpacity(opacity: number): void;
  show?(): void;
  hide?(): void;
}

export interface AMapMap {
  getZoom(): number;
  setZoom(zoom: number, immediately?: boolean): void;
  zoomIn(): void;
  zoomOut(): void;
  getCenter(): AMapLngLat;
  setCenter(center: AMapLngLatLike, immediately?: boolean): void;
  setZoomAndCenter(zoom: number, center: AMapLngLatLike, immediately?: boolean): void;
  getBounds(): AMapBounds;
  setBounds(bounds: AMapBounds, immediately?: boolean, avoid?: number[]): void;
  setFitView(overlays?: unknown, immediately?: boolean, avoid?: number[], maxZoom?: number): void;
  getSize(): AMapSize;
  resize(): void;
  getContainer(): HTMLElement | null;
  getLayers(): AMapTileLayer[];
  setUnlabelledVector?(enabled: boolean): void;
  setFeatures(features: string[]): void;
  setMapStyle(style: string): void;
  setStatus(status: Record<string, unknown>): void;
  setDefaultCursor?(cursor: string): void;
  add(overlays: unknown): void;
  remove(overlays: unknown): void;
  getAllOverlays?(type?: string): AMapOverlay[];
  clearMap?(): void;
  destroy(): void;
  lngLatToContainer(lnglat: AMapLngLatLike): AMapPixel;
  containerToLngLat(pixel: AMapPixel): AMapLngLat;
  on(event: string, handler: (event: AMapEvent) => void): void;
  off(event: string, handler: (event: AMapEvent) => void): void;
  plugin?(plugins: string | string[], callback: () => void): void;
  getCity?(callback: (result: { province?: string; city?: string; district?: string; citycode?: string }) => void): void;
  [key: string]: unknown;
}

export interface AMapConstructor<T = AMapOverlay> {
  new (...args: unknown[]): T;
}

export interface AMapNamespace {
  Map: new (container: string | HTMLElement, options?: Record<string, unknown>) => AMapMap;
  Polyline: AMapConstructor<AMapOverlay>;
  Polygon: AMapConstructor<AMapOverlay>;
  Circle: AMapConstructor<AMapOverlay>;
  CircleMarker: AMapConstructor<AMapOverlay>;
  Marker: AMapConstructor<AMapMarker>;
  Text: AMapConstructor<AMapOverlay>;
  OverlayGroup: new (overlays?: unknown[]) => AMapOverlayGroup;
  InfoWindow: new (options?: Record<string, unknown>) => AMapInfoWindow;
  MassMarks: new (data: unknown[], options?: Record<string, unknown>) => AMapMassMarks;
  CustomLayer: new (canvas: HTMLCanvasElement, options?: Record<string, unknown>) => AMapTileLayer & { render?: () => void };
  Pixel: new (x: number, y: number) => AMapPixel;
  Size: new (width: number, height: number) => AMapSize;
  Bounds: new (southWest: AMapLngLatLike, northEast: AMapLngLatLike) => AMapBounds;
  LngLat: new (lng: number, lat: number) => AMapLngLat;
  TileLayer: AMapConstructor<AMapTileLayer> & {
    Satellite?: AMapConstructor<AMapTileLayer>;
    RoadNet?: AMapConstructor<AMapTileLayer>;
  };
  LineSearch?: new (options?: Record<string, unknown>) => {
    search(keyword: string, callback: (status: string, result: unknown) => void): void;
    searchById?(id: string, callback: (status: string, result: unknown) => void): void;
  };
  StationSearch?: new (options?: Record<string, unknown>) => {
    search(keyword: string, callback: (status: string, result: unknown) => void): void;
  };
  PlaceSearch?: new (options?: Record<string, unknown>) => {
    search(keyword: string, callback: (status: string, result: unknown) => void): void;
    searchNearBy?(keyword: string, center: AMapLngLatLike, radius: number, callback: (status: string, result: unknown) => void): void;
  };
  AutoComplete?: new (options?: Record<string, unknown>) => {
    search(keyword: string, callback: (status: string, result: unknown) => void): void;
  };
  Geocoder?: new (options?: Record<string, unknown>) => {
    getAddress(location: AMapLngLatLike, callback: (status: string, result: unknown) => void): void;
    getLocation?(address: string, callback: (status: string, result: unknown) => void): void;
  };
  Driving?: new (options?: Record<string, unknown>) => {
    search(
      origin: AMapLngLatLike,
      destination: AMapLngLatLike,
      callback: (status: string, result: unknown) => void,
    ): void;
    search(
      origin: AMapLngLatLike,
      destination: AMapLngLatLike,
      options: { waypoints?: AMapLngLatLike[] },
      callback: (status: string, result: unknown) => void,
    ): void;
  };
  DrivingPolicy: {
    LEAST_TIME: number;
    LEAST_FEE?: number;
    LEAST_DISTANCE?: number;
    REAL_TRAFFIC?: number;
    [key: string]: number | undefined;
  };
  CitySearch?: new () => {
    getLocalCity(callback: (status: string, result: unknown) => void): void;
  };
  Geolocation?: new (options?: Record<string, unknown>) => {
    getCurrentPosition(callback: (status: string, result: unknown) => void): void;
  };
  DistrictSearch?: new (options?: Record<string, unknown>) => {
    search(keyword: string, callback: (status: string, result: unknown) => void): void;
  };
  GeometryUtil?: {
    distance(p1: AMapLngLatLike, p2: AMapLngLatLike): number;
    distanceToSegment?(p: AMapLngLatLike, a: AMapLngLatLike, b: AMapLngLatLike): number;
    isPointInRing?(p: AMapLngLatLike, ring: AMapLngLatLike[]): boolean;
  };
  plugin(plugins: string | string[], callback: () => void): void;
  [key: string]: unknown;
}

export interface AMapSecurityConfig {
  securityJsCode?: string;
  serviceHost?: string;
}

declare global {
  interface Window {
    AMap?: AMapNamespace;
    _AMapSecurityConfig?: AMapSecurityConfig;
  }
}
