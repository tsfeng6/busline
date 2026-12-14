import * as maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import {
  buildBasemapStyle,
  DEFAULT_TILES_BASE_URL,
  type BasemapProvider,
} from '../../../map/basemapStyle';
import { initPmtilesProtocol } from '../../../map/initPmtiles';
import type {
  AMapBounds,
  AMapEvent,
  AMapInfoWindow,
  AMapLngLat,
  AMapLngLatLike,
  AMapMap,
  AMapMarker,
  AMapMassMarks,
  AMapNamespace,
  AMapOverlay,
  AMapOverlayGroup,
  AMapPixel,
  AMapTileLayer,
} from '../../../types/amap';
import {
  extractPair,
  gcj02ToWgs84,
  haversineMeters,
  pointInRing,
  TdtBounds,
  TdtLngLat,
  TdtPixel,
  TdtSize,
  wgs84ToGcj02,
} from './coords';
import {
  setTiandituBrowserTk,
  TdtDistrictSearch,
  TdtDriving,
  TdtGeocoder,
  TdtGeolocation,
  TdtPlaceSearch,
  TdtStationSearch,
  TdtWalking,
} from './services';

const ZOOM_OFFSET = 1;

function attachSatelliteLayers(ml: maplibregl.Map, tk: string) {
  if (!tk) return;
  const tdtUrls = (layer: string) =>
    [0, 1, 2, 3, 4, 5, 6, 7].map(
      s =>
        `https://t${s}.tianditu.gov.cn/${layer}_w/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=${layer}&STYLE=default&TILEMATRIXSET=w&FORMAT=tiles&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}&tk=${encodeURIComponent(tk)}`,
    );
  if (!ml.getSource('tdt_img')) {
    ml.addSource('tdt_img', { type: 'raster', tiles: tdtUrls('img'), tileSize: 384, maxzoom: 18 });
  }
  if (!ml.getSource('tdt_cia')) {
    ml.addSource('tdt_cia', { type: 'raster', tiles: tdtUrls('cia'), tileSize: 384, maxzoom: 18 });
  }
  if (!ml.getLayer('tdt_img')) {
    ml.addLayer({ id: 'tdt_img', type: 'raster', source: 'tdt_img', layout: { visibility: 'none' }, paint: { 'raster-opacity': 1 } });
  }
  if (!ml.getLayer('tdt_cia')) {
    ml.addLayer({ id: 'tdt_cia', type: 'raster', source: 'tdt_cia', layout: { visibility: 'none' }, paint: { 'raster-opacity': 1 } });
  }
}

type EventHandler = (event: AMapEvent) => void;

class EventEmitter {
  private listeners = new Map<string, Set<EventHandler>>();
  on(event: string, handler: EventHandler) {
    let set = this.listeners.get(event);
    if (!set) {
      set = new Set();
      this.listeners.set(event, set);
    }
    set.add(handler);
  }
  off(event: string, handler: EventHandler) {
    this.listeners.get(event)?.delete(handler);
  }
  emit(event: string, payload: AMapEvent) {
    const set = this.listeners.get(event);
    if (!set) return;
    for (const handler of [...set]) handler(payload);
  }
  hasListeners(event: string): boolean {
    return (this.listeners.get(event)?.size ?? 0) > 0;
  }
}

function flattenPoints(input: unknown): [number, number][] {
  if (!Array.isArray(input)) return [];
  if (input.length === 2 && typeof input[0] === 'number' && typeof input[1] === 'number') {
    return [[input[0], input[1]]];
  }
  const out: [number, number][] = [];
  for (const item of input) {
    const pair = extractPair(item as AMapLngLatLike);
    if (pair) out.push(pair);
    else if (Array.isArray(item)) out.push(...flattenPoints(item));
  }
  return out;
}

function boundsFromPoints(points: [number, number][]): TdtBounds | undefined {
  if (!points.length) return undefined;
  let minLng = Infinity;
  let minLat = Infinity;
  let maxLng = -Infinity;
  let maxLat = -Infinity;
  for (const [lng, lat] of points) {
    if (lng < minLng) minLng = lng;
    if (lng > maxLng) maxLng = lng;
    if (lat < minLat) minLat = lat;
    if (lat > maxLat) maxLat = lat;
  }
  return new TdtBounds([minLng, minLat], [maxLng, maxLat]);
}

function pointToSegmentDistSq(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return (px - ax) ** 2 + (py - ay) ** 2;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq));
  const cx = ax + t * dx;
  const cy = ay + t * dy;
  return (px - cx) ** 2 + (py - cy) ** 2;
}

abstract class BaseVectorOverlay extends EventEmitter implements AMapOverlay {
  protected map: TdtMap | null = null;
  protected visible = true;
  protected extData: unknown = undefined;
  options: Record<string, unknown>;
  zIndex = 10;

  constructor(options: Record<string, unknown> = {}) {
    super();
    this.options = { ...options };
    if (typeof options.zIndex === 'number') this.zIndex = options.zIndex;
    if (options.extData !== undefined) this.extData = options.extData;
    if (options.visible === false) this.visible = false;
  }

  setMap(map: unknown) {
    const next = map instanceof TdtMap ? map : null;
    if (this.map === next) return;
    if (this.map) this.map._removeVectorOverlay(this);
    this.map = next;
    if (this.map) this.map._addVectorOverlay(this);
  }
  getMap() { return this.map; }
  show() { this.visible = true; this.map?._scheduleVectorDraw(); }
  hide() { this.visible = false; this.map?._scheduleVectorDraw(); }
  isVisible() { return this.visible; }
  setOptions(opts: Record<string, unknown>) {
    this.options = { ...this.options, ...opts };
    if (typeof opts.zIndex === 'number') this.zIndex = opts.zIndex;
    if (opts.extData !== undefined) this.extData = opts.extData;
    this.map?._scheduleVectorDraw();
  }
  setZIndex(z: number) { this.zIndex = z; this.map?._scheduleVectorDraw(); }
  setExtData(data: unknown) { this.extData = data; }
  getExtData<T = unknown>(): T { return this.extData as T; }
  abstract draw(ctx: CanvasRenderingContext2D, map: TdtMap): void;
  hitTest(_px: number, _py: number, _map: TdtMap): boolean { return false; }
  getBounds(): AMapBounds { return new TdtBounds([0, 0], [0, 0]); }
  hasValidBounds(): boolean { return false; }
}

class TdtPolyline extends BaseVectorOverlay {
  private path: [number, number][] = [];
  constructor(options: Record<string, unknown> = {}) {
    super(options);
    if (options.path) this.path = flattenPoints(options.path);
    if (options.map instanceof TdtMap) this.setMap(options.map);
  }
  setPath(path: unknown) {
    this.path = flattenPoints(path);
    this.map?._scheduleVectorDraw();
  }
  getPath() { return this.path.map(([lng, lat]) => new TdtLngLat(lng, lat)); }
  override setOptions(opts: Record<string, unknown>) {
    if (opts.path) this.path = flattenPoints(opts.path);
    super.setOptions(opts);
  }
  override getBounds() { return boundsFromPoints(this.path) ?? new TdtBounds([0, 0], [0, 0]); }
  override hasValidBounds() { return this.path.length > 0; }

