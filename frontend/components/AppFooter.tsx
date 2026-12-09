import React, { useEffect, useRef } from 'react';
import { Animated, Easing, Platform, StyleSheet, Text, TouchableOpacity, useWindowDimensions, View } from 'react-native';
import { BlurView } from 'expo-blur';
import { LinearGradient } from 'expo-linear-gradient';
import { router, usePathname } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { LineIcon, Glyph } from './claude/icons';
import { useReducedMotion } from '../lib/reducedMotion';
import { FONT } from '../lib/fonts';

/**
 * Bottom navigation, copied from the Claude prototype (t-bottom .nav):
 * a floating glass bar, 4 equal tabs (Home · Pay · Locker · Profile), Claude line icons,
 * grey when idle; the active tab turns emerald, its icon sits in a soft-mint pill with a glow,
 * and a short radiant bar lights up above it.
 * Every GitHub screen stays reachable: Wallet, My Card and payments live under Pay; insurance,
 * goals and documents under Locker; menu, settings, KYC, support and history under Profile.
 */
const hiddenRoutes = new Set([
  '/',
  '/login',
  '/signup',
  '/forgot-password',
  '/admin',
  '/admin-panel',
  '/employer',
  '/employer-panel',
  '/admin-features',
  // creating the mPIN must be finished first: the old bottom bar here let people leave into the old screens
  '/set-mpin',
]);

type Tab = { label: string; route: string; glyph: Glyph; match: string[] };

const tabs: Tab[] = [
  {
    label: 'Home',
    route: '/dashboard',
    glyph: 'home',
    match: [
      '/dashboard', '/early-salary-request', '/early-salary-history', '/eligibility', '/submit-expense', '/expense-history',
      '/conveyance-request', '/conveyance-history', '/travel-request', '/my-approvals', '/approval-detail', '/approval-delegation',
      '/expense-timeline', '/prespend-request', '/my-requests', '/emi-calculator', '/sip-calculator', '/vouchers', '/voucher-detail',
      '/location-history',
    ],
  },
  {
    label: 'Pay',
    route: '/pay',
    glyph: 'navcard',
    match: [
      '/pay', '/scan', '/credit-card', '/credit-card-detail', '/my-card', '/wallet', '/add-fund', '/withdraw', '/withdrawal-history',
      '/pixel', '/pixel-card', '/pixel-apply', '/pixel-track', '/activity', '/receipt',
    ],
  },
  {
    label: 'Locker',
    route: '/document-locker',
    glyph: 'navlock',
    match: ['/document-locker', '/my-insurance', '/group-health', '/goal-tracker', '/networth-calculator', '/tax-calculator', '/my-vehicle'],
  },
  {
    label: 'Profile',
    route: '/profile-hub',
    glyph: 'user',
    match: [
      '/profile-hub', '/profile', '/personal-info', '/bank-details', '/security-privacy', '/notifications', '/notification-preferences',
      '/help-support', '/appearance', '/privacy-policy', '/terms-conditions', '/consents', '/support-tickets', '/support-ticket',
      '/support-ticket-new', '/refer', '/all-services', '/my-kyc', '/kyc', '/set-mpin', '/my-advances',
    ],
  },
];

/**
 * Tab navigation without piling up screens (unchanged behaviour):
 * Home returns to the existing dashboard; other tabs replace the current tab,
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

const native = Platform.OS !== 'web';

function NavItem({ tab, active, pathname }: { tab: Tab; active: boolean; pathname: string }) {
  const reduced = useReducedMotion();
  const on = useRef(new Animated.Value(active ? 1 : 0)).current;
  const press = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    if (reduced) { on.setValue(active ? 1 : 0); return; }
    Animated.timing(on, { toValue: active ? 1 : 0, duration: 300, easing: Easing.out(Easing.cubic), useNativeDriver: native }).start();
  }, [active, on, reduced]);
  const color = active ? '#046A4D' : '#566A5F';
  return (
    <TouchableOpacity
      style={styles.item}
      activeOpacity={1}
      onPress={() => goToTab(tab.route, pathname)}
      onPressIn={() => Animated.spring(press, { toValue: 0.9, useNativeDriver: native, speed: 40, bounciness: 0 }).start()}
      onPressOut={() => Animated.spring(press, { toValue: 1, useNativeDriver: native, speed: 30, bounciness: 8 }).start()}
      accessibilityRole="tab"
      accessibilityState={{ selected: active }}
      accessibilityLabel={tab.label}
    >
      {/* radiant indicator above the active tab */}
      <Animated.View style={[styles.indicator, { opacity: on, transform: [{ scaleX: on }] }]} />
      <Animated.View style={[styles.ic, { transform: [{ scale: press }] }]}>
        <Animated.View style={[StyleSheet.absoluteFill, styles.icOn, { opacity: on }]} />
        <LineIcon glyph={tab.glyph} size={19} color={color} strokeWidth={1.6} />
      </Animated.View>
      <Text style={[styles.label, { color }, active && styles.labelOn]} numberOfLines={1}>{tab.label}</Text>
    </TouchableOpacity>
  );
}

export default function AppFooter() {
  const pathname = usePathname();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();

  if (hiddenRoutes.has(pathname)) return null;
  const barWidth = Math.min(358, width - 32);

  return (
    <View pointerEvents="box-none" style={[styles.shell, { marginBottom: Math.max(insets.bottom, 12) }]}>
      <View style={[styles.nav, { width: barWidth }]} accessibilityRole="tablist">
        <BlurView intensity={40} tint="light" style={StyleSheet.absoluteFill} />
        <LinearGradient colors={['rgba(255,255,255,0.86)', 'rgba(247,249,248,0.92)']} style={StyleSheet.absoluteFill} />
        <View style={styles.topLine} />
        {tabs.map((tab) => {
          const active = tab.match.some((item) => pathname === item || pathname.startsWith(`${item}/`));
          return <NavItem key={tab.label} tab={tab} active={active} pathname={pathname} />;
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  shell: { marginTop: 8, flexShrink: 0, alignItems: 'center' },
  nav: {
    height: 64,
    borderRadius: 26,
    paddingHorizontal: 6,
    flexDirection: 'row',
    alignItems: 'center',
    overflow: 'hidden',
    borderWidth: 0.5,
    borderColor: 'rgba(16,28,23,0.06)',
    shadowColor: '#142C22',
    shadowOffset: { width: 0, height: 18 },
    shadowOpacity: 0.16,
    shadowRadius: 26,
    elevation: 12,
  },
  topLine: { position: 'absolute', left: 0, right: 0, top: 0, height: 1, backgroundColor: 'rgba(255,255,255,0.9)' },
  // No `flex: 1` on inner views: on native Android/iOS a flex:1 child inside a bar with no fixed
  // height can shrink to zero (kept from the original footer fix).
  item: { flex: 1, minWidth: 0, minHeight: 48, alignItems: 'center', justifyContent: 'center', gap: 3 },
  indicator: {
    position: 'absolute', top: 0, width: 18, height: 2, borderRadius: 2, backgroundColor: '#00B97B',
    shadowColor: '#00D68F', shadowOpacity: 0.9, shadowRadius: 5, shadowOffset: { width: 0, height: 0 },
  },
  ic: { width: 38, height: 26, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  icOn: {
    borderRadius: 13, backgroundColor: 'rgba(0,214,143,0.14)',
    shadowColor: '#00D68F', shadowOpacity: 0.45, shadowRadius: 9, shadowOffset: { width: 0, height: 0 },
  },
  label: { fontFamily: FONT.medium, fontSize: 10, fontWeight: 'normal' },
  labelOn: { fontWeight: '600' },
});
