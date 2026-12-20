/**
 * Safari tab strip. Safari gives extensions no tab groups API and no tabs.discard (WebKit bug
 * 265970, still open in Safari 27.3). So:
 *
 * - Groups live in Stella's own storage and show only in Stella's UI.
 * - Parking closes a group's tabs and keeps their URLs. Waking reopens them.
 * - Tab ids change when Safari restarts, so each member also keeps its URL, and groups are
 *   matched back to the reopened tabs by URL on startup.
 * - Safari tabs carry no lastAccessed, so Stella records when each tab was last in view.
 */
import { browser } from 'wxt/browser';
import type { GroupLite, TabLite } from '../../core/types';
import { NO_GROUP } from '../../core/types';
import { addMembers, reconcile, removeMembers, stripMark, type VGroup, type VState } from '../../core/virtualGroups';
import { getGlobal } from '../state';
import { arrangeInWindow, arrangeTogether, markFor, setMark } from './safariLayout';
import { isInternal } from '../../core/url';
import { hasUnsavedInput } from '../unsaved';
import type { GroupPatch, Tab, TabStrip } from './types';

const KEY = 'safariGroups';
const ICONS = 'safariIcons';
const SEEN = 'safariSeen';

const lite = (g: VGroup): GroupLite => ({ id: g.id, windowId: g.windowId, title: g.title, color: g.color, collapsed: g.collapsed });

// ---------- storage ----------

let lock: Promise<unknown> = Promise.resolve();
/** Every read-modify-write of the group state goes through here, one at a time. */
function withState<T>(fn: (st: VState) => Promise<{ state?: VState; result: T }> | { state?: VState; result: T }): Promise<T> {
  const run = lock.then(async () => {
    const st = await load();
    const { state, result } = await fn(st);
    if (state) await browser.storage.local.set({ [KEY]: state });
    return result;
  });
  lock = run.catch(() => undefined);
  return run;
}

async function load(): Promise<VState> {
  const res = await browser.storage.local.get(KEY);
  return (res[KEY] as VState | undefined) ?? { nextId: 1, groups: [] };
}

async function seen(): Promise<Record<number, number>> {
  const res = await browser.storage.session.get(SEEN);
  return (res[SEEN] as Record<number, number> | undefined) ?? {};
}

async function touch(tabIds: number[], onlyIfNew = false): Promise<void> {
  const s = await seen();
  const now = Date.now();
  for (const id of tabIds) if (!onlyIfNew || s[id] == null) s[id] = now;
  await browser.storage.session.set({ [SEEN]: s });
}

/** Drop members whose tabs are gone. */
async function pruneDead(): Promise<void> {
  const live = new Set((await browser.tabs.query({})).map((t) => t.id));
  await withState((st) => {
    const dead = new Set(st.groups.flatMap((g) => g.members.map((m) => m.tabId)).filter((id) => !live.has(id)));
    return dead.size ? { state: removeMembers(st, dead), result: undefined } : { result: undefined };
  });
}

/** Remember a site's icon, from its <link rel=icon>. One small script per page load. */
async function learnIcon(tabId: number, url: string): Promise<void> {
  const res = await browser.scripting
    .executeScript({
      target: { tabId },
      func: () => {
        const links = Array.from(document.querySelectorAll('link[rel~="icon"], link[rel="apple-touch-icon"]')) as HTMLLinkElement[];
        // Prefer a small icon: the first rel=icon, else the touch icon.
        const icon = links.find((l) => /(^|\s)icon(\s|$)/.test(l.rel)) ?? links[0];
        return icon?.href ?? null;
      },
    })
    .catch(() => null);
  const href = res?.[0]?.result as string | null | undefined;
  if (!href || !/^(https?:|data:image\/)/.test(href)) return;
  const origin = new URL(url).origin;
  const { [ICONS]: cur } = await browser.storage.session.get(ICONS);
  const map = (cur as Record<string, string> | undefined) ?? {};
  if (map[origin] === href) return;
  map[origin] = href;
  await browser.storage.session.set({ [ICONS]: map });
}

const groupListeners: ((g: GroupLite) => void)[] = [];

function canClose(t: TabLite): boolean {
  return !(t.active || t.pinned || t.audible || isInternal(t.url));
}

// ---------- tab bar layout and title marks (see safariLayout.ts) ----------

/** Lay out one group in the tab bar as the settings ask, and refresh its tabs' marks. */
async function layout(groupId: number): Promise<void> {
  const { settings } = await getGlobal();
  const g = (await load()).groups.find((x) => x.id === groupId);
  if (!g || !g.members.length) return;
  if (settings.safariLayout === 'together') await arrangeTogether(g);
  if (settings.safariLayout === 'windows') {
    const win = await arrangeInWindow(g);
    if (win != null && (win !== g.windowId || win !== g.ownWindow)) {
      await withState((st) => ({ state: { ...st, groups: st.groups.map((x) => (x.id === groupId ? { ...x, windowId: win, ownWindow: win } : x)) }, result: undefined }));
    }
  }
  const prefix = markFor(g, settings);
  for (const m of g.members) await setMark(m.tabId, prefix);
}

