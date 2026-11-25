import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Animated,
  Easing,
  PanResponder,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import Svg, { Circle, G, Path } from 'react-native-svg';
import MobileSafeScreen from '../components/MobileSafeScreen';
import BankDetailsCard from '../components/BankDetailsCard';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import AsyncStorage from '@react-native-async-storage/async-storage';
import axios from 'axios';

import { BACKEND_URL } from '../constants';
import { configureAuthHeader } from '../lib/auth';
import { uiDelay } from '../lib/uiTiming';
import { confirmSensitive } from '../components/SecurityGate';
import { appConfirm } from '../lib/appDialog';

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

const REASONS = [
  { key: 'Rent', emoji: '🏠', line: 'Rent? Adulting is hard 🙃' },
  { key: 'Shopping', emoji: '🛍️', line: 'Treat yourself, champ 🛍️' },
  { key: 'Medical', emoji: '💊', line: 'Health first, always 💚' },
  { key: 'Travel', emoji: '✈️', line: 'Bon voyage! ✈️' },
  { key: 'Bills', emoji: '🧾', line: 'The bills never stop, huh 🧾' },
  { key: 'Just because', emoji: '😎', line: 'No explanation needed 😎' },
];

const showAlert = (title: string, msg: string) => {
  if (Platform.OS === 'web') window.alert(`${title}\n${msg}`);
  else Alert.alert(title, msg);
};

const fmt = (n: number) => 'Rs. ' + Math.round(n || 0).toLocaleString('en-IN');

/* ---------- Mascot ---------- */
function Mascot({ size = 46, mouth = 'smile' }: { size?: number; mouth?: 'smile' | 'flat' | 'big' | 'wink' }) {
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
          <Path
            d="M16 22a14 14 0 0 1 14-14c5 0 8 2 10 5-4-1-9-1-13 1-4 2-7 5-8 9-1 2-2 2-3-1z"
            fill={C.hair}
          />
          <Circle cx="25" cy="23" r="1.6" fill="#20302c" />
          <Circle cx="35" cy="23" r="1.6" fill="#20302c" />
          {mouth === 'smile' && (
            <Path d="M24 29q6 5 12 0" stroke="#20302c" strokeWidth={1.6} fill="none" strokeLinecap="round" />
          )}
          {mouth === 'flat' && (
            <Path d="M25 30q5 -2 10 0" stroke="#20302c" strokeWidth={1.6} fill="none" strokeLinecap="round" />
          )}
          {mouth === 'big' && (
            <Path d="M23 28q7 6 14 0" stroke="#20302c" strokeWidth={1.8} fill="none" strokeLinecap="round" />
          )}
          {mouth === 'wink' && (
            <Path d="M23 22l4 1M37 22l-4 1" stroke="#20302c" strokeWidth={1.6} strokeLinecap="round" />
          )}
        </G>
      </Svg>
    </Animated.View>
  );
}

/* ---------- Slider ---------- */
function PanSlider({
  min,
  max,
  step,
  value,
  onChange,
}: {
  min: number;
  max: number;
  step: number;
  value: number;
  onChange: (v: number) => void;
}) {
  const [width, setWidth] = useState(0);
  const pct = width > 0 ? (value - min) / Math.max(1, max - min) : 0;

  const handleTouch = (locationX: number) => {
    if (width <= 0) return;
    const ratio = Math.max(0, Math.min(1, locationX / width));
    const raw = min + ratio * (max - min);
    const snapped = Math.round(raw / step) * step;
    onChange(Math.max(min, Math.min(max, snapped)));
  };

  return (
    <View
      style={styles.sliderTrack}
      onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
      onStartShouldSetResponder={() => true}
      onMoveShouldSetResponder={() => true}
      onResponderGrant={(e) => handleTouch(e.nativeEvent.locationX)}
      onResponderMove={(e) => handleTouch(e.nativeEvent.locationX)}
    >
      <LinearGradient
        colors={[C.mint, C.teal700]}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 0 }}
        style={[styles.sliderFill, { width: `${pct * 100}%` }]}
      />
      <View style={[styles.sliderThumb, { left: `${pct * 100}%` }]}>
        <LinearGradient colors={[C.mint, C.teal700]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.sliderThumbInner} />
      </View>
    </View>
  );
}

