/**
 * Theme manager — one implementation, every surface.
 *
 * Users pick one of three modes:
 *   - 'light'   — always light
 *   - 'dark'    — always dark
 *   - 'system'  — follows OS `prefers-color-scheme`
 *
 * We store the raw preference in localStorage under `customate-theme` and
 * apply the resolved value (`light` | `dark`) to <html> as the `.dark` class
 * + a `data-theme` attribute so CSS can target either. Every stylesheet
 * (theme.css, admin-experience.css, customer-experience.css,
 * studio-experience.css) keys its dark overrides off `html.dark …`.
 *
 * The initial resolve runs in a tiny inline script inside index.html so
 * there is no flash of light before React mounts.
 */

export type ThemePref = 'light' | 'dark' | 'system';
export type ThemeResolved = 'light' | 'dark';

const STORAGE_KEY = 'customate-theme';
const ATTR = 'data-theme';

function systemPrefersDark(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-color-scheme: dark)').matches
  );
}

export function getStoredPref(): ThemePref {
  if (typeof window === 'undefined') return 'system';
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw === 'light' || raw === 'dark' || raw === 'system') return raw;
  } catch {
    // SSR / storage disabled — fall through
  }
  return 'system';
}

export function resolveTheme(pref: ThemePref): ThemeResolved {
  if (pref === 'system') return systemPrefersDark() ? 'dark' : 'light';
  return pref;
}

export function applyTheme(resolved: ThemeResolved): void {
  if (typeof document === 'undefined') return;
  const html = document.documentElement;
  html.classList.toggle('dark', resolved === 'dark');
  html.setAttribute(ATTR, resolved);
  html.style.colorScheme = resolved;
}

export function setTheme(pref: ThemePref): ThemeResolved {
  try {
    window.localStorage.setItem(STORAGE_KEY, pref);
  } catch {
    // ignore
  }
  const resolved = resolveTheme(pref);
  applyTheme(resolved);
  window.dispatchEvent(new CustomEvent('customate-theme', { detail: { pref, resolved } }));
  return resolved;
}

/** Initialise once on boot. Safe to call multiple times. */
export function initTheme(): ThemeResolved {
  const pref = getStoredPref();
  const resolved = resolveTheme(pref);
  applyTheme(resolved);
  // Re-apply if the user has 'system' and their OS theme flips.
  if (typeof window !== 'undefined' && window.matchMedia) {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const listener = () => {
      if (getStoredPref() === 'system') applyTheme(resolveTheme('system'));
    };
    // addEventListener is the modern one; the fallback keeps older Safari happy.
    if (mq.addEventListener) mq.addEventListener('change', listener);
    else if ((mq as any).addListener) (mq as any).addListener(listener);
  }
  return resolved;
}

/** Cycle light → dark → system → light, returns the new preference. */
export function cycleTheme(): ThemePref {
  const cur = getStoredPref();
  const next: ThemePref = cur === 'light' ? 'dark' : cur === 'dark' ? 'system' : 'light';
  setTheme(next);
  return next;
}
