import { OverviewCache } from './overviewCache';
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
  haversineMeters,
  pointInRing,
  QqBounds,
  QqLngLat,
  QqPixel,
  QqSize,
} from './coords';
import {
  TencentDistrictSearch,
  TencentDriving,
  TencentGeocoder,
  TencentGeolocation,
  TencentPlaceSearch,
  TencentStationSearch,
  TencentWalking,
} from './services';

/* Minimal runtime typing for Tencent Map GL JS (`window.TMap`) */
interface TMapGlobal {
  LatLng: new (lat: number, lng: number) => { lat: number; lng: number; getLat(): number; getLng(): number };
  LatLngBounds: new (sw: unknown, ne: unknown) => unknown;
  Point: new (x: number, y: number) => { x: number; y: number };
  Map: new (container: HTMLElement, options: Record<string, unknown>) => any;
}

declare global {
  interface Window {
    TMap?: TMapGlobal;
  }
}

let tmapLoadPromise: Promise<TMapGlobal> | null = null;
let loadedTmapKey = '';

function injectTMapScriptOnce(key: string): Promise<TMapGlobal> {
  return new Promise<TMapGlobal>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>('script[data-busline-tmap="1"]');
    if (existing) existing.remove();
    const script = document.createElement('script');
    script.dataset.buslineTmap = '1';
    script.async = true;
    script.src = `https://map.qq.com/api/gljs?v=1.exp&key=${encodeURIComponent(key)}`;
    const timeout = window.setTimeout(() => {
      script.remove();
      reject(new Error('腾讯地图 GL SDK 加载超时'));
    }, 15000);
    script.onload = () => {
      window.clearTimeout(timeout);
      if (window.TMap) resolve(window.TMap);
      else reject(new Error('腾讯地图 GL SDK 初始化失败'));
    };
    script.onerror = () => {
      window.clearTimeout(timeout);
      reject(new Error('腾讯地图 GL SDK 加载失败'));
    };
    document.head.appendChild(script);
  });
}

function loadTMapScript(key: string): Promise<TMapGlobal> {
  if (typeof window === 'undefined') return Promise.reject(new Error('No browser window'));
  if (window.TMap && (!key || loadedTmapKey === key)) return Promise.resolve(window.TMap);
  if (tmapLoadPromise && loadedTmapKey === key) return tmapLoadPromise;
  if (!key) return Promise.reject(new Error('未配置腾讯地图 Key（VITE_TENCENT_MAP_KEY / TENCENT_MAP_KEY）。'));
  loadedTmapKey = key;
  tmapLoadPromise = injectTMapScriptOnce(key).catch(async () => {
    await new Promise(resolve => setTimeout(resolve, 600));
    if (window.TMap) return window.TMap;
    return injectTMapScriptOnce(key);
  }).catch(err => {
    tmapLoadPromise = null;
    throw err;
  });
  return tmapLoadPromise;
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

function boundsFromPoints(points: [number, number][]): QqBounds | undefined {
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
  return new QqBounds([minLng, minLat], [maxLng, maxLat]);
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

const MAX_MERCATOR_LAT = 85.05112878;
const DEG2RAD = Math.PI / 180;

function lngToMercX(lng: number): number {
  return (lng + 180) / 360;
}

function latToMercY(lat: number): number {
  const clamped = lat > MAX_MERCATOR_LAT ? MAX_MERCATOR_LAT : lat < -MAX_MERCATOR_LAT ? -MAX_MERCATOR_LAT : lat;
  const rad = clamped * DEG2RAD;
  return 0.5 - Math.log(Math.tan(Math.PI / 4 + rad * 0.5)) / (2 * Math.PI);
}

interface FrameProjector {
  width: number;
  height: number;
  minLng: number;
  maxLng: number;
  minLat: number;
  maxLat: number;
  projectX(lng: number): number;
  projectY(lat: number): number;
}

abstract class BaseVectorOverlay extends EventEmitter implements AMapOverlay {
  protected map: QqMap | null = null;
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
    const next = map instanceof QqMap ? map : null;
    if (this.map === next) return;
    if (this.map) this.map._removeVectorOverlay(this);
    this.map = next;
    if (this.map) this.map._addVectorOverlay(this);
  }
  getMap() { return this.map; }
  show() { this.visible = true; this.map?._scheduleVectorDraw(); }
  hide() { this.visible = false; this.map?._scheduleVectorDraw(); }
  setOptions(opts: Record<string, unknown>) {
    this.options = { ...this.options, ...opts };
    if (typeof opts.zIndex === 'number') this.zIndex = opts.zIndex;
    if (opts.extData !== undefined) this.extData = opts.extData;
    this.map?._scheduleVectorDraw();
  }
  setZIndex(z: number) { this.zIndex = z; this.map?._scheduleVectorDraw(); }
  setExtData(data: unknown) { this.extData = data; }
  getExtData<T = unknown>(): T { return this.extData as T; }
  getComplexity(): number { return 1; }
  abstract draw(ctx: CanvasRenderingContext2D, map: QqMap, proj: FrameProjector): void;
  hitTest(_px: number, _py: number, _map: QqMap, _proj: FrameProjector): boolean { return false; }
  getBounds(): AMapBounds { return new QqBounds([0, 0], [0, 0]); }
  hasValidBounds(): boolean { return false; }
}

function parseMultiPolyline(input: unknown): [number, number][][] {
  if (!Array.isArray(input) || !input.length) return [];
  const first = input[0];
  // 2D MultiPolyline: array of separate line segments, e.g. Point[][]
  if (Array.isArray(first) && first.length > 0) {
    const firstOfFirst = first[0];
    const isSegmentArray = Array.isArray(firstOfFirst)
      || (firstOfFirst && typeof firstOfFirst === 'object' && ('lng' in firstOfFirst || 'getLng' in firstOfFirst));
    if (isSegmentArray) {
      return (input as unknown[]).map(seg => flattenPoints(seg)).filter(seg => seg.length >= 2);
    }
  }
  const single = flattenPoints(input);
  return single.length >= 2 ? [single] : [];
}

interface PolylineSegment {
  pts: [number, number][];
  minLng: number;
  minLat: number;
  maxLng: number;
  maxLat: number;
}

class QqPolyline extends BaseVectorOverlay {
  private segments: PolylineSegment[] = [];
  private bbox: [number, number, number, number] | null = null;
  private totalVertices = 0;

  constructor(options: Record<string, unknown> = {}) {
    super(options);
    if (options.path) this._setParsedPaths(parseMultiPolyline(options.path));
    if (options.map instanceof QqMap) this.setMap(options.map);
  }

  private _setParsedPaths(raw: [number, number][][]) {
    let minLng = Infinity;
    let minLat = Infinity;
    let maxLng = -Infinity;
    let maxLat = -Infinity;
    let verts = 0;
    const segs: PolylineSegment[] = [];
    for (const pts of raw) {
      if (pts.length < 2) continue;
      let sMinLng = Infinity;
      let sMinLat = Infinity;
      let sMaxLng = -Infinity;
      let sMaxLat = -Infinity;
      for (let i = 0; i < pts.length; i++) {
        const lng = pts[i][0];
        const lat = pts[i][1];
        if (lng < sMinLng) sMinLng = lng;
        if (lng > sMaxLng) sMaxLng = lng;
        if (lat < sMinLat) sMinLat = lat;
        if (lat > sMaxLat) sMaxLat = lat;
      }
      if (sMinLng < minLng) minLng = sMinLng;
      if (sMaxLng > maxLng) maxLng = sMaxLng;
      if (sMinLat < minLat) minLat = sMinLat;
      if (sMaxLat > maxLat) maxLat = sMaxLat;
      verts += pts.length;
      segs.push({ pts, minLng: sMinLng, minLat: sMinLat, maxLng: sMaxLng, maxLat: sMaxLat });
    }
    this.segments = segs;
    this.totalVertices = verts;
    this.bbox = segs.length ? [minLng, minLat, maxLng, maxLat] : null;
  }

  override getComplexity(): number { return this.totalVertices; }

  setPath(path: unknown) {
    this._setParsedPaths(parseMultiPolyline(path));
    this.map?._scheduleVectorDraw();
  }
  getPath() {
    if (this.segments.length === 1) return this.segments[0].pts.map(([lng, lat]) => new QqLngLat(lng, lat));
    return this.segments.map(seg => seg.pts.map(([lng, lat]) => new QqLngLat(lng, lat)));
  }
  override setOptions(opts: Record<string, unknown>) {
    if (opts.path) this._setParsedPaths(parseMultiPolyline(opts.path));
    super.setOptions(opts);
  }
  override getBounds() {
    if (!this.bbox) return new QqBounds([0, 0], [0, 0]);
    return new QqBounds([this.bbox[0], this.bbox[1]], [this.bbox[2], this.bbox[3]]);
  }
  override hasValidBounds() { return this.segments.length > 0; }

  draw(ctx: CanvasRenderingContext2D, _map: QqMap, proj: FrameProjector) {
    if (!this.visible || !this.segments.length || !this.bbox) return;
    if (
      this.bbox[2] < proj.minLng || this.bbox[0] > proj.maxLng
      || this.bbox[3] < proj.minLat || this.bbox[1] > proj.maxLat
    ) {
      return;
    }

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
      for (let s = 0; s < this.segments.length; s++) {
        const seg = this.segments[s];
        if (
          seg.maxLng < proj.minLng || seg.minLng > proj.maxLng
          || seg.maxLat < proj.minLat || seg.minLat > proj.maxLat
        ) {
          continue;
        }
        const pts = seg.pts;
        const len = pts.length;
        if (len < 2) continue;
        let lastX = proj.projectX(pts[0][0]);
        let lastY = proj.projectY(pts[0][1]);
        ctx.moveTo(lastX, lastY);
        const lastIdx = len - 1;
        for (let i = 1; i < len; i++) {
          const x = proj.projectX(pts[i][0]);
          const y = proj.projectY(pts[i][1]);
          if (i !== lastIdx && Math.abs(x - lastX) < 0.75 && Math.abs(y - lastY) < 0.75) continue;
          ctx.lineTo(x, y);
          lastX = x;
          lastY = y;
        }
      }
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
      const sz = Math.max(3, strokeWeight * 0.42);
      for (let s = 0; s < this.segments.length; s++) {
        const seg = this.segments[s];
        if (
          seg.maxLng < proj.minLng || seg.minLng > proj.maxLng
          || seg.maxLat < proj.minLat || seg.minLat > proj.maxLat
        ) {
          continue;
        }
        const pts = seg.pts;
        let carry = spacing * 0.5;
        let ax = proj.projectX(pts[0][0]);
        let ay = proj.projectY(pts[0][1]);
        for (let i = 1; i < pts.length; i++) {
          const bx = proj.projectX(pts[i][0]);
          const by = proj.projectY(pts[i][1]);
          const segLen = Math.hypot(bx - ax, by - ay);
          if (segLen < 1) {
            ax = bx;
            ay = by;
            continue;
          }
          const angle = Math.atan2(by - ay, bx - ax);
          let d = carry;
          while (d <= segLen) {
            const t = d / segLen;
            const x = ax + (bx - ax) * t;
            const y = ay + (by - ay) * t;
            if (x >= -16 && y >= -16 && x <= proj.width + 16 && y <= proj.height + 16) {
              ctx.save();
              ctx.translate(x, y);
              ctx.rotate(angle);
              ctx.beginPath();
              ctx.moveTo(-sz, -sz * 0.75);
              ctx.lineTo(sz * 0.4, 0);
              ctx.lineTo(-sz, sz * 0.75);
              ctx.stroke();
              ctx.restore();
            }
            d += spacing;
          }
          carry = d - segLen;
          ax = bx;
          ay = by;
        }
      }
    }
    ctx.restore();
  }

  override hitTest(px: number, py: number, _map: QqMap, proj: FrameProjector): boolean {
    if (!this.visible || !this.segments.length || !this.bbox) return false;
    if (
      this.bbox[2] < proj.minLng || this.bbox[0] > proj.maxLng
      || this.bbox[3] < proj.minLat || this.bbox[1] > proj.maxLat
    ) {
      return false;
    }
    const threshold = Math.max(7, Number(this.options.strokeWeight ?? 4) / 2 + 4);
    const threshSq = threshold * threshold;
    for (let s = 0; s < this.segments.length; s++) {
      const seg = this.segments[s];
      if (
        seg.maxLng < proj.minLng || seg.minLng > proj.maxLng
        || seg.maxLat < proj.minLat || seg.minLat > proj.maxLat
      ) {
        continue;
      }
      const pts = seg.pts;
      if (pts.length < 2) continue;
      let ax = proj.projectX(pts[0][0]);
      let ay = proj.projectY(pts[0][1]);
      for (let i = 1; i < pts.length; i++) {
        const bx = proj.projectX(pts[i][0]);
        const by = proj.projectY(pts[i][1]);
        if (pointToSegmentDistSq(px, py, ax, ay, bx, by) <= threshSq) return true;
        ax = bx;
        ay = by;
      }
    }
    return false;
  }
}

