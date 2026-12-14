import { motion } from 'motion/react';
import type { ReactNode } from 'react';
import { EASE, useInstant } from '../../lib/motion';

interface Props {
  children: ReactNode;
  /** Position in a group: each step waits 60 ms more, so a row of cards comes in one after the other. */
  index?: number;
  className?: string;
  as?: 'div' | 'section' | 'main' | 'header';
  'aria-label'?: string;
}

/** Comes in once when mounted (rises 12 px and fades in). Still when the user asks for reduced motion. */
export function Reveal({ children, index = 0, className, as = 'div', 'aria-label': ariaLabel }: Props) {
  const instant = useInstant();
  const Tag = motion[as];
  return (
    <Tag
      className={className}
      aria-label={ariaLabel}
      initial={instant ? false : { opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.45, ease: EASE, delay: index * 0.06 }}
    >
      {children}
    </Tag>
  );
}
