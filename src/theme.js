// Dark or light colors. The choice is remembered on this device; papertrail is dark until someone picks light.
import {useEffect, useState} from 'react';

const KEY = 'papertrail-theme';
const META = {dark: '#0a0c0b', light: '#ffffff'};

export function savedTheme() {
  try { const t = localStorage.getItem(KEY); if (t === 'dark' || t === 'light') return t; } catch { /* storage blocked */ }
  return 'dark';
}
export function applyTheme(theme) {
  document.documentElement.dataset.theme = theme;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', META[theme]);
}
/** [theme, toggle]: switching saves the choice and recolors the page at once. */
export function useTheme() {
  const [theme, setTheme] = useState(savedTheme);
  useEffect(() => { applyTheme(theme); }, [theme]);
  const toggle = () => setTheme(t => {
    const next = t === 'dark' ? 'light' : 'dark';
    try { localStorage.setItem(KEY, next); } catch { /* storage blocked */ }
    return next;
  });
  return [theme, toggle];
}
