const envBackendUrl =
  typeof process !== 'undefined' ? process.env?.EXPO_PUBLIC_BACKEND_URL : undefined;

const isBrowser =
  typeof window !== 'undefined' && typeof window.location !== 'undefined';

const isLocalBrowser =
  isBrowser && ['localhost', '127.0.0.1'].includes(window.location.hostname);

const isLocalBackendUrl =
  typeof envBackendUrl === 'string' &&
  (envBackendUrl.includes('localhost') || envBackendUrl.includes('127.0.0.1'));

const browserBackendUrl =
  isBrowser && !isLocalBrowser
    ? window.location.origin
    : 'http://localhost:8001';

const productionBackendUrl = 'https://early-salary.vercel.app';

export const BACKEND_URL =
  isBrowser && !isLocalBrowser && isLocalBackendUrl
    ? browserBackendUrl
    : envBackendUrl || (isBrowser ? browserBackendUrl : productionBackendUrl);
