import { isDirectionId } from '../src/utils/buslineIds';
import { routeMirrorSources } from '../src/server/routeMirrorSource';
import { buslineDataRoot, isScriptEntry, runScript } from './scriptRuntime';
import { createHash } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { join, resolve } from 'node:path';
import { gunzipSync } from 'node:zlib';
import type { PublicationActivity } from '../src/server/routeEditApi';
import { compareLine, fingerprints } from '../src/server/routeEditBaseline';
import type { CollectedReplacement } from '../src/server/collectedLine';
import type { BusLine } from '../src/types';
import { cityDataKey, cityDatasetExpiresAt, type CityDataset } from '../src/utils/cityDataset';
import { CITY_BVPK_FORMAT, cityBvpkManifest, cityBvpkPartPath, resolveCityStorage } from '../src/utils/cityBvpk';
import { readCityImport } from '../src/utils/cityFileImport';
import type { ImportCrs } from '../src/utils/cityImportFormats';
import { openNodeBvpk, packCitySnapshot, readNodeCityBvpkPart, verifyNodeCityBvpkPart } from './city-bvpk-files';
import { CITY_V2_BR_STORAGE, isCityV2BrManifest } from '../src/utils/cityDatasetV2';
import { resolveLineEndpointCities } from '../src/utils/crossCity';
import type { CityBoundary } from '../src/utils/mapCityBoundaries';
import { loadNodeCityBoundaries } from '../src/server/nodeCityBoundaries';
import { readNodeCityV2BrFast } from '../src/server/nodeCityV2';
import { packCityV2Snapshot } from './city-v2-migrate-lib';
import { visitContributionChain, appliedContributions, contributionPath, publishedDirectionIds, recordedContributions, reviewerContributionEvents, signContributionSnapshot, verifyContributionFile, type AppliedContribution, type SignedContributionManifest } from './city-contributions';
import { commitTokyoSnapshot, git, optionalRead, publishTokyoData } from './tokyo-city-data';

