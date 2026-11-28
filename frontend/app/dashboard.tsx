import React, { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import {
  View, Text, StyleSheet, ScrollView, TouchableOpacity, Image, ImageBackground,
  Dimensions, RefreshControl, useWindowDimensions, Pressable,
  Alert, Platform, Animated, Easing, NativeScrollEvent, NativeSyntheticEvent,
} from 'react-native';
import { MaterialCommunityIcons, Ionicons } from '@expo/vector-icons';
import { router, useFocusEffect } from 'expo-router';
import { scrollEnded, scrollStarted, setDashboardAnimationsActive, useDashboardAnimationsActive } from '../lib/screenAnimations';
import { requestStarterPermissions, takeKycPrompt } from '../lib/onboarding';
import { cycleAt, lerp, pingPong, svgT, useAnimationClock } from '../lib/svgClock';
import { useApiRevalidate } from '../lib/apiCache';
import { preloadEmployeeData } from '../lib/warmup';
import axios from 'axios';
import AsyncStorage from '@react-native-async-storage/async-storage';
import Svg, {
  Rect, Circle, Path, Line, G, Ellipse, Text as SvgText,
  ClipPath, Defs, LinearGradient as SvgLinearGradient, Stop,
} from 'react-native-svg';
import { BACKEND_URL } from "../constants";
import { useAppTheme } from '../theme';
import { getBankTheme, getDisplayBankName } from '../lib/bankThemes';
import { useLiveDataRefresh } from '../lib/liveRefresh';
import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { perfLog, perfNow } from '../lib/performance';
import { useAuth } from '../lib/session';
import VehicleBanner from '../components/VehicleBanner';
import { SavedVehicle, VEHICLE_LIST_KEY, VEHICLE_STORAGE_KEY } from '../components/VehicleDetailsCard';
import OptionTile, { OptionTileSpec } from '../components/OptionTile';
import LendingPartner from '../components/LendingPartner';
import PromoBanner, { PromoBannerSpec } from '../components/PromoBanner';
import { shareText } from '../lib/shareFile';
import EarlySalaryHeroCard, { HeroStep } from '../components/EarlySalaryHeroCard';
import { appConfirm } from '../lib/appDialog';

const wholeFee = (n: any) => Math.round(Number(n || 0)).toLocaleString('en-IN');

const { width } = Dimensions.get('window');
const HOME_SIDE_PADDING = 20;
const HOME_NARROW_SIDE_PADDING = 14;
const SLIDER_CARD_WIDTH = width - HOME_SIDE_PADDING * 2;
const SLIDER_CARD_MARGIN = 12;
const CARD_STORAGE_KEY = 'credit_cards';
const DASHBOARD_CACHE_KEY = 'dashboard_summary_cache_v1';
const SECURITY_PREF_KEY = 'security_privacy_preferences';
const IS_NARROW_HOME = width < 390;
const roundDownToHundred = (value: number) => Math.floor(Number(value || 0) / 100) * 100;
const UTILITY_TILE_WIDTH = (width - (IS_NARROW_HOME ? HOME_NARROW_SIDE_PADDING : HOME_SIDE_PADDING) * 2 - 24) / 4;
const earlySalaryWallet = require('../assets/images/early-salary-wallet.png');

// ─── Palette (matches the new home mockup) ─────────────────
// Dashboard theme: white, with pista (pistachio) green where dark green used to be
const C = {
  bg: '#FFFFFF',
  card: '#FFFFFF',
  teal900: '#4F7F30', // headings / strong accents (pista, still readable on white)
  teal700: '#86BD58', // buttons, icons, links (light pista)
  mint: '#B2DA8B',    // light pista
  mintLight: '#F3F9EC',
  gold: '#E7A93C',
  goldLight: '#FBEBCC',
  ink: '#1C211E',     // one black for all text
  inkDim: '#5C6460',  // one grey for secondary text
  inkFaint: '#9AA19D',
  line: '#EDF3E6',
  trouser: '#2B3A4A',
  shirt: '#BFE3F5',
  tie: '#1F3A5F',
  hair: '#3B2A20',
  skin: '#F2C29B',
  shoe: '#181C22',
};
const HERO_GRADIENT: [string, string] = ['#FFFFFF', '#CFE8B4']; // white to light pista (the photo has a see-through background)
const MINT_GRADIENT: [string, string] = [C.mint, C.teal700];
const SLIDE_GRADIENTS: [string, string][] = [
  [C.teal900, C.mint],
  ['#c9852a', C.gold],
  [C.teal900, C.teal700],
  [C.teal700, '#2FD989'],
];

// Animated wrappers for SVG primitives
const AnimatedG = Animated.createAnimatedComponent(G);
const AnimatedCircle = Animated.createAnimatedComponent(Circle);
const AnimatedRect = Animated.createAnimatedComponent(Rect);

const showDashboardAlert = (title: string, message: string) => {
  if (Platform.OS === 'web' && typeof window !== 'undefined') {
    window.alert(`${title}\n${message}`);
    return;
  }
  Alert.alert(title, message);
};

const getErrorMessage = (error: any, fallback: string) => {
  const detail = error?.response?.data?.detail ?? error?.message;
  if (!detail) return fallback;
  if (typeof detail === 'string') return detail;
  if (Array.isArray(detail)) {
    return detail
      .map((item) => {
        if (typeof item === 'string') return item;
        const location = Array.isArray(item?.loc) ? item.loc.join('.') : '';
        const message = item?.msg || JSON.stringify(item);
        return location ? `${location}: ${message}` : message;
      })
      .join('\n');
  }
  return detail?.message || JSON.stringify(detail);
};

interface User {
  id: string;
  name: string;
  email: string;
  mobile: string;
  employee_id: string;
  role?: string;
  company_logo_name?: string;
  company_logo_type?: string;
  company_logo_base64?: string;
}
interface Voucher { id: string; name: string; icon: string; balance: number; total: number; expiry: string; category: string; color: string; transactions: number; }
interface CreditCard { id: string; employee_id: string; cardholder_name: string; bank_name?: string; brand: string; last4: string; expiry: string; due_date: string; nickname: string; amount_due: number; }
interface EligibilityData {
  eligible: boolean;
  max_advance_amount?: number;
  max_total_advance?: number;
  total_amount_requested?: number;
  monthly_salary?: number;
  next_salary_date?: string;
  reason?: string;
  salary_missing?: boolean;
}
interface DashboardSummary {
  success: boolean;
  employee?: User;
  access?: Record<string, boolean>;
  early_salary?: EligibilityData;
  latest_expenses?: any[];
  vouchers?: Voucher[];
  cards?: CreditCard[];
  group_health_enabled?: boolean;
}
interface DashboardCache {
  employeeId: string;
  savedAt: number;
  summary: DashboardSummary;
}

const getNextSalaryLabel = (nextSalaryDate?: string) => {
  if (nextSalaryDate) {
    const parsedDate = new Date(nextSalaryDate);
    if (!Number.isNaN(parsedDate.getTime())) {
      return parsedDate.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
    }
  }
  const nextDate = new Date();
  const salaryDay = 28;
  if (nextDate.getDate() > salaryDay) {
    nextDate.setMonth(nextDate.getMonth() + 1);
  }
  nextDate.setDate(salaryDay);
  return nextDate.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
};

const renderBankPattern = (pattern: string, accent: string) => (
  <View pointerEvents="none" style={s.bankPatternLayer}>
    {pattern === 'wave' && [0, 1, 2, 3].map((item) => (
      <View
        key={`wave-${item}`}
        style={[
          s.bankWaveLine,
          { borderColor: accent, bottom: 18 + item * 9, opacity: 0.1 + item * 0.04 },
        ]}
      />
    ))}
    {pattern === 'diagonal' && [0, 1, 2].map((item) => (
      <View
        key={`diagonal-${item}`}
        style={[
          s.bankDiagonalLine,
          { backgroundColor: accent, right: 22 + item * 54, opacity: 0.08 + item * 0.03 },
        ]}
      />
    ))}
    {pattern === 'grid' && [0, 1, 2, 3].map((item) => (
      <View
        key={`grid-${item}`}
        style={[
          s.bankGridLine,
          { borderColor: accent, right: 18 + item * 28, bottom: 8 + item * 9, opacity: 0.12 },
        ]}
      />
    ))}
    {pattern === 'dots' && [0, 1, 2, 3, 4].map((item) => (
      <View
        key={`dots-${item}`}
        style={[
          s.bankDot,
          { backgroundColor: accent, right: 24 + item * 18, bottom: 18 + (item % 2) * 18, opacity: 0.12 },
        ]}
      />
    ))}
    {pattern === 'rings' && [0, 1, 2].map((item) => (
      <View
        key={`rings-${item}`}
        style={[
          s.bankRing,
          { borderColor: accent, right: 20 + item * 12, bottom: 18 + item * 10, opacity: 0.08 + item * 0.03 },
        ]}
      />
    ))}
  </View>
);

/* ══════════════════════ Reusable animation hooks ══════════════════════ */

/** Repeats a value between two states forever. */
const useLoop = (
  from: number,
  to: number,
  duration: number,
  delay = 0,
  easing: (v: number) => number = Easing.inOut(Easing.quad),
) => {
  const ref = useRef(new Animated.Value(from)).current;
  const active = useDashboardAnimationsActive();
  useEffect(() => {
    if (!active) return;
    let mounted = true;
    let current: Animated.CompositeAnimation | null = null;
    const run = () => {
      if (!mounted) return;
      current = Animated.sequence([
        Animated.delay(delay),
        Animated.timing(ref, { toValue: to, duration, easing, useNativeDriver: true }),
        Animated.timing(ref, { toValue: from, duration, easing, useNativeDriver: true }),
      ]);
      current.start(({ finished }) => finished && run());
    };
    run();
    return () => { mounted = false; current?.stop(); };
  }, [from, to, duration, delay, easing, ref, active]);
  return ref;
};

/** Spins a driver value 0→1 continuously (interpolate to '0deg'→'360deg' for rotation). */
const useSpin = (duration: number) => {
  const ref = useRef(new Animated.Value(0)).current;
  const active = useDashboardAnimationsActive();
  useEffect(() => {
    if (!active) return;
    const loop = Animated.loop(
      Animated.timing(ref, { toValue: 1, duration, easing: Easing.linear, useNativeDriver: true }),
    );
    loop.start();
    return () => loop.stop();
  }, [duration, ref, active]);
  return ref;
};

/* ══════════════════════ Illustrated animated scenes ══════════════════════ */

/** Hero mascot: a small worker with a spinning gold coin in hand */
const HeroMascot: React.FC<{ size?: number }> = ({ size = 56 }) => {
  const bob = useLoop(0, 1, 1100);
  // Coin pulse from the frame clock (animated transforms on SVG groups break in the installed app).
  const coinMs = useAnimationClock(useDashboardAnimationsActive(), 20);
  const coinScale = 1 + 0.12 * pingPong(coinMs, 1100);
  const translateY = bob.interpolate({ inputRange: [0, 1], outputRange: [0, -5] });
  return (
    <Animated.View style={{ width: size, height: size * 1.06, transform: [{ translateY }] }}>
      <Svg viewBox="0 0 60 64" width={size} height={size * 1.06}>
        {/* raised arm holding coin */}
        <Line x1="38" y1="46" x2="47" y2="26" stroke="#fff" strokeWidth={7} strokeLinecap="round" />
        <Circle cx="48" cy="23" r={3.6} fill={C.skin} />
        <G transform={`translate(48 12) scale(${coinScale.toFixed(3)}) translate(-48 -12)`}>
          <Circle cx="48" cy="12" r={9} fill={C.gold} />
          <SvgText x="48" y="15.5" textAnchor="middle" fontSize={9} fontWeight="700" fill="#7A5416">₹</SvgText>
        </G>
        {/* body */}
        <Path d="M6 62c0-13 7-20 24-20s24 7 24 20" fill="#fff" />
        <Path d="M18 46h16l-1 6-7 4-7-4z" fill={C.gold} opacity={0.9} />
        {/* head */}
        <Circle cx="30" cy="26" r={15} fill={C.skin} />
        <Path d="M15 26a15 15 0 0 1 15-15c5.4 0 9 2 11 5-4-1-9-1-14 1-4 2-7 5-8 9-1 2-2 2-3-1z" fill={C.hair} />
        <Path d="M22 26q2.6 -2 5.2 0M32.8 26q2.6 -2 5.2 0" stroke="#20302c" strokeWidth={1.7} fill="none" strokeLinecap="round" />
        <Path d="M23 33q7 6 14 0" stroke="#20302c" strokeWidth={1.9} fill="none" strokeLinecap="round" />
        <Line x1="18" y1="47" x2="10" y2="34" stroke="#fff" strokeWidth={7} strokeLinecap="round" />
        <Circle cx="9" cy="32" r={3.6} fill={C.skin} />
      </Svg>
    </Animated.View>
  );
};

/** A single coin floating up in the hero header */
const RisingCoin: React.FC<{ right: number; size: number; delay: number; duration: number }> = ({
  right, size, delay, duration,
}) => {
  const t = useRef(new Animated.Value(0)).current;
  const active = useDashboardAnimationsActive();
  useEffect(() => {
    if (!active) return;
    const loop = Animated.loop(
      Animated.sequence([
        Animated.delay(delay),
        Animated.timing(t, { toValue: 1, duration, easing: Easing.in(Easing.quad), useNativeDriver: true }),
        Animated.timing(t, { toValue: 0, duration: 0, useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [delay, duration, t, active]);
  const translateY = t.interpolate({ inputRange: [0, 1], outputRange: [0, -140] });
  const opacity = t.interpolate({ inputRange: [0, 0.12, 0.75, 1], outputRange: [0, 0.9, 0.55, 0] });
  const scale = t.interpolate({ inputRange: [0, 1], outputRange: [0.6, 1] });
  return (
    <Animated.View
      pointerEvents="none"
      style={{
        position: 'absolute',
        right,
        bottom: 14,
        width: size,
        height: size,
        borderRadius: size / 2,
        backgroundColor: C.gold,
        transform: [{ translateY }, { scale }],
        opacity,
      }}
    />
  );
};

/** Small glossy calculator (keys light up one by one, like someone is typing) */
const MiniCalculator: React.FC<{ size: number }> = ({ size }) => {
  const active = useDashboardAnimationsActive();
  const ms = useAnimationClock(active);
  const litKey = Math.floor(ms / 260) % 12;
  const cursorOn = Math.floor(ms / 500) % 2 === 0;
  const labels = ['7', '8', '9', '÷', '4', '5', '6', '×', '1', '2', '3', '−'];
  return (
    <Svg viewBox="0 0 100 118" width={size} height={(size * 118) / 100}>
      <Defs>
        <SvgLinearGradient id="mcBody" x1="0" y1="0" x2="1" y2="1">
          <Stop offset="0" stopColor="#A7B0B5" />
          <Stop offset="1" stopColor="#6B767C" />
        </SvgLinearGradient>
        <SvgLinearGradient id="mcScreen" x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor="#F4F6F5" />
          <Stop offset="1" stopColor="#DFE4E2" />
        </SvgLinearGradient>
        <SvgLinearGradient id="mcGold" x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor="#E9ECEB" />
          <Stop offset="1" stopColor="#C9CFCD" />
        </SvgLinearGradient>
      </Defs>
      <Rect x="2" y="2" width={96} height={114} rx={14} fill="url(#mcBody)" />
      <Path d="M16 2 h68 a14 14 0 0 1 14 14 v6 q-48 -10 -96 6 v-12 a14 14 0 0 1 14 -14z" fill="#fff" opacity={0.08} />
      <Rect x="10" y="12" width={80} height={30} rx={7} fill="url(#mcScreen)" />
      <SvgText x="84" y="34" textAnchor="end" fontSize={13} fontWeight="800" fill="#3B4549">₹46,800</SvgText>
      {cursorOn ? <Rect x="86" y="24" width={1.6} height={11} fill="#3B4549" /> : null}
      {labels.map((label, i) => {
        const x = 10 + (i % 4) * 20.5;
        const y = 48 + Math.floor(i / 4) * 15;
        const op = i % 4 === 3;
        return (
          <G key={i}>
            <Rect x={x} y={y} width={17} height={11.5} rx={3.5} fill={i === litKey ? 'rgba(255,255,255,0.55)' : op ? 'rgba(255,255,255,0.28)' : 'rgba(255,255,255,0.18)'} />
            <SvgText x={x + 8.5} y={y + 8.4} textAnchor="middle" fontSize={7} fontWeight="700" fill={i === litKey ? '#3B4549' : '#F4F6F5'}>{label}</SvgText>
          </G>
        );
      })}
      <Rect x="10" y="95" width={80} height={13} rx={4} fill="url(#mcGold)" />
      <SvgText x="50" y="104.5" textAnchor="middle" fontSize={7.5} fontWeight="800" fill="#4A5458">= CALCULATE</SvgText>
    </Svg>
  );
};

/**
 * Loop helper for SVG animations. Must use `useNativeDriver: false` because
 * the native driver only supports style transforms / opacity — not SVG props
 * like `x`, `y`, `rotation` which is what react-native-svg needs.
 */
const useSvgLoop = (from: number, to: number, duration: number) => {
  const ref = useRef(new Animated.Value(from)).current;
  const active = useDashboardAnimationsActive();
  useEffect(() => {
    if (!active) return;
    let mounted = true;
    let current: Animated.CompositeAnimation | null = null;
    const run = () => {
      if (!mounted) return;
      current = Animated.sequence([
        Animated.timing(ref, { toValue: to, duration, easing: Easing.inOut(Easing.sin), useNativeDriver: false }),
        Animated.timing(ref, { toValue: from, duration, easing: Easing.inOut(Easing.sin), useNativeDriver: false }),
      ]);
      current.start(({ finished }) => finished && run());
    };
    run();
    return () => { mounted = false; current?.stop(); };
  }, [from, to, duration, ref, active]);
  return ref;
};

/* ══════════════════════ Main Dashboard component ══════════════════════ */

// The monthly "check your eligibility" popup shows once per app open.
let eligibilityPromptShown = false;

export default function Dashboard() {
  const { colors } = useAppTheme();
  const { user: sessionUser, token, updateUser } = useAuth();
  const insets = useSafeAreaInsets();
  const { width: windowWidth } = useWindowDimensions();
  const isNarrowHome = windowWidth < 390;
  const isTinyHome = windowWidth < 340;
  const footerReserve = Math.max(insets.bottom + 104, 116);
  const sidePad = isNarrowHome ? HOME_NARROW_SIDE_PADDING : HOME_SIDE_PADDING;
  const sliderCardWidth = windowWidth - sidePad * 2;
  const [user, setUser] = useState<User | null>(null);
  const [vouchers, setVouchers] = useState<Voucher[]>([]);
  const [cards, setCards] = useState<CreditCard[]>([]);
  const [initializingUser, setInitializingUser] = useState(true);
  const [summaryLoading, setSummaryLoading] = useState(false);
  const [summaryLoaded, setSummaryLoaded] = useState(false);
  const lastAppliedSummaryRef = useRef('');
  const [refreshing, setRefreshing] = useState(false);
  const [eligibility, setEligibility] = useState<EligibilityData | null>(null);
  const [expenses, setExpenses] = useState<any[]>([]);
  const [productAccess, setProductAccess] = useState({ reimbursement: true, early_salary: true, credit_card: true, group_health: true });
  const [supervisorExpenses, setSupervisorExpenses] = useState<any[]>([]);
  const [processingSupervisorExpenseId, setProcessingSupervisorExpenseId] = useState<string | null>(null);
  const [hideBalance, setHideBalance] = useState(false);
  const [groupHealthEnabled, setGroupHealthEnabled] = useState(false);
  const [bannerIndex, setBannerIndex] = useState(0);
  const lastDashboardFetchRef = useRef(0);
  const dashboardRequestInFlightRef = useRef<Promise<void> | null>(null);
  const dashboardMountedAtRef = useRef(perfNow());
  const firstUsableLoggedRef = useRef(false);
  const hasDashboardDataRef = useRef(false);
  const cachedCardsRef = useRef<CreditCard[]>([]);
  const firstFocusHandledRef = useRef(false);
  const supervisorLoadedForRef = useRef<string | null>(null);
  const bannerScrollRef = useRef<ScrollView | null>(null);

  useEffect(() => {
    perfLog('DASHBOARD_MOUNT', 0);
    perfLog('DASHBOARD_FIRST_RENDER', perfNow() - dashboardMountedAtRef.current);
  }, []);

  useEffect(() => {
    if (sessionUser && token) void loadUserAndData();
    else if (!sessionUser) setInitializingUser(false);
  }, [sessionUser?.employee_id, sessionUser?.id, token]);

  // Pause every decorative animation while another screen is on top of the dashboard.
  useFocusEffect(
    useCallback(() => {
      setDashboardAnimationsActive(true);
      return () => setDashboardAnimationsActive(false);
    }, [])
  );

  // Saved vehicles (from My Vehicle): when there are any, their cards replace the running-car banner.
  const [savedVehicles, setSavedVehicles] = useState<SavedVehicle[]>([]);
  useFocusEffect(
    useCallback(() => {
      let alive = true;
      Promise.all([AsyncStorage.getItem(VEHICLE_LIST_KEY), AsyncStorage.getItem(VEHICLE_STORAGE_KEY)])
        .then(([rawList, rawOne]) => {
          if (!alive) return;
          try {
            let list: SavedVehicle[] = rawList ? JSON.parse(rawList) || [] : [];
            if (!list.length && rawOne) list = [JSON.parse(rawOne)];
            setSavedVehicles(list.filter((v) => v && v.regNo));
          } catch {
            setSavedVehicles([]);
          }
        })
        .catch(() => {});
      return () => { alive = false; };
    }, [])
  );

  useFocusEffect(
    useCallback(() => {
      if (!firstFocusHandledRef.current) {
        firstFocusHandledRef.current = true;
        return;
      }
      loadPrivacyPrefs();
    }, [])
  );

  useLiveDataRefresh(
    useCallback(() => {
      if (user?.employee_id) {
        return fetchDashboardSummary(user.employee_id, { silent: true });
      }
    }, [user?.employee_id]),
    [user?.employee_id, user?.id],
    {
      enabled: summaryLoaded && !summaryLoading,
      intervalMs: 60000,
      resource: 'dashboard-summary',
      staleTimeMs: 60_000,
      getLastFetched: () => lastDashboardFetchRef.current,
    },
  );

  const applyPrivacyPrefs = (rawPrefs: string | null) => {
    try {
      const prefs = JSON.parse(rawPrefs || '{}');
      setHideBalance(prefs.hideBalance === true);
    } catch {
      setHideBalance(false);
    }
  };

  const loadPrivacyPrefs = async () => {
    const prefs = await AsyncStorage.getItem(SECURITY_PREF_KEY);
    applyPrivacyPrefs(prefs);
  };

  const readDashboardCache = (rawCache: string | null, employeeId: string) => {
    if (!rawCache) return null;
    try {
      const parsed = JSON.parse(rawCache) as DashboardCache;
      if (parsed?.employeeId !== employeeId || !parsed?.summary) return null;
      return parsed;
    } catch {
      return null;
    }
  };

  const readCardCache = (rawCards: string | null, employeeId: string) => {
    try {
      const parsed = JSON.parse(rawCards || '[]');
      return Array.isArray(parsed) ? parsed.filter((card: CreditCard) => card.employee_id === employeeId) : [];
    } catch {
      return [];
    }
  };

  const loadUserAndData = async () => {
    const start = perfNow();
    try {
      if (sessionUser) {
        const parsed = sessionUser;
        setUser(parsed);
        setInitializingUser(false);
        if (!firstUsableLoggedRef.current) {
          firstUsableLoggedRef.current = true;
          perfLog('Dashboard navigation', perfNow() - dashboardMountedAtRef.current);
          perfLog('Dashboard first usable UI', perfNow() - dashboardMountedAtRef.current);
        }
        const cacheStart = perfNow();
        perfLog('DASHBOARD_CACHE_START', 0);
        try {
          const [privacyPrefs, cachedDashboard, cachedCards] = await Promise.all([
            AsyncStorage.getItem(SECURITY_PREF_KEY),
            AsyncStorage.getItem(DASHBOARD_CACHE_KEY),
            AsyncStorage.getItem(CARD_STORAGE_KEY),
          ]);
          applyPrivacyPrefs(privacyPrefs);
          cachedCardsRef.current = readCardCache(cachedCards, parsed.employee_id);
          const dashboardCache = readDashboardCache(cachedDashboard, parsed.employee_id);
          if (dashboardCache) {
            await applyDashboardSummary(dashboardCache.summary, parsed.employee_id, {
              allowCardFallback: true,
              persistCache: false,
              persistUser: false,
              source: 'cache',
            });
          } else if (cachedCardsRef.current.length > 0) {
            setCards(cachedCardsRef.current);
          }
        } catch (cacheError) {
          console.warn('Unable to read dashboard cache.', cacheError);
          applyPrivacyPrefs(null);
          cachedCardsRef.current = [];
        } finally {
          perfLog('DASHBOARD_CACHE_READY', perfNow() - cacheStart);
        }
        await fetchDashboardSummary(parsed.employee_id);
        void fetchSupervisorExpenses(parsed.id, parsed.employee_id);
      } else {
        setInitializingUser(false);
      }
    } catch {
      // Root auth guard owns redirect behavior; dashboard keeps the shell non-blocking.
    } finally {
      perfLog('Dashboard local session load', perfNow() - start);
    }
  };

  const applyDashboardSummary = async (
    summary: DashboardSummary,
    employeeId: string,
    options: { allowCardFallback?: boolean; persistCache?: boolean; persistUser?: boolean; source?: 'api' | 'cache' } = {},
  ) => {
    const dataReadyStart = perfNow();
    // The same data can arrive more than once (phone copy, speed cache, server). If nothing
    // changed, don't redraw the screen again (that caused a visible blink on opening).
    let summaryText = '';
    try { summaryText = JSON.stringify(summary); } catch { summaryText = ''; }
    if (summaryText && summaryText === lastAppliedSummaryRef.current) {
      setSummaryLoaded(true);
      hasDashboardDataRef.current = true;
      return;
    }
    lastAppliedSummaryRef.current = summaryText;
    const persistCache = options.persistCache !== false;
    const persistUser = options.persistUser !== false;
    const access = {
      reimbursement: summary.access?.reimbursement !== false,
      early_salary: summary.access?.early_salary !== false,
      credit_card: summary.access?.credit_card !== false,
      group_health: summary.access?.group_health !== false,
    };
    setProductAccess(access);
    if (summary.employee) {
      const mergedUser = user ? { ...user, ...summary.employee } : (summary.employee as User);
      setUser(mergedUser);
      if (persistUser) {
        await updateUser(mergedUser);
      }
    }
    setEligibility(summary.early_salary || null);
    setExpenses(summary.latest_expenses || []);
    setVouchers(summary.vouchers || []);
    const fetchedCards = summary.cards || [];
    setCards(fetchedCards.length > 0 || !options.allowCardFallback ? fetchedCards : cachedCardsRef.current);
    setGroupHealthEnabled(access.group_health !== false && summary.group_health_enabled === true);
    if (persistCache) {
      const writes = [
        AsyncStorage.setItem(DASHBOARD_CACHE_KEY, JSON.stringify({ employeeId, savedAt: Date.now(), summary })),
      ];
      if (access.credit_card !== false) {
        writes.push(AsyncStorage.setItem(CARD_STORAGE_KEY, JSON.stringify(fetchedCards)));
      }
      await Promise.all(writes);
    }
    setSummaryLoaded(true);
    hasDashboardDataRef.current = true;
    perfLog('DASHBOARD_DATA_READY', perfNow() - dataReadyStart, options.source || 'api');
  };

  // Re-draw when a background refresh brings a newer dashboard summary.
  useApiRevalidate(['/api/mobile/dashboard-summary'], () => {
    if (user?.employee_id) fetchDashboardSummary(user.employee_id, { force: true, silent: true });
  });

  // Pre-load what the Wallet, History and Menu tabs need (also started at login;
  // repeated calls share the same network requests, so this is only a safety net).
  useEffect(() => {
    if (!user?.employee_id || (user?.role && user.role !== 'employee')) return;
    preloadEmployeeData(user.employee_id);
  }, [user?.employee_id, user?.role]);

  const fetchDashboardSummary = async (empId?: string, options: { force?: boolean; silent?: boolean } = {}) => {
    const employeeId = empId || user?.employee_id;
    if (!employeeId) return;
    if (dashboardRequestInFlightRef.current) return dashboardRequestInFlightRef.current;
    const now = Date.now();
    if (!options.force && now - lastDashboardFetchRef.current < 1500) return;
    lastDashboardFetchRef.current = now;
    const request = (async () => {
      const totalStart = perfNow();
      if (!options.silent) setSummaryLoading(true);
      try {
        const apiStart = perfNow();
        perfLog('DASHBOARD_API_START', 0);
        const response = await axios.get(`${BACKEND_URL}/api/mobile/dashboard-summary?fast=true`, {
          headers: token ? { Authorization: `Bearer ${token}` } : undefined,
        });
        perfLog('DASHBOARD_API_COMPLETE', perfNow() - apiStart);
        perfLog('Dashboard API', perfNow() - apiStart);
        await applyDashboardSummary(response.data, employeeId, {
          allowCardFallback: true,
          persistCache: true,
          persistUser: true,
          source: 'api',
        });
      } catch (error) {
        console.warn('Dashboard unable to fetch data, using cached dashboard data if available.', error);
        if (!hasDashboardDataRef.current && cachedCardsRef.current.length > 0 && productAccess.credit_card !== false) {
          setCards(cachedCardsRef.current);
        }
        if (!options.silent && !hasDashboardDataRef.current) {
          showDashboardAlert('Unable to Load Dashboard Data', getErrorMessage(error, 'Dashboard data could not be loaded. Please check backend configuration.'));
        }
      } finally {
        setSummaryLoading(false);
        setRefreshing(false);
        perfLog('Dashboard total', perfNow() - totalStart);
        dashboardRequestInFlightRef.current = null;
      }
    })();
    dashboardRequestInFlightRef.current = request;
    return request;
  };

  const onRefresh = () => { setRefreshing(true); fetchDashboardSummary(undefined, { force: true }); };

  const fetchSupervisorExpenses = async (supervisorId?: string, supervisorEmployeeId?: string) => {
    if (!supervisorId) return;
    if (supervisorLoadedForRef.current === supervisorId) return;
    supervisorLoadedForRef.current = supervisorId;
    const supervisorStart = perfNow();
    perfLog('SUPERVISOR_DATA_START', 0);
    try {
      const res = await axios.get(`${BACKEND_URL}/api/supervisor/expenses?supervisor_id=${supervisorId}&supervisor_employee_id=${supervisorEmployeeId || user?.employee_id || ''}`);
      setSupervisorExpenses(res.data.expenses || []);
    } catch (error) {
      console.warn('Unable to fetch supervisor approvals.', error);
      setSupervisorExpenses([]);
      supervisorLoadedForRef.current = null;
    } finally {
      perfLog('SUPERVISOR_DATA_COMPLETE', perfNow() - supervisorStart);
    }
  };

  const handleSupervisorExpense = async (expense: any, action: 'approved' | 'rejected') => {
    if (!expense?.id || processingSupervisorExpenseId) return;
    const supervisorId = expense?.details?.supervisor_id || user?.id || '';
    const supervisorEmployeeId = user?.employee_id || '';
    const params = new URLSearchParams({
      supervisor_id: String(supervisorId),
      supervisor_employee_id: String(supervisorEmployeeId),
      action,
      remarks: '',
    });
    try {
      setProcessingSupervisorExpenseId(expense.id);
      await axios.put(
        `${BACKEND_URL}/api/supervisor/expenses/${expense.id}/approve?${params.toString()}`,
        { action, remarks: '', supervisor_id: supervisorId, supervisor_employee_id: supervisorEmployeeId }
      );
      setSupervisorExpenses(prev => prev.filter(item => item.id !== expense.id));
      showDashboardAlert('Success', `Claim ${action === 'approved' ? 'approved' : 'rejected'} successfully`);
      await fetchDashboardSummary(user?.employee_id, { force: true });
    } catch (error: any) {
      showDashboardAlert('Error', error.response?.data?.detail || 'Failed to update expense');
    } finally {
      setProcessingSupervisorExpenseId(null);
    }
  };

  const getIconComponent = (n: string): any =>
    ({ coffee: 'coffee', car: 'car', zap: 'flash', home: 'home', 'shopping-bag': 'shopping', gift: 'gift' }[n] || 'tag');

  const getDaysLeft = (d: string) =>
    Math.ceil((new Date(d).getTime() - Date.now()) / 86400000);

  const getInitials = (n: string) =>
    n?.split(' ').map(x => x[0]).join('').toUpperCase().slice(0, 2) || 'U';

  const renderCreditCard = (card: CreditCard, index: number) => {
    const dueDays = getDaysLeft(card.due_date);
    const dueLabel = dueDays === null ? 'Due date unknown' : dueDays < 0 ? `Past due ${Math.abs(dueDays)}d` : `${dueDays}d left`;
    const bankTheme = getBankTheme(card.bank_name);
    const displayBank = getDisplayBankName(card.bank_name);
    const cardStyle = [
      s.creditCardBox,
      s.creditCardSliderItem,
      {
        width: sliderCardWidth,
        marginRight: index < cards.length - 1 ? SLIDER_CARD_MARGIN : 0,
        backgroundColor: bankTheme.background,
        borderColor: bankTheme.border,
      },
    ];
    const cardContent = (
      <View style={s.creditCardArtworkContent}>
        <View style={s.creditCardHeader}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={[s.creditCardLabel, { color: bankTheme.text }]} numberOfLines={1}>{card.nickname || card.brand}</Text>
            {!bankTheme.cardImage && displayBank ? <Text style={[s.creditCardBank, { color: bankTheme.accent }]} numberOfLines={1}>{displayBank}</Text> : null}
          </View>
          <MaterialCommunityIcons name="credit-card" size={24} color={bankTheme.text} />
        </View>
        <Text style={s.creditCardNumber}>•••• {card.last4}</Text>
        <View style={s.creditCardDetailsRow}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={s.creditCardDetailTitle}>Holder</Text>
            <Text style={s.creditCardDetailText} numberOfLines={1}>{card.cardholder_name}</Text>
          </View>
          <View style={{ alignItems: 'flex-end', marginLeft: 12 }}>
            <Text style={s.creditCardDetailTitle}>Expires</Text>
            <Text style={s.creditCardDetailText}>{card.expiry}</Text>
          </View>
        </View>
        <View style={s.creditCardDetailsRow}>
          <View>
            <Text style={s.creditCardDetailTitle}>Due</Text>
            <Text style={s.creditCardDetailText}>{dueLabel}</Text>
          </View>
          <View style={{ alignItems: 'flex-end' }}>
            <Text style={s.creditCardDetailTitle}>Amount</Text>
            <Text style={s.creditCardDetailText}>{'₹'}{card.amount_due?.toLocaleString('en-IN') || '0'}</Text>
          </View>
        </View>
        <TouchableOpacity
          style={[s.creditCardButton, { backgroundColor: bankTheme.button }]}
          onPress={() => router.push({ pathname: '/credit-card-detail', params: { id: card.id } })}
          activeOpacity={0.8}
        >
          <Text style={[s.creditCardButtonText, { color: bankTheme.buttonText }]}>Pay Card</Text>
        </TouchableOpacity>
      </View>
    );

    if (bankTheme.cardImage) {
      return (
        <ImageBackground
          key={card.id}
          source={bankTheme.cardImage}
          resizeMode="stretch"
          imageStyle={s.creditCardBackgroundImage}
          style={cardStyle}
        >
          {cardContent}
        </ImageBackground>
      );
    }

    return (
      <LinearGradient
        colors={bankTheme.gradient}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        key={card.id}
        style={cardStyle}
      >
        {renderBankPattern(bankTheme.pattern, bankTheme.accent)}
        {cardContent}
      </LinearGradient>
    );
  };

  /* ── Salary math (identical to previous behavior) ── */
  const pendingExpenses = expenses.filter(e => ['pending', 'pending_supervisor', 'pending_employer'].includes(e.status)).length;
  const expenseStatusMap: any = {
    approved: { bg: C.mintLight, color: C.teal700, icon: 'check-circle' },
    rejected: { bg: '#FBE3E1', color: '#B94A40', icon: 'close-circle' },
    pending:  { bg: C.goldLight, color: '#a6741f', icon: 'clock-outline' },
    pending_supervisor:  { bg: C.goldLight, color: '#a6741f', icon: 'person-outline' },
    pending_employer:  { bg: C.goldLight, color: '#a6741f', icon: 'business-outline' },
  };
  const salaryDataUnavailable = !eligibility;
  const salaryMissing = eligibility?.salary_missing === true
    || (Boolean(eligibility) && Number(eligibility?.monthly_salary || 0) <= 0);
  const availableSalary = salaryMissing ? 0 : roundDownToHundred(Number(eligibility?.max_advance_amount || 0));
  const totalSalary = salaryMissing ? 0 : Number(eligibility?.monthly_salary || 0);
  const availablePercent = totalSalary > 0 ? Math.min(100, Math.round((availableSalary / totalSalary) * 100)) : 0;
  const withdrawnSalary = salaryMissing ? 0 : Number(eligibility?.total_amount_requested ?? Math.max(0, totalSalary - availableSalary));
  const nextSalaryLabel = getNextSalaryLabel(eligibility?.next_salary_date);
  const openEarlySalaryRequest = () => {
    if (salaryDataUnavailable) {
      void fetchDashboardSummary(user?.employee_id, { force: true });
      showDashboardAlert('Dashboard data unavailable', 'Please check your connection and try again.');
      return;
    }
    if (salaryMissing) {
      showDashboardAlert('Salary not configured', eligibility?.reason || 'Please ask your employer or admin to update your monthly salary.');
      return;
    }
    router.push('/early-salary-request');
  };
  // Dashboard card: one button that goes 1. eligibility -> 2. KYC -> 3. early salary.
  const heroData: any = eligibility || {};
  const heroRecheckDays = Number(heroData.recheck_days || 30);
  const heroKycDays = Number(heroData.kyc_recheck_days || 45);
  // Order: 1. KYC (PAN, Aadhaar, selfie) -> 2. eligibility (CIBIL) -> 3. apply (bank details are asked while applying)
  const heroStep: HeroStep = salaryDataUnavailable
    ? 'retry'
    : heroData.facility_disabled || heroData.blocked
      ? 'blocked'
      : !heroData.kyc_complete || !heroData.credit_check_passed
        ? 'eligibility'  // the card shows only CHECK ELIGIBILITY; if KYC is missing, a popup sends them to KYC
        : 'apply';
  const heroShortDate = (iso?: string | null) => (iso ? new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) : '');
  const heroKycExpired = Array.isArray(heroData.kyc_missing) && heroData.kyc_missing.some((m: string) => String(m).includes('expired'));
  const heroStatusText = heroStep === 'retry'
    ? 'Could not load. Tap retry.'
    : heroStep === 'blocked'
      ? (heroData.reason || '')
      : (heroStep as HeroStep) === 'kyc'
        ? heroKycExpired ? `It's been ${heroKycDays} days. Please verify your KYC again.` : 'Step 1 · Verify PAN, Aadhaar and a selfie'
        : heroStep === 'eligibility' && !heroData.kyc_complete
          ? heroKycExpired ? `It's been ${heroKycDays} days. Please verify your KYC again.` : 'Check your eligibility · KYC needed first'
        : heroStep === 'eligibility'
          ? heroData.credit_check_expired
            ? `Your eligibility check is over ${heroRecheckDays} days old. Please check again.`
            : heroData.credit_check_done
              ? (heroData.reason || 'Not eligible right now.')
              : 'KYC saved ✓ · Check your eligibility'
          : salaryMissing
              ? (heroData.reason || 'Salary not configured')
              : heroData.credit_valid_until
                ? `Eligible till ${heroShortDate(heroData.credit_valid_until)}`
                : 'You are eligible';
  const heroFee = heroData.fee_range;
  const heroFeeText = heroFee?.type === 'percentage'
    ? `fee ${Number(heroFee.percentage || 0)}%`
    : heroFee && Number(heroFee.max) > 0
      ? Number(heroFee.min) === Number(heroFee.max)
        ? `fee ₹${wholeFee(heroFee.max)}`
        : `fee ₹${wholeFee(heroFee.min)}–₹${wholeFee(heroFee.max)}`
      : 'fee ₹499–₹999';
  const onHeroPress = () => {
    if (heroStep === 'retry') {
      void fetchDashboardSummary(user?.employee_id, { force: true });
      return;
    }
    if (heroStep === 'blocked') {
      showDashboardAlert('Early salary', heroData.reason || 'Early salary is not available for your account right now.');
      return;
    }
    if ((heroStep as HeroStep) === 'kyc') {
      router.push('/kyc');
      return;
    }
    if ((heroStep as HeroStep) === 'eligibility' || !heroData.credit_check_passed) {
      openEligibility();
      return;
    }
    openEarlySalaryRequest();
  };
  // CHECK ELIGIBILITY: can be checked any time, but only once the KYC is saved (else a popup -> KYC).
  const openEligibility = () => {
    if (!heroData.kyc_complete) {
      if (Platform.OS === 'web') {
        appConfirm('Complete your KYC first', 'Your eligibility can be checked once your KYC (PAN, Aadhaar, selfie) is saved.', 'Complete KYC', 'Later')
          .then((ok) => { if (ok) router.push('/kyc'); });
      } else {
        Alert.alert('Complete your KYC first', 'Your eligibility can be checked once your KYC (PAN, Aadhaar, selfie) is saved.', [
          { text: 'Later', style: 'cancel' },
          { text: 'Complete KYC', onPress: () => router.push('/kyc') },
        ]);
      }
      return;
    }
    router.push('/eligibility' as any);
  };
  // Just logged in with OTP / signed up: ask app permissions once, then open KYC if it is not done.
  const dashLoaded = Boolean(eligibility);
  useEffect(() => {
    if (!dashLoaded) return;
    let cancelled = false;
    (async () => {
      if (!(await takeKycPrompt()) || cancelled) return;
      eligibilityPromptShown = true; // don't show the eligibility popup on top of this
      await requestStarterPermissions();
      if (!cancelled && !heroData.kyc_complete) router.push('/kyc?onboarding=1' as any);
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dashLoaded]);

  // Every month: once the KYC is saved and the eligibility check is missing or older than the
  // admin's days (default 30), ask once per app open to check it again.
  const eligibilityDue = Boolean(eligibility) && Boolean(heroData.kyc_complete) && !heroData.credit_check_passed
    && !heroData.facility_disabled && !heroData.blocked;
  useEffect(() => {
    if (!eligibilityDue || eligibilityPromptShown) return undefined;
    const t = setTimeout(() => {
      if (eligibilityPromptShown) return;
      eligibilityPromptShown = true;
      const title = heroData.credit_check_expired ? 'Monthly eligibility check' : 'Check your eligibility';
      const message = heroData.credit_check_expired
        ? `Your eligibility check is older than ${heroRecheckDays} days. Please check again to keep getting early salary.`
        : 'Your KYC is saved. Check your eligibility to see how much early salary you can get.';
      if (Platform.OS === 'web') {
        appConfirm(title, message, 'Check now', 'Later').then((ok) => { if (ok) router.push('/eligibility' as any); });
      } else {
        Alert.alert(title, message, [
          { text: 'Later', style: 'cancel' },
          { text: 'Check now', onPress: () => router.push('/eligibility' as any) },
        ]);
      }
    }, 1200);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [eligibilityDue]);
  const companyLogoUri = user?.company_logo_base64
    ? `data:${user.company_logo_type || 'image/png'};base64,${user.company_logo_base64}`
    : '';
  const wholeMoneyText = (value: number) => Math.round(Number(value || 0)).toLocaleString('en-IN', { maximumFractionDigits: 0 });
  const moneyText = (value: number) => hideBalance ? '••••' : `₹${wholeMoneyText(value)}`;
  const heroMoneyText = (value: number) => hideBalance ? '••••' : wholeMoneyText(value);
  const salaryValueText = salaryDataUnavailable ? 'Unavailable' : salaryMissing ? 'Not configured' : moneyText(totalSalary);

  /* ── Hero animations ── */
  const heroRise = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.timing(heroRise, {
      toValue: 1, duration: 550, delay: 50,
      easing: Easing.bezier(0.2, 0.8, 0.2, 1), useNativeDriver: true,
    }).start();
  }, [heroRise]);
  const heroTranslate = heroRise.interpolate({ inputRange: [0, 1], outputRange: [10, 0] });

  const progressFill = useRef(new Animated.Value(0)).current;
  const animationsActive = useDashboardAnimationsActive();
  useEffect(() => {
    if (!animationsActive) return;
    let mounted = true;
    let current: Animated.CompositeAnimation | null = null;
    const target = availablePercent / 100;
    // Fills once to the real value and stops. (It used to "breathe" up and down forever: that
    // re-measured the green card on every frame, made scrolling stutter, and showed wrong amounts.)
    current = Animated.timing(progressFill, {
      toValue: target,
      duration: 1100, delay: 300, easing: Easing.bezier(0.2, 0.7, 0.2, 1), useNativeDriver: false,
    });
    current.start();
    return () => { mounted = false; current?.stop(); };
  }, [progressFill, availablePercent, animationsActive]);
  const progressWidth = progressFill.interpolate({
    inputRange: [0, 1], outputRange: ['0%', '100%'],
  });

  /* ── Salary amount blink (opacity 1 ↔ 0 every 500ms, step-end style) ── */
  const amountBlink = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    if (!animationsActive) return;
    let mounted = true;
    let current: Animated.CompositeAnimation | null = null;
    const tick = () => {
      if (!mounted) return;
      current = Animated.sequence([
        Animated.timing(amountBlink, { toValue: 1, duration: 0, useNativeDriver: true }),
        Animated.delay(1400),
        Animated.timing(amountBlink, { toValue: 0, duration: 0, useNativeDriver: true }),
        Animated.delay(700),
      ]);
      current.start(({ finished }) => finished && tick());
    };
    tick();
    return () => { mounted = false; current?.stop(); amountBlink.setValue(1); };
  }, [amountBlink, animationsActive]);

  const ctaPulse = useLoop(0, 1, 850);
  const ctaShadowRadius = ctaPulse.interpolate({ inputRange: [0, 1], outputRange: [0, 9] });
  const ctaShadowOpacity = ctaPulse.interpolate({ inputRange: [0, 1], outputRange: [0.45, 0] });

  /* ── Animated count-up for hero amount ── */
  // Counts up from 0 only the first time. When fresher data changes the amount, it moves
  // smoothly from the old value to the new one instead of jumping back to 0 (no blinking).
  const [countedAmount, setCountedAmount] = useState(0);
  const countProgress = useRef(new Animated.Value(0)).current;
  const shownAmountRef = useRef(0);
  useEffect(() => {
    const from = shownAmountRef.current;
    const to = availableSalary;
    if (from === to) {
      setCountedAmount(to);
      return undefined;
    }
    countProgress.setValue(0);
    // Re-rendering this whole screen on every animation frame made Android stutter;
    // update the number in ~20 steps instead.
    let lastStep = -1;
    const listener = countProgress.addListener(({ value }) => {
      const step = value >= 1 ? 20 : Math.floor(value * 20);
      if (step === lastStep) return;
      lastStep = step;
      const current = Math.round(from + (step / 20) * (to - from));
      shownAmountRef.current = current;
      setCountedAmount(current);
    });
    Animated.timing(countProgress, {
      toValue: 1, duration: from === 0 ? 1300 : 600, easing: Easing.out(Easing.cubic), useNativeDriver: false,
    }).start(() => { shownAmountRef.current = to; setCountedAmount(to); });
    return () => countProgress.removeListener(listener);
  }, [availableSalary, countProgress]);

  /* ── Banner autoplay ── */
  // Sliding promo banners (designed images in assets/images/promo). button = the CTA rectangle and
  // radius = the card's corner radius, in image pixels. stretch = pieces used to widen the banner on
  // wide screens without cutting anything.
  const banners = useMemo<PromoBannerSpec[]>(() => ([
    { key: 'goals', image: require('../assets/images/promo/bn-goals.jpg'), w: 1200, h: 295, button: [210, 192, 423, 245], radius: 41, route: '/goal-tracker', label: 'Start now',
      stretch: { leftImage: require('../assets/images/promo/bn-goals-left.jpg'), rightImage: require('../assets/images/promo/bn-goals-right.jpg'), mid: require('../assets/images/promo/bn-goals-mid.png'), leftW: 699, rightX: 693, seamMin: 696, seamMax: 696 } },
    { key: 'locker', image: require('../assets/images/promo/bn-locker.jpg'), w: 1200, h: 524, button: [65, 359, 377, 442], radius: 48, route: '/document-locker', label: 'Upload now',
      stretch: { leftImage: require('../assets/images/promo/bn-locker-left.jpg'), rightImage: require('../assets/images/promo/bn-locker-right.jpg'), mid: require('../assets/images/promo/bn-locker-mid.png'), leftW: 631, rightX: 625, seamMin: 628, seamMax: 628 } },
    { key: 'insurance', image: require('../assets/images/promo/bn-insurance.jpg'), w: 1200, h: 526, button: [210, 385, 498, 466], radius: 47, route: '/my-insurance', label: 'Add Policy',
      stretch: { leftImage: require('../assets/images/promo/bn-insurance-left.png'), rightImage: require('../assets/images/promo/bn-insurance-right.png'), mid: require('../assets/images/promo/bn-insurance-mid.png'), leftW: 755, rightX: 608, seamMin: 611, seamMax: 752 } },
    { key: 'card', image: require('../assets/images/promo/bn-card.jpg'), w: 1200, h: 505, button: [167, 327, 502, 404], radius: 54, route: '/credit-card', label: 'Add card',
      stretch: { leftImage: require('../assets/images/promo/bn-card-left.jpg'), rightImage: require('../assets/images/promo/bn-card-right.jpg'), mid: require('../assets/images/promo/bn-card-mid.png'), leftW: 626, rightX: 620, seamMin: 623, seamMax: 623 } },
    { key: 'refer', image: require('../assets/images/promo/bn-refer.jpg'), w: 1200, h: 541, button: [65, 370, 345, 460], radius: 47, route: '', label: 'Invite',
      stretch: { leftImage: require('../assets/images/promo/bn-refer-left.jpg'), rightImage: require('../assets/images/promo/bn-refer-right.jpg'), mid: require('../assets/images/promo/bn-refer-mid.png'), leftW: 735, rightX: 729, seamMin: 732, seamMax: 732 } },
  ]), []);
  // "Build your wealth": four option cards (the whole card is the button).
  const wealthTiles = useMemo<OptionTileSpec[]>(() => ([
    { key: 'networth', image: require('../assets/images/options/option-networth.jpg'), w: 480, h: 460, radius: 56, route: '/networth-calculator', label: 'Net Worth' },
    { key: 'insurance2', image: require('../assets/images/options/option-insurance.jpg'), w: 480, h: 460, radius: 56, route: '/my-insurance', label: 'My Insurance' },
    { key: 'locker2', image: require('../assets/images/options/option-locker.jpg'), w: 480, h: 460, radius: 56, route: '/document-locker', label: 'Document Locker' },
    { key: 'goals2', image: require('../assets/images/options/option-goal.jpg'), w: 480, h: 460, radius: 56, route: '/goal-tracker', label: 'Goal Tracker' },
  ]), []);

  // Each banner takes the full width (one at a time, like before). Height: the widest image fits the
  // width on phones; on big screens it is capped so the banner is not too tall.
  const bannerGap = 12;
  // Full width on every screen: on phones almost edge to edge (8 px each side), on tablet / web the
  // full page width like the other cards. The height follows the picture so nothing is cut.
  const bannerIsPhone = windowWidth < 600;
  const bannerEdge = 8;
  const bannerBleed = bannerIsPhone ? Math.max(0, sidePad - bannerEdge) : 0;
  const bannerWidth = sliderCardWidth + bannerBleed * 2;
  const slides = banners;
  const bannerFullHeight = Math.max(...banners.map((b) => Math.round(bannerWidth * b.h / b.w)));
  // Same height as before. On wide screens the banner is then widened to the full width (its plain
  // background is stretched, nothing is cut).
  const bannerHeight = bannerIsPhone ? bannerFullHeight : Math.min(bannerFullHeight, windowWidth >= 900 ? 280 : 240);
  // "Build your wealth" option cards: four in one row on tablet / web (half the earlier size),
  // two by two on phones.
  const wealthGap = 10;
  const wealthCols = windowWidth >= 600 ? 4 : 2;
  // half the earlier size on tablet / web; on phones two by two, clearly smaller than the banners
  // Laid out in columns like Quick actions (each card centred in its column):
  // tablet / web 4 columns, phones 2 by 2; the cards are smaller than the banners.
  const wealthColWidth = (sliderCardWidth - wealthGap * (wealthCols - 1)) / wealthCols;
  const wealthTileWidth = windowWidth >= 600
    ? Math.floor(Math.min(wealthColWidth * 0.62, 260))
    : Math.floor(Math.min(wealthColWidth * 0.86, 170));
  const bannerOffsets = useMemo(() => banners.map((_, i) => i * (bannerWidth + bannerGap)), [banners, bannerWidth]);

  const openBanner = (b: PromoBannerSpec) => {
    if (b.key === 'refer') {
      shareText(
        'Join me on Advance Pay',
        'I use Advance Pay to get my salary early when I need it. Join here: https://early-salary.vercel.app',
      ).catch(() => {});
      return;
    }
    router.push(b.route as any);
  };

  // Autoplay: one banner every 4.2 s. It pauses while the person touches / swipes the slider and
  // starts again 4.2 s after they let go, so the two never fight (that was the "shaky" feeling).
  const bannerTouching = useRef(false);
  const bannerResumeAt = useRef(0);
  const bannerIndexRef = useRef(0);
  const bannerAutoUntil = useRef(0); // the autoplay's own scroll: not a person swiping
  useEffect(() => {
    const t = setInterval(() => {
      if (bannerTouching.current || Date.now() < bannerResumeAt.current) return;
      const next = (bannerIndexRef.current + 1) % banners.length;
      bannerIndexRef.current = next;
      setBannerIndex(next);
      bannerAutoUntil.current = Date.now() + 900;
      bannerScrollRef.current?.scrollTo({ x: bannerOffsets[next] || 0, animated: true });
    }, 4200);
    return () => clearInterval(t);
  }, [banners.length, bannerOffsets]);

  // When the finger / trackpad lets go, glide straight to the nearest whole banner (never stop half-way).
  const settleBanner = (x: number) => {
    const step = bannerWidth + bannerGap;
    const idx = Math.max(0, Math.min(banners.length - 1, Math.round(x / step)));
    bannerIndexRef.current = idx;
    if (idx !== bannerIndex) setBannerIndex(idx);
    bannerTouching.current = false;
    bannerResumeAt.current = Date.now() + 4200;
    const target = bannerOffsets[idx] || 0;
    if (Math.abs(target - x) > 1) {
      bannerAutoUntil.current = Date.now() + 700;
      bannerScrollRef.current?.scrollTo({ x: target, animated: true });
    }
  };
  const bannerSettleTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onBannerDragStart = () => {
    bannerTouching.current = true;
  };
  const onBannerDragEnd = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const x = e.nativeEvent.contentOffset.x;
    const vx = Math.abs(Number((e.nativeEvent as any).velocity?.x || 0));
    // web has no momentum: settle now. Phone: a slow release has no momentum either, settle now too.
    if (Platform.OS === 'web' || vx < 0.05) settleBanner(x);
  };
  const onBannerMomentumEnd = (e: NativeSyntheticEvent<NativeScrollEvent>) => settleBanner(e.nativeEvent.contentOffset.x);
  // web (mouse wheel / trackpad / phone browser swipe): keep the dots right and pause autoplay a moment
  const onBannerScrollWeb = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    if (Platform.OS !== 'web' || Date.now() < bannerAutoUntil.current) return;
    const x = e.nativeEvent.contentOffset.x;
    const step = bannerWidth + bannerGap;
    const idx = Math.max(0, Math.min(banners.length - 1, Math.round(x / step)));
    if (idx !== bannerIndexRef.current) {
      bannerIndexRef.current = idx;
      setBannerIndex(idx);
    }
    bannerResumeAt.current = Date.now() + 4200;
    // trackpad / wheel / phone-browser swipe: as soon as the movement stops, glide to the nearest banner
    if (bannerSettleTimer.current) clearTimeout(bannerSettleTimer.current);
    bannerSettleTimer.current = setTimeout(() => settleBanner(x), 110);
  };

  /* ── Quick / utility actions data ── */
  const quickActions = useMemo(() => [
    ...(productAccess.reimbursement !== false ? [{ icon: 'upload' as const, label: 'Submit', route: '/submit-expense', colors: ['#FDBA74', '#EA580C'] as [string, string] }] : []),
    { icon: 'wallet' as const, label: 'Wallet', route: '/wallet', colors: ['#6EE7B7', '#059669'] as [string, string] },
    ...(productAccess.credit_card !== false ? [{ icon: 'credit-card' as const, label: 'Credit card', route: '/credit-card', colors: ['#C4B5FD', '#7C3AED'] as [string, string] }] : []),
    { icon: 'receipt-text' as const, label: 'Bill pay', route: '/pay', colors: ['#93C5FD', '#2563EB'] as [string, string] },
  ], [productAccess.reimbursement, productAccess.credit_card]);

  return (
    <View style={[s.safeArea, { backgroundColor: C.bg }]}>

      {/* ── Top Bar ── */}
      <View style={[s.topBar, { paddingTop: Math.max(insets.top, 20) + 8, paddingHorizontal: sidePad }]}>
        <View style={{ flex: 1 }}>
          <Text style={s.greeting}>Welcome back</Text>
          <Text style={s.userName}>{user?.name || 'Employee'}</Text>
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          {(user?.role === 'admin' || user?.role === 'employer') && (
            <TouchableOpacity style={s.iconBtn}
              onPress={() => router.push(user?.role === 'admin' ? '/admin-panel' : '/employer-panel')}>
              <Ionicons name="settings-outline" size={18} color={C.inkDim} />
            </TouchableOpacity>
          )}
          {companyLogoUri ? (
            <View style={s.companyLogoAvatar}>
              <Image source={{ uri: companyLogoUri }} style={s.companyLogoAvatarImage} resizeMode="contain" />
            </View>
          ) : (
            <LinearGradient colors={MINT_GRADIENT} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.avatar}>
              <Text style={s.avatarText}>{getInitials(user?.name || 'U')}</Text>
            </LinearGradient>
          )}
        </View>
      </View>

      <Animated.ScrollView
        style={s.scroll}
        contentContainerStyle={[s.scrollContent, { paddingBottom: footerReserve, minHeight: '150%' }]}
        showsVerticalScrollIndicator={false}
        // Animations pause while the page moves, so scrolling stays smooth (phone only:
        // the web browser does not report when scrolling stops, so they could stay paused).
        {...(Platform.OS !== 'web'
          ? {
              onScrollBeginDrag: scrollStarted,
              onScrollEndDrag: () => scrollEnded(400),
              onMomentumScrollBegin: scrollStarted,
              onMomentumScrollEnd: () => scrollEnded(),
            }
          : {})}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={C.mint} />}
      >
        {(initializingUser || summaryLoading) && !summaryLoaded ? (
          <View style={s.inlineLoadingCard}>
            <Text style={s.inlineLoadingText}>Loading dashboard...</Text>
          </View>
        ) : null}

        {/* ── Hero card: scrolls with the page. (It used to be "pinned" by moving it down by the
             scroll distance on every scroll event; on Android that lags a frame and the card shook.) ── */}
        {productAccess.early_salary !== false && (
          <Animated.View style={{ opacity: heroRise, transform: [{ translateY: heroTranslate }] }}>
            <LinearGradient colors={HERO_GRADIENT} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={[s.hero, { paddingHorizontal: sidePad }]}>
              <EarlySalaryHeroCard
                step={heroStep}
                availableText={heroStep === 'apply' && !salaryMissing ? moneyText(availableSalary) : undefined}
                statusText={heroStatusText}
                feeText={heroFeeText}
                onPress={onHeroPress}
                onInfo={() => showDashboardAlert('How it works', `1. Tap CHECK ELIGIBILITY. If your KYC (PAN, Aadhaar, selfie) is not done yet, you will do it first (renewed every ${heroKycDays} days).\n2. Check your eligibility (every ${heroRecheckDays} days).\n3. Apply and add your bank account.\n4. Get your early salary.`)}
              />

            </LinearGradient>
          </Animated.View>
        )}

        <View style={[s.contentSheet, { paddingHorizontal: sidePad }]}>

          {/* ── Stat strip ── */}
          {productAccess.early_salary !== false && (
            <View style={s.stats}>
              {[
                { label: 'Salary', value: salaryValueText, mode: 'default' as const },
                { label: 'Withdrawn', value: moneyText(withdrawnSalary), mode: 'default' as const, arrow: true },
                { label: 'Remaining', value: moneyText(availableSalary), mode: 'pos' as const },
                { label: 'Next salary', value: nextSalaryLabel, mode: 'small' as const },
              ].map((item, index, list) => (
                <React.Fragment key={item.label}>
                  <View style={s.stat}>
                    <View style={s.statLabelRow}>
                      {item.arrow ? <MaterialCommunityIcons name="arrow-down-bold" size={10} color={C.inkFaint} /> : null}
                      <Text style={s.statLabel} numberOfLines={1}>{item.label}</Text>
                    </View>
                    <Text
                      style={[
                        s.statValue,
                        item.mode === 'pos' && { color: C.mint },
                        item.mode === 'small' && { fontSize: 13 },
                      ]}
                      numberOfLines={1}
                      adjustsFontSizeToFit
                      minimumFontScale={0.7}
                    >
                      {item.value}
                    </Text>
                  </View>
                  {index < list.length - 1 ? <View style={s.statDivider} /> : null}
                </React.Fragment>
              ))}
            </View>
          )}

          {/* ── Quick actions ── */}
          <Text style={s.sectionTitle}>Quick actions</Text>
          <View style={s.grid4}>
            {quickActions.map(item => (
              <TouchableOpacity
                key={item.label}
                style={s.action}
                onPress={() => router.push(item.route as any)}
                activeOpacity={0.75}
              >
                <LinearGradient colors={item.colors} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={[s.actionIcon, { shadowColor: item.colors[1] }]}>
                  <MaterialCommunityIcons name={item.icon as any} size={19} color="#fff" />
                </LinearGradient>
                <Text style={s.actionLabel} numberOfLines={1}>{item.label}</Text>
              </TouchableOpacity>
            ))}
          </View>

          {/* ── Build your wealth: four static cards, two by two ── */}
          <Text style={s.sectionTitle}>Build your wealth</Text>
          <View style={s.wealthGrid}>
            {wealthTiles.map((b, i) => (
              <View key={b.key} style={{ width: wealthColWidth, alignItems: 'center' }}>
                <OptionTile
                  spec={b}
                  width={wealthTileWidth}
                  index={i}
                  active={animationsActive}
                  onPress={() => router.push(b.route as any)}
                />
              </View>
            ))}
          </View>

          {/* ── Vehicle running-car banner (Advance Pay design) ── */}
          {/* The running blue car always stays. Saved vehicles (car / bike cards) are shown inside My
              Vehicle; "Add vehicle" is here and inside My Vehicle too. */}
          <VehicleBanner
            vehicleCount={savedVehicles.length}
            onOpen={() => router.push('/my-vehicle')}
            onAdd={() => router.push({ pathname: '/my-vehicle', params: { add: '1' } } as any)}
          />

          {/* ── Banner slider ── */}
          <View style={[s.bannerSlider, bannerBleed ? { marginHorizontal: -bannerBleed } : null]}>
            <ScrollView
              ref={bannerScrollRef}
              horizontal
              snapToInterval={bannerWidth + bannerGap}
              snapToAlignment="start"
              disableIntervalMomentum
              showsHorizontalScrollIndicator={false}
              onScrollBeginDrag={onBannerDragStart}
              onScrollEndDrag={onBannerDragEnd}
              onMomentumScrollEnd={onBannerMomentumEnd}
              onScroll={Platform.OS === 'web' ? onBannerScrollWeb : undefined}
              scrollEventThrottle={32}
              decelerationRate="fast"
              contentContainerStyle={{ paddingVertical: 8 }}
            >
              {slides.map((b, i) => (
                <View key={b.key} style={{ marginRight: i < slides.length - 1 ? bannerGap : 0 }}>
                  <PromoBanner spec={b} width={bannerWidth} height={bannerHeight} index={i} active={animationsActive} onPress={() => openBanner(b)} />
                </View>
              ))}
            </ScrollView>
            <View style={s.bannerDots}>
              {banners.map((_, i) => (
                <View
                  key={i}
                  style={[
                    s.bannerDot,
                    bannerIndex === i && { backgroundColor: C.mint, width: 16, borderRadius: 100 },
                  ]}
                />
              ))}
            </View>
          </View>

          {/* ── Tax calculator ── */}
          <Text style={s.sectionTitle}>Tax calculator</Text>
          <View style={s.taxCard}>
            {/* photo + a small live calculator on top of it */}
            <View style={[s.taxPhotoWrap, { width: Math.min(sliderCardWidth, 620), height: Math.round(Math.min(sliderCardWidth, 620) / 1.83) }]}>
              <Image source={require('../assets/images/tax-check.jpg')} style={s.taxPhoto} resizeMode="cover" />
              <View style={[s.taxCalc, { width: Math.round(Math.min(Math.max(sliderCardWidth * 0.2, 64), 100)) }]}>
                <MiniCalculator size={Math.round(Math.min(Math.max(sliderCardWidth * 0.2, 64), 100))} />
              </View>
            </View>
            <View style={s.vehicleCaption}>
              <View style={s.captionDot} />
              <Text style={s.vehicleCaptionText}>Old vs new regime, sorted in seconds</Text>
            </View>
            <TouchableOpacity onPress={() => router.push('/tax-calculator')} activeOpacity={0.85} style={{ marginTop: 10 }}>
              <LinearGradient colors={MINT_GRADIENT} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.taxCta}>
                <Text style={s.taxCtaText}>Calculate your Tax</Text>
              </LinearGradient>
            </TouchableOpacity>
          </View>

          {/* ── Group health (conditional) ── */}
          {groupHealthEnabled ? (
            <>
              <Text style={s.sectionTitle}>Group Health Insurance</Text>
              <View style={s.emptyCard}>
                <View style={s.emptyIcon}>
                  <MaterialCommunityIcons name="hospital-building" size={22} color={C.teal700} />
                </View>
                <Text style={s.emptyTitle}>Manage family health cover</Text>
                <Text style={s.emptySub}>Add family members and open your health card from one full-screen view.</Text>
                <TouchableOpacity onPress={() => router.push('/group-health')} activeOpacity={0.9}>
                  <LinearGradient colors={MINT_GRADIENT} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.emptyCta}>
                    <Text style={s.emptyCtaText}>Open now</Text>
                  </LinearGradient>
                </TouchableOpacity>
              </View>
            </>
          ) : null}

          {/* ── My card ── */}
          <Text style={s.sectionTitle}>My card</Text>
          {cards.length === 0 ? (
            <View style={s.emptyCard}>
              <View style={s.emptyIcon}>
                <MaterialCommunityIcons name="credit-card-plus" size={22} color={C.teal700} />
              </View>
              <Text style={s.emptyTitle}>No saved cards</Text>
              <Text style={s.emptySub}>Add your first credit card to manage payments and due dates.</Text>
              <TouchableOpacity onPress={() => router.push('/credit-card')} activeOpacity={0.9}>
                <LinearGradient colors={MINT_GRADIENT} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.emptyCta}>
                  <Text style={s.emptyCtaText}>Add Card</Text>
                </LinearGradient>
              </TouchableOpacity>
            </View>
          ) : cards.length === 1 ? (
            renderCreditCard(cards[0], 0)
          ) : (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={{ paddingVertical: 4 }}
              snapToInterval={sliderCardWidth + SLIDER_CARD_MARGIN}
              decelerationRate="fast"
            >
              {cards.map((card, i) => renderCreditCard(card, i))}
            </ScrollView>
          )}


          {/* ── Vouchers ── */}
          {vouchers.length > 0 && (
            <View style={{ marginTop: 24 }}>
              <View style={s.sectionHeader}>
                <Text style={s.sectionTitle}>My Vouchers</Text>
                <TouchableOpacity onPress={() => router.push('/vouchers')}>
                  <Text style={s.viewAll}>View All →</Text>
                </TouchableOpacity>
              </View>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={{ paddingRight: 8, paddingVertical: 4 }}
                snapToInterval={sliderCardWidth + SLIDER_CARD_MARGIN}
                decelerationRate="fast"
              >
                {vouchers.map((v, i) => {
                  const days = getDaysLeft(v.expiry); const urgent = days <= 7;
                  return (
                    <TouchableOpacity
                      key={v.id}
                      style={[s.voucherCard, { width: sliderCardWidth, marginRight: i < vouchers.length - 1 ? SLIDER_CARD_MARGIN : 0 }]}
                      onPress={() => router.push({ pathname: '/voucher-detail', params: { id: v.id } })}
                      activeOpacity={0.85}
                    >
                      <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 14 }}>
                        <View style={[s.voucherIcon, { backgroundColor: urgent ? '#FBE3E1' : C.mintLight }]}>
                          <MaterialCommunityIcons name={getIconComponent(v.icon)} size={20} color={urgent ? '#B94A40' : C.teal700} />
                        </View>
                        <View style={{ flex: 1, marginLeft: 12 }}>
                          <Text style={s.voucherTitle}>{v.name}</Text>
                          <Text style={s.voucherSub}>{v.category}</Text>
                        </View>
                        <View style={{ alignItems: 'flex-end' }}>
                          <Text style={s.voucherAmt}>{'₹'}{v.balance.toLocaleString('en-IN')}</Text>
                          <View style={[s.badge, { backgroundColor: urgent ? '#FBE3E1' : C.mintLight }]}>
                            <Text style={[s.badgeText, { color: urgent ? '#B94A40' : C.teal700 }]}>{days}d left</Text>
                          </View>
                        </View>
                      </View>
                      <View style={s.voucherFooter}>
                        <Text style={s.voucherFooterText}>Total: {'₹'}{v.total.toLocaleString('en-IN')}</Text>
                        <Text style={s.voucherFooterText}>Exp: {v.expiry}</Text>
                      </View>
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>
            </View>
          )}

          {/* ── Supervisor approvals ── */}
          {supervisorExpenses.length > 0 && (
            <View style={{ marginTop: 24 }}>
              <View style={s.sectionHeader}>
                <Text style={s.sectionTitle}>Supervisor Approvals</Text>
                <Text style={s.viewAll}>{supervisorExpenses.length} pending</Text>
              </View>
              {supervisorExpenses.slice(0, 4).map((exp, i) => {
                const busy = processingSupervisorExpenseId === exp.id;
                return (
                <View key={exp.id || i} style={s.txCard}>
                  <View style={[s.txIcon, { backgroundColor: C.mintLight }]}>
                    <Ionicons name="person-outline" size={20} color={C.teal700} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={s.txName}>{exp.employee_name || exp.employee_id || 'Employee'}</Text>
                    <Text style={s.txDate}>{exp.category || 'Expense'} • {exp.claim_number || 'No claim'}</Text>
                    <Text style={s.txMeta}>{exp.description || 'No description provided'}</Text>
                    <Text style={s.txMeta}>{exp.details?.branch_location || 'No branch'} • {exp.details?.purpose || 'No purpose'}</Text>
                    {exp.expense_date ? <Text style={s.txMeta}>Expense date: {exp.expense_date}</Text> : null}
                    {Object.entries(exp.details || {})
                      .filter(([key, value]) => value && !['supervisor_id', 'supervisor_name', 'supervisor_status', 'supervisor_remarks', 'supervisor_reviewed_at', 'branch_location', 'purpose'].includes(key))
                      .slice(0, 4)
                      .map(([key, value]) => (
                        <Text key={key} style={s.txMeta}>{key.replace(/_/g, ' ')}: {String(value)}</Text>
                      ))}
                    <Text style={s.txMeta}>Receipt: {exp.receipt?.name || exp.receipt?.url || exp.receipt?.uri ? 'Attached' : 'Not attached'}</Text>
                    <Text style={s.txMeta}>Submitted {exp.submitted_at ? new Date(exp.submitted_at).toLocaleDateString('en-IN') : '—'}</Text>
                  </View>
                  <View style={{ alignItems: 'flex-end', gap: 6 }}>
                    <Text style={s.txAmt}>{'₹'}{(exp.amount || 0).toLocaleString('en-IN')}</Text>
                    <View style={{ flexDirection: 'row', gap: 6 }}>
                      <TouchableOpacity disabled={busy} style={[s.badge, { backgroundColor: busy ? '#E7EEEB' : C.mintLight }]} onPress={() => handleSupervisorExpense(exp, 'approved')}>
                        <Text style={[s.badgeText, { color: busy ? C.inkFaint : C.teal700 }]}>{busy ? '...' : 'APPROVE'}</Text>
                      </TouchableOpacity>
                      <TouchableOpacity disabled={busy} style={[s.badge, { backgroundColor: busy ? '#E7EEEB' : '#FBE3E1' }]} onPress={() => handleSupervisorExpense(exp, 'rejected')}>
                        <Text style={[s.badgeText, { color: busy ? C.inkFaint : '#B94A40' }]}>{busy ? '...' : 'REJECT'}</Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                </View>
                );
              })}
            </View>
          )}

          {/* ── Recent expenses ── */}
          {expenses.length > 0 && (
            <View style={{ marginTop: 24 }}>
              <View style={s.sectionHeader}>
                <Text style={s.sectionTitle}>Recent Expenses</Text>
                <TouchableOpacity onPress={() => router.push('/expense-history')}>
                  <Text style={s.viewAll}>View All →</Text>
                </TouchableOpacity>
              </View>
              {expenses.slice(0, 5).map((exp, i) => {
                const st = expenseStatusMap[exp.status] || expenseStatusMap.pending;
                return (
                  <TouchableOpacity key={exp.id || i} style={s.txCard}
                    onPress={() => router.push('/expense-history')} activeOpacity={0.75}>
                    <View style={[s.txIcon, { backgroundColor: st.bg }]}>
                      <Ionicons name={st.icon} size={20} color={st.color} />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={s.txName}>{exp.category ? exp.category.charAt(0).toUpperCase() + exp.category.slice(1) : 'Expense'}</Text>
                      <Text style={s.txDate}>{exp.submitted_at ? new Date(exp.submitted_at).toLocaleDateString('en-IN') : '—'}</Text>
                    </View>
                    <View style={{ alignItems: 'flex-end' }}>
                      <Text style={s.txAmt}>{'₹'}{(exp.amount || 0).toLocaleString('en-IN')}</Text>
                      <View style={[s.badge, { backgroundColor: st.bg }]}>
                        <Text style={[s.badgeText, { color: st.color }]}>{(exp.status || 'pending').toUpperCase()}</Text>
                      </View>
                    </View>
                  </TouchableOpacity>
                );
              })}
            </View>
          )}

          <LendingPartner />
          <View style={{ height: Math.max(insets.bottom + 20, 28) }} />
        </View>
      </Animated.ScrollView>
    </View>
  );
}

