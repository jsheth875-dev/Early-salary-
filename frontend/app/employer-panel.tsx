import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  SafeAreaView,
  ActivityIndicator,
  RefreshControl,
  Modal,
  Alert,
} from 'react-native';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { router } from 'expo-router';
import AsyncStorage from '@react-native-async-storage/async-storage';
import axios from 'axios';

const BACKEND_URL = process.env.EXPO_PUBLIC_BACKEND_URL;

interface EarlySalaryRequest {
  id: string;
  employee_id: string;
  amount: number;
  fee: number;
  net_amount: number;
  status: string;
  request_date: string;
}

interface Employee {
  employee_id: string;
  name: string;
  email: string;
  monthly_salary: number;
  joining_date: string;
}

export default function EmployerPanel() {
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [activeTab, setActiveTab] = useState('requests');
  const [salaryRequests, setSalaryRequests] = useState<EarlySalaryRequest[]>([]);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [selectedRequest, setSelectedRequest] = useState<EarlySalaryRequest | null>(null);
  const [showModal, setShowModal] = useState(false);
  const [stats, setStats] = useState({
    totalRequests: 0,
    pendingRequests: 0,
    approvedAmount: 0,
    totalEmployees: 1,
  });

  useEffect(() => {
    loadData();
  }, []);

  const loadData = async () => {
    try {
      await Promise.all([
        fetchSalaryRequests(),
        fetchEmployees(),
      ]);
    } catch (error) {
      console.error('Error:', error);
    } finally {
      setLoading(false);
    }
  };

  const fetchSalaryRequests = async () => {
    try {
      const response = await axios.get(`${BACKEND_URL}/api/admin/early-salary`);
      const requests = response.data.requests || [];
      setSalaryRequests(requests);
      
      // Calculate stats
      const pending = requests.filter((r: any) => r.status === 'pending').length;
      const approved = requests.filter((r: any) => r.status === 'approved' || r.status === 'disbursed');
      const totalApproved = approved.reduce((sum: number, r: any) => sum + (r.advance_amount || r.amount || 0), 0);
      
      setStats({
        totalRequests: requests.length,
        pendingRequests: pending,
        approvedAmount: totalApproved,
        totalEmployees: 1,
      });
    } catch (error) {
      console.error('Error fetching requests:', error);
    }
  };

  const fetchEmployees = async () => {
    try {
      const response = await axios.get(`${BACKEND_URL}/api/employee/emp_001`);
      setEmployees([response.data]);
    } catch (error) {
      console.error('Error fetching employees:', error);
    }
  };

  const handleApproveRequest = async (requestId: string) => {
    try {
      await axios.post(`${BACKEND_URL}/api/early-salary/transfer/${requestId}`);
      Alert.alert('सफल', 'अनुरोध स्वीकृत और राशि स्थानांतरित');
      fetchSalaryRequests();
      setShowModal(false);
    } catch (error) {
      Alert.alert('त्रुटि', 'अनुरोध स्वीकृत करने में विफल');
    }
  };

  const onRefresh = async () => {
    setRefreshing(true);
    await loadData();
    setRefreshing(false);
  };

  const getStatusColor = (status: string) => {
    switch (status) {
      case 'approved':
      case 'disbursed':
        return { bg: '#dcfce7', text: '#16a34a' };
      case 'pending':
        return { bg: '#fef3c7', text: '#d97706' };
      case 'rejected':
        return { bg: '#fee2e2', text: '#dc2626' };
      default:
        return { bg: '#f1f5f9', text: '#64748b' };
    }
  };

  const getStatusText = (status: string) => {
    switch (status) {
      case 'approved': return 'स्वीकृत';
      case 'disbursed': return 'भुगतान हो गया';
      case 'pending': return 'लंबित';
      case 'rejected': return 'अस्वीकृत';
      default: return status;
    }
  };

  if (loading) {
    return (
      <View style={styles.loadingContainer}>
        <ActivityIndicator size="large" color="#1a1a1a" />
      </View>
    );
  }

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backButton}>
          <Ionicons name="arrow-back" size={24} color="#0f172a" />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Employer Panel</Text>
        <TouchableOpacity onPress={onRefresh}>
          <Ionicons name="refresh" size={24} color="#0f172a" />
        </TouchableOpacity>
      </View>

      {/* Stats Cards */}
      <View style={styles.statsContainer}>
        <View style={[styles.statCard, { backgroundColor: '#dbeafe' }]}>
          <MaterialCommunityIcons name="account-group" size={28} color="#2563eb" />
          <Text style={styles.statNumber}>{stats.totalEmployees}</Text>
          <Text style={styles.statLabel}>कर्मचारी</Text>
        </View>
        <View style={[styles.statCard, { backgroundColor: '#fef3c7' }]}>
          <MaterialCommunityIcons name="clock-outline" size={28} color="#d97706" />
          <Text style={styles.statNumber}>{stats.pendingRequests}</Text>
          <Text style={styles.statLabel}>लंबित अनुरोध</Text>
        </View>
        <View style={[styles.statCard, { backgroundColor: '#dcfce7' }]}>
          <MaterialCommunityIcons name="cash" size={28} color="#16a34a" />
          <Text style={styles.statNumber}>₹{(stats.approvedAmount / 1000).toFixed(0)}K</Text>
          <Text style={styles.statLabel}>स्वीकृत राशि</Text>
        </View>
      </View>

      {/* Tabs */}
      <View style={styles.tabs}>
        <TouchableOpacity
          style={[styles.tab, activeTab === 'requests' && styles.tabActive]}
          onPress={() => setActiveTab('requests')}
        >
          <Text style={[styles.tabText, activeTab === 'requests' && styles.tabTextActive]}>
            सैलरी अनुरोध
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.tab, activeTab === 'employees' && styles.tabActive]}
          onPress={() => setActiveTab('employees')}
        >
          <Text style={[styles.tabText, activeTab === 'employees' && styles.tabTextActive]}>
            कर्मचारी
          </Text>
        </TouchableOpacity>
      </View>

      <ScrollView
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
        style={styles.content}
      >
        {activeTab === 'requests' && (
          <View>
            <Text style={styles.sectionTitle}>Early Salary अनुरोध ({salaryRequests.length})</Text>
            {salaryRequests.length === 0 ? (
              <View style={styles.emptyState}>
                <MaterialCommunityIcons name="inbox-outline" size={48} color="#94a3b8" />
                <Text style={styles.emptyText}>कोई अनुरोध नहीं</Text>
              </View>
            ) : (
              salaryRequests.map((request) => (
                <TouchableOpacity
                  key={request.id}
                  style={styles.requestCard}
                  onPress={() => { setSelectedRequest(request); setShowModal(true); }}
                >
                  <View style={styles.requestHeader}>
                    <View>
                      <Text style={styles.requestAmount}>₹{request.amount?.toLocaleString('en-IN')}</Text>
                      <Text style={styles.requestDate}>
                        {new Date(request.request_date).toLocaleDateString('hi-IN')}
                      </Text>
                    </View>
                    <View style={[styles.statusBadge, { backgroundColor: getStatusColor(request.status).bg }]}>
                      <Text style={[styles.statusText, { color: getStatusColor(request.status).text }]}>
                        {getStatusText(request.status)}
                      </Text>
                    </View>
                  </View>
                  <View style={styles.requestDetails}>
                    <View style={styles.requestDetailItem}>
                      <Text style={styles.detailLabel}>शुल्क</Text>
                      <Text style={styles.detailValue}>₹{request.fee}</Text>
                    </View>
                    <View style={styles.requestDetailItem}>
                      <Text style={styles.detailLabel}>नेट राशि</Text>
                      <Text style={styles.detailValue}>₹{request.net_amount?.toLocaleString('en-IN')}</Text>
                    </View>
                  </View>
                </TouchableOpacity>
              ))
            )}
          </View>
        )}

        {activeTab === 'employees' && (
          <View>
            <Text style={styles.sectionTitle}>कर्मचारी सूची</Text>
            {employees.map((employee) => (
              <View key={employee.employee_id} style={styles.employeeCard}>
                <View style={styles.employeeAvatar}>
                  <Text style={styles.avatarText}>{employee.name?.[0] || 'E'}</Text>
                </View>
                <View style={styles.employeeInfo}>
                  <Text style={styles.employeeName}>{employee.name}</Text>
                  <Text style={styles.employeeEmail}>{employee.email}</Text>
                  <View style={styles.employeeMeta}>
                    <Text style={styles.employeeSalary}>सैलरी: ₹{employee.monthly_salary?.toLocaleString('en-IN')}</Text>
                    <Text style={styles.employeeJoined}>जॉइनिंग: {employee.joining_date}</Text>
                  </View>
                </View>
              </View>
            ))}
          </View>
        )}
      </ScrollView>

      {/* Request Detail Modal */}
      <Modal visible={showModal} animationType="slide" transparent>
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>अनुरोध विवरण</Text>
              <TouchableOpacity onPress={() => setShowModal(false)}>
                <Ionicons name="close" size={24} color="#0f172a" />
              </TouchableOpacity>
            </View>
            {selectedRequest && (
              <View style={styles.modalBody}>
                <View style={styles.modalAmountBox}>
                  <Text style={styles.modalAmountLabel}>अनुरोधित राशि</Text>
                  <Text style={styles.modalAmount}>₹{selectedRequest.amount?.toLocaleString('en-IN')}</Text>
                </View>
                
                <View style={styles.modalDetailRow}>
                  <Text style={styles.modalDetailLabel}>प्लेटफ़ॉर्म शुल्क</Text>
                  <Text style={styles.modalDetailValue}>₹{selectedRequest.fee}</Text>
                </View>
                <View style={styles.modalDetailRow}>
                  <Text style={styles.modalDetailLabel}>नेट राशि</Text>
                  <Text style={styles.modalDetailValue}>₹{selectedRequest.net_amount?.toLocaleString('en-IN')}</Text>
                </View>
                <View style={styles.modalDetailRow}>
                  <Text style={styles.modalDetailLabel}>स्थिति</Text>
                  <View style={[styles.statusBadge, { backgroundColor: getStatusColor(selectedRequest.status).bg }]}>
                    <Text style={[styles.statusText, { color: getStatusColor(selectedRequest.status).text }]}>
                      {getStatusText(selectedRequest.status)}
                    </Text>
                  </View>
                </View>

                {selectedRequest.status === 'approved' && (
                  <TouchableOpacity
                    style={styles.approveButton}
                    onPress={() => handleApproveRequest(selectedRequest.id)}
                  >
                    <MaterialCommunityIcons name="bank-transfer" size={20} color="#fff" />
                    <Text style={styles.approveButtonText}>राशि स्थानांतरित करें</Text>
                  </TouchableOpacity>
                )}
              </View>
            )}
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#fafafa' },
  loadingContainer: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 20, paddingVertical: 16, backgroundColor: '#fff', borderBottomWidth: 1, borderBottomColor: '#f1f5f9' },
  backButton: { padding: 4 },
  headerTitle: { fontSize: 18, fontWeight: '700', color: '#0f172a' },
  statsContainer: { flexDirection: 'row', padding: 16, gap: 10 },
  statCard: { flex: 1, borderRadius: 16, padding: 16, alignItems: 'center' },
  statNumber: { fontSize: 24, fontWeight: '700', color: '#0f172a', marginTop: 8 },
  statLabel: { fontSize: 12, color: '#64748b', marginTop: 4 },
  tabs: { flexDirection: 'row', backgroundColor: '#fff', paddingHorizontal: 20, borderBottomWidth: 1, borderBottomColor: '#f1f5f9' },
  tab: { flex: 1, paddingVertical: 14, alignItems: 'center' },
  tabActive: { borderBottomWidth: 2, borderBottomColor: '#1a1a1a' },
  tabText: { fontSize: 14, fontWeight: '500', color: '#64748b' },
  tabTextActive: { color: '#0f172a', fontWeight: '700' },
  content: { flex: 1, padding: 16 },
  sectionTitle: { fontSize: 16, fontWeight: '700', color: '#0f172a', marginBottom: 16 },
  emptyState: { alignItems: 'center', paddingVertical: 40 },
  emptyText: { fontSize: 15, color: '#64748b', marginTop: 12 },
  requestCard: { backgroundColor: '#fff', borderRadius: 16, padding: 16, marginBottom: 12, borderWidth: 1, borderColor: '#e5e7eb' },
  requestHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' },
  requestAmount: { fontSize: 22, fontWeight: '700', color: '#0f172a' },
  requestDate: { fontSize: 13, color: '#64748b', marginTop: 4 },
  statusBadge: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 20 },
  statusText: { fontSize: 12, fontWeight: '600' },
  requestDetails: { flexDirection: 'row', marginTop: 16, paddingTop: 16, borderTopWidth: 1, borderTopColor: '#f1f5f9' },
  requestDetailItem: { flex: 1 },
  detailLabel: { fontSize: 12, color: '#64748b' },
  detailValue: { fontSize: 15, fontWeight: '600', color: '#0f172a', marginTop: 4 },
  employeeCard: { flexDirection: 'row', backgroundColor: '#fff', borderRadius: 16, padding: 16, marginBottom: 12, borderWidth: 1, borderColor: '#e5e7eb' },
  employeeAvatar: { width: 56, height: 56, borderRadius: 28, backgroundColor: '#1a1a1a', justifyContent: 'center', alignItems: 'center', marginRight: 16 },
  avatarText: { fontSize: 22, fontWeight: '700', color: '#fff' },
  employeeInfo: { flex: 1 },
  employeeName: { fontSize: 17, fontWeight: '700', color: '#0f172a' },
  employeeEmail: { fontSize: 14, color: '#64748b', marginTop: 2 },
  employeeMeta: { flexDirection: 'row', marginTop: 8, gap: 16 },
  employeeSalary: { fontSize: 13, color: '#16a34a', fontWeight: '500' },
  employeeJoined: { fontSize: 13, color: '#64748b' },
  modalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end' },
  modalContent: { backgroundColor: '#fff', borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 24 },
  modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20 },
  modalTitle: { fontSize: 20, fontWeight: '700', color: '#0f172a' },
  modalBody: { paddingBottom: 20 },
  modalAmountBox: { backgroundColor: '#f8fafc', borderRadius: 16, padding: 20, alignItems: 'center', marginBottom: 20 },
  modalAmountLabel: { fontSize: 14, color: '#64748b' },
  modalAmount: { fontSize: 36, fontWeight: '700', color: '#0f172a', marginTop: 4 },
  modalDetailRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: '#f1f5f9' },
  modalDetailLabel: { fontSize: 14, color: '#64748b' },
  modalDetailValue: { fontSize: 16, fontWeight: '600', color: '#0f172a' },
  approveButton: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', backgroundColor: '#16a34a', paddingVertical: 16, borderRadius: 12, marginTop: 24, gap: 8 },
  approveButtonText: { color: '#fff', fontSize: 16, fontWeight: '700' },
});
