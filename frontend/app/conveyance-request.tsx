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

const MODES = [
  { key: 'cab', label: 'Cab / Taxi', emoji: '🚕' },
  { key: 'auto', label: 'Auto rickshaw', emoji: '🛺' },
  { key: 'bike', label: 'Bike', emoji: '🏍️' },
  { key: 'bus', label: 'Bus', emoji: '🚌' },
  { key: 'metro', label: 'Metro', emoji: '🚇' },
  { key: 'car', label: 'Own car', emoji: '🚗' },
];

/* Haversine (km) */
function haversineKm(a: { lat: number; lon: number }, b: { lat: number; lon: number }) {
  const R = 6371;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLon = toRad(b.lon - a.lon);
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(s), Math.sqrt(1 - s));
}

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

/* ---------- Journey with 🚕 runner ---------- */
function Journey({ runner = '🚕', onDone }: { runner?: string; onDone: () => void }) {
  const anim = useRef(new Animated.Value(0)).current;
  const bob = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const running: Animated.CompositeAnimation[] = [];
    Animated.timing(anim, { toValue: 1, duration: 2800, easing: Easing.linear, useNativeDriver: false }).start(() => onDone());
    running[running.length] = Animated.loop(
      Animated.sequence([
        Animated.timing(bob, { toValue: 1, duration: 250, useNativeDriver: true }),
        Animated.timing(bob, { toValue: 0, duration: 250, useNativeDriver: true }),
      ])
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
    running.forEach((animation) => animation.start());
    return () => running.forEach((animation) => animation.stop());
  }, []);
  const left = anim.interpolate({ inputRange: [0, 1], outputRange: ['2%', '94%'] });
  const bobY = bob.interpolate({ inputRange: [0, 1], outputRange: [0, -5] });
  const stops = [
    { left: '2%', emoji: '🧑‍💼', label: 'You' },
    { left: '32%', emoji: '📝', label: 'Log' },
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
export default function ConveyanceRequest() {
  const [step, setStep] = useState(1);
  const [employeeId, setEmployeeId] = useState('');
  const [fromLocation, setFromLocation] = useState('');
  const [toLocation, setToLocation] = useState('');
  const [fromCoords, setFromCoords] = useState<{ lat: number; lon: number } | null>(null);
  const [toCoords, setToCoords] = useState<{ lat: number; lon: number } | null>(null);
  const [travelDate, setTravelDate] = useState(new Date().toISOString().slice(0, 10));
  const [showDate, setShowDate] = useState(false);
  const [mode, setMode] = useState<string | null>(null);
  const [distanceKm, setDistanceKm] = useState('');
  const [amount, setAmount] = useState('');
  const [purpose, setPurpose] = useState('');
  const [returnTrip, setReturnTrip] = useState(false);
  const [receipt, setReceipt] = useState<any>(null);
  const [submitting, setSubmitting] = useState(false);
  const [locating, setLocating] = useState(false);
  const [claimId, setClaimId] = useState('CON-000000');
  const [journeyCap, setJourneyCap] = useState('Marking your route on the map…');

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

  /* auto-calc distance when both coords are set */
  useEffect(() => {
    if (fromCoords && toCoords) {
      const km = haversineKm(fromCoords, toCoords);
      setDistanceKm(km.toFixed(1));
    }
  }, [fromCoords, toCoords]);

  const captureOrigin = async () => {
    if (Platform.OS !== 'web' || typeof navigator === 'undefined' || !navigator.geolocation) {
      showAlert('Not available', 'Location capture is not available in this build. Type the origin manually.');
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setFromCoords({ lat: pos.coords.latitude, lon: pos.coords.longitude });
        if (!fromLocation.trim()) setFromLocation('Current location');
        setLocating(false);
      },
      () => {
        showAlert('Error', 'Could not get current location');
        setLocating(false);
      },
      { enableHighAccuracy: false, timeout: 8000 }
    );
  };

  const pickReceipt = async () => {
    const result = await DocumentPicker.getDocumentAsync({ type: ['image/*', 'application/pdf'], copyToCacheDirectory: true });
    if (!result.canceled) {
      const file = result.assets[0];
      setReceipt({ name: file.name, size: file.size || 0, mimeType: file.mimeType || '', uri: file.uri });
    }
  };

  /* journey + submit at step 5 */
  useEffect(() => {
    if (step !== 5) return;
    const caps = ['Marking your route on the map…', 'Sending to your manager…', "Almost there…"];
    setJourneyCap(caps[0]);
    const t1 = setTimeout(() => setJourneyCap(caps[1]), uiDelay(900));
    const t2 = setTimeout(() => setJourneyCap(caps[2]), uiDelay(1800));
    let cancelled = false;
    setSubmitting(true);
    (async () => {
      try {
        const res = await axios.post(`${BACKEND_URL}/api/conveyance/submit`, {
          employee_id: employeeId,
          from_location: fromLocation.trim(),
          to_location: toLocation.trim(),
          travel_date: travelDate,
          mode_of_transport: mode,
          distance_km: parseFloat(distanceKm) || 0,
          amount_claimed: parseFloat(amount) || 0,
          purpose: purpose.trim(),
          return_trip: returnTrip,
          gps_verification: fromCoords ? 'captured' : 'unavailable',
          actual_lat: fromCoords?.lat,
          actual_lon: fromCoords?.lon,
          receipt: receipt || {},
          waypoints: [],
        });
        if (cancelled) return;
        const id = String(res.data?.expense?.id || res.data?.id || Date.now()).replace(/\D/g, '').slice(-6) || '000000';
        setClaimId(`CON-${id}`);
      } catch (error: any) {
        if (cancelled) return;
        showAlert('Error', error.response?.data?.detail || 'Submission failed. Please try again.');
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

  const step1Valid = fromLocation.trim().length > 0 && toLocation.trim().length > 0;
  const step2Valid = !!mode && !!travelDate;
  const step3Valid = parseFloat(amount) > 0 && purpose.trim().length > 0;

  const goNext = () => {
    if (step === 6) { router.replace('/expense-history'); return; }
    setStep((s) => Math.min(6, s + 1));
  };
  const goBack = () => {
    if (step === 1) { router.back(); return; }
    if (step === 5) return;
    setStep((s) => Math.max(1, s - 1));
  };

  const hideFooter = step === 5;
  const nextDisabled =
    (step === 1 && !step1Valid) ||
    (step === 2 && !step2Valid) ||
    (step === 3 && !step3Valid) ||
    submitting;
  const nextLabel = step === 4 ? 'Submit claim' : step === 6 ? 'View history' : 'Continue';
  const progressPct = (step / 6) * 100;

  const runnerEmoji = useMemo(() => MODES.find((m) => m.key === mode)?.emoji || '🚕', [mode]);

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
        {/* STEP 1 — Route */}
        {step === 1 && (
          <View>
            <View style={styles.mascotRow}>
              <Mascot />
              <View style={styles.bubble}>
                <Text style={styles.bubbleText}>Where to, where from? 🗺️</Text>
              </View>
            </View>
            <Text style={styles.title}>Your route</Text>
            <Text style={styles.fieldLabel}>From</Text>
            <View style={styles.fieldBox}>
              <Ionicons name="pin-outline" size={18} color={C.inkFaint} style={{ marginRight: 8 }} />
              <TextInput
                style={styles.input}
                value={fromLocation}
                onChangeText={setFromLocation}
                placeholder="Origin location"
                placeholderTextColor={C.inkFaint}
              />
              <TouchableOpacity onPress={captureOrigin} disabled={locating} style={styles.pinBtn}>
                {locating ? <ActivityIndicator size="small" color={C.teal700} /> : <Ionicons name="locate" size={16} color={C.teal700} />}
              </TouchableOpacity>
            </View>
            {fromCoords && (
              <Text style={styles.hint}>📍 Captured: {fromCoords.lat.toFixed(4)}, {fromCoords.lon.toFixed(4)}</Text>
            )}
            <Text style={[styles.fieldLabel, { marginTop: 14 }]}>To</Text>
            <View style={styles.fieldBox}>
              <Ionicons name="flag-outline" size={18} color={C.inkFaint} style={{ marginRight: 8 }} />
              <TextInput
                style={styles.input}
                value={toLocation}
                onChangeText={setToLocation}
                placeholder="Destination"
                placeholderTextColor={C.inkFaint}
              />
            </View>
            <TouchableOpacity onPress={() => setReturnTrip((v) => !v)} style={styles.checkRow}>
              <View style={[styles.checkBox, returnTrip && styles.checkBoxActive]}>
                {returnTrip && <Ionicons name="checkmark" size={14} color="#fff" />}
              </View>
              <Text style={styles.checkLabel}>This is a return trip 🔄</Text>
            </TouchableOpacity>
          </View>
        )}

        {/* STEP 2 — Mode + Date */}
        {step === 2 && (
          <View>
            <View style={styles.mascotRow}>
              <Mascot mouth="wink" />
              <View style={styles.bubble}>
                <Text style={styles.bubbleText}>How did you roll? 🚗</Text>
              </View>
            </View>
            <Text style={styles.title}>Mode & date</Text>
            <View style={styles.modeGrid}>
              {MODES.map((m) => (
                <TouchableOpacity
                  key={m.key}
                  onPress={() => setMode(m.key)}
                  style={[styles.modeCard, mode === m.key && styles.modeCardActive]}
                >
                  <Text style={{ fontSize: 22 }}>{m.emoji}</Text>
                  <Text style={styles.modeLabel}>{m.label}</Text>
                </TouchableOpacity>
              ))}
            </View>
            <Text style={[styles.fieldLabel, { marginTop: 18 }]}>Travel date</Text>
            <TouchableOpacity onPress={() => setShowDate((v) => !v)} style={styles.fieldBox} activeOpacity={0.85}>
              <Ionicons name="calendar-outline" size={18} color={C.inkFaint} style={{ marginRight: 8 }} />
              <Text style={[styles.input, { paddingVertical: 14, color: travelDate ? C.ink : C.inkFaint }]}>
                {travelDate || 'Select date'}
              </Text>
              <Ionicons name={showDate ? 'chevron-up' : 'chevron-down'} size={16} color={C.inkFaint} />
            </TouchableOpacity>
            {showDate && (
              <View style={styles.calendarBox}>
                <Calendar
                  current={travelDate}
                  markedDates={{ [travelDate]: { selected: true, selectedColor: C.mint, selectedTextColor: '#fff' } }}
                  onDayPress={(day) => { setTravelDate(day.dateString); setShowDate(false); }}
                  theme={{ todayTextColor: C.teal700, arrowColor: C.teal700, selectedDayBackgroundColor: C.mint }}
                />
              </View>
            )}
            {!!distanceKm && (
              <View style={styles.distanceCard}>
                <Text style={styles.distanceLabel}>Auto-calculated distance</Text>
                <Text style={styles.distanceValue}>{distanceKm} km {returnTrip ? '(one-way)' : ''}</Text>
              </View>
            )}
            <Text style={[styles.fieldLabel, { marginTop: 12 }]}>Distance (km)</Text>
            <View style={styles.fieldBox}>
              <TextInput
                style={styles.input}
                value={distanceKm}
                onChangeText={(v) => setDistanceKm(v.replace(/[^\d.]/g, ''))}
                placeholder="Enter or auto-calc"
                placeholderTextColor={C.inkFaint}
                keyboardType="numeric"
              />
            </View>
          </View>
        )}

        {/* STEP 3 — Amount + Purpose + Receipt */}
        {step === 3 && (
          <View>
            <View style={styles.mascotRow}>
              <Mascot mouth="flat" />
              <View style={styles.bubble}>
                <Text style={styles.bubbleText}>How much and what for? 💸</Text>
              </View>
            </View>
            <Text style={styles.title}>Amount & purpose</Text>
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
            <Text style={[styles.fieldLabel, { marginTop: 14 }]}>Purpose of travel</Text>
            <View style={styles.fieldBox}>
              <TextInput
                style={[styles.input, { minHeight: 80, paddingTop: 12 }]}
                value={purpose}
                onChangeText={setPurpose}
                placeholder="Client meeting, site visit, etc."
                placeholderTextColor={C.inkFaint}
                multiline
              />
            </View>
            <Text style={[styles.fieldLabel, { marginTop: 14 }]}>Receipt (optional)</Text>
            <TouchableOpacity onPress={pickReceipt} activeOpacity={0.85} style={[styles.dropZone, receipt && styles.dropZoneDone]}>
              <Text style={{ fontSize: 36 }}>{receipt ? '✅' : '🧾'}</Text>
              <Text style={styles.dropText}>{receipt ? receipt.name : 'Tap to attach receipt'}</Text>
              <Text style={styles.dropSub}>PDF, JPG, PNG</Text>
            </TouchableOpacity>
          </View>
        )}

        {/* STEP 4 — Review */}
        {step === 4 && (
          <View>
            <View style={styles.mascotRow}>
              <Mascot mouth="smile" />
              <View style={styles.bubble}>
                <Text style={styles.bubbleText}>All set — ready to send it up? 🚀</Text>
              </View>
            </View>
            <Text style={styles.title}>Review your trip</Text>
            <View style={styles.reviewCard}>
              <View style={styles.reviewRow}>
                <Text style={styles.reviewKey}>Route</Text>
                <Text style={styles.reviewValue}>{fromLocation} → {toLocation}</Text>
              </View>
              <View style={styles.reviewRow}>
                <Text style={styles.reviewKey}>Date</Text>
                <Text style={styles.reviewValue}>{travelDate}</Text>
              </View>
              <View style={styles.reviewRow}>
                <Text style={styles.reviewKey}>Mode</Text>
                <Text style={styles.reviewValue}>{runnerEmoji} {MODES.find((m) => m.key === mode)?.label}</Text>
              </View>
              {distanceKm && (
                <View style={styles.reviewRow}>
                  <Text style={styles.reviewKey}>Distance</Text>
                  <Text style={styles.reviewValue}>{distanceKm} km{returnTrip ? ' (one-way, round trip)' : ''}</Text>
                </View>
              )}
              <View style={styles.reviewRow}>
                <Text style={styles.reviewKey}>Purpose</Text>
                <Text style={styles.reviewValue} numberOfLines={3}>{purpose}</Text>
              </View>
              <View style={styles.reviewRow}>
                <Text style={styles.reviewKey}>Receipt</Text>
                <Text style={styles.reviewValue}>{receipt ? '✓ Attached' : '—'}</Text>
              </View>
              <View style={[styles.reviewRow, styles.reviewRowLast]}>
                <Text style={styles.reviewKey}>Amount claimed</Text>
                <Text style={styles.reviewValueHi}>{fmt(parseFloat(amount) || 0)}</Text>
              </View>
            </View>
          </View>
        )}

        {/* STEP 5 — Journey */}
        {step === 5 && (
          <View>
            <Text style={[styles.title, { textAlign: 'center' }]}>Sending your conveyance claim…</Text>
            <Journey runner={runnerEmoji} onDone={onJourneyDone} />
            <Text style={styles.journeyCaption}>{journeyCap}</Text>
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
            <Text style={[styles.title, { textAlign: 'center' }]}>Conveyance submitted!</Text>
            <View style={styles.mascotRow}>
              <Mascot mouth="big" />
              <View style={styles.bubble}>
                <Text style={styles.bubbleText}>Off it goes to your manager 👔 — enjoy the ride 🎉</Text>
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
  hint: { fontSize: 11, color: C.mint, marginTop: 4, fontWeight: '600' },
  pinBtn: { width: 32, height: 32, borderRadius: 8, backgroundColor: C.mintLight, alignItems: 'center', justifyContent: 'center' },

  checkRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 18 },
  checkBox: { width: 22, height: 22, borderRadius: 6, borderWidth: 1.5, borderColor: C.line, backgroundColor: C.card, alignItems: 'center', justifyContent: 'center' },
  checkBoxActive: { backgroundColor: C.mint, borderColor: C.mint },
  checkLabel: { fontSize: 13, color: C.ink, fontWeight: '500' },

  modeGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  modeCard: { width: '31.5%', paddingVertical: 16, paddingHorizontal: 4, borderRadius: 14, borderWidth: 1.5, borderColor: C.line, backgroundColor: C.card, alignItems: 'center', gap: 6 },
  modeCardActive: { borderColor: C.mint, backgroundColor: C.mintLight },
  modeLabel: { fontSize: 11, fontWeight: '600', color: C.inkDim, textAlign: 'center' },

  calendarBox: { borderWidth: 1, borderColor: C.line, borderRadius: 14, overflow: 'hidden', marginTop: 6 },

  distanceCard: { backgroundColor: C.mintLight, borderRadius: 14, paddingVertical: 12, paddingHorizontal: 14, marginTop: 12, borderWidth: 1, borderColor: C.mint },
  distanceLabel: { fontSize: 11, color: C.teal700, fontWeight: '600' },
  distanceValue: { fontSize: 18, fontWeight: '700', color: C.teal900, marginTop: 2 },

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

  journey: { position: 'relative', height: 120, marginTop: 40 },
  journeyTrack: { position: 'absolute', top: '50%', left: 0, right: 0, height: 3, backgroundColor: C.line, borderRadius: 100, marginTop: -1.5 },
  journeyStop: { position: 'absolute', top: '50%', marginTop: -30, marginLeft: -17, alignItems: 'center', gap: 6 },
  journeyStopBadge: { width: 34, height: 34, borderRadius: 17, backgroundColor: C.card, borderWidth: 1.5, borderColor: C.line, alignItems: 'center', justifyContent: 'center' },
  journeyStopLabel: { fontSize: 10, color: C.inkFaint, fontWeight: '600' },
  journeyRunner: { position: 'absolute', top: '50%', marginTop: -14, fontSize: 28 },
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