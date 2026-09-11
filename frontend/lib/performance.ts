import axios from 'axios';

type PerfMeta = {
  startTime?: number;
};

const appStartTime = Date.now();
let axiosInterceptorInstalled = false;

const isPerfLoggingEnabled = () => {
  const explicit = typeof process !== 'undefined' ? process.env?.EXPO_PUBLIC_PERF_LOGS : undefined;
  if (explicit === 'true') return true;
  if (explicit === 'false') return false;
  return typeof __DEV__ !== 'undefined' && __DEV__;
};

const now = () => Date.now();

const sanitizeApiPath = (url?: string) => {
  if (!url) return 'unknown';
  const path = url.replace(/^https?:\/\/[^/]+/i, '').split('?')[0];
  const segments = path.split('/').filter(Boolean);
  return segments
    .map((segment, index) => {
      if (index === 0 && segment === 'api') return segment;
      if (/^[0-9a-f-]{16,}$/i.test(segment)) return ':id';
      if (/\d/.test(segment) && segment.length > 3) return ':id';
      if (segment.length > 24) return ':id';
      return segment;
    })
    .join('/');
};

export const perfNow = now;

export const perfSinceAppStart = () => now() - appStartTime;

export const perfLog = (label: string, durationMs: number, extra?: string) => {
  if (!isPerfLoggingEnabled()) return;
  const rounded = Math.max(0, Math.round(durationMs));
  console.log(`[PERF] ${label}: ${rounded} ms${extra ? ` ${extra}` : ''}`);
};

export const installAxiosPerformanceInterceptor = () => {
  if (axiosInterceptorInstalled) return;
  axiosInterceptorInstalled = true;
  axios.interceptors.request.use((config) => {
    (config as typeof config & { metadata?: PerfMeta }).metadata = {
      ...((config as typeof config & { metadata?: PerfMeta }).metadata || {}),
      startTime: now(),
    };
    return config;
  });
  axios.interceptors.response.use(
    (response) => {
      const startTime = (response.config as typeof response.config & { metadata?: PerfMeta }).metadata?.startTime;
      if (startTime) {
        perfLog('API request', now() - startTime, sanitizeApiPath(response.config.url));
      }
      return response;
    },
    (error) => {
      const config = error?.config;
      const startTime = (config as typeof config & { metadata?: PerfMeta } | undefined)?.metadata?.startTime;
      if (startTime) {
        perfLog('API request failed', now() - startTime, sanitizeApiPath(config?.url));
      }
      return Promise.reject(error);
    },
  );
};
