export function secureJobEndpoint(value: string | undefined, message: string) {
  let url: URL;
  try {
    url = new URL(value || '');
  } catch {
    throw Error(message);
  }
  if (url.protocol !== 'https:' || url.username || url.password) throw Error(message);
  return url;
}

export function cityUpdateStoreConfig(env: NodeJS.ProcessEnv, token: string) {
  return {
    repo: env.GITHUB_REPOSITORY || 'tsfeng6/busline',
    branch: env.CITY_DATA_GITHUB_BRANCH || 'busline-data',
    token,
    enabled: true,
  };
}

export function requireAmapServiceKey(key: string, message: string) {
  if (!key) throw Error(message);
}
