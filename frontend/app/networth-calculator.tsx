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
  TouchableOpacity,
  View,
} from 'react-native';
import MobileSafeScreen from '../components/MobileSafeScreen';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import AsyncStorage from '@react-native-async-storage/async-storage';
import axios from 'axios';

import { BACKEND_URL } from '../constants';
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
};

const showAlert = (title: string, message: string) => {
  if (Platform.OS === 'web') window.alert(`${title}\n${message}`);
  else Alert.alert(title, message);
};

const fmt = (n: number) => 'Rs. ' + Math.round(n || 0).toLocaleString('en-IN');

type AssetKey = 'cashBank' | 'investments' | 'property' | 'vehicles';
type LiabKey = 'homeLoan' | 'carLoan' | 'creditCard' | 'personalLoan';

const ASSET_FIELDS: Array<{ key: AssetKey; emoji: string; label: string; min: number; max: number; step: number }> = [
  { key: 'cashBank', emoji: '💵', label: 'Cash & Bank', min: 0, max: 200000, step: 5000 },
  { key: 'investments', emoji: '📈', label: 'Investments', min: 0, max: 500000, step: 5000 },
  { key: 'property', emoji: '🏠', label: 'Property', min: 0, max: 5000000, step: 50000 },
  { key: 'vehicles', emoji: '🚗', label: 'Vehicles', min: 0, max: 1000000, step: 10000 },
];

const LIAB_FIELDS: Array<{ key: LiabKey; emoji: string; label: string; min: number; max: number; step: number }> = [
  { key: 'homeLoan', emoji: '🏦', label: 'Home Loan', min: 0, max: 3000000, step: 50000 },
  { key: 'carLoan', emoji: '🚙', label: 'Car Loan', min: 0, max: 1000000, step: 10000 },
  { key: 'creditCard', emoji: '💳', label: 'Credit Card', min: 0, max: 200000, step: 5000 },
  { key: 'personalLoan', emoji: '📄', label: 'Personal Loan', min: 0, max: 500000, step: 5000 },
];

/* ---------- Mascot (emoji fallback) ---------- */
function Mascot({
  size = 46,
  mouth = 'smile',
  sparkle = false,
  sweat = false,
}: {
  size?: number;
  mouth?: 'smile' | 'flat' | 'big' | 'wink' | 'worried';
  sparkle?: boolean;
  sweat?: boolean;
}) {
  const face =
    mouth === 'wink' ? '😉' :
    mouth === 'big' ? '😄' :
    mouth === 'flat' ? '😐' :
    mouth === 'worried' ? '😬' :
    '🙂';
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
    <Animated.View
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        backgroundColor: sweat ? C.goldLight : C.mintLight,
        alignItems: 'center',
        justifyContent: 'center',
        transform: [{ translateY }],
        position: 'relative',
      }}
    >
      <Text style={{ fontSize: size * 0.6 }}>{face}</Text>
      {sparkle && (
        <>
          <Text style={{ position: 'absolute', top: -6, left: -6, fontSize: 12 }}>✨</Text>
          <Text style={{ position: 'absolute', top: -8, right: -4, fontSize: 12 }}>✨</Text>
          <Text style={{ position: 'absolute', bottom: -4, right: -6, fontSize: 12 }}>✨</Text>
        </>
      )}
      {sweat && (
        <Text style={{ position: 'absolute', top: 2, right: -6, fontSize: 12 }}>💧</Text>
      )}
    </Animated.View>
  );
}

/* ---------- Pan slider ---------- */
function PanSlider({
  min,
  max,
  step,
  value,
  onChange,
  color = 'mint',
}: {
  min: number;
  max: number;
  step: number;
  value: number;
  onChange: (v: number) => void;
  color?: 'mint' | 'gold';
}) {
  const [width, setWidth] = useState(0);
  const pct = width > 0 ? (value - min) / (max - min) : 0;
  const grad: [string, string] = color === 'gold' ? [C.gold, '#c9852a'] : [C.mint, C.teal700];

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
        colors={grad}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 0 }}
        style={[styles.sliderFill, { width: `${pct * 100}%` }]}
      />
      <View style={[styles.sliderThumb, { left: `${pct * 100}%` }]}>
        <LinearGradient colors={grad} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.sliderThumbInner} />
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

