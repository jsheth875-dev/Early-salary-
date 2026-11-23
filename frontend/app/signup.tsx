import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Animated,
  Easing,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import Svg, { Circle, G, Path } from 'react-native-svg';
import MobileSafeScreen from '../components/MobileSafeScreen';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import axios from 'axios';

import { BACKEND_URL } from '../constants';
import { useAuth } from '../lib/session';
import { enableFeatureTips } from '../lib/featureTips';
import { markKycPrompt } from '../lib/onboarding';
import { uiDelay } from '../lib/uiTiming';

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
  shirt: '#BFE3F5',
  tie: '#1F3A5F',
  hair: '#3B2A20',
  skin: '#F2C29B',
};

const showAlert = (title: string, msg: string) => {
  if (Platform.OS === 'web') window.alert(`${title}\n${msg}`);
  else Alert.alert(title, msg);
};

/* ---------- SVG Mascot ---------- */
function Mascot({ size = 52, mouth = 'smile' }: { size?: number; mouth?: 'smile' | 'flat' | 'big' | 'wink' }) {
  const bob = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const running: Animated.CompositeAnimation[] = [];
    running[running.length] = Animated.loop(
      Animated.sequence([
        Animated.timing(bob, { toValue: 1, duration: 1200, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
        Animated.timing(bob, { toValue: 0, duration: 1200, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
      ])
    );
    running.forEach((animation) => animation.start());
    return () => running.forEach((animation) => animation.stop());
  }, [bob]);
  const translateY = bob.interpolate({ inputRange: [0, 1], outputRange: [0, -3] });
  return (
    <Animated.View style={{ transform: [{ translateY }] }}>
      <Svg width={size} height={size} viewBox="0 0 60 60">
        <G>
          <Path d="M8 54c0-10 5-16 22-16s22 6 22 16" fill={C.shirt} />
          <Path d="M22 40h16l-1 6-7 4-7-4z" fill={C.tie} opacity={0.9} />
          <Circle cx="30" cy="22" r="14" fill={C.skin} />
          <Path d="M16 22a14 14 0 0 1 14-14c5 0 8 2 10 5-4-1-9-1-13 1-4 2-7 5-8 9-1 2-2 2-3-1z" fill={C.hair} />
          <Circle cx="25" cy="23" r="1.6" fill="#20302c" />
          <Circle cx="35" cy="23" r="1.6" fill="#20302c" />
          {mouth === 'smile' && <Path d="M24 29q6 5 12 0" stroke="#20302c" strokeWidth={1.6} fill="none" strokeLinecap="round" />}
          {mouth === 'flat' && <Path d="M25 30q5 -2 10 0" stroke="#20302c" strokeWidth={1.6} fill="none" strokeLinecap="round" />}
          {mouth === 'big' && <Path d="M23 28q7 6 14 0" stroke="#20302c" strokeWidth={1.8} fill="none" strokeLinecap="round" />}
          {mouth === 'wink' && <Path d="M23 22l4 1M37 22l-4 1" stroke="#20302c" strokeWidth={1.6} strokeLinecap="round" />}
        </G>
      </Svg>
    </Animated.View>
  );
}

/* ---------- Waving hand (large, for welcome screens) ---------- */
function Wave({ size = 64 }: { size?: number }) {
  const wave = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const running: Animated.CompositeAnimation[] = [];
    running[running.length] = Animated.loop(
      Animated.sequence([
        Animated.timing(wave, { toValue: 1, duration: 400, useNativeDriver: true }),
        Animated.timing(wave, { toValue: -1, duration: 400, useNativeDriver: true }),
        Animated.timing(wave, { toValue: 0, duration: 400, useNativeDriver: true }),
        Animated.delay(400),
      ])
    );
    running.forEach((animation) => animation.start());
    return () => running.forEach((animation) => animation.stop());
  }, [wave]);
  const rotate = wave.interpolate({ inputRange: [-1, 0, 1], outputRange: ['-10deg', '0deg', '18deg'] });
  return (
    <Animated.Text style={{ fontSize: size, transform: [{ rotate }] }}>👋</Animated.Text>
  );
}

