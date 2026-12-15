import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { cityDataKey } from '../utils/cityDataset';

export type SnapshotHistoryEntry = {
  id: string;
  city: string;
  capturedAt: string;
  hash?: string;
  lineDirections: number;
  stops: number;
  retrievalComplete?: boolean;
  promoted?: boolean;
  storage?: string;
  sizeBytes?: number;
  active?: boolean;
};

export type CitySnapshotSummary = {
  cityKey: string;
  city: string;
  current: SnapshotHistoryEntry | null;
  historyCount: number;
  totalBytes: number;
};

export type CitySnapshotDetail = {
  cityKey: string;
  city: string;
  current: SnapshotHistoryEntry | null;
  history: SnapshotHistoryEntry[];
  totalBytes: number;
};

const SNAPSHOT_ID_RE = /^[A-Za-z0-9._-]{4,120}$/;

function readJson<T = any>(path: string): T | null {
  try {
    return JSON.parse(readFileSync(path, 'utf8')) as T;
  } catch {
    return null;
  }
}

function dirBytes(path: string): number {
  let total = 0;
  try {
    for (const entry of readdirSync(path, { withFileTypes: true })) {
      const full = join(path, entry.name);
      if (entry.isDirectory()) total += dirBytes(full);
      else if (entry.isFile()) total += statSync(full).size;
    }
  } catch { /* ignore missing */ }
  return total;
}

function manifestRefs(manifest: any): { bvpk: Set<string>; v2Files: Set<string>; partDirs: Set<string> } {
  const bvpk = new Set<string>();
  const v2Files = new Set<string>();
  const partDirs = new Set<string>();
  if (!manifest || typeof manifest !== 'object') return { bvpk, v2Files, partDirs };
  if (manifest.storage === 'city-bvpk1' && Array.isArray(manifest.parts)) {
    for (const part of manifest.parts) {
      if (typeof part?.sha256 === 'string' && /^[a-f0-9]{64}$/.test(part.sha256)) bvpk.add(part.sha256);
    }
  }
  if (manifest.storage === 'city-v2-br' && typeof manifest.file === 'string' && /^v2\/[a-f0-9]{64}\.json\.br$/.test(manifest.file)) {
    v2Files.add(manifest.file.slice(3));
  }
  if (Array.isArray(manifest.parts)) {
    for (const part of manifest.parts) {
      if (typeof part === 'string') {
        const match = /^parts\/([^/]+)\//.exec(part);
        if (match) partDirs.add(match[1]);
      }
    }
  }
  return { bvpk, v2Files, partDirs };
}

function estimateManifestBytes(cityDir: string, manifestPath: string): number {
  let bytes = 0;
  try { bytes += statSync(manifestPath).size; } catch { return 0; }
  const manifest = readJson<any>(manifestPath);
  const refs = manifestRefs(manifest);
  for (const sha of refs.bvpk) {
    try { bytes += statSync(join(cityDir, 'bvpk', `${sha}.bvpk`)).size; } catch { /* ignore */ }
  }
  for (const file of refs.v2Files) {
    try { bytes += statSync(join(cityDir, 'v2', file)).size; } catch { /* ignore */ }
  }
  for (const dir of refs.partDirs) {
    bytes += dirBytes(join(cityDir, 'parts', dir));
  }
  return bytes;
}

function gitRun(repo: string, args: string[]) {
  if (!existsSync(join(repo, '.git'))) return;
  execFileSync('git', ['-C', repo, ...args], { stdio: 'pipe', timeout: 60_000 });
}

function commitCityDir(repo: string, key: string, message: string) {
  if (!existsSync(join(repo, '.git'))) return;
  const rel = `city-data/v1/${key}`;
  gitRun(repo, ['add', '-A', '--', rel]);
  const status = execFileSync('git', ['-C', repo, 'status', '--porcelain', '--', rel], { encoding: 'utf8' }).trim();
  if (!status) return;
  gitRun(repo, ['-c', 'user.name=Busline Admin', '-c', 'user.email=admin@busline.cc', 'commit', '-m', message]);
}

