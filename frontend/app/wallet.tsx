import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
  Image,
  Dimensions,
} from 'react-native';
import MobileSafeScreen from '../components/MobileSafeScreen';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { router } from 'expo-router';
import AsyncStorage from '@react-native-async-storage/async-storage';
import axios from 'axios';
import { LinearGradient } from 'expo-linear-gradient';

import { BACKEND_URL } from "../constants";
import { useAppTheme } from '../theme';

const { width } = Dimensions.get('window');
const IS_NARROW = width < 390;
const walletArt = require('../assets/images/early-salary-wallet.png');
const SECURITY_PREF_KEY = 'security_privacy_preferences';

const formatMoney = (value: number) => `₹${(value || 0).toLocaleString('en-IN')}`;

const formatDate = (value?: string) => {
  if (!value) return '-';
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return value;
  return parsed.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
};

export default function Wallet() {
  const { colors } = useAppTheme();
  const [loading, setLoading] = useState(true);
  const [approvedExpenses, setApprovedExpenses] = useState<any[]>([]);
  const [walletData, setWalletData] = useState<any>(null);
  const [walletBalance, setWalletBalance] = useState(0);
  const [reimbursementEnabled, setReimbursementEnabled] = useState(true);
  const [hideBalance, setHideBalance] = useState(false);

  useEffect(() => {
    loadUserAndExpenses();
  }, []);

  const loadUserAndExpenses = async () => {
    try {
      const userData = await AsyncStorage.getItem('user');
      const prefs = JSON.parse((await AsyncStorage.getItem(SECURITY_PREF_KEY)) || '{}');
      setHideBalance(prefs.hideBalance === true);
      if (userData) {
        const parsed = JSON.parse(userData);
        const employeeRes = await axios.get(`${BACKEND_URL}/api/employee/${parsed.employee_id}`).catch(() => ({ data: parsed }));
        const canUseReimbursement = employeeRes.data?.product_access?.reimbursement !== false;
        setReimbursementEnabled(canUseReimbursement);
        const [res, balanceRes] = await Promise.all([
          canUseReimbursement ? axios.get(`${BACKEND_URL}/api/expenses/${parsed.employee_id}`) : Promise.resolve({ data: { expenses: [] } }),
          axios.get(`${BACKEND_URL}/api/wallet/balance/${parsed.employee_id}`),
        ]);
        const allExpenses = res.data.expenses || [];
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

  if (loading) {
    return (
      <MobileSafeScreen style={[styles.container, { backgroundColor: colors.background }]}>
        <View style={styles.loader}>
          <ActivityIndicator size="large" color={colors.primary} />
        </View>
      </MobileSafeScreen>
    );
  }

  return (
    <MobileSafeScreen style={[styles.container, { backgroundColor: colors.background }]}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => router.replace('/dashboard')} style={styles.roundButton}>
          <Ionicons name="arrow-back" size={20} color="#0f172a" />
        </TouchableOpacity>
        <View style={styles.headerCopy}>
          <Text style={styles.headerTitle}>My Wallet</Text>
          <Text style={styles.headerSubtitle}>Manage your balance & expenses</Text>
        </View>
        <TouchableOpacity style={styles.helpButton}>
          <Ionicons name="help-circle-outline" size={21} color="#0f172a" />
        </TouchableOpacity>
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.scrollContent}>
        <LinearGradient
          colors={['#2f80ed', '#6466f1', '#5b48ee']}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={styles.balanceCard}
        >
          <View style={styles.heroGlow} />
          <MaterialCommunityIcons name="star-four-points" size={18} color="rgba(255,255,255,0.75)" style={styles.heroSparkle} />
          <Image source={walletArt} style={styles.walletImage} />

          <View style={styles.approvedPill}>
            <Ionicons name="checkmark-circle" size={14} color="#22c55e" />
            <Text style={styles.approvedPillText}>Approved Balance</Text>
          </View>

          <Text style={styles.balanceLabel}>Total Available</Text>
          <Text style={styles.balanceAmount}>{hideBalance ? '••••' : formatMoney(walletBalance)}</Text>
          <Text style={styles.balanceSubtext} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.72}>
            From {approvedExpenses.length} approved expense(s) + {walletData?.topups_count || 0} top-up(s)
          </Text>

          <TouchableOpacity
            style={styles.withdrawPanel}
            onPress={() => router.push('/withdraw')}
            data-testid="withdraw-btn"
            activeOpacity={0.85}
          >
            <View style={styles.withdrawIcon}>
              <MaterialCommunityIcons name="bank" size={22} color="#4f46e5" />
            </View>
            <View style={styles.withdrawCopy}>
              <Text style={styles.withdrawTitle}>Withdraw to Bank</Text>
              <Text style={styles.withdrawSubtitle} numberOfLines={1}>Transfer money to your registered bank account</Text>
            </View>
            <Ionicons name="chevron-forward" size={19} color="#0f172a" />
          </TouchableOpacity>
        </LinearGradient>

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Quick Actions</Text>
          <View style={styles.actionsGrid}>
            {[
              ...(reimbursementEnabled ? [{ label: 'Submit', sub: 'New Expense', icon: 'receipt-text', bg: '#ede9fe', color: '#4f46e5', route: '/submit-expense' }] : []),
              { label: 'Add Fund', sub: 'Top-up Wallet', icon: 'plus-circle', bg: '#dcfce7', color: '#16a34a', route: '/add-fund' },
              ...(reimbursementEnabled ? [{ label: 'History', sub: 'View Transactions', icon: 'clock-time-three', bg: '#dbeafe', color: '#2563eb', route: '/expense-history' }] : []),
              { label: 'Withdraw', sub: 'To Bank Account', icon: 'wallet', bg: '#ffedd5', color: '#f97316', route: '/withdraw' },
            ].map(item => (
              <TouchableOpacity key={item.label} style={styles.actionCard} onPress={() => router.push(item.route as any)} activeOpacity={0.78}>
                <View style={[styles.actionIcon, { backgroundColor: item.bg }]}>
                  <MaterialCommunityIcons name={item.icon as any} size={20} color={item.color} />
                </View>
                <Text style={styles.actionLabel} numberOfLines={1}>{item.label}</Text>
                <Text style={styles.actionSub} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.72}>{item.sub}</Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>

        <View style={styles.section}>
          <View style={styles.sectionHeader}>
            <Text style={styles.sectionTitle}>Approved Expenses</Text>
            <TouchableOpacity onPress={() => router.push('/expense-history')} style={styles.viewAllRow}>
              <Text style={styles.viewAll}>View All</Text>
              <Ionicons name="chevron-forward" size={13} color="#2563eb" />
            </TouchableOpacity>
          </View>

          {approvedExpenses.length === 0 ? (
            <View style={styles.emptyState}>
              <Ionicons name="wallet-outline" size={38} color="#94a3b8" />
              <Text style={styles.emptyText}>No approved expenses yet</Text>
              <Text style={styles.emptySubtext}>Submit expenses for approval to see them here</Text>
            </View>
          ) : (
            approvedExpenses.slice(0, 5).map((exp, index) => (
              <TouchableOpacity key={exp.id || index} style={styles.transactionCard} onPress={() => router.push('/expense-history')} activeOpacity={0.8}>
                <View style={styles.transactionIconWrap}>
                  <View style={styles.transactionIcon}>
                    <MaterialCommunityIcons name="briefcase" size={19} color="#4f46e5" />
                  </View>
                  <View style={styles.checkDot}>
                    <Ionicons name="checkmark" size={9} color="#fff" />
                  </View>
                </View>
                <View style={styles.transactionInfo}>
                  <Text style={styles.transactionName} numberOfLines={1}>{exp.category || 'Expense'}</Text>
                  <View style={styles.transactionMetaRow}>
                    <Text style={styles.transactionDate}>{formatDate(exp.submitted_at)}</Text>
                    <Text style={styles.approvedBadge}>Approved</Text>
                  </View>
                </View>
                <Text style={styles.transactionAmount}>+{hideBalance ? '••••' : formatMoney(exp.amount || 0)}</Text>
                <Ionicons name="chevron-forward" size={17} color="#0f172a" />
              </TouchableOpacity>
            ))
          )}
        </View>

        <TouchableOpacity style={styles.securityCard} activeOpacity={0.82}>
          <View style={styles.securityIcon}>
            <MaterialCommunityIcons name="shield-check-outline" size={21} color="#2563eb" />
          </View>
          <View style={styles.securityCopy}>
            <Text style={styles.securityTitle}>Safe & Secure</Text>
            <Text style={styles.securityText}>Your transactions and data are protected with bank-level security.</Text>
          </View>
          <Ionicons name="chevron-forward" size={18} color="#0f172a" />
        </TouchableOpacity>

        <View style={{ height: 28 }} />
      </ScrollView>
    </MobileSafeScreen>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#f8fafc',
  },
  loader: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 12,
    backgroundColor: '#fff',
  },
  roundButton: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: '#e5e7eb',
    justifyContent: 'center',
    alignItems: 'center',
  },
  headerCopy: {
    flex: 1,
    marginLeft: 12,
  },
  headerTitle: {
    fontSize: 20,
    fontWeight: '400',
    color: '#0f172a',
  },
  headerSubtitle: {
    fontSize: 11,
    color: '#64748b',
    marginTop: 2,
    fontWeight: '400',
  },
  helpButton: {
    width: 32,
    height: 32,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#0f172a',
    justifyContent: 'center',
    alignItems: 'center',
  },
  scrollContent: {
    paddingBottom: 16,
  },
  balanceCard: {
    marginHorizontal: 10,
    marginTop: 6,
    borderRadius: 18,
    paddingHorizontal: 20,
    paddingTop: 18,
    paddingBottom: 18,
    minHeight: IS_NARROW ? 216 : 226,
    overflow: 'hidden',
    shadowColor: '#4f46e5',
    shadowOpacity: 0.22,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 12 },
    elevation: 8,
  },
  heroGlow: {
    position: 'absolute',
    right: -34,
    top: -22,
    width: 190,
    height: 190,
    borderRadius: 95,
    backgroundColor: 'rgba(255,255,255,0.13)',
  },
  heroSparkle: {
    position: 'absolute',
    right: 126,
    top: 52,
  },
  walletImage: {
    position: 'absolute',
    right: IS_NARROW ? 12 : 20,
    top: 36,
    width: IS_NARROW ? 106 : 124,
    height: IS_NARROW ? 98 : 114,
    resizeMode: 'contain',
  },
  approvedPill: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#fff',
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 6,
    marginBottom: 15,
  },
  approvedPillText: {
    color: '#4f46e5',
    fontSize: 12,
    fontWeight: '400',
  },
  balanceLabel: {
    color: '#eef6ff',
    fontSize: 12,
    fontWeight: '400',
    marginBottom: 7,
  },
  balanceAmount: {
    color: '#fff',
    fontSize: IS_NARROW ? 35 : 40,
    lineHeight: IS_NARROW ? 41 : 46,
    fontWeight: '400',
  },
  balanceSubtext: {
    color: '#dbeafe',
    fontSize: 11,
    fontWeight: '400',
    maxWidth: IS_NARROW ? 210 : 238,
  },
  withdrawPanel: {
    marginTop: 18,
    minHeight: 64,
    backgroundColor: '#fff',
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 12,
    flexDirection: 'row',
    alignItems: 'center',
  },
  withdrawIcon: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: '#eef2ff',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  withdrawCopy: {
    flex: 1,
    minWidth: 0,
  },
  withdrawTitle: {
    fontSize: 14,
    fontWeight: '400',
    color: '#0f172a',
    marginBottom: 3,
  },
  withdrawSubtitle: {
    fontSize: 10,
    color: '#64748b',
    fontWeight: '400',
  },
  section: {
    marginTop: 22,
    paddingHorizontal: 10,
  },
  sectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  sectionTitle: {
    fontSize: 15,
    fontWeight: '400',
    color: '#0f172a',
  },
  viewAllRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  viewAll: {
    fontSize: 12,
    color: '#2563eb',
    fontWeight: '400',
  },
  actionsGrid: {
    flexDirection: 'row',
    gap: 8,
  },
  actionCard: {
    flex: 1,
    minWidth: 0,
    backgroundColor: '#fff',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#eef2f7',
    paddingVertical: 14,
    paddingHorizontal: 5,
    alignItems: 'center',
  },
  actionIcon: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 9,
  },
  actionLabel: {
    fontSize: 11,
    fontWeight: '400',
    color: '#0f172a',
    marginBottom: 3,
  },
  actionSub: {
    fontSize: 8,
    color: '#64748b',
    fontWeight: '400',
    textAlign: 'center',
  },
  transactionCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#fff',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#eef2f7',
    paddingHorizontal: 14,
    paddingVertical: 13,
    marginBottom: 12,
    shadowColor: '#64748b',
    shadowOpacity: 0.06,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 7 },
    elevation: 2,
  },
  transactionIconWrap: {
    width: 44,
    height: 44,
    marginRight: 12,
    position: 'relative',
  },
  transactionIcon: {
    width: 44,
    height: 44,
    borderRadius: 14,
    backgroundColor: '#eef2ff',
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkDot: {
    position: 'absolute',
    top: -2,
    right: -2,
    width: 16,
    height: 16,
    borderRadius: 8,
    backgroundColor: '#22c55e',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: '#fff',
  },
  transactionInfo: {
    flex: 1,
    minWidth: 0,
  },
  transactionName: {
    fontSize: 13,
    fontWeight: '400',
    color: '#0f172a',
    marginBottom: 7,
  },
  transactionMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  transactionDate: {
    fontSize: 11,
    color: '#64748b',
    fontWeight: '400',
  },
  approvedBadge: {
    overflow: 'hidden',
    borderRadius: 7,
    backgroundColor: '#dcfce7',
    color: '#16a34a',
    fontSize: 9,
    fontWeight: '400',
    paddingHorizontal: 7,
    paddingVertical: 3,
  },
  transactionAmount: {
    color: '#2563eb',
    fontSize: 14,
    fontWeight: '400',
    marginLeft: 8,
    marginRight: 4,
  },
  emptyState: {
    alignItems: 'center',
    paddingVertical: 34,
    backgroundColor: '#fff',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#eef2f7',
  },
  emptyText: {
    fontSize: 15,
    fontWeight: '400',
    color: '#0f172a',
    marginTop: 14,
  },
  emptySubtext: {
    fontSize: 12,
    color: '#94a3b8',
    marginTop: 5,
    textAlign: 'center',
  },
  securityCard: {
    marginHorizontal: 10,
    marginTop: 14,
    backgroundColor: '#f8fbff',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#eef2f7',
    padding: 15,
    flexDirection: 'row',
    alignItems: 'center',
  },
  securityIcon: {
    width: 42,
    height: 42,
    borderRadius: 14,
    backgroundColor: '#eaf2ff',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  securityCopy: {
    flex: 1,
    minWidth: 0,
  },
  securityTitle: {
    fontSize: 13,
    fontWeight: '400',
    color: '#0f172a',
    marginBottom: 3,
  },
  securityText: {
    fontSize: 10,
    lineHeight: 14,
    color: '#64748b',
    fontWeight: '400',
  },
});
