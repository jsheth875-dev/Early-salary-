import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
  SafeAreaView,
  Dimensions,
  RefreshControl,
} from 'react-native';
import { MaterialCommunityIcons, Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import axios from 'axios';
import { format } from 'date-fns';
import AsyncStorage from '@react-native-async-storage/async-storage';

const BACKEND_URL = process.env.EXPO_PUBLIC_BACKEND_URL;

const { width } = Dimensions.get('window');

interface User {
  id: string;
  name: string;
  email: string;
  mobile: string;
  employee_id: string;
  role?: string;
}

interface Voucher {
  id: string;
  name: string;
  icon: string;
  balance: number;
  total: number;
  expiry: string;
  category: string;
  color: string;
  transactions: number;
}

interface EligibilityData {
  eligible: boolean;
  max_advance_amount?: number;
  monthly_salary?: number;
  reason?: string;
}

export default function Dashboard() {
  const [user, setUser] = useState<User | null>(null);
  const [vouchers, setVouchers] = useState<Voucher[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [eligibility, setEligibility] = useState<EligibilityData | null>(null);
  const [expenses, setExpenses] = useState<any[]>([]);

  useEffect(() => {
    loadUserAndData();
  }, []);

  const loadUserAndData = async () => {
    try {
      const userData = await AsyncStorage.getItem('user');
      if (userData) {
        const parsed = JSON.parse(userData);
        setUser(parsed);
        await fetchData(parsed.employee_id);
      } else {
        setLoading(false);
      }
    } catch (error) {
      console.error('Error loading user:', error);
      setLoading(false);
    }
  };

  const initData = async () => {};

  const fetchData = async (empId?: string) => {
    const employeeId = empId || user?.employee_id;
    if (!employeeId) { setLoading(false); return; }
    try {
      const [vouchersRes, eligibilityRes, expensesRes] = await Promise.all([
        axios.get(`${BACKEND_URL}/api/vouchers/${employeeId}`),
        axios.get(`${BACKEND_URL}/api/early-salary/eligibility/${employeeId}`),
        axios.get(`${BACKEND_URL}/api/expenses/${employeeId}`),
      ]);
      
      setVouchers(vouchersRes.data.vouchers || []);
      setEligibility(eligibilityRes.data);
      setExpenses(expensesRes.data.expenses || []);
    } catch (error) {
      console.error('Error fetching data:', error);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  const onRefresh = () => {
    setRefreshing(true);
    fetchData();
  };

  const totalBalance = Array.isArray(vouchers) ? vouchers.reduce((sum, v) => sum + v.balance, 0) : 0;

  const getIconComponent = (iconName: string) => {
    const iconMap: { [key: string]: keyof typeof MaterialCommunityIcons.glyphMap } = {
      coffee: 'coffee',
      car: 'car',
      zap: 'flash',
      home: 'home',
      'shopping-bag': 'shopping',
      gift: 'gift',
    };
    return iconMap[iconName] || 'tag';
  };

  const getDaysLeft = (expiryDate: string) => {
    const today = new Date();
    const expiry = new Date(expiryDate);
    const diff = Math.ceil((expiry.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
    return diff;
  };

  if (loading) {
    return (
      <View style={styles.loadingContainer}>
        <ActivityIndicator size="large" color="#6366f1" />
      </View>
    );
  }

  return (
    <SafeAreaView style={styles.container}>
      <ScrollView
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} />
        }
      >
        {/* Header */}
        <View style={styles.header}>
          <View>
            <Text style={styles.greeting}>Welcome back</Text>
            <Text style={styles.userName}>{user?.name || 'User'}</Text>
            <Text style={styles.userRole}>{user?.email || 'Employee'}</Text>
          </View>
          <View style={styles.headerActions}>
            {(user?.role === 'admin' || user?.role === 'employer') && (
              <TouchableOpacity 
                style={styles.adminButton}
                onPress={() => router.push(user?.role === 'admin' ? '/admin-panel' : '/employer-panel')}
              >
                <Ionicons name="settings" size={20} color="#fff" />
              </TouchableOpacity>
            )}
            <TouchableOpacity style={styles.notificationButton}>
              <Ionicons name="notifications-outline" size={24} color="#1f2937" />
              <View style={styles.notificationBadge}>
                <Text style={styles.notificationCount}>3</Text>
              </View>
            </TouchableOpacity>
          </View>
        </View>

        {/* Early Salary Card - Credit Card Design */}
        <TouchableOpacity
          style={styles.earlySalaryCard}
          onPress={() => router.push('/early-salary-request')}
          activeOpacity={0.9}
        >
          <View style={styles.creditCardInner}>
            <View style={styles.cardContent}>
              <Text style={styles.cardLabel}>EARLY SALARY</Text>
              <Text style={styles.cardSubLabel}>Instant Cash Advance</Text>
              
              <View style={styles.cardAmountSection}>
                <Text style={styles.cardAvailableLabel}>Available Now</Text>
                <Text style={styles.cardAmount}>₹{eligibility?.max_advance_amount?.toLocaleString('en-IN') || '40,000'}</Text>
                <Text style={styles.cardInstantText}>Get paid instantly</Text>
              </View>

              <View style={styles.cardBottom}>
                <View style={styles.cardInfo}>
                  <Text style={styles.cardInfoLabel}>Processing Fee</Text>
                  <Text style={styles.cardInfoValue}>₹499 - ₹999</Text>
                </View>
                <TouchableOpacity 
                  style={styles.cardRequestButton}
                  onPress={(e) => {
                    e.stopPropagation();
                    router.push('/early-salary-request');
                  }}
                >
                  <Text style={styles.cardRequestText}>Request</Text>
                  <Ionicons name="arrow-forward" size={16} color="#000" />
                </TouchableOpacity>
              </View>
            </View>

            {/* Decorative Elements */}
            <View style={styles.cardPattern1} />
            <View style={styles.cardPattern2} />
          </View>
        </TouchableOpacity>

        {/* Quick Actions */}
        <View style={styles.quickActions}>
          <TouchableOpacity style={styles.quickActionItem} onPress={() => router.push('/pay')}>
            <View style={styles.quickActionIcon}>
              <MaterialCommunityIcons name="qrcode-scan" size={24} color="#fff" />
            </View>
            <Text style={styles.quickActionLabel}>Pay</Text>
          </TouchableOpacity>
          
          <TouchableOpacity style={styles.quickActionItem} onPress={() => router.push('/submit-expense')}>
            <View style={styles.quickActionIcon}>
              <MaterialCommunityIcons name="upload" size={24} color="#fff" />
            </View>
            <Text style={styles.quickActionLabel}>Submit</Text>
          </TouchableOpacity>
          
          <TouchableOpacity style={styles.quickActionItem} onPress={() => router.push('/scan')}>
            <View style={styles.quickActionIcon}>
              <MaterialCommunityIcons name="credit-card-scan" size={24} color="#fff" />
            </View>
            <Text style={styles.quickActionLabel}>Scan</Text>
          </TouchableOpacity>
          
          <TouchableOpacity style={styles.quickActionItem} onPress={() => router.push('/early-salary-history')}>
            <View style={styles.quickActionIcon}>
              <MaterialCommunityIcons name="history" size={24} color="#fff" />
            </View>
            <Text style={styles.quickActionLabel}>History</Text>
          </TouchableOpacity>
        </View>

        {/* My Vouchers */}
        <View style={styles.section}>
          <View style={styles.sectionHeader}>
            <Text style={styles.sectionTitle}>My Vouchers</Text>
            <TouchableOpacity>
              <Text style={styles.viewAll}>View All →</Text>
            </TouchableOpacity>
          </View>

          {vouchers.map((voucher) => {
            const daysLeft = getDaysLeft(voucher.expiry);

            return (
              <TouchableOpacity
                key={voucher.id}
                style={styles.voucherCard}
                onPress={() => router.push({ pathname: '/voucher-detail', params: { id: voucher.id } })}
                activeOpacity={0.7}
              >
                <View style={styles.voucherRow}>
                  <View style={styles.voucherLeft}>
                    <View style={styles.voucherIconContainer}>
                      <MaterialCommunityIcons
                        name={getIconComponent(voucher.icon) as any}
                        size={24}
                        color="#1f2937"
                      />
                    </View>
                    <View style={styles.voucherDetails}>
                      <Text style={styles.voucherName}>{voucher.name}</Text>
                      <Text style={styles.voucherTransactions}>{voucher.transactions} transactions</Text>
                    </View>
                  </View>
                  <View style={styles.voucherRight}>
                    <Text style={styles.voucherBalance}>₹{voucher.balance.toLocaleString('en-IN')}</Text>
                    <Text style={styles.voucherTotal}>of ₹{voucher.total.toLocaleString('en-IN')}</Text>
                  </View>
                </View>
                
                <View style={styles.voucherFooter}>
                  <Text style={styles.voucherExpiry}>{daysLeft} days left</Text>
                  <TouchableOpacity style={styles.useNowButton}>
                    <Text style={styles.useNowText}>Use Now</Text>
                  </TouchableOpacity>
                </View>
              </TouchableOpacity>
            );
          })}
        </View>

        {/* My Expenses */}
        <View style={styles.section}>
          <View style={styles.sectionHeader}>
            <Text style={styles.sectionTitle}>My Expenses</Text>
            <TouchableOpacity onPress={() => router.push('/expense-history')}>
              <Text style={styles.viewAll}>View All</Text>
            </TouchableOpacity>
          </View>

          {expenses.length === 0 ? (
            <View style={styles.emptyExpenses}>
              <MaterialCommunityIcons name="receipt" size={36} color="#94a3b8" />
              <Text style={styles.emptyText}>No expenses submitted yet</Text>
              <TouchableOpacity style={styles.submitExpenseBtn} onPress={() => router.push('/submit-expense')}>
                <Text style={styles.submitExpenseBtnText}>Submit Expense</Text>
              </TouchableOpacity>
            </View>
          ) : (
            expenses.slice(0, 3).map((exp) => (
              <View key={exp.id} style={styles.expenseCard} data-testid={`expense-${exp.id}`}>
                <View style={styles.expenseLeft}>
                  <View style={[styles.expenseIcon, { backgroundColor: exp.status === 'approved' ? '#dcfce7' : exp.status === 'rejected' ? '#fee2e2' : '#fef3c7' }]}>
                    <MaterialCommunityIcons
                      name={exp.status === 'approved' ? 'check-circle' : exp.status === 'rejected' ? 'close-circle' : 'clock-outline'}
                      size={20}
                      color={exp.status === 'approved' ? '#16a34a' : exp.status === 'rejected' ? '#dc2626' : '#d97706'}
                    />
                  </View>
                  <View>
                    <Text style={styles.expenseTitle}>{exp.category || 'Expense'}</Text>
                    <Text style={styles.expenseDesc}>{exp.description || '-'}</Text>
                    <Text style={styles.expenseDate}>{exp.submitted_at ? new Date(exp.submitted_at).toLocaleDateString() : '-'}</Text>
                  </View>
                </View>
                <View style={styles.expenseRight}>
                  <Text style={styles.expenseAmount}>₹{(exp.amount || 0).toLocaleString()}</Text>
                  <View style={[styles.expenseStatus, { backgroundColor: exp.status === 'approved' ? '#dcfce7' : exp.status === 'rejected' ? '#fee2e2' : '#fef3c7' }]}>
                    <Text style={[styles.expenseStatusText, { color: exp.status === 'approved' ? '#16a34a' : exp.status === 'rejected' ? '#dc2626' : '#d97706' }]}>
                      {(exp.status || 'pending').toUpperCase()}
                    </Text>
                  </View>
                </View>
              </View>
            ))
          )}
        </View>

        {/* Bottom Padding */}
        <View style={{ height: 100 }} />
      </ScrollView>

      {/* Bottom Navigation */}
      <View style={styles.bottomNav} pointerEvents="box-none">
        <TouchableOpacity 
          style={styles.navItem} 
          onPress={() => {}}
          activeOpacity={0.7}
        >
          <Ionicons name="home" size={22} color="#0f172a" />
          <Text style={[styles.navText, styles.navTextActive]}>Home</Text>
        </TouchableOpacity>
        <TouchableOpacity 
          style={styles.navItem} 
          onPress={() => router.push('/wallet')}
          activeOpacity={0.7}
        >
          <Ionicons name="wallet-outline" size={22} color="#94a3b8" />
          <Text style={styles.navText}>Wallet</Text>
        </TouchableOpacity>
        <TouchableOpacity 
          style={styles.navItem} 
          onPress={() => router.push('/vouchers')}
          activeOpacity={0.7}
        >
          <Ionicons name="card-outline" size={22} color="#94a3b8" />
          <Text style={styles.navText}>Vouchers</Text>
        </TouchableOpacity>
        <TouchableOpacity 
          style={styles.navItem} 
          onPress={() => router.push('/early-salary-history')}
          activeOpacity={0.7}
        >
          <Ionicons name="time-outline" size={22} color="#94a3b8" />
          <Text style={styles.navText}>History</Text>
        </TouchableOpacity>
        <TouchableOpacity 
          style={styles.navItem} 
          onPress={() => router.push('/profile')}
          activeOpacity={0.7}
        >
          <Ionicons name="person-outline" size={22} color="#94a3b8" />
          <Text style={styles.navText}>Profile</Text>
        </TouchableOpacity>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#FFFFFF',
  },
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
  },
  
  // Header
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    paddingHorizontal: 20,
    paddingTop: 16,
    paddingBottom: 20,
    backgroundColor: '#FBBF24',
    borderBottomWidth: 2,
    borderBottomColor: '#000000',
  },
  greeting: {
    fontSize: 14,
    color: '#525252',
    marginBottom: 4,
  },
  userName: {
    fontSize: 24,
    fontWeight: '700',
    color: '#000000',
    marginBottom: 2,
  },
  userRole: {
    fontSize: 13,
    color: '#525252',
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  adminButton: {
    backgroundColor: '#000000',
    padding: 10,
    borderRadius: 12,
  },
  notificationButton: {
    position: 'relative',
    padding: 8,
  },
  notificationBadge: {
    position: 'absolute',
    top: 6,
    right: 6,
    backgroundColor: '#ef4444',
    width: 18,
    height: 18,
    borderRadius: 9,
    justifyContent: 'center',
    alignItems: 'center',
  },
  notificationCount: {
    color: '#fff',
    fontSize: 11,
    fontWeight: '700',
  },
  
  // Early Salary Card - Black & Yellow Design
  earlySalaryCard: {
    marginHorizontal: 20,
    marginBottom: 20,
    marginTop: 20,
    borderRadius: 16,
    overflow: 'hidden',
    borderWidth: 3,
    borderColor: '#FBBF24',
  },
  creditCardInner: {
    backgroundColor: '#000000',
    padding: 24,
    minHeight: 200,
    position: 'relative',
  },
  cardContent: {
    flex: 1,
  },
  cardLabel: {
    fontSize: 11,
    color: '#FBBF24',
    letterSpacing: 2,
    fontWeight: '600',
    marginBottom: 4,
  },
  cardSubLabel: {
    fontSize: 13,
    color: 'rgba(255, 255, 255, 0.5)',
    marginBottom: 20,
  },
  cardAmountSection: {
    marginBottom: 24,
  },
  cardAvailableLabel: {
    fontSize: 12,
    color: '#FBBF24',
    marginBottom: 6,
  },
  cardAmount: {
    fontSize: 36,
    fontWeight: '700',
    color: '#FBBF24',
    letterSpacing: 1,
    marginBottom: 6,
  },
  cardInstantText: {
    fontSize: 13,
    color: '#FBBF24',
    fontWeight: '500',
  },
  cardBottom: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  cardInfo: {
    flex: 1,
  },
  cardInfoLabel: {
    fontSize: 11,
    color: 'rgba(251, 191, 36, 0.6)',
    marginBottom: 4,
  },
  cardInfoValue: {
    fontSize: 13,
    fontWeight: '600',
    color: '#FBBF24',
  },
  cardRequestButton: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FBBF24',
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderRadius: 8,
    gap: 6,
  },
  cardRequestText: {
    color: '#000',
    fontSize: 14,
    fontWeight: '700',
  },
  cardPattern1: {
    position: 'absolute',
    width: 200,
    height: 200,
    borderRadius: 100,
    backgroundColor: 'rgba(251, 191, 36, 0.1)',
    right: -60,
    top: -60,
  },
  cardPattern2: {
    position: 'absolute',
    width: 150,
    height: 150,
    borderRadius: 75,
    backgroundColor: 'rgba(251, 191, 36, 0.05)',
    right: 20,
    bottom: -40,
  },
  
  // Quick Actions
  quickActions: {
    flexDirection: 'row',
    paddingHorizontal: 20,
    marginBottom: 24,
    gap: 16,
  },
  quickActionItem: {
    flex: 1,
    alignItems: 'center',
    gap: 8,
  },
  quickActionIcon: {
    width: 56,
    height: 56,
    borderRadius: 16,
    backgroundColor: '#FBBF24',
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 2,
    borderColor: '#000000',
  },
  quickActionLabel: {
    fontSize: 12,
    color: '#000000',
    fontWeight: '500',
  },
  
  // Section
  section: {
    paddingHorizontal: 20,
  },
  sectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 16,
  },
  sectionTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: '#000000',
  },
  viewAll: {
    fontSize: 13,
    color: '#525252',
    fontWeight: '500',
  },
  
  // Voucher Card
  voucherCard: {
    backgroundColor: '#FFFFFF',
    padding: 16,
    borderRadius: 12,
    marginBottom: 12,
    borderWidth: 2,
    borderColor: '#000000',
  },
  voucherRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 12,
  },
  voucherLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
  },
  voucherIconContainer: {
    width: 40,
    height: 40,
    borderRadius: 10,
    backgroundColor: '#FEF3C7',
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 12,
    borderWidth: 1,
    borderColor: '#000000',
  },
  voucherDetails: {
    flex: 1,
  },
  voucherName: {
    fontSize: 15,
    fontWeight: '600',
    color: '#000000',
    marginBottom: 4,
  },
  voucherTransactions: {
    fontSize: 12,
    color: '#525252',
  },
  voucherRight: {
    alignItems: 'flex-end',
  },
  voucherBalance: {
    fontSize: 18,
    fontWeight: '700',
    color: '#000000',
    marginBottom: 2,
  },
  voucherTotal: {
    fontSize: 12,
    color: '#525252',
  },
  voucherFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: '#E5E5E5',
  },
  voucherExpiry: {
    fontSize: 12,
    color: '#525252',
  },
  useNowButton: {
    paddingHorizontal: 16,
    paddingVertical: 6,
    borderRadius: 6,
    backgroundColor: '#FBBF24',
    borderWidth: 1,
    borderColor: '#000000',
  },
  useNowText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#000000',
  },
  
  // Bottom Navigation
  bottomNav: {
    flexDirection: 'row',
    backgroundColor: '#000000',
    paddingVertical: 12,
    paddingHorizontal: 8,
    borderTopWidth: 3,
    borderTopColor: '#FBBF24',
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    zIndex: 1000,
    elevation: 10,
  },
  navItem: {
    flex: 1,
    alignItems: 'center',
    gap: 6,
    paddingVertical: 8,
  },
  navText: {
    fontSize: 11,
    color: '#737373',
    fontWeight: '500',
  },
  navTextActive: {
    color: '#FBBF24',
    fontWeight: '600',
  },
  // Expense styles
  emptyExpenses: {
    alignItems: 'center',
    paddingVertical: 24,
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    borderWidth: 2,
    borderColor: '#000000',
  },
  emptyText: {
    fontSize: 14,
    color: '#737373',
    marginTop: 8,
    marginBottom: 12,
  },
  submitExpenseBtn: {
    backgroundColor: '#FBBF24',
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderRadius: 8,
    borderWidth: 2,
    borderColor: '#000000',
  },
  submitExpenseBtnText: {
    color: '#000000',
    fontSize: 13,
    fontWeight: '600',
  },
  expenseCard: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    padding: 14,
    marginBottom: 8,
    borderWidth: 2,
    borderColor: '#000000',
  },
  expenseLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    flex: 1,
  },
  expenseIcon: {
    width: 40,
    height: 40,
    borderRadius: 10,
    justifyContent: 'center',
    alignItems: 'center',
  },
  expenseTitle: {
    fontSize: 14,
    fontWeight: '600',
    color: '#000000',
    textTransform: 'capitalize',
  },
  expenseDesc: {
    fontSize: 12,
    color: '#525252',
    marginTop: 2,
  },
  expenseDate: {
    fontSize: 11,
    color: '#737373',
    marginTop: 2,
  },
  expenseRight: {
    alignItems: 'flex-end',
  },
  expenseAmount: {
    fontSize: 15,
    fontWeight: '700',
    color: '#000000',
  },
  expenseStatus: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
    marginTop: 4,
  },
  expenseStatusText: {
    fontSize: 10,
    fontWeight: '600',
  },
});
