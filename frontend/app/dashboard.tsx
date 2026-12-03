import React, { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import {
  View, Text, StyleSheet, ScrollView, TouchableOpacity, Image, ImageBackground,
  Dimensions, RefreshControl, useWindowDimensions, Pressable,
  Alert, Platform, Animated, Easing, NativeScrollEvent, NativeSyntheticEvent,
} from 'react-native';
import { MaterialCommunityIcons, Ionicons } from '@expo/vector-icons';
import { Redirect, router, useFocusEffect } from 'expo-router';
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
import { SavedVehicle, VEHICLE_LIST_KEY, VEHICLE_STORAGE_KEY } from '../components/VehicleDetailsCard';
import type { HeroStep } from '../components/EarlySalaryHeroCard';
import { appConfirm } from '../lib/appDialog';
import { Reveal } from '../components/claude/motion';
import { TileIcon, Glyph, Tone } from '../components/claude/icons';
import ClaudeHeroCard from '../components/claude/ClaudeHeroCard';
import CardFace from '../components/claude/CardFace';
import { ClaudeHomeHeader, ExpenseManagementCard, FinancialIntelligence, IndiaFooter, LockerBento, PaymentsSimplified, PixelFanBanner, VehicleLockerCard } from '../components/claude/HomeSections';
import ClaudeCarousel, { BannerItem } from '../components/claude/ClaudeCarousel';
import { featureOn, useAppMode } from '../lib/appMode';
import { FONT } from '../lib/fonts';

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
// Dashboard theme: white, with emerald green where dark green used to be
const C = {
  bg: '#FFFFFF',
  card: '#FFFFFF',
  teal900: '#046A4D', // headings / strong accents (emerald, still readable on white)
  teal700: '#0A8F63', // buttons, icons, links (light emerald)
  mint: '#00B97B',    // light emerald
  mintLight: '#F1F7F4',
  gold: '#B38B45',
  goldLight: '#FAF1DF',
  ink: '#101C17',     // one black for all text
  inkDim: '#566A5F',  // one grey for secondary text
  inkFaint: '#8FA39A',
  line: '#E5ECE8',
  trouser: '#2B3A4A',
  shirt: '#BFE3F5',
  tie: '#1F3A5F',
  hair: '#3B2A20',
  skin: '#F2C29B',
  shoe: '#181C22',
};
const HERO_GRADIENT: [string, string] = ['#FFFFFF', '#D6EEE3']; // white to light emerald (the photo has a see-through background)
const MINT_GRADIENT: [string, string] = [C.mint, C.teal700];
const SLIDE_GRADIENTS: [string, string][] = [
  [C.teal900, C.mint],
  ['#B38B45', C.gold],
  [C.teal900, C.teal700],
  [C.teal700, '#00D68F'],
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

/** A single coin floating up in the hero header */

/** Small glossy calculator (keys light up one by one, like someone is typing) */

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

/** Employees use the Claude app at "/" (admins and employers are sent to their panels from there). */
export default function Dashboard() {
  return <Redirect href={'/' as any} />;
}

export function DashboardLegacy() {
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

  // Claude home: admin feature switches + admin-managed banners (server).
  const appMode = useAppMode();
  const [homeBanners, setHomeBanners] = useState<BannerItem[]>([]);
  useFocusEffect(
    useCallback(() => {
      let alive = true;
      axios.get(`${BACKEND_URL}/api/v2/banners`).then((r) => { if (alive) setHomeBanners(r.data?.banners || []); }).catch(() => {});
      return () => { alive = false; };
    }, [])
  );

  // V2: unread count for the new bell (read-only call to the existing notifications API).
  const [unreadCount, setUnreadCount] = useState(0);
  useFocusEffect(
    useCallback(() => {
      let alive = true;
      axios.get(`${BACKEND_URL}/api/notifications/unread-count`)
        .then((r) => { if (alive) setUnreadCount(Number(r.data?.unread_count || 0)); })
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


  /* ── Salary math (identical to previous behavior) ── */
  const pendingExpenses = expenses.filter(e => ['pending', 'pending_supervisor', 'pending_employer'].includes(e.status)).length;
  const expenseStatusMap: any = {
    approved: { bg: C.mintLight, color: C.teal700, icon: 'check-circle' },
    rejected: { bg: '#FBE9EB', color: '#B4232F', icon: 'close-circle' },
    pending:  { bg: C.goldLight, color: '#7F5F22', icon: 'clock-outline' },
    pending_supervisor:  { bg: C.goldLight, color: '#7F5F22', icon: 'person-outline' },
    pending_employer:  { bg: C.goldLight, color: '#7F5F22', icon: 'business-outline' },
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


  return (
    <View style={[s.safeArea, { backgroundColor: C.bg }]}>

      {/* ── Top Bar ── */}
      <View style={[s.topBar, { paddingTop: Math.max(insets.top, 20) + 8, paddingHorizontal: sidePad }]}>
        {/* Claude header: ringed avatar (opens Profile hub), greeting, company, appearance, bell */}
        <ClaudeHomeHeader
          name={user?.name}
          brand={(user as any)?.company_name || (user as any)?.employer_name || 'Advance Money'}
          logoUri={companyLogoUri || undefined}
          unread={unreadCount}
          showSettings={user?.role === 'admin' || user?.role === 'employer'}
          onSettings={() => router.push(user?.role === 'admin' ? '/admin-panel' : '/employer-panel')}
        />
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
            {/* Claude hero card (same steps and actions as before; only the look changed) */}
            <View style={{ paddingHorizontal: sidePad, paddingTop: 6, paddingBottom: 4 }}>
              <ClaudeHeroCard
                step={heroStep}
                availableText={heroStep === 'apply' && !salaryMissing ? moneyText(availableSalary) : undefined}
                statusText={heroStatusText}
                feeText={heroFeeText}
                nextSalaryLabel={nextSalaryLabel}
                onPress={onHeroPress}
                onInfo={() => showDashboardAlert('How it works', `1. Tap CHECK ELIGIBILITY. If your KYC (PAN, Aadhaar, selfie) is not done yet, you will do it first (renewed every ${heroKycDays} days).\n2. Check your eligibility (every ${heroRecheckDays} days).\n3. Apply and add your bank account.\n4. Get your early salary.`)}
              />
            </View>
          </Animated.View>
        )}

        <View style={[s.contentSheet, { paddingHorizontal: sidePad }]}>

          {/* ── Claude: Payments, simplified. (exact metallic icons; same Pay workflow) ── */}
          <PaymentsSimplified />

          {/* ── Claude: Locker bento (Insurance, Goals, Documents) ── */}
          <LockerBento employeeId={user?.employee_id} />

          {/* ── Claude: Vehicle Locker (the real My Vehicle feature: RC, insurance, PUC) ── */}
          {featureOn(appMode, 'vehicle_locker') ? <VehicleLockerCard /> : null}

          {/* ── The single scrolling banner, Claude style (new motion) ── */}
          {featureOn(appMode, 'home_banners') ? <ClaudeCarousel items={homeBanners} active={animationsActive} onOpen={(b) => router.push(b.route as any)} /> : null}

          {/* ── Claude: Financial Intelligence (EMI, SIP, Net worth, Tax) ── */}
          <FinancialIntelligence />

          {/* ── Claude: Expense Management ── */}
          <ExpenseManagementCard route="/my-requests" />

          {/* ── Claude: My cards, vouchers, approvals and recent claims (same data as before) ── */}
          {groupHealthEnabled ? (
            <Reveal>
              <TouchableOpacity onPress={() => router.push('/group-health')} activeOpacity={0.9} style={cs.row} accessibilityRole="button" accessibilityLabel="Group health insurance">
                <TileIcon glyph="shield" tone="pink" size={42} />
                <View style={{ flex: 1 }}><Text style={cs.rowT}>Group health insurance</Text><Text style={cs.rowS}>Add family members and open your health card</Text></View>
                <Text style={cs.link}>Open</Text>
              </TouchableOpacity>
            </Reveal>
          ) : null}

          <View style={cs.head}><Text style={cs.h3}>My cards</Text><TouchableOpacity onPress={() => router.push('/credit-card')}><Text style={cs.link}>{cards.length ? 'Manage' : 'Add'}</Text></TouchableOpacity></View>
          {cards.length === 0 ? (
            <TouchableOpacity onPress={() => router.push('/credit-card')} activeOpacity={0.9} style={cs.row} accessibilityRole="button">
              <TileIcon glyph="card" tone="purple" size={42} />
              <View style={{ flex: 1 }}><Text style={cs.rowT}>Add your credit card</Text><Text style={cs.rowS}>Track due dates and get reminders</Text></View>
            </TouchableOpacity>
          ) : (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 12, paddingVertical: 4 }} snapToInterval={Math.min(sliderCardWidth, 340) + 12} decelerationRate="fast">
              {cards.map((c: any) => (
                <TouchableOpacity key={c.id} onPress={() => router.push({ pathname: '/credit-card-detail', params: { id: c.id } } as any)} activeOpacity={0.92} style={{ width: Math.min(sliderCardWidth, 340) }}>
                  <CardFace card={c} compact />
                </TouchableOpacity>
              ))}
            </ScrollView>
          )}

          {vouchers.length > 0 ? (
            <>
              <View style={cs.head}><Text style={cs.h3}>Vouchers</Text><TouchableOpacity onPress={() => router.push('/vouchers')}><Text style={cs.link}>View all</Text></TouchableOpacity></View>
              {vouchers.slice(0, 3).map((v, i) => {
                const days = getDaysLeft(v.expiry);
                return (
                  <Reveal key={v.id} index={i}>
                    <TouchableOpacity onPress={() => router.push({ pathname: '/voucher-detail', params: { id: v.id } })} activeOpacity={0.9} style={cs.row}>
                      <TileIcon glyph="gift" tone={days <= 7 ? 'copper' : 'emerald'} size={40} />
                      <View style={{ flex: 1 }}><Text style={cs.rowT} numberOfLines={1}>{v.name}</Text><Text style={[cs.rowS, days <= 7 && { color: '#B45F06' }]}>{days < 0 ? 'Expired' : `${days} days left`}</Text></View>
                      <Text style={cs.amt}>{'₹'}{Number(v.balance || 0).toLocaleString('en-IN')}</Text>
                    </TouchableOpacity>
                  </Reveal>
                );
              })}
            </>
          ) : null}

          {supervisorExpenses.length > 0 ? (
            <>
              <View style={cs.head}><Text style={cs.h3}>Waiting for your approval</Text><TouchableOpacity onPress={() => router.push('/my-approvals' as any)}><Text style={cs.link}>{supervisorExpenses.length} · View all</Text></TouchableOpacity></View>
              {supervisorExpenses.slice(0, 3).map((exp, i) => {
                const busy = processingSupervisorExpenseId === exp.id;
                return (
                  <Reveal key={exp.id || i} index={i}>
                    <View style={[cs.row, { alignItems: 'flex-start' }]}>
                      <TileIcon glyph="user" tone="royal" size={40} />
                      <View style={{ flex: 1 }}>
                        <Text style={cs.rowT}>{exp.employee_name || exp.employee_id || 'Employee'}</Text>
                        <Text style={cs.rowS} numberOfLines={2}>{exp.category || 'Expense'}{exp.claim_number ? ` · ${exp.claim_number}` : ''}{exp.description ? ` · ${String(exp.description).split('\n')[0]}` : ''}</Text>
                        <View style={cs.btns}>
                          <TouchableOpacity disabled={busy} onPress={() => handleSupervisorExpense(exp, 'approved')} style={[cs.btn, { backgroundColor: '#E4F4EE' }]}><Text style={[cs.btnT, { color: '#046A4D' }]}>{busy ? '…' : 'Approve'}</Text></TouchableOpacity>
                          <TouchableOpacity disabled={busy} onPress={() => handleSupervisorExpense(exp, 'rejected')} style={[cs.btn, { backgroundColor: '#FBE9EB' }]}><Text style={[cs.btnT, { color: '#C62B3A' }]}>{busy ? '…' : 'Reject'}</Text></TouchableOpacity>
                          <TouchableOpacity onPress={() => router.push({ pathname: '/approval-detail', params: { kind: 'expense', id: String(exp.id) } } as any)} style={[cs.btn, { backgroundColor: '#F1F7F4' }]}><Text style={[cs.btnT, { color: '#566A5F' }]}>Details</Text></TouchableOpacity>
                        </View>
                      </View>
                      <Text style={cs.amt}>{'₹'}{(exp.amount || 0).toLocaleString('en-IN')}</Text>
                    </View>
                  </Reveal>
                );
              })}
            </>
          ) : null}

          {expenses.length > 0 ? (
            <>
              <View style={cs.head}><Text style={cs.h3}>Recent claims</Text><TouchableOpacity onPress={() => router.push('/expense-history')}><Text style={cs.link}>View all</Text></TouchableOpacity></View>
              {expenses.slice(0, 4).map((exp, i) => {
                const st = String(exp.status || 'pending');
                const tone = st === 'approved' ? ['#E4F4EE', '#0A7F55'] : st === 'rejected' ? ['#FBE9EB', '#C62B3A'] : ['#FAF1DF', '#B45F06'];
                return (
                  <Reveal key={exp.id || i} index={i}>
                    <TouchableOpacity onPress={() => router.push('/expense-history')} activeOpacity={0.9} style={cs.row}>
                      <TileIcon glyph="receipt" tone="sapphire" size={40} />
                      <View style={{ flex: 1 }}><Text style={cs.rowT}>{exp.category ? exp.category.charAt(0).toUpperCase() + exp.category.slice(1) : 'Expense'}</Text><Text style={cs.rowS}>{exp.submitted_at ? new Date(exp.submitted_at).toLocaleDateString('en-IN') : '—'}</Text></View>
                      <View style={{ alignItems: 'flex-end', gap: 4 }}>
                        <Text style={cs.amt}>{'₹'}{(exp.amount || 0).toLocaleString('en-IN')}</Text>
                        <Text style={[cs.pill, { backgroundColor: tone[0], color: tone[1] }]}>{st.startsWith('pending') ? 'Pending' : st.charAt(0).toUpperCase() + st.slice(1)}</Text>
                      </View>
                    </TouchableOpacity>
                  </Reveal>
                );
              })}
            </>
          ) : null}

          {/* ── Claude: HDFC Bank PIXEL card fan ── */}
          {featureOn(appMode, 'pixel') ? <PixelFanBanner /> : null}


          {/* ── Claude page footer ── */}
          <IndiaFooter />
          <View style={{ height: Math.max(insets.bottom + 20, 28) }} />
        </View>
      </Animated.ScrollView>
    </View>
  );
}

const cs = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 26, marginBottom: 10 },
  h3: { fontFamily: FONT.headBold, fontSize: 17, color: '#101C17' },
  link: { fontFamily: FONT.semibold, fontSize: 12.5, color: '#046A4D' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: '#FFFFFF', borderRadius: 18, padding: 14, marginBottom: 10, borderWidth: 1, borderColor: '#E5ECE8', marginTop: 4 },
  rowT: { fontFamily: FONT.head, fontSize: 14, color: '#101C17' },
  rowS: { fontFamily: FONT.regular, fontSize: 12, color: '#566A5F', marginTop: 2 },
  amt: { fontFamily: FONT.headBold, fontSize: 14.5, color: '#101C17' },
  pill: { fontFamily: FONT.semibold, fontSize: 10.5, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 99, overflow: 'hidden' },
  btns: { flexDirection: 'row', gap: 6, marginTop: 10, flexWrap: 'wrap' },
  btn: { paddingHorizontal: 12, height: 28, borderRadius: 99, justifyContent: 'center' },
  btnT: { fontFamily: FONT.semibold, fontSize: 11.5 },
});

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
  inlineLoadingText: { fontFamily: FONT.semibold, color: C.teal700, fontSize: 12, fontWeight: 'normal' },

  /* Top bar */
  topBar: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingBottom: 14,
    backgroundColor: C.bg,
  },
  greeting: { fontFamily: FONT.regular, fontSize: 12.5, color: C.inkDim, marginBottom: 3 },
  userName: { fontFamily: FONT.headBold, fontSize: 20, fontWeight: 'normal', color: C.ink },
  iconBtn: {
    width: 38, height: 38, borderRadius: 12,
    backgroundColor: C.card, borderWidth: 1, borderColor: C.line,
    alignItems: 'center', justifyContent: 'center',
  },
  avatar: { width: 38, height: 38, borderRadius: 12, justifyContent: 'center', alignItems: 'center' },
  avatarText: { fontFamily: FONT.bold, fontSize: 13, fontWeight: 'normal', color: '#fff' },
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
  heroLabel: { fontFamily: FONT.regular, fontSize: 12.5, color: 'rgba(255,255,255,0.72)' },
  nextPill: { backgroundColor: 'rgba(255,255,255,0.9)', paddingHorizontal: 10, paddingVertical: 5, borderRadius: 100 },
  nextPillText: { fontFamily: FONT.semibold, fontSize: 11.5, fontWeight: 'normal', color: C.teal900 },
  heroAmountRow: { flexDirection: 'row', alignItems: 'baseline', marginTop: 14 },
  heroRupee: { fontFamily: FONT.head, fontSize: 24, color: 'rgba(255,255,255,0.75)', fontWeight: 'normal', marginRight: 4 },
  heroAmount: { fontFamily: FONT.headBold, fontSize: 42, fontWeight: 'normal', color: '#fff', letterSpacing: -0.8, lineHeight: 46 },
  heroOfTotal: { fontFamily: FONT.regular, fontSize: 13.5, color: 'rgba(255,255,255,0.65)', marginTop: 6 },
  progressTrack: { height: 8, borderRadius: 100, backgroundColor: 'rgba(255,255,255,0.18)', marginTop: 18, overflow: 'hidden' },
  progressFill: { height: '100%', borderRadius: 100, backgroundColor: C.gold },
  progressCaption: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 9 },
  progressAvail: { fontFamily: FONT.semibold, fontSize: 12, color: C.gold, fontWeight: 'normal' },
  progressWithdrawn: { fontFamily: FONT.regular, fontSize: 12, color: 'rgba(255,255,255,0.65)' },
  heroMascotWrap: { position: 'absolute', right: 22, bottom: 100 },
  heroCta: {
    marginTop: 20, borderRadius: 18, backgroundColor: '#fff',
    elevation: 4,
  },
  heroCtaInner: {
    flexDirection: 'row', alignItems: 'center', padding: 15,
    gap: 12, borderRadius: 18,
  },
  heroCtaTitle: { fontFamily: FONT.bold, fontWeight: 'normal', fontSize: 15, color: C.ink },
  heroCtaSub: { fontFamily: FONT.regular, fontSize: 11.5, color: C.inkFaint, marginTop: 2 },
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
  statLabel: { fontFamily: FONT.regular, fontSize: 11, color: C.inkFaint },
  statValue: { fontFamily: FONT.semibold, fontSize: 14.5, fontWeight: 'normal', color: C.ink },
  statDivider: { width: 1, backgroundColor: C.line, marginVertical: 6 },

  /* ── Section titles ── */
  sectionTitle: { fontFamily: FONT.bold, fontSize: 16, fontWeight: 'normal', color: C.ink, marginTop: 28, marginBottom: 14 },
  sectionHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  viewAll: { fontFamily: FONT.semibold, fontSize: 12, fontWeight: 'normal', color: C.teal700 },

  /* ── Grid of actions ── */
  grid4: { flexDirection: 'row', gap: 10 },
  action: { flex: 1, alignItems: 'center', gap: 9, paddingVertical: 6, minWidth: '18%' },
  actionIcon: {
    width: 42, height: 42, borderRadius: 13, alignItems: 'center', justifyContent: 'center',
    shadowOpacity: 0.28, shadowRadius: 6, shadowOffset: { width: 0, height: 3 }, elevation: 3,
  },
  payTile: { width: 74, alignItems: 'center', gap: 4, paddingVertical: 4 },
  payLabel: { fontFamily: FONT.semibold, fontSize: 11, color: C.ink, fontWeight: 'normal', textAlign: 'center', lineHeight: 13 },
  pixelCard: { borderRadius: 22, padding: 18, overflow: 'hidden', flexDirection: 'row', alignItems: 'center', gap: 12 },
  pixelEyebrow: { fontFamily: FONT.extrabold, fontSize: 10.5, fontWeight: 'normal', letterSpacing: 1, color: '#E3C4FF' },
  pixelTitle: { fontFamily: FONT.headBold, fontSize: 19, fontWeight: 'normal', color: '#FFFFFF', marginTop: 4 },
  pixelSub: { fontFamily: FONT.regular, fontSize: 12, color: '#E4F4EE', marginTop: 4, lineHeight: 17 },
  pixelCta: { alignSelf: 'flex-start', marginTop: 12, backgroundColor: '#FFFFFF', borderRadius: 999, paddingHorizontal: 14, paddingVertical: 7 },
  pixelCtaText: { fontFamily: FONT.extrabold, fontSize: 12, fontWeight: 'normal', color: '#046A4D' },
  actionLabel: { fontFamily: FONT.semibold, fontSize: 11.5, color: C.ink, fontWeight: 'normal', textAlign: 'center', lineHeight: 14 },

  /* ── Vehicle card ── */
  vehicleCard: { backgroundColor: 'transparent' },
  vehicleCaption: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 8, paddingHorizontal: 6 },
  captionDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: C.mint },
  vehicleCaptionText: { fontFamily: FONT.regular, fontSize: 12, color: C.inkDim, flex: 1 },
  vehicleCtaRow: { flexDirection: 'row', justifyContent: 'flex-end', marginTop: 10, paddingHorizontal: 2 },
  vehicleCtaBtn: { paddingHorizontal: 16, paddingVertical: 9, borderRadius: 100 },
  vehicleCtaText: { fontFamily: FONT.bold, color: '#fff', fontWeight: 'normal', fontSize: 12.5 },

  /* ── Banner slider ── */
  bannerSlider: { marginTop: 26 },
  bannerSlide: {
    borderRadius: 20, padding: 20, minHeight: 130,
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
  },
  bannerCopy: { flex: 1, paddingRight: 8 },
  bannerTitle: { fontFamily: FONT.bold, color: '#fff', fontSize: 16, fontWeight: 'normal' },
  bannerSub: { fontFamily: FONT.regular, color: 'rgba(255,255,255,0.85)', fontSize: 11.5, marginTop: 6 },
  bannerCta: { marginTop: 12, backgroundColor: '#fff', paddingHorizontal: 16, paddingVertical: 9, borderRadius: 100, alignSelf: 'flex-start' },
  bannerCtaText: { fontFamily: FONT.bold, color: C.ink, fontWeight: 'normal', fontSize: 11.5 },
  bannerArt: { width: 80, height: 80, alignItems: 'center', justifyContent: 'center' },
  bannerEmoji: { fontFamily: FONT.regular, fontSize: 44 },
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
  taxCtaText: { fontFamily: FONT.bold, color: '#fff', fontSize: 13.5, fontWeight: 'normal' },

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
  emptyTitle: { fontFamily: FONT.semibold, fontSize: 15.5, fontWeight: 'normal', color: C.ink },
  emptySub: { fontFamily: FONT.regular, fontSize: 12.5, color: C.inkFaint, marginTop: 6, textAlign: 'center', lineHeight: 18 },
  emptyCta: { marginTop: 18, paddingHorizontal: 26, paddingVertical: 12, borderRadius: 100 },
  emptyCtaText: { fontFamily: FONT.semibold, color: '#fff', fontSize: 13.5, fontWeight: 'normal' },

  /* ── Credit card box (preserved from previous design) ── */
  creditCardBox: { borderRadius: 22, marginTop: 8, paddingVertical: 20, paddingHorizontal: 22, borderWidth: 1, overflow: 'hidden' },
  creditCardSliderItem: { minHeight: 200 },
  creditCardBackgroundImage: { borderRadius: 22 },
  creditCardArtworkContent: { flex: 1, justifyContent: 'space-between' },
  creditCardHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  creditCardLabel: { fontFamily: FONT.bold, fontSize: 13, fontWeight: 'normal', letterSpacing: 0.4 },
  creditCardBank: { fontFamily: FONT.semibold, fontSize: 11, fontWeight: 'normal', marginTop: 2, letterSpacing: 0.4 },
  creditCardNumber: { fontFamily: FONT.regular, color: '#fff', fontSize: 18, letterSpacing: 3, marginTop: 22 },
  creditCardDetailsRow: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 10 },
  creditCardDetailTitle: { fontFamily: FONT.regular, color: 'rgba(255,255,255,0.7)', fontSize: 9, letterSpacing: 0.6, textTransform: 'uppercase' },
  creditCardDetailText: { fontFamily: FONT.semibold, color: '#fff', fontSize: 12.5, fontWeight: 'normal', marginTop: 2 },
  creditCardButton: { alignSelf: 'flex-start', marginTop: 14, paddingHorizontal: 16, paddingVertical: 8, borderRadius: 100 },
  creditCardButtonText: { fontFamily: FONT.bold, fontSize: 12, fontWeight: 'normal', letterSpacing: 0.3 },

  bankPatternLayer: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, borderRadius: 22, overflow: 'hidden' },
  bankWaveLine: { position: 'absolute', left: 0, right: 0, height: 8, borderTopWidth: 2, borderRadius: 100 },
  bankDiagonalLine: { position: 'absolute', top: -40, width: 6, height: 220, transform: [{ rotate: '20deg' }] },
  bankGridLine: { position: 'absolute', width: 28, height: 28, borderRightWidth: 1, borderBottomWidth: 1 },
  bankDot: { position: 'absolute', width: 10, height: 10, borderRadius: 5 },
  bankRing: { position: 'absolute', width: 60, height: 60, borderRadius: 30, borderWidth: 2 },

  /* ── Voucher card ── */
  voucherCard: { backgroundColor: C.card, borderColor: C.line, borderWidth: 1, borderRadius: 18, padding: 16 },
  voucherIcon: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  voucherTitle: { fontFamily: FONT.semibold, fontSize: 14, fontWeight: 'normal', color: C.ink },
  voucherSub: { fontFamily: FONT.regular, fontSize: 11.5, color: C.inkFaint, marginTop: 2 },
  voucherAmt: { fontFamily: FONT.bold, fontSize: 15, fontWeight: 'normal', color: C.ink },
  voucherFooter: { flexDirection: 'row', justifyContent: 'space-between', paddingTop: 12, borderTopWidth: 1, borderTopColor: C.line },
  voucherFooterText: { fontFamily: FONT.regular, fontSize: 11.5, color: C.inkFaint },

  /* ── Tx card (supervisor/recent) ── */
  txCard: {
    flexDirection: 'row', alignItems: 'flex-start', gap: 12,
    backgroundColor: C.card, borderRadius: 14, borderWidth: 1, borderColor: C.line,
    padding: 12, marginTop: 10,
  },
  txIcon: { width: 36, height: 36, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  txName: { fontFamily: FONT.semibold, fontSize: 13, fontWeight: 'normal', color: C.ink },
  txDate: { fontFamily: FONT.regular, fontSize: 11, color: C.inkFaint, marginTop: 2 },
  txMeta: { fontFamily: FONT.regular, fontSize: 10.5, color: C.inkFaint, marginTop: 2 },
  txAmt: { fontFamily: FONT.bold, fontSize: 13.5, fontWeight: 'normal', color: C.ink },
  badge: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: 100, marginTop: 4 },
  badgeText: { fontFamily: FONT.bold, fontSize: 10, fontWeight: 'normal' },
});
