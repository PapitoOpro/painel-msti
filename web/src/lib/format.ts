const TZ = 'America/Sao_Paulo';

/** 45 s · 5 min · 1h 05 */
export function formatDuration(seconds: number): string {
  if (seconds < 60) return `${seconds} s`;
  const min = Math.floor(seconds / 60);
  if (min < 60) return `${min} min`;
  return `${Math.floor(min / 60)}h ${String(min % 60).padStart(2, '0')}`;
}

/** Waiting time in minutes: 48 min · 11h 40. */
export const formatMinutes = (min: number): string => (min < 60 ? `${min} min` : formatDuration(min * 60));

/** 11/12 04:58 (São Paulo), without year or seconds. */
export function shortDateTime(iso: string): string {
  const d = new Date(iso);
  const day = d.toLocaleDateString('pt-BR', { timeZone: TZ, day: '2-digit', month: '2-digit' });
  const time = d.toLocaleTimeString('pt-BR', { timeZone: TZ, hour: '2-digit', minute: '2-digit' });
  return `${day} ${time}`;
}