  draw(ctx: CanvasRenderingContext2D, map: TdtMap) {
    if (!this.visible || this.path.length < 2) return;
    const pts = this.path.map(p => map._projectGcj(p));
    const strokeColor = String(this.options.strokeColor || '#2563eb');
    const strokeWeight = Number(this.options.strokeWeight ?? 4);
    const strokeOpacity = Number(this.options.strokeOpacity ?? 1);
    const isDashed = this.options.strokeStyle === 'dashed' || Array.isArray(this.options.strokeDasharray);
    const dash = Array.isArray(this.options.strokeDasharray)
      ? (this.options.strokeDasharray as number[])
      : isDashed ? [8, 6] : [];

    ctx.save();
    ctx.lineCap = (this.options.lineCap as CanvasLineCap) || 'round';
    ctx.lineJoin = (this.options.lineJoin as CanvasLineJoin) || 'round';

    const trace = () => {
      ctx.beginPath();
      ctx.moveTo(pts[0][0], pts[0][1]);
      for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
    };

    if (this.options.isOutline) {
      const bw = Number(this.options.borderWeight ?? 2);
      ctx.globalAlpha = strokeOpacity;
      ctx.strokeStyle = String(this.options.outlineColor || '#ffffff');
      ctx.lineWidth = strokeWeight + bw * 2;
      ctx.setLineDash([]);
      trace();
      ctx.stroke();
    }

    ctx.globalAlpha = strokeOpacity;
    ctx.strokeStyle = strokeColor;
    ctx.lineWidth = strokeWeight;
    ctx.setLineDash(dash);
    trace();
    ctx.stroke();

    if (this.options.showDir && strokeWeight >= 4) {
      ctx.setLineDash([]);
      ctx.strokeStyle = 'rgba(255,255,255,0.92)';
      ctx.lineWidth = Math.max(1.4, strokeWeight * 0.28);
      const spacing = Math.max(36, strokeWeight * 7);
      let carry = spacing * 0.5;
      for (let i = 1; i < pts.length; i++) {
        const [ax, ay] = pts[i - 1];
        const [bx, by] = pts[i];
        const segLen = Math.hypot(bx - ax, by - ay);
        if (segLen < 1) continue;
        const angle = Math.atan2(by - ay, bx - ax);
        let d = carry;
        while (d <= segLen) {
          const t = d / segLen;
          const x = ax + (bx - ax) * t;
          const y = ay + (by - ay) * t;
          const sz = Math.max(3, strokeWeight * 0.42);
          ctx.save();
          ctx.translate(x, y);
          ctx.rotate(angle);
          ctx.beginPath();
          ctx.moveTo(-sz, -sz * 0.75);
          ctx.lineTo(sz * 0.4, 0);
          ctx.lineTo(-sz, sz * 0.75);
          ctx.stroke();
          ctx.restore();
          d += spacing;
        }
        carry = d - segLen;
      }
    }
    ctx.restore();
  }

  override hitTest(px: number, py: number, map: TdtMap): boolean {
    if (!this.visible || this.path.length < 2) return false;
    if (!this.hasListeners('click') && !this.hasListeners('mouseover') && !this.hasListeners('mouseout')) return false;
    const threshold = Math.max(7, Number(this.options.strokeWeight ?? 4) / 2 + 4);
    const threshSq = threshold * threshold;
    let prev = map._projectGcj(this.path[0]);
    for (let i = 1; i < this.path.length; i++) {
      const cur = map._projectGcj(this.path[i]);
      if (pointToSegmentDistSq(px, py, prev[0], prev[1], cur[0], cur[1]) <= threshSq) return true;
      prev = cur;
    }
    return false;
  }
}

class TdtPolygon extends BaseVectorOverlay {
  private rings: [number, number][][] = [];
  constructor(options: Record<string, unknown> = {}) {
    super(options);
    if (options.path) this.parsePath(options.path);
    if (options.map instanceof TdtMap) this.setMap(options.map);
  }
  private parsePath(raw: unknown) {
    if (!Array.isArray(raw) || !raw.length) { this.rings = []; return; }
    // Check if nested rings (array of rings) or single ring (array of points)
    const first = raw[0];
    if (Array.isArray(first) && first.length > 0 && Array.isArray(first[0])) {
      this.rings = (raw as unknown[]).map(r => flattenPoints(r)).filter(r => r.length >= 3);
    } else {
      const single = flattenPoints(raw);
      this.rings = single.length >= 3 ? [single] : [];
    }
  }
  setPath(path: unknown) {
    this.parsePath(path);
    this.map?._scheduleVectorDraw();
  }
  override getBounds() { return boundsFromPoints(this.rings.flat()) ?? new TdtBounds([0, 0], [0, 0]); }
  override hasValidBounds() { return this.rings.length > 0; }

  draw(ctx: CanvasRenderingContext2D, map: TdtMap) {
    if (!this.visible || !this.rings.length) return;
    ctx.save();
    ctx.beginPath();
    for (const ring of this.rings) {
      const pts = ring.map(p => map._projectGcj(p));
      if (pts.length < 3) continue;
      ctx.moveTo(pts[0][0], pts[0][1]);
      for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
      ctx.closePath();
    }
    const fillOpacity = Number(this.options.fillOpacity ?? 0.3);
    if (fillOpacity > 0 && this.options.fillColor) {
      ctx.globalAlpha = fillOpacity;
      ctx.fillStyle = String(this.options.fillColor);
      ctx.fill('evenodd');
    }
    const strokeWeight = Number(this.options.strokeWeight ?? 1);
    const strokeOpacity = Number(this.options.strokeOpacity ?? 1);
    if (strokeWeight > 0 && strokeOpacity > 0 && this.options.strokeColor) {
      ctx.globalAlpha = strokeOpacity;
      ctx.strokeStyle = String(this.options.strokeColor);
      ctx.lineWidth = strokeWeight;
      ctx.stroke();
    }
    ctx.restore();
  }
}

class TdtCircleMarker extends BaseVectorOverlay {
  private center: [number, number] | null = null;
  constructor(options: Record<string, unknown> = {}) {
    super(options);
    this.center = extractPair(options.center as AMapLngLatLike);
    if (options.map instanceof TdtMap) this.setMap(options.map);
  }
  getCenter() {
    return this.center ? new TdtLngLat(this.center[0], this.center[1]) : new TdtLngLat(0, 0);
  }
  setCenter(center: AMapLngLatLike) {
    this.center = extractPair(center);
    this.map?._scheduleVectorDraw();
  }
  override setOptions(opts: Record<string, unknown>) {
    if (opts.center) this.center = extractPair(opts.center as AMapLngLatLike);
    super.setOptions(opts);
  }
  override getBounds() { return (this.center ? boundsFromPoints([this.center]) : undefined) ?? new TdtBounds([0, 0], [0, 0]); }
  override hasValidBounds() { return this.center !== null; }

