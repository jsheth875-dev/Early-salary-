import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  BackHandler,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';

import { useAuth } from '../lib/session';
import { accountKey, biometricReady, isWeakPin, promptBiometric, saveNewPin, setBiometricEnabled } from '../lib/quickAuth';
import { FONT } from '../lib/fonts';
import { TileIcon } from '../components/claude/icons';

/**
 * Shown once on the phone app after the first password login (and to anyone already
 * logged in who has no mPIN yet). The mPIN then unlocks the app and confirms every
 * money action; fingerprint / face can be switched on as a faster alternative.
 */

// Claude obsidian lock palette (same as the app lock in SecurityGate).
const C = {
  bg: '#080B0A',
  card: 'rgba(255,255,255,0.06)',
  teal900: '#F5F7F6',
  teal700: '#00D68F',
  mint: '#00D68F',
  mintLight: 'rgba(0,214,143,0.18)',
  ink: '#F5F7F6',
  inkDim: '#A0B8AB',
  line: 'rgba(255,255,255,0.07)',
  danger: '#FF7A85',
};

const ask = (title: string, message: string, yes: string, no: string) =>
  new Promise<boolean>((resolve) => {
    Alert.alert(title, message, [
      { text: no, style: 'cancel', onPress: () => resolve(false) },
      { text: yes, onPress: () => resolve(true) },
    ], { cancelable: false });
  });

