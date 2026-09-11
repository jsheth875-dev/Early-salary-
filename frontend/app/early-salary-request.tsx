import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  TextInput,
  KeyboardAvoidingView,
  Platform,
  Alert,
  ActivityIndicator,
} from 'react-native';
import MobileSafeScreen from '../components/MobileSafeScreen';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { router } from 'expo-router';
import axios from 'axios';
import AsyncStorage from '@react-native-async-storage/async-storage';

import { BACKEND_URL } from "../constants";
import { configureAuthHeader } from '../lib/auth';

const showRequestAlert = (title: string, message: string) => {
  if (Platform.OS === 'web' && typeof window !== 'undefined') {
    window.alert(`${title}\n${message}`);
    return;
  }
  Alert.alert(title, message);
};

const getRequestErrorMessage = (error: any, fallback: string) => {
  const detail = error?.response?.data?.detail ?? error?.message;
  const status = error?.response?.status ? ` (${error.response.status})` : '';
  if (!detail) return `${fallback}${status}`;
  if (typeof detail === 'string') return `${detail}${status}`;
  if (Array.isArray(detail)) {
    return `${detail.map((item) => item?.msg || JSON.stringify(item)).join('\n')}${status}`;
  }
  return `${detail?.message || JSON.stringify(detail)}${status}`;
};

const REPAYMENT_OPTIONS = [
  { months: 1, label: 'Next Salary' },
  { months: 2, label: '2 Months' },
  { months: 3, label: '3 Months' },
  { months: 6, label: '6 Months' },
];

const normalizeAllowedRepaymentMonths = (value: any) => {
  const raw = Array.isArray(value) ? value : [];
  const allowed = raw.map((item: any) => Number(item)).filter((item: number) => REPAYMENT_OPTIONS.some(option => option.months === item));
  return allowed.length ? REPAYMENT_OPTIONS.map(option => option.months).filter(month => allowed.includes(month)) : REPAYMENT_OPTIONS.map(option => option.months);
};

const sanitizeAmountInput = (value: string) => value.replace(/[^\d]/g, '');
const roundDownToHundred = (value: number) => Math.floor(value / 100) * 100;
const isMultipleOfHundred = (value: number) => Number.isFinite(value) && value > 0 && value % 100 === 0;
const formatWholeMoney = (value?: number) => Math.round(Number(value || 0)).toLocaleString('en-IN', { maximumFractionDigits: 0 });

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
  salary_missing?: boolean;
  allowed_repayment_months?: number[];
}

