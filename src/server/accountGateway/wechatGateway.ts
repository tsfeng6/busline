import { NICKNAME_ERROR, NICKNAME_LIMIT, nicknameSuggestion } from '../../utils/textLimits';
import { createHash, randomBytes } from 'node:crypto';
import { accountBackendUrl } from '../../utils/accountBackend';
import {
  bodyBytes,
  equal,
  fail,
  hash,
  jsonBody,
  publicUrl,
  randomDefaultNickname,
  type Env,
  type JsonResponder,
} from './httpHelpers';

const xmlValue = (xml: string, name: string) => {
  const found = new RegExp(
    `<${name}><!\\[CDATA\\[([\\s\\S]*?)\\]\\]><\\/${name}>|<${name}>([\\s\\S]*?)<\\/${name}>`,
  ).exec(xml);
  return (found?.[1] || found?.[2] || '').trim();
};

const wechatSignature = (token: string, timestamp: string, nonce: string) =>
  createHash('sha1').update([token, timestamp, nonce].sort().join('')).digest('hex');

const xmlCdata = (value: string) => value.replace(/]]>/g, ']]]]><![CDATA[>');

const wechatReply = (to: string, from: string, content: string) =>
  `<xml><ToUserName><![CDATA[${xmlCdata(to)}]]></ToUserName>`
  + `<FromUserName><![CDATA[${xmlCdata(from)}]]></FromUserName>`
  + `<CreateTime>${Math.floor(Date.now() / 1000)}</CreateTime>`
  + `<MsgType><![CDATA[text]]></MsgType>`
  + `<Content><![CDATA[${xmlCdata(content)}]]></Content></xml>`;

const WECHAT_DELETE_CONFIRM_TEXT = '我确认注销巴士线路图的账号';
const pendingWechatDeletions = new Map<string, { userId: string; expiresAt: number }>();

const prunePendingWechatDeletions = () => {
  const now = Date.now();
  for (const [openid, entry] of pendingWechatDeletions) {
    if (entry.expiresAt <= now) pendingWechatDeletions.delete(openid);
  }
};

