import { router, Stack, usePathname } from 'expo-router';
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, AppState, Platform, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { ThemeProvider } from '../theme';
import AppFooter from '../components/AppFooter';
import {
  canAccessRoute,
  getHomeRouteForRole,
  isAuthRoute,
  isPublicRoute,
} from '../lib/auth';
import { installAxiosPerformanceInterceptor, perfLog, perfNow, perfSinceAppStart } from '../lib/performance';
import { AuthProvider, useAuth } from '../lib/session';
import { installApiCache } from '../lib/apiCache';
import { warmBackend } from '../lib/warmup';
import SecurityGate, { lockAppNow, noteAppTouch } from '../components/SecurityGate';
import { afterInteractions } from '../lib/afterInteractions';
import AppDialogHost from '../components/AppDialogHost';
import UniverseSplash from '../components/UniverseSplash';
import UpdateGate from '../components/UpdateGate';
import { useClaudeFonts } from '../lib/fonts';

// Phone app locks (does not log out) after this long without a touch.
const IDLE_LOGOUT_MS = 5 * 60 * 1000;
const NOTIFICATION_BOOT_DELAY_MS = 1500;

const NotificationBootstrap = lazy(() => import('../components/NotificationBootstrap'));

export default function RootLayout() {
  installAxiosPerformanceInterceptor();
  installApiCache();
  warmBackend();

  return (
    <AuthProvider>
      <RootLayoutContent />
    </AuthProvider>
  );
}

