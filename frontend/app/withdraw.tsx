import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  TextInput,
  ActivityIndicator,
  Alert,
} from 'react-native';
import MobileSafeScreen from '../components/MobileSafeScreen';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { router } from 'expo-router';
import AsyncStorage from '@react-native-async-storage/async-storage';
import axios from 'axios';

import { BACKEND_URL } from "../constants";

export default function Withdraw() {
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [user, setUser] = useState<any>(null);
  const [walletData, setWalletData] = useState<any>(null);
  const [amount, setAmount] = useState('');
  const [requestSubmitted, setRequestSubmitted] = useState(false);
  const [submittedRequest, setSubmittedRequest] = useState<any>(null);

  useEffect(() => {
    loadData();
  }, []);

  const loadData = async () => {
    try {
      const userData = await AsyncStorage.getItem('user');
      if (userData) {
        const parsed = JSON.parse(userData);
        setUser(parsed);
        
        // Fetch wallet balance
        const res = await axios.get(`${BACKEND_URL}/api/wallet/balance/${parsed.employee_id}`);
        setWalletData(res.data);
        
        // Also fetch full employee details to get bank info
        try {
          const empRes = await axios.get(`${BACKEND_URL}/api/employee/${parsed.employee_id}`);
          if (empRes.data.employee) {
            const empData = empRes.data.employee;
            // Update user with bank details
            const updatedUser = {
              ...parsed,
              bank_account: empData.bank_account || parsed.bank_account,
              bank_name: empData.bank_name || parsed.bank_name,
              ifsc_code: empData.ifsc_code || parsed.ifsc_code,
            };
            setUser(updatedUser);
          }
        } catch (e) {
          console.log('Could not fetch employee details');
        }
      }
    } catch (error) {
      console.error('Error loading data:', error);
    } finally {
      setLoading(false);
    }
  };

  const handleWithdraw = async () => {
    if (!amount || parseFloat(amount) <= 0) {
      Alert.alert('Invalid Amount', 'Please enter a valid amount');
      return;
    }

    const amountNum = parseFloat(amount);

    if (amountNum > (walletData?.available_balance || 0)) {
      Alert.alert('Insufficient Balance', `Maximum available: Rs. ${walletData?.available_balance?.toLocaleString('en-IN') || '0'}`);
      return;
    }

    // Check if bank details exist
    if (!user?.bank_account || !user?.bank_name) {
      Alert.alert('Bank Details Required', 'Please update your bank details in profile before withdrawing');
      return;
    }

    setSubmitting(true);

    try {
      console.log('Submitting withdrawal:', { employee_id: user?.employee_id, amount: amountNum });
      const response = await axios.post(`${BACKEND_URL}/api/wallet/withdraw`, {
        employee_id: user?.employee_id,
        amount: amountNum,
      });

      console.log('Withdrawal response:', response.data);
      setSubmittedRequest(response.data.withdrawal);
      setRequestSubmitted(true);
    } catch (error: any) {
      console.error('Withdrawal error:', error.response?.data || error.message);
      Alert.alert('Error', error.response?.data?.detail || 'Failed to submit withdrawal request');
    } finally {
      setSubmitting(false);
    }
  };

  const selectAmount = (value: number) => {
    if (value <= (walletData?.available_balance || 0)) {
      setAmount(value.toString());
    }
  };

  if (loading) {
    return (
      <MobileSafeScreen style={styles.container}>
        <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center' }}>
          <ActivityIndicator size="large" color="#2563eb" />
        </View>
      </MobileSafeScreen>
    );
  }

  // Success Screen
  if (requestSubmitted && submittedRequest) {
    return (
      <MobileSafeScreen style={styles.container}>
        <View style={styles.successContainer}>
          <View style={styles.successIconContainer}>
            <MaterialCommunityIcons name="clock-check-outline" size={80} color="#2563eb" />
          </View>
          
          <Text style={styles.successTitle}>Withdrawal Requested!</Text>
          <Text style={styles.successSubtitle}>Awaiting Employer Approval</Text>
          
          <View style={styles.successCard}>
            <View style={styles.successRow}>
              <Text style={styles.successLabel}>Withdrawal Amount</Text>
              <Text style={styles.successValue}>Rs. {submittedRequest.amount?.toLocaleString('en-IN')}</Text>
            </View>
            <View style={styles.successDivider} />
            <View style={styles.successRow}>
              <Text style={styles.successLabel}>Bank Account</Text>
              <Text style={styles.successValue}>{submittedRequest.bank_account}</Text>
            </View>
            <View style={styles.successRow}>
              <Text style={styles.successLabel}>Bank Name</Text>
              <Text style={styles.successValue}>{submittedRequest.bank_name}</Text>
            </View>
          </View>
          
          <View style={styles.statusCard}>
            <View style={styles.statusBadge}>
              <MaterialCommunityIcons name="clock-outline" size={20} color="#2563eb" />
              <Text style={styles.statusBadgeText}>PENDING APPROVAL</Text>
            </View>
            <Text style={styles.statusInfo}>
              Your employer will review and approve your withdrawal request. The amount will be transferred to your bank account after approval.
            </Text>
          </View>
          
          <View style={styles.successActions}>
            <TouchableOpacity 
              style={styles.successBtnPrimary} 
              onPress={() => router.replace('/withdrawal-history')}
            >
              <Ionicons name="time-outline" size={20} color="#fff" />
              <Text style={styles.successBtnPrimaryText}>View Withdrawal History</Text>
            </TouchableOpacity>
            
            <TouchableOpacity 
              style={styles.successBtnSecondary} 
              onPress={() => router.replace('/wallet')}
            >
              <Ionicons name="wallet-outline" size={20} color="#2563eb" />
              <Text style={styles.successBtnSecondaryText}>Back to Wallet</Text>
            </TouchableOpacity>
          </View>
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
        <Text style={styles.headerTitle}>Withdraw to Bank</Text>
        <View style={{ width: 40 }} />
      </View>

      <ScrollView showsVerticalScrollIndicator={false} style={styles.content}>
        {/* Balance Card */}
        <View style={styles.balanceCard}>
          <Text style={styles.balanceLabel}>Available Balance</Text>
          <Text style={styles.balanceAmount}>Rs. {walletData?.available_balance?.toLocaleString('en-IN') || '0'}</Text>
          <Text style={styles.balanceSubtext}>From {walletData?.approved_expenses_count || 0} approved expenses</Text>
        </View>

        {/* Bank Details */}
        <View style={styles.bankCard}>
          <View style={styles.bankHeader}>
            <Ionicons name="business-outline" size={24} color="#2563eb" />
            <Text style={styles.bankTitle}>Transfer to Bank Account</Text>
          </View>
          {user?.bank_account && user?.bank_name ? (
            <View style={styles.bankDetails}>
              <Text style={styles.bankName}>{user.bank_name}</Text>
              <Text style={styles.bankAccount}>A/C: {user.bank_account}</Text>
              <Text style={styles.bankIfsc}>IFSC: {user?.ifsc_code || 'Not available'}</Text>
            </View>
          ) : (
            <View style={styles.noBankDetails}>
              <Ionicons name="warning-outline" size={32} color="#2563eb" />
              <Text style={styles.noBankTitle}>Bank Details Required</Text>
              <Text style={styles.noBankText}>Please add your bank account details to withdraw funds</Text>
              <TouchableOpacity style={styles.updateBankBtn} onPress={() => router.push('/bank-details')}>
                <Ionicons name="add-circle-outline" size={18} color="#2563eb" />
                <Text style={styles.updateBankText}>Add Bank Details</Text>
              </TouchableOpacity>
            </View>
          )}
        </View>

        {/* Amount Input */}
        <View style={styles.amountSection}>
          <Text style={styles.sectionTitle}>Enter Amount</Text>
          <View style={styles.amountInputContainer}>
            <Text style={styles.rupeeSymbol}>Rs. </Text>
            <TextInput
              style={styles.amountInput}
              value={amount}
              onChangeText={setAmount}
              placeholder="0"
              placeholderTextColor="#94a3b8"
              keyboardType="numeric"
              data-testid="withdraw-amount-input"
            />
          </View>

          {/* Quick Amount Buttons */}
          <View style={styles.quickAmounts}>
            {[500, 1000, 2000, 5000].map(val => (
              <TouchableOpacity
                key={val}
                style={[
                  styles.quickAmountBtn,
                  val > (walletData?.available_balance || 0) && styles.quickAmountBtnDisabled
                ]}
                onPress={() => selectAmount(val)}
                disabled={val > (walletData?.available_balance || 0)}
              >
                <Text style={[
                  styles.quickAmountText,
                  val > (walletData?.available_balance || 0) && styles.quickAmountTextDisabled
                ]}>Rs. {val.toLocaleString('en-IN')}</Text>
              </TouchableOpacity>
            ))}
          </View>

          {/* Withdraw All */}
          {(walletData?.available_balance || 0) > 0 && (
            <TouchableOpacity 
              style={styles.withdrawAllBtn}
              onPress={() => setAmount(walletData?.available_balance?.toString() || '0')}
            >
              <Text style={styles.withdrawAllText}>Withdraw Full Balance</Text>
            </TouchableOpacity>
          )}
        </View>

        {/* Info Card */}
        <View style={styles.infoCard}>
          <Ionicons name="information-circle-outline" size={20} color="#3b82f6" />
          <Text style={styles.infoText}>
            Withdrawal requests require employer approval. Once approved, the amount will be transferred to your registered bank account within 1-2 business days.
          </Text>
        </View>

        {/* Submit Button */}
        <TouchableOpacity
          style={[
            styles.submitBtn,
            (!amount || parseFloat(amount) <= 0 || parseFloat(amount) > (walletData?.available_balance || 0) || !user?.bank_account || !user?.bank_name || submitting) && styles.submitBtnDisabled
          ]}
          onPress={handleWithdraw}
          disabled={!amount || parseFloat(amount) <= 0 || parseFloat(amount) > (walletData?.available_balance || 0) || !user?.bank_account || !user?.bank_name || submitting}
          data-testid="submit-withdraw-btn"
        >
          {submitting ? (
            <ActivityIndicator color="#fff" />
          ) : (
            <>
              <Ionicons name="arrow-up-circle-outline" size={22} color="#fff" />
              <Text style={styles.submitBtnText}>Request Withdrawal</Text>
            </>
          )}
        </TouchableOpacity>

        <View style={{ height: 40 }} />
      </ScrollView>
    </MobileSafeScreen>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#f5f8ff',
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
    flex: 1,
    padding: 20,
  },
  balanceCard: {
    backgroundColor: '#fff',
    borderRadius: 16,
    padding: 24,
    marginBottom: 16,
    borderWidth: 2,
    borderColor: '#2563eb',
  },
  balanceLabel: {
    alignSelf: 'flex-start',
    fontSize: 14,
    color: '#fff',
    backgroundColor: '#2563eb',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    marginBottom: 8,
    fontWeight: '400',
  },
  balanceAmount: {
    fontSize: 36,
    fontWeight: '400',
    color: '#0f172a',
    marginBottom: 4,
  },
  balanceSubtext: {
    fontSize: 13,
    color: '#64748b',
  },
  bankCard: {
    backgroundColor: '#fff',
    borderRadius: 16,
    padding: 20,
    marginBottom: 20,
    borderWidth: 1,
    borderColor: '#e5e7eb',
  },
  bankHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 16,
    paddingBottom: 16,
    borderBottomWidth: 1,
    borderBottomColor: '#f1f5f9',
  },
  bankTitle: {
    fontSize: 16,
    fontWeight: '400',
    color: '#0f172a',
  },
  bankDetails: {
    gap: 4,
  },
  bankName: {
    fontSize: 16,
    fontWeight: '400',
    color: '#0f172a',
  },
  bankAccount: {
    fontSize: 14,
    color: '#64748b',
  },
  bankIfsc: {
    fontSize: 14,
    color: '#64748b',
  },
  updateBankBtn: {
    flexDirection: 'row',
    marginTop: 16,
    paddingVertical: 12,
    paddingHorizontal: 20,
    backgroundColor: '#dbeafe',
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  updateBankText: {
    fontSize: 14,
    fontWeight: '400',
    color: '#2563eb',
  },
  amountSection: {
    marginBottom: 20,
  },
  sectionTitle: {
    fontSize: 16,
    fontWeight: '400',
    color: '#0f172a',
    marginBottom: 12,
  },
  amountInputContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#fff',
    borderRadius: 12,
    borderWidth: 2,
    borderColor: '#e5e7eb',
    paddingHorizontal: 16,
    paddingVertical: 16,
    marginBottom: 16,
  },
  rupeeSymbol: {
    fontSize: 28,
    fontWeight: '400',
    color: '#64748b',
    marginRight: 8,
  },
  amountInput: {
    flex: 1,
    fontSize: 32,
    fontWeight: '400',
    color: '#0f172a',
  },
  quickAmounts: {
    flexDirection: 'row',
    gap: 10,
    marginBottom: 12,
  },
  quickAmountBtn: {
    flex: 1,
    paddingVertical: 12,
    backgroundColor: '#f8fafc',
    borderRadius: 10,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#e5e7eb',
  },
  quickAmountBtnDisabled: {
    backgroundColor: '#f1f5f9',
    borderColor: '#f1f5f9',
  },
  quickAmountText: {
    fontSize: 14,
    fontWeight: '400',
    color: '#0f172a',
  },
  quickAmountTextDisabled: {
    color: '#cbd5e1',
  },
  withdrawAllBtn: {
    paddingVertical: 12,
    backgroundColor: '#dbeafe',
    borderRadius: 10,
    alignItems: 'center',
  },
  withdrawAllText: {
    fontSize: 14,
    fontWeight: '400',
    color: '#2563eb',
  },
  infoCard: {
    flexDirection: 'row',
    backgroundColor: '#eff6ff',
    borderRadius: 12,
    padding: 16,
    gap: 10,
    marginBottom: 20,
  },
  infoText: {
    flex: 1,
    fontSize: 13,
    color: '#1e40af',
    lineHeight: 20,
  },
  submitBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    backgroundColor: '#2563eb',
    paddingVertical: 18,
    borderRadius: 14,
  },
  submitBtnDisabled: {
    backgroundColor: '#94a3b8',
  },
  submitBtnText: {
    fontSize: 16,
    fontWeight: '400',
    color: '#fff',
  },
  // Success Screen Styles
  successContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  successIconContainer: {
    width: 140,
    height: 140,
    borderRadius: 70,
    backgroundColor: '#dbeafe',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 24,
  },
  successTitle: {
    fontSize: 28,
    fontWeight: '400',
    color: '#0f172a',
    marginBottom: 8,
  },
  successSubtitle: {
    fontSize: 16,
    color: '#2563eb',
    fontWeight: '400',
    marginBottom: 24,
  },
  successCard: {
    backgroundColor: '#fff',
    width: '100%',
    padding: 20,
    borderRadius: 16,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: '#e5e7eb',
  },
  successRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 10,
  },
  successLabel: {
    fontSize: 14,
    color: '#64748b',
  },
  successValue: {
    fontSize: 16,
    fontWeight: '400',
    color: '#0f172a',
  },
  successDivider: {
    height: 1,
    backgroundColor: '#e5e7eb',
    marginVertical: 8,
  },
  statusCard: {
    backgroundColor: '#eff6ff',
    width: '100%',
    padding: 20,
    borderRadius: 16,
    marginBottom: 24,
    borderWidth: 1,
    borderColor: '#bfdbfe',
  },
  statusBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 12,
  },
  statusBadgeText: {
    fontSize: 14,
    fontWeight: '400',
    color: '#2563eb',
  },
  statusInfo: {
    fontSize: 14,
    color: '#1e3a8a',
    lineHeight: 22,
  },
  successActions: {
    width: '100%',
    gap: 12,
  },
  successBtnPrimary: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: '#2563eb',
    paddingVertical: 16,
    borderRadius: 12,
  },
  successBtnPrimaryText: {
    fontSize: 16,
    fontWeight: '400',
    color: '#fff',
  },
  successBtnSecondary: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: '#fff',
    paddingVertical: 16,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#e5e7eb',
  },
  successBtnSecondaryText: {
    fontSize: 16,
    fontWeight: '400',
    color: '#2563eb',
  },
  noBankDetails: {
    alignItems: 'center',
    paddingVertical: 20,
  },
  noBankTitle: {
    fontSize: 16,
    fontWeight: '400',
    color: '#0f172a',
    marginTop: 12,
  },
  noBankText: {
    fontSize: 14,
    color: '#64748b',
    marginTop: 4,
    textAlign: 'center',
  },
});

