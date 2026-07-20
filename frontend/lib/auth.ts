import AsyncStorage from '@react-native-async-storage/async-storage';
import axios from 'axios';
import { Platform } from 'react-native';

import { BACKEND_URL } from '../constants';

const TOKEN_KEY = 'auth_token';
const DEVICE_ID_KEY = 'notificationDeviceId';
const PUSH_TOKEN_KEY = 'fcmToken';

export const configureAuthHeader = async () => {
  const token = await AsyncStorage.getItem(TOKEN_KEY);
  if (token) {
    axios.defaults.headers.common.Authorization = `Bearer ${token}`;
  } else {
    delete axios.defaults.headers.common.Authorization;
  }
  return token;
};

export const saveAuthSession = async (user: any, token: string) => {
  await AsyncStorage.setItem('user', JSON.stringify(user));
  await AsyncStorage.setItem(TOKEN_KEY, token);
  axios.defaults.headers.common.Authorization = `Bearer ${token}`;
  const deviceId = await AsyncStorage.getItem(DEVICE_ID_KEY);
  const pushToken = await AsyncStorage.getItem(PUSH_TOKEN_KEY);
  if (deviceId && pushToken) {
    try {
      await axios.post(`${BACKEND_URL}/api/notifications/register-token`, {
        device_id: deviceId,
        device_type: Platform.OS,
        fcm_token: pushToken,
      });
    } catch {
      // Push registration is best-effort and must not block login.
    }
  }
};

export const clearAuthSession = async () => {
  const token = await AsyncStorage.getItem(TOKEN_KEY);
  const deviceId = await AsyncStorage.getItem(DEVICE_ID_KEY);
  if (token && deviceId) {
    try {
      axios.defaults.headers.common.Authorization = `Bearer ${token}`;
      await axios.delete(`${BACKEND_URL}/api/notifications/token/${encodeURIComponent(deviceId)}`);
    } catch {
      // Notification cleanup is best-effort and must not block logout.
    }
  }
  await AsyncStorage.removeItem('user');
  await AsyncStorage.removeItem(TOKEN_KEY);
  delete axios.defaults.headers.common.Authorization;
};
