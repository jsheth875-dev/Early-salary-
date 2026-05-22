import React, { useState, useEffect } from 'react';
import { View, Text, StyleSheet, TextInput, TouchableOpacity, SafeAreaView, ScrollView, Platform, Alert, ActivityIndicator } from 'react-native';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { router } from 'expo-router';
import AsyncStorage from '@react-native-async-storage/async-storage';
import axios from 'axios';
import * as DocumentPicker from 'expo-document-picker';

import { BACKEND_URL } from "../constants";

const showAlert = (t: string, m: string) => { if (Platform.OS === 'web') window.alert(`${t}\n${m}`); else Alert.alert(t, m); };

const categories = [
  { id: 'travel',      name: 'Travel',       icon: 'car',             color: '#4f46e5', bg: '#ede9fe', route: null },
  { id: 'food',        name: 'Food & Meals',  icon: 'food',            color: '#d97706', bg: '#fef3c7', route: null },
  { id: 'office',      name: 'Office',        icon: 'office-building', color: '#2563eb', bg: '#dbeafe', route: null },
  { id: 'client',      name: 'Client Meet',   icon: 'account-group',   color: '#16a34a', bg: '#dcfce7', route: null },
  { id: 'conveyance',  name: 'Conveyance',    icon: 'car-clock',       color: '#7c3aed', bg: '#ede9fe', route: '/conveyance-request' },
  { id: 'other',       name: 'Other',         icon: 'dots-horizontal', color: '#6b7280', bg: '#f3f4f6', route: null },
];

