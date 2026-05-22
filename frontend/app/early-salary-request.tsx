import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  TextInput,
  SafeAreaView,
  KeyboardAvoidingView,
  Platform,
  Alert,
  ActivityIndicator,
} from 'react-native';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { router } from 'expo-router';
import axios from 'axios';
import AsyncStorage from '@react-native-async-storage/async-storage';

import { BACKEND_URL } from "../constants";

interface EligibilityData {
  eligible: boolean;
  max_advance_amount?: number;
  max_total_advance?: number;
  total_amount_requested?: number;
  monthly_salary?: number;
  max_salary_percentage?: number;
  bank_account?: string;
  bank_name?: string;
  reason?: string;
  requests_this_month?: number;
  max_requests_per_month?: number;
  remaining_requests?: number;
}

export default function EarlySalaryRequest() {
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [eligibility, setEligibility] = useState<EligibilityData | null>(null);
  const [amount, setAmount] = useState('');
  const [selectedAmount, setSelectedAmount] = useState<number | null>(null);
  const [platformFee, setPlatformFee] = useState(0);
  const [disbursedAmount, setDisbursedAmount] = useState(0);
  const [employeeId, setEmployeeId] = useState('');
  const [requestSubmitted, setRequestSubmitted] = useState(false);
  const [submittedRequest, setSubmittedRequest] = useState<any>(null);
  const [feeSlabs, setFeeSlabs] = useState<Array<{min_amount: number, max_amount: number, fee: number}>>([]);

  useEffect(() => { loadEmployeeAndCheck(); }, []);

  const loadEmployeeAndCheck = async () => {
    try {
      const userData = await AsyncStorage.getItem('user');
      if (userData) {
        const parsed = JSON.parse(userData);
        setEmployeeId(parsed.employee_id);
        try {
          const employeeRes = await axios.get(`${BACKEND_URL}/api/employee/${parsed.employee_id}`);
          const employerId = employeeRes.data.employee?.employer_id;
          const settingsUrl = employerId
            ? `${BACKEND_URL}/api/admin/platform-settings?employer_id=${employerId}`
            : `${BACKEND_URL}/api/admin/platform-settings`;
          const settingsRes = await axios.get(settingsUrl);
          if (settingsRes.data.settings?.fee_slabs) setFeeSlabs(settingsRes.data.settings.fee_slabs);
        } catch {
          setFeeSlabs([
            { min_amount: 0, max_amount: 25000, fee: 499 },
            { min_amount: 25001, max_amount: 50000, fee: 699 },
            { min_amount: 50001, max_amount: 100000, fee: 999 },
          ]);
        }
        await checkEligibility(parsed.employee_id);
      }
    } catch (error) { setLoading(false); }
  };

  useEffect(() => {
    if (amount) {
      const n = parseFloat(amount);
      if (!isNaN(n) && n > 0) {
        const fee = calculatePlatformFee(n);
        setPlatformFee(fee);
        setDisbursedAmount(n - fee);
      } else { setPlatformFee(0); setDisbursedAmount(0); }
    } else { setPlatformFee(0); setDisbursedAmount(0); }
  }, [amount, feeSlabs]);

  const checkEligibility = async (empId?: string) => {
    const id = empId || employeeId;
    if (!id) { setLoading(false); return; }
    try {
      const response = await axios.get(`${BACKEND_URL}/api/early-salary/eligibility/${id}`);
      setEligibility(response.data);
    } catch { Alert.alert('Error', 'Failed to check eligibility'); }
    finally { setLoading(false); }
  };

  const calculatePlatformFee = (amount: number): number => {
    if (feeSlabs.length > 0) {
      const sorted = [...feeSlabs].sort((a, b) => a.min_amount - b.min_amount);
      for (const slab of sorted)
        if (amount >= slab.min_amount && amount <= slab.max_amount) return slab.fee;
      const last = sorted[sorted.length - 1];
      if (amount > last.max_amount) return last.fee;
    }
    if (amount <= 25000) return 499;
    if (amount <= 50000) return 699;
    return 999;
  };

  const handleQuickSelect = (pct: number) => {
    if (eligibility?.max_advance_amount) {
      setAmount(Math.floor(eligibility.max_advance_amount * pct).toString());
      setSelectedAmount(pct);
    }
  };

  const handleSubmit = async () => {
    if (!amount || parseFloat(amount) <= 0) { Alert.alert('Invalid Amount', 'Please enter a valid amount'); return; }
    const n = parseFloat(amount);
    if (n < 1000) { Alert.alert('Minimum Amount', 'Minimum advance amount is â‚¹1,000'); return; }
    if (eligibility?.max_advance_amount && n > eligibility.max_advance_amount) {
      Alert.alert('Exceeds Limit', `Maximum is â‚¹${eligibility.max_advance_amount.toLocaleString('en-IN')}`);
      return;
    }
    setSubmitting(true);
    try {
      const response = await axios.post(`${BACKEND_URL}/api/early-salary/request`, {
        employee_id: employeeId, advance_amount: n,
      });
      setSubmittedRequest(response.data.request || response.data);
      setRequestSubmitted(true);
    } catch (error: any) {
      Alert.alert('Error', error.response?.data?.detail || 'Failed to submit request');
    } finally { setSubmitting(false); }
  };

  if (loading) {
    return (
      <View style={s.loader}>
        <ActivityIndicator size="large" color="#111827" />
      </View>
    );
  }

  // â”€â”€ SUCCESS SCREEN â”€â”€
  if (requestSubmitted && submittedRequest) {
    return (
      <SafeAreaView style={s.container}>
        <ScrollView contentContainerStyle={s.successWrap} showsVerticalScrollIndicator={false}>
          <View style={s.successIconBg}>
            <MaterialCommunityIcons name="clock-check-outline" size={52} color="#16a34a" />
          </View>

          <Text style={s.successTitle}>Request Submitted!</Text>
          <Text style={s.successSub}>Awaiting Employer Approval</Text>

          <View style={s.summaryCard}>
            <View style={s.summaryRow}>
              <Text style={s.summaryLabel}>Request Amount</Text>
              <Text style={s.summaryVal}>â‚¹{submittedRequest.advance_amount?.toLocaleString('en-IN')}</Text>
            </View>
            <View style={s.summaryRow}>
              <Text style={s.summaryLabel}>Platform Fee</Text>
              <Text style={[s.summaryVal, { color: '#dc2626' }]}>
                âˆ’ â‚¹{submittedRequest.platform_fee?.toLocaleString('en-IN')}
              </Text>
            </View>
            <View style={s.summaryDivider} />
            <View style={s.summaryRow}>
              <Text style={[s.summaryLabel, { fontWeight: '700', color: '#0f172a' }]}>You'll Receive</Text>
              <Text style={[s.summaryVal, { color: '#16a34a', fontSize: 20 }]}>
                â‚¹{submittedRequest.disbursed_amount?.toLocaleString('en-IN')}
              </Text>
            </View>
          </View>

          <View style={s.pendingCard}>
            <MaterialCommunityIcons name="clock-outline" size={18} color="#d97706" />
            <Text style={s.pendingText}>
              Your employer will review and approve. Amount will be credited to your bank account after approval.
            </Text>
          </View>

          <TouchableOpacity onPress={() => router.replace('/early-salary-history')} style={s.primaryBtn}>
            <Ionicons name="time-outline" size={18} color="#fff" />
            <Text style={s.primaryBtnText}>View Request History</Text>
          </TouchableOpacity>

          <TouchableOpacity style={s.ghostBtn} onPress={() => router.replace('/dashboard')}>
            <Ionicons name="home-outline" size={18} color="#64748b" />
            <Text style={s.ghostBtnText}>Go to Home</Text>
          </TouchableOpacity>
        </ScrollView>
      </SafeAreaView>
    );
  }

  // â”€â”€ NOT ELIGIBLE SCREEN â”€â”€
  if (!eligibility?.eligible) {
    return (
      <SafeAreaView style={s.container}>
        <View style={s.header}>
          <TouchableOpacity onPress={() => router.back()} style={s.backBtn}>
            <Ionicons name="arrow-back" size={22} color="#fff" />
          </TouchableOpacity>
          <Text style={s.headerTitle}>Early Salary</Text>
          <View style={{ width: 38 }} />
        </View>
        <View style={s.notEligWrap}>
          <View style={s.notEligIconBg}>
            <MaterialCommunityIcons name="alert-circle-outline" size={44} color="#dc2626" />
          </View>
          <Text style={s.notEligTitle}>Not Eligible</Text>
          <Text style={s.notEligText}>{eligibility?.reason}</Text>
          <TouchableOpacity onPress={() => router.back()} style={s.primaryBtn}>
            <Text style={s.primaryBtnText}>Back to Home</Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    );
  }

  // â”€â”€ MAIN FORM â”€â”€
  return (
    <SafeAreaView style={s.container}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={{ flex: 1 }}>
        <View style={s.header}>
          <TouchableOpacity onPress={() => router.back()} style={s.backBtn}>
            <Ionicons name="arrow-back" size={22} color="#fff" />
          </TouchableOpacity>
          <Text style={s.headerTitle}>Early Salary Request</Text>
          <View style={{ width: 38 }} />
        </View>

        <ScrollView showsVerticalScrollIndicator={false} style={{ flex: 1 }}>
          {/* Eligibility Card */}
          <View style={s.eligCard}>
            <View style={s.eligHeader}>
              <MaterialCommunityIcons name="shield-check" size={18} color="#16a34a" />
              <Text style={s.eligHeaderText}>You're Eligible</Text>
            </View>

            <View style={s.eligGrid}>
              <View style={s.eligItem}>
                <Text style={s.eligItemLabel}>Monthly Salary</Text>
                <Text style={s.eligItemVal}>â‚¹{eligibility.monthly_salary?.toLocaleString('en-IN')}</Text>
              </View>
              <View style={s.eligItem}>
                <Text style={s.eligItemLabel}>Max Limit ({eligibility.max_salary_percentage || 50}%)</Text>
                <Text style={s.eligItemVal}>
                  â‚¹{(eligibility.max_total_advance || eligibility.max_advance_amount)?.toLocaleString('en-IN')}
                </Text>
              </View>
              {(eligibility.total_amount_requested || 0) > 0 && (
                <View style={s.eligItem}>
                  <Text style={s.eligItemLabel}>Already Requested</Text>
                  <Text style={[s.eligItemVal, { color: '#dc2626' }]}>
                    â‚¹{eligibility.total_amount_requested?.toLocaleString('en-IN')}
                  </Text>
                </View>
              )}
              <View style={[s.eligItem, s.eligItemHighlight]}>
                <Text style={s.eligItemLabel}>Available to Request</Text>
                <Text style={[s.eligItemVal, { color: '#16a34a', fontSize: 18 }]}>
                  â‚¹{eligibility.max_advance_amount?.toLocaleString('en-IN')}
                </Text>
              </View>
            </View>
          </View>

          {/* Quick Select */}
          <View style={s.section}>
            <Text style={s.sectionTitle}>QUICK SELECT</Text>
            <View style={s.quickRow}>
              {[0.25, 0.5, 0.75, 1].map(pct => {
                const active = selectedAmount === pct;
                return (
                  <TouchableOpacity key={pct} onPress={() => handleQuickSelect(pct)} activeOpacity={0.8}
                    style={[s.quickBtn, active && s.quickBtnActive]}>
                    <View style={[s.quickBtnInner, active && { backgroundColor: '#111827' }]}>
                      <Text style={[s.quickBtnPct, active && { color: '#fff' }]}>{pct * 100}%</Text>
                      <Text style={[s.quickBtnAmt, active && { color: 'rgba(255,255,255,0.7)' }]}>
                        â‚¹{Math.floor((eligibility.max_advance_amount || 0) * pct).toLocaleString('en-IN')}
                      </Text>
                    </View>
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>

          {/* Amount Input */}
          <View style={s.section}>
            <Text style={s.sectionTitle}>ENTER AMOUNT</Text>
            <View style={s.amtInput}>
              <Text style={s.amtSymbol}>â‚¹</Text>
              <TextInput
                style={s.amtField}
                placeholder="0"
                keyboardType="numeric"
                value={amount}
                placeholderTextColor="#94a3b8"
                onChangeText={text => { setAmount(text); setSelectedAmount(null); }}
              />
            </View>
          </View>

          {/* Fee Breakdown */}
          {amount && parseFloat(amount) > 0 && (
            <View style={s.breakdownCard}>
              <Text style={s.breakdownTitle}>FEE BREAKDOWN</Text>
              <View style={s.breakdownRow}>
                <Text style={s.breakdownLabel}>Advance Amount</Text>
                <Text style={s.breakdownVal}>â‚¹{parseFloat(amount).toLocaleString('en-IN')}</Text>
              </View>
              <View style={s.breakdownRow}>
                <Text style={s.breakdownLabel}>Platform Fee</Text>
                <Text style={[s.breakdownVal, { color: '#dc2626' }]}>âˆ’ â‚¹{platformFee.toLocaleString('en-IN')}</Text>
              </View>
              <View style={s.breakdownDivider} />
              <View style={s.breakdownRow}>
                <Text style={[s.breakdownLabel, { fontWeight: '700', color: '#0f172a' }]}>You'll Receive</Text>
                <Text style={[s.breakdownVal, { color: '#16a34a', fontSize: 18 }]}>â‚¹{disbursedAmount.toLocaleString('en-IN')}</Text>
              </View>
            </View>
          )}

          {/* Bank Details */}
          <View style={s.bankCard}>
            <View style={s.bankIcon}>
              <MaterialCommunityIcons name="bank" size={20} color="#64748b" />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={s.bankName}>{eligibility.bank_name || 'Bank'}</Text>
              <Text style={s.bankAcct}>Account: {eligibility.bank_account || 'â€”'}</Text>
            </View>
            <View style={s.bankBadge}>
              <Text style={s.bankBadgeText}>Transfer</Text>
            </View>
          </View>

          {/* Info */}
          <View style={s.infoCard}>
            <MaterialCommunityIcons name="information-outline" size={16} color="#64748b" />
            <Text style={s.infoText}>
              Amount will be deducted from next month's salary. Requests used: {eligibility.requests_this_month || 0} / {eligibility.max_requests_per_month || 5}
            </Text>
          </View>

          {/* Submit */}
          <TouchableOpacity
            style={[s.submitWrap, (!amount || parseFloat(amount) <= 0 || submitting) && s.submitDisabled]}
            onPress={handleSubmit}
            disabled={!amount || parseFloat(amount) <= 0 || submitting}
            activeOpacity={0.85}
          >
            {submitting ? (
              <ActivityIndicator color="#fff" />
            ) : (
              <>
                <Text style={s.submitText}>Request Early Salary</Text>
                <Ionicons name="arrow-forward" size={18} color="#fff" />
              </>
            )}
          </TouchableOpacity>

          <View style={{ height: 40 }} />
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#f1f5f9' },
  loader: { flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: '#f1f5f9' },

  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: '#111827', paddingHorizontal: 20, paddingVertical: 14 },
  headerTitle: { fontSize: 17, fontWeight: '700', color: '#fff' },
  backBtn: { width: 38, height: 38, borderRadius: 12, backgroundColor: 'rgba(255,255,255,0.18)', justifyContent: 'center', alignItems: 'center' },

  section: { paddingHorizontal: 16, marginBottom: 16 },
  sectionTitle: { fontSize: 11, fontWeight: '700', color: '#94a3b8', marginBottom: 10, letterSpacing: 0.8 },

  eligCard: {
    margin: 16, backgroundColor: '#fff', borderRadius: 14,
    borderWidth: 1, borderColor: '#e5e7eb',
  },
  eligHeader: {
    flexDirection: 'row', alignItems: 'center', gap: 8,
    padding: 14, borderBottomWidth: 1, borderBottomColor: '#dcfce7',
    backgroundColor: '#f0fdf4', borderTopLeftRadius: 14, borderTopRightRadius: 14,
  },
  eligHeaderText: { fontSize: 14, fontWeight: '700', color: '#16a34a' },
  eligGrid: { padding: 14, gap: 4 },
  eligItem: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: '#f1f5f9' },
  eligItemHighlight: { borderBottomWidth: 0, paddingTop: 14 },
  eligItemLabel: { fontSize: 14, color: '#64748b' },
  eligItemVal: { fontSize: 15, fontWeight: '700', color: '#0f172a' },

  quickRow: { flexDirection: 'row', gap: 10 },
  quickBtn: { flex: 1, borderRadius: 12, overflow: 'hidden', borderWidth: 1.5, borderColor: '#e5e7eb' },
  quickBtnActive: { borderColor: '#111827' },
  quickBtnInner: { padding: 12, alignItems: 'center', gap: 4, backgroundColor: '#fff' },
  quickBtnPct: { fontSize: 16, fontWeight: '800', color: '#0f172a' },
  quickBtnAmt: { fontSize: 10, color: '#94a3b8', textAlign: 'center' },

  amtInput: {
    flexDirection: 'row', alignItems: 'center',
    backgroundColor: '#fff', borderRadius: 12, borderWidth: 1.5, borderColor: '#e5e7eb',
    paddingHorizontal: 18,
  },
  amtSymbol: { fontSize: 28, fontWeight: '800', color: '#111827', marginRight: 8 },
  amtField: { flex: 1, fontSize: 28, fontWeight: '800', color: '#0f172a', paddingVertical: 16 },

  breakdownCard: {
    marginHorizontal: 16, backgroundColor: '#fff', borderRadius: 14, padding: 16, marginBottom: 16,
    borderWidth: 1, borderColor: '#e5e7eb',
  },
  breakdownTitle: { fontSize: 11, fontWeight: '700', color: '#94a3b8', letterSpacing: 0.8, marginBottom: 14 },
  breakdownRow: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 10 },
  breakdownLabel: { fontSize: 14, color: '#64748b' },
  breakdownVal: { fontSize: 15, fontWeight: '700', color: '#0f172a' },
  breakdownDivider: { height: 1, backgroundColor: '#e5e7eb', marginVertical: 10 },

  bankCard: {
    flexDirection: 'row', alignItems: 'center', gap: 14,
    marginHorizontal: 16, backgroundColor: '#fff', borderRadius: 12, padding: 14, marginBottom: 12,
    borderWidth: 1, borderColor: '#e5e7eb',
  },
  bankIcon: { width: 44, height: 44, borderRadius: 12, backgroundColor: '#f8fafc', justifyContent: 'center', alignItems: 'center' },
  bankName: { fontSize: 15, fontWeight: '700', color: '#0f172a', marginBottom: 3 },
  bankAcct: { fontSize: 13, color: '#94a3b8' },
  bankBadge: { backgroundColor: '#f1f5f9', paddingHorizontal: 10, paddingVertical: 5, borderRadius: 8, borderWidth: 1, borderColor: '#e5e7eb' },
  bankBadgeText: { fontSize: 12, fontWeight: '700', color: '#64748b' },

  infoCard: {
    flexDirection: 'row', gap: 10, alignItems: 'flex-start',
    marginHorizontal: 16, backgroundColor: '#fff', borderRadius: 12, padding: 14, marginBottom: 20,
    borderWidth: 1, borderColor: '#e5e7eb',
  },
  infoText: { flex: 1, fontSize: 13, color: '#64748b', lineHeight: 20 },

  submitWrap: {
    marginHorizontal: 16, borderRadius: 12, paddingVertical: 16,
    flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 10,
    backgroundColor: '#111827',
  },
  submitDisabled: { backgroundColor: '#94a3b8' },
  submitText: { fontSize: 16, fontWeight: '700', color: '#fff' },

  notEligWrap: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 40 },
  notEligIconBg: { width: 88, height: 88, borderRadius: 28, backgroundColor: '#fee2e2', justifyContent: 'center', alignItems: 'center', marginBottom: 20 },
  notEligTitle: { fontSize: 24, fontWeight: '800', color: '#0f172a', marginBottom: 10 },
  notEligText: { fontSize: 15, color: '#64748b', textAlign: 'center', lineHeight: 24, marginBottom: 32 },

  successWrap: { flexGrow: 1, alignItems: 'center', padding: 24, paddingTop: 48 },
  successIconBg: { width: 100, height: 100, borderRadius: 32, backgroundColor: '#dcfce7', justifyContent: 'center', alignItems: 'center', marginBottom: 24 },
  successTitle: { fontSize: 28, fontWeight: '800', color: '#0f172a', marginBottom: 6 },
  successSub: { fontSize: 15, color: '#d97706', fontWeight: '700', marginBottom: 28 },
  summaryCard: { width: '100%', backgroundColor: '#fff', borderRadius: 16, padding: 18, marginBottom: 14, borderWidth: 1, borderColor: '#e5e7eb' },
  summaryRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 10 },
  summaryLabel: { fontSize: 14, color: '#64748b' },
  summaryVal: { fontSize: 16, fontWeight: '700', color: '#0f172a' },
  summaryDivider: { height: 1, backgroundColor: '#e5e7eb', marginVertical: 8 },
  pendingCard: {
    flexDirection: 'row', gap: 10, width: '100%',
    backgroundColor: '#fef3c7', borderRadius: 14, padding: 14, marginBottom: 28,
    borderWidth: 1, borderColor: '#fde68a', alignItems: 'flex-start',
  },
  pendingText: { flex: 1, fontSize: 13, color: '#d97706', lineHeight: 20 },
  primaryBtn: {
    width: '100%', backgroundColor: '#111827', borderRadius: 12,
    flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 8,
    paddingVertical: 15, marginBottom: 12,
  },
  primaryBtnText: { fontSize: 16, fontWeight: '700', color: '#fff' },
  ghostBtn: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
    width: '100%', paddingVertical: 14, backgroundColor: '#fff',
    borderRadius: 12, borderWidth: 1, borderColor: '#e5e7eb',
  },
  ghostBtnText: { fontSize: 16, fontWeight: '600', color: '#64748b' },
});