  draw(ctx: CanvasRenderingContext2D, map: TdtMap) {
    if (!this.visible || !this.center) return;
    const [x, y] = map._projectGcj(this.center);
    const radius = Number(this.options.radius ?? 6);
    const fillOpacity = Number(this.options.fillOpacity ?? 1);
    const strokeWeight = Number(this.options.strokeWeight ?? 1);
    const strokeOpacity = Number(this.options.strokeOpacity ?? 1);

    ctx.save();
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    if (fillOpacity > 0) {
      ctx.globalAlpha = fillOpacity;
      ctx.fillStyle = String(this.options.fillColor || '#2563eb');
      ctx.fill();
    }
    if (strokeWeight > 0 && strokeOpacity > 0) {
      ctx.globalAlpha = strokeOpacity;
      ctx.strokeStyle = String(this.options.strokeColor || '#ffffff');
      ctx.lineWidth = strokeWeight;
      ctx.stroke();
    }
    ctx.restore();
  }

  override hitTest(px: number, py: number, map: TdtMap): boolean {
    if (!this.visible || !this.center) return false;
    if (!this.hasListeners('click') && !this.hasListeners('mouseover') && !this.hasListeners('mouseout')) return false;
    const [x, y] = map._projectGcj(this.center);
    const r = Number(this.options.radius ?? 6) + 5;
    return (px - x) ** 2 + (py - y) ** 2 <= r * r;
  }
}

class TdtMarker extends EventEmitter implements AMapMarker {
  private map: TdtMap | null = null;
  private mlMarker: maplibregl.Marker | null = null;
  private el: HTMLDivElement;
  private labelEl: HTMLDivElement | null = null;
  private pos: [number, number] = [0, 0];
  private visible = true;
  private extData: unknown = undefined;
  private options: Record<string, unknown>;

  constructor(options: Record<string, unknown> = {}) {
    super();
    this.options = { ...options };
    this.el = document.createElement('div');
    this.el.style.cursor = typeof options.cursor === 'string' ? options.cursor : 'pointer';
    if (typeof options.zIndex === 'number') this.el.style.zIndex = String(options.zIndex);
    const pair = extractPair(options.position as AMapLngLatLike);
    if (pair) this.pos = pair;
    if (options.extData !== undefined) this.extData = options.extData;
    if (options.content) {
      this.setContent(options.content as string | HTMLElement);
    } else if (typeof options.text === 'string') {
      this.el.textContent = options.text;
    } else {
      this.el.innerHTML = '<div style="width:12px;height:12px;border-radius:9999px;background:#2563eb;border:2px solid #fff;box-shadow:0 1px 4px rgba(0,0,0,0.35);"></div>';
    }
    if (options.label && typeof options.label === 'object') {
      this.setLabel(options.label as { content?: string; offset?: AMapPixel; direction?: string });
    }
    this.el.addEventListener('click', e => {
      if (this.options.bubble !== true) e.stopPropagation();
      this.emit('click', {
        lnglat: new TdtLngLat(this.pos[0], this.pos[1]),
        target: this,
        originEvent: e,
        stopPropagation: () => e.stopPropagation(),
      });
    });
    this.el.addEventListener('mouseenter', e => {
      this.emit('mouseover', { lnglat: new TdtLngLat(this.pos[0], this.pos[1]), target: this, originEvent: e });
    });
    this.el.addEventListener('mouseleave', e => {
      this.emit('mouseout', { lnglat: new TdtLngLat(this.pos[0], this.pos[1]), target: this, originEvent: e });
    });
    if (options.map instanceof TdtMap) this.setMap(options.map);
  }

  private resolveAnchor(): maplibregl.PositionAnchor {
    const a = String(this.options.anchor || 'center');
    const map: Record<string, maplibregl.PositionAnchor> = {
      'top-left': 'top-left',
      'top-center': 'top',
      'top-right': 'top-right',
      'middle-left': 'left',
      'center': 'center',
      'middle-right': 'right',
      'bottom-left': 'bottom-left',
      'bottom-center': 'bottom',
      'bottom-right': 'bottom-right',
    };
    return map[a] || 'center';
  }

  setMap(map: unknown) {
    const next = map instanceof TdtMap ? map : null;
    if (this.map === next) return;
    if (this.mlMarker) {
      this.mlMarker.remove();
      this.mlMarker = null;
    }
    this.map = next;
    if (next) {
      const offset = this.options.offset as AMapPixel | undefined;
      const ml = new maplibregl.Marker({
        element: this.el,
        anchor: this.resolveAnchor(),
        offset: offset ? [offset.x ?? 0, offset.y ?? 0] : [0, 0],
        draggable: Boolean(this.options.draggable),
      })
        .setLngLat(gcj02ToWgs84(this.pos))
        .addTo(next._ml);
      if (this.options.draggable) {
        ml.on('drag', () => {
          const ll = ml.getLngLat();
          this.pos = wgs84ToGcj02([ll.lng, ll.lat]);
          this.emit('dragging', { lnglat: new TdtLngLat(this.pos[0], this.pos[1]), target: this });
        });
        ml.on('dragend', () => {
          const ll = ml.getLngLat();
          this.pos = wgs84ToGcj02([ll.lng, ll.lat]);
          this.emit('dragend', { lnglat: new TdtLngLat(this.pos[0], this.pos[1]), target: this });
        });
      }
      this.mlMarker = ml;
      this.el.style.display = this.visible ? '' : 'none';
    }
  }
  getMap() { return this.map; }
  show() { this.visible = true; this.el.style.display = ''; }
  hide() { this.visible = false; this.el.style.display = 'none'; }
  setContent(content: string | HTMLElement) {
    this.el.innerHTML = '';
    if (typeof content === 'string') this.el.innerHTML = content;
    else this.el.appendChild(content);
    if (this.labelEl) this.el.appendChild(this.labelEl);
  }
  setPosition(position: AMapLngLatLike) {
    const pair = extractPair(position);
    if (!pair) return;
    this.pos = pair;
    this.mlMarker?.setLngLat(gcj02ToWgs84(pair));
  }
  getPosition() { return new TdtLngLat(this.pos[0], this.pos[1]); }
  setLabel(label: { content?: string; offset?: AMapPixel; direction?: string }) {
    if (!this.labelEl) {
      this.labelEl = document.createElement('div');
      this.labelEl.style.cssText = 'position:absolute;left:50%;bottom:calc(100% + 4px);transform:translateX(-50%);white-space:nowrap;pointer-events:none;';
      this.el.appendChild(this.labelEl);
    }
    this.labelEl.innerHTML = label?.content ?? '';
  }
  setOptions(opts: Record<string, unknown>) {
    this.options = { ...this.options, ...opts };
    if (opts.position) this.setPosition(opts.position as AMapLngLatLike);
    if (opts.content) this.setContent(opts.content as string | HTMLElement);
    if (typeof opts.zIndex === 'number') this.setZIndex(opts.zIndex);
  }
  setZIndex(z: number) { this.el.style.zIndex = String(z); }
  setzIndex(z: number) { this.el.style.zIndex = String(z); }
  setTop(isTop: boolean) { this.el.style.zIndex = isTop ? '999' : String(this.options.zIndex ?? 100); }
  setExtData(data: unknown) { this.extData = data; }
  getExtData<T = unknown>(): T { return this.extData as T; }
  getBounds() { return boundsFromPoints([this.pos]) ?? new TdtBounds([0, 0], [0, 0]); }
}

