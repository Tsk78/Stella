/**
 * Light, dark or follow the system (Settings.theme). Sets data-theme on the element given,
 * which tokens.css reads, and follows changes made in settings while the page is open.
 */
import { browser } from 'wxt/browser';
import type { Settings } from '../core/types';

function set(el: HTMLElement, theme: Settings['theme'] | undefined) {
  if (theme === 'light' || theme === 'dark') el.setAttribute('data-theme', theme);
  else el.removeAttribute('data-theme');
}

export function applyTheme(el: HTMLElement = document.documentElement): void {
  void browser.storage.local.get('global').then(({ global }) => set(el, (global as { settings?: Settings } | undefined)?.settings?.theme));
  browser.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes.global) set(el, (changes.global.newValue as { settings?: Settings } | undefined)?.settings?.theme);
  });
}
