import type { Request, Response } from 'express';
import { createHash, timingSafeEqual } from 'node:crypto';
import { accountBackendUrl } from '../../utils/accountBackend';
import { cityDataKey } from '../../utils/cityDataset';
import {
  contributionSources,
  contributionVersion,
  requiresSourceNote,
  type Contribution,
} from '../../utils/contributionAgreement';

export const idPattern = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
export const fail = (status: number, message: string) => Object.assign(Error(message), { status });
export const allowedMethods = new Set(['GET', 'HEAD']);

export type User = { id: string; nickname: string };
export type DirectoryUser = User & { createdAt?: string };
export type Role = { admin: boolean; cities: string[]; suspended: boolean };
export type Order = {
  id: string;
  author: string;
  city: string;
  mode: string;
  revision: string;
  state: string;
  superseded_by?: string | null;
};
export type Row = Record<string, any>;

export type PublicationActivity = {
  phase: 'preparing' | 'publishing';
  cities: string[];
  startedAt: number;
};

export type PublicationStatus = {
  phase: PublicationActivity['phase'] | 'idle' | 'paused' | 'retrying' | 'checking';
  cities: string[];
  startedAt?: number;
  retryAt?: number;
};

export const nameKey = (name: string) => name.normalize('NFKC').replace(/\s+/g, '').toLowerCase();
export const digest = (value: string) => createHash('sha256').update(value).digest();
export const secureEqual = (a: string, b: string) => timingSafeEqual(digest(a), digest(b));

export const cityKey = (value: unknown) => {
  try {
    return cityDataKey(value as string);
  } catch {
    throw fail(400, '城市名称无效。');
  }
};

export function cookie(req: Request, name: string) {
  const pair = req.headers.cookie?.split(';').map(value => value.trim()).find(value => value.startsWith(name + '='));
  try {
    return pair ? decodeURIComponent(pair.slice(name.length + 1)) : '';
  } catch {
    return '';
  }
}

export function cleanReason(reason: unknown) {
  if (typeof reason !== 'string' || reason.length > 2000) throw fail(400, '理由最多 2000 字。');
  return reason.trim();
}

export function readContribution(input: unknown): Contribution {
  if (
    !input
    || typeof input !== 'object'
    || !('accepted' in input)
    || input.accepted !== true
    || !('version' in input)
    || input.version !== contributionVersion
  ) {
    throw fail(400, '请阅读并同意当前版本的贡献者协议后提交。');
  }
  const source = 'source' in input ? input.source : undefined;
  const note = 'sourceNote' in input ? input.sourceNote : undefined;
  if (typeof source !== 'string' || !Object.hasOwn(contributionSources, source)) {
    throw fail(400, '请选择资料来源。');
  }
  const validSource = source as Contribution['source'];
  if (typeof note !== 'string' || note.length > 500 || (requiresSourceNote(validSource) && !note.trim())) {
    throw fail(400, '请填写有效的来源说明，最多 500 字。');
  }
  return { accepted: true, version: contributionVersion, source: validSource, sourceNote: note.trim() };
}

export function decodeReviewPhoto(photo: unknown) {
  if (typeof photo !== 'string' || photo.length > 1500000) throw fail(400, '每张审核图片最多 1 MB。');
  const match = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/.exec(photo);
  if (!match) throw fail(400, '审核图片须为 JPEG、PNG 或 WebP。');
  const bytes = Buffer.from(match[2], 'base64');
  const correctType = match[1] === 'jpeg'
    ? bytes.subarray(0, 3).equals(Buffer.from([255, 216, 255]))
    : match[1] === 'png'
      ? bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
      : bytes.subarray(0, 4).toString('ascii') === 'RIFF' && bytes.subarray(8, 12).toString('ascii') === 'WEBP';
  if (!correctType || bytes.length > 1024 ** 2) throw fail(400, '请使用有效且不超过 1 MB 的图片。');
  return { bytes, extension: match[1] };
}

export function canReviewCity(role: Role, city: string) {
  return !role.suspended && role.admin && role.cities.includes(cityKey(city));
}

