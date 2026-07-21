import AsyncStorage from '@react-native-async-storage/async-storage';
import axios from 'axios';
import { Platform } from 'react-native';

import { BACKEND_URL } from '../constants';

const TOKEN_KEY = 'auth_token';
const DEVICE_ID_KEY = 'notificationDeviceId';
const PUSH_TOKEN_KEY = 'fcmToken';
let authInterceptorConfigured = false;
let authResponseInterceptorConfigured = false;

export type AppRole = 'admin' | 'employer' | 'employee' | 'customer';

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
    AsyncStorage.getItem(TOKEN_KEY),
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
  axios.interceptors.request.use(async (config) => {
    const token = await AsyncStorage.getItem(TOKEN_KEY);
    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
    } else if (config.headers?.Authorization) {
      delete config.headers.Authorization;
    }
    return config;
  });
};

const clearStoredAuthSession = async () => {
  await AsyncStorage.removeItem('user');
  await AsyncStorage.removeItem(TOKEN_KEY);
  delete axios.defaults.headers.common.Authorization;
};

export const installAuthResponseInterceptor = () => {
  if (authResponseInterceptorConfigured) return;
  authResponseInterceptorConfigured = true;
  axios.interceptors.response.use(
    (response) => response,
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
      return Promise.reject(error);
    },
  );
};

export const configureAuthHeader = async () => {
  installAuthInterceptor();
  installAuthResponseInterceptor();
  const token = await AsyncStorage.getItem(TOKEN_KEY);
  if (token) {
    axios.defaults.headers.common.Authorization = `Bearer ${token}`;
  } else {
    delete axios.defaults.headers.common.Authorization;
  }
  return token;
};

export const saveAuthSession = async (user: any, token: string) => {
  await AsyncStorage.setItem('user', JSON.stringify(user));
  await AsyncStorage.setItem(TOKEN_KEY, token);
  axios.defaults.headers.common.Authorization = `Bearer ${token}`;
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
};

export const clearAuthSession = async () => {
  const token = await AsyncStorage.getItem(TOKEN_KEY);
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
