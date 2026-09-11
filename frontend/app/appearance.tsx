import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { appThemes, ThemeKey, useAppTheme } from '../theme';
import MobileSafeScreen from '../components/MobileSafeScreen';

export default function Appearance() {
  const { themeKey, setThemeKey, colors } = useAppTheme();
  const entries = Object.entries(appThemes) as [ThemeKey, (typeof appThemes)[ThemeKey]][];

  return (
    <MobileSafeScreen style={[s.container, { backgroundColor: colors.background }]}>
      <View style={[s.header, { backgroundColor: colors.surface, borderBottomColor: colors.border }]}>
        <TouchableOpacity onPress={() => router.back()} style={s.backButton}>
          <Ionicons name="arrow-back" size={24} color={colors.text} />
        </TouchableOpacity>
        <Text style={[s.headerTitle, { color: colors.text }]}>Appearance</Text>
        <View style={{ width: 40 }} />
      </View>

      <View style={s.content}>
        {entries.map(([key, theme]) => {
          const active = key === themeKey;
          return (
            <TouchableOpacity
              key={key}
              style={[s.option, { backgroundColor: colors.surface, borderColor: active ? theme.primary : colors.border }]}
              onPress={() => setThemeKey(key)}
            >
              <View style={[s.swatch, { backgroundColor: theme.primary }]} />
              <View style={{ flex: 1 }}>
                <Text style={[s.optionTitle, { color: colors.text }]}>{theme.name}</Text>
                <Text style={[s.optionSub, { color: colors.muted }]}>App buttons, cards, and navigation</Text>
              </View>
              {active && <Ionicons name="checkmark-circle" size={24} color={theme.primary} />}
            </TouchableOpacity>
          );
        })}
      </View>
    </MobileSafeScreen>
  );
}

const s = StyleSheet.create({
  container: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 20, paddingVertical: 16, borderBottomWidth: 1 },
  backButton: { padding: 4 },
  headerTitle: { fontSize: 18, fontWeight: '400' },
  content: { padding: 20, gap: 12 },
  option: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderRadius: 12, padding: 16, gap: 12 },
  swatch: { width: 42, height: 42, borderRadius: 12 },
  optionTitle: { fontSize: 15, fontWeight: '400' },
  optionSub: { fontSize: 12, marginTop: 3 },
});

