/**
 * v0.5.7 theme: 'system' (default, follows prefers-color-scheme), 'light' or 'dark'.
 * The manual choice is remembered in this browser (localStorage "mz-theme").
 */
export const THEME_KEY = 'mz-theme';
export const THEME_MODES = ['system', 'light', 'dark'];

export function normalizeThemeMode(v) {
  return THEME_MODES.includes(v) ? v : 'system';
}

export function loadThemeMode(storage = globalThis.localStorage) {
  try {
    return normalizeThemeMode(storage?.getItem(THEME_KEY));
  } catch {
    return 'system';
  }
}

export function saveThemeMode(mode, storage = globalThis.localStorage) {
  try {
    if (mode === 'system') storage?.removeItem(THEME_KEY);
    else storage?.setItem(THEME_KEY, mode);
  } catch {
    /* ignore */
  }
}

/** Resolve the mode to the theme actually shown. */
export function resolveTheme(mode, systemDark) {
  if (mode === 'dark') return 'dark';
  if (mode === 'light') return 'light';
  return systemDark ? 'dark' : 'light';
}

export function nextThemeMode(mode) {
  return THEME_MODES[(THEME_MODES.indexOf(normalizeThemeMode(mode)) + 1) % THEME_MODES.length];
}

export function mountTheme({ button, root = document.documentElement } = {}) {
  const mq = globalThis.matchMedia ? globalThis.matchMedia('(prefers-color-scheme: dark)') : null;
  let mode = loadThemeMode();

  function apply() {
    const theme = resolveTheme(mode, !!mq?.matches);
    root.setAttribute('data-mz-theme', theme);
    root.style.colorScheme = theme;
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', theme === 'dark' ? '#151516' : '#f5f4f0');
    if (button) {
      const label = mode === 'system' ? `Auto (${theme})` : mode === 'dark' ? 'Dark' : 'Light';
      button.dataset.themeMode = mode;
      const text = button.querySelector('.mz-theme-label');
      if (text) text.textContent = label;
      button.setAttribute('aria-label', `Theme: ${label}. Tap to change.`);
      button.title = `Theme: ${label}. Tap to switch Auto → Light → Dark.`;
    }
  }

  button?.addEventListener('click', () => {
    mode = nextThemeMode(mode);
    saveThemeMode(mode);
    apply();
  });
  mq?.addEventListener?.('change', apply);
  apply();
  return { getMode: () => mode, apply };
}
