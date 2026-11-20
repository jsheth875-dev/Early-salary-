import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';
import { forgetRememberedAccount, getQuickAuthSettings, markAppLocked, markAppUnlocked, setRememberedAccount } from './quickAuth';
import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';

import {
  applyAuthToken,
  clearAuthSession,
  getStoredAuthUser,
  onSessionRefreshed,
  saveAuthSession,
  storeAuthToken,
} from './auth';
import { perfLog, perfNow } from './performance';
import { preloadEmployeeData } from './warmup';

type AuthUser = any;

type AuthContextValue = {
  user: AuthUser | null;
  token: string | null;
  authenticated: boolean;
  restoring: boolean;
  signIn: (user: AuthUser, token: string, refreshToken?: string | null) => Promise<void>;
  setTokenOnly: (token: string) => Promise<void>;
  updateUser: (user: AuthUser) => Promise<void>;
  signOut: (options?: { forget?: boolean }) => Promise<void>;
};

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [restoring, setRestoring] = useState(true);

  useEffect(() => {
    let mounted = true;
    const restore = async () => {
      const start = perfNow();
      perfLog('AUTH_RESTORE_START', 0);
      try {
        const restored = await getStoredAuthUser();
        if (!mounted) return;
        setUser(restored.user);
        setToken(restored.token);
      } finally {
        if (mounted) {
          setRestoring(false);
          perfLog('AUTH_RESTORE_COMPLETE', perfNow() - start);
        }
      }
    };
    restore();
    return () => {
      mounted = false;
    };
  }, []);

  useEffect(() => {
    applyAuthToken(token);
  }, [token]);

  // As soon as we know who is logged in (fresh login or reopened app), start loading
  // the tab data in the background, so Wallet / History / Menu open instantly.
  useEffect(() => {
    if (restoring || !token || !user?.employee_id) return;
    if ((user as any).role && (user as any).role !== 'employee') return;
    preloadEmployeeData(user.employee_id);
  }, [restoring, token, user?.employee_id]);

  // Keep app state in step when lib/auth.ts renews the session in the background.
  useEffect(() => onSessionRefreshed((nextUser, nextToken) => {
    setUser(nextUser);
    setToken(nextToken);
  }), []);

  const signIn = useCallback(async (nextUser: AuthUser, nextToken: string, refreshToken?: string | null) => {
    await saveAuthSession(nextUser, nextToken, refreshToken);
    markAppUnlocked();
    const role = (nextUser as any)?.role;
    if (Platform.OS !== 'web' && (!role || role === 'employee' || role === 'customer')) {
      setRememberedAccount(nextUser); // offered as "Welcome back" on the login screen after logout
    }
    setUser(nextUser);
    setToken(nextToken);
  }, []);

  const setTokenOnly = useCallback(async (nextToken: string) => {
    await storeAuthToken(nextToken);
    setToken(nextToken);
  }, []);

  const updateUser = useCallback(async (nextUser: AuthUser) => {
    await AsyncStorage.setItem('user', JSON.stringify(nextUser));
    setUser(nextUser);
  }, []);

  // Default: keep the phone's saved login only if this account has an mPIN on this phone
  // (then the login screen offers "Welcome back" with mPIN / fingerprint).
  // forget: true -> full logout (Forgot mPIN, too many wrong mPINs, switching account).
  const signOut = useCallback(async (options: { forget?: boolean } = {}) => {
    let keepDeviceLogin = false;
    if (!options.forget && Platform.OS !== 'web') {
      try {
        keepDeviceLogin = (await getQuickAuthSettings()).pin;
      } catch {
        keepDeviceLogin = false;
      }
    }
    if (!keepDeviceLogin) await forgetRememberedAccount();
    await clearAuthSession({ keepDeviceLogin });
    markAppLocked();
    setUser(null);
    setToken(null);
  }, []);

  const value = useMemo(() => ({
    user,
    token,
    authenticated: Boolean(user && token),
    restoring,
    signIn,
    setTokenOnly,
    updateUser,
    signOut,
  }), [restoring, signIn, signOut, setTokenOnly, token, updateUser, user]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used inside AuthProvider');
  return context;
}