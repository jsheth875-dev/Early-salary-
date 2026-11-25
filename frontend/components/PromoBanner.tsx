import React, { useEffect, useRef, useState } from 'react';
import { Animated, Easing, Image, ImageSourcePropType, Platform, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import PopButton from './PopButton';
import { useReducedMotion } from '../lib/reducedMotion';

/**
 * One promotional banner, drawn from the designed image (text, colours, illustration unchanged).
 *   - the banner fades in on first show,
 *   - a soft light slowly sweeps across now and then,
 *   - the CTA button pops on hover / presses down on tap: it is the ONLY thing that navigates,
 *   - with a mouse, the banner lifts slightly on hover.
 * The picture itself is never cut into moving pieces (that broke the artwork where pieces met).
 * Only transform / opacity animate. "Reduce motion" on the device turns the loops off.
 */
export type PromoBannerSpec = {
  key: string;
  image: ImageSourcePropType;
  w: number; // image size in pixels
  h: number;
  button: [number, number, number, number]; // CTA rectangle in image pixels: x1, y1, x2, y2
  illusX: number; // (kept for reference) where the illustration starts
  left: string; // banner colour at its left / right edge: fills the width on wide screens
  right: string;
  route: string;
  label: string;
};

const useNative = Platform.OS !== 'web';

export default function PromoBanner({ spec, width, height, index, active, onPress, fillHeight = false }: {
  spec: PromoBannerSpec; width: number; height: number; index: number; active: boolean; onPress: () => void;
  fillHeight?: boolean; // phones: picture fills the full (taller) height; only a little of its far right may be trimmed
}) {
  const reduced = useReducedMotion();
  const k = fillHeight ? height / spec.h : Math.min(height / spec.h, width / spec.w);
  const imgW = spec.w * k;
  const imgH = spec.h * k;
  const x0 = 0; // content stays on the left, like the original design
  const y0 = (height - imgH) / 2;
  const radius = Math.round(Math.min(height * 0.16, 26));
  const fade = Math.max(10, Math.round(imgH * 0.12)); // soft blend into the right-side fill
  const hasSides = imgW < width - 1;
  const trimmed = imgW > width + 1; // phones: soft fade on the trimmed right edge

  const enter = useRef(new Animated.Value(reduced ? 1 : 0)).current;
  const glow = useRef(new Animated.Value(0)).current;
  const lift = useRef(new Animated.Value(0)).current;
  const [hovered, setHovered] = useState(false);

  // entrance (staggered by position)
  useEffect(() => {
    if (reduced) {
      enter.setValue(1);
      return;
    }
    Animated.timing(enter, { toValue: 1, duration: 520, delay: 90 + index * 110, easing: Easing.out(Easing.cubic), useNativeDriver: useNative }).start();
  }, [enter, index, reduced]);

  // soft light sweep (paused when the dashboard is not on screen)
  useEffect(() => {
    if (reduced || !active) {
      glow.stopAnimation();
      return undefined;
    }
    const glowLoop = Animated.loop(
      Animated.sequence([
        Animated.delay(1200 + index * 700),
        Animated.timing(glow, { toValue: 1, duration: 2600, easing: Easing.inOut(Easing.quad), useNativeDriver: useNative }),
        Animated.timing(glow, { toValue: 0, duration: 0, useNativeDriver: useNative }),
        Animated.delay(3200),
      ]),
    );
    glowLoop.start();
    return () => glowLoop.stop();
  }, [active, glow, index, reduced]);

  // Hover lift only with a real mouse (never on touch screens).
  const canHover = Platform.OS === 'web' && typeof window !== 'undefined'
    && Boolean(window.matchMedia?.('(hover: hover) and (pointer: fine)').matches);
  const hover = (on: boolean) => {
    if (!canHover) return;
    setHovered(on);
    Animated.spring(lift, { toValue: on ? 1 : 0, useNativeDriver: useNative, speed: 18, bounciness: 4 }).start();
  };

  const [bx1, by1, bx2, by2] = spec.button;
  const pad = 3;
  const btn = { left: x0 + (bx1 - pad) * k, top: y0 + (by1 - pad) * k, width: (bx2 - bx1 + pad * 2) * k, height: (by2 - by1 + pad * 2) * k };
  const glowX = glow.interpolate({ inputRange: [0, 1], outputRange: [-width * 0.4, width * 1.1] });

  return (
    <Animated.View
      style={{
        width,
        height,
        opacity: enter,
        transform: [
          { translateY: enter.interpolate({ inputRange: [0, 1], outputRange: [10, 0] }) },
          { translateY: lift.interpolate({ inputRange: [0, 1], outputRange: [0, -2] }) },
        ],
        borderRadius: radius,
        shadowColor: '#0B5D4B',
        shadowOpacity: hovered ? 0.2 : 0.1,
        shadowRadius: hovered ? 14 : 8,
        shadowOffset: { width: 0, height: hovered ? 8 : 4 },
        elevation: hovered ? 5 : 2,
      }}
    >
      {/* not a button itself: only the CTA inside navigates */}
      <View
        {...(Platform.OS === 'web' ? ({ onMouseEnter: () => hover(true), onMouseLeave: () => hover(false) } as any) : {})}
        style={{ width, height, borderRadius: radius, overflow: 'hidden', backgroundColor: spec.right }}
      >
        {/* the banner as designed */}
        <Image source={spec.image} style={{ position: 'absolute', left: x0, top: y0, width: imgW, height: imgH }} resizeMode="stretch" />

        {/* wide screens: soft blend from the picture into the right-side fill colour */}
        {hasSides ? (
          <LinearGradient
            pointerEvents="none"
            colors={[`${spec.right}00`, spec.right]}
            start={{ x: 0, y: 0.5 }}
            end={{ x: 1, y: 0.5 }}
            style={{ position: 'absolute', left: x0 + imgW - fade + 1, top: 0, bottom: 0, width: fade }}
          />
        ) : null}

        {trimmed ? (
          <LinearGradient
            pointerEvents="none"
            colors={[`${spec.right}00`, `${spec.right}CC`]}
            start={{ x: 0, y: 0.5 }}
            end={{ x: 1, y: 0.5 }}
            style={{ position: 'absolute', right: 0, top: 0, bottom: 0, width: Math.round(height * 0.18) }}
          />
        ) : null}

        {/* soft light sweeping across */}
        <Animated.View
          pointerEvents="none"
          style={{ position: 'absolute', top: -height * 0.3, width: Math.min(width * 0.3, 360), height: height * 1.6, transform: [{ translateX: glowX }, { rotate: '14deg' }] }}
        >
          <LinearGradient
            colors={['rgba(255,255,255,0)', 'rgba(255,255,255,0.14)', 'rgba(255,255,255,0)']}
            start={{ x: 0, y: 0.5 }}
            end={{ x: 1, y: 0.5 }}
            style={{ flex: 1 }}
          />
        </Animated.View>

        {/* the CTA button: the only thing that navigates; pops on hover / press */}
        <View style={{ position: 'absolute', ...btn }}>
          <PopButton onPress={onPress} radius={btn.height / 2} accessibilityLabel={spec.label} hoverScale={1.06} style={{ width: btn.width, height: btn.height }}>
            <View style={{ width: btn.width, height: btn.height, borderRadius: btn.height / 2, overflow: 'hidden' }}>
              <Image source={spec.image} style={{ position: 'absolute', left: -(btn.left - x0), top: -(btn.top - y0), width: imgW, height: imgH }} resizeMode="stretch" />
            </View>
          </PopButton>
        </View>
      </View>
    </Animated.View>
  );
}