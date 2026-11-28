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
  TouchableOpacity,
  View,
} from 'react-native';
import Svg, { Circle, G, Path } from 'react-native-svg';
import MobileSafeScreen from '../components/MobileSafeScreen';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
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

const showAlert = (title: string, msg: string) => {
  if (Platform.OS === 'web') window.alert(`${title}\n${msg}`);
  else Alert.alert(title, msg);
};

const fmt = (n: number) => 'Rs. ' + Math.round(n || 0).toLocaleString('en-IN');

/* ---------- tax logic (matches design's slabs) ---------- */
const NEW_SLABS: Array<[number, number]> = [
  [300000, 0],
  [600000, 0.05],
  [900000, 0.10],
  [1200000, 0.15],
  [1500000, 0.20],
  [Infinity, 0.30],
];

const OLD_SLABS: Array<[number, number]> = [
  [250000, 0],
  [500000, 0.05],
  [1000000, 0.20],
  [Infinity, 0.30],
];

function progressiveTax(taxable: number, slabs: Array<[number, number]>) {
  let tax = 0;
  let prev = 0;
  for (const [upper, rate] of slabs) {
    if (taxable > prev) {
      const chunk = Math.min(taxable, upper) - prev;
      tax += chunk * rate;
      prev = upper;
    } else break;
  }
  return tax;
}

