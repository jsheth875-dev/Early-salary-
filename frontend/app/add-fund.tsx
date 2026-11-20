import React, { useEffect, useRef, useState } from 'react';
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
import { router } from 'expo-router';
import AsyncStorage from '@react-native-async-storage/async-storage';
import axios from 'axios';
import { LinearGradient } from 'expo-linear-gradient';

import { BACKEND_URL } from '../constants';
import { useApiRevalidate } from '../lib/apiCache';

const C = {
  bg: '#F3F7F5',
  card: '#FFFFFF',
  teal900: '#0B3B3A',
  teal700: '#12554F',
  mint: '#22B57E',
  mintLight: '#DCF3E7',
  mintTint: '#E4F0EE',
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

const QUICK_AMOUNTS = [500, 1000, 2000, 5000];

const showAlert = (title: string, message: string) => {
  if (Platform.OS === 'web') window.alert(`${title}\n${message}`);
  else Alert.alert(title, message);
};

/* ---------- Rising coin ---------- */
function RisingCoin({ right, size = 12, delay = 0, duration = 3400 }: { right: number; size?: number; delay?: number; duration?: number }) {
  const anim = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const running: Animated.CompositeAnimation[] = [];
    running[running.length] = Animated.loop(
      Animated.sequence([
        Animated.delay(delay),
        Animated.timing(anim, { toValue: 1, duration, easing: Easing.in(Easing.cubic), useNativeDriver: true }),
        Animated.timing(anim, { toValue: 0, duration: 0, useNativeDriver: true }),
      ])
    );
    running.forEach((animation) => animation.start());
    return () => running.forEach((animation) => animation.stop());
  }, [anim, delay, duration]);
  const translateY = anim.interpolate({ inputRange: [0, 1], outputRange: [0, -160] });
  const scale = anim.interpolate({ inputRange: [0, 0.12, 1], outputRange: [0.6, 1, 1] });
  const opacity = anim.interpolate({ inputRange: [0, 0.12, 0.75, 1], outputRange: [0, 0.9, 0.55, 0] });
  return (
    <Animated.View style={{ position: 'absolute', bottom: 20, right, width: size, height: size, borderRadius: size / 2, opacity, transform: [{ translateY }, { scale }] }}>
      <LinearGradient colors={[C.gold, '#c9852a']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ flex: 1, borderRadius: size / 2 }} />
    </Animated.View>
  );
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

/* ---------- Bouncing emoji ---------- */
function BouncingEmoji({ emoji, size = 46, wobble = true }: { emoji: string; size?: number; wobble?: boolean }) {
  const bob = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const running: Animated.CompositeAnimation[] = [];
    running[running.length] = Animated.loop(
      Animated.sequence([
        Animated.timing(bob, { toValue: 1, duration: 900, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
        Animated.timing(bob, { toValue: 0, duration: 900, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
      ])
    );
    running.forEach((animation) => animation.start());
    return () => running.forEach((animation) => animation.stop());
  }, [bob]);
  const translateY = bob.interpolate({ inputRange: [0, 1], outputRange: [0, -5] });
  const rotate = bob.interpolate({ inputRange: [0, 1], outputRange: wobble ? ['-4deg', '4deg'] : ['0deg', '0deg'] });
  return (
    <Animated.Text style={{ fontSize: size, transform: [{ translateY }, { rotate }] }}>{emoji}</Animated.Text>
  );
}

/* ---------- Hungry-wallet: mouth opens wider as amount grows ---------- */
function HungryWallet({ amountNum }: { amountNum: number }) {
  const excite = useRef(new Animated.Value(0)).current;
  const chew = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const running: Animated.CompositeAnimation[] = [];
    Animated.spring(excite, { toValue: Math.min(1, amountNum / 5000), tension: 60, friction: 8, useNativeDriver: true }).start();
    if (amountNum > 0) {
      running[running.length] = Animated.loop(
        Animated.sequence([
          Animated.timing(chew, { toValue: 1, duration: 320, useNativeDriver: true }),
          Animated.timing(chew, { toValue: 0, duration: 320, useNativeDriver: true }),
        ])
      );
    } else {
      chew.stopAnimation();
      chew.setValue(0);
    }
    running.forEach((animation) => animation.start());
    return () => running.forEach((animation) => animation.stop());
  }, [amountNum, excite, chew]);
  const scale = excite.interpolate({ inputRange: [0, 1], outputRange: [1, 1.15] });
  const rotate = chew.interpolate({ inputRange: [0, 1], outputRange: ['-3deg', '3deg'] });
  return (
    <Animated.Text style={{ fontSize: 44, transform: [{ scale }, { rotate }] }}>👛</Animated.Text>
  );
}

