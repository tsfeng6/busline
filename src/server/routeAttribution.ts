import { routeMirrorSources } from './routeMirrorSource';
import { cityDataKey } from '../utils/cityDataset';
import type { DatabaseSync } from 'node:sqlite';
import { isDirectionId } from '../utils/buslineIds';
import { routeName } from '../utils/localTransit';
import type { BusLine } from '../types';
import type { RouteDataSource } from '../utils/routeEditClient';
import { accountBackendUrl } from '../utils/accountBackend';
import { fingerprints, type RouteEditBaseline } from './routeEditBaseline';

type Profile = { name?: string; avatarUrl?: string };

export function contributorProfiles(env: NodeJS.ProcessEnv) {
  const local = env.BUSLINE_LOCAL_ACCOUNTS === 'true';
  const origin = accountBackendUrl(env.SUPABASE_URL, local);
  const key = env.ROUTE_DIRECTORY_SECRET || env.SUPABASE_SERVICE_ROLE_KEY;
  const cache = new Map<string, { expires: number; profile: Promise<Profile> }>();
  const read = async (id: string): Promise<Profile> => {
    if (!origin || !key) return {};
    const params = new URLSearchParams({ id: 'eq.' + id, select: 'display_name,avatar_path,avatar_url', limit: '1' });
    const response = await fetch(`${origin}/rest/v1/game_profiles?${params}`, {
      headers: { apikey: key, ...(key.startsWith('eyJ') ? { Authorization: 'Bearer ' + key } : {}) },
      redirect: 'error', signal: AbortSignal.timeout(2500),
    });
    if (!response.ok) return {};
    const [profile] = await response.json();
    if (!profile) return {};
    let avatarUrl: string | undefined;
    if (profile.avatar_path === id + '/avatar.webp' || profile.avatar_path === id + '/avatar.jpeg') {
      const gateway = local ? '/account-gateway' : origin;
      avatarUrl = `${gateway}/storage/v1/object/public/game-avatars/${profile.avatar_path}`;
    } else if (typeof profile.avatar_url === 'string' && /^https:\/\/(?:[\w-]+\.)*qlogo\.cn\//i.test(profile.avatar_url)) {
      avatarUrl = profile.avatar_url;
    }
    return { name: typeof profile.display_name === 'string' ? profile.display_name.trim().slice(0, 60) : undefined, avatarUrl };
  };
  return (id: string): Promise<Profile> => {
    const cached = cache.get(id);
    if (cached && cached.expires > Date.now()) return cached.profile;
    const entry = { expires: Date.now() + 120_000, profile: read(id).catch(() => ({})) };
    cache.delete(id);
    cache.set(id, entry);
    if (cache.size > 256) cache.delete(cache.keys().next().value!);
    return entry.profile;
  };
}

