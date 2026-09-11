import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  View, Text, StyleSheet, ScrollView, TouchableOpacity, Image, ImageBackground,
  Dimensions, RefreshControl, useWindowDimensions,
  Alert, Platform,
} from 'react-native';
import { MaterialCommunityIcons, Ionicons } from '@expo/vector-icons';
import { router, useFocusEffect } from 'expo-router';
import axios from 'axios';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { BACKEND_URL } from "../constants";
import { useAppTheme } from '../theme';
import { getBankTheme, getDisplayBankName } from '../lib/bankThemes';
import { useLiveDataRefresh } from '../lib/liveRefresh';
import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { perfLog, perfNow } from '../lib/performance';
import { useAuth } from '../lib/session';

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
      return parsedDate.toLocaleDateString('en-IN', { day: 'numeric', month: 'long' });
    }
  }
  const nextDate = new Date();
  const salaryDay = 28;
  if (nextDate.getDate() > salaryDay) {
    nextDate.setMonth(nextDate.getMonth() + 1);
  }
  nextDate.setDate(salaryDay);
  return nextDate.toLocaleDateString('en-IN', { day: 'numeric', month: 'long' });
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

export default function Dashboard() {
  const { colors } = useAppTheme();
  const { user: sessionUser, updateUser } = useAuth();
  const insets = useSafeAreaInsets();
  const { width: windowWidth } = useWindowDimensions();
  const isNarrowHome = windowWidth < 390;
  const isTinyHome = windowWidth < 340;
  const footerReserve = Math.max(insets.bottom + 104, 116);
  const sliderCardWidth = windowWidth - (isNarrowHome ? HOME_NARROW_SIDE_PADDING : HOME_SIDE_PADDING) * 2;
  const [user, setUser] = useState<User | null>(null);
  const [vouchers, setVouchers] = useState<Voucher[]>([]);
  const [cards, setCards] = useState<CreditCard[]>([]);
  const [initializingUser, setInitializingUser] = useState(true);
  const [summaryLoading, setSummaryLoading] = useState(false);
  const [summaryLoaded, setSummaryLoaded] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [eligibility, setEligibility] = useState<EligibilityData | null>(null);
  const [expenses, setExpenses] = useState<any[]>([]);
  const [productAccess, setProductAccess] = useState({ reimbursement: true, early_salary: true, credit_card: true, group_health: true });
  const [supervisorExpenses, setSupervisorExpenses] = useState<any[]>([]);
  const [processingSupervisorExpenseId, setProcessingSupervisorExpenseId] = useState<string | null>(null);
  const [hideBalance, setHideBalance] = useState(false);
  const [groupHealthEnabled, setGroupHealthEnabled] = useState(false);
  const lastDashboardFetchRef = useRef(0);
  const dashboardRequestInFlightRef = useRef<Promise<void> | null>(null);
  const dashboardMountedAtRef = useRef(perfNow());
  const firstUsableLoggedRef = useRef(false);
  const hasDashboardDataRef = useRef(false);
  const cachedCardsRef = useRef<CreditCard[]>([]);
  const firstFocusHandledRef = useRef(false);
  const supervisorLoadedForRef = useRef<string | null>(null);

  useEffect(() => {
    perfLog('DASHBOARD_MOUNT', 0);
    perfLog('DASHBOARD_FIRST_RENDER', perfNow() - dashboardMountedAtRef.current);
  }, []);

  useEffect(() => { void loadUserAndData(); }, [sessionUser?.employee_id, sessionUser?.id]);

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
        const response = await axios.get(`${BACKEND_URL}/api/mobile/dashboard-summary`);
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

  const pendingExpenses = expenses.filter(e => ['pending', 'pending_supervisor', 'pending_employer'].includes(e.status)).length;
  const expenseStatusMap: any = {
    approved: { bg: '#dbeafe', color: '#2563eb', icon: 'check-circle' },
    rejected: { bg: '#fee2e2', color: '#dc2626', icon: 'close-circle' },
    pending:  { bg: '#dbeafe', color: '#2563eb', icon: 'clock-outline' },
    pending_supervisor:  { bg: '#dbeafe', color: '#2563eb', icon: 'person-outline' },
    pending_employer:  { bg: '#dbeafe', color: '#2563eb', icon: 'business-outline' },
  };
  const salaryMissing = eligibility?.salary_missing || Number(eligibility?.monthly_salary || 0) <= 0;
  const availableSalary = salaryMissing ? 0 : roundDownToHundred(Number(eligibility?.max_advance_amount || 0));
  const totalSalary = salaryMissing ? 0 : Number(eligibility?.monthly_salary || 0);
  const availablePercent = totalSalary > 0 ? Math.min(100, Math.round((availableSalary / totalSalary) * 100)) : 0;
  const withdrawnSalary = salaryMissing ? 0 : Number(eligibility?.total_amount_requested ?? Math.max(0, totalSalary - availableSalary));
  const nextSalaryLabel = getNextSalaryLabel(eligibility?.next_salary_date);
  const openEarlySalaryRequest = () => {
    if (salaryMissing) {
      showDashboardAlert('Salary not configured', eligibility?.reason || 'Please ask your employer or admin to update your monthly salary.');
      return;
    }
    router.push('/early-salary-request');
  };
  const companyLogoUri = user?.company_logo_base64
    ? `data:${user.company_logo_type || 'image/png'};base64,${user.company_logo_base64}`
    : '';
  const wholeMoneyText = (value: number) => Math.round(Number(value || 0)).toLocaleString('en-IN', { maximumFractionDigits: 0 });
  const moneyText = (value: number) => hideBalance ? '••••' : `₹${wholeMoneyText(value)}`;
  const heroMoneyText = (value: number) => hideBalance ? '••••' : wholeMoneyText(value);
  const salaryValueText = salaryMissing ? 'Not configured' : moneyText(totalSalary);

  return (
    <View style={[s.safeArea, { backgroundColor: colors.background }]}>

      {/* ── Top Bar ── */}
      <View style={[s.topBar, { paddingTop: Math.max(insets.top, 20) + 8, paddingHorizontal: isNarrowHome ? 14 : 20 }]}>
        <View style={{ flex: 1 }}>
          <Text style={s.greeting}>Welcome back</Text>
          <Text style={s.userName}>{user?.name || 'Employee'}</Text>
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          {(user?.role === 'admin' || user?.role === 'employer') && (
            <TouchableOpacity style={s.panelBtn}
              onPress={() => router.push(user?.role === 'admin' ? '/admin-panel' : '/employer-panel')}>
              <Ionicons name="settings-outline" size={18} color="#fff" />
            </TouchableOpacity>
          )}
          {companyLogoUri ? (
            <View style={s.companyLogoAvatar}>
              <Image source={{ uri: companyLogoUri }} style={s.companyLogoAvatarImage} resizeMode="contain" />
            </View>
          ) : (
            <View style={[s.avatar, { backgroundColor: colors.primary }]}>
              <Text style={s.avatarText}>{getInitials(user?.name || 'U')}</Text>
            </View>
          )}
        </View>
      </View>

      {/* ── Scrollable Body ── */}
      <ScrollView
        style={s.scroll}
        contentContainerStyle={[s.scrollContent, { paddingBottom: footerReserve }]}
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor="#2563eb" />}
      >
        {(initializingUser || summaryLoading) && !summaryLoaded ? (
          <View style={s.inlineLoadingCard}>
            <Text style={s.inlineLoadingText}>Loading dashboard...</Text>
          </View>
        ) : null}

        {/* Early Salary Card */}
        {productAccess.early_salary !== false && (
        <>
        <View style={[s.salaryHeroCard, { marginHorizontal: isNarrowHome ? 12 : 20 }]}>
          <LinearGradient colors={['#2f80ed', '#1166e8', '#0756c9']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={[s.salaryHeroGradient, { minHeight: isTinyHome ? 206 : isNarrowHome ? 196 : 198, paddingHorizontal: isNarrowHome ? 12 : 18 }]}>
            <View style={s.salaryGlow} />
            <MaterialCommunityIcons name="currency-inr" size={82} color="rgba(255,255,255,0.07)" style={s.salaryWatermark} />

            <View style={s.salaryHeroRow}>
              <View style={s.salaryCopy}>
                <View style={s.salaryTitleRow}>
                  <Text style={s.salaryTitle}>Available Early Salary</Text>
                  <Ionicons name="information-circle-outline" size={18} color="rgba(255,255,255,0.86)" />
                </View>
                <Text style={[s.salaryHeroAmount, { fontSize: isTinyHome ? 26 : isNarrowHome ? 28 : 34, lineHeight: isTinyHome ? 31 : isNarrowHome ? 33 : 39 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.58}>{salaryMissing ? 'Not configured' : heroMoneyText(availableSalary)}</Text>
                <Text style={s.salaryLimit} numberOfLines={1}>{salaryMissing ? (eligibility?.reason || 'Ask HR to update salary') : `out of ${moneyText(totalSalary)}`}</Text>

                <View style={s.salaryProgressTrack}>
                  <View style={[s.salaryProgressFill, { width: `${availablePercent}%` }]} />
                </View>
                <Text style={s.salaryAvailableText}>
                  <Text style={s.salaryAvailablePercent}>{availablePercent}% </Text>
                  {salaryMissing ? 'Ready after salary update' : 'Available'}
                </Text>
              </View>

              <Image source={earlySalaryWallet} style={[s.salaryWalletImage, { width: isTinyHome ? 54 : isNarrowHome ? 64 : 112, height: isTinyHome ? 54 : isNarrowHome ? 62 : 102, marginRight: 0 }]} />
            </View>

            <View style={s.salaryInstantRow}>
              <MaterialCommunityIcons name="lightning-bolt" size={20} color="#fff" />
              <Text style={s.salaryInstantText} numberOfLines={1}>Instant transfer within 5 minutes</Text>
            </View>

            <View style={[s.salaryFooterRow, isTinyHome && { flexWrap: 'wrap' }]}>
              <TouchableOpacity style={[s.salaryHeroButton, salaryMissing && s.salaryHeroButtonDisabled]} onPress={openEarlySalaryRequest} activeOpacity={0.86} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
                <MaterialCommunityIcons name="lightning-bolt" size={22} color="#0756c9" />
                <Text style={s.salaryHeroButtonText} numberOfLines={1}>{salaryMissing ? 'Update Salary' : 'Get Money Now'}</Text>
              </TouchableOpacity>
              <View style={s.salaryFeeBlock}>
                <Text style={s.salaryFeeTitle} numberOfLines={1}>Fee: ₹499 - ₹999</Text>
                <Text style={s.salaryFeeSub} numberOfLines={1}>Transparent • No Hidden Charges</Text>
              </View>
            </View>
          </LinearGradient>
        </View>

        <View style={s.salaryStatsCard}>
          {[
            { label: 'Salary', value: salaryValueText, icon: 'wallet-outline', tone: s.salaryStatBlue },
            { label: 'Withdrawn', value: moneyText(withdrawnSalary), icon: 'arrow-down-bold', tone: s.salaryStatGreen },
            { label: 'Remaining', value: moneyText(availableSalary), icon: 'chart-pie', tone: s.salaryStatOrange, valueStyle: s.salaryStatValueGreen },
            { label: 'Next Salary', value: nextSalaryLabel, icon: 'calendar-month-outline', tone: s.salaryStatPurple },
          ].map((item, index, list) => (
            <React.Fragment key={item.label}>
              <View style={s.salaryStatItem}>
                <View style={[s.salaryStatIcon, item.tone]}>
                  <MaterialCommunityIcons name={item.icon as any} size={IS_NARROW_HOME ? 18 : 21} color={item.label === 'Remaining' ? '#f59e0b' : item.label === 'Withdrawn' ? '#16a34a' : item.label === 'Next Salary' ? '#7c3aed' : '#2563eb'} />
                </View>
                <Text style={s.salaryStatLabel} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>{item.label}</Text>
                <Text style={[s.salaryStatValue, item.valueStyle]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.68}>{item.value}</Text>
              </View>
              {index < list.length - 1 ? <View style={s.salaryStatDivider} /> : null}
            </React.Fragment>
          ))}
        </View>
        </>
        )}
        {/* Quick Actions */}
        <View style={s.section}>
          <Text style={s.sectionTitle}>Quick Actions</Text>
          <View style={s.actionsGrid}>
            {[
              ...(productAccess.reimbursement !== false ? [{ icon: 'upload', label: 'Submit', route: '/submit-expense' }] : []),
              { icon: 'wallet', label: 'Wallet', route: '/wallet' },
              ...(productAccess.credit_card !== false ? [{ icon: 'credit-card-outline', label: 'Credit Card', route: '/credit-card' }] : []),
              { icon: 'receipt-text', label: 'Bill Pay', route: '/pay' },
            ].map(item => (
              <TouchableOpacity key={item.label} style={s.actionCard}
                onPress={() => router.push(item.route as any)} activeOpacity={0.75}>
                <LinearGradient colors={colors.gradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.actionIcon}> 
                  <MaterialCommunityIcons name={item.icon as any} size={24} color="#fff" />
                </LinearGradient>
                <Text style={s.actionLabel}>{item.label}</Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>

        {/* Categories */}
        {productAccess.credit_card !== false && (
        <View style={s.section}>
          <Text style={s.sectionTitle}>Utility</Text>
          <View style={s.categoryGrid}>
            <TouchableOpacity style={s.utilityTile}
              onPress={() => router.push('/goal-tracker')} activeOpacity={0.8}>
              <LinearGradient colors={colors.gradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.categoryIcon}>
                <MaterialCommunityIcons name="bullseye-arrow" size={20} color="#fff" />
              </LinearGradient>
              <Text style={s.categoryTitle} numberOfLines={2}>Goal Tracker</Text>
              <Text style={s.categorySub} numberOfLines={2}>Track savings goals</Text>
            </TouchableOpacity>

            <TouchableOpacity style={s.utilityTile}
              onPress={() => router.push('/networth-calculator')} activeOpacity={0.8}>
              <LinearGradient colors={colors.gradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.categoryIcon}>
                <MaterialCommunityIcons name="scale-balance" size={20} color="#fff" />
              </LinearGradient>
              <Text style={s.categoryTitle} numberOfLines={2}>Net Worth</Text>
              <Text style={s.categorySub} numberOfLines={2}>Assets minus liabilities</Text>
            </TouchableOpacity>

            <TouchableOpacity style={s.utilityTile}
              onPress={() => router.push('/my-insurance')} activeOpacity={0.8}>
              <LinearGradient colors={colors.gradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.categoryIcon}>
                <MaterialCommunityIcons name="shield-check" size={20} color="#fff" />
              </LinearGradient>
              <Text style={s.categoryTitle} numberOfLines={2}>My Insurance</Text>
              <Text style={s.categorySub} numberOfLines={2}>View policy cards</Text>
            </TouchableOpacity>

            <TouchableOpacity style={s.utilityTile}
              onPress={() => router.push('/document-locker')} activeOpacity={0.8}>
              <LinearGradient colors={colors.gradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.categoryIcon}>
                <MaterialCommunityIcons name="folder-lock" size={20} color="#fff" />
              </LinearGradient>
              <Text style={s.categoryTitle} numberOfLines={2}>Locker</Text>
              <Text style={s.categorySub} numberOfLines={2}>Save documents</Text>
            </TouchableOpacity>
          </View>
        </View>
        )}

        {groupHealthEnabled ? (
          <View style={s.section}>
            <Text style={s.sectionTitle}>Group Health Insurance</Text>
            <View style={s.taxCard}>
              <View style={s.taxCardHeader}>
                <LinearGradient colors={colors.gradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.taxIcon}>
                  <MaterialCommunityIcons name="hospital-building" size={20} color="#fff" />
                </LinearGradient>
                <View style={{ flex: 1, marginLeft: 12 }}>
                  <Text style={s.taxCardTitle}>Manage family health cover</Text>
                  <Text style={s.taxCardText}>Add family members and open your health card from one full-screen view.</Text>
                </View>
              </View>
              <TouchableOpacity style={s.taxCardButton} onPress={() => router.push('/group-health')} activeOpacity={0.85}>
                <Text style={s.taxCardButtonText}>Open now</Text>
              </TouchableOpacity>
            </View>
          </View>
        ) : null}

        <View style={s.section}>
          <Text style={s.sectionTitle}>My Card</Text>
          {cards.length === 0 ? (
            <View style={[s.emptyCard, { marginTop: 10 }]}> 
              <MaterialCommunityIcons name="credit-card-plus" size={40} color="#94a3b8" />
              <Text style={s.emptyTitle}>No saved cards</Text>
              <Text style={s.emptyDesc}>Add your first credit card to manage payments and due dates.</Text>
              <TouchableOpacity style={s.creditCardButton} onPress={() => router.push('/credit-card')} activeOpacity={0.8}>
                <Text style={s.creditCardButtonText}>Add Card</Text>
              </TouchableOpacity>
            </View>
          ) : cards.length === 1 ? (
            renderCreditCard(cards[0], 0)
          ) : (
            <ScrollView horizontal showsHorizontalScrollIndicator={false}
              contentContainerStyle={{ paddingVertical: 4 }}
              snapToInterval={sliderCardWidth + SLIDER_CARD_MARGIN}
              decelerationRate="fast">
              {cards.map((card, i) => renderCreditCard(card, i))}
            </ScrollView>
          )}
        </View>

        <View style={s.section}>
          <Text style={s.sectionTitle}>Tax Calculator</Text>
          <View style={s.taxCard}>
            <View style={s.taxCardHeader}>
              <LinearGradient colors={colors.gradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.taxIcon}>
                <MaterialCommunityIcons name="calculator-variant" size={20} color="#fff" />
              </LinearGradient>
              <View style={{ flex: 1, marginLeft: 12 }}>
                <Text style={s.taxCardTitle}>Estimate your tax</Text>
                <Text style={s.taxCardText}>Compare old and new regimes, then download the detailed report.</Text>
              </View>
            </View>
            <TouchableOpacity style={s.taxCardButton} onPress={() => router.push('/tax-calculator')} activeOpacity={0.85}>
              <Text style={s.taxCardButtonText}>Calculate now</Text>
            </TouchableOpacity>
          </View>
        </View>

        {/* Vouchers */}
        {vouchers.length > 0 && (
          <View style={s.sliderSection}>
            <View style={s.sectionHeader}>
              <Text style={s.sectionTitle}>My Vouchers</Text>
              <TouchableOpacity onPress={() => router.push('/vouchers')}>
                <Text style={s.viewAll}>View All →</Text>
              </TouchableOpacity>
            </View>

            <ScrollView horizontal showsHorizontalScrollIndicator={false}
              contentContainerStyle={{ paddingLeft: 20, paddingRight: 8, paddingVertical: 4 }}
              snapToInterval={sliderCardWidth + SLIDER_CARD_MARGIN} decelerationRate="fast">
              {vouchers.map((v, i) => {
                const days = getDaysLeft(v.expiry); const urgent = days <= 7;
                return (
                  <TouchableOpacity key={v.id}
                    style={[s.sliderCard, { width: sliderCardWidth, marginRight: i < vouchers.length - 1 ? SLIDER_CARD_MARGIN : 20 }]}
                    onPress={() => router.push({ pathname: '/voucher-detail', params: { id: v.id } })} activeOpacity={0.85}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 14 }}>
                      <View style={[s.sliderIcon, { backgroundColor: urgent ? '#fee2e2' : '#dbeafe' }]}>
                        <MaterialCommunityIcons name={getIconComponent(v.icon)} size={22} color={urgent ? '#dc2626' : '#2563eb'} />
                      </View>
                      <View style={{ flex: 1, marginLeft: 12 }}>
                        <Text style={s.sliderTitle}>{v.name}</Text>
                        <Text style={s.sliderSub}>{v.category}</Text>
                      </View>
                      <View style={{ alignItems: 'flex-end' }}>
                        <Text style={s.sliderAmt}>{'₹'}{v.balance.toLocaleString('en-IN')}</Text>
                        <View style={[s.badge, { backgroundColor: urgent ? '#fee2e2' : '#dbeafe' }]}>
                          <Text style={[s.badgeText, { color: urgent ? '#dc2626' : '#2563eb' }]}>{days}d left</Text>
                        </View>
                      </View>
                    </View>
                    <View style={s.sliderFooter}>
                      <Text style={s.sliderFooterText}>Total: {'₹'}{v.total.toLocaleString('en-IN')}</Text>
                      <Text style={s.sliderFooterText}>Exp: {v.expiry}</Text>
                    </View>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          </View>
        )}

        {/* Supervisor Approvals */}
        {supervisorExpenses.length > 0 && (
          <View style={s.section}>
            <View style={s.sectionHeader}>
              <Text style={s.sectionTitle}>Supervisor Approvals</Text>
              <Text style={s.viewAll}>{supervisorExpenses.length} pending</Text>
            </View>
            {supervisorExpenses.slice(0, 4).map((exp, i) => {
              const busy = processingSupervisorExpenseId === exp.id;
              return (
              <View key={exp.id || i} style={s.txCard}>
                <View style={[s.txIcon, { backgroundColor: '#dbeafe' }]}>
                  <Ionicons name="person-outline" size={20} color="#2563eb" />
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
                    <TouchableOpacity disabled={busy} style={[s.badge, { backgroundColor: busy ? '#e2e8f0' : '#dbeafe' }]} onPress={() => handleSupervisorExpense(exp, 'approved')}>
                      <Text style={[s.badgeText, { color: busy ? '#64748b' : '#2563eb' }]}>{busy ? '...' : 'APPROVE'}</Text>
                    </TouchableOpacity>
                    <TouchableOpacity disabled={busy} style={[s.badge, { backgroundColor: busy ? '#e2e8f0' : '#fee2e2' }]} onPress={() => handleSupervisorExpense(exp, 'rejected')}>
                      <Text style={[s.badgeText, { color: busy ? '#64748b' : '#dc2626' }]}>{busy ? '...' : 'REJECT'}</Text>
                    </TouchableOpacity>
                  </View>
                </View>
              </View>
              );
            })}
          </View>
        )}

        {/* Recent Expenses */}
        {expenses.length > 0 && (
          <View style={s.section}>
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

        <View style={{ height: Math.max(insets.bottom + 20, 28) }} />
      </ScrollView>

    </View>
  );
}

const s = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: '#f5f8ff' },
  loader:   { flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: '#f5f8ff' },
  inlineLoadingCard: {
    marginHorizontal: IS_NARROW_HOME ? 14 : 20,
    marginTop: 12,
    backgroundColor: '#eff6ff',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#dbeafe',
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  inlineLoadingText: { color: '#2563eb', fontSize: 12, fontWeight: '400' },

  /* Top bar */
  topBar: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: IS_NARROW_HOME ? 16 : 20,
    paddingTop: IS_NARROW_HOME ? 16 : 12,
    paddingBottom: IS_NARROW_HOME ? 12 : 16,
    backgroundColor: '#fff', borderBottomWidth: 1, borderBottomColor: '#dbeafe',
  },
  greeting: { fontSize: 13, color: '#64748b', marginBottom: 2 },
  userName: { fontSize: 20, fontWeight: '400', color: '#0f172a' },
  avatar: { width: 44, height: 44, borderRadius: 22, backgroundColor: '#2563eb', justifyContent: 'center', alignItems: 'center' },
  avatarText: { fontSize: 16, fontWeight: '400', color: '#fff' },
  companyLogoAvatar: { width: IS_NARROW_HOME ? 48 : 74, height: IS_NARROW_HOME ? 40 : 44, borderRadius: 12, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 8, paddingVertical: 6 },
  companyLogoAvatarImage: { width: '100%', height: '100%' },
  panelBtn: { width: 38, height: 38, borderRadius: 12, backgroundColor: '#1d4ed8', justifyContent: 'center', alignItems: 'center' },

  /* Scrollable body */
  scroll: { flex: 1, backgroundColor: '#f5f8ff' },
  scrollContent: { paddingBottom: IS_NARROW_HOME ? 18 : 8 },

  /* Early Salary Card */
  salaryHeroCard: {
    marginHorizontal: IS_NARROW_HOME ? 14 : 20,
    marginTop: 14,
    borderRadius: 18,
    position: 'relative',
    shadowColor: '#0756c9',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.2,
    shadowRadius: 16,
    elevation: 7,
  },
  salaryHeroGradient: {
    minHeight: IS_NARROW_HOME ? 188 : 198,
    borderRadius: 18,
    paddingHorizontal: IS_NARROW_HOME ? 12 : 18,
    paddingTop: IS_NARROW_HOME ? 14 : 18,
    paddingBottom: IS_NARROW_HOME ? 14 : 16,
    overflow: 'hidden',
    position: 'relative',
  },
  salaryGlow: {
    position: 'absolute',
    width: 140,
    height: 140,
    borderRadius: 70,
    right: 46,
    top: 42,
    backgroundColor: 'rgba(255,255,255,0.07)',
  },
  salaryWatermark: {
    position: 'absolute',
    right: IS_NARROW_HOME ? 74 : 114,
    top: IS_NARROW_HOME ? 64 : 58,
    opacity: IS_NARROW_HOME ? 0 : 1,
  },
  salaryHeroRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: IS_NARROW_HOME ? 4 : 8,
    marginBottom: IS_NARROW_HOME ? 8 : 10,
  },
  salaryCopy: { flex: 1, minWidth: 0, paddingRight: IS_NARROW_HOME ? 0 : 2 },
  salaryTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 8 },
  salaryTitle: { color: '#eaf3ff', fontSize: IS_NARROW_HOME ? 12 : 13, fontWeight: '400', flexShrink: 1 },
  salaryHeroAmount: { color: '#fff', fontSize: IS_NARROW_HOME ? 28 : 34, lineHeight: IS_NARROW_HOME ? 33 : 39, fontWeight: '400', marginBottom: 0 },
  salaryLimit: { color: '#eaf3ff', fontSize: 13, fontWeight: '400', marginBottom: 10 },
  salaryProgressTrack: {
    height: 8,
    borderRadius: 999,
    backgroundColor: 'rgba(255,255,255,0.45)',
    overflow: 'hidden',
    marginBottom: 7,
  },
  salaryProgressFill: { height: '100%', borderRadius: 999, backgroundColor: '#23e66f' },
  salaryAvailableText: { color: '#fff', fontSize: 13, fontWeight: '400' },
  salaryAvailablePercent: { color: '#23e66f' },
  salaryWalletImage: { width: IS_NARROW_HOME ? 68 : 126, height: IS_NARROW_HOME ? 66 : 112, marginTop: IS_NARROW_HOME ? 14 : 8, marginRight: IS_NARROW_HOME ? -4 : -6, resizeMode: 'contain' },
  salaryInstantRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: IS_NARROW_HOME ? 10 : 12 },
  salaryInstantText: { color: '#fff', fontSize: IS_NARROW_HOME ? 12 : 13, fontWeight: '400', flexShrink: 1 },
  salaryFooterRow: { flexDirection: 'row', alignItems: 'center', gap: IS_NARROW_HOME ? 6 : 10 },
  salaryHeroButton: {
    flex: 1.1,
    minWidth: 0,
    minHeight: 44,
    borderRadius: 12,
    backgroundColor: '#fff',
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 6,
  },
  salaryHeroButtonDisabled: {
    opacity: 0.72,
  },
  salaryHeroButtonText: { color: '#0756c9', fontSize: IS_NARROW_HOME ? 12 : 15, fontWeight: '400', flexShrink: 1 },
  salaryFeeBlock: { flex: 0.9, minWidth: 0 },
  salaryFeeTitle: { color: '#fff', fontSize: IS_NARROW_HOME ? 10 : 12, fontWeight: '400', marginBottom: 3 },
  salaryFeeSub: { color: '#eaf3ff', fontSize: IS_NARROW_HOME ? 9 : 10, fontWeight: '400', lineHeight: 14 },
  salaryStatsCard: {
    marginHorizontal: IS_NARROW_HOME ? 14 : 20,
    marginTop: 12,
    backgroundColor: '#fff',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    paddingHorizontal: IS_NARROW_HOME ? 6 : 8,
    paddingVertical: IS_NARROW_HOME ? 10 : 12,
    flexDirection: 'row',
    alignItems: 'center',
  },
  salaryStatItem: { flex: 1, minWidth: 0, alignItems: 'center', justifyContent: 'center' },
  salaryStatIcon: {
    width: IS_NARROW_HOME ? 31 : 36,
    height: IS_NARROW_HOME ? 31 : 36,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 6,
  },
  salaryStatBlue: { backgroundColor: '#eaf2ff' },
  salaryStatGreen: { backgroundColor: '#dcfce7' },
  salaryStatOrange: { backgroundColor: '#fff7ed' },
  salaryStatPurple: { backgroundColor: '#f3e8ff' },
  salaryStatLabel: {
    color: '#64748b',
    fontSize: IS_NARROW_HOME ? 9 : 10,
    fontWeight: '400',
    textAlign: 'center',
    marginBottom: 3,
  },
  salaryStatValue: {
    color: '#0f172a',
    fontSize: IS_NARROW_HOME ? 12 : 14,
    lineHeight: IS_NARROW_HOME ? 16 : 18,
    fontWeight: '400',
    textAlign: 'center',
  },
  salaryStatValueGreen: { color: '#16a34a' },
  salaryStatDivider: {
    width: 1,
    height: IS_NARROW_HOME ? 50 : 58,
    backgroundColor: '#e5e7eb',
    marginHorizontal: IS_NARROW_HOME ? 3 : 6,
  },
  /* Sections */
  section: { paddingHorizontal: IS_NARROW_HOME ? 14 : 20, marginTop: 24 },
  sliderSection: { marginTop: 24 },
  sectionHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 20, marginBottom: 16 },
  sectionTitle:  { fontSize: 18, fontWeight: '400', color: '#0f172a' },
  viewAll:       { fontSize: 13, color: '#64748b', fontWeight: '400' },

  /* Quick Actions */
  actionsGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12, marginTop: 0 },
  actionCard:  { flex: 1, minWidth: 56, alignItems: 'center', gap: 8 },
  actionIcon:  { width: 52, height: 52, borderRadius: 14, justifyContent: 'center', alignItems: 'center' },
  actionLabel: { fontSize: 12, color: '#475569', fontWeight: '400' },

  /* Categories */
  categoryGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 12 },
  categoryCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#fff',
    padding: 16,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#dbeafe',
    marginTop: 12,
  },
  creditCardBox: {
    borderRadius: 16,
    padding: 14,
    backgroundColor: '#1e293b',
    marginTop: 12,
    borderWidth: 1,
    overflow: 'hidden',
    minHeight: 198,
  },
  creditCardArtworkContent: {
    flex: 1,
    justifyContent: 'flex-end',
    minHeight: 168,
    paddingTop: 62,
  },
  creditCardBackgroundImage: {
    borderRadius: 16,
  },
  bankPatternLayer: {
    ...StyleSheet.absoluteFillObject,
    overflow: 'hidden',
  },
  bankWaveLine: {
    position: 'absolute',
    width: 250,
    height: 72,
    right: -58,
    borderTopWidth: 1,
    borderRadius: 130,
    transform: [{ rotate: '-9deg' }],
  },
  bankDiagonalLine: {
    position: 'absolute',
    width: 28,
    height: 220,
    top: -42,
    borderRadius: 20,
    transform: [{ rotate: '34deg' }],
  },
  bankGridLine: {
    position: 'absolute',
    width: 84,
    height: 84,
    borderWidth: 1,
    transform: [{ rotate: '45deg' }],
  },
  bankDot: {
    position: 'absolute',
    width: 9,
    height: 9,
    borderRadius: 999,
  },
  bankRing: {
    position: 'absolute',
    width: 92,
    height: 92,
    borderRadius: 999,
    borderWidth: 1,
  },
  creditCardSliderItem: {
    width: SLIDER_CARD_WIDTH,
  },
  creditCardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
  },
  creditCardLabel: {
    color: '#f8fafc',
    fontSize: 14,
    fontWeight: '400',
    letterSpacing: 1,
  },
  creditCardBank: {
    fontSize: 11,
    fontWeight: '400',
    marginTop: 4,
    textTransform: 'uppercase',
  },
  creditCardNumber: {
    color: '#f8fafc',
    fontSize: 17,
    letterSpacing: 4,
    marginBottom: 12,
  },
  creditCardDetailsRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  creditCardDetailTitle: {
    color: '#94a3b8',
    fontSize: 11,
    textTransform: 'uppercase',
    marginBottom: 4,
  },
  creditCardDetailText: {
    color: '#f8fafc',
    fontSize: 14,
    fontWeight: '400',
  },
  creditCardButton: {
    paddingVertical: 9,
    borderRadius: 12,
    backgroundColor: '#38bdf8',
    alignItems: 'center',
  },
  creditCardButtonText: {
    color: '#0f172a',
    fontWeight: '400',
    fontSize: 14,
  },
  utilityTile: {
    width: UTILITY_TILE_WIDTH,
    minHeight: 104,
    backgroundColor: '#fff',
    padding: 8,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#dbeafe',
    alignItems: 'center',
    justifyContent: 'center',
  },
  categoryIcon: {
    width: 34,
    height: 34,
    borderRadius: 10,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 8,
  },
  categoryTitle: { fontSize: 10, fontWeight: '400', color: '#0f172a', marginBottom: 3, textAlign: 'center' },
  categorySub: { fontSize: 8, color: '#64748b', lineHeight: 11, textAlign: 'center' },

  /* Slider cards (vouchers) */
  sliderCard: {
    width: SLIDER_CARD_WIDTH, backgroundColor: '#fff', borderRadius: 14,
    padding: 18, borderWidth: 1, borderColor: '#dbeafe',
  },
  sliderIcon:       { width: 46, height: 46, borderRadius: 12, justifyContent: 'center', alignItems: 'center' },
  sliderTitle:      { fontSize: 15, fontWeight: '400', color: '#0f172a', marginBottom: 3 },
  sliderSub:        { fontSize: 12, color: '#94a3b8' },
  sliderAmt:        { fontSize: 17, fontWeight: '400', color: '#0f172a', marginBottom: 5 },
  sliderFooter:     { flexDirection: 'row', justifyContent: 'space-between', paddingTop: 12, borderTopWidth: 1, borderTopColor: '#f1f5f9' },
  sliderFooterText: { fontSize: 12, color: '#94a3b8' },

  /* Badges */
  badge:     { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 8 },
  badgeText: { fontSize: 10, fontWeight: '400' },

  /* Transaction rows (expenses) */
  txCard: {
    flexDirection: 'row', alignItems: 'center',
    backgroundColor: '#fff', padding: 16, borderRadius: 12,
    marginBottom: 12, borderWidth: 1, borderColor: '#dbeafe',
  },
  txIcon:   { width: 40, height: 40, borderRadius: 10, justifyContent: 'center', alignItems: 'center', marginRight: 12 },
  txName:   { fontSize: 15, fontWeight: '400', color: '#0f172a', marginBottom: 3 },
  txDate:   { fontSize: 12, color: '#94a3b8' },
  txMeta:   { fontSize: 11, color: '#64748b', marginTop: 3 },
  txAmt:    { fontSize: 15, fontWeight: '400', color: '#0f172a', marginBottom: 4 },

  /* Empty states */
  emptyCard:  { backgroundColor: '#fff', borderRadius: 14, paddingVertical: 32, paddingHorizontal: 20, alignItems: 'center', borderWidth: 1, borderColor: '#dbeafe' },
  emptyTitle: { fontSize: 16, fontWeight: '400', color: '#0f172a', marginTop: 14, marginBottom: 6 },
  emptyDesc:  { fontSize: 13, color: '#94a3b8', textAlign: 'center', lineHeight: 20, marginBottom: 16 },
  emptyBtn:   { backgroundColor: '#2563eb', paddingHorizontal: 20, paddingVertical: 10, borderRadius: 10 },
  emptyBtnText: { color: '#fff', fontSize: 13, fontWeight: '400' },

  taxCard: {
    backgroundColor: '#fff',
    borderRadius: 18,
    padding: 20,
    borderWidth: 1,
    borderColor: '#dbeafe',
    marginTop: 12,
  },
  taxCardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 16,
  },
  taxIcon: {
    width: 44,
    height: 44,
    borderRadius: 14,
    justifyContent: 'center',
    alignItems: 'center',
  },
  taxCardTitle: {
    fontSize: 16,
    fontWeight: '400',
    color: '#0f172a',
    marginBottom: 4,
  },
  taxCardText: {
    fontSize: 13,
    color: '#64748b',
    lineHeight: 20,
  },
  taxCardButton: {
    marginTop: 4,
    paddingVertical: 14,
    borderRadius: 14,
    backgroundColor: '#2563eb',
    alignItems: 'center',
  },
  taxCardButtonText: {
    color: '#fff',
    fontWeight: '400',
    fontSize: 14,
  },

  /* Bottom nav */
  bottomNav: {
    position: 'absolute',
    left: 16,
    right: 16,
    bottom: 16,
    flexDirection: 'row',
    backgroundColor: '#1166e8',
    paddingVertical: 10,
    paddingHorizontal: 8,
    borderRadius: 24,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.08)',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.22,
    shadowRadius: 18,
    elevation: 12,
  },
  navItem:      { flex: 1, alignItems: 'center', gap: 4, paddingVertical: 6 },
  navDot:       { position: 'absolute', top: 0, width: 20, height: 3, backgroundColor: '#fff', borderRadius: 2 },
  navText:      { fontSize: 10, color: '#fff', fontWeight: '400' },
  navTextActive:{ color: '#fff', fontWeight: '400' },
});


