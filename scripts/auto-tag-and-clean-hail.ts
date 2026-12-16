import { createHash } from 'node:crypto';
import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { brotliCompressSync, brotliDecompressSync, constants as zlibConstants } from 'node:zlib';
import { loadNodeCityBoundaries } from '../src/server/nodeCityBoundaries';
import { inferBusCategory, inferStopMode } from '../src/utils/autoRouteTags';
import { isCityV2BrManifest, type CityDatasetV2, type CityV2BrManifest } from '../src/utils/cityDatasetV2';
import { resolveRouteEndpointCities } from '../src/utils/crossCity';
import { parseHailStopName } from '../src/utils/hailStop';
import {
  contributionPath,
  signContributionSnapshot,
  verifyContributionFile,
  type SignedContributionManifest,
} from './city-contributions';
import { git } from './tokyo-city-data';

async function optionalJson(path: string) {
  try {
    return JSON.parse(await readFile(path, 'utf-8'));
  } catch {
    return null;
  }
}

async function main() {
  const root = process.argv[2] || '/srv/busline-data';
  const quality = Number(process.argv[3] || 6);
  const repoDir = join(root, 'snapshots');
  const snapCitiesDir = join(repoDir, 'city-data', 'v2');
  const liveCitiesDir = join(root, 'current', 'city-data', 'v2');

  const boundaries = loadNodeCityBoundaries();
  const entries = await readdir(snapCitiesDir, { withFileTypes: true });

  let citiesUpdated = 0;
  let routesTaggedTotal = 0;
  let stopModesTagged = 0;
  let hailStopsCleaned = 0;
  let hailStopsIndexed = 0;
  const byCategory: Record<string, number> = {};

  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const city = entry.name;
    const snapCityDir = join(snapCitiesDir, city);
    const liveCityDir = join(liveCitiesDir, city);
    const latest = await optionalJson(join(snapCityDir, 'latest.json'));
    if (!isCityV2BrManifest(latest)) continue;

    const oldFilePath = join(snapCityDir, latest.file);
    const v2 = JSON.parse(brotliDecompressSync(await readFile(oldFilePath)).toString('utf-8')) as CityDatasetV2;

    let dirty = false;

    // 1. Clean 招呼站 names and set stopType: 'hail'
    const usedHailNums = new Set<number>();
    for (const st of v2.stations) {
      const m = /^招呼站(\d+)$/.exec(st.name.trim());
      if (m) usedHailNums.add(Number(m[1]));
    }
    let nextHail = 1;
    const allocHailName = () => {
      while (usedHailNums.has(nextHail)) nextHail++;
      usedHailNums.add(nextHail);
      return `招呼站${nextHail++}`;
    };

    for (const st of v2.stations) {
      const { isHail, cleanedName } = parseHailStopName(st.name);
      if (!isHail) continue;
      if (st.stopType !== 'hail') {
        st.stopType = 'hail';
        dirty = true;
      }
      if (cleanedName) {
        if (st.name !== cleanedName) {
          st.name = cleanedName;
          dirty = true;
        }
        hailStopsCleaned++;
      } else {
        // Pure "招呼站" -> assign indexed "招呼站N" if not already indexed
        if (!/^招呼站\d+$/.test(st.name.trim())) {
          st.name = allocHailName();
          dirty = true;
        }
        hailStopsIndexed++;
      }
    }

    // 2. Auto-tag busCategory and stopMode where empty
    const platformById = new Map(v2.platforms.map(p => [p.platformId, p]));
    for (const route of v2.routes) {
      if (!route.busCategory) {
        let crossCity = false;
        const firstDir = route.directions[0];
        if (firstDir && boundaries.length) {
          const firstPlat = firstDir.stopRefs[0] ? platformById.get(firstDir.stopRefs[0].platformId) : undefined;
          const lastPlat = firstDir.stopRefs.at(-1) ? platformById.get(firstDir.stopRefs.at(-1)!.platformId) : undefined;
          const start = firstPlat?.location ?? firstDir.path?.[0];
          const end = lastPlat?.location ?? firstDir.path?.at(-1);
          if (start && end) {
            crossCity = resolveRouteEndpointCities({ start, end }, boundaries).length >= 2;
          }
        }
        const cat = inferBusCategory(route.name, { crossCity });
        if (cat) {
          route.busCategory = cat;
          byCategory[cat] = (byCategory[cat] ?? 0) + 1;
          routesTaggedTotal++;
          dirty = true;
        }
      }
      if (!route.stopMode) {
        const mode = inferStopMode(route.name);
        if (mode) {
          route.stopMode = mode;
          stopModesTagged++;
          dirty = true;
        }
      }
    }

    if (!dirty) continue;

    const raw = Buffer.from(JSON.stringify(v2), 'utf-8');
    const compressed = brotliCompressSync(raw, {
      params: {
        [zlibConstants.BROTLI_PARAM_MODE]: zlibConstants.BROTLI_MODE_TEXT,
        [zlibConstants.BROTLI_PARAM_QUALITY]: quality,
        [zlibConstants.BROTLI_PARAM_SIZE_HINT]: raw.byteLength,
      },
    });
    const sha256 = createHash('sha256').update(compressed).digest('hex');
    const file = `v2/${sha256}.json.br`;
    const baseManifest: CityV2BrManifest = {
      storage: latest.storage,
      schemaVersion: 2,
      snapshotId: latest.snapshotId,
      city: latest.city,
      capturedAt: latest.capturedAt,
      retrievalComplete: latest.retrievalComplete,
      filtered: latest.filtered,
      stats: latest.stats,
      file,
      sha256,
      bytes: compressed.byteLength,
      rawBytes: raw.byteLength,
    };

    let finalManifest: any = baseManifest;
    const prevSigned = (await optionalJson(join(snapCityDir, 'contribution-latest.json'))) as SignedContributionManifest | null
      ?? ((latest as any).contributions ? latest as SignedContributionManifest : null);
    let receiptRel: string | null = null;
    if (prevSigned?.contributions) {
      const ledger = await readFile(join(snapCityDir, contributionPath(prevSigned.contributions)));
      verifyContributionFile(prevSigned, ledger);
      const { signed, receiptPath } = signContributionSnapshot(root, baseManifest, [], prevSigned.contributions);
      finalManifest = signed;
      receiptRel = receiptPath;
    }

    const latestText = JSON.stringify(finalManifest);
    for (const dir of [snapCityDir, liveCityDir]) {
      await mkdir(join(dir, 'v2'), { recursive: true });
      await writeFile(join(dir, file), compressed);
      await writeFile(join(dir, 'latest.json'), latestText, 'utf-8');
      if (receiptRel) {
        await mkdir(join(dir, 'contributions'), { recursive: true });
        await writeFile(join(dir, receiptRel), latestText, 'utf-8');
        await writeFile(join(dir, 'contribution-latest.json'), latestText, 'utf-8');
      }
      if (latest.file !== file) {
        await rm(join(dir, latest.file), { force: true });
      }
    }
    citiesUpdated++;
  }

  git(repoDir, 'add', '-A', '--', 'city-data/v2');
  const status = git(repoDir, 'status', '--porcelain', '--', 'city-data/v2');
  if (status) {
    git(repoDir, '-c', 'user.name=Busline', '-c', 'user.email=busline@localhost', 'commit', '-m',
      `chore(data-v2): auto-tag bus categories and normalize hail stops across ${citiesUpdated} cities`);
  }

  console.log(JSON.stringify({
    citiesUpdated,
    routesTaggedTotal,
    byCategory,
    stopModesTagged,
    hailStopsCleaned,
    hailStopsIndexed,
  }, null, 2));
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
