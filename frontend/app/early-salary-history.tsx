import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  SafeAreaView,
  ActivityIndicator,
  RefreshControl,
  Dimensions,
  Platform,
  Alert,
} from 'react-native';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { router } from 'expo-router';
import axios from 'axios';
import { format } from 'date-fns';
import AsyncStorage from '@react-native-async-storage/async-storage';

import { BACKEND_URL } from "../constants";
import { configureAuthHeader } from '../lib/auth';
import { downloadGeneratedDocument, firstGeneratedDocument, openGeneratedDocument } from '../lib/documents';
import RepaymentScheduleModal from '../components/RepaymentScheduleModal';

const { width } = Dimensions.get('window');
const IS_NARROW = width < 390;

interface EarlySalaryRequest {
  id: string;
  employee_id: string;
  request_date: string;
  advance_amount: number;
  platform_fee: number;
  disbursed_amount: number;
  status: string;
  transfer_status: string;
  repayment_date: string | null;
  repaid: boolean;
  bank_account_last4?: string;
}

const toAmount = (value: any) => {
  const amount = Number(String(value ?? 0).replace(/,/g, ''));
  return Number.isFinite(amount) ? amount : 0;
};

const formatMoney = (value: any) => `₹${toAmount(value).toLocaleString('en-IN')}`;
const showAlert = (title: string, message: string) => {
  if (Platform.OS === 'web') window.alert(`${title}\n${message}`);
  else Alert.alert(title, message);
};

const getRequestBucket = (request: EarlySalaryRequest) => {
  const status = String(request.status || '').toLowerCase();
  if (['rejected', 'cancelled', 'canceled', 'failed'].includes(status)) return 'cancelled';
  if (['pending', 'pending_approval', 'initiated'].includes(status)) return 'pending';
  if (request.repaid || ['approved', 'disbursed', 'completed', 'repaid'].includes(status)) return 'completed';
  return 'pending';
};

const formatRequestDate = (value: string) => {
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return '-';
  return format(parsed, 'dd MMM yyyy, hh:mm a');
};

