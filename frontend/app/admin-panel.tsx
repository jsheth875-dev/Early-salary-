import React, { useState, useEffect } from 'react';
import {
  View, Text, StyleSheet, ScrollView, TouchableOpacity, SafeAreaView,
  ActivityIndicator, RefreshControl, Modal, TextInput, Platform, Alert,
} from 'react-native';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { router } from 'expo-router';
import AsyncStorage from '@react-native-async-storage/async-storage';
import axios from 'axios';
import * as Print from 'expo-print';
import { Calendar } from 'react-native-calendars';

import { BACKEND_URL } from "../constants";
const showAlert = (t: string, m: string) => {
  if (Platform.OS === 'web') {
    window.alert(`${t}\n${m}`);
  } else {
    Alert.alert(t, m);
  }
};

type Tab = 'overview' | 'employers' | 'employees' | 'expenses' | 'salary' | 'vouchers' | 'settings';

export default function AdminPanel() {
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [activeTab, setActiveTab] = useState<Tab>('overview');
  const [searchQuery, setSearchQuery] = useState('');

  const [employers, setEmployers] = useState<any[]>([]);
  const [selectedEmployer, setSelectedEmployer] = useState<any>(null);
  const [employerData, setEmployerData] = useState<any>(null);
  const [loadingData, setLoadingData] = useState(false);
  const [allUsers, setAllUsers] = useState<any[]>([]);

  const [showAddEmployer, setShowAddEmployer] = useState(false);
  const [showAddEmployee, setShowAddEmployee] = useState(false);
  const [showEditEmployee, setShowEditEmployee] = useState(false);
  const [editingEmployee, setEditingEmployee] = useState<any>(null);
  const [editForm, setEditForm] = useState({
    name: '', email: '', mobile: '', employer_id: '',
    monthly_salary: '', designation: '', department: '',
    joining_date: '', bank_account: '', bank_name: '', ifsc_code: ''
  });
  const [showEmployerPicker, setShowEmployerPicker] = useState(false);
  const [showJoiningDatePicker, setShowJoiningDatePicker] = useState(false);
  const [calendarYear, setCalendarYear] = useState(new Date().getFullYear());
  const [calendarMonth, setCalendarMonth] = useState(new Date().getMonth() + 1);
  const [showYearPicker, setShowYearPicker] = useState(false);

  const [empForm, setEmpForm] = useState({ name: '', email: '', mobile: '', password: '', company_name: '' });
  const [employeeForm, setEmployeeForm] = useState({
    name: '', email: '', mobile: '', password: '', employer_id: '',
    monthly_salary: '', designation: '', department: '',
    joining_date: '', bank_account: '', bank_name: '', ifsc_code: ''
  });
  const [platformSettings, setPlatformSettings] = useState<any>({
    fee_slabs: [],
    max_salary_percentage: 50,
    max_withdrawals_per_month: 2,
    min_early_salary_amount: 1000,
    max_early_salary_amount: 100000,
  });
  const [newSlab, setNewSlab] = useState({ min_amount: '', max_amount: '', fee: '' });
  const [loadingSettings, setLoadingSettings] = useState(false);

  useEffect(() => { loadInitialData(); }, []);

  const loadInitialData = async () => {
    try {
      const [empRes, usersRes] = await Promise.all([
        axios.get(`${BACKEND_URL}/api/admin/employers`),
        axios.get(`${BACKEND_URL}/api/admin/users`),
      ]);
      setEmployers(empRes.data.employers || []);
      setAllUsers(usersRes.data.users || []);
    } catch (e) { console.error(e); }
    finally { setLoading(false); setRefreshing(false); }
  };

  const selectEmployer = async (employer: any) => {
    setSelectedEmployer(employer);
    setShowEmployerPicker(false);
    setLoadingData(true);
    try {
      const res = await axios.get(`${BACKEND_URL}/api/admin/employer/${employer.id}/data`);
      setEmployerData(res.data);
    } catch (e) { console.error(e); showAlert('Error', 'Failed to load employer data'); }
    finally { setLoadingData(false); }
  };

  const clearFilter = () => { setSelectedEmployer(null); setEmployerData(null); };
  const handleLogout = async () => { await AsyncStorage.removeItem('user'); router.replace('/'); };

  const handleAddEmployer = async () => {
    if (!empForm.name || !empForm.email || !empForm.password) {
      showAlert('Error', 'Fill Name, Email and Password'); return;
    }
    try {
      const res = await axios.post(`${BACKEND_URL}/api/admin/employers/create`, empForm);
      if (res.data.success) {
        showAlert('Success', 'Employer created');
        setShowAddEmployer(false);
        setEmpForm({ name: '', email: '', mobile: '', password: '', company_name: '' });
        loadInitialData();
      }
    } catch (e: any) { showAlert('Error', e.response?.data?.detail || 'Failed'); }
  };

  const handleAddEmployee = async () => {
    if (!employeeForm.name || !employeeForm.email || !employeeForm.password || !employeeForm.employer_id || !employeeForm.joining_date || !employeeForm.monthly_salary) {
      showAlert('Error', 'Fill Name, Email, Password, Monthly Salary, Joining Date and select Employer'); return;
    }
    try {
      const res = await axios.post(`${BACKEND_URL}/api/admin/employees/create`, {
        ...employeeForm, monthly_salary: parseFloat(employeeForm.monthly_salary) || 0,
      });
      if (res.data.success) {
        showAlert('Success', 'Employee added');
        setShowAddEmployee(false);
        setEmployeeForm({
          name: '', email: '', mobile: '', password: '', employer_id: '',
          monthly_salary: '', designation: '', department: '',
          joining_date: '', bank_account: '', bank_name: '', ifsc_code: ''
        });
        loadInitialData();
        if (selectedEmployer) selectEmployer(selectedEmployer);
      }
    } catch (e: any) { showAlert('Error', e.response?.data?.detail || 'Failed'); }
  };

  const handleDeleteUser = async (userId: string) => {
    const confirmDelete = () => {
      if (Platform.OS === 'web') return window.confirm('Delete this employee? This cannot be undone.');
      return new Promise((resolve) => {
        Alert.alert('Confirm Delete', 'Delete this employee? This cannot be undone.', [
          { text: 'Cancel', style: 'cancel', onPress: () => resolve(false) },
          { text: 'Delete', style: 'destructive', onPress: () => resolve(true) }
        ]);
      });
    };
    const confirmed = await confirmDelete();
    if (confirmed) {
      try {
        await axios.delete(`${BACKEND_URL}/api/admin/users/${userId}`);
        showAlert('Success', 'User deleted');
        loadInitialData();
        if (selectedEmployer) selectEmployer(selectedEmployer);
      } catch (e: any) { showAlert('Error', e.response?.data?.detail || 'Failed'); }
    }
  };

  const openEditEmployee = (emp: any) => {
    setEditingEmployee(emp);
    setEditForm({
      name: emp.name || '',
      email: emp.email || '',
      mobile: emp.mobile || '',
      employer_id: emp.employer_id || '',
      monthly_salary: emp.monthly_salary ? String(emp.monthly_salary) : '',
      designation: emp.designation || '',
      department: emp.department || '',
      joining_date: emp.joining_date || '',
      bank_account: emp.bank_account || '',
      bank_name: emp.bank_name || '',
      ifsc_code: emp.ifsc_code || '',
    });
    setShowEditEmployee(true);
  };

  const handleEditEmployee = async () => {
    if (!editingEmployee) return;
    try {
      const res = await axios.put(`${BACKEND_URL}/api/admin/users/${editingEmployee.id}`, {
        ...editForm,
        monthly_salary: parseFloat(editForm.monthly_salary) || 0,
      });
      if (res.data.success) {
        showAlert('Success', 'Employee updated');
        setShowEditEmployee(false);
        setEditingEmployee(null);
        loadInitialData();
        if (selectedEmployer) selectEmployer(selectedEmployer);
      }
    } catch (e: any) { showAlert('Error', e.response?.data?.detail || 'Failed to update employee'); }
  };

  const handleExpenseAction = async (id: string, action: string) => {
    try {
      await axios.put(`${BACKEND_URL}/api/employer/expenses/${id}/approve?action=${action}`);
      showAlert('Success', `Expense ${action}`);
      if (selectedEmployer) selectEmployer(selectedEmployer);
    } catch (e: any) { showAlert('Error', e.response?.data?.detail || 'Failed'); }
  };

  const handleSalaryAction = async (id: string, action: string) => {
    try {
      await axios.put(`${BACKEND_URL}/api/employer/early-salary/${id}/approve?action=${action}`);
      showAlert('Success', `Request ${action}`);
      if (selectedEmployer) selectEmployer(selectedEmployer);
    } catch (e: any) { showAlert('Error', e.response?.data?.detail || 'Failed'); }
  };

  const loadSettings = async () => {
    setLoadingSettings(true);
    try {
      const url = selectedEmployer
        ? `${BACKEND_URL}/api/admin/platform-settings?employer_id=${selectedEmployer.id}`
        : `${BACKEND_URL}/api/admin/platform-settings`;
      const res = await axios.get(url);
      if (res.data.settings) setPlatformSettings(res.data.settings);
    } catch (e) { console.error(e); }
    finally { setLoadingSettings(false); }
  };

  const handleSaveSettings = async () => {
    try {
      const url = selectedEmployer
        ? `${BACKEND_URL}/api/admin/platform-settings?employer_id=${selectedEmployer.id}`
        : `${BACKEND_URL}/api/admin/platform-settings`;
      const res = await axios.put(url, {
        max_salary_percentage: platformSettings.max_salary_percentage,
        max_withdrawals_per_month: platformSettings.max_withdrawals_per_month,
        min_early_salary_amount: platformSettings.min_early_salary_amount,
        max_early_salary_amount: platformSettings.max_early_salary_amount,
      });
      if (res.data.success) {
        showAlert('Success', `Settings saved for ${selectedEmployer ? selectedEmployer.name : 'Global Platform'}`);
        setPlatformSettings(res.data.settings);
      }
    } catch (e: any) { showAlert('Error', e.response?.data?.detail || 'Failed to save settings'); }
  };

  const handleAddSlab = async () => {
    if (!newSlab.min_amount || !newSlab.max_amount || !newSlab.fee) {
      showAlert('Error', 'Please fill all slab fields'); return;
    }
    try {
      const url = selectedEmployer
        ? `${BACKEND_URL}/api/admin/platform-settings/add-slab?employer_id=${selectedEmployer.id}`
        : `${BACKEND_URL}/api/admin/platform-settings/add-slab`;
      const res = await axios.post(url, {
        min_amount: parseFloat(newSlab.min_amount),
        max_amount: parseFloat(newSlab.max_amount),
        fee: parseFloat(newSlab.fee),
      });
      if (res.data.success) {
        setPlatformSettings({ ...platformSettings, fee_slabs: res.data.fee_slabs });
        setNewSlab({ min_amount: '', max_amount: '', fee: '' });
        showAlert('Success', 'Fee slab added');
      }
    } catch (e: any) { showAlert('Error', e.response?.data?.detail || 'Failed to add slab'); }
  };

  const handleRemoveSlab = async (index: number) => {
    try {
      const url = selectedEmployer
        ? `${BACKEND_URL}/api/admin/platform-settings/remove-slab/${index}?employer_id=${selectedEmployer.id}`
        : `${BACKEND_URL}/api/admin/platform-settings/remove-slab/${index}`;
      const res = await axios.delete(url);
      if (res.data.success) {
        setPlatformSettings({ ...platformSettings, fee_slabs: res.data.fee_slabs });
        showAlert('Success', 'Fee slab removed');
      }
    } catch (e: any) { showAlert('Error', e.response?.data?.detail || 'Failed to remove slab'); }
  };

  const handleDeleteEmployer = async (employerId: string) => {
    const confirmDelete = () => {
      if (Platform.OS === 'web') return window.confirm('Delete this employer and all associated data? This cannot be undone.');
      return new Promise((resolve) => {
        Alert.alert('Confirm Delete', 'Delete this employer and all associated data?', [
          { text: 'Cancel', style: 'cancel', onPress: () => resolve(false) },
          { text: 'Delete', style: 'destructive', onPress: () => resolve(true) }
        ]);
      });
    };
    const confirmed = await confirmDelete();
    if (confirmed) {
      try {
        const res = await axios.delete(`${BACKEND_URL}/api/admin/employers/delete/${employerId}`);
        if (res.data.success) {
          showAlert('Success', 'Employer deleted');
          loadInitialData();
          if (selectedEmployer?.id === employerId) clearFilter();
        }
      } catch (e: any) { showAlert('Error', e.response?.data?.detail || 'Failed to delete employer'); }
    }
  };

  const generateEmployerPDF = async () => {
    if (!selectedEmployer) { showAlert('Error', 'Please select an employer first'); return; }
    const employerName = selectedEmployer.name || selectedEmployer.company_name || 'Unknown';
    const totalSalary = salaryRequests.reduce((sum: number, r: any) => sum + (r.disbursed_amount || 0), 0);
    const totalExpenses = expenses.reduce((sum: number, e: any) => sum + (e.status === 'approved' ? (e.amount || 0) : 0), 0);
    const totalVouchers = vouchers.reduce((sum: number, v: any) => sum + (v.total || 0), 0);
    const salaryRows = salaryRequests.map((r: any) => `<tr><td style="padding:8px;border-bottom:1px solid #eee;">${r.request_date ? new Date(r.request_date).toLocaleDateString() : '-'}</td><td style="padding:8px;border-bottom:1px solid #eee;">${r.employee_name || r.employee_id}</td><td style="padding:8px;border-bottom:1px solid #eee;">â‚¹${(r.advance_amount || 0).toLocaleString()}</td><td style="padding:8px;border-bottom:1px solid #eee;">â‚¹${r.platform_fee || 0}</td><td style="padding:8px;border-bottom:1px solid #eee;">â‚¹${(r.disbursed_amount || 0).toLocaleString()}</td><td style="padding:8px;border-bottom:1px solid #eee;">${r.status}</td></tr>`).join('');
    const expenseRows = expenses.map((e: any) => `<tr><td style="padding:8px;border-bottom:1px solid #eee;">${e.submitted_at ? new Date(e.submitted_at).toLocaleDateString() : '-'}</td><td style="padding:8px;border-bottom:1px solid #eee;">${e.employee_name || e.employee_id}</td><td style="padding:8px;border-bottom:1px solid #eee;">${e.category || '-'}</td><td style="padding:8px;border-bottom:1px solid #eee;">â‚¹${(e.amount || 0).toLocaleString()}</td><td style="padding:8px;border-bottom:1px solid #eee;">${e.description || '-'}</td><td style="padding:8px;border-bottom:1px solid #eee;">${e.status}</td></tr>`).join('');
    const voucherRows = vouchers.map((v: any) => `<tr><td style="padding:8px;border-bottom:1px solid #eee;">${v.name || '-'}</td><td style="padding:8px;border-bottom:1px solid #eee;">${v.employee_name || v.employee_id}</td><td style="padding:8px;border-bottom:1px solid #eee;">${v.category || '-'}</td><td style="padding:8px;border-bottom:1px solid #eee;">â‚¹${(v.total || 0).toLocaleString()}</td><td style="padding:8px;border-bottom:1px solid #eee;">â‚¹${(v.balance || 0).toLocaleString()}</td><td style="padding:8px;border-bottom:1px solid #eee;">${v.expiry || '-'}</td></tr>`).join('');
    const html = `<!DOCTYPE html><html><head><meta charset="UTF-8"><style>body{font-family:Arial,sans-serif;padding:30px;color:#333}.header{margin-bottom:20px;border-bottom:2px solid #0f172a;padding-bottom:12px}.header h1{margin:0;color:#0f172a;font-size:20px}.summary{display:flex;gap:12px;margin-bottom:20px}.summary-card{flex:1;background:#f8fafc;padding:12px;border-radius:8px;text-align:center}.summary-value{font-size:18px;font-weight:bold;color:#0f172a}.summary-label{font-size:11px;color:#666;margin-top:3px}.section{margin-bottom:20px}.section h2{font-size:15px;color:#0f172a;margin-bottom:8px;border-bottom:1px solid #e5e7eb;padding-bottom:6px}table{width:100%;border-collapse:collapse;font-size:12px}th{background:#f8fafc;padding:8px;text-align:left;border-bottom:2px solid #e5e7eb;color:#64748b}.generated{font-size:11px;color:#999;margin-top:20px;text-align:center}</style></head><body><div class="header"><h1>Employer Report - ${employerName}</h1><p style="margin:4px 0;font-size:13px;color:#666">Email: ${selectedEmployer.email || '-'} | Company: ${selectedEmployer.company_name || '-'}</p></div><div class="summary"><div class="summary-card"><div class="summary-value">${employees.length}</div><div class="summary-label">Employees</div></div><div class="summary-card"><div class="summary-value">â‚¹${totalSalary.toLocaleString()}</div><div class="summary-label">Salary Disbursed</div></div><div class="summary-card"><div class="summary-value">â‚¹${totalExpenses.toLocaleString()}</div><div class="summary-label">Expenses Approved</div></div><div class="summary-card"><div class="summary-value">â‚¹${totalVouchers.toLocaleString()}</div><div class="summary-label">Vouchers Issued</div></div></div><div class="section"><h2>Early Salary Requests (${salaryRequests.length})</h2><table><thead><tr><th>Date</th><th>Employee</th><th>Amount</th><th>Fee</th><th>Net</th><th>Status</th></tr></thead><tbody>${salaryRows || '<tr><td colspan="6" style="text-align:center;padding:16px;color:#999">No records</td></tr>'}</tbody></table></div><div class="section"><h2>Expenses (${expenses.length})</h2><table><thead><tr><th>Date</th><th>Employee</th><th>Category</th><th>Amount</th><th>Description</th><th>Status</th></tr></thead><tbody>${expenseRows || '<tr><td colspan="6" style="text-align:center;padding:16px;color:#999">No records</td></tr>'}</tbody></table></div><div class="section"><h2>Vouchers (${vouchers.length})</h2><table><thead><tr><th>Name</th><th>Employee</th><th>Category</th><th>Total</th><th>Balance</th><th>Expiry</th></tr></thead><tbody>${voucherRows || '<tr><td colspan="6" style="text-align:center;padding:16px;color:#999">No records</td></tr>'}</tbody></table></div><p class="generated">Generated on ${new Date().toLocaleString()}</p></body></html>`;
    try {
      if (Platform.OS === 'web') {
        const printWindow = window.open('', '_blank');
        if (printWindow) { printWindow.document.write(html); printWindow.document.close(); printWindow.print(); }
      } else {
        await Print.printAsync({ html });
      }
      showAlert('Success', 'PDF report generated');
    } catch (e) { console.error(e); showAlert('Error', 'Failed to generate PDF'); }
  };

  useEffect(() => { if (activeTab === 'settings') loadSettings(); }, [activeTab, selectedEmployer]);

  const getStatusStyle = (status: string) => {
    switch (status) {
      case 'approved': case 'disbursed': return { bg: '#dcfce7', text: '#16a34a' };
      case 'pending': return { bg: '#fef3c7', text: '#d97706' };
      case 'rejected': return { bg: '#fee2e2', text: '#dc2626' };
      default: return { bg: '#f1f5f9', text: '#64748b' };
    }
  };

  const filteredEmployers = employers.filter(e =>
    (e.name || '').toLowerCase().includes(searchQuery.toLowerCase()) ||
    (e.email || '').toLowerCase().includes(searchQuery.toLowerCase()) ||
    (e.company_name || '').toLowerCase().includes(searchQuery.toLowerCase())
  );

  if (loading) return <View style={s.center}><ActivityIndicator size="large" color="#1a1a1a" /></View>;

  const analytics = employerData?.analytics;
  const employees = employerData?.employees || [];
  const expenses = employerData?.expenses || [];
  const salaryRequests = employerData?.salary_requests || [];
  const vouchers = employerData?.vouchers || [];

  const tabs: { key: Tab; label: string; icon: string }[] = [
    { key: 'overview', label: 'Overview', icon: 'view-dashboard' },
    { key: 'employers', label: 'Employers', icon: 'domain' },
    { key: 'employees', label: 'Employees', icon: 'account-group' },
    { key: 'expenses', label: 'Expenses', icon: 'receipt' },
    { key: 'salary', label: 'Early Salary', icon: 'cash-fast' },
    { key: 'vouchers', label: 'Vouchers', icon: 'ticket-percent' },
    { key: 'settings', label: 'Settings', icon: 'cog' },
  ];

  return (
    <SafeAreaView style={s.container}>
      {/* SIDEBAR */}
      <View style={s.sidebar}>
        <View style={s.sideBrand}>
          <Text style={s.sideTitle}>Admin Panel</Text>
          <Text style={s.sideSub}>Employers & Employees</Text>
        </View>
        <Text style={s.menuLabel}>MENU</Text>
        {tabs.map(t => (
          <TouchableOpacity key={t.key} style={[s.menuItem, activeTab === t.key && s.menuItemActive]}
            onPress={() => setActiveTab(t.key)} data-testid={`admin-menu-${t.key}`}>
            <MaterialCommunityIcons name={t.icon as any} size={17} color={activeTab === t.key ? '#fff' : '#64748b'} />
            <Text style={[s.menuItemText, activeTab === t.key && s.menuItemTextActive]}>{t.label}</Text>
          </TouchableOpacity>
        ))}
        <View style={{ flex: 1 }} />
        <TouchableOpacity style={s.signoutBtn} onPress={handleLogout} data-testid="admin-logout-btn">
          <Ionicons name="log-out-outline" size={16} color="#dc2626" />
          <Text style={s.signoutText}>Sign out</Text>
        </TouchableOpacity>
      </View>

      {/* MAIN AREA */}
      <View style={s.main}>
        {/* TOP BAR */}
        <View style={s.topBar}>
          <TouchableOpacity
            style={[s.filterPill, selectedEmployer && s.filterPillActive]}
            onPress={() => setShowEmployerPicker(true)}
            data-testid="employer-filter-btn"
          >
            <MaterialCommunityIcons name="filter-variant" size={15} color={selectedEmployer ? '#fff' : '#64748b'} />
            <Text style={[s.filterPillText, selectedEmployer && { color: '#fff' }]} numberOfLines={1}>
              {selectedEmployer ? (selectedEmployer.name || selectedEmployer.email) : 'Select Employer'}
            </Text>
            <Ionicons name="chevron-down" size={13} color={selectedEmployer ? '#fff' : '#64748b'} />
          </TouchableOpacity>
          {selectedEmployer && (
            <TouchableOpacity onPress={clearFilter} data-testid="clear-filter-btn" style={{ padding: 2 }}>
              <Ionicons name="close-circle" size={18} color="#dc2626" />
            </TouchableOpacity>
          )}
          <View style={{ flex: 1 }} />
          <TouchableOpacity style={s.topBtn} onPress={() => setShowAddEmployee(true)}>
            <Ionicons name="person-add" size={15} color="#fff" />
            <Text style={s.topBtnText}>Add Employee</Text>
          </TouchableOpacity>
          <TouchableOpacity style={[s.topBtn, { backgroundColor: '#16a34a' }]} onPress={() => setShowAddEmployer(true)}>
            <Ionicons name="business" size={15} color="#fff" />
            <Text style={s.topBtnText}>Add Employer</Text>
          </TouchableOpacity>
        </View>

        {/* CONTENT */}
        {loadingData ? (
          <View style={s.center}><ActivityIndicator size="large" color="#1a1a1a" /><Text style={s.loadingText}>Loading...</Text></View>
        ) : (
          <ScrollView
            style={s.scroll}
            contentContainerStyle={s.scrollInner}
            refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); loadInitialData(); if (selectedEmployer) selectEmployer(selectedEmployer); }} />}
          >

            {/* OVERVIEW */}
            {activeTab === 'overview' && (
              <View>
                {!selectedEmployer ? (
                  <View>
                    <View style={s.statsRow}>
                      <View style={[s.statCard, { backgroundColor: '#dbeafe' }]}>
                        <Text style={s.statNum}>{allUsers.length}</Text>
                        <Text style={s.statLabel}>Total Users</Text>
                      </View>
                      <View style={[s.statCard, { backgroundColor: '#dcfce7' }]}>
                        <Text style={s.statNum}>{employers.length}</Text>
                        <Text style={s.statLabel}>Employers</Text>
                      </View>
                      <View style={[s.statCard, { backgroundColor: '#fef3c7' }]}>
                        <Text style={s.statNum}>{allUsers.filter(u => u.role === 'employee').length}</Text>
                        <Text style={s.statLabel}>Employees</Text>
                      </View>
                    </View>
                    <Text style={s.infoText}>Select an employer from the filter above to view detailed analytics</Text>
                    <Text style={s.sectionTitle}>Employer Summary</Text>
                    {employers.map(emp => (
                      <View key={emp.id} style={s.card}>
                        <TouchableOpacity onPress={() => selectEmployer(emp)} style={s.cardRow}>
                          <View style={s.avatar}><Text style={s.avatarText}>{(emp.name || emp.email || 'E')[0]}</Text></View>
                          <View style={{ flex: 1 }}>
                            <Text style={s.cardTitle}>{emp.name || emp.email || 'Unknown'}</Text>
                            <Text style={s.cardSub}>{emp.company_name || emp.email || '-'}</Text>
                          </View>
                          <View style={s.statMini}><Text style={s.statMiniNum}>{emp.employee_count || 0}</Text><Text style={s.statMiniLabel}>Emp</Text></View>
                          <View style={s.statMini}><Text style={s.statMiniNum}>{emp.voucher_count || 0}</Text><Text style={s.statMiniLabel}>Vch</Text></View>
                          <Ionicons name="chevron-forward" size={16} color="#94a3b8" />
                        </TouchableOpacity>
                        <View style={s.cardActions}>
                          <TouchableOpacity onPress={() => handleDeleteEmployer(emp.id)} style={s.deleteBtnRow}>
                            <Ionicons name="trash-outline" size={15} color="#dc2626" />
                            <Text style={s.deleteBtnText}>Delete</Text>
                          </TouchableOpacity>
                        </View>
                      </View>
                    ))}
                  </View>
                ) : (
                  <View>
                    <Text style={s.sectionTitle}>Analytics â€” {selectedEmployer.name || selectedEmployer.email}</Text>
                    <View style={s.statsRow}>
                      <View style={[s.statCard, { backgroundColor: '#dbeafe' }]}>
                        <Text style={s.statNum}>{analytics?.total_employees || 0}</Text>
                        <Text style={s.statLabel}>Employees</Text>
                      </View>
                      <View style={[s.statCard, { backgroundColor: '#fef3c7' }]}>
                        <Text style={s.statNum}>{analytics?.pending_expenses || 0}</Text>
                        <Text style={s.statLabel}>Pending Exp.</Text>
                      </View>
                      <View style={[s.statCard, { backgroundColor: '#dcfce7' }]}>
                        <Text style={s.statNum}>â‚¹{((analytics?.total_salary_disbursed || 0) / 1000).toFixed(0)}K</Text>
                        <Text style={s.statLabel}>Disbursed</Text>
                      </View>
                    </View>
                    <View style={s.statsRow}>
                      <View style={[s.statCard, { backgroundColor: '#fce7f3' }]}>
                        <Text style={s.statNum}>{analytics?.total_vouchers || 0}</Text>
                        <Text style={s.statLabel}>Vouchers</Text>
                      </View>
                      <View style={[s.statCard, { backgroundColor: '#e0e7ff' }]}>
                        <Text style={s.statNum}>â‚¹{((analytics?.total_expenses_approved || 0) / 1000).toFixed(0)}K</Text>
                        <Text style={s.statLabel}>Exp. Approved</Text>
                      </View>
                      <View style={[s.statCard, { backgroundColor: '#ecfdf5' }]}>
                        <Text style={s.statNum}>â‚¹{((analytics?.total_voucher_issued || 0) / 1000).toFixed(0)}K</Text>
                        <Text style={s.statLabel}>Vch. Issued</Text>
                      </View>
                    </View>
                    <TouchableOpacity style={s.pdfBtn} onPress={generateEmployerPDF} data-testid="download-employer-pdf">
                      <Ionicons name="download-outline" size={16} color="#fff" />
                      <Text style={s.pdfBtnText}>Download PDF Report</Text>
                    </TouchableOpacity>
                  </View>
                )}
              </View>
            )}

            {/* EMPLOYERS */}
            {activeTab === 'employers' && (
              <View>
                <View style={s.sectionHeader}>
                  <Text style={s.sectionTitle}>Employers ({employers.length})</Text>
                  <TouchableOpacity style={s.addBtn} onPress={() => setShowAddEmployer(true)} data-testid="add-employer-btn">
                    <Ionicons name="add" size={16} color="#fff" /><Text style={s.addBtnText}>Add Employer</Text>
                  </TouchableOpacity>
                </View>
                <View style={s.searchBox}>
                  <Ionicons name="search" size={16} color="#94a3b8" />
                  <TextInput style={s.searchInput} placeholder="Search employers..." placeholderTextColor="#94a3b8"
                    value={searchQuery} onChangeText={setSearchQuery} data-testid="employer-search" />
                </View>
                {filteredEmployers.map(emp => (
                  <View key={emp.id} style={[s.card, selectedEmployer?.id === emp.id && s.cardSelected]}>
                    <TouchableOpacity style={s.cardRow} onPress={() => selectEmployer(emp)} activeOpacity={0.7}>
                      <View style={s.avatar}><Text style={s.avatarText}>{(emp.name || 'E')[0]}</Text></View>
                      <View style={{ flex: 1 }}>
                        <Text style={s.cardTitle}>{emp.name || 'Unknown'}</Text>
                        <Text style={s.cardSub}>{emp.email}{emp.company_name ? ` | ${emp.company_name}` : ''}</Text>
                        <Text style={s.cardMeta}>{emp.employee_count || 0} employees Â· {emp.voucher_count || 0} vouchers Â· {emp.salary_request_count || 0} requests</Text>
                      </View>
                      <Ionicons name="chevron-forward" size={16} color="#94a3b8" />
                    </TouchableOpacity>
                    <View style={s.cardActions}>
                      <TouchableOpacity onPress={() => handleDeleteEmployer(emp.id)} style={s.deleteBtnRow} data-testid={`delete-employer-${emp.id}`}>
                        <Ionicons name="trash-outline" size={15} color="#dc2626" />
                        <Text style={s.deleteBtnText}>Delete</Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                ))}
              </View>
            )}

            {/* EMPLOYEES */}
            {activeTab === 'employees' && (
              <View>
                <View style={s.sectionHeader}>
                  <Text style={s.sectionTitle}>
                    {selectedEmployer ? `Employees â€” ${selectedEmployer.name || selectedEmployer.email}` : 'All Employees'}
                    {' '}({selectedEmployer ? employees.length : allUsers.filter(u => u.role === 'employee').length})
                  </Text>
                  <TouchableOpacity style={s.addBtn} onPress={() => {
                    if (selectedEmployer) setEmployeeForm({ ...employeeForm, employer_id: selectedEmployer.id });
                    setShowAddEmployee(true);
                  }} data-testid="add-employee-btn">
                    <Ionicons name="add" size={16} color="#fff" /><Text style={s.addBtnText}>Add Employee</Text>
                  </TouchableOpacity>
                </View>
                {!selectedEmployer && <Text style={s.infoText}>Select an employer to view employer-specific employees</Text>}
                {(selectedEmployer ? employees : allUsers.filter(u => u.role === 'employee')).map((emp: any) => (
                  <View key={emp.id} style={s.card}>
                    <View style={s.cardRow}>
                      <View style={s.avatar}><Text style={s.avatarText}>{(emp.name || 'E')[0]}</Text></View>
                      <View style={{ flex: 1 }}>
                        <Text style={s.cardTitle}>{emp.name || 'Unknown'}</Text>
                        <Text style={s.cardSub}>{emp.email || '-'} | {emp.mobile || '-'}</Text>
                        <Text style={s.cardMeta}>{emp.designation || ''}{emp.department ? ` Â· ${emp.department}` : ''}{emp.monthly_salary ? ` Â· â‚¹${emp.monthly_salary.toLocaleString()}` : ''}</Text>
                        {emp.employer_name && <Text style={s.cardMeta}>Employer: {emp.employer_name}</Text>}
                      </View>
                      <TouchableOpacity onPress={() => openEditEmployee(emp)} style={{ padding: 6 }}>
                        <Ionicons name="create-outline" size={16} color="#2563eb" />
                      </TouchableOpacity>
                      <TouchableOpacity onPress={() => handleDeleteUser(emp.id)} style={{ padding: 6 }}>
                        <Ionicons name="trash-outline" size={16} color="#dc2626" />
                      </TouchableOpacity>
                    </View>
                  </View>
                ))}
              </View>
            )}

            {/* EXPENSES */}
            {activeTab === 'expenses' && (
              <View>
                <Text style={s.sectionTitle}>
                  {selectedEmployer ? `Expenses â€” ${selectedEmployer.name || ''}` : 'All Expenses'}
                  {' '}({selectedEmployer ? expenses.length : 'Select employer to filter'})
                </Text>
                {!selectedEmployer && <Text style={s.infoText}>Select an employer to view employee expenses</Text>}
                {expenses.map((exp: any) => (
                  <View key={exp.id} style={s.card}>
                    <View style={s.cardRow}>
                      <View style={{ flex: 1 }}>
                        <Text style={s.cardTitle}>{exp.employee_name || 'Unknown'}</Text>
                        <Text style={s.cardSub}>{exp.category} â€” {exp.description}</Text>
                        <Text style={s.cardAmount}>â‚¹{(exp.amount || 0).toLocaleString()}</Text>
                      </View>
                      <View style={[s.badge, { backgroundColor: getStatusStyle(exp.status).bg }]}>
                        <Text style={[s.badgeText, { color: getStatusStyle(exp.status).text }]}>{(exp.status || '').toUpperCase()}</Text>
                      </View>
                    </View>
                    {exp.status === 'pending' && (
                      <View style={s.actionRow}>
                        <TouchableOpacity style={[s.actionBtn, { backgroundColor: '#16a34a' }]} onPress={() => handleExpenseAction(exp.id, 'approved')}>
                          <Ionicons name="checkmark" size={13} color="#fff" /><Text style={s.actionBtnText}>Approve</Text>
                        </TouchableOpacity>
                        <TouchableOpacity style={[s.actionBtn, { backgroundColor: '#dc2626' }]} onPress={() => handleExpenseAction(exp.id, 'rejected')}>
                          <Ionicons name="close" size={13} color="#fff" /><Text style={s.actionBtnText}>Reject</Text>
                        </TouchableOpacity>
                      </View>
                    )}
                  </View>
                ))}
              </View>
            )}

            {/* EARLY SALARY */}
            {activeTab === 'salary' && (
              <View>
                <Text style={s.sectionTitle}>
                  {selectedEmployer ? `Early Salary â€” ${selectedEmployer.name || ''}` : 'All Early Salary Requests'}
                  {' '}({selectedEmployer ? salaryRequests.length : 'Select employer to filter'})
                </Text>
                {!selectedEmployer && <Text style={s.infoText}>Select an employer to view their salary requests</Text>}
                {salaryRequests.map((req: any) => (
                  <View key={req.id} style={s.card}>
                    <View style={s.cardRow}>
                      <View style={{ flex: 1 }}>
                        <Text style={s.cardTitle}>{req.employee_name || req.employee_id}</Text>
                        <Text style={s.cardAmount}>â‚¹{(req.advance_amount || 0).toLocaleString()}</Text>
                        <Text style={s.cardSub}>Fee: â‚¹{req.platform_fee || 0} Â· Net: â‚¹{(req.disbursed_amount || 0).toLocaleString()}</Text>
                        <Text style={s.cardMeta}>{req.request_date ? new Date(req.request_date).toLocaleDateString() : '-'}</Text>
                      </View>
                      <View style={[s.badge, { backgroundColor: getStatusStyle(req.status).bg }]}>
                        <Text style={[s.badgeText, { color: getStatusStyle(req.status).text }]}>{(req.status || '').toUpperCase()}</Text>
                      </View>
                    </View>
                    {(req.status === 'pending' || req.status === 'approved') && (
                      <View style={s.actionRow}>
                        {req.status === 'pending' && (
                          <TouchableOpacity style={[s.actionBtn, { backgroundColor: '#16a34a' }]} onPress={() => handleSalaryAction(req.id, 'approved')}>
                            <Ionicons name="checkmark" size={13} color="#fff" /><Text style={s.actionBtnText}>Approve</Text>
                          </TouchableOpacity>
                        )}
                        {req.status === 'approved' && (
                          <TouchableOpacity style={[s.actionBtn, { backgroundColor: '#2563eb' }]} onPress={() => handleSalaryAction(req.id, 'disbursed')}>
                            <Text style={s.actionBtnText}>Disburse</Text>
                          </TouchableOpacity>
                        )}
                        <TouchableOpacity style={[s.actionBtn, { backgroundColor: '#dc2626' }]} onPress={() => handleSalaryAction(req.id, 'rejected')}>
                          <Ionicons name="close" size={13} color="#fff" /><Text style={s.actionBtnText}>Reject</Text>
                        </TouchableOpacity>
                      </View>
                    )}
                  </View>
                ))}
              </View>
            )}

            {/* VOUCHERS */}
            {activeTab === 'vouchers' && (
              <View>
                <Text style={s.sectionTitle}>
                  {selectedEmployer ? `Vouchers â€” ${selectedEmployer.name || ''}` : 'All Vouchers'}
                  {' '}({selectedEmployer ? vouchers.length : 'Select employer to filter'})
                </Text>
                {!selectedEmployer && <Text style={s.infoText}>Select an employer to view their vouchers</Text>}
                {vouchers.map((v: any) => (
                  <View key={v.id} style={s.card}>
                    <View style={s.cardRow}>
                      <View style={[s.voucherIcon, { backgroundColor: v.color || '#3b82f6' }]}>
                        <MaterialCommunityIcons name="ticket-percent" size={18} color="#fff" />
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text style={s.cardTitle}>{v.name}</Text>
                        <Text style={s.cardSub}>{v.employee_name || v.employee_id} Â· {v.category}</Text>
                        <Text style={s.cardMeta}>Expires: {v.expiry || '-'}</Text>
                      </View>
                      <View style={{ alignItems: 'flex-end' }}>
                        <Text style={s.cardAmount}>â‚¹{(v.balance || 0).toLocaleString()}</Text>
                        <Text style={s.cardSub}>of â‚¹{(v.total || 0).toLocaleString()}</Text>
                      </View>
                    </View>
                  </View>
                ))}
              </View>
            )}

            {/* SETTINGS */}
            {activeTab === 'settings' && (
              <View>
                <Text style={s.sectionTitle}>Platform Settings</Text>
                <View style={[s.infoCard, { backgroundColor: selectedEmployer ? '#eff6ff' : '#f0fdf4' }]}>
                  <Ionicons name={selectedEmployer ? 'business' : 'globe'} size={18} color={selectedEmployer ? '#2563eb' : '#16a34a'} />
                  <View style={{ flex: 1 }}>
                    <Text style={s.infoCardTitle}>{selectedEmployer ? `Settings for: ${selectedEmployer.name}` : 'Global Platform Settings'}</Text>
                    <Text style={s.infoCardSub}>{selectedEmployer ? 'Applies only to this employer' : 'Select an employer above for employer-specific settings'}</Text>
                  </View>
                </View>
                {loadingSettings ? <ActivityIndicator size="large" color="#1a1a1a" style={{ marginTop: 20 }} /> : (
                  <View style={{ gap: 12 }}>
                    <View style={s.settingsCard}>
                      <Text style={s.settingsSubtitle}>Early Salary Fee Slabs</Text>
                      <Text style={s.settingsDesc}>Platform fees based on advance amount ranges</Text>
                      {platformSettings.fee_slabs?.length > 0 ? (
                        <View style={{ marginBottom: 12 }}>
                          <Text style={{ fontSize: 12, fontWeight: '600', color: '#64748b', marginBottom: 6 }}>Current Slabs ({platformSettings.fee_slabs.length})</Text>
                          {platformSettings.fee_slabs.map((slab: any, index: number) => (
                            <View key={index} style={s.slabRow}>
                              <View style={{ flex: 1 }}>
                                <Text style={s.slabRange}>â‚¹{slab.min_amount?.toLocaleString('en-IN')} â€“ â‚¹{slab.max_amount?.toLocaleString('en-IN')}</Text>
                                <Text style={s.slabFee}>Fee: â‚¹{slab.fee?.toLocaleString('en-IN')}</Text>
                              </View>
                              <TouchableOpacity onPress={() => handleRemoveSlab(index)} style={{ padding: 6 }}>
                                <Ionicons name="trash-outline" size={16} color="#dc2626" />
                              </TouchableOpacity>
                            </View>
                          ))}
                        </View>
                      ) : (
                        <View style={{ backgroundColor: '#fef3c7', padding: 10, borderRadius: 8, marginBottom: 12 }}>
                          <Text style={{ fontSize: 12, color: '#d97706' }}>No fee slabs configured.</Text>
                        </View>
                      )}
                      <View style={s.addSlabSection}>
                        <Text style={s.addSlabTitle}>Add New Slab</Text>
                        {[
                          { key: 'min_amount', label: 'Min Amount (â‚¹)', placeholder: '0' },
                          { key: 'max_amount', label: 'Max Amount (â‚¹)', placeholder: '25000' },
                          { key: 'fee', label: 'Platform Fee (â‚¹)', placeholder: '499' },
                        ].map(f => (
                          <View key={f.key} style={{ marginBottom: 8 }}>
                            <Text style={s.formLabel}>{f.label}</Text>
                            <TextInput style={s.formInput} placeholder={f.placeholder} placeholderTextColor="#94a3b8"
                              keyboardType="numeric" value={(newSlab as any)[f.key]} onChangeText={v => setNewSlab({ ...newSlab, [f.key]: v })} />
                          </View>
                        ))}
                        <TouchableOpacity style={s.addSlabBtn} onPress={handleAddSlab}>
                          <Ionicons name="add-circle" size={16} color="#16a34a" />
                          <Text style={s.addSlabBtnText}>Add Slab</Text>
                        </TouchableOpacity>
                      </View>
                    </View>

                    <View style={s.settingsCard}>
                      <Text style={s.settingsSubtitle}>Salary Advance Limits</Text>
                      <Text style={s.settingsDesc}>Maximum limits for early salary advances</Text>
                      {[
                        { key: 'max_salary_percentage', label: 'Max Salary Percentage (%)', hint: 'e.g. 50 = 50%', placeholder: '50' },
                        { key: 'min_early_salary_amount', label: 'Min Early Salary Amount (â‚¹)', hint: '', placeholder: '1000' },
                        { key: 'max_early_salary_amount', label: 'Max Early Salary Amount (â‚¹)', hint: '', placeholder: '100000' },
                      ].map(f => (
                        <View key={f.key} style={s.formGroup}>
                          <Text style={s.formLabel}>{f.label}</Text>
                          <TextInput style={s.formInput} placeholder={f.placeholder} placeholderTextColor="#94a3b8" keyboardType="numeric"
                            value={String(platformSettings[f.key] || '')}
                            onChangeText={v => setPlatformSettings({ ...platformSettings, [f.key]: parseFloat(v) || 0 })} />
                          {!!f.hint && <Text style={s.formHint}>{f.hint}</Text>}
                        </View>
                      ))}
                    </View>

                    <View style={s.settingsCard}>
                      <Text style={s.settingsSubtitle}>Withdrawal Limits</Text>
                      <Text style={s.settingsDesc}>Max withdrawals per employee per month</Text>
                      <View style={s.formGroup}>
                        <Text style={s.formLabel}>Max Withdrawals Per Month</Text>
                        <TextInput style={s.formInput} placeholder="2" placeholderTextColor="#94a3b8" keyboardType="numeric"
                          value={String(platformSettings.max_withdrawals_per_month || '')}
                          onChangeText={v => setPlatformSettings({ ...platformSettings, max_withdrawals_per_month: parseInt(v) || 0 })} />
                      </View>
                    </View>

                    <TouchableOpacity style={s.saveBtn} onPress={handleSaveSettings} data-testid="save-settings-btn">
                      <Ionicons name="save" size={16} color="#fff" />
                      <Text style={s.saveBtnText}>Save All Settings</Text>
                    </TouchableOpacity>
                  </View>
                )}
              </View>
            )}

          </ScrollView>
        )}
      </View>

      {/* EMPLOYER PICKER MODAL */}
      <Modal visible={showEmployerPicker} transparent animationType="slide">
        <View style={s.modalOverlay}>
          <View style={s.modalContent}>
            <View style={s.modalHeader}>
              <Text style={s.modalTitle}>Select Employer</Text>
              <TouchableOpacity onPress={() => setShowEmployerPicker(false)}><Ionicons name="close" size={22} color="#0f172a" /></TouchableOpacity>
            </View>
            <View style={s.searchBox}>
              <Ionicons name="search" size={16} color="#94a3b8" />
              <TextInput style={s.searchInput} placeholder="Search employer..." placeholderTextColor="#94a3b8"
                value={searchQuery} onChangeText={setSearchQuery} />
            </View>
            <ScrollView style={{ maxHeight: 380 }}>
              <TouchableOpacity style={s.pickerItem} onPress={clearFilter}>
                <MaterialCommunityIcons name="select-all" size={18} color="#64748b" />
                <Text style={s.pickerText}>Show All (No Filter)</Text>
              </TouchableOpacity>
              {filteredEmployers.map(emp => (
                <TouchableOpacity key={emp.id} style={[s.pickerItem, selectedEmployer?.id === emp.id && s.pickerItemActive]}
                  onPress={() => selectEmployer(emp)}>
                  <View style={s.avatar}><Text style={s.avatarText}>{(emp.name || 'E')[0]}</Text></View>
                  <View style={{ flex: 1 }}>
                    <Text style={s.pickerTitle}>{emp.name || emp.email || 'Unknown'}</Text>
                    <Text style={s.pickerSub}>{emp.employee_count || 0} employees{emp.company_name ? ` Â· ${emp.company_name}` : ''}</Text>
                  </View>
                  {selectedEmployer?.id === emp.id && <Ionicons name="checkmark-circle" size={20} color="#16a34a" />}
                </TouchableOpacity>
              ))}
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* ADD EMPLOYER MODAL */}
      <Modal visible={showAddEmployer} transparent animationType="slide">
        <View style={s.modalOverlay}>
          <View style={s.modalContent}>
            <View style={s.modalHeader}>
              <Text style={s.modalTitle}>Add New Employer</Text>
              <TouchableOpacity onPress={() => setShowAddEmployer(false)}><Ionicons name="close" size={22} color="#0f172a" /></TouchableOpacity>
            </View>
            <ScrollView>
              {[
                { key: 'name', label: 'Full Name *', placeholder: 'Employer name' },
                { key: 'email', label: 'Email / User ID *', placeholder: 'Login email' },
                { key: 'mobile', label: 'Mobile', placeholder: '9876543210' },
                { key: 'password', label: 'Password *', placeholder: 'Min 6 characters', secure: true },
                { key: 'company_name', label: 'Company Name', placeholder: 'Company' },
              ].map(f => (
                <View key={f.key} style={s.formGroup}>
                  <Text style={s.formLabel}>{f.label}</Text>
                  <TextInput style={s.formInput} placeholder={f.placeholder} placeholderTextColor="#94a3b8"
                    value={(empForm as any)[f.key]} onChangeText={v => setEmpForm({ ...empForm, [f.key]: v })}
                    secureTextEntry={f.secure} data-testid={`employer-form-${f.key}`} />
                </View>
              ))}
              <TouchableOpacity style={s.submitBtn} onPress={handleAddEmployer} data-testid="submit-add-employer">
                <Text style={s.submitBtnText}>Create Employer</Text>
              </TouchableOpacity>
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* EDIT EMPLOYEE MODAL */}
      <Modal visible={showEditEmployee} transparent animationType="slide">
        <View style={s.modalOverlay}>
          <View style={[s.modalContent, { maxHeight: '90%' }]}>
            <View style={s.modalHeader}>
              <Text style={s.modalTitle}>Edit Employee</Text>
              <TouchableOpacity onPress={() => setShowEditEmployee(false)}><Ionicons name="close" size={22} color="#0f172a" /></TouchableOpacity>
            </View>
            <ScrollView style={{ flex: 1 }} showsVerticalScrollIndicator>
              {[
                { key: 'name', label: 'Full Name', placeholder: 'Employee name' },
                { key: 'email', label: 'Email', placeholder: 'Login email' },
                { key: 'mobile', label: 'Mobile', placeholder: '9876543210' },
                { key: 'monthly_salary', label: 'Monthly Salary (â‚¹)', placeholder: '50000', kb: 'numeric' },
                { key: 'designation', label: 'Designation', placeholder: 'e.g. Engineer' },
                { key: 'department', label: 'Department', placeholder: 'e.g. Tech' },
                { key: 'joining_date', label: 'Joining Date', placeholder: 'YYYY-MM-DD' },
              ].map(f => (
                <View key={f.key} style={s.formGroup}>
                  <Text style={s.formLabel}>{f.label}</Text>
                  <TextInput style={s.formInput} placeholder={f.placeholder} placeholderTextColor="#94a3b8"
                    value={(editForm as any)[f.key]} onChangeText={v => setEditForm({ ...editForm, [f.key]: v })}
                    keyboardType={f.kb as any || 'default'} />
                </View>
              ))}
              <View style={{ backgroundColor: '#f0f9ff', padding: 12, borderRadius: 8, marginTop: 4 }}>
                <Text style={{ fontSize: 13, fontWeight: '600', color: '#0369a1', marginBottom: 8 }}>Bank Details</Text>
                {[
                  { key: 'bank_name', label: 'Bank Name', placeholder: 'e.g. HDFC Bank' },
                  { key: 'bank_account', label: 'Account Number', placeholder: 'Account number', kb: 'numeric' },
                  { key: 'ifsc_code', label: 'IFSC Code', placeholder: 'e.g. HDFC0001234' },
                ].map(f => (
                  <View key={f.key} style={{ marginBottom: 8 }}>
                    <Text style={[s.formLabel, { fontSize: 12 }]}>{f.label}</Text>
                    <TextInput style={s.formInput} placeholder={f.placeholder} placeholderTextColor="#94a3b8"
                      value={(editForm as any)[f.key]} onChangeText={v => setEditForm({ ...editForm, [f.key]: v })}
                      keyboardType={f.kb as any || 'default'} />
                  </View>
                ))}
              </View>
              <TouchableOpacity style={s.submitBtn} onPress={handleEditEmployee}>
                <Text style={s.submitBtnText}>Save Changes</Text>
              </TouchableOpacity>
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* ADD EMPLOYEE MODAL */}
      <Modal visible={showAddEmployee} transparent animationType="slide">
        <View style={s.modalOverlay}>
          <View style={[s.modalContent, { maxHeight: '90%' }]}>
            <View style={s.modalHeader}>
              <Text style={s.modalTitle}>Add Employee</Text>
              <TouchableOpacity onPress={() => setShowAddEmployee(false)}><Ionicons name="close" size={22} color="#0f172a" /></TouchableOpacity>
            </View>
            <ScrollView style={{ flex: 1 }} showsVerticalScrollIndicator>
              <View style={s.formGroup}>
                <Text style={s.formLabel}>Employer *</Text>
                <TouchableOpacity style={s.formSelect} onPress={() => setShowEmployerPicker(true)}>
                  <Text style={employeeForm.employer_id ? s.formSelectText : s.formSelectPlaceholder}>
                    {employeeForm.employer_id ? (employers.find(e => e.id === employeeForm.employer_id)?.name || 'Selected') : 'Select Employer'}
                  </Text>
                  <Ionicons name="chevron-down" size={16} color="#94a3b8" />
                </TouchableOpacity>
              </View>
              {[
                { key: 'name', label: 'Full Name *', placeholder: 'Employee name' },
                { key: 'email', label: 'Email / User ID *', placeholder: 'Login email' },
                { key: 'mobile', label: 'Mobile', placeholder: '9876543210' },
                { key: 'password', label: 'Password *', placeholder: 'Min 6 characters', secure: true },
                { key: 'monthly_salary', label: 'Monthly Salary *', placeholder: '50000', kb: 'numeric' },
                { key: 'designation', label: 'Designation', placeholder: 'e.g. Engineer' },
                { key: 'department', label: 'Department', placeholder: 'e.g. Tech' },
              ].map(f => (
                <View key={f.key} style={s.formGroup}>
                  <Text style={s.formLabel}>{f.label}</Text>
                  <TextInput style={s.formInput} placeholder={f.placeholder} placeholderTextColor="#94a3b8"
                    value={(employeeForm as any)[f.key]} onChangeText={v => setEmployeeForm({ ...employeeForm, [f.key]: v })}
                    secureTextEntry={f.secure} keyboardType={f.kb as any || 'default'} />
                </View>
              ))}
              <View style={s.formGroup}>
                <Text style={s.formLabel}>Joining Date *</Text>
                <TouchableOpacity style={s.formSelect} onPress={() => setShowJoiningDatePicker(true)}>
                  <Ionicons name="calendar-outline" size={16} color="#94a3b8" />
                  <Text style={employeeForm.joining_date ? s.formSelectText : s.formSelectPlaceholder}>
                    {employeeForm.joining_date || 'Select Date'}
                  </Text>
                </TouchableOpacity>
              </View>
              <View style={{ backgroundColor: '#f0f9ff', padding: 12, borderRadius: 8, marginTop: 4 }}>
                <Text style={{ fontSize: 13, fontWeight: '600', color: '#0369a1', marginBottom: 8 }}>Bank Details (Optional)</Text>
                {[
                  { key: 'bank_name', label: 'Bank Name', placeholder: 'e.g. HDFC Bank' },
                  { key: 'bank_account', label: 'Account Number', placeholder: 'Account number', kb: 'numeric' },
                  { key: 'ifsc_code', label: 'IFSC Code', placeholder: 'e.g. HDFC0001234' },
                ].map(f => (
                  <View key={f.key} style={{ marginBottom: 8 }}>
                    <Text style={[s.formLabel, { fontSize: 12 }]}>{f.label}</Text>
                    <TextInput style={s.formInput} placeholder={f.placeholder} placeholderTextColor="#94a3b8"
                      value={(employeeForm as any)[f.key]} onChangeText={v => setEmployeeForm({ ...employeeForm, [f.key]: v })}
                      keyboardType={f.kb as any || 'default'} />
                  </View>
                ))}
              </View>
              <TouchableOpacity style={s.submitBtn} onPress={handleAddEmployee} data-testid="submit-add-employee">
                <Text style={s.submitBtnText}>Add Employee</Text>
              </TouchableOpacity>

              <Modal visible={showJoiningDatePicker} transparent animationType="fade">
                <View style={s.modalOverlay}>
                  <View style={[s.modalContent, { maxHeight: '90%' }]}>
                    <View style={s.modalHeader}>
                      <Text style={s.modalTitle}>Select Joining Date</Text>
                      <TouchableOpacity onPress={() => { setShowJoiningDatePicker(false); setShowYearPicker(false); }}>
                        <Ionicons name="close" size={22} color="#0f172a" />
                      </TouchableOpacity>
                    </View>
                    <TouchableOpacity
                      style={{ backgroundColor: '#1a1a1a', paddingHorizontal: 16, paddingVertical: 12, borderRadius: 10, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, marginBottom: 12 }}
                      onPress={() => setShowYearPicker(!showYearPicker)}
                    >
                      <Ionicons name="calendar" size={18} color="#fff" />
                      <Text style={{ fontSize: 16, fontWeight: '700', color: '#fff' }}>
                        {showYearPicker ? 'Back to Calendar' : `Jump to Year: ${calendarYear}`}
                      </Text>
                      <Ionicons name={showYearPicker ? 'arrow-back' : 'chevron-down'} size={18} color="#fff" />
                    </TouchableOpacity>
                    {showYearPicker ? (
                      <ScrollView style={{ flex: 1 }} showsVerticalScrollIndicator>
                        <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 8, padding: 8 }}>
                          {Array.from({ length: 50 }, (_, i) => new Date().getFullYear() - i).map(year => (
                            <TouchableOpacity key={year}
                              style={{ paddingHorizontal: 16, paddingVertical: 12, borderRadius: 8, backgroundColor: year === calendarYear ? '#1a1a1a' : '#f1f5f9', minWidth: 72, alignItems: 'center' }}
                              onPress={() => { setCalendarYear(year); setShowYearPicker(false); }}>
                              <Text style={{ fontSize: 15, fontWeight: '600', color: year === calendarYear ? '#fff' : '#0f172a' }}>{year}</Text>
                            </TouchableOpacity>
                          ))}
                        </View>
                      </ScrollView>
                    ) : (
                      <Calendar
                        key={`${calendarYear}-${calendarMonth}`}
                        current={`${calendarYear}-${String(calendarMonth).padStart(2, '0')}-01`}
                        onDayPress={(day: any) => { setEmployeeForm({ ...employeeForm, joining_date: day.dateString }); setShowJoiningDatePicker(false); setShowYearPicker(false); }}
                        onMonthChange={(month: any) => { setCalendarYear(month.year); setCalendarMonth(month.month); }}
                        markedDates={employeeForm.joining_date ? { [employeeForm.joining_date]: { selected: true, selectedColor: '#1a1a1a' } } : {}}
                        maxDate={new Date().toISOString().split('T')[0]}
                        theme={{ backgroundColor: '#fff', calendarBackground: '#fff', textSectionTitleColor: '#64748b', selectedDayBackgroundColor: '#1a1a1a', selectedDayTextColor: '#fff', todayTextColor: '#2563eb', dayTextColor: '#0f172a', arrowColor: '#0f172a', monthTextColor: '#0f172a' }}
                      />
                    )}
                  </View>
                </View>
              </Modal>
            </ScrollView>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, flexDirection: 'row', backgroundColor: '#f1f5f9' },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  loadingText: { fontSize: 13, color: '#64748b', marginTop: 8 },

  // Sidebar
  sidebar: { width: 196, backgroundColor: '#fff', borderRightWidth: 1, borderRightColor: '#e5e7eb', paddingHorizontal: 12, paddingVertical: 16, flexDirection: 'column' },
  sideBrand: { paddingBottom: 14, marginBottom: 12, borderBottomWidth: 1, borderBottomColor: '#f1f5f9' },
  sideTitle: { fontSize: 18, fontWeight: '800', color: '#0f172a' },
  sideSub: { fontSize: 11, color: '#94a3b8', marginTop: 3 },
  menuLabel: { fontSize: 10, fontWeight: '800', color: '#cbd5e1', textTransform: 'uppercase', letterSpacing: 1, marginBottom: 6, paddingHorizontal: 8 },
  menuItem: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 10, paddingVertical: 9, borderRadius: 8, marginBottom: 2, gap: 8 },
  menuItemActive: { backgroundColor: '#111827' },
  menuItemText: { fontSize: 13, fontWeight: '600', color: '#64748b' },
  menuItemTextActive: { color: '#fff' },
  signoutBtn: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 10, paddingVertical: 9, borderRadius: 8, backgroundColor: '#fff1f2', gap: 8 },
  signoutText: { fontSize: 13, fontWeight: '700', color: '#dc2626' },

  // Main
  main: { flex: 1, flexDirection: 'column' },
  topBar: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#fff', borderBottomWidth: 1, borderBottomColor: '#e5e7eb', paddingHorizontal: 16, paddingVertical: 10, gap: 8 },
  filterPill: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#f8fafc', paddingHorizontal: 12, paddingVertical: 7, borderRadius: 8, borderWidth: 1, borderColor: '#e5e7eb', gap: 6, maxWidth: 240 },
  filterPillActive: { backgroundColor: '#111827', borderColor: '#111827' },
  filterPillText: { fontSize: 13, fontWeight: '600', color: '#64748b', maxWidth: 160 },
  topBtn: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#111827', paddingHorizontal: 12, paddingVertical: 7, borderRadius: 8, gap: 6 },
  topBtnText: { fontSize: 12, fontWeight: '700', color: '#fff' },

  // Scroll content
  scroll: { flex: 1 },
  scrollInner: { padding: 16, paddingBottom: 32 },

  // Stats
  statsRow: { flexDirection: 'row', gap: 10, marginBottom: 10 },
  statCard: { flex: 1, borderRadius: 12, padding: 14, alignItems: 'flex-start' },
  statNum: { fontSize: 22, fontWeight: '800', color: '#0f172a', marginBottom: 3 },
  statLabel: { fontSize: 11, color: '#64748b', fontWeight: '600' },

  // Section
  sectionTitle: { fontSize: 16, fontWeight: '800', color: '#0f172a', marginBottom: 10 },
  sectionHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 },
  infoText: { fontSize: 12, color: '#94a3b8', marginBottom: 12 },

  // Cards
  card: { backgroundColor: '#fff', borderRadius: 12, padding: 12, marginBottom: 8, borderWidth: 1, borderColor: '#e5e7eb' },
  cardSelected: { borderColor: '#111827', borderWidth: 2 },
  cardRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  cardTitle: { fontSize: 13, fontWeight: '700', color: '#0f172a' },
  cardSub: { fontSize: 11, color: '#64748b', marginTop: 1 },
  cardMeta: { fontSize: 10, color: '#94a3b8', marginTop: 1 },
  cardAmount: { fontSize: 15, fontWeight: '700', color: '#0f172a', marginTop: 2 },
  cardActions: { flexDirection: 'row', justifyContent: 'flex-end', paddingTop: 8, borderTopWidth: 1, borderTopColor: '#f1f5f9', marginTop: 8 },
  deleteBtnRow: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 8, paddingVertical: 4 },
  deleteBtnText: { fontSize: 11, color: '#dc2626', fontWeight: '600' },

  // Avatars
  avatar: { width: 36, height: 36, borderRadius: 18, backgroundColor: '#1a1a1a', justifyContent: 'center', alignItems: 'center' },
  avatarText: { fontSize: 14, fontWeight: '700', color: '#fff' },
  voucherIcon: { width: 36, height: 36, borderRadius: 8, justifyContent: 'center', alignItems: 'center' },
  statMini: { alignItems: 'center', paddingHorizontal: 6 },
  statMiniNum: { fontSize: 14, fontWeight: '700', color: '#0f172a' },
  statMiniLabel: { fontSize: 9, color: '#94a3b8' },

  // Badges & actions
  badge: { paddingHorizontal: 7, paddingVertical: 3, borderRadius: 8 },
  badgeText: { fontSize: 9, fontWeight: '700' },
  actionRow: { flexDirection: 'row', gap: 6, marginTop: 8, paddingTop: 8, borderTopWidth: 1, borderTopColor: '#f1f5f9' },
  actionBtn: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 10, paddingVertical: 5, borderRadius: 6, gap: 4 },
  actionBtnText: { fontSize: 11, fontWeight: '700', color: '#fff' },

  // Buttons
  addBtn: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#111827', paddingHorizontal: 12, paddingVertical: 8, borderRadius: 8, gap: 6 },
  addBtnText: { fontSize: 12, fontWeight: '700', color: '#fff' },
  pdfBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', backgroundColor: '#2563eb', paddingVertical: 11, borderRadius: 10, marginTop: 12, gap: 6 },
  pdfBtnText: { fontSize: 13, fontWeight: '600', color: '#fff' },

  // Search
  searchBox: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#fff', borderRadius: 8, borderWidth: 1, borderColor: '#e5e7eb', paddingHorizontal: 10, marginBottom: 10, gap: 6 },
  searchInput: { flex: 1, paddingVertical: 9, fontSize: 13, color: '#0f172a' },

  // Modals
  modalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end' },
  modalContent: { backgroundColor: '#fff', borderTopLeftRadius: 20, borderTopRightRadius: 20, padding: 20, maxHeight: '85%', flex: 1 },
  modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 },
  modalTitle: { fontSize: 17, fontWeight: '700', color: '#0f172a' },

  // Forms
  formGroup: { marginBottom: 12 },
  formLabel: { fontSize: 12, fontWeight: '600', color: '#374151', marginBottom: 5 },
  formInput: { backgroundColor: '#f8fafc', borderRadius: 8, borderWidth: 1, borderColor: '#e5e7eb', paddingHorizontal: 12, paddingVertical: 10, fontSize: 13, color: '#0f172a' },
  formSelect: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', backgroundColor: '#f8fafc', borderRadius: 8, borderWidth: 1, borderColor: '#e5e7eb', paddingHorizontal: 12, paddingVertical: 12, gap: 8 },
  formSelectText: { fontSize: 13, color: '#0f172a', flex: 1 },
  formSelectPlaceholder: { fontSize: 13, color: '#94a3b8', flex: 1 },
  formHint: { fontSize: 10, color: '#94a3b8', marginTop: 3 },
  submitBtn: { backgroundColor: '#1a1a1a', paddingVertical: 13, borderRadius: 10, alignItems: 'center', marginTop: 8, marginBottom: 16 },
  submitBtnText: { fontSize: 14, fontWeight: '700', color: '#fff' },

  // Picker
  pickerItem: { flexDirection: 'row', alignItems: 'center', paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: '#f1f5f9', gap: 10 },
  pickerItemActive: { backgroundColor: '#f0fdf4' },
  pickerTitle: { fontSize: 13, fontWeight: '600', color: '#0f172a' },
  pickerSub: { fontSize: 11, color: '#64748b' },
  pickerText: { fontSize: 13, color: '#64748b' },

  // Settings
  infoCard: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, padding: 12, borderRadius: 10, marginBottom: 12 },
  infoCardTitle: { fontSize: 13, fontWeight: '700', color: '#0f172a' },
  infoCardSub: { fontSize: 11, color: '#64748b', marginTop: 2 },
  settingsCard: { backgroundColor: '#fff', borderRadius: 12, padding: 16, borderWidth: 1, borderColor: '#e5e7eb' },
  settingsSubtitle: { fontSize: 14, fontWeight: '700', color: '#0f172a', marginBottom: 3 },
  settingsDesc: { fontSize: 12, color: '#64748b', marginBottom: 14 },
  saveBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', backgroundColor: '#16a34a', paddingVertical: 12, borderRadius: 10, gap: 6 },
  saveBtnText: { fontSize: 14, fontWeight: '700', color: '#fff' },
  slabRow: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#f8fafc', padding: 10, borderRadius: 8, marginBottom: 6 },
  slabRange: { fontSize: 13, fontWeight: '600', color: '#0f172a' },
  slabFee: { fontSize: 12, color: '#16a34a', marginTop: 1 },
  addSlabSection: { marginTop: 12, paddingTop: 12, borderTopWidth: 1, borderTopColor: '#e5e7eb' },
  addSlabTitle: { fontSize: 13, fontWeight: '600', color: '#0f172a', marginBottom: 8 },
  addSlabBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', backgroundColor: '#f0fdf4', paddingVertical: 9, borderRadius: 8, borderWidth: 1, borderColor: '#16a34a', gap: 5 },
  addSlabBtnText: { fontSize: 13, fontWeight: '600', color: '#16a34a' },
});
