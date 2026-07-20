import { router } from 'expo-router';

const allowedRoutes: Record<string, string> = {
  early_salary_details: '/early-salary-history',
  early_salary: '/early-salary-history',
  insurance_policy: '/my-insurance',
  insurance: '/my-insurance',
  credit_report: '/dashboard',
  payment_details: '/pay',
  offer: '/vouchers',
  wallet: '/wallet',
  documents: '/document-locker',
  group_health: '/group-health',
  profile: '/profile',
  notifications: '/notifications',
};

export const resolveDeepLink = (raw?: string, data?: Record<string, any>) => {
  const value = String(raw || data?.deep_link || data?.screen || '').trim();
  if (!value) return '/notifications';
  if (allowedRoutes[value]) return allowedRoutes[value];
  if (value.startsWith('/') && Object.values(allowedRoutes).some(route => value.startsWith(route))) {
    return value;
  }
  return '/notifications';
};

export const openNotificationDeepLink = (raw?: string, data?: Record<string, any>) => {
  router.push(resolveDeepLink(raw, data) as any);
};
