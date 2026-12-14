import { X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useId, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { EASE, useInstant } from '../../lib/motion';

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

interface PanelProps {
  title: string;
  onClose: () => void;
  children: ReactNode;
  placement: 'side' | 'center';
  /** Role of the box: an alert dialog for confirmations that must be answered. */
  role: 'dialog' | 'alertdialog';
}

/** Modal box: Esc and the backdrop close it, Tab stays inside, focus goes back where it was on close. */
function Panel({ title, onClose, children, placement, role }: PanelProps) {
  const instant = useInstant();
  const box = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const close = useRef(onClose);
  close.current = onClose;

  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    const el = box.current;
    (el?.querySelector<HTMLElement>('[data-autofocus]') ?? el?.querySelector<HTMLElement>(FOCUSABLE))?.focus();

    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        close.current();
        return;
      }
      if (e.key !== 'Tab' || !el) return;
      const items = Array.from(el.querySelectorAll<HTMLElement>(FOCUSABLE));
      if (items.length === 0) return;
      const first = items[0]!;
      const last = items[items.length - 1]!;
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = overflow;
      before?.focus?.();
    };
  }, []);

  const side = placement === 'side';
  const enter = instant ? false : side ? { x: 48, opacity: 0 } : { y: 10, scale: 0.98, opacity: 0 };
  const exit = instant ? undefined : side ? { x: 48, opacity: 0 } : { y: 6, scale: 0.98, opacity: 0 };

  return (
    <div className={`overlay overlay--${placement}`}>
      <motion.div
        className="overlay__backdrop"
        aria-hidden="true"
        onClick={onClose}
        initial={instant ? false : { opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={instant ? undefined : { opacity: 0 }}
        transition={{ duration: 0.2 }}
      />
      <motion.div
        ref={box}
        className={`overlay__box overlay__box--${placement}`}
        role={role}
        aria-modal="true"
        aria-labelledby={titleId}
        initial={enter}
        animate={{ x: 0, y: 0, scale: 1, opacity: 1 }}
        exit={exit}
        transition={{ duration: 0.24, ease: EASE }}
      >
        <header className="overlay__head">
          <h2 id={titleId}>{title}</h2>
          {side && (
            <button type="button" className="icon-btn" aria-label="Fechar" onClick={onClose}>
              <X size={18} aria-hidden="true" />
            </button>
          )}
        </header>
        <div className="overlay__body">{children}</div>
      </motion.div>
    </div>
  );
}

interface OverlayProps extends Omit<PanelProps, 'role' | 'placement'> {
  open: boolean;
}

/** Side panel that slides in from the right (details and forms). */
export function Drawer({ open, ...props }: OverlayProps) {
  return createPortal(<AnimatePresence>{open && <Panel key="drawer" placement="side" role="dialog" {...props} />}</AnimatePresence>, document.body);
}

interface ConfirmProps {
  open: boolean;
  title: string;
  message: ReactNode;
  confirmLabel: string;
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

/** Centered confirmation for actions that cannot be undone. Cancel gets the focus, so Enter never confirms by accident. */
export function Confirm({ open, title, message, confirmLabel, busy, onConfirm, onCancel }: ConfirmProps) {
  return createPortal(
    <AnimatePresence>
      {open && (
        <Panel key="confirm" placement="center" role="alertdialog" title={title} onClose={onCancel}>
          <p className="overlay__message">{message}</p>
          <div className="overlay__actions">
            <button type="button" data-autofocus onClick={onCancel}>
              Cancelar
            </button>
            <button type="button" className="btn btn--danger" disabled={busy} onClick={onConfirm}>
              {confirmLabel}
            </button>
          </div>
        </Panel>
      )}
    </AnimatePresence>,
    document.body,
  );
}
