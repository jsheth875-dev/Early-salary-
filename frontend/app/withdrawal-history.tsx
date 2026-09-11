import React, { useCallback, useEffect, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TouchableOpacity,
  ActivityIndicator,
  RefreshControl,
} from 'react-native';
import MobileSafeScreen from '../components/MobileSafeScreen';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { router } from 'expo-router';
import AsyncStorage from '@react-native-async-storage/async-storage';
import axios from 'axios';

import { BACKEND_URL } from "../constants";

const getStatusColor = (status: string) => {
  switch (status) {
    case 'completed': return { bg: '#dbeafe', text: '#2563eb', icon: 'checkmark-circle' };
    case 'approved': return { bg: '#dbeafe', text: '#2563eb', icon: 'checkmark-done' };
    case 'processing': return { bg: '#e0e7ff', text: '#4f46e5', icon: 'sync' };
    case 'rejected': return { bg: '#fee2e2', text: '#dc2626', icon: 'close-circle' };
    default: return { bg: '#dbeafe', text: '#2563eb', icon: 'time' };
  }
};

export default function WithdrawalHistory() {
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [withdrawals, setWithdrawals] = useState<any[]>([]);

  const loadData = useCallback(async () => {
    try {
      const userData = await AsyncStorage.getItem('user');
      if (userData) {
        const parsed = JSON.parse(userData);
        const res = await axios.get(`${BACKEND_URL}/api/wallet/withdrawals/${parsed.employee_id}`);
        setWithdrawals(res.data.withdrawals || []);
      }
    } catch (error) {
      console.error('Error loading data:', error);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const onRefresh = useCallback(() => {
    setRefreshing(true);
    loadData();
  }, [loadData]);

  const keyExtractor = useCallback((item: any, index: number) => String(item.id || index), []);

  const renderWithdrawal = useCallback(({ item: w }: { item: any }) => {
    const statusStyle = getStatusColor(w.status);
    return (
      <View style={styles.card}>
        <View style={styles.cardHeader}>
          <View style={[styles.statusIcon, { backgroundColor: statusStyle.bg }]}>
            <Ionicons name={statusStyle.icon as any} size={24} color={statusStyle.text} />
          </View>
          <View style={styles.cardInfo}>
            <Text style={styles.cardAmount}>Rs. {w.amount?.toLocaleString('en-IN')}</Text>
            <Text style={styles.cardDate}>
              {w.request_date ? new Date(w.request_date).toLocaleDateString('en-IN', {
                day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit'
              }) : '-'}
            </Text>
          </View>
          <View style={[styles.statusBadge, { backgroundColor: statusStyle.bg }]}>
            <Text style={[styles.statusText, { color: statusStyle.text }]}>
              {w.status?.toUpperCase()}
            </Text>
          </View>
        </View>

        <View style={styles.cardDetails}>
          <View style={styles.detailRow}>
            <Text style={styles.detailLabel}>Bank</Text>
            <Text style={styles.detailValue}>{w.bank_name || '-'}</Text>
          </View>
          <View style={styles.detailRow}>
            <Text style={styles.detailLabel}>Account</Text>
            <Text style={styles.detailValue}>{w.bank_account || '-'}</Text>
          </View>
          {w.processed_date && (
            <View style={styles.detailRow}>
              <Text style={styles.detailLabel}>Processed</Text>
              <Text style={styles.detailValue}>
                {new Date(w.processed_date).toLocaleDateString('en-IN')}
              </Text>
            </View>
          )}
          {w.remarks && (
            <View style={styles.remarksBox}>
              <Text style={styles.remarksLabel}>Remarks:</Text>
              <Text style={styles.remarksText}>{w.remarks}</Text>
            </View>
          )}
        </View>
      </View>
    );
  }, []);

  const emptyList = useCallback(() => (
    <View style={styles.emptyState}>
      <MaterialCommunityIcons name="bank-transfer-out" size={64} color="#94a3b8" />
      <Text style={styles.emptyTitle}>No Withdrawals Yet</Text>
      <Text style={styles.emptySubtext}>Your withdrawal history will appear here</Text>
      <TouchableOpacity style={styles.withdrawBtn} onPress={() => router.push('/withdraw')}>
        <Ionicons name="arrow-up-circle-outline" size={20} color="#fff" />
        <Text style={styles.withdrawBtnText}>Make a Withdrawal</Text>
      </TouchableOpacity>
    </View>
  ), []);

  if (loading) {
    return (
      <MobileSafeScreen style={styles.container}>
        <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center' }}>
          <ActivityIndicator size="large" color="#2563eb" />
        </View>
      </MobileSafeScreen>
    );
  }

  return (
    <MobileSafeScreen style={styles.container}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backButton}>
          <Ionicons name="arrow-back" size={24} color="#0f172a" />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Withdrawal History</Text>
        <View style={{ width: 40 }} />
      </View>

      <FlatList
        data={withdrawals}
        contentContainerStyle={withdrawals.length === 0 ? styles.emptyListContent : styles.content}
        keyExtractor={keyExtractor}
        renderItem={renderWithdrawal}
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
        ListEmptyComponent={emptyList}
        ListFooterComponent={<View style={{ height: 40 }} />}
        initialNumToRender={8}
        maxToRenderPerBatch={8}
        windowSize={7}
        updateCellsBatchingPeriod={40}
        removeClippedSubviews={false}
      />
    </MobileSafeScreen>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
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
    borderBottomColor: '#f1f5f9',
  },
  backButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: '#f8fafc',
    justifyContent: 'center',
    alignItems: 'center',
  },
  headerTitle: {
    fontSize: 18,
    fontWeight: '400',
    color: '#0f172a',
  },
  content: {
    padding: 20,
  },
  emptyState: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 80,
    paddingHorizontal: 40,
  },
  emptyTitle: {
    fontSize: 20,
    fontWeight: '400',
    color: '#0f172a',
    marginTop: 20,
  },
  emptySubtext: {
    fontSize: 14,
    color: '#64748b',
    marginTop: 8,
    textAlign: 'center',
  },
  withdrawBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#2563eb',
    paddingHorizontal: 24,
    paddingVertical: 14,
    borderRadius: 12,
    marginTop: 24,
  },
  withdrawBtnText: {
    fontSize: 15,
    fontWeight: '400',
    color: '#fff',
  },
  card: {
    backgroundColor: '#fff',
    borderRadius: 16,
    padding: 20,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: '#e5e7eb',
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 16,
    paddingBottom: 16,
    borderBottomWidth: 1,
    borderBottomColor: '#f1f5f9',
  },
  statusIcon: {
    width: 48,
    height: 48,
    borderRadius: 24,
    justifyContent: 'center',
    alignItems: 'center',
  },
  cardInfo: {
    flex: 1,
    marginLeft: 14,
  },
  cardAmount: {
    fontSize: 22,
    fontWeight: '400',
    color: '#0f172a',
  },
  cardDate: {
    fontSize: 13,
    color: '#64748b',
    marginTop: 2,
  },
  statusBadge: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
  },
  statusText: {
    fontSize: 11,
    fontWeight: '400',
  },
  cardDetails: {
    gap: 8,
  },
  detailRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  detailLabel: {
    fontSize: 14,
    color: '#64748b',
  },
  detailValue: {
    fontSize: 14,
    fontWeight: '400',
    color: '#0f172a',
  },
  remarksBox: {
    backgroundColor: '#dbeafe',
    padding: 12,
    borderRadius: 8,
    marginTop: 8,
  },
  remarksLabel: {
    fontSize: 12,
    fontWeight: '400',
    color: '#1e3a8a',
    marginBottom: 4,
  },
  remarksText: {
    fontSize: 13,
    color: '#1e3a8a',
  },
});