function computeTax(income: number, deductions: number) {
  const taxableNew = Math.max(0, income - 50000);
  let taxNew = taxableNew <= 700000 ? 0 : progressiveTax(taxableNew, NEW_SLABS);
  if (taxNew > 0) taxNew *= 1.04;

  const taxableOld = Math.max(0, income - 50000 - deductions);
  let taxOld = taxableOld <= 500000 ? 0 : progressiveTax(taxableOld, OLD_SLABS);
  if (taxOld > 0) taxOld *= 1.04;

  return { taxNew: Math.round(taxNew), taxOld: Math.round(taxOld) };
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
          <Path
            d="M16 22a14 14 0 0 1 14-14c5 0 8 2 10 5-4-1-9-1-13 1-4 2-7 5-8 9-1 2-2 2-3-1z"
            fill={C.hair}
          />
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

/* ---------- Pan Slider ---------- */
function PanSlider({
  min, max, step, value, onChange,
}: { min: number; max: number; step: number; value: number; onChange: (v: number) => void }) {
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
      <LinearGradient colors={[C.mint, C.teal700]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={[styles.sliderFill, { width: `${pct * 100}%` }]} />
      <View style={[styles.sliderThumb, { left: `${pct * 100}%` }]}>
        <LinearGradient colors={[C.mint, C.teal700]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.sliderThumbInner} />
      </View>
    </View>
  );
}

/* ---------- Race Runners ---------- */
function RaceLane({
  emoji, label, duration, onFinish,
}: { emoji: string; label: string; duration: number; onFinish?: () => void }) {
  const anim = useRef(new Animated.Value(0)).current;
  const bob = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const running: Animated.CompositeAnimation[] = [];
    Animated.timing(anim, { toValue: 1, duration: duration * 1000, easing: Easing.linear, useNativeDriver: false }).start(() => {
      onFinish && onFinish();
    });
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
  const left = anim.interpolate({ inputRange: [0, 1], outputRange: ['0%', '96%'] });
  const bobY = bob.interpolate({ inputRange: [0, 1], outputRange: [0, -4] });
  return (
    <View style={styles.raceLane}>
      <Text style={styles.raceTag}>{label}</Text>
      <View style={styles.racePath}>
        <Animated.Text style={[styles.raceRunner, { left, transform: [{ translateY: bobY }] } as any]}>{emoji}</Animated.Text>
        <Text style={styles.raceFlag}>🏁</Text>
      </View>
    </View>
  );
}

/* ---------- Report Paper (lines animate in + stamp) ---------- */
function ReportPaper() {
  const lines = useRef([0, 1, 2, 3].map(() => new Animated.Value(0))).current;
  const stamp = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    lines.forEach((l, i) => {
      Animated.timing(l, { toValue: 1, duration: 400, delay: 150 + i * 400, easing: Easing.out(Easing.cubic), useNativeDriver: false }).start();
    });
    Animated.timing(stamp, { toValue: 1, duration: 400, delay: 1900, easing: Easing.out(Easing.back(1.4)), useNativeDriver: true }).start();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const stampScale = stamp.interpolate({ inputRange: [0, 1], outputRange: [0.5, 1] });
  const stampRot = stamp.interpolate({ inputRange: [0, 1], outputRange: ['-20deg', '-12deg'] });
  const stampOpacity = stamp.interpolate({ inputRange: [0, 1], outputRange: [0, 1] });
  const widths = [70, 90, 55, 80];
  return (
    <View style={styles.reportPaperWrap}>
      <View style={styles.reportPaper}>
        {lines.map((l, i) => {
          const scaleX = l.interpolate({ inputRange: [0, 1], outputRange: [0, 1] });
          return (
            <Animated.View
              key={i}
              style={[styles.reportLine, { width: `${widths[i]}%`, transform: [{ scaleX }] } as any]}
            />
          );
        })}
        <Animated.Text
          style={[
            styles.reportStamp,
            { opacity: stampOpacity, transform: [{ scale: stampScale }, { rotate: stampRot }] },
          ]}
        >
          ✅
        </Animated.Text>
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

/* =========================================================== */
export default function TaxCalculator() {
  const [step, setStep] = useState(1);
  const [income, setIncome] = useState(800000);
  const [d80c, setD80c] = useState(0);
  const [dHra, setDHra] = useState(0);
  const [dOther, setDOther] = useState(0);
  const [raceCaption, setRaceCaption] = useState('Crunching old regime numbers…');
  const [reportCaption, setReportCaption] = useState('Adding your numbers…');

  const incomeBubble = useMemo(
    () => (income >= 2000000 ? "Fancy! Let's see the damage 💼" : "Let's see what the taxman thinks 👀"),
    [income]
  );

  const deductions = d80c + dHra + dOther;
  const { taxNew, taxOld } = useMemo(() => computeTax(income, deductions), [income, deductions]);
  const winner: 'New Regime' | 'Old Regime' = taxNew <= taxOld ? 'New Regime' : 'Old Regime';
  const savings = Math.abs(taxOld - taxNew);
  const sum = taxNew + taxOld;
  const newPct = sum > 0 ? (taxNew / sum) * 100 : 50;
  const oldPct = 100 - newPct;

  const oldWins = taxOld < taxNew;
  const tied = taxOld === taxNew;
  const oldDuration = tied ? 2.0 : oldWins ? 1.7 : 2.3;
  const newDuration = tied ? 2.0 : oldWins ? 2.3 : 1.7;

  /* step 3 race caption + auto-advance */
  useEffect(() => {
    if (step !== 3) return;
    const captions = ['Crunching old regime numbers…', 'Crunching new regime numbers…', 'Photo finish incoming…'];
    setRaceCaption(captions[0]);
    const t1 = setTimeout(() => setRaceCaption(captions[1]), uiDelay(800));
    const t2 = setTimeout(() => setRaceCaption(captions[2]), uiDelay(1600));
    const t3 = setTimeout(() => setStep(4), uiDelay(2600));
    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
      clearTimeout(t3);
    };
  }, [step]);

  /* step 5 report gen caption + auto-advance */
  useEffect(() => {
    if (step !== 5) return;
    const captions = ['Adding your numbers…', 'Double-checking the maths (again) 🧮…', 'Adding our official stamp…'];
    setReportCaption(captions[0]);
    const t1 = setTimeout(() => setReportCaption(captions[1]), uiDelay(900));
    const t2 = setTimeout(() => setReportCaption(captions[2]), uiDelay(1700));
    const t3 = setTimeout(() => setStep(6), uiDelay(2500));
    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
      clearTimeout(t3);
    };
  }, [step]);

  const goNext = () => {
    if (step === 6) {
      router.back();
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
    setStep((s) => Math.max(1, s - 1));
  };

  const hideFooter = step === 3 || step === 5;
  const nextLabel = step === 4 ? 'Generate report' : step === 6 ? 'Done' : 'Continue';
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
        {/* STEP 1 — Income */}
        {step === 1 && (
          <View>
            <View style={styles.mascotRow}>
              <Mascot />
              <View style={styles.bubble}>
                <Text style={styles.bubbleText}>{incomeBubble}</Text>
              </View>
            </View>
            <Text style={styles.title}>What's your annual income?</Text>
            <View style={styles.amountRow}>
              <Text style={styles.amountRupee}>Rs.</Text>
              <Text style={styles.amountBig}>{Math.round(income).toLocaleString('en-IN')}</Text>
            </View>
            <PanSlider min={300000} max={5000000} step={10000} value={income} onChange={setIncome} />
            <View style={styles.sliderCaption}>
              <Text style={styles.sliderCapText}>Rs. 3,00,000</Text>
              <Text style={styles.sliderCapText}>Rs. 50,00,000</Text>
            </View>
          </View>
        )}

        {/* STEP 2 — Deductions */}
        {step === 2 && (
          <View>
            <View style={styles.mascotRow}>
              <Mascot mouth="flat" />
              <View style={styles.bubble}>
                <Text style={styles.bubbleText}>These only help the old regime 🕴️</Text>
              </View>
            </View>
            <Text style={styles.title}>Any deductions to claim?</Text>
            <View style={styles.totalCard}>
              <Text style={styles.totalLabel}>Total deductions</Text>
              <Text style={styles.totalValue}>{fmt(deductions)}</Text>
            </View>
            <View style={styles.sliderList}>
              {[
                { label: '🥇 80C (PF, ELSS, insurance)', val: d80c, max: 150000, step: 5000, set: setD80c },
                { label: '🏠 HRA exemption', val: dHra, max: 300000, step: 5000, set: setDHra },
                { label: '🩺 Other (NPS, medical, etc.)', val: dOther, max: 100000, step: 5000, set: setDOther },
              ].map((row) => (
                <View key={row.label} style={styles.sliderRow}>
                  <View style={styles.sliderRowHead}>
                    <Text style={styles.sliderRowLabel}>{row.label}</Text>
                    <Text style={styles.sliderRowValue}>{fmt(row.val)}</Text>
                  </View>
                  <PanSlider min={0} max={row.max} step={row.step} value={row.val} onChange={row.set} />
                </View>
              ))}
            </View>
          </View>
        )}

        {/* STEP 3 — Race */}
        {step === 3 && (
          <View>
            <Text style={[styles.title, { textAlign: 'center' }]}>Let the regimes race!</Text>
            <View style={styles.raceTrack}>
              <RaceLane key={`race-old-${step}`} emoji="🏃" label="🏛️ Old Regime" duration={oldDuration} />
              <RaceLane key={`race-new-${step}`} emoji="🏃" label="🚀 New Regime" duration={newDuration} />
            </View>
            <Text style={styles.raceCaption}>{raceCaption}</Text>
          </View>
        )}

        {/* STEP 4 — Result */}
        {step === 4 && (
          <View>
            <View style={styles.winnerBadge}>
              <Text style={styles.winnerBadgeText}>🏆 {winner} wins</Text>
            </View>
            <Text style={[styles.title, { textAlign: 'center' }]}>Here's the verdict</Text>

            <View style={styles.nwBar}>
              <View style={{ width: `${newPct}%`, height: '100%' }}>
                <LinearGradient colors={[C.mint, C.teal700]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={StyleSheet.absoluteFill} />
              </View>
              <View style={{ width: `${oldPct}%`, height: '100%' }}>
                <LinearGradient colors={[C.gold, '#c9852a']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={StyleSheet.absoluteFill} />
              </View>
            </View>
            <View style={styles.nwLegend}>
              <View style={styles.nwLegendItem}>
                <View style={styles.dotMint} />
                <Text style={styles.nwLegendText}>New regime </Text>
                <Text style={styles.nwLegendStrong}>{fmt(taxNew)}</Text>
              </View>
              <View style={styles.nwLegendItem}>
                <View style={styles.dotGold} />
                <Text style={styles.nwLegendText}>Old regime </Text>
                <Text style={styles.nwLegendStrong}>{fmt(taxOld)}</Text>
              </View>
            </View>

            <Text style={styles.savingsCallout}>
              {savings > 0 ? `You save ${fmt(savings)} a year with ${winner}` : "It's a dead tie — pick either!"}
            </Text>

            <View style={[styles.mascotRow, { marginTop: 18 }]}>
              <Mascot mouth="big" />
              <View style={styles.bubble}>
                <Text style={styles.bubbleText}>Numbers don't lie, choose wisely 🧮</Text>
              </View>
            </View>
          </View>
        )}

        {/* STEP 5 — Generating Report */}
        {step === 5 && (
          <View>
            <Text style={[styles.title, { textAlign: 'center' }]}>Putting together your report…</Text>
            <ReportPaper key={`rpt-${step}`} />
            <Text style={styles.raceCaption}>{reportCaption}</Text>
          </View>
        )}

        {/* STEP 6 — Report Ready */}
        {step === 6 && (
          <View style={{ position: 'relative', paddingTop: 8 }}>
            <View style={{ position: 'absolute', top: 0, left: 0, right: 0, height: 380 }}>
              <Confetti />
            </View>
            <View style={styles.successBadge}>
              <LinearGradient colors={[C.mint, C.teal700]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
              <Ionicons name="checkmark" size={34} color="#fff" />
            </View>
            <Text style={[styles.title, { textAlign: 'center' }]}>Your tax report is ready!</Text>

            <View style={styles.reviewCard}>
              <View style={styles.reviewRow}>
                <Text style={styles.reviewKey}>Annual income</Text>
                <Text style={styles.reviewValue}>{fmt(income)}</Text>
              </View>
              <View style={styles.reviewRow}>
                <Text style={styles.reviewKey}>Old regime tax</Text>
                <Text style={styles.reviewValue}>{fmt(taxOld)}</Text>
              </View>
              <View style={styles.reviewRow}>
                <Text style={styles.reviewKey}>New regime tax</Text>
                <Text style={styles.reviewValue}>{fmt(taxNew)}</Text>
              </View>
              <View style={styles.reviewRow}>
                <Text style={styles.reviewKey}>Recommended</Text>
                <Text style={styles.reviewValueHi}>{winner}</Text>
              </View>
              <View style={[styles.reviewRow, styles.reviewRowLast]}>
                <Text style={styles.reviewKey}>You save</Text>
                <Text style={styles.reviewValueHi}>{fmt(savings)}</Text>
              </View>
            </View>

            <View style={styles.docCard}>
              <View style={styles.docCardIcon}><Text style={{ fontSize: 19 }}>📄</Text></View>
              <View style={styles.docCardText}>
                <Text style={styles.docCardTitle}>Tax_Report_FY2026-27.pdf</Text>
                <Text style={styles.docCardSub}>Ready to download</Text>
              </View>
              <View style={styles.docCardActions}>
                <TouchableOpacity style={styles.docIconBtn} onPress={() => Share.share({ title: 'Tax estimate', message: `Advance Money — Tax estimate\nAnnual income: ${fmt(income)}\nOld regime tax: ${fmt(taxOld)}\nNew regime tax: ${fmt(taxNew)}\nRecommended: ${winner}\n(Estimate only — please confirm with a tax professional.)` }).catch(() => undefined)}>
                  <Ionicons name="download-outline" size={15} color={C.inkDim} />
                </TouchableOpacity>
                <TouchableOpacity style={styles.docIconBtn} onPress={() => Share.share({ title: 'Tax estimate', message: `Advance Money — Tax estimate\nAnnual income: ${fmt(income)}\nOld regime tax: ${fmt(taxOld)}\nNew regime tax: ${fmt(taxNew)}\nRecommended: ${winner}\n(Estimate only — please confirm with a tax professional.)` }).catch(() => undefined)}>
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
          <TouchableOpacity onPress={goNext} activeOpacity={0.9} style={styles.nextWrap}>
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

  /* amount + slider */
  amountRow: { flexDirection: 'row', justifyContent: 'center', alignItems: 'baseline', marginTop: 4, marginBottom: 22 },
  amountRupee: { fontSize: 24, color: C.inkFaint, fontWeight: '700', marginRight: 4 },
  amountBig: { fontSize: 42, fontWeight: '700', color: C.teal900, letterSpacing: -1 },

  sliderTrack: { height: 8, borderRadius: 100, backgroundColor: C.line, marginTop: 6, position: 'relative', justifyContent: 'center' },
  sliderFill: { height: 8, borderRadius: 100 },
  sliderThumb: { position: 'absolute', width: 22, height: 22, borderRadius: 11, backgroundColor: '#fff', marginLeft: -11, top: -7, padding: 3, shadowColor: C.teal700, shadowOpacity: 0.35, shadowRadius: 6, shadowOffset: { width: 0, height: 2 }, elevation: 4 },
  sliderThumbInner: { flex: 1, borderRadius: 8 },
  sliderCaption: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 12 },
  sliderCapText: { fontSize: 11, color: C.inkFaint },

  /* deductions total */
  totalCard: { backgroundColor: C.card, borderWidth: 1, borderColor: C.line, borderRadius: 16, paddingVertical: 14, paddingHorizontal: 16, alignItems: 'center', marginBottom: 18 },
  totalLabel: { fontSize: 12, color: C.inkFaint, fontWeight: '600', marginBottom: 4 },
  totalValue: { fontSize: 26, fontWeight: '700', color: C.teal900 },

  sliderList: { gap: 18 },
  sliderRow: { gap: 8 },
  sliderRowHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  sliderRowLabel: { fontSize: 12.5, color: C.inkDim, fontWeight: '600', flex: 1 },
  sliderRowValue: { fontSize: 13, color: C.ink, fontWeight: '700' },

  /* race */
  raceTrack: { marginTop: 34, gap: 26 },
  raceLane: { position: 'relative' },
  raceTag: { fontSize: 12, fontWeight: '600', color: C.inkDim, marginBottom: 8 },
  racePath: { height: 2, backgroundColor: C.line, borderRadius: 100, position: 'relative', marginRight: 4 },
  raceRunner: { position: 'absolute', top: -18, fontSize: 26 },
  raceFlag: { position: 'absolute', right: -12, top: -22, fontSize: 22 },
  raceCaption: { textAlign: 'center', fontSize: 13, color: C.inkDim, marginTop: 30, fontWeight: '500', minHeight: 20 },

  /* result */
  winnerBadge: { alignSelf: 'center', backgroundColor: C.mintLight, borderWidth: 1.5, borderColor: C.mint, borderRadius: 100, paddingVertical: 9, paddingHorizontal: 16, marginTop: 4 },
  winnerBadgeText: { fontSize: 14, fontWeight: '700', color: C.teal900 },
  nwBar: { flexDirection: 'row', height: 14, borderRadius: 100, overflow: 'hidden', backgroundColor: C.line, marginTop: 6 },
  nwLegend: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 10 },
  nwLegendItem: { flexDirection: 'row', alignItems: 'center' },
  dotMint: { width: 8, height: 8, borderRadius: 4, backgroundColor: C.mint, marginRight: 5 },
  dotGold: { width: 8, height: 8, borderRadius: 4, backgroundColor: C.gold, marginRight: 5 },
  nwLegendText: { fontSize: 11.5, color: C.inkDim },
  nwLegendStrong: { fontSize: 12, color: C.ink, fontWeight: '700' },
  savingsCallout: { textAlign: 'center', marginTop: 18, fontSize: 16, fontWeight: '700', color: C.teal700 },

  /* report paper */
  reportPaperWrap: { alignItems: 'center', marginTop: 30 },
  reportPaper: {
    width: 160,
    minHeight: 190,
    backgroundColor: C.card,
    borderWidth: 1,
    borderColor: C.line,
    borderRadius: 10,
    padding: 18,
    shadowColor: C.teal900,
    shadowOpacity: 0.1,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 6 },
    position: 'relative',
    elevation: 4,
  },
  reportLine: { height: 8, borderRadius: 4, backgroundColor: C.line, marginBottom: 12 },
  reportStamp: { position: 'absolute', bottom: -18, right: -18, fontSize: 38 },

  /* review card (report card) */
  reviewCard: { backgroundColor: C.card, borderWidth: 1, borderColor: C.line, borderRadius: 16, paddingHorizontal: 16, marginTop: 22 },
  reviewRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 13, borderBottomWidth: 1, borderBottomColor: C.line },
  reviewRowLast: { borderBottomWidth: 0 },
  reviewKey: { fontSize: 13, color: C.inkDim },
  reviewValue: { fontSize: 13, color: C.ink, fontWeight: '700' },
  reviewValueHi: { fontSize: 14, color: C.teal700, fontWeight: '700' },

  /* success badge */
  successBadge: { width: 64, height: 64, borderRadius: 32, alignSelf: 'center', marginTop: 20, alignItems: 'center', justifyContent: 'center', overflow: 'hidden', shadowColor: C.teal700, shadowOpacity: 0.3, shadowRadius: 12, shadowOffset: { width: 0, height: 8 }, elevation: 6 },

  /* doc card */
  docCard: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: C.card, borderWidth: 1, borderColor: C.line, borderRadius: 16, padding: 13, marginTop: 16 },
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
