import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  Animated,
  Easing,
  Platform,
  ScrollView,
  Share,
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
import AsyncStorage from '@react-native-async-storage/async-storage';
import axios from 'axios';

import { BACKEND_URL } from '../constants';
import { configureAuthHeader } from '../lib/auth';
import { uiDelay } from '../lib/uiTiming';
import { confirmSensitive } from '../components/SecurityGate';
import LendingPartner from '../components/LendingPartner';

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

const fmt = (n: number) => 'Rs. ' + Math.round(n || 0).toLocaleString('en-IN');

const CATEGORIES = [
  { key: 'electricity', label: 'Electricity', emoji: '⚡', baseAmt: 1240, line: 'Keeping the lights on 💡', apiCat: 'electricity' },
  { key: 'water', label: 'Water', emoji: '💧', baseAmt: 380, line: 'Water you waiting for? 💧', apiCat: 'water' },
  { key: 'gas', label: 'Gas', emoji: '🔥', baseAmt: 610, line: 'Keeping it lit, literally 🔥', apiCat: 'gas' },
  { key: 'dth', label: 'DTH', emoji: '📺', baseAmt: 299, line: 'Saving your shows 📺', apiCat: 'dth' },
  { key: 'broadband', label: 'Broadband', emoji: '📡', baseAmt: 899, line: 'No one wants buffering 📡', apiCat: 'broadband' },
  { key: 'mobile', label: 'Mobile', emoji: '📱', baseAmt: 199, line: 'Staying connected 📱', apiCat: 'mobile_recharge' },
];

const OPERATORS = ['Jio', 'Airtel', 'Vi', 'BSNL'];

const PLANS = [
  { price: 199, desc: '1.5GB/day · 28 days · Unlimited calls' },
  { price: 299, desc: '2GB/day · 28 days · Unlimited calls + SMS' },
  { price: 479, desc: '1.5GB/day · 56 days · Unlimited calls' },
  { price: 719, desc: '2GB/day · 84 days · Unlimited calls + SMS' },
];

/* ---------- SVG Mascot ---------- */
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

/* ---------- Fetch scene (mailbox + bill popping) ---------- */
function FetchScene() {
  const shake = useRef(new Animated.Value(0)).current;
  const pop = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const running: Animated.CompositeAnimation[] = [];
    running[running.length] = Animated.loop(
      Animated.sequence([
        Animated.delay(1500),
        Animated.timing(shake, { toValue: 1, duration: 100, useNativeDriver: true }),
        Animated.timing(shake, { toValue: -1, duration: 100, useNativeDriver: true }),
        Animated.timing(shake, { toValue: 1, duration: 100, useNativeDriver: true }),
        Animated.timing(shake, { toValue: 0, duration: 100, useNativeDriver: true }),
      ])
    );
    running[running.length] = Animated.loop(
      Animated.sequence([
        Animated.delay(1700),
        Animated.timing(pop, { toValue: 1, duration: 500, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
        Animated.delay(300),
        Animated.timing(pop, { toValue: 0, duration: 0, useNativeDriver: true }),
      ])
    );
    running.forEach((animation) => animation.start());
    return () => running.forEach((animation) => animation.stop());
  }, [shake, pop]);
  const rotate = shake.interpolate({ inputRange: [-1, 0, 1], outputRange: ['-7deg', '0deg', '7deg'] });
  const billY = pop.interpolate({ inputRange: [0, 1], outputRange: [0, -46] });
  const billScale = pop.interpolate({ inputRange: [0, 0.8, 1], outputRange: [0.3, 1.1, 1] });
  const billOpacity = pop.interpolate({ inputRange: [0, 0.6, 1], outputRange: [0, 1, 1] });
  return (
    <View style={styles.fetchScene}>
      <Animated.Text style={{ fontSize: 56, transform: [{ rotate }] }}>📬</Animated.Text>
      <Animated.Text
        style={{
          position: 'absolute',
          fontSize: 36,
          transform: [{ translateY: billY }, { scale: billScale }],
          opacity: billOpacity,
        }}
      >
        🧾
      </Animated.Text>
    </View>
  );
}

