import * as Notifications from 'expo-notifications';
import axios from 'axios';

import { BACKEND_URL } from '../constants';
import { configureAuthHeader } from '../lib/auth';
import {
  NotificationData,
  registerForPushNotificationsAsync,
  registerNotificationTokenWithBackend,
  unregisterNotificationToken,
} from '../hooks/useNotifications';

export type NotificationCategory =
  | 'authentication'
  | 'profile'
  | 'early_salary'
  | 'insurance_management'
  | 'credit_score'
  | 'loans'
  | 'employee_wellness'
  | 'documents'
  | 'wallet'
  | 'payments'
  | 'offers'
  | 'system';

export interface NotificationRecord {
  id: string;
  log_id: string;
  title: string;
  body: string;
  category: NotificationCategory;
  deep_link?: string;
  priority?: string;
  log_status?: string;
  sent_at?: string;
}

export const NotificationService = {
  async registerDevice() {
    const token = await registerForPushNotificationsAsync();
    if (token) await registerNotificationTokenWithBackend(token);
    return token;
  },

  async unregisterDevice() {
    await unregisterNotificationToken();
  },

  async list(params: { category?: string; search?: string; page?: number; page_size?: number } = {}) {
    await configureAuthHeader();
    const response = await axios.get(`${BACKEND_URL}/api/notifications`, { params });
    return response.data as { success: boolean; notifications: NotificationRecord[]; total: number };
  },

  async unreadCount() {
    await configureAuthHeader();
    const response = await axios.get(`${BACKEND_URL}/api/notifications/unread-count`);
    return Number(response.data?.unread_count || 0);
  },

  async markRead(logId: string) {
    await configureAuthHeader();
    return axios.patch(`${BACKEND_URL}/api/notifications/${logId}/read`);
  },

  async markClicked(logId: string) {
    await configureAuthHeader();
    return axios.patch(`${BACKEND_URL}/api/notifications/${logId}/clicked`);
  },

  async markAllRead() {
    await configureAuthHeader();
    return axios.post(`${BACKEND_URL}/api/notifications/mark-all-read`);
  },

  async remove(logId: string) {
    await configureAuthHeader();
    return axios.delete(`${BACKEND_URL}/api/notifications/${logId}`);
  },
};

export async function scheduleLocalNotification(title: string, body: string, data?: NotificationData) {
  await Notifications.scheduleNotificationAsync({
    content: { title, body, data: data || {}, sound: true },
    trigger: null,
  });
}

export const NotificationTemplates = {
  earlySalaryApproved: (amount: number) => ({
    title: 'Early Salary Approved',
    body: `Your request for Rs. ${amount.toLocaleString('en-IN')} has been approved.`,
    category: 'early_salary' as NotificationCategory,
    deep_link: '/early-salary-history',
  }),
  premiumDue: (provider: string, days: number) => ({
    title: days === 0 ? 'Premium due today' : `Premium due in ${days} days`,
    body: `${provider || 'Your policy'} premium reminder is ready.`,
    category: 'insurance_management' as NotificationCategory,
    deep_link: '/my-insurance',
  }),
  paymentSuccessful: (amount: number) => ({
    title: 'Payment successful',
    body: `Payment of Rs. ${amount.toLocaleString('en-IN')} was completed.`,
    category: 'payments' as NotificationCategory,
    deep_link: '/pay',
  }),
};
