import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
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
import Svg, { Circle, G, Path, Rect, LinearGradient as SvgLinearGradient, Stop, Defs, Line } from 'react-native-svg';
import MobileSafeScreen from '../components/MobileSafeScreen';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import { uiDelay } from '../lib/uiTiming';
import { useAuth } from '../lib/session';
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

type CatKey = 'meal' | 'fuel' | 'wellness' | 'shopping' | 'mobile';

interface Category { key: CatKey; label: string; emoji: string; allocated: number; }

const INITIAL: Category[] = [
  { key: 'meal', label: 'Meal', emoji: '🍔', allocated: 3000 },
  { key: 'fuel', label: 'Fuel', emoji: '⛽', allocated: 2500 },
  { key: 'wellness', label: 'Wellness', emoji: '💊', allocated: 1000 },
  { key: 'shopping', label: 'Shopping', emoji: '🛍️', allocated: 1500 },
  { key: 'mobile', label: 'Mobile', emoji: '📱', allocated: 500 },
];

const CAT_LINES: Record<CatKey, string> = {
  meal: 'Bon appétit! 🍔',
  fuel: "Fill 'er up! ⛽",
  wellness: 'Self-care time 💆',
  shopping: 'Treat yourself 🛍️',
  mobile: 'Stay connected 📱',
};

interface SpendItem { id: string; category: CatKey; merchant: string; amount: number; }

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

/* ---------- Card chip SVG ---------- */
function CardChip() {
  return (
    <Svg width={30} height={22} viewBox="0 0 26 18">
      <Defs>
        <SvgLinearGradient id="chipGrad" x1="0" y1="0" x2="1" y2="1">
          <Stop offset="0%" stopColor="#FBD98B" />
          <Stop offset="100%" stopColor="#E7A93C" />
        </SvgLinearGradient>
      </Defs>
      <Rect x={0.5} y={0.5} width={25} height={17} rx={3} fill="url(#chipGrad)" stroke="#B9812A" strokeWidth={0.5} />
      <Line x1={0.5} y1={6} x2={25.5} y2={6} stroke="#B9812A" strokeWidth={0.6} />
      <Line x1={0.5} y1={12} x2={25.5} y2={12} stroke="#B9812A" strokeWidth={0.6} />
      <Line x1={9} y1={0.5} x2={9} y2={17.5} stroke="#B9812A" strokeWidth={0.6} />
      <Line x1={17} y1={0.5} x2={17} y2={17.5} stroke="#B9812A" strokeWidth={0.6} />
    </Svg>
  );
}