/** Take marks off tabs that left their group. */
async function unmark(tabIds: number[]): Promise<void> {
  const { settings } = await getGlobal();
  if (!settings.safariTitleMarks) return;
  for (const id of tabIds) await setMark(id, '');
}

/** The tab each window showed last, so a tab left out of a layout joins once you leave it. */
const lastActive = new Map<number, number>();

export const safariStrip: TabStrip = {
  caps: { nativeGroups: false, discard: false },

  start() {
    browser.tabs.onRemoved.addListener((tabId, info) => {
      // A closing window may mean Safari is quitting. Keep the members so the groups can be
      // matched up again on the next launch; the check below drops them if Safari stays open.
      if (info.isWindowClosing) return;
      void withState((st) => ({ state: removeMembers(st, new Set([tabId])), result: undefined }));
    });
    browser.windows.onRemoved.addListener(() => {
      setTimeout(() => void pruneDead(), 3000);
    });
    browser.tabs.onUpdated.addListener((tabId, info) => {
      if (!info.url) return;
      void withState((st) => {
        if (!st.groups.some((g) => g.members.some((m) => m.tabId === tabId))) return { result: undefined };
        const groups = st.groups.map((g) => ({ ...g, members: g.members.map((m) => (m.tabId === tabId ? { ...m, url: info.url! } : m)) }));
        return { state: { ...st, groups }, result: undefined };
      });
    });
    browser.tabs.onCreated.addListener((t) => void (t.id != null && touch([t.id])));
    browser.tabs.onActivated.addListener(({ tabId, windowId }) => {
      void touch([tabId]);
      const left = lastActive.get(windowId);
      lastActive.set(windowId, tabId);
      if (left == null || left === tabId) return;
      void (async () => {
        const g = (await load()).groups.find((x) => x.members.some((m) => m.tabId === left));
        if (g) await layout(g.id);
      })();
    });
    // Safari gives tabs no favIconUrl. Read the page's own icon link once it loads.
    browser.tabs.onUpdated.addListener((tabId, info, tab) => {
      if (info.status === 'complete' && tab.url && /^https?:/.test(tab.url)) void learnIcon(tabId, tab.url);
    });
    // A page load drops the title mark: put it back.
    browser.tabs.onUpdated.addListener((tabId, info) => {
      if (info.status !== 'complete') return;
      void (async () => {
        const { settings } = await getGlobal();
        if (!settings.safariTitleMarks) return;
        const g = (await load()).groups.find((x) => x.members.some((m) => m.tabId === tabId));
        if (g) await setMark(tabId, markFor(g, settings));
      })();
    });
  },

  async reconcile() {
    const open = (await browser.tabs.query({})).filter((t) => t.id != null).map((t) => ({ id: t.id!, url: t.url ?? '', windowId: t.windowId }));
    await touch(open.map((t) => t.id), true);
    await withState((st) => ({ state: reconcile(st, open), result: undefined }));
  },

  async toLite(tabs) {
    const [st, s] = await Promise.all([load(), seen()]);
    const groupOf = new Map<number, number>();
    for (const g of st.groups) for (const m of g.members) groupOf.set(m.tabId, g.id);
    return tabs.map((t) => ({
      id: t.id!,
      windowId: t.windowId,
      index: t.index,
      url: t.url ?? '',
      title: stripMark(t.title ?? ''),
      pinned: t.pinned,
      active: t.active,
      discarded: false,
      audible: t.audible,
      groupId: groupOf.get(t.id!) ?? NO_GROUP,
      openerTabId: t.openerTabId,
      lastAccessed: (t as Tab & { lastAccessed?: number }).lastAccessed ?? s[t.id!],
    }));
  },

  async groupIdOf(tab) {
    const st = await load();
    return st.groups.find((g) => g.members.some((m) => m.tabId === tab.id))?.id ?? NO_GROUP;
  },

  async allGroups() {
    return (await load()).groups.map(lite);
  },

  async getGroup(id) {
    const g = (await load()).groups.find((x) => x.id === id);
    return g ? lite(g) : null;
  },

  async findGroups(q) {
    return (await load()).groups.filter((g) => (q.title == null || g.title === q.title) && (q.windowId == null || g.windowId === q.windowId)).map(lite);
  },

  async updateGroup(id, patch: GroupPatch) {
    const updated = await withState((st) => {
      const g = st.groups.find((x) => x.id === id);
      if (!g) throw new Error(`No group with id ${id}`);
      const ng = { ...g, ...patch };
      return { state: { ...st, groups: st.groups.map((x) => (x.id === id ? ng : x)) }, result: ng };
    });
    for (const cb of groupListeners) cb(lite(updated));
    if (patch.title != null || patch.color != null) {
      const { settings } = await getGlobal();
      if (settings.safariTitleMarks) for (const m of updated.members) await setMark(m.tabId, markFor(updated, settings));
    }
  },

  async group(tabIds, target) {
    const tabs = await Promise.all(tabIds.map((id) => browser.tabs.get(id)));
    const groupId = await withState((st) => {
      const { state, groupId } = addMembers(st, tabs.map((t) => ({ id: t.id!, url: t.url ?? '', windowId: t.windowId })), target);
      return { state, result: groupId };
    });
    await layout(groupId);
    return groupId;
  },

  async ungroup(tabIds) {
    await withState((st) => ({ state: removeMembers(st, new Set(tabIds)), result: undefined }));
    await unmark(tabIds);
  },

  async tabsInGroup(groupId) {
    const g = (await load()).groups.find((x) => x.id === groupId);
    if (!g) return [];
    const out: Tab[] = [];
    for (const m of g.members) {
      const t = await browser.tabs.get(m.tabId).catch(() => null);
      if (t) out.push(t);
    }
    return out;
  },

  async storedTabs(groupId) {
    return (await load()).groups.find((x) => x.id === groupId)?.parked ?? [];
  },

  async forget(groupId) {
    await withState((st) => ({ state: { ...st, groups: st.groups.filter((g) => g.id !== groupId) }, result: undefined }));
  },

  async park(groupId, tabs) {
    const closing: TabLite[] = [];
    for (const t of tabs) if (canClose(t) && !(await hasUnsavedInput(t.id, true))) closing.push(t);
    const ids = new Set(closing.map((t) => t.id));
    // Record the URLs before closing, so the onRemoved listener cannot drop the group first.
    await withState((st) => ({
      state: {
        ...st,
        groups: st.groups.map((g) =>
          g.id === groupId
            ? { ...g, collapsed: true, members: g.members.filter((m) => !ids.has(m.tabId)), parked: [...g.parked, ...closing.map((t) => ({ url: t.url, title: t.title }))] }
            : g,
        ),
      },
      result: undefined,
    }));
    if (ids.size) await browser.tabs.remove([...ids]).catch(() => undefined);
    return [...ids];
  },

  async wake(groupId) {
    const g = (await load()).groups.find((x) => x.id === groupId);
    if (!g) return undefined;
    const win = await browser.windows.get(g.windowId).catch(() => null);
    const windowId = win?.id ?? (await browser.windows.getLastFocused()).id!;
    const opened: { id: number; url: string; windowId: number }[] = [];
    for (const t of g.parked) {
      const tab = await browser.tabs.create({ url: t.url, windowId, active: false }).catch(() => null);
      if (tab?.id != null) opened.push({ id: tab.id, url: t.url, windowId });
    }
    await touch(opened.map((t) => t.id));
    await withState((st) => {
      const cur = st.groups.find((x) => x.id === groupId);
      if (!cur) return { result: undefined };
      const groups = st.groups.map((x) =>
        x.id === groupId ? { ...x, windowId, collapsed: false, parked: [], members: [...x.members, ...opened.map((o) => ({ tabId: o.id, url: o.url }))] } : x,
      );
      return { state: { ...st, groups }, result: undefined };
    });
    await layout(groupId);
    return opened[0]?.id ?? g.members[0]?.tabId;
  },

  async takeStored(groupId, index, open) {
    const g = (await load()).groups.find((x) => x.id === groupId);
    const t = g?.parked[index];
    if (!g || !t) return undefined;
    let opened: number | undefined;
    if (open) {
      const win = await browser.windows.get(g.windowId).catch(() => null);
      const windowId = win?.id ?? (await browser.windows.getLastFocused()).id!;
      opened = (await browser.tabs.create({ url: t.url, windowId, active: false }).catch(() => null))?.id ?? undefined;
      if (opened == null) return undefined;
      await touch([opened]);
    }
    await withState((st) => {
      const groups = st.groups
        .map((x) =>
          x.id === groupId
            ? { ...x, parked: x.parked.filter((_, i) => i !== index), members: opened != null ? [...x.members, { tabId: opened, url: t.url }] : x.members }
            : x,
        )
        // A parked group with nothing left, open or stored, is gone.
        .filter((x) => x.members.length || x.parked.length);
      return { state: { ...st, groups }, result: undefined };
    });
    if (opened != null) await layout(groupId);
    return opened;
  },

  async discard() {
    return [];
  },

  async iconLookup() {
    const { [ICONS]: cur } = await browser.storage.session.get(ICONS);
    const map = (cur as Record<string, string> | undefined) ?? {};
    return (url: string) => {
      try {
        const u = new URL(url);
        if (!/^https?:$/.test(u.protocol)) return undefined;
        // Most sites serve /favicon.ico even without a link tag. A miss falls back to a letter.
        return map[u.origin] ?? `${u.origin}/favicon.ico`;
      } catch {
        return undefined;
      }
    };
  },

  async applyLayout() {
    const st = await load();
    for (const g of st.groups) await layout(g.id);
    const { settings } = await getGlobal();
    if (!settings.safariTitleMarks) {
      // Turned off: clear marks on every open tab, grouped or not.
      for (const t of await browser.tabs.query({})) if (t.id != null && t.title && stripMark(t.title) !== t.title) await setMark(t.id, '');
    }
  },

  onGroupUpdated(cb) {
    groupListeners.push(cb);
  },
};
