import { useCallback, useEffect, useRef, useState } from 'react';
import * as Notifications from 'expo-notifications';
import * as Device from 'expo-device';
import Constants from 'expo-constants';
import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import axios from 'axios';

import { BACKEND_URL } from '../constants';
import { configureAuthHeader } from '../lib/auth';
import { openNotificationDeepLink } from '../lib/deepLinks';
import { allowSystemScreen } from '../components/SecurityGate';

const DEVICE_ID_KEY = 'notificationDeviceId';
const TOKEN_KEY = 'fcmToken';
const STARTUP_NOTIFICATION_DELAY_MS = 750;

Notifications.setNotificationHandler({
  // Show notifications even while the app is open (banner + notification list).
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: true,
  }),
});

export interface NotificationData {
  notification_id?: string;
  log_id?: string;
  category?: string;
  deep_link?: string;
  screen?: string;
  itemId?: string;
  [key: string]: any;
}

const makeDeviceId = () => `device-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;

const getDeviceId = async () => {
  const existing = await AsyncStorage.getItem(DEVICE_ID_KEY);
  if (existing) return existing;
  const next = makeDeviceId();
  await AsyncStorage.setItem(DEVICE_ID_KEY, next);
  return next;
};

export async function registerForPushNotificationsAsync(): Promise<string | null> {
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync('advance_money_default', {
      name: 'Advance Money Alerts',
      importance: Notifications.AndroidImportance.MAX,
      vibrationPattern: [0, 250, 250, 250],
      lightColor: '#2563eb',
      lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
    });
  }

  if (!Device.isDevice && Platform.OS !== 'web') {
    return null;
  }

  const currentPermission = await Notifications.getPermissionsAsync();
  let finalStatus = currentPermission.status;
  if (finalStatus !== 'granted') {
    allowSystemScreen();
    const requested = await Notifications.requestPermissionsAsync();
    finalStatus = requested.status;
  }
  if (finalStatus !== 'granted') {
    return null;
  }

  try {
    const deviceToken = await Notifications.getDevicePushTokenAsync();
    const token = String(deviceToken.data || '');
    if (token) {
      await AsyncStorage.setItem(TOKEN_KEY, token);
      return token;
    }
  } catch {
    try {
      const expoToken = await Notifications.getExpoPushTokenAsync();
      const token = expoToken.data;
      await AsyncStorage.setItem(TOKEN_KEY, token);
      return token;
    } catch {
      return null;
    }
  }
  return null;
}

export async function registerNotificationTokenWithBackend(token: string) {
  const authToken = await configureAuthHeader();
  if (!authToken || !token) return false;
  const deviceId = await getDeviceId();
  await axios.post(`${BACKEND_URL}/api/notifications/register-token`, {
    device_id: deviceId,
    device_name: Device.modelName || Platform.OS,
    device_type: Platform.OS,
    fcm_token: token,
    app_version: Constants.expoConfig?.version || Constants.nativeAppVersion || '',
  });
  return true;
}

export async function unregisterNotificationToken() {
  const authToken = await configureAuthHeader();
  const deviceId = await AsyncStorage.getItem(DEVICE_ID_KEY);
  if (!authToken || !deviceId) return;
  try {
    await axios.delete(`${BACKEND_URL}/api/notifications/token/${encodeURIComponent(deviceId)}`);
  } catch {
    // Logout must never be blocked by notification cleanup.
  }
}

type UseNotificationsOptions = {
  enabled?: boolean;
};

export function useNotifications({ enabled = true }: UseNotificationsOptions = {}) {
  const [pushToken, setPushToken] = useState<string | null>(null);
  const [notification, setNotification] = useState<Notifications.Notification | null>(null);
  const [notificationCount, setNotificationCount] = useState(0);
  const receivedSub = useRef<Notifications.Subscription | null>(null);
  const responseSub = useRef<Notifications.Subscription | null>(null);
  const tokenSub = useRef<any>(null);

  const refreshUnreadCount = useCallback(async () => {
    try {
      await configureAuthHeader();
      const response = await axios.get(`${BACKEND_URL}/api/notifications/unread-count`);
      const count = Number(response.data?.unread_count || 0);
      setNotificationCount(count);
      await Notifications.setBadgeCountAsync(count);
    } catch {
      setNotificationCount(0);
    }
  }, []);

  const handleNotificationResponse = useCallback(async (data: NotificationData) => {
    if (data?.log_id) {
      try {
        await configureAuthHeader();
        await axios.patch(`${BACKEND_URL}/api/notifications/${data.log_id}/clicked`);
      } catch {}
    }
    openNotificationDeepLink(data?.deep_link, data);
  }, []);

  const clearNotificationCount = useCallback(async () => {
    try {
      await configureAuthHeader();
      await axios.post(`${BACKEND_URL}/api/notifications/mark-all-read`);
    } catch {}
    setNotificationCount(0);
    await Notifications.setBadgeCountAsync(0);
  }, []);

  useEffect(() => {
    if (!enabled) return undefined;

    let mounted = true;
    const startupTimer = setTimeout(() => {
      registerForPushNotificationsAsync().then(async token => {
        if (!mounted || !token) return;
        setPushToken(token);
        await registerNotificationTokenWithBackend(token);
        if (!mounted) return;
        await refreshUnreadCount();
      });
    }, STARTUP_NOTIFICATION_DELAY_MS);

    receivedSub.current = Notifications.addNotificationReceivedListener(nextNotification => {
      if (!mounted) return;
      setNotification(nextNotification);
      setNotificationCount(prev => prev + 1);
    });

    responseSub.current = Notifications.addNotificationResponseReceivedListener(response => {
      if (!mounted) return;
      const data = response.notification.request.content.data as NotificationData;
      handleNotificationResponse(data);
    });

    const addPushTokenListener = (Notifications as any).addPushTokenListener;
    if (typeof addPushTokenListener === 'function') {
      tokenSub.current = addPushTokenListener(async (token: { data?: string }) => {
        if (!mounted) return;
        const nextToken = String(token?.data || '');
        if (nextToken) {
          setPushToken(nextToken);
          await AsyncStorage.setItem(TOKEN_KEY, nextToken);
          if (!mounted) return;
          await registerNotificationTokenWithBackend(nextToken);
        }
      });
    }

    return () => {
      mounted = false;
      clearTimeout(startupTimer);
      receivedSub.current?.remove?.();
      responseSub.current?.remove?.();
      tokenSub.current?.remove?.();
      receivedSub.current = null;
      responseSub.current = null;
      tokenSub.current = null;
    };
  }, [enabled, handleNotificationResponse, refreshUnreadCount]);

  useEffect(() => {
    if (enabled || !pushToken) return;
    setPushToken(null);
  }, [enabled, pushToken]);

  useEffect(() => {
    if (enabled || notificationCount === 0) return;
    setNotificationCount(0);
  }, [enabled, notificationCount]);

  useEffect(() => {
    if (enabled || !notification) return;
    setNotification(null);
  }, [enabled, notification]);

  return {
    expoPushToken: pushToken,
    pushToken,
    notification,
    notificationCount,
    refreshUnreadCount,
    clearNotificationCount,
    registerTokenWithBackend: registerNotificationTokenWithBackend,
  };
}

export async function scheduleLocalNotification(title: string, body: string, data?: NotificationData) {
  await Notifications.scheduleNotificationAsync({
    content: { title, body, data: data || {}, sound: true },
    trigger: null,
  });
}