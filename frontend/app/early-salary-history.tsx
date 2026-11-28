import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
  RefreshControl,
  Platform,
  Alert,
  Animated,
  Easing,
} from 'react-native';
import MobileSafeScreen from '../components/MobileSafeScreen';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import axios from 'axios';
import { format } from 'date-fns';
import AsyncStorage from '@react-native-async-storage/async-storage';

import { BACKEND_URL } from "../constants";
import { peekApi, useApiRevalidate } from '../lib/apiCache';
import { useAuth } from '../lib/session';
import { configureAuthHeader } from '../lib/auth';
import { downloadGeneratedDocument, firstGeneratedDocument, openGeneratedDocument } from '../lib/documents';
import { useLiveDataRefresh } from '../lib/liveRefresh';
import RepaymentScheduleModal from '../components/RepaymentScheduleModal';
import { appConfirm } from '../lib/appDialog';
import LendingPartner from '../components/LendingPartner';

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
  goldInk: '#a6741f',
  coral: '#F06E5B',
  coralSoft: '#FDF1EF',
  coralInk: '#B3483F',
  ink: '#0E2321',
  inkDim: '#5E7370',
  inkFaint: '#94A6A2',
  line: '#E7EEEB',
};

interface EarlySalaryRequest {
  id: string;
  employee_id: string;
  request_date: string;
  advance_amount: number;
  platform_fee: number;
  disbursed_amount: number;
  status: string;
  transfer_status: string;
  repayment_date: string | null;
  repayment_status?: string;
  repaid: boolean;
  bank_account_last4?: string;
}

const toAmount = (value: any) => {
  const amount = Number(String(value ?? 0).replace(/,/g, ''));
  return Number.isFinite(amount) ? amount : 0;
};

const formatMoney = (value: any) => `₹${toAmount(value).toLocaleString('en-IN')}`;
const showAlert = (title: string, message: string) => {
  if (Platform.OS === 'web') window.alert(`${title}\n${message}`);
  else Alert.alert(title, message);
};

const getRequestBucket = (request: EarlySalaryRequest) => {
  const repaymentStatus = String(request.repayment_status || '').toLowerCase();
  if (request.repaid || repaymentStatus === 'paid') return 'completed';
  const status = String(request.status || '').toLowerCase();
  if (['rejected', 'cancelled', 'canceled', 'failed'].includes(status)) return 'cancelled';
  if (['pending', 'pending_approval', 'initiated'].includes(status)) return 'pending';
  if (['approved', 'disbursed', 'completed', 'repaid'].includes(status)) return 'completed';
  return 'pending';
};

const getRepaymentLabel = (request: EarlySalaryRequest) => {
  const repaymentStatus = String(request.repayment_status || '').toLowerCase();
  if (request.repaid || repaymentStatus === 'paid') return 'Repayment paid';
  if (repaymentStatus === 'partial') return 'Partly paid';
  if (repaymentStatus === 'overdue') return 'Overdue';
  return 'Repayment pending';
};

const formatRequestDate = (value: string) => {
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return '-';
  return format(parsed, 'dd MMM yyyy, hh:mm a');
};

