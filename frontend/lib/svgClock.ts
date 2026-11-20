import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { afterInteractions } from './afterInteractions';

/**
 * Frame clock for SVG character animations (dashboard running man, car banner).
 *
 * Why: those scenes used Animated values on react-native-svg `x`, `y`, `rotation`
 * props. Animated pushes such updates straight to the native view, and on
 * Android/iOS react-native-svg then loses the group's position when its rotation
 * changes, so limbs and the rupee note jumped to wrong places (works only on web).
 *
 * Now the scene re-renders normally from a clock (default 30 fps), so every
 * frame goes through react-native-svg's regular prop handling and looks the same
 * on web, Android and iOS. The clock only ticks while `active` is true.
 */
export const useAnimationClock = (active: boolean, fps = 24): number => {
  const [elapsed, setElapsed] = useState(0);
  const elapsedRef = useRef(0);
  // Start only after the screen has finished opening and loading its data, so the
  // animations never compete with the first draw (that made them look slow / jerky).
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const task = afterInteractions(() => {
      timer = setTimeout(() => setReady(true), 350);
    });
    return () => {
      task.cancel();
      if (timer) clearTimeout(timer);
    };
  }, []);

  useEffect(() => {
    if (!active || !ready) return;
    const startedAt = Date.now() - elapsedRef.current; // resume where it paused
    const frameMs = 1000 / fps;
    let lastPaint = 0;
    let raf = 0;
    const frame = () => {
      const now = Date.now();
      if (now - lastPaint >= frameMs) {
        lastPaint = now;
        elapsedRef.current = now - startedAt;
        setElapsed(elapsedRef.current);
      }
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [active, ready, fps]);

  return elapsed;
};

/** Position 0..1 inside a repeating cycle of `duration` ms (like Animated.loop of a 0→1 timing). */
export const cycleAt = (ms: number, duration: number): number => (ms % duration) / duration;

/** 0→1→0 back-and-forth with sine easing, each half lasting `halfMs` (like useSvgLoop). */
export const pingPong = (ms: number, halfMs: number): number => {
  const phase = (ms % (2 * halfMs)) / halfMs; // 0..2
  const linear = phase <= 1 ? phase : 2 - phase;
  return (1 - Math.cos(Math.PI * linear)) / 2;
};

/** Same maths as Animated.Value.interpolate with clamping. */
export const lerp = (value: number, input: number[], output: number[]): number => {
  if (value <= input[0]) return output[0];
  for (let i = 1; i < input.length; i++) {
    if (value <= input[i]) {
      const span = input[i] - input[i - 1];
      const t = span === 0 ? 1 : (value - input[i - 1]) / span;
      return output[i - 1] + (output[i] - output[i - 1]) * t;
    }
  }
  return output[output.length - 1];
};


/**
 * True only while this screen is the one on display AND the app is open.
 * Animations use it so they stop completely when you leave the screen or the app
 * (they used to keep running in the background and slow everything down).
 */
export const useScreenActive = (): boolean => {
  const [focused, setFocused] = useState(false);
  const [appActive, setAppActive] = useState(AppState.currentState === 'active');
  useFocusEffect(
    useCallback(() => {
      setFocused(true);
      return () => setFocused(false);
    }, []),
  );
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => setAppActive(state === 'active'));
    return () => sub.remove();
  }, []);
  return focused && appActive;
};


/**
 * One SVG `transform` string for a group: move by (x, y), then rotate / scale around
 * (originX, originY). Same result as react-native-svg's x / y / rotation / scale / origin
 * props on Android and iOS, but those shorthand props are ignored by the web version
 * (localhost and the Vercel site), which made the scenes stand still there.
 * A plain transform string works the same on web, Android and iOS.
 */
export const svgT = ({
  x = 0, y = 0, rotation = 0, scale = 1, originX = 0, originY = 0,
}: { x?: number; y?: number; rotation?: number; scale?: number; originX?: number; originY?: number }): string => {
  const f = (n: number) => (Number.isFinite(n) ? Math.round(n * 1000) / 1000 : 0);
  const parts = [`translate(${f(x)} ${f(y)})`];
  if (rotation || scale !== 1) {
    parts.push(`translate(${f(originX)} ${f(originY)})`);
    if (rotation) parts.push(`rotate(${f(rotation)})`);
    if (scale !== 1) parts.push(`scale(${f(scale)})`);
    parts.push(`translate(${f(-originX)} ${f(-originY)})`);
  }
  return parts.join(' ');
};