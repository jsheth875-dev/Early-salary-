import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import MobileSafeScreen from '../components/MobileSafeScreen';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import AsyncStorage from '@react-native-async-storage/async-storage';
import axios from 'axios';
import { Calendar } from 'react-native-calendars';

import { BACKEND_URL } from '../constants';

const showAlert = (title: string, message: string) => {
  if (Platform.OS === 'web') window.alert(`${title}\n${message}`);
  else Alert.alert(title, message);
};

const formatMoney = (value: number) => `Rs. ${(value || 0).toLocaleString('en-IN')}`;

const presets = [
  { title: 'Emergency Fund', amount: '50000', icon: 'shield-check-outline' },
  { title: 'Vacation', amount: '75000', icon: 'airplane-takeoff' },
  { title: 'New Phone', amount: '40000', icon: 'cellphone' },
];

export default function GoalTracker() {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [user, setUser] = useState<any>(null);
  const [goal, setGoal] = useState<any>(null);
  const [title, setTitle] = useState('');
  const [targetAmount, setTargetAmount] = useState('');
  const [targetDate, setTargetDate] = useState('');
  const [contribution, setContribution] = useState('');
  const [showDatePicker, setShowDatePicker] = useState(false);

  useEffect(() => {
    loadGoal();
  }, []);

  const loadGoal = async () => {
    try {
      const userData = await AsyncStorage.getItem('user');
      if (!userData) return;
      const parsed = JSON.parse(userData);
      setUser(parsed);
      const res = await axios.get(`${BACKEND_URL}/api/wallet/goal/${parsed.employee_id}`);
      const loadedGoal = res.data.goal;
      if (loadedGoal) {
        setGoal(loadedGoal);
        setTitle(loadedGoal.title || '');
        setTargetAmount(String(loadedGoal.target_amount || ''));
        setTargetDate(loadedGoal.target_date || '');
      }
    } catch (error) {
      console.error('Error loading wallet goal:', error);
    } finally {
      setLoading(false);
    }
  };

  const saveGoal = async () => {
    const target = parseFloat(targetAmount);
    if (!title.trim() || Number.isNaN(target) || target <= 0) {
      showAlert('Missing Details', 'Enter a goal name and valid target amount');
      return;
    }

    setSaving(true);
    try {
      const res = await axios.post(`${BACKEND_URL}/api/wallet/goal`, {
        employee_id: user?.employee_id,
        title,
        target_amount: target,
        target_date: targetDate,
      });
      setGoal(res.data.goal);
      showAlert('Saved', 'Goal tracker updated');
    } catch (error: any) {
      showAlert('Error', error.response?.data?.detail || 'Failed to save goal');
    } finally {
      setSaving(false);
    }
  };

  const addContribution = async (quickAmount?: string) => {
    const amount = parseFloat(quickAmount || contribution);
    if (!goal) return showAlert('Create Goal First', 'Save a goal before adding progress');
    if (Number.isNaN(amount) || amount <= 0) return showAlert('Invalid Amount', 'Enter a valid contribution amount');

    setSaving(true);
    try {
      const res = await axios.post(`${BACKEND_URL}/api/wallet/goal/contribute`, {
        employee_id: user?.employee_id,
        amount,
      });
      setGoal(res.data.goal);
      setContribution('');
    } catch (error: any) {
      showAlert('Error', error.response?.data?.detail || 'Failed to update goal');
    } finally {
      setSaving(false);
    }
  };

  const metrics = useMemo(() => {
    const target = parseFloat(goal?.target_amount || targetAmount || '0') || 0;
    const saved = parseFloat(goal?.saved_amount || '0') || 0;
    const remaining = Math.max(0, target - saved);
    const progress = target > 0 ? Math.min(100, Math.round((saved / target) * 100)) : 0;
    const daysLeft = targetDate ? Math.ceil((new Date(targetDate).getTime() - Date.now()) / 86400000) : 0;
    const monthlyNeed = daysLeft > 0 ? Math.ceil(remaining / Math.max(1, daysLeft / 30)) : remaining;
    return { target, saved, remaining, progress, daysLeft, monthlyNeed };
  }, [goal, targetAmount, targetDate]);

  if (loading) {
    return (
      <MobileSafeScreen style={styles.container}>
        <View style={styles.loader}><ActivityIndicator size="large" color="#2563eb" /></View>
      </MobileSafeScreen>
    );
  }

  return (
    <MobileSafeScreen style={styles.container}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => router.back()} style={styles.iconButton}>
          <Ionicons name="chevron-back" size={24} color="#0f172a" />
        </TouchableOpacity>
        <View>
          <Text style={styles.headerTitle}>Goal Tracker</Text>
          <Text style={styles.headerSub}>Plan, save, repeat</Text>
        </View>
        <View style={styles.iconButton}><MaterialCommunityIcons name="bullseye-arrow" size={22} color="#2563eb" /></View>
      </View>

      <ScrollView style={styles.content} showsVerticalScrollIndicator={false}>
        <LinearGradient colors={['#1d4ed8', '#2563eb']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.hero}>
          <View style={styles.heroTop}>
            <View>
              <Text style={styles.heroLabel}>Current Goal</Text>
              <Text style={styles.heroTitle} numberOfLines={2}>{goal?.title || title || 'Create your first goal'}</Text>
            </View>
            <View style={styles.heroIcon}><MaterialCommunityIcons name="flag-checkered" size={30} color="#2563eb" /></View>
          </View>
          <Text style={styles.heroAmount}>{formatMoney(metrics.saved)}</Text>
          <Text style={styles.heroSub}>of {formatMoney(metrics.target)} saved</Text>
          <View style={styles.progressTrack}><View style={[styles.progressFill, { width: `${metrics.progress}%` }]} /></View>
          <View style={styles.heroStats}>
            <View><Text style={styles.statLabel}>Complete</Text><Text style={styles.statValue}>{metrics.progress}%</Text></View>
            <View><Text style={styles.statLabel}>Remaining</Text><Text style={styles.statValue}>{formatMoney(metrics.remaining)}</Text></View>
            <View><Text style={styles.statLabel}>Days Left</Text><Text style={styles.statValue}>{metrics.daysLeft > 0 ? metrics.daysLeft : '-'}</Text></View>
          </View>
        </LinearGradient>

        <View style={styles.card}>
          <View style={styles.cardHeader}>
            <View>
              <Text style={styles.sectionTitle}>{goal ? 'Tune Your Goal' : 'Create Goal'}</Text>
              <Text style={styles.sectionSub}>Set a clear target and deadline.</Text>
            </View>
            <View style={styles.stepBadge}><Text style={styles.stepBadgeText}>Plan</Text></View>
          </View>

          {!goal && (
            <View style={styles.presetRow}>
              {presets.map((preset) => (
                <TouchableOpacity key={preset.title} style={styles.preset} onPress={() => { setTitle(preset.title); setTargetAmount(preset.amount); }}>
                  <MaterialCommunityIcons name={preset.icon as any} size={20} color="#2563eb" />
                  <Text style={styles.presetText}>{preset.title}</Text>
                </TouchableOpacity>
              ))}
            </View>
          )}

          <View style={styles.inputShell}>
            <MaterialCommunityIcons name="format-title" size={19} color="#64748b" />
            <TextInput style={styles.input} value={title} onChangeText={setTitle} placeholder="Goal name" placeholderTextColor="#94a3b8" />
          </View>
          <View style={styles.inputShell}>
            <Text style={styles.prefix}>Rs.</Text>
            <TextInput style={styles.input} value={targetAmount} onChangeText={(v) => setTargetAmount(v.replace(/[^0-9.]/g, ''))} placeholder="Target amount" placeholderTextColor="#94a3b8" keyboardType="numeric" />
          </View>
          <TouchableOpacity style={styles.inputShell} onPress={() => setShowDatePicker(!showDatePicker)} activeOpacity={0.85}>
            <Ionicons name="calendar-outline" size={20} color="#64748b" />
            <Text style={[styles.dateText, !targetDate && styles.placeholder]}>{targetDate || 'Select target date'}</Text>
            <Ionicons name={showDatePicker ? 'chevron-up' : 'chevron-down'} size={18} color="#94a3b8" />
          </TouchableOpacity>
          {showDatePicker && (
            <View style={styles.calendarBox}>
              <Calendar
                current={targetDate || new Date().toISOString().slice(0, 10)}
                minDate={new Date().toISOString().slice(0, 10)}
                markedDates={targetDate ? { [targetDate]: { selected: true, selectedColor: '#2563eb', selectedTextColor: '#fff' } } : {}}
                onDayPress={(day) => { setTargetDate(day.dateString); setShowDatePicker(false); }}
                theme={{ todayTextColor: '#2563eb', arrowColor: '#2563eb', selectedDayBackgroundColor: '#2563eb' }}
              />
            </View>
          )}
          <TouchableOpacity style={styles.primaryBtn} onPress={saveGoal} disabled={saving}>
            {saving ? <ActivityIndicator color="#fff" /> : <Text style={styles.primaryBtnText}>Save Goal</Text>}
          </TouchableOpacity>
        </View>

        <View style={styles.card}>
          <View style={styles.cardHeader}>
            <View>
              <Text style={styles.sectionTitle}>Add Progress</Text>
              <Text style={styles.sectionSub}>Suggested monthly pace: {formatMoney(metrics.monthlyNeed)}</Text>
            </View>
            <View style={styles.stepBadge}><Text style={styles.stepBadgeText}>Save</Text></View>
          </View>
          <View style={styles.quickRow}>
            {['500', '1000', '2500'].map((item) => (
              <TouchableOpacity key={item} style={styles.quickChip} onPress={() => addContribution(item)} disabled={!goal || saving}>
                <Text style={styles.quickChipText}>+ Rs. {item}</Text>
              </TouchableOpacity>
            ))}
          </View>
          <View style={styles.inputShell}>
            <Text style={styles.prefix}>Rs.</Text>
            <TextInput style={styles.input} value={contribution} onChangeText={(v) => setContribution(v.replace(/[^0-9.]/g, ''))} placeholder="Custom amount saved" placeholderTextColor="#94a3b8" keyboardType="numeric" />
          </View>
          <TouchableOpacity style={[styles.primaryBtn, !goal && styles.disabledBtn]} onPress={() => addContribution()} disabled={saving || !goal}>
            {saving ? <ActivityIndicator color="#fff" /> : <Text style={styles.primaryBtnText}>Add to Goal</Text>}
          </TouchableOpacity>
        </View>

        <View style={styles.tipCard}>
          <MaterialCommunityIcons name="lightbulb-on-outline" size={22} color="#f59e0b" />
          <Text style={styles.tipText}>Small automatic savings work best. Add progress whenever your wallet balance grows.</Text>
        </View>

        <View style={{ height: 118 }} />
      </ScrollView>
    </MobileSafeScreen>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#f5f8ff' },
  loader: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingVertical: 12, backgroundColor: '#fff', borderBottomWidth: 1, borderBottomColor: '#e5edff' },
  iconButton: { width: 42, height: 42, borderRadius: 21, backgroundColor: '#f8fbff', alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: '#e5edff' },
  headerTitle: { color: '#0f172a', fontSize: 18, fontWeight: '400', textAlign: 'center' },
  headerSub: { color: '#64748b', fontSize: 11, fontWeight: '400', textAlign: 'center', marginTop: 2 },
  content: { flex: 1, padding: 14 },
  hero: { borderRadius: 18, padding: 18, marginBottom: 14 },
  heroTop: { flexDirection: 'row', justifyContent: 'space-between', gap: 12, marginBottom: 14 },
  heroIcon: { width: 58, height: 58, borderRadius: 20, backgroundColor: '#eff6ff', alignItems: 'center', justifyContent: 'center' },
  heroLabel: { color: '#bfdbfe', fontSize: 11, fontWeight: '400', textTransform: 'uppercase', marginBottom: 6 },
  heroTitle: { color: '#fff', fontSize: 23, lineHeight: 28, fontWeight: '400', maxWidth: 230 },
  heroAmount: { color: '#fff', fontSize: 34, fontWeight: '400' },
  heroSub: { color: '#dbeafe', fontSize: 13, fontWeight: '400', marginTop: 2, marginBottom: 14 },
  progressTrack: { height: 10, backgroundColor: 'rgba(255,255,255,0.3)', borderRadius: 999, overflow: 'hidden' },
  progressFill: { height: '100%', backgroundColor: '#22c55e', borderRadius: 999 },
  heroStats: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 16 },
  statLabel: { color: '#bfdbfe', fontSize: 10, fontWeight: '400' },
  statValue: { color: '#fff', fontSize: 13, fontWeight: '400', marginTop: 3 },
  card: { backgroundColor: '#fff', borderRadius: 16, borderWidth: 1, borderColor: '#e5edff', padding: 14, marginBottom: 14 },
  cardHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10, marginBottom: 12 },
  sectionTitle: { color: '#0f172a', fontSize: 16, fontWeight: '400' },
  sectionSub: { color: '#64748b', fontSize: 12, fontWeight: '400', marginTop: 3 },
  stepBadge: { backgroundColor: '#eff6ff', borderRadius: 999, paddingHorizontal: 10, paddingVertical: 6 },
  stepBadgeText: { color: '#2563eb', fontSize: 11, fontWeight: '400' },
  presetRow: { flexDirection: 'row', gap: 8, marginBottom: 12 },
  preset: { flex: 1, minHeight: 70, borderRadius: 13, backgroundColor: '#eff6ff', borderWidth: 1, borderColor: '#bfdbfe', alignItems: 'center', justifyContent: 'center', padding: 8 },
  presetText: { color: '#1e3a8a', fontSize: 10, fontWeight: '400', textAlign: 'center', marginTop: 5 },
  inputShell: { minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: 10, borderWidth: 1, borderColor: '#e5edff', borderRadius: 13, backgroundColor: '#fbfdff', paddingHorizontal: 13, marginBottom: 12 },
  input: { flex: 1, color: '#0f172a', fontSize: 14, fontWeight: '400', paddingVertical: 12 },
  prefix: { color: '#64748b', fontSize: 15, fontWeight: '400' },
  dateText: { flex: 1, color: '#0f172a', fontSize: 14, fontWeight: '400' },
  placeholder: { color: '#94a3b8', fontWeight: '400' },
  calendarBox: { borderWidth: 1, borderColor: '#e5edff', borderRadius: 14, overflow: 'hidden', marginBottom: 12 },
  primaryBtn: { minHeight: 50, borderRadius: 13, backgroundColor: '#2563eb', alignItems: 'center', justifyContent: 'center' },
  primaryBtnText: { color: '#fff', fontSize: 14, fontWeight: '400' },
  disabledBtn: { opacity: 0.55 },
  quickRow: { flexDirection: 'row', gap: 8, marginBottom: 12 },
  quickChip: { flex: 1, borderRadius: 999, backgroundColor: '#eff6ff', paddingVertical: 10, alignItems: 'center', borderWidth: 1, borderColor: '#bfdbfe' },
  quickChipText: { color: '#2563eb', fontSize: 12, fontWeight: '400' },
  tipCard: { flexDirection: 'row', gap: 10, backgroundColor: '#fffbeb', borderColor: '#fde68a', borderWidth: 1, borderRadius: 14, padding: 13, marginBottom: 14 },
  tipText: { flex: 1, color: '#92400e', fontSize: 12, lineHeight: 18, fontWeight: '400' },
});