export async function handleWechatGateway(
  request: Request,
  env: Env,
  json: JsonResponder,
  transport: typeof fetch,
): Promise<Response | null> {
  const url = new URL(request.url);
  const path = url.pathname;
  if (
    path !== '/wechat/callback'
    && path !== '/wechat/login'
    && path !== '/wechat/web-login'
    && path !== '/wechat/qr-login'
    && path !== '/wechat/registration'
  ) {
    return null;
  }

  // Supabase's sb_secret keys supersede the legacy service_role JWT. Accept
  // both during migration, but only send a legacy JWT as Authorization.
  const base = accountBackendUrl(env.SUPABASE_URL, env.BUSLINE_LOCAL_ACCOUNTS === 'true');
  const serviceKey = env.SUPABASE_SECRET_KEY || env.SUPABASE_SERVICE_ROLE_KEY;
  const callbackToken = env.WECHAT_CALLBACK_TOKEN || '';
  const appUrl = publicUrl(env.PUBLIC_APP_URL);
  const gatewayUrl = publicUrl(env.PUBLIC_GATEWAY_URL);
  if (!base || !serviceKey || !callbackToken || !appUrl || !gatewayUrl) {
    throw fail(503, '微信公众号账号服务尚未配置。');
  }
  if (callbackToken.length < 16) throw fail(503, '微信公众号账号服务配置无效。');

  const admin = async (pathname: string, init: RequestInit = {}) => {
    const legacyJwt = /^eyJ/.test(serviceKey);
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
    const body = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw fail(503, String(body.message || body.msg || '账号服务暂时不可用。').slice(0, 120));
    }
    return body;
  };

  const xml = (content: string, status = 200) =>
    new Response(content, {
      status,
      headers: { 'Content-Type': 'application/xml; charset=utf-8', 'Cache-Control': 'no-store' },
    });

  const wechatAccessToken = async () => {
    const appId = env.WECHAT_APP_ID || '';
    const secret = env.WECHAT_APP_SECRET || '';
    if (!appId || !secret) throw fail(502, '公众号 AppID 或 AppSecret 尚未配置。');
    let data: any;
    try {
      const response = await transport(
        `https://api.weixin.qq.com/cgi-bin/token?grant_type=client_credential&appid=${encodeURIComponent(appId)}&secret=${encodeURIComponent(secret)}`,
      );
      data = await response.json();
    } catch {
      throw fail(502, '无法连接微信公众号授权服务，请稍后重试。');
    }
    if (!data.access_token) throw fail(502, '公众号 AppID 或 AppSecret 无效，或接口权限尚未生效。');
    return String(data.access_token);
  };

  const wechatProfile = async (openid: string) => {
    try {
      const token = await wechatAccessToken();
      const response = await transport(
        `https://api.weixin.qq.com/cgi-bin/user/info?access_token=${encodeURIComponent(token)}&openid=${encodeURIComponent(openid)}&lang=zh_CN`,
      );
      const info = await response.json();
      return {
        nickname: nicknameSuggestion(String(info.nickname || '').replace(/\s/g, '')) || randomDefaultNickname(),
        avatarUrl: /^https:\/\//.test(String(info.headimgurl || '')) ? String(info.headimgurl) : '',
      };
    } catch {
      return { nickname: randomDefaultNickname(), avatarUrl: '' };
    }
  };

  const magicLink = async (userId: string) => {
    const user = await admin('/auth/v1/admin/users/' + encodeURIComponent(userId), { method: 'GET' });
    let email = String(user?.email || '');
    if (!email) {
      email = `wx-${hash(userId).slice(0, 32)}@login.busline.invalid`;
      await admin('/auth/v1/admin/users/' + encodeURIComponent(userId), {
        method: 'PUT',
        body: JSON.stringify({ email, email_confirm: true }),
      });
    }
    const generated = await admin('/auth/v1/admin/generate_link', {
      method: 'POST',
      body: JSON.stringify({
        type: 'magiclink',
        email,
        options: { redirectTo: appUrl + '/?wechat=logged-in' },
      }),
    });
    const action = String(generated?.properties?.action_link || generated?.action_link || '');
    if (env.BUSLINE_LOCAL_ACCOUNTS === 'true') {
      const verify = new URL(action, base);
      const publicVerify = new URL(appUrl + '/account-gateway/auth/v1/verify');
      if (
        ![new URL(base).origin, publicVerify.origin].includes(verify.origin)
        || !['/auth/v1/verify', publicVerify.pathname].includes(verify.pathname)
      ) {
        throw fail(503, '登录链接无效。');
      }
      publicVerify.search = verify.search;
      return publicVerify.href;
    }
    if (!/^https:\/\//.test(action)) throw fail(503, '登录服务暂时不可用。');
    return action;
  };

  if (path === '/wechat/web-login') {
    if (request.method === 'GET') {
      const code = url.searchParams.get('code') || '';
      if (!/^[A-Z0-9]{8}$/.test(code)) throw fail(400, '登录码无效。');
      const result = await admin('/rest/v1/rpc/consume_wechat_web_login', {
        method: 'POST',
        body: JSON.stringify({ p_code_hash: hash(code) }),
      });
      const row = Array.isArray(result) ? result[0] : result;
      return json({
        actionUrl: row?.user_id ? await magicLink(String(row.user_id)) : undefined,
        pending: !row?.user_id,
      });
    }
    throw fail(404, '没有这个账号接口。');
  }

  if (path === '/wechat/qr-login') {
    throw fail(410, '当前公众号不使用网页登录二维码，请扫描公众号二维码后发送“账户登录”。');
  }

  if (path === '/wechat/registration') {
    const token = url.searchParams.get('token') || '';
    if (!/^[A-Za-z0-9_-]{40,128}$/.test(token)) throw fail(400, '注册链接无效或已过期。');
    const tokenHash = hash(token);
    if (request.method === 'GET') {
      const rows = await admin(
        '/rest/v1/wechat_link_tokens?token_hash=eq.' + tokenHash
        + '&purpose=eq.register&used_at=is.null&expires_at=gt.'
        + encodeURIComponent(new Date().toISOString())
        + '&select=nickname,avatar_url',
      );
      const row = Array.isArray(rows) ? rows[0] : null;
      if (!row) throw fail(400, '注册链接无效或已过期。');
      const rawNick = String(row.nickname || '').trim();
      return json({
        nickname: rawNick && rawNick !== '巴士玩家' ? nicknameSuggestion(rawNick) : randomDefaultNickname(),
        avatarUrl: String(row.avatar_url || ''),
      });
    }
    if (request.method === 'POST') {
      const input = await jsonBody(request, 300000);
      const accountName = String(input.accountName || '').trim();
      const displayName = String(input.displayName || '').trim() || randomDefaultNickname();
      const password = String(input.password || '');
      const avatarData = input.avatarData === undefined ? '' : String(input.avatarData);
      if (!/^1[3-9]\d{9}$/.test(accountName)) throw fail(400, '请输入有效的 11 位手机号作为登录账号。');
      if (displayName.length < 2 || displayName.length > NICKNAME_LIMIT) throw fail(400, NICKNAME_ERROR);
      if (password.length < 8 || password.length > 128) {
        throw fail(400, '请填写昵称和至少 8 位密码。');
      }
      const rows = await admin(
        '/rest/v1/wechat_link_tokens?token_hash=eq.' + tokenHash
        + '&purpose=eq.register&used_at=is.null&expires_at=gt.'
        + encodeURIComponent(new Date().toISOString())
        + '&select=id,openid,scene_hash,nickname,avatar_url',
      );
      const row = Array.isArray(rows) ? rows[0] : null;
      if (!row) throw fail(400, '注册链接无效或已过期。');
      const email = `acct-${hash(accountName).slice(0, 32)}@login.busline.invalid`;
      let created: any;
      try {
        created = await admin('/auth/v1/admin/users', {
          method: 'POST',
          body: JSON.stringify({
            email,
            password,
            email_confirm: true,
            user_metadata: { display_name: displayName, account_name: accountName },
          }),
        });
      } catch {
        throw fail(409, '该手机号已被注册，请直接登录或更换手机号。');
      }
      const userId = String(created?.id || '');
      if (!userId) throw fail(503, '账号创建失败。');
      let avatarPath: string | null = null;
      if (avatarData) {
        const matched = /^data:image\/(webp|jpeg);base64,([a-z0-9+/=]+)$/i.exec(avatarData);
        if (!matched) throw fail(400, '头像格式无效。');
        const bytes = Buffer.from(matched[2], 'base64');
        if (bytes.length < 64 || bytes.length > 180 * 1024) throw fail(400, '头像大小无效。');
        avatarPath = userId + '/avatar.' + matched[1].toLowerCase();
        const uploaded = await transport(base + '/storage/v1/object/game-avatars/' + avatarPath, {
          method: 'PUT',
          headers: {
            apikey: serviceKey,
            Authorization: `Bearer ${serviceKey}`,
            'Content-Type': 'image/' + matched[1].toLowerCase(),
            'x-upsert': 'true',
          },
          body: bytes,
          signal: AbortSignal.timeout(15000),
        });
        if (!uploaded.ok) throw fail(400, '头像上传失败。');
      }
      await admin('/rest/v1/wechat_bindings', {
        method: 'POST',
        headers: { Prefer: 'return=minimal' },
        body: JSON.stringify({ openid: row.openid, user_id: userId }),
      });
      await admin('/rest/v1/game_profiles?id=eq.' + encodeURIComponent(userId), {
        method: 'PATCH',
        headers: { Prefer: 'return=minimal' },
        body: JSON.stringify({ display_name: displayName, avatar_url: String(row.avatar_url || '') || null }),
      });
      await admin('/rest/v1/wechat_link_tokens?id=eq.' + encodeURIComponent(String(row.id)), {
        method: 'PATCH',
        headers: { Prefer: 'return=minimal' },
        body: JSON.stringify({ used_at: new Date().toISOString() }),
      });
      if (row.scene_hash) {
        await admin('/rest/v1/rpc/approve_wechat_web_login', {
          method: 'POST',
          body: JSON.stringify({ p_code_hash: row.scene_hash, p_user_id: userId }),
        });
      }
      if (avatarPath) {
        await admin('/rest/v1/game_profiles?id=eq.' + encodeURIComponent(userId), {
          method: 'PATCH',
          headers: { Prefer: 'return=minimal' },
          body: JSON.stringify({ avatar_path: avatarPath, avatar_url: null }),
        });
      } else {
        await admin('/rest/v1/game_profiles?id=eq.' + encodeURIComponent(userId), {
          method: 'PATCH',
          headers: { Prefer: 'return=minimal' },
          body: JSON.stringify({ avatar_url: null }),
        });
      }
      return json({ actionUrl: await magicLink(userId) });
    }
    throw fail(404, '没有这个账号接口。');
  }

  if (path === '/wechat/login') {
    if (request.method !== 'GET') throw fail(404, '没有这个账号接口。');
    const token = url.searchParams.get('token') || '';
    if (!/^[A-Za-z0-9_-]{40,128}$/.test(token)) throw fail(400, '登录链接无效或已过期。');
    const result = await admin('/rest/v1/rpc/consume_wechat_login_token', {
      method: 'POST',
      body: JSON.stringify({ p_token_hash: hash(token) }),
    });
    const row = Array.isArray(result) ? result[0] : result;
    if (!row?.user_id) throw fail(400, '登录链接无效或已过期。');
    const action = await magicLink(String(row.user_id));
    return new Response(null, {
      status: 302,
      headers: { Location: action, 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' },
    });
  }

  const timestamp = url.searchParams.get('timestamp') || '';
  const nonce = url.searchParams.get('nonce') || '';
  const signature = url.searchParams.get('signature') || '';
  if (
    !/^\d{10,13}$/.test(timestamp)
    || nonce.length < 1
    || nonce.length > 128
    || !equal(wechatSignature(callbackToken, timestamp, nonce), signature)
  ) {
    throw fail(401, '微信签名验证失败。');
  }
  if (request.method === 'GET') {
    return new Response(url.searchParams.get('echostr') || '', {
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    });
  }
  if (request.method !== 'POST') throw fail(404, '没有这个账号接口。');
  if (Math.abs(Date.now() - Number(timestamp) * (timestamp.length === 10 ? 1000 : 1)) > 300000) {
    throw fail(401, '微信请求已过期。');
  }

  const raw = new TextDecoder().decode(await bodyBytes(request, 16384));
  const from = xmlValue(raw, 'FromUserName');
  const to = xmlValue(raw, 'ToUserName');
  const content = xmlValue(raw, 'Content').replace(/\s/g, '');
  const msgId = xmlValue(raw, 'MsgId');
  const msgType = xmlValue(raw, 'MsgType').toLowerCase();
  const event = xmlValue(raw, 'Event').toLowerCase();
  const rawScene = xmlValue(raw, 'EventKey');
  if (!from || !to || (!content && msgType !== 'event')) throw fail(400, '微信消息格式无效。');

  const eventKey = msgId
    ? `msg:${msgId}`
    : `body:${hash(`${from}\n${to}\n${xmlValue(raw, 'CreateTime')}\n${content || event + rawScene}`)}`;
  const claimed = await admin('/rest/v1/rpc/claim_wechat_inbound', {
    method: 'POST',
    body: JSON.stringify({ p_event_key: eventKey }),
  });
  if (claimed !== true) return xml('success');

  if (msgType === 'text' && content === '上传密钥') {
    const key = env.CITY_FILE_UPLOAD_KEY;
    return xml(wechatReply(
      from,
      to,
      key
        ? `文件上传密钥：${key}\n请在巴士线路图的「数据添加 → 上传文件」中填写。`
        : '文件上传密钥暂未配置，请稍后再试。',
    ));
  }

  const binding = await admin('/rest/v1/wechat_bindings?openid=eq.' + encodeURIComponent(from) + '&select=user_id');
  const userId = Array.isArray(binding) && binding[0]?.user_id ? String(binding[0].user_id) : '';
  const scene = (event === 'subscribe' ? rawScene.replace(/^qrscene_/i, '') : rawScene).toLowerCase();

  if (msgType === 'event' && (event === 'scan' || event === 'subscribe') && /^[a-f0-9]{24}$/.test(scene)) {
    if (userId) {
      await admin('/rest/v1/rpc/approve_wechat_web_login', {
        method: 'POST',
        body: JSON.stringify({ p_code_hash: hash(scene), p_user_id: userId }),
      });
      return xml(wechatReply(from, to, '登录已确认，请回网页继续。'));
    }
    const profile = await wechatProfile(from);
    const token = randomBytes(32).toString('base64url');
    const expires = new Date(Date.now() + 15 * 60_000).toISOString();
    await admin('/rest/v1/rpc/create_wechat_link_token', {
      method: 'POST',
      body: JSON.stringify({
        p_openid: from,
        p_purpose: 'register',
        p_token_hash: hash(token),
        p_expires_at: expires,
      }),
    });
    await admin('/rest/v1/wechat_link_tokens?token_hash=eq.' + hash(token), {
      method: 'PATCH',
      headers: { Prefer: 'return=minimal' },
      body: JSON.stringify({
        scene_hash: hash(scene),
        nickname: profile.nickname,
        avatar_url: profile.avatarUrl || null,
      }),
    });
    return xml(wechatReply(
      from,
      to,
      `欢迎使用巴士线路图。请在 15 分钟内打开链接完成注册：${appUrl}/?wechat=register&token=${encodeURIComponent(token)}\n请勿转发给他人。`,
    ));
  }

  const registrationLink = async () => {
    const profile = await wechatProfile(from);
    const token = randomBytes(32).toString('base64url');
    const expires = new Date(Date.now() + 15 * 60_000).toISOString();
    await admin('/rest/v1/rpc/create_wechat_link_token', {
      method: 'POST',
      body: JSON.stringify({
        p_openid: from,
        p_purpose: 'register',
        p_token_hash: hash(token),
        p_expires_at: expires,
      }),
    });
    await admin('/rest/v1/wechat_link_tokens?token_hash=eq.' + hash(token), {
      method: 'PATCH',
      headers: { Prefer: 'return=minimal' },
      body: JSON.stringify({
        nickname: profile.nickname,
        avatar_url: profile.avatarUrl || null,
      }),
    });
    return `${appUrl}/?wechat=register&token=${encodeURIComponent(token)}`;
  };

  let purpose: 'bind' | 'login' | null = null;
  let message = '可发送“账户登录”、“账户注册”、“账号状态”、“账号注销”或“上传密钥”。';
  const desktop = /^(?:登录|login)([A-Z0-9]{8})$/i.exec(content);

  if (desktop) {
    if (!userId) {
      message = '尚未注册。请先发送“注册账号”，再重新输入登录码。';
    } else {
      const approved = await admin('/rest/v1/rpc/approve_wechat_web_login', {
        method: 'POST',
        body: JSON.stringify({ p_code_hash: hash(desktop[1].toUpperCase()), p_user_id: userId }),
      });
      message = approved === true ? '登录已确认，请回网页继续。' : '登录码无效或已过期，请在网页重新获取。';
    }
  } else if (content === '账户登录' || content === '登录') {
    if (!userId) {
      message = `这是首次使用，请在 15 分钟内打开链接完成注册：${await registrationLink()}\n请勿转发给他人。`;
    } else {
      const code = randomBytes(6).toString('hex').slice(0, 8).toUpperCase();
      const expires = new Date(Date.now() + 5 * 60_000).toISOString();
      const codeHash = hash(code);
      await admin('/rest/v1/rpc/create_wechat_web_login', {
        method: 'POST',
        body: JSON.stringify({ p_code_hash: codeHash, p_expires_at: expires }),
      });
      await admin('/rest/v1/rpc/approve_wechat_web_login', {
        method: 'POST',
        body: JSON.stringify({ p_code_hash: codeHash, p_user_id: userId }),
      });
      message = `网页登录验证码：${code}\n请在 5 分钟内填回巴士线路图网页。请勿转发给他人。`;
    }
  } else if (content === '账户注册' || content === '注册账号') {
    if (userId) {
      message = '该微信已注册 Busline 账号，无需重复注册。';
    } else {
      message = `请在 15 分钟内打开链接完成注册：${await registrationLink()}\n请勿转发给他人。`;
    }
  } else if (content === '绑定账号') {
    purpose = userId ? null : 'bind';
    message = userId ? '该微信已绑定 Busline 账号，无需重复绑定。' : '';
  } else if (content === '免密登录') {
    purpose = userId ? 'login' : null;
    message = userId ? '' : '该微信尚未绑定账号，请先发送“注册账号”或“绑定账号”。';
  } else if (content === '账号状态') {
    message = userId
      ? '此微信已绑定 Busline 账号。为保护隐私，不在消息中展示账号信息。'
      : '此微信尚未绑定 Busline 账号。可发送“账户登录”或“账户注册”。';
  } else if (content === '账号注销') {
    prunePendingWechatDeletions();
    if (!userId) {
      message = '此微信尚未绑定巴士线路图账号，无需注销。';
    } else {
      pendingWechatDeletions.set(from, { userId, expiresAt: Date.now() + 10 * 60_000 });
      message = `您正在申请注销巴士线路图账号。注销后，账号资料、绑定关系与游戏成绩将永久删除且无法恢复。\n如确认注销，请在 10 分钟内回复：\n${WECHAT_DELETE_CONFIRM_TEXT}`;
    }
  } else if (content === WECHAT_DELETE_CONFIRM_TEXT) {
    prunePendingWechatDeletions();
    const pending = pendingWechatDeletions.get(from);
    if (!userId) {
      pendingWechatDeletions.delete(from);
      message = '此微信尚未绑定巴士线路图账号。';
    } else if (!pending || pending.userId !== userId) {
      pendingWechatDeletions.delete(from);
      message = '请先发送“账号注销”发起申请，再在 10 分钟内回复确认语。';
    } else {
      await admin('/storage/v1/object/game-avatars/' + encodeURIComponent(userId) + '/avatar.webp', { method: 'DELETE' }).catch(() => {});
      await admin('/storage/v1/object/game-avatars/' + encodeURIComponent(userId) + '/avatar.jpeg', { method: 'DELETE' }).catch(() => {});
      await admin('/rest/v1/wechat_link_tokens?openid=eq.' + encodeURIComponent(from), { method: 'DELETE' }).catch(() => {});
      await admin('/auth/v1/admin/users/' + encodeURIComponent(userId), { method: 'DELETE' });
      pendingWechatDeletions.delete(from);
      message = '您的巴士线路图账号已完成注销。如需再次使用，可随时发送“账户登录”重新注册。';
    }
  }

  if (purpose) {
    const token = randomBytes(32).toString('base64url');
    const expires = new Date(Date.now() + 15 * 60_000).toISOString();
    await admin('/rest/v1/rpc/create_wechat_link_token', {
      method: 'POST',
      body: JSON.stringify({
        p_openid: from,
        p_purpose: purpose,
        p_token_hash: hash(token),
        p_expires_at: expires,
      }),
    });
    const link = purpose === 'login'
      ? `${gatewayUrl}/wechat/login?token=${encodeURIComponent(token)}`
      : `${appUrl}/?wechat=${purpose}&token=${encodeURIComponent(token)}`;
    message = purpose === 'login'
      ? `请在 15 分钟内打开此免密登录链接：${link}\n请勿转发给他人。`
      : `请在 15 分钟内打开链接${purpose === 'bind' ? '验证现有账号后完成绑定' : '注册或验证账号后完成绑定'}：${link}\n请勿转发给他人。`;
  }

  return xml(wechatReply(from, to, message));
}