type Approval = { id: string; city: string; mode: string; revision: string; capturedAt: number };
type Change = { kind: 'new' | 'modified' | 'deleted'; before: string | null; line: string; itemId?: string };
const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const key = (value: string) => value.normalize('NFKC').replace(/\s+/g, '').toLowerCase();
const ratingRouteKey = (value: unknown) =>
  String(value ?? '')
    .trim()
    .split(/[（(]/)[0]
    .normalize('NFKC')
    .replace(/\s+/g, '')
    .replace(/(?:上行|下行|去程|返程|往程|回程)$/u, '')
    .replace(/(?<=[0-9A-Za-z])路$/u, '')
    .toUpperCase()
    .slice(0, 60);
const stopKey = (stop: CityDataset['stops'][number]) => `${key(stop.name)}:${stop.location.lng.toFixed(6)},${stop.location.lat.toFixed(6)}`;
const routeKey = (line: BusLine) => {
  const fingerprint = fingerprints(line);
  return `${fingerprint.name}\0${fingerprint.geometry}\0${fingerprint.stops}`;
};
class MergeConflict extends Error {}

function clearPoolForOrder(db: DatabaseSync, approval: Pick<Approval, 'id' | 'city' | 'mode'>) {
  if (approval.mode === 'replace') {
    db.prepare('DELETE FROM edit_pool WHERE city=?').run(approval.city);
    return;
  }
  const targets = db.prepare('SELECT DISTINCT target FROM edit_items WHERE order_id=? AND target IS NOT NULL').all(approval.id) as { target: string }[];
  for (const row of targets) {
    const own = db.prepare(`SELECT rowid AS pool_row FROM edit_pool
      WHERE order_id=? AND city=? AND target=? ORDER BY rowid LIMIT 1`).get(approval.id, approval.city, row.target) as { pool_row: number } | undefined;
    if (!own) continue;
    db.prepare('DELETE FROM edit_pool WHERE city=? AND target=? AND rowid<=?').run(approval.city, row.target, own.pool_row);
  }
}

function restoreSupersededOrders(db: DatabaseSync, orderId: string, now: number) {
  const rows = db.prepare(`SELECT o.id,
    (SELECT publish_requested FROM edit_submission_details WHERE order_id=o.id) AS publish_requested
    FROM edit_orders o WHERE o.superseded_by=? AND o.state='merged'`).all(orderId) as { id: string; publish_requested: number | null }[];
  for (const row of rows) {
    db.prepare("UPDATE edit_orders SET state=?,superseded_by=NULL,updated=? WHERE id=? AND state='merged'")
      .run(row.publish_requested != null ? 'approved' : 'pending', now, row.id);
  }
}

function markResolvedAncestors(db: DatabaseSync, orderId: string, now: number) {
  const resolved: string[] = [];
  let frontier = [orderId];
  while (frontier.length) {
    const rows = db.prepare(`SELECT id FROM edit_orders WHERE superseded_by IN (${frontier.map(() => '?').join(',')}) AND state='merged'`)
      .all(...frontier) as { id: string }[];
    frontier = rows.map(row => row.id).filter(id => !resolved.includes(id));
    resolved.push(...frontier);
  }
  if (resolved.length) {
    db.prepare(`UPDATE edit_orders SET state='published',updated=? WHERE id IN (${resolved.map(() => '?').join(',')}) AND state='merged'`)
      .run(now, ...resolved);
  }
}



export function merge(base: CityDataset | null, approval: Approval, items: Change[], applied = new Map<string, AppliedContribution>()): CityDataset {
  const lines = [...(base?.lines ?? [])];
  const byFingerprint = new Map<string, number[]>();
  const byId = new Map<string, number[]>();
  lines.forEach((line, index) => {
    const fingerprint = hash(fingerprints(line));
    byFingerprint.set(fingerprint, [...(byFingerprint.get(fingerprint) ?? []), index]);
    byId.set(line.id, [...(byId.get(line.id) ?? []), index]);
  });
  const ids = new Set(lines.map(line => line.id));
  const routeKeys = new Map<string, number>();
  for (const line of lines) {
    const key = routeKey(line);
    routeKeys.set(key, (routeKeys.get(key) ?? 0) + 1);
  }
  const changed = new Set<number>();
  const deleted = new Set<number>();
  const affectedStops = new Set<string>();
  const additions: BusLine[] = [];
  for (const item of items) {
    const { collectedBase, ...line } = JSON.parse(item.line) as CollectedReplacement;
    const via = line.via_stops ?? [];
    const updated: BusLine = { ...line, city: base?.city ?? approval.city, start_stop: via[0]?.name, end_stop: via.at(-1)?.name };
    if (item.kind === 'new') {
      if (collectedBase) {
        // Only retire the exact published direction reviewed with this proposal.
        const fpMatches = byFingerprint.get(collectedBase.hash) ?? [];
        const idMatches = fpMatches.filter(i => lines[i].id === collectedBase.id);
        const matches = idMatches.length === 1 ? idMatches : fpMatches.length === 1 ? fpMatches : idMatches;
        const index = matches[0];
        if (matches.length !== 1 || changed.has(index) || deleted.has(index))
          throw new MergeConflict('采集线路已变化，请重新核实走向。');
        deleted.add(index);
        const previous = lines[index];
        for (const stop of previous.via_stops ?? []) affectedStops.add(stopKey(stop));
        const previousKey = routeKey(previous);
        const remaining = (routeKeys.get(previousKey) ?? 1) - 1;
        if (remaining) routeKeys.set(previousKey, remaining);
        else routeKeys.delete(previousKey);
      }
      for (const stop of via) affectedStops.add(stopKey(stop));
      const nextRouteKey = routeKey(line);
      if (ids.has(line.id))
        throw new MergeConflict(`线路编号已存在（${line.name}），请重新打开线路后再提交。`);
      if (routeKeys.has(nextRouteKey))
        throw new MergeConflict(`已有相同名称和走向的线路（${line.name}），请勿重复提交。`);
      ids.add(line.id);
      routeKeys.set(nextRouteKey, 1);
      additions.push({ ...updated, communityAdded: Boolean(collectedBase) || approval.mode !== 'batch' });
      if (item.itemId) applied.set(item.itemId, { line: additions.at(-1)!, fields: ['name', 'geometry', 'stops', 'schedule', 'status', ...(updated.directionNote ? ['directionNote'] : []), ...(updated.routeNote ? ['routeNote'] : []), ...(updated.busCategory || updated.stopMode ? ['routeTags'] : [])] });
    } else if (item.kind === 'deleted') {
      const matches = item.before ? byFingerprint.get(item.before) : undefined;
      let index = matches?.[0];
      if (index === undefined || matches?.length !== 1) {
        const sameId = byId.get(line.id) ?? [];
        if (sameId.length === 1) index = sameId[0];
      }
      if (index === undefined) {
        // The direction is already absent from the published data, so the deletion is satisfied.
        const sameName = lines.some(existing => key(existing.name) === key(line.name));
        if (!sameName) continue;
      }
      if (index === undefined || changed.has(index) || deleted.has(index))
        throw new MergeConflict(`线路基准已变化或方向不明确（${line.name}），请重新打开线路后提交。`);
      deleted.add(index);
      const previous = lines[index];
      for (const stop of previous.via_stops ?? []) affectedStops.add(stopKey(stop));
    } else {
      for (const stop of via) affectedStops.add(stopKey(stop));
      const matches = item.before ? byFingerprint.get(item.before) : undefined;
      let index = matches?.[0];
      if (index === undefined || matches?.length !== 1) {
        const sameId = byId.get(line.id) ?? [];
        if (sameId.length === 1) index = sameId[0];
      }
      if (index === undefined || changed.has(index) || deleted.has(index))
        throw new MergeConflict(`线路基准已变化或方向不明确（${line.name}），请重新打开线路后提交。`);
      changed.add(index);
      const previous = lines[index];
      if (approval.mode === 'batch' && previous.suspended) continue;
      for (const stop of previous.via_stops ?? []) affectedStops.add(stopKey(stop));
      lines[index] = { ...updated, id: previous.id, communityAdded: previous.communityAdded };
      if (item.itemId) applied.set(item.itemId, { line: lines[index], fields: compareLine(previous, lines[index], previous.id).fields });
    }
  }
  const surviving = lines.filter((_, index) => !deleted.has(index));
  const merged = [
    ...surviving.filter(line => !line.communityAdded),
    ...additions.filter(line => !line.communityAdded),
    ...surviving.filter(line => line.communityAdded),
    ...additions.filter(line => line.communityAdded),
  ];
  const baseStops = new Map((base?.stops ?? []).map(stop => [stopKey(stop), stop]));
  const liveStops = new Map<string, { stop: CityDataset['stops'][number]; lines: Set<string> }>();
  for (const line of merged) {
    for (const stop of line.via_stops ?? []) {
      const id = stopKey(stop);
      const existing = baseStops.get(id);
      const entry = liveStops.get(id) ?? {
        stop: existing ?? { id: stop.id ?? '', name: stop.name, address: '', location: stop.location },
        lines: new Set<string>(),
      };
      entry.lines.add(line.name);
      liveStops.set(id, entry);
    }
  }
  const stops = [...liveStops.values()].map(({ stop, lines: lineNames }) => ({
    ...stop,
    address: [...lineNames].join('；'),
  }));
  const capturedAt = new Date(Math.max(approval.capturedAt, Date.parse(base?.capturedAt ?? '') || 0)).toISOString();
  return {
    schemaVersion: 1, city: base?.city ?? approval.city, scope: 'city', coverage: 'observed',
    retrievalComplete: base?.retrievalComplete ?? false, filtered: false, capturedAt,
    lines: merged, stops,
  };
}

export function mergeCrossCityMirror(
  base: CityDataset | null,
  targetCity: string,
  approval: Approval,
  items: Change[],
  targets = new Map<string, string>(),
): { dataset: CityDataset; changed: boolean } {
  const lines = [...(base?.lines ?? [])];
  const byFingerprint = new Map<string, number[]>();
  const byId = new Map<string, number[]>();
  const byRouteKey = new Map<string, number[]>();
  lines.forEach((line, index) => {
    const fp = hash(fingerprints(line));
    byFingerprint.set(fp, [...(byFingerprint.get(fp) ?? []), index]);
    byId.set(line.id, [...(byId.get(line.id) ?? []), index]);
    const rk = routeKey(line);
    byRouteKey.set(rk, [...(byRouteKey.get(rk) ?? []), index]);
  });

  const changed = new Set<number>();
  const deleted = new Set<number>();
  const additions: BusLine[] = [];
  let didChange = false;

  const findExisting = (line: BusLine, beforeHash?: string | null, collectedHash?: string | null): number | undefined => {
    for (const candidateHash of [beforeHash, collectedHash]) {
      if (!candidateHash) continue;
      const matches = byFingerprint.get(candidateHash);
      if (matches?.length === 1 && !changed.has(matches[0]) && !deleted.has(matches[0])) return matches[0];
    }
    const idMatches = byId.get(line.id);
    if (idMatches?.length === 1 && !changed.has(idMatches[0]) && !deleted.has(idMatches[0])) return idMatches[0];
    const rkMatches = byRouteKey.get(routeKey(line));
    if (rkMatches?.length === 1 && !changed.has(rkMatches[0]) && !deleted.has(rkMatches[0])) return rkMatches[0];
    return undefined;
  };

  for (const item of items) {
    const { collectedBase, ...line } = JSON.parse(item.line) as CollectedReplacement;
    const via = line.via_stops ?? [];
    const updated: BusLine = {
      ...line,
      city: base?.city ?? targetCity,
      start_stop: via[0]?.name,
      end_stop: via.at(-1)?.name,
    };
    const index = findExisting(line, item.before, collectedBase?.hash);
    if (item.itemId && item.kind !== 'deleted' && !(approval.mode === 'batch' && index !== undefined && lines[index].suspended)) {
      targets.set(item.itemId, index === undefined ? line.id : lines[index].id);
    }
    if (item.kind === 'deleted') {
      if (index !== undefined) {
        deleted.add(index);
        didChange = true;
      }
    } else if (item.kind === 'new') {
      if (index !== undefined) {
        changed.add(index);
        const previous = lines[index];
        lines[index] = { ...updated, id: previous.id, communityAdded: true };
      } else {
        additions.push({ ...updated, communityAdded: Boolean(collectedBase) || approval.mode !== 'batch' });
      }
      didChange = true;
    } else {
      if (index !== undefined) {
        changed.add(index);
        const previous = lines[index];
        if (approval.mode === 'batch' && previous.suspended) continue;
        lines[index] = { ...updated, id: previous.id, communityAdded: previous.communityAdded };
      } else {
        additions.push({ ...updated, communityAdded: true });
      }
      didChange = true;
    }
  }

  const surviving = lines.filter((_, index) => !deleted.has(index));
  const merged = [
    ...surviving.filter(line => !line.communityAdded),
    ...additions.filter(line => !line.communityAdded),
    ...surviving.filter(line => line.communityAdded),
    ...additions.filter(line => line.communityAdded),
  ];
  const baseStops = new Map((base?.stops ?? []).map(stop => [stopKey(stop), stop]));
  const liveStops = new Map<string, { stop: CityDataset['stops'][number]; lines: Set<string> }>();
  for (const line of merged) {
    for (const stop of line.via_stops ?? []) {
      const id = stopKey(stop);
      const existing = baseStops.get(id);
      const entry = liveStops.get(id) ?? {
        stop: existing ?? { id: stop.id ?? '', name: stop.name, address: '', location: stop.location },
        lines: new Set<string>(),
      };
      entry.lines.add(line.name);
      liveStops.set(id, entry);
    }
  }
  const stops = [...liveStops.values()].map(({ stop, lines: lineNames }) => ({
    ...stop,
    address: [...lineNames].join('；'),
  }));
  const capturedAt = new Date(Math.max(approval.capturedAt, Date.parse(base?.capturedAt ?? '') || 0)).toISOString();
  return {
    changed: didChange,
    dataset: {
      schemaVersion: 1, city: base?.city ?? targetCity, scope: 'city', coverage: 'observed',
      retrievalComplete: base?.retrievalComplete ?? false, filtered: false, capturedAt,
      lines: merged, stops,
    },
  };
}

export async function syncCrossCityMirrors(
  db: DatabaseSync,
  root: string,
  repo: string,
  approval: Approval,
  items: Change[],
  boundaries: CityBoundary[],
  backfillCity?: string,
): Promise<string[]> {
  if (!boundaries.length || !items.length || approval.mode === 'replace') return [];
  const primaryKey = cityDataKey(approval.city);
  const mirrors = new Map<string, { cityName: string; items: Change[] }>();
  for (const item of items) {
    let parsed: BusLine;
    try {
      parsed = JSON.parse(item.line) as BusLine;
    } catch {
      continue;
    }
    const endpointCities = resolveLineEndpointCities(parsed, boundaries);
    for (const cityName of endpointCities) {
      const cKey = cityDataKey(cityName);
      if (!cKey || cKey === primaryKey || (backfillCity && backfillCity !== cKey)) continue;
      const bucket = mirrors.get(cKey) ?? { cityName, items: [] };
      bucket.items.push(item);
      mirrors.set(cKey, bucket);
    }
  }
  if (!mirrors.size) return [];

  const read = async (path: string) => JSON.parse((await optionalRead(join(repo, path)))?.toString() ?? 'null');
  const sourcePrefix = `city-data/v2/${primaryKey}`;
  const source = await read(`${sourcePrefix}/contribution-latest.json`);
  const events = new Map<string, ReturnType<typeof verifyContributionFile>['events'][number]>();
  if (source?.contributions) {
    const wanted = new Set(items.filter(i => i.itemId && i.kind !== 'deleted')
      .map(i => createHash('sha256').update(approval.id + ':' + i.itemId).digest('hex')));
    await visitContributionChain(source, async reference => {
      if (!wanted.size) return undefined;
      const bytes = await optionalRead(join(repo, sourcePrefix, contributionPath(reference)));
      if (!bytes) throw Error('缺少来源城市贡献记录');
      for (const event of JSON.parse(bytes.toString()).events) if (wanted.delete(event.id)) events.set(event.id, event);
      return bytes;
    });
  }
  const eventFor = (item: Change) => events.get(createHash('sha256').update(approval.id + ':' + item.itemId).digest('hex'));
  const mirroredCities: string[] = [];

  for (const [extraKey, { cityName, items: mirrorItems }] of mirrors) {
    const extraPrefix = `city-data/v2/${extraKey}`;
    const extraLatest = await read(`${extraPrefix}/latest.json`);
    if (!extraLatest) continue;
    const extraMeta = await read(`${extraPrefix}/meta.json`);
    const prevReviewIds: string[] = Array.isArray(extraMeta?.routeReviewIds)
      ? extraMeta.routeReviewIds.filter((v: unknown): v is string => typeof v === 'string')
      : [];
    if (extraMeta?.routeReviewId === approval.id || prevReviewIds.includes(approval.id)) continue;

    const extraBase = await resolveCityStorage(extraLatest, name => read(`${extraPrefix}/${name}`),
      part => readNodeCityBvpkPart(part, async name => {
        const bytes = await optionalRead(join(repo, extraPrefix, name));
        if (!bytes) throw Error('City BVPK part is missing');
        return bytes;
      }), {
        readV2Br: m => readNodeCityV2BrFast(m, async file => {
          const bytes = await optionalRead(join(repo, extraPrefix, file));
          if (!bytes) throw Error('City V2 Brotli file is missing');
          return bytes;
        }),
      });
    const targets = new Map<string, string>();
    const changes = mirrorItems.map(item => {
      const event = eventFor(item);
      if (backfillCity && (!event || item.kind !== 'new')) throw Error('仅允许补录有署名的新增方向');
      if (!event) return item;
      const line = JSON.parse(item.line) as BusLine;
      // Historical ledgers can predate migration to stable direction IDs.
      if (!backfillCity || isDirectionId(event.directionId)) line.id = event.directionId;
      if (backfillCity && !isDirectionId(line.id)) throw Error('缺少已发布方向 ID');
      if (backfillCity && extraBase?.lines.some((l: BusLine) => l.id === line.id || routeKey(l) === routeKey(line))) {
        throw Error('目标方向已存在');
      }
      return { ...item, line: JSON.stringify(line) };
    });
    const { dataset: extraDataset, changed } = mergeCrossCityMirror(extraBase, extraBase?.city ?? cityName, approval, changes, targets);
    if (!changed) continue;

    const id = `${extraDataset.capturedAt.replace(/[:.]/g, '-')}-${hash(`${approval.id}:${extraKey}`).slice(0, 12)}`;
    const { files, manifest, directionIdByLegacyId } = packCityV2Snapshot(extraDataset, extraPrefix, id);
    const previous = await read(`${extraPrefix}/contribution-latest.json`)
      ?? (isCityV2BrManifest(extraLatest) ? extraLatest : cityBvpkManifest(extraLatest)) as SignedContributionManifest | null;
    if (previous?.contributions) {
      const ledger = await optionalRead(join(repo, extraPrefix, contributionPath(previous.contributions)));
      if (!ledger) throw Error('找不到跨市目标城市的上一版本贡献清单。');
      verifyContributionFile(previous, ledger);
    }
    const sources = routeMirrorSources(db);
    const credits = changes.flatMap(item => {
      const target = item.itemId && targets.get(item.itemId);
      const event = eventFor(item);
      if (!target || !event) return [];
      const directionId = directionIdByLegacyId.get(target) ?? target;
      sources.set.run(extraKey, directionId, approval.city);
      return [{ ...event, directionId }];
    });
    const { signed, content, receiptPath } = signContributionSnapshot(root, manifest, credits, previous?.contributions);
    try {
      await commitTokyoSnapshot(repo, [
        ...files,
        ...(content ? [{ path: `${extraPrefix}/${signed.contributions.path}`, content }] : []),
        { path: `${extraPrefix}/${receiptPath}`, content: JSON.stringify(signed) },
        { path: `${extraPrefix}/contribution-latest.json`, content: JSON.stringify(signed) },
        { path: `${extraPrefix}/latest.json`, content: JSON.stringify(signed) },
        { path: `${extraPrefix}/meta.json`, content: JSON.stringify({
          schemaVersion: 2, storage: CITY_V2_BR_STORAGE, city: extraDataset.city, capturedAt: extraDataset.capturedAt,
          expiresAt: cityDatasetExpiresAt(extraDataset), retrievalComplete: extraDataset.retrievalComplete,
          filtered: false, lineDirections: extraDataset.lines.length, stops: extraDataset.stops.length,
          snapshotId: id, routeReviewId: approval.id,
          routeReviewIds: [
            ...prevReviewIds.filter(rid => rid !== approval.id),
            ...(typeof extraMeta?.routeReviewId === 'string' && extraMeta.routeReviewId !== approval.id && !prevReviewIds.includes(extraMeta.routeReviewId) ? [extraMeta.routeReviewId] : []),
            approval.id,
          ].slice(-50),
        }) },
      ]);
      mirroredCities.push(extraDataset.city);
    } catch (error) {
      git(repo, 'reset', '--hard', 'HEAD');
      git(repo, 'clean', '-fd', '--', extraPrefix);
      throw error;
    }
  }
  return mirroredCities;
}

/** Called by the same worker that writes administrative uploads. New approvals are queued in the approval transaction. */
export async function drainRoutePublications(root: string, repo = join(root, 'snapshots'), publish = publishTokyoData,
  onProgress?: (phase: PublicationActivity['phase'], cities: string[]) => void) {
  const db = new DatabaseSync(join(root, 'route-edits.sqlite'));
  db.exec('PRAGMA busy_timeout=5000');
  try {
    const list = db.prepare(`SELECT o.id,o.city,o.mode,o.revision,d.publish_requested AS capturedAt FROM edit_orders o
      JOIN edit_submission_details d ON d.order_id=o.id
      WHERE o.state='approved' AND d.publish_requested IS NOT NULL ORDER BY d.publish_requested,o.id LIMIT 25`).all() as Approval[];
    const boundaries = loadNodeCityBoundaries();
    for (const approval of list) {
      const cities = [approval.city];
      onProgress?.('preparing', cities);
      const prefix = `city-data/v2/${cityDataKey(approval.city)}`;
      const read = async (path: string) => JSON.parse((await optionalRead(join(repo, path)))?.toString() ?? 'null');
      try {
        const metadata = await read(`${prefix}/meta.json`);
        const purgedRouteKeys = new Set<string>();
        let orderItems: Change[] = [];
        const prevReviewIds: string[] = Array.isArray(metadata?.routeReviewIds)
          ? metadata.routeReviewIds.filter((v: unknown): v is string => typeof v === 'string')
          : [];
        const alreadyCommitted = metadata?.routeReviewId === approval.id || prevReviewIds.includes(approval.id);
        if (!alreadyCommitted) {
          const applied = new Map<string, AppliedContribution>();
          const latest = await read(`${prefix}/latest.json`);
          let historical: ReturnType<typeof recordedContributions> = [];
          let dataset: CityDataset;
          if (approval.mode === 'replace') {
            const source = db.prepare('SELECT crs,bundle FROM edit_city_replacements WHERE order_id=?').get(approval.id) as
              { crs: ImportCrs | 'dataset-gz'; bundle: Uint8Array } | undefined;
            if (!source) throw new MergeConflict('覆盖文件已丢失，请重新上传。');
            const baseCity = typeof metadata?.city === 'string' && metadata.city.trim() ? metadata.city : approval.city;
            const baseCapturedAt = typeof metadata?.capturedAt === 'string' ? Date.parse(metadata.capturedAt) || 0 : 0;
            try {
              if (source.crs === 'dataset-gz') {
                const parsed = JSON.parse(gunzipSync(source.bundle).toString('utf8')) as CityDataset;
                if (parsed?.schemaVersion !== 1 || !Array.isArray(parsed.lines) || !parsed.lines.length || !Array.isArray(parsed.stops)) {
                  throw Error('Invalid packed city dataset');
                }
                dataset = {
                  ...parsed,
                  city: baseCity,
                  capturedAt: new Date(Math.max(approval.capturedAt, baseCapturedAt)).toISOString(),
                };
              } else {
                const bundleBytes = source.bundle as Uint8Array<ArrayBuffer>;
                dataset = await readCityImport(new Blob([bundleBytes]), 'bundle', baseCity, source.crs);
                dataset.capturedAt = new Date(Math.max(approval.capturedAt, baseCapturedAt)).toISOString();
              }
            } catch {
              throw new MergeConflict('无法读取 Bundle 中的线路，请检查文件和坐标系后重新上传。');
            }
          } else {
            const base = latest && await resolveCityStorage(latest, name => read(`${prefix}/${name}`),
              part => readNodeCityBvpkPart(part, async name => {
                const bytes = await optionalRead(join(repo, prefix, name));
                if (!bytes) throw Error('City BVPK part is missing');
                return bytes;
              }), {
                readV2Br: m => readNodeCityV2BrFast(m, async file => {
                  const bytes = await optionalRead(join(repo, prefix, file));
                  if (!bytes) throw Error('City V2 Brotli file is missing');
                  return bytes;
                }),
              });
            const items = db.prepare(`SELECT CASE WHEN r.target IS NOT NULL THEN 'modified' ELSE i.kind END AS kind,
              coalesce(r.before,i.before) AS before,i.line,i.item_id AS itemId FROM edit_items i
              LEFT JOIN edit_replacements r USING(order_id,item_id) WHERE i.order_id=? ORDER BY i.rowid`).all(approval.id) as Change[];
            orderItems = items;
            if (!items.length) throw new MergeConflict('没有可发布的线路。');
            if (base && !latest?.contributions) {
              historical = recordedContributions(db, approval.city, base.lines, Date.parse(base.capturedAt));
            }
            dataset = merge(base, approval, items, applied);
            const deletedKeys = new Set<string>();
            for (const item of items) {
              if (item.kind !== 'deleted') continue;
              try {
                const parsed = JSON.parse(item.line) as BusLine;
                const rk = ratingRouteKey(parsed?.name);
                if (rk) deletedKeys.add(rk);
              } catch { /* ignore malformed line */ }
            }
            if (deletedKeys.size) {
              const survivingKeys = new Set(dataset.lines.map(l => ratingRouteKey(l.name)).filter(Boolean));
              for (const rk of deletedKeys) {
                if (!survivingKeys.has(rk)) purgedRouteKeys.add(rk);
              }
            }
          }
          const id = `${dataset.capturedAt.replace(/[:.]/g, '-')}-${hash(approval.id).slice(0,12)}`;
          const { files, manifest, directionIdByLegacyId } = packCityV2Snapshot(dataset, prefix, id);
          const previous = await read(`${prefix}/contribution-latest.json`)
            ?? (isCityV2BrManifest(latest) ? latest : cityBvpkManifest(latest)) as SignedContributionManifest | null;
          if (previous?.contributions) {
            const ledger = await optionalRead(join(repo, prefix, contributionPath(previous.contributions)));
            if (!ledger) throw Error('找不到上一版本的贡献清单。');
            verifyContributionFile(previous, ledger);
            historical = [];
          }
          const contributionEvents = [
            ...historical, ...appliedContributions(db, approval.id, applied),
            ...reviewerContributionEvents(db, approval.id),
          ].map(event => ({
            ...event,
            directionId: directionIdByLegacyId.get(event.directionId) ?? event.directionId,
          }));
          const { signed, content, receiptPath } = signContributionSnapshot(root, manifest, contributionEvents, previous?.contributions);
          try {
            await commitTokyoSnapshot(repo, [
              ...files,
              ...(content ? [{ path: `${prefix}/${signed.contributions.path}`, content }] : []),
              { path: `${prefix}/${receiptPath}`, content: JSON.stringify(signed) },
              { path: `${prefix}/contribution-latest.json`, content: JSON.stringify(signed) },
              { path: `${prefix}/latest.json`, content: JSON.stringify(signed) },
              { path: `${prefix}/meta.json`, content: JSON.stringify({
                schemaVersion: 2, storage: CITY_V2_BR_STORAGE, city: dataset.city, capturedAt: dataset.capturedAt,
                expiresAt: cityDatasetExpiresAt(dataset), retrievalComplete: dataset.retrievalComplete,
                filtered: false, lineDirections: dataset.lines.length, stops: dataset.stops.length,
                snapshotId: id, routeReviewId: approval.id,
                routeReviewIds: [
                  ...prevReviewIds.filter(rid => rid !== approval.id),
                  ...(typeof metadata?.routeReviewId === 'string' && metadata.routeReviewId !== approval.id && !prevReviewIds.includes(metadata.routeReviewId) ? [metadata.routeReviewId] : []),
                  approval.id,
                ].slice(-50),
              }) },
            ]);
          } catch (error) {
            git(repo, 'reset', '--hard', 'HEAD');
            git(repo, 'clean', '-fd', '--', prefix);
            throw error;
          }
        }
        if (approval.mode !== 'replace') {
          if (!orderItems.length) {
            orderItems = db.prepare(`SELECT CASE WHEN r.target IS NOT NULL THEN 'modified' ELSE i.kind END AS kind,
              coalesce(r.before,i.before) AS before,i.line,i.item_id AS itemId FROM edit_items i
              LEFT JOIN edit_replacements r USING(order_id,item_id) WHERE i.order_id=? ORDER BY i.rowid`).all(approval.id) as Change[];
          }
          const mirrored = await syncCrossCityMirrors(db, root, repo, approval, orderItems, boundaries);
          for (const extra of mirrored) {
            if (!cities.includes(extra)) cities.push(extra);
          }
        }
        onProgress?.('publishing', cities);
        await publish(root);
        db.exec('BEGIN IMMEDIATE');
        try {
          const result = db.prepare("UPDATE edit_orders SET state='published',updated=? WHERE id=? AND state='approved'").run(Date.now(), approval.id);
          db.prepare('UPDATE edit_submission_details SET publication_error=NULL WHERE order_id=?').run(approval.id);
          if (result.changes) {
            clearPoolForOrder(db, approval);
            markResolvedAncestors(db, approval.id, Date.now());
          }
          if (purgedRouteKeys.size) {
            const cKey = cityDataKey(approval.city);
            for (const rk of purgedRouteKeys) {
              try {
                db.prepare('DELETE FROM route_comments WHERE city = ? AND route_key = ?').run(cKey, rk);
                db.prepare('DELETE FROM route_ratings WHERE city = ? AND route_key = ?').run(cKey, rk);
              } catch { /* tables may not exist in minimal test databases */ }
            }
          }
          if (approval.mode === 'replace') {
            db.prepare('DELETE FROM edit_city_replacements WHERE order_id=?').run(approval.id);
            db.prepare('INSERT OR IGNORE INTO edit_change_history(order_id,city,approved_at) VALUES(?,?,?)')
              .run(approval.id, approval.city, Date.now());
            db.prepare(`DELETE FROM edit_change_history WHERE city=? AND order_id NOT IN (
              SELECT order_id FROM edit_change_history WHERE city=? ORDER BY approved_at DESC,order_id DESC LIMIT 5
            )`).run(approval.city, approval.city);
          }
          db.exec('COMMIT');
        } catch (error) { db.exec('ROLLBACK'); throw error; }
      } catch (error) {
        if (!(error instanceof MergeConflict)) {
          db.prepare('UPDATE edit_submission_details SET publication_error=? WHERE order_id=?')
            .run('发布暂未完成，系统会重试。', approval.id);
          throw error;
        }
        db.exec('BEGIN IMMEDIATE');
        try {
          db.prepare("UPDATE edit_orders SET state='conflict',updated=? WHERE id=?").run(Date.now(), approval.id);
          db.prepare('UPDATE edit_submission_details SET publication_error=? WHERE order_id=?').run(error.message, approval.id);
          restoreSupersededOrders(db, approval.id, Date.now());
          db.prepare('DELETE FROM edit_pool WHERE order_id=?').run(approval.id);
          if (approval.mode === 'replace') db.prepare('DELETE FROM edit_city_replacements WHERE order_id=?').run(approval.id);
          db.prepare('DELETE FROM edit_change_history WHERE order_id=?').run(approval.id);
          db.exec('COMMIT');
        } catch (failure) { db.exec('ROLLBACK'); throw failure; }
      }
    }
  } finally { db.close(); }
}

export function hasPendingRoutePublications(root: string): boolean {
  try {
    const db = new DatabaseSync(join(root, 'route-edits.sqlite'), { readOnly: true });
    try {
      const row = db.prepare(`SELECT 1 FROM edit_orders o
        JOIN edit_submission_details d ON d.order_id=o.id
        WHERE o.state='approved' AND d.publish_requested IS NOT NULL LIMIT 1`).get();
      return Boolean(row);
    } finally { db.close(); }
  } catch { return false; }
}

export function markRoutePublicationPublished(root: string, approval: Pick<Approval, 'id' | 'city' | 'mode'>) {
  const db = new DatabaseSync(join(root, 'route-edits.sqlite'));
  db.exec('PRAGMA busy_timeout=5000');
  try {
    db.exec('BEGIN IMMEDIATE');
    try {
      const result = db.prepare("UPDATE edit_orders SET state='published',updated=? WHERE id=? AND state='approved'").run(Date.now(), approval.id);
      db.prepare('UPDATE edit_submission_details SET publication_error=NULL WHERE order_id=?').run(approval.id);
      if (result.changes) {
        clearPoolForOrder(db, approval);
        markResolvedAncestors(db, approval.id, Date.now());
      }
      if (approval.mode === 'replace') {
        db.prepare('DELETE FROM edit_city_replacements WHERE order_id=?').run(approval.id);
        db.prepare('INSERT OR IGNORE INTO edit_change_history(order_id,city,approved_at) VALUES(?,?,?)')
          .run(approval.id, approval.city, Date.now());
        db.prepare(`DELETE FROM edit_change_history WHERE city=? AND order_id NOT IN (
          SELECT order_id FROM edit_change_history WHERE city=? ORDER BY approved_at DESC,order_id DESC LIMIT 5
        )`).run(approval.city, approval.city);
      }
      db.exec('COMMIT');
    } catch (error) { db.exec('ROLLBACK'); throw error; }
  } finally { db.close(); }
}

/**
 * Prepare and commit pending approved edits to the git snapshot repository without
 * running tile publication in the same process, so the caller can let this worker
 * exit and reclaim 100% of its memory before spawning tile publication.
 */
export async function prepareRoutePublications(root: string, repo = join(root, 'snapshots'),
  onProgress?: (phase: PublicationActivity['phase'], cities: string[]) => void): Promise<Pick<Approval, 'id' | 'city' | 'mode'>[]> {
  const prepared: Pick<Approval, 'id' | 'city' | 'mode'>[] = [];
  const db = new DatabaseSync(join(root, 'route-edits.sqlite'));
  db.exec('PRAGMA busy_timeout=5000');
  try {
    const list = db.prepare(`SELECT o.id,o.city,o.mode,o.revision,d.publish_requested AS capturedAt FROM edit_orders o
      JOIN edit_submission_details d ON d.order_id=o.id
      WHERE o.state='approved' AND d.publish_requested IS NOT NULL ORDER BY d.publish_requested,o.id LIMIT 25`).all() as Approval[];
    const boundaries = loadNodeCityBoundaries();
    for (const approval of list) {
      const cities = [approval.city];
      onProgress?.('preparing', cities);
      const prefix = `city-data/v2/${cityDataKey(approval.city)}`;
      const read = async (path: string) => JSON.parse((await optionalRead(join(repo, path)))?.toString() ?? 'null');
      try {
        const metadata = await read(`${prefix}/meta.json`);
        const purgedRouteKeys = new Set<string>();
        let orderItems: Change[] = [];
        const prevReviewIds: string[] = Array.isArray(metadata?.routeReviewIds)
          ? metadata.routeReviewIds.filter((v: unknown): v is string => typeof v === 'string')
          : [];
        const alreadyCommitted = metadata?.routeReviewId === approval.id || prevReviewIds.includes(approval.id);
        if (!alreadyCommitted) {
          const applied = new Map<string, AppliedContribution>();
          const latest = await read(`${prefix}/latest.json`);
          let historical: ReturnType<typeof recordedContributions> = [];
          let dataset: CityDataset;
          if (approval.mode === 'replace') {
            const source = db.prepare('SELECT crs,bundle FROM edit_city_replacements WHERE order_id=?').get(approval.id) as
              { crs: ImportCrs | 'dataset-gz'; bundle: Uint8Array } | undefined;
            if (!source) throw new MergeConflict('覆盖文件已丢失，请重新上传。');
            const baseCity = typeof metadata?.city === 'string' && metadata.city.trim() ? metadata.city : approval.city;
            const baseCapturedAt = typeof metadata?.capturedAt === 'string' ? Date.parse(metadata.capturedAt) || 0 : 0;
            try {
              if (source.crs === 'dataset-gz') {
                const parsed = JSON.parse(gunzipSync(source.bundle).toString('utf8')) as CityDataset;
                if (parsed?.schemaVersion !== 1 || !Array.isArray(parsed.lines) || !parsed.lines.length || !Array.isArray(parsed.stops)) {
                  throw Error('Invalid packed city dataset');
                }
                dataset = {
                  ...parsed,
                  city: baseCity,
                  capturedAt: new Date(Math.max(approval.capturedAt, baseCapturedAt)).toISOString(),
                };
              } else {
                const bundleBytes = source.bundle as Uint8Array<ArrayBuffer>;
                dataset = await readCityImport(new Blob([bundleBytes]), 'bundle', baseCity, source.crs);
                dataset.capturedAt = new Date(Math.max(approval.capturedAt, baseCapturedAt)).toISOString();
              }
            } catch {
              throw new MergeConflict('无法读取 Bundle 中的线路，请检查文件和坐标系后重新上传。');
            }
          } else {
            const base = latest && await resolveCityStorage(latest, name => read(`${prefix}/${name}`),
              part => readNodeCityBvpkPart(part, async name => {
                const bytes = await optionalRead(join(repo, prefix, name));
                if (!bytes) throw Error('City BVPK part is missing');
                return bytes;
              }), {
                readV2Br: m => readNodeCityV2BrFast(m, async file => {
                  const bytes = await optionalRead(join(repo, prefix, file));
                  if (!bytes) throw Error('City V2 Brotli file is missing');
                  return bytes;
                }),
              });
            const items = db.prepare(`SELECT CASE WHEN r.target IS NOT NULL THEN 'modified' ELSE i.kind END AS kind,
              coalesce(r.before,i.before) AS before,i.line,i.item_id AS itemId FROM edit_items i
              LEFT JOIN edit_replacements r USING(order_id,item_id) WHERE i.order_id=? ORDER BY i.rowid`).all(approval.id) as Change[];
            orderItems = items;
            if (!items.length) throw new MergeConflict('没有可发布的线路。');
            if (base && !latest?.contributions) {
              historical = recordedContributions(db, approval.city, base.lines, Date.parse(base.capturedAt));
            }
            dataset = merge(base, approval, items, applied);
            const deletedKeys = new Set<string>();
            for (const item of items) {
              if (item.kind !== 'deleted') continue;
              try {
                const parsed = JSON.parse(item.line) as BusLine;
                const rk = ratingRouteKey(parsed?.name);
                if (rk) deletedKeys.add(rk);
              } catch { /* ignore malformed line */ }
            }
            if (deletedKeys.size) {
              const survivingKeys = new Set(dataset.lines.map(l => ratingRouteKey(l.name)).filter(Boolean));
              for (const rk of deletedKeys) {
                if (!survivingKeys.has(rk)) purgedRouteKeys.add(rk);
              }
            }
          }
          const id = `${dataset.capturedAt.replace(/[:.]/g, '-')}-${hash(approval.id).slice(0,12)}`;
          const { files, manifest, directionIdByLegacyId } = packCityV2Snapshot(dataset, prefix, id);
          const previous = await read(`${prefix}/contribution-latest.json`)
            ?? (isCityV2BrManifest(latest) ? latest : cityBvpkManifest(latest)) as SignedContributionManifest | null;
          if (previous?.contributions) {
            const ledger = await optionalRead(join(repo, prefix, contributionPath(previous.contributions)));
            if (!ledger) throw Error('找不到上一版本的贡献清单。');
            verifyContributionFile(previous, ledger);
            historical = [];
          }
          const contributionEvents = [
            ...historical, ...appliedContributions(db, approval.id, applied),
            ...reviewerContributionEvents(db, approval.id),
          ].map(event => ({
            ...event,
            directionId: directionIdByLegacyId.get(event.directionId) ?? event.directionId,
          }));
          const { signed, content, receiptPath } = signContributionSnapshot(root, manifest, contributionEvents, previous?.contributions);
          try {
            await commitTokyoSnapshot(repo, [
              ...files,
              ...(content ? [{ path: `${prefix}/${signed.contributions.path}`, content }] : []),
              { path: `${prefix}/${receiptPath}`, content: JSON.stringify(signed) },
              { path: `${prefix}/contribution-latest.json`, content: JSON.stringify(signed) },
              { path: `${prefix}/latest.json`, content: JSON.stringify(signed) },
              { path: `${prefix}/meta.json`, content: JSON.stringify({
                schemaVersion: 2, storage: CITY_V2_BR_STORAGE, city: dataset.city, capturedAt: dataset.capturedAt,
                expiresAt: cityDatasetExpiresAt(dataset), retrievalComplete: dataset.retrievalComplete,
                filtered: false, lineDirections: dataset.lines.length, stops: dataset.stops.length,
                snapshotId: id, routeReviewId: approval.id,
                routeReviewIds: [
                  ...prevReviewIds.filter(rid => rid !== approval.id),
                  ...(typeof metadata?.routeReviewId === 'string' && metadata.routeReviewId !== approval.id && !prevReviewIds.includes(metadata.routeReviewId) ? [metadata.routeReviewId] : []),
                  approval.id,
                ].slice(-50),
              }) },
            ]);
          } catch (error) {
            git(repo, 'reset', '--hard', 'HEAD');
            git(repo, 'clean', '-fd', '--', prefix);
            throw error;
          }
        }
        if (approval.mode !== 'replace') {
          if (!orderItems.length) {
            orderItems = db.prepare(`SELECT CASE WHEN r.target IS NOT NULL THEN 'modified' ELSE i.kind END AS kind,
              coalesce(r.before,i.before) AS before,i.line,i.item_id AS itemId FROM edit_items i
              LEFT JOIN edit_replacements r USING(order_id,item_id) WHERE i.order_id=? ORDER BY i.rowid`).all(approval.id) as Change[];
          }
          const mirrored = await syncCrossCityMirrors(db, root, repo, approval, orderItems, boundaries);
          for (const extra of mirrored) {
            if (!cities.includes(extra)) cities.push(extra);
          }
        }
        if (purgedRouteKeys.size) {
          const cKey = cityDataKey(approval.city);
          for (const rk of purgedRouteKeys) {
            try {
              db.prepare('DELETE FROM route_comments WHERE city = ? AND route_key = ?').run(cKey, rk);
              db.prepare('DELETE FROM route_ratings WHERE city = ? AND route_key = ?').run(cKey, rk);
            } catch { /* tables may not exist in minimal test databases */ }
          }
        }
        prepared.push({ id: approval.id, city: approval.city, mode: approval.mode });
      } catch (error) {
        if (!(error instanceof MergeConflict)) {
          db.prepare('UPDATE edit_submission_details SET publication_error=? WHERE order_id=?')
            .run('发布暂未完成，系统会重试。', approval.id);
          throw error;
        }
        db.exec('BEGIN IMMEDIATE');
        try {
          db.prepare("UPDATE edit_orders SET state='conflict',updated=? WHERE id=?").run(Date.now(), approval.id);
          db.prepare('UPDATE edit_submission_details SET publication_error=? WHERE order_id=?').run(error.message, approval.id);
          restoreSupersededOrders(db, approval.id, Date.now());
          db.prepare('DELETE FROM edit_pool WHERE order_id=?').run(approval.id);
          if (approval.mode === 'replace') db.prepare('DELETE FROM edit_city_replacements WHERE order_id=?').run(approval.id);
          db.prepare('DELETE FROM edit_change_history WHERE order_id=?').run(approval.id);
          db.exec('COMMIT');
        } catch (failure) { db.exec('ROLLBACK'); throw failure; }
      }
    }
  } finally { db.close(); }
  return prepared;
}

export async function backfillContributionSnapshots(root: string, repo = join(root, 'snapshots')) {
  const db = new DatabaseSync(join(root, 'route-edits.sqlite'), { readOnly: true });
  try {
    const cities = db.prepare("SELECT DISTINCT city FROM edit_orders WHERE state='published' AND mode!='replace' ORDER BY city")
      .all() as { city: string }[];
    const files: { path: string; content: Buffer | string }[] = [];
    for (const { city } of cities) {
      const prefix = `city-data/v2/${cityDataKey(city)}`;
      const ids = publishedDirectionIds(db, city);
      const read = async (path: string) => JSON.parse((await optionalRead(join(repo, prefix, path)))?.toString() ?? 'null');
      const history = await read('history.json');
      const paths = ['latest.json', ...(Array.isArray(history) ? history
        .filter(record => /^[\dTZ-]+-[a-f0-9]{12}$/.test(record.id)).map(record => `history/${record.id}.json`) : [])];
      for (const path of paths) {
        const pointer = await read(path);
        const manifest = cityBvpkManifest(pointer);
        if (!manifest || pointer.contributions) continue;
        const matching: BusLine[] = [];
        for (const part of manifest.parts) {
          if (!part.lineCount) continue;
          const bytes = await optionalRead(join(repo, prefix, cityBvpkPartPath(part)));
          if (!bytes) throw Error('找不到待核对的城市分片。');
          verifyNodeCityBvpkPart(part, bytes);
          const pack = await openNodeBvpk(bytes);
          pack.metadata.lines.forEach((line, index) => {
            if (ids.has(line.id)) matching.push(pack.route(index));
          });
        }
        const events = recordedContributions(db, city, matching, Date.parse(manifest.header.capturedAt));
        if (!events.length) continue;
        const { signed, content, receiptPath } = signContributionSnapshot(root, manifest, events);
        const receipt = JSON.stringify(signed);
        if (!content) throw Error('回补未生成贡献文件。');
        files.push({ path: `${prefix}/${signed.contributions.path}`, content },
          { path: `${prefix}/${receiptPath}`, content: receipt },
          { path: `${prefix}/${path}`, content: receipt });
        if (path === 'latest.json' && !await read('contribution-latest.json')) {
          files.push({ path: `${prefix}/contribution-latest.json`, content: receipt });
        }
        console.log(`${city} ${path}: ${events.length} verified historical contributions`);
      }
    }
    if (files.length) await commitTokyoSnapshot(repo, files);
    return files.length;
  } finally { db.close(); }
}

if (isScriptEntry(import.meta.url)) {
  const mode = process.argv[2];
  const offset = mode === 'prepare' || mode === 'backfill-contributions' ? 3 : 2;
  const root = resolve(process.argv[offset] || buslineDataRoot());
  const repo = resolve(process.argv[offset + 1] || join(root, 'snapshots'));
  await runScript(async () => {
    if (mode === 'backfill-contributions') {
      console.log(`Contribution backfill files: ${await backfillContributionSnapshots(root, repo)}`);
    } else if (mode === 'prepare') {
      const orders = await prepareRoutePublications(root, repo, (phase, cities) => {
        process.send?.({ type: 'progress', phase, cities });
      });
      process.send?.({ type: 'prepared', orders });
    } else {
      await drainRoutePublications(root, repo, publishTokyoData, (phase, cities) => {
        process.send?.({ type: 'progress', phase, cities });
      });
    }
  });
}