class TdtOverlayGroup extends EventEmitter implements AMapOverlayGroup {
  private map: TdtMap | null = null;
  private items: AMapOverlay[] = [];
  private visible = true;

  constructor(overlays: unknown[] = []) {
    super();
    this.addOverlays(overlays);
  }
  setMap(map: unknown) {
    const next = map instanceof TdtMap ? map : null;
    this.map = next;
    for (const item of this.items) item.setMap(next);
  }
  getMap() { return this.map; }
  addOverlay(overlay: unknown) {
    if (!overlay || typeof (overlay as AMapOverlay).setMap !== 'function') return;
    const item = overlay as AMapOverlay;
    if (!this.items.includes(item)) this.items.push(item);
    if (this.map) item.setMap(this.map);
    if (!this.visible) item.hide();
  }
  addOverlays(overlays: unknown[]) {
    for (const item of overlays) this.addOverlay(item);
  }
  removeOverlay(overlay: unknown) {
    const idx = this.items.indexOf(overlay as AMapOverlay);
    if (idx !== -1) this.items.splice(idx, 1);
    (overlay as AMapOverlay | null)?.setMap?.(null);
  }
  removeOverlays(overlays: unknown[]) {
    for (const item of overlays) this.removeOverlay(item);
  }
  clearOverlays() {
    for (const item of this.items) item.setMap(null);
    this.items = [];
  }
  getOverlays() { return [...this.items]; }
  eachOverlay(fn: (overlay: AMapOverlay) => void) {
    for (const item of [...this.items]) fn(item);
  }
  show() { this.visible = true; for (const item of this.items) item.show(); }
  hide() { this.visible = false; for (const item of this.items) item.hide(); }
  setOptions(opts: Record<string, unknown>) {
    for (const item of this.items) item.setOptions?.(opts);
  }
}

class TdtInfoWindow implements AMapInfoWindow {
  private popup: maplibregl.Popup;
  private content: string | HTMLElement = '';
  constructor(options: Record<string, unknown> = {}) {
    const offset = options.offset as AMapPixel | undefined;
    this.popup = new maplibregl.Popup({
      closeButton: false,
      closeOnClick: false,
      offset: offset ? [offset.x ?? 0, offset.y ?? 0] : [0, -10],
    });
    if (options.content) this.setContent(options.content as string | HTMLElement);
  }
  setContent(content: string | HTMLElement) {
    this.content = content;
    if (typeof content === 'string') this.popup.setHTML(content);
    else this.popup.setDOMContent(content);
  }
  open(map: unknown, position: unknown) {
    if (!(map instanceof TdtMap)) return;
    const pair = extractPair(position as AMapLngLatLike);
    if (!pair) return;
    if (this.content) this.setContent(this.content);
    this.popup.setLngLat(gcj02ToWgs84(pair)).addTo(map._ml);
  }
  setPosition(position: AMapLngLatLike) {
    const pair = extractPair(position);
    if (pair) this.popup.setLngLat(gcj02ToWgs84(pair));
  }
  close() { this.popup.remove(); }
}

class TdtCustomLayer implements AMapTileLayer {
  private map: TdtMap | null = null;
  private canvas: HTMLCanvasElement;
  private options: Record<string, unknown>;
  render?: () => void;

  constructor(canvas: HTMLCanvasElement, options: Record<string, unknown> = {}) {
    this.canvas = canvas;
    this.options = { ...options };
  }
  setMap(map: unknown) {
    const next = map instanceof TdtMap ? map : null;
    if (this.map === next) return;
    if (this.map) {
      this.map._removeCustomLayer(this);
      this.canvas.remove();
    }
    this.map = next;
    if (next) {
      this.canvas.style.position = 'absolute';
      this.canvas.style.inset = '0';
      this.canvas.style.pointerEvents = 'none';
      this.canvas.style.zIndex = String(this.options.zIndex ?? 5);
      next._attachCanvas(this.canvas);
      next._addCustomLayer(this);
      this.triggerRender();
    }
  }
  setOpacity(opacity: number) { this.canvas.style.opacity = String(opacity); }
  show() { this.canvas.style.display = ''; this.triggerRender(); }
  hide() { this.canvas.style.display = 'none'; }
  triggerRender() {
    if (!this.map) return;
    const z = this.map.getZoom();
    const zooms = this.options.zooms as [number, number] | undefined;
    if (zooms && (z < zooms[0] || z > zooms[1])) {
      this.canvas.style.display = 'none';
      return;
    }
    this.canvas.style.display = '';
    this.render?.();
  }
}

class TdtCustomTileLayer implements AMapTileLayer {
  private map: TdtMap | null = null;
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D | null;
  private options: Record<string, unknown>;
  private cache = new Map<string, HTMLImageElement | 'loading' | 'error'>();
  private opacity = 1;
  private visible = true;
  private raf = 0;

  constructor(options: Record<string, unknown> = {}) {
    this.options = { ...options };
    this.opacity = typeof options.opacity === 'number' ? options.opacity : 1;
    this.canvas = document.createElement('canvas');
    this.ctx = this.canvas.getContext('2d');
  }
  setMap(map: unknown) {
    const next = map instanceof TdtMap ? map : null;
    if (this.map === next) return;
    if (this.map) {
      cancelAnimationFrame(this.raf);
      this.map._removeTileCanvasLayer(this);
      this.canvas.remove();
    }
    this.map = next;
    if (next) {
      this.canvas.style.position = 'absolute';
      this.canvas.style.inset = '0';
      this.canvas.style.pointerEvents = 'none';
      this.canvas.style.zIndex = String(this.options.zIndex ?? 4);
      this.canvas.style.opacity = String(this.opacity);
      next._attachCanvas(this.canvas);
      next._addTileCanvasLayer(this);
      this.draw();
    }
  }
  setOpacity(opacity: number) {
    this.opacity = opacity;
    this.canvas.style.opacity = String(opacity);
    if (opacity > 0 && this.visible) this.scheduleDraw();
  }
  show() { this.visible = true; this.canvas.style.display = ''; this.scheduleDraw(); }
  hide() { this.visible = false; this.canvas.style.display = 'none'; }
  reload() { this.cache.clear(); this.scheduleDraw(); }
  scheduleDraw() {
    cancelAnimationFrame(this.raf);
    this.raf = requestAnimationFrame(() => this.draw());
  }
  draw() {
    if (!this.map || !this.ctx || !this.visible || this.opacity <= 0) return;
    const getTileUrl = this.options.getTileUrl as ((x: number, y: number, z: number) => string) | undefined;
    if (!getTileUrl) return;
    const size = this.map.getSize();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(1, Math.round(size.width * dpr));
    const h = Math.max(1, Math.round(size.height * dpr));
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
      this.canvas.style.width = `${size.width}px`;
      this.canvas.style.height = `${size.height}px`;
    }
    const ctx = this.ctx;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, size.width, size.height);

    const dataZooms = this.options.dataZooms as [number, number] | undefined;
    const rawZ = Math.floor(this.map.getZoom());
    const z = dataZooms ? Math.max(dataZooms[0], Math.min(dataZooms[1], rawZ)) : Math.max(2, Math.min(18, rawZ));
    const n = 2 ** z;
    const bounds = this.map.getBounds();
    const sw = bounds.getSouthWest();
    const ne = bounds.getNorthEast();

    const lngToTileX = (lng: number) => Math.floor(((lng + 180) / 360) * n);
    const latToTileY = (lat: number) => {
      const rad = (lat * Math.PI) / 180;
      return Math.floor(((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * n);
    };
    const tileXToLng = (x: number) => (x / n) * 360 - 180;
    const tileYToLat = (y: number) => {
      const m = Math.PI - (2 * Math.PI * y) / n;
      return (180 / Math.PI) * Math.atan(0.5 * (Math.exp(m) - Math.exp(-m)));
    };

    const minX = Math.max(0, lngToTileX(sw.lng));
    const maxX = Math.min(n - 1, lngToTileX(ne.lng));
    const minY = Math.max(0, latToTileY(ne.lat));
    const maxY = Math.min(n - 1, latToTileY(sw.lat));

    for (let x = minX; x <= maxX; x++) {
      for (let y = minY; y <= maxY; y++) {
        const key = `${z}/${x}/${y}`;
        const url = getTileUrl(x, y, z);
        if (!url || url.startsWith('data:image/gif')) continue;
        let entry = this.cache.get(key);
        if (!entry) {
          this.cache.set(key, 'loading');
          const img = new Image();
          img.crossOrigin = 'anonymous';
          img.onload = () => {
            this.cache.set(key, img);
            this.scheduleDraw();
          };
          img.onerror = () => { this.cache.set(key, 'error'); };
          img.src = url;
          continue;
        }
        if (entry === 'loading' || entry === 'error') continue;
        const tl = this.map._projectGcj([tileXToLng(x), tileYToLat(y)]);
        const br = this.map._projectGcj([tileXToLng(x + 1), tileYToLat(y + 1)]);
        ctx.drawImage(entry, tl[0], tl[1], br[0] - tl[0], br[1] - tl[1]);
      }
    }
  }
}