/* ---------- Journey (funny sign-up runner) ---------- */
function Journey({ onDone }: { onDone: () => void }) {
  const anim = useRef(new Animated.Value(0)).current;
  const bob = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const running: Animated.CompositeAnimation[] = [];
    Animated.timing(anim, { toValue: 1, duration: 3200, easing: Easing.linear, useNativeDriver: false }).start(() => onDone());
    running[running.length] = Animated.loop(
      Animated.sequence([
        Animated.timing(bob, { toValue: 1, duration: 300, useNativeDriver: true }),
        Animated.timing(bob, { toValue: 0, duration: 300, useNativeDriver: true }),
      ])
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
    running.forEach((animation) => animation.start());
    return () => running.forEach((animation) => animation.stop());
  }, []);
  const left = anim.interpolate({ inputRange: [0, 1], outputRange: ['2%', '94%'] });
  const bobY = bob.interpolate({ inputRange: [0, 1], outputRange: [0, -6] });
  const stops: Array<{ left: string; emoji: string; label: string }> = [
    { left: '2%', emoji: '🧑', label: 'You' },
    { left: '32%', emoji: '📝', label: 'Details' },
    { left: '62%', emoji: '🔐', label: 'Secure' },
    { left: '92%', emoji: '🎉', label: 'Welcome' },
  ];
  return (
    <View style={styles.journey}>
      <View style={styles.journeyTrack} />
      {stops.map((s) => (
        <View key={s.label} style={[styles.journeyStop, { left: s.left as any }]}>
          <View style={styles.journeyStopBadge}>
            <Text style={{ fontSize: 16 }}>{s.emoji}</Text>
          </View>
          <Text style={styles.journeyStopLabel}>{s.label}</Text>
        </View>
      ))}
      <Animated.Text
        style={[styles.journeyRunner, { left, transform: [{ translateX: -13 }, { translateY: bobY }] } as any]}
      >
        🏃
      </Animated.Text>
    </View>
  );
}

/* ---------- Confetti ---------- */
function Confetti({ count = 28 }: { count?: number }) {
  const pieces = useRef(
    Array.from({ length: count }, (_, i) => ({
      left: Math.random() * 100,
      delay: Math.random() * 400,
      dur: 1600 + Math.random() * 1200,
      color: [C.mint, C.gold, C.teal700, '#F4CC7C'][i % 4],
      anim: new Animated.Value(0),
    }))
  ).current;
  useEffect(() => {
    const running: Animated.CompositeAnimation[] = [];
    pieces.forEach((p) => {
      running[running.length] = Animated.loop(
        Animated.sequence([
          Animated.delay(p.delay),
          Animated.timing(p.anim, { toValue: 1, duration: p.dur, easing: Easing.linear, useNativeDriver: true }),
          Animated.timing(p.anim, { toValue: 0, duration: 0, useNativeDriver: true }),
        ])
      );
    });
    running.forEach((animation) => animation.start());
    return () => running.forEach((animation) => animation.stop());
  }, [pieces]);
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      {pieces.map((p, i) => {
        const translateY = p.anim.interpolate({ inputRange: [0, 1], outputRange: [-10, 420] });
        const rotate = p.anim.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '540deg'] });
        const opacity = p.anim.interpolate({ inputRange: [0, 0.85, 1], outputRange: [0.9, 0.9, 0] });
        return (
          <Animated.View key={i} style={{ position: 'absolute', top: 0, left: `${p.left}%`, width: 7, height: 12, backgroundColor: p.color, opacity, transform: [{ translateY }, { rotate }] }} />
        );
      })}
    </View>
  );
}