function gcUnreferencedParts(cityDir: string) {
  const keepBvpk = new Set<string>();
  const keepPartDirs = new Set<string>();
  const collect = (path: string) => {
    const manifest = readJson<any>(path);
    const refs = manifestRefs(manifest);
    for (const sha of refs.bvpk) keepBvpk.add(sha);
    for (const dir of refs.partDirs) keepPartDirs.add(dir);
  };
  collect(join(cityDir, 'latest.json'));
  const histDir = join(cityDir, 'history');
  if (existsSync(histDir)) {
    for (const file of readdirSync(histDir)) {
      if (file.endsWith('.json')) collect(join(histDir, file));
    }
  }
  const bvpkDir = join(cityDir, 'bvpk');
  if (existsSync(bvpkDir)) {
    for (const file of readdirSync(bvpkDir)) {
      const match = /^([a-f0-9]{64})\.bvpk$/.exec(file);
      if (match && !keepBvpk.has(match[1])) {
        rmSync(join(bvpkDir, file), { force: true });
      }
    }
  }
  const partsDir = join(cityDir, 'parts');
  if (existsSync(partsDir)) {
    for (const entry of readdirSync(partsDir, { withFileTypes: true })) {
      if (entry.isDirectory() && !keepPartDirs.has(entry.name)) {
        rmSync(join(partsDir, entry.name), { recursive: true, force: true });
      }
    }
  }
}

export function listCitySnapshots(repo: string, query = '', onlyWithHistory = false): CitySnapshotSummary[] {
  const v1 = join(repo, 'city-data', 'v1');
  if (!existsSync(v1)) return [];
  const q = query.trim().toLowerCase();
  const rows: CitySnapshotSummary[] = [];
  for (const entry of readdirSync(v1, { withFileTypes: true })) {
    if (!entry.isDirectory() && !entry.isSymbolicLink()) continue;
    if (entry.name === 'provinces' || entry.name === 'tiles') continue;
    const key = entry.name;
    const cityDir = join(v1, key);
    const meta = readJson<any>(join(cityDir, 'meta.json'));
    const cityName = String(meta?.city || key);
    if (q && !key.toLowerCase().includes(q) && !cityName.toLowerCase().includes(q)) continue;
    const activeId = typeof meta?.snapshotId === 'string' ? meta.snapshotId : '';
    const historyRaw = readJson<any[]>(join(cityDir, 'history.json')) ?? [];
    const historyCount = historyRaw.filter(item => item?.id && item.id !== activeId && existsSync(join(cityDir, 'history', `${item.id}.json`))).length;
    if (onlyWithHistory && historyCount === 0) continue;
    const current: SnapshotHistoryEntry | null = meta ? {
      id: activeId || 'current',
      city: cityName,
      capturedAt: String(meta.capturedAt || ''),
      lineDirections: Number(meta.lineDirections || 0),
      stops: Number(meta.stops || 0),
      storage: typeof meta.storage === 'string' ? meta.storage : undefined,
      active: true,
    } : null;
    rows.push({
      cityKey: key,
      city: cityName,
      current,
      historyCount,
      totalBytes: dirBytes(cityDir),
    });
  }
  rows.sort((a, b) => b.historyCount - a.historyCount || b.totalBytes - a.totalBytes || a.city.localeCompare(b.city, 'zh-CN'));
  return rows;
}

