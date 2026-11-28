import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  Easing,
  FlatList,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import MobileSafeScreen from '../components/MobileSafeScreen';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { router } from 'expo-router';
import axios from 'axios';

import { BACKEND_URL } from '../constants';
import { configureAuthHeader } from '../lib/auth';
import { openNotificationDeepLink } from '../lib/deepLinks';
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
  ink: '#0E2321',
  inkDim: '#5E7370',
  inkFaint: '#94A6A2',
  line: '#E7EEEB',
  danger: '#B3483F',
};

const categories = [
  { key: '', label: 'All' },
  { key: 'early_salary', label: 'Salary' },
  { key: 'insurance_management', label: 'Insurance' },
  { key: 'payments', label: 'Payments' },
  { key: 'profile', label: 'Profile' },
  { key: 'system', label: 'System' },
  { key: 'offers', label: 'Offers' },
];

const categoryLabels: Record<string, string> = {
  authentication: 'Authentication',
  profile: 'Profile',
  early_salary: 'Early Salary',
  insurance_management: 'Insurance',
  credit_score: 'Credit Score',
  loans: 'Loans',
  employee_wellness: 'Wellness',
  documents: 'Documents',
  wallet: 'Wallet',
  payments: 'Payments',
  offers: 'Offers',
  system: 'System',
};

