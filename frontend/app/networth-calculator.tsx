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

type AmountKey =
  | 'cash'
  | 'bank_balance'
  | 'investments'
  | 'property_value'
  | 'other_assets'
  | 'credit_card_debt'
  | 'loans'
  | 'other_liabilities';

const assetFields: Array<{ key: AmountKey; label: string; icon: any; hint: string }> = [
  { key: 'cash', label: 'Cash', icon: 'cash', hint: 'Cash in hand' },
  { key: 'bank_balance', label: 'Bank Balance', icon: 'bank', hint: 'Savings and current accounts' },
  { key: 'investments', label: 'Investments', icon: 'chart-line', hint: 'MF, stocks, FD, PF' },
  { key: 'property_value', label: 'Property Value', icon: 'home-city', hint: 'Owned property estimate' },
  { key: 'other_assets', label: 'Other Assets', icon: 'plus-circle-outline', hint: 'Gold, vehicles, others' },
];

const liabilityFields: Array<{ key: AmountKey; label: string; icon: any; hint: string }> = [
  { key: 'credit_card_debt', label: 'Credit Card Debt', icon: 'credit-card-outline', hint: 'Unpaid card dues' },
  { key: 'loans', label: 'Loans', icon: 'file-document-outline', hint: 'Home, personal, vehicle loans' },
  { key: 'other_liabilities', label: 'Other Liabilities', icon: 'minus-circle-outline', hint: 'Any other amount payable' },
];

const initialValues: Record<AmountKey, string> = {
  cash: '',
  bank_balance: '',
  investments: '',
  property_value: '',
  other_assets: '',
  credit_card_debt: '',
  loans: '',
  other_liabilities: '',
};

const toNumber = (value: string) => {
  const parsed = parseFloat(value || '0');
  return Number.isNaN(parsed) ? 0 : parsed;
};

const formatMoney = (amount: number) => `Rs. ${Math.round(amount || 0).toLocaleString('en-IN')}`;

const showAlert = (title: string, message: string) => {
  if (Platform.OS === 'web') window.alert(`${title}\n${message}`);
  else Alert.alert(title, message);
};

