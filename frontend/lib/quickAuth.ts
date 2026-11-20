import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';
import * as LocalAuthentication from 'expo-local-authentication';
import { hashPin, isLegacyPinHash, verifyPin } from './pin';

/**
 * Shared mPIN + biometric helpers used by the login screen, the app lock and the
 * "confirm before sending money" prompt.
 *
 * - Biometrics never leave the phone: Android/iOS only tell us "matched" or "not matched".
 * - The mPIN is stored as a salted hash (lib/pin.ts), never as the digits.
 * - After MAX_PIN_ATTEMPTS wrong tries the mPIN is wiped and the user must log in
 *   with their password and set a new mPIN (stops someone guessing all 10,000 PINs).
 */

/**
 * Unlocked for this app launch? Starts false every time the app process starts, so a
 * killed-and-reopened app is always locked (fingerprint / mPIN) before anything shows.
 * Set by a password login (session.signIn) or a successful fingerprint / mPIN unlock.
 */
let unlockedThisLaunch = false;
export const markAppUnlocked = () => { unlockedThisLaunch = true; };
export const markAppLocked = () => { unlockedThisLaunch = false; };
export const isAppUnlocked = () => unlockedThisLaunch;

export const PREF_KEY = 'security_privacy_preferences';
export const PIN_KEY = 'transaction_pin_hash';
const ATTEMPTS_KEY = 'quick_pin_failed_attempts';
const PIN_OWNER_KEY = 'quick_pin_owner';
export const MAX_PIN_ATTEMPTS = 5;

export type QuickAuthSettings = { biometric: boolean; pin: boolean };

export async function getQuickAuthSettings(): Promise<QuickAuthSettings> {
  try {
    const [storedPrefs, storedPin] = await Promise.all([
      AsyncStorage.getItem(PREF_KEY),
      AsyncStorage.getItem(PIN_KEY),
    ]);
    const prefs = storedPrefs ? JSON.parse(storedPrefs) : {};
    const pin = prefs.transactionPin === true && Boolean(storedPin);
    return {
      // Fingerprint is only an extra way in on top of the mPIN; without an mPIN it is not used,
      // so there is never a lock screen without the mPIN keypad.
      biometric: pin && prefs.biometric === true && Platform.OS !== 'web',
      pin,
    };
  } catch {
    return { biometric: false, pin: false };
  }
}

export async function biometricReady(): Promise<boolean> {
  if (Platform.OS === 'web') return false;
  try {
    const [hasHardware, enrolled] = await Promise.all([
      LocalAuthentication.hasHardwareAsync(),
      LocalAuthentication.isEnrolledAsync(),
    ]);
    return hasHardware && enrolled;
  } catch {
    return false;
  }
}

export type BiometricResult = 'ok' | 'cancel' | 'unavailable';

// Only one fingerprint / face prompt at a time. A second request while one is open gets the
// same answer instead of starting another prompt (two prompts at once could hang forever).
let biometricInFlight: Promise<BiometricResult> | null = null;
// Android only; safe no-op where the phone does not support cancelling.
const cancelNativePrompt = () => {
  try {
    const cancel = (LocalAuthentication as any).cancelAuthenticate;
    if (typeof cancel === 'function') Promise.resolve(cancel()).catch(() => undefined);
  } catch {
    // ignore
  }
};
const BIOMETRIC_TIMEOUT_MS = 45 * 1000;

export function promptBiometric(message: string, cancelLabel = 'Use mPIN'): Promise<BiometricResult> {
  if (biometricInFlight) return biometricInFlight;
  biometricInFlight = (async (): Promise<BiometricResult> => {
    if (!(await biometricReady())) return 'unavailable';
    let timer: ReturnType<typeof setTimeout> | null = null;
    try {
      const timeout = new Promise<BiometricResult>((resolve) => {
        // Safety net: if the phone never answers (prompt closed by the system), give up so the
        // screen never stays stuck on a spinner. The user can tap the fingerprint button again.
        timer = setTimeout(() => {
          cancelNativePrompt();
          resolve('cancel');
        }, BIOMETRIC_TIMEOUT_MS);
      });
      const asked = LocalAuthentication.authenticateAsync({
        promptMessage: message,
        cancelLabel,
        disableDeviceFallback: false,
      }).then((result) => (result.success ? 'ok' : 'cancel') as BiometricResult);
      return await Promise.race([asked, timeout]);
    } catch {
      return 'cancel';
    } finally {
      if (timer) clearTimeout(timer);
    }
  })();
  const current = biometricInFlight;
  current.finally(() => {
    if (biometricInFlight === current) biometricInFlight = null;
  });
  return current;
}

