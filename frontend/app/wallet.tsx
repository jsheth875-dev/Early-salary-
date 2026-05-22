import React, { useState, useEffect } from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, SafeAreaView, ActivityIndicator } from 'react-native';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { router } from 'expo-router';
import AsyncStorage from '@react-native-async-storage/async-storage';
import axios from 'axios';

import { BACKEND_URL } from "../constants";

export default function Wallet() {
  const [loading, setLoading] = useState(true);
  const [approvedExpenses, setApprovedExpenses] = useState<any[]>([]);
  const [walletBalance, setWalletBalance] = useState(0);

  useEffect(() => { loadData(); }, []);

  const loadData = async () => {
    try {
      const ud = await AsyncStorage.getItem('user');
      if (ud) {
        const p = JSON.parse(ud);
        const res = await axios.get(`${BACKEND_URL}/api/expenses/${p.employee_id}`);
        const approved = (res.data.expenses || []).filter((e: any) => e.status === 'approved');
        setApprovedExpenses(approved);
        setWalletBalance(approved.reduce((s: number, e: any) => s + (e.amount || 0), 0));
      }
    } catch {} finally { setLoading(false); }
  };

  if (loading) return <View style={s.loader}><ActivityIndicator size="large" color="#111827" /></View>;

  const actions = [
    { icon: 'add-circle-outline', label: 'Submit', color: '#64748b', route: '/submit-expense' },
    { icon: 'arrow-up-circle-outline', label: 'Withdraw', color: '#16a34a', route: '/withdraw' },
    { icon: 'list-outline', label: 'History', color: '#d97706', route: '/expense-history' },
    { icon: 'time-outline', label: 'Withdrawals', color: '#64748b', route: '/withdrawal-history' },
  ];

  return (
    <SafeAreaView style={s.container}>
      <ScrollView showsVerticalScrollIndicator={false}>
        {/* Balance Card */}
        <View style={s.balanceCard}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', width: '100%', marginBottom: 24 }}>
            <TouchableOpacity onPress={() => router.back()} style={s.backBtn}>
              <Ionicons name="arrow-back" size={22} color="#fff" />
            </TouchableOpacity>
            <Text style={{ fontSize: 17, fontWeight: '700', color: '#fff' }}>My Wallet</Text>
            <View style={{ width: 38 }} />
          </View>
          <View style={s.walletIcon}><MaterialCommunityIcons name="wallet" size={28} color="#fff" /></View>
          <Text style={s.balLabel}>Approved Balance</Text>
          <Text style={s.balAmt}>â‚¹{walletBalance.toLocaleString('en-IN')}</Text>
          <Text style={s.balSub}>From {approvedExpenses.length} approved expense{approvedExpenses.length !== 1 ? 's' : ''}</Text>
          <TouchableOpacity style={s.withdrawBtn} onPress={() => router.push('/withdraw')}>
            <Ionicons name="arrow-up-circle" size={18} color="#fff" />
            <Text style={s.withdrawText}>Withdraw to Bank</Text>
          </TouchableOpacity>
        </View>

        <View style={s.body}>
          <Text style={s.sectionTitle}>Quick Actions</Text>
          <View style={{ flexDirection: 'row', gap: 12, marginBottom: 24 }}>
            {actions.map(a => (
              <TouchableOpacity key={a.label} style={s.actionItem} onPress={() => router.push(a.route as any)} activeOpacity={0.75}>
                <View style={s.actionIcon}>
                  <Ionicons name={a.icon as any} size={24} color={a.color} />
                </View>
                <Text style={s.actionLabel}>{a.label}</Text>
              </TouchableOpacity>
            ))}
          </View>

          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
            <Text style={s.sectionTitle}>Approved Expenses</Text>
            <TouchableOpacity onPress={() => router.push('/expense-history')} style={{ flexDirection: 'row', alignItems: 'center', gap: 3 }}>
              <Text style={{ fontSize: 13, color: '#374151', fontWeight: '600' }}>View All</Text>
              <Ionicons name="chevron-forward" size={14} color="#374151" />
            </TouchableOpacity>
          </View>

          {approvedExpenses.length === 0 ? (
            <View style={s.emptyCard}>
              <View style={s.emptyIcon}><MaterialCommunityIcons name="wallet-outline" size={36} color="#94a3b8" /></View>
              <Text style={s.emptyTitle}>No approved expenses yet</Text>
              <Text style={s.emptySub}>Submit expense claims for your employer to approve</Text>
              <TouchableOpacity style={s.emptyBtn} onPress={() => router.push('/submit-expense')}>
                <Text style={s.emptyBtnText}>Submit Expense</Text>
              </TouchableOpacity>
            </View>
          ) : (
            approvedExpenses.slice(0, 6).map((exp, i) => (
              <View key={exp.id || i} style={s.txCard}>
                <View style={s.txIcon}><Ionicons name="checkmark-circle" size={20} color="#16a34a" /></View>
                <View style={{ flex: 1 }}>
                  <Text style={s.txName}>{exp.category ? exp.category.charAt(0).toUpperCase() + exp.category.slice(1) : 'Expense'}</Text>
                  <Text style={s.txDate}>{exp.submitted_at ? new Date(exp.submitted_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : 'â€”'}</Text>
                </View>
                <View style={s.txAmtBg}><Text style={s.txAmt}>+â‚¹{(exp.amount || 0).toLocaleString('en-IN')}</Text></View>
              </View>
            ))
          )}
        </View>
        <View style={{ height: 40 }} />
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#f1f5f9' },
  loader: { flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: '#f1f5f9' },

  balanceCard: { paddingTop: 20, paddingBottom: 32, paddingHorizontal: 24, backgroundColor: '#111827', alignItems: 'center' },
  backBtn: { width: 38, height: 38, borderRadius: 12, backgroundColor: 'rgba(255,255,255,0.18)', justifyContent: 'center', alignItems: 'center' },
  walletIcon: { width: 60, height: 60, borderRadius: 18, backgroundColor: 'rgba(255,255,255,0.15)', justifyContent: 'center', alignItems: 'center', marginBottom: 12, borderWidth: 1.5, borderColor: 'rgba(255,255,255,0.2)' },
  balLabel: { fontSize: 13, color: 'rgba(255,255,255,0.6)', marginBottom: 8, fontWeight: '500' },
  balAmt: { fontSize: 44, fontWeight: '800', color: '#fff', letterSpacing: 0.5, marginBottom: 4 },
  balSub: { fontSize: 12, color: 'rgba(255,255,255,0.5)', marginBottom: 24 },
  withdrawBtn: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: 'rgba(255,255,255,0.15)', paddingHorizontal: 24, paddingVertical: 12, borderRadius: 12, borderWidth: 1, borderColor: 'rgba(255,255,255,0.25)' },
  withdrawText: { fontSize: 15, fontWeight: '700', color: '#fff' },

  body: { paddingHorizontal: 16, paddingTop: 20 },
  sectionTitle: { fontSize: 15, fontWeight: '800', color: '#0f172a', marginBottom: 12 },

  actionItem: { flex: 1, alignItems: 'center', gap: 8 },
  actionIcon: { width: 56, height: 56, borderRadius: 16, backgroundColor: '#fff', justifyContent: 'center', alignItems: 'center', borderWidth: 1, borderColor: '#e5e7eb' },
  actionLabel: { fontSize: 12, color: '#64748b', fontWeight: '600' },

  txCard: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: '#fff', borderRadius: 12, padding: 14, marginBottom: 8, borderWidth: 1, borderColor: '#e5e7eb' },
  txIcon: { width: 42, height: 42, borderRadius: 12, backgroundColor: '#dcfce7', justifyContent: 'center', alignItems: 'center' },
  txName: { fontSize: 14, fontWeight: '700', color: '#0f172a', marginBottom: 3 },
  txDate: { fontSize: 12, color: '#94a3b8' },
  txAmtBg: { backgroundColor: '#dcfce7', paddingHorizontal: 10, paddingVertical: 5, borderRadius: 8, borderWidth: 1, borderColor: '#bbf7d0' },
  txAmt: { fontSize: 13, fontWeight: '700', color: '#16a34a' },

  emptyCard: { backgroundColor: '#fff', borderRadius: 16, padding: 32, alignItems: 'center', borderWidth: 1, borderColor: '#e5e7eb' },
  emptyIcon: { width: 68, height: 68, borderRadius: 20, backgroundColor: '#f8fafc', justifyContent: 'center', alignItems: 'center', marginBottom: 14 },
  emptyTitle: { fontSize: 16, fontWeight: '700', color: '#0f172a', marginBottom: 6 },
  emptySub: { fontSize: 13, color: '#64748b', textAlign: 'center', lineHeight: 20, marginBottom: 20 },
  emptyBtn: { backgroundColor: '#111827', paddingHorizontal: 24, paddingVertical: 12, borderRadius: 10 },
  emptyBtnText: { fontSize: 14, fontWeight: '700', color: '#fff' },
});
