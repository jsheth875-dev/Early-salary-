import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef } from 'react';
import { AppState, Platform } from 'react-native';
import { withFreshApi } from './apiCache';

type RefreshReason = 'screen-focus' | 'app-focus' | 'visibility' | 'online' | 'interval';
type RefreshCallback = (reason: RefreshReason) => void | Promise<void>;

interface LiveRefreshOptions {
  enabled?: boolean;
  intervalMs?: number;
  resource?: string;
  staleTimeMs?: number;
  getLastFetched?: () => number;
  isResourceVisible?: () => boolean;
}

const refreshMetrics = {
  TOTAL_REFRESH_TRIGGERS: 0,
  TOTAL_REFRESH_SKIPPED: 0,
  TOTAL_API_REFRESH_REQUESTS: 0,
  DUPLICATE_REQUESTS_PREVENTED: 0,
};

const isRefreshLoggingEnabled = () => {
  const explicit = typeof process !== 'undefined' ? process.env?.EXPO_PUBLIC_PERF_LOGS : undefined;
  if (explicit === 'true') return true;
  if (explicit === 'false') return false;
  return typeof __DEV__ !== 'undefined' && __DEV__;
};

const logRefreshPerf = (message: string) => {
  if (!isRefreshLoggingEnabled()) return;
  console.log(`[PERF] ${message}`);
};

const logMetrics = () => {
  logRefreshPerf(
    `REFRESH_METRICS TOTAL_REFRESH_TRIGGERS=${refreshMetrics.TOTAL_REFRESH_TRIGGERS} ` +
      `TOTAL_REFRESH_SKIPPED=${refreshMetrics.TOTAL_REFRESH_SKIPPED} ` +
      `TOTAL_API_REFRESH_REQUESTS=${refreshMetrics.TOTAL_API_REFRESH_REQUESTS} ` +
      `DUPLICATE_REQUESTS_PREVENTED=${refreshMetrics.DUPLICATE_REQUESTS_PREVENTED}`,
  );
};

export const useLiveDataRefresh = (
  callback: RefreshCallback,
  dependencies: any[] = [],
  options: LiveRefreshOptions = {},
) => {
  const {
    enabled = true,
    intervalMs = 30000,
    resource = 'unknown',
    staleTimeMs = 30000,
    getLastFetched,
    isResourceVisible,
  } = options;
  const callbackRef = useRef(callback);
  const runningRef = useRef(false);
  const focusedRef = useRef(false);
  const appActiveRef = useRef(AppState.currentState === 'active');

  useEffect(() => {
    callbackRef.current = callback;
  }, [callback]);

  const runRefresh = useCallback(async (reason: RefreshReason) => {
    if (!enabled) return;
    refreshMetrics.TOTAL_REFRESH_TRIGGERS += 1;
    logRefreshPerf(`REFRESH_TRIGGER resource=${resource} reason=${reason}`);
    if (!focusedRef.current) {
      refreshMetrics.TOTAL_REFRESH_SKIPPED += 1;
      logRefreshPerf(`REFRESH_SKIPPED resource=${resource} reason=screen-inactive`);
      logMetrics();
      return;
    }
    if (Platform.OS === 'web' && typeof document !== 'undefined' && document.hidden) {
      refreshMetrics.TOTAL_REFRESH_SKIPPED += 1;
      logRefreshPerf(`REFRESH_SKIPPED resource=${resource} reason=hidden`);
      logMetrics();
      return;
    }
    if (Platform.OS !== 'web' && !appActiveRef.current) {
      refreshMetrics.TOTAL_REFRESH_SKIPPED += 1;
      logRefreshPerf(`REFRESH_SKIPPED resource=${resource} reason=background`);
      logMetrics();
      return;
    }
    if (isResourceVisible && !isResourceVisible()) {
      refreshMetrics.TOTAL_REFRESH_SKIPPED += 1;
      logRefreshPerf(`REFRESH_SKIPPED resource=${resource} reason=resource-inactive`);
      logMetrics();
      return;
    }
    if (staleTimeMs === Number.POSITIVE_INFINITY) {
      refreshMetrics.TOTAL_REFRESH_SKIPPED += 1;
      logRefreshPerf(`REFRESH_SKIPPED resource=${resource} reason=no-automatic-polling`);
      logMetrics();
      return;
    }
    const lastFetched = getLastFetched?.() || 0;
    if (lastFetched > 0 && Date.now() - lastFetched < staleTimeMs) {
      refreshMetrics.TOTAL_REFRESH_SKIPPED += 1;
      logRefreshPerf(`REFRESH_SKIPPED resource=${resource} reason=fresh`);
      logMetrics();
      return;
    }
    if (runningRef.current) {
      refreshMetrics.DUPLICATE_REQUESTS_PREVENTED += 1;
      logRefreshPerf(`REFRESH_SKIPPED resource=${resource} reason=duplicate-in-flight`);
      logMetrics();
      return;
    }
    runningRef.current = true;
    try {
      refreshMetrics.TOTAL_API_REFRESH_REQUESTS += 1;
      // Opening a screen may use cached data; automatic background refreshes fetch fresh data
      // for themselves (they used to wipe the whole cache, throwing away pre-loaded tab data).
      if (reason === 'screen-focus') await callbackRef.current(reason);
      else await withFreshApi(() => callbackRef.current(reason));
    } finally {
      runningRef.current = false;
      logMetrics();
    }
  }, [enabled, getLastFetched, isResourceVisible, resource, staleTimeMs]);

  useFocusEffect(
    useCallback(() => {
      focusedRef.current = true;
      runRefresh('screen-focus');
      return () => {
        focusedRef.current = false;
      };
    }, [runRefresh, ...dependencies]),
  );

  useEffect(() => {
    if (!enabled) return undefined;

    const interval = setInterval(() => {
      runRefresh('interval');
    }, intervalMs);

    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      const refreshWhenVisible = () => {
        runRefresh('visibility');
      };
      const refreshWhenOnline = () => runRefresh('online');
      window.addEventListener('focus', refreshWhenVisible);
      window.addEventListener('online', refreshWhenOnline);
      document.addEventListener('visibilitychange', refreshWhenVisible);

      return () => {
        clearInterval(interval);
        window.removeEventListener('focus', refreshWhenVisible);
        window.removeEventListener('online', refreshWhenOnline);
        document.removeEventListener('visibilitychange', refreshWhenVisible);
      };
    }

    const subscription = AppState.addEventListener('change', (state) => {
      appActiveRef.current = state === 'active';
      if (state === 'active') runRefresh('app-focus');
    });

    return () => {
      clearInterval(interval);
      subscription.remove();
    };
  }, [enabled, intervalMs, runRefresh]);
};