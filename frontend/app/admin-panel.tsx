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
const showAlert = (t: string, m: string) => { Platform.OS === 'web' ? window.alert(`${t}\n${m}`) : Alert.alert(t, m); };

type Tab = 'overview' | 'employers' | 'employees' | 'expenses' | 'salary' | 'vouchers' | 'settings';

export default function AdminPanel() {
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [activeTab, setActiveTab] = useState<Tab>('overview');
  const [searchQuery, setSearchQuery] = useState('');

  // Employer filter
  const [employers, setEmployers] = useState<any[]>([]);
  const [selectedEmployer, setSelectedEmployer] = useState<any>(null);
  const [employerData, setEmployerData] = useState<any>(null);
  const [loadingData, setLoadingData] = useState(false);

  // All data (unfiltered)
  const [allUsers, setAllUsers] = useState<any[]>([]);

  // Modals
  const [showAddEmployer, setShowAddEmployer] = useState(false);
  const [showAddEmployee, setShowAddEmployee] = useState(false);
  const [showEmployerPicker, setShowEmployerPicker] = useState(false);
  const [showJoiningDatePicker, setShowJoiningDatePicker] = useState(false);
  const [calendarYear, setCalendarYear] = useState(new Date().getFullYear());
  const [calendarMonth, setCalendarMonth] = useState(new Date().getMonth() + 1);
  const [showYearPicker, setShowYearPicker] = useState(false);

  // Forms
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

  // --- Add Employer ---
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

  // --- Add Employee under Employer ---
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

  // --- Delete User ---
  const handleDeleteUser = async (userId: string) => {
    const confirmDelete = () => {
      if (Platform.OS === 'web') {
        return window.confirm('Are you sure you want to delete this employee? This action cannot be undone.');
      }
      return new Promise((resolve) => {
        Alert.alert(
          'Confirm Delete',
          'Are you sure you want to delete this employee? This action cannot be undone.',
          [
            { text: 'Cancel', style: 'cancel', onPress: () => resolve(false) },
            { text: 'Delete', style: 'destructive', onPress: () => resolve(true) }
          ]
        );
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

  // --- Approve Actions ---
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

  // --- Settings ---
  const loadSettings = async () => {
    setLoadingSettings(true);
    try {
      // Load settings for selected employer, or global settings if none selected
      const url = selectedEmployer 
        ? `${BACKEND_URL}/api/admin/platform-settings?employer_id=${selectedEmployer.id}`
        : `${BACKEND_URL}/api/admin/platform-settings`;
      const res = await axios.get(url);
      if (res.data.settings) {
        setPlatformSettings(res.data.settings);
      }
    } catch (e) { console.error(e); }
    finally { setLoadingSettings(false); }
  };

  const handleSaveSettings = async () => {
    try {
      // Save settings for selected employer, or global settings if none selected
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
      showAlert('Error', 'Please fill all slab fields');
      return;
    }
    try {
      // Add slab for selected employer, or global if none selected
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
      // Remove slab for selected employer, or global if none selected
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

  // --- Delete Employer ---
  const handleDeleteEmployer = async (employerId: string) => {
    const confirmDelete = () => {
      if (Platform.OS === 'web') {
        return window.confirm('Are you sure you want to delete this employer? This will also delete all associated employees, expenses, vouchers and salary requests. This action cannot be undone.');
      }
      return new Promise((resolve) => {
        Alert.alert(
          'Confirm Delete',
          'Are you sure you want to delete this employer? This will also delete all associated employees, expenses, vouchers and salary requests. This action cannot be undone.',
          [
            { text: 'Cancel', style: 'cancel', onPress: () => resolve(false) },
            { text: 'Delete', style: 'destructive', onPress: () => resolve(true) }
          ]
        );
      });
    };
    
    const confirmed = await confirmDelete();
    if (confirmed) {
      try {
        const res = await axios.delete(`${BACKEND_URL}/api/admin/employers/delete/${employerId}`);
        if (res.data.success) {
          showAlert('Success', 'Employer deleted');
          loadInitialData();
          if (selectedEmployer?.id === employerId) {
            clearFilter();
          }
        }
      } catch (e: any) { showAlert('Error', e.response?.data?.detail || 'Failed to delete employer'); }
    }
  };

  // Generate employer-wise PDF report
  const generateEmployerPDF = async () => {
    if (!selectedEmployer) {
      showAlert('Error', 'Please select an employer first');
      return;
    }
    
    const employerName = selectedEmployer.name || selectedEmployer.company_name || 'Unknown';
    const totalSalary = salaryRequests.reduce((sum: number, r: any) => sum + (r.disbursed_amount || 0), 0);
    const totalExpenses = expenses.reduce((sum: number, e: any) => sum + (e.status === 'approved' ? (e.amount || 0) : 0), 0);
    const totalVouchers = vouchers.reduce((sum: number, v: any) => sum + (v.total || 0), 0);
    
    const salaryRows = salaryRequests.map((r: any) => `
      <tr>
        <td style="padding: 8px; border-bottom: 1px solid #eee;">${r.request_date ? new Date(r.request_date).toLocaleDateString() : '-'}</td>
        <td style="padding: 8px; border-bottom: 1px solid #eee;">${r.employee_name || r.employee_id}</td>
        <td style="padding: 8px; border-bottom: 1px solid #eee;">₹${(r.advance_amount || 0).toLocaleString()}</td>
        <td style="padding: 8px; border-bottom: 1px solid #eee;">₹${r.platform_fee || 0}</td>
        <td style="padding: 8px; border-bottom: 1px solid #eee;">₹${(r.disbursed_amount || 0).toLocaleString()}</td>
        <td style="padding: 8px; border-bottom: 1px solid #eee;"><span style="background: ${r.status === 'approved' || r.status === 'disbursed' ? '#dcfce7' : r.status === 'pending' ? '#fef3c7' : '#fee2e2'}; padding: 3px 8px; border-radius: 4px;">${r.status}</span></td>
      </tr>
    `).join('');
    
    const expenseRows = expenses.map((e: any) => `
      <tr>
        <td style="padding: 8px; border-bottom: 1px solid #eee;">${e.submitted_at ? new Date(e.submitted_at).toLocaleDateString() : '-'}</td>
        <td style="padding: 8px; border-bottom: 1px solid #eee;">${e.employee_name || e.employee_id}</td>
        <td style="padding: 8px; border-bottom: 1px solid #eee;">${e.category || '-'}</td>
        <td style="padding: 8px; border-bottom: 1px solid #eee;">₹${(e.amount || 0).toLocaleString()}</td>
        <td style="padding: 8px; border-bottom: 1px solid #eee;">${e.description || '-'}</td>
        <td style="padding: 8px; border-bottom: 1px solid #eee;"><span style="background: ${e.status === 'approved' ? '#dcfce7' : e.status === 'pending' ? '#fef3c7' : '#fee2e2'}; padding: 3px 8px; border-radius: 4px;">${e.status}</span></td>
      </tr>
    `).join('');
    
    const voucherRows = vouchers.map((v: any) => `
      <tr>
        <td style="padding: 8px; border-bottom: 1px solid #eee;">${v.name || '-'}</td>
        <td style="padding: 8px; border-bottom: 1px solid #eee;">${v.employee_name || v.employee_id}</td>
        <td style="padding: 8px; border-bottom: 1px solid #eee;">${v.category || '-'}</td>
        <td style="padding: 8px; border-bottom: 1px solid #eee;">₹${(v.total || 0).toLocaleString()}</td>
        <td style="padding: 8px; border-bottom: 1px solid #eee;">₹${(v.balance || 0).toLocaleString()}</td>
        <td style="padding: 8px; border-bottom: 1px solid #eee;">${v.expiry || '-'}</td>
      </tr>
    `).join('');
    
    const html = `
      <!DOCTYPE html>
      <html>
      <head>
        <meta charset="UTF-8">
        <style>
          body { font-family: Arial, sans-serif; padding: 30px; color: #333; }
          .header { margin-bottom: 25px; border-bottom: 2px solid #0f172a; padding-bottom: 15px; }
          .header h1 { margin: 0; color: #0f172a; font-size: 22px; }
          .header p { margin: 5px 0; color: #666; font-size: 14px; }
          .summary { display: flex; gap: 15px; margin-bottom: 25px; }
          .summary-card { flex: 1; background: #f8fafc; padding: 15px; border-radius: 8px; text-align: center; }
          .summary-value { font-size: 20px; font-weight: bold; color: #0f172a; }
          .summary-label { font-size: 12px; color: #666; margin-top: 4px; }
          .section { margin-bottom: 25px; }
          .section h2 { font-size: 16px; color: #0f172a; margin-bottom: 10px; border-bottom: 1px solid #e5e7eb; padding-bottom: 8px; }
          table { width: 100%; border-collapse: collapse; font-size: 12px; }
          th { background: #f8fafc; padding: 10px 8px; text-align: left; border-bottom: 2px solid #e5e7eb; color: #64748b; }
          .generated { font-size: 11px; color: #999; margin-top: 25px; text-align: center; }
        </style>
      </head>
      <body>
        <div class="header">
          <h1>Employer Report - ${employerName}</h1>
          <p>Email: ${selectedEmployer.email || '-'} | Company: ${selectedEmployer.company_name || '-'}</p>
        </div>
        
        <div class="summary">
          <div class="summary-card">
            <div class="summary-value">${employees.length}</div>
            <div class="summary-label">Employees</div>
          </div>
          <div class="summary-card">
            <div class="summary-value">₹${totalSalary.toLocaleString()}</div>
            <div class="summary-label">Salary Disbursed</div>
          </div>
          <div class="summary-card">
            <div class="summary-value">₹${totalExpenses.toLocaleString()}</div>
            <div class="summary-label">Expenses Approved</div>
          </div>
          <div class="summary-card">
            <div class="summary-value">₹${totalVouchers.toLocaleString()}</div>
            <div class="summary-label">Vouchers Issued</div>
          </div>
        </div>
        
        <div class="section">
          <h2>Early Salary Requests (${salaryRequests.length})</h2>
          <table>
            <thead><tr><th>Date</th><th>Employee</th><th>Amount</th><th>Fee</th><th>Net</th><th>Status</th></tr></thead>
            <tbody>${salaryRows || '<tr><td colspan="6" style="text-align:center;padding:20px;color:#999;">No records</td></tr>'}</tbody>
          </table>
        </div>
        
        <div class="section">
          <h2>Expenses (${expenses.length})</h2>
          <table>
            <thead><tr><th>Date</th><th>Employee</th><th>Category</th><th>Amount</th><th>Description</th><th>Status</th></tr></thead>
            <tbody>${expenseRows || '<tr><td colspan="6" style="text-align:center;padding:20px;color:#999;">No records</td></tr>'}</tbody>
          </table>
        </div>
        
        <div class="section">
          <h2>Vouchers (${vouchers.length})</h2>
          <table>
            <thead><tr><th>Name</th><th>Employee</th><th>Category</th><th>Total</th><th>Balance</th><th>Expiry</th></tr></thead>
            <tbody>${voucherRows || '<tr><td colspan="6" style="text-align:center;padding:20px;color:#999;">No records</td></tr>'}</tbody>
          </table>
        </div>
        
        <p class="generated">Generated on ${new Date().toLocaleString()}</p>
      </body>
      </html>
    `;
    
    try {
      if (Platform.OS === 'web') {
        const printWindow = window.open('', '_blank');
        if (printWindow) {
          printWindow.document.write(html);
          printWindow.document.close();
          printWindow.print();
        }
      } else {
        await Print.printAsync({ html });
      }
      showAlert('Success', 'Employer PDF report generated');
    } catch (e) {
      console.error(e);
      showAlert('Error', 'Failed to generate PDF');
    }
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
      <View style={s.layout}>

        {/* ── Vertical Sidebar ── */}
        <View style={s.sidebar}>
          {/* Brand */}
          <View style={s.sidebarBrand}>
            <View style={s.brandIcon}>
              <MaterialCommunityIcons name="shield-crown" size={22} color="#fff" />
            </View>
            <Text style={s.brandText}>Admin</Text>
          </View>

          {/* Employer Filter */}
          <TouchableOpacity style={[s.sideFilterBtn, selectedEmployer && s.sideFilterBtnActive]} onPress={() => setShowEmployerPicker(true)} data-testid="employer-filter-btn">
            <MaterialCommunityIcons name="domain" size={16} color={selectedEmployer ? '#fff' : '#94a3b8'} />
            <Text style={[s.sideFilterText, selectedEmployer && { color: '#fff' }]} numberOfLines={1}>
              {selectedEmployer ? (selectedEmployer.name || selectedEmployer.email) : 'All Employers'}
            </Text>
            {selectedEmployer
              ? <TouchableOpacity onPress={clearFilter}><Ionicons name="close-circle" size={16} color="#fff" /></TouchableOpacity>
              : <Ionicons name="chevron-down" size={14} color="#94a3b8" />}
          </TouchableOpacity>

          {/* Nav Items */}
          <ScrollView style={{ flex: 1 }} showsVerticalScrollIndicator={false}>
            {tabs.map(t => (
              <TouchableOpacity key={t.key} style={[s.navItem, activeTab === t.key && s.navItemActive]}
                onPress={() => setActiveTab(t.key)} data-testid={`admin-tab-${t.key}`}>
                <MaterialCommunityIcons name={t.icon as any} size={20} color={activeTab === t.key ? '#fff' : '#94a3b8'} />
                <Text style={[s.navLabel, activeTab === t.key && s.navLabelActive]}>{t.label}</Text>
              </TouchableOpacity>
            ))}
          </ScrollView>

          {/* Logout */}
          <TouchableOpacity style={s.sideLogout} onPress={handleLogout} data-testid="admin-logout-btn">
            <Ionicons name="log-out-outline" size={20} color="#dc2626" />
            <Text style={s.sideLogoutText}>Logout</Text>
          </TouchableOpacity>
        </View>

        {/* ── Main Area ── */}
        <View style={s.main}>
          {/* Top header */}
          <View style={s.header}>
            <View>
              <Text style={s.headerTitle}>{tabs.find(t => t.key === activeTab)?.label || 'Overview'}</Text>
              <Text style={s.headerSub}>{selectedEmployer ? `Filtered: ${selectedEmployer.name || selectedEmployer.email}` : 'All Employers'}</Text>
            </View>
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <TouchableOpacity style={s.addBtn} onPress={() => setShowAddEmployee(true)}>
                <Ionicons name="person-add" size={16} color="#fff" />
                <Text style={s.addBtnText}>Add Employee</Text>
              </TouchableOpacity>
              <TouchableOpacity style={[s.addBtn, { backgroundColor: '#16a34a' }]} onPress={() => setShowAddEmployer(true)}>
                <Ionicons name="business" size={16} color="#fff" />
                <Text style={s.addBtnText}>Add Employer</Text>
              </TouchableOpacity>
            </View>
          </View>

      {loadingData ? (
        <View style={s.center}><ActivityIndicator size="large" color="#1a1a1a" /><Text style={s.loadingText}>Loading employer data...</Text></View>
      ) : (
      <ScrollView style={s.content} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); loadInitialData(); if (selectedEmployer) selectEmployer(selectedEmployer); }} />}>

        {/* OVERVIEW */}
        {activeTab === 'overview' && (
          <View>
            {!selectedEmployer ? (
              <View>
                <Text style={s.infoText}>Select an employer from the filter above to view detailed analytics</Text>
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
                {/* Employer Summary Table */}
                <Text style={s.sectionTitle}>Employer Summary</Text>
                {employers.map(emp => (
                  <View key={emp.id} style={s.card}>
                    <TouchableOpacity onPress={() => selectEmployer(emp)} style={s.cardRow}>
                      <View style={s.avatar}><Text style={s.avatarText}>{(emp.name || emp.email || 'E')[0]}</Text></View>
                      <View style={{ flex: 1 }}>
                        <Text style={s.cardTitle}>{emp.name || emp.email || 'Unknown'}</Text>
                        <Text style={s.cardSub}>{emp.company_name || emp.email || '-'}</Text>
                      </View>
                      <View style={s.statMini}>
                        <Text style={s.statMiniNum}>{emp.employee_count || 0}</Text>
                        <Text style={s.statMiniLabel}>Emp</Text>
                      </View>
                      <View style={s.statMini}>
                        <Text style={s.statMiniNum}>{emp.voucher_count || 0}</Text>
                        <Text style={s.statMiniLabel}>Vch</Text>
                      </View>
                      <Ionicons name="chevron-forward" size={18} color="#94a3b8" />
                    </TouchableOpacity>
                    <View style={s.cardActions}>
                      <TouchableOpacity onPress={() => handleDeleteEmployer(emp.id)} style={s.deleteBtn}>
                        <Ionicons name="trash-outline" size={18} color="#dc2626" />
                        <Text style={{ color: '#dc2626', fontSize: 12, marginLeft: 4 }}>Delete</Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                ))}
              </View>
            ) : (
              <View>
                <Text style={s.sectionTitle}>Analytics - {selectedEmployer.name || selectedEmployer.email}</Text>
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
                    <Text style={s.statNum}>₹{((analytics?.total_salary_disbursed || 0) / 1000).toFixed(0)}K</Text>
                    <Text style={s.statLabel}>Disbursed</Text>
                  </View>
                </View>
                <View style={s.statsRow}>
                  <View style={[s.statCard, { backgroundColor: '#fce7f3' }]}>
                    <Text style={s.statNum}>{analytics?.total_vouchers || 0}</Text>
                    <Text style={s.statLabel}>Vouchers</Text>
                  </View>
                  <View style={[s.statCard, { backgroundColor: '#e0e7ff' }]}>
                    <Text style={s.statNum}>₹{((analytics?.total_expenses_approved || 0) / 1000).toFixed(0)}K</Text>
                    <Text style={s.statLabel}>Exp. Approved</Text>
                  </View>
                  <View style={[s.statCard, { backgroundColor: '#ecfdf5' }]}>
                    <Text style={s.statNum}>₹{((analytics?.total_voucher_issued || 0) / 1000).toFixed(0)}K</Text>
                    <Text style={s.statLabel}>Vch. Issued</Text>
                  </View>
                </View>
                
                {/* Download PDF Report Button */}
                <TouchableOpacity style={s.pdfBtn} onPress={generateEmployerPDF} data-testid="download-employer-pdf">
                  <Ionicons name="download-outline" size={18} color="#fff" />
                  <Text style={s.pdfBtnText}>Download Employer Report (PDF)</Text>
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
                <Ionicons name="add" size={18} color="#fff" /><Text style={s.addBtnText}>Add Employer</Text>
              </TouchableOpacity>
            </View>
            {/* Search */}
            <View style={s.searchBox}>
              <Ionicons name="search" size={18} color="#94a3b8" />
              <TextInput style={s.searchInput} placeholder="Search employers..." placeholderTextColor="#94a3b8"
                value={searchQuery} onChangeText={setSearchQuery} data-testid="employer-search" />
            </View>
            {filteredEmployers.map(emp => (
              <View key={emp.id} style={[s.card, selectedEmployer?.id === emp.id && s.cardSelected]}>
                <TouchableOpacity 
                  style={s.cardRow}
                  onPress={() => selectEmployer(emp)}
                  activeOpacity={0.7}
                >
                  <View style={s.avatar}><Text style={s.avatarText}>{(emp.name || 'E')[0]}</Text></View>
                  <View style={{ flex: 1 }}>
                    <Text style={s.cardTitle}>{emp.name || 'Unknown'}</Text>
                    <Text style={s.cardSub}>{emp.email} {emp.company_name ? `| ${emp.company_name}` : ''}</Text>
                    <Text style={s.cardMeta}>{emp.employee_count || 0} employees | {emp.voucher_count || 0} vouchers | {emp.salary_request_count || 0} salary requests</Text>
                  </View>
                  <Ionicons name="chevron-forward" size={18} color="#94a3b8" />
                </TouchableOpacity>
                <View style={s.cardActions}>
                  <TouchableOpacity 
                    onPress={() => handleDeleteEmployer(emp.id)} 
                    style={s.deleteBtn}
                    data-testid={`delete-employer-${emp.id}`}
                  >
                    <Ionicons name="trash-outline" size={18} color="#dc2626" />
                    <Text style={{ color: '#dc2626', fontSize: 12, marginLeft: 4 }}>Delete</Text>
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
                {selectedEmployer ? `Employees of ${selectedEmployer.name || selectedEmployer.email}` : 'All Employees'}
                {' '}({selectedEmployer ? employees.length : allUsers.filter(u => u.role === 'employee').length})
              </Text>
              <TouchableOpacity style={s.addBtn} onPress={() => {
                if (selectedEmployer) setEmployeeForm({ ...employeeForm, employer_id: selectedEmployer.id });
                setShowAddEmployee(true);
              }} data-testid="add-employee-btn">
                <Ionicons name="add" size={18} color="#fff" /><Text style={s.addBtnText}>Add Employee</Text>
              </TouchableOpacity>
            </View>
            {!selectedEmployer && <Text style={s.infoText}>Select an employer from filter to view employer-specific employees</Text>}
            {(selectedEmployer ? employees : allUsers.filter(u => u.role === 'employee')).map((emp: any) => (
              <View key={emp.id} style={s.card}>
                <View style={s.cardRow}>
                  <View style={s.avatar}><Text style={s.avatarText}>{(emp.name || 'E')[0]}</Text></View>
                  <View style={{ flex: 1 }}>
                    <Text style={s.cardTitle}>{emp.name || 'Unknown'}</Text>
                    <Text style={s.cardSub}>{emp.email || '-'} | {emp.mobile || '-'}</Text>
                    <Text style={s.cardMeta}>{emp.designation || ''} {emp.department ? `| ${emp.department}` : ''}{emp.monthly_salary ? ` | ₹${emp.monthly_salary.toLocaleString()}` : ''}</Text>
                    {emp.employer_name && <Text style={s.cardMeta}>Employer: {emp.employer_name}</Text>}
                  </View>
                  <TouchableOpacity onPress={() => handleDeleteUser(emp.id)} style={s.deleteBtn}>
                    <Ionicons name="trash-outline" size={18} color="#dc2626" />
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
              {selectedEmployer ? `Expenses - ${selectedEmployer.name || ''}` : 'All Expenses'}
              {' '}({selectedEmployer ? expenses.length : 'Select employer to filter'})
            </Text>
            {!selectedEmployer && <Text style={s.infoText}>Select an employer to view their employees' expenses</Text>}
            {expenses.map((exp: any) => (
              <View key={exp.id} style={s.card}>
                <View style={s.cardRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={s.cardTitle}>{exp.employee_name || 'Unknown'}</Text>
                    <Text style={s.cardSub}>{exp.category} - {exp.description}</Text>
                    <Text style={s.cardAmount}>₹{(exp.amount || 0).toLocaleString()}</Text>
                  </View>
                  <View style={[s.badge, { backgroundColor: getStatusStyle(exp.status).bg }]}>
                    <Text style={[s.badgeText, { color: getStatusStyle(exp.status).text }]}>{(exp.status || '').toUpperCase()}</Text>
                  </View>
                </View>
                {exp.status === 'pending' && (
                  <View style={s.actionRow}>
                    <TouchableOpacity style={[s.actionSmall, { backgroundColor: '#16a34a' }]} onPress={() => handleExpenseAction(exp.id, 'approved')}>
                      <Ionicons name="checkmark" size={14} color="#fff" /><Text style={s.actionSmallText}>Approve</Text>
                    </TouchableOpacity>
                    <TouchableOpacity style={[s.actionSmall, { backgroundColor: '#dc2626' }]} onPress={() => handleExpenseAction(exp.id, 'rejected')}>
                      <Ionicons name="close" size={14} color="#fff" /><Text style={s.actionSmallText}>Reject</Text>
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
              {selectedEmployer ? `Early Salary - ${selectedEmployer.name || ''}` : 'All Early Salary Requests'}
              {' '}({selectedEmployer ? salaryRequests.length : 'Select employer to filter'})
            </Text>
            {!selectedEmployer && <Text style={s.infoText}>Select an employer to view their salary requests</Text>}
            {salaryRequests.map((req: any) => (
              <View key={req.id} style={s.card}>
                <View style={s.cardRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={s.cardTitle}>{req.employee_name || req.employee_id}</Text>
                    <Text style={s.cardAmount}>₹{(req.advance_amount || 0).toLocaleString()}</Text>
                    <Text style={s.cardSub}>Fee: ₹{req.platform_fee || 0} | Net: ₹{(req.disbursed_amount || 0).toLocaleString()}</Text>
                    <Text style={s.cardDate}>{req.request_date ? new Date(req.request_date).toLocaleDateString() : '-'}</Text>
                  </View>
                  <View style={[s.badge, { backgroundColor: getStatusStyle(req.status).bg }]}>
                    <Text style={[s.badgeText, { color: getStatusStyle(req.status).text }]}>{(req.status || '').toUpperCase()}</Text>
                  </View>
                </View>
                {(req.status === 'pending' || req.status === 'approved') && (
                  <View style={s.actionRow}>
                    {req.status === 'pending' && (
                      <TouchableOpacity style={[s.actionSmall, { backgroundColor: '#16a34a' }]} onPress={() => handleSalaryAction(req.id, 'approved')}>
                        <Ionicons name="checkmark" size={14} color="#fff" /><Text style={s.actionSmallText}>Approve</Text>
                      </TouchableOpacity>
                    )}
                    {req.status === 'approved' && (
                      <TouchableOpacity style={[s.actionSmall, { backgroundColor: '#2563eb' }]} onPress={() => handleSalaryAction(req.id, 'disbursed')}>
                        <Text style={s.actionSmallText}>Disburse</Text>
                      </TouchableOpacity>
                    )}
                    <TouchableOpacity style={[s.actionSmall, { backgroundColor: '#dc2626' }]} onPress={() => handleSalaryAction(req.id, 'rejected')}>
                      <Ionicons name="close" size={14} color="#fff" /><Text style={s.actionSmallText}>Reject</Text>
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
              {selectedEmployer ? `Vouchers - ${selectedEmployer.name || ''}` : 'All Vouchers'}
              {' '}({selectedEmployer ? vouchers.length : 'Select employer to filter'})
            </Text>
            {!selectedEmployer && <Text style={s.infoText}>Select an employer to view their vouchers</Text>}
            {vouchers.map((v: any) => (
              <View key={v.id} style={s.card}>
                <View style={s.cardRow}>
                  <View style={[s.voucherIcon, { backgroundColor: v.color || '#3b82f6' }]}>
                    <MaterialCommunityIcons name="ticket-percent" size={20} color="#fff" />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={s.cardTitle}>{v.name}</Text>
                    <Text style={s.cardSub}>{v.employee_name || v.employee_id} | {v.category}</Text>
                    <Text style={s.cardDate}>Expires: {v.expiry || '-'}</Text>
                  </View>
                  <View style={{ alignItems: 'flex-end' }}>
                    <Text style={s.cardAmount}>₹{(v.balance || 0).toLocaleString()}</Text>
                    <Text style={s.cardSub}>of ₹{(v.total || 0).toLocaleString()}</Text>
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
            
            {/* Employer Selection Info */}
            <View style={[s.card, { backgroundColor: selectedEmployer ? '#eff6ff' : '#f0fdf4', marginBottom: 16 }]}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <Ionicons name={selectedEmployer ? 'business' : 'globe'} size={20} color={selectedEmployer ? '#2563eb' : '#16a34a'} />
                <View style={{ flex: 1 }}>
                  <Text style={{ fontSize: 14, fontWeight: '600', color: '#0f172a' }}>
                    {selectedEmployer ? `Settings for: ${selectedEmployer.name}` : 'Global Platform Settings'}
                  </Text>
                  <Text style={{ fontSize: 12, color: '#64748b' }}>
                    {selectedEmployer 
                      ? 'These settings apply only to this employer' 
                      : 'Select an employer above to configure employer-specific settings'}
                  </Text>
                </View>
              </View>
            </View>
            
            {loadingSettings ? (
              <ActivityIndicator size="large" color="#1a1a1a" />
            ) : (
              <View>
                {/* Fee Slabs Section */}
                <View style={s.settingsCard}>
                  <Text style={s.settingsSubtitle}>Early Salary Fee Slabs</Text>
                  <Text style={s.settingsDesc}>Configure platform fees based on advance amount ranges</Text>
                  
                  {/* Existing Slabs Preview */}
                  {platformSettings.fee_slabs && platformSettings.fee_slabs.length > 0 ? (
                    <View style={{ marginBottom: 16 }}>
                      <Text style={{ fontSize: 13, fontWeight: '600', color: '#0f172a', marginBottom: 8 }}>
                        Current Fee Slabs ({platformSettings.fee_slabs.length})
                      </Text>
                      {platformSettings.fee_slabs.map((slab: any, index: number) => (
                        <View key={index} style={s.slabRow}>
                          <View style={s.slabInfo}>
                            <Text style={s.slabRange}>₹{slab.min_amount?.toLocaleString('en-IN')} - ₹{slab.max_amount?.toLocaleString('en-IN')}</Text>
                            <Text style={s.slabFee}>Fee: ₹{slab.fee?.toLocaleString('en-IN')}</Text>
                          </View>
                          <TouchableOpacity style={s.slabDeleteBtn} onPress={() => handleRemoveSlab(index)}>
                            <Ionicons name="trash-outline" size={18} color="#dc2626" />
                          </TouchableOpacity>
                        </View>
                      ))}
                    </View>
                  ) : (
                    <View style={{ backgroundColor: '#fef3c7', padding: 12, borderRadius: 8, marginBottom: 16 }}>
                      <Text style={{ fontSize: 13, color: '#d97706' }}>No fee slabs configured. Add slabs below.</Text>
                    </View>
                  )}
                  
                  {/* Add New Slab */}
                  <View style={s.addSlabSection}>
                    <Text style={s.addSlabTitle}>Add New Fee Slab</Text>
                    <View style={{ marginBottom: 12 }}>
                      <View style={{ marginBottom: 8 }}>
                        <Text style={{ fontSize: 12, color: '#64748b', marginBottom: 4 }}>Minimum Amount (₹)</Text>
                        <TextInput style={s.formInput} placeholder="e.g. 0" placeholderTextColor="#94a3b8"
                          keyboardType="numeric" value={newSlab.min_amount} onChangeText={v => setNewSlab({ ...newSlab, min_amount: v })} />
                      </View>
                      <View style={{ marginBottom: 8 }}>
                        <Text style={{ fontSize: 12, color: '#64748b', marginBottom: 4 }}>Maximum Amount (₹)</Text>
                        <TextInput style={s.formInput} placeholder="e.g. 25000" placeholderTextColor="#94a3b8"
                          keyboardType="numeric" value={newSlab.max_amount} onChangeText={v => setNewSlab({ ...newSlab, max_amount: v })} />
                      </View>
                      <View style={{ marginBottom: 8 }}>
                        <Text style={{ fontSize: 12, color: '#64748b', marginBottom: 4 }}>Platform Fee (₹)</Text>
                        <TextInput style={s.formInput} placeholder="e.g. 499" placeholderTextColor="#94a3b8"
                          keyboardType="numeric" value={newSlab.fee} onChangeText={v => setNewSlab({ ...newSlab, fee: v })} />
                      </View>
                    </View>
                    <TouchableOpacity style={s.addSlabBtn} onPress={handleAddSlab}>
                      <Ionicons name="add-circle" size={18} color="#16a34a" />
                      <Text style={s.addSlabBtnText}>Add Slab</Text>
                    </TouchableOpacity>
                  </View>
                </View>

                {/* Limits Section */}
                <View style={s.settingsCard}>
                  <Text style={s.settingsSubtitle}>Salary Advance Limits</Text>
                  <Text style={s.settingsDesc}>Set maximum limits for early salary advances</Text>
                  
                  <View style={s.formGroup}>
                    <Text style={s.formLabel}>Max Salary Percentage (%)</Text>
                    <TextInput style={s.formInput} placeholder="e.g., 50" placeholderTextColor="#94a3b8" keyboardType="numeric"
                      value={String(platformSettings.max_salary_percentage || '')}
                      onChangeText={v => setPlatformSettings({ ...platformSettings, max_salary_percentage: parseFloat(v) || 0 })} />
                    <Text style={s.formHint}>Maximum percentage of salary allowed for advance (e.g., 50 = 50%)</Text>
                  </View>
                  
                  <View style={s.formGroup}>
                    <Text style={s.formLabel}>Min Early Salary Amount (₹)</Text>
                    <TextInput style={s.formInput} placeholder="e.g., 1000" placeholderTextColor="#94a3b8" keyboardType="numeric"
                      value={String(platformSettings.min_early_salary_amount || '')}
                      onChangeText={v => setPlatformSettings({ ...platformSettings, min_early_salary_amount: parseFloat(v) || 0 })} />
                  </View>
                  
                  <View style={s.formGroup}>
                    <Text style={s.formLabel}>Max Early Salary Amount (₹)</Text>
                    <TextInput style={s.formInput} placeholder="e.g., 100000" placeholderTextColor="#94a3b8" keyboardType="numeric"
                      value={String(platformSettings.max_early_salary_amount || '')}
                      onChangeText={v => setPlatformSettings({ ...platformSettings, max_early_salary_amount: parseFloat(v) || 0 })} />
                  </View>
                </View>

                {/* Withdrawal Limits Section */}
                <View style={s.settingsCard}>
                  <Text style={s.settingsSubtitle}>Withdrawal Limits</Text>
                  <Text style={s.settingsDesc}>Configure maximum withdrawals per employee</Text>
                  
                  <View style={s.formGroup}>
                    <Text style={s.formLabel}>Max Withdrawals Per Month</Text>
                    <TextInput style={s.formInput} placeholder="e.g., 2" placeholderTextColor="#94a3b8" keyboardType="numeric"
                      value={String(platformSettings.max_withdrawals_per_month || '')}
                      onChangeText={v => setPlatformSettings({ ...platformSettings, max_withdrawals_per_month: parseInt(v) || 0 })} />
                    <Text style={s.formHint}>Maximum number of withdrawals allowed per month per employee</Text>
                  </View>
                </View>
                
                <TouchableOpacity style={s.saveBtn} onPress={handleSaveSettings} data-testid="save-settings-btn">
                  <Ionicons name="save" size={18} color="#fff" />
                  <Text style={s.saveBtnText}>Save All Settings</Text>
                </TouchableOpacity>
              </View>
            )}
          </View>
        )}

        <View style={{ height: 40 }} />
      </ScrollView>
      )}
        </View>{/* end main */}
      </View>{/* end layout */}

      {/* EMPLOYER PICKER MODAL */}
      <Modal visible={showEmployerPicker} transparent animationType="slide">
        <View style={s.modalOverlay}>
          <View style={s.modalContent}>
            <View style={s.modalHeader}>
              <Text style={s.modalTitle}>Select Employer</Text>
              <TouchableOpacity onPress={() => setShowEmployerPicker(false)}><Ionicons name="close" size={24} color="#0f172a" /></TouchableOpacity>
            </View>
            <View style={s.searchBox}>
              <Ionicons name="search" size={18} color="#94a3b8" />
              <TextInput style={s.searchInput} placeholder="Search employer..." placeholderTextColor="#94a3b8"
                value={searchQuery} onChangeText={setSearchQuery} />
            </View>
            <ScrollView style={{ maxHeight: 400 }}>
              <TouchableOpacity style={s.pickerItem} onPress={clearFilter}>
                <MaterialCommunityIcons name="select-all" size={20} color="#64748b" />
                <Text style={s.pickerText}>Show All (No Filter)</Text>
              </TouchableOpacity>
              {filteredEmployers.map(emp => (
                <TouchableOpacity key={emp.id} style={[s.pickerItem, selectedEmployer?.id === emp.id && s.pickerItemActive]}
                  onPress={() => selectEmployer(emp)}>
                  <View style={s.avatar}><Text style={s.avatarText}>{(emp.name || 'E')[0]}</Text></View>
                  <View style={{ flex: 1 }}>
                    <Text style={s.pickerTitle}>{emp.name || emp.email || 'Unknown'}</Text>
                    <Text style={s.pickerSub}>{emp.employee_count || 0} employees | {emp.company_name || ''}</Text>
                  </View>
                  {selectedEmployer?.id === emp.id && <Ionicons name="checkmark-circle" size={22} color="#16a34a" />}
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
              <TouchableOpacity onPress={() => setShowAddEmployer(false)}><Ionicons name="close" size={24} color="#0f172a" /></TouchableOpacity>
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

      {/* ADD EMPLOYEE MODAL */}
      <Modal visible={showAddEmployee} transparent animationType="slide">
        <View style={s.modalOverlay}>
          <View style={[s.modalContent, { maxHeight: '90%' }]}>
            <View style={s.modalHeader}>
              <Text style={s.modalTitle}>Add Employee under Employer</Text>
              <TouchableOpacity onPress={() => setShowAddEmployee(false)}><Ionicons name="close" size={24} color="#0f172a" /></TouchableOpacity>
            </View>
            <ScrollView style={{ flex: 1 }} showsVerticalScrollIndicator={true}>
              <View style={s.formGroup}>
                <Text style={s.formLabel}>Employer *</Text>
                <TouchableOpacity style={s.formSelect} onPress={() => setShowEmployerPicker(true)}>
                  <Text style={employeeForm.employer_id ? s.formSelectText : s.formSelectPlaceholder}>
                    {employeeForm.employer_id ? (employers.find(e => e.id === employeeForm.employer_id)?.name || 'Selected') : 'Select Employer'}
                  </Text>
                  <Ionicons name="chevron-down" size={18} color="#94a3b8" />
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
              
              {/* Joining Date with Calendar Picker */}
              <View style={s.formGroup}>
                <Text style={s.formLabel}>Joining Date *</Text>
                <TouchableOpacity style={s.formSelect} onPress={() => setShowJoiningDatePicker(true)}>
                  <Ionicons name="calendar-outline" size={18} color="#94a3b8" />
                  <Text style={employeeForm.joining_date ? s.formSelectText : s.formSelectPlaceholder}>
                    {employeeForm.joining_date || 'Select Date'}
                  </Text>
                </TouchableOpacity>
              </View>
              
              {/* Bank Details Section */}
              <View style={{ backgroundColor: '#f0f9ff', padding: 12, borderRadius: 8, marginTop: 8 }}>
                <Text style={{ fontSize: 14, fontWeight: '600', color: '#0369a1', marginBottom: 8 }}>Bank Details (Optional)</Text>
                {[
                  { key: 'bank_name', label: 'Bank Name', placeholder: 'e.g. HDFC Bank' },
                  { key: 'bank_account', label: 'Account Number', placeholder: 'Account number', kb: 'numeric' },
                  { key: 'ifsc_code', label: 'IFSC Code', placeholder: 'e.g. HDFC0001234' },
                ].map(f => (
                  <View key={f.key} style={[s.formGroup, { marginBottom: 8 }]}>
                    <Text style={[s.formLabel, { fontSize: 12 }]}>{f.label}</Text>
                    <TextInput style={s.formInput} placeholder={f.placeholder} placeholderTextColor="#94a3b8"
                      value={(employeeForm as any)[f.key]} onChangeText={v => setEmployeeForm({ ...employeeForm, [f.key]: v })}
                      keyboardType={f.kb as any || 'default'} />
                  </View>
                ))}
              </View>
              
              <TouchableOpacity style={[s.submitBtn, { marginBottom: 16 }]} onPress={handleAddEmployee} data-testid="submit-add-employee">
                <Text style={s.submitBtnText}>Add Employee</Text>
              </TouchableOpacity>

              {/* Joining Date Picker Modal */}
              <Modal visible={showJoiningDatePicker} transparent animationType="fade">
                <View style={s.modalOverlay}>
                  <View style={[s.modalContent, { maxHeight: '90%' }]}>
                    <View style={s.modalHeader}>
                      <Text style={s.modalTitle}>Select Joining Date</Text>
                      <TouchableOpacity onPress={() => { setShowJoiningDatePicker(false); setShowYearPicker(false); }}>
                        <Ionicons name="close" size={24} color="#0f172a" />
                      </TouchableOpacity>
                    </View>
                    
                    {/* Big Year Selector Button */}
                    <TouchableOpacity 
                      style={{ 
                        backgroundColor: '#1a1a1a', 
                        paddingHorizontal: 20, 
                        paddingVertical: 14, 
                        borderRadius: 12, 
                        flexDirection: 'row', 
                        alignItems: 'center', 
                        justifyContent: 'center',
                        gap: 10,
                        marginBottom: 16,
                        marginTop: 8,
                      }}
                      onPress={() => setShowYearPicker(!showYearPicker)}
                    >
                      <Ionicons name="calendar" size={20} color="#fff" />
                      <Text style={{ fontSize: 18, fontWeight: '700', color: '#fff' }}>
                        {showYearPicker ? 'Back to Calendar' : `Jump to Year: ${calendarYear}`}
                      </Text>
                      <Ionicons name={showYearPicker ? "arrow-back" : "chevron-down"} size={20} color="#fff" />
                    </TouchableOpacity>
                    
                    {/* Year Picker Grid */}
                    {showYearPicker ? (
                      <ScrollView style={{ flex: 1 }} showsVerticalScrollIndicator={true}>
                        <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 10, padding: 12 }}>
                          {Array.from({ length: 50 }, (_, i) => new Date().getFullYear() - i).map(year => (
                            <TouchableOpacity
                              key={year}
                              style={{
                                paddingHorizontal: 18,
                                paddingVertical: 14,
                                borderRadius: 10,
                                backgroundColor: year === calendarYear ? '#1a1a1a' : '#f1f5f9',
                                minWidth: 80,
                                alignItems: 'center',
                              }}
                              onPress={() => {
                                setCalendarYear(year);
                                setShowYearPicker(false);
                              }}
                            >
                              <Text style={{ fontSize: 16, fontWeight: '600', color: year === calendarYear ? '#fff' : '#0f172a' }}>{year}</Text>
                            </TouchableOpacity>
                          ))}
                        </View>
                      </ScrollView>
                    ) : (
                      <Calendar
                        key={`${calendarYear}-${calendarMonth}`}
                        current={`${calendarYear}-${String(calendarMonth).padStart(2, '0')}-01`}
                        onDayPress={(day: any) => {
                          setEmployeeForm({ ...employeeForm, joining_date: day.dateString });
                          setShowJoiningDatePicker(false);
                          setShowYearPicker(false);
                        }}
                        onMonthChange={(month: any) => {
                          setCalendarYear(month.year);
                          setCalendarMonth(month.month);
                        }}
                        markedDates={employeeForm.joining_date ? { [employeeForm.joining_date]: { selected: true, selectedColor: '#1a1a1a' } } : {}}
                        maxDate={new Date().toISOString().split('T')[0]}
                        theme={{
                          backgroundColor: '#fff',
                          calendarBackground: '#fff',
                          textSectionTitleColor: '#64748b',
                          selectedDayBackgroundColor: '#1a1a1a',
                          selectedDayTextColor: '#fff',
                          todayTextColor: '#2563eb',
                          dayTextColor: '#0f172a',
                          arrowColor: '#0f172a',
                          monthTextColor: '#0f172a',
                        }}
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
  container: { flex: 1, backgroundColor: '#f8fafc' },
  layout: { flex: 1, flexDirection: 'row' },

  // ── Sidebar ──
  sidebar: { width: 210, backgroundColor: '#0f172a', paddingTop: 16, paddingBottom: 16, flexDirection: 'column' },
  sidebarBrand: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16, marginBottom: 20 },
  brandIcon: { width: 36, height: 36, borderRadius: 10, backgroundColor: '#1e40af', justifyContent: 'center', alignItems: 'center' },
  brandText: { fontSize: 18, fontWeight: '800', color: '#fff', letterSpacing: 0.5 },
  sideFilterBtn: { flexDirection: 'row', alignItems: 'center', marginHorizontal: 12, marginBottom: 16, backgroundColor: '#1e293b', borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, gap: 8 },
  sideFilterBtnActive: { backgroundColor: '#2563eb' },
  sideFilterText: { flex: 1, fontSize: 12, fontWeight: '500', color: '#94a3b8' },
  navItem: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 12, marginHorizontal: 8, borderRadius: 10, marginBottom: 2 },
  navItemActive: { backgroundColor: '#1e293b' },
  navLabel: { fontSize: 14, fontWeight: '500', color: '#94a3b8' },
  navLabelActive: { color: '#fff', fontWeight: '600' },
  sideLogout: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16, paddingVertical: 12, marginHorizontal: 8, borderRadius: 10, marginTop: 8, borderTopWidth: 1, borderTopColor: '#1e293b' },
  sideLogoutText: { fontSize: 14, fontWeight: '500', color: '#dc2626' },

  // ── Main ──
  main: { flex: 1, flexDirection: 'column' },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 20, paddingVertical: 14, backgroundColor: '#fff', borderBottomWidth: 1, borderBottomColor: '#e5e7eb' },
  headerTitle: { fontSize: 18, fontWeight: '700', color: '#0f172a' },
  headerSub: { fontSize: 12, color: '#64748b', marginTop: 2 },
  content: { flex: 1, padding: 16 },

  center: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  loadingText: { fontSize: 14, color: '#64748b', marginTop: 12 },
  infoText: { fontSize: 13, color: '#94a3b8', marginBottom: 16, fontStyle: 'italic' },
  statsRow: { flexDirection: 'row', gap: 8, marginBottom: 10 },
  statCard: { flex: 1, borderRadius: 12, padding: 12, alignItems: 'center' },
  statNum: { fontSize: 20, fontWeight: '700', color: '#0f172a', marginTop: 2 },
  statLabel: { fontSize: 10, color: '#64748b', marginTop: 2, textAlign: 'center' },
  sectionTitle: { fontSize: 15, fontWeight: '700', color: '#0f172a', marginBottom: 10 },
  sectionHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 },
  card: { backgroundColor: '#fff', borderRadius: 12, padding: 14, marginBottom: 8, borderWidth: 1, borderColor: '#e5e7eb' },
  cardSelected: { borderColor: '#1a1a1a', borderWidth: 2 },
  cardRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  cardTitle: { fontSize: 14, fontWeight: '600', color: '#0f172a' },
  cardSub: { fontSize: 12, color: '#64748b', marginTop: 2 },
  cardMeta: { fontSize: 11, color: '#94a3b8', marginTop: 2 },
  cardAmount: { fontSize: 16, fontWeight: '700', color: '#0f172a', marginTop: 2 },
  cardDate: { fontSize: 11, color: '#94a3b8', marginTop: 2 },
  avatar: { width: 40, height: 40, borderRadius: 20, backgroundColor: '#1a1a1a', justifyContent: 'center', alignItems: 'center' },
  avatarText: { fontSize: 16, fontWeight: '700', color: '#fff' },
  voucherIcon: { width: 40, height: 40, borderRadius: 10, justifyContent: 'center', alignItems: 'center' },
  statMini: { alignItems: 'center', paddingHorizontal: 8 },
  statMiniNum: { fontSize: 16, fontWeight: '700', color: '#0f172a' },
  statMiniLabel: { fontSize: 10, color: '#94a3b8' },
  badge: { paddingHorizontal: 8, paddingVertical: 4, borderRadius: 10 },
  badgeText: { fontSize: 10, fontWeight: '600' },
  actionRow: { flexDirection: 'row', gap: 8, marginTop: 10, paddingTop: 10, borderTopWidth: 1, borderTopColor: '#f1f5f9' },
  actionSmall: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, paddingVertical: 6, borderRadius: 8, gap: 4 },
  actionSmallText: { fontSize: 12, fontWeight: '600', color: '#fff' },
  addBtn: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#1a1a1a', paddingHorizontal: 12, paddingVertical: 8, borderRadius: 8, gap: 4 },
  addBtnText: { fontSize: 12, fontWeight: '600', color: '#fff' },
  deleteBtn: { padding: 8 },
  searchBox: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#fff', borderRadius: 10, borderWidth: 1, borderColor: '#e5e7eb', paddingHorizontal: 12, marginBottom: 12, gap: 8 },
  searchInput: { flex: 1, paddingVertical: 10, fontSize: 14, color: '#0f172a' },
  // Modals
  modalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end' },
  modalContent: { backgroundColor: '#fff', borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 24, maxHeight: '85%', flex: 1 },
  modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 },
  modalTitle: { fontSize: 18, fontWeight: '700', color: '#0f172a' },
  formGroup: { marginBottom: 14 },
  formLabel: { fontSize: 13, fontWeight: '600', color: '#0f172a', marginBottom: 6 },
  formInput: { backgroundColor: '#f8fafc', borderRadius: 10, borderWidth: 1, borderColor: '#e5e7eb', paddingHorizontal: 14, paddingVertical: 12, fontSize: 14, color: '#0f172a' },
  formSelect: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', backgroundColor: '#f8fafc', borderRadius: 10, borderWidth: 1, borderColor: '#e5e7eb', paddingHorizontal: 14, paddingVertical: 14 },
  formSelectText: { fontSize: 14, color: '#0f172a' },
  formSelectPlaceholder: { fontSize: 14, color: '#94a3b8' },
  submitBtn: { backgroundColor: '#1a1a1a', paddingVertical: 14, borderRadius: 12, alignItems: 'center', marginTop: 8, marginBottom: 16 },
  submitBtnText: { fontSize: 15, fontWeight: '700', color: '#fff' },
  pickerItem: { flexDirection: 'row', alignItems: 'center', paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: '#f1f5f9', gap: 12 },
  pickerItemActive: { backgroundColor: '#f0fdf4' },
  pickerTitle: { fontSize: 14, fontWeight: '600', color: '#0f172a' },
  pickerSub: { fontSize: 12, color: '#64748b' },
  pickerText: { fontSize: 14, color: '#64748b' },
  // Settings styles
  settingsCard: { backgroundColor: '#fff', borderRadius: 16, padding: 20, borderWidth: 1, borderColor: '#e5e7eb' },
  settingsSubtitle: { fontSize: 16, fontWeight: '700', color: '#0f172a', marginBottom: 4 },
  settingsDesc: { fontSize: 13, color: '#64748b', marginBottom: 20 },
  formHint: { fontSize: 11, color: '#94a3b8', marginTop: 4 },
  saveBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', backgroundColor: '#16a34a', paddingVertical: 14, borderRadius: 12, marginTop: 12, gap: 8 },
  saveBtnText: { fontSize: 15, fontWeight: '700', color: '#fff' },
  // Fee Slab styles
  slabRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: '#f8fafc', padding: 12, borderRadius: 8, marginBottom: 8 },
  slabInfo: { flex: 1 },
  slabRange: { fontSize: 14, fontWeight: '600', color: '#0f172a' },
  slabFee: { fontSize: 13, color: '#16a34a', marginTop: 2 },
  slabDeleteBtn: { padding: 8 },
  addSlabSection: { marginTop: 16, paddingTop: 16, borderTopWidth: 1, borderTopColor: '#e5e7eb' },
  addSlabTitle: { fontSize: 14, fontWeight: '600', color: '#0f172a', marginBottom: 10 },
  addSlabRow: { flexDirection: 'row', gap: 8, marginBottom: 12 },
  addSlabBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', backgroundColor: '#f0fdf4', paddingVertical: 10, borderRadius: 8, borderWidth: 1, borderColor: '#16a34a', gap: 6 },
  addSlabBtnText: { fontSize: 14, fontWeight: '600', color: '#16a34a' },
  // PDF Button
  pdfBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', backgroundColor: '#2563eb', paddingVertical: 14, borderRadius: 12, marginTop: 16, gap: 8 },
  pdfBtnText: { fontSize: 14, fontWeight: '600', color: '#fff' },
  cardActions: { flexDirection: 'row', justifyContent: 'flex-end', paddingTop: 10, borderTopWidth: 1, borderTopColor: '#f1f5f9', marginTop: 10 },
});
