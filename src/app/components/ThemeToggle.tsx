import { useEffect, useState } from 'react';
import { Sun, Moon, Monitor } from 'lucide-react';
import {
  getStoredPref,
  setTheme,
  resolveTheme,
  type ThemePref,
  type ThemeResolved,
} from '../utils/theme';

/**
 * Theme toggle — a single compact button users click to cycle their
 * preference through light → dark → system. The icon always reflects the
 * resolved mode so people see what they're actually in, and a small badge
 * in the corner marks the system-follow state. Works for customers,
 * admins and production staff — this component lives in every shell.
 */
export function ThemeToggle({
  compact = false,
  className = '',
}: {
  compact?: boolean;
  className?: string;
}) {
  const [pref, setPref] = useState<ThemePref>(() => getStoredPref());
  const [resolved, setResolved] = useState<ThemeResolved>(() =>
    resolveTheme(getStoredPref()),
  );

  // Keep local state in sync with other tabs / other toggles on the page.
  useEffect(() => {
    const handler = (e: Event) => {
      const detail = (e as CustomEvent).detail as {
        pref: ThemePref;
        resolved: ThemeResolved;
      };
      if (detail) {
        setPref(detail.pref);
        setResolved(detail.resolved);
      }
    };
    window.addEventListener('customate-theme', handler as EventListener);
    return () =>
      window.removeEventListener('customate-theme', handler as EventListener);
  }, []);

  const cycle = () => {
    const next: ThemePref = pref === 'light' ? 'dark' : pref === 'dark' ? 'system' : 'light';
    const nextResolved = setTheme(next);
    setPref(next);
    setResolved(nextResolved);
  };

  const Icon = pref === 'system' ? Monitor : resolved === 'dark' ? Moon : Sun;
  const label = pref === 'system' ? `System (${resolved})` : resolved === 'dark' ? 'Dark' : 'Light';

  if (compact) {
    return (
      <button
        type="button"
        onClick={cycle}
        aria-label={`Theme: ${label}. Click to switch.`}
        title={`Theme: ${label}`}
        className={`inline-flex items-center justify-center w-9 h-9 rounded-full border border-slate-200 bg-white text-slate-700 shadow-sm hover:bg-slate-50 hover:text-slate-900 transition dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 ${className}`}
      >
        <Icon className="w-4 h-4" />
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={cycle}
      aria-label={`Theme: ${label}. Click to switch.`}
      title={`Theme: ${label}`}
      className={`inline-flex items-center gap-2 px-3 h-9 rounded-full border border-slate-200 bg-white text-xs font-bold text-slate-700 shadow-sm hover:bg-slate-50 hover:text-slate-900 transition dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 ${className}`}
    >
      <Icon className="w-4 h-4" />
      <span>{label}</span>
    </button>
  );
}
