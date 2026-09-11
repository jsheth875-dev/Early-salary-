import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import MobileSafeScreen from '../components/MobileSafeScreen';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import AsyncStorage from '@react-native-async-storage/async-storage';
import axios from 'axios';

import { BACKEND_URL } from '../constants';
import { useAppTheme } from '../theme';
import { configureAuthHeader } from '../lib/auth';

const showAlert = (title: string, message: string) => {
  if (Platform.OS === 'web') window.alert(`${title}\n${message}`);
  else Alert.alert(title, message);
};

const showPaymentComingSoon = () => {
  showAlert('Coming Soon', 'Bill payment is coming soon. This service is not live yet.');
};

const fallbackCategories = [
  { id: 'electricity', name: 'Electricity', icon: 'flash', color: '#f59e0b', tone: '#fef3c7' },
  { id: 'water', name: 'Water', icon: 'water', color: '#0891b2', tone: '#cffafe' },
  { id: 'gas', name: 'Gas', icon: 'fire', color: '#ef4444', tone: '#fee2e2' },
  { id: 'broadband', name: 'Broadband', icon: 'wifi', color: '#7c3aed', tone: '#ede9fe' },
  { id: 'mobile_recharge', name: 'Mobile Recharge', icon: 'cellphone-arrow-down', color: '#16a34a', tone: '#dcfce7' },
  { id: 'mobile_postpaid', name: 'Mobile Bill', icon: 'cellphone-check', color: '#2563eb', tone: '#dbeafe' },
];

const fallbackBillers: Record<string, any[]> = {
  electricity: [
    { id: 'mock_bses', name: 'BSES Rajdhani', fetch_api_type: 'BILL_FETCH', customer_params: ['Consumer Number'] },
    { id: 'mock_tatapower', name: 'Tata Power', fetch_api_type: 'BILL_FETCH', customer_params: ['CA Number'] },
  ],
  water: [{ id: 'mock_water', name: 'City Water Board', fetch_api_type: 'BILL_FETCH', customer_params: ['K Number'] }],
  gas: [{ id: 'mock_gas', name: 'PNG Gas Utility', fetch_api_type: 'BILL_VALIDATE', customer_params: ['BP Number'] }],
  broadband: [{ id: 'mock_broadband', name: 'Fiber Broadband', fetch_api_type: 'BILL_VALIDATE', customer_params: ['Account Number'] }],
  mobile_recharge: [
    { id: 'mock_jio_prepaid', name: 'Jio Prepaid', fetch_api_type: 'BILL_DIRECT', customer_params: ['Mobile Number'] },
    { id: 'mock_airtel_prepaid', name: 'Airtel Prepaid', fetch_api_type: 'BILL_DIRECT', customer_params: ['Mobile Number'] },
    { id: 'mock_vi_prepaid', name: 'Vi Prepaid', fetch_api_type: 'BILL_DIRECT', customer_params: ['Mobile Number'] },
  ],
  mobile_postpaid: [
    { id: 'mock_jio_postpaid', name: 'Jio Postpaid', fetch_api_type: 'BILL_FETCH', customer_params: ['Mobile Number'] },
    { id: 'mock_airtel_postpaid', name: 'Airtel Postpaid', fetch_api_type: 'BILL_FETCH', customer_params: ['Mobile Number'] },
    { id: 'mock_vi_postpaid', name: 'Vi Postpaid', fetch_api_type: 'BILL_FETCH', customer_params: ['Mobile Number'] },
  ],
  loan: [{ id: 'mock_loan', name: 'Loan EMI', fetch_api_type: 'BILL_DIRECT', customer_params: ['Loan Account'] }],
};

const paymentModes = [
  { key: 'UPI', label: 'UPI', icon: 'qrcode-scan' },
  { key: 'Wallet', label: 'Wallet', icon: 'wallet-outline' },
  { key: 'Card', label: 'Card', icon: 'credit-card-outline' },
];

const rechargePlans = [
  { amount: '199', label: '1.5 GB/day', validity: '28 days' },
  { amount: '299', label: '2 GB/day', validity: '28 days' },
  { amount: '479', label: '1.5 GB/day', validity: '56 days' },
  { amount: '719', label: '1.5 GB/day', validity: '84 days' },
];

const normalizeCategory = (cat: any) => {
  const fallback = fallbackCategories.find((item) => item.id === cat.id);
  return {
    ...cat,
    icon: cat.icon || fallback?.icon || 'receipt',
    color: cat.color || fallback?.color || '#2563eb',
    tone: cat.tone || fallback?.tone || '#dbeafe',
  };
};

