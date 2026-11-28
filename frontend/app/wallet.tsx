import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  Easing,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import Svg, { Circle, G, Path } from 'react-native-svg';
import MobileSafeScreen from '../components/MobileSafeScreen';
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import AsyncStorage from '@react-native-async-storage/async-storage';
import axios from 'axios';
import { LinearGradient } from 'expo-linear-gradient';

import { BACKEND_URL } from '../constants';
import { peekApi, useApiRevalidate } from '../lib/apiCache';
import { useAuth } from '../lib/session';
import LendingPartner from '../components/LendingPartner';

const C = {
  bg: '#F3F7F5',
  card: '#FFFFFF',
  teal900: '#0B3B3A',
  teal700: '#12554F',
  mint: '#22B57E',
  mintLight: '#DCF3E7',
  mintTint: '#E4F0EE',
  gold: '#E7A93C',
  goldLight: '#FBEBCC',
  ink: '#0E2321',
  inkDim: '#5E7370',
  inkFaint: '#94A6A2',
  line: '#E7EEEB',
  shirt: '#BFE3F5',
  tie: '#1F3A5F',
  hair: '#3B2A20',
  skin: '#F2C29B',
};

const SECURITY_PREF_KEY = 'security_privacy_preferences';

const formatMoney = (value: number) => `Rs. ${(value || 0).toLocaleString('en-IN')}`;

const formatDate = (value?: string) => {
  if (!value) return '-';
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return value;
  return parsed.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
};

/* ---------- Rising coin (like design's hero coins) ---------- */
function RisingCoin({ right, size = 12, delay = 0, duration = 3400 }: { right: number; size?: number; delay?: number; duration?: number }) {
  const anim = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const running: Animated.CompositeAnimation[] = [];
    running[running.length] = Animated.loop(
      Animated.sequence([
        Animated.delay(delay),
        Animated.timing(anim, { toValue: 1, duration, easing: Easing.in(Easing.cubic), useNativeDriver: true }),
        Animated.timing(anim, { toValue: 0, duration: 0, useNativeDriver: true }),
      ])
    );
    running.forEach((animation) => animation.start());
    return () => running.forEach((animation) => animation.stop());
  }, [anim, delay, duration]);
  const translateY = anim.interpolate({ inputRange: [0, 1], outputRange: [0, -160] });
  const scale = anim.interpolate({ inputRange: [0, 0.12, 1], outputRange: [0.6, 1, 1] });
  const opacity = anim.interpolate({ inputRange: [0, 0.12, 0.75, 1], outputRange: [0, 0.9, 0.55, 0] });
  return (
    <Animated.View
      style={{
        position: 'absolute',
        bottom: 20,
        right,
        width: size,
        height: size,
        borderRadius: size / 2,
        opacity,
        transform: [{ translateY }, { scale }],
      }}
    >
      <LinearGradient
        colors={[C.gold, '#c9852a']}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={{ flex: 1, borderRadius: size / 2 }}
      />
    </Animated.View>
  );
}

