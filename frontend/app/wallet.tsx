import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  SafeAreaView,
  ActivityIndicator,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import AsyncStorage from '@react-native-async-storage/async-storage';
import axios from 'axios';

import { BACKEND_URL } from "../constants";
import { useAppTheme } from '../theme';

export default function Wallet() {
  const { colors } = useAppTheme();
  const [loading, setLoading] = useState(true);
  const [user, setUser] = useState<any>(null);
  const [approvedExpenses, setApprovedExpenses] = useState<any[]>([]);
  const [walletBalance, setWalletBalance] = useState(0);

  useEffect(() => {
    loadUserAndExpenses();
  }, []);

  const loadUserAndExpenses = async () => {
    try {
      const userData = await AsyncStorage.getItem('user');
      if (userData) {
        const parsed = JSON.parse(userData);
        setUser(parsed);
        
        // Fetch expenses for this employee
        const [res, balanceRes] = await Promise.all([
          axios.get(`${BACKEND_URL}/api/expenses/${parsed.employee_id}`),
          axios.get(`${BACKEND_URL}/api/wallet/balance/${parsed.employee_id}`),
        ]);
        const allExpenses = res.data.expenses || [];
        
        // Filter only approved expenses
        const approved = allExpenses.filter((exp: any) => exp.status === 'approved');
        setApprovedExpenses(approved);
        
        // Calculate wallet balance = sum of approved expense amounts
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
      <SafeAreaView style={styles.container}>
        <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center' }}>
        <ActivityIndicator size="large" color={colors.primary} />
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backButton}>
          <Ionicons name="arrow-back" size={24} color="#0f172a" />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>My Wallet</Text>
        <View style={{ width: 40 }} />
      </View>

      <ScrollView showsVerticalScrollIndicator={false}>
        {/* Total Balance Card */}
        <View style={[styles.balanceCard, { backgroundColor: colors.primary }]}>
          <Text style={styles.balanceLabel}>Approved Expenses Balance</Text>
          <Text style={styles.balanceAmount}>â‚¹{walletBalance.toLocaleString('en-IN')}</Text>
          <Text style={styles.balanceSubtext}>From {approvedExpenses.length} approved expense(s)</Text>
          
          {/* Withdraw Button */}
          <TouchableOpacity 
            style={styles.withdrawButton}
            onPress={() => router.push('/withdraw')}
            data-testid="withdraw-btn"
          >
            <Ionicons name="arrow-up-circle-outline" size={20} color="#1a1a1a" />
            <Text style={styles.withdrawButtonText}>Withdraw to Bank</Text>
          </TouchableOpacity>
        </View>

        {/* Quick Actions */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Quick Actions</Text>
          <View style={styles.actionsGrid}>
            <TouchableOpacity style={styles.actionCard} onPress={() => router.push('/submit-expense')}>
              <View style={styles.actionIcon}>
                <Ionicons name="add" size={24} color="#fff" />
              </View>
              <Text style={styles.actionLabel}>Submit</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.actionCard} onPress={() => router.push('/withdrawal-history')}>
              <View style={[styles.actionIcon, { backgroundColor: '#16a34a' }]}>
                <Ionicons name="arrow-up" size={24} color="#fff" />
              </View>
              <Text style={styles.actionLabel}>Withdrawals</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.actionCard} onPress={() => router.push('/expense-history')}>
              <View style={styles.actionIcon}>
                <Ionicons name="list" size={24} color="#fff" />
              </View>
              <Text style={styles.actionLabel}>History</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.actionCard} onPress={() => router.push('/withdraw')}>
              <View style={[styles.actionIcon, { backgroundColor: '#2563eb' }]}>
                <Ionicons name="wallet" size={24} color="#fff" />
              </View>
              <Text style={styles.actionLabel}>Withdraw</Text>
            </TouchableOpacity>
          </View>
        </View>

        {/* Approved Expenses */}
        <View style={styles.section}>
          <View style={styles.sectionHeader}>
            <Text style={styles.sectionTitle}>Approved Expenses</Text>
            <TouchableOpacity onPress={() => router.push('/expense-history')}>
              <Text style={styles.viewAll}>View All â†’</Text>
            </TouchableOpacity>
          </View>

          {approvedExpenses.length === 0 ? (
            <View style={styles.emptyState}>
              <Ionicons name="wallet-outline" size={48} color="#94a3b8" />
              <Text style={styles.emptyText}>No approved expenses yet</Text>
              <Text style={styles.emptySubtext}>Submit expenses for approval to see them here</Text>
            </View>
          ) : (
            approvedExpenses.slice(0, 5).map((exp, index) => (
              <View key={exp.id || index} style={styles.transactionCard}>
                <View style={[styles.transactionIcon, { backgroundColor: '#dcfce7' }]}>
                  <Ionicons name="checkmark-circle" size={20} color="#16a34a" />
                </View>
                <View style={styles.transactionInfo}>
                  <Text style={styles.transactionName}>{exp.category || 'Expense'}</Text>
                  <Text style={styles.transactionDate}>
                    {exp.submitted_at ? new Date(exp.submitted_at).toLocaleDateString('en-IN') : '-'}
                  </Text>
                </View>
                <Text style={[styles.transactionAmount, { color: '#16a34a' }]}>
                  +â‚¹{(exp.amount || 0).toLocaleString('en-IN')}
                </Text>
              </View>
            ))
          )}
        </View>

        <View style={{ height: 100 }} />
      </ScrollView>
    </SafeAreaView>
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
    padding: 4,
  },
  headerTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: '#0f172a',
  },
  balanceCard: {
    backgroundColor: '#1a1a1a',
    marginHorizontal: 20,
    marginTop: 20,
    padding: 24,
    borderRadius: 16,
  },
  balanceLabel: {
    fontSize: 13,
    color: 'rgba(255, 255, 255, 0.7)',
    marginBottom: 8,
  },
  balanceAmount: {
    fontSize: 36,
    fontWeight: '700',
    color: '#fff',
    marginBottom: 4,
  },
  balanceSubtext: {
    fontSize: 12,
    color: 'rgba(255, 255, 255, 0.6)',
  },
  section: {
    paddingHorizontal: 20,
    marginTop: 24,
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
    color: '#0f172a',
    marginBottom: 16,
  },
  viewAll: {
    fontSize: 13,
    color: '#64748b',
    fontWeight: '500',
  },
  actionsGrid: {
    flexDirection: 'row',
    gap: 12,
  },
  actionCard: {
    flex: 1,
    alignItems: 'center',
    gap: 8,
  },
  actionIcon: {
    width: 56,
    height: 56,
    borderRadius: 16,
    backgroundColor: '#1a1a1a',
    justifyContent: 'center',
    alignItems: 'center',
  },
  actionLabel: {
    fontSize: 12,
    color: '#64748b',
    fontWeight: '500',
  },
  transactionCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#fff',
    padding: 16,
    borderRadius: 12,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: '#e5e7eb',
  },
  transactionIcon: {
    width: 40,
    height: 40,
    borderRadius: 10,
    backgroundColor: '#f8fafc',
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 12,
  },
  transactionInfo: {
    flex: 1,
  },
  transactionName: {
    fontSize: 15,
    fontWeight: '600',
    color: '#0f172a',
    marginBottom: 4,
  },
  transactionDate: {
    fontSize: 12,
    color: '#94a3b8',
  },
  transactionAmount: {
    fontSize: 16,
    fontWeight: '700',
    color: '#ef4444',
  },
  emptyState: {
    alignItems: 'center',
    paddingVertical: 40,
    backgroundColor: '#fff',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#e5e7eb',
  },
  emptyText: {
    fontSize: 16,
    fontWeight: '600',
    color: '#0f172a',
    marginTop: 16,
  },
  emptySubtext: {
    fontSize: 13,
    color: '#94a3b8',
    marginTop: 4,
    textAlign: 'center',
  },
  withdrawButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: '#fff',
    paddingVertical: 14,
    borderRadius: 12,
    marginTop: 20,
  },
  withdrawButtonText: {
    fontSize: 15,
    fontWeight: '600',
    color: '#1a1a1a',
  },
});
