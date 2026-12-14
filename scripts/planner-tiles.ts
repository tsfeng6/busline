import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { isLocalBusLine } from '../src/utils/busPlanner';
import type { CityBvpkManifest } from '../src/utils/cityBvpk';
import type { CityDataset } from '../src/utils/cityDataset';
import { MAX_PLANNER_PACK_BYTES, PLANNER_ROUTES_PER_PACK, PLANNER_TILES_BASE, plannerStopTile,
  type PlannerGeometryRef, type PlannerRouteRow, type PlannerStopRow, type PlannerStopTileRow } from '../src/utils/plannerTileData';

export type PlannerCityContribution = { revision: string; tiles: string[] };

export async function publishPlannerCity(
  city: string, fingerprint: string, data: CityDataset, manifest: CityBvpkManifest | null,
  write: (path: string, content: Uint8Array) => Promise<void>,
): Promise<PlannerCityContribution> {
  const revision = createHash('sha256').update(fingerprint).digest('hex').slice(0, 20);
  if (!Array.isArray(data?.lines)) return { revision, tiles: [] };
  const root = `${PLANNER_TILES_BASE}/${city}/${revision}`;
  const stops = new Map<string, Map<string, PlannerStopTileRow>>();
  const routes: (PlannerRouteRow | null)[] = [];
  let partIndex = 0, partStart = 0;
  for (const [ordinal, line] of data.lines.entries()) {
    while (manifest && partIndex < manifest.parts.length && ordinal >= partStart + manifest.parts[partIndex].lineCount) {
      partStart += manifest.parts[partIndex++].lineCount;
    }
    routes.push(null);
    if (line.suspended || !line.path?.length || !isLocalBusLine(line.name) || !line.via_stops || line.via_stops.length < 2) continue;
    const visits: PlannerStopRow[] = line.via_stops.map(stop => {
      const point = stop?.location;
      const [lng, lat] = Array.isArray(point) ? point : [point?.lng, point?.lat];
      return [Math.round(lng * 1e6) / 1e6, Math.round(lat * 1e6) / 1e6, stop?.name];
    });
    if (!visits.every(([lng, lat, name]) => Number.isFinite(lng) && Number.isFinite(lat) && Math.abs(lng) < 180
      && Math.abs(lat) < 85 && name)) continue;
    const part = manifest?.parts[partIndex];
    const geometry: PlannerGeometryRef | undefined = part ? [part.sha256, part.bytes, ordinal - partStart] : undefined;
    routes[ordinal] = geometry ? [line.name, line.id || '', visits, geometry] : [line.name, line.id || '', visits];
    visits.forEach(([lng, lat], sequence) => {
      const tile = plannerStopTile([lng, lat]);
      let platforms = stops.get(tile);
      if (!platforms) stops.set(tile, platforms = new Map());
      const position = `${lng},${lat}`;
      let row = platforms.get(position);
      if (!row) platforms.set(position, row = [lng, lat, []]);
      row[2].push([ordinal, sequence]);
    });
  }
  const pack = (rows: unknown[]) => {
    const payload = Buffer.from(JSON.stringify(rows));
    if (payload.byteLength > MAX_PLANNER_PACK_BYTES) throw Error('规划索引分片超出发布上限。');
    return gzipSync(payload);
  };
  for (const [tile, rows] of stops) await write(`${root}/stops/${tile}.gz`, pack([...rows.values()]));
  for (let ordinal = 0; ordinal < routes.length; ordinal += PLANNER_ROUTES_PER_PACK) {
    const rows = routes.slice(ordinal, ordinal + PLANNER_ROUTES_PER_PACK);
    if (rows.some(Boolean)) await write(`${root}/routes/${ordinal / PLANNER_ROUTES_PER_PACK}.gz`, pack(rows));
  }
  return { revision, tiles: [...stops.keys()].sort() };
}