/* ---------- Swipe to confirm ---------- */
function SwipeConfirm({ onComplete }: { onComplete: () => void | Promise<boolean | void> }) {
  const [trackWidth, setTrackWidth] = useState(0);
  const translateX = useRef(new Animated.Value(0)).current;
  const fillAnim = useRef(new Animated.Value(52)).current;
  const [done, setDone] = useState(false);
  const maxX = Math.max(0, trackWidth - 56 - 8);

  const responder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => !done,
      onMoveShouldSetPanResponder: () => !done,
      onPanResponderMove: (_, g) => {
        const x = Math.max(0, Math.min(maxX, g.dx));
        translateX.setValue(x);
        fillAnim.setValue(x + 52);
      },
      onPanResponderRelease: (_, g) => {
        const x = Math.max(0, Math.min(maxX, g.dx));
        if (x >= maxX * 0.82) {
          Animated.timing(translateX, { toValue: maxX, duration: 150, useNativeDriver: false }).start(() => {
            setDone(true);
            Promise.resolve(onComplete()).then((ok) => {
              if (ok !== false) return;
              // Cancelled at the mPIN / fingerprint step: slide back so they can try again.
              setDone(false);
              Animated.timing(translateX, { toValue: 0, duration: 250, useNativeDriver: false }).start();
              Animated.timing(fillAnim, { toValue: 52, duration: 250, useNativeDriver: false }).start();
            });
          });
          Animated.timing(fillAnim, { toValue: maxX + 52, duration: 150, useNativeDriver: false }).start();
        } else {
          Animated.timing(translateX, { toValue: 0, duration: 250, useNativeDriver: false }).start();
          Animated.timing(fillAnim, { toValue: 52, duration: 250, useNativeDriver: false }).start();
        }
      },
    })
  ).current;

  return (
    <View style={styles.swipeTrack} onLayout={(e) => setTrackWidth(e.nativeEvent.layout.width)}>
      <Animated.View style={[styles.swipeFillWrap, { width: fillAnim }]}>
        <LinearGradient
          colors={[C.mintLight, C.mint]}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 0 }}
          style={StyleSheet.absoluteFill}
        />
      </Animated.View>
      <Text style={styles.swipeLabel}>Swipe to confirm</Text>
      <Animated.View style={[styles.swipeThumb, { transform: [{ translateX }] }]} {...responder.panHandlers}>
        <LinearGradient colors={[C.mint, C.teal700]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.swipeThumbInner}>
          <Ionicons name="arrow-forward" size={18} color="#fff" />
        </LinearGradient>
      </Animated.View>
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
          <Animated.View
            key={i}
            style={{
              position: 'absolute',
              top: 0,
              left: `${p.left}%`,
              width: 7,
              height: 12,
              backgroundColor: p.color,
              opacity,
              transform: [{ translateY }, { rotate }],
            }}
          />
        );
      })}
    </View>
  );
}

/* ---------- Journey (runner traversing stops) ---------- */
function Journey({ onDone }: { onDone: () => void }) {
  const anim = useRef(new Animated.Value(0)).current;
  const bob = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const running: Animated.CompositeAnimation[] = [];
    Animated.timing(anim, { toValue: 1, duration: 2800, easing: Easing.linear, useNativeDriver: false }).start(() => onDone());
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
    { left: '2%', emoji: '🧑‍💼', label: 'You' },
    { left: '36%', emoji: '🔍', label: 'Verify' },
    { left: '68%', emoji: '🏦', label: 'Bank' },
    { left: '96%', emoji: '🎉', label: 'Done' },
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
      <Animated.Text style={[styles.journeyRunner, { left, transform: [{ translateX: -13 }, { translateY: bobY }] } as any]}>
        🏃
      </Animated.Text>
    </View>
  );
}

