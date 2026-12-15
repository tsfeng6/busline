export type BuslineIdPrefix = 'BLR' | 'BLD' | 'BLS' | 'BLP';

export type RouteId = `BLR_${string}`;
export type DirectionId = `BLD_${string}`;
export type StationId = `BLS_${string}`;
export type PlatformId = `BLP_${string}`;
export type BuslineId = RouteId | DirectionId | StationId | PlatformId;

const CROCKFORD = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const ID_BODY_PATTERN = /^[0-9A-HJKMNP-TV-Z]{12,26}$/;

function encodeBase32(bytes: Uint8Array, length: number): string {
  let bits = 0;
  let value = 0;
  let out = '';
  for (let i = 0; i < bytes.length && out.length < length; i++) {
    value = (value << 8) | bytes[i];
    bits += 8;
    while (bits >= 5 && out.length < length) {
      out += CROCKFORD[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0 && out.length < length) {
    out += CROCKFORD[(value << (5 - bits)) & 31];
  }
  return out;
}

function encodeTimestamp48(ms: number): string {
  let value = Math.max(0, Math.floor(ms));
  let out = '';
  for (let i = 0; i < 10; i++) {
    out = CROCKFORD[value % 32] + out;
    value = Math.floor(value / 32);
  }
  return out;
}

/** Generate a time-sortable, collision-free Busline ID (10-char ms timestamp + 10-char randomness). */
export function newBuslineId<P extends BuslineIdPrefix>(prefix: P, now = Date.now()): `${P}_${string}` {
  const random = new Uint8Array(7);
  globalThis.crypto.getRandomValues(random);
  return `${prefix}_${encodeTimestamp48(now)}${encodeBase32(random, 10)}`;
}

/** Encode a digest buffer (at least 10 bytes, e.g. SHA-256) into a deterministic 16-char Busline ID. */
export function buslineIdFromDigest<P extends BuslineIdPrefix>(prefix: P, digest: Uint8Array): `${P}_${string}` {
  if (digest.byteLength < 10) {
    throw new Error('ID 摘要长度不足。');
  }
  return `${prefix}_${encodeBase32(digest, 16)}`;
}

export function isBuslineId(value: unknown, prefix?: BuslineIdPrefix): value is BuslineId {
  if (typeof value !== 'string') return false;
  const underscore = value.indexOf('_');
  if (underscore !== 3) return false;
  const head = value.slice(0, 3);
  if (prefix) {
    if (head !== prefix) return false;
  } else if (head !== 'BLR' && head !== 'BLD' && head !== 'BLS' && head !== 'BLP') {
    return false;
  }
  return ID_BODY_PATTERN.test(value.slice(4));
}

export function isRouteId(value: unknown): value is RouteId {
  return isBuslineId(value, 'BLR');
}

export function isDirectionId(value: unknown): value is DirectionId {
  return isBuslineId(value, 'BLD');
}

export function isStationId(value: unknown): value is StationId {
  return isBuslineId(value, 'BLS');
}

export function isPlatformId(value: unknown): value is PlatformId {
  return isBuslineId(value, 'BLP');
}
