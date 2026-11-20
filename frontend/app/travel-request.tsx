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

type ItemType = 'flight' | 'hotel' | 'meals' | 'local' | 'other';

interface TripItem {
  id: string;
  type: ItemType;
  amount: string;
  note: string;
}

const ITEM_TYPES: Array<{ id: ItemType; label: string; emoji: string }> = [
  { id: 'flight', label: 'Flight / Train', emoji: '✈️' },
  { id: 'hotel', label: 'Hotel', emoji: '🏨' },
  { id: 'meals', label: 'Meals', emoji: '🍽️' },
  { id: 'local', label: 'Local transport', emoji: '🚕' },
  { id: 'other', label: 'Other', emoji: '📦' },
];

const INTERCITY_MODES = [
  { key: 'flight', label: 'Flight', emoji: '✈️' },
  { key: 'train', label: 'Train', emoji: '🚂' },
  { key: 'bus', label: 'Bus', emoji: '🚌' },
  { key: 'car', label: 'Own car', emoji: '🚗' },
];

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

/* ---------- ✈️ Flight journey ---------- */
function FlightJourney({ onDone }: { onDone: () => void }) {
  const anim = useRef(new Animated.Value(0)).current;
  const cloud1 = useRef(new Animated.Value(0)).current;
  const cloud2 = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.timing(anim, { toValue: 1, duration: 3000, easing: Easing.linear, useNativeDriver: false }).start(() => onDone());
    Animated.loop(Animated.timing(cloud1, { toValue: 1, duration: 3000, easing: Easing.linear, useNativeDriver: false })).start();
    Animated.loop(Animated.timing(cloud2, { toValue: 1, duration: 4200, easing: Easing.linear, useNativeDriver: false })).start();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const left = anim.interpolate({ inputRange: [0, 1], outputRange: ['2%', '92%'] });
  const top = anim.interpolate({ inputRange: [0, 0.5, 1], outputRange: ['70%', '20%', '30%'] });
  const cloud1Left = cloud1.interpolate({ inputRange: [0, 1], outputRange: ['100%', '-20%'] });
  const cloud2Left = cloud2.interpolate({ inputRange: [0, 1], outputRange: ['110%', '-20%'] });
  return (
    <View style={styles.flightScene}>
      <Animated.Text style={[styles.cloud, { left: cloud1Left, top: '15%' } as any]}>☁️</Animated.Text>
      <Animated.Text style={[styles.cloud, { left: cloud2Left, top: '55%', fontSize: 22 } as any]}>☁️</Animated.Text>
      <Animated.Text style={[styles.flightRunner, { left, top } as any]}>✈️</Animated.Text>
      <View style={styles.airport}>
        <Text style={{ fontSize: 28 }}>🛫</Text>
        <Text style={styles.airportLabel}>Origin</Text>
      </View>
      <View style={[styles.airport, styles.airportRight]}>
        <Text style={{ fontSize: 28 }}>🛬</Text>
        <Text style={styles.airportLabel}>Destination</Text>
      </View>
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
export default function TravelRequest() {
  const [step, setStep] = useState(1);
  const [employeeId, setEmployeeId] = useState('');

  // Trip
  const [tripTitle, setTripTitle] = useState('');
  const [fromCity, setFromCity] = useState('');
  const [toCity, setToCity] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [dateTarget, setDateTarget] = useState<'start' | 'end' | null>(null);
  const [purpose, setPurpose] = useState('');
  const [intercityMode, setIntercityMode] = useState<string | null>(null);

  // Items
  const [items, setItems] = useState<TripItem[]>([]);
  const [addingType, setAddingType] = useState<ItemType>('hotel');
  const [addAmount, setAddAmount] = useState('');
  const [addNote, setAddNote] = useState('');

  // Receipt + submission
  const [receipt, setReceipt] = useState<any>(null);
  const [submitting, setSubmitting] = useState(false);
  const [claimId, setClaimId] = useState('TRV-000000');
  const [journeyCap, setJourneyCap] = useState('Boarding your claim…');

  useEffect(() => {
    (async () => {
      await configureAuthHeader();
      const userData = await AsyncStorage.getItem('user');
      if (userData) {
        const parsed = JSON.parse(userData);
        setEmployeeId(parsed.employee_id || '');
      }
    })();
  }, []);

  const totalAmount = useMemo(
    () => items.reduce((sum, item) => sum + (parseFloat(item.amount) || 0), 0),
    [items]
  );

  const addItem = () => {
    const amt = parseFloat(addAmount);
    if (isNaN(amt) || amt <= 0) {
      showAlert('Amount required', 'Enter a valid amount for this expense');
      return;
    }
    const newItem: TripItem = {
      id: String(Date.now()),
      type: addingType,
      amount: addAmount,
      note: addNote.trim(),
    };
    setItems((cur) => [...cur, newItem]);
    setAddAmount('');
    setAddNote('');
  };

  const removeItem = (id: string) => {
    setItems((cur) => cur.filter((i) => i.id !== id));
  };

  const pickReceipt = async () => {
    const result = await DocumentPicker.getDocumentAsync({ type: ['image/*', 'application/pdf'], copyToCacheDirectory: true });
    if (!result.canceled) {
      const file = result.assets[0];
      setReceipt({ name: file.name, size: file.size || 0, mimeType: file.mimeType || '', uri: file.uri });
    }
  };

  const buildDescription = () => {
    const lines = [
      `OUTSTATION TRAVEL: ${tripTitle || 'Business trip'}`,
      `Route: ${fromCity} -> ${toCity}`,
      `Dates: ${startDate} to ${endDate}`,
      `Intercity mode: ${intercityMode || '—'}`,
      `Purpose: ${purpose}`,
      '',
      'EXPENSE BREAKDOWN:',
    ];
    items.forEach((it, i) => {
      const meta = ITEM_TYPES.find((t) => t.id === it.type);
      lines.push(`${i + 1}. ${meta?.label} - ${fmt(parseFloat(it.amount) || 0)}${it.note ? ` (${it.note})` : ''}`);
    });
    lines.push('', `TOTAL: ${fmt(totalAmount)}`);
    return lines.join('\n');
  };

  /* journey + submit at step 6 */
  useEffect(() => {
    if (step !== 6) return;
    const caps = ['Boarding your claim…', 'Taking off ✈️…', 'Landing on your manager\'s desk…'];
    setJourneyCap(caps[0]);
    const t1 = setTimeout(() => setJourneyCap(caps[1]), 900);
    const t2 = setTimeout(() => setJourneyCap(caps[2]), 1900);
    let cancelled = false;
    setSubmitting(true);
    (async () => {
      try {
        const res = await axios.post(`${BACKEND_URL}/api/expenses/submit`, {
          employee_id: employeeId,
          category: 'travel',
          amount: totalAmount,
          description: buildDescription(),
          details: {
            trip: { title: tripTitle, fromCity, toCity, startDate, endDate, purpose, intercityMode },
            items,
          },
          receipt: receipt || {},
          expense_date: startDate,
        });
        if (cancelled) return;
        const id = String(res.data?.expense?.id || res.data?.id || Date.now()).replace(/\D/g, '').slice(-6) || '000000';
        setClaimId(`TRV-${id}`);
      } catch (error: any) {
        if (cancelled) return;
        showAlert('Error', error.response?.data?.detail || 'Submission failed. Please try again.');
        setStep(5);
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

  const onJourneyDone = () => {
    if (step === 6) {
      if (submitting) {
        const check = setInterval(() => {
          if (!submitting) {
            clearInterval(check);
            setStep(7);
          }
        }, 200);
      } else {
        setStep(7);
      }
    }
  };

  const step1Valid = fromCity.trim() && toCity.trim() && startDate && endDate && !!intercityMode;
  const step2Valid = purpose.trim().length > 3;
  const step3Valid = items.length > 0;

  const goNext = () => {
    if (step === 7) { router.replace('/expense-history'); return; }
    setStep((s) => Math.min(7, s + 1));
  };
  const goBack = () => {
    if (step === 1) { router.back(); return; }
    if (step === 6) return;
    setStep((s) => Math.max(1, s - 1));
  };

  const hideFooter = step === 6;
  const nextDisabled =
    (step === 1 && !step1Valid) ||
    (step === 2 && !step2Valid) ||
    (step === 3 && !step3Valid) ||
    submitting;
  const nextLabel = step === 5 ? 'Submit claim' : step === 7 ? 'View history' : 'Continue';
  const progressPct = (step / 7) * 100;

  return (
    <MobileSafeScreen style={{ backgroundColor: C.bg, flex: 1 }}>
      <View style={styles.head}>
        <TouchableOpacity style={styles.headBtn} onPress={goBack} disabled={step === 6}>
          <Ionicons name="chevron-back" size={18} color={C.inkDim} />
        </TouchableOpacity>
        <View style={styles.headProgress}>
          <LinearGradient colors={[C.mint, C.teal700]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={[styles.headProgressFill, { width: `${progressPct}%` }]} />
        </View>
        {step !== 6 ? (
          <TouchableOpacity style={styles.headBtn} onPress={() => router.back()}>
            <Ionicons name="close" size={18} color={C.inkDim} />
          </TouchableOpacity>
        ) : (
          <View style={styles.headBtn} />
        )}
      </View>

      <ScrollView style={styles.body} contentContainerStyle={{ paddingBottom: 40 }} keyboardShouldPersistTaps="handled">
        {/* STEP 1 — Trip route + dates + intercity mode */}
        {step === 1 && (
          <View>
            <View style={styles.mascotRow}>
              <Mascot />
              <View style={styles.bubble}>
                <Text style={styles.bubbleText}>Where are we jet-setting? ✈️</Text>
              </View>
            </View>
            <Text style={styles.title}>Trip details</Text>
            <Text style={styles.fieldLabel}>Trip title (optional)</Text>
            <View style={styles.fieldBox}>
              <TextInput style={styles.input} value={tripTitle} onChangeText={setTripTitle} placeholder="e.g. Delhi client visit" placeholderTextColor={C.inkFaint} />
            </View>

            <View style={{ flexDirection: 'row', gap: 10, marginTop: 8 }}>
              <View style={{ flex: 1 }}>
                <Text style={styles.fieldLabel}>From city</Text>
                <View style={styles.fieldBox}>
                  <TextInput style={styles.input} value={fromCity} onChangeText={setFromCity} placeholder="Origin" placeholderTextColor={C.inkFaint} />
                </View>
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.fieldLabel}>To city</Text>
                <View style={styles.fieldBox}>
                  <TextInput style={styles.input} value={toCity} onChangeText={setToCity} placeholder="Destination" placeholderTextColor={C.inkFaint} />
                </View>
              </View>
            </View>

            <View style={{ flexDirection: 'row', gap: 10, marginTop: 8 }}>
              <View style={{ flex: 1 }}>
                <Text style={styles.fieldLabel}>Start date</Text>
                <TouchableOpacity style={styles.fieldBox} onPress={() => setDateTarget(dateTarget === 'start' ? null : 'start')}>
                  <Ionicons name="calendar-outline" size={16} color={C.inkFaint} style={{ marginRight: 6 }} />
                  <Text style={[styles.input, { paddingVertical: 14, color: startDate ? C.ink : C.inkFaint }]}>{startDate || 'Select'}</Text>
                </TouchableOpacity>
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.fieldLabel}>End date</Text>
                <TouchableOpacity style={styles.fieldBox} onPress={() => setDateTarget(dateTarget === 'end' ? null : 'end')}>
                  <Ionicons name="calendar-outline" size={16} color={C.inkFaint} style={{ marginRight: 6 }} />
                  <Text style={[styles.input, { paddingVertical: 14, color: endDate ? C.ink : C.inkFaint }]}>{endDate || 'Select'}</Text>
                </TouchableOpacity>
              </View>
            </View>
            {dateTarget && (
              <View style={styles.calendarBox}>
                <Calendar
                  current={(dateTarget === 'start' ? startDate : endDate) || new Date().toISOString().slice(0, 10)}
                  markedDates={{
                    ...(startDate ? { [startDate]: { selected: true, selectedColor: C.mint, selectedTextColor: '#fff' } } : {}),
                    ...(endDate ? { [endDate]: { selected: true, selectedColor: C.teal700, selectedTextColor: '#fff' } } : {}),
                  }}
                  onDayPress={(day) => {
                    if (dateTarget === 'start') setStartDate(day.dateString);
                    else setEndDate(day.dateString);
                    setDateTarget(null);
                  }}
                  theme={{ todayTextColor: C.teal700, arrowColor: C.teal700, selectedDayBackgroundColor: C.mint }}
                />
              </View>
            )}

            <Text style={[styles.fieldLabel, { marginTop: 14 }]}>Intercity mode</Text>
            <View style={styles.chipRow}>
              {INTERCITY_MODES.map((m) => (
                <TouchableOpacity
                  key={m.key}
                  onPress={() => setIntercityMode(m.key)}
                  style={[styles.chip, intercityMode === m.key && styles.chipActive]}
                >
                  <Text style={[styles.chipText, intercityMode === m.key && styles.chipTextActive]}>
                    {m.emoji} {m.label}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
          </View>
        )}

        {/* STEP 2 — Purpose */}
        {step === 2 && (
          <View>
            <View style={styles.mascotRow}>
              <Mascot mouth="wink" />
              <View style={styles.bubble}>
                <Text style={styles.bubbleText}>Why this trip? Give me the pitch 🎤</Text>
              </View>
            </View>
            <Text style={styles.title}>Purpose of travel</Text>
            <Text style={styles.fieldLabel}>What did you do there?</Text>
            <View style={styles.fieldBox}>
              <TextInput
                style={[styles.input, { minHeight: 100, paddingTop: 12 }]}
                value={purpose}
                onChangeText={setPurpose}
                placeholder="Client meetings, conference, site visit, etc."
                placeholderTextColor={C.inkFaint}
                multiline
              />
            </View>
          </View>
        )}

        {/* STEP 3 — Add expense items */}
        {step === 3 && (
          <View>
            <View style={styles.mascotRow}>
              <Mascot mouth="flat" />
              <View style={styles.bubble}>
                <Text style={styles.bubbleText}>Break it down — hotel, meals, taxis 🧾</Text>
              </View>
            </View>
            <Text style={styles.title}>Expense breakdown</Text>
            <Text style={styles.fieldLabel}>Add an item</Text>
            <View style={styles.chipRow}>
              {ITEM_TYPES.map((t) => (
                <TouchableOpacity
                  key={t.id}
                  onPress={() => setAddingType(t.id)}
                  style={[styles.chip, addingType === t.id && styles.chipActive]}
                >
                  <Text style={[styles.chipText, addingType === t.id && styles.chipTextActive]}>{t.emoji} {t.label}</Text>
                </TouchableOpacity>
              ))}
            </View>
            <View style={{ flexDirection: 'row', gap: 10, marginTop: 10 }}>
              <View style={[styles.fieldBox, { flex: 0.4 }]}>
                <Text style={styles.prefix}>Rs.</Text>
                <TextInput style={[styles.input, { marginLeft: 6 }]} value={addAmount} onChangeText={(v) => setAddAmount(v.replace(/[^\d.]/g, ''))} placeholder="0" placeholderTextColor={C.inkFaint} keyboardType="numeric" />
              </View>
              <View style={[styles.fieldBox, { flex: 0.6 }]}>
                <TextInput style={styles.input} value={addNote} onChangeText={setAddNote} placeholder="Note (optional)" placeholderTextColor={C.inkFaint} />
              </View>
            </View>
            <TouchableOpacity onPress={addItem} activeOpacity={0.9} style={{ marginTop: 12 }}>
              <LinearGradient colors={[C.mint, C.teal700]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.addItemBtn}>
                <Ionicons name="add" size={18} color="#fff" />
                <Text style={styles.addItemText}>Add item</Text>
              </LinearGradient>
            </TouchableOpacity>

            {items.length > 0 && (
              <View style={{ marginTop: 18 }}>
                <Text style={styles.subHeader}>Added ({items.length})</Text>
                <View style={{ gap: 8 }}>
                  {items.map((it) => {
                    const meta = ITEM_TYPES.find((t) => t.id === it.type);
                    return (
                      <View key={it.id} style={styles.itemCard}>
                        <View style={styles.itemIcon}>
                          <Text style={{ fontSize: 18 }}>{meta?.emoji}</Text>
                        </View>
                        <View style={{ flex: 1, minWidth: 0 }}>
                          <Text style={styles.itemTitle}>{meta?.label}</Text>
                          {!!it.note && <Text style={styles.itemNote} numberOfLines={1}>{it.note}</Text>}
                        </View>
                        <Text style={styles.itemAmt}>{fmt(parseFloat(it.amount) || 0)}</Text>
                        <TouchableOpacity onPress={() => removeItem(it.id)} style={{ padding: 4 }}>
                          <Ionicons name="trash-outline" size={16} color="#B3483F" />
                        </TouchableOpacity>
                      </View>
                    );
                  })}
                </View>
                <View style={styles.totalRow}>
                  <Text style={styles.totalLabel}>Total</Text>
                  <Text style={styles.totalValue}>{fmt(totalAmount)}</Text>
                </View>
              </View>
            )}
          </View>
        )}

        {/* STEP 4 — Receipt */}
        {step === 4 && (
          <View>
            <View style={styles.mascotRow}>
              <Mascot mouth="wink" />
              <View style={styles.bubble}>
                <Text style={styles.bubbleText}>Attach a receipt if you have one 📎</Text>
              </View>
            </View>
            <Text style={styles.title}>Attach receipt (optional)</Text>
            <TouchableOpacity onPress={pickReceipt} activeOpacity={0.85} style={[styles.dropZone, receipt && styles.dropZoneDone]}>
              <Text style={{ fontSize: 36 }}>{receipt ? '✅' : '🧾'}</Text>
              <Text style={styles.dropText}>{receipt ? receipt.name : 'Tap to attach receipt'}</Text>
              <Text style={styles.dropSub}>PDF, JPG, PNG</Text>
            </TouchableOpacity>
            <Text style={styles.hint}>You can also attach receipts later from expense history.</Text>
          </View>
        )}

        {/* STEP 5 — Review */}
        {step === 5 && (
          <View>
            <View style={styles.mascotRow}>
              <Mascot mouth="smile" />
              <View style={styles.bubble}>
                <Text style={styles.bubbleText}>All packed, ready for takeoff? 🚀</Text>
              </View>
            </View>
            <Text style={styles.title}>Review your trip</Text>
            <View style={styles.reviewCard}>
              <View style={styles.reviewRow}>
                <Text style={styles.reviewKey}>Trip</Text>
                <Text style={styles.reviewValue}>{tripTitle || 'Business trip'}</Text>
              </View>
              <View style={styles.reviewRow}>
                <Text style={styles.reviewKey}>Route</Text>
                <Text style={styles.reviewValue}>{fromCity} → {toCity}</Text>
              </View>
              <View style={styles.reviewRow}>
                <Text style={styles.reviewKey}>Dates</Text>
                <Text style={styles.reviewValue}>{startDate} → {endDate}</Text>
              </View>
              <View style={styles.reviewRow}>
                <Text style={styles.reviewKey}>Mode</Text>
                <Text style={styles.reviewValue}>{INTERCITY_MODES.find((m) => m.key === intercityMode)?.emoji} {INTERCITY_MODES.find((m) => m.key === intercityMode)?.label}</Text>
              </View>
              <View style={styles.reviewRow}>
                <Text style={styles.reviewKey}>Purpose</Text>
                <Text style={styles.reviewValue} numberOfLines={3}>{purpose}</Text>
              </View>
              <View style={styles.reviewRow}>
                <Text style={styles.reviewKey}>Items</Text>
                <Text style={styles.reviewValue}>{items.length}</Text>
              </View>
              <View style={styles.reviewRow}>
                <Text style={styles.reviewKey}>Receipt</Text>
                <Text style={styles.reviewValue}>{receipt ? '✓ Attached' : '—'}</Text>
              </View>
              <View style={[styles.reviewRow, styles.reviewRowLast]}>
                <Text style={styles.reviewKey}>Total claimed</Text>
                <Text style={styles.reviewValueHi}>{fmt(totalAmount)}</Text>
              </View>
            </View>
          </View>
        )}

        {/* STEP 6 — Flight journey */}
        {step === 6 && (
          <View>
            <Text style={[styles.title, { textAlign: 'center' }]}>Sending your trip claim…</Text>
            <FlightJourney onDone={onJourneyDone} />
            <Text style={styles.journeyCaption}>{journeyCap}</Text>
            {submitting && <ActivityIndicator color={C.mint} style={{ marginTop: 16 }} />}
          </View>
        )}

        {/* STEP 7 — Success */}
        {step === 7 && (
          <View style={{ position: 'relative', paddingTop: 8 }}>
            <View style={{ position: 'absolute', top: 0, left: 0, right: 0, height: 420 }}>
              <Confetti />
            </View>
            <View style={styles.successBadge}>
              <LinearGradient colors={[C.mint, C.teal700]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
              <Ionicons name="checkmark" size={34} color="#fff" />
            </View>
            <Text style={[styles.title, { textAlign: 'center' }]}>Trip claim submitted!</Text>
            <View style={styles.mascotRow}>
              <Mascot mouth="big" />
              <View style={styles.bubble}>
                <Text style={styles.bubbleText}>Bags unpacked, receipts filed — nice work ✨</Text>
              </View>
            </View>
            <View style={styles.appnoBox}>
              <Text style={styles.appnoLabel}>Claim number</Text>
              <Text style={styles.appnoValue}>{claimId}</Text>
            </View>
            <Text style={styles.successSub}>You'll get a notification when your manager reviews it</Text>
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
  head: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingTop: 12, paddingBottom: 8 },
  headBtn: { width: 32, height: 32, borderRadius: 10, backgroundColor: C.card, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: C.line },
  headProgress: { flex: 1, height: 6, borderRadius: 100, backgroundColor: C.line, overflow: 'hidden' },
  headProgressFill: { height: '100%', borderRadius: 100 },

  body: { flex: 1, paddingHorizontal: 22 },
  mascotRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 4 },
  bubble: { backgroundColor: C.card, borderWidth: 1, borderColor: C.line, borderRadius: 14, borderTopLeftRadius: 4, paddingHorizontal: 13, paddingVertical: 9, flexShrink: 1 },
  bubbleText: { fontSize: 12.5, color: C.ink, fontWeight: '500' },
  title: { fontSize: 19, fontWeight: '700', color: C.teal900, marginTop: 14, marginBottom: 18, lineHeight: 25 },

  fieldLabel: { fontSize: 12, color: C.inkDim, fontWeight: '600', marginBottom: 6, marginTop: 4 },
  fieldBox: { flexDirection: 'row', alignItems: 'center', backgroundColor: C.card, borderWidth: 1.5, borderColor: C.line, borderRadius: 14, paddingHorizontal: 15 },
  input: { flex: 1, paddingVertical: 13, fontSize: 14.5, color: C.ink },
  prefix: { fontSize: 14, color: C.inkDim, fontWeight: '600', paddingRight: 9, borderRightWidth: 1, borderRightColor: C.line },
  hint: { fontSize: 11, color: C.inkFaint, marginTop: 6, fontWeight: '500' },

  calendarBox: { borderWidth: 1, borderColor: C.line, borderRadius: 14, overflow: 'hidden', marginTop: 10 },

  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 4 },
  chip: { paddingVertical: 10, paddingHorizontal: 14, borderRadius: 100, borderWidth: 1.5, borderColor: C.line, backgroundColor: C.card },
  chipActive: { borderColor: C.mint, backgroundColor: C.mintLight },
  chipText: { fontSize: 12.5, color: C.ink, fontWeight: '600' },
  chipTextActive: { color: C.teal900 },

  addItemBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 12, borderRadius: 14 },
  addItemText: { color: '#fff', fontSize: 14, fontWeight: '700' },

  subHeader: { fontSize: 13, color: C.inkDim, fontWeight: '700', marginBottom: 10 },
  itemCard: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: C.card, borderWidth: 1, borderColor: C.line, borderRadius: 14, padding: 12 },
  itemIcon: { width: 36, height: 36, borderRadius: 10, backgroundColor: C.mintLight, alignItems: 'center', justifyContent: 'center' },
  itemTitle: { fontSize: 13, fontWeight: '700', color: C.ink },
  itemNote: { fontSize: 11, color: C.inkFaint, marginTop: 2 },
  itemAmt: { fontSize: 13, color: C.teal700, fontWeight: '700', marginRight: 6 },

  totalRow: { flexDirection: 'row', justifyContent: 'space-between', backgroundColor: C.mintLight, borderRadius: 14, paddingVertical: 12, paddingHorizontal: 14, marginTop: 12 },
  totalLabel: { fontSize: 13, color: C.teal900, fontWeight: '700' },
  totalValue: { fontSize: 16, fontWeight: '700', color: C.teal900 },

  dropZone: { borderWidth: 2, borderStyle: 'dashed', borderColor: C.mint, borderRadius: 18, backgroundColor: C.mintLight, paddingVertical: 26, alignItems: 'center', marginTop: 6 },
  dropZoneDone: { borderStyle: 'solid' },
  dropText: { fontSize: 13, color: C.ink, fontWeight: '600', marginTop: 8 },
  dropSub: { fontSize: 11, color: C.inkFaint, marginTop: 4 },

  reviewCard: { backgroundColor: C.card, borderWidth: 1, borderColor: C.line, borderRadius: 16, paddingHorizontal: 16 },
  reviewRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: C.line, gap: 12 },
  reviewRowLast: { borderBottomWidth: 0 },
  reviewKey: { fontSize: 12.5, color: C.inkDim, flex: 0.4 },
  reviewValue: { fontSize: 13, color: C.ink, fontWeight: '700', flex: 0.6, textAlign: 'right' },
  reviewValueHi: { fontSize: 15, color: C.teal700, fontWeight: '700', flex: 0.6, textAlign: 'right' },

  /* flight scene */
  flightScene: {
    position: 'relative',
    height: 160,
    marginTop: 30,
    borderWidth: 1,
    borderColor: C.line,
    borderRadius: 18,
    backgroundColor: C.mintLight,
    overflow: 'hidden',
  },
  flightRunner: { position: 'absolute', fontSize: 36 },
  cloud: { position: 'absolute', fontSize: 24 },
  airport: { position: 'absolute', bottom: 8, left: 12, alignItems: 'center' },
  airportRight: { left: undefined, right: 12 },
  airportLabel: { fontSize: 10, color: C.inkDim, fontWeight: '600', marginTop: 2 },
  journeyCaption: { textAlign: 'center', fontSize: 13, color: C.inkDim, marginTop: 26, fontWeight: '500' },

  successBadge: { width: 64, height: 64, borderRadius: 32, alignSelf: 'center', marginTop: 20, alignItems: 'center', justifyContent: 'center', overflow: 'hidden', shadowColor: C.teal700, shadowOpacity: 0.3, shadowRadius: 12, shadowOffset: { width: 0, height: 8 }, elevation: 6 },
  appnoBox: { backgroundColor: C.card, borderWidth: 1.5, borderColor: C.mint, borderStyle: 'dashed', borderRadius: 14, padding: 14, marginTop: 22, alignItems: 'center' },
  appnoLabel: { fontSize: 11, color: C.inkFaint, fontWeight: '600' },
  appnoValue: { fontSize: 19, fontWeight: '700', color: C.teal900, marginTop: 4, letterSpacing: 0.5 },
  successSub: { textAlign: 'center', fontSize: 12, color: C.inkFaint, marginTop: 14 },

  footer: { paddingHorizontal: 22, paddingVertical: 16, backgroundColor: C.bg },
  nextWrap: { borderRadius: 14, overflow: 'hidden', shadowColor: C.teal700, shadowOpacity: 0.2, shadowRadius: 14, shadowOffset: { width: 0, height: 10 }, elevation: 4 },
  nextBtn: { paddingVertical: 15, alignItems: 'center', justifyContent: 'center', borderRadius: 14 },
  nextText: { color: '#fff', fontSize: 15, fontWeight: '700' },
});