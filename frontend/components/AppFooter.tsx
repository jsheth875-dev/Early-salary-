import React, { useEffect, useRef } from 'react';
import { Animated, Easing, StyleSheet, Text, TouchableOpacity, useWindowDimensions, View } from 'react-native';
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

type Tab = {
  label: string;
  route: string;
  icon: string;
  activeIcon: string;
  match: string[];
  fab?: boolean;
  color?: string; // soft colour of the icon when the tab is not selected
};

const tabs: Tab[] = [
  {
    label: 'Home',
    color: '#0F9D8A',
    route: '/dashboard',
    icon: 'home-outline',
    activeIcon: 'home',
    match: ['/dashboard'],
  },
  {
    label: 'Wallet',
    color: '#E39B2D',
    route: '/wallet',
    icon: 'wallet-outline',
    activeIcon: 'wallet',
    match: ['/wallet', '/add-fund', '/withdraw', '/goal-tracker', '/networth-calculator'],
  },
  {
    label: 'Card',
    route: '/my-card',
    icon: 'card-outline',
    activeIcon: 'card',
    match: ['/my-card', '/pay', '/scan', '/credit-card', '/credit-card-detail'],
    fab: true,
  },
  {
    label: 'History',
    color: '#4C7BE0',
    route: '/early-salary-history',
    icon: 'time-outline',
    activeIcon: 'time',
    match: ['/early-salary-history', '/expense-history', '/withdrawal-history', '/conveyance-history'],
  },
  {
    label: 'Menu',
    color: '#9461D6',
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

/**
 * Tab navigation without piling up screens.
 * Before: every tap did router.push, so each visit stacked another live copy of a
 * screen (with its animations) underneath - the app got slower the more you tapped.
 * Now: Home returns to the existing dashboard; other tabs replace the current tab,
 * so the stack stays [dashboard, current tab] and Back always goes Home.
 */
const goToTab = (route: string, pathname: string) => {
  if (pathname === route) return;
  const r: any = router;
  if (route === '/dashboard') {
    if (typeof r.dismissTo === 'function') r.dismissTo('/dashboard');
    else if (typeof r.canDismiss === 'function' && r.canDismiss()) r.dismissAll();
    else router.replace('/dashboard');
    return;
  }
  if (pathname === '/dashboard') router.push(route as any);
  else router.replace(route as any);
};

export default function AppFooter() {
  const pathname = usePathname();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const isNarrowScreen = width < 390;

  // Dashed-ring rotation around the FAB
  const spin = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const running: Animated.CompositeAnimation[] = [];
    running[running.length] = Animated.loop(
      Animated.timing(spin, { toValue: 1, duration: 7000, easing: Easing.linear, useNativeDriver: true }),
    );
    running.forEach((animation) => animation.start());
    return () => running.forEach((animation) => animation.stop());
  }, [spin]);
  const spinDeg = spin.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] });

  if (hiddenRoutes.has(pathname)) return null;

  return (
    <View
      style={[
        styles.footerShell,
        {
          marginBottom: Math.max(insets.bottom, isNarrowScreen ? 10 : 12),
          marginHorizontal: isNarrowScreen ? 10 : 16,
        },
      ]}
    >
      <View
        style={[
          styles.footer,
          {
            paddingVertical: isNarrowScreen ? 8 : 10,
            paddingHorizontal: isNarrowScreen ? 4 : 6,
            borderRadius: isNarrowScreen ? 20 : 22,
          },
        ]}
      >
        {tabs.map((tab) => {
          const active = tab.match.some((item) => pathname === item || pathname.startsWith(`${item}/`));

          if (tab.fab) {
            return (
              <View key={tab.label} style={styles.fabItem}>
                <Animated.View style={[styles.fabRing, { transform: [{ rotate: spinDeg }] }]} />
                <TouchableOpacity
                  activeOpacity={0.85}
                  onPress={() => goToTab(tab.route, pathname)}
                  style={styles.fabButton}
                >
                  <LinearGradient
                    colors={['#7DB24F', '#B2DA8B']}
                    start={{ x: 0, y: 0 }}
                    end={{ x: 1, y: 1.3 }}
                    style={styles.fabInner}
                  >
                    <Ionicons name={(active ? tab.activeIcon : tab.icon) as any} size={24} color="#fff" />
                  </LinearGradient>
                </TouchableOpacity>
              </View>
            );
          }

          return (
            <TouchableOpacity
              key={tab.label}
              style={styles.itemOuter}
              onPress={() => goToTab(tab.route, pathname)}
              activeOpacity={0.75}
            >
              {active ? (
                <LinearGradient
                  colors={['#A8D47E', '#7DB24F']} // pista green for the selected tab
                  start={{ x: 0, y: 0 }}
                  end={{ x: 1, y: 1 }}
                  style={[styles.itemInner, { paddingVertical: isNarrowScreen ? 5 : 6 }]}
                >
                  <Ionicons name={tab.activeIcon as any} size={22} color="#fff" />
                  <Text style={[styles.text, styles.textActive, { fontSize: isNarrowScreen ? 9 : 10 }]} numberOfLines={1}>
                    {tab.label}
                  </Text>
                </LinearGradient>
              ) : (
                <View style={[styles.itemInner, { paddingVertical: isNarrowScreen ? 5 : 6 }]}>
                  <View style={[styles.iconBubble, { backgroundColor: `${tab.color || '#94A6A2'}1A` }]}>
                    <Ionicons name={tab.icon as any} size={20} color={tab.color || '#94A6A2'} />
                  </View>
                  <Text style={[styles.text, { fontSize: isNarrowScreen ? 9 : 10 }]} numberOfLines={1}>
                    {tab.label}
                  </Text>
                </View>
              )}
            </TouchableOpacity>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  footerShell: {
    marginTop: 8,
    flexShrink: 0,
  },
  footer: {
    flexDirection: 'row',
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E7EEEB',
    shadowColor: '#0E2321',
    shadowOffset: { width: 0, height: 14 },
    shadowOpacity: 0.1,
    shadowRadius: 24,
    elevation: 12,
  },
  itemOuter: {
    flex: 1,
    minWidth: 0,
    justifyContent: 'center',
  },
  itemInner: {
    // No `flex: 1` here: inside a bar with no fixed height, native Android/iOS layout
    // shrinks a flex:1 child to zero height (browsers don't), which hid every
    // icon and label in the APK and left only a thin green line.
    minHeight: 46,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    borderRadius: 14,
    paddingHorizontal: 4,
  },
  iconBubble: {
    width: 32,
    height: 28,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  text: {
    color: '#1C211E', // same black as the dashboard text
    fontWeight: '600',
  },
  textActive: {
    color: '#FFFFFF',
    fontWeight: '700',
  },
  fabItem: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
    minWidth: 0,
  },
  fabRing: {
    position: 'absolute',
    top: -32,
    width: 58,
    height: 58,
    borderRadius: 29,
    borderWidth: 2,
    borderColor: 'rgba(255,255,255,0.55)',
    borderStyle: 'dashed',
  },
  fabButton: {
    position: 'absolute',
    top: -32,
    width: 58,
    height: 58,
    borderRadius: 29,
    borderWidth: 3,
    borderColor: 'rgba(255,255,255,0.35)',
    shadowColor: '#4F7F30',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.3,
    shadowRadius: 12,
    elevation: 10,
  },
  fabInner: {
    flex: 1,
    borderRadius: 29,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
