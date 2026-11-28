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
  TextInput,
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
  shirt: '#BFE3F5',
  tie: '#1F3A5F',
  hair: '#3B2A20',
  skin: '#F2C29B',
};

const showAlert = (title: string, message: string) => {
  if (Platform.OS === 'web') window.alert(`${title}\n${message}`);
  else Alert.alert(title, message);
};

const fmt = (n: number) => 'Rs. ' + Math.round(n).toLocaleString('en-IN');

const CATEGORIES = [
  { cat: 'New Phone', emoji: '📱', line: 'Ooh, shiny 😍' },
  { cat: 'Vacation', emoji: '✈️', line: 'Pack your bags! 🌴' },
  { cat: 'Emergency Fund', emoji: '🚨', line: 'Smart move, future you says thanks 🙏' },
  { cat: 'Gadget', emoji: '🎧', line: 'Treat yourself to some tech 🎉' },
  { cat: 'Wedding', emoji: '💍', line: 'Aww, congrats! 🎊' },
  { cat: 'Custom Goal', emoji: '✏️', line: 'A mystery goal, I like it 🕵️' },
];

const AMOUNT_CHIPS = [10000, 25000, 50000, 100000];
const GROW_STAGES = ['🌱', '🌿', '🪴', '🌳'];
const GROW_CAPTIONS = [
  'Planting your goal…',
  'Adding some sunshine…',
  'Watching it grow…',
  'Almost bloomed…',
];

function targetDateLabel(months: number) {
  const d = new Date();
  d.setMonth(d.getMonth() + months);
  return d.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
}

function targetDateISO(months: number) {
  const d = new Date();
  d.setMonth(d.getMonth() + months);
  return d.toISOString().slice(0, 10);
}

/* ---------- Mascot (emoji fallback matching design character) ---------- */
function Mascot({ size = 46, mouth = 'smile' }: { size?: number; mouth?: 'smile' | 'flat' | 'big' | 'wink' }) {
  const face = mouth === 'wink' ? '😉' : mouth === 'big' ? '😄' : mouth === 'flat' ? '😐' : '🙂';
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
        backgroundColor: C.mintLight,
        alignItems: 'center',
        justifyContent: 'center',
        transform: [{ translateY }],
      }}
    >
      <Text style={{ fontSize: size * 0.6 }}>{face}</Text>
    </Animated.View>
  );
}

/* ---------- Custom pan slider ---------- */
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
  const pct = width > 0 ? (value - min) / (max - min) : 0;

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
        <LinearGradient
          colors={[C.mint, C.teal700]}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={styles.sliderThumbInner}
        />
      </View>
    </View>
  );
}

/* ---------- Swipe-to-plant ---------- */
function SwipeToPlant({ onComplete }: { onComplete: () => void }) {
  const [trackWidth, setTrackWidth] = useState(0);
  const translateX = useRef(new Animated.Value(0)).current;
  const fillAnim = useRef(new Animated.Value(0)).current;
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
            onComplete();
          });
          Animated.timing(fillAnim, { toValue: maxX + 52, duration: 150, useNativeDriver: false }).start();
        } else {
          Animated.timing(translateX, { toValue: 0, duration: 250, useNativeDriver: false }).start();
          Animated.timing(fillAnim, { toValue: 52, duration: 250, useNativeDriver: false }).start();
        }
      },
    })
  ).current;

  useEffect(() => {
    fillAnim.setValue(52);
  }, [fillAnim]);

  return (
    <View
      style={styles.swipeTrack}
      onLayout={(e) => setTrackWidth(e.nativeEvent.layout.width)}
    >
      <Animated.View style={[styles.swipeFillWrap, { width: fillAnim }]}>
        <LinearGradient
          colors={[C.mintLight, C.mint]}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 0 }}
          style={StyleSheet.absoluteFill}
        />
      </Animated.View>
      <Text style={styles.swipeLabel}>Swipe to plant your goal</Text>
      <Animated.View
        style={[styles.swipeThumb, { transform: [{ translateX }] }]}
        {...responder.panHandlers}
      >
        <LinearGradient
          colors={[C.mint, C.teal700]}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={styles.swipeThumbInner}
        >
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
          Animated.timing(p.anim, {
            toValue: 1,
            duration: p.dur,
            easing: Easing.linear,
            useNativeDriver: true,
          }),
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