/* ---------- Confetti burst ---------- */
function ConfettiPiece({ delay, color, startX }: { delay: number; color: string; startX: number }) {
  const anim = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const running: Animated.CompositeAnimation[] = [];
    running[running.length] = Animated.loop(
      Animated.sequence([
        Animated.delay(delay),
        Animated.timing(anim, { toValue: 1, duration: 1800, easing: Easing.out(Easing.quad), useNativeDriver: true }),
        Animated.timing(anim, { toValue: 0, duration: 0, useNativeDriver: true }),
        Animated.delay(400),
      ])
    );
    running.forEach((animation) => animation.start());
    return () => running.forEach((animation) => animation.stop());
  }, [anim, delay]);
  const translateY = anim.interpolate({ inputRange: [0, 1], outputRange: [-10, 320] });
  const translateX = anim.interpolate({ inputRange: [0, 1], outputRange: [0, (startX % 2 === 0 ? 1 : -1) * (20 + (startX % 30)) ] });
  const rotate = anim.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '540deg'] });
  const opacity = anim.interpolate({ inputRange: [0, 0.1, 0.9, 1], outputRange: [0, 1, 1, 0] });
  return (
    <Animated.View style={{ position: 'absolute', top: 0, left: `${startX}%`, width: 8, height: 12, backgroundColor: color, borderRadius: 2, opacity, transform: [{ translateY }, { translateX }, { rotate }] }} />
  );
}

const CONFETTI_COLORS = [C.mint, C.gold, C.teal700, '#F4CC7C', '#8EDBBB'];