class QqPolygon extends BaseVectorOverlay {
  private rings: [number, number][][] = [];
  constructor(options: Record<string, unknown> = {}) {
    super(options);
    if (options.path) this.parsePath(options.path);
    if (options.map instanceof QqMap) this.setMap(options.map);
  }
  private parsePath(raw: unknown) {
    if (!Array.isArray(raw) || !raw.length) { this.rings = []; return; }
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
  override getBounds() { return boundsFromPoints(this.rings.flat()) ?? new QqBounds([0, 0], [0, 0]); }
  override hasValidBounds() { return this.rings.length > 0; }

  draw(ctx: CanvasRenderingContext2D, _map: QqMap, proj: FrameProjector) {
    if (!this.visible || !this.rings.length) return;
    ctx.save();
    ctx.beginPath();
    for (const ring of this.rings) {
      if (ring.length < 3) continue;
      ctx.moveTo(proj.projectX(ring[0][0]), proj.projectY(ring[0][1]));
      for (let i = 1; i < ring.length; i++) {
        ctx.lineTo(proj.projectX(ring[i][0]), proj.projectY(ring[i][1]));
      }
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

class QqCircleMarker extends BaseVectorOverlay {
  private center: [number, number] | null = null;
  constructor(options: Record<string, unknown> = {}) {
    super(options);
    this.center = extractPair(options.center as AMapLngLatLike);
    if (options.map instanceof QqMap) this.setMap(options.map);
  }
  getCenter() {
    return this.center ? new QqLngLat(this.center[0], this.center[1]) : new QqLngLat(0, 0);
  }
  setCenter(center: AMapLngLatLike) {
    this.center = extractPair(center);
    this.map?._scheduleVectorDraw();
  }
  override setOptions(opts: Record<string, unknown>) {
    if (opts.center) this.center = extractPair(opts.center as AMapLngLatLike);
    super.setOptions(opts);
  }
  override getBounds() { return (this.center ? boundsFromPoints([this.center]) : undefined) ?? new QqBounds([0, 0], [0, 0]); }
  override hasValidBounds() { return this.center !== null; }

  draw(ctx: CanvasRenderingContext2D, _map: QqMap, proj: FrameProjector) {
    if (!this.visible || !this.center) return;
    const x = proj.projectX(this.center[0]);
    const y = proj.projectY(this.center[1]);
    const radius = Number(this.options.radius ?? 6);
    if (x < -radius - 6 || y < -radius - 6 || x > proj.width + radius + 6 || y > proj.height + radius + 6) return;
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

  override hitTest(px: number, py: number, _map: QqMap, proj: FrameProjector): boolean {
    if (!this.visible || !this.center) return false;
    const x = proj.projectX(this.center[0]);
    const y = proj.projectY(this.center[1]);
    const r = Number(this.options.radius ?? 6) + 5;
    return (px - x) ** 2 + (py - y) ** 2 <= r * r;
  }
}

class QqMarker extends EventEmitter implements AMapMarker {
  private map: QqMap | null = null;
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
    this.el.style.cssText = 'position:absolute;top:0;left:0;pointer-events:auto;will-change:transform;';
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
        lnglat: new QqLngLat(this.pos[0], this.pos[1]),
        target: this,
        originEvent: e,
        stopPropagation: () => e.stopPropagation(),
      });
    });
    this.el.addEventListener('mouseenter', e => {
      this.emit('mouseover', { lnglat: new QqLngLat(this.pos[0], this.pos[1]), target: this, originEvent: e });
    });
    this.el.addEventListener('mouseleave', e => {
      this.emit('mouseout', { lnglat: new QqLngLat(this.pos[0], this.pos[1]), target: this, originEvent: e });
    });
    if (options.draggable) this._wireDrag();
    if (options.map instanceof QqMap) this.setMap(options.map);
  }

