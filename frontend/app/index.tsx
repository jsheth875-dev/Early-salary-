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
  Animated,
  Easing,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import * as LocalAuthentication from 'expo-local-authentication';
import { router } from 'expo-router';
import AsyncStorage from '@react-native-async-storage/async-storage';
import axios from 'axios';

import { BACKEND_URL } from "../constants";
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { perfLog, perfNow } from '../lib/performance';
import { useAuth } from '../lib/session';
import { hashPin, isLegacyPinHash, verifyPin } from '../lib/pin';

const PREF_KEY = 'security_privacy_preferences';
const PIN_KEY = 'transaction_pin_hash';

const C = {
  bg: '#F3F7F5',
  card: '#FFFFFF',
  teal900: '#0B3B3A',
  teal700: '#12554F',
  mint: '#22B57E',
  mintLight: '#DCF3E7',
  gold: '#E7A93C',
  goldLight: '#FBEBCC',
  ink: '#0E2321',
  inkDim: '#5E7370',
  inkFaint: '#94A6A2',
  line: '#E7EEEB',
};

const showAlert = (title: string, message: string) => {
  if (Platform.OS === 'web') {
    window.alert(`${title}\n${message}`);
  } else {
    Alert.alert(title, message);
  }
};

function BrandBadge({ size = 52, radius = 16, iconSize = 22 }: { size?: number; radius?: number; iconSize?: number }) {
  return (
    <LinearGradient
      colors={[C.mint, C.teal700]}
      start={{ x: 0, y: 0 }}
      end={{ x: 1, y: 1 }}
      style={{
        width: size,
        height: size,
        borderRadius: radius,
        alignItems: 'center',
        justifyContent: 'center',
        shadowColor: C.teal700,
        shadowOpacity: 0.25,
        shadowRadius: 12,
        shadowOffset: { width: 0, height: 8 },
        elevation: 6,
      }}
    >
      <Ionicons name="flash" size={iconSize} color="#fff" />
    </LinearGradient>
  );
}

function GradientButton({
  onPress,
  disabled,
  loading,
  children,
  style,
}: {
  onPress: () => void;
  disabled?: boolean;
  loading?: boolean;
  children: React.ReactNode;
  style?: any;
}) {
  return (
    <TouchableOpacity
      activeOpacity={0.9}
      onPress={onPress}
      disabled={disabled || loading}
      style={[styles.btnWrap, disabled && styles.btnDisabled, style]}
    >
      <LinearGradient
        colors={disabled ? ['#CBD5D2', '#B8C7C3'] : [C.mint, C.teal700]}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={styles.btnGrad}
      >
        {loading ? <ActivityIndicator color="#fff" /> : children}
      </LinearGradient>
    </TouchableOpacity>
  );
}

const BRAND_LETTERS = 'Advance Money'.split('');

