import React, { useEffect, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  Switch,
  Modal,
  TextInput,
  ActivityIndicator,
  Alert,
  Platform,
} from 'react-native';
import MobileSafeScreen from '../components/MobileSafeScreen';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { router } from 'expo-router';
import AsyncStorage from '@react-native-async-storage/async-storage';
import axios from 'axios';

import { BACKEND_URL } from '../constants';

const PREF_KEY = 'security_privacy_preferences';
const PIN_KEY = 'transaction_pin_hash';

type SecurityPrefs = {
  biometric: boolean;
  twoFactor: boolean;
  transactionPin: boolean;
  hideBalance: boolean;
};

const defaultPrefs: SecurityPrefs = {
  biometric: false,
  twoFactor: false,
  transactionPin: false,
  hideBalance: false,
};

const showAlert = (title: string, message: string) => {
  if (Platform.OS === 'web' && typeof window !== 'undefined') {
    window.alert(`${title}\n${message}`);
  } else {
    Alert.alert(title, message);
  }
};

const confirmAction = async (message: string) => {
  if (Platform.OS === 'web' && typeof window !== 'undefined') {
    return window.confirm(message);
  }
  return new Promise<boolean>((resolve) => {
    Alert.alert('Confirm', message, [
      { text: 'Cancel', style: 'cancel', onPress: () => resolve(false) },
      { text: 'Continue', onPress: () => resolve(true) },
    ]);
  });
};

const pinHash = (value: string) => value.split('').reverse().join('pin_');

