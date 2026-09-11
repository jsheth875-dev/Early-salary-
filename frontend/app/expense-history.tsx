import React, { useState, useEffect } from 'react';
import {
  View, Text, StyleSheet, ScrollView, TouchableOpacity,
  ActivityIndicator, RefreshControl, Platform, Alert,
} from 'react-native';
import MobileSafeScreen from '../components/MobileSafeScreen';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { router } from 'expo-router';
import AsyncStorage from '@react-native-async-storage/async-storage';
import axios from 'axios';

import { BACKEND_URL } from "../constants";
import { useAppTheme } from '../theme';
import { downloadGeneratedDocument, firstGeneratedDocument, openGeneratedDocument } from '../lib/documents';

const showAlert = (title: string, message: string) => {
  if (Platform.OS === 'web') window.alert(`${title}\n${message}`);
  else Alert.alert(title, message);
};

export default function ExpenseHistory() {
  const { colors } = useAppTheme();
  const [expenses, setExpenses] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [filter, setFilter] = useState('all');
  const [employeeId, setEmployeeId] = useState('');
  const [companyName, setCompanyName] = useState('');

  useEffect(() => { 
    loadEmployeeAndFetch();
  }, []);

  const loadEmployeeAndFetch = async () => {
    try {
      const userData = await AsyncStorage.getItem('user');
      if (userData) {
        const parsed = JSON.parse(userData);
        setEmployeeId(parsed.employee_id);
        
        // Fetch employee details for company name
        try {
          const empRes = await axios.get(`${BACKEND_URL}/api/employee/${parsed.employee_id}`);
          if (empRes.data.employer_name) {
            setCompanyName(empRes.data.employer_name);
          }
        } catch (e) {}
        
        await fetchExpenses(parsed.employee_id);
      }
    } catch (error) {
      console.error('Error loading user:', error);
      setLoading(false);
    }
  };

  const fetchExpenses = async (empId?: string) => {
    const id = empId || employeeId;
    if (!id) {
      setLoading(false);
      return;
    }
    try {
      const res = await axios.get(`${BACKEND_URL}/api/expenses/${id}`);
      setExpenses(res.data.expenses || []);
    } catch (e) { console.error(e); }
    finally { setLoading(false); setRefreshing(false); }
  };

  const isPendingStatus = (status: string) => ['pending', 'pending_supervisor', 'pending_employer'].includes(status);
  const filtered = filter === 'all' ? expenses : filter === 'pending' ? expenses.filter(e => isPendingStatus(e.status)) : expenses.filter(e => e.status === filter);

  const parseExpenseDescription = (value: string = '') => {
    const lines = value.split('\n').map((line) => line.trim()).filter(Boolean);
    return {
      summary: lines[0] || '-',
      detailRows: lines.slice(1),
    };
  };

  const totalSubmitted = expenses.reduce((s, e) => s + (e.amount || 0), 0);
  const totalApproved = expenses.filter(e => e.status === 'approved').reduce((s, e) => s + (e.amount || 0), 0);
  const totalPending = expenses.filter(e => isPendingStatus(e.status)).reduce((s, e) => s + (e.amount || 0), 0);
  const totalRejected = expenses.filter(e => e.status === 'rejected').reduce((s, e) => s + (e.amount || 0), 0);

  const getStatusStyle = (status: string) => {
    switch (status) {
      case 'approved': return { color: '#2563eb', bg: '#dbeafe', icon: 'check-circle' };
      case 'rejected': return { color: '#dc2626', bg: '#fee2e2', icon: 'close-circle' };
      case 'pending_employer': return { color: '#2563eb', bg: '#dbeafe', icon: 'business' };
      default:         return { color: '#2563eb', bg: '#dbeafe', icon: 'clock-outline' };
    }
  };

  const getCategoryStyle = (cat: string) => {
    switch (cat) {
      case 'travel':     return { icon: 'airplane', color: '#7c3aed', bg: '#ede9fe' };
      case 'food':       return { icon: 'food', color: '#2563eb', bg: '#dbeafe' };
      case 'conveyance': return { icon: 'car-clock', color: '#2563eb', bg: '#dbeafe' };
      case 'office':     return { icon: 'office-building', color: '#2563eb', bg: '#dbeafe' };
      case 'client':     return { icon: 'account-group', color: '#0891b2', bg: '#e0f2fe' };
      default:           return { icon: 'receipt', color: '#64748b', bg: '#f1f5f9' };
    }
  };

  const extractTravelRoute = (desc: string) => {
    const routeMatch = desc.match(/Route:\s*(.+)/);
    const datesMatch = desc.match(/Dates:\s*(.+)/);
    return {
      route: routeMatch?.[1]?.trim() || null,
      dates: datesMatch?.[1]?.trim() || null,
    };
  };

  const handleDocumentAction = async (expense: any, action: 'view' | 'download') => {
    const doc = firstGeneratedDocument(expense);
    if (!doc?.id) {
      showAlert('Document Pending', 'Advice document is not generated yet.');
      return;
    }
    try {
      if (action === 'view') await openGeneratedDocument(doc.id, doc.document_name);
      else await downloadGeneratedDocument(doc.id, doc.document_name);
    } catch (e: any) {
      showAlert('Error', e.response?.data?.detail || 'Unable to open advice document');
    }
  };

  if (loading) {
    return <View style={s.center}><ActivityIndicator size="large" color={colors.primary} /></View>;
  }

  return (
    <MobileSafeScreen style={[s.container, { backgroundColor: colors.background }]}>
      <View style={[s.header, { backgroundColor: colors.surface, borderBottomColor: colors.border }]}>
        <TouchableOpacity onPress={() => router.back()} style={s.backBtn} data-testid="expense-history-back">
          <Ionicons name="arrow-back" size={24} color="#0f172a" />
        </TouchableOpacity>
        <View style={{ flex: 1, alignItems: 'center' }}>
          <Text style={s.headerTitle}>Expense History</Text>
          {companyName && <Text style={s.companySubtitle}>{companyName}</Text>}
        </View>
        <TouchableOpacity onPress={() => router.push('/submit-expense')} data-testid="new-expense-btn">
          <Ionicons name="add-circle" size={28} color={colors.primary} />
        </TouchableOpacity>
      </View>

      <ScrollView style={s.content} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); fetchExpenses(); }} />}>
        {/* Summary */}
        <View style={s.summaryRow}>
          <View style={[s.summaryCard, { backgroundColor: '#dbeafe' }]}>
            <Text style={s.summaryLabel}>Total</Text>
            <Text style={s.summaryValue}>?{totalSubmitted.toLocaleString()}</Text>
          </View>
          <View style={[s.summaryCard, { backgroundColor: '#dbeafe' }]}>
            <Text style={s.summaryLabel}>Approved</Text>
            <Text style={[s.summaryValue, { color: '#2563eb' }]}>?{totalApproved.toLocaleString()}</Text>
          </View>
          <View style={[s.summaryCard, { backgroundColor: '#dbeafe' }]}>
            <Text style={s.summaryLabel}>Pending</Text>
            <Text style={[s.summaryValue, { color: '#2563eb' }]}>?{totalPending.toLocaleString()}</Text>
          </View>
        </View>

        {/* Filters */}
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={s.filters}>
          {[
            { key: 'all', label: `All (${expenses.length})` },
            { key: 'pending', label: `Pending (${expenses.filter(e => isPendingStatus(e.status)).length})` },
            { key: 'approved', label: `Approved (${expenses.filter(e => e.status === 'approved').length})` },
            { key: 'rejected', label: `Rejected (${expenses.filter(e => e.status === 'rejected').length})` },
          ].map(f => (
            <TouchableOpacity key={f.key} style={[s.filterChip, filter === f.key && s.filterActive]}
              onPress={() => setFilter(f.key)}>
              <Text style={[s.filterText, filter === f.key && s.filterTextActive]}>{f.label}</Text>
            </TouchableOpacity>
          ))}
        </ScrollView>

        {/* Expense List */}
        {filtered.length === 0 ? (
          <View style={s.empty}>
            <MaterialCommunityIcons name="receipt" size={48} color="#94a3b8" />
            <Text style={s.emptyText}>No expenses found</Text>
          </View>
        ) : filtered.map(exp => {
          const status = getStatusStyle(exp.status);
          const catStyle = getCategoryStyle(exp.category);
          const parsedDescription = parseExpenseDescription(exp.description);
          const details = exp.details || {};
          const detailRows = Object.entries(details).filter(([, value]) => value).map(([key, value]) => `${key.replace(/_/g, ' ')}: ${value}`);
          const hasReceipt = Boolean(exp.receipt?.name || exp.receipt?.url || exp.receipt?.uri);
          const isTravel = exp.category === 'travel';
          const travelInfo = isTravel ? extractTravelRoute(exp.description || '') : null;
          const categoryLabel = exp.category
            ? exp.category.charAt(0).toUpperCase() + exp.category.slice(1)
            : 'Expense';
          return (
            <View key={exp.id} style={s.card} data-testid={`expense-item-${exp.id}`}>
              <View style={s.cardTop}>
                <View style={[s.iconCircle, { backgroundColor: catStyle.bg }]}>
                  <MaterialCommunityIcons name={catStyle.icon as any} size={22} color={catStyle.color} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={s.cardCategory}>{categoryLabel}</Text>
                  {isTravel && travelInfo?.route ? (
                    <Text style={s.cardRoute}>{travelInfo.route}</Text>
                  ) : (
                    <Text style={s.cardDesc} numberOfLines={1}>{parsedDescription.summary}</Text>
                  )}
                  {isTravel && travelInfo?.dates && (
                    <Text style={s.cardDates}>{travelInfo.dates}</Text>
                  )}
                </View>
                <View style={{ alignItems: 'flex-end' }}>
                  <Text style={s.cardAmount}>?{(exp.amount || 0).toLocaleString()}</Text>
                  <View style={[s.statusBadge, { backgroundColor: status.bg }]}>
                    <Text style={[s.statusText, { color: status.color }]}>{(exp.status || 'pending').toUpperCase()}</Text>
                  </View>
                </View>
              </View>
              {isTravel && parsedDescription.detailRows.some(r => r.startsWith('EXPENSE BREAKDOWN')) ? (
                <View style={s.travelBreakdown}>
                  {parsedDescription.detailRows
                    .filter(r => /^\d+\./.test(r))
                    .map((row, i) => (
                      <Text key={i} style={s.travelBreakdownRow}>{row}</Text>
                    ))}
                </View>
              ) : (detailRows.length > 0 || parsedDescription.detailRows.length > 0) ? (
                <View style={s.detailList}>
                  {[...detailRows, ...parsedDescription.detailRows.filter(row => !detailRows.some(d => row.toLowerCase().startsWith(d.split(':')[0].toLowerCase())))].map((row) => (
                    <Text key={row} style={s.detailText}>{row}</Text>
                  ))}
                  <Text style={s.detailText}>Receipt: {hasReceipt ? exp.receipt.name || 'Attached' : 'Not attached'}</Text>
                  {exp.approver_remarks ? <Text style={s.detailText}>Remarks: {exp.approver_remarks}</Text> : null}
                  {exp.payout_status ? <Text style={s.detailText}>Wallet: {exp.payout_status}</Text> : null}
                </View>
              ) : null}
              <View style={s.cardBottom}>
                <Text style={s.cardDate}>Submitted: {exp.submitted_at ? new Date(exp.submitted_at).toLocaleDateString() : '-'}</Text>
                {exp.reviewed_at && <Text style={s.cardDate}>Reviewed: {new Date(exp.reviewed_at).toLocaleDateString()}</Text>}
              </View>
              {exp.status === 'approved' && firstGeneratedDocument(exp) ? (
                <View style={s.docActions}>
                  <TouchableOpacity style={s.docButton} onPress={() => handleDocumentAction(exp, 'view')}>
                    <Ionicons name="eye-outline" size={14} color="#2563eb" />
                    <Text style={s.docButtonText}>View Advice</Text>
                  </TouchableOpacity>
                  <TouchableOpacity style={s.docButton} onPress={() => handleDocumentAction(exp, 'download')}>
                    <Ionicons name="download-outline" size={14} color="#2563eb" />
                    <Text style={s.docButtonText}>Download</Text>
                  </TouchableOpacity>
                </View>
              ) : null}
            </View>
          );
        })}

        <View style={{ height: 40 }} />
      </ScrollView>
    </MobileSafeScreen>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#f8fafc' },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 20, paddingVertical: 16, backgroundColor: '#fff', borderBottomWidth: 1, borderBottomColor: '#e5e7eb' },
  backBtn: { padding: 4 },
  headerTitle: { fontSize: 18, fontWeight: '400', color: '#0f172a' },
  companySubtitle: { fontSize: 12, color: '#64748b', marginTop: 2 },
  content: { flex: 1, padding: 16 },
  summaryRow: { flexDirection: 'row', gap: 10, marginBottom: 16 },
  summaryCard: { flex: 1, borderRadius: 12, padding: 12, alignItems: 'center' },
  summaryLabel: { fontSize: 12, color: '#64748b', marginBottom: 4 },
  summaryValue: { fontSize: 16, fontWeight: '400', color: '#0f172a' },
  filters: { marginBottom: 16, flexGrow: 0 },
  filterChip: { paddingHorizontal: 16, paddingVertical: 8, borderRadius: 20, backgroundColor: '#f1f5f9', marginRight: 8 },
  filterActive: { backgroundColor: '#2563eb' },
  filterText: { fontSize: 13, fontWeight: '400', color: '#64748b' },
  filterTextActive: { color: '#fff' },
  card: { backgroundColor: '#fff', borderRadius: 12, padding: 14, marginBottom: 10, borderWidth: 1, borderColor: '#e5e7eb' },
  cardTop: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  iconCircle: { width: 42, height: 42, borderRadius: 12, justifyContent: 'center', alignItems: 'center' },
  cardCategory: { fontSize: 15, fontWeight: '400', color: '#0f172a', textTransform: 'capitalize' },
  cardDesc: { fontSize: 13, color: '#64748b', marginTop: 2 },
  cardRoute: { fontSize: 13, fontWeight: '400', color: '#5b21b6', marginTop: 2 },
  cardDates: { fontSize: 11, color: '#94a3b8', marginTop: 2 },
  detailList: { backgroundColor: '#f8fafc', borderRadius: 10, padding: 10, marginTop: 12, gap: 4 },
  detailText: { fontSize: 12, color: '#475569', lineHeight: 18 },
  travelBreakdown: { backgroundColor: '#faf5ff', borderRadius: 10, padding: 10, marginTop: 10, borderLeftWidth: 3, borderLeftColor: '#7c3aed' },
  travelBreakdownRow: { fontSize: 12, color: '#5b21b6', lineHeight: 20, fontWeight: '400' },
  cardAmount: { fontSize: 16, fontWeight: '400', color: '#0f172a' },
  statusBadge: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 8, marginTop: 4 },
  statusText: { fontSize: 10, fontWeight: '400' },
  cardBottom: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 10, paddingTop: 10, borderTopWidth: 1, borderTopColor: '#f1f5f9' },
  cardDate: { fontSize: 12, color: '#94a3b8' },
  docActions: { flexDirection: 'row', gap: 8, marginTop: 10, flexWrap: 'wrap' },
  docButton: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: '#eff6ff', borderWidth: 1, borderColor: '#bfdbfe', borderRadius: 8, paddingHorizontal: 10, paddingVertical: 7 },
  docButtonText: { color: '#2563eb', fontSize: 12, fontWeight: '400' },
  empty: { alignItems: 'center', paddingVertical: 40 },
  emptyText: { fontSize: 14, color: '#94a3b8', marginTop: 8 },
});

