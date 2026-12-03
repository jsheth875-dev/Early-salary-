import AsyncStorage from '@react-native-async-storage/async-storage';
import axios from 'axios';
import * as SecureStore from 'expo-secure-store';
import { router } from 'expo-router';
import { Platform } from 'react-native';

import { BACKEND_URL } from '../constants';
import { clearApiCache } from './apiCache';

const TOKEN_KEY = 'auth_token';
// "Remember this phone" token for mPIN / fingerprint login. Phone only, kept in the
// Android Keystore / iOS Keychain (expo-secure-store), never in plain storage.
const REFRESH_KEY = 'advance_pay_refresh_token';
const DEVICE_ID_KEY = 'notificationDeviceId';
const PUSH_TOKEN_KEY = 'fcmToken';
const API_GET_CACHE_TTL_MS = 20000;
const API_GET_CACHE_LIMIT = 80;
let authInterceptorConfigured = false;
let authResponseInterceptorConfigured = false;
let cachedAuthToken: string | null | undefined;

type CachedApiResponse = {
  data: unknown;
  status: number;
  statusText: string;
  headers: unknown;
  expiresAt: number;
};

const apiGetCache = new Map<string, CachedApiResponse>();

const clearApiGetCache = () => {
  apiGetCache.clear();
};

const isApiGetRequest = (config: any) =>
  String(config?.method || 'get').toLowerCase() === 'get' &&
  String(config?.url || '').includes('/api/');

// The old 20-second cache here is switched off: lib/apiCache.ts now does all caching
// (saved on the phone, background refresh, cleared after changes). Keeping both made
// background refreshes and "noCache" downloads return 20-second-old copies.
const LEGACY_GET_CACHE = false;

const isCacheableApiGet = (config: any) => {
  if (!LEGACY_GET_CACHE || !isApiGetRequest(config)) return false;
  const url = String(config?.url || '');
  return !(
    url.includes('/api/notifications') ||
    url.includes('/api/documents/') ||
    url.includes('/download') ||
    url.includes('/view')
  );
};

const stableStringify = (value: unknown): string => {
  if (!value || typeof value !== 'object') return JSON.stringify(value ?? null);
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  const objectValue = value as Record<string, unknown>;
  return `{${Object.keys(objectValue)
    .sort()
    .map((key) => `${JSON.stringify(key)}:${stableStringify(objectValue[key])}`)
    .join(',')}}`;
};

const getApiCacheKey = (config: any) => {
  const tokenKey = cachedAuthToken ? cachedAuthToken.slice(-16) : 'anonymous';
  const url = String(config?.baseURL || '') + String(config?.url || '');
  return `${tokenKey}:${url}:${stableStringify(config?.params)}`;
};

const rememberApiGet = (key: string, response: any) => {
  if (apiGetCache.size >= API_GET_CACHE_LIMIT) {
    const firstKey = apiGetCache.keys().next().value;
    if (firstKey) apiGetCache.delete(firstKey);
  }
  apiGetCache.set(key, {
    data: response.data,
    status: response.status,
    statusText: response.statusText,
    headers: response.headers,
    expiresAt: Date.now() + API_GET_CACHE_TTL_MS,
  });
};

export type AppRole = 'admin' | 'employer' | 'employee' | 'customer';

export const getStoredAuthToken = async () => {
  if (cachedAuthToken !== undefined) return cachedAuthToken;
  cachedAuthToken = await AsyncStorage.getItem(TOKEN_KEY);
  return cachedAuthToken;
};

export const applyAuthToken = (token: string | null) => {
  if (cachedAuthToken !== token) clearApiGetCache();
  cachedAuthToken = token;
  if (token) {
    axios.defaults.headers.common.Authorization = `Bearer ${token}`;
  } else {
    delete axios.defaults.headers.common.Authorization;
  }
};

export const PUBLIC_ROUTES = new Set([
  '/',
  '/login',
  '/signup',
  '/forgot-password',
  '/privacy-policy',
  '/terms-conditions',
]);

export const AUTH_ROUTES = new Set([
  '/login',
  '/signup',
  '/forgot-password',
]);

export const ROLE_HOME_ROUTES: Record<AppRole, string> = {
  admin: '/admin-panel',
  employer: '/employer-panel',
  employee: '/', // the Claude app (public/claude) is the employee home
  customer: '/',
};