export function getCitySnapshotDetail(repo: string, rawCity: string): CitySnapshotDetail | null {
  const key = cityDataKey(rawCity);
  const cityDir = join(repo, 'city-data', 'v1', key);
  if (!existsSync(cityDir)) return null;
  const meta = readJson<any>(join(cityDir, 'meta.json'));
  const cityName = String(meta?.city || key);
  const activeId = typeof meta?.snapshotId === 'string' ? meta.snapshotId : '';
  const current: SnapshotHistoryEntry | null = meta ? {
    id: activeId || 'current',
    city: cityName,
    capturedAt: String(meta.capturedAt || ''),
    lineDirections: Number(meta.lineDirections || 0),
    stops: Number(meta.stops || 0),
    storage: typeof meta.storage === 'string' ? meta.storage : undefined,
    sizeBytes: estimateManifestBytes(cityDir, join(cityDir, 'latest.json')),
    active: true,
  } : null;

  const historyRaw = readJson<any[]>(join(cityDir, 'history.json')) ?? [];
  const history: SnapshotHistoryEntry[] = [];
  for (const item of historyRaw) {
    if (!item?.id || typeof item.id !== 'string' || !SNAPSHOT_ID_RE.test(item.id)) continue;
    const manifestPath = join(cityDir, 'history', `${item.id}.json`);
    if (!existsSync(manifestPath)) continue;
    const manifest = readJson<any>(manifestPath);
    history.push({
      id: item.id,
      city: String(item.city || cityName),
      capturedAt: String(item.capturedAt || ''),
      hash: typeof item.hash === 'string' ? item.hash : undefined,
      lineDirections: Number(item.lineDirections || 0),
      stops: Number(item.stops || 0),
      retrievalComplete: Boolean(item.retrievalComplete),
      promoted: Boolean(item.promoted),
      storage: typeof manifest?.storage === 'string' ? manifest.storage : 'inline',
      sizeBytes: estimateManifestBytes(cityDir, manifestPath),
      active: item.id === activeId,
    });
  }
  history.sort((a, b) => b.capturedAt.localeCompare(a.capturedAt));
  return {
    cityKey: key,
    city: cityName,
    current,
    history,
    totalBytes: dirBytes(cityDir),
  };
}

export function restoreCitySnapshot(repo: string, rawCity: string, snapshotId: string) {
  if (!SNAPSHOT_ID_RE.test(snapshotId)) throw Object.assign(Error('快照 ID 格式无效。'), { status: 400 });
  const key = cityDataKey(rawCity);
  const cityDir = join(repo, 'city-data', 'v1', key);
  if (!existsSync(cityDir)) throw Object.assign(Error('找不到该城市数据。'), { status: 404 });

  const metaPath = join(cityDir, 'meta.json');
  const latestPath = join(cityDir, 'latest.json');
  const historyJsonPath = join(cityDir, 'history.json');
  const targetManifestPath = join(cityDir, 'history', `${snapshotId}.json`);
  if (!existsSync(targetManifestPath)) throw Object.assign(Error('找不到指定的历史快照文件。'), { status: 404 });

  const meta = readJson<any>(metaPath) ?? {};
  const history = readJson<any[]>(historyJsonPath) ?? [];
  const targetEntry = history.find(item => item?.id === snapshotId);
  if (!targetEntry) throw Object.assign(Error('历史索引中未找到该快照。'), { status: 404 });
  if (meta.snapshotId === snapshotId) throw Object.assign(Error('该版本已是当前线上版本。'), { status: 400 });

  // Preserve current latest.json into history before switching so restore is reversible.
  const currentId = typeof meta.snapshotId === 'string' && SNAPSHOT_ID_RE.test(meta.snapshotId) ? meta.snapshotId : '';
  if (currentId && existsSync(latestPath)) {
    const histDir = join(cityDir, 'history');
    mkdirSync(histDir, { recursive: true });
    const currentHistPath = join(histDir, `${currentId}.json`);
    if (!existsSync(currentHistPath)) {
      writeFileSync(currentHistPath, readFileSync(latestPath));
    }
    if (!history.some(item => item?.id === currentId)) {
      history.unshift({
        id: currentId,
        city: String(meta.city || targetEntry.city || key),
        capturedAt: String(meta.capturedAt || new Date().toISOString()),
        lineDirections: Number(meta.lineDirections || 0),
        stops: Number(meta.stops || 0),
        retrievalComplete: Boolean(meta.retrievalComplete),
        promoted: true,
      });
    }
  }

  const targetBytes = readFileSync(targetManifestPath);
  const targetManifest = JSON.parse(targetBytes.toString('utf8'));
  writeFileSync(latestPath, targetBytes);
  const nextMeta = {
    ...meta,
    schemaVersion: Number(meta.schemaVersion || 1),
    storage: typeof targetManifest?.storage === 'string' ? targetManifest.storage : meta.storage,
    city: String(targetEntry.city || meta.city || key),
    capturedAt: String(targetEntry.capturedAt || meta.capturedAt || new Date().toISOString()),
    lineDirections: Number(targetEntry.lineDirections ?? meta.lineDirections ?? 0),
    stops: Number(targetEntry.stops ?? meta.stops ?? 0),
    retrievalComplete: Boolean(targetEntry.retrievalComplete ?? meta.retrievalComplete),
    snapshotId,
  };
  writeFileSync(metaPath, JSON.stringify(nextMeta));
  writeFileSync(historyJsonPath, JSON.stringify(history));

  commitCityDir(repo, key, `Restore ${nextMeta.city} snapshot ${snapshotId}`);
  return { cityKey: key, city: nextMeta.city, snapshotId, lineDirections: nextMeta.lineDirections, stops: nextMeta.stops };
}