function LoginLoadingOverlay({ visible }: { visible: boolean }) {
  const opacity = useRef(new Animated.Value(0)).current;
  const badgeScale = useRef(new Animated.Value(1)).current;
  const letterAnims = useRef(BRAND_LETTERS.map(() => new Animated.Value(0))).current;
  const dotAnims = useRef([0, 1, 2].map(() => new Animated.Value(0))).current;
  const progress = useRef(new Animated.Value(0)).current;
  const [mounted, setMounted] = useState(visible);

  useEffect(() => {
    let loops: Animated.CompositeAnimation[] = [];

    if (visible) {
      setMounted(true);
      Animated.timing(opacity, {
        toValue: 1,
        duration: 280,
        useNativeDriver: true,
      }).start();

      const badgeLoop = Animated.loop(
        Animated.sequence([
          Animated.timing(badgeScale, {
            toValue: 1.08,
            duration: 550,
            easing: Easing.inOut(Easing.ease),
            useNativeDriver: true,
          }),
          Animated.timing(badgeScale, {
            toValue: 1,
            duration: 550,
            easing: Easing.inOut(Easing.ease),
            useNativeDriver: true,
          }),
        ])
      );
      badgeLoop.start();
      loops.push(badgeLoop);

      letterAnims.forEach((anim, i) => {
        const loop = Animated.loop(
          Animated.sequence([
            Animated.delay(i * 90),
            Animated.timing(anim, {
              toValue: 1,
              duration: 380,
              easing: Easing.inOut(Easing.ease),
              useNativeDriver: true,
            }),
            Animated.timing(anim, {
              toValue: 0,
              duration: 380,
              easing: Easing.inOut(Easing.ease),
              useNativeDriver: true,
            }),
            Animated.delay(Math.max(0, (BRAND_LETTERS.length - i - 1) * 90)),
          ])
        );
        loop.start();
        loops.push(loop);
      });

      dotAnims.forEach((anim, i) => {
        const loop = Animated.loop(
          Animated.sequence([
            Animated.delay(i * 150),
            Animated.timing(anim, {
              toValue: 1,
              duration: 440,
              easing: Easing.inOut(Easing.ease),
              useNativeDriver: true,
            }),
            Animated.timing(anim, {
              toValue: 0,
              duration: 440,
              easing: Easing.inOut(Easing.ease),
              useNativeDriver: true,
            }),
          ])
        );
        loop.start();
        loops.push(loop);
      });

      progress.setValue(0);
      Animated.timing(progress, {
        toValue: 0.92,
        duration: 1900,
        easing: Easing.inOut(Easing.ease),
        useNativeDriver: false,
      }).start();
    } else {
      Animated.timing(progress, {
        toValue: 1,
        duration: 260,
        easing: Easing.out(Easing.ease),
        useNativeDriver: false,
      }).start();
      Animated.timing(opacity, {
        toValue: 0,
        duration: 320,
        useNativeDriver: true,
      }).start(({ finished }) => {
        if (finished) setMounted(false);
      });
    }

    return () => {
      loops.forEach((l) => l.stop());
    };
  }, [visible]);

  if (!mounted) return null;

  return (
    <Animated.View
      pointerEvents={visible ? 'auto' : 'none'}
      style={[styles.loadingOverlay, { opacity }]}
    >
      <Animated.View style={{ transform: [{ scale: badgeScale }] }}>
        <LinearGradient
          colors={[C.mint, C.teal700]}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={styles.loadingBadge}
        >
          <Ionicons name="flash" size={26} color="#fff" />
        </LinearGradient>
      </Animated.View>

      <View style={styles.loadingBrandRow}>
        {BRAND_LETTERS.map((ch, i) => (
          <Animated.Text
            key={i}
            style={[
              styles.loadingBrandLetter,
              {
                transform: [
                  {
                    translateY: letterAnims[i].interpolate({
                      inputRange: [0, 1],
                      outputRange: [0, -5],
                    }),
                  },
                ],
                opacity: letterAnims[i].interpolate({
                  inputRange: [0, 1],
                  outputRange: [0.55, 1],
                }),
              },
            ]}
          >
            {ch === ' ' ? ' ' : ch}
          </Animated.Text>
        ))}
      </View>

      <View style={styles.loadingCaptionRow}>
        <Text style={styles.loadingCaption}>Signing you in</Text>
        <View style={styles.loadingDots}>
          {dotAnims.map((anim, i) => (
            <Animated.View
              key={i}
              style={[
                styles.loadingDot,
                {
                  transform: [
                    {
                      translateY: anim.interpolate({
                        inputRange: [0, 1],
                        outputRange: [0, -3],
                      }),
                    },
                  ],
                  opacity: anim.interpolate({
                    inputRange: [0, 1],
                    outputRange: [0.3, 1],
                  }),
                },
              ]}
            />
          ))}
        </View>
      </View>

      <View style={styles.loadingTrack}>
        <Animated.View
          style={{
            height: '100%',
            width: progress.interpolate({
              inputRange: [0, 1],
              outputRange: ['0%', '100%'],
            }),
          }}
        >
          <LinearGradient
            colors={[C.mint, C.teal700]}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 0 }}
            style={styles.loadingFill}
          />
        </Animated.View>
      </View>
    </Animated.View>
  );
}