const EMPLOYEE_ROUTES = new Set([
  '/dashboard',
  '/wallet',
  '/add-fund',
  '/goal-tracker',
  '/networth-calculator',
  '/my-insurance',
  '/group-health',
  '/document-locker',
  '/vouchers',
  '/profile',
  '/appearance',
  '/voucher-detail',
  '/early-salary-request',
  '/early-salary-history',
  '/personal-info',
  '/bank-details',
  '/security-privacy',
  '/notifications',
  '/help-support',
  '/location-history',
  '/pay',
  '/submit-expense',
  '/expense-history',
  '/withdraw',
  '/withdrawal-history',
  '/credit-card',
  '/credit-card-detail',
  '/scan',
  '/conveyance-history',
  '/conveyance-request',
  '/travel-request',
  '/tax-calculator',
  '/set-mpin',
  '/kyc',
  '/eligibility',
  '/my-kyc',
]);

export const ROUTE_ROLES: Record<string, AppRole[]> = {
  '/admin': ['admin'],
  '/admin-panel': ['admin'],
  '/admin-features': ['admin'],
  '/employer': ['employer'],
  '/employer-panel': ['employer'],
};

EMPLOYEE_ROUTES.forEach((route) => {
  ROUTE_ROLES[route] = ['employee', 'customer'];
});

/** True if the saved session token has run out (or will within 30 seconds). */
const tokenExpired = (token: string): boolean => {
  try {
    const part = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    const padded = part + '='.repeat((4 - (part.length % 4)) % 4);
    const payload = JSON.parse(typeof atob === 'function' ? atob(padded) : '');
    return typeof payload?.exp === 'number' && payload.exp * 1000 < Date.now() + 30000;
  } catch {
    return false;
  }
};

export const getStoredAuthUser = async () => {
  const [token, userJson] = await Promise.all([
    getStoredAuthToken(),
    AsyncStorage.getItem('user'),
  ]);
  if (!token || !userJson) return { token: null, user: null };
  let user: any;
  try {
    user = JSON.parse(userJson);
  } catch {
    await clearAuthSession();
    return { token: null, user: null };
  }
  // The session ran out (e.g. overnight): renew it BEFORE showing any screen, instead of
  // showing the dashboard for a moment and then throwing the user out to the login page.
  if (tokenExpired(token)) {
    const refreshed = await refreshSession();
    if (refreshed.ok) return { token: refreshed.token, user: refreshed.user };
    if (refreshed.reason !== 'network') {
      await clearStoredAuthSession(Boolean(await getRefreshToken()));
      return { token: null, user: null };
    }
    // Offline: show the saved data; the session is renewed when the connection is back.
  }
  return { token, user };
};

export const normalizePath = (pathname: string) => {
  if (!pathname || pathname === '/') return '/';
  const withoutQuery = pathname.split('?')[0].replace(/\/+$/, '');
  return withoutQuery || '/';
};

export const isPublicRoute = (pathname: string) => PUBLIC_ROUTES.has(normalizePath(pathname));

export const isAuthRoute = (pathname: string) => AUTH_ROUTES.has(normalizePath(pathname));

export const allowedRolesForRoute = (pathname: string) => {
  const normalized = normalizePath(pathname);
  return ROUTE_ROLES[normalized] || ['employee', 'customer'];
};

export const getHomeRouteForRole = (role?: string) => ROLE_HOME_ROUTES[(role || '') as AppRole] || '/';

export const canAccessRoute = (pathname: string, role?: string) => {
  if (isPublicRoute(pathname)) return true;
  return allowedRolesForRoute(pathname).includes((role || '') as AppRole);
};

export const installAuthInterceptor = () => {
  if (authInterceptorConfigured) return;
  authInterceptorConfigured = true;
  axios.interceptors.request.use((config) => {
    if (cachedAuthToken) config.headers.Authorization = `Bearer ${cachedAuthToken}`;
    else if (config.headers?.Authorization) delete config.headers.Authorization;
    if (isCacheableApiGet(config)) {
      const cacheKey = getApiCacheKey(config);
      const cached = apiGetCache.get(cacheKey);
      if (cached && cached.expiresAt > Date.now()) {
        (config as any).adapter = async () => ({
          data: cached.data,
          status: cached.status,
          statusText: cached.statusText,
          headers: cached.headers,
          config,
          request: { fromMemoryCache: true },
        });
      }
      (config as any).metadata = {
        ...((config as any).metadata || {}),
        apiCacheKey: cacheKey,
      };
    }
    return config;
  });
};