/* ---------- Bobbing mascot ---------- */
function Mascot({ size = 46, mouth = 'smile' }: { size?: number; mouth?: 'smile' | 'flat' | 'big' | 'wink' }) {
  const bob = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const running: Animated.CompositeAnimation[] = [];
    running[running.length] = Animated.loop(
      Animated.sequence([
        Animated.timing(bob, { toValue: 1, duration: 1200, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
        Animated.timing(bob, { toValue: 0, duration: 1200, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
      ])
    );
    running.forEach((animation) => animation.start());
    return () => running.forEach((animation) => animation.stop());
  }, [bob]);
  const translateY = bob.interpolate({ inputRange: [0, 1], outputRange: [0, -3] });
  return (
    <Animated.View style={{ transform: [{ translateY }] }}>
      <Svg width={size} height={size} viewBox="0 0 60 60">
        <G>
          <Path d="M8 54c0-10 5-16 22-16s22 6 22 16" fill={C.shirt} />
          <Path d="M22 40h16l-1 6-7 4-7-4z" fill={C.tie} opacity={0.9} />
          <Circle cx="30" cy="22" r="14" fill={C.skin} />
          <Path d="M16 22a14 14 0 0 1 14-14c5 0 8 2 10 5-4-1-9-1-13 1-4 2-7 5-8 9-1 2-2 2-3-1z" fill={C.hair} />
          <Circle cx="25" cy="23" r="1.6" fill="#20302c" />
          <Circle cx="35" cy="23" r="1.6" fill="#20302c" />
          {mouth === 'smile' && <Path d="M24 29q6 5 12 0" stroke="#20302c" strokeWidth={1.6} fill="none" strokeLinecap="round" />}
          {mouth === 'flat' && <Path d="M25 30q5 -2 10 0" stroke="#20302c" strokeWidth={1.6} fill="none" strokeLinecap="round" />}
          {mouth === 'big' && <Path d="M23 28q7 6 14 0" stroke="#20302c" strokeWidth={1.8} fill="none" strokeLinecap="round" />}
          {mouth === 'wink' && <Path d="M23 22l4 1M37 22l-4 1" stroke="#20302c" strokeWidth={1.6} strokeLinecap="round" />}
        </G>
      </Svg>
    </Animated.View>
  );
}

/* ---------- Bouncing wallet emoji (for hero + empty state) ---------- */
function BouncingEmoji({ emoji, size = 46 }: { emoji: string; size?: number }) {
  const bob = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const running: Animated.CompositeAnimation[] = [];
    running[running.length] = Animated.loop(
      Animated.sequence([
        Animated.timing(bob, { toValue: 1, duration: 900, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
        Animated.timing(bob, { toValue: 0, duration: 900, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
      ])
    );
    running.forEach((animation) => animation.start());
    return () => running.forEach((animation) => animation.stop());
  }, [bob]);
  const translateY = bob.interpolate({ inputRange: [0, 1], outputRange: [0, -5] });
  const rotate = bob.interpolate({ inputRange: [0, 1], outputRange: ['-4deg', '4deg'] });
  return (
    <Animated.Text style={{ fontSize: size, transform: [{ translateY }, { rotate }] }}>
      {emoji}
    </Animated.Text>
  );
}

/* ---------- Sparkle (pulses) ---------- */
function Sparkle({ style, delay = 0 }: { style: any; delay?: number }) {
  const anim = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const running: Animated.CompositeAnimation[] = [];
    running[running.length] = Animated.loop(
      Animated.sequence([
        Animated.delay(delay),
        Animated.timing(anim, { toValue: 1, duration: 800, useNativeDriver: true }),
        Animated.timing(anim, { toValue: 0, duration: 800, useNativeDriver: true }),
      ])
    );
    running.forEach((animation) => animation.start());
    return () => running.forEach((animation) => animation.stop());
  }, [anim, delay]);
  const scale = anim.interpolate({ inputRange: [0, 1], outputRange: [0.7, 1.15] });
  const opacity = anim.interpolate({ inputRange: [0, 1], outputRange: [0.3, 1] });
  return (
    <Animated.Text style={[{ opacity, transform: [{ scale }] }, style]}>✨</Animated.Text>
  );
}

export default function Wallet() {
  // Draw the last known data on the first frame (no spinner when it was pre-loaded).
  const { user: sessionUser } = useAuth();
  const [initial] = useState(() => {
    const id = sessionUser?.employee_id;
    if (!id) return null;
    const balance = peekApi(`${BACKEND_URL}/api/wallet/balance/${id}`);
    const expenses = peekApi(`${BACKEND_URL}/api/expenses/${id}`);
    if (!balance || !expenses) return null;
    const employee = peekApi(`${BACKEND_URL}/api/employee/${id}`);
    const canUse = employee?.product_access?.reimbursement !== false;
    return {
      balance,
      canUse,
      approved: canUse ? (expenses.expenses || []).filter((exp: any) => exp.status === 'approved') : [],
    };
  });
  const [loading, setLoading] = useState(!initial);
  const [approvedExpenses, setApprovedExpenses] = useState<any[]>(initial?.approved || []);
  const [walletData, setWalletData] = useState<any>(initial?.balance || null);
  const [walletBalance, setWalletBalance] = useState(initial?.balance?.available_balance || 0);
  const [reimbursementEnabled, setReimbursementEnabled] = useState(initial?.canUse ?? true);
  const [hideBalance, setHideBalance] = useState(false);

  useEffect(() => {
    loadWallet();
  }, []);
  // Re-draw when a background refresh brings newer data (screen may have shown the saved copy).
  useApiRevalidate(['/api/wallet/balance/', '/api/expenses/', '/api/employee/'], () => loadWallet());

  const loadWallet = async () => {
    try {
      const userData = await AsyncStorage.getItem('user');
      const prefs = JSON.parse((await AsyncStorage.getItem(SECURITY_PREF_KEY)) || '{}');
      setHideBalance(prefs.hideBalance === true);
      if (userData) {
        const parsed = JSON.parse(userData);
        const [employeeRes, expensesRes, balanceRes] = await Promise.all([
          axios.get(`${BACKEND_URL}/api/employee/${parsed.employee_id}`).catch(() => ({ data: parsed })),
          axios.get(`${BACKEND_URL}/api/expenses/${parsed.employee_id}`),
          axios.get(`${BACKEND_URL}/api/wallet/balance/${parsed.employee_id}`),
        ]);
        const canUseReimbursement = employeeRes.data?.product_access?.reimbursement !== false;
        setReimbursementEnabled(canUseReimbursement);
        const allExpenses = canUseReimbursement ? expensesRes.data.expenses || [] : [];
        setApprovedExpenses(allExpenses.filter((exp: any) => exp.status === 'approved'));
        setWalletData(balanceRes.data);
        setWalletBalance(balanceRes.data.available_balance || 0);
      }
    } catch (error) {
      console.error('Error loading wallet data:', error);
    } finally {
      setLoading(false);
    }
  };

  // No full-screen spinner: the page draws immediately; only the numbers wait for data.
  const actions: Array<{ label: string; sub: string; icon: string; emoji: string; route: string; tone: 'mint' | 'gold' | 'teal' }> = [
    ...(reimbursementEnabled
      ? [{ label: 'Submit', sub: 'New Expense', icon: 'receipt-outline', emoji: '🧾', route: '/submit-expense', tone: 'mint' as const }]
      : []),
    { label: 'Add Fund', sub: 'Top-up Wallet', icon: 'add-circle-outline', emoji: '💰', route: '/add-fund', tone: 'gold' },
    ...(reimbursementEnabled
      ? [{ label: 'History', sub: 'Transactions', icon: 'time-outline', emoji: '🕒', route: '/expense-history', tone: 'teal' as const }]
      : []),
  ];

  const toneStyle = (t: 'mint' | 'gold' | 'teal') => {
    switch (t) {
      case 'gold': return { bg: C.goldLight, fg: '#a6741f' };
      case 'teal': return { bg: C.mintTint, fg: C.teal700 };
      default: return { bg: C.mintLight, fg: C.mint };
    }
  };

  return (
    <MobileSafeScreen style={{ backgroundColor: C.bg, flex: 1 }}>
      {/* header */}
      <View style={styles.head}>
        <TouchableOpacity style={styles.headBtn} onPress={() => router.replace('/dashboard')}>
          <Ionicons name="chevron-back" size={18} color={C.inkDim} />
        </TouchableOpacity>
        <View style={{ flex: 1, alignItems: 'center' }}>
          <Text style={styles.headTitle}>My Wallet</Text>
        </View>
        <TouchableOpacity style={styles.headBtn} onPress={() => setHideBalance((v) => !v)}>
          <Ionicons name={hideBalance ? 'eye-off-outline' : 'eye-outline'} size={16} color={C.inkDim} />
        </TouchableOpacity>
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 40 }}>
        {/* balance card */}
        <View style={{ paddingHorizontal: 20, marginTop: 6 }}>
          <View style={styles.balanceCardWrap}>
            <LinearGradient colors={[C.teal900, C.teal700]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.balanceCard}>
              <RisingCoin right={26} size={13} delay={0} duration={3200} />
              <RisingCoin right={52} size={10} delay={1100} duration={3600} />
              <RisingCoin right={14} size={8} delay={2100} duration={2900} />
              <Sparkle style={styles.sparkle1} delay={0} />
              <Sparkle style={styles.sparkle2} delay={400} />

              <View style={styles.approvedPill}>
                <Ionicons name="checkmark-circle" size={13} color={C.mint} />
                <Text style={styles.approvedPillText}>Wallet balance</Text>
              </View>

              <Text style={styles.balanceLabel}>Total available</Text>
              <View style={styles.balanceRow}>
                <Text style={styles.balanceRupee}>Rs.</Text>
                <Text style={styles.balanceAmount} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6}>
                  {hideBalance ? '••••' : loading ? '…' : (walletBalance || 0).toLocaleString('en-IN')}
                </Text>
              </View>
              <Text style={styles.balanceSub} numberOfLines={1}>
                From {approvedExpenses.length} approved expense(s) · {walletData?.topups_count || 0} top-up(s)
              </Text>

              <TouchableOpacity
                style={styles.withdrawPanel}
                onPress={() => router.push('/withdraw')}
                activeOpacity={0.9}
              >
                <View style={styles.withdrawIcon}>
                  <Text style={{ fontSize: 18 }}>🏦</Text>
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.withdrawTitle}>Withdraw to Bank</Text>
                  <Text style={styles.withdrawSub} numberOfLines={1}>Straight to your linked account — 5 min journey</Text>
                </View>
                <Ionicons name="chevron-forward" size={16} color={C.teal900} />
              </TouchableOpacity>
            </LinearGradient>
          </View>
        </View>

        {/* mascot bubble */}
        <View style={{ paddingHorizontal: 22, marginTop: 22 }}>
          <View style={styles.mascotRow}>
            <Mascot mouth="big" />
            <View style={styles.bubble}>
              <Text style={styles.bubbleText}>
                {walletBalance > 0
                  ? "Your money's chilling, ready when you are 😎"
                  : 'Top up to start the party 🎉'}
              </Text>
            </View>
          </View>
        </View>

        {/* actions */}
        <View style={{ paddingHorizontal: 22, marginTop: 22 }}>
          <Text style={styles.sectionTitle}>Quick actions</Text>
          <View style={styles.actionsGrid}>
            {actions.map((a) => {
              const t = toneStyle(a.tone);
              return (
                <TouchableOpacity
                  key={a.label}
                  style={styles.actionCard}
                  onPress={() => router.push(a.route as any)}
                  activeOpacity={0.85}
                >
                  <View style={[styles.actionIcon, { backgroundColor: t.bg }]}>
                    <Text style={{ fontSize: 20 }}>{a.emoji}</Text>
                  </View>
                  <Text style={styles.actionLabel} numberOfLines={1}>{a.label}</Text>
                  <Text style={styles.actionSub} numberOfLines={1}>{a.sub}</Text>
                </TouchableOpacity>
              );
            })}
          </View>
        </View>

        {/* expenses */}
        <View style={{ paddingHorizontal: 22, marginTop: 26 }}>
          <View style={styles.sectionHeader}>
            <Text style={styles.sectionTitle}>Approved expenses</Text>
            <TouchableOpacity onPress={() => router.push('/expense-history')} style={styles.viewAllRow}>
              <Text style={styles.viewAllText}>View all</Text>
              <Ionicons name="chevron-forward" size={12} color={C.teal700} />
            </TouchableOpacity>
          </View>

          {loading ? (
            <View style={styles.emptyState}>
              <ActivityIndicator color={C.mint} />
            </View>
          ) : approvedExpenses.length === 0 ? (
            <View style={styles.emptyState}>
              <BouncingEmoji emoji="🗒️" size={36} />
              <Text style={styles.emptyTitle}>No approved expenses yet</Text>
              <Text style={styles.emptySub}>Submit expenses for approval to see them here</Text>
            </View>
          ) : (
            <View style={{ gap: 10 }}>
              {approvedExpenses.slice(0, 5).map((exp, index) => (
                <TouchableOpacity
                  key={exp.id || index}
                  style={styles.txCard}
                  onPress={() => router.push('/expense-history')}
                  activeOpacity={0.85}
                >
                  <View style={styles.txIcon}>
                    <Text style={{ fontSize: 16 }}>💼</Text>
                  </View>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={styles.txTitle} numberOfLines={1}>{exp.category || 'Expense'}</Text>
                    <View style={styles.txMetaRow}>
                      <Text style={styles.txDate}>{formatDate(exp.submitted_at)}</Text>
                      <View style={styles.approvedBadge}>
                        <Text style={styles.approvedBadgeText}>Approved</Text>
                      </View>
                    </View>
                  </View>
                  <Text style={styles.txAmount}>+{formatMoney(exp.amount || 0)}</Text>
                </TouchableOpacity>
              ))}
            </View>
          )}
        </View>
        <LendingPartner />
      </ScrollView>
    </MobileSafeScreen>
  );
}

