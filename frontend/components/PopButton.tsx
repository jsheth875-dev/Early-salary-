import React, { useRef, useState } from 'react';
import { Animated, Platform, Pressable, StyleProp, ViewStyle } from 'react-native';

/**
 * A button that pops: hover = grows to 1.05 with a stronger shadow and a little brighter,
 * press = presses down, leave = smoothly back. Touch phones get the press feedback.
 * Only transform / opacity are animated (smooth, no re-layout).
 */
export default function PopButton({
  onPress, style, children, radius = 999, accessibilityLabel, hoverScale = 1.05, pressScale = 0.96, shadowColor = '#0B5D4B', brighten = true,
}: {
  onPress: () => void;
  style?: StyleProp<ViewStyle>;
  children: React.ReactNode;
  radius?: number;
  accessibilityLabel?: string;
  hoverScale?: number;
  pressScale?: number;
  shadowColor?: string;
  brighten?: boolean;
}) {
  const scale = useRef(new Animated.Value(1)).current;
  const [hovered, setHovered] = useState(false);
  const [pressed, setPressed] = useState(false);
  const useNative = Platform.OS !== 'web';
  const to = (value: number, speed = 22) => Animated.spring(scale, { toValue: value, useNativeDriver: useNative, speed, bounciness: 6 }).start();

  return (
    <Pressable
      onPress={onPress}
      onHoverIn={() => { setHovered(true); to(hoverScale); }}
      onHoverOut={() => { setHovered(false); to(1); }}
      onPressIn={() => { setPressed(true); to(pressScale, 40); }}
      onPressOut={() => { setPressed(false); to(hovered ? hoverScale : 1); }}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      style={Platform.OS === 'web' ? ({ cursor: 'pointer' } as any) : undefined}
    >
      <Animated.View
        style={[
          style,
          {
            borderRadius: radius,
            transform: [{ scale }],
            shadowColor,
            shadowOpacity: hovered ? 0.35 : 0.18,
            shadowRadius: hovered ? 14 : 6,
            shadowOffset: { width: 0, height: hovered ? 8 : 3 },
            elevation: hovered ? 8 : 3,
          },
          Platform.OS === 'web' ? ({ transition: 'box-shadow 180ms ease' } as any) : null,
        ]}
      >
        {children}
        {pressed ? (
          <Animated.View pointerEvents="none" style={{ position: 'absolute', left: 0, top: 0, right: 0, bottom: 0, borderRadius: radius, backgroundColor: 'rgba(0,0,0,0.10)' }} />
        ) : null}
        {brighten && hovered && !pressed ? (
          <Animated.View pointerEvents="none" style={{ position: 'absolute', left: 0, top: 0, right: 0, bottom: 0, borderRadius: radius, backgroundColor: 'rgba(255,255,255,0.10)' }} />
        ) : null}
      </Animated.View>
    </Pressable>
  );
}