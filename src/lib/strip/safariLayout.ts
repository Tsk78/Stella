/**
 * Showing Stella's groups in Safari's own tab bar, which extensions can't put groups in.
 * Three settings (Settings.safariLayout, Settings.safariTitleMarks):
 *
 * - together: each group's tabs sit side by side in their window.
 * - windows: each group gets a window of its own.
 * - title marks: grouped tabs show "🟢 Group · page title". The page's own title comes back
 *   when the tab leaves the group or the setting is turned off.
 *
 * The tab you are looking at is never moved. It joins its group once you leave it.
 */
import { browser } from 'wxt/browser';
import { planTogether, titleMark, type VGroup } from '../../core/virtualGroups';
import { isInternal } from '../../core/url';
import type { Settings } from '../../core/types';

/** Gather a group's tabs in its window. */
export async function arrangeTogether(g: VGroup): Promise<void> {
  const ids = new Set(g.members.map((m) => m.tabId));
  const windowTabs = (await browser.tabs.query({ windowId: g.windowId })).filter((t) => t.id != null);
  const moves = planTogether(
    windowTabs.map((t) => ({ id: t.id!, index: t.index, active: t.active, pinned: t.pinned })),
    ids,
  );
  for (const m of moves) await browser.tabs.move(m.tabId, { index: m.index }).catch(() => undefined);
}

/**
 * Move a group's tabs into the group's own window, making one if needed.
 * Returns the window the group now lives in.
 */
export async function arrangeInWindow(g: VGroup): Promise<number | undefined> {
  const tabs = (await Promise.all(g.members.map((m) => browser.tabs.get(m.tabId).catch(() => null)))).filter(
    (t): t is NonNullable<typeof t> => !!t && t.id != null,
  );
  const movable = tabs.filter((t) => !t.active && !t.pinned);
  let win: Awaited<ReturnType<typeof newWindowWith>> | undefined = g.ownWindow != null ? await browser.windows.get(g.ownWindow, { populate: true }).catch(() => null) : null;
  if (!win) {
    // A window that holds only this group's tabs already counts as its own.
    for (const wid of new Set(tabs.map((t) => t.windowId))) {
      const w = await browser.windows.get(wid, { populate: true }).catch(() => null);
      if (w && w.tabs?.length && w.tabs.every((t) => t.id != null && g.members.some((m) => m.tabId === t.id))) {
        win = w;
        break;
      }
    }
  }
  if (!win) {
    const first = movable[0];
    if (!first) return g.ownWindow;
    win = await newWindowWith(first.id!);
    if (!win) return g.ownWindow;
  }
  const rest = movable.filter((t) => t.windowId !== win!.id);
  if (rest.length) await browser.tabs.move(rest.map((t) => t.id!), { windowId: win.id!, index: -1 }).catch(() => undefined);
  return win.id;
}

async function newWindowWith(tabId: number) {
  try {
    // Safari 27 accepts tabId here. Earlier versions fall through to the catch.
    return await browser.windows.create({ tabId, focused: false });
  } catch {
    const w = await browser.windows.create({ focused: false }).catch(() => null);
    if (!w?.id) return null;
    const blank = w.tabs?.[0]?.id;
    await browser.tabs.move(tabId, { windowId: w.id, index: -1 }).catch(() => undefined);
    if (blank != null) await browser.tabs.remove(blank).catch(() => undefined);
    return w;
  }
}

/**
 * Set or clear the mark on one tab's title. The page keeps its own title underneath, and a
 * watcher puts the mark back when the page changes its title (an unread count, say).
 */
export async function setMark(tabId: number, prefix: string): Promise<void> {
  const tab = await browser.tabs.get(tabId).catch(() => null);
  if (!tab || isInternal(tab.url ?? '')) return;
  await browser.scripting
    .executeScript({
      target: { tabId },
      args: [prefix],
      func: (p: string) => {
        const w = window as unknown as { __stellaMark?: { prefix: string; obs?: MutationObserver } };
        const st = (w.__stellaMark ??= { prefix: '' });
        const base = st.prefix && document.title.startsWith(st.prefix) ? document.title.slice(st.prefix.length) : document.title;
        st.obs?.disconnect();
        st.obs = undefined;
        st.prefix = p;
        document.title = p + base;
        if (!p) return;
        const el = document.querySelector('title');
        if (!el) return;
        st.obs = new MutationObserver(() => {
          if (!document.title.startsWith(st.prefix)) document.title = st.prefix + document.title;
        });
        st.obs.observe(el, { childList: true, characterData: true, subtree: true });
      },
    })
    .catch(() => undefined);
}

export function markFor(g: VGroup | undefined, settings: Settings): string {
  return g && settings.safariTitleMarks ? titleMark(g.color, g.title) : '';
}
