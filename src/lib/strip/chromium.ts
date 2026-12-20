/** Chromium tab strip: native tab groups and tabs.discard. Behaviour matches phase 1 exactly. */
import { browser } from 'wxt/browser';
import type { GroupColor, GroupLite, TabLite } from '../../core/types';
import { NO_GROUP } from '../../core/types';
import { isInternal } from '../../core/url';
import { hasUnsavedInput } from '../unsaved';
import type { GroupPatch, Tab, TabStrip } from './types';

type Ids = [number, ...number[]];
const ids = (xs: number[]) => xs as Ids;

type RawGroup = { id: number; windowId: number; title?: string; color: string; collapsed: boolean };
const lite = (g: RawGroup): GroupLite => ({ id: g.id, windowId: g.windowId, title: g.title ?? '', color: g.color as GroupColor, collapsed: g.collapsed });

export function liteTab(t: Tab): TabLite {
  return {
    id: t.id!,
    windowId: t.windowId,
    index: t.index,
    url: t.url ?? t.pendingUrl ?? '',
    title: t.title ?? '',
    pinned: t.pinned,
    active: t.active,
    discarded: t.discarded,
    audible: t.audible,
    groupId: t.groupId ?? NO_GROUP,
    openerTabId: t.openerTabId,
    lastAccessed: (t as Tab & { lastAccessed?: number }).lastAccessed,
  };
}

export async function discardTabs(tabs: TabLite[]): Promise<number[]> {
  const done: number[] = [];
  for (const t of tabs) {
    if (t.active || t.pinned || t.audible || t.discarded || isInternal(t.url)) continue;
    if (await hasUnsavedInput(t.id)) continue;
    try {
      await browser.tabs.discard(t.id);
      done.push(t.id);
    } catch {
      /* some tabs cannot be discarded */
    }
  }
  return done;
}

export const chromiumStrip: TabStrip = {
  caps: { nativeGroups: true, discard: true },

  start() {},

  async reconcile() {},

  async forget() {},

  async toLite(tabs) {
    return tabs.map(liteTab);
  },

  async groupIdOf(tab) {
    return tab.groupId ?? NO_GROUP;
  },

  async allGroups() {
    return (await browser.tabGroups.query({})).map(lite);
  },

  async getGroup(id) {
    try {
      return lite(await browser.tabGroups.get(id));
    } catch {
      return null;
    }
  },

  async findGroups(q) {
    return (await browser.tabGroups.query(q)).map(lite);
  },

  async updateGroup(id, patch: GroupPatch) {
    await browser.tabGroups.update(id, patch as Parameters<typeof browser.tabGroups.update>[1]);
  },

  async group(tabIds, target) {
    const opts = 'groupId' in target ? { groupId: target.groupId, tabIds: ids(tabIds) } : { tabIds: ids(tabIds), createProperties: { windowId: target.windowId } };
    return (await (browser.tabs.group as (o: unknown) => Promise<number>)(opts)) as number;
  },

  async ungroup(tabIds) {
    await browser.tabs.ungroup(ids(tabIds));
  },

  async tabsInGroup(groupId) {
    return browser.tabs.query({ groupId });
  },

  async storedTabs() {
    return [];
  },

  async park(groupId, tabs) {
    const done = await discardTabs(tabs);
    if (!tabs.some((t) => t.active)) await browser.tabGroups.update(groupId, { collapsed: true }).catch(() => undefined);
    return done;
  },

  async wake(groupId) {
    await browser.tabGroups.update(groupId, { collapsed: false });
    const tabs = await browser.tabs.query({ groupId });
    for (const t of tabs) if (t.discarded && t.id != null) await browser.tabs.reload(t.id).catch(() => undefined);
    return tabs[0]?.id;
  },

  async takeStored() {
    return undefined;
  },

  discard: discardTabs,

  async applyLayout() {},

  async iconLookup() {
    return () => undefined;
  },

  onGroupUpdated(cb) {
    browser.tabGroups.onUpdated.addListener((g) => cb(lite(g)));
  },
};
