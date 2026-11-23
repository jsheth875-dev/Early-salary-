import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';
import { allowSystemScreen } from '../components/SecurityGate';

/**
 * After an employee logs in with OTP (or signs up), the app:
 *   1. asks for the app permissions once (notifications, camera for the KYC selfie),
 *   2. opens KYC straight away if it is not done (with "Skip, do it later").
 * This flag says "just logged in" and is used once by the dashboard.
 */
const KYC_PROMPT_KEY = 'advance_pay_kyc_prompt_v1';

export async function markKycPrompt(): Promise<void> {
  try {
    await AsyncStorage.setItem(KYC_PROMPT_KEY, '1');
  } catch {
    // not important
  }
}

export async function takeKycPrompt(): Promise<boolean> {
  try {
    const value = await AsyncStorage.getItem(KYC_PROMPT_KEY);
    if (value) await AsyncStorage.removeItem(KYC_PROMPT_KEY);
    return Boolean(value);
  } catch {
    return false;
  }
}

/** Phone app only: asks for notifications and camera once. A "no" is fine; nothing breaks. */
export async function requestStarterPermissions(): Promise<void> {
  if (Platform.OS === 'web') return;
  allowSystemScreen(2 * 60 * 1000); // the system permission popups must not trigger the mPIN lock
  try {
    const Notifications = await import('expo-notifications');
    const current = await Notifications.getPermissionsAsync();
    if (!current.granted && current.canAskAgain) await Notifications.requestPermissionsAsync();
  } catch {
    // notifications not available on this build
  }
  try {
    const ImagePicker = await import('expo-image-picker');
    const cam = await ImagePicker.getCameraPermissionsAsync();
    if (!cam.granted && cam.canAskAgain) await ImagePicker.requestCameraPermissionsAsync();
  } catch {
    // camera picker not available
  }
}