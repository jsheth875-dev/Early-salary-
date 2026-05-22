import React, { useState, useEffect } from 'react';
import {
  View, Text, StyleSheet, TextInput, TouchableOpacity,
  SafeAreaView, ScrollView, Platform, Alert, ActivityIndicator, Switch,
} from 'react-native';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { router } from 'expo-router';
import AsyncStorage from '@react-native-async-storage/async-storage';
import axios from 'axios';
import { LinearGradient } from 'expo-linear-gradient';

import { BACKEND_URL } from "../constants";

const showAlert = (t: string, m: string) =>
  Platform.OS === 'web' ? window.alert(`${t}\n${m}`) : Alert.alert(t, m);

const MODES = [
  { id: 'own_vehicle', label: 'Own Vehicle',       icon: 'car',              color: '#4f46e5', bg: '#ede9fe' },
  { id: 'cab',         label: 'Cab / Taxi',        icon: 'taxi',             color: '#d97706', bg: '#fef3c7' },
  { id: 'auto',        label: 'Auto',              icon: 'rickshaw',         color: '#16a34a', bg: '#dcfce7' },
  { id: 'public',      label: 'Public Transport',  icon: 'bus',              color: '#2563eb', bg: '#dbeafe' },
  { id: 'other',       label: 'Other',             icon: 'dots-horizontal',  color: '#6b7280', bg: '#f3f4f6' },
];

