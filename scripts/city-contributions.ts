import { createHash, createPrivateKey, createPublicKey, generateKeyPairSync, sign, verify } from 'node:crypto';
import { closeSync, linkSync, mkdtempSync, openSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import type { BusLine } from '../src/types';
import type { CityBvpkManifest } from '../src/utils/cityBvpk';
import type { CityV2BrManifest } from '../src/utils/cityDatasetV2';
import { cityDataKey } from '../src/utils/cityDataset';
import { lineHash } from '../src/server/routeEditBaseline';

const sha256 = (value: string | Uint8Array) => createHash('sha256').update(value).digest('hex');
const license = 'Contributors retain the rights they hold. Publication on Busline does not grant a reuse or redistribution license. Upstream terms may also apply.';

type LedgerReference = { path: string; sha256: string };
export type SignedContributionManifest = (CityBvpkManifest | CityV2BrManifest) & {
  contributions: LedgerReference & { publicKey: string; signature: string };
};
type Event = {
  id: string;
  directionId: string;
  directionName: string;
  directionDigest: string;
  operation: 'new' | 'modified' | 'review';
  fields: string[];
  contributor: string;
  source: string;
  agreementVersion?: string;
  publicationRequestedAt: string;
  matchedHistoricalRecord?: true;
  firstRecordedIn?: string;
  role?: 'author' | 'reviewer';
};
export type AppliedContribution = { line: BusLine; fields: string[] };
type Entry = {
  orderId: string; itemId: string; kind: string; before: string | null; line: string;
  fields: string; contributor: string | null; source?: string; version?: string; requestedAt: number;
};

export function contributionKey(root: string) {
  const target = join(root, 'contribution-signing.pem');
  try { return createPrivateKey(readFileSync(target)); }
  catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; }
  const generated = mkdtempSync(join(root, '.contribution-key-'));
  try {
    const key = generateKeyPairSync('ed25519').privateKey;
    const temp = join(generated, 'signing.pem');
    const fd = openSync(temp, 'wx', 0o600);
    try { writeFileSync(fd, key.export({ format: 'pem', type: 'pkcs8' })); }
    finally { closeSync(fd); }
    try { linkSync(temp, target); }
    catch (error) { if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error; }
    return createPrivateKey(readFileSync(target));
  } finally { rmSync(generated, { recursive: true, force: true }); }
}

function signingPayload(manifest: SignedContributionManifest) {
  const { contributions: { path, sha256, publicKey }, ...data } = manifest;
  return Buffer.from(JSON.stringify({ ...data, contributions: { path, sha256, publicKey } }));
}

export function contributionPath({ path, sha256: digest }: LedgerReference) {
  if (!/^[a-f0-9]{64}$/.test(digest) || path !== `contributions/${digest}.json`) {
    throw Error('贡献清单路径无效。');
  }
  return path;
}

const manifestCity = (manifest: CityBvpkManifest | CityV2BrManifest) => ('header' in manifest ? manifest.header.city : manifest.city);

export function verifyContributionFile(manifest: SignedContributionManifest, content: Buffer) {
  const { publicKey, signature } = manifest.contributions;
  const ledger = decodeLedger(manifest.contributions, manifestCity(manifest), content);
  const key = createPublicKey({ key: Buffer.from(publicKey, 'base64'), type: 'spki', format: 'der' });
  if (key.asymmetricKeyType !== 'ed25519' || !verify(null, signingPayload(manifest), key, Buffer.from(signature, 'base64'))) {
    throw Error('贡献清单签名无效。');
  }
  return ledger;
}

function decodeLedger(reference: LedgerReference, city: string, content: Buffer) {
  contributionPath(reference);
  if (sha256(content) !== reference.sha256) throw Error('贡献清单摘要无效。');
  const ledger = JSON.parse(content.toString()) as { city: string; previous?: LedgerReference; events: Event[] };
  if (cityDataKey(ledger.city) !== cityDataKey(city) || !Array.isArray(ledger.events)) throw Error('贡献清单与城市快照不匹配。');
  if (ledger.previous) contributionPath(ledger.previous);
  return ledger;
}

export async function visitContributionChain(manifest: SignedContributionManifest,
  visit: (reference: LedgerReference) => Promise<Buffer | undefined>) {
  let reference: LedgerReference | undefined = manifest.contributions;
  let head = true;
  const seen = new Set<string>();
  while (reference) {
    const path = contributionPath(reference);
    if (seen.has(path)) throw Error('贡献清单链接重复。');
    seen.add(path);
    const bytes = await visit(reference);
    if (!bytes) return;
    const ledger: { previous?: LedgerReference } = head ? verifyContributionFile(manifest, bytes) : decodeLedger(reference, manifestCity(manifest), bytes);
    reference = ledger.previous;
    head = false;
  }
}

function toEvent(row: Entry, line: BusLine, historical = false, fields = JSON.parse(row.fields) as string[]): Event {
  return {
    id: sha256(`${row.orderId}:${row.itemId}`), directionId: line.id, directionName: line.name,
    directionDigest: lineHash(JSON.parse(row.line)),
    operation: row.kind === 'new' ? 'new' : 'modified', fields,
    contributor: row.contributor || '社区贡献者', source: row.source || 'unknown',
    agreementVersion: row.version || undefined, publicationRequestedAt: new Date(row.requestedAt).toISOString(),
    role: 'author',
    ...(historical ? { matchedHistoricalRecord: true } : {}),
  };
}

