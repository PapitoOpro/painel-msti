import { useCallback, useEffect, useState } from 'react';

export type Theme = 'dark' | 'light';

export const storedTheme = (): Theme => (localStorage.getItem('theme') === 'light' ? 'light' : 'dark');

/** Theme of the whole technical area, kept in localStorage so every page opens with the last choice. */
export function useTheme(): { theme: Theme; toggle: () => void } {
  const [theme, setTheme] = useState<Theme>(storedTheme);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem('theme', theme);
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme === 'dark' ? '#0f0a1f' : '#f5f3fa');
  }, [theme]);

  const toggle = useCallback(() => setTheme((t) => (t === 'dark' ? 'light' : 'dark')), []);
  return { theme, toggle };
}
