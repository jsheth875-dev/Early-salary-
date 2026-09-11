import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import axios from 'axios';

import { BACKEND_URL } from '../constants';
import { configureAuthHeader } from '../lib/auth';

type Props = {
  visible: boolean;
  request: any;
  onClose: () => void;
  onMarkPaid?: (installment: any) => Promise<void> | void;
};

const money = (value: any) => `Rs. ${Number(value || 0).toLocaleString('en-IN')}`;

const statusStyle = (status: string) => {
  const normalized = String(status || 'pending').toLowerCase();
  if (normalized === 'paid') return { bg: '#dcfce7', text: '#15803d' };
  if (normalized === 'overdue') return { bg: '#fee2e2', text: '#dc2626' };
  return { bg: '#eff6ff', text: '#2563eb' };
};

export default function RepaymentScheduleModal({ visible, request, onClose, onMarkPaid }: Props) {
  const [loading, setLoading] = useState(false);
  const [scheduleData, setScheduleData] = useState<any>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!visible || !request?.id) return;
    fetchSchedule();
  }, [visible, request?.id]);

  const fetchSchedule = async () => {
    try {
      setLoading(true);
      setError('');
      await configureAuthHeader();
      const response = await axios.get(`${BACKEND_URL}/api/early-salary/${request.id}/repayment-schedule`);
      setScheduleData(response.data);
    } catch (err: any) {
      setError(err?.response?.data?.detail || 'Unable to load repayment schedule');
    } finally {
      setLoading(false);
    }
  };

  const selectedRequest = scheduleData?.request || request || {};
  const schedule = scheduleData?.schedule || [];
  const summary = scheduleData?.summary || {};

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.overlay}>
        <View style={styles.sheet}>
          <View style={styles.header}>
            <View style={styles.headerTitleRow}>
              <MaterialCommunityIcons name="calendar-clock" size={21} color="#2563eb" />
              <Text style={styles.title}>Repayment Schedule</Text>
            </View>
            <TouchableOpacity style={styles.closeButton} onPress={onClose}>
              <Ionicons name="close" size={22} color="#0f172a" />
            </TouchableOpacity>
          </View>

          <ScrollView showsVerticalScrollIndicator={false}>
            <View style={styles.summaryBand}>
              <View style={styles.summaryItem}>
                <Text style={styles.summaryValue}>{money(selectedRequest.advance_amount)}</Text>
                <Text style={styles.summaryLabel}>Advance</Text>
              </View>
              <View style={styles.summaryItem}>
                <Text style={styles.summaryValue}>{money(selectedRequest.installment_amount)}</Text>
                <Text style={styles.summaryLabel}>EMI</Text>
              </View>
              <View style={styles.summaryItem}>
                <Text style={styles.summaryValue}>{selectedRequest.repayment_months || schedule.length || 1}</Text>
                <Text style={styles.summaryLabel}>Months</Text>
              </View>
            </View>

            <View style={styles.detailGrid}>
              <View style={styles.detailRow}>
                <Text style={styles.detailLabel}>Employee</Text>
                <Text style={styles.detailValue}>{selectedRequest.employee_name || selectedRequest.employee_id || '-'}</Text>
              </View>
              <View style={styles.detailRow}>
                <Text style={styles.detailLabel}>Employer</Text>
                <Text style={styles.detailValue}>{selectedRequest.company_name || selectedRequest.employer_name || '-'}</Text>
              </View>
              <View style={styles.detailRow}>
                <Text style={styles.detailLabel}>Total Repayment</Text>
                <Text style={styles.detailValue}>{money(selectedRequest.total_repayment_amount || selectedRequest.repayment_total_amount || selectedRequest.advance_amount)}</Text>
              </View>
              <View style={styles.detailRow}>
                <Text style={styles.detailLabel}>Paid</Text>
                <Text style={styles.detailValue}>{money(summary.total_paid)}</Text>
              </View>
            </View>

            {loading ? (
              <View style={styles.centerState}>
                <ActivityIndicator size="small" color="#2563eb" />
                <Text style={styles.stateText}>Loading schedule...</Text>
              </View>
            ) : error ? (
              <View style={styles.centerState}>
                <Text style={styles.errorText}>{error}</Text>
                <TouchableOpacity style={styles.retryButton} onPress={fetchSchedule}>
                  <Text style={styles.retryText}>Refresh</Text>
                </TouchableOpacity>
              </View>
            ) : schedule.length === 0 ? (
              <View style={styles.centerState}>
                <Text style={styles.stateText}>No repayment installments found.</Text>
              </View>
            ) : (
              <View style={styles.scheduleList}>
                {schedule.map((installment: any) => {
                  const pill = statusStyle(installment.status);
                  return (
                    <View key={installment.id || installment.installment_number} style={styles.installmentRow}>
                      <View style={styles.installmentNumber}>
                        <Text style={styles.installmentNumberText}>{installment.installment_number}</Text>
                      </View>
                      <View style={styles.installmentBody}>
                        <View style={styles.installmentTop}>
                          <Text style={styles.installmentAmount}>{money(installment.due_amount)}</Text>
                          <View style={[styles.statusPill, { backgroundColor: pill.bg }]}>
                            <Text style={[styles.statusText, { color: pill.text }]}>{String(installment.status || 'pending').toUpperCase()}</Text>
                          </View>
                        </View>
                        <Text style={styles.installmentMeta}>Due: {installment.due_date || '-'}</Text>
                        <Text style={styles.installmentMeta}>
                          Principal: {money(installment.principal_amount)} | Interest: {money(installment.interest_amount)} | Paid: {money(installment.paid_amount)}
                        </Text>
                        {onMarkPaid && installment.status !== 'paid' ? (
                          <TouchableOpacity style={styles.markPaidButton} onPress={async () => { await onMarkPaid(installment); fetchSchedule(); }}>
                            <Ionicons name="checkmark-circle-outline" size={14} color="#fff" />
                            <Text style={styles.markPaidText}>Mark Paid</Text>
                          </TouchableOpacity>
                        ) : null}
                      </View>
                    </View>
                  );
                })}
              </View>
            )}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: 'rgba(15,23,42,0.52)', justifyContent: 'flex-end' },
  sheet: { backgroundColor: '#fff', borderTopLeftRadius: 20, borderTopRightRadius: 20, padding: 18, maxHeight: Platform.OS === 'web' ? '86%' : '90%' },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14 },
  headerTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  title: { color: '#0f172a', fontSize: 22, fontWeight: '400' },
  closeButton: { width: 34, height: 34, alignItems: 'center', justifyContent: 'center' },
  summaryBand: { flexDirection: 'row', gap: 8, marginBottom: 12 },
  summaryItem: { flex: 1, backgroundColor: '#eff6ff', borderRadius: 8, borderWidth: 1, borderColor: '#bfdbfe', padding: 10 },
  summaryValue: { color: '#0f172a', fontSize: 18, fontWeight: '400' },
  summaryLabel: { color: '#64748b', fontSize: 12, fontWeight: '400', marginTop: 3 },
  detailGrid: { borderWidth: 1, borderColor: '#e5eefb', borderRadius: 8, marginBottom: 12, overflow: 'hidden' },
  detailRow: { flexDirection: 'row', justifyContent: 'space-between', gap: 10, paddingHorizontal: 12, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: '#eef2f7' },
  detailLabel: { flex: 1, color: '#64748b', fontSize: 12, fontWeight: '400' },
  detailValue: { flex: 1.4, color: '#0f172a', fontSize: 12, fontWeight: '400', textAlign: 'right' },
  centerState: { alignItems: 'center', justifyContent: 'center', paddingVertical: 28 },
  stateText: { color: '#64748b', fontSize: 13, fontWeight: '400', marginTop: 8 },
  errorText: { color: '#dc2626', fontSize: 13, fontWeight: '400', textAlign: 'center' },
  retryButton: { marginTop: 10, backgroundColor: '#2563eb', borderRadius: 8, paddingHorizontal: 14, paddingVertical: 8 },
  retryText: { color: '#fff', fontSize: 12, fontWeight: '400' },
  scheduleList: { gap: 9, paddingBottom: 10 },
  installmentRow: { flexDirection: 'row', gap: 10, borderWidth: 1, borderColor: '#e5eefb', borderRadius: 8, padding: 10, backgroundColor: '#fff' },
  installmentNumber: { width: 30, height: 30, borderRadius: 15, backgroundColor: '#eff6ff', alignItems: 'center', justifyContent: 'center' },
  installmentNumberText: { color: '#2563eb', fontSize: 12, fontWeight: '400' },
  installmentBody: { flex: 1, minWidth: 0 },
  installmentTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  installmentAmount: { color: '#0f172a', fontSize: 18, fontWeight: '400' },
  installmentMeta: { color: '#64748b', fontSize: 13, fontWeight: '400', marginTop: 4 },
  statusPill: { borderRadius: 999, paddingHorizontal: 8, paddingVertical: 4 },
  statusText: { fontSize: 9, fontWeight: '400' },
  markPaidButton: { alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 8, backgroundColor: '#2563eb', borderRadius: 8, paddingHorizontal: 10, paddingVertical: 7 },
  markPaidText: { color: '#fff', fontSize: 11, fontWeight: '400' },
});
