import AsyncStorage from '@react-native-async-storage/async-storage';
import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';

import {
  applyAuthToken,
  clearAuthSession,
  getStoredAuthUser,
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
  signIn: (user: AuthUser, token: string) => Promise<void>;
  setTokenOnly: (token: string) => Promise<void>;
  updateUser: (user: AuthUser) => Promise<void>;
  signOut: () => Promise<void>;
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

  const signIn = useCallback(async (nextUser: AuthUser, nextToken: string) => {
    await saveAuthSession(nextUser, nextToken);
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

  const signOut = useCallback(async () => {
    await clearAuthSession();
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