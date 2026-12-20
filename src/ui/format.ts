import type { GroupColor } from '../core/types';

export function plural(n: number, one: string, many = one + 's'): string {
  return `${n} ${n === 1 ? one : many}`;
}

export function timeAgo(at: number, now = Date.now()): string {
  if (!at) return 'never';
  const s = Math.max(0, Math.round((now - at) / 1000));
  if (s < 45) return 'just now';
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${plural(h, 'hour')} ago`;
  const d = Math.round(h / 24);
  if (d < 14) return `${plural(d, 'day')} ago`;
  return `${plural(Math.round(d / 7), 'week')} ago`;
}

/** "2 days", "5 hours": for parked groups. */
export function age(at: number, now = Date.now()): string {
  const m = Math.max(1, Math.round((now - at) / 60_000));
  if (m < 60) return plural(m, 'min', 'min');
  const h = Math.round(m / 60);
  if (h < 24) return plural(h, 'hour');
  return plural(Math.round(h / 24), 'day');
}

/** Group colours as CSS, muted per theme (tokens.css). */
export const DOT: Record<GroupColor, string> = {
  grey: 'var(--g-grey)',
  blue: 'var(--g-blue)',
  red: 'var(--g-red)',
  yellow: 'var(--g-yellow)',
  green: 'var(--g-green)',
  pink: 'var(--g-pink)',
  purple: 'var(--g-purple)',
  cyan: 'var(--g-cyan)',
  orange: 'var(--g-orange)',
};

/** The browser this build is for, as people call it. */
export const browserName = import.meta.env.BROWSER === 'safari' ? 'Safari' : 'Brave';

export const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);

/** Render a Chromium shortcut string the way the platform writes it. */
export function prettyShortcut(s: string): string {
  if (!s) return 'Not set';
  if (!isMac) return s.replace(/\+/g, '+');
  return s
    .replace(/Command|⌘/g, '⌘')
    .replace(/MacCtrl|Ctrl/g, '⌃')
    .replace(/Shift/g, '⇧')
    .replace(/Alt|Option/g, '⌥')
    .replace(/\+/g, '');
}

export function hostLabel(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}
