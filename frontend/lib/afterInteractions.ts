import { InteractionManager } from 'react-native';

/**
 * Like InteractionManager.runAfterInteractions, but never waits forever.
 *
 * Looping animations (Animated.loop) keep an "interaction" open the whole time
 * they run, so runAfterInteractions on its own can wait until the screen closes.
 * That stopped the SVG animations from starting and delayed saving the cache.
 * Here the task runs when the app is idle OR after `maxWaitMs`, whichever is first,
 * and only once.
 */
export const afterInteractions = (task: () => void, maxWaitMs = 800): { cancel: () => void } => {
  let done = false;
  const run = () => {
    if (done) return;
    done = true;
    clearTimeout(timer);
    handle.cancel();
    task();
  };
  const timer = setTimeout(run, maxWaitMs);
  const handle = InteractionManager.runAfterInteractions(run);
  return {
    cancel: () => {
      done = true;
      clearTimeout(timer);
      handle.cancel();
    },
  };
};