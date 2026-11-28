import React, { useEffect, useRef, useState } from 'react';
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
  Animated,
  Easing,
} from 'react-native';
import MobileSafeScreen from '../components/MobileSafeScreen';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import AsyncStorage from '@react-native-async-storage/async-storage';
import axios from 'axios';

import { BACKEND_URL } from '../constants';
import { hashPin, verifyPin } from '../lib/pin';
import { accountKey, biometricReady, checkPin, isWeakPin, lockOutQuickPin, promptBiometric, resetPinAttempts, saveNewPin, saveAccountVault } from '../lib/quickAuth';
import LendingPartner from '../components/LendingPartner';

const PREF_KEY = 'security_privacy_preferences';
const PIN_KEY = 'transaction_pin_hash';

const C = {
  bg: '#F3F7F5',
  card: '#FFFFFF',
  teal900: '#0B3B3A',
  teal700: '#12554F',
  mint: '#22B57E',
  mintLight: '#DCF3E7',
  mintSoft: '#EBF7F0',
  gold: '#E7A93C',
  ink: '#0E2321',
  inkDim: '#5E7370',
  inkFaint: '#94A6A2',
  line: '#E7EEEB',
  danger: '#B3483F',
  dangerSoft: '#FDF1EF',
};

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


export default function SecurityPrivacy() {
  const [prefs, setPrefs] = useState<SecurityPrefs>(defaultPrefs);
  const [user, setUser] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [savingPassword, setSavingPassword] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [pinExists, setPinExists] = useState(false);

  const [passwordModal, setPasswordModal] = useState(false);
  const [pinModal, setPinModal] = useState<'setup' | 'change' | 'disable' | null>(null);
  // Eye button: the user may look at the NEW mPIN while choosing it (never the current one).
  const [showNewPin, setShowNewPin] = useState(false);
  const [forgotModal, setForgotModal] = useState(false);
  const [forgotPassword, setForgotPassword] = useState('');
  const [forgotBusy, setForgotBusy] = useState(false);
  const [twoFactorModal, setTwoFactorModal] = useState(false);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [currentPin, setCurrentPin] = useState('');
  const [newPin, setNewPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');

  const jiggle = useRef(new Animated.Value(0)).current;
  const enterY = useRef(new Animated.Value(20)).current;
  const enterOpacity = useRef(new Animated.Value(0)).current;

  useEffect(() => { loadState(); }, []);

  useEffect(() => {
    const running: Animated.CompositeAnimation[] = [];
    running[running.length] = Animated.loop(
      Animated.sequence([
        Animated.timing(jiggle, { toValue: 1, duration: 90, useNativeDriver: true }),
        Animated.timing(jiggle, { toValue: -1, duration: 90, useNativeDriver: true }),
        Animated.timing(jiggle, { toValue: 0.7, duration: 80, useNativeDriver: true }),
        Animated.timing(jiggle, { toValue: -0.7, duration: 80, useNativeDriver: true }),
        Animated.timing(jiggle, { toValue: 0, duration: 60, useNativeDriver: true }),
        Animated.delay(2400),
      ]),
    );
    Animated.parallel([
      Animated.timing(enterY, { toValue: 0, duration: 500, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
      Animated.timing(enterOpacity, { toValue: 1, duration: 500, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
    ]).start();
    running.forEach((animation) => animation.start());
    return () => running.forEach((animation) => animation.stop());
  }, [jiggle, enterY, enterOpacity]);

  const jiggleDeg = jiggle.interpolate({ inputRange: [-1, 1], outputRange: ['-8deg', '8deg'] });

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
    // Merge with what is stored now (another screen may have just saved the mPIN).
    const latest = JSON.parse((await AsyncStorage.getItem(PREF_KEY)) || '{}');
    const merged = { ...latest, ...next };
    // On the phone the mPIN is switched on/off only by saving / forgetting the mPIN itself,
    // never by an older copy of this screen's settings.
    if (Platform.OS !== 'web' && typeof latest.transactionPin === 'boolean') merged.transactionPin = latest.transactionPin;
    await AsyncStorage.setItem(PREF_KEY, JSON.stringify(merged));
    await saveAccountVault(); // keep this account's mPIN / fingerprint choice for its next login
  };

  const resetPasswordForm = () => { setCurrentPassword(''); setNewPassword(''); setConfirmPassword(''); };
  const resetPinForm = () => { setCurrentPin(''); setNewPin(''); setConfirmPin(''); setShowNewPin(false); };

  const handleBiometricToggle = async (value: boolean) => {
    if (value && Platform.OS === 'web') {
      showAlert('Biometric Login', 'Biometric login is saved for supported mobile devices. On web, your preference is stored but browser biometric sign-in is not available on the web.');
    }
    if (value && Platform.OS !== 'web') {
      // Only switch it on after a successful scan, so it can't be enabled on a phone
      // with no fingerprint/face set up (which used to block quick login).
      if (!(await biometricReady())) {
        showAlert('Biometric Not Available', 'Set up fingerprint or face unlock in your phone settings first, then turn this on.');
        return;
      }
      const result = await promptBiometric('Confirm to turn on biometric login', 'Cancel');
      if (result !== 'ok') return;
    }
    await savePrefs({ ...prefs, biometric: value });
  };

  const handleTwoFactorToggle = async (value: boolean) => {
    if (value) {
      // 2FA is not enforced at login yet (the old version accepted a fixed demo code),
      // so don't let users think their account is protected by it.
      showAlert('Coming soon', 'Two-factor authentication will be available in a future update.');
      return;
    }
    const confirmed = await confirmAction('Turn off two-factor authentication for this account?');
    if (confirmed) await savePrefs({ ...prefs, twoFactor: false });
  };

  const verifyTwoFactor = async () => {
    if (otpCode.trim() !== '123456') { showAlert('Invalid Code', 'Enter demo verification code 123456 to enable 2FA.'); return; }
    await savePrefs({ ...prefs, twoFactor: true });
    setTwoFactorModal(false);
    setOtpCode('');
    showAlert('2FA Enabled', 'Two-factor authentication has been enabled for this device.');
  };

  const handlePasswordChange = async () => {
    if (!user?.email) { showAlert('Not Signed In', 'Please sign in again before changing your password.'); return; }
    if (!currentPassword || !newPassword || !confirmPassword) { showAlert('Missing Details', 'Enter current password, new password, and confirmation.'); return; }
    if (newPassword.length < 6) { showAlert('Weak Password', 'Password must be at least 6 characters.'); return; }
    if (newPassword !== confirmPassword) { showAlert('Password Mismatch', 'New password and confirmation do not match.'); return; }
    setSavingPassword(true);
    try {
      const res = await axios.post(`${BACKEND_URL}/api/change-initial-password`, {
        email: user.email, current_password: currentPassword, new_password: newPassword,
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
    if (value) { setPinModal(pinExists ? 'change' : 'setup'); resetPinForm(); return; }
    if (!pinExists) { await savePrefs({ ...prefs, transactionPin: false }); return; }
    if (Platform.OS !== 'web') {
      showAlert('mPIN required', 'On the app, your mPIN protects login and payments, so it cannot be turned off. You can change it instead.');
      return;
    }
    setPinModal('disable'); resetPinForm();
  };

  // Counts wrong tries like the lock screen, so the mPIN can't be guessed from here either.
  const validateCurrentPin = async () => {
    const result = await checkPin(currentPin);
    if (result.ok) return true;
    if (result.locked) {
      await lockOutQuickPin();
      setPinModal(null);
      resetPinForm();
      setPinExists(false);
      showAlert('mPIN cleared', 'Too many wrong tries. Create a new mPIN now.');
      router.push('/set-mpin');
    }
    return false;
  };

  const savePin = async () => {
    if (pinModal !== 'setup' && !(await validateCurrentPin())) { showAlert('Incorrect mPIN', 'Your current mPIN is not correct.'); return; }
    if (!/^\d{4}$/.test(newPin)) { showAlert('Invalid mPIN', 'Your mPIN must be exactly 4 digits.'); return; }
    if (isWeakPin(newPin)) { showAlert('Too easy to guess', 'Choose an mPIN that is not like 1111 or 1234.'); return; }
    if (pinModal === 'change' && newPin === currentPin) { showAlert('Same mPIN', 'Your new mPIN must be different from the current one.'); return; }
    if (newPin !== confirmPin) { showAlert('mPIN mismatch', 'New mPIN and confirmation do not match.'); return; }
    await saveNewPin(newPin, accountKey(user));
    await resetPinAttempts();
    setPinExists(true);
    await savePrefs({ ...prefs, transactionPin: true });
    setPinModal(null);
    resetPinForm();
    showAlert('mPIN saved', 'Your new mPIN is active.');
  };

  // Forgot mPIN (like "Forgot UPI PIN" in GPay): prove it's you with your account password,
  // then the old mPIN is erased and you create a new one.
  const handleForgotPin = async () => {
    if (!forgotPassword) { showAlert('Password needed', 'Enter your account password.'); return; }
    if (!user?.email) { showAlert('Please log in again', 'We could not read your account. Log out and log in with your password.'); return; }
    setForgotBusy(true);
    try {
      const res = await axios.post(`${BACKEND_URL}/api/login`, { email: String(user.email).toLowerCase().trim(), password: forgotPassword });
      if (!res.data?.success) throw new Error('bad');
      await lockOutQuickPin();
      await resetPinAttempts();
      setForgotModal(false);
      setForgotPassword('');
      setPinExists(false);
      router.push('/set-mpin');
    } catch (error: any) {
      const detail = error?.response?.data?.detail;
      showAlert('Could not verify', typeof detail === 'string' ? detail : 'That password is not correct. Please try again.');
    } finally {
      setForgotBusy(false);
    }
  };

  const disablePin = async () => {
    if (!(await validateCurrentPin())) { showAlert('Incorrect PIN', 'Enter your current transaction PIN to disable it.'); return; }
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
    if (!user?.employee_id) { showAlert('Not Available', 'Employee profile is not loaded.'); return; }
    setExporting(true);
    try {
      const [employee, expenses, vouchers, wallet, salaryHistory] = await Promise.all([
        axios.get(`${BACKEND_URL}/api/employee/${user.employee_id}`, { noCache: true } as any).catch(() => ({ data: null })),
        axios.get(`${BACKEND_URL}/api/expenses/${user.employee_id}`, { noCache: true } as any).catch(() => ({ data: { expenses: [] } })),
        axios.get(`${BACKEND_URL}/api/vouchers/${user.employee_id}`, { noCache: true } as any).catch(() => ({ data: { vouchers: [] } })),
        axios.get(`${BACKEND_URL}/api/wallet/balance/${user.employee_id}`, { noCache: true } as any).catch(() => ({ data: null })),
        axios.get(`${BACKEND_URL}/api/early-salary/history/${user.employee_id}`, { noCache: true } as any).catch(() => ({ data: { requests: [] } })),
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
        <View style={styles.loader}><ActivityIndicator size="large" color={C.mint} /></View>
      </MobileSafeScreen>
    );
  }

  return (
    <MobileSafeScreen style={styles.container}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backButton} activeOpacity={0.7}>
          <Ionicons name="arrow-back" size={22} color={C.teal900} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Security & privacy</Text>
        <View style={{ width: 40 }} />
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.content}>
        <Animated.View style={{ opacity: enterOpacity, transform: [{ translateY: enterY }] }}>
          <LinearGradient
            colors={[C.teal900, C.teal700]}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={styles.statusCard}
          >
            <Animated.View style={[styles.statusIconWrap, { transform: [{ rotate: jiggleDeg }] }]}>
              <MaterialCommunityIcons name="shield-lock" size={28} color={C.teal900} />
            </Animated.View>
            <View style={{ flex: 1 }}>
              <Text style={styles.statusTitle}>Account protection</Text>
              <Text style={styles.statusText}>
                {Platform.OS === 'web' ? 'Password login' : (pinExists ? 'mPIN active' : 'mPIN not set')}{prefs.biometric && Platform.OS !== 'web' ? ' • Fingerprint on' : ''}
              </Text>
            </View>
          </LinearGradient>

          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Login security</Text>
            {Platform.OS !== 'web' ? (
              <SettingSwitch icon={<Ionicons name="finger-print" size={20} color={C.mint} />} title="Fingerprint / Face unlock" desc="Unlock the app and confirm payments without typing your mPIN" value={prefs.biometric} onChange={handleBiometricToggle} />
            ) : null}
            {/* Two-factor authentication is hidden until it is really built (the old switch only accepted a demo code). */}
            <SettingAction icon={<Ionicons name="key-outline" size={20} color={C.mint} />} title="Change password" desc="Update your account password" onPress={() => setPasswordModal(true)} />
          </View>

          <View style={styles.section}>
            <Text style={styles.sectionTitle}>mPIN</Text>
            {Platform.OS !== 'web' ? (
              <>
                <SettingAction icon={<Ionicons name="keypad-outline" size={20} color={C.mint} />} title={pinExists ? 'Change mPIN' : 'Set mPIN'} desc={pinExists ? 'Know your current mPIN? Choose a new one' : 'Your 4-digit mPIN unlocks the app and confirms payments'} onPress={() => { if (pinExists) { setPinModal('change'); resetPinForm(); } else { router.push('/set-mpin'); } }} />
                {pinExists ? (
                  <SettingAction icon={<Ionicons name="help-circle-outline" size={20} color={C.mint} />} title="Forgot mPIN?" desc="Verify with your account password and set a new mPIN" onPress={() => { setForgotPassword(''); setForgotModal(true); }} />
                ) : null}
              </>
            ) : (
              <SettingAction icon={<Ionicons name="phone-portrait-outline" size={20} color={C.mint} />} title="mPIN and fingerprint" desc="Available in the Advance Money app for Android and iPhone" onPress={() => {}} />
            )}
          </View>

          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Privacy</Text>
            <SettingSwitch icon={<Ionicons name="eye-off-outline" size={20} color={C.mint} />} title="Hide balance" desc="Mask money values on dashboard and wallet" value={prefs.hideBalance} onChange={toggleHideBalance} />
            <SettingAction icon={<Ionicons name="download-outline" size={20} color={C.mint} />} title="Download my data" desc="Export profile, wallet, vouchers, and requests" onPress={downloadMyData} loading={exporting} />
            <SettingAction icon={<Ionicons name="document-lock-outline" size={20} color={C.mint} />} title="Privacy policy" desc="Review how your information is protected" onPress={() => router.push('/privacy-policy')} />
          </View>
        </Animated.View>
        <LendingPartner />
      </ScrollView>

      <Modal visible={passwordModal} transparent animationType="slide">
        <ModalShell title="Change password" onClose={() => { setPasswordModal(false); resetPasswordForm(); }}>
          <SecureInput label="Current password" value={currentPassword} onChangeText={setCurrentPassword} secureTextEntry />
          <SecureInput label="New password" value={newPassword} onChangeText={setNewPassword} secureTextEntry />
          <SecureInput label="Confirm new password" value={confirmPassword} onChangeText={setConfirmPassword} secureTextEntry />
          <PrimaryButton loading={savingPassword} onPress={handlePasswordChange} text="Update password" />
        </ModalShell>
      </Modal>

      <Modal visible={twoFactorModal} transparent animationType="slide">
        <ModalShell title="Enable 2FA" onClose={() => setTwoFactorModal(false)}>
          <Text style={styles.modalHint}>Demo verification code: 123456</Text>
          <SecureInput label="Verification code" value={otpCode} onChangeText={setOtpCode} keyboardType="numeric" maxLength={6} />
          <PrimaryButton onPress={verifyTwoFactor} text="Verify & enable" />
        </ModalShell>
      </Modal>

      <Modal visible={forgotModal} transparent animationType="slide" onRequestClose={() => setForgotModal(false)}>
        <ModalShell title="Forgot mPIN" onClose={() => { setForgotModal(false); setForgotPassword(''); }}>
          <Text style={styles.modalHint}>Enter your account password. Your old mPIN will be erased and you will create a new one.</Text>
          <SecureInput label="Account password" value={forgotPassword} onChangeText={setForgotPassword} secureTextEntry autoCapitalize="none" />
          <PrimaryButton loading={forgotBusy} onPress={handleForgotPin} text="Verify & reset mPIN" />
        </ModalShell>
      </Modal>

      <Modal visible={Boolean(pinModal)} transparent animationType="slide" onRequestClose={() => { setPinModal(null); resetPinForm(); }}>
        <ModalShell title={pinModal === 'disable' ? 'Disable mPIN' : pinModal === 'change' ? 'Change mPIN' : 'Set mPIN'} onClose={() => { setPinModal(null); resetPinForm(); }}>
          {pinModal !== 'setup' ? <SecureInput label="Current mPIN" value={currentPin} onChangeText={setCurrentPin} keyboardType="number-pad" maxLength={4} secureTextEntry /> : null}
          {pinModal !== 'disable' ? (
            <>
              <SecureInput label="New 4-digit mPIN" value={newPin} onChangeText={setNewPin} keyboardType="number-pad" maxLength={4} secureTextEntry={!showNewPin} />
              <SecureInput label="Confirm new mPIN" value={confirmPin} onChangeText={setConfirmPin} keyboardType="number-pad" maxLength={4} secureTextEntry={!showNewPin} />
              <TouchableOpacity onPress={() => setShowNewPin((v) => !v)} style={{ flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', paddingVertical: 6, marginBottom: 6 }}>
                <Ionicons name={showNewPin ? 'eye-off-outline' : 'eye-outline'} size={18} color={C.teal700} />
                <Text style={{ color: C.teal700, fontWeight: '700', fontSize: 13 }}>{showNewPin ? 'Hide new mPIN' : 'Show new mPIN'}</Text>
              </TouchableOpacity>
            </>
          ) : null}
          <PrimaryButton onPress={pinModal === 'disable' ? disablePin : savePin} text={pinModal === 'disable' ? 'Disable mPIN' : 'Save mPIN'} danger={pinModal === 'disable'} />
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
      <Switch value={value} onValueChange={onChange} trackColor={{ false: C.line, true: C.mint }} thumbColor="#fff" />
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
      {loading ? <ActivityIndicator color={C.mint} /> : <Ionicons name="chevron-forward" size={18} color={C.inkFaint} />}
    </TouchableOpacity>
  );
}

function ModalShell({ title, children, onClose }: { title: string; children: React.ReactNode; onClose: () => void }) {
  return (
    <View style={styles.modalOverlay}>
      <View style={styles.modalCard}>
        <View style={styles.modalHeader}>
          <Text style={styles.modalTitle}>{title}</Text>
          <TouchableOpacity onPress={onClose}><Ionicons name="close" size={22} color={C.teal900} /></TouchableOpacity>
        </View>
        {children}
      </View>
    </View>
  );
}

function PrimaryButton({ text, onPress, loading, danger }: { text: string; onPress: () => void; loading?: boolean; danger?: boolean }) {
  const scale = useRef(new Animated.Value(1)).current;
  return (
    <Animated.View style={{ transform: [{ scale }], marginTop: 8 }}>
      <TouchableOpacity
        activeOpacity={0.9}
        onPressIn={() => Animated.spring(scale, { toValue: 0.95, useNativeDriver: true, speed: 40, bounciness: 6 }).start()}
        onPressOut={() => Animated.spring(scale, { toValue: 1, useNativeDriver: true, speed: 20, bounciness: 12 }).start()}
        onPress={onPress}
        disabled={loading}
      >
        <LinearGradient
          colors={danger ? [C.danger, '#8f3830'] : [C.mint, C.teal700]}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={styles.primaryButton}
        >
          {loading ? <ActivityIndicator color="#fff" /> : <Text style={styles.primaryButtonText}>{text}</Text>}
        </LinearGradient>
      </TouchableOpacity>
    </Animated.View>
  );
}

function SecureInput(props: any) {
  return (
    <View style={styles.inputGroup}>
      <Text style={styles.inputLabel}>{props.label}</Text>
      <TextInput style={styles.input} placeholderTextColor={C.inkFaint} {...props} />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: C.bg },
  loader: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 20, paddingVertical: 16, backgroundColor: C.card, borderBottomWidth: 1, borderBottomColor: C.line },
  backButton: { width: 40, height: 40, borderRadius: 20, backgroundColor: C.mintSoft, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { fontSize: 17, fontWeight: '700', color: C.teal900 },
  content: { padding: 20, paddingBottom: 48 },
  statusCard: { flexDirection: 'row', gap: 14, alignItems: 'center', borderRadius: 16, padding: 16, marginBottom: 22, shadowColor: C.teal900, shadowOffset: { width: 0, height: 10 }, shadowOpacity: 0.2, shadowRadius: 18, elevation: 6 },
  statusIconWrap: { width: 48, height: 48, borderRadius: 24, backgroundColor: C.gold, alignItems: 'center', justifyContent: 'center' },
  statusTitle: { fontSize: 15, fontWeight: '700', color: '#fff' },
  statusText: { fontSize: 12, color: 'rgba(255,255,255,0.72)', marginTop: 3, fontWeight: '500' },
  section: { marginBottom: 22 },
  sectionTitle: { fontSize: 13, fontWeight: '700', color: C.inkDim, marginBottom: 10, marginLeft: 4, letterSpacing: 0.4, textTransform: 'uppercase' },
  settingItem: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: C.card, borderRadius: 14, padding: 14, marginBottom: 8, borderWidth: 1, borderColor: C.line },
  settingInfo: { flexDirection: 'row', alignItems: 'center', flex: 1, minWidth: 0 },
  settingIcon: { width: 40, height: 40, borderRadius: 12, backgroundColor: C.mintSoft, justifyContent: 'center', alignItems: 'center', marginRight: 12 },
  settingText: { flex: 1, minWidth: 0 },
  settingTitle: { fontSize: 14.5, fontWeight: '600', color: C.teal900 },
  settingDesc: { fontSize: 12, color: C.inkDim, marginTop: 2 },
  modalOverlay: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(11,59,58,0.5)' },
  modalCard: { backgroundColor: C.card, borderTopLeftRadius: 22, borderTopRightRadius: 22, padding: 20, paddingBottom: 32 },
  modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 },
  modalTitle: { fontSize: 17, fontWeight: '700', color: C.teal900 },
  modalHint: { backgroundColor: C.mintSoft, color: C.teal700, fontSize: 12.5, fontWeight: '600', padding: 12, borderRadius: 10, marginBottom: 12, borderWidth: 1, borderColor: C.mintLight },
  inputGroup: { marginBottom: 12 },
  inputLabel: { fontSize: 12, fontWeight: '600', color: C.inkDim, marginBottom: 6 },
  input: { minHeight: 46, borderRadius: 12, borderWidth: 1, borderColor: C.line, backgroundColor: C.mintSoft, paddingHorizontal: 14, color: C.ink, fontSize: 14 },
  primaryButton: { minHeight: 48, borderRadius: 12, alignItems: 'center', justifyContent: 'center', shadowColor: C.teal900, shadowOffset: { width: 0, height: 6 }, shadowOpacity: 0.2, shadowRadius: 10, elevation: 3 },
  primaryButtonText: { color: '#fff', fontSize: 15, fontWeight: '700' },
});
