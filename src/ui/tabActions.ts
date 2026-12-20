/** The right-click menus for a tab and for a group, shared by the popup and the groups page. */
import { browser } from 'wxt/browser';
import { send, type GroupView, type MoveTarget, type Overview } from '../lib/messages';
import type { GroupColor } from '../core/types';
import { DOT } from './format';
import type { MenuEntry } from './Menu';

export interface TabRef {
  id: number;
  title: string;
  url: string;
  discarded: boolean;
  active?: boolean;
}

const COLORS: [GroupColor, string][] = [
  ['grey', 'Grey'], ['blue', 'Blue'], ['red', 'Red'], ['yellow', 'Yellow'], ['green', 'Green'],
  ['pink', 'Pink'], ['purple', 'Purple'], ['cyan', 'Cyan'], ['orange', 'Orange'],
];

export const move = (tabIds: number[], to: MoveTarget) => send({ type: 'moveTabs', tabIds, to });

export async function copyLink(url: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(url);
  } catch {
    /* Clipboard refused, such as when the page lost focus. Nothing useful to say. */
  }
}

/** Groups a tab can move to: open ones, most recently used first. */
function targets(data: Overview, except?: number): GroupView[] {
  return data.groups.filter((g) => !g.parked && g.id !== except).sort((a, b) => b.lastUsed - a.lastUsed);
}

/** Open one tab of a parked group, or drop it from the group. */
export const parkedTab = (groupId: number, tabId: number, action: 'wake' | 'remove') => send({ type: 'parkedTab', groupId, tabId, action });

export function tabMenu(tab: TabRef, data: Overview, groupId: number | null, after?: () => void): MenuEntry[] {
  const parked = groupId != null && data.groups.find((g) => g.id === groupId)?.parked;
  if (parked) {
    return [
      { label: 'Wake this tab', onSelect: () => void parkedTab(groupId!, tab.id, 'wake').then(() => after?.()) },
      { label: 'Copy link', onSelect: () => void copyLink(tab.url) },
      'sep',
      { label: 'Remove from parked', danger: true, onSelect: () => void parkedTab(groupId!, tab.id, 'remove') },
    ];
  }
  const done = <T,>(p: Promise<T>) => void p.then(() => after?.());
  const dest = targets(data, groupId ?? undefined);
  const moveTo: MenuEntry[] = [
    ...dest.map((g) => ({ label: g.title, dot: DOT[g.color], hint: String(g.tabCount), onSelect: () => done(move([tab.id], { groupId: g.id })) })),
    ...(dest.length ? (['sep'] as MenuEntry[]) : []),
    { label: 'New group…', prompt: { placeholder: 'Name the new group', onSubmit: (name) => done(move([tab.id], { newGroup: name })) } },
  ];
  const items: MenuEntry[] = [
    { label: 'Go to tab', onSelect: () => void send({ type: 'focusTab', tabId: tab.id }).then(() => after?.()) },
    { label: groupId == null ? 'Add to group' : 'Move to group', submenu: moveTo },
  ];
  if (groupId != null) items.push({ label: 'Take out of group', onSelect: () => done(move([tab.id], { ungroup: true })) });
  items.push({ label: 'Copy link', onSelect: () => void copyLink(tab.url) });
  if (data.caps.discard) {
    items.push({
      label: 'Sleep tab',
      hint: tab.discarded ? 'Asleep' : undefined,
      disabled: tab.discarded || tab.active,
      onSelect: () => done(send({ type: 'sleepTabs', tabIds: [tab.id] })),
    });
  }
  items.push('sep', { label: 'Close tab', danger: true, onSelect: () => done(send({ type: 'closeTabs', tabIds: [tab.id] })) });
  return items;
}

/** Rename, typed into the menu itself, so it works the same on every page. */
export function renameItem(groupId: number, title: string, after?: () => void): MenuEntry {
  return {
    label: 'Rename group',
    prompt: { placeholder: 'Group name', value: title, onSubmit: (t) => void send({ type: 'editGroup', groupId, title: t }).then(() => after?.()) },
  };
}

export function groupMenu(g: GroupView, opts: { onPark: () => void; after?: () => void }): MenuEntry[] {
  const open = g.tabs.filter((t) => t.id > 0).map((t) => t.id);
  const colours: MenuEntry[] = COLORS.map(([c, name]) => ({
    label: name,
    dot: DOT[c],
    hint: c === g.color ? 'Current' : undefined,
    onSelect: () => void send({ type: 'editGroup', groupId: g.id, color: c }),
  }));
  return [
    g.parked ? { label: 'Wake group', onSelect: () => void send({ type: 'wake', groupId: g.id }).then(() => opts.after?.()) } : { label: 'Go to group', onSelect: () => void send({ type: 'focusGroup', groupId: g.id }).then(() => opts.after?.()) },
    renameItem(g.id, g.title),
    { label: 'Colour', submenu: colours },
    ...(!g.parked ? [{ label: 'Park group', hint: 'Frees memory', onSelect: opts.onPark } as MenuEntry] : []),
    'sep',
    { label: 'Ungroup tabs', disabled: !open.length, onSelect: () => void move(open, { ungroup: true }) },
    { label: `Close ${open.length === 1 ? 'tab' : `${open.length} tabs`}`, danger: true, disabled: !open.length, onSelect: () => void send({ type: 'closeTabs', tabIds: open }) },
  ];
}

export const hostOf = (url: string) => {
  try {
    const u = new URL(url);
    // Browser and extension pages have no host worth showing.
    return /^https?:$/.test(u.protocol) ? u.hostname.replace(/^www\./, '') : '';
  } catch {
    return url;
  }
};

export const openPage = (page: 'groups' | 'review' | 'options') =>
  browser.tabs.create({ url: browser.runtime.getURL(`/${page}.html` as '/options.html') });
