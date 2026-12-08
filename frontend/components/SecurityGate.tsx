import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  AppState,
  BackHandler,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { LineIcon } from './claude/icons';
import { router } from 'expo-router';
import { useAuth } from '../lib/session';
import { markOnceSeen, PASSWORD_ROUTE_FLAG, shouldShowOnce } from '../lib/featureTips';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { refreshSession } from '../lib/auth';
import {
  checkPin,
  getQuickAuthSettings,
  isAppUnlocked,
  markAppLocked,
  markAppUnlocked,
  needsMpinSetup,
  LOCKED_OUT_MESSAGE,
  lockOutQuickPin,
  promptBiometric,
  cancelBiometricPrompt,
  QuickAuthSettings,
} from '../lib/quickAuth';
import { FONT } from '../lib/fonts';

/**
 * One component (mounted once in app/_layout.tsx) that does two jobs:
 *
 * 1. App lock: the app is covered by a lock screen until the user unlocks with
 *    fingerprint/face or mPIN:
 *      - every time the app is opened fresh (also after swiping it away from recent apps),
 *      - when it comes back after more than LOCK_AFTER_BACKGROUND_MS in the background.
 *    The back button cannot remove the lock (it closes the app instead).
 *
 * 2. confirmSensitive(): screens call this before moving money (withdraw, early salary,
 *    bill pay). It asks for biometrics or the mPIN and resolves true/false.
 *    If the user has neither switched on, it resolves true straight away.
 */

// Leaving the app yourself (Home button, switching apps, swiping it away): locked the moment you leave.
// Leaving because the app itself opened something (camera, file picker, share sheet, UPI app,
// phone dialer...): a short grace period so the user is not asked again on coming straight back.
const EXTERNAL_SCREEN_GRACE_MS = 2 * 60 * 1000;
const TOUCH_BEFORE_LEAVE_MS = 1500;

let lastTouchAt = 0;
let externalUntil = 0;
/** Called from the root view on every touch (app/_layout.tsx). */
export function noteAppTouch() {
  lastTouchAt = Date.now();
}
/** The app is about to show a system screen by itself (e.g. a permission pop-up): don't lock for it. */
export function allowSystemScreen(ms = 60 * 1000) {
  externalUntil = Date.now() + ms;
}
// True while the fingerprint / face prompt is open (it can briefly send the app to the background).
let promptingBiometric = false;
// Only ONE fingerprint prompt at a time. Two at once (fresh start + "app became active" both
// asking) made Android cancel one and leave the other hanging: fingerprint accepted, app still locked.
let biometricInFlightPromise: Promise<string> | null = null;
const runBiometric = (message: string, cancelLabel: string): Promise<string> => {
  if (biometricInFlightPromise) return biometricInFlightPromise;
  promptingBiometric = true;
  const timeout = new Promise<string>((resolve) => setTimeout(() => resolve('cancel'), 60000));
  biometricInFlightPromise = Promise.race([
    promptBiometric(message, cancelLabel).then((r) => String(r)).catch(() => 'cancel'),
    timeout,
  ]).finally(() => {
    biometricInFlightPromise = null;
    setTimeout(() => { promptingBiometric = false; }, 700);
  });
  return biometricInFlightPromise;
};

const C = {
  bg: '#F7F9F8',
  card: '#FFFFFF',
  teal900: '#003D2B',
  teal700: '#046A4D',
  mint: '#00B97B',
  mintLight: '#E4F4EE',
  ink: '#101C17',
  inkDim: '#566A5F',
  line: '#E5ECE8',
  danger: '#C62B3A',
};

let requestHandler: ((reason: string) => Promise<boolean>) | null = null;
let lockHandler: (() => void) | null = null;

/** Lock the app now (used after a few minutes without touching it). Returns false if no lock is set up. */
export function lockAppNow(): boolean {
  if (!lockHandler) return false;
  lockHandler();
  return true;
}

/** Ask for biometrics / mPIN before a money action. Resolves true when allowed. */
export function confirmSensitive(reason: string): Promise<boolean> {
  if (!requestHandler) return Promise.resolve(true);
  return requestHandler(reason);
}

const notify = (title: string, message: string) => {
  if (Platform.OS === 'web' && typeof window !== 'undefined') {
    window.alert(`${title}\n\n${message}`);
  } else {
    Alert.alert(title, message);
  }
};