export default function ConveyanceRequest() {
  const [employeeId, setEmployeeId] = useState('');
  const [fromLocation, setFromLocation] = useState('');
  const [toLocation, setToLocation] = useState('');
  const [travelDate, setTravelDate] = useState(new Date().toISOString().slice(0, 10));
  const [mode, setMode] = useState('');
  const [distanceKm, setDistanceKm] = useState('');
  const [amount, setAmount] = useState('');
  const [purpose, setPurpose] = useState('');
  const [returnTrip, setReturnTrip] = useState(false);
  const [loading, setLoading] = useState(false);
  const [submitted, setSubmitted] = useState(false);

  useEffect(() => {
    AsyncStorage.getItem('user').then(d => {
      if (d) { const u = JSON.parse(d); setEmployeeId(u.employee_id || ''); }
    });
  }, []);

  const handleSubmit = async () => {
    if (!fromLocation.trim()) { showAlert('Error', 'Enter origin location'); return; }
    if (!toLocation.trim())   { showAlert('Error', 'Enter destination'); return; }
    if (!travelDate)          { showAlert('Error', 'Enter travel date'); return; }
    if (!mode)                { showAlert('Error', 'Select mode of transport'); return; }
    if (!amount || parseFloat(amount) <= 0) { showAlert('Error', 'Enter valid amount'); return; }
    if (!purpose.trim())      { showAlert('Error', 'Enter purpose of travel'); return; }

    setLoading(true);
    try {
      const res = await axios.post(`${BACKEND_URL}/api/conveyance/submit`, {
        employee_id: employeeId,
        from_location: fromLocation.trim(),
        to_location: toLocation.trim(),
        travel_date: travelDate,
        mode_of_transport: mode,
        distance_km: parseFloat(distanceKm) || 0,
        amount_claimed: parseFloat(amount),
        purpose: purpose.trim(),
        return_trip: returnTrip,
      });
      if (res.data.success) setSubmitted(true);
    } catch (e: any) {
      showAlert('Error', e.response?.data?.detail || 'Submission failed. Please try again.');
    } finally { setLoading(false); }
  };

  // â”€â”€ SUCCESS â”€â”€
  if (submitted) {
    return (
      <SafeAreaView style={s.container}>
        <View style={s.successWrap}>
          <View style={s.successIcon}>
            <Ionicons name="checkmark-circle" size={56} color="#16a34a" />
          </View>
          <Text style={s.successTitle}>Request Submitted!</Text>
          <Text style={s.successSub}>Your conveyance claim is now with your manager (L1) for approval.</Text>

          <View style={s.flowCard}>
            {[
              { label: 'L1 â€“ Direct Manager', icon: 'person-circle', status: 'pending', color: '#d97706', bg: '#fef3c7' },
              { label: 'L2 â€“ Senior Manager', icon: 'people-circle', status: 'waiting', color: '#94a3b8', bg: '#f1f5f9' },
              { label: 'HR â€“ Final Approval', icon: 'shield-checkmark', status: 'waiting', color: '#94a3b8', bg: '#f1f5f9' },
            ].map((step, i) => (
              <View key={step.label} style={s.flowStep}>
                <View style={[s.flowDot, { backgroundColor: step.bg }]}>
                  <Ionicons name={step.icon as any} size={18} color={step.color} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={s.flowLabel}>{step.label}</Text>
                  <Text style={[s.flowStatus, { color: step.color }]}>
                    {step.status === 'pending' ? 'â— Awaiting Review' : 'â—‹ Waiting'}
                  </Text>
                </View>
                {i < 2 && <View style={s.flowLine} />}
              </View>
            ))}
          </View>

          <TouchableOpacity onPress={() => router.push('/conveyance-history' as any)} style={s.primaryBtn}>
            <Text style={s.primaryBtnText}>Track My Request</Text>
          </TouchableOpacity>
          <TouchableOpacity style={s.ghostBtn} onPress={() => router.replace('/dashboard')}>
            <Text style={s.ghostBtnText}>Back to Dashboard</Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    );
  }

  // â”€â”€ FORM â”€â”€
  return (
    <SafeAreaView style={s.container}>
      <View style={s.header}>
        <TouchableOpacity onPress={() => router.back()} style={s.backBtn}>
          <Ionicons name="arrow-back" size={22} color="#fff" />
        </TouchableOpacity>
        <View>
          <Text style={s.headerTitle}>Conveyance Request</Text>
          <Text style={s.headerSub}>Travel reimbursement claim</Text>
        </View>
        <View style={{ width: 38 }} />
      </View>

      {/* Approval flow strip */}
      <View style={s.flowStrip}>
        {['L1 Review', 'L2 Review', 'HR Approval', 'Approved'].map((step, i) => (
          <React.Fragment key={step}>
            <View style={s.stripItem}>
              <View style={[s.stripDot, i === 0 && s.stripDotActive]}>
                <Text style={[s.stripDotText, i === 0 && { color: '#fff' }]}>{i + 1}</Text>
              </View>
              <Text style={[s.stripLabel, i === 0 && s.stripLabelActive]}>{step}</Text>
            </View>
            {i < 3 && <View style={s.stripConnector} />}
          </React.Fragment>
        ))}
      </View>

      <ScrollView showsVerticalScrollIndicator={false} style={s.scroll}>
        {/* Journey */}
        <Text style={s.sectionLabel}>Journey Details</Text>
        <View style={s.journeyCard}>
          <View style={s.journeyRow}>
            <View style={[s.journeyDot, { backgroundColor: '#10b981' }]} />
            <View style={s.journeyField}>
              <Text style={s.journeyFieldLabel}>From</Text>
              <TextInput
                style={s.journeyInput}
                placeholder="Origin location"
                value={fromLocation}
                onChangeText={setFromLocation}
                placeholderTextColor="#94a3b8"
              />
            </View>
          </View>
          <View style={s.journeyConnectorLine} />
          <View style={s.journeyRow}>
            <View style={[s.journeyDot, { backgroundColor: '#64748b' }]} />
            <View style={s.journeyField}>
              <Text style={s.journeyFieldLabel}>To</Text>
              <TextInput
                style={s.journeyInput}
                placeholder="Destination"
                value={toLocation}
                onChangeText={setToLocation}
                placeholderTextColor="#94a3b8"
              />
            </View>
          </View>
        </View>

        {/* Date + Distance */}
        <View style={s.rowInputs}>
          <View style={s.halfInput}>
            <Text style={s.sectionLabel}>Travel Date</Text>
            <View style={s.inputBox}>
              <Ionicons name="calendar-outline" size={16} color="#64748b" style={{ marginRight: 8 }} />
              <TextInput
                style={s.inlineInput}
                placeholder="YYYY-MM-DD"
                value={travelDate}
                onChangeText={setTravelDate}
                placeholderTextColor="#94a3b8"
              />
            </View>
          </View>
          <View style={s.halfInput}>
            <Text style={s.sectionLabel}>Distance (km)</Text>
            <View style={s.inputBox}>
              <MaterialCommunityIcons name="map-marker-distance" size={16} color="#64748b" style={{ marginRight: 8 }} />
              <TextInput
                style={s.inlineInput}
                placeholder="0"
                value={distanceKm}
                onChangeText={setDistanceKm}
                keyboardType="numeric"
                placeholderTextColor="#94a3b8"
              />
            </View>
          </View>
        </View>

        {/* Mode of Transport */}
        <Text style={s.sectionLabel}>Mode of Transport</Text>
        <View style={s.modeGrid}>
          {MODES.map(m => {
            const active = mode === m.id;
            return (
              <TouchableOpacity key={m.id} onPress={() => setMode(m.id)} activeOpacity={0.8}
                style={[s.modeBtn, active && s.modeBtnActive]}>
                <View style={[s.modeBtnInner, active && { backgroundColor: '#111827' }]}>
                  <View style={[s.modeIconBg, { backgroundColor: active ? 'rgba(255,255,255,0.15)' : m.bg }]}>
                    <MaterialCommunityIcons name={m.icon as any} size={22} color={active ? '#fff' : m.color} />
                  </View>
                  <Text style={[s.modeLabel, active && { color: '#fff' }]}>{m.label}</Text>
                </View>
              </TouchableOpacity>
            );
          })}
        </View>

        {/* Amount */}
        <Text style={s.sectionLabel}>Amount Claimed</Text>
        <View style={s.amtRow}>
          <Text style={s.amtSymbol}>â‚¹</Text>
          <TextInput
            style={s.amtInput}
            placeholder="Enter fare amount"
            value={amount}
            onChangeText={setAmount}
            keyboardType="numeric"
            placeholderTextColor="#94a3b8"
          />
        </View>

        {/* Purpose */}
        <Text style={s.sectionLabel}>Purpose of Travel</Text>
        <View style={s.descBox}>
          <TextInput
            style={s.descInput}
            placeholder="e.g. Client meeting at Andheri office, Field visit to vendor site..."
            value={purpose}
            onChangeText={setPurpose}
            multiline
            numberOfLines={3}
            placeholderTextColor="#94a3b8"
          />
        </View>

        {/* Return Trip Toggle */}
        <View style={s.toggleRow}>
          <View style={{ flex: 1 }}>
            <Text style={s.toggleLabel}>Return Trip</Text>
            <Text style={s.toggleSub}>Claiming for both onward and return journey</Text>
          </View>
          <Switch
            value={returnTrip}
            onValueChange={setReturnTrip}
            trackColor={{ false: '#e5e7eb', true: '#111827' }}
            thumbColor={returnTrip ? '#fff' : '#fff'}
          />
        </View>

        {returnTrip && (
          <View style={s.returnNote}>
            <Ionicons name="information-circle-outline" size={15} color="#64748b" />
            <Text style={s.returnNoteText}>
              You've indicated this is a return trip. Enter the total fare for both journeys.
            </Text>
          </View>
        )}

        {/* Submit */}
        <TouchableOpacity onPress={handleSubmit} disabled={loading} activeOpacity={0.85}
          style={[s.submitBtn, loading && { opacity: 0.5 }]}>
          {loading ? <ActivityIndicator color="#fff" /> : (
            <>
              <MaterialCommunityIcons name="send" size={18} color="#fff" />
              <Text style={s.submitText}>Submit Conveyance Claim</Text>
            </>
          )}
        </TouchableOpacity>

        <View style={{ height: 40 }} />
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#f1f5f9' },

  header: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    backgroundColor: '#111827', paddingHorizontal: 20, paddingVertical: 14,
  },
  backBtn: { width: 38, height: 38, borderRadius: 12, backgroundColor: 'rgba(255,255,255,0.18)', justifyContent: 'center', alignItems: 'center' },
  headerTitle: { fontSize: 17, fontWeight: '800', color: '#fff', textAlign: 'center' },
  headerSub: { fontSize: 11, color: 'rgba(255,255,255,0.65)', textAlign: 'center', marginTop: 2 },

  flowStrip: {
    flexDirection: 'row', alignItems: 'center', backgroundColor: '#fff',
    paddingHorizontal: 16, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: '#e5e7eb',
  },
  stripItem: { alignItems: 'center', gap: 4 },
  stripDot: {
    width: 26, height: 26, borderRadius: 13, backgroundColor: '#e5e7eb',
    justifyContent: 'center', alignItems: 'center',
  },
  stripDotActive: { backgroundColor: '#111827' },
  stripDotText: { fontSize: 11, fontWeight: '800', color: '#94a3b8' },
  stripLabel: { fontSize: 9, color: '#94a3b8', fontWeight: '600', textAlign: 'center' },
  stripLabelActive: { color: '#111827' },
  stripConnector: { flex: 1, height: 1.5, backgroundColor: '#e5e7eb', marginHorizontal: 4, marginBottom: 14 },

  scroll: { flex: 1, paddingHorizontal: 16 },
  sectionLabel: { fontSize: 11, fontWeight: '700', color: '#94a3b8', textTransform: 'uppercase', letterSpacing: 0.8, marginTop: 20, marginBottom: 10 },

  journeyCard: {
    backgroundColor: '#fff', borderRadius: 14, padding: 16,
    borderWidth: 1, borderColor: '#e5e7eb',
  },
  journeyRow: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  journeyDot: { width: 12, height: 12, borderRadius: 6 },
  journeyConnectorLine: { width: 1.5, height: 20, backgroundColor: '#e5e7eb', marginLeft: 5, marginVertical: 6 },
  journeyField: { flex: 1 },
  journeyFieldLabel: { fontSize: 10, fontWeight: '700', color: '#94a3b8', textTransform: 'uppercase', letterSpacing: 0.5, marginBottom: 4 },
  journeyInput: { fontSize: 15, fontWeight: '600', color: '#0f172a', paddingVertical: 4 },

  rowInputs: { flexDirection: 'row', gap: 12 },
  halfInput: { flex: 1 },
  inputBox: {
    flexDirection: 'row', alignItems: 'center',
    backgroundColor: '#fff', borderRadius: 10, borderWidth: 1, borderColor: '#e5e7eb', paddingHorizontal: 12, paddingVertical: 10,
  },
  inlineInput: { flex: 1, fontSize: 14, color: '#0f172a', fontWeight: '600' },

  modeGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  modeBtn: { width: '30%', borderRadius: 12, overflow: 'hidden', borderWidth: 1.5, borderColor: '#e5e7eb' },
  modeBtnActive: { borderColor: '#111827' },
  modeBtnInner: { padding: 12, alignItems: 'center', gap: 6, backgroundColor: '#fff' },
  modeIconBg: { width: 42, height: 42, borderRadius: 12, justifyContent: 'center', alignItems: 'center' },
  modeLabel: { fontSize: 11, fontWeight: '600', color: '#374151', textAlign: 'center' },

  amtRow: {
    flexDirection: 'row', alignItems: 'center',
    backgroundColor: '#fff', borderRadius: 12, borderWidth: 1.5, borderColor: '#e5e7eb', paddingHorizontal: 16,
  },
  amtSymbol: { fontSize: 26, fontWeight: '800', color: '#111827', marginRight: 8 },
  amtInput: { flex: 1, fontSize: 24, fontWeight: '800', color: '#0f172a', paddingVertical: 14 },

  descBox: {
    backgroundColor: '#fff', borderRadius: 12, borderWidth: 1, borderColor: '#e5e7eb',
    paddingHorizontal: 14, paddingTop: 12, paddingBottom: 8, minHeight: 90,
  },
  descInput: { fontSize: 14, color: '#0f172a', textAlignVertical: 'top', lineHeight: 22 },

  toggleRow: {
    flexDirection: 'row', alignItems: 'center',
    backgroundColor: '#fff', borderRadius: 12, padding: 16, marginTop: 20,
    borderWidth: 1, borderColor: '#e5e7eb',
  },
  toggleLabel: { fontSize: 15, fontWeight: '700', color: '#0f172a' },
  toggleSub: { fontSize: 12, color: '#64748b', marginTop: 2 },

  returnNote: {
    flexDirection: 'row', gap: 8, alignItems: 'flex-start',
    backgroundColor: '#f8fafc', borderRadius: 10, padding: 12, marginTop: 10,
    borderWidth: 1, borderColor: '#e5e7eb',
  },
  returnNoteText: { flex: 1, fontSize: 12, color: '#64748b', lineHeight: 18 },

  submitBtn: {
    flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 10,
    backgroundColor: '#111827', borderRadius: 12, paddingVertical: 16, marginTop: 24,
  },
  submitText: { fontSize: 16, fontWeight: '700', color: '#fff' },

  successWrap: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  successIcon: { width: 100, height: 100, borderRadius: 32, backgroundColor: '#dcfce7', justifyContent: 'center', alignItems: 'center', marginBottom: 24 },
  successTitle: { fontSize: 26, fontWeight: '800', color: '#0f172a', marginBottom: 8 },
  successSub: { fontSize: 14, color: '#64748b', textAlign: 'center', lineHeight: 22, marginBottom: 28, paddingHorizontal: 20 },

  flowCard: {
    width: '100%', backgroundColor: '#fff', borderRadius: 16, padding: 20, marginBottom: 24,
    borderWidth: 1, borderColor: '#e5e7eb',
  },
  flowStep: { flexDirection: 'row', alignItems: 'flex-start', gap: 14, position: 'relative', marginBottom: 4 },
  flowDot: { width: 36, height: 36, borderRadius: 11, justifyContent: 'center', alignItems: 'center' },
  flowLabel: { fontSize: 14, fontWeight: '700', color: '#0f172a', marginTop: 2 },
  flowStatus: { fontSize: 12, fontWeight: '600', marginTop: 4 },
  flowLine: {
    position: 'absolute', left: 17, top: 36, width: 1.5, height: 24, backgroundColor: '#e5e7eb',
  },

  primaryBtn: {
    width: '100%', backgroundColor: '#111827', borderRadius: 12,
    paddingVertical: 15, alignItems: 'center', marginBottom: 12,
  },
  primaryBtnText: { fontSize: 16, fontWeight: '700', color: '#fff' },
  ghostBtn: { alignItems: 'center', paddingVertical: 14 },
  ghostBtnText: { fontSize: 15, fontWeight: '600', color: '#64748b' },
});
