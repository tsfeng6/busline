import type { DatabaseSync } from 'node:sqlite';

export function routeMirrorSources(db: DatabaseSync) {
  db.exec(`CREATE TABLE IF NOT EXISTS route_mirror_sources (
    city TEXT NOT NULL, direction TEXT NOT NULL, origin TEXT NOT NULL,
    PRIMARY KEY(city,direction)
  ) WITHOUT ROWID`);
  return {
    lookup: db.prepare('SELECT origin FROM route_mirror_sources WHERE city=? AND direction=?'),
    set: db.prepare('INSERT OR REPLACE INTO route_mirror_sources(city,direction,origin) VALUES(?,?,?)'),
  };
}