export default function EarlySalaryHistory() {
  // Draw the last known history on the first frame (no spinner when it was pre-loaded).
  const { user: sessionUser } = useAuth();
  const [initialHistory] = useState<EarlySalaryRequest[] | null>(() => {
    const id = sessionUser?.employee_id;
    const cached = id ? peekApi(`${BACKEND_URL}/api/early-salary/history/${id}`) : undefined;
    return cached ? cached.history || [] : null;
  });
  const [loading, setLoading] = useState(!initialHistory);
  const [refreshing, setRefreshing] = useState(false);
  const [requests, setRequests] = useState<EarlySalaryRequest[]>(initialHistory || []);
  const [employeeId, setEmployeeId] = useState(sessionUser?.employee_id || '');
  const [selectedScheduleRequest, setSelectedScheduleRequest] = useState<any>(null);
  const [filter, setFilter] = useState<'all' | 'completed' | 'pending' | 'cancelled'>('all');
  const lastHistoryFetchRef = useRef(0);
  const historyRequestInFlightRef = useRef<Promise<void> | null>(null);

  const coin1Y = useRef(new Animated.Value(0)).current;
  const coin2Y = useRef(new Animated.Value(0)).current;
  const coin3Y = useRef(new Animated.Value(0)).current;
  const walletBounce = useRef(new Animated.Value(0)).current;

  useEffect(() => { loadEmployeeAndFetch(); }, []);
  // Re-draw when a background refresh brings newer data (screen may have shown the saved copy).
  useApiRevalidate(['/api/early-salary/history/'], () => fetchHistory());

  useEffect(() => {
    const loop = (v: Animated.Value, delay: number, duration: number) =>
      Animated.loop(
        Animated.sequence([
          Animated.delay(delay),
          Animated.timing(v, { toValue: 1, duration, easing: Easing.in(Easing.quad), useNativeDriver: true }),
          Animated.timing(v, { toValue: 0, duration: 0, useNativeDriver: true }),
        ]),
      );
    loop(coin1Y, 0, 2200).start();
    loop(coin2Y, 700, 2200).start();
    loop(coin3Y, 1400, 2200).start();
    Animated.loop(
      Animated.sequence([
        Animated.timing(walletBounce, { toValue: 1, duration: 900, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
        Animated.timing(walletBounce, { toValue: 0, duration: 900, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
      ]),
    ).start();
  }, [coin1Y, coin2Y, coin3Y, walletBounce]);

  useLiveDataRefresh(
    useCallback(() => {
      if (employeeId) {
        return fetchHistory(employeeId);
      }
      return loadEmployeeAndFetch();
    }, [employeeId]),
    [employeeId],
    {
      enabled: !loading,
      intervalMs: 60000,
      resource: 'early-salary-history',
      staleTimeMs: 60_000,
      getLastFetched: () => lastHistoryFetchRef.current,
      isResourceVisible: () => !selectedScheduleRequest,
    },
  );

  const loadEmployeeAndFetch = async () => {
    try {
      const userData = await AsyncStorage.getItem('user');
      if (userData) {
        const parsed = JSON.parse(userData);
        setEmployeeId(parsed.employee_id);
        await fetchHistory(parsed.employee_id);
      }
    } catch (error) {
      console.error('Error loading user:', error);
      setLoading(false);
    }
  };

  const fetchHistory = async (empId?: string) => {
    const id = empId || employeeId;
    if (!id) { setLoading(false); return; }
    if (historyRequestInFlightRef.current) return historyRequestInFlightRef.current;
    const request = (async () => {
      try {
        await configureAuthHeader();
        const response = await axios.get(`${BACKEND_URL}/api/early-salary/history/${id}`);
        setRequests(response.data.history || []);
        lastHistoryFetchRef.current = Date.now();
      } catch (error) {
        console.error('Error fetching history:', error);
      } finally {
        setLoading(false);
        setRefreshing(false);
        historyRequestInFlightRef.current = null;
      }
    })();
    historyRequestInFlightRef.current = request;
    return request;
  };

  const onRefresh = () => { setRefreshing(true); fetchHistory(); };

  // The employee can cancel only while the request is still waiting for approval.
  const cancelRequest = (request: any) => {
    const doCancel = async () => {
      try {
        await configureAuthHeader();
        await axios.post(`${BACKEND_URL}/api/early-salary/${request.id}/cancel`);
        showAlert('Cancelled', 'Your early salary request has been cancelled.');
      } catch (e: any) {
        const detail = e?.response?.data?.detail;
        showAlert('Could not cancel', typeof detail === 'string' ? detail : 'Please try again.');
      } finally {
        fetchHistory();
      }
    };
    const message = `Cancel your request of ${formatMoney(request.advance_amount)}? This can't be undone.`;
    if (Platform.OS === 'web') {
      appConfirm('Cancel request?', message, 'Cancel request', 'Keep it', true).then((ok) => { if (ok) doCancel(); });
      return;
    }
    Alert.alert('Cancel request?', message, [
      { text: 'Keep it', style: 'cancel' },
      { text: 'Cancel request', style: 'destructive', onPress: doCancel },
    ]);
  };

  const handleDocumentAction = async (request: any, action: 'view' | 'download') => {
    const doc = firstGeneratedDocument(request);
    if (!doc?.id) { showAlert('Document Pending', 'Advice document is not generated yet.'); return; }
    try {
      if (action === 'view') await openGeneratedDocument(doc.id, doc.document_name);
      else await downloadGeneratedDocument(doc.id, doc.document_name);
    } catch (e: any) {
      showAlert('Error', e.response?.data?.detail || 'Unable to open advice document');
    }
  };

  const requestMetrics = useMemo(() => {
    const completed = requests.filter(r => getRequestBucket(r) === 'completed');
    const pending = requests.filter(r => getRequestBucket(r) === 'pending');
    const cancelled = requests.filter(r => getRequestBucket(r) === 'cancelled');
    const totalWithdrawn = completed.reduce((s, r) => s + (toAmount(r.disbursed_amount) || toAmount(r.advance_amount)), 0);
    return { completedCount: completed.length, pendingCount: pending.length, cancelledCount: cancelled.length, totalWithdrawn };
  }, [requests]);

  const filteredRequests = useMemo(() => {
    if (filter === 'all') return requests;
    return requests.filter(r => getRequestBucket(r) === filter);
  }, [requests, filter]);

  const filters = [
    { key: 'all', label: `All (${requests.length})` },
    { key: 'completed', label: `Completed (${requestMetrics.completedCount})` },
    { key: 'pending', label: `Pending (${requestMetrics.pendingCount})` },
    { key: 'cancelled', label: `Cancelled (${requestMetrics.cancelledCount})` },
  ] as const;

  // No full-screen spinner: the page draws immediately; only the list waits for data.

  const coinTransform = (v: Animated.Value) => ({
    translateY: v.interpolate({ inputRange: [0, 1], outputRange: [0, 70] }),
    opacity: v.interpolate({ inputRange: [0, 0.1, 0.85, 1], outputRange: [0, 1, 1, 0] }),
  });
  const walletY = walletBounce.interpolate({ inputRange: [0, 1], outputRange: [0, -5] });

  return (
    <MobileSafeScreen style={styles.container}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => router.back()} style={styles.headerButton} activeOpacity={0.7}>
          <Ionicons name="arrow-back" size={22} color={C.teal900} />
        </TouchableOpacity>
        <View style={styles.headerCopy}>
          <Text style={styles.headerTitle}>Salary history</Text>
          <Text style={styles.headerSubtitle}>Every rupee's story, in one place</Text>
        </View>
        <TouchableOpacity style={styles.helpButton} onPress={() => router.push('/help-support')} activeOpacity={0.7}>
          <Ionicons name="help-circle-outline" size={20} color={C.teal700} />
        </TouchableOpacity>
      </View>

      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.scrollContent}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={C.mint} />}
      >
        <LinearGradient
          colors={[C.teal900, C.teal700]}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={styles.heroCard}
        >
          <View style={styles.heroTop}>
            <View style={{ flex: 1 }}>
              <Text style={styles.heroLabel}>TOTAL WITHDRAWN</Text>
              <Text style={styles.heroAmount}>{formatMoney(requestMetrics.totalWithdrawn)}</Text>
              <Text style={styles.heroSub}>Across {requests.length} request{requests.length === 1 ? '' : 's'}</Text>
            </View>
            <View style={styles.mascotWrap}>
              <View style={styles.coinRail}>
                <Animated.View style={[styles.coin, { transform: [{ translateY: coinTransform(coin1Y).translateY }], opacity: coinTransform(coin1Y).opacity, left: 4 }]}>
                  <Text style={styles.coinText}>₹</Text>
                </Animated.View>
                <Animated.View style={[styles.coin, { transform: [{ translateY: coinTransform(coin2Y).translateY }], opacity: coinTransform(coin2Y).opacity, left: 24 }]}>
                  <Text style={styles.coinText}>₹</Text>
                </Animated.View>
                <Animated.View style={[styles.coin, { transform: [{ translateY: coinTransform(coin3Y).translateY }], opacity: coinTransform(coin3Y).opacity, left: 44 }]}>
                  <Text style={styles.coinText}>₹</Text>
                </Animated.View>
              </View>
              <Animated.View style={[styles.walletIcon, { transform: [{ translateY: walletY }] }]}>
                <MaterialCommunityIcons name="wallet" size={30} color={C.teal900} />
              </Animated.View>
            </View>
          </View>

          <View style={styles.heroStats}>
            <HeroStat count={requestMetrics.completedCount} label="Done" icon="check-decagram" tint={C.mint} />
            <View style={styles.heroDivider} />
            <HeroStat count={requestMetrics.pendingCount} label="Pending" icon="clock-fast" tint={C.gold} />
            <View style={styles.heroDivider} />
            <HeroStat count={requestMetrics.cancelledCount} label="Cancelled" icon="close-octagon-outline" tint={C.coral} />
          </View>
        </LinearGradient>

        <View style={styles.filterRail}>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filterContent}>
            {filters.map(f => {
              const active = filter === f.key;
              return (
                <TouchableOpacity
                  key={f.key}
                  style={[styles.filterChip, active && styles.filterChipActive]}
                  onPress={() => setFilter(f.key as any)}
                  activeOpacity={0.85}
                >
                  <Text style={[styles.filterText, active && styles.filterTextActive]}>{f.label}</Text>
                </TouchableOpacity>
              );
            })}
          </ScrollView>
        </View>

        {loading ? (
          <View style={styles.emptyCard}>
            <ActivityIndicator size="large" color={C.mint} />
          </View>
        ) : filteredRequests.length === 0 ? (
          <View style={styles.emptyCard}>
            <View style={styles.emptyIconWrap}>
              <MaterialCommunityIcons name="cash-clock" size={44} color={C.mint} />
            </View>
            <Text style={styles.emptyTitle}>
              {filter === 'all' ? 'No history yet' : `No ${filter} requests`}
            </Text>
            <Text style={styles.emptyText}>
              {filter === 'all'
                ? 'Your early salary story starts with your first request.'
                : 'Try a different filter to see other requests.'}
            </Text>
          </View>
        ) : (
          <View style={styles.timeline}>
            {filteredRequests.map((request, index) => (
              <RequestRow
                key={request.id || `${request.request_date}-${index}`}
                request={request}
                index={index}
                isLast={index === filteredRequests.length - 1}
                onPress={() => setSelectedScheduleRequest(request)}
                onDocView={() => handleDocumentAction(request, 'view')}
                onDocDownload={() => handleDocumentAction(request, 'download')}
                onCancel={() => cancelRequest(request)}
              />
            ))}
          </View>
        )}

        <LinearGradient
          colors={[C.mint, C.teal700]}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={styles.ctaCard}
        >
          <View style={styles.ctaIcon}>
            <MaterialCommunityIcons name="flash" size={22} color={C.teal900} />
          </View>
          <View style={styles.ctaCopy}>
            <Text style={styles.ctaTitle}>Need cash before payday?</Text>
            <Text style={styles.ctaText}>Get up to 50% of your salary in 5 minutes.</Text>
          </View>
          <TouchableOpacity style={styles.ctaButton} onPress={() => router.push('/early-salary-request')} activeOpacity={0.85}>
            <Text style={styles.ctaButtonText}>Request</Text>
            <Ionicons name="chevron-forward" size={14} color={C.teal900} />
          </TouchableOpacity>
        </LinearGradient>
        <LendingPartner />
      </ScrollView>
      <RepaymentScheduleModal
        visible={!!selectedScheduleRequest}
        request={selectedScheduleRequest}
        onClose={() => setSelectedScheduleRequest(null)}
      />
    </MobileSafeScreen>
  );
}