export default function EarlySalaryRequest() {
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [eligibility, setEligibility] = useState<EligibilityData | null>(null);
  const [amount, setAmount] = useState('');
  const [selectedAmount, setSelectedAmount] = useState<number | null>(null);
  const [platformFee, setPlatformFee] = useState(0);
  const [processingFee, setProcessingFee] = useState(0);
  const [disbursedAmount, setDisbursedAmount] = useState(0);
  const [repaymentMonths, setRepaymentMonths] = useState(1);
  const [employeeId, setEmployeeId] = useState('');
  const [requestSubmitted, setRequestSubmitted] = useState(false);
  const [submittedRequest, setSubmittedRequest] = useState<any>(null);
  const [feeSlabs, setFeeSlabs] = useState<Array<{min_amount: number, max_amount: number, fee: number}>>([]);
  const [platformSettings, setPlatformSettings] = useState<any>({
    fee_slabs: [],
    platform_fee_type: 'amount',
    platform_fee_percentage: 2,
    annual_roi_percentage: 18,
    processing_fee_type: 'amount',
    processing_fee_amount: 499,
    processing_fee_percentage: 1,
  });

  useEffect(() => {
    loadEmployeeAndCheck();
  }, []);

  useEffect(() => {
    const allowedMonths = normalizeAllowedRepaymentMonths(eligibility?.allowed_repayment_months);
    if (!allowedMonths.includes(repaymentMonths)) {
      setRepaymentMonths(allowedMonths[0]);
    }
  }, [eligibility?.allowed_repayment_months, repaymentMonths]);

  const loadEmployeeAndCheck = async () => {
    try {
      await configureAuthHeader();
      const userData = await AsyncStorage.getItem('user');
      if (userData) {
        const parsed = JSON.parse(userData);
        setEmployeeId(parsed.employee_id);
        
        // Employee cannot read Admin settings directly; backend calculates final pricing on submit.
        try {
          await axios.get(`${BACKEND_URL}/api/employee/${parsed.employee_id}`);
        } catch (e) {
          console.log('Could not load fee slabs, using defaults');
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
        const procFee = repaymentMonths > 1 ? calculateProcessingFee(amountNum) : 0;
        setPlatformFee(fee);
        setProcessingFee(procFee);
        setDisbursedAmount(amountNum - fee - procFee);
      } else {
        setPlatformFee(0);
        setProcessingFee(0);
        setDisbursedAmount(0);
      }
    } else {
      setPlatformFee(0);
      setProcessingFee(0);
      setDisbursedAmount(0);
    }
  }, [amount, feeSlabs, repaymentMonths, platformSettings]);

  const checkEligibility = async (empId?: string) => {
    const id = empId || employeeId;
    if (!id) {
      setLoading(false);
      return;
    }
    try {
      const response = await axios.get(`${BACKEND_URL}/api/early-salary/eligibility/${id}`);
      setEligibility(response.data);
    } catch (error: any) {
      console.error('Error checking eligibility:', error);
      showRequestAlert('Error', getRequestErrorMessage(error, 'Failed to check eligibility'));
    } finally {
      setLoading(false);
    }
  };

  const calculatePlatformFee = (amount: number): number => {
    if (repaymentMonths > 1) return 0;
    if ((platformSettings.platform_fee_type || 'amount') === 'percentage') {
      return Math.round((amount * (parseFloat(String(platformSettings.platform_fee_percentage || 0)) / 100)) * 100) / 100;
    }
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

  const calculateProcessingFee = (amount: number): number => {
    if ((platformSettings.processing_fee_type || 'amount') === 'percentage') {
      return Math.round((amount * (parseFloat(String(platformSettings.processing_fee_percentage || 0)) / 100)) * 100) / 100;
    }
    return Math.round((parseFloat(String(platformSettings.processing_fee_amount || 0))) * 100) / 100;
  };

  const handleQuickSelect = (percentage: number) => {
    if (eligibility?.max_advance_amount) {
      const calculatedAmount = roundDownToHundred(eligibility.max_advance_amount * percentage);
      setAmount(calculatedAmount.toString());
      setSelectedAmount(percentage);
    }
  };

  const addMonths = (date: Date, months: number) => {
    const next = new Date(date);
    const day = next.getDate();
    next.setMonth(next.getMonth() + months);
    if (next.getDate() !== day) next.setDate(0);
    return next;
  };

  const getRepaymentSchedule = () => {
    const amountNum = parseFloat(amount) || 0;
    const months = repaymentMonths || 1;
    if (months === 1) {
      return [{
        installment_number: 1,
        due_date: addMonths(new Date(), 1).toISOString().slice(0, 10),
        due_amount: amountNum,
        principal_amount: amountNum,
        interest_amount: 0,
        opening_balance: amountNum,
        closing_balance: 0,
      }];
    }
    const annualRoi = parseFloat(String(platformSettings.annual_roi_percentage || 0));
    const monthlyRate = (annualRoi / 12) / 100;
    const factor = Math.pow(1 + monthlyRate, months);
    const emi = monthlyRate > 0
      ? Math.round((amountNum * monthlyRate * factor / (factor - 1)) * 100) / 100
      : Math.round((amountNum / months) * 100) / 100;
    let outstanding = amountNum;
    return Array.from({ length: months }, (_, index) => {
      const opening = Math.round(outstanding * 100) / 100;
      const interest = Math.round((opening * monthlyRate) * 100) / 100;
      const principal = index === months - 1 ? opening : Math.round(Math.max(0, emi - interest) * 100) / 100;
      const dueAmount = Math.round((principal + interest) * 100) / 100;
      const closing = index === months - 1 ? 0 : Math.round(Math.max(0, opening - principal) * 100) / 100;
      outstanding = closing;
      return {
        installment_number: index + 1,
        due_date: addMonths(new Date(), index + 1).toISOString().slice(0, 10),
        due_amount: dueAmount,
        principal_amount: principal,
        interest_amount: interest,
        opening_balance: opening,
        closing_balance: closing,
      };
    });
  };

  const repaymentOptions = REPAYMENT_OPTIONS.filter(option =>
    normalizeAllowedRepaymentMonths(eligibility?.allowed_repayment_months).includes(option.months)
  );
  const repaymentSchedule = getRepaymentSchedule();
  const totalInterest = repaymentSchedule.reduce((sum, item) => sum + (item.interest_amount || 0), 0);
  const totalRepayment = repaymentSchedule.reduce((sum, item) => sum + (item.due_amount || 0), 0);
  const annualRoi = parseFloat(String(platformSettings.annual_roi_percentage || 0));
  const monthlyRoi = annualRoi / 12;
  const amountNum = parseFloat(amount) || 0;
  const amountIsValidHundredMultiple = !amount || isMultipleOfHundred(amountNum);
  const canSubmit = !!amount && amountNum > 0 && amountIsValidHundredMultiple && !submitting;

  const handleSubmit = async () => {
    if (!amount || parseFloat(amount) <= 0) {
      showRequestAlert('Invalid Amount', 'Please enter a valid amount');
      return;
    }

    const amountNum = parseFloat(amount);

    if (!isMultipleOfHundred(amountNum)) {
      showRequestAlert('Invalid Amount', 'Early salary amount must be in multiples of Rs. 100 only.');
      return;
    }

    if (amountNum < 1000) {
      showRequestAlert('Minimum Amount', 'Minimum advance amount is Rs. 1,000');
      return;
    }

    if (eligibility?.max_advance_amount && amountNum > eligibility.max_advance_amount) {
      showRequestAlert('Exceeds Limit', `Maximum advance amount is Rs. ${formatWholeMoney(eligibility.max_advance_amount)}`);
      return;
    }

    if (!normalizeAllowedRepaymentMonths(eligibility?.allowed_repayment_months).includes(repaymentMonths)) {
      showRequestAlert('Repayment Unavailable', 'Selected repayment option is not enabled. Please choose another option.');
      await checkEligibility(employeeId);
      return;
    }

    setSubmitting(true);

    try {
      const token = await configureAuthHeader();
      if (!token) {
        showRequestAlert('Login Required', 'Please login again before submitting your early salary request.');
        router.replace('/');
        return;
      }
      const response = await axios.post(`${BACKEND_URL}/api/early-salary/request`, {
        employee_id: employeeId,
        advance_amount: amountNum,
        repayment_months: repaymentMonths,
      });

      // Show success screen - NO auto-disbursement, requires employer approval
      setSubmittedRequest(response.data.request || response.data);
      setRequestSubmitted(true);
      
    } catch (error: any) {
      const errorMessage = getRequestErrorMessage(error, 'Failed to submit request');
      showRequestAlert('Error', errorMessage);
      await checkEligibility(employeeId);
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
      <MobileSafeScreen style={styles.container}>
        <ScrollView
          style={styles.successScroll}
          contentContainerStyle={styles.successContainer}
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.successIconContainer}>
            <MaterialCommunityIcons name="clock-check-outline" size={80} color="#2563eb" />
          </View>
          
          <Text style={styles.successTitle}>Request Submitted!</Text>
          <Text style={styles.successSubtitle}>Awaiting Employer Approval</Text>
          
          <View style={styles.successCard}>
            <View style={styles.successRow}>
              <Text style={styles.successLabel}>Request Amount</Text>
              <Text style={styles.successValue}>Rs. {submittedRequest.advance_amount?.toLocaleString('en-IN')}</Text>
            </View>
            <View style={styles.successRow}>
              <Text style={styles.successLabel}>{submittedRequest.repayment_months === 1 ? 'Platform Fee' : 'Processing Fee'}</Text>
              <Text style={styles.successValueNeg}>- Rs. {((submittedRequest.repayment_months === 1 ? submittedRequest.platform_fee : submittedRequest.processing_fee) || 0).toLocaleString('en-IN')}</Text>
            </View>
            {submittedRequest.repayment_months > 1 && (
              <>
                <View style={styles.successRow}>
                  <Text style={styles.successLabel}>Annual ROI</Text>
                  <Text style={styles.successValue}>{submittedRequest.annual_roi_percentage || 0}%</Text>
                </View>
                <View style={styles.successRow}>
                  <Text style={styles.successLabel}>Total Interest</Text>
                  <Text style={styles.successValue}>Rs. {(submittedRequest.interest_amount || 0).toLocaleString('en-IN')}</Text>
                </View>
                <View style={styles.successRow}>
                  <Text style={styles.successLabel}>Total Repayment</Text>
                  <Text style={styles.successValue}>Rs. {((submittedRequest.total_repayment_amount || submittedRequest.repayment_total_amount) || 0).toLocaleString('en-IN')}</Text>
                </View>
              </>
            )}
            <View style={styles.successDivider} />
            <View style={styles.successRow}>
              <Text style={styles.successLabelBold}>You will Receive</Text>
              <Text style={styles.successValueBold}>Rs. {submittedRequest.disbursed_amount?.toLocaleString('en-IN')}</Text>
            </View>
            <View style={styles.successDivider} />
            <View style={styles.successRow}>
              <Text style={styles.successLabel}>Repayment Tenure</Text>
              <Text style={styles.successValue}>{submittedRequest.repayment_months === 1 ? 'Next Salary' : `${submittedRequest.repayment_months} Months`}</Text>
            </View>
            <View style={styles.successRow}>
              <Text style={styles.successLabel}>Installment</Text>
              <Text style={styles.successValue}>Rs. {submittedRequest.installment_amount?.toLocaleString('en-IN')}</Text>
            </View>
            <View style={styles.successRow}>
              <Text style={styles.successLabel}>Repayment Ends</Text>
              <Text style={styles.successValue}>{submittedRequest.repayment_end_date || '-'}</Text>
            </View>
          </View>
          
          <View style={styles.statusCard}>
            <View style={styles.statusBadge}>
              <MaterialCommunityIcons name="clock-outline" size={20} color="#2563eb" />
              <Text style={styles.statusBadgeText}>PENDING APPROVAL</Text>
            </View>
            <Text style={styles.statusInfo}>
              Your employer will review and approve your request. You will receive the amount in your bank account after approval.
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
              <Ionicons name="home-outline" size={20} color="#2563eb" />
              <Text style={styles.successBtnSecondaryText}>Go to Home</Text>
            </TouchableOpacity>
          </View>
        </ScrollView>
      </MobileSafeScreen>
    );
  }

  if (!eligibility?.eligible) {
    return (
      <MobileSafeScreen style={styles.container}>
        <View style={styles.header}>
          <TouchableOpacity onPress={() => router.back()} style={styles.backButton}>
            <Ionicons name="arrow-back" size={24} color="#1f2937" />
          </TouchableOpacity>
          <Text style={styles.headerTitle}>Early Salary</Text>
          <View style={{ width: 40 }} />
        </View>

        <View style={styles.notEligibleContainer}>
          <MaterialCommunityIcons name={eligibility?.facility_disabled || eligibility?.salary_missing ? 'cash-lock' : 'alert-circle-outline'} size={64} color={eligibility?.facility_disabled || eligibility?.salary_missing ? '#94a3b8' : '#ef4444'} />
          <Text style={styles.notEligibleTitle}>{eligibility?.salary_missing ? 'Salary Not Configured' : eligibility?.facility_disabled ? 'Facility Unavailable' : 'Not Eligible'}</Text>
          <Text style={styles.notEligibleText}>{eligibility?.reason}</Text>
          <TouchableOpacity style={styles.backHomeButton} onPress={() => router.back()}>
            <Text style={styles.backHomeButtonText}>Back to Home</Text>
          </TouchableOpacity>
        </View>
      </MobileSafeScreen>
    );
  }

  return (
    <MobileSafeScreen style={styles.container}>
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
              <Text style={styles.eligibilityValue}>Rs. {formatWholeMoney(eligibility.monthly_salary)}</Text>
            </View>
            <View style={styles.eligibilityRow}>
              <Text style={styles.eligibilityLabel}>Max Limit ({eligibility.max_salary_percentage || 50}%)</Text>
              <Text style={styles.eligibilityValue}>
                Rs. {formatWholeMoney(eligibility.max_total_advance || eligibility.max_advance_amount)}
              </Text>
            </View>
            {(eligibility.total_amount_requested || 0) > 0 && (
              <View style={styles.eligibilityRow}>
                <Text style={styles.eligibilityLabel}>Already Requested</Text>
                <Text style={[styles.eligibilityValue, { color: '#dc2626' }]}>
                  Rs. {formatWholeMoney(eligibility.total_amount_requested)}
                </Text>
              </View>
            )}
            <View style={styles.eligibilityRow}>
              <Text style={styles.eligibilityLabel}>Available to Request</Text>
              <Text style={[styles.eligibilityValue, styles.highlightValue]}>
                Rs. {formatWholeMoney(eligibility.max_advance_amount)}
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
                    Rs. {formatWholeMoney(roundDownToHundred((eligibility.max_advance_amount || 0) * percentage))}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
          </View>

          {/* Amount Input */}
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Enter Amount</Text>
            <View style={styles.inputContainer}>
              <Text style={styles.currencySymbol}>Rs. </Text>
              <TextInput
                style={styles.input}
                placeholder="Enter amount"
                keyboardType="numeric"
                value={amount}
                onChangeText={(text) => {
                  setAmount(sanitizeAmountInput(text));
                  setSelectedAmount(null);
                }}
              />
            </View>
            {!amountIsValidHundredMultiple ? (
              <Text style={styles.inputHintError}>Amount must be in multiples of Rs. 100 only.</Text>
            ) : (
              <Text style={styles.inputHint}>Enter amount in multiples of Rs. 100.</Text>
            )}
          </View>

          {/* Repayment Tenure */}
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Repayment Option</Text>
            <View style={styles.repaymentOptions}>
              {repaymentOptions.map((option) => (
                <TouchableOpacity
                  key={option.months}
                  style={[
                    styles.repaymentOption,
                    repaymentMonths === option.months && styles.repaymentOptionActive,
                  ]}
                  onPress={() => setRepaymentMonths(option.months)}
                >
                  <MaterialCommunityIcons
                    name={option.months === 1 ? 'calendar-check' : 'calendar-month'}
                    size={18}
                    color={repaymentMonths === option.months ? '#fff' : '#2563eb'}
                  />
                  <Text style={[
                    styles.repaymentOptionText,
                    repaymentMonths === option.months && styles.repaymentOptionTextActive,
                  ]}>{option.label}</Text>
                </TouchableOpacity>
              ))}
            </View>
          </View>

          {/* Fee & Repayment Breakdown */}
          {amount && parseFloat(amount) > 0 && (
            <View style={styles.breakdownCard}>
              <Text style={styles.breakdownTitle}>Fee & Repayment Breakdown</Text>
              
              <View style={styles.breakdownRow}>
                <Text style={styles.breakdownLabel}>Advance Amount</Text>
                <Text style={styles.breakdownValue}>Rs. {parseFloat(amount).toLocaleString('en-IN')}</Text>
              </View>
              
              <View style={styles.breakdownRow}>
                <Text style={styles.breakdownLabel}>{repaymentMonths === 1 ? 'Platform Fee' : 'Processing Fee'}</Text>
                <Text style={styles.breakdownValueNegative}>- Rs. {(repaymentMonths === 1 ? platformFee : processingFee).toLocaleString('en-IN')}</Text>
              </View>
              {repaymentMonths > 1 && (
                <>
                  <View style={styles.breakdownRow}>
                    <Text style={styles.breakdownLabel}>Annual ROI</Text>
                    <Text style={styles.breakdownValue}>{annualRoi.toFixed(2)}%</Text>
                  </View>
                  <View style={styles.breakdownRow}>
                    <Text style={styles.breakdownLabel}>Monthly ROI</Text>
                    <Text style={styles.breakdownValue}>{monthlyRoi.toFixed(2)}%</Text>
                  </View>
                </>
              )}
              
              <View style={styles.divider} />
              
              <View style={styles.breakdownRow}>
                <Text style={styles.breakdownLabelTotal}>You will Receive</Text>
                <Text style={styles.breakdownValueTotal}>Rs. {disbursedAmount.toLocaleString('en-IN')}</Text>
              </View>

              <View style={styles.divider} />

              <View style={styles.breakdownRow}>
                <Text style={styles.breakdownLabel}>Repayment Tenure</Text>
                <Text style={styles.breakdownValue}>{repaymentMonths === 1 ? 'Next Salary' : `${repaymentMonths} Months`}</Text>
              </View>
              {repaymentMonths > 1 && (
                <>
                  <View style={styles.breakdownRow}>
                    <Text style={styles.breakdownLabel}>Total Interest</Text>
                    <Text style={styles.breakdownValue}>Rs. {totalInterest.toLocaleString('en-IN')}</Text>
                  </View>
                  <View style={styles.breakdownRow}>
                    <Text style={styles.breakdownLabelTotal}>Total Repayment</Text>
                    <Text style={styles.breakdownValueTotal}>Rs. {totalRepayment.toLocaleString('en-IN')}</Text>
                  </View>
                </>
              )}
              {repaymentSchedule.map((item) => (
                <View key={item.installment_number} style={styles.scheduleRow}>
                  <View style={styles.scheduleInfo}>
                    <Text style={styles.scheduleTitle}>Installment {item.installment_number}</Text>
                    <Text style={styles.scheduleDate}>
                      Due {new Date(item.due_date).toLocaleDateString()}
                      {repaymentMonths > 1 ? ` | P Rs. ${item.principal_amount.toLocaleString('en-IN')} + I Rs. ${item.interest_amount.toLocaleString('en-IN')}` : ''}
                    </Text>
                    {repaymentMonths > 1 && (
                      <Text style={styles.scheduleDate}>Outstanding Rs. {item.opening_balance.toLocaleString('en-IN')} to Rs. {item.closing_balance.toLocaleString('en-IN')}</Text>
                    )}
                  </View>
                  <Text style={styles.scheduleAmount}>Rs. {item.due_amount.toLocaleString('en-IN')}</Text>
                </View>
              ))}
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
              Repayment will be deducted through salary as per the selected schedule after employer approval and admin disbursement.
            </Text>
          </View>

          {/* Submit Button */}
          <TouchableOpacity
            style={[
              styles.submitButton,
              !canSubmit && styles.submitButtonDisabled,
            ]}
            onPress={handleSubmit}
            disabled={!canSubmit}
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
    </MobileSafeScreen>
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
    fontWeight: '400',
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
    fontWeight: '400',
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
    fontWeight: '400',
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
    fontWeight: '400',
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
    fontWeight: '400',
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
    fontWeight: '400',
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
    fontWeight: '400',
    color: '#1f2937',
    marginRight: 8,
  },
  input: {
    flex: 1,
    fontSize: 24,
    fontWeight: '400',
    color: '#1f2937',
    paddingVertical: 16,
  },
  inputHint: {
    marginTop: 8,
    fontSize: 12,
    color: '#64748b',
  },
  inputHintError: {
    marginTop: 8,
    fontSize: 12,
    color: '#dc2626',
  },
  repaymentOptions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  repaymentOption: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: '#bfdbfe',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  repaymentOptionActive: {
    backgroundColor: '#2563eb',
    borderColor: '#2563eb',
  },
  repaymentOptionText: {
    fontSize: 13,
    fontWeight: '400',
    color: '#2563eb',
  },
  repaymentOptionTextActive: {
    color: '#fff',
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
    fontWeight: '400',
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
    fontWeight: '400',
    color: '#1f2937',
  },
  breakdownValueNegative: {
    fontSize: 14,
    fontWeight: '400',
    color: '#ef4444',
  },
  divider: {
    height: 1,
    backgroundColor: '#e5e7eb',
    marginVertical: 12,
  },
  breakdownLabelTotal: {
    fontSize: 16,
    fontWeight: '400',
    color: '#1f2937',
  },
  breakdownValueTotal: {
    fontSize: 18,
    fontWeight: '400',
    color: '#2563eb',
  },
  scheduleRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#eff6ff',
    gap: 10,
  },
  scheduleInfo: {
    flex: 1,
  },
  scheduleTitle: {
    fontSize: 13,
    fontWeight: '400',
    color: '#0f172a',
  },
  scheduleDate: {
    fontSize: 12,
    color: '#64748b',
    marginTop: 2,
  },
  scheduleAmount: {
    fontSize: 13,
    fontWeight: '400',
    color: '#2563eb',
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
    fontWeight: '400',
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
    fontWeight: '400',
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
    backgroundColor: '#2563eb',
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
    fontWeight: '400',
  },
  // Success Screen Styles
  successScroll: {
    flex: 1,
    backgroundColor: '#fafafa',
  },
  successContainer: {
    alignItems: 'center',
    paddingHorizontal: 24,
    paddingTop: 28,
    paddingBottom: 116,
    minHeight: '100%',
    backgroundColor: '#fafafa',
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
  successValueNeg: {
    fontSize: 16,
    fontWeight: '400',
    color: '#ef4444',
  },
  successDivider: {
    height: 1,
    backgroundColor: '#e5e7eb',
    marginVertical: 8,
  },
  successLabelBold: {
    fontSize: 16,
    fontWeight: '400',
    color: '#0f172a',
  },
  successValueBold: {
    fontSize: 20,
    fontWeight: '400',
    color: '#2563eb',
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
});

