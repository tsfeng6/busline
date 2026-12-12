import type { ViewportPlatform } from '../components/ViewportTransitLayer';
import { fullContestRouteName } from './contestRouteName';
import { distanceMeters } from './localTransit';
import { stationGroupRadius, stopNameKey } from './stopIdentity';
import type { TileRoute, TransitPoint as Point } from './transitTiles';

type Anchor = { x: number; y: number; angle: number; side: number; label: string; suspended: boolean };
type Box = { x: number; y: number; halfWidth: number; halfHeight: number };

export function stationRelations(platforms: ViewportPlatform[]) {
  const byName = new Map<string, ViewportPlatform[][]>();
  for (const platform of platforms) {
    const key = stopNameKey(platform.name);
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

export function createTransitDetails(ctx: CanvasRenderingContext2D, width: number, height: number, zoom: number) {
  const candidates: Anchor[] = [];
  const occupied: Box[] = [];
  const spacing = zoom >= 16 ? 116 : 164;
  const limit = Math.min(4000, Math.ceil(width * height / 180));
  function addRoute(route: TileRoute, project: (x: number, y: number) => Point, left: number, top: number, size: number) {
    if (candidates.length >= limit) return;
    const label = fullContestRouteName(route.name);
    if (!label) return;
    // Stagger shared tracks so different route numbers can fit along one stroke.
    let phase = 0;
    for (const char of label) phase = (phase * 31 + char.charCodeAt(0)) % spacing;
    for (const path of route.displayPaths ?? route.paths) {
      let offset = phase;
      let side = 1;
      let [x, y] = project(path[0], path[1]);
      for (let i = 2; i < path.length; i += 2) {
        const [u, v] = project(path[i], path[i + 1]);
        const dx = u - x, dy = v - y;
        const length = Math.hypot(dx, dy);
        if (!length) continue;
        while (offset < length) {
          const fraction = offset / length;
          offset += spacing;
          side *= -1;
          const tx = path[i - 2] + fraction * (path[i] - path[i - 2]);
          const ty = path[i - 1] + fraction * (path[i + 1] - path[i - 1]);
          if (tx < left || ty < top || tx >= left + size || ty >= top + size) continue;
          const px = x + fraction * dx, py = y + fraction * dy;
          if (px < 0 || px > width || py < 0 || py > height) continue;
          candidates.push({ x: px, y: py, angle: Math.atan2(dy, dx), side, label, suspended: !!route.suspended });
          if (candidates.length >= limit) return;
        }
        offset -= length;
        x = u;
        y = v;
      }
    }
  }

  function place(label: string, x: number, y: number, angle: number, color: string) {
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
    ctx.lineWidth = 3.5;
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
    ctx.font = 'bold 12px system-ui, sans-serif';
    const relations = stationRelations(platforms);
    for (const group of relations) {
      const points = group.map(stop => pixels.get(stop.key)!);
      for (const [x, y] of points) occupied.push({ x, y, halfWidth: 7, halfHeight: 7 });
      if (points.length < 2) continue;
      const outline = stationOutline(points);
      ctx.lineWidth = 28;
      ctx.strokeStyle = 'rgba(48,62,173,0.17)';
      ctx.fillStyle = 'rgba(48,62,173,0.09)';
      ctx.stroke(outline);
      ctx.fill(outline);
    }
    for (const platform of platforms) {
      const [x, y] = pixels.get(platform.key)!;
      if (!place(platform.name, x, y + 18, 0, '#252c63')) place(platform.name, x, y - 18, 0, '#252c63');
    }
    ctx.font = '600 12px system-ui, sans-serif';
    for (const { x, y, angle, side: preferred, label, suspended } of candidates) {
      for (const side of [preferred, -preferred]) {
        if (place(label, x - side * 13 * Math.sin(angle), y + side * 13 * Math.cos(angle),
          angle, suspended ? '#516074' : '#154779')) break;
      }
    }
    ctx.restore();
  }
  return { addRoute, draw };
}
