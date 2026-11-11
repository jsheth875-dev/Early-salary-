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
  if (active === value) return;
  active = value;
  listeners.forEach((listener) => listener());
};

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

export const useDashboardAnimationsActive = (): boolean =>
  useSyncExternalStore(subscribe, () => active, () => active);