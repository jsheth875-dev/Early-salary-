import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TouchableOpacity,
  ActivityIndicator,
  RefreshControl,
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
  coralSoft: '#FDF1EF',
  ink: '#0E2321',
  inkDim: '#5E7370',
  inkFaint: '#94A6A2',
  line: '#E7EEEB',
};

type Stage = { label: string; icon: string; done: boolean; active: boolean };

const stageChip = (status: string) => {
  const s = (status || '').toLowerCase();
  if (s === 'rejected') return { bg: C.coralSoft, text: C.coral, icon: 'close-circle', label: 'Rejected' };
  if (s === 'completed') return { bg: C.mintLight, text: C.teal700, icon: 'checkmark-circle', label: 'Delivered' };
  if (s === 'approved') return { bg: C.mintSoft, text: C.mint, icon: 'checkmark-done', label: 'Approved' };
  if (s === 'processing') return { bg: C.goldLight, text: '#a6741f', icon: 'sync', label: 'In transit' };
  return { bg: C.goldLight, text: '#a6741f', icon: 'time', label: 'Pending' };
};

const stagesFor = (status: string): Stage[] => {
  const s = (status || '').toLowerCase();
  if (s === 'rejected') {
    return [
      { label: 'Requested', icon: 'file-document-outline', done: true, active: false },
      { label: 'Employer said no', icon: 'close-circle-outline', done: true, active: true },
    ];
  }
  const done = { requested: true, approved: false, sent: false, arrived: false };
  const active = { requested: false, approved: false, sent: false, arrived: false };
  if (s === 'pending') active.approved = true;
  else if (s === 'approved') { done.approved = true; active.sent = true; }
  else if (s === 'processing') { done.approved = true; done.sent = true; active.arrived = true; }
  else if (s === 'completed') { done.approved = true; done.sent = true; done.arrived = true; }
  else active.approved = true;
  return [
    { label: 'Requested', icon: 'file-document-outline', done: done.requested, active: active.requested },
    { label: 'Approved', icon: 'thumb-up-outline', done: done.approved, active: active.approved },
    { label: 'In transit', icon: 'send', done: done.sent, active: active.sent },
    { label: 'Landed', icon: 'party-popper', done: done.arrived, active: active.arrived },
  ];
};

export default function WithdrawalHistory() {
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [withdrawals, setWithdrawals] = useState<any[]>([]);

  const loadData = useCallback(async () => {
    try {
      const userData = await AsyncStorage.getItem('user');
      if (userData) {
        const parsed = JSON.parse(userData);
        const res = await axios.get(`${BACKEND_URL}/api/wallet/withdrawals/${parsed.employee_id}`);
        setWithdrawals(res.data.withdrawals || []);
      }
    } catch (error) {
      console.error('Error loading data:', error);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => { loadData(); }, [loadData]);

  const onRefresh = useCallback(() => { setRefreshing(true); loadData(); }, [loadData]);
  const keyExtractor = useCallback((item: any, index: number) => String(item.id || index), []);

  const renderWithdrawal = useCallback(({ item: w, index }: { item: any; index: number }) => (
    <WithdrawalCard w={w} index={index} />
  ), []);

  const emptyList = useCallback(() => (
    <View style={styles.emptyState}>
      <View style={styles.emptyIconWrap}>
        <MaterialCommunityIcons name="bank-transfer-out" size={54} color={C.mint} />
      </View>
      <Text style={styles.emptyTitle}>No trips taken yet</Text>
      <Text style={styles.emptySubtext}>Your money hasn't been on any adventures. Ready to send it out?</Text>
      <TouchableOpacity activeOpacity={0.9} onPress={() => router.push('/withdraw')}>
        <LinearGradient
          colors={[C.mint, C.teal700]}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={styles.withdrawBtn}
        >
          <Ionicons name="rocket" size={18} color="#fff" />
          <Text style={styles.withdrawBtnText}>Start a withdrawal</Text>
        </LinearGradient>
      </TouchableOpacity>
    </View>
  ), []);

  if (loading) {
    return (
      <MobileSafeScreen style={styles.container}>
        <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center' }}>
          <ActivityIndicator size="large" color={C.mint} />
        </View>
      </MobileSafeScreen>
    );
  }

  const summary = withdrawals.reduce(
    (acc, w) => {
      const s = (w.status || '').toLowerCase();
      acc.total += 1;
      if (s === 'completed') acc.delivered += w.amount || 0;
      if (s === 'pending' || s === 'approved' || s === 'processing') acc.inFlight += w.amount || 0;
      return acc;
    },
    { total: 0, delivered: 0, inFlight: 0 },
  );

  return (
    <MobileSafeScreen style={styles.container}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backButton} activeOpacity={0.7}>
          <Ionicons name="arrow-back" size={22} color={C.teal900} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Withdrawal history</Text>
        <View style={{ width: 40 }} />
      </View>

      <FlatList
        data={withdrawals}
        contentContainerStyle={withdrawals.length === 0 ? styles.emptyListContent : styles.content}
        keyExtractor={keyExtractor}
        renderItem={renderWithdrawal}
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={C.mint} />}
        ListHeaderComponent={withdrawals.length > 0 ? (
          <LinearGradient
            colors={[C.teal900, C.teal700]}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={styles.summaryCard}
          >
            <View style={styles.summaryRow}>
              <SummaryStat label="TRIPS" value={String(summary.total)} icon="airplane" />
              <View style={styles.summaryDivider} />
              <SummaryStat label="IN TRANSIT" value={`₹${summary.inFlight.toLocaleString('en-IN')}`} icon="send" />
              <View style={styles.summaryDivider} />
              <SummaryStat label="LANDED" value={`₹${summary.delivered.toLocaleString('en-IN')}`} icon="check-decagram" />
            </View>
          </LinearGradient>
        ) : null}
        ListEmptyComponent={emptyList}
        ListFooterComponent={<View style={{ height: 40 }} />}
        initialNumToRender={8}
        maxToRenderPerBatch={8}
        windowSize={7}
        updateCellsBatchingPeriod={40}
        removeClippedSubviews={false}
      />
    </MobileSafeScreen>
  );
}

