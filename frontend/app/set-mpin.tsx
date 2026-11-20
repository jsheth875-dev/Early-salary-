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

/**
 * Shown once on the phone app after the first password login (and to anyone already
 * logged in who has no mPIN yet). The mPIN then unlocks the app and confirms every
 * money action; fingerprint / face can be switched on as a faster alternative.
 */

const C = {
  bg: '#F3F7F5',
  card: '#FFFFFF',
  teal900: '#0B3B3A',
  teal700: '#12554F',
  mint: '#22B57E',
  mintLight: '#DCF3E7',
  ink: '#0E2321',
  inkDim: '#5E7370',
  line: '#E7EEEB',
  danger: '#D2463D',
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
      router.replace('/dashboard');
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
      <View style={s.content}>
        <View style={s.iconWrap}>
          <Ionicons name="lock-closed" size={30} color={C.teal700} />
        </View>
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
            Never share your mPIN. After 5 wrong tries it is cleared and you must log in with your password.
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
  screen: { flex: 1, backgroundColor: C.bg },
  content: { flex: 1, padding: 22, paddingTop: 28, alignItems: 'stretch' },
  iconWrap: {
    width: 60, height: 60, borderRadius: 20, backgroundColor: C.mintLight,
    alignItems: 'center', justifyContent: 'center', alignSelf: 'center',
  },
  title: { fontSize: 23, fontWeight: '800', color: C.teal900, textAlign: 'center', marginTop: 14 },
  subtitle: { fontSize: 13.5, color: C.inkDim, textAlign: 'center', marginTop: 8, lineHeight: 19 },
  dotsRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', marginTop: 26 },
  dots: { flexDirection: 'row', gap: 12 },
  box: {
    width: 48, height: 54, borderRadius: 12, borderWidth: 1.5, borderColor: C.line, backgroundColor: C.card,
    alignItems: 'center', justifyContent: 'center',
  },
  boxActive: { borderColor: C.teal700 },
  dotFilled: { width: 12, height: 12, borderRadius: 6, backgroundColor: C.teal700 },
  digit: { fontSize: 22, fontWeight: '800', color: C.ink },
  eye: { marginLeft: 14, padding: 6 },
  error: { color: C.danger, fontSize: 13, marginTop: 12, textAlign: 'center', minHeight: 18 },
  errorSpace: { fontSize: 13, marginTop: 12, minHeight: 18 },
  keypad: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', marginTop: 14 },
  key: { width: '31%', height: 58, borderRadius: 16, alignItems: 'center', justifyContent: 'center', marginBottom: 10, backgroundColor: C.card, borderWidth: 1, borderColor: C.line },
  keyEmpty: { width: '31%', height: 58, marginBottom: 10 },
  keyPressed: { backgroundColor: C.mintLight },
  keyText: { fontSize: 24, fontWeight: '700', color: C.ink },
  tip: { flexDirection: 'row', gap: 8, marginTop: 10, paddingHorizontal: 4 },
  tipText: { flex: 1, fontSize: 12, color: C.inkDim, lineHeight: 18 },
  logout: { alignSelf: 'center', marginTop: 12, padding: 8 },
  logoutText: { color: C.teal700, fontWeight: '700', fontSize: 14 },
});