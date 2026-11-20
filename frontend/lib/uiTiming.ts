/**
 * Decorative "journey" screens (rotating captions, auto-advance after a pause)
 * used to make users wait 2–3 seconds on purpose.
 *
 * Every such pause goes through uiDelay(), so the whole app's pacing is set
 * in ONE place:
 *   UI_DELAY_SCALE = 1    -> original design timing
 *   UI_DELAY_SCALE = 0.15 -> very short pauses, just enough to read (current setting)
 *   UI_DELAY_SCALE = 0    -> no artificial waiting at all
 *
 * Real network requests are NOT slowed down by this; screens start their API
 * calls immediately and only use uiDelay for the animation.
 */
export const UI_DELAY_SCALE = 0.15;

export const uiDelay = (ms: number): number => Math.max(0, Math.round(ms * UI_DELAY_SCALE));