function SummaryStat({ label, value, icon }: { label: string; value: string; icon: string }) {
  return (
    <View style={styles.summaryStat}>
      <MaterialCommunityIcons name={icon as any} size={18} color={C.gold} />
      <Text style={styles.summaryValue}>{value}</Text>
      <Text style={styles.summaryLabel}>{label}</Text>
    </View>
  );
}

function WithdrawalCard({ w, index }: { w: any; index: number }) {
  const chip = stageChip(w.status);
  const stages = stagesFor(w.status);
  const enter = useRef(new Animated.Value(15)).current;
  const opacity = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    Animated.parallel([
      Animated.timing(enter, { toValue: 0, duration: 400, delay: index * 60, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
      Animated.timing(opacity, { toValue: 1, duration: 400, delay: index * 60, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
    ]).start();
  }, [enter, opacity, index]);

  return (
    <Animated.View style={[styles.card, { opacity, transform: [{ translateY: enter }] }]}>
      <View style={styles.cardTop}>
        <View>
          <Text style={styles.cardAmount}>₹{w.amount?.toLocaleString('en-IN')}</Text>
          <Text style={styles.cardDate}>
            {w.request_date ? new Date(w.request_date).toLocaleDateString('en-IN', {
              day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
            }) : '-'}
          </Text>
        </View>
        <View style={[styles.statusChip, { backgroundColor: chip.bg }]}>
          <Ionicons name={chip.icon as any} size={13} color={chip.text} />
          <Text style={[styles.statusChipText, { color: chip.text }]}>{chip.label}</Text>
        </View>
      </View>

      <View style={styles.stages}>
        {stages.map((stage, i) => {
          const color = stage.done || stage.active ? C.mint : C.line;
          return (
            <React.Fragment key={i}>
              <View style={styles.stageItem}>
                <View style={[styles.stageIcon, { backgroundColor: stage.done ? C.mint : (stage.active ? C.gold : C.line) }]}>
                  {stage.done ? <Ionicons name="checkmark" size={12} color="#fff" /> : <MaterialCommunityIcons name={stage.icon as any} size={12} color={stage.active ? '#fff' : C.inkFaint} />}
                </View>
                <Text style={[styles.stageLabel, { color: stage.done || stage.active ? C.teal900 : C.inkFaint }]}>{stage.label}</Text>
              </View>
              {i < stages.length - 1 ? <View style={[styles.stageLine, { backgroundColor: color }]} /> : null}
            </React.Fragment>
          );
        })}
      </View>

      <View style={styles.cardMeta}>
        <View style={styles.cardMetaRow}>
          <MaterialCommunityIcons name="bank" size={14} color={C.inkDim} />
          <Text style={styles.cardMetaText}>{w.bank_name || '-'} · {w.bank_account || '-'}</Text>
        </View>
        {w.processed_date ? (
          <View style={styles.cardMetaRow}>
            <Ionicons name="checkmark-circle-outline" size={14} color={C.inkDim} />
            <Text style={styles.cardMetaText}>Processed on {new Date(w.processed_date).toLocaleDateString('en-IN')}</Text>
          </View>
        ) : null}
      </View>

      {w.remarks ? (
        <View style={styles.remarksBox}>
          <Text style={styles.remarksLabel}>Remarks</Text>
          <Text style={styles.remarksText}>{w.remarks}</Text>
        </View>
      ) : null}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: C.bg },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 20, paddingVertical: 16, backgroundColor: C.card, borderBottomWidth: 1, borderBottomColor: C.line },
  backButton: { width: 40, height: 40, borderRadius: 20, backgroundColor: C.mintSoft, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { fontSize: 17, fontWeight: '700', color: C.teal900 },
  content: { padding: 20 },
  emptyListContent: { flexGrow: 1, justifyContent: 'center' },

  summaryCard: { borderRadius: 18, padding: 18, marginBottom: 18, shadowColor: C.teal900, shadowOffset: { width: 0, height: 10 }, shadowOpacity: 0.22, shadowRadius: 18, elevation: 6 },
  summaryRow: { flexDirection: 'row', alignItems: 'center' },
  summaryStat: { flex: 1, alignItems: 'center', gap: 4 },
  summaryValue: { fontSize: 15, fontWeight: '700', color: '#fff' },
  summaryLabel: { fontSize: 10, fontWeight: '700', color: 'rgba(255,255,255,0.65)', letterSpacing: 0.8 },
  summaryDivider: { width: 1, height: 34, backgroundColor: 'rgba(255,255,255,0.18)' },

  card: { backgroundColor: C.card, borderRadius: 16, padding: 16, marginBottom: 12, borderWidth: 1, borderColor: C.line },
  cardTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 14 },
  cardAmount: { fontSize: 20, fontWeight: '700', color: C.teal900 },
  cardDate: { fontSize: 12, color: C.inkFaint, marginTop: 2 },
  statusChip: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 10, paddingVertical: 5, borderRadius: 999 },
  statusChipText: { fontSize: 11, fontWeight: '700' },

  stages: { flexDirection: 'row', alignItems: 'center', paddingVertical: 10, paddingHorizontal: 4, backgroundColor: C.mintSoft, borderRadius: 12, marginBottom: 12 },
  stageItem: { alignItems: 'center', width: 60, gap: 4 },
  stageIcon: { width: 22, height: 22, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  stageLabel: { fontSize: 9.5, fontWeight: '700', textAlign: 'center' },
  stageLine: { flex: 1, height: 2, marginTop: -14 },

  cardMeta: { gap: 6, paddingTop: 6 },
  cardMetaRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  cardMetaText: { fontSize: 12, color: C.inkDim, flex: 1 },

  remarksBox: { backgroundColor: C.mintSoft, padding: 10, borderRadius: 10, marginTop: 10, borderWidth: 1, borderColor: C.mintLight },
  remarksLabel: { fontSize: 11, fontWeight: '700', color: C.teal700, marginBottom: 3, letterSpacing: 0.4, textTransform: 'uppercase' },
  remarksText: { fontSize: 12.5, color: C.inkDim, lineHeight: 18 },

  emptyState: { alignItems: 'center', justifyContent: 'center', paddingHorizontal: 32 },
  emptyIconWrap: { width: 100, height: 100, borderRadius: 50, backgroundColor: C.mintLight, alignItems: 'center', justifyContent: 'center', marginBottom: 18 },
  emptyTitle: { fontSize: 18, fontWeight: '700', color: C.teal900 },
  emptySubtext: { fontSize: 13.5, color: C.inkDim, marginTop: 8, textAlign: 'center', lineHeight: 20 },
  withdrawBtn: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 22, paddingVertical: 13, borderRadius: 14, marginTop: 22, shadowColor: C.teal900, shadowOffset: { width: 0, height: 6 }, shadowOpacity: 0.22, shadowRadius: 12, elevation: 4 },
  withdrawBtnText: { fontSize: 14.5, fontWeight: '700', color: '#fff' },
});
