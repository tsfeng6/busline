import type { IncomingHttpHeaders } from 'node:http';
import { runBuslineAI } from './buslineAI';
import { handleCityDataRequest } from './cityData';

export function legacyCityDataResponse(
  method: string | undefined,
  pathname: string,
  body: unknown,
  headers: IncomingHttpHeaders,
) {
  return handleCityDataRequest(
    method,
    pathname,
    body,
    String(headers['x-admin-password'] || ''),
    String(headers['x-city-refresh-token'] || ''),
  );
}

export async function legacyAiChatResponse(body: unknown) {
  try {
    return { status: 200, body: await runBuslineAI(body) };
  } catch (error) {
    return {
      status: 400,
      body: { error: (error instanceof Error && error.message) || 'Busline AI 暂时不可用。' },
    };
  }
}
