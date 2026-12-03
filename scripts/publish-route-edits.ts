import { createHash } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { join } from 'node:path';
import { fingerprints } from '../src/server/routeEditBaseline';
import type { BusLine } from '../src/types';
import { cityDataKey, cityDatasetExpiresAt, type CityDataset } from '../src/utils/cityDataset';
import { CITY_BVPK_FORMAT, resolveCityStorage } from '../src/utils/cityBvpk';
import { lineBaseIdentity } from '../src/utils/lineIdentity';
import { packCitySnapshot, readNodeCityBvpkPart } from './city-bvpk-files';
import { commitTokyoSnapshot, git, optionalRead, publishTokyoData } from './tokyo-city-data';

type Approval = { id: string; city: string; mode: string; revision: string; capturedAt: number };
type Change = { kind: 'new' | 'modified'; before: string | null; line: string };
const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const key = (value: string) => value.normalize('NFKC').replace(/\s+/g, '').toLowerCase();
const stopKey = (stop: CityDataset['stops'][number]) => `${key(stop.name)}:${stop.location.lng.toFixed(6)},${stop.location.lat.toFixed(6)}`;
class MergeConflict extends Error {}

function merge(base: CityDataset | null, approval: Approval, items: Change[]): CityDataset {
  const lines = [...(base?.lines ?? [])];
  const byFingerprint = new Map<string, number[]>();
  const existingNames = new Set<string>();
  lines.forEach((line, index) => {
    const fingerprint = hash(fingerprints(line));
    byFingerprint.set(fingerprint, [...(byFingerprint.get(fingerprint) ?? []), index]);
    existingNames.add(lineBaseIdentity(line.name));
  });
  const ids = new Set(lines.map(line => line.id));
  const names = new Set(lines.map(line => key(line.name)));
  const changed = new Set<number>();
  const affectedStops = new Set<string>();
  const additions: BusLine[] = [];
  for (const item of items) {
    const line = JSON.parse(item.line) as BusLine;
    const via = line.via_stops ?? [];
    const updated: BusLine = { ...line, city: base?.city ?? approval.city, start_stop: via[0]?.name, end_stop: via.at(-1)?.name };
    for (const stop of via) affectedStops.add(stopKey(stop));
    if (item.kind === 'new') {
      if (names.has(key(line.name)) || existingNames.has(lineBaseIdentity(line.name)) || ids.has(line.id))
        throw new MergeConflict(`已有同名线路或方向（${line.name}），请重新核对后提交。`);
      ids.add(line.id);
      names.add(key(line.name));
      additions.push({ ...updated, communityAdded: approval.mode !== 'batch' });
    } else {
      const matches = item.before ? byFingerprint.get(item.before) : undefined;
      const index = matches?.[0];
      if (index === undefined || matches?.length !== 1 || changed.has(index))
        throw new MergeConflict(`线路基准已变化或方向不明确（${line.name}），请重新打开线路后提交。`);
      changed.add(index);
      const previous = lines[index];
      for (const stop of previous.via_stops ?? []) affectedStops.add(stopKey(stop));
      lines[index] = { ...updated, id: previous.id, communityAdded: previous.communityAdded };
    }
  }
  const merged = [
    ...lines.filter(line => !line.communityAdded),
    ...additions.filter(line => !line.communityAdded),
    ...lines.filter(line => line.communityAdded),
    ...additions.filter(line => line.communityAdded),
  ];
  const stops = new Map((base?.stops ?? []).map(stop => [stopKey(stop), stop]));
  const updatedStops = new Map<string, { stop: CityDataset['stops'][number]; lines: Set<string> }>();
  for (const line of merged) {
    for (const stop of line.via_stops ?? []) {
      const id = stopKey(stop);
      if (!affectedStops.has(id)) continue;
      const entry = updatedStops.get(id) ?? { stop: stops.get(id) ?? stop, lines: new Set<string>() };
      entry.lines.add(line.name);
      updatedStops.set(id, entry);
    }
  }
  for (const id of affectedStops) {
    const entry = updatedStops.get(id);
    if (entry) stops.set(id, { ...entry.stop, address: [...entry.lines].join('；') });
    else stops.delete(id);
  }
  const capturedAt = new Date(Math.max(approval.capturedAt, Date.parse(base?.capturedAt ?? '') || 0)).toISOString();
  return {
    schemaVersion: 1, city: base?.city ?? approval.city, scope: 'city', coverage: 'observed',
    retrievalComplete: base?.retrievalComplete ?? false, filtered: false, capturedAt,
    lines: merged, stops: [...stops.values()],
  };
}