export const storeRefreshToken = async (token?: string | null) => {
  if (Platform.OS === 'web') {
    // Website (admin / employer portals): keep the saved login in this browser so the session
    // renews by itself and nobody is logged out until they press Logout.
    try {
      if (typeof window === 'undefined') return;
      if (token) window.localStorage.setItem(REFRESH_KEY, token);
      else window.localStorage.removeItem(REFRESH_KEY);
    } catch {
      // private mode / storage blocked: normal 8-hour session
    }
    return;
  }
  try {
    if (token) await SecureStore.setItemAsync(REFRESH_KEY, token);
    else await SecureStore.deleteItemAsync(REFRESH_KEY);
  } catch {
    // Secure storage unavailable: quick login falls back to password after the session ends.
  }
};

export const getRefreshToken = async (): Promise<string | null> => {
  if (Platform.OS === 'web') {
    try {
      return typeof window !== 'undefined' ? window.localStorage.getItem(REFRESH_KEY) : null;
    } catch {
      return null;
    }
  }
  try {
    return await SecureStore.getItemAsync(REFRESH_KEY);
  } catch {
    return null;
  }
};

type SessionListener = (user: any, token: string) => void;
const sessionListeners = new Set<SessionListener>();
/** lib/session.tsx listens so the app's state follows a silent session refresh. */
export const onSessionRefreshed = (listener: SessionListener) => {
  sessionListeners.add(listener);
  return () => { sessionListeners.delete(listener); };
};

export type RefreshResult =
  | { ok: true; user: any; token: string }
  | { ok: false; reason: 'none' | 'network' | 'rejected'; message?: string };

let refreshInFlight: Promise<RefreshResult> | null = null;

/**
 * Get a fresh session using the phone's saved refresh token.
 * Called after the user unlocks with mPIN / fingerprint, and automatically when the
 * server says the session expired (401). Only one refresh runs at a time.
 */
export const refreshSession = (): Promise<RefreshResult> => {
  if (refreshInFlight) return refreshInFlight;
  refreshInFlight = (async (): Promise<RefreshResult> => {
    const refreshToken = await getRefreshToken();
    if (!refreshToken) return { ok: false, reason: 'none' };
    try {
      const res = await axios.post(`${BACKEND_URL}/api/refresh-session`, { refresh_token: refreshToken });
      const { user, token, refresh_token: nextRefresh } = res.data || {};
      if (!user || !token) return { ok: false, reason: 'rejected' };
      await AsyncStorage.setItem('user', JSON.stringify(user));
      await storeAuthToken(token);
      if (nextRefresh) await storeRefreshToken(nextRefresh);
      sessionListeners.forEach((listener) => listener(user, token));
      return { ok: true, user, token };
    } catch (error: any) {
      const status = error?.response?.status;
      if (!status || status >= 500) return { ok: false, reason: 'network' };
      // 404/405: the server is an older version without this feature. Keep the saved login
      // and carry on with the current session instead of forcing a password login.
      if (status === 404 || status === 405) return { ok: false, reason: 'none' };
      await storeRefreshToken(null);
      const detail = error?.response?.data?.detail;
      return { ok: false, reason: 'rejected', message: typeof detail === 'string' ? detail : undefined };
    }
  })().finally(() => {
    refreshInFlight = null;
  });
  return refreshInFlight;
};

// keepDeviceLogin: logging out keeps the phone's saved login (refresh token, in the phone's
// secure storage) so the same person can come back with mPIN / fingerprint, like GPay.
// It is removed when a different account logs in, after "Forgot mPIN", after 5 wrong mPINs,
// or when the password changes (the server then rejects it).
const clearStoredAuthSession = async (keepDeviceLogin = false) => {
  await AsyncStorage.removeItem('user');
  await AsyncStorage.removeItem(TOKEN_KEY);
  // The website has no mPIN, so Logout there always forgets the saved login.
  if (!keepDeviceLogin || Platform.OS === 'web') await storeRefreshToken(null);
  applyAuthToken(null);
};

/** Forget the phone's saved login completely (next login needs the password). */
export const forgetDeviceLogin = async () => {
  await storeRefreshToken(null);
};

