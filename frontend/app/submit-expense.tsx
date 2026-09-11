import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator, Alert, Platform, ScrollView, StyleSheet,
  Text, TextInput, TouchableOpacity, View,
} from 'react-native';
import MobileSafeScreen from '../components/MobileSafeScreen';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { router } from 'expo-router';
import AsyncStorage from '@react-native-async-storage/async-storage';
import axios from 'axios';
import * as DocumentPicker from 'expo-document-picker';
import { Calendar } from 'react-native-calendars';

import { BACKEND_URL } from '../constants';
import { useAppTheme } from '../theme';
import { configureAuthHeader } from '../lib/auth';

const showAlert = (title: string, message: string) => {
  if (Platform.OS === 'web') window.alert(`${title}\n${message}`);
  else Alert.alert(title, message);
};

const categories = [
  { id: 'travel', name: 'Travel', icon: 'briefcase-outline', tone: '#eff6ff', color: '#2563eb' },
  { id: 'conveyance', name: 'Conveyance', icon: 'map-marker-distance', tone: '#ecfdf5', color: '#059669' },
  { id: 'office', name: 'Office Supplies', icon: 'file-document-edit-outline', tone: '#f5f3ff', color: '#7c3aed' },
  { id: 'food', name: 'Food & Meals', icon: 'silverware-fork-knife', tone: '#fff7ed', color: '#ea580c' },
  { id: 'client', name: 'Client Meeting', icon: 'account-tie-outline', tone: '#f0fdfa', color: '#0f766e' },
  { id: 'other', name: 'Other', icon: 'dots-horizontal-circle-outline', tone: '#f8fafc', color: '#475569' },
];

const fieldMap: Record<string, { key: string; label: string; placeholder: string; required?: boolean; multiline?: boolean }[]> = {
  office: [
    { key: 'vendor', label: 'Vendor', placeholder: 'Vendor or shop name', required: true },
    { key: 'invoice_number', label: 'Invoice Number', placeholder: 'Bill or invoice number', required: true },
    { key: 'expense_date', label: 'Expense Date', placeholder: 'Select date', required: true },
    { key: 'item_type', label: 'Item Type', placeholder: 'Stationery, hardware, software', required: true },
    { key: 'department_use', label: 'Department / Use Case', placeholder: 'Team or business use', required: true },
    { key: 'gst_amount', label: 'GST Amount', placeholder: 'Optional GST amount' },
  ],
  food: [
    { key: 'meal_type', label: 'Meal Type', placeholder: 'Breakfast, lunch, dinner', required: true },
    { key: 'vendor', label: 'Restaurant / Vendor', placeholder: 'Restaurant or vendor name', required: true },
    { key: 'expense_date', label: 'Meal Date', placeholder: 'Select date', required: true },
    { key: 'attendees', label: 'Attendees', placeholder: 'Self, team, client names' },
    { key: 'business_purpose', label: 'Business Purpose', placeholder: 'Reason for meal', required: true, multiline: true },
  ],
  client: [
    { key: 'client_name', label: 'Client Name', placeholder: 'Client or company name', required: true },
    { key: 'expense_date', label: 'Meeting Date', placeholder: 'Select date', required: true },
    { key: 'venue_vendor', label: 'Venue / Vendor', placeholder: 'Venue, restaurant, or vendor', required: true },
    { key: 'attendees', label: 'Attendees', placeholder: 'People present', required: true },
    { key: 'meeting_purpose', label: 'Meeting Purpose', placeholder: 'Purpose and outcome', required: true, multiline: true },
    { key: 'project', label: 'Opportunity / Project', placeholder: 'Optional linked project' },
  ],
  other: [
    { key: 'merchant', label: 'Merchant', placeholder: 'Merchant or vendor', required: true },
    { key: 'expense_date', label: 'Expense Date', placeholder: 'Select date', required: true },
    { key: 'invoice_number', label: 'Invoice Number', placeholder: 'Optional bill number' },
    { key: 'purpose', label: 'Purpose', placeholder: 'Why this expense was needed', required: true, multiline: true },
    { key: 'notes', label: 'Notes', placeholder: 'Additional details', multiline: true },
  ],
};

