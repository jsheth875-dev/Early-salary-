import { Stack } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { StatusBar } from 'expo-status-bar';
import { ThemeProvider } from '../theme';
import AppFooter from '../components/AppFooter';
import {
  canAccessRoute,
  configureAuthHeader,
  getHomeRouteForRole,
  getStoredAuthUser,
  isPublicRoute,
} from '../lib/auth';
import { useNotifications } from '../hooks/useNotifications';
import { router, usePathname } from 'expo-router';

export default function RootLayout() {
  useNotifications();
  const pathname = usePathname();
  const [authReady, setAuthReady] = useState(false);
  const [allowed, setAllowed] = useState(false);

  useEffect(() => {
    configureAuthHeader();
  }, []);

  useEffect(() => {
    let mounted = true;
    const guardRoute = async () => {
      setAuthReady(false);
      const normalizedPublic = isPublicRoute(pathname);
      const { token, user } = await getStoredAuthUser();
      await configureAuthHeader();

      if (!mounted) return;
      if (!token || !user) {
        setAllowed(normalizedPublic);
        setAuthReady(true);
        if (!normalizedPublic) router.replace('/login');
        return;
      }

      if (normalizedPublic) {
        setAllowed(false);
        setAuthReady(true);
        router.replace(getHomeRouteForRole(user.role));
        return;
      }

      if (!canAccessRoute(pathname, user.role)) {
        setAllowed(false);
        setAuthReady(true);
        router.replace(getHomeRouteForRole(user.role));
        return;
      }

      setAllowed(true);
      setAuthReady(true);
    };

    guardRoute();
    return () => {
      mounted = false;
    };
  }, [pathname]);

  const shouldRenderStack = authReady && (allowed || isPublicRoute(pathname));

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <ThemeProvider>
        <StatusBar style="dark" />
        {shouldRenderStack ? (
          <>
            <Stack screenOptions={{ headerShown: false }}>
              <Stack.Screen name="index" />
              <Stack.Screen name="login" />
              <Stack.Screen name="signup" />
              <Stack.Screen name="forgot-password" />
              <Stack.Screen name="dashboard" />
              <Stack.Screen name="wallet" />
              <Stack.Screen name="add-fund" />
              <Stack.Screen name="goal-tracker" />
              <Stack.Screen name="networth-calculator" />
              <Stack.Screen name="my-insurance" />
              <Stack.Screen name="group-health" />
              <Stack.Screen name="document-locker" />
              <Stack.Screen name="vouchers" />
              <Stack.Screen name="profile" />
              <Stack.Screen name="appearance" />
              <Stack.Screen name="voucher-detail" />
              <Stack.Screen name="early-salary-request" />
              <Stack.Screen name="early-salary-history" />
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
            </Stack>
            <AppFooter />
          </>
        ) : (
          <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: '#f8fafc' }}>
            <ActivityIndicator size="large" color="#2563eb" />
          </View>
        )}
      </ThemeProvider>
    </GestureHandlerRootView>
  );
}

