import AsyncStorage from '@react-native-async-storage/async-storage';
import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';

export type ThemeKey = 'default' | 'blue' | 'green' | 'purple' | 'orange';

export const appThemes = {
  default: {
    name: 'Blue Gradient',
    primary: '#2563eb',
    primarySoft: '#dbeafe',
    accent: '#172554',
    gradient: ['#60a5fa', '#2563eb', '#172554'],
  },
  blue: {
    name: 'Royal Blue',
    primary: '#1d4ed8',
    primarySoft: '#dbeafe',
    accent: '#1e3a8a',
    gradient: ['#3b82f6', '#1d4ed8', '#1e3a8a'],
  },
  green: {
    name: 'Aqua Blue',
    primary: '#0891b2',
    primarySoft: '#cffafe',
    accent: '#164e63',
    gradient: ['#22d3ee', '#0891b2', '#164e63'],
  },
  purple: {
    name: 'Indigo Blue',
    primary: '#4f46e5',
    primarySoft: '#e0e7ff',
    accent: '#312e81',
    gradient: ['#818cf8', '#4f46e5', '#312e81'],
  },
  orange: {
    name: 'Sky Blue',
    primary: '#0284c7',
    primarySoft: '#e0f2fe',
    accent: '#075985',
    gradient: ['#38bdf8', '#0284c7', '#075985'],
  },
} satisfies Record<ThemeKey, { name: string; primary: string; primarySoft: string; accent: string; gradient: [string, string, string] }>;

const neutralColors = {
  background: '#f5f8ff',
  surface: '#ffffff',
  surfaceSoft: '#eff6ff',
  border: '#dbeafe',
  text: '#0f172a',
  textSecondary: '#475569',
  muted: '#64748b',
  faint: '#94a3b8',
  success: '#16a34a',
  warning: '#2563eb',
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
