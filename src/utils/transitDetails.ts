import { transitStationStyle } from './cityOverview';
import type { ViewportPlatform } from '../components/ViewportTransitLayer';
import { fullContestRouteName } from './contestRouteName';
import { distanceMeters } from './localTransit';
import { isAutoHailStopName } from './hailStop';
import { stationGroupRadius, platformNameKey } from './stopIdentity';
import type { TileRoute, TransitPoint as Point } from './transitTiles';

type Anchor = { x: number; y: number; angle: number; labels: Set<string>; suspended: boolean };
type Box = { x: number; y: number; halfWidth: number; halfHeight: number };

export function stationRelations(platforms: ViewportPlatform[]) {
  const byName = new Map<string, ViewportPlatform[][]>();
  for (const platform of platforms) {
    const key = platformNameKey(platform.name);
    if (!key) continue;
    const groups = byName.get(key) ?? [];
    const { lng, lat } = platform.location;
    const group = groups.find(peers => peers.every(peer =>
      peer.road?.rail === platform.road?.rail &&
      distanceMeters([peer.location.lng, peer.location.lat], [lng, lat]) <= stationGroupRadius));
    if (group) group.push(platform);
    else groups.push([platform]);
    byName.set(key, groups);
  }
  return [...byName.values()].flat();
}

// Rounded outlines also work for collinear points and a single platform.
function stationOutline(points: Point[]) {
  const sorted = [...points].sort(([x, y], [u, v]) => x - u || y - v);
  function half(sequence: Point[]) {
    const chain: Point[] = [];
    for (const point of sequence) {
      while (chain.length >= 2) {
        const [ax, ay] = chain[chain.length - 2], [bx, by] = chain[chain.length - 1];
        if ((bx - ax) * (point[1] - ay) > (by - ay) * (point[0] - ax)) break;
        chain.pop();
      }
      chain.push(point);
    }
    return chain;
  }
  const outline = new Path2D();
  outline.moveTo(...sorted[0]);
  for (const point of [...half(sorted), ...half(sorted.reverse())]) outline.lineTo(...point);
  outline.closePath();
  return outline;
}

