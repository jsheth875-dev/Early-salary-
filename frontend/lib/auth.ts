import AsyncStorage from '@react-native-async-storage/async-storage';
import axios from 'axios';
import { Platform } from 'react-native';

import { BACKEND_URL } from '../constants';
import { clearApiCache } from './apiCache';

const TOKEN_KEY = 'auth_token';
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
  '/',
  '/login',
  '/signup',
  '/forgot-password',
]);

export const ROLE_HOME_ROUTES: Record<AppRole, string> = {
  admin: '/admin-panel',
  employer: '/employer-panel',
  employee: '/dashboard',
  customer: '/dashboard',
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
]);

export const ROUTE_ROLES: Record<string, AppRole[]> = {
  '/admin': ['admin'],
  '/admin-panel': ['admin'],
  '/employer': ['employer'],
  '/employer-panel': ['employer'],
};

EMPLOYEE_ROUTES.forEach((route) => {
  ROUTE_ROLES[route] = ['employee', 'customer'];
});

export const getStoredAuthUser = async () => {
  const [token, userJson] = await Promise.all([
    getStoredAuthToken(),
    AsyncStorage.getItem('user'),
  ]);
  if (!token || !userJson) return { token: null, user: null };
  try {
    return { token, user: JSON.parse(userJson) };
  } catch {
    await clearAuthSession();
    return { token: null, user: null };
  }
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

export const getHomeRouteForRole = (role?: string) => ROLE_HOME_ROUTES[(role || '') as AppRole] || '/dashboard';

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

const clearStoredAuthSession = async () => {
  await AsyncStorage.removeItem('user');
  await AsyncStorage.removeItem(TOKEN_KEY);
  applyAuthToken(null);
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
        url.includes('/api/change-initial-password');

      if (status === 401 && !isAuthEndpoint) {
        await clearStoredAuthSession();
        if (typeof window !== 'undefined' && window.location?.pathname !== '/login') {
          window.location.replace('/login');
        }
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

export const saveAuthSession = async (user: any, token: string) => {
  await AsyncStorage.setItem('user', JSON.stringify(user));
  await storeAuthToken(token);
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

export const clearAuthSession = async () => {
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
  await clearStoredAuthSession();
};

installAuthInterceptor();
installAuthResponseInterceptor();