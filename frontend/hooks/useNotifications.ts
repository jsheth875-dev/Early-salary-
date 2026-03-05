import { useState, useEffect, useRef } from 'react';
import * as Notifications from 'expo-notifications';
import * as Device from 'expo-device';
import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import axios from 'axios';

const BACKEND_URL = process.env.EXPO_PUBLIC_BACKEND_URL;

// Configure notification handler
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowAlert: true,
    shouldPlaySound: true,
    shouldSetBadge: true,
  }),
});

export interface NotificationData {
  type?: string;
  screen?: string;
  itemId?: string;
  [key: string]: any;
}

export function useNotifications() {
  const [expoPushToken, setExpoPushToken] = useState<string | null>(null);
  const [notification, setNotification] = useState<Notifications.Notification | null>(null);
  const [notificationCount, setNotificationCount] = useState<number>(0);
  const notificationListener = useRef<Notifications.Subscription>();
  const responseListener = useRef<Notifications.Subscription>();

  useEffect(() => {
    // Register for push notifications
    registerForPushNotificationsAsync().then(token => {
      if (token) {
        setExpoPushToken(token);
        // Store token locally
        AsyncStorage.setItem('expoPushToken', token);
      }
    });

    // Load notification count
    loadNotificationCount();

    // Listener for incoming notifications while app is foregrounded
    notificationListener.current = Notifications.addNotificationReceivedListener(notification => {
      setNotification(notification);
      setNotificationCount(prev => prev + 1);
      // Save to AsyncStorage for persistence
      incrementNotificationCount();
    });

    // Listener for when user taps on notification
    responseListener.current = Notifications.addNotificationResponseReceivedListener(response => {
      const data = response.notification.request.content.data as NotificationData;
      handleNotificationResponse(data);
    });

    return () => {
      if (notificationListener.current) {
        Notifications.removeNotificationSubscription(notificationListener.current);
      }
      if (responseListener.current) {
        Notifications.removeNotificationSubscription(responseListener.current);
      }
    };
  }, []);

  const loadNotificationCount = async () => {
    try {
      const count = await AsyncStorage.getItem('notificationCount');
      setNotificationCount(count ? parseInt(count, 10) : 0);
    } catch (e) {
      console.error('Error loading notification count:', e);
    }
  };

  const incrementNotificationCount = async () => {
    try {
      const current = await AsyncStorage.getItem('notificationCount');
      const newCount = (current ? parseInt(current, 10) : 0) + 1;
      await AsyncStorage.setItem('notificationCount', newCount.toString());
    } catch (e) {
      console.error('Error incrementing notification count:', e);
    }
  };

  const clearNotificationCount = async () => {
    try {
      await AsyncStorage.setItem('notificationCount', '0');
      setNotificationCount(0);
      await Notifications.setBadgeCountAsync(0);
    } catch (e) {
      console.error('Error clearing notification count:', e);
    }
  };

  const handleNotificationResponse = (data: NotificationData) => {
    // Handle navigation based on notification data
    console.log('Notification tapped with data:', data);
    // Navigation will be handled by the component using this hook
  };

  const registerTokenWithBackend = async (token: string, userId: string) => {
    try {
      await axios.post(`${BACKEND_URL}/api/notifications/register-token`, {
        userId,
        expoPushToken: token,
        devicePlatform: Platform.OS,
      });
      console.log('Push token registered with backend');
    } catch (e) {
      console.error('Error registering push token:', e);
    }
  };

  return {
    expoPushToken,
    notification,
    notificationCount,
    clearNotificationCount,
    registerTokenWithBackend,
  };
}

async function registerForPushNotificationsAsync(): Promise<string | null> {
  let token: string | null = null;

  // Check if running on a device (not simulator)
  if (!Device.isDevice) {
    console.log('Push notifications require a physical device');
    // For web, we can still try to get a token
    if (Platform.OS === 'web') {
      try {
        const { data } = await Notifications.getExpoPushTokenAsync();
        return data;
      } catch (e) {
        console.log('Web push token error:', e);
        return null;
      }
    }
    return null;
  }

  // Check current permission status
  const { status: existingStatus } = await Notifications.getPermissionsAsync();
  let finalStatus = existingStatus;

  // Request permission if not already granted
  if (existingStatus !== 'granted') {
    const { status } = await Notifications.requestPermissionsAsync();
    finalStatus = status;
  }

  if (finalStatus !== 'granted') {
    console.log('Push notification permission not granted');
    return null;
  }

  try {
    // Get the Expo push token
    const response = await Notifications.getExpoPushTokenAsync();
    token = response.data;
    console.log('Expo Push Token:', token);
  } catch (e) {
    console.error('Error getting push token:', e);
  }

  // Configure Android notification channel
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync('default', {
      name: 'Default',
      importance: Notifications.AndroidImportance.MAX,
      vibrationPattern: [0, 250, 250, 250],
      lightColor: '#FF231F7C',
    });
  }

  return token;
}

// Helper function to schedule a local notification (for testing)
export async function scheduleLocalNotification(
  title: string,
  body: string,
  data?: NotificationData
) {
  await Notifications.scheduleNotificationAsync({
    content: {
      title,
      body,
      data: data || {},
      sound: true,
    },
    trigger: null, // Immediate
  });
}
