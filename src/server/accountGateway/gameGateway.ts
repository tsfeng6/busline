import { NICKNAME_ERROR, NICKNAME_LIMIT } from '../../utils/textLimits';
import { accountBackendUrl } from '../../utils/accountBackend';
import { drawContestQuestion } from '../../utils/contestDrawing';
import { contestPrompts, contestRules, contests } from '../../utils/contestRules';
import { isGameAnswerCorrect } from '../../utils/gameAnswers';
import { getGameHint, isGameHintComplete } from '../../utils/gameHint';
import {
  fail,
  hash,
  jsonBody,
  publicUrl,
  uuid,
  type Env,
  type JsonResponder,
} from './httpHelpers';
import { openAnswer, openQuestion, QUESTION_TICKET_LIMIT, sealAnswer, sealQuestion } from './questionTicket';
import { createRankedQuestion } from './rankedGame';

type GameName = typeof contests[number]['game'];

const validContest = (game: unknown, scope: string): game is GameName =>
  contests.some(contest => contest.game === game && contest.scope === scope);

const gameAccount = (user: any, profile?: any): { id: string; displayName: string; avatarUrl?: string } => ({
  id: String(user?.id || profile?.id || ''),
  displayName: String(profile?.display_name || '巴士玩家').slice(0, 24),
  avatarUrl: profile?.avatar_url || profile?.avatar_path
    ? String(profile?.avatar_url || profile?.avatar_path)
    : undefined,
});

const preparingRankedPacks = new Map<string, Promise<string>>();
const REFRESH_COOKIE_MAX_AGE = 30 * 24 * 3600;
type RefreshedSession = { accessToken: string; refreshToken?: string; expiresIn: number };
const inFlightGatewayRefresh = new Map<string, Promise<RefreshedSession | null>>();

