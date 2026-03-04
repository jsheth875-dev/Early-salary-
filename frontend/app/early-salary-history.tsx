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
} from 'react-native';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { router } from 'expo-router';
import axios from 'axios';
import { format } from 'date-fns';
import AsyncStorage from '@react-native-async-storage/async-storage';

const BACKEND_URL = process.env.EXPO_PUBLIC_BACKEND_URL;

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
}

export default function EarlySalaryHistory() {
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [requests, setRequests] = useState<EarlySalaryRequest[]>([]);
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

  const getStatusColor = (status: string) => {
    switch (status) {
      case 'approved':
        return '#f59e0b';
      case 'disbursed':
        return '#10b981';
      case 'repaid':
        return '#6b7280';
      default:
        return '#6b7280';
    }
  };

  const getStatusIcon = (status: string) => {
    switch (status) {
      case 'approved':
        return 'clock-outline';
      case 'disbursed':
        return 'checkmark-circle';
      case 'repaid':
        return 'checkmark-done-circle';
      default:
        return 'information-circle';
    }
  };

  const getTransferStatusText = (transferStatus: string) => {
    switch (transferStatus) {
      case 'pending':
        return 'Transfer Pending';
      case 'initiated':
        return 'Transfer Initiated';
      case 'completed':
        return 'Transfer Completed';
      default:
        return transferStatus;
    }
  };

  if (loading) {
    return (
      <View style={styles.loadingContainer}>
        <ActivityIndicator size="large" color="#1e40af" />
      </View>
    );
  }

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backButton}>
          <Ionicons name="arrow-back" size={24} color="#1f2937" />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Early Salary History</Text>
        <View style={{ width: 40 }} />
      </View>

      <ScrollView
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
      >
        {requests.length === 0 ? (
          <View style={styles.emptyContainer}>
            <MaterialCommunityIcons name="history" size={64} color="#d1d5db" />
            <Text style={styles.emptyTitle}>No History Yet</Text>
            <Text style={styles.emptyText}>Your early salary requests will appear here</Text>
            <TouchableOpacity
              style={styles.requestButton}
              onPress={() => router.back()}
            >
              <Text style={styles.requestButtonText}>Request Early Salary</Text>
            </TouchableOpacity>
          </View>
        ) : (
          <View style={styles.content}>
            {/* Summary Card */}
            <View style={styles.summaryCard}>
              <View style={styles.summaryRow}>
                <View style={styles.summaryItem}>
                  <Text style={styles.summaryLabel}>Total Requests</Text>
                  <Text style={styles.summaryValue}>{requests.length}</Text>
                </View>
                <View style={styles.summaryDivider} />
                <View style={styles.summaryItem}>
                  <Text style={styles.summaryLabel}>Total Advanced</Text>
                  <Text style={styles.summaryValue}>
                    ₹{requests.reduce((sum, r) => sum + r.advance_amount, 0).toLocaleString('en-IN')}
                  </Text>
                </View>
              </View>
            </View>

            {/* History List */}
            <View style={styles.listContainer}>
              <Text style={styles.listTitle}>Request History</Text>
              {requests.map((request) => (
                <View key={request.id} style={styles.requestCard}>
                  <View style={styles.requestHeader}>
                    <View style={styles.requestHeaderLeft}>
                      <View
                        style={[
                          styles.statusBadge,
                          { backgroundColor: getStatusColor(request.status) + '20' },
                        ]}
                      >
                        <Ionicons
                          name={getStatusIcon(request.status) as any}
                          size={16}
                          color={getStatusColor(request.status)}
                        />
                        <Text
                          style={[
                            styles.statusText,
                            { color: getStatusColor(request.status) },
                          ]}
                        >
                          {request.status.charAt(0).toUpperCase() + request.status.slice(1)}
                        </Text>
                      </View>
                      <Text style={styles.requestDate}>
                        {format(new Date(request.request_date), 'dd MMM yyyy, hh:mm a')}
                      </Text>
                    </View>
                  </View>

                  <View style={styles.amountSection}>
                    <View style={styles.amountRow}>
                      <Text style={styles.amountLabel}>Advance Amount</Text>
                      <Text style={styles.amountValue}>
                        ₹{request.advance_amount.toLocaleString('en-IN')}
                      </Text>
                    </View>
                    <View style={styles.amountRow}>
                      <Text style={styles.feeLabel}>Platform Fee</Text>
                      <Text style={styles.feeValue}>- ₹{request.platform_fee.toLocaleString('en-IN')}</Text>
                    </View>
                    <View style={styles.divider} />
                    <View style={styles.amountRow}>
                      <Text style={styles.disbursedLabel}>Amount Received</Text>
                      <Text style={styles.disbursedValue}>
                        ₹{request.disbursed_amount.toLocaleString('en-IN')}
                      </Text>
                    </View>
                  </View>

                  <View style={styles.transferStatus}>
                    <MaterialCommunityIcons name="bank-transfer" size={16} color="#6b7280" />
                    <Text style={styles.transferStatusText}>
                      {getTransferStatusText(request.transfer_status)}
                    </Text>
                  </View>

                  {request.repaid && request.repayment_date && (
                    <View style={styles.repaymentInfo}>
                      <MaterialCommunityIcons name="check-circle" size={16} color="#10b981" />
                      <Text style={styles.repaymentText}>
                        Repaid on {format(new Date(request.repayment_date), 'dd MMM yyyy')}
                      </Text>
                    </View>
                  )}

                  {!request.repaid && request.status === 'disbursed' && (
                    <View style={styles.pendingRepayment}>
                      <MaterialCommunityIcons name="information" size={16} color="#f59e0b" />
                      <Text style={styles.pendingRepaymentText}>
                        Will be deducted from next salary
                      </Text>
                    </View>
                  )}
                </View>
              ))}
            </View>
          </View>
        )}

        <View style={{ height: 40 }} />
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#fafafa',
  },
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#fafafa',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingVertical: 16,
    backgroundColor: '#fff',
    borderBottomWidth: 1,
    borderBottomColor: '#e5e7eb',
  },
  backButton: {
    padding: 4,
  },
  headerTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: '#1f2937',
  },
  emptyContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 40,
    marginTop: 100,
  },
  emptyTitle: {
    fontSize: 20,
    fontWeight: '700',
    color: '#1f2937',
    marginTop: 16,
    marginBottom: 8,
  },
  emptyText: {
    fontSize: 14,
    color: '#6b7280',
    textAlign: 'center',
    marginBottom: 24,
  },
  requestButton: {
    backgroundColor: '#1e40af',
    paddingHorizontal: 24,
    paddingVertical: 12,
    borderRadius: 12,
  },
  requestButtonText: {
    color: '#fff',
    fontSize: 14,
    fontWeight: '600',
  },
  content: {
    padding: 20,
  },
  summaryCard: {
    backgroundColor: '#fff',
    padding: 20,
    borderRadius: 16,
    marginBottom: 24,
    elevation: 2,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 8,
  },
  summaryRow: {
    flexDirection: 'row',
    justifyContent: 'space-around',
  },
  summaryItem: {
    flex: 1,
    alignItems: 'center',
  },
  summaryLabel: {
    fontSize: 13,
    color: '#6b7280',
    marginBottom: 8,
  },
  summaryValue: {
    fontSize: 24,
    fontWeight: '700',
    color: '#1f2937',
  },
  summaryDivider: {
    width: 1,
    backgroundColor: '#e5e7eb',
    marginHorizontal: 20,
  },
  listContainer: {
    marginBottom: 20,
  },
  listTitle: {
    fontSize: 16,
    fontWeight: '600',
    color: '#1f2937',
    marginBottom: 16,
  },
  requestCard: {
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
  requestHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 16,
  },
  requestHeaderLeft: {
    flex: 1,
  },
  statusBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 12,
    gap: 6,
    marginBottom: 8,
  },
  statusText: {
    fontSize: 13,
    fontWeight: '600',
  },
  requestDate: {
    fontSize: 13,
    color: '#9ca3af',
  },
  amountSection: {
    marginBottom: 12,
  },
  amountRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  amountLabel: {
    fontSize: 14,
    color: '#6b7280',
  },
  amountValue: {
    fontSize: 14,
    fontWeight: '600',
    color: '#1f2937',
  },
  feeLabel: {
    fontSize: 13,
    color: '#9ca3af',
  },
  feeValue: {
    fontSize: 13,
    fontWeight: '500',
    color: '#ef4444',
  },
  divider: {
    height: 1,
    backgroundColor: '#f3f4f6',
    marginVertical: 8,
  },
  disbursedLabel: {
    fontSize: 15,
    fontWeight: '600',
    color: '#1f2937',
  },
  disbursedValue: {
    fontSize: 16,
    fontWeight: '700',
    color: '#10b981',
  },
  transferStatus: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: '#f3f4f6',
  },
  transferStatusText: {
    fontSize: 13,
    color: '#6b7280',
  },
  repaymentInfo: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#d1fae5',
    padding: 10,
    borderRadius: 8,
    marginTop: 12,
  },
  repaymentText: {
    fontSize: 13,
    color: '#10b981',
    fontWeight: '500',
  },
  pendingRepayment: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#fef3c7',
    padding: 10,
    borderRadius: 8,
    marginTop: 12,
  },
  pendingRepaymentText: {
    fontSize: 13,
    color: '#f59e0b',
    fontWeight: '500',
  },
});
