import { useEffect, useRef } from 'react';
import type { WootdeskData } from '../types';

export function titleFor(data: WootdeskData | null): string {
  if (!data) return 'Painel MSTI';
  const n = data.sla.overdue.length;
  return `${n ? `🔴 ${n} fora do prazo` : '🟢 Tudo no prazo'} · Painel MSTI`;
}

/** True when a conversation became overdue or an agent changed status since the previous reading. */
export function hasNewAlert(prev: WootdeskData | null, next: WootdeskData | null): boolean {
  if (!prev || !next) return false;
  const known = new Set(prev.sla.overdue.map((c) => c.id));
  if (next.sla.overdue.some((c) => !known.has(c.id))) return true;
  const lastTs = prev.statusEvents[0]?.ts;
  const newest = next.statusEvents[0]?.ts;
  return newest !== undefined && newest !== lastTs;
}

function beep(ctx: AudioContext): void {
  [0, 0.25].forEach((t) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.frequency.value = 880;
    gain.gain.value = 0.12;
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(ctx.currentTime + t);
    osc.stop(ctx.currentTime + t + 0.15);
  });
}

/** Updates the tab title and beeps on new alerts. Sound needs one click on the page (browser rule). */
export function useAlerts(data: WootdeskData | null, muted: boolean): void {
  const prev = useRef<WootdeskData | null>(null);
  const audio = useRef<AudioContext | null>(null);

  useEffect(() => {
    const unlock = (): void => {
      try {
        audio.current ??= new AudioContext();
        if (audio.current.state === 'suspended') void audio.current.resume();
      } catch {
        // no audio available
      }
    };
    document.addEventListener('click', unlock, true);
    return () => document.removeEventListener('click', unlock, true);
  }, []);

  useEffect(() => {
    document.title = titleFor(data);
    if (!muted && audio.current && hasNewAlert(prev.current, data)) beep(audio.current);
    prev.current = data;
  }, [data, muted]);
}
