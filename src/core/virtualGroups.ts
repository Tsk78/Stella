/**
 * Tab groups Stella keeps itself, for browsers without a tab groups API (Safari).
 * Pure functions over the stored state. The Safari tab strip (src/lib/strip/safari.ts) wraps them.
 */
import type { GroupColor } from './types';

export interface StoredTab {
  url: string;
  title: string;
}

export interface VGroup {
  id: number;
  windowId: number;
  title: string;
  color: GroupColor;
  collapsed: boolean;
  members: { tabId: number; url: string }[];
  /** Tabs closed by parking, in order. */
  parked: StoredTab[];
  /** The window this group owns when each group gets its own window. */
  ownWindow?: number;
}

export interface VState {
  nextId: number;
  groups: VGroup[];
}

/** Drop tabs from every group. Groups left with no open and no parked tabs go away, like in Chromium. */
export function removeMembers(st: VState, tabIds: Set<number>): VState {
  const groups = st.groups
    .map((g) => ({ ...g, members: g.members.filter((m) => !tabIds.has(m.tabId)) }))
    .filter((g) => g.members.length || g.parked.length);
  return { ...st, groups };
}

/** Put tabs in a group, taking them out of any other group first. Creates the group if asked. */
export function addMembers(st: VState, tabs: { id: number; url: string; windowId: number }[], target: { groupId: number } | { windowId: number }): { state: VState; groupId: number } {
  let next = removeMembers(st, new Set(tabs.map((t) => t.id)));
  let groupId: number;
  if ('groupId' in target) {
    groupId = target.groupId;
    if (!next.groups.some((g) => g.id === groupId)) {
      // The target vanished because its last tab was one of the tabs being moved. Bring it back.
      const old = st.groups.find((g) => g.id === groupId);
      if (!old) throw new Error(`No group with id ${groupId}`);
      next = { ...next, groups: [...next.groups, { ...old, members: [] }] };
    }
  } else {
    groupId = next.nextId;
    next = { nextId: next.nextId + 1, groups: [...next.groups, { id: groupId, windowId: target.windowId, title: '', color: 'grey', collapsed: false, members: [], parked: [] }] };
  }
  next = {
    ...next,
    groups: next.groups.map((g) => (g.id === groupId ? { ...g, members: [...g.members, ...tabs.map((t) => ({ tabId: t.id, url: t.url }))] } : g)),
  };
  return { state: next, groupId };
}

/**
 * After a restart every tab has a new id. Match members to open tabs by URL, first come first
 * served, and move each group to the window most of its tabs are in.
 */
export function reconcile(st: VState, open: { id: number; url: string; windowId: number }[]): VState {
  const live = new Set(open.map((t) => t.id));
  const claimed = new Set<number>();
  for (const g of st.groups) for (const m of g.members) if (live.has(m.tabId)) claimed.add(m.tabId);
  const groups = st.groups.map((g) => {
    const members = g.members
      .map((m) => {
        if (live.has(m.tabId)) return m;
        const match = open.find((t) => !claimed.has(t.id) && t.url === m.url);
        if (!match) return null;
        claimed.add(match.id);
        return { tabId: match.id, url: m.url };
      })
      .filter((m): m is { tabId: number; url: string } => !!m);
    const wins = members.map((m) => open.find((t) => t.id === m.tabId)!.windowId);
    const windowId = wins.length ? mode(wins) : g.windowId;
    return { ...g, members, windowId };
  });
  return { ...st, groups: groups.filter((g) => g.members.length || g.parked.length) };
}

function mode(xs: number[]): number {
  const c = new Map<number, number>();
  for (const x of xs) c.set(x, (c.get(x) ?? 0) + 1);
  return [...c.entries()].sort((a, b) => b[1] - a[1])[0][0];
}

// ---------- showing groups in Safari's tab bar ----------

const DOTS: Record<GroupColor, string> = {
  blue: '🔵', green: '🟢', purple: '🟣', orange: '🟠', red: '🔴', yellow: '🟡', grey: '⚪', cyan: '🩵', pink: '🩷',
};
const SEP = ' · ';

/** The prefix put in front of a grouped tab's title, e.g. "🟢 Thesis · ". */
export function titleMark(color: GroupColor, groupTitle: string): string {
  const name = groupTitle.trim().slice(0, 40) || 'Group';
  return `${DOTS[color] ?? DOTS.grey} ${name.replaceAll(SEP, ' ')}${SEP}`;
}

const MARK_RE = new RegExp(`^(?:${Object.values(DOTS).join('|')}) [^\\n]{1,40}?${SEP}`, 'u');

/** A tab title without Stella's mark, so rules, search and stored titles see the page's own. */
export function stripMark(title: string): string {
  return title.replace(MARK_RE, '');
}

/**
 * Where a group's tabs should go to sit side by side, as a list of moves to run in order.
 * The tab in view never moves: if it is in the group the others gather after it, otherwise
 * they gather after the group's leftmost tab. Pinned tabs never move.
 * Index semantics follow tabs.move: the index a tab ends up at.
 */
export function planTogether(windowTabs: { id: number; index: number; active: boolean; pinned: boolean }[], memberIds: Set<number>): { tabId: number; index: number }[] {
  const order = [...windowTabs].sort((a, b) => a.index - b.index).map((t) => ({ ...t }));
  const members = order.filter((t) => memberIds.has(t.id) && !t.pinned);
  if (members.length < 2) return [];
  const anchor = members.find((t) => t.active) ?? members[0];
  const followers = members.filter((t) => t.id !== anchor.id && !t.active);
  const moves: { tabId: number; index: number }[] = [];
  let list = order.map((t) => t.id);
  followers.forEach((f, k) => {
    const want = list.indexOf(anchor.id) + 1 + k;
    const from = list.indexOf(f.id);
    const target = from < want ? want - 1 : want;
    if (from === target) return;
    list = list.filter((id) => id !== f.id);
    list.splice(target, 0, f.id);
    moves.push({ tabId: f.id, index: target });
  });
  return moves;
}
