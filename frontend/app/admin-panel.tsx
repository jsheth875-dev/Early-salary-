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
import axios from 'axios';

const BACKEND_URL = process.env.EXPO_PUBLIC_BACKEND_URL;

interface Analytics {
  users: { total: number; employees: number; employers: number; admins: number };
  early_salary: { total_requests: number };
}

export default function AdminPanel() {
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [activeTab, setActiveTab] = useState('overview');
  const [analytics, setAnalytics] = useState<Analytics | null>(null);
  const [users, setUsers] = useState<any[]>([]);
  const [salaryRequests, setSalaryRequests] = useState<any[]>([]);
  const [vouchers, setVouchers] = useState<any[]>([]);
  const [selectedUser, setSelectedUser] = useState<any>(null);
  const [showUserModal, setShowUserModal] = useState(false);

  useEffect(() => {
    loadData();
  }, []);

  const loadData = async () => {
    try {
      await Promise.all([
        fetchAnalytics(),
        fetchUsers(),
        fetchSalaryRequests(),
        fetchVouchers(),
      ]);
    } catch (error) {
      console.error('Error:', error);
    } finally {
      setLoading(false);
    }
  };

  const fetchAnalytics = async () => {
    try {
      const response = await axios.get(`${BACKEND_URL}/api/admin/analytics`);
      setAnalytics(response.data.analytics);
    } catch (error) {
      console.error('Error fetching analytics:', error);
    }
  };

  const fetchUsers = async () => {
    try {
      const response = await axios.get(`${BACKEND_URL}/api/admin/users`);
      setUsers(response.data.users || []);
    } catch (error) {
      console.error('Error fetching users:', error);
    }
  };

  const fetchSalaryRequests = async () => {
    try {
      const response = await axios.get(`${BACKEND_URL}/api/early-salary/history/emp_001`);
      setSalaryRequests(response.data.history || []);
    } catch (error) {
      console.error('Error fetching salary requests:', error);
    }
  };

  const fetchVouchers = async () => {
    try {
      const response = await axios.get(`${BACKEND_URL}/api/vouchers/emp_001`);
      setVouchers(response.data.vouchers || []);
    } catch (error) {
      console.error('Error fetching vouchers:', error);
    }
  };

  const updateUserRole = async (userId: string, role: string) => {
    try {
      await axios.put(`${BACKEND_URL}/api/admin/users/${userId}/role?role=${role}`);
      fetchUsers();
      fetchAnalytics();
      setShowUserModal(false);
      Alert.alert('सफल', `यूज़र रोल ${role} में बदल दिया गया`);
    } catch (error) {
      Alert.alert('त्रुटि', 'रोल बदलने में विफल');
    }
  };

  const deleteUser = async (userId: string) => {
    Alert.alert('यूज़र हटाएं', 'क्या आप वाकई इस यूज़र को हटाना चाहते हैं?', [
      { text: 'रद्द करें', style: 'cancel' },
      { text: 'हटाएं', style: 'destructive', onPress: async () => {
        try {
          await axios.delete(`${BACKEND_URL}/api/admin/users/${userId}`);
          fetchUsers();
          fetchAnalytics();
          Alert.alert('सफल', 'यूज़र हटा दिया गया');
        } catch (error) {
          Alert.alert('त्रुटि', 'यूज़र हटाने में विफल');
        }
      }}
    ]);
  };

  const onRefresh = async () => {
    setRefreshing(true);
    await loadData();
    setRefreshing(false);
  };

  const getRoleBadgeStyle = (role: string) => {
    switch (role) {
      case 'admin': return { bg: '#fee2e2', text: '#dc2626' };
      case 'employer': return { bg: '#dbeafe', text: '#2563eb' };
      default: return { bg: '#dcfce7', text: '#16a34a' };
    }
  };

  const getRoleText = (role: string) => {
    switch (role) {
      case 'admin': return 'एडमिन';
      case 'employer': return 'नियोक्ता';
      default: return 'कर्मचारी';
    }
  };

  const getStatusColor = (status: string) => {
    switch (status) {
      case 'approved':
      case 'disbursed':
        return { bg: '#dcfce7', text: '#16a34a' };
      case 'pending':
        return { bg: '#fef3c7', text: '#d97706' };
      default:
        return { bg: '#f1f5f9', text: '#64748b' };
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
        <Text style={styles.headerTitle}>Admin Panel</Text>
        <TouchableOpacity onPress={onRefresh}>
          <Ionicons name="refresh" size={24} color="#0f172a" />
        </TouchableOpacity>
      </View>

      {/* Tabs */}
      <View style={styles.tabs}>
        {['overview', 'users', 'salary', 'vouchers'].map((tab) => (
          <TouchableOpacity
            key={tab}
            style={[styles.tab, activeTab === tab && styles.tabActive]}
            onPress={() => setActiveTab(tab)}
          >
            <Text style={[styles.tabText, activeTab === tab && styles.tabTextActive]}>
              {tab === 'overview' ? 'सारांश' : 
               tab === 'users' ? 'यूज़र्स' : 
               tab === 'salary' ? 'सैलरी' : 'वाउचर'}
            </Text>
          </TouchableOpacity>
        ))}
      </View>

      <ScrollView
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
      >
        {activeTab === 'overview' && (
          <View style={styles.content}>
            {/* Stats Grid */}
            <View style={styles.statsGrid}>
              <View style={[styles.statCard, { backgroundColor: '#dbeafe' }]}>
                <MaterialCommunityIcons name="account-group" size={32} color="#2563eb" />
                <Text style={styles.statNumber}>{analytics?.users.total || 0}</Text>
                <Text style={styles.statLabel}>कुल यूज़र्स</Text>
              </View>
              <View style={[styles.statCard, { backgroundColor: '#dcfce7' }]}>
                <MaterialCommunityIcons name="cash-fast" size={32} color="#16a34a" />
                <Text style={styles.statNumber}>{analytics?.early_salary.total_requests || 0}</Text>
                <Text style={styles.statLabel}>सैलरी अनुरोध</Text>
              </View>
              <View style={[styles.statCard, { backgroundColor: '#fef3c7' }]}>
                <MaterialCommunityIcons name="ticket-percent" size={32} color="#d97706" />
                <Text style={styles.statNumber}>{vouchers.length}</Text>
                <Text style={styles.statLabel}>वाउचर</Text>
              </View>
              <View style={[styles.statCard, { backgroundColor: '#f3e8ff' }]}>
                <MaterialCommunityIcons name="account-tie" size={32} color="#9333ea" />
                <Text style={styles.statNumber}>{analytics?.users.employers || 0}</Text>
                <Text style={styles.statLabel}>नियोक्ता</Text>
              </View>
            </View>

            {/* User Breakdown */}
            <View style={styles.section}>
              <Text style={styles.sectionTitle}>यूज़र विवरण</Text>
              <View style={styles.breakdownCard}>
                <View style={styles.breakdownRow}>
                  <View style={styles.breakdownItem}>
                    <View style={[styles.dot, { backgroundColor: '#16a34a' }]} />
                    <Text style={styles.breakdownLabel}>कर्मचारी</Text>
                  </View>
                  <Text style={styles.breakdownValue}>{analytics?.users.employees || 0}</Text>
                </View>
                <View style={styles.breakdownRow}>
                  <View style={styles.breakdownItem}>
                    <View style={[styles.dot, { backgroundColor: '#2563eb' }]} />
                    <Text style={styles.breakdownLabel}>नियोक्ता</Text>
                  </View>
                  <Text style={styles.breakdownValue}>{analytics?.users.employers || 0}</Text>
                </View>
                <View style={[styles.breakdownRow, { borderBottomWidth: 0 }]}>
                  <View style={styles.breakdownItem}>
                    <View style={[styles.dot, { backgroundColor: '#dc2626' }]} />
                    <Text style={styles.breakdownLabel}>एडमिन</Text>
                  </View>
                  <Text style={styles.breakdownValue}>{analytics?.users.admins || 0}</Text>
                </View>
              </View>
            </View>

            {/* Recent Activity */}
            <View style={styles.section}>
              <Text style={styles.sectionTitle}>हाल की गतिविधि</Text>
              {salaryRequests.slice(0, 3).map((request, index) => (
                <View key={index} style={styles.activityCard}>
                  <View style={styles.activityIcon}>
                    <MaterialCommunityIcons name="cash" size={20} color="#16a34a" />
                  </View>
                  <View style={styles.activityInfo}>
                    <Text style={styles.activityTitle}>Early Salary अनुरोध</Text>
                    <Text style={styles.activityAmount}>₹{request.amount?.toLocaleString('en-IN')}</Text>
                  </View>
                  <View style={[styles.statusBadge, { backgroundColor: getStatusColor(request.status).bg }]}>
                    <Text style={[styles.statusText, { color: getStatusColor(request.status).text }]}>
                      {request.status}
                    </Text>
                  </View>
                </View>
              ))}
            </View>
          </View>
        )}

        {activeTab === 'users' && (
          <View style={styles.content}>
            <Text style={styles.sectionTitle}>सभी यूज़र्स ({users.length})</Text>
            {users.map((user) => (
              <TouchableOpacity
                key={user.id}
                style={styles.userCard}
                onPress={() => { setSelectedUser(user); setShowUserModal(true); }}
              >
                <View style={styles.userAvatar}>
                  <Text style={styles.userInitial}>{user.name?.[0] || 'U'}</Text>
                </View>
                <View style={styles.userInfo}>
                  <Text style={styles.userName}>{user.name}</Text>
                  <Text style={styles.userEmail}>{user.email}</Text>
                  <Text style={styles.userPhone}>{user.mobile}</Text>
                </View>
                <View style={[styles.roleBadge, { backgroundColor: getRoleBadgeStyle(user.role).bg }]}>
                  <Text style={[styles.roleText, { color: getRoleBadgeStyle(user.role).text }]}>
                    {getRoleText(user.role)}
                  </Text>
                </View>
              </TouchableOpacity>
            ))}
          </View>
        )}

        {activeTab === 'salary' && (
          <View style={styles.content}>
            <Text style={styles.sectionTitle}>Early Salary अनुरोध ({salaryRequests.length})</Text>
            {salaryRequests.length === 0 ? (
              <View style={styles.emptyState}>
                <MaterialCommunityIcons name="cash-remove" size={48} color="#94a3b8" />
                <Text style={styles.emptyText}>कोई अनुरोध नहीं</Text>
              </View>
            ) : (
              salaryRequests.map((request, index) => (
                <View key={index} style={styles.salaryCard}>
                  <View style={styles.salaryHeader}>
                    <View>
                      <Text style={styles.salaryAmount}>₹{request.amount?.toLocaleString('en-IN')}</Text>
                      <Text style={styles.salaryDate}>
                        {new Date(request.request_date).toLocaleDateString('hi-IN')}
                      </Text>
                    </View>
                    <View style={[styles.statusBadge, { backgroundColor: getStatusColor(request.status).bg }]}>
                      <Text style={[styles.statusText, { color: getStatusColor(request.status).text }]}>
                        {request.status}
                      </Text>
                    </View>
                  </View>
                  <View style={styles.salaryDetails}>
                    <View style={styles.salaryDetailItem}>
                      <Text style={styles.detailLabel}>शुल्क</Text>
                      <Text style={styles.detailValue}>₹{request.fee}</Text>
                    </View>
                    <View style={styles.salaryDetailItem}>
                      <Text style={styles.detailLabel}>नेट राशि</Text>
                      <Text style={styles.detailValue}>₹{request.net_amount?.toLocaleString('en-IN')}</Text>
                    </View>
                    <View style={styles.salaryDetailItem}>
                      <Text style={styles.detailLabel}>Employee</Text>
                      <Text style={styles.detailValue}>{request.employee_id}</Text>
                    </View>
                  </View>
                </View>
              ))
            )}
          </View>
        )}

        {activeTab === 'vouchers' && (
          <View style={styles.content}>
            <Text style={styles.sectionTitle}>वाउचर ({vouchers.length})</Text>
            {vouchers.map((voucher, index) => (
              <View key={index} style={styles.voucherCard}>
                <View style={[styles.voucherIcon, { backgroundColor: voucher.color || '#3b82f6' }]}>
                  <MaterialCommunityIcons name={voucher.icon || 'ticket'} size={24} color="#fff" />
                </View>
                <View style={styles.voucherInfo}>
                  <Text style={styles.voucherName}>{voucher.name}</Text>
                  <Text style={styles.voucherCategory}>{voucher.category}</Text>
                  <View style={styles.voucherMeta}>
                    <Text style={styles.voucherBalance}>शेष: ₹{voucher.balance?.toLocaleString('en-IN')}</Text>
                    <Text style={styles.voucherTotal}>/ ₹{voucher.total?.toLocaleString('en-IN')}</Text>
                  </View>
                </View>
                <View style={styles.voucherExpiry}>
                  <Text style={styles.expiryLabel}>समाप्ति</Text>
                  <Text style={styles.expiryDate}>{voucher.expiry}</Text>
                </View>
              </View>
            ))}
          </View>
        )}
      </ScrollView>

      {/* User Management Modal */}
      <Modal visible={showUserModal} animationType="slide" transparent>
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>यूज़र प्रबंधन</Text>
              <TouchableOpacity onPress={() => setShowUserModal(false)}>
                <Ionicons name="close" size={24} color="#0f172a" />
              </TouchableOpacity>
            </View>
            {selectedUser && (
              <View style={styles.modalBody}>
                <View style={styles.modalUserInfo}>
                  <View style={styles.modalAvatar}>
                    <Text style={styles.modalAvatarText}>{selectedUser.name?.[0] || 'U'}</Text>
                  </View>
                  <Text style={styles.modalUserName}>{selectedUser.name}</Text>
                  <Text style={styles.modalUserEmail}>{selectedUser.email}</Text>
                </View>
                
                <Text style={styles.modalLabel}>रोल बदलें</Text>
                <View style={styles.roleButtons}>
                  {['employee', 'employer', 'admin'].map((role) => (
                    <TouchableOpacity
                      key={role}
                      style={[styles.roleButton, selectedUser.role === role && styles.roleButtonActive]}
                      onPress={() => updateUserRole(selectedUser.id, role)}
                    >
                      <Text style={[styles.roleButtonText, selectedUser.role === role && styles.roleButtonTextActive]}>
                        {getRoleText(role)}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>
                
                <TouchableOpacity 
                  style={styles.deleteButton} 
                  onPress={() => { setShowUserModal(false); deleteUser(selectedUser.id); }}
                >
                  <Ionicons name="trash" size={20} color="#fff" />
                  <Text style={styles.deleteButtonText}>यूज़र हटाएं</Text>
                </TouchableOpacity>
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
  tabs: { flexDirection: 'row', backgroundColor: '#fff', paddingHorizontal: 8, borderBottomWidth: 1, borderBottomColor: '#f1f5f9' },
  tab: { flex: 1, paddingVertical: 12, alignItems: 'center' },
  tabActive: { borderBottomWidth: 2, borderBottomColor: '#1a1a1a' },
  tabText: { fontSize: 13, fontWeight: '500', color: '#64748b' },
  tabTextActive: { color: '#0f172a', fontWeight: '700' },
  content: { padding: 16 },
  statsGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  statCard: { width: '48%', borderRadius: 16, padding: 16, alignItems: 'center' },
  statNumber: { fontSize: 28, fontWeight: '700', color: '#0f172a', marginTop: 8 },
  statLabel: { fontSize: 12, color: '#64748b', marginTop: 4 },
  section: { marginTop: 20 },
  sectionTitle: { fontSize: 16, fontWeight: '700', color: '#0f172a', marginBottom: 12 },
  breakdownCard: { backgroundColor: '#fff', borderRadius: 16, padding: 16, borderWidth: 1, borderColor: '#e5e7eb' },
  breakdownRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: '#f1f5f9' },
  breakdownItem: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  dot: { width: 10, height: 10, borderRadius: 5 },
  breakdownLabel: { fontSize: 14, color: '#64748b' },
  breakdownValue: { fontSize: 18, fontWeight: '700', color: '#0f172a' },
  activityCard: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#fff', padding: 14, borderRadius: 12, marginBottom: 8, borderWidth: 1, borderColor: '#e5e7eb' },
  activityIcon: { width: 40, height: 40, borderRadius: 20, backgroundColor: '#dcfce7', justifyContent: 'center', alignItems: 'center', marginRight: 12 },
  activityInfo: { flex: 1 },
  activityTitle: { fontSize: 14, fontWeight: '600', color: '#0f172a' },
  activityAmount: { fontSize: 13, color: '#16a34a', marginTop: 2 },
  statusBadge: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 12 },
  statusText: { fontSize: 11, fontWeight: '600' },
  userCard: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#fff', padding: 14, borderRadius: 12, marginBottom: 8, borderWidth: 1, borderColor: '#e5e7eb' },
  userAvatar: { width: 44, height: 44, borderRadius: 22, backgroundColor: '#1a1a1a', justifyContent: 'center', alignItems: 'center', marginRight: 12 },
  userInitial: { fontSize: 18, fontWeight: '700', color: '#fff' },
  userInfo: { flex: 1 },
  userName: { fontSize: 15, fontWeight: '600', color: '#0f172a' },
  userEmail: { fontSize: 13, color: '#64748b', marginTop: 2 },
  userPhone: { fontSize: 12, color: '#94a3b8' },
  roleBadge: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 12 },
  roleText: { fontSize: 11, fontWeight: '600' },
  emptyState: { alignItems: 'center', paddingVertical: 40 },
  emptyText: { fontSize: 15, color: '#64748b', marginTop: 12 },
  salaryCard: { backgroundColor: '#fff', borderRadius: 16, padding: 16, marginBottom: 12, borderWidth: 1, borderColor: '#e5e7eb' },
  salaryHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' },
  salaryAmount: { fontSize: 22, fontWeight: '700', color: '#0f172a' },
  salaryDate: { fontSize: 13, color: '#64748b', marginTop: 4 },
  salaryDetails: { flexDirection: 'row', marginTop: 16, paddingTop: 16, borderTopWidth: 1, borderTopColor: '#f1f5f9' },
  salaryDetailItem: { flex: 1 },
  detailLabel: { fontSize: 12, color: '#64748b' },
  detailValue: { fontSize: 14, fontWeight: '600', color: '#0f172a', marginTop: 4 },
  voucherCard: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#fff', padding: 14, borderRadius: 12, marginBottom: 10, borderWidth: 1, borderColor: '#e5e7eb' },
  voucherIcon: { width: 48, height: 48, borderRadius: 12, justifyContent: 'center', alignItems: 'center', marginRight: 12 },
  voucherInfo: { flex: 1 },
  voucherName: { fontSize: 15, fontWeight: '600', color: '#0f172a' },
  voucherCategory: { fontSize: 12, color: '#64748b', marginTop: 2 },
  voucherMeta: { flexDirection: 'row', marginTop: 4 },
  voucherBalance: { fontSize: 13, fontWeight: '600', color: '#16a34a' },
  voucherTotal: { fontSize: 13, color: '#94a3b8' },
  voucherExpiry: { alignItems: 'flex-end' },
  expiryLabel: { fontSize: 11, color: '#94a3b8' },
  expiryDate: { fontSize: 13, fontWeight: '500', color: '#0f172a' },
  modalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end' },
  modalContent: { backgroundColor: '#fff', borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 24 },
  modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20 },
  modalTitle: { fontSize: 20, fontWeight: '700', color: '#0f172a' },
  modalBody: { paddingBottom: 20 },
  modalUserInfo: { alignItems: 'center', marginBottom: 24 },
  modalAvatar: { width: 72, height: 72, borderRadius: 36, backgroundColor: '#1a1a1a', justifyContent: 'center', alignItems: 'center', marginBottom: 12 },
  modalAvatarText: { fontSize: 28, fontWeight: '700', color: '#fff' },
  modalUserName: { fontSize: 20, fontWeight: '700', color: '#0f172a' },
  modalUserEmail: { fontSize: 14, color: '#64748b', marginTop: 4 },
  modalLabel: { fontSize: 14, fontWeight: '600', color: '#0f172a', marginBottom: 12 },
  roleButtons: { flexDirection: 'row', gap: 10 },
  roleButton: { flex: 1, paddingVertical: 12, borderRadius: 8, backgroundColor: '#f1f5f9', alignItems: 'center' },
  roleButtonActive: { backgroundColor: '#1a1a1a' },
  roleButtonText: { fontSize: 14, fontWeight: '600', color: '#64748b' },
  roleButtonTextActive: { color: '#fff' },
  deleteButton: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', backgroundColor: '#ef4444', paddingVertical: 14, borderRadius: 12, marginTop: 24, gap: 8 },
  deleteButtonText: { color: '#fff', fontSize: 16, fontWeight: '600' },
});
