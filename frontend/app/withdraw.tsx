import React, { useState, useEffect, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  TextInput,
  ActivityIndicator,
  Alert,
  Animated,
  Easing,
} from 'react-native';
import MobileSafeScreen from '../components/MobileSafeScreen';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import AsyncStorage from '@react-native-async-storage/async-storage';
import axios from 'axios';

import { BACKEND_URL } from "../constants";
import { useApiRevalidate } from '../lib/apiCache';
import { confirmSensitive } from '../components/SecurityGate';

const C = {
  bg: '#F3F7F5',
  card: '#FFFFFF',
  teal900: '#0B3B3A',
  teal700: '#12554F',
  mint: '#22B57E',
  mintLight: '#DCF3E7',
  mintSoft: '#EBF7F0',
  gold: '#E7A93C',
  goldLight: '#FBEBCC',
  coral: '#F06E5B',
  ink: '#0E2321',
  inkDim: '#5E7370',
  inkFaint: '#94A6A2',
  line: '#E7EEEB',
};

const funnyLines = [
  "Let's set your money free 🕊️",
  "Time to take your cash on a trip",
  "How much shall we send home?",
  "Ready to launch some rupees?",
];

export default function Withdraw() {
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [user, setUser] = useState<any>(null);
  const [walletData, setWalletData] = useState<any>(null);
  const [amount, setAmount] = useState('');
  const [requestSubmitted, setRequestSubmitted] = useState(false);
  const [submittedRequest, setSubmittedRequest] = useState<any>(null);

  const [greeting] = useState(() => funnyLines[Math.floor(Math.random() * funnyLines.length)]);

  const piggyBounce = useRef(new Animated.Value(0)).current;
  const rupeePulse = useRef(new Animated.Value(0)).current;
  const submitScale = useRef(new Animated.Value(1)).current;
  const planeX = useRef(new Animated.Value(-140)).current;
  const planeOpacity = useRef(new Animated.Value(0)).current;
  const enterY = useRef(new Animated.Value(20)).current;
  const enterOpacity = useRef(new Animated.Value(0)).current;

  useEffect(() => { loadData(); }, []);
  // Re-draw when a background refresh brings newer data (screen may have shown the saved copy).
  useApiRevalidate(['/api/wallet/balance/', '/api/employee/'], () => loadData());

  useEffect(() => {
    const running: Animated.CompositeAnimation[] = [];
    running[running.length] = Animated.loop(
      Animated.sequence([
        Animated.timing(piggyBounce, { toValue: 1, duration: 900, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
        Animated.timing(piggyBounce, { toValue: 0, duration: 900, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
      ]),
    );
    running[running.length] = Animated.loop(
      Animated.sequence([
        Animated.timing(rupeePulse, { toValue: 1, duration: 1200, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
        Animated.timing(rupeePulse, { toValue: 0, duration: 1200, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
      ]),
    );
    Animated.parallel([
      Animated.timing(enterY, { toValue: 0, duration: 500, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
      Animated.timing(enterOpacity, { toValue: 1, duration: 500, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
    ]).start();
    running.forEach((animation) => animation.start());
    return () => running.forEach((animation) => animation.stop());
  }, [piggyBounce, rupeePulse, enterY, enterOpacity]);

  useEffect(() => {
    if (!requestSubmitted) return;
    planeX.setValue(-140);
    planeOpacity.setValue(0);
    Animated.loop(
      Animated.sequence([
        Animated.timing(planeOpacity, { toValue: 1, duration: 250, useNativeDriver: true }),
        Animated.timing(planeX, { toValue: 140, duration: 1800, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
        Animated.timing(planeOpacity, { toValue: 0, duration: 250, useNativeDriver: true }),
        Animated.timing(planeX, { toValue: -140, duration: 0, useNativeDriver: true }),
        Animated.delay(500),
      ]),
    ).start();
  }, [requestSubmitted, planeX, planeOpacity]);

  const piggyY = piggyBounce.interpolate({ inputRange: [0, 1], outputRange: [0, -6] });
  const piggyDeg = piggyBounce.interpolate({ inputRange: [0, 1], outputRange: ['-3deg', '3deg'] });
  const rupeeScale = rupeePulse.interpolate({ inputRange: [0, 1], outputRange: [1, 1.08] });

  const loadData = async () => {
    try {
      const userData = await AsyncStorage.getItem('user');
      if (userData) {
        const parsed = JSON.parse(userData);
        setUser(parsed);
        // Load balance and bank details at the same time instead of one after the other.
        const employeePromise = axios
          .get(`${BACKEND_URL}/api/employee/${parsed.employee_id}`)
          .catch((e) => e as Error);
        const res = await axios.get(`${BACKEND_URL}/api/wallet/balance/${parsed.employee_id}`);
        setWalletData(res.data);
        try {
          const empRes = await employeePromise;
          if (empRes instanceof Error) throw empRes;
          // The API returns the employee object directly (not wrapped in .employee).
          const empData = empRes.data?.employee || empRes.data;
          if (empData) {
            setUser({ ...parsed, bank_account: empData.bank_account || parsed.bank_account, bank_name: empData.bank_name || parsed.bank_name, ifsc_code: empData.ifsc_code || parsed.ifsc_code });
          }
        } catch (e) { /* ignore */ }
      }
    } catch (error) {
      console.error('Error loading data:', error);
    } finally {
      setLoading(false);
    }
  };

  const handleWithdraw = async () => {
    if (!amount || parseFloat(amount) <= 0) { Alert.alert('Hold on', 'Enter a valid amount.'); return; }
    const amountNum = parseFloat(amount);
    if (amountNum > (walletData?.available_balance || 0)) {
      Alert.alert('Not enough coins', `You can send up to Rs. ${walletData?.available_balance?.toLocaleString('en-IN') || '0'}`);
      return;
    }
    if (!user?.bank_account || !user?.bank_name) {
      Alert.alert('Bank details needed', 'Add your bank details in profile before withdrawing.');
      return;
    }
    if (!(await confirmSensitive(`Withdraw Rs. ${amountNum.toLocaleString('en-IN')} to your bank`))) return;
    setSubmitting(true);
    try {
      const response = await axios.post(`${BACKEND_URL}/api/wallet/withdraw`, { employee_id: user?.employee_id, amount: amountNum });
      setSubmittedRequest(response.data.withdrawal);
      setRequestSubmitted(true);
    } catch (error: any) {
      Alert.alert('Oops', error.response?.data?.detail || 'Failed to submit withdrawal request');
    } finally {
      setSubmitting(false);
    }
  };

  const selectAmount = (value: number) => {
    if (value <= (walletData?.available_balance || 0)) setAmount(value.toString());
  };

  if (loading) {
    return (
      <MobileSafeScreen style={styles.container}>
        <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center' }}>
          <ActivityIndicator size="large" color={C.mint} />
        </View>
      </MobileSafeScreen>
    );
  }

  if (requestSubmitted && submittedRequest) {
    return (
      <MobileSafeScreen style={styles.container}>
        <View style={styles.header}>
          <View style={{ width: 40 }} />
          <Text style={styles.headerTitle}>All set!</Text>
          <TouchableOpacity onPress={() => router.replace('/wallet')} style={styles.backButton} activeOpacity={0.7}>
            <Ionicons name="close" size={22} color={C.teal900} />
          </TouchableOpacity>
        </View>

        <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.successContent}>
          <LinearGradient
            colors={[C.teal900, C.teal700]}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={styles.journeyCard}
          >
            <Text style={styles.journeyTitle}>Money's off on its trip!</Text>
            <Text style={styles.journeySub}>Rs. {submittedRequest.amount?.toLocaleString('en-IN')} is packing its bags</Text>

            <View style={styles.journeyStage}>
              <View style={styles.stageNode}>
                <MaterialCommunityIcons name="wallet" size={22} color={C.teal900} />
                <Text style={styles.stageLabel}>Wallet</Text>
              </View>

              <View style={styles.stagePath}>
                <View style={styles.dottedTrail} />
                <Animated.View
                  pointerEvents="none"
                  style={[styles.plane, { opacity: planeOpacity, transform: [{ translateX: planeX }] }]}
                >
                  <Ionicons name="paper-plane" size={22} color={C.gold} />
                </Animated.View>
              </View>

              <View style={styles.stageNode}>
                <MaterialCommunityIcons name="bank" size={22} color={C.teal900} />
                <Text style={styles.stageLabel}>Bank</Text>
              </View>
            </View>
          </LinearGradient>

          <View style={styles.timeline}>
            <TimelineStep icon="check-circle" title="Request submitted" desc="Right now" done accent={C.mint} />
            <TimelineStep icon="clock-outline" title="Waiting for employer approval" desc="Usually within a few hours" active accent={C.gold} />
            <TimelineStep icon="bank-transfer" title="Transfer initiated" desc="Once approved" accent={C.inkFaint} />
            <TimelineStep icon="party-popper" title="Landed in your bank" desc="1–2 business days" last accent={C.inkFaint} />
          </View>

          <View style={styles.detailsCard}>
            <Text style={styles.detailsTitle}>Trip details</Text>
            <DetailRow label="Amount" value={`Rs. ${submittedRequest.amount?.toLocaleString('en-IN')}`} />
            <DetailRow label="Bank" value={submittedRequest.bank_name} />
            <DetailRow label="Account" value={submittedRequest.bank_account} last />
          </View>

          <TouchableOpacity activeOpacity={0.9} onPress={() => router.replace('/withdrawal-history')}>
            <LinearGradient
              colors={[C.mint, C.teal700]}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              style={styles.primaryBtn}
            >
              <Ionicons name="time-outline" size={18} color="#fff" />
              <Text style={styles.primaryBtnText}>Track journey</Text>
            </LinearGradient>
          </TouchableOpacity>

          <TouchableOpacity style={styles.secondaryBtn} onPress={() => router.replace('/wallet')} activeOpacity={0.8}>
            <Ionicons name="wallet-outline" size={18} color={C.teal700} />
            <Text style={styles.secondaryBtnText}>Back to wallet</Text>
          </TouchableOpacity>
        </ScrollView>
      </MobileSafeScreen>
    );
  }

  const hasBank = user?.bank_account && user?.bank_name;
  const amountNum = parseFloat(amount || '0');
  const canSubmit = hasBank && amountNum > 0 && amountNum <= (walletData?.available_balance || 0) && !submitting;

  return (
    <MobileSafeScreen style={styles.container}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backButton} activeOpacity={0.7}>
          <Ionicons name="arrow-back" size={22} color={C.teal900} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Withdraw</Text>
        <View style={{ width: 40 }} />
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.content}>
        <Animated.View style={{ opacity: enterOpacity, transform: [{ translateY: enterY }] }}>
          <LinearGradient
            colors={[C.teal900, C.teal700]}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={styles.balanceCard}
          >
            <View style={styles.balanceTop}>
              <View>
                <Text style={styles.balanceLabel}>AVAILABLE</Text>
                <Text style={styles.balanceAmount}>Rs. {walletData?.available_balance?.toLocaleString('en-IN') || '0'}</Text>
                <Text style={styles.balanceSubtext}>From {walletData?.approved_expenses_count || 0} approved expenses</Text>
              </View>
              <Animated.View style={[styles.piggy, { transform: [{ translateY: piggyY }, { rotate: piggyDeg }] }]}>
                <MaterialCommunityIcons name="piggy-bank" size={40} color={C.teal900} />
              </Animated.View>
            </View>
            <Text style={styles.greeting}>{greeting}</Text>
          </LinearGradient>

          <View style={styles.bankCard}>
            <View style={styles.bankHeader}>
              <View style={styles.bankIconWrap}>
                <MaterialCommunityIcons name="bank" size={22} color={C.mint} />
              </View>
              <Text style={styles.bankTitle}>Transfer to bank</Text>
            </View>
            {hasBank ? (
              <View style={styles.bankDetails}>
                <Text style={styles.bankName}>{user.bank_name}</Text>
                <Text style={styles.bankAccount}>A/C: {user.bank_account}</Text>
                <Text style={styles.bankIfsc}>IFSC: {user?.ifsc_code || 'Not available'}</Text>
              </View>
            ) : (
              <View style={styles.noBankDetails}>
                <MaterialCommunityIcons name="account-alert-outline" size={32} color={C.gold} />
                <Text style={styles.noBankTitle}>Bank details needed</Text>
                <Text style={styles.noBankText}>Add your bank account to withdraw funds</Text>
                <TouchableOpacity style={styles.updateBankBtn} onPress={() => router.push('/bank-details')} activeOpacity={0.85}>
                  <Ionicons name="add-circle-outline" size={16} color={C.teal700} />
                  <Text style={styles.updateBankText}>Add bank details</Text>
                </TouchableOpacity>
              </View>
            )}
          </View>

          <View style={styles.amountSection}>
            <Text style={styles.sectionTitle}>How much?</Text>
            <View style={[styles.amountInputContainer, amountNum > 0 && { borderColor: C.mint }]}>
              <Animated.Text style={[styles.rupeeSymbol, { transform: [{ scale: rupeeScale }] }]}>₹</Animated.Text>
              <TextInput
                style={styles.amountInput}
                value={amount}
                onChangeText={setAmount}
                placeholder="0"
                placeholderTextColor={C.inkFaint}
                keyboardType="numeric"
                data-testid="withdraw-amount-input"
              />
            </View>

            <View style={styles.quickAmounts}>
              {[500, 1000, 2000, 5000].map(val => {
                const disabled = val > (walletData?.available_balance || 0);
                return (
                  <TouchableOpacity
                    key={val}
                    style={[styles.quickAmountBtn, disabled && styles.quickAmountBtnDisabled]}
                    onPress={() => selectAmount(val)}
                    disabled={disabled}
                    activeOpacity={0.85}
                  >
                    <Text style={[styles.quickAmountText, disabled && styles.quickAmountTextDisabled]}>₹{val.toLocaleString('en-IN')}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            {(walletData?.available_balance || 0) > 0 && (
              <TouchableOpacity
                style={styles.withdrawAllBtn}
                onPress={() => setAmount(walletData?.available_balance?.toString() || '0')}
                activeOpacity={0.85}
              >
                <MaterialCommunityIcons name="cash-fast" size={16} color={C.teal700} />
                <Text style={styles.withdrawAllText}>Send everything</Text>
              </TouchableOpacity>
            )}
          </View>

          <View style={styles.infoCard}>
            <Ionicons name="information-circle" size={20} color={C.teal700} />
            <Text style={styles.infoText}>
              Employer approves first, then the amount lands in your account within 1–2 business days.
            </Text>
          </View>

          <Animated.View style={{ transform: [{ scale: submitScale }] }}>
            <TouchableOpacity
              activeOpacity={0.9}
              onPressIn={() => Animated.spring(submitScale, { toValue: 0.94, useNativeDriver: true, speed: 40, bounciness: 6 }).start()}
              onPressOut={() => Animated.spring(submitScale, { toValue: 1, useNativeDriver: true, speed: 20, bounciness: 12 }).start()}
              onPress={handleWithdraw}
              disabled={!canSubmit}
              data-testid="submit-withdraw-btn"
            >
              <LinearGradient
                colors={canSubmit ? [C.mint, C.teal700] : [C.inkFaint, C.inkDim]}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 1 }}
                style={styles.submitBtn}
              >
                {submitting ? (
                  <ActivityIndicator color="#fff" />
                ) : (
                  <>
                    <Ionicons name="rocket" size={20} color="#fff" />
                    <Text style={styles.submitBtnText}>Launch withdrawal</Text>
                  </>
                )}
              </LinearGradient>
            </TouchableOpacity>
          </Animated.View>
        </Animated.View>
      </ScrollView>
    </MobileSafeScreen>
  );
}

function TimelineStep({ icon, title, desc, done, active, last, accent }: { icon: string; title: string; desc: string; done?: boolean; active?: boolean; last?: boolean; accent: string }) {
  const pulse = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!active) return;
    Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 1, duration: 800, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 0, duration: 800, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
      ]),
    ).start();
  }, [active, pulse]);
  const scale = pulse.interpolate({ inputRange: [0, 1], outputRange: [1, 1.15] });
  return (
    <View style={styles.timelineRow}>
      <View style={styles.timelineLeft}>
        <Animated.View style={[styles.timelineDot, { backgroundColor: done || active ? accent : C.line, transform: [{ scale }] }]}>
          {done ? <Ionicons name="checkmark" size={12} color="#fff" /> : null}
        </Animated.View>
        {!last ? <View style={styles.timelineLine} /> : null}
      </View>
      <View style={styles.timelineContent}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <MaterialCommunityIcons name={icon as any} size={16} color={done || active ? accent : C.inkFaint} />
          <Text style={[styles.timelineTitle, { color: done || active ? C.teal900 : C.inkDim }]}>{title}</Text>
        </View>
        <Text style={styles.timelineDesc}>{desc}</Text>
      </View>
    </View>
  );
}

function DetailRow({ label, value, last }: { label: string; value?: string; last?: boolean }) {
  return (
    <View style={[styles.detailRow, last && { borderBottomWidth: 0 }]}>
      <Text style={styles.detailLabel}>{label}</Text>
      <Text style={styles.detailValue}>{value || '-'}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: C.bg },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 20, paddingVertical: 16, backgroundColor: C.card, borderBottomWidth: 1, borderBottomColor: C.line },
  backButton: { width: 40, height: 40, borderRadius: 20, backgroundColor: C.mintSoft, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { fontSize: 17, fontWeight: '700', color: C.teal900 },
  content: { padding: 20, paddingBottom: 48 },

  balanceCard: { borderRadius: 18, padding: 20, marginBottom: 18, shadowColor: C.teal900, shadowOffset: { width: 0, height: 12 }, shadowOpacity: 0.22, shadowRadius: 20, elevation: 6 },
  balanceTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  balanceLabel: { fontSize: 11, letterSpacing: 1.2, color: 'rgba(255,255,255,0.65)', fontWeight: '700' },
  balanceAmount: { fontSize: 32, fontWeight: '700', color: '#fff', letterSpacing: -0.5, marginTop: 4 },
  balanceSubtext: { fontSize: 12, color: 'rgba(255,255,255,0.65)', marginTop: 4 },
  piggy: { width: 64, height: 64, borderRadius: 32, backgroundColor: C.gold, alignItems: 'center', justifyContent: 'center' },
  greeting: { color: 'rgba(255,255,255,0.85)', fontSize: 13, fontWeight: '600', marginTop: 14 },

  bankCard: { backgroundColor: C.card, borderRadius: 16, padding: 16, marginBottom: 18, borderWidth: 1, borderColor: C.line },
  bankHeader: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 12, paddingBottom: 12, borderBottomWidth: 1, borderBottomColor: C.line },
  bankIconWrap: { width: 38, height: 38, borderRadius: 12, backgroundColor: C.mintSoft, alignItems: 'center', justifyContent: 'center' },
  bankTitle: { fontSize: 14.5, fontWeight: '700', color: C.teal900 },
  bankDetails: { gap: 4 },
  bankName: { fontSize: 15, fontWeight: '700', color: C.teal900 },
  bankAccount: { fontSize: 13, color: C.inkDim },
  bankIfsc: { fontSize: 13, color: C.inkDim },
  noBankDetails: { alignItems: 'center', paddingVertical: 14 },
  noBankTitle: { fontSize: 14.5, fontWeight: '700', color: C.teal900, marginTop: 10 },
  noBankText: { fontSize: 12.5, color: C.inkDim, marginTop: 4, textAlign: 'center' },
  updateBankBtn: { flexDirection: 'row', marginTop: 14, paddingVertical: 10, paddingHorizontal: 16, backgroundColor: C.mintSoft, borderRadius: 10, alignItems: 'center', gap: 6 },
  updateBankText: { fontSize: 13, fontWeight: '700', color: C.teal700 },

  amountSection: { marginBottom: 18 },
  sectionTitle: { fontSize: 13, fontWeight: '700', color: C.inkDim, marginBottom: 10, marginLeft: 4, letterSpacing: 0.4, textTransform: 'uppercase' },
  amountInputContainer: { flexDirection: 'row', alignItems: 'center', backgroundColor: C.card, borderRadius: 14, borderWidth: 2, borderColor: C.line, paddingHorizontal: 16, paddingVertical: 14, marginBottom: 14 },
  rupeeSymbol: { fontSize: 30, fontWeight: '700', color: C.mint, marginRight: 8 },
  amountInput: { flex: 1, fontSize: 30, fontWeight: '700', color: C.teal900 },
  quickAmounts: { flexDirection: 'row', gap: 8, marginBottom: 10 },
  quickAmountBtn: { flex: 1, paddingVertical: 10, backgroundColor: C.mintSoft, borderRadius: 10, alignItems: 'center', borderWidth: 1, borderColor: C.mintLight },
  quickAmountBtnDisabled: { backgroundColor: C.card, borderColor: C.line },
  quickAmountText: { fontSize: 13, fontWeight: '700', color: C.teal700 },
  quickAmountTextDisabled: { color: C.inkFaint },
  withdrawAllBtn: { flexDirection: 'row', gap: 6, paddingVertical: 10, backgroundColor: C.goldLight, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  withdrawAllText: { fontSize: 13, fontWeight: '700', color: C.teal700 },

  infoCard: { flexDirection: 'row', backgroundColor: C.mintSoft, borderRadius: 14, padding: 14, gap: 10, marginBottom: 18, borderWidth: 1, borderColor: C.mintLight },
  infoText: { flex: 1, fontSize: 12.5, color: C.teal700, lineHeight: 18 },

  submitBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, paddingVertical: 16, borderRadius: 14, shadowColor: C.teal900, shadowOffset: { width: 0, height: 8 }, shadowOpacity: 0.22, shadowRadius: 14, elevation: 4 },
  submitBtnText: { fontSize: 16, fontWeight: '700', color: '#fff', letterSpacing: 0.2 },

  successContent: { padding: 20, paddingBottom: 48 },
  journeyCard: { borderRadius: 20, padding: 22, marginBottom: 20, shadowColor: C.teal900, shadowOffset: { width: 0, height: 14 }, shadowOpacity: 0.26, shadowRadius: 20, elevation: 8 },
  journeyTitle: { fontSize: 22, fontWeight: '700', color: '#fff', textAlign: 'center' },
  journeySub: { fontSize: 13, color: 'rgba(255,255,255,0.75)', textAlign: 'center', marginTop: 6 },
  journeyStage: { flexDirection: 'row', alignItems: 'center', marginTop: 22 },
  stageNode: { width: 68, alignItems: 'center', gap: 6 },
  stageLabel: { fontSize: 11, color: 'rgba(255,255,255,0.75)', fontWeight: '700', letterSpacing: 0.5 },
  stagePath: { flex: 1, height: 40, justifyContent: 'center', overflow: 'hidden' },
  dottedTrail: { height: 2, borderTopWidth: 2, borderStyle: 'dashed', borderColor: 'rgba(255,255,255,0.35)' },
  plane: { position: 'absolute', alignSelf: 'center', left: '50%' },

  timeline: { backgroundColor: C.card, borderRadius: 16, padding: 18, marginBottom: 16, borderWidth: 1, borderColor: C.line },
  timelineRow: { flexDirection: 'row', gap: 12 },
  timelineLeft: { alignItems: 'center', width: 20 },
  timelineDot: { width: 20, height: 20, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  timelineLine: { flex: 1, width: 2, backgroundColor: C.line, marginVertical: 4 },
  timelineContent: { flex: 1, paddingBottom: 16 },
  timelineTitle: { fontSize: 14, fontWeight: '700' },
  timelineDesc: { fontSize: 12, color: C.inkFaint, marginTop: 3 },

  detailsCard: { backgroundColor: C.card, borderRadius: 16, padding: 18, marginBottom: 20, borderWidth: 1, borderColor: C.line },
  detailsTitle: { fontSize: 14, fontWeight: '700', color: C.teal900, marginBottom: 6 },
  detailRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: C.line },
  detailLabel: { fontSize: 13, color: C.inkDim, fontWeight: '600' },
  detailValue: { fontSize: 14, fontWeight: '700', color: C.teal900 },

  primaryBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingVertical: 15, borderRadius: 14, marginBottom: 10, shadowColor: C.teal900, shadowOffset: { width: 0, height: 8 }, shadowOpacity: 0.22, shadowRadius: 14, elevation: 4 },
  primaryBtnText: { fontSize: 15.5, fontWeight: '700', color: '#fff' },
  secondaryBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingVertical: 14, borderRadius: 14, backgroundColor: C.mintSoft, borderWidth: 1, borderColor: C.mintLight },
  secondaryBtnText: { fontSize: 14.5, fontWeight: '700', color: C.teal700 },
});