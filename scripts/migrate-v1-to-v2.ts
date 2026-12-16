import { mkdir, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { brotliDecompressSync } from 'node:zlib';
import { readNodeCityV2Br } from '../src/server/nodeCityV2';
import { cityBvpkManifest, readCityBvpkPart, resolveCityStorage } from '../src/utils/cityBvpk';
import { cityDatasetExpiresAt, normalizeCityDataset, type CityDataset } from '../src/utils/cityDataset';
import { CITY_V2_BR_STORAGE, isCityV2BrManifest } from '../src/utils/cityDatasetV2';
import {
  contributionPath,
  signContributionSnapshot,
  verifyContributionFile,
  type SignedContributionManifest,
} from './city-contributions';
import {
  migrateCityV1ToV2,
  packCityV2Snapshot,
  readCityV2Brotli,
  verifyMigrationParity,
  writeCityV2Brotli,
} from './city-v2-migrate-lib';
import { git, publishTokyoData } from './tokyo-city-data';

function parseArgs(argv: string[]) {
  let input = '';
  let output = '';
  let tokyoRoot = '';
  let cityFilter = '';
  let dryRun = false;
  let pruneV1 = false;
  let publish = false;
  let force = false;
  let quality = 11;
  let limit = Infinity;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--input') input = argv[++i] ?? '';
    else if (arg === '--output') output = argv[++i] ?? '';
    else if (arg === '--tokyo-root') tokyoRoot = argv[++i] ?? '';
    else if (arg === '--city') cityFilter = argv[++i] ?? '';
    else if (arg === '--dry-run') dryRun = true;
    else if (arg === '--prune-v1') pruneV1 = true;
    else if (arg === '--publish') publish = true;
    else if (arg === '--force') force = true;
    else if (arg === '--quality') quality = Number(argv[++i] ?? 11);
    else if (arg === '--limit') limit = Number(argv[++i] ?? Infinity);
  }
  if (!tokyoRoot && (!input || (!output && !dryRun))) {
    console.error('用法:');
    console.error('  离线转换: node --import tsx scripts/migrate-v1-to-v2.ts --input <v1目录> --output <v2目录> [--city 城市名] [--dry-run] [--quality 11]');
    console.error('  东京原地迁移: node --import tsx scripts/migrate-v1-to-v2.ts --tokyo-root /srv/busline-data [--city 城市名] [--dry-run] [--prune-v1] [--publish] [--quality 8] [--limit 40]');
    process.exit(1);
  }
  return { input, output, tokyoRoot, cityFilter, dryRun, pruneV1, publish, force, quality, limit };
}

