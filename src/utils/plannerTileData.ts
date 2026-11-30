import { tileCoordinates, tilesInBounds } from './transitTiles';
import type { Point } from './localTransit';

export const PLANNER_TILES_BASE = 'city-data/v1/planner-v1';
export const PLANNER_STOP_ZOOM = 11;
export const PLANNER_ROUTES_PER_PACK = 64;
export const MAX_PLANNER_PACK_BYTES = 24 * 1024 * 1024;

export type PlannerStopRow = [lng: number, lat: number, name: string];
export type PlannerStopTileRow = [lng: number, lat: number, visits: [route: number, sequence: number][]];
export type PlannerGeometryRef = [sha256: string, bytes: number, sequence: number];
export type PlannerRouteRow = [name: string, id: string, stops: PlannerStopRow[], geometry?: PlannerGeometryRef];
export type PlannerIndex = { version: 1; cities: Record<string, string>; tiles: Record<string, string[]> };
export type PlannerTileRide = { city: string; route: number; from: number; to: number; line: string; id: string;
  board: PlannerStopRow; alight: PlannerStopRow; geometry?: PlannerGeometryRef };

export function plannerStopTile(point: Point) {
  return tileCoordinates(point, PLANNER_STOP_ZOOM).map(Math.floor).join('/');
}

export function plannerTilesNear(point: Point, meters: number) {
  const [lng, lat] = point;
  const dy = meters / 110_000;
  const dx = dy / Math.max(.1, Math.cos((Math.abs(lat) + dy) * Math.PI / 180));
  return tilesInBounds([lng - dx, lat - dy, lng + dx, lat + dy], PLANNER_STOP_ZOOM).map(({ x, y }) => `${x}/${y}`);
}

export const plannerTilePoint = ([lng, lat]: Point) => `${lng.toFixed(6)},${lat.toFixed(6)}`;
