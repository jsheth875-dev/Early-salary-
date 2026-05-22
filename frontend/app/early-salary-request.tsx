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

  useEffect(() => {
    loadEmployeeAndCheck();
  }, []);

  const loadEmployeeAndCheck = async () => {
    try {
      const userData = await AsyncStorage.getItem('user');
      if (userData) {
        const parsed = JSON.parse(userData);
        setEmployeeId(parsed.employee_id);
        
        // Load fee slabs for this employee's employer
        try {
          const employeeRes = await axios.get(`${BACKEND_URL}/api/employee/${parsed.employee_id}`);
          const employerId = employeeRes.data.employee?.employer_id;
          
          // Get settings (employer-specific or global)
          const settingsUrl = employerId 
            ? `${BACKEND_URL}/api/admin/platform-settings?employer_id=${employerId}`
            : `${BACKEND_URL}/api/admin/platform-settings`;
          const settingsRes = await axios.get(settingsUrl);
          if (settingsRes.data.settings?.fee_slabs) {
            setFeeSlabs(settingsRes.data.settings.fee_slabs);
          }
        } catch (e) {
          console.log('Could not load fee slabs, using defaults');
          // Default slabs if API fails
          setFeeSlabs([
            { min_amount: 0, max_amount: 25000, fee: 499 },
            { min_amount: 25001, max_amount: 50000, fee: 699 },
            { min_amount: 50001, max_amount: 100000, fee: 999 },
          ]);
        }
        
        await checkEligibility(parsed.employee_id);
      }
    } catch (error) {
      console.error('Error loading user:', error);
      setLoading(false);
    }
  };

  useEffect(() => {
    if (amount) {
      const amountNum = parseFloat(amount);
      if (!isNaN(amountNum) && amountNum > 0) {
        const fee = calculatePlatformFee(amountNum);
        setPlatformFee(fee);
        setDisbursedAmount(amountNum - fee);
      } else {
        setPlatformFee(0);
        setDisbursedAmount(0);
      }
    } else {
      setPlatformFee(0);
      setDisbursedAmount(0);
    }
  }, [amount, feeSlabs]);

  const checkEligibility = async (empId?: string) => {
    const id = empId || employeeId;
    if (!id) {
      setLoading(false);
      return;
    }
    try {
      const response = await axios.get(`${BACKEND_URL}/api/early-salary/eligibility/${id}`);
      setEligibility(response.data);
    } catch (error) {
      console.error('Error checking eligibility:', error);
      Alert.alert('Error', 'Failed to check eligibility');
    } finally {
      setLoading(false);
    }
  };

  const calculatePlatformFee = (amount: number): number => {
    // Use dynamic fee slabs from settings
    if (feeSlabs.length > 0) {
      // Sort slabs by min_amount
      const sortedSlabs = [...feeSlabs].sort((a, b) => a.min_amount - b.min_amount);
      
      // Find matching slab
      for (const slab of sortedSlabs) {
        if (amount >= slab.min_amount && amount <= slab.max_amount) {
          return slab.fee;
        }
      }
      
      // If amount exceeds all slabs, use the last slab's fee
      const lastSlab = sortedSlabs[sortedSlabs.length - 1];
      if (amount > lastSlab.max_amount) {
        return lastSlab.fee;
      }
    }
    
    // Fallback to default calculation if no slabs loaded
    if (amount <= 25000) {
      return 499;
    } else if (amount <= 50000) {
      return 699;
    } else if (amount <= 100000) {
      return 999;
    }
    return 999;
  };

  const handleQuickSelect = (percentage: number) => {
    if (eligibility?.max_advance_amount) {
      const calculatedAmount = Math.floor(eligibility.max_advance_amount * percentage);
      setAmount(calculatedAmount.toString());
      setSelectedAmount(percentage);
    }
  };

  const handleSubmit = async () => {
    if (!amount || parseFloat(amount) <= 0) {
      Alert.alert('Invalid Amount', 'Please enter a valid amount');
      return;
    }

    const amountNum = parseFloat(amount);

    if (amountNum < 1000) {
      Alert.alert('Minimum Amount', 'Minimum advance amount is â‚¹1,000');
      return;
    }

    if (eligibility?.max_advance_amount && amountNum > eligibility.max_advance_amount) {
      Alert.alert('Exceeds Limit', `Maximum advance amount is â‚¹${eligibility.max_advance_amount.toLocaleString('en-IN')}`);
      return;
    }

    setSubmitting(true);

    try {
      const response = await axios.post(`${BACKEND_URL}/api/early-salary/request`, {
        employee_id: employeeId,
        advance_amount: amountNum,
      });

      // Show success screen - NO auto-disbursement, requires employer approval
      setSubmittedRequest(response.data.request || response.data);
      setRequestSubmitted(true);
      
    } catch (error: any) {
      const errorMessage = error.response?.data?.detail || 'Failed to submit request';
      Alert.alert('Error', errorMessage);
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <View style={styles.loadingContainer}>
        <ActivityIndicator size="large" color="#1e40af" />
      </View>
    );
  }

  // Success Screen after request submission
  if (requestSubmitted && submittedRequest) {
    return (
      <SafeAreaView style={styles.container}>
        <View style={styles.successContainer}>
          <View style={styles.successIconContainer}>
            <MaterialCommunityIcons name="clock-check-outline" size={80} color="#f59e0b" />
          </View>
          
          <Text style={styles.successTitle}>Request Submitted!</Text>
          <Text style={styles.successSubtitle}>Awaiting Employer Approval</Text>
          
          <View style={styles.successCard}>
            <View style={styles.successRow}>
              <Text style={styles.successLabel}>Request Amount</Text>
              <Text style={styles.successValue}>â‚¹{submittedRequest.advance_amount?.toLocaleString('en-IN')}</Text>
            </View>
            <View style={styles.successRow}>
              <Text style={styles.successLabel}>Platform Fee</Text>
              <Text style={styles.successValueNeg}>- â‚¹{submittedRequest.platform_fee?.toLocaleString('en-IN')}</Text>
            </View>
            <View style={styles.successDivider} />
            <View style={styles.successRow}>
              <Text style={styles.successLabelBold}>You'll Receive</Text>
              <Text style={styles.successValueBold}>â‚¹{submittedRequest.disbursed_amount?.toLocaleString('en-IN')}</Text>
            </View>
          </View>
          
          <View style={styles.statusCard}>
            <View style={styles.statusBadge}>
              <MaterialCommunityIcons name="clock-outline" size={20} color="#f59e0b" />
              <Text style={styles.statusBadgeText}>PENDING APPROVAL</Text>
            </View>
            <Text style={styles.statusInfo}>
              Your employer will review and approve your request. You'll receive the amount in your bank account after approval.
            </Text>
          </View>
          
          <View style={styles.successActions}>
            <TouchableOpacity 
              style={styles.successBtnPrimary} 
              onPress={() => router.replace('/early-salary-history')}
            >
              <Ionicons name="time-outline" size={20} color="#fff" />
              <Text style={styles.successBtnPrimaryText}>View Request History</Text>
            </TouchableOpacity>
            
            <TouchableOpacity 
              style={styles.successBtnSecondary} 
              onPress={() => router.replace('/dashboard')}
            >
              <Ionicons name="home-outline" size={20} color="#1a1a1a" />
              <Text style={styles.successBtnSecondaryText}>Go to Home</Text>
            </TouchableOpacity>
          </View>
        </View>
      </SafeAreaView>
    );
  }

  if (!eligibility?.eligible) {
    return (
      <SafeAreaView style={styles.container}>
        <View style={styles.header}>
          <TouchableOpacity onPress={() => router.back()} style={styles.backButton}>
            <Ionicons name="arrow-back" size={24} color="#1f2937" />
          </TouchableOpacity>
          <Text style={styles.headerTitle}>Early Salary</Text>
          <View style={{ width: 40 }} />
        </View>

        <View style={styles.notEligibleContainer}>
          <MaterialCommunityIcons name="alert-circle-outline" size={64} color="#ef4444" />
          <Text style={styles.notEligibleTitle}>Not Eligible</Text>
          <Text style={styles.notEligibleText}>{eligibility?.reason}</Text>
          <TouchableOpacity style={styles.backHomeButton} onPress={() => router.back()}>
            <Text style={styles.backHomeButtonText}>Back to Home</Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.container}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        style={{ flex: 1 }}
      >
        <View style={styles.header}>
          <TouchableOpacity onPress={() => router.back()} style={styles.backButton}>
            <Ionicons name="arrow-back" size={24} color="#1f2937" />
          </TouchableOpacity>
          <Text style={styles.headerTitle}>Early Salary Request</Text>
          <View style={{ width: 40 }} />
        </View>

        <ScrollView showsVerticalScrollIndicator={false}>
          {/* Eligibility Info */}
          <View style={styles.eligibilityCard}>
            <View style={styles.eligibilityRow}>
              <Text style={styles.eligibilityLabel}>Monthly Salary</Text>
              <Text style={styles.eligibilityValue}>â‚¹{eligibility.monthly_salary?.toLocaleString('en-IN')}</Text>
            </View>
            <View style={styles.eligibilityRow}>
              <Text style={styles.eligibilityLabel}>Max Limit ({eligibility.max_salary_percentage || 50}%)</Text>
              <Text style={styles.eligibilityValue}>
                â‚¹{eligibility.max_total_advance?.toLocaleString('en-IN') || eligibility.max_advance_amount?.toLocaleString('en-IN')}
              </Text>
            </View>
            {(eligibility.total_amount_requested || 0) > 0 && (
              <View style={styles.eligibilityRow}>
                <Text style={styles.eligibilityLabel}>Already Requested</Text>
                <Text style={[styles.eligibilityValue, { color: '#dc2626' }]}>
                  â‚¹{eligibility.total_amount_requested?.toLocaleString('en-IN')}
                </Text>
              </View>
            )}
            <View style={styles.eligibilityRow}>
              <Text style={styles.eligibilityLabel}>Available to Request</Text>
              <Text style={[styles.eligibilityValue, styles.highlightValue]}>
                â‚¹{eligibility.max_advance_amount?.toLocaleString('en-IN')}
              </Text>
            </View>
            <View style={styles.eligibilityRow}>
              <Text style={styles.eligibilityLabel}>Requests Used / Allowed</Text>
              <Text style={styles.eligibilityValue}>
                {eligibility.requests_this_month || 0} / {eligibility.max_requests_per_month || 5}
              </Text>
            </View>
          </View>

          {/* Quick Select Buttons */}
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Quick Select</Text>
            <View style={styles.quickSelectContainer}>
              {[0.25, 0.5, 0.75, 1].map((percentage) => (
                <TouchableOpacity
                  key={percentage}
                  style={[
                    styles.quickSelectButton,
                    selectedAmount === percentage && styles.quickSelectButtonActive,
                  ]}
                  onPress={() => handleQuickSelect(percentage)}
                >
                  <Text
                    style={[
                      styles.quickSelectButtonText,
                      selectedAmount === percentage && styles.quickSelectButtonTextActive,
                    ]}
                  >
                    {percentage * 100}%
                  </Text>
                  <Text style={styles.quickSelectAmount}>
                    â‚¹{Math.floor((eligibility.max_advance_amount || 0) * percentage).toLocaleString('en-IN')}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
          </View>

          {/* Amount Input */}
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Enter Amount</Text>
            <View style={styles.inputContainer}>
              <Text style={styles.currencySymbol}>â‚¹</Text>
              <TextInput
                style={styles.input}
                placeholder="Enter amount"
                keyboardType="numeric"
                value={amount}
                onChangeText={(text) => {
                  setAmount(text);
                  setSelectedAmount(null);
                }}
              />
            </View>
          </View>

          {/* Fee Breakdown */}
          {amount && parseFloat(amount) > 0 && (
            <View style={styles.breakdownCard}>
              <Text style={styles.breakdownTitle}>Fee Breakdown</Text>
              
              <View style={styles.breakdownRow}>
                <Text style={styles.breakdownLabel}>Advance Amount</Text>
                <Text style={styles.breakdownValue}>â‚¹{parseFloat(amount).toLocaleString('en-IN')}</Text>
              </View>
              
              <View style={styles.breakdownRow}>
                <Text style={styles.breakdownLabel}>Platform Fee</Text>
                <Text style={styles.breakdownValueNegative}>- â‚¹{platformFee.toLocaleString('en-IN')}</Text>
              </View>
              
              <View style={styles.divider} />
              
              <View style={styles.breakdownRow}>
                <Text style={styles.breakdownLabelTotal}>You'll Receive</Text>
                <Text style={styles.breakdownValueTotal}>â‚¹{disbursedAmount.toLocaleString('en-IN')}</Text>
              </View>
            </View>
          )}

          {/* Bank Details */}
          <View style={styles.bankCard}>
            <Text style={styles.bankCardTitle}>Transfer Details</Text>
            <View style={styles.bankDetailRow}>
              <MaterialCommunityIcons name="bank" size={20} color="#6b7280" />
              <View style={styles.bankDetailText}>
                <Text style={styles.bankName}>{eligibility.bank_name}</Text>
                <Text style={styles.bankAccount}>Account: {eligibility.bank_account}</Text>
              </View>
            </View>
          </View>

          {/* Terms */}
          <View style={styles.termsCard}>
            <MaterialCommunityIcons name="information" size={20} color="#6b7280" />
            <Text style={styles.termsText}>
              The amount will be auto-deducted from your next month's salary. You can request early salary once per month.
            </Text>
          </View>

          {/* Submit Button */}
          <TouchableOpacity
            style={[
              styles.submitButton,
              (!amount || parseFloat(amount) <= 0 || submitting) && styles.submitButtonDisabled,
            ]}
            onPress={handleSubmit}
            disabled={!amount || parseFloat(amount) <= 0 || submitting}
          >
            {submitting ? (
              <ActivityIndicator color="#fff" />
            ) : (
              <>
                <Text style={styles.submitButtonText}>Request Early Salary</Text>
                <Ionicons name="arrow-forward" size={20} color="#fff" />
              </>
            )}
          </TouchableOpacity>

          <View style={{ height: 40 }} />
        </ScrollView>
      </KeyboardAvoidingView>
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
  notEligibleContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 40,
  },
  notEligibleTitle: {
    fontSize: 24,
    fontWeight: '700',
    color: '#1f2937',
    marginTop: 16,
    marginBottom: 8,
  },
  notEligibleText: {
    fontSize: 16,
    color: '#6b7280',
    textAlign: 'center',
    marginBottom: 24,
  },
  backHomeButton: {
    backgroundColor: '#6366f1',
    paddingHorizontal: 32,
    paddingVertical: 12,
    borderRadius: 12,
  },
  backHomeButtonText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '600',
  },
  eligibilityCard: {
    backgroundColor: '#fff',
    margin: 20,
    padding: 20,
    borderRadius: 16,
    elevation: 2,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 8,
  },
  eligibilityRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#f3f4f6',
  },
  eligibilityLabel: {
    fontSize: 14,
    color: '#6b7280',
  },
  eligibilityValue: {
    fontSize: 14,
    fontWeight: '600',
    color: '#1f2937',
  },
  highlightValue: {
    color: '#1e40af',
    fontSize: 16,
  },
  section: {
    paddingHorizontal: 20,
    marginBottom: 24,
  },
  sectionTitle: {
    fontSize: 16,
    fontWeight: '600',
    color: '#1f2937',
    marginBottom: 12,
  },
  quickSelectContainer: {
    flexDirection: 'row',
    gap: 12,
  },
  quickSelectButton: {
    flex: 1,
    backgroundColor: '#fff',
    padding: 16,
    borderRadius: 12,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  quickSelectButtonActive: {
    borderColor: '#667eea',
    backgroundColor: '#f8f9fe',
  },
  quickSelectButtonText: {
    fontSize: 16,
    fontWeight: '700',
    color: '#64748b',
    marginBottom: 4,
  },
  quickSelectButtonTextActive: {
    color: '#667eea',
  },
  quickSelectAmount: {
    fontSize: 11,
    color: '#9ca3af',
  },
  inputContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#fff',
    borderRadius: 12,
    borderWidth: 2,
    borderColor: '#e5e7eb',
    paddingHorizontal: 16,
  },
  currencySymbol: {
    fontSize: 24,
    fontWeight: '600',
    color: '#1f2937',
    marginRight: 8,
  },
  input: {
    flex: 1,
    fontSize: 24,
    fontWeight: '600',
    color: '#1f2937',
    paddingVertical: 16,
  },
  breakdownCard: {
    backgroundColor: '#fff',
    marginHorizontal: 20,
    padding: 20,
    borderRadius: 16,
    marginBottom: 20,
    elevation: 2,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 8,
  },
  breakdownTitle: {
    fontSize: 16,
    fontWeight: '600',
    color: '#1f2937',
    marginBottom: 16,
  },
  breakdownRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  breakdownLabel: {
    fontSize: 14,
    color: '#6b7280',
  },
  breakdownValue: {
    fontSize: 14,
    fontWeight: '600',
    color: '#1f2937',
  },
  breakdownValueNegative: {
    fontSize: 14,
    fontWeight: '600',
    color: '#ef4444',
  },
  divider: {
    height: 1,
    backgroundColor: '#e5e7eb',
    marginVertical: 12,
  },
  breakdownLabelTotal: {
    fontSize: 16,
    fontWeight: '700',
    color: '#1f2937',
  },
  breakdownValueTotal: {
    fontSize: 18,
    fontWeight: '700',
    color: '#10b981',
  },
  bankCard: {
    backgroundColor: '#fff',
    marginHorizontal: 20,
    padding: 20,
    borderRadius: 16,
    marginBottom: 20,
    elevation: 2,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 8,
  },
  bankCardTitle: {
    fontSize: 14,
    fontWeight: '600',
    color: '#6b7280',
    marginBottom: 12,
  },
  bankDetailRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  bankDetailText: {
    flex: 1,
  },
  bankName: {
    fontSize: 16,
    fontWeight: '600',
    color: '#1f2937',
    marginBottom: 4,
  },
  bankAccount: {
    fontSize: 14,
    color: '#6b7280',
  },
  termsCard: {
    backgroundColor: '#f9fafb',
    marginHorizontal: 20,
    padding: 16,
    borderRadius: 12,
    flexDirection: 'row',
    gap: 12,
    marginBottom: 24,
    borderWidth: 1,
    borderColor: '#e5e7eb',
  },
  termsText: {
    flex: 1,
    fontSize: 13,
    color: '#6b7280',
    lineHeight: 20,
  },
  submitButton: {
    backgroundColor: '#1a1a1a',
    marginHorizontal: 20,
    paddingVertical: 16,
    borderRadius: 12,
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 8,
  },
  submitButtonDisabled: {
    backgroundColor: '#cbd5e1',
  },
  submitButtonText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '700',
  },
  // Success Screen Styles
  successContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
    backgroundColor: '#fafafa',
  },
  successIconContainer: {
    width: 140,
    height: 140,
    borderRadius: 70,
    backgroundColor: '#fef3c7',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 24,
  },
  successTitle: {
    fontSize: 28,
    fontWeight: '700',
    color: '#0f172a',
    marginBottom: 8,
  },
  successSubtitle: {
    fontSize: 16,
    color: '#f59e0b',
    fontWeight: '600',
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
    fontWeight: '600',
    color: '#0f172a',
  },
  successValueNeg: {
    fontSize: 16,
    fontWeight: '600',
    color: '#ef4444',
  },
  successDivider: {
    height: 1,
    backgroundColor: '#e5e7eb',
    marginVertical: 8,
  },
  successLabelBold: {
    fontSize: 16,
    fontWeight: '700',
    color: '#0f172a',
  },
  successValueBold: {
    fontSize: 20,
    fontWeight: '700',
    color: '#16a34a',
  },
  statusCard: {
    backgroundColor: '#fffbeb',
    width: '100%',
    padding: 20,
    borderRadius: 16,
    marginBottom: 24,
    borderWidth: 1,
    borderColor: '#fde68a',
  },
  statusBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 12,
  },
  statusBadgeText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#f59e0b',
  },
  statusInfo: {
    fontSize: 14,
    color: '#92400e',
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
    backgroundColor: '#1a1a1a',
    paddingVertical: 16,
    borderRadius: 12,
  },
  successBtnPrimaryText: {
    fontSize: 16,
    fontWeight: '600',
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
    fontWeight: '600',
    color: '#1a1a1a',
  },
});
