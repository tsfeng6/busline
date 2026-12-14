/**
 * Versioned Cache API layer + in-flight request deduplication for large city-data
 * index JSON files (`overview-map.json`, `transit-map.json`, `transit.json`).
 *
 * Uses tiny `publication.json` (145 bytes) to validate cached index files so repeat
 * visits avoid re-downloading 2+ MB of JSON, while eagerly prefetching in parallel
 * with AMap SDK initialization on cold visits.
 */

const CACHE_NAME = 'busline-city-index-v1';
const COMMIT_HEADER = 'x-busline-commit';

let publicationCommitTask: Promise<string | null> | undefined;
let publicationCommitAt = 0;
const inFlight = new Map<string, Promise<unknown>>();

function canUseCacheStorage(): boolean {
  return typeof window !== 'undefined' && typeof caches !== 'undefined';
}

function normalizeBaseUrl(baseUrl: string): string {
  if (!baseUrl || baseUrl === './' || baseUrl === '.') return '/';
  return baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`;
}

export function getPublicationCommit(baseUrl: string, forceRefresh = false): Promise<string | null> {
  const normalizedBase = normalizeBaseUrl(baseUrl);
  if (publicationCommitTask && !forceRefresh && Date.now() - publicationCommitAt < 30_000) {
    return publicationCommitTask;
  }
  publicationCommitAt = Date.now();
  publicationCommitTask = (async () => {
    try {
      const res = await globalThis.fetch(`${normalizedBase}city-data/v1/publication.json`, {
        cache: 'no-cache',
        redirect: 'error',
      });
      if (!res.ok) return null;
      const data = await res.json();
      return typeof data?.commit === 'string' && data.commit ? data.commit : null;
    } catch {
      return null;
    }
  })();
  return publicationCommitTask;
}

export async function fetchVersionedIndexJson<T = unknown>(
  baseUrl: string,
  file: string,
  options: { query?: string; signal?: AbortSignal; forceRefresh?: boolean } = {},
): Promise<T> {
  const normalizedBase = normalizeBaseUrl(baseUrl);
  const { query = '', signal, forceRefresh = false } = options;
  const url = `${normalizedBase}city-data/v1/${file}${query}`;
  const dedupKey = `${file}:${query}`;

  if (!forceRefresh) {
    const existing = inFlight.get(dedupKey);
    if (existing) return existing as Promise<T>;
  }

  const task = (async (): Promise<T> => {
    const commit = canUseCacheStorage() ? await getPublicationCommit(baseUrl, forceRefresh) : null;

    if (canUseCacheStorage() && commit && !forceRefresh) {
      try {
        const cache = await caches.open(CACHE_NAME);
        const cached = await cache.match(url);
        if (cached && cached.headers.get(COMMIT_HEADER) === commit) {
          return (await cached.json()) as T;
        }
      } catch {
        // Ignore Cache API errors (quota/private mode) and fall through to network
      }
    }

    const response = await globalThis.fetch(url, {
      cache: 'no-cache',
      redirect: 'error',
      signal,
    });
    if (!response.ok) throw Error(`Index unavailable: ${file}`);

    const text = await response.text();
    const parsed = JSON.parse(text) as T;

    if (canUseCacheStorage() && commit) {
      void caches.open(CACHE_NAME).then(cache =>
        cache.put(
          url,
          new Response(text, {
            headers: {
              'Content-Type': 'application/json; charset=utf-8',
              [COMMIT_HEADER]: commit,
            },
          }),
        ),
      ).catch(() => {
        // Ignore Cache API write errors (storage quota or private mode)
      });
    }

    return parsed;
  })();

  if (!forceRefresh) {
    inFlight.set(dedupKey, task);
    void task.finally(() => {
      if (inFlight.get(dedupKey) === task) inFlight.delete(dedupKey);
    });
  }

  return task;
}

/**
 * Eagerly warm `publication.json`, `overview-map.json`, and (when zoomed into detail)
 * `transit-map.json` in parallel with AMap SDK loading.
 */
export function prefetchMapIndices(baseUrl: string): void {
  if (typeof window === 'undefined') return;
  void getPublicationCommit(baseUrl);
  void fetchVersionedIndexJson(baseUrl, 'overview-map.json', { query: '?v=local-games-v1' }).catch(() => {
    // Fallback will be handled by loadPublishedOverview
  });
  try {
    const savedZoom = parseFloat(window.localStorage.getItem('map_zoom') || '11');
    if (savedZoom >= 10) {
      void fetchVersionedIndexJson(baseUrl, 'transit-map.json').catch(() => {
        // Fallback will be handled by ViewportTransitLayer
      });
    }
  } catch {
    // Ignore storage access errors in restricted browsers
  }
}