export default function GoalTracker() {
  const [checking, setChecking] = useState(true);
  const [saving, setSaving] = useState(false);
  const [user, setUser] = useState<any>(null);
  const [existingGoal, setExistingGoal] = useState<any>(null);
  // 'saved' = show the saved goal (when there is one); 'new' = the set-a-goal steps
  const [mode, setMode] = useState<'saved' | 'new'>('new');
  const [addAmount, setAddAmount] = useState('');
  const [adding, setAdding] = useState(false);

  const [step, setStep] = useState(1);
  const [category, setCategory] = useState<string | null>(null);
  const [catLine, setCatLine] = useState('Dream big, save smart 💫');
  const [goalName, setGoalName] = useState('');
  const [nameAuto, setNameAuto] = useState(true);
  const [amount, setAmount] = useState(20000);
  const [months, setMonths] = useState(6);

  const [growIdx, setGrowIdx] = useState(0);
  const growAnim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    (async () => {
      try {
        const userData = await AsyncStorage.getItem('user');
        if (userData) {
          const parsed = JSON.parse(userData);
          setUser(parsed);
          try {
            // never from the cache: a goal saved a moment ago must show
            const res = await axios.get(`${BACKEND_URL}/api/wallet/goal/${parsed.employee_id}`, { noCache: true } as any);
            if (res.data?.goal) {
              setExistingGoal(res.data.goal);
              setMode('saved');
            }
          } catch {}
        }
      } finally {
        setChecking(false);
      }
    })();
  }, []);

  const monthlySave = useMemo(() => amount / Math.max(1, months), [amount, months]);

  const amountBubble = useMemo(() => {
    if (amount >= 75000) return 'Big dreams need big plans 🚀';
    if (amount <= 10000) return 'Nice and achievable 👍';
    return "Solid goal, let's do it 💪";
  }, [amount]);

  const monthsBubble = useMemo(() => {
    if (months <= 3) return 'Fast track, nice hustle ⚡';
    if (months >= 15) return 'Slow and steady wins the race 🐢';
    return 'A comfortable pace 😊';
  }, [months]);

  const displayName = goalName.trim() || category || 'My Goal';

  const setCat = (c: (typeof CATEGORIES)[number]) => {
    setCategory(c.cat);
    setCatLine(c.line);
    if (!goalName || nameAuto) {
      setGoalName(c.cat === 'Custom Goal' ? '' : c.cat);
      setNameAuto(true);
    }
  };

  const onNameChange = (v: string) => {
    setGoalName(v);
    setNameAuto(false);
  };

  const runGrowth = () => {
    setGrowIdx(0);
    let i = 0;
    const tick = () => {
      setGrowIdx(i);
      growAnim.setValue(0);
      Animated.timing(growAnim, {
        toValue: 1,
        duration: 400,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }).start();
      i++;
      if (i < GROW_STAGES.length) setTimeout(tick, uiDelay(700));
      else setTimeout(() => setStep(7), uiDelay(900));
    };
    tick();
  };

  const saveToBackend = async () => {
    if (!user?.employee_id) return true;
    setSaving(true);
    try {
      const res = await axios.post(`${BACKEND_URL}/api/wallet/goal`, {
        employee_id: user.employee_id,
        title: displayName,
        target_amount: amount,
        target_date: targetDateISO(months),
      });
      if (res.data?.goal) setExistingGoal(res.data.goal);
      return true;
    } catch (error: any) {
      showAlert('Error', error.response?.data?.detail || 'Failed to save goal');
      return false;
    } finally {
      setSaving(false);
    }
  };

  const onSwipeComplete = async () => {
    const ok = await saveToBackend();
    if (ok) {
      setStep(6);
      setTimeout(runGrowth, uiDelay(250));
    }
  };

  const goNext = () => {
    if (step === 7) {
      // reset and show the saved goal
      setStep(1);
      setCategory(null);
      setCatLine('Dream big, save smart 💫');
      setGoalName('');
      setNameAuto(true);
      setAmount(20000);
      setMonths(6);
      if (existingGoal) setMode('saved');
      else router.back();
      return;
    }
    setStep((s) => Math.min(7, s + 1));
  };
  const goBack = () => {
    if (step === 1) {
      if (existingGoal) setMode('saved');
      else router.back();
      return;
    }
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

  const addSavings = async () => {
    const n = Math.round(Number(addAmount.replace(/[^0-9.]/g, '')));
    if (!n || n <= 0 || !user?.employee_id) return;
    setAdding(true);
    try {
      const res = await axios.post(`${BACKEND_URL}/api/wallet/goal/contribute`, { employee_id: user.employee_id, amount: n });
      if (res.data?.goal) setExistingGoal(res.data.goal);
      setAddAmount('');
    } catch (error: any) {
      showAlert('Error', error.response?.data?.detail || 'Could not add to your goal');
    } finally {
      setAdding(false);
    }
  };

  if (mode === 'saved' && existingGoal) {
    const g = existingGoal;
    const target = Number(g.target_amount || 0);
    const saved = Number(g.saved_amount || 0);
    const pct = target > 0 ? Math.min(100, Math.round((saved / target) * 100)) : 0;
    const end = g.target_date ? new Date(g.target_date) : null;
    const monthsLeft = end ? Math.max(0, (end.getFullYear() - new Date().getFullYear()) * 12 + end.getMonth() - new Date().getMonth()) : 0;
    const perMonth = monthsLeft > 0 ? Math.max(0, target - saved) / monthsLeft : Math.max(0, target - saved);
    const done = g.status === 'completed' || (target > 0 && saved >= target);
    return (
      <MobileSafeScreen style={{ backgroundColor: C.bg, flex: 1 }}>
        <View style={styles.head}>
          <TouchableOpacity style={styles.headBtn} onPress={() => router.back()}>
            <Ionicons name="chevron-back" size={18} color={C.inkDim} />
          </TouchableOpacity>
          <Text style={styles.savedHeadTitle}>My goal</Text>
          <View style={styles.headBtn} />
        </View>
        <ScrollView style={styles.body} contentContainerStyle={{ paddingBottom: 40 }} keyboardShouldPersistTaps="handled">
          <LinearGradient colors={[C.teal900, C.teal700]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.savedCard}>
            <Text style={styles.savedLabel}>{done ? 'Goal reached 🎉' : 'Saving for'}</Text>
            <Text style={styles.savedTitle} numberOfLines={2}>{g.title}</Text>
            <View style={styles.savedAmounts}>
              <Text style={styles.savedBig}>{fmt(saved)}</Text>
              <Text style={styles.savedOf}>of {fmt(target)}</Text>
            </View>
            <View style={styles.savedBar}>
              <View style={[styles.savedBarFill, { width: `${pct}%` }]} />
            </View>
            <Text style={styles.savedPct}>{pct}% saved</Text>
          </LinearGradient>

          <View style={styles.savedStats}>
            <View style={styles.savedStat}>
              <Text style={styles.savedStatLabel}>Target date</Text>
              <Text style={styles.savedStatValue}>{end ? end.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '—'}</Text>
            </View>
            <View style={styles.savedStat}>
              <Text style={styles.savedStatLabel}>Months left</Text>
              <Text style={styles.savedStatValue}>{monthsLeft}</Text>
            </View>
            <View style={styles.savedStat}>
              <Text style={styles.savedStatLabel}>Save per month</Text>
              <Text style={styles.savedStatValue}>{done ? '—' : fmt(perMonth)}</Text>
            </View>
          </View>

          {!done ? (
            <>
              <Text style={styles.fieldLabel}>Add to your savings</Text>
              <View style={styles.savedAddRow}>
                <View style={[styles.fieldBox, { flex: 1, marginTop: 0 }]}>
                  <TextInput
                    value={addAmount}
                    onChangeText={setAddAmount}
                    placeholder="Amount, e.g. 2000"
                    placeholderTextColor={C.inkFaint}
                    keyboardType="numeric"
                    maxLength={9}
                    style={styles.input}
                  />
                </View>
                <TouchableOpacity onPress={addSavings} disabled={adding || !addAmount} activeOpacity={0.85} style={[styles.savedAddBtn, (adding || !addAmount) && { opacity: 0.5 }]}>
                  {adding ? <ActivityIndicator color="#fff" /> : <Text style={styles.savedAddText}>Add</Text>}
                </TouchableOpacity>
              </View>
            </>
          ) : null}

          <TouchableOpacity onPress={() => { setStep(1); setMode('new'); }} activeOpacity={0.85} style={styles.savedNewBtn}>
            <Ionicons name="add-circle-outline" size={18} color={C.teal700} />
            <Text style={styles.savedNewText}>Set a new goal</Text>
          </TouchableOpacity>
          <Text style={styles.savedNote}>A new goal replaces this one.</Text>
          <LendingPartner />
        </ScrollView>
      </MobileSafeScreen>
    );
  }

  const nextDisabled =
    (step === 1 && !category) ||
    (step === 4 && (!displayName || amount <= 0 || months <= 0)) ||
    saving;

  const hideFooter = step === 5 || step === 6;
  const nextLabel = step === 7 ? 'Done' : 'Continue';

  const progressPct = (step / 7) * 100;

  return (
    <MobileSafeScreen style={{ backgroundColor: C.bg, flex: 1 }}>
      {/* Header with back / progress / close */}
      <View style={styles.head}>
        <TouchableOpacity style={styles.headBtn} onPress={goBack}>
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
        {step !== 6 ? (
          <TouchableOpacity style={styles.headBtn} onPress={() => router.back()}>
            <Ionicons name="close" size={18} color={C.inkDim} />
          </TouchableOpacity>
        ) : (
          <View style={styles.headBtn} />
        )}
      </View>

      <ScrollView
        style={styles.body}
        contentContainerStyle={{ paddingBottom: 40 }}
        keyboardShouldPersistTaps="handled"
      >
        {step === 1 && (
          <View>
            <View style={styles.mascotRow}>
              <Mascot />
              <View style={styles.bubble}>
                <Text style={styles.bubbleText}>{catLine}</Text>
              </View>
            </View>
            <Text style={styles.title}>What are we saving for?</Text>
            <View style={styles.catGrid}>
              {CATEGORIES.map((c) => (
                <TouchableOpacity
                  key={c.cat}
                  onPress={() => setCat(c)}
                  style={[styles.catCard, category === c.cat && styles.catCardActive]}
                >
                  <Text style={styles.catEmoji}>{c.emoji}</Text>
                  <Text style={styles.catLabel}>{c.cat.replace(' Fund', '').replace(' Goal', '')}</Text>
                </TouchableOpacity>
              ))}
            </View>
            <Text style={styles.fieldLabel}>Goal name</Text>
            <View style={styles.fieldBox}>
              <TextInput
                value={goalName}
                onChangeText={onNameChange}
                placeholder="e.g. New iPhone"
                placeholderTextColor={C.inkFaint}
                maxLength={28}
                style={styles.input}
              />
            </View>
          </View>
        )}

        {step === 2 && (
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
            <PanSlider min={2000} max={200000} step={1000} value={amount} onChange={setAmount} />
            <View style={styles.sliderCaption}>
              <Text style={styles.sliderCapText}>Rs. 2,000</Text>
              <Text style={styles.sliderCapText}>Rs. 2,00,000</Text>
            </View>
            <View style={styles.chipRow}>
              {AMOUNT_CHIPS.map((v) => (
                <TouchableOpacity
                  key={v}
                  style={[styles.chip, amount === v && styles.chipActive]}
                  onPress={() => setAmount(v)}
                >
                  <Text style={[styles.chipText, amount === v && styles.chipTextActive]}>
                    Rs. {v.toLocaleString('en-IN')}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
          </View>
        )}

        {step === 3 && (
          <View>
            <View style={styles.mascotRow}>
              <Mascot />
              <View style={styles.bubble}>
                <Text style={styles.bubbleText}>{monthsBubble}</Text>
              </View>
            </View>
            <Text style={styles.title}>When do you want this by?</Text>
            <View style={styles.amountRow}>
              <Text style={styles.amountBig}>{months}</Text>
              <Text style={styles.amountUnit}> months</Text>
            </View>
            <PanSlider min={1} max={24} step={1} value={months} onChange={setMonths} />
            <View style={styles.sliderCaption}>
              <Text style={styles.sliderCapText}>1 month</Text>
              <Text style={styles.sliderCapText}>24 months</Text>
            </View>
            <View style={[styles.reviewCard, { marginTop: 22 }]}>
              <View style={[styles.reviewRow, styles.reviewRowLast]}>
                <Text style={styles.reviewKey}>You'll save monthly</Text>
                <Text style={styles.reviewValueHi}>{fmt(monthlySave)}</Text>
              </View>
            </View>
          </View>
        )}

        {step === 4 && (
          <View>
            <View style={styles.mascotRow}>
              <Mascot mouth="flat" />
              <View style={styles.bubble}>
                <Text style={styles.bubbleText}>Boring numbers again, sorry 😅</Text>
              </View>
            </View>
            <Text style={styles.title}>Let's lock it in</Text>
            <View style={styles.reviewCard}>
              <View style={styles.reviewRow}>
                <Text style={styles.reviewKey}>Goal</Text>
                <Text style={styles.reviewValue}>{displayName}</Text>
              </View>
              <View style={styles.reviewRow}>
                <Text style={styles.reviewKey}>Target amount</Text>
                <Text style={styles.reviewValue}>{fmt(amount)}</Text>
              </View>
              <View style={styles.reviewRow}>
                <Text style={styles.reviewKey}>Monthly saving</Text>
                <Text style={styles.reviewValueHi}>{fmt(monthlySave)}</Text>
              </View>
              <View style={[styles.reviewRow, styles.reviewRowLast]}>
                <Text style={styles.reviewKey}>Target date</Text>
                <Text style={styles.reviewValue}>{targetDateLabel(months)}</Text>
              </View>
            </View>
          </View>
        )}

        {step === 5 && (
          <View style={{ flex: 1 }}>
            <View style={styles.mascotRow}>
              <Mascot mouth="wink" />
              <View style={styles.bubble}>
                <Text style={styles.bubbleText}>Ready to plant this seed? 🌱</Text>
              </View>
            </View>
            <Text style={styles.title}>Ready to start saving?</Text>
            <Text style={styles.confirmSummary}>
              <Text style={styles.confirmStrong}>{displayName}</Text>
              {'   ·   '}
              <Text style={styles.confirmStrong}>{fmt(amount)}</Text>
            </Text>
            <View style={{ marginTop: 20 }}>
              <SwipeToPlant onComplete={onSwipeComplete} />
            </View>
            {saving && (
              <View style={{ marginTop: 20, alignItems: 'center' }}>
                <ActivityIndicator color={C.mint} />
              </View>
            )}
          </View>
        )}

        {step === 6 && (
          <View style={{ alignItems: 'center', marginTop: 40 }}>
            <Text style={[styles.title, { textAlign: 'center' }]}>Watch your goal take root…</Text>
            <Animated.Text
              style={{
                fontSize: 80,
                marginTop: 24,
                transform: [
                  {
                    scale: growAnim.interpolate({ inputRange: [0, 1], outputRange: [0.5, 1] }),
                  },
                ],
                opacity: growAnim.interpolate({ inputRange: [0, 1], outputRange: [0.3, 1] }),
              }}
            >
              {GROW_STAGES[growIdx]}
            </Animated.Text>
            <Text style={styles.growCaption}>{GROW_CAPTIONS[growIdx]}</Text>
          </View>
        )}

        {step === 7 && (
          <View style={{ position: 'relative', paddingTop: 20 }}>
            <View style={{ position: 'absolute', top: 0, left: 0, right: 0, height: 420 }}>
              <Confetti />
            </View>
            <View style={styles.successBadge}>
              <LinearGradient
                colors={[C.mint, C.teal700]}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 1 }}
                style={StyleSheet.absoluteFill}
              />
              <Ionicons name="checkmark" size={34} color="#fff" />
            </View>
            <Text style={[styles.title, { textAlign: 'center' }]}>Goal created!</Text>
            <View style={[styles.mascotRow, { justifyContent: 'center' }]}>
              <Mascot mouth="big" />
              <View style={styles.bubble}>
                <Text style={styles.bubbleText}>🌳 Look at it grow already!</Text>
              </View>
            </View>
            <View style={styles.appnoBox}>
              <Text style={styles.appnoLabel}>{displayName}</Text>
              <Text style={styles.appnoValue}>{fmt(amount)}</Text>
            </View>
            <Text style={styles.successSub}>
              Saving {fmt(monthlySave)}/month · target {targetDateLabel(months)}
            </Text>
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
            <LinearGradient
              colors={[C.mint, C.teal700]}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              style={styles.nextBtn}
            >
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
  savedHeadTitle: { flex: 1, textAlign: 'center', fontSize: 16, fontWeight: '800', color: C.ink },
  savedCard: { borderRadius: 22, padding: 20, marginTop: 8 },
  savedLabel: { color: 'rgba(255,255,255,0.75)', fontSize: 12.5, fontWeight: '700' },
  savedTitle: { color: '#fff', fontSize: 22, fontWeight: '800', marginTop: 4 },
  savedAmounts: { flexDirection: 'row', alignItems: 'flex-end', gap: 8, marginTop: 16 },
  savedBig: { color: '#fff', fontSize: 26, fontWeight: '900' },
  savedOf: { color: 'rgba(255,255,255,0.75)', fontSize: 13, marginBottom: 4 },
  savedBar: { height: 10, borderRadius: 5, backgroundColor: 'rgba(255,255,255,0.18)', marginTop: 12, overflow: 'hidden' },
  savedBarFill: { height: 10, borderRadius: 5, backgroundColor: C.mint },
  savedPct: { color: '#fff', fontSize: 12.5, fontWeight: '700', marginTop: 8 },
  savedStats: { flexDirection: 'row', gap: 8, marginTop: 14 },
  savedStat: { flex: 1, backgroundColor: C.card, borderRadius: 14, borderWidth: 1, borderColor: C.line, padding: 12 },
  savedStatLabel: { color: C.inkDim, fontSize: 11.5 },
  savedStatValue: { color: C.ink, fontSize: 14, fontWeight: '800', marginTop: 4 },
  savedAddRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 8 },
  savedAddBtn: { backgroundColor: C.teal700, borderRadius: 14, paddingHorizontal: 22, height: 50, alignItems: 'center', justifyContent: 'center' },
  savedAddText: { color: '#fff', fontWeight: '800', fontSize: 15 },
  savedNewBtn: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, marginTop: 22, minHeight: 50,
    borderRadius: 14, borderWidth: 1.5, borderColor: C.teal700, backgroundColor: C.card,
  },
  savedNewText: { color: C.teal700, fontWeight: '800', fontSize: 15 },
  savedNote: { textAlign: 'center', color: C.inkFaint, fontSize: 12, marginTop: 8 },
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
  headProgress: {
    flex: 1,
    height: 6,
    borderRadius: 100,
    backgroundColor: C.line,
    overflow: 'hidden',
  },
  headProgressFill: {
    height: '100%',
    borderRadius: 100,
  },

  body: { flex: 1, paddingHorizontal: 22 },

  mascotRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginTop: 4,
  },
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

  /* categories */
  catGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
    marginBottom: 6,
  },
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
  catCardActive: {
    borderColor: C.mint,
    backgroundColor: C.mintLight,
  },
  catEmoji: { fontSize: 24 },
  catLabel: { fontSize: 11, fontWeight: '600', color: C.inkDim },

  /* fields */
  fieldLabel: {
    fontSize: 12,
    color: C.inkDim,
    fontWeight: '600',
    marginTop: 18,
    marginBottom: 6,
  },
  fieldBox: {
    backgroundColor: C.card,
    borderWidth: 1.5,
    borderColor: C.line,
    borderRadius: 14,
    paddingHorizontal: 15,
  },
  input: {
    paddingVertical: 13,
    fontSize: 14.5,
    color: C.ink,
  },

  /* amount + slider */
  amountRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'baseline',
    marginTop: 4,
    marginBottom: 22,
  },
  amountRupee: { fontSize: 24, color: C.inkFaint, fontWeight: '700', marginRight: 4 },
  amountBig: { fontSize: 42, fontWeight: '700', color: C.teal900, letterSpacing: -1 },
  amountUnit: { fontSize: 16, color: C.inkFaint, fontWeight: '600' },

  sliderTrack: {
    height: 8,
    borderRadius: 100,
    backgroundColor: C.line,
    marginTop: 6,
    position: 'relative',
    justifyContent: 'center',
  },
  sliderFill: {
    height: 8,
    borderRadius: 100,
  },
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
  sliderThumbInner: {
    flex: 1,
    borderRadius: 9,
  },
  sliderCaption: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 12,
  },
  sliderCapText: { fontSize: 11, color: C.inkFaint },

  /* chip presets */
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 22,
  },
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
  chipActive: {
    borderColor: C.mint,
    backgroundColor: C.mintLight,
  },
  chipText: { fontSize: 12.5, fontWeight: '600', color: C.ink },
  chipTextActive: { color: C.teal900 },

  /* review card */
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
  reviewValue: { fontSize: 13, color: C.ink, fontWeight: '600' },
  reviewValueHi: { fontSize: 15, color: C.teal700, fontWeight: '700' },

  /* swipe */
  confirmSummary: {
    textAlign: 'center',
    fontSize: 13.5,
    color: C.inkDim,
    marginBottom: 30,
  },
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

  /* growth caption */
  growCaption: {
    fontSize: 13,
    color: C.inkDim,
    fontWeight: '500',
    marginTop: 12,
    textAlign: 'center',
  },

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
  successSub: {
    textAlign: 'center',
    fontSize: 12,
    color: C.inkFaint,
    marginTop: 14,
  },

  /* footer */
  footer: {
    paddingHorizontal: 22,
    paddingVertical: 16,
    backgroundColor: C.bg,
  },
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
  nextText: {
    color: '#fff',
    fontSize: 15,
    fontWeight: '700',
  },
});
