import { useEffect, useState } from 'react';
import { AccessibilityInfo } from 'react-native';

/** true when the person asked their phone / computer for less motion (we then skip the loops). */
export function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    let alive = true;
    AccessibilityInfo.isReduceMotionEnabled?.().then((v) => { if (alive) setReduced(Boolean(v)); }).catch(() => {});
    const sub: any = AccessibilityInfo.addEventListener?.('reduceMotionChanged', (v: boolean) => setReduced(Boolean(v)));
    return () => {
      alive = false;
      sub?.remove?.();
    };
  }, []);
  return reduced;
}