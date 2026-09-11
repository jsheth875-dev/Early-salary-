import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import MobileSafeScreen from '../components/MobileSafeScreen';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { router } from 'expo-router';
import AsyncStorage from '@react-native-async-storage/async-storage';
import axios from 'axios';

import { BACKEND_URL } from '../constants';

const QUICK_AMOUNTS = [500, 1000, 2000, 5000];

export default function AddFund() {
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [user, setUser] = useState<any>(null);
  const [walletData, setWalletData] = useState<any>(null);
  const [amount, setAmount] = useState('');
  const [successTopup, setSuccessTopup] = useState<any>(null);

  useEffect(() => {
    loadData();
  }, []);

  const loadData = async () => {
    try {
      const userData = await AsyncStorage.getItem('user');
      if (userData) {
        const parsed = JSON.parse(userData);
        setUser(parsed);
        const res = await axios.get(`${BACKEND_URL}/api/wallet/balance/${parsed.employee_id}`);
        setWalletData(res.data);
      }
    } catch (error) {
      console.error('Error loading add fund data:', error);
    } finally {
      setLoading(false);
    }
  };

  const handleAddFund = async () => {
    const amountNum = parseFloat(amount);
    if (!amount || Number.isNaN(amountNum) || amountNum <= 0) {
      Alert.alert('Invalid Amount', 'Please enter a valid amount');
      return;
    }

    setSubmitting(true);
    try {
      const response = await axios.post(`${BACKEND_URL}/api/wallet/add-fund`, {
        employee_id: user?.employee_id,
        amount: amountNum,
        payment_method: 'UPI',
        note: 'Mobile wallet top-up',
      });
      setSuccessTopup(response.data.topup);
    } catch (error: any) {
      Alert.alert('Error', error.response?.data?.detail || 'Failed to add fund');
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <MobileSafeScreen style={styles.container}>
        <View style={styles.loader}>
          <ActivityIndicator size="large" color="#2563eb" />
        </View>
      </MobileSafeScreen>
    );
  }

  if (successTopup) {
    return (
      <MobileSafeScreen style={styles.container}>
        <View style={styles.successContainer}>
          <View style={styles.successIcon}>
            <MaterialCommunityIcons name="wallet-plus-outline" size={76} color="#2563eb" />
          </View>
          <Text style={styles.successTitle}>Funds Added</Text>
          <Text style={styles.successSubtitle}>Your wallet balance has been updated.</Text>

          <View style={styles.successCard}>
            <View style={styles.successRow}>
              <Text style={styles.successLabel}>Added Amount</Text>
              <Text style={styles.successValue}>Rs. {successTopup.amount?.toLocaleString('en-IN')}</Text>
            </View>
            <View style={styles.successRow}>
              <Text style={styles.successLabel}>Payment Method</Text>
              <Text style={styles.successValue}>{successTopup.payment_method}</Text>
            </View>
            <View style={styles.successRow}>
              <Text style={styles.successLabel}>Status</Text>
              <Text style={[styles.successValue, { color: '#2563eb' }]}>Completed</Text>
            </View>
          </View>

          <TouchableOpacity style={styles.primaryBtn} onPress={() => router.replace('/wallet')}>
            <Ionicons name="wallet-outline" size={20} color="#fff" />
            <Text style={styles.primaryBtnText}>Back to Wallet</Text>
          </TouchableOpacity>
        </View>
      </MobileSafeScreen>
    );
  }

  return (
    <MobileSafeScreen style={styles.container}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => router.replace('/wallet')} style={styles.backButton}>
          <Ionicons name="arrow-back" size={24} color="#0f172a" />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Add Fund</Text>
        <View style={{ width: 40 }} />
      </View>

      <ScrollView showsVerticalScrollIndicator={false} style={styles.content}>
        <View style={styles.balanceCard}>
          <Text style={styles.balanceLabel}>Current Wallet Balance</Text>
          <Text style={styles.balanceAmount}>Rs. {walletData?.available_balance?.toLocaleString('en-IN') || '0'}</Text>
          <Text style={styles.balanceSubtext}>Add money instantly for demo wallet testing</Text>
        </View>

        <View style={styles.amountSection}>
          <Text style={styles.sectionTitle}>Enter Amount</Text>
          <View style={styles.amountInputContainer}>
            <Text style={styles.currency}>Rs.</Text>
            <TextInput
              style={styles.amountInput}
              value={amount}
              onChangeText={setAmount}
              placeholder="0"
              placeholderTextColor="#94a3b8"
              keyboardType="numeric"
            />
          </View>

          <View style={styles.quickAmounts}>
            {QUICK_AMOUNTS.map(value => (
              <TouchableOpacity key={value} style={styles.quickAmountBtn} onPress={() => setAmount(String(value))}>
                <Text style={styles.quickAmountText}>Rs. {value.toLocaleString('en-IN')}</Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>

        <View style={styles.infoCard}>
          <Ionicons name="information-circle-outline" size={20} color="#2563eb" />
          <Text style={styles.infoText}>
            This demo flow credits funds immediately. A production app should connect this step to a real payment gateway.
          </Text>
        </View>

        <TouchableOpacity
          style={[
            styles.submitBtn,
            (!amount || parseFloat(amount) <= 0 || submitting) && styles.submitBtnDisabled,
          ]}
          onPress={handleAddFund}
          disabled={!amount || parseFloat(amount) <= 0 || submitting}
        >
          {submitting ? (
            <ActivityIndicator color="#fff" />
          ) : (
            <>
              <Ionicons name="add-circle-outline" size={22} color="#fff" />
              <Text style={styles.submitBtnText}>Add Fund</Text>
            </>
          )}
        </TouchableOpacity>

        <View style={{ height: 40 }} />
      </ScrollView>
    </MobileSafeScreen>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#f5f8ff' },
  loader: { flex: 1, alignItems: 'center', justifyContent: 'center' },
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
  headerTitle: { fontSize: 18, fontWeight: '400', color: '#0f172a' },
  content: { flex: 1, padding: 20 },
  balanceCard: {
    backgroundColor: '#fff',
    borderRadius: 16,
    padding: 24,
    marginBottom: 20,
    borderWidth: 2,
    borderColor: '#2563eb',
  },
  balanceLabel: { alignSelf: 'flex-start', fontSize: 14, color: '#fff', backgroundColor: '#2563eb', paddingHorizontal: 10, paddingVertical: 5, borderRadius: 999, marginBottom: 8, fontWeight: '400' },
  balanceAmount: { fontSize: 36, fontWeight: '400', color: '#0f172a', marginBottom: 4 },
  balanceSubtext: { fontSize: 13, color: '#64748b' },
  amountSection: { marginBottom: 20 },
  sectionTitle: { fontSize: 16, fontWeight: '400', color: '#0f172a', marginBottom: 12 },
  amountInputContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#fff',
    borderRadius: 12,
    borderWidth: 2,
    borderColor: '#dbeafe',
    paddingHorizontal: 16,
    paddingVertical: 16,
    marginBottom: 16,
  },
  currency: { fontSize: 26, fontWeight: '400', color: '#64748b', marginRight: 10 },
  amountInput: { flex: 1, fontSize: 32, fontWeight: '400', color: '#0f172a' },
  quickAmounts: { flexDirection: 'row', gap: 10, marginBottom: 12 },
  quickAmountBtn: {
    flex: 1,
    paddingVertical: 12,
    backgroundColor: '#eff6ff',
    borderRadius: 10,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#dbeafe',
  },
  quickAmountText: { fontSize: 13, fontWeight: '400', color: '#2563eb' },
  infoCard: {
    flexDirection: 'row',
    backgroundColor: '#eff6ff',
    borderRadius: 12,
    padding: 16,
    gap: 10,
    marginBottom: 20,
    borderWidth: 1,
    borderColor: '#dbeafe',
  },
  infoText: { flex: 1, fontSize: 13, color: '#1e3a8a', lineHeight: 20 },
  submitBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    backgroundColor: '#2563eb',
    paddingVertical: 18,
    borderRadius: 14,
  },
  submitBtnDisabled: { backgroundColor: '#94a3b8' },
  submitBtnText: { fontSize: 16, fontWeight: '400', color: '#fff' },
  successContainer: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  successIcon: {
    width: 136,
    height: 136,
    borderRadius: 68,
    backgroundColor: '#dbeafe',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 24,
  },
  successTitle: { fontSize: 28, fontWeight: '400', color: '#0f172a', marginBottom: 8 },
  successSubtitle: { fontSize: 15, color: '#64748b', textAlign: 'center', marginBottom: 24 },
  successCard: {
    width: '100%',
    backgroundColor: '#fff',
    borderRadius: 16,
    padding: 20,
    borderWidth: 1,
    borderColor: '#e5e7eb',
    marginBottom: 20,
  },
  successRow: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 10 },
  successLabel: { fontSize: 14, color: '#64748b' },
  successValue: { fontSize: 15, fontWeight: '400', color: '#0f172a' },
  primaryBtn: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: '#2563eb',
    paddingVertical: 16,
    borderRadius: 12,
  },
  primaryBtnText: { color: '#fff', fontSize: 16, fontWeight: '400' },
});

