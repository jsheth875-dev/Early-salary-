import { Stack } from 'expo-router';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { StatusBar } from 'expo-status-bar';

export default function RootLayout() {
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <StatusBar style="dark" />
      <Stack screenOptions={{ headerShown: false }}>
        <Stack.Screen name="index" />
        <Stack.Screen name="verify-otp" />
        <Stack.Screen name="dashboard" />
        <Stack.Screen name="wallet" />
        <Stack.Screen name="vouchers" />
        <Stack.Screen name="profile" />
        <Stack.Screen name="voucher-detail" />
        <Stack.Screen name="early-salary-request" />
        <Stack.Screen name="early-salary-history" />
      </Stack>
    </GestureHandlerRootView>
  );
}