const styles = StyleSheet.create({
  loader: { flex: 1, alignItems: 'center', justifyContent: 'center' },

  head: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingTop: 12, paddingBottom: 8 },
  headBtn: { width: 32, height: 32, borderRadius: 10, backgroundColor: C.card, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: C.line },
  headTitle: { fontSize: 15, fontWeight: '700', color: C.teal900 },

  /* balance card */
  balanceCardWrap: {
    borderRadius: 22,
    overflow: 'hidden',
    shadowColor: C.teal900,
    shadowOpacity: 0.25,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 12 },
    elevation: 6,
  },
  balanceCard: {
    padding: 22,
    borderRadius: 22,
    overflow: 'hidden',
    position: 'relative',
  },
  sparkle1: { position: 'absolute', top: 20, right: 74, fontSize: 12, color: '#fff' },
  sparkle2: { position: 'absolute', top: 60, right: 30, fontSize: 10, color: '#fff' },
  approvedPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: 'rgba(255,255,255,0.16)',
    borderRadius: 100,
    paddingHorizontal: 10,
    paddingVertical: 5,
    alignSelf: 'flex-start',
  },
  approvedPillText: { color: '#fff', fontSize: 11, fontWeight: '700' },
  balanceLabel: { color: 'rgba(255,255,255,0.72)', fontSize: 12.5, marginTop: 14 },
  balanceRow: { flexDirection: 'row', alignItems: 'baseline', marginTop: 8 },
  balanceRupee: { color: 'rgba(255,255,255,0.75)', fontSize: 22, fontWeight: '700', marginRight: 4 },
  balanceAmount: { color: '#fff', fontSize: 40, fontWeight: '700', letterSpacing: -0.8, lineHeight: 44 },
  balanceSub: { color: 'rgba(255,255,255,0.65)', fontSize: 12, marginTop: 6 },
  mascotFloat: { position: 'absolute', right: 22, bottom: 90 },

  withdrawPanel: {
    marginTop: 22,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: '#fff',
    borderRadius: 16,
    paddingVertical: 14,
    paddingHorizontal: 14,
  },
  withdrawIcon: {
    width: 40,
    height: 40,
    borderRadius: 11,
    backgroundColor: C.goldLight,
    alignItems: 'center',
    justifyContent: 'center',
  },
  withdrawTitle: { color: C.teal900, fontSize: 14, fontWeight: '700' },
  withdrawSub: { color: C.inkFaint, fontSize: 11.5, marginTop: 2 },

  /* mascot */
  mascotRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  bubble: {
    backgroundColor: C.card,
    borderWidth: 1,
    borderColor: C.line,
    borderRadius: 14,
    borderTopLeftRadius: 4,
    paddingHorizontal: 13,
    paddingVertical: 9,
    flexShrink: 1,
  },
  bubbleText: { fontSize: 12.5, color: C.ink, fontWeight: '500' },

  /* section */
  sectionTitle: { fontSize: 16, fontWeight: '700', color: C.teal900, marginBottom: 12 },
  sectionHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 },
  viewAllRow: { flexDirection: 'row', alignItems: 'center', gap: 3 },
  viewAllText: { fontSize: 12, color: C.teal700, fontWeight: '700' },

  /* action grid */
  actionsGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  actionCard: {
    width: '31.5%',
    backgroundColor: C.card,
    borderRadius: 16,
    paddingVertical: 14,
    paddingHorizontal: 6,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: C.line,
  },
  actionIcon: {
    width: 40,
    height: 40,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 8,
  },
  actionLabel: { fontSize: 11.5, fontWeight: '700', color: C.ink },
  actionSub: { fontSize: 9.5, color: C.inkFaint, marginTop: 2 },

  /* expenses */
  emptyState: {
    alignItems: 'center',
    padding: 30,
    backgroundColor: C.card,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: C.line,
  },
  emptyTitle: { fontSize: 14, fontWeight: '700', color: C.teal900, marginTop: 12 },
  emptySub: { fontSize: 12, color: C.inkFaint, marginTop: 4, textAlign: 'center' },

  txCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: C.card,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: C.line,
    paddingVertical: 12,
    paddingHorizontal: 14,
  },
  txIcon: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: C.mintLight,
    alignItems: 'center',
    justifyContent: 'center',
  },
  txTitle: { fontSize: 13, fontWeight: '700', color: C.ink },
  txMetaRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 3 },
  txDate: { fontSize: 11, color: C.inkFaint },
  approvedBadge: {
    backgroundColor: C.mintLight,
    borderRadius: 100,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  approvedBadgeText: { fontSize: 10, color: C.teal700, fontWeight: '700' },
  txAmount: { fontSize: 13.5, fontWeight: '700', color: C.mint },
});
