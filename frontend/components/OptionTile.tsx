import React, { useEffect, useRef, useState } from 'react';
import { Animated, Easing, Image, ImageSourcePropType, Platform, Pressable, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useReducedMotion } from '../lib/reducedMotion';

/**
 * A "Build your wealth" option card: the whole card is the button.
 * It pops a little on touch (and on mouse hover), and a soft shine passes across now and then.
 * Only transform / opacity animate; "Reduce motion" on the device turns the shine off.
 */
export type OptionTileSpec = {
  key: string;
  image: ImageSourcePropType;
  w: number; // image size in pixels
  h: number;
  radius: number; // corner radius in image pixels
  route: string;
  label: string;
};

const useNative = Platform.OS !== 'web';

export default function OptionTile({ spec, width, index, active, onPress, claudeMotion = false }: {
  spec: OptionTileSpec; width: number; index: number; active: boolean; onPress: () => void;
  /** Claude (opt-in): slow float + emerald shine, like the prototype's cards. Off = unchanged. */
  claudeMotion?: boolean;
}) {
  const reduced = useReducedMotion();
  const height = Math.round((width * spec.h) / spec.w);
  const radius = Math.max(10, (spec.radius * width) / spec.w);

  const enter = useRef(new Animated.Value(reduced ? 1 : 0)).current;
  const pop = useRef(new Animated.Value(0)).current; // 0 = rest, 1 = popped
  const glow = useRef(new Animated.Value(0)).current;
  const float = useRef(new Animated.Value(0)).current;
  const [popped, setPopped] = useState(false);

  useEffect(() => {
    if (reduced) {
      enter.setValue(1);
      return;
    }
    Animated.timing(enter, { toValue: 1, duration: 480, delay: 80 + index * 90, easing: Easing.out(Easing.cubic), useNativeDriver: useNative }).start();
  }, [enter, index, reduced]);

  useEffect(() => {
    if (reduced || !active) {
      glow.stopAnimation();
      return undefined;
    }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.delay(1500 + index * 650),
        Animated.timing(glow, { toValue: 1, duration: 1800, easing: Easing.inOut(Easing.quad), useNativeDriver: useNative }),
        Animated.timing(glow, { toValue: 0, duration: 0, useNativeDriver: useNative }),
        Animated.delay(4200),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [active, glow, index, reduced]);

  useEffect(() => {
    if (!claudeMotion || reduced || !active) {
      float.stopAnimation();
      return undefined;
    }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(float, { toValue: 1, duration: 2800 + index * 350, easing: Easing.inOut(Easing.sin), useNativeDriver: useNative }),
        Animated.timing(float, { toValue: 0, duration: 2800 + index * 350, easing: Easing.inOut(Easing.sin), useNativeDriver: useNative }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [active, claudeMotion, float, index, reduced]);

  const setPop = (on: boolean) => {
    setPopped(on);
    Animated.spring(pop, { toValue: on ? 1 : 0, useNativeDriver: useNative, speed: 22, bounciness: on ? 8 : 4 }).start();
  };
  const canHover = Platform.OS === 'web' && typeof window !== 'undefined'
    && Boolean(window.matchMedia?.('(hover: hover) and (pointer: fine)').matches);

  const scale = pop.interpolate({ inputRange: [0, 1], outputRange: [1, 1.04] });
  const glowX = glow.interpolate({ inputRange: [0, 1], outputRange: [-width * 0.6, width * 1.2] });

  return (
    <Animated.View
      style={{
        width,
        height,
        opacity: enter,
        transform: [{ translateY: enter.interpolate({ inputRange: [0, 1], outputRange: [8, 0] }) }, { translateY: float.interpolate({ inputRange: [0, 1], outputRange: [0, -4] }) }, { scale }],
        borderRadius: radius,
        backgroundColor: '#ffffff',
        shadowColor: '#003D2B',
        shadowOpacity: popped ? 0.18 : 0.08,
        shadowRadius: popped ? 12 : 6,
        shadowOffset: { width: 0, height: popped ? 6 : 3 },
        elevation: popped ? 5 : 2,
      }}
    >
      <Pressable
        onPress={() => setTimeout(onPress, 110)} // let the pop show before the page changes
        onPressIn={() => setPop(true)}
        onPressOut={() => setTimeout(() => setPop(false), 140)}
        {...(canHover ? { onHoverIn: () => setPop(true), onHoverOut: () => setPop(false) } : {})}
        accessibilityRole="button"
        accessibilityLabel={spec.label}
        style={{ width, height, borderRadius: radius, overflow: 'hidden' }}
      >
        <Image source={spec.image} style={{ width, height }} resizeMode="cover" />
        <Animated.View
          pointerEvents="none"
          style={{ position: 'absolute', top: -height * 0.3, width: width * 0.35, height: height * 1.6, transform: [{ translateX: glowX }, { rotate: '16deg' }] }}
        >
          <LinearGradient
            colors={claudeMotion ? ['rgba(255,255,255,0)', 'rgba(191,235,217,0.55)', 'rgba(255,255,255,0)'] : ['rgba(255,255,255,0)', 'rgba(255,255,255,0.45)', 'rgba(255,255,255,0)']}
            start={{ x: 0, y: 0.5 }}
            end={{ x: 1, y: 0.5 }}
            style={{ flex: 1 }}
          />
        </Animated.View>
        {popped ? <View pointerEvents="none" style={{ position: 'absolute', left: 0, top: 0, right: 0, bottom: 0, backgroundColor: 'rgba(255,255,255,0.06)' }} /> : null}
      </Pressable>
    </Animated.View>
  );
}
