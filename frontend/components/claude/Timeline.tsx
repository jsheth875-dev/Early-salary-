/** Animated approval timeline (V2): steps fill in one after another. */
import React, { useEffect, useRef } from 'react';
import { Animated, Easing, Platform, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useReducedMotion } from '../../lib/reducedMotion';
import { dateTime, P, EM } from '../../lib/emerald';
import { FONT } from '../../lib/fonts';

export type Step = { key: string; title: string; status: 'done' | 'current' | 'pending' | 'failed' | 'skipped'; at?: string; by?: string; note?: string };

const ICON = { done: 'checkmark', failed: 'close', current: 'ellipsis-horizontal', pending: 'ellipse-outline', skipped: 'remove' } as const;

export default function Timeline({ steps }: { steps: Step[] }) {
  return <View>{steps.map((st, i) => <Row key={st.key} step={st} index={i} last={i === steps.length - 1} />)}</View>;
}

function Row({ step, index, last }: { step: Step; index: number; last: boolean }) {
  const reduced = useReducedMotion();
  const v = useRef(new Animated.Value(reduced ? 1 : 0)).current;
  const pulse = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (reduced) return undefined;
    Animated.timing(v, { toValue: 1, duration: 380, delay: 120 + index * 160, easing: Easing.out(Easing.cubic), useNativeDriver: Platform.OS !== 'web' }).start();
    if (step.status !== 'current') return undefined;
    const loop = Animated.loop(Animated.timing(pulse, { toValue: 1, duration: 1500, useNativeDriver: Platform.OS !== 'web' }));
    loop.start();
    return () => loop.stop();
  }, [index, pulse, reduced, step.status, v]);

  const color = step.status === 'done' ? EM[700] : step.status === 'failed' ? P.danger : step.status === 'current' ? P.warn : P.inkFaint;
  const bg = step.status === 'done' ? EM[100] : step.status === 'failed' ? P.dangerBg : step.status === 'current' ? P.warnBg : P.line;
  return (
    <Animated.View style={[s.row, { opacity: v, transform: [{ translateX: v.interpolate({ inputRange: [0, 1], outputRange: [-10, 0] }) }] }]}>
      <View style={s.rail}>
        <View>
          {step.status === 'current' && !reduced ? (
            <Animated.View style={[s.dot, { position: 'absolute', backgroundColor: bg, opacity: pulse.interpolate({ inputRange: [0, 1], outputRange: [0.8, 0] }), transform: [{ scale: pulse.interpolate({ inputRange: [0, 1], outputRange: [1, 1.9] }) }] }]} />
          ) : null}
          <View style={[s.dot, { backgroundColor: bg }]}><Ionicons name={ICON[step.status]} size={13} color={color} /></View>
        </View>
        {!last ? <View style={[s.line, { backgroundColor: step.status === 'done' ? EM[300] : P.line }]} /> : null}
      </View>
      <View style={{ flex: 1, paddingBottom: last ? 0 : 18 }}>
        <Text style={[s.title, step.status === 'pending' && { color: P.inkFaint }]}>{step.title}</Text>
        <Text style={s.meta}>
          {step.status === 'current' ? 'In progress' : step.status === 'skipped' ? 'Skipped' : step.status === 'pending' ? 'Waiting' : dateTime(step.at)}
          {step.by ? ` · ${step.by}` : ''}
        </Text>
        {step.note ? <Text style={s.note}>“{step.note}”</Text> : null}
      </View>
    </Animated.View>
  );
}

const s = StyleSheet.create({
  row: { flexDirection: 'row', gap: 12 },
  rail: { alignItems: 'center', width: 28 },
  dot: { width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  line: { width: 2, flex: 1, marginVertical: 2, borderRadius: 1 },
  title: { fontFamily: FONT.bold, fontSize: 14, fontWeight: 'normal', color: P.ink, marginTop: 4 },
  meta: { fontFamily: FONT.regular, fontSize: 11.5, color: P.inkDim, marginTop: 2 },
  note: { fontFamily: FONT.regular, fontSize: 12, color: P.ink, marginTop: 6, backgroundColor: P.cardSoft, padding: 8, borderRadius: 10, fontStyle: 'italic' },
});
