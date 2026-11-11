import axios, { AxiosAdapter, AxiosResponse } from 'axios';

/**
 * Makes revisited screens open instantly.
 *
 * - Successful GET responses are kept in memory for CACHE_TTL_MS, per logged-in user.
 *   Coming back to a screen within that time shows its data immediately.
 * - Identical GET requests made at the same moment share one network call.
 * - ANY POST / PUT / PATCH / DELETE clears the whole cache, so the app never
 *   shows old data after the user changes something.
 * - Live-refresh polling runs every 30 s, longer than the TTL, so it still gets fresh data.
 * - File downloads (responseType 'blob' etc.) are never cached.
 *
 * Opt out for one request with: axios.get(url, { noCache: true } as any)
 */
const CACHE_TTL_MS = 15000;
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
    if (hit && Date.now() - hit.at < CACHE_TTL_MS) {
      return { ...hit.response, config };
    }

    const pending = inflight.get(key);
    if (pending) {
      const shared = await pending;
      return { ...shared, config };
    }

    const request = baseAdapter(config);
    inflight.set(key, request);
    try {
      const response = await request;
      if (response.status >= 200 && response.status < 300) {
        if (cache.size >= MAX_ENTRIES) {
          const oldest = cache.keys().next().value;
          if (oldest !== undefined) cache.delete(oldest);
        }
        cache.set(key, { at: Date.now(), response });
      }
      return response;
    } finally {
      inflight.delete(key);
    }
  };

  axios.defaults.adapter = cachingAdapter;
};
