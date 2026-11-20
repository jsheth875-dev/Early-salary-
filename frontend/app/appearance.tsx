import React, { useEffect, useRef } from 'react';
import { Animated, Easing, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import { appThemes, ThemeKey, useAppTheme } from '../theme';
import MobileSafeScreen from '../components/MobileSafeScreen';

const C = {
  bg: '#F3F7F5',
  card: '#FFFFFF',
  teal900: '#0B3B3A',
  teal700: '#12554F',
  mint: '#22B57E',
  mintLight: '#DCF3E7',
  mintSoft: '#EBF7F0',
  inkDim: '#5E7370',
  inkFaint: '#94A6A2',
  line: '#E7EEEB',
};

export default function Appearance() {
  const { themeKey, setThemeKey, colors } = useAppTheme();
  const entries = Object.entries(appThemes) as [ThemeKey, (typeof appThemes)[ThemeKey]][];

  const wobble = useRef(new Animated.Value(0)).current;
  const enterY = useRef(new Animated.Value(20)).current;
  const enterOpacity = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const running: Animated.CompositeAnimation[] = [];
    running[running.length] = Animated.loop(
      Animated.sequence([
        Animated.timing(wobble, { toValue: 1, duration: 2200, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
        Animated.timing(wobble, { toValue: -1, duration: 2200, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
      ]),
    );
    Animated.parallel([
      Animated.timing(enterY, { toValue: 0, duration: 500, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
      Animated.timing(enterOpacity, { toValue: 1, duration: 500, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
    ]).start();
    running.forEach((animation) => animation.start());
    return () => running.forEach((animation) => animation.stop());
  }, [wobble, enterY, enterOpacity]);

  const wobbleDeg = wobble.interpolate({ inputRange: [-1, 1], outputRange: ['-10deg', '10deg'] });

  return (
    <MobileSafeScreen style={[s.container, { backgroundColor: colors?.background || C.bg }]}>
      <View style={[s.header, { backgroundColor: colors?.surface || C.card, borderBottomColor: colors?.border || C.line }]}>
        <TouchableOpacity onPress={() => router.back()} style={s.backButton} activeOpacity={0.7}>
          <Ionicons name="arrow-back" size={22} color={colors?.text || C.teal900} />
        </TouchableOpacity>
        <Text style={[s.headerTitle, { color: colors?.text || C.teal900 }]}>Appearance</Text>
        <View style={{ width: 40 }} />
      </View>

      <Animated.View style={[s.content, { opacity: enterOpacity, transform: [{ translateY: enterY }] }]}>
        <LinearGradient
          colors={[C.teal900, C.teal700]}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={s.hero}
        >
          <Animated.View style={{ transform: [{ rotate: wobbleDeg }] }}>
            <Ionicons name="color-palette" size={32} color="#fff" />
          </Animated.View>
          <View style={{ flex: 1 }}>
            <Text style={s.heroTitle}>Pick your vibe</Text>
            <Text style={s.heroSub}>App buttons, cards, and navigation follow this theme</Text>
          </View>
        </LinearGradient>

        {entries.map(([key, theme]) => {
          const active = key === themeKey;
          return (
            <TouchableOpacity
              key={key}
              style={[
                s.option,
                { backgroundColor: colors?.surface || C.card, borderColor: active ? theme.primary : (colors?.border || C.line) },
                active && { borderWidth: 2 },
              ]}
              onPress={() => setThemeKey(key)}
              activeOpacity={0.85}
            >
              <View style={[s.swatchWrap, { backgroundColor: theme.primary }]}>
                {active ? <Ionicons name="checkmark" size={22} color="#fff" /> : null}
              </View>
              <View style={{ flex: 1 }}>
                <Text style={[s.optionTitle, { color: colors?.text || C.teal900 }]}>{theme.name}</Text>
                <Text style={[s.optionSub, { color: colors?.muted || C.inkDim }]}>Buttons, cards, and navigation</Text>
              </View>
              {active ? <Ionicons name="checkmark-circle" size={22} color={theme.primary} /> : null}
            </TouchableOpacity>
          );
        })}
      </Animated.View>
    </MobileSafeScreen>
  );
}

const s = StyleSheet.create({
  container: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 20, paddingVertical: 16, borderBottomWidth: 1 },
  backButton: { width: 40, height: 40, borderRadius: 20, backgroundColor: C.mintSoft, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { fontSize: 17, fontWeight: '700' },
  content: { padding: 20, gap: 12 },
  hero: { flexDirection: 'row', alignItems: 'center', gap: 14, borderRadius: 16, padding: 18, marginBottom: 8, shadowColor: C.teal900, shadowOffset: { width: 0, height: 10 }, shadowOpacity: 0.2, shadowRadius: 16, elevation: 6 },
  heroTitle: { fontSize: 16, fontWeight: '700', color: '#fff' },
  heroSub: { fontSize: 12, color: 'rgba(255,255,255,0.72)', marginTop: 3 },
  option: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderRadius: 14, padding: 14, gap: 12 },
  swatchWrap: { width: 46, height: 46, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  optionTitle: { fontSize: 15, fontWeight: '700' },
  optionSub: { fontSize: 12, marginTop: 3 },
});