  private _wireDrag() {
    let dragging = false;
    const onMove = (e: PointerEvent) => {
      if (!dragging || !this.map) return;
      const rect = this.map.getContainer().getBoundingClientRect();
      const ll = this.map.containerToLngLat(new QqPixel(e.clientX - rect.left, e.clientY - rect.top));
      this.pos = [ll.lng, ll.lat];
      this.syncPosition();
      this.emit('dragging', { lnglat: ll, target: this, originEvent: e });
    };
    const onUp = (e: PointerEvent) => {
      if (!dragging) return;
      dragging = false;
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      this.emit('dragend', { lnglat: new QqLngLat(this.pos[0], this.pos[1]), target: this, originEvent: e });
    };
    this.el.addEventListener('pointerdown', e => {
      if (e.button !== 0) return;
      e.stopPropagation();
      dragging = true;
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
    });
  }

  private anchorTransform(): string {
    const a = String(this.options.anchor || 'top-left');
    const map: Record<string, string> = {
      'top-left': 'translate(0%, 0%)',
      'top-center': 'translate(-50%, 0%)',
      'top-right': 'translate(-100%, 0%)',
      'middle-left': 'translate(0%, -50%)',
      'center': 'translate(-50%, -50%)',
      'middle-right': 'translate(-100%, -50%)',
      'bottom-left': 'translate(0%, -100%)',
      'bottom-center': 'translate(-50%, -100%)',
      'bottom-right': 'translate(-100%, -100%)',
    };
    return map[a] || 'translate(0%, 0%)';
  }

  syncPosition() {
    if (!this.map) return;
    if (!this.visible) {
      this.el.style.display = 'none';
      return;
    }
    const [x, y] = this.map._project(this.pos);
    const offset = this.options.offset as AMapPixel | undefined;
    const ox = offset ? (offset.x ?? 0) : 0;
    const oy = offset ? (offset.y ?? 0) : 0;
    this.el.style.display = '';
    this.el.style.transform = `translate3d(${x + ox}px, ${y + oy}px, 0) ${this.anchorTransform()}`;
  }

  setMap(map: unknown) {
    const next = map instanceof QqMap ? map : null;
    if (this.map === next) return;
    if (this.map) {
      this.map._removeDomMarker(this);
      this.el.remove();
    }
    this.map = next;
    if (next) {
      next._attachDomNode(this.el);
      next._addDomMarker(this);
      this.syncPosition();
    }
  }
  getMap() { return this.map; }
  show() { this.visible = true; this.syncPosition(); }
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
    this.syncPosition();
  }
  getPosition() { return new QqLngLat(this.pos[0], this.pos[1]); }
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
  getBounds() { return boundsFromPoints([this.pos]) ?? new QqBounds([0, 0], [0, 0]); }
}

class QqOverlayGroup extends EventEmitter implements AMapOverlayGroup {
  private map: QqMap | null = null;
  private items: AMapOverlay[] = [];
  private visible = true;

