import { motion, useMotionValue, useReducedMotion, useSpring, useTransform } from 'motion/react';
import { useEffect } from 'react';

/**
 * Login backdrop: slow aurora plus a perspective grid. Both follow the cursor with a soft spring.
 * Decorative only (aria-hidden); motion is off when the user asks the system to reduce it.
 */
export function Backdrop() {
  const reduce = useReducedMotion();
  const px = useMotionValue(0);
  const py = useMotionValue(0);
  const sx = useSpring(px, { stiffness: 40, damping: 22 });
  const sy = useSpring(py, { stiffness: 40, damping: 22 });

  const auroraX = useTransform(sx, (v) => v * 48);
  const auroraY = useTransform(sy, (v) => v * 32);
  const gridX = useTransform(sx, (v) => v * -24);

  useEffect(() => {
    if (reduce) return;
    const onMove = (e: PointerEvent): void => {
      px.set(e.clientX / window.innerWidth - 0.5);
      py.set(e.clientY / window.innerHeight - 0.5);
    };
    window.addEventListener('pointermove', onMove, { passive: true });
    return () => window.removeEventListener('pointermove', onMove);
  }, [reduce, px, py]);

  return (
    <div className="backdrop" aria-hidden="true">
      <motion.div className="aurora" style={reduce ? undefined : { x: auroraX, y: auroraY }}>
        <span className="aurora__blob aurora__blob--a" />
        <span className="aurora__blob aurora__blob--b" />
        <span className="aurora__blob aurora__blob--c" />
      </motion.div>
      <div className="floor">
        <motion.div className="floor__grid" style={reduce ? undefined : { x: gridX }} />
      </div>
      <div className="backdrop__vignette" />
    </div>
  );
}