export default function EarlySalaryHistory() {
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [requests, setRequests] = useState<EarlySalaryRequest[]>([]);
  const [employeeId, setEmployeeId] = useState('');
  const [selectedScheduleRequest, setSelectedScheduleRequest] = useState<any>(null);

  useEffect(() => {
    loadEmployeeAndFetch();
  }, []);

  const loadEmployeeAndFetch = async () => {
    try {
      const userData = await AsyncStorage.getItem('user');
      if (userData) {
        const parsed = JSON.parse(userData);
        setEmployeeId(parsed.employee_id);
        await fetchHistory(parsed.employee_id);
      }
    } catch (error) {
      console.error('Error loading user:', error);
      setLoading(false);
    }
  };

  const fetchHistory = async (empId?: string) => {
    const id = empId || employeeId;
    if (!id) {
      setLoading(false);
      return;
    }
    try {
      await configureAuthHeader();
      const response = await axios.get(`${BACKEND_URL}/api/early-salary/history/${id}`);
      setRequests(response.data.history || []);
    } catch (error) {
      console.error('Error fetching history:', error);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  const onRefresh = () => {
    setRefreshing(true);
    fetchHistory();
  };

  const handleDocumentAction = async (request: any, action: 'view' | 'download') => {
    const doc = firstGeneratedDocument(request);
    if (!doc?.id) {
      showAlert('Document Pending', 'Advice document is not generated yet.');
      return;
    }
    try {
      if (action === 'view') await openGeneratedDocument(doc.id, doc.document_name);
      else await downloadGeneratedDocument(doc.id, doc.document_name);
    } catch (e: any) {
      showAlert('Error', e.response?.data?.detail || 'Unable to open advice document');
    }
  };

  const completedRequests = requests.filter((request) => getRequestBucket(request) === 'completed');
  const pendingRequests = requests.filter((request) => getRequestBucket(request) === 'pending');
  const cancelledRequests = requests.filter((request) => getRequestBucket(request) === 'cancelled');
  const totalWithdrawn = completedRequests.reduce((sum, request) => sum + (toAmount(request.disbursed_amount) || toAmount(request.advance_amount)), 0);

  if (loading) {
    return (
      <View style={styles.loadingContainer}>
        <ActivityIndicator size="large" color="#2563eb" />
      </View>
    );
  }

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => router.back()} style={styles.headerButton}>
          <Ionicons name="arrow-back" size={22} color="#0f172a" />
        </TouchableOpacity>
        <View style={styles.headerCopy}>
          <Text style={styles.headerTitle}>Early Salary History</Text>
          <Text style={styles.headerSubtitle}>Track all your early salary requests</Text>
        </View>
        <TouchableOpacity style={styles.helpButton}>
          <Ionicons name="help-circle-outline" size={21} color="#0f172a" />
        </TouchableOpacity>
      </View>

      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.scrollContent}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor="#2563eb" />}
      >
        <View style={styles.heroCard}>
          <View style={styles.heroText}>
            <Text style={styles.heroLabel}>Total Withdrawn</Text>
            <Text style={styles.heroAmount}>{formatMoney(totalWithdrawn)}</Text>
            <Text style={styles.heroSub}>Across {requests.length} request{requests.length === 1 ? '' : 's'}</Text>
          </View>

          <View style={styles.heroIllustration}>
            <View style={styles.clockCard}>
              <MaterialCommunityIcons name="history" size={29} color="#dbeafe" style={styles.historyIcon} />
              <View style={styles.clockCircle}>
                <Ionicons name="time-outline" size={42} color="#fff" />
              </View>
            </View>
          </View>

          <View style={styles.statusGrid}>
            {[
              { label: 'Completed', value: completedRequests.length, icon: 'checkmark-circle-outline', bg: '#dcfce7', color: '#16a34a' },
              { label: 'Pending', value: pendingRequests.length, icon: 'time-outline', bg: '#ffedd5', color: '#f97316' },
              { label: 'Cancelled', value: cancelledRequests.length, icon: 'close-circle-outline', bg: '#f3e8ff', color: '#7c3aed' },
            ].map((item) => (
              <View key={item.label} style={styles.statusItem}>
                <View style={[styles.statusIcon, { backgroundColor: item.bg }]}>
                  <Ionicons name={item.icon as any} size={18} color={item.color} />
                </View>
                <View>
                  <Text style={styles.statusCount}>{item.value}</Text>
                  <Text style={styles.statusLabel}>{item.label}</Text>
                </View>
              </View>
            ))}
          </View>
        </View>

        <View style={styles.sectionHeader}>
          <Text style={styles.sectionTitle}>Recent Requests</Text>
          <TouchableOpacity style={styles.filterButton}>
            <Text style={styles.filterText}>Filter</Text>
            <Ionicons name="filter-outline" size={15} color="#2563eb" />
          </TouchableOpacity>
        </View>

        {requests.length === 0 ? (
          <View style={styles.emptyCard}>
            <MaterialCommunityIcons name="cash-clock" size={46} color="#93c5fd" />
            <Text style={styles.emptyTitle}>No Requests Yet</Text>
            <Text style={styles.emptyText}>Your early salary requests will appear here.</Text>
          </View>
        ) : (
          <View style={styles.timelineCard}>
            {requests.map((request, index) => {
              const bucket = getRequestBucket(request);
              const statusStyle = bucket === 'completed'
                ? { label: 'Completed', color: '#16a34a', bg: '#dcfce7', icon: 'checkmark-circle-outline' }
                : bucket === 'cancelled'
                  ? { label: 'Cancelled', color: '#7c3aed', bg: '#f3e8ff', icon: 'close-circle-outline' }
                  : { label: 'Pending', color: '#f97316', bg: '#ffedd5', icon: 'time-outline' };
              const bankLast4 = request.bank_account_last4 || '1234';

              return (
                <TouchableOpacity
                  key={request.id || `${request.request_date}-${index}`}
                  style={styles.requestRow}
                  onPress={() => router.push('/early-salary-request')}
                  activeOpacity={0.78}
                >
                  <View style={styles.timelineRail}>
                    <View style={[styles.timelineDot, { backgroundColor: statusStyle.bg }]}>
                      <Ionicons name={statusStyle.icon as any} size={15} color={statusStyle.color} />
                    </View>
                    {index < requests.length - 1 ? <View style={styles.timelineLine} /> : null}
                  </View>

                  <View style={styles.requestContent}>
                    <Text style={styles.requestAmount}>{formatMoney(request.advance_amount)}</Text>
                    <Text style={styles.requestDate}>{formatRequestDate(request.request_date)}</Text>
                    <View style={[styles.requestStatusPill, { backgroundColor: statusStyle.bg }]}>
                      <Text style={[styles.requestStatusText, { color: statusStyle.color }]}>{statusStyle.label}</Text>
                    </View>
                  </View>

                  <View style={styles.bankBlock}>
                    <Text style={styles.bankLabel}>Bank Account</Text>
                    <Text style={styles.bankValue}>**** {bankLast4}</Text>
                  </View>
                  <View style={styles.docActions}>
                    <TouchableOpacity
                      style={styles.docButton}
                      onPress={(event: any) => { event?.stopPropagation?.(); setSelectedScheduleRequest(request); }}
                    >
                      <MaterialCommunityIcons name="calendar-clock" size={14} color="#2563eb" />
                    </TouchableOpacity>
                  </View>
                  {request.status === 'disbursed' && firstGeneratedDocument(request) ? (
                    <View style={styles.docActions}>
                      <TouchableOpacity style={styles.docButton} onPress={(event: any) => { event?.stopPropagation?.(); handleDocumentAction(request, 'view'); }}>
                        <Ionicons name="eye-outline" size={14} color="#2563eb" />
                      </TouchableOpacity>
                      <TouchableOpacity style={styles.docButton} onPress={(event: any) => { event?.stopPropagation?.(); handleDocumentAction(request, 'download'); }}>
                        <Ionicons name="download-outline" size={14} color="#2563eb" />
                      </TouchableOpacity>
                    </View>
                  ) : null}
                  <Ionicons name="chevron-forward" size={18} color="#64748b" />
                </TouchableOpacity>
              );
            })}
          </View>
        )}

        <View style={styles.ctaCard}>
          <View style={styles.ctaIcon}>
            <MaterialCommunityIcons name="receipt-text-outline" size={22} color="#2563eb" />
          </View>
          <View style={styles.ctaCopy}>
            <Text style={styles.ctaTitle}>Need Early Salary?</Text>
            <Text style={styles.ctaText}>Request salary instantly and manage your finances better.</Text>
          </View>
          <TouchableOpacity style={styles.ctaButton} onPress={() => router.push('/early-salary-request')} activeOpacity={0.85}>
            <Text style={styles.ctaButtonText}>Request Now</Text>
          </TouchableOpacity>
        </View>
      </ScrollView>
      <RepaymentScheduleModal
        visible={!!selectedScheduleRequest}
        request={selectedScheduleRequest}
        onClose={() => setSelectedScheduleRequest(null)}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#f8fafc',
  },
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#f8fafc',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingTop: 10,
    paddingBottom: 12,
    backgroundColor: '#fff',
  },
  headerButton: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerCopy: {
    flex: 1,
    minWidth: 0,
    marginLeft: 8,
  },
  headerTitle: {
    color: '#0f172a',
    fontSize: 18,
    fontWeight: '900',
  },
  headerSubtitle: {
    color: '#64748b',
    fontSize: 11,
    fontWeight: '600',
    marginTop: 3,
  },
  helpButton: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: '#dbe4f0',
  },
  scrollContent: {
    paddingBottom: 20,
  },
  heroCard: {
    marginHorizontal: 0,
    marginTop: 8,
    backgroundColor: '#f0f5ff',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#dbeafe',
    minHeight: 204,
    paddingHorizontal: 16,
    paddingTop: 18,
    overflow: 'hidden',
  },
  heroText: {
    maxWidth: '58%',
  },
  heroLabel: {
    color: '#64748b',
    fontSize: 12,
    fontWeight: '700',
    marginBottom: 12,
  },
  heroAmount: {
    color: '#0f172a',
    fontSize: IS_NARROW ? 27 : 31,
    lineHeight: IS_NARROW ? 33 : 37,
    fontWeight: '900',
  },
  heroSub: {
    color: '#64748b',
    fontSize: 12,
    fontWeight: '700',
    marginTop: 5,
  },
  heroIllustration: {
    position: 'absolute',
    right: 20,
    top: 30,
    width: 134,
    height: 116,
  },
  clockCard: {
    position: 'absolute',
    left: 0,
    top: 12,
    width: 118,
    height: 74,
    borderRadius: 12,
    backgroundColor: '#3b82f6',
    shadowColor: '#2563eb',
    shadowOpacity: 0.28,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 9 },
    elevation: 6,
  },
  historyIcon: {
    position: 'absolute',
    left: 15,
    top: 21,
  },
  clockCircle: {
    position: 'absolute',
    right: -17,
    bottom: -20,
    width: 70,
    height: 70,
    borderRadius: 35,
    backgroundColor: '#3b82f6',
    borderWidth: 4,
    borderColor: '#93c5fd',
    alignItems: 'center',
    justifyContent: 'center',
  },
  statusGrid: {
    position: 'absolute',
    left: 16,
    right: 16,
    bottom: 17,
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  statusItem: {
    flexDirection: 'row',
    alignItems: 'center',
    minWidth: 94,
    gap: 9,
  },
  statusIcon: {
    width: 34,
    height: 34,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  statusCount: {
    color: '#0f172a',
    fontSize: 13,
    fontWeight: '900',
  },
  statusLabel: {
    color: '#64748b',
    fontSize: 10,
    fontWeight: '700',
    marginTop: 2,
  },
  sectionHeader: {
    marginTop: 20,
    marginBottom: 12,
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  sectionTitle: {
    color: '#0f172a',
    fontSize: 15,
    fontWeight: '900',
  },
  filterButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  filterText: {
    color: '#2563eb',
    fontSize: 12,
    fontWeight: '900',
  },
  timelineCard: {
    marginHorizontal: 0,
    backgroundColor: '#fff',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#e5e7eb',
    overflow: 'hidden',
  },
  requestRow: {
    minHeight: 76,
    flexDirection: 'row',
    alignItems: 'center',
    paddingRight: 12,
  },
  timelineRail: {
    width: 42,
    alignItems: 'center',
    alignSelf: 'stretch',
  },
  timelineDot: {
    width: 26,
    height: 26,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 18,
    zIndex: 2,
  },
  timelineLine: {
    position: 'absolute',
    top: 44,
    bottom: -18,
    width: 2,
    backgroundColor: '#dcfce7',
  },
  requestContent: {
    flex: 1,
    minWidth: 0,
    paddingVertical: 13,
  },
  requestAmount: {
    color: '#0f172a',
    fontSize: 14,
    fontWeight: '900',
    marginBottom: 4,
  },
  requestDate: {
    color: '#64748b',
    fontSize: 10,
    fontWeight: '700',
    marginBottom: 6,
  },
  requestStatusPill: {
    alignSelf: 'flex-start',
    borderRadius: 7,
    paddingHorizontal: 7,
    paddingVertical: 3,
  },
  requestStatusText: {
    fontSize: 9,
    fontWeight: '900',
  },
  bankBlock: {
    alignItems: 'flex-end',
    marginLeft: 8,
    marginRight: 6,
  },
  bankLabel: {
    color: '#0f172a',
    fontSize: 10,
    fontWeight: '900',
    marginBottom: 4,
  },
  bankValue: {
    color: '#0f172a',
    fontSize: 10,
    fontWeight: '800',
  },
  docActions: {
    flexDirection: 'row',
    gap: 6,
  },
  docButton: {
    width: 30,
    height: 30,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#eff6ff',
    borderWidth: 1,
    borderColor: '#bfdbfe',
  },
  emptyCard: {
    marginHorizontal: 14,
    backgroundColor: '#fff',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#e5e7eb',
    alignItems: 'center',
    paddingVertical: 38,
    paddingHorizontal: 20,
  },
  emptyTitle: {
    color: '#0f172a',
    fontSize: 16,
    fontWeight: '900',
    marginTop: 12,
  },
  emptyText: {
    color: '#64748b',
    fontSize: 12,
    fontWeight: '600',
    marginTop: 5,
    textAlign: 'center',
  },
  ctaCard: {
    marginHorizontal: 14,
    marginTop: 18,
    backgroundColor: '#f8fbff',
    borderRadius: 13,
    borderWidth: 1,
    borderColor: '#e5edff',
    padding: 14,
    flexDirection: 'row',
    alignItems: 'center',
  },
  ctaIcon: {
    width: 42,
    height: 42,
    borderRadius: 13,
    backgroundColor: '#eef2ff',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  ctaCopy: {
    flex: 1,
    minWidth: 0,
  },
  ctaTitle: {
    color: '#0f172a',
    fontSize: 13,
    fontWeight: '900',
    marginBottom: 4,
  },
  ctaText: {
    color: '#64748b',
    fontSize: 10,
    lineHeight: 14,
    fontWeight: '600',
  },
  ctaButton: {
    backgroundColor: '#2563eb',
    borderRadius: 7,
    paddingHorizontal: 12,
    paddingVertical: 9,
    marginLeft: 8,
  },
  ctaButtonText: {
    color: '#fff',
    fontSize: 10,
    fontWeight: '900',
  },
});
