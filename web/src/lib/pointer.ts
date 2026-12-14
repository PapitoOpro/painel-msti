/**
 * Passes the cursor position to the nearest `[data-pointer]` element as `--spot-x`/`--spot-y` (same as the site).
 * One listener for the whole page, at most once per frame, only on devices with a mouse.
 */
export function installPointerTracker(): () => void {
  if (typeof window === 'undefined' || !window.matchMedia?.('(hover: hover)').matches) return () => undefined;

  let frame = 0;
  let last: PointerEvent | null = null;

  const update = (): void => {
    frame = 0;
    const target = last?.target;
    if (!(target instanceof Element) || !last) return;
    const el = target.closest<HTMLElement>('[data-pointer]');
    if (!el) return;
    const rect = el.getBoundingClientRect();
    el.style.setProperty('--spot-x', `${last.clientX - rect.left}px`);
    el.style.setProperty('--spot-y', `${last.clientY - rect.top}px`);
  };

  const onMove = (e: PointerEvent): void => {
    last = e;
    if (!frame) frame = requestAnimationFrame(update);
  };

  document.addEventListener('pointermove', onMove, { passive: true });
  return () => {
    document.removeEventListener('pointermove', onMove);
    cancelAnimationFrame(frame);
  };
}
