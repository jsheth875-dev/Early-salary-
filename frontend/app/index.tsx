import React, { useState, useEffect, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TextInput,
  TouchableOpacity,
  SafeAreaView,
  KeyboardAvoidingView,
  Platform,
  ActivityIndicator,
  Alert,
  ScrollView,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as LocalAuthentication from 'expo-local-authentication';
import { router } from 'expo-router';
import AsyncStorage from '@react-native-async-storage/async-storage';
import axios from 'axios';

import { BACKEND_URL } from "../constants";
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { perfLog, perfNow } from '../lib/performance';
import { useAuth } from '../lib/session';

const PREF_KEY = 'security_privacy_preferences';
const PIN_KEY = 'transaction_pin_hash';
const pinHash = (value: string) => value.split('').reverse().join('pin_');

const showAlert = (title: string, message: string) => {
  if (Platform.OS === 'web') {
    window.alert(`${title}\n${message}`);
  } else {
    Alert.alert(title, message);
  }
};
export default function Login() {
  const insets = useSafeAreaInsets();
  const { user: sessionUser, token, authenticated, restoring, signIn, setTokenOnly, updateUser, signOut } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [checkingAuth, setCheckingAuth] = useState(true);
  const [pendingPasswordUser, setPendingPasswordUser] = useState<any>(null);
  const [currentLoginPassword, setCurrentLoginPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [quickAuthUser, setQuickAuthUser] = useState<any>(null);
  const [quickAuthPrefs, setQuickAuthPrefs] = useState({ biometric: false, transactionPin: false });
  const [quickPin, setQuickPin] = useState('');
  const [quickAuthLoading, setQuickAuthLoading] = useState(false);
  const existingAuthCheckedRef = useRef(false);

  const routeUser = (user: any) => {
    if (user.role === 'admin') {
      router.replace('/admin-panel');
    } else if (user.role === 'employer') {
      router.replace('/employer-panel');
    } else {
      router.replace('/dashboard');
    }
  };

  useEffect(() => {
    if (restoring) return;
    if (existingAuthCheckedRef.current) return;
    existingAuthCheckedRef.current = true;
    checkExistingAuth();
  }, [restoring, authenticated, sessionUser, token]);

  const checkExistingAuth = async () => {
    const start = perfNow();
    try {
      if (authenticated && sessionUser && token) {
        if (sessionUser.must_change_password) {
          await signOut();
          return;
        }
        const prefsStart = perfNow();
        const [storedPrefs, storedPin] = await Promise.all([
          AsyncStorage.getItem(PREF_KEY),
          AsyncStorage.getItem(PIN_KEY),
        ]);
        perfLog('Login quick auth storage read', perfNow() - prefsStart);
        const prefsParseStart = perfNow();
        const prefs = storedPrefs ? JSON.parse(storedPrefs) : {};
        perfLog('Login quick auth prefs parse', perfNow() - prefsParseStart);
        const biometricEnabled = prefs.biometric === true;
        const pinEnabled = prefs.transactionPin === true && Boolean(storedPin);
        if (biometricEnabled || pinEnabled) {
          setQuickAuthUser(sessionUser);
          setQuickAuthPrefs({ biometric: biometricEnabled, transactionPin: pinEnabled });
          if (biometricEnabled && Platform.OS !== 'web') {
            void unlockWithBiometric(sessionUser);
          }
          return;
        }
        routeUser(sessionUser);
      }
    } catch (error) {
      console.error('Error checking auth:', error);
    } finally {
      setCheckingAuth(false);
      perfLog('Login existing auth check', perfNow() - start);
    }
  };

  const handleLogin = async () => {
    if (!email || !password) {
      showAlert('Error', 'Please enter login ID and password');
      return;
    }

    setLoading(true);
    const start = perfNow();
    try {
      const apiStart = perfNow();
      const response = await axios.post(`${BACKEND_URL}/api/login`, {
        email: email.toLowerCase().trim(),
        password: password,
      });
      perfLog('Login API', perfNow() - apiStart);

      if (response.data.success) {
        const userData = response.data.user;
        const token = response.data.token;
        if (!token) {
          showAlert('Error', 'Login session was not issued. Please contact support.');
          return;
        }
        if (userData.must_change_password && userData.role !== 'admin') {
          await setTokenOnly(token);
          setPendingPasswordUser(userData);
          setCurrentLoginPassword(password);
          return;
        }
        const saveStart = perfNow();
        await signIn(userData, token);
        perfLog('Login save auth session', perfNow() - saveStart);
        
        // Navigate based on role with slight delay for state to settle
        routeUser(userData);
      }
    } catch (error: any) {
      if (!error?.response) {
        showAlert(
          'Backend Not Reachable',
          `Cannot connect to API at ${BACKEND_URL}.\nStart backend on port 8001 and try again.`
        );
        return;
      }
      const status = error?.response?.status ? ` (${error.response.status})` : '';
      const detail = error?.response?.data?.detail;
      const message = typeof detail === 'string'
        ? detail
        : error?.message || 'Login failed. Please try again.';
      showAlert('Error', `${message}${status}`);
    } finally {
      setLoading(false);
      perfLog('Login total', perfNow() - start);
    }
  };

  const unlockWithBiometric = async (targetUser = quickAuthUser) => {
    if (!targetUser || Platform.OS === 'web') return;
    setQuickAuthLoading(true);
    try {
      const [hasHardware, enrolled] = await Promise.all([
        LocalAuthentication.hasHardwareAsync(),
        LocalAuthentication.isEnrolledAsync(),
      ]);
      if (!hasHardware || !enrolled) {
        showAlert('Biometric Not Available', 'Please set up fingerprint or face unlock on this device, or use mPIN/password login.');
        return;
      }
      const result = await LocalAuthentication.authenticateAsync({
        promptMessage: 'Unlock Early Salary',
        cancelLabel: 'Use mPIN',
        disableDeviceFallback: false,
      });
      if (result.success) routeUser(targetUser);
    } catch {
      showAlert('Biometric Error', 'Unable to start biometric login on this device.');
    } finally {
      setQuickAuthLoading(false);
    }
  };

  const unlockWithPin = async () => {
    if (!quickAuthUser) return;
    const storedPin = await AsyncStorage.getItem(PIN_KEY);
    if (!/^\d{4}$/.test(quickPin) || !storedPin || pinHash(quickPin) !== storedPin) {
      showAlert('Incorrect mPIN', 'Enter your saved 4-digit mPIN.');
      return;
    }
    setQuickPin('');
    routeUser(quickAuthUser);
  };

  const usePasswordLogin = async () => {
    setQuickAuthUser(null);
    setQuickPin('');
    await signOut();
  };

  const handleChangeInitialPassword = async () => {
    if (!newPassword || !confirmPassword) {
      showAlert('Error', 'Enter and confirm your new password');
      return;
    }
    if (newPassword.length < 6) {
      showAlert('Error', 'Password must be at least 6 characters');
      return;
    }
    if (newPassword !== confirmPassword) {
      showAlert('Error', 'Passwords do not match');
      return;
    }

    setLoading(true);
    try {
      const response = await axios.post(`${BACKEND_URL}/api/change-initial-password`, {
        email: pendingPasswordUser.email,
        current_password: currentLoginPassword,
        new_password: newPassword,
      });
      if (response.data.success) {
        const updatedUser = response.data.user;
        if (response.data.token) {
          await signIn(updatedUser, response.data.token);
        } else {
          await updateUser(updatedUser);
        }
        setPendingPasswordUser(null);
        setCurrentLoginPassword('');
        setNewPassword('');
        setConfirmPassword('');
        showAlert('Success', 'Password updated successfully');
        routeUser(updatedUser);
      }
    } catch (error: any) {
      const detail = error?.response?.data?.detail;
      showAlert('Error', typeof detail === 'string' ? detail : 'Failed to update password');
    } finally {
      setLoading(false);
    }
  };

  if (checkingAuth) {
    return (
      <View style={styles.loadingContainer}>
        <ActivityIndicator size="large" color="#2563eb" />
      </View>
    );
  }

  if (pendingPasswordUser) {
    return (
      <SafeAreaView style={styles.container}>
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          style={styles.keyboardView}
        >
          <ScrollView
            contentContainerStyle={[styles.scrollContent, { paddingTop: Math.max(insets.top, 12), paddingBottom: Math.max(insets.bottom + 24, 36) }]}
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
          >
            <View style={styles.header}>
              <View style={styles.logoContainer}>
                <Ionicons name="key-outline" size={46} color="#2563eb" />
              </View>
              <Text style={styles.title}>Create Password</Text>
              <Text style={styles.subtitle}>Set your own password before using your account</Text>
            </View>

            <View style={styles.form}>
              <View style={styles.userNotice}>
                <Text style={styles.userNoticeText}>{pendingPasswordUser.email}</Text>
              </View>

              <Text style={styles.label}>New Password</Text>
              <View style={styles.inputContainer}>
                <Ionicons name="lock-closed-outline" size={20} color="#94a3b8" style={styles.inputIcon} />
                <TextInput
                  style={styles.input}
                  placeholder="Enter new password"
                  secureTextEntry={!showNewPassword}
                  value={newPassword}
                  onChangeText={setNewPassword}
                  placeholderTextColor="#94a3b8"
                />
                <TouchableOpacity onPress={() => setShowNewPassword(!showNewPassword)} style={styles.eyeIcon}>
                  <Ionicons name={showNewPassword ? "eye-outline" : "eye-off-outline"} size={20} color="#94a3b8" />
                </TouchableOpacity>
              </View>

              <Text style={styles.label}>Confirm Password</Text>
              <View style={styles.inputContainer}>
                <Ionicons name="shield-checkmark-outline" size={20} color="#94a3b8" style={styles.inputIcon} />
                <TextInput
                  style={styles.input}
                  placeholder="Confirm new password"
                  secureTextEntry={!showConfirmPassword}
                  value={confirmPassword}
                  onChangeText={setConfirmPassword}
                  placeholderTextColor="#94a3b8"
                />
                <TouchableOpacity onPress={() => setShowConfirmPassword(!showConfirmPassword)} style={styles.eyeIcon}>
                  <Ionicons name={showConfirmPassword ? "eye-outline" : "eye-off-outline"} size={20} color="#94a3b8" />
                </TouchableOpacity>
              </View>

              <TouchableOpacity
                style={[styles.loginButton, (!newPassword || !confirmPassword) && styles.loginButtonDisabled]}
                onPress={handleChangeInitialPassword}
                disabled={!newPassword || !confirmPassword || loading}
              >
                {loading ? (
                  <ActivityIndicator color="#fff" />
                ) : (
                  <>
                    <Text style={styles.loginButtonText}>Update Password</Text>
                    <Ionicons name="checkmark" size={20} color="#fff" />
                  </>
                )}
              </TouchableOpacity>
            </View>

            <View style={styles.footer}>
              <TouchableOpacity onPress={() => {
                setPendingPasswordUser(null);
                setCurrentLoginPassword('');
                setPassword('');
              }}>
                <Text style={styles.footerLink}>Use another account</Text>
              </TouchableOpacity>
            </View>
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.container}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        style={styles.keyboardView}
      >
        <ScrollView 
          contentContainerStyle={[styles.scrollContent, { paddingTop: Math.max(insets.top, 12), paddingBottom: Math.max(insets.bottom + 24, 36) }]}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          {/* Header */}
          <View style={styles.header}>
            <View style={styles.logoContainer}>
              <Ionicons name="wallet" size={48} color="#2563eb" />
            </View>
            <Text style={styles.title}>Welcome Back</Text>
            <Text style={styles.subtitle}>Login to access your employee benefits</Text>
          </View>

          {quickAuthUser ? (
            <View style={styles.quickAuthBox}>
              <Text style={styles.quickAuthTitle}>Quick Login</Text>
              <Text style={styles.quickAuthText}>Continue as {quickAuthUser.name || quickAuthUser.email || 'your saved account'}</Text>
              {quickAuthPrefs.biometric && Platform.OS !== 'web' ? (
                <TouchableOpacity style={styles.loginButton} onPress={() => unlockWithBiometric()} disabled={quickAuthLoading}>
                  {quickAuthLoading ? <ActivityIndicator color="#fff" /> : (
                    <>
                      <Ionicons name="finger-print" size={22} color="#fff" />
                      <Text style={styles.loginButtonText}>Unlock with Biometrics</Text>
                    </>
                  )}
                </TouchableOpacity>
              ) : null}
              {quickAuthPrefs.transactionPin ? (
                <>
                  <View style={styles.inputContainer}>
                    <Ionicons name="keypad-outline" size={20} color="#94a3b8" style={styles.inputIcon} />
                    <TextInput
                      style={styles.input}
                      placeholder="Enter 4-digit mPIN"
                      keyboardType="numeric"
                      maxLength={4}
                      secureTextEntry
                      value={quickPin}
                      onChangeText={setQuickPin}
                      placeholderTextColor="#94a3b8"
                    />
                  </View>
                  <TouchableOpacity style={[styles.loginButton, quickPin.length !== 4 && styles.loginButtonDisabled]} onPress={unlockWithPin} disabled={quickPin.length !== 4}>
                    <Text style={styles.loginButtonText}>Unlock with mPIN</Text>
                  </TouchableOpacity>
                </>
              ) : null}
              <TouchableOpacity onPress={usePasswordLogin} style={styles.passwordLoginLink}>
                <Text style={styles.forgotPasswordText}>Use password login</Text>
              </TouchableOpacity>
            </View>
          ) : null}

          {/* Login Form */}
          <View style={[styles.form, quickAuthUser && styles.formAfterQuickAuth]}>
            <Text style={styles.label}>Email / Mobile / Employee ID</Text>
            <View style={styles.inputContainer}>
              <Ionicons name="mail-outline" size={20} color="#94a3b8" style={styles.inputIcon} />
              <TextInput
                style={styles.input}
                placeholder="Enter email, mobile, or employee ID"
                keyboardType="default"
                autoCapitalize="none"
                value={email}
                onChangeText={setEmail}
                placeholderTextColor="#94a3b8"
              />
            </View>

            <Text style={styles.label}>Password</Text>
            <View style={styles.inputContainer}>
              <Ionicons name="lock-closed-outline" size={20} color="#94a3b8" style={styles.inputIcon} />
              <TextInput
                style={styles.input}
                placeholder="Enter your password"
                secureTextEntry={!showPassword}
                value={password}
                onChangeText={setPassword}
                placeholderTextColor="#94a3b8"
              />
              <TouchableOpacity onPress={() => setShowPassword(!showPassword)} style={styles.eyeIcon}>
                <Ionicons 
                  name={showPassword ? "eye-outline" : "eye-off-outline"} 
                  size={20} 
                  color="#94a3b8" 
                />
              </TouchableOpacity>
            </View>

            <TouchableOpacity style={styles.forgotPassword} onPress={() => router.push('/forgot-password')}>
              <Text style={styles.forgotPasswordText}>Forgot Password?</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[
                styles.loginButton,
                (!email || !password) && styles.loginButtonDisabled,
              ]}
              onPress={handleLogin}
              disabled={!email || !password || loading}
            >
              {loading ? (
                <ActivityIndicator color="#fff" />
              ) : (
                <>
                  <Text style={styles.loginButtonText}>Login</Text>
                  <Ionicons name="arrow-forward" size={20} color="#fff" />
                </>
              )}
            </TouchableOpacity>

            {/* Signup Link */}
            <View style={styles.signupContainer}>
              <Text style={styles.signupText}>Do not have an account? </Text>
              <TouchableOpacity onPress={() => router.push('/signup')}>
                <Text style={styles.signupLink}>Sign Up</Text>
              </TouchableOpacity>
            </View>
          </View>

          {/* Footer */}
          <View style={styles.footer}>
            <Text style={styles.footerText}>Need help?</Text>
            <TouchableOpacity>
              <Text style={styles.footerLink}>Contact Support</Text>
            </TouchableOpacity>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#fafafa',
  },
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#fafafa',
  },
  keyboardView: {
    flex: 1,
  },
  scrollContent: {
    flexGrow: 1,
    paddingHorizontal: 24,
    justifyContent: 'space-between',
  },
  header: {
    alignItems: 'center',
    marginTop: 36,
  },
  logoContainer: {
    width: 80,
    height: 80,
    borderRadius: 20,
    backgroundColor: '#fff',
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 24,
    borderWidth: 1,
    borderColor: '#e5e7eb',
  },
  title: {
    fontSize: 28,
    fontWeight: '400',
    color: '#0f172a',
    marginBottom: 8,
  },
  subtitle: {
    fontSize: 15,
    color: '#64748b',
    textAlign: 'center',
  },
  form: {
    marginTop: 32,
  },
  formAfterQuickAuth: {
    marginTop: 22,
  },
  quickAuthBox: {
    marginTop: 28,
    backgroundColor: '#fff',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#e5e7eb',
    padding: 16,
  },
  quickAuthTitle: {
    fontSize: 18,
    fontWeight: '400',
    color: '#0f172a',
    marginBottom: 4,
    textAlign: 'center',
  },
  quickAuthText: {
    fontSize: 13,
    color: '#64748b',
    textAlign: 'center',
    marginBottom: 16,
  },
  passwordLoginLink: {
    alignItems: 'center',
    paddingVertical: 4,
  },
  label: {
    fontSize: 14,
    fontWeight: '400',
    color: '#0f172a',
    marginBottom: 8,
  },
  inputContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#fff',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#e5e7eb',
    marginBottom: 16,
    paddingHorizontal: 12,
  },
  inputIcon: {
    marginRight: 8,
  },
  input: {
    flex: 1,
    paddingVertical: 16,
    fontSize: 16,
    color: '#0f172a',
  },
  eyeIcon: {
    padding: 8,
  },
  forgotPassword: {
    alignSelf: 'flex-end',
    marginBottom: 24,
  },
  forgotPasswordText: {
    fontSize: 14,
    color: '#64748b',
    fontWeight: '400',
  },
  userNotice: {
    backgroundColor: '#eff6ff',
    borderWidth: 1,
    borderColor: '#bbf7d0',
    borderRadius: 12,
    padding: 14,
    marginBottom: 20,
  },
  userNoticeText: {
    color: '#047857',
    fontSize: 14,
    fontWeight: '400',
    textAlign: 'center',
  },
  loginButton: {
    backgroundColor: "#2563eb",
    paddingVertical: 16,
    borderRadius: 12,
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 8,
    marginBottom: 24,
  },
  loginButtonDisabled: {
    backgroundColor: '#cbd5e1',
  },
  loginButtonText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '400',
  },
  signupContainer: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
  },
  signupText: {
    fontSize: 14,
    color: '#64748b',
  },
  signupLink: {
    fontSize: 14,
    color: '#2563eb',
    fontWeight: '400',
  },
  footer: {
    alignItems: 'center',
    marginBottom: 32,
    marginTop: 40,
  },
  footerText: {
    fontSize: 14,
    color: '#64748b',
    marginBottom: 8,
  },
  footerLink: {
    fontSize: 14,
    color: '#2563eb',
    fontWeight: '400',
  },
});

