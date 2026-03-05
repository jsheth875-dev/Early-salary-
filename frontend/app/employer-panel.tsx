import React, { useState, useEffect } from 'react';
import {
  View, Text, StyleSheet, ScrollView, TouchableOpacity, SafeAreaView,
  ActivityIndicator, RefreshControl, Modal, TextInput, Platform, Alert, FlatList,
} from 'react-native';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { router } from 'expo-router';
import AsyncStorage from '@react-native-async-storage/async-storage';
import axios from 'axios';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import * as FileSystem from 'expo-file-system/legacy';
import * as DocumentPicker from 'expo-document-picker';
import { Calendar } from 'react-native-calendars';

const BACKEND_URL = process.env.EXPO_PUBLIC_BACKEND_URL;
const showAlert = (title: string, message: string) => {
  if (Platform.OS === 'web') { window.alert(`${title}\n${message}`); }
  else { Alert.alert(title, message); }
};

type Tab = 'dashboard' | 'employees' | 'expenses' | 'salary' | 'vouchers' | 'withdrawals' | 'reports';

export default function EmployerPanel() {
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [activeTab, setActiveTab] = useState<Tab>('dashboard');
  const [user, setUser] = useState<any>(null);

  // Data states
  const [employees, setEmployees] = useState<any[]>([]);
  const [expenses, setExpenses] = useState<any[]>([]);
  const [salaryRequests, setSalaryRequests] = useState<any[]>([]);
  const [vouchers, setVouchers] = useState<any[]>([]);
  const [withdrawals, setWithdrawals] = useState<any[]>([]);
  const [salaryReport, setSalaryReport] = useState<any>(null);
  const [voucherReport, setVoucherReport] = useState<any>(null);
  
  // Report filters
  const [selectedMonth, setSelectedMonth] = useState<string>(new Date().toISOString().slice(0, 7));
  const [selectedEmployeeFilter, setSelectedEmployeeFilter] = useState<string>('all');
  const [showMonthPicker, setShowMonthPicker] = useState(false);
  const [showEmployeeFilterPicker, setShowEmployeeFilterPicker] = useState(false);

  // Date Picker states
  const [showJoiningDatePicker, setShowJoiningDatePicker] = useState(false);
  const [showVoucherExpiryPicker, setShowVoucherExpiryPicker] = useState(false);

  // Modals
  const [showAddEmployee, setShowAddEmployee] = useState(false);
  const [showEditEmployee, setShowEditEmployee] = useState(false);
  const [editingEmployee, setEditingEmployee] = useState<any>(null);
  const [showCreateVoucher, setShowCreateVoucher] = useState(false);
  const [showEmployeeDetail, setShowEmployeeDetail] = useState(false);
  const [selectedEmployee, setSelectedEmployee] = useState<any>(null);

  // Add Employee Form
  const [empForm, setEmpForm] = useState({ name: '', email: '', mobile: '', password: '', monthly_salary: '', designation: '', department: '', joining_date: '', bank_account: '', bank_name: '', ifsc_code: '', address: '' });

  // Create Voucher Form
  const [voucherForm, setVoucherForm] = useState({ employee_id: '', name: '', category: 'food', total: '', expiry: '', upi_id: '' });
  const [employeeSearchQuery, setEmployeeSearchQuery] = useState('');
  const [employeeDeptFilter, setEmployeeDeptFilter] = useState('');

  useEffect(() => {
    loadUser();
  }, []);

  const loadUser = async () => {
    const userData = await AsyncStorage.getItem('user');
    if (userData) setUser(JSON.parse(userData));
    loadData();
  };

  const loadData = async () => {
    try {
      const userData = await AsyncStorage.getItem('user');
      let employerId = '';
      if (userData) {
        const u = JSON.parse(userData);
        employerId = u?.id || '';
      }
      
      const [empRes, expRes, salRes, vchRes, wdRes] = await Promise.all([
        axios.get(`${BACKEND_URL}/api/employer/employees?employer_id=${employerId}`),
        axios.get(`${BACKEND_URL}/api/employer/expenses?employer_id=${employerId}`),
        axios.get(`${BACKEND_URL}/api/employer/early-salary?employer_id=${employerId}`),
        axios.get(`${BACKEND_URL}/api/employer/vouchers?employer_id=${employerId}`),
        axios.get(`${BACKEND_URL}/api/employer/withdrawals?employer_id=${employerId}`),
      ]);
      setEmployees(empRes.data.employees || []);
      setExpenses(expRes.data.expenses || []);
      setSalaryRequests(salRes.data.requests || []);
      setVouchers(vchRes.data.vouchers || []);
      setWithdrawals(wdRes.data.withdrawals || []);
    } catch (e) { console.error(e); }
    finally { setLoading(false); setRefreshing(false); }
  };

  const loadReports = async () => {
    try {
      const userData = await AsyncStorage.getItem('user');
      let employerId = '';
      if (userData) {
        const u = JSON.parse(userData);
        employerId = u?.id || '';
      }
      
      const [salRep, vchRep] = await Promise.all([
        axios.get(`${BACKEND_URL}/api/employer/reports/early-salary?employer_id=${employerId}`),
        axios.get(`${BACKEND_URL}/api/employer/reports/vouchers?employer_id=${employerId}`),
      ]);
      setSalaryReport(salRep.data);
      setVoucherReport(vchRep.data);
    } catch (e) { console.error(e); }
  };

  useEffect(() => { if (activeTab === 'reports') loadReports(); }, [activeTab]);

  // Get months list for filter
  const getMonthsList = () => {
    const months = [];
    const now = new Date();
    for (let i = 0; i < 12; i++) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      months.push({
        value: d.toISOString().slice(0, 7),
        label: d.toLocaleDateString('en-US', { month: 'long', year: 'numeric' })
      });
    }
    return months;
  };

  // Filter data by month and employee
  const getFilteredData = (data: any[], dateField: string) => {
    return data.filter(item => {
      const itemDate = item[dateField] ? new Date(item[dateField]).toISOString().slice(0, 7) : '';
      const monthMatch = selectedMonth === 'all' || itemDate === selectedMonth;
      const employeeMatch = selectedEmployeeFilter === 'all' || item.employee_id === selectedEmployeeFilter;
      return monthMatch && employeeMatch;
    });
  };

  // Generate Monthly PDF Report
  const generateMonthlyPDF = async (type: 'salary' | 'expense' | 'voucher') => {
    const monthLabel = selectedMonth === 'all' ? 'All Time' : 
      new Date(selectedMonth + '-01').toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
    const employeeLabel = selectedEmployeeFilter === 'all' ? 'All Employees' : 
      employees.find(e => e.employee_id === selectedEmployeeFilter)?.name || selectedEmployeeFilter;
    
    let title = '';
    let tableRows = '';
    let summary = '';
    
    if (type === 'salary') {
      title = 'Early Salary Report';
      const data = getFilteredData(salaryRequests, 'request_date');
      const totalAmount = data.reduce((sum, r) => sum + (r.advance_amount || 0), 0);
      const totalFee = data.reduce((sum, r) => sum + (r.platform_fee || 0), 0);
      const totalDisbursed = data.reduce((sum, r) => sum + (r.disbursed_amount || 0), 0);
      
      summary = `
        <div style="display: flex; gap: 20px; margin-bottom: 20px;">
          <div style="background: #f0fdf4; padding: 15px; border-radius: 8px; flex: 1;">
            <div style="font-size: 12px; color: #666;">Total Requests</div>
            <div style="font-size: 20px; font-weight: bold;">${data.length}</div>
          </div>
          <div style="background: #eff6ff; padding: 15px; border-radius: 8px; flex: 1;">
            <div style="font-size: 12px; color: #666;">Total Amount</div>
            <div style="font-size: 20px; font-weight: bold;">₹${totalAmount.toLocaleString()}</div>
          </div>
          <div style="background: #fef3c7; padding: 15px; border-radius: 8px; flex: 1;">
            <div style="font-size: 12px; color: #666;">Platform Fees</div>
            <div style="font-size: 20px; font-weight: bold;">₹${totalFee.toLocaleString()}</div>
          </div>
          <div style="background: #dcfce7; padding: 15px; border-radius: 8px; flex: 1;">
            <div style="font-size: 12px; color: #666;">Net Disbursed</div>
            <div style="font-size: 20px; font-weight: bold;">₹${totalDisbursed.toLocaleString()}</div>
          </div>
        </div>
      `;
      
      tableRows = data.map(r => `
        <tr>
          <td style="padding: 10px; border-bottom: 1px solid #eee;">${r.request_date ? new Date(r.request_date).toLocaleDateString() : '-'}</td>
          <td style="padding: 10px; border-bottom: 1px solid #eee;">${r.employee_name || r.employee_id}</td>
          <td style="padding: 10px; border-bottom: 1px solid #eee;">₹${(r.advance_amount || 0).toLocaleString()}</td>
          <td style="padding: 10px; border-bottom: 1px solid #eee;">₹${r.platform_fee || 0}</td>
          <td style="padding: 10px; border-bottom: 1px solid #eee;">₹${(r.disbursed_amount || 0).toLocaleString()}</td>
          <td style="padding: 10px; border-bottom: 1px solid #eee;"><span style="background: ${r.status === 'approved' || r.status === 'disbursed' ? '#dcfce7' : r.status === 'pending' ? '#fef3c7' : '#fee2e2'}; padding: 4px 8px; border-radius: 4px; font-size: 12px;">${r.status}</span></td>
        </tr>
      `).join('');
      
      tableRows = `
        <table style="width: 100%; border-collapse: collapse;">
          <thead>
            <tr style="background: #f8fafc;">
              <th style="padding: 12px; text-align: left; border-bottom: 2px solid #e5e7eb;">Date</th>
              <th style="padding: 12px; text-align: left; border-bottom: 2px solid #e5e7eb;">Employee Name</th>
              <th style="padding: 12px; text-align: left; border-bottom: 2px solid #e5e7eb;">Amount</th>
              <th style="padding: 12px; text-align: left; border-bottom: 2px solid #e5e7eb;">Fee</th>
              <th style="padding: 12px; text-align: left; border-bottom: 2px solid #e5e7eb;">Net Amount</th>
              <th style="padding: 12px; text-align: left; border-bottom: 2px solid #e5e7eb;">Status</th>
            </tr>
          </thead>
          <tbody>${tableRows}</tbody>
        </table>
      `;
    } else if (type === 'expense') {
      title = 'Expense Report';
      const data = getFilteredData(expenses, 'submitted_at');
      const totalAmount = data.reduce((sum, e) => sum + (e.amount || 0), 0);
      const approvedAmount = data.filter(e => e.status === 'approved').reduce((sum, e) => sum + (e.amount || 0), 0);
      
      summary = `
        <div style="display: flex; gap: 20px; margin-bottom: 20px;">
          <div style="background: #f0fdf4; padding: 15px; border-radius: 8px; flex: 1;">
            <div style="font-size: 12px; color: #666;">Total Expenses</div>
            <div style="font-size: 20px; font-weight: bold;">${data.length}</div>
          </div>
          <div style="background: #eff6ff; padding: 15px; border-radius: 8px; flex: 1;">
            <div style="font-size: 12px; color: #666;">Total Amount</div>
            <div style="font-size: 20px; font-weight: bold;">₹${totalAmount.toLocaleString()}</div>
          </div>
          <div style="background: #dcfce7; padding: 15px; border-radius: 8px; flex: 1;">
            <div style="font-size: 12px; color: #666;">Approved Amount</div>
            <div style="font-size: 20px; font-weight: bold;">₹${approvedAmount.toLocaleString()}</div>
          </div>
        </div>
      `;
      
      tableRows = data.map(e => `
        <tr>
          <td style="padding: 10px; border-bottom: 1px solid #eee;">${e.submitted_at ? new Date(e.submitted_at).toLocaleDateString() : '-'}</td>
          <td style="padding: 10px; border-bottom: 1px solid #eee;">${e.employee_name || e.employee_id}</td>
          <td style="padding: 10px; border-bottom: 1px solid #eee;">${e.category || '-'}</td>
          <td style="padding: 10px; border-bottom: 1px solid #eee;">₹${(e.amount || 0).toLocaleString()}</td>
          <td style="padding: 10px; border-bottom: 1px solid #eee;">${e.description || '-'}</td>
          <td style="padding: 10px; border-bottom: 1px solid #eee;"><span style="background: ${e.status === 'approved' ? '#dcfce7' : e.status === 'pending' ? '#fef3c7' : '#fee2e2'}; padding: 4px 8px; border-radius: 4px; font-size: 12px;">${e.status}</span></td>
        </tr>
      `).join('');
      
      tableRows = `
        <table style="width: 100%; border-collapse: collapse;">
          <thead>
            <tr style="background: #f8fafc;">
              <th style="padding: 12px; text-align: left; border-bottom: 2px solid #e5e7eb;">Date</th>
              <th style="padding: 12px; text-align: left; border-bottom: 2px solid #e5e7eb;">Employee Name</th>
              <th style="padding: 12px; text-align: left; border-bottom: 2px solid #e5e7eb;">Category</th>
              <th style="padding: 12px; text-align: left; border-bottom: 2px solid #e5e7eb;">Amount</th>
              <th style="padding: 12px; text-align: left; border-bottom: 2px solid #e5e7eb;">Description</th>
              <th style="padding: 12px; text-align: left; border-bottom: 2px solid #e5e7eb;">Status</th>
            </tr>
          </thead>
          <tbody>${tableRows}</tbody>
        </table>
      `;
    } else if (type === 'voucher') {
      title = 'Voucher Report';
      const data = selectedEmployeeFilter === 'all' ? vouchers : vouchers.filter(v => v.employee_id === selectedEmployeeFilter);
      const totalIssued = data.reduce((sum, v) => sum + (v.total || 0), 0);
      const totalBalance = data.reduce((sum, v) => sum + (v.balance || 0), 0);
      
      summary = `
        <div style="display: flex; gap: 20px; margin-bottom: 20px;">
          <div style="background: #f0fdf4; padding: 15px; border-radius: 8px; flex: 1;">
            <div style="font-size: 12px; color: #666;">Total Vouchers</div>
            <div style="font-size: 20px; font-weight: bold;">${data.length}</div>
          </div>
          <div style="background: #eff6ff; padding: 15px; border-radius: 8px; flex: 1;">
            <div style="font-size: 12px; color: #666;">Total Issued</div>
            <div style="font-size: 20px; font-weight: bold;">₹${totalIssued.toLocaleString()}</div>
          </div>
          <div style="background: #dcfce7; padding: 15px; border-radius: 8px; flex: 1;">
            <div style="font-size: 12px; color: #666;">Remaining Balance</div>
            <div style="font-size: 20px; font-weight: bold;">₹${totalBalance.toLocaleString()}</div>
          </div>
        </div>
      `;
      
      tableRows = data.map(v => `
        <tr>
          <td style="padding: 10px; border-bottom: 1px solid #eee;">${v.name || '-'}</td>
          <td style="padding: 10px; border-bottom: 1px solid #eee;">${v.employee_name || v.employee_id}</td>
          <td style="padding: 10px; border-bottom: 1px solid #eee;">${v.category || '-'}</td>
          <td style="padding: 10px; border-bottom: 1px solid #eee;">₹${(v.total || 0).toLocaleString()}</td>
          <td style="padding: 10px; border-bottom: 1px solid #eee;">₹${(v.balance || 0).toLocaleString()}</td>
          <td style="padding: 10px; border-bottom: 1px solid #eee;">${v.expiry || '-'}</td>
        </tr>
      `).join('');
      
      tableRows = `
        <table style="width: 100%; border-collapse: collapse;">
          <thead>
            <tr style="background: #f8fafc;">
              <th style="padding: 12px; text-align: left; border-bottom: 2px solid #e5e7eb;">Voucher Name</th>
              <th style="padding: 12px; text-align: left; border-bottom: 2px solid #e5e7eb;">Employee Name</th>
              <th style="padding: 12px; text-align: left; border-bottom: 2px solid #e5e7eb;">Category</th>
              <th style="padding: 12px; text-align: left; border-bottom: 2px solid #e5e7eb;">Total Amount</th>
              <th style="padding: 12px; text-align: left; border-bottom: 2px solid #e5e7eb;">Balance</th>
              <th style="padding: 12px; text-align: left; border-bottom: 2px solid #e5e7eb;">Expiry</th>
            </tr>
          </thead>
          <tbody>${tableRows}</tbody>
        </table>
      `;
    }
    
    const html = `
      <!DOCTYPE html>
      <html>
      <head>
        <meta charset="UTF-8">
        <style>
          body { font-family: Arial, sans-serif; padding: 40px; color: #333; }
          .header { margin-bottom: 30px; border-bottom: 2px solid #0f172a; padding-bottom: 20px; }
          .header h1 { margin: 0; color: #0f172a; }
          .header p { margin: 5px 0; color: #666; }
          .filters { background: #f8fafc; padding: 15px; border-radius: 8px; margin-bottom: 20px; }
          .filters span { margin-right: 20px; }
          .generated { font-size: 12px; color: #999; margin-top: 30px; text-align: center; }
        </style>
      </head>
      <body>
        <div class="header">
          <h1>${title}</h1>
          <p>${user?.company_name || 'Company'} - Employer Report</p>
        </div>
        <div class="filters">
          <span><strong>Period:</strong> ${monthLabel}</span>
          <span><strong>Employee:</strong> ${employeeLabel}</span>
        </div>
        ${summary}
        ${tableRows}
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
      showAlert('Success', 'PDF report generated');
    } catch (e) {
      console.error(e);
      showAlert('Error', 'Failed to generate PDF');
    }
  };

  const handleLogout = async () => {
    await AsyncStorage.removeItem('user');
    router.replace('/');
  };

  // --- Add Employee ---
  const handleAddEmployee = async () => {
    if (!empForm.name || !empForm.email || !empForm.password || !empForm.mobile || !empForm.monthly_salary || !empForm.joining_date) {
      showAlert('Error', 'Please fill Name, Email, Mobile, Password, Salary and Joining Date');
      return;
    }
    try {
      const res = await axios.post(`${BACKEND_URL}/api/employer/employees?employer_id=${user?.id || ''}`, {
        ...empForm, monthly_salary: parseFloat(empForm.monthly_salary) || 0,
      });
      if (res.data.success) {
        showAlert('Success', 'Employee added successfully');
        setShowAddEmployee(false);
        setEmpForm({ name: '', email: '', mobile: '', password: '', monthly_salary: '', designation: '', department: '', joining_date: '', bank_account: '', bank_name: '', ifsc_code: '', address: '' });
        loadData();
      }
    } catch (e: any) {
      showAlert('Error', e.response?.data?.detail || 'Failed to add employee');
    }
  };

  // --- Delete Employee ---
  const handleDeleteEmployee = async (userId: string) => {
    const confirmDelete = () => {
      if (Platform.OS === 'web') {
        return window.confirm('Are you sure you want to delete this employee? This will also delete all their expenses, salary requests and withdrawal history. This action cannot be undone.');
      }
      return new Promise((resolve) => {
        Alert.alert(
          'Confirm Delete',
          'Are you sure you want to delete this employee? This will also delete all their expenses, salary requests and withdrawal history. This action cannot be undone.',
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
        const res = await axios.delete(`${BACKEND_URL}/api/employer/employees/${userId}`);
        if (res.data.success) {
          showAlert('Success', 'Employee deleted');
          setShowEmployeeDetail(false);
          loadData();
        }
      } catch (e: any) {
        showAlert('Error', e.response?.data?.detail || 'Failed to delete');
      }
    }
  };

  // --- Edit Employee ---
  const handleEditEmployee = async () => {
    if (!editingEmployee?.name || !editingEmployee?.email || !editingEmployee?.mobile) {
      showAlert('Error', 'Please fill Name, Email and Mobile');
      return;
    }
    try {
      const res = await axios.put(`${BACKEND_URL}/api/employer/employees/${editingEmployee.employee_id}`, {
        name: editingEmployee.name,
        email: editingEmployee.email,
        mobile: editingEmployee.mobile,
        monthly_salary: parseFloat(editingEmployee.monthly_salary) || 0,
        designation: editingEmployee.designation || '',
        department: editingEmployee.department || '',
        bank_account: editingEmployee.bank_account || '',
        bank_name: editingEmployee.bank_name || '',
        ifsc_code: editingEmployee.ifsc_code || '',
      });
      if (res.data.success) {
        showAlert('Success', 'Employee updated successfully');
        setShowEditEmployee(false);
        setEditingEmployee(null);
        loadData();
      }
    } catch (e: any) {
      showAlert('Error', e.response?.data?.detail || 'Failed to update employee');
    }
  };

  const handleDownloadTemplate = async () => {
    try {
      if (Platform.OS === 'web') {
        // Web: Use browser APIs
        const res = await axios.get(`${BACKEND_URL}/api/employer/download-template`, { responseType: 'blob' });
        const url = window.URL.createObjectURL(new Blob([res.data]));
        const link = document.createElement('a');
        link.href = url;
        link.setAttribute('download', 'employee_upload_template.xlsx');
        document.body.appendChild(link);
        link.click();
        link.remove();
      } else {
        // Native: Use expo-file-system and expo-sharing
        const fileUri = FileSystem.documentDirectory + 'employee_upload_template.xlsx';
        const downloadRes = await FileSystem.downloadAsync(
          `${BACKEND_URL}/api/employer/download-template`,
          fileUri
        );
        
        if (downloadRes.status === 200) {
          const canShare = await Sharing.isAvailableAsync();
          if (canShare) {
            await Sharing.shareAsync(downloadRes.uri, {
              mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
              dialogTitle: 'Download Employee Template',
            });
          } else {
            showAlert('Success', 'Template downloaded to: ' + fileUri);
          }
        } else {
          showAlert('Error', 'Failed to download template');
        }
      }
    } catch (e) { 
      console.error('Download template error:', e);
      showAlert('Error', 'Failed to download template'); 
    }
  };

  const handleBulkUpload = async () => {
    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: ['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'application/vnd.ms-excel'],
        copyToCacheDirectory: true,
      });
      
      if (result.canceled || !result.assets || result.assets.length === 0) {
        return;
      }
      
      const file = result.assets[0];
      const formData = new FormData();
      
      // For React Native, we need to create a proper file object
      const fileToUpload = {
        uri: file.uri,
        type: file.mimeType || 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        name: file.name || 'upload.xlsx',
      } as any;
      
      formData.append('file', fileToUpload);
      
      const employerId = user?.id || '';
      const res = await axios.post(`${BACKEND_URL}/api/employer/bulk-upload?employer_id=${employerId}`, formData, {
        headers: { 'Content-Type': 'multipart/form-data' }
      });
      const results = res.data.results;
      let message = res.data.message + '\n\n';
      if (results.success.length > 0) message += `✅ ${results.success.length} added\n`;
      if (results.failed.length > 0) {
        message += `\n❌ Failed:\n`;
        results.failed.slice(0, 5).forEach((fail: any) => message += `Row ${fail.row}: ${fail.reason}\n`);
      }
      showAlert('Upload Complete', message);
      await loadData();
    } catch (e: any) {
      showAlert('Error', e.response?.data?.detail || 'Upload failed');
    }
  };

  // --- Approve/Reject Expense ---
  const handleExpenseAction = async (expenseId: string, action: string) => {
    try {
      const res = await axios.put(`${BACKEND_URL}/api/employer/expenses/${expenseId}/approve?action=${action}`);
      if (res.data.success) {
        showAlert('Success', `Expense ${action}`);
        loadData();
      }
    } catch (e: any) { showAlert('Error', e.response?.data?.detail || 'Action failed'); }
  };

  // --- Approve/Reject Early Salary ---
  const handleSalaryAction = async (requestId: string, action: string) => {
    try {
      const res = await axios.put(`${BACKEND_URL}/api/employer/early-salary/${requestId}/approve?action=${action}`);
      if (res.data.success) {
        showAlert('Success', `Request ${action}`);
        loadData();
      }
    } catch (e: any) { showAlert('Error', e.response?.data?.detail || 'Action failed'); }
  };

  // --- Create Voucher ---
  const handleCreateVoucher = async () => {
    if (!voucherForm.employee_id || !voucherForm.name || !voucherForm.total) {
      showAlert('Error', 'Please fill Employee ID, Voucher Name and Amount');
      return;
    }
    try {
      const res = await axios.post(`${BACKEND_URL}/api/employer/vouchers/create`, {
        ...voucherForm, total: parseFloat(voucherForm.total) || 0,
      });
      if (res.data.success) {
        showAlert('Success', 'Voucher created and issued');
        setShowCreateVoucher(false);
        setVoucherForm({ employee_id: '', name: '', category: 'food', total: '', expiry: '', upi_id: '' });
        loadData();
      }
    } catch (e: any) {
      showAlert('Error', e.response?.data?.detail || 'Failed to create voucher');
    }
  };

  const getStatusStyle = (status: string) => {
    switch (status) {
      case 'approved': case 'disbursed': return { bg: '#dcfce7', text: '#16a34a' };
      case 'pending': return { bg: '#fef3c7', text: '#d97706' };
      case 'rejected': return { bg: '#fee2e2', text: '#dc2626' };
      default: return { bg: '#f1f5f9', text: '#64748b' };
    }
  };

  if (loading) {
    return <View style={s.center}><ActivityIndicator size="large" color="#1a1a1a" /></View>;
  }

  const pendingExpenses = expenses.filter(e => e.status === 'pending').length;
  const pendingSalary = salaryRequests.filter(r => r.status === 'pending' || r.status === 'approved').length;
  const totalDisbursed = salaryRequests.filter(r => r.status === 'disbursed' || r.status === 'approved').reduce((s, r) => s + (r.disbursed_amount || r.advance_amount || 0), 0);

  const tabs: { key: Tab; label: string; icon: string }[] = [
    { key: 'dashboard', label: 'Dashboard', icon: 'view-dashboard' },
    { key: 'employees', label: 'Employees', icon: 'account-group' },
    { key: 'expenses', label: 'Expenses', icon: 'receipt' },
    { key: 'salary', label: 'Early Salary', icon: 'cash-fast' },
    { key: 'withdrawals', label: 'Withdrawals', icon: 'bank-transfer-out' },
    { key: 'vouchers', label: 'Vouchers', icon: 'ticket-percent' },
    { key: 'reports', label: 'Reports', icon: 'chart-bar' },
  ];

  return (
    <SafeAreaView style={s.container}>
      {/* Header */}
      <View style={s.header}>
        <View>
          <Text style={s.headerTitle}>Employer Panel</Text>
          <Text style={s.headerSub}>{user?.name || 'Employer'}</Text>
        </View>
        <TouchableOpacity onPress={handleLogout} data-testid="employer-logout-btn">
          <Ionicons name="log-out-outline" size={24} color="#dc2626" />
        </TouchableOpacity>
      </View>

      {/* Tabs */}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={s.tabBar}>
        {tabs.map(t => (
          <TouchableOpacity key={t.key} style={[s.tab, activeTab === t.key && s.tabActive]}
            onPress={() => setActiveTab(t.key)} data-testid={`employer-tab-${t.key}`}>
            <MaterialCommunityIcons name={t.icon as any} size={18} color={activeTab === t.key ? '#fff' : '#64748b'} />
            <Text style={[s.tabText, activeTab === t.key && s.tabTextActive]}>{t.label}</Text>
          </TouchableOpacity>
        ))}
      </ScrollView>

      <ScrollView style={s.content} showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); loadData(); }} />}>

        {/* ===== DASHBOARD ===== */}
        {activeTab === 'dashboard' && (
          <View>
            <View style={s.statsRow}>
              <View style={[s.statCard, { backgroundColor: '#dbeafe' }]}>
                <MaterialCommunityIcons name="account-group" size={28} color="#2563eb" />
                <Text style={s.statNum}>{employees.length}</Text>
                <Text style={s.statLabel}>Employees</Text>
              </View>
              <View style={[s.statCard, { backgroundColor: '#fef3c7' }]}>
                <MaterialCommunityIcons name="clock-outline" size={28} color="#d97706" />
                <Text style={s.statNum}>{pendingExpenses}</Text>
                <Text style={s.statLabel}>Pending Expenses</Text>
              </View>
              <View style={[s.statCard, { backgroundColor: '#dcfce7' }]}>
                <MaterialCommunityIcons name="cash" size={28} color="#16a34a" />
                <Text style={s.statNum}>₹{(totalDisbursed / 1000).toFixed(0)}K</Text>
                <Text style={s.statLabel}>Disbursed</Text>
              </View>
            </View>
            <View style={s.statsRow}>
              <View style={[s.statCard, { backgroundColor: '#fce7f3' }]}>
                <MaterialCommunityIcons name="ticket-percent" size={28} color="#db2777" />
                <Text style={s.statNum}>{vouchers.length}</Text>
                <Text style={s.statLabel}>Vouchers</Text>
              </View>
              <View style={[s.statCard, { backgroundColor: '#e0e7ff' }]}>
                <MaterialCommunityIcons name="cash-fast" size={28} color="#4f46e5" />
                <Text style={s.statNum}>{pendingSalary}</Text>
                <Text style={s.statLabel}>Salary Requests</Text>
              </View>
            </View>

            {/* Quick Actions */}
            <Text style={s.sectionTitle}>Quick Actions</Text>
            <View style={s.actionsRow}>
              <TouchableOpacity style={s.actionBtn} onPress={() => { setShowAddEmployee(true); }} data-testid="quick-add-employee">
                <Ionicons name="person-add" size={22} color="#2563eb" />
                <Text style={s.actionText}>Add Employee</Text>
              </TouchableOpacity>
              <TouchableOpacity style={s.actionBtn} onPress={() => { setShowCreateVoucher(true); }} data-testid="quick-create-voucher">
                <Ionicons name="gift" size={22} color="#db2777" />
                <Text style={s.actionText}>Issue Voucher</Text>
              </TouchableOpacity>
              <TouchableOpacity style={s.actionBtn} onPress={() => setActiveTab('expenses')} data-testid="quick-expenses">
                <Ionicons name="checkmark-circle" size={22} color="#16a34a" />
                <Text style={s.actionText}>Approve Expenses</Text>
              </TouchableOpacity>
            </View>
          </View>
        )}

        {/* ===== EMPLOYEES ===== */}
        {activeTab === 'employees' && (
          <View>
            <View style={s.sectionHeader}>
              <Text style={s.sectionTitle}>Employees ({employees.length})</Text>
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <TouchableOpacity style={s.templateBtn} onPress={handleDownloadTemplate}>
                  <Ionicons name="download" size={16} color="#10b981" />
                  <Text style={s.templateBtnText}>Template</Text>
                </TouchableOpacity>
                
                <TouchableOpacity style={s.uploadBtn} onPress={handleBulkUpload}>
                  <Ionicons name="cloud-upload" size={16} color="#3b82f6" />
                  <Text style={s.uploadBtnText}>Bulk Upload</Text>
                </TouchableOpacity>
                
                <TouchableOpacity style={s.addBtn} onPress={() => setShowAddEmployee(true)} data-testid="add-employee-btn">
                  <Ionicons name="add" size={20} color="#fff" />
                  <Text style={s.addBtnText}>Add Employee</Text>
                </TouchableOpacity>
              </View>
            </View>
            {employees.length === 0 ? (
              <View style={s.empty}><MaterialCommunityIcons name="account-off" size={48} color="#94a3b8" /><Text style={s.emptyText}>No employees yet</Text></View>
            ) : employees.map(emp => (
              <View key={emp.id} style={s.card} data-testid={`employee-card-${emp.id}`}>
                <TouchableOpacity 
                  style={s.cardRow}
                  onPress={() => { setSelectedEmployee(emp); setShowEmployeeDetail(true); }}
                  activeOpacity={0.7}
                >
                  <View style={s.avatar}><Text style={s.avatarText}>{(emp.name || 'E')[0]}</Text></View>
                  <View style={{ flex: 1 }}>
                    <Text style={s.cardTitle}>{emp.name || 'Unknown'}</Text>
                    <Text style={s.cardSub}>{emp.email || '-'} | {emp.mobile || '-'}</Text>
                    <Text style={s.cardMeta}>
                      {emp.designation ? `${emp.designation} | ` : ''}{emp.department || ''}{emp.monthly_salary ? ` | ₹${emp.monthly_salary.toLocaleString()}` : ''}
                    </Text>
                  </View>
                  <Ionicons name="chevron-forward" size={20} color="#94a3b8" />
                </TouchableOpacity>
                <View style={s.cardActions}>
                  <TouchableOpacity 
                    style={[s.actionSmall, { backgroundColor: '#3b82f6' }]}
                    onPress={() => { setEditingEmployee(emp); setShowEditEmployee(true); }}
                  >
                    <Ionicons name="create" size={16} color="#fff" />
                    <Text style={{ color: '#fff', fontSize: 12, marginLeft: 4 }}>Edit</Text>
                  </TouchableOpacity>
                </View>
              </View>
            ))}
          </View>
        )}

        {/* ===== EXPENSES ===== */}
        {activeTab === 'expenses' && (
          <View>
            <Text style={s.sectionTitle}>Expense Requests ({expenses.length})</Text>
            {expenses.length === 0 ? (
              <View style={s.empty}><MaterialCommunityIcons name="receipt" size={48} color="#94a3b8" /><Text style={s.emptyText}>No expense requests</Text></View>
            ) : expenses.map(exp => (
              <View key={exp.id} style={s.card}>
                <View style={s.cardRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={s.cardTitle}>{exp.employee_name || 'Unknown'}</Text>
                    <Text style={s.cardSub}>{exp.category} - {exp.description}</Text>
                    <Text style={s.cardAmount}>₹{(exp.amount || 0).toLocaleString()}</Text>
                  </View>
                  <View style={[s.badge, { backgroundColor: getStatusStyle(exp.status).bg }]}>
                    <Text style={[s.badgeText, { color: getStatusStyle(exp.status).text }]}>{exp.status?.toUpperCase()}</Text>
                  </View>
                </View>
                {exp.status === 'pending' && (
                  <View style={s.actionRow}>
                    <TouchableOpacity style={[s.actionSmall, { backgroundColor: '#16a34a' }]}
                      onPress={() => handleExpenseAction(exp.id, 'approved')} data-testid={`approve-expense-${exp.id}`}>
                      <Ionicons name="checkmark" size={16} color="#fff" /><Text style={s.actionSmallText}>Approve</Text>
                    </TouchableOpacity>
                    <TouchableOpacity style={[s.actionSmall, { backgroundColor: '#dc2626' }]}
                      onPress={() => handleExpenseAction(exp.id, 'rejected')} data-testid={`reject-expense-${exp.id}`}>
                      <Ionicons name="close" size={16} color="#fff" /><Text style={s.actionSmallText}>Reject</Text>
                    </TouchableOpacity>
                  </View>
                )}
              </View>
            ))}
          </View>
        )}

        {/* ===== EARLY SALARY ===== */}
        {activeTab === 'salary' && (
          <View>
            <Text style={s.sectionTitle}>Early Salary Requests ({salaryRequests.length})</Text>
            {salaryRequests.length === 0 ? (
              <View style={s.empty}><MaterialCommunityIcons name="cash-fast" size={48} color="#94a3b8" /><Text style={s.emptyText}>No salary requests</Text></View>
            ) : salaryRequests.map(req => (
              <View key={req.id} style={s.card}>
                <View style={s.cardRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={s.cardTitle}>{req.employee_name || req.employee_id}</Text>
                    <Text style={s.cardAmount}>₹{(req.advance_amount || 0).toLocaleString()}</Text>
                    <Text style={s.cardSub}>Fee: ₹{req.platform_fee || 0} | Net: ₹{(req.disbursed_amount || 0).toLocaleString()}</Text>
                    <Text style={s.cardDate}>{req.request_date ? new Date(req.request_date).toLocaleDateString() : '-'}</Text>
                  </View>
                  <View style={[s.badge, { backgroundColor: getStatusStyle(req.status).bg }]}>
                    <Text style={[s.badgeText, { color: getStatusStyle(req.status).text }]}>{req.status?.toUpperCase()}</Text>
                  </View>
                </View>
                {(req.status === 'pending' || req.status === 'approved') && (
                  <View style={s.actionRow}>
                    {req.status === 'pending' && (
                      <TouchableOpacity style={[s.actionSmall, { backgroundColor: '#16a34a' }]}
                        onPress={() => handleSalaryAction(req.id, 'approved')} data-testid={`approve-salary-${req.id}`}>
                        <Ionicons name="checkmark" size={16} color="#fff" /><Text style={s.actionSmallText}>Approve</Text>
                      </TouchableOpacity>
                    )}
                    {req.status === 'approved' && (
                      <TouchableOpacity style={[s.actionSmall, { backgroundColor: '#2563eb' }]}
                        onPress={() => handleSalaryAction(req.id, 'disbursed')} data-testid={`disburse-salary-${req.id}`}>
                        <MaterialCommunityIcons name="bank-transfer" size={16} color="#fff" /><Text style={s.actionSmallText}>Disburse</Text>
                      </TouchableOpacity>
                    )}
                    <TouchableOpacity style={[s.actionSmall, { backgroundColor: '#dc2626' }]}
                      onPress={() => handleSalaryAction(req.id, 'rejected')} data-testid={`reject-salary-${req.id}`}>
                      <Ionicons name="close" size={16} color="#fff" /><Text style={s.actionSmallText}>Reject</Text>
                    </TouchableOpacity>
                  </View>
                )}
              </View>
            ))}
          </View>
        )}

        {/* ===== VOUCHERS ===== */}
        {activeTab === 'vouchers' && (
          <View>
            <View style={s.sectionHeader}>
              <Text style={s.sectionTitle}>UPI Vouchers ({vouchers.length})</Text>
              <TouchableOpacity style={s.addBtn} onPress={() => setShowCreateVoucher(true)} data-testid="create-voucher-btn">
                <Ionicons name="add" size={20} color="#fff" /><Text style={s.addBtnText}>Create Voucher</Text>
              </TouchableOpacity>
            </View>
            {vouchers.length === 0 ? (
              <View style={s.empty}><MaterialCommunityIcons name="ticket-percent" size={48} color="#94a3b8" /><Text style={s.emptyText}>No vouchers issued</Text></View>
            ) : vouchers.map(v => (
              <View key={v.id} style={s.card}>
                <View style={s.cardRow}>
                  <View style={[s.voucherIcon, { backgroundColor: v.color || '#3b82f6' }]}>
                    <MaterialCommunityIcons name="ticket-percent" size={22} color="#fff" />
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

        {/* ===== WITHDRAWALS ===== */}
        {activeTab === 'withdrawals' && (
          <View>
            <Text style={s.sectionTitle}>Withdrawal Requests</Text>
            {withdrawals.length === 0 ? (
              <View style={s.empty}>
                <MaterialCommunityIcons name="bank-transfer-out" size={48} color="#94a3b8" />
                <Text style={s.emptyText}>No withdrawal requests</Text>
              </View>
            ) : (
              withdrawals.map((w, idx) => (
                <View key={w.id || idx} style={s.card}>
                  <View style={s.cardRow}>
                    <View style={[s.avatar, { 
                      backgroundColor: w.status === 'completed' ? '#dcfce7' : w.status === 'rejected' ? '#fee2e2' : '#fef3c7' 
                    }]}>
                      <MaterialCommunityIcons 
                        name={w.status === 'completed' ? 'check' : w.status === 'rejected' ? 'close' : 'clock-outline'} 
                        size={20} 
                        color={w.status === 'completed' ? '#16a34a' : w.status === 'rejected' ? '#dc2626' : '#d97706'} 
                      />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={s.cardTitle}>{w.employee_name || 'Employee'}</Text>
                      <Text style={s.cardSub}>₹{w.amount?.toLocaleString('en-IN')} • {w.bank_name}</Text>
                      <Text style={s.cardMeta}>
                        {w.request_date ? new Date(w.request_date).toLocaleDateString('en-IN') : '-'} • A/C: {w.bank_account}
                      </Text>
                    </View>
                    <View style={[s.statusBadge, { 
                      backgroundColor: w.status === 'completed' ? '#dcfce7' : w.status === 'rejected' ? '#fee2e2' : w.status === 'approved' ? '#dbeafe' : '#fef3c7' 
                    }]}>
                      <Text style={[s.statusText, { 
                        color: w.status === 'completed' ? '#16a34a' : w.status === 'rejected' ? '#dc2626' : w.status === 'approved' ? '#2563eb' : '#d97706' 
                      }]}>
                        {w.status?.toUpperCase()}
                      </Text>
                    </View>
                  </View>
                  
                  {w.status === 'pending' && (
                    <View style={s.cardActions}>
                      <TouchableOpacity 
                        style={[s.actionBtn, { backgroundColor: '#16a34a' }]}
                        onPress={async () => {
                          try {
                            await axios.post(`${BACKEND_URL}/api/employer/withdrawals/${w.id}/approve`);
                            showAlert('Success', 'Withdrawal approved');
                            loadData();
                          } catch (e: any) {
                            showAlert('Error', e.response?.data?.detail || 'Failed to approve');
                          }
                        }}
                      >
                        <Ionicons name="checkmark" size={16} color="#fff" />
                        <Text style={{ color: '#fff', fontSize: 12, marginLeft: 4 }}>Approve</Text>
                      </TouchableOpacity>
                      <TouchableOpacity 
                        style={[s.actionBtn, { backgroundColor: '#dc2626' }]}
                        onPress={async () => {
                          try {
                            await axios.post(`${BACKEND_URL}/api/employer/withdrawals/${w.id}/reject`);
                            showAlert('Success', 'Withdrawal rejected');
                            loadData();
                          } catch (e: any) {
                            showAlert('Error', e.response?.data?.detail || 'Failed to reject');
                          }
                        }}
                      >
                        <Ionicons name="close" size={16} color="#fff" />
                        <Text style={{ color: '#fff', fontSize: 12, marginLeft: 4 }}>Reject</Text>
                      </TouchableOpacity>
                    </View>
                  )}
                  
                  {w.status === 'approved' && (
                    <View style={s.cardActions}>
                      <TouchableOpacity 
                        style={[s.actionBtn, { backgroundColor: '#2563eb' }]}
                        onPress={async () => {
                          try {
                            await axios.post(`${BACKEND_URL}/api/employer/withdrawals/${w.id}/complete`);
                            showAlert('Success', 'Withdrawal completed - funds transferred');
                            loadData();
                          } catch (e: any) {
                            showAlert('Error', e.response?.data?.detail || 'Failed to complete');
                          }
                        }}
                      >
                        <Ionicons name="checkmark-done" size={16} color="#fff" />
                        <Text style={{ color: '#fff', fontSize: 12, marginLeft: 4 }}>Mark as Transferred</Text>
                      </TouchableOpacity>
                    </View>
                  )}
                </View>
              ))
            )}
          </View>
        )}

        {/* ===== REPORTS ===== */}
        {activeTab === 'reports' && (
          <View>
            <Text style={s.sectionTitle}>Reports & Analytics</Text>
            
            {/* Filters */}
            <View style={s.filterSection}>
              <View style={s.filterRow}>
                <View style={s.filterItem}>
                  <Text style={s.filterLabel}>Month</Text>
                  <TouchableOpacity style={s.filterSelect} onPress={() => setShowMonthPicker(true)}>
                    <Text style={s.filterSelectText}>
                      {selectedMonth === 'all' ? 'All Time' : new Date(selectedMonth + '-01').toLocaleDateString('en-US', { month: 'short', year: 'numeric' })}
                    </Text>
                    <Ionicons name="chevron-down" size={16} color="#64748b" />
                  </TouchableOpacity>
                </View>
                <View style={s.filterItem}>
                  <Text style={s.filterLabel}>Employee</Text>
                  <TouchableOpacity 
                    style={s.filterSelect}
                    onPress={() => setShowEmployeeFilterPicker(true)}
                  >
                    <Text style={s.filterSelectText}>
                      {selectedEmployeeFilter === 'all' 
                        ? 'All Employees' 
                        : employees.find(e => e.employee_id === selectedEmployeeFilter)?.name || 'Select'}
                    </Text>
                    <Ionicons name="chevron-down" size={16} color="#64748b" />
                  </TouchableOpacity>
                </View>
              </View>
            </View>

            {/* Early Salary Report */}
            <View style={s.reportCard}>
              <View style={s.reportHeader}>
                <Text style={s.reportTitle}>Early Salary Report</Text>
                <TouchableOpacity style={s.pdfBtn} onPress={() => generateMonthlyPDF('salary')} data-testid="download-salary-pdf">
                  <Ionicons name="download-outline" size={16} color="#fff" />
                  <Text style={s.pdfBtnText}>Download PDF</Text>
                </TouchableOpacity>
              </View>
              {salaryReport?.summary && (
                <View style={s.summaryGrid}>
                  <View style={[s.summaryCard, { backgroundColor: '#f0fdf4' }]}>
                    <Text style={s.summaryValue}>{salaryReport.summary.total_requests}</Text>
                    <Text style={s.summaryLabel}>Total Requests</Text>
                  </View>
                  <View style={[s.summaryCard, { backgroundColor: '#eff6ff' }]}>
                    <Text style={s.summaryValue}>₹{(salaryReport.summary.total_disbursed || 0).toLocaleString()}</Text>
                    <Text style={s.summaryLabel}>Total Disbursed</Text>
                  </View>
                  <View style={[s.summaryCard, { backgroundColor: '#fef3c7' }]}>
                    <Text style={s.summaryValue}>₹{(salaryReport.summary.total_fee || 0).toLocaleString()}</Text>
                    <Text style={s.summaryLabel}>Platform Fees</Text>
                  </View>
                </View>
              )}
              <Text style={s.tableTitle}>Detailed Transactions</Text>
              <View style={s.tableHeader}>
                <Text style={[s.tableHeaderCell, { flex: 1 }]}>Date</Text>
                <Text style={[s.tableHeaderCell, { flex: 2 }]}>Employee</Text>
                <Text style={[s.tableHeaderCell, { flex: 1 }]}>Amount</Text>
                <Text style={[s.tableHeaderCell, { flex: 1 }]}>Fee</Text>
                <Text style={[s.tableHeaderCell, { flex: 1 }]}>Status</Text>
              </View>
              {getFilteredData(salaryRequests, 'request_date').map((r: any) => (
                <View key={r.id} style={s.tableRow}>
                  <Text style={[s.tableCell, { flex: 1 }]}>{r.request_date ? new Date(r.request_date).toLocaleDateString() : '-'}</Text>
                  <Text style={[s.tableCell, { flex: 2 }]}>{r.employee_name || r.employee_id}</Text>
                  <Text style={[s.tableCell, { flex: 1 }]}>₹{(r.advance_amount || 0).toLocaleString()}</Text>
                  <Text style={[s.tableCell, { flex: 1 }]}>₹{r.platform_fee || 0}</Text>
                  <View style={[s.statusBadge, { backgroundColor: r.status === 'approved' || r.status === 'disbursed' ? '#dcfce7' : r.status === 'pending' ? '#fef3c7' : '#fee2e2', flex: 1 }]}>
                    <Text style={[s.statusText, { color: r.status === 'approved' || r.status === 'disbursed' ? '#16a34a' : r.status === 'pending' ? '#d97706' : '#dc2626' }]}>{r.status}</Text>
                  </View>
                </View>
              ))}
              {getFilteredData(salaryRequests, 'request_date').length === 0 && (
                <Text style={s.noData}>No salary requests for selected filters</Text>
              )}
            </View>

            {/* Expense Report */}
            <View style={s.reportCard}>
              <View style={s.reportHeader}>
                <Text style={s.reportTitle}>Expense Report</Text>
                <TouchableOpacity style={s.pdfBtn} onPress={() => generateMonthlyPDF('expense')} data-testid="download-expense-pdf">
                  <Ionicons name="download-outline" size={16} color="#fff" />
                  <Text style={s.pdfBtnText}>Download PDF</Text>
                </TouchableOpacity>
              </View>
              <Text style={s.tableTitle}>Detailed Expenses</Text>
              <View style={s.tableHeader}>
                <Text style={[s.tableHeaderCell, { flex: 1 }]}>Date</Text>
                <Text style={[s.tableHeaderCell, { flex: 2 }]}>Employee</Text>
                <Text style={[s.tableHeaderCell, { flex: 1 }]}>Category</Text>
                <Text style={[s.tableHeaderCell, { flex: 1 }]}>Amount</Text>
                <Text style={[s.tableHeaderCell, { flex: 1 }]}>Status</Text>
              </View>
              {getFilteredData(expenses, 'submitted_at').map((e: any) => (
                <View key={e.id} style={s.tableRow}>
                  <Text style={[s.tableCell, { flex: 1 }]}>{e.submitted_at ? new Date(e.submitted_at).toLocaleDateString() : '-'}</Text>
                  <Text style={[s.tableCell, { flex: 2 }]}>{e.employee_name || e.employee_id}</Text>
                  <Text style={[s.tableCell, { flex: 1 }]}>{e.category || '-'}</Text>
                  <Text style={[s.tableCell, { flex: 1 }]}>₹{(e.amount || 0).toLocaleString()}</Text>
                  <View style={[s.statusBadge, { backgroundColor: e.status === 'approved' ? '#dcfce7' : e.status === 'pending' ? '#fef3c7' : '#fee2e2', flex: 1 }]}>
                    <Text style={[s.statusText, { color: e.status === 'approved' ? '#16a34a' : e.status === 'pending' ? '#d97706' : '#dc2626' }]}>{e.status}</Text>
                  </View>
                </View>
              ))}
              {getFilteredData(expenses, 'submitted_at').length === 0 && (
                <Text style={s.noData}>No expenses for selected filters</Text>
              )}
            </View>

            {/* Voucher Report */}
            <View style={s.reportCard}>
              <View style={s.reportHeader}>
                <Text style={s.reportTitle}>UPI Voucher Report</Text>
                <TouchableOpacity style={s.pdfBtn} onPress={() => generateMonthlyPDF('voucher')} data-testid="download-voucher-pdf">
                  <Ionicons name="download-outline" size={16} color="#fff" />
                  <Text style={s.pdfBtnText}>Download PDF</Text>
                </TouchableOpacity>
              </View>
              {voucherReport?.summary && (
                <View style={s.summaryGrid}>
                  <View style={[s.summaryCard, { backgroundColor: '#f0fdf4' }]}>
                    <Text style={s.summaryValue}>{voucherReport.summary.total_vouchers}</Text>
                    <Text style={s.summaryLabel}>Total Vouchers</Text>
                  </View>
                  <View style={[s.summaryCard, { backgroundColor: '#eff6ff' }]}>
                    <Text style={s.summaryValue}>₹{(voucherReport.summary.total_issued || 0).toLocaleString()}</Text>
                    <Text style={s.summaryLabel}>Total Issued</Text>
                  </View>
                  <View style={[s.summaryCard, { backgroundColor: '#dcfce7' }]}>
                    <Text style={s.summaryValue}>₹{(voucherReport.summary.total_balance || 0).toLocaleString()}</Text>
                    <Text style={s.summaryLabel}>Balance</Text>
                  </View>
                </View>
              )}
              <Text style={s.tableTitle}>Voucher Details</Text>
              <View style={s.tableHeader}>
                <Text style={[s.tableHeaderCell, { flex: 2 }]}>Voucher Name</Text>
                <Text style={[s.tableHeaderCell, { flex: 2 }]}>Employee</Text>
                <Text style={[s.tableHeaderCell, { flex: 1 }]}>Category</Text>
                <Text style={[s.tableHeaderCell, { flex: 1 }]}>Total</Text>
                <Text style={[s.tableHeaderCell, { flex: 1 }]}>Balance</Text>
              </View>
              {(selectedEmployeeFilter === 'all' ? voucherReport?.vouchers : voucherReport?.vouchers?.filter((v: any) => v.employee_id === selectedEmployeeFilter))?.map((v: any) => (
                <View key={v.id} style={s.tableRow}>
                  <Text style={[s.tableCell, { flex: 2 }]}>{v.name}</Text>
                  <Text style={[s.tableCell, { flex: 2 }]}>{v.employee_name || v.employee_id}</Text>
                  <Text style={[s.tableCell, { flex: 1 }]}>{v.category || '-'}</Text>
                  <Text style={[s.tableCell, { flex: 1 }]}>₹{(v.total || 0).toLocaleString()}</Text>
                  <Text style={[s.tableCell, { flex: 1, color: '#16a34a' }]}>₹{(v.balance || 0).toLocaleString()}</Text>
                </View>
              ))}
            </View>
          </View>
        )}

        {/* Month Picker Modal */}
        <Modal visible={showMonthPicker} transparent animationType="fade">
          <TouchableOpacity style={s.modalOverlay} activeOpacity={1} onPress={() => setShowMonthPicker(false)}>
            <View style={s.pickerModal}>
              <Text style={s.pickerTitle}>Select Month</Text>
              <TouchableOpacity style={s.pickerOption} onPress={() => { setSelectedMonth('all'); setShowMonthPicker(false); }}>
                <Text style={[s.pickerOptionText, selectedMonth === 'all' && s.pickerOptionActive]}>All Time</Text>
              </TouchableOpacity>
              {getMonthsList().map(m => (
                <TouchableOpacity key={m.value} style={s.pickerOption} onPress={() => { setSelectedMonth(m.value); setShowMonthPicker(false); }}>
                  <Text style={[s.pickerOptionText, selectedMonth === m.value && s.pickerOptionActive]}>{m.label}</Text>
                </TouchableOpacity>
              ))}
            </View>
          </TouchableOpacity>
        </Modal>

        <View style={{ height: 40 }} />
      </ScrollView>

      {/* ===== ADD EMPLOYEE MODAL ===== */}
      <Modal visible={showAddEmployee} animationType="slide" transparent>
        <View style={s.modalOverlay}>
          <View style={s.modalContent}>
            <View style={s.modalHeader}>
              <Text style={s.modalTitle}>Add New Employee</Text>
              <TouchableOpacity onPress={() => setShowAddEmployee(false)}><Ionicons name="close" size={24} color="#0f172a" /></TouchableOpacity>
            </View>
            <ScrollView showsVerticalScrollIndicator={false} style={{ maxHeight: 500 }}>
              {[
                { key: 'name', label: 'Full Name *', placeholder: 'Enter full name' },
                { key: 'email', label: 'Email / User ID *', placeholder: 'Enter email' },
                { key: 'mobile', label: 'Mobile (10 digits) *', placeholder: '9876543210', keyboardType: 'numeric' },
                { key: 'password', label: 'Password *', placeholder: 'Min 6 characters', secure: true },
                { key: 'monthly_salary', label: 'Monthly Salary *', placeholder: '50000', keyboardType: 'numeric' },
                { key: 'designation', label: 'Designation', placeholder: 'e.g. Software Engineer' },
                { key: 'department', label: 'Department', placeholder: 'e.g. Engineering' },
                { key: 'bank_account', label: 'Bank Account', placeholder: 'Account number' },
                { key: 'bank_name', label: 'Bank Name', placeholder: 'e.g. SBI' },
                { key: 'ifsc_code', label: 'IFSC Code', placeholder: 'e.g. SBIN0001234' },
                { key: 'address', label: 'Address', placeholder: 'Enter address' },
              ].map(f => (
                <View key={f.key} style={s.formGroup}>
                  <Text style={s.formLabel}>{f.label}</Text>
                  <TextInput style={s.formInput} placeholder={f.placeholder} placeholderTextColor="#94a3b8"
                    value={(empForm as any)[f.key]}
                    onChangeText={(v) => setEmpForm({ ...empForm, [f.key]: v })}
                    secureTextEntry={f.secure} keyboardType={f.keyboardType as any || 'default'}
                    data-testid={`emp-form-${f.key}`} />
                </View>
              ))}
              
              {/* Joining Date with Calendar Picker */}
              <View style={s.formGroup}>
                <Text style={s.formLabel}>Joining Date *</Text>
                <TouchableOpacity 
                  style={s.datePickerButton}
                  onPress={() => setShowJoiningDatePicker(true)}
                  data-testid="emp-form-joining_date"
                >
                  <Ionicons name="calendar-outline" size={20} color="#64748b" />
                  <Text style={[s.datePickerText, !empForm.joining_date && { color: '#94a3b8' }]}>
                    {empForm.joining_date || 'Select Joining Date'}
                  </Text>
                </TouchableOpacity>
              </View>
              
              <TouchableOpacity style={s.submitBtn} onPress={handleAddEmployee} data-testid="submit-add-employee">
                <Text style={s.submitBtnText}>Add Employee</Text>
              </TouchableOpacity>
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* EDIT EMPLOYEE MODAL */}
      <Modal visible={showEditEmployee} transparent animationType="slide">
        <View style={s.modalOverlay}>
          <View style={s.modalContent}>
            <View style={s.modalHeader}>
              <Text style={s.modalTitle}>Edit Employee</Text>
              <TouchableOpacity onPress={() => setShowEditEmployee(false)}>
                <Ionicons name="close" size={24} color="#64748b" />
              </TouchableOpacity>
            </View>
            <ScrollView showsVerticalScrollIndicator={false}>
              <View style={s.formGroup}>
                <Text style={s.formLabel}>Name *</Text>
                <TextInput style={s.formInput} value={editingEmployee?.name || ''} 
                  onChangeText={v => setEditingEmployee({...editingEmployee, name: v})} />
              </View>
              <View style={s.formGroup}>
                <Text style={s.formLabel}>Email *</Text>
                <TextInput style={s.formInput} value={editingEmployee?.email || ''} 
                  onChangeText={v => setEditingEmployee({...editingEmployee, email: v})} />
              </View>
              <View style={s.formGroup}>
                <Text style={s.formLabel}>Mobile *</Text>
                <TextInput style={s.formInput} value={editingEmployee?.mobile || ''} 
                  onChangeText={v => setEditingEmployee({...editingEmployee, mobile: v})} />
              </View>
              <View style={s.formGroup}>
                <Text style={s.formLabel}>Monthly Salary *</Text>
                <TextInput style={s.formInput} value={String(editingEmployee?.monthly_salary || '')} 
                  onChangeText={v => setEditingEmployee({...editingEmployee, monthly_salary: v})} keyboardType="numeric" />
              </View>
              <View style={s.formGroup}>
                <Text style={s.formLabel}>Designation</Text>
                <TextInput style={s.formInput} value={editingEmployee?.designation || ''} 
                  onChangeText={v => setEditingEmployee({...editingEmployee, designation: v})} />
              </View>
              <View style={s.formGroup}>
                <Text style={s.formLabel}>Department</Text>
                <TextInput style={s.formInput} value={editingEmployee?.department || ''} 
                  onChangeText={v => setEditingEmployee({...editingEmployee, department: v})} />
              </View>
              <View style={s.formGroup}>
                <Text style={s.formLabel}>Bank Account</Text>
                <TextInput style={s.formInput} value={editingEmployee?.bank_account || ''} 
                  onChangeText={v => setEditingEmployee({...editingEmployee, bank_account: v})} />
              </View>
              <View style={s.formGroup}>
                <Text style={s.formLabel}>Bank Name</Text>
                <TextInput style={s.formInput} value={editingEmployee?.bank_name || ''} 
                  onChangeText={v => setEditingEmployee({...editingEmployee, bank_name: v})} />
              </View>
              <View style={s.formGroup}>
                <Text style={s.formLabel}>IFSC Code</Text>
                <TextInput style={s.formInput} value={editingEmployee?.ifsc_code || ''} 
                  onChangeText={v => setEditingEmployee({...editingEmployee, ifsc_code: v})} />
              </View>
              <TouchableOpacity style={s.submitBtn} onPress={handleEditEmployee}>
                <Text style={s.submitBtnText}>Save Changes</Text>
              </TouchableOpacity>
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* ===== EMPLOYEE DETAIL MODAL ===== */}
      <Modal visible={showEmployeeDetail} animationType="slide" transparent>
        <View style={s.modalOverlay}>
          <View style={s.modalContent}>
            <View style={s.modalHeader}>
              <Text style={s.modalTitle}>Employee Profile</Text>
              <TouchableOpacity onPress={() => setShowEmployeeDetail(false)}><Ionicons name="close" size={24} color="#0f172a" /></TouchableOpacity>
            </View>
            {selectedEmployee && (
              <ScrollView showsVerticalScrollIndicator={false}>
                <View style={s.profileHeader}>
                  <View style={[s.avatar, { width: 64, height: 64, borderRadius: 32 }]}>
                    <Text style={[s.avatarText, { fontSize: 26 }]}>{(selectedEmployee.name || 'E')[0]}</Text>
                  </View>
                  <Text style={s.profileName}>{selectedEmployee.name || 'Unknown'}</Text>
                  <Text style={s.profileSub}>{selectedEmployee.designation || 'Employee'} | {selectedEmployee.department || '-'}</Text>
                </View>
                {[
                  { label: 'Email', value: selectedEmployee.email },
                  { label: 'Mobile', value: selectedEmployee.mobile },
                  { label: 'Employee ID', value: selectedEmployee.employee_id },
                  { label: 'Monthly Salary', value: selectedEmployee.monthly_salary ? `₹${selectedEmployee.monthly_salary.toLocaleString()}` : '-' },
                  { label: 'Joining Date', value: selectedEmployee.joining_date || '-' },
                  { label: 'Bank Account', value: selectedEmployee.bank_account || '-' },
                  { label: 'Bank Name', value: selectedEmployee.bank_name || '-' },
                  { label: 'IFSC Code', value: selectedEmployee.ifsc_code || '-' },
                  { label: 'Address', value: selectedEmployee.address || '-' },
                ].map(item => (
                  <View key={item.label} style={s.detailRow}>
                    <Text style={s.detailLabel}>{item.label}</Text>
                    <Text style={s.detailValue}>{item.value || '-'}</Text>
                  </View>
                ))}
                <TouchableOpacity style={[s.submitBtn, { backgroundColor: '#dc2626', marginTop: 20 }]}
                  onPress={() => handleDeleteEmployee(selectedEmployee.id)} data-testid="delete-employee-btn">
                  <Ionicons name="trash" size={18} color="#fff" />
                  <Text style={[s.submitBtnText, { marginLeft: 8 }]}>Delete Employee</Text>
                </TouchableOpacity>
              </ScrollView>
            )}
          </View>
        </View>
      </Modal>

      {/* ===== CREATE VOUCHER MODAL ===== */}
      <Modal visible={showCreateVoucher} animationType="slide" transparent>
        <View style={s.modalOverlay}>
          <View style={s.modalContent}>
            <View style={s.modalHeader}>
              <Text style={s.modalTitle}>Create UPI Voucher</Text>
              <TouchableOpacity onPress={() => setShowCreateVoucher(false)}><Ionicons name="close" size={24} color="#0f172a" /></TouchableOpacity>
            </View>
            <ScrollView showsVerticalScrollIndicator={false}>
              {/* Search and Filter */}
              <View style={s.formGroup}>
                <Text style={s.formLabel}>Search Employee</Text>
                <TextInput style={s.formInput} placeholder="Search by name..." placeholderTextColor="#94a3b8"
                  value={employeeSearchQuery} onChangeText={setEmployeeSearchQuery} />
              </View>
              <View style={s.formGroup}>
                <Text style={s.formLabel}>Filter by Department</Text>
                <TextInput style={s.formInput} placeholder="Enter department..." placeholderTextColor="#94a3b8"
                  value={employeeDeptFilter} onChangeText={setEmployeeDeptFilter} />
              </View>
              
              <View style={s.formGroup}>
                <Text style={s.formLabel}>Select Employee *</Text>
                <ScrollView style={{ maxHeight: 200, borderWidth: 1, borderColor: '#e5e7eb', borderRadius: 10, backgroundColor: '#fff' }}>
                  {employees
                    .filter(emp => {
                      const nameMatch = !employeeSearchQuery || emp.name?.toLowerCase().includes(employeeSearchQuery.toLowerCase());
                      const deptMatch = !employeeDeptFilter || emp.department?.toLowerCase().includes(employeeDeptFilter.toLowerCase());
                      return nameMatch && deptMatch;
                    })
                    .map(emp => (
                      <TouchableOpacity key={emp.employee_id}
                        style={[{ padding: 12, borderBottomWidth: 1, borderBottomColor: '#e5e7eb' },
                          voucherForm.employee_id === emp.employee_id && { backgroundColor: '#dbeafe' }]}
                        onPress={() => setVoucherForm({ ...voucherForm, employee_id: emp.employee_id })}>
                        <Text style={{ fontSize: 14, fontWeight: '600', color: '#0f172a' }}>{emp.name}</Text>
                        <Text style={{ fontSize: 12, color: '#64748b', marginTop: 2 }}>
                          {emp.email} | {emp.department || 'No Dept'} | {emp.designation || 'N/A'}
                        </Text>
                      </TouchableOpacity>
                    ))}
                  {employees.filter(emp => {
                    const nameMatch = !employeeSearchQuery || emp.name?.toLowerCase().includes(employeeSearchQuery.toLowerCase());
                    const deptMatch = !employeeDeptFilter || emp.department?.toLowerCase().includes(employeeDeptFilter.toLowerCase());
                    return nameMatch && deptMatch;
                  }).length === 0 && (
                    <Text style={{ padding: 20, textAlign: 'center', color: '#94a3b8' }}>No employees found</Text>
                  )}
                </ScrollView>
              </View>
              
              <View style={s.formGroup}>
                <Text style={s.formLabel}>Employee ID * (Auto-selected)</Text>
                <TextInput style={[s.formInput, { backgroundColor: '#f1f5f9' }]} placeholderTextColor="#94a3b8"
                  value={voucherForm.employee_id} editable={false} />
              </View>
              <View style={s.formGroup}>
                <Text style={s.formLabel}>Voucher Name *</Text>
                <TextInput style={s.formInput} placeholder="e.g. Food Allowance" placeholderTextColor="#94a3b8"
                  value={voucherForm.name} onChangeText={v => setVoucherForm({ ...voucherForm, name: v })}
                  data-testid="voucher-form-name" />
              </View>
              <View style={s.formGroup}>
                <Text style={s.formLabel}>Category *</Text>
                <View style={s.categoryRow}>
                  {['food', 'transport', 'medical', 'gift', 'fuel'].map(c => (
                    <TouchableOpacity key={c} style={[s.categoryChip, voucherForm.category === c && s.categoryChipActive]}
                      onPress={() => setVoucherForm({ ...voucherForm, category: c })}>
                      <Text style={[s.categoryChipText, voucherForm.category === c && { color: '#fff' }]}>{c}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
              </View>
              <View style={s.formGroup}>
                <Text style={s.formLabel}>Amount (₹) *</Text>
                <TextInput style={s.formInput} placeholder="5000" placeholderTextColor="#94a3b8" keyboardType="numeric"
                  value={voucherForm.total} onChangeText={v => setVoucherForm({ ...voucherForm, total: v })}
                  data-testid="voucher-form-total" />
              </View>
              <View style={s.formGroup}>
                <Text style={s.formLabel}>Expiry Date</Text>
                <TouchableOpacity 
                  style={s.datePickerButton}
                  onPress={() => setShowVoucherExpiryPicker(true)}
                  data-testid="voucher-form-expiry"
                >
                  <Ionicons name="calendar-outline" size={20} color="#64748b" />
                  <Text style={[s.datePickerText, !voucherForm.expiry && { color: '#94a3b8' }]}>
                    {voucherForm.expiry || 'Select Expiry Date'}
                  </Text>
                </TouchableOpacity>
              </View>
              <View style={s.formGroup}>
                <Text style={s.formLabel}>UPI ID (optional)</Text>
                <TextInput style={s.formInput} placeholder="e.g. user@upi" placeholderTextColor="#94a3b8"
                  value={voucherForm.upi_id} onChangeText={v => setVoucherForm({ ...voucherForm, upi_id: v })}
                  data-testid="voucher-form-upi" />
              </View>
              <TouchableOpacity style={s.submitBtn} onPress={handleCreateVoucher} data-testid="submit-create-voucher">
                <Text style={s.submitBtnText}>Create & Issue Voucher</Text>
              </TouchableOpacity>
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* ===== EMPLOYEE FILTER PICKER MODAL ===== */}
      <Modal visible={showEmployeeFilterPicker} animationType="slide" transparent>
        <View style={s.modalOverlay}>
          <View style={[s.modalContent, { maxHeight: 400 }]}>
            <View style={s.modalHeader}>
              <Text style={s.modalTitle}>Select Employee</Text>
              <TouchableOpacity onPress={() => setShowEmployeeFilterPicker(false)}>
                <Ionicons name="close" size={24} color="#0f172a" />
              </TouchableOpacity>
            </View>
            <ScrollView showsVerticalScrollIndicator={false}>
              <TouchableOpacity 
                style={[s.pickerItem, selectedEmployeeFilter === 'all' && s.pickerItemActive]}
                onPress={() => { setSelectedEmployeeFilter('all'); setShowEmployeeFilterPicker(false); }}
              >
                <Text style={[s.pickerItemText, selectedEmployeeFilter === 'all' && s.pickerItemTextActive]}>
                  All Employees
                </Text>
                {selectedEmployeeFilter === 'all' && <Ionicons name="checkmark" size={20} color="#16a34a" />}
              </TouchableOpacity>
              {employees.map(emp => (
                <TouchableOpacity 
                  key={emp.employee_id}
                  style={[s.pickerItem, selectedEmployeeFilter === emp.employee_id && s.pickerItemActive]}
                  onPress={() => { setSelectedEmployeeFilter(emp.employee_id); setShowEmployeeFilterPicker(false); }}
                >
                  <Text style={[s.pickerItemText, selectedEmployeeFilter === emp.employee_id && s.pickerItemTextActive]}>
                    {emp.name}
                  </Text>
                  {selectedEmployeeFilter === emp.employee_id && <Ionicons name="checkmark" size={20} color="#16a34a" />}
                </TouchableOpacity>
              ))}
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* ===== JOINING DATE PICKER MODAL ===== */}
      <Modal visible={showJoiningDatePicker} animationType="slide" transparent>
        <View style={s.modalOverlay}>
          <View style={s.calendarModalContent}>
            <View style={s.modalHeader}>
              <Text style={s.modalTitle}>Select Joining Date</Text>
              <TouchableOpacity onPress={() => setShowJoiningDatePicker(false)}>
                <Ionicons name="close" size={24} color="#0f172a" />
              </TouchableOpacity>
            </View>
            <Calendar
              onDayPress={(day: any) => {
                setEmpForm({ ...empForm, joining_date: day.dateString });
                setShowJoiningDatePicker(false);
              }}
              markedDates={empForm.joining_date ? { [empForm.joining_date]: { selected: true, selectedColor: '#1a1a1a' } } : {}}
              theme={{
                todayTextColor: '#3b82f6',
                selectedDayBackgroundColor: '#1a1a1a',
                arrowColor: '#1a1a1a',
                textDayFontWeight: '500',
                textMonthFontWeight: '700',
                textDayHeaderFontWeight: '600',
              }}
            />
          </View>
        </View>
      </Modal>

      {/* ===== VOUCHER EXPIRY DATE PICKER MODAL ===== */}
      <Modal visible={showVoucherExpiryPicker} animationType="slide" transparent>
        <View style={s.modalOverlay}>
          <View style={s.calendarModalContent}>
            <View style={s.modalHeader}>
              <Text style={s.modalTitle}>Select Expiry Date</Text>
              <TouchableOpacity onPress={() => setShowVoucherExpiryPicker(false)}>
                <Ionicons name="close" size={24} color="#0f172a" />
              </TouchableOpacity>
            </View>
            <Calendar
              onDayPress={(day: any) => {
                setVoucherForm({ ...voucherForm, expiry: day.dateString });
                setShowVoucherExpiryPicker(false);
              }}
              markedDates={voucherForm.expiry ? { [voucherForm.expiry]: { selected: true, selectedColor: '#1a1a1a' } } : {}}
              minDate={new Date().toISOString().split('T')[0]}
              theme={{
                todayTextColor: '#3b82f6',
                selectedDayBackgroundColor: '#1a1a1a',
                arrowColor: '#1a1a1a',
                textDayFontWeight: '500',
                textMonthFontWeight: '700',
                textDayHeaderFontWeight: '600',
              }}
            />
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#f8fafc' },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 20, paddingVertical: 16, backgroundColor: '#fff', borderBottomWidth: 1, borderBottomColor: '#e5e7eb' },
  headerTitle: { fontSize: 20, fontWeight: '700', color: '#0f172a' },
  headerSub: { fontSize: 13, color: '#64748b', marginTop: 2 },
  tabBar: { backgroundColor: '#fff', paddingHorizontal: 12, paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: '#e5e7eb', flexGrow: 0 },
  tab: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14, paddingVertical: 8, borderRadius: 20, marginRight: 8, backgroundColor: '#f1f5f9', gap: 6 },
  tabActive: { backgroundColor: '#1a1a1a' },
  tabText: { fontSize: 13, fontWeight: '500', color: '#64748b' },
  tabTextActive: { color: '#fff' },
  content: { flex: 1, padding: 16 },
  statsRow: { flexDirection: 'row', gap: 10, marginBottom: 12 },
  statCard: { flex: 1, borderRadius: 16, padding: 14, alignItems: 'center' },
  statNum: { fontSize: 22, fontWeight: '700', color: '#0f172a', marginTop: 6 },
  statLabel: { fontSize: 11, color: '#64748b', marginTop: 2, textAlign: 'center' },
  sectionTitle: { fontSize: 16, fontWeight: '700', color: '#0f172a', marginBottom: 12 },
  sectionHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 },
  actionsRow: { flexDirection: 'row', gap: 10, marginBottom: 16 },
  actionBtn: { flex: 1, backgroundColor: '#fff', borderRadius: 12, padding: 14, alignItems: 'center', borderWidth: 1, borderColor: '#e5e7eb', gap: 6 },
  actionText: { fontSize: 12, fontWeight: '600', color: '#0f172a' },
  addBtn: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#1a1a1a', paddingHorizontal: 14, paddingVertical: 8, borderRadius: 8, gap: 4 },
  addBtnText: { fontSize: 13, fontWeight: '600', color: '#fff' },
  templateBtn: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#f0fdf4', paddingHorizontal: 12, paddingVertical: 8, borderRadius: 8, gap: 4, borderWidth: 1, borderColor: '#10b981' },
  templateBtnText: { fontSize: 13, fontWeight: '600', color: '#10b981' },
  uploadBtn: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#eff6ff', paddingHorizontal: 12, paddingVertical: 8, borderRadius: 8, gap: 4, borderWidth: 1, borderColor: '#3b82f6' },
  uploadBtnText: { fontSize: 13, fontWeight: '600', color: '#3b82f6' },
  card: { backgroundColor: '#fff', borderRadius: 12, padding: 14, marginBottom: 10, borderWidth: 1, borderColor: '#e5e7eb' },
  cardRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  cardTitle: { fontSize: 15, fontWeight: '600', color: '#0f172a' },
  cardSub: { fontSize: 13, color: '#64748b', marginTop: 2 },
  cardMeta: { fontSize: 12, color: '#94a3b8', marginTop: 4 },
  cardAmount: { fontSize: 17, fontWeight: '700', color: '#0f172a', marginTop: 4 },
  cardDate: { fontSize: 12, color: '#94a3b8', marginTop: 2 },
  avatar: { width: 44, height: 44, borderRadius: 22, backgroundColor: '#1a1a1a', justifyContent: 'center', alignItems: 'center' },
  avatarText: { fontSize: 18, fontWeight: '700', color: '#fff' },
  voucherIcon: { width: 44, height: 44, borderRadius: 12, justifyContent: 'center', alignItems: 'center' },
  badge: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 12 },
  badgeText: { fontSize: 11, fontWeight: '600' },
  actionRow: { flexDirection: 'row', gap: 8, marginTop: 12, paddingTop: 12, borderTopWidth: 1, borderTopColor: '#f1f5f9' },
  actionSmall: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, paddingVertical: 8, borderRadius: 8, gap: 4 },
  actionSmallText: { fontSize: 13, fontWeight: '600', color: '#fff' },
  empty: { alignItems: 'center', paddingVertical: 40 },
  emptyText: { fontSize: 14, color: '#94a3b8', marginTop: 8 },
  // Reports
  reportCard: { backgroundColor: '#fff', borderRadius: 12, padding: 16, marginBottom: 16, borderWidth: 1, borderColor: '#e5e7eb' },
  reportTitle: { fontSize: 16, fontWeight: '700', color: '#0f172a' },
  reportHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 },
  reportRow: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: '#f1f5f9' },
  reportLabel: { fontSize: 14, color: '#64748b' },
  reportValue: { fontSize: 14, fontWeight: '600', color: '#0f172a' },
  reportItem: { paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: '#f8fafc' },
  reportItemTitle: { fontSize: 13, fontWeight: '600', color: '#0f172a' },
  reportItemSub: { fontSize: 12, color: '#64748b', marginTop: 2 },
  // Report filters
  filterSection: { backgroundColor: '#f8fafc', borderRadius: 12, padding: 16, marginBottom: 16 },
  filterRow: { flexDirection: 'row', gap: 16 },
  filterItem: { flex: 1 },
  filterLabel: { fontSize: 12, fontWeight: '600', color: '#64748b', marginBottom: 6 },
  filterSelect: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: '#fff', borderRadius: 8, borderWidth: 1, borderColor: '#e5e7eb', paddingHorizontal: 12, paddingVertical: 10 },
  filterSelectText: { fontSize: 14, color: '#0f172a' },
  // PDF Button
  pdfBtn: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#2563eb', paddingHorizontal: 12, paddingVertical: 8, borderRadius: 8, gap: 6 },
  pdfBtnText: { fontSize: 13, fontWeight: '600', color: '#fff' },
  // Summary grid
  summaryGrid: { flexDirection: 'row', gap: 10, marginBottom: 16 },
  summaryCard: { flex: 1, borderRadius: 10, padding: 12, alignItems: 'center' },
  summaryValue: { fontSize: 18, fontWeight: '700', color: '#0f172a' },
  summaryLabel: { fontSize: 11, color: '#64748b', marginTop: 4 },
  // Table styles
  tableTitle: { fontSize: 14, fontWeight: '600', color: '#0f172a', marginBottom: 10, marginTop: 8 },
  tableHeader: { flexDirection: 'row', backgroundColor: '#f8fafc', paddingVertical: 10, paddingHorizontal: 8, borderRadius: 8, marginBottom: 4 },
  tableHeaderCell: { fontSize: 12, fontWeight: '600', color: '#64748b' },
  tableRow: { flexDirection: 'row', paddingVertical: 10, paddingHorizontal: 8, borderBottomWidth: 1, borderBottomColor: '#f1f5f9', alignItems: 'center' },
  tableCell: { fontSize: 13, color: '#0f172a' },
  statusBadge: { paddingHorizontal: 8, paddingVertical: 4, borderRadius: 6, alignItems: 'center' },
  statusText: { fontSize: 11, fontWeight: '600', textTransform: 'capitalize' },
  noData: { textAlign: 'center', paddingVertical: 20, color: '#94a3b8', fontSize: 13 },
  // Month picker modal
  pickerModal: { backgroundColor: '#fff', borderRadius: 16, padding: 20, margin: 20, maxHeight: 400 },
  pickerTitle: { fontSize: 16, fontWeight: '700', color: '#0f172a', marginBottom: 16 },
  pickerOption: { paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: '#f1f5f9' },
  pickerOptionText: { fontSize: 14, color: '#0f172a' },
  pickerOptionActive: { color: '#2563eb', fontWeight: '600' },
  // Modals
  modalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end' },
  modalContent: { backgroundColor: '#fff', borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 24, maxHeight: '85%' },
  modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 },
  modalTitle: { fontSize: 18, fontWeight: '700', color: '#0f172a' },
  formGroup: { marginBottom: 14 },
  formLabel: { fontSize: 13, fontWeight: '600', color: '#0f172a', marginBottom: 6 },
  formInput: { backgroundColor: '#f8fafc', borderRadius: 10, borderWidth: 1, borderColor: '#e5e7eb', paddingHorizontal: 14, paddingVertical: 12, fontSize: 14, color: '#0f172a' },
  categoryRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  categoryChip: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 20, backgroundColor: '#f1f5f9', borderWidth: 1, borderColor: '#e5e7eb' },
  categoryChipActive: { backgroundColor: '#1a1a1a', borderColor: '#1a1a1a' },
  categoryChipText: { fontSize: 13, fontWeight: '500', color: '#0f172a', textTransform: 'capitalize' },
  submitBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', backgroundColor: '#1a1a1a', paddingVertical: 14, borderRadius: 12, marginTop: 8, marginBottom: 16 },
  submitBtnText: { fontSize: 15, fontWeight: '700', color: '#fff' },
  // Employee Detail
  profileHeader: { alignItems: 'center', paddingVertical: 16 },
  profileName: { fontSize: 20, fontWeight: '700', color: '#0f172a', marginTop: 12 },
  profileSub: { fontSize: 14, color: '#64748b', marginTop: 4 },
  detailRow: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: '#f1f5f9' },
  detailLabel: { fontSize: 14, color: '#64748b' },
  detailValue: { fontSize: 14, fontWeight: '500', color: '#0f172a' },
  pickerItem: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 14, paddingHorizontal: 16, borderBottomWidth: 1, borderBottomColor: '#f1f5f9' },
  pickerItemActive: { backgroundColor: '#f0fdf4' },
  pickerItemText: { fontSize: 15, color: '#0f172a' },
  pickerItemTextActive: { fontWeight: '600', color: '#16a34a' },
  // Date Picker Styles
  datePickerButton: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#f8fafc', borderRadius: 10, borderWidth: 1, borderColor: '#e5e7eb', paddingHorizontal: 14, paddingVertical: 12, gap: 10 },
  datePickerText: { fontSize: 14, color: '#0f172a', flex: 1 },
  calendarModalContent: { backgroundColor: '#fff', borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 20, paddingBottom: 40 },
  cardActions: { flexDirection: 'row', justifyContent: 'flex-end', paddingTop: 10, borderTopWidth: 1, borderTopColor: '#f1f5f9', marginTop: 10 },
});
