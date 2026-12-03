import AsyncStorage from '@react-native-async-storage/async-storage';
import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';

export type ThemeKey = 'default' | 'blue' | 'green' | 'purple' | 'orange';

// All options stay inside the Advance Money look (deep teal + mint), so every page matches.
export const appThemes = {
  default: {
    name: 'Advance Money Mint',
    primary: '#046A4D',
    primarySoft: '#E4F4EE',
    accent: '#003D2B',
    gradient: ['#00B97B', '#046A4D', '#003D2B'],
  },
  blue: {
    name: 'Deep Teal',
    primary: '#003D2B',
    primarySoft: '#E8F5EF',
    accent: '#003D2B',
    gradient: ['#0A7F55', '#046A4D', '#003D2B'],
  },
  green: {
    name: 'Fresh Mint',
    primary: '#1E9E6E',
    primarySoft: '#E4F4EE',
    accent: '#046A4D',
    gradient: ['#4FD1A0', '#00B97B', '#046A4D'],
  },
  purple: {
    name: 'Ocean Teal',
    primary: '#0A7F55',
    primarySoft: '#E8F5EF',
    accent: '#003D2B',
    gradient: ['#3FB8AC', '#0A7F55', '#003D2B'],
  },
  orange: {
    name: 'Gold Accent',
    primary: '#046A4D',
    primarySoft: '#FAF1DF',
    accent: '#B38B45',
    gradient: ['#B38B45', '#046A4D', '#003D2B'],
  },
} satisfies Record<ThemeKey, { name: string; primary: string; primarySoft: string; accent: string; gradient: [string, string, string] }>;

const neutralColors = {
  background: '#F7F9F8',
  surface: '#FFFFFF',
  surfaceSoft: '#E8F5EF',
  border: '#E5ECE8',
  text: '#101C17',
  textSecondary: '#566A5F',
  muted: '#566A5F',
  faint: '#8FA39A',
  success: '#00B97B',
  warning: '#B38B45',
  danger: '#C62B3A',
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