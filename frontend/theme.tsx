import AsyncStorage from '@react-native-async-storage/async-storage';
import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';

export type ThemeKey = 'default' | 'blue' | 'green' | 'purple' | 'orange';

// All options stay inside the Advance Pay look (deep teal + mint), so every page matches.
export const appThemes = {
  default: {
    name: 'Advance Pay Mint',
    primary: '#12554F',
    primarySoft: '#DCF3E7',
    accent: '#0B3B3A',
    gradient: ['#22B57E', '#12554F', '#0B3B3A'],
  },
  blue: {
    name: 'Deep Teal',
    primary: '#0B3B3A',
    primarySoft: '#E4F0EE',
    accent: '#0B3B3A',
    gradient: ['#1E7A72', '#12554F', '#0B3B3A'],
  },
  green: {
    name: 'Fresh Mint',
    primary: '#1E9E6E',
    primarySoft: '#DCF3E7',
    accent: '#12554F',
    gradient: ['#4FD1A0', '#22B57E', '#12554F'],
  },
  purple: {
    name: 'Ocean Teal',
    primary: '#1E7A72',
    primarySoft: '#E4F0EE',
    accent: '#0B3B3A',
    gradient: ['#3FB8AC', '#1E7A72', '#0B3B3A'],
  },
  orange: {
    name: 'Gold Accent',
    primary: '#12554F',
    primarySoft: '#FBEBCC',
    accent: '#C08A2A',
    gradient: ['#E7A93C', '#12554F', '#0B3B3A'],
  },
} satisfies Record<ThemeKey, { name: string; primary: string; primarySoft: string; accent: string; gradient: [string, string, string] }>;

const neutralColors = {
  background: '#F3F7F5',
  surface: '#FFFFFF',
  surfaceSoft: '#E4F0EE',
  border: '#E7EEEB',
  text: '#0E2321',
  textSecondary: '#5E7370',
  muted: '#5E7370',
  faint: '#94A6A2',
  success: '#22B57E',
  warning: '#E7A93C',
  danger: '#D2463D',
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