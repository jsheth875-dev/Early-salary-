import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  View, Text, StyleSheet, ScrollView, TouchableOpacity, SafeAreaView, Image,
  ActivityIndicator, RefreshControl, Modal, TextInput, Platform, Alert, Switch, useWindowDimensions,
} from 'react-native';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { router } from 'expo-router';
import axios from 'axios';
import * as Print from 'expo-print';
import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system/legacy';
import { Calendar } from 'react-native-calendars';

import { BACKEND_URL } from "../constants";
import { useAppTheme } from '../theme';
import { configureAuthHeader } from '../lib/auth';
import { downloadGeneratedDocument, emailGeneratedDocument, firstGeneratedDocument, openGeneratedDocument } from '../lib/documents';
import { useLiveDataRefresh } from '../lib/liveRefresh';
import RepaymentScheduleModal from '../components/RepaymentScheduleModal';
import { perfLog, perfNow } from '../lib/performance';
import { useAuth } from '../lib/session';
import KycReviewPanel from '../components/KycReviewPanel';
import EligibilityRulesPanel from '../components/EligibilityRulesPanel';
import AdminPrepaidCards from '../components/AdminPrepaidCards';
import { FONT } from '../lib/fonts';
const showAlert = (t: string, m: string) => {
  if (Platform.OS === 'web') {
    window.alert(`${t}\n${m}`);
  } else {
    Alert.alert(t, m);
  }
};

const getErrorMessage = (error: any, fallback: string) => {
  const detail = error?.response?.data?.detail ?? error?.message;
  if (!detail) return fallback;
  if (typeof detail === 'string') return detail;
  if (Array.isArray(detail)) {
    return detail
      .map((item) => {
        if (typeof item === 'string') return item;
        const location = Array.isArray(item?.loc) ? item.loc.join('.') : '';
        const message = item?.msg || JSON.stringify(item);
        return location ? `${location}: ${message}` : message;
      })
      .join('\n');
  }
  return detail?.message || JSON.stringify(detail);
};

const REPAYMENT_OPTIONS = [
  { months: 1, label: 'Next Salary' },
  { months: 2, label: '2 Months' },
  { months: 3, label: '3 Months' },
  { months: 4, label: '4 Months' },
  { months: 6, label: '6 Months' },
];

const normalizeAllowedRepaymentMonths = (value: any) => {
  const raw = Array.isArray(value) ? value : [];
  const allowed = raw.map((item: any) => Number(item)).filter((item: number) => REPAYMENT_OPTIONS.some(option => option.months === item));
  return allowed.length ? REPAYMENT_OPTIONS.map(option => option.months).filter(month => allowed.includes(month)) : REPAYMENT_OPTIONS.map(option => option.months);
};

type Tab = 'overview' | 'employers' | 'employees' | 'kyc' | 'eligibility' | 'expenses' | 'salary' | 'cards' | 'vouchers' | 'group-health' | 'notifications' | 'settings';
type AdminRefreshOptions = { force?: boolean; automatic?: boolean };

const ADMIN_STALE_TIME_MS: Record<Tab, number> = {
  overview: 60_000,
  employers: 120_000,
  employees: 120_000,
  kyc: Number.POSITIVE_INFINITY,
  eligibility: Number.POSITIVE_INFINITY,
  expenses: 60_000,
  salary: 60_000,
  cards: Number.POSITIVE_INFINITY,
  vouchers: 120_000,
  'group-health': 300_000,
  notifications: Number.POSITIVE_INFINITY,
  settings: Number.POSITIVE_INFINITY,
};