export default function NetworthCalculator() {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [user, setUser] = useState<any>(null);
  const [values, setValues] = useState<Record<AmountKey, string>>(initialValues);
  const [lastSavedAt, setLastSavedAt] = useState('');
  const [section, setSection] = useState<'assets' | 'liabilities'>('assets');

  useEffect(() => {
    loadSnapshot();
  }, []);

  const loadSnapshot = async () => {
    try {
      const userData = await AsyncStorage.getItem('user');
      if (!userData) return;
      const parsed = JSON.parse(userData);
      setUser(parsed);
      const res = await axios.get(`${BACKEND_URL}/api/wallet/networth/${parsed.employee_id}`);
      const snapshot = res.data.snapshot;
      if (snapshot) {
        setValues({
          cash: String(snapshot.cash || ''),
          bank_balance: String(snapshot.bank_balance || ''),
          investments: String(snapshot.investments || ''),
          property_value: String(snapshot.property_value || ''),
          other_assets: String(snapshot.other_assets || ''),
          credit_card_debt: String(snapshot.credit_card_debt || ''),
          loans: String(snapshot.loans || ''),
          other_liabilities: String(snapshot.other_liabilities || ''),
        });
        setLastSavedAt(snapshot.updated_at || snapshot.created_at || '');
      }
    } catch (error) {
      console.error('Error loading net worth:', error);
    } finally {
      setLoading(false);
    }
  };

  const totals = useMemo(() => {
    const totalAssets = assetFields.reduce((sum, field) => sum + toNumber(values[field.key]), 0);
    const totalLiabilities = liabilityFields.reduce((sum, field) => sum + toNumber(values[field.key]), 0);
    const netWorth = totalAssets - totalLiabilities;
    const debtRatio = totalAssets > 0 ? Math.round((totalLiabilities / totalAssets) * 100) : 0;
    return { totalAssets, totalLiabilities, netWorth, debtRatio };
  }, [values]);

  const updateValue = (key: AmountKey, value: string) => {
    setValues((current) => ({ ...current, [key]: value.replace(/[^0-9.]/g, '') }));
  };

  const saveNetWorth = async () => {
    if (!user?.employee_id) return showAlert('Login Required', 'Please login again before saving net worth');
    if (totals.totalAssets === 0 && totals.totalLiabilities === 0) return showAlert('Add Details', 'Enter at least one asset or liability amount');

    setSaving(true);
    try {
      const payload = Object.fromEntries(Object.entries(values).map(([key, value]) => [key, toNumber(value)]));
      const res = await axios.post(`${BACKEND_URL}/api/wallet/networth`, {
        employee_id: user.employee_id,
        ...payload,
      });
      setLastSavedAt(res.data.snapshot?.updated_at || new Date().toISOString());
      showAlert('Saved', 'Net worth calculator updated');
    } catch (error: any) {
      showAlert('Error', error.response?.data?.detail || 'Failed to save net worth');
    } finally {
      setSaving(false);
    }
  };

  const healthLabel = totals.netWorth < 0 ? 'Needs Attention' : totals.debtRatio > 50 ? 'Debt Heavy' : totals.totalAssets === 0 ? 'Draft' : 'Healthy';
  const activeFields = section === 'assets' ? assetFields : liabilityFields;

  const renderAmountField = ({ key, label, icon, hint }: { key: AmountKey; label: string; icon: any; hint: string }) => (
    <View key={key} style={styles.inputRow}>
      <View style={[styles.inputIcon, section === 'liabilities' && styles.liabilityIcon]}>
        <MaterialCommunityIcons name={icon} size={21} color={section === 'liabilities' ? '#dc2626' : '#2563eb'} />
      </View>
      <View style={styles.inputBody}>
        <Text style={styles.inputLabel}>{label}</Text>
        <Text style={styles.inputHint}>{hint}</Text>
        <View style={styles.amountInput}>
          <Text style={styles.currency}>Rs.</Text>
          <TextInput
            style={styles.amountTextInput}
            value={values[key]}
            onChangeText={(text) => updateValue(key, text)}
            placeholder="0"
            placeholderTextColor="#94a3b8"
            keyboardType="numeric"
          />
        </View>
      </View>
    </View>
  );

  if (loading) {
    return (
      <MobileSafeScreen style={styles.container}>
        <View style={styles.loader}><ActivityIndicator size="large" color="#2563eb" /></View>
      </MobileSafeScreen>
    );
  }

  return (
    <MobileSafeScreen style={styles.container}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => router.back()} style={styles.iconButton}>
          <Ionicons name="chevron-back" size={24} color="#0f172a" />
        </TouchableOpacity>
        <View>
          <Text style={styles.headerTitle}>Net Worth</Text>
          <Text style={styles.headerSub}>Assets minus liabilities</Text>
        </View>
        <View style={styles.iconButton}><MaterialCommunityIcons name="scale-balance" size={22} color="#2563eb" /></View>
      </View>

      <ScrollView style={styles.content} showsVerticalScrollIndicator={false}>
        <LinearGradient colors={totals.netWorth < 0 ? ['#991b1b', '#dc2626'] : ['#0f766e', '#2563eb']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.hero}>
          <View style={styles.heroTop}>
            <View>
              <Text style={styles.heroLabel}>Estimated Net Worth</Text>
              <Text style={styles.heroAmount}>{formatMoney(totals.netWorth)}</Text>
            </View>
            <View style={styles.statusPill}><Text style={styles.statusText}>{healthLabel}</Text></View>
          </View>
          <View style={styles.heroGrid}>
            <View style={styles.heroCell}><Text style={styles.heroCellLabel}>Assets</Text><Text style={styles.heroCellValue}>{formatMoney(totals.totalAssets)}</Text></View>
            <View style={styles.heroCell}><Text style={styles.heroCellLabel}>Liabilities</Text><Text style={styles.heroCellValue}>{formatMoney(totals.totalLiabilities)}</Text></View>
            <View style={styles.heroCell}><Text style={styles.heroCellLabel}>Debt Ratio</Text><Text style={styles.heroCellValue}>{totals.debtRatio}%</Text></View>
          </View>
          {lastSavedAt ? <Text style={styles.savedText}>Last saved {new Date(lastSavedAt).toLocaleDateString('en-IN')}</Text> : <Text style={styles.savedText}>Draft snapshot. Save when ready.</Text>}
        </LinearGradient>

        <View style={styles.segment}>
          <TouchableOpacity style={[styles.segmentBtn, section === 'assets' && styles.segmentActive]} onPress={() => setSection('assets')}>
            <Text style={[styles.segmentText, section === 'assets' && styles.segmentTextActive]}>Assets</Text>
          </TouchableOpacity>
          <TouchableOpacity style={[styles.segmentBtn, section === 'liabilities' && styles.segmentActive]} onPress={() => setSection('liabilities')}>
            <Text style={[styles.segmentText, section === 'liabilities' && styles.segmentTextActive]}>Liabilities</Text>
          </TouchableOpacity>
        </View>

        <View style={styles.card}>
          <View style={styles.cardHeader}>
            <View>
              <Text style={styles.sectionTitle}>{section === 'assets' ? 'What You Own' : 'What You Owe'}</Text>
              <Text style={styles.sectionSub}>{section === 'assets' ? 'Add realistic market values.' : 'Include current outstanding amounts.'}</Text>
            </View>
            <View style={styles.stepBadge}><Text style={styles.stepBadgeText}>{activeFields.length} items</Text></View>
          </View>
          {activeFields.map(renderAmountField)}
        </View>

        <View style={styles.insightCard}>
          <MaterialCommunityIcons name={totals.netWorth >= 0 ? 'trending-up' : 'alert-circle-outline'} size={24} color={totals.netWorth >= 0 ? '#16a34a' : '#dc2626'} />
          <Text style={styles.insightText}>
            {totals.netWorth >= 0
              ? 'Your asset base is higher than your liabilities. Keep updating this monthly.'
              : 'Liabilities are currently higher than assets. Prioritize paying high-interest debt first.'}
          </Text>
        </View>

        <TouchableOpacity style={styles.primaryBtn} onPress={saveNetWorth} disabled={saving}>
          {saving ? <ActivityIndicator color="#fff" /> : <Text style={styles.primaryBtnText}>Save Net Worth</Text>}
        </TouchableOpacity>

        <View style={{ height: 118 }} />
      </ScrollView>
    </MobileSafeScreen>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#f5f8ff' },
  loader: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingVertical: 12, backgroundColor: '#fff', borderBottomWidth: 1, borderBottomColor: '#e5edff' },
  iconButton: { width: 42, height: 42, borderRadius: 21, backgroundColor: '#f8fbff', alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: '#e5edff' },
  headerTitle: { color: '#0f172a', fontSize: 18, fontWeight: '400', textAlign: 'center' },
  headerSub: { color: '#64748b', fontSize: 11, fontWeight: '400', textAlign: 'center', marginTop: 2 },
  content: { flex: 1, padding: 14 },
  hero: { borderRadius: 18, padding: 18, marginBottom: 14 },
  heroTop: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12, marginBottom: 16 },
  heroLabel: { color: '#bfdbfe', fontSize: 11, fontWeight: '400', textTransform: 'uppercase', marginBottom: 8 },
  heroAmount: { color: '#fff', fontSize: 33, lineHeight: 38, fontWeight: '400' },
  statusPill: { backgroundColor: 'rgba(255,255,255,0.16)', borderRadius: 999, paddingHorizontal: 10, paddingVertical: 6 },
  statusText: { color: '#fff', fontSize: 11, fontWeight: '400' },
  heroGrid: { flexDirection: 'row', gap: 8 },
  heroCell: { flex: 1, backgroundColor: 'rgba(255,255,255,0.13)', borderRadius: 13, padding: 10 },
  heroCellLabel: { color: '#dbeafe', fontSize: 10, fontWeight: '400' },
  heroCellValue: { color: '#fff', fontSize: 12, fontWeight: '400', marginTop: 4 },
  savedText: { color: '#dbeafe', fontSize: 11, fontWeight: '400', marginTop: 13 },
  segment: { flexDirection: 'row', backgroundColor: '#fff', borderRadius: 14, borderWidth: 1, borderColor: '#e5edff', padding: 5, marginBottom: 14 },
  segmentBtn: { flex: 1, minHeight: 42, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  segmentActive: { backgroundColor: '#2563eb' },
  segmentText: { color: '#64748b', fontSize: 13, fontWeight: '400' },
  segmentTextActive: { color: '#fff' },
  card: { backgroundColor: '#fff', borderRadius: 16, borderWidth: 1, borderColor: '#e5edff', padding: 14, marginBottom: 14 },
  cardHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10, marginBottom: 12 },
  sectionTitle: { color: '#0f172a', fontSize: 16, fontWeight: '400' },
  sectionSub: { color: '#64748b', fontSize: 12, fontWeight: '400', marginTop: 3 },
  stepBadge: { backgroundColor: '#eff6ff', borderRadius: 999, paddingHorizontal: 10, paddingVertical: 6 },
  stepBadgeText: { color: '#2563eb', fontSize: 11, fontWeight: '400' },
  inputRow: { flexDirection: 'row', gap: 11, marginBottom: 13 },
  inputIcon: { width: 42, height: 42, borderRadius: 14, backgroundColor: '#eff6ff', alignItems: 'center', justifyContent: 'center', marginTop: 22 },
  liabilityIcon: { backgroundColor: '#fee2e2' },
  inputBody: { flex: 1 },
  inputLabel: { color: '#0f172a', fontSize: 13, fontWeight: '400' },
  inputHint: { color: '#94a3b8', fontSize: 11, fontWeight: '400', marginTop: 2, marginBottom: 7 },
  amountInput: { minHeight: 50, flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderColor: '#e5edff', borderRadius: 13, backgroundColor: '#fbfdff', paddingHorizontal: 13 },
  currency: { fontSize: 14, fontWeight: '400', color: '#64748b', marginRight: 8 },
  amountTextInput: { flex: 1, paddingVertical: 12, fontSize: 15, color: '#0f172a', fontWeight: '400' },
  insightCard: { flexDirection: 'row', gap: 10, backgroundColor: '#fff', borderRadius: 14, borderWidth: 1, borderColor: '#e5edff', padding: 13, marginBottom: 14 },
  insightText: { flex: 1, color: '#475569', fontSize: 12, lineHeight: 18, fontWeight: '400' },
  primaryBtn: { minHeight: 50, borderRadius: 13, backgroundColor: '#2563eb', alignItems: 'center', justifyContent: 'center', marginBottom: 14 },
  primaryBtnText: { color: '#fff', fontSize: 14, fontWeight: '400' },
});
