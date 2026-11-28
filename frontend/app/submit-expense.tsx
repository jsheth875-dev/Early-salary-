import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Animated,
  Easing,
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
import AsyncStorage from '@react-native-async-storage/async-storage';
import axios from 'axios';
import * as DocumentPicker from 'expo-document-picker';
import { Calendar } from 'react-native-calendars';

import { BACKEND_URL } from '../constants';
import { configureAuthHeader } from '../lib/auth';
import { uiDelay } from '../lib/uiTiming';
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

const showAlert = (title: string, message: string) => {
  if (Platform.OS === 'web') window.alert(`${title}\n${message}`);
  else Alert.alert(title, message);
};

const fmt = (n: number) => 'Rs. ' + Math.round(n || 0).toLocaleString('en-IN');

type CategoryId = 'travel' | 'conveyance' | 'office' | 'food' | 'client' | 'other';

interface FieldDef { key: string; label: string; placeholder: string; required?: boolean; multiline?: boolean; date?: boolean; }

const CATEGORIES: Array<{
  id: CategoryId;
  name: string;
  short: string;
  emoji: string;
  runner: string;
  bubble: string;
  line: string;
  redirect?: string;
}> = [
  { id: 'travel', name: 'Travel', short: 'Travel', emoji: '✈️', runner: '✈️', bubble: 'Suitcase in hand, let\'s claim! ✈️', line: 'Bon voyage, receipts! 🌍', redirect: '/travel-request' },
  { id: 'conveyance', name: 'Conveyance', short: 'Conveyance', emoji: '🚕', runner: '🚕', bubble: 'Rickshaw receipts? Say no more 🚖', line: 'On the road again 🛣️', redirect: '/conveyance-request' },
  { id: 'office', name: 'Office Supplies', short: 'Office', emoji: '📎', runner: '📎', bubble: 'Pens, paper, gadgets — I got you 📝', line: 'Boring but essential 📎' },
  { id: 'food', name: 'Food & Meals', short: 'Food', emoji: '🍽️', runner: '🍔', bubble: 'Ah, business lunches — the good ones 🍽️', line: 'Munch first, claim later 🥡' },
  { id: 'client', name: 'Client Meeting', short: 'Client', emoji: '🤝', runner: '🤝', bubble: 'Wined and dined the client? Claim time 🤝', line: 'Sealed with a handshake ✨' },
  { id: 'other', name: 'Other', short: 'Other', emoji: '📦', runner: '📦', bubble: 'Something else? I\'ll figure it out 🕵️', line: 'Mystery expense, noted 🧾' },
];

const FIELD_MAP: Record<string, FieldDef[]> = {
  office: [
    { key: 'vendor', label: 'Vendor', placeholder: 'Vendor or shop name', required: true },
    { key: 'invoice_number', label: 'Invoice number', placeholder: 'Bill or invoice number', required: true },
    { key: 'expense_date', label: 'Expense date', placeholder: 'Select date', required: true, date: true },
    { key: 'item_type', label: 'Item type', placeholder: 'Stationery, hardware, software', required: true },
    { key: 'department_use', label: 'Department / use', placeholder: 'Team or business use', required: true },
    { key: 'gst_amount', label: 'GST amount', placeholder: 'Optional GST amount' },
  ],
  food: [
    { key: 'meal_type', label: 'Meal type', placeholder: 'Breakfast, lunch, dinner', required: true },
    { key: 'vendor', label: 'Restaurant / vendor', placeholder: 'Restaurant or vendor name', required: true },
    { key: 'expense_date', label: 'Meal date', placeholder: 'Select date', required: true, date: true },
    { key: 'attendees', label: 'Attendees', placeholder: 'Self, team, client names' },
    { key: 'business_purpose', label: 'Business purpose', placeholder: 'Reason for meal', required: true, multiline: true },
  ],
  client: [
    { key: 'client_name', label: 'Client name', placeholder: 'Client or company name', required: true },
    { key: 'expense_date', label: 'Meeting date', placeholder: 'Select date', required: true, date: true },
    { key: 'venue_vendor', label: 'Venue / vendor', placeholder: 'Venue, restaurant, or vendor', required: true },
    { key: 'attendees', label: 'Attendees', placeholder: 'People present', required: true },
    { key: 'meeting_purpose', label: 'Meeting purpose', placeholder: 'Purpose and outcome', required: true, multiline: true },
    { key: 'project', label: 'Opportunity / project', placeholder: 'Optional linked project' },
  ],
  other: [
    { key: 'merchant', label: 'Merchant', placeholder: 'Merchant or vendor', required: true },
    { key: 'expense_date', label: 'Expense date', placeholder: 'Select date', required: true, date: true },
    { key: 'invoice_number', label: 'Invoice number', placeholder: 'Optional bill number' },
    { key: 'purpose', label: 'Purpose', placeholder: 'Why this expense was needed', required: true, multiline: true },
    { key: 'notes', label: 'Notes', placeholder: 'Additional details', multiline: true },
  ],
};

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

