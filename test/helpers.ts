import type { ClassifyContext } from '../src/core/rules';
import type { GroupLite, Rule, TabLite, WorkingSet } from '../src/core/types';
import { DEFAULT_SETTINGS, NO_GROUP } from '../src/core/types';

export const NOW = new Date('2026-12-21T10:00:00').getTime();
let nextId = 1;

export function tab(url: string, over: Partial<TabLite> = {}): TabLite {
  const id = over.id ?? nextId++;
  return {
    id,
    windowId: 1,
    index: id,
    url,
    title: over.title ?? url,
    pinned: false,
    active: false,
    discarded: false,
    groupId: NO_GROUP,
    lastAccessed: NOW - 60_000,
    ...over,
  };
}

export function group(id: number, title: string, over: Partial<GroupLite> = {}): GroupLite {
  return { id, windowId: 1, title, color: 'blue', collapsed: false, ...over };
}

export function ctx(tabs: TabLite[], groups: GroupLite[] = [], over: Partial<ClassifyContext> & { rules?: Rule[]; workingSets?: WorkingSet[] } = {}): ClassifyContext {
  const byId = new Map(groups.map((g) => [g.id, g.title]));
  return {
    now: NOW,
    settings: { ...DEFAULT_SETTINGS, ...(over.settings ?? {}) },
    rules: over.rules ?? [],
    manual: over.manual ?? {},
    workingSets: over.workingSets ?? [],
    tabsById: new Map(tabs.map((t) => [t.id, t])),
    groupTitle: (id) => byId.get(id),
  };
}

export function urlRule(pattern: string, group: string, id = 'r-' + pattern): Rule {
  return { id, enabled: true, group, source: 'user', match: { kind: 'url', pattern } };
}
