import { isRailRoute } from './lineIdentity';
import { distanceMeters, metric } from './localTransit';
import { platformNameKey } from './stopIdentity';
import { TRANSIT_TILE_EXTENT, tileLngLat, type PlatformRoad, type TileRoute, type TileStop, type TransitTile } from './transitTiles';

const COLOCATED_BUS_STOP_METERS = 3;
const STATION_PLATFORM_RADIUS_METERS = 26;
type PlatformStop = { name: string; location: { lng: number; lat: number }; lines?: readonly string[]; road?: PlatformRoad };

export function platformRoad(tile: TransitTile, stop: TileStop, routes: readonly TileRoute[]): PlatformRoad | undefined {
  const world = (x: number, y: number) => tileLngLat([
    tile.x + x / TRANSIT_TILE_EXTENT, tile.y + y / TRANSIT_TILE_EXTENT,
  ], tile.z);
  const latitude = world(stop.x, stop.y)[1];
  const tileUnitsPerMeter = TRANSIT_TILE_EXTENT * 2 ** tile.z / (40075017 * Math.cos(latitude * Math.PI / 180));
  let nearest = (32 * tileUnitsPerMeter) ** 2;
  let road: PlatformRoad | undefined;
  for (const route of routes) {
    const rail = isRailRoute(route.name);
    for (const [index, path] of (route.displayPaths ?? route.paths).entries()) {
      for (let i = 2; i < path.length; i += 2) {
        const x = path[i - 2], y = path[i - 1];
        const dx = path[i] - x, dy = path[i + 1] - y;
        const length = Math.hypot(dx, dy);
        if (!length) continue;
        const ratio = Math.max(0, Math.min(1, ((stop.x - x) * dx + (stop.y - y) * dy) / length ** 2));
        const px = x + ratio * dx, py = y + ratio * dy;
        const square = (stop.x - px) ** 2 + (stop.y - py) ** 2;
        if (square >= nearest) continue;
        nearest = square;
        const display: [number, number] | undefined = path !== route.paths[index] && !rail && square <= (13 * tileUnitsPerMeter) ** 2
          ? [px, py] : undefined;
        road = { display, point: world(px, py), east: dx / length, north: -dy / length, rail };
      }
    }
  }
  return road;
}

function colocatedBusStops(left: PlatformStop, right: PlatformStop): boolean {
  if (distanceMeters([left.location.lng, left.location.lat], [right.location.lng, right.location.lat]) > COLOCATED_BUS_STOP_METERS) return false;
  const rail = (stop: PlatformStop) => stop.road?.rail ?? stop.lines?.some(isRailRoute);
  return !rail(left) && !rail(right);
}

function samePlatform(left: PlatformStop, right: PlatformStop): boolean {
  const a = left.road, b = right.road;
  if (!a || !b || a.rail !== b.rail || a.east * b.east + a.north * b.north < 0.94) return false;
  if (distanceMeters([left.location.lng, left.location.lat], [right.location.lng, right.location.lat]) > STATION_PLATFORM_RADIUS_METERS) return false;
  const [x, y] = metric(a.point, b.point);
  return Math.abs(x * a.north - y * a.east) <= 4 && Math.abs(x * b.north - y * b.east) <= 4;
}

export function groupTransitPlatforms<T extends PlatformStop>(stops: Iterable<T>): T[][] {
  // Resolve coincident bus stops before fitting them to roads. Otherwise a
  // nearby stop matched first can split identical coordinates at a junction.
  const byName = new Map<string, T[][]>();
  for (const stop of stops) {
    const name = platformNameKey(stop.name);
    const platforms = byName.get(name) ?? [];
    const platform = name ? platforms.find(group => group.every(member => colocatedBusStops(member, stop))) : undefined;
    if (platform) platform.push(stop);
    else platforms.push([stop]);
    byName.set(name, platforms);
  }
  const result: T[][] = [];
  for (const [name, clusters] of byName) {
    if (!name || clusters.length === 1) {
      result.push(...clusters);
      continue;
    }
    const platforms: T[][] = [];
    for (const cluster of clusters) {
      // Keep the road checks pairwise so a chain cannot bridge opposite sides.
      const platform = platforms.find(group => group.every(member => cluster.every(stop => samePlatform(member, stop))));
      if (platform) platform.push(...cluster);
      else platforms.push(cluster);
    }
    result.push(...platforms);
  }
  return result;
}