/* ---------- Scale animation ---------- */
function ScaleWobble() {
  const wobble = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const running: Animated.CompositeAnimation[] = [];
    running[running.length] = Animated.loop(
      Animated.sequence([
        Animated.timing(wobble, { toValue: 1, duration: 700, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
        Animated.timing(wobble, { toValue: -1, duration: 700, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
      ])
    );
    running.forEach((animation) => animation.start());
    return () => running.forEach((animation) => animation.stop());
  }, [wobble]);
  const rotate = wobble.interpolate({ inputRange: [-1, 1], outputRange: ['-9deg', '9deg'] });
  return (
    <View style={styles.scaleWrap}>
      <View style={styles.scalePost} />
      <Animated.View style={[styles.scaleBeam, { transform: [{ rotate }] }]}>
        <View style={[styles.scalePan, styles.scalePanLeft]}>
          <Text style={{ fontSize: 18 }}>💰</Text>
        </View>
        <View style={[styles.scalePan, styles.scalePanRight]}>
          <Text style={{ fontSize: 18 }}>💳</Text>
        </View>
      </Animated.View>
    </View>
  );
}

export default function NetworthCalculator() {
  const [checking, setChecking] = useState(true);
  const [saving, setSaving] = useState(false);
  const [user, setUser] = useState<any>(null);

  const [step, setStep] = useState(1);
  const [assets, setAssets] = useState<Record<AssetKey, number>>({
    cashBank: 0,
    investments: 0,
    property: 0,
    vehicles: 0,
  });
  const [liabs, setLiabs] = useState<Record<LiabKey, number>>({
    homeLoan: 0,
    carLoan: 0,
    creditCard: 0,
    personalLoan: 0,
  });

  const [calcCaption, setCalcCaption] = useState('Weighing what you own…');

  useEffect(() => {
    (async () => {
      try {
        const userData = await AsyncStorage.getItem('user');
        if (!userData) return;
        const parsed = JSON.parse(userData);
        setUser(parsed);
        try {
          const res = await axios.get(`${BACKEND_URL}/api/wallet/networth/${parsed.employee_id}`);
          const s = res.data.snapshot;
          if (s) {
            setAssets({
              cashBank: Number(s.bank_balance || 0) + Number(s.cash || 0),
              investments: Number(s.investments || 0),
              property: Number(s.property_value || 0),
              vehicles: Number(s.other_assets || 0),
            });
            setLiabs({
              homeLoan: Number(s.loans || 0), // preload full loans into homeLoan; user can redistribute
              carLoan: 0,
              creditCard: Number(s.credit_card_debt || 0),
              personalLoan: 0,
            });
          }
        } catch {}
      } finally {
        setChecking(false);
      }
    })();
  }, []);

  const totalAssets = useMemo(
    () => Object.values(assets).reduce((s, v) => s + v, 0),
    [assets]
  );
  const totalLiabs = useMemo(
    () => Object.values(liabs).reduce((s, v) => s + v, 0),
    [liabs]
  );
  const netWorth = totalAssets - totalLiabs;

  const assetBubble =
    totalAssets === 0 ? "What do you own? Let's add it up 💰" :
    totalAssets < 100000 ? 'Every rupee counts 👍' :
    totalAssets < 500000 ? 'Nice base, keep growing 🌿' :
    'Solid portfolio 💎';

  const liabBubble =
    totalLiabs === 0 ? 'Debt-free? Wow 🎉' :
    totalLiabs < 100000 ? 'Manageable 👍' :
    totalLiabs < 1000000 ? 'Steady payments help 💪' :
    'Heavy load, we got this 😬';

  const resultBubble =
    netWorth <= 0 ? 'Every hero has a comeback story 🦸' :
    netWorth < 500000 ? 'Nice start, keep going ✨' :
    'Look at you, wealth-building! 💎';

  const saveToBackend = async () => {
    if (!user?.employee_id) return true;
    setSaving(true);
    try {
      await axios.post(`${BACKEND_URL}/api/wallet/networth`, {
        employee_id: user.employee_id,
        cash: 0,
        bank_balance: assets.cashBank,
        investments: assets.investments,
        property_value: assets.property,
        other_assets: assets.vehicles,
        credit_card_debt: liabs.creditCard,
        loans: liabs.homeLoan + liabs.carLoan + liabs.personalLoan,
        other_liabilities: 0,
      });
      return true;
    } catch (error: any) {
      showAlert('Error', error.response?.data?.detail || 'Failed to save net worth');
      return false;
    } finally {
      setSaving(false);
    }
  };

  const runCalc = () => {
    setCalcCaption('Weighing what you own…');
    setTimeout(() => setCalcCaption('Adding up your dues…'), uiDelay(800));
    setTimeout(() => setCalcCaption('Doing the math…'), uiDelay(1600));
    setTimeout(async () => {
      const ok = await saveToBackend();
      if (ok) setStep(4);
    }, uiDelay(2400));
  };

  const goNext = () => {
    if (step === 1) {
      setStep(2);
      return;
    }
    if (step === 2) {
      setStep(3);
      setTimeout(runCalc, uiDelay(200));
      return;
    }
    if (step === 4) {
      router.back();
      return;
    }
  };

  const goBack = () => {
    if (step === 1) {
      router.back();
      return;
    }
    if (step === 3 || step === 4) return; // no back once calc runs
    setStep((s) => Math.max(1, s - 1));
  };

  if (checking) {
    return (
      <MobileSafeScreen style={{ backgroundColor: C.bg, flex: 1 }}>
        <View style={styles.loader}>
          <ActivityIndicator size="large" color={C.mint} />
        </View>
      </MobileSafeScreen>
    );
  }

  const hideFooter = step === 3;
  const nextLabel = step === 4 ? 'Done' : step === 2 ? 'Calculate' : 'Continue';

  const progressPct = (step / 4) * 100;

  const assetsPctOfMax = totalAssets + totalLiabs > 0 ? (totalAssets / (totalAssets + totalLiabs)) * 100 : 50;
  const liabsPctOfMax = 100 - assetsPctOfMax;

  return (
    <MobileSafeScreen style={{ backgroundColor: C.bg, flex: 1 }}>
      {/* Header */}
      <View style={styles.head}>
        <TouchableOpacity style={styles.headBtn} onPress={goBack} disabled={step === 3}>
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
        {step !== 3 ? (
          <TouchableOpacity style={styles.headBtn} onPress={() => router.back()}>
            <Ionicons name="close" size={18} color={C.inkDim} />
          </TouchableOpacity>
        ) : (
          <View style={styles.headBtn} />
        )}
      </View>

      <ScrollView style={styles.body} contentContainerStyle={{ paddingBottom: 40 }} keyboardShouldPersistTaps="handled">
        {/* STEP 1 — Assets */}
        {step === 1 && (
          <View>
            <View style={styles.mascotRow}>
              <Mascot sparkle={totalAssets > 0} />
              <View style={styles.bubble}>
                <Text style={styles.bubbleText}>{assetBubble}</Text>
              </View>
            </View>
            <Text style={styles.title}>What do you own?</Text>
            <View style={styles.totalCard}>
              <Text style={styles.totalLabel}>Total assets</Text>
              <Text style={styles.totalValue}>{fmt(totalAssets)}</Text>
            </View>
            <View style={styles.sliderList}>
              {ASSET_FIELDS.map((f) => (
                <View key={f.key} style={styles.sliderRow}>
                  <View style={styles.sliderRowHead}>
                    <Text style={styles.sliderRowLabel}>{f.emoji}  {f.label}</Text>
                    <Text style={styles.sliderRowValue}>{fmt(assets[f.key])}</Text>
                  </View>
                  <PanSlider
                    min={f.min}
                    max={f.max}
                    step={f.step}
                    value={assets[f.key]}
                    onChange={(v) => setAssets((cur) => ({ ...cur, [f.key]: v }))}
                  />
                </View>
              ))}
            </View>
          </View>
        )}

        {/* STEP 2 — Liabilities */}
        {step === 2 && (
          <View>
            <View style={styles.mascotRow}>
              <Mascot mouth={totalLiabs > 500000 ? 'worried' : 'flat'} sweat={totalLiabs > 500000} />
              <View style={styles.bubble}>
                <Text style={styles.bubbleText}>{liabBubble}</Text>
              </View>
            </View>
            <Text style={styles.title}>Now the not-so-fun part</Text>
            <View style={[styles.totalCard, styles.totalCardLiab]}>
              <Text style={styles.totalLabel}>Total liabilities</Text>
              <Text style={[styles.totalValue, { color: '#a6741f' }]}>{fmt(totalLiabs)}</Text>
            </View>
            <View style={styles.sliderList}>
              {LIAB_FIELDS.map((f) => (
                <View key={f.key} style={styles.sliderRow}>
                  <View style={styles.sliderRowHead}>
                    <Text style={styles.sliderRowLabel}>{f.emoji}  {f.label}</Text>
                    <Text style={styles.sliderRowValue}>{fmt(liabs[f.key])}</Text>
                  </View>
                  <PanSlider
                    min={f.min}
                    max={f.max}
                    step={f.step}
                    value={liabs[f.key]}
                    onChange={(v) => setLiabs((cur) => ({ ...cur, [f.key]: v }))}
                    color="gold"
                  />
                </View>
              ))}
            </View>
          </View>
        )}

        {/* STEP 3 — Weighing */}
        {step === 3 && (
          <View style={{ alignItems: 'center', marginTop: 20 }}>
            <Text style={[styles.title, { textAlign: 'center' }]}>Doing the math…</Text>
            <ScaleWobble />
            <Text style={styles.growCaption}>{calcCaption}</Text>
            {saving && (
              <View style={{ marginTop: 20 }}>
                <ActivityIndicator color={C.mint} />
              </View>
            )}
          </View>
        )}

        {/* STEP 4 — Result */}
        {step === 4 && (
          <View style={{ position: 'relative', paddingTop: 8 }}>
            {netWorth > 0 && (
              <View style={{ position: 'absolute', top: 0, left: 0, right: 0, height: 380 }}>
                <Confetti />
              </View>
            )}
            <View style={styles.mascotRow}>
              <Mascot
                mouth={netWorth > 0 ? 'big' : 'worried'}
                sparkle={netWorth > 0}
                sweat={netWorth <= 0}
              />
              <View style={styles.bubble}>
                <Text style={styles.bubbleText}>{resultBubble}</Text>
              </View>
            </View>
            <Text style={[styles.title, { textAlign: 'center' }]}>Your net worth</Text>
            <Text
              style={[
                styles.netWorthBig,
                { color: netWorth < 0 ? '#a6741f' : C.teal900 },
              ]}
            >
              {fmt(netWorth)}
            </Text>

            <View style={styles.nwBar}>
              <View
                style={{
                  width: `${assetsPctOfMax}%`,
                  height: '100%',
                }}
              >
                <LinearGradient
                  colors={[C.mint, C.teal700]}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 1, y: 0 }}
                  style={StyleSheet.absoluteFill}
                />
              </View>
              <View
                style={{
                  width: `${liabsPctOfMax}%`,
                  height: '100%',
                }}
              >
                <LinearGradient
                  colors={[C.gold, '#c9852a']}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 1, y: 0 }}
                  style={StyleSheet.absoluteFill}
                />
              </View>
            </View>

            <View style={styles.nwLegend}>
              <View style={styles.nwLegendItem}>
                <View style={[styles.dotMint]} />
                <Text style={styles.nwLegendText}>Assets </Text>
                <Text style={styles.nwLegendStrong}>{fmt(totalAssets)}</Text>
              </View>
              <View style={styles.nwLegendItem}>
                <View style={[styles.dotGold]} />
                <Text style={styles.nwLegendText}>Liabilities </Text>
                <Text style={styles.nwLegendStrong}>{fmt(totalLiabs)}</Text>
              </View>
            </View>
          </View>
        )}
        <LendingPartner />
      </ScrollView>

      {!hideFooter && (
        <View style={styles.footer}>
          <TouchableOpacity onPress={goNext} disabled={saving} activeOpacity={0.9} style={[styles.nextWrap, saving && { opacity: 0.5 }]}>
            <LinearGradient colors={[C.mint, C.teal700]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.nextBtn}>
              {saving ? <ActivityIndicator color="#fff" /> : <Text style={styles.nextText}>{nextLabel}</Text>}
            </LinearGradient>
          </TouchableOpacity>
        </View>
      )}
    </MobileSafeScreen>
  );
}