/* ==================================================================== */
export default function Signup() {
  const { signIn } = useAuth();
  const [step, setStep] = useState(1);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [mobile, setMobile] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [journeyCap, setJourneyCap] = useState('Warming up the welcome mat…');
  const [focusField, setFocusField] = useState<string | null>(null);

  const isPasswordMismatch = confirmPassword.length > 0 && password !== confirmPassword;

  // Employees verify their mobile with an OTP instead of making a password (they log in with OTP).
  // Always OTP (no passwords). Never falls back to a password form if a server check fails.
  const otpAvailable = true;
  const [otpSent, setOtpSent] = useState(false);
  const [otpCode, setOtpCode] = useState('');
  const [otpBusy, setOtpBusy] = useState(false);
  const [otpWait, setOtpWait] = useState(0);
  const [mobileToken, setMobileToken] = useState('');
  useEffect(() => {
    if (otpWait <= 0) return undefined;
    const t = setTimeout(() => setOtpWait((w) => w - 1), 1000);
    return () => clearTimeout(t);
  }, [otpWait]);
  useEffect(() => {
    // a different number needs a new OTP
    setOtpSent(false);
    setOtpCode('');
    setMobileToken('');
  }, [mobile]);
  const sendSignupOtp = async () => {
    setOtpBusy(true);
    try {
      const res = await axios.post(`${BACKEND_URL}/api/otp/send`, { mobile, purpose: 'signup' });
      setOtpSent(true);
      setOtpWait(Number(res.data?.resend_after || 30));
    } catch (error: any) {
      const detail = error?.response?.data?.detail;
      showAlert('Could not send OTP', typeof detail === 'string' ? detail : 'Please try again.');
    } finally {
      setOtpBusy(false);
    }
  };
  const verifySignupOtp = async () => {
    setOtpBusy(true);
    try {
      const res = await axios.post(`${BACKEND_URL}/api/otp/verify-signup`, { mobile, otp: otpCode, purpose: 'signup' });
      setMobileToken(String(res.data?.mobile_token || ''));
    } catch (error: any) {
      const detail = error?.response?.data?.detail;
      showAlert('OTP not verified', typeof detail === 'string' ? detail : 'Please try again.');
    } finally {
      setOtpBusy(false);
    }
  };

  /* ---- validation per step ---- */
  const step1Valid = name.trim().length >= 2;
  const step2Valid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) && /^\d{10}$/.test(mobile);
  const step3Valid = otpAvailable ? Boolean(mobileToken) : password.length >= 6 && password === confirmPassword;

  /* ---- submit + journey ---- */
  useEffect(() => {
    if (step !== 4) return;
    setSubmitting(true);
    const captions = [
      'Warming up the welcome mat…',
      'Encrypting your secrets 🔐…',
      'Getting your perks ready 🎁…',
      'Almost there…',
    ];
    setJourneyCap(captions[0]);
    const t1 = setTimeout(() => setJourneyCap(captions[1]), uiDelay(800));
    const t2 = setTimeout(() => setJourneyCap(captions[2]), uiDelay(1600));
    const t3 = setTimeout(() => setJourneyCap(captions[3]), uiDelay(2400));
    let cancelled = false;
    (async () => {
      try {
        const response = await axios.post(`${BACKEND_URL}/api/signup`, {
          name: name.trim(),
          email: email.toLowerCase().trim(),
          mobile,
          password: otpAvailable ? '' : password,
          mobile_token: mobileToken || null,
          role: 'employee',
        });
        if (cancelled) return;
        if (response.data?.success) {
          await signIn(response.data.user, response.data.token, response.data.refresh_token ?? null);
          // New account: show the one-time "what is this?" tips on each screen.
          await enableFeatureTips(response.data.user);
          // stay on step 5 until user taps "Let's go"
        } else {
          throw new Error('Signup failed');
        }
      } catch (error: any) {
        if (cancelled) return;
        const detail = error?.response?.data?.detail;
        showAlert('Signup failed', typeof detail === 'string' ? detail : error?.message || 'Please try again');
        setStep(3);
      } finally {
        if (!cancelled) setSubmitting(false);
      }
    })();
    return () => {
      cancelled = true;
      clearTimeout(t1);
      clearTimeout(t2);
      clearTimeout(t3);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step]);

  // When the animation ends, move on as soon as the request has also finished.
  // (The old version polled a stale `submitting` value and could get stuck forever.)
  const [journeyDone, setJourneyDone] = useState(false);
  useEffect(() => {
    if (!journeyDone) return;
    if (step !== 4) {
      setJourneyDone(false);
      return;
    }
    if (!submitting) {
      setJourneyDone(false);
      setStep(5);
    }
  }, [journeyDone, submitting, step]);

  const onJourneyDone = () => {
    if (step === 4) setJourneyDone(true);
  };

  const goNext = () => {
    if (step === 5) {
      // On the phone app, a new account sets its mPIN (and fingerprint) straight away.
      // Then the dashboard asks the app permissions and opens KYC (with "Skip, do it later").
      void markKycPrompt();
      router.replace(Platform.OS === 'web' ? '/dashboard' : '/set-mpin');
      return;
    }
    setStep((s) => Math.min(5, s + 1));
  };

  const goBack = () => {
    if (step === 1) {
      router.back();
      return;
    }
    if (step === 4 || step === 5) return;
    setStep((s) => Math.max(1, s - 1));
  };

  const hideFooter = step === 4;
  const nextDisabled =
    (step === 1 && !step1Valid) ||
    (step === 2 && !step2Valid) ||
    (step === 3 && !step3Valid);
  const nextLabel = step === 3 ? 'Create account' : step === 5 ? "Let's go!" : 'Continue';
  const progressPct = (step / 5) * 100;

  const nameBubble =
    !name ? "Welcome! What should I call you? 👋" :
    name.length < 2 ? 'A little more, please 😅' :
    `Nice to meet you, ${name.split(' ')[0]}! 🎉`;

  return (
    <MobileSafeScreen style={{ backgroundColor: C.bg, flex: 1 }}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
        <View style={styles.head}>
          <TouchableOpacity style={styles.headBtn} onPress={goBack} disabled={step === 4 || step === 5}>
            <Ionicons name="chevron-back" size={18} color={C.inkDim} />
          </TouchableOpacity>
          <View style={styles.headProgress}>
            <LinearGradient colors={[C.mint, C.teal700]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={[styles.headProgressFill, { width: `${progressPct}%` }]} />
          </View>
          {step !== 4 && step !== 5 ? (
            <TouchableOpacity style={styles.headBtn} onPress={() => router.replace('/')}>
              <Ionicons name="close" size={18} color={C.inkDim} />
            </TouchableOpacity>
          ) : (
            <View style={styles.headBtn} />
          )}
        </View>

        <ScrollView style={styles.body} contentContainerStyle={{ paddingBottom: 40 }} keyboardShouldPersistTaps="handled">
          {/* STEP 1 — Name */}
          {step === 1 && (
            <View>
              <View style={styles.mascotRow}>
                <Mascot mouth={name.length >= 2 ? 'big' : 'smile'} />
                <View style={styles.bubble}>
                  <Text style={styles.bubbleText}>{nameBubble}</Text>
                </View>
              </View>
              <Text style={styles.title}>What's your name?</Text>
              <Text style={styles.fieldLabel}>Full name</Text>
              <View style={[styles.fieldBox, focusField === 'name' && styles.fieldBoxFocused]}>
                <Ionicons name="person-outline" size={18} color={C.inkFaint} style={styles.fieldIcon} />
                <TextInput
                  style={styles.input}
                  value={name}
                  onChangeText={setName}
                  onFocus={() => setFocusField('name')}
                  onBlur={() => setFocusField(null)}
                  placeholder="Enter your full name"
                  placeholderTextColor={C.inkFaint}
                  autoCapitalize="words"
                  autoFocus
                />
              </View>
            </View>
          )}

          {/* STEP 2 — Contact */}
          {step === 2 && (
            <View>
              <View style={styles.mascotRow}>
                <Mascot mouth="smile" />
                <View style={styles.bubble}>
                  <Text style={styles.bubbleText}>How do we reach you? 📮</Text>
                </View>
              </View>
              <Text style={styles.title}>Contact details</Text>
              <Text style={styles.fieldLabel}>Email</Text>
              <View style={[styles.fieldBox, focusField === 'email' && styles.fieldBoxFocused]}>
                <Ionicons name="mail-outline" size={18} color={C.inkFaint} style={styles.fieldIcon} />
                <TextInput
                  style={styles.input}
                  value={email}
                  onChangeText={setEmail}
                  onFocus={() => setFocusField('email')}
                  onBlur={() => setFocusField(null)}
                  placeholder="you@example.com"
                  placeholderTextColor={C.inkFaint}
                  keyboardType="email-address"
                  autoCapitalize="none"
                  autoComplete="email"
                />
              </View>
              <Text style={[styles.fieldLabel, { marginTop: 14 }]}>Mobile number</Text>
              <View style={[styles.fieldBox, focusField === 'mobile' && styles.fieldBoxFocused]}>
                <Text style={styles.prefix}>+91</Text>
                <TextInput
                  style={[styles.input, { marginLeft: 4 }]}
                  value={mobile}
                  onChangeText={(v) => setMobile(v.replace(/\D/g, '').slice(0, 10))}
                  onFocus={() => setFocusField('mobile')}
                  onBlur={() => setFocusField(null)}
                  placeholder="98765 43210"
                  placeholderTextColor={C.inkFaint}
                  keyboardType="phone-pad"
                  maxLength={10}
                />
              </View>
              {mobile.length > 0 && mobile.length !== 10 && (
                <Text style={styles.errorHint}>10 digits, no country code</Text>
              )}
            </View>
          )}

          {/* STEP 3 — Password */}
          {step === 3 && otpAvailable && (
            <View>
              <View style={styles.mascotRow}>
                <Mascot mouth="wink" />
                <View style={styles.bubble}>
                  <Text style={styles.bubbleText}>Quick check that this number is yours 📱</Text>
                </View>
              </View>
              <Text style={styles.title}>Verify your mobile</Text>
              <Text style={styles.fieldLabel}>We'll send an OTP to +91 {mobile}. You'll log in with this number and an OTP.</Text>
              {mobileToken ? (
                <View style={[styles.fieldBox, { borderColor: C.mint }]}>
                  <Ionicons name="checkmark-circle" size={20} color={C.mint} style={styles.fieldIcon} />
                  <Text style={styles.input}>Mobile verified</Text>
                </View>
              ) : otpSent ? (
                <>
                  <View style={[styles.fieldBox, focusField === 'otp' && styles.fieldBoxFocused]}>
                    <Ionicons name="keypad-outline" size={18} color={C.inkFaint} style={styles.fieldIcon} />
                    <TextInput
                      style={[styles.input, { letterSpacing: 6 }]}
                      value={otpCode}
                      onChangeText={(v) => setOtpCode(v.replace(/\D/g, '').slice(0, 6))}
                      onFocus={() => setFocusField('otp')}
                      onBlur={() => setFocusField(null)}
                      placeholder="6-digit OTP"
                      placeholderTextColor={C.inkFaint}
                      keyboardType="number-pad"
                      maxLength={6}
                      autoComplete="sms-otp"
                      textContentType="oneTimeCode"
                      autoFocus
                    />
                  </View>
                  <TouchableOpacity onPress={verifySignupOtp} disabled={otpCode.length !== 6 || otpBusy} style={[styles.otpBtn, (otpCode.length !== 6 || otpBusy) && { opacity: 0.5 }]}>
                    {otpBusy ? <ActivityIndicator color="#fff" /> : <Text style={styles.otpBtnText}>Verify OTP</Text>}
                  </TouchableOpacity>
                  <TouchableOpacity onPress={sendSignupOtp} disabled={otpWait > 0 || otpBusy}>
                    <Text style={styles.errorHint}>{otpWait > 0 ? `Resend OTP in ${otpWait}s` : 'Resend OTP'}</Text>
                  </TouchableOpacity>
                </>
              ) : (
                <TouchableOpacity onPress={sendSignupOtp} disabled={otpBusy} style={[styles.otpBtn, otpBusy && { opacity: 0.5 }]}>
                  {otpBusy ? <ActivityIndicator color="#fff" /> : <Text style={styles.otpBtnText}>Send OTP</Text>}
                </TouchableOpacity>
              )}
            </View>
          )}

          {step === 3 && !otpAvailable && (
            <View>
              <View style={styles.mascotRow}>
                <Mascot mouth="wink" />
                <View style={styles.bubble}>
                  <Text style={styles.bubbleText}>Time to keep secrets safe 🔐</Text>
                </View>
              </View>
              <Text style={styles.title}>Create a password</Text>
              <Text style={styles.fieldLabel}>Password</Text>
              <View style={[styles.fieldBox, focusField === 'pw' && styles.fieldBoxFocused]}>
                <Ionicons name="lock-closed-outline" size={18} color={C.inkFaint} style={styles.fieldIcon} />
                <TextInput
                  style={styles.input}
                  value={password}
                  onChangeText={setPassword}
                  onFocus={() => setFocusField('pw')}
                  onBlur={() => setFocusField(null)}
                  placeholder="At least 6 characters"
                  placeholderTextColor={C.inkFaint}
                  secureTextEntry={!showPassword}
                />
                <TouchableOpacity onPress={() => setShowPassword((v) => !v)} style={styles.eyeIcon}>
                  <Ionicons name={showPassword ? 'eye-outline' : 'eye-off-outline'} size={18} color={C.inkFaint} />
                </TouchableOpacity>
              </View>

              <Text style={[styles.fieldLabel, { marginTop: 14 }]}>Confirm password</Text>
              <View style={[styles.fieldBox, focusField === 'cpw' && styles.fieldBoxFocused, isPasswordMismatch && { borderColor: '#B94A40' }]}>
                <Ionicons name="shield-checkmark-outline" size={18} color={C.inkFaint} style={styles.fieldIcon} />
                <TextInput
                  style={styles.input}
                  value={confirmPassword}
                  onChangeText={setConfirmPassword}
                  onFocus={() => setFocusField('cpw')}
                  onBlur={() => setFocusField(null)}
                  placeholder="Repeat your password"
                  placeholderTextColor={C.inkFaint}
                  secureTextEntry={!showConfirmPassword}
                />
                <TouchableOpacity onPress={() => setShowConfirmPassword((v) => !v)} style={styles.eyeIcon}>
                  <Ionicons name={showConfirmPassword ? 'eye-outline' : 'eye-off-outline'} size={18} color={C.inkFaint} />
                </TouchableOpacity>
              </View>
              {isPasswordMismatch && <Text style={styles.errorHint}>Passwords don't match</Text>}
              {password.length > 0 && password.length < 6 && <Text style={styles.errorHint}>At least 6 characters</Text>}
            </View>
          )}

          {/* STEP 4 — Journey */}
          {step === 4 && (
            <View>
              <Text style={[styles.title, { textAlign: 'center' }]}>Setting up your account…</Text>
              <Journey onDone={onJourneyDone} />
              <Text style={styles.stepCaption}>{journeyCap}</Text>
              {submitting && <ActivityIndicator color={C.mint} style={{ marginTop: 16 }} />}
            </View>
          )}

          {/* STEP 5 — Welcome */}
          {step === 5 && (
            <View style={{ position: 'relative', paddingTop: 8 }}>
              <View style={{ position: 'absolute', top: 0, left: 0, right: 0, height: 420 }}>
                <Confetti />
              </View>
              <View style={styles.successBadge}>
                <LinearGradient colors={[C.mint, C.teal700]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
                <Ionicons name="checkmark" size={34} color="#fff" />
              </View>
              <Text style={[styles.title, { textAlign: 'center' }]}>Welcome aboard!</Text>
              <View style={styles.waveWrap}>
                <Wave size={56} />
              </View>
              <View style={[styles.mascotRow, { justifyContent: 'center', marginTop: 10 }]}>
                <Mascot mouth="big" />
                <View style={styles.bubble}>
                  <Text style={styles.bubbleText}>Hey {name.split(' ')[0] || 'friend'}! 🎉 So glad you're here</Text>
                </View>
              </View>
              <View style={styles.appnoBox}>
                <Text style={styles.appnoLabel}>Your account is ready</Text>
                <Text style={styles.appnoValue} numberOfLines={1}>{email.toLowerCase().trim()}</Text>
              </View>
              <Text style={styles.successSub}>Perks: early salary, wallet, tax tools, and more — all inside 🚀</Text>
            </View>
          )}
        </ScrollView>

        {!hideFooter && (
          <View style={styles.footer}>
            <TouchableOpacity
              onPress={goNext}
              disabled={nextDisabled}
              activeOpacity={0.9}
              style={[styles.nextWrap, nextDisabled && { opacity: 0.45 }]}
            >
              <LinearGradient colors={[C.mint, C.teal700]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.nextBtn}>
                <Text style={styles.nextText}>{nextLabel}</Text>
              </LinearGradient>
            </TouchableOpacity>
            {step === 1 && (
              <View style={styles.altRow}>
                <Text style={styles.altText}>Already have an account? </Text>
                <TouchableOpacity onPress={() => router.replace('/')}>
                  <Text style={styles.altLink}>Log in</Text>
                </TouchableOpacity>
              </View>
            )}
          </View>
        )}
      </KeyboardAvoidingView>
    </MobileSafeScreen>
  );
}

const styles = StyleSheet.create({
  otpBtn: { marginTop: 14, height: 48, borderRadius: 14, backgroundColor: '#12554F', alignItems: 'center', justifyContent: 'center' },
  otpBtnText: { color: '#fff', fontSize: 15, fontWeight: '800' },
  head: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingTop: 12, paddingBottom: 8 },
  headBtn: { width: 32, height: 32, borderRadius: 10, backgroundColor: C.card, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: C.line },
  headProgress: { flex: 1, height: 6, borderRadius: 100, backgroundColor: C.line, overflow: 'hidden' },
  headProgressFill: { height: '100%', borderRadius: 100 },

  body: { flex: 1, paddingHorizontal: 22 },

  mascotRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 4 },
  bubble: { backgroundColor: C.card, borderWidth: 1, borderColor: C.line, borderRadius: 14, borderTopLeftRadius: 4, paddingHorizontal: 13, paddingVertical: 9, flexShrink: 1 },
  bubbleText: { fontSize: 12.5, color: C.ink, fontWeight: '500' },

  title: { fontSize: 20, fontWeight: '700', color: C.teal900, marginTop: 14, marginBottom: 18, lineHeight: 26 },

  fieldLabel: { fontSize: 12, color: C.inkDim, fontWeight: '600', marginBottom: 6, marginLeft: 2 },
  fieldBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: C.card,
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: C.line,
    paddingHorizontal: 14,
  },
  fieldBoxFocused: { borderColor: C.mint },
  fieldIcon: { marginRight: 8 },
  input: { flex: 1, paddingVertical: 14, fontSize: 15, color: C.ink },
  eyeIcon: { padding: 6 },
  prefix: { fontSize: 14, color: C.inkDim, fontWeight: '600', paddingRight: 9, borderRightWidth: 1, borderRightColor: C.line },
  errorHint: { color: '#B94A40', fontSize: 11.5, marginTop: 6, marginLeft: 2 },

  /* journey */
  journey: { position: 'relative', height: 120, marginTop: 40 },
  journeyTrack: { position: 'absolute', top: '50%', left: 0, right: 0, height: 3, backgroundColor: C.line, borderRadius: 100, marginTop: -1.5 },
  journeyStop: { position: 'absolute', top: '50%', marginTop: -30, marginLeft: -17, alignItems: 'center', gap: 6 },
  journeyStopBadge: { width: 34, height: 34, borderRadius: 17, backgroundColor: C.card, borderWidth: 1.5, borderColor: C.line, alignItems: 'center', justifyContent: 'center' },
  journeyStopLabel: { fontSize: 10, color: C.inkFaint, fontWeight: '600' },
  journeyRunner: { position: 'absolute', top: '50%', marginTop: -13, fontSize: 26 },
  stepCaption: { textAlign: 'center', fontSize: 13, color: C.inkDim, marginTop: 26, fontWeight: '500', minHeight: 20 },

  /* success */
  successBadge: { width: 64, height: 64, borderRadius: 32, alignSelf: 'center', marginTop: 20, alignItems: 'center', justifyContent: 'center', overflow: 'hidden', shadowColor: C.teal700, shadowOpacity: 0.3, shadowRadius: 12, shadowOffset: { width: 0, height: 8 }, elevation: 6 },
  waveWrap: { alignItems: 'center', marginTop: 4 },
  appnoBox: { backgroundColor: C.card, borderWidth: 1.5, borderColor: C.mint, borderStyle: 'dashed', borderRadius: 14, padding: 14, marginTop: 20, alignItems: 'center' },
  appnoLabel: { fontSize: 11, color: C.inkFaint, fontWeight: '600' },
  appnoValue: { fontSize: 16, fontWeight: '700', color: C.teal900, marginTop: 4, letterSpacing: 0.3 },
  successSub: { textAlign: 'center', fontSize: 12.5, color: C.inkFaint, marginTop: 14, paddingHorizontal: 20, lineHeight: 18 },

  /* footer */
  footer: { paddingHorizontal: 22, paddingVertical: 16, backgroundColor: C.bg },
  nextWrap: { borderRadius: 14, overflow: 'hidden', shadowColor: C.teal700, shadowOpacity: 0.2, shadowRadius: 14, shadowOffset: { width: 0, height: 10 }, elevation: 4 },
  nextBtn: { paddingVertical: 15, alignItems: 'center', justifyContent: 'center', borderRadius: 14 },
  nextText: { color: '#fff', fontSize: 15, fontWeight: '700' },

  altRow: { flexDirection: 'row', justifyContent: 'center', marginTop: 14 },
  altText: { fontSize: 13, color: C.inkFaint },
  altLink: { fontSize: 13, color: C.teal700, fontWeight: '700' },
});