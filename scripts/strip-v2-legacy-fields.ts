import { createHash } from 'node:crypto';
import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { brotliCompressSync, brotliDecompressSync, constants as zlibConstants } from 'node:zlib';
import { isCityV2BrManifest, type CityDatasetV2, type CityV2BrManifest } from '../src/utils/cityDatasetV2';
import {
  contributionPath,
  signContributionSnapshot,
  verifyContributionFile,
  type SignedContributionManifest,
} from './city-contributions';
import { git } from './tokyo-city-data';

const TIME_RANGE_RE = /(\d{1,2}:\d{2})\s*[-–—~至到]\s*(\d{1,2}:\d{2})/;

async function optionalJson(path: string) {
  try {
    return JSON.parse(await readFile(path, 'utf-8'));
  } catch {
    return null;
  }
}

async function main() {
  const root = process.argv[2] || '/srv/busline-data';
  const quality = Number(process.argv[3] || 8);
  const repoDir = join(root, 'snapshots');
  const snapCitiesDir = join(repoDir, 'city-data', 'v2');
  const liveCitiesDir = join(root, 'current', 'city-data', 'v2');

  const entries = await readdir(snapCitiesDir, { withFileTypes: true });
  let citiesCleaned = 0;
  let legacyIdsRemoved = 0;
  let descriptionsRemoved = 0;
  let timesRescued = 0;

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
    for (const route of v2.routes) {
      for (const dir of route.directions) {
        if (dir.legacyIds) {
          delete dir.legacyIds;
          legacyIdsRemoved++;
          dirty = true;
        }
        if (dir.schedule?.description !== undefined) {
          if (!dir.schedule.stime || !dir.schedule.etime) {
            const match = TIME_RANGE_RE.exec(dir.schedule.description);
            if (match) {
              dir.schedule.stime = dir.schedule.stime || match[1];
              dir.schedule.etime = dir.schedule.etime || match[2];
              timesRescued++;
            }
          }
          delete dir.schedule.description;
          descriptionsRemoved++;
          if (!Object.keys(dir.schedule).length) delete dir.schedule;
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

    // Update snapshots/ and live current/ in lockstep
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
    citiesCleaned++;
  }

  git(repoDir, 'add', '-A', '--', 'city-data/v2');
  const status = git(repoDir, 'status', '--porcelain', '--', 'city-data/v2');
  if (status) {
    git(repoDir, '-c', 'user.name=Busline', '-c', 'user.email=busline@localhost', 'commit', '-m',
      `chore(data-v2): strip legacyIds and schedule.description across ${citiesCleaned} cities`);
  }

  console.log(JSON.stringify({ citiesCleaned, legacyIdsRemoved, descriptionsRemoved, timesRescued }, null, 2));
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
