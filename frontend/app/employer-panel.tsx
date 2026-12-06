import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  View, Text, StyleSheet, ScrollView, TouchableOpacity, SafeAreaView, Image,
  ActivityIndicator, RefreshControl, Modal, TextInput, Platform, Alert, FlatList, useWindowDimensions,
} from 'react-native';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { router } from 'expo-router';
import axios from 'axios';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import * as FileSystem from 'expo-file-system/legacy';
import * as DocumentPicker from 'expo-document-picker';
import { Calendar } from 'react-native-calendars';

import { BACKEND_URL } from "../constants";
import { useAppTheme } from '../theme';
import { configureAuthHeader } from '../lib/auth';
import { downloadGeneratedDocument, emailGeneratedDocument, firstGeneratedDocument, openGeneratedDocument } from '../lib/documents';
import { useLiveDataRefresh } from '../lib/liveRefresh';
import { perfLog, perfNow } from '../lib/performance';
import { useAuth } from '../lib/session';
import RepaymentScheduleModal from '../components/RepaymentScheduleModal';
import KycReviewPanel from '../components/KycReviewPanel';
import EmployerNotify from '../components/EmployerNotify';
import { FONT } from '../lib/fonts';
const showAlert = (title: string, message: string) => {
  if (Platform.OS === 'web') { window.alert(`${title}\n${message}`); }
  else { Alert.alert(title, message); }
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

const formatFailureReason = (reason: any) => {
  if (!reason) return 'Unknown error';
  if (typeof reason === 'string') return reason;
  return reason.message || JSON.stringify(reason);
};

const getEmployerIdFromUser = (user: any) => user?.id || user?.employer_id || user?.user_id || '';

const calculateEmployeeScore = (employee: any) => {
  const cibil = Number(employee?.cibil_score || 650);
  const salary = Number(employee?.monthly_salary || 0);
  const joined = employee?.joining_date ? new Date(employee.joining_date) : new Date(Date.now() - 365 * 24 * 60 * 60 * 1000);
  const tenureYears = Math.max(0, (Date.now() - joined.getTime()) / (365 * 24 * 60 * 60 * 1000));
  const cibilPoints = cibil >= 750 ? 50 : cibil >= 700 ? 40 : cibil >= 650 ? 30 : cibil >= 600 ? 20 : 10;
  const vintagePoints = tenureYears >= 3 ? 25 : tenureYears >= 1 ? 18 : tenureYears >= 0.5 ? 10 : 5;
  const salaryPoints = salary >= 100000 ? 25 : salary >= 75000 ? 20 : salary >= 50000 ? 15 : salary >= 25000 ? 10 : 5;
  const score = Number(employee?.employee_score || cibilPoints + vintagePoints + salaryPoints);
  const label = employee?.score_label || (score >= 80 ? 'Excellent' : score >= 65 ? 'Good' : score >= 50 ? 'Average' : 'Risk');
  return { score, label };
};

type Tab = 'dashboard' | 'employees' | 'kyc' | 'expenses' | 'salary' | 'vouchers' | 'withdrawals' | 'group-health' | 'reports' | 'settings';
type TabLoadState = { loaded: boolean; loading: boolean; lastFetched: number; error: string };
type TabLoadStateMap = Record<Tab, TabLoadState>;
type EmployerOverview = {
  summary?: {
    employee_count?: number;
    blocked_employee_count?: number;
    pending_expenses?: number;
    pending_salary?: number;
    total_disbursed?: number;
    voucher_count?: number;
  };
  recent_employees?: any[];
  recent_salary_requests?: any[];
};

const createTabLoadState = (): TabLoadState => ({ loaded: false, loading: false, lastFetched: 0, error: '' });
const createTabLoadStateMap = (): TabLoadStateMap => ({
  dashboard: createTabLoadState(),
  employees: createTabLoadState(),
  kyc: createTabLoadState(),
  expenses: createTabLoadState(),
  salary: createTabLoadState(),
  vouchers: createTabLoadState(),
  withdrawals: createTabLoadState(),
  'group-health': createTabLoadState(),
  reports: createTabLoadState(),
  settings: createTabLoadState(),
});

const TAB_STALE_TIME_MS: Record<Tab, number> = {
  dashboard: 60_000,
  employees: 120_000,
  kyc: Number.POSITIVE_INFINITY,
  expenses: 60_000,
  salary: 60_000,
  vouchers: 120_000,
  withdrawals: 60_000,
  'group-health': 300_000,
  reports: 300_000,
  settings: Number.POSITIVE_INFINITY,
};

export default function EmployerPanel() {
  // Phones / small windows: the sidebar becomes a top bar with scrollable tabs.
  const { width: screenWidth } = useWindowDimensions();
  const isMobile = screenWidth < 820;
  const { colors } = useAppTheme();
  const { user: sessionUser, token, signOut, updateUser } = useAuth();
  const mountedAtRef = useRef(perfNow());
  const firstUsableLoggedRef = useRef(false);
  const mountedRef = useRef(true);
  const tabRequestsInFlightRef = useRef<Partial<Record<Tab, Promise<void>>>>({});
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [tabLoadState, setTabLoadState] = useState<TabLoadStateMap>(() => createTabLoadStateMap());
  const [activeTab, setActiveTab] = useState<Tab>('dashboard');
  const [user, setUser] = useState<any>(null);
  const [overview, setOverview] = useState<EmployerOverview | null>(null);

  // Data states
  const [employees, setEmployees] = useState<any[]>([]);
  const [departments, setDepartments] = useState<any[]>([]);
  const [departmentTeams, setDepartmentTeams] = useState<any[]>([]);
  const [expenses, setExpenses] = useState<any[]>([]);
  const [salaryRequests, setSalaryRequests] = useState<any[]>([]);
  const [vouchers, setVouchers] = useState<any[]>([]);
  const [withdrawals, setWithdrawals] = useState<any[]>([]);
  const [salaryReport, setSalaryReport] = useState<any>(null);
  const [voucherReport, setVoucherReport] = useState<any>(null);
  const [repaymentReport, setRepaymentReport] = useState<any>(null);
  const [groupHealth, setGroupHealth] = useState<any>(null);
  
  // Report filters
  const [selectedMonth, setSelectedMonth] = useState<string>('all');
  const [selectedEmployeeFilter, setSelectedEmployeeFilter] = useState<string>('all');
  const [showMonthPicker, setShowMonthPicker] = useState(false);
  const [showEmployeeFilterPicker, setShowEmployeeFilterPicker] = useState(false);

  // Date Picker states
  const [showJoiningDatePicker, setShowJoiningDatePicker] = useState(false);
  const [showVoucherExpiryPicker, setShowVoucherExpiryPicker] = useState(false);
  const [joiningCalYear, setJoiningCalYear] = useState(new Date().getFullYear());
  const [joiningCalMonth, setJoiningCalMonth] = useState(new Date().getMonth() + 1);
  const [showJoiningYearPicker, setShowJoiningYearPicker] = useState(false);
  const [expiryCalYear, setExpiryCalYear] = useState(new Date().getFullYear());
  const [expiryCalMonth, setExpiryCalMonth] = useState(new Date().getMonth() + 1);
  const [showExpiryYearPicker, setShowExpiryYearPicker] = useState(false);

  // Modals
  const [showAddEmployee, setShowAddEmployee] = useState(false);
  const [showEditEmployee, setShowEditEmployee] = useState(false);
  const [editingEmployee, setEditingEmployee] = useState<any>(null);
  const [showCreateVoucher, setShowCreateVoucher] = useState(false);
  const [showEmployeeDetail, setShowEmployeeDetail] = useState(false);
  const [selectedEmployee, setSelectedEmployee] = useState<any>(null);
  const [showEmployeePassword, setShowEmployeePassword] = useState(false);
  const [companyDocument, setCompanyDocument] = useState<any>(null);
  const [showDepartmentModal, setShowDepartmentModal] = useState(false);
  const [showTeamModal, setShowTeamModal] = useState(false);
  const [editingDepartment, setEditingDepartment] = useState<any>(null);
  const [editingTeam, setEditingTeam] = useState<any>(null);
  const [selectedScheduleRequest, setSelectedScheduleRequest] = useState<any>(null);

  // Add Employee Form
  const emptyEmployeeForm = { name: '', email: '', mobile: '', employee_id: '', password: '', monthly_salary: '', designation: '', department: '', department_id: '', team_id: '', joining_date: '', bank_account: '', bank_name: '', ifsc_code: '', address: '', branch_location: '', supervisor_id: '', supervisor_name: '', cibil_score: '650' };
  const [empForm, setEmpForm] = useState(emptyEmployeeForm);
  const [departmentForm, setDepartmentForm] = useState({ name: '', head_employee_id: '' });
  const [teamForm, setTeamForm] = useState({ department_id: '', name: '', leader_employee_id: '' });

  // Create Voucher Form
  const [voucherForm, setVoucherForm] = useState({ employee_id: '', name: '', category: 'food', total: '', expiry: '', upi_id: '' });
  const [employeeSearchQuery, setEmployeeSearchQuery] = useState('');
  const [employeeDeptFilter, setEmployeeDeptFilter] = useState('');
  const [directorySearchQuery, setDirectorySearchQuery] = useState('');
  const [directoryDeptFilter, setDirectoryDeptFilter] = useState('');
  const [directoryStatusFilter, setDirectoryStatusFilter] = useState<'all' | 'active' | 'blocked'>('all');
  const [orgSearchQuery, setOrgSearchQuery] = useState('');
  const [orgFilter, setOrgFilter] = useState<'all' | 'withTeams' | 'withoutTeams'>('all');
  const [orgSortBy, setOrgSortBy] = useState<'name' | 'employees' | 'teams'>('name');
  const [departmentHeadQuery, setDepartmentHeadQuery] = useState('');
  const [departmentHeadSort, setDepartmentHeadSort] = useState<'name' | 'department' | 'designation'>('name');
  const [teamDepartmentQuery, setTeamDepartmentQuery] = useState('');
  const [teamDepartmentSort, setTeamDepartmentSort] = useState<'name' | 'employees' | 'teams'>('name');
  const [teamLeaderQuery, setTeamLeaderQuery] = useState('');
  const [teamLeaderSort, setTeamLeaderSort] = useState<'name' | 'department' | 'designation'>('name');

  // Employer settings
  const [platformSettings, setPlatformSettings] = useState<any>({
    fee_slabs: [],
    platform_fee_type: 'amount',
    platform_fee_percentage: 2,
    annual_roi_percentage: 18,
    processing_fee_type: 'amount',
    processing_fee_amount: 499,
    processing_fee_percentage: 1,
    max_salary_percentage: 50,
    max_withdrawals_per_month: 2,
    min_early_salary_amount: 1000,
    max_early_salary_amount: 100000,
    salary_date: 1,
    reimbursement_enabled: true,
    early_salary_enabled: true,
    credit_card_enabled: true,
    group_health_enabled: true,
  });
  const [loadingSettings, setLoadingSettings] = useState(false);
  const [newSlab, setNewSlab] = useState({ min_amount: '', max_amount: '', fee: '' });

  useEffect(() => {
    perfLog('EMPLOYER_PANEL_MOUNT', 0);
    perfLog('EMPLOYER_PANEL_FIRST_RENDER', perfNow() - mountedAtRef.current);
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    void loadUser();
  }, [sessionUser?.id, sessionUser?.employer_id]);

  const loadUser = async () => {
    const start = perfNow();
    const storedUser = sessionUser || null;
    if (storedUser) setUser(storedUser);
    perfLog('Employer stored user load', perfNow() - start);
    setLoading(false);
    await loadData(storedUser, { force: true, initial: true });
  };

  const updateTabLoadState = (tab: Tab, patch: Partial<TabLoadState>) => {
    setTabLoadState((current) => ({
      ...current,
      [tab]: { ...current[tab], ...patch },
    }));
  };

  const getEmployerContext = (providedUser?: any) => {
    if (!token) {
      router.replace('/login');
      return null;
    }
    const employerUser = providedUser || sessionUser || user;
    const employerId = getEmployerIdFromUser(employerUser);
    if (!employerId) {
      throw new Error('Employer session is still loading. Please refresh once more if this continues.');
    }
    if (employerUser) setUser((current: any) => ({ ...(current || {}), ...employerUser }));
    return { employerUser, employerId };
  };

  const isTabFresh = (tab: Tab) => {
    const state = tabLoadState[tab];
    if (!state?.loaded) return false;
    return Date.now() - state.lastFetched < TAB_STALE_TIME_MS[tab];
  };

  const runTabRequest = async (tab: Tab, loader: () => Promise<void>, options: { force?: boolean; initial?: boolean } = {}) => {
    if (!options.force && isTabFresh(tab)) {
      perfLog(`TAB_CACHE_HIT:${tab}`, 0);
      return;
    }
    if (!options.force && tabLoadState[tab]?.loaded) {
      perfLog(`TAB_STALE_REFRESH:${tab}`, 0);
    }
    if (tabRequestsInFlightRef.current[tab]) return tabRequestsInFlightRef.current[tab];
    const request = (async () => {
      const start = perfNow();
      updateTabLoadState(tab, { loading: true, error: '' });
      perfLog(`TAB_FETCH_START:${tab}`, 0);
      try {
        await loader();
        if (!mountedRef.current) return;
        updateTabLoadState(tab, { loaded: true, loading: false, lastFetched: Date.now(), error: '' });
        perfLog(`TAB_FETCH_COMPLETE:${tab}`, perfNow() - start);
      } catch (e) {
        if (!mountedRef.current) return;
        const message = getErrorMessage(e, `${tab} data could not be loaded.`);
        updateTabLoadState(tab, { loading: false, error: message });
        if (options.initial || tab === 'dashboard') setLoadError(message);
        console.error(e);
      } finally {
        if (mountedRef.current) {
          setRefreshing(false);
          if (tab === 'settings') setLoadingSettings(false);
        }
        delete tabRequestsInFlightRef.current[tab];
      }
    })();
    tabRequestsInFlightRef.current[tab] = request;
    return request;
  };

  const loadData = async (providedUser?: any, options: { force?: boolean; initial?: boolean } = {}) => {
    const start = perfNow();
    try {
      setLoadError('');
      const context = getEmployerContext(providedUser);
      if (!context) return;
      await runTabRequest('dashboard', async () => {
        if (options.initial) perfLog('EMPLOYER_INITIAL_FETCH_START', 0);
        const apiStart = perfNow();
        const res = await axios.get(`${BACKEND_URL}/api/employer/overview?employer_id=${context.employerId}&fast=true`, {
          timeout: 45000,
        });
        perfLog('Employer overview API', perfNow() - apiStart);

        setOverview({
          summary: res.data.summary || {},
          recent_employees: res.data.recent_employees || [],
          recent_salary_requests: res.data.recent_salary_requests || [],
        });
        if (res.data.settings) {
          setPlatformSettings(res.data.settings);
          if (
            (res.data.settings.reimbursement_enabled === false && activeTab === 'expenses') ||
            (res.data.settings.early_salary_enabled === false && activeTab === 'salary')
          ) {
            setActiveTab('dashboard');
          }
        }
        if (res.data.employer) {
          setUser((current: any) => ({ ...(current || {}), ...res.data.employer }));
        }
        if (!firstUsableLoggedRef.current) {
          firstUsableLoggedRef.current = true;
          perfLog('Employer first usable UI', perfNow() - mountedAtRef.current);
        }
        if (options.initial) perfLog('EMPLOYER_INITIAL_FETCH_COMPLETE', perfNow() - start);
      }, options);
    } catch (e) {
      console.error(e);
      setLoadError(getErrorMessage(e, 'Employer data could not be loaded. Please check backend configuration.'));
    }
    finally {
      setLoading(false);
      setRefreshing(false);
      perfLog('Employer overview load total', perfNow() - start);
    }
  };

  const loadEmployeesTab = async (options: { force?: boolean } = {}) => {
    const context = getEmployerContext();
    if (!context) return;
    return runTabRequest('employees', async () => {
      const [empRes, depRes] = await Promise.all([
        axios.get(`${BACKEND_URL}/api/employer/employees?employer_id=${context.employerId}`),
        axios.get(`${BACKEND_URL}/api/employer/departments?employer_id=${context.employerId}`),
      ]);
      setEmployees(empRes.data.employees || []);
      setDepartments(depRes.data.departments || []);
      setDepartmentTeams(depRes.data.teams || []);
    }, options);
  };

  const loadExpensesTab = async (options: { force?: boolean } = {}) => {
    const context = getEmployerContext();
    if (!context) return;
    return runTabRequest('expenses', async () => {
      const res = await axios.get(`${BACKEND_URL}/api/employer/expenses?employer_id=${context.employerId}`);
      setExpenses(res.data.expenses || []);
    }, options);
  };

  const loadSalaryTab = async (options: { force?: boolean } = {}) => {
    const context = getEmployerContext();
    if (!context) return;
    return runTabRequest('salary', async () => {
      const res = await axios.get(`${BACKEND_URL}/api/employer/early-salary?employer_id=${context.employerId}`);
      setSalaryRequests(res.data.requests || []);
    }, options);
  };

  const loadVouchersTab = async (options: { force?: boolean } = {}) => {
    const context = getEmployerContext();
    if (!context) return;
    return runTabRequest('vouchers', async () => {
      const res = await axios.get(`${BACKEND_URL}/api/employer/vouchers?employer_id=${context.employerId}`);
      setVouchers(res.data.vouchers || []);
    }, options);
  };

  const loadWithdrawalsTab = async (options: { force?: boolean } = {}) => {
    const context = getEmployerContext();
    if (!context) return;
    return runTabRequest('withdrawals', async () => {
      const res = await axios.get(`${BACKEND_URL}/api/employer/withdrawals?employer_id=${context.employerId}`);
      setWithdrawals(res.data.withdrawals || []);
    }, options);
  };

  const loadReports = async (options: { force?: boolean } = {}) => {
    const start = perfNow();
    try {
      const context = getEmployerContext();
      if (!context) return;
      await runTabRequest('reports', async () => {
        const apiStart = perfNow();
        const employeeLoad = tabLoadState.employees.loaded ? Promise.resolve() : loadEmployeesTab();
        const [salRep, vchRep, repayRep] = await Promise.all([
          axios.get(`${BACKEND_URL}/api/employer/reports/early-salary?employer_id=${context.employerId}`),
          axios.get(`${BACKEND_URL}/api/employer/reports/vouchers?employer_id=${context.employerId}`),
          axios.get(`${BACKEND_URL}/api/employer/reports/early-salary-repayments?employer_id=${context.employerId}`).catch(() => ({ data: { repayments: [], summary: {} } })),
          employeeLoad,
        ]);
        perfLog('Employer reports API batch', perfNow() - apiStart);
        setSalaryReport(salRep.data);
        setVoucherReport(vchRep.data);
        setRepaymentReport(repayRep.data);
      }, options);
    } catch (e) { console.error(e); }
    finally {
      perfLog('Employer reports total', perfNow() - start);
    }
  };

  const loadActiveTab = async (tab: Tab, options: { force?: boolean } = {}) => {
    switch (tab) {
      case 'dashboard':
        return loadData(undefined, options);
      case 'employees':
        return loadEmployeesTab(options);
      case 'expenses':
        return loadExpensesTab(options);
      case 'salary':
        return loadSalaryTab(options);
      case 'vouchers':
        return loadVouchersTab(options);
      case 'withdrawals':
        return loadWithdrawalsTab(options);
      case 'group-health':
        return loadGroupHealth(options);
      case 'reports':
        return loadReports(options);
      case 'settings':
        return loadSettings(options);
      default:
        return undefined;
    }
  };

  const refreshAfterMutation = async () => {
    if (activeTab !== 'dashboard') {
      updateTabLoadState('dashboard', { loaded: false, lastFetched: 0 });
    }
    await loadActiveTab(activeTab, { force: true });
  };

  const isEmployerFormActive = () =>
    showAddEmployee ||
    showEditEmployee ||
    showCreateVoucher ||
    showDepartmentModal ||
    showTeamModal ||
    !!editingEmployee ||
    !!editingDepartment ||
    !!editingTeam ||
    !!selectedScheduleRequest;

  useLiveDataRefresh(
    useCallback(async () => {
      if (!tabLoadState[activeTab]?.loaded) return;
      await loadActiveTab(activeTab);
    }, [activeTab, user?.id, user?.employer_id, tabLoadState[activeTab]?.loaded, tabLoadState[activeTab]?.lastFetched]),
    [activeTab, user?.id, user?.employer_id, tabLoadState[activeTab]?.loaded, tabLoadState[activeTab]?.lastFetched],
    {
      enabled: !loading,
      intervalMs: 60000,
      resource: `employer-${activeTab}`,
      staleTimeMs: TAB_STALE_TIME_MS[activeTab],
      getLastFetched: () => tabLoadState[activeTab]?.lastFetched || 0,
      isResourceVisible: () => tabLoadState[activeTab]?.loaded === true && !isEmployerFormActive(),
    },
  );

  useEffect(() => { if (user?.id) void loadActiveTab(activeTab); }, [activeTab, user?.id]);

  const loadSettings = async (options: { force?: boolean } = {}) => {
    if (!user?.id) return;
    setLoadingSettings(true);
    try {
      const context = getEmployerContext();
      if (!context) return;
      await runTabRequest('settings', async () => {
        const res = await axios.get(`${BACKEND_URL}/api/employer/settings?employer_id=${context.employerId}`);
        if (res.data.settings) {
          setPlatformSettings(res.data.settings);
        }
        if (res.data.employer) {
          setUser((current: any) => {
            const updated = { ...(current || {}), ...res.data.employer };
            void updateUser(updated);
            return updated;
          });
        }
      }, options);
    } catch (e) {
      console.error(e);
      showAlert('Error', 'Unable to load employer settings');
    } finally {
      setLoadingSettings(false);
    }
  };

  const handleSaveSettings = async () => {
    if (!user?.id) return;
    try {
      // Limits and repayment options are set by the Advance Money admin; employers change the salary date only.
      const res = await axios.put(`${BACKEND_URL}/api/employer/settings?employer_id=${user.id}`, {
        salary_date: platformSettings.salary_date,
      });
      if (res.data.success) {
        setPlatformSettings(res.data.settings);
        showAlert('Success', 'Your salary date has been saved');
      }
    } catch (e: any) {
      showAlert('Error', e.response?.data?.detail || 'Failed to save settings');
    }
  };

  const updateEmployerLogoState = async (logo: { employee_logo_name: string; employee_logo_type: string; employee_logo_base64: string }) => {
    const updated = { ...(user || {}), ...logo };
    setUser(updated);
    await updateUser(updated);
  };

  const handleUploadEmployerLogo = async () => {
    if (!user?.id) return;
    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: ['image/png', 'image/jpeg', 'image/webp', 'image/*'],
        copyToCacheDirectory: true,
      });
      if (result.canceled || !result.assets?.length) return;
      const logo = result.assets[0];
      const logoBase64 = await readFileAsBase64(logo);
      const payload = {
        employee_logo_name: logo.name || 'employee-logo.png',
        employee_logo_type: logo.mimeType || 'image/png',
        employee_logo_base64: logoBase64,
      };
      const res = await axios.put(`${BACKEND_URL}/api/employer/branding?employer_id=${user.id}`, payload);
      if (res.data.success) {
        await updateEmployerLogoState({
          employee_logo_name: res.data.employer?.employee_logo_name || payload.employee_logo_name,
          employee_logo_type: res.data.employer?.employee_logo_type || payload.employee_logo_type,
          employee_logo_base64: res.data.employer?.employee_logo_base64 || payload.employee_logo_base64,
        });
        showAlert('Logo Saved', 'Your company logo is now visible to mapped employees');
      }
    } catch (e: any) {
      showAlert('Error', e.response?.data?.detail || 'Failed to upload logo');
    }
  };

  const handleRemoveEmployerLogo = async () => {
    if (!user?.id) return;
    try {
      const emptyLogo = { employee_logo_name: '', employee_logo_type: '', employee_logo_base64: '' };
      const res = await axios.put(`${BACKEND_URL}/api/employer/branding?employer_id=${user.id}`, emptyLogo);
      if (res.data.success) {
        await updateEmployerLogoState(emptyLogo);
        showAlert('Logo Removed', 'Your company logo has been removed');
      }
    } catch (e: any) {
      showAlert('Error', e.response?.data?.detail || 'Failed to remove logo');
    }
  };

  const loadGroupHealth = async (options: { force?: boolean } = {}) => {
    if (!user?.id) return;
    try {
      const context = getEmployerContext();
      if (!context) return;
      await runTabRequest('group-health', async () => {
        const employeeLoad = tabLoadState.employees.loaded ? Promise.resolve() : loadEmployeesTab();
        const [res] = await Promise.all([
          axios.get(`${BACKEND_URL}/api/group-health/employer/${context.employerId}`),
          employeeLoad,
        ]);
        setGroupHealth(res.data);
      }, options);
    } catch (e) {
      console.error(e);
    }
  };

  const handleRequestGroupHealth = async () => {
    if (!user?.id) return;
    try {
      const res = await axios.post(`${BACKEND_URL}/api/group-health/employer/request-interest?employer_id=${user.id}`);
      setGroupHealth(res.data);
      showAlert('Sent', 'Interest request sent to Admin');
    } catch (e: any) {
      showAlert('Error', e.response?.data?.detail || 'Failed to request group health');
    }
  };

  const confirmGroupHealthCoverageChange = () => {
    const message = 'Changing coverage after quotations are uploaded will withdraw old quotations and reopen employee family data editing. Continue?';
    if (Platform.OS === 'web') return Promise.resolve(window.confirm(message));
    return new Promise<boolean>((resolve) => {
      Alert.alert('Change Coverage', message, [
        { text: 'Cancel', style: 'cancel', onPress: () => resolve(false) },
        { text: 'Continue', onPress: () => resolve(true) },
      ]);
    });
  };

  const handleSelectGroupHealthTier = async (coverage_tier: string) => {
    if (!user?.id) return;
    try {
      const currentTier = groupHealth?.program?.selected_coverage_tier || '';
      const hasQuotes = (groupHealth?.quotes || []).length > 0;
      const hasPolicy = !!groupHealth?.policy_document;
      if (hasQuotes && !hasPolicy && currentTier && currentTier !== coverage_tier) {
        const confirmed = await confirmGroupHealthCoverageChange();
        if (!confirmed) return;
      }
      const res = await axios.put(`${BACKEND_URL}/api/group-health/employer/${user.id}/coverage`, {
        coverage_tier,
        department_sum_assured: groupHealth?.program?.department_sum_assured || {},
      });
      setGroupHealth(res.data);
      showAlert('Saved', 'Coverage option saved');
    } catch (e: any) {
      showAlert('Error', e.response?.data?.detail || 'Failed to save coverage');
    }
  };

  const handleApproveGroupHealthQuote = async (quoteId: string) => {
    if (!user?.id) return;
    try {
      const res = await axios.post(`${BACKEND_URL}/api/group-health/employer/${user.id}/quotes/${quoteId}/approve`);
      setGroupHealth(res.data);
      showAlert('Approved', 'Quotation approved');
    } catch (e: any) {
      showAlert('Error', e.response?.data?.detail || 'Failed to approve quotation');
    }
  };

  const handleRejectGroupHealthQuote = async (quoteId: string) => {
    if (!user?.id) return;
    try {
      const res = await axios.post(`${BACKEND_URL}/api/group-health/employer/${user.id}/quotes/${quoteId}/reject`);
      setGroupHealth(res.data);
    } catch (e: any) {
      showAlert('Error', e.response?.data?.detail || 'Failed to reject quotation');
    }
  };

  const handleDownloadGroupHealthCensus = async () => {
    if (!user?.id) return;
    const url = `${BACKEND_URL}/api/group-health/${user.id}/census/download`;
    if (Platform.OS === 'web') {
      try {
        await configureAuthHeader();
        const response = await axios.get(url, { responseType: 'blob' });
        const blobUrl = URL.createObjectURL(response.data);
        const link = document.createElement('a');
        link.href = blobUrl;
        link.download = `group-health-census-${user.id}.csv`;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        URL.revokeObjectURL(blobUrl);
      } catch (e: any) {
        showAlert('Error', e.response?.data?.detail || 'Unable to download employee census');
      }
    } else {
      showAlert('Download', 'Census download is available from the web employer panel.');
    }
  };

  const handleAddSlab = async () => {
    if (!newSlab.min_amount || !newSlab.max_amount || !newSlab.fee) {
      showAlert('Error', 'Please fill all slab fields');
      return;
    }
    try {
      const res = await axios.post(`${BACKEND_URL}/api/employer/settings/add-slab?employer_id=${user.id}`, {
        min_amount: parseFloat(newSlab.min_amount),
        max_amount: parseFloat(newSlab.max_amount),
        fee: parseFloat(newSlab.fee),
      });
      if (res.data.success) {
        setPlatformSettings({ ...platformSettings, fee_slabs: res.data.fee_slabs });
        setNewSlab({ min_amount: '', max_amount: '', fee: '' });
        showAlert('Success', 'Fee slab added');
      }
    } catch (e: any) {
      showAlert('Error', e.response?.data?.detail || 'Failed to add slab');
    }
  };

  const handleRemoveSlab = async (index: number) => {
    try {
      const res = await axios.delete(`${BACKEND_URL}/api/employer/settings/remove-slab/${index}?employer_id=${user.id}`);
      if (res.data.success) {
        setPlatformSettings({ ...platformSettings, fee_slabs: res.data.fee_slabs });
        showAlert('Success', 'Fee slab removed');
      }
    } catch (e: any) {
      showAlert('Error', e.response?.data?.detail || 'Failed to remove slab');
    }
  };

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
  const generateMonthlyPDF = async (type: 'salary' | 'expense' | 'voucher' | 'repayment') => {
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
      const totalDisbursed = data.filter(r => r.status === 'disbursed').reduce((sum, r) => sum + (r.disbursed_amount || 0), 0);
      
      summary = `
        <div style="display: flex; gap: 20px; margin-bottom: 20px;">
          <div style="background: #F1F7F4; padding: 15px; border-radius: 8px; flex: 1;">
            <div style="font-size: 14px; color: #666;">Total Requests</div>
            <div style="font-size: 22px; font-weight: 400;">${data.length}</div>
          </div>
          <div style="background: #F1F7F4; padding: 15px; border-radius: 8px; flex: 1;">
            <div style="font-size: 14px; color: #666;">Total Amount</div>
            <div style="font-size: 22px; font-weight: 400;">₹${totalAmount.toLocaleString()}</div>
          </div>
          <div style="background: #E4F4EE; padding: 15px; border-radius: 8px; flex: 1;">
            <div style="font-size: 14px; color: #666;">Platform Fees</div>
            <div style="font-size: 22px; font-weight: 400;">₹${totalFee.toLocaleString()}</div>
          </div>
          <div style="background: #E4F4EE; padding: 15px; border-radius: 8px; flex: 1;">
            <div style="font-size: 14px; color: #666;">Net Disbursed</div>
            <div style="font-size: 22px; font-weight: 400;">₹${totalDisbursed.toLocaleString()}</div>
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
          <td style="padding: 10px; border-bottom: 1px solid #eee;"><span style="background: ${r.status === 'approved' || r.status === 'disbursed' ? '#E4F4EE' : r.status === 'pending' ? '#E4F4EE' : '#FBE9EB'}; padding: 4px 8px; border-radius: 4px; font-size: 14px; font-weight: 400;">${r.status}</span></td>
        </tr>
      `).join('');
      
      tableRows = `
        <table style="width: 100%; border-collapse: collapse;">
          <thead>
            <tr style="background: #F7F9F8;">
              <th style="padding: 12px; text-align: left; border-bottom: 2px solid #E5ECE8;">Date</th>
              <th style="padding: 12px; text-align: left; border-bottom: 2px solid #E5ECE8;">Employee Name</th>
              <th style="padding: 12px; text-align: left; border-bottom: 2px solid #E5ECE8;">Amount</th>
              <th style="padding: 12px; text-align: left; border-bottom: 2px solid #E5ECE8;">Fee</th>
              <th style="padding: 12px; text-align: left; border-bottom: 2px solid #E5ECE8;">Net Amount</th>
              <th style="padding: 12px; text-align: left; border-bottom: 2px solid #E5ECE8;">Status</th>
            </tr>
          </thead>
          <tbody>${tableRows}</tbody>
        </table>
      `;
    } else if (type === 'repayment') {
      title = 'Early Salary Repayment Schedule';
      const data = repaymentRowsForReport;
      const totalDue = data.reduce((sum, r) => sum + (r.due_amount || 0), 0);
      const totalPaid = data.reduce((sum, r) => sum + (r.paid_amount || 0), 0);

      summary = `
        <div style="display: flex; gap: 20px; margin-bottom: 20px;">
          <div style="background: #F1F7F4; padding: 15px; border-radius: 8px; flex: 1;">
            <div style="font-size: 14px; color: #666;">Installments</div>
            <div style="font-size: 22px; font-weight: 400;">${data.length}</div>
          </div>
          <div style="background: #F1F7F4; padding: 15px; border-radius: 8px; flex: 1;">
            <div style="font-size: 14px; color: #666;">Total Due</div>
            <div style="font-size: 22px; font-weight: 400;">₹${totalDue.toLocaleString()}</div>
          </div>
          <div style="background: #E4F4EE; padding: 15px; border-radius: 8px; flex: 1;">
            <div style="font-size: 14px; color: #666;">Total Paid</div>
            <div style="font-size: 22px; font-weight: 400;">₹${totalPaid.toLocaleString()}</div>
          </div>
        </div>
      `;

      const rows = data.map(r => `
        <tr>
          <td style="padding: 10px; border-bottom: 1px solid #eee;">${r.due_date || '-'}</td>
          <td style="padding: 10px; border-bottom: 1px solid #eee;">${r.employee_name || r.employee_id}</td>
          <td style="padding: 10px; border-bottom: 1px solid #eee;">${r.installment_number}/${r.repayment_months || '-'}</td>
          <td style="padding: 10px; border-bottom: 1px solid #eee;">₹${(r.due_amount || 0).toLocaleString()}</td>
          <td style="padding: 10px; border-bottom: 1px solid #eee;">₹${(r.paid_amount || 0).toLocaleString()}</td>
          <td style="padding: 10px; border-bottom: 1px solid #eee;">${r.status}</td>
        </tr>
      `).join('');

      tableRows = `
        <table style="width: 100%; border-collapse: collapse;">
          <thead>
            <tr style="background: #F7F9F8;">
              <th style="padding: 12px; text-align: left; border-bottom: 2px solid #E5ECE8;">Due Date</th>
              <th style="padding: 12px; text-align: left; border-bottom: 2px solid #E5ECE8;">Employee</th>
              <th style="padding: 12px; text-align: left; border-bottom: 2px solid #E5ECE8;">Installment</th>
              <th style="padding: 12px; text-align: left; border-bottom: 2px solid #E5ECE8;">Due</th>
              <th style="padding: 12px; text-align: left; border-bottom: 2px solid #E5ECE8;">Paid</th>
              <th style="padding: 12px; text-align: left; border-bottom: 2px solid #E5ECE8;">Status</th>
            </tr>
          </thead>
          <tbody>${rows}</tbody>
        </table>
      `;
    } else if (type === 'expense') {
      title = 'Expense Report';
      const data = getFilteredData(expenses, 'submitted_at');
      const totalAmount = data.reduce((sum, e) => sum + (e.amount || 0), 0);
      const approvedAmount = data.filter(e => e.status === 'approved').reduce((sum, e) => sum + (e.amount || 0), 0);
      
      summary = `
        <div style="display: flex; gap: 20px; margin-bottom: 20px;">
          <div style="background: #F1F7F4; padding: 15px; border-radius: 8px; flex: 1;">
            <div style="font-size: 14px; color: #666;">Total Expenses</div>
            <div style="font-size: 22px; font-weight: 400;">${data.length}</div>
          </div>
          <div style="background: #F1F7F4; padding: 15px; border-radius: 8px; flex: 1;">
            <div style="font-size: 14px; color: #666;">Total Amount</div>
            <div style="font-size: 22px; font-weight: 400;">₹${totalAmount.toLocaleString()}</div>
          </div>
          <div style="background: #E4F4EE; padding: 15px; border-radius: 8px; flex: 1;">
            <div style="font-size: 14px; color: #666;">Approved Amount</div>
            <div style="font-size: 22px; font-weight: 400;">₹${approvedAmount.toLocaleString()}</div>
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
          <td style="padding: 10px; border-bottom: 1px solid #eee;"><span style="background: ${e.status === 'approved' ? '#E4F4EE' : e.status === 'pending' ? '#E4F4EE' : '#FBE9EB'}; padding: 4px 8px; border-radius: 4px; font-size: 14px; font-weight: 400;">${e.status}</span></td>
        </tr>
      `).join('');
      
      tableRows = `
        <table style="width: 100%; border-collapse: collapse;">
          <thead>
            <tr style="background: #F7F9F8;">
              <th style="padding: 12px; text-align: left; border-bottom: 2px solid #E5ECE8;">Date</th>
              <th style="padding: 12px; text-align: left; border-bottom: 2px solid #E5ECE8;">Employee Name</th>
              <th style="padding: 12px; text-align: left; border-bottom: 2px solid #E5ECE8;">Category</th>
              <th style="padding: 12px; text-align: left; border-bottom: 2px solid #E5ECE8;">Amount</th>
              <th style="padding: 12px; text-align: left; border-bottom: 2px solid #E5ECE8;">Description</th>
              <th style="padding: 12px; text-align: left; border-bottom: 2px solid #E5ECE8;">Status</th>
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
          <div style="background: #F1F7F4; padding: 15px; border-radius: 8px; flex: 1;">
            <div style="font-size: 14px; color: #666;">Total Vouchers</div>
            <div style="font-size: 22px; font-weight: 400;">${data.length}</div>
          </div>
          <div style="background: #F1F7F4; padding: 15px; border-radius: 8px; flex: 1;">
            <div style="font-size: 14px; color: #666;">Total Issued</div>
            <div style="font-size: 22px; font-weight: 400;">₹${totalIssued.toLocaleString()}</div>
          </div>
          <div style="background: #E4F4EE; padding: 15px; border-radius: 8px; flex: 1;">
            <div style="font-size: 14px; color: #666;">Remaining Balance</div>
            <div style="font-size: 22px; font-weight: 400;">₹${totalBalance.toLocaleString()}</div>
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
            <tr style="background: #F7F9F8;">
              <th style="padding: 12px; text-align: left; border-bottom: 2px solid #E5ECE8;">Voucher Name</th>
              <th style="padding: 12px; text-align: left; border-bottom: 2px solid #E5ECE8;">Employee Name</th>
              <th style="padding: 12px; text-align: left; border-bottom: 2px solid #E5ECE8;">Category</th>
              <th style="padding: 12px; text-align: left; border-bottom: 2px solid #E5ECE8;">Total Amount</th>
              <th style="padding: 12px; text-align: left; border-bottom: 2px solid #E5ECE8;">Balance</th>
              <th style="padding: 12px; text-align: left; border-bottom: 2px solid #E5ECE8;">Expiry</th>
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
          body { font-family: Arial, sans-serif; margin: 0; background: #F7F9F8; color: #101C17; }
          .page { padding: 34px; }
          .cover { background: #003D2B; color: #fff; padding: 28px; border-radius: 16px; margin-bottom: 22px; }
          .brand { color: #BFE6D5; font-size: 14px; font-weight: 400; letter-spacing: 1.2px; text-transform: uppercase; }
          .header h1 { margin: 8px 0 6px; font-size: 28px; font-weight: 400; }
          .header p { margin: 4px 0; color: #E4F4EE; font-size: 15px; }
          .filters { display: flex; gap: 12px; background: #fff; padding: 14px; border-radius: 12px; border: 1px solid #E8F5EF; margin-bottom: 18px; }
          .filters span { flex: 1; color: #2D3F35; font-size: 14px; }
          .filters strong { color: #046A4D; text-transform: uppercase; font-size: 12px; font-weight: 400; display: block; margin-bottom: 4px; }
          table { width: 100%; border-collapse: collapse; background: #fff; border: 1px solid #E8F5EF; border-radius: 12px; overflow: hidden; font-size: 13px; }
          th { background: #F1F7F4; color: #046A4D; text-align: left; padding: 10px; text-transform: uppercase; font-size: 12px; font-weight: 400; border-bottom: 1px solid #BFE6D5; }
          td { color: #2D3F35; }
          .generated { font-size: 13px; color: #566A5F; margin-top: 24px; text-align: center; }
        </style>
      </head>
      <body>
        <div class="page">
        <div class="cover header">
          <div class="brand">EarlySalary Employer Report</div>
          <h1>${title}</h1>
          <p>${user?.company_name || user?.name || 'Company'} | ${employeeLabel}</p>
          <p>Period: ${monthLabel} | Generated ${new Date().toLocaleDateString()}</p>
        </div>
        <div class="filters">
          <span><strong>Period:</strong> ${monthLabel}</span>
          <span><strong>Employee:</strong> ${employeeLabel}</span>
        </div>
        ${summary}
        ${tableRows}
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
      showAlert('Success', 'PDF report generated');
    } catch (e) {
      console.error(e);
      showAlert('Error', 'Failed to generate PDF');
    }
  };

  const handleLogout = async () => {
    await signOut();
    router.replace('/');
  };

  const pickCompanyDocument = async () => {
    const result = await DocumentPicker.getDocumentAsync({
      type: ['application/pdf', 'image/*'],
      copyToCacheDirectory: true,
    });
    if (!result.canceled && result.assets?.length) setCompanyDocument(result.assets[0]);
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

  // --- Add Employee ---
  const handleAddEmployee = async () => {
    if (!empForm.name || !empForm.email || !empForm.password || !empForm.mobile || !empForm.monthly_salary || !empForm.joining_date || !empForm.department_id) {
      showAlert('Error', 'Please fill Name, Email, Mobile, Password, Salary, Department and Joining Date');
      return;
    }
    if (!companyDocument) {
      showAlert('Error', 'Upload company verification document');
      return;
    }
    try {
      const companyDocumentBase64 = await readFileAsBase64(companyDocument);
      const res = await axios.post(`${BACKEND_URL}/api/employer/employees?employer_id=${user?.id || ''}`, {
        ...empForm,
        employee_id: empForm.employee_id.trim(),
        monthly_salary: parseFloat(empForm.monthly_salary) || 0,
        cibil_score: parseFloat(empForm.cibil_score) || 650,
        company_document_name: companyDocument.name || 'company-verification.pdf',
        company_document_type: companyDocument.mimeType || 'application/pdf',
        company_document_base64: companyDocumentBase64,
      });
      if (res.data.success) {
        showAlert('Success', 'Employee added successfully');
        setShowAddEmployee(false);
        setEmpForm(emptyEmployeeForm);
        setCompanyDocument(null);
        void refreshAfterMutation();
      }
    } catch (e: any) {
      console.error('Add employee error:', e);
      console.error('Response:', e.response?.data);
      console.error('Status:', e.response?.status);
      const msg = e.response?.data?.detail || e.message || 'Failed to add employee';
      showAlert('Error', msg);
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
          void refreshAfterMutation();
        }
      } catch (e: any) {
        showAlert('Error', e.response?.data?.detail || 'Failed to delete');
      }
    }
  };

  const handleToggleBlockEmployee = async (employee: any) => {
    const blocked = !!employee?.is_blocked;
    const action = blocked ? 'unblock' : 'block';
    const confirmed = Platform.OS === 'web'
      ? window.confirm(`${blocked ? 'Unblock' : 'Block'} ${employee?.name || 'this employee'}?`)
      : true;
    if (!confirmed) return;
    try {
      const url = `${BACKEND_URL}/api/employer/employees/${employee.id}/${action}?employer_id=${user?.id || ''}`;
      const res = await axios.put(url);
      if (res.data.success) {
        showAlert('Success', res.data.message || `Employee ${action}ed`);
        if (selectedEmployee?.id === employee.id) setSelectedEmployee(res.data.employee);
        void refreshAfterMutation();
      }
    } catch (e: any) {
      showAlert('Error', e.response?.data?.detail || `Failed to ${action} employee`);
    }
  };

  const openDepartmentModal = (department?: any) => {
    setEditingDepartment(department || null);
    setDepartmentForm({
      name: department?.name || '',
      head_employee_id: department?.head_employee_id || '',
    });
    setShowDepartmentModal(true);
  };

  const openTeamModal = (team?: any, departmentId?: string) => {
    setEditingTeam(team || null);
    setTeamForm({
      department_id: team?.department_id || departmentId || departments[0]?.id || '',
      name: team?.name || '',
      leader_employee_id: team?.leader_employee_id || '',
    });
    setShowTeamModal(true);
  };

  const handleSaveDepartment = async () => {
    if (!departmentForm.name.trim() || !departmentForm.head_employee_id) {
      showAlert('Error', 'Enter department name and select department head');
      return;
    }
    try {
      const employerId = user?.id || '';
      const payload = { name: departmentForm.name.trim(), head_employee_id: departmentForm.head_employee_id };
      const url = editingDepartment
        ? `${BACKEND_URL}/api/employer/departments/${editingDepartment.id}?employer_id=${employerId}`
        : `${BACKEND_URL}/api/employer/departments?employer_id=${employerId}`;
      const res = editingDepartment ? await axios.put(url, payload) : await axios.post(url, payload);
      if (res.data.success) {
        showAlert('Success', res.data.message || 'Department saved');
        setShowDepartmentModal(false);
        setEditingDepartment(null);
          void refreshAfterMutation();
      }
    } catch (e: any) {
      showAlert('Error', e.response?.data?.detail || 'Failed to save department');
    }
  };

  const handleDeleteDepartment = async (department: any = editingDepartment) => {
    if (!department?.id) return;
    const teams = getTeamsForDepartment(department.id);
    const memberCount = getDepartmentMemberCount(department.id);
    const message = `Archive ${department.name || 'this department'}? ${memberCount} employees and ${teams.length} teams will remain in records, but this department will be hidden from new mappings.`;
    const confirmed = Platform.OS === 'web'
      ? window.confirm(message)
      : await new Promise((resolve) => {
        Alert.alert('Archive Department', message, [
          { text: 'Cancel', style: 'cancel', onPress: () => resolve(false) },
          { text: 'Archive', style: 'destructive', onPress: () => resolve(true) },
        ]);
      });
    if (!confirmed) return;
    try {
      const employerId = user?.id || '';
      const res = await axios.delete(`${BACKEND_URL}/api/employer/departments/${department.id}?employer_id=${employerId}`);
      if (res.data.success) {
        showAlert('Success', res.data.message || 'Department archived');
        setShowDepartmentModal(false);
        setEditingDepartment(null);
        void refreshAfterMutation();
      }
    } catch (e: any) {
      showAlert('Error', e.response?.data?.detail || 'Failed to archive department');
    }
  };

  const handleSaveTeam = async () => {
    if (!teamForm.department_id || !teamForm.name.trim() || !teamForm.leader_employee_id) {
      showAlert('Error', 'Select department, team name and team leader');
      return;
    }
    try {
      const employerId = user?.id || '';
      const payload = {
        department_id: teamForm.department_id,
        name: teamForm.name.trim(),
        leader_employee_id: teamForm.leader_employee_id,
      };
      const url = editingTeam
        ? `${BACKEND_URL}/api/employer/department-teams/${editingTeam.id}?employer_id=${employerId}`
        : `${BACKEND_URL}/api/employer/department-teams?employer_id=${employerId}`;
      const res = editingTeam ? await axios.put(url, payload) : await axios.post(url, payload);
      if (res.data.success) {
        showAlert('Success', res.data.message || 'Team saved');
        setShowTeamModal(false);
        setEditingTeam(null);
        void refreshAfterMutation();
      }
    } catch (e: any) {
      showAlert('Error', e.response?.data?.detail || 'Failed to save team');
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

  const handleDeleteTeam = async (team: any = editingTeam) => {
    if (!team?.id) return;
    const memberCount = team.member_count || getTeamMemberCount(team.id);
    const message = `Archive ${team.name || 'this team'}? ${memberCount} employees will keep their records, but this team will be hidden from new mappings.`;
    const confirmed = Platform.OS === 'web'
      ? window.confirm(message)
      : await new Promise((resolve) => {
        Alert.alert('Archive Team', message, [
          { text: 'Cancel', style: 'cancel', onPress: () => resolve(false) },
          { text: 'Archive', style: 'destructive', onPress: () => resolve(true) },
        ]);
      });
    if (!confirmed) return;
    try {
      const employerId = user?.id || '';
      const res = await axios.delete(`${BACKEND_URL}/api/employer/department-teams/${team.id}?employer_id=${employerId}`);
      if (res.data.success) {
        showAlert('Success', res.data.message || 'Team archived');
        setShowTeamModal(false);
        setEditingTeam(null);
        void refreshAfterMutation();
      }
    } catch (e: any) {
      showAlert('Error', e.response?.data?.detail || 'Failed to archive team');
    }
  };

  // --- Edit Employee ---
  const handleEditEmployee = async () => {
    if (!editingEmployee?.name || !editingEmployee?.email || !editingEmployee?.mobile || !editingEmployee?.employee_id || !editingEmployee?.department_id) {
      showAlert('Error', 'Please fill Name, Email, Mobile, Employee ID and Department');
      return;
    }
    if (editingEmployee?.password && String(editingEmployee.password).length < 6) {
      showAlert('Error', 'New password must be at least 6 characters');
      return;
    }
    try {
      const originalEmployeeId = editingEmployee.original_employee_id || editingEmployee.employee_id;
      const departmentChanged = editingEmployee.department_id !== editingEmployee.original_department_id;
      const teamChanged = (editingEmployee.team_id || '') !== (editingEmployee.original_team_id || '');
      const mappingPayload = departmentChanged || teamChanged
        ? {
            department_id: editingEmployee.department_id || '',
            team_id: editingEmployee.team_id || '',
          }
        : {};
      const res = await axios.put(`${BACKEND_URL}/api/employer/employees/${originalEmployeeId}`, {
        name: editingEmployee.name,
        email: editingEmployee.email,
        mobile: editingEmployee.mobile,
        employee_id: String(editingEmployee.employee_id || '').trim(),
        password: String(editingEmployee.password || '').trim(),
        monthly_salary: parseFloat(editingEmployee.monthly_salary) || 0,
        cibil_score: parseFloat(editingEmployee.cibil_score) || 650,
        designation: editingEmployee.designation || '',
        ...mappingPayload,
        branch_location: editingEmployee.branch_location || '',
        joining_date: editingEmployee.joining_date || '',
        bank_account: editingEmployee.bank_account || '',
        bank_name: editingEmployee.bank_name || '',
        ifsc_code: editingEmployee.ifsc_code || '',
        address: editingEmployee.address || '',
      });
      if (res.data.success) {
        showAlert('Success', 'Employee updated successfully');
        setShowEditEmployee(false);
        setEditingEmployee(null);
        void refreshAfterMutation();
      }
    } catch (e: any) {
      showAlert('Error', e.response?.data?.detail || 'Failed to update employee');
    }
  };

  const handleDownloadTemplate = async () => {
    try {
      const url = `${BACKEND_URL}/api/downloads/employee-upload-template.xlsx`;
      if (Platform.OS === 'web') {
        window.location.href = url;
      } else {
        const fileUri = FileSystem.documentDirectory + 'employee_upload_template.xlsx';
        const downloadRes = await FileSystem.downloadAsync(url, fileUri);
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

      if (!token) {
        showAlert('Login Required', 'Please login again before uploading employees');
        return;
      }
      
      const file = result.assets[0];
      const formData = new FormData();

      if (Platform.OS === 'web' && (file as any).file) {
        formData.append('file', (file as any).file, file.name || 'upload.xlsx');
      } else {
        formData.append('file', {
          uri: file.uri,
          type: file.mimeType || 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          name: file.name || 'upload.xlsx',
        } as any);
      }
      
      const employerId = user?.id || '';
      const res = await axios.post(`${BACKEND_URL}/api/employer/bulk-upload?employer_id=${employerId}`, formData, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const results = res.data.results;
      const successCount = results.success?.length || 0;
      const failedCount = results.failed?.length || 0;
      const totalCount = results.total || successCount + failedCount;
      const alertTitle = successCount > 0 ? 'Upload Successful' : 'Upload Failed';
      let message = `${successCount} of ${totalCount} employees added successfully.`;
      if (failedCount > 0) {
        message += `\n\n${failedCount} row${failedCount === 1 ? '' : 's'} failed:\n`;
        results.failed.slice(0, 5).forEach((fail: any) => message += `Row ${fail.row}: ${formatFailureReason(fail.reason)}\n`);
        if (failedCount > 5) {
          const remainingCount = failedCount - 5;
          message += `...and ${remainingCount} more failed row${remainingCount === 1 ? '' : 's'}.\n`;
        }
      }
      showAlert(alertTitle, message);
      await refreshAfterMutation();
    } catch (e: any) {
      showAlert('Error', getErrorMessage(e, 'Upload failed'));
    }
  };

  // --- Approve/Reject Expense ---
  const handleExpenseAction = async (expenseId: string, action: string) => {
    try {
      let remarks = '';
      if (Platform.OS === 'web') {
        remarks = window.prompt(`Remarks for ${action} expense`, '') || '';
      }
      const res = await axios.put(`${BACKEND_URL}/api/employer/expenses/${expenseId}/approve?action=${action}&remarks=${encodeURIComponent(remarks)}`);
      if (res.data.success) {
        showAlert('Success', `Expense ${action}`);
        void refreshAfterMutation();
      }
    } catch (e: any) { showAlert('Error', e.response?.data?.detail || 'Action failed'); }
  };

  // --- Approve/Reject Early Salary ---
  const handleSalaryAction = async (requestId: string, action: string) => {
    try {
      const res = await axios.put(`${BACKEND_URL}/api/employer/early-salary/${requestId}/approve?action=${action}`);
      if (res.data.success) {
        showAlert('Success', `Request ${action}`);
        void refreshAfterMutation();
      }
    } catch (e: any) { showAlert('Error', e.response?.data?.detail || 'Action failed'); }
  };

  const handleMarkRepaymentPaid = async (installment: any) => {
    const confirmed = Platform.OS === 'web'
      ? window.confirm(`Mark installment ${installment.installment_number} for ${installment.employee_name || installment.employee_id} as paid?`)
      : true;
    if (!confirmed) return;
    try {
      const res = await axios.put(`${BACKEND_URL}/api/employer/repayments/${installment.id}/mark-paid?employer_id=${user?.id || ''}`, {
        paid_amount: installment.due_amount || 0,
        marked_by: user?.name || user?.id || 'employer',
      });
      if (res.data.success) {
        showAlert('Success', 'Repayment marked paid');
        void refreshAfterMutation();
        void loadReports({ force: true });
      }
    } catch (e: any) { showAlert('Error', e.response?.data?.detail || 'Failed to mark paid'); }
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
        void refreshAfterMutation();
      }
    } catch (e: any) {
      showAlert('Error', e.response?.data?.detail || 'Failed to create voucher');
    }
  };

  const getStatusStyle = (status: string) => {
    switch (status) {
      case 'approved': case 'disbursed': return { bg: '#E4F4EE', text: '#046A4D' };
      case 'pending': case 'pending_supervisor': case 'pending_employer': return { bg: '#E4F4EE', text: '#046A4D' };
      case 'rejected': return { bg: '#FBE9EB', text: '#C62B3A' };
      default: return { bg: '#F1F7F4', text: '#566A5F' };
    }
  };

  const overviewSummary = overview?.summary || {};
  const hasEmployeesTabData = tabLoadState.employees.loaded;
  const hasExpensesTabData = tabLoadState.expenses.loaded;
  const hasSalaryTabData = tabLoadState.salary.loaded;
  const hasVouchersTabData = tabLoadState.vouchers.loaded;
  const pendingExpenses = hasExpensesTabData
    ? expenses.filter(e => ['pending', 'pending_supervisor', 'pending_employer'].includes(e.status)).length
    : Number(overviewSummary.pending_expenses || 0);
  const pendingSalary = hasSalaryTabData
    ? salaryRequests.filter(r => r.status === 'pending' || r.status === 'approved').length
    : Number(overviewSummary.pending_salary || 0);
  const totalDisbursed = hasSalaryTabData
    ? salaryRequests.filter(r => r.status === 'disbursed').reduce((s, r) => s + (r.disbursed_amount || 0), 0)
    : Number(overviewSummary.total_disbursed || 0);
  const employeeCount = hasEmployeesTabData ? employees.length : Number(overviewSummary.employee_count || 0);
  const blockedEmployeeCount = hasEmployeesTabData ? employees.filter(e => e.is_blocked).length : Number(overviewSummary.blocked_employee_count || 0);
  const voucherCount = hasVouchersTabData ? vouchers.length : Number(overviewSummary.voucher_count || 0);
  const expenseApprovedAmount = activeTab === 'expenses' || activeTab === 'reports'
    ? expenses.filter(e => e.status === 'approved').reduce((sum, e) => sum + Number(e.amount || 0), 0)
    : 0;
  const salaryApprovedCount = activeTab === 'salary'
    ? salaryRequests.filter(r => r.status === 'approved').length
    : 0;
  const voucherIssuedAmount = activeTab === 'vouchers'
    ? vouchers.reduce((sum, v) => sum + Number(v.total || 0), 0)
    : 0;
  const voucherBalanceAmount = activeTab === 'vouchers'
    ? vouchers.reduce((sum, v) => sum + Number(v.balance || 0), 0)
    : 0;
  const recentEmployees = hasEmployeesTabData ? employees.slice(0, 5) : (overview?.recent_employees || []);
  const recentActivity = useMemo(() => {
    if (!hasSalaryTabData) return overview?.recent_salary_requests || [];
    return [...salaryRequests]
      .sort((a: any, b: any) => String(b.request_date || '').localeCompare(String(a.request_date || '')))
      .slice(0, 4);
  }, [hasSalaryTabData, overview?.recent_salary_requests, salaryRequests]);
  const employeeByEmployeeId = useMemo(() => Object.fromEntries(employees.map((emp: any) => [emp.employee_id, emp])), [employees]);
  const teamsByDepartment = useMemo(() => departmentTeams.reduce((acc: any, team: any) => {
    const key = team.department_id || '';
    acc[key] = [...(acc[key] || []), team];
    return acc;
  }, {}), [departmentTeams]);
  const getTeamsForDepartment = (departmentId: string) => teamsByDepartment[departmentId] || [];
  const getDepartmentMemberCount = (departmentId: string) => employees.filter((emp: any) => emp.department_id === departmentId).length;
  const getTeamMemberCount = (teamId: string) => employees.filter((emp: any) => emp.team_id === teamId).length;
  const getResolvedSupervisorName = (departmentId: string, teamId: string) => {
    const team = departmentTeams.find((item: any) => item.id === teamId);
    if (team) return team.leader_name || employeeByEmployeeId[team.leader_employee_id]?.name || 'Team leader';
    const department = departments.find((item: any) => item.id === departmentId);
    return department?.head_name || employeeByEmployeeId[department?.head_employee_id]?.name || 'Department head';
  };
  const sortEmployeesForSelector = (rows: any[], sortBy: 'name' | 'department' | 'designation') => [...rows].sort((a: any, b: any) => {
    const value = (employee: any) => String(
      sortBy === 'department' ? employee.department : sortBy === 'designation' ? employee.designation : employee.name
    || employee.name || employee.email || '').toLowerCase();
    return value(a).localeCompare(value(b));
  });
  const filterEmployeesForSelector = (query: string, departmentId = '') => {
    const normalized = query.trim().toLowerCase();
    return employees.filter((employee: any) => {
      const matchesDepartment = !departmentId || employee.department_id === departmentId;
      const matchesQuery = !normalized || [
        employee.name,
        employee.email,
        employee.employee_id,
        employee.mobile,
        employee.department,
        employee.designation,
      ].some((value) => String(value || '').toLowerCase().includes(normalized));
      return matchesDepartment && matchesQuery;
    });
  };
  const unmappedEmployeeCount = employees.filter((emp: any) => !emp.department_id && !emp.supervisor_id).length;
  const productAccess = {
    reimbursement: platformSettings.reimbursement_enabled !== false,
    earlySalary: platformSettings.early_salary_enabled !== false,
    creditCard: platformSettings.credit_card_enabled !== false,
    groupHealth: platformSettings.group_health_enabled !== false,
  };
  const groupHealthDepartments = activeTab === 'group-health' ? Array.from(new Set(
    employees.map((employee: any) => String(employee.department || 'General').trim() || 'General')
  )).sort() : [];
  const directoryDepartments = activeTab === 'employees' ? Array.from(new Set(
    employees.map((employee: any) => String(employee.department || '').trim()).filter(Boolean)
  )).sort() : [];
  const selectedTeamDepartment = departments.find((department: any) => department.id === teamForm.department_id);
  const orgDepartmentRows = activeTab === 'employees' ? [...departments]
    .filter((department: any) => {
      const teams = getTeamsForDepartment(department.id);
      const members = getDepartmentMemberCount(department.id);
      const query = orgSearchQuery.trim().toLowerCase();
      const matchesQuery = !query || [
        department.name,
        department.head_name,
        department.head_employee_id,
        `${members}`,
        `${teams.length}`,
      ].some((value) => String(value || '').toLowerCase().includes(query));
      const matchesFilter =
        orgFilter === 'all' ||
        (orgFilter === 'withTeams' ? teams.length > 0 : teams.length === 0);
      return matchesQuery && matchesFilter;
    })
    .sort((a: any, b: any) => {
      if (orgSortBy === 'employees') return getDepartmentMemberCount(b.id) - getDepartmentMemberCount(a.id);
      if (orgSortBy === 'teams') return getTeamsForDepartment(b.id).length - getTeamsForDepartment(a.id).length;
      return String(a.name || '').localeCompare(String(b.name || ''));
    }) : [];
  const teamDepartmentRows = activeTab === 'employees' ? [...departments]
    .filter((department: any) => {
      const query = teamDepartmentQuery.trim().toLowerCase();
      return !query || [
        department.name,
        department.head_name,
        department.head_employee_id,
      ].some((value) => String(value || '').toLowerCase().includes(query));
    })
    .sort((a: any, b: any) => {
      if (teamDepartmentSort === 'employees') return getDepartmentMemberCount(b.id) - getDepartmentMemberCount(a.id);
      if (teamDepartmentSort === 'teams') return getTeamsForDepartment(b.id).length - getTeamsForDepartment(a.id).length;
      return String(a.name || '').localeCompare(String(b.name || ''));
    }) : [];
  const departmentHeadRows = activeTab === 'employees' || showDepartmentModal ? sortEmployeesForSelector(filterEmployeesForSelector(departmentHeadQuery), departmentHeadSort) : [];
  const teamLeaderRows = activeTab === 'employees' || showTeamModal ? sortEmployeesForSelector(filterEmployeesForSelector(teamLeaderQuery, teamForm.department_id), teamLeaderSort) : [];
  const filteredEmployees = activeTab === 'employees' ? employees.filter((employee: any) => {
    const query = directorySearchQuery.trim().toLowerCase();
    const queryMatch = !query || [
      employee.name,
      employee.email,
      employee.mobile,
      employee.employee_id,
      employee.designation,
      employee.department,
    ].some((value) => String(value || '').toLowerCase().includes(query));
    const deptMatch = !directoryDeptFilter || String(employee.department || '').toLowerCase() === directoryDeptFilter.toLowerCase();
    const statusMatch =
      directoryStatusFilter === 'all' ||
      (directoryStatusFilter === 'blocked' ? !!employee.is_blocked : !employee.is_blocked);
    return queryMatch && deptMatch && statusMatch;
  }) : [];
  const getEmployeeDashboard = (employee: any) => {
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
      expenseCount: employeeExpenses.length,
      salaryAdvanced: employeeSalaryRequests
        .filter((item: any) => ['approved', 'disbursed'].includes(item.status))
        .reduce((sum: number, item: any) => sum + Number(item.disbursed_amount || item.advance_amount || 0), 0),
      salaryRequestCount: employeeSalaryRequests.length,
      voucherIssued: employeeVouchers.reduce((sum: number, item: any) => sum + Number(item.total || 0), 0),
      withdrawalAmount: employeeWithdrawals.reduce((sum: number, item: any) => sum + Number(item.amount || 0), 0),
      withdrawalCount: employeeWithdrawals.length,
    };
  };
  const updateDepartmentSumAssured = (department: string, value: string) => {
    const numeric = Number(value.replace(/[^0-9.]/g, '')) || 0;
    setGroupHealth((current: any) => ({
      ...(current || {}),
      program: {
        ...(current?.program || {}),
        department_sum_assured: {
          ...(current?.program?.department_sum_assured || {}),
          [department]: numeric,
        },
      },
    }));
  };
  const employerLogoUri = user?.company_logo_base64
    ? `data:${user.company_logo_type || 'image/png'};base64,${user.company_logo_base64}`
    : '';

  const money = (value: any) => `Rs. ${Number(value || 0).toLocaleString()}`;

  const getDetailValue = (record: any, ...keys: string[]) => {
    for (const key of keys) {
      const direct = record?.[key];
      const nested = record?.details?.[key];
      if (direct !== undefined && direct !== null && direct !== '') return direct;
      if (nested !== undefined && nested !== null && nested !== '') return nested;
    }
    return '-';
  };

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

  const reportStatus = (status: any) => (
    <View style={[s.reportStatusPill, { backgroundColor: getStatusStyle(status).bg }]}>
      <Text style={[s.reportStatusText, { color: getStatusStyle(status).text }]} numberOfLines={1}>
        {String(status || 'pending').toUpperCase()}
      </Text>
    </View>
  );

  const reportAction = (label: string, icon: any, color: string, onPress: () => void, testID?: string) => (
    <TouchableOpacity key={label} style={[s.reportTableButton, { backgroundColor: color }]} onPress={onPress} data-testid={testID}>
      <Ionicons name={icon} size={13} color="#fff" />
      <Text style={s.reportTableButtonText}>{label}</Text>
    </TouchableOpacity>
  );

  const tabs: { key: Tab; label: string; icon: string }[] = [
    { key: 'dashboard', label: 'Dashboard', icon: 'view-dashboard' },
    { key: 'employees', label: 'Employees', icon: 'account-group' },
    { key: 'kyc', label: 'KYC', icon: 'shield-check' },
    ...(productAccess.reimbursement ? [{ key: 'expenses' as Tab, label: 'Expenses', icon: 'receipt' }] : []),
    ...(productAccess.earlySalary ? [{ key: 'salary' as Tab, label: 'Early Salary', icon: 'cash-fast' }] : []),
    { key: 'withdrawals', label: 'Withdrawals', icon: 'bank-transfer-out' },
    { key: 'vouchers', label: 'Vouchers', icon: 'ticket-percent' },
    { key: 'group-health', label: 'Group Health', icon: 'hospital-building' },
    { key: 'reports', label: 'Reports', icon: 'chart-bar' },
    { key: 'settings', label: 'Settings', icon: 'cog' },
  ];

  const openTab = (tab: Tab) => {
    perfLog(`TAB_OPEN:${tab}`, 0);
    setActiveTab(tab);
  };

  const repaymentRowsForReport = getFilteredData(repaymentReport?.repayments || [], 'due_date');
  const repaymentSummaryForReport = {
    total_installments: repaymentRowsForReport.length,
    total_due: repaymentRowsForReport.reduce((sum: number, row: any) => sum + Number(row.due_amount || 0), 0),
    overdue: repaymentRowsForReport.filter((row: any) => row.status === 'overdue').length,
  };
  const activeTabState = tabLoadState[activeTab];

  return (
    <SafeAreaView style={[s.container, isMobile && { flexDirection: 'column' }]}>
      {/* MOBILE: top bar + scrollable tabs */}
      {isMobile ? (
        <View style={m.topWrap}>
          <View style={m.topRow}>
            {employerLogoUri ? (
              <Image source={{ uri: employerLogoUri }} style={m.logo} resizeMode="contain" />
            ) : (
              <View style={m.brandIcon}><MaterialCommunityIcons name="briefcase" size={17} color="#046A4D" /></View>
            )}
            <Text style={m.brandText} numberOfLines={1}>{user?.company_name || 'Employer'}</Text>
            <TouchableOpacity style={m.iconBtn} onPress={() => setShowAddEmployee(true)} accessibilityLabel="Add Employee">
              <Ionicons name="person-add-outline" size={19} color="#046A4D" />
            </TouchableOpacity>
            <TouchableOpacity style={[m.iconBtn, { borderColor: '#F5C9CE' }]} onPress={handleLogout} accessibilityLabel="Sign out">
              <Ionicons name="log-out-outline" size={19} color="#C62B3A" />
            </TouchableOpacity>
          </View>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={m.tabRow}>
            {tabs.map(t => (
              <TouchableOpacity key={t.key} style={[m.tab, activeTab === t.key && m.tabActive]} onPress={() => openTab(t.key)}>
                <MaterialCommunityIcons name={t.icon as any} size={16} color={activeTab === t.key ? '#fff' : '#3E5247'} />
                <Text style={[m.tabText, activeTab === t.key && m.tabTextActive]}>{t.label}</Text>
              </TouchableOpacity>
            ))}
          </ScrollView>
        </View>
      ) : null}

      {/* SIDEBAR */}
      {!isMobile && <View style={s.sidebar}>
        {employerLogoUri ? (
          <View style={s.sideBrandLogoOnly}>
            <Image source={{ uri: employerLogoUri }} style={s.sideBrandLogoFull} resizeMode="contain" />
          </View>
        ) : (
          <View style={s.sideBrand}>
            <View style={s.sideBrandIcon}>
              <MaterialCommunityIcons name="briefcase" size={20} color="#046A4D" />
            </View>
            <View>
              <Text style={s.sideTitle}>{user?.company_name || 'Employer'}</Text>
              <Text style={s.sideSub}>{user?.company_name || user?.name || 'Company Admin'}</Text>
            </View>
          </View>
        )}
        <Text style={s.menuLabel}>Navigation</Text>
        <ScrollView showsVerticalScrollIndicator={false} style={{ flex: 1 }}>
          {tabs.map(t => (
            <TouchableOpacity key={t.key} style={[s.menuItem, activeTab === t.key && s.menuItemActive]}
              onPress={() => openTab(t.key)} data-testid={`employer-menu-${t.key}`}>
              <MaterialCommunityIcons name={t.icon as any} size={20} color={activeTab === t.key ? '#046A4D' : '#566A5F'} />
              <Text style={[s.menuItemText, activeTab === t.key && s.menuItemTextActive]}>{t.label}</Text>
            </TouchableOpacity>
          ))}
        </ScrollView>
        <TouchableOpacity style={s.signoutBtn} onPress={handleLogout} data-testid="employer-logout-btn">
          <Ionicons name="log-out-outline" size={20} color="#C62B3A" />
          <Text style={s.signoutText}>Sign out</Text>
        </TouchableOpacity>
      </View>}

      {/* MAIN */}
      <View style={s.main}>
        {/* TOP BAR */}
        {!isMobile && <View style={s.topBar}>
          <View>
            <Text style={s.topBarTitle}>Welcome back, {user?.company_name || user?.name || 'Employer'}!</Text>
            <Text style={s.topBarSub}>Employer Dashboard</Text>
          </View>
          <View style={s.topBarActions}>
            <TouchableOpacity style={s.headerGhostBtn} onPress={() => setShowAddEmployee(true)}>
              <Ionicons name="person-add-outline" size={18} color="#046A4D" />
              <Text style={s.headerGhostText}>Add Employee</Text>
            </TouchableOpacity>
            <View style={s.headerAvatar}><Text style={s.headerAvatarText}>{(user?.name || 'E')[0]}</Text></View>
          </View>
        </View>}

      <ScrollView style={s.scroll} contentContainerStyle={[s.scrollInner, isMobile && { padding: 12, paddingBottom: 96 }]} showsVerticalScrollIndicator
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); void loadActiveTab(activeTab, { force: true }); }} />}>
        {!!loadError && (
          <View style={s.loadBanner}>
            <Ionicons name="warning-outline" size={18} color="#b45309" />
            <Text style={s.loadBannerText}>{loadError}</Text>
            <TouchableOpacity style={s.loadBannerAction} onPress={() => { setRefreshing(true); void loadActiveTab(activeTab, { force: true }); }}>
              <Text style={s.loadBannerActionText}>Retry</Text>
            </TouchableOpacity>
          </View>
        )}
        {activeTabState?.loading ? (
          <View style={s.loadBanner}>
            <ActivityIndicator size="small" color="#046A4D" />
            <Text style={s.loadBannerText}>Loading {activeTab.replace('-', ' ')}...</Text>
          </View>
        ) : null}
        {!!activeTabState?.error && activeTab !== 'dashboard' ? (
          <View style={s.loadBanner}>
            <Ionicons name="warning-outline" size={18} color="#b45309" />
            <Text style={s.loadBannerText}>{activeTabState.error}</Text>
            <TouchableOpacity style={s.loadBannerAction} onPress={() => { setRefreshing(true); void loadActiveTab(activeTab, { force: true }); }}>
              <Text style={s.loadBannerActionText}>Retry</Text>
            </TouchableOpacity>
          </View>
        ) : null}

        {/* ===== DASHBOARD ===== */}
        {activeTab === 'dashboard' && (
          <View>
            <View style={s.statsRow}>
              <View style={[s.statCard, { backgroundColor: '#E4F4EE' }]}>
                <MaterialCommunityIcons name="account-group" size={28} color="#046A4D" />
                <Text style={s.statNum}>{employeeCount}</Text>
                <Text style={s.statLabel}>Employees</Text>
              </View>
              <View style={[s.statCard, { backgroundColor: '#E8F0FF' }]}>
                <MaterialCommunityIcons name="clock-outline" size={28} color="#046A4D" />
                <Text style={s.statNum}>{pendingExpenses}</Text>
                <Text style={s.statLabel}>Pending Expenses</Text>
              </View>
              <View style={[s.statCard, { backgroundColor: '#F1F7F4' }]}>
                <MaterialCommunityIcons name="cash" size={28} color="#003D2B" />
                <Text style={s.statNum}>₹{(totalDisbursed / 1000).toFixed(0)}K</Text>
                <Text style={s.statLabel}>Disbursed</Text>
              </View>
            </View>
            <View style={s.statsRow}>
              <View style={[s.statCard, { backgroundColor: '#E4F4EE' }]}>
                <MaterialCommunityIcons name="ticket-percent" size={28} color="#046A4D" />
                <Text style={s.statNum}>{voucherCount}</Text>
                <Text style={s.statLabel}>Vouchers</Text>
              </View>
              <View style={[s.statCard, { backgroundColor: '#E4F4EE' }]}>
                <MaterialCommunityIcons name="cash-fast" size={28} color="#046A4D" />
                <Text style={s.statNum}>{pendingSalary}</Text>
                <Text style={s.statLabel}>Salary Requests</Text>
              </View>
            </View>

            <View style={s.dashboardGrid}>
              <View style={[s.panel, s.panelWide]}>
                <View style={s.panelHeader}>
                  <Text style={s.sectionTitle}>Early Salary Overview</Text>
                  <View style={s.monthPill}><Text style={s.monthPillText}>This Month</Text></View>
                </View>
                <View style={s.chartBox}>
                  {[24, 42, 38, 55, 70, 60, 83, 72, 90].map((height, index) => (
                    <View key={index} style={s.chartColumn}>
                      <View style={[s.chartBar, { height }]} />
                      <View style={s.chartDot} />
                    </View>
                  ))}
                </View>
              </View>

              <View style={s.panel}>
                <View style={s.panelHeader}>
                  <Text style={s.sectionTitle}>Recent Employees</Text>
                  <TouchableOpacity onPress={() => openTab('employees')}><Text style={s.viewAllText}>View All</Text></TouchableOpacity>
                </View>
                {recentEmployees.map(emp => (
                  <TouchableOpacity key={emp.id || emp.employee_id} style={s.compactRow} onPress={() => { setSelectedEmployee(emp); setShowEmployeeDetail(true); }}>
                    <View style={s.avatar}><Text style={s.avatarText}>{(emp.name || 'E')[0]}</Text></View>
                    <View style={{ flex: 1 }}>
                      <Text style={s.cardTitle} numberOfLines={1}>{emp.name || 'Unknown'}</Text>
                      <Text style={s.cardSub}>{emp.designation || emp.department || emp.email || '-'}</Text>
                    </View>
                    <View style={[s.activePill, emp.is_blocked && { backgroundColor: '#FBE9EB' }]}>
                      <Text style={[s.activePillText, emp.is_blocked && { color: '#C62B3A' }]}>{emp.is_blocked ? 'Blocked' : 'Active'}</Text>
                    </View>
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
                <View style={s.limitRow}>
                  <Text style={s.cardSub}>Pending Salary Requests</Text>
                  <Text style={s.cardAmount}>{pendingSalary}</Text>
                </View>
              </View>

              <View style={[s.panel, s.panelWide]}>
                <View style={s.panelHeader}>
                  <Text style={s.sectionTitle}>Recent Transactions</Text>
                  <TouchableOpacity onPress={() => openTab('salary')}><Text style={s.viewAllText}>View All</Text></TouchableOpacity>
                </View>
                {recentActivity.map(req => (
                  <View key={req.id} style={s.compactRow}>
                    <View style={[s.transactionIcon, { backgroundColor: req.status === 'disbursed' ? '#E4F4EE' : '#FAF1DF' }]}>
                      <MaterialCommunityIcons name={req.status === 'disbursed' ? 'arrow-up' : 'clock-outline'} size={18} color={req.status === 'disbursed' ? '#0A7F55' : '#B87333'} />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={s.cardTitle}>{req.employee_name || req.employee_id || 'Employee'}</Text>
                      <Text style={s.cardSub}>Early Salary Request</Text>
                    </View>
                    <Text style={s.cardAmount}>Rs. {(req.advance_amount || 0).toLocaleString()}</Text>
                    <View style={[s.activePill, req.status !== 'disbursed' && { backgroundColor: '#FAF1DF' }]}>
                      <Text style={[s.activePillText, req.status !== 'disbursed' && { color: '#B87333' }]}>{req.status || 'Pending'}</Text>
                    </View>
                  </View>
                ))}
              </View>
            </View>

            {/* Quick Actions */}
            <Text style={s.sectionTitle}>Quick Actions</Text>
            <View style={s.actionsRow}>
              <TouchableOpacity style={s.actionBtn} onPress={() => { setShowAddEmployee(true); }} data-testid="quick-add-employee">
                <Ionicons name="person-add" size={22} color="#046A4D" />
                <Text style={s.actionText}>Add Employee</Text>
              </TouchableOpacity>
              <TouchableOpacity style={s.actionBtn} onPress={() => { void loadEmployeesTab(); setShowCreateVoucher(true); }} data-testid="quick-create-voucher">
                <Ionicons name="gift" size={22} color="#046A4D" />
                <Text style={s.actionText}>Issue Voucher</Text>
              </TouchableOpacity>
              {productAccess.reimbursement && (
                <TouchableOpacity style={s.actionBtn} onPress={() => openTab('expenses')} data-testid="quick-expenses">
                  <Ionicons name="checkmark-circle" size={22} color="#046A4D" />
                  <Text style={s.actionText}>Approve Expenses</Text>
                </TouchableOpacity>
              )}
            </View>
          </View>
        )}

        {/* ===== EMPLOYEES ===== */}
        {activeTab === 'employees' && (
          <View>
            <View style={s.workflowHero}>
              <View>
                <Text style={s.workflowLabel}>Employee Hub</Text>
                <Text style={s.workflowTitle}>Onboard, score, block and maintain employee records</Text>
              </View>
              <View style={s.workflowSteps}>
                {['Add', 'Verify', 'Score', 'Manage'].map(step => <Text key={step} style={s.workflowStep}>{step}</Text>)}
              </View>
            </View>
            <View style={s.metricStrip}>
              <View style={s.metricItem}><Text style={s.metricValue}>{employees.length}</Text><Text style={s.metricLabel}>Employees</Text></View>
              <View style={s.metricItem}><Text style={s.metricValue}>{blockedEmployeeCount}</Text><Text style={s.metricLabel}>Blocked</Text></View>
              <View style={s.metricItem}><Text style={s.metricValue}>{employees.filter(e => Number(e.monthly_salary || 0) > 0).length}</Text><Text style={s.metricLabel}>Salary Ready</Text></View>
              <View style={s.metricItem}><Text style={s.metricValue}>{unmappedEmployeeCount}</Text><Text style={s.metricLabel}>Mapping Required</Text></View>
            </View>
            <View style={s.orgPanel}>
              <View style={s.orgPanelHeader}>
                <View>
                  <Text style={s.sectionTitle}>Departments & Teams</Text>
                  <Text style={s.orgHint}>Build departments first, then add teams under them. Claims route to team leader first, otherwise department head.</Text>
                </View>
                <View style={s.orgActions}>
                  <TouchableOpacity style={s.templateBtn} onPress={() => openDepartmentModal()}>
                    <Ionicons name="business-outline" size={16} color="#046A4D" />
                    <Text style={s.templateBtnText}>Department</Text>
                  </TouchableOpacity>
                  <TouchableOpacity style={[s.addBtn, departments.length === 0 && { opacity: 0.55 }]} disabled={departments.length === 0} onPress={() => openTeamModal()}>
                    <Ionicons name="people-outline" size={16} color="#fff" />
                    <Text style={s.addBtnText}>Team</Text>
                  </TouchableOpacity>
                </View>
              </View>
              <View style={s.orgToolbar}>
                <View style={s.orgSearchBox}>
                  <Ionicons name="search-outline" size={18} color="#566A5F" />
                  <TextInput
                    style={s.orgSearchInput}
                    placeholder="Filter department, head, employee count"
                    placeholderTextColor="#8FA39A"
                    value={orgSearchQuery}
                    onChangeText={setOrgSearchQuery}
                  />
                </View>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.orgToolbarChips}>
                  {[
                    { key: 'all', label: 'All' },
                    { key: 'withTeams', label: 'Has teams' },
                    { key: 'withoutTeams', label: 'No teams' },
                  ].map((option) => (
                    <TouchableOpacity key={option.key} style={[s.filterChip, orgFilter === option.key && s.filterChipActive]} onPress={() => setOrgFilter(option.key as any)}>
                      <Text style={[s.filterChipText, orgFilter === option.key && s.filterChipTextActive]}>{option.label}</Text>
                    </TouchableOpacity>
                  ))}
                  {[
                    { key: 'name', label: 'Sort name' },
                    { key: 'employees', label: 'Sort employees' },
                    { key: 'teams', label: 'Sort teams' },
                  ].map((option) => (
                    <TouchableOpacity key={option.key} style={[s.filterChip, orgSortBy === option.key && s.filterChipActive]} onPress={() => setOrgSortBy(option.key as any)}>
                      <Text style={[s.filterChipText, orgSortBy === option.key && s.filterChipTextActive]}>{option.label}</Text>
                    </TouchableOpacity>
                  ))}
                </ScrollView>
              </View>
              {departments.length === 0 ? (
                <View style={s.orgEmpty}>
                  <Text style={s.emptyText}>Create a department and assign its head from existing employees before adding mapped employees.</Text>
                </View>
              ) : orgDepartmentRows.length === 0 ? (
                <View style={s.orgEmpty}>
                  <Text style={s.emptyText}>No departments match the current filter.</Text>
                </View>
              ) : (
                <View style={s.orgGrid}>
                  {orgDepartmentRows.map((department: any) => {
                    const teams = getTeamsForDepartment(department.id);
                    const departmentMembers = getDepartmentMemberCount(department.id);
                    return (
                      <View key={department.id} style={s.orgCard}>
                        <View style={s.orgCardTop}>
                          <View style={{ flex: 1 }}>
                            <Text style={s.orgCardTitle}>{department.name}</Text>
                            <Text style={s.orgCardMeta}>Head: {department.head_name || department.head_employee_id}</Text>
                            <Text style={s.orgCardMeta}>{departmentMembers} employees | {teams.length} teams</Text>
                          </View>
                          <View style={s.orgCardActions}>
                            <TouchableOpacity style={s.iconActionLight} onPress={() => openDepartmentModal(department)}>
                              <Ionicons name="create-outline" size={16} color="#046A4D" />
                            </TouchableOpacity>
                            <TouchableOpacity style={s.iconActionLight} onPress={() => openTeamModal(null, department.id)}>
                              <Ionicons name="people-outline" size={16} color="#046A4D" />
                            </TouchableOpacity>
                            <TouchableOpacity style={s.iconActionDangerLight} onPress={() => handleDeleteDepartment(department)}>
                              <Ionicons name="archive-outline" size={16} color="#C62B3A" />
                            </TouchableOpacity>
                          </View>
                        </View>
                        {teams.length > 0 ? (
                          teams.map((team: any) => (
                            <View key={team.id} style={s.teamRow}>
                              <View style={{ flex: 1 }}>
                                <Text style={s.teamName}>{team.name}</Text>
                                <Text style={s.orgCardMeta}>Leader: {team.leader_name || team.leader_employee_id} | {team.member_count || getTeamMemberCount(team.id)} members</Text>
                              </View>
                              <View style={s.teamInlineActions}>
                                <TouchableOpacity style={s.iconActionLight} onPress={() => openTeamModal(team)}>
                                  <Ionicons name="create-outline" size={15} color="#046A4D" />
                                </TouchableOpacity>
                                <TouchableOpacity style={s.iconActionDangerLight} onPress={() => handleDeleteTeam(team)}>
                                  <Ionicons name="archive-outline" size={15} color="#C62B3A" />
                                </TouchableOpacity>
                              </View>
                            </View>
                          ))
                        ) : (
                          <View style={s.orgEmptySmall}>
                            <Text style={s.orgEmptySmallText}>No teams yet. Employees can still route to the department head.</Text>
                          </View>
                        )}
                        <TouchableOpacity style={s.teamAddBtn} onPress={() => openTeamModal(null, department.id)}>
                          <Ionicons name="add" size={14} color="#046A4D" />
                          <Text style={s.teamAddText}>Add team</Text>
                        </TouchableOpacity>
                      </View>
                    );
                  })}
                </View>
              )}
            </View>
            <View style={s.sectionHeader}>
              <Text style={s.sectionTitle}>Employees ({employees.length})</Text>
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <TouchableOpacity style={s.templateBtn} onPress={handleDownloadTemplate}>
                  <Ionicons name="download" size={16} color="#046A4D" />
                  <Text style={s.templateBtnText}>Template</Text>
                </TouchableOpacity>
                
                <TouchableOpacity style={s.uploadBtn} onPress={handleBulkUpload}>
                  <Ionicons name="cloud-upload" size={16} color="#0A8F63" />
                  <Text style={s.uploadBtnText}>Bulk Upload</Text>
                </TouchableOpacity>
                
                <TouchableOpacity style={s.addBtn} onPress={() => setShowAddEmployee(true)} data-testid="add-employee-btn">
                  <Ionicons name="add" size={20} color="#fff" />
                  <Text style={s.addBtnText}>Add Employee</Text>
                </TouchableOpacity>
              </View>
            </View>
            <View style={s.directoryFilters}>
              <View style={s.directorySearchBox}>
                <Ionicons name="search-outline" size={18} color="#566A5F" />
                <TextInput
                  style={s.directorySearchInput}
                  placeholder="Search employee, ID, email, mobile, role"
                  placeholderTextColor="#8FA39A"
                  value={directorySearchQuery}
                  onChangeText={setDirectorySearchQuery}
                />
              </View>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.filterChipRow}>
                {['all', 'active', 'blocked'].map(status => (
                  <TouchableOpacity
                    key={status}
                    style={[s.filterChip, directoryStatusFilter === status && s.filterChipActive]}
                    onPress={() => setDirectoryStatusFilter(status as 'all' | 'active' | 'blocked')}
                  >
                    <Text style={[s.filterChipText, directoryStatusFilter === status && s.filterChipTextActive]}>{status}</Text>
                  </TouchableOpacity>
                ))}
                <TouchableOpacity style={[s.filterChip, !directoryDeptFilter && s.filterChipActive]} onPress={() => setDirectoryDeptFilter('')}>
                  <Text style={[s.filterChipText, !directoryDeptFilter && s.filterChipTextActive]}>all departments</Text>
                </TouchableOpacity>
                {directoryDepartments.map(department => (
                  <TouchableOpacity
                    key={department}
                    style={[s.filterChip, directoryDeptFilter === department && s.filterChipActive]}
                    onPress={() => setDirectoryDeptFilter(department)}
                  >
                    <Text style={[s.filterChipText, directoryDeptFilter === department && s.filterChipTextActive]}>{department}</Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>
            </View>
            {employees.length === 0 ? (
              <View style={s.empty}><MaterialCommunityIcons name="account-off" size={48} color="#8FA39A" /><Text style={s.emptyText}>No employees yet</Text></View>
            ) : filteredEmployees.length === 0 ? (
              <View style={s.empty}><MaterialCommunityIcons name="account-search-outline" size={48} color="#8FA39A" /><Text style={s.emptyText}>No matching employees</Text></View>
            ) : (
              <ScrollView horizontal showsHorizontalScrollIndicator={false} style={s.directoryTableScroll}>
                <View style={s.directoryTable}>
                  <View style={[s.directoryTableRow, s.directoryTableHeader]}>
                    <Text style={[s.directoryHeaderCell, { width: 190 }]}>Employee</Text>
                    <Text style={[s.directoryHeaderCell, { width: 220 }]}>Contact</Text>
                    <Text style={[s.directoryHeaderCell, { width: 160 }]}>Role</Text>
                    <Text style={[s.directoryHeaderCell, { width: 210 }]}>Mapping</Text>
                    <Text style={[s.directoryHeaderCell, { width: 130 }]}>Salary</Text>
                    <Text style={[s.directoryHeaderCell, { width: 120 }]}>Score</Text>
                    <Text style={[s.directoryHeaderCell, { width: 120 }]}>Status</Text>
                    <Text style={[s.directoryHeaderCell, { width: 180 }]}>Actions</Text>
                  </View>
                  {filteredEmployees.map(emp => {
                    const score = calculateEmployeeScore(emp);
                    return (
                      <View key={emp.id} style={[s.directoryTableRow, emp.is_blocked && s.directoryBlockedRow]} data-testid={`employee-row-${emp.id}`}>
                        <TouchableOpacity style={[s.directoryCell, { width: 190 }]} onPress={() => { setSelectedEmployee(emp); setShowEmployeeDetail(true); }} activeOpacity={0.7}>
                          <Text style={s.directoryPrimary} numberOfLines={1}>{emp.name || 'Unknown'}</Text>
                          <Text style={s.directoryMuted} numberOfLines={1}>{emp.employee_id || emp.id || '-'}</Text>
                        </TouchableOpacity>
                        <View style={[s.directoryCell, { width: 220 }]}>
                          <Text style={s.directoryText} numberOfLines={1}>{emp.email || '-'}</Text>
                          <Text style={s.directoryMuted} numberOfLines={1}>{emp.mobile || '-'}</Text>
                        </View>
                        <View style={[s.directoryCell, { width: 160 }]}>
                          <Text style={s.directoryText} numberOfLines={1}>{emp.designation || '-'}</Text>
                          <Text style={s.directoryMuted} numberOfLines={1}>{emp.department || '-'}</Text>
                        </View>
                        <View style={[s.directoryCell, { width: 210 }]}>
                          <Text style={s.directoryText} numberOfLines={1}>{emp.team_name || (emp.team_id ? 'Team mapped' : 'Department route')}</Text>
                          <Text style={s.directoryMuted} numberOfLines={1}>{emp.supervisor_name ? `Supervisor: ${emp.supervisor_name}` : 'Mapping required'}</Text>
                        </View>
                        <Text style={[s.directoryText, s.directoryCell, { width: 130 }]}>₹{Number(emp.monthly_salary || 0).toLocaleString()}</Text>
                        <View style={[s.directoryCell, { width: 120 }]}>
                          <Text style={s.directoryText}>{score.score}/100</Text>
                          <Text style={s.directoryMuted}>{score.label}</Text>
                        </View>
                        <View style={[s.directoryCell, { width: 120 }]}>
                          <Text style={[s.directoryStatus, emp.is_blocked ? s.directoryStatusBlocked : s.directoryStatusActive]}>{emp.is_blocked ? 'Blocked' : 'Active'}</Text>
                        </View>
                        <View style={[s.directoryActions, { width: 180 }]}>
                          <TouchableOpacity style={[s.iconAction, { backgroundColor: '#0A8F63' }]} onPress={() => { setEditingEmployee({ ...emp, original_employee_id: emp.employee_id, original_department_id: emp.department_id, original_team_id: emp.team_id || '', password: '' }); setShowEditEmployee(true); }}>
                            <Ionicons name="create" size={16} color="#fff" />
                          </TouchableOpacity>
                          <TouchableOpacity style={[s.iconAction, { backgroundColor: emp.is_blocked ? '#046A4D' : '#B45F06' }]} onPress={() => handleToggleBlockEmployee(emp)}>
                            <Ionicons name={emp.is_blocked ? 'lock-open-outline' : 'ban-outline'} size={16} color="#fff" />
                          </TouchableOpacity>
                          <TouchableOpacity style={[s.iconAction, { backgroundColor: '#C62B3A' }]} onPress={() => handleDeleteEmployee(emp.id)}>
                            <Ionicons name="trash" size={16} color="#fff" />
                          </TouchableOpacity>
                        </View>
                      </View>
                    );
                  })}
                </View>
              </ScrollView>
            )}
            {false && employees.map(emp => {
              const score = calculateEmployeeScore(emp);
              return (
              <View key={emp.id} style={[s.card, emp.is_blocked && s.blockedCard]} data-testid={`employee-card-${emp.id}`}>
                <TouchableOpacity 
                  style={s.cardRow}
                  onPress={() => { setSelectedEmployee(emp); setShowEmployeeDetail(true); }}
                  activeOpacity={0.7}
                >
                  <View style={s.avatar}><Text style={s.avatarText}>{(emp.name || 'E')[0]}</Text></View>
                  <View style={{ flex: 1 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <Text style={s.cardTitle}>{emp.name || 'Unknown'}</Text>
                      {emp.is_blocked && <Text style={s.blockedBadge}>BLOCKED</Text>}
                    </View>
                    <Text style={s.cardSub}>{emp.email || '-'} | {emp.mobile || '-'}</Text>
                    <Text style={s.cardMeta}>
                      {emp.designation ? `${emp.designation} | ` : ''}{emp.department || ''}{emp.monthly_salary ? ` | ₹${emp.monthly_salary.toLocaleString()}` : ''}
                    </Text>
                    <Text style={s.cardMeta}>Score: {score.score}/100 | {score.label} | CIBIL: {emp.cibil_score || 650}</Text>
                  </View>
                  <Ionicons name="chevron-forward" size={20} color="#8FA39A" />
                </TouchableOpacity>
                <View style={s.cardActions}>
                  <TouchableOpacity 
                    style={[s.actionSmall, { backgroundColor: '#0A8F63' }]}
                    onPress={() => { setEditingEmployee(emp); setShowEditEmployee(true); }}
                  >
                    <Ionicons name="create" size={16} color="#fff" />
                    <Text style={{ fontFamily: FONT.regular, color: '#fff', fontSize: 12, marginLeft: 4 }}>Edit</Text>
                  </TouchableOpacity>
                  <TouchableOpacity 
                    style={[s.actionSmall, { backgroundColor: emp.is_blocked ? '#046A4D' : '#B45F06' }]}
                    onPress={() => handleToggleBlockEmployee(emp)}
                  >
                    <Ionicons name={emp.is_blocked ? 'lock-open-outline' : 'ban-outline'} size={16} color="#fff" />
                    <Text style={{ fontFamily: FONT.regular, color: '#fff', fontSize: 12, marginLeft: 4 }}>{emp.is_blocked ? 'Unblock' : 'Block'}</Text>
                  </TouchableOpacity>
                  <TouchableOpacity 
                    style={[s.actionSmall, { backgroundColor: '#C62B3A' }]}
                    onPress={() => handleDeleteEmployee(emp.id)}
                  >
                    <Ionicons name="trash" size={16} color="#fff" />
                    <Text style={{ fontFamily: FONT.regular, color: '#fff', fontSize: 12, marginLeft: 4 }}>Delete</Text>
                  </TouchableOpacity>
                </View>
              </View>
            );})}
          </View>
        )}

        {/* ===== EXPENSES ===== */}
        {activeTab === 'expenses' && productAccess.reimbursement && (
          <View>
            <View style={s.workflowHero}>
              <View>
                <Text style={s.workflowLabel}>Expense Approval Flow</Text>
                <Text style={s.workflowTitle}>Check claim details, receipts and wallet payout state</Text>
              </View>
              <View style={s.workflowSteps}>
                {['Claim', 'Receipt', 'Approve', 'Credit'].map(step => <Text key={step} style={s.workflowStep}>{step}</Text>)}
              </View>
            </View>
            <View style={s.metricStrip}>
              <View style={s.metricItem}><Text style={s.metricValue}>{expenses.length}</Text><Text style={s.metricLabel}>Claims</Text></View>
              <View style={s.metricItem}><Text style={s.metricValue}>{pendingExpenses}</Text><Text style={s.metricLabel}>Pending</Text></View>
              <View style={s.metricItem}><Text style={s.metricValue}>Rs. {expenseApprovedAmount.toLocaleString()}</Text><Text style={s.metricLabel}>Approved</Text></View>
            </View>
            <Text style={s.sectionTitle}>Expense Requests ({expenses.length})</Text>
            {expenses.length > 0 && (
              <ScrollView horizontal showsHorizontalScrollIndicator style={s.reportTableScroll}>
                <View style={[s.reportTable, { minWidth: 1640 }]}>
                  <View style={[s.reportTableRow, s.reportTableHeader]}>
                    {[
                      ['Status', 130], ['Employee', 150], ['Category', 125], ['Description', 150], ['Amount', 105],
                      ['Claim No.', 120], ['Client', 130], ['Vendor/Venue', 145], ['Invoice', 105], ['Expense Date', 115],
                      ['Item/Purpose', 180], ['Receipt', 105], ['Wallet', 120], ['Actions', 150],
                    ].map(([label, width]: any) => reportHeaderCell(label, width))}
                  </View>
                  {expenses.map((exp: any) => {
                    const status = String(exp.status || '').toLowerCase();
                    const actions = [];
                    if (status === 'pending' || status === 'pending_employer' || status === 'pending_supervisor') {
                      actions.push(reportAction('Approve', 'checkmark', '#046A4D', () => handleExpenseAction(exp.id, 'approved'), `approve-expense-${exp.id}`));
                      actions.push(reportAction('Reject', 'close', '#C62B3A', () => handleExpenseAction(exp.id, 'rejected'), `reject-expense-${exp.id}`));
                    }
                    if (status === 'approved' && firstGeneratedDocument(exp)) {
                      actions.push(reportAction('View', 'eye-outline', '#046A4D', () => handleDocumentAction(exp, 'view')));
                      actions.push(reportAction('Download', 'download-outline', '#046A4D', () => handleDocumentAction(exp, 'download')));
                      actions.push(reportAction('Mail', 'mail-outline', '#3E5247', () => handleDocumentAction(exp, 'email')));
                    }
                    return (
                      <View key={exp.id} style={s.reportTableRow}>
                        {reportCell(reportStatus(exp.status), 130)}
                        {reportCell(exp.employee_name || 'Unknown', 150)}
                        {reportCell(exp.category || '-', 125)}
                        {reportCell(exp.description || '-', 150)}
                        {reportCell(money(exp.amount), 105)}
                        {reportCell(exp.claim_number || '-', 120)}
                        {reportCell(getDetailValue(exp, 'client_name', 'client'), 130)}
                        {reportCell(getDetailValue(exp, 'venue_vendor', 'vendor', 'vendor_name'), 145)}
                        {reportCell(getDetailValue(exp, 'invoice_number', 'invoice_no'), 105)}
                        {reportCell(exp.expense_date || exp.date || '-', 115)}
                        {reportCell(
                          <View>
                            <Text style={s.reportTableText} numberOfLines={1}>{getDetailValue(exp, 'item_type', 'meeting_purpose')}</Text>
                            <Text style={s.reportTableMuted} numberOfLines={1}>{getDetailValue(exp, 'attendees', 'department_use_case', 'department')}</Text>
                          </View>,
                          180
                        )}
                        {reportCell(exp.receipt?.name || exp.receipt?.url || exp.receipt?.uri ? 'Attached' : 'Not attached', 105)}
                        {reportCell(exp.payout_status || 'not_credited', 120)}
                        {reportCell(actions.length ? <View style={s.reportActionWrap}>{actions}</View> : '-', 150)}
                      </View>
                    );
                  })}
                </View>
              </ScrollView>
            )}
            {expenses.length === 0 ? (
              <View style={s.empty}><MaterialCommunityIcons name="receipt" size={48} color="#8FA39A" /><Text style={s.emptyText}>No expense requests</Text></View>
            ) : false && expenses.map(exp => (
              <View key={exp.id} style={s.card}>
                <View style={s.cardRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={s.cardTitle}>{exp.employee_name || 'Unknown'}</Text>
                    <Text style={s.cardSub}>{exp.category} - {exp.description}</Text>
                    {exp.claim_number ? <Text style={s.cardMeta}>Claim: {exp.claim_number}</Text> : null}
                    {exp.expense_date ? <Text style={s.cardMeta}>Expense Date: {exp.expense_date}</Text> : null}
                    {exp.details && Object.keys(exp.details).length > 0 && (
                      <Text style={s.cardMeta}>
                        {Object.entries(exp.details).filter(([, value]) => value).slice(0, 4).map(([key, value]) => `${key.replace(/_/g, ' ')}: ${value}`).join(' | ')}
                      </Text>
                    )}
                    <Text style={s.cardMeta}>Receipt: {exp.receipt?.name || exp.receipt?.url || exp.receipt?.uri ? 'Attached' : 'Not attached'} | Wallet: {exp.payout_status || 'not_credited'}</Text>
                    {exp.approver_remarks ? <Text style={s.cardMeta}>Remarks: {exp.approver_remarks}</Text> : null}
                    <Text style={s.cardAmount}>₹{(exp.amount || 0).toLocaleString()}</Text>
                  </View>
                  <View style={[s.badge, { backgroundColor: getStatusStyle(exp.status).bg }]}>
                    <Text style={[s.badgeText, { color: getStatusStyle(exp.status).text }]}>{exp.status?.toUpperCase()}</Text>
                  </View>
                </View>
                {(exp.status === 'pending' || exp.status === 'pending_employer') && (
                  <View style={s.actionRow}>
                    <TouchableOpacity style={[s.actionSmall, { backgroundColor: '#046A4D' }]}
                      onPress={() => handleExpenseAction(exp.id, 'approved')} data-testid={`approve-expense-${exp.id}`}>
                      <Ionicons name="checkmark" size={16} color="#fff" /><Text style={s.actionSmallText}>Approve</Text>
                    </TouchableOpacity>
                    <TouchableOpacity style={[s.actionSmall, { backgroundColor: '#C62B3A' }]}
                      onPress={() => handleExpenseAction(exp.id, 'rejected')} data-testid={`reject-expense-${exp.id}`}>
                      <Ionicons name="close" size={16} color="#fff" /><Text style={s.actionSmallText}>Reject</Text>
                    </TouchableOpacity>
                  </View>
                )}
                {exp.status === 'approved' && firstGeneratedDocument(exp) && (
                  <View style={s.actionRow}>
                    <TouchableOpacity style={[s.actionSmall, { backgroundColor: '#046A4D' }]} onPress={() => handleDocumentAction(exp, 'view')}>
                      <Ionicons name="eye-outline" size={16} color="#fff" /><Text style={s.actionSmallText}>View Advice</Text>
                    </TouchableOpacity>
                    <TouchableOpacity style={[s.actionSmall, { backgroundColor: '#046A4D' }]} onPress={() => handleDocumentAction(exp, 'download')}>
                      <Ionicons name="download-outline" size={16} color="#fff" /><Text style={s.actionSmallText}>Download</Text>
                    </TouchableOpacity>
                    <TouchableOpacity style={[s.actionSmall, { backgroundColor: '#3E5247' }]} onPress={() => handleDocumentAction(exp, 'email')}>
                      <Ionicons name="mail-outline" size={16} color="#fff" /><Text style={s.actionSmallText}>Send Mail</Text>
                    </TouchableOpacity>
                  </View>
                )}
              </View>
            ))}
          </View>
        )}

        {/* ===== EARLY SALARY ===== */}
        {activeTab === 'salary' && productAccess.earlySalary && (
          <View>
            <View style={s.workflowHero}>
              <View>
                <Text style={s.workflowLabel}>Early Salary Review</Text>
                <Text style={s.workflowTitle}>Approve valid requests and monitor repayment obligations</Text>
              </View>
              <View style={s.workflowSteps}>
                {['Apply', 'HR Review', 'Admin Pay', 'Repay'].map(step => <Text key={step} style={s.workflowStep}>{step}</Text>)}
              </View>
            </View>
            <View style={s.metricStrip}>
              <View style={s.metricItem}><Text style={s.metricValue}>{pendingSalary}</Text><Text style={s.metricLabel}>Action Queue</Text></View>
              <View style={s.metricItem}><Text style={s.metricValue}>{salaryApprovedCount}</Text><Text style={s.metricLabel}>Admin Ready</Text></View>
              <View style={s.metricItem}><Text style={s.metricValue}>Rs. {totalDisbursed.toLocaleString()}</Text><Text style={s.metricLabel}>Disbursed</Text></View>
            </View>
            <Text style={s.sectionTitle}>Early Salary Requests ({salaryRequests.length})</Text>
            {salaryRequests.length > 0 && (
              <ScrollView horizontal showsHorizontalScrollIndicator style={s.reportTableScroll}>
                <View style={[s.reportTable, { minWidth: 1500 }]}>
                  <View style={[s.reportTableRow, s.reportTableHeader]}>
                    {[
                      ['Status', 110], ['Employee', 155], ['Advance', 110], ['Fees', 120], ['Net Amount', 115],
                      ['EMI', 105], ['Months', 90], ['Repayment', 120], ['Next Due', 125], ['Total Repay', 125],
                      ['ROI/Interest', 140], ['Request Date', 115], ['Actions', 190],
                    ].map(([label, width]: any) => reportHeaderCell(label, width))}
                  </View>
                  {salaryRequests.map((req: any) => {
                    const platformFee = Number(req.platform_fee || 0);
                    const processingFee = Number(req.processing_fee || 0);
                    const totalFee = platformFee + processingFee;
                    const actions = [
                      reportAction('Schedule', 'calendar-outline', '#046A4D', () => setSelectedScheduleRequest(req)),
                    ];
                    if (req.status === 'pending') {
                      actions.push(reportAction('Approve', 'checkmark', '#046A4D', () => handleSalaryAction(req.id, 'approved'), `approve-salary-${req.id}`));
                      actions.push(reportAction('Reject', 'close', '#C62B3A', () => handleSalaryAction(req.id, 'rejected'), `reject-salary-${req.id}`));
                    }
                    if (req.status === 'disbursed' && firstGeneratedDocument(req)) {
                      actions.push(reportAction('View', 'eye-outline', '#046A4D', () => handleDocumentAction(req, 'view')));
                      actions.push(reportAction('Download', 'download-outline', '#046A4D', () => handleDocumentAction(req, 'download')));
                      actions.push(reportAction('Mail', 'mail-outline', '#3E5247', () => handleDocumentAction(req, 'email')));
                    }
                    return (
                      <View key={req.id} style={s.reportTableRow}>
                        {reportCell(reportStatus(req.status), 110)}
                        {reportCell(req.employee_name || req.employee_id || '-', 155)}
                        {reportCell(money(req.advance_amount), 110)}
                        {reportCell(money(totalFee), 120)}
                        {reportCell(money(req.disbursed_amount), 115)}
                        {reportCell(money(req.installment_amount), 105)}
                        {reportCell(req.repayment_months === 1 ? 'Next salary' : `${req.repayment_months || 1}`, 90)}
                        {reportCell(String(req.repayment_status || 'pending').toUpperCase(), 120)}
                        {reportCell(
                          <View>
                            <Text style={s.reportTableText}>{req.next_due_date || '-'}</Text>
                            <Text style={s.reportTableMuted}>{money(req.next_due_amount)}</Text>
                          </View>,
                          125
                        )}
                        {reportCell(money((req.total_repayment_amount || req.repayment_total_amount) || req.advance_amount), 125)}
                        {reportCell(
                          <View>
                            <Text style={s.reportTableText}>{req.annual_roi_percentage || 0}% annual</Text>
                            <Text style={s.reportTableMuted}>{money(req.interest_amount)}</Text>
                          </View>,
                          140
                        )}
                        {reportCell(req.request_date ? new Date(req.request_date).toLocaleDateString() : '-', 115)}
                        {reportCell(<View style={s.reportActionWrap}>{actions}</View>, 190)}
                      </View>
                    );
                  })}
                </View>
              </ScrollView>
            )}
            {salaryRequests.length === 0 ? (
              <View style={s.empty}><MaterialCommunityIcons name="cash-fast" size={48} color="#8FA39A" /><Text style={s.emptyText}>No salary requests</Text></View>
            ) : false && salaryRequests.map(req => (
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
                    <Text style={s.cardAmount}>₹{(req.advance_amount || 0).toLocaleString()}</Text>
                    <Text style={s.cardSub}>{primaryFeeLabel}: ₹{primaryFee.toLocaleString()} | Total Fees: ₹{totalFee.toLocaleString()} | Net: ₹{(req.disbursed_amount || 0).toLocaleString()}</Text>
                    <Text style={s.cardMeta}>Repayment: {req.repayment_months === 1 ? 'Next Salary' : `${req.repayment_months || 1} Months`} | EMI: Rs. {(req.installment_amount || 0).toLocaleString()}</Text>
                    <Text style={s.cardMeta}>Repayment Status: {(req.repayment_status || 'pending').toUpperCase()} | Next Due: {req.next_due_date || '-'}</Text>
                    <Text style={s.cardMeta}>{(req.repayment_months || 1) === 1 ? `Platform Fee: Rs. ${req.platform_fee || 0}` : `Processing Fee: Rs. ${req.processing_fee || 0}`} | Total Repayment: Rs. {((req.total_repayment_amount || req.repayment_total_amount) || req.advance_amount || 0).toLocaleString()}</Text>
                    {(req.repayment_months || 1) > 1 && (
                      <Text style={s.cardMeta}>ROI: {req.annual_roi_percentage || 0}% annual / {req.monthly_roi_percentage || 0}% monthly | Interest: Rs. {(req.interest_amount || 0).toLocaleString()}</Text>
                    )}
                    <Text style={s.cardDate}>{req.request_date ? new Date(req.request_date).toLocaleDateString() : '-'}</Text>
                  </View>
                  <View style={[s.badge, { backgroundColor: getStatusStyle(req.status).bg }]}>
                    <Text style={[s.badgeText, { color: getStatusStyle(req.status).text }]}>{req.status?.toUpperCase()}</Text>
                  </View>
                </View>
                {req.status === 'pending' && (
                  <View style={s.actionRow}>
                    <TouchableOpacity style={[s.actionSmall, { backgroundColor: '#046A4D' }]}
                      onPress={() => setSelectedScheduleRequest(req)}>
                      <MaterialCommunityIcons name="calendar-clock" size={16} color="#fff" /><Text style={s.actionSmallText}>Schedule</Text>
                    </TouchableOpacity>
                    <TouchableOpacity style={[s.actionSmall, { backgroundColor: '#046A4D' }]}
                      onPress={() => handleSalaryAction(req.id, 'approved')} data-testid={`approve-salary-${req.id}`}>
                      <Ionicons name="checkmark" size={16} color="#fff" /><Text style={s.actionSmallText}>Approve</Text>
                    </TouchableOpacity>
                    <TouchableOpacity style={[s.actionSmall, { backgroundColor: '#C62B3A' }]}
                      onPress={() => handleSalaryAction(req.id, 'rejected')} data-testid={`reject-salary-${req.id}`}>
                      <Ionicons name="close" size={16} color="#fff" /><Text style={s.actionSmallText}>Reject</Text>
                    </TouchableOpacity>
                  </View>
                )}
                {req.status === 'disbursed' && firstGeneratedDocument(req) && (
                  <View style={s.actionRow}>
                    <TouchableOpacity style={[s.actionSmall, { backgroundColor: '#046A4D' }]} onPress={() => setSelectedScheduleRequest(req)}>
                      <MaterialCommunityIcons name="calendar-clock" size={16} color="#fff" /><Text style={s.actionSmallText}>Schedule</Text>
                    </TouchableOpacity>
                    <TouchableOpacity style={[s.actionSmall, { backgroundColor: '#046A4D' }]} onPress={() => handleDocumentAction(req, 'view')}>
                      <Ionicons name="eye-outline" size={16} color="#fff" /><Text style={s.actionSmallText}>View Advice</Text>
                    </TouchableOpacity>
                    <TouchableOpacity style={[s.actionSmall, { backgroundColor: '#046A4D' }]} onPress={() => handleDocumentAction(req, 'download')}>
                      <Ionicons name="download-outline" size={16} color="#fff" /><Text style={s.actionSmallText}>Download</Text>
                    </TouchableOpacity>
                    <TouchableOpacity style={[s.actionSmall, { backgroundColor: '#3E5247' }]} onPress={() => handleDocumentAction(req, 'email')}>
                      <Ionicons name="mail-outline" size={16} color="#fff" /><Text style={s.actionSmallText}>Send Mail</Text>
                    </TouchableOpacity>
                  </View>
                )}
                {req.status !== 'pending' && !(req.status === 'disbursed' && firstGeneratedDocument(req)) && (
                  <View style={s.actionRow}>
                    <TouchableOpacity style={[s.actionSmall, { backgroundColor: '#046A4D' }]} onPress={() => setSelectedScheduleRequest(req)}>
                      <MaterialCommunityIcons name="calendar-clock" size={16} color="#fff" /><Text style={s.actionSmallText}>Schedule</Text>
                    </TouchableOpacity>
                  </View>
                )}
                </>
                  );
                })()}
              </View>
            ))}
          </View>
        )}

        {/* ===== VOUCHERS ===== */}
        {activeTab === 'vouchers' && (
          <View>
            <View style={s.workflowHero}>
              <View>
                <Text style={s.workflowLabel}>Voucher Issuance</Text>
                <Text style={s.workflowTitle}>Create UPI vouchers and track issued versus unused value</Text>
              </View>
              <View style={s.workflowSteps}>
                {['Select Employee', 'Set Limit', 'Issue', 'Track'].map(step => <Text key={step} style={s.workflowStep}>{step}</Text>)}
              </View>
            </View>
            <View style={s.metricStrip}>
              <View style={s.metricItem}><Text style={s.metricValue}>{vouchers.length}</Text><Text style={s.metricLabel}>Issued</Text></View>
              <View style={s.metricItem}><Text style={s.metricValue}>Rs. {voucherIssuedAmount.toLocaleString()}</Text><Text style={s.metricLabel}>Total Value</Text></View>
              <View style={s.metricItem}><Text style={s.metricValue}>Rs. {voucherBalanceAmount.toLocaleString()}</Text><Text style={s.metricLabel}>Unused</Text></View>
            </View>
            <View style={s.sectionHeader}>
              <Text style={s.sectionTitle}>UPI Vouchers ({vouchers.length})</Text>
              <TouchableOpacity style={s.addBtn} onPress={() => setShowCreateVoucher(true)} data-testid="create-voucher-btn">
                <Ionicons name="add" size={20} color="#fff" /><Text style={s.addBtnText}>Create Voucher</Text>
              </TouchableOpacity>
            </View>
            {vouchers.length === 0 ? (
              <View style={s.empty}><MaterialCommunityIcons name="ticket-percent" size={48} color="#8FA39A" /><Text style={s.emptyText}>No vouchers issued</Text></View>
            ) : vouchers.map(v => (
              <View key={v.id} style={s.card}>
                <View style={s.cardRow}>
                  <View style={[s.voucherIcon, { backgroundColor: v.color || '#0A8F63' }]}>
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
                <MaterialCommunityIcons name="bank-transfer-out" size={48} color="#8FA39A" />
                <Text style={s.emptyText}>No withdrawal requests</Text>
              </View>
            ) : (
              withdrawals.map((w, idx) => (
                <View key={w.id || idx} style={s.card}>
                  <View style={s.cardRow}>
                    <View style={[s.avatar, { 
                      backgroundColor: w.status === 'completed' ? '#E4F4EE' : w.status === 'rejected' ? '#FBE9EB' : '#E4F4EE' 
                    }]}>
                      <MaterialCommunityIcons 
                        name={w.status === 'completed' ? 'check' : w.status === 'rejected' ? 'close' : 'clock-outline'} 
                        size={20} 
                        color={w.status === 'completed' ? '#046A4D' : w.status === 'rejected' ? '#C62B3A' : '#046A4D'} 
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
                      backgroundColor: w.status === 'completed' ? '#E4F4EE' : w.status === 'rejected' ? '#FBE9EB' : w.status === 'approved' ? '#E4F4EE' : '#E4F4EE' 
                    }]}>
                      <Text style={[s.statusText, { 
                        color: w.status === 'completed' ? '#046A4D' : w.status === 'rejected' ? '#C62B3A' : w.status === 'approved' ? '#046A4D' : '#046A4D' 
                      }]}>
                        {w.status?.toUpperCase()}
                      </Text>
                    </View>
                  </View>
                  
                  {w.status === 'pending' && (
                    <View style={s.cardActions}>
                      <TouchableOpacity 
                        style={[s.actionBtn, { backgroundColor: '#046A4D' }]}
                        onPress={async () => {
                          try {
                            await axios.post(`${BACKEND_URL}/api/employer/withdrawals/${w.id}/approve`);
                            showAlert('Success', 'Withdrawal approved');
        void refreshAfterMutation();
                          } catch (e: any) {
                            showAlert('Error', e.response?.data?.detail || 'Failed to approve');
                          }
                        }}
                      >
                        <Ionicons name="checkmark" size={16} color="#fff" />
                        <Text style={{ fontFamily: FONT.regular, color: '#fff', fontSize: 12, marginLeft: 4 }}>Approve</Text>
                      </TouchableOpacity>
                      <TouchableOpacity 
                        style={[s.actionBtn, { backgroundColor: '#C62B3A' }]}
                        onPress={async () => {
                          try {
                            await axios.post(`${BACKEND_URL}/api/employer/withdrawals/${w.id}/reject`);
                            showAlert('Success', 'Withdrawal rejected');
                            void refreshAfterMutation();
                          } catch (e: any) {
                            showAlert('Error', e.response?.data?.detail || 'Failed to reject');
                          }
                        }}
                      >
                        <Ionicons name="close" size={16} color="#fff" />
                        <Text style={{ fontFamily: FONT.regular, color: '#fff', fontSize: 12, marginLeft: 4 }}>Reject</Text>
                      </TouchableOpacity>
                    </View>
                  )}
                  
                  {w.status === 'approved' && (
                    <View style={s.cardActions}>
                      <TouchableOpacity 
                        style={[s.actionBtn, { backgroundColor: '#046A4D' }]}
                        onPress={async () => {
                          try {
                            await axios.post(`${BACKEND_URL}/api/employer/withdrawals/${w.id}/complete`);
                            showAlert('Success', 'Withdrawal completed - funds transferred');
                            void refreshAfterMutation();
                          } catch (e: any) {
                            showAlert('Error', e.response?.data?.detail || 'Failed to complete');
                          }
                        }}
                      >
                        <Ionicons name="checkmark-done" size={16} color="#fff" />
                        <Text style={{ fontFamily: FONT.regular, color: '#fff', fontSize: 12, marginLeft: 4 }}>Mark as Transferred</Text>
                      </TouchableOpacity>
                    </View>
                  )}
                </View>
              ))
            )}
          </View>
        )}

        {/* ===== GROUP HEALTH ===== */}
        {activeTab === 'group-health' && (
          <View>
            <View style={s.workflowHero}>
              <View>
                <Text style={s.workflowLabel}>Corporate Insurance</Text>
                <Text style={s.workflowTitle}>Group health enrollment, quotations and policy documents</Text>
              </View>
              <TouchableOpacity style={s.secondaryBtn} onPress={() => void loadGroupHealth({ force: true })}>
                <Ionicons name="refresh" size={18} color="#046A4D" />
                <Text style={s.secondaryBtnText}>Refresh</Text>
              </TouchableOpacity>
            </View>

            {!productAccess.groupHealth ? (
              <View style={[s.settingsCard, { backgroundColor: '#FAF1DF', borderColor: '#EBD3B5' }]}>
                <Text style={s.settingsSubtitle}>Group Health Unavailable</Text>
                <Text style={s.settingsDesc}>Admin has disabled Group Health Insurance for your company. Enrollment, coverage changes, quotation approval and family census access are blocked until Admin enables it.</Text>
              </View>
            ) : (
              <>
            <View style={s.settingsCard}>
              <Text style={s.settingsSubtitle}>Program Status</Text>
              <Text style={s.settingsDesc}>
                Status: {groupHealth?.program?.status || 'not_started'} | Coverage: {groupHealth?.coverage_options?.[groupHealth?.program?.selected_coverage_tier]?.label || 'Not selected'}
              </Text>
              {['not_started', undefined].includes(groupHealth?.program?.status) ? (
                <TouchableOpacity style={s.saveBtn} onPress={handleRequestGroupHealth}>
                  <Text style={s.saveBtnText}>Request Group Health Interest</Text>
                </TouchableOpacity>
              ) : null}
            </View>

            {!groupHealth?.policy_document && !['not_started', undefined].includes(groupHealth?.program?.status) ? (
              <View style={s.settingsCard}>
                <Text style={s.settingsSubtitle}>{groupHealth?.program?.selected_coverage_tier ? 'Change Coverage Option' : 'Select Coverage Option'}</Text>
                <Text style={s.settingsDesc}>Employees will only see family fields allowed by your selected option. Set sum assured department-wise as decided by your company.</Text>
                <View style={s.sumAssuredBox}>
                  <Text style={s.formLabel}>Department-wise Sum Assured</Text>
                  {groupHealthDepartments.map((department) => (
                    <View key={department} style={s.sumAssuredRow}>
                      <Text style={s.sumAssuredDept} numberOfLines={1}>{department}</Text>
                      <TextInput
                        style={[s.formInput, s.sumAssuredInput]}
                        keyboardType="numeric"
                        value={String(groupHealth?.program?.department_sum_assured?.[department] || '')}
                        onChangeText={value => updateDepartmentSumAssured(department, value)}
                        placeholder="Sum assured"
                        placeholderTextColor="#8FA39A"
                      />
                    </View>
                  ))}
                  {groupHealthDepartments.length === 0 ? <Text style={s.emptyText}>Add employees with departments first.</Text> : null}
                </View>
                {Object.entries(groupHealth?.coverage_options || {}).map(([key, option]: any) => (
                  <TouchableOpacity key={key} style={[s.slabItem, groupHealth?.program?.selected_coverage_tier === key && { borderColor: '#046A4D', backgroundColor: '#F1F7F4' }]} onPress={() => handleSelectGroupHealthTier(key)}>
                    <Text style={s.slabTitle}>{option.label}</Text>
                    {groupHealth?.program?.selected_coverage_tier === key ? <Ionicons name="checkmark-circle" size={20} color="#046A4D" /> : null}
                  </TouchableOpacity>
                ))}
              </View>
            ) : null}

            <View style={s.settingsCard}>
              <View style={s.reportHeader}>
                <View>
                  <Text style={s.settingsSubtitle}>Employee Census</Text>
                  <Text style={s.settingsDesc}>Family details added by employees before quotation.</Text>
                </View>
                <TouchableOpacity style={s.secondaryBtn} onPress={handleDownloadGroupHealthCensus}>
                  <Ionicons name="download-outline" size={18} color="#046A4D" />
                  <Text style={s.secondaryBtnText}>Download CSV</Text>
                </TouchableOpacity>
              </View>
              {(groupHealth?.census || []).map((row: any) => (
                <View key={row.employee_id} style={s.reportRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={s.reportLabel}>{row.employee_name || row.employee_id}</Text>
                    <Text style={s.reportItemSub}>DOB {row.employee_dob || '-'} | {row.department || 'General'}</Text>
                  </View>
                  <Text style={s.reportValue}>Rs. {Number(row.sum_assured || 0).toLocaleString('en-IN')} | {row.family_members?.length || 0} members</Text>
                </View>
              ))}
              {(groupHealth?.census || []).length === 0 ? <Text style={s.emptyText}>No census data yet.</Text> : null}
            </View>

            <View style={s.settingsCard}>
              <Text style={s.settingsSubtitle}>Quotations</Text>
              <Text style={s.settingsDesc}>Compare insurer quotations and approve one.</Text>
              {(groupHealth?.quotes || []).map((quote: any) => (
                <View key={quote.id} style={s.card}>
                  <Text style={s.cardTitle}>{quote.insurer_name}</Text>
                  <Text style={s.cardSub}>Premium Rs. {Number(quote.premium_amount || 0).toLocaleString('en-IN')} | Cover Rs. {Number(quote.sum_insured || 0).toLocaleString('en-IN')}</Text>
                  <Text style={s.cardMeta}>{quote.benefits || quote.notes || '-'}</Text>
                  <View style={s.cardActions}>
                    <TouchableOpacity style={s.secondaryBtn} onPress={() => Platform.OS === 'web' && window.open(`${BACKEND_URL}/api/group-health/quotes/${quote.id}/download`, '_blank')}>
                      <Text style={s.secondaryBtnText}>View PDF</Text>
                    </TouchableOpacity>
                    {quote.status !== 'approved' && !groupHealth?.program?.approved_quote_id ? (
                      <TouchableOpacity style={s.saveBtnInline} onPress={() => handleApproveGroupHealthQuote(quote.id)}>
                        <Text style={s.saveBtnText}>Approve</Text>
                      </TouchableOpacity>
                    ) : null}
                    {quote.status !== 'rejected' && quote.status !== 'approved' ? (
                      <TouchableOpacity style={s.logoRemoveBtn} onPress={() => handleRejectGroupHealthQuote(quote.id)}>
                        <Text style={s.logoRemoveText}>Reject</Text>
                      </TouchableOpacity>
                    ) : null}
                  </View>
                  <Text style={s.cardMeta}>Status: {quote.status}</Text>
                </View>
              ))}
              {(groupHealth?.quotes || []).length === 0 ? <Text style={s.emptyText}>No quotation uploaded by Admin yet.</Text> : null}
            </View>

            {groupHealth?.policy_document ? (
              <View style={s.settingsCard}>
                <Text style={s.settingsSubtitle}>Policy Document</Text>
                <Text style={s.settingsDesc}>{groupHealth.policy_document.document_name}</Text>
                <TouchableOpacity style={s.secondaryBtn} onPress={() => Platform.OS === 'web' && window.open(`${BACKEND_URL}/api/group-health/policy/${groupHealth.policy_document.id}/download`, '_blank')}>
                  <Ionicons name="document-text-outline" size={18} color="#046A4D" />
                  <Text style={s.secondaryBtnText}>View / Download Policy</Text>
                </TouchableOpacity>
              </View>
            ) : null}
              </>
            )}
          </View>
        )}

        {/* ===== SETTINGS ===== */}
        {activeTab === 'kyc' && <KycReviewPanel mode="employer" />}

        {activeTab === 'settings' && (
          <View>
            <EmployerNotify />
            <Text style={s.sectionTitle}>Employee Policy Settings</Text>
            <Text style={s.sectionSubtitle}>Set the advance and withdrawal limits that apply to your employees.</Text>

            {loadingSettings ? (
              <View style={s.settingsCard}><ActivityIndicator size="large" color="#046A4D" /></View>
            ) : (
              <>
                <View style={s.settingsCard}>
                  <Text style={s.settingsSubtitle}>Employee Portal Logo</Text>
                  <Text style={s.settingsDesc}>Upload the logo employees will see in their dashboard header.</Text>
                  <View style={s.logoBrandingRow}>
                    <View style={s.logoPreviewBox}>
                      {user?.employee_logo_base64 ? (
                        <Image
                          source={{ uri: `data:${user.employee_logo_type || 'image/png'};base64,${user.employee_logo_base64}` }}
                          style={s.logoPreviewImage}
                          resizeMode="contain"
                        />
                      ) : (
                        <MaterialCommunityIcons name="image-plus" size={30} color="#046A4D" />
                      )}
                    </View>
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text style={s.facilityTitle} numberOfLines={1}>{user?.employee_logo_name || 'No employee portal logo uploaded'}</Text>
                      <Text style={s.facilityDesc}>Use a transparent PNG or clear square logo for best display.</Text>
                      <View style={s.logoActionRow}>
                        <TouchableOpacity style={s.secondaryBtn} onPress={handleUploadEmployerLogo}>
                          <Ionicons name="cloud-upload-outline" size={18} color="#046A4D" />
                          <Text style={s.secondaryBtnText}>{user?.employee_logo_base64 ? 'Replace Logo' : 'Upload Logo'}</Text>
                        </TouchableOpacity>
                        {user?.employee_logo_base64 ? (
                          <TouchableOpacity style={s.logoRemoveBtn} onPress={handleRemoveEmployerLogo}>
                            <Ionicons name="trash-outline" size={16} color="#C62B3A" />
                            <Text style={s.logoRemoveText}>Remove</Text>
                          </TouchableOpacity>
                        ) : null}
                      </View>
                    </View>
                  </View>
                </View>

                {false && (
                <View style={s.settingsCard}>
                  <Text style={s.settingsSubtitle}>Early Salary Fee Slabs</Text>
                  <Text style={s.settingsDesc}>Configure employer fee rules for salary advance requests.</Text>

                  <View style={s.formGroup}>
                    <Text style={s.formLabel}>Platform Fee Type (Next Salary)</Text>
                    <View style={s.categoryRow}>
                      {[
                        { key: 'amount', label: 'Amount' },
                        { key: 'percentage', label: '%' },
                      ].map(option => (
                        <TouchableOpacity key={option.key} style={[s.categoryChip, platformSettings.platform_fee_type === option.key && s.categoryChipActive]}
                          onPress={() => setPlatformSettings({ ...platformSettings, platform_fee_type: option.key })}>
                          <Text style={[s.categoryChipText, platformSettings.platform_fee_type === option.key && { color: '#fff' }]}>{option.label}</Text>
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

                  {platformSettings.fee_slabs && platformSettings.fee_slabs.length > 0 ? (
                    <View style={{ gap: 8, marginBottom: 16 }}>
                      {platformSettings.fee_slabs.map((slab: any, index: number) => (
                        <View key={`${slab.min_amount}-${slab.max_amount}-${index}`} style={s.slabItem}>
                          <View style={{ flex: 1 }}>
                            <Text style={s.slabTitle}>₹{Number(slab.min_amount || 0).toLocaleString('en-IN')} - ₹{Number(slab.max_amount || 0).toLocaleString('en-IN')}</Text>
                            <Text style={s.slabDesc}>Fee: ₹{Number(slab.fee || 0).toLocaleString('en-IN')}</Text>
                          </View>
                          <TouchableOpacity style={s.removeBtn} onPress={() => handleRemoveSlab(index)}>
                            <Ionicons name="trash-outline" size={16} color="#C62B3A" />
                          </TouchableOpacity>
                        </View>
                      ))}
                    </View>
                  ) : (
                    <Text style={s.emptyText}>No fee slabs configured yet.</Text>
                  )}

                  <View style={s.formGrid}>
                    <View style={s.formGroupHalf}>
                      <Text style={s.formLabel}>Min Amount</Text>
                      <TextInput style={s.formInput} keyboardType="numeric" placeholder="1000" value={newSlab.min_amount} onChangeText={v => setNewSlab({ ...newSlab, min_amount: v })} />
                    </View>
                    <View style={s.formGroupHalf}>
                      <Text style={s.formLabel}>Max Amount</Text>
                      <TextInput style={s.formInput} keyboardType="numeric" placeholder="25000" value={newSlab.max_amount} onChangeText={v => setNewSlab({ ...newSlab, max_amount: v })} />
                    </View>
                    <View style={s.formGroupHalf}>
                      <Text style={s.formLabel}>Fee</Text>
                      <TextInput style={s.formInput} keyboardType="numeric" placeholder="499" value={newSlab.fee} onChangeText={v => setNewSlab({ ...newSlab, fee: v })} />
                    </View>
                  </View>
                  <TouchableOpacity style={s.secondaryBtn} onPress={handleAddSlab}>
                    <Ionicons name="add-circle-outline" size={18} color="#046A4D" />
                    <Text style={s.secondaryBtnText}>Add Fee Slab</Text>
                  </TouchableOpacity>
                </View>
                )}

                <View style={s.settingsCard}>
                  <Text style={s.settingsSubtitle}>Salary Advance Limits</Text>
                  <Text style={s.settingsDesc}>Set by Advance Money admin. You can change your salary date.</Text>
                  <View style={s.formGrid}>
                    <View style={s.formGroupHalf}>
                      <Text style={s.formLabel}>Max Salary Advance %</Text>
                      <TextInput style={[s.formInput, { opacity: 0.6 }]} editable={false} keyboardType="numeric" value={String(platformSettings.max_salary_percentage || '')} />
                    </View>
                    <View style={s.formGroupHalf}>
                      <Text style={s.formLabel}>Min Early Salary Amount</Text>
                      <TextInput style={[s.formInput, { opacity: 0.6 }]} editable={false} keyboardType="numeric" value={String(platformSettings.min_early_salary_amount || '')} />
                    </View>
                    <View style={s.formGroupHalf}>
                      <Text style={s.formLabel}>Max Early Salary Amount</Text>
                      <TextInput style={[s.formInput, { opacity: 0.6 }]} editable={false} keyboardType="numeric" value={String(platformSettings.max_early_salary_amount || '')} />
                    </View>
                    <View style={s.formGroupHalf}>
                      <Text style={s.formLabel}>Salary Date</Text>
                      <TextInput style={s.formInput} keyboardType="numeric" value={String(platformSettings.salary_date || '')} onChangeText={v => setPlatformSettings({ ...platformSettings, salary_date: Math.max(1, Math.min(31, parseInt(v, 10) || 1)) })} />
                    </View>
                  </View>
                </View>

                {false && (
                <View style={s.settingsCard}>
                  <Text style={s.settingsSubtitle}>Multi-Month ROI & Processing Fee</Text>
                  <Text style={s.settingsDesc}>Applies to 2, 3, 4 and 6 month repayment options.</Text>
                  <View style={s.formGrid}>
                    <View style={s.formGroupHalf}>
                      <Text style={s.formLabel}>Annual ROI %</Text>
                      <TextInput style={s.formInput} keyboardType="numeric" value={String(platformSettings.annual_roi_percentage || '')} onChangeText={v => setPlatformSettings({ ...platformSettings, annual_roi_percentage: parseFloat(v) || 0 })} />
                    </View>
                    <View style={s.formGroupHalf}>
                      <Text style={s.formLabel}>Processing Fee Type</Text>
                      <View style={s.categoryRow}>
                        {[
                          { key: 'amount', label: 'Amount' },
                          { key: 'percentage', label: '%' },
                        ].map(option => (
                          <TouchableOpacity key={option.key} style={[s.categoryChip, platformSettings.processing_fee_type === option.key && s.categoryChipActive]}
                            onPress={() => setPlatformSettings({ ...platformSettings, processing_fee_type: option.key })}>
                            <Text style={[s.categoryChipText, platformSettings.processing_fee_type === option.key && { color: '#fff' }]}>{option.label}</Text>
                          </TouchableOpacity>
                        ))}
                      </View>
                    </View>
                    <View style={s.formGroupHalf}>
                      <Text style={s.formLabel}>Processing Fee Amount</Text>
                      <TextInput style={s.formInput} keyboardType="numeric" value={String(platformSettings.processing_fee_amount || '')} onChangeText={v => setPlatformSettings({ ...platformSettings, processing_fee_amount: parseFloat(v) || 0 })} />
                    </View>
                    <View style={s.formGroupHalf}>
                      <Text style={s.formLabel}>Processing Fee %</Text>
                      <TextInput style={s.formInput} keyboardType="numeric" value={String(platformSettings.processing_fee_percentage || '')} onChangeText={v => setPlatformSettings({ ...platformSettings, processing_fee_percentage: parseFloat(v) || 0 })} />
                    </View>
                  </View>
                </View>
                )}

                <View style={s.settingsCard}>
                  <Text style={s.settingsSubtitle}>Withdrawal Limits</Text>
                  <Text style={s.settingsDesc}>Set by Advance Money admin.</Text>
                  <View style={s.formGroup}>
                    <Text style={s.formLabel}>Max Withdrawals per Month</Text>
                    <TextInput style={[s.formInput, { opacity: 0.6 }]} editable={false} keyboardType="numeric" value={String(platformSettings.max_withdrawals_per_month || '')} />
                  </View>
                </View>

                <TouchableOpacity style={s.saveBtn} onPress={handleSaveSettings}>
                  <Ionicons name="save-outline" size={18} color="#fff" />
                  <Text style={s.saveBtnText}>Save Settings</Text>
                </TouchableOpacity>
              </>
            )}
          </View>
        )}

        {/* ===== REPORTS ===== */}
        {activeTab === 'reports' && (
          <View>
            <View style={s.workflowHero}>
              <View>
                <Text style={s.workflowLabel}>Reports Studio</Text>
                <Text style={s.workflowTitle}>Filter by month and employee, then download clean PDF reports</Text>
              </View>
              <View style={s.workflowSteps}>
                {['Filter', 'Review', 'Download', 'Share'].map(step => <Text key={step} style={s.workflowStep}>{step}</Text>)}
              </View>
            </View>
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
                    <Ionicons name="chevron-down" size={16} color="#566A5F" />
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
                    <Ionicons name="chevron-down" size={16} color="#566A5F" />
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
                  <View style={[s.summaryCard, { backgroundColor: '#F1F7F4' }]}>
                    <Text style={s.summaryValue}>{salaryReport.summary.total_requests}</Text>
                    <Text style={s.summaryLabel}>Total Requests</Text>
                  </View>
                  <View style={[s.summaryCard, { backgroundColor: '#F1F7F4' }]}>
                    <Text style={s.summaryValue}>₹{(salaryReport.summary.total_disbursed || 0).toLocaleString()}</Text>
                    <Text style={s.summaryLabel}>Total Disbursed</Text>
                  </View>
                  <View style={[s.summaryCard, { backgroundColor: '#E4F4EE' }]}>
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
                  <View style={[s.statusBadge, { backgroundColor: r.status === 'approved' || r.status === 'disbursed' ? '#E4F4EE' : r.status === 'pending' ? '#E4F4EE' : '#FBE9EB', flex: 1 }]}>
                    <Text style={[s.statusText, { color: r.status === 'approved' || r.status === 'disbursed' ? '#046A4D' : r.status === 'pending' ? '#046A4D' : '#C62B3A' }]}>{r.status}</Text>
                  </View>
                </View>
              ))}
              {getFilteredData(salaryRequests, 'request_date').length === 0 && (
                <Text style={s.noData}>No salary requests for selected filters</Text>
              )}
            </View>

            {/* Repayment Schedule Report */}
            <View style={s.reportCard}>
              <View style={s.reportHeader}>
                <Text style={s.reportTitle}>Repayment Schedule</Text>
                <TouchableOpacity style={s.pdfBtn} onPress={() => generateMonthlyPDF('repayment')} data-testid="download-repayment-pdf">
                  <Ionicons name="download-outline" size={16} color="#fff" />
                  <Text style={s.pdfBtnText}>Download PDF</Text>
                </TouchableOpacity>
              </View>
              {repaymentReport?.summary && (
                <View style={s.summaryGrid}>
                  <View style={[s.summaryCard, { backgroundColor: '#F1F7F4' }]}>
                    <Text style={s.summaryValue}>{repaymentSummaryForReport.total_installments}</Text>
                    <Text style={s.summaryLabel}>Installments</Text>
                  </View>
                  <View style={[s.summaryCard, { backgroundColor: '#F1F7F4' }]}>
                    <Text style={s.summaryValue}>Rs. {repaymentSummaryForReport.total_due.toLocaleString()}</Text>
                    <Text style={s.summaryLabel}>Total Due</Text>
                  </View>
                  <View style={[s.summaryCard, { backgroundColor: '#E4F4EE' }]}>
                    <Text style={s.summaryValue}>{repaymentSummaryForReport.overdue}</Text>
                    <Text style={s.summaryLabel}>Overdue</Text>
                  </View>
                </View>
              )}
              <View style={s.tableHeader}>
                <Text style={[s.tableHeaderCell, { flex: 1 }]}>Due</Text>
                <Text style={[s.tableHeaderCell, { flex: 2 }]}>Employee</Text>
                <Text style={[s.tableHeaderCell, { flex: 1 }]}>Inst.</Text>
                <Text style={[s.tableHeaderCell, { flex: 1 }]}>Principal</Text>
                <Text style={[s.tableHeaderCell, { flex: 1 }]}>Interest</Text>
                <Text style={[s.tableHeaderCell, { flex: 1 }]}>Due Amt</Text>
                <Text style={[s.tableHeaderCell, { flex: 1 }]}>Status</Text>
                <Text style={[s.tableHeaderCell, { flex: 1 }]}>Action</Text>
              </View>
              {repaymentRowsForReport.map((r: any) => (
                <View key={r.id} style={s.tableRow}>
                  <Text style={[s.tableCell, { flex: 1 }]}>{r.due_date || '-'}</Text>
                  <Text style={[s.tableCell, { flex: 2 }]}>{r.employee_name || r.employee_id}</Text>
                  <Text style={[s.tableCell, { flex: 1 }]}>{r.installment_number}/{r.repayment_months || '-'}</Text>
                  <Text style={[s.tableCell, { flex: 1 }]}>P {(r.principal_amount || 0).toLocaleString()}</Text>
                  <Text style={[s.tableCell, { flex: 1 }]}>I {(r.interest_amount || 0).toLocaleString()}</Text>
                  <Text style={[s.tableCell, { flex: 1 }]}>Rs. {(r.due_amount || 0).toLocaleString()}</Text>
                  <Text style={[s.tableCell, { flex: 1, color: r.status === 'paid' ? '#0A7F55' : r.status === 'overdue' ? '#C62B3A' : '#046A4D', fontWeight: '400' }]}>{String(r.status || '').toUpperCase()}</Text>
                  <View style={{ flex: 1 }}>
                    {r.status !== 'paid' && (
                      <TouchableOpacity style={[s.actionSmall, { backgroundColor: '#046A4D', alignSelf: 'flex-start' }]} onPress={() => handleMarkRepaymentPaid(r)}>
                        <Text style={s.actionSmallText}>Paid</Text>
                      </TouchableOpacity>
                    )}
                  </View>
                </View>
              ))}
              {repaymentRowsForReport.length === 0 && (
                <Text style={s.noData}>No repayment installments for selected filters</Text>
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
                  <View style={[s.statusBadge, { backgroundColor: e.status === 'approved' ? '#E4F4EE' : e.status === 'pending' ? '#E4F4EE' : '#FBE9EB', flex: 1 }]}>
                    <Text style={[s.statusText, { color: e.status === 'approved' ? '#046A4D' : e.status === 'pending' ? '#046A4D' : '#C62B3A' }]}>{e.status}</Text>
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
                  <View style={[s.summaryCard, { backgroundColor: '#F1F7F4' }]}>
                    <Text style={s.summaryValue}>{voucherReport.summary.total_vouchers}</Text>
                    <Text style={s.summaryLabel}>Total Vouchers</Text>
                  </View>
                  <View style={[s.summaryCard, { backgroundColor: '#F1F7F4' }]}>
                    <Text style={s.summaryValue}>₹{(voucherReport.summary.total_issued || 0).toLocaleString()}</Text>
                    <Text style={s.summaryLabel}>Total Issued</Text>
                  </View>
                  <View style={[s.summaryCard, { backgroundColor: '#F1F7F4' }]}>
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
                  <Text style={[s.tableCell, { flex: 1, color: '#046A4D' }]}>₹{(v.balance || 0).toLocaleString()}</Text>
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

      </ScrollView>
      </View>

      <RepaymentScheduleModal
        visible={!!selectedScheduleRequest}
        request={selectedScheduleRequest}
        onClose={() => setSelectedScheduleRequest(null)}
        onMarkPaid={handleMarkRepaymentPaid}
      />

      {/* ===== ADD EMPLOYEE MODAL ===== */}
      <Modal visible={showAddEmployee} animationType="slide" transparent>
        <View style={s.modalOverlay}>
          <View style={[s.modalContent, { flex: 1 }]}>
            <View style={s.modalHeader}>
              <Text style={s.modalTitle}>Add New Employee</Text>
              <TouchableOpacity onPress={() => setShowAddEmployee(false)}><Ionicons name="close" size={24} color="#101C17" /></TouchableOpacity>
            </View>
            <ScrollView style={{ flex: 1 }} showsVerticalScrollIndicator contentContainerStyle={{ paddingBottom: 40 }}>
              {[
                { key: 'name', label: 'Full Name *', placeholder: 'Enter full name' },
                { key: 'email', label: 'Email / User ID *', placeholder: 'Enter email' },
                { key: 'mobile', label: 'Mobile (10 digits) *', placeholder: '9876543210', keyboardType: 'numeric' },
                { key: 'employee_id', label: 'Employee ID', placeholder: 'Leave blank to auto-generate' },
                { key: 'password', label: 'Password *', placeholder: 'Min 6 characters', secure: true },
                { key: 'monthly_salary', label: 'Monthly Salary *', placeholder: '50000', keyboardType: 'numeric' },
                { key: 'cibil_score', label: 'CIBIL Score', placeholder: '650', keyboardType: 'numeric' },
                { key: 'designation', label: 'Designation', placeholder: 'e.g. Software Engineer' },
                { key: 'branch_location', label: 'Branch Location', placeholder: 'e.g. Mumbai Andheri' },
                { key: 'bank_account', label: 'Bank Account', placeholder: 'Account number' },
                { key: 'bank_name', label: 'Bank Name', placeholder: 'e.g. SBI' },
                { key: 'ifsc_code', label: 'IFSC Code', placeholder: 'e.g. SBIN0001234' },
                { key: 'address', label: 'Address', placeholder: 'Enter address', multiline: true },
              ].map(f => (
                <View key={f.key} style={s.formGroup}>
                  <Text style={s.formLabel}>{f.label}</Text>
                  {f.secure ? (
                    <View style={s.passwordInputRow}>
                      <TextInput style={[s.formInput, s.passwordInput]} placeholder={f.placeholder} placeholderTextColor="#8FA39A"
                        value={(empForm as any)[f.key]}
                        onChangeText={(v) => setEmpForm({ ...empForm, [f.key]: v })}
                        secureTextEntry={!showEmployeePassword} keyboardType={f.keyboardType as any || 'default'}
                        data-testid={`emp-form-${f.key}`} />
                      <TouchableOpacity style={s.eyeBtn} onPress={() => setShowEmployeePassword(!showEmployeePassword)}>
                        <Ionicons name={showEmployeePassword ? 'eye-off-outline' : 'eye-outline'} size={20} color="#566A5F" />
                      </TouchableOpacity>
                    </View>
                  ) : (
                    <TextInput style={[s.formInput, f.multiline && { minHeight: 72, textAlignVertical: 'top' }]} placeholder={f.placeholder} placeholderTextColor="#8FA39A"
                      value={(empForm as any)[f.key]}
                      onChangeText={(v) => setEmpForm({ ...empForm, [f.key]: v })}
                      keyboardType={f.keyboardType as any || 'default'}
                      multiline={!!f.multiline}
                      data-testid={`emp-form-${f.key}`} />
                  )}
                </View>
              ))}

              <View style={s.formGroup}>
                <Text style={s.formLabel}>Department *</Text>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.chipScroll}>
                  {departments.map((department: any) => (
                    <TouchableOpacity key={department.id} style={[s.actionSmall, { backgroundColor: empForm.department_id === department.id ? '#046A4D' : '#E5ECE8' }]}
                      onPress={() => setEmpForm({ ...empForm, department_id: department.id, team_id: '', department: department.name })}>
                      <Text style={[s.actionSmallText, { color: empForm.department_id === department.id ? '#fff' : '#101C17' }]}>{department.name}</Text>
                    </TouchableOpacity>
                  ))}
                </ScrollView>
              </View>
              <View style={s.formGroup}>
                <Text style={s.formLabel}>Team</Text>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.chipScroll}>
                  <TouchableOpacity style={[s.actionSmall, { backgroundColor: !empForm.team_id ? '#046A4D' : '#E5ECE8' }]}
                    onPress={() => setEmpForm({ ...empForm, team_id: '' })}>
                    <Text style={[s.actionSmallText, { color: !empForm.team_id ? '#fff' : '#101C17' }]}>Department head route</Text>
                  </TouchableOpacity>
                  {getTeamsForDepartment(empForm.department_id).map((team: any) => (
                    <TouchableOpacity key={team.id} style={[s.actionSmall, { backgroundColor: empForm.team_id === team.id ? '#046A4D' : '#E5ECE8' }]}
                      onPress={() => setEmpForm({ ...empForm, team_id: team.id })}>
                      <Text style={[s.actionSmallText, { color: empForm.team_id === team.id ? '#fff' : '#101C17' }]}>{team.name}</Text>
                    </TouchableOpacity>
                  ))}
                </ScrollView>
                {empForm.department_id ? <Text style={s.mappingHint}>Supervisor: {getResolvedSupervisorName(empForm.department_id, empForm.team_id)}</Text> : <Text style={s.mappingHint}>Create/select a department before adding employees.</Text>}
              </View>
              
              {/* Joining Date with Calendar Picker */}
              <View style={s.formGroup}>
                <Text style={s.formLabel}>Joining Date *</Text>
                <TouchableOpacity 
                  style={s.datePickerButton}
                  onPress={() => setShowJoiningDatePicker(true)}
                  data-testid="emp-form-joining_date"
                >
                  <Ionicons name="calendar-outline" size={20} color="#566A5F" />
                  <Text style={[s.datePickerText, !empForm.joining_date && { color: '#8FA39A' }]}>
                    {empForm.joining_date || 'Select Joining Date'}
                  </Text>
                </TouchableOpacity>
              </View>
              
              <View style={s.formGroup}>
                <Text style={s.formLabel}>Company Verification Document *</Text>
                <TouchableOpacity style={s.documentUploadBtn} onPress={pickCompanyDocument} activeOpacity={0.8}>
                  <Ionicons name={companyDocument ? 'document-attach-outline' : 'cloud-upload-outline'} size={20} color={companyDocument ? '#046A4D' : '#566A5F'} />
                  <Text style={companyDocument ? s.documentUploadTextActive : s.documentUploadText}>
                    {companyDocument ? companyDocument.name : 'Upload company document'}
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
          <View style={[s.modalContent, { flex: 1 }]}>
            <View style={s.modalHeader}>
              <Text style={s.modalTitle}>Edit Employee</Text>
              <TouchableOpacity onPress={() => setShowEditEmployee(false)}>
                <Ionicons name="close" size={24} color="#566A5F" />
              </TouchableOpacity>
            </View>
            <ScrollView style={{ flex: 1 }} showsVerticalScrollIndicator contentContainerStyle={{ paddingBottom: 40 }}>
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
                <Text style={s.formLabel}>Employee ID *</Text>
                <TextInput style={s.formInput} value={editingEmployee?.employee_id || ''}
                  autoCapitalize="none"
                  onChangeText={v => setEditingEmployee({...editingEmployee, employee_id: v})} />
              </View>
              <View style={s.formGroup}>
                <Text style={s.formLabel}>New Password</Text>
                <View style={s.passwordInputRow}>
                  <TextInput style={[s.formInput, s.passwordInput]} value={editingEmployee?.password || ''}
                    placeholder="Leave blank to keep current password" placeholderTextColor="#8FA39A"
                    secureTextEntry={!showEmployeePassword}
                    onChangeText={v => setEditingEmployee({...editingEmployee, password: v})} />
                  <TouchableOpacity style={s.eyeBtn} onPress={() => setShowEmployeePassword(!showEmployeePassword)}>
                    <Ionicons name={showEmployeePassword ? 'eye-off-outline' : 'eye-outline'} size={20} color="#566A5F" />
                  </TouchableOpacity>
                </View>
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
                <Text style={s.formLabel}>CIBIL Score</Text>
                <TextInput style={s.formInput} value={String(editingEmployee?.cibil_score || 650)}
                  onChangeText={v => setEditingEmployee({...editingEmployee, cibil_score: v})} keyboardType="numeric" />
              </View>
              <View style={s.formGroup}>
                <Text style={s.formLabel}>Designation</Text>
                <TextInput style={s.formInput} value={editingEmployee?.designation || ''} 
                  onChangeText={v => setEditingEmployee({...editingEmployee, designation: v})} />
              </View>
              <View style={s.formGroup}>
                <Text style={s.formLabel}>Department *</Text>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.chipScroll}>
                  {departments.map((department: any) => (
                    <TouchableOpacity key={department.id} style={[s.actionSmall, { backgroundColor: editingEmployee?.department_id === department.id ? '#046A4D' : '#E5ECE8' }]}
                      onPress={() => setEditingEmployee({...editingEmployee, department_id: department.id, team_id: '', department: department.name})}>
                      <Text style={[s.actionSmallText, { color: editingEmployee?.department_id === department.id ? '#fff' : '#101C17' }]}>{department.name}</Text>
                    </TouchableOpacity>
                  ))}
                </ScrollView>
              </View>
              <View style={s.formGroup}>
                <Text style={s.formLabel}>Team</Text>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.chipScroll}>
                  <TouchableOpacity style={[s.actionSmall, { backgroundColor: !editingEmployee?.team_id ? '#046A4D' : '#E5ECE8' }]}
                    onPress={() => setEditingEmployee({...editingEmployee, team_id: ''})}>
                    <Text style={[s.actionSmallText, { color: !editingEmployee?.team_id ? '#fff' : '#101C17' }]}>Department head route</Text>
                  </TouchableOpacity>
                  {getTeamsForDepartment(editingEmployee?.department_id || '').map((team: any) => (
                    <TouchableOpacity key={team.id} style={[s.actionSmall, { backgroundColor: editingEmployee?.team_id === team.id ? '#046A4D' : '#E5ECE8' }]}
                      onPress={() => setEditingEmployee({...editingEmployee, team_id: team.id})}>
                      <Text style={[s.actionSmallText, { color: editingEmployee?.team_id === team.id ? '#fff' : '#101C17' }]}>{team.name}</Text>
                    </TouchableOpacity>
                  ))}
                </ScrollView>
                {editingEmployee?.department_id ? <Text style={s.mappingHint}>Supervisor: {getResolvedSupervisorName(editingEmployee.department_id, editingEmployee.team_id || '')}</Text> : <Text style={s.mappingHint}>Mapping required before this employee can submit claims.</Text>}
              </View>
              <View style={s.formGroup}>
                <Text style={s.formLabel}>Branch Location</Text>
                <TextInput style={s.formInput} value={editingEmployee?.branch_location || ''} placeholder="e.g. Mumbai Andheri" placeholderTextColor="#8FA39A"
                  onChangeText={v => setEditingEmployee({...editingEmployee, branch_location: v})} />
              </View>
              <View style={s.formGroup}>
                <Text style={s.formLabel}>Joining Date</Text>
                <TextInput style={s.formInput} value={editingEmployee?.joining_date || ''} placeholder="YYYY-MM-DD" placeholderTextColor="#8FA39A"
                  onChangeText={v => setEditingEmployee({...editingEmployee, joining_date: v})} />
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
              <View style={s.formGroup}>
                <Text style={s.formLabel}>Address</Text>
                <TextInput style={[s.formInput, { minHeight: 72, textAlignVertical: 'top' }]} value={editingEmployee?.address || ''} placeholder="Address" placeholderTextColor="#8FA39A"
                  multiline onChangeText={v => setEditingEmployee({...editingEmployee, address: v})} />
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
              <TouchableOpacity onPress={() => setShowEmployeeDetail(false)}><Ionicons name="close" size={24} color="#101C17" /></TouchableOpacity>
            </View>
            {selectedEmployee && (
              <ScrollView showsVerticalScrollIndicator={false}>
                <View style={s.profileHeader}>
                  <View style={[s.avatar, { width: 64, height: 64, borderRadius: 32 }]}>
                    <Text style={[s.avatarText, { fontFamily: FONT.regular, fontSize: 26 }]}>{(selectedEmployee.name || 'E')[0]}</Text>
                  </View>
                  <Text style={s.profileName}>{selectedEmployee.name || 'Unknown'}</Text>
                  <Text style={s.profileSub}>{selectedEmployee.designation || 'Employee'} | {selectedEmployee.department || '-'}</Text>
                  <View style={s.profileBadgeRow}>
                    {selectedEmployee.is_blocked && <Text style={s.blockedBadge}>BLOCKED</Text>}
                    <Text style={s.scoreBadge}>{calculateEmployeeScore(selectedEmployee).score}/100 - {calculateEmployeeScore(selectedEmployee).label}</Text>
                  </View>
                </View>
                {(() => {
                  const dashboard = getEmployeeDashboard(selectedEmployee);
                  return (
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
                  );
                })()}
                {[
                  { label: 'Email', value: selectedEmployee.email },
                  { label: 'Mobile', value: selectedEmployee.mobile },
                  { label: 'Employee ID', value: selectedEmployee.employee_id },
                  { label: 'Department', value: selectedEmployee.department || '-' },
                  { label: 'Team', value: selectedEmployee.team_name || (selectedEmployee.team_id ? 'Mapped team' : 'Department head route') },
                  { label: 'Supervisor', value: selectedEmployee.supervisor_name || (selectedEmployee.department_id ? 'Department/team head' : 'Mapping required') },
                  { label: 'Monthly Salary', value: selectedEmployee.monthly_salary ? `₹${selectedEmployee.monthly_salary.toLocaleString()}` : '-' },
                  { label: 'CIBIL Score', value: selectedEmployee.cibil_score || 650 },
                  { label: 'Employee Score', value: `${calculateEmployeeScore(selectedEmployee).score}/100 (${calculateEmployeeScore(selectedEmployee).label})` },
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
                <TouchableOpacity style={[s.submitBtn, { backgroundColor: selectedEmployee.is_blocked ? '#046A4D' : '#B45F06', marginTop: 20 }]}
                  onPress={() => handleToggleBlockEmployee(selectedEmployee)} data-testid="toggle-block-employee-btn">
                  <Ionicons name={selectedEmployee.is_blocked ? 'lock-open-outline' : 'ban-outline'} size={18} color="#fff" />
                  <Text style={[s.submitBtnText, { marginLeft: 8 }]}>{selectedEmployee.is_blocked ? 'Unblock Employee' : 'Block Employee'}</Text>
                </TouchableOpacity>
                <TouchableOpacity style={[s.submitBtn, { backgroundColor: '#C62B3A', marginTop: 10 }]}
                  onPress={() => handleDeleteEmployee(selectedEmployee.id)} data-testid="delete-employee-btn">
                  <Ionicons name="trash" size={18} color="#fff" />
                  <Text style={[s.submitBtnText, { marginLeft: 8 }]}>Delete Employee</Text>
                </TouchableOpacity>
              </ScrollView>
            )}
          </View>
        </View>
      </Modal>

      {/* ===== DEPARTMENT MODAL ===== */}
      <Modal visible={showDepartmentModal} animationType="slide" transparent>
        <View style={s.modalOverlay}>
          <View style={[s.modalContent, { flex: 1 }]}>
            <View style={s.modalHeader}>
              <Text style={s.modalTitle}>{editingDepartment ? 'Edit Department' : 'Create Department'}</Text>
              <TouchableOpacity onPress={() => setShowDepartmentModal(false)}><Ionicons name="close" size={24} color="#101C17" /></TouchableOpacity>
            </View>
            <ScrollView style={{ flex: 1 }} showsVerticalScrollIndicator contentContainerStyle={{ paddingBottom: 40 }}>
              <View style={s.flowStepCard}>
                <Text style={s.flowStepLabel}>Step 1</Text>
                <Text style={s.flowStepTitle}>Name the department</Text>
                <TextInput style={s.formInput} value={departmentForm.name} placeholder="e.g. Sales, Credit Ops, HR" placeholderTextColor="#8FA39A"
                  onChangeText={v => setDepartmentForm({ ...departmentForm, name: v })} />
              </View>
              <View style={s.flowStepCard}>
                <Text style={s.flowStepLabel}>Step 2</Text>
                <Text style={s.flowStepTitle}>Choose the department head</Text>
                <View style={s.selectorToolbar}>
                  <View style={s.selectorSearch}>
                    <Ionicons name="search-outline" size={18} color="#566A5F" />
                    <TextInput
                      style={s.selectorSearchInput}
                      placeholder="Search name, ID, email, department"
                      placeholderTextColor="#8FA39A"
                      value={departmentHeadQuery}
                      onChangeText={setDepartmentHeadQuery}
                    />
                  </View>
                  <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.orgToolbarChips}>
                    {[
                      { key: 'name', label: 'Name' },
                      { key: 'department', label: 'Department' },
                      { key: 'designation', label: 'Role' },
                    ].map((option) => (
                      <TouchableOpacity key={option.key} style={[s.filterChip, departmentHeadSort === option.key && s.filterChipActive]} onPress={() => setDepartmentHeadSort(option.key as any)}>
                        <Text style={[s.filterChipText, departmentHeadSort === option.key && s.filterChipTextActive]}>Sort {option.label}</Text>
                      </TouchableOpacity>
                    ))}
                  </ScrollView>
                </View>
                <View style={s.selectorList}>
                  {departmentHeadRows.map((emp: any) => {
                    const selected = departmentForm.head_employee_id === emp.employee_id;
                    return (
                      <TouchableOpacity key={emp.id || emp.employee_id} style={[s.selectorRow, selected && s.selectorRowActive]} onPress={() => setDepartmentForm({ ...departmentForm, head_employee_id: emp.employee_id })}>
                        <View style={s.selectorAvatar}><Text style={s.selectorAvatarText}>{(emp.name || emp.email || 'E')[0]}</Text></View>
                        <View style={{ flex: 1 }}>
                          <Text style={s.selectorTitle}>{emp.name || emp.email}</Text>
                          <Text style={s.selectorMeta}>{emp.employee_id || '-'} | {emp.designation || 'No role'} | {emp.department || 'Unmapped'}</Text>
                        </View>
                        <Ionicons name={selected ? 'checkmark-circle' : 'ellipse-outline'} size={20} color={selected ? '#046A4D' : '#8FA39A'} />
                      </TouchableOpacity>
                    );
                  })}
                  {departmentHeadRows.length === 0 && <Text style={s.noData}>No employees match this filter.</Text>}
                </View>
              </View>
              <View style={s.modalActionBar}>
                {editingDepartment && (
                  <TouchableOpacity style={s.archiveBtn} onPress={() => handleDeleteDepartment(editingDepartment)}>
                    <Ionicons name="archive-outline" size={18} color="#C62B3A" />
                    <Text style={s.archiveBtnText}>Archive Department</Text>
                  </TouchableOpacity>
                )}
                <TouchableOpacity style={[s.submitBtn, s.modalPrimaryAction]} onPress={handleSaveDepartment}>
                  <Text style={s.submitBtnText}>{editingDepartment ? 'Update Department' : 'Create Department'}</Text>
                </TouchableOpacity>
              </View>
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* ===== TEAM MODAL ===== */}
      <Modal visible={showTeamModal} animationType="slide" transparent>
        <View style={s.modalOverlay}>
          <View style={[s.modalContent, { flex: 1 }]}>
            <View style={s.modalHeader}>
              <Text style={s.modalTitle}>{editingTeam ? 'Edit Team' : 'Create Team'}</Text>
              <TouchableOpacity onPress={() => setShowTeamModal(false)}><Ionicons name="close" size={24} color="#101C17" /></TouchableOpacity>
            </View>
            <ScrollView style={{ flex: 1 }} showsVerticalScrollIndicator contentContainerStyle={{ paddingBottom: 40 }}>
              <View style={s.flowStepCard}>
                <Text style={s.flowStepLabel}>Step 1</Text>
                <Text style={s.flowStepTitle}>Place this team under a department</Text>
                <View style={s.selectorToolbar}>
                  <View style={s.selectorSearch}>
                    <Ionicons name="search-outline" size={18} color="#566A5F" />
                    <TextInput
                      style={s.selectorSearchInput}
                      placeholder="Filter departments by name or head"
                      placeholderTextColor="#8FA39A"
                      value={teamDepartmentQuery}
                      onChangeText={setTeamDepartmentQuery}
                    />
                  </View>
                  <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.orgToolbarChips}>
                    {[
                      { key: 'name', label: 'Name' },
                      { key: 'employees', label: 'Employees' },
                      { key: 'teams', label: 'Teams' },
                    ].map((option) => (
                      <TouchableOpacity key={option.key} style={[s.filterChip, teamDepartmentSort === option.key && s.filterChipActive]} onPress={() => setTeamDepartmentSort(option.key as any)}>
                        <Text style={[s.filterChipText, teamDepartmentSort === option.key && s.filterChipTextActive]}>Sort {option.label}</Text>
                      </TouchableOpacity>
                    ))}
                  </ScrollView>
                </View>
                <View style={s.selectorList}>
                  {teamDepartmentRows.map((department: any) => {
                    const selected = teamForm.department_id === department.id;
                    return (
                      <TouchableOpacity key={department.id} style={[s.selectorRow, selected && s.selectorRowActive]} onPress={() => setTeamForm({ ...teamForm, department_id: department.id, leader_employee_id: '' })}>
                        <View style={s.selectorIcon}><Ionicons name="business-outline" size={18} color="#046A4D" /></View>
                        <View style={{ flex: 1 }}>
                          <Text style={s.selectorTitle}>{department.name}</Text>
                          <Text style={s.selectorMeta}>Head: {department.head_name || department.head_employee_id || '-'} | {getDepartmentMemberCount(department.id)} employees | {getTeamsForDepartment(department.id).length} teams</Text>
                        </View>
                        <Ionicons name={selected ? 'checkmark-circle' : 'ellipse-outline'} size={20} color={selected ? '#046A4D' : '#8FA39A'} />
                      </TouchableOpacity>
                    );
                  })}
                  {teamDepartmentRows.length === 0 && <Text style={s.noData}>No departments match this filter.</Text>}
                </View>
              </View>
              <View style={s.flowStepCard}>
                <Text style={s.flowStepLabel}>Step 2</Text>
                <Text style={s.flowStepTitle}>Name the team</Text>
                <TextInput style={s.formInput} value={teamForm.name} placeholder="e.g. Field Sales, Motor Claims" placeholderTextColor="#8FA39A"
                  onChangeText={v => setTeamForm({ ...teamForm, name: v })} />
              </View>
              <View style={s.flowStepCard}>
                <Text style={s.flowStepLabel}>Step 3</Text>
                <Text style={s.flowStepTitle}>Choose the team leader{selectedTeamDepartment ? ` from ${selectedTeamDepartment.name}` : ''}</Text>
                <View style={s.selectorToolbar}>
                  <View style={s.selectorSearch}>
                    <Ionicons name="search-outline" size={18} color="#566A5F" />
                    <TextInput
                      style={s.selectorSearchInput}
                      placeholder="Search eligible employees"
                      placeholderTextColor="#8FA39A"
                      value={teamLeaderQuery}
                      onChangeText={setTeamLeaderQuery}
                    />
                  </View>
                  <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.orgToolbarChips}>
                    {[
                      { key: 'name', label: 'Name' },
                      { key: 'department', label: 'Department' },
                      { key: 'designation', label: 'Role' },
                    ].map((option) => (
                      <TouchableOpacity key={option.key} style={[s.filterChip, teamLeaderSort === option.key && s.filterChipActive]} onPress={() => setTeamLeaderSort(option.key as any)}>
                        <Text style={[s.filterChipText, teamLeaderSort === option.key && s.filterChipTextActive]}>Sort {option.label}</Text>
                      </TouchableOpacity>
                    ))}
                  </ScrollView>
                </View>
                <View style={s.selectorList}>
                  {teamLeaderRows.map((emp: any) => {
                    const selected = teamForm.leader_employee_id === emp.employee_id;
                    return (
                      <TouchableOpacity key={emp.id || emp.employee_id} style={[s.selectorRow, selected && s.selectorRowActive]} onPress={() => setTeamForm({ ...teamForm, leader_employee_id: emp.employee_id })}>
                        <View style={s.selectorAvatar}><Text style={s.selectorAvatarText}>{(emp.name || emp.email || 'E')[0]}</Text></View>
                        <View style={{ flex: 1 }}>
                          <Text style={s.selectorTitle}>{emp.name || emp.email}</Text>
                          <Text style={s.selectorMeta}>{emp.employee_id || '-'} | {emp.designation || 'No role'} | {emp.department || 'Unmapped'}</Text>
                        </View>
                        <Ionicons name={selected ? 'checkmark-circle' : 'ellipse-outline'} size={20} color={selected ? '#046A4D' : '#8FA39A'} />
                      </TouchableOpacity>
                    );
                  })}
                  {!teamForm.department_id && <Text style={s.noData}>Choose a department first to see eligible team leaders.</Text>}
                  {teamForm.department_id && teamLeaderRows.length === 0 && <Text style={s.noData}>No employees match this department and filter.</Text>}
                </View>
              </View>
              <View style={s.modalActionBar}>
                {editingTeam && (
                  <TouchableOpacity style={s.archiveBtn} onPress={() => handleDeleteTeam(editingTeam)}>
                    <Ionicons name="archive-outline" size={18} color="#C62B3A" />
                    <Text style={s.archiveBtnText}>Archive Team</Text>
                  </TouchableOpacity>
                )}
                <TouchableOpacity style={[s.submitBtn, s.modalPrimaryAction]} onPress={handleSaveTeam}>
                  <Text style={s.submitBtnText}>{editingTeam ? 'Update Team' : 'Create Team'}</Text>
                </TouchableOpacity>
              </View>
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* ===== CREATE VOUCHER MODAL ===== */}
      <Modal visible={showCreateVoucher} animationType="slide" transparent>
        <View style={s.modalOverlay}>
          <View style={[s.modalContent, { flex: 1 }]}>
            <View style={s.modalHeader}>
              <Text style={s.modalTitle}>Create UPI Voucher</Text>
              <TouchableOpacity onPress={() => setShowCreateVoucher(false)}><Ionicons name="close" size={24} color="#101C17" /></TouchableOpacity>
            </View>
            <ScrollView style={{ flex: 1 }} showsVerticalScrollIndicator contentContainerStyle={{ paddingBottom: 40 }}>
              {/* Search and Filter */}
              <View style={s.formGroup}>
                <Text style={s.formLabel}>Search Employee</Text>
                <TextInput style={s.formInput} placeholder="Search by name..." placeholderTextColor="#8FA39A"
                  value={employeeSearchQuery} onChangeText={setEmployeeSearchQuery} />
              </View>
              <View style={s.formGroup}>
                <Text style={s.formLabel}>Filter by Department</Text>
                <TextInput style={s.formInput} placeholder="Enter department..." placeholderTextColor="#8FA39A"
                  value={employeeDeptFilter} onChangeText={setEmployeeDeptFilter} />
              </View>
              
              <View style={s.formGroup}>
                <Text style={s.formLabel}>Select Employee *</Text>
                <ScrollView style={{ maxHeight: 200, borderWidth: 1, borderColor: '#E4F4EE', borderRadius: 10, backgroundColor: '#fff' }}>
                  {employees
                    .filter(emp => {
                      const nameMatch = !employeeSearchQuery || emp.name?.toLowerCase().includes(employeeSearchQuery.toLowerCase());
                      const deptMatch = !employeeDeptFilter || emp.department?.toLowerCase().includes(employeeDeptFilter.toLowerCase());
                      return nameMatch && deptMatch;
                    })
                    .map(emp => (
                      <TouchableOpacity key={emp.employee_id}
                        style={[{ padding: 12, borderBottomWidth: 1, borderBottomColor: '#E4F4EE' },
                          voucherForm.employee_id === emp.employee_id && { backgroundColor: '#E4F4EE' }]}
                        onPress={() => setVoucherForm({ ...voucherForm, employee_id: emp.employee_id })}>
                        <Text style={{ fontFamily: FONT.regular, fontSize: 18, fontWeight: 'normal', color: '#101C17' }}>{emp.name}</Text>
                        <Text style={{ fontFamily: FONT.regular, fontSize: 14, color: '#566A5F', marginTop: 2 }}>
                          {emp.email} | {emp.department || 'No Dept'} | {emp.designation || 'N/A'}
                        </Text>
                      </TouchableOpacity>
                    ))}
                  {employees.filter(emp => {
                    const nameMatch = !employeeSearchQuery || emp.name?.toLowerCase().includes(employeeSearchQuery.toLowerCase());
                    const deptMatch = !employeeDeptFilter || emp.department?.toLowerCase().includes(employeeDeptFilter.toLowerCase());
                    return nameMatch && deptMatch;
                  }).length === 0 && (
                    <Text style={{ padding: 20, textAlign: 'center', color: '#8FA39A' }}>No employees found</Text>
                  )}
                </ScrollView>
              </View>
              
              <View style={s.formGroup}>
                <Text style={s.formLabel}>Employee ID * (Auto-selected)</Text>
                <TextInput style={[s.formInput, { backgroundColor: '#eef6f3' }]} placeholderTextColor="#8FA39A"
                  value={voucherForm.employee_id} editable={false} />
              </View>
              <View style={s.formGroup}>
                <Text style={s.formLabel}>Voucher Name *</Text>
                <TextInput style={s.formInput} placeholder="e.g. Food Allowance" placeholderTextColor="#8FA39A"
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
                <TextInput style={s.formInput} placeholder="5000" placeholderTextColor="#8FA39A" keyboardType="numeric"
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
                  <Ionicons name="calendar-outline" size={20} color="#566A5F" />
                  <Text style={[s.datePickerText, !voucherForm.expiry && { color: '#8FA39A' }]}>
                    {voucherForm.expiry || 'Select Expiry Date'}
                  </Text>
                </TouchableOpacity>
              </View>
              <View style={s.formGroup}>
                <Text style={s.formLabel}>UPI ID (optional)</Text>
                <TextInput style={s.formInput} placeholder="e.g. user@upi" placeholderTextColor="#8FA39A"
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
                <Ionicons name="close" size={24} color="#101C17" />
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
                {selectedEmployeeFilter === 'all' && <Ionicons name="checkmark" size={20} color="#046A4D" />}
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
                  {selectedEmployeeFilter === emp.employee_id && <Ionicons name="checkmark" size={20} color="#046A4D" />}
                </TouchableOpacity>
              ))}
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* ===== JOINING DATE PICKER MODAL ===== */}
      <Modal visible={showJoiningDatePicker} animationType="slide" transparent>
        <View style={s.modalOverlay}>
          <View style={[s.calendarModalContent, { maxHeight: '90%' }]}>
            <View style={s.modalHeader}>
              <Text style={s.modalTitle}>Select Joining Date</Text>
              <TouchableOpacity onPress={() => { setShowJoiningDatePicker(false); setShowJoiningYearPicker(false); }}>
                <Ionicons name="close" size={24} color="#101C17" />
              </TouchableOpacity>
            </View>
            <TouchableOpacity
              style={s.yearJumpBtn}
              onPress={() => setShowJoiningYearPicker(!showJoiningYearPicker)}
            >
              <Ionicons name="calendar" size={18} color="#fff" />
              <Text style={s.yearJumpText}>
                {showJoiningYearPicker ? 'Back to Calendar' : `Jump to Year: ${joiningCalYear}`}
              </Text>
              <Ionicons name={showJoiningYearPicker ? 'arrow-back' : 'chevron-down'} size={18} color="#fff" />
            </TouchableOpacity>
            {showJoiningYearPicker ? (
              <ScrollView showsVerticalScrollIndicator style={{ flex: 1 }}>
                <View style={s.yearGrid}>
                  {Array.from({ length: 50 }, (_, i) => new Date().getFullYear() - i).map(year => (
                    <TouchableOpacity
                      key={year}
                      style={[s.yearCell, year === joiningCalYear && s.yearCellActive]}
                      onPress={() => { setJoiningCalYear(year); setShowJoiningYearPicker(false); }}
                    >
                      <Text style={[s.yearCellText, year === joiningCalYear && s.yearCellTextActive]}>{year}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
              </ScrollView>
            ) : (
              <Calendar
                key={`joining-${joiningCalYear}-${joiningCalMonth}`}
                current={`${joiningCalYear}-${String(joiningCalMonth).padStart(2, '0')}-01`}
                onDayPress={(day: any) => {
                  setEmpForm({ ...empForm, joining_date: day.dateString });
                  setShowJoiningDatePicker(false);
                  setShowJoiningYearPicker(false);
                }}
                onMonthChange={(month: any) => { setJoiningCalYear(month.year); setJoiningCalMonth(month.month); }}
                markedDates={empForm.joining_date ? { [empForm.joining_date]: { selected: true, selectedColor: '#046A4D' } } : {}}
                theme={{ todayTextColor: '#0A8F63', selectedDayBackgroundColor: '#046A4D', arrowColor: '#046A4D', textDayfontWeight: '400', textMonthfontWeight: '400', textDayHeaderfontWeight: '400' }}
              />
            )}
          </View>
        </View>
      </Modal>

      {/* ===== VOUCHER EXPIRY DATE PICKER MODAL ===== */}
      <Modal visible={showVoucherExpiryPicker} animationType="slide" transparent>
        <View style={s.modalOverlay}>
          <View style={[s.calendarModalContent, { maxHeight: '90%' }]}>
            <View style={s.modalHeader}>
              <Text style={s.modalTitle}>Select Expiry Date</Text>
              <TouchableOpacity onPress={() => { setShowVoucherExpiryPicker(false); setShowExpiryYearPicker(false); }}>
                <Ionicons name="close" size={24} color="#101C17" />
              </TouchableOpacity>
            </View>
            <TouchableOpacity
              style={s.yearJumpBtn}
              onPress={() => setShowExpiryYearPicker(!showExpiryYearPicker)}
            >
              <Ionicons name="calendar" size={18} color="#fff" />
              <Text style={s.yearJumpText}>
                {showExpiryYearPicker ? 'Back to Calendar' : `Jump to Year: ${expiryCalYear}`}
              </Text>
              <Ionicons name={showExpiryYearPicker ? 'arrow-back' : 'chevron-down'} size={18} color="#fff" />
            </TouchableOpacity>
            {showExpiryYearPicker ? (
              <ScrollView showsVerticalScrollIndicator style={{ flex: 1 }}>
                <View style={s.yearGrid}>
                  {Array.from({ length: 10 }, (_, i) => new Date().getFullYear() + i).map(year => (
                    <TouchableOpacity
                      key={year}
                      style={[s.yearCell, year === expiryCalYear && s.yearCellActive]}
                      onPress={() => { setExpiryCalYear(year); setShowExpiryYearPicker(false); }}
                    >
                      <Text style={[s.yearCellText, year === expiryCalYear && s.yearCellTextActive]}>{year}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
              </ScrollView>
            ) : (
              <Calendar
                key={`expiry-${expiryCalYear}-${expiryCalMonth}`}
                current={`${expiryCalYear}-${String(expiryCalMonth).padStart(2, '0')}-01`}
                onDayPress={(day: any) => {
                  setVoucherForm({ ...voucherForm, expiry: day.dateString });
                  setShowVoucherExpiryPicker(false);
                  setShowExpiryYearPicker(false);
                }}
                onMonthChange={(month: any) => { setExpiryCalYear(month.year); setExpiryCalMonth(month.month); }}
                markedDates={voucherForm.expiry ? { [voucherForm.expiry]: { selected: true, selectedColor: '#046A4D' } } : {}}
                minDate={new Date().toISOString().split('T')[0]}
                theme={{ todayTextColor: '#0A8F63', selectedDayBackgroundColor: '#046A4D', arrowColor: '#046A4D', textDayfontWeight: '400', textMonthfontWeight: '400', textDayHeaderfontWeight: '400' }}
              />
            )}
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}


const s = StyleSheet.create({
  // Layout
  container: { flex: 1, height: Platform.OS === 'web' ? '100vh' : undefined, minHeight: 0, flexDirection: 'row', backgroundColor: '#F7F9F8', overflow: 'hidden' },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center' },

  // Sidebar — dark navy matching admin panel
  sidebar: { width: 220, height: Platform.OS === 'web' ? '100vh' : undefined, paddingHorizontal: 0, paddingTop: 22, paddingBottom: 24, flexDirection: 'column', backgroundColor: '#fff', borderRightWidth: 1, borderRightColor: '#E8F5EF' },
  sideBrand: { paddingHorizontal: 24, paddingBottom: 22, marginBottom: 10, flexDirection: 'row', alignItems: 'center', gap: 12 },
  sideBrandIcon: { width: 42, height: 42, borderRadius: 12, backgroundColor: '#F1F7F4', justifyContent: 'center', alignItems: 'center', borderWidth: 1, borderColor: '#E4F4EE' },
  sideBrandLogo: { width: 34, height: 34 },
  sideBrandLogoOnly: { marginHorizontal: 24, marginBottom: 18, minHeight: 82, alignItems: 'center', justifyContent: 'center', padding: 0 },
  sideBrandLogoFull: { width: '100%', height: 72 },
  sideTitle: { fontFamily: FONT.regular, fontSize: 18, fontWeight: 'normal', color: '#101C17' },
  sideSub: { fontFamily: FONT.regular, fontSize: 11, color: '#566A5F', marginTop: 2 },
  menuLabel: { fontFamily: FONT.regular, fontSize: 12, fontWeight: 'normal', color: '#8FA39A', textTransform: 'uppercase', letterSpacing: 1, marginBottom: 8, paddingHorizontal: 24, marginTop: 8 },
  menuItem: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 14, marginHorizontal: 16, borderRadius: 12, marginBottom: 8, gap: 14 },
  menuItemActive: { backgroundColor: '#F1F7F4', borderWidth: 1, borderColor: '#BFE6D5' },
  menuItemText: { fontFamily: FONT.regular, fontSize: 18, fontWeight: 'normal', color: '#2D3F35' },
  menuItemTextActive: { color: '#046A4D', fontWeight: '400' },
  signoutBtn: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 14, marginHorizontal: 16, borderRadius: 8, gap: 10, marginTop: 12, backgroundColor: '#fff', borderWidth: 1, borderColor: '#F5C9CE' },
  signoutText: { fontFamily: FONT.regular, fontSize: 18, fontWeight: 'normal', color: '#C62B3A' },

  // Main area
  main: { flex: 1, minHeight: 0, flexDirection: 'column' },
  topBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: '#fff', borderBottomWidth: 1, borderBottomColor: '#E8F5EF', paddingHorizontal: 28, paddingVertical: 22 },
  topBarTitle: { fontFamily: FONT.regular, fontSize: 22, fontWeight: 'normal', color: '#101C17' },
  topBarSub: { fontFamily: FONT.regular, fontSize: 15, color: '#566A5F', marginTop: 6 },
  topBarActions: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  headerGhostBtn: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: '#fff', borderWidth: 1, borderColor: '#BFE6D5', borderRadius: 10, paddingHorizontal: 16, paddingVertical: 12 },
  headerGhostText: { fontFamily: FONT.regular, fontSize: 13, fontWeight: 'normal', color: '#046A4D' },
  headerAvatar: { width: 42, height: 42, borderRadius: 21, backgroundColor: '#eef2f7', alignItems: 'center', justifyContent: 'center' },
  headerAvatarText: { fontFamily: FONT.regular, color: '#566A5F', fontWeight: 'normal', fontSize: 15 },
  scroll: { flex: 1, minHeight: 0 },
  scrollInner: { padding: 22, paddingBottom: 72 },
  loadBanner: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: '#FAF1DF', borderWidth: 1, borderColor: '#fcd34d', borderRadius: 8, paddingHorizontal: 14, paddingVertical: 12, marginBottom: 14 },
  loadBannerText: { fontFamily: FONT.regular, flex: 1, color: '#8F4A0A', fontSize: 13, fontWeight: 'normal' },
  loadBannerAction: { backgroundColor: '#fff', borderWidth: 1, borderColor: '#fbbf24', borderRadius: 8, paddingHorizontal: 12, paddingVertical: 7 },
  loadBannerActionText: { fontFamily: FONT.regular, color: '#8F4A0A', fontSize: 12, fontWeight: 'normal' },

  // Stats
  statsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 16, marginBottom: 16 },
  statCard: { flex: 1, minWidth: 150, minHeight: 108, borderRadius: 8, padding: 18, alignItems: 'flex-start', backgroundColor: '#fff', borderWidth: 1, borderColor: '#E8F5EF' },
  statIcon: { width: 54, height: 54, borderRadius: 12, alignItems: 'center', justifyContent: 'center', marginBottom: 10 },
  statNum: { fontFamily: FONT.regular, fontSize: 25, fontWeight: 'normal', color: '#101C17', marginTop: 3 },
  statLabel: { fontFamily: FONT.regular, fontSize: 14, color: '#566A5F', marginTop: 0, fontWeight: 'normal' },

  // Section
  sectionTitle: { fontFamily: FONT.regular, fontSize: 17, fontWeight: 'normal', color: '#101C17', marginBottom: 6 },
  sectionSubtitle: { fontFamily: FONT.regular, fontSize: 14, color: '#566A5F', marginBottom: 12 },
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
  dashboardGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 16, marginBottom: 16 },
  panel: { flexGrow: 1, flexBasis: '34%', minWidth: 280, backgroundColor: '#fff', borderRadius: 8, padding: 18, borderWidth: 1, borderColor: '#E8F5EF' },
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

  // Quick actions
  actionsRow: { flexDirection: 'row', gap: 8, marginBottom: 12 },
  actionBtn: { flex: 1, backgroundColor: '#fff', borderRadius: 10, padding: 14, alignItems: 'center', borderWidth: 1, borderColor: '#E4F4EE', gap: 6 },
  actionText: { fontFamily: FONT.regular, fontSize: 13, fontWeight: 'normal', color: '#101C17', textAlign: 'center' },

  // Buttons
  addBtn: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#046A4D', paddingHorizontal: 12, paddingVertical: 8, borderRadius: 8, gap: 6 },
  addBtnText: { fontFamily: FONT.regular, fontSize: 18, fontWeight: 'normal', color: '#fff' },
  templateBtn: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#F1F7F4', paddingHorizontal: 10, paddingVertical: 7, borderRadius: 7, gap: 4, borderWidth: 1, borderColor: '#046A4D' },
  templateBtnText: { fontFamily: FONT.regular, fontSize: 12, fontWeight: 'normal', color: '#046A4D' },
  uploadBtn: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#F1F7F4', paddingHorizontal: 10, paddingVertical: 7, borderRadius: 7, gap: 4, borderWidth: 1, borderColor: '#0A8F63' },
  uploadBtnText: { fontFamily: FONT.regular, fontSize: 12, fontWeight: 'normal', color: '#0A8F63' },
  orgPanel: { backgroundColor: '#fff', borderRadius: 8, borderWidth: 1, borderColor: '#E8F5EF', padding: 14, marginBottom: 16 },
  orgPanelHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12, marginBottom: 12 },
  orgHint: { fontFamily: FONT.regular, color: '#566A5F', fontSize: 12, marginTop: 4 },
  orgActions: { flexDirection: 'row', gap: 8, flexWrap: 'wrap', justifyContent: 'flex-end' },
  orgToolbar: { borderTopWidth: 1, borderTopColor: '#E8F5EF', paddingTop: 12, marginBottom: 12, gap: 10 },
  orgSearchBox: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: '#F7F9F8', borderRadius: 8, borderWidth: 1, borderColor: '#E4F4EE', paddingHorizontal: 12 },
  orgSearchInput: { fontFamily: FONT.regular, flex: 1, minHeight: 40, fontSize: 13, color: '#101C17' },
  orgToolbarChips: { gap: 8, paddingRight: 8 },
  orgGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  orgCard: { flexGrow: 1, flexBasis: '31%', minWidth: 260, backgroundColor: '#F7F9F8', borderWidth: 1, borderColor: '#E4F4EE', borderRadius: 8, padding: 12 },
  orgCardTop: { flexDirection: 'row', alignItems: 'flex-start', gap: 8, marginBottom: 10 },
  orgCardActions: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  orgCardTitle: { fontFamily: FONT.regular, fontSize: 18, fontWeight: 'normal', color: '#101C17' },
  orgCardMeta: { fontFamily: FONT.regular, fontSize: 13, color: '#566A5F', marginTop: 3 },
  orgEmpty: { borderWidth: 1, borderColor: '#E4F4EE', borderStyle: 'dashed', borderRadius: 8, padding: 14, backgroundColor: '#F7F9F8' },
  orgEmptySmall: { borderTopWidth: 1, borderTopColor: '#E5ECE8', paddingVertical: 10 },
  orgEmptySmallText: { fontFamily: FONT.regular, color: '#566A5F', fontSize: 11, fontWeight: 'normal' },
  iconActionLight: { width: 30, height: 30, borderRadius: 8, alignItems: 'center', justifyContent: 'center', backgroundColor: '#F1F7F4', borderWidth: 1, borderColor: '#BFE6D5' },
  iconActionDangerLight: { width: 30, height: 30, borderRadius: 8, alignItems: 'center', justifyContent: 'center', backgroundColor: '#FBE9EB', borderWidth: 1, borderColor: '#F5C9CE' },
  teamRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 8, borderTopWidth: 1, borderTopColor: '#E5ECE8' },
  teamInlineActions: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  teamName: { fontFamily: FONT.regular, fontSize: 18, fontWeight: 'normal', color: '#101C17' },
  teamAddBtn: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: 4, marginTop: 8, paddingHorizontal: 9, paddingVertical: 6, borderRadius: 7, backgroundColor: '#F1F7F4' },
  teamAddText: { fontFamily: FONT.regular, fontSize: 11, fontWeight: 'normal', color: '#046A4D' },

  // Cards
  card: { backgroundColor: '#fff', borderRadius: 14, padding: 16, marginBottom: 10, borderWidth: 1, borderColor: '#E8F5EF' },
  blockedCard: { borderColor: '#B45F06', backgroundColor: '#FAF1DF' },
  cardRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  cardTitle: { fontFamily: FONT.regular, fontSize: 15, fontWeight: 'normal', color: '#101C17' },
  cardSub: { fontFamily: FONT.regular, fontSize: 11, color: '#566A5F', marginTop: 1 },
  cardMeta: { fontFamily: FONT.regular, fontSize: 10, color: '#8FA39A', marginTop: 2 },
  cardAmount: { fontFamily: FONT.regular, fontSize: 17, fontWeight: 'normal', color: '#101C17', marginTop: 2 },
  cardDate: { fontFamily: FONT.regular, fontSize: 10, color: '#8FA39A', marginTop: 1 },
  cardActions: { flexDirection: 'row', justifyContent: 'flex-end', flexWrap: 'wrap', gap: 8, paddingTop: 8, borderTopWidth: 1, borderTopColor: '#F1F7F4', marginTop: 8 },

  // Avatars & icons
  avatar: { width: 38, height: 38, borderRadius: 19, backgroundColor: '#046A4D', justifyContent: 'center', alignItems: 'center' },
  avatarText: { fontFamily: FONT.regular, fontSize: 17, fontWeight: 'normal', color: '#fff' },
  voucherIcon: { width: 38, height: 38, borderRadius: 10, justifyContent: 'center', alignItems: 'center' },

  // Badges & actions
  badge: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 8 },
  badgeText: { fontFamily: FONT.regular, fontSize: 12, fontWeight: 'normal' },
  blockedBadge: { fontFamily: FONT.regular, backgroundColor: '#C62B3A', color: '#fff', paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999, fontSize: 12, fontWeight: 'normal', overflow: 'hidden' },
  scoreBadge: { fontFamily: FONT.regular, backgroundColor: '#F1F7F4', color: '#046A4D', paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999, borderWidth: 1, borderColor: '#BFE6D5', fontSize: 11, fontWeight: 'normal', overflow: 'hidden' },
  actionRow: { flexDirection: 'row', gap: 6, marginTop: 8, paddingTop: 8, borderTopWidth: 1, borderTopColor: '#F1F7F4' },
  actionSmall: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 10, paddingVertical: 6, borderRadius: 7, gap: 4 },
  actionSmallText: { fontFamily: FONT.regular, fontSize: 18, fontWeight: 'normal', color: '#fff' },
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
  chipScroll: { gap: 8, paddingRight: 8 },
  mappingHint: { fontFamily: FONT.regular, fontSize: 11, color: '#566A5F', marginTop: 6, fontWeight: 'normal' },
  statusBadge: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 6, alignItems: 'center' },
  statusText: { fontFamily: FONT.regular, fontSize: 12, fontWeight: 'normal', textTransform: 'capitalize' },

  // Empty state
  empty: { alignItems: 'center', paddingVertical: 40 },
  emptyText: { fontFamily: FONT.regular, fontSize: 13, color: '#8FA39A', marginTop: 8 },

  // Reports
  reportCard: { backgroundColor: '#fff', borderRadius: 10, padding: 14, marginBottom: 12, borderWidth: 1, borderColor: '#E4F4EE' },
  reportTitle: { fontFamily: FONT.regular, fontSize: 20, fontWeight: 'normal', color: '#101C17' },
  reportHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 },
  reportRow: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 6, borderBottomWidth: 1, borderBottomColor: '#F1F7F4' },
  reportLabel: { fontFamily: FONT.regular, fontSize: 15, color: '#566A5F' },
  reportValue: { fontFamily: FONT.regular, fontSize: 17, fontWeight: 'normal', color: '#101C17' },
  reportItem: { paddingVertical: 6, borderBottomWidth: 1, borderBottomColor: '#F7F9F8' },
  reportItemTitle: { fontFamily: FONT.regular, fontSize: 20, fontWeight: 'normal', color: '#101C17' },
  reportItemSub: { fontFamily: FONT.regular, fontSize: 13, color: '#566A5F', marginTop: 2 },

  // Report filters
  filterSection: { backgroundColor: '#F1F7F4', borderRadius: 10, padding: 12, marginBottom: 12 },
  filterRow: { flexDirection: 'row', gap: 12 },
  filterItem: { flex: 1 },
  filterLabel: { fontFamily: FONT.regular, fontSize: 11, fontWeight: 'normal', color: '#566A5F', marginBottom: 5 },
  filterSelect: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: '#fff', borderRadius: 7, borderWidth: 1, borderColor: '#E4F4EE', paddingHorizontal: 10, paddingVertical: 8 },
  filterSelectText: { fontFamily: FONT.regular, fontSize: 13, color: '#101C17' },

  // PDF Button
  pdfBtn: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#046A4D', paddingHorizontal: 10, paddingVertical: 7, borderRadius: 7, gap: 5 },
  pdfBtnText: { fontFamily: FONT.regular, fontSize: 18, fontWeight: 'normal', color: '#fff' },

  // Summary grid
  summaryGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 12 },
  summaryCard: { flex: 1, minWidth: 90, borderRadius: 8, padding: 10, alignItems: 'center' },
  summaryValue: { fontFamily: FONT.regular, fontSize: 20, fontWeight: 'normal', color: '#101C17' },
  summaryLabel: { fontFamily: FONT.regular, fontSize: 12, color: '#566A5F', marginTop: 3 },

  // Table styles
  directoryFilters: { backgroundColor: '#fff', borderRadius: 8, borderWidth: 1, borderColor: '#E8F5EF', padding: 12, marginBottom: 12 },
  directorySearchBox: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: '#F7F9F8', borderRadius: 8, borderWidth: 1, borderColor: '#E4F4EE', paddingHorizontal: 12, marginBottom: 10 },
  directorySearchInput: { fontFamily: FONT.regular, flex: 1, minHeight: 42, fontSize: 13, color: '#101C17' },
  filterChipRow: { gap: 8, paddingRight: 8 },
  filterChip: { height: 34, justifyContent: 'center', borderRadius: 8, borderWidth: 1, borderColor: '#E4F4EE', backgroundColor: '#fff', paddingHorizontal: 12 },
  filterChipActive: { backgroundColor: '#046A4D', borderColor: '#046A4D' },
  filterChipText: { fontFamily: FONT.regular, fontSize: 12, fontWeight: 'normal', color: '#3E5247', textTransform: 'capitalize' },
  filterChipTextActive: { color: '#fff' },
  directoryTableScroll: { marginBottom: 12 },
  directoryTable: { minWidth: 1330, backgroundColor: '#fff', borderRadius: 8, borderWidth: 1, borderColor: '#E8F5EF', overflow: 'hidden' },
  directoryTableHeader: { backgroundColor: '#F1F7F4', borderBottomColor: '#BFE6D5' },
  directoryTableRow: { flexDirection: 'row', alignItems: 'center', minHeight: 58, borderBottomWidth: 1, borderBottomColor: '#F1F7F4' },
  directoryBlockedRow: { backgroundColor: '#FAF1DF' },
  directoryHeaderCell: { fontFamily: FONT.regular, paddingHorizontal: 12, fontSize: 13, fontWeight: 'normal', color: '#3E5247', textTransform: 'uppercase' },
  directoryCell: { minHeight: 58, justifyContent: 'center', paddingHorizontal: 12 },
  directoryPrimary: { fontFamily: FONT.regular, fontSize: 15, fontWeight: 'normal', color: '#101C17' },
  directoryText: { fontFamily: FONT.regular, fontSize: 18, fontWeight: 'normal', color: '#101C17' },
  directoryMuted: { fontFamily: FONT.regular, fontSize: 13, color: '#566A5F', marginTop: 3 },
  directoryStatus: { fontFamily: FONT.regular, alignSelf: 'flex-start', overflow: 'hidden', borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4, fontSize: 11, fontWeight: 'normal' },
  directoryStatusActive: { backgroundColor: '#E4F4EE', color: '#0A6B4A' },
  directoryStatusBlocked: { backgroundColor: '#FBE9EB', color: '#C62B3A' },
  directoryActions: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12 },
  iconAction: { width: 34, height: 34, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  profileDashboardGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginBottom: 14 },
  profileMetricCard: { flexGrow: 1, flexBasis: '46%', minWidth: 136, backgroundColor: '#F7F9F8', borderRadius: 8, borderWidth: 1, borderColor: '#E4F4EE', padding: 12 },
  profileMetricValue: { fontFamily: FONT.regular, color: '#101C17', fontSize: 17, fontWeight: 'normal' },
  profileMetricLabel: { fontFamily: FONT.regular, color: '#566A5F', fontSize: 13, fontWeight: 'normal', marginTop: 4 },
  tableTitle: { fontFamily: FONT.regular, fontSize: 15, fontWeight: 'normal', color: '#101C17', marginBottom: 8, marginTop: 6 },
  tableHeader: { flexDirection: 'row', backgroundColor: '#F1F7F4', paddingVertical: 8, paddingHorizontal: 6, borderRadius: 7, marginBottom: 3 },
  tableHeaderCell: { fontFamily: FONT.regular, fontSize: 11, fontWeight: 'normal', color: '#566A5F' },
  tableRow: { flexDirection: 'row', paddingVertical: 8, paddingHorizontal: 6, borderBottomWidth: 1, borderBottomColor: '#F1F7F4', alignItems: 'center' },
  tableCell: { fontFamily: FONT.regular, fontSize: 12, color: '#101C17' },
  noData: { fontFamily: FONT.regular, textAlign: 'center', paddingVertical: 16, color: '#8FA39A', fontSize: 12 },

  // Month picker modal
  pickerModal: { backgroundColor: '#fff', borderRadius: 14, padding: 16, margin: 20, maxHeight: 400 },
  pickerTitle: { fontFamily: FONT.regular, fontSize: 17, fontWeight: 'normal', color: '#101C17', marginBottom: 12 },
  pickerOption: { paddingVertical: 11, borderBottomWidth: 1, borderBottomColor: '#F1F7F4' },
  pickerOptionText: { fontFamily: FONT.regular, fontSize: 13, color: '#101C17' },
  pickerOptionActive: { color: '#046A4D', fontWeight: '400' },

  // Settings
  settingsCard: { backgroundColor: '#fff', borderRadius: 16, padding: 16, borderWidth: 1, borderColor: '#E4F4EE', marginBottom: 12 },
  settingsSubtitle: { fontFamily: FONT.regular, fontSize: 17, fontWeight: 'normal', color: '#101C17', marginBottom: 4 },
  settingsDesc: { fontFamily: FONT.regular, fontSize: 14, color: '#566A5F', marginBottom: 12 },
  formGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  formGroupHalf: { width: '48%' },
  logoBrandingRow: { flexDirection: 'row', alignItems: 'center', gap: 16, paddingTop: 4 },
  logoPreviewBox: { width: 92, height: 82, borderRadius: 14, backgroundColor: '#F7F9F8', borderWidth: 1, borderColor: '#E4F4EE', alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  logoPreviewImage: { width: '88%', height: '88%' },
  logoActionRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 12, flexWrap: 'wrap' },
  logoRemoveBtn: { flexDirection: 'row', alignItems: 'center', gap: 7, backgroundColor: '#FBE9EB', borderWidth: 1, borderColor: '#F5C9CE', borderRadius: 10, paddingHorizontal: 14, paddingVertical: 11 },
  logoRemoveText: { fontFamily: FONT.regular, fontSize: 13, fontWeight: 'normal', color: '#C62B3A' },
  facilityTitle: { fontFamily: FONT.regular, fontSize: 18, fontWeight: 'normal', color: '#101C17' },
  facilityDesc: { fontFamily: FONT.regular, fontSize: 14, color: '#566A5F', marginTop: 4 },
  sumAssuredBox: { borderWidth: 1, borderColor: '#E5ECE8', backgroundColor: '#F7F9F8', borderRadius: 10, padding: 12, marginBottom: 12 },
  sumAssuredRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 8 },
  sumAssuredDept: { fontFamily: FONT.regular, flex: 1, fontSize: 15, fontWeight: 'normal', color: '#101C17' },
  sumAssuredInput: { flex: 1.1, marginBottom: 0, backgroundColor: '#fff' },
  slabItem: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: '#F7F9F8', borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, borderWidth: 1, borderColor: '#E5ECE8' },
  slabTitle: { fontFamily: FONT.regular, fontSize: 15, fontWeight: 'normal', color: '#101C17' },
  slabDesc: { fontFamily: FONT.regular, fontSize: 11, color: '#566A5F', marginTop: 2 },
  removeBtn: { width: 34, height: 34, borderRadius: 17, backgroundColor: '#FBE9EB', justifyContent: 'center', alignItems: 'center' },
  secondaryBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', alignSelf: 'flex-start', backgroundColor: '#F1F7F4', paddingHorizontal: 12, paddingVertical: 8, borderRadius: 8, gap: 6 },
  secondaryBtnText: { fontFamily: FONT.regular, fontSize: 12, fontWeight: 'normal', color: '#046A4D' },
  saveBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', backgroundColor: '#046A4D', paddingVertical: 12, borderRadius: 10, gap: 8, marginTop: 4 },
  saveBtnInline: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', backgroundColor: '#046A4D', paddingHorizontal: 14, paddingVertical: 9, borderRadius: 9, gap: 8 },
  saveBtnText: { fontFamily: FONT.regular, fontSize: 18, fontWeight: 'normal', color: '#fff' },

  // Modals
  modalOverlay: { flex: 1, backgroundColor: 'rgba(16,32,31,0.52)', justifyContent: 'flex-end' },
  modalContent: { backgroundColor: '#fff', borderTopLeftRadius: 20, borderTopRightRadius: 20, padding: 20, maxHeight: '85%' },
  modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 },
  modalTitle: { fontFamily: FONT.regular, fontSize: 18, fontWeight: 'normal', color: '#101C17' },
  modalActionBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 10, flexWrap: 'wrap', marginTop: 4 },
  modalPrimaryAction: { marginTop: 0, marginBottom: 0, minWidth: 180 },
  archiveBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, backgroundColor: '#FBE9EB', borderWidth: 1, borderColor: '#F5C9CE', borderRadius: 10, paddingHorizontal: 14, paddingVertical: 12 },
  archiveBtnText: { fontFamily: FONT.regular, fontSize: 13, fontWeight: 'normal', color: '#C62B3A' },
  flowStepCard: { backgroundColor: '#fff', borderRadius: 8, borderWidth: 1, borderColor: '#E4F4EE', padding: 14, marginBottom: 12 },
  flowStepLabel: { fontFamily: FONT.regular, color: '#046A4D', fontSize: 13, fontWeight: 'normal', textTransform: 'uppercase', marginBottom: 4 },
  flowStepTitle: { fontFamily: FONT.regular, color: '#101C17', fontSize: 17, fontWeight: 'normal', marginBottom: 10 },
  selectorToolbar: { gap: 10, marginBottom: 10 },
  selectorSearch: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: '#F7F9F8', borderRadius: 8, borderWidth: 1, borderColor: '#E4F4EE', paddingHorizontal: 12 },
  selectorSearchInput: { fontFamily: FONT.regular, flex: 1, minHeight: 40, fontSize: 13, color: '#101C17' },
  selectorList: { maxHeight: 280, borderWidth: 1, borderColor: '#E4F4EE', borderRadius: 8, overflow: 'hidden', backgroundColor: '#fff' },
  selectorRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 12, paddingVertical: 11, borderBottomWidth: 1, borderBottomColor: '#F1F7F4' },
  selectorRowActive: { backgroundColor: '#F1F7F4' },
  selectorAvatar: { width: 34, height: 34, borderRadius: 17, backgroundColor: '#E4F4EE', alignItems: 'center', justifyContent: 'center' },
  selectorAvatarText: { fontFamily: FONT.regular, color: '#046A4D', fontSize: 13, fontWeight: 'normal' },
  selectorIcon: { width: 34, height: 34, borderRadius: 8, backgroundColor: '#F1F7F4', alignItems: 'center', justifyContent: 'center' },
  selectorTitle: { fontFamily: FONT.regular, fontSize: 15, fontWeight: 'normal', color: '#101C17' },
  selectorMeta: { fontFamily: FONT.regular, fontSize: 11, fontWeight: 'normal', color: '#566A5F', marginTop: 3 },
  formGroup: { marginBottom: 12 },
  formLabel: { fontFamily: FONT.regular, fontSize: 12, fontWeight: 'normal', color: '#374b47', marginBottom: 5 },
  formInput: { fontFamily: FONT.regular, backgroundColor: '#F7F9F8', borderRadius: 8, borderWidth: 1, borderColor: '#E4F4EE', paddingHorizontal: 12, paddingVertical: 10, fontSize: 13, color: '#101C17' },
  passwordInputRow: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#F7F9F8', borderRadius: 8, borderWidth: 1, borderColor: '#E4F4EE' },
  passwordInput: { flex: 1, borderWidth: 0, backgroundColor: 'transparent' },
  eyeBtn: { width: 42, alignItems: 'center', justifyContent: 'center', alignSelf: 'stretch' },
  documentUploadBtn: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: '#F7F9F8', borderRadius: 8, borderWidth: 1, borderStyle: 'dashed', borderColor: '#BFE6D5', paddingHorizontal: 12, paddingVertical: 12 },
  documentUploadText: { fontFamily: FONT.regular, flex: 1, fontSize: 13, fontWeight: 'normal', color: '#566A5F' },
  documentUploadTextActive: { fontFamily: FONT.regular, flex: 1, fontSize: 13, fontWeight: 'normal', color: '#0A6B4A' },
  categoryRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 7 },
  categoryChip: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: 18, backgroundColor: '#F1F7F4', borderWidth: 1, borderColor: '#E4F4EE' },
  categoryChipActive: { backgroundColor: '#046A4D', borderColor: '#046A4D' },
  categoryChipText: { fontFamily: FONT.regular, fontSize: 18, fontWeight: 'normal', color: '#101C17', textTransform: 'capitalize' },
  submitBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', backgroundColor: '#046A4D', paddingVertical: 12, borderRadius: 10, marginTop: 8, marginBottom: 16 },
  submitBtnText: { fontFamily: FONT.regular, fontSize: 18, fontWeight: 'normal', color: '#fff' },

  // Employee Detail
  profileHeader: { alignItems: 'center', paddingVertical: 14 },
  profileName: { fontFamily: FONT.regular, fontSize: 22, fontWeight: 'normal', color: '#101C17', marginTop: 10 },
  profileSub: { fontFamily: FONT.regular, fontSize: 13, color: '#566A5F', marginTop: 3 },
  profileBadgeRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', flexWrap: 'wrap', gap: 8, marginTop: 10 },
  detailRow: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 9, borderBottomWidth: 1, borderBottomColor: '#F1F7F4' },
  detailLabel: { fontFamily: FONT.regular, fontSize: 13, color: '#566A5F' },
  detailValue: { fontFamily: FONT.regular, fontSize: 15, fontWeight: 'normal', color: '#101C17' },

  // Picker items
  pickerItem: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 12, paddingHorizontal: 14, borderBottomWidth: 1, borderBottomColor: '#F1F7F4' },
  pickerItemActive: { backgroundColor: '#F1F7F4' },
  pickerItemText: { fontFamily: FONT.regular, fontSize: 14, color: '#101C17' },
  pickerItemTextActive: { fontWeight: '400', color: '#046A4D' },

  // Date Picker
  datePickerButton: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#F7F9F8', borderRadius: 8, borderWidth: 1, borderColor: '#E4F4EE', paddingHorizontal: 12, paddingVertical: 10, gap: 8 },
  datePickerText: { fontFamily: FONT.regular, fontSize: 13, color: '#101C17', flex: 1 },
  calendarModalContent: { backgroundColor: '#fff', borderTopLeftRadius: 20, borderTopRightRadius: 20, padding: 18, paddingBottom: 36 },
  yearJumpBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', backgroundColor: '#046A4D', paddingHorizontal: 16, paddingVertical: 12, borderRadius: 10, gap: 8, marginBottom: 12 },
  yearJumpText: { fontFamily: FONT.regular, fontSize: 18, fontWeight: 'normal', color: '#fff' },
  yearGrid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 8, padding: 8 },
  yearCell: { paddingHorizontal: 16, paddingVertical: 12, borderRadius: 8, backgroundColor: '#eef6f3', minWidth: 72, alignItems: 'center' },
  yearCellActive: { backgroundColor: '#046A4D' },
  yearCellText: { fontFamily: FONT.regular, fontSize: 17, fontWeight: 'normal', color: '#101C17' },
  yearCellTextActive: { color: '#fff' },
});

// Mobile layout (screen narrower than 820px)
const m = StyleSheet.create({
  topWrap: { backgroundColor: '#fff', paddingTop: 10, paddingBottom: 8, borderBottomWidth: 1, borderBottomColor: '#E8F5EF' },
  topRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12 },
  logo: { width: 34, height: 34 },
  brandIcon: { width: 32, height: 32, borderRadius: 9, backgroundColor: '#F1F7F4', alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: '#E4F4EE' },
  brandText: { fontFamily: FONT.regular, flex: 1, fontSize: 16, color: '#101C17' },
  iconBtn: { width: 38, height: 38, borderRadius: 10, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: '#BFE6D5', backgroundColor: '#fff' },
  tabRow: { paddingHorizontal: 12, paddingTop: 10, gap: 8 },
  tab: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 999, backgroundColor: '#F1F7F4' },
  tabActive: { backgroundColor: '#046A4D' },
  tabText: { fontFamily: FONT.regular, color: '#3E5247', fontSize: 13 },
  tabTextActive: { color: '#fff', fontWeight: '700' },
});