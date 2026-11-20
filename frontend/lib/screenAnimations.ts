import { useSyncExternalStore } from 'react';

/**
 * The dashboard stays mounted in the background when another screen is opened
 * (expo-router stack). Its decorative animations used to keep running there,
 * stealing the JS thread from whatever screen the user was actually on.
 *
 * Dashboard flips this flag on focus / blur; every decorative loop reads it and
 * stops while the dashboard is not visible.
 */
let active = true;
const listeners = new Set<() => void>();

export const setDashboardAnimationsActive = (value: boolean) => {
  // Focus / blur of the dashboard. Combined with the scroll pause below.
  setDashboardVisible(value);
};

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

export const useDashboardAnimationsActive = (): boolean =>
  useSyncExternalStore(subscribe, () => active, () => active);

/**
 * Pause the decorative animations while the user is scrolling, so every bit of the phone's
 * attention goes to moving the page (the animations redraw on each frame and made scrolling
 * stutter on slower phones). They continue as soon as the page stops.
 */
let scrolling = false;
let visible = true;
let endTimer: ReturnType<typeof setTimeout> | null = null;
const apply = () => setDashboardAnimationsActiveInternal(visible && !scrolling);

// keep the public focus/blur switch working together with the scroll pause
const setDashboardAnimationsActiveInternal = (value: boolean) => {
  if (active === value) return;
  active = value;
  listeners.forEach((listener) => listener());
};

export const setDashboardVisible = (value: boolean) => {
  visible = value;
  apply();
};

export const scrollStarted = () => {
  if (endTimer) clearTimeout(endTimer);
  // Safety net: if the phone never reports that scrolling stopped, resume anyway.
  endTimer = setTimeout(() => {
    endTimer = null;
    scrolling = false;
    apply();
  }, 2000);
  if (!scrolling) {
    scrolling = true;
    apply();
  }
};

export const scrollEnded = (delayMs = 250) => {
  if (endTimer) clearTimeout(endTimer);
  endTimer = setTimeout(() => {
    endTimer = null;
    scrolling = false;
    apply();
  }, delayMs);
};