type Mode = null | 'lock' | 'confirm';

/* The lock screen opens in the mode (light / dark) the app was last in. The screens tell us with an "am:theme" message. */
const LOCK_THEME_KEY = 'am_lock_theme';
let lockTheme: 'light' | 'dark' = 'dark';
const lockThemeSubs = new Set<(t: 'light' | 'dark') => void>();
AsyncStorage.getItem(LOCK_THEME_KEY).then((v) => { if (v === 'light' || v === 'dark') { lockTheme = v; lockThemeSubs.forEach((f) => f(v)); } }).catch(() => undefined);
export function setLockTheme(t: 'light' | 'dark') {
  if (t === lockTheme) return;
  lockTheme = t;
  lockThemeSubs.forEach((f) => f(t));
  AsyncStorage.setItem(LOCK_THEME_KEY, t).catch(() => undefined);
}
function useLockLight() {
  const [t, setT] = useState(lockTheme);
  useEffect(() => { lockThemeSubs.add(setT); setT(lockTheme); return () => { lockThemeSubs.delete(setT); }; }, []);
  return t === 'light';
}

export default function SecurityGate() {
  const { authenticated, restoring, user, signOut } = useAuth();
  // Every new app window (fresh open, reopened after Back or after being swiped away)
  // starts locked, even if Android kept the old process alive in memory.
  useState(() => {
    if (Platform.OS !== 'web') markAppLocked();
    return null;
  });
  const [mode, setMode] = useState<Mode>(null);
  const lockLight = useLockLight();
  // Fresh app start on a phone: keep the screen covered until we know whether to lock.
  const [coldChecking, setColdChecking] = useState(Platform.OS !== 'web');
  const coldLockRef = useRef(false);
  const [reason, setReason] = useState('');
  const [settings, setSettings] = useState<QuickAuthSettings>({ biometric: false, pin: false });
  const [pin, setPin] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const resolveRef = useRef<((ok: boolean) => void) | null>(null);
  const backgroundAtRef = useRef<number | null>(null);
  const modeRef = useRef<Mode>(null);
  modeRef.current = mode;
  // One-time explanation the first time this user sees the lock screen.
  const [lockTip, setLockTip] = useState(false);
  const settingsRef = useRef<QuickAuthSettings>({ biometric: false, pin: false });
  settingsRef.current = settings;
  const tryBiometricUnlockRef = useRef<() => Promise<void>>(async () => {});
  const authenticatedRef = useRef(authenticated);
  authenticatedRef.current = authenticated;
  // True while "Forgot mPIN? Log in with password" is logging out: nothing may lock again.
  const signingOutRef = useRef(false);
  const mayLock = () => authenticatedRef.current && !signingOutRef.current;

  const close = useCallback((ok: boolean) => {
    if (ok && modeRef.current === 'lock') markAppUnlocked();
    const resolve = resolveRef.current;
    resolveRef.current = null;
    setMode(null);
    setPin('');
    setError('');
    setBusy(false);
    resolve?.(ok);
  }, []);

  const forcePasswordLogin = useCallback(async (message?: string) => {
    signingOutRef.current = true;
    cancelBiometricPrompt();
    coldLockRef.current = false;
    close(false);
    try {
      await signOut();
    } catch {
      // logged out locally anyway
    } finally {
      router.replace('/login');
      if (message) notify('Please log in again', message);
      // Stay "signing out" until the login screen is showing.
      setTimeout(() => { signingOutRef.current = false; }, 1500);
    }
  }, [close, signOut]);

  // ---- confirmSensitive() handler ----
  useEffect(() => {
    requestHandler = async (why: string) => {
      const current = await getQuickAuthSettings();
      if (!current.biometric && !current.pin) {
        if (Platform.OS === 'web') return true;
        // Phone app without an mPIN (e.g. right after "Forgot mPIN"): set one first.
        router.push('/set-mpin');
        return false;
      }
      if (current.biometric) {
        const result = await runBiometric(why, current.pin ? 'Use mPIN' : 'Cancel');
        if (result === 'ok') return true;
        // Fingerprints removed from the phone and no mPIN set: nothing left to check with.
        if (result === 'unavailable' && !current.pin) return true;
        if (!current.pin) return false;
      }
      return new Promise<boolean>((resolve) => {
        resolveRef.current?.(false);
        resolveRef.current = resolve;
        setSettings(current);
        setReason(why);
        setPin('');
        setError('');
        setMode('confirm');
      });
    };
    return () => {
      requestHandler = null;
    };
  }, []);

  // Correct fingerprint / mPIN on the lock screen. After a fresh app start the session is
  // renewed with the phone's saved login first (like a password login, but without typing it).
  const unlockApp = useCallback(async () => {
    if (!coldLockRef.current) {
      close(true);
      return;
    }
    // Fingerprint / mPIN already proved it's the owner: open the app straight away (instant),
    // and renew the server session quietly in the background. Only if the server says the
    // saved login is no longer valid (password changed, account blocked) do we ask for the password.
    coldLockRef.current = false;
    close(true);
    refreshSession().then((result) => {
      if (result.ok || result.reason === 'none' || result.reason === 'network') return;
      forcePasswordLogin(result.message || 'For your security, please log in again.');
    }).catch(() => {});
  }, [close, forcePasswordLogin]);

  // ---- lock on request (idle timeout on the phone app) ----
  useEffect(() => {
    if (Platform.OS === 'web') return undefined;
    lockHandler = () => {
      if (!mayLock() || modeRef.current) return;
      getQuickAuthSettings().then((current) => {
        if (!current.pin || !mayLock()) return;
        setSettings(current);
        setPin('');
        setError('');
        setMode('lock');
      });
    };
    return () => {
      lockHandler = null;
    };
  }, [authenticated]);

  // ---- lock on every fresh app start ----
  useEffect(() => {
    if (Platform.OS === 'web') {
      setColdChecking(false);
      return;
    }
    if (restoring) return;
    if (!authenticated || isAppUnlocked()) {
      setColdChecking(false);
      return;
    }
    let cancelled = false;
    (async () => {
      const current = await getQuickAuthSettings();
      if (cancelled) return;
      if (!current.pin) {
        // No mPIN yet (account from before mPIN existed): make them create one now.
        markAppUnlocked();
        setColdChecking(false);
        if (await needsMpinSetup(user)) router.replace('/set-mpin');
        return;
      }
      coldLockRef.current = true;
      setSettings(current);
      setPin('');
      setError('');
      setMode('lock');
      setColdChecking(false);
      if (current.biometric) await tryBiometricUnlockRef.current();
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [restoring, authenticated]);

  // ---- lock when coming back from the background ----
  const tryBiometricUnlock = useCallback(async () => {
    if (!settingsRef.current.biometric && !(await getQuickAuthSettings()).biometric) return;
    setBusy(true);
    let result: string = 'cancel';
    try {
      result = await runBiometric('Unlock Advance Money', settingsRef.current.pin ? 'Use mPIN' : 'Cancel');
    } finally {
      setBusy(false); // the spinner always stops, whatever happens
    }
    if (result === 'ok' && modeRef.current === 'lock') await unlockApp();
  }, [unlockApp]);
  tryBiometricUnlockRef.current = tryBiometricUnlock;

  // Always know the current mPIN / fingerprint settings (the lock screen needs them instantly).
  useEffect(() => {
    if (Platform.OS === 'web' || !authenticated) return;
    getQuickAuthSettings().then(setSettings).catch(() => {});
  }, [authenticated]);

  // A lock with nothing to unlock it with (e.g. right after "Forgot mPIN") must never trap the user.
  useEffect(() => {
    if (mode !== 'lock') return;
    let cancelled = false;
    getQuickAuthSettings().then((current) => {
      if (cancelled) return;
      setSettings(current);
      if (!current.pin) {
        coldLockRef.current = false;
        close(true);
      }
    }).catch(() => {});
    return () => { cancelled = true; };
  }, [mode, close]);

  useEffect(() => {
    if (Platform.OS === 'web') return undefined;
    const subscription = AppState.addEventListener('change', async (state) => {
      if (promptingBiometric) return;
      if (state === 'background') {
        if (!mayLock()) return;
        // Only a system screen the app itself opened (file picker, camera, UPI app, link...) skips the lock.
        // (A recent touch used to count too, but swiping home with gestures is a touch, so the mPIN was
        // asked only some of the time.) The pass is used up once.
        const appOpenedSomething = Date.now() < externalUntil;
        externalUntil = 0;
        if (appOpenedSomething) {
          backgroundAtRef.current = Date.now();
          return;
        }
        // User left the app: lock right now, so the app is already covered when it comes back
        // (and in the recent-apps preview). A payment confirmation that was open is cancelled.
        backgroundAtRef.current = null;
        if (modeRef.current === 'confirm') {
          const resolve = resolveRef.current;
          resolveRef.current = null;
          resolve?.(false);
        }
        const known = settingsRef.current;
        if (modeRef.current !== 'lock' && (known.pin || known.biometric)) {
          setPin('');
          setError('');
          setMode('lock');
        }
        return;
      }
      if (state !== 'active' || !mayLock()) return;
      const current = await getQuickAuthSettings();
      setSettings(current);
      if (!mayLock()) return;
      if (!current.pin) {
        // Nothing to unlock with (no mPIN set yet): never leave the user stuck behind a lock.
        backgroundAtRef.current = null;
        if (modeRef.current === 'lock') close(true);
        return;
      }
      const leftAt = backgroundAtRef.current;
      backgroundAtRef.current = null;
      if (modeRef.current !== 'lock') {
        if (!leftAt || Date.now() - leftAt < EXTERNAL_SCREEN_GRACE_MS) return;
        setPin('');
        setError('');
        setMode('lock');
      }
      if (current.biometric) await tryBiometricUnlockRef.current();
    });
    return () => subscription.remove();
  }, [authenticated, close]);

  useEffect(() => {
    if (mode !== 'lock' || !user) return;
    let alive = true;
    shouldShowOnce(user, 'lock-screen').then((show) => { if (alive) setLockTip(show); });
    return () => { alive = false; };
  }, [mode, user]);

  // Android Back button: on the lock screen it closes the app (never unlocks it);
  // on a payment confirmation it cancels.
  useEffect(() => {
    if (Platform.OS === 'web' || (!mode && !(coldChecking && authenticated))) return undefined;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (modeRef.current === 'confirm') close(false);
      else BackHandler.exitApp();
      return true;
    });
    return () => sub.remove();
  }, [mode, coldChecking, authenticated, close]);

  // Logged out (idle timeout etc.) while the lock was showing: just hide it.
  useEffect(() => {
    if (!authenticated && mode === 'lock') close(false);
  }, [authenticated, mode, close]);

  const checkingPinRef = useRef(false);
  const submitPin = async () => {
    if (pin.length !== 4 || checkingPinRef.current) return;
    checkingPinRef.current = true;
    const result = await checkPin(pin);
    checkingPinRef.current = false;
    if (result.ok) {
      if (modeRef.current === 'lock') await unlockApp();
      else close(true);
      return;
    }
    setPin('');
    if (result.locked) {
      await lockOutQuickPin();
      await forcePasswordLogin(LOCKED_OUT_MESSAGE);
      return;
    }
    setError(`Incorrect mPIN. ${result.remaining} ${result.remaining === 1 ? 'attempt' : 'attempts'} left.`);
  };

  // Auto-check as soon as the 4th digit is typed (no extra button press).
  useEffect(() => {
    if (pin.length === 4 && mode) submitPin();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pin]);

  const pressKey = (key: string) => {
    if (checkingPinRef.current) return;
    // Typing the mPIN while a fingerprint prompt is pending: close the prompt, the keypad wins.
    if (busy) {
      cancelBiometricPrompt();
      setBusy(false);
    }
    setError('');
    if (key === 'del') setPin((p) => p.slice(0, -1));
    else setPin((p) => (p.length < 4 ? p + key : p));
  };

  // Fresh start, still checking: plain cover so nothing behind it can be seen.
  if (!mode && coldChecking && authenticated) {
    return (
      <View style={[styles.overlay, styles.lockScreen]}>
        <ActivityIndicator color={C.teal700} />
      </View>
    );
  }

  if (!mode) return null;

  const isLock = mode === 'lock';

  // Locked but nothing to unlock with is known yet (settings being read): plain cover only.
  // (If there really is no mPIN and no fingerprint, the effect above opens the app.)
  if (isLock && !settings.pin) {
    return <View style={[styles.overlay, styles.lockScreen]} />;
  }

  return (
    // Drawn inside the app's own screen (not a separate pop-up window), so Android can never
    // drop it when the app is reopened. Covers everything and takes every touch.
    <View style={[styles.overlay, isLock ? (lockLight ? styles.lockScreenLight : styles.lockScreenDark) : styles.backdrop]}>
        {isLock ? (
          <>
            {/* Claude returning-user look: obsidian sky with emerald glow */}
            <LinearGradient colors={lockLight ? ['#E4F6EE', '#F7F9F8', '#EAF6F0'] : ['#080B0A', '#0B1713', '#05110C']} style={StyleSheet.absoluteFill} />
            <View pointerEvents="none" style={styles.glowA} />
            <View pointerEvents="none" style={styles.glowB} />
          </>
        ) : null}
        <View style={isLock ? styles.lockCardDark : styles.sheet}>
          {isLock ? (
            <LinearGradient colors={['#BFE6D5', '#00B97B', '#003D2B']} start={{ x: 0.2, y: 0 }} end={{ x: 0.9, y: 1 }} style={styles.orb}>
              <LineIcon glyph="user" size={30} color="#F4FBF8" strokeWidth={1.8} />
            </LinearGradient>
          ) : (
            <View style={styles.iconCircle}>
              <Ionicons name="shield-checkmark" size={26} color={C.teal700} />
            </View>
          )}
          {isLock ? <Text style={[styles.hello, lockLight && { color: '#4E6A5C' }]}>Welcome back</Text> : null}
          <Text style={[styles.title, isLock && (lockLight ? styles.titleLight : styles.titleDark)]}>{isLock ? (String((user as any)?.name || '').split(' ')[0] || 'Welcome back') : 'Confirm it’s you'}</Text>
          <Text style={[styles.subtitle, isLock && (lockLight ? styles.subtitleLight : styles.subtitleDark)]}>
            {isLock ? 'Sign in to continue.' : reason}
          </Text>
          {isLock && settings.biometric ? (
            <Pressable style={styles.bioBtn} onPress={tryBiometricUnlock} disabled={busy} accessibilityRole="button" accessibilityLabel="Unlock with Face ID or fingerprint">
              <Ionicons name="finger-print" size={20} color="#04140E" />
              <Text style={styles.bioBtnText}>Unlock with Face ID or fingerprint</Text>
            </Pressable>
          ) : null}

          {isLock && lockTip ? (
            <View style={[styles.tip, (lockLight ? styles.tipLight : styles.tipDark)]}>
              <Ionicons name="information-circle" size={18} color={C.teal700} />
              <Text style={[styles.tipText, isLock && { color: lockLight ? '#2F4A3E' : '#CFE3DA' }]}>
                For your safety the app locks whenever you leave it. Unlock with your fingerprint or
                your 4-digit mPIN. Forgot it? Tap “Log in with OTP” below. Your mPIN stays saved.
              </Text>
              <Pressable onPress={() => { setLockTip(false); markOnceSeen(user, 'lock-screen'); }} hitSlop={10} accessibilityLabel="Got it">
                <Text style={styles.tipOk}>Got it</Text>
              </Pressable>
            </View>
          ) : null}

          {settings.pin ? (
            <>
              <View style={styles.dots}>
                {[0, 1, 2, 3].map((i) => (
                  <View key={i} style={[styles.dot, isLock && (lockLight ? styles.dotLight : styles.dotDark), pin.length > i && (isLock ? styles.dotFilledDark : styles.dotFilled)]} />
                ))}
              </View>
              {error ? <Text style={styles.error}>{error}</Text> : null}
              <View style={styles.keypad}>
                {['1', '2', '3', '4', '5', '6', '7', '8', '9', 'bio', '0', 'del'].map((key) => {
                  if (key === 'bio') {
                    return settings.biometric ? (
                      <Pressable key={key} style={[styles.key, isLock && (lockLight ? styles.keyLight : styles.keyDark)]} onPress={isLock ? tryBiometricUnlock : async () => {
                        setBusy(true);
                        let result = 'cancel';
                        try { result = await runBiometric(reason, 'Use mPIN'); } finally { setBusy(false); }
                        if (result === 'ok') close(true);
                      }} disabled={busy} accessibilityLabel="Use fingerprint or face">
                        <Ionicons name="finger-print" size={28} color={isLock ? '#00D68F' : C.teal700} />
                      </Pressable>
                    ) : <View key={key} style={styles.key} />;
                  }
                  return (
                    <Pressable
                      key={key}
                      style={({ pressed }) => [styles.key, isLock && (lockLight ? styles.keyLight : styles.keyDark), pressed && (isLock ? (lockLight ? styles.keyPressedLight : styles.keyPressedDark) : styles.keyPressed)]}
                      onPress={() => pressKey(key)}
                      accessibilityLabel={key === 'del' ? 'Delete' : key}
                    >
                      {key === 'del'
                        ? <Ionicons name="backspace-outline" size={24} color={isLock && !lockLight ? '#F5F7F6' : C.ink} />
                        : <Text style={[styles.keyText, isLock && (lockLight ? styles.keyTextLight : styles.keyTextDark)]}>{key}</Text>}
                    </Pressable>
                  );
                })}
              </View>
              {busy ? <ActivityIndicator color={C.teal700} style={{ marginTop: 6 }} /> : null}
            </>
          ) : settings.biometric && !isLock ? (
            <Pressable style={styles.primaryBtn} onPress={async () => {
              setBusy(true);
              let result = 'cancel';
              try { result = await runBiometric(reason, 'Cancel'); } finally { setBusy(false); }
              if (result === 'ok') close(true);
            }} disabled={busy}>
              {busy ? <ActivityIndicator color="#fff" /> : (
                <>
                  <Ionicons name="finger-print" size={20} color="#fff" />
                  <Text style={styles.primaryBtnText}>Use fingerprint / face</Text>
                </>
              )}
            </Pressable>
          ) : null}

          {isLock ? (
            <Pressable
              onPress={async () => {
                // Just a different way in: the saved mPIN and fingerprint are KEPT, so after the
                // password login the app does not ask to set them up again. (A forgotten mPIN is
                // reset in Security & Privacy, or automatically after 5 wrong tries.)
                signingOutRef.current = true;
                cancelBiometricPrompt();
                setBusy(false);
                if (user) markOnceSeen(user, 'lock-screen');
                await AsyncStorage.setItem(PASSWORD_ROUTE_FLAG, '1').catch(() => undefined);
                await forcePasswordLogin();
              }}
              style={styles.linkBtn}
            >
              <Text style={[styles.linkText, (lockLight ? styles.linkTextLight : styles.linkTextDark)]}>Forgot mPIN? Log in with OTP</Text>
            </Pressable>
          ) : (
            <Pressable onPress={() => close(false)} style={styles.linkBtn}>
              <Text style={styles.linkText}>Cancel</Text>
            </Pressable>
          )}
        </View>
    </View>
  );
}

const styles = StyleSheet.create({
  // ---- Claude returning-user lock (dark obsidian) ----
  lockScreenDark: { backgroundColor: '#080B0A', justifyContent: 'center', padding: 24 },
  glowA: { position: 'absolute', top: -120, right: -100, width: 360, height: 360, borderRadius: 360, backgroundColor: 'rgba(0,214,143,0.16)' },
  glowB: { position: 'absolute', bottom: -140, left: -120, width: 380, height: 380, borderRadius: 380, backgroundColor: 'rgba(4,106,77,0.22)' },
  lockCardDark: { alignItems: 'stretch', paddingHorizontal: 8 },
  orb: { width: 84, height: 84, borderRadius: 42, alignSelf: 'center', alignItems: 'center', justifyContent: 'center', marginBottom: 16, shadowColor: '#00D68F', shadowOpacity: 0.6, shadowRadius: 24, shadowOffset: { width: 0, height: 0 }, elevation: 10 },
  hello: { fontFamily: FONT.medium, fontSize: 12, color: '#A0B8AB', textAlign: 'center', letterSpacing: 0.4 },
  titleDark: { fontFamily: FONT.headBold, fontSize: 26, color: '#F5F7F6', marginTop: 4 },
  subtitleDark: { color: '#A0B8AB' },
  bioBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, backgroundColor: '#00D68F', borderRadius: 99, height: 50, marginBottom: 18 },
  bioBtnText: { fontFamily: FONT.semibold, fontSize: 14, color: '#04140E' },
  dotDark: { borderColor: 'rgba(160,184,171,0.6)' },
  dotFilledDark: { backgroundColor: '#00D68F', borderColor: '#00D68F' },
  keyDark: { backgroundColor: 'rgba(255,255,255,0.06)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.07)' },
  keyPressedDark: { backgroundColor: 'rgba(0,214,143,0.18)' },
  keyTextDark: { color: '#F5F7F6' },
  linkTextDark: { color: '#00D68F' },
  tipDark: { backgroundColor: 'rgba(0,214,143,0.10)' },
  // ---- the same lock in light mode ----
  lockScreenLight: { backgroundColor: '#F7F9F8', justifyContent: 'center', padding: 24 },
  titleLight: { fontFamily: FONT.headBold, fontSize: 26, color: '#0B1F17', marginTop: 4 },
  subtitleLight: { color: '#4E6A5C' },
  dotLight: { borderColor: 'rgba(11,31,23,0.35)' },
  keyLight: { backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: 'rgba(11,31,23,0.08)' },
  keyPressedLight: { backgroundColor: 'rgba(0,214,143,0.16)' },
  keyTextLight: { color: '#0B1F17' },
  linkTextLight: { color: '#047857' },
  tipLight: { backgroundColor: 'rgba(0,185,123,0.10)' },
  overlay: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, zIndex: 10000, elevation: 10000 },
  lockScreen: { backgroundColor: C.bg, justifyContent: 'center', padding: 24 },
  backdrop: { backgroundColor: 'rgba(16,28,23,0.52)', justifyContent: 'flex-end' },
  lockCard: { backgroundColor: C.card, borderRadius: 24, padding: 24, alignItems: 'stretch', borderWidth: 1, borderColor: C.line },
  sheet: { backgroundColor: C.card, borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 24, paddingBottom: 34 },
  iconCircle: { width: 56, height: 56, borderRadius: 28, backgroundColor: C.mintLight, alignItems: 'center', justifyContent: 'center', alignSelf: 'center', marginBottom: 12 },
  title: { fontFamily: FONT.headBold, fontSize: 19, fontWeight: 'normal', color: C.teal900, textAlign: 'center' },
  subtitle: { fontFamily: FONT.regular, fontSize: 13.5, color: C.inkDim, textAlign: 'center', marginTop: 6, marginBottom: 18 },
  label: { fontFamily: FONT.bold, fontSize: 12.5, fontWeight: 'normal', color: C.inkDim, marginTop: 12, marginBottom: 6 },
  dots: { flexDirection: 'row', justifyContent: 'center', gap: 16, marginTop: 4, marginBottom: 6 },
  dot: { width: 14, height: 14, borderRadius: 7, borderWidth: 2, borderColor: C.teal700 },
  dotFilled: { backgroundColor: C.teal700 },
  keypad: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', marginTop: 14 },
  key: { width: '31%', height: 58, borderRadius: 16, alignItems: 'center', justifyContent: 'center', marginBottom: 10, backgroundColor: C.bg },
  keyPressed: { backgroundColor: C.mintLight },
  keyText: { fontFamily: FONT.headBold, fontSize: 24, fontWeight: 'normal', color: C.ink },
  error: { fontFamily: FONT.regular, color: C.danger, fontSize: 12.5, marginTop: 8, textAlign: 'center' },
  primaryBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, backgroundColor: C.teal700, paddingVertical: 14, borderRadius: 14, marginTop: 12, minHeight: 50 },
  primaryBtnText: { fontFamily: FONT.bold, color: '#fff', fontSize: 15, fontWeight: 'normal' },
  btnDisabled: { opacity: 0.5 },
  linkBtn: { alignItems: 'center', paddingVertical: 12, marginTop: 6 },
  tip: {
    flexDirection: 'row', alignItems: 'flex-start', gap: 8, backgroundColor: '#E8F5EF', borderRadius: 14,
    padding: 12, marginTop: 14, marginBottom: 4,
  },
  tipText: { fontFamily: FONT.regular, flex: 1, color: C.teal900, fontSize: 12.5, lineHeight: 18 },
  tipOk: { fontFamily: FONT.extrabold, color: C.teal700, fontWeight: 'normal', fontSize: 13 },
  linkText: { fontFamily: FONT.bold, color: C.teal700, fontSize: 14, fontWeight: 'normal' },
});