/** Close an open fingerprint prompt (e.g. the user started typing the mPIN instead). */
export function cancelBiometricPrompt(): void {
  if (biometricInFlight) cancelNativePrompt();
}

export type PinCheck = { ok: true } | { ok: false; remaining: number; locked: boolean };

export async function checkPin(pin: string): Promise<PinCheck> {
  const stored = await AsyncStorage.getItem(PIN_KEY);
  if (/^\d{4}$/.test(pin) && verifyPin(pin, stored)) {
    await AsyncStorage.removeItem(ATTEMPTS_KEY);
    if (isLegacyPinHash(stored)) {
      // Upgrade PINs saved in the old reversible format.
      await AsyncStorage.setItem(PIN_KEY, hashPin(pin));
    }
    return { ok: true };
  }
  const previous = parseInt((await AsyncStorage.getItem(ATTEMPTS_KEY)) || '0', 10) || 0;
  const failed = previous + 1;
  await AsyncStorage.setItem(ATTEMPTS_KEY, String(failed));
  const remaining = Math.max(0, MAX_PIN_ATTEMPTS - failed);
  return { ok: false, remaining, locked: remaining === 0 };
}

export async function resetPinAttempts(): Promise<void> {
  try {
    await AsyncStorage.removeItem(ATTEMPTS_KEY);
  } catch {
    // ignore
  }
}

/** Too many wrong PINs: wipe the PIN so only the password can get back in. */
export async function lockOutQuickPin(): Promise<void> {
  try {
    const storedPrefs = await AsyncStorage.getItem(PREF_KEY);
    const prefs = storedPrefs ? JSON.parse(storedPrefs) : {};
    const owner = await AsyncStorage.getItem(PIN_OWNER_KEY);
    await AsyncStorage.multiRemove([PIN_KEY, ATTEMPTS_KEY, ...(owner ? [VAULT_PREFIX + owner] : [])]);
    // Fingerprint is switched off too: after a forgotten mPIN the user logs in with the password,
    // sets a new mPIN, and can then switch fingerprint on again.
    await AsyncStorage.setItem(PREF_KEY, JSON.stringify({ ...prefs, transactionPin: false, biometric: false }));
  } catch {
    // ignore
  }
}

export const LOCKED_OUT_MESSAGE =
  `You entered a wrong mPIN ${MAX_PIN_ATTEMPTS} times. For your safety, please log in with your password and set a new mPIN in Security & Privacy.`;

/**
 * Each account keeps its OWN mPIN / fingerprint setting on this phone.
 * When a different account logs in, the current account's mPIN is put aside (still only as a
 * salted hash, never the digits) and the new account's own saved mPIN, if it has one, is
 * brought back. So logging out and in again, or switching between two accounts on one phone,
 * never asks to set the mPIN again.
 */
const VAULT_PREFIX = 'quick_auth_vault:';

/** One stable id per account (some logins return no "id", so fall back to employee id / email). */
export const accountKey = (user: any): string =>
  String(user?.id || user?.employee_id || user?.email || '');

export async function ensurePinOwner(userId: string): Promise<void> {
  if (!userId) return;
  try {
    const owner = await AsyncStorage.getItem(PIN_OWNER_KEY);
    if (owner && owner !== userId) {
      const [storedPrefs, storedPin] = await Promise.all([
        AsyncStorage.getItem(PREF_KEY),
        AsyncStorage.getItem(PIN_KEY),
      ]);
      const prefs = storedPrefs ? JSON.parse(storedPrefs) : {};
      // 1. Put the previous account's mPIN aside for when it logs in again.
      if (storedPin && prefs.transactionPin === true) {
        await AsyncStorage.setItem(
          VAULT_PREFIX + owner,
          JSON.stringify({ pin: storedPin, biometric: prefs.biometric === true }),
        );
      }
      // 2. Bring back this account's own mPIN, if it set one on this phone before.
      const savedRaw = await AsyncStorage.getItem(VAULT_PREFIX + userId);
      const saved = savedRaw ? JSON.parse(savedRaw) : null;
      await AsyncStorage.removeItem(ATTEMPTS_KEY);
      if (saved?.pin) {
        await AsyncStorage.setItem(PIN_KEY, saved.pin);
        await AsyncStorage.setItem(
          PREF_KEY,
          JSON.stringify({ ...prefs, transactionPin: true, biometric: saved.biometric === true }),
        );
      } else {
        await AsyncStorage.removeItem(PIN_KEY);
        await AsyncStorage.setItem(PREF_KEY, JSON.stringify({ ...prefs, transactionPin: false, biometric: false }));
      }
    }
    await AsyncStorage.setItem(PIN_OWNER_KEY, userId);
    // Same account, but this phone's active mPIN went missing: bring back the saved one.
    const [prefsNow, pinNow] = await Promise.all([AsyncStorage.getItem(PREF_KEY), AsyncStorage.getItem(PIN_KEY)]);
    const parsedNow = prefsNow ? JSON.parse(prefsNow) : {};
    if (!(pinNow && parsedNow.transactionPin === true)) {
      const savedRaw = await AsyncStorage.getItem(VAULT_PREFIX + userId);
      const saved = savedRaw ? JSON.parse(savedRaw) : null;
      if (saved?.pin) {
        await AsyncStorage.setItem(PIN_KEY, saved.pin);
        await AsyncStorage.setItem(PREF_KEY, JSON.stringify({ ...parsedNow, transactionPin: true, biometric: saved.biometric === true }));
      }
    } else {
      await saveAccountVault();
    }
  } catch {
    // ignore
  }
}

