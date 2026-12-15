import { createHash } from 'node:crypto';
import { readdir, readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { brotliDecompressSync } from 'node:zlib';
import { readCityBvpkPart, resolveCityStorage } from '../src/utils/cityBvpk';
import { normalizeCityDataset, type CityDataset } from '../src/utils/cityDataset';
import { migrateCityV1ToV2, verifyMigrationParity, writeCityV2Brotli } from './city-v2-migrate-lib';

function parseArgs(argv: string[]) {
  let input = '';
  let output = '';
  let cityFilter = '';
  let dryRun = false;
  let quality = 11;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--input') input = argv[++i] ?? '';
    else if (arg === '--output') output = argv[++i] ?? '';
    else if (arg === '--city') cityFilter = argv[++i] ?? '';
    else if (arg === '--dry-run') dryRun = true;
    else if (arg === '--quality') quality = Number(argv[++i] ?? 11);
  }
  if (!input || (!output && !dryRun)) {
    console.error('用法: node --import tsx scripts/migrate-v1-to-v2.ts --input <v1目录> --output <v2目录> [--city 城市名] [--dry-run] [--quality 11]');
    process.exit(1);
  }
  return { input, output, cityFilter, dryRun, quality };
}

async function readV1City(cityDir: string): Promise<{ data: CityDataset; v1Bytes: number }> {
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
  );
  return { data: normalizeCityDataset(data), v1Bytes };
}

async function main() {
  const { input, output, cityFilter, dryRun, quality } = parseArgs(process.argv.slice(2));
  const entries = await readdir(input, { withFileTypes: true });
  let totalCities = 0;
  let totalRoutes = 0;
  let totalDirections = 0;
  let totalStations = 0;
  let totalPlatforms = 0;
  let totalV1Bytes = 0;
  let totalV2Bytes = 0;

  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    if (cityFilter && entry.name !== cityFilter) continue;
    const cityDir = join(input, entry.name);
    let hasLatest = false;
    try {
      await stat(join(cityDir, 'latest.json'));
      hasLatest = true;
    } catch {
      hasLatest = false;
    }
    if (!hasLatest) continue;

    const { data: v1, v1Bytes } = await readV1City(cityDir);
    const v2 = migrateCityV1ToV2(v1);
    const parity = verifyMigrationParity(v1, v2);
    totalCities++;
    totalRoutes += parity.routes;
    totalDirections += parity.directions;
    totalStations += parity.stations;
    totalPlatforms += parity.platforms;
    totalV1Bytes += v1Bytes;

    if (!dryRun) {
      const manifest = await writeCityV2Brotli(join(output, entry.name), v2, { quality });
      totalV2Bytes += manifest.bytes;
      const ratio = ((manifest.bytes / Math.max(1, v1Bytes)) * 100).toFixed(1);
      console.log(`[OK] ${entry.name}: ${parity.routes} 线路 / ${parity.directions} 方向 / ${parity.stations} 站群 / ${parity.platforms} 站台 | v1=${(v1Bytes / 1024).toFixed(1)}KB -> v2.br=${(manifest.bytes / 1024).toFixed(1)}KB (${ratio}%)`);
    } else {
      console.log(`[DRY-RUN OK] ${entry.name}: ${parity.routes} 线路 / ${parity.directions} 方向 / ${parity.stations} 站群 / ${parity.platforms} 站台`);
    }
  }

  console.log('\n=== 迁移汇总 ===');
  console.log(`城市数: ${totalCities}`);
  console.log(`线路主实体 (BLR): ${totalRoutes}`);
  console.log(`方向子实体 (BLD): ${totalDirections}`);
  console.log(`站群 (BLS): ${totalStations}`);
  console.log(`物理站台 (BLP): ${totalPlatforms}`);
  if (!dryRun && totalV1Bytes > 0) {
    console.log(`总磁盘体积: v1=${(totalV1Bytes / 1024 / 1024).toFixed(2)} MB -> v2.br=${(totalV2Bytes / 1024 / 1024).toFixed(2)} MB (${((totalV2Bytes / totalV1Bytes) * 100).toFixed(1)}%)`);
  }
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
