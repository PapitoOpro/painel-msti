import { ChevronDown } from 'lucide-react';
import { AnimatedNumber } from './ui/AnimatedNumber';

interface StatProps {
  label: string;
  value: string | number;
  /** When given, the number becomes a button (e.g. to list what is behind it). */
  onClick?: () => void;
  pressed?: boolean;
}

export function Stat({ label, value, onClick, pressed }: StatProps) {
  const body = (
    <>
      <span className="stat__value">
        <AnimatedNumber value={value} />
      </span>
      <span className="stat__label">
        {label}
        {onClick && <ChevronDown className="stat__chev" size={14} aria-hidden="true" />}
      </span>
    </>
  );
  if (!onClick) return <div className="stat">{body}</div>;
  return (
    <button type="button" className="stat stat--button" aria-pressed={pressed ?? false} title="Ver lista" onClick={onClick}>
      {body}
    </button>
  );
}
