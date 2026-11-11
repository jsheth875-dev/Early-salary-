import React from 'react';
import { StyleSheet, View } from 'react-native';
import LottieView from 'lottie-react-native';

const financeSurfer = require('../assets/animations/finance-surfer.json');

type FinanceSurferAnimationProps = {
  size?: number;
  compact?: boolean;
};

export default function FinanceSurferAnimation({ size = 118, compact = false }: FinanceSurferAnimationProps) {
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
      <LottieView
        source={financeSurfer}
        autoPlay
        loop
        speed={0.9}
        resizeMode="contain"
        style={styles.animation}
      />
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
    shadowOpacity: 0.26,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 8 },
    elevation: 2,
  },
  animation: {
    width: '100%',
    height: '100%',
  },
});