function HeroStat({ count, label, icon, tint }: { count: number; label: string; icon: string; tint: string }) {
  return (
    <View style={styles.heroStat}>
      <MaterialCommunityIcons name={icon as any} size={18} color={tint} />
      <Text style={styles.heroStatCount}>{count}</Text>
      <Text style={styles.heroStatLabel}>{label}</Text>
    </View>
  );
}

function RequestRow({ request, index, isLast, onPress, onDocView, onDocDownload, onCancel }: {
  request: EarlySalaryRequest; index: number; isLast: boolean;
  onPress: () => void; onDocView: () => void; onDocDownload: () => void; onCancel: () => void;
}) {
  const bucket = getRequestBucket(request);
  const style = bucket === 'completed'
    ? { label: 'Completed', color: C.teal700, bg: C.mintLight, dot: C.mint, icon: 'checkmark-circle' }
    : bucket === 'cancelled'
      ? { label: 'Cancelled', color: C.coralInk, bg: C.coralSoft, dot: C.coral, icon: 'close-circle' }
      : { label: 'Pending', color: C.goldInk, bg: C.goldLight, dot: C.gold, icon: 'time' };
  const bankLast4 = request.bank_account_last4 || '1234';

  const enter = useRef(new Animated.Value(15)).current;
  const opacity = useRef(new Animated.Value(0)).current;
  const dotPulse = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const running: Animated.CompositeAnimation[] = [];
    Animated.parallel([
      Animated.timing(enter, { toValue: 0, duration: 400, delay: index * 60, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
      Animated.timing(opacity, { toValue: 1, duration: 400, delay: index * 60, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
    ]).start();
    if (bucket === 'pending') {
      running[running.length] = Animated.loop(
        Animated.sequence([
          Animated.timing(dotPulse, { toValue: 1, duration: 800, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
          Animated.timing(dotPulse, { toValue: 0, duration: 800, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
        ]),
      );
    }
    running.forEach((animation) => animation.start());
    return () => running.forEach((animation) => animation.stop());
  }, [enter, opacity, index, bucket, dotPulse]);

  const dotScale = dotPulse.interpolate({ inputRange: [0, 1], outputRange: [1, 1.18] });

  return (
    <Animated.View style={{ opacity, transform: [{ translateY: enter }] }}>
      <TouchableOpacity style={styles.requestRow} onPress={onPress} activeOpacity={0.85}>
        <View style={styles.timelineRail}>
          <Animated.View style={[styles.timelineDot, { backgroundColor: style.dot, transform: [{ scale: dotScale }] }]}>
            <Ionicons name={style.icon as any} size={13} color="#fff" />
          </Animated.View>
          {!isLast ? <View style={styles.timelineLine} /> : null}
        </View>

        <View style={styles.requestCard}>
          <View style={styles.requestTop}>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={styles.requestAmount}>{formatMoney(request.advance_amount)}</Text>
              <Text style={styles.requestDate}>{formatRequestDate(request.request_date)}</Text>
            </View>
            <View style={[styles.statusPill, { backgroundColor: style.bg }]}>
              <Text style={[styles.statusText, { color: style.color }]}>{style.label}</Text>
            </View>
          </View>

          <View style={styles.requestMeta}>
            <View style={styles.metaChip}>
              <MaterialCommunityIcons name="bank" size={13} color={C.inkDim} />
              <Text style={styles.metaChipText}>**** {bankLast4}</Text>
            </View>
            <View style={styles.metaChip}>
              <MaterialCommunityIcons name="cash-refund" size={13} color={C.inkDim} />
              <Text style={styles.metaChipText}>{getRepaymentLabel(request)}</Text>
            </View>
          </View>

          <View style={styles.requestActions}>
            <TouchableOpacity
              style={styles.iconBtn}
              onPress={(e: any) => { e?.stopPropagation?.(); onPress(); }}
              activeOpacity={0.8}
            >
              <MaterialCommunityIcons name="calendar-clock" size={15} color={C.mint} />
              <Text style={styles.iconBtnText}>Schedule</Text>
            </TouchableOpacity>
            {String(request.status || '').toLowerCase() === 'pending' ? (
              <TouchableOpacity style={[styles.iconBtn, { backgroundColor: C.coralSoft }]} onPress={(e: any) => { e?.stopPropagation?.(); onCancel(); }} activeOpacity={0.8}>
                <Ionicons name="close-circle-outline" size={15} color={C.coralInk} />
                <Text style={[styles.iconBtnText, { color: C.coralInk }]}>Cancel request</Text>
              </TouchableOpacity>
            ) : null}
            {request.status === 'disbursed' && firstGeneratedDocument(request) ? (
              <>
                <TouchableOpacity style={styles.iconBtn} onPress={(e: any) => { e?.stopPropagation?.(); onDocView(); }} activeOpacity={0.8}>
                  <Ionicons name="eye-outline" size={15} color={C.mint} />
                  <Text style={styles.iconBtnText}>View</Text>
                </TouchableOpacity>
                <TouchableOpacity style={styles.iconBtn} onPress={(e: any) => { e?.stopPropagation?.(); onDocDownload(); }} activeOpacity={0.8}>
                  <Ionicons name="download-outline" size={15} color={C.mint} />
                  <Text style={styles.iconBtnText}>Advice</Text>
                </TouchableOpacity>
              </>
            ) : null}
          </View>
        </View>
      </TouchableOpacity>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: C.bg },
  loadingContainer: { flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: C.bg },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 14, backgroundColor: C.card, borderBottomWidth: 1, borderBottomColor: C.line, gap: 10 },
  headerButton: { width: 40, height: 40, borderRadius: 20, backgroundColor: C.mintSoft, alignItems: 'center', justifyContent: 'center' },
  headerCopy: { flex: 1, minWidth: 0 },
  headerTitle: { color: C.teal900, fontSize: 17, fontWeight: '700' },
  headerSubtitle: { color: C.inkDim, fontSize: 11.5, fontWeight: '500', marginTop: 2 },
  helpButton: { width: 40, height: 40, borderRadius: 20, backgroundColor: C.mintSoft, alignItems: 'center', justifyContent: 'center' },
  scrollContent: { paddingBottom: 40 },

  heroCard: { margin: 16, borderRadius: 20, padding: 20, shadowColor: C.teal900, shadowOffset: { width: 0, height: 12 }, shadowOpacity: 0.24, shadowRadius: 20, elevation: 8 },
  heroTop: { flexDirection: 'row', alignItems: 'flex-start', marginBottom: 18 },
  heroLabel: { color: 'rgba(255,255,255,0.65)', fontSize: 11, fontWeight: '700', letterSpacing: 1.1, marginBottom: 6 },
  heroAmount: { color: '#fff', fontSize: 32, fontWeight: '700', letterSpacing: -0.5 },
  heroSub: { color: 'rgba(255,255,255,0.65)', fontSize: 12, marginTop: 4 },

  mascotWrap: { width: 92, height: 92, alignItems: 'center', justifyContent: 'flex-end', overflow: 'visible' },
  coinRail: { position: 'absolute', top: -4, left: 12, height: 80, width: 68, overflow: 'hidden' },
  coin: { position: 'absolute', top: -18, width: 22, height: 22, borderRadius: 11, backgroundColor: C.gold, alignItems: 'center', justifyContent: 'center' },
  coinText: { color: C.teal900, fontSize: 12, fontWeight: '700' },
  walletIcon: { width: 56, height: 56, borderRadius: 18, backgroundColor: C.gold, alignItems: 'center', justifyContent: 'center' },

  heroStats: { flexDirection: 'row', alignItems: 'center', backgroundColor: 'rgba(255,255,255,0.08)', borderRadius: 14, padding: 12 },
  heroStat: { flex: 1, alignItems: 'center', gap: 4 },
  heroStatCount: { color: '#fff', fontSize: 17, fontWeight: '700' },
  heroStatLabel: { color: 'rgba(255,255,255,0.72)', fontSize: 10.5, fontWeight: '700', letterSpacing: 0.5, textTransform: 'uppercase' },
  heroDivider: { width: 1, height: 32, backgroundColor: 'rgba(255,255,255,0.18)' },

  filterRail: { paddingHorizontal: 12, paddingBottom: 8 },
  filterContent: { gap: 8, paddingHorizontal: 4 },
  filterChip: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 999, backgroundColor: C.card, borderWidth: 1, borderColor: C.line },
  filterChipActive: { backgroundColor: C.teal900, borderColor: C.teal900 },
  filterText: { color: C.inkDim, fontSize: 12.5, fontWeight: '700' },
  filterTextActive: { color: '#fff' },

  timeline: { marginHorizontal: 16, marginTop: 8 },
  requestRow: { flexDirection: 'row' },
  timelineRail: { width: 32, alignItems: 'center' },
  timelineDot: { width: 22, height: 22, borderRadius: 11, alignItems: 'center', justifyContent: 'center', marginTop: 20, zIndex: 2 },
  timelineLine: { position: 'absolute', top: 46, bottom: -6, width: 2, backgroundColor: C.mintLight },

  requestCard: { flex: 1, backgroundColor: C.card, borderRadius: 14, padding: 14, marginBottom: 12, borderWidth: 1, borderColor: C.line, marginLeft: 4 },
  requestTop: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, marginBottom: 10 },
  requestAmount: { color: C.teal900, fontSize: 17, fontWeight: '700' },
  requestDate: { color: C.inkFaint, fontSize: 11.5, marginTop: 3 },
  statusPill: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999 },
  statusText: { fontSize: 11, fontWeight: '700' },

  requestMeta: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 10 },
  metaChip: { flexDirection: 'row', alignItems: 'center', gap: 5, backgroundColor: C.mintSoft, borderRadius: 8, paddingHorizontal: 8, paddingVertical: 4 },
  metaChipText: { color: C.inkDim, fontSize: 11.5, fontWeight: '600' },

  requestActions: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  iconBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: C.mintLight, borderRadius: 8, paddingHorizontal: 9, paddingVertical: 6 },
  iconBtnText: { color: C.teal700, fontSize: 11.5, fontWeight: '700' },

  emptyCard: { marginHorizontal: 16, marginTop: 8, backgroundColor: C.card, borderRadius: 16, borderWidth: 1, borderColor: C.line, alignItems: 'center', paddingVertical: 36, paddingHorizontal: 24 },
  emptyIconWrap: { width: 80, height: 80, borderRadius: 40, backgroundColor: C.mintLight, alignItems: 'center', justifyContent: 'center', marginBottom: 12 },
  emptyTitle: { color: C.teal900, fontSize: 16, fontWeight: '700' },
  emptyText: { color: C.inkDim, fontSize: 12.5, marginTop: 6, textAlign: 'center', lineHeight: 18 },

  ctaCard: { marginHorizontal: 16, marginTop: 20, borderRadius: 16, padding: 14, flexDirection: 'row', alignItems: 'center', gap: 12, shadowColor: C.teal900, shadowOffset: { width: 0, height: 8 }, shadowOpacity: 0.22, shadowRadius: 14, elevation: 4 },
  ctaIcon: { width: 44, height: 44, borderRadius: 14, backgroundColor: C.gold, alignItems: 'center', justifyContent: 'center' },
  ctaCopy: { flex: 1, minWidth: 0 },
  ctaTitle: { color: '#fff', fontSize: 14, fontWeight: '700' },
  ctaText: { color: 'rgba(255,255,255,0.78)', fontSize: 11.5, marginTop: 3 },
  ctaButton: { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: '#fff', borderRadius: 999, paddingHorizontal: 12, paddingVertical: 8 },
  ctaButtonText: { color: C.teal900, fontSize: 12, fontWeight: '700' },
});