export async function handleGameGateway(
  request: Request,
  env: Env,
  rawJson: JsonResponder,
  transport: typeof fetch,
  isAccountBanned?: (id: string) => boolean,
): Promise<Response | null> {
  const url = new URL(request.url);
  const path = url.pathname;
  const configured = !!env.SUPABASE_URL && !!env.SUPABASE_ANON_KEY;
  if (
    !path.startsWith('/game-auth/')
    && !path.startsWith('/game-runs')
    && !path.startsWith('/ranked-game-runs')
    && path !== '/contest-leaderboards'
    && path !== '/contest-results'
    && path !== '/game-profile'
    && path !== '/game-profile/best-rank'
    && path !== '/wechat/complete'
  ) {
    return null;
  }
  if (!configured) throw fail(503, '账号与排行榜服务尚未配置。');
  const base = accountBackendUrl(env.SUPABASE_URL, env.BUSLINE_LOCAL_ACCOUNTS === 'true');
  if (!base) throw fail(503, '账号服务配置无效。');

  // A browser session is held in HttpOnly, same-site cookies (short-lived access
  // token + 30-day refresh token). Keep Authorization fallback solely for the
  // one-time bootstrap request and older clients.
  const cookieValue = (name: string) => {
    const part = (request.headers.get('cookie') || '')
      .split(';')
      .map(item => item.trim())
      .find(item => item.startsWith(name + '='));
    try {
      return part ? decodeURIComponent(part.slice(name.length + 1)) : '';
    } catch {
      return '';
    }
  };
  const headerBearer = request.headers.get('authorization') || '';
  const cookieToken = cookieValue('busline_game_session');
  const cookieRefresh = cookieValue('busline_game_refresh');
  let bearer = /^Bearer\s+\S+$/i.test(headerBearer)
    ? headerBearer
    : cookieToken
      ? `Bearer ${cookieToken}`
      : '';
  let refreshedSession: RefreshedSession | null = null;
  let refreshAttempted = false;

  const cookieDomain = () => {
    try {
      const appHost = new URL(env.PUBLIC_APP_URL || '').hostname.replace(/^www\./i, '');
      const gatewayHost = new URL(request.url).hostname;
      if (appHost && gatewayHost.endsWith(appHost)) return `; Domain=${appHost}`;
    } catch { /* ignore invalid URL */ }
    return '';
  };

  const namedCookie = (name: string, value: string, maxAge: number) =>
    `${name}=${encodeURIComponent(value)}; Path=/${cookieDomain()}; Max-Age=${maxAge}; Secure; HttpOnly; SameSite=Lax`;

  const setSessionCookies = (response: Response, token: string, refreshToken?: string, expiresIn?: number) => {
    const accessMaxAge = Number.isFinite(expiresIn) && (expiresIn as number) >= 300
      ? Math.min(Math.floor(expiresIn as number), 86400)
      : 3600;
    response.headers.append('Set-Cookie', namedCookie('busline_game_session', token, accessMaxAge));
    if (refreshToken) {
      response.headers.append('Set-Cookie', namedCookie('busline_game_refresh', refreshToken, REFRESH_COOKIE_MAX_AGE));
    }
  };

  const clearSessionCookies = (response: Response) => {
    response.headers.append('Set-Cookie', namedCookie('busline_game_session', '', 0));
    response.headers.append('Set-Cookie', namedCookie('busline_game_refresh', '', 0));
  };

  const json = (data: unknown, status?: number) => {
    const response = rawJson(data, status);
    if (refreshedSession) {
      setSessionCookies(response, refreshedSession.accessToken, refreshedSession.refreshToken, refreshedSession.expiresIn);
    }
    return response;
  };

  const tryRefreshSession = async (): Promise<boolean> => {
    if (refreshAttempted || !cookieRefresh || cookieRefresh.length > 512) return false;
    refreshAttempted = true;
    const key = `${base}:${cookieRefresh}`;
    let pending = inFlightGatewayRefresh.get(key);
    if (!pending) {
      pending = (async () => {
        try {
          const response = await transport(base + '/auth/v1/token?grant_type=refresh_token', {
            method: 'POST',
            headers: { apikey: env.SUPABASE_ANON_KEY!, 'Content-Type': 'application/json' },
            body: JSON.stringify({ refresh_token: cookieRefresh }),
            signal: AbortSignal.timeout(15000),
          });
          if (!response.ok) return null;
          const data = await response.json().catch(() => ({}));
          if (typeof data.access_token !== 'string' || !data.access_token) return null;
          return {
            accessToken: data.access_token,
            refreshToken: typeof data.refresh_token === 'string' && data.refresh_token ? data.refresh_token : cookieRefresh,
            expiresIn: Number(data.expires_in) || 3600,
          };
        } catch {
          return null;
        }
      })().finally(() => {
        if (inFlightGatewayRefresh.get(key) === pending) inFlightGatewayRefresh.delete(key);
      });
      inFlightGatewayRefresh.set(key, pending);
    }
    const result = await pending;
    if (!result) return false;
    refreshedSession = result;
    bearer = `Bearer ${result.accessToken}`;
    return true;
  };

  const ensureBearer = async () => {
    if (/^Bearer\s+\S+$/i.test(bearer)) return bearer;
    if (await tryRefreshSession()) return bearer;
    throw fail(401, '请先登录。');
  };

  const supabase = async (pathname: string, init: RequestInit = {}, needsUser = false) => {
    const auth = needsUser ? await ensureBearer() : '';
    const send = (tokenHeader: string) =>
      transport(base + pathname, {
        ...init,
        headers: {
          apikey: env.SUPABASE_ANON_KEY!,
          ...(needsUser ? { Authorization: tokenHeader } : {}),
          'Content-Type': 'application/json',
          ...(init.headers || {}),
        },
        signal: AbortSignal.timeout(15000),
      });
    let response = await send(auth);
    if (needsUser && response.status === 401 && await tryRefreshSession()) {
      response = await send(bearer);
    }
    const body = await response.json().catch(() => ({}));
    if (!response.ok) {
      const message = String(body.msg || body.message || body.error_description || '账号服务暂时不可用。');
      if (/get_game_leaderboard|start_game_run/.test(message)) {
        throw fail(409, '排行榜数据库尚未升级，请在 Supabase SQL Editor 重新执行 docs/supabase-game-auth.sql。');
      }
      throw fail(response.status === 401 ? 401 : 400, message.slice(0, 160));
    }
    return body;
  };

  const profileFor = async (auth: string, allowRefresh = false) => {
    const send = (tokenHeader: string) =>
      transport(base + '/rest/v1/rpc/current_game_profile', {
        method: 'POST',
        headers: {
          apikey: env.SUPABASE_ANON_KEY!,
          Authorization: tokenHeader,
          'Content-Type': 'application/json',
        },
        body: '{}',
        signal: AbortSignal.timeout(15000),
      });
    let response = await send(auth);
    if (allowRefresh && response.status === 401 && await tryRefreshSession()) {
      response = await send(bearer);
    }
    if (response.status === 401) throw fail(401, '登录已失效，请重新登录。');
    if (!response.ok) throw fail(503, '用户资料读取失败。');
    return response.json();
  };

  const avatarUrl = (value?: string) => {
    if (!value) return undefined;
    if (/^https:\/\//i.test(value)) return value;
    const avatarOrigin = env.BUSLINE_LOCAL_ACCOUNTS === 'true'
      ? publicUrl(env.PUBLIC_APP_URL) + '/account-gateway'
      : base;
    return avatarOrigin + '/storage/v1/object/public/game-avatars/' + value;
  };

  const withAvatarUrl = (account: ReturnType<typeof gameAccount>) => ({
    ...account,
    avatarUrl: avatarUrl(account.avatarUrl),
  });

  const authenticatedProfile = async (auth: string, verifiedUser?: { id?: string }, allowRefresh = false) => {
    let activeAuth = auth;
    if (!activeAuth) {
      if (allowRefresh && await tryRefreshSession()) activeAuth = bearer;
      else throw fail(401, '请先登录。');
    }
    const profile = await profileFor(activeAuth, allowRefresh);
    const row = Array.isArray(profile) ? profile[0] : profile;
    if (typeof row?.display_name !== 'string') throw fail(401, '未找到登录资料，请重新登录。');
    // Older versions of the profile RPC omit the ID.
    const user = uuid.test(row.id || '')
      ? null
      : uuid.test(verifiedUser?.id || '')
        ? verifiedUser
        : await supabase('/auth/v1/user', {}, true);
    const account = withAvatarUrl(gameAccount(user, row));
    if (!uuid.test(account.id)) throw fail(401, '登录已失效，请重新登录。');
    return account;
  };

  const checkAccountBan = (id: string) => {
    if (isAccountBanned?.(id.toLowerCase())) throw fail(403, '该账号已封禁，详情请查看通知。');
  };

  const signedIn = (
    token: string,
    account: ReturnType<typeof gameAccount>,
    refreshToken?: string,
    expiresIn?: number,
  ) => {
    const response = rawJson({ signedIn: true, account });
    setSessionCookies(response, token, refreshToken, expiresIn);
    return response;
  };

  if (path === '/game-auth/session' && request.method === 'POST') {
    if (!/^Bearer\s+\S+$/i.test(headerBearer)) throw fail(401, '请先登录。');
    let refreshToken: string | undefined;
    try {
      const body = await jsonBody(request, 2048);
      if (typeof body?.refreshToken === 'string' && body.refreshToken.trim() && body.refreshToken.length <= 512) {
        refreshToken = body.refreshToken.trim();
      }
    } catch { /* Empty or non-JSON body is optional for older clients. */ }
    const account = await authenticatedProfile(headerBearer);
    return signedIn(headerBearer.replace(/^Bearer\s+/i, ''), account, refreshToken);
  }

  if (path === '/game-auth/logout' && request.method === 'POST') {
    const response = rawJson({ signedOut: true });
    clearSessionCookies(response);
    return response;
  }

  if (path === '/game-auth/delete' && request.method === 'POST') {
    const input = await jsonBody(request, 256);
    if (input.confirm !== 'DELETE') throw fail(400, '请确认注销账号。');
    const user = await supabase('/auth/v1/user', {}, true);
    const userId = String(user?.id || '');
    if (!uuid.test(userId)) throw fail(400, '账号资料读取失败。');
    const serviceKey = env.SUPABASE_SECRET_KEY || env.SUPABASE_SERVICE_ROLE_KEY;
    if (!serviceKey) throw fail(503, '注销服务尚未配置。');
    const legacyJwt = /^eyJ/.test(serviceKey);
    const admin = async (pathname: string, init: RequestInit = {}) => {
      const response = await transport(base + pathname, {
        ...init,
        headers: {
          apikey: serviceKey,
          ...(legacyJwt ? { Authorization: `Bearer ${serviceKey}` } : {}),
          'Content-Type': 'application/json',
          ...(init.headers || {}),
        },
        signal: AbortSignal.timeout(15000),
      });
      if (!response.ok) {
        const body = await response.json().catch(() => ({}));
        throw fail(503, String(body.message || body.msg || '注销服务暂时不可用。').slice(0, 120));
      }
      return response;
    };
    // Profile rows and game records are linked to auth.users with cascade
    // deletion. Remove the independently stored avatar and outstanding WeChat
    // links first so that a deleted account cannot retain reusable bindings.
    await admin('/storage/v1/object/game-avatars/' + encodeURIComponent(userId) + '/avatar.webp', { method: 'DELETE' }).catch(() => {});
    await admin('/storage/v1/object/game-avatars/' + encodeURIComponent(userId) + '/avatar.jpeg', { method: 'DELETE' }).catch(() => {});
    const bindingsResponse = await admin(
      '/rest/v1/wechat_bindings?user_id=eq.' + encodeURIComponent(userId) + '&select=openid',
      { method: 'GET' },
    );
    const bindings = await bindingsResponse.json().catch(() => []);
    await Promise.all(
      (Array.isArray(bindings) ? bindings : []).map((binding: any) =>
        admin('/rest/v1/wechat_link_tokens?openid=eq.' + encodeURIComponent(String(binding.openid)), { method: 'DELETE' }),
      ),
    );
    await admin('/auth/v1/admin/users/' + encodeURIComponent(userId), { method: 'DELETE' });
    const response = rawJson({ deleted: true });
    clearSessionCookies(response);
    return response;
  }

  if (path === '/game-auth/password-login' && request.method === 'POST') {
    const input = await jsonBody(request, 2048);
    const accountName = String(input.accountName || '').trim().toLowerCase();
    const password = String(input.password || '');
    if (!/^[a-z0-9_]{3,24}$/.test(accountName) || password.length < 8 || password.length > 128) {
      throw fail(400, '账号或密码格式无效。');
    }
    const email = `acct-${hash(accountName).slice(0, 32)}@login.busline.invalid`;
    const response = await transport(base + '/auth/v1/token?grant_type=password', {
      method: 'POST',
      headers: { apikey: env.SUPABASE_ANON_KEY!, 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password }),
      signal: AbortSignal.timeout(15000),
    });
    const data = await response.json().catch(() => ({}));
    if (response.status === 429) throw fail(429, '登录尝试过于频繁，请稍后再试。');
    if (response.status >= 500) throw fail(503, '登录服务暂时不可用。');
    if (!response.ok || typeof data.access_token !== 'string' || !data.access_token) {
      throw fail(401, '账号或密码错误。');
    }
    const account = await authenticatedProfile('Bearer ' + data.access_token, data.user);
    return signedIn(
      data.access_token,
      account,
      typeof data.refresh_token === 'string' ? data.refresh_token : undefined,
      Number(data.expires_in) || undefined,
    );
  }

  if (path === '/game-auth/otp' && request.method === 'POST') {
    const input = await jsonBody(request, 1024);
    const phone = String(input.phone || '').trim();
    if (!/^\+[1-9]\d{7,14}$/.test(phone)) throw fail(400, '请输入带国家区号的手机号，例如 +8613812345678。');
    await supabase('/auth/v1/otp', { method: 'POST', body: JSON.stringify({ phone, create_user: true }) });
    return json({ sent: true });
  }

  if (path === '/game-auth/verify' && request.method === 'POST') {
    const input = await jsonBody(request, 2048);
    const phone = String(input.phone || '').trim();
    const token = String(input.token || '').trim();
    const displayName = String(input.displayName || '').trim();
    if (!/^\+[1-9]\d{7,14}$/.test(phone) || !/^\d{4,10}$/.test(token)) {
      throw fail(400, '手机号或验证码无效。');
    }
    if (displayName && (displayName.length < 2 || displayName.length > NICKNAME_LIMIT)) throw fail(400, NICKNAME_ERROR);
    const data = await supabase('/auth/v1/verify', {
      method: 'POST',
      body: JSON.stringify({ phone, token, type: 'sms' }),
    });
    const auth = 'Bearer ' + data.access_token;
    if (displayName) {
      await transport(base + '/rest/v1/rpc/update_game_profile', {
        method: 'POST',
        headers: { apikey: env.SUPABASE_ANON_KEY!, Authorization: auth, 'Content-Type': 'application/json' },
        body: JSON.stringify({ p_display_name: displayName, p_avatar_path: null }),
      });
    }
    const profile = await profileFor(auth);
    const account = withAvatarUrl(gameAccount(data.user, Array.isArray(profile) ? profile[0] : profile));
    return json({ account, accessToken: data.access_token });
  }

  // current_game_profile derives auth.uid() from the same verified bearer and
  // also returns the profile id. This avoids a second, serial /auth/v1/user
  // round trip on every page-load session restore.
  if (path === '/game-auth/me' && request.method === 'GET') {
    return json({ account: await authenticatedProfile(bearer, undefined, true) });
  }

  if (path === '/game-profile' && request.method === 'POST') {
    const input = await jsonBody(request, 300000);
    const displayName = String(input.displayName || '').trim();
    const avatarData = input.avatarData === undefined ? undefined : String(input.avatarData);
    if (displayName.length < 2 || displayName.length > NICKNAME_LIMIT) {
      // Allow an avatar-only edit for an existing legacy nickname.
      if (!avatarData || displayName.length <= NICKNAME_LIMIT || displayName.length > 24
        || (await authenticatedProfile(bearer)).displayName !== displayName) throw fail(400, NICKNAME_ERROR);
    }
    const user = await supabase('/auth/v1/user', {}, true);
    let avatarPath: string | null = null;
    checkAccountBan(String(user.id));
    if (avatarData) {
      const matched = /^data:image\/(webp|jpeg);base64,([a-z0-9+/=]+)$/i.exec(avatarData);
      if (!matched) throw fail(400, '头像格式无效。');
      const bytes = Buffer.from(matched[2], 'base64');
      if (bytes.length < 64 || bytes.length > 180 * 1024) throw fail(400, '头像大小无效。');
      avatarPath = String(user.id) + '/avatar.' + matched[1].toLowerCase();
      const uploaded = await transport(base + '/storage/v1/object/game-avatars/' + avatarPath, {
        method: 'PUT',
        headers: {
          apikey: env.SUPABASE_ANON_KEY!,
          Authorization: bearer,
          'Content-Type': 'image/' + matched[1].toLowerCase(),
          'x-upsert': 'true',
        },
        body: bytes,
        signal: AbortSignal.timeout(15000),
      });
      if (!uploaded.ok) throw fail(400, '头像上传失败。');
    }
    const profile = await supabase('/rest/v1/rpc/update_game_profile', {
      method: 'POST',
      body: JSON.stringify({ p_display_name: displayName, p_avatar_path: avatarPath }),
    }, true);
    await supabase('/auth/v1/user', {
      method: 'PUT',
      body: JSON.stringify({ data: { display_name: displayName } }),
    }, true).catch(() => {});
    return json({ account: withAvatarUrl(gameAccount(user, Array.isArray(profile) ? profile[0] : profile)) });
  }

  if (path === '/wechat/complete' && request.method === 'POST') {
    const input = await jsonBody(request, 1024);
    const token = String(input.token || '');
    if (!/^[A-Za-z0-9_-]{40,128}$/.test(token)) throw fail(400, '注册链接无效或已过期。');
    if (isAccountBanned) checkAccountBan((await authenticatedProfile(bearer, undefined, true)).id);
    await supabase('/rest/v1/rpc/complete_wechat_link_token', {
      method: 'POST',
      body: JSON.stringify({ p_token_hash: hash(token) }),
    }, true);
    return json({ bound: true });
  }

  if (path === '/game-profile/best-rank' && request.method === 'GET') {
    await authenticatedProfile(bearer);
    let bestRank: number | null = null;
    let bestScore: number | null = null;
    const boards = await Promise.all(contests.map(async contest => {
      try {
        const data = await supabase('/rest/v1/rpc/get_game_contest_board', {
          method: 'POST',
          body: JSON.stringify({ p_game: contest.game, p_scope: contest.scope }),
        }, true);
        return Array.isArray(data) ? data : [];
      } catch {
        return [];
      }
    }));
    for (const entries of boards) {
      for (const item of entries) {
        if (item?.is_current_user === true) {
          const rank = Number(item.rank);
          const score = Number(item.score);
          if (Number.isFinite(rank) && rank > 0 && (bestRank === null || rank < bestRank)) {
            bestRank = rank;
            bestScore = Number.isFinite(score) ? score : null;
          }
        }
      }
    }
    return json({ bestRank, bestScore });
  }

  if (path === '/contest-leaderboards' && request.method === 'GET') {
    const game = url.searchParams.get('game');
    const scope = url.searchParams.get('scope')?.trim() ?? '';
    if (!validContest(game, scope)) throw fail(400, '不存在这个竞赛榜单。');
    const data = await supabase('/rest/v1/rpc/get_game_contest_board', {
      method: 'POST',
      body: JSON.stringify({ p_game: game, p_scope: scope }),
    }, !!bearer);
    return json({
      entries: (Array.isArray(data) ? data : []).map(item => ({
        rank: Number(item.rank),
        displayName: String(item.display_name),
        score: Number(item.score),
        achievedAt: String(item.achieved_at),
        isCurrentUser: item.is_current_user === true,
        avatarUrl: avatarUrl(item.avatar_url || item.avatar_path),
      })),
    });
  }

  if (path === '/contest-results' && request.method === 'POST') {
    const serviceKey = env.SUPABASE_SECRET_KEY || env.SUPABASE_SERVICE_ROLE_KEY;
    if (!serviceKey) throw fail(503, '排行榜暂不可用。');
    const { id: user } = await authenticatedProfile(bearer);
    checkAccountBan(user);
    const input = await jsonBody(request, 2048);
    const scope = typeof input.scope === 'string' ? input.scope.trim() : '';
    if (!validContest(input.game, scope)) throw fail(400, '不存在这个竞赛项目。');
    if (!Number.isSafeInteger(input.correctCount) || input.correctCount < 0) throw fail(400, '答对题数无效。');
    let rules;
    try {
      rules = contestRules(input.game, input.tags ?? []);
    } catch (error) {
      throw fail(400, (error as Error).message);
    }
    const score = input.correctCount * rules.multiplier;
    if (score > Number.MAX_SAFE_INTEGER) throw fail(400, '分数无效。');

    const service = async (resource: string, init: RequestInit = {}) => {
      const response = await transport(base + '/rest/v1/' + resource, {
        ...init,
        signal: AbortSignal.timeout(15000),
        headers: {
          apikey: serviceKey,
          ...(serviceKey.startsWith('sb_secret_') ? {} : { Authorization: `Bearer ${serviceKey}` }),
          'Content-Type': 'application/json',
          ...init.headers,
        },
      });
      if (!response.ok) throw fail(503, '排行榜成绩暂时无法保存，请重试。');
      return response;
    };

    const suspensions = await (
      await service(`game_contest_suspensions?user_id=eq.${user}&select=user_id&limit=1`)
    ).json();
    if (suspensions.length) throw fail(403, '此账号暂无法参加巴士猜线竞赛。');

    const achieved_at = new Date().toISOString();
    const insert = await service('game_contest_entries?on_conflict=game,scope,user_id&select=score', {
      method: 'POST',
      headers: { Prefer: 'resolution=ignore-duplicates,return=representation' },
      body: JSON.stringify({ game: input.game, scope, user_id: user, score, achieved_at }),
    });
    if (!(await insert.json()).length) {
      // Compare inside the write so retries and concurrent completions cannot lower a best score.
      const query = new URLSearchParams({
        game: 'eq.' + input.game,
        scope: 'eq.' + scope,
        user_id: 'eq.' + user,
        score: 'lt.' + score,
      });
      await service(`game_contest_entries?${query}`, {
        method: 'PATCH',
        headers: { Prefer: 'return=minimal' },
        body: JSON.stringify({ score, achieved_at }),
      });
    }
    return json({ saved: true });
  }

  const rankedPath = /^\/ranked-game-runs(?:\/([a-f0-9-]{36})\/(pack|question|answer|hint))?$/.exec(path);
  if (rankedPath && request.method === 'POST') {
    const serviceKey = env.SUPABASE_SECRET_KEY || env.SUPABASE_SERVICE_ROLE_KEY;
    const appOrigin = publicUrl(env.PUBLIC_APP_URL);
    if (!serviceKey || !appOrigin) throw fail(503, '服务端计分尚未配置。');
    const { id: user } = await authenticatedProfile(bearer);
    checkAccountBan(user);
    const bodyLimit = rankedPath[2] === 'question'
      ? QUESTION_TICKET_LIMIT
      : rankedPath[2] === 'answer'
        ? 4096
        : 2048;
    const input = await jsonBody(request, bodyLimit);
    const runId = rankedPath[1] ?? null;

    const action = async (operation: string, payload = {}) => {
      const response = await transport(base + '/rest/v1/rpc/ranked_game_action', {
        method: 'POST',
        signal: AbortSignal.timeout(15000),
        headers: {
          apikey: serviceKey,
          ...(serviceKey.startsWith('sb_secret_') ? {} : { Authorization: `Bearer ${serviceKey}` }),
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ p_user: user, p_action: operation, p_run: runId, p_input: payload }),
      });
      const body = await response.json().catch(() => null);
      if (body?.code === '42501' && /^此账号暂无法参加巴士(?:竞猜|猜线)竞赛。$/.test(body?.message ?? '')) {
        throw fail(403, '此账号暂无法参加巴士猜线竞赛。');
      }
      if (!response.ok) {
        throw fail(409, response.status === 404 ? '服务端计分数据库尚未升级。' : '计分请求暂时无法完成，请重试。');
      }
      return body;
    };

    const reply = (body: unknown, code = 200) => {
      const response = json(body, code);
      response.headers.set('Cache-Control', 'no-store');
      return response;
    };

    if (!runId) {
      const scope = input.game === 'city' ? '全国' : typeof input.scope === 'string' ? input.scope.trim() : '';
      if (!validContest(input.game, scope)) throw fail(400, '不存在这个竞赛项目。');
      if (input.game === 'accessibility') throw fail(400, '请从巴士猜线大厅开始这个竞赛。');
      let rules;
      try {
        rules = contestRules(input.game, input.tags ?? []);
      } catch (error) {
        throw fail(400, (error as Error).message);
      }
      const difficulty = rules.perQuestion ? 'easy' : 'hard';
      const browserQuestions = input.browserQuestions === true;
      const run = await action('start', {
        game: input.game,
        difficulty,
        scope,
        rules: { ...rules, browserQuestions },
      });
      return reply({ run: { ...run, browserQuestions } }, 201);
    }

    const unlock = (saved: { encrypted?: boolean; correctAnswer: string; isFillIn: boolean }, number: number) =>
      saved.encrypted ? openQuestion(saved.correctAnswer, serviceKey, runId, number).question : saved;

    if (rankedPath[2] === 'answer') {
      if (!uuid.test(input.id || '') || typeof input.answer !== 'string' || input.answer.length > 150) {
        throw fail(400, '答案格式无效。');
      }
      let verifier: ReturnType<typeof openAnswer> | undefined;
      if (typeof input.answerTicket === 'string') {
        try {
          verifier = openAnswer(input.answerTicket, serviceKey, runId, user, input.id);
        } catch {
          /* An older ticket may survive key rotation. Read the authoritative question. */
        }
      }
      if (!verifier) {
        const current = await action('read');
        if (current.id === input.id && current.question) {
          verifier = {
            ...unlock(current.question, current.number),
            game: current.game,
            preserveRouteQualifier: current.rules.range === 'unlimited',
          };
        }
      }
      const correct = !!verifier && isGameAnswerCorrect(
        input.answer,
        verifier.correctAnswer,
        verifier.isFillIn,
        verifier.game as GameName,
        verifier.preserveRouteQualifier,
      );
      // The RPC still checks ownership, question ID, deadline and repeat submissions.
      const result = await action('answer', {
        id: input.id,
        answer: input.answer.trim(),
        timeout: input.timeout === true,
        correct,
      });
      return reply(
        result.question?.encrypted ? { ...result, question: unlock(result.question, result.number) } : result,
      );
    }

    const current = await action('read');
    const prepare = async (previous: string, useCityThumbnail = false, number?: number) => {
      try {
        const question = await createRankedQuestion(
          appOrigin,
          transport,
          current.game,
          current.scope,
          previous,
          current.rules,
          useCityThumbnail,
          current.rules.browserQuestions && number !== undefined ? { run: runId, number } : undefined,
        );
        if (current.rules.browserQuestions) {
          return {
            question: {
              targetCity: question.targetCity,
              correctAnswer: question.correctAnswer,
              isFillIn: question.isFillIn,
              options: [],
              promptText: '',
              sourceRevision: question.sourceRevision,
            },
            drawing: { path: '', stops: [], terminals: [], county: false },
          };
        }
        const drawing = drawContestQuestion(question, current.game, current.rules.cycle);
        const { contextPaths, networkImage, ...review } = question;
        return { question: review, drawing };
      } catch {
        throw fail(409, '暂时无法准备计分题目，请稍后重试。');
      }
    };

    if (rankedPath[2] === 'pack') {
      const number = input.number;
      if (current.finished || !Number.isSafeInteger(number) || number !== current.number + 1) {
        throw fail(409, '题目顺序无效。');
      }
      const key = runId + ':' + number;
      let pending = preparingRankedPacks.get(key);
      if (!pending) {
        const previous = current.question
          ? unlock(current.question, current.number).correctAnswer
          : current.rules.browserQuestions && current.previousAnswer
            ? openQuestion(current.previousAnswer, serviceKey, runId, current.number).question.correctAnswer
            : current.previousAnswer;
        pending = prepare(previous, true, number)
          .then(prepared => sealQuestion(prepared, serviceKey, runId, number))
          .finally(() => preparingRankedPacks.delete(key));
        preparingRankedPacks.set(key, pending);
      }
      return reply({ number, ticket: await pending });
    }

    if (rankedPath[2] === 'hint') {
      if (
        input.id !== current.id
        || !current.question
        || !Number.isInteger(input.step)
        || input.step < 1
        || input.step > current.rules.hintLimit
      ) {
        throw fail(400, '提示不可用。');
      }
      if (
        input.step > current.hintsOnQuestion
        && isGameHintComplete(unlock(current.question, current.number).correctAnswer, current.hintsOnQuestion)
      ) {
        throw fail(409, '本题提示已全部揭示。');
      }
      const next = await action('hint', { id: input.id, step: input.step });
      const answer = unlock(next.question, current.number).correctAnswer;
      return reply({
        text: getGameHint(answer, next.hintsOnQuestion),
        remaining: current.rules.hintLimit - next.hints,
        used: next.hintsOnQuestion,
        complete: isGameHintComplete(answer, next.hintsOnQuestion),
      });
    }

    const number = input.number;
    if (current.finished || !Number.isSafeInteger(number) || number !== current.number + (current.question ? 0 : 1)) {
      throw fail(409, '题目顺序无效。');
    }
    let issued = current;
    if (!current.question) {
      let prepared;
      if (typeof input.ticket === 'string') {
        try {
          prepared = openQuestion(input.ticket, serviceKey, runId, number);
        } catch {
          throw fail(400, '竞赛题包无效，请重新出题。');
        }
      } else {
        if (current.rules.browserQuestions) throw fail(400, '缺少竞赛校验题包。');
        // Previously opened clients may still use the original request.
        prepared = await prepare(current.previousAnswer);
      }
      if (current.rules.browserQuestions && input.sourceRevision !== prepared.question.sourceRevision) {
        throw fail(409, '线路数据刚更新，请刷新后重新开始竞赛。');
      }
      issued = await action('issue', current.rules.browserQuestions
        ? {
          number,
          drawing: prepared.drawing,
          // Keep the verifier sealed in the database. The RPC carries it forward for retries and next-question exclusion.
          question: { correctAnswer: input.ticket, encrypted: true, options: [], isFillIn: prepared.question.isFillIn },
        }
        : { number, ...prepared });
    }
    const question = issued.question;
    const promptText = ('promptText' in question && typeof question.promptText === 'string' && question.promptText)
      || contestPrompts[current.game as GameName];
    const { correctAnswer, isFillIn } = unlock(question, issued.number);
    const sealed = sealAnswer(
      {
        correctAnswer,
        isFillIn,
        game: current.game,
        preserveRouteQualifier: current.rules.range === 'unlimited',
      },
      serviceKey,
      runId,
      user,
      issued.id,
    );
    const answerTicket = sealed.length <= 2048 ? sealed : undefined;
    return reply({
      id: issued.id,
      number: issued.number,
      options: question.isFillIn ? [] : question.options,
      isFillIn: question.isFillIn,
      promptText,
      answerTicket,
      drawing: issued.drawing,
      remainingMs: issued.remainingMs,
      hints: current.rules.hintLimit - issued.hints,
      hintLimit: current.rules.hintLimit,
    });
  }

  if (path.startsWith('/game-runs')) throw fail(410, '排行榜已升级，请刷新网页。');
  throw fail(404, '没有这个账号接口。');
}
