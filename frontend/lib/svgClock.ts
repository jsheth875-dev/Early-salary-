import { useEffect, useRef, useState } from 'react';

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
export const useAnimationClock = (active: boolean, fps = 30): number => {
  const [elapsed, setElapsed] = useState(0);
  const elapsedRef = useRef(0);

  useEffect(() => {
    if (!active) return;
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
  }, [active, fps]);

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