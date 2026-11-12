import { useEffect, useRef } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import axios, { AxiosAdapter, AxiosResponse } from 'axios';

/**
 * Makes screens open instantly ("stale-while-revalidate").
 *
 * Successful GET responses are kept per logged-in user:
 * - younger than FRESH_MS -> returned instantly, no network call;
 * - younger than STALE_MS (15 min) -> returned instantly AND refreshed in the background;
 * - "tab data" (wallet, history, profile, dashboard...) is also saved on the phone,
 *   so after reopening the app those screens show the last data at once. It may be
 *   up to SAVED_MAX_AGE_MS old; it is refreshed immediately in the background and
 *   screens using useApiRevalidate() re-draw as soon as the fresh copy arrives.
 *
 * Safety:
 * - ANY POST / PUT / PATCH / DELETE clears everything (memory and phone), so the user
 *   never sees old data after changing something.
 * - Cleared on logout; keyed by the login token, so users never share data.
 * - Background refreshes (live refresh, app focus) fetch fresh data via withFreshApi()
 *   instead of wiping the cache (wiping used to throw away pre-loaded tab data).
 * - Identical GET requests made at the same moment share one network call.
 * - File downloads (responseType 'blob' etc.) are never cached.
 *
 * Opt out for one request with: axios.get(url, { noCache: true } as any)
 */
const FRESH_MS = 15 * 1000;
const STALE_MS = 15 * 60 * 1000;
const SAVED_MAX_AGE_MS = 24 * 60 * 60 * 1000;
const MAX_ENTRIES = 200;

const STORAGE_KEY = 'api_cache_v1';
const MAX_SAVED_ENTRIES = 60;
const MAX_SAVED_ENTRY_CHARS = 300_000;

// Endpoints whose data may be shown from the phone's copy (and are kept updated on screen).
const SAVABLE = [
  '/api/employee/',
  '/api/wallet/balance/',
  '/api/expenses/',
  '/api/early-salary/history/',
  '/api/group-health/employee/',
  '/api/mobile/dashboard-summary',
  '/api/wallet/withdrawals/',
  '/api/wallet/goal/',
  '/api/wallet/networth/',
  '/api/vouchers/',
  '/api/conveyance/my/',
  '/api/insurance/policies/',
  '/api/insurance/recommendations/',
  '/api/credit-cards/',
  '/api/credit-card-payments/',
];
const isSavable = (key: string) => SAVABLE.some((part) => key.includes(part));

type Entry = { at: number; response: AxiosResponse; saved?: boolean };
const cache = new Map<string, Entry>();
const inflight = new Map<string, Promise<AxiosResponse>>();
let installed = false;
let freshDepth = 0;
let hydrated: Promise<void> = Promise.resolve();

/* ---------- update notifications (for screens showing saved data) ---------- */
type Listener = (key: string) => void;
const listeners = new Set<Listener>();
const notify = (key: string) => listeners.forEach((listener) => listener(key));

/**
 * Re-run `reload` whenever a background refresh brings newer data for a URL containing
 * one of `urlParts`. The reload hits the just-refreshed cache, so it is instant.
 */
export const useApiRevalidate = (urlParts: string[], reload: () => unknown) => {
  const reloadRef = useRef(reload);
  reloadRef.current = reload;
  const partsKey = urlParts.join('|');
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const listener: Listener = (key) => {
      if (!partsKey.split('|').some((part) => key.includes(part))) return;
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => reloadRef.current(), 50); // batch several updates
    };
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
      if (timer) clearTimeout(timer);
    };
  }, [partsKey]);
};

/* ---------- saving to / loading from the phone ---------- */
let saveTimer: ReturnType<typeof setTimeout> | null = null;
const scheduleSave = () => {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    saveTimer = null;
    try {
      const entries = Array.from(cache.entries())
        .filter(([key]) => isSavable(key))
        .sort((a, b) => b[1].at - a[1].at)
        .slice(0, MAX_SAVED_ENTRIES)
        .map(([key, entry]) => ({
          key,
          at: entry.at,
          status: entry.response.status,
          data: entry.response.data,
        }))
        .filter((item) => {
          try {
            return JSON.stringify(item.data).length <= MAX_SAVED_ENTRY_CHARS;
          } catch {
            return false;
          }
        });
      AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(entries)).catch(() => undefined);
    } catch {
      // saving is best-effort
    }
  }, 800);
};

