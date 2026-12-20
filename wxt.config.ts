import { defineConfig } from 'wxt';
import preact from '@preact/preset-vite';

// https://wxt.dev/api/config.html
export default defineConfig({
  srcDir: 'src',
  imports: false,
  manifestVersion: 3,
  vite: () => ({
    plugins: [preact()],
  }),
  manifest: ({ mode, browser }) => ({
    name: mode === 'development' ? 'Stella (dev)' : 'Stella',
    version: '0.1.0',
    description: 'Groups your tabs automatically, based on how you actually work.',
    // Safari has no tabGroups API: Stella keeps Safari groups itself (src/lib/strip/safari.ts).
    ...(browser === 'safari'
      ? { browser_specific_settings: { safari: { strict_min_version: '17.0' } } }
      : { minimum_chrome_version: '121' }),
    permissions: ['tabs', ...(browser === 'safari' ? [] : ['tabGroups']), 'storage', 'unlimitedStorage', 'alarms', 'scripting', 'activeTab'],
    // Needed to draw quick search, prompts and undo toasts on the page you are on,
    // and to check for unsaved form input before parking. Stella never sends data anywhere.
    host_permissions: ['<all_urls>'],
    action: { default_title: 'Stella' },
    commands: {
      'quick-search': {
        suggested_key: { default: 'Ctrl+Shift+K', mac: 'Command+Shift+K' },
        description: 'Quick search across tabs, parked groups and notes',
      },
      'sort-now': {
        suggested_key: { default: 'Ctrl+Shift+S', mac: 'Command+Shift+S' },
        description: 'Sort now (shows a preview first)',
      },
      // Chromium rejects Tab in extension shortcuts, so Ctrl+Tab is not possible. Alt+Q instead.
      'recent-tabs': {
        suggested_key: { default: 'Alt+Q', mac: 'Alt+Q' },
        description: 'Cycle recent tabs (press again to go further back)',
      },
    },
  }),
});