export default function SubmitExpense() {
  const [category, setCategory] = useState('');
  const [amount, setAmount] = useState('');
  const [description, setDescription] = useState('');
  const [loading, setLoading] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [employeeId, setEmployeeId] = useState('');
  const [receipt, setReceipt] = useState<{ name: string; uri: string } | null>(null);

  useEffect(() => {
    AsyncStorage.getItem('user').then(d => { if (d) { const u = JSON.parse(d); if (u.employee_id) setEmployeeId(u.employee_id); } }).catch(() => {});
  }, []);

  const handleAttach = async () => {
    try {
      const res = await DocumentPicker.getDocumentAsync({ type: ['image/*', 'application/pdf'], copyToCacheDirectory: true });
      if (!res.canceled && res.assets.length > 0) { const a = res.assets[0]; setReceipt({ name: a.name, uri: a.uri }); }
    } catch { showAlert('Error', 'Could not open file picker.'); }
  };

  const handleCategorySelect = (cat: typeof categories[0]) => {
    if (cat.route) { router.push(cat.route as any); return; }
    setCategory(cat.id);
  };

  const handleSubmit = async () => {
    if (!category) { showAlert('Error', 'Please select a category'); return; }
    if (!amount || parseFloat(amount) <= 0) { showAlert('Error', 'Please enter a valid amount'); return; }
    if (!description) { showAlert('Error', 'Please enter a description'); return; }
    setLoading(true);
    try {
      const res = await axios.post(`${BACKEND_URL}/api/expenses/submit`, { employee_id: employeeId, category, amount: parseFloat(amount), description });
      if (res.data.success) setSubmitted(true);
    } catch (e: any) { showAlert('Error', e.response?.data?.detail || 'Failed to submit expense.'); }
    finally { setLoading(false); }
  };

  const resetForm = () => { setSubmitted(false); setCategory(''); setAmount(''); setDescription(''); setReceipt(null); };

  if (submitted) {
    const cat = categories.find(c => c.id === category);
    return (
      <SafeAreaView style={s.container}>
        <View style={s.successWrap}>
          <View style={s.successIcon}>
            <Ionicons name="checkmark-circle" size={56} color="#16a34a" />
          </View>
          <Text style={s.successTitle}>Expense Submitted!</Text>
          <Text style={s.successSub}>â‚¹{parseFloat(amount).toLocaleString()} for {cat?.name} is pending approval.</Text>
          <TouchableOpacity onPress={resetForm} style={s.primaryBtn}>
            <Text style={s.primaryBtnText}>Submit Another Expense</Text>
          </TouchableOpacity>
          <TouchableOpacity style={s.ghostBtn} onPress={() => router.back()}>
            <Text style={s.ghostBtnText}>Back to Dashboard</Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={s.container}>
      <View style={s.header}>
        <TouchableOpacity onPress={() => router.back()} style={s.backBtn}>
          <Ionicons name="arrow-back" size={22} color="#fff" />
        </TouchableOpacity>
        <Text style={s.headerTitle}>Submit Expense</Text>
        <View style={{ width: 38 }} />
      </View>

      <ScrollView showsVerticalScrollIndicator={false} style={s.scroll}>
        <Text style={s.sectionLabel}>SELECT CATEGORY</Text>
        <View style={s.catGrid}>
          {categories.map(cat => {
            const active = category === cat.id;
            return (
              <TouchableOpacity key={cat.id} onPress={() => handleCategorySelect(cat)} activeOpacity={0.8}
                style={[s.catBtn, active && s.catBtnActive]}>
                <View style={[s.catBtnInner, active && { backgroundColor: '#111827' }]}>
                  <View style={[s.catIconBg, { backgroundColor: active ? 'rgba(255,255,255,0.15)' : cat.bg }]}>
                    <MaterialCommunityIcons name={cat.icon as any} size={22} color={active ? '#fff' : cat.color} />
                  </View>
                  <Text style={[s.catName, active && { color: '#fff' }]}>{cat.name}</Text>
                  {cat.route && (
                    <View style={{ backgroundColor: active ? 'rgba(255,255,255,0.2)' : '#f1f5f9', paddingHorizontal: 6, paddingVertical: 2, borderRadius: 6 }}>
                      <Text style={{ fontSize: 9, fontWeight: '700', color: active ? '#fff' : '#64748b' }}>â†’ Flow</Text>
                    </View>
                  )}
                </View>
              </TouchableOpacity>
            );
          })}
        </View>

        <Text style={s.sectionLabel}>AMOUNT</Text>
        <View style={s.amtRow}>
          <Text style={s.amtSymbol}>â‚¹</Text>
          <TextInput style={s.amtInput} placeholder="0" value={amount} onChangeText={setAmount} keyboardType="numeric" placeholderTextColor="#94a3b8" />
        </View>

        <Text style={s.sectionLabel}>DESCRIPTION</Text>
        <View style={s.descBox}>
          <TextInput style={s.descInput} placeholder="e.g. Cab to client office, Team lunch..." value={description} onChangeText={setDescription} multiline numberOfLines={4} placeholderTextColor="#94a3b8" />
        </View>

        <Text style={s.sectionLabel}>RECEIPT</Text>
        {receipt ? (
          <View style={s.attachedRow}>
            <View style={s.attachedIcon}><Ionicons name="document-attach" size={20} color="#16a34a" /></View>
            <Text style={s.attachedName} numberOfLines={1}>{receipt.name}</Text>
            <TouchableOpacity onPress={() => setReceipt(null)} style={{ padding: 2 }}>
              <Ionicons name="close-circle" size={22} color="#dc2626" />
            </TouchableOpacity>
          </View>
        ) : (
          <TouchableOpacity style={s.attachBtn} onPress={handleAttach} activeOpacity={0.8}>
            <View style={s.attachIconBg}><Ionicons name="cloud-upload-outline" size={24} color="#64748b" /></View>
            <Text style={s.attachTitle}>Tap to attach receipt</Text>
            <Text style={s.attachSub}>Images or PDF â€¢ Optional</Text>
          </TouchableOpacity>
        )}

        <TouchableOpacity onPress={handleSubmit} disabled={loading} activeOpacity={0.85}
          style={[s.submitWrap, loading && { opacity: 0.5 }]}>
          {loading ? <ActivityIndicator color="#fff" /> : (
            <><Text style={s.submitText}>Submit Expense</Text><Ionicons name="arrow-forward" size={18} color="#fff" /></>
          )}
        </TouchableOpacity>
        <View style={{ height: 40 }} />
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#f1f5f9' },
  scroll: { flex: 1, paddingHorizontal: 16 },

  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: '#111827', paddingHorizontal: 20, paddingVertical: 14 },
  headerTitle: { fontSize: 17, fontWeight: '700', color: '#fff' },
  backBtn: { width: 38, height: 38, borderRadius: 12, backgroundColor: 'rgba(255,255,255,0.18)', justifyContent: 'center', alignItems: 'center' },

  sectionLabel: { fontSize: 11, fontWeight: '700', color: '#94a3b8', letterSpacing: 0.8, marginTop: 20, marginBottom: 10 },

  catGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  catBtn: { width: '30%', borderRadius: 14, overflow: 'hidden', borderWidth: 1.5, borderColor: '#e5e7eb' },
  catBtnActive: { borderColor: '#111827' },
  catBtnInner: { padding: 14, alignItems: 'center', gap: 6, backgroundColor: '#fff' },
  catIconBg: { width: 44, height: 44, borderRadius: 13, justifyContent: 'center', alignItems: 'center' },
  catName: { fontSize: 11, fontWeight: '600', color: '#374151', textAlign: 'center' },

  amtRow: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#fff', borderRadius: 12, borderWidth: 1.5, borderColor: '#e5e7eb', paddingHorizontal: 18 },
  amtSymbol: { fontSize: 26, fontWeight: '800', color: '#111827', marginRight: 6 },
  amtInput: { flex: 1, fontSize: 26, fontWeight: '800', color: '#0f172a', paddingVertical: 16 },

  descBox: { backgroundColor: '#fff', borderRadius: 12, borderWidth: 1, borderColor: '#e5e7eb', paddingHorizontal: 16, paddingTop: 12, paddingBottom: 6, minHeight: 100 },
  descInput: { fontSize: 15, color: '#0f172a', textAlignVertical: 'top', lineHeight: 22 },

  attachBtn: { backgroundColor: '#fff', borderRadius: 14, borderWidth: 1.5, borderColor: '#e5e7eb', borderStyle: 'dashed', padding: 24, alignItems: 'center', gap: 8 },
  attachIconBg: { width: 52, height: 52, borderRadius: 16, backgroundColor: '#f8fafc', justifyContent: 'center', alignItems: 'center', marginBottom: 4 },
  attachTitle: { fontSize: 14, fontWeight: '700', color: '#374151' },
  attachSub: { fontSize: 12, color: '#94a3b8' },

  attachedRow: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: '#fff', borderRadius: 14, padding: 14, borderWidth: 1, borderColor: '#bbf7d0' },
  attachedIcon: { width: 38, height: 38, borderRadius: 10, backgroundColor: '#dcfce7', justifyContent: 'center', alignItems: 'center' },
  attachedName: { flex: 1, fontSize: 14, fontWeight: '600', color: '#16a34a' },

  submitWrap: {
    flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 10,
    backgroundColor: '#111827', borderRadius: 12, paddingVertical: 16, marginTop: 20,
  },
  submitText: { fontSize: 16, fontWeight: '700', color: '#fff' },

  successWrap: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 32 },
  successIcon: { width: 100, height: 100, borderRadius: 32, backgroundColor: '#dcfce7', justifyContent: 'center', alignItems: 'center', marginBottom: 24 },
  successTitle: { fontSize: 26, fontWeight: '800', color: '#0f172a', marginBottom: 8 },
  successSub: { fontSize: 14, color: '#64748b', textAlign: 'center', lineHeight: 22, marginBottom: 32, paddingHorizontal: 20 },
  primaryBtn: { width: '100%', backgroundColor: '#111827', borderRadius: 12, paddingVertical: 15, alignItems: 'center', marginBottom: 12 },
  primaryBtnText: { fontSize: 16, fontWeight: '700', color: '#fff' },
  ghostBtn: { paddingVertical: 14, alignItems: 'center', width: '100%' },
  ghostBtnText: { fontSize: 15, fontWeight: '600', color: '#64748b' },
});
