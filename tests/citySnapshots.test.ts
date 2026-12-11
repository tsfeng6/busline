import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  clearCityHistorySnapshots,
  deleteCitySnapshot,
  getCitySnapshotDetail,
  listCitySnapshots,
  restoreCitySnapshot,
} from '../src/server/citySnapshots';

test('city snapshot list, restore, delete and clear with unreferenced part GC', () => {
  const repo = mkdtempSync(join(tmpdir(), 'city-snapshots-test-'));
  try {
    const cityDir = join(repo, 'city-data', 'v1', '嘉兴');
    mkdirSync(join(cityDir, 'history'), { recursive: true });
    mkdirSync(join(cityDir, 'bvpk'), { recursive: true });
    mkdirSync(join(cityDir, 'parts', '2026-11-17-old'), { recursive: true });

    const shaActive = 'a'.repeat(64);
    const shaHist1 = 'b'.repeat(64);
    writeFileSync(join(cityDir, 'bvpk', `${shaActive}.bvpk`), 'active-bvpk-bytes');
    writeFileSync(join(cityDir, 'bvpk', `${shaHist1}.bvpk`), 'hist1-bvpk-bytes');
    writeFileSync(join(cityDir, 'parts', '2026-11-17-old', '0.json'), '{"lines":[],"stops":[]}');

    const latestManifest = {
      storage: 'city-bvpk1',
      snapshotId: '2026-12-06-new',
      parts: [{ sha256: shaActive, bytes: 17 }],
    };
    const hist1Manifest = {
      storage: 'city-bvpk1',
      snapshotId: '2026-12-01-mid',
      parts: [{ sha256: shaHist1, bytes: 16 }],
    };
    const hist2Manifest = {
      storage: 'city-parts1',
      parts: ['parts/2026-11-17-old/0.json'],
    };

    writeFileSync(join(cityDir, 'latest.json'), JSON.stringify(latestManifest));
    writeFileSync(join(cityDir, 'meta.json'), JSON.stringify({
      schemaVersion: 1,
      storage: 'city-bvpk1',
      city: '嘉兴市',
      capturedAt: '2026-12-06T15:43:39.962Z',
      lineDirections: 1442,
      stops: 15493,
      snapshotId: '2026-12-06-new',
    }));
    writeFileSync(join(cityDir, 'history', '2026-12-01-mid.json'), JSON.stringify(hist1Manifest));
    writeFileSync(join(cityDir, 'history', '2026-11-17-old.json'), JSON.stringify(hist2Manifest));
    writeFileSync(join(cityDir, 'history.json'), JSON.stringify([
      { id: '2026-12-01-mid', city: '嘉兴市', capturedAt: '2026-12-01T09:40:05.768Z', lineDirections: 1984, stops: 8924, promoted: true },
      { id: '2026-11-17-old', city: '嘉兴市', capturedAt: '2026-11-17T14:26:05.852Z', lineDirections: 1137, stops: 200, promoted: true },
    ]));

    // 1. List & detail
    const listed = listCitySnapshots(repo, '嘉兴', true);
    assert.equal(listed.length, 1);
    assert.equal(listed[0].historyCount, 2);
    assert.equal(listed[0].current?.lineDirections, 1442);

    const detail = getCitySnapshotDetail(repo, '嘉兴市');
    assert.ok(detail);
    assert.equal(detail.history.length, 2);

    // 2. Reject deleting active snapshot
    assert.throws(() => deleteCitySnapshot(repo, '嘉兴', '2026-12-06-new'), /不能删除当前线上/);

    // 3. Restore mid snapshot -> preserves previous active snapshot into history
    const restored = restoreCitySnapshot(repo, '嘉兴', '2026-12-01-mid');
    assert.equal(restored.snapshotId, '2026-12-01-mid');
    assert.equal(restored.lineDirections, 1984);
    assert.ok(existsSync(join(cityDir, 'history', '2026-12-06-new.json')));
    assert.equal(JSON.parse(readFileSync(join(cityDir, 'meta.json'), 'utf8')).snapshotId, '2026-12-01-mid');

    // 4. Delete oldest parts snapshot -> GC removes parts/2026-11-17-old
    const deleted = deleteCitySnapshot(repo, '嘉兴', '2026-11-17-old');
    assert.equal(deleted.deleted, 1);
    assert.equal(existsSync(join(cityDir, 'history', '2026-11-17-old.json')), false);
    assert.equal(existsSync(join(cityDir, 'parts', '2026-11-17-old')), false);
    assert.equal(existsSync(join(cityDir, 'bvpk', `${shaHist1}.bvpk`)), true);
    assert.equal(existsSync(join(cityDir, 'bvpk', `${shaActive}.bvpk`)), true);

    // 5. Clear all remaining non-active history -> removes 2026-12-06-new & its bvpk, keeps active 2026-12-01-mid
    const cleared = clearCityHistorySnapshots(repo, '嘉兴');
    assert.equal(cleared.deleted, 1);
    assert.equal(existsSync(join(cityDir, 'bvpk', `${shaActive}.bvpk`)), false);
    assert.equal(existsSync(join(cityDir, 'bvpk', `${shaHist1}.bvpk`)), true);
  } finally {
    rmSync(repo, { recursive: true, force: true });
  }
});
