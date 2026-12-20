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
import { addMembers, reconcile, removeMembers, type VGroup, type VState } from '../../core/virtualGroups';
import { isInternal } from '../../core/url';
import { hasUnsavedInput } from '../unsaved';
import type { GroupPatch, Tab, TabStrip } from './types';

const KEY = 'safariGroups';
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

const groupListeners: ((g: GroupLite) => void)[] = [];

function canClose(t: TabLite): boolean {
  return !(t.active || t.pinned || t.audible || isInternal(t.url));
}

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
    browser.tabs.onActivated.addListener(({ tabId }) => void touch([tabId]));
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
      title: t.title ?? '',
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
  },

  async group(tabIds, target) {
    const tabs = await Promise.all(tabIds.map((id) => browser.tabs.get(id)));
    return withState((st) => {
      const { state, groupId } = addMembers(st, tabs.map((t) => ({ id: t.id!, url: t.url ?? '', windowId: t.windowId })), target);
      return { state, result: groupId };
    });
  },

  async ungroup(tabIds) {
    await withState((st) => ({ state: removeMembers(st, new Set(tabIds)), result: undefined }));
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
    return opened[0]?.id ?? g.members[0]?.tabId;
  },

  async discard() {
    return [];
  },

  onGroupUpdated(cb) {
    groupListeners.push(cb);
  },
};
