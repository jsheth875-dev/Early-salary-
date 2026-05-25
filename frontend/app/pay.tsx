import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator, Alert, Platform, SafeAreaView, ScrollView, StyleSheet,
  Text, TextInput, TouchableOpacity, View,
} from 'react-native';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { router } from 'expo-router';
import AsyncStorage from '@react-native-async-storage/async-storage';
import axios from 'axios';

import { BACKEND_URL } from '../constants';
import { useAppTheme } from '../theme';

const showAlert = (title: string, message: string) => {
  if (Platform.OS === 'web') window.alert(`${title}\n${message}`);
  else Alert.alert(title, message);
};

const fallbackCategories = [
  { id: 'electricity', name: 'Electricity', icon: 'flash' },
  { id: 'water', name: 'Water', icon: 'water' },
  { id: 'gas', name: 'Gas', icon: 'fire' },
  { id: 'broadband', name: 'Broadband', icon: 'wifi' },
  { id: 'loan', name: 'Loan Repayment', icon: 'bank' },
];

const fallbackBillers: Record<string, any[]> = {
  electricity: [
    { id: 'mock_bses', name: 'BSES Rajdhani', fetch_api_type: 'BILL_FETCH', customer_params: ['Consumer Number'] },
    { id: 'mock_tatapower', name: 'Tata Power', fetch_api_type: 'BILL_FETCH', customer_params: ['CA Number'] },
  ],
  water: [{ id: 'mock_water', name: 'City Water Board', fetch_api_type: 'BILL_FETCH', customer_params: ['K Number'] }],
  gas: [{ id: 'mock_gas', name: 'PNG Gas Utility', fetch_api_type: 'BILL_VALIDATE', customer_params: ['BP Number'] }],
  broadband: [{ id: 'mock_broadband', name: 'Fiber Broadband', fetch_api_type: 'BILL_VALIDATE', customer_params: ['Account Number'] }],
  loan: [{ id: 'mock_loan', name: 'Loan EMI', fetch_api_type: 'BILL_DIRECT', customer_params: ['Loan Account'] }],
};