/** True when this phone must still create an mPIN (employees on the Android / iOS app). */
export async function needsMpinSetup(user: any): Promise<boolean> {
  if (Platform.OS === 'web' || !user) return false;
  if (user.role && user.role !== 'employee' && user.role !== 'customer') return false;
  const settings = await getQuickAuthSettings();
  return !settings.pin;
}

/** A PIN like 1111 or 1234 is too easy to guess. */
export function isWeakPin(pin: string): boolean {
  if (/^(\d)\1{3}$/.test(pin)) return true;
  const ascending = '0123456789';
  const descending = '9876543210';
  return ascending.includes(pin) || descending.includes(pin);
}

export async function saveNewPin(pin: string, userId?: string): Promise<void> {
  const storedPrefs = await AsyncStorage.getItem(PREF_KEY);
  const prefs = storedPrefs ? JSON.parse(storedPrefs) : {};
  await AsyncStorage.setItem(PIN_KEY, hashPin(pin));
  await AsyncStorage.setItem(PREF_KEY, JSON.stringify({ ...prefs, transactionPin: true }));
  await AsyncStorage.removeItem(ATTEMPTS_KEY);
  if (userId) await AsyncStorage.setItem(PIN_OWNER_KEY, userId);
  await saveAccountVault();
}

export async function setBiometricEnabled(enabled: boolean): Promise<void> {
  const storedPrefs = await AsyncStorage.getItem(PREF_KEY);
  const prefs = storedPrefs ? JSON.parse(storedPrefs) : {};
  await AsyncStorage.setItem(PREF_KEY, JSON.stringify({ ...prefs, biometric: enabled }));
  await saveAccountVault();
}

/**
 * Keeps the current account's mPIN (salted hash only) and fingerprint choice in its own
 * saved slot on this phone, so logging out and back in never asks to set them again.
 */
export async function saveAccountVault(): Promise<void> {
  try {
    const [owner, storedPrefs, storedPin] = await Promise.all([
      AsyncStorage.getItem(PIN_OWNER_KEY),
      AsyncStorage.getItem(PREF_KEY),
      AsyncStorage.getItem(PIN_KEY),
    ]);
    if (!owner) return;
    const prefs = storedPrefs ? JSON.parse(storedPrefs) : {};
    if (storedPin && prefs.transactionPin === true) {
      await AsyncStorage.setItem(VAULT_PREFIX + owner, JSON.stringify({ pin: storedPin, biometric: prefs.biometric === true }));
    }
  } catch {
    // ignore
  }
}

/* ---------- the account remembered for "Welcome back" quick login ---------- */
const REMEMBER_KEY = 'quick_login_account';
export type RememberedAccount = { key: string; name: string; email: string };

export async function setRememberedAccount(user: any): Promise<void> {
  const key = accountKey(user);
  if (!key) return;
  try {
    await AsyncStorage.setItem(REMEMBER_KEY, JSON.stringify({ key, name: user?.name || '', email: user?.email || '' }));
  } catch {
    // ignore
  }
}

export async function getRememberedAccount(): Promise<RememberedAccount | null> {
  try {
    const raw = await AsyncStorage.getItem(REMEMBER_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export async function forgetRememberedAccount(): Promise<void> {
  try {
    await AsyncStorage.removeItem(REMEMBER_KEY);
  } catch {
    // ignore
  }
}