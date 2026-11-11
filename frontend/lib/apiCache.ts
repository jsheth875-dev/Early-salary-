import axios, { AxiosAdapter, AxiosResponse } from 'axios';

/**
 * Makes revisited screens open instantly ("stale-while-revalidate").
 *
 * Successful GET responses are kept in memory per logged-in user:
 * - younger than FRESH_MS  -> returned instantly, no network call;
 * - younger than STALE_MS  -> returned instantly AND refreshed in the background,
 *                             so the next look (or the 30 s live refresh) is up to date;
 * - older                  -> fetched from the network as normal.
 *
 * Safety:
 * - ANY POST / PUT / PATCH / DELETE clears the whole cache, so the user never sees
 *   old data after changing something themselves.
 * - The cache is cleared on logout and keyed by the login token (users never share data).
 * - Identical GET requests made at the same moment share one network call.
 * - File downloads (responseType 'blob' etc.) are never cached.
 *
 * Opt out for one request with: axios.get(url, { noCache: true } as any)
 */
const FRESH_MS = 15 * 1000;
const STALE_MS = 5 * 60 * 1000;
const MAX_ENTRIES = 200;

type Entry = { at: number; response: AxiosResponse };
const cache = new Map<string, Entry>();
const inflight = new Map<string, Promise<AxiosResponse>>();
let installed = false;

export const clearApiCache = () => {
  cache.clear();
};

const cacheKey = (config: any): string => {
  const headers = config.headers || {};
  const auth = String(
    (typeof headers.get === 'function' ? headers.get('Authorization') : headers.Authorization) ||
      headers.authorization ||
      axios.defaults.headers.common?.Authorization ||
      ''
  );
  return `${auth.slice(-32)}|${axios.getUri(config)}`;
};

export const installApiCache = () => {
  if (installed) return;
  installed = true;
  // If this axios version can't expose its adapter, simply run without the cache.
  if (typeof (axios as any).getAdapter !== 'function') return;
  const baseAdapter: AxiosAdapter = (axios as any).getAdapter(axios.defaults.adapter);

  const cachingAdapter: AxiosAdapter = async (config) => {
    const method = (config.method || 'get').toLowerCase();
    const responseType = config.responseType || 'json';
    const skip = (config as any).noCache || (responseType !== 'json' && responseType !== 'text');

    if (method !== 'get' || skip) {
      const response = await baseAdapter(config);
      if (method !== 'get' && method !== 'head' && method !== 'options') clearApiCache();
      return response;
    }

    const key = cacheKey(config);
    const hit = cache.get(key);
    const age = hit ? Date.now() - hit.at : Infinity;
    if (hit && age < FRESH_MS) {
      return { ...hit.response, config };
    }

    const fetchAndStore = (): Promise<AxiosResponse> => {
      const pending = inflight.get(key);
      if (pending) return pending;
      const request = baseAdapter(config)
        .then((response) => {
          if (response.status >= 200 && response.status < 300) {
            if (cache.size >= MAX_ENTRIES) {
              const oldest = cache.keys().next().value;
              if (oldest !== undefined) cache.delete(oldest);
            }
            cache.set(key, { at: Date.now(), response });
          }
          return response;
        })
        .finally(() => {
          inflight.delete(key);
        });
      inflight.set(key, request);
      return request;
    };

    if (hit && age < STALE_MS) {
      // Show the last data immediately; refresh quietly for next time.
      fetchAndStore().catch(() => undefined);
      return { ...hit.response, config };
    }

    const response = await fetchAndStore();
    return { ...response, config };
  };

  axios.defaults.adapter = cachingAdapter;
};

/**
 * Warm the cache for screens the user is likely to open next (the bottom-bar tabs),
 * so the first tap shows data instantly instead of a full-screen spinner.
 * Failures are ignored; that screen then simply loads normally.
 */
export const prefetchApi = (urls: string[]) => {
  urls.forEach((url) => {
    axios.get(url).catch(() => undefined);
  });
};