export function reviewerContributionEvents(db: DatabaseSync, orderId: string): Event[] {
  if (!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='edit_reviewer_contributions'").get()) return [];
  const row = db.prepare(`SELECT o.id,o.reviewer,o.updated,d.reviewer_name,rc.version,
    coalesce(u.nickname,d.reviewer_name,'审核贡献者') AS contributor
    FROM edit_orders o
    LEFT JOIN edit_submission_details d ON d.order_id=o.id
    LEFT JOIN edit_reviewer_contributions rc ON rc.reviewer=o.reviewer
    LEFT JOIN edit_users u ON u.id=o.reviewer
    WHERE o.id=? AND o.state='published' AND o.reviewer IS NOT NULL AND rc.version IS NOT NULL`).get(orderId) as
    { id: string; reviewer: string; updated: number; version: string; contributor: string } | undefined;
  if (!row) return [];
  return [{
    id: sha256(`${row.id}:reviewer:${row.reviewer}`), directionId: '', directionName: '', directionDigest: '',
    operation: 'review', fields: [], contributor: row.contributor, source: 'internal-review',
    agreementVersion: row.version, publicationRequestedAt: new Date(Number(row.updated)).toISOString(),
    role: 'reviewer',
  }];
}

function entries(db: DatabaseSync, orderCondition: string, params: string[]) {
  const hasConsentTable = db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='edit_contributions'").get();
  const joinConsent = hasConsentTable ? 'LEFT JOIN edit_contributions c ON c.order_id=o.id' : '';
  return db.prepare(`SELECT o.id AS orderId,i.item_id AS itemId, CASE WHEN r.target IS NOT NULL THEN 'modified' ELSE i.kind END AS kind,
    coalesce(r.before,i.before) AS before,i.line,i.fields,
    d.author_name AS contributor, coalesce(d.publish_requested,o.updated) AS requestedAt
    ${hasConsentTable ? ',c.source,c.version' : ''}
    FROM edit_orders o JOIN edit_items i ON i.order_id=o.id
    LEFT JOIN edit_submission_details d ON d.order_id=o.id
    LEFT JOIN edit_replacements r ON r.order_id=i.order_id AND r.item_id=i.item_id ${joinConsent}
    WHERE i.kind IN ('new','modified') AND ${orderCondition}
    ORDER BY requestedAt,o.id,i.rowid`).all(...params) as Entry[];
}

export function publishedDirectionIds(db: DatabaseSync, city: string) {
  return new Set(entries(db, "o.city=? AND o.state='published'", [city]).map(row => (JSON.parse(row.line) as BusLine).id));
}

export function recordedContributions(db: DatabaseSync, city: string, lines: BusLine[], before: number) {
  const byId = new Map<string, BusLine | null>();
  for (const line of lines) byId.set(line.id, byId.has(line.id) ? null : line);
  const lastReplacement = db.prepare(`SELECT max(d.publish_requested) AS at FROM edit_orders o
    JOIN edit_submission_details d ON d.order_id=o.id
    WHERE o.city=? AND o.mode='replace' AND o.state='published' AND d.publish_requested<=?`).get(city, before)?.at;
  return entries(db, "o.city=? AND o.state='published'", [city]).flatMap(row => {
    if (row.requestedAt > before || row.requestedAt <= Number(lastReplacement ?? 0)) return [];
    const submitted = JSON.parse(row.line) as BusLine;
    const current = byId.get(submitted.id);
    return current && lineHash(current) === lineHash(submitted) ? [toEvent(row, current, true)] : [];
  });
}

export function appliedContributions(db: DatabaseSync, orderId: string, applied: ReadonlyMap<string, AppliedContribution>) {
  const rows = entries(db, `o.id IN (WITH RECURSIVE related(id) AS (
    SELECT ? UNION SELECT parent.id FROM edit_orders parent JOIN related child ON parent.superseded_by=child.id
    WHERE parent.state='merged') SELECT id FROM related)`, [orderId]);
  const byHash = new Map<string, Entry[]>();
  for (const row of rows) {
    if (row.orderId === orderId) continue;
    const hash = lineHash(JSON.parse(row.line));
    byHash.set(hash, [...(byHash.get(hash) ?? []), row]);
  }
  return rows.flatMap(row => {
    const change = row.orderId === orderId && applied.get(row.itemId);
    if (!change) return [];
    const { line, fields } = change;
    const chain = [toEvent(row, line, false, fields)];
    const seen = new Set<string>();
    for (let previous = row.before; previous && !seen.has(previous);) {
      seen.add(previous);
      const candidates = byHash.get(previous)?.filter(candidate => (JSON.parse(candidate.line) as BusLine).id === line.id);
      if (candidates?.length !== 1) break;
      chain.unshift(toEvent(candidates[0], line));
      previous = candidates[0].before;
    }
    return chain;
  });
}

export function signContributionSnapshot(root: string, manifest: CityBvpkManifest | CityV2BrManifest, events: Event[], previous?: LedgerReference) {
  const prior = previous && { path: previous.path, sha256: previous.sha256 };
  if (prior) contributionPath(prior);
  const distinct = [...new Map(events.map(event => [event.id, {
    ...event, firstRecordedIn: event.firstRecordedIn ?? manifest.snapshotId,
  }])).values()];
  const city = 'header' in manifest ? manifest.header.city : manifest.city;
  const content = prior && !distinct.length ? undefined : Buffer.from(JSON.stringify({
    schemaVersion: 1, city, license: prior ? undefined : license,
    previous: prior, events: distinct,
  }));
  const digest = content ? sha256(content) : prior!.sha256;
  const key = contributionKey(root);
  const signed: SignedContributionManifest = { ...manifest, contributions: {
    path: `contributions/${digest}.json`, sha256: digest,
    publicKey: createPublicKey(key).export({ type: 'spki', format: 'der' }).toString('base64'), signature: '',
  } };
  signed.contributions.signature = sign(null, signingPayload(signed), key).toString('base64');
  return { signed, content, receiptPath: `contributions/${manifest.snapshotId}.manifest.json` };
}