export default function AdminPanel() {
  // Phones / small windows: the sidebar becomes a top bar with scrollable tabs.
  const { width: screenWidth } = useWindowDimensions();
  const isMobile = screenWidth < 820;
  const { colors } = useAppTheme();
  const { token, signOut } = useAuth();
  const mountedAtRef = useRef(perfNow());
  const firstUsableLoggedRef = useRef(false);
  const adminLastFetchedRef = useRef<Record<string, number>>({});
  const adminRequestsInFlightRef = useRef<Record<string, Promise<void>>>({});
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
  const [allSalaryRequests, setAllSalaryRequests] = useState<any[]>([]);
  const [allRepaymentReport, setAllRepaymentReport] = useState<any>(null);
  const [employerRepaymentReport, setEmployerRepaymentReport] = useState<any>(null);

  // Modals
  const [showAddEmployer, setShowAddEmployer] = useState(false);
  const [showAddEmployee, setShowAddEmployee] = useState(false);
  const [showEditUser, setShowEditUser] = useState(false);
  const [editingUser, setEditingUser] = useState<any>(null);
  const [showEmployerPicker, setShowEmployerPicker] = useState(false);
  const [showJoiningDatePicker, setShowJoiningDatePicker] = useState(false);
  const [calendarYear, setCalendarYear] = useState(new Date().getFullYear());
  const [calendarMonth, setCalendarMonth] = useState(new Date().getMonth() + 1);
  const [showYearPicker, setShowYearPicker] = useState(false);
  const [showEmployerPassword, setShowEmployerPassword] = useState(false);
  const [showEmployeePassword, setShowEmployeePassword] = useState(false);
  const [employeeDirectorySearch, setEmployeeDirectorySearch] = useState('');
  const [employeeDirectoryDeptFilter, setEmployeeDirectoryDeptFilter] = useState('');
  const [employeeDirectoryStatusFilter, setEmployeeDirectoryStatusFilter] = useState<'all' | 'active' | 'blocked'>('all');
  const [selectedEmployeeProfile, setSelectedEmployeeProfile] = useState<any>(null);
  const [employerDocument, setEmployerDocument] = useState<any>(null);
  const [companyDocument, setCompanyDocument] = useState<any>(null);
  const [showEditSalaryRequest, setShowEditSalaryRequest] = useState(false);
  const [editingSalaryRequest, setEditingSalaryRequest] = useState<any>(null);
  const [selectedScheduleRequest, setSelectedScheduleRequest] = useState<any>(null);
  const [salaryReportView, setSalaryReportView] = useState<'early_salary' | 'repayment' | 'collection'>('early_salary');
  const [selectedRepaymentIds, setSelectedRepaymentIds] = useState<string[]>([]);

  // Forms
  const [empForm, setEmpForm] = useState({ name: '', email: '', mobile: '', password: '', company_name: '' });
  const [salaryRequestForm, setSalaryRequestForm] = useState({ advance_amount: '', repayment_months: '1' });
  const [employeeForm, setEmployeeForm] = useState({ 
    name: '', email: '', mobile: '', password: '', employer_id: '', 
    monthly_salary: '', designation: '', department: '',
    joining_date: '', bank_account: '', bank_name: '', ifsc_code: '', address: '',
    branch_location: '', supervisor_id: '', supervisor_name: ''
  });
  const [platformSettings, setPlatformSettings] = useState<any>({
    fee_slabs: [],
    platform_fee_type: 'amount',
    platform_fee_percentage: 2,
    annual_roi_percentage: 18,
    processing_fee_type: 'amount',
    processing_fee_amount: 499,
    processing_fee_percentage: 1,
    gst_percentage: 18,
    max_salary_percentage: 50,
    max_withdrawals_per_month: 2,
    min_early_salary_amount: 1000,
    max_early_salary_amount: 100000,
    salary_date: 1,
    allowed_repayment_months: [1, 2, 3, 4, 6],
    reimbursement_enabled: true,
    early_salary_enabled: true,
    credit_card_enabled: true,
    group_health_enabled: true,
  });
  const [newSlab, setNewSlab] = useState({ min_amount: '', max_amount: '', fee: '' });
  const [loadingSettings, setLoadingSettings] = useState(false);
  const [groupHealth, setGroupHealth] = useState<any>(null);
  const [loadingGroupHealth, setLoadingGroupHealth] = useState(false);
  const [quoteFile, setQuoteFile] = useState<any>(null);
  const [policyFile, setPolicyFile] = useState<any>(null);
  const [cardsZipFile, setCardsZipFile] = useState<any>(null);
  const [quoteForm, setQuoteForm] = useState({ insurer_name: '', premium_amount: '', sum_insured: '', benefits: '', notes: '' });
  const [adminNotifications, setAdminNotifications] = useState<any[]>([]);
  const [loadingNotifications, setLoadingNotifications] = useState(false);
  const [notificationImage, setNotificationImage] = useState<any>(null);
  const [notificationForm, setNotificationForm] = useState({
    title: '',
    body: '',
    category: 'system',
    priority: 'normal',
    target_type: 'all',
    employee_id: '',
    deep_link: '/notifications',
    scheduled_time: '',
  });

  useEffect(() => { loadInitialData(); }, []);
  useEffect(() => { if (activeTab === 'notifications') loadAdminNotifications(); }, [activeTab]);
  // Employees who signed up on their own (no employer) in the last 7 days -> shown on the KYC tab.
  const [newUnmappedSignups, setNewUnmappedSignups] = useState(0);
  // Employees -> green speedometer button opens Eligibility with that employee's details filled in.
  const [cibilEmployeeId, setCibilEmployeeId] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    axios
      .get(`${BACKEND_URL}/api/admin/unmapped-signups`, { noCache: true } as any)
      .then((res) => { if (alive) setNewUnmappedSignups(Number(res.data?.count || 0)); })
      .catch(() => {});
    return () => { alive = false; };
  }, [activeTab]);

  useEffect(() => { setSelectedRepaymentIds([]); }, [selectedEmployer?.id, salaryReportView]);

  const runAdminRequest = async (
    resource: string,
    staleTimeMs: number,
    loader: () => Promise<void>,
    options: AdminRefreshOptions = {},
  ) => {
    const lastFetched = adminLastFetchedRef.current[resource] || 0;
    if (options.automatic && lastFetched > 0 && Date.now() - lastFetched < staleTimeMs) return;
    if (adminRequestsInFlightRef.current[resource]) return adminRequestsInFlightRef.current[resource];
    const request = (async () => {
      try {
        await loader();
        adminLastFetchedRef.current[resource] = Date.now();
      } finally {
        delete adminRequestsInFlightRef.current[resource];
      }
    })();
    adminRequestsInFlightRef.current[resource] = request;
    return request;
  };

  const loadInitialData = async (options: AdminRefreshOptions = {}) => {
    const start = perfNow();
    return runAdminRequest('admin-global-data', ADMIN_STALE_TIME_MS[activeTab], async () => {
      const authStart = perfNow();
      if (!token) {
        router.replace('/login');
        return;
      }
      perfLog('Admin auth header restore', perfNow() - authStart);
      const apiStart = perfNow();
      const [empRes, usersRes, salaryRes, repaymentRes] = await Promise.all([
        axios.get(`${BACKEND_URL}/api/admin/employers`),
        axios.get(`${BACKEND_URL}/api/admin/users`),
        axios.get(`${BACKEND_URL}/api/admin/early-salary`),
        axios.get(`${BACKEND_URL}/api/admin/reports/early-salary-repayments`).catch(() => ({ data: { repayments: [], summary: {} } })),
      ]);
      perfLog('Admin initial API batch', perfNow() - apiStart);
      setEmployers(empRes.data.employers || []);
      setAllUsers(usersRes.data.users || []);
      setAllSalaryRequests(salaryRes.data.requests || []);
      setAllRepaymentReport(repaymentRes.data);
      if (!firstUsableLoggedRef.current) {
        firstUsableLoggedRef.current = true;
        perfLog('Admin first usable UI', perfNow() - mountedAtRef.current);
      }
    }, options).catch((e) => {
      console.error(e);
      if (!options.automatic) {
        showAlert('Unable to Load Admin Data', getErrorMessage(e, 'Admin data could not be loaded. Please check backend configuration.'));
      }
    }).finally(() => {
      setLoading(false);
      setRefreshing(false);
      perfLog('Admin initial load total', perfNow() - start);
    });
  };

  const selectEmployer = async (employer: any, options: AdminRefreshOptions = {}) => {
    const start = perfNow();
    setSelectedEmployer(employer);
    setShowEmployerPicker(false);
    setLoadingData(true);
    const resource = `admin-employer-detail:${employer.id}`;
    return runAdminRequest(resource, ADMIN_STALE_TIME_MS[activeTab], async () => {
      await configureAuthHeader();
      const apiStart = perfNow();
      const res = await axios.get(`${BACKEND_URL}/api/admin/employer/${employer.id}/data`);
      const repaymentRes = await axios.get(`${BACKEND_URL}/api/admin/reports/early-salary-repayments?employer_id=${employer.id}`).catch(() => ({ data: { repayments: [], summary: {} } }));
      perfLog('Admin employer detail API', perfNow() - apiStart);
      setEmployerData(res.data);
      setEmployerRepaymentReport(repaymentRes.data);
    }, options).catch((e) => {
      console.error(e);
      if (!options.automatic) showAlert('Error', 'Failed to load employer data');
    }).finally(() => {
      setLoadingData(false);
      perfLog('Admin employer selection total', perfNow() - start);
    });
  };

  const clearFilter = () => { setSelectedEmployer(null); setEmployerData(null); setEmployerRepaymentReport(null); };

  const handleLogout = async () => { await signOut(); router.replace('/login'); };

  const openEditUser = (user: any) => {
    setEditingUser({ ...user, monthly_salary: user?.monthly_salary ? String(user.monthly_salary) : '' });
    setShowEditUser(true);
  };

  const pickCompanyDocument = async (setter = setCompanyDocument) => {
    const result = await DocumentPicker.getDocumentAsync({
      type: ['application/pdf', 'image/*'],
      copyToCacheDirectory: true,
    });
    if (!result.canceled && result.assets?.length) setter(result.assets[0]);
  };

  const readFileAsBase64 = async (file: any) => {
    if (Platform.OS === 'web') {
      const response = await fetch(file.uri);
      const blob = await response.blob();
      return await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onloadend = () => resolve(String(reader.result || '').split(',')[1] || '');
        reader.onerror = reject;
        reader.readAsDataURL(blob);
      });
    }
    return await FileSystem.readAsStringAsync(file.uri, { encoding: FileSystem.EncodingType.Base64 });
  };

  const loadAdminNotifications = async () => {
    setLoadingNotifications(true);
    try {
      await configureAuthHeader();
      const res = await axios.get(`${BACKEND_URL}/api/admin/notifications`);
      setAdminNotifications(res.data.notifications || []);
    } catch (error: any) {
      showAlert('Error', error.response?.data?.detail || 'Failed to load notifications');
    } finally {
      setLoadingNotifications(false);
    }
  };

  const pickNotificationImage = async () => {
    const result = await DocumentPicker.getDocumentAsync({ type: ['image/*'], copyToCacheDirectory: true });
    if (!result.canceled && result.assets?.length) setNotificationImage(result.assets[0]);
  };

  const handleCreateNotification = async (sendNow = true) => {
    if (!notificationForm.title.trim() || !notificationForm.body.trim()) {
      showAlert('Error', 'Enter notification title and message');
      return;
    }
    if (notificationForm.target_type === 'employee' && !notificationForm.employee_id.trim()) {
      showAlert('Error', 'Enter employee ID');
      return;
    }
    try {
      await configureAuthHeader();
      let image = '';
      if (notificationImage) {
        const imageBase64 = await readFileAsBase64(notificationImage);
        image = `data:${notificationImage.mimeType || 'image/png'};base64,${imageBase64}`;
      }
      await axios.post(`${BACKEND_URL}/api/admin/notifications`, {
        ...notificationForm,
        employer_id: notificationForm.target_type === 'corporate' ? selectedEmployer?.id || '' : '',
        image,
        send_now: sendNow,
      });
      setNotificationForm({ title: '', body: '', category: 'system', priority: 'normal', target_type: 'all', employee_id: '', deep_link: '/notifications', scheduled_time: '' });
      setNotificationImage(null);
      await loadAdminNotifications();
      showAlert('Success', sendNow ? 'Notification sent' : 'Notification scheduled');
    } catch (error: any) {
      showAlert('Error', error.response?.data?.detail || 'Failed to create notification');
    }
  };

  // --- Add Employer ---
  const handleAddEmployer = async () => {
    if (!empForm.name || !empForm.email || !empForm.password) {
      showAlert('Error', 'Fill Name, Email and Password'); return;
    }
    if (!employerDocument) {
      showAlert('Error', 'Upload company verification document'); return;
    }
    try {
      const employerDocumentBase64 = await readFileAsBase64(employerDocument);
      const res = await axios.post(`${BACKEND_URL}/api/admin/employers/create`, {
        ...empForm,
        company_document_name: employerDocument.name || 'company-verification.pdf',
        company_document_type: employerDocument.mimeType || 'application/pdf',
        company_document_base64: employerDocumentBase64,
      });
      if (res.data.success) {
        showAlert('Success', 'Employer created');
        setShowAddEmployer(false);
        setEmpForm({ name: '', email: '', mobile: '', password: '', company_name: '' });
        setEmployerDocument(null);
        loadInitialData();
      }
    } catch (e: any) { showAlert('Error', e.response?.data?.detail || 'Failed'); }
  };

  // --- Add Employee under Employer ---
  const handleAddEmployee = async () => {
    if (!employeeForm.name || !employeeForm.email || !employeeForm.password || !employeeForm.employer_id || !employeeForm.joining_date || !employeeForm.monthly_salary) {
      showAlert('Error', 'Fill Name, Email, Password, Monthly Salary, Joining Date and select Employer'); return;
    }
    if (!companyDocument) {
      showAlert('Error', 'Upload company verification document'); return;
    }
    try {
      const companyDocumentBase64 = await readFileAsBase64(companyDocument);
      const res = await axios.post(`${BACKEND_URL}/api/admin/employees/create`, {
        ...employeeForm, monthly_salary: parseFloat(employeeForm.monthly_salary) || 0,
        company_document_name: companyDocument.name || 'company-verification.pdf',
        company_document_type: companyDocument.mimeType || 'application/pdf',
        company_document_base64: companyDocumentBase64,
      });
      if (res.data.success) {
        showAlert('Success', 'Employee added');
        setShowAddEmployee(false);
        setEmployeeForm({ 
          name: '', email: '', mobile: '', password: '', employer_id: '', 
          monthly_salary: '', designation: '', department: '',
          joining_date: '', bank_account: '', bank_name: '', ifsc_code: '', address: '',
          branch_location: '', supervisor_id: '', supervisor_name: ''
        });
        setCompanyDocument(null);
        loadInitialData();
        if (selectedEmployer) selectEmployer(selectedEmployer);
      }
    } catch (e: any) { showAlert('Error', e.response?.data?.detail || 'Failed'); }
  };

  const handleUpdateUser = async () => {
    if (!editingUser?.id || !editingUser?.name || !editingUser?.email) {
      showAlert('Error', 'Please fill Name and Email');
      return;
    }
    try {
      const payload: any = {
        name: editingUser.name || '',
        email: editingUser.email || '',
        mobile: editingUser.mobile || '',
        company_name: editingUser.company_name || '',
        designation: editingUser.designation || '',
        department: editingUser.department || '',
        joining_date: editingUser.joining_date || '',
        bank_account: editingUser.bank_account || '',
        bank_name: editingUser.bank_name || '',
        ifsc_code: editingUser.ifsc_code || '',
        address: editingUser.address || '',
        branch_location: editingUser.branch_location || '',
        supervisor_id: editingUser.supervisor_id || '',
        supervisor_name: editingUser.supervisor_name || '',
        employer_id: editingUser.employer_id || '',
        employer_name: editingUser.employer_name || '',
      };
      if (editingUser.role === 'employee') {
        payload.monthly_salary = parseFloat(editingUser.monthly_salary) || 0;
      }
      const res = await axios.put(`${BACKEND_URL}/api/admin/users/${editingUser.id}`, payload);
      if (res.data.success) {
        showAlert('Success', 'Details updated');
        setShowEditUser(false);
        setEditingUser(null);
        await loadInitialData();
        if (selectedEmployer) selectEmployer(selectedEmployer);
      }
    } catch (e: any) {
      showAlert('Error', e.response?.data?.detail || 'Failed to update details');
    }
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
      if (action === 'rejected') {
        const confirmed = Platform.OS === 'web'
          ? window.confirm('Reject this early salary request? The employee will be notified.')
          : true;
        if (!confirmed) return;
        await axios.put(`${BACKEND_URL}/api/employer/early-salary/${id}/approve?action=rejected`);
        showAlert('Success', 'Early salary request rejected');
      } else if (action === 'disbursed') {
        await axios.put(`${BACKEND_URL}/api/admin/early-salary/${id}/disburse`);
        showAlert('Success', 'Early salary request disbursed');
      } else {
        showAlert('Error', 'Unsupported salary action');
        return;
      }
      if (selectedEmployer) {
        selectEmployer(selectedEmployer);
      } else {
        loadInitialData();
      }
    } catch (e: any) { showAlert('Error', getErrorMessage(e, 'Failed to update early salary request')); }
  };

  const openSalaryRequestEdit = async (req: any) => {
    const employerId = req.employer_id || selectedEmployer?.id || '';
    let allowedMonths = normalizeAllowedRepaymentMonths(platformSettings.allowed_repayment_months);
    if (employerId) {
      try {
        await configureAuthHeader();
        const res = await axios.get(`${BACKEND_URL}/api/admin/platform-settings?employer_id=${employerId}`);
        if (res.data.settings) {
          allowedMonths = normalizeAllowedRepaymentMonths(res.data.settings.allowed_repayment_months);
          setPlatformSettings({
            ...res.data.settings,
            allowed_repayment_months: allowedMonths,
          });
        }
      } catch (e) {
        console.warn('Unable to load repayment options for request edit:', e);
      }
    }
    const requestMonths = Number(req.repayment_months || 1);
    setEditingSalaryRequest(req);
    setSalaryRequestForm({
      advance_amount: String(req.advance_amount || ''),
      repayment_months: String(allowedMonths.includes(requestMonths) ? requestMonths : allowedMonths[0]),
    });
    setShowEditSalaryRequest(true);
  };

  const handleModifySalaryRequest = async () => {
    if (!editingSalaryRequest?.id) return;
    const advanceAmount = parseFloat(salaryRequestForm.advance_amount);
    const repaymentMonths = parseInt(salaryRequestForm.repayment_months, 10);
    if (!advanceAmount || advanceAmount <= 0) {
      showAlert('Error', 'Enter a valid advance amount');
      return;
    }
    if (!normalizeAllowedRepaymentMonths(platformSettings.allowed_repayment_months).includes(repaymentMonths)) {
      showAlert('Error', 'Selected repayment option is not enabled');
      return;
    }
    try {
      await axios.put(`${BACKEND_URL}/api/admin/early-salary/${editingSalaryRequest.id}/modify`, {
        advance_amount: advanceAmount,
        repayment_months: repaymentMonths || 1,
      });
      showAlert('Success', 'Early salary request modified');
      setShowEditSalaryRequest(false);
      setEditingSalaryRequest(null);
      if (selectedEmployer) {
        selectEmployer(selectedEmployer);
      } else {
        loadInitialData();
      }
    } catch (e: any) {
      showAlert('Error', getErrorMessage(e, 'Failed to modify early salary request'));
    }
  };

  const handleDocumentAction = async (record: any, action: 'view' | 'download' | 'email') => {
    const doc = firstGeneratedDocument(record);
    if (!doc?.id) {
      showAlert('Document Pending', 'Advice document is not generated yet. Refresh after final approval or disbursement.');
      return;
    }
    try {
      if (action === 'view') await openGeneratedDocument(doc.id, doc.document_name);
      if (action === 'download') await downloadGeneratedDocument(doc.id, doc.document_name);
      if (action === 'email') {
        await emailGeneratedDocument(doc.id);
        showAlert('Success', 'Advice sent by email');
      }
    } catch (e: any) {
      showAlert('Error', e.response?.data?.detail || 'Unable to process advice document');
    }
  };

  const handleMarkRepaymentPaid = async (installment: any) => {
    const confirmed = Platform.OS === 'web'
      ? window.confirm(`Mark installment ${installment.installment_number} for ${installment.employee_name || installment.employee_id} as paid?`)
      : true;
    if (!confirmed) return;
    try {
      await axios.put(`${BACKEND_URL}/api/admin/repayments/${installment.id}/mark-paid`, {
        paid_amount: installment.due_amount || 0,
        marked_by: 'admin',
      });
      showAlert('Success', 'Repayment marked paid');
      setSelectedRepaymentIds([]);
      await refreshSalaryData();
    } catch (e: any) { showAlert('Error', getErrorMessage(e, 'Failed to mark paid')); }
  };

  const refreshSalaryData = async (options: AdminRefreshOptions = {}) => {
    if (selectedEmployer) {
      await selectEmployer(selectedEmployer, options);
    } else {
      await loadInitialData(options);
    }
  };

  const isAdminFormActive = () =>
    showAddEmployer ||
    showAddEmployee ||
    showEditUser ||
    showEditSalaryRequest ||
    showEmployerPicker ||
    showJoiningDatePicker ||
    !!selectedEmployeeProfile ||
    !!selectedScheduleRequest ||
    !!quoteFile ||
    !!policyFile ||
    !!cardsZipFile ||
    !!notificationImage;

  const getActiveAdminResource = () => {
    if (selectedEmployer && ['overview', 'employees', 'expenses', 'salary', 'vouchers'].includes(activeTab)) {
      return `admin-employer-detail:${selectedEmployer.id}`;
    }
    if (activeTab === 'group-health') {
      return selectedEmployer ? `admin-group-health:${selectedEmployer.id}` : 'admin-group-health';
    }
    return 'admin-global-data';
  };

  const refreshActiveAdminResource = async (options: AdminRefreshOptions = {}) => {
    if (activeTab === 'settings' || activeTab === 'notifications' || activeTab === 'kyc' || activeTab === 'eligibility' || activeTab === 'cards') return;
    if (activeTab === 'group-health') return loadGroupHealth(options);
    return refreshSalaryData(options);
  };

  useLiveDataRefresh(
    useCallback(() => refreshActiveAdminResource({ automatic: true }), [activeTab, selectedEmployer?.id]),
    [activeTab, selectedEmployer?.id],
    {
      enabled: !loading,
      intervalMs: 60000,
      resource: getActiveAdminResource(),
      staleTimeMs: ADMIN_STALE_TIME_MS[activeTab],
      getLastFetched: () => adminLastFetchedRef.current[getActiveAdminResource()] || 0,
      isResourceVisible: () => !isAdminFormActive(),
    },
  );

  const toggleRepaymentSelection = (id: string) => {
    if (!id) return;
    setSelectedRepaymentIds(current =>
      current.includes(id) ? current.filter(item => item !== id) : [...current, id]
    );
  };

  const handleSelectAllUnpaidRepayments = () => {
    const unpaidIds = (repaymentReport?.repayments || [])
      .filter((row: any) => row.status !== 'paid' && row.id)
      .map((row: any) => row.id);
    setSelectedRepaymentIds(unpaidIds);
  };

  const handleBulkMarkRepaymentsPaid = async () => {
    const selectedRows = (repaymentReport?.repayments || [])
      .filter((row: any) => selectedRepaymentIds.includes(row.id) && row.status !== 'paid');
    if (selectedRows.length === 0) {
      showAlert('Select Installments', 'Select at least one unpaid installment.');
      return;
    }
    const totalAmount = selectedRows.reduce((sum: number, row: any) => sum + Number(row.due_amount || 0), 0);
    const confirmed = Platform.OS === 'web'
      ? window.confirm(`Mark ${selectedRows.length} installments worth Rs. ${totalAmount.toLocaleString()} as paid?`)
      : true;
    if (!confirmed) return;
    try {
      const response = await axios.put(`${BACKEND_URL}/api/admin/repayments/bulk-mark-paid`, {
        installment_ids: selectedRows.map((row: any) => row.id),
        marked_by: 'admin',
      });
      setSelectedRepaymentIds([]);
      const failedCount = response.data?.failed_count || 0;
      showAlert(failedCount ? 'Partial Success' : 'Success', response.data?.message || `${selectedRows.length} installments marked paid`);
      await refreshSalaryData();
    } catch (e: any) {
      showAlert('Error', getErrorMessage(e, 'Failed to mark selected installments paid'));
      await refreshSalaryData();
    }
  };

  // --- Settings ---
  const loadSettings = async () => {
    setLoadingSettings(true);
    try {
      await configureAuthHeader();
      // Load settings for selected employer, or global settings if none selected
      const url = selectedEmployer 
        ? `${BACKEND_URL}/api/admin/platform-settings?employer_id=${selectedEmployer.id}`
        : `${BACKEND_URL}/api/admin/platform-settings`;
      const res = await axios.get(url);
      if (res.data.settings) {
        setPlatformSettings({
          ...res.data.settings,
          allowed_repayment_months: normalizeAllowedRepaymentMonths(res.data.settings.allowed_repayment_months),
        });
      }
    } catch (e) { console.error(e); }
    finally { setLoadingSettings(false); }
  };

  const handleSaveSettings = async () => {
    try {
      await configureAuthHeader();
      // Save settings for selected employer, or global settings if none selected
      const url = selectedEmployer 
        ? `${BACKEND_URL}/api/admin/platform-settings?employer_id=${selectedEmployer.id}`
        : `${BACKEND_URL}/api/admin/platform-settings`;
      const res = await axios.put(url, {
        max_salary_percentage: platformSettings.max_salary_percentage,
        platform_fee_type: platformSettings.platform_fee_type || 'amount',
        platform_fee_percentage: platformSettings.platform_fee_percentage,
        annual_roi_percentage: platformSettings.annual_roi_percentage,
        processing_fee_type: platformSettings.processing_fee_type || 'amount',
        processing_fee_amount: platformSettings.processing_fee_amount,
        processing_fee_percentage: platformSettings.processing_fee_percentage,
        gst_percentage: platformSettings.gst_percentage ?? 18,
        max_withdrawals_per_month: platformSettings.max_withdrawals_per_month,
        min_early_salary_amount: platformSettings.min_early_salary_amount,
        max_early_salary_amount: platformSettings.max_early_salary_amount,
        salary_date: platformSettings.salary_date,
        allowed_repayment_months: normalizeAllowedRepaymentMonths(platformSettings.allowed_repayment_months),
        reimbursement_enabled: platformSettings.reimbursement_enabled !== false,
        early_salary_enabled: platformSettings.early_salary_enabled !== false,
        credit_card_enabled: platformSettings.credit_card_enabled !== false,
        group_health_enabled: platformSettings.group_health_enabled !== false,
      });
      if (res.data.success) {
        showAlert('Success', `Settings saved for ${selectedEmployer ? selectedEmployer.name : 'Global Platform'}`);
        setPlatformSettings({
          ...res.data.settings,
          allowed_repayment_months: normalizeAllowedRepaymentMonths(res.data.settings?.allowed_repayment_months),
        });
      }
    } catch (e: any) { showAlert('Error', e.response?.data?.detail || 'Failed to save settings'); }
  };

  const refreshSelectedEmployerLogo = (logo: { company_logo_name: string; company_logo_type: string; company_logo_base64: string }) => {
    if (!selectedEmployer) return;
    const updated = { ...selectedEmployer, ...logo };
    setSelectedEmployer(updated);
    setEmployers(current => current.map(emp => emp.id === selectedEmployer.id ? { ...emp, ...logo } : emp));
    if (employerData?.employer) {
      setEmployerData({ ...employerData, employer: { ...employerData.employer, ...logo } });
    }
  };

  const handlePickEmployerLogo = async () => {
    if (!selectedEmployer) {
      showAlert('Select Employer', 'Select an employer before uploading a logo');
      return;
    }
    const result = await DocumentPicker.getDocumentAsync({
      type: ['image/png', 'image/jpeg', 'image/webp', 'image/*'],
      copyToCacheDirectory: true,
    });
    if (result.canceled || !result.assets?.length) return;
    const logo = result.assets[0];
    try {
      await configureAuthHeader();
      const logoBase64 = await readFileAsBase64(logo);
      await axios.put(`${BACKEND_URL}/api/admin/users/${selectedEmployer.id}`, {
        company_logo_name: logo.name || 'company-logo.png',
        company_logo_type: logo.mimeType || 'image/png',
        company_logo_base64: logoBase64,
      });
      refreshSelectedEmployerLogo({
        company_logo_name: logo.name || 'company-logo.png',
        company_logo_type: logo.mimeType || 'image/png',
        company_logo_base64: logoBase64,
      });
      showAlert('Logo Saved', 'Employer white-label logo updated');
    } catch (e: any) {
      showAlert('Error', e.response?.data?.detail || 'Failed to save employer logo');
    }
  };

  const handleRemoveEmployerLogo = async () => {
    if (!selectedEmployer) return;
    try {
      await configureAuthHeader();
      await axios.put(`${BACKEND_URL}/api/admin/users/${selectedEmployer.id}`, {
        company_logo_name: '',
        company_logo_type: '',
        company_logo_base64: '',
      });
      refreshSelectedEmployerLogo({ company_logo_name: '', company_logo_type: '', company_logo_base64: '' });
      showAlert('Logo Removed', 'Employer logo removed');
    } catch (e: any) {
      showAlert('Error', e.response?.data?.detail || 'Failed to remove employer logo');
    }
  };

  const loadGroupHealth = async (options: AdminRefreshOptions = {}) => {
    setLoadingGroupHealth(true);
    const resource = selectedEmployer ? `admin-group-health:${selectedEmployer.id}` : 'admin-group-health';
    return runAdminRequest(resource, ADMIN_STALE_TIME_MS['group-health'], async () => {
      await configureAuthHeader();
      const url = selectedEmployer
        ? `${BACKEND_URL}/api/admin/group-health?employer_id=${selectedEmployer.id}`
        : `${BACKEND_URL}/api/admin/group-health`;
      const res = await axios.get(url);
      setGroupHealth(res.data.programs?.[0] || null);
    }, options).catch((e) => {
      console.error(e);
      if (!options.automatic) showAlert('Error', 'Unable to load group health data');
    }).finally(() => {
      setLoadingGroupHealth(false);
    });
  };

  const pickGroupHealthFile = async (setter: (file: any) => void, zip = false) => {
    const result = await DocumentPicker.getDocumentAsync({
      type: zip ? ['application/zip', 'application/x-zip-compressed'] : ['application/pdf', 'image/*'],
      copyToCacheDirectory: true,
    });
    if (!result.canceled && result.assets?.length) setter(result.assets[0]);
  };

  const ensureSelectedEmployer = () => {
    if (!selectedEmployer) {
      showAlert('Select Employer', 'Select an employer first');
      return false;
    }
    return true;
  };

  const handleEnableGroupHealth = async () => {
    if (!ensureSelectedEmployer()) return;
    try {
      await axios.post(`${BACKEND_URL}/api/admin/group-health/${selectedEmployer.id}/enable`);
      await loadGroupHealth();
      showAlert('Enabled', 'Group health enabled for this employer');
    } catch (e: any) {
      showAlert('Error', e.response?.data?.detail || 'Failed to enable group health');
    }
  };

  const handleUploadQuote = async () => {
    if (!ensureSelectedEmployer()) return;
    if (!quoteFile) return showAlert('Missing PDF', 'Upload quotation PDF');
    if (!quoteForm.insurer_name.trim()) return showAlert('Missing Details', 'Enter insurer/company name');
    try {
      const documentBase64 = await readFileAsBase64(quoteFile);
      await axios.post(`${BACKEND_URL}/api/admin/group-health/${selectedEmployer.id}/quotes`, {
        ...quoteForm,
        premium_amount: parseFloat(quoteForm.premium_amount) || 0,
        sum_insured: parseFloat(quoteForm.sum_insured) || 0,
        document_name: quoteFile.name || 'group-health-quotation.pdf',
        document_type: quoteFile.mimeType || 'application/pdf',
        document_base64: documentBase64,
      });
      setQuoteForm({ insurer_name: '', premium_amount: '', sum_insured: '', benefits: '', notes: '' });
      setQuoteFile(null);
      await loadGroupHealth();
      showAlert('Uploaded', 'Quotation uploaded and employee data locked');
    } catch (e: any) {
      showAlert('Error', e.response?.data?.detail || 'Failed to upload quotation');
    }
  };

  const handleQuoteStatus = async (quoteId: string, status: string) => {
    try {
      await axios.patch(`${BACKEND_URL}/api/admin/group-health/quotes/${quoteId}`, { status });
      await loadGroupHealth();
    } catch (e: any) {
      showAlert('Error', e.response?.data?.detail || 'Failed to update quotation');
    }
  };

  const handleUploadPolicy = async () => {
    if (!ensureSelectedEmployer()) return;
    if (!policyFile) return showAlert('Missing PDF', 'Upload policy document');
    try {
      const documentBase64 = await readFileAsBase64(policyFile);
      await axios.post(`${BACKEND_URL}/api/admin/group-health/${selectedEmployer.id}/policy`, {
        approved_quote_id: groupHealth?.program?.approved_quote_id || '',
        document_name: policyFile.name || 'group-health-policy.pdf',
        document_type: policyFile.mimeType || 'application/pdf',
        document_base64: documentBase64,
      });
      setPolicyFile(null);
      await loadGroupHealth();
      showAlert('Uploaded', 'Policy document uploaded');
    } catch (e: any) {
      showAlert('Error', e.response?.data?.detail || 'Failed to upload policy');
    }
  };

  const handleUploadHealthCards = async () => {
    if (!ensureSelectedEmployer()) return;
    if (!cardsZipFile) return showAlert('Missing ZIP', 'Upload ZIP named by employee ID');
    try {
      const zipBase64 = await readFileAsBase64(cardsZipFile);
      const res = await axios.post(`${BACKEND_URL}/api/admin/group-health/${selectedEmployer.id}/cards/bulk`, {
        zip_name: cardsZipFile.name || 'health-cards.zip',
        zip_base64: zipBase64,
      });
      setCardsZipFile(null);
      await loadGroupHealth();
      showAlert('Uploaded', `${res.data.uploaded?.length || 0} health cards uploaded`);
    } catch (e: any) {
      showAlert('Error', e.response?.data?.detail || 'Failed to upload health cards');
    }
  };

  const handleDownloadGroupHealthCensus = () => {
    if (!ensureSelectedEmployer()) return;
    const url = `${BACKEND_URL}/api/group-health/${selectedEmployer.id}/census/download`;
    if (Platform.OS === 'web') {
      window.open(url, '_blank');
    } else {
      showAlert('Download', 'Census download is available from the web admin panel.');
    }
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
    const totalSalary = salaryRequests.filter((r: any) => r.status === 'disbursed').reduce((sum: number, r: any) => sum + (r.disbursed_amount || 0), 0);
    const totalExpenses = expenses.reduce((sum: number, e: any) => sum + (e.status === 'approved' ? (e.amount || 0) : 0), 0);
    const totalVouchers = vouchers.reduce((sum: number, v: any) => sum + (v.total || 0), 0);
    
    const salaryRows = salaryRequests.map((r: any) => `
      <tr>
        <td style="padding: 8px; border-bottom: 1px solid #eee;">${r.request_date ? new Date(r.request_date).toLocaleDateString() : '-'}</td>
        <td style="padding: 8px; border-bottom: 1px solid #eee;">${r.employee_name || r.employee_id}</td>
        <td style="padding: 8px; border-bottom: 1px solid #eee;">₹${(r.advance_amount || 0).toLocaleString()}</td>
        <td style="padding: 8px; border-bottom: 1px solid #eee;">₹${r.platform_fee || 0}</td>
        <td style="padding: 8px; border-bottom: 1px solid #eee;">₹${(r.disbursed_amount || 0).toLocaleString()}</td>
        <td style="padding: 8px; border-bottom: 1px solid #eee;"><span style="background: ${r.status === 'approved' || r.status === 'disbursed' ? '#E4F4EE' : r.status === 'pending' ? '#E4F4EE' : '#FBE9EB'}; padding: 3px 8px; border-radius: 4px;">${r.status}</span></td>
      </tr>
    `).join('');
    
    const expenseRows = expenses.map((e: any) => `
      <tr>
        <td style="padding: 8px; border-bottom: 1px solid #eee;">${e.submitted_at ? new Date(e.submitted_at).toLocaleDateString() : '-'}</td>
        <td style="padding: 8px; border-bottom: 1px solid #eee;">${e.employee_name || e.employee_id}</td>
        <td style="padding: 8px; border-bottom: 1px solid #eee;">${e.category || '-'}</td>
        <td style="padding: 8px; border-bottom: 1px solid #eee;">₹${(e.amount || 0).toLocaleString()}</td>
        <td style="padding: 8px; border-bottom: 1px solid #eee;">${e.description || '-'}</td>
        <td style="padding: 8px; border-bottom: 1px solid #eee;"><span style="background: ${e.status === 'approved' ? '#E4F4EE' : e.status === 'pending' ? '#E4F4EE' : '#FBE9EB'}; padding: 3px 8px; border-radius: 4px;">${e.status}</span></td>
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
          body { font-family: Arial, sans-serif; padding: 0; margin: 0; background: #F7F9F8; color: #101C17; }
          .page { padding: 34px; }
          .cover { background: #003D2B; color: #fff; padding: 28px; border-radius: 16px; margin-bottom: 24px; }
          .brand { font-size: 14px; font-weight: 400; letter-spacing: 1.2px; text-transform: uppercase; color: #BFE6D5; }
          .header h1 { margin: 8px 0 6px; font-size: 28px; font-weight: 400; }
          .header p { margin: 4px 0; color: #E4F4EE; font-size: 15px; }
          .summary { display: flex; gap: 12px; margin-bottom: 24px; }
          .summary-card { flex: 1; background: #fff; padding: 16px; border-radius: 12px; border: 1px solid #E8F5EF; }
          .summary-value { font-size: 22px; font-weight: 400; color: #101C17; }
          .summary-label { font-size: 13px; color: #566A5F; margin-top: 5px; font-weight: 400; text-transform: uppercase; }
          .section { margin-bottom: 24px; background: #fff; border: 1px solid #E8F5EF; border-radius: 14px; padding: 16px; page-break-inside: avoid; }
          .section h2 { font-size: 18px; font-weight: 400; color: #101C17; margin: 0 0 12px; }
          table { width: 100%; border-collapse: collapse; font-size: 13px; }
          th { background: #F1F7F4; padding: 10px 8px; text-align: left; border-bottom: 1px solid #BFE6D5; color: #046A4D; text-transform: uppercase; font-size: 12px; font-weight: 400; }
          td { color: #2D3F35; }
          .generated { font-size: 13px; color: #566A5F; margin-top: 24px; text-align: center; }
        </style>
      </head>
      <body>
        <div class="page">
        <div class="cover header">
          <div class="brand">EarlySalary Admin Report</div>
          <h1>${employerName}</h1>
          <p>Email: ${selectedEmployer.email || '-'} | Company: ${selectedEmployer.company_name || '-'}</p>
          <p>Generated by Super Admin | ${new Date().toLocaleDateString()}</p>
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
        </div>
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
  useEffect(() => { if (activeTab === 'group-health') loadGroupHealth(); }, [activeTab, selectedEmployer]);

  const getStatusStyle = (status: string) => {
    switch (status) {
      case 'approved': case 'disbursed': return { bg: '#E4F4EE', text: '#046A4D' };
      case 'pending': case 'pending_supervisor': case 'pending_employer': return { bg: '#E4F4EE', text: '#046A4D' };
      case 'rejected': return { bg: '#FBE9EB', text: '#C62B3A' };
      default: return { bg: '#F1F7F4', text: '#566A5F' };
    }
  };

  const filteredEmployers = employers.filter(e =>
    (e.name || '').toLowerCase().includes(searchQuery.toLowerCase()) ||
    (e.email || '').toLowerCase().includes(searchQuery.toLowerCase()) ||
    (e.company_name || '').toLowerCase().includes(searchQuery.toLowerCase())
  );

  const employerDisplayName = (employer: any) =>
    employer?.company_name || employer?.name || employer?.email || 'Unknown Employer';

  const employerContactLabel = (employer: any) =>
    [employer?.name, employer?.email].filter(Boolean).join(' | ') || '-';

  if (loading) return <View style={[s.center, { backgroundColor: colors.background }]}><ActivityIndicator size="large" color={colors.primary} /></View>;

  const analytics = employerData?.analytics;
  const employees = employerData?.employees || [];
  const expenses = employerData?.expenses || [];
  const salaryRequests = selectedEmployer ? (employerData?.salary_requests || []) : allSalaryRequests;
  const repaymentReport = selectedEmployer ? employerRepaymentReport : allRepaymentReport;
  const vouchers = employerData?.vouchers || [];
  const withdrawals = employerData?.withdrawals || [];
  const supervisorOptions = (selectedEmployer ? employees : allUsers.filter((u: any) => u.role === 'employee'))
    .filter((u: any) => u.id !== editingUser?.id && u.email !== employeeForm.email);
  const totalEmployees = allUsers.filter((u: any) => u.role === 'employee').length;
  const totalSalaryPaid = allSalaryRequests
    .filter((r: any) => r.status === 'disbursed')
    .reduce((sum: number, r: any) => sum + Number(r.disbursed_amount || r.advance_amount || 0), 0);
  const totalExpenseCount = employers.reduce((sum: number, emp: any) => sum + Number(emp.expense_count || 0), 0);
  const totalVoucherCount = employers.reduce((sum: number, emp: any) => sum + Number(emp.voucher_count || 0), 0);
  const recentEmployers = [...employers]
    .sort((a: any, b: any) => String(b.created_at || '').localeCompare(String(a.created_at || '')))
    .slice(0, 5);
  const recentTransactions = [...allSalaryRequests]
    .sort((a: any, b: any) => String(b.request_date || '').localeCompare(String(a.request_date || '')))
    .slice(0, 4);
  const employeeList = selectedEmployer ? employees : allUsers.filter((u: any) => u.role === 'employee');
  const pendingExpenseCount = expenses.filter((e: any) => ['pending', 'pending_employer'].includes(e.status)).length;
  const approvedExpenseAmount = expenses.filter((e: any) => e.status === 'approved').reduce((sum: number, e: any) => sum + Number(e.amount || 0), 0);
  const pendingSalaryCount = salaryRequests.filter((r: any) => r.status === 'pending').length;
  const approvedSalaryCount = salaryRequests.filter((r: any) => r.status === 'approved').length;
  const disbursedSalaryAmount = salaryRequests.filter((r: any) => r.status === 'disbursed').reduce((sum: number, r: any) => sum + Number(r.disbursed_amount || r.advance_amount || 0), 0);
  const repaymentRows = repaymentReport?.repayments || [];
  const totalCollected = repaymentRows.reduce((sum: number, r: any) => sum + Number(r.paid_amount || 0), 0);
  const totalOutstanding = repaymentRows.reduce((sum: number, r: any) => sum + Math.max(0, Number(r.due_amount || 0) - Number(r.paid_amount || 0)), 0);
  const overdueCollection = repaymentRows
    .filter((r: any) => r.status === 'overdue')
    .reduce((sum: number, r: any) => sum + Math.max(0, Number(r.due_amount || 0) - Number(r.paid_amount || 0)), 0);
  const activeLoanCount = salaryRequests.filter((r: any) => ['approved', 'disbursed'].includes(r.status) && (r.repayment_status || 'pending') !== 'paid').length;
  const unpaidRepaymentRows = repaymentRows.filter((r: any) => r.status !== 'paid' && r.id);
  const selectedRepaymentRows = unpaidRepaymentRows.filter((r: any) => selectedRepaymentIds.includes(r.id));
  const selectedRepaymentAmount = selectedRepaymentRows.reduce((sum: number, r: any) => sum + Number(r.due_amount || 0), 0);
  const voucherIssuedAmount = vouchers.reduce((sum: number, v: any) => sum + Number(v.total || 0), 0);
  const voucherBalanceAmount = vouchers.reduce((sum: number, v: any) => sum + Number(v.balance || 0), 0);
  const groupHealthFacilityEnabled = groupHealth?.facility_enabled !== false;
  const employeeDirectoryDepartments = Array.from(new Set(
    employeeList.map((employee: any) => String(employee.department || '').trim()).filter(Boolean)
  )).sort();
  const filteredEmployeeList = employeeList.filter((employee: any) => {
    const query = employeeDirectorySearch.trim().toLowerCase();
    const queryMatch = !query || [
      employee.name,
      employee.email,
      employee.mobile,
      employee.employee_id,
      employee.employer_name,
      employee.designation,
      employee.department,
    ].some((value) => String(value || '').toLowerCase().includes(query));
    const deptMatch = !employeeDirectoryDeptFilter || String(employee.department || '').toLowerCase() === employeeDirectoryDeptFilter.toLowerCase();
    const statusMatch =
      employeeDirectoryStatusFilter === 'all' ||
      (employeeDirectoryStatusFilter === 'blocked' ? !!employee.is_blocked : !employee.is_blocked);
    return queryMatch && deptMatch && statusMatch;
  });
  const getAdminEmployeeDashboard = (employee: any) => {
    const employeeKeys = new Set([employee?.employee_id, employee?.id, employee?.email].filter(Boolean).map(String));
    const belongsToEmployee = (record: any) => [
      record?.employee_id,
      record?.employee_user_id,
      record?.user_id,
      record?.employee_email,
    ].some((value) => value && employeeKeys.has(String(value)));
    const employeeExpenses = expenses.filter(belongsToEmployee);
    const employeeSalaryRequests = salaryRequests.filter(belongsToEmployee);
    const employeeVouchers = vouchers.filter(belongsToEmployee);
    const employeeWithdrawals = withdrawals.filter(belongsToEmployee);
    return {
      expenseClaimed: employeeExpenses.reduce((sum: number, item: any) => sum + Number(item.amount || 0), 0),
      salaryAdvanced: employeeSalaryRequests
        .filter((item: any) => ['approved', 'disbursed'].includes(item.status))
        .reduce((sum: number, item: any) => sum + Number(item.disbursed_amount || item.advance_amount || 0), 0),
      voucherIssued: employeeVouchers.reduce((sum: number, item: any) => sum + Number(item.total || 0), 0),
      withdrawalAmount: employeeWithdrawals.reduce((sum: number, item: any) => sum + Number(item.amount || 0), 0),
      expenseCount: employeeExpenses.length,
      salaryRequestCount: employeeSalaryRequests.length,
      withdrawalCount: employeeWithdrawals.length,
    };
  };

  const csvCell = (value: any) => `"${String(value ?? '').replace(/"/g, '""')}"`;

  const downloadCsv = (filename: string, columns: string[], rows: any[][]) => {
    const csv = [columns, ...rows].map(row => row.map(csvCell).join(',')).join('\n');
    if (Platform.OS !== 'web') {
      showAlert('Download', 'CSV report download is available from the web admin panel.');
      return;
    }
    const blob = new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const generateSalaryReport = (type: 'early_salary' | 'repayment' | 'collection') => {
    const scope = selectedEmployer ? (selectedEmployer.company_name || selectedEmployer.name || 'employer') : 'all';
    const stamp = new Date().toISOString().slice(0, 10);
    if (type === 'early_salary') {
      downloadCsv(`early-salary-report-${scope}-${stamp}.csv`, [
        'Request ID', 'Employee ID', 'Employee Name', 'Employer', 'Status', 'Repayment Status',
        'Advance Amount', 'Platform Fee', 'Processing Fee', 'Disbursed Amount', 'Total Repayment',
        'Repayment Months', 'Installment Amount', 'Next Due Date', 'Request Date',
      ], salaryRequests.map((r: any) => [
        r.id, r.employee_id, r.employee_name, r.company_name || r.employer_name, r.status, r.repayment_status || 'pending',
        r.advance_amount || 0, r.platform_fee || 0, r.processing_fee || 0, r.disbursed_amount || 0,
        r.total_repayment_amount || r.repayment_total_amount || r.advance_amount || 0,
        r.repayment_months || 1, r.installment_amount || 0, r.next_due_date || '', r.request_date || '',
      ]));
      return;
    }
    if (type === 'repayment') {
      downloadCsv(`repayment-report-${scope}-${stamp}.csv`, [
        'Installment ID', 'Request ID', 'Employee ID', 'Employee Name', 'Employer', 'Due Date',
        'Installment', 'Due Amount', 'Principal', 'Interest', 'Paid Amount', 'Status',
      ], repaymentRows.map((r: any) => [
        r.id, r.request_id, r.employee_id, r.employee_name, r.company_name || r.employer_name, r.due_date,
        `${r.installment_number || ''}/${r.repayment_months || ''}`, r.due_amount || 0,
        r.principal_amount || 0, r.interest_amount || 0, r.paid_amount || 0, r.status || 'pending',
      ]));
      return;
    }
    downloadCsv(`collection-report-${scope}-${stamp}.csv`, [
      'Installment ID', 'Request ID', 'Employee ID', 'Employee Name', 'Employer', 'Due Date',
      'Demand Amount', 'Collected Amount', 'Outstanding Amount', 'Collection Status', 'Paid Date', 'Marked By',
    ], repaymentRows.map((r: any) => {
      const due = Number(r.due_amount || 0);
      const paid = Number(r.paid_amount || 0);
      return [
        r.id, r.request_id, r.employee_id, r.employee_name, r.company_name || r.employer_name, r.due_date,
        due, paid, Math.max(0, due - paid), r.status || 'pending', r.paid_date || '', r.marked_by || '',
      ];
    }));
  };

  const money = (value: any) => `Rs. ${Number(value || 0).toLocaleString()}`;

  const reportHeaderCell = (label: string, width: number) => (
    <Text key={label} style={[s.reportTableHeaderText, { width }]}>{label}</Text>
  );

  const reportCell = (content: React.ReactNode, width: number) => (
    <View style={[s.reportTableCell, { width }]}>
      {typeof content === 'string' || typeof content === 'number' ? (
        <Text style={s.reportTableText}>{content}</Text>
      ) : content}
    </View>
  );

  const reportStatus = (status: any, color?: { bg: string; text: string }) => {
    const statusText = String(status || 'pending').toUpperCase();
    const tone = color || {
      bg: status === 'paid' ? '#E4F4EE' : status === 'overdue' ? '#FBE9EB' : '#E4F4EE',
      text: status === 'paid' ? '#0A7F55' : status === 'overdue' ? '#C62B3A' : '#046A4D',
    };
    return (
      <View style={[s.reportStatusPill, { backgroundColor: tone.bg }]}>
        <Text style={[s.reportStatusText, { color: tone.text }]} numberOfLines={1}>{statusText}</Text>
      </View>
    );
  };

  const reportAction = (label: string, icon: any, color: string, onPress: () => void) => (
    <TouchableOpacity key={label} style={[s.reportTableButton, { backgroundColor: color }]} onPress={onPress}>
      <Ionicons name={icon} size={13} color="#fff" />
      <Text style={s.reportTableButtonText}>{label}</Text>
    </TouchableOpacity>
  );

  const tabs: { key: Tab; label: string; icon: string }[] = [
    { key: 'overview', label: 'Overview', icon: 'view-dashboard' },
    { key: 'employers', label: 'Employers', icon: 'domain' },
    { key: 'employees', label: 'Employees', icon: 'account-group' },
    { key: 'kyc', label: newUnmappedSignups > 0 ? `KYC · ${newUnmappedSignups} new` : 'KYC', icon: 'shield-check' },
    { key: 'eligibility', label: 'Eligibility', icon: 'speedometer' },
    { key: 'expenses', label: 'Expenses', icon: 'receipt' },
    { key: 'salary', label: 'Early Salary', icon: 'cash-fast' },
    { key: 'cards', label: 'Prepaid Cards', icon: 'credit-card-chip-outline' },
    { key: 'vouchers', label: 'Vouchers', icon: 'ticket-percent' },
    { key: 'group-health', label: 'Group Health', icon: 'hospital-building' },
    { key: 'notifications', label: 'Notifications', icon: 'bell-badge' },
    { key: 'settings', label: 'Settings', icon: 'cog' },
  ];

  return (
    <SafeAreaView style={s.container}>
      <View style={[s.layout, isMobile && { flexDirection: 'column' }]}>

        {/* ── Mobile: top bar + scrollable tabs ── */}
        {isMobile ? (
          <View style={m.topWrap}>
            <View style={m.topRow}>
              <View style={m.brandIcon}><MaterialCommunityIcons name="shield-crown" size={18} color="#046A4D" /></View>
              <Text style={m.brandText}>Admin</Text>
              <TouchableOpacity style={m.filterBtn} onPress={() => setShowEmployerPicker(true)}>
                <MaterialCommunityIcons name="domain" size={14} color="#E4F4EE" />
                <Text style={m.filterText} numberOfLines={1}>{selectedEmployer ? employerDisplayName(selectedEmployer) : 'All Employers'}</Text>
                {selectedEmployer
                  ? <TouchableOpacity onPress={clearFilter} hitSlop={8}><Ionicons name="close-circle" size={15} color="#fff" /></TouchableOpacity>
                  : <Ionicons name="chevron-down" size={13} color="#E4F4EE" />}
              </TouchableOpacity>
              <TouchableOpacity style={m.iconBtn} onPress={() => router.push('/admin-features' as any)} accessibilityLabel="App features and banners">
                <Ionicons name="options-outline" size={20} color="#E4F4EE" />
              </TouchableOpacity>
              <TouchableOpacity style={m.iconBtn} onPress={handleLogout} accessibilityLabel="Logout">
                <Ionicons name="log-out-outline" size={20} color="#F5C9CE" />
              </TouchableOpacity>
            </View>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={m.tabRow}>
              {tabs.map(t => (
                <TouchableOpacity key={t.key} style={[m.tab, activeTab === t.key && m.tabActive]} onPress={() => setActiveTab(t.key)}>
                  <MaterialCommunityIcons name={t.icon as any} size={16} color={activeTab === t.key ? '#003D2B' : '#E4F4EE'} />
                  <Text style={[m.tabText, activeTab === t.key && m.tabTextActive]}>{t.label}</Text>
                </TouchableOpacity>
              ))}
            </ScrollView>
          </View>
        ) : null}

        {/* ── Vertical Sidebar ── */}
        {!isMobile && <View style={s.sidebar}>
          {/* Brand */}
          <View style={s.sidebarBrand}>
            <View style={s.brandIcon}>
              <MaterialCommunityIcons name="shield-crown" size={22} color="#046A4D" />
            </View>
            <View>
              <Text style={s.brandText}>Admin</Text>
              <Text style={s.brandSub}>Super Admin</Text>
            </View>
          </View>

          {/* Employer Filter */}
          <TouchableOpacity style={[s.sideFilterBtn, selectedEmployer && s.sideFilterBtnActive]} onPress={() => setShowEmployerPicker(true)} data-testid="employer-filter-btn">
            <MaterialCommunityIcons name="domain" size={16} color={selectedEmployer ? '#fff' : '#8FA39A'} />
            <Text style={[s.sideFilterText, selectedEmployer && { color: '#fff' }]} numberOfLines={1}>
              {selectedEmployer ? employerDisplayName(selectedEmployer) : 'All Employers'}
            </Text>
            {selectedEmployer
              ? <TouchableOpacity onPress={clearFilter}><Ionicons name="close-circle" size={16} color="#fff" /></TouchableOpacity>
              : <Ionicons name="chevron-down" size={14} color="#8FA39A" />}
          </TouchableOpacity>

          {/* Nav Items */}
          <ScrollView style={{ flex: 1 }} showsVerticalScrollIndicator={false}>
            {tabs.map(t => (
              <TouchableOpacity key={t.key} style={[s.navItem, activeTab === t.key && s.navItemActive]}
                onPress={() => setActiveTab(t.key)} data-testid={`admin-tab-${t.key}`}>
                <MaterialCommunityIcons name={t.icon as any} size={20} color={activeTab === t.key ? '#fff' : '#8FA39A'} />
                <Text style={[s.navLabel, activeTab === t.key && s.navLabelActive]}>{t.label}</Text>
              </TouchableOpacity>
            ))}
          </ScrollView>

          {/* Logout */}
          <TouchableOpacity style={s.sideLogout} onPress={handleLogout} data-testid="admin-logout-btn">
            <Ionicons name="log-out-outline" size={20} color="#C62B3A" />
            <Text style={s.sideLogoutText}>Logout</Text>
          </TouchableOpacity>
        </View>}

        {/* ── Main Area ── */}
        <View style={s.main}>
          {/* Top header */}
          <View style={[s.header, isMobile && m.header]}>
            <View style={isMobile ? { flex: 1, minWidth: 0 } : undefined}>
              <Text style={[s.headerTitle, isMobile && { fontFamily: FONT.regular, fontSize: 17 }]} numberOfLines={1}>Welcome back, Admin!</Text>
              {!isMobile ? <Text style={s.headerSub}>{selectedEmployer ? `Viewing ${employerDisplayName(selectedEmployer)}` : "Here's what's happening in your organization today."}</Text> : null}
            </View>
            <View style={[s.headerActions, isMobile && { gap: 8 }]}>
              <TouchableOpacity style={[s.headerGhostBtn, isMobile && m.smallBtn]} onPress={() => setShowAddEmployer(true)} accessibilityLabel="Add Employer">
                <Ionicons name="business-outline" size={18} color="#046A4D" />
                {!isMobile ? <Text style={s.headerGhostText}>Add Employer</Text> : null}
              </TouchableOpacity>
              <TouchableOpacity style={[s.addBtn, isMobile && m.smallBtn]} onPress={() => setShowAddEmployee(true)} accessibilityLabel="Add Employee">
                <Ionicons name="person-add-outline" size={18} color="#fff" />
                {!isMobile ? <Text style={[s.addBtnText, { color: '#fff' }]}>Add Employee</Text> : null}
              </TouchableOpacity>
              {!isMobile ? (
                <TouchableOpacity style={s.headerLogoutBtn} onPress={() => router.push('/admin-features' as any)} accessibilityLabel="App features and banners">
                  <Ionicons name="options-outline" size={18} color="#046A4D" />
                  <Text style={[s.headerLogoutText, { color: '#046A4D' }]}>App features</Text>
                </TouchableOpacity>
              ) : null}
              {!isMobile ? (
                <TouchableOpacity style={s.headerLogoutBtn} onPress={handleLogout} data-testid="admin-header-logout-btn">
                  <Ionicons name="log-out-outline" size={18} color="#C62B3A" />
                  <Text style={s.headerLogoutText}>Logout</Text>
                </TouchableOpacity>
              ) : null}
              {!isMobile ? <View style={s.headerAvatar}><Text style={s.headerAvatarText}>A</Text></View> : null}
            </View>
          </View>

      {loadingData ? (
        <View style={s.center}><ActivityIndicator size="large" color="#046A4D" /><Text style={s.loadingText}>Loading employer data...</Text></View>
      ) : (
      <ScrollView
        style={s.content}
        contentContainerStyle={[s.contentInner, isMobile && { padding: 12, paddingBottom: 96 }]}
        showsVerticalScrollIndicator
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); loadInitialData(); if (selectedEmployer) selectEmployer(selectedEmployer); }} />}
      >

        {/* OVERVIEW */}
        {activeTab === 'overview' && (
          <View>
            {!selectedEmployer ? (
              <View>
                <View style={s.statsRow}>
                  <View style={s.statCard}>
                    <View style={[s.statIcon, { backgroundColor: '#E4F4EE' }]}><MaterialCommunityIcons name="domain" size={24} color="#046A4D" /></View>
                    <Text style={s.statLabel}>Total Employers</Text>
                    <Text style={s.statNum}>{employers.length}</Text>
                  </View>
                  <View style={s.statCard}>
                    <View style={[s.statIcon, { backgroundColor: '#E4F4EE' }]}><MaterialCommunityIcons name="account-group" size={24} color="#0A7F55" /></View>
                    <Text style={s.statLabel}>Total Employees</Text>
                    <Text style={s.statNum}>{totalEmployees}</Text>
                  </View>
                  <View style={s.statCard}>
                    <View style={[s.statIcon, { backgroundColor: '#FAF1DF' }]}><MaterialCommunityIcons name="cash-fast" size={24} color="#B87333" /></View>
                    <Text style={s.statLabel}>Early Salary Paid</Text>
                    <Text style={s.statNum}>Rs. {(totalSalaryPaid || 0).toLocaleString()}</Text>
                  </View>
                  <View style={s.statCard}>
                    <View style={[s.statIcon, { backgroundColor: '#E4F4EE' }]}><MaterialCommunityIcons name="receipt" size={24} color="#046A4D" /></View>
                    <Text style={s.statLabel}>Total Expenses</Text>
                    <Text style={s.statNum}>{totalExpenseCount}</Text>
                  </View>
                </View>

                <View style={s.dashboardGrid}>
                  <View style={[s.panel, s.panelWide]}>
                    <View style={s.panelHeader}>
                      <Text style={s.sectionTitle}>Early Salary Overview</Text>
                      <View style={s.monthPill}><Text style={s.monthPillText}>This Month</Text></View>
                    </View>
                    <View style={s.chartBox}>
                      {[28, 52, 40, 58, 74, 63, 88, 76, 95].map((height, index) => (
                        <View key={index} style={s.chartColumn}>
                          <View style={[s.chartBar, { height }]} />
                          <View style={s.chartDot} />
                        </View>
                      ))}
                    </View>
                  </View>

                  <View style={s.panel}>
                    <View style={s.panelHeader}>
                      <Text style={s.sectionTitle}>Recent Employers</Text>
                      <TouchableOpacity onPress={() => setActiveTab('employers')}><Text style={s.viewAllText}>View All</Text></TouchableOpacity>
                    </View>
                    {recentEmployers.map(emp => (
                      <TouchableOpacity key={emp.id} style={s.compactRow} onPress={() => selectEmployer(emp)}>
                        <View style={s.avatar}><Text style={s.avatarText}>{(employerDisplayName(emp) || 'E')[0]}</Text></View>
                        <View style={{ flex: 1 }}>
                          <Text style={s.cardTitle} numberOfLines={1}>{employerDisplayName(emp)}</Text>
                          <Text style={s.cardSub}>{emp.employee_count || 0} Employees</Text>
                        </View>
                        <View style={s.activePill}><Text style={s.activePillText}>Active</Text></View>
                      </TouchableOpacity>
                    ))}
                  </View>

                  <View style={s.panel}>
                    <View style={s.panelHeader}>
                      <Text style={s.sectionTitle}>Withdrawal Limits</Text>
                      <MaterialCommunityIcons name="shield-check" size={22} color="#046A4D" />
                    </View>
                    <View style={s.limitRow}>
                      <Text style={s.cardSub}>Max Early Salary Amount</Text>
                      <Text style={s.cardAmount}>Rs. {(platformSettings.max_early_salary_amount || 100000).toLocaleString()}</Text>
                    </View>
                    <View style={s.limitRow}>
                      <Text style={s.cardSub}>Max Withdrawals Per Month</Text>
                      <Text style={s.cardAmount}>{platformSettings.max_withdrawals_per_month || 2}</Text>
                    </View>
                  </View>

                  <View style={[s.panel, s.panelWide]}>
                    <View style={s.panelHeader}>
                      <Text style={s.sectionTitle}>Recent Transactions</Text>
                      <TouchableOpacity onPress={() => setActiveTab('salary')}><Text style={s.viewAllText}>View All</Text></TouchableOpacity>
                    </View>
                    {recentTransactions.map(req => (
                      <View key={req.id} style={s.compactRow}>
                        <View style={[s.transactionIcon, { backgroundColor: req.status === 'disbursed' ? '#E4F4EE' : '#FAF1DF' }]}>
                          <MaterialCommunityIcons name={req.status === 'disbursed' ? 'arrow-up' : 'clock-outline'} size={18} color={req.status === 'disbursed' ? '#0A7F55' : '#B87333'} />
                        </View>
                        <View style={{ flex: 1 }}>
                          <Text style={s.cardTitle}>{req.employee_name || req.employee_id || 'Employee'}</Text>
                          <Text style={s.cardSub}>Early Salary Disbursement</Text>
                        </View>
                        <Text style={s.cardAmount}>Rs. {(req.advance_amount || 0).toLocaleString()}</Text>
                        <View style={[s.activePill, req.status !== 'disbursed' && { backgroundColor: '#FAF1DF' }]}>
                          <Text style={[s.activePillText, req.status !== 'disbursed' && { color: '#B87333' }]}>{req.status || 'Pending'}</Text>
                        </View>
                      </View>
                    ))}
                  </View>
                </View>
              </View>
            ) : (
              <View>
                <Text style={s.sectionTitle}>Analytics - {employerDisplayName(selectedEmployer)}</Text>
                <View style={s.statsRow}>
                  <View style={[s.statCard, { backgroundColor: '#E4F4EE' }]}>
                    <Text style={s.statNum}>{analytics?.total_employees || 0}</Text>
                    <Text style={s.statLabel}>Employees</Text>
                  </View>
                  <View style={[s.statCard, { backgroundColor: '#E8F0FF' }]}>
                    <Text style={s.statNum}>{analytics?.pending_expenses || 0}</Text>
                    <Text style={s.statLabel}>Pending Exp.</Text>
                  </View>
                  <View style={[s.statCard, { backgroundColor: '#F1F7F4' }]}>
                    <Text style={s.statNum}>₹{((analytics?.total_salary_disbursed || 0) / 1000).toFixed(0)}K</Text>
                    <Text style={s.statLabel}>Disbursed</Text>
                  </View>
                </View>
                <View style={s.statsRow}>
                  <View style={[s.statCard, { backgroundColor: '#E4F4EE' }]}>
                    <Text style={s.statNum}>{analytics?.total_vouchers || 0}</Text>
                    <Text style={s.statLabel}>Vouchers</Text>
                  </View>
                  <View style={[s.statCard, { backgroundColor: '#E4F4EE' }]}>
                    <Text style={s.statNum}>₹{((analytics?.total_expenses_approved || 0) / 1000).toFixed(0)}K</Text>
                    <Text style={s.statLabel}>Exp. Approved</Text>
                  </View>
                  <View style={[s.statCard, { backgroundColor: '#E8F0FF' }]}>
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
            <View style={s.workflowHero}>
              <View>
                <Text style={s.workflowLabel}>Employer Operations</Text>
                <Text style={s.workflowTitle}>Manage company access, employees and product usage</Text>
              </View>
              <View style={s.workflowSteps}>
                {['Create', 'Select', 'Review', 'Report'].map(step => <Text key={step} style={s.workflowStep}>{step}</Text>)}
              </View>
            </View>
            <View style={s.metricStrip}>
              <View style={s.metricItem}><Text style={s.metricValue}>{employers.length}</Text><Text style={s.metricLabel}>Employers</Text></View>
              <View style={s.metricItem}><Text style={s.metricValue}>{totalEmployees}</Text><Text style={s.metricLabel}>Employees</Text></View>
              <View style={s.metricItem}><Text style={s.metricValue}>{totalVoucherCount}</Text><Text style={s.metricLabel}>Vouchers</Text></View>
            </View>
            <View style={s.sectionHeader}>
              <Text style={s.sectionTitle}>Employers ({employers.length})</Text>
              <TouchableOpacity style={s.addBtn} onPress={() => setShowAddEmployer(true)} data-testid="add-employer-btn">
                <Ionicons name="add" size={18} color="#fff" /><Text style={s.addBtnText}>Add Employer</Text>
              </TouchableOpacity>
            </View>
            {/* Search */}
            <View style={s.searchBox}>
              <Ionicons name="search" size={18} color="#8FA39A" />
              <TextInput style={s.searchInput} placeholder="Search employers..." placeholderTextColor="#8FA39A"
                value={searchQuery} onChangeText={setSearchQuery} data-testid="employer-search" />
            </View>
            {filteredEmployers.map(emp => (
              <View key={emp.id} style={[s.card, selectedEmployer?.id === emp.id && s.cardSelected]}>
                <TouchableOpacity 
                  style={s.cardRow}
                  onPress={() => selectEmployer(emp)}
                  activeOpacity={0.7}
                >
                  <View style={s.avatar}><Text style={s.avatarText}>{(employerDisplayName(emp) || 'E')[0]}</Text></View>
                  <View style={{ flex: 1 }}>
                    <Text style={s.cardTitle}>{employerDisplayName(emp)}</Text>
                    <Text style={s.cardSub}>{employerContactLabel(emp)}</Text>
                    <Text style={s.cardMeta}>{emp.employee_count || 0} employees | {emp.voucher_count || 0} vouchers | {emp.salary_request_count || 0} salary requests</Text>
                  </View>
                  <Ionicons name="chevron-forward" size={18} color="#8FA39A" />
                </TouchableOpacity>
                <View style={s.cardActions}>
                  <TouchableOpacity 
                    onPress={() => openEditUser(emp)} 
                    style={[s.actionSmall, { backgroundColor: '#046A4D' }]}
                    data-testid={`edit-employer-${emp.id}`}
                  >
                    <Ionicons name="create-outline" size={16} color="#fff" />
                    <Text style={s.actionSmallText}>Edit</Text>
                  </TouchableOpacity>
                  <TouchableOpacity 
                    onPress={() => handleDeleteEmployer(emp.id)} 
                    style={s.deleteBtn}
                    data-testid={`delete-employer-${emp.id}`}
                  >
                    <Ionicons name="trash-outline" size={18} color="#C62B3A" />
                    <Text style={{ fontFamily: FONT.regular, color: '#C62B3A', fontSize: 12, marginLeft: 4 }}>Delete</Text>
                  </TouchableOpacity>
                </View>
              </View>
            ))}
          </View>
        )}

        {/* EMPLOYEES */}
        {activeTab === 'employees' && (
          <View>
            <View style={s.workflowHero}>
              <View>
                <Text style={s.workflowLabel}>Employee Directory</Text>
                <Text style={s.workflowTitle}>Add, edit and audit employees across employer accounts</Text>
              </View>
              <View style={s.workflowSteps}>
                {['Profile', 'Salary', 'Supervisor', 'Bank'].map(step => <Text key={step} style={s.workflowStep}>{step}</Text>)}
              </View>
            </View>
            <View style={s.metricStrip}>
              <View style={s.metricItem}><Text style={s.metricValue}>{employeeList.length}</Text><Text style={s.metricLabel}>Employees</Text></View>
              <View style={s.metricItem}><Text style={s.metricValue}>{employeeList.filter((e: any) => e.is_blocked).length}</Text><Text style={s.metricLabel}>Blocked</Text></View>
              <View style={s.metricItem}><Text style={s.metricValue}>{selectedEmployer ? '1' : employers.length}</Text><Text style={s.metricLabel}>Employer Scope</Text></View>
            </View>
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
            <View style={s.directoryFilters}>
              <View style={s.directorySearchBox}>
                <Ionicons name="search-outline" size={18} color="#566A5F" />
                <TextInput
                  style={s.directorySearchInput}
                  placeholder="Search employee, ID, email, mobile, employer"
                  placeholderTextColor="#8FA39A"
                  value={employeeDirectorySearch}
                  onChangeText={setEmployeeDirectorySearch}
                />
              </View>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.filterChipRow}>
                {['all', 'active', 'blocked'].map(status => (
                  <TouchableOpacity
                    key={status}
                    style={[s.filterChip, employeeDirectoryStatusFilter === status && s.filterChipActive]}
                    onPress={() => setEmployeeDirectoryStatusFilter(status as 'all' | 'active' | 'blocked')}
                  >
                    <Text style={[s.filterChipText, employeeDirectoryStatusFilter === status && s.filterChipTextActive]}>{status}</Text>
                  </TouchableOpacity>
                ))}
                <TouchableOpacity style={[s.filterChip, !employeeDirectoryDeptFilter && s.filterChipActive]} onPress={() => setEmployeeDirectoryDeptFilter('')}>
                  <Text style={[s.filterChipText, !employeeDirectoryDeptFilter && s.filterChipTextActive]}>all departments</Text>
                </TouchableOpacity>
                {employeeDirectoryDepartments.map(department => (
                  <TouchableOpacity
                    key={department}
                    style={[s.filterChip, employeeDirectoryDeptFilter === department && s.filterChipActive]}
                    onPress={() => setEmployeeDirectoryDeptFilter(department)}
                  >
                    <Text style={[s.filterChipText, employeeDirectoryDeptFilter === department && s.filterChipTextActive]}>{department}</Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>
            </View>
            {filteredEmployeeList.length === 0 ? (
              <View style={s.empty}><MaterialCommunityIcons name="account-search-outline" size={48} color="#8FA39A" /><Text style={s.emptyText}>No matching employees</Text></View>
            ) : (
              <ScrollView horizontal showsHorizontalScrollIndicator={false} style={s.directoryTableScroll}>
                <View style={s.directoryTable}>
                  <View style={[s.directoryTableRow, s.directoryTableHeader]}>
                    <Text style={[s.directoryHeaderCell, { width: 190 }]}>Employee</Text>
                    <Text style={[s.directoryHeaderCell, { width: 220 }]}>Contact</Text>
                    <Text style={[s.directoryHeaderCell, { width: 180 }]}>Employer</Text>
                    <Text style={[s.directoryHeaderCell, { width: 160 }]}>Role</Text>
                    <Text style={[s.directoryHeaderCell, { width: 130 }]}>Salary</Text>
                    <Text style={[s.directoryHeaderCell, { width: 120 }]}>Status</Text>
                    <Text style={[s.directoryHeaderCell, { width: 200 }]}>Actions</Text>
                  </View>
                  {filteredEmployeeList.map((emp: any) => (
                    <View key={emp.id} style={[s.directoryTableRow, emp.is_blocked && s.directoryBlockedRow]}>
                      <TouchableOpacity style={[s.directoryCell, { width: 190 }]} onPress={() => setSelectedEmployeeProfile(emp)} activeOpacity={0.7}>
                        <Text style={s.directoryPrimary} numberOfLines={1}>{emp.name || 'Unknown'}</Text>
                        <Text style={s.directoryMuted} numberOfLines={1}>{emp.employee_id || emp.id || '-'}</Text>
                      </TouchableOpacity>
                      <View style={[s.directoryCell, { width: 220 }]}>
                        <Text style={s.directoryText} numberOfLines={1}>{emp.email || '-'}</Text>
                        <Text style={s.directoryMuted} numberOfLines={1}>{emp.mobile || '-'}</Text>
                      </View>
                      <Text style={[s.directoryText, s.directoryCell, { width: 180 }, !emp.employer_id && { color: '#B45309', fontWeight: '700' }]} numberOfLines={1}>{emp.employer_id ? (emp.employer_name || emp.company_name || '-') : 'Not mapped'}</Text>
                      <View style={[s.directoryCell, { width: 160 }]}>
                        <Text style={s.directoryText} numberOfLines={1}>{emp.designation || '-'}</Text>
                        <Text style={s.directoryMuted} numberOfLines={1}>{emp.department || '-'}</Text>
                      </View>
                      <Text style={[s.directoryText, s.directoryCell, { width: 130 }]}>₹{Number(emp.monthly_salary || 0).toLocaleString()}</Text>
                      <View style={[s.directoryCell, { width: 120 }]}>
                        <Text style={[s.directoryStatus, emp.is_blocked ? s.directoryStatusBlocked : s.directoryStatusActive]}>{emp.is_blocked ? 'Blocked' : 'Active'}</Text>
                      </View>
                      <View style={[s.directoryActions, { width: 200 }]}>
                        <TouchableOpacity onPress={() => openEditUser(emp)} style={[s.iconAction, { backgroundColor: '#046A4D' }]}>
                          <Ionicons name="create-outline" size={16} color="#fff" />
                        </TouchableOpacity>
                        <TouchableOpacity onPress={() => setSelectedEmployeeProfile(emp)} style={[s.iconAction, { backgroundColor: '#101C17' }]}>
                          <Ionicons name="analytics-outline" size={16} color="#fff" />
                        </TouchableOpacity>
                        <TouchableOpacity
                          onPress={() => { setCibilEmployeeId(emp.employee_id || null); setActiveTab('eligibility'); }}
                          style={[s.iconAction, { backgroundColor: '#0A7F55' }]}
                          accessibilityLabel="Check credit score"
                        >
                          <Ionicons name="speedometer-outline" size={16} color="#fff" />
                        </TouchableOpacity>
                        <TouchableOpacity onPress={() => handleDeleteUser(emp.id)} style={[s.iconAction, { backgroundColor: '#C62B3A' }]}>
                          <Ionicons name="trash-outline" size={16} color="#fff" />
                        </TouchableOpacity>
                      </View>
                    </View>
                  ))}
                </View>
              </ScrollView>
            )}
            {false && employeeList.map((emp: any) => (
              <View key={emp.id} style={s.card}>
                <View style={s.cardRow}>
                  <View style={s.avatar}><Text style={s.avatarText}>{(emp.name || 'E')[0]}</Text></View>
                  <View style={{ flex: 1 }}>
                    <Text style={s.cardTitle}>{emp.name || 'Unknown'}</Text>
                    <Text style={s.cardSub}>{emp.email || '-'} | {emp.mobile || '-'}</Text>
                    <Text style={s.cardMeta}>{emp.designation || ''} {emp.department ? `| ${emp.department}` : ''}{emp.monthly_salary ? ` | ₹${emp.monthly_salary.toLocaleString()}` : ''}</Text>
                    {emp.employer_name && <Text style={s.cardMeta}>Employer: {emp.employer_name}</Text>}
                  </View>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                    <TouchableOpacity onPress={() => openEditUser(emp)} style={[s.actionSmall, { backgroundColor: '#046A4D' }]}>
                      <Ionicons name="create-outline" size={16} color="#fff" />
                      <Text style={s.actionSmallText}>Edit</Text>
                    </TouchableOpacity>
                    <TouchableOpacity onPress={() => handleDeleteUser(emp.id)} style={s.deleteBtn}>
                      <Ionicons name="trash-outline" size={18} color="#C62B3A" />
                    </TouchableOpacity>
                  </View>
                </View>
              </View>
            ))}
          </View>
        )}

        {/* EXPENSES */}
        {activeTab === 'expenses' && (
          <View>
            <View style={s.workflowHero}>
              <View>
                <Text style={s.workflowLabel}>Expense Control Desk</Text>
                <Text style={s.workflowTitle}>Review claims, receipts and payout readiness</Text>
              </View>
              <View style={s.workflowSteps}>
                {['Submitted', 'Employer', 'Admin', 'Wallet'].map(step => <Text key={step} style={s.workflowStep}>{step}</Text>)}
              </View>
            </View>
            <View style={s.metricStrip}>
              <View style={s.metricItem}><Text style={s.metricValue}>{expenses.length}</Text><Text style={s.metricLabel}>Claims</Text></View>
              <View style={s.metricItem}><Text style={s.metricValue}>{pendingExpenseCount}</Text><Text style={s.metricLabel}>Needs Action</Text></View>
              <View style={s.metricItem}><Text style={s.metricValue}>Rs. {approvedExpenseAmount.toLocaleString()}</Text><Text style={s.metricLabel}>Approved</Text></View>
            </View>
            <Text style={s.sectionTitle}>
              {selectedEmployer ? `Expenses - ${selectedEmployer.name || ''}` : 'All Expenses'}
              {' '}({selectedEmployer ? expenses.length : 'Select employer to filter'})
            </Text>
            {!selectedEmployer && <Text style={s.infoText}>{"Select an employer to view their employees' expenses"}</Text>}
            <ScrollView horizontal showsHorizontalScrollIndicator style={s.reportTableScroll}>
              <View style={[s.reportTable, { minWidth: 1640 }]}>
                <View style={[s.reportTableRow, s.reportTableHeader]}>
                  {[
                    ['Status', 130], ['Employee', 150], ['Category', 125], ['Description', 150], ['Amount', 105],
                    ['Client', 130], ['Vendor/Venue', 145], ['Invoice', 105], ['Expense Date', 115], ['Meeting Date', 115],
                    ['Item/Purpose', 170], ['Department/Use Case', 160], ['Project', 130], ['Actions', 150],
                  ].map(([label, width]: any) => reportHeaderCell(label, width))}
                </View>
                {expenses.map((exp: any) => {
                  const status = String(exp.status || '').toLowerCase();
                  const actions = [];
                  if (status === 'pending' || status === 'pending_employer' || status === 'pending_supervisor') {
                    actions.push(reportAction('Approve', 'checkmark', '#046A4D', () => handleExpenseAction(exp.id, 'approved')));
                    actions.push(reportAction('Reject', 'close', '#C62B3A', () => handleExpenseAction(exp.id, 'rejected')));
                  }
                  if (status === 'approved' && firstGeneratedDocument(exp)) {
                    actions.push(reportAction('View', 'eye-outline', '#046A4D', () => handleDocumentAction(exp, 'view')));
                    actions.push(reportAction('Download', 'download-outline', '#046A4D', () => handleDocumentAction(exp, 'download')));
                    actions.push(reportAction('Mail', 'mail-outline', '#3E5247', () => handleDocumentAction(exp, 'email')));
                  }
                  return (
                    <View key={exp.id} style={s.reportTableRow}>
                      {reportCell(reportStatus(exp.status, getStatusStyle(exp.status)), 130)}
                      {reportCell(exp.employee_name || 'Unknown', 150)}
                      {reportCell(exp.category || '-', 125)}
                      {reportCell(exp.description || '-', 150)}
                      {reportCell(money(exp.amount), 105)}
                      {reportCell(exp.client_name || exp.client || '-', 130)}
                      {reportCell(exp.venue_vendor || exp.vendor || exp.vendor_name || '-', 145)}
                      {reportCell(exp.invoice_number || exp.invoice_no || '-', 105)}
                      {reportCell(exp.expense_date || exp.date || '-', 115)}
                      {reportCell(exp.meeting_date || '-', 115)}
                      {reportCell(
                        <View>
                          <Text style={s.reportTableText} numberOfLines={1}>{exp.item_type || exp.meeting_purpose || '-'}</Text>
                          <Text style={s.reportTableMuted} numberOfLines={1}>{exp.attendees ? `Attendees: ${exp.attendees}` : exp.meeting_purpose || '-'}</Text>
                        </View>,
                        170
                      )}
                      {reportCell(exp.department_use_case || exp.department || exp.use_case || '-', 160)}
                      {reportCell(exp.opportunity_project || exp.project || '-', 130)}
                      {reportCell(actions.length ? <View style={s.reportActionWrap}>{actions}</View> : '-', 150)}
                    </View>
                  );
                })}
                {expenses.length === 0 && <Text style={s.reportEmptyText}>No expense records found</Text>}
              </View>
            </ScrollView>
            {false && expenses.map((exp: any) => (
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
                {(exp.status === 'pending' || exp.status === 'pending_employer') && (
                  <View style={s.actionRow}>
                    <TouchableOpacity style={[s.actionSmall, { backgroundColor: '#046A4D' }]} onPress={() => handleExpenseAction(exp.id, 'approved')}>
                      <Ionicons name="checkmark" size={14} color="#fff" /><Text style={s.actionSmallText}>Approve</Text>
                    </TouchableOpacity>
                    <TouchableOpacity style={[s.actionSmall, { backgroundColor: '#C62B3A' }]} onPress={() => handleExpenseAction(exp.id, 'rejected')}>
                      <Ionicons name="close" size={14} color="#fff" /><Text style={s.actionSmallText}>Reject</Text>
                    </TouchableOpacity>
                  </View>
                )}
                {exp.status === 'approved' && firstGeneratedDocument(exp) && (
                  <View style={s.actionRow}>
                    <TouchableOpacity style={[s.actionSmall, { backgroundColor: '#046A4D' }]} onPress={() => handleDocumentAction(exp, 'view')}>
                      <Ionicons name="eye-outline" size={14} color="#fff" /><Text style={s.actionSmallText}>View Advice</Text>
                    </TouchableOpacity>
                    <TouchableOpacity style={[s.actionSmall, { backgroundColor: '#046A4D' }]} onPress={() => handleDocumentAction(exp, 'download')}>
                      <Ionicons name="download-outline" size={14} color="#fff" /><Text style={s.actionSmallText}>Download</Text>
                    </TouchableOpacity>
                    <TouchableOpacity style={[s.actionSmall, { backgroundColor: '#3E5247' }]} onPress={() => handleDocumentAction(exp, 'email')}>
                      <Ionicons name="mail-outline" size={14} color="#fff" /><Text style={s.actionSmallText}>Send Mail</Text>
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
            <View style={s.workflowHero}>
              <View>
                <Text style={s.workflowLabel}>Early Salary Command Center</Text>
                <Text style={s.workflowTitle}>Track approval, disbursement and repayment status</Text>
              </View>
              <View style={s.workflowSteps}>
                {['Request', 'Employer OK', 'Disburse', 'Repay'].map(step => <Text key={step} style={s.workflowStep}>{step}</Text>)}
              </View>
            </View>
            <View style={s.metricStrip}>
              <View style={s.metricItem}><Text style={s.metricValue}>{pendingSalaryCount}</Text><Text style={s.metricLabel}>Pending</Text></View>
              <View style={s.metricItem}><Text style={s.metricValue}>{approvedSalaryCount}</Text><Text style={s.metricLabel}>Ready</Text></View>
              <View style={s.metricItem}><Text style={s.metricValue}>Rs. {disbursedSalaryAmount.toLocaleString()}</Text><Text style={s.metricLabel}>Disbursed</Text></View>
            </View>

            <View style={s.reportCard}>
              <View style={s.reportHeader}>
                <View>
                  <Text style={s.reportTitle}>Early Salary LMS</Text>
                  <Text style={s.infoText}>Generate portfolio, repayment and collection reports for {selectedEmployer ? (selectedEmployer.company_name || selectedEmployer.name) : 'all employers'}.</Text>
                </View>
              </View>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.filterChipRow}>
                {[
                  { key: 'early_salary', label: 'Early Salary Report' },
                  { key: 'repayment', label: 'Repayment Report' },
                  { key: 'collection', label: 'Collection Report' },
                ].map((item: any) => (
                  <TouchableOpacity
                    key={item.key}
                    style={[s.filterChip, salaryReportView === item.key && s.filterChipActive]}
                    onPress={() => setSalaryReportView(item.key)}
                  >
                    <Text style={[s.filterChipText, salaryReportView === item.key && s.filterChipTextActive]}>{item.label}</Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>
              <View style={s.summaryGrid}>
                <View style={[s.summaryCard, { backgroundColor: '#F1F7F4' }]}>
                  <Text style={s.summaryValue}>{activeLoanCount}</Text>
                  <Text style={s.summaryLabel}>Active Advances</Text>
                </View>
                <View style={[s.summaryCard, { backgroundColor: '#E4F4EE' }]}>
                  <Text style={s.summaryValue}>Rs. {totalCollected.toLocaleString()}</Text>
                  <Text style={s.summaryLabel}>Collected</Text>
                </View>
                <View style={[s.summaryCard, { backgroundColor: '#FAF1DF' }]}>
                  <Text style={s.summaryValue}>Rs. {totalOutstanding.toLocaleString()}</Text>
                  <Text style={s.summaryLabel}>Outstanding</Text>
                </View>
                <View style={[s.summaryCard, { backgroundColor: '#FBE9EB' }]}>
                  <Text style={s.summaryValue}>Rs. {overdueCollection.toLocaleString()}</Text>
                  <Text style={s.summaryLabel}>Overdue</Text>
                </View>
              </View>
              <View style={s.actionRow}>
                <TouchableOpacity style={[s.actionSmall, { backgroundColor: '#046A4D' }]} onPress={() => generateSalaryReport('early_salary')}>
                  <Ionicons name="download-outline" size={14} color="#fff" /><Text style={s.actionSmallText}>Early Salary CSV</Text>
                </TouchableOpacity>
                <TouchableOpacity style={[s.actionSmall, { backgroundColor: '#046A4D' }]} onPress={() => generateSalaryReport('repayment')}>
                  <Ionicons name="download-outline" size={14} color="#fff" /><Text style={s.actionSmallText}>Repayment CSV</Text>
                </TouchableOpacity>
                <TouchableOpacity style={[s.actionSmall, { backgroundColor: '#9333EA' }]} onPress={() => generateSalaryReport('collection')}>
                  <Ionicons name="download-outline" size={14} color="#fff" /><Text style={s.actionSmallText}>Collection CSV</Text>
                </TouchableOpacity>
              </View>
            </View>

            <Text style={s.sectionTitle}>
              {salaryReportView === 'collection' ? 'Collection Ledger' : salaryReportView === 'repayment' ? 'Repayment Ledger' : selectedEmployer ? `Early Salary Report - ${selectedEmployer.name || ''}` : 'Early Salary Report'}
              {' '}({salaryReportView === 'collection' || salaryReportView === 'repayment' ? repaymentRows.length : salaryRequests.length})
            </Text>
            {!selectedEmployer && <Text style={s.infoText}>Admin queue for all employer-approved salary disbursements</Text>}
            {(salaryReportView === 'collection' || salaryReportView === 'repayment') && (
              <View style={s.bulkActionBar}>
                <Text style={s.bulkActionText}>{selectedRepaymentRows.length} selected | Rs. {selectedRepaymentAmount.toLocaleString()}</Text>
                <View style={s.actionRow}>
                  <TouchableOpacity style={[s.actionSmall, { backgroundColor: '#3E5247' }]} onPress={handleSelectAllUnpaidRepayments}>
                    <Ionicons name="checkbox-outline" size={15} color="#fff" /><Text style={s.actionSmallText}>Select Unpaid</Text>
                  </TouchableOpacity>
                  <TouchableOpacity style={[s.actionSmall, { backgroundColor: '#566A5F' }]} onPress={() => setSelectedRepaymentIds([])}>
                    <Ionicons name="close-circle-outline" size={15} color="#fff" /><Text style={s.actionSmallText}>Clear</Text>
                  </TouchableOpacity>
                  <TouchableOpacity style={[s.actionSmall, { backgroundColor: selectedRepaymentRows.length ? '#046A4D' : '#8FA39A' }]} onPress={handleBulkMarkRepaymentsPaid}>
                    <Ionicons name="checkmark-done" size={15} color="#fff" /><Text style={s.actionSmallText}>Bulk Mark Paid</Text>
                  </TouchableOpacity>
                </View>
              </View>
            )}
            {salaryReportView === 'early_salary' && (
              <ScrollView horizontal showsHorizontalScrollIndicator style={s.reportTableScroll}>
                <View style={[s.reportTable, { minWidth: 1610 }]}>
                  <View style={[s.reportTableRow, s.reportTableHeader]}>
                    {[
                      ['Status', 105], ['Employee', 150], ['Employer', 190], ['Advance', 105], ['Fees', 115],
                      ['Net Amount', 115], ['EMI', 105], ['Months', 80], ['Repayment', 115], ['Next Due', 115],
                      ['Total Repay', 120], ['Bank Detail', 210], ['Request Date', 115], ['Actions', 190],
                    ].map(([label, width]: any) => reportHeaderCell(label, width))}
                  </View>
                  {salaryRequests.map((req: any) => {
                    const platformFee = Number(req.platform_fee || 0);
                    const processingFee = Number(req.processing_fee || 0);
                    const totalFee = platformFee + processingFee;
                    const actions = [
                      reportAction('Schedule', 'calendar-outline', '#046A4D', () => setSelectedScheduleRequest(req)),
                    ];
                    if (req.status === 'pending' || req.status === 'approved') {
                      actions.push(reportAction('Modify', 'create-outline', '#3E5247', () => openSalaryRequestEdit(req)));
                      actions.push(reportAction('Reject', 'close-circle-outline', '#C62B3A', () => handleSalaryAction(req.id, 'rejected')));
                    }
                    if (req.status === 'approved') {
                      actions.push(reportAction('Disburse', 'swap-horizontal-outline', '#046A4D', () => handleSalaryAction(req.id, 'disbursed')));
                    }
                    if (req.status === 'disbursed' && firstGeneratedDocument(req)) {
                      actions.push(reportAction('View', 'eye-outline', '#046A4D', () => handleDocumentAction(req, 'view')));
                      actions.push(reportAction('Download', 'download-outline', '#046A4D', () => handleDocumentAction(req, 'download')));
                      actions.push(reportAction('Mail', 'mail-outline', '#3E5247', () => handleDocumentAction(req, 'email')));
                    }
                    return (
                      <View key={req.id} style={s.reportTableRow}>
                        {reportCell(reportStatus(req.status, getStatusStyle(req.status)), 105)}
                        {reportCell(
                          <View>
                            <Text style={s.reportTableText} numberOfLines={1}>{req.employee_name || req.employee_id || '-'}</Text>
                            <Text style={s.reportTableMuted} numberOfLines={1}>{req.employee_mobile || req.employee_email || '-'}</Text>
                          </View>,
                          150
                        )}
                        {reportCell(req.company_name || req.employer_name || (req.employer_id ? 'Employer not available' : 'Not mapped'), 190)}
                        {reportCell(money(req.advance_amount), 105)}
                        {reportCell(money(totalFee), 115)}
                        {reportCell(money(req.disbursed_amount), 115)}
                        {reportCell(money(req.installment_amount), 105)}
                        {reportCell(req.repayment_months === 1 ? 'Next salary' : `${req.repayment_months || 1}`, 80)}
                        {reportCell(String(req.repayment_status || 'pending').toUpperCase(), 115)}
                        {reportCell(
                          <View>
                            <Text style={s.reportTableText}>{req.next_due_date || '-'}</Text>
                            <Text style={s.reportTableMuted}>{money(req.next_due_amount)}</Text>
                          </View>,
                          115
                        )}
                        {reportCell(money((req.total_repayment_amount || req.repayment_total_amount) || req.advance_amount), 120)}
                        {reportCell(
                          <View>
                            <Text style={s.reportTableText} numberOfLines={1}>{req.bank_name || '-'}</Text>
                            <Text style={s.reportTableMuted} numberOfLines={1}>A/C {req.bank_account || '-'} | IFSC {req.ifsc_code || '-'}</Text>
                          </View>,
                          210
                        )}
                        {reportCell(req.request_date ? new Date(req.request_date).toLocaleDateString() : '-', 115)}
                        {reportCell(<View style={s.reportActionWrap}>{actions}</View>, 190)}
                      </View>
                    );
                  })}
                  {salaryRequests.length === 0 && <Text style={s.reportEmptyText}>No early salary records found</Text>}
                </View>
              </ScrollView>
            )}
            {salaryReportView === 'collection' && (
              <ScrollView horizontal showsHorizontalScrollIndicator style={s.reportTableScroll}>
                <View style={[s.reportTable, { minWidth: 1240 }]}>
                  <View style={[s.reportTableRow, s.reportTableHeader]}>
                    {[
                      ['Select', 70], ['Employee', 160], ['Employer', 190], ['Due Date', 120], ['Installment', 105],
                      ['Demand', 120], ['Collected', 120], ['Outstanding', 125], ['Status', 105], ['Paid Date', 120], ['Action', 105],
                    ].map(([label, width]: any) => reportHeaderCell(label, width))}
                  </View>
                  {repaymentRows.map((r: any) => {
                    const due = Number(r.due_amount || 0);
                    const paid = Number(r.paid_amount || 0);
                    const outstanding = Math.max(0, due - paid);
                    const isSelected = selectedRepaymentIds.includes(r.id);
                    return (
                      <View key={r.id} style={s.reportTableRow}>
                        {reportCell(r.status !== 'paid' ? (
                          <TouchableOpacity style={[s.selectBox, isSelected && s.selectBoxActive]} onPress={() => toggleRepaymentSelection(r.id)}>
                            {isSelected ? <Ionicons name="checkmark" size={14} color="#fff" /> : null}
                          </TouchableOpacity>
                        ) : <View style={s.selectBoxSpacer} />, 70)}
                        {reportCell(r.employee_name || r.employee_id || '-', 160)}
                        {reportCell(r.company_name || r.employer_name || (r.employer_id ? 'Employer not available' : 'Not mapped'), 190)}
                        {reportCell(r.due_date || '-', 120)}
                        {reportCell(`${r.installment_number || '-'}/${r.repayment_months || '-'}`, 105)}
                        {reportCell(money(due), 120)}
                        {reportCell(money(paid), 120)}
                        {reportCell(money(outstanding), 125)}
                        {reportCell(reportStatus(r.status), 105)}
                        {reportCell(r.paid_date || '-', 120)}
                        {reportCell(r.status !== 'paid' ? (
                          <View style={s.reportActionWrap}>{reportAction('Post', 'checkmark-done', '#046A4D', () => handleMarkRepaymentPaid(r))}</View>
                        ) : '-', 105)}
                      </View>
                    );
                  })}
                  {repaymentRows.length === 0 && <Text style={s.reportEmptyText}>No collection rows found</Text>}
                </View>
              </ScrollView>
            )}
            {salaryReportView === 'repayment' && (
              <View>
                {repaymentReport?.summary && (
                  <View style={s.summaryGrid}>
                    <View style={[s.summaryCard, { backgroundColor: '#F1F7F4' }]}>
                      <Text style={s.summaryValue}>{repaymentReport.summary.total_installments || 0}</Text>
                      <Text style={s.summaryLabel}>Installments</Text>
                    </View>
                    <View style={[s.summaryCard, { backgroundColor: '#F1F7F4' }]}>
                      <Text style={s.summaryValue}>{money(repaymentReport.summary.total_due)}</Text>
                      <Text style={s.summaryLabel}>Total Due</Text>
                    </View>
                    <View style={[s.summaryCard, { backgroundColor: '#E4F4EE' }]}>
                      <Text style={s.summaryValue}>{repaymentReport.summary.overdue || 0}</Text>
                      <Text style={s.summaryLabel}>Overdue</Text>
                    </View>
                  </View>
                )}
                <ScrollView horizontal showsHorizontalScrollIndicator style={s.reportTableScroll}>
                  <View style={[s.reportTable, { minWidth: 1500 }]}>
                    <View style={[s.reportTableRow, s.reportTableHeader]}>
                      {[
                        ['Select', 70], ['Employee', 160], ['Employer', 190], ['Due Date', 120], ['Installment', 105],
                        ['Principal', 115], ['Interest', 105], ['Opening', 115], ['Closing', 115], ['Due', 115],
                        ['Paid', 115], ['Status', 105], ['Action', 110],
                      ].map(([label, width]: any) => reportHeaderCell(label, width))}
                    </View>
                    {repaymentRows.map((r: any) => (
                      <View key={r.id} style={s.reportTableRow}>
                        {reportCell(r.status !== 'paid' ? (
                          <TouchableOpacity style={[s.selectBox, selectedRepaymentIds.includes(r.id) && s.selectBoxActive]} onPress={() => toggleRepaymentSelection(r.id)}>
                            {selectedRepaymentIds.includes(r.id) ? <Ionicons name="checkmark" size={14} color="#fff" /> : null}
                          </TouchableOpacity>
                        ) : <View style={s.selectBoxSpacer} />, 70)}
                        {reportCell(r.employee_name || r.employee_id || '-', 160)}
                        {reportCell(r.company_name || r.employer_name || (r.employer_id ? 'Employer not available' : 'Not mapped'), 190)}
                        {reportCell(r.due_date || '-', 120)}
                        {reportCell(`${r.installment_number || '-'}/${r.repayment_months || '-'}`, 105)}
                        {reportCell(money(r.principal_amount), 115)}
                        {reportCell(money(r.interest_amount), 105)}
                        {reportCell(money(r.opening_balance), 115)}
                        {reportCell(money(r.closing_balance), 115)}
                        {reportCell(money(r.due_amount), 115)}
                        {reportCell(money(r.paid_amount), 115)}
                        {reportCell(reportStatus(r.status), 105)}
                        {reportCell(r.status !== 'paid' ? (
                          <View style={s.reportActionWrap}>{reportAction('Paid', 'checkmark-done', '#046A4D', () => handleMarkRepaymentPaid(r))}</View>
                        ) : '-', 110)}
                      </View>
                    ))}
                    {repaymentRows.length === 0 && <Text style={s.reportEmptyText}>No repayment schedule found</Text>}
                  </View>
                </ScrollView>
              </View>
            )}
            {false && salaryReportView === 'collection' && repaymentRows.map((r: any) => {
              const due = Number(r.due_amount || 0);
              const paid = Number(r.paid_amount || 0);
              const outstanding = Math.max(0, due - paid);
              const isSelected = selectedRepaymentIds.includes(r.id);
              return (
                <View key={r.id} style={s.card}>
                  <View style={s.cardRow}>
                    {r.status !== 'paid' ? (
                      <TouchableOpacity style={[s.selectBox, isSelected && s.selectBoxActive]} onPress={() => toggleRepaymentSelection(r.id)}>
                        {isSelected ? <Ionicons name="checkmark" size={14} color="#fff" /> : null}
                      </TouchableOpacity>
                    ) : (
                      <View style={s.selectBoxSpacer} />
                    )}
                    <View style={{ flex: 1 }}>
                      <Text style={s.cardTitle}>{r.employee_name || r.employee_id}</Text>
                      <Text style={s.cardSub}>{r.company_name || r.employer_name || (r.employer_id ? 'Employer not available' : 'Not mapped')}</Text>
                      <Text style={s.cardMeta}>Due: {r.due_date || '-'} | Demand: Rs. {due.toLocaleString()} | Collected: Rs. {paid.toLocaleString()}</Text>
                      <Text style={s.cardMeta}>Outstanding: Rs. {outstanding.toLocaleString()} | Installment: {r.installment_number}/{r.repayment_months || '-'}</Text>
                    </View>
                    <View style={[s.badge, { backgroundColor: r.status === 'paid' ? '#E4F4EE' : r.status === 'overdue' ? '#FBE9EB' : '#E4F4EE' }]}>
                      <Text style={[s.badgeText, { color: r.status === 'paid' ? '#0A7F55' : r.status === 'overdue' ? '#C62B3A' : '#046A4D' }]}>{String(r.status || '').toUpperCase()}</Text>
                    </View>
                  </View>
                  {r.status !== 'paid' && (
                    <View style={s.actionRow}>
                      <TouchableOpacity style={[s.actionSmall, { backgroundColor: '#046A4D' }]} onPress={() => handleMarkRepaymentPaid(r)}>
                        <Ionicons name="checkmark-done" size={16} color="#fff" /><Text style={s.actionSmallText}>Post Collection</Text>
                      </TouchableOpacity>
                    </View>
                  )}
                </View>
              );
            })}
            {false && salaryReportView === 'collection' && repaymentRows.length === 0 && (
              <Text style={s.infoText}>No collection rows found</Text>
            )}
            {false && salaryReportView !== 'collection' && salaryReportView !== 'repayment' && salaryRequests.map((req: any) => (
              <View key={req.id} style={s.card}>
                {(() => {
                  const platformFee = Number(req.platform_fee || 0);
                  const processingFee = Number(req.processing_fee || 0);
                  const totalFee = platformFee + processingFee;
                  const primaryFeeLabel = (req.repayment_months || 1) === 1 ? 'Platform Fee' : 'Processing Fee';
                  const primaryFee = (req.repayment_months || 1) === 1 ? platformFee : processingFee;
                  return (
                <>
                <View style={s.cardRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={s.cardTitle}>{req.employee_name || req.employee_id}</Text>
                    <Text style={s.cardSub}>{req.company_name || req.employer_name || (req.employer_id ? 'Employer not available' : 'Not mapped')}{req.employee_email ? ` | ${req.employee_email}` : ''}</Text>
                    <Text style={s.cardAmount}>₹{(req.advance_amount || 0).toLocaleString()}</Text>
                    <Text style={s.cardSub}>{primaryFeeLabel}: ₹{primaryFee.toLocaleString()} | Total Fees: ₹{totalFee.toLocaleString()} | Net: ₹{(req.disbursed_amount || 0).toLocaleString()}</Text>
                    <Text style={s.cardMeta}>Salary: Rs. {(req.monthly_salary || 0).toLocaleString()} | Mobile: {req.employee_mobile || '-'}</Text>
                    <Text style={s.cardMeta}>Repayment: {req.repayment_months === 1 ? 'Next Salary' : `${req.repayment_months || 1} Months`} | EMI: Rs. {(req.installment_amount || 0).toLocaleString()} | Status: {(req.repayment_status || 'pending').toUpperCase()}</Text>
                    <Text style={s.cardMeta}>Next Due: {req.next_due_date || '-'} | Due Amount: Rs. {(req.next_due_amount || 0).toLocaleString()}</Text>
                    <Text style={s.cardMeta}>Bank: {req.bank_name || '-'} | A/C: {req.bank_account || '-'} | IFSC: {req.ifsc_code || '-'}</Text>
                    {(req.designation || req.department) && (
                      <Text style={s.cardMeta}>{req.designation || ''}{req.designation && req.department ? ' | ' : ''}{req.department || ''}</Text>
                    )}
                    <Text style={s.cardMeta}>{(req.repayment_months || 1) === 1 ? `Platform Fee: Rs. ${req.platform_fee || 0}` : `Processing Fee: Rs. ${req.processing_fee || 0}`} | Total Repayment: Rs. {((req.total_repayment_amount || req.repayment_total_amount) || req.advance_amount || 0).toLocaleString()}</Text>
                    {(req.repayment_months || 1) > 1 && (
                      <Text style={s.cardMeta}>ROI: {req.annual_roi_percentage || 0}% annual / {req.monthly_roi_percentage || 0}% monthly | Interest: Rs. {(req.interest_amount || 0).toLocaleString()}</Text>
                    )}
                    <Text style={s.cardDate}>{req.request_date ? new Date(req.request_date).toLocaleDateString() : '-'}</Text>
                  </View>
                  <View style={[s.badge, { backgroundColor: getStatusStyle(req.status).bg }]}>
                    <Text style={[s.badgeText, { color: getStatusStyle(req.status).text }]}>{(req.status || '').toUpperCase()}</Text>
                  </View>
                </View>
                {req.status === 'pending' && (
                  <>
                    <Text style={s.infoText}>Waiting for employer approval before admin disbursement.</Text>
                    <View style={s.actionRow}>
                      <TouchableOpacity style={[s.actionSmall, { backgroundColor: '#046A4D' }]} onPress={() => setSelectedScheduleRequest(req)}>
                        <MaterialCommunityIcons name="calendar-clock" size={14} color="#fff" /><Text style={s.actionSmallText}>Schedule</Text>
                      </TouchableOpacity>
                      <TouchableOpacity style={[s.actionSmall, { backgroundColor: '#3E5247' }]} onPress={() => openSalaryRequestEdit(req)}>
                        <Ionicons name="create-outline" size={14} color="#fff" /><Text style={s.actionSmallText}>Modify</Text>
                      </TouchableOpacity>
                      <TouchableOpacity style={[s.actionSmall, { backgroundColor: '#C62B3A' }]} onPress={() => handleSalaryAction(req.id, 'rejected')}>
                        <Ionicons name="close-circle-outline" size={14} color="#fff" /><Text style={s.actionSmallText}>Reject</Text>
                      </TouchableOpacity>
                    </View>
                  </>
                )}
                {req.status === 'approved' && (
                  <View style={s.actionRow}>
                    <TouchableOpacity style={[s.actionSmall, { backgroundColor: '#046A4D' }]} onPress={() => setSelectedScheduleRequest(req)}>
                      <MaterialCommunityIcons name="calendar-clock" size={14} color="#fff" /><Text style={s.actionSmallText}>Schedule</Text>
                    </TouchableOpacity>
                    <TouchableOpacity style={[s.actionSmall, { backgroundColor: '#3E5247' }]} onPress={() => openSalaryRequestEdit(req)}>
                      <Ionicons name="create-outline" size={14} color="#fff" /><Text style={s.actionSmallText}>Modify</Text>
                    </TouchableOpacity>
                    <TouchableOpacity style={[s.actionSmall, { backgroundColor: '#C62B3A' }]} onPress={() => handleSalaryAction(req.id, 'rejected')}>
                      <Ionicons name="close-circle-outline" size={14} color="#fff" /><Text style={s.actionSmallText}>Reject</Text>
                    </TouchableOpacity>
                    <TouchableOpacity style={[s.actionSmall, { backgroundColor: '#046A4D' }]} onPress={() => handleSalaryAction(req.id, 'disbursed')}>
                      <MaterialCommunityIcons name="bank-transfer" size={16} color="#fff" /><Text style={s.actionSmallText}>Disburse</Text>
                    </TouchableOpacity>
                  </View>
                )}
                {req.status === 'disbursed' && firstGeneratedDocument(req) && (
                  <View style={s.actionRow}>
                    <TouchableOpacity style={[s.actionSmall, { backgroundColor: '#046A4D' }]} onPress={() => setSelectedScheduleRequest(req)}>
                      <MaterialCommunityIcons name="calendar-clock" size={14} color="#fff" /><Text style={s.actionSmallText}>Schedule</Text>
                    </TouchableOpacity>
                    <TouchableOpacity style={[s.actionSmall, { backgroundColor: '#046A4D' }]} onPress={() => handleDocumentAction(req, 'view')}>
                      <Ionicons name="eye-outline" size={14} color="#fff" /><Text style={s.actionSmallText}>View Advice</Text>
                    </TouchableOpacity>
                    <TouchableOpacity style={[s.actionSmall, { backgroundColor: '#046A4D' }]} onPress={() => handleDocumentAction(req, 'download')}>
                      <Ionicons name="download-outline" size={14} color="#fff" /><Text style={s.actionSmallText}>Download</Text>
                    </TouchableOpacity>
                    <TouchableOpacity style={[s.actionSmall, { backgroundColor: '#3E5247' }]} onPress={() => handleDocumentAction(req, 'email')}>
                      <Ionicons name="mail-outline" size={14} color="#fff" /><Text style={s.actionSmallText}>Send Mail</Text>
                    </TouchableOpacity>
                  </View>
                )}
                {!['pending', 'approved'].includes(req.status) && !(req.status === 'disbursed' && firstGeneratedDocument(req)) && (
                  <View style={s.actionRow}>
                    <TouchableOpacity style={[s.actionSmall, { backgroundColor: '#046A4D' }]} onPress={() => setSelectedScheduleRequest(req)}>
                      <MaterialCommunityIcons name="calendar-clock" size={14} color="#fff" /><Text style={s.actionSmallText}>Schedule</Text>
                    </TouchableOpacity>
                  </View>
                )}
                </>
                  );
                })()}
              </View>
            ))}
            {false && salaryReportView !== 'collection' && salaryReportView !== 'early_salary' && (
            <View style={s.reportCard}>
              <Text style={s.reportTitle}>Repayment Schedule</Text>
              {repaymentReport?.summary && (
                <View style={s.summaryGrid}>
                  <View style={[s.summaryCard, { backgroundColor: '#F1F7F4' }]}>
                    <Text style={s.summaryValue}>{repaymentReport.summary.total_installments || 0}</Text>
                    <Text style={s.summaryLabel}>Installments</Text>
                  </View>
                  <View style={[s.summaryCard, { backgroundColor: '#F1F7F4' }]}>
                    <Text style={s.summaryValue}>Rs. {(repaymentReport.summary.total_due || 0).toLocaleString()}</Text>
                    <Text style={s.summaryLabel}>Total Due</Text>
                  </View>
                  <View style={[s.summaryCard, { backgroundColor: '#E4F4EE' }]}>
                    <Text style={s.summaryValue}>{repaymentReport.summary.overdue || 0}</Text>
                    <Text style={s.summaryLabel}>Overdue</Text>
                  </View>
                </View>
              )}
              {(repaymentReport?.repayments || []).map((r: any) => (
                <View key={r.id} style={s.card}>
                  <View style={s.cardRow}>
                    {r.status !== 'paid' ? (
                      <TouchableOpacity style={[s.selectBox, selectedRepaymentIds.includes(r.id) && s.selectBoxActive]} onPress={() => toggleRepaymentSelection(r.id)}>
                        {selectedRepaymentIds.includes(r.id) ? <Ionicons name="checkmark" size={14} color="#fff" /> : null}
                      </TouchableOpacity>
                    ) : (
                      <View style={s.selectBoxSpacer} />
                    )}
                    <View style={{ flex: 1 }}>
                      <Text style={s.cardTitle}>{r.employee_name || r.employee_id}</Text>
                      <Text style={s.cardSub}>{r.company_name || r.employer_name || (r.employer_id ? 'Employer not available' : 'Not mapped')}</Text>
                      <Text style={s.cardMeta}>Due: {r.due_date || '-'} | Installment: {r.installment_number}/{r.repayment_months || '-'}</Text>
                      <Text style={s.cardMeta}>Principal: Rs. {(r.principal_amount || 0).toLocaleString()} | Interest: Rs. {(r.interest_amount || 0).toLocaleString()}</Text>
                      <Text style={s.cardMeta}>Outstanding: Rs. {(r.opening_balance || 0).toLocaleString()} to Rs. {(r.closing_balance || 0).toLocaleString()}</Text>
                      <Text style={s.cardMeta}>Due Amount: Rs. {(r.due_amount || 0).toLocaleString()} | Paid: Rs. {(r.paid_amount || 0).toLocaleString()}</Text>
                    </View>
                    <View style={[s.badge, { backgroundColor: r.status === 'paid' ? '#E4F4EE' : r.status === 'overdue' ? '#FBE9EB' : '#E4F4EE' }]}>
                      <Text style={[s.badgeText, { color: r.status === 'paid' ? '#0A7F55' : r.status === 'overdue' ? '#C62B3A' : '#046A4D' }]}>{String(r.status || '').toUpperCase()}</Text>
                    </View>
                  </View>
                  {r.status !== 'paid' && (
                    <View style={s.actionRow}>
                      <TouchableOpacity style={[s.actionSmall, { backgroundColor: '#046A4D' }]} onPress={() => handleMarkRepaymentPaid(r)}>
                        <Ionicons name="checkmark-done" size={16} color="#fff" /><Text style={s.actionSmallText}>Mark Paid</Text>
                      </TouchableOpacity>
                    </View>
                  )}
                </View>
              ))}
              {(repaymentReport?.repayments || []).length === 0 && (
                <Text style={s.infoText}>No repayment schedule found</Text>
              )}
            </View>
            )}
          </View>
        )}

        {/* VOUCHERS */}
        {activeTab === 'vouchers' && (
          <View>
            <View style={s.workflowHero}>
              <View>
                <Text style={s.workflowLabel}>Voucher Ledger</Text>
                <Text style={s.workflowTitle}>Monitor issued value, unused balance and expiry risk</Text>
              </View>
              <View style={s.workflowSteps}>
                {['Issue', 'Spend', 'Balance', 'Expire'].map(step => <Text key={step} style={s.workflowStep}>{step}</Text>)}
              </View>
            </View>
            <View style={s.metricStrip}>
              <View style={s.metricItem}><Text style={s.metricValue}>{vouchers.length}</Text><Text style={s.metricLabel}>Vouchers</Text></View>
              <View style={s.metricItem}><Text style={s.metricValue}>Rs. {voucherIssuedAmount.toLocaleString()}</Text><Text style={s.metricLabel}>Issued</Text></View>
              <View style={s.metricItem}><Text style={s.metricValue}>Rs. {voucherBalanceAmount.toLocaleString()}</Text><Text style={s.metricLabel}>Balance</Text></View>
            </View>
            <Text style={s.sectionTitle}>
              {selectedEmployer ? `Vouchers - ${selectedEmployer.name || ''}` : 'All Vouchers'}
              {' '}({selectedEmployer ? vouchers.length : 'Select employer to filter'})
            </Text>
            {!selectedEmployer && <Text style={s.infoText}>Select an employer to view their vouchers</Text>}
            {vouchers.map((v: any) => (
              <View key={v.id} style={s.card}>
                <View style={s.cardRow}>
                  <View style={[s.voucherIcon, { backgroundColor: v.color || '#0A8F63' }]}>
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

        {/* GROUP HEALTH */}
        {activeTab === 'group-health' && (
          <View>
            <View style={s.workflowHero}>
              <View>
                <Text style={s.workflowLabel}>Corporate Insurance</Text>
                <Text style={s.workflowTitle}>Enable group health, compare quotations and publish health cards</Text>
              </View>
              <View style={s.headerActions}>
                {selectedEmployer ? (
                  <TouchableOpacity style={s.headerGhostBtn} onPress={handleDownloadGroupHealthCensus}>
                    <Ionicons name="download-outline" size={17} color="#046A4D" />
                    <Text style={s.headerGhostText}>Download Census</Text>
                  </TouchableOpacity>
                ) : null}
                <TouchableOpacity style={s.headerGhostBtn} onPress={loadGroupHealth}>
                  <Ionicons name="refresh" size={17} color="#046A4D" />
                  <Text style={s.headerGhostText}>Refresh</Text>
                </TouchableOpacity>
              </View>
            </View>

            {!selectedEmployer ? (
              <Text style={s.infoText}>Select an employer to manage group health insurance.</Text>
            ) : loadingGroupHealth ? (
              <ActivityIndicator size="large" color="#046A4D" />
            ) : (
              <>
                <View style={s.card}>
                  <View style={s.cardRow}>
                    <View style={{ flex: 1 }}>
                      <Text style={s.cardTitle}>{employerDisplayName(selectedEmployer)}</Text>
                      <Text style={s.cardSub}>
                        Status: {groupHealth?.program?.status || 'not_started'} | Coverage: {groupHealth?.coverage_options?.[groupHealth?.program?.selected_coverage_tier]?.label || 'Not selected'}
                      </Text>
                      {!groupHealthFacilityEnabled ? (
                        <Text style={[s.cardDate, { color: '#C62B3A', fontWeight: '400' }]}>
                          Group Health is disabled in Product Facilities for this employer.
                        </Text>
                      ) : null}
                    </View>
                    <TouchableOpacity style={s.addBtn} onPress={handleEnableGroupHealth}>
                      <Text style={[s.addBtnText, { color: '#fff' }]}>Enable</Text>
                    </TouchableOpacity>
                  </View>
                </View>

                {!groupHealthFacilityEnabled ? (
                  <View style={[s.card, { backgroundColor: '#FAF1DF', borderColor: '#EBD3B5' }]}>
                    <Text style={s.cardTitle}>Service Disabled</Text>
                    <Text style={s.cardSub}>Employers and employees will see Group Health as unavailable until Admin turns it on in Settings &gt; Product Facilities.</Text>
                  </View>
                ) : null}

                <View style={s.settingsCard}>
                  <View style={s.panelHeader}>
                    <View>
                      <Text style={s.settingsSubtitle}>Employee Census</Text>
                      <Text style={s.settingsDesc}>Family data submitted by employees for quotation.</Text>
                    </View>
                    <TouchableOpacity style={s.secondaryBtn} onPress={handleDownloadGroupHealthCensus}>
                      <Ionicons name="download-outline" size={17} color="#046A4D" />
                      <Text style={s.secondaryBtnText}>Download CSV</Text>
                    </TouchableOpacity>
                  </View>
                  {(groupHealth?.census || []).slice(0, 8).map((row: any) => (
                    <View key={row.employee_id} style={s.reportRow}>
                      <View style={{ flex: 1 }}>
                        <Text style={s.reportLabel}>{row.employee_name || row.employee_id}</Text>
                        <Text style={s.cardDate}>DOB {row.employee_dob || '-'} | {row.department || 'General'}</Text>
                      </View>
                      <Text style={s.reportValue}>Rs. {Number(row.sum_assured || 0).toLocaleString('en-IN')} | {row.family_members?.length || 0} members</Text>
                    </View>
                  ))}
                  {(groupHealth?.census || []).length === 0 && <Text style={s.infoText}>No employee data available.</Text>}
                </View>

                <View style={s.settingsCard}>
                  <Text style={s.settingsSubtitle}>Upload Quotation</Text>
                  <Text style={s.settingsDesc}>Upload multiple insurer quotations for employer comparison.</Text>
                  <View style={s.formGrid}>
                    <View style={s.formGroupHalf}>
                      <Text style={s.formLabel}>Insurer / Company</Text>
                      <TextInput style={s.formInput} value={quoteForm.insurer_name} onChangeText={v => setQuoteForm({ ...quoteForm, insurer_name: v })} placeholder="Insurer name" />
                    </View>
                    <View style={s.formGroupHalf}>
                      <Text style={s.formLabel}>Premium Amount</Text>
                      <TextInput style={s.formInput} keyboardType="numeric" value={quoteForm.premium_amount} onChangeText={v => setQuoteForm({ ...quoteForm, premium_amount: v })} placeholder="0" />
                    </View>
                    <View style={s.formGroupHalf}>
                      <Text style={s.formLabel}>Sum Insured</Text>
                      <TextInput style={s.formInput} keyboardType="numeric" value={quoteForm.sum_insured} onChangeText={v => setQuoteForm({ ...quoteForm, sum_insured: v })} placeholder="0" />
                    </View>
                    <View style={s.formGroupHalf}>
                      <Text style={s.formLabel}>Key Benefits</Text>
                      <TextInput style={s.formInput} value={quoteForm.benefits} onChangeText={v => setQuoteForm({ ...quoteForm, benefits: v })} placeholder="Benefits" />
                    </View>
                  </View>
                  <TextInput style={[s.formInput, { marginBottom: 10 }]} value={quoteForm.notes} onChangeText={v => setQuoteForm({ ...quoteForm, notes: v })} placeholder="Exclusions / notes" />
                  <TouchableOpacity style={s.documentUploadBtn} onPress={() => pickGroupHealthFile(setQuoteFile)}>
                    <Ionicons name={quoteFile ? 'document-attach-outline' : 'cloud-upload-outline'} size={18} color="#046A4D" />
                    <Text style={quoteFile ? s.documentUploadTextActive : s.documentUploadText}>{quoteFile ? quoteFile.name : 'Upload quotation PDF'}</Text>
                  </TouchableOpacity>
                  <TouchableOpacity style={s.saveBtn} onPress={handleUploadQuote}>
                    <Text style={s.saveBtnText}>Upload Quotation</Text>
                  </TouchableOpacity>
                </View>

                <View style={s.settingsCard}>
                  <Text style={s.settingsSubtitle}>Quotations</Text>
                  {(groupHealth?.quotes || []).map((quote: any) => (
                    <View key={quote.id} style={s.card}>
                      <Text style={s.cardTitle}>{quote.insurer_name}</Text>
                      <Text style={s.cardSub}>Premium Rs. {Number(quote.premium_amount || 0).toLocaleString('en-IN')} | Cover Rs. {Number(quote.sum_insured || 0).toLocaleString('en-IN')}</Text>
                      <Text style={s.cardDate}>{quote.benefits || quote.notes || '-'}</Text>
                      <View style={s.cardActions}>
                        <TouchableOpacity style={s.secondaryBtn} onPress={() => Platform.OS === 'web' && window.open(`${BACKEND_URL}/api/group-health/quotes/${quote.id}/download`, '_blank')}>
                          <Text style={s.secondaryBtnText}>View PDF</Text>
                        </TouchableOpacity>
                        <TouchableOpacity style={s.secondaryBtn} onPress={() => handleQuoteStatus(quote.id, 'approved')}>
                          <Text style={s.secondaryBtnText}>Mark Approved</Text>
                        </TouchableOpacity>
                        <TouchableOpacity style={s.logoRemoveBtn} onPress={() => handleQuoteStatus(quote.id, 'withdrawn')}>
                          <Text style={s.logoRemoveText}>Withdraw</Text>
                        </TouchableOpacity>
                      </View>
                      <Text style={s.cardDate}>Status: {quote.status}</Text>
                    </View>
                  ))}
                  {(groupHealth?.quotes || []).length === 0 && <Text style={s.infoText}>No quotations uploaded yet.</Text>}
                </View>

                <View style={s.settingsCard}>
                  <Text style={s.settingsSubtitle}>Final Policy & Health Cards</Text>
                  <TouchableOpacity style={s.documentUploadBtn} onPress={() => pickGroupHealthFile(setPolicyFile)}>
                    <Ionicons name={policyFile ? 'document-attach-outline' : 'cloud-upload-outline'} size={18} color="#046A4D" />
                    <Text style={policyFile ? s.documentUploadTextActive : s.documentUploadText}>{policyFile ? policyFile.name : 'Upload final policy document'}</Text>
                  </TouchableOpacity>
                  <TouchableOpacity style={s.saveBtn} onPress={handleUploadPolicy}>
                    <Text style={s.saveBtnText}>Upload Policy</Text>
                  </TouchableOpacity>
                  <TouchableOpacity style={[s.documentUploadBtn, { marginTop: 12 }]} onPress={() => pickGroupHealthFile(setCardsZipFile, true)}>
                    <Ionicons name={cardsZipFile ? 'archive-outline' : 'cloud-upload-outline'} size={18} color="#046A4D" />
                    <Text style={cardsZipFile ? s.documentUploadTextActive : s.documentUploadText}>{cardsZipFile ? cardsZipFile.name : 'Upload health cards ZIP by employee_id'}</Text>
                  </TouchableOpacity>
                  <TouchableOpacity style={s.saveBtn} onPress={handleUploadHealthCards}>
                    <Text style={s.saveBtnText}>Upload Health Cards</Text>
                  </TouchableOpacity>
                </View>
              </>
            )}
          </View>
        )}

        {activeTab === 'kyc' && <KycReviewPanel mode="admin" />}
        {activeTab === 'eligibility' && <EligibilityRulesPanel prefillEmployeeId={cibilEmployeeId} />}
        {activeTab === 'cards' && <AdminPrepaidCards />}

        {activeTab === 'notifications' && (
          <View>
            <Text style={s.sectionTitle}>Notification Broadcast</Text>
            <View style={s.settingsCard}>
              <Text style={s.settingsSubtitle}>Create Notification</Text>
              <Text style={s.settingsDesc}>Send instant or scheduled push and in-app notifications.</Text>
              <View style={s.formGroup}>
                <Text style={s.formLabel}>Title</Text>
                <TextInput style={s.formInput} value={notificationForm.title} onChangeText={v => setNotificationForm({ ...notificationForm, title: v })} placeholder="e.g. Salary advance approved" placeholderTextColor="#8FA39A" />
              </View>
              <View style={s.formGroup}>
                <Text style={s.formLabel}>Message</Text>
                <TextInput style={[s.formInput, { minHeight: 82, textAlignVertical: 'top' }]} value={notificationForm.body} onChangeText={v => setNotificationForm({ ...notificationForm, body: v })} placeholder="Write the notification body" placeholderTextColor="#8FA39A" multiline />
              </View>
              <View style={s.formRow}>
                <View style={s.formGroupHalf}>
                  <Text style={s.formLabel}>Category</Text>
                  <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
                    {[
                      ['system', 'System'],
                      ['early_salary', 'Early Salary'],
                      ['insurance_management', 'Insurance'],
                      ['payments', 'Payments'],
                      ['offers', 'Offers'],
                      ['employee_wellness', 'Wellness'],
                    ].map(([key, label]) => (
                      <TouchableOpacity key={key} style={[s.actionSmall, { backgroundColor: notificationForm.category === key ? '#046A4D' : '#E5ECE8' }]} onPress={() => setNotificationForm({ ...notificationForm, category: key })}>
                        <Text style={[s.actionSmallText, { color: notificationForm.category === key ? '#fff' : '#101C17' }]}>{label}</Text>
                      </TouchableOpacity>
                    ))}
                  </ScrollView>
                </View>
                <View style={s.formGroupHalf}>
                  <Text style={s.formLabel}>Priority</Text>
                  <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
                    {['normal', 'high', 'critical'].map(key => (
                      <TouchableOpacity key={key} style={[s.actionSmall, { backgroundColor: notificationForm.priority === key ? '#046A4D' : '#E5ECE8' }]} onPress={() => setNotificationForm({ ...notificationForm, priority: key })}>
                        <Text style={[s.actionSmallText, { color: notificationForm.priority === key ? '#fff' : '#101C17', textTransform: 'capitalize' }]}>{key}</Text>
                      </TouchableOpacity>
                    ))}
                  </ScrollView>
                </View>
              </View>
              <View style={s.formGroup}>
                <Text style={s.formLabel}>Audience</Text>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
                  {[
                    ['all', 'All Users'],
                    ['employees', 'All Employees'],
                    ['employers', 'All Employers'],
                    ['corporate', selectedEmployer ? `Selected Corporate` : 'Corporate'],
                    ['employee', 'Employee ID'],
                  ].map(([key, label]) => (
                    <TouchableOpacity key={key} style={[s.actionSmall, { backgroundColor: notificationForm.target_type === key ? '#046A4D' : '#E5ECE8' }]} onPress={() => setNotificationForm({ ...notificationForm, target_type: key })}>
                      <Text style={[s.actionSmallText, { color: notificationForm.target_type === key ? '#fff' : '#101C17' }]}>{label}</Text>
                    </TouchableOpacity>
                  ))}
                </ScrollView>
                {notificationForm.target_type === 'corporate' && !selectedEmployer ? (
                  <Text style={[s.settingsDesc, { marginTop: 8, marginBottom: 0 }]}>Select an employer from the sidebar filter before sending to a corporate.</Text>
                ) : null}
              </View>
              {notificationForm.target_type === 'employee' ? (
                <View style={s.formGroup}>
                  <Text style={s.formLabel}>Employee ID</Text>
                  <TextInput style={s.formInput} value={notificationForm.employee_id} onChangeText={v => setNotificationForm({ ...notificationForm, employee_id: v })} placeholder="EMP001" placeholderTextColor="#8FA39A" autoCapitalize="characters" />
                </View>
              ) : null}
              <View style={s.formRow}>
                <View style={s.formGroupHalf}>
                  <Text style={s.formLabel}>Deep Link</Text>
                  <TextInput style={s.formInput} value={notificationForm.deep_link} onChangeText={v => setNotificationForm({ ...notificationForm, deep_link: v })} placeholder="/notifications" placeholderTextColor="#8FA39A" />
                </View>
                <View style={s.formGroupHalf}>
                  <Text style={s.formLabel}>Schedule Time</Text>
                  <TextInput style={s.formInput} value={notificationForm.scheduled_time} onChangeText={v => setNotificationForm({ ...notificationForm, scheduled_time: v })} placeholder="YYYY-MM-DDTHH:mm:ss" placeholderTextColor="#8FA39A" />
                </View>
              </View>
              <TouchableOpacity style={s.documentUploadBtn} onPress={pickNotificationImage}>
                <Ionicons name={notificationImage ? 'image' : 'cloud-upload-outline'} size={18} color="#046A4D" />
                <Text style={notificationImage ? s.documentUploadTextActive : s.documentUploadText}>{notificationImage ? notificationImage.name : 'Upload rich notification image'}</Text>
              </TouchableOpacity>
              <View style={s.formRow}>
                <TouchableOpacity style={[s.saveBtn, { flex: 1 }]} onPress={() => handleCreateNotification(true)}>
                  <Ionicons name="send-outline" size={17} color="#fff" />
                  <Text style={s.saveBtnText}>Send Now</Text>
                </TouchableOpacity>
                <TouchableOpacity style={[s.saveBtn, { flex: 1, backgroundColor: '#101C17' }]} onPress={() => handleCreateNotification(false)}>
                  <Ionicons name="time-outline" size={17} color="#fff" />
                  <Text style={s.saveBtnText}>Schedule</Text>
                </TouchableOpacity>
              </View>
            </View>

            <View style={[s.settingsCard, { marginTop: 16 }]}>
              <View style={s.sectionHeader}>
                <View>
                  <Text style={s.settingsSubtitle}>Delivery History</Text>
                  <Text style={[s.settingsDesc, { marginBottom: 0 }]}>Reports are available for sent, failed, and clicked notifications.</Text>
                </View>
                <TouchableOpacity style={s.headerGhostBtn} onPress={loadAdminNotifications}>
                  <Ionicons name="refresh" size={16} color="#046A4D" />
                  <Text style={s.headerGhostText}>Refresh</Text>
                </TouchableOpacity>
              </View>
              {loadingNotifications ? <ActivityIndicator color="#046A4D" /> : adminNotifications.slice(0, 8).map(item => (
                <View key={item.id} style={s.tableRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={s.tablePrimary}>{item.title}</Text>
                    <Text style={s.tableMuted}>{item.category} • {item.status}</Text>
                  </View>
                  <Text style={s.tableAmount}>{item.priority}</Text>
                </View>
              ))}
            </View>
          </View>
        )}

        {/* SETTINGS */}
        {activeTab === 'settings' && (
          <View>
            <Text style={s.sectionTitle}>Platform Settings</Text>
            
            {/* Employer Selection Info */}
            <View style={[s.card, { backgroundColor: selectedEmployer ? '#F1F7F4' : '#F1F7F4', marginBottom: 16 }]}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <Ionicons name={selectedEmployer ? 'business' : 'globe'} size={20} color="#046A4D" />
                <View style={{ flex: 1 }}>
                  <Text style={{ fontFamily: FONT.regular, fontSize: 18, fontWeight: 'normal', color: '#101C17' }}>
                    {selectedEmployer ? `Settings for: ${selectedEmployer.name}` : 'Global Platform Settings'}
                  </Text>
                  <Text style={{ fontFamily: FONT.regular, fontSize: 14, color: '#566A5F' }}>
                    {selectedEmployer 
                      ? 'These settings apply only to this employer' 
                      : 'Select an employer above to configure employer-specific settings'}
                  </Text>
                </View>
              </View>
            </View>
            
            {loadingSettings ? (
              <ActivityIndicator size="large" color="#046A4D" />
            ) : (
              <View>
                {selectedEmployer && (
                  <View style={s.settingsCard}>
                    <Text style={s.settingsSubtitle}>White Label Branding</Text>
                    <Text style={s.settingsDesc}>
                      {"Upload the employer logo shown in that employer's dashboard sidebar and header."}
                    </Text>
                    <View style={s.logoBrandingRow}>
                      <View style={s.logoPreviewBox}>
                        {selectedEmployer.company_logo_base64 ? (
                          <Image
                            source={{ uri: `data:${selectedEmployer.company_logo_type || 'image/png'};base64,${selectedEmployer.company_logo_base64}` }}
                            style={s.logoPreviewImage}
                            resizeMode="contain"
                          />
                        ) : (
                          <MaterialCommunityIcons name="image-plus" size={28} color="#8FA39A" />
                        )}
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text style={s.facilityTitle}>{selectedEmployer.company_logo_name || 'No logo uploaded'}</Text>
                        <Text style={s.facilityDesc}>Recommended: transparent PNG or square logo. This is controlled only by Admin.</Text>
                        <View style={s.logoActionRow}>
                          <TouchableOpacity style={s.headerGhostBtn} onPress={handlePickEmployerLogo}>
                            <Ionicons name="cloud-upload-outline" size={17} color="#046A4D" />
                            <Text style={s.headerGhostText}>{selectedEmployer.company_logo_base64 ? 'Replace Logo' : 'Upload Logo'}</Text>
                          </TouchableOpacity>
                          {selectedEmployer.company_logo_base64 ? (
                            <TouchableOpacity style={s.logoRemoveBtn} onPress={handleRemoveEmployerLogo}>
                              <Ionicons name="trash-outline" size={17} color="#C62B3A" />
                              <Text style={s.logoRemoveText}>Remove</Text>
                            </TouchableOpacity>
                          ) : null}
                        </View>
                      </View>
                    </View>
                  </View>
                )}

                <View style={s.settingsCard}>
                  <Text style={s.settingsSubtitle}>Product Facilities</Text>
                  <Text style={s.settingsDesc}>
                    Control which products are available for {selectedEmployer ? selectedEmployer.name : 'all employers by default'}.
                  </Text>
                  {[
                    { key: 'reimbursement_enabled', title: 'Reimbursement', desc: 'Employees can submit and track reimbursement claims.' },
                    { key: 'early_salary_enabled', title: 'Early Salary', desc: 'Employees can request salary advances.' },
                    { key: 'credit_card_enabled', title: 'Credit Card Facility', desc: 'Employees can add cards and record card payments.' },
                    { key: 'group_health_enabled', title: 'Group Health', desc: 'Employers and employees can use the corporate group health workflow.' },
                  ].map(item => (
                    <View key={item.key} style={s.facilityRow}>
                      <View style={{ flex: 1 }}>
                        <Text style={s.facilityTitle}>{item.title}</Text>
                        <Text style={s.facilityDesc}>{item.desc}</Text>
                      </View>
                      <Switch
                        value={platformSettings[item.key] !== false}
                        onValueChange={value => setPlatformSettings({ ...platformSettings, [item.key]: value })}
                        thumbColor={platformSettings[item.key] !== false ? '#046A4D' : '#fff'}
                        trackColor={{ false: '#cbd5e1', true: '#BFE6D5' }}
                      />
                    </View>
                  ))}
                </View>

                {/* Fee Slabs Section */}
                <View style={s.settingsCard}>
                  <Text style={s.settingsSubtitle}>Early Salary Fee Slabs</Text>
                  <Text style={s.settingsDesc}>Configure platform fees based on advance amount ranges</Text>

                  <View style={s.formGroup}>
                    <Text style={s.formLabel}>Platform Fee Type (Next Salary)</Text>
                    <View style={{ flexDirection: 'row', gap: 8 }}>
                      {[
                        { key: 'amount', label: 'Amount' },
                        { key: 'percentage', label: '%' },
                      ].map(option => (
                        <TouchableOpacity key={option.key} style={[s.actionSmall, { backgroundColor: platformSettings.platform_fee_type === option.key ? '#046A4D' : '#E5ECE8' }]}
                          onPress={() => setPlatformSettings({ ...platformSettings, platform_fee_type: option.key })}>
                          <Text style={[s.actionSmallText, { color: platformSettings.platform_fee_type === option.key ? '#fff' : '#101C17' }]}>{option.label}</Text>
                        </TouchableOpacity>
                      ))}
                    </View>
                  </View>
                  {platformSettings.platform_fee_type === 'percentage' && (
                    <View style={s.formGroup}>
                      <Text style={s.formLabel}>Platform Fee %</Text>
                      <TextInput style={s.formInput} keyboardType="numeric" value={String(platformSettings.platform_fee_percentage || '')} onChangeText={v => setPlatformSettings({ ...platformSettings, platform_fee_percentage: parseFloat(v) || 0 })} />
                    </View>
                  )}
                  
                  {/* Existing Slabs Preview */}
                  {platformSettings.fee_slabs && platformSettings.fee_slabs.length > 0 ? (
                    <View style={{ marginBottom: 16 }}>
                      <Text style={{ fontFamily: FONT.regular, fontSize: 15, fontWeight: 'normal', color: '#101C17', marginBottom: 8 }}>
                        Current Fee Slabs ({platformSettings.fee_slabs.length})
                      </Text>
                      {platformSettings.fee_slabs.map((slab: any, index: number) => (
                        <View key={index} style={s.slabRow}>
                          <View style={s.slabInfo}>
                            <Text style={s.slabRange}>₹{slab.min_amount?.toLocaleString('en-IN')} - ₹{slab.max_amount?.toLocaleString('en-IN')}</Text>
                            <Text style={s.slabFee}>Fee: ₹{slab.fee?.toLocaleString('en-IN')}</Text>
                          </View>
                          <TouchableOpacity style={s.slabDeleteBtn} onPress={() => handleRemoveSlab(index)}>
                            <Ionicons name="trash-outline" size={18} color="#C62B3A" />
                          </TouchableOpacity>
                        </View>
                      ))}
                    </View>
                  ) : (
                    <View style={{ backgroundColor: '#E4F4EE', padding: 12, borderRadius: 8, marginBottom: 16 }}>
                      <Text style={{ fontFamily: FONT.regular, fontSize: 13, color: '#046A4D' }}>No fee slabs configured. Add slabs below.</Text>
                    </View>
                  )}
                  
                  {/* Add New Slab */}
                  <View style={s.addSlabSection}>
                    <Text style={s.addSlabTitle}>Add New Fee Slab</Text>
                    <View style={{ marginBottom: 12 }}>
                      <View style={{ marginBottom: 8 }}>
                        <Text style={{ fontFamily: FONT.regular, fontSize: 14, color: '#566A5F', marginBottom: 4 }}>Minimum Amount (₹)</Text>
                        <TextInput style={s.formInput} placeholder="e.g. 0" placeholderTextColor="#8FA39A"
                          keyboardType="numeric" value={newSlab.min_amount} onChangeText={v => setNewSlab({ ...newSlab, min_amount: v })} />
                      </View>
                      <View style={{ marginBottom: 8 }}>
                        <Text style={{ fontFamily: FONT.regular, fontSize: 14, color: '#566A5F', marginBottom: 4 }}>Maximum Amount (₹)</Text>
                        <TextInput style={s.formInput} placeholder="e.g. 25000" placeholderTextColor="#8FA39A"
                          keyboardType="numeric" value={newSlab.max_amount} onChangeText={v => setNewSlab({ ...newSlab, max_amount: v })} />
                      </View>
                      <View style={{ marginBottom: 8 }}>
                        <Text style={{ fontFamily: FONT.regular, fontSize: 14, color: '#566A5F', marginBottom: 4 }}>Platform Fee (₹)</Text>
                        <TextInput style={s.formInput} placeholder="e.g. 499" placeholderTextColor="#8FA39A"
                          keyboardType="numeric" value={newSlab.fee} onChangeText={v => setNewSlab({ ...newSlab, fee: v })} />
                      </View>
                    </View>
                    <TouchableOpacity style={s.addSlabBtn} onPress={handleAddSlab}>
                      <Ionicons name="add-circle" size={18} color="#046A4D" />
                      <Text style={s.addSlabBtnText}>Add Slab</Text>
                    </TouchableOpacity>
                  </View>
                </View>

                <View style={s.settingsCard}>
                  <Text style={s.settingsSubtitle}>Early Salary Repayment Options</Text>
                  <Text style={s.settingsDesc}>Choose which repayment tenures employees can select for early salary requests.</Text>
                  <View style={s.formGrid}>
                    {REPAYMENT_OPTIONS.map(option => {
                      const allowedMonths = normalizeAllowedRepaymentMonths(platformSettings.allowed_repayment_months);
                      const isEnabled = allowedMonths.includes(option.months);
                      return (
                        <TouchableOpacity
                          key={option.months}
                          style={[s.filterChip, isEnabled && s.filterChipActive]}
                          onPress={() => {
                            const next = isEnabled
                              ? allowedMonths.filter(month => month !== option.months)
                              : normalizeAllowedRepaymentMonths([...allowedMonths, option.months]);
                            if (next.length === 0) {
                              showAlert('Repayment Option Required', 'Keep at least one repayment option enabled.');
                              return;
                            }
                            setPlatformSettings({ ...platformSettings, allowed_repayment_months: next });
                          }}
                        >
                          <Text style={[s.filterChipText, isEnabled && s.filterChipTextActive]}>{option.label}</Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                </View>

                <View style={s.settingsCard}>
                  <Text style={s.settingsSubtitle}>Multi-Month ROI & Processing Fee</Text>
                  <Text style={s.settingsDesc}>Applies to 2, 3, 4 and 6 month repayment options.</Text>
                  <View style={s.formGroup}>
                    <Text style={s.formLabel}>Annual ROI %</Text>
                    <TextInput style={s.formInput} keyboardType="numeric" value={String(platformSettings.annual_roi_percentage || '')} onChangeText={v => setPlatformSettings({ ...platformSettings, annual_roi_percentage: parseFloat(v) || 0 })} />
                  </View>
                  <View style={s.formGroup}>
                    <Text style={s.formLabel}>Processing Fee Type</Text>
                    <View style={{ flexDirection: 'row', gap: 8 }}>
                      {[
                        { key: 'amount', label: 'Amount' },
                        { key: 'percentage', label: '%' },
                      ].map(option => (
                        <TouchableOpacity key={option.key} style={[s.actionSmall, { backgroundColor: platformSettings.processing_fee_type === option.key ? '#046A4D' : '#E5ECE8' }]}
                          onPress={() => setPlatformSettings({ ...platformSettings, processing_fee_type: option.key })}>
                          <Text style={[s.actionSmallText, { color: platformSettings.processing_fee_type === option.key ? '#fff' : '#101C17' }]}>{option.label}</Text>
                        </TouchableOpacity>
                      ))}
                    </View>
                  </View>
                  <View style={s.addSlabRow}>
                    <View style={{ flex: 1 }}>
                      <Text style={s.formLabel}>Processing Fee Amount</Text>
                      <TextInput style={s.formInput} keyboardType="numeric" value={String(platformSettings.processing_fee_amount || '')} onChangeText={v => setPlatformSettings({ ...platformSettings, processing_fee_amount: parseFloat(v) || 0 })} />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={s.formLabel}>Processing Fee %</Text>
                      <TextInput style={s.formInput} keyboardType="numeric" value={String(platformSettings.processing_fee_percentage || '')} onChangeText={v => setPlatformSettings({ ...platformSettings, processing_fee_percentage: parseFloat(v) || 0 })} />
                    </View>
                  </View>
                  <View style={s.formGroup}>
                    <Text style={s.formLabel}>GST on fees % (added to the slab / processing fee and deducted at disbursement)</Text>
                    <TextInput style={s.formInput} keyboardType="numeric" value={String(platformSettings.gst_percentage ?? 18)} onChangeText={v => setPlatformSettings({ ...platformSettings, gst_percentage: v === '' ? 0 : (parseFloat(v) || 0) })} />
                  </View>
                </View>

                {/* Limits Section */}
                <View style={s.settingsCard}>
                  <Text style={s.settingsSubtitle}>Salary Advance Limits</Text>
                  <Text style={s.settingsDesc}>Set maximum limits for early salary advances</Text>
                  
                  <View style={s.formGroup}>
                    <Text style={s.formLabel}>Max Salary Percentage (%)</Text>
                    <TextInput style={s.formInput} placeholder="e.g., 50" placeholderTextColor="#8FA39A" keyboardType="numeric"
                      value={String(platformSettings.max_salary_percentage || '')}
                      onChangeText={v => setPlatformSettings({ ...platformSettings, max_salary_percentage: parseFloat(v) || 0 })} />
                    <Text style={s.formHint}>Maximum percentage of salary allowed for advance (e.g., 50 = 50%)</Text>
                  </View>
                  
                  <View style={s.formGroup}>
                    <Text style={s.formLabel}>Min Early Salary Amount (₹)</Text>
                    <TextInput style={s.formInput} placeholder="e.g., 1000" placeholderTextColor="#8FA39A" keyboardType="numeric"
                      value={String(platformSettings.min_early_salary_amount || '')}
                      onChangeText={v => setPlatformSettings({ ...platformSettings, min_early_salary_amount: parseFloat(v) || 0 })} />
                  </View>
                  
                  <View style={s.formGroup}>
                    <Text style={s.formLabel}>Max Early Salary Amount (₹)</Text>
                    <TextInput style={s.formInput} placeholder="e.g., 100000" placeholderTextColor="#8FA39A" keyboardType="numeric"
                      value={String(platformSettings.max_early_salary_amount || '')}
                      onChangeText={v => setPlatformSettings({ ...platformSettings, max_early_salary_amount: parseFloat(v) || 0 })} />
                  </View>

                  <View style={s.formGroup}>
                    <Text style={s.formLabel}>Salary Date</Text>
                    <TextInput style={s.formInput} placeholder="e.g., 1" placeholderTextColor="#8FA39A" keyboardType="numeric"
                      value={String(platformSettings.salary_date || '')}
                      onChangeText={v => setPlatformSettings({ ...platformSettings, salary_date: Math.max(1, Math.min(31, parseInt(v, 10) || 1)) })} />
                    <Text style={s.formHint}>Day of month used as the first repayment due date</Text>
                  </View>
                </View>

                {/* Withdrawal Limits Section */}
                <View style={s.settingsCard}>
                  <Text style={s.settingsSubtitle}>Withdrawal Limits</Text>
                  <Text style={s.settingsDesc}>Configure maximum withdrawals per employee</Text>
                  
                  <View style={s.formGroup}>
                    <Text style={s.formLabel}>Max Withdrawals Per Month</Text>
                    <TextInput style={s.formInput} placeholder="e.g., 2" placeholderTextColor="#8FA39A" keyboardType="numeric"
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
              <TouchableOpacity onPress={() => setShowEmployerPicker(false)}><Ionicons name="close" size={24} color="#101C17" /></TouchableOpacity>
            </View>
            <View style={s.searchBox}>
              <Ionicons name="search" size={18} color="#8FA39A" />
              <TextInput style={s.searchInput} placeholder="Search employer..." placeholderTextColor="#8FA39A"
                value={searchQuery} onChangeText={setSearchQuery} />
            </View>
            <ScrollView style={{ maxHeight: 400 }}>
              <TouchableOpacity style={s.pickerItem} onPress={clearFilter}>
                <MaterialCommunityIcons name="select-all" size={20} color="#566A5F" />
                <Text style={s.pickerText}>Show All (No Filter)</Text>
              </TouchableOpacity>
              {filteredEmployers.map(emp => (
                <TouchableOpacity key={emp.id} style={[s.pickerItem, selectedEmployer?.id === emp.id && s.pickerItemActive]}
                  onPress={() => selectEmployer(emp)}>
                  <View style={s.avatar}><Text style={s.avatarText}>{(employerDisplayName(emp) || 'E')[0]}</Text></View>
                  <View style={{ flex: 1 }}>
                    <Text style={s.pickerTitle}>{employerDisplayName(emp)}</Text>
                    <Text style={s.pickerSub}>{emp.employee_count || 0} employees | {employerContactLabel(emp)}</Text>
                  </View>
                  {selectedEmployer?.id === emp.id && <Ionicons name="checkmark-circle" size={22} color="#046A4D" />}
                </TouchableOpacity>
              ))}
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* EMPLOYEE DASHBOARD MODAL */}
      <Modal visible={!!selectedEmployeeProfile} transparent animationType="slide">
        <View style={s.modalOverlay}>
          <View style={[s.modalContent, { maxHeight: '88%' }]}>
            <View style={s.modalHeader}>
              <Text style={s.modalTitle}>Employee Dashboard</Text>
              <TouchableOpacity onPress={() => setSelectedEmployeeProfile(null)}>
                <Ionicons name="close" size={24} color="#101C17" />
              </TouchableOpacity>
            </View>
            {selectedEmployeeProfile && (() => {
              const dashboard = getAdminEmployeeDashboard(selectedEmployeeProfile);
              return (
                <ScrollView showsVerticalScrollIndicator={false}>
                  <View style={s.profileHeader}>
                    <View style={s.avatar}>
                      <Text style={s.avatarText}>{(selectedEmployeeProfile.name || 'E')[0]}</Text>
                    </View>
                    <Text style={s.profileName}>{selectedEmployeeProfile.name || 'Unknown'}</Text>
                    <Text style={s.profileSub}>{selectedEmployeeProfile.designation || 'Employee'} | {selectedEmployeeProfile.department || '-'}</Text>
                  </View>
                  <View style={s.profileDashboardGrid}>
                    <View style={s.profileMetricCard}>
                      <Text style={s.profileMetricValue}>₹{dashboard.salaryAdvanced.toLocaleString()}</Text>
                      <Text style={s.profileMetricLabel}>Salary Advanced</Text>
                    </View>
                    <View style={s.profileMetricCard}>
                      <Text style={s.profileMetricValue}>₹{dashboard.withdrawalAmount.toLocaleString()}</Text>
                      <Text style={s.profileMetricLabel}>Withdrawn</Text>
                    </View>
                    <View style={s.profileMetricCard}>
                      <Text style={s.profileMetricValue}>₹{dashboard.expenseClaimed.toLocaleString()}</Text>
                      <Text style={s.profileMetricLabel}>Expense Claimed</Text>
                    </View>
                    <View style={s.profileMetricCard}>
                      <Text style={s.profileMetricValue}>₹{dashboard.voucherIssued.toLocaleString()}</Text>
                      <Text style={s.profileMetricLabel}>Vouchers</Text>
                    </View>
                  </View>
                  {[
                    { label: 'Email', value: selectedEmployeeProfile.email },
                    { label: 'Mobile', value: selectedEmployeeProfile.mobile },
                    { label: 'Employee ID', value: selectedEmployeeProfile.employee_id },
                    { label: 'Employer', value: selectedEmployeeProfile.employer_id ? (selectedEmployeeProfile.employer_name || selectedEmployer?.name || '-') : 'Not mapped (signed up on their own)' },
                    { label: 'Monthly Salary', value: selectedEmployeeProfile.monthly_salary ? `₹${Number(selectedEmployeeProfile.monthly_salary).toLocaleString()}` : '-' },
                    { label: 'Joining Date', value: selectedEmployeeProfile.joining_date || '-' },
                    { label: 'Bank', value: selectedEmployeeProfile.bank_name || '-' },
                    { label: 'IFSC', value: selectedEmployeeProfile.ifsc_code || '-' },
                    { label: 'Requests', value: `${dashboard.salaryRequestCount} salary | ${dashboard.expenseCount} expense | ${dashboard.withdrawalCount} withdrawal` },
                  ].map(item => (
                    <View key={item.label} style={s.detailRow}>
                      <Text style={s.detailLabel}>{item.label}</Text>
                      <Text style={s.detailValue}>{item.value || '-'}</Text>
                    </View>
                  ))}
                  <TouchableOpacity style={[s.submitBtn, { marginTop: 16 }]} onPress={() => openEditUser(selectedEmployeeProfile)}>
                    <Text style={s.submitBtnText}>Edit Employee</Text>
                  </TouchableOpacity>
                </ScrollView>
              );
            })()}
          </View>
        </View>
      </Modal>

      {/* MODIFY EARLY SALARY REQUEST MODAL */}
      <Modal visible={showEditSalaryRequest} transparent animationType="slide">
        <View style={s.modalOverlay}>
          <View style={[s.modalContent, { maxHeight: '72%' }]}>
            <View style={s.modalHeader}>
              <Text style={s.modalTitle}>Modify Early Salary Request</Text>
              <TouchableOpacity onPress={() => { setShowEditSalaryRequest(false); setEditingSalaryRequest(null); }}>
                <Ionicons name="close" size={24} color="#101C17" />
              </TouchableOpacity>
            </View>
            <ScrollView showsVerticalScrollIndicator={false}>
              <View style={s.detailRow}>
                <Text style={s.detailLabel}>Employee</Text>
                <Text style={s.detailValue}>{editingSalaryRequest?.employee_name || editingSalaryRequest?.employee_id || '-'}</Text>
              </View>
              <View style={s.detailRow}>
                <Text style={s.detailLabel}>Employer</Text>
                <Text style={s.detailValue}>{editingSalaryRequest?.company_name || editingSalaryRequest?.employer_name || '-'}</Text>
              </View>
              <View style={s.formGroup}>
                <Text style={s.formLabel}>Advance Amount *</Text>
                <TextInput
                  style={s.formInput}
                  value={salaryRequestForm.advance_amount}
                  placeholder="Enter amount"
                  placeholderTextColor="#8FA39A"
                  keyboardType="numeric"
                  onChangeText={v => setSalaryRequestForm({ ...salaryRequestForm, advance_amount: v })}
                />
              </View>
              <View style={s.formGroup}>
                <Text style={s.formLabel}>Repayment Plan *</Text>
                <View style={s.formGrid}>
                  {REPAYMENT_OPTIONS
                    .filter(option => normalizeAllowedRepaymentMonths(platformSettings.allowed_repayment_months).includes(option.months))
                    .map(option => (
                    <TouchableOpacity
                      key={option.months}
                      style={[s.filterChip, salaryRequestForm.repayment_months === String(option.months) && s.filterChipActive]}
                      onPress={() => setSalaryRequestForm({ ...salaryRequestForm, repayment_months: String(option.months) })}
                    >
                      <Text style={[s.filterChipText, salaryRequestForm.repayment_months === String(option.months) && s.filterChipTextActive]}>
                        {option.label}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>
              </View>
              <Text style={s.formHint}>Fees, net disbursement, total repayment and EMI will be recalculated after saving.</Text>
              <TouchableOpacity style={s.submitBtn} onPress={handleModifySalaryRequest}>
                <Text style={s.submitBtnText}>Save Request Changes</Text>
              </TouchableOpacity>
            </ScrollView>
          </View>
        </View>
      </Modal>

      <RepaymentScheduleModal
        visible={!!selectedScheduleRequest}
        request={selectedScheduleRequest}
        onClose={() => setSelectedScheduleRequest(null)}
        onMarkPaid={handleMarkRepaymentPaid}
      />

      {/* EDIT USER MODAL */}
      <Modal visible={showEditUser} transparent animationType="slide">
        <View style={s.modalOverlay}>
          <View style={[s.modalContent, { maxHeight: '90%' }]}>
            <View style={s.modalHeader}>
              <Text style={s.modalTitle}>Edit {editingUser?.role === 'employer' ? 'Employer' : 'Employee'}</Text>
              <TouchableOpacity onPress={() => { setShowEditUser(false); setEditingUser(null); }}>
                <Ionicons name="close" size={24} color="#101C17" />
              </TouchableOpacity>
            </View>
            <ScrollView showsVerticalScrollIndicator={false}>
              <View style={s.formGroup}>
                <Text style={s.formLabel}>Full Name *</Text>
                <TextInput style={s.formInput} value={editingUser?.name || ''} placeholder="Name" placeholderTextColor="#8FA39A"
                  onChangeText={v => setEditingUser({ ...editingUser, name: v })} />
              </View>
              <View style={s.formGroup}>
                <Text style={s.formLabel}>Email *</Text>
                <TextInput style={s.formInput} value={editingUser?.email || ''} placeholder="Email" placeholderTextColor="#8FA39A"
                  autoCapitalize="none" keyboardType="email-address"
                  onChangeText={v => setEditingUser({ ...editingUser, email: v })} />
              </View>
              <View style={s.formGroup}>
                <Text style={s.formLabel}>Mobile</Text>
                <TextInput style={s.formInput} value={editingUser?.mobile || ''} placeholder="Mobile number" placeholderTextColor="#8FA39A"
                  keyboardType="phone-pad" onChangeText={v => setEditingUser({ ...editingUser, mobile: v })} />
              </View>

              {editingUser?.role === 'employer' ? (
                <View style={s.formGroup}>
                  <Text style={s.formLabel}>Company Name</Text>
                  <TextInput style={s.formInput} value={editingUser?.company_name || ''} placeholder="Company name" placeholderTextColor="#8FA39A"
                    onChangeText={v => setEditingUser({ ...editingUser, company_name: v })} />
                </View>
              ) : (
                <>
                  <View style={s.formGroup}>
                    <Text style={s.formLabel}>Monthly Salary</Text>
                    <TextInput style={s.formInput} value={String(editingUser?.monthly_salary || '')} placeholder="Monthly salary" placeholderTextColor="#8FA39A"
                      keyboardType="numeric" onChangeText={v => setEditingUser({ ...editingUser, monthly_salary: v })} />
                  </View>
                  <View style={s.formGroup}>
                    <Text style={s.formLabel}>Designation</Text>
                    <TextInput style={s.formInput} value={editingUser?.designation || ''} placeholder="Designation" placeholderTextColor="#8FA39A"
                      onChangeText={v => setEditingUser({ ...editingUser, designation: v })} />
                  </View>
                  <View style={s.formGroup}>
                    <Text style={s.formLabel}>Department</Text>
                    <TextInput style={s.formInput} value={editingUser?.department || ''} placeholder="Department" placeholderTextColor="#8FA39A"
                      onChangeText={v => setEditingUser({ ...editingUser, department: v })} />
                  </View>
                  <View style={s.formGroup}>
                    <Text style={s.formLabel}>Branch Location</Text>
                    <TextInput style={s.formInput} value={editingUser?.branch_location || ''} placeholder="e.g. Mumbai Andheri" placeholderTextColor="#8FA39A"
                      onChangeText={v => setEditingUser({ ...editingUser, branch_location: v })} />
                  </View>
                  <View style={s.formGroup}>
                    <Text style={s.formLabel}>Supervisor</Text>
                    <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                      <TouchableOpacity style={[s.actionSmall, { backgroundColor: !editingUser?.supervisor_id ? '#046A4D' : '#E5ECE8' }]}
                        onPress={() => setEditingUser({ ...editingUser, supervisor_id: '', supervisor_name: '' })}>
                        <Text style={[s.actionSmallText, { color: !editingUser?.supervisor_id ? '#fff' : '#101C17' }]}>None</Text>
                      </TouchableOpacity>
                      {supervisorOptions.map((sup: any) => (
                        <TouchableOpacity key={sup.id} style={[s.actionSmall, { marginLeft: 8, backgroundColor: editingUser?.supervisor_id === sup.id ? '#046A4D' : '#E5ECE8' }]}
                          onPress={() => setEditingUser({ ...editingUser, supervisor_id: sup.id, supervisor_name: sup.name || sup.email })}>
                          <Text style={[s.actionSmallText, { color: editingUser?.supervisor_id === sup.id ? '#fff' : '#101C17' }]}>{sup.name || sup.email}</Text>
                        </TouchableOpacity>
                      ))}
                    </ScrollView>
                  </View>
                  <View style={s.formGroup}>
                    <Text style={s.formLabel}>Joining Date</Text>
                    <TextInput style={s.formInput} value={editingUser?.joining_date || ''} placeholder="YYYY-MM-DD" placeholderTextColor="#8FA39A"
                      onChangeText={v => setEditingUser({ ...editingUser, joining_date: v })} />
                  </View>
                  <View style={s.formGroup}>
                    <Text style={s.formLabel}>Bank Account</Text>
                    <TextInput style={s.formInput} value={editingUser?.bank_account || ''} placeholder="Bank account" placeholderTextColor="#8FA39A"
                      onChangeText={v => setEditingUser({ ...editingUser, bank_account: v })} />
                  </View>
                  <View style={s.formGroup}>
                    <Text style={s.formLabel}>Bank Name</Text>
                    <TextInput style={s.formInput} value={editingUser?.bank_name || ''} placeholder="Bank name" placeholderTextColor="#8FA39A"
                      onChangeText={v => setEditingUser({ ...editingUser, bank_name: v })} />
                  </View>
                  <View style={s.formGroup}>
                    <Text style={s.formLabel}>IFSC Code</Text>
                    <TextInput style={s.formInput} value={editingUser?.ifsc_code || ''} placeholder="IFSC code" placeholderTextColor="#8FA39A"
                      autoCapitalize="characters" onChangeText={v => setEditingUser({ ...editingUser, ifsc_code: v })} />
                  </View>
                  <View style={s.formGroup}>
                    <Text style={s.formLabel}>Address</Text>
                    <TextInput style={[s.formInput, { minHeight: 72, textAlignVertical: 'top' }]} value={editingUser?.address || ''} placeholder="Address" placeholderTextColor="#8FA39A"
                      multiline onChangeText={v => setEditingUser({ ...editingUser, address: v })} />
                  </View>
                </>
              )}

              <TouchableOpacity style={s.submitBtn} onPress={handleUpdateUser} data-testid="submit-edit-user">
                <Text style={s.submitBtnText}>Save Details</Text>
              </TouchableOpacity>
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
              <TouchableOpacity onPress={() => setShowAddEmployer(false)}><Ionicons name="close" size={24} color="#101C17" /></TouchableOpacity>
            </View>
            <ScrollView>
              {[
                { key: 'name', label: 'Full Name *', placeholder: 'Employer name' },
                { key: 'email', label: 'Email / User ID *', placeholder: 'Login email' },
                { key: 'mobile', label: 'Mobile (10 digits) *', placeholder: '9876543210' },
                { key: 'password', label: 'Password *', placeholder: 'Min 6 characters', secure: true },
                { key: 'company_name', label: 'Company Name', placeholder: 'Company' },
              ].map(f => (
                <View key={f.key} style={s.formGroup}>
                  <Text style={s.formLabel}>{f.label}</Text>
                  {f.secure ? (
                    <View style={s.passwordInputRow}>
                      <TextInput style={[s.formInput, s.passwordInput]} placeholder={f.placeholder} placeholderTextColor="#8FA39A"
                        value={(empForm as any)[f.key]} onChangeText={v => setEmpForm({ ...empForm, [f.key]: v })}
                        secureTextEntry={!showEmployerPassword} data-testid={`employer-form-${f.key}`} />
                      <TouchableOpacity style={s.eyeBtn} onPress={() => setShowEmployerPassword(!showEmployerPassword)}>
                        <Ionicons name={showEmployerPassword ? 'eye-off-outline' : 'eye-outline'} size={20} color="#566A5F" />
                      </TouchableOpacity>
                    </View>
                  ) : (
                    <TextInput style={s.formInput} placeholder={f.placeholder} placeholderTextColor="#8FA39A"
                      value={(empForm as any)[f.key]} onChangeText={v => setEmpForm({ ...empForm, [f.key]: v })}
                      data-testid={`employer-form-${f.key}`} />
                  )}
                </View>
              ))}
              <View style={s.formGroup}>
                <Text style={s.formLabel}>Company Verification Document *</Text>
                <TouchableOpacity style={s.documentUploadBtn} onPress={() => pickCompanyDocument(setEmployerDocument)} activeOpacity={0.8}>
                  <Ionicons name={employerDocument ? 'document-attach-outline' : 'cloud-upload-outline'} size={20} color={employerDocument ? '#046A4D' : '#566A5F'} />
                  <Text style={employerDocument ? s.documentUploadTextActive : s.documentUploadText}>
                    {employerDocument ? employerDocument.name : 'Upload company document'}
                  </Text>
                </TouchableOpacity>
              </View>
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
              <TouchableOpacity onPress={() => setShowAddEmployee(false)}><Ionicons name="close" size={24} color="#101C17" /></TouchableOpacity>
            </View>
            <ScrollView style={{ flex: 1 }} showsVerticalScrollIndicator={true}>
              <View style={s.formGroup}>
                <Text style={s.formLabel}>Employer *</Text>
                <TouchableOpacity style={s.formSelect} onPress={() => setShowEmployerPicker(true)}>
                  <Text style={employeeForm.employer_id ? s.formSelectText : s.formSelectPlaceholder}>
                    {employeeForm.employer_id ? employerDisplayName(employers.find(e => e.id === employeeForm.employer_id)) : 'Select Employer'}
                  </Text>
                  <Ionicons name="chevron-down" size={18} color="#8FA39A" />
                </TouchableOpacity>
              </View>
              {[
                { key: 'name', label: 'Full Name *', placeholder: 'Employee name' },
                { key: 'email', label: 'Email / User ID *', placeholder: 'Login email' },
                { key: 'mobile', label: 'Mobile (10 digits) * — employee logs in with this + OTP', placeholder: '9876543210' },
                { key: 'password', label: 'Password *', placeholder: 'Min 6 characters', secure: true },
                { key: 'monthly_salary', label: 'Monthly Salary *', placeholder: '50000', kb: 'numeric' },
                { key: 'designation', label: 'Designation', placeholder: 'e.g. Engineer' },
                { key: 'department', label: 'Department', placeholder: 'e.g. Tech' },
                { key: 'branch_location', label: 'Branch Location', placeholder: 'e.g. Mumbai Andheri' },
                { key: 'address', label: 'Address', placeholder: 'Employee address', multiline: true },
              ].map(f => (
                <View key={f.key} style={s.formGroup}>
                  <Text style={s.formLabel}>{f.label}</Text>
                  {f.secure ? (
                    <View style={s.passwordInputRow}>
                      <TextInput style={[s.formInput, s.passwordInput]} placeholder={f.placeholder} placeholderTextColor="#8FA39A"
                        value={(employeeForm as any)[f.key]} onChangeText={v => setEmployeeForm({ ...employeeForm, [f.key]: v })}
                        secureTextEntry={!showEmployeePassword} keyboardType={f.kb as any || 'default'} />
                      <TouchableOpacity style={s.eyeBtn} onPress={() => setShowEmployeePassword(!showEmployeePassword)}>
                        <Ionicons name={showEmployeePassword ? 'eye-off-outline' : 'eye-outline'} size={20} color="#566A5F" />
                      </TouchableOpacity>
                    </View>
                  ) : (
                    <TextInput style={[s.formInput, f.multiline && { minHeight: 72, textAlignVertical: 'top' }]} placeholder={f.placeholder} placeholderTextColor="#8FA39A"
                      value={(employeeForm as any)[f.key]} onChangeText={v => setEmployeeForm({ ...employeeForm, [f.key]: v })}
                      keyboardType={f.kb as any || 'default'} multiline={!!f.multiline} />
                  )}
                </View>
              ))}

              <View style={s.formGroup}>
                <Text style={s.formLabel}>Supervisor</Text>
                <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                  <TouchableOpacity style={[s.actionSmall, { backgroundColor: !employeeForm.supervisor_id ? '#046A4D' : '#E5ECE8' }]}
                    onPress={() => setEmployeeForm({ ...employeeForm, supervisor_id: '', supervisor_name: '' })}>
                    <Text style={[s.actionSmallText, { color: !employeeForm.supervisor_id ? '#fff' : '#101C17' }]}>None</Text>
                  </TouchableOpacity>
                  {supervisorOptions.map((sup: any) => (
                    <TouchableOpacity key={sup.id} style={[s.actionSmall, { marginLeft: 8, backgroundColor: employeeForm.supervisor_id === sup.id ? '#046A4D' : '#E5ECE8' }]}
                      onPress={() => setEmployeeForm({ ...employeeForm, supervisor_id: sup.id, supervisor_name: sup.name || sup.email })}>
                      <Text style={[s.actionSmallText, { color: employeeForm.supervisor_id === sup.id ? '#fff' : '#101C17' }]}>{sup.name || sup.email}</Text>
                    </TouchableOpacity>
                  ))}
                </ScrollView>
              </View>
              
              {/* Joining Date with Calendar Picker */}
              <View style={s.formGroup}>
                <Text style={s.formLabel}>Joining Date *</Text>
                <TouchableOpacity style={s.formSelect} onPress={() => setShowJoiningDatePicker(true)}>
                  <Ionicons name="calendar-outline" size={18} color="#8FA39A" />
                  <Text style={employeeForm.joining_date ? s.formSelectText : s.formSelectPlaceholder}>
                    {employeeForm.joining_date || 'Select Date'}
                  </Text>
                </TouchableOpacity>
              </View>
              
              <View style={s.formGroup}>
                <Text style={s.formLabel}>Company Verification Document *</Text>
                <TouchableOpacity style={s.documentUploadBtn} onPress={() => pickCompanyDocument(setCompanyDocument)} activeOpacity={0.8}>
                  <Ionicons name={companyDocument ? 'document-attach-outline' : 'cloud-upload-outline'} size={20} color={companyDocument ? '#046A4D' : '#566A5F'} />
                  <Text style={companyDocument ? s.documentUploadTextActive : s.documentUploadText}>
                    {companyDocument ? companyDocument.name : 'Upload company document'}
                  </Text>
                </TouchableOpacity>
              </View>

              {/* Bank Details Section */}
              <View style={{ backgroundColor: '#F1F7F4', padding: 12, borderRadius: 8, marginTop: 8 }}>
                <Text style={{ fontFamily: FONT.regular, fontSize: 18, fontWeight: 'normal', color: '#046A4D', marginBottom: 8 }}>Bank Details (Optional)</Text>
                {[
                  { key: 'bank_name', label: 'Bank Name', placeholder: 'e.g. HDFC Bank' },
                  { key: 'bank_account', label: 'Account Number', placeholder: 'Account number', kb: 'numeric' },
                  { key: 'ifsc_code', label: 'IFSC Code', placeholder: 'e.g. HDFC0001234' },
                ].map(f => (
                  <View key={f.key} style={[s.formGroup, { marginBottom: 8 }]}>
                    <Text style={[s.formLabel, { fontFamily: FONT.regular, fontSize: 12 }]}>{f.label}</Text>
                    <TextInput style={s.formInput} placeholder={f.placeholder} placeholderTextColor="#8FA39A"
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
                        <Ionicons name="close" size={24} color="#101C17" />
                      </TouchableOpacity>
                    </View>
                    
                    {/* Big Year Selector Button */}
                    <TouchableOpacity 
                      style={{ 
                        backgroundColor: '#046A4D', 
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
                      <Text style={{ fontFamily: FONT.regular, fontSize: 22, fontWeight: 'normal', color: '#fff' }}>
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
                                backgroundColor: year === calendarYear ? '#046A4D' : '#F1F7F4',
                                minWidth: 80,
                                alignItems: 'center',
                              }}
                              onPress={() => {
                                setCalendarYear(year);
                                setShowYearPicker(false);
                              }}
                            >
                              <Text style={{ fontFamily: FONT.regular, fontSize: 18, fontWeight: 'normal', color: year === calendarYear ? '#fff' : '#101C17' }}>{year}</Text>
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
                        markedDates={employeeForm.joining_date ? { [employeeForm.joining_date]: { selected: true, selectedColor: '#046A4D' } } : {}}
                        maxDate={new Date().toISOString().split('T')[0]}
                        theme={{
                          backgroundColor: '#fff',
                          calendarBackground: '#fff',
                          textSectionTitleColor: '#566A5F',
                          selectedDayBackgroundColor: '#046A4D',
                          selectedDayTextColor: '#fff',
                          todayTextColor: '#046A4D',
                          dayTextColor: '#101C17',
                          arrowColor: '#101C17',
                          monthTextColor: '#101C17',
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
  container: { flex: 1, height: Platform.OS === 'web' ? '100vh' : undefined, backgroundColor: '#F7F9F8', overflow: 'hidden' },
  layout: { flex: 1, minHeight: 0, flexDirection: 'row' },

  // ── Sidebar ──
  headerLogoutBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 14, paddingVertical: 10, borderRadius: 12, borderWidth: 1, borderColor: '#F5C9CE', backgroundColor: '#fff5f5' },
  headerLogoutText: { fontFamily: FONT.semibold, color: '#C62B3A', fontSize: 14, fontWeight: 'normal' },
  sidebar: { width: 220, height: Platform.OS === 'web' ? '100vh' : undefined, paddingTop: 24, paddingBottom: 24, flexDirection: 'column', backgroundColor: '#003D2B' },
  sidebarBrand: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 24, marginBottom: 26 },
  brandIcon: { width: 42, height: 42, borderRadius: 12, backgroundColor: '#fff', justifyContent: 'center', alignItems: 'center' },
  brandText: { fontFamily: FONT.regular, fontSize: 20, fontWeight: 'normal', color: '#fff', letterSpacing: 0.5 },
  brandSub: { fontFamily: FONT.regular, fontSize: 12, color: '#BFE6D5', marginTop: 2 },
  sideFilterBtn: { flexDirection: 'row', alignItems: 'center', marginHorizontal: 16, marginBottom: 18, backgroundColor: 'rgba(255,255,255,0.12)', borderRadius: 12, paddingHorizontal: 12, paddingVertical: 11, gap: 8 },
  sideFilterBtnActive: { backgroundColor: 'rgba(255,255,255,0.2)' },
  sideFilterText: { fontFamily: FONT.regular, flex: 1, fontSize: 12, fontWeight: 'normal', color: '#E4F4EE' },
  navItem: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 16, paddingVertical: 14, marginHorizontal: 16, borderRadius: 12, marginBottom: 8 },
  navItemActive: { backgroundColor: 'rgba(0,214,143,0.18)', borderWidth: 1, borderColor: 'rgba(0,214,143,0.35)' },
  navLabel: { fontFamily: FONT.regular, fontSize: 15, fontWeight: 'normal', color: '#E4F4EE' },
  navLabelActive: { color: '#fff', fontWeight: '400' },
  sideLogout: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16, paddingVertical: 14, marginHorizontal: 16, borderRadius: 8, marginTop: 12, backgroundColor: 'rgba(255,255,255,0.06)', borderWidth: 1, borderColor: 'rgba(245,201,206,0.35)' },
  sideLogoutText: { fontFamily: FONT.regular, fontSize: 15, fontWeight: 'normal', color: '#F5C9CE' },

  // ── Main ──
  main: { flex: 1, minHeight: 0, flexDirection: 'column' },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 28, paddingVertical: 22, backgroundColor: '#fff', borderBottomWidth: 1, borderBottomColor: '#E8F5EF' },
  headerTitle: { fontFamily: FONT.regular, fontSize: 22, fontWeight: 'normal', color: '#101C17' },
  headerSub: { fontFamily: FONT.regular, fontSize: 15, color: '#566A5F', marginTop: 6 },
  headerActions: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  headerGhostBtn: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: '#fff', borderWidth: 1, borderColor: '#BFE6D5', borderRadius: 10, paddingHorizontal: 16, paddingVertical: 12 },
  headerAvatar: { width: 42, height: 42, borderRadius: 21, backgroundColor: '#eef2f7', alignItems: 'center', justifyContent: 'center' },
  headerAvatarText: { fontFamily: FONT.regular, color: '#566A5F', fontWeight: 'normal', fontSize: 15 },
  content: { flex: 1, minHeight: 0 },
  contentInner: { padding: 22, paddingBottom: 72 },

  center: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  loadingText: { fontFamily: FONT.regular, fontSize: 14, color: '#566A5F', marginTop: 12 },
  infoText: { fontFamily: FONT.regular, fontSize: 13, color: '#8FA39A', marginBottom: 16, fontStyle: 'italic' },
  statsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 16, marginBottom: 16 },
  statCard: { flex: 1, minWidth: 150, minHeight: 108, borderRadius: 8, padding: 18, alignItems: 'flex-start', backgroundColor: '#fff', borderWidth: 1, borderColor: '#E8F5EF' },
  statIcon: { width: 54, height: 54, borderRadius: 12, alignItems: 'center', justifyContent: 'center', marginBottom: 10 },
  statNum: { fontFamily: FONT.regular, fontSize: 25, fontWeight: 'normal', color: '#101C17', marginTop: 3 },
  statLabel: { fontFamily: FONT.regular, fontSize: 14, color: '#566A5F', marginTop: 0, fontWeight: 'normal' },
  sectionTitle: { fontFamily: FONT.regular, fontSize: 18, fontWeight: 'normal', color: '#101C17', marginBottom: 12 },
  sectionHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 },
  workflowHero: { backgroundColor: '#fff', borderRadius: 8, borderWidth: 1, borderColor: '#E8F5EF', padding: 18, marginBottom: 14, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-start', justifyContent: 'space-between', gap: 16 },
  workflowLabel: { fontFamily: FONT.regular, color: '#046A4D', fontSize: 13, fontWeight: 'normal', textTransform: 'uppercase', marginBottom: 6 },
  workflowTitle: { fontFamily: FONT.regular, color: '#101C17', fontSize: 22, fontWeight: 'normal', maxWidth: 560 },
  workflowSteps: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, justifyContent: 'flex-end', flex: 1 },
  workflowStep: { fontFamily: FONT.regular, color: '#003D2B', backgroundColor: '#F1F7F4', borderWidth: 1, borderColor: '#BFE6D5', borderRadius: 999, paddingHorizontal: 10, paddingVertical: 6, fontSize: 11, fontWeight: 'normal' },
  metricStrip: { flexDirection: 'row', flexWrap: 'wrap', gap: 12, marginBottom: 16 },
  metricItem: { flex: 1, minWidth: 140, backgroundColor: '#fff', borderRadius: 8, borderWidth: 1, borderColor: '#E8F5EF', padding: 14 },
  metricValue: { fontFamily: FONT.regular, color: '#101C17', fontSize: 21, fontWeight: 'normal' },
  metricLabel: { fontFamily: FONT.regular, color: '#566A5F', fontSize: 13, fontWeight: 'normal', marginTop: 4 },
  dashboardGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 16 },
  panel: { flexGrow: 1, flexBasis: '34%', minWidth: 280, backgroundColor: '#fff', borderRadius: 8, padding: 18, borderWidth: 1, borderColor: '#E8F5EF', marginBottom: 0 },
  panelWide: { flexBasis: '58%' },
  panelHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 },
  monthPill: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 8, borderWidth: 1, borderColor: '#E8F5EF', backgroundColor: '#fff' },
  monthPillText: { fontFamily: FONT.regular, fontSize: 14, color: '#3E5247', fontWeight: 'normal' },
  chartBox: { height: 190, flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', borderBottomWidth: 1, borderBottomColor: '#E8F5EF', paddingHorizontal: 8, paddingTop: 16 },
  chartColumn: { flex: 1, alignItems: 'center', justifyContent: 'flex-end' },
  chartBar: { width: '72%', maxWidth: 34, borderTopLeftRadius: 8, borderTopRightRadius: 8, backgroundColor: '#BFE6D5' },
  chartDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: '#046A4D', marginTop: -4, borderWidth: 2, borderColor: '#fff' },
  compactRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 11, borderBottomWidth: 1, borderBottomColor: '#F1F7F4' },
  viewAllText: { fontFamily: FONT.regular, fontSize: 12, color: '#046A4D', fontWeight: 'normal' },
  activePill: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: 7, backgroundColor: '#E4F4EE' },
  activePillText: { fontFamily: FONT.regular, fontSize: 13, color: '#0A7F55', fontWeight: 'normal', textTransform: 'capitalize' },
  limitRow: { padding: 12, borderRadius: 8, backgroundColor: '#F7F9F8', borderWidth: 1, borderColor: '#E8F5EF', marginTop: 10 },
  transactionIcon: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
  reportCard: { backgroundColor: '#fff', borderRadius: 12, padding: 14, marginTop: 12, marginBottom: 8, borderWidth: 1, borderColor: '#E4F4EE' },
  reportTitle: { fontFamily: FONT.regular, fontSize: 20, fontWeight: 'normal', color: '#101C17', marginBottom: 10 },
  reportTableScroll: { marginBottom: 14 },
  reportTable: { backgroundColor: '#fff', borderRadius: 8, borderWidth: 1, borderColor: '#E8F5EF', overflow: 'hidden' },
  reportTableHeader: { backgroundColor: '#F1F7F4', borderBottomColor: '#BFE6D5' },
  reportTableRow: { flexDirection: 'row', alignItems: 'stretch', minHeight: 58, borderBottomWidth: 1, borderBottomColor: '#F1F7F4' },
  reportTableHeaderText: { fontFamily: FONT.regular, paddingHorizontal: 10, paddingVertical: 12, fontSize: 15, fontWeight: 'normal', color: '#3E5247', textTransform: 'uppercase' },
  reportTableCell: { minHeight: 58, justifyContent: 'center', paddingHorizontal: 10, paddingVertical: 8 },
  reportTableText: { fontFamily: FONT.regular, fontSize: 15, fontWeight: 'normal', color: '#101C17' },
  reportTableMuted: { fontFamily: FONT.regular, fontSize: 14, fontWeight: 'normal', color: '#566A5F', marginTop: 3 },
  reportStatusPill: { alignSelf: 'flex-start', paddingHorizontal: 8, paddingVertical: 4, borderRadius: 9 },
  reportStatusText: { fontFamily: FONT.regular, fontSize: 14, fontWeight: 'normal' },
  reportActionWrap: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 5 },
  reportTableButton: { flexDirection: 'row', alignItems: 'center', gap: 3, borderRadius: 7, paddingHorizontal: 7, paddingVertical: 5 },
  reportTableButtonText: { fontFamily: FONT.regular, fontSize: 14, fontWeight: 'normal', color: '#fff' },
  reportEmptyText: { fontFamily: FONT.regular, padding: 18, fontSize: 14, color: '#566A5F', fontWeight: 'normal' },
  summaryGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 12 },
  summaryCard: { flex: 1, minWidth: 90, borderRadius: 8, padding: 10, alignItems: 'center' },
  summaryValue: { fontFamily: FONT.regular, fontSize: 19, fontWeight: 'normal', color: '#101C17' },
  summaryLabel: { fontFamily: FONT.regular, fontSize: 12, color: '#566A5F', marginTop: 3, textAlign: 'center' },
  card: { backgroundColor: '#fff', borderRadius: 14, padding: 16, marginBottom: 10, borderWidth: 1, borderColor: '#E8F5EF' },
  cardSelected: { borderColor: '#046A4D', borderWidth: 2 },
  cardRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  selectBox: { width: 24, height: 24, borderRadius: 6, borderWidth: 1, borderColor: '#7FD6B2', alignItems: 'center', justifyContent: 'center', backgroundColor: '#fff' },
  selectBoxActive: { backgroundColor: '#046A4D', borderColor: '#046A4D' },
  selectBoxSpacer: { width: 24, height: 24 },
  cardTitle: { fontFamily: FONT.regular, fontSize: 18, fontWeight: 'normal', color: '#101C17' },
  cardSub: { fontFamily: FONT.regular, fontSize: 14, color: '#566A5F', marginTop: 2 },
  cardMeta: { fontFamily: FONT.regular, fontSize: 11, color: '#8FA39A', marginTop: 2 },
  cardAmount: { fontFamily: FONT.regular, fontSize: 18, fontWeight: 'normal', color: '#101C17', marginTop: 2 },
  cardDate: { fontFamily: FONT.regular, fontSize: 11, color: '#8FA39A', marginTop: 2 },
  avatar: { width: 40, height: 40, borderRadius: 20, backgroundColor: '#046A4D', justifyContent: 'center', alignItems: 'center' },
  avatarText: { fontFamily: FONT.regular, fontSize: 18, fontWeight: 'normal', color: '#fff' },
  voucherIcon: { width: 40, height: 40, borderRadius: 10, justifyContent: 'center', alignItems: 'center' },
  statMini: { alignItems: 'center', paddingHorizontal: 8 },
  statMiniNum: { fontFamily: FONT.regular, fontSize: 18, fontWeight: 'normal', color: '#101C17' },
  statMiniLabel: { fontFamily: FONT.regular, fontSize: 10, color: '#8FA39A' },
  badge: { paddingHorizontal: 8, paddingVertical: 4, borderRadius: 10 },
  badgeText: { fontFamily: FONT.regular, fontSize: 12, fontWeight: 'normal' },
  actionRow: { flexDirection: 'row', gap: 8, marginTop: 10, paddingTop: 10, borderTopWidth: 1, borderTopColor: '#F1F7F4' },
  actionSmall: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, paddingVertical: 6, borderRadius: 8, gap: 4 },
  actionSmallText: { fontFamily: FONT.regular, fontSize: 13, fontWeight: 'normal', color: '#fff' },
  bulkActionBar: { backgroundColor: '#F7F9F8', borderRadius: 10, borderWidth: 1, borderColor: '#E4F4EE', padding: 12, marginBottom: 10 },
  bulkActionText: { fontFamily: FONT.regular, fontSize: 14, fontWeight: 'normal', color: '#101C17' },
  addBtn: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#046A4D', paddingHorizontal: 18, paddingVertical: 12, borderRadius: 10, gap: 8 },
  addBtnText: { fontFamily: FONT.regular, fontSize: 15, fontWeight: 'normal', color: '#fff' },
  headerGhostText: { fontFamily: FONT.regular, fontSize: 13, fontWeight: 'normal', color: '#046A4D' },
  secondaryBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', alignSelf: 'flex-start', backgroundColor: '#F1F7F4', paddingHorizontal: 12, paddingVertical: 8, borderRadius: 8, gap: 6 },
  secondaryBtnText: { fontFamily: FONT.regular, fontSize: 12, fontWeight: 'normal', color: '#046A4D' },
  deleteBtn: { padding: 8 },
  searchBox: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#fff', borderRadius: 10, borderWidth: 1, borderColor: '#E4F4EE', paddingHorizontal: 12, marginBottom: 12, gap: 8 },
  searchInput: { fontFamily: FONT.regular, flex: 1, paddingVertical: 10, fontSize: 14, color: '#101C17' },
  empty: { alignItems: 'center', justifyContent: 'center', backgroundColor: '#fff', borderRadius: 8, borderWidth: 1, borderColor: '#E8F5EF', paddingVertical: 42, paddingHorizontal: 16 },
  emptyText: { fontFamily: FONT.regular, fontSize: 13, color: '#8FA39A', marginTop: 8 },
  directoryFilters: { backgroundColor: '#fff', borderRadius: 8, borderWidth: 1, borderColor: '#E8F5EF', padding: 12, marginBottom: 12 },
  directorySearchBox: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: '#F7F9F8', borderRadius: 8, borderWidth: 1, borderColor: '#E4F4EE', paddingHorizontal: 12, marginBottom: 10 },
  directorySearchInput: { fontFamily: FONT.regular, flex: 1, minHeight: 42, fontSize: 13, color: '#101C17' },
  filterChipRow: { gap: 8, paddingRight: 8 },
  filterChip: { height: 34, justifyContent: 'center', borderRadius: 8, borderWidth: 1, borderColor: '#E4F4EE', backgroundColor: '#fff', paddingHorizontal: 12 },
  filterChipActive: { backgroundColor: '#046A4D', borderColor: '#046A4D' },
  filterChipText: { fontFamily: FONT.regular, fontSize: 12, fontWeight: 'normal', color: '#3E5247', textTransform: 'capitalize' },
  filterChipTextActive: { color: '#fff' },
  directoryTableScroll: { marginBottom: 12 },
  directoryTable: { minWidth: 1180, backgroundColor: '#fff', borderRadius: 8, borderWidth: 1, borderColor: '#E8F5EF', overflow: 'hidden' },
  directoryTableHeader: { backgroundColor: '#F1F7F4', borderBottomColor: '#BFE6D5' },
  directoryTableRow: { flexDirection: 'row', alignItems: 'center', minHeight: 58, borderBottomWidth: 1, borderBottomColor: '#F1F7F4' },
  directoryBlockedRow: { backgroundColor: '#FAF1DF' },
  directoryHeaderCell: { fontFamily: FONT.regular, paddingHorizontal: 12, fontSize: 13, fontWeight: 'normal', color: '#3E5247', textTransform: 'uppercase' },
  directoryCell: { minHeight: 58, justifyContent: 'center', paddingHorizontal: 12 },
  directoryPrimary: { fontFamily: FONT.regular, fontSize: 15, fontWeight: 'normal', color: '#101C17' },
  directoryText: { fontFamily: FONT.regular, fontSize: 14, fontWeight: 'normal', color: '#101C17' },
  directoryMuted: { fontFamily: FONT.regular, fontSize: 13, color: '#566A5F', marginTop: 3 },
  directoryStatus: { fontFamily: FONT.regular, alignSelf: 'flex-start', overflow: 'hidden', borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4, fontSize: 11, fontWeight: 'normal' },
  directoryStatusActive: { backgroundColor: '#E4F4EE', color: '#0A6B4A' },
  directoryStatusBlocked: { backgroundColor: '#FBE9EB', color: '#C62B3A' },
  directoryActions: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12 },
  iconAction: { width: 34, height: 34, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  profileHeader: { alignItems: 'center', paddingVertical: 12 },
  profileName: { fontFamily: FONT.regular, fontSize: 22, fontWeight: 'normal', color: '#101C17', marginTop: 10 },
  profileSub: { fontFamily: FONT.regular, fontSize: 13, color: '#566A5F', marginTop: 4 },
  profileDashboardGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginBottom: 14 },
  profileMetricCard: { flexGrow: 1, flexBasis: '46%', minWidth: 136, backgroundColor: '#F7F9F8', borderRadius: 8, borderWidth: 1, borderColor: '#E4F4EE', padding: 12 },
  profileMetricValue: { fontFamily: FONT.regular, color: '#101C17', fontSize: 17, fontWeight: 'normal' },
  profileMetricLabel: { fontFamily: FONT.regular, color: '#566A5F', fontSize: 13, fontWeight: 'normal', marginTop: 4 },
  detailRow: { flexDirection: 'row', justifyContent: 'space-between', gap: 16, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: '#F1F7F4' },
  detailLabel: { fontFamily: FONT.regular, flex: 1, fontSize: 14, color: '#566A5F', fontWeight: 'normal' },
  detailValue: { fontFamily: FONT.regular, flex: 1.5, fontSize: 13, color: '#101C17', fontWeight: 'normal', textAlign: 'right' },
  // Modals
  modalOverlay: { flex: 1, backgroundColor: 'rgba(16,32,31,0.52)', justifyContent: 'flex-end' },
  modalContent: { backgroundColor: '#fff', borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 24, maxHeight: '85%', flex: 1 },
  modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 },
  modalTitle: { fontFamily: FONT.regular, fontSize: 22, fontWeight: 'normal', color: '#101C17' },
  formGroup: { marginBottom: 14 },
  formRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 14, marginBottom: 14 },
  formGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  formGroupHalf: { width: '48%' },
  formLabel: { fontFamily: FONT.regular, fontSize: 15, fontWeight: 'normal', color: '#101C17', marginBottom: 6 },
  formInput: { fontFamily: FONT.regular, backgroundColor: '#F7F9F8', borderRadius: 10, borderWidth: 1, borderColor: '#E4F4EE', paddingHorizontal: 14, paddingVertical: 12, fontSize: 14, color: '#101C17' },
  passwordInputRow: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#F7F9F8', borderRadius: 10, borderWidth: 1, borderColor: '#E4F4EE' },
  passwordInput: { flex: 1, borderWidth: 0, backgroundColor: 'transparent' },
  eyeBtn: { width: 44, alignItems: 'center', justifyContent: 'center', alignSelf: 'stretch' },
  documentUploadBtn: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: '#F7F9F8', borderRadius: 10, borderWidth: 1, borderStyle: 'dashed', borderColor: '#BFE6D5', paddingHorizontal: 14, paddingVertical: 14 },
  documentUploadText: { fontFamily: FONT.regular, flex: 1, fontSize: 13, fontWeight: 'normal', color: '#566A5F' },
  documentUploadTextActive: { fontFamily: FONT.regular, flex: 1, fontSize: 13, fontWeight: 'normal', color: '#0A6B4A' },
  tableRow: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: '#F7F9F8', borderRadius: 12, borderWidth: 1, borderColor: '#E5ECE8', padding: 12, marginBottom: 8 },
  tablePrimary: { fontFamily: FONT.regular, color: '#101C17', fontSize: 13, fontWeight: 'normal' },
  tableMuted: { fontFamily: FONT.regular, color: '#566A5F', fontSize: 11, fontWeight: 'normal', marginTop: 3 },
  tableAmount: { fontFamily: FONT.regular, color: '#046A4D', fontSize: 12, fontWeight: 'normal', textTransform: 'capitalize' },
  formSelect: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', backgroundColor: '#F7F9F8', borderRadius: 10, borderWidth: 1, borderColor: '#E4F4EE', paddingHorizontal: 14, paddingVertical: 14 },
  formSelectText: { fontFamily: FONT.regular, fontSize: 14, color: '#101C17' },
  formSelectPlaceholder: { fontFamily: FONT.regular, fontSize: 14, color: '#8FA39A' },
  submitBtn: { backgroundColor: '#046A4D', paddingVertical: 14, borderRadius: 12, alignItems: 'center', marginTop: 8, marginBottom: 16 },
  submitBtnText: { fontFamily: FONT.regular, fontSize: 17, fontWeight: 'normal', color: '#fff' },
  pickerItem: { flexDirection: 'row', alignItems: 'center', paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: '#F1F7F4', gap: 12 },
  pickerItemActive: { backgroundColor: '#F1F7F4' },
  pickerTitle: { fontFamily: FONT.regular, fontSize: 18, fontWeight: 'normal', color: '#101C17' },
  pickerSub: { fontFamily: FONT.regular, fontSize: 14, color: '#566A5F' },
  pickerText: { fontFamily: FONT.regular, fontSize: 14, color: '#566A5F' },
  // Settings styles
  settingsCard: { backgroundColor: '#fff', borderRadius: 16, padding: 20, borderWidth: 1, borderColor: '#E4F4EE' },
  settingsSubtitle: { fontFamily: FONT.regular, fontSize: 18, fontWeight: 'normal', color: '#101C17', marginBottom: 4 },
  settingsDesc: { fontFamily: FONT.regular, fontSize: 13, color: '#566A5F', marginBottom: 20 },
  facilityRow: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 12, borderTopWidth: 1, borderTopColor: '#F1F7F4' },
  facilityTitle: { fontFamily: FONT.regular, fontSize: 18, fontWeight: 'normal', color: '#101C17', marginBottom: 3 },
  facilityDesc: { fontFamily: FONT.regular, fontSize: 14, color: '#566A5F', lineHeight: 17 },
  logoBrandingRow: { flexDirection: 'row', alignItems: 'center', gap: 16, paddingTop: 4 },
  logoPreviewBox: { width: 88, height: 88, borderRadius: 16, backgroundColor: '#F7F9F8', borderWidth: 1, borderColor: '#E4F4EE', alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  logoPreviewImage: { width: '86%', height: '86%' },
  logoActionRow: { flexDirection: 'row', gap: 10, marginTop: 12, flexWrap: 'wrap' },
  logoRemoveBtn: { flexDirection: 'row', alignItems: 'center', gap: 7, backgroundColor: '#FBE9EB', borderWidth: 1, borderColor: '#F5C9CE', borderRadius: 10, paddingHorizontal: 14, paddingVertical: 11 },
  logoRemoveText: { fontFamily: FONT.regular, fontSize: 13, fontWeight: 'normal', color: '#C62B3A' },
  formHint: { fontFamily: FONT.regular, fontSize: 11, color: '#8FA39A', marginTop: 4 },
  saveBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', backgroundColor: '#046A4D', paddingVertical: 14, borderRadius: 12, marginTop: 12, gap: 8 },
  saveBtnText: { fontFamily: FONT.regular, fontSize: 17, fontWeight: 'normal', color: '#fff' },
  // Fee Slab styles
  slabRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: '#F7F9F8', padding: 12, borderRadius: 8, marginBottom: 8 },
  slabInfo: { flex: 1 },
  slabRange: { fontFamily: FONT.regular, fontSize: 18, fontWeight: 'normal', color: '#101C17' },
  slabFee: { fontFamily: FONT.regular, fontSize: 13, color: '#046A4D', marginTop: 2 },
  slabDeleteBtn: { padding: 8 },
  addSlabSection: { marginTop: 16, paddingTop: 16, borderTopWidth: 1, borderTopColor: '#E4F4EE' },
  addSlabTitle: { fontFamily: FONT.regular, fontSize: 18, fontWeight: 'normal', color: '#101C17', marginBottom: 10 },
  addSlabRow: { flexDirection: 'row', gap: 8, marginBottom: 12 },
  addSlabBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', backgroundColor: '#F1F7F4', paddingVertical: 10, borderRadius: 8, borderWidth: 1, borderColor: '#046A4D', gap: 6 },
  addSlabBtnText: { fontFamily: FONT.regular, fontSize: 18, fontWeight: 'normal', color: '#046A4D' },
  // PDF Button
  pdfBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', backgroundColor: '#046A4D', paddingVertical: 14, borderRadius: 12, marginTop: 16, gap: 8 },
  pdfBtnText: { fontFamily: FONT.regular, fontSize: 18, fontWeight: 'normal', color: '#fff' },
  cardActions: { flexDirection: 'row', justifyContent: 'flex-end', paddingTop: 10, borderTopWidth: 1, borderTopColor: '#F1F7F4', marginTop: 10 },
});

// Mobile layout (screen narrower than 820px)
const m = StyleSheet.create({
  topWrap: { backgroundColor: '#003D2B', paddingTop: 10, paddingBottom: 8 },
  topRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12 },
  brandIcon: { width: 32, height: 32, borderRadius: 9, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' },
  brandText: { fontFamily: FONT.regular, fontSize: 17, color: '#fff' },
  filterBtn: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: 'rgba(255,255,255,0.14)', borderRadius: 10, paddingHorizontal: 10, paddingVertical: 8 },
  filterText: { fontFamily: FONT.regular, flex: 1, color: '#E4F4EE', fontSize: 12 },
  iconBtn: { width: 38, height: 38, borderRadius: 10, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.1)' },
  tabRow: { paddingHorizontal: 12, paddingTop: 10, gap: 8 },
  tab: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.12)' },
  tabActive: { backgroundColor: '#fff' },
  tabText: { fontFamily: FONT.regular, color: '#E4F4EE', fontSize: 13 },
  tabTextActive: { color: '#003D2B', fontWeight: '700' },
  header: { paddingHorizontal: 12, paddingVertical: 10, gap: 10 },
  smallBtn: { paddingHorizontal: 10, paddingVertical: 9 },
});