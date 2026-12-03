/**
 * Home scrolling banner, new Claude-native design (no old banner images).
 * Content comes from the server (GET /api/v2/banners), managed by admins in Admin → App features.
 * Each slide is a Claude surface card: tone-tinted wash, Sora title, Inter subtitle, pill CTA and a
 * floating 3D tile icon. Motion: cross-fade + slight parallax, story-style progress pills,
 * swipe to change, pause on touch, nothing animates with Reduce motion.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, PanResponder, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useReducedMotion } from '../../lib/reducedMotion';
import { FONT } from '../../lib/fonts';
import { Glyph, TONES, Tone, TileIcon, GLYPHS } from './icons';
import { Float } from './motion';

export type BannerItem = { id: string; title: string; subtitle?: string; cta?: string; route: string; tone?: string; glyph?: string };
const SLIDE_MS = 5200;
const native = Platform.OS !== 'web';
const WASH: Record<string, [string, string]> = {
  royal: ['#FFFFFF', '#E4F4EE'], emerald: ['#FFFFFF', '#E4F4EE'], violet: ['#FFFFFF', '#F1E9FA'], purple: ['#FFFFFF', '#F1E9FA'],
  sapphire: ['#FFFFFF', '#E8F0FF'], cyan: ['#FFFFFF', '#E6F6FA'], gold: ['#FFFFFF', '#FAF1DF'], copper: ['#FFFFFF', '#FBEDE2'], pink: ['#FFFFFF', '#FCEAF4'],
};

export default function ClaudeCarousel({ items, active, onOpen }: { items: BannerItem[]; active: boolean; onOpen: (b: BannerItem) => void }) {
  const reduced = useReducedMotion();
  const [index, setIndex] = useState(0);
  const indexRef = useRef(0);
  const paused = useRef(false);
  const fade = useRef(new Animated.Value(1)).current;
  const progress = useRef(new Animated.Value(0)).current;
  const count = items.length;

  const goTo = useCallback((next: number) => {
    if (!count) return;
    const n = (next + count) % count;
    if (n === indexRef.current) return;
    indexRef.current = n;
    setIndex(n);
    if (reduced) return;
    fade.setValue(0);
    Animated.timing(fade, { toValue: 1, duration: 480, easing: Easing.out(Easing.cubic), useNativeDriver: native }).start();
  }, [count, fade, reduced]);

  useEffect(() => {
    progress.setValue(0);
    if (reduced || !active || count < 2) return undefined;
    const anim = Animated.timing(progress, { toValue: 1, duration: SLIDE_MS, easing: Easing.linear, useNativeDriver: false });
    anim.start(({ finished }) => { if (finished && !paused.current) goTo(indexRef.current + 1); });
    return () => anim.stop();
  }, [active, count, goTo, index, progress, reduced]);

  const pan = useMemo(() => PanResponder.create({
    onMoveShouldSetPanResponder: (_, g) => Math.abs(g.dx) > 12 && Math.abs(g.dx) > Math.abs(g.dy),
    onPanResponderGrant: () => { paused.current = true; progress.stopAnimation(); },
    onPanResponderRelease: (_, g) => {
      paused.current = false;
      if (g.dx < -40) goTo(indexRef.current + 1); else if (g.dx > 40) goTo(indexRef.current - 1); else setIndex((i) => i);
    },
    onPanResponderTerminate: () => { paused.current = false; },
  }), [goTo, progress]);

  if (!count) return null;
  const b = items[Math.min(index, count - 1)];
  const tone = (b.tone && b.tone in TONES ? b.tone : 'royal') as Tone;
  const glyph = (b.glyph && b.glyph in GLYPHS ? b.glyph : 'sparkle') as Glyph;
  const ctaBg = TONES[tone][2];

  return (
    <View style={{ marginTop: 26 }}>
      <View style={s.card} {...pan.panHandlers}>
        <LinearGradient colors={WASH[tone] || WASH.royal} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
        <View style={[s.orb, { backgroundColor: `${TONES[tone][1]}22` }]} />
        <Animated.View style={[s.row, { opacity: fade, transform: [{ translateX: fade.interpolate({ inputRange: [0, 1], outputRange: [16, 0] }) }] }]}>
          <View style={{ flex: 1, paddingRight: 8 }}>
            <Text style={s.title} numberOfLines={2}>{b.title}</Text>
            {b.subtitle ? <Text style={s.sub} numberOfLines={2}>{b.subtitle}</Text> : null}
            <Pressable
              onPress={() => onOpen(b)}
              onPressIn={() => { paused.current = true; }}
              onPressOut={() => { paused.current = false; }}
              style={[s.cta, { backgroundColor: ctaBg }]}
              accessibilityRole="button"
              accessibilityLabel={`${b.cta || 'Open'}: ${b.title}`}
            >
              <Text style={s.ctaText}>{b.cta || 'Open'}</Text>
            </Pressable>
          </View>
          <Float amplitude={4} period={3800}><TileIcon glyph={glyph} tone={tone} size={86} /></Float>
        </Animated.View>
      </View>
      <View style={s.pills}>
        {items.map((x, i) => (
          <Pressable key={x.id} onPress={() => goTo(i)} hitSlop={8} accessibilityRole="tab" accessibilityState={{ selected: i === index }} accessibilityLabel={`Banner ${i + 1} of ${count}`}>
            <View style={[s.pill, i === index && s.pillOn]}>
              {i === index ? <Animated.View style={[s.pillFill, { width: reduced ? '100%' : progress.interpolate({ inputRange: [0, 1], outputRange: ['0%', '100%'] }) }]} />
                : i < index ? <View style={[s.pillFill, { width: '100%' }]} /> : null}
            </View>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  card: { borderRadius: 24, overflow: 'hidden', minHeight: 150, padding: 18, justifyContent: 'center', backgroundColor: '#FFFFFF', shadowColor: '#142C22', shadowOpacity: 0.1, shadowRadius: 18, shadowOffset: { width: 0, height: 10 }, elevation: 3 },
  orb: { position: 'absolute', right: -40, top: -50, width: 200, height: 200, borderRadius: 200 },
  row: { flexDirection: 'row', alignItems: 'center' },
  title: { fontFamily: FONT.headBold, fontSize: 16, lineHeight: 20, color: '#101C17' },
  sub: { fontFamily: FONT.regular, fontSize: 11.5, lineHeight: 16, color: '#566A5F', marginTop: 5 },
  cta: { alignSelf: 'flex-start', marginTop: 12, height: 32, paddingHorizontal: 16, borderRadius: 99, alignItems: 'center', justifyContent: 'center' },
  ctaText: { fontFamily: FONT.semibold, fontSize: 11.5, color: '#FFFFFF' },
  pills: { flexDirection: 'row', justifyContent: 'center', gap: 6, marginTop: 12 },
  pill: { width: 18, height: 4, borderRadius: 4, backgroundColor: 'rgba(16,28,23,0.12)', overflow: 'hidden' },
  pillOn: { width: 34 },
  pillFill: { height: 4, borderRadius: 4, backgroundColor: '#00B97B' },
});
