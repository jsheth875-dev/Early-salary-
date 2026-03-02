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

interface Analytics {
  users: { total: number; employees: number; employers: number; admins: number };
  jobs: { total: number; active: number; inactive: number };
  applications: { total: number; pending: number; hired: number };
  early_salary: { total_requests: number };
  recent_users: any[];
}

export default function AdminPanel() {
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [analytics, setAnalytics] = useState<Analytics | null>(null);
  const [users, setUsers] = useState<any[]>([]);
  const [jobs, setJobs] = useState<any[]>([]);
  const [activeTab, setActiveTab] = useState('overview');
  const [showUserModal, setShowUserModal] = useState(false);
  const [selectedUser, setSelectedUser] = useState<any>(null);

  useEffect(() => {
    loadData();
  }, []);

  const loadData = async () => {
    try {
      await Promise.all([
        fetchAnalytics(),
        fetchUsers(),
        fetchJobs(),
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

  const fetchJobs = async () => {
    try {
      const response = await axios.get(`${BACKEND_URL}/api/admin/jobs`);
      setJobs(response.data.jobs || []);
    } catch (error) {
      console.error('Error fetching jobs:', error);
    }
  };

  const updateUserRole = async (userId: string, role: string) => {
    try {
      await axios.put(`${BACKEND_URL}/api/admin/users/${userId}/role?role=${role}`);
      fetchUsers();
      setShowUserModal(false);
      Alert.alert('Success', `User role updated to ${role}`);
    } catch (error) {
      Alert.alert('Error', 'Failed to update role');
    }
  };

  const deleteUser = async (userId: string) => {
    Alert.alert('Delete User', 'Are you sure?', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: async () => {
        try {
          await axios.delete(`${BACKEND_URL}/api/admin/users/${userId}`);
          fetchUsers();
          fetchAnalytics();
          Alert.alert('Success', 'User deleted');
        } catch (error) {
          Alert.alert('Error', 'Failed to delete user');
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
      case 'admin': return { backgroundColor: '#fee2e2', color: '#dc2626' };
      case 'employer': return { backgroundColor: '#dbeafe', color: '#2563eb' };
      default: return { backgroundColor: '#dcfce7', color: '#16a34a' };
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
        {['overview', 'users', 'jobs'].map((tab) => (
          <TouchableOpacity
            key={tab}
            style={[styles.tab, activeTab === tab && styles.tabActive]}
            onPress={() => setActiveTab(tab)}
          >
            <Text style={[styles.tabText, activeTab === tab && styles.tabTextActive]}>
              {tab.charAt(0).toUpperCase() + tab.slice(1)}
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
                <Text style={styles.statLabel}>Total Users</Text>
              </View>
              <View style={[styles.statCard, { backgroundColor: '#dcfce7' }]}>
                <MaterialCommunityIcons name="briefcase" size={32} color="#16a34a" />
                <Text style={styles.statNumber}>{analytics?.jobs.active || 0}</Text>
                <Text style={styles.statLabel}>Active Jobs</Text>
              </View>
              <View style={[styles.statCard, { backgroundColor: '#fef3c7' }]}>
                <MaterialCommunityIcons name="file-document" size={32} color="#d97706" />
                <Text style={styles.statNumber}>{analytics?.applications.total || 0}</Text>
                <Text style={styles.statLabel}>Applications</Text>
              </View>
              <View style={[styles.statCard, { backgroundColor: '#f3e8ff' }]}>
                <MaterialCommunityIcons name="cash" size={32} color="#9333ea" />
                <Text style={styles.statNumber}>{analytics?.early_salary.total_requests || 0}</Text>
                <Text style={styles.statLabel}>Salary Requests</Text>
              </View>
            </View>

            {/* User Breakdown */}
            <View style={styles.section}>
              <Text style={styles.sectionTitle}>User Breakdown</Text>
              <View style={styles.breakdownCard}>
                <View style={styles.breakdownRow}>
                  <View style={styles.breakdownItem}>
                    <View style={[styles.dot, { backgroundColor: '#16a34a' }]} />
                    <Text style={styles.breakdownLabel}>Employees</Text>
                  </View>
                  <Text style={styles.breakdownValue}>{analytics?.users.employees || 0}</Text>
                </View>
                <View style={styles.breakdownRow}>
                  <View style={styles.breakdownItem}>
                    <View style={[styles.dot, { backgroundColor: '#2563eb' }]} />
                    <Text style={styles.breakdownLabel}>Employers</Text>
                  </View>
                  <Text style={styles.breakdownValue}>{analytics?.users.employers || 0}</Text>
                </View>
                <View style={styles.breakdownRow}>
                  <View style={styles.breakdownItem}>
                    <View style={[styles.dot, { backgroundColor: '#dc2626' }]} />
                    <Text style={styles.breakdownLabel}>Admins</Text>
                  </View>
                  <Text style={styles.breakdownValue}>{analytics?.users.admins || 0}</Text>
                </View>
              </View>
            </View>

            {/* Recent Users */}
            <View style={styles.section}>
              <Text style={styles.sectionTitle}>Recent Users</Text>
              {(analytics?.recent_users || []).map((user, index) => (
                <View key={index} style={styles.userRow}>
                  <View style={styles.userAvatar}>
                    <Text style={styles.userInitial}>{user.name?.[0] || 'U'}</Text>
                  </View>
                  <View style={styles.userInfo}>
                    <Text style={styles.userName}>{user.name}</Text>
                    <Text style={styles.userEmail}>{user.email}</Text>
                  </View>
                  <View style={[styles.roleBadge, { backgroundColor: getRoleBadgeStyle(user.role).backgroundColor }]}>
                    <Text style={[styles.roleText, { color: getRoleBadgeStyle(user.role).color }]}>{user.role}</Text>
                  </View>
                </View>
              ))}
            </View>
          </View>
        )}

        {activeTab === 'users' && (
          <View style={styles.content}>
            <Text style={styles.sectionTitle}>All Users ({users.length})</Text>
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
                <View style={[styles.roleBadge, { backgroundColor: getRoleBadgeStyle(user.role).backgroundColor }]}>
                  <Text style={[styles.roleText, { color: getRoleBadgeStyle(user.role).color }]}>{user.role}</Text>
                </View>
              </TouchableOpacity>
            ))}
          </View>
        )}

        {activeTab === 'jobs' && (
          <View style={styles.content}>
            <Text style={styles.sectionTitle}>All Jobs ({jobs.length})</Text>
            {jobs.map((job) => (
              <View key={job.id} style={styles.jobCard}>
                <View style={styles.jobHeader}>
                  <View style={styles.jobInfo}>
                    <Text style={styles.jobTitle}>{job.title}</Text>
                    <Text style={styles.jobCompany}>{job.company}</Text>
                    <Text style={styles.jobLocation}>{job.location}</Text>
                  </View>
                  <View style={[styles.statusBadge, job.status === 'active' ? styles.statusActive : styles.statusInactive]}>
                    <Text style={styles.statusText}>{job.status}</Text>
                  </View>
                </View>
                <View style={styles.jobStats}>
                  <Text style={styles.jobStatText}>{job.applicants_count || 0} applicants</Text>
                  <Text style={styles.jobStatText}>{job.salary_range}</Text>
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
              <Text style={styles.modalTitle}>Manage User</Text>
              <TouchableOpacity onPress={() => setShowUserModal(false)}>
                <Ionicons name="close" size={24} color="#0f172a" />
              </TouchableOpacity>
            </View>
            {selectedUser && (
              <View style={styles.modalBody}>
                <Text style={styles.modalUserName}>{selectedUser.name}</Text>
                <Text style={styles.modalUserEmail}>{selectedUser.email}</Text>
                
                <Text style={styles.modalLabel}>Change Role</Text>
                <View style={styles.roleButtons}>
                  {['employee', 'employer', 'admin'].map((role) => (
                    <TouchableOpacity
                      key={role}
                      style={[styles.roleButton, selectedUser.role === role && styles.roleButtonActive]}
                      onPress={() => updateUserRole(selectedUser.id, role)}
                    >
                      <Text style={[styles.roleButtonText, selectedUser.role === role && styles.roleButtonTextActive]}>
                        {role}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>
                
                <TouchableOpacity style={styles.deleteButton} onPress={() => { setShowUserModal(false); deleteUser(selectedUser.id); }}>
                  <Ionicons name="trash" size={20} color="#fff" />
                  <Text style={styles.deleteButtonText}>Delete User</Text>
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
  tabs: { flexDirection: 'row', backgroundColor: '#fff', paddingHorizontal: 20, borderBottomWidth: 1, borderBottomColor: '#f1f5f9' },
  tab: { flex: 1, paddingVertical: 14, alignItems: 'center' },
  tabActive: { borderBottomWidth: 2, borderBottomColor: '#1a1a1a' },
  tabText: { fontSize: 14, fontWeight: '500', color: '#64748b' },
  tabTextActive: { color: '#0f172a', fontWeight: '700' },
  content: { padding: 20 },
  statsGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  statCard: { width: '48%', borderRadius: 16, padding: 20, alignItems: 'center' },
  statNumber: { fontSize: 32, fontWeight: '700', color: '#0f172a', marginTop: 8 },
  statLabel: { fontSize: 13, color: '#64748b', marginTop: 4 },
  section: { marginTop: 24 },
  sectionTitle: { fontSize: 18, fontWeight: '700', color: '#0f172a', marginBottom: 16 },
  breakdownCard: { backgroundColor: '#fff', borderRadius: 16, padding: 16, borderWidth: 1, borderColor: '#e5e7eb' },
  breakdownRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: '#f1f5f9' },
  breakdownItem: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  dot: { width: 10, height: 10, borderRadius: 5 },
  breakdownLabel: { fontSize: 14, color: '#64748b' },
  breakdownValue: { fontSize: 16, fontWeight: '700', color: '#0f172a' },
  userRow: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#fff', padding: 12, borderRadius: 12, marginBottom: 8, borderWidth: 1, borderColor: '#e5e7eb' },
  userCard: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#fff', padding: 16, borderRadius: 12, marginBottom: 8, borderWidth: 1, borderColor: '#e5e7eb' },
  userAvatar: { width: 44, height: 44, borderRadius: 22, backgroundColor: '#1a1a1a', justifyContent: 'center', alignItems: 'center', marginRight: 12 },
  userInitial: { fontSize: 18, fontWeight: '700', color: '#fff' },
  userInfo: { flex: 1 },
  userName: { fontSize: 15, fontWeight: '600', color: '#0f172a' },
  userEmail: { fontSize: 13, color: '#64748b', marginTop: 2 },
  userPhone: { fontSize: 13, color: '#94a3b8' },
  roleBadge: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 12 },
  roleText: { fontSize: 12, fontWeight: '600' },
  jobCard: { backgroundColor: '#fff', borderRadius: 12, padding: 16, marginBottom: 12, borderWidth: 1, borderColor: '#e5e7eb' },
  jobHeader: { flexDirection: 'row', justifyContent: 'space-between' },
  jobInfo: { flex: 1 },
  jobTitle: { fontSize: 16, fontWeight: '700', color: '#0f172a' },
  jobCompany: { fontSize: 14, color: '#64748b', marginTop: 2 },
  jobLocation: { fontSize: 13, color: '#94a3b8', marginTop: 2 },
  statusBadge: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 12 },
  statusActive: { backgroundColor: '#dcfce7' },
  statusInactive: { backgroundColor: '#fee2e2' },
  statusText: { fontSize: 12, fontWeight: '600', color: '#0f172a' },
  jobStats: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 12, paddingTop: 12, borderTopWidth: 1, borderTopColor: '#f1f5f9' },
  jobStatText: { fontSize: 13, color: '#64748b' },
  modalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end' },
  modalContent: { backgroundColor: '#fff', borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 24 },
  modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20 },
  modalTitle: { fontSize: 20, fontWeight: '700', color: '#0f172a' },
  modalBody: { paddingBottom: 20 },
  modalUserName: { fontSize: 22, fontWeight: '700', color: '#0f172a' },
  modalUserEmail: { fontSize: 15, color: '#64748b', marginTop: 4 },
  modalLabel: { fontSize: 14, fontWeight: '600', color: '#0f172a', marginTop: 24, marginBottom: 12 },
  roleButtons: { flexDirection: 'row', gap: 10 },
  roleButton: { flex: 1, paddingVertical: 12, borderRadius: 8, backgroundColor: '#f1f5f9', alignItems: 'center' },
  roleButtonActive: { backgroundColor: '#1a1a1a' },
  roleButtonText: { fontSize: 14, fontWeight: '600', color: '#64748b' },
  roleButtonTextActive: { color: '#fff' },
  deleteButton: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', backgroundColor: '#ef4444', paddingVertical: 14, borderRadius: 12, marginTop: 24, gap: 8 },
  deleteButtonText: { color: '#fff', fontSize: 16, fontWeight: '600' },
});
