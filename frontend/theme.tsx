import AsyncStorage from '@react-native-async-storage/async-storage';
import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';

export type ThemeKey = 'default' | 'blue' | 'green' | 'purple' | 'orange';

export const appThemes = {
  default: { name: 'Default Black', primary: '#1a1a1a', primarySoft: '#f1f5f9', accent: '#0f172a' },
  blue: { name: 'Blue', primary: '#2563eb', primarySoft: '#dbeafe', accent: '#1e40af' },
  green: { name: 'Green', primary: '#16a34a', primarySoft: '#dcfce7', accent: '#166534' },
  purple: { name: 'Purple', primary: '#7c3aed', primarySoft: '#ede9fe', accent: '#5b21b6' },
  orange: { name: 'Orange', primary: '#ea580c', primarySoft: '#ffedd5', accent: '#9a3412' },
} satisfies Record<ThemeKey, { name: string; primary: string; primarySoft: string; accent: string }>;

const neutralColors = {
  background: '#fafafa',
  surface: '#fff',
  border: '#e5e7eb',
  text: '#0f172a',
  muted: '#64748b',
  faint: '#94a3b8',
  success: '#16a34a',
  warning: '#d97706',
  danger: '#dc2626',
};

type ThemeContextValue = {
  themeKey: ThemeKey;
  setThemeKey: (key: ThemeKey) => Promise<void>;
  colors: typeof neutralColors & (typeof appThemes)[ThemeKey];
};

const ThemeContext = createContext<ThemeContextValue | null>(null);
const STORAGE_KEY = 'app_theme_key';

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [themeKey, setThemeKeyState] = useState<ThemeKey>('default');

  useEffect(() => {
    AsyncStorage.getItem(STORAGE_KEY).then((value) => {
      if (value && value in appThemes) setThemeKeyState(value as ThemeKey);
    });
  }, []);

  const setThemeKey = async (key: ThemeKey) => {
    setThemeKeyState(key);
    await AsyncStorage.setItem(STORAGE_KEY, key);
  };

  const value = useMemo(() => ({
    themeKey,
    setThemeKey,
    colors: { ...neutralColors, ...appThemes[themeKey] },
  }), [themeKey]);

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useAppTheme() {
  const value = useContext(ThemeContext);
  if (!value) throw new Error('useAppTheme must be used inside ThemeProvider');
  return value;
}
