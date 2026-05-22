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
const { width } = Dimensions.get('window');
const SLIDER_CARD_WIDTH = width * 0.85;
const SLIDER_CARD_MARGIN = 10;

interface User { id: string; name: string; email: string; mobile: string; employee_id: string; role?: string; }
interface Voucher { id: string; name: string; icon: string; balance: number; total: number; expiry: string; category: string; color: string; transactions: number; }
interface EligibilityData { eligible: boolean; max_advance_amount?: number; monthly_salary?: number; reason?: string; }

export default function Dashboard() {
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
  const getIconComponent = (n: string): any => ({ coffee: 'coffee', car: 'car', zap: 'flash', home: 'home', 'shopping-bag': 'shopping', gift: 'gift' }[n] || 'tag');
  const getDaysLeft = (d: string) => Math.ceil((new Date(d).getTime() - Date.now()) / 86400000);
  const getInitials = (n: string) => n?.split(' ').map(x => x[0]).join('').toUpperCase().slice(0, 2) || 'U';

  if (loading) return <View style={s.loader}><ActivityIndicator size="large" color="#111827" /></View>;

  const pendingExpenses = expenses.filter(e => e.status === 'pending').length;

  return (
    <SafeAreaView style={s.safeArea}>

      {/* â”€â”€ Fixed Header â”€â”€ */}
      <View style={s.header}>
        <View style={s.headerTop}>
          <View style={{ flex: 1 }}>
            <Text style={s.greeting}>Good day,</Text>
            <Text style={s.userName}>{user?.name || 'Employee'}</Text>
            <View style={s.rolePill}>
              <MaterialCommunityIcons name="briefcase-check" size={11} color="rgba(255,255,255,0.7)" />
              <Text style={s.roleText}>{user?.email || 'Employee'}</Text>
            </View>
          </View>
          <View style={{ alignItems: 'flex-end', gap: 10 }}>
            <View style={s.avatar}>
              <Text style={s.avatarText}>{getInitials(user?.name || 'U')}</Text>
            </View>
            {(user?.role === 'admin' || user?.role === 'employer') && (
              <TouchableOpacity style={s.panelBtn} onPress={() => router.push(user?.role === 'admin' ? '/admin-panel' : '/employer-panel')}>
                <Ionicons name="settings-outline" size={15} color="#fff" />
                <Text style={s.panelBtnText}>Panel</Text>
              </TouchableOpacity>
            )}
          </View>
        </View>
        <View style={s.statsRow}>
          {[{ num: vouchers.length, label: 'Vouchers' }, { num: expenses.length, label: 'Expenses' }, { num: pendingExpenses, label: 'Pending' }].map((stat, i) => (
            <React.Fragment key={stat.label}>
              {i > 0 && <View style={s.statDiv} />}
              <View style={s.statItem}>
                <Text style={s.statNum}>{stat.num}</Text>
                <Text style={s.statLabel}>{stat.label}</Text>
              </View>
            </React.Fragment>
          ))}
        </View>
      </View>

      {/* â”€â”€ Scrollable Body â”€â”€ */}
      <ScrollView
        style={s.scroll}
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor="#111827" />}
      >
        <View style={s.body}>

          {/* Early Salary Card */}
          <TouchableOpacity onPress={() => router.push('/early-salary-request')} activeOpacity={0.9} style={s.salaryCard}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 20 }}>
              <View>
                <Text style={s.salaryCaption}>EARLY SALARY</Text>
                <Text style={s.salarySub}>Instant Cash Advance</Text>
              </View>
              <View style={s.salaryBadge}><MaterialCommunityIcons name="cash-fast" size={22} color="#fff" /></View>
            </View>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-end', marginBottom: 20 }}>
              <View>
                <Text style={s.salaryAvailLabel}>Available Now</Text>
                <Text style={s.salaryAmt}>â‚¹{eligibility?.max_advance_amount?.toLocaleString('en-IN') || '0'}</Text>
              </View>
              <TouchableOpacity style={s.salaryReqBtn} onPress={() => router.push('/early-salary-request')}>
                <Text style={s.salaryReqBtnText}>Request</Text>
                <Ionicons name="arrow-forward" size={14} color="#111827" />
              </TouchableOpacity>
            </View>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <View style={s.salaryPill}>
                <MaterialCommunityIcons name="information-outline" size={12} color="rgba(255,255,255,0.65)" />
                <Text style={[s.salaryPillText, { color: 'rgba(255,255,255,0.65)' }]}>Fee: â‚¹499 â€“ â‚¹999</Text>
              </View>
              <View style={[s.salaryPill, { backgroundColor: eligibility?.eligible ? 'rgba(16,185,129,0.2)' : 'rgba(239,68,68,0.2)' }]}>
                <MaterialCommunityIcons name={eligibility?.eligible ? 'check-circle' : 'close-circle'} size={12} color={eligibility?.eligible ? '#6ee7b7' : '#fca5a5'} />
                <Text style={[s.salaryPillText, { color: eligibility?.eligible ? '#6ee7b7' : '#fca5a5' }]}>{eligibility?.eligible ? 'Eligible' : 'Not eligible'}</Text>
              </View>
            </View>
          </TouchableOpacity>

          {/* Quick Actions */}
          <Text style={s.sectionTitle}>Quick Actions</Text>
          <View style={s.quickGrid}>
            {[
              { icon: 'upload',     label: 'Expense',    route: '/submit-expense',      color: '#16a34a' },
              { icon: 'car-clock',  label: 'Conveyance', route: '/conveyance-request',  color: '#7c3aed' },
              { icon: 'cash-fast',  label: 'Advance',    route: '/early-salary-request',color: '#d97706' },
              { icon: 'history',    label: 'History',    route: '/early-salary-history',color: '#374151' },
            ].map(item => (
              <TouchableOpacity key={item.label} style={s.quickItem} onPress={() => router.push(item.route as any)} activeOpacity={0.75}>
                <View style={s.quickIcon}>
                  <MaterialCommunityIcons name={item.icon as any} size={24} color={item.color} />
                </View>
                <Text style={s.quickLabel}>{item.label}</Text>
              </TouchableOpacity>
            ))}
          </View>

          {/* Vouchers */}
          <View style={s.sectionRow}>
            <Text style={s.sectionTitle}>My Vouchers</Text>
            <TouchableOpacity onPress={() => router.push('/vouchers')} style={s.viewAllBtn}>
              <Text style={s.viewAllText}>View All</Text>
              <Ionicons name="chevron-forward" size={14} color="#374151" />
            </TouchableOpacity>
          </View>
          {vouchers.length === 0 ? (
            <View style={s.emptyCard}>
              <View style={s.emptyIconBg}><MaterialCommunityIcons name="ticket-percent" size={36} color="#94a3b8" /></View>
              <Text style={s.emptyTitle}>No vouchers yet</Text>
              <Text style={s.emptyDesc}>Vouchers issued by your employer will appear here</Text>
            </View>
          ) : (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} snapToInterval={SLIDER_CARD_WIDTH + SLIDER_CARD_MARGIN} decelerationRate="fast" contentContainerStyle={{ paddingVertical: 4 }}>
              {vouchers.map((v, i) => {
                const days = getDaysLeft(v.expiry); const urgent = days <= 7;
                return (
                  <TouchableOpacity key={v.id} style={[s.sliderCard, { marginRight: i < vouchers.length - 1 ? SLIDER_CARD_MARGIN : 0 }]}
                    onPress={() => router.push({ pathname: '/voucher-detail', params: { id: v.id } })} activeOpacity={0.85}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 14 }}>
                      <View style={[s.sliderIcon, { backgroundColor: urgent ? '#fee2e2' : '#ede9fe' }]}>
                        <MaterialCommunityIcons name={getIconComponent(v.icon)} size={22} color={urgent ? '#dc2626' : '#7c3aed'} />
                      </View>
                      <View style={{ flex: 1, marginLeft: 12 }}>
                        <Text style={s.sliderTitle}>{v.name}</Text>
                        <Text style={s.sliderSub}>{v.category}</Text>
                      </View>
                      <View style={{ alignItems: 'flex-end' }}>
                        <Text style={s.sliderAmt}>â‚¹{v.balance.toLocaleString('en-IN')}</Text>
                        <View style={[s.daysBadge, { backgroundColor: urgent ? '#fee2e2' : '#ede9fe' }]}>
                          <Text style={[s.daysBadgeText, { color: urgent ? '#dc2626' : '#7c3aed' }]}>{days}d left</Text>
                        </View>
                      </View>
                    </View>
                    <View style={s.sliderFooter}>
                      <Text style={s.sliderFooterText}>Total: â‚¹{v.total.toLocaleString('en-IN')}</Text>
                      <Text style={s.sliderFooterText}>Exp: {v.expiry}</Text>
                    </View>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          )}

          {/* Recent Expenses */}
          <View style={[s.sectionRow, { marginTop: 24 }]}>
            <Text style={s.sectionTitle}>Recent Expenses</Text>
            <TouchableOpacity onPress={() => router.push('/expense-history')} style={s.viewAllBtn}>
              <Text style={s.viewAllText}>View All</Text>
              <Ionicons name="chevron-forward" size={14} color="#374151" />
            </TouchableOpacity>
          </View>
          {expenses.length === 0 ? (
            <View style={s.emptyCard}>
              <View style={s.emptyIconBg}><MaterialCommunityIcons name="receipt" size={36} color="#94a3b8" /></View>
              <Text style={s.emptyTitle}>No expenses yet</Text>
              <Text style={s.emptyDesc}>Submit an expense claim and track its status</Text>
              <TouchableOpacity style={s.emptyBtn} onPress={() => router.push('/submit-expense')}>
                <Text style={s.emptyBtnText}>Submit Expense</Text>
              </TouchableOpacity>
            </View>
          ) : (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} snapToInterval={SLIDER_CARD_WIDTH + SLIDER_CARD_MARGIN} decelerationRate="fast" contentContainerStyle={{ paddingVertical: 4 }}>
              {expenses.map((exp, i) => {
                const map: any = {
                  approved: { bg: '#dcfce7', color: '#16a34a', icon: 'check-circle' },
                  rejected: { bg: '#fee2e2', color: '#dc2626', icon: 'close-circle' },
                  pending:  { bg: '#fef3c7', color: '#d97706', icon: 'clock-outline' },
                };
                const st = map[exp.status] || map.pending;
                return (
                  <TouchableOpacity key={exp.id} style={[s.sliderCard, { marginRight: i < expenses.length - 1 ? SLIDER_CARD_MARGIN : 0 }]}
                    onPress={() => router.push('/expense-history')} activeOpacity={0.85}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 14 }}>
                      <View style={[s.sliderIcon, { backgroundColor: st.bg }]}>
                        <MaterialCommunityIcons name={st.icon} size={22} color={st.color} />
                      </View>
                      <View style={{ flex: 1, marginLeft: 12 }}>
                        <Text style={s.sliderTitle}>{exp.category ? exp.category.charAt(0).toUpperCase() + exp.category.slice(1) : 'Expense'}</Text>
                        <Text style={s.sliderSub} numberOfLines={1}>{exp.description || 'No description'}</Text>
                      </View>
                      <View style={{ alignItems: 'flex-end' }}>
                        <Text style={s.sliderAmt}>â‚¹{(exp.amount || 0).toLocaleString('en-IN')}</Text>
                        <View style={[s.daysBadge, { backgroundColor: st.bg }]}>
                          <Text style={[s.daysBadgeText, { color: st.color }]}>{(exp.status || 'pending').toUpperCase()}</Text>
                        </View>
                      </View>
                    </View>
                    <View style={s.sliderFooter}>
                      <Text style={s.sliderFooterText}>{exp.submitted_at ? new Date(exp.submitted_at).toLocaleDateString('en-IN') : 'â€”'}</Text>
                    </View>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          )}

          <View style={{ height: 20 }} />
        </View>
      </ScrollView>

      {/* â”€â”€ Fixed Bottom Nav â”€â”€ */}
      <View style={s.bottomNav}>
        {[
          { icon: 'home-outline',   activeIcon: 'home',   label: 'Home',    route: null },
          { icon: 'wallet-outline', activeIcon: 'wallet', label: 'Wallet',  route: '/wallet' },
          { icon: 'card-outline',   activeIcon: 'card',   label: 'Vouchers',route: '/vouchers' },
          { icon: 'time-outline',   activeIcon: 'time',   label: 'History', route: '/early-salary-history' },
          { icon: 'person-outline', activeIcon: 'person', label: 'Profile', route: '/profile' },
        ].map((item, i) => {
          const isActive = i === 0;
          return (
            <TouchableOpacity key={item.label} style={s.navItem} onPress={() => item.route && router.push(item.route as any)} activeOpacity={0.7}>
              {isActive && <View style={s.navDot} />}
              <Ionicons name={(isActive ? item.activeIcon : item.icon) as any} size={22} color={isActive ? '#fff' : 'rgba(255,255,255,0.4)'} />
              <Text style={[s.navText, isActive && s.navTextActive]}>{item.label}</Text>
            </TouchableOpacity>
          );
        })}
      </View>

    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: '#111827' },
  loader:   { flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: '#111827' },

  /* Fixed dark header */
  header: { backgroundColor: '#111827', paddingTop: 16, paddingBottom: 24, paddingHorizontal: 20 },
  headerTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 20 },
  greeting: { fontSize: 13, color: 'rgba(255,255,255,0.55)', marginBottom: 4 },
  userName: { fontSize: 26, fontWeight: '800', color: '#fff', marginBottom: 8 },
  rolePill: { flexDirection: 'row', alignItems: 'center', gap: 5, backgroundColor: 'rgba(255,255,255,0.12)', paddingHorizontal: 10, paddingVertical: 4, borderRadius: 20, alignSelf: 'flex-start' },
  roleText: { fontSize: 11, color: 'rgba(255,255,255,0.75)', fontWeight: '500' },
  avatar: { width: 48, height: 48, borderRadius: 24, backgroundColor: 'rgba(255,255,255,0.2)', justifyContent: 'center', alignItems: 'center', borderWidth: 2, borderColor: 'rgba(255,255,255,0.3)' },
  avatarText: { fontSize: 17, fontWeight: '700', color: '#fff' },
  panelBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: 'rgba(255,255,255,0.18)', paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8 },
  panelBtnText: { fontSize: 12, color: '#fff', fontWeight: '600' },
  statsRow: { flexDirection: 'row', backgroundColor: 'rgba(255,255,255,0.1)', borderRadius: 14, paddingVertical: 14, paddingHorizontal: 8 },
  statItem: { flex: 1, alignItems: 'center' },
  statNum: { fontSize: 22, fontWeight: '800', color: '#fff' },
  statLabel: { fontSize: 11, color: 'rgba(255,255,255,0.55)', marginTop: 3, fontWeight: '500' },
  statDiv: { width: 1, backgroundColor: 'rgba(255,255,255,0.2)', marginVertical: 4 },

  /* Scrollable grey body */
  scroll: { flex: 1, backgroundColor: '#f1f5f9' },
  body: { paddingHorizontal: 16, paddingTop: 20 },

  /* Early salary card */
  salaryCard: { backgroundColor: '#111827', borderRadius: 18, padding: 22, marginBottom: 24, minHeight: 180 },
  salaryCaption: { fontSize: 11, color: 'rgba(255,255,255,0.55)', letterSpacing: 2, fontWeight: '700', marginBottom: 4 },
  salarySub: { fontSize: 14, color: 'rgba(255,255,255,0.8)', fontWeight: '500' },
  salaryBadge: { width: 44, height: 44, borderRadius: 13, backgroundColor: 'rgba(255,255,255,0.15)', justifyContent: 'center', alignItems: 'center' },
  salaryAvailLabel: { fontSize: 12, color: 'rgba(255,255,255,0.5)', marginBottom: 6 },
  salaryAmt: { fontSize: 38, fontWeight: '800', color: '#fff' },
  salaryReqBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: '#fff', paddingHorizontal: 18, paddingVertical: 11, borderRadius: 12 },
  salaryReqBtnText: { color: '#111827', fontSize: 14, fontWeight: '700' },
  salaryPill: { flexDirection: 'row', alignItems: 'center', gap: 5, backgroundColor: 'rgba(255,255,255,0.1)', paddingHorizontal: 10, paddingVertical: 5, borderRadius: 20 },
  salaryPillText: { fontSize: 11, fontWeight: '500' },

  /* Section headers */
  sectionRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 },
  sectionTitle: { fontSize: 15, fontWeight: '800', color: '#0f172a' },
  viewAllBtn: { flexDirection: 'row', alignItems: 'center', gap: 3 },
  viewAllText: { fontSize: 13, color: '#374151', fontWeight: '600' },

  /* Quick actions */
  quickGrid: { flexDirection: 'row', gap: 10, marginBottom: 28 },
  quickItem: { flex: 1, alignItems: 'center', gap: 8 },
  quickIcon: { width: 60, height: 60, borderRadius: 18, backgroundColor: '#fff', justifyContent: 'center', alignItems: 'center', borderWidth: 1, borderColor: '#e5e7eb' },
  quickLabel: { fontSize: 11, color: '#64748b', fontWeight: '600' },

  /* Horizontal slider cards */
  sliderCard: { width: SLIDER_CARD_WIDTH, backgroundColor: '#fff', borderRadius: 16, padding: 18, borderWidth: 1, borderColor: '#e5e7eb' },
  sliderIcon: { width: 46, height: 46, borderRadius: 14, justifyContent: 'center', alignItems: 'center' },
  sliderTitle: { fontSize: 15, fontWeight: '700', color: '#0f172a', marginBottom: 3 },
  sliderSub: { fontSize: 12, color: '#94a3b8' },
  sliderAmt: { fontSize: 18, fontWeight: '800', color: '#0f172a', marginBottom: 5 },
  daysBadge: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 8 },
  daysBadgeText: { fontSize: 10, fontWeight: '700' },
  sliderFooter: { flexDirection: 'row', justifyContent: 'space-between', paddingTop: 12, borderTopWidth: 1, borderTopColor: '#f1f5f9' },
  sliderFooterText: { fontSize: 12, color: '#94a3b8' },

  /* Empty states */
  emptyCard: { backgroundColor: '#fff', borderRadius: 16, paddingVertical: 32, paddingHorizontal: 20, alignItems: 'center', marginBottom: 20, borderWidth: 1, borderColor: '#e5e7eb' },
  emptyIconBg: { width: 68, height: 68, borderRadius: 20, backgroundColor: '#f8fafc', justifyContent: 'center', alignItems: 'center', marginBottom: 14 },
  emptyTitle: { fontSize: 15, fontWeight: '700', color: '#0f172a', marginBottom: 6 },
  emptyDesc: { fontSize: 13, color: '#64748b', textAlign: 'center', lineHeight: 18, marginBottom: 16 },
  emptyBtn: { backgroundColor: '#111827', paddingHorizontal: 20, paddingVertical: 10, borderRadius: 10 },
  emptyBtnText: { color: '#fff', fontSize: 13, fontWeight: '700' },

  /* Fixed dark bottom nav */
  bottomNav: { flexDirection: 'row', backgroundColor: '#111827', paddingVertical: 10, paddingHorizontal: 8, borderTopWidth: 1, borderTopColor: '#1f2937' },
  navItem: { flex: 1, alignItems: 'center', gap: 4, paddingVertical: 6 },
  navDot: { position: 'absolute', top: 0, width: 20, height: 3, backgroundColor: '#fff', borderRadius: 2 },
  navText: { fontSize: 10, color: 'rgba(255,255,255,0.4)', fontWeight: '500' },
  navTextActive: { color: '#fff', fontWeight: '700' },
});
