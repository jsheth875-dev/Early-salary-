import React, { useState, useEffect } from 'react';
import {
  View, Text, StyleSheet, ScrollView, TouchableOpacity,
  ActivityIndicator, SafeAreaView, Dimensions, RefreshControl,
} from 'react-native';
import { MaterialCommunityIcons, Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import axios from 'axios';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { BACKEND_URL } from "../constants";
import { useAppTheme } from '../theme';

const { width } = Dimensions.get('window');
const SLIDER_CARD_WIDTH = width * 0.85;
const SLIDER_CARD_MARGIN = 12;

interface User { id: string; name: string; email: string; mobile: string; employee_id: string; role?: string; }
interface Voucher { id: string; name: string; icon: string; balance: number; total: number; expiry: string; category: string; color: string; transactions: number; }
interface EligibilityData { eligible: boolean; max_advance_amount?: number; monthly_salary?: number; reason?: string; }

export default function Dashboard() {
  const { colors } = useAppTheme();
  const [user, setUser] = useState<User | null>(null);
  const [vouchers, setVouchers] = useState<Voucher[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [eligibility, setEligibility] = useState<EligibilityData | null>(null);
  const [expenses, setExpenses] = useState<any[]>([]);

  useEffect(() => { loadUserAndData(); }, []);

  const loadUserAndData = async () => {
    try {
      const userData = await AsyncStorage.getItem('user');
      if (userData) { const parsed = JSON.parse(userData); setUser(parsed); await fetchData(parsed.employee_id); }
      else setLoading(false);
    } catch { setLoading(false); }
  };

  const fetchData = async (empId?: string) => {
    const employeeId = empId || user?.employee_id;
    if (!employeeId) { setLoading(false); return; }
    try {
      const [vRes, eRes, expRes] = await Promise.all([
        axios.get(`${BACKEND_URL}/api/vouchers/${employeeId}`),
        axios.get(`${BACKEND_URL}/api/early-salary/eligibility/${employeeId}`),
        axios.get(`${BACKEND_URL}/api/expenses/${employeeId}`),
      ]);
      setVouchers(vRes.data.vouchers || []);
      setEligibility(eRes.data);
      setExpenses(expRes.data.expenses || []);
    } catch {}
    finally { setLoading(false); setRefreshing(false); }
  };

  const onRefresh = () => { setRefreshing(true); fetchData(); };

  const getIconComponent = (n: string): any =>
    ({ coffee: 'coffee', car: 'car', zap: 'flash', home: 'home', 'shopping-bag': 'shopping', gift: 'gift' }[n] || 'tag');

  const getDaysLeft = (d: string) =>
    Math.ceil((new Date(d).getTime() - Date.now()) / 86400000);

  const getInitials = (n: string) =>
    n?.split(' ').map(x => x[0]).join('').toUpperCase().slice(0, 2) || 'U';

  if (loading) return (
    <View style={s.loader}><ActivityIndicator size="large" color={colors.primary} /></View>
  );

  const pendingExpenses = expenses.filter(e => e.status === 'pending').length;
  const expenseStatusMap: any = {
    approved: { bg: '#dcfce7', color: '#16a34a', icon: 'check-circle' },
    rejected: { bg: '#fee2e2', color: '#dc2626', icon: 'close-circle' },
    pending:  { bg: '#fef3c7', color: '#d97706', icon: 'clock-outline' },
  };

  return (
    <SafeAreaView style={[s.safeArea, { backgroundColor: colors.primary }]}>

      {/* ── Top Bar ── */}
      <View style={s.topBar}>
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
          <View style={s.avatar}>
            <Text style={s.avatarText}>{getInitials(user?.name || 'U')}</Text>
          </View>
        </View>
      </View>

      {/* ── Scrollable Body ── */}
      <ScrollView
        style={s.scroll}
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor="#1a1a1a" />}
      >

        {/* Early Salary Card */}
        <TouchableOpacity style={[s.salaryCard, { backgroundColor: colors.primary }]} onPress={() => router.push('/early-salary-request')} activeOpacity={0.9}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 20 }}>
            <View>
              <Text style={s.salaryCaption}>EARLY SALARY</Text>
              <Text style={s.salarySub}>Instant Cash Advance</Text>
            </View>
            <View style={s.salaryBadge}>
              <MaterialCommunityIcons name="cash-fast" size={22} color="#1a1a1a" />
            </View>
          </View>

          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-end', marginBottom: 20 }}>
            <View>
              <Text style={s.salaryAvailLabel}>Available Now</Text>
              <Text style={s.salaryAmt}>
                {'₹'}{eligibility?.max_advance_amount?.toLocaleString('en-IN') || '0'}
              </Text>
            </View>
            <TouchableOpacity style={s.salaryReqBtn} onPress={() => router.push('/early-salary-request')}>
              <Text style={s.salaryReqBtnText}>Request</Text>
              <Ionicons name="arrow-forward" size={14} color="#fff" />
            </TouchableOpacity>
          </View>

          <View style={{ flexDirection: 'row', gap: 8 }}>
            <View style={s.salaryPill}>
              <Text style={s.salaryPillText}>Fee: {'₹'}499 – {'₹'}999</Text>
            </View>
            <View style={[s.salaryPill, {
              backgroundColor: eligibility?.eligible ? 'rgba(22,163,74,0.15)' : 'rgba(220,38,38,0.15)',
              borderColor: eligibility?.eligible ? '#16a34a' : '#dc2626',
            }]}>
              <Ionicons name={eligibility?.eligible ? 'checkmark-circle' : 'close-circle'} size={12}
                color={eligibility?.eligible ? '#16a34a' : '#dc2626'} />
              <Text style={[s.salaryPillText, { color: eligibility?.eligible ? '#16a34a' : '#dc2626' }]}>
                {eligibility?.eligible ? 'Eligible' : 'Not eligible'}
              </Text>
            </View>
          </View>

          {/* Stats strip */}
          <View style={s.statsStrip}>
            {[{ num: vouchers.length, label: 'Vouchers' }, { num: expenses.length, label: 'Expenses' }, { num: pendingExpenses, label: 'Pending' }].map((st, i) => (
              <React.Fragment key={st.label}>
                {i > 0 && <View style={s.statDiv} />}
                <View style={s.statItem}>
                  <Text style={s.statNum}>{st.num}</Text>
                  <Text style={s.statLabel}>{st.label}</Text>
                </View>
              </React.Fragment>
            ))}
          </View>
        </TouchableOpacity>

        {/* Quick Actions */}
        <View style={s.section}>
          <Text style={s.sectionTitle}>Quick Actions</Text>
          <View style={s.actionsGrid}>
            {[
              { icon: 'upload',      label: 'Submit',  route: '/submit-expense' },
              { icon: 'cash-fast',   label: 'Advance', route: '/early-salary-request' },
              { icon: 'wallet',      label: 'Wallet',  route: '/wallet' },
              { icon: 'history',     label: 'History', route: '/early-salary-history' },
              { icon: 'airplane',    label: 'Travel',  route: '/travel-request' },
              { icon: 'receipt-text', label: 'Bill Pay', route: '/pay' },
            ].map(item => (
              <TouchableOpacity key={item.label} style={s.actionCard}
                onPress={() => router.push(item.route as any)} activeOpacity={0.75}>
                <View style={[s.actionIcon, { backgroundColor: colors.primary }]}>
                  <MaterialCommunityIcons name={item.icon as any} size={24} color="#fff" />
                </View>
                <Text style={s.actionLabel}>{item.label}</Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>

        {/* Vouchers */}
        <View style={s.sliderSection}>
          <View style={s.sectionHeader}>
            <Text style={s.sectionTitle}>My Vouchers</Text>
            <TouchableOpacity onPress={() => router.push('/vouchers')}>
              <Text style={s.viewAll}>View All →</Text>
            </TouchableOpacity>
          </View>

          {vouchers.length === 0 ? (
            <View style={s.emptyCard}>
              <MaterialCommunityIcons name="ticket-percent" size={40} color="#94a3b8" />
              <Text style={s.emptyTitle}>No vouchers yet</Text>
              <Text style={s.emptyDesc}>Vouchers issued by your employer will appear here</Text>
            </View>
          ) : (
            <ScrollView horizontal showsHorizontalScrollIndicator={false}
              contentContainerStyle={{ paddingLeft: 20, paddingRight: 8, paddingVertical: 4 }}
              snapToInterval={SLIDER_CARD_WIDTH + SLIDER_CARD_MARGIN} decelerationRate="fast">
              {vouchers.map((v, i) => {
                const days = getDaysLeft(v.expiry); const urgent = days <= 7;
                return (
                  <TouchableOpacity key={v.id}
                    style={[s.sliderCard, { marginRight: i < vouchers.length - 1 ? SLIDER_CARD_MARGIN : 20 }]}
                    onPress={() => router.push({ pathname: '/voucher-detail', params: { id: v.id } })} activeOpacity={0.85}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 14 }}>
                      <View style={[s.sliderIcon, { backgroundColor: urgent ? '#fee2e2' : '#dcfce7' }]}>
                        <MaterialCommunityIcons name={getIconComponent(v.icon)} size={22} color={urgent ? '#dc2626' : '#16a34a'} />
                      </View>
                      <View style={{ flex: 1, marginLeft: 12 }}>
                        <Text style={s.sliderTitle}>{v.name}</Text>
                        <Text style={s.sliderSub}>{v.category}</Text>
                      </View>
                      <View style={{ alignItems: 'flex-end' }}>
                        <Text style={s.sliderAmt}>{'₹'}{v.balance.toLocaleString('en-IN')}</Text>
                        <View style={[s.badge, { backgroundColor: urgent ? '#fee2e2' : '#dcfce7' }]}>
                          <Text style={[s.badgeText, { color: urgent ? '#dc2626' : '#16a34a' }]}>{days}d left</Text>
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
          )}
        </View>

        {/* Recent Expenses */}
        <View style={s.section}>
          <View style={s.sectionHeader}>
            <Text style={s.sectionTitle}>Recent Expenses</Text>
            <TouchableOpacity onPress={() => router.push('/expense-history')}>
              <Text style={s.viewAll}>View All →</Text>
            </TouchableOpacity>
          </View>

          {expenses.length === 0 ? (
            <View style={s.emptyCard}>
              <MaterialCommunityIcons name="receipt" size={40} color="#94a3b8" />
              <Text style={s.emptyTitle}>No expenses yet</Text>
              <Text style={s.emptyDesc}>Submit an expense claim and track its status</Text>
              <TouchableOpacity style={s.emptyBtn} onPress={() => router.push('/submit-expense')}>
                <Text style={s.emptyBtnText}>Submit Expense</Text>
              </TouchableOpacity>
            </View>
          ) : (
            expenses.slice(0, 5).map((exp, i) => {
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
            })
          )}
        </View>

        <View style={{ height: 100 }} />
      </ScrollView>

      {/* ── Bottom Nav ── */}
      <View style={[s.bottomNav, { backgroundColor: colors.primary, borderTopColor: colors.accent }]}>
        {[
          { icon: 'home-outline',   activeIcon: 'home',   label: 'Home',    route: null },
          { icon: 'wallet-outline', activeIcon: 'wallet', label: 'Wallet',  route: '/wallet' },
          { icon: 'card-outline',   activeIcon: 'card',   label: 'Vouchers',route: '/vouchers' },
          { icon: 'time-outline',   activeIcon: 'time',   label: 'History', route: '/early-salary-history' },
          { icon: 'person-outline', activeIcon: 'person', label: 'Profile', route: '/profile' },
        ].map((item, i) => {
          const isActive = i === 0;
          return (
            <TouchableOpacity key={item.label} style={s.navItem}
              onPress={() => item.route && router.push(item.route as any)} activeOpacity={0.7}>
              {isActive && <View style={s.navDot} />}
              <Ionicons name={(isActive ? item.activeIcon : item.icon) as any} size={22}
                color={isActive ? '#fff' : 'rgba(255,255,255,0.4)'} />
              <Text style={[s.navText, isActive && s.navTextActive]}>{item.label}</Text>
            </TouchableOpacity>
          );
        })}
      </View>

    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: '#1a1a1a' },
  loader:   { flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: '#fafafa' },

  /* Top bar */
  topBar: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: 20, paddingVertical: 16,
    backgroundColor: '#fff', borderBottomWidth: 1, borderBottomColor: '#f1f5f9',
  },
  greeting: { fontSize: 13, color: '#94a3b8', marginBottom: 2 },
  userName: { fontSize: 20, fontWeight: '700', color: '#0f172a' },
  avatar: { width: 44, height: 44, borderRadius: 22, backgroundColor: '#1a1a1a', justifyContent: 'center', alignItems: 'center' },
  avatarText: { fontSize: 16, fontWeight: '700', color: '#fff' },
  panelBtn: { width: 38, height: 38, borderRadius: 12, backgroundColor: '#1a1a1a', justifyContent: 'center', alignItems: 'center' },

  /* Scrollable body */
  scroll: { flex: 1, backgroundColor: '#fafafa' },

  /* Early Salary Card */
  salaryCard: {
    backgroundColor: '#1a1a1a', marginHorizontal: 20, marginTop: 20,
    padding: 24, borderRadius: 16,
  },
  salaryCaption: { fontSize: 11, color: 'rgba(255,255,255,0.5)', letterSpacing: 2, fontWeight: '700', marginBottom: 4 },
  salarySub:     { fontSize: 14, color: 'rgba(255,255,255,0.75)', fontWeight: '500' },
  salaryBadge:   { width: 44, height: 44, borderRadius: 12, backgroundColor: '#fff', justifyContent: 'center', alignItems: 'center' },
  salaryAvailLabel: { fontSize: 12, color: 'rgba(255,255,255,0.5)', marginBottom: 6 },
  salaryAmt:     { fontSize: 36, fontWeight: '700', color: '#fff' },
  salaryReqBtn:  { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: 'rgba(255,255,255,0.15)', paddingHorizontal: 16, paddingVertical: 10, borderRadius: 10 },
  salaryReqBtnText: { color: '#fff', fontSize: 14, fontWeight: '600' },
  salaryPill:    { flexDirection: 'row', alignItems: 'center', gap: 5, backgroundColor: 'rgba(255,255,255,0.1)', paddingHorizontal: 10, paddingVertical: 5, borderRadius: 20, borderWidth: 1, borderColor: 'transparent' },
  salaryPillText:{ fontSize: 11, color: 'rgba(255,255,255,0.65)', fontWeight: '500' },

  /* Stats strip inside salary card */
  statsStrip:  { flexDirection: 'row', backgroundColor: 'rgba(255,255,255,0.08)', borderRadius: 12, paddingVertical: 12, paddingHorizontal: 8, marginTop: 20 },
  statItem:    { flex: 1, alignItems: 'center' },
  statNum:     { fontSize: 20, fontWeight: '700', color: '#fff' },
  statLabel:   { fontSize: 11, color: 'rgba(255,255,255,0.5)', marginTop: 2 },
  statDiv:     { width: 1, backgroundColor: 'rgba(255,255,255,0.15)', marginVertical: 4 },

  /* Sections */
  section: { paddingHorizontal: 20, marginTop: 24 },
  sliderSection: { marginTop: 24 },
  sectionHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 20, marginBottom: 16 },
  sectionTitle:  { fontSize: 18, fontWeight: '700', color: '#0f172a' },
  viewAll:       { fontSize: 13, color: '#64748b', fontWeight: '500' },

  /* Quick Actions */
  actionsGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12, marginTop: 0 },
  actionCard:  { flex: 1, minWidth: 56, alignItems: 'center', gap: 8 },
  actionIcon:  { width: 52, height: 52, borderRadius: 14, backgroundColor: '#1a1a1a', justifyContent: 'center', alignItems: 'center' },
  actionLabel: { fontSize: 12, color: '#64748b', fontWeight: '500' },

  /* Slider cards (vouchers) */
  sliderCard: {
    width: SLIDER_CARD_WIDTH, backgroundColor: '#fff', borderRadius: 14,
    padding: 18, borderWidth: 1, borderColor: '#e5e7eb',
  },
  sliderIcon:       { width: 46, height: 46, borderRadius: 12, justifyContent: 'center', alignItems: 'center' },
  sliderTitle:      { fontSize: 15, fontWeight: '700', color: '#0f172a', marginBottom: 3 },
  sliderSub:        { fontSize: 12, color: '#94a3b8' },
  sliderAmt:        { fontSize: 17, fontWeight: '700', color: '#0f172a', marginBottom: 5 },
  sliderFooter:     { flexDirection: 'row', justifyContent: 'space-between', paddingTop: 12, borderTopWidth: 1, borderTopColor: '#f1f5f9' },
  sliderFooterText: { fontSize: 12, color: '#94a3b8' },

  /* Badges */
  badge:     { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 8 },
  badgeText: { fontSize: 10, fontWeight: '700' },

  /* Transaction rows (expenses) */
  txCard: {
    flexDirection: 'row', alignItems: 'center',
    backgroundColor: '#fff', padding: 16, borderRadius: 12,
    marginBottom: 12, borderWidth: 1, borderColor: '#e5e7eb',
  },
  txIcon:   { width: 40, height: 40, borderRadius: 10, justifyContent: 'center', alignItems: 'center', marginRight: 12 },
  txName:   { fontSize: 15, fontWeight: '600', color: '#0f172a', marginBottom: 3 },
  txDate:   { fontSize: 12, color: '#94a3b8' },
  txAmt:    { fontSize: 15, fontWeight: '700', color: '#0f172a', marginBottom: 4 },

  /* Empty states */
  emptyCard:  { backgroundColor: '#fff', borderRadius: 14, paddingVertical: 32, paddingHorizontal: 20, alignItems: 'center', borderWidth: 1, borderColor: '#e5e7eb' },
  emptyTitle: { fontSize: 16, fontWeight: '600', color: '#0f172a', marginTop: 14, marginBottom: 6 },
  emptyDesc:  { fontSize: 13, color: '#94a3b8', textAlign: 'center', lineHeight: 20, marginBottom: 16 },
  emptyBtn:   { backgroundColor: '#1a1a1a', paddingHorizontal: 20, paddingVertical: 10, borderRadius: 10 },
  emptyBtnText: { color: '#fff', fontSize: 13, fontWeight: '600' },

  /* Bottom nav */
  bottomNav: {
    flexDirection: 'row', backgroundColor: '#1a1a1a',
    paddingVertical: 10, paddingHorizontal: 8,
    borderTopWidth: 1, borderTopColor: '#2d2d2d',
  },
  navItem:      { flex: 1, alignItems: 'center', gap: 4, paddingVertical: 6 },
  navDot:       { position: 'absolute', top: 0, width: 20, height: 3, backgroundColor: '#fff', borderRadius: 2 },
  navText:      { fontSize: 10, color: 'rgba(255,255,255,0.4)', fontWeight: '500' },
  navTextActive:{ color: '#fff', fontWeight: '700' },
});
