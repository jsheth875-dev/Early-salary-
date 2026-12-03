/**
 * Claude home hero ("Your Salary. Before Payday."), ported from the prototype's t-hero.
 * Same inputs as the GitHub EarlySalaryHeroCard, so every step it handled still works:
 *   kyc -> eligibility -> bank -> apply, plus blocked and retry. Only the look changes.
 * Art: the prototype's floating "early salary" slab with the gold coin (assets/images/claude/hero-salary.png).
 */
import React, { useEffect, useRef } from 'react';
import { Animated, Easing, Image, Platform, Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import type { HeroStep } from '../EarlySalaryHeroCard';
import { useReducedMotion } from '../../lib/reducedMotion';
import { ShineSweep } from './motion';
import { LineIcon } from './icons';
import { FONT } from '../../lib/fonts';

const ART = require('../../assets/images/claude/hero-salary.png');
const native = Platform.OS !== 'web';

const CHIP: Record<HeroStep, { label: string; tone: 'ok' | 'review' | 'no' }> = {
  apply: { label: 'Eligible', tone: 'ok' },
  kyc: { label: 'KYC needed', tone: 'review' },
  eligibility: { label: 'Check eligibility', tone: 'review' },
  bank: { label: 'Add bank account', tone: 'review' },
  blocked: { label: 'Not available', tone: 'no' },
  retry: { label: 'Couldn’t load', tone: 'no' },
};
const CTA: Record<HeroStep, string> = {
  apply: 'Access Now', kyc: 'Start KYC', eligibility: 'Check eligibility', bank: 'Add bank account', blocked: 'View details', retry: 'Retry',
};
const TONE = {
  ok: { bg: 'rgba(0,214,143,0.12)', fg: '#046A4D' },
  review: { bg: 'rgba(212,175,119,0.18)', fg: '#7F5F22' },
  no: { bg: 'rgba(156,169,163,0.16)', fg: '#566A5F' },
};

export default function ClaudeHeroCard({ step, availableText, statusText, feeText, nextSalaryLabel, onPress, onInfo }: {
  step: HeroStep; availableText?: string; statusText?: string; feeText: string; nextSalaryLabel?: string;
  onPress: () => void; onInfo?: () => void;
}) {
  const reduced = useReducedMotion();
  const { width } = useWindowDimensions();
  const narrow = width < 360;
  const float = useRef(new Animated.Value(0)).current;
  const enter = useRef(new Animated.Value(reduced ? 1 : 0)).current;
  const press = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    if (reduced) return undefined;
    Animated.timing(enter, { toValue: 1, duration: 650, easing: Easing.out(Easing.cubic), useNativeDriver: native }).start();
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(float, { toValue: 1, duration: 3250, easing: Easing.inOut(Easing.sin), useNativeDriver: native }),
      Animated.timing(float, { toValue: 0, duration: 3250, easing: Easing.inOut(Easing.sin), useNativeDriver: native }),
    ]));
    loop.start();
    return () => loop.stop();
  }, [enter, float, reduced]);

  const chip = CHIP[step];
  const tone = TONE[chip.tone];
  const sub = step === 'apply' ? 'Access your earned salary when you need it.' : statusText || 'Access your earned salary when you need it.';

  return (
    <View>
      <Animated.View style={[s.hero, { opacity: enter, transform: [{ translateY: enter.interpolate({ inputRange: [0, 1], outputRange: [12, 0] }) }] }]}>
        <LinearGradient colors={['#F7F9F8', '#E8F5EF', '#BFE6D5']} start={{ x: 0, y: 0.2 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
        <View style={s.glow} />
        <LinearGradient colors={['rgba(255,255,255,0.55)', 'rgba(255,255,255,0)']} style={s.topSheen} />

        {/* 3D visual: floating slab + coin */}
        <Animated.View pointerEvents="none" style={[s.vis, narrow && { width: 128, right: -18 }, { transform: [{ translateY: float.interpolate({ inputRange: [0, 1], outputRange: [0, -4] }) }, { rotate: float.interpolate({ inputRange: [0, 1], outputRange: ['-1deg', '1.2deg'] }) }] }]}>
          <Image source={ART} style={{ width: '100%', height: '100%' }} resizeMode="contain" accessibilityIgnoresInvertColors />
        </Animated.View>

        <View style={[s.txt, narrow && { width: '60%' }]}>
          <View style={s.chipRow}>
            <View style={[s.chip, { backgroundColor: tone.bg }]}>
              <View style={[s.chipDot, { backgroundColor: tone.fg }]} />
              <Text style={[s.chipText, { color: tone.fg }]}>{chip.label}</Text>
            </View>
            {onInfo ? (
              <Pressable onPress={onInfo} hitSlop={10} accessibilityLabel="How early salary works" style={{ marginLeft: 6 }}>
                <LineIcon glyph="help" size={16} color="#566A5F" />
              </Pressable>
            ) : null}
          </View>
          <Text style={s.h2}>Your Salary. Before Payday.</Text>
          <Text style={s.sub} numberOfLines={3}>{sub}</Text>
          <View style={{ flex: 1 }} />
          {availableText ? (
            <View style={s.amtRow}>
              <Text style={s.amtLabel}>Available</Text>
              <Text style={s.amt} numberOfLines={1} adjustsFontSizeToFit>{availableText}</Text>
            </View>
          ) : null}
          <View style={s.actRow}>
            <Pressable
              onPress={onPress}
              onPressIn={() => Animated.spring(press, { toValue: 0.96, useNativeDriver: native, speed: 40, bounciness: 0 }).start()}
              onPressOut={() => Animated.spring(press, { toValue: 1, useNativeDriver: native, speed: 30, bounciness: 8 }).start()}
              accessibilityRole="button"
              accessibilityLabel={CTA[step]}
            >
              <Animated.View style={[s.cta, { transform: [{ scale: press }] }]}>
                <ShineSweep delay={1800} every={5200} />
                <Text style={s.ctaText}>{CTA[step]}</Text>
              </Animated.View>
            </Pressable>
            {nextSalaryLabel ? (
              <View>
                <Text style={s.nxtLabel}>Next salary</Text>
                <Text style={s.nxtValue}>{nextSalaryLabel}</Text>
              </View>
            ) : null}
          </View>
        </View>
      </Animated.View>
      {feeText ? <Text style={s.note}>{feeText.charAt(0).toUpperCase() + feeText.slice(1)}. Early salary is credit from our RBI-registered lending partner; see the terms before you apply.</Text> : null}
    </View>
  );
}

const s = StyleSheet.create({
  hero: {
    height: 212, borderRadius: 24, overflow: 'hidden',
    shadowColor: '#00B97B', shadowOpacity: 0.22, shadowRadius: 24, shadowOffset: { width: 0, height: 16 }, elevation: 6,
  },
  glow: { position: 'absolute', right: -60, top: -50, width: 260, height: 240, borderRadius: 240, backgroundColor: 'rgba(0,214,143,0.22)' },
  topSheen: { position: 'absolute', left: 0, right: 0, top: 0, height: 70 },
  vis: { position: 'absolute', right: -14, top: 14, width: 150, height: 170 },
  txt: { position: 'absolute', left: 16, top: 16, bottom: 16, width: '62%' },
  chipRow: { flexDirection: 'row', alignItems: 'center' },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 9, paddingVertical: 4, borderRadius: 99, alignSelf: 'flex-start' },
  chipDot: { width: 6, height: 6, borderRadius: 3 },
  chipText: { fontFamily: FONT.semibold, fontSize: 10.5, fontWeight: 'normal' },
  h2: { fontFamily: FONT.headBold, fontSize: 17, lineHeight: 20, fontWeight: 'normal', color: '#101C17', marginTop: 9, letterSpacing: -0.2 },
  sub: { fontFamily: FONT.regular, fontSize: 10.5, lineHeight: 14.5, color: '#566A5F', marginTop: 5 },
  amtRow: { flexDirection: 'row', alignItems: 'baseline', gap: 6 },
  amtLabel: { fontFamily: FONT.regular, fontSize: 10.5, color: '#566A5F' },
  amt: { fontFamily: FONT.headBold, fontSize: 23, fontWeight: 'normal', color: '#101C17', letterSpacing: -0.4, flexShrink: 1 },
  actRow: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 9 },
  cta: { height: 36, paddingHorizontal: 18, borderRadius: 99, backgroundColor: '#0B7556', alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  ctaText: { fontFamily: FONT.bold, color: '#FFFFFF', fontSize: 11.5, fontWeight: 'normal' },
  nxtLabel: { fontFamily: FONT.regular, fontSize: 10, color: '#566A5F' },
  nxtValue: { fontFamily: FONT.bold, fontSize: 10.5, fontWeight: 'normal', color: '#101C17' },
  note: { fontFamily: FONT.regular, marginTop: 10, marginHorizontal: 4, fontSize: 10, lineHeight: 14.5, color: '#566A5F' },
});