const s = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: C.bg },
  inlineLoadingCard: {
    marginHorizontal: IS_NARROW_HOME ? 14 : 20,
    marginTop: 12,
    backgroundColor: C.mintLight,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: C.line,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  inlineLoadingText: { color: C.teal700, fontSize: 12, fontWeight: '600' },

  /* Top bar */
  topBar: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingBottom: 14,
    backgroundColor: C.bg,
  },
  greeting: { fontSize: 12.5, color: C.inkDim, marginBottom: 3 },
  userName: { fontSize: 20, fontWeight: '700', color: C.ink },
  iconBtn: {
    width: 38, height: 38, borderRadius: 12,
    backgroundColor: C.card, borderWidth: 1, borderColor: C.line,
    alignItems: 'center', justifyContent: 'center',
  },
  avatar: { width: 38, height: 38, borderRadius: 12, justifyContent: 'center', alignItems: 'center' },
  avatarText: { fontSize: 13, fontWeight: '700', color: '#fff' },
  companyLogoAvatar: {
    width: IS_NARROW_HOME ? 48 : 60, height: 38, borderRadius: 12,
    backgroundColor: C.card, alignItems: 'center', justifyContent: 'center',
    paddingHorizontal: 6, paddingVertical: 4, borderWidth: 1, borderColor: C.line,
  },
  companyLogoAvatarImage: { width: '100%', height: '100%' },

  scroll: { flex: 1, backgroundColor: C.bg },
  scrollContent: { paddingBottom: IS_NARROW_HOME ? 18 : 8 },

  /* ── Hero ── */
  hero: {
    paddingTop: 24, paddingBottom: 40,
    borderTopLeftRadius: 28, borderTopRightRadius: 28,
    overflow: 'hidden', position: 'relative',
    shadowColor: C.teal900, shadowOffset: { width: 0, height: 12 }, shadowOpacity: 0.2, shadowRadius: 24, elevation: 6,
  },
  heroTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' },
  heroLabelRow: { flexDirection: 'row', alignItems: 'center' },
  heroLabel: { fontSize: 12.5, color: 'rgba(255,255,255,0.72)' },
  nextPill: { backgroundColor: 'rgba(255,255,255,0.9)', paddingHorizontal: 10, paddingVertical: 5, borderRadius: 100 },
  nextPillText: { fontSize: 11.5, fontWeight: '600', color: C.teal900 },
  heroAmountRow: { flexDirection: 'row', alignItems: 'baseline', marginTop: 14 },
  heroRupee: { fontSize: 24, color: 'rgba(255,255,255,0.75)', fontWeight: '600', marginRight: 4 },
  heroAmount: { fontSize: 42, fontWeight: '700', color: '#fff', letterSpacing: -0.8, lineHeight: 46 },
  heroOfTotal: { fontSize: 13.5, color: 'rgba(255,255,255,0.65)', marginTop: 6 },
  progressTrack: { height: 8, borderRadius: 100, backgroundColor: 'rgba(255,255,255,0.18)', marginTop: 18, overflow: 'hidden' },
  progressFill: { height: '100%', borderRadius: 100, backgroundColor: C.gold },
  progressCaption: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 9 },
  progressAvail: { fontSize: 12, color: C.gold, fontWeight: '600' },
  progressWithdrawn: { fontSize: 12, color: 'rgba(255,255,255,0.65)' },
  heroMascotWrap: { position: 'absolute', right: 22, bottom: 100 },
  heroCta: {
    marginTop: 20, borderRadius: 18, backgroundColor: '#fff',
    elevation: 4,
  },
  heroCtaInner: {
    flexDirection: 'row', alignItems: 'center', padding: 15,
    gap: 12, borderRadius: 18,
  },
  heroCtaTitle: { fontWeight: '700', fontSize: 15, color: C.ink },
  heroCtaSub: { fontSize: 11.5, color: C.inkFaint, marginTop: 2 },
  boltWrap: {
    width: 34, height: 34, borderRadius: 10, backgroundColor: C.goldLight,
    alignItems: 'center', justifyContent: 'center',
  },

  /* ── Content sheet (rides over hero curve) ── */
  contentSheet: {
    backgroundColor: C.bg,
    borderTopLeftRadius: 28, borderTopRightRadius: 28,
    marginTop: -18, paddingTop: 14, paddingBottom: 8,
  },

  /* ── Stats ── */
  stats: {
    flexDirection: 'row',
    backgroundColor: C.card, borderColor: C.line, borderWidth: 1,
    borderRadius: 18, paddingVertical: 14, marginTop: 4,
    shadowColor: C.teal900, shadowOffset: { width: 0, height: 1 }, shadowOpacity: 0.03, shadowRadius: 2,
  },
  stat: { flex: 1, alignItems: 'center', paddingHorizontal: 4 },
  statLabelRow: { flexDirection: 'row', alignItems: 'center', gap: 3, marginBottom: 6 },
  statLabel: { fontSize: 11, color: C.inkFaint },
  statValue: { fontSize: 14.5, fontWeight: '600', color: C.ink },
  statDivider: { width: 1, backgroundColor: C.line, marginVertical: 6 },

  /* ── Section titles ── */
  sectionTitle: { fontSize: 16, fontWeight: '700', color: C.ink, marginTop: 28, marginBottom: 14 },
  sectionHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  viewAll: { fontSize: 12, fontWeight: '600', color: C.teal700 },

  /* ── Grid of actions ── */
  grid4: { flexDirection: 'row', gap: 10 },
  action: { flex: 1, alignItems: 'center', gap: 9, paddingVertical: 6, minWidth: '18%' },
  actionIcon: {
    width: 42, height: 42, borderRadius: 13, alignItems: 'center', justifyContent: 'center',
    shadowOpacity: 0.28, shadowRadius: 6, shadowOffset: { width: 0, height: 3 }, elevation: 3,
  },
  actionLabel: { fontSize: 11.5, color: C.ink, fontWeight: '600', textAlign: 'center', lineHeight: 14 },

  /* ── Vehicle card ── */
  vehicleCard: { backgroundColor: 'transparent' },
  vehicleCaption: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 8, paddingHorizontal: 6 },
  captionDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: C.mint },
  vehicleCaptionText: { fontSize: 12, color: C.inkDim, flex: 1 },
  vehicleCtaRow: { flexDirection: 'row', justifyContent: 'flex-end', marginTop: 10, paddingHorizontal: 2 },
  vehicleCtaBtn: { paddingHorizontal: 16, paddingVertical: 9, borderRadius: 100 },
  vehicleCtaText: { color: '#fff', fontWeight: '700', fontSize: 12.5 },

  /* ── Banner slider ── */
  bannerSlider: { marginTop: 26 },
  bannerSlide: {
    borderRadius: 20, padding: 20, minHeight: 130,
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
  },
  bannerCopy: { flex: 1, paddingRight: 8 },
  bannerTitle: { color: '#fff', fontSize: 16, fontWeight: '700' },
  bannerSub: { color: 'rgba(255,255,255,0.85)', fontSize: 11.5, marginTop: 6 },
  bannerCta: { marginTop: 12, backgroundColor: '#fff', paddingHorizontal: 16, paddingVertical: 9, borderRadius: 100, alignSelf: 'flex-start' },
  bannerCtaText: { color: C.ink, fontWeight: '700', fontSize: 11.5 },
  bannerArt: { width: 80, height: 80, alignItems: 'center', justifyContent: 'center' },
  bannerEmoji: { fontSize: 44 },
  bannerDots: { flexDirection: 'row', justifyContent: 'center', gap: 6, marginTop: 10 },
  bannerDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: C.line },

  /* ── Tax card ── */
  taxCard: { backgroundColor: 'transparent' },
  taxPhotoWrap: { borderRadius: 20, overflow: 'hidden', backgroundColor: '#EDEBE4' },
  taxPhoto: { width: '100%', height: '100%' },
  taxCalc: {
    position: 'absolute', left: 14, bottom: 14,
    shadowColor: '#1F2A2E', shadowOpacity: 0.22, shadowRadius: 8, shadowOffset: { width: 0, height: 4 }, elevation: 4,
  },
  wealthGrid: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 10, rowGap: 14 },
  taxCta: { paddingVertical: 13, borderRadius: 14, alignItems: 'center' },
  taxCtaText: { color: '#fff', fontSize: 13.5, fontWeight: '700' },

  /* ── Chase card ── */

  /* ── Empty state cards ── */
  emptyCard: {
    backgroundColor: C.card, borderColor: C.line, borderWidth: 1,
    borderRadius: 18, paddingVertical: 30, paddingHorizontal: 24, alignItems: 'center',
  },
  emptyIcon: {
    width: 56, height: 56, borderRadius: 16, backgroundColor: C.mintLight,
    alignItems: 'center', justifyContent: 'center', marginBottom: 16,
  },
  emptyTitle: { fontSize: 15.5, fontWeight: '600', color: C.ink },
  emptySub: { fontSize: 12.5, color: C.inkFaint, marginTop: 6, textAlign: 'center', lineHeight: 18 },
  emptyCta: { marginTop: 18, paddingHorizontal: 26, paddingVertical: 12, borderRadius: 100 },
  emptyCtaText: { color: '#fff', fontSize: 13.5, fontWeight: '600' },

  /* ── Credit card box (preserved from previous design) ── */
  creditCardBox: { borderRadius: 22, marginTop: 8, paddingVertical: 20, paddingHorizontal: 22, borderWidth: 1, overflow: 'hidden' },
  creditCardSliderItem: { minHeight: 200 },
  creditCardBackgroundImage: { borderRadius: 22 },
  creditCardArtworkContent: { flex: 1, justifyContent: 'space-between' },
  creditCardHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  creditCardLabel: { fontSize: 13, fontWeight: '700', letterSpacing: 0.4 },
  creditCardBank: { fontSize: 11, fontWeight: '600', marginTop: 2, letterSpacing: 0.4 },
  creditCardNumber: { color: '#fff', fontSize: 18, letterSpacing: 3, marginTop: 22 },
  creditCardDetailsRow: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 10 },
  creditCardDetailTitle: { color: 'rgba(255,255,255,0.7)', fontSize: 9, letterSpacing: 0.6, textTransform: 'uppercase' },
  creditCardDetailText: { color: '#fff', fontSize: 12.5, fontWeight: '600', marginTop: 2 },
  creditCardButton: { alignSelf: 'flex-start', marginTop: 14, paddingHorizontal: 16, paddingVertical: 8, borderRadius: 100 },
  creditCardButtonText: { fontSize: 12, fontWeight: '700', letterSpacing: 0.3 },

  bankPatternLayer: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, borderRadius: 22, overflow: 'hidden' },
  bankWaveLine: { position: 'absolute', left: 0, right: 0, height: 8, borderTopWidth: 2, borderRadius: 100 },
  bankDiagonalLine: { position: 'absolute', top: -40, width: 6, height: 220, transform: [{ rotate: '20deg' }] },
  bankGridLine: { position: 'absolute', width: 28, height: 28, borderRightWidth: 1, borderBottomWidth: 1 },
  bankDot: { position: 'absolute', width: 10, height: 10, borderRadius: 5 },
  bankRing: { position: 'absolute', width: 60, height: 60, borderRadius: 30, borderWidth: 2 },

  /* ── Voucher card ── */
  voucherCard: { backgroundColor: C.card, borderColor: C.line, borderWidth: 1, borderRadius: 18, padding: 16 },
  voucherIcon: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  voucherTitle: { fontSize: 14, fontWeight: '600', color: C.ink },
  voucherSub: { fontSize: 11.5, color: C.inkFaint, marginTop: 2 },
  voucherAmt: { fontSize: 15, fontWeight: '700', color: C.ink },
  voucherFooter: { flexDirection: 'row', justifyContent: 'space-between', paddingTop: 12, borderTopWidth: 1, borderTopColor: C.line },
  voucherFooterText: { fontSize: 11.5, color: C.inkFaint },

  /* ── Tx card (supervisor/recent) ── */
  txCard: {
    flexDirection: 'row', alignItems: 'flex-start', gap: 12,
    backgroundColor: C.card, borderRadius: 14, borderWidth: 1, borderColor: C.line,
    padding: 12, marginTop: 10,
  },
  txIcon: { width: 36, height: 36, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  txName: { fontSize: 13, fontWeight: '600', color: C.ink },
  txDate: { fontSize: 11, color: C.inkFaint, marginTop: 2 },
  txMeta: { fontSize: 10.5, color: C.inkFaint, marginTop: 2 },
  txAmt: { fontSize: 13.5, fontWeight: '700', color: C.ink },
  badge: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: 100, marginTop: 4 },
  badgeText: { fontSize: 10, fontWeight: '700' },
});
