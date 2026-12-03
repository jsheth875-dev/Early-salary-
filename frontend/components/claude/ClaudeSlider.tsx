/** Lightweight slider (no extra dependency): drag or tap the track; snaps to `step`. */
import React, { useMemo, useRef, useState } from 'react';
import { GestureResponderEvent, LayoutChangeEvent, PanResponder, StyleSheet, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { P, EM } from '../../lib/emerald';

export default function ClaudeSlider({ value, min, max, step, onChange, accessibilityLabel }: {
  value: number; min: number; max: number; step: number; onChange: (v: number) => void; accessibilityLabel?: string;
}) {
  const [w, setW] = useState(0);
  const wRef = useRef(0);
  const pct = max > min ? Math.min(1, Math.max(0, (value - min) / (max - min))) : 0;

  const fromX = (x: number) => {
    const width = wRef.current || 1;
    const raw = min + (Math.min(width, Math.max(0, x)) / width) * (max - min);
    const snapped = Math.round(raw / step) * step;
    return Math.min(max, Math.max(min, Number(snapped.toFixed(4))));
  };

  const responder = useMemo(() => PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onMoveShouldSetPanResponder: () => true,
    onPanResponderTerminationRequest: () => false,
    onPanResponderGrant: (e: GestureResponderEvent) => onChange(fromX(e.nativeEvent.locationX)),
    onPanResponderMove: (e: GestureResponderEvent) => onChange(fromX(e.nativeEvent.locationX)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [min, max, step, onChange]);

  return (
    <View
      style={s.hit}
      onLayout={(e: LayoutChangeEvent) => { wRef.current = e.nativeEvent.layout.width; setW(e.nativeEvent.layout.width); }}
      accessibilityRole="adjustable"
      accessibilityLabel={accessibilityLabel}
      accessibilityValue={{ min, max, now: value }}
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      onAccessibilityAction={(e) => onChange(Math.min(max, Math.max(min, value + (e.nativeEvent.actionName === 'increment' ? step : -step))))}
      {...responder.panHandlers}
    >
      <View pointerEvents="none" style={s.track}>
        <LinearGradient colors={[EM[300], EM[600]]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={[s.fill, { width: `${pct * 100}%` }]} />
      </View>
      <View pointerEvents="none" style={[s.thumb, { left: Math.max(0, pct * w - 13) }]} />
    </View>
  );
}

const s = StyleSheet.create({
  hit: { height: 34, justifyContent: 'center', marginVertical: 4 },
  track: { height: 7, borderRadius: 7, backgroundColor: P.line, overflow: 'hidden' },
  fill: { height: 7, borderRadius: 7 },
  thumb: { position: 'absolute', width: 26, height: 26, borderRadius: 13, backgroundColor: '#fff', borderWidth: 3, borderColor: EM[600], shadowColor: '#2C4620', shadowOpacity: 0.2, shadowRadius: 5, shadowOffset: { width: 0, height: 2 }, elevation: 3 },
});
