import { formatOperatingTime } from '../src/utils/operatingHours';
import {provinceForCity,savedCountySeats} from '../src/utils/localTransit';
import { execFile, execFileSync } from 'node:child_process';
import { createHash, type Hash } from 'node:crypto';
import { copyFile, cp, link, mkdir, mkdtemp, readdir, readFile, readlink, rename, rm, symlink, writeFile } from 'node:fs/promises';
import { readdirSync, existsSync, readFileSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { errorMessage, isScriptEntry, runScript } from './scriptRuntime';
import { isCityParts, validateCityPart, CITY_FILE_BYTES } from '../src/utils/cityStorage';
import { cityDataKey } from '../src/utils/cityDataset';
import {overviewCategory,CityOverviewTiles,LOW_ZOOM_MAX,TILE_MIN_ZOOM,TILE_MAX_ZOOM,TILE_PIXEL_RATIO,serializeTileRecords,tileZoom} from './city-overview-tiles';
import {cityOverviewPNG} from './city-overview-png';
import { cityThumbnail, overviewTileLocation, validTileIndex, type CityOverview } from '../src/utils/cityOverview';
import { contributionPath, visitContributionChain, type SignedContributionManifest } from './city-contributions';
import { cityBvpkManifest, cityBvpkPartPath, resolveCityStorage } from '../src/utils/cityBvpk';
import { isCityV2BrManifest } from '../src/utils/cityDatasetV2';
import { readNodeCityV2BrFast } from '../src/server/nodeCityV2';
import { readNodeCityBvpkPart, verifyNodeCityBvpkPart } from './city-bvpk-files';
import { TransitTilePublisher } from './transit-tiles';
import { TRANSIT_TILE_BASE, transitPackLocation, type TransitTileIndex } from '../src/utils/transitTiles';
import { cityStorageFiles } from './city-storage-files';
import { publishPlannerCity, type PlannerCityContribution } from './planner-tiles';
import { PLANNER_TILES_BASE, type PlannerIndex } from '../src/utils/plannerTileData';

const CITY_OVERVIEW_RASTER_VERSION = 7;
// GitHub Pages has a 1 GiB site limit.  The source branch intentionally keeps
// readable JSON, but the static mirror must split and gzip sizeable legacy
// snapshots or latest/history copies exhaust that limit before deployment.
const STATIC_CITY_PART_BYTES = 512 * 1024;
const STATIC_SITE_LIMIT = 900 * 1024 * 1024;
interface CityLayer { id: string; overview: CityOverview; thumbnail: Buffer | string; coverage: Buffer | string; lowZoomCoverage?: Buffer | string; }
interface CityContribution {
  fingerprint: string; groups: string[]; overviewKeys: string[];
  geometryDigest?: string;
  overviewDigests?: Record<string, string>;
  groupDigests?: Record<string, string>;
  hours?: NonNullable<TransitTileIndex['timelineCities']>[number]['hours'];
  planner?: PlannerCityContribution;
}
interface PublicationCache { version: 1; cities: Record<string, CityContribution>; }
const PUBLICATION_CACHE_VERSION = 1;
type CityCheckpoint = { contribution: CityContribution; changed: boolean; hasLayer: boolean;
  bytes: number; plannerBytes: number; historySnapshots: number };

function markChanged(affected: Set<string>, oldKeys: readonly string[] = [], newKeys: readonly string[] = [],
  oldDigests?: Record<string, string>, newDigests?: Record<string, string>) {
  for (const key of [...oldKeys, ...newKeys]) {
    const oldDigest = oldDigests?.[key];
    if (!oldDigest || oldDigest !== newDigests?.[key]) affected.add(key);
  }
}

async function writeCheckpoint(path: string, value: unknown) {
  const temporary = path + '.next';
  await writeFile(temporary, JSON.stringify(value));
  await rename(temporary, path);
}

async function readJson<T>(path: string): Promise<T | undefined> {
  try { return JSON.parse(await readFile(path, 'utf8')) as T; } catch { return undefined; }
}

async function fastRemove(path: string): Promise<void> {
  if (process.platform === 'win32') {
    await rm(path, { recursive: true, force: true });
    return;
  }
  await new Promise<void>(resolve => {
    execFile('rm', ['-rf', '--', path], error => {
      if (error) void rm(path, { recursive: true, force: true }).then(() => resolve(), () => resolve());
      else resolve();
    });
  });
}

async function hardlinkOrCopy(from: string, to: string): Promise<void> {
  try {
    await link(from, to);
  } catch (error: any) {
    if (error?.code === 'EXDEV' || error?.code === 'EPERM' || error?.code === 'EMLINK') {
      await copyFile(from, to);
    } else throw error;
  }
}

async function cloneTreeHardlink(from: string, to: string): Promise<void> {
  await mkdir(to, { recursive: true });
  const entries = await readdir(from, { withFileTypes: true });
  for (const entry of entries) {
    const src = join(from, entry.name), dst = join(to, entry.name);
    if (entry.isDirectory()) await cloneTreeHardlink(src, dst);
    else if (entry.isFile()) await hardlinkOrCopy(src, dst);
    else if (entry.isSymbolicLink()) await symlink(await readlink(src), dst);
  }
}

/** Copy a previous successful publication via hardlinks before replacing changed files. */
async function restorePublication(cacheDir: string, output: string): Promise<boolean> {
  const from = join(cacheDir, 'static', 'city-data', 'v2');
  if (!existsSync(join(from, 'transit.json')) || !existsSync(join(from, 'overview.json'))) return false;
  const target = join(output, 'city-data', 'v2');
  const staging = target + '.restore';
  await fastRemove(staging);
  try {
    await cloneTreeHardlink(from, staging);
    await fastRemove(target);
    await rename(staging, target);
  } finally {
    if (existsSync(staging)) await fastRemove(staging);
  }
  return true;
}

async function savePublication(cacheDir: string, output: string,
  incremental?: { written: ReadonlySet<string>; removed: ReadonlySet<string> }): Promise<void> {
  const target = join(cacheDir, 'static', 'city-data', 'v2');
  if (incremental && existsSync(target)) {
    for (const rel of incremental.removed) {
      await rm(join(cacheDir, 'static', rel), { recursive: true, force: true });
    }
    for (const rel of incremental.written) {
      const src = join(output, rel);
      const dst = join(cacheDir, 'static', rel);
      if (!existsSync(src)) continue;
      await mkdir(dirname(dst), { recursive: true });
      await rm(dst, { force: true });
      await hardlinkOrCopy(src, dst);
    }
    return;
  }
  const staging = `${target}.next`;
  await fastRemove(staging);
  await mkdir(dirname(staging), { recursive: true });
  await cloneTreeHardlink(join(output, 'city-data', 'v2'), staging);
  await fastRemove(target);
  await rename(staging, target);
}

function loadLayers(layersDir: string): Map<string, CityLayer> {
  const layers = new Map<string, CityLayer>();
  if (!existsSync(layersDir)) return layers;
  for (const entry of readdirSync(layersDir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const dir = join(layersDir, entry.name);
    const metaPath = join(dir, 'meta.json'), covPath = join(dir, 'coverage.gz'), thumbPath = join(dir, 'thumb.png'), lowZoomPath = join(dir, 'lowzoom.gz');
    if (!existsSync(metaPath) || !existsSync(covPath) || !existsSync(thumbPath)) continue;
    try {
      const meta = JSON.parse(readFileSync(metaPath, 'utf8'));
      if (meta.rasterVersion !== CITY_OVERVIEW_RASTER_VERSION || typeof meta.id !== 'string' || !meta.overview || typeof meta.overview.city !== 'string') continue;
      layers.set(entry.name, { id: meta.id, overview: meta.overview, thumbnail: thumbPath, coverage: covPath, lowZoomCoverage: existsSync(lowZoomPath) ? lowZoomPath : undefined });
    } catch { /* skip corrupt layer */ }
  }
  return layers;
}

// Load each cached layer only when it contributes to the publication.
const layerBytes = (source: Buffer | string) => typeof source === 'string' ? readFile(source) : source;

async function saveLayers(layersDir: string, layers: Map<string, CityLayer>): Promise<void> {
  for (const [key, layer] of layers) {
    const dir = join(layersDir, key);
    await mkdir(dir, { recursive: true });
    const coverage = join(dir, 'coverage.gz'), thumbnail = join(dir, 'thumb.png'), lowZoom = join(dir, 'lowzoom.gz');
    if (coverage !== layer.coverage) await writeFile(coverage, await layerBytes(layer.coverage));
    if (thumbnail !== layer.thumbnail) await writeFile(thumbnail, await layerBytes(layer.thumbnail));
    if (layer.lowZoomCoverage && lowZoom !== layer.lowZoomCoverage) await writeFile(lowZoom, await layerBytes(layer.lowZoomCoverage));
    await writeFile(join(dir, 'meta.json'), JSON.stringify({ rasterVersion: CITY_OVERVIEW_RASTER_VERSION, id: layer.id, overview: layer.overview }));
  }
}

const snapshotId = /^[\dTZ-]+-[a-f0-9]{12}$/;
/** Publish latest AND indexed history, including all referenced immutable pieces. No live gateway is needed to read. */
export async function mirrorCitySnapshots(ref: string, output = 'public', repo = process.cwd(), layersDir?: string, publicationCacheDir?: string,
  { siteLimit = STATIC_SITE_LIMIT, resume = false, inPlace = false }: { siteLimit?: number; resume?: boolean; inPlace?: boolean } = {}) {
  const git = (args: string[]) => execFileSync('git', args, { cwd: repo, encoding: 'utf8', maxBuffer: 128 * 1024 * 1024 });
  const commit = git(['rev-parse', '--verify', ref]).trim();
  const files = new Set(git(['ls-tree', '-r', '-z', '--name-only', commit, '--', 'city-data/v2']).split('\0').filter(Boolean));
  const sourceBytes = (path: string) => {
    if (!files.has(path)) throw Error(`Missing shared city file: ${path}`);
    return execFileSync('git', ['show', `${commit}:${path}`], { cwd: repo, maxBuffer: 128 * 1024 * 1024 });
  };
  const source = (path: string) => sourceBytes(path).toString('utf8');
  let bytes = 0, cities = 0, historySnapshots = 0, reused = 0;
  const overviews:CityOverview[]=[];
  const tileCache=await mkdtemp(join(tmpdir(),'busline-tile-work-'));
  const transit=new TransitTilePublisher(join(tileCache,'transit'));
  const cachedLayers=layersDir?loadLayers(layersDir):new Map<string,CityLayer>();
  const newLayers=new Map<string,CityLayer>();
  const cacheFile = publicationCacheDir ? join(publicationCacheDir, 'manifest.json') : '';
  const previousCache = publicationCacheDir ? await readJson<PublicationCache>(cacheFile) : undefined;
  const previousCities = previousCache?.version === PUBLICATION_CACHE_VERSION ? previousCache.cities : {};
  if (resume && (!publicationCacheDir || Number.isFinite(siteLimit))) throw Error('Checkpoints require an independent publication cache');
  const checkpoints = resume ? join(output, '.city-checkpoints') : '';
  const resumeFile = join(checkpoints, 'publication.json');
  // A failed activation may already have moved city-data into a candidate release.
  // Resume city checkpoints only when their working tree is still available.
  const initial = resume && existsSync(join(output, 'city-data', 'v2'))
    ? await readJson<{ commit: string; rasterVersion: number; restored: boolean }>(resumeFile) : undefined;
  if (initial && (initial.commit !== commit || initial.rasterVersion !== CITY_OVERVIEW_RASTER_VERSION)) {
    throw Error('City checkpoints belong to a different publication');
  }
  const restored = initial?.restored ?? (inPlace
    ? (existsSync(join(output, 'city-data', 'v2', 'transit.json')) && existsSync(join(output, 'city-data', 'v2', 'overview.json')))
    : (publicationCacheDir ? await restorePublication(publicationCacheDir, output) : false));
  if (resume && !initial) {
    await mkdir(checkpoints, { recursive: true });
    await writeCheckpoint(resumeFile, { commit, rasterVersion: CITY_OVERVIEW_RASTER_VERSION, restored });
  }
  const resumedLayers = initial ? loadLayers(join(checkpoints, 'layers')) : new Map<string, CityLayer>();
  const contributions = new Map<string, CityContribution>();
  const changed = new Set<string>();
  try {
  const copied = new Set<string>();
  const writtenPaths = new Set<string>();
  const removedPaths = new Set<string>();
  const deferredRemovals: { rel: string; recursive: boolean }[] = [];
  const retainedBvpkParts = new Map<string, Set<string>>();
  const writeAtomic = async (destination: string, content: string | Uint8Array) => {
    await mkdir(dirname(destination), { recursive: true });
    const tmp = `${destination}.${process.pid}.tmp`;
    await writeFile(tmp, content);
    await rename(tmp, destination);
  };
  const removeOutput = async (rel: string, recursive = false) => {
    removedPaths.add(rel);
    writtenPaths.delete(rel);
    if (inPlace) {
      // Never delete live packs/tiles before new indexes are atomically written.
      deferredRemovals.push({ rel, recursive });
      return;
    }
    await rm(join(output, rel), { recursive, force: true });
  };
  let newPlannerBytes = 0;
  const writePlanner = async (path: string, content: string | Uint8Array) => {
    const destination = join(output, path);
    await writeAtomic(destination, content);
    writtenPaths.add(path);
    newPlannerBytes += typeof content === 'string' ? Buffer.byteLength(content) : content.byteLength;
  };
  const optionalRead = (path: string) => readFile(path).catch(error => {
    if (error.code === 'ENOENT') return undefined;
    throw error;
  });
  const copy = async (path: string, content: string | Uint8Array) => {
    if (copied.has(path)) return;
    bytes += typeof content==='string'?Buffer.byteLength(content):content.byteLength;
    if (bytes > siteLimit) throw Error('Shared city files exceed static publication budget');
    const destination = join(output, path);
    await writeAtomic(destination, content);
    copied.add(path);
    writtenPaths.add(path);
  };
  const copyContributionReceipt = async (prefix: string, content: string) => {
    const signed = JSON.parse(content) as SignedContributionManifest;
    if (!signed.contributions) return;
    if (!cityBvpkManifest(signed) && !isCityV2BrManifest(signed)) throw Error('贡献清单缺少有效的城市快照。');
    const filesToCopy: { path: string; ledger: Buffer }[] = [];
    let head = true;
    await visitContributionChain(signed, async reference => {
      const path = `${prefix}/${contributionPath(reference)}`;
      const destination = join(output, path);
      // Previously published immutable ancestors are already present in an incremental build.
      if (!head && existsSync(destination)) return;
      head = false;
      const ledger = sourceBytes(path);
      filesToCopy.push({ path, ledger });
      return ledger;
    });
    for (const { path, ledger } of filesToCopy.reverse()) await copy(path, ledger);
    await copy(`${prefix}/contributions/${signed.snapshotId}.manifest.json`, content);
  };
  const snapshot = async (prefix: string, path: string, id?: string) => {
    const content = source(path), parsed = JSON.parse(content);
    const manifest = cityBvpkManifest(parsed);
    if (manifest) {
      if (id && manifest.snapshotId !== id) throw Error(`BVPK1 snapshot identity mismatch: ${path}`);
      if (cityDataKey(manifest.header.city) !== prefix.split('/').at(-1)) throw Error(`BVPK1 city mismatch: ${path}`);
      const keep = retainedBvpkParts.get(prefix) ?? new Set<string>();
      retainedBvpkParts.set(prefix, keep);
      for (const descriptor of manifest.parts) {
        const partRel = cityBvpkPartPath(descriptor);
        keep.add(partRel.split('/').at(-1)!);
        const partPath = `${prefix}/${partRel}`;
        const bytes = sourceBytes(partPath);
        verifyNodeCityBvpkPart(descriptor, bytes);
        await copy(partPath, bytes);
      }
      await copyContributionReceipt(prefix, content);
      await copy(path, content);
      return parsed;
    }
    if (isCityV2BrManifest(parsed)) {
      if (id && parsed.snapshotId !== id) throw Error(`V2-BR snapshot identity mismatch: ${path}`);
      if (cityDataKey(parsed.city) !== prefix.split('/').at(-1)) throw Error(`V2-BR city mismatch: ${path}`);
      const filePath = `${prefix}/${parsed.file}`;
      const bytes = sourceBytes(filePath);
      if (bytes.byteLength !== parsed.bytes || createHash('sha256').update(bytes).digest('hex') !== parsed.sha256) {
        throw Error(`V2-BR checksum mismatch: ${filePath}`);
      }
      await copy(filePath, bytes);
      await copyContributionReceipt(prefix, content);
      await copy(path, content);
      return parsed;
    }
    if (parsed?.storage !== undefined && !isCityParts(parsed)) throw Error(`Unknown city storage: ${path}`);
    // Repack sizeable legacy single files only in the static build; the
    // repository/history remains untouched.  Identical latest/history content
    // shares the same immutable gzip parts through `copied`.
    if (!isCityParts(parsed) && parsed.schemaVersion === 1 && Buffer.byteLength(content) > STATIC_CITY_PART_BYTES) {
      const name = `${new Date(parsed.capturedAt).toISOString().replace(/[:.]/g, '-')}-${createHash('sha256').update(content).digest('hex').slice(0, 12)}`;
      if (!snapshotId.test(name)) throw Error('Invalid snapshot identity');
      let staticFiles;
      try {
        staticFiles = [...cityStorageFiles(parsed, prefix, name, false, STATIC_CITY_PART_BYTES)];
      } catch (error: any) {
        // An exceptionally long single route cannot fit the smaller static
        // chunks.  Retain the established 8 MiB compatibility limit for it.
        if (!/单条线路超过分片上限/.test(error?.message || '')) throw error;
        staticFiles = [...cityStorageFiles(parsed, prefix, name, false, CITY_FILE_BYTES)];
      }
      for (const file of staticFiles) {
        await copy(file.path.startsWith(`${prefix}/history/`) ? path : file.path, file.content);
      }
    } else {
      await copy(path, content);
      if (isCityParts(parsed)) {
        if (!Array.isArray(parsed.parts) || parsed.parts.length > 256) throw Error('Invalid city parts manifest');
        for (const part of parsed.parts) {
          const partPath = `${prefix}/${validateCityPart(part)}`, partContent = source(partPath);
          JSON.parse(partContent); await copy(partPath, partContent);
        }
      }
    }
    return parsed;
  };
  const readLatest = (active: unknown, prefix: string) =>
    resolveCityStorage(active, async part => JSON.parse(source(`${prefix}/${part}`)),
      descriptor => readNodeCityBvpkPart(descriptor, async part => sourceBytes(`${prefix}/${part}`)),
      { readV2Br: m => readNodeCityV2BrFast(m, async file => sourceBytes(`${prefix}/${file}`)) });
  for (const file of files) {
    const match = /^city-data\/v2\/([^/]+)\/latest\.json$/.exec(file);
    if (!match) continue;
    const city = match[1];
    if (cityDataKey(city) !== city) throw Error('Invalid shared city path');
    const prefix = `city-data/v2/${city}`;
    const metaPath = `${prefix}/meta.json`, historyPath = `${prefix}/history.json`;
    let currentId: string | undefined;
    if (files.has(metaPath)) {
      const text = source(metaPath), meta = JSON.parse(text);
      if (typeof meta.snapshotId === 'string' && snapshotId.test(meta.snapshotId)) currentId = meta.snapshotId;
    }
    // Git object ids are content hashes.  Coupling this to snapshotId catches an
    // accidental mutable snapshot without loading an unchanged legacy dataset.
    const currentPointer = source(file);
    const currentManifest = JSON.parse(currentPointer);
    const hasContributions = Boolean(currentManifest?.contributions);
    const { contributions: _ledger, ...geometryManifest } = hasContributions ? currentManifest : {};
    const geometryObject = hasContributions
      ? execFileSync('git', ['hash-object', '--stdin'], { cwd: repo, input: JSON.stringify(geometryManifest), encoding: 'utf8' }).trim()
      : git(['rev-parse', `${commit}:${file}`]).trim();
    const fingerprint = `${currentId ?? 'legacy'}:${geometryObject}:timeline-v1`;
    const cached=cachedLayers.get(city);
    const previous = previousCities[city];
    const contributionDir = publicationCacheDir ? join(publicationCacheDir, 'transit', city) : '';
    const checkpointFile = join(checkpoints, city + '.json');
    const checkpoint = initial ? await readJson<CityCheckpoint>(checkpointFile) : undefined;
    const resumedLayer = resumedLayers.get(city);
    if (checkpoint?.contribution.fingerprint === fingerprint && existsSync(contributionDir) &&
      existsSync(join(output, file)) &&
      (!checkpoint.hasLayer || resumedLayer?.id === fingerprint)) {
      cities++;
      contributions.set(city, checkpoint.contribution);
      if (checkpoint.changed) changed.add(city);
      if (resumedLayer?.id === fingerprint && checkpoint.hasLayer) {
        newLayers.set(city, resumedLayer);
        overviews.push(resumedLayer.overview);
      } else if (!checkpoint.changed && cached) overviews.push(cached.overview);
      bytes += checkpoint.bytes;
      newPlannerBytes += checkpoint.plannerBytes;
      historySnapshots += checkpoint.historySnapshots;
      console.log(`Prepared ${city} (checkpoint)`);
      continue;
    }
    const totals = { bytes, newPlannerBytes, historySnapshots };
    const unchanged = Boolean(publicationCacheDir && restored && previous?.fingerprint === fingerprint && existsSync(contributionDir) && cached?.id === fingerprint);
    cities++;
    if (unchanged && cached && previous) {
      if (hasContributions && !(await optionalRead(join(output, file)))?.equals(Buffer.from(currentPointer))) {
        await copyContributionReceipt(prefix, currentPointer);
        await copy(file, currentPointer);
      }
      reused++;
      overviews.push(cached.overview);
      if (previous.planner && (!previous.planner.tiles.length || existsSync(join(output, PLANNER_TILES_BASE, city, previous.planner.revision)))) {
        contributions.set(city, previous);
      } else {
        const active = JSON.parse(source(file));
        const latest = await readLatest(active, prefix);
        const planner = await publishPlannerCity(city, fingerprint, latest, cityBvpkManifest(active), writePlanner);
        contributions.set(city, { ...previous, planner });
      }
    }else{
      changed.add(city);
      if (files.has(metaPath)) await copy(metaPath, source(metaPath));
      const active = await snapshot(prefix, file, currentId);
      const latest = await readLatest(active, prefix);
      if (!inPlace) await removeOutput(`${PLANNER_TILES_BASE}/${city}`, true);
      const planner = await publishPlannerCity(city, fingerprint, latest, cityBvpkManifest(active), writePlanner);
      if (inPlace && previous?.planner?.revision && previous.planner.revision !== planner.revision) {
        await removeOutput(`${PLANNER_TILES_BASE}/${city}/${previous.planner.revision}`, true);
      }
      const cityTransit = new TransitTilePublisher(join(tileCache, 'contributions', city));
      const groupHashes = new Map<string, Hash>();
      cityTransit.add(latest, publicationCacheDir ? (key, content) => {
        const [z, x, y] = key.split('/').map(Number);
        const { key: group } = transitPackLocation({ z, x, y });
        const hash = groupHashes.get(group) ?? createHash('sha256');
        hash.update(key).update('\0').update(content).update('\0');
        groupHashes.set(group, hash);
      } : undefined);
      const geometryHash = publicationCacheDir ? createHash('sha256') : undefined;
      // An unchanged path can change colour through a tag edit or a renamed route.
      if (geometryHash) for (const line of latest.lines) {
        geometryHash.update(JSON.stringify(line.path ?? [])).update(line.suspended ? ':s\n' : ':' + overviewCategory(line) + '\n');
      }
      const geometryDigest = geometryHash?.digest('hex');
      const thumbnailPath = `city-data/v2/thumbnails/${city}-geo-v4.png`;
      const reuseGeometry = Boolean(restored && geometryDigest && previous?.geometryDigest === geometryDigest &&
        cached?.id === previous.fingerprint && existsSync(join(output, thumbnailPath)));
      const cityTiles=new CityOverviewTiles({cacheDirectory:join(tileCache,city),maxResidentTiles:64});
      const reusedLayer=!publicationCacheDir&&Boolean(cached&&currentId&&cached.id===currentId);
      if(reusedLayer){
        reused++; await cityTiles.mergeSerializedLayer(await layerBytes(cached!.coverage)); overviews.push(cached!.overview);
      } else if (!reuseGeometry) cityTiles.add(latest);
      const overviewKeys = reuseGeometry ? previous.overviewKeys : cityTiles.keys;
      const schedules = new Map<string, NonNullable<CityContribution['hours']>[number]>();
      for (const line of latest.lines ?? []) {
        if (!line.path?.length || !line.name || line.suspended) continue;
        const first = formatOperatingTime(line.stime), last = formatOperatingTime(line.etime);
        if (!first || !last) continue;
        const key = `${first}/${last}`;
        const entry = schedules.get(key);
        if (entry) entry[2]++;
        else schedules.set(key, [first, last, 1]);
      }
      const contribution: CityContribution = {
        fingerprint, groups: [...cityTransit.groups()].sort(), overviewKeys, geometryDigest, hours: [...schedules.values()], planner,
      };
      if (publicationCacheDir) contribution.groupDigests = Object.fromEntries(
        [...groupHashes].map(([group, hash]) => [group, hash.digest('hex')]));
      contributions.set(city,contribution);
      if(publicationCacheDir){
        const destination=contributionDir, staging=`${destination}.next`;
        await rm(staging,{recursive:true,force:true}); await mkdir(dirname(destination),{recursive:true});
        await rename(join(tileCache, 'contributions', city),staging);
        await rm(destination,{recursive:true,force:true}); await rename(staging,destination);
      }
      if (reuseGeometry) {
        contribution.overviewDigests = previous.overviewDigests;
        const overview = { ...cached!.overview, city: latest.city, capturedAt: latest.capturedAt,
          province: provinceForCity(latest.city), countySeats: savedCountySeats(latest) };
        overviews.push(overview);
        newLayers.set(city, { ...cached!, id: fingerprint, overview });
      }
      const thumb = reusedLayer || reuseGeometry ? null : cityThumbnail(latest);
      if (thumb) {
        const thumbPng=cityOverviewPNG(thumb.raster);
        await copy(thumbnailPath, thumbPng);
        const overview:CityOverview={...thumb.meta,province:provinceForCity(latest.city),countySeats:savedCountySeats(latest),thumbnail:`thumbnails/${encodeURIComponent(city)}-geo-v4.png`};
        overviews.push(overview);
        const overviewDigests: Record<string, string> = {};
        const coverage = await cityTiles.serializeLayer(publicationCacheDir ? (key, pixels) => {
          const base = key.startsWith('s/') ? key.slice(2) : key;
          const digest = createHash('sha256').update(pixels).digest('hex');
          overviewDigests[base] = overviewDigests[base]
            ? createHash('sha256').update(overviewDigests[base]).update(key).update(digest).digest('hex')
            : (key.startsWith('s/') ? `s:${digest}` : digest);
        } : undefined);
        const lowZoomCoverage = await cityTiles.serializeLayer(undefined, key => tileZoom(key) <= LOW_ZOOM_MAX);
        if (publicationCacheDir) contribution.overviewDigests = overviewDigests;
        newLayers.set(city, { id: publicationCacheDir ? fingerprint : (currentId || ''), overview, thumbnail: thumbPng, coverage, lowZoomCoverage });
      }
      await rm(join(tileCache,city),{recursive:true,force:true});
    }
    await removeOutput(`city-data/v2/thumbnails/${city}-geo-v3.png`);
    if (files.has(historyPath)) {
      const text = source(historyPath), records = JSON.parse(text);
      if (!unchanged) await copy(historyPath, text);
      if (Array.isArray(records)) for (const record of records) {
        if (!snapshotId.test(record.id || '')) throw Error('Invalid city history identity');
        const archive = `${prefix}/history/${record.id}.json`;
        if (unchanged && cached && previous) {
          const stored = source(archive);
          if (!JSON.parse(stored)?.contributions || (await optionalRead(join(output, archive)))?.equals(Buffer.from(stored))) continue;
          await copyContributionReceipt(prefix, stored);
          await copy(archive, stored);
        } else await snapshot(prefix, archive, record.id);
        historySnapshots++;
      }
    }
    if (resume) {
      const layer = newLayers.get(city);
      if (layer) await saveLayers(join(checkpoints, 'layers'), new Map([[city, layer]]));
      await writeCheckpoint(checkpointFile, {
        contribution: contributions.get(city), changed: !unchanged, hasLayer: Boolean(layer),
        bytes: bytes - totals.bytes, plannerBytes: newPlannerBytes - totals.newPlannerBytes,
        historySnapshots: historySnapshots - totals.historySnapshots,
      } satisfies Omit<CityCheckpoint, 'contribution'> & { contribution: CityContribution | undefined });
    }
    console.log(`Prepared ${city}${unchanged ? ' (reused)' : ''}`);
  }
  // A disappeared city must not leave stale snapshots or a stale contribution
  // in the next publication.  Its former shared tiles are rebuilt below.
  for (const city of Object.keys(previousCities)) if (!contributions.has(city)) {
    changed.add(city);
    await removeOutput(`city-data/v2/${city}`, true);
    await removeOutput(`${PLANNER_TILES_BASE}/${city}`, true);
    for (const version of ['v3', 'v4']) await removeOutput(`city-data/v2/thumbnails/${city}-geo-${version}.png`);
  }
  const tileBase='tiles/xyz-v1';
  const effectiveLayers=new Map(cachedLayers); for(const [city,layer] of newLayers)effectiveLayers.set(city,layer);
  const affectedOverview=new Set<string>();
  for (const city of changed) {
    const previous = previousCities[city], next = contributions.get(city);
    markChanged(affectedOverview, previous?.overviewKeys, next?.overviewKeys, previous?.overviewDigests, next?.overviewDigests);
  }
  if(!restored)for(const contribution of contributions.values())for(const key of contribution.overviewKeys)affectedOverview.add(key);
  // A single city has a fixed guard, but the nationwide merge admits the
  // deduplicated union of validated city contributions.
  const tiles=new CityOverviewTiles({cacheDirectory:tileCache,maxResidentTiles:64,maxTiles:Math.max(1,affectedOverview.size*2)});
  console.log(`Merging ${affectedOverview.size} overview tiles`);
  let mergedOverviewLayers = 0;
  let mergedLowZoomOnly = 0;
  for (const [city, contribution] of contributions) {
    const wantedKeys = contribution.overviewKeys.filter(key => affectedOverview.has(key));
    if (!wantedKeys.length) continue;
    const layer = effectiveLayers.get(city);
    if (!layer) throw Error(`Missing overview coverage: ${city}`);
    const needsHighZoom = wantedKeys.some(key => tileZoom(key) > LOW_ZOOM_MAX);
    if (!needsHighZoom && layer.lowZoomCoverage) {
      await tiles.mergeSerializedLayer(await layerBytes(layer.lowZoomCoverage), affectedOverview, wantedKeys.length);
      mergedLowZoomOnly++;
    } else if (!needsHighZoom && layersDir && typeof layer.coverage === 'string') {
      const extracted = new Map<string, Uint8Array>();
      await tiles.mergeSerializedLayer(await layerBytes(layer.coverage), affectedOverview, undefined, {
        match: key => tileZoom(key) <= LOW_ZOOM_MAX,
        onTile: (key, pixels) => { extracted.set(key, pixels); },
      });
      const lowZoomPath = join(dirname(layer.coverage), 'lowzoom.gz');
      const tmpPath = `${lowZoomPath}.next`;
      await writeFile(tmpPath, await serializeTileRecords(extracted.entries(), extracted.size));
      await rename(tmpPath, lowZoomPath);
      layer.lowZoomCoverage = lowZoomPath;
      mergedLowZoomOnly++;
    } else {
      await tiles.mergeSerializedLayer(await layerBytes(layer.coverage), affectedOverview, wantedKeys.length);
    }
    mergedOverviewLayers++;
  }
  if (mergedLowZoomOnly) console.log(`Merged ${mergedOverviewLayers} city layers (${mergedLowZoomOnly} low-zoom fast path)`);
  const rasterPrefix = `city-data/v2/${tileBase}`;
  const fingerprintTile = (content: Uint8Array) => createHash('sha256').update(content).digest('hex');
  const rasterDigests = new Map<string, string>();
  const previousStaticRoot = inPlace ? output : (publicationCacheDir ? join(publicationCacheDir, 'static') : '');
  const cachedOverview = restored && previousStaticRoot ? await readJson<{tiles?: unknown}>(join(previousStaticRoot, 'city-data/v2/overview-map.json')) : undefined;
  const previousGroups = validTileIndex(cachedOverview?.tiles) ? cachedOverview.tiles.groups : undefined;
  for (const file of tiles.files(rasterPrefix)) {
    const key = file.path.slice(rasterPrefix.length + 1, -4);
    rasterDigests.set(key, fingerprintTile(file.content));
    await copy(file.path, file.content);
  }

  const cachedTransit=restored&&previousStaticRoot?await readJson<TransitTileIndex>(join(previousStaticRoot,'city-data/v2/transit.json')):undefined;
  const allGroups=new Set<string>(); for(const contribution of contributions.values())for(const group of contribution.groups)allGroups.add(group);
  const affectedGroups=new Set<string>();
  for (const city of changed) {
    const previous = previousCities[city], next = contributions.get(city);
    markChanged(affectedGroups, previous?.groups, next?.groups, previous?.groupDigests, next?.groupDigests);
  }
  if(!cachedTransit?.groups)for(const group of allGroups)affectedGroups.add(group);
  const groups: TransitTileIndex['groups'] = {...(cachedTransit?.groups||{})};
  for(const group of affectedGroups){
    const old=groups[group]; if(old)await removeOutput(`city-data/v2/${TRANSIT_TILE_BASE}/${group}-${old[1]}.pack`);
    delete groups[group];
  }
  if(publicationCacheDir) for(const [city,contribution] of contributions){
    if(contribution.groups.some(group=>affectedGroups.has(group))) transit.addDirectory(join(publicationCacheDir, 'transit', city),affectedGroups);
  }
  // Fresh contributions live under the temporary work directory until the
  // optional persistent cache is enabled.
  if(!publicationCacheDir) for(const [city,contribution] of contributions){
    if(contribution.groups.some(group=>affectedGroups.has(group))) transit.addDirectory(join(tileCache,'contributions',city),affectedGroups);
  }
  for (const file of transit.files(affectedGroups)) {
    await copy(file.path, file.content);
    groups[file.key] = file.descriptor;
  }
  for(const group of Object.keys(groups))if(!allGroups.has(group))delete groups[group];
  const activeOverviewKeys = new Set([...contributions.values()].flatMap(contribution => contribution.overviewKeys));
  for (const key of affectedOverview) {
    if (!activeOverviewKeys.has(key)) await removeOutput(`${rasterPrefix}/${key}.png`);
  }
  const overviewKeys = [...activeOverviewKeys].sort();
  const plannerIndex: PlannerIndex = { version: 1, cities: Object.create(null), tiles: Object.create(null) };
  for (const [city, { planner }] of contributions) {
    if (!planner?.tiles.length) continue;
    plannerIndex.cities[city] = planner.revision;
    for (const key of planner.tiles) (plannerIndex.tiles[key] ??= []).push(city);
  }
  await writePlanner(`${PLANNER_TILES_BASE}/index.json`, JSON.stringify(plannerIndex));
  // Write indexes last.  A deployed reader therefore sees all immutable
  // snapshots and packs before an index can point at them.
  const hoursByCity = new Map([...contributions].map(([city, data]) => [city.replace(/市$/, ''), data.hours]));
  const timelineCities = overviews.flatMap(({ city, center }) => {
    const hours = hoursByCity.get(city.replace(/市$/, ''));
    return hours?.length ? [{ city, center, hours }] : [];
  });
  const transitIndex = { schemaVersion: 1, base: TRANSIT_TILE_BASE, revision: commit, groups };
  await copy('city-data/v2/transit-map.json', JSON.stringify(transitIndex));
  await copy('city-data/v2/transit-timeline.json', JSON.stringify({ schemaVersion: 1, timelineCities }));
  // Keep the combined index for clients loaded before the map index was split.
  await copy('city-data/v2/transit.json', JSON.stringify({ ...transitIndex, timelineCities }));
  const locateRaster = (key: string) => {
    const [z,x,y] = key.split('/').map(Number);
    return overviewTileLocation(z,x,y);
  };
  const changedRasterGroups = new Set([...affectedOverview].map(key => locateRaster(key).group));
  const rasterGroups = new Map<string, {mask:bigint;tiles:string[]}>();
  for (const key of overviewKeys) {
    const {group,slot} = locateRaster(key);
    const value = rasterGroups.get(group) ?? {mask:0n,tiles:[]};
    value.mask |= 1n << BigInt(slot);
    value.tiles.push(key);
    rasterGroups.set(group,value);
  }
  const compactGroups: Record<string,[string,string]> = {};
  for (const [group, value] of rasterGroups) {
    const mask = value.mask.toString(16).padStart(16,'0');
    const cached = previousGroups?.[group];
    if (cached?.[0] === mask && !changedRasterGroups.has(group)) {
      compactGroups[group] = cached;
      continue;
    }
    const hash = createHash('sha256');
    for (const key of value.tiles) {
      const digest = rasterDigests.get(key) ?? fingerprintTile(await readFile(join(output,rasterPrefix,key+'.png')));
      hash.update(`${key}:${digest}\n`);
    }
    compactGroups[group] = [mask,hash.digest('hex').slice(0,16)];
  }
  const overviewRevision = createHash('sha1').update(`${commit}:raster:${CITY_OVERVIEW_RASTER_VERSION}`).digest('hex');
  const overviewTileMetadata = {base:tileBase,pixelRatio:TILE_PIXEL_RATIO,revision:overviewRevision,minZoom:TILE_MIN_ZOOM,maxZoom:TILE_MAX_ZOOM};
  await copy('city-data/v2/overview-map.json',JSON.stringify({schemaVersion:3,cities:overviews,tiles:{...overviewTileMetadata,groups:compactGroups}}));
  await copy('city-data/v2/overview.json',JSON.stringify({schemaVersion:3,cities:overviews,tiles:{...overviewTileMetadata,keys:overviewKeys}}));
  const plannerDirectory = join(output, PLANNER_TILES_BASE);
  const staticBytes = Number.isFinite(siteLimit)
    ? readdirSync(join(output, 'city-data/v2'), { withFileTypes: true, recursive: true })
      .reduce((total, entry) => total + (entry.isFile() ? statSync(join(entry.parentPath, entry.name)).size : 0), 0)
    : 0;
  if (staticBytes > siteLimit) {
    // Do not block an otherwise valid map update due to the optional planning index.
    console.warn('Static planning tiles exceed the publication budget; retaining city-based routing.');
    await removeOutput(PLANNER_TILES_BASE, true);
  } else bytes += newPlannerBytes;
  const publicationFile = 'city-data/v2/publication.json';
  await writeAtomic(join(output, publicationFile), JSON.stringify({ commit, cities, historySnapshots, bytes, publishedAt: new Date().toISOString() }));
  writtenPaths.add(publicationFile);
  for (const { rel, recursive } of deferredRemovals) {
    if (writtenPaths.has(rel)) continue;
    await rm(join(output, rel), { recursive, force: true });
  }
  if (inPlace) {
    for (const [prefix, keep] of retainedBvpkParts) {
      const bvpkDir = join(output, prefix, 'bvpk');
      const entries = await readdir(bvpkDir).catch(() => [] as string[]);
      for (const name of entries) {
        if (name.endsWith('.bvpk') && !keep.has(name)) await rm(join(bvpkDir, name), { force: true });
      }
    }
  }
  if(layersDir)await saveLayers(layersDir,newLayers);
  if(publicationCacheDir){
    if (!inPlace) await savePublication(publicationCacheDir,output, restored && !initial ? { written: writtenPaths, removed: removedPaths } : undefined);
    await mkdir(publicationCacheDir,{recursive:true});
    await writeCheckpoint(cacheFile, { version: PUBLICATION_CACHE_VERSION, cities: Object.fromEntries(contributions) } satisfies PublicationCache);
  }
  const recomputed = { overviewTiles: affectedOverview.size, overviewLayers: mergedOverviewLayers, transitGroups: affectedGroups.size };
  console.log(`Rebuild: ${recomputed.overviewTiles} overview tiles from ${mergedOverviewLayers} city layers, ${recomputed.transitGroups} transit packs`);
  return { cities, historySnapshots, bytes, commit, reused, recomputed };
  } finally {await fastRemove(tileCache);}
}
// ---- 发布步骤的仓库解析：Vercel 构建环境没有 `origin` 远程 ----

export function resolveRepoUrl(env: NodeJS.ProcessEnv = process.env, cwd = process.cwd()): { url: string; via: string } {
  for (const remote of ['origin', 'upstream']) {
    try {
      const url = execFileSync('git', ['remote', 'get-url', remote], { cwd, stdio: ['ignore', 'pipe', 'ignore'], encoding: 'utf8' }).trim();
      if (url) return { url, via: remote };
    } catch { /* try the next remote */ }
  }
  const owner = (env.VERCEL_GIT_REPO_OWNER || '').trim();
  const slug = (env.VERCEL_GIT_REPO_SLUG || '').trim();
  if (owner && slug) return { url: `https://github.com/${owner}/${slug}.git`, via: 'vercel-env' };
  return { url: 'https://github.com/tsfeng6/busline.git', via: 'default' };
}

export function authenticatedUrl(url: string, token: string | undefined): string {
  if (!token) return url;
  return url.replace(/^https:\/\//, `https://x-access-token:${encodeURIComponent(token)}@`);
}

export function redact(text: string, token: string | undefined): string {
  if (!token) return text;
  return text.split(encodeURIComponent(token)).join('[REDACTED]').split(token).join('[REDACTED]');
}

function describeGitError(stderr: string, phase: '查询' | '拉取'): string {
  const line = stderr.split('\n').map((s) => s.trim()).find(Boolean) || stderr;
  if (/authentication failed|could not read username|not authorized|permission denied|invalid username|403/i.test(stderr)) {
    return `权限错误（GitHub 认证失败）：${line}`;
  }
  if (/repository.*not found|not found|does not appear to be a git repository|404/i.test(stderr)) {
    return `仓库不存在或名称错误：${line}`;
  }
  if (/could not resolve host|unable to access|failed to connect|timed out|connection (reset|refused)|network/i.test(stderr)) {
    return `网络错误（无法连接 GitHub）：${line}`;
  }
  return `${phase} busline-data 分支失败：${line}`;
}

function gitFailure(error: unknown, token: string | undefined, phase: '查询' | '拉取') {
  const stderr = error && typeof error === 'object' && 'stderr' in error ? error.stderr : '';
  return Error(describeGitError(redact(String(stderr || ''), token), phase));
}

if (isScriptEntry(import.meta.url)) {
  const token = process.env.GITHUB_TOKEN || undefined;
  await runScript(async () => {
    const { url, via } = resolveRepoUrl();
    const remote = authenticatedUrl(url, token);
    console.log(`Publishing shared city snapshots from ${redact(url, token)} (busline-data, resolved via ${via})`);
    try {
      execFileSync('git', ['ls-remote', '--exit-code', '--heads', remote, 'busline-data'], { stdio: ['ignore', 'pipe', 'pipe'] });
    } catch (error) {
      if (error && typeof error === 'object' && 'status' in error && error.status === 2) {
        console.log('No shared city data branch yet.');
        return;
      }
      throw gitFailure(error, token, '查询');
    }
    try {
      // Full shallow fetch by explicit URL: git show then needs no lazy blob fetch.
      execFileSync('git', ['fetch', '--depth=1', remote, 'busline-data'], { stdio: ['ignore', 'pipe', 'pipe'] });
    } catch (error) {
      throw gitFailure(error, token, '拉取');
    }
    try {
      console.log(await mirrorCitySnapshots(
        'FETCH_HEAD', 'public', process.cwd(),
        process.env.CITY_LAYERS_DIR || '.city-layers',
        process.env.CITY_PUBLICATION_CACHE_DIR || '.city-publication-cache',
      ));
    } catch (error) {
      throw Error(`Unable to publish shared city snapshots: ${errorMessage(error)}`);
    }
  }, error => redact(errorMessage(error), token));
}