export function deleteCitySnapshot(repo: string, rawCity: string, snapshotId: string) {
  if (!SNAPSHOT_ID_RE.test(snapshotId)) throw Object.assign(Error('快照 ID 格式无效。'), { status: 400 });
  const key = cityDataKey(rawCity);
  const cityDir = join(repo, 'city-data', 'v1', key);
  if (!existsSync(cityDir)) throw Object.assign(Error('找不到该城市数据。'), { status: 404 });

  const meta = readJson<any>(join(cityDir, 'meta.json')) ?? {};
  if (meta.snapshotId === snapshotId) throw Object.assign(Error('不能删除当前线上正在使用的版本。'), { status: 400 });

  const historyJsonPath = join(cityDir, 'history.json');
  const history = readJson<any[]>(historyJsonPath) ?? [];
  const nextHistory = history.filter(item => item?.id !== snapshotId);
  const targetManifestPath = join(cityDir, 'history', `${snapshotId}.json`);
  if (nextHistory.length === history.length && !existsSync(targetManifestPath)) {
    throw Object.assign(Error('找不到指定的历史快照。'), { status: 404 });
  }

  rmSync(targetManifestPath, { force: true });
  writeFileSync(historyJsonPath, JSON.stringify(nextHistory));
  gcUnreferencedParts(cityDir);
  commitCityDir(repo, key, `Delete ${meta.city || key} history snapshot ${snapshotId}`);
  return { cityKey: key, deleted: 1, remaining: nextHistory.length };
}

export function clearCityHistorySnapshots(repo: string, rawCity: string) {
  const key = cityDataKey(rawCity);
  const cityDir = join(repo, 'city-data', 'v1', key);
  if (!existsSync(cityDir)) throw Object.assign(Error('找不到该城市数据。'), { status: 404 });

  const meta = readJson<any>(join(cityDir, 'meta.json')) ?? {};
  const activeId = typeof meta.snapshotId === 'string' ? meta.snapshotId : '';
  const historyJsonPath = join(cityDir, 'history.json');
  const history = readJson<any[]>(historyJsonPath) ?? [];
  const kept = history.filter(item => item?.id && item.id === activeId);
  const removed = history.filter(item => item?.id && item.id !== activeId);

  const histDir = join(cityDir, 'history');
  if (existsSync(histDir)) {
    for (const file of readdirSync(histDir)) {
      if (!file.endsWith('.json')) continue;
      const id = file.slice(0, -5);
      if (id !== activeId) rmSync(join(histDir, file), { force: true });
    }
  }
  writeFileSync(historyJsonPath, JSON.stringify(kept));
  gcUnreferencedParts(cityDir);
  commitCityDir(repo, key, `Clear ${meta.city || key} history snapshots (${removed.length})`);
  return { cityKey: key, deleted: removed.length, remaining: kept.length };
}