  constructor(overlays: unknown[] = []) {
    super();
    this.addOverlays(overlays);
  }
  setMap(map: unknown) {
    const next = map instanceof QqMap ? map : null;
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

class QqInfoWindow implements AMapInfoWindow {
  private map: QqMap | null = null;
  private el: HTMLDivElement;
  private pos: [number, number] | null = null;
  private offset: [number, number];

  constructor(options: Record<string, unknown> = {}) {
    const offset = options.offset as AMapPixel | undefined;
    this.offset = offset ? [offset.x ?? 0, offset.y ?? -10] : [0, -10];
    this.el = document.createElement('div');
    this.el.style.cssText = 'position:absolute;top:0;left:0;z-index:600;pointer-events:auto;background:#fff;border-radius:12px;box-shadow:0 8px 24px rgba(15,23,42,0.16);padding:8px 10px;';
    if (options.content) this.setContent(options.content as string | HTMLElement);
  }
  setContent(content: string | HTMLElement) {
    this.el.innerHTML = '';
    if (typeof content === 'string') this.el.innerHTML = content;
    else this.el.appendChild(content);
  }
  syncPosition() {
    if (!this.map || !this.pos) return;
    const [x, y] = this.map._project(this.pos);
    this.el.style.transform = `translate3d(${x + this.offset[0]}px, ${y + this.offset[1]}px, 0) translate(-50%, -100%)`;
  }
  open(map: unknown, position: unknown) {
    if (!(map instanceof QqMap)) return;
    const pair = extractPair(position as AMapLngLatLike);
    if (!pair) return;
    if (this.map && this.map !== map) this.close();
    this.map = map;
    this.pos = pair;
    map._attachDomNode(this.el);
    map._addInfoWindow(this);
    this.syncPosition();
  }
  setPosition(position: AMapLngLatLike) {
    const pair = extractPair(position);
    if (!pair) return;
    this.pos = pair;
    this.syncPosition();
  }
  close() {
    if (this.map) {
      this.map._removeInfoWindow(this);
      this.el.remove();
      this.map = null;
    }
  }
}

class QqCustomLayer implements AMapTileLayer {
  private map: QqMap | null = null;
  private canvas: HTMLCanvasElement;
  private options: Record<string, unknown>;
  render?: () => void;

  constructor(canvas: HTMLCanvasElement, options: Record<string, unknown> = {}) {
    this.canvas = canvas;
    this.options = { ...options };
  }
  setMap(map: unknown) {
    const next = map instanceof QqMap ? map : null;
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

class QqCustomTileLayer implements AMapTileLayer {
  private map: QqMap | null = null;
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D | null;
  private options: Record<string, unknown>;
  private lastView = '';
  private cache = new OverviewCache(() => {
    this.lastView = '';
    this.scheduleDraw();
  });
  private opacity = 1;
  private visible = true;
  private raf = 0;
  private tintColor: string | null = null;
  private categoryFilter: { palette: [number, number, number][]; allowed: boolean[]; tint?: [number, number, number] } | null = null;

  constructor(options: Record<string, unknown> = {}) {
    this.options = { ...options };
    this.opacity = typeof options.opacity === 'number' ? options.opacity : 1;
    this.canvas = document.createElement('canvas');
    this.ctx = this.canvas.getContext('2d');
  }
  setMap(map: unknown) {
    const next = map instanceof QqMap ? map : null;
    if (this.map === next) return;
    if (this.map) {
      cancelAnimationFrame(this.raf);
      this.raf = 0;
      this.lastView = '';
      this.cache.clear();
      this.canvas.width = this.canvas.height = 0;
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
  setTintColor(color: string | null) {
    if (this.tintColor === color) return;
    this.tintColor = color;
    this.lastView = '';
    this.scheduleDraw();
  }
  setCategoryFilter(filter: { palette: [number, number, number][]; allowed: boolean[]; tint?: [number, number, number] } | null) {
    this.categoryFilter = filter;
    this.lastView = '';
    this.scheduleDraw();
  }
  reload() { this.lastView = ''; this.cache.clear(); this.scheduleDraw(); }
  scheduleDraw() {
    if (!this.raf) this.raf = requestAnimationFrame(() => this.draw());
  }
  draw() {
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0;
    if (!this.map || !this.ctx || !this.visible || this.opacity <= 0) return;
    const getTileUrl = this.options.getTileUrl as ((x: number, y: number, z: number) => string) | undefined;
    if (!getTileUrl) return;
    const size = this.map.getSize();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const bounds = this.map.getBounds();
    const sw = bounds.getSouthWest();
    const ne = bounds.getNorthEast();
    const zoom = this.map.getZoom();
    const view = [size.width, size.height, dpr, zoom, sw.lng, sw.lat, ne.lng, ne.lat].join('/');
    if (view === this.lastView) return;
    this.lastView = view;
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
    const rawZ = Math.floor(zoom);
    const z = dataZooms ? Math.max(dataZooms[0], Math.min(dataZooms[1], rawZ)) : Math.max(2, Math.min(18, rawZ));
    const n = 2 ** z;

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

    this.cache.beginFrame();
    for (let x = minX; x <= maxX; x++) {
      for (let y = minY; y <= maxY; y++) {
        const key = `${z}/${x}/${y}`;
        const url = getTileUrl(x, y, z);
        if (!url || url.startsWith('data:image/gif')) continue;
        const entry = this.cache.get(key, url);
        if (!entry) continue;
        const tl = this.map._project([tileXToLng(x), tileYToLat(y)]);
        const br = this.map._project([tileXToLng(x + 1), tileYToLat(y + 1)]);
        ctx.drawImage(entry, tl[0], tl[1], br[0] - tl[0], br[1] - tl[1]);
      }
    }
    this.cache.endFrame();
    if (this.categoryFilter) {
      const { palette, allowed, tint } = this.categoryFilter;
      const img = ctx.getImageData(0, 0, w, h);
      const data = img.data;
      const pLen = palette.length;
      for (let i = 0; i < data.length; i += 4) {
        if (data[i + 3] === 0) continue;
        const r = data[i], g = data[i + 1], b = data[i + 2];
        let bestIdx = 0;
        let bestDist = Infinity;
        for (let k = 0; k < pLen; k++) {
          const dr = r - palette[k][0];
          const dg = g - palette[k][1];
          const db = b - palette[k][2];
          const d = dr * dr + dg * dg + db * db;
          if (d < bestDist) {
            bestDist = d;
            bestIdx = k;
          }
        }
        if (!allowed[bestIdx]) {
          data[i + 3] = 0;
        } else if (tint) {
          data[i] = tint[0];
          data[i + 1] = tint[1];
          data[i + 2] = tint[2];
        }
      }
      ctx.putImageData(img, 0, 0);
    } else if (this.tintColor) {
      ctx.save();
      ctx.globalCompositeOperation = 'source-in';
      ctx.fillStyle = this.tintColor;
      ctx.fillRect(0, 0, size.width, size.height);
      ctx.restore();
    }
  }
}

class QqSatelliteLayer implements AMapTileLayer {
  private map: QqMap | null = null;
  private kind: 'satellite' | 'roadnet';
  constructor(kind: 'satellite' | 'roadnet') { this.kind = kind; }
  setMap(map: unknown) {
    const next = map instanceof QqMap ? map : null;
    if (this.map && this.map !== next) this.map._setSatelliteVisible(this.kind, false);
    this.map = next;
    if (next) next._setSatelliteVisible(this.kind, true);
  }
  setOpacity(_opacity: number) {}
  show() { this.map?._setSatelliteVisible(this.kind, true); }
  hide() { this.map?._setSatelliteVisible(this.kind, false); }
}

interface MassMarkItem {
  lng: number;
  lat: number;
  styleIdx: number;
  raw: Record<string, unknown>;
}

class QqMassMarks extends BaseVectorOverlay implements AMapMassMarks {
  private items: MassMarkItem[] = [];
  private buckets: MassMarkItem[][] = [[], [], []];
  private bbox: [number, number, number, number] | null = null;
  private opacity = 1;
  private occGrid: Uint16Array | null = null;
  private occCols = 0;
  private occRows = 0;
  private occStamp = 0;

  constructor(data: unknown[] = [], options: Record<string, unknown> = {}) {
    super(options);
    this.setData(data);
  }
  override getComplexity(): number { return this.items.length; }
  setData(data: unknown[]) {
    const items: MassMarkItem[] = [];
    const buckets: MassMarkItem[][] = [[], [], []];
    let minLng = Infinity;
    let minLat = Infinity;
    let maxLng = -Infinity;
    let maxLat = -Infinity;
    if (Array.isArray(data)) {
      for (let i = 0; i < data.length; i++) {
        const d = data[i];
        const rec = (d && typeof d === 'object' ? d : {}) as Record<string, unknown>;
        const pair = extractPair(rec.lnglat as AMapLngLatLike);
        if (!pair) continue;
        const lng = pair[0];
        const lat = pair[1];
        const rawStyle = typeof rec.style === 'number' ? rec.style : 0;
        const styleIdx = rawStyle >= 0 && rawStyle < 3 ? rawStyle : 0;
        const item: MassMarkItem = { lng, lat, styleIdx, raw: rec };
        items.push(item);
        buckets[styleIdx].push(item);
        if (lng < minLng) minLng = lng;
        if (lng > maxLng) maxLng = lng;
        if (lat < minLat) minLat = lat;
        if (lat > maxLat) maxLat = lat;
      }
    }
    this.items = items;
    this.buckets = buckets;
    this.bbox = items.length ? [minLng, minLat, maxLng, maxLat] : null;
    this.map?._scheduleVectorDraw();
  }
  setStyle(style: unknown) { this.options.style = style; this.map?._scheduleVectorDraw(); }
  setOpacity(opacity: number) { this.opacity = opacity; this.map?._scheduleVectorDraw(); }
  clear() {
    this.items = [];
    this.buckets = [[], [], []];
    this.bbox = null;
    this.map?._scheduleVectorDraw();
  }
  draw(ctx: CanvasRenderingContext2D, _map: QqMap, proj: FrameProjector) {
    if (!this.visible || !this.items.length || this.opacity <= 0 || !this.bbox) return;
    if (
      this.bbox[2] < proj.minLng || this.bbox[0] > proj.maxLng
      || this.bbox[3] < proj.minLat || this.bbox[1] > proj.maxLat
    ) {
      return;
    }

    const styleColors = ['#1d4ed8', '#0d9488', '#d97706'];
    const radius = this.items.length > 2000 ? 2.6 : 3.5;
    const useGrid = this.items.length > 1500;
    const w = proj.width;
    const h = proj.height;
    let occGrid = this.occGrid;
    let cols = this.occCols;
    if (useGrid) {
      const needCols = Math.ceil(w / 2) + 2;
      const needRows = Math.ceil(h / 2) + 2;
      if (!occGrid || this.occCols !== needCols || this.occRows !== needRows) {
        occGrid = new Uint16Array(needCols * needRows);
        this.occGrid = occGrid;
        this.occCols = needCols;
        this.occRows = needRows;
        this.occStamp = 0;
      }
      cols = needCols;
    }

    ctx.save();
    ctx.globalAlpha = this.opacity;
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1;

    // Draw lower priority (2-transfer orange) first, then 1-transfer teal, then direct blue on top
    for (let b = 2; b >= 0; b--) {
      const bucket = this.buckets[b];
      if (!bucket.length) continue;
      let stamp = 0;
      if (useGrid && occGrid) {
        this.occStamp = (this.occStamp + 1) & 0xffff;
        if (this.occStamp === 0) {
          occGrid.fill(0);
          this.occStamp = 1;
        }
        stamp = this.occStamp;
      }
      ctx.fillStyle = styleColors[b];
      ctx.beginPath();
      let drawn = 0;
      for (let i = 0; i < bucket.length; i++) {
        const item = bucket[i];
        if (
          item.lng < proj.minLng || item.lng > proj.maxLng
          || item.lat < proj.minLat || item.lat > proj.maxLat
        ) {
          continue;
        }
        const x = proj.projectX(item.lng);
        const y = proj.projectY(item.lat);
        if (x < -8 || y < -8 || x > w + 8 || y > h + 8) continue;
        if (useGrid && occGrid) {
          const gx = (x + 2) >> 1;
          const gy = (y + 2) >> 1;
          if (gx >= 0 && gx < cols && gy >= 0 && gy < this.occRows) {
            const idx = gy * cols + gx;
            if (occGrid[idx] === stamp) continue;
            occGrid[idx] = stamp;
          }
        }
        ctx.moveTo(x + radius, y);
        ctx.arc(x, y, radius, 0, Math.PI * 2);
        drawn++;
      }
      if (drawn > 0) {
        ctx.fill();
        if (drawn <= 1200) ctx.stroke();
      }
    }
    ctx.restore();
  }
  hitItem(px: number, py: number, _map: QqMap, proj: FrameProjector): { lnglat: [number, number]; raw: Record<string, unknown> } | null {
    if (!this.visible || !this.items.length || !this.bbox) return null;
    if (
      this.bbox[2] < proj.minLng || this.bbox[0] > proj.maxLng
      || this.bbox[3] < proj.minLat || this.bbox[1] > proj.maxLat
    ) {
      return null;
    }
    let best: MassMarkItem | null = null;
    let bestDistSq = 64;
    for (let i = 0; i < this.items.length; i++) {
      const item = this.items[i];
      if (
        item.lng < proj.minLng || item.lng > proj.maxLng
        || item.lat < proj.minLat || item.lat > proj.maxLat
      ) {
        continue;
      }
      const x = proj.projectX(item.lng);
      const y = proj.projectY(item.lat);
      const dSq = (px - x) * (px - x) + (py - y) * (py - y);
      if (dSq <= bestDistSq) {
        bestDistSq = dSq;
        best = item;
      }
    }
    return best ? { lnglat: [best.lng, best.lat], raw: best.raw } : null;
  }
}

export class QqMap extends EventEmitter implements AMapMap {
  private TMap: TMapGlobal;
  private tmap: any;
  private container: HTMLElement;
  private overlayRoot: HTMLDivElement;
  private vectorCanvas: HTMLCanvasElement;
  private vectorCtx: CanvasRenderingContext2D | null;
  private vectorSnapshotCanvas: HTMLCanvasElement | null = null;
  private vectorSnapshotCtx: CanvasRenderingContext2D | null = null;
  private vectorSnapshotNw: [number, number] | null = null;
  private vectorSnapshotSe: [number, number] | null = null;
  private vectorSnapshotValid = false;
  private isGesturing = false;
  private vectorOverlays = new Set<BaseVectorOverlay>();
  private customLayers = new Set<QqCustomLayer>();
  private tileCanvasLayers = new Set<QqCustomTileLayer>();
  private domMarkers = new Set<QqMarker>();
  private infoWindows = new Set<QqInfoWindow>();
  private hoveredOverlay: BaseVectorOverlay | null = null;
  private vectorRaf = 0;
  private baseOpacity = 1;
  private featuresVisible = true;
  private unlabelledVector = false;
  private pointLabelsVisible = true;
  private satelliteVisible = false;
  private roadnetVisible = false;
  private destroyed = false;
  private resizeObserver: ResizeObserver | null = null;
  [key: string]: unknown;

  constructor(TMap: TMapGlobal, container: string | HTMLElement, options: Record<string, unknown> = {}) {
    super();
    this.TMap = TMap;
    const el = typeof container === 'string' ? document.getElementById(container) : container;
    if (!el) throw new Error('Map container not found');
    this.container = el;
    if (getComputedStyle(el).position === 'static') el.style.position = 'relative';

    const centerGcj = extractPair(options.center as AMapLngLatLike) ?? [116.3912, 39.9062];
    const zoom = typeof options.zoom === 'number' ? options.zoom : 11;

    this.tmap = new TMap.Map(el, {
      center: new TMap.LatLng(centerGcj[1], centerGcj[0]),
      zoom,
      viewMode: '2D',
      rotatable: false,
      pitchable: false,
      showControl: false,
      baseMap: { type: 'vector', features: ['base', 'building2d', 'label', 'point'] },
    });

    this.overlayRoot = document.createElement('div');
    // Must sit above Tencent Map GL's internal z-index (~1000) while staying isolated inside #busline-map-container.
    this.overlayRoot.style.cssText = 'position:absolute;inset:0;pointer-events:none;z-index:2000;overflow:hidden;';
    el.appendChild(this.overlayRoot);

    this.vectorCanvas = document.createElement('canvas');
    this.vectorCanvas.style.cssText = 'position:absolute;inset:0;pointer-events:none;z-index:20;';
    this.overlayRoot.appendChild(this.vectorCanvas);
    this.vectorCtx = this.vectorCanvas.getContext('2d');

    const onFrame = () => {
      if (this.destroyed) return;
      this._drawVectors();
      for (const layer of this.customLayers) layer.triggerRender();
      for (const layer of this.tileCanvasLayers) layer.draw();
      for (const marker of this.domMarkers) marker.syncPosition();
      for (const iw of this.infoWindows) iw.syncPosition();
    };

    let frameRaf = 0;
    const scheduleFrame = () => {
      if (this.destroyed || frameRaf) return;
      frameRaf = requestAnimationFrame(() => {
        frameRaf = 0;
        onFrame();
      });
    };

    let zoomSettleTimer = 0;
    let panSettleTimer = 0;
    let zooming = false;
    let panning = false;
    let lastZoom = zoom;

    this.tmap.on('panstart', () => {
      if (!panning) {
        panning = true;
        this.isGesturing = true;
        this._captureVectorSnapshot();
        this.emit('movestart', { lnglat: this.getCenter() });
      }
    });
    this.tmap.on('pan', () => {
      if (!panning) {
        panning = true;
        this.isGesturing = true;
        this._captureVectorSnapshot();
        this.emit('movestart', { lnglat: this.getCenter() });
      }
      scheduleFrame();
      this.emit('mapmove', { lnglat: this.getCenter() });
      window.clearTimeout(panSettleTimer);
      panSettleTimer = window.setTimeout(() => {
        if (!panning) return;
        panning = false;
        if (!zooming) {
          this.isGesturing = false;
          this._invalidateVectorSnapshot();
        }
        scheduleFrame();
        this.emit('moveend', { lnglat: this.getCenter() });
      }, 160);
    });
    this.tmap.on('panend', () => {
      window.clearTimeout(panSettleTimer);
      panning = false;
      if (!zooming) {
        this.isGesturing = false;
        this._invalidateVectorSnapshot();
      }
      scheduleFrame();
      this.emit('moveend', { lnglat: this.getCenter() });
    });
    this.tmap.on('zoom', () => {
      if (!zooming) {
        zooming = true;
        this.isGesturing = true;
        this._captureVectorSnapshot();
        this.emit('zoomstart', { lnglat: this.getCenter() });
      }
      scheduleFrame();
      this.emit('zoomchange', { lnglat: this.getCenter() });
      window.clearTimeout(zoomSettleTimer);
      zoomSettleTimer = window.setTimeout(() => {
        zooming = false;
        if (!panning) {
          this.isGesturing = false;
          this._invalidateVectorSnapshot();
        }
        const z = this.getZoom();
        if (Math.abs(z - lastZoom) > 0.001) lastZoom = z;
        scheduleFrame();
        this.emit('zoomend', { lnglat: this.getCenter() });
      }, 140);
    });
    this.tmap.on('idle', () => {
      if (panning || zooming) return;
      this.isGesturing = false;
      this._invalidateVectorSnapshot();
      scheduleFrame();
      this.emit('moveend', { lnglat: this.getCenter() });
    });
    this.tmap.on('bounds_changed', () => {
      scheduleFrame();
    });
    this.tmap.on('resize', () => {
      this._invalidateVectorSnapshot();
      scheduleFrame();
      this.emit('resize', { lnglat: this.getCenter() });
    });

    this.tmap.on('click', (e: any) => {
      const lat = e?.latLng?.getLat?.() ?? e?.latLng?.lat;
      const lng = e?.latLng?.getLng?.() ?? e?.latLng?.lng;
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;
      const lnglat = new QqLngLat(lng, lat);
      const [px, py] = this._project([lng, lat]);
      const pixel = new QqPixel(px, py);
      const proj = this._createFrameProjector();
      const hit = this._findTopHit(px, py, 'click', proj);
      if (hit) {
        if (hit instanceof QqMassMarks) {
          const item = hit.hitItem(px, py, this, proj);
          if (item) hit.emit('click', { lnglat, pixel, target: hit, data: item.raw, originEvent: e?.originalEvent });
          if (hit.options.bubble !== true) return;
        } else {
          hit.emit('click', { lnglat, pixel, target: hit, originEvent: e?.originalEvent });
          if (hit.options.bubble !== true) return;
        }
      }
      this.emit('click', { lnglat, pixel, originEvent: e?.originalEvent });
    });

    this.tmap.on('mousemove', (e: any) => {
      const hasMapMove = this.hasListeners('mousemove');
      let hasOverlayHover = false;
      if (!panning && !zooming) {
        for (const overlay of this.vectorOverlays) {
          if (overlay.hasListeners('mouseover') || overlay.hasListeners('mouseout')) {
            hasOverlayHover = true;
            break;
          }
        }
      }
      if (!hasMapMove && !hasOverlayHover) return;
      const lat = e?.latLng?.getLat?.() ?? e?.latLng?.lat;
      const lng = e?.latLng?.getLng?.() ?? e?.latLng?.lng;
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;
      const lnglat = new QqLngLat(lng, lat);
      const [px, py] = this._project([lng, lat]);
      const pixel = new QqPixel(px, py);
      if (hasOverlayHover) {
        const proj = this._createFrameProjector();
        const hit = this._findTopHit(px, py, 'hover', proj);
        if (hit !== this.hoveredOverlay) {
          if (this.hoveredOverlay) {
            this.hoveredOverlay.emit('mouseout', { lnglat, pixel, target: this.hoveredOverlay, originEvent: e?.originalEvent });
          }
          this.hoveredOverlay = hit;
          if (hit) {
            hit.emit('mouseover', { lnglat, pixel, target: hit, originEvent: e?.originalEvent });
          }
        }
      }
      if (hasMapMove) {
        this.emit('mousemove', { lnglat, pixel, originEvent: e?.originalEvent });
      }
    });

    this.tmap.on('mousedown', (e: any) => {
      const lat = e?.latLng?.getLat?.() ?? e?.latLng?.lat ?? 0;
      const lng = e?.latLng?.getLng?.() ?? e?.latLng?.lng ?? 0;
      const [px, py] = this._project([lng, lat]);
      this.emit('mousedown', { lnglat: new QqLngLat(lng, lat), pixel: new QqPixel(px, py), originEvent: e?.originalEvent });
    });
    this.tmap.on('mouseup', (e: any) => {
      const lat = e?.latLng?.getLat?.() ?? e?.latLng?.lat ?? 0;
      const lng = e?.latLng?.getLng?.() ?? e?.latLng?.lng ?? 0;
      const [px, py] = this._project([lng, lat]);
      this.emit('mouseup', { lnglat: new QqLngLat(lng, lat), pixel: new QqPixel(px, py), originEvent: e?.originalEvent });
    });

    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => onFrame());
      this.resizeObserver.observe(el);
    }
    this._syncBaseMap();
    requestAnimationFrame(() => onFrame());
  }

  _attachCanvas(canvas: HTMLCanvasElement) { this.overlayRoot.appendChild(canvas); }
  _attachDomNode(node: HTMLElement) { this.overlayRoot.appendChild(node); }
  _addVectorOverlay(overlay: BaseVectorOverlay) { this.vectorOverlays.add(overlay); this._scheduleVectorDraw(); }
  _removeVectorOverlay(overlay: BaseVectorOverlay) {
    this.vectorOverlays.delete(overlay);
    if (this.hoveredOverlay === overlay) this.hoveredOverlay = null;
    this._scheduleVectorDraw();
  }
  _addCustomLayer(layer: QqCustomLayer) { this.customLayers.add(layer); }
  _removeCustomLayer(layer: QqCustomLayer) { this.customLayers.delete(layer); }
  _addTileCanvasLayer(layer: QqCustomTileLayer) { this.tileCanvasLayers.add(layer); }
  _removeTileCanvasLayer(layer: QqCustomTileLayer) { this.tileCanvasLayers.delete(layer); }
  _addDomMarker(marker: QqMarker) { this.domMarkers.add(marker); }
  _removeDomMarker(marker: QqMarker) { this.domMarkers.delete(marker); }
  _addInfoWindow(iw: QqInfoWindow) { this.infoWindows.add(iw); }
  _removeInfoWindow(iw: QqInfoWindow) { this.infoWindows.delete(iw); }

  _scheduleVectorDraw() {
    if (this.destroyed) return;
    this._invalidateVectorSnapshot();
    cancelAnimationFrame(this.vectorRaf);
    this.vectorRaf = requestAnimationFrame(() => this._drawVectors());
  }

  _project(pair: [number, number]): [number, number] {
    try {
      const pt = this.tmap.projectToContainer(new this.TMap.LatLng(pair[1], pair[0]));
      return [pt?.x ?? 0, pt?.y ?? 0];
    } catch {
      return [0, 0];
    }
  }

  private _hasHeavyVectors(): boolean {
    let total = 0;
    for (const overlay of this.vectorOverlays) {
      total += overlay.getComplexity();
      if (total > 800) return true;
    }
    return false;
  }

  private _invalidateVectorSnapshot() {
    this.vectorSnapshotValid = false;
  }

  private _captureVectorSnapshot() {
    if (this.vectorSnapshotValid || !this._hasHeavyVectors()) return;
    const w = this.vectorCanvas.width;
    const h = this.vectorCanvas.height;
    if (w <= 0 || h <= 0) return;
    try {
      const bounds = this.getBounds();
      const sw = bounds.getSouthWest();
      const ne = bounds.getNorthEast();
      if (!this.vectorSnapshotCanvas) {
        this.vectorSnapshotCanvas = document.createElement('canvas');
        this.vectorSnapshotCtx = this.vectorSnapshotCanvas.getContext('2d');
      }
      if (!this.vectorSnapshotCtx) return;
      if (this.vectorSnapshotCanvas.width !== w || this.vectorSnapshotCanvas.height !== h) {
        this.vectorSnapshotCanvas.width = w;
        this.vectorSnapshotCanvas.height = h;
      }
      this.vectorSnapshotCtx.setTransform(1, 0, 0, 1, 0, 0);
      this.vectorSnapshotCtx.clearRect(0, 0, w, h);
      this.vectorSnapshotCtx.drawImage(this.vectorCanvas, 0, 0);
      this.vectorSnapshotNw = [sw.lng, ne.lat];
      this.vectorSnapshotSe = [ne.lng, sw.lat];
      this.vectorSnapshotValid = true;
    } catch {
      this.vectorSnapshotValid = false;
    }
  }

  private _createFrameProjector(): FrameProjector {
    const size = this.getSize();
    try {
      const bounds = this.getBounds();
      const sw = bounds.getSouthWest();
      const ne = bounds.getNorthEast();
      const mxSW = lngToMercX(sw.lng);
      const mxNE = lngToMercX(ne.lng);
      const mySW = latToMercY(sw.lat);
      const myNE = latToMercY(ne.lat);
      const dmx = mxNE - mxSW;
      const dmy = myNE - mySW;
      if (Math.abs(dmx) > 1e-10 && Math.abs(dmy) > 1e-10) {
        const pSW = this._project([sw.lng, sw.lat]);
        const pNE = this._project([ne.lng, ne.lat]);
        const scaleX = (pNE[0] - pSW[0]) / dmx;
        const scaleY = (pNE[1] - pSW[1]) / dmy;
        const x0 = pSW[0];
        const y0 = pSW[1];
        const lngPad = Math.max(0.02, Math.abs(ne.lng - sw.lng) * 0.15);
        const latPad = Math.max(0.02, Math.abs(ne.lat - sw.lat) * 0.15);
        return {
          width: size.width,
          height: size.height,
          minLng: Math.min(sw.lng, ne.lng) - lngPad,
          maxLng: Math.max(sw.lng, ne.lng) + lngPad,
          minLat: Math.min(sw.lat, ne.lat) - latPad,
          maxLat: Math.max(sw.lat, ne.lat) + latPad,
          projectX: (lng: number) => x0 + (lngToMercX(lng) - mxSW) * scaleX,
          projectY: (lat: number) => y0 + (latToMercY(lat) - mySW) * scaleY,
        };
      }
    } catch {
      // Fall back to direct SDK projection if bounds are unavailable
    }
    return {
      width: size.width,
      height: size.height,
      minLng: -180,
      maxLng: 180,
      minLat: -90,
      maxLat: 90,
      projectX: (lng: number) => this._project([lng, 0])[0],
      projectY: (lat: number) => this._project([0, lat])[1],
    };
  }

  private _drawVectors() {
    if (this.destroyed || !this.vectorCtx) return;
    if (!this.vectorOverlays.size) {
      if (this.vectorCanvas.width) this.vectorCanvas.width = this.vectorCanvas.height = 0;
      this.vectorSnapshotCanvas = this.vectorSnapshotCtx = null;
      this._invalidateVectorSnapshot();
      return;
    }
    const size = this.getSize();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(1, Math.round(size.width * dpr));
    const h = Math.max(1, Math.round(size.height * dpr));
    if (this.vectorCanvas.width !== w || this.vectorCanvas.height !== h) {
      this.vectorCanvas.width = w;
      this.vectorCanvas.height = h;
      this.vectorCanvas.style.width = `${size.width}px`;
      this.vectorCanvas.style.height = `${size.height}px`;
      this._invalidateVectorSnapshot();
    }
    const ctx = this.vectorCtx;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, size.width, size.height);

    if (
      this.isGesturing
      && this.vectorSnapshotValid
      && this.vectorSnapshotCanvas
      && this.vectorSnapshotNw
      && this.vectorSnapshotSe
    ) {
      const tl = this._project(this.vectorSnapshotNw);
      const br = this._project(this.vectorSnapshotSe);
      const dw = br[0] - tl[0];
      const dh = br[1] - tl[1];
      if (Number.isFinite(dw) && Number.isFinite(dh) && dw > 1 && dh > 1) {
        ctx.drawImage(this.vectorSnapshotCanvas, tl[0], tl[1], dw, dh);
        return;
      }
    }

    const proj = this._createFrameProjector();
    const sorted = [...this.vectorOverlays].sort((a, b) => a.zIndex - b.zIndex);
    for (const overlay of sorted) overlay.draw(ctx, this, proj);
  }

  private _findTopHit(
    px: number,
    py: number,
    mode: 'click' | 'hover',
    proj: FrameProjector,
  ): BaseVectorOverlay | null {
    const sorted = [...this.vectorOverlays].sort((a, b) => b.zIndex - a.zIndex);
    for (const overlay of sorted) {
      const hasListener = mode === 'click'
        ? overlay.hasListeners('click')
        : (overlay.hasListeners('mouseover') || overlay.hasListeners('mouseout'));
      if (!hasListener) continue;
      if (overlay instanceof QqMassMarks) {
        if (overlay.hitItem(px, py, this, proj)) return overlay;
      } else if (overlay.hitTest(px, py, this, proj)) {
        return overlay;
      }
    }
    return null;
  }

  private _setBaseDomStyle(opacity: string, filter: string) {
    for (const child of Array.from(this.container.children)) {
      if (child === this.overlayRoot) continue;
      const el = child as HTMLElement;
      el.style.opacity = opacity;
      el.style.filter = filter;
    }
  }

  private _syncBaseMap() {
    if (this.destroyed) return;
    try {
      if (this.satelliteVisible && !this.unlabelledVector) {
        this._setBaseDomStyle('1', 'none');
        this.tmap.setBaseMap(
          this.roadnetVisible
            ? [{ type: 'satellite' }, { type: 'vector', features: ['label'] }]
            : { type: 'satellite' },
        );
        return;
      }
      const showBase = this.unlabelledVector || (this.featuresVisible && this.baseOpacity > 0);
      const monoFilter = 'grayscale(92%) brightness(1.06) contrast(0.9)';
      this._setBaseDomStyle(this.unlabelledVector ? '1' : showBase ? String(this.baseOpacity) : '0', showBase ? monoFilter : 'none');
      if (showBase) {
        const features = !this.unlabelledVector && this.pointLabelsVisible
          ? ['base', 'building2d', 'label', 'point']
          : ['base', 'building2d'];
        this.tmap.setBaseMap({ type: 'vector', features });
      }
    } catch {
      // Ignore TMap baseMap update errors during teardown
    }
  }

  _setSatelliteVisible(kind: 'satellite' | 'roadnet', visible: boolean) {
    if (kind === 'satellite') this.satelliteVisible = visible;
    else this.roadnetVisible = visible;
    this._syncBaseMap();
  }

  getZoom(): number { return Number(this.tmap.getZoom?.() ?? 11); }
  setZoom(zoom: number, immediately?: boolean) {
    if (immediately) this.tmap.setZoom(zoom);
    else this.tmap.easeTo({ zoom }, { duration: 220 });
  }
  zoomIn() { this.setZoom(this.getZoom() + 1); }
  zoomOut() { this.setZoom(this.getZoom() - 1); }
  getCenter(): AMapLngLat {
    const c = this.tmap.getCenter();
    return new QqLngLat(c.getLng?.() ?? c.lng, c.getLat?.() ?? c.lat);
  }
  setCenter(center: AMapLngLatLike, immediately?: boolean) {
    const pair = extractPair(center);
    if (!pair) return;
    const ll = new this.TMap.LatLng(pair[1], pair[0]);
    if (immediately) this.tmap.setCenter(ll);
    else this.tmap.easeTo({ center: ll }, { duration: 220 });
  }
  setZoomAndCenter(zoom: number, center: AMapLngLatLike, immediately?: boolean) {
    const pair = extractPair(center);
    if (!pair) return;
    const ll = new this.TMap.LatLng(pair[1], pair[0]);
    if (immediately) {
      this.tmap.setCenter(ll);
      this.tmap.setZoom(zoom);
    } else {
      this.tmap.easeTo({ center: ll, zoom }, { duration: 260 });
    }
  }
  getBounds(): AMapBounds {
    const b = this.tmap.getBounds();
    const sw = b.getSouthWest();
    const ne = b.getNorthEast();
    return new QqBounds([sw.getLng?.() ?? sw.lng, sw.getLat?.() ?? sw.lat], [ne.getLng?.() ?? ne.lng, ne.getLat?.() ?? ne.lat]);
  }
  setBounds(bounds: AMapBounds, immediately?: boolean, avoid?: number[]) {
    const sw = extractPair(bounds.getSouthWest());
    const ne = extractPair(bounds.getNorthEast());
    if (!sw || !ne) return;
    const tBounds = new this.TMap.LatLngBounds(
      new this.TMap.LatLng(sw[1], sw[0]),
      new this.TMap.LatLng(ne[1], ne[0]),
    );
    const padding = Array.isArray(avoid) && avoid.length === 4
      ? { top: avoid[0], bottom: avoid[1], left: avoid[2], right: avoid[3] }
      : 32;
    this.tmap.fitBounds(tBounds, { padding, ease: immediately ? undefined : { duration: 260 } });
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
    this.setBounds(new QqBounds([minLng, minLat], [maxLng, maxLat]), immediately, avoid);
    if (typeof maxZoom === 'number' && this.getZoom() > maxZoom) this.setZoom(maxZoom, immediately);
  }
  getSize() {
    return new QqSize(this.container.clientWidth || 1, this.container.clientHeight || 1);
  }
  resize() { this.tmap.resize?.(); }
  getContainer() { return this.container; }
  getLayers(): AMapTileLayer[] {
    return [{
      setMap: () => {},
      setOpacity: (value: number) => {
        this.baseOpacity = value;
        this._syncBaseMap();
      },
    }];
  }
  setUnlabelledVector(enabled: boolean) {
    this.unlabelledVector = enabled;
    this._syncBaseMap();
  }
  setFeatures(features: string[]) {
    this.featuresVisible = Array.isArray(features) && features.length > 0;
    this.pointLabelsVisible = Array.isArray(features) && features.includes('point');
    this._syncBaseMap();
  }
  setMapStyle(_style: string) {}
  setStatus(status: Record<string, unknown>) {
    if (typeof status.dragEnable === 'boolean') this.tmap.setDraggable?.(status.dragEnable);
    if (typeof status.zoomEnable === 'boolean') this.tmap.setScrollable?.(status.zoomEnable);
  }
  setDefaultCursor(cursor: string) {
    this.container.style.cursor = cursor;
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
    this.resizeObserver?.disconnect();
    for (const layer of this.tileCanvasLayers) layer.setMap(null);
    this.overlayRoot.remove();
    try { this.tmap.destroy?.(); } catch {}
  }
  lngLatToContainer(lnglat: AMapLngLatLike): AMapPixel {
    const pair = extractPair(lnglat) ?? [0, 0];
    const [x, y] = this._project(pair);
    return new QqPixel(x, y);
  }
  containerToLngLat(pixel: AMapPixel): AMapLngLat {
    const x = typeof pixel.getX === 'function' ? pixel.getX() : pixel.x;
    const y = typeof pixel.getY === 'function' ? pixel.getY() : pixel.y;
    const ll = this.tmap.unprojectFromContainer(new this.TMap.Point(x, y));
    return new QqLngLat(ll?.getLng?.() ?? ll?.lng ?? 0, ll?.getLat?.() ?? ll?.lat ?? 0);
  }
  plugin(_plugins: string | string[], callback: () => void) { callback(); }
  getCity(callback: (result: { province?: string; city?: string; district?: string; citycode?: string }) => void) {
    const geocoder = new TencentGeocoder();
    geocoder.getAddress(this.getCenter(), (status, res: any) => {
      if (status === 'complete') callback(res?.regeocode?.addressComponent ?? {});
      else callback({});
    });
  }
}

export async function loadTencentMapSdk(key: string): Promise<AMapNamespace> {
  const TMap = await loadTMapScript(key);
  class BoundMap extends QqMap {
    constructor(container: string | HTMLElement, options?: Record<string, unknown>) {
      super(TMap, container, options);
    }
  }
  const TileLayerCtor = Object.assign(QqCustomTileLayer, {
    Satellite: class extends QqSatelliteLayer { constructor() { super('satellite'); } },
    RoadNet: class extends QqSatelliteLayer { constructor() { super('roadnet'); } },
  });

  return {
    Map: BoundMap as unknown as AMapNamespace['Map'],
    Polyline: QqPolyline as unknown as AMapNamespace['Polyline'],
    Polygon: QqPolygon as unknown as AMapNamespace['Polygon'],
    Circle: QqCircleMarker as unknown as AMapNamespace['Circle'],
    CircleMarker: QqCircleMarker as unknown as AMapNamespace['CircleMarker'],
    Marker: QqMarker as unknown as AMapNamespace['Marker'],
    Text: QqMarker as unknown as AMapNamespace['Text'],
    OverlayGroup: QqOverlayGroup as unknown as AMapNamespace['OverlayGroup'],
    InfoWindow: QqInfoWindow as unknown as AMapNamespace['InfoWindow'],
    MassMarks: QqMassMarks as unknown as AMapNamespace['MassMarks'],
    CustomLayer: QqCustomLayer as unknown as AMapNamespace['CustomLayer'],
    Pixel: QqPixel as unknown as AMapNamespace['Pixel'],
    Size: QqSize as unknown as AMapNamespace['Size'],
    Bounds: QqBounds as unknown as AMapNamespace['Bounds'],
    LngLat: QqLngLat as unknown as AMapNamespace['LngLat'],
    TileLayer: TileLayerCtor as unknown as AMapNamespace['TileLayer'],
    Driving: TencentDriving as unknown as AMapNamespace['Driving'],
    Walking: TencentWalking as unknown as AMapNamespace['Walking'],
    Geocoder: TencentGeocoder as unknown as AMapNamespace['Geocoder'],
    Geolocation: TencentGeolocation as unknown as AMapNamespace['Geolocation'],
    DistrictSearch: TencentDistrictSearch as unknown as AMapNamespace['DistrictSearch'],
    PlaceSearch: TencentPlaceSearch as unknown as AMapNamespace['PlaceSearch'],
    StationSearch: TencentStationSearch as unknown as AMapNamespace['StationSearch'],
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
    plugin(_plugins: string | string[], callback: () => void) { callback(); },
  };
}