export default function Login() {
  const insets = useSafeAreaInsets();
  const { user: sessionUser, token, authenticated, restoring, signIn, setTokenOnly, updateUser, signOut } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [showLoginOverlay, setShowLoginOverlay] = useState(false);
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
  const [focusField, setFocusField] = useState<string | null>(null);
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
    setShowLoginOverlay(true);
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
        routeUser(userData);
      }
    } catch (error: any) {
      if (!error?.response) {
        showAlert(
          'Connection problem',
          __DEV__
            ? `Cannot reach the server at ${BACKEND_URL}. Is the backend running on port 8001?`
            : 'We could not reach the server. Please check your internet connection and try again.'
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
      setShowLoginOverlay(false);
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
        promptMessage: 'Unlock Advance Pay',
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
    if (!/^\d{4}$/.test(quickPin) || !verifyPin(quickPin, storedPin)) {
      showAlert('Incorrect mPIN', 'Enter your saved 4-digit mPIN.');
      return;
    }
    if (isLegacyPinHash(storedPin)) {
      // Upgrade PINs saved in the old reversible format.
      await AsyncStorage.setItem(PIN_KEY, hashPin(quickPin));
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
        <ActivityIndicator size="large" color={C.mint} />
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
            <View style={styles.brand}>
              <BrandBadge />
              <Text style={styles.brandName}>Create Password</Text>
              <Text style={styles.brandTag}>Set your own password before using your account</Text>
            </View>

            <View style={styles.form}>
              <View style={styles.userNotice}>
                <Text style={styles.userNoticeText}>{pendingPasswordUser.email}</Text>
              </View>

              <Text style={styles.fieldLabel}>New Password</Text>
              <View style={[styles.fieldBox, focusField === 'newPw' && styles.fieldBoxFocused]}>
                <Ionicons name="lock-closed-outline" size={18} color={C.inkFaint} style={styles.fieldIcon} />
                <TextInput
                  style={styles.input}
                  placeholder="Enter new password"
                  secureTextEntry={!showNewPassword}
                  value={newPassword}
                  onChangeText={setNewPassword}
                  onFocus={() => setFocusField('newPw')}
                  onBlur={() => setFocusField(null)}
                  placeholderTextColor={C.inkFaint}
                />
                <TouchableOpacity onPress={() => setShowNewPassword(!showNewPassword)} style={styles.eyeIcon}>
                  <Ionicons name={showNewPassword ? 'eye-outline' : 'eye-off-outline'} size={18} color={C.inkFaint} />
                </TouchableOpacity>
              </View>

              <Text style={styles.fieldLabel}>Confirm Password</Text>
              <View style={[styles.fieldBox, focusField === 'confirmPw' && styles.fieldBoxFocused]}>
                <Ionicons name="shield-checkmark-outline" size={18} color={C.inkFaint} style={styles.fieldIcon} />
                <TextInput
                  style={styles.input}
                  placeholder="Confirm new password"
                  secureTextEntry={!showConfirmPassword}
                  value={confirmPassword}
                  onChangeText={setConfirmPassword}
                  onFocus={() => setFocusField('confirmPw')}
                  onBlur={() => setFocusField(null)}
                  placeholderTextColor={C.inkFaint}
                />
                <TouchableOpacity onPress={() => setShowConfirmPassword(!showConfirmPassword)} style={styles.eyeIcon}>
                  <Ionicons name={showConfirmPassword ? 'eye-outline' : 'eye-off-outline'} size={18} color={C.inkFaint} />
                </TouchableOpacity>
              </View>

              <GradientButton
                onPress={handleChangeInitialPassword}
                disabled={!newPassword || !confirmPassword}
                loading={loading}
                style={{ marginTop: 6 }}
              >
                <Text style={styles.btnText}>Update Password</Text>
                <Ionicons name="checkmark" size={20} color="#fff" style={{ marginLeft: 6 }} />
              </GradientButton>
            </View>

            <View style={styles.footerBlock}>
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
          {/* Coin accent */}
          <View style={styles.coinRow}>
            <View style={styles.coin}>
              <Text style={styles.coinRupee}>₹</Text>
            </View>
            <View style={styles.coinBubble}>
              <Text style={styles.coinBubbleText}>Log in to grab it </Text>
              <Ionicons name="arrow-forward" size={12} color={C.teal900} />
            </View>
          </View>

          {/* Brand */}
          <View style={styles.brand}>
            <BrandBadge />
            <Text style={styles.brandName}>Advance Pay</Text>
            <Text style={styles.brandTag}>Earned wage, whenever you need it</Text>
          </View>

          {quickAuthUser ? (
            <View style={styles.quickAuthBox}>
              <Text style={styles.quickAuthTitle}>Quick Login</Text>
              <Text style={styles.quickAuthText}>
                Continue as {quickAuthUser.name || quickAuthUser.email || 'your saved account'}
              </Text>
              {quickAuthPrefs.biometric && Platform.OS !== 'web' ? (
                <GradientButton onPress={() => unlockWithBiometric()} loading={quickAuthLoading} style={{ marginTop: 6 }}>
                  <Ionicons name="finger-print" size={20} color="#fff" style={{ marginRight: 8 }} />
                  <Text style={styles.btnText}>Unlock with Biometrics</Text>
                </GradientButton>
              ) : null}
              {quickAuthPrefs.transactionPin ? (
                <>
                  <Text style={[styles.fieldLabel, { marginTop: 12 }]}>4-digit mPIN</Text>
                  <View style={[styles.fieldBox, focusField === 'pin' && styles.fieldBoxFocused]}>
                    <Ionicons name="keypad-outline" size={18} color={C.inkFaint} style={styles.fieldIcon} />
                    <TextInput
                      style={styles.input}
                      placeholder="••••"
                      keyboardType="numeric"
                      maxLength={4}
                      secureTextEntry
                      value={quickPin}
                      onChangeText={setQuickPin}
                      onFocus={() => setFocusField('pin')}
                      onBlur={() => setFocusField(null)}
                      placeholderTextColor={C.inkFaint}
                    />
                  </View>
                  <GradientButton
                    onPress={unlockWithPin}
                    disabled={quickPin.length !== 4}
                  >
                    <Text style={styles.btnText}>Unlock with mPIN</Text>
                  </GradientButton>
                </>
              ) : null}
              <TouchableOpacity onPress={usePasswordLogin} style={{ alignItems: 'center', paddingVertical: 4 }}>
                <Text style={styles.linkText}>Use password login</Text>
              </TouchableOpacity>
            </View>
          ) : null}

          {/* Login form */}
          <View style={[styles.form, quickAuthUser && { marginTop: 22 }]}>
            <Text style={styles.fieldLabel}>Email / Mobile / Employee ID</Text>
            <View style={[styles.fieldBox, focusField === 'id' && styles.fieldBoxFocused]}>
              <Ionicons name="person-outline" size={18} color={C.inkFaint} style={styles.fieldIcon} />
              <TextInput
                style={styles.input}
                placeholder="Enter email, mobile, or employee ID"
                autoCapitalize="none"
                value={email}
                onChangeText={setEmail}
                onFocus={() => setFocusField('id')}
                onBlur={() => setFocusField(null)}
                placeholderTextColor={C.inkFaint}
              />
            </View>

            <Text style={styles.fieldLabel}>Password</Text>
            <View style={[styles.fieldBox, focusField === 'pw' && styles.fieldBoxFocused]}>
              <Ionicons name="lock-closed-outline" size={18} color={C.inkFaint} style={styles.fieldIcon} />
              <TextInput
                style={styles.input}
                placeholder="••••••••"
                secureTextEntry={!showPassword}
                value={password}
                onChangeText={setPassword}
                onFocus={() => setFocusField('pw')}
                onBlur={() => setFocusField(null)}
                placeholderTextColor={C.inkFaint}
              />
              <TouchableOpacity onPress={() => setShowPassword(!showPassword)} style={styles.eyeIcon}>
                <Ionicons name={showPassword ? 'eye-outline' : 'eye-off-outline'} size={18} color={C.inkFaint} />
              </TouchableOpacity>
            </View>

            <TouchableOpacity style={styles.forgotRow} onPress={() => router.push('/forgot-password')}>
              <Text style={styles.forgotLabel}>Forgot password?</Text>
              <Text style={styles.forgotAction}> Reset</Text>
            </TouchableOpacity>

            <GradientButton
              onPress={handleLogin}
              disabled={!email || !password}
              loading={loading}
            >
              <Text style={styles.btnText}>Log in</Text>
              <Ionicons name="arrow-forward" size={20} color="#fff" style={{ marginLeft: 6 }} />
            </GradientButton>

            <View style={styles.signupContainer}>
              <Text style={styles.signupText}>Do not have an account? </Text>
              <TouchableOpacity onPress={() => router.push('/signup')}>
                <Text style={styles.signupLink}>Sign Up</Text>
              </TouchableOpacity>
            </View>
          </View>

          <View style={styles.footerBlock}>
            <Text style={styles.footerText}>By continuing you agree to our Terms & Privacy Policy</Text>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
      <LoginLoadingOverlay visible={showLoginOverlay} />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: C.bg,
  },
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: C.bg,
  },
  keyboardView: {
    flex: 1,
  },
  scrollContent: {
    flexGrow: 1,
    paddingHorizontal: 24,
    justifyContent: 'space-between',
  },

  // coin accent
  coinRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 20,
    gap: 10,
  },
  coin: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: C.gold,
    borderWidth: 2,
    borderColor: '#B9812A',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: C.gold,
    shadowOpacity: 0.35,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 4,
  },
  coinRupee: {
    fontSize: 20,
    fontWeight: '700',
    color: '#7A5416',
  },
  coinBubble: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: C.card,
    borderWidth: 1,
    borderColor: C.line,
    borderRadius: 100,
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  coinBubbleText: {
    fontSize: 12,
    color: C.teal900,
    fontWeight: '600',
  },

  // brand
  brand: {
    alignItems: 'center',
    marginTop: 28,
    marginBottom: 8,
  },
  brandName: {
    fontSize: 24,
    fontWeight: '700',
    color: C.teal900,
    marginTop: 14,
    letterSpacing: 0.3,
  },
  brandTag: {
    fontSize: 13,
    color: C.inkFaint,
    marginTop: 8,
    textAlign: 'center',
  },

  // form
  form: {
    marginTop: 24,
  },
  fieldLabel: {
    fontSize: 12,
    fontWeight: '600',
    color: C.inkDim,
    marginBottom: 6,
    marginLeft: 2,
  },
  fieldBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: C.card,
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: C.line,
    paddingHorizontal: 14,
    marginBottom: 14,
  },
  fieldBoxFocused: {
    borderColor: C.mint,
  },
  fieldIcon: {
    marginRight: 8,
  },
  input: {
    flex: 1,
    paddingVertical: 14,
    fontSize: 15,
    color: C.ink,
  },
  eyeIcon: {
    padding: 6,
  },

  // forgot
  forgotRow: {
    flexDirection: 'row',
    alignSelf: 'flex-end',
    marginBottom: 18,
  },
  forgotLabel: {
    fontSize: 12.5,
    color: C.inkFaint,
  },
  forgotAction: {
    fontSize: 12.5,
    color: C.teal700,
    fontWeight: '600',
  },

  // gradient button
  btnWrap: {
    borderRadius: 14,
    marginBottom: 18,
    shadowColor: C.teal700,
    shadowOpacity: 0.2,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 10 },
    elevation: 4,
  },
  btnDisabled: {
    shadowOpacity: 0,
    elevation: 0,
  },
  btnGrad: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    paddingVertical: 15,
    borderRadius: 14,
  },
  btnText: {
    color: '#fff',
    fontSize: 15,
    fontWeight: '600',
  },

  // signup
  signupContainer: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 4,
  },
  signupText: {
    fontSize: 13,
    color: C.inkFaint,
  },
  signupLink: {
    fontSize: 13,
    color: C.teal700,
    fontWeight: '600',
  },

  // quick auth panel
  quickAuthBox: {
    marginTop: 22,
    backgroundColor: C.card,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: C.line,
    padding: 16,
  },
  quickAuthTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: C.teal900,
    marginBottom: 4,
    textAlign: 'center',
  },
  quickAuthText: {
    fontSize: 12.5,
    color: C.inkFaint,
    textAlign: 'center',
    marginBottom: 12,
  },
  linkText: {
    fontSize: 12.5,
    color: C.teal700,
    fontWeight: '600',
  },

  // change-password notice
  userNotice: {
    backgroundColor: C.mintLight,
    borderWidth: 1,
    borderColor: C.mint,
    borderRadius: 12,
    padding: 12,
    marginBottom: 16,
  },
  userNoticeText: {
    color: C.teal900,
    fontSize: 13,
    fontWeight: '600',
    textAlign: 'center',
  },

  // footer
  footerBlock: {
    alignItems: 'center',
    marginTop: 18,
    marginBottom: 20,
  },
  footerText: {
    fontSize: 11,
    color: C.inkFaint,
    textAlign: 'center',
  },
  footerLink: {
    fontSize: 13,
    color: C.teal700,
    fontWeight: '600',
  },

  // branded login loading overlay
  loadingOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: C.bg,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 24,
    zIndex: 50,
  },
  loadingBadge: {
    width: 58,
    height: 58,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 18,
    shadowColor: C.mint,
    shadowOpacity: 0.35,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 8 },
    elevation: 6,
  },
  loadingBrandRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
  },
  loadingBrandLetter: {
    fontSize: 22,
    fontWeight: '700',
    color: C.teal900,
    letterSpacing: 0.3,
  },
  loadingCaptionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 10,
  },
  loadingCaption: {
    fontSize: 12.5,
    color: C.inkFaint,
    fontWeight: '500',
  },
  loadingDots: {
    flexDirection: 'row',
    alignItems: 'center',
    marginLeft: 6,
  },
  loadingDot: {
    width: 4,
    height: 4,
    borderRadius: 2,
    backgroundColor: C.inkFaint,
    marginHorizontal: 1.5,
  },
  loadingTrack: {
    width: 150,
    height: 4,
    borderRadius: 100,
    backgroundColor: C.line,
    marginTop: 22,
    overflow: 'hidden',
  },
  loadingFill: {
    flex: 1,
    borderRadius: 100,
  },
});
