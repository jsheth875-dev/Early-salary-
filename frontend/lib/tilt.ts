import { Animated, Platform } from 'react-native';

/**
 * Phone tilt for the banner parallax (expo-sensors). One shared sensor subscription for all
 * banners; it only runs while at least one banner is on screen and animations are on.
 * tiltX / tiltY go from -1 to 1. On the website we use the mouse instead (see PromoBanner).
 */
export const tiltX = new Animated.Value(0);
export const tiltY = new Animated.Value(0);

let users = 0;
let sub: { remove: () => void } | null = null;

export async function startTilt(): Promise<void> {
  users += 1;
  if (Platform.OS === 'web' || sub) return;
  try {
    const { DeviceMotion } = await import('expo-sensors');
    if (!(await DeviceMotion.isAvailableAsync())) return;
    if (sub || users === 0) return;
    DeviceMotion.setUpdateInterval(100);
    // Smoothed (low-pass) and with a dead zone, so hand shake and touching the screen
    // never make the banners jitter. Only a real tilt moves them, slowly.
    let sx = 0;
    let sy = 0;
    let lastX = 0;
    let lastY = 0;
    sub = DeviceMotion.addListener((m: any) => {
      const r = m?.rotation;
      if (!r) return;
      // gamma = left/right tilt, beta = forward/back tilt (radians). ~30° = full effect.
      const x = Math.max(-1, Math.min(1, (r.gamma || 0) / 0.55));
      const y = Math.max(-1, Math.min(1, ((r.beta || 0) - 0.7) / 0.55));
      sx = sx * 0.88 + x * 0.12;
      sy = sy * 0.88 + y * 0.12;
      if (Math.abs(sx - lastX) < 0.04 && Math.abs(sy - lastY) < 0.04) return; // dead zone
      lastX = sx;
      lastY = sy;
      Animated.timing(tiltX, { toValue: sx, duration: 260, useNativeDriver: true }).start();
      Animated.timing(tiltY, { toValue: sy, duration: 260, useNativeDriver: true }).start();
    });
  } catch {
    // sensors not available: no parallax, everything else works
  }
}

export function stopTilt(): void {
  users = Math.max(0, users - 1);
  if (users === 0 && sub) {
    sub.remove();
    sub = null;
    tiltX.setValue(0);
    tiltY.setValue(0);
  }
}