export default function SetMpinScreen() {
  const { user, signOut } = useAuth();
  // Step 1: type a new mPIN. Step 2: type it again to confirm.
  const [step, setStep] = useState<1 | 2>(1);
  const [pin, setPinState] = useState('');
  // Kept in a ref too, so very fast taps never lose a digit.
  const pinRef = useRef('');
  const setPin = (value: string | ((p: string) => string)) => {
    const next = typeof value === 'function' ? value(pinRef.current) : value;
    pinRef.current = next;
    setPinState(next);
  };
  const [first, setFirst] = useState('');
  const [show, setShow] = useState(false); // "eye" button: lets the user see the digits while SETTING the mPIN only
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  // An mPIN is required on the phone app: the Back button can't skip this screen.
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => true);
    return () => sub.remove();
  }, []);

  const finish = async (chosen: string) => {
    setSaving(true);
    try {
      await saveNewPin(chosen, accountKey(user));
      if (await biometricReady()) {
        const wants = await ask(
          'Use fingerprint / face too?',
          'Unlock the app and confirm payments with your fingerprint or face. Your mPIN still works as a backup.',
          'Enable',
          'Not now',
        );
        if (wants && (await promptBiometric('Confirm to enable biometric unlock', 'Cancel')) === 'ok') {
          await setBiometricEnabled(true);
        }
      }
      // Back to the screen that asked (the app stays loaded, no reload); after sign-in, open the app.
      if (router.canGoBack()) router.back();
      else router.replace('/');
    } catch {
      setError('Could not save your mPIN. Please try again.');
      setSaving(false);
    }
  };

  // React on the 4th digit straight away (no extra button press).
  const onDigits = (value: string) => {
    if (value.length < 4) return;
    if (step === 1) {
      if (isWeakPin(value)) {
        setError('Too easy to guess (like 1111 or 1234). Choose another mPIN.');
        setPin('');
        return;
      }
      setFirst(value);
      setPin('');
      setStep(2);
      return;
    }
    if (value !== first) {
      setError('The mPINs did not match. Please start again.');
      setFirst('');
      setPin('');
      setStep(1);
      return;
    }
    finish(value);
  };

  const press = (key: string) => {
    if (saving) return;
    setError('');
    if (key === 'del') {
      setPin((p) => p.slice(0, -1));
      return;
    }
    if (pinRef.current.length >= 4) return;
    const next = pinRef.current + key;
    setPin(next);
    if (next.length === 4) setTimeout(() => onDigits(next), 120); // short pause so the 4th dot shows
  };

  const logout = async () => {
    await signOut();
    router.replace('/');
  };

  return (
    <SafeAreaView style={s.screen}>
      <View style={s.glowA} />
      <View style={s.glowB} />
      <View style={s.content}>
        <TileIcon glyph="lock" tone="royal" size={68} style={{ alignSelf: 'center' }} />
        <Text style={s.title}>{step === 1 ? 'Set your mPIN' : 'Confirm your mPIN'}</Text>
        <Text style={s.subtitle}>
          {step === 1
            ? 'Create a 4-digit mPIN. You will use it to open the app and to confirm withdrawals, early salary requests and bill payments.'
            : 'Enter the same 4 digits again.'}
        </Text>

        <View style={s.dotsRow}>
          <View style={s.dots}>
            {[0, 1, 2, 3].map((i) => (
              <View key={i} style={[s.box, pin.length === i && s.boxActive]}>
                {pin.length > i ? (
                  show ? <Text style={s.digit}>{pin[i]}</Text> : <View style={s.dotFilled} />
                ) : null}
              </View>
            ))}
          </View>
          <Pressable onPress={() => setShow((v) => !v)} hitSlop={12} style={s.eye} accessibilityLabel={show ? 'Hide mPIN' : 'Show mPIN'}>
            <Ionicons name={show ? 'eye-off-outline' : 'eye-outline'} size={22} color={C.teal700} />
          </Pressable>
        </View>
        {error ? <Text style={s.error}>{error}</Text> : <Text style={s.errorSpace}> </Text>}
        {saving ? <ActivityIndicator color={C.teal700} style={{ marginTop: 4 }} /> : null}

        <View style={s.keypad}>
          {['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', 'del'].map((key, i) => (
            key === '' ? <View key={`e${i}`} style={s.keyEmpty} /> : (
              <Pressable
                key={key}
                onPress={() => press(key)}
                style={({ pressed }) => [s.key, pressed && s.keyPressed]}
                accessibilityLabel={key === 'del' ? 'Delete' : key}
              >
                {key === 'del'
                  ? <Ionicons name="backspace-outline" size={24} color={C.ink} />
                  : <Text style={s.keyText}>{key}</Text>}
              </Pressable>
            )
          ))}
        </View>

        <View style={s.tip}>
          <Ionicons name="shield-checkmark-outline" size={18} color={C.mint} />
          <Text style={s.tipText}>
            Never share your mPIN. After 5 wrong tries it is cleared and you must log in again with OTP.
          </Text>
        </View>

        <Pressable onPress={logout} style={s.logout}>
          <Text style={s.logoutText}>Not you? Log out</Text>
        </Pressable>
      </View>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: C.bg, overflow: 'hidden' },
  content: { flex: 1, padding: 22, paddingTop: 36, alignItems: 'stretch', width: '100%', maxWidth: 420, alignSelf: 'center' },
  glowA: { position: 'absolute', top: -120, right: -100, width: 360, height: 360, borderRadius: 360, backgroundColor: 'rgba(0,214,143,0.16)' },
  glowB: { position: 'absolute', bottom: -140, left: -120, width: 380, height: 380, borderRadius: 380, backgroundColor: 'rgba(4,106,77,0.22)' },
  iconWrap: {
    width: 60, height: 60, borderRadius: 20, backgroundColor: C.mintLight,
    alignItems: 'center', justifyContent: 'center', alignSelf: 'center',
  },
  title: { fontFamily: FONT.headBold, fontSize: 23, fontWeight: 'normal', color: C.teal900, textAlign: 'center', marginTop: 14 },
  subtitle: { fontFamily: FONT.regular, fontSize: 13.5, color: C.inkDim, textAlign: 'center', marginTop: 8, lineHeight: 19 },
  dotsRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', marginTop: 26 },
  dots: { flexDirection: 'row', gap: 12 },
  box: {
    width: 48, height: 54, borderRadius: 20, borderColor: C.line, backgroundColor: C.card,
    alignItems: 'center', justifyContent: 'center',
    borderWidth: 1,
  },
  boxActive: { borderColor: C.teal700, borderWidth: 1.5 },
  dotFilled: { width: 12, height: 12, borderRadius: 6, backgroundColor: C.teal700 },
  digit: { fontFamily: FONT.headBold, fontSize: 22, fontWeight: 'normal', color: C.ink },
  eye: { marginLeft: 14, padding: 6 },
  error: { fontFamily: FONT.regular, color: C.danger, fontSize: 13, marginTop: 12, textAlign: 'center', minHeight: 18 },
  errorSpace: { fontFamily: FONT.regular, fontSize: 13, marginTop: 12, minHeight: 18 },
  keypad: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', marginTop: 14 },
  key: { width: '31%', height: 58, borderRadius: 29, alignItems: 'center', justifyContent: 'center', marginBottom: 10, backgroundColor: C.card, borderWidth: 1, borderColor: C.line },
  keyEmpty: { width: '31%', height: 58, marginBottom: 10 },
  keyPressed: { backgroundColor: C.mintLight },
  keyText: { fontFamily: FONT.headBold, fontSize: 24, fontWeight: 'normal', color: C.ink },
  tip: { flexDirection: 'row', gap: 8, marginTop: 10, padding: 12, borderRadius: 14, backgroundColor: 'rgba(0,214,143,0.10)' },
  tipText: { fontFamily: FONT.regular, flex: 1, fontSize: 12, color: C.inkDim, lineHeight: 18 },
  logout: { alignSelf: 'center', marginTop: 12, padding: 8 },
  logoutText: { fontFamily: FONT.bold, color: C.teal700, fontWeight: 'normal', fontSize: 14 },
});