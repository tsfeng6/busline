import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';

type KeyKind = 'web' | 'service';
type KeyRecord = { id: string; kind: KeyKind; label: string; apiKey: string; securityCode: string; active: number };
export const amapKeyFormat = /^[a-z0-9]{32}$/i;
export const isAmapKeyKind = (value: unknown): value is KeyKind => value === 'web' || value === 'service';

export class AmapKeyStore {
  constructor(private readonly db: DatabaseSync) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS amap_keys (
        id TEXT PRIMARY KEY, kind TEXT NOT NULL CHECK(kind IN ('web', 'service')),
        label TEXT NOT NULL, api_key TEXT NOT NULL, security_code TEXT NOT NULL,
        active INTEGER NOT NULL DEFAULT 0, UNIQUE(kind, api_key)
      );
      CREATE UNIQUE INDEX IF NOT EXISTS amap_keys_active_kind ON amap_keys(kind) WHERE active=1;
    `);
  }

  list() {
    return (this.db.prepare(`SELECT id, kind, label, api_key AS apiKey, active
      FROM amap_keys ORDER BY kind, active DESC, label, id`).all() as Omit<KeyRecord, 'securityCode'>[])
      .map(({ apiKey, active, ...row }) => ({ ...row, suffix: apiKey.slice(-4), active: active === 1 }));
  }

  active(kind: KeyKind) {
    return this.db.prepare(`SELECT id, kind, label, api_key AS apiKey, security_code AS securityCode, active
      FROM amap_keys WHERE kind=? AND active=1`).get(kind) as KeyRecord | undefined;
  }

  add(kind: KeyKind, label: string, apiKey: string, securityCode = '') {
    return this.db.prepare('INSERT OR IGNORE INTO amap_keys(id,kind,label,api_key,security_code) VALUES(?,?,?,?,?)')
      .run(randomUUID(), kind, label, apiKey, securityCode).changes > 0;
  }

  activate(kind: KeyKind, id: string | null) {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      if (id && !this.db.prepare('SELECT id FROM amap_keys WHERE kind=? AND id=?').get(kind, id)) {
        this.db.exec('ROLLBACK');
        return false;
      }
      this.db.prepare('UPDATE amap_keys SET active=0 WHERE kind=? AND active=1').run(kind);
      if (id) this.db.prepare('UPDATE amap_keys SET active=1 WHERE id=?').run(id);
      this.db.exec('COMMIT');
      return true;
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }

  remove(id: string) {
    return this.db.prepare('DELETE FROM amap_keys WHERE id=? AND active=0').run(id).changes > 0;
  }
}
