/** Thin wrappers over chrome.tabs / chrome.tabGroups. Everything that touches the tab strip lives here. */
import { browser, type Browser } from 'wxt/browser';
import type { Move } from '../core/plan';
import type { GroupColor, GroupLite, TabLite } from '../core/types';
import { NO_GROUP } from '../core/types';
import { isInternal } from '../core/url';
import { updateSession, type UndoOp } from './state';

type Tab = Browser.tabs.Tab;

type Ids = [number, ...number[]];
const ids = (xs: number[]) => xs as Ids;

/** chrome.tabs.group with the overloads untangled. Returns the group id. */
export async function groupTabs(tabIds: number[], target: { groupId: number } | { windowId: number }): Promise<number> {
  const opts = 'groupId' in target ? { groupId: target.groupId, tabIds: ids(tabIds) } : { tabIds: ids(tabIds), createProperties: { windowId: target.windowId } };
  return (await (browser.tabs.group as (o: unknown) => Promise<number>)(opts)) as number;
}

export function toLite(t: Tab): TabLite {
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

export async function allTabs(): Promise<Tab[]> {
  const tabs = await browser.tabs.query({ windowType: 'normal' });
  return tabs.filter((t) => t.id != null);
}

export async function allGroups(): Promise<GroupLite[]> {
  const groups = await browser.tabGroups.query({});
  return groups.map((g) => ({ id: g.id, windowId: g.windowId, title: g.title ?? '', color: g.color as GroupColor, collapsed: g.collapsed }));
}

const COLORS: GroupColor[] = ['blue', 'green', 'purple', 'orange', 'cyan', 'pink', 'yellow', 'red', 'grey'];

/** Same title, same colour, every time. */
export function colorFor(title: string): GroupColor {
  let h = 0;
  for (const ch of title) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return COLORS[h % (COLORS.length - 1)];
}

/** Mark tabs so the groupId change we are about to cause is not read as a manual move. */
export async function markOwn(tabIds: number[], ms = 4000): Promise<void> {
  const until = Date.now() + ms;
  await updateSession((s) => {
    for (const id of tabIds) s.ownMoves[id] = until;
    for (const [k, v] of Object.entries(s.ownMoves)) if (v < Date.now()) delete s.ownMoves[Number(k)];
  });
}

async function groupExists(id: number): Promise<boolean> {
  try {
    await browser.tabGroups.get(id);
    return true;
  } catch {
    return false;
  }
}

/** Apply moves. Returns undo ops for the moves that went through. */
export async function applyMoves(moves: Move[]): Promise<UndoOp[]> {
  const ops: UndoOp[] = [];
  const byTarget = new Map<string, Move[]>();
  for (const m of moves) {
    const k = `${m.windowId}\u0000${m.toTitle}`;
    byTarget.set(k, [...(byTarget.get(k) ?? []), m]);
  }
  await markOwn(moves.map((m) => m.tabId));
  for (const list of byTarget.values()) {
    const live: { m: Move; tab: Tab }[] = [];
    for (const m of list) {
      try {
        const tab = await browser.tabs.get(m.tabId);
        if (tab.windowId === m.windowId && !tab.pinned) live.push({ m, tab });
      } catch {
        /* closed meanwhile */
      }
    }
    if (!live.length) continue;
    const tabIds = live.map((x) => x.tab.id!);
    const first = live[0].m;
    let groupId = first.toGroupId != null && (await groupExists(first.toGroupId)) ? first.toGroupId : null;
    if (groupId == null) {
      const existing = (await browser.tabGroups.query({ windowId: first.windowId, title: first.toTitle }))[0];
      groupId = existing?.id ?? null;
    }
    try {
      if (groupId != null) {
        await groupTabs(tabIds, { groupId });
      } else {
        const id = await groupTabs(tabIds, { windowId: first.windowId });
        await browser.tabGroups.update(id, { title: first.toTitle, color: colorFor(first.toTitle) });
      }
    } catch (e) {
      console.warn('[stella] group failed', e);
      continue;
    }
    for (const { m, tab } of live) {
      let fromTitle: string | undefined;
      if (m.fromGroupId !== NO_GROUP) fromTitle = (await browser.tabGroups.get(m.fromGroupId).catch(() => null))?.title;
      ops.push({ kind: 'move', tabId: m.tabId, windowId: m.windowId, fromGroupId: m.fromGroupId, fromTitle, fromIndex: tab.index });
    }
  }
  return ops;
}

/** Close tabs, remembering enough to reopen them. */
export async function closeTabs(tabIds: number[]): Promise<UndoOp[]> {
  const ops: UndoOp[] = [];
  for (const id of tabIds) {
    try {
      const t = await browser.tabs.get(id);
      let groupTitle: string | undefined;
      if (t.groupId != null && t.groupId !== NO_GROUP) groupTitle = (await browser.tabGroups.get(t.groupId).catch(() => null))?.title;
      ops.push({ kind: 'reopen', url: t.url ?? '', title: t.title ?? '', windowId: t.windowId, index: t.index, groupTitle });
    } catch {
      /* gone */
    }
  }
  if (tabIds.length) await browser.tabs.remove(tabIds).catch(() => undefined);
  return ops;
}

/**
 * True for tabs where the user typed into a field. A page we cannot script (a browser page,
 * the Web Store) counts as "no unsaved input" since it cannot hold any we could lose.
 */
export async function hasUnsavedInput(tabId: number): Promise<boolean> {
  try {
    const res = await Promise.race([
      browser.scripting.executeScript({
        target: { tabId },
        func: () => {
          const fields = Array.from(document.querySelectorAll('input, textarea')) as (HTMLInputElement | HTMLTextAreaElement)[];
          const typed = fields.some((f) => {
            if (f instanceof HTMLInputElement && ['hidden', 'submit', 'button', 'checkbox', 'radio', 'search', 'password'].includes(f.type)) return false;
            return f.value !== f.defaultValue && f.value.trim() !== '';
          });
          const editing = Array.from(document.querySelectorAll('[contenteditable="true"], [contenteditable=""]')).some((el) => el === document.activeElement);
          return typed || editing;
        },
      }),
      new Promise<null>((r) => setTimeout(() => r(null), 800)),
    ]);
    return !!(res && res[0]?.result);
  } catch {
    return false;
  }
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

export async function focusTab(tabId: number): Promise<void> {
  const t = await browser.tabs.update(tabId, { active: true });
  if (t?.windowId != null) await browser.windows.update(t.windowId, { focused: true });
}

/** Run a list of undo ops, newest first. */
export async function runUndo(ops: UndoOp[], hooks: { unpark: (title: string) => Promise<void>; unarchive: (id: string) => Promise<void> }): Promise<void> {
  const moves = ops.filter((o): o is Extract<UndoOp, { kind: 'move' }> => o.kind === 'move');
  await markOwn(moves.map((m) => m.tabId));
  for (const op of [...ops].reverse()) {
    try {
      switch (op.kind) {
        case 'move': {
          if (op.fromGroupId === NO_GROUP) {
            await browser.tabs.ungroup(op.tabId);
            await browser.tabs.move(op.tabId, { index: op.fromIndex });
          } else if (await groupExists(op.fromGroupId)) {
            await groupTabs([op.tabId], { groupId: op.fromGroupId });
          } else {
            const id = await groupTabs([op.tabId], { windowId: op.windowId });
            if (op.fromTitle) await browser.tabGroups.update(id, { title: op.fromTitle, color: colorFor(op.fromTitle) });
          }
          break;
        }
        case 'reopen': {
          const t = await browser.tabs.create({ url: op.url, windowId: op.windowId, index: op.index, active: false });
          if (op.groupTitle && t.id != null) {
            const g = (await browser.tabGroups.query({ windowId: op.windowId, title: op.groupTitle }))[0];
            await markOwn([t.id]);
            if (g) await groupTabs([t.id], { groupId: g.id });
          }
          break;
        }
        case 'ungroup':
          await browser.tabs.ungroup(ids(op.tabIds));
          break;
        case 'reload':
          for (const id of op.tabIds) await browser.tabs.reload(id).catch(() => undefined);
          break;
        case 'unpark':
          await hooks.unpark(op.title);
          break;
        case 'unarchive':
          await hooks.unarchive(op.id);
          break;
      }
    } catch (e) {
      console.warn('[stella] undo step failed', op, e);
    }
  }
}
