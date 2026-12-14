import { motion } from 'motion/react';
import { EASE, useInstant } from '../../lib/motion';

/** Progress bar that fills from the left when it appears (600 ms, once). `percent` is clamped to 0–100. */
export function Bar({ percent, fillClass, delay = 0 }: { percent: number; fillClass: string; delay?: number }) {
  const instant = useInstant();
  const width = `${Math.max(0, Math.min(100, percent))}%`;
  return (
    <span className="perf__bar" aria-hidden="true">
      <motion.span
        className={`perf__fill ${fillClass}`}
        style={{ width, transformOrigin: 'left center' }}
        initial={instant ? false : { scaleX: 0 }}
        animate={{ scaleX: 1 }}
        transition={{ duration: 0.6, ease: EASE, delay }}
      />
    </span>
  );
}
