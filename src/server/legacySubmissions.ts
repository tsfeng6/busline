import type { submissions } from '../db/schema';

type SubmissionRow = typeof submissions.$inferInsert;

interface LegacySubmissionBody {
  id?: string;
  name?: string;
  creatorNickname?: string;
  city?: string;
  district?: string;
  path?: SubmissionRow['path'];
  via_stops?: SubmissionRow['via_stops'];
  status?: string;
  timestamp?: number | string;
  dataSourceText?: string;
  dataSourceImage?: string;
}

function sanitizeSubmissionId(id: string) {
  return id.replace(/[^a-zA-Z0-9_-]/g, '');
}

export function legacySubmissionIds(ids: string) {
  return ids.split(',').map(sanitizeSubmissionId);
}

export function readLegacySubmission(body: unknown) {
  // Preserve the legacy payload defaults. Storage adapters choose which fields to persist.
  const {
    id, name, creatorNickname, city, district, path, via_stops, status, timestamp,
    dataSourceText, dataSourceImage,
  } = body as LegacySubmissionBody;
  if (!id || !name || !creatorNickname || !city) return null;

  return {
    data: {
      id: sanitizeSubmissionId(id),
      name,
      creatorNickname,
      city,
      district: district || '',
      path: path || [],
      via_stops: via_stops || [],
      status: status || 'pending',
      timestamp: timestamp || Date.now(),
    },
    evidence: { dataSourceText: dataSourceText || null, dataSourceImage: dataSourceImage || null },
  };
}

export function readLegacySubmissionId(body: unknown) {
  const { id } = body as LegacySubmissionBody;
  return id ? sanitizeSubmissionId(id) : null;
}

export function readLegacySubmissionRename(body: unknown) {
  const { id, name } = body as LegacySubmissionBody;
  return id && name ? { id: sanitizeSubmissionId(id), name } : null;
}
