import React from 'react';
import { Animated, Easing, StyleSheet, View } from 'react-native';

type FinanceSurferAnimationProps = {
  size?: number;
  compact?: boolean;
};

export default function FinanceSurferAnimation({ size = 118, compact = false }: FinanceSurferAnimationProps) {
  const drift = React.useMemo(() => new Animated.Value(0), []);

  React.useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(drift, {
          toValue: 1,
          duration: 1800,
          easing: Easing.inOut(Easing.quad),
          useNativeDriver: false,
        }),
        Animated.timing(drift, {
          toValue: 0,
          duration: 1800,
          easing: Easing.inOut(Easing.quad),
          useNativeDriver: false,
        }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [drift]);

  const translateY = drift.interpolate({
    inputRange: [0, 1],
    outputRange: [0, -8],
  });
  const translateX = drift.interpolate({
    inputRange: [0, 1],
    outputRange: [-5, 5],
  });

  return (
    <View
      pointerEvents="none"
      style={[
        styles.wrap,
        compact && styles.compactWrap,
        {
          width: size,
          height: Math.round(size * 0.72),
          borderRadius: Math.round(size * 0.18),
        },
      ]}
    >
      <View style={styles.glow} />
      <Animated.View style={[styles.board, { transform: [{ translateX }, { translateY }] }]}>
        <View style={styles.coin} />
        <View style={styles.personHead} />
        <View style={styles.personBody} />
        <View style={styles.waveOne} />
        <View style={styles.waveTwo} />
        <View style={styles.card} />
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'visible',
  },
  compactWrap: {
    opacity: 0.96,
  },
  glow: {
    position: 'absolute',
    left: 10,
    right: 10,
    bottom: 2,
    height: 24,
    borderRadius: 999,
    backgroundColor: 'rgba(37, 99, 235, 0.16)',
    shadowColor: '#14b8a6',
    shadowOpacity: 0.22,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 8 },
  },
  board: {
    width: '84%',
    height: '70%',
    alignItems: 'center',
    justifyContent: 'center',
  },
  coin: {
    position: 'absolute',
    right: '18%',
    top: '2%',
    width: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: '#facc15',
    borderWidth: 2,
    borderColor: '#fef3c7',
  },
  personHead: {
    position: 'absolute',
    top: '17%',
    width: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: '#0f172a',
  },
  personBody: {
    position: 'absolute',
    top: '38%',
    width: 42,
    height: 28,
    borderRadius: 14,
    backgroundColor: '#2563eb',
    transform: [{ rotate: '-8deg' }],
  },
  waveOne: {
    position: 'absolute',
    bottom: '18%',
    width: '82%',
    height: 16,
    borderRadius: 999,
    backgroundColor: '#38bdf8',
    transform: [{ rotate: '-7deg' }],
  },
  waveTwo: {
    position: 'absolute',
    bottom: '7%',
    width: '70%',
    height: 12,
    borderRadius: 999,
    backgroundColor: '#14b8a6',
    transform: [{ rotate: '5deg' }],
  },
  card: {
    position: 'absolute',
    left: '8%',
    top: '22%',
    width: 26,
    height: 18,
    borderRadius: 4,
    backgroundColor: '#dbeafe',
    borderWidth: 1,
    borderColor: '#93c5fd',
    transform: [{ rotate: '12deg' }],
  },
});
