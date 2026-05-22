import React, { useState, useEffect } from 'react';
import {
  View, Text, StyleSheet, TextInput, TouchableOpacity,
  SafeAreaView, KeyboardAvoidingView, Platform,
  ActivityIndicator, Alert, ScrollView,
} from 'react-native';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { router } from 'expo-router';
import AsyncStorage from '@react-native-async-storage/async-storage';
import axios from 'axios';

import { BACKEND_URL } from "../constants";

const LOCAL_DEMO_USERS = [
  { id: 'local-admin', name: 'Admin', email: 'admin', password: 'Admin123', role: 'admin', employee_id: 'admin_001' },
  { id: 'local-staff', name: 'Staff', email: 'staff', password: 'Staff123', role: 'employer', employee_id: 'staff_001', company_name: 'Demo Staff' },
];

const showAlert = (title: string, message: string) => {
  if (Platform.OS === 'web') window.alert(`${title}\n${message}`);
  else Alert.alert(title, message);
};

export default function Login() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [checkingAuth, setCheckingAuth] = useState(true);

  useEffect(() => { checkExistingAuth(); }, []);

  const checkExistingAuth = async () => {
    try {
      const userData = await AsyncStorage.getItem('user');
      if (userData) {
        const user = JSON.parse(userData);
        if (user.role === 'admin') router.replace('/admin-panel');
        else if (user.role === 'employer') router.replace('/employer-panel');
        else router.replace('/dashboard');
      }
    } catch {}
    finally { setCheckingAuth(false); }
  };

  const handleLogin = async () => {
    if (!email || !password) { showAlert('Error', 'Please enter email and password'); return; }
    setLoading(true);
    const loginId = email.toLowerCase().trim();
    try {
      const response = await axios.post(`${BACKEND_URL}/api/login`, { email: loginId, password });
      if (response.data.success) {
        const userData = response.data.user;
        await AsyncStorage.setItem('user', JSON.stringify(userData));
        setTimeout(() => {
          if (userData.role === 'employer') router.replace('/employer-panel');
          else if (userData.role === 'admin') router.replace('/admin-panel');
          else router.replace('/dashboard');
        }, 100);
      }
    } catch (error: any) {
      const localUser = LOCAL_DEMO_USERS.find(u => u.email === loginId && u.password === password);
      if (localUser) {
        const { password: _p, ...userData } = localUser;
        await AsyncStorage.setItem('user', JSON.stringify(userData));
        setTimeout(() => {
          if (userData.role === 'employer') router.replace('/employer-panel');
          else if (userData.role === 'admin') router.replace('/admin-panel');
          else router.replace('/dashboard');
        }, 100);
        return;
      }
      showAlert('Error', error.response?.data?.detail || 'Login failed. Please try again.');
    } finally { setLoading(false); }
  };

  if (checkingAuth) return <View style={st.loader}><ActivityIndicator size="large" color="#111827" /></View>;

  return (
    <SafeAreaView style={st.container}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={{ flex: 1 }}>
        <ScrollView contentContainerStyle={st.scroll} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">

          {/* Header */}
          <View style={st.banner}>
            <View style={st.logoCircle}>
              <MaterialCommunityIcons name="cash-fast" size={36} color="#fff" />
            </View>
            <Text style={st.brandName}>EarlySalary</Text>
            <Text style={st.brandSub}>Your salary, when you need it</Text>
          </View>

          {/* Login Card */}
          <View style={st.card}>
            <Text style={st.cardTitle}>Welcome back</Text>
            <Text style={st.cardSub}>Login to access your employee benefits</Text>

            <Text style={st.label}>EMAIL ADDRESS</Text>
            <View style={st.inputWrap}>
              <Ionicons name="mail-outline" size={17} color="#64748b" style={{ marginRight: 10 }} />
              <TextInput style={st.input} placeholder="you@company.com" keyboardType="email-address"
                autoCapitalize="none" value={email} onChangeText={setEmail} placeholderTextColor="#94a3b8" />
            </View>

            <Text style={st.label}>PASSWORD</Text>
            <View style={st.inputWrap}>
              <Ionicons name="lock-closed-outline" size={17} color="#64748b" style={{ marginRight: 10 }} />
              <TextInput style={st.input} placeholder="Enter your password" secureTextEntry={!showPassword}
                value={password} onChangeText={setPassword} placeholderTextColor="#94a3b8" />
              <TouchableOpacity onPress={() => setShowPassword(!showPassword)} style={{ padding: 6 }}>
                <Ionicons name={showPassword ? 'eye-outline' : 'eye-off-outline'} size={17} color="#94a3b8" />
              </TouchableOpacity>
            </View>

            <TouchableOpacity style={st.forgot} onPress={() => router.push('/forgot-password')}>
              <Text style={st.forgotText}>Forgot Password?</Text>
            </TouchableOpacity>

            <TouchableOpacity style={[st.loginBtn, (!email || !password || loading) && st.loginBtnDisabled]}
              onPress={handleLogin} disabled={!email || !password || loading}>
              {loading ? <ActivityIndicator color="#fff" /> : (
                <><Text style={st.loginBtnText}>Sign In</Text><Ionicons name="arrow-forward" size={18} color="#fff" /></>
              )}
            </TouchableOpacity>

            <View style={st.signupRow}>
              <Text style={st.signupText}>Don't have an account? </Text>
              <TouchableOpacity onPress={() => router.push('/signup')}>
                <Text style={st.signupLink}>Sign Up</Text>
              </TouchableOpacity>
            </View>
          </View>

          <View style={st.footer}>
            <Text style={st.footerText}>Need help? </Text>
            <TouchableOpacity><Text style={st.footerLink}>Contact Support</Text></TouchableOpacity>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const st = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#f1f5f9' },
  loader: { flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: '#f1f5f9' },
  scroll: { flexGrow: 1 },

  banner: { paddingTop: 60, paddingBottom: 52, alignItems: 'center', backgroundColor: '#111827' },
  logoCircle: { width: 76, height: 76, borderRadius: 24, backgroundColor: 'rgba(255,255,255,0.15)', justifyContent: 'center', alignItems: 'center', marginBottom: 18, borderWidth: 1.5, borderColor: 'rgba(255,255,255,0.25)' },
  brandName: { fontSize: 28, fontWeight: '800', color: '#fff', marginBottom: 6 },
  brandSub: { fontSize: 14, color: 'rgba(255,255,255,0.65)', fontWeight: '500' },

  card: { backgroundColor: '#fff', marginHorizontal: 20, marginTop: -1, borderRadius: 0, padding: 28, borderTopWidth: 1, borderColor: '#e5e7eb' },
  cardTitle: { fontSize: 22, fontWeight: '800', color: '#0f172a', marginBottom: 6 },
  cardSub: { fontSize: 13, color: '#64748b', marginBottom: 26 },

  label: { fontSize: 11, fontWeight: '700', color: '#94a3b8', marginBottom: 8, letterSpacing: 0.8 },
  inputWrap: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#f8fafc', borderRadius: 10, borderWidth: 1, borderColor: '#e5e7eb', marginBottom: 18, paddingHorizontal: 14 },
  input: { flex: 1, paddingVertical: 13, fontSize: 15, color: '#0f172a' },

  forgot: { alignSelf: 'flex-end', marginBottom: 24 },
  forgotText: { fontSize: 13, color: '#64748b', fontWeight: '600' },

  loginBtn: { backgroundColor: '#111827', paddingVertical: 15, borderRadius: 12, flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 8, marginBottom: 20 },
  loginBtnDisabled: { opacity: 0.4 },
  loginBtnText: { color: '#fff', fontSize: 16, fontWeight: '700' },

  signupRow: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center' },
  signupText: { fontSize: 14, color: '#64748b' },
  signupLink: { fontSize: 14, color: '#111827', fontWeight: '700' },

  footer: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', marginVertical: 24 },
  footerText: { fontSize: 13, color: '#94a3b8' },
  footerLink: { fontSize: 13, color: '#374151', fontWeight: '600' },
});
