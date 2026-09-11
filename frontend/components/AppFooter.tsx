import React from 'react';
import { StyleSheet, Text, TouchableOpacity, useWindowDimensions, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { router, usePathname } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

const hiddenRoutes = new Set([
  '/',
  '/login',
  '/signup',
  '/forgot-password',
  '/admin',
  '/admin-panel',
  '/employer',
  '/employer-panel',
]);

const tabs = [
  {
    label: 'Home',
    route: '/dashboard',
    icon: 'home-outline',
    activeIcon: 'home',
    match: ['/dashboard'],
  },
  {
    label: 'Wallet',
    route: '/wallet',
    icon: 'wallet-outline',
    activeIcon: 'wallet',
    match: ['/wallet', '/add-fund', '/withdraw', '/goal-tracker', '/networth-calculator'],
  },
  {
    label: 'Pay',
    route: '/pay',
    icon: 'qr-code-outline',
    activeIcon: 'qr-code',
    match: ['/pay', '/scan', '/credit-card', '/credit-card-detail'],
  },
  {
    label: 'History',
    route: '/early-salary-history',
    icon: 'time-outline',
    activeIcon: 'time',
    match: ['/early-salary-history', '/expense-history', '/withdrawal-history', '/conveyance-history'],
  },
  {
    label: 'Menu',
    route: '/profile',
    icon: 'menu-outline',
    activeIcon: 'menu',
    match: [
      '/profile',
      '/personal-info',
      '/bank-details',
      '/security-privacy',
      '/notifications',
      '/help-support',
      '/appearance',
      '/privacy-policy',
      '/terms-conditions',
      '/document-locker',
      '/my-insurance',
      '/vouchers',
      '/voucher-detail',
      '/tax-calculator',
      '/submit-expense',
      '/early-salary-request',
      '/conveyance-request',
      '/travel-request',
    ],
  },
];

const menuVisibleRoutes = new Set([
  '/dashboard',
  '/profile',
  '/personal-info',
  '/bank-details',
  '/security-privacy',
  '/notifications',
  '/help-support',
  '/appearance',
  '/privacy-policy',
  '/terms-conditions',
  '/document-locker',
  '/group-health',
]);

export default function AppFooter() {
  const pathname = usePathname();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const isNarrowScreen = width < 390;

  if (hiddenRoutes.has(pathname)) return null;

  const visibleTabs = menuVisibleRoutes.has(pathname)
    ? tabs
    : tabs.filter((tab) => tab.label !== 'Menu');

  return (
    <LinearGradient
      colors={['#2f80ed', '#1166e8', '#0756c9']}
      start={{ x: 0, y: 0 }}
      end={{ x: 1, y: 1 }}
      style={[
        styles.footer,
        {
          marginBottom: Math.max(insets.bottom, isNarrowScreen ? 10 : 12),
          marginHorizontal: isNarrowScreen ? 10 : 16,
          paddingVertical: isNarrowScreen ? 8 : 10,
          paddingHorizontal: isNarrowScreen ? 4 : 8,
          borderRadius: isNarrowScreen ? 20 : 24,
        },
      ]}
    >
      {visibleTabs.map((tab) => {
        const active = tab.match.some((item) => pathname === item || pathname.startsWith(`${item}/`));
        return (
          <TouchableOpacity
            key={tab.label}
            style={[styles.item, { paddingVertical: isNarrowScreen ? 5 : 6 }]}
            onPress={() => router.push(tab.route as any)}
            activeOpacity={0.75}
          >
            {active ? <View style={styles.dot} /> : null}
            <Ionicons name={(active ? tab.activeIcon : tab.icon) as any} size={22} color="#fff" />
            <Text style={[styles.text, { fontSize: isNarrowScreen ? 9 : 10 }, active && styles.textActive]} numberOfLines={1}>
              {tab.label}
            </Text>
          </TouchableOpacity>
        );
      })}
    </LinearGradient>
  );
}

const styles = StyleSheet.create({
  footer: {
    flexDirection: 'row',
    marginTop: 8,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.22)',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.22,
    shadowRadius: 18,
    elevation: 20,
    flexShrink: 0,
  },
  item: {
    flex: 1,
    alignItems: 'center',
    gap: 4,
    minWidth: 0,
  },
  dot: {
    position: 'absolute',
    top: 0,
    width: 20,
    height: 3,
    backgroundColor: '#fff',
    borderRadius: 2,
  },
  text: {
    color: '#fff',
    fontWeight: '400',
  },
  textActive: {
    fontWeight: '400',
  },
});