const formatAmount = (value: number | string | undefined) => {
  const amount = Number(value || 0);
  return amount.toLocaleString('en-IN', { maximumFractionDigits: 0 });
};

const formatDate = (value?: string) => {
  if (!value) return '-';
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return value;
  return parsed.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
};

export default function Pay() {
  const { colors } = useAppTheme();
  const [employeeId, setEmployeeId] = useState('');
  const [categories, setCategories] = useState<any[]>(fallbackCategories);
  const [billers, setBillers] = useState<any[]>([]);
  const [category, setCategory] = useState('');
  const [biller, setBiller] = useState<any>(null);
  const [customerValue, setCustomerValue] = useState('');
  const [amount, setAmount] = useState('');
  const [accountInfo, setAccountInfo] = useState('');
  const [paymentMode, setPaymentMode] = useState('UPI');
  const [billFetch, setBillFetch] = useState<any>(null);
  const [payment, setPayment] = useState<any>(null);
  const [loading, setLoading] = useState(false);
  const [offlineMode, setOfflineMode] = useState(false);
  const [comingSoonCategory, setComingSoonCategory] = useState<any>(null);

  useEffect(() => {
    const load = async () => {
      try {
        await configureAuthHeader();
        const userData = await AsyncStorage.getItem('user');
        if (userData) setEmployeeId(JSON.parse(userData).employee_id || '');
      } catch {}

      try {
        const res = await axios.get(`${BACKEND_URL}/api/bbps/categories`);
        const apiCategories = res.data.categories?.length ? res.data.categories : fallbackCategories;
        setCategories(apiCategories.map(normalizeCategory));
        setOfflineMode(false);
      } catch {
        setCategories(fallbackCategories);
        setOfflineMode(true);
      }
    };
    load();
  }, []);

  const selectedCategory = useMemo(
    () => categories.map(normalizeCategory).find((item) => item.id === category),
    [categories, category],
  );

  const isMobileRecharge = category === 'mobile_recharge';
  const isMobilePostpaid = category === 'mobile_postpaid';
  const step = payment ? 4 : billFetch || biller?.fetch_api_type === 'BILL_DIRECT' ? 3 : biller ? 2 : category ? 1 : 0;
  const paramName = biller?.customer_params?.[0] || 'Account Number';

  const loadBillers = async (cat: string) => {
    setCategory(cat);
    setBiller(null);
    setBillFetch(null);
    setPayment(null);
    setCustomerValue('');
    setAmount('');
    setBillers(fallbackBillers[cat] || []);
    try {
      const res = await axios.get(`${BACKEND_URL}/api/bbps/billers?category=${cat}`);
      setBillers(res.data.billers?.length ? res.data.billers : (fallbackBillers[cat] || []));
      setOfflineMode(false);
    } catch {
      setOfflineMode(true);
    }
  };

  const handleCategoryComingSoon = (cat: any) => {
    setComingSoonCategory(cat);
    setCategory(cat.id);
    setBiller(null);
    setBillFetch(null);
    setPayment(null);
    setCustomerValue('');
    setAmount('');
    setBillers([]);
  };

  const selectBiller = (item: any) => {
    setBiller(item);
    setBillFetch(null);
    setPayment(null);
    setAmount('');
  };

  const continueRecharge = () => {
    if (!biller || !customerValue.trim()) {
      return showAlert('Missing Details', 'Select operator and enter mobile number.');
    }
    if (!/^\d{10}$/.test(customerValue.trim())) {
      return showAlert('Invalid Mobile', 'Enter a valid 10 digit mobile number.');
    }
    if ((parseFloat(amount) || 0) <= 0) {
      return showAlert('Select Plan', 'Choose a recharge plan or enter recharge amount.');
    }
    setBillFetch({
      id: '',
      customer_name: customerValue.trim(),
      bill_number: 'Prepaid recharge',
      due_date: '',
      amount: parseFloat(amount),
      status: 'ready',
      fetch_api_type: 'BILL_DIRECT',
    });
  };

  const fetchBill = async () => {
    if (!biller || !customerValue.trim()) {
      return showAlert('Missing Details', 'Select a biller and enter customer details.');
    }
    if ((isMobilePostpaid || isMobileRecharge) && !/^\d{10}$/.test(customerValue.trim())) {
      return showAlert('Invalid Mobile', 'Enter a valid 10 digit mobile number.');
    }
    setLoading(true);
    try {
      const payload = {
        employee_id: employeeId,
        category,
        biller_id: biller.id,
        biller_name: biller.name,
        customer_params: { [paramName]: customerValue.trim() },
      };
      const res = await axios.post(`${BACKEND_URL}/api/bbps/bill-fetch`, payload);
      setBillFetch(res.data.bill_fetch);
      if (res.data.bill_fetch.amount > 0) setAmount(String(res.data.bill_fetch.amount));
    } catch {
      const demoAmount = biller.fetch_api_type === 'BILL_DIRECT' ? 0 : 1860;
      setBillFetch({
        id: `demo-${Date.now()}`,
        customer_name: 'Demo Customer',
        bill_number: `DEMO${Date.now().toString().slice(-6)}`,
        due_date: new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10),
        amount: demoAmount,
        status: 'success',
      });
      if (demoAmount > 0) setAmount(String(demoAmount));
      setOfflineMode(true);
    } finally {
      setLoading(false);
    }
  };

  const payBill = async () => {
    const paymentAmount = parseFloat(amount) || 0;
    if (!biller || paymentAmount <= 0) return showAlert('Invalid Amount', 'Enter a valid bill amount.');
    showPaymentComingSoon();
    return;
    setLoading(true);
    try {
      const payload = {
        employee_id: employeeId,
        bill_fetch_id: billFetch?.id || '',
        biller_id: biller.id,
        biller_name: biller.name,
        category,
        customer_params: { [paramName]: customerValue.trim() },
        amount: paymentAmount,
        payment_mode: paymentMode,
        account_info: accountInfo || (paymentMode === 'UPI' ? 'employee@upi' : paymentMode),
        idempotency_key: `${employeeId}-${biller.id}-${Date.now()}`,
      };
      const res = await axios.post(`${BACKEND_URL}/api/bbps/payments`, payload);
      setPayment(res.data.payment);
    } catch {
      setPayment({
        status: 'success',
        receipt_number: `DEMO-BBPS-${Date.now().toString().slice(-8)}`,
      });
      setOfflineMode(true);
    } finally {
      setLoading(false);
    }
  };

  return (
    <MobileSafeScreen style={s.container}>
      <View style={s.header}>
        <TouchableOpacity onPress={() => router.back()} style={s.iconButton}>
          <Ionicons name="chevron-back" size={24} color="#0f172a" />
        </TouchableOpacity>
        <View>
          <Text style={s.headerTitle}>Bill Pay</Text>
          <Text style={s.headerSub}>Pay utilities, EMI and broadband</Text>
        </View>
        <TouchableOpacity style={s.iconButton}>
          <Ionicons name="help-circle-outline" size={22} color="#2563eb" />
        </TouchableOpacity>
      </View>

      <ScrollView style={s.content} showsVerticalScrollIndicator={false}>
        <LinearGradient colors={['#1d4ed8', '#2563eb']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.hero}>
          <View style={s.heroCopy}>
            <Text style={s.heroLabel}>BBPS Secure Payments</Text>
            <Text style={s.heroTitle}>Settle bills without leaving your wallet.</Text>
            <View style={s.heroMetaRow}>
              <View style={s.heroMeta}>
                <Ionicons name="shield-checkmark-outline" size={16} color="#dbeafe" />
                <Text style={s.heroMetaText}>Verified billers</Text>
              </View>
              <View style={s.heroMeta}>
                <Ionicons name="receipt-outline" size={16} color="#dbeafe" />
                <Text style={s.heroMetaText}>Instant receipt</Text>
              </View>
            </View>
          </View>
          <View style={s.heroArt}>
            <MaterialCommunityIcons name="receipt-text-check-outline" size={54} color="#2563eb" />
          </View>
        </LinearGradient>

        {offlineMode && (
          <View style={s.notice}>
            <Ionicons name="information-circle-outline" size={18} color="#2563eb" />
            <Text style={s.noticeText}>Demo BBPS mode is active while live provider data is unavailable.</Text>
          </View>
        )}

        <View style={s.progressCard}>
          {['Category', 'Biller', 'Bill', 'Pay'].map((label, index) => {
            const active = step >= index + 1 || (index === 0 && category);
            return (
              <View key={label} style={s.progressItem}>
                <View style={[s.progressDot, active && s.progressDotActive]}>
                  {active ? <Ionicons name="checkmark" size={12} color="#fff" /> : <Text style={s.progressDotText}>{index + 1}</Text>}
                </View>
                <Text style={[s.progressLabel, active && s.progressLabelActive]}>{label}</Text>
              </View>
            );
          })}
        </View>

        <View style={s.sectionHeader}>
          <Text style={s.sectionTitle}>Choose Category</Text>
          <Text style={s.sectionHint}>{categories.length} services</Text>
        </View>
        <View style={s.categoryGrid}>
          {categories.map((rawCat) => {
            const cat = normalizeCategory(rawCat);
            const active = category === cat.id;
            return (
              <TouchableOpacity key={cat.id} style={[s.categoryPill, active && { borderColor: cat.color, backgroundColor: cat.tone }]} onPress={() => handleCategoryComingSoon(cat)}>
                <View style={[s.categoryIcon, { backgroundColor: active ? cat.color : cat.tone }]}>
                  <MaterialCommunityIcons name={cat.icon as any} size={22} color={active ? '#fff' : cat.color} />
                </View>
                <Text style={[s.categoryText, active && { color: cat.color }]} numberOfLines={2}>{cat.name}</Text>
              </TouchableOpacity>
            );
          })}
        </View>

        {comingSoonCategory && (
          <View style={s.categoryComingSoonBanner}>
            <View style={[s.categoryComingSoonIcon, { backgroundColor: comingSoonCategory.tone }]}>
              <MaterialCommunityIcons name="progress-clock" size={24} color={comingSoonCategory.color || '#2563eb'} />
            </View>
            <View style={s.categoryComingSoonCopy}>
              <Text style={s.categoryComingSoonTitle}>{comingSoonCategory.name} Coming Soon</Text>
              <Text style={s.categoryComingSoonText}>
                This bill payment category is not live yet. We will enable it shortly.
              </Text>
            </View>
          </View>
        )}

        {billers.length > 0 && (
          <View style={s.card}>
            <View style={s.cardHeader}>
              <View>
                <Text style={s.cardTitle}>{isMobileRecharge ? 'Select Operator' : 'Select Biller'}</Text>
                <Text style={s.cardSub}>
                  {isMobileRecharge
                    ? 'Choose prepaid operator'
                    : isMobilePostpaid
                      ? 'Choose postpaid provider'
                      : `${selectedCategory?.name || 'Service'} providers near you`}
                </Text>
              </View>
              <MaterialCommunityIcons name={selectedCategory?.icon as any || 'receipt'} size={24} color={selectedCategory?.color || '#2563eb'} />
            </View>
            {billers.map((item) => {
              const active = biller?.id === item.id;
              return (
                <TouchableOpacity key={item.id} style={[s.billerRow, active && s.billerRowActive]} onPress={() => selectBiller(item)}>
                  <View style={s.billerLogo}>
                    <Text style={s.billerLogoText}>{String(item.name || 'B').slice(0, 1)}</Text>
                  </View>
                  <View style={s.billerInfo}>
                    <Text style={s.billerName}>{item.name}</Text>
                    <Text style={s.billerType}>{isMobileRecharge ? 'Prepaid recharge' : isMobilePostpaid ? 'Postpaid bill fetch' : String(item.fetch_api_type || '').replace('BILL_', '') || 'BBPS'}</Text>
                  </View>
                  <Ionicons name={active ? 'radio-button-on' : 'radio-button-off'} size={22} color={active ? '#2563eb' : '#94a3b8'} />
                </TouchableOpacity>
              );
            })}
          </View>
        )}

        {biller && (
          <View style={s.card}>
            <View style={s.cardHeader}>
              <View>
                <Text style={s.cardTitle}>{isMobileRecharge ? 'Recharge Details' : isMobilePostpaid ? 'Postpaid Details' : 'Customer Details'}</Text>
                <Text style={s.cardSub}>{isMobileRecharge ? 'Enter prepaid mobile number and choose a plan' : `Enter your ${paramName.toLowerCase()}`}</Text>
              </View>
              <View style={s.badge}><Text style={s.badgeText}>Step 2</Text></View>
            </View>
            <View style={s.inputShell}>
              <MaterialCommunityIcons name={isMobileRecharge || isMobilePostpaid ? 'cellphone' : 'account-card-outline'} size={20} color="#64748b" />
              <TextInput
                style={s.input}
                placeholder={paramName}
                value={customerValue}
                onChangeText={setCustomerValue}
                placeholderTextColor="#94a3b8"
                keyboardType={isMobileRecharge || isMobilePostpaid ? 'phone-pad' : 'default'}
                maxLength={isMobileRecharge || isMobilePostpaid ? 10 : undefined}
              />
            </View>
            {isMobileRecharge ? (
              <>
                <View style={s.planHeader}>
                  <Text style={s.paymentLabel}>Popular Recharge Plans</Text>
                  <TouchableOpacity style={s.customAmountPill} onPress={() => setAmount('')}>
                    <Text style={s.customAmountText}>Custom</Text>
                  </TouchableOpacity>
                </View>
                <View style={s.planGrid}>
                  {rechargePlans.map((plan) => {
                    const active = amount === plan.amount;
                    return (
                      <TouchableOpacity key={plan.amount} style={[s.planCard, active && s.planCardActive]} onPress={() => setAmount(plan.amount)}>
                        <Text style={[s.planAmount, active && s.planAmountActive]}>₹{plan.amount}</Text>
                        <Text style={[s.planLabel, active && s.planLabelActive]}>{plan.label}</Text>
                        <Text style={[s.planValidity, active && s.planLabelActive]}>{plan.validity}</Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
                <View style={s.inputShell}>
                  <Text style={s.inputPrefix}>₹</Text>
                  <TextInput
                    style={s.input}
                    placeholder="Enter custom recharge amount"
                    value={amount}
                    onChangeText={setAmount}
                    keyboardType="numeric"
                    placeholderTextColor="#94a3b8"
                  />
                </View>
                <TouchableOpacity style={[s.primaryBtn, loading && s.disabledBtn]} onPress={continueRecharge} disabled={loading}>
                  <Text style={s.primaryBtnText}>Continue to Recharge</Text>
                  <Ionicons name="arrow-forward" size={18} color="#fff" />
                </TouchableOpacity>
              </>
            ) : (
              <TouchableOpacity style={[s.primaryBtn, loading && s.disabledBtn]} onPress={fetchBill} disabled={loading}>
                {loading ? <ActivityIndicator color="#fff" /> : (
                  <>
                    <Text style={s.primaryBtnText}>{isMobilePostpaid ? 'Fetch Mobile Bill' : 'Fetch / Validate Bill'}</Text>
                    <Ionicons name="arrow-forward" size={18} color="#fff" />
                  </>
                )}
              </TouchableOpacity>
            )}
          </View>
        )}

        {(billFetch || (biller?.fetch_api_type === 'BILL_DIRECT' && !isMobileRecharge)) && (
          <View style={s.billCard}>
            <View style={s.billTop}>
              <View style={s.billIcon}>
                <MaterialCommunityIcons name={isMobileRecharge ? 'cellphone-arrow-down' : 'file-document-check-outline'} size={26} color="#2563eb" />
              </View>
              <View style={s.billInfo}>
                <Text style={s.billTitle}>{isMobileRecharge ? 'Prepaid recharge ready' : billFetch?.customer_name || 'Ready for payment'}</Text>
                <Text style={s.billSub}>{isMobileRecharge ? `${biller?.name} | ${customerValue}` : biller?.name}</Text>
              </View>
              <View style={s.statusBadge}><Text style={s.statusText}>{isMobileRecharge ? 'Prepaid' : 'Fetched'}</Text></View>
            </View>

            {isMobileRecharge ? (
              <View style={s.rechargeSummary}>
                <Ionicons name="flash-outline" size={17} color="#16a34a" />
                <Text style={s.rechargeSummaryText}>Recharge will be processed instantly for this prepaid number.</Text>
              </View>
            ) : (
              <View style={s.billSummary}>
                <View style={s.summaryCell}>
                  <Text style={s.summaryLabel}>Bill No</Text>
                  <Text style={s.summaryValue} numberOfLines={1}>{billFetch?.bill_number || '-'}</Text>
                </View>
                <View style={s.summaryCell}>
                  <Text style={s.summaryLabel}>Due Date</Text>
                  <Text style={s.summaryValue}>{formatDate(billFetch?.due_date)}</Text>
                </View>
              </View>
            )}

            <View style={s.amountBox}>
              <Text style={s.amountLabel}>{isMobileRecharge ? 'Recharge Amount' : 'Amount Payable'}</Text>
              <View style={s.amountInputRow}>
                <Text style={s.rupee}>₹</Text>
                <TextInput
                  style={s.amountInput}
                  placeholder="0"
                  value={amount}
                  onChangeText={setAmount}
                  keyboardType="numeric"
                  placeholderTextColor="#bfdbfe"
                />
              </View>
            </View>

            <Text style={s.paymentLabel}>Payment Method</Text>
            <View style={s.modeRow}>
              {paymentModes.map((mode) => {
                const active = paymentMode === mode.key;
                return (
                  <TouchableOpacity key={mode.key} style={[s.modeButton, active && s.modeButtonActive]} onPress={() => setPaymentMode(mode.key)}>
                    <MaterialCommunityIcons name={mode.icon as any} size={18} color={active ? '#fff' : '#2563eb'} />
                    <Text style={[s.modeText, active && s.modeTextActive]}>{mode.label}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            <View style={s.inputShell}>
              <MaterialCommunityIcons name="bank-transfer" size={20} color="#64748b" />
              <TextInput
                style={s.input}
                placeholder={paymentMode === 'UPI' ? 'UPI ID (optional)' : 'Payment instrument (optional)'}
                value={accountInfo}
                onChangeText={setAccountInfo}
                placeholderTextColor="#94a3b8"
                autoCapitalize="none"
              />
            </View>

            <View style={s.comingSoonBanner}>
              <MaterialCommunityIcons name="progress-clock" size={20} color="#92400e" />
              <Text style={s.comingSoonText}>
                Final payment is coming soon. You can review bill details now; live debit is not enabled yet.
              </Text>
            </View>

            <TouchableOpacity style={[s.primaryBtn, loading && s.disabledBtn]} onPress={payBill} disabled={loading}>
              {loading ? <ActivityIndicator color="#fff" /> : (
                <>
                  <Text style={s.primaryBtnText}>Payment Coming Soon</Text>
                  <Ionicons name="lock-closed-outline" size={17} color="#fff" />
                </>
              )}
            </TouchableOpacity>
          </View>
        )}

        {payment && (
          <View style={s.receipt}>
            <View style={s.receiptIcon}>
              <Ionicons name="checkmark" size={28} color="#fff" />
            </View>
            <Text style={s.receiptTitle}>Payment {payment.status}</Text>
            <Text style={s.receiptSub}>Receipt: {payment.receipt_number}</Text>
            <TouchableOpacity
              style={s.secondaryBtn}
              onPress={() => {
                setPayment(null);
                setBillFetch(null);
                setAmount('');
                setAccountInfo('');
              }}
            >
              <Text style={s.secondaryBtnText}>Pay Another Bill</Text>
            </TouchableOpacity>
          </View>
        )}

        <View style={s.bottomSpacer} />
      </ScrollView>
    </MobileSafeScreen>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#f5f8ff' },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingTop: 12, paddingBottom: 12, backgroundColor: '#fff', borderBottomWidth: 1, borderBottomColor: '#e5edff' },
  iconButton: { width: 42, height: 42, borderRadius: 21, backgroundColor: '#f8fbff', alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: '#e5edff' },
  headerTitle: { color: '#0f172a', fontSize: 18, fontWeight: '400', textAlign: 'center' },
  headerSub: { color: '#64748b', fontSize: 11, fontWeight: '400', marginTop: 2, textAlign: 'center' },
  content: { flex: 1, paddingHorizontal: 14, paddingTop: 14 },
  hero: { minHeight: 168, borderRadius: 18, padding: 18, flexDirection: 'row', overflow: 'hidden', marginBottom: 12 },
  heroCopy: { flex: 1, zIndex: 2 },
  heroLabel: { color: '#bfdbfe', fontSize: 11, fontWeight: '400', textTransform: 'uppercase' },
  heroTitle: { color: '#fff', fontSize: 24, lineHeight: 30, fontWeight: '400', marginTop: 8, maxWidth: 250 },
  heroMetaRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 16 },
  heroMeta: { flexDirection: 'row', alignItems: 'center', gap: 5, backgroundColor: 'rgba(255,255,255,0.14)', borderRadius: 999, paddingHorizontal: 9, paddingVertical: 6 },
  heroMetaText: { color: '#eff6ff', fontSize: 10, fontWeight: '400' },
  heroArt: { width: 86, height: 86, borderRadius: 28, backgroundColor: '#eff6ff', alignItems: 'center', justifyContent: 'center', alignSelf: 'center', transform: [{ rotate: '-8deg' }] },
  notice: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: '#eff6ff', borderWidth: 1, borderColor: '#bfdbfe', borderRadius: 12, padding: 12, marginBottom: 12 },
  noticeText: { flex: 1, color: '#1e3a8a', fontSize: 12, lineHeight: 17, fontWeight: '400' },
  progressCard: { flexDirection: 'row', justifyContent: 'space-between', backgroundColor: '#fff', borderRadius: 14, borderWidth: 1, borderColor: '#e5edff', padding: 12, marginBottom: 16 },
  progressItem: { alignItems: 'center', flex: 1 },
  progressDot: { width: 24, height: 24, borderRadius: 12, backgroundColor: '#f1f5f9', alignItems: 'center', justifyContent: 'center', marginBottom: 6 },
  progressDotActive: { backgroundColor: '#2563eb' },
  progressDotText: { color: '#64748b', fontSize: 10, fontWeight: '400' },
  progressLabel: { color: '#94a3b8', fontSize: 10, fontWeight: '400' },
  progressLabelActive: { color: '#2563eb' },
  sectionHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 },
  sectionTitle: { color: '#0f172a', fontSize: 16, fontWeight: '400' },
  sectionHint: { color: '#64748b', fontSize: 12, fontWeight: '400' },
  categoryGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, paddingBottom: 14 },
  categoryPill: { width: '31.5%', minHeight: 104, backgroundColor: '#fff', borderRadius: 14, borderWidth: 1, borderColor: '#e5edff', padding: 9, alignItems: 'center', justifyContent: 'center' },
  categoryIcon: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', marginBottom: 8 },
  categoryText: { color: '#334155', fontSize: 10, lineHeight: 13, fontWeight: '400', textAlign: 'center' },
  categoryComingSoonBanner: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: '#fff7ed', borderWidth: 1, borderColor: '#fed7aa', borderRadius: 16, padding: 14, marginBottom: 14 },
  categoryComingSoonIcon: { width: 48, height: 48, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  categoryComingSoonCopy: { flex: 1 },
  categoryComingSoonTitle: { color: '#92400e', fontSize: 16, fontWeight: '400', marginBottom: 4 },
  categoryComingSoonText: { color: '#9a3412', fontSize: 13, lineHeight: 18, fontWeight: '400' },
  card: { backgroundColor: '#fff', borderRadius: 16, borderWidth: 1, borderColor: '#e5edff', padding: 14, marginBottom: 14 },
  cardHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 },
  cardTitle: { color: '#0f172a', fontSize: 16, fontWeight: '400' },
  cardSub: { color: '#64748b', fontSize: 12, fontWeight: '400', marginTop: 3 },
  badge: { backgroundColor: '#eff6ff', borderRadius: 999, paddingHorizontal: 10, paddingVertical: 5 },
  badgeText: { color: '#2563eb', fontSize: 11, fontWeight: '400' },
  billerRow: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderColor: '#eef2ff', borderRadius: 13, padding: 12, marginBottom: 9, backgroundColor: '#fbfdff' },
  billerRowActive: { borderColor: '#2563eb', backgroundColor: '#eff6ff' },
  billerLogo: { width: 38, height: 38, borderRadius: 12, backgroundColor: '#dbeafe', alignItems: 'center', justifyContent: 'center', marginRight: 11 },
  billerLogoText: { color: '#2563eb', fontSize: 16, fontWeight: '400' },
  billerInfo: { flex: 1 },
  billerName: { color: '#0f172a', fontSize: 14, fontWeight: '400' },
  billerType: { color: '#64748b', fontSize: 11, fontWeight: '400', marginTop: 2 },
  inputShell: { minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: 10, borderWidth: 1, borderColor: '#e5edff', borderRadius: 13, backgroundColor: '#fbfdff', paddingHorizontal: 13, marginBottom: 12 },
  input: { flex: 1, color: '#0f172a', fontSize: 14, fontWeight: '400', paddingVertical: 12 },
  inputPrefix: { color: '#0f172a', fontSize: 18, fontWeight: '400' },
  planHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 2, marginBottom: 10 },
  customAmountPill: { backgroundColor: '#eff6ff', borderRadius: 999, paddingHorizontal: 11, paddingVertical: 6, borderWidth: 1, borderColor: '#bfdbfe' },
  customAmountText: { color: '#2563eb', fontSize: 11, fontWeight: '400' },
  planGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 12 },
  planCard: { width: '48.5%', borderRadius: 13, borderWidth: 1, borderColor: '#dbeafe', backgroundColor: '#f8fbff', padding: 12 },
  planCardActive: { backgroundColor: '#16a34a', borderColor: '#16a34a' },
  planAmount: { color: '#0f172a', fontSize: 18, fontWeight: '400' },
  planAmountActive: { color: '#fff' },
  planLabel: { color: '#475569', fontSize: 11, fontWeight: '400', marginTop: 4 },
  planLabelActive: { color: '#dcfce7' },
  planValidity: { color: '#64748b', fontSize: 10, fontWeight: '400', marginTop: 2 },
  primaryBtn: { minHeight: 50, borderRadius: 13, backgroundColor: '#2563eb', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  disabledBtn: { opacity: 0.7 },
  primaryBtnText: { color: '#fff', fontSize: 14, fontWeight: '400' },
  billCard: { backgroundColor: '#fff', borderRadius: 18, borderWidth: 1, borderColor: '#bfdbfe', padding: 14, marginBottom: 14 },
  billTop: { flexDirection: 'row', alignItems: 'center', marginBottom: 14 },
  billIcon: { width: 48, height: 48, borderRadius: 16, backgroundColor: '#eff6ff', alignItems: 'center', justifyContent: 'center', marginRight: 11 },
  billInfo: { flex: 1 },
  billTitle: { color: '#0f172a', fontSize: 15, fontWeight: '400' },
  billSub: { color: '#64748b', fontSize: 12, fontWeight: '400', marginTop: 3 },
  statusBadge: { backgroundColor: '#dcfce7', borderRadius: 999, paddingHorizontal: 9, paddingVertical: 5 },
  statusText: { color: '#16a34a', fontSize: 10, fontWeight: '400' },
  billSummary: { flexDirection: 'row', gap: 10, marginBottom: 12 },
  rechargeSummary: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: '#f0fdf4', borderRadius: 12, padding: 11, borderWidth: 1, borderColor: '#bbf7d0', marginBottom: 12 },
  rechargeSummaryText: { flex: 1, color: '#166534', fontSize: 12, lineHeight: 17, fontWeight: '400' },
  summaryCell: { flex: 1, backgroundColor: '#f8fbff', borderRadius: 12, padding: 11, borderWidth: 1, borderColor: '#e5edff' },
  summaryLabel: { color: '#94a3b8', fontSize: 10, fontWeight: '400', marginBottom: 4 },
  summaryValue: { color: '#0f172a', fontSize: 12, fontWeight: '400' },
  amountBox: { backgroundColor: '#2563eb', borderRadius: 16, padding: 15, marginBottom: 14 },
  amountLabel: { color: '#bfdbfe', fontSize: 11, fontWeight: '400', marginBottom: 6 },
  amountInputRow: { flexDirection: 'row', alignItems: 'center' },
  rupee: { color: '#fff', fontSize: 30, fontWeight: '400', marginRight: 8 },
  amountInput: { flex: 1, color: '#fff', fontSize: 30, fontWeight: '400', paddingVertical: 4 },
  paymentLabel: { color: '#0f172a', fontSize: 13, fontWeight: '400', marginBottom: 9 },
  modeRow: { flexDirection: 'row', gap: 8, marginBottom: 12 },
  modeButton: { flex: 1, minHeight: 44, borderRadius: 12, borderWidth: 1, borderColor: '#bfdbfe', backgroundColor: '#eff6ff', alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 5 },
  modeButtonActive: { backgroundColor: '#2563eb', borderColor: '#2563eb' },
  modeText: { color: '#2563eb', fontSize: 11, fontWeight: '400' },
  modeTextActive: { color: '#fff' },
  comingSoonBanner: { flexDirection: 'row', alignItems: 'center', gap: 9, backgroundColor: '#fffbeb', borderWidth: 1, borderColor: '#fde68a', borderRadius: 13, padding: 12, marginBottom: 12 },
  comingSoonText: { flex: 1, color: '#92400e', fontSize: 12, lineHeight: 17, fontWeight: '400' },
  receipt: { backgroundColor: '#fff', borderRadius: 18, borderWidth: 1, borderColor: '#bbf7d0', padding: 18, alignItems: 'center', marginBottom: 18 },
  receiptIcon: { width: 56, height: 56, borderRadius: 28, backgroundColor: '#16a34a', alignItems: 'center', justifyContent: 'center', marginBottom: 10 },
  receiptTitle: { color: '#0f172a', fontSize: 17, fontWeight: '400', textTransform: 'capitalize' },
  receiptSub: { color: '#64748b', fontSize: 12, fontWeight: '400', marginTop: 5, marginBottom: 14 },
  secondaryBtn: { borderWidth: 1, borderColor: '#bfdbfe', borderRadius: 12, paddingHorizontal: 16, paddingVertical: 11, backgroundColor: '#eff6ff' },
  secondaryBtnText: { color: '#2563eb', fontSize: 13, fontWeight: '400' },
  bottomSpacer: { height: 36 },
});
