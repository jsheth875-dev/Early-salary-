import React, { useEffect, useRef, useState } from 'react';
import { Animated, Platform, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { usePathname } from 'expo-router';
import { useAuth } from '../lib/session';
import { FeatureTip, markTipSeen, pendingTipFor, skipAllTips } from '../lib/featureTips';
import { FONT } from '../lib/fonts';

/**
 * Mounted once in app/_layout.tsx. When a new user opens a screen for the first time,
 * a small card explains what that screen is for. "Got it" closes it for good.
 * Works the same on Android, iOS and the website.
 */

const C = {
  teal900: '#003D2B',
  teal700: '#046A4D',
  mint: '#00B97B',
  mintLight: '#E4F4EE',
  ink: '#101C17',
  inkDim: '#566A5F',
};

export default function FeatureTips() {
  const pathname = usePathname();
  const { user, authenticated } = useAuth();
  const [tip, setTip] = useState<FeatureTip | null>(null);
  const [tipPath, setTipPath] = useState('');
  const fade = useRef(new Animated.Value(0)).current;
  const role = (user as any)?.role;
  const eligible = authenticated && (!role || role === 'employee' || role === 'customer');

  useEffect(() => {
    let cancelled = false;
    setTip(null);
    fade.setValue(0);
    if (!eligible || !pathname) return undefined;
    // Let the new screen draw first, then show the card over it.
    const timer = setTimeout(async () => {
      const next = await pendingTipFor(user, pathname);
      if (cancelled || !next) return;
      setTipPath(pathname);
      setTip(next);
      Animated.timing(fade, { toValue: 1, duration: 180, useNativeDriver: Platform.OS !== 'web' }).start();
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname, eligible, (user as any)?.id, (user as any)?.employee_id]);

  if (!tip) return null;

  const close = async (skipAll: boolean) => {
    setTip(null);
    if (skipAll) await skipAllTips(user);
    else await markTipSeen(user, tipPath);
  };

  const slide = fade.interpolate({ inputRange: [0, 1], outputRange: [24, 0] });

  return (
    <Animated.View style={[styles.backdrop, { opacity: fade }]} pointerEvents="box-none">
      <TouchableOpacity style={StyleSheet.absoluteFill} activeOpacity={1} onPress={() => close(false)} />
      <Animated.View style={[styles.card, { transform: [{ translateY: slide }] }]}>
        <View style={styles.iconWrap}>
          <Ionicons name={tip.icon as any} size={26} color={C.teal700} />
        </View>
        <Text style={styles.title}>{tip.title}</Text>
        <Text style={styles.body}>{tip.body}</Text>
        <TouchableOpacity style={styles.button} onPress={() => close(false)} accessibilityRole="button">
          <Text style={styles.buttonText}>Got it</Text>
        </TouchableOpacity>
        <TouchableOpacity onPress={() => close(true)} style={styles.skip} accessibilityRole="button">
          <Text style={styles.skipText}>Skip all tips</Text>
        </TouchableOpacity>
      </Animated.View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    position: 'absolute', top: 0, left: 0, right: 0, bottom: 0,
    backgroundColor: 'rgba(16,28,23,0.55)',
    justifyContent: 'flex-end',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingBottom: 96,
    zIndex: 1000,
    elevation: 1000,
  },
  card: {
    width: '100%',
    maxWidth: 420,
    backgroundColor: '#FFFFFF',
    borderRadius: 22,
    padding: 22,
    alignItems: 'center',
    shadowColor: '#000',
    shadowOpacity: 0.18,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 8 },
    elevation: 8,
  },
  iconWrap: {
    width: 52, height: 52, borderRadius: 26,
    backgroundColor: C.mintLight,
    alignItems: 'center', justifyContent: 'center',
    marginBottom: 12,
  },
  title: { fontFamily: FONT.headBold, fontSize: 18, fontWeight: 'normal', color: C.teal900, marginBottom: 6, textAlign: 'center' },
  body: { fontFamily: FONT.regular, fontSize: 14, lineHeight: 20, color: C.inkDim, textAlign: 'center', marginBottom: 18 },
  button: {
    alignSelf: 'stretch',
    backgroundColor: C.teal700,
    borderRadius: 14,
    paddingVertical: 13,
    alignItems: 'center',
  },
  buttonText: { fontFamily: FONT.bold, color: '#FFFFFF', fontSize: 15, fontWeight: 'normal' },
  skip: { marginTop: 12, paddingVertical: 4 },
  skipText: { fontFamily: FONT.semibold, color: C.inkDim, fontSize: 13, fontWeight: 'normal' },
});