export default function AddFund() {
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [user, setUser] = useState<any>(null);
  const [walletData, setWalletData] = useState<any>(null);
  const [amount, setAmount] = useState('');
  const [successTopup, setSuccessTopup] = useState<any>(null);
  const [focused, setFocused] = useState(false);

  const chipPop = useRef(QUICK_AMOUNTS.map(() => new Animated.Value(1))).current;
  const successJiggle = useRef(new Animated.Value(0)).current;

  useEffect(() => { loadData(); }, []);
  // Re-draw when a background refresh brings newer data (screen may have shown the saved copy).
  useApiRevalidate(['/api/wallet/balance/', '/api/employee/'], () => loadData());
  useEffect(() => {
    if (successTopup) {
      Animated.sequence([
        Animated.timing(successJiggle, { toValue: 1, duration: 320, easing: Easing.out(Easing.back(2.4)), useNativeDriver: true }),
        Animated.loop(
          Animated.sequence([
            Animated.timing(successJiggle, { toValue: 1.06, duration: 900, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
            Animated.timing(successJiggle, { toValue: 1, duration: 900, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
          ])
        ),
      ]).start();
    }
  }, [successTopup, successJiggle]);

  const loadData = async () => {
    try {
      const userData = await AsyncStorage.getItem('user');
      if (userData) {
        const parsed = JSON.parse(userData);
        setUser(parsed);
        const res = await axios.get(`${BACKEND_URL}/api/wallet/balance/${parsed.employee_id}`);
        setWalletData(res.data);
      }
    } catch (error) {
      console.error('Error loading add fund data:', error);
    } finally {
      setLoading(false);
    }
  };

  const bumpChip = (idx: number, value: number) => {
    setAmount(String(value));
    Animated.sequence([
      Animated.timing(chipPop[idx], { toValue: 1.12, duration: 120, useNativeDriver: true }),
      Animated.spring(chipPop[idx], { toValue: 1, tension: 220, friction: 6, useNativeDriver: true }),
    ]).start();
  };

  const handleAddFund = async () => {
    const amountNum = parseFloat(amount);
    if (!amount || Number.isNaN(amountNum) || amountNum <= 0) {
      showAlert('Invalid Amount', 'Please enter a valid amount');
      return;
    }
    setSubmitting(true);
    try {
      const response = await axios.post(`${BACKEND_URL}/api/wallet/add-fund`, {
        employee_id: user?.employee_id,
        amount: amountNum,
        payment_method: 'UPI',
        note: 'Mobile wallet top-up',
      });
      setSuccessTopup(response.data.topup);
    } catch (error: any) {
      showAlert('Not available yet', error.response?.data?.detail || 'Could not add funds. Please try again later.');
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <MobileSafeScreen style={{ backgroundColor: C.bg, flex: 1 }}>
        <View style={styles.loader}><ActivityIndicator size="large" color={C.mint} /></View>
      </MobileSafeScreen>
    );
  }

  if (successTopup) {
    const jiggleScale = successJiggle.interpolate({ inputRange: [0, 1, 1.06], outputRange: [0.6, 1, 1.06] });
    return (
      <MobileSafeScreen style={{ backgroundColor: C.bg, flex: 1 }}>
        <View style={{ flex: 1, position: 'relative' }}>
          {Array.from({ length: 18 }).map((_, i) => (
            <ConfettiPiece key={i} delay={i * 80} color={CONFETTI_COLORS[i % CONFETTI_COLORS.length]} startX={5 + i * 5} />
          ))}
          <ScrollView contentContainerStyle={styles.successContainer} showsVerticalScrollIndicator={false}>
            <Animated.View style={{ transform: [{ scale: jiggleScale }] }}>
              <LinearGradient colors={[C.mint, C.teal700]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.successBadge}>
                <Text style={{ fontSize: 56 }}>🎉</Text>
              </LinearGradient>
            </Animated.View>
            <Text style={styles.successTitle}>Money in the bag!</Text>
            <Text style={styles.successSubtitle}>Your wallet just did a happy dance 💃</Text>

            <View style={styles.successCard}>
              <View style={styles.successRow}>
                <Text style={styles.successLabel}>Added</Text>
                <Text style={styles.successValue}>Rs. {successTopup.amount?.toLocaleString('en-IN')}</Text>
              </View>
              <View style={styles.successRow}>
                <Text style={styles.successLabel}>Method</Text>
                <Text style={styles.successValue}>{successTopup.payment_method}</Text>
              </View>
              <View style={[styles.successRow, { borderBottomWidth: 0 }]}>
                <Text style={styles.successLabel}>Status</Text>
                <View style={styles.successPill}>
                  <Ionicons name="checkmark-circle" size={13} color={C.mint} />
                  <Text style={styles.successPillText}>Completed</Text>
                </View>
              </View>
            </View>

            <TouchableOpacity style={styles.primaryBtnWrap} onPress={() => router.replace('/wallet')} activeOpacity={0.9}>
              <LinearGradient colors={[C.mint, C.teal700]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.primaryBtn}>
                <Ionicons name="wallet-outline" size={20} color="#fff" />
                <Text style={styles.primaryBtnText}>Back to Wallet</Text>
              </LinearGradient>
            </TouchableOpacity>
          </ScrollView>
        </View>
      </MobileSafeScreen>
    );
  }

  const amountNum = parseFloat(amount) || 0;
  const canSubmit = amountNum > 0 && !submitting;

  return (
    <MobileSafeScreen style={{ backgroundColor: C.bg, flex: 1 }}>
      <View style={styles.head}>
        <TouchableOpacity style={styles.headBtn} onPress={() => router.replace('/wallet')}>
          <Ionicons name="chevron-back" size={18} color={C.inkDim} />
        </TouchableOpacity>
        <View style={{ flex: 1, alignItems: 'center' }}>
          <Text style={styles.headTitle}>Add Fund</Text>
        </View>
        <View style={{ width: 32 }} />
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 40 }}>
        {/* balance card */}
        <View style={{ paddingHorizontal: 20, marginTop: 6 }}>
          <View style={styles.balanceCardWrap}>
            <LinearGradient colors={[C.teal900, C.teal700]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.balanceCard}>
              <RisingCoin right={26} size={13} delay={0} duration={3200} />
              <RisingCoin right={52} size={10} delay={1100} duration={3600} />
              <RisingCoin right={14} size={8} delay={2100} duration={2900} />

              <View style={styles.approvedPill}>
                <Ionicons name="wallet" size={13} color={C.mint} />
                <Text style={styles.approvedPillText}>Current balance</Text>
              </View>
              <Text style={styles.balanceLabel}>Total available</Text>
              <View style={styles.balanceRow}>
                <Text style={styles.balanceRupee}>Rs.</Text>
                <Text style={styles.balanceAmount} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6}>
                  {(walletData?.available_balance || 0).toLocaleString('en-IN')}
                </Text>
              </View>
              <Text style={styles.balanceSub}>Feed the wallet — it's hungry 🤤</Text>

              <View style={styles.mascotFloat}>
                <HungryWallet amountNum={amountNum} />
              </View>
            </LinearGradient>
          </View>
        </View>

        {/* mascot bubble */}
        <View style={{ paddingHorizontal: 22, marginTop: 22 }}>
          <View style={styles.mascotRow}>
            <Mascot mouth={amountNum > 0 ? 'big' : 'smile'} />
            <View style={styles.bubble}>
              <Text style={styles.bubbleText}>
                {amountNum <= 0
                  ? 'Pick an amount and let\'s top up! 💸'
                  : amountNum < 1000
                  ? 'A little snack for the wallet 🍿'
                  : amountNum < 5000
                  ? 'Ooh, nice serving! 😋'
                  : 'That\'s a full meal — wallet\'s stuffed! 🤯'}
              </Text>
            </View>
          </View>
        </View>

        {/* amount */}
        <View style={{ paddingHorizontal: 22, marginTop: 22 }}>
          <Text style={styles.sectionTitle}>Enter amount</Text>
          <View style={[styles.amountInputContainer, focused && styles.amountInputFocused]}>
            <Text style={styles.currency}>Rs.</Text>
            <TextInput
              style={styles.amountInput}
              value={amount}
              onChangeText={setAmount}
              onFocus={() => setFocused(true)}
              onBlur={() => setFocused(false)}
              placeholder="0"
              placeholderTextColor={C.inkFaint}
              keyboardType="numeric"
            />
          </View>

          <Text style={[styles.sectionTitle, { marginTop: 18 }]}>Quick picks</Text>
          <View style={styles.quickAmounts}>
            {QUICK_AMOUNTS.map((value, idx) => {
              const active = amount === String(value);
              return (
                <Animated.View key={value} style={{ flex: 1, transform: [{ scale: chipPop[idx] }] }}>
                  <TouchableOpacity
                    style={[styles.quickAmountBtn, active && styles.quickAmountBtnActive]}
                    onPress={() => bumpChip(idx, value)}
                    activeOpacity={0.85}
                  >
                    <Text style={[styles.quickAmountText, active && styles.quickAmountTextActive]}>Rs. {value.toLocaleString('en-IN')}</Text>
                  </TouchableOpacity>
                </Animated.View>
              );
            })}
          </View>
        </View>

        {/* info tip */}
        <View style={{ paddingHorizontal: 22, marginTop: 18 }}>
          <View style={styles.infoCard}>
            <View style={styles.infoIcon}>
              <Text style={{ fontSize: 18 }}>💡</Text>
            </View>
            <Text style={styles.infoText}>
              Adding funds will be available once online payments (UPI / cards) are connected.
            </Text>
          </View>
        </View>

        {/* submit */}
        <View style={{ paddingHorizontal: 22, marginTop: 22 }}>
          <TouchableOpacity
            style={[styles.submitBtnWrap, !canSubmit && { opacity: 0.55 }]}
            onPress={handleAddFund}
            disabled={!canSubmit}
            activeOpacity={0.9}
          >
            <LinearGradient colors={[C.mint, C.teal700]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.submitBtn}>
              {submitting ? (
                <ActivityIndicator color="#fff" />
              ) : (
                <>
                  <Ionicons name="add-circle-outline" size={22} color="#fff" />
                  <Text style={styles.submitBtnText}>
                    {amountNum > 0 ? `Add Rs. ${amountNum.toLocaleString('en-IN')}` : 'Add Fund'}
                  </Text>
                </>
              )}
            </LinearGradient>
          </TouchableOpacity>
        </View>
      </ScrollView>
    </MobileSafeScreen>
  );
}

const styles = StyleSheet.create({
  loader: { flex: 1, alignItems: 'center', justifyContent: 'center' },

  head: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingTop: 12, paddingBottom: 8 },
  headBtn: { width: 32, height: 32, borderRadius: 10, backgroundColor: C.card, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: C.line },
  headTitle: { fontSize: 15, fontWeight: '700', color: C.teal900 },

  /* balance card */
  balanceCardWrap: {
    borderRadius: 22,
    overflow: 'hidden',
    shadowColor: C.teal900,
    shadowOpacity: 0.25,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 12 },
    elevation: 6,
  },
  balanceCard: { padding: 22, borderRadius: 22, overflow: 'hidden', position: 'relative' },
  approvedPill: {
    flexDirection: 'row', alignItems: 'center', gap: 5,
    backgroundColor: 'rgba(255,255,255,0.16)', borderRadius: 100,
    paddingHorizontal: 10, paddingVertical: 5, alignSelf: 'flex-start',
  },
  approvedPillText: { color: '#fff', fontSize: 11, fontWeight: '700' },
  balanceLabel: { color: 'rgba(255,255,255,0.72)', fontSize: 12.5, marginTop: 14 },
  balanceRow: { flexDirection: 'row', alignItems: 'baseline', marginTop: 8 },
  balanceRupee: { color: 'rgba(255,255,255,0.75)', fontSize: 22, fontWeight: '700', marginRight: 4 },
  balanceAmount: { color: '#fff', fontSize: 40, fontWeight: '700', letterSpacing: -0.8, lineHeight: 44 },
  balanceSub: { color: 'rgba(255,255,255,0.65)', fontSize: 12, marginTop: 6 },
  mascotFloat: { position: 'absolute', right: 22, bottom: 26 },

  /* mascot bubble */
  mascotRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  bubble: {
    backgroundColor: C.card, borderWidth: 1, borderColor: C.line,
    borderRadius: 14, borderTopLeftRadius: 4,
    paddingHorizontal: 13, paddingVertical: 9, flexShrink: 1,
  },
  bubbleText: { fontSize: 12.5, color: C.ink, fontWeight: '500' },

  /* section titles */
  sectionTitle: { fontSize: 14, fontWeight: '700', color: C.teal900, marginBottom: 10 },

  /* amount input */
  amountInputContainer: {
    flexDirection: 'row', alignItems: 'center',
    backgroundColor: C.card, borderRadius: 14, borderWidth: 1.5, borderColor: C.line,
    paddingHorizontal: 16, paddingVertical: 14,
  },
  amountInputFocused: { borderColor: C.mint, shadowColor: C.mint, shadowOpacity: 0.15, shadowRadius: 12, shadowOffset: { width: 0, height: 6 } },
  currency: { fontSize: 24, fontWeight: '700', color: C.inkDim, marginRight: 10 },
  amountInput: { flex: 1, fontSize: 28, fontWeight: '700', color: C.teal900, padding: 0 },

  /* quick amounts */
  quickAmounts: { flexDirection: 'row', gap: 10 },
  quickAmountBtn: {
    paddingVertical: 12, borderRadius: 12,
    backgroundColor: C.card, alignItems: 'center',
    borderWidth: 1.5, borderColor: C.line,
  },
  quickAmountBtnActive: { backgroundColor: C.mintLight, borderColor: C.mint },
  quickAmountText: { fontSize: 12.5, fontWeight: '700', color: C.inkDim },
  quickAmountTextActive: { color: C.teal900 },

  /* info tip */
  infoCard: {
    flexDirection: 'row', alignItems: 'center', gap: 12,
    backgroundColor: C.mintTint, borderRadius: 14, padding: 14,
    borderWidth: 1, borderColor: C.mintLight,
  },
  infoIcon: {
    width: 34, height: 34, borderRadius: 10, backgroundColor: '#fff',
    alignItems: 'center', justifyContent: 'center', flexShrink: 0,
  },
  infoText: { flex: 1, fontSize: 12, color: C.teal900, lineHeight: 17, fontWeight: '500' },

  /* submit */
  submitBtnWrap: {
    borderRadius: 16, overflow: 'hidden',
    shadowColor: C.teal700, shadowOpacity: 0.25, shadowRadius: 14, shadowOffset: { width: 0, height: 8 }, elevation: 5,
  },
  submitBtn: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
    gap: 10, paddingVertical: 16, borderRadius: 16,
  },
  submitBtnText: { fontSize: 15.5, fontWeight: '700', color: '#fff' },

  /* success screen */
  successContainer: { alignItems: 'center', justifyContent: 'center', padding: 26, paddingTop: 60, flexGrow: 1 },
  successBadge: {
    width: 120, height: 120, borderRadius: 60, alignItems: 'center', justifyContent: 'center',
    marginBottom: 20,
    shadowColor: C.mint, shadowOpacity: 0.35, shadowRadius: 20, shadowOffset: { width: 0, height: 12 }, elevation: 8,
  },
  successTitle: { fontSize: 24, fontWeight: '700', color: C.teal900, marginBottom: 6, textAlign: 'center' },
  successSubtitle: { fontSize: 13, color: C.inkFaint, textAlign: 'center', marginBottom: 22 },
  successCard: {
    width: '100%', backgroundColor: C.card, borderRadius: 18, padding: 6, paddingHorizontal: 18,
    borderWidth: 1, borderColor: C.line, marginBottom: 22,
  },
  successRow: {
    flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
    paddingVertical: 13, borderBottomWidth: 1, borderBottomColor: C.line,
  },
  successLabel: { fontSize: 13, color: C.inkDim },
  successValue: { fontSize: 14, fontWeight: '700', color: C.teal900 },
  successPill: {
    flexDirection: 'row', alignItems: 'center', gap: 5,
    backgroundColor: C.mintLight, borderRadius: 100, paddingHorizontal: 10, paddingVertical: 4,
  },
  successPillText: { fontSize: 11.5, fontWeight: '700', color: C.teal700 },
  primaryBtnWrap: {
    width: '100%', borderRadius: 16, overflow: 'hidden',
    shadowColor: C.teal700, shadowOpacity: 0.25, shadowRadius: 14, shadowOffset: { width: 0, height: 8 }, elevation: 5,
  },
  primaryBtn: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
    paddingVertical: 16, borderRadius: 16,
  },
  primaryBtnText: { color: '#fff', fontSize: 15.5, fontWeight: '700' },
});