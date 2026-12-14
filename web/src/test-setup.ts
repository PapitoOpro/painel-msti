import { MotionGlobalConfig } from 'motion/react';

// Animations are visual only: tests read the final state right away.
MotionGlobalConfig.skipAnimations = true;

// jsdom has no matchMedia; Motion reads it to honor prefers-reduced-motion.
if (!window.matchMedia) {
  window.matchMedia = ((query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    addListener: () => undefined,
    removeListener: () => undefined,
    dispatchEvent: () => false,
  })) as typeof window.matchMedia;
}
