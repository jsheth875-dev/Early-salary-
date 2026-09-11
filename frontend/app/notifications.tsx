import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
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

  const unreadCount = useMemo(() => items.filter(item => ['pending', 'sent'].includes(item.log_status)).length, [items]);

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

  useEffect(() => {
    loadNotifications(1);
  }, [category, loadNotifications]);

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
          <MaterialCommunityIcons name={(item.icon || 'bell-outline') as any} size={22} color="#2563eb" />
        </View>
        <View style={styles.notificationCopy}>
          <View style={styles.notificationTop}>
            <Text style={styles.notificationTitle} numberOfLines={2}>{item.title}</Text>
            {unread ? <View style={styles.unreadDot} /> : null}
          </View>
          <Text style={styles.notificationBody} numberOfLines={3}>{item.body}</Text>
          <View style={styles.notificationMeta}>
            <Text style={styles.categoryLabel}>{categoryLabels[item.category] || item.category || 'Alert'}</Text>
            <Text style={styles.metaDot}>â€¢</Text>
            <Text style={styles.dateText}>{item.sent_at ? new Date(item.sent_at).toLocaleString('en-IN') : 'In-app'}</Text>
          </View>
          <View style={styles.actionRow}>
            {unread ? (
              <TouchableOpacity style={styles.actionBtn} onPress={() => markRead(item)}>
                <Ionicons name="checkmark-outline" size={15} color="#2563eb" />
                <Text style={styles.actionText}>Mark read</Text>
              </TouchableOpacity>
            ) : null}
            <TouchableOpacity style={styles.actionBtn} onPress={() => deleteNotification(item)}>
              <Ionicons name="trash-outline" size={15} color="#dc2626" />
              <Text style={[styles.actionText, { color: '#dc2626' }]}>Delete</Text>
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
      return <View style={styles.loadingBox}><ActivityIndicator color="#2563eb" /></View>;
    }
    return (
      <View style={styles.emptyState}>
        <MaterialCommunityIcons name="bell-sleep-outline" size={52} color="#94a3b8" />
        <Text style={styles.emptyTitle}>No notifications found</Text>
        <Text style={styles.emptyText}>Alerts, reminders, approvals, and offers will appear here.</Text>
      </View>
    );
  }, [loading]);

  return (
    <MobileSafeScreen style={styles.container}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => router.back()} style={styles.iconButton}>
          <Ionicons name="arrow-back" size={24} color="#0f172a" />
        </TouchableOpacity>
        <View style={styles.headerCopy}>
          <Text style={styles.headerTitle}>Notifications</Text>
          <Text style={styles.headerSub}>{unreadCount} unread alert{unreadCount === 1 ? '' : 's'}</Text>
        </View>
        <TouchableOpacity onPress={markAllRead} style={styles.markAllBtn}>
          <Ionicons name="checkmark-done-outline" size={18} color="#2563eb" />
        </TouchableOpacity>
      </View>

      <View style={styles.searchRow}>
        <Ionicons name="search-outline" size={18} color="#64748b" />
        <TextInput
          style={styles.searchInput}
          placeholder="Search notification history"
          placeholderTextColor="#94a3b8"
          value={search}
          onChangeText={setSearch}
          onSubmitEditing={onSearch}
          returnKeyType="search"
        />
        <TouchableOpacity onPress={onSearch} style={styles.searchBtn}>
          <Text style={styles.searchBtnText}>Go</Text>
        </TouchableOpacity>
      </View>

      <View style={styles.filterRail}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filterContent}>
          {categories.map(item => {
            const active = category === item.key;
            return (
              <TouchableOpacity key={item.key || 'all'} style={[styles.filterChip, active && styles.filterChipActive]} onPress={() => setCategory(item.key)}>
                <Text style={[styles.filterText, active && styles.filterTextActive]}>{item.label}</Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>
      </View>

      <FlatList
        data={loading ? [] : items}
        style={styles.content}
        keyExtractor={keyExtractor}
        renderItem={renderNotification}
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refreshNotifications} />}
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
  container: { flex: 1, backgroundColor: '#f6f8fb' },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 18, paddingVertical: 14, backgroundColor: '#fff', borderBottomWidth: 1, borderBottomColor: '#e5e7eb' },
  iconButton: { width: 40, height: 40, borderRadius: 20, backgroundColor: '#f8fafc', alignItems: 'center', justifyContent: 'center' },
  headerCopy: { flex: 1 },
  headerTitle: { color: '#0f172a', fontSize: 19, fontWeight: '400' },
  headerSub: { color: '#64748b', fontSize: 12, fontWeight: '400', marginTop: 2 },
  markAllBtn: { width: 40, height: 40, borderRadius: 20, backgroundColor: '#eff6ff', alignItems: 'center', justifyContent: 'center' },
  searchRow: { margin: 16, marginBottom: 10, minHeight: 48, borderRadius: 14, borderWidth: 1, borderColor: '#dbeafe', backgroundColor: '#fff', paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', gap: 8 },
  searchInput: { flex: 1, color: '#0f172a', fontSize: 14, fontWeight: '400' },
  searchBtn: { backgroundColor: '#2563eb', borderRadius: 10, paddingHorizontal: 12, paddingVertical: 8 },
  searchBtnText: { color: '#fff', fontSize: 12, fontWeight: '400' },
  filterRail: { paddingBottom: 8 },
  filterContent: { paddingHorizontal: 16, gap: 8 },
  filterChip: { paddingHorizontal: 13, paddingVertical: 8, borderRadius: 999, backgroundColor: '#fff', borderWidth: 1, borderColor: '#e5e7eb' },
  filterChipActive: { backgroundColor: '#2563eb', borderColor: '#2563eb' },
  filterText: { color: '#475569', fontSize: 12, fontWeight: '400' },
  filterTextActive: { color: '#fff' },
  content: { flex: 1, paddingHorizontal: 16 },
  loadingBox: { paddingVertical: 60 },
  emptyState: { alignItems: 'center', paddingVertical: 70, paddingHorizontal: 24 },
  emptyTitle: { color: '#0f172a', fontSize: 18, fontWeight: '400', marginTop: 14 },
  emptyText: { color: '#64748b', fontSize: 13, lineHeight: 20, textAlign: 'center', marginTop: 6 },
  notificationCard: { flexDirection: 'row', gap: 12, backgroundColor: '#fff', borderRadius: 16, borderWidth: 1, borderColor: '#e5e7eb', padding: 14, marginBottom: 10 },
  notificationUnread: { borderColor: '#bfdbfe', backgroundColor: '#f8fbff' },
  notificationIcon: { width: 44, height: 44, borderRadius: 14, backgroundColor: '#eff6ff', alignItems: 'center', justifyContent: 'center' },
  notificationCopy: { flex: 1, minWidth: 0 },
  notificationTop: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  notificationTitle: { flex: 1, color: '#0f172a', fontSize: 15, lineHeight: 20, fontWeight: '400' },
  unreadDot: { width: 9, height: 9, borderRadius: 5, backgroundColor: '#2563eb', marginTop: 5 },
  notificationBody: { color: '#475569', fontSize: 13, lineHeight: 19, marginTop: 5 },
  notificationMeta: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 8 },
  categoryLabel: { color: '#2563eb', fontSize: 11, fontWeight: '400' },
  metaDot: { color: '#94a3b8', fontSize: 11, fontWeight: '400' },
  dateText: { color: '#94a3b8', fontSize: 11, fontWeight: '400' },
  actionRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 10 },
  actionBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: '#f8fafc', borderRadius: 9, paddingHorizontal: 9, paddingVertical: 7 },
  actionText: { color: '#2563eb', fontSize: 11, fontWeight: '400' },
  loadMoreBtn: { alignItems: 'center', justifyContent: 'center', borderRadius: 12, backgroundColor: '#eff6ff', borderWidth: 1, borderColor: '#bfdbfe', paddingVertical: 13, marginVertical: 12 },
  loadMoreText: { color: '#2563eb', fontSize: 13, fontWeight: '400' },
});