const styles = StyleSheet.create({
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
    marginBottom: 14,
    lineHeight: 25,
  },

  totalCard: {
    backgroundColor: C.card,
    borderWidth: 1,
    borderColor: C.line,
    borderRadius: 16,
    paddingVertical: 14,
    paddingHorizontal: 16,
    alignItems: 'center',
    marginBottom: 18,
  },
  totalCardLiab: {},
  totalLabel: { fontSize: 12, color: C.inkFaint, fontWeight: '600', marginBottom: 4 },
  totalValue: { fontSize: 26, fontWeight: '700', color: C.teal900 },

  sliderList: { gap: 18 },
  sliderRow: { gap: 8 },
  sliderRowHead: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  sliderRowLabel: { fontSize: 13, color: C.inkDim, fontWeight: '600' },
  sliderRowValue: { fontSize: 13, color: C.ink, fontWeight: '700' },

  sliderTrack: {
    height: 8,
    borderRadius: 100,
    backgroundColor: C.line,
    marginTop: 2,
    position: 'relative',
    justifyContent: 'center',
  },
  sliderFill: { height: 8, borderRadius: 100 },
  sliderThumb: {
    position: 'absolute',
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: '#fff',
    marginLeft: -11,
    top: -7,
    padding: 3,
    shadowColor: C.teal700,
    shadowOpacity: 0.35,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 2 },
    elevation: 4,
  },
  sliderThumbInner: { flex: 1, borderRadius: 8 },

  /* scale */
  scaleWrap: {
    position: 'relative',
    height: 150,
    width: 220,
    marginTop: 30,
  },
  scalePost: {
    position: 'absolute',
    bottom: 0,
    left: '50%',
    marginLeft: -3,
    width: 6,
    height: 70,
    backgroundColor: C.inkFaint,
    opacity: 0.4,
    borderRadius: 3,
  },
  scaleBeam: {
    position: 'absolute',
    top: 40,
    left: 20,
    right: 20,
    height: 4,
    backgroundColor: C.inkFaint,
    borderRadius: 3,
    opacity: 0.6,
  },
  scalePan: {
    position: 'absolute',
    top: 6,
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: C.card,
    borderWidth: 1.5,
    borderColor: C.line,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scalePanLeft: { left: -18 },
  scalePanRight: { right: -18 },

  growCaption: {
    fontSize: 13,
    color: C.inkDim,
    fontWeight: '500',
    marginTop: 24,
    textAlign: 'center',
  },

  /* result */
  netWorthBig: {
    textAlign: 'center',
    fontSize: 42,
    fontWeight: '700',
    letterSpacing: -1,
    marginTop: 4,
    marginBottom: 24,
  },
  nwBar: {
    flexDirection: 'row',
    height: 14,
    borderRadius: 100,
    overflow: 'hidden',
    backgroundColor: C.line,
    marginTop: 4,
  },
  nwLegend: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 10,
  },
  nwLegendItem: { flexDirection: 'row', alignItems: 'center' },
  dotMint: { width: 8, height: 8, borderRadius: 4, backgroundColor: C.mint, marginRight: 5 },
  dotGold: { width: 8, height: 8, borderRadius: 4, backgroundColor: C.gold, marginRight: 5 },
  nwLegendText: { fontSize: 11.5, color: C.inkDim },
  nwLegendStrong: { fontSize: 12, color: C.ink, fontWeight: '700' },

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
