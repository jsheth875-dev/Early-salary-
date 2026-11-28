import React, { useState, useEffect, useRef } from 'react';
import {
  View, Text, StyleSheet, ScrollView, TouchableOpacity,
  ActivityIndicator, RefreshControl, Platform, Alert,
  Animated, Easing,
} from 'react-native';
import Svg, { Circle, G, Path } from 'react-native-svg';
import MobileSafeScreen from '../components/MobileSafeScreen';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { router } from 'expo-router';
import AsyncStorage from '@react-native-async-storage/async-storage';
import axios from 'axios';
import { LinearGradient } from 'expo-linear-gradient';

import { BACKEND_URL } from "../constants";
import { downloadGeneratedDocument, firstGeneratedDocument, openGeneratedDocument } from '../lib/documents';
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
  redSoft: '#FDF1EF',
  red: '#B3483F',
  shirt: '#BFE3F5',
  tie: '#1F3A5F',
  hair: '#3B2A20',
  skin: '#F2C29B',
};

const showAlert = (title: string, message: string) => {
  if (Platform.OS === 'web') window.alert(`${title}\n${message}`);
  else Alert.alert(title, message);
};

const formatMoney = (value: number) => `Rs. ${(value || 0).toLocaleString('en-IN')}`;

/* ---------- Mascot ---------- */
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

/* ---------- Bouncing emoji ---------- */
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
    <Animated.Text style={{ fontSize: size, transform: [{ translateY }, { rotate }] }}>{emoji}</Animated.Text>
  );
}