export default function Notifications() {
  const [items, setItems] = useState<any[]>([]);
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const pageSize = 20;

  const bellShake = useRef(new Animated.Value(0)).current;

  const unreadCount = useMemo(() => items.filter(item => ['pending', 'sent'].includes(item.log_status)).length, [items]);

  useEffect(() => {
    const running: Animated.CompositeAnimation[] = [];
    running[running.length] = Animated.loop(
      Animated.sequence([
        Animated.timing(bellShake, { toValue: 1, duration: 90, useNativeDriver: true }),
        Animated.timing(bellShake, { toValue: -1, duration: 90, useNativeDriver: true }),
        Animated.timing(bellShake, { toValue: 0.6, duration: 80, useNativeDriver: true }),
        Animated.timing(bellShake, { toValue: -0.6, duration: 80, useNativeDriver: true }),
        Animated.timing(bellShake, { toValue: 0, duration: 60, useNativeDriver: true }),
        Animated.delay(3000),
      ]),
    );
    running.forEach((animation) => animation.start());
    return () => running.forEach((animation) => animation.stop());
  }, [bellShake]);

  const bellDeg = bellShake.interpolate({ inputRange: [-1, 1], outputRange: ['-14deg', '14deg'] });

  const loadNotifications = useCallback(async (nextPage = 1, append = false) => {
    if (!append) setLoading(true);
    try {
      await configureAuthHeader();
      const response = await axios.get(`${BACKEND_URL}/api/notifications`, {
        params: { page: nextPage, page_size: pageSize, category, search: search.trim() },
      });
      const nextItems = response.data.notifications || [];
      setItems(current => append ? [...current, ...nextItems] : nextItems);
      setTotal(response.data.total || nextItems.length);
      setPage(nextPage);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [category, search]);

  useEffect(() => { loadNotifications(1); }, [category, loadNotifications]);

  const onSearch = useCallback(() => loadNotifications(1), [loadNotifications]);

  const markRead = useCallback(async (item: any) => {
    await configureAuthHeader();
    await axios.patch(`${BACKEND_URL}/api/notifications/${item.log_id}/read`);
    setItems(current => current.map(row => row.log_id === item.log_id ? { ...row, log_status: 'read', opened_at: new Date().toISOString() } : row));
  }, []);

  const markAllRead = useCallback(async () => {
    await configureAuthHeader();
    await axios.post(`${BACKEND_URL}/api/notifications/mark-all-read`);
    setItems(current => current.map(row => ({ ...row, log_status: 'read', opened_at: row.opened_at || new Date().toISOString() })));
  }, []);

  const deleteNotification = useCallback(async (item: any) => {
    await configureAuthHeader();
    await axios.delete(`${BACKEND_URL}/api/notifications/${item.log_id}`);
    setItems(current => current.filter(row => row.log_id !== item.log_id));
  }, []);

  const openItem = useCallback(async (item: any) => {
    await configureAuthHeader();
    await axios.patch(`${BACKEND_URL}/api/notifications/${item.log_id}/clicked`).catch(() => {});
    openNotificationDeepLink(item.deep_link, item.data || {});
  }, []);

  const refreshNotifications = useCallback(() => {
    setRefreshing(true);
    loadNotifications(1);
  }, [loadNotifications]);

  const keyExtractor = useCallback((item: any) => String(item.log_id), []);

  const renderNotification = useCallback(({ item }: { item: any }) => {
    const unread = ['pending', 'sent'].includes(item.log_status);
    return (
      <TouchableOpacity style={[styles.notificationCard, unread && styles.notificationUnread]} onPress={() => openItem(item)} activeOpacity={0.86}>
        <View style={styles.notificationIcon}>
          <MaterialCommunityIcons name={(item.icon || 'bell-outline') as any} size={20} color={C.teal700} />
        </View>
        <View style={styles.notificationCopy}>
          <View style={styles.notificationTop}>
            <Text style={styles.notificationTitle} numberOfLines={2}>{item.title}</Text>
            {unread ? <View style={styles.unreadDot} /> : null}
          </View>
          <Text style={styles.notificationBody} numberOfLines={3}>{item.body}</Text>
          <View style={styles.notificationMeta}>
            <Text style={styles.categoryLabel}>{categoryLabels[item.category] || item.category || 'Alert'}</Text>
            <Text style={styles.metaDot}>•</Text>
            <Text style={styles.dateText}>{item.sent_at ? new Date(item.sent_at).toLocaleString('en-IN') : 'In-app'}</Text>
          </View>
          <View style={styles.actionRow}>
            {unread ? (
              <TouchableOpacity style={styles.actionBtn} onPress={() => markRead(item)}>
                <Ionicons name="checkmark-outline" size={14} color={C.mint} />
                <Text style={styles.actionText}>Mark read</Text>
              </TouchableOpacity>
            ) : null}
            <TouchableOpacity style={[styles.actionBtn, { backgroundColor: '#FDF1EF' }]} onPress={() => deleteNotification(item)}>
              <Ionicons name="trash-outline" size={14} color={C.danger} />
              <Text style={[styles.actionText, { color: C.danger }]}>Delete</Text>
            </TouchableOpacity>
          </View>
        </View>
      </TouchableOpacity>
    );
  }, [deleteNotification, markRead, openItem]);

  const listFooter = useMemo(() => (
    <>
      {!loading && items.length < total ? (
        <TouchableOpacity style={styles.loadMoreBtn} onPress={() => loadNotifications(page + 1, true)}>
          <Text style={styles.loadMoreText}>Load more</Text>
        </TouchableOpacity>
      ) : null}
      <View style={{ height: 42 }} />
    </>
  ), [items.length, loadNotifications, loading, page, total]);

  const emptyList = useMemo(() => {
    if (loading) {
      return <View style={styles.loadingBox}><ActivityIndicator color={C.mint} /></View>;
    }
    return (
      <View style={styles.emptyState}>
        <Animated.View style={{ transform: [{ rotate: bellDeg }] }}>
          <MaterialCommunityIcons name="bell-sleep-outline" size={52} color={C.inkFaint} />
        </Animated.View>
        <Text style={styles.emptyTitle}>No notifications yet</Text>
        <Text style={styles.emptyText}>Alerts, reminders, approvals, and offers will appear here.</Text>
      </View>
    );
  }, [loading, bellDeg]);

  return (
    <MobileSafeScreen style={styles.container}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => router.back()} style={styles.iconButton} activeOpacity={0.7}>
          <Ionicons name="arrow-back" size={22} color={C.teal900} />
        </TouchableOpacity>
        <View style={styles.headerCopy}>
          <View style={styles.headerTitleRow}>
            <Animated.View style={{ transform: [{ rotate: bellDeg }] }}>
              <Ionicons name="notifications" size={20} color={C.mint} />
            </Animated.View>
            <Text style={styles.headerTitle}>Notifications</Text>
          </View>
          <Text style={styles.headerSub}>{unreadCount} unread alert{unreadCount === 1 ? '' : 's'}</Text>
        </View>
        <TouchableOpacity onPress={markAllRead} style={styles.markAllBtn} activeOpacity={0.7}>
          <Ionicons name="checkmark-done-outline" size={18} color={C.mint} />
        </TouchableOpacity>
      </View>

      <View style={styles.searchRow}>
        <Ionicons name="search-outline" size={16} color={C.inkDim} />
        <TextInput
          style={styles.searchInput}
          placeholder="Search notifications"
          placeholderTextColor={C.inkFaint}
          value={search}
          onChangeText={setSearch}
          onSubmitEditing={onSearch}
          returnKeyType="search"
        />
        <TouchableOpacity onPress={onSearch} style={styles.searchBtn} activeOpacity={0.85}>
          <Text style={styles.searchBtnText}>Go</Text>
        </TouchableOpacity>
      </View>

      <View style={styles.filterRail}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filterContent}>
          {categories.map(item => {
            const active = category === item.key;
            return (
              <TouchableOpacity key={item.key || 'all'} style={[styles.filterChip, active && styles.filterChipActive]} onPress={() => setCategory(item.key)} activeOpacity={0.8}>
                <Text style={[styles.filterText, active && styles.filterTextActive]}>{item.label}</Text>
              </TouchableOpacity>
            );
          })}
          <LendingPartner />
        </ScrollView>
      </View>

      <FlatList
        data={loading ? [] : items}
        style={styles.content}
        keyExtractor={keyExtractor}
        renderItem={renderNotification}
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refreshNotifications} tintColor={C.mint} />}
        ListEmptyComponent={emptyList}
        ListFooterComponent={listFooter}
        initialNumToRender={8}
        maxToRenderPerBatch={8}
        windowSize={7}
        updateCellsBatchingPeriod={40}
        removeClippedSubviews={false}
      />
    </MobileSafeScreen>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: C.bg },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 18, paddingVertical: 14, backgroundColor: C.card, borderBottomWidth: 1, borderBottomColor: C.line },
  iconButton: { width: 40, height: 40, borderRadius: 20, backgroundColor: C.mintSoft, alignItems: 'center', justifyContent: 'center' },
  headerCopy: { flex: 1 },
  headerTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  headerTitle: { color: C.teal900, fontSize: 17, fontWeight: '700' },
  headerSub: { color: C.inkDim, fontSize: 12, fontWeight: '500', marginTop: 2 },
  markAllBtn: { width: 40, height: 40, borderRadius: 20, backgroundColor: C.mintSoft, alignItems: 'center', justifyContent: 'center' },
  searchRow: { margin: 16, marginBottom: 10, minHeight: 46, borderRadius: 14, borderWidth: 1, borderColor: C.line, backgroundColor: C.card, paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', gap: 8 },
  searchInput: { flex: 1, color: C.ink, fontSize: 14 },
  searchBtn: { backgroundColor: C.mint, borderRadius: 10, paddingHorizontal: 14, paddingVertical: 8 },
  searchBtnText: { color: '#fff', fontSize: 12.5, fontWeight: '700' },
  filterRail: { paddingBottom: 8 },
  filterContent: { paddingHorizontal: 16, gap: 8 },
  filterChip: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 999, backgroundColor: C.card, borderWidth: 1, borderColor: C.line },
  filterChipActive: { backgroundColor: C.teal900, borderColor: C.teal900 },
  filterText: { color: C.inkDim, fontSize: 12.5, fontWeight: '600' },
  filterTextActive: { color: '#fff' },
  content: { flex: 1, paddingHorizontal: 16 },
  loadingBox: { paddingVertical: 60 },
  emptyState: { alignItems: 'center', paddingVertical: 70, paddingHorizontal: 24 },
  emptyTitle: { color: C.teal900, fontSize: 16, fontWeight: '700', marginTop: 14 },
  emptyText: { color: C.inkDim, fontSize: 13, lineHeight: 20, textAlign: 'center', marginTop: 6 },
  notificationCard: { flexDirection: 'row', gap: 12, backgroundColor: C.card, borderRadius: 14, borderWidth: 1, borderColor: C.line, padding: 14, marginBottom: 10 },
  notificationUnread: { borderColor: C.mintLight, backgroundColor: C.mintSoft },
  notificationIcon: { width: 40, height: 40, borderRadius: 12, backgroundColor: C.mintLight, alignItems: 'center', justifyContent: 'center' },
  notificationCopy: { flex: 1, minWidth: 0 },
  notificationTop: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  notificationTitle: { flex: 1, color: C.teal900, fontSize: 14.5, lineHeight: 20, fontWeight: '700' },
  unreadDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: C.mint, marginTop: 6 },
  notificationBody: { color: C.inkDim, fontSize: 12.5, lineHeight: 18, marginTop: 4 },
  notificationMeta: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 8 },
  categoryLabel: { color: C.mint, fontSize: 11, fontWeight: '700' },
  metaDot: { color: C.inkFaint, fontSize: 11 },
  dateText: { color: C.inkFaint, fontSize: 11 },
  actionRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 10 },
  actionBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: C.mintSoft, borderRadius: 9, paddingHorizontal: 10, paddingVertical: 6 },
  actionText: { color: C.mint, fontSize: 11, fontWeight: '700' },
  loadMoreBtn: { alignItems: 'center', justifyContent: 'center', borderRadius: 12, backgroundColor: C.mintSoft, borderWidth: 1, borderColor: C.mintLight, paddingVertical: 12, marginVertical: 12 },
  loadMoreText: { color: C.teal700, fontSize: 13, fontWeight: '700' },
});
