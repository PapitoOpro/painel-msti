import { MotionGlobalConfig, useReducedMotion } from 'motion/react';

/** Same curve as the site (site-msti): fast start, soft landing. */
export const EASE = [0.22, 1, 0.36, 1] as const;

/** True when nothing should animate: the user asked for reduced motion, or animations are globally off (tests). */
export function useInstant(): boolean {
  const reduce = useReducedMotion();
  return Boolean(reduce) || MotionGlobalConfig.skipAnimations === true;
}
