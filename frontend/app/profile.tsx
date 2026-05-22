import React, { useState, useEffect } from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, SafeAreaView, ActivityIndicator } from 'react-native';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { router } from 'expo-router';
import AsyncStorage from '@react-native-async-storage/async-storage';
import axios from 'axios';

import { BACKEND_URL } from "../constants";

interface User { id: string; name: string; email: string; mobile: string; employee_id: string; }
interface Employee { name: string; email: string; monthly_salary: number; joining_date: string; bank_account: string; bank_name: string; employer_name?: string; }

export default function Profile() {
  const [user, setUser] = useState<User | null>(null);
  const [employee, setEmployee] = useState<Employee | null>(null);
  const [loading, setLoading] = useState(true);
  const [loggingOut, setLoggingOut] = useState(false);

  useEffect(() => { loadUserAndData(); }, []);

  const loadUserAndData = async () => {
    try {
      const ud = await AsyncStorage.getItem('user');
      if (ud) { const p = JSON.parse(ud); setUser(p); await fetchEmployee(p.employee_id); }
    } catch { setLoading(false); }
  };

  const fetchEmployee = async (id: string) => {
    try { const r = await axios.get(`${BACKEND_URL}/api/employee/${id}`); setEmployee(r.data); }
    catch {} finally { setLoading(false); }
  };

  const handleLogout = async () => {
    setLoggingOut(true);
    try { await axios.post(`${BACKEND_URL}/api/logout`); } catch {}
    await AsyncStorage.removeItem('user');
    router.replace('/');
    setLoggingOut(false);
  };

  const getInitials = (n: string) => n.split(' ').map(x => x[0]).join('').toUpperCase().slice(0, 2);

  if (loading) return <View style={s.loader}><ActivityIndicator size="large" color="#111827" /></View>;

  const menuSections = [
    { title: 'Account', items: [
      { icon: 'person-outline', label: 'Personal Information', sub: '', color: '#64748b', bg: '#f8fafc', route: '/personal-info' },
      { icon: 'card-outline', label: 'Bank Details', sub: employee?.bank_name || '', color: '#64748b', bg: '#f8fafc', route: '/bank-details' },
      { icon: 'shield-checkmark-outline', label: 'Security & Privacy', sub: '', color: '#64748b', bg: '#f8fafc', route: '/security-privacy' },
    ]},
    { title: 'Settings', items: [
      { icon: 'notifications-outline', label: 'Notifications', sub: '', color: '#64748b', bg: '#f8fafc', route: '/notifications' },
      { icon: 'language-outline', label: 'Language', sub: 'English', color: '#64748b', bg: '#f8fafc', route: null },
      { icon: 'help-circle-outline', label: 'Help & Support', sub: '', color: '#64748b', bg: '#f8fafc', route: '/help-support' },
    ]},
    { title: 'About', items: [
      { icon: 'document-text-outline', label: 'Terms & Conditions', sub: '', color: '#94a3b8', bg: '#f8fafc', route: '/terms-conditions' },
      { icon: 'lock-closed-outline', label: 'Privacy Policy', sub: '', color: '#94a3b8', bg: '#f8fafc', route: '/privacy-policy' },
      { icon: 'information-circle-outline', label: 'About App', sub: 'v1.0.0', color: '#94a3b8', bg: '#f8fafc', route: null },
    ]},
  ];

  return (
    <SafeAreaView style={s.container}>
      <ScrollView showsVerticalScrollIndicator={false}>
        <View style={s.banner}>
          <TouchableOpacity onPress={() => router.back()} style={s.backBtn}>
            <Ionicons name="arrow-back" size={22} color="#fff" />
          </TouchableOpacity>
          <View style={s.avatarRing}><Text style={s.avatarText}>{user ? getInitials(user.name) : 'U'}</Text></View>
          <Text style={s.bannerName}>{user?.name || 'User'}</Text>
          <Text style={s.bannerEmail}>{user?.email}</Text>
          {employee?.employer_name && (
            <View style={s.companyPill}>
              <MaterialCommunityIcons name="office-building" size={13} color="rgba(255,255,255,0.85)" />
              <Text style={s.companyText}>{employee.employer_name}</Text>
            </View>
          )}
          <View style={s.statsRow}>
            <View style={s.statItem}><Text style={s.statVal}>{employee?.monthly_salary ? `â‚¹${employee.monthly_salary.toLocaleString('en-IN')}` : 'â€”'}</Text><Text style={s.statLabel}>Monthly Salary</Text></View>
            <View style={s.statDiv} />
            <View style={s.statItem}><Text style={s.statVal}>{employee?.joining_date || 'â€”'}</Text><Text style={s.statLabel}>Joined</Text></View>
          </View>
        </View>

        <View style={s.body}>
          {menuSections.map(section => (
            <View key={section.title} style={s.section}>
              <Text style={s.sectionTitle}>{section.title}</Text>
              <View style={s.menuCard}>
                {section.items.map((item, idx) => (
                  <TouchableOpacity key={item.label} style={[s.menuRow, idx < section.items.length - 1 && s.menuRowBorder]}
                    onPress={() => item.route && router.push(item.route as any)} activeOpacity={0.75}>
                    <View style={[s.menuIcon, { backgroundColor: item.bg }]}>
                      <Ionicons name={item.icon as any} size={18} color={item.color} />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={s.menuLabel}>{item.label}</Text>
                      {item.sub ? <Text style={s.menuSub}>{item.sub}</Text> : null}
                    </View>
                    <Ionicons name="chevron-forward" size={16} color="#94a3b8" />
                  </TouchableOpacity>
                ))}
              </View>
            </View>
          ))}

          <TouchableOpacity style={s.logoutBtn} onPress={handleLogout} disabled={loggingOut}>
            {loggingOut ? <ActivityIndicator color="#dc2626" /> : (
              <>
                <View style={[s.menuIcon, { backgroundColor: '#fee2e2' }]}>
                  <Ionicons name="log-out-outline" size={18} color="#dc2626" />
                </View>
                <Text style={s.logoutText}>Sign Out</Text>
                <Ionicons name="chevron-forward" size={16} color="#dc2626" />
              </>
            )}
          </TouchableOpacity>
          <View style={{ height: 40 }} />
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#f1f5f9' },
  loader: { flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: '#f1f5f9' },

  banner: { paddingTop: 56, paddingBottom: 32, paddingHorizontal: 24, alignItems: 'center', backgroundColor: '#111827', position: 'relative' },
  backBtn: { position: 'absolute', top: 16, left: 20, width: 38, height: 38, borderRadius: 12, backgroundColor: 'rgba(255,255,255,0.18)', justifyContent: 'center', alignItems: 'center' },
  avatarRing: { width: 80, height: 80, borderRadius: 40, backgroundColor: 'rgba(255,255,255,0.2)', justifyContent: 'center', alignItems: 'center', marginBottom: 14, borderWidth: 2, borderColor: 'rgba(255,255,255,0.35)' },
  avatarText: { fontSize: 30, fontWeight: '800', color: '#fff' },
  bannerName: { fontSize: 22, fontWeight: '800', color: '#fff', marginBottom: 4 },
  bannerEmail: { fontSize: 13, color: 'rgba(255,255,255,0.7)', marginBottom: 10 },
  companyPill: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: 'rgba(255,255,255,0.15)', paddingHorizontal: 14, paddingVertical: 6, borderRadius: 20, marginBottom: 20 },
  companyText: { fontSize: 12, color: '#fff', fontWeight: '600' },
  statsRow: { flexDirection: 'row', width: '100%', backgroundColor: 'rgba(255,255,255,0.1)', borderRadius: 14, paddingVertical: 14, paddingHorizontal: 20 },
  statItem: { flex: 1, alignItems: 'center' },
  statVal: { fontSize: 15, fontWeight: '800', color: '#fff', marginBottom: 3 },
  statLabel: { fontSize: 11, color: 'rgba(255,255,255,0.6)', fontWeight: '500' },
  statDiv: { width: 1, backgroundColor: 'rgba(255,255,255,0.2)', marginVertical: 4 },

  body: { paddingHorizontal: 16, paddingTop: 20 },
  section: { marginBottom: 16 },
  sectionTitle: { fontSize: 11, fontWeight: '700', color: '#94a3b8', letterSpacing: 1, marginBottom: 8, textTransform: 'uppercase' },

  menuCard: { backgroundColor: '#fff', borderRadius: 14, overflow: 'hidden', borderWidth: 1, borderColor: '#e5e7eb' },
  menuRow: { flexDirection: 'row', alignItems: 'center', padding: 14, gap: 12 },
  menuRowBorder: { borderBottomWidth: 1, borderBottomColor: '#f1f5f9' },
  menuIcon: { width: 36, height: 36, borderRadius: 10, justifyContent: 'center', alignItems: 'center' },
  menuLabel: { fontSize: 14, fontWeight: '600', color: '#0f172a' },
  menuSub: { fontSize: 12, color: '#94a3b8', marginTop: 2 },

  logoutBtn: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: '#fff', borderRadius: 14, padding: 14, borderWidth: 1, borderColor: '#fee2e2', marginBottom: 20 },
  logoutText: { flex: 1, fontSize: 14, fontWeight: '700', color: '#dc2626' },
});
