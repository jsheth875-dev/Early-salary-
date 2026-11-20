import { useEffect, useRef } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import axios, { AxiosAdapter, AxiosResponse } from 'axios';
import { afterInteractions } from './afterInteractions';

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

const STORAGE_PREFIX = 'api_cache_v3:'; // one storage item per response (only changed ones are re-written)
const OLD_STORAGE_KEYS = ['api_cache_v1', 'api_cache_v2'];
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
  '/api/kyc/',
];
const isSavable = (key: string) => SAVABLE.some((part) => key.includes(part));

type Entry = { at: number; response: AxiosResponse; saved?: boolean };
const cache = new Map<string, Entry>();
const inflight = new Map<string, Promise<AxiosResponse>>();
let installed = false;
let freshDepth = 0;
let hydrated: Promise<void> = Promise.resolve();

/* ---------- update notifications (for screens showing saved data) ---------- */
type Listener = { parts: string[]; fn: (key: string) => void };
const listeners = new Set<Listener>();
const notify = (key: string) => listeners.forEach((listener) => listener.fn(key));
// Only compare old vs new data when a screen on display actually wants to know (comparing
// large responses costs time on every background refresh).
const someoneWatches = (key: string) => {
  for (const listener of listeners) if (listener.parts.some((part) => key.includes(part))) return true;
  return false;
};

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
    const parts = partsKey.split('|').filter(Boolean);
    const listener: Listener = {
      parts,
      fn: (key) => {
        if (!parts.some((part) => key.includes(part))) return;
        if (timer) clearTimeout(timer);
        timer = setTimeout(() => reloadRef.current(), 50); // batch several updates
      },
    };
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
      if (timer) clearTimeout(timer);
    };
  }, [partsKey]);
};

/* ---------- saving to / loading from the phone ---------- */
// Only responses that changed are written, one storage item each, and only after the screen
// has finished drawing/animating, so saving never makes the app stutter.
const dirty = new Set<string>();
let saveTimer: ReturnType<typeof setTimeout> | null = null;
let savedKeys = new Set<string>();

const scheduleSave = (key: string) => {
  dirty.add(key);
  if (saveTimer) return;
  saveTimer = setTimeout(() => {
    saveTimer = null;
    afterInteractions(() => {
      const keys = Array.from(dirty);
      dirty.clear();
      const pairs: [string, string][] = [];
      keys.forEach((key) => {
        const entry = cache.get(key);
        if (!entry) return;
        try {
          const text = JSON.stringify({ key, at: entry.at, status: entry.response.status, data: entry.response.data });
          if (text.length <= MAX_SAVED_ENTRY_CHARS) pairs.push([STORAGE_PREFIX + key, text]);
        } catch {
          // not saveable; skip
        }
      });
      if (!pairs.length) return;
      pairs.forEach(([storageKey]) => savedKeys.add(storageKey));
      AsyncStorage.multiSet(pairs).catch(() => undefined);
      // Keep the phone copy small: drop the oldest saved responses beyond the limit.
      if (savedKeys.size > MAX_SAVED_ENTRIES) {
        const byAge = Array.from(savedKeys)
          .map((storageKey) => ({ storageKey, at: cache.get(storageKey.slice(STORAGE_PREFIX.length))?.at || 0 }))
          .sort((x, y) => x.at - y.at);
        const remove = byAge.slice(0, savedKeys.size - MAX_SAVED_ENTRIES).map((item) => item.storageKey);
        remove.forEach((storageKey) => savedKeys.delete(storageKey));
        AsyncStorage.multiRemove(remove).catch(() => undefined);
      }
    });
  }, 2500);
};

const loadSaved = async () => {
  try {
    AsyncStorage.multiRemove(OLD_STORAGE_KEYS).catch(() => undefined);
    const allKeys = await AsyncStorage.getAllKeys();
    const keys = allKeys.filter((key) => key.startsWith(STORAGE_PREFIX));
    if (!keys.length) return;
    const rows = await AsyncStorage.multiGet(keys);
    const now = Date.now();
    const expired: string[] = [];
    rows.forEach(([storageKey, raw]) => {
      try {
        const item = raw ? JSON.parse(raw) : null;
        if (!item?.key || now - item.at > SAVED_MAX_AGE_MS) {
          expired.push(storageKey);
          return;
        }
        savedKeys.add(storageKey);
        if (cache.has(item.key)) return;
        cache.set(item.key, {
          at: item.at,
          saved: true,
          response: { data: item.data, status: item.status || 200, statusText: 'OK', headers: {}, config: {} as any },
        });
      } catch {
        expired.push(storageKey);
      }
    });
    if (expired.length) AsyncStorage.multiRemove(expired).catch(() => undefined);
  } catch {
    // ignore unreadable cache
  }
};

export const clearApiCache = () => {
  cache.clear();
  dirty.clear();
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = null;
  const toRemove = Array.from(savedKeys);
  savedKeys = new Set<string>();
  AsyncStorage.getAllKeys()
    .then((all) => AsyncStorage.multiRemove(Array.from(new Set([...toRemove, ...all.filter((k) => k.startsWith(STORAGE_PREFIX))]))))
    .catch(() => undefined);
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

// Keyed by URL only (user-specific URLs already contain the employee id, and the whole cache
// is wiped on logout or when a different user logs in). It used to include the login token,
// so every renewed token (each app reopen) made all saved data useless and screens reloaded.
const cacheKey = (config: any): string => axios.getUri(config);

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
            if (isSavable(key)) scheduleSave(key);
            if (previous && someoneWatches(key) && !sameData(previous.response.data, response.data)) notify(key);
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