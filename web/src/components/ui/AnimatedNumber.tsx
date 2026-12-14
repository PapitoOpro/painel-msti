import { animate } from 'motion/react';
import { useLayoutEffect, useRef, useState } from 'react';
import { EASE, useInstant } from '../../lib/motion';

/**
 * A live number: when the value changes it counts to the new one (400 ms) and lights up once.
 * First render and unchanged readings stay still; text values ("10 min", "—") just swap.
 */
export function AnimatedNumber({ value }: { value: number | string }) {
  const instant = useInstant();
  const prev = useRef(value);
  const [tween, setTween] = useState<number | null>(null);
  const [flash, setFlash] = useState(0);

  // Layout effect: the old number is back on screen before the browser paints the new one.
  useLayoutEffect(() => {
    const from = prev.current;
    prev.current = value;
    if (from === value) return;
    setFlash((n) => n + 1);
    if (instant || typeof from !== 'number' || typeof value !== 'number') return;
    setTween(from);
    const controls = animate(from, value, {
      duration: 0.4,
      ease: EASE,
      onUpdate: (v) => setTween(Math.round(v)),
      onComplete: () => setTween(null),
    });
    return () => {
      controls.stop();
      setTween(null);
    };
  }, [value, instant]);

  return (
    <span key={flash} className={flash > 0 && !instant ? 'num num--flash' : 'num'}>
      {tween ?? value}
    </span>
  );
}
