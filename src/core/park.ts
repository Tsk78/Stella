/** Parking: unload groups you are not using (PLAN.md, "Tab parking"). */
import type { GroupLite, TabLite } from './types';
import { NO_GROUP } from './types';

export interface ParkGuards {
  /** Tabs with typed-but-unsaved input, found by the content check. */
  unsaved?: Set<number>;
}

/** Never park pinned tabs, tabs playing audio, the tab in view, or tabs with unsaved input. */
export function canPark(tab: TabLite, guards: ParkGuards = {}): boolean {
  if (tab.pinned || tab.audible || tab.active || tab.discarded) return false;
  if (guards.unsaved?.has(tab.id)) return false;
  return true;
}

export function lastUsed(tabs: TabLite[]): number {
  return tabs.reduce((m, t) => Math.max(m, t.lastAccessed ?? 0), 0);
}

/** Groups untouched for `idleHours` that are not parked yet. */
export function groupsToAutoPark(
  groups: GroupLite[],
  tabs: TabLite[],
  parkedTitles: Set<string>,
  now: number,
  idleHours: number,
): GroupLite[] {
  if (idleHours <= 0) return [];
  return groups.filter((g) => {
    if (parkedTitles.has(g.title)) return false;
    const members = tabs.filter((t) => t.groupId === g.id);
    if (!members.length || members.some((t) => t.active || t.audible)) return false;
    const last = lastUsed(members);
    return last > 0 && now - last >= idleHours * 3_600_000;
  });
}

/** Loaded tabs to park, least recently used first, to get back under the budget. */
export function budgetVictims(tabs: TabLite[], budget: number, protectedIds: Set<number>, guards: ParkGuards = {}): TabLite[] {
  if (budget <= 0) return [];
  const loaded = tabs.filter((t) => !t.discarded);
  const over = loaded.length - budget;
  if (over <= 0) return [];
  return loaded
    .filter((t) => canPark(t, guards) && !protectedIds.has(t.id))
    .sort((a, b) => (a.lastAccessed ?? 0) - (b.lastAccessed ?? 0))
    .slice(0, over);
}

export function loadedCount(tabs: TabLite[]): number {
  return tabs.filter((t) => !t.discarded).length;
}

export function tabsInGroup(tabs: TabLite[], groupId: number): TabLite[] {
  return groupId === NO_GROUP ? [] : tabs.filter((t) => t.groupId === groupId);
}