/* ---------- Pay scene (wallet → coins → bill) ---------- */
function PayScene() {
  const wBob = useRef(new Animated.Value(0)).current;
  const bWig = useRef(new Animated.Value(0)).current;
  const c1 = useRef(new Animated.Value(0)).current;
  const c2 = useRef(new Animated.Value(0)).current;
  const c3 = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const running: Animated.CompositeAnimation[] = [];
    running[running.length] = Animated.loop(
      Animated.sequence([
        Animated.timing(wBob, { toValue: 1, duration: 600, useNativeDriver: true }),
        Animated.timing(wBob, { toValue: 0, duration: 600, useNativeDriver: true }),
      ])
    );
    running[running.length] = Animated.loop(
      Animated.sequence([
        Animated.timing(bWig, { toValue: 1, duration: 250, useNativeDriver: true }),
        Animated.timing(bWig, { toValue: 0, duration: 250, useNativeDriver: true }),
      ])
    );
    const runCoin = (v: Animated.Value, delay: number) => {
      running[running.length] = Animated.loop(
        Animated.sequence([
          Animated.delay(delay),
          Animated.timing(v, { toValue: 1, duration: 1400, easing: Easing.in(Easing.cubic), useNativeDriver: false }),
          Animated.timing(v, { toValue: 0, duration: 0, useNativeDriver: false }),
        ])
      );
    };
    runCoin(c1, 0);
    runCoin(c2, 300);
    runCoin(c3, 600);
    running.forEach((animation) => animation.start());
    return () => running.forEach((animation) => animation.stop());
  }, [wBob, bWig, c1, c2, c3]);
  const wY = wBob.interpolate({ inputRange: [0, 1], outputRange: [0, -6] });
  const bR = bWig.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '-6deg'] });
  const coinStyle = (v: Animated.Value) => {
    const left = v.interpolate({ inputRange: [0, 1], outputRange: ['15%', '80%'] });
    const top = v.interpolate({ inputRange: [0, 0.5, 1], outputRange: ['50%', '15%', '50%'] });
    const opacity = v.interpolate({ inputRange: [0, 0.15, 0.85, 1], outputRange: [0, 1, 1, 0] });
    return { left, top, opacity };
  };
  return (
    <View style={styles.payScene}>
      <Animated.Text style={{ fontSize: 48, transform: [{ translateY: wY }] }}>👛</Animated.Text>
      {[c1, c2, c3].map((v, i) => (
        <Animated.Text
          key={i}
          style={[
            { position: 'absolute', fontSize: 22, marginTop: -11, marginLeft: -11 } as any,
            coinStyle(v) as any,
          ]}
        >
          🪙
        </Animated.Text>
      ))}
      <Animated.Text style={{ fontSize: 48, transform: [{ rotate: bR }] }}>🧾</Animated.Text>
    </View>
  );
}