/* ---------- Swinging magnifier next to mascot ---------- */
function DetectiveGlass() {
  const swing = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const running: Animated.CompositeAnimation[] = [];
    running[running.length] = Animated.loop(
      Animated.sequence([
        Animated.timing(swing, { toValue: 1, duration: 1300, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
        Animated.timing(swing, { toValue: 0, duration: 1300, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
      ])
    );
    running.forEach((animation) => animation.start());
    return () => running.forEach((animation) => animation.stop());
  }, [swing]);
  const rotate = swing.interpolate({ inputRange: [0, 1], outputRange: ['-14deg', '14deg'] });
  const translateY = swing.interpolate({ inputRange: [0, 1], outputRange: [0, -3] });
  return (
    <Animated.Text style={{ fontSize: 26, transform: [{ rotate }, { translateY }] }}>🔍</Animated.Text>
  );
}

/* ---------- Card entrance (staggered fade-slide up) ---------- */
function AnimatedCard({ index, children }: { index: number; children: React.ReactNode }) {
  const anim = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.timing(anim, {
      toValue: 1,
      duration: 380,
      delay: Math.min(index, 6) * 60,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();
  }, [anim, index]);
  const translateY = anim.interpolate({ inputRange: [0, 1], outputRange: [12, 0] });
  return (
    <Animated.View style={{ opacity: anim, transform: [{ translateY }] }}>
      {children}
    </Animated.View>
  );
}

export default function ExpenseHistory() {
  const [expenses, setExpenses] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [filter, setFilter] = useState('all');
  const [employeeId, setEmployeeId] = useState('');
  const [companyName, setCompanyName] = useState('');

  useEffect(() => { loadEmployeeAndFetch(); }, []);

  const loadEmployeeAndFetch = async () => {
    try {
      const userData = await AsyncStorage.getItem('user');
      if (userData) {
        const parsed = JSON.parse(userData);
        setEmployeeId(parsed.employee_id);
        try {
          const empRes = await axios.get(`${BACKEND_URL}/api/employee/${parsed.employee_id}`);
          if (empRes.data.employer_name) setCompanyName(empRes.data.employer_name);
        } catch (e) {}
        await fetchExpenses(parsed.employee_id);
      }
    } catch (error) {
      console.error('Error loading user:', error);
      setLoading(false);
    }
  };

  const fetchExpenses = async (empId?: string) => {
    const id = empId || employeeId;
    if (!id) { setLoading(false); return; }
    try {
      const res = await axios.get(`${BACKEND_URL}/api/expenses/${id}`);
      setExpenses(res.data.expenses || []);
    } catch (e) { console.error(e); }
    finally { setLoading(false); setRefreshing(false); }
  };

  const isPendingStatus = (status: string) => ['pending', 'pending_supervisor', 'pending_employer'].includes(status);
  const filtered = filter === 'all'
    ? expenses
    : filter === 'pending'
      ? expenses.filter(e => isPendingStatus(e.status))
      : expenses.filter(e => e.status === filter);

  const parseExpenseDescription = (value: string = '') => {
    const lines = value.split('\n').map((line) => line.trim()).filter(Boolean);
    return { summary: lines[0] || '-', detailRows: lines.slice(1) };
  };

  const totalSubmitted = expenses.reduce((s, e) => s + (e.amount || 0), 0);
  const totalApproved = expenses.filter(e => e.status === 'approved').reduce((s, e) => s + (e.amount || 0), 0);
  const totalPending = expenses.filter(e => isPendingStatus(e.status)).reduce((s, e) => s + (e.amount || 0), 0);

  const getStatusStyle = (status: string) => {
    switch (status) {
      case 'approved':         return { color: C.teal700, bg: C.mintLight, icon: 'checkmark-circle' as const, label: 'Approved' };
      case 'rejected':         return { color: C.red, bg: C.redSoft, icon: 'close-circle' as const, label: 'Rejected' };
      case 'pending_employer': return { color: '#a6741f', bg: C.goldLight, icon: 'business' as const, label: 'With HR' };
      case 'pending_supervisor':return { color: '#a6741f', bg: C.goldLight, icon: 'person' as const, label: 'With Manager' };
      default:                 return { color: '#a6741f', bg: C.goldLight, icon: 'time' as const, label: 'Pending' };
    }
  };

  const getCategoryStyle = (cat: string) => {
    switch (cat) {
      case 'travel':     return { icon: 'airplane', emoji: '✈️', color: C.teal700, bg: C.mintTint };
      case 'food':       return { icon: 'food', emoji: '🍔', color: '#a6741f', bg: C.goldLight };
      case 'conveyance': return { icon: 'car', emoji: '🚗', color: C.teal700, bg: C.mintLight };
      case 'office':     return { icon: 'office-building', emoji: '🏢', color: C.teal700, bg: C.mintTint };
      case 'client':     return { icon: 'account-group', emoji: '🤝', color: C.mint, bg: C.mintLight };
      default:           return { icon: 'receipt', emoji: '🧾', color: C.inkDim, bg: C.line };
    }
  };

  const extractTravelRoute = (desc: string) => {
    const routeMatch = desc.match(/Route:\s*(.+)/);
    const datesMatch = desc.match(/Dates:\s*(.+)/);
    return { route: routeMatch?.[1]?.trim() || null, dates: datesMatch?.[1]?.trim() || null };
  };

  const handleDocumentAction = async (expense: any, action: 'view' | 'download') => {
    const doc = firstGeneratedDocument(expense);
    if (!doc?.id) { showAlert('Document Pending', 'Advice document is not generated yet.'); return; }
    try {
      if (action === 'view') await openGeneratedDocument(doc.id, doc.document_name);
      else await downloadGeneratedDocument(doc.id, doc.document_name);
    } catch (e: any) {
      showAlert('Error', e.response?.data?.detail || 'Unable to open advice document');
    }
  };

  if (loading) {
    return (
      <MobileSafeScreen style={{ backgroundColor: C.bg, flex: 1 }}>
        <View style={s.loader}><ActivityIndicator size="large" color={C.mint} /></View>
      </MobileSafeScreen>
    );
  }

  const filters: Array<{ key: string; label: string; count: number }> = [
    { key: 'all', label: 'All', count: expenses.length },
    { key: 'pending', label: 'Pending', count: expenses.filter(e => isPendingStatus(e.status)).length },
    { key: 'approved', label: 'Approved', count: expenses.filter(e => e.status === 'approved').length },
    { key: 'rejected', label: 'Rejected', count: expenses.filter(e => e.status === 'rejected').length },
  ];

  return (
    <MobileSafeScreen style={{ backgroundColor: C.bg, flex: 1 }}>
      <View style={s.head}>
        <TouchableOpacity onPress={() => router.back()} style={s.headBtn} data-testid="expense-history-back">
          <Ionicons name="chevron-back" size={18} color={C.inkDim} />
        </TouchableOpacity>
        <View style={{ flex: 1, alignItems: 'center' }}>
          <Text style={s.headTitle}>Expense History</Text>
          {companyName ? <Text style={s.headSub}>{companyName}</Text> : null}
        </View>
        <TouchableOpacity onPress={() => router.push('/submit-expense')} style={[s.headBtn, { backgroundColor: C.mintLight, borderColor: C.mint }]} data-testid="new-expense-btn">
          <Ionicons name="add" size={20} color={C.teal700} />
        </TouchableOpacity>
      </View>

      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingBottom: 40 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); fetchExpenses(); }} tintColor={C.mint} colors={[C.mint]} />}
      >
        {/* summary card */}
        <View style={{ paddingHorizontal: 20, marginTop: 6 }}>
          <View style={s.summaryWrap}>
            <LinearGradient colors={[C.teal900, C.teal700]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.summaryCard}>
              <View style={s.approvedPill}>
                <Ionicons name="stats-chart" size={13} color={C.mint} />
                <Text style={s.approvedPillText}>Your ledger</Text>
              </View>
              <Text style={s.balanceLabel}>Total submitted</Text>
              <View style={s.balanceRow}>
                <Text style={s.balanceRupee}>Rs.</Text>
                <Text style={s.balanceAmount} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6}>
                  {totalSubmitted.toLocaleString('en-IN')}
                </Text>
              </View>
              <View style={s.miniStatsRow}>
                <View style={s.miniStat}>
                  <Text style={s.miniStatLabel}>Approved</Text>
                  <Text style={[s.miniStatValue, { color: '#8EDBBB' }]}>{formatMoney(totalApproved)}</Text>
                </View>
                <View style={s.miniStatSep} />
                <View style={s.miniStat}>
                  <Text style={s.miniStatLabel}>Pending</Text>
                  <Text style={[s.miniStatValue, { color: '#F4CC7C' }]}>{formatMoney(totalPending)}</Text>
                </View>
              </View>
            </LinearGradient>
          </View>
        </View>

        {/* mascot bubble */}
        <View style={{ paddingHorizontal: 22, marginTop: 22 }}>
          <View style={s.mascotRow}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
              <Mascot mouth="wink" />
              <DetectiveGlass />
            </View>
            <View style={s.bubble}>
              <Text style={s.bubbleText}>
                {expenses.length === 0
                  ? 'No receipts yet — go make some memories! 🧾'
                  : `${expenses.length} receipt${expenses.length === 1 ? '' : 's'} on record, boss 🕵️`}
              </Text>
            </View>
          </View>
        </View>

        {/* filters */}
        <View style={{ marginTop: 22 }}>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 22, gap: 8 }}>
            {filters.map(f => {
              const active = filter === f.key;
              return (
                <TouchableOpacity
                  key={f.key}
                  style={[s.filterChip, active && s.filterChipActive]}
                  onPress={() => setFilter(f.key)}
                  activeOpacity={0.85}
                >
                  <Text style={[s.filterText, active && s.filterTextActive]}>{f.label}</Text>
                  <View style={[s.filterBadge, active && s.filterBadgeActive]}>
                    <Text style={[s.filterBadgeText, active && s.filterBadgeTextActive]}>{f.count}</Text>
                  </View>
                </TouchableOpacity>
              );
            })}
          </ScrollView>
        </View>

        {/* list */}
        <View style={{ paddingHorizontal: 22, marginTop: 18 }}>
          {filtered.length === 0 ? (
            <View style={s.emptyCard}>
              <BouncingEmoji emoji="🗒️" size={44} />
              <Text style={s.emptyTitle}>Nothing here yet</Text>
              <Text style={s.emptySub}>
                {filter === 'all' ? 'Submit your first expense to see it show up here.' : `No ${filter} expenses right now.`}
              </Text>
              {filter === 'all' ? (
                <TouchableOpacity style={s.emptyCtaWrap} onPress={() => router.push('/submit-expense')} activeOpacity={0.9}>
                  <LinearGradient colors={[C.mint, C.teal700]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.emptyCta}>
                    <Ionicons name="add-circle" size={18} color="#fff" />
                    <Text style={s.emptyCtaText}>Submit expense</Text>
                  </LinearGradient>
                </TouchableOpacity>
              ) : null}
            </View>
          ) : (
            <View style={{ gap: 10 }}>
              {filtered.map((exp, index) => {
                const status = getStatusStyle(exp.status);
                const catStyle = getCategoryStyle(exp.category);
                const parsedDescription = parseExpenseDescription(exp.description);
                const details = exp.details || {};
                const detailRows = Object.entries(details).filter(([, value]) => value).map(([key, value]) => `${key.replace(/_/g, ' ')}: ${value}`);
                const hasReceipt = Boolean(exp.receipt?.name || exp.receipt?.url || exp.receipt?.uri);
                const isTravel = exp.category === 'travel';
                const travelInfo = isTravel ? extractTravelRoute(exp.description || '') : null;
                const categoryLabel = exp.category ? exp.category.charAt(0).toUpperCase() + exp.category.slice(1) : 'Expense';
                const hasTravelBreakdown = isTravel && parsedDescription.detailRows.some(r => r.startsWith('EXPENSE BREAKDOWN'));

                return (
                  <AnimatedCard key={exp.id || index} index={index}>
                    <View style={s.card} data-testid={`expense-item-${exp.id}`}>
                      <View style={s.cardTop}>
                        <View style={[s.catIcon, { backgroundColor: catStyle.bg }]}>
                          <Text style={{ fontSize: 20 }}>{catStyle.emoji}</Text>
                        </View>
                        <View style={{ flex: 1, minWidth: 0 }}>
                          <Text style={s.catLabel}>{categoryLabel}</Text>
                          {isTravel && travelInfo?.route ? (
                            <Text style={s.catRoute} numberOfLines={1}>{travelInfo.route}</Text>
                          ) : (
                            <Text style={s.catDesc} numberOfLines={1}>{parsedDescription.summary}</Text>
                          )}
                          {isTravel && travelInfo?.dates ? (
                            <Text style={s.catDates}>{travelInfo.dates}</Text>
                          ) : null}
                        </View>
                        <View style={{ alignItems: 'flex-end', flexShrink: 0 }}>
                          <Text style={s.amount}>{formatMoney(exp.amount)}</Text>
                          <View style={[s.statusBadge, { backgroundColor: status.bg }]}>
                            <Ionicons name={status.icon} size={11} color={status.color} />
                            <Text style={[s.statusText, { color: status.color }]}>{status.label}</Text>
                          </View>
                        </View>
                      </View>

                      {hasTravelBreakdown ? (
                        <View style={s.travelBreakdown}>
                          {parsedDescription.detailRows.filter(r => /^\d+\./.test(r)).map((row, i) => (
                            <Text key={i} style={s.travelBreakdownRow}>{row}</Text>
                          ))}
                        </View>
                      ) : (detailRows.length > 0 || parsedDescription.detailRows.length > 0) ? (
                        <View style={s.detailList}>
                          {[...detailRows, ...parsedDescription.detailRows.filter(row => !detailRows.some(d => row.toLowerCase().startsWith(d.split(':')[0].toLowerCase())))].map((row) => (
                            <Text key={row} style={s.detailText}>{row}</Text>
                          ))}
                          <Text style={s.detailText}>Receipt: {hasReceipt ? exp.receipt.name || 'Attached' : 'Not attached'}</Text>
                          {exp.approver_remarks ? <Text style={s.detailText}>Remarks: {exp.approver_remarks}</Text> : null}
                          {exp.payout_status ? <Text style={s.detailText}>Wallet: {exp.payout_status}</Text> : null}
                        </View>
                      ) : null}

                      <View style={s.cardBottom}>
                        <Text style={s.cardDate}>Submitted: {exp.submitted_at ? new Date(exp.submitted_at).toLocaleDateString() : '-'}</Text>
                        {exp.reviewed_at ? <Text style={s.cardDate}>Reviewed: {new Date(exp.reviewed_at).toLocaleDateString()}</Text> : null}
                      </View>

                      {exp.status === 'approved' && firstGeneratedDocument(exp) ? (
                        <View style={s.docActions}>
                          <TouchableOpacity style={s.docButton} onPress={() => handleDocumentAction(exp, 'view')} activeOpacity={0.85}>
                            <Ionicons name="eye-outline" size={13} color={C.teal700} />
                            <Text style={s.docButtonText}>View Advice</Text>
                          </TouchableOpacity>
                          <TouchableOpacity style={s.docButton} onPress={() => handleDocumentAction(exp, 'download')} activeOpacity={0.85}>
                            <Ionicons name="download-outline" size={13} color={C.teal700} />
                            <Text style={s.docButtonText}>Download</Text>
                          </TouchableOpacity>
                        </View>
                      ) : null}
                    </View>
                  </AnimatedCard>
                );
              })}
            </View>
          )}
        </View>
        <LendingPartner />
      </ScrollView>
    </MobileSafeScreen>
  );
}