/* ---------- Category-themed Journey ---------- */
function Journey({ runner, onDone }: { runner: string; onDone: () => void }) {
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
  const stops = [
    { left: '2%', emoji: '🧑‍💼', label: 'You' },
    { left: '32%', emoji: '🧾', label: 'Receipt' },
    { left: '62%', emoji: '👔', label: 'Manager' },
    { left: '92%', emoji: '💰', label: 'Wallet' },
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
      <Animated.Text style={[styles.journeyRunner, { left, transform: [{ translateX: -14 }, { translateY: bobY }] } as any]}>
        {runner}
      </Animated.Text>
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
        const translateY = p.anim.interpolate({ inputRange: [0, 1], outputRange: [-10, 380] });
        const rotate = p.anim.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '540deg'] });
        const opacity = p.anim.interpolate({ inputRange: [0, 0.85, 1], outputRange: [0.9, 0.9, 0] });
        return (
          <Animated.View key={i} style={{ position: 'absolute', top: 0, left: `${p.left}%`, width: 7, height: 12, backgroundColor: p.color, opacity, transform: [{ translateY }, { rotate }] }} />
        );
      })}
    </View>
  );
}

/* =================================================================== */
export default function SubmitExpense() {
  const [step, setStep] = useState(1);
  const [category, setCategory] = useState<(typeof CATEGORIES)[number] | null>(null);
  const [amount, setAmount] = useState('');
  const [details, setDetails] = useState<Record<string, string>>({});
  const [receipt, setReceipt] = useState<any>(null);
  const [employeeId, setEmployeeId] = useState('');
  const [receiptLimit] = useState(1000);
  const [submitting, setSubmitting] = useState(false);
  const [journeyCap, setJourneyCap] = useState('Sealing the envelope…');
  const [claimId, setClaimId] = useState('CLM-000000');
  const [openDateField, setOpenDateField] = useState<string | null>(null);
  const [facilityDisabled, setFacilityDisabled] = useState(false);

  useEffect(() => {
    (async () => {
      await configureAuthHeader();
      const userData = await AsyncStorage.getItem('user');
      if (userData) {
        const parsed = JSON.parse(userData);
        setEmployeeId(parsed.employee_id || '');
        try {
          const res = await axios.get(`${BACKEND_URL}/api/employee/${parsed.employee_id}`);
          setFacilityDisabled(res.data?.product_access?.reimbursement === false);
        } catch {
          setFacilityDisabled(parsed.product_access?.reimbursement === false);
        }
      }
    })();
  }, []);

  const activeFields = useMemo(() => (category ? FIELD_MAP[category.id] || [] : []), [category]);
  const amountNum = parseFloat(amount) || 0;
  const receiptRequired = amountNum > receiptLimit;

  const pickCategory = (c: (typeof CATEGORIES)[number]) => {
    if (c.redirect) {
      router.push(c.redirect as any);
      return;
    }
    setCategory(c);
    setDetails({});
  };

  const pickReceipt = async () => {
    const result = await DocumentPicker.getDocumentAsync({ type: ['image/*', 'application/pdf'], copyToCacheDirectory: true });
    if (!result.canceled) {
      const file = result.assets[0];
      setReceipt({ name: file.name, size: file.size || 0, mimeType: file.mimeType || '', uri: file.uri });
    }
  };

  const buildDescription = () => {
    const name = category?.name || 'Expense';
    const rows = activeFields
      .map((f) => ({ label: f.label, value: details[f.key]?.trim() }))
      .filter((r) => r.value)
      .map((r) => `${r.label}: ${r.value}`);
    return [name, ...rows].join('\n');
  };

  /* run journey + submit at step 5 */
  useEffect(() => {
    if (step !== 5) return;
    const captions = ['Sealing the envelope…', 'Handing over to your manager…', 'Fingers crossed 🤞…'];
    setJourneyCap(captions[0]);
    const t1 = setTimeout(() => setJourneyCap(captions[1]), uiDelay(800));
    const t2 = setTimeout(() => setJourneyCap(captions[2]), uiDelay(1700));
    let cancelled = false;
    setSubmitting(true);
    (async () => {
      try {
        const res = await axios.post(`${BACKEND_URL}/api/expenses/submit`, {
          employee_id: employeeId,
          category: category?.id,
          amount: amountNum,
          description: buildDescription(),
          details,
          receipt: receipt || {},
          expense_date: details.expense_date || '',
        });
        if (cancelled) return;
        const id = String(res.data?.expense?.id || res.data?.id || Date.now()).replace(/\D/g, '').slice(-6) || '000000';
        setClaimId(`CLM-${id}`);
      } catch (error: any) {
        if (cancelled) return;
        showAlert('Error', error.response?.data?.detail || 'Failed to submit expense');
        setStep(4);
      } finally {
        if (!cancelled) setSubmitting(false);
      }
    })();
    return () => {
      cancelled = true;
      clearTimeout(t1);
      clearTimeout(t2);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step]);

  // When the animation ends, move on as soon as the request has also finished.
  // (The old version polled a stale `submitting` value and could get stuck forever.)
  const [journeyDone, setJourneyDone] = useState(false);
  useEffect(() => {
    if (!journeyDone) return;
    if (step !== 5) {
      setJourneyDone(false);
      return;
    }
    if (!submitting) {
      setJourneyDone(false);
      setStep(6);
    }
  }, [journeyDone, submitting, step]);

  const onJourneyDone = () => {
    if (step === 5) setJourneyDone(true);
  };

  const step2Valid = () => {
    if (!category) return false;
    const missing = activeFields.find((f) => f.required && !details[f.key]?.trim());
    return !missing;
  };

  const step3Valid = () => {
    if (amountNum <= 0) return false;
    if (receiptRequired && !receipt) return false;
    return true;
  };

  const goNext = () => {
    if (step === 6) {
      router.replace('/expense-history');
      return;
    }
    setStep((s) => Math.min(6, s + 1));
  };
  const goBack = () => {
    if (step === 1) { router.back(); return; }
    if (step === 5) return;
    setStep((s) => Math.max(1, s - 1));
  };

  if (facilityDisabled) {
    return (
      <MobileSafeScreen style={{ backgroundColor: C.bg, flex: 1 }}>
        <View style={styles.head}>
          <TouchableOpacity style={styles.headBtn} onPress={() => router.back()}>
            <Ionicons name="chevron-back" size={18} color={C.inkDim} />
          </TouchableOpacity>
          <Text style={styles.headTitle}>Submit Expense</Text>
          <View style={styles.headBtn} />
        </View>
        <View style={{ padding: 22, alignItems: 'center', marginTop: 40 }}>
          <Text style={{ fontSize: 44 }}>🚫</Text>
          <Text style={[styles.title, { textAlign: 'center' }]}>Reimbursement disabled</Text>
          <Text style={{ color: C.inkFaint, textAlign: 'center' }}>Your company has this feature turned off.</Text>
        </View>
      </MobileSafeScreen>
    );
  }

  const hideFooter = step === 5;
  const nextDisabled =
    (step === 1 && !category) ||
    (step === 2 && !step2Valid()) ||
    (step === 3 && !step3Valid()) ||
    submitting;
  const nextLabel = step === 4 ? 'Submit claim' : step === 6 ? 'View history' : 'Continue';
  const progressPct = (step / 6) * 100;

  return (
    <MobileSafeScreen style={{ backgroundColor: C.bg, flex: 1 }}>
      <View style={styles.head}>
        <TouchableOpacity style={styles.headBtn} onPress={goBack} disabled={step === 5}>
          <Ionicons name="chevron-back" size={18} color={C.inkDim} />
        </TouchableOpacity>
        <View style={styles.headProgress}>
          <LinearGradient colors={[C.mint, C.teal700]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={[styles.headProgressFill, { width: `${progressPct}%` }]} />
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
        {/* STEP 1 — Category */}
        {step === 1 && (
          <View>
            <View style={styles.mascotRow}>
              <Mascot />
              <View style={styles.bubble}>
                <Text style={styles.bubbleText}>{category?.bubble || "What kind of claim today? 📝"}</Text>
              </View>
            </View>
            <Text style={styles.title}>What's the claim for?</Text>
            <View style={styles.catGrid}>
              {CATEGORIES.map((c) => (
                <TouchableOpacity
                  key={c.id}
                  onPress={() => pickCategory(c)}
                  style={[styles.catCard, category?.id === c.id && styles.catCardActive]}
                >
                  <Text style={styles.catEmoji}>{c.emoji}</Text>
                  <Text style={styles.catLabel}>{c.short}</Text>
                  {c.redirect && <Text style={styles.catBadge}>Special flow →</Text>}
                </TouchableOpacity>
              ))}
            </View>
          </View>
        )}

        {/* STEP 2 — Details (dynamic fields) */}
        {step === 2 && category && (
          <View>
            <View style={styles.mascotRow}>
              <Mascot mouth="wink" />
              <View style={styles.bubble}>
                <Text style={styles.bubbleText}>{category.line}</Text>
              </View>
            </View>
            <Text style={styles.title}>{category.name} details</Text>
            {activeFields.map((f) => (
              <View key={f.key}>
                <Text style={styles.fieldLabel}>
                  {f.label}{f.required ? '' : ' (optional)'}
                </Text>
                {f.date ? (
                  <>
                    <TouchableOpacity
                      style={styles.fieldBox}
                      onPress={() => setOpenDateField(openDateField === f.key ? null : f.key)}
                      activeOpacity={0.85}
                    >
                      <Ionicons name="calendar-outline" size={18} color={C.inkFaint} style={{ marginRight: 8 }} />
                      <Text style={[styles.input, { paddingVertical: 14, color: details[f.key] ? C.ink : C.inkFaint }]}>
                        {details[f.key] || f.placeholder}
                      </Text>
                      <Ionicons name={openDateField === f.key ? 'chevron-up' : 'chevron-down'} size={16} color={C.inkFaint} />
                    </TouchableOpacity>
                    {openDateField === f.key && (
                      <View style={styles.calendarBox}>
                        <Calendar
                          current={details[f.key] || new Date().toISOString().slice(0, 10)}
                          markedDates={details[f.key] ? { [details[f.key]]: { selected: true, selectedColor: C.mint, selectedTextColor: '#fff' } } : {}}
                          onDayPress={(day) => {
                            setDetails((cur) => ({ ...cur, [f.key]: day.dateString }));
                            setOpenDateField(null);
                          }}
                          theme={{ todayTextColor: C.teal700, arrowColor: C.teal700, selectedDayBackgroundColor: C.mint }}
                        />
                      </View>
                    )}
                  </>
                ) : (
                  <View style={styles.fieldBox}>
                    <TextInput
                      style={[styles.input, f.multiline && { minHeight: 80, paddingTop: 12 }]}
                      value={details[f.key] || ''}
                      onChangeText={(v) => setDetails((cur) => ({ ...cur, [f.key]: v }))}
                      placeholder={f.placeholder}
                      placeholderTextColor={C.inkFaint}
                      multiline={f.multiline}
                    />
                  </View>
                )}
              </View>
            ))}
          </View>
        )}

        {/* STEP 3 — Amount + Receipt */}
        {step === 3 && category && (
          <View>
            <View style={styles.mascotRow}>
              <Mascot mouth="flat" />
              <View style={styles.bubble}>
                <Text style={styles.bubbleText}>How much are we claiming? 💸</Text>
              </View>
            </View>
            <Text style={styles.title}>Amount & receipt</Text>
            <Text style={styles.fieldLabel}>Amount (Rs.)</Text>
            <View style={styles.fieldBox}>
              <Text style={styles.prefix}>Rs.</Text>
              <TextInput
                style={[styles.input, { marginLeft: 6 }]}
                value={amount}
                onChangeText={(v) => setAmount(v.replace(/[^\d.]/g, ''))}
                placeholder="0"
                placeholderTextColor={C.inkFaint}
                keyboardType="numeric"
              />
            </View>
            {receiptRequired && (
              <Text style={styles.warnHint}>⚠️ Receipt required for claims above {fmt(receiptLimit)}</Text>
            )}

            <Text style={[styles.fieldLabel, { marginTop: 14 }]}>Receipt {receiptRequired ? '(required)' : '(optional)'}</Text>
            <TouchableOpacity
              onPress={pickReceipt}
              activeOpacity={0.85}
              style={[styles.dropZone, receipt && styles.dropZoneDone]}
            >
              <Text style={{ fontSize: 36 }}>{receipt ? '✅' : '📎'}</Text>
              <Text style={styles.dropText}>{receipt ? receipt.name : 'Tap to attach receipt'}</Text>
              <Text style={styles.dropSub}>PDF, JPG, PNG</Text>
            </TouchableOpacity>
          </View>
        )}

        {/* STEP 4 — Review */}
        {step === 4 && category && (
          <View>
            <View style={styles.mascotRow}>
              <Mascot mouth="smile" />
              <View style={styles.bubble}>
                <Text style={styles.bubbleText}>Let's lock it in and send it up 🚀</Text>
              </View>
            </View>
            <Text style={styles.title}>Review your claim</Text>
            <View style={styles.reviewCard}>
              <View style={styles.reviewRow}>
                <Text style={styles.reviewKey}>Category</Text>
                <Text style={styles.reviewValue}>{category.emoji} {category.name}</Text>
              </View>
              {activeFields.filter((f) => details[f.key]).map((f) => (
                <View key={f.key} style={styles.reviewRow}>
                  <Text style={styles.reviewKey}>{f.label}</Text>
                  <Text style={styles.reviewValue} numberOfLines={2}>{details[f.key]}</Text>
                </View>
              ))}
              <View style={styles.reviewRow}>
                <Text style={styles.reviewKey}>Receipt</Text>
                <Text style={styles.reviewValue}>{receipt ? '✓ Attached' : '—'}</Text>
              </View>
              <View style={[styles.reviewRow, styles.reviewRowLast]}>
                <Text style={styles.reviewKey}>Amount claimed</Text>
                <Text style={styles.reviewValueHi}>{fmt(amountNum)}</Text>
              </View>
            </View>
          </View>
        )}

        {/* STEP 5 — Journey */}
        {step === 5 && category && (
          <View>
            <Text style={[styles.title, { textAlign: 'center' }]}>Sending your {category.name.toLowerCase()} claim…</Text>
            <Journey runner={category.runner} onDone={onJourneyDone} />
            <Text style={styles.journeyCaption}>{journeyCap}</Text>
            {submitting && <ActivityIndicator color={C.mint} style={{ marginTop: 16 }} />}
          </View>
        )}

        {/* STEP 6 — Success */}
        {step === 6 && category && (
          <View style={{ position: 'relative', paddingTop: 8 }}>
            <View style={{ position: 'absolute', top: 0, left: 0, right: 0, height: 420 }}>
              <Confetti />
            </View>
            <View style={styles.successBadge}>
              <LinearGradient colors={[C.mint, C.teal700]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
              <Ionicons name="checkmark" size={34} color="#fff" />
            </View>
            <Text style={[styles.title, { textAlign: 'center' }]}>Claim submitted!</Text>
            <View style={styles.mascotRow}>
              <Mascot mouth="big" />
              <View style={styles.bubble}>
                <Text style={styles.bubbleText}>Now we wait for the boss 👔 — go grab a coffee ☕</Text>
              </View>
            </View>
            <View style={styles.appnoBox}>
              <Text style={styles.appnoLabel}>Claim number</Text>
              <Text style={styles.appnoValue}>{claimId}</Text>
            </View>
            <Text style={styles.successSub}>You'll get a notification when your manager reviews it</Text>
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
              {submitting ? <ActivityIndicator color="#fff" /> : <Text style={styles.nextText}>{nextLabel}</Text>}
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
  headTitle: { flex: 1, textAlign: 'center', fontSize: 15, fontWeight: '700', color: C.teal900 },
  headProgress: { flex: 1, height: 6, borderRadius: 100, backgroundColor: C.line, overflow: 'hidden' },
  headProgressFill: { height: '100%', borderRadius: 100 },

  body: { flex: 1, paddingHorizontal: 22 },

  mascotRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 4 },
  bubble: { backgroundColor: C.card, borderWidth: 1, borderColor: C.line, borderRadius: 14, borderTopLeftRadius: 4, paddingHorizontal: 13, paddingVertical: 9, flexShrink: 1 },
  bubbleText: { fontSize: 12.5, color: C.ink, fontWeight: '500' },

  title: { fontSize: 19, fontWeight: '700', color: C.teal900, marginTop: 14, marginBottom: 18, lineHeight: 25 },

  /* categories */
  catGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  catCard: {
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
  catCardActive: { borderColor: C.mint, backgroundColor: C.mintLight },
  catEmoji: { fontSize: 24 },
  catLabel: { fontSize: 11, fontWeight: '700', color: C.inkDim, textAlign: 'center' },
  catBadge: { fontSize: 9, color: C.teal700, fontWeight: '700', marginTop: 2 },

  /* fields */
  fieldLabel: { fontSize: 12, color: C.inkDim, fontWeight: '600', marginBottom: 6, marginTop: 8 },
  fieldBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: C.card,
    borderWidth: 1.5,
    borderColor: C.line,
    borderRadius: 14,
    paddingHorizontal: 15,
    marginBottom: 4,
  },
  input: { flex: 1, paddingVertical: 13, fontSize: 14.5, color: C.ink },
  prefix: { fontSize: 14, color: C.inkDim, fontWeight: '600', paddingRight: 9, borderRightWidth: 1, borderRightColor: C.line },
  warnHint: { color: '#a6741f', fontSize: 11.5, marginTop: 4, marginLeft: 2 },
  calendarBox: { borderWidth: 1, borderColor: C.line, borderRadius: 14, overflow: 'hidden', marginTop: 6, marginBottom: 6 },

  /* dropzone */
  dropZone: {
    borderWidth: 2,
    borderStyle: 'dashed',
    borderColor: C.mint,
    borderRadius: 18,
    backgroundColor: C.mintLight,
    paddingVertical: 26,
    alignItems: 'center',
    marginTop: 6,
  },
  dropZoneDone: { borderStyle: 'solid' },
  dropText: { fontSize: 13, color: C.ink, fontWeight: '600', marginTop: 8 },
  dropSub: { fontSize: 11, color: C.inkFaint, marginTop: 4 },

  /* review */
  reviewCard: { backgroundColor: C.card, borderWidth: 1, borderColor: C.line, borderRadius: 16, paddingHorizontal: 16 },
  reviewRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: C.line, gap: 12 },
  reviewRowLast: { borderBottomWidth: 0 },
  reviewKey: { fontSize: 12.5, color: C.inkDim, flex: 0.4 },
  reviewValue: { fontSize: 13, color: C.ink, fontWeight: '700', flex: 0.6, textAlign: 'right' },
  reviewValueHi: { fontSize: 15, color: C.teal700, fontWeight: '700', flex: 0.6, textAlign: 'right' },

  /* journey */
  journey: { position: 'relative', height: 120, marginTop: 40 },
  journeyTrack: { position: 'absolute', top: '50%', left: 0, right: 0, height: 3, backgroundColor: C.line, borderRadius: 100, marginTop: -1.5 },
  journeyStop: { position: 'absolute', top: '50%', marginTop: -30, marginLeft: -17, alignItems: 'center', gap: 6 },
  journeyStopBadge: { width: 34, height: 34, borderRadius: 17, backgroundColor: C.card, borderWidth: 1.5, borderColor: C.line, alignItems: 'center', justifyContent: 'center' },
  journeyStopLabel: { fontSize: 10, color: C.inkFaint, fontWeight: '600' },
  journeyRunner: { position: 'absolute', top: '50%', marginTop: -14, fontSize: 28 },
  journeyCaption: { textAlign: 'center', fontSize: 13, color: C.inkDim, marginTop: 26, fontWeight: '500' },

  /* success */
  successBadge: { width: 64, height: 64, borderRadius: 32, alignSelf: 'center', marginTop: 20, alignItems: 'center', justifyContent: 'center', overflow: 'hidden', shadowColor: C.teal700, shadowOpacity: 0.3, shadowRadius: 12, shadowOffset: { width: 0, height: 8 }, elevation: 6 },
  appnoBox: { backgroundColor: C.card, borderWidth: 1.5, borderColor: C.mint, borderStyle: 'dashed', borderRadius: 14, padding: 14, marginTop: 22, alignItems: 'center' },
  appnoLabel: { fontSize: 11, color: C.inkFaint, fontWeight: '600' },
  appnoValue: { fontSize: 19, fontWeight: '700', color: C.teal900, marginTop: 4, letterSpacing: 0.5 },
  successSub: { textAlign: 'center', fontSize: 12, color: C.inkFaint, marginTop: 14 },

  /* footer */
  footer: { paddingHorizontal: 22, paddingVertical: 16, backgroundColor: C.bg },
  nextWrap: { borderRadius: 14, overflow: 'hidden', shadowColor: C.teal700, shadowOpacity: 0.2, shadowRadius: 14, shadowOffset: { width: 0, height: 10 }, elevation: 4 },
  nextBtn: { paddingVertical: 15, alignItems: 'center', justifyContent: 'center', borderRadius: 14 },
  nextText: { color: '#fff', fontSize: 15, fontWeight: '700' },
});