/* ---------- Swipe scene (POS + card + spark) ---------- */
function SwipeScene() {
  const swipe = useRef(new Animated.Value(0)).current;
  const spark = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const running: Animated.CompositeAnimation[] = [];
    running[running.length] = Animated.loop(
      Animated.timing(swipe, { toValue: 1, duration: 1100, easing: Easing.inOut(Easing.cubic), useNativeDriver: false })
    );
    running[running.length] = Animated.loop(
      Animated.sequence([
        Animated.delay(500),
        Animated.timing(spark, { toValue: 1, duration: 200, useNativeDriver: true }),
        Animated.timing(spark, { toValue: 0, duration: 200, useNativeDriver: true }),
        Animated.delay(700),
      ])
    );
    running.forEach((animation) => animation.start());
    return () => running.forEach((animation) => animation.stop());
  }, [swipe, spark]);
  const cardLeft = swipe.interpolate({ inputRange: [0, 1], outputRange: ['15%', '75%'] });
  const cardOpacity = swipe.interpolate({ inputRange: [0, 0.1, 0.9, 1], outputRange: [0, 1, 1, 0] });
  const cardRotate = swipe.interpolate({ inputRange: [0, 0.5, 1], outputRange: ['-6deg', '0deg', '6deg'] });
  const sparkScale = spark.interpolate({ inputRange: [0, 1], outputRange: [0.4, 1.2] });
  const sparkOpacity = spark.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0, 1, 0] });
  return (
    <View style={styles.swipeScene}>
      <Text style={{ fontSize: 64 }}>🏪</Text>
      <Animated.Text style={{ position: 'absolute', top: '30%', fontSize: 38, left: cardLeft, opacity: cardOpacity, transform: [{ rotate: cardRotate }] } as any}>
        💳
      </Animated.Text>
      <Animated.Text style={{ position: 'absolute', top: '20%', left: '56%', fontSize: 20, opacity: sparkOpacity, transform: [{ scale: sparkScale }] } as any}>
        ✨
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
export default function MyCard() {
  // NOTE: there is no prepaid-card / perks API yet. Everything on this screen except the
  // cardholder name is a PREVIEW, and card payments are disabled until a real card is issued.
  const { user } = useAuth();
  const holderName = String(user?.name || 'Your name').toUpperCase();
  const [view, setView] = useState<'home' | 'wizard'>('home');
  const [step, setStep] = useState(1);
  const [spent, setSpent] = useState<Record<CatKey, number>>({ meal: 0, fuel: 0, wellness: 0, shopping: 0, mobile: 0 });
  const [history, setHistory] = useState<SpendItem[]>([]);
  const [category, setCategory] = useState<Category | null>(null);
  const [catLine, setCatLine] = useState("Where's the money going today? 🤔");
  const [merchant, setMerchant] = useState('');
  const [amount, setAmount] = useState('');
  const [txnId, setTxnId] = useState('CARD-000000');
  const [processCap, setProcessCap] = useState('Sliding your card through…');

  const remaining = useMemo(() => (cat: CatKey) => {
    const meta = INITIAL.find((c) => c.key === cat);
    return (meta?.allocated || 0) - (spent[cat] || 0);
  }, [spent]);

  const totalAllocated = useMemo(
    () => INITIAL.reduce((s, c) => s + c.allocated, 0),
    []
  );

  const amountNum = parseFloat(amount) || 0;
  const step2Valid = merchant.trim().length > 0 && amountNum > 0 && category && amountNum <= remaining(category.key);
  const step2Over = category && amountNum > remaining(category.key);

  /* ---- swipe animation + auto-advance ---- */
  useEffect(() => {
    if (view !== 'wizard' || step !== 4) return;
    const caps = ['Sliding your card through…', 'Beep boop, approving…', 'Almost there…'];
    setProcessCap(caps[0]);
    const t1 = setTimeout(() => setProcessCap(caps[1]), uiDelay(750));
    const t2 = setTimeout(() => setProcessCap(caps[2]), uiDelay(1500));
    const t3 = setTimeout(() => setStep(5), uiDelay(2300));
    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
      clearTimeout(t3);
    };
  }, [view, step]);

  /* ---- record spend on entering success ---- */
  useEffect(() => {
    if (view !== 'wizard' || step !== 5 || !category) return;
    setSpent((cur) => ({ ...cur, [category.key]: cur[category.key] + amountNum }));
    setHistory((cur) => [
      { id: String(Date.now()), category: category.key, merchant: merchant.trim(), amount: amountNum },
      ...cur,
    ]);
    setTxnId(`CARD-${Math.floor(100000 + Math.random() * 900000)}`);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, step]);

  const openWizard = () => {
    showAlert('Coming soon', 'Card payments will be available once your employer activates your Advance Pay card.');
    return;
    setView('wizard');
    setStep(1);
    setCategory(null);
    setCatLine("Where's the money going today? 🤔");
    setMerchant('');
    setAmount('');
  };

  const closeWizard = () => {
    setView('home');
  };

  const pickCategory = (c: Category) => {
    setCategory(c);
    setCatLine(CAT_LINES[c.key]);
  };

  const goNext = () => {
    if (step === 5) {
      showAlert('Recorded', `Spent ${fmt(amountNum)} on ${category?.label} ✓`);
      closeWizard();
      return;
    }
    setStep((s) => Math.min(5, s + 1));
  };
  const goBack = () => {
    if (step === 1) {
      closeWizard();
      return;
    }
    if (step === 4) return;
    setStep((s) => Math.max(1, s - 1));
  };

  const nextDisabled =
    (step === 1 && !category) ||
    (step === 2 && !step2Valid);
  const nextLabel = step === 3 ? 'Pay now' : step === 5 ? 'Done' : 'Continue';
  const hideFooter = step === 4;
  const progressPct = (step / 5) * 100;

  /* =============== HOME VIEW =============== */
  if (view === 'home') {
    return (
      <MobileSafeScreen style={{ backgroundColor: C.bg, flex: 1 }}>
        <View style={styles.head}>
          <TouchableOpacity style={styles.headBtn} onPress={() => router.replace('/dashboard')}>
            <Ionicons name="chevron-back" size={18} color={C.inkDim} />
          </TouchableOpacity>
          <Text style={styles.headTitle}>My Card</Text>
          <View style={styles.headBtn} />
        </View>

        <ScrollView contentContainerStyle={{ paddingHorizontal: 22, paddingBottom: 40 }} showsVerticalScrollIndicator={false}>
          {/* Prepaid card */}
          <View style={styles.prepaidWrap}>
            <LinearGradient colors={[C.teal900, C.teal700]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.prepaidCard}>
              <View style={styles.prepaidTop}>
                <Text style={styles.prepaidBrand}>ADVANCE  PAY</Text>
                <CardChip />
              </View>
              <Text style={styles.prepaidNumber}>••••  ••••  ••••  ••••</Text>
              <View style={styles.prepaidBottom}>
                <View>
                  <Text style={styles.prepaidLabel}>Cardholder</Text>
                  <Text style={styles.prepaidValue}>{holderName}</Text>
                </View>
                <View style={{ alignItems: 'flex-end' }}>
                  <Text style={styles.prepaidLabel}>Valid thru</Text>
                  <Text style={styles.prepaidValue}>--/--</Text>
                </View>
              </View>
              <View style={styles.prepaidBadge}>
                <Text style={styles.prepaidBadgeText}>Preview · Not active yet</Text>
              </View>
            </LinearGradient>
          </View>

          {/* Mascot bubble */}
          <View style={[styles.mascotRow, { marginTop: 18 }]}>
            <Mascot mouth="big" />
            <View style={styles.bubble}>
              <Text style={styles.bubbleText}>Your employer card is coming soon. Amounts below are examples.</Text>
            </View>
          </View>

          {/* Total perks */}
          <View style={styles.totalRow}>
            <Text style={styles.totalLabel}>Example perks (preview)</Text>
            <Text style={styles.totalValue}>{fmt(totalAllocated)}</Text>
          </View>

          {/* Balances grid */}
          <View style={styles.catGrid}>
            {INITIAL.map((c) => {
              const rem = remaining(c.key);
              const low = rem <= 0;
              return (
                <View key={c.key} style={styles.catItem}>
                  <Text style={{ fontSize: 22 }}>{c.emoji}</Text>
                  <Text style={styles.catName}>{c.label}</Text>
                  <Text style={[styles.catAmt, low && { color: '#B3483F' }]}>{fmt(rem)}</Text>
                </View>
              );
            })}
          </View>

          {/* Spend button */}
          <TouchableOpacity onPress={openWizard} activeOpacity={0.9} style={{ marginTop: 20 }}>
            <LinearGradient colors={[C.mint, C.teal700]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.spendBtn}>
              <Text style={styles.spendPlus}>💳</Text>
              <Text style={styles.spendText}>Spend from card</Text>
            </LinearGradient>
          </TouchableOpacity>

          {/* Recent spends */}
          <Text style={styles.sectionTitle}>Recent card spends</Text>
          {history.length === 0 ? (
            <View style={styles.emptyBox}>
              <Text style={{ fontSize: 40 }}>💳</Text>
              <Text style={styles.emptyTitle}>No spends yet</Text>
              <Text style={styles.emptySub}>Your first purchase will show up here</Text>
            </View>
          ) : (
            <View style={{ gap: 10 }}>
              {history.map((h) => {
                const meta = INITIAL.find((c) => c.key === h.category);
                return (
                  <View key={h.id} style={styles.histRow}>
                    <View style={styles.histIcon}>
                      <Text style={{ fontSize: 16 }}>{meta?.emoji}</Text>
                    </View>
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text style={styles.histTitle} numberOfLines={1}>{h.merchant}</Text>
                      <Text style={styles.histSub}>{meta?.label}</Text>
                    </View>
                    <View style={{ alignItems: 'flex-end' }}>
                      <Text style={styles.histAmt}>-{fmt(h.amount)}</Text>
                      <View style={styles.histBadge}>
                        <Text style={styles.histBadgeText}>Success</Text>
                      </View>
                    </View>
                  </View>
                );
              })}
            </View>
          )}
          <LendingPartner />
        </ScrollView>
      </MobileSafeScreen>
    );
  }

  /* =============== SPEND WIZARD =============== */
  return (
    <MobileSafeScreen style={{ backgroundColor: C.bg, flex: 1 }}>
      <View style={styles.head}>
        <TouchableOpacity style={styles.headBtn} onPress={goBack} disabled={step === 4}>
          <Ionicons name="chevron-back" size={18} color={C.inkDim} />
        </TouchableOpacity>
        <View style={styles.headProgress}>
          <LinearGradient colors={[C.mint, C.teal700]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={[styles.headProgressFill, { width: `${progressPct}%` }]} />
        </View>
        {step !== 4 ? (
          <TouchableOpacity style={styles.headBtn} onPress={closeWizard}>
            <Ionicons name="close" size={18} color={C.inkDim} />
          </TouchableOpacity>
        ) : (
          <View style={styles.headBtn} />
        )}
      </View>

      <ScrollView style={{ flex: 1, paddingHorizontal: 22 }} contentContainerStyle={{ paddingBottom: 40 }} keyboardShouldPersistTaps="handled">
        {/* STEP 1 — Category */}
        {step === 1 && (
          <View>
            <View style={styles.mascotRow}>
              <Mascot />
              <View style={styles.bubble}>
                <Text style={styles.bubbleText}>{catLine}</Text>
              </View>
            </View>
            <Text style={styles.title}>Spend from which perk?</Text>
            <View style={styles.wizCatGrid}>
              {INITIAL.map((c) => (
                <TouchableOpacity
                  key={c.key}
                  onPress={() => pickCategory(c)}
                  style={[styles.wizCatCard, category?.key === c.key && styles.wizCatCardActive]}
                >
                  <Text style={{ fontSize: 22 }}>{c.emoji}</Text>
                  <Text style={styles.wizCatLabel}>{c.label}</Text>
                </TouchableOpacity>
              ))}
            </View>
            {category && (
              <Text style={styles.remainingHint}>
                You have {fmt(remaining(category.key))} left in {category.label} this month
              </Text>
            )}
          </View>
        )}

        {/* STEP 2 — Merchant + amount */}
        {step === 2 && category && (
          <View>
            <View style={styles.mascotRow}>
              <Mascot mouth="wink" />
              <View style={styles.bubble}>
                <Text style={styles.bubbleText}>{step2Over ? "Whoa, that's more than you've got left 😅" : "Who's getting your money? 🕵️"}</Text>
              </View>
            </View>
            <Text style={styles.title}>Where and how much?</Text>
            <Text style={styles.fieldLabel}>Merchant / place</Text>
            <View style={styles.fieldBox}>
              <TextInput
                style={styles.input}
                value={merchant}
                onChangeText={setMerchant}
                placeholder="e.g. Corner Café"
                placeholderTextColor={C.inkFaint}
              />
            </View>
            <Text style={[styles.fieldLabel, { marginTop: 14 }]}>Amount ({fmt(remaining(category.key))} available)</Text>
            <View style={[styles.fieldBox, step2Over && { borderColor: '#B94A40' }]}>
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
            <Text style={styles.remainingHint}>Available in {category.label}: {fmt(remaining(category.key))}</Text>
          </View>
        )}

        {/* STEP 3 — Review */}
        {step === 3 && category && (
          <View>
            <View style={styles.mascotRow}>
              <Mascot mouth="flat" />
              <View style={styles.bubble}>
                <Text style={styles.bubbleText}>Let's make sure this checks out 🧐</Text>
              </View>
            </View>
            <Text style={styles.title}>Confirm your spend</Text>
            <View style={styles.reviewCard}>
              <View style={styles.reviewRow}>
                <Text style={styles.reviewKey}>Category</Text>
                <Text style={styles.reviewValue}>{category.emoji} {category.label}</Text>
              </View>
              <View style={styles.reviewRow}>
                <Text style={styles.reviewKey}>Merchant</Text>
                <Text style={styles.reviewValue}>{merchant}</Text>
              </View>
              <View style={styles.reviewRow}>
                <Text style={styles.reviewKey}>Amount</Text>
                <Text style={styles.reviewValueHi}>{fmt(amountNum)}</Text>
              </View>
              <View style={[styles.reviewRow, styles.reviewRowLast]}>
                <Text style={styles.reviewKey}>Remaining after</Text>
                <Text style={styles.reviewValue}>{fmt(remaining(category.key) - amountNum)}</Text>
              </View>
            </View>
          </View>
        )}

        {/* STEP 4 — Swipe animation */}
        {step === 4 && (
          <View>
            <Text style={[styles.title, { textAlign: 'center' }]}>Swiping your card…</Text>
            <SwipeScene />
            <Text style={styles.stepCaption}>{processCap}</Text>
          </View>
        )}

        {/* STEP 5 — Success */}
        {step === 5 && category && (
          <View style={{ position: 'relative', paddingTop: 8 }}>
            <View style={{ position: 'absolute', top: 0, left: 0, right: 0, height: 420 }}>
              <Confetti />
            </View>
            <View style={styles.successBadge}>
              <LinearGradient colors={[C.mint, C.teal700]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
              <Ionicons name="checkmark" size={34} color="#fff" />
            </View>
            <Text style={[styles.title, { textAlign: 'center' }]}>Payment successful!</Text>
            <View style={styles.mascotRow}>
              <Mascot mouth="big" />
              <View style={styles.bubble}>
                <Text style={styles.bubbleText}>Swiped and sorted ✅</Text>
              </View>
            </View>
            <View style={[styles.reviewCard, { marginTop: 16 }]}>
              <View style={styles.reviewRow}>
                <Text style={styles.reviewKey}>Merchant</Text>
                <Text style={styles.reviewValue}>{merchant}</Text>
              </View>
              <View style={styles.reviewRow}>
                <Text style={styles.reviewKey}>Category</Text>
                <Text style={styles.reviewValue}>{category.emoji} {category.label}</Text>
              </View>
              <View style={[styles.reviewRow, styles.reviewRowLast]}>
                <Text style={styles.reviewKey}>Amount paid</Text>
                <Text style={styles.reviewValueHi}>{fmt(amountNum)}</Text>
              </View>
            </View>
            <Text style={styles.txnLine}>Transaction ID: {txnId}</Text>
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
  headTitle: { flex: 1, textAlign: 'center', fontSize: 15, fontWeight: '700', color: C.teal900 },
  headProgress: { flex: 1, height: 6, borderRadius: 100, backgroundColor: C.line, overflow: 'hidden' },
  headProgressFill: { height: '100%', borderRadius: 100 },

  /* prepaid card */
  prepaidWrap: {
    borderRadius: 18,
    overflow: 'hidden',
    marginTop: 8,
    shadowColor: C.teal900,
    shadowOpacity: 0.4,
    shadowRadius: 22,
    shadowOffset: { width: 0, height: 12 },
    elevation: 8,
  },
  prepaidCard: {
    padding: 20,
    borderRadius: 18,
    position: 'relative',
    overflow: 'hidden',
  },
  prepaidTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  prepaidBrand: { color: '#fff', fontSize: 13, fontWeight: '700', letterSpacing: 0.5 },
  prepaidNumber: { color: '#fff', fontSize: 18, fontWeight: '700', letterSpacing: 2, marginTop: 22 },
  prepaidBottom: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-end', marginTop: 18 },
  prepaidLabel: { color: 'rgba(255,255,255,0.6)', fontSize: 9.5, fontWeight: '600', letterSpacing: 0.4, textTransform: 'uppercase' },
  prepaidValue: { color: '#fff', fontSize: 12.5, fontWeight: '600', marginTop: 3 },
  prepaidBadge: {
    position: 'absolute',
    top: 18,
    right: 66, // leave room for the chip on the right
    backgroundColor: 'rgba(255,255,255,0.16)',
    borderRadius: 100,
    paddingHorizontal: 9,
    paddingVertical: 4,
  },
  prepaidBadgeText: { color: '#fff', fontSize: 9.5, fontWeight: '700', letterSpacing: 0.3 },

  /* mascot */
  mascotRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  bubble: { backgroundColor: C.card, borderWidth: 1, borderColor: C.line, borderRadius: 14, borderTopLeftRadius: 4, paddingHorizontal: 13, paddingVertical: 9, flexShrink: 1 },
  bubbleText: { fontSize: 12.5, color: C.ink, fontWeight: '500' },

  /* total row */
  totalRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 18 },
  totalLabel: { fontSize: 12.5, color: C.inkDim, fontWeight: '600' },
  totalValue: { fontSize: 18, fontWeight: '700', color: C.teal900 },

  /* balance grid */
  catGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: 12 },
  catItem: {
    width: '31.5%',
    backgroundColor: C.card,
    borderWidth: 1,
    borderColor: C.line,
    borderRadius: 14,
    paddingVertical: 14,
    paddingHorizontal: 6,
    alignItems: 'center',
  },
  catName: { fontSize: 10.5, color: C.inkDim, fontWeight: '600', marginTop: 4 },
  catAmt: { fontSize: 13, color: C.teal700, fontWeight: '700', marginTop: 3 },

  /* spend button */
  spendBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingVertical: 14, borderRadius: 14, shadowColor: C.teal700, shadowOpacity: 0.25, shadowRadius: 12, shadowOffset: { width: 0, height: 8 }, elevation: 4 },
  spendPlus: { fontSize: 18 },
  spendText: { color: '#fff', fontSize: 14.5, fontWeight: '700' },

  /* section title */
  sectionTitle: { fontSize: 14, fontWeight: '700', color: C.teal900, marginTop: 24, marginBottom: 12 },

  /* history */
  emptyBox: { alignItems: 'center', paddingVertical: 30, backgroundColor: C.card, borderWidth: 1, borderColor: C.line, borderRadius: 16 },
  emptyTitle: { fontSize: 14, fontWeight: '700', color: C.teal900, marginTop: 10 },
  emptySub: { fontSize: 12, color: C.inkFaint, marginTop: 3 },

  histRow: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: C.card, borderWidth: 1, borderColor: C.line, borderRadius: 14, padding: 12 },
  histIcon: { width: 36, height: 36, borderRadius: 10, backgroundColor: C.mintLight, alignItems: 'center', justifyContent: 'center' },
  histTitle: { fontSize: 13, fontWeight: '700', color: C.ink },
  histSub: { fontSize: 11, color: C.inkFaint, marginTop: 2 },
  histAmt: { fontSize: 13.5, fontWeight: '700', color: C.ink },
  histBadge: { backgroundColor: C.mintLight, borderRadius: 100, paddingHorizontal: 8, paddingVertical: 2, marginTop: 4 },
  histBadgeText: { fontSize: 10, color: C.teal700, fontWeight: '700' },

  /* wizard title */
  title: { fontSize: 19, fontWeight: '700', color: C.teal900, marginTop: 14, marginBottom: 18, lineHeight: 25 },

  /* wizard cat grid */
  wizCatGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  wizCatCard: { width: '31.5%', paddingVertical: 16, paddingHorizontal: 4, borderRadius: 14, borderWidth: 1.5, borderColor: C.line, backgroundColor: C.card, alignItems: 'center', gap: 6 },
  wizCatCardActive: { borderColor: C.mint, backgroundColor: C.mintLight },
  wizCatLabel: { fontSize: 11, fontWeight: '600', color: C.inkDim },

  remainingHint: { textAlign: 'center', fontSize: 12.5, color: C.inkDim, marginTop: 14, fontWeight: '500' },

  /* fields */
  fieldLabel: { fontSize: 12, color: C.inkDim, fontWeight: '600', marginBottom: 6 },
  fieldBox: { flexDirection: 'row', alignItems: 'center', backgroundColor: C.card, borderWidth: 1.5, borderColor: C.line, borderRadius: 14, paddingHorizontal: 15 },
  input: { flex: 1, paddingVertical: 13, fontSize: 14.5, color: C.ink },
  prefix: { fontSize: 14, color: C.inkDim, fontWeight: '600', paddingRight: 9, borderRightWidth: 1, borderRightColor: C.line },

  /* swipe scene */
  swipeScene: { position: 'relative', height: 140, alignItems: 'center', justifyContent: 'center', marginTop: 30 },
  stepCaption: { textAlign: 'center', fontSize: 13, color: C.inkDim, marginTop: 24, fontWeight: '500' },

  /* review */
  reviewCard: { backgroundColor: C.card, borderWidth: 1, borderColor: C.line, borderRadius: 16, paddingHorizontal: 16 },
  reviewRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 13, borderBottomWidth: 1, borderBottomColor: C.line, gap: 12 },
  reviewRowLast: { borderBottomWidth: 0 },
  reviewKey: { fontSize: 13, color: C.inkDim },
  reviewValue: { fontSize: 13, color: C.ink, fontWeight: '700', textAlign: 'right', flexShrink: 1 },
  reviewValueHi: { fontSize: 15, color: C.teal700, fontWeight: '700' },

  /* success */
  successBadge: { width: 64, height: 64, borderRadius: 32, alignSelf: 'center', marginTop: 20, alignItems: 'center', justifyContent: 'center', overflow: 'hidden', shadowColor: C.teal700, shadowOpacity: 0.3, shadowRadius: 12, shadowOffset: { width: 0, height: 8 }, elevation: 6 },
  txnLine: { textAlign: 'center', fontSize: 12, color: C.inkFaint, marginTop: 14 },

  /* footer */
  footer: { paddingHorizontal: 22, paddingVertical: 16, backgroundColor: C.bg },
  nextWrap: { borderRadius: 14, overflow: 'hidden', shadowColor: C.teal700, shadowOpacity: 0.2, shadowRadius: 14, shadowOffset: { width: 0, height: 10 }, elevation: 4 },
  nextBtn: { paddingVertical: 15, alignItems: 'center', justifyContent: 'center', borderRadius: 14 },
  nextText: { color: '#fff', fontSize: 15, fontWeight: '700' },
});
