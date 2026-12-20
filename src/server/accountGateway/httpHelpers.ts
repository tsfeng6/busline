import { NICKNAME_LIMIT } from '../../utils/textLimits';
import { createHash, createHmac, randomInt, timingSafeEqual } from 'node:crypto';

export interface UploadStore {
  get(key: string, options?: any): Promise<any>;
  set(key: string, value: string | ArrayBuffer): Promise<void>;
  delete(key: string): Promise<void>;
  list(options?: any): Promise<{ blobs: { key: string }[] }>;
}

export type Env = Record<string, string | undefined>;
export type JsonResponder = (data: unknown, status?: number) => Response;

export const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;

export const fail = (status: number, message: string) => Object.assign(Error(message), { status });

export const hash = (value: string) => createHash('sha256').update(value).digest('hex');

export const equal = (a: string, b: string) =>
  Buffer.byteLength(a) === Buffer.byteLength(b) && timingSafeEqual(Buffer.from(a), Buffer.from(b));

export const gatewaySignature = (secret: string, text: string) =>
  createHmac('sha256', secret).update(text).digest('hex');

export const randomDefaultNickname = () =>
  '巴士玩家' + Array.from({ length: NICKNAME_LIMIT - '巴士玩家'.length }, () => String(randomInt(0, 10))).join('');

export const publicUrl = (value: string | undefined) => {
  try {
    const url = new URL(value || '');
    return url.protocol === 'https:' ? url.toString().replace(/\/$/, '') : null;
  } catch {
    return null;
  }
};

export function parseAllowedOrigins(env: Env): string[] {
  return (env.ALLOWED_ORIGINS || 'https://busline.cc,https://www.busline.cc')
    .split(',')
    .map(item => item.trim());
}

export function buildCorsHeaders(origin: string, allowed: string[]): Record<string, string> {
  if (!allowed.includes(origin)) return {};
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Credentials': 'true',
    Vary: 'Origin',
  };
}

export function createJsonResponder(cors: Record<string, string>): JsonResponder {
  return (data: unknown, status = 200) =>
    new Response(JSON.stringify(data), {
      status,
      headers: {
        ...cors,
        'Content-Type': 'application/json;charset=utf-8',
        'Cache-Control': 'no-store',
      },
    });
}

export async function bodyBytes(request: Request, limit: number): Promise<Uint8Array> {
  if (Number(request.headers.get('content-length') || 0) > limit) {
    throw fail(413, '请求内容过大。');
  }
  // Some Node function adapters expose arrayBuffer()/text(), but not a Web ReadableStream body.
  if (!request.body || typeof request.body.getReader !== 'function') {
    const bytes = typeof request.arrayBuffer === 'function'
      ? new Uint8Array(await request.arrayBuffer())
      : new TextEncoder().encode(await request.text());
    if (bytes.byteLength > limit) throw fail(413, '请求内容过大。');
    return bytes;
  }
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  if (reader) {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > limit) {
        await reader.cancel();
        throw fail(413, '请求内容过大。');
      }
      chunks.push(value);
    }
  }
  const bytes = new Uint8Array(size);
  let at = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, at);
    at += chunk.length;
  }
  return bytes;
}

export async function jsonBody(request: Request, limit = 8192): Promise<any> {
  try {
    return JSON.parse(new TextDecoder().decode(await bodyBytes(request, limit)));
  } catch (error: any) {
    if (error.status) throw error;
    throw fail(400, '请求格式无效。');
  }
}

/** Instance-local serialization; Blob has no compare-and-swap, so it is not a distributed lock. */
const tasks = new Map<string, Promise<unknown>>();

export async function serial<T>(key: string, action: () => Promise<T>): Promise<T> {
  const previous = tasks.get(key) || Promise.resolve();
  const task = previous.catch(() => {}).then(action);
  tasks.set(key, task);
  try {
    return await task;
  } finally {
    if (tasks.get(key) === task) tasks.delete(key);
  }
}