export function createTransitDetails(ctx: CanvasRenderingContext2D, width: number, height: number, zoom: number, editorPage = false) {
  const candidates: Anchor[] = [];
  const occupied: Box[] = [];
  const spacing = 48;
  const limit = Math.min(4000, Math.ceil(width * height / 180));
  const repeat = zoom >= 16 ? 240 : 320;
  const buckets = new Map<number, Anchor[]>();
  const stride = Math.ceil(width / spacing) + 4;
  // Only bundle text on the same directed stroke, even on a divided road.
  function sample(x: number, y: number, angle: number, label: string, suspended: boolean) {
    const key = Math.floor(y / spacing) * stride + Math.floor(x / spacing);
    const cos = Math.cos(angle), sin = Math.sin(angle);
    for (let row = -1; row <= 1; row++) {
      for (let col = -1; col <= 1; col++) {
        const nearby = buckets.get(key + row * stride + col);
        if (!nearby) continue;
        for (const other of nearby) {
          const dx = other.x - x, dy = other.y - y;
          if (other.suspended !== suspended || Math.cos(other.angle - angle) < 0.993 ||
              Math.abs(dx * sin - dy * cos) > 3 || Math.abs(dx * cos + dy * sin) > spacing / 2) continue;
          other.labels.add(label);
          return;
        }
      }
    }
    const anchor = { x, y, angle, labels: new Set([label]), suspended };
    candidates.push(anchor);
    const bucket = buckets.get(key) ?? [];
    bucket.push(anchor);
    buckets.set(key, bucket);
  }
  // Use the normal pointing away from the neighbouring carriageway.
  // Isolated strokes default to the right of travel in screen coordinates.
  function outside({ x, y, angle }: Anchor) {
    const key = Math.floor(y / spacing) * stride + Math.floor(x / spacing);
    const sin = Math.sin(angle), cos = Math.cos(angle);
    let side = 1, best = Infinity;
    for (let row = -2; row <= 2; row++) {
      for (let col = -2; col <= 2; col++) {
        const nearby = buckets.get(key + row * stride + col);
        if (!nearby) continue;
        for (const other of nearby) {
          const alignment = Math.cos(other.angle - angle);
          if (Math.abs(alignment) < 0.98) continue;
          const dx = other.x - x, dy = other.y - y;
          const along = Math.abs(dx * cos + dy * sin);
          const across = dy * cos - dx * sin;
          if (along > 32 || Math.abs(across) < 4 || Math.abs(across) > 80) continue;
          const score = Math.abs(across) + along / 4 + (alignment > 0 ? 90 : 0);
          if (score >= best) continue;
          best = score;
          side = -Math.sign(across);
        }
      }
    }
    return side;
  }

  function addRoute(route: TileRoute, project: (x: number, y: number) => Point, left: number, top: number, size: number) {
    if (candidates.length >= limit) return;
    const label = fullContestRouteName(route.name);
    if (!label) return;
    for (const path of editorPage ? route.paths : route.displayPaths ?? route.paths) {
      let offset = spacing / 2;
      let [x, y] = project(path[0], path[1]);
      for (let i = 2; i < path.length; i += 2) {
        const [u, v] = project(path[i], path[i + 1]);
        const dx = u - x, dy = v - y;
        const length = Math.hypot(dx, dy);
        if (!length) continue;
        while (offset < length) {
          const fraction = offset / length;
          offset += spacing;
          const tx = path[i - 2] + fraction * (path[i] - path[i - 2]);
          const ty = path[i - 1] + fraction * (path[i + 1] - path[i - 1]);
          if (tx < left || ty < top || tx >= left + size || ty >= top + size) continue;
          const px = x + fraction * dx, py = y + fraction * dy;
          if (px < 0 || px > width || py < 0 || py > height) continue;
          sample(px, py, Math.atan2(dy, dx), label, !!route.suspended);
          if (candidates.length >= limit) return;
        }
        offset -= length;
        x = u;
        y = v;
      }
    }
  }

  function place(label: string, x: number, y: number, angle: number, color: string, halo = 3.5) {
    const half = ctx.measureText(label).width / 2 + 4;
    const cos = Math.abs(Math.cos(angle)), sin = Math.abs(Math.sin(angle));
    const halfWidth = cos * half + sin * 9, halfHeight = sin * half + cos * 9;
    if (x < halfWidth || x > width - halfWidth || y < halfHeight || y > height - halfHeight) return false;
    if (occupied.some(box => Math.abs(box.x - x) < box.halfWidth + halfWidth &&
      Math.abs(box.y - y) < box.halfHeight + halfHeight)) return false;
    occupied.push({ x, y, halfWidth, halfHeight });
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(Math.cos(angle) < 0 ? angle + Math.PI : angle);
    ctx.lineWidth = halo;
    ctx.strokeStyle = '#fffef8';
    ctx.fillStyle = color;
    ctx.strokeText(label, 0, 0);
    ctx.fillText(label, 0, 0);
    ctx.restore();
    return true;
  }

  function draw(platforms: ViewportPlatform[], pixels: Map<string, Point>) {
    ctx.save();
    ctx.lineCap = ctx.lineJoin = 'round';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '500 12px system-ui, sans-serif';
    const relations = stationRelations(platforms);
    const style = transitStationStyle(editorPage ? 16 : zoom);
    ctx.save();
    ctx.globalAlpha *= style.relationOpacity;
    for (const group of relations) {
      const points = group.map(stop => pixels.get(stop.key)!);
      for (const [x, y] of points) occupied.push({ x, y, halfWidth: 7, halfHeight: 7 });
      if (points.length < 2) continue;
      const outline = stationOutline(points);
      ctx.lineWidth = style.relationWidth;
      ctx.strokeStyle = 'rgba(48,62,173,0.23)';
      ctx.fillStyle = 'rgba(48,62,173,0.13)';
      ctx.stroke(outline);
      ctx.fill(outline);
    }
    ctx.restore();
    const drawStationLabels = (minDistance: number) => {
      ctx.font = '600 12px system-ui, sans-serif';
      for (const group of relations) {
        const labelled: Point[] = [];
        for (const platform of group) {
          if (isAutoHailStopName(platform.name)) continue;
          const [x, y] = pixels.get(platform.key)!;
          if (labelled.some(([u, v]) => Math.hypot(x - u, y - v) < minDistance)) continue;
          if (place(platform.name, x, y + 18, 0, '#2f7a5b', 2.75) ||
              place(platform.name, x, y - 18, 0, '#2f7a5b', 2.75)) labelled.push([x, y]);
        }
      }
    };
    const drawRouteLabels = () => {
      ctx.font = '600 12px system-ui, sans-serif';
      const history = new Map<string, Anchor[]>();
      for (const anchor of candidates) {
        const { x, y, angle, labels, suspended } = anchor;
        const sin = Math.sin(angle), cos = Math.cos(angle);
        // Keep one label per slot. Give every line a turn before repeating nearby.
        const choices = [...labels].map(label => {
          let distance = Infinity;
          for (const prior of history.get(label) ?? []) {
            if (Math.cos(prior.angle - angle) < 0.9 || prior.suspended !== suspended) continue;
            distance = Math.min(distance, Math.hypot(prior.x - x, prior.y - y));
          }
          return { label, distance };
        }).filter(entry => entry.distance >= repeat).sort((a, b) => b.distance - a.distance);
        if (!choices.length) continue;
        const side = outside(anchor);
        for (const { label } of choices) {
          if (!place(label, x - side * 13 * sin, y + side * 13 * cos, angle,
            suspended ? '#516074' : '#154779')) continue;
          const previous = history.get(label) ?? [];
          previous.push(anchor);
          history.set(label, previous);
          break;
        }
      }
    };
    if (zoom < 16) {
      drawRouteLabels();
      drawStationLabels(zoom < 14 ? 220 : zoom < 15 ? 180 : 160);
    } else {
      drawStationLabels(140);
      drawRouteLabels();
    }
    ctx.restore();
  }
  return { addRoute, draw };
}
