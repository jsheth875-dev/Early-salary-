import React, { useState } from 'react';
import { View, Text, StyleSheet, TextInput, TouchableOpacity, SafeAreaView, KeyboardAvoidingView, Platform, ActivityIndicator, Alert, ScrollView } from 'react-native';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { router } from 'expo-router';
import AsyncStorage from '@react-native-async-storage/async-storage';
import axios from 'axios';

import { BACKEND_URL } from "../constants";

const showAlert = (title: string, message: string) => {
  if (Platform.OS === 'web') window.alert(`${title}\n${message}`);
  else Alert.alert(title, message);
};

export default function Signup() {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [mobile, setMobile] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPwd, setShowPwd] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [loading, setLoading] = useState(false);

  const handleSignup = async () => {
    if (!name || name.trim().length < 2) { showAlert('Error', 'Enter your full name'); return; }
    if (!email || !email.includes('@')) { showAlert('Error', 'Enter a valid email'); return; }
    if (!mobile || mobile.length !== 10) { showAlert('Error', 'Enter a valid 10-digit mobile number'); return; }
    if (!password || password.length < 6) { showAlert('Error', 'Password must be at least 6 characters'); return; }
    if (password !== confirmPassword) { showAlert('Error', 'Passwords do not match'); return; }
    setLoading(true);
    try {
      const res = await axios.post(`${BACKEND_URL}/api/signup`, { name: name.trim(), email: email.toLowerCase().trim(), mobile, password, role: 'employee' });
      if (res.data.success) { await AsyncStorage.setItem('user', JSON.stringify(res.data.user)); router.replace('/dashboard'); }
    } catch (e: any) { showAlert('Error', e.response?.data?.detail || 'Signup failed.'); }
    finally { setLoading(false); }
  };

  const mismatch = confirmPassword.length > 0 && password !== confirmPassword;

  return (
    <SafeAreaView style={s.container}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={{ flex: 1 }}>
        <ScrollView contentContainerStyle={{ flexGrow: 1 }} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">

          <View style={s.banner}>
            <TouchableOpacity onPress={() => router.back()} style={s.backBtn}>
              <Ionicons name="arrow-back" size={22} color="#fff" />
            </TouchableOpacity>
            <View style={s.logo}><MaterialCommunityIcons name="account-plus" size={32} color="#fff" /></View>
            <Text style={s.bannerTitle}>Create Account</Text>
            <Text style={s.bannerSub}>Join EarlySalary today</Text>
          </View>

          <View style={s.card}>
            <Text style={s.cardTitle}>Your Details</Text>
            <Text style={s.cardSub}>Fill in your information to get started</Text>

            {([
              { label: 'FULL NAME', placeholder: 'Enter your full name', icon: 'person-outline', value: name, onChange: setName, caps: 'words' as any },
              { label: 'EMAIL ADDRESS', placeholder: 'you@company.com', icon: 'mail-outline', value: email, onChange: setEmail, keyboard: 'email-address' as any, caps: 'none' as any },
            ]).map(f => (
              <React.Fragment key={f.label}>
                <Text style={s.label}>{f.label}</Text>
                <View style={s.inputRow}>
                  <Ionicons name={f.icon as any} size={17} color="#64748b" style={{ marginRight: 10 }} />
                  <TextInput style={s.input} placeholder={f.placeholder} value={f.value} onChangeText={f.onChange} placeholderTextColor="#94a3b8" keyboardType={f.keyboard} autoCapitalize={f.caps} />
                </View>
              </React.Fragment>
            ))}

            <Text style={s.label}>MOBILE NUMBER</Text>
            <View style={s.inputRow}>
              <Text style={{ fontSize: 15, fontWeight: '700', color: '#0f172a', paddingRight: 12 }}>+91</Text>
              <View style={{ width: 1, height: 22, backgroundColor: '#e5e7eb', marginRight: 12 }} />
              <TextInput style={s.input} placeholder="10-digit mobile number" keyboardType="phone-pad" maxLength={10} value={mobile} onChangeText={setMobile} placeholderTextColor="#94a3b8" />
            </View>

            <Text style={s.label}>PASSWORD</Text>
            <View style={s.inputRow}>
              <Ionicons name="lock-closed-outline" size={17} color="#64748b" style={{ marginRight: 10 }} />
              <TextInput style={s.input} placeholder="Min. 6 characters" secureTextEntry={!showPwd} value={password} onChangeText={setPassword} placeholderTextColor="#94a3b8" />
              <TouchableOpacity onPress={() => setShowPwd(!showPwd)} style={{ padding: 6 }}>
                <Ionicons name={showPwd ? 'eye-outline' : 'eye-off-outline'} size={17} color="#94a3b8" />
              </TouchableOpacity>
            </View>

            <Text style={s.label}>CONFIRM PASSWORD</Text>
            <View style={[s.inputRow, mismatch && s.inputError]}>
              <Ionicons name="lock-closed-outline" size={17} color={mismatch ? '#dc2626' : '#64748b'} style={{ marginRight: 10 }} />
              <TextInput style={s.input} placeholder="Re-enter your password" secureTextEntry={!showConfirm} value={confirmPassword} onChangeText={setConfirmPassword} placeholderTextColor="#94a3b8" />
              <TouchableOpacity onPress={() => setShowConfirm(!showConfirm)} style={{ padding: 6 }}>
                <Ionicons name={showConfirm ? 'eye-outline' : 'eye-off-outline'} size={17} color="#94a3b8" />
              </TouchableOpacity>
            </View>
            {mismatch && <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: -10, marginBottom: 12 }}><Ionicons name="alert-circle" size={13} color="#dc2626" /><Text style={{ fontSize: 12, color: '#dc2626' }}>Passwords do not match</Text></View>}

            <TouchableOpacity onPress={handleSignup} disabled={loading} activeOpacity={0.85} style={[s.submitBtn, loading && { opacity: 0.5 }]}>
              {loading ? <ActivityIndicator color="#fff" /> : (
                <><Text style={s.submitText}>Create Account</Text><Ionicons name="arrow-forward" size={18} color="#fff" /></>
              )}
            </TouchableOpacity>

            <View style={{ flexDirection: 'row', justifyContent: 'center', alignItems: 'center', marginBottom: 14 }}>
              <Text style={{ fontSize: 14, color: '#64748b' }}>Already have an account? </Text>
              <TouchableOpacity onPress={() => router.back()}><Text style={{ fontSize: 14, color: '#111827', fontWeight: '700' }}>Sign In</Text></TouchableOpacity>
            </View>
            <Text style={{ fontSize: 12, color: '#94a3b8', textAlign: 'center', lineHeight: 18 }}>By signing up, you agree to our Terms & Privacy Policy</Text>
          </View>

          <View style={{ height: 32 }} />
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#f1f5f9' },

  banner: { paddingTop: 52, paddingBottom: 44, paddingHorizontal: 24, alignItems: 'center', backgroundColor: '#111827', position: 'relative' },
  backBtn: { position: 'absolute', top: 16, left: 20, width: 38, height: 38, borderRadius: 12, backgroundColor: 'rgba(255,255,255,0.18)', justifyContent: 'center', alignItems: 'center' },
  logo: { width: 70, height: 70, borderRadius: 22, backgroundColor: 'rgba(255,255,255,0.15)', justifyContent: 'center', alignItems: 'center', marginBottom: 14, borderWidth: 1.5, borderColor: 'rgba(255,255,255,0.25)' },
  bannerTitle: { fontSize: 24, fontWeight: '800', color: '#fff', marginBottom: 6 },
  bannerSub: { fontSize: 14, color: 'rgba(255,255,255,0.65)', fontWeight: '500' },

  card: { backgroundColor: '#fff', marginHorizontal: 16, marginTop: 16, borderRadius: 16, padding: 24, borderWidth: 1, borderColor: '#e5e7eb' },
  cardTitle: { fontSize: 20, fontWeight: '800', color: '#0f172a', marginBottom: 4 },
  cardSub: { fontSize: 13, color: '#64748b', marginBottom: 22 },
  label: { fontSize: 11, fontWeight: '700', color: '#94a3b8', marginBottom: 8, letterSpacing: 0.8 },
  inputRow: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#f8fafc', borderRadius: 10, borderWidth: 1, borderColor: '#e5e7eb', paddingHorizontal: 14, marginBottom: 16 },
  inputError: { borderColor: '#dc2626' },
  input: { flex: 1, paddingVertical: 13, fontSize: 15, color: '#0f172a' },
  submitBtn: { backgroundColor: '#111827', paddingVertical: 15, borderRadius: 12, flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 8, marginTop: 8, marginBottom: 20 },
  submitText: { fontSize: 16, fontWeight: '700', color: '#fff' },
});