const goToLogin = () => {
  if (Platform.OS === 'web') {
    if (typeof window !== 'undefined' && window.location && window.location.pathname !== '/login') {
      window.location.replace('/login');
    }
    return;
  }
  try {
    router.replace('/');
  } catch {
    // navigation not ready yet; the login screen will show on next start
  }
};

export const installAuthResponseInterceptor = () => {
  if (authResponseInterceptorConfigured) return;
  authResponseInterceptorConfigured = true;
  axios.interceptors.response.use(
    (response) => {
      const cacheKey = (response.config as any)?.metadata?.apiCacheKey;
      if (cacheKey && isCacheableApiGet(response.config) && response.status >= 200 && response.status < 300) {
        rememberApiGet(cacheKey, response);
      }
      if (!isApiGetRequest(response.config)) clearApiGetCache();
      return response;
    },
    async (error) => {
      const status = error?.response?.status;
      const url = String(error?.config?.url || '');
      const isAuthEndpoint =
        url.includes('/api/login') ||
        url.includes('/api/signup') ||
        url.includes('/api/forgot-password') ||
        url.includes('/api/reset-password') ||
        url.includes('/api/change-initial-password') ||
        url.includes('/api/refresh-session');

      if (status === 401 && !isAuthEndpoint) {
        // Phone app: the 8-hour session ran out -> renew it quietly and retry once.
        if (error?.config && !(error.config as any).__sessionRetried) {
          const refreshed = await refreshSession();
          if (refreshed.ok) {
            const retry = { ...error.config, __sessionRetried: true } as any;
            retry.headers = { ...(retry.headers || {}), Authorization: `Bearer ${refreshed.token}` };
            return axios(retry);
          }
          if (refreshed.reason === 'network') return Promise.reject(error);
        }
        await clearStoredAuthSession();
        goToLogin();
      }
      if (error?.config && !isApiGetRequest(error.config)) clearApiGetCache();
      return Promise.reject(error);
    },
  );
};

export const configureAuthHeader = async () => {
  installAuthInterceptor();
  installAuthResponseInterceptor();
  const token = await getStoredAuthToken();
  applyAuthToken(token);
  return token;
};

export const storeAuthToken = async (token: string) => {
  await AsyncStorage.setItem(TOKEN_KEY, token);
  applyAuthToken(token);
};

export const saveAuthSession = async (user: any, token: string, refreshToken?: string | null) => {
  try {
    const previous = JSON.parse((await AsyncStorage.getItem('user')) || 'null');
    const prevId = previous?.id || previous?.employee_id;
    const nextId = user?.id || user?.employee_id;
    if (prevId && nextId && prevId !== nextId) clearApiCache(); // a different person logged in
  } catch {
    clearApiCache();
  }
  await AsyncStorage.setItem('user', JSON.stringify(user));
  await storeAuthToken(token);
  if (refreshToken !== undefined) await storeRefreshToken(refreshToken);
  if (Platform.OS === 'web' && typeof window !== 'undefined') {
    window.localStorage.removeItem('last_activity_at');
  }
  applyAuthToken(token);
  void (async () => {
    const deviceId = await AsyncStorage.getItem(DEVICE_ID_KEY);
    const pushToken = await AsyncStorage.getItem(PUSH_TOKEN_KEY);
    if (deviceId && pushToken) {
      try {
        await axios.post(`${BACKEND_URL}/api/notifications/register-token`, {
          device_id: deviceId,
          device_type: Platform.OS,
          fcm_token: pushToken,
        });
      } catch {
        // Push registration is best-effort and must not block login.
      }
    }
  })();
};

export const clearAuthSession = async (options: { keepDeviceLogin?: boolean } = {}) => {
  clearApiCache(); // never show one user's cached data to the next
  const token = await getStoredAuthToken();
  const deviceId = await AsyncStorage.getItem(DEVICE_ID_KEY);
  if (token && deviceId) {
    try {
      axios.defaults.headers.common.Authorization = `Bearer ${token}`;
      await axios.delete(`${BACKEND_URL}/api/notifications/token/${encodeURIComponent(deviceId)}`);
    } catch {
      // Notification cleanup is best-effort and must not block logout.
    }
  }
  await clearStoredAuthSession(options.keepDeviceLogin === true);
};

installAuthInterceptor();
installAuthResponseInterceptor();