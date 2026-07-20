import { Stack } from 'expo-router';
import { useEffect } from 'react';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { StatusBar } from 'expo-status-bar';
import { ThemeProvider } from '../theme';
import AppFooter from '../components/AppFooter';
import { configureAuthHeader } from '../lib/auth';
import { useNotifications } from '../hooks/useNotifications';

export default function RootLayout() {
  useNotifications();

  useEffect(() => {
    configureAuthHeader();
  }, []);

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <ThemeProvider>
        <StatusBar style="dark" />
        <Stack screenOptions={{ headerShown: false }}>
          <Stack.Screen name="index" />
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
          <Stack.Screen name="admin-panel" />
          <Stack.Screen name="employer-panel" />
          <Stack.Screen name="personal-info" />
          <Stack.Screen name="bank-details" />
          <Stack.Screen name="security-privacy" />
          <Stack.Screen name="notifications" />
          <Stack.Screen name="help-support" />
          <Stack.Screen name="privacy-policy" />
          <Stack.Screen name="terms-conditions" />
          <Stack.Screen name="pay" />
          <Stack.Screen name="submit-expense" />
          <Stack.Screen name="expense-history" />
          <Stack.Screen name="scan" />
        </Stack>
        <AppFooter />
      </ThemeProvider>
    </GestureHandlerRootView>
  );
}