/** Called by the same worker that writes administrative uploads. New approvals are queued in the approval transaction. */
export async function drainRoutePublications(root: string, repo = join(root, 'snapshots'), publish = publishTokyoData) {
  const db = new DatabaseSync(join(root, 'route-edits.sqlite'));
  db.exec('PRAGMA busy_timeout=5000');
  try {
    const list = db.prepare(`SELECT o.id,o.city,o.mode,o.revision,d.publish_requested AS capturedAt FROM edit_orders o
      JOIN edit_submission_details d ON d.order_id=o.id
      WHERE o.state='approved' AND d.publish_requested IS NOT NULL ORDER BY d.publish_requested,o.id LIMIT 25`).all() as Approval[];
    for (const approval of list) {
      const prefix = `city-data/v1/${cityDataKey(approval.city)}`;
      const read = async (path: string) => JSON.parse((await optionalRead(join(repo, path)))?.toString() ?? 'null');
      try {
        const metadata = await read(`${prefix}/meta.json`);
        if (metadata?.routeReviewId !== approval.id) {
          const latest = await read(`${prefix}/latest.json`);
          const base = latest && await resolveCityStorage(latest, name => read(`${prefix}/${name}`),
            part => readNodeCityBvpkPart(part, async name => {
              const bytes = await optionalRead(join(repo, prefix, name));
              if (!bytes) throw Error('City BVPK part is missing');
              return bytes;
            }));
          const items = db.prepare('SELECT kind,before,line FROM edit_items WHERE order_id=? ORDER BY rowid').all(approval.id) as Change[];
          if (!items.length) throw new MergeConflict('没有可发布的线路。');
          const dataset = merge(base, approval, items);
          const id = `${dataset.capturedAt.replace(/[:.]/g, '-')}-${hash(approval.id).slice(0,12)}`;
          const { files, manifest } = await packCitySnapshot(dataset, prefix, id);
          try {
            await commitTokyoSnapshot(repo, [
              ...files,
              { path: `${prefix}/latest.json`, content: JSON.stringify(manifest) },
              { path: `${prefix}/meta.json`, content: JSON.stringify({
                schemaVersion: 1, storage: CITY_BVPK_FORMAT, city: dataset.city, capturedAt: dataset.capturedAt,
                expiresAt: cityDatasetExpiresAt(dataset), retrievalComplete: dataset.retrievalComplete,
                filtered: false, lineDirections: dataset.lines.length, stops: dataset.stops.length,
                snapshotId: id, routeReviewId: approval.id,
              }) },
            ]);
          } catch (error) {
            git(repo, 'reset', '--hard', 'HEAD');
            git(repo, 'clean', '-fd', '--', prefix);
            throw error;
          }
        }
        await publish(root);
        db.exec('BEGIN IMMEDIATE');
        try {
          db.prepare("UPDATE edit_orders SET state='published',updated=? WHERE id=? AND state='approved'").run(Date.now(), approval.id);
          db.prepare('UPDATE edit_submission_details SET publication_error=NULL WHERE order_id=?').run(approval.id);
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
          db.prepare('DELETE FROM edit_change_history WHERE order_id=?').run(approval.id);
          db.exec('COMMIT');
        } catch (failure) { db.exec('ROLLBACK'); throw failure; }
      }
    }
  } finally { db.close(); }
}
