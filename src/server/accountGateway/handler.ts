import { handleGameGateway } from './gameGateway';
import {
  buildCorsHeaders,
  createJsonResponder,
  gatewaySignature,
  parseAllowedOrigins,
  type Env,
  type UploadStore,
} from './httpHelpers';
import { handleProxyRoutes, handleUploadAndImportRoutes } from './proxyAndImports';
import { handleWechatGateway } from './wechatGateway';

export { gatewaySignature, type UploadStore };

const KNOWN_ERROR_STATUSES = [400, 401, 403, 404, 405, 409, 410, 413, 429, 502, 503];

export async function handleAccountGateway(
  request: Request,
  env: Env,
  store: UploadStore,
  transport: typeof fetch = fetch,
  clientIp = '',
  localDispatch?: (entries: { id: string; city: string }[]) => Promise<Response>,
  isAccountBanned?: (id: string) => boolean,
): Promise<Response> {
  const origin = request.headers.get('Origin') || '';
  const allowed = parseAllowedOrigins(env);
  const cors = buildCorsHeaders(origin, allowed);
  const json = createJsonResponder(cors);

  try {
    const path = new URL(request.url).pathname;

    if (path === '/health' && request.method === 'GET') {
      return json({
        service: 'busline-city-gateway',
        platform: 'tokyo',
        version: 1,
        configured: (!!localDispatch || !!env.GITHUB_DISPATCH_TOKEN)
          && (env.CALLBACK_SECRET?.length || 0) >= 32
          && (env.RATE_LIMIT_SALT?.length || 0) >= 16,
      });
    }

    if (request.method === 'OPTIONS') {
      return new Response(null, {
        status: 204,
        headers: {
          ...cors,
          'Access-Control-Allow-Methods': 'GET,POST,PUT,DELETE,OPTIONS',
          'Access-Control-Allow-Headers': 'Content-Type,Authorization,x-admin-session,x-city-upload-token',
          'Access-Control-Max-Age': '600',
        },
      });
    }

    const proxyCtx = { request, path, origin, allowed, env, store, transport, clientIp, json, localDispatch };
    const proxyResponse = await handleProxyRoutes(proxyCtx);
    if (proxyResponse) return proxyResponse;

    const wechatResponse = await handleWechatGateway(request, env, json, transport);
    if (wechatResponse) return wechatResponse;

    const gameResponse = await handleGameGateway(request, env, json, transport, isAccountBanned);
    if (gameResponse) return gameResponse;

    return await handleUploadAndImportRoutes(proxyCtx);
  } catch (error: any) {
    const status = KNOWN_ERROR_STATUSES.includes(error.status) ? error.status : 503;
    return json(
      { error: status === 503 ? '上传服务暂时不可用，请稍后重试。' : error.message },
      status,
    );
  }
}
