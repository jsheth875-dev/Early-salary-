import React, { useEffect, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, TextInput, ActivityIndicator, Alert, Platform } from 'react-native';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { router } from 'expo-router';
import AsyncStorage from '@react-native-async-storage/async-storage';
import axios from 'axios';
import { BACKEND_URL } from '../constants';
import { useApiRevalidate } from '../lib/apiCache';
import MobileSafeScreen from '../components/MobileSafeScreen';

const showAlert = (title: string, message: string) => {
  if (Platform.OS === 'web') window.alert(`${title}\n${message}`);
  else Alert.alert(title, message);
};

const relationLabels: any = { spouse: 'Spouse', child: 'Child', parent: 'Parent' };

export default function GroupHealth() {
  const [loading, setLoading] = useState(true);
  const [user, setUser] = useState<any>(null);
  const [data, setData] = useState<any>(null);
  const [form, setForm] = useState({ name: '', dob: '', relation: 'spouse' });

  useEffect(() => { load(); }, []);
  // Re-draw when a background refresh brings newer data (screen may have shown the saved copy).
  useApiRevalidate(['/api/group-health/employee/', '/api/employee/'], () => load());

  const load = async () => {
    try {
      const userData = await AsyncStorage.getItem('user');
      const parsed = userData ? JSON.parse(userData) : null;
      setUser(parsed);
      if (!parsed?.employee_id) return;
      const res = await axios.get(`${BACKEND_URL}/api/group-health/employee/${parsed.employee_id}`);
      setData(res.data);
      const allowed = res.data.allowed_relations || [];
      if (allowed.length) setForm(current => ({ ...current, relation: allowed[0] }));
    } catch (e) {
      console.error(e);
      showAlert('Error', 'Unable to load group health details');
    } finally {
      setLoading(false);
    }
  };

  const addMember = async () => {
    if (!form.name.trim() || !form.dob.trim()) return showAlert('Missing Details', 'Enter name and DOB');
    try {
      await axios.post(`${BACKEND_URL}/api/group-health/family-members`, {
        employee_id: user.employee_id,
        name: form.name,
        dob: form.dob,
        relation: form.relation,
      });
      setForm({ name: '', dob: '', relation: data.allowed_relations?.[0] || 'spouse' });
      await load();
    } catch (e: any) {
      showAlert('Error', e.response?.data?.detail || 'Failed to save family member');
    }
  };

  const deleteMember = async (member: any) => {
    try {
      await axios.delete(`${BACKEND_URL}/api/group-health/family-members/${member.id}?employee_id=${user.employee_id}`);
      await load();
    } catch (e: any) {
      showAlert('Error', e.response?.data?.detail || 'Failed to delete family member');
    }
  };

  const openHealthCard = () => {
    const card = data?.health_card;
    if (!card?.id) return;
    const url = `${BACKEND_URL}/api/group-health/cards/${card.id}/download?employee_id=${user.employee_id}`;
    if (Platform.OS === 'web') window.open(url, '_blank');
  };

  if (loading) return <MobileSafeScreen style={styles.loader}><ActivityIndicator size="large" color="#12554F" /></MobileSafeScreen>;

  const program = data?.program || {};
  const allowedRelations = data?.allowed_relations || [];
  const locked = program.enrollment_locked;
  const facilityDisabled = data?.facility_disabled === true;

  return (
    <MobileSafeScreen style={styles.safe}>
      <View style={styles.header}>
        <TouchableOpacity style={styles.backBtn} onPress={() => router.back()}>
          <Ionicons name="arrow-back" size={20} color="#0E2321" />
        </TouchableOpacity>
        <View>
          <Text style={styles.title}>Group Health Insurance</Text>
          <Text style={styles.sub}>{program.selected_coverage_tier ? 'Corporate enrollment' : 'Not available yet'}</Text>
        </View>
      </View>

      <ScrollView contentContainerStyle={styles.body} showsVerticalScrollIndicator={false}>
        {!data?.enabled ? (
          <View style={styles.empty}>
            <MaterialCommunityIcons name="shield-alert-outline" size={46} color="#94A6A2" />
            <Text style={styles.emptyTitle}>{facilityDisabled ? 'Group health is unavailable' : 'Group health is not open'}</Text>
            <Text style={styles.emptyText}>
              {facilityDisabled ? (data?.reason || 'Admin has disabled Group Health Insurance for your employer.') : 'Your employer has not selected a group health coverage option yet.'}
            </Text>
            <TouchableOpacity style={[styles.secondaryBtn, { marginTop: 14, paddingHorizontal: 18 }]} onPress={() => router.back()}>
              <Ionicons name="arrow-back" size={18} color="#12554F" />
              <Text style={styles.secondaryText}>Go Back</Text>
            </TouchableOpacity>
          </View>
        ) : (
          <>
            <View style={styles.hero}>
              <MaterialCommunityIcons name="hospital-building" size={34} color="#12554F" />
              <View style={{ flex: 1 }}>
                <Text style={styles.cardTitle}>{data.coverage_options?.[program.selected_coverage_tier]?.label || 'Selected coverage'}</Text>
                <Text style={styles.cardSub}>{locked ? 'Family data locked after quotation sent' : 'Add eligible family members before quotation'}</Text>
              </View>
            </View>

            {allowedRelations.length > 0 && !locked ? (
              <View style={styles.card}>
                <Text style={styles.sectionTitle}>Add Family Member</Text>
                <View style={styles.relationRow}>
                  {allowedRelations.map((relation: string) => (
                    <TouchableOpacity key={relation} style={[styles.chip, form.relation === relation && styles.chipActive]} onPress={() => setForm({ ...form, relation })}>
                      <Text style={[styles.chipText, form.relation === relation && styles.chipTextActive]}>{relationLabels[relation] || relation}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
                <TextInput style={styles.input} value={form.name} onChangeText={name => setForm({ ...form, name })} placeholder="Full name" placeholderTextColor="#94A6A2" />
                <TextInput style={styles.input} value={form.dob} onChangeText={dob => setForm({ ...form, dob })} placeholder="DOB (YYYY-MM-DD)" placeholderTextColor="#94A6A2" />
                <TouchableOpacity style={styles.primaryBtn} onPress={addMember}>
                  <Ionicons name="add-circle-outline" size={18} color="#fff" />
                  <Text style={styles.primaryText}>Add Member</Text>
                </TouchableOpacity>
              </View>
            ) : null}

            <View style={styles.card}>
              <Text style={styles.sectionTitle}>Family Details</Text>
              {(data.family_members || []).length === 0 ? (
                <Text style={styles.emptyText}>No family members added.</Text>
              ) : data.family_members.map((member: any) => (
                <View key={member.id} style={styles.memberRow}>
                  <View>
                    <Text style={styles.memberName}>{member.name}</Text>
                    <Text style={styles.memberSub}>{relationLabels[member.relation] || member.relation} | DOB {member.dob}</Text>
                  </View>
                  {!locked ? (
                    <TouchableOpacity onPress={() => deleteMember(member)}><Ionicons name="trash-outline" size={18} color="#D2463D" /></TouchableOpacity>
                  ) : null}
                </View>
              ))}
            </View>

            <View style={styles.card}>
              <Text style={styles.sectionTitle}>Health Card</Text>
              {data.health_card ? (
                <TouchableOpacity style={styles.secondaryBtn} onPress={openHealthCard}>
                  <Ionicons name="card-outline" size={18} color="#12554F" />
                  <Text style={styles.secondaryText}>View / Download Health Card</Text>
                </TouchableOpacity>
              ) : (
                <Text style={styles.emptyText}>Health card will appear here after Admin uploads it.</Text>
              )}
            </View>
          </>
        )}
      </ScrollView>
    </MobileSafeScreen>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#F3F7F5' },
  loader: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: '#F3F7F5' },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: '#fff', paddingHorizontal: 18, paddingVertical: 16, borderBottomWidth: 1, borderBottomColor: '#E7EEEB' },
  backBtn: { width: 38, height: 38, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: '#F3F7F5' },
  title: { fontSize: 20, fontWeight: '400', color: '#0E2321' },
  sub: { fontSize: 12, color: '#5E7370', marginTop: 2 },
  body: { padding: 18, paddingBottom: 116 },
  hero: { flexDirection: 'row', alignItems: 'center', gap: 14, backgroundColor: '#fff', borderRadius: 16, padding: 16, borderWidth: 1, borderColor: '#DCF3E7', marginBottom: 14 },
  card: { backgroundColor: '#fff', borderRadius: 16, padding: 16, borderWidth: 1, borderColor: '#E7EEEB', marginBottom: 14 },
  cardTitle: { fontSize: 16, fontWeight: '400', color: '#0E2321' },
  cardSub: { fontSize: 12, color: '#5E7370', marginTop: 3 },
  sectionTitle: { fontSize: 15, fontWeight: '400', color: '#0E2321', marginBottom: 10 },
  relationRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 10 },
  chip: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 999, backgroundColor: '#F3F7F5', borderWidth: 1, borderColor: '#E7EEEB' },
  chipActive: { backgroundColor: '#12554F', borderColor: '#12554F' },
  chipText: { fontSize: 12, fontWeight: '400', color: '#5E7370' },
  chipTextActive: { color: '#fff' },
  input: { backgroundColor: '#F3F7F5', borderWidth: 1, borderColor: '#E7EEEB', borderRadius: 12, paddingHorizontal: 12, paddingVertical: 12, marginBottom: 10, color: '#0E2321' },
  primaryBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, backgroundColor: '#12554F', borderRadius: 12, paddingVertical: 13 },
  primaryText: { color: '#fff', fontWeight: '400' },
  secondaryBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, backgroundColor: '#E4F0EE', borderRadius: 12, paddingVertical: 13 },
  secondaryText: { color: '#12554F', fontWeight: '400' },
  memberRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: '#F3F7F5' },
  memberName: { fontSize: 14, fontWeight: '400', color: '#0E2321' },
  memberSub: { fontSize: 12, color: '#5E7370', marginTop: 2 },
  empty: { alignItems: 'center', justifyContent: 'center', backgroundColor: '#fff', borderRadius: 18, padding: 24, borderWidth: 1, borderColor: '#E7EEEB' },
  emptyTitle: { fontSize: 17, fontWeight: '400', color: '#0E2321', marginTop: 12 },
  emptyText: { fontSize: 13, color: '#5E7370', lineHeight: 20, textAlign: 'center' },
});