const s = StyleSheet.create({
  loader: { flex: 1, alignItems: 'center', justifyContent: 'center' },

  head: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingTop: 12, paddingBottom: 8 },
  headBtn: { width: 32, height: 32, borderRadius: 10, backgroundColor: C.card, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: C.line },
  headTitle: { fontSize: 15, fontWeight: '700', color: C.teal900 },
  headSub: { fontSize: 11, color: C.inkFaint, marginTop: 2 },

  /* summary card */
  summaryWrap: {
    borderRadius: 22, overflow: 'hidden',
    shadowColor: C.teal900, shadowOpacity: 0.25, shadowRadius: 18, shadowOffset: { width: 0, height: 12 }, elevation: 6,
  },
  summaryCard: { padding: 22, borderRadius: 22, overflow: 'hidden' },
  approvedPill: {
    flexDirection: 'row', alignItems: 'center', gap: 5,
    backgroundColor: 'rgba(255,255,255,0.16)', borderRadius: 100,
    paddingHorizontal: 10, paddingVertical: 5, alignSelf: 'flex-start',
  },
  approvedPillText: { color: '#fff', fontSize: 11, fontWeight: '700' },
  balanceLabel: { color: 'rgba(255,255,255,0.72)', fontSize: 12.5, marginTop: 14 },
  balanceRow: { flexDirection: 'row', alignItems: 'baseline', marginTop: 8 },
  balanceRupee: { color: 'rgba(255,255,255,0.75)', fontSize: 22, fontWeight: '700', marginRight: 4 },
  balanceAmount: { color: '#fff', fontSize: 34, fontWeight: '700', letterSpacing: -0.6, lineHeight: 40 },
  miniStatsRow: {
    flexDirection: 'row', alignItems: 'center', marginTop: 18,
    backgroundColor: 'rgba(255,255,255,0.10)', borderRadius: 12, padding: 12,
  },
  miniStat: { flex: 1 },
  miniStatSep: { width: 1, alignSelf: 'stretch', backgroundColor: 'rgba(255,255,255,0.18)', marginHorizontal: 10 },
  miniStatLabel: { color: 'rgba(255,255,255,0.6)', fontSize: 10.5, fontWeight: '600' },
  miniStatValue: { fontSize: 13.5, fontWeight: '700', marginTop: 3 },

  /* mascot */
  mascotRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  bubble: {
    backgroundColor: C.card, borderWidth: 1, borderColor: C.line,
    borderRadius: 14, borderTopLeftRadius: 4,
    paddingHorizontal: 13, paddingVertical: 9, flexShrink: 1,
  },
  bubbleText: { fontSize: 12.5, color: C.ink, fontWeight: '500' },

  /* filters */
  filterChip: {
    flexDirection: 'row', alignItems: 'center', gap: 6,
    paddingHorizontal: 14, paddingVertical: 8, borderRadius: 100,
    backgroundColor: C.card, borderWidth: 1, borderColor: C.line,
  },
  filterChipActive: { backgroundColor: C.mintLight, borderColor: C.mint },
  filterText: { fontSize: 12.5, color: C.inkDim, fontWeight: '700' },
  filterTextActive: { color: C.teal900 },
  filterBadge: {
    paddingHorizontal: 7, minWidth: 20, height: 18, borderRadius: 100,
    backgroundColor: C.line, alignItems: 'center', justifyContent: 'center',
  },
  filterBadgeActive: { backgroundColor: C.mint },
  filterBadgeText: { fontSize: 10.5, fontWeight: '700', color: C.inkDim },
  filterBadgeTextActive: { color: '#fff' },

  /* card */
  card: {
    backgroundColor: C.card, borderRadius: 16,
    padding: 14, borderWidth: 1, borderColor: C.line,
  },
  cardTop: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  catIcon: { width: 42, height: 42, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  catLabel: { fontSize: 13.5, fontWeight: '700', color: C.ink, textTransform: 'capitalize' },
  catDesc: { fontSize: 12, color: C.inkFaint, marginTop: 2 },
  catRoute: { fontSize: 12, fontWeight: '600', color: C.teal700, marginTop: 2 },
  catDates: { fontSize: 10.5, color: C.inkFaint, marginTop: 2 },
  amount: { fontSize: 14.5, fontWeight: '700', color: C.teal900 },
  statusBadge: {
    flexDirection: 'row', alignItems: 'center', gap: 4,
    paddingHorizontal: 8, paddingVertical: 3, borderRadius: 100, marginTop: 5,
  },
  statusText: { fontSize: 10, fontWeight: '700' },

  detailList: { backgroundColor: C.bg, borderRadius: 12, padding: 10, marginTop: 12, gap: 4 },
  detailText: { fontSize: 11.5, color: C.inkDim, lineHeight: 17 },
  travelBreakdown: {
    backgroundColor: C.mintTint, borderRadius: 12, padding: 10, marginTop: 12,
    borderLeftWidth: 3, borderLeftColor: C.mint,
  },
  travelBreakdownRow: { fontSize: 11.5, color: C.teal700, lineHeight: 18, fontWeight: '600' },

  cardBottom: {
    flexDirection: 'row', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8,
    marginTop: 12, paddingTop: 10, borderTopWidth: 1, borderTopColor: C.line,
  },
  cardDate: { fontSize: 11, color: C.inkFaint },

  docActions: { flexDirection: 'row', gap: 8, marginTop: 10, flexWrap: 'wrap' },
  docButton: {
    flexDirection: 'row', alignItems: 'center', gap: 5,
    backgroundColor: C.mintLight, borderWidth: 1, borderColor: C.mint,
    borderRadius: 100, paddingHorizontal: 12, paddingVertical: 6,
  },
  docButtonText: { color: C.teal700, fontSize: 11.5, fontWeight: '700' },

  /* empty state */
  emptyCard: {
    alignItems: 'center', padding: 32, backgroundColor: C.card,
    borderRadius: 18, borderWidth: 1, borderColor: C.line,
  },
  emptyTitle: { fontSize: 15, fontWeight: '700', color: C.teal900, marginTop: 14 },
  emptySub: { fontSize: 12, color: C.inkFaint, marginTop: 6, textAlign: 'center', lineHeight: 17 },
  emptyCtaWrap: {
    marginTop: 18, borderRadius: 100, overflow: 'hidden',
    shadowColor: C.teal700, shadowOpacity: 0.2, shadowRadius: 10, shadowOffset: { width: 0, height: 6 }, elevation: 4,
  },
  emptyCta: {
    flexDirection: 'row', alignItems: 'center', gap: 8,
    paddingHorizontal: 18, paddingVertical: 10, borderRadius: 100,
  },
  emptyCtaText: { color: '#fff', fontWeight: '700', fontSize: 12.5 },
});
