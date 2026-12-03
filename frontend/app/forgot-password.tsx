/**
 * Reset password (admin / employer email accounts), Claude obsidian design.
 * Same APIs: POST /api/forgot-password (emails an 8-character code), POST /api/reset-password.
 */
import React, { useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { router } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import axios from 'axios';
import { BACKEND_URL } from '../constants';
import { AUTH, AuthButton, AuthInput } from '../components/claude/AuthUi';
import { Float } from '../components/claude/motion';
import { LineIcon, TileIcon } from '../components/claude/icons';
import { FONT } from '../lib/fonts';

export default function ForgotPassword() {
  const [step, setStep] = useState<'email' | 'reset'>('email');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const send = async () => {
    if (!email.includes('@')) return setMsg({ ok: false, text: 'Please enter a valid email address.' });
    setBusy(true); setMsg(null);
    try {
      const r = await axios.post(`${BACKEND_URL}/api/forgot-password`, { email: email.toLowerCase().trim() });
      if (r.data.success) {
        if (r.data.dev_reset_code) setCode(r.data.dev_reset_code); // only returned in local development
        setStep('reset');
        setMsg({ ok: true, text: `If an account exists for this email, we sent an 8-character code. It expires in 1 hour.${__DEV__ && r.data.dev_status ? ` [Local test] ${r.data.dev_status}` : ''}` });
      }
    } catch (e: any) { setMsg({ ok: false, text: e.response?.data?.detail || 'Failed to send the reset request.' }); }
    finally { setBusy(false); }
  };
  const reset = async () => {
    if (!code.trim()) return setMsg({ ok: false, text: 'Enter the reset code from your email.' });
    if (pw.length < 6) return setMsg({ ok: false, text: 'Password must be at least 6 characters.' });
    if (pw !== pw2) return setMsg({ ok: false, text: 'Passwords do not match.' });
    setBusy(true); setMsg(null);
    try {
      const r = await axios.post(`${BACKEND_URL}/api/reset-password`, { token: code.trim().toUpperCase(), new_password: pw });
      if (r.data.success) router.replace('/');
    } catch (e: any) { setMsg({ ok: false, text: e.response?.data?.detail || 'Failed to reset the password.' }); }
    finally { setBusy(false); }
  };

  return (
    <SafeAreaView style={s.screen}>
      <View pointerEvents="none" style={s.glowA} />
      <View pointerEvents="none" style={s.glowB} />
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
          <TouchableOpacity onPress={() => (step === 'reset' ? setStep('email') : router.canGoBack() ? router.back() : router.replace('/'))} style={s.back} accessibilityLabel="Back">
            <LineIcon glyph="back" size={20} color={AUTH.ink} />
          </TouchableOpacity>
          <Float amplitude={4}><TileIcon glyph="lock" tone="royal" size={68} /></Float>
          <Text style={s.h}>{step === 'email' ? 'Reset your password' : 'Set a new password'}</Text>
          <Text style={s.p}>{step === 'email' ? 'For admin and employer accounts. Employees log in with an OTP.' : `Enter the code sent to ${email}.`}</Text>
          {step === 'email' ? (
            <AuthInput label="Email" value={email} onChangeText={setEmail} placeholder="you@company.com" keyboardType="email-address" />
          ) : (
            <>
              <AuthInput label="Reset code" value={code} onChangeText={(t) => setCode(t.toUpperCase())} placeholder="8 characters" autoCapitalize="characters" spaced />
              <AuthInput label="New password" value={pw} onChangeText={setPw} placeholder="At least 6 characters" secure />
              <AuthInput label="Confirm password" value={pw2} onChangeText={setPw2} placeholder="Repeat the password" secure />
            </>
          )}
          {msg ? <Text style={[s.msg, { color: msg.ok ? AUTH.radiant : AUTH.danger }]}>{msg.text}</Text> : null}
          <AuthButton title={step === 'email' ? 'Send reset code' : 'Reset password'} busy={busy} onPress={step === 'email' ? send : reset} />
          {step === 'reset' ? <TouchableOpacity onPress={send} disabled={busy} style={{ marginTop: 16 }}><Text style={s.link}>Send the code again</Text></TouchableOpacity> : null}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: AUTH.bg, overflow: 'hidden' },
  glowA: { position: 'absolute', top: -120, right: -110, width: 360, height: 360, borderRadius: 360, backgroundColor: 'rgba(0,214,143,0.14)' },
  glowB: { position: 'absolute', bottom: -160, left: -130, width: 400, height: 400, borderRadius: 400, backgroundColor: 'rgba(4,106,77,0.22)' },
  content: { flexGrow: 1, padding: 24, alignItems: 'center', width: '100%', maxWidth: 460, alignSelf: 'center' },
  back: { alignSelf: 'flex-start', width: 40, height: 40, borderRadius: 12, backgroundColor: AUTH.card, borderWidth: 1, borderColor: AUTH.line, alignItems: 'center', justifyContent: 'center', marginBottom: 28 },
  h: { fontFamily: FONT.headBold, fontSize: 24, color: AUTH.ink, textAlign: 'center', marginTop: 18 },
  p: { fontFamily: FONT.regular, fontSize: 13.5, color: AUTH.dim, textAlign: 'center', marginTop: 8, marginBottom: 24, lineHeight: 20 },
  msg: { fontFamily: FONT.medium, fontSize: 13, textAlign: 'center', marginBottom: 12, lineHeight: 18 },
  link: { fontFamily: FONT.semibold, fontSize: 13, color: AUTH.radiant },
});