function RootLayoutContent() {
  const pathname = usePathname();
  const { user, token, authenticated, restoring, signOut } = useAuth();
  // Claude fonts (Sora + Inter) load before the first screen so nothing flashes in the system font.
  const fontsReady = useClaudeFonts();
  const initializing = restoring || !fontsReady;
  const [notificationsReady, setNotificationsReady] = useState(false);
  const idleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const loggingOutRef = useRef(false);
  const lastActivityRef = useRef(Date.now());
  const startupLoggedRef = useRef(false);

  useEffect(() => {
    if (restoring) return;
    const guardStart = perfNow();
    const normalizedPublic = isPublicRoute(pathname);
    try {
      if (!token || !user) {
        if (!normalizedPublic) router.replace('/'); // Claude sign-in
        return;
      }

      if (isAuthRoute(pathname)) {
        router.replace(getHomeRouteForRole(user.role) as any);
        return;
      }

      if (!canAccessRoute(pathname, user.role)) {
        router.replace(getHomeRouteForRole(user.role) as any);
      }
    } finally {
      perfLog('AUTH_GUARD', perfNow() - guardStart, pathname);
    }
  }, [pathname, restoring, token, user]);

  useEffect(() => {
    if (!initializing && !startupLoggedRef.current) {
      startupLoggedRef.current = true;
      perfLog('App startup', perfSinceAppStart());
      perfLog('Time to first usable screen', perfSinceAppStart());
    }
  }, [initializing]);

  useEffect(() => {
    if (!authenticated || restoring || isPublicRoute(pathname)) {
      setNotificationsReady(false);
      return undefined;
    }

    let timer: ReturnType<typeof setTimeout> | null = null;
    const interactionTask = afterInteractions(() => {
      timer = setTimeout(() => setNotificationsReady(true), NOTIFICATION_BOOT_DELAY_MS);
    });

    return () => {
      if (timer) clearTimeout(timer);
      interactionTask.cancel?.();
    };
  }, [authenticated, pathname, restoring]);

  const clearIdleTimer = useCallback(() => {
    if (idleTimerRef.current) {
      clearTimeout(idleTimerRef.current);
      idleTimerRef.current = null;
    }
  }, []);

  const logoutForIdle = useCallback(async () => {
    if (loggingOutRef.current) return;
    // Nobody is ever logged out for not using the app; only the Logout button logs out.
    // Phone app: after a while without use it just locks (fingerprint / mPIN), like before.
    if (Platform.OS !== 'web') lockAppNow();
    lastActivityRef.current = Date.now();
  }, []);

  const markActivity = useCallback(() => {
    lastActivityRef.current = Date.now();
    noteAppTouch();
  }, []);

  const resetIdleTimer = useCallback(() => {
    if (initializing || !authenticated || isPublicRoute(pathname)) {
      clearIdleTimer();
      return;
    }
    clearIdleTimer();
    idleTimerRef.current = setInterval(() => {
      if (Date.now() - lastActivityRef.current >= IDLE_LOGOUT_MS) {
        logoutForIdle();
      }
    }, 1000);
  }, [authenticated, clearIdleTimer, initializing, logoutForIdle, pathname]);

  useEffect(() => {
    markActivity();
    resetIdleTimer();
    return clearIdleTimer;
  }, [resetIdleTimer, clearIdleTimer, markActivity]);

  useEffect(() => {
    if (initializing || !authenticated) return undefined;

    if (Platform.OS === 'web' && typeof window !== 'undefined' && typeof document !== 'undefined') {
      const reset = () => {
        markActivity();
      };
      const events = ['mousedown', 'keydown', 'wheel', 'touchstart', 'focus'];
      events.forEach((eventName) => window.addEventListener(eventName, reset, { passive: true }));
      document.addEventListener('visibilitychange', reset);

      return () => {
        events.forEach((eventName) => window.removeEventListener(eventName, reset));
        document.removeEventListener('visibilitychange', reset);
      };
    }

    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') markActivity();
    });
    return () => subscription.remove();
  }, [authenticated, initializing, markActivity]);

  return (
    <GestureHandlerRootView style={{ flex: 1 }} onTouchStart={markActivity}>
      <SafeAreaProvider>
        <ThemeProvider>
          <StatusBar style="dark" />
          {notificationsReady ? (
            <Suspense fallback={null}>
              <NotificationBootstrap />
            </Suspense>
          ) : null}
          {!initializing ? (
            <View style={{ flex: 1, backgroundColor: '#F7F9F8' }}>
              <View style={{ flex: 1 }}>
                <Stack screenOptions={{ headerShown: false, animation: 'fade', animationDuration: 140 }}>
              <Stack.Screen name="index" />
              <Stack.Screen name="login" />
              <Stack.Screen name="signup" />
              <Stack.Screen name="forgot-password" />
              <Stack.Screen name="dashboard" options={{ animation: 'none' }} />
              <Stack.Screen name="wallet" options={{ animation: 'none' }} />
              <Stack.Screen name="my-card" options={{ animation: 'none' }} />
              <Stack.Screen name="add-fund" />
              <Stack.Screen name="goal-tracker" />
              <Stack.Screen name="networth-calculator" />
              <Stack.Screen name="my-insurance" />
              <Stack.Screen name="group-health" />
              <Stack.Screen name="document-locker" />
              <Stack.Screen name="vouchers" />
              <Stack.Screen name="profile" options={{ animation: 'none' }} />
              <Stack.Screen name="appearance" />
              <Stack.Screen name="voucher-detail" />
              <Stack.Screen name="early-salary-request" />
              <Stack.Screen name="early-salary-history" options={{ animation: 'none' }} />
              <Stack.Screen name="admin" />
              <Stack.Screen name="admin-panel" />
              <Stack.Screen name="employer" />
              <Stack.Screen name="employer-panel" />
              <Stack.Screen name="personal-info" />
              <Stack.Screen name="bank-details" />
              <Stack.Screen name="security-privacy" />
              <Stack.Screen name="notifications" />
              <Stack.Screen name="help-support" />
              <Stack.Screen name="location-history" />
              <Stack.Screen name="privacy-policy" />
              <Stack.Screen name="terms-conditions" />
              <Stack.Screen name="pay" />
              <Stack.Screen name="submit-expense" />
              <Stack.Screen name="expense-history" />
              <Stack.Screen name="withdraw" />
              <Stack.Screen name="withdrawal-history" />
              <Stack.Screen name="credit-card" />
              <Stack.Screen name="credit-card-detail" />
              <Stack.Screen name="scan" />
              <Stack.Screen name="conveyance-history" />
              <Stack.Screen name="conveyance-request" />
              <Stack.Screen name="travel-request" />
              <Stack.Screen name="tax-calculator" />
              <Stack.Screen name="kyc" />
              <Stack.Screen name="eligibility" />
              <Stack.Screen name="my-kyc" />
                </Stack>
              </View>
              <AppFooter />
              {/* First-time tips: the Claude welcome tour (public/claude/am/tips.js), once for new accounts. */}
            </View>
          ) : (
            <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: '#F7F9F8' }}>
              <ActivityIndicator size="large" color="#046A4D" />
            </View>
          )}
          {/* Last, so the lock screen is drawn on top of everything. */}
          <SecurityGate />
          <AppDialogHost />
          {/* V2: "Your Financial Universe." intro, once per launch; removes itself. */}
          <UniverseSplash />
          <UpdateGate />
        </ThemeProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}