export default function SecurityPrivacy() {
  const [prefs, setPrefs] = useState<SecurityPrefs>(defaultPrefs);
  const [user, setUser] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [savingPassword, setSavingPassword] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [pinExists, setPinExists] = useState(false);

  const [passwordModal, setPasswordModal] = useState(false);
  const [pinModal, setPinModal] = useState<'setup' | 'change' | 'disable' | null>(null);
  const [twoFactorModal, setTwoFactorModal] = useState(false);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [currentPin, setCurrentPin] = useState('');
  const [newPin, setNewPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');

  useEffect(() => {
    loadState();
  }, []);

  const loadState = async () => {
    try {
      const [storedPrefs, storedUser, storedPin] = await Promise.all([
        AsyncStorage.getItem(PREF_KEY),
        AsyncStorage.getItem('user'),
        AsyncStorage.getItem(PIN_KEY),
      ]);
      const parsedPrefs = storedPrefs ? JSON.parse(storedPrefs) : {};
      setPrefs({ ...defaultPrefs, ...parsedPrefs });
      setUser(storedUser ? JSON.parse(storedUser) : null);
      setPinExists(Boolean(storedPin));
    } catch (error) {
      console.error('Unable to load security preferences', error);
    } finally {
      setLoading(false);
    }
  };

  const savePrefs = async (next: SecurityPrefs) => {
    setPrefs(next);
    await AsyncStorage.setItem(PREF_KEY, JSON.stringify(next));
  };

  const resetPasswordForm = () => {
    setCurrentPassword('');
    setNewPassword('');
    setConfirmPassword('');
  };

  const resetPinForm = () => {
    setCurrentPin('');
    setNewPin('');
    setConfirmPin('');
  };

  const handleBiometricToggle = async (value: boolean) => {
    if (value && Platform.OS === 'web') {
      showAlert('Biometric Login', 'Biometric login is saved for supported mobile devices. On web, your preference is stored but browser biometric sign-in is not available in this demo.');
    }
    await savePrefs({ ...prefs, biometric: value });
  };

  const handleTwoFactorToggle = async (value: boolean) => {
    if (value) {
      setOtpCode('');
      setTwoFactorModal(true);
      return;
    }
    const confirmed = await confirmAction('Turn off two-factor authentication for this account?');
    if (confirmed) await savePrefs({ ...prefs, twoFactor: false });
  };

  const verifyTwoFactor = async () => {
    if (otpCode.trim() !== '123456') {
      showAlert('Invalid Code', 'Enter demo verification code 123456 to enable 2FA.');
      return;
    }
    await savePrefs({ ...prefs, twoFactor: true });
    setTwoFactorModal(false);
    setOtpCode('');
    showAlert('2FA Enabled', 'Two-factor authentication has been enabled for this device.');
  };

  const handlePasswordChange = async () => {
    if (!user?.email) {
      showAlert('Not Signed In', 'Please sign in again before changing your password.');
      return;
    }
    if (!currentPassword || !newPassword || !confirmPassword) {
      showAlert('Missing Details', 'Enter current password, new password, and confirmation.');
      return;
    }
    if (newPassword.length < 6) {
      showAlert('Weak Password', 'Password must be at least 6 characters.');
      return;
    }
    if (newPassword !== confirmPassword) {
      showAlert('Password Mismatch', 'New password and confirmation do not match.');
      return;
    }
    setSavingPassword(true);
    try {
      const res = await axios.post(`${BACKEND_URL}/api/change-initial-password`, {
        email: user.email,
        current_password: currentPassword,
        new_password: newPassword,
      });
      if (res.data?.user) {
        await AsyncStorage.setItem('user', JSON.stringify(res.data.user));
        setUser(res.data.user);
      }
      setPasswordModal(false);
      resetPasswordForm();
      showAlert('Password Updated', 'Your account password has been changed.');
    } catch (error: any) {
      showAlert('Unable to Change Password', error.response?.data?.detail || 'Please check your current password and try again.');
    } finally {
      setSavingPassword(false);
    }
  };

  const handleTransactionPinToggle = async (value: boolean) => {
    if (value) {
      setPinModal(pinExists ? 'change' : 'setup');
      resetPinForm();
      return;
    }
    if (!pinExists) {
      await savePrefs({ ...prefs, transactionPin: false });
      return;
    }
    setPinModal('disable');
    resetPinForm();
  };

  const validateCurrentPin = async () => {
    const stored = await AsyncStorage.getItem(PIN_KEY);
    return Boolean(stored && pinHash(currentPin) === stored);
  };

  const savePin = async () => {
    if (pinModal !== 'setup' && !(await validateCurrentPin())) {
      showAlert('Incorrect PIN', 'Enter your current transaction PIN.');
      return;
    }
    if (!/^\d{4}$/.test(newPin)) {
      showAlert('Invalid PIN', 'Transaction PIN must be exactly 4 digits.');
      return;
    }
    if (newPin !== confirmPin) {
      showAlert('PIN Mismatch', 'New PIN and confirmation do not match.');
      return;
    }
    await AsyncStorage.setItem(PIN_KEY, pinHash(newPin));
    setPinExists(true);
    await savePrefs({ ...prefs, transactionPin: true });
    setPinModal(null);
    resetPinForm();
    showAlert('PIN Saved', 'Your transaction PIN is active.');
  };

  const disablePin = async () => {
    if (!(await validateCurrentPin())) {
      showAlert('Incorrect PIN', 'Enter your current transaction PIN to disable it.');
      return;
    }
    await AsyncStorage.removeItem(PIN_KEY);
    setPinExists(false);
    await savePrefs({ ...prefs, transactionPin: false });
    setPinModal(null);
    resetPinForm();
    showAlert('PIN Disabled', 'Transaction PIN requirement has been turned off.');
  };

  const toggleHideBalance = async (value: boolean) => {
    await savePrefs({ ...prefs, hideBalance: value });
    showAlert('Preference Saved', value ? 'Balances will be hidden on dashboard and wallet.' : 'Balances will be visible again.');
  };

  const downloadMyData = async () => {
    if (!user?.employee_id) {
      showAlert('Not Available', 'Employee profile is not loaded.');
      return;
    }
    setExporting(true);
    try {
      const [employee, expenses, vouchers, wallet, salaryHistory] = await Promise.all([
        axios.get(`${BACKEND_URL}/api/employee/${user.employee_id}`).catch(() => ({ data: null })),
        axios.get(`${BACKEND_URL}/api/expenses/${user.employee_id}`).catch(() => ({ data: { expenses: [] } })),
        axios.get(`${BACKEND_URL}/api/vouchers/${user.employee_id}`).catch(() => ({ data: { vouchers: [] } })),
        axios.get(`${BACKEND_URL}/api/wallet/balance/${user.employee_id}`).catch(() => ({ data: null })),
        axios.get(`${BACKEND_URL}/api/early-salary/history/${user.employee_id}`).catch(() => ({ data: { requests: [] } })),
      ]);
      const exportPayload = {
        exported_at: new Date().toISOString(),
        user,
        security_preferences: prefs,
        employee: employee.data,
        expenses: expenses.data?.expenses || [],
        vouchers: vouchers.data?.vouchers || [],
        wallet: wallet.data,
        early_salary_history: salaryHistory.data?.requests || [],
      };
      const json = JSON.stringify(exportPayload, null, 2);
      if (Platform.OS === 'web' && typeof document !== 'undefined') {
        const blob = new Blob([json], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = `my-data-${user.employee_id}.json`;
        document.body.appendChild(link);
        link.click();
        link.remove();
        URL.revokeObjectURL(url);
      } else {
        console.log('My data export:', json);
      }
      showAlert('Data Ready', 'Your data export has been prepared.');
    } catch (error) {
      showAlert('Export Failed', 'Unable to prepare your data export. Please try again.');
    } finally {
      setExporting(false);
    }
  };

  if (loading) {
    return (
      <MobileSafeScreen style={styles.container}>
        <View style={styles.loader}><ActivityIndicator size="large" color="#2563eb" /></View>
      </MobileSafeScreen>
    );
  }

  return (
    <MobileSafeScreen style={styles.container}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backButton}>
          <Ionicons name="arrow-back" size={24} color="#0f172a" />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Security & Privacy</Text>
        <View style={{ width: 40 }} />
      </View>

      <ScrollView showsVerticalScrollIndicator={false} style={styles.content}>
        <View style={styles.statusCard}>
          <MaterialCommunityIcons name="shield-check-outline" size={28} color="#2563eb" />
          <View style={{ flex: 1 }}>
            <Text style={styles.statusTitle}>Account protection</Text>
            <Text style={styles.statusText}>{prefs.twoFactor ? '2FA enabled' : 'Basic protection'} • {prefs.transactionPin ? 'Transaction PIN active' : 'No transaction PIN'}</Text>
          </View>
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Login Security</Text>
          <SettingSwitch icon={<Ionicons name="finger-print" size={22} color="#0f172a" />} title="Biometric Login" desc="Use supported device biometrics" value={prefs.biometric} onChange={handleBiometricToggle} />
          <SettingSwitch icon={<MaterialCommunityIcons name="two-factor-authentication" size={22} color="#0f172a" />} title="Two-Factor Authentication" desc="Verify setup with a one-time code" value={prefs.twoFactor} onChange={handleTwoFactorToggle} />
          <SettingAction icon={<Ionicons name="key-outline" size={22} color="#0f172a" />} title="Change Password" desc="Update your account password" onPress={() => setPasswordModal(true)} />
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Transaction Security</Text>
          <SettingSwitch icon={<Ionicons name="lock-closed-outline" size={22} color="#0f172a" />} title="Transaction PIN" desc={pinExists ? 'Required for sensitive actions' : 'Set a 4-digit PIN'} value={prefs.transactionPin} onChange={handleTransactionPinToggle} />
          <SettingAction icon={<Ionicons name="keypad-outline" size={22} color="#0f172a" />} title={pinExists ? 'Change Transaction PIN' : 'Set Transaction PIN'} desc="Update your 4-digit PIN" onPress={() => { setPinModal(pinExists ? 'change' : 'setup'); resetPinForm(); }} />
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Privacy</Text>
          <SettingSwitch icon={<Ionicons name="eye-off-outline" size={22} color="#0f172a" />} title="Hide Balance" desc="Mask money values on dashboard and wallet" value={prefs.hideBalance} onChange={toggleHideBalance} />
          <SettingAction icon={<Ionicons name="download-outline" size={22} color="#0f172a" />} title="Download My Data" desc="Export profile, wallet, vouchers, and requests" onPress={downloadMyData} loading={exporting} />
          <SettingAction icon={<Ionicons name="document-lock-outline" size={22} color="#0f172a" />} title="Privacy Policy" desc="Review how your information is protected" onPress={() => router.push('/privacy-policy')} />
        </View>
      </ScrollView>

      <Modal visible={passwordModal} transparent animationType="slide">
        <ModalShell title="Change Password" onClose={() => { setPasswordModal(false); resetPasswordForm(); }}>
          <SecureInput label="Current Password" value={currentPassword} onChangeText={setCurrentPassword} secureTextEntry />
          <SecureInput label="New Password" value={newPassword} onChangeText={setNewPassword} secureTextEntry />
          <SecureInput label="Confirm New Password" value={confirmPassword} onChangeText={setConfirmPassword} secureTextEntry />
          <TouchableOpacity style={styles.primaryButton} onPress={handlePasswordChange} disabled={savingPassword}>
            {savingPassword ? <ActivityIndicator color="#fff" /> : <Text style={styles.primaryButtonText}>Update Password</Text>}
          </TouchableOpacity>
        </ModalShell>
      </Modal>

      <Modal visible={twoFactorModal} transparent animationType="slide">
        <ModalShell title="Enable 2FA" onClose={() => setTwoFactorModal(false)}>
          <Text style={styles.modalHint}>Demo verification code: 123456</Text>
          <SecureInput label="Verification Code" value={otpCode} onChangeText={setOtpCode} keyboardType="numeric" maxLength={6} />
          <TouchableOpacity style={styles.primaryButton} onPress={verifyTwoFactor}>
            <Text style={styles.primaryButtonText}>Verify & Enable</Text>
          </TouchableOpacity>
        </ModalShell>
      </Modal>

      <Modal visible={Boolean(pinModal)} transparent animationType="slide">
        <ModalShell title={pinModal === 'disable' ? 'Disable Transaction PIN' : pinModal === 'change' ? 'Change Transaction PIN' : 'Set Transaction PIN'} onClose={() => { setPinModal(null); resetPinForm(); }}>
          {pinModal !== 'setup' ? <SecureInput label="Current PIN" value={currentPin} onChangeText={setCurrentPin} keyboardType="numeric" maxLength={4} secureTextEntry /> : null}
          {pinModal !== 'disable' ? (
            <>
              <SecureInput label="New 4-Digit PIN" value={newPin} onChangeText={setNewPin} keyboardType="numeric" maxLength={4} secureTextEntry />
              <SecureInput label="Confirm PIN" value={confirmPin} onChangeText={setConfirmPin} keyboardType="numeric" maxLength={4} secureTextEntry />
            </>
          ) : null}
          <TouchableOpacity style={[styles.primaryButton, pinModal === 'disable' && styles.dangerButton]} onPress={pinModal === 'disable' ? disablePin : savePin}>
            <Text style={styles.primaryButtonText}>{pinModal === 'disable' ? 'Disable PIN' : 'Save PIN'}</Text>
          </TouchableOpacity>
        </ModalShell>
      </Modal>
    </MobileSafeScreen>
  );
}

function SettingSwitch({ icon, title, desc, value, onChange }: { icon: React.ReactNode; title: string; desc: string; value: boolean; onChange: (value: boolean) => void }) {
  return (
    <View style={styles.settingItem}>
      <View style={styles.settingInfo}>
        <View style={styles.settingIcon}>{icon}</View>
        <View style={styles.settingText}>
          <Text style={styles.settingTitle}>{title}</Text>
          <Text style={styles.settingDesc}>{desc}</Text>
        </View>
      </View>
      <Switch value={value} onValueChange={onChange} trackColor={{ false: '#e5e7eb', true: '#2563eb' }} thumbColor="#fff" />
    </View>
  );
}

function SettingAction({ icon, title, desc, onPress, loading }: { icon: React.ReactNode; title: string; desc: string; onPress: () => void; loading?: boolean }) {
  return (
    <TouchableOpacity style={styles.settingItem} onPress={onPress} activeOpacity={0.8} disabled={loading}>
      <View style={styles.settingInfo}>
        <View style={styles.settingIcon}>{icon}</View>
        <View style={styles.settingText}>
          <Text style={styles.settingTitle}>{title}</Text>
          <Text style={styles.settingDesc}>{desc}</Text>
        </View>
      </View>
      {loading ? <ActivityIndicator color="#2563eb" /> : <Ionicons name="chevron-forward" size={20} color="#94a3b8" />}
    </TouchableOpacity>
  );
}

function ModalShell({ title, children, onClose }: { title: string; children: React.ReactNode; onClose: () => void }) {
  return (
    <View style={styles.modalOverlay}>
      <View style={styles.modalCard}>
        <View style={styles.modalHeader}>
          <Text style={styles.modalTitle}>{title}</Text>
          <TouchableOpacity onPress={onClose}><Ionicons name="close" size={24} color="#0f172a" /></TouchableOpacity>
        </View>
        {children}
      </View>
    </View>
  );
}

function SecureInput(props: any) {
  return (
    <View style={styles.inputGroup}>
      <Text style={styles.inputLabel}>{props.label}</Text>
      <TextInput style={styles.input} placeholderTextColor="#94a3b8" {...props} />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#fafafa' },
  loader: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 20, paddingVertical: 16, backgroundColor: '#fff', borderBottomWidth: 1, borderBottomColor: '#f1f5f9' },
  backButton: { padding: 4 },
  headerTitle: { fontSize: 18, fontWeight: '400', color: '#0f172a' },
  content: { flex: 1, padding: 20 },
  statusCard: { flexDirection: 'row', gap: 12, alignItems: 'center', backgroundColor: '#eff6ff', borderWidth: 1, borderColor: '#bfdbfe', borderRadius: 14, padding: 16, marginBottom: 20 },
  statusTitle: { fontSize: 15, fontWeight: '400', color: '#0f172a' },
  statusText: { fontSize: 12, color: '#2563eb', marginTop: 3, fontWeight: '400' },
  section: { marginBottom: 24 },
  sectionTitle: { fontSize: 16, fontWeight: '400', color: '#0f172a', marginBottom: 12 },
  settingItem: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: '#fff', borderRadius: 12, padding: 16, marginBottom: 8, borderWidth: 1, borderColor: '#e5e7eb' },
  settingInfo: { flexDirection: 'row', alignItems: 'center', flex: 1, minWidth: 0 },
  settingIcon: { width: 40, height: 40, borderRadius: 10, backgroundColor: '#f8fafc', justifyContent: 'center', alignItems: 'center', marginRight: 12 },
  settingText: { flex: 1, minWidth: 0 },
  settingTitle: { fontSize: 15, fontWeight: '400', color: '#0f172a' },
  settingDesc: { fontSize: 12, color: '#64748b', marginTop: 2 },
  modalOverlay: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(15,23,42,0.48)' },
  modalCard: { backgroundColor: '#fff', borderTopLeftRadius: 22, borderTopRightRadius: 22, padding: 20 },
  modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 },
  modalTitle: { fontSize: 18, fontWeight: '400', color: '#0f172a' },
  modalHint: { backgroundColor: '#eff6ff', color: '#1d4ed8', fontSize: 13, fontWeight: '400', padding: 12, borderRadius: 10, marginBottom: 12 },
  inputGroup: { marginBottom: 12 },
  inputLabel: { fontSize: 12, fontWeight: '400', color: '#0f172a', marginBottom: 6 },
  input: { minHeight: 46, borderRadius: 10, borderWidth: 1, borderColor: '#dbeafe', backgroundColor: '#f8fbff', paddingHorizontal: 12, color: '#0f172a', fontSize: 14 },
  primaryButton: { minHeight: 48, borderRadius: 12, backgroundColor: '#2563eb', alignItems: 'center', justifyContent: 'center', marginTop: 6 },
  dangerButton: { backgroundColor: '#dc2626' },
  primaryButtonText: { color: '#fff', fontSize: 15, fontWeight: '400' },
});
