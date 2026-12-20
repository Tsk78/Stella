/** Tab helpers shared by every browser. Anything group-specific goes through the tab strip adapter. */
import { browser } from 'wxt/browser';
import type { Move } from '../core/plan';
import type { GroupColor, GroupLite } from '../core/types';
import { NO_GROUP } from '../core/types';
import { updateSession, type UndoOp } from './state';
import { strip } from './strip';
import type { Tab } from './strip/types';

export { strip };

export async function allTabs(): Promise<Tab[]> {
  const tabs = await browser.tabs.query({ windowType: 'normal' });
  return tabs.filter((t) => t.id != null);
}

export async function allGroups(): Promise<GroupLite[]> {
  return strip.allGroups();
}

/** Add tabs to a group, or start a new one in a window. Returns the group id. */
export function groupTabs(tabIds: number[], target: { groupId: number } | { windowId: number }): Promise<number> {
  return strip.group(tabIds, target);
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
  return (await strip.getGroup(id)) != null;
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
      const existing = (await strip.findGroups({ windowId: first.windowId, title: first.toTitle }))[0];
      groupId = existing?.id ?? null;
    }
    try {
      if (groupId != null) {
        await strip.group(tabIds, { groupId });
      } else {
        const id = await strip.group(tabIds, { windowId: first.windowId });
        await strip.updateGroup(id, { title: first.toTitle, color: colorFor(first.toTitle) });
      }
    } catch (e) {
      console.warn('[stella] group failed', e);
      continue;
    }
    for (const { m, tab } of live) {
      let fromTitle: string | undefined;
      if (m.fromGroupId !== NO_GROUP) fromTitle = (await strip.getGroup(m.fromGroupId))?.title;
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
      const gid = await strip.groupIdOf(t);
      const groupTitle = gid !== NO_GROUP ? (await strip.getGroup(gid))?.title : undefined;
      ops.push({ kind: 'reopen', url: t.url ?? '', title: t.title ?? '', windowId: t.windowId, index: t.index, groupTitle });
    } catch {
      /* gone */
    }
  }
  if (tabIds.length) await browser.tabs.remove(tabIds).catch(() => undefined);
  return ops;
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
            await strip.ungroup([op.tabId]);
            await browser.tabs.move(op.tabId, { index: op.fromIndex });
          } else if (await groupExists(op.fromGroupId)) {
            await strip.group([op.tabId], { groupId: op.fromGroupId });
          } else {
            const id = await strip.group([op.tabId], { windowId: op.windowId });
            if (op.fromTitle) await strip.updateGroup(id, { title: op.fromTitle, color: colorFor(op.fromTitle) });
          }
          break;
        }
        case 'reopen': {
          const t = await browser.tabs.create({ url: op.url, windowId: op.windowId, index: op.index, active: false });
          if (op.groupTitle && t.id != null) {
            const g = (await strip.findGroups({ windowId: op.windowId, title: op.groupTitle }))[0];
            await markOwn([t.id]);
            if (g) await strip.group([t.id], { groupId: g.id });
          }
          break;
        }
        case 'ungroup':
          await strip.ungroup(op.tabIds);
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
