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
import { LinearGradient } from 'expo-linear-gradient';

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
        {/* Header Section with Blue Gradient */}
        <LinearGradient
          colors={['#5B86E5', '#36D1DC']}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={styles.headerSection}
        >
          {/* Header */}
          <View style={styles.header}>
            <View>
              <Text style={styles.greeting}>Good Morning</Text>
              <Text style={styles.userName}>John Doe</Text>
            </View>
            <View style={styles.headerIcons}>
              <TouchableOpacity style={styles.iconButton}>
                <Ionicons name="notifications-outline" size={24} color="#fff" />
              </TouchableOpacity>
              <TouchableOpacity style={styles.iconButton}>
                <Ionicons name="person-circle-outline" size={28} color="#fff" />
              </TouchableOpacity>
            </View>
          </View>

          {/* Balance Card Inside Blue Section */}
          <View style={styles.balanceCard}>
            <Text style={styles.balanceLabel}>Total Balance</Text>
            <Text style={styles.balanceAmount}>₹{totalBalance.toLocaleString('en-IN')}</Text>
            <Text style={styles.activeVouchers}>{vouchers.length} Active Vouchers</Text>
          </View>
        </LinearGradient>

        {/* Quick Actions - Outside blue section */}
        <View style={styles.quickActionsWrapper}>
          <TouchableOpacity 
            style={styles.actionButton}
            onPress={() => {/* Navigate to UPI payment */}}
          >
            <View style={[styles.actionIconCircle, { backgroundColor: '#e0f2f1' }]}>
              <MaterialCommunityIcons name="qrcode-scan" size={28} color="#00897b" />
            </View>
            <Text style={styles.actionTitle}>Pay via UPI</Text>
            <Ionicons name="chevron-forward" size={16} color="#94a3b8" />
          </TouchableOpacity>

          <TouchableOpacity 
            style={styles.actionButton}
            onPress={() => {/* Navigate to expense submission */}}
          >
            <View style={[styles.actionIconCircle, { backgroundColor: '#f3e5f5' }]}>
              <MaterialCommunityIcons name="upload" size={28} color="#8e24aa" />
            </View>
            <Text style={styles.actionTitle}>Submit Expense</Text>
            <Ionicons name="chevron-forward" size={16} color="#94a3b8" />
          </TouchableOpacity>
        </View>

        {/* Early Salary Credit Card */}
        <TouchableOpacity
          style={styles.creditCard}
          onPress={() => router.push('/early-salary-request')}
          activeOpacity={0.9}
        >
          <LinearGradient
            colors={['#667eea', '#764ba2']}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={styles.creditCardGradient}
          >
            {/* Card Chip Icon */}
            <View style={styles.cardChip}>
              <View style={styles.chipInner} />
            </View>
            
            <View style={styles.cardContent}>
              <Text style={styles.cardLabel}>EARLY SALARY</Text>
              <Text style={styles.cardTitle}>Instant Cash Advance</Text>
              
              {eligibility?.eligible ? (
                <View style={styles.cardAmount}>
                  <Text style={styles.cardAmountLabel}>Available Limit</Text>
                  <Text style={styles.cardAmountValue}>₹{eligibility.max_advance_amount?.toLocaleString('en-IN')}</Text>
                </View>
              ) : (
                <Text style={styles.cardNotEligible}>{eligibility?.reason || 'Check eligibility'}</Text>
              )}
              
              <View style={styles.cardFooter}>
                <View>
                  <Text style={styles.cardFooterLabel}>Processing Fee</Text>
                  <Text style={styles.cardFooterValue}>₹499 - ₹999</Text>
                </View>
                <TouchableOpacity 
                  style={styles.cardButton}
                  onPress={(e) => {
                    e.stopPropagation();
                    router.push('/early-salary-history');
                  }}
                >
                  <Ionicons name="time-outline" size={16} color="#fff" />
                  <Text style={styles.cardButtonText}>History</Text>
                </TouchableOpacity>
              </View>
            </View>
            
            {/* Decorative circles */}
            <View style={styles.decorCircle1} />
            <View style={styles.decorCircle2} />
          </LinearGradient>
        </TouchableOpacity>

        {/* Vouchers Balance Summary */}
        <View style={styles.balanceCard}>
          <Text style={styles.balanceLabel}>Total Vouchers Balance</Text>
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
                  <View style={styles.voucherIcon}>
                    <MaterialCommunityIcons
                      name={getIconComponent(voucher.icon) as any}
                      size={24}
                      color="#667eea"
                    />
                  </View>
                  <View style={styles.voucherInfo}>
                    <Text style={styles.voucherName}>{voucher.name}</Text>
                    {isExpiringSoon && (
                      <Text style={styles.expiryWarningText}>Expires in {daysLeft} days</Text>
                    )}
                  </View>
                </View>

                <View style={styles.voucherBalance}>
                  <Text style={styles.voucherBalanceAmount}>₹{voucher.balance.toLocaleString('en-IN')}</Text>
                  <Text style={styles.voucherBalanceTotal}>of ₹{voucher.total.toLocaleString('en-IN')}</Text>
                </View>

                <View style={styles.progressBarContainer}>
                  <View style={styles.progressBarBg}>
                    <View
                      style={[
                        styles.progressBarFill,
                        { width: `${usedPercent}%` },
                      ]}
                    />
                  </View>
                  <Text style={styles.usedPercent}>{Math.round(usedPercent)}% used</Text>
                </View>

                <View style={styles.voucherFooter}>
                  <Text style={styles.expiryDate}>Expires {format(new Date(voucher.expiry), 'dd MMM yyyy')}</Text>
                  <TouchableOpacity style={styles.useNowButton}>
                    <Text style={styles.useNowButtonText}>Use</Text>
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
          <Ionicons name="wallet" size={22} color="#667eea" />
          <Text style={[styles.navText, styles.navTextActive]}>Home</Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.navItem}>
          <Ionicons name="card-outline" size={22} color="#94a3b8" />
          <Text style={styles.navText}>Vouchers</Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.navItem}>
          <Ionicons name="time-outline" size={22} color="#94a3b8" />
          <Text style={styles.navText}>History</Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.navItem}>
          <Ionicons name="settings-outline" size={22} color="#94a3b8" />
          <Text style={styles.navText}>Settings</Text>
        </TouchableOpacity>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#f5f7fa',
  },
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#f5f7fa',
  },
  
  // Blue Gradient Header Section
  headerSection: {
    paddingBottom: 30,
    borderBottomLeftRadius: 24,
    borderBottomRightRadius: 24,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingTop: 10,
    paddingBottom: 20,
  },
  greeting: {
    fontSize: 14,
    color: 'rgba(255, 255, 255, 0.9)',
  },
  userName: {
    fontSize: 24,
    fontWeight: '700',
    color: '#fff',
    marginTop: 4,
  },
  headerIcons: {
    flexDirection: 'row',
    gap: 12,
  },
  iconButton: {
    padding: 4,
  },
  
  // Balance Card (inside blue section)
  balanceCard: {
    backgroundColor: 'rgba(255, 255, 255, 0.95)',
    marginHorizontal: 20,
    padding: 20,
    borderRadius: 16,
  },
  balanceLabel: {
    fontSize: 13,
    color: '#64748b',
    marginBottom: 8,
  },
  balanceAmount: {
    fontSize: 32,
    fontWeight: '700',
    color: '#0f172a',
    marginBottom: 4,
  },
  activeVouchers: {
    fontSize: 13,
    color: '#94a3b8',
  },
  
  // Quick Actions (Flat buttons with navigation indicator)
  quickActionsWrapper: {
    paddingHorizontal: 20,
    marginTop: -10,
    marginBottom: 24,
    gap: 12,
  },
  actionButton: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#fff',
    padding: 16,
    borderRadius: 12,
    gap: 12,
  },
  actionIconCircle: {
    width: 48,
    height: 48,
    borderRadius: 24,
    justifyContent: 'center',
    alignItems: 'center',
  },
  actionTitle: {
    flex: 1,
    fontSize: 15,
    fontWeight: '600',
    color: '#0f172a',
  },
  
  // Credit Card Design
  creditCard: {
    marginHorizontal: 20,
    marginBottom: 24,
    borderRadius: 20,
    overflow: 'hidden',
  },
  creditCardGradient: {
    padding: 24,
    minHeight: 200,
    position: 'relative',
  },
  cardChip: {
    width: 50,
    height: 40,
    backgroundColor: 'rgba(255, 255, 255, 0.3)',
    borderRadius: 8,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 20,
  },
  chipInner: {
    width: 35,
    height: 28,
    backgroundColor: 'rgba(255, 255, 255, 0.2)',
    borderRadius: 4,
  },
  cardContent: {
    flex: 1,
  },
  cardLabel: {
    fontSize: 11,
    color: 'rgba(255, 255, 255, 0.8)',
    letterSpacing: 2,
    fontWeight: '600',
    marginBottom: 4,
  },
  cardTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: '#fff',
    marginBottom: 20,
  },
  cardAmount: {
    marginBottom: 24,
  },
  cardAmountLabel: {
    fontSize: 12,
    color: 'rgba(255, 255, 255, 0.8)',
    marginBottom: 4,
  },
  cardAmountValue: {
    fontSize: 32,
    fontWeight: '700',
    color: '#fff',
    letterSpacing: 1,
  },
  cardNotEligible: {
    fontSize: 14,
    color: '#fbbf24',
    marginBottom: 24,
  },
  cardFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-end',
  },
  cardFooterLabel: {
    fontSize: 11,
    color: 'rgba(255, 255, 255, 0.7)',
    marginBottom: 2,
  },
  cardFooterValue: {
    fontSize: 13,
    fontWeight: '600',
    color: '#fff',
  },
  cardButton: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.2)',
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 20,
    gap: 6,
  },
  cardButtonText: {
    color: '#fff',
    fontSize: 13,
    fontWeight: '600',
  },
  decorCircle1: {
    position: 'absolute',
    width: 150,
    height: 150,
    borderRadius: 75,
    backgroundColor: 'rgba(255, 255, 255, 0.1)',
    right: -40,
    top: -40,
  },
  decorCircle2: {
    position: 'absolute',
    width: 100,
    height: 100,
    borderRadius: 50,
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
    right: 20,
    bottom: -20,
  },
    backgroundColor: '#fff',
    marginHorizontal: 20,
    marginBottom: 24,
    padding: 20,
    borderRadius: 16,
  },
  balanceLabel: {
    fontSize: 13,
    color: '#64748b',
    marginBottom: 8,
  },
  balanceAmount: {
    fontSize: 32,
    fontWeight: '700',
    color: '#0f172a',
    marginBottom: 4,
  },
  activeVouchers: {
    fontSize: 13,
    color: '#94a3b8',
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
    color: '#0f172a',
  },
  viewAll: {
    fontSize: 14,
    color: '#667eea',
    fontWeight: '600',
  },
  voucherCard: {
    backgroundColor: '#fff',
    padding: 16,
    borderRadius: 16,
    marginBottom: 12,
  },
  voucherHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 12,
  },
  voucherIcon: {
    width: 44,
    height: 44,
    borderRadius: 12,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 12,
    backgroundColor: '#f1f5f9',
  },
  voucherInfo: {
    flex: 1,
  },
  voucherName: {
    fontSize: 15,
    fontWeight: '600',
    color: '#0f172a',
    marginBottom: 4,
  },
  expiryWarningText: {
    fontSize: 12,
    color: '#ef4444',
  },
  voucherBalance: {
    flexDirection: 'row',
    alignItems: 'baseline',
    marginBottom: 12,
  },
  voucherBalanceAmount: {
    fontSize: 22,
    fontWeight: '700',
    color: '#0f172a',
  },
  voucherBalanceTotal: {
    fontSize: 13,
    color: '#94a3b8',
    marginLeft: 6,
  },
  progressBarContainer: {
    marginBottom: 12,
  },
  progressBarBg: {
    height: 4,
    backgroundColor: '#f1f5f9',
    borderRadius: 2,
    overflow: 'hidden',
    marginBottom: 6,
  },
  progressBarFill: {
    height: '100%',
    borderRadius: 2,
    backgroundColor: '#667eea',
  },
  usedPercent: {
    fontSize: 11,
    color: '#94a3b8',
  },
  voucherFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  expiryDate: {
    fontSize: 12,
    color: '#64748b',
  },
  useNowButton: {
    paddingHorizontal: 16,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: '#667eea',
  },
  useNowButtonText: {
    color: '#fff',
    fontSize: 12,
    fontWeight: '600',
  },
  bottomNav: {
    flexDirection: 'row',
    backgroundColor: '#fff',
    paddingVertical: 12,
    paddingHorizontal: 20,
    borderTopWidth: 1,
    borderTopColor: '#f1f5f9',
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
    fontSize: 11,
    color: '#94a3b8',
  },
  navTextActive: {
    color: '#667eea',
    fontWeight: '600',
  },
});