export function createRouteAttribution(db: DatabaseSync, baseline: RouteEditBaseline, env: NodeJS.ProcessEnv) {
  // Search by published city and exact direction name before reading a city snapshot.
  db.exec("CREATE INDEX IF NOT EXISTS edit_attribution_name ON edit_items(name,order_id) WHERE kind IN ('modified','new')");
  const candidates = `
    FROM edit_items i JOIN edit_orders o ON o.id=i.order_id
    JOIN edit_users u ON u.id=o.author LEFT JOIN edit_submission_details d ON d.order_id=o.id
    WHERE o.city=? AND (i.name=? OR (i.name>=? AND i.name<?) OR (i.name>=? AND i.name<?)) AND o.state='published' AND i.kind IN ('modified','new')
      AND o.updated > coalesce((SELECT max(updated) FROM edit_orders WHERE city=o.city AND mode='replace' AND state='published'),0)
  `;
  const mirrors = routeMirrorSources(db);
  const origin = (city: string, id: string) => mirrors.lookup.get(cityDataKey(city), id)?.origin;
  const hasSubmission = db.prepare('SELECT 1 ' + candidates + ' LIMIT 1');
  const submissions = db.prepare('SELECT i.line,o.author,o.updated,d.author_name AS submittedName,u.nickname ' + candidates +
    ' ORDER BY o.updated DESC,o.created DESC,o.id DESC,i.rowid DESC');
  db.exec(`CREATE TABLE IF NOT EXISTS route_amap_attribution_overrides (
    city TEXT NOT NULL, line_id TEXT NOT NULL, through INTEGER NOT NULL,
    PRIMARY KEY(city,line_id)
  ) WITHOUT ROWID`);
  const override = db.prepare('SELECT through FROM route_amap_attribution_overrides WHERE city=? AND line_id=?');
  const profile = contributorProfiles(env);
  const mapBase = { type: 'map_base' } as const;
  type Hashes = ReturnType<typeof fingerprints>;
  // V2 stores notes and classification on the route, not on each direction.
  const sameDirection = (a: Hashes, b: Hashes) => a.geometry === b.geometry &&
    a.stops === b.stops && a.schedule === b.schedule && a.status === b.status;
  const params = (city: string, name: string) =>
    [city, name, name+'(', name+')', name+'（', name+'）'];
  const nameKey = (name: string) => name.normalize('NFKC').replace(/\s+/g, '').toLowerCase();

  function lookup(city: string, id: string, name: string, current: Hashes, uniqueName: boolean) {
    const v2 = isDirectionId(id);
    const mirror = origin(city, id);
    for (const sourceCity of mirror ? [city, String(mirror)] : [city]) {
      for (const row of submissions.iterate(...params(sourceCity, name))) {
        const proposal = JSON.parse(String(row.line)) as BusLine;
        if (proposal.name !== name && (!v2 || routeName(proposal.name) !== name)) continue;
        const hashes = fingerprints(proposal);
        const migrated = v2 && !isDirectionId(proposal.id);
        if (v2) {
          if ((!migrated && proposal.id !== id) || !sameDirection(hashes, current)) continue;
        } else if ((!uniqueName && proposal.id !== id) || JSON.stringify(hashes) !== JSON.stringify(current)) continue;
        for (const lineId of new Set([id, proposal.id])) {
          const through = override.get(city, lineId)?.through;
          if (through !== undefined && Number(row.updated) <= Number(through)) return undefined;
        }
        return { updatedAt: Number(row.updated), author: String(row.author), name: String(row.nickname || row.submittedName || '线路贡献者'), migrated };
      }
    }
  }
  function collected(catalog: Awaited<ReturnType<RouteEditBaseline['get']>>, target: string) {
    const entry = catalog.byTarget.get(target);
    if (!entry?.hashes) throw Object.assign(Error('原线路已变化，请重新打开。'), { status: 409 });
    const siblings = catalog.byName.get(nameKey(entry.name)) ?? [];
    const match = lookup(catalog.city, entry.id, entry.name, entry.hashes, siblings.length === 1);
    return !match || (match.migrated && siblings.some(other => other !== entry &&
      (!other.hashes || sameDirection(other.hashes, entry.hashes!))));
  }
  const source = async (city: string, id: string, name: string): Promise<RouteDataSource> => {
    if (!hasSubmission.get(...params(city, name)) && !origin(city, id)) return mapBase;
    const catalog = await baseline.get(city, { needHashes: false });
    const current = await baseline.publishedDirection(catalog, id, name);
    if (!current?.line) return mapBase;
    const line = current.line;
    const hashes = fingerprints(line);
    const contributor = lookup(city, line.id, line.name, hashes, current.uniqueName);
    // Legacy IDs may have been discarded. Refuse a content match shared by two directions.
    if (contributor?.migrated && !current.uniqueName) {
      for (const other of catalog.byName.get(nameKey(line.name)) ?? []) {
        if (other.id === line.id) continue;
        const sibling = other.hashes ?? fingerprints((await catalog.readPart(other.part)).lines[other.index]);
        if (sameDirection(sibling, hashes)) return mapBase;
      }
    }
    if (!contributor) return mapBase;
    const publicProfile = await profile(contributor.author);
    return { type: 'contributor', updatedAt: contributor.updatedAt, name: publicProfile.name || contributor.name, avatarUrl: publicProfile.avatarUrl };
  };
  return Object.assign(source, { collected });
}