async function readCitySource(cityDir: string): Promise<{ data: CityDataset; latest: any; v1Bytes: number }> {
  const latestPath = join(cityDir, 'latest.json');
  const manifest = JSON.parse(await readFile(latestPath, 'utf-8'));
  let v1Bytes = (await stat(latestPath)).size;

  const data = await resolveCityStorage(
    manifest,
    async (relPath: string) => {
      const buf = await readFile(join(cityDir, relPath));
      v1Bytes += buf.byteLength;
      return JSON.parse(buf.toString('utf-8'));
    },
    async part => readCityBvpkPart(
      part,
      async (relPath: string) => {
        const buf = await readFile(join(cityDir, relPath));
        v1Bytes += buf.byteLength;
        return new Uint8Array(buf);
      },
      (bytes: Uint8Array) => new Uint8Array(brotliDecompressSync(bytes)),
      (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex'),
    ),
    {
      readV2Br: m => readNodeCityV2Br(m, async relPath => {
        const buf = await readFile(join(cityDir, relPath));
        v1Bytes += buf.byteLength;
        return new Uint8Array(buf);
      }),
    },
  );
  return { data: normalizeCityDataset(data), latest: manifest, v1Bytes };
}

async function optionalJson(path: string) {
  try {
    return JSON.parse(await readFile(path, 'utf-8'));
  } catch {
    return null;
  }
}

async function main() {
  const { input, output, tokyoRoot, cityFilter, dryRun, pruneV1, publish, force, quality, limit } = parseArgs(process.argv.slice(2));
  const repoDir = tokyoRoot ? join(tokyoRoot, 'snapshots') : '';
  const sourceCitiesDir = tokyoRoot ? join(repoDir, 'city-data', 'v2') : input;
  const entries = await readdir(sourceCitiesDir, { withFileTypes: true });
  let totalCities = 0;
  let skippedV2 = 0;
  let totalRoutes = 0;
  let totalDirections = 0;
  let totalStations = 0;
  let totalPlatforms = 0;
  let totalV1Bytes = 0;
  let totalV2Bytes = 0;

  for (const entry of entries) {
    if (totalCities >= limit) break;
    if (!entry.isDirectory()) continue;
    if (cityFilter && entry.name !== cityFilter) continue;
    const cityDir = join(sourceCitiesDir, entry.name);
    let hasLatest = false;
    try {
      await stat(join(cityDir, 'latest.json'));
      hasLatest = true;
    } catch {
      hasLatest = false;
    }
    if (!hasLatest) continue;

    const existingLatest = await optionalJson(join(cityDir, 'latest.json'));
    if (tokyoRoot && !force && isCityV2BrManifest(existingLatest)) {
      skippedV2++;
      if (pruneV1 && !dryRun) {
        await rm(join(cityDir, 'bvpk'), { recursive: true, force: true });
        await rm(join(cityDir, 'parts'), { recursive: true, force: true });
      }
      continue;
    }

    const { data: v1, latest, v1Bytes } = await readCitySource(cityDir);
    const v2 = migrateCityV1ToV2(v1);
    const parity = verifyMigrationParity(v1, v2);
    totalCities++;
    totalRoutes += parity.routes;
    totalDirections += parity.directions;
    totalStations += parity.stations;
    totalPlatforms += parity.platforms;
    totalV1Bytes += v1Bytes;

    if (dryRun) {
      console.log(`[DRY-RUN OK] ${entry.name}: ${parity.routes} 线路 / ${parity.directions} 方向 / ${parity.stations} 站群 / ${parity.platforms} 站台`);
      continue;
    }

    if (tokyoRoot) {
      const prefix = `city-data/v2/${entry.name}`;
      const snapshotId = `${v1.capturedAt.replace(/[:.]/g, '-')}-${createHash('sha256').update(`v2:${entry.name}:${v1.capturedAt}`).digest('hex').slice(0, 12)}`;
      const { files, manifest } = packCityV2Snapshot(v1, prefix, snapshotId, quality);
      const previous = (await optionalJson(join(cityDir, 'contribution-latest.json')))
        ?? (isCityV2BrManifest(latest) ? latest : cityBvpkManifest(latest)) as SignedContributionManifest | null;

      let latestManifest: any = manifest;
      if (previous?.contributions) {
        const ledger = await readFile(join(cityDir, contributionPath(previous.contributions)));
        verifyContributionFile(previous, ledger);
        const { signed, receiptPath } = signContributionSnapshot(tokyoRoot, manifest, [], previous.contributions);
        latestManifest = signed;
        await mkdir(join(cityDir, 'contributions'), { recursive: true });
        await writeFile(join(cityDir, receiptPath), JSON.stringify(signed), 'utf-8');
        await writeFile(join(cityDir, 'contribution-latest.json'), JSON.stringify(signed), 'utf-8');
      }

      await mkdir(join(cityDir, 'v2'), { recursive: true });
      for (const file of files) {
        await writeFile(join(repoDir, file.path), file.content);
      }
      await writeFile(join(cityDir, 'latest.json'), JSON.stringify(latestManifest), 'utf-8');

      const oldMeta = (await optionalJson(join(cityDir, 'meta.json'))) ?? {};
      const nextMeta = {
        ...oldMeta,
        schemaVersion: 2,
        storage: CITY_V2_BR_STORAGE,
        city: v1.city,
        capturedAt: v1.capturedAt,
        expiresAt: cityDatasetExpiresAt(v1),
        retrievalComplete: v1.retrievalComplete,
        filtered: v1.filtered,
        lineDirections: parity.directions,
        stops: parity.platforms,
        snapshotId,
      };
      await writeFile(join(cityDir, 'meta.json'), JSON.stringify(nextMeta), 'utf-8');

      // Read back and verify integrity before optionally pruning old v1 bvpk/parts
      await readCityV2Brotli(cityDir, 'latest.json');
      if (pruneV1) {
        await rm(join(cityDir, 'bvpk'), { recursive: true, force: true });
        await rm(join(cityDir, 'parts'), { recursive: true, force: true });
      }

      totalV2Bytes += manifest.bytes;
      const ratio = ((manifest.bytes / Math.max(1, v1Bytes)) * 100).toFixed(1);
      console.log(`[OK] ${entry.name}: ${parity.routes} 线路 / ${parity.directions} 方向 / ${parity.stations} 站群 / ${parity.platforms} 站台 | v1=${(v1Bytes / 1024).toFixed(1)}KB -> v2.br=${(manifest.bytes / 1024).toFixed(1)}KB (${ratio}%)`);
    } else {
      const manifest = await writeCityV2Brotli(join(output, entry.name), v2, { quality });
      totalV2Bytes += manifest.bytes;
      const ratio = ((manifest.bytes / Math.max(1, v1Bytes)) * 100).toFixed(1);
      console.log(`[OK] ${entry.name}: ${parity.routes} 线路 / ${parity.directions} 方向 / ${parity.stations} 站群 / ${parity.platforms} 站台 | v1=${(v1Bytes / 1024).toFixed(1)}KB -> v2.br=${(manifest.bytes / 1024).toFixed(1)}KB (${ratio}%)`);
    }
  }

  console.log('\n=== 迁移汇总 ===');
  console.log(`已迁移城市数: ${totalCities}${skippedV2 ? `（跳过已是 v2: ${skippedV2}）` : ''}`);
  console.log(`线路主实体 (BLR): ${totalRoutes}`);
  console.log(`方向子实体 (BLD): ${totalDirections}`);
  console.log(`站群 (BLS): ${totalStations}`);
  console.log(`物理站台 (BLP): ${totalPlatforms}`);
  if (!dryRun && totalV1Bytes > 0) {
    console.log(`总磁盘体积: v1=${(totalV1Bytes / 1024 / 1024).toFixed(2)} MB -> v2.br=${(totalV2Bytes / 1024 / 1024).toFixed(2)} MB (${((totalV2Bytes / totalV1Bytes) * 100).toFixed(1)}%)`);
  }

  if (tokyoRoot && !dryRun && (totalCities > 0 || pruneV1)) {
    git(repoDir, 'add', '-A', '--', 'city-data/v2');
    const status = git(repoDir, 'status', '--porcelain', '--', 'city-data/v2');
    if (status) {
      git(repoDir, '-c', 'user.name=Busline', '-c', 'user.email=busline@localhost', 'commit', '-m',
        pruneV1 ? `chore(data-v2): prune legacy v1 bvpk/parts (${totalCities} migrated)` : `feat(data-v2): migrate ${totalCities} cities to city-v2-br`);
    }
    if (publish) {
      console.log('\n正在重新发布静态数据与瓦片...');
      await publishTokyoData(tokyoRoot);
      console.log('发布完成！');
    }
  }
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