class TdtSatelliteLayer implements AMapTileLayer {
  private map: TdtMap | null = null;
  private kind: 'satellite' | 'roadnet';
  constructor(kind: 'satellite' | 'roadnet') { this.kind = kind; }
  setMap(map: unknown) {
    const next = map instanceof TdtMap ? map : null;
    if (this.map && this.map !== next) this.map._setSatelliteVisible(this.kind, false);
    this.map = next;
    if (next) next._setSatelliteVisible(this.kind, true);
  }
  setOpacity(opacity: number) {
    if (this.map) this.map._setSatelliteOpacity(this.kind, opacity);
  }
  show() { this.map?._setSatelliteVisible(this.kind, true); }
  hide() { this.map?._setSatelliteVisible(this.kind, false); }
}

class TdtMassMarks extends BaseVectorOverlay implements AMapMassMarks {
  private items: Array<{ lnglat: [number, number]; raw: Record<string, unknown> }> = [];
  private opacity = 1;
  constructor(data: unknown[] = [], options: Record<string, unknown> = {}) {
    super(options);
    this.setData(data);
  }
  setData(data: unknown[]) {
    this.items = (Array.isArray(data) ? data : [])
      .map(d => {
        const rec = (d && typeof d === 'object' ? d : {}) as Record<string, unknown>;
        const pair = extractPair(rec.lnglat as AMapLngLatLike);
        return pair ? { lnglat: pair, raw: rec } : null;
      })
      .filter((x): x is { lnglat: [number, number]; raw: Record<string, unknown> } => x !== null);
    this.map?._scheduleVectorDraw();
  }
  setStyle(style: unknown) { this.options.style = style; this.map?._scheduleVectorDraw(); }
  setOpacity(opacity: number) { this.opacity = opacity; this.map?._scheduleVectorDraw(); }
  clear() { this.items = []; this.map?._scheduleVectorDraw(); }
  draw(ctx: CanvasRenderingContext2D, map: TdtMap) {
    if (!this.visible || !this.items.length || this.opacity <= 0) return;
    ctx.save();
    ctx.globalAlpha = this.opacity;
    ctx.fillStyle = '#2563eb';
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.5;
    for (const item of this.items) {
      const [x, y] = map._projectGcj(item.lnglat);
      ctx.beginPath();
      ctx.arc(x, y, 4.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();
  }
  hitItem(px: number, py: number, map: TdtMap): { lnglat: [number, number]; raw: Record<string, unknown> } | null {
    if (!this.visible || !this.items.length) return null;
    for (const item of this.items) {
      const [x, y] = map._projectGcj(item.lnglat);
      if ((px - x) ** 2 + (py - y) ** 2 <= 64) return item;
    }
    return null;
  }
}

export class TdtMap extends EventEmitter implements AMapMap {
  _ml: maplibregl.Map;
  private container: HTMLElement;
  private vectorCanvas: HTMLCanvasElement;
  private vectorCtx: CanvasRenderingContext2D | null;
  private vectorOverlays = new Set<BaseVectorOverlay>();
  private customLayers = new Set<TdtCustomLayer>();
  private tileCanvasLayers = new Set<TdtCustomTileLayer>();
  private hoveredOverlay: BaseVectorOverlay | null = null;
  private vectorRaf = 0;
  private baseOpacity = 1;
  private featuresVisible = true;
  private pointLabelsVisible = true;
  private satelliteVisible = false;
  private roadnetVisible = false;
  private basemapProvider: BasemapProvider = 'pmtiles';
  private hideLabels = false;
  private tiandituTk = '';
  private pmtilesFallbackTriggered = false;
  private baseLayerIds: string[] = [];
  private styleLoaded = false;
  private pendingVisibility: Array<() => void> = [];
  private destroyed = false;
  [key: string]: unknown;

  constructor(container: string | HTMLElement, options: Record<string, unknown> = {}, tk = '') {
    super();
    initPmtilesProtocol();
    this.tiandituTk = tk;
    this.hideLabels = Boolean(options.hideLabels);
    const el = typeof container === 'string' ? document.getElementById(container) : container;
    if (!el) throw new Error('Map container not found');
    this.container = el;
    if (getComputedStyle(el).position === 'static') el.style.position = 'relative';

    const centerGcj = extractPair(options.center as AMapLngLatLike) ?? [116.3912, 39.9062];
    const centerWgs = gcj02ToWgs84(centerGcj);
    const amapZoom = typeof options.zoom === 'number' ? options.zoom : 11;

    this._ml = new maplibregl.Map({
      container: el,
      style: buildBasemapStyle(this.basemapProvider, {
        tiandituTk: this.tiandituTk,
        hideLabels: this.hideLabels,
      }),
      center: centerWgs,
      zoom: Math.max(0, amapZoom - ZOOM_OFFSET),
      attributionControl: false,
      pitchWithRotate: false,
      dragRotate: false,
      touchPitch: false,
      fadeDuration: 0,
      maxTileCacheSize: 300,
    });

    this.vectorCanvas = document.createElement('canvas');
    this.vectorCanvas.style.cssText = 'position:absolute;inset:0;pointer-events:none;z-index:20;';
    this._attachCanvas(this.vectorCanvas);
    this.vectorCtx = this.vectorCanvas.getContext('2d');

    this._ml.on('style.load', () => {
      this.styleLoaded = true;
      const style = this._ml.getStyle();
      this.baseLayerIds = (style?.layers ?? [])
        .map(l => l.id)
        .filter(id => id !== 'tdt_img' && id !== 'tdt_cia');
      attachSatelliteLayers(this._ml, this.tiandituTk);
      for (const fn of this.pendingVisibility) fn();
      this.pendingVisibility = [];
      this._syncBaseLayerOpacity();
      this._syncSatelliteLayers();
    });

  const triggerTiandituFallback = (reason: string) => {
      if (this.destroyed || this.basemapProvider !== 'pmtiles' || this.pmtilesFallbackTriggered) return;
      if (!this.tiandituTk) return;
      this.pmtilesFallbackTriggered = true;
      console.warn(
        '[busline-basemap] 自托管 PMTiles 底图不可用，已自动平滑降级到天地图底图:',
        reason,
      );
      this.setBasemapProvider('tianditu');
    };

    const pmtilesWatchdog = window.setTimeout(() => {
      if (this.destroyed || this.basemapProvider !== 'pmtiles' || this.pmtilesFallbackTriggered) return;
      let loaded = false;
      try {
        loaded = Boolean(this._ml.getSource('protomaps') && this._ml.isSourceLoaded('protomaps'));
      } catch {
        loaded = false;
      }
      if (!loaded) {
        triggerTiandituFallback('PMTiles source load timeout (2.5s)');
      }
    }, 2500);

    this._ml.on('remove', () => window.clearTimeout(pmtilesWatchdog));

    this._ml.on('error', (event: { error?: { message?: string }; sourceId?: string }) => {
      if (this.destroyed || this.basemapProvider !== 'pmtiles' || this.pmtilesFallbackTriggered) return;
      const msg = event?.error?.message || '';
      const isPmtilesFailure =
        event?.sourceId === 'protomaps'
        || event?.sourceId === 'cn_boundaries'
        || msg.includes('pmtiles')
        || msg.includes(DEFAULT_TILES_BASE_URL)
        || msg.includes('Failed to fetch')
        || msg.includes('Load failed')
        || msg.includes('NetworkError')
        || msg.includes('HTTP');
      if (!isPmtilesFailure) return;
      window.clearTimeout(pmtilesWatchdog);
      triggerTiandituFallback(msg || event?.sourceId || 'PMTiles error');
    });

    const onFrame = () => {
      this._drawVectors();
      for (const layer of this.customLayers) layer.triggerRender();
      for (const layer of this.tileCanvasLayers) layer.draw();
    };

    this._ml.on('move', () => {
      onFrame();
      this.emit('mapmove', { lnglat: this.getCenter() });
    });
    this._ml.on('zoom', () => {
      onFrame();
      this.emit('zoomchange', { lnglat: this.getCenter() });
    });
    this._ml.on('moveend', () => {
      onFrame();
      this.emit('moveend', { lnglat: this.getCenter() });
    });
    this._ml.on('zoomend', () => {
      onFrame();
      this.emit('zoomend', { lnglat: this.getCenter() });
    });
    this._ml.on('resize', () => {
      onFrame();
      this.emit('resize', { lnglat: this.getCenter() });
    });
    this._ml.on('dragstart', () => this.emit('dragstart', { lnglat: this.getCenter() }));
    this._ml.on('dragend', () => this.emit('dragend', { lnglat: this.getCenter() }));

    this._ml.on('click', (e: maplibregl.MapMouseEvent) => {
      const [gLng, gLat] = wgs84ToGcj02([e.lngLat.lng, e.lngLat.lat]);
      const lnglat = new TdtLngLat(gLng, gLat);
      const pixel = new TdtPixel(e.point.x, e.point.y);
      const hit = this._findTopHit(e.point.x, e.point.y);
      if (hit) {
        if (hit instanceof TdtMassMarks) {
          const item = hit.hitItem(e.point.x, e.point.y, this);
          if (item) hit.emit('click', { lnglat, pixel, target: hit, data: item.raw, originEvent: e.originalEvent });
          return;
        }
        hit.emit('click', { lnglat, pixel, target: hit, originEvent: e.originalEvent });
        return;
      }
      this.emit('click', { lnglat, pixel, originEvent: e.originalEvent });
    });

    this._ml.on('mousemove', (e: maplibregl.MapMouseEvent) => {
      const [gLng, gLat] = wgs84ToGcj02([e.lngLat.lng, e.lngLat.lat]);
      const lnglat = new TdtLngLat(gLng, gLat);
      const pixel = new TdtPixel(e.point.x, e.point.y);
      const hit = this._findTopHit(e.point.x, e.point.y);
      if (hit !== this.hoveredOverlay) {
        if (this.hoveredOverlay) {
          this.hoveredOverlay.emit('mouseout', { lnglat, pixel, target: this.hoveredOverlay, originEvent: e.originalEvent });
        }
        this.hoveredOverlay = hit;
        if (hit) {
          hit.emit('mouseover', { lnglat, pixel, target: hit, originEvent: e.originalEvent });
        }
      }
      this.emit('mousemove', { lnglat, pixel, originEvent: e.originalEvent });
    });

    this._ml.on('mousedown', (e: maplibregl.MapMouseEvent) => {
      const [gLng, gLat] = wgs84ToGcj02([e.lngLat.lng, e.lngLat.lat]);
      this.emit('mousedown', { lnglat: new TdtLngLat(gLng, gLat), pixel: new TdtPixel(e.point.x, e.point.y), originEvent: e.originalEvent });
    });
    this._ml.on('mouseup', (e: maplibregl.MapMouseEvent) => {
      const [gLng, gLat] = wgs84ToGcj02([e.lngLat.lng, e.lngLat.lat]);
      this.emit('mouseup', { lnglat: new TdtLngLat(gLng, gLat), pixel: new TdtPixel(e.point.x, e.point.y), originEvent: e.originalEvent });
    });
  }

  _attachCanvas(canvas: HTMLCanvasElement) {
    const canvasContainer = this._ml.getCanvasContainer();
    if (canvasContainer) canvasContainer.appendChild(canvas);
    else this.container.appendChild(canvas);
  }
  _addVectorOverlay(overlay: BaseVectorOverlay) {
    this.vectorOverlays.add(overlay);
    this._scheduleVectorDraw();
  }
  _removeVectorOverlay(overlay: BaseVectorOverlay) {
    this.vectorOverlays.delete(overlay);
    if (this.hoveredOverlay === overlay) this.hoveredOverlay = null;
    this._scheduleVectorDraw();
  }
  _addCustomLayer(layer: TdtCustomLayer) { this.customLayers.add(layer); }
  _removeCustomLayer(layer: TdtCustomLayer) { this.customLayers.delete(layer); }
  _addTileCanvasLayer(layer: TdtCustomTileLayer) { this.tileCanvasLayers.add(layer); }
  _removeTileCanvasLayer(layer: TdtCustomTileLayer) { this.tileCanvasLayers.delete(layer); }

  _scheduleVectorDraw() {
    if (this.destroyed) return;
    cancelAnimationFrame(this.vectorRaf);
    this.vectorRaf = requestAnimationFrame(() => this._drawVectors());
  }

  _projectGcj(pair: [number, number]): [number, number] {
    const pt = this._ml.project(gcj02ToWgs84(pair));
    return [pt.x, pt.y];
  }

  private _drawVectors() {
    if (this.destroyed || !this.vectorCtx) return;
    const size = this.getSize();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(1, Math.round(size.width * dpr));
    const h = Math.max(1, Math.round(size.height * dpr));
    if (this.vectorCanvas.width !== w || this.vectorCanvas.height !== h) {
      this.vectorCanvas.width = w;
      this.vectorCanvas.height = h;
      this.vectorCanvas.style.width = `${size.width}px`;
      this.vectorCanvas.style.height = `${size.height}px`;
    }
    const ctx = this.vectorCtx;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, size.width, size.height);
    const sorted = [...this.vectorOverlays].sort((a, b) => a.zIndex - b.zIndex);
    for (const overlay of sorted) overlay.draw(ctx, this);
  }

  private _findTopHit(px: number, py: number): BaseVectorOverlay | null {
    const sorted = [...this.vectorOverlays].sort((a, b) => b.zIndex - a.zIndex);
    for (const overlay of sorted) {
      if (overlay instanceof TdtMassMarks) {
        if (overlay.hitItem(px, py, this)) return overlay;
      } else if (overlay.hitTest(px, py, this)) {
        return overlay;
      }
    }
    return null;
  }

  private _runWhenStyleReady(fn: () => void) {
    if (this.styleLoaded) fn();
    else this.pendingVisibility.push(fn);
  }

  setBasemapProvider(provider: BasemapProvider) {
    if (this.destroyed || this.basemapProvider === provider) return;
    this.basemapProvider = provider;
    this.styleLoaded = false;
    this._ml.setStyle(
      buildBasemapStyle(provider, {
        tiandituTk: this.tiandituTk,
        hideLabels: this.hideLabels,
      }),
    );
  }

  getBasemapProvider(): BasemapProvider {
    return this.basemapProvider;
  }

  setHideLabels(hide: boolean) {
    if (this.destroyed || this.hideLabels === hide) return;
    this.hideLabels = hide;
    this.styleLoaded = false;
    this._ml.setStyle(
      buildBasemapStyle(this.basemapProvider, {
        tiandituTk: this.tiandituTk,
        hideLabels: this.hideLabels,
      }),
    );
  }

  private _syncBaseLayerOpacity() {
    this._runWhenStyleReady(() => {
      const showBase = this.featuresVisible && this.baseOpacity > 0 && !this.satelliteVisible;
      const showSymbols = showBase && this.pointLabelsVisible && !this.hideLabels;
      for (const id of this.baseLayerIds) {
        const layer = this._ml.getLayer(id);
        if (!layer) continue;
        if (layer.type === 'symbol') {
          this._ml.setLayoutProperty(id, 'visibility', showSymbols ? 'visible' : 'none');
        } else {
          this._ml.setLayoutProperty(id, 'visibility', showBase ? 'visible' : 'none');
        }
      }
    });
  }

  private _syncSatelliteLayers() {
    this._runWhenStyleReady(() => {
      if (this._ml.getLayer('tdt_img')) {
        this._ml.setLayoutProperty('tdt_img', 'visibility', this.satelliteVisible ? 'visible' : 'none');
      }
      if (this._ml.getLayer('tdt_cia')) {
        this._ml.setLayoutProperty('tdt_cia', 'visibility', this.roadnetVisible && !this.hideLabels ? 'visible' : 'none');
      }
    });
  }

  _setSatelliteVisible(kind: 'satellite' | 'roadnet', visible: boolean) {
    if (kind === 'satellite') this.satelliteVisible = visible;
    else this.roadnetVisible = visible;
    this._syncSatelliteLayers();
    this._syncBaseLayerOpacity();
  }

  _setSatelliteOpacity(kind: 'satellite' | 'roadnet', opacity: number) {
    const layerId = kind === 'satellite' ? 'tdt_img' : 'tdt_cia';
    this._runWhenStyleReady(() => {
      if (this._ml.getLayer(layerId)) {
        this._ml.setPaintProperty(layerId, 'raster-opacity', opacity);
      }
    });
  }

  getZoom(): number { return this._ml.getZoom() + ZOOM_OFFSET; }
  setZoom(zoom: number, immediately?: boolean) {
    const target = Math.max(0, zoom - ZOOM_OFFSET);
    if (immediately) this._ml.jumpTo({ zoom: target });
    else this._ml.easeTo({ zoom: target, duration: 220 });
  }
  zoomIn() { this.setZoom(this.getZoom() + 1); }
  zoomOut() { this.setZoom(this.getZoom() - 1); }
  getCenter(): AMapLngLat {
    const c = this._ml.getCenter();
    const [lng, lat] = wgs84ToGcj02([c.lng, c.lat]);
    return new TdtLngLat(lng, lat);
  }
  setCenter(center: AMapLngLatLike, immediately?: boolean) {
    const pair = extractPair(center);
    if (!pair) return;
    const wgs = gcj02ToWgs84(pair);
    if (immediately) this._ml.jumpTo({ center: wgs });
    else this._ml.easeTo({ center: wgs, duration: 220 });
  }
  setZoomAndCenter(zoom: number, center: AMapLngLatLike, immediately?: boolean) {
    const pair = extractPair(center);
    if (!pair) return;
    const wgs = gcj02ToWgs84(pair);
    const target = Math.max(0, zoom - ZOOM_OFFSET);
    if (immediately) this._ml.jumpTo({ center: wgs, zoom: target });
    else this._ml.easeTo({ center: wgs, zoom: target, duration: 260 });
  }
  getBounds(): AMapBounds {
    const b = this._ml.getBounds();
    const sw = wgs84ToGcj02([b.getWest(), b.getSouth()]);
    const ne = wgs84ToGcj02([b.getEast(), b.getNorth()]);
    return new TdtBounds(sw, ne);
  }
  setBounds(bounds: AMapBounds, immediately?: boolean, avoid?: number[]) {
    const sw = extractPair(bounds.getSouthWest());
    const ne = extractPair(bounds.getNorthEast());
    if (!sw || !ne) return;
    const padding = Array.isArray(avoid) && avoid.length === 4
      ? { top: avoid[0], bottom: avoid[1], left: avoid[2], right: avoid[3] }
      : 32;
    this._ml.fitBounds([gcj02ToWgs84(sw), gcj02ToWgs84(ne)], {
      padding,
      duration: immediately ? 0 : 280,
    });
  }
  setFitView(overlays?: unknown, immediately?: boolean, avoid?: number[], maxZoom?: number) {
    const list: AMapOverlay[] = overlays
      ? (Array.isArray(overlays) ? overlays : [overlays])
      : [...this.vectorOverlays];
    let minLng = Infinity;
    let minLat = Infinity;
    let maxLng = -Infinity;
    let maxLat = -Infinity;
    for (const item of list) {
      if (item instanceof BaseVectorOverlay && !item.hasValidBounds()) continue;
      const b = item?.getBounds?.();
      if (!b) continue;
      const sw = b.getSouthWest();
      const ne = b.getNorthEast();
      if (sw.lng < minLng) minLng = sw.lng;
      if (sw.lat < minLat) minLat = sw.lat;
      if (ne.lng > maxLng) maxLng = ne.lng;
      if (ne.lat > maxLat) maxLat = ne.lat;
    }
    if (!Number.isFinite(minLng)) return;
    const padding = Array.isArray(avoid) && avoid.length === 4
      ? { top: avoid[0], bottom: avoid[1], left: avoid[2], right: avoid[3] }
      : 40;
    this._ml.fitBounds([gcj02ToWgs84([minLng, minLat]), gcj02ToWgs84([maxLng, maxLat])], {
      padding,
      duration: immediately ? 0 : 280,
      ...(typeof maxZoom === 'number' ? { maxZoom: Math.max(0, maxZoom - ZOOM_OFFSET) } : {}),
    });
  }
  getSize() {
    return new TdtSize(this.container.clientWidth || 1, this.container.clientHeight || 1);
  }
  resize() { this._ml.resize(); }
  getContainer() { return this.container; }
  getLayers(): AMapTileLayer[] {
    return [{
      setMap: () => {},
      setOpacity: (value: number) => {
        this.baseOpacity = value;
        this._syncBaseLayerOpacity();
      },
    }];
  }
  setFeatures(features: string[]) {
    this.featuresVisible = Array.isArray(features) && features.length > 0;
    this.pointLabelsVisible = Array.isArray(features) && features.includes('point');
    this._syncBaseLayerOpacity();
  }
  setMapStyle(_style: string) {
    // Tianditu white-style is handled via GPU raster paint filters.
  }
  setStatus(status: Record<string, unknown>) {
    if (typeof status.dragEnable === 'boolean') {
      if (status.dragEnable) this._ml.dragPan.enable();
      else this._ml.dragPan.disable();
    }
    if (typeof status.zoomEnable === 'boolean') {
      if (status.zoomEnable) {
        this._ml.scrollZoom.enable();
        this._ml.doubleClickZoom.enable();
        this._ml.touchZoomRotate.enable();
      } else {
        this._ml.scrollZoom.disable();
        this._ml.doubleClickZoom.disable();
        this._ml.touchZoomRotate.disable();
      }
    }
  }
  setDefaultCursor(cursor: string) {
    this._ml.getCanvas().style.cursor = cursor;
  }
  add(overlays: unknown) {
    const list = Array.isArray(overlays) ? overlays : [overlays];
    for (const item of list) (item as AMapOverlay | null)?.setMap?.(this);
  }
  remove(overlays: unknown) {
    const list = Array.isArray(overlays) ? overlays : [overlays];
    for (const item of list) (item as AMapOverlay | null)?.setMap?.(null);
  }
  getAllOverlays(): AMapOverlay[] { return [...this.vectorOverlays]; }
  clearMap() {
    for (const item of [...this.vectorOverlays]) item.setMap(null);
  }
  destroy() {
    this.destroyed = true;
    cancelAnimationFrame(this.vectorRaf);
    this.vectorCanvas.remove();
    this._ml.remove();
  }
  lngLatToContainer(lnglat: AMapLngLatLike): AMapPixel {
    const pair = extractPair(lnglat) ?? [0, 0];
    const [x, y] = this._projectGcj(pair);
    return new TdtPixel(x, y);
  }
  containerToLngLat(pixel: AMapPixel): AMapLngLat {
    const x = typeof pixel.getX === 'function' ? pixel.getX() : pixel.x;
    const y = typeof pixel.getY === 'function' ? pixel.getY() : pixel.y;
    const wgs = this._ml.unproject([x, y]);
    const [lng, lat] = wgs84ToGcj02([wgs.lng, wgs.lat]);
    return new TdtLngLat(lng, lat);
  }
  plugin(_plugins: string | string[], callback: () => void) {
    callback();
  }
  getCity(callback: (result: { province?: string; city?: string; district?: string; citycode?: string }) => void) {
    const geocoder = new TdtGeocoder();
    geocoder.getAddress(this.getCenter(), (status, res: any) => {
      if (status === 'complete') callback(res?.regeocode?.addressComponent ?? {});
      else callback({});
    });
  }
}

export function createTiandituSdk(tk: string): AMapNamespace {
  setTiandituBrowserTk(tk);
  class BoundMap extends TdtMap {
    constructor(container: string | HTMLElement, options?: Record<string, unknown>) {
      super(container, options, tk);
    }
  }
  const TileLayerCtor = Object.assign(TdtCustomTileLayer, {
    Satellite: class extends TdtSatelliteLayer { constructor() { super('satellite'); } },
    RoadNet: class extends TdtSatelliteLayer { constructor() { super('roadnet'); } },
  });

  const sdk: AMapNamespace = {
    Map: BoundMap as unknown as AMapNamespace['Map'],
    Polyline: TdtPolyline as unknown as AMapNamespace['Polyline'],
    Polygon: TdtPolygon as unknown as AMapNamespace['Polygon'],
    Circle: TdtCircleMarker as unknown as AMapNamespace['Circle'],
    CircleMarker: TdtCircleMarker as unknown as AMapNamespace['CircleMarker'],
    Marker: TdtMarker as unknown as AMapNamespace['Marker'],
    Text: TdtMarker as unknown as AMapNamespace['Text'],
    OverlayGroup: TdtOverlayGroup as unknown as AMapNamespace['OverlayGroup'],
    InfoWindow: TdtInfoWindow as unknown as AMapNamespace['InfoWindow'],
    MassMarks: TdtMassMarks as unknown as AMapNamespace['MassMarks'],
    CustomLayer: TdtCustomLayer as unknown as AMapNamespace['CustomLayer'],
    Pixel: TdtPixel as unknown as AMapNamespace['Pixel'],
    Size: TdtSize as unknown as AMapNamespace['Size'],
    Bounds: TdtBounds as unknown as AMapNamespace['Bounds'],
    LngLat: TdtLngLat as unknown as AMapNamespace['LngLat'],
    TileLayer: TileLayerCtor as unknown as AMapNamespace['TileLayer'],
    Driving: TdtDriving as unknown as AMapNamespace['Driving'],
    Walking: TdtWalking as unknown as AMapNamespace['Walking'],
    Geocoder: TdtGeocoder as unknown as AMapNamespace['Geocoder'],
    Geolocation: TdtGeolocation as unknown as AMapNamespace['Geolocation'],
    DistrictSearch: TdtDistrictSearch as unknown as AMapNamespace['DistrictSearch'],
    PlaceSearch: TdtPlaceSearch as unknown as AMapNamespace['PlaceSearch'],
    StationSearch: TdtStationSearch as unknown as AMapNamespace['StationSearch'],
    DrivingPolicy: {
      LEAST_TIME: 0,
      LEAST_FEE: 1,
      LEAST_DISTANCE: 2,
      REAL_TRAFFIC: 4,
    },
    GeometryUtil: {
      distance: haversineMeters,
      isPointInRing: pointInRing,
    },
    plugin(_plugins: string | string[], callback: () => void) {
      callback();
    },
  };
  return sdk;
}