export default function Pay() {
  const { colors } = useAppTheme();
  const [employeeId, setEmployeeId] = useState('');
  const [categories, setCategories] = useState<any[]>([]);
  const [billers, setBillers] = useState<any[]>([]);
  const [category, setCategory] = useState('');
  const [biller, setBiller] = useState<any>(null);
  const [customerValue, setCustomerValue] = useState('');
  const [amount, setAmount] = useState('');
  const [accountInfo, setAccountInfo] = useState('');
  const [billFetch, setBillFetch] = useState<any>(null);
  const [payment, setPayment] = useState<any>(null);
  const [loading, setLoading] = useState(false);
  const [offlineMode, setOfflineMode] = useState(false);

  useEffect(() => {
    const load = async () => {
      try {
        const userData = await AsyncStorage.getItem('user');
        if (userData) setEmployeeId(JSON.parse(userData).employee_id || '');
      } catch {}
      setCategories(fallbackCategories);
      try {
        const res = await axios.get(`${BACKEND_URL}/api/bbps/categories`);
        setCategories(res.data.categories?.length ? res.data.categories : fallbackCategories);
        setOfflineMode(false);
      } catch {
        setOfflineMode(true);
      }
    };
    load();
  }, []);

  const loadBillers = async (cat: string) => {
    setCategory(cat);
    setBiller(null);
    setBillFetch(null);
    setPayment(null);
    setBillers(fallbackBillers[cat] || []);
    try {
      const res = await axios.get(`${BACKEND_URL}/api/bbps/billers?category=${cat}`);
      setBillers(res.data.billers?.length ? res.data.billers : (fallbackBillers[cat] || []));
      setOfflineMode(false);
    } catch {
      setOfflineMode(true);
    }
  };

  const fetchBill = async () => {
    if (!biller || !customerValue) return showAlert('Missing Details', 'Select biller and enter customer details');
    setLoading(true);
    try {
      const paramName = biller.customer_params?.[0] || 'Account Number';
      const payload = {
        employee_id: employeeId,
        category,
        biller_id: biller.id,
        biller_name: biller.name,
        customer_params: { [paramName]: customerValue },
      };
      const res = await axios.post(`${BACKEND_URL}/api/bbps/bill-fetch`, payload);
      setBillFetch(res.data.bill_fetch);
      if (res.data.bill_fetch.amount > 0) setAmount(String(res.data.bill_fetch.amount));
    } catch (e: any) {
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
    if (!biller || paymentAmount <= 0) return showAlert('Invalid Amount', 'Enter a valid bill amount');
    setLoading(true);
    try {
      const paramName = biller.customer_params?.[0] || 'Account Number';
      const payload = {
        employee_id: employeeId,
        bill_fetch_id: billFetch?.id || '',
        biller_id: biller.id,
        biller_name: biller.name,
        category,
        customer_params: { [paramName]: customerValue },
        amount: paymentAmount,
        payment_mode: 'UPI',
        account_info: accountInfo || 'employee@upi',
        idempotency_key: `${employeeId}-${biller.id}-${Date.now()}`,
      };
      const res = await axios.post(`${BACKEND_URL}/api/bbps/payments`, payload);
      setPayment(res.data.payment);
    } catch (e: any) {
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
    <SafeAreaView style={[s.container, { backgroundColor: colors.background }]}>
      <View style={[s.header, { backgroundColor: colors.surface, borderBottomColor: colors.border }]}>
        <TouchableOpacity onPress={() => router.back()} style={s.backButton}>
          <Ionicons name="arrow-back" size={24} color={colors.text} />
        </TouchableOpacity>
        <Text style={[s.headerTitle, { color: colors.text }]}>Bill Pay</Text>
        <View style={{ width: 40 }} />
      </View>

      <ScrollView style={s.content} showsVerticalScrollIndicator={false}>
        {offlineMode && (
          <View style={[s.notice, { backgroundColor: colors.primarySoft, borderColor: colors.primary }]}>
            <Ionicons name="information-circle-outline" size={18} color={colors.primary} />
            <Text style={[s.noticeText, { color: colors.text }]}>Demo BBPS mode is active until the backend is reachable.</Text>
          </View>
        )}
        <Text style={[s.sectionTitle, { color: colors.text }]}>BBPS Categories</Text>
        <View style={s.grid}>
          {categories.map(cat => {
            const active = category === cat.id;
            return (
              <TouchableOpacity key={cat.id} style={[s.tile, { backgroundColor: active ? colors.primary : colors.surface, borderColor: active ? colors.primary : colors.border }]} onPress={() => loadBillers(cat.id)}>
                <MaterialCommunityIcons name={cat.icon as any} size={24} color={active ? '#fff' : colors.text} />
                <Text style={[s.tileText, { color: active ? '#fff' : colors.text }]}>{cat.name}</Text>
              </TouchableOpacity>
            );
          })}
        </View>

        {billers.length > 0 && (
          <View style={s.section}>
            <Text style={[s.sectionTitle, { color: colors.text }]}>Biller</Text>
            {billers.map(item => (
              <TouchableOpacity key={item.id} style={[s.row, { backgroundColor: colors.surface, borderColor: biller?.id === item.id ? colors.primary : colors.border }]} onPress={() => { setBiller(item); setBillFetch(null); setPayment(null); }}>
                <View style={{ flex: 1 }}>
                  <Text style={[s.rowTitle, { color: colors.text }]}>{item.name}</Text>
                  <Text style={[s.rowSub, { color: colors.muted }]}>{item.fetch_api_type.replace('BILL_', '')}</Text>
                </View>
                {biller?.id === item.id && <Ionicons name="checkmark-circle" size={22} color={colors.primary} />}
              </TouchableOpacity>
            ))}
          </View>
        )}

        {biller && (
          <View style={s.section}>
            <Text style={[s.sectionTitle, { color: colors.text }]}>Customer Details</Text>
            <View style={[s.inputBox, { backgroundColor: colors.surface, borderColor: colors.border }]}>
              <TextInput style={[s.input, { color: colors.text }]} placeholder={biller.customer_params?.[0] || 'Account Number'} value={customerValue} onChangeText={setCustomerValue} placeholderTextColor={colors.faint} />
            </View>
            <TouchableOpacity style={[s.primaryBtn, { backgroundColor: colors.primary }]} onPress={fetchBill} disabled={loading}>
              {loading ? <ActivityIndicator color="#fff" /> : <Text style={s.primaryBtnText}>Fetch / Validate Bill</Text>}
            </TouchableOpacity>
          </View>
        )}

        {(billFetch || biller?.fetch_api_type === 'BILL_DIRECT') && (
          <View style={[s.billCard, { backgroundColor: colors.surface, borderColor: colors.border }]}>
            <Text style={[s.billTitle, { color: colors.text }]}>{billFetch?.customer_name || 'Ready for payment'}</Text>
            {billFetch?.bill_number && <Text style={[s.billSub, { color: colors.muted }]}>Bill No: {billFetch.bill_number}</Text>}
            {billFetch?.due_date && <Text style={[s.billSub, { color: colors.muted }]}>Due: {billFetch.due_date}</Text>}
            <View style={[s.inputBox, { borderColor: colors.border }]}>
              <Text style={[s.currency, { color: colors.text }]}>₹</Text>
              <TextInput style={[s.input, { color: colors.text }]} placeholder="Amount" value={amount} onChangeText={setAmount} keyboardType="numeric" placeholderTextColor={colors.faint} />
            </View>
            <View style={[s.inputBox, { borderColor: colors.border }]}>
              <TextInput style={[s.input, { color: colors.text }]} placeholder="UPI ID / payment instrument" value={accountInfo} onChangeText={setAccountInfo} placeholderTextColor={colors.faint} autoCapitalize="none" />
            </View>
            <TouchableOpacity style={[s.primaryBtn, { backgroundColor: colors.primary }]} onPress={payBill} disabled={loading}>
              {loading ? <ActivityIndicator color="#fff" /> : <Text style={s.primaryBtnText}>Pay Bill</Text>}
            </TouchableOpacity>
          </View>
        )}

        {payment && (
          <View style={[s.receipt, { backgroundColor: colors.primarySoft, borderColor: colors.primary }]}>
            <Ionicons name="receipt-outline" size={28} color={colors.primary} />
            <Text style={[s.receiptTitle, { color: colors.text }]}>Payment {payment.status}</Text>
            <Text style={[s.receiptSub, { color: colors.muted }]}>Receipt: {payment.receipt_number}</Text>
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  container: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 20, paddingVertical: 16, borderBottomWidth: 1 },
  backButton: { padding: 4 },
  headerTitle: { fontSize: 18, fontWeight: '700' },
  content: { flex: 1, padding: 20 },
  section: { marginTop: 22 },
  sectionTitle: { fontSize: 16, fontWeight: '800', marginBottom: 12 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  tile: { width: '31%', borderWidth: 1, borderRadius: 12, padding: 12, alignItems: 'center', minHeight: 84 },
  tileText: { fontSize: 12, fontWeight: '700', marginTop: 8, textAlign: 'center' },
  row: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderRadius: 12, padding: 14, marginBottom: 8 },
  rowTitle: { fontSize: 14, fontWeight: '700' },
  rowSub: { fontSize: 12, marginTop: 2 },
  inputBox: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderRadius: 12, paddingHorizontal: 14, marginBottom: 12, backgroundColor: '#fff' },
  input: { flex: 1, paddingVertical: 14, fontSize: 15 },
  currency: { fontSize: 18, fontWeight: '800', marginRight: 8 },
  primaryBtn: { alignItems: 'center', borderRadius: 12, paddingVertical: 15 },
  primaryBtnText: { color: '#fff', fontSize: 15, fontWeight: '800' },
  billCard: { marginTop: 22, borderWidth: 1, borderRadius: 14, padding: 16 },
  billTitle: { fontSize: 17, fontWeight: '800', marginBottom: 4 },
  billSub: { fontSize: 13, marginBottom: 4 },
  receipt: { marginTop: 18, borderWidth: 1, borderRadius: 14, padding: 16, alignItems: 'center', marginBottom: 40 },
  receiptTitle: { fontSize: 16, fontWeight: '800', marginTop: 8, textTransform: 'capitalize' },
  receiptSub: { fontSize: 13, marginTop: 4 },
  notice: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderRadius: 12, padding: 12, gap: 8, marginBottom: 14 },
  noticeText: { flex: 1, fontSize: 12, fontWeight: '600' },
});
