/**
 * Drawn on the page you are on, only when Stella has something to show: quick search,
 * a working-set or rule suggestion, or an undo toast. Injected on demand by the background
 * worker, never on page load, and kept in a shadow root so page styles cannot reach it.
 */
import { render } from 'preact';
import { browser } from 'wxt/browser';
import { defineContentScript } from 'wxt/utils/define-content-script';
import type { PageMsg } from '../../lib/messages';
import searchCss from '../../ui/search.css?inline';
import tokensCss from '../../ui/tokens.css?inline';
import menuCss from '../../ui/menu.css?inline';
import { applyTheme } from '../../ui/theme';
import pageCss from './page.css?inline';
import { PageUi, bus } from './PageUi';

declare global {
  interface Window {
    __stellaUi?: boolean;
  }
}

export default defineContentScript({
  matches: ['<all_urls>'],
  registration: 'runtime',
  main() {
    if (window.__stellaUi) return;
    window.__stellaUi = true;

    const host = document.createElement('stella-ui');
    host.style.cssText = 'all:initial;position:fixed;inset:0;pointer-events:none;z-index:2147483647;';
    applyTheme(host);
    const root = host.attachShadow({ mode: 'open' });
    const style = document.createElement('style');
    style.textContent = tokensCss + menuCss + searchCss + pageCss;
    root.append(style);
    const mount = document.createElement('div');
    root.append(mount);
    (document.body ?? document.documentElement).append(host);
    render(<PageUi />, mount);

    browser.runtime.onMessage.addListener((raw: unknown, _s, reply) => {
      const msg = raw as PageMsg;
      if (msg?.type === 'ui:ping') {
        reply(true);
        return true;
      }
      if (typeof msg?.type === 'string' && msg.type.startsWith('ui:')) {
        if (!host.isConnected) (document.body ?? document.documentElement).append(host);
        bus.emit(msg);
        reply(true);
        return true;
      }
      return false;
    });
  },
});