export default function EarlySalaryRequest() {
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [employeeId, setEmployeeId] = useState('');
  const [maxAdvance, setMaxAdvance] = useState<number>(28500);
  const [eligible, setEligible] = useState<boolean>(true);
  const [eligibilityMsg, setEligibilityMsg] = useState<string>('');
  // Step 1 for every employee: pass "Check eligibility" (credit score + salary).
  const [creditCheckNeeded, setCreditCheckNeeded] = useState(false);
  const askForEligibility = (reason?: string) => {
    const message = reason || 'Please check your eligibility first. It takes a minute.';
    if (Platform.OS === 'web') {
      appConfirm('Check your eligibility', message, 'Check now', 'Later').then((ok) => { if (ok) router.push('/eligibility' as any); });
      return;
    }
    Alert.alert('Check your eligibility', message, [
      { text: 'Later', style: 'cancel' },
      { text: 'Check now', onPress: () => router.push('/eligibility' as any) },
    ]);
  };
  // Repayment: next salary, 2, 3, 4 or 6 months (only the options the admin has switched on).
  const [repayOptions, setRepayOptions] = useState<number[]>([1]);
  const [repayMonths, setRepayMonths] = useState(1);
  const [preview, setPreview] = useState<any>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  // KYC must be complete before applying: show a pop-up that takes the user to Menu -> KYC.
  const kycMissingRef = useRef<string[] | null>(null);
  const bankModeRef = useRef(false);
  // Bank details are asked right here, after the employee taps apply (not on the dashboard).
  const [showBank, setShowBank] = useState(false);
  const askForBank = () => setShowBank(true);
  const askForKyc = () => {
    const missing = kycMissingRef.current || [];
    const message = `Please verify your PAN, Aadhaar and selfie before applying.${missing.length ? `\n\nStill needed: ${missing.slice(0, 5).join(', ')}${missing.length > 5 ? '…' : ''}` : ''}`;
    if (Platform.OS === 'web') {
      appConfirm('Complete your KYC', message, 'Complete KYC', 'Later').then((ok) => { if (ok) router.push('/kyc'); });
      return;
    }
    Alert.alert('Complete your KYC', message, [
      { text: 'Later', style: 'cancel' },
      { text: 'Complete KYC', onPress: () => router.push('/kyc') },
    ]);
  };

  const [step, setStep] = useState(1);
  const [amount, setAmount] = useState(10000);
  const [reason, setReason] = useState<string | null>(null);
  const [reasonLine, setReasonLine] = useState("Pick one, I won't judge 😊");
  const [journeyCaption, setJourneyCaption] = useState('Waking up the vault…');
  const [appNo, setAppNo] = useState('APAY-000000');

  useEffect(() => {
    (async () => {
      try {
        await configureAuthHeader();
        const userData = await AsyncStorage.getItem('user');
        if (!userData) {
          setLoading(false);
          return;
        }
        const parsed = JSON.parse(userData);
        setEmployeeId(parsed.employee_id);
        try {
          const res = await axios.get(`${BACKEND_URL}/api/early-salary/eligibility/${parsed.employee_id}`);
          const data = res.data;
          setEligible(!!data.eligible);
          setEligibilityMsg(data.reason || '');
          const allowed = (Array.isArray(data.allowed_repayment_months) ? data.allowed_repayment_months : [1])
            .map((m: any) => Number(m)).filter((m: number) => [1, 2, 3, 4, 6].includes(m));
          if (allowed.length) {
            setRepayOptions(allowed);
            setRepayMonths(allowed[0]);
          }
          // Order: KYC (PAN, Aadhaar, selfie) -> eligibility -> bank account -> apply
          if (data.kyc_required || data.kyc_complete === false) {
            setCreditCheckNeeded(true);
            kycMissingRef.current = (data.kyc_missing as string[]) || [];
            askForKyc();
          } else if (data.credit_check_required) {
            setCreditCheckNeeded(true);
            askForEligibility(data.reason);
          } else if (data.eligible && data.bank_complete === false) {
            // asked after they apply (swipe), see onSwipeComplete
            kycMissingRef.current = (data.bank_missing as string[]) || [];
            bankModeRef.current = true;
          }
          const max = Number(data.max_advance_amount || 0);
          if (max > 0) {
            const clamped = Math.max(1000, Math.floor(max / 500) * 500);
            setMaxAdvance(clamped);
            if (amount > clamped) setAmount(Math.min(10000, clamped));
          }
        } catch {}
      } finally {
        setLoading(false);
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const min = 1000;
  const step500 = 500;
  const chips = useMemo(() => {
    const options = [5000, 10000, 15000, maxAdvance];
    return options.filter((v, i, a) => v <= maxAdvance && a.indexOf(v) === i);
  }, [maxAdvance]);

  const amountBubble = useMemo(() => {
    if (amount >= maxAdvance * 0.8) return 'Going big, respect 🚀';
    if (amount <= 3000) return 'A quick top-up, nice 👍';
    return "Don't be shy — ask for what you need 😌";
  }, [amount, maxAdvance]);

  const estimatedFee = useMemo(() => {
    const raw = 499 + ((amount - 1000) / Math.max(1, maxAdvance - 1000)) * (999 - 499);
    return Math.round(raw / 10) * 10;
  }, [amount, maxAdvance]);
  // Real fee, interest and instalments come from the server for the chosen repayment option.
  const fee = preview ? Number(preview.platform_fee || 0) + Number(preview.processing_fee || 0) : estimatedFee;
  const receive = preview ? Number(preview.disbursed_amount ?? amount - fee) : amount - fee;

  useEffect(() => {
    if (step !== 3 || !employeeId) return;
    let alive = true;
    setPreviewLoading(true);
    axios
      .post(`${BACKEND_URL}/api/early-salary/repayment-preview`, { employee_id: employeeId, advance_amount: amount, repayment_months: repayMonths })
      .then((res) => { if (alive) setPreview(res.data); })
      .catch(() => { if (alive) setPreview(null); })
      .finally(() => { if (alive) setPreviewLoading(false); });
    return () => { alive = false; };
  }, [step, amount, repayMonths, employeeId]);

  const nextPayDateLabel = useMemo(() => {
    const d = new Date();
    d.setMonth(d.getMonth() + 1);
    d.setDate(1);
    return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' });
  }, []);

  const submitToBackend = async () => {
    if (!employeeId) return false;
    setSubmitting(true);
    try {
      const res = await axios.post(`${BACKEND_URL}/api/early-salary/request`, {
        employee_id: employeeId,
        advance_amount: amount,
        repayment_months: repayMonths,
      });
      const reqData = res.data.request || res.data;
      const id = String(reqData?.id || reqData?.request_id || Date.now());
      const last6 = id.replace(/\D/g, '').slice(-6) || Math.floor(100000 + Math.random() * 900000).toString();
      setAppNo(`APAY-${last6}`);
      return true;
    } catch (error: any) {
      const detail = error?.response?.data?.detail;
      showAlert('Error', typeof detail === 'string' ? detail : error?.message || 'Failed to submit request');
      return false;
    } finally {
      setSubmitting(false);
    }
  };

  const onSwipeComplete = async () => {
    if (kycMissingRef.current) {
      if (bankModeRef.current) askForBank();
      else askForKyc();
      return false;
    }
    if (!(await confirmSensitive(`Request early salary of Rs. ${Number(amount || 0).toLocaleString('en-IN')}`))) return false;
    setStep(5);
    return true;
  };

  useEffect(() => {
    if (step !== 5) return;
    const captions = ['Waking up the vault…', 'Counting your coins…', 'Bribing the bank server…', 'Almost there…'];
    setJourneyCaption(captions[0]);
    const t1 = setTimeout(() => setJourneyCaption(captions[1]), uiDelay(750));
    const t2 = setTimeout(() => setJourneyCaption(captions[2]), uiDelay(1550));
    const t3 = setTimeout(() => setJourneyCaption(captions[3]), uiDelay(2250));
    let cancelled = false;
    (async () => {
      const ok = await submitToBackend();
      if (cancelled) return;
      if (!ok) {
        setStep(3);
        return;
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

  const onJourneyDone = () => {
    if (step === 5) setStep(6);
  };

  const goBack = () => {
    if (step === 1) {
      router.back();
      return;
    }
    if (step === 5) return;
    setStep((s) => Math.max(1, s - 1));
  };

  const goNext = () => {
    if (step === 6) {
      router.replace('/dashboard');
      return;
    }
    setStep((s) => Math.min(6, s + 1));
  };

  const pickReason = (r: (typeof REASONS)[number]) => {
    setReason(r.key);
    setReasonLine(r.line);
  };

  if (loading) {
    return (
      <MobileSafeScreen style={{ backgroundColor: C.bg, flex: 1 }}>
        <View style={styles.loader}><ActivityIndicator size="large" color={C.mint} /></View>
      </MobileSafeScreen>
    );
  }

  if (showBank) {
    return (
      <MobileSafeScreen style={{ backgroundColor: C.bg, flex: 1 }}>
        <View style={styles.head}>
          <TouchableOpacity style={styles.headBtn} onPress={() => setShowBank(false)}>
            <Ionicons name="chevron-back" size={18} color={C.inkDim} />
          </TouchableOpacity>
          <Text style={styles.headTitle}>Bank details</Text>
          <View style={styles.headBtn} />
        </View>
        <BankDetailsCard
          employeeId={employeeId}
          onDone={async () => {
            setShowBank(false);
            kycMissingRef.current = null;
            bankModeRef.current = false;
            if (await confirmSensitive(`Request early salary of Rs. ${Number(amount || 0).toLocaleString('en-IN')}`)) setStep(5);
          }}
        />
      </MobileSafeScreen>
    );
  }

  if (!eligible) {
    return (
      <MobileSafeScreen style={{ backgroundColor: C.bg, flex: 1 }}>
        <View style={styles.head}>
          <TouchableOpacity style={styles.headBtn} onPress={() => router.back()}>
            <Ionicons name="chevron-back" size={18} color={C.inkDim} />
          </TouchableOpacity>
          <Text style={styles.headTitle}>Apply for Advance</Text>
          <View style={styles.headBtn} />
        </View>
        <View style={{ padding: 22, alignItems: 'center', marginTop: 40 }}>
          <Text style={{ fontSize: 44 }}>😅</Text>
          <Text style={[styles.title, { textAlign: 'center' }]}>Not eligible right now</Text>
          <Text style={{ color: C.inkFaint, textAlign: 'center' }}>{eligibilityMsg || 'Please try again later.'}</Text>
          {creditCheckNeeded ? (
            <TouchableOpacity onPress={() => router.push((kycMissingRef.current ? '/kyc' : '/eligibility') as any)} activeOpacity={0.9} style={[styles.nextWrap, { marginTop: 24, alignSelf: 'stretch' }]}>
              <LinearGradient colors={[C.mint, C.teal700]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.nextBtn}>
                <Text style={styles.nextText}>Continue verification</Text>
              </LinearGradient>
            </TouchableOpacity>
          ) : null}
        </View>
      </MobileSafeScreen>
    );
  }

  const hideFooter = step === 4 || step === 5;
  const nextDisabled = (step === 2 && !reason) || submitting;
  const nextLabel = step === 6 ? 'Done' : 'Continue';
  const progressPct = (step / 6) * 100;

  return (
    <MobileSafeScreen style={{ backgroundColor: C.bg, flex: 1 }}>
      <View style={styles.head}>
        <TouchableOpacity style={styles.headBtn} onPress={goBack} disabled={step === 5}>
          <Ionicons name="chevron-back" size={18} color={C.inkDim} />
        </TouchableOpacity>
        <View style={styles.headProgress}>
          <LinearGradient
            colors={[C.mint, C.teal700]}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 0 }}
            style={[styles.headProgressFill, { width: `${progressPct}%` }]}
          />
        </View>
        {step !== 5 ? (
          <TouchableOpacity style={styles.headBtn} onPress={() => router.back()}>
            <Ionicons name="close" size={18} color={C.inkDim} />
          </TouchableOpacity>
        ) : (
          <View style={styles.headBtn} />
        )}
      </View>

      <ScrollView style={styles.body} contentContainerStyle={{ paddingBottom: 40 }} keyboardShouldPersistTaps="handled">
        {/* STEP 1 — Amount */}
        {step === 1 && (
          <View>
            <View style={styles.mascotRow}>
              <Mascot />
              <View style={styles.bubble}>
                <Text style={styles.bubbleText}>{amountBubble}</Text>
              </View>
            </View>
            <Text style={styles.title}>How much do you need?</Text>
            <View style={styles.amountRow}>
              <Text style={styles.amountRupee}>Rs.</Text>
              <Text style={styles.amountBig}>{Math.round(amount).toLocaleString('en-IN')}</Text>
            </View>
            <PanSlider min={min} max={maxAdvance} step={step500} value={amount} onChange={setAmount} />
            <View style={styles.sliderCaption}>
              <Text style={styles.sliderCapText}>Rs. 1,000</Text>
              <Text style={styles.sliderCapText}>Max {fmt(maxAdvance)} available</Text>
            </View>
            <View style={styles.chipRow}>
              {chips.map((v) => (
                <TouchableOpacity
                  key={v}
                  onPress={() => setAmount(v)}
                  style={[styles.chip, amount === v && styles.chipActive]}
                >
                  <Text style={[styles.chipText, amount === v && styles.chipTextActive]}>
                    {v === maxAdvance ? 'Max' : `Rs. ${v.toLocaleString('en-IN')}`}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
          </View>
        )}

        {/* STEP 2 — Reason */}
        {step === 2 && (
          <View>
            <View style={styles.mascotRow}>
              <Mascot />
              <View style={styles.bubble}>
                <Text style={styles.bubbleText}>{reasonLine}</Text>
              </View>
            </View>
            <Text style={styles.title}>What's it for?</Text>
            <View style={styles.reasonGrid}>
              {REASONS.map((r) => (
                <TouchableOpacity
                  key={r.key}
                  onPress={() => pickReason(r)}
                  style={[styles.reasonCard, reason === r.key && styles.reasonCardActive]}
                >
                  <Text style={{ fontSize: 22 }}>{r.emoji}</Text>
                  <Text style={styles.reasonLabel}>{r.key}</Text>
                </TouchableOpacity>
              ))}
            </View>
          </View>
        )}

        {/* STEP 3 — Review */}
        {step === 3 && (
          <View>
            <View style={styles.mascotRow}>
              <Mascot mouth="flat" />
              <View style={styles.bubble}>
                <Text style={styles.bubbleText}>Boring numbers, but gotta show 'em 🧐</Text>
              </View>
            </View>
            <Text style={styles.title}>Here's the deal</Text>
            <Text style={styles.repayLabel}>How do you want to repay?</Text>
            <View style={styles.chipRow}>
              {repayOptions.map((m) => (
                <TouchableOpacity key={m} onPress={() => setRepayMonths(m)} style={[styles.chip, repayMonths === m && styles.chipActive]}>
                  <Text style={[styles.chipText, repayMonths === m && styles.chipTextActive]}>{m === 1 ? 'Next salary' : `${m} months`}</Text>
                </TouchableOpacity>
              ))}
            </View>
            <View style={[styles.reviewCard, previewLoading && { opacity: 0.6 }]}>
              <View style={styles.reviewRow}>
                <Text style={styles.reviewKey}>You asked for</Text>
                <Text style={styles.reviewValue}>{fmt(amount)}</Text>
              </View>
              <View style={styles.reviewRow}>
                <Text style={styles.reviewKey}>{repayMonths === 1 ? 'Platform fee' : 'Processing fee'}</Text>
                <Text style={styles.reviewValue}>{fmt(fee)}</Text>
              </View>
              {repayMonths > 1 && preview ? (
                <>
                  <View style={styles.reviewRow}>
                    <Text style={styles.reviewKey}>Interest ({Number(preview.annual_roi_percentage || 0)}% a year)</Text>
                    <Text style={styles.reviewValue}>{fmt(Number(preview.interest_amount || 0))}</Text>
                  </View>
                  <View style={styles.reviewRow}>
                    <Text style={styles.reviewKey}>Monthly instalment</Text>
                    <Text style={styles.reviewValue}>{fmt(Number(preview.installment_amount || 0))} × {repayMonths}</Text>
                  </View>
                  <View style={styles.reviewRow}>
                    <Text style={styles.reviewKey}>Total to repay</Text>
                    <Text style={styles.reviewValue}>{fmt(Number(preview.total_repayment_amount || 0))}</Text>
                  </View>
                </>
              ) : null}
              <View style={styles.reviewRow}>
                <Text style={styles.reviewKey}>You'll receive</Text>
                <Text style={styles.reviewValueHi}>{fmt(receive)}</Text>
              </View>
              <View style={styles.reviewRow}>
                <Text style={styles.reviewKey}>Reason</Text>
                <Text style={styles.reviewValue}>{reason || 'Not specified'}</Text>
              </View>
              <View style={[styles.reviewRow, styles.reviewRowLast]}>
                <Text style={styles.reviewKey}>{repayMonths === 1 ? 'Auto-repay on' : 'Repayments'}</Text>
                <Text style={styles.reviewValue}>
                  {repayMonths === 1
                    ? `${preview?.repayment_end_date ? new Date(preview.repayment_end_date).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' }) : nextPayDateLabel}, next payday`
                    : `${repayMonths} paydays${preview?.repayment_end_date ? `, last on ${new Date(preview.repayment_end_date).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' })}` : ''}`}
                </Text>
              </View>
            </View>
          </View>
        )}

        {/* STEP 4 — Swipe */}
        {step === 4 && (
          <View style={{ flex: 1 }}>
            <View style={styles.mascotRow}>
              <Mascot mouth="wink" />
              <View style={styles.bubble}>
                <Text style={styles.bubbleText}>Say the magic word… kidding, just swipe 😉</Text>
              </View>
            </View>
            <Text style={styles.title}>Ready to send it flying?</Text>
            <Text style={styles.confirmSummary}>
              <Text style={styles.confirmStrong}>{fmt(amount)}</Text>
              {'   reaching you in ~5 minutes'}
            </Text>
            <View style={{ marginTop: 20 }}>
              <SwipeConfirm onComplete={onSwipeComplete} />
            </View>
          </View>
        )}

        {/* STEP 5 — Journey */}
        {step === 5 && (
          <View>
            <Text style={[styles.title, { textAlign: 'center' }]}>Sending your request on a little adventure…</Text>
            <Journey onDone={onJourneyDone} />
            <Text style={styles.journeyCaption}>{journeyCaption}</Text>
            {submitting && <ActivityIndicator color={C.mint} style={{ marginTop: 16 }} />}
          </View>
        )}

        {/* STEP 6 — Success */}
        {step === 6 && (
          <View style={{ position: 'relative', paddingTop: 8 }}>
            <View style={{ position: 'absolute', top: 0, left: 0, right: 0, height: 420 }}>
              <Confetti />
            </View>
            <View style={styles.successBadge}>
              <LinearGradient colors={[C.mint, C.teal700]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
              <Ionicons name="checkmark" size={34} color="#fff" />
            </View>
            <Text style={[styles.title, { textAlign: 'center' }]}>Application submitted!</Text>
            <View style={styles.mascotRow}>
              <Mascot mouth="big" />
              <View style={styles.bubble}>
                <Text style={styles.bubbleText}>Cha-ching! 🎉 You did it</Text>
              </View>
            </View>
            <View style={styles.appnoBox}>
              <Text style={styles.appnoLabel}>Application number</Text>
              <Text style={styles.appnoValue}>{appNo}</Text>
            </View>
            <Text style={styles.successSub}>Money arrives within 5 minutes to your linked account</Text>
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
              {submitting ? <ActivityIndicator color="#fff" /> : <Text style={styles.nextText}>{nextLabel}</Text>}
            </LinearGradient>
          </TouchableOpacity>
        </View>
      )}
    </MobileSafeScreen>
  );
}

const styles = StyleSheet.create({
  repayLabel: { fontSize: 13, fontWeight: '700', color: C.inkDim, marginBottom: 8 },
  loader: { flex: 1, alignItems: 'center', justifyContent: 'center' },

  head: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 8,
  },
  headBtn: {
    width: 32,
    height: 32,
    borderRadius: 10,
    backgroundColor: C.card,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: C.line,
  },
  headTitle: { flex: 1, textAlign: 'center', fontSize: 15, fontWeight: '700', color: C.teal900 },
  headProgress: { flex: 1, height: 6, borderRadius: 100, backgroundColor: C.line, overflow: 'hidden' },
  headProgressFill: { height: '100%', borderRadius: 100 },

  body: { flex: 1, paddingHorizontal: 22 },

  mascotRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 4 },
  bubble: {
    backgroundColor: C.card,
    borderWidth: 1,
    borderColor: C.line,
    borderRadius: 14,
    borderTopLeftRadius: 4,
    paddingHorizontal: 13,
    paddingVertical: 9,
    flexShrink: 1,
  },
  bubbleText: { fontSize: 12.5, color: C.ink, fontWeight: '500' },

  title: {
    fontSize: 19,
    fontWeight: '700',
    color: C.teal900,
    marginTop: 14,
    marginBottom: 18,
    lineHeight: 25,
  },

  /* amount */
  amountRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'baseline',
    marginTop: 4,
    marginBottom: 22,
  },
  amountRupee: { fontSize: 24, color: C.inkFaint, fontWeight: '700', marginRight: 4 },
  amountBig: { fontSize: 42, fontWeight: '700', color: C.teal900, letterSpacing: -1 },

  /* slider */
  sliderTrack: {
    height: 8,
    borderRadius: 100,
    backgroundColor: C.line,
    marginTop: 6,
    position: 'relative',
    justifyContent: 'center',
  },
  sliderFill: { height: 8, borderRadius: 100 },
  sliderThumb: {
    position: 'absolute',
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: '#fff',
    marginLeft: -12,
    top: -8,
    padding: 3,
    shadowColor: C.teal700,
    shadowOpacity: 0.35,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 2 },
    elevation: 4,
  },
  sliderThumbInner: { flex: 1, borderRadius: 9 },
  sliderCaption: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 12 },
  sliderCapText: { fontSize: 11, color: C.inkFaint },

  /* chips */
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 22 },
  chip: {
    flexGrow: 1,
    minWidth: 76,
    paddingVertical: 11,
    paddingHorizontal: 8,
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: C.line,
    backgroundColor: C.card,
    alignItems: 'center',
  },
  chipActive: { borderColor: C.mint, backgroundColor: C.mintLight },
  chipText: { fontSize: 12.5, fontWeight: '600', color: C.ink },
  chipTextActive: { color: C.teal900 },

  /* reason grid */
  reasonGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  reasonCard: {
    width: '31.5%',
    paddingVertical: 16,
    paddingHorizontal: 4,
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: C.line,
    backgroundColor: C.card,
    alignItems: 'center',
    gap: 6,
  },
  reasonCardActive: { borderColor: C.mint, backgroundColor: C.mintLight },
  reasonLabel: { fontSize: 11, fontWeight: '600', color: C.inkDim },

  /* review */
  reviewCard: {
    backgroundColor: C.card,
    borderWidth: 1,
    borderColor: C.line,
    borderRadius: 16,
    paddingHorizontal: 16,
  },
  reviewRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 13,
    borderBottomWidth: 1,
    borderBottomColor: C.line,
  },
  reviewRowLast: { borderBottomWidth: 0 },
  reviewKey: { fontSize: 13, color: C.inkDim },
  reviewValue: { fontSize: 13, color: C.ink, fontWeight: '700' },
  reviewValueHi: { fontSize: 15, color: C.teal700, fontWeight: '700' },

  /* swipe */
  confirmSummary: { textAlign: 'center', fontSize: 13.5, color: C.inkDim, marginBottom: 30 },
  confirmStrong: { fontWeight: '700', color: C.teal900, fontSize: 15 },
  swipeTrack: {
    height: 56,
    borderRadius: 100,
    backgroundColor: C.line,
    justifyContent: 'center',
    overflow: 'hidden',
  },
  swipeFillWrap: {
    position: 'absolute',
    left: 0,
    top: 0,
    bottom: 0,
    borderRadius: 100,
    overflow: 'hidden',
  },
  swipeLabel: {
    textAlign: 'center',
    fontSize: 13,
    fontWeight: '600',
    color: C.inkDim,
  },
  swipeThumb: {
    position: 'absolute',
    left: 4,
    top: 4,
    width: 48,
    height: 48,
    borderRadius: 24,
  },
  swipeThumbInner: {
    flex: 1,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
  },

  /* journey */
  journey: { position: 'relative', height: 120, marginTop: 40 },
  journeyTrack: {
    position: 'absolute',
    top: '50%',
    left: 0,
    right: 0,
    height: 3,
    backgroundColor: C.line,
    borderRadius: 100,
    marginTop: -1.5,
  },
  journeyStop: {
    position: 'absolute',
    top: '50%',
    marginTop: -30,
    marginLeft: -17,
    alignItems: 'center',
    gap: 6,
  },
  journeyStopBadge: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: C.card,
    borderWidth: 1.5,
    borderColor: C.line,
    alignItems: 'center',
    justifyContent: 'center',
  },
  journeyStopLabel: { fontSize: 10, color: C.inkFaint, fontWeight: '600' },
  journeyRunner: { position: 'absolute', top: '50%', marginTop: -13, fontSize: 26 },
  journeyCaption: { textAlign: 'center', fontSize: 13, color: C.inkDim, marginTop: 26, fontWeight: '500' },

  /* success */
  successBadge: {
    width: 64,
    height: 64,
    borderRadius: 32,
    alignSelf: 'center',
    marginTop: 20,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    shadowColor: C.teal700,
    shadowOpacity: 0.3,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 8 },
    elevation: 6,
  },
  appnoBox: {
    backgroundColor: C.card,
    borderWidth: 1.5,
    borderColor: C.mint,
    borderStyle: 'dashed',
    borderRadius: 14,
    padding: 14,
    marginTop: 22,
    alignItems: 'center',
  },
  appnoLabel: { fontSize: 11, color: C.inkFaint, fontWeight: '600' },
  appnoValue: {
    fontSize: 19,
    fontWeight: '700',
    color: C.teal900,
    marginTop: 4,
    letterSpacing: 0.5,
  },
  successSub: { textAlign: 'center', fontSize: 12, color: C.inkFaint, marginTop: 14 },

  /* footer */
  footer: { paddingHorizontal: 22, paddingVertical: 16, backgroundColor: C.bg },
  nextWrap: {
    borderRadius: 14,
    overflow: 'hidden',
    shadowColor: C.teal700,
    shadowOpacity: 0.2,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 10 },
    elevation: 4,
  },
  nextBtn: {
    paddingVertical: 15,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 14,
  },
  nextText: { color: '#fff', fontSize: 15, fontWeight: '700' },
});