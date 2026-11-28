import React, { useState, useEffect, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
  RefreshControl,
  Dimensions,
} from 'react-native';
import MobileSafeScreen from '../components/MobileSafeScreen';
import { MaterialCommunityIcons, Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import axios from 'axios';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { LinearGradient } from 'expo-linear-gradient';

import { BACKEND_URL } from "../constants";
import LendingPartner from '../components/LendingPartner';

const { width } = Dimensions.get('window');
const IS_NARROW = width < 390;
const voucherIconMap: { [key: string]: keyof typeof MaterialCommunityIcons.glyphMap } = {
  coffee: 'coffee',
  car: 'car',
  zap: 'flash',
  home: 'home',
  'shopping-bag': 'shopping',
  gift: 'gift',
};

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

const formatMoney = (value: number) => `₹${(value || 0).toLocaleString('en-IN')}`;

export default function Vouchers() {
  const [vouchers, setVouchers] = useState<Voucher[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [employeeId, setEmployeeId] = useState('');

  useEffect(() => {
    loadEmployeeAndFetch();
  }, []);

  const loadEmployeeAndFetch = async () => {
    try {
      const userData = await AsyncStorage.getItem('user');
      if (userData) {
        const parsed = JSON.parse(userData);
        setEmployeeId(parsed.employee_id);
        await fetchVouchers(parsed.employee_id);
      }
    } catch (error) {
      console.error('Error loading user:', error);
      setLoading(false);
    }
  };

  const fetchVouchers = async (empId?: string) => {
    const id = empId || employeeId;
    if (!id) {
      setLoading(false);
      return;
    }
    try {
      const response = await axios.get(`${BACKEND_URL}/api/vouchers/${id}`);
      setVouchers(response.data.vouchers || []);
    } catch (error) {
      console.error('Error fetching vouchers:', error);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  const onRefresh = () => {
    setRefreshing(true);
    fetchVouchers();
  };

  const voucherSummary = useMemo(() => {
    let totalValue = 0;
    let totalBalance = 0;
    let expiringSoon = 0;

    const rows = vouchers.map((voucher) => {
      const daysLeft = Math.ceil((new Date(voucher.expiry).getTime() - Date.now()) / 86400000);
      const safeDaysLeft = Number.isFinite(daysLeft) ? daysLeft : 0;
      if (safeDaysLeft <= 7) expiringSoon += 1;
      totalValue += voucher.total || 0;
      totalBalance += voucher.balance || 0;

      return {
        ...voucher,
        daysLeft: safeDaysLeft,
        usedPercent: voucher.total > 0 ? Math.min(100, ((voucher.total - voucher.balance) / voucher.total) * 100) : 0,
        iconName: voucherIconMap[voucher.icon] || 'ticket-percent',
      };
    });

    return {
      rows,
      totalValue,
      totalBalance,
      usedValue: Math.max(0, totalValue - totalBalance),
      expiringSoon,
    };
  }, [vouchers]);

  const summaryCards = useMemo(() => [
    { label: 'Total Value', value: formatMoney(voucherSummary.totalValue), icon: 'wallet-outline', bg: '#DCF3E7', color: '#22B57E' },
    { label: 'Used Value', value: formatMoney(voucherSummary.usedValue), icon: 'wallet-plus-outline', bg: '#DCF3E7', color: '#12554F' },
    { label: 'Remaining Value', value: formatMoney(voucherSummary.totalBalance), icon: 'chart-pie', bg: '#FBEBCC', color: '#C08A2A' },
    { label: 'Active Vouchers', value: String(vouchers.length), icon: 'calendar-month-outline', bg: '#FBEBCC', color: '#E7A93C' },
  ], [voucherSummary, vouchers.length]);

  if (loading) {
    return (
      <View style={styles.loadingContainer}>
        <ActivityIndicator size="large" color="#12554F" />
      </View>
    );
  }

  return (
    <MobileSafeScreen style={styles.container}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backButton}>
          <Ionicons name="arrow-back" size={22} color="#0E2321" />
        </TouchableOpacity>
        <View style={styles.headerCopy}>
          <Text style={styles.headerTitle}>My Vouchers</Text>
          <Text style={styles.headerSubtitle}>Vouchers issued by your employer for specific expenses</Text>
        </View>
        <TouchableOpacity style={styles.infoButton}>
          <Ionicons name="information-circle-outline" size={22} color="#0E2321" />
        </TouchableOpacity>
      </View>

      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.scrollContent}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor="#12554F" />}
      >
        <LinearGradient
          colors={['#22B57E', '#1E7A72', '#12554F']}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={styles.heroCard}
        >
          <View style={styles.heroGlow} />
          <MaterialCommunityIcons name="star-four-points" size={14} color="rgba(255,255,255,0.7)" style={styles.sparkleOne} />
          <MaterialCommunityIcons name="star-four-points" size={12} color="rgba(255,255,255,0.75)" style={styles.sparkleTwo} />

          <View style={styles.heroBadge}>
            <MaterialCommunityIcons name="ticket-percent" size={13} color="#fff" />
            <Text style={styles.heroBadgeText}>UPI VOUCHER BALANCE</Text>
          </View>

          <View style={styles.ticketArt}>
            <View style={styles.ticketNotchLeft} />
            <View style={styles.ticketNotchRight} />
            <Text style={styles.ticketUpi}>UPI</Text>
            <Text style={styles.ticketSub}>VOUCHER</Text>
          </View>
          <View style={styles.ticketCoin}>
            <MaterialCommunityIcons name="currency-inr" size={26} color="#fff" />
          </View>

          <Text style={styles.heroAmount}>{formatMoney(voucherSummary.totalBalance)}</Text>
          <Text style={styles.heroLabel}>Total Available</Text>

          <View style={styles.heroDivider} />

          <View style={styles.heroStats}>
            <View style={styles.heroStat}>
              <MaterialCommunityIcons name="clipboard-text-outline" size={19} color="#DCF3E7" />
              <View>
                <Text style={styles.heroStatValue}>{vouchers.length}</Text>
                <Text style={styles.heroStatLabel}>Active Vouchers</Text>
              </View>
            </View>
            <View style={styles.heroStat}>
              <MaterialCommunityIcons name="clock-outline" size={19} color="#DCF3E7" />
              <View>
                <Text style={styles.heroStatValue}>{voucherSummary.expiringSoon}</Text>
                <Text style={styles.heroStatLabel}>Expiring Soon</Text>
              </View>
            </View>
          </View>
        </LinearGradient>

        <TouchableOpacity style={styles.howCard} activeOpacity={0.82}>
          <View style={styles.howIcon}>
            <MaterialCommunityIcons name="clipboard-text-outline" size={22} color="#12554F" />
          </View>
          <View style={styles.howCopy}>
            <Text style={styles.howTitle}>How UPI Vouchers Work</Text>
            <Text style={styles.howText}>Vouchers can be used for approved expenses via UPI.</Text>
          </View>
          <Ionicons name="chevron-forward" size={19} color="#0E2321" />
        </TouchableOpacity>

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Voucher Summary</Text>
          <View style={styles.summaryGrid}>
            {summaryCards.map(item => (
              <View key={item.label} style={styles.summaryCard}>
                <View style={[styles.summaryIcon, { backgroundColor: item.bg }]}>
                  <MaterialCommunityIcons name={item.icon as any} size={19} color={item.color} />
                </View>
                <Text style={styles.summaryValue} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.72}>{item.value}</Text>
                <Text style={styles.summaryLabel} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.72}>{item.label}</Text>
              </View>
            ))}
          </View>
        </View>

        <View style={styles.section}>
          <View style={styles.sectionHeader}>
            <Text style={styles.sectionTitle}>Active Vouchers</Text>
            <TouchableOpacity style={styles.viewAllRow}>
              <Text style={styles.viewAll}>View All</Text>
              <Ionicons name="chevron-forward" size={14} color="#12554F" />
            </TouchableOpacity>
          </View>

          {vouchers.length === 0 ? (
            <View style={styles.emptyCard}>
              <View style={styles.emptyTicket}>
                <View style={styles.emptyTicketCutLeft} />
                <View style={styles.emptyTicketCutRight} />
                <Text style={styles.emptyTicketText}>UPI</Text>
              </View>
              <View style={styles.emptyX}>
                <Ionicons name="close" size={14} color="#fff" />
              </View>
              <MaterialCommunityIcons name="star-four-points" size={12} color="#A8D9C3" style={styles.emptySparkle} />
              <Text style={styles.emptyTitle}>No Active Vouchers</Text>
              <Text style={styles.emptyText}>{"You don't have any active UPI vouchers right now."}</Text>
              <Text style={styles.emptyText}>Vouchers issued by your employer will appear here.</Text>
            </View>
          ) : (
            voucherSummary.rows.map((voucher) => {
              return (
                <TouchableOpacity
                  key={voucher.id}
                  style={styles.voucherCard}
                  onPress={() => router.push({ pathname: '/voucher-detail', params: { id: voucher.id } })}
                  activeOpacity={0.78}
                >
                  <View style={styles.voucherHeader}>
                    <View style={styles.voucherIconContainer}>
                      <MaterialCommunityIcons name={voucher.iconName as any} size={23} color="#12554F" />
                    </View>
                    <View style={styles.voucherInfo}>
                      <Text style={styles.voucherName} numberOfLines={1}>{voucher.name}</Text>
                      <Text style={styles.voucherTransactions}>{voucher.transactions} transactions</Text>
                    </View>
                    <View style={styles.voucherBalanceInfo}>
                      <Text style={styles.voucherBalance}>{formatMoney(voucher.balance)}</Text>
                      <Text style={styles.voucherTotal}>of {formatMoney(voucher.total)}</Text>
                    </View>
                    <Ionicons name="chevron-forward" size={17} color="#0E2321" />
                  </View>

                  <View style={styles.progressBarBg}>
                    <View style={[styles.progressBarFill, { width: `${voucher.usedPercent}%` }]} />
                  </View>

                  <View style={styles.voucherFooter}>
                    <Text style={styles.expiryText}>Expires in {voucher.daysLeft} days</Text>
                    <Text style={styles.useText}>Use Now</Text>
                  </View>
                </TouchableOpacity>
              );
            })
          )}
        </View>

        <TouchableOpacity style={styles.helpCard} activeOpacity={0.82}>
          <View style={styles.helpIcon}>
            <MaterialCommunityIcons name="clipboard-text-outline" size={23} color="#12554F" />
          </View>
          <View style={styles.helpCopy}>
            <Text style={styles.helpTitle}>Need Help?</Text>
            <Text style={styles.helpText}>Learn more about using UPI vouchers for your approved expenses.</Text>
          </View>
          <Text style={styles.learnMore}>Learn More</Text>
          <Ionicons name="chevron-forward" size={17} color="#12554F" />
        </TouchableOpacity>
        <LendingPartner />
      </ScrollView>
    </MobileSafeScreen>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#F3F7F5',
  },
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#F3F7F5',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingTop: 10,
    paddingBottom: 12,
    backgroundColor: '#fff',
  },
  backButton: {
    width: 36,
    height: 36,
    borderRadius: 18,
    justifyContent: 'center',
    alignItems: 'center',
  },
  headerCopy: {
    flex: 1,
    alignItems: 'center',
    minWidth: 0,
  },
  headerTitle: {
    fontSize: 20,
    lineHeight: 24,
    fontWeight: '400',
    color: '#0E2321',
  },
  headerSubtitle: {
    fontSize: IS_NARROW ? 10 : 11,
    color: '#5E7370',
    marginTop: 5,
    fontWeight: '400',
    textAlign: 'center',
  },
  infoButton: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#F3F7F5',
    justifyContent: 'center',
    alignItems: 'center',
  },
  scrollContent: {
    paddingBottom: 20,
  },
  heroCard: {
    marginHorizontal: 12,
    marginTop: 10,
    borderRadius: 16,
    minHeight: 190,
    paddingHorizontal: 18,
    paddingTop: 18,
    paddingBottom: 15,
    overflow: 'hidden',
    shadowColor: '#12554F',
    shadowOpacity: 0.2,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 10 },
    elevation: 7,
  },
  heroGlow: {
    position: 'absolute',
    right: -38,
    top: 24,
    width: 132,
    height: 132,
    borderRadius: 66,
    backgroundColor: 'rgba(255,255,255,0.12)',
  },
  sparkleOne: { position: 'absolute', right: 142, top: 72 },
  sparkleTwo: { position: 'absolute', right: 27, top: 70 },
  heroBadge: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: 'rgba(255,255,255,0.18)',
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 6,
    marginBottom: 18,
  },
  heroBadgeText: {
    color: '#fff',
    fontSize: 11,
    fontWeight: '400',
  },
  ticketArt: {
    position: 'absolute',
    right: 44,
    top: 58,
    width: IS_NARROW ? 96 : 112,
    height: IS_NARROW ? 66 : 76,
    borderRadius: 9,
    backgroundColor: '#CFE8DD',
    transform: [{ rotate: '-9deg' }],
    justifyContent: 'center',
    paddingLeft: 28,
    shadowColor: '#0E2321',
    shadowOpacity: 0.18,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 8 },
  },
  ticketNotchLeft: {
    position: 'absolute',
    left: -9,
    top: 25,
    width: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: '#12554F',
  },
  ticketNotchRight: {
    position: 'absolute',
    right: -9,
    top: 25,
    width: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: '#12554F',
  },
  ticketUpi: {
    color: '#12554F',
    fontSize: IS_NARROW ? 22 : 26,
    fontWeight: '400',
    letterSpacing: 0,
  },
  ticketSub: {
    color: '#5E7370',
    fontSize: 8,
    fontWeight: '400',
    letterSpacing: 0,
  },
  ticketCoin: {
    position: 'absolute',
    right: 24,
    top: 100,
    width: 46,
    height: 46,
    borderRadius: 23,
    backgroundColor: '#22B57E',
    borderWidth: 3,
    borderColor: 'rgba(255,255,255,0.35)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroAmount: {
    color: '#fff',
    fontSize: 39,
    lineHeight: 44,
    fontWeight: '400',
  },
  heroLabel: {
    color: '#E4F0EE',
    fontSize: 12,
    fontWeight: '400',
    marginTop: 3,
  },
  heroDivider: {
    width: '55%',
    height: 1,
    backgroundColor: 'rgba(255,255,255,0.18)',
    marginTop: 14,
    marginBottom: 11,
  },
  heroStats: {
    flexDirection: 'row',
    gap: 32,
  },
  heroStat: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  heroStatValue: {
    color: '#fff',
    fontSize: 15,
    fontWeight: '400',
  },
  heroStatLabel: {
    color: '#DCF3E7',
    fontSize: 10,
    fontWeight: '400',
  },
  howCard: {
    marginHorizontal: 12,
    marginTop: 16,
    backgroundColor: '#fff',
    borderRadius: 13,
    borderWidth: 1,
    borderColor: '#E7EEEB',
    padding: 13,
    flexDirection: 'row',
    alignItems: 'center',
    shadowColor: '#5E7370',
    shadowOpacity: 0.08,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 6 },
    elevation: 2,
  },
  howIcon: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: '#E4F0EE',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  howCopy: { flex: 1, minWidth: 0 },
  howTitle: {
    color: '#0E2321',
    fontSize: 13,
    fontWeight: '400',
    marginBottom: 4,
  },
  howText: {
    color: '#5E7370',
    fontSize: 10,
    fontWeight: '400',
  },
  section: {
    marginTop: 18,
    paddingHorizontal: 12,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  sectionTitle: {
    color: '#0E2321',
    fontSize: 15,
    fontWeight: '400',
    marginBottom: 12,
  },
  summaryGrid: {
    flexDirection: 'row',
    gap: 9,
  },
  summaryCard: {
    flex: 1,
    minWidth: 0,
    backgroundColor: '#fff',
    borderRadius: 11,
    borderWidth: 1,
    borderColor: '#E7EEEB',
    paddingHorizontal: 5,
    paddingVertical: 12,
    alignItems: 'center',
  },
  summaryIcon: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 10,
  },
  summaryValue: {
    color: '#0E2321',
    fontSize: IS_NARROW ? 14 : 16,
    fontWeight: '400',
    marginBottom: 5,
  },
  summaryLabel: {
    color: '#5E7370',
    fontSize: IS_NARROW ? 8 : 9,
    fontWeight: '400',
    textAlign: 'center',
  },
  viewAllRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  viewAll: {
    color: '#12554F',
    fontSize: 12,
    fontWeight: '400',
  },
  emptyCard: {
    minHeight: 156,
    borderRadius: 14,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: '#CFE8DD',
    backgroundColor: '#fff',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 24,
    position: 'relative',
  },
  emptyTicket: {
    width: 76,
    height: 48,
    borderRadius: 8,
    backgroundColor: '#DCF3E7',
    transform: [{ rotate: '-8deg' }],
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 14,
  },
  emptyTicketCutLeft: {
    position: 'absolute',
    left: -7,
    top: 17,
    width: 14,
    height: 14,
    borderRadius: 7,
    backgroundColor: '#fff',
  },
  emptyTicketCutRight: {
    position: 'absolute',
    right: -7,
    top: 17,
    width: 14,
    height: 14,
    borderRadius: 7,
    backgroundColor: '#fff',
  },
  emptyTicketText: {
    color: '#22B57E',
    fontSize: 18,
    fontWeight: '400',
  },
  emptyX: {
    position: 'absolute',
    top: 64,
    right: '40%',
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: '#A8D9C3',
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptySparkle: { position: 'absolute', top: 30, right: '42%' },
  emptyTitle: {
    color: '#0E2321',
    fontSize: 14,
    fontWeight: '400',
    marginBottom: 7,
  },
  emptyText: {
    color: '#5E7370',
    fontSize: 11,
    lineHeight: 16,
    textAlign: 'center',
    fontWeight: '400',
  },
  voucherCard: {
    backgroundColor: '#fff',
    padding: 14,
    borderRadius: 14,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: '#E7EEEB',
  },
  voucherHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 13,
  },
  voucherIconContainer: {
    width: 44,
    height: 44,
    borderRadius: 14,
    backgroundColor: '#E4F0EE',
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 12,
  },
  voucherInfo: {
    flex: 1,
    minWidth: 0,
  },
  voucherName: {
    fontSize: 14,
    fontWeight: '400',
    color: '#0E2321',
    marginBottom: 4,
  },
  voucherTransactions: {
    fontSize: 11,
    color: '#5E7370',
    fontWeight: '400',
  },
  voucherBalanceInfo: {
    alignItems: 'flex-end',
    marginLeft: 8,
  },
  voucherBalance: {
    fontSize: 16,
    fontWeight: '400',
    color: '#12554F',
    marginBottom: 2,
  },
  voucherTotal: {
    fontSize: 10,
    color: '#94A6A2',
    fontWeight: '400',
  },
  progressBarBg: {
    height: 6,
    backgroundColor: '#F3F7F5',
    borderRadius: 999,
    overflow: 'hidden',
    marginBottom: 11,
  },
  progressBarFill: {
    height: '100%',
    backgroundColor: '#12554F',
    borderRadius: 999,
  },
  voucherFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  expiryText: {
    fontSize: 11,
    color: '#5E7370',
    fontWeight: '400',
  },
  useText: {
    color: '#12554F',
    fontSize: 12,
    fontWeight: '400',
  },
  helpCard: {
    marginHorizontal: 12,
    marginTop: 14,
    backgroundColor: '#F7FBF9',
    borderRadius: 13,
    borderWidth: 1,
    borderColor: '#E4F0EE',
    padding: 14,
    flexDirection: 'row',
    alignItems: 'center',
  },
  helpIcon: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: '#E4F0EE',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  helpCopy: {
    flex: 1,
    minWidth: 0,
  },
  helpTitle: {
    color: '#0E2321',
    fontSize: 13,
    fontWeight: '400',
    marginBottom: 4,
  },
  helpText: {
    color: '#5E7370',
    fontSize: 10,
    lineHeight: 14,
    fontWeight: '400',
  },
  learnMore: {
    color: '#12554F',
    fontSize: 12,
    fontWeight: '400',
    marginLeft: 8,
    marginRight: 3,
  },
});
