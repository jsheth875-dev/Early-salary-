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

const BACKEND_URL = process.env.EXPO_PUBLIC_BACKEND_URL;
const EMPLOYEE_ID = 'emp_001';

const { width } = Dimensions.get('window');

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
  const [vouchers, setVouchers] = useState<Voucher[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [eligibility, setEligibility] = useState<EligibilityData | null>(null);

  useEffect(() => {
    initData();
  }, []);

  const initData = async () => {
    try {
      // Initialize demo data first
      await axios.post(`${BACKEND_URL}/api/init-demo-data`);
      await fetchData();
    } catch (error) {
      console.error('Error initializing data:', error);
      setLoading(false);
    }
  };

  const fetchData = async () => {
    try {
      const [vouchersRes, eligibilityRes] = await Promise.all([
        axios.get(`${BACKEND_URL}/api/vouchers/${EMPLOYEE_ID}`),
        axios.get(`${BACKEND_URL}/api/early-salary/eligibility/${EMPLOYEE_ID}`),
      ]);
      
      setVouchers(vouchersRes.data);
      setEligibility(eligibilityRes.data);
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

  const totalBalance = vouchers.reduce((sum, v) => sum + v.balance, 0);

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
            <Text style={styles.greeting}>Good Morning</Text>
            <Text style={styles.userName}>John Doe</Text>
          </View>
          <View style={styles.headerIcons}>
            <TouchableOpacity style={styles.iconButton}>
              <Ionicons name="notifications-outline" size={24} color="#1f2937" />
            </TouchableOpacity>
            <TouchableOpacity style={styles.iconButton}>
              <Ionicons name="person-circle-outline" size={28} color="#1f2937" />
            </TouchableOpacity>
          </View>
        </View>

        {/* Early Salary Hero Card */}
        <TouchableOpacity
          style={styles.earlySalaryCard}
          onPress={() => router.push('/early-salary-request')}
          activeOpacity={0.9}
        >
          <View style={styles.earlySalaryGradient}>
            <View style={styles.earlySalaryHeader}>
              <View>
                <View style={styles.earlySalaryBadge}>
                  <MaterialCommunityIcons name="lightning-bolt" size={16} color="#fbbf24" />
                  <Text style={styles.earlySalaryBadgeText}>Early Salary</Text>
                </View>
                <Text style={styles.earlySalaryTitle}>Get 50% Salary Advance</Text>
                <Text style={styles.earlySalarySubtitle}>
                  {eligibility?.eligible
                    ? `Available: ₹${eligibility.max_advance_amount?.toLocaleString('en-IN')}`
                    : eligibility?.reason || 'Check Eligibility'}
                </Text>
              </View>
              <View style={styles.earlySalaryIconContainer}>
                <MaterialCommunityIcons name="cash-multiple" size={48} color="#fbbf24" />
              </View>
            </View>
            
            <View style={styles.earlySalaryFeatures}>
              <View style={styles.featureItem}>
                <MaterialCommunityIcons name="clock-fast" size={20} color="#dbeafe" />
                <Text style={styles.featureText}>Instant Approval</Text>
              </View>
              <View style={styles.featureItem}>
                <MaterialCommunityIcons name="shield-check" size={20} color="#dbeafe" />
                <Text style={styles.featureText}>Secure Transfer</Text>
              </View>
            </View>

            <View style={styles.feeInfo}>
              <Text style={styles.feeInfoText}>
                Platform Fee: ₹499 (up to ₹25k) | ₹999 (up to ₹1L)
              </Text>
            </View>

            <TouchableOpacity
              style={styles.applyButton}
              onPress={() => router.push('/early-salary-request')}
            >
              <Text style={styles.applyButtonText}>Apply Now</Text>
              <Ionicons name="arrow-forward" size={20} color="#1e40af" />
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.historyLink}
              onPress={() => router.push('/early-salary-history')}
            >
              <Text style={styles.historyLinkText}>View History</Text>
              <Ionicons name="chevron-forward" size={16} color="#dbeafe" />
            </TouchableOpacity>
          </View>
        </TouchableOpacity>

        {/* Vouchers Balance Summary */}
        <View style={styles.balanceCard}>
          <View style={styles.balanceHeader}>
            <Text style={styles.balanceLabel}>Vouchers Balance</Text>
            <View style={styles.trendBadge}>
              <MaterialCommunityIcons name="trending-up" size={16} color="#10b981" />
              <Text style={styles.trendText}>+12%</Text>
            </View>
          </View>
          <Text style={styles.balanceAmount}>₹{totalBalance.toLocaleString('en-IN')}</Text>
          <Text style={styles.activeVouchers}>{vouchers.length} Active Vouchers</Text>
        </View>

        {/* My Vouchers */}
        <View style={styles.section}>
          <View style={styles.sectionHeader}>
            <Text style={styles.sectionTitle}>My Vouchers</Text>
            <TouchableOpacity>
              <Text style={styles.viewAll}>View All</Text>
            </TouchableOpacity>
          </View>

          {vouchers.map((voucher) => {
            const usedPercent = ((voucher.total - voucher.balance) / voucher.total) * 100;
            const daysLeft = getDaysLeft(voucher.expiry);
            const isExpiringSoon = daysLeft <= 7;

            return (
              <TouchableOpacity
                key={voucher.id}
                style={styles.voucherCard}
                onPress={() => router.push({ pathname: '/voucher-detail', params: { id: voucher.id } })}
                activeOpacity={0.7}
              >
                <View style={styles.voucherHeader}>
                  <View style={[styles.voucherIcon, { backgroundColor: voucher.color + '20' }]}>
                    <MaterialCommunityIcons
                      name={getIconComponent(voucher.icon) as any}
                      size={28}
                      color={voucher.color}
                    />
                  </View>
                  <View style={styles.voucherInfo}>
                    <Text style={styles.voucherName}>{voucher.name}</Text>
                    {isExpiringSoon && (
                      <View style={styles.expiryWarning}>
                        <MaterialCommunityIcons name="alert-circle" size={14} color="#ef4444" />
                        <Text style={styles.expiryWarningText}>Expiring in {daysLeft} days</Text>
                      </View>
                    )}
                  </View>
                </View>

                <View style={styles.voucherBalance}>
                  <Text style={styles.voucherBalanceAmount}>₹{voucher.balance.toLocaleString('en-IN')}</Text>
                  <Text style={styles.voucherBalanceTotal}>/ ₹{voucher.total.toLocaleString('en-IN')}</Text>
                </View>

                <View style={styles.progressBarContainer}>
                  <View style={styles.progressBarBg}>
                    <View
                      style={[
                        styles.progressBarFill,
                        { width: `${usedPercent}%`, backgroundColor: voucher.color },
                      ]}
                    />
                  </View>
                  <Text style={styles.usedPercent}>{Math.round(usedPercent)}% used</Text>
                </View>

                <View style={styles.voucherFooter}>
                  <View style={styles.expiryInfo}>
                    <MaterialCommunityIcons name="calendar" size={14} color="#9ca3af" />
                    <Text style={styles.expiryDate}>{format(new Date(voucher.expiry), 'dd MMM yyyy')}</Text>
                  </View>
                  <TouchableOpacity style={[styles.useNowButton, { backgroundColor: voucher.color }]}>
                    <Text style={styles.useNowButtonText}>Use Now</Text>
                  </TouchableOpacity>
                </View>
              </TouchableOpacity>
            );
          })}
        </View>

        {/* Bottom Padding */}
        <View style={{ height: 100 }} />
      </ScrollView>

      {/* Bottom Navigation */}
      <View style={styles.bottomNav}>
        <TouchableOpacity style={styles.navItem}>
          <Ionicons name="wallet" size={24} color="#6366f1" />
          <Text style={[styles.navText, styles.navTextActive]}>Home</Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.navItem}>
          <Ionicons name="card-outline" size={24} color="#9ca3af" />
          <Text style={styles.navText}>Vouchers</Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.navItem}>
          <Ionicons name="time-outline" size={24} color="#9ca3af" />
          <Text style={styles.navText}>History</Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.navItem}>
          <Ionicons name="settings-outline" size={24} color="#9ca3af" />
          <Text style={styles.navText}>Settings</Text>
        </TouchableOpacity>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#f9fafb',
  },
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#f9fafb',
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 20,
    paddingTop: 10,
  },
  greeting: {
    fontSize: 14,
    color: '#6b7280',
  },
  userName: {
    fontSize: 24,
    fontWeight: '700',
    color: '#1f2937',
    marginTop: 4,
  },
  headerIcons: {
    flexDirection: 'row',
    gap: 12,
  },
  iconButton: {
    padding: 4,
  },
  earlySalaryCard: {
    marginHorizontal: 20,
    marginBottom: 20,
    borderRadius: 20,
    overflow: 'hidden',
    elevation: 8,
    shadowColor: '#1e40af',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 12,
  },
  earlySalaryGradient: {
    backgroundColor: '#1e40af',
    padding: 20,
  },
  earlySalaryHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 16,
  },
  earlySalaryBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(251, 191, 36, 0.2)',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
    marginBottom: 8,
    alignSelf: 'flex-start',
  },
  earlySalaryBadgeText: {
    color: '#fbbf24',
    fontSize: 12,
    fontWeight: '600',
    marginLeft: 4,
  },
  earlySalaryTitle: {
    fontSize: 24,
    fontWeight: '700',
    color: '#fff',
    marginBottom: 6,
  },
  earlySalarySubtitle: {
    fontSize: 16,
    color: '#dbeafe',
    fontWeight: '500',
  },
  earlySalaryIconContainer: {
    backgroundColor: 'rgba(251, 191, 36, 0.2)',
    width: 72,
    height: 72,
    borderRadius: 36,
    justifyContent: 'center',
    alignItems: 'center',
  },
  earlySalaryFeatures: {
    flexDirection: 'row',
    gap: 16,
    marginBottom: 16,
  },
  featureItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  featureText: {
    color: '#dbeafe',
    fontSize: 13,
    fontWeight: '500',
  },
  feeInfo: {
    backgroundColor: 'rgba(255, 255, 255, 0.1)',
    padding: 12,
    borderRadius: 12,
    marginBottom: 16,
  },
  feeInfoText: {
    color: '#dbeafe',
    fontSize: 12,
    textAlign: 'center',
  },
  applyButton: {
    backgroundColor: '#fbbf24',
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    paddingVertical: 14,
    borderRadius: 12,
    gap: 8,
    marginBottom: 12,
  },
  applyButtonText: {
    color: '#1e40af',
    fontSize: 16,
    fontWeight: '700',
  },
  historyLink: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 4,
  },
  historyLinkText: {
    color: '#dbeafe',
    fontSize: 14,
    fontWeight: '500',
  },
  balanceCard: {
    backgroundColor: '#fff',
    marginHorizontal: 20,
    marginBottom: 24,
    padding: 20,
    borderRadius: 16,
    elevation: 2,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 8,
  },
  balanceHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  balanceLabel: {
    fontSize: 14,
    color: '#6b7280',
    fontWeight: '500',
  },
  trendBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#d1fae5',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
    gap: 4,
  },
  trendText: {
    fontSize: 12,
    color: '#10b981',
    fontWeight: '600',
  },
  balanceAmount: {
    fontSize: 36,
    fontWeight: '700',
    color: '#1f2937',
    marginBottom: 4,
  },
  activeVouchers: {
    fontSize: 14,
    color: '#6b7280',
  },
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
    fontSize: 20,
    fontWeight: '700',
    color: '#1f2937',
  },
  viewAll: {
    fontSize: 14,
    color: '#6366f1',
    fontWeight: '600',
  },
  voucherCard: {
    backgroundColor: '#fff',
    padding: 16,
    borderRadius: 16,
    marginBottom: 12,
    elevation: 2,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 4,
  },
  voucherHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 12,
  },
  voucherIcon: {
    width: 48,
    height: 48,
    borderRadius: 12,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 12,
  },
  voucherInfo: {
    flex: 1,
  },
  voucherName: {
    fontSize: 16,
    fontWeight: '600',
    color: '#1f2937',
    marginBottom: 4,
  },
  expiryWarning: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  expiryWarningText: {
    fontSize: 12,
    color: '#ef4444',
    fontWeight: '500',
  },
  voucherBalance: {
    flexDirection: 'row',
    alignItems: 'baseline',
    marginBottom: 12,
  },
  voucherBalanceAmount: {
    fontSize: 24,
    fontWeight: '700',
    color: '#1f2937',
  },
  voucherBalanceTotal: {
    fontSize: 14,
    color: '#9ca3af',
    marginLeft: 4,
  },
  progressBarContainer: {
    marginBottom: 12,
  },
  progressBarBg: {
    height: 6,
    backgroundColor: '#e5e7eb',
    borderRadius: 3,
    overflow: 'hidden',
    marginBottom: 6,
  },
  progressBarFill: {
    height: '100%',
    borderRadius: 3,
  },
  usedPercent: {
    fontSize: 12,
    color: '#6b7280',
  },
  voucherFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  expiryInfo: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  expiryDate: {
    fontSize: 12,
    color: '#9ca3af',
  },
  useNowButton: {
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 8,
  },
  useNowButtonText: {
    color: '#fff',
    fontSize: 13,
    fontWeight: '600',
  },
  bottomNav: {
    flexDirection: 'row',
    backgroundColor: '#fff',
    paddingVertical: 12,
    paddingHorizontal: 20,
    borderTopWidth: 1,
    borderTopColor: '#e5e7eb',
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
  },
  navItem: {
    flex: 1,
    alignItems: 'center',
    gap: 4,
  },
  navText: {
    fontSize: 12,
    color: '#9ca3af',
  },
  navTextActive: {
    color: '#6366f1',
    fontWeight: '600',
  },
});