/* ---------- Confetti ---------- */
function Confetti({ count = 24 }: { count?: number }) {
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
export default function Pay() {
  const [step, setStep] = useState(1);
  const [category, setCategory] = useState<(typeof CATEGORIES)[number] | null>(null);
  const [catBubble, setCatBubble] = useState("Let's make some bills disappear 🧾");
  const [biller, setBiller] = useState('');
  const [consumerNo, setConsumerNo] = useState('');
  const [mobileType, setMobileType] = useState<'prepaid' | 'postpaid'>('prepaid');
  const [operator, setOperator] = useState('Jio');
  const [planPrice, setPlanPrice] = useState<number | null>(null);
  const [planDesc, setPlanDesc] = useState('');
  const [amount, setAmount] = useState(0);
  const [txnId, setTxnId] = useState('BBPS-000000');
  const [fetchCap, setFetchCap] = useState("Knocking on the biller's door…");
  const [payCap, setPayCap] = useState('Sending money to the biller…');
  const [processing, setProcessing] = useState(false);
  // Reference from the backend bill fetch; the payment API requires it.
  const billRef = useRef<{ fetchId: string; billerId: string; billerName: string } | null>(null);

  const isMobile = category?.key === 'mobile';
  const skipFetch = isMobile && mobileType === 'prepaid';

  const step2Valid = () => {
    if (!consumerNo.trim()) return false;
    if (skipFetch) return !!planPrice;
    return true;
  };

  const selectCategory = (c: (typeof CATEGORIES)[number]) => {
    setCategory(c);
    setCatBubble(c.line);
    if (!biller || biller.endsWith(' Board')) {
      setBiller(`${c.label} Board`);
    }
  };

  /* ---- fetch bill animation + backend attempt ---- */
  useEffect(() => {
    if (step !== 3) return;
    const captions = ["Knocking on the biller's door…", 'Asking nicely for your bill…', 'Found it! 🎉'];
    setFetchCap(captions[0]);
    // Start the real request now; the animation runs while we wait for it.
    const billPromise = tryFetchBill();
    const t1 = setTimeout(() => setFetchCap(captions[1]), uiDelay(900));
    const t2 = setTimeout(() => setFetchCap(captions[2]), uiDelay(1900));
    const t3 = setTimeout(async () => {
      const fetched = await billPromise;
      if (!fetched) {
        showAlert('Could not fetch bill', 'We could not fetch your bill right now. Please check the details and try again.');
        setStep(2);
        return;
      }
      setBiller(fetched.billerName || biller.trim() || `${category?.label} Board`);
      setAmount(fetched.amount);
      setStep(4);
    }, uiDelay(2600));
    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
      clearTimeout(t3);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step]);

  /* ---- pay processing animation + backend attempt ---- */
  useEffect(() => {
    if (step !== 5) return;
    setProcessing(true);
    const captions = ['Sending money to the biller…', "Bill doesn't know what's coming…", 'Payment in transit…'];
    setPayCap(captions[0]);
    // Start the real payment now; the animation runs while we wait for it.
    const payPromise = tryPay();
    const t1 = setTimeout(() => setPayCap(captions[1]), uiDelay(750));
    const t2 = setTimeout(() => setPayCap(captions[2]), uiDelay(1500));
    const t3 = setTimeout(async () => {
      const result = await payPromise;
      setProcessing(false);
      if (!result.ok) {
        showAlert('Payment failed', result.error);
        setStep(4);
        return;
      }
      setTxnId(result.id);
      setStep(6);
    }, uiDelay(2400));
    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
      clearTimeout(t3);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step]);

  const getEmployeeId = async (): Promise<string | null> => {
    const userData = await AsyncStorage.getItem('user');
    if (!userData) return null;
    return JSON.parse(userData).employee_id || null;
  };

  // Ask the backend for this category's billers and pick the one the user chose.
  const fetchBillReference = async (): Promise<{ fetchId: string; billerId: string; billerName: string; amount: number } | null> => {
    if (!category) return null;
    await configureAuthHeader();
    const employeeId = await getEmployeeId();
    if (!employeeId) return null;
    const apiCategory = isMobile && mobileType === 'postpaid' ? 'mobile_postpaid' : category.apiCat;
    const billersRes = await axios.get(`${BACKEND_URL}/api/bbps/billers`, { params: { category: apiCategory } });
    const billers: { id: string; name: string }[] = billersRes.data?.billers || [];
    if (!billers.length) return null;
    const wanted = (isMobile ? operator : biller).trim().toLowerCase();
    const chosen =
      billers.find((b) => wanted && b.name.toLowerCase().includes(wanted)) ||
      billers.find((b) => wanted && wanted.includes(b.name.toLowerCase().split(' ')[0])) ||
      billers[0];
    const res = await axios.post(`${BACKEND_URL}/api/bbps/bill-fetch`, {
      employee_id: employeeId,
      category: apiCategory,
      biller_id: chosen.id,
      biller_name: chosen.name,
      customer_params: { customer_number: consumerNo },
    });
    const record = res.data?.bill_fetch;
    if (!record?.id) return null;
    billRef.current = { fetchId: record.id, billerId: chosen.id, billerName: chosen.name };
    return { fetchId: record.id, billerId: chosen.id, billerName: chosen.name, amount: Number(record.amount || 0) };
  };

  const tryFetchBill = async (): Promise<{ amount: number; billerName: string } | null> => {
    try {
      const ref = await fetchBillReference();
      if (!ref || !(ref.amount > 0)) return null;
      return { amount: ref.amount, billerName: ref.billerName };
    } catch {
      return null;
    }
  };

  const tryPay = async (): Promise<{ ok: true; id: string } | { ok: false; error: string }> => {
    try {
      await configureAuthHeader();
      const employeeId = await getEmployeeId();
      if (!employeeId || !category) return { ok: false, error: 'Please log in again and retry.' };
      // Prepaid recharges skip the bill screen, so get a bill reference now.
      if (!billRef.current) {
        const ref = await fetchBillReference();
        if (!ref) return { ok: false, error: 'This biller is not available right now. Please try again later.' };
      }
      const ref = billRef.current!;
      const res = await axios.post(`${BACKEND_URL}/api/bbps/payments`, {
        employee_id: employeeId,
        bill_fetch_id: ref.fetchId,
        biller_id: ref.billerId,
        biller_name: ref.billerName,
        category: category.apiCat,
        customer_params: { customer_number: consumerNo },
        amount: skipFetch ? planPrice : amount,
        idempotency_key: `${ref.fetchId}-pay`,
      });
      const payment = res.data?.payment;
      if (!res.data?.success || !payment) return { ok: false, error: 'The payment could not be completed. You have not been charged.' };
      return { ok: true, id: payment.receipt_number || payment.provider_ref_id || payment.id };
    } catch (error: any) {
      const detail = error?.response?.data?.detail;
      return { ok: false, error: typeof detail === 'string' ? detail : 'The payment could not be completed. Please try again.' };
    }
  };

  const goNext = () => {
    if (step === 6) {
      router.back();
      return;
    }
    if (step === 4) {
      // Last step before money moves: ask for biometrics / mPIN.
      void (async () => {
        if (await confirmSensitive(`Pay Rs. ${Number(amount || 0).toLocaleString('en-IN')} to ${biller || 'the biller'}`)) setStep(5);
      })();
      return;
    }
    if (step === 2 && skipFetch) {
      setAmount(planPrice || 0);
      setBiller(`${operator} Prepaid`);
      setStep(4);
      return;
    }
    setStep((s) => Math.min(6, s + 1));
  };

  const goBack = () => {
    if (step === 1) {
      router.back();
      return;
    }
    if (step === 3 || step === 5) return;
    if (step === 4 && skipFetch) {
      billRef.current = null;
      setStep(2);
      return;
    }
    if (step === 4) {
      billRef.current = null;
      setStep(2);
      return;
    }
    setStep((s) => Math.max(1, s - 1));
  };

  const hideFooter = step === 3 || step === 5;
  const nextLabel = step === 4 ? 'Pay now' : step === 6 ? 'Done' : 'Continue';
  const nextDisabled =
    (step === 1 && !category) ||
    (step === 2 && !step2Valid()) ||
    processing;
  const progressPct = (step / 6) * 100;

  return (
    <MobileSafeScreen style={{ backgroundColor: C.bg, flex: 1 }}>
      <View style={styles.head}>
        <TouchableOpacity style={styles.headBtn} onPress={goBack} disabled={step === 3 || step === 5}>
          <Ionicons name="chevron-back" size={18} color={C.inkDim} />
        </TouchableOpacity>
        <View style={styles.headProgress}>
          <LinearGradient colors={[C.mint, C.teal700]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={[styles.headProgressFill, { width: `${progressPct}%` }]} />
        </View>
        {step !== 3 && step !== 5 ? (
          <TouchableOpacity style={styles.headBtn} onPress={() => router.back()}>
            <Ionicons name="close" size={18} color={C.inkDim} />
          </TouchableOpacity>
        ) : (
          <View style={styles.headBtn} />
        )}
      </View>

      <ScrollView style={styles.body} contentContainerStyle={{ paddingBottom: 40 }} keyboardShouldPersistTaps="handled">
        {/* STEP 1 — Category */}
        {step === 1 && (
          <View>
            <View style={styles.mascotRow}>
              <Mascot />
              <View style={styles.bubble}>
                <Text style={styles.bubbleText}>{catBubble}</Text>
              </View>
            </View>
            <Text style={styles.title}>What are we paying today?</Text>
            <View style={styles.catGrid}>
              {CATEGORIES.map((c) => (
                <TouchableOpacity
                  key={c.key}
                  onPress={() => selectCategory(c)}
                  style={[styles.catCard, category?.key === c.key && styles.catCardActive]}
                >
                  <Text style={styles.catEmoji}>{c.emoji}</Text>
                  <Text style={styles.catLabel}>{c.label}</Text>
                </TouchableOpacity>
              ))}
            </View>
          </View>
        )}

        {/* STEP 2 — Consumer / Biller / Plans */}
        {step === 2 && (
          <View>
            <View style={styles.mascotRow}>
              <Mascot mouth="wink" />
              <View style={styles.bubble}>
                <Text style={styles.bubbleText}>Who's the lucky biller? 🕵️</Text>
              </View>
            </View>
            <Text style={styles.title}>Enter your details</Text>

            {isMobile && (
              <>
                <View style={styles.chipRow}>
                  {(['prepaid', 'postpaid'] as const).map((t) => (
                    <TouchableOpacity
                      key={t}
                      onPress={() => setMobileType(t)}
                      style={[styles.chip, mobileType === t && styles.chipActive]}
                    >
                      <Text style={[styles.chipText, mobileType === t && styles.chipTextActive]}>
                        {t === 'prepaid' ? '📶 Prepaid' : '📄 Postpaid'}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>
                <Text style={[styles.fieldLabel, { marginTop: 16 }]}>Operator</Text>
                <View style={styles.chipRow}>
                  {OPERATORS.map((op) => (
                    <TouchableOpacity
                      key={op}
                      onPress={() => setOperator(op)}
                      style={[styles.chip, operator === op && styles.chipActive]}
                    >
                      <Text style={[styles.chipText, operator === op && styles.chipTextActive]}>{op}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
              </>
            )}

            {!isMobile && (
              <>
                <Text style={[styles.fieldLabel, { marginTop: 14 }]}>Biller</Text>
                <View style={styles.fieldBox}>
                  <TextInput
                    style={styles.input}
                    value={biller}
                    onChangeText={setBiller}
                    placeholder="e.g. State Electricity Board"
                    placeholderTextColor={C.inkFaint}
                  />
                </View>
              </>
            )}

            <Text style={[styles.fieldLabel, { marginTop: 14 }]}>
              {isMobile ? 'Mobile number' : 'Consumer / Account number'}
            </Text>
            <View style={styles.fieldBox}>
              <TextInput
                style={styles.input}
                value={consumerNo}
                onChangeText={setConsumerNo}
                placeholder={isMobile ? 'e.g. 9876543210' : 'e.g. 100234567890'}
                placeholderTextColor={C.inkFaint}
                keyboardType={isMobile ? 'phone-pad' : 'default'}
              />
            </View>

            {skipFetch && (
              <View style={{ marginTop: 20 }}>
                <Text style={[styles.fieldLabel, { marginBottom: 10 }]}>Select a recharge plan</Text>
                <View style={{ gap: 10 }}>
                  {PLANS.map((p) => (
                    <TouchableOpacity
                      key={p.price}
                      onPress={() => { setPlanPrice(p.price); setPlanDesc(p.desc); }}
                      style={[styles.planCard, planPrice === p.price && styles.planCardActive]}
                    >
                      <Text style={styles.planPrice}>Rs. {p.price}</Text>
                      <Text style={styles.planDesc}>{p.desc}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
              </View>
            )}
          </View>
        )}

        {/* STEP 3 — Fetch bill */}
        {step === 3 && (
          <View>
            <Text style={[styles.title, { textAlign: 'center' }]}>Fetching your bill…</Text>
            <FetchScene />
            <Text style={styles.stepCaption}>{fetchCap}</Text>
          </View>
        )}

        {/* STEP 4 — Review */}
        {step === 4 && (
          <View>
            <View style={styles.mascotRow}>
              <Mascot mouth="flat" />
              <View style={styles.bubble}>
                <Text style={styles.bubbleText}>Found it! Here's the damage 🧾</Text>
              </View>
            </View>
            <Text style={styles.title}>{skipFetch ? 'Plan selected!' : 'Bill found!'}</Text>
            <View style={styles.reviewCard}>
              <View style={styles.reviewRow}>
                <Text style={styles.reviewKey}>{skipFetch ? 'Operator' : 'Biller'}</Text>
                <Text style={styles.reviewValue}>{biller || (category ? `${category.label} Board` : '—')}</Text>
              </View>
              <View style={styles.reviewRow}>
                <Text style={styles.reviewKey}>{isMobile ? 'Mobile number' : 'Consumer no.'}</Text>
                <Text style={styles.reviewValue}>{consumerNo}</Text>
              </View>
              {skipFetch ? (
                <View style={styles.reviewRow}>
                  <Text style={styles.reviewKey}>Plan</Text>
                  <Text style={styles.reviewValue}>{planDesc}</Text>
                </View>
              ) : (
                <View style={styles.reviewRow}>
                  <Text style={styles.reviewKey}>Due date</Text>
                  <Text style={styles.reviewValue}>28 Sep, next cycle</Text>
                </View>
              )}
              <View style={[styles.reviewRow, styles.reviewRowLast]}>
                <Text style={styles.reviewKey}>{skipFetch ? 'Amount to pay' : 'Amount due'}</Text>
                <Text style={styles.reviewValueHi}>{fmt(skipFetch ? planPrice || 0 : amount)}</Text>
              </View>
            </View>
            <Text style={styles.payVia}>Paying via Wallet balance</Text>
          </View>
        )}

        {/* STEP 5 — Payment processing */}
        {step === 5 && (
          <View>
            <Text style={[styles.title, { textAlign: 'center' }]}>Sending your payment…</Text>
            <PayScene />
            <Text style={styles.stepCaption}>{payCap}</Text>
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
            <Text style={[styles.title, { textAlign: 'center' }]}>Bill paid successfully!</Text>
            <View style={styles.mascotRow}>
              <Mascot mouth="big" />
              <View style={styles.bubble}>
                <Text style={styles.bubbleText}>One less thing to worry about ✅</Text>
              </View>
            </View>
            <View style={[styles.reviewCard, { marginTop: 16 }]}>
              <View style={styles.reviewRow}>
                <Text style={styles.reviewKey}>Biller</Text>
                <Text style={styles.reviewValue}>{biller}</Text>
              </View>
              <View style={styles.reviewRow}>
                <Text style={styles.reviewKey}>{isMobile ? 'Mobile number' : 'Consumer no.'}</Text>
                <Text style={styles.reviewValue}>{consumerNo}</Text>
              </View>
              <View style={[styles.reviewRow, styles.reviewRowLast]}>
                <Text style={styles.reviewKey}>Amount paid</Text>
                <Text style={styles.reviewValueHi}>{fmt(skipFetch ? planPrice || 0 : amount)}</Text>
              </View>
            </View>
            <Text style={styles.txnLine}>Transaction ID: {txnId}</Text>

            <View style={styles.docCard}>
              <View style={styles.docCardIcon}><Text style={{ fontSize: 19 }}>🧾</Text></View>
              <View style={styles.docCardText}>
                <Text style={styles.docCardTitle}>Payment receipt</Text>
                <Text style={styles.docCardSub}>Ready to download</Text>
              </View>
              <View style={styles.docCardActions}>
                <TouchableOpacity style={styles.docIconBtn} onPress={() => Share.share({ title: 'Payment receipt', message: `Advance Money — Bill payment receipt\nBiller: ${biller}\n${isMobile ? 'Mobile number' : 'Consumer no.'}: ${consumerNo}\nAmount paid: ${fmt(skipFetch ? planPrice || 0 : amount)}\nTransaction ID: ${txnId}\nDate: ${new Date().toLocaleString('en-IN')}` }).catch(() => undefined)}>
                  <Ionicons name="download-outline" size={15} color={C.inkDim} />
                </TouchableOpacity>
                <TouchableOpacity style={styles.docIconBtn} onPress={() => Share.share({ title: 'Payment receipt', message: `Advance Money — Bill payment receipt\nBiller: ${biller}\n${isMobile ? 'Mobile number' : 'Consumer no.'}: ${consumerNo}\nAmount paid: ${fmt(skipFetch ? planPrice || 0 : amount)}\nTransaction ID: ${txnId}\nDate: ${new Date().toLocaleString('en-IN')}` }).catch(() => undefined)}>
                  <Ionicons name="share-social-outline" size={15} color={C.inkDim} />
                </TouchableOpacity>
              </View>
            </View>
          </View>
        )}
        <LendingPartner />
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
        </View>
      )}
    </MobileSafeScreen>
  );
}

const styles = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingTop: 12, paddingBottom: 8 },
  headBtn: { width: 32, height: 32, borderRadius: 10, backgroundColor: C.card, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: C.line },
  headProgress: { flex: 1, height: 6, borderRadius: 100, backgroundColor: C.line, overflow: 'hidden' },
  headProgressFill: { height: '100%', borderRadius: 100 },

  body: { flex: 1, paddingHorizontal: 22 },

  mascotRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 4 },
  bubble: { backgroundColor: C.card, borderWidth: 1, borderColor: C.line, borderRadius: 14, borderTopLeftRadius: 4, paddingHorizontal: 13, paddingVertical: 9, flexShrink: 1 },
  bubbleText: { fontSize: 12.5, color: C.ink, fontWeight: '500' },

  title: { fontSize: 19, fontWeight: '700', color: C.teal900, marginTop: 14, marginBottom: 18, lineHeight: 25 },

  /* categories */
  catGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  catCard: { width: '31.5%', paddingVertical: 16, paddingHorizontal: 4, borderRadius: 14, borderWidth: 1.5, borderColor: C.line, backgroundColor: C.card, alignItems: 'center', gap: 6 },
  catCardActive: { borderColor: C.mint, backgroundColor: C.mintLight },
  catEmoji: { fontSize: 24 },
  catLabel: { fontSize: 11, fontWeight: '600', color: C.inkDim },

  /* fields */
  fieldLabel: { fontSize: 12, color: C.inkDim, fontWeight: '600', marginBottom: 6 },
  fieldBox: { backgroundColor: C.card, borderWidth: 1.5, borderColor: C.line, borderRadius: 14, paddingHorizontal: 15 },
  input: { paddingVertical: 13, fontSize: 14.5, color: C.ink },

  /* chips */
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { flexGrow: 1, minWidth: 72, paddingVertical: 11, paddingHorizontal: 8, borderRadius: 12, borderWidth: 1.5, borderColor: C.line, backgroundColor: C.card, alignItems: 'center' },
  chipActive: { borderColor: C.mint, backgroundColor: C.mintLight },
  chipText: { fontSize: 12.5, fontWeight: '600', color: C.ink },
  chipTextActive: { color: C.teal900 },

  /* plan cards */
  planCard: { backgroundColor: C.card, borderWidth: 1.5, borderColor: C.line, borderRadius: 14, paddingVertical: 12, paddingHorizontal: 14 },
  planCardActive: { borderColor: C.mint, backgroundColor: C.mintLight },
  planPrice: { fontSize: 16, fontWeight: '700', color: C.teal900 },
  planDesc: { fontSize: 11.5, color: C.inkFaint, marginTop: 3 },

  /* fetch + pay scenes */
  fetchScene: { height: 140, alignItems: 'center', justifyContent: 'center', marginTop: 30, position: 'relative' },
  payScene: { height: 120, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 30, marginTop: 30, position: 'relative' },
  stepCaption: { textAlign: 'center', fontSize: 13, color: C.inkDim, fontWeight: '500', marginTop: 24, minHeight: 20 },

  /* review */
  reviewCard: { backgroundColor: C.card, borderWidth: 1, borderColor: C.line, borderRadius: 16, paddingHorizontal: 16 },
  reviewRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 13, borderBottomWidth: 1, borderBottomColor: C.line, gap: 8 },
  reviewRowLast: { borderBottomWidth: 0 },
  reviewKey: { fontSize: 13, color: C.inkDim },
  reviewValue: { fontSize: 13, color: C.ink, fontWeight: '700', flexShrink: 1, textAlign: 'right' },
  reviewValueHi: { fontSize: 15, color: C.teal700, fontWeight: '700' },
  payVia: { textAlign: 'center', fontSize: 13, color: C.inkDim, marginTop: 12 },

  /* success */
  successBadge: { width: 64, height: 64, borderRadius: 32, alignSelf: 'center', marginTop: 20, alignItems: 'center', justifyContent: 'center', overflow: 'hidden', shadowColor: C.teal700, shadowOpacity: 0.3, shadowRadius: 12, shadowOffset: { width: 0, height: 8 }, elevation: 6 },
  txnLine: { textAlign: 'center', fontSize: 12, color: C.inkFaint, marginTop: 14 },

  /* doc card */
  docCard: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: C.card, borderWidth: 1, borderColor: C.line, borderRadius: 16, padding: 13, marginTop: 14 },
  docCardIcon: { width: 40, height: 40, borderRadius: 11, backgroundColor: C.mintLight, alignItems: 'center', justifyContent: 'center' },
  docCardText: { flex: 1, minWidth: 0 },
  docCardTitle: { fontSize: 13.5, fontWeight: '700', color: C.ink },
  docCardSub: { fontSize: 11.5, color: C.inkFaint, marginTop: 2 },
  docCardActions: { flexDirection: 'row', gap: 6 },
  docIconBtn: { width: 32, height: 32, borderRadius: 9, borderWidth: 1, borderColor: C.line, backgroundColor: C.card, alignItems: 'center', justifyContent: 'center' },

  /* footer */
  footer: { paddingHorizontal: 22, paddingVertical: 16, backgroundColor: C.bg },
  nextWrap: { borderRadius: 14, overflow: 'hidden', shadowColor: C.teal700, shadowOpacity: 0.2, shadowRadius: 14, shadowOffset: { width: 0, height: 10 }, elevation: 4 },
  nextBtn: { paddingVertical: 15, alignItems: 'center', justifyContent: 'center', borderRadius: 14 },
  nextText: { color: '#fff', fontSize: 15, fontWeight: '700' },
});