const loadSaved = async () => {
  try {
    const raw = await AsyncStorage.getItem(STORAGE_KEY);
    if (!raw) return;
    const items: { key: string; at: number; status: number; data: any }[] = JSON.parse(raw);
    const now = Date.now();
    items.forEach((item) => {
      if (!item?.key || now - item.at > SAVED_MAX_AGE_MS || cache.has(item.key)) return;
      cache.set(item.key, {
        at: item.at,
        saved: true,
        response: { data: item.data, status: item.status || 200, statusText: 'OK', headers: {}, config: {} as any },
      });
    });
  } catch {
    // ignore unreadable cache
  }
};

export const clearApiCache = () => {
  cache.clear();
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = null;
  AsyncStorage.removeItem(STORAGE_KEY).catch(() => undefined);
};

/**
 * Run `fn` so that its GET requests go to the network (and update the cache) instead of
 * using cached copies. Used by automatic background refreshes.
 */
export const withFreshApi = async <T>(fn: () => T | Promise<T>): Promise<T> => {
  freshDepth += 1;
  try {
    return await fn();
  } finally {
    freshDepth -= 1;
  }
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

/**
 * Synchronous look-up of data already in the cache (memory or the phone's saved copy).
 * Screens use it as their FIRST state, so they draw real data on the very first frame
 * instead of a spinner. Returns undefined when nothing usable is cached.
 */
export const peekApi = <T = any>(url: string): T | undefined => {
  if (!url || url.includes('undefined')) return undefined;
  const hit = cache.get(cacheKey({ url, method: 'get' }));
  if (!hit) return undefined;
  const age = Date.now() - hit.at;
  return age < (hit.saved ? SAVED_MAX_AGE_MS : STALE_MS) ? (hit.response.data as T) : undefined;
};

const sameData = (a: any, b: any) => {
  try {
    return JSON.stringify(a) === JSON.stringify(b);
  } catch {
    return false;
  }
};

export const installApiCache = () => {
  if (installed) return;
  installed = true;
  // If this axios version can't expose its adapter, simply run without the cache.
  if (typeof (axios as any).getAdapter !== 'function') return;
  const baseAdapter: AxiosAdapter = (axios as any).getAdapter(axios.defaults.adapter);
  hydrated = loadSaved();

  const cachingAdapter: AxiosAdapter = async (config) => {
    const method = (config.method || 'get').toLowerCase();
    const responseType = config.responseType || 'json';
    const skip = (config as any).noCache || (responseType !== 'json' && responseType !== 'text');

    if (method !== 'get' || skip) {
      const response = await baseAdapter(config);
      if (method !== 'get' && method !== 'head' && method !== 'options') clearApiCache();
      return response;
    }

    // Wait (briefly) for the phone's saved copy to be loaded on app start.
    await Promise.race([hydrated, new Promise((resolve) => setTimeout(resolve, 300))]);

    const key = cacheKey(config);
    const fetchAndStore = (): Promise<AxiosResponse> => {
      const pending = inflight.get(key);
      if (pending) return pending;
      const previous = cache.get(key);
      const request = baseAdapter(config)
        .then((response) => {
          if (response.status >= 200 && response.status < 300) {
            if (cache.size >= MAX_ENTRIES) {
              const oldest = cache.keys().next().value;
              if (oldest !== undefined) cache.delete(oldest);
            }
            cache.set(key, { at: Date.now(), response });
            if (isSavable(key)) scheduleSave();
            if (previous && !sameData(previous.response.data, response.data)) notify(key);
          }
          return response;
        })
        .finally(() => {
          inflight.delete(key);
        });
      inflight.set(key, request);
      return request;
    };

    if (freshDepth > 0) {
      const response = await fetchAndStore();
      return { ...response, config };
    }

    const hit = cache.get(key);
    const age = hit ? Date.now() - hit.at : Infinity;
    if (hit && !hit.saved && age < FRESH_MS) {
      return { ...hit.response, config };
    }
    const maxStale = hit?.saved ? SAVED_MAX_AGE_MS : STALE_MS;
    if (hit && age < maxStale) {
      // Show the last data immediately; refresh quietly (screens re-draw via useApiRevalidate).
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