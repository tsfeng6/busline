import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { validChallenge, challengeProvinces, type Challenge } from '../../utils/provinceChallenge';
import { fail } from './auth';

type Entry = { id?: string; revision?: number; kind: 'draft' | 'template'; title: string; config: Challenge };
export function challengeLibrary(db: DatabaseSync) {
  db.exec(`CREATE TABLE IF NOT EXISTS challenge_library(
 owner TEXT NOT NULL,id TEXT PRIMARY KEY,kind TEXT NOT NULL,title TEXT NOT NULL,
 revision INTEGER NOT NULL,updated INTEGER NOT NULL,config TEXT NOT NULL);
 CREATE INDEX IF NOT EXISTS challenge_library_owner ON challenge_library(owner,updated);`);
  const conflict = () => fail(409, '记录已更新或删除，请返回列表刷新后再试。');
  function remove(owner: string, id: string, revision: number, kind: string) {
    if (typeof id !== 'string' || !Number.isInteger(revision) || !['draft', 'template'].includes(kind))
      throw fail(400, '请选择有效记录。');
    if (
      !db.prepare('DELETE FROM challenge_library WHERE owner=? AND id=? AND revision=? AND kind=?').run(owner, id, revision, kind)
        .changes
    )
      throw conflict();
  }
  function save(owner: string, entry: Entry) {
    const { id, revision, kind, title, config: c } = entry ?? {};
    if (
      !['draft', 'template'].includes(kind) ||
      typeof title !== 'string' ||
      !title.trim() ||
      title.length > 48 ||
      typeof c?.name !== 'string' ||
      c.name.length > 48 ||
      !c.design ||
      !Number.isSafeInteger(c.start) ||
      !Number.isSafeInteger(c.end) ||
      !validChallenge({ ...c, name: '草稿', start: 1, end: 2 })
    )
      throw fail(400, '请检查题型、题库范围及阶段配置。');
    const provinces = challengeProvinces(c);
    const config = JSON.stringify({
      id: '',
      ended: false,
      name: c.name,
      labels: c.labels,
      type: c.type,
      province: provinces[0],
      provinces,
      modes: c.modes,
      design: c.design,
      start: c.start,
      end: c.end,
    });
    if (Buffer.byteLength(config) > 128 * 1024) throw fail(400, '配置过大，请精简线路名单。');
    const updated = Date.now();
    if (id !== undefined) {
      if (
        typeof id !== 'string' ||
        !Number.isInteger(revision) ||
        !db
          .prepare(
            'UPDATE challenge_library SET title=?,config=?,updated=?,revision=revision+1 WHERE owner=? AND id=? AND kind=? AND revision=?',
          )
          .run(title.trim(), config, updated, owner, id, kind, revision!).changes
      )
        throw conflict();
      return { id, revision: revision! + 1 };
    }
    if (Number(db.prepare('SELECT count(*) AS n FROM challenge_library WHERE owner=?').get(owner)?.n) >= 100)
      throw fail(400, '草稿与模板已达 100 条，请先清理。');
    const key = randomUUID();
    db.prepare('INSERT INTO challenge_library(owner,id,kind,title,revision,updated,config) VALUES(?,?,?,?,1,?,?)').run(
      owner,
      key,
      kind,
      title.trim(),
      updated,
      config,
    );
    return { id: key, revision: 1 };
  }
  function list(owner: string) {
    return db
      .prepare('SELECT id,kind,title,revision,updated,config FROM challenge_library WHERE owner=? ORDER BY updated DESC')
      .all(owner)
      .map((row) => ({ ...row, config: JSON.parse(String(row.config)) }));
  }
  return { save, remove, list };
}
