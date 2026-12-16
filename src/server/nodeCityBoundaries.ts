import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { decodeMapCityBoundaries, type CityBoundary } from '../utils/mapCityBoundaries';

let cachedBoundaries: CityBoundary[] | null = null;

function candidateBoundaryPaths(): string[] {
  const here = dirname(fileURLToPath(import.meta.url));
  return [
    resolve(here, '../../public/city-boundaries-v1.json'),
    resolve(process.cwd(), 'public/city-boundaries-v1.json'),
    '/opt/busline-server/public/city-boundaries-v1.json',
    join('/srv/busline-data/current', 'city-boundaries-v1.json'),
  ];
}

export function loadNodeCityBoundaries(explicitPath?: string): CityBoundary[] {
  if (!explicitPath && cachedBoundaries) return cachedBoundaries;
  const paths = explicitPath ? [explicitPath] : candidateBoundaryPaths();
  for (const filePath of paths) {
    if (!existsSync(filePath)) continue;
    try {
      const raw = JSON.parse(readFileSync(filePath, 'utf-8'));
      const decoded = decodeMapCityBoundaries(raw);
      if (!explicitPath) cachedBoundaries = decoded;
      return decoded;
    } catch {
      // Try next candidate path
    }
  }
  return [];
}
