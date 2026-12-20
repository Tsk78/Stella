/**
 * The tab strip adapter. Everything that differs between browsers sits behind this interface:
 * where groups live, how a group is parked, and what a tab's group is.
 *
 * Chromium (Brave, Chrome) has native tab groups and tabs.discard. Safari has neither, so its
 * groups live in Stella's own storage and parking closes the tabs and keeps their URLs.
 */
import type { Browser } from 'wxt/browser';
import type { GroupColor, GroupLite, TabLite } from '../../core/types';

export type Tab = Browser.tabs.Tab;

export interface StripCaps {
  /** Groups show in the browser's own tab strip. */
  nativeGroups: boolean;
  /** Tabs can be unloaded and stay open. If false, parking closes them. */
  discard: boolean;
}

export type { StoredTab } from '../../core/virtualGroups';
import type { StoredTab } from '../../core/virtualGroups';

export interface GroupPatch {
  title?: string;
  color?: GroupColor;
  collapsed?: boolean;
}

export interface TabStrip {
  readonly caps: StripCaps;
  /** Register the adapter's own listeners. Called once when the background worker starts. */
  start(): void;
  /** Match stored groups to open tabs again, for browsers whose tab ids change on restart. */
  reconcile(): Promise<void>;
  /** Turn raw tabs into the plain shape the rules engine reads, with group ids filled in. */
  toLite(tabs: Tab[]): Promise<TabLite[]>;
  groupIdOf(tab: Tab): Promise<number>;
  allGroups(): Promise<GroupLite[]>;
  getGroup(id: number): Promise<GroupLite | null>;
  findGroups(q: { title?: string; windowId?: number }): Promise<GroupLite[]>;
  updateGroup(id: number, patch: GroupPatch): Promise<void>;
  /** Add tabs to a group, or to a new group in a window. Returns the group id. */
  group(tabIds: number[], target: { groupId: number } | { windowId: number }): Promise<number>;
  ungroup(tabIds: number[]): Promise<void>;
  tabsInGroup(groupId: number): Promise<Tab[]>;
  /** Tabs a parked group holds that are not open. Always empty where parking keeps tabs open. */
  storedTabs(groupId: number): Promise<StoredTab[]>;
  /** Drop a group Stella keeps itself once its tabs are closed for good. No-op for native groups. */
  forget(groupId: number): Promise<void>;
  /** Unload a group's tabs. Returns the ids of tabs that were unloaded or closed. */
  park(groupId: number, tabs: TabLite[]): Promise<number[]>;
  /** Load a parked group again. Returns a tab to focus. */
  wake(groupId: number): Promise<number | undefined>;
  /**
   * Take one stored tab out of a parked group: open it into the group (returns its id), or
   * drop it. Where parking keeps tabs open there are no stored tabs, so this does nothing.
   */
  takeStored(groupId: number, index: number, open: boolean): Promise<number | undefined>;
  /** Unload single tabs, for the tab budget. Empty where the browser cannot. */
  discard(tabs: TabLite[]): Promise<number[]>;
  /** Site icons for tabs the browser gives none for (Safari). Keyed by tab URL. */
  iconLookup(): Promise<(url: string) => string | undefined>;
  /** Show groups in the browser's tab bar as the settings ask. No-op where groups are native. */
  applyLayout(): Promise<void>;
  /** A group was renamed or recoloured. */
  onGroupUpdated(cb: (g: GroupLite) => void): void;
}
