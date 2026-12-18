export type ThemePreference = 'light' | 'dark' | 'auto';

const KEY = 'mt_theme';
const media = typeof window !== 'undefined' ? window.matchMedia('(prefers-color-scheme: dark)') : null;

export const getThemePreference = (): ThemePreference => (localStorage.getItem(KEY) as ThemePreference) ?? 'auto';

export function applyTheme(pref: ThemePreference) {
  const dark = pref === 'dark' || (pref === 'auto' && media?.matches);
  document.documentElement.dataset.bsTheme = dark ? 'dark' : 'light';
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#0f172a' : '#2563EB');
}

export function setThemePreference(pref: ThemePreference) {
  localStorage.setItem(KEY, pref);
  applyTheme(pref);
}

media?.addEventListener('change', () => applyTheme(getThemePreference()));