const REFRESH_COOKIE_MAX_AGE = 30 * 24 * 3600;
type RefreshedAuth = { user: User; accessToken: string; refreshToken: string; expiresIn: number };
const inFlightRouteRefresh = new Map<string, Promise<RefreshedAuth | null>>();

function sessionSetCookies(accessToken: string, refreshToken: string, expiresIn: number) {
  const accessMaxAge = Number.isFinite(expiresIn) && expiresIn >= 300 ? Math.min(Math.floor(expiresIn), 86400) : 3600;
  return [
    `busline_game_session=${encodeURIComponent(accessToken)}; Path=/; Max-Age=${accessMaxAge}; Secure; HttpOnly; SameSite=Lax`,
    `busline_game_refresh=${encodeURIComponent(refreshToken)}; Path=/; Max-Age=${REFRESH_COOKIE_MAX_AGE}; Secure; HttpOnly; SameSite=Lax`,
  ];
}

async function resolveProfileNickname(url: string, anonKey: string, token: string, _userId: string, fallback: string) {
  try {
    const response = await fetch(`${url}/rest/v1/rpc/current_game_profile`, {
      method: 'POST',
      headers: { apikey: anonKey, Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: '{}',
      signal: AbortSignal.timeout(3000),
    });
    if (response.ok) {
      const data = await response.json().catch(() => null);
      const row = Array.isArray(data) ? data[0] : data;
      const name = String(row?.display_name || '').trim();
      if (name) return name.slice(0, 60);
    }
  } catch { /* fall back to auth user_metadata */ }
  return fallback.slice(0, 60);
}

async function refreshRouteUser(url: string, anonKey: string, refreshToken: string): Promise<RefreshedAuth | null> {
  const key = `${url}:${refreshToken}`;
  let pending = inFlightRouteRefresh.get(key);
  if (!pending) {
    pending = (async () => {
      try {
        const response = await fetch(url + '/auth/v1/token?grant_type=refresh_token', {
          method: 'POST',
          headers: { apikey: anonKey, 'Content-Type': 'application/json' },
          body: JSON.stringify({ refresh_token: refreshToken }),
          signal: AbortSignal.timeout(8000),
        });
        if (!response.ok) return null;
        const data = await response.json().catch(() => ({}));
        const accessToken = typeof data?.access_token === 'string' ? data.access_token : '';
        const nextRefresh = typeof data?.refresh_token === 'string' && data.refresh_token ? data.refresh_token : refreshToken;
        const userId = String(data?.user?.id ?? '').toLowerCase();
        if (!accessToken || !idPattern.test(userId)) return null;
        const nickname = await resolveProfileNickname(
          url,
          anonKey,
          accessToken,
          userId,
          String(data.user.user_metadata?.display_name || ''),
        );
        return {
          user: { id: userId, nickname },
          accessToken,
          refreshToken: nextRefresh,
          expiresIn: Number(data.expires_in) || 3600,
        };
      } catch {
        return null;
      }
    })().finally(() => {
      if (inFlightRouteRefresh.get(key) === pending) inFlightRouteRefresh.delete(key);
    });
    inFlightRouteRefresh.set(key, pending);
  }
  return pending;
}

export async function authenticate(req: Request, env: NodeJS.ProcessEnv, res?: Response): Promise<User> {
  const token = cookie(req, 'busline_game_session');
  const refreshToken = cookie(req, 'busline_game_refresh');
  const hasAccess = Boolean(token && token.length <= 4096);
  const hasRefresh = Boolean(refreshToken && refreshToken.length <= 512);
  if (!hasAccess && !hasRefresh) throw fail(401, '请先登录。');
  const url = accountBackendUrl(env.SUPABASE_URL, env.BUSLINE_LOCAL_ACCOUNTS === 'true');
  if (!env.SUPABASE_ANON_KEY && env.ROUTE_AUTH_GATEWAY === 'https://upload.busline.cc') {
    const cookies = [
      hasAccess ? 'busline_game_session=' + encodeURIComponent(token) : '',
      hasRefresh ? 'busline_game_refresh=' + encodeURIComponent(refreshToken) : '',
    ].filter(Boolean).join('; ');
    const response = await fetch(env.ROUTE_AUTH_GATEWAY + '/game-auth/me', {
      headers: { Cookie: cookies, Origin: 'https://busline.cc' },
      redirect: 'error',
      signal: AbortSignal.timeout(8000),
    }).catch(() => { throw fail(503, '暂时无法验证登录。'); });
    if ([401, 403].includes(response.status)) throw fail(401, '登录已过期，请重新登录。');
    if (!response.ok) throw fail(503, '暂时无法验证登录。');
    const { account } = await response.json();
    if (!idPattern.test(account?.id ?? '')) throw fail(401, '登录资料无效。');
    return { id: account.id.toLowerCase(), nickname: String(account.displayName || '').slice(0, 60) };
  }
  if (!url || !env.SUPABASE_ANON_KEY) {
    throw fail(503, '账号验证服务尚未配置。');
  }
  if (hasAccess) {
    const response = await fetch(url + '/auth/v1/user', {
      headers: { apikey: env.SUPABASE_ANON_KEY, Authorization: 'Bearer ' + token },
      signal: AbortSignal.timeout(8000),
    }).catch(() => { throw fail(503, '暂时无法验证登录。'); });
    if (response.ok) {
      const user = await response.json();
      if (!idPattern.test(user?.id ?? '')) throw fail(401, '登录资料无效。');
      const userId = user.id.toLowerCase();
      const nickname = await resolveProfileNickname(
        url,
        env.SUPABASE_ANON_KEY,
        token,
        userId,
        String(user.user_metadata?.display_name || ''),
      );
      return { id: userId, nickname };
    }
    if (![401, 403].includes(response.status)) throw fail(503, '暂时无法验证登录。');
  }
  if (hasRefresh) {
    const refreshed = await refreshRouteUser(url, env.SUPABASE_ANON_KEY, refreshToken);
    if (refreshed) {
      for (const value of sessionSetCookies(refreshed.accessToken, refreshed.refreshToken, refreshed.expiresIn)) {
        res?.append('Set-Cookie', value);
      }
      return refreshed.user;
    }
  }
  throw fail(401, '登录已过期，请重新登录。');
}

export function supabaseDirectory(env: NodeJS.ProcessEnv) {
  const origin = accountBackendUrl(env.SUPABASE_URL, env.BUSLINE_LOCAL_ACCOUNTS === 'true');
  const key = env.ROUTE_DIRECTORY_SECRET;
  if (!origin || !key) return;
  let pending: Promise<DirectoryUser[]> | undefined;
  let expires = 0;
  const read = async (): Promise<DirectoryUser[]> => {
    const users = new Map<string, DirectoryUser>();
    const headers = { apikey: key, ...(key.startsWith('eyJ') ? { Authorization: 'Bearer ' + key } : {}) };
    const signal = AbortSignal.timeout(12000);
    for (let page = 1; ; page++) {
      const response = await fetch(`${origin}/auth/v1/admin/users?page=${page}&per_page=100`, {
        headers,
        signal,
        redirect: 'error',
      });
      const result = await response.json();
      if (!response.ok || !Array.isArray(result.users)) throw Error('Directory response invalid');
      for (const entry of result.users) {
        if (!idPattern.test(entry?.id || '')) continue;
        const id = String(entry.id).toLowerCase();
        if (users.has(id)) throw Error('Directory pagination repeated');
        users.set(id, {
          id,
          nickname: String(entry.user_metadata?.display_name || entry.user_metadata?.account_name || '').slice(0, 60),
          createdAt: typeof entry.created_at === 'string' ? entry.created_at : undefined,
        });
      }
      if (result.users.length < 100) return [...users.values()];
    }
  };
  return () => {
    if (!pending || Date.now() >= expires) {
      expires = Date.now() + 15_000;
      pending = read().catch(() => {
        pending = undefined;
        throw fail(503, '注册账号列表暂不可用，请重试。');
      });
    }
    return pending;
  };
}