export default function SubmitExpense() {
  const { colors } = useAppTheme();
  const [category, setCategory] = useState('');
  const [amount, setAmount] = useState('');
  const [description, setDescription] = useState('');
  const [details, setDetails] = useState<Record<string, string>>({});
  const [receipt, setReceipt] = useState<any>(null);
  const [receiptLimit, setReceiptLimit] = useState(1000);
  const [employeeId, setEmployeeId] = useState('');
  const [loading, setLoading] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [openDateField, setOpenDateField] = useState<string | null>(null);
  const [facilityDisabled, setFacilityDisabled] = useState(false);

  useEffect(() => {
    const load = async () => {
      await configureAuthHeader();
      const userData = await AsyncStorage.getItem('user');
      if (userData) {
        const parsed = JSON.parse(userData);
        setEmployeeId(parsed.employee_id || '');
        try {
          const empRes = await axios.get(`${BACKEND_URL}/api/employee/${parsed.employee_id}`);
          setFacilityDisabled(empRes.data?.product_access?.reimbursement === false);
        } catch {
          setFacilityDisabled(parsed.product_access?.reimbursement === false);
        }
      }
    };
    load();
  }, []);

  const activeFields = useMemo(() => fieldMap[category] || [], [category]);
  const amountNum = parseFloat(amount) || 0;
  const receiptRequired = amountNum > receiptLimit;

  const selectCategory = (id: string) => {
    if (id === 'travel') { router.push('/travel-request'); return; }
    if (id === 'conveyance') { router.push('/conveyance-request'); return; }
    setCategory(id);
    setDetails({});
  };

  const pickReceipt = async () => {
    const result = await DocumentPicker.getDocumentAsync({ type: ['image/*', 'application/pdf'], copyToCacheDirectory: true });
    if (!result.canceled) {
      const file = result.assets[0];
      setReceipt({ name: file.name, size: file.size || 0, mimeType: file.mimeType || '', uri: file.uri });
    }
  };

  const buildDescription = () => {
    const categoryName = categories.find(c => c.id === category)?.name || 'Expense';
    const rows = activeFields
      .map(field => ({ label: field.label, value: details[field.key]?.trim() }))
      .filter(row => row.value)
      .map(row => `${row.label}: ${row.value}`);
    return [description.trim() || categoryName, ...rows].join('\n');
  };

  const handleSubmit = async () => {
    if (!category) return showAlert('Error', 'Please select an expense category');
    if (!amountNum || amountNum <= 0) return showAlert('Error', 'Please enter a valid amount');
    const missing = activeFields.find(field => field.required && !details[field.key]?.trim());
    if (missing) return showAlert('Error', `Please enter ${missing.label}`);
    if (receiptRequired && !receipt) return showAlert('Receipt Required', `Attach a bill for claims above ₹${receiptLimit.toLocaleString('en-IN')}`);
    setLoading(true);
    try {
      const response = await axios.post(`${BACKEND_URL}/api/expenses/submit`, {
        employee_id: employeeId,
        category,
        amount: amountNum,
        description: buildDescription(),
        details,
        receipt: receipt || {},
        expense_date: details.expense_date || '',
      });
      if (response.data.success) setSubmitted(true);
    } catch (error: any) {
      showAlert('Error', error.response?.data?.detail || 'Failed to submit expense');
    } finally {
      setLoading(false);
    }
  };

  if (submitted) {
    return (
      <MobileSafeScreen style={[s.container, { backgroundColor: colors.background }]}>
        <View style={s.successContainer}>
          <Ionicons name="checkmark-circle" size={72} color={colors.success} />
          <Text style={[s.successTitle, { color: colors.text }]}>Claim Submitted</Text>
          <Text style={[s.successMessage, { color: colors.muted }]}>Your reimbursement claim is submitted for approval.</Text>
          <TouchableOpacity style={[s.submitButton, { backgroundColor: colors.primary }]} onPress={() => router.replace('/expense-history')}>
            <Text style={s.submitButtonText}>View History</Text>
          </TouchableOpacity>
        </View>
      </MobileSafeScreen>
    );
  }

  if (facilityDisabled) {
    return (
      <MobileSafeScreen style={[s.container, { backgroundColor: colors.background }]}>
        <View style={[s.header, { backgroundColor: colors.surface, borderBottomColor: colors.border }]}>
          <TouchableOpacity onPress={() => router.back()} style={s.backButton}>
            <Ionicons name="arrow-back" size={24} color={colors.text} />
          </TouchableOpacity>
          <Text style={[s.headerTitle, { color: colors.text }]}>Submit Reimbursement</Text>
          <View style={{ width: 40 }} />
        </View>
        <View style={s.successContainer}>
          <MaterialCommunityIcons name="receipt-text-remove-outline" size={64} color="#94a3b8" />
          <Text style={[s.successTitle, { color: colors.text }]}>Facility Unavailable</Text>
          <Text style={[s.successMessage, { color: colors.muted }]}>Reimbursement facility is disabled by Admin for your employer.</Text>
          <TouchableOpacity style={[s.submitButton, { backgroundColor: colors.primary, paddingHorizontal: 28 }]} onPress={() => router.back()}>
            <Text style={s.submitButtonText}>Go Back</Text>
          </TouchableOpacity>
        </View>
      </MobileSafeScreen>
    );
  }

  return (
    <MobileSafeScreen style={[s.container, { backgroundColor: colors.background }]}>
      <View style={[s.header, { backgroundColor: colors.surface, borderBottomColor: colors.border }]}>
        <TouchableOpacity onPress={() => router.back()} style={s.backButton}>
          <Ionicons name="arrow-back" size={24} color={colors.text} />
        </TouchableOpacity>
        <Text style={[s.headerTitle, { color: colors.text }]}>Submit Reimbursement</Text>
        <View style={{ width: 40 }} />
      </View>

      <ScrollView showsVerticalScrollIndicator={false} style={s.content} contentContainerStyle={s.contentBody}>
        <View style={s.claimHero}>
          <View style={s.heroIcon}>
            <MaterialCommunityIcons name="receipt-text-check-outline" size={30} color="#2563eb" />
          </View>
          <View style={s.heroCopy}>
            <Text style={s.heroEyebrow}>Reimbursement Claim</Text>
            <Text style={s.heroTitle}>Add the bill details your finance team needs.</Text>
            <Text style={s.heroSub}>Receipts are required for claims above Rs. {receiptLimit.toLocaleString('en-IN')}.</Text>
          </View>
        </View>

        <Text style={[s.label, { color: colors.text }]}>Claim Type</Text>
        <View style={s.categoriesGrid}>
          {categories.map(cat => {
            const active = category === cat.id;
            return (
              <TouchableOpacity
                key={cat.id}
                style={[s.categoryItem, { backgroundColor: active ? cat.color : colors.surface, borderColor: active ? cat.color : colors.border }]}
                onPress={() => selectCategory(cat.id)}
              >
                <View style={[s.categoryIcon, { backgroundColor: active ? 'rgba(255,255,255,0.18)' : cat.tone }]}>
                  <MaterialCommunityIcons name={cat.icon as any} size={24} color={active ? '#fff' : cat.color} />
                </View>
                <Text style={[s.categoryName, { color: active ? '#fff' : colors.text }]}>{cat.name}</Text>
              </TouchableOpacity>
            );
          })}
        </View>

        <Text style={[s.label, { color: colors.text }]}>Amount</Text>
        <View style={[s.inputContainer, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          <Text style={[s.currency, { color: colors.text }]}>₹</Text>
          <TextInput style={[s.input, { color: colors.text }]} placeholder="Enter amount" value={amount} onChangeText={setAmount} keyboardType="numeric" placeholderTextColor={colors.faint} />
        </View>

        <Text style={[s.label, { color: colors.text }]}>Short Description</Text>
        <View style={[s.inputContainer, s.textAreaContainer, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          <TextInput style={[s.input, s.textArea, { color: colors.text }]} placeholder="Short reason for the claim" value={description} onChangeText={setDescription} multiline placeholderTextColor={colors.faint} />
        </View>

        {category ? (
          <View style={[s.detailCard, { backgroundColor: colors.surface, borderColor: colors.border }]}>
            <Text style={[s.detailTitle, { color: colors.text }]}>{categories.find(c => c.id === category)?.name} Details</Text>
            {activeFields.map(field => (
              <View key={field.key} style={s.detailField}>
                <Text style={[s.detailLabel, { color: colors.muted }]}>{field.label}{field.required ? ' *' : ''}</Text>
                {field.key === 'expense_date' ? (
                  <>
                    <TouchableOpacity
                      style={[s.dateField, { borderColor: colors.border }]}
                      onPress={() => setOpenDateField(openDateField === field.key ? null : field.key)}
                      activeOpacity={0.8}
                    >
                      <Ionicons name="calendar-outline" size={20} color={colors.muted} />
                      <Text style={[s.dateFieldText, { color: details[field.key] ? colors.text : colors.faint }]}>
                        {details[field.key] || 'Select date'}
                      </Text>
                      <Ionicons name={openDateField === field.key ? 'chevron-up' : 'chevron-down'} size={18} color={colors.faint} />
                    </TouchableOpacity>
                    {openDateField === field.key && (
                      <View style={[s.calendarBox, { borderColor: colors.border }]}>
                        <Calendar
                          current={details[field.key] || new Date().toISOString().slice(0, 10)}
                          markedDates={details[field.key] ? { [details[field.key]]: { selected: true, selectedColor: colors.primary, selectedTextColor: '#fff' } } : {}}
                          onDayPress={(day) => {
                            setDetails(current => ({ ...current, [field.key]: day.dateString }));
                            setOpenDateField(null);
                          }}
                          theme={{ todayTextColor: colors.primary, arrowColor: colors.primary, selectedDayBackgroundColor: colors.primary }}
                        />
                      </View>
                    )}
                  </>
                ) : (
                  <TextInput
                    style={[s.detailInput, field.multiline && s.detailTextArea, { color: colors.text, borderColor: colors.border }]}
                    placeholder={field.placeholder}
                    value={details[field.key] || ''}
                    onChangeText={(value) => setDetails(current => ({ ...current, [field.key]: value }))}
                    multiline={field.multiline}
                    placeholderTextColor={colors.faint}
                  />
                )}
              </View>
            ))}
          </View>
        ) : null}

        <TouchableOpacity style={[s.attachButton, { backgroundColor: colors.surface, borderColor: receiptRequired ? colors.warning : colors.border }]} onPress={pickReceipt}>
          <Ionicons name={receipt ? 'document-attach' : 'attach'} size={20} color={receipt ? colors.success : colors.muted} />
          <Text style={[s.attachText, { color: receipt ? colors.text : colors.muted }]}>
            {receipt ? receipt.name : `Attach Receipt${receiptRequired ? ' *' : ' (Optional)'}`}
          </Text>
        </TouchableOpacity>

        <TouchableOpacity style={[s.submitButton, { backgroundColor: loading ? colors.faint : colors.primary }]} onPress={handleSubmit} disabled={loading}>
          {loading ? <ActivityIndicator color="#fff" /> : (
            <>
              <MaterialCommunityIcons name="file-send-outline" size={20} color="#fff" />
              <Text style={s.submitButtonText}>Submit Claim</Text>
            </>
          )}
        </TouchableOpacity>
      </ScrollView>
    </MobileSafeScreen>
  );
}

const s = StyleSheet.create({
  container: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 20, paddingVertical: 16, borderBottomWidth: 1 },
  backButton: { padding: 4 },
  headerTitle: { fontSize: 18, fontWeight: '400' },
  content: { flex: 1, padding: 20 },
  contentBody: { paddingBottom: 36 },
  claimHero: { flexDirection: 'row', alignItems: 'center', gap: 14, backgroundColor: '#fff', borderRadius: 18, borderWidth: 1, borderColor: '#dbeafe', padding: 16, marginBottom: 20 },
  heroIcon: { width: 56, height: 56, borderRadius: 18, backgroundColor: '#eff6ff', alignItems: 'center', justifyContent: 'center' },
  heroCopy: { flex: 1, minWidth: 0 },
  heroEyebrow: { color: '#2563eb', fontSize: 11, fontWeight: '400', textTransform: 'uppercase', marginBottom: 4 },
  heroTitle: { color: '#0f172a', fontSize: 17, lineHeight: 22, fontWeight: '400' },
  heroSub: { color: '#64748b', fontSize: 12, lineHeight: 17, fontWeight: '400', marginTop: 6 },
  label: { fontSize: 14, fontWeight: '400', marginBottom: 12 },
  categoriesGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginBottom: 24 },
  categoryItem: { width: '31%', borderRadius: 14, padding: 10, alignItems: 'center', justifyContent: 'center', borderWidth: 1, minHeight: 104 },
  categoryIcon: { width: 42, height: 42, borderRadius: 14, alignItems: 'center', justifyContent: 'center', marginBottom: 8 },
  categoryName: { fontSize: 12, fontWeight: '400', textAlign: 'center' },
  inputContainer: { flexDirection: 'row', alignItems: 'center', borderRadius: 12, borderWidth: 1, paddingHorizontal: 16, marginBottom: 16 },
  textAreaContainer: { alignItems: 'flex-start', paddingVertical: 8 },
  currency: { fontSize: 18, fontWeight: '400', marginRight: 8 },
  input: { flex: 1, paddingVertical: 14, fontSize: 15 },
  textArea: { minHeight: 76, textAlignVertical: 'top' },
  detailCard: { borderRadius: 14, borderWidth: 1, padding: 16, marginBottom: 18 },
  detailTitle: { fontSize: 16, fontWeight: '400', marginBottom: 14 },
  detailField: { marginBottom: 12 },
  detailLabel: { fontSize: 12, fontWeight: '400', marginBottom: 6 },
  detailInput: { backgroundColor: '#f8fafc', borderRadius: 10, borderWidth: 1, paddingHorizontal: 12, paddingVertical: 11, fontSize: 14 },
  detailTextArea: { minHeight: 78, textAlignVertical: 'top' },
  dateField: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#f8fafc',
    borderRadius: 10,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 11,
    gap: 10,
  },
  dateFieldText: { flex: 1, fontSize: 14, fontWeight: '400' },
  calendarBox: { borderWidth: 1, borderRadius: 12, overflow: 'hidden', marginTop: 8 },
  attachButton: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', borderRadius: 12, borderWidth: 1, borderStyle: 'dashed', padding: 16, marginBottom: 24, gap: 8 },
  attachText: { fontSize: 14, fontWeight: '400' },
  submitButton: { flexDirection: 'row', justifyContent: 'center', gap: 8, paddingVertical: 16, borderRadius: 12, alignItems: 'center', marginBottom: 40 },
  submitButtonText: { color: '#fff', fontSize: 16, fontWeight: '400' },
  successContainer: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 32 },
  successTitle: { fontSize: 24, fontWeight: '400', marginTop: 18, marginBottom: 8 },
  successMessage: { fontSize: 15, textAlign: 'center', lineHeight: 22, marginBottom: 26 },
});

