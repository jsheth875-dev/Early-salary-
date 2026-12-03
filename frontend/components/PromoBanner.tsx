import React, { useEffect, useRef, useState } from 'react';
import { Animated, Easing, Image, ImageSourcePropType, Platform, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import PopButton from './PopButton';
import { useReducedMotion } from '../lib/reducedMotion';

/**
 * One designed banner card (the sliding banners and the "Build your wealth" tiles).
 *   - the picture is shown whole, never cut; its rounded corners are clipped here,
 *   - a soft light sweeps across now and then (the little shine),
 *   - the CTA button pops on hover / touch: it is the ONLY thing that navigates,
 *   - with a mouse, the card lifts slightly on hover.
 * On wide screens a sliding banner keeps its height and is widened to the full width by stretching
 * its plain background between the text and the illustration (see `stretch`).
 * Only transform / opacity animate. "Reduce motion" on the device turns the loops off.
 */
export type PromoBannerSpec = {
  key: string;
  image: ImageSourcePropType;
  w: number; // image size in pixels
  h: number;
  button: [number, number, number, number]; // CTA rectangle in image pixels: x1, y1, x2, y2
  radius: number; // corner radius of the card in image pixels
  route: string;
  label: string;
  // leftImage = the picture up to the seam, rightImage = from the seam (starts at rightX),
  // mid = a thin strip of the background at the seam (seamMin..seamMax, in pixels).
  stretch?: { leftImage: ImageSourcePropType; rightImage: ImageSourcePropType; mid: ImageSourcePropType; leftW: number; rightX: number; seamMin: number; seamMax: number };
};

const useNative = Platform.OS !== 'web';

export default function PromoBanner({ spec, width, height, index, active, onPress, shadow = true, claudeMotion = false }: {
  spec: PromoBannerSpec; width: number; height: number; index: number; active: boolean; onPress: () => void;
  shadow?: boolean;
  /** V2 (opt-in): emerald shine + a slow float, like the Claude prototype's posters. Off = unchanged. */
  claudeMotion?: boolean;
}) {
  const reduced = useReducedMotion();
  // whole picture: as big as fits in width x height
  const k = Math.min(height / spec.h, width / spec.w);
  const imgW = spec.w * k;
  const imgH = spec.h * k;
  // widen to the full width when the picture is narrower (and it can be stretched)
  const gap = spec.stretch ? Math.max(0, width - imgW) : 0;
  const cardW = gap > 1 ? width : imgW;
  const st = spec.stretch;
  const x0 = gap > 1 ? 0 : Math.max(0, (width - imgW) / 2);
  const y0 = (height - imgH) / 2;
  const radius = Math.max(8, spec.radius * k + 1);

  const enter = useRef(new Animated.Value(reduced ? 1 : 0)).current;
  const glow = useRef(new Animated.Value(0)).current;
  const lift = useRef(new Animated.Value(0)).current;
  const float = useRef(new Animated.Value(0)).current;
  const [hovered, setHovered] = useState(false);

  useEffect(() => {
    if (reduced) {
      enter.setValue(1);
      return;
    }
    Animated.timing(enter, { toValue: 1, duration: 520, delay: 90 + index * 110, easing: Easing.out(Easing.cubic), useNativeDriver: useNative }).start();
  }, [enter, index, reduced]);

  // the little shine (paused when the dashboard is not on screen)
  useEffect(() => {
    if (reduced || !active) {
      glow.stopAnimation();
      return undefined;
    }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.delay(1200 + index * 700),
        Animated.timing(glow, { toValue: 1, duration: 2400, easing: Easing.inOut(Easing.quad), useNativeDriver: useNative }),
        Animated.timing(glow, { toValue: 0, duration: 0, useNativeDriver: useNative }),
        Animated.delay(3600),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [active, glow, index, reduced]);

  // V2 opt-in: slow float (paused off-screen and with Reduce motion)
  useEffect(() => {
    if (!claudeMotion || reduced || !active) {
      float.stopAnimation();
      return undefined;
    }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(float, { toValue: 1, duration: 2600 + index * 300, easing: Easing.inOut(Easing.sin), useNativeDriver: useNative }),
        Animated.timing(float, { toValue: 0, duration: 2600 + index * 300, easing: Easing.inOut(Easing.sin), useNativeDriver: useNative }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [active, claudeMotion, float, index, reduced]);

  const canHover = Platform.OS === 'web' && typeof window !== 'undefined'
    && Boolean(window.matchMedia?.('(hover: hover) and (pointer: fine)').matches);
  const hover = (on: boolean) => {
    if (!canHover) return;
    setHovered(on);
    Animated.spring(lift, { toValue: on ? 1 : 0, useNativeDriver: useNative, speed: 18, bounciness: 4 }).start();
  };

  const [bx1, by1, bx2, by2] = spec.button;
  const pad = 2;
  const btn = { left: (bx1 - pad) * k, top: (by1 - pad) * k, width: (bx2 - bx1 + pad * 2) * k, height: (by2 - by1 + pad * 2) * k };
  const glowX = glow.interpolate({ inputRange: [0, 1], outputRange: [-cardW * 0.45, cardW * 1.1] });

  return (
    <View style={{ width, height }}>
      <Animated.View
        style={{
          position: 'absolute',
          left: x0,
          top: y0,
          width: cardW,
          height: imgH,
          borderRadius: radius,
          backgroundColor: '#ffffff', // needed for the Android shadow; hidden under the picture
          opacity: enter,
          transform: [
            { translateY: enter.interpolate({ inputRange: [0, 1], outputRange: [10, 0] }) },
            { translateY: lift.interpolate({ inputRange: [0, 1], outputRange: [0, -2] }) },
            { translateY: float.interpolate({ inputRange: [0, 1], outputRange: [0, -3] }) },
          ],
          ...(shadow
            ? {
                shadowColor: '#003D2B',
                shadowOpacity: hovered ? 0.22 : 0.12,
                shadowRadius: hovered ? 14 : 8,
                shadowOffset: { width: 0, height: hovered ? 8 : 4 },
                elevation: hovered ? 5 : 2,
              }
            : {}),
        }}
      >
        {/* not a button itself: only the CTA inside navigates */}
        <View
          {...(Platform.OS === 'web' ? ({ onMouseEnter: () => hover(true), onMouseLeave: () => hover(false) } as any) : {})}
          style={{ width: cardW, height: imgH, borderRadius: radius, overflow: 'hidden' }}
        >
          {gap > 1 && st ? (
            <>
              <Image source={st.mid} style={{ position: 'absolute', left: st.seamMin * k, top: 0, width: (st.seamMax - st.seamMin) * k + gap, height: imgH }} resizeMode="stretch" />
              <Image source={st.leftImage} style={{ position: 'absolute', left: 0, top: 0, width: st.leftW * k, height: imgH }} resizeMode="stretch" />
              <Image source={st.rightImage} style={{ position: 'absolute', left: st.rightX * k + gap, top: 0, width: (spec.w - st.rightX) * k, height: imgH }} resizeMode="stretch" />
            </>
          ) : (
            <Image source={spec.image} style={{ position: 'absolute', left: 0, top: 0, width: imgW, height: imgH }} resizeMode="stretch" />
          )}

          {/* the little shine */}
          <Animated.View
            pointerEvents="none"
            style={{ position: 'absolute', top: -imgH * 0.3, width: Math.min(cardW * 0.28, 300), height: imgH * 1.6, transform: [{ translateX: glowX }, { rotate: '14deg' }] }}
          >
            <LinearGradient
              colors={claudeMotion ? ['rgba(191,235,217,0)', 'rgba(214,240,182,0.34)', 'rgba(191,235,217,0)'] : ['rgba(255,255,255,0)', 'rgba(255,255,255,0.18)', 'rgba(255,255,255,0)']}
              start={{ x: 0, y: 0.5 }}
              end={{ x: 1, y: 0.5 }}
              style={{ flex: 1 }}
            />
          </Animated.View>

          {/* the CTA button: the only thing that navigates; pops on hover / touch */}
          <View style={{ position: 'absolute', ...btn }}>
            <PopButton onPress={onPress} radius={btn.height / 2} accessibilityLabel={spec.label} hoverScale={1.06} style={{ width: btn.width, height: btn.height }}>
              <View style={{ width: btn.width, height: btn.height, borderRadius: btn.height / 2, overflow: 'hidden' }}>
                <Image source={spec.image} style={{ position: 'absolute', left: -btn.left, top: -btn.top, width: imgW, height: imgH }} resizeMode="stretch" />
              </View>
            </PopButton>
          </View>
        </View>
      </Animated.View>
    </View>
  );
}