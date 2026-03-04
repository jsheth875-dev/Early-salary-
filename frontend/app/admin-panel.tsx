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
  Dimensions,
} from 'react-native';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { router } from 'expo-router';
import AsyncStorage from '@react-native-async-storage/async-storage';
import axios from 'axios';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';

const BACKEND_URL = process.env.EXPO_PUBLIC_BACKEND_URL;
const { width } = Dimensions.get('window');

interface Analytics {
  users: { total: number; employees: number; employers: number; admins: number };
  early_salary: { total_requests: number };
}

interface SalaryRequest {
  id: string;
  employee_id: string;
  amount: number;
  fee: number;
  net_amount: number;
  status: string;
  request_date: string;
}

interface Voucher {
  id: string;
  name: string;
  category: string;
  balance: number;
  total: number;
  expiry: string;
  status: string;
}

export default function AdminPanel() {
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [activeTab, setActiveTab] = useState('overview');
  const [analytics, setAnalytics] = useState<Analytics | null>(null);
  const [users, setUsers] = useState<any[]>([]);
  const [salaryRequests, setSalaryRequests] = useState<SalaryRequest[]>([]);
  const [vouchers, setVouchers] = useState<Voucher[]>([]);
  const [selectedUser, setSelectedUser] = useState<any>(null);
  const [showUserModal, setShowUserModal] = useState(false);
  const [showSalaryModal, setShowSalaryModal] = useState(false);
  const [selectedRequest, setSelectedRequest] = useState<SalaryRequest | null>(null);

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
      const response = await axios.get(`${BACKEND_URL}/api/admin/early-salary`);
      const requests = response.data.requests || [];
      // Map backend field names to frontend interface
      const mapped = requests.map((r: any) => ({
        id: r.id,
        employee_id: r.employee_id,
        amount: r.advance_amount || r.amount || 0,
        fee: r.platform_fee || r.fee || 0,
        net_amount: r.disbursed_amount || r.net_amount || 0,
        status: r.status || 'pending',
        request_date: r.request_date,
      }));
      setSalaryRequests(mapped);
    } catch (error) {
      console.error('Error fetching salary requests:', error);
    }
  };

  const fetchVouchers = async () => {
    try {
      const response = await axios.get(`${BACKEND_URL}/api/admin/vouchers`);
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
      Alert.alert('Success', `User role updated to ${role}`);
    } catch (error) {
      Alert.alert('Error', 'Failed to update role');
    }
  };

  const deleteUser = async (userId: string) => {
    Alert.alert('Delete User', 'Are you sure you want to delete this user?', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: async () => {
        try {
          await axios.delete(`${BACKEND_URL}/api/admin/users/${userId}`);
          fetchUsers();
          fetchAnalytics();
          Alert.alert('Success', 'User deleted successfully');
        } catch (error) {
          Alert.alert('Error', 'Failed to delete user');
        }
      }}
    ]);
  };

  const approveSalaryRequest = async (requestId: string) => {
    try {
      await axios.post(`${BACKEND_URL}/api/early-salary/transfer/${requestId}`);
      fetchSalaryRequests();
      setShowSalaryModal(false);
      Alert.alert('Success', 'Salary request approved and transferred');
    } catch (error) {
      Alert.alert('Error', 'Failed to approve request');
    }
  };

  const generatePDFReport = async (reportType: string) => {
    let htmlContent = '';
    const currentDate = new Date().toLocaleDateString('en-IN');
    
    const headerStyle = `
      <style>
        body { font-family: Arial, sans-serif; padding: 20px; }
        h1 { color: #1a1a1a; border-bottom: 2px solid #1a1a1a; padding-bottom: 10px; }
        h2 { color: #374151; margin-top: 30px; }
        table { width: 100%; border-collapse: collapse; margin-top: 15px; }
        th, td { border: 1px solid #e5e7eb; padding: 12px; text-align: left; }
        th { background-color: #f8fafc; font-weight: bold; }
        .stat-box { display: inline-block; width: 22%; background: #f8fafc; padding: 15px; margin: 5px; border-radius: 8px; text-align: center; }
        .stat-number { font-size: 28px; font-weight: bold; color: #1a1a1a; }
        .stat-label { font-size: 12px; color: #64748b; }
        .status-approved { color: #16a34a; }
        .status-pending { color: #d97706; }
        .status-rejected { color: #dc2626; }
        .footer { margin-top: 40px; padding-top: 20px; border-top: 1px solid #e5e7eb; font-size: 12px; color: #64748b; }
      </style>
    `;

    if (reportType === 'analytics') {
      htmlContent = `
        ${headerStyle}
        <h1>Analytics Summary Report</h1>
        <p>Generated on: ${currentDate}</p>
        
        <h2>Overview Statistics</h2>
        <div>
          <div class="stat-box">
            <div class="stat-number">${analytics?.users.total || 0}</div>
            <div class="stat-label">Total Users</div>
          </div>
          <div class="stat-box">
            <div class="stat-number">${analytics?.users.employees || 0}</div>
            <div class="stat-label">Employees</div>
          </div>
          <div class="stat-box">
            <div class="stat-number">${analytics?.users.employers || 0}</div>
            <div class="stat-label">Employers</div>
          </div>
          <div class="stat-box">
            <div class="stat-number">${analytics?.early_salary.total_requests || 0}</div>
            <div class="stat-label">Salary Requests</div>
          </div>
        </div>

        <h2>User Distribution</h2>
        <table>
          <tr><th>Role</th><th>Count</th><th>Percentage</th></tr>
          <tr><td>Employees</td><td>${analytics?.users.employees || 0}</td><td>${((analytics?.users.employees || 0) / (analytics?.users.total || 1) * 100).toFixed(1)}%</td></tr>
          <tr><td>Employers</td><td>${analytics?.users.employers || 0}</td><td>${((analytics?.users.employers || 0) / (analytics?.users.total || 1) * 100).toFixed(1)}%</td></tr>
          <tr><td>Admins</td><td>${analytics?.users.admins || 0}</td><td>${((analytics?.users.admins || 0) / (analytics?.users.total || 1) * 100).toFixed(1)}%</td></tr>
        </table>

        <div class="footer">Employee Voucher App - Admin Report</div>
      `;
    } else if (reportType === 'salary') {
      const totalAmount = salaryRequests.reduce((sum, r) => sum + (r.amount || 0), 0);
      const totalFees = salaryRequests.reduce((sum, r) => sum + (r.fee || 0), 0);
      
      htmlContent = `
        ${headerStyle}
        <h1>Early Salary Requests Report</h1>
        <p>Generated on: ${currentDate}</p>
        
        <h2>Summary</h2>
        <div>
          <div class="stat-box">
            <div class="stat-number">${salaryRequests.length}</div>
            <div class="stat-label">Total Requests</div>
          </div>
          <div class="stat-box">
            <div class="stat-number">₹${totalAmount.toLocaleString('en-IN')}</div>
            <div class="stat-label">Total Amount</div>
          </div>
          <div class="stat-box">
            <div class="stat-number">₹${totalFees.toLocaleString('en-IN')}</div>
            <div class="stat-label">Total Fees</div>
          </div>
        </div>

        <h2>Request Details</h2>
        <table>
          <tr><th>Date</th><th>Employee ID</th><th>Amount</th><th>Fee</th><th>Net Amount</th><th>Status</th></tr>
          ${salaryRequests.map(r => `
            <tr>
              <td>${new Date(r.request_date).toLocaleDateString('en-IN')}</td>
              <td>${r.employee_id}</td>
              <td>₹${r.amount?.toLocaleString('en-IN')}</td>
              <td>₹${r.fee}</td>
              <td>₹${r.net_amount?.toLocaleString('en-IN')}</td>
              <td class="status-${r.status}">${r.status.toUpperCase()}</td>
            </tr>
          `).join('')}
        </table>

        <div class="footer">Employee Voucher App - Salary Report</div>
      `;
    } else if (reportType === 'vouchers') {
      const totalBalance = vouchers.reduce((sum, v) => sum + (v.balance || 0), 0);
      const totalValue = vouchers.reduce((sum, v) => sum + (v.total || 0), 0);
      
      htmlContent = `
        ${headerStyle}
        <h1>Vouchers Report</h1>
        <p>Generated on: ${currentDate}</p>
        
        <h2>Summary</h2>
        <div>
          <div class="stat-box">
            <div class="stat-number">${vouchers.length}</div>
            <div class="stat-label">Total Vouchers</div>
          </div>
          <div class="stat-box">
            <div class="stat-number">₹${totalBalance.toLocaleString('en-IN')}</div>
            <div class="stat-label">Total Balance</div>
          </div>
          <div class="stat-box">
            <div class="stat-number">₹${totalValue.toLocaleString('en-IN')}</div>
            <div class="stat-label">Total Value</div>
          </div>
        </div>

        <h2>Voucher Details</h2>
        <table>
          <tr><th>Name</th><th>Category</th><th>Balance</th><th>Total</th><th>Expiry</th></tr>
          ${vouchers.map(v => `
            <tr>
              <td>${v.name}</td>
              <td>${v.category}</td>
              <td>₹${v.balance?.toLocaleString('en-IN')}</td>
              <td>₹${v.total?.toLocaleString('en-IN')}</td>
              <td>${v.expiry}</td>
            </tr>
          `).join('')}
        </table>

        <div class="footer">Employee Voucher App - Vouchers Report</div>
      `;
    } else if (reportType === 'users') {
      htmlContent = `
        ${headerStyle}
        <h1>Users Report</h1>
        <p>Generated on: ${currentDate}</p>
        
        <h2>All Users (${users.length})</h2>
        <table>
          <tr><th>Name</th><th>Email</th><th>Mobile</th><th>Role</th></tr>
          ${users.map(u => `
            <tr>
              <td>${u.name || 'Unknown'}</td>
              <td>${u.email || 'N/A'}</td>
              <td>${u.mobile || 'N/A'}</td>
              <td>${(u.role || 'employee').toUpperCase()}</td>
            </tr>
          `).join('')}
        </table>

        <div class="footer">Employee Voucher App - Users Report</div>
      `;
    }

    try {
      const { uri } = await Print.printToFileAsync({ html: htmlContent });
      await Sharing.shareAsync(uri, { UTI: '.pdf', mimeType: 'application/pdf' });
    } catch (error) {
      Alert.alert('Error', 'Failed to generate PDF report');
    }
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

  if (loading) {
    return (
      <View style={styles.loadingContainer}>
        <ActivityIndicator size="large" color="#1a1a1a" />
        <Text style={styles.loadingText}>Loading Admin Panel...</Text>
      </View>
    );
  }

  return (
    <SafeAreaView style={styles.container}>
      {/* Header */}
      <View style={styles.header}>
        <TouchableOpacity onPress={async () => { await AsyncStorage.removeItem('user'); router.replace('/'); }} style={styles.backButton}>
          <Ionicons name="log-out-outline" size={24} color="#dc2626" />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Admin Panel</Text>
        <TouchableOpacity onPress={onRefresh}>
          <Ionicons name="refresh" size={24} color="#0f172a" />
        </TouchableOpacity>
      </View>

      {/* Tabs */}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.tabsContainer}>
        <View style={styles.tabs}>
          {[
            { id: 'overview', label: 'Overview', icon: 'analytics' },
            { id: 'salary', label: 'Early Salary', icon: 'cash' },
            { id: 'vouchers', label: 'Vouchers', icon: 'ticket' },
            { id: 'users', label: 'Users', icon: 'people' },
            { id: 'reports', label: 'Reports', icon: 'document-text' },
          ].map((tab) => (
            <TouchableOpacity
              key={tab.id}
              style={[styles.tab, activeTab === tab.id && styles.tabActive]}
              onPress={() => setActiveTab(tab.id)}
            >
              <Ionicons 
                name={tab.icon as any} 
                size={18} 
                color={activeTab === tab.id ? '#fff' : '#64748b'} 
              />
              <Text style={[styles.tabText, activeTab === tab.id && styles.tabTextActive]}>
                {tab.label}
              </Text>
            </TouchableOpacity>
          ))}
        </View>
      </ScrollView>

      <ScrollView
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
      >
        {/* Overview Tab */}
        {activeTab === 'overview' && (
          <View style={styles.content}>
            <Text style={styles.pageTitle}>Analytics Summary</Text>
            
            {/* Stats Grid */}
            <View style={styles.statsGrid}>
              <View style={[styles.statCard, { backgroundColor: '#dbeafe' }]}>
                <MaterialCommunityIcons name="account-group" size={32} color="#2563eb" />
                <Text style={styles.statNumber}>{analytics?.users.total || 0}</Text>
                <Text style={styles.statLabel}>Total Users</Text>
              </View>
              <View style={[styles.statCard, { backgroundColor: '#dcfce7' }]}>
                <MaterialCommunityIcons name="cash-fast" size={32} color="#16a34a" />
                <Text style={styles.statNumber}>{salaryRequests.length}</Text>
                <Text style={styles.statLabel}>Salary Requests</Text>
              </View>
              <View style={[styles.statCard, { backgroundColor: '#fef3c7' }]}>
                <MaterialCommunityIcons name="ticket-percent" size={32} color="#d97706" />
                <Text style={styles.statNumber}>{vouchers.length}</Text>
                <Text style={styles.statLabel}>Active Vouchers</Text>
              </View>
              <View style={[styles.statCard, { backgroundColor: '#f3e8ff' }]}>
                <MaterialCommunityIcons name="currency-inr" size={32} color="#9333ea" />
                <Text style={styles.statNumber}>
                  ₹{(salaryRequests.reduce((sum, r) => sum + (r.amount || 0), 0) / 1000).toFixed(0)}K
                </Text>
                <Text style={styles.statLabel}>Total Disbursed</Text>
              </View>
            </View>

            {/* User Distribution */}
            <View style={styles.section}>
              <Text style={styles.sectionTitle}>User Distribution</Text>
              <View style={styles.distributionCard}>
                <View style={styles.distributionRow}>
                  <View style={styles.distributionItem}>
                    <View style={[styles.dot, { backgroundColor: '#16a34a' }]} />
                    <Text style={styles.distributionLabel}>Employees</Text>
                  </View>
                  <Text style={styles.distributionValue}>{analytics?.users.employees || 0}</Text>
                </View>
                <View style={styles.distributionRow}>
                  <View style={styles.distributionItem}>
                    <View style={[styles.dot, { backgroundColor: '#2563eb' }]} />
                    <Text style={styles.distributionLabel}>Employers</Text>
                  </View>
                  <Text style={styles.distributionValue}>{analytics?.users.employers || 0}</Text>
                </View>
                <View style={[styles.distributionRow, { borderBottomWidth: 0 }]}>
                  <View style={styles.distributionItem}>
                    <View style={[styles.dot, { backgroundColor: '#dc2626' }]} />
                    <Text style={styles.distributionLabel}>Admins</Text>
                  </View>
                  <Text style={styles.distributionValue}>{analytics?.users.admins || 0}</Text>
                </View>
              </View>
            </View>

            {/* Quick Actions */}
            <View style={styles.section}>
              <Text style={styles.sectionTitle}>Quick Actions</Text>
              <View style={styles.quickActions}>
                <TouchableOpacity style={styles.quickAction} onPress={() => setActiveTab('salary')}>
                  <MaterialCommunityIcons name="cash-check" size={24} color="#16a34a" />
                  <Text style={styles.quickActionText}>Manage Salary</Text>
                </TouchableOpacity>
                <TouchableOpacity style={styles.quickAction} onPress={() => setActiveTab('vouchers')}>
                  <MaterialCommunityIcons name="ticket" size={24} color="#d97706" />
                  <Text style={styles.quickActionText}>Manage Vouchers</Text>
                </TouchableOpacity>
                <TouchableOpacity style={styles.quickAction} onPress={() => generatePDFReport('analytics')}>
                  <MaterialCommunityIcons name="file-pdf-box" size={24} color="#dc2626" />
                  <Text style={styles.quickActionText}>Download Report</Text>
                </TouchableOpacity>
              </View>
            </View>
          </View>
        )}

        {/* Early Salary Tab */}
        {activeTab === 'salary' && (
          <View style={styles.content}>
            <View style={styles.pageHeader}>
              <Text style={styles.pageTitle}>Early Salary Management</Text>
              <TouchableOpacity style={styles.downloadBtn} onPress={() => generatePDFReport('salary')}>
                <Ionicons name="download" size={18} color="#fff" />
                <Text style={styles.downloadBtnText}>PDF</Text>
              </TouchableOpacity>
            </View>

            {/* Summary Cards */}
            <View style={styles.summaryRow}>
              <View style={styles.summaryCard}>
                <Text style={styles.summaryValue}>{salaryRequests.length}</Text>
                <Text style={styles.summaryLabel}>Total Requests</Text>
              </View>
              <View style={styles.summaryCard}>
                <Text style={styles.summaryValue}>
                  {salaryRequests.filter(r => r.status === 'pending').length}
                </Text>
                <Text style={styles.summaryLabel}>Pending</Text>
              </View>
              <View style={styles.summaryCard}>
                <Text style={styles.summaryValue}>
                  ₹{salaryRequests.reduce((sum, r) => sum + (r.fee || 0), 0)}
                </Text>
                <Text style={styles.summaryLabel}>Total Fees</Text>
              </View>
            </View>

            {/* Request List */}
            <Text style={styles.sectionTitle}>All Requests</Text>
            {salaryRequests.length === 0 ? (
              <View style={styles.emptyState}>
                <MaterialCommunityIcons name="cash-remove" size={48} color="#94a3b8" />
                <Text style={styles.emptyText}>No salary requests found</Text>
              </View>
            ) : (
              salaryRequests.map((request) => (
                <TouchableOpacity
                  key={request.id}
                  style={styles.requestCard}
                  onPress={() => { setSelectedRequest(request); setShowSalaryModal(true); }}
                >
                  <View style={styles.requestHeader}>
                    <View>
                      <Text style={styles.requestAmount}>₹{request.amount?.toLocaleString('en-IN')}</Text>
                      <Text style={styles.requestEmployee}>Employee: {request.employee_id}</Text>
                      <Text style={styles.requestDate}>
                        {new Date(request.request_date).toLocaleDateString('en-IN')}
                      </Text>
                    </View>
                    <View style={[styles.statusBadge, { backgroundColor: getStatusColor(request.status).bg }]}>
                      <Text style={[styles.statusText, { color: getStatusColor(request.status).text }]}>
                        {request.status.toUpperCase()}
                      </Text>
                    </View>
                  </View>
                  <View style={styles.requestFooter}>
                    <Text style={styles.feeText}>Fee: ₹{request.fee}</Text>
                    <Text style={styles.netText}>Net: ₹{request.net_amount?.toLocaleString('en-IN')}</Text>
                  </View>
                </TouchableOpacity>
              ))
            )}
          </View>
        )}

        {/* Vouchers Tab */}
        {activeTab === 'vouchers' && (
          <View style={styles.content}>
            <View style={styles.pageHeader}>
              <Text style={styles.pageTitle}>Voucher Management</Text>
              <TouchableOpacity style={styles.downloadBtn} onPress={() => generatePDFReport('vouchers')}>
                <Ionicons name="download" size={18} color="#fff" />
                <Text style={styles.downloadBtnText}>PDF</Text>
              </TouchableOpacity>
            </View>

            {/* Summary Cards */}
            <View style={styles.summaryRow}>
              <View style={styles.summaryCard}>
                <Text style={styles.summaryValue}>{vouchers.length}</Text>
                <Text style={styles.summaryLabel}>Total Vouchers</Text>
              </View>
              <View style={styles.summaryCard}>
                <Text style={styles.summaryValue}>
                  ₹{(vouchers.reduce((sum, v) => sum + (v.balance || 0), 0) / 1000).toFixed(1)}K
                </Text>
                <Text style={styles.summaryLabel}>Total Balance</Text>
              </View>
              <View style={styles.summaryCard}>
                <Text style={styles.summaryValue}>
                  ₹{(vouchers.reduce((sum, v) => sum + (v.total || 0), 0) / 1000).toFixed(1)}K
                </Text>
                <Text style={styles.summaryLabel}>Total Value</Text>
              </View>
            </View>

            {/* Voucher List */}
            <Text style={styles.sectionTitle}>All Vouchers</Text>
            {vouchers.length === 0 ? (
              <View style={styles.emptyState}>
                <MaterialCommunityIcons name="ticket-outline" size={48} color="#94a3b8" />
                <Text style={styles.emptyText}>No vouchers found</Text>
              </View>
            ) : (
              vouchers.map((voucher, index) => (
                <View key={index} style={styles.voucherCard}>
                  <View style={[styles.voucherIcon, { backgroundColor: '#3b82f6' }]}>
                    <MaterialCommunityIcons name="ticket" size={24} color="#fff" />
                  </View>
                  <View style={styles.voucherInfo}>
                    <Text style={styles.voucherName}>{voucher.name}</Text>
                    <Text style={styles.voucherCategory}>{voucher.category}</Text>
                    <View style={styles.voucherProgress}>
                      <View style={[styles.progressBar, { width: `${(voucher.balance / voucher.total) * 100}%` }]} />
                    </View>
                    <Text style={styles.voucherBalance}>
                      ₹{voucher.balance?.toLocaleString('en-IN')} / ₹{voucher.total?.toLocaleString('en-IN')}
                    </Text>
                  </View>
                  <View style={styles.voucherExpiry}>
                    <Text style={styles.expiryLabel}>Expires</Text>
                    <Text style={styles.expiryDate}>{voucher.expiry}</Text>
                  </View>
                </View>
              ))
            )}
          </View>
        )}

        {/* Users Tab */}
        {activeTab === 'users' && (
          <View style={styles.content}>
            <View style={styles.pageHeader}>
              <Text style={styles.pageTitle}>User Management</Text>
              <TouchableOpacity style={styles.downloadBtn} onPress={() => generatePDFReport('users')}>
                <Ionicons name="download" size={18} color="#fff" />
                <Text style={styles.downloadBtnText}>PDF</Text>
              </TouchableOpacity>
            </View>

            <Text style={styles.sectionTitle}>All Users ({users.length})</Text>
            {users.length === 0 ? (
              <View style={styles.emptyState}>
                <MaterialCommunityIcons name="account-off" size={48} color="#94a3b8" />
                <Text style={styles.emptyText}>No users found</Text>
              </View>
            ) : (
              users.map((user) => (
                <TouchableOpacity
                  key={user.id}
                  style={styles.userCard}
                  onPress={() => { setSelectedUser(user); setShowUserModal(true); }}
                  data-testid={`user-card-${user.id}`}
                >
                  <View style={styles.userAvatar}>
                    <Text style={styles.userInitial}>{(user.name || 'U')[0]}</Text>
                  </View>
                  <View style={styles.userInfo}>
                    <Text style={styles.userName}>{user.name || 'Unknown'}</Text>
                    <Text style={styles.userEmail}>{user.email || 'No email'}</Text>
                    <Text style={styles.userPhone}>{user.mobile || 'No phone'}</Text>
                  </View>
                  <View style={[styles.roleBadge, { backgroundColor: getRoleBadgeStyle(user.role || 'employee').bg }]}>
                    <Text style={[styles.roleText, { color: getRoleBadgeStyle(user.role || 'employee').text }]}>
                      {(user.role || 'employee').toUpperCase()}
                    </Text>
                  </View>
                </TouchableOpacity>
              ))
            )}
          </View>
        )}

        {/* Reports Tab */}
        {activeTab === 'reports' && (
          <View style={styles.content}>
            <Text style={styles.pageTitle}>Download Reports</Text>
            <Text style={styles.pageSubtitle}>Generate and download PDF reports for your records</Text>

            <View style={styles.reportsList}>
              <TouchableOpacity style={styles.reportCard} onPress={() => generatePDFReport('analytics')}>
                <View style={[styles.reportIcon, { backgroundColor: '#dbeafe' }]}>
                  <MaterialCommunityIcons name="chart-bar" size={28} color="#2563eb" />
                </View>
                <View style={styles.reportInfo}>
                  <Text style={styles.reportTitle}>Analytics Summary Report</Text>
                  <Text style={styles.reportDesc}>Overview of users, requests, and platform statistics</Text>
                </View>
                <Ionicons name="download" size={24} color="#3b82f6" />
              </TouchableOpacity>

              <TouchableOpacity style={styles.reportCard} onPress={() => generatePDFReport('salary')}>
                <View style={[styles.reportIcon, { backgroundColor: '#dcfce7' }]}>
                  <MaterialCommunityIcons name="cash" size={28} color="#16a34a" />
                </View>
                <View style={styles.reportInfo}>
                  <Text style={styles.reportTitle}>Early Salary Report</Text>
                  <Text style={styles.reportDesc}>All salary advance requests with status and amounts</Text>
                </View>
                <Ionicons name="download" size={24} color="#3b82f6" />
              </TouchableOpacity>

              <TouchableOpacity style={styles.reportCard} onPress={() => generatePDFReport('vouchers')}>
                <View style={[styles.reportIcon, { backgroundColor: '#fef3c7' }]}>
                  <MaterialCommunityIcons name="ticket" size={28} color="#d97706" />
                </View>
                <View style={styles.reportInfo}>
                  <Text style={styles.reportTitle}>Vouchers Report</Text>
                  <Text style={styles.reportDesc}>All vouchers with balances and expiry dates</Text>
                </View>
                <Ionicons name="download" size={24} color="#3b82f6" />
              </TouchableOpacity>

              <TouchableOpacity style={styles.reportCard} onPress={() => generatePDFReport('users')}>
                <View style={[styles.reportIcon, { backgroundColor: '#f3e8ff' }]}>
                  <MaterialCommunityIcons name="account-group" size={28} color="#9333ea" />
                </View>
                <View style={styles.reportInfo}>
                  <Text style={styles.reportTitle}>Users Report</Text>
                  <Text style={styles.reportDesc}>Complete list of all registered users</Text>
                </View>
                <Ionicons name="download" size={24} color="#3b82f6" />
              </TouchableOpacity>
            </View>
          </View>
        )}

        <View style={{ height: 40 }} />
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
                <View style={styles.modalUserInfo}>
                  <View style={styles.modalAvatar}>
                    <Text style={styles.modalAvatarText}>{(selectedUser.name || 'U')[0]}</Text>
                  </View>
                  <Text style={styles.modalUserName}>{selectedUser.name || 'Unknown'}</Text>
                  <Text style={styles.modalUserEmail}>{selectedUser.email || 'No email'}</Text>
                </View>
                
                <Text style={styles.modalLabel}>Change Role</Text>
                <View style={styles.roleButtons}>
                  {['employee', 'employer', 'admin'].map((role) => (
                    <TouchableOpacity
                      key={role}
                      style={[styles.roleButton, selectedUser.role === role && styles.roleButtonActive]}
                      onPress={() => updateUserRole(selectedUser.id, role)}
                    >
                      <Text style={[styles.roleButtonText, selectedUser.role === role && styles.roleButtonTextActive]}>
                        {role.charAt(0).toUpperCase() + role.slice(1)}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>
                
                <TouchableOpacity 
                  style={styles.deleteButton} 
                  onPress={() => { setShowUserModal(false); deleteUser(selectedUser.id); }}
                >
                  <Ionicons name="trash" size={20} color="#fff" />
                  <Text style={styles.deleteButtonText}>Delete User</Text>
                </TouchableOpacity>
              </View>
            )}
          </View>
        </View>
      </Modal>

      {/* Salary Request Modal */}
      <Modal visible={showSalaryModal} animationType="slide" transparent>
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Request Details</Text>
              <TouchableOpacity onPress={() => setShowSalaryModal(false)}>
                <Ionicons name="close" size={24} color="#0f172a" />
              </TouchableOpacity>
            </View>
            {selectedRequest && (
              <View style={styles.modalBody}>
                <View style={styles.amountBox}>
                  <Text style={styles.amountLabel}>Requested Amount</Text>
                  <Text style={styles.amountValue}>₹{selectedRequest.amount?.toLocaleString('en-IN')}</Text>
                </View>
                
                <View style={styles.detailRow}>
                  <Text style={styles.detailLabel}>Employee ID</Text>
                  <Text style={styles.detailValue}>{selectedRequest.employee_id}</Text>
                </View>
                <View style={styles.detailRow}>
                  <Text style={styles.detailLabel}>Platform Fee</Text>
                  <Text style={styles.detailValue}>₹{selectedRequest.fee}</Text>
                </View>
                <View style={styles.detailRow}>
                  <Text style={styles.detailLabel}>Net Amount</Text>
                  <Text style={styles.detailValue}>₹{selectedRequest.net_amount?.toLocaleString('en-IN')}</Text>
                </View>
                <View style={styles.detailRow}>
                  <Text style={styles.detailLabel}>Status</Text>
                  <View style={[styles.statusBadge, { backgroundColor: getStatusColor(selectedRequest.status).bg }]}>
                    <Text style={[styles.statusText, { color: getStatusColor(selectedRequest.status).text }]}>
                      {selectedRequest.status.toUpperCase()}
                    </Text>
                  </View>
                </View>

                {selectedRequest.status === 'approved' && (
                  <TouchableOpacity
                    style={styles.approveButton}
                    onPress={() => approveSalaryRequest(selectedRequest.id)}
                  >
                    <MaterialCommunityIcons name="bank-transfer" size={20} color="#fff" />
                    <Text style={styles.approveButtonText}>Transfer Amount</Text>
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
  container: { flex: 1, backgroundColor: '#f8fafc' },
  loadingContainer: { flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: '#f8fafc' },
  loadingText: { marginTop: 12, fontSize: 14, color: '#64748b' },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 20, paddingVertical: 16, backgroundColor: '#fff', borderBottomWidth: 1, borderBottomColor: '#e5e7eb' },
  backButton: { padding: 4 },
  headerTitle: { fontSize: 20, fontWeight: '700', color: '#0f172a' },
  tabsContainer: { backgroundColor: '#fff', borderBottomWidth: 1, borderBottomColor: '#e5e7eb' },
  tabs: { flexDirection: 'row', paddingHorizontal: 16, paddingVertical: 12, gap: 8 },
  tab: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 10, borderRadius: 20, backgroundColor: '#f1f5f9', gap: 6 },
  tabActive: { backgroundColor: '#1a1a1a' },
  tabText: { fontSize: 13, fontWeight: '600', color: '#64748b' },
  tabTextActive: { color: '#fff' },
  content: { padding: 16 },
  pageHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 },
  pageTitle: { fontSize: 22, fontWeight: '700', color: '#0f172a' },
  pageSubtitle: { fontSize: 14, color: '#64748b', marginTop: 4, marginBottom: 20 },
  downloadBtn: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#3b82f6', paddingHorizontal: 14, paddingVertical: 8, borderRadius: 8, gap: 6 },
  downloadBtnText: { color: '#fff', fontSize: 13, fontWeight: '600' },
  statsGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginBottom: 20 },
  statCard: { width: '48%', borderRadius: 16, padding: 16, alignItems: 'center' },
  statNumber: { fontSize: 26, fontWeight: '700', color: '#0f172a', marginTop: 8 },
  statLabel: { fontSize: 12, color: '#64748b', marginTop: 4 },
  section: { marginTop: 20 },
  sectionTitle: { fontSize: 16, fontWeight: '700', color: '#0f172a', marginBottom: 12 },
  distributionCard: { backgroundColor: '#fff', borderRadius: 16, padding: 16, borderWidth: 1, borderColor: '#e5e7eb' },
  distributionRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: '#f1f5f9' },
  distributionItem: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  dot: { width: 12, height: 12, borderRadius: 6 },
  distributionLabel: { fontSize: 14, color: '#64748b' },
  distributionValue: { fontSize: 18, fontWeight: '700', color: '#0f172a' },
  quickActions: { flexDirection: 'row', gap: 10 },
  quickAction: { flex: 1, backgroundColor: '#fff', borderRadius: 12, padding: 16, alignItems: 'center', borderWidth: 1, borderColor: '#e5e7eb' },
  quickActionText: { fontSize: 12, fontWeight: '600', color: '#0f172a', marginTop: 8, textAlign: 'center' },
  summaryRow: { flexDirection: 'row', gap: 10, marginBottom: 20 },
  summaryCard: { flex: 1, backgroundColor: '#fff', borderRadius: 12, padding: 14, alignItems: 'center', borderWidth: 1, borderColor: '#e5e7eb' },
  summaryValue: { fontSize: 20, fontWeight: '700', color: '#0f172a' },
  summaryLabel: { fontSize: 11, color: '#64748b', marginTop: 4 },
  emptyState: { alignItems: 'center', paddingVertical: 40, backgroundColor: '#fff', borderRadius: 16, borderWidth: 1, borderColor: '#e5e7eb' },
  emptyText: { fontSize: 15, color: '#64748b', marginTop: 12 },
  requestCard: { backgroundColor: '#fff', borderRadius: 16, padding: 16, marginBottom: 12, borderWidth: 1, borderColor: '#e5e7eb' },
  requestHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' },
  requestAmount: { fontSize: 22, fontWeight: '700', color: '#0f172a' },
  requestEmployee: { fontSize: 13, color: '#64748b', marginTop: 4 },
  requestDate: { fontSize: 12, color: '#94a3b8', marginTop: 2 },
  statusBadge: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 20 },
  statusText: { fontSize: 11, fontWeight: '700' },
  requestFooter: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 16, paddingTop: 12, borderTopWidth: 1, borderTopColor: '#f1f5f9' },
  feeText: { fontSize: 13, color: '#64748b' },
  netText: { fontSize: 14, fontWeight: '600', color: '#16a34a' },
  voucherCard: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#fff', padding: 14, borderRadius: 12, marginBottom: 10, borderWidth: 1, borderColor: '#e5e7eb' },
  voucherIcon: { width: 48, height: 48, borderRadius: 12, justifyContent: 'center', alignItems: 'center', marginRight: 12 },
  voucherInfo: { flex: 1 },
  voucherName: { fontSize: 15, fontWeight: '600', color: '#0f172a' },
  voucherCategory: { fontSize: 12, color: '#64748b', marginTop: 2 },
  voucherProgress: { height: 4, backgroundColor: '#e5e7eb', borderRadius: 2, marginTop: 8 },
  progressBar: { height: '100%', backgroundColor: '#16a34a', borderRadius: 2 },
  voucherBalance: { fontSize: 12, color: '#64748b', marginTop: 4 },
  voucherExpiry: { alignItems: 'flex-end' },
  expiryLabel: { fontSize: 11, color: '#94a3b8' },
  expiryDate: { fontSize: 13, fontWeight: '500', color: '#0f172a' },
  userCard: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#fff', padding: 14, borderRadius: 12, marginBottom: 8, borderWidth: 1, borderColor: '#e5e7eb' },
  userAvatar: { width: 48, height: 48, borderRadius: 24, backgroundColor: '#1a1a1a', justifyContent: 'center', alignItems: 'center', marginRight: 12 },
  userInitial: { fontSize: 20, fontWeight: '700', color: '#fff' },
  userInfo: { flex: 1 },
  userName: { fontSize: 15, fontWeight: '600', color: '#0f172a' },
  userEmail: { fontSize: 13, color: '#64748b', marginTop: 2 },
  userPhone: { fontSize: 12, color: '#94a3b8' },
  roleBadge: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 12 },
  roleText: { fontSize: 11, fontWeight: '600' },
  reportsList: { gap: 12 },
  reportCard: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#fff', padding: 16, borderRadius: 16, borderWidth: 1, borderColor: '#e5e7eb' },
  reportIcon: { width: 56, height: 56, borderRadius: 12, justifyContent: 'center', alignItems: 'center', marginRight: 14 },
  reportInfo: { flex: 1 },
  reportTitle: { fontSize: 15, fontWeight: '600', color: '#0f172a' },
  reportDesc: { fontSize: 13, color: '#64748b', marginTop: 4 },
  modalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end' },
  modalContent: { backgroundColor: '#fff', borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 24, maxHeight: '80%' },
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
  amountBox: { backgroundColor: '#f8fafc', borderRadius: 16, padding: 24, alignItems: 'center', marginBottom: 20 },
  amountLabel: { fontSize: 14, color: '#64748b' },
  amountValue: { fontSize: 36, fontWeight: '700', color: '#0f172a', marginTop: 4 },
  detailRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: '#f1f5f9' },
  detailLabel: { fontSize: 14, color: '#64748b' },
  detailValue: { fontSize: 16, fontWeight: '600', color: '#0f172a' },
  approveButton: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', backgroundColor: '#16a34a', paddingVertical: 16, borderRadius: 12, marginTop: 24, gap: 8 },
  approveButtonText: { color: '#fff', fontSize: 16, fontWeight: '700' },
});
