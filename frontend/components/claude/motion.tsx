/**
 * Claude motion kit (V2): small, reusable animations. Only transform and opacity animate,
 * on the native driver, and every loop stops when "Reduce motion" is on.
 *
 *   <Reveal index={i}>      fade + rise on first show, staggered by index
 *   <ShineSweep />          a soft emerald light band that sweeps across its parent now and then
 *   <CountUp value={1234} format={money} />   number that counts up when it changes
 *   <PressScale onPress>    pressable that dips to 0.97 and springs back
 *   <Float>                 slow up/down drift (used on hero art)
 */
import React, { useEffect, useRef, useState } from 'react';
import { Animated, Easing, LayoutChangeEvent, Platform, Pressable, StyleProp, StyleSheet, Text, TextStyle, View, ViewStyle } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useReducedMotion } from '../../lib/reducedMotion';
import { EM_SHINE } from '../../lib/emerald';

const native = Platform.OS !== 'web';

export function Reveal({ index = 0, children, style, distance = 14 }: { index?: number; children: React.ReactNode; style?: StyleProp<ViewStyle>; distance?: number }) {
  const reduced = useReducedMotion();
  const v = useRef(new Animated.Value(reduced ? 1 : 0)).current;
  useEffect(() => {
    if (reduced) { v.setValue(1); return; }
    Animated.timing(v, { toValue: 1, duration: 460, delay: 60 + Math.min(index, 10) * 70, easing: Easing.out(Easing.cubic), useNativeDriver: native }).start();
  }, [index, reduced, v]);
  return (
    <Animated.View style={[style, { opacity: v, transform: [{ translateY: v.interpolate({ inputRange: [0, 1], outputRange: [distance, 0] }) }] }]}>
      {children}
    </Animated.View>
  );
}

/** Absolute overlay: place inside a container with overflow: 'hidden' and a borderRadius. */
export function ShineSweep({ active = true, delay = 900, every = 4200, intensity = 1 }: { active?: boolean; delay?: number; every?: number; intensity?: number }) {
  const reduced = useReducedMotion();
  const [w, setW] = useState(0);
  const x = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (reduced || !active || !w) { x.stopAnimation(); x.setValue(0); return undefined; }
    const loop = Animated.loop(Animated.sequence([
      Animated.delay(delay),
      Animated.timing(x, { toValue: 1, duration: 1700, easing: Easing.inOut(Easing.quad), useNativeDriver: native }),
      Animated.timing(x, { toValue: 0, duration: 0, useNativeDriver: native }),
      Animated.delay(every),
    ]));
    loop.start();
    return () => loop.stop();
  }, [active, delay, every, reduced, w, x]);
  const band = Math.max(60, w * 0.35);
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill} onLayout={(e: LayoutChangeEvent) => setW(e.nativeEvent.layout.width)}>
      {w > 0 && !reduced ? (
        <Animated.View style={{ position: 'absolute', top: -40, bottom: -40, width: band, opacity: intensity, transform: [{ translateX: x.interpolate({ inputRange: [0, 1], outputRange: [-band * 1.5, w + band] }) }, { rotate: '18deg' }] }}>
          <LinearGradient colors={EM_SHINE} start={{ x: 0, y: 0.5 }} end={{ x: 1, y: 0.5 }} style={{ flex: 1 }} />
        </Animated.View>
      ) : null}
    </View>
  );
}

export function CountUp({ value, format, style, duration = 900 }: { value: number; format: (n: number) => string; style?: StyleProp<TextStyle>; duration?: number }) {
  const reduced = useReducedMotion();
  const [shown, setShown] = useState(reduced ? value : 0);
  const from = useRef(0);
  useEffect(() => {
    if (reduced || !Number.isFinite(value)) { setShown(value); from.current = value; return undefined; }
    const start = Date.now();
    const a = from.current;
    let raf: any;
    const step = () => {
      const t = Math.min(1, (Date.now() - start) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      setShown(a + (value - a) * eased);
      if (t < 1) raf = requestAnimationFrame(step); else from.current = value;
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [duration, reduced, value]);
  return <Text style={style}>{format(shown)}</Text>;
}

export function PressScale({ onPress, children, style, disabled, accessibilityLabel }: { onPress?: () => void; children: React.ReactNode; style?: StyleProp<ViewStyle>; disabled?: boolean; accessibilityLabel?: string }) {
  const s = useRef(new Animated.Value(1)).current;
  const to = (v: number) => Animated.spring(s, { toValue: v, useNativeDriver: native, speed: 40, bounciness: v === 1 ? 8 : 0 }).start();
  return (
    <Pressable onPress={onPress} disabled={disabled} onPressIn={() => to(0.97)} onPressOut={() => to(1)} accessibilityRole="button" accessibilityLabel={accessibilityLabel}>
      <Animated.View style={[style, { transform: [{ scale: s }] }, disabled ? { opacity: 0.55 } : null]}>{children}</Animated.View>
    </Pressable>
  );
}

export function Float({ children, amplitude = 5, period = 3200, style }: { children: React.ReactNode; amplitude?: number; period?: number; style?: StyleProp<ViewStyle> }) {
  const reduced = useReducedMotion();
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (reduced) return undefined;
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(v, { toValue: 1, duration: period / 2, easing: Easing.inOut(Easing.sin), useNativeDriver: native }),
      Animated.timing(v, { toValue: 0, duration: period / 2, easing: Easing.inOut(Easing.sin), useNativeDriver: native }),
    ]));
    loop.start();
    return () => loop.stop();
  }, [period, reduced, v]);
  return <Animated.View style={[style, { transform: [{ translateY: v.interpolate({ inputRange: [0, 1], outputRange: [0, -amplitude] }) }] }]}>{children}</Animated.View>;
}

/** A pulsing dot (unread badge, live status). */
export function Pulse({ size = 8, color, style }: { size?: number; color: string; style?: StyleProp<ViewStyle> }) {
  const reduced = useReducedMotion();
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (reduced) return undefined;
    const loop = Animated.loop(Animated.timing(v, { toValue: 1, duration: 1600, easing: Easing.out(Easing.quad), useNativeDriver: native }));
    loop.start();
    return () => loop.stop();
  }, [reduced, v]);
  return (
    <View style={[{ width: size, height: size }, style]}>
      <Animated.View style={{ position: 'absolute', width: size, height: size, borderRadius: size, backgroundColor: color, opacity: v.interpolate({ inputRange: [0, 1], outputRange: [0.5, 0] }), transform: [{ scale: v.interpolate({ inputRange: [0, 1], outputRange: [1, 2.6] }) }] }} />
      <View style={{ width: size, height: size, borderRadius: size, backgroundColor: color }} />
    </View>
  );
}
