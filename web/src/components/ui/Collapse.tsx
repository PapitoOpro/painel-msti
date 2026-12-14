import { AnimatePresence, motion } from 'motion/react';
import type { ReactNode } from 'react';
import { EASE, useInstant } from '../../lib/motion';

/** Opens and closes its content by height (200 ms). With reduced motion it simply shows or hides. */
export function Collapse({ open, children, className }: { open: boolean; children: ReactNode; className?: string }) {
  const instant = useInstant();
  if (instant) return open ? <div className={className}>{children}</div> : null;
  return (
    <AnimatePresence initial={false}>
      {open && (
        <motion.div
          className={className}
          style={{ overflow: 'hidden' }}
          initial={{ height: 0, opacity: 0 }}
          animate={{ height: 'auto', opacity: 1 }}
          exit={{ height: 0, opacity: 0 }}
          transition={{ duration: 0.2, ease: EASE }}
        >
          {children}
        </motion.div>
      )}
    </AnimatePresence>
  );
}
