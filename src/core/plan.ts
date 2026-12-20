/**
 * Turns per-tab decisions into a sort plan: which tabs move where, which duplicates close,
 * and which working sets are skipped. The same plan feeds the Sort now preview, auto-sorting
 * and undo, so what the user sees is exactly what gets applied.
 */
import { classify, SEEDING_LAYERS, STRONG_LAYERS, type ClassifyContext, type Decision, type Layer } from './rules';
import type { GroupLite, TabLite } from './types';
import { NO_GROUP } from './types';
import { isInternal, normalizeForDedupe } from './url';

export interface Move {
  tabId: number;
  windowId: number;
  fromGroupId: number;
  toTitle: string;
  /** An existing group in the same window with that title, or null to create one. */
  toGroupId: number | null;
  layer: Layer;
  reason: string;
  title: string;
  url: string;
}

export interface DuplicateSet {
  url: string;
  keep: TabLite;
  close: TabLite[];
}

export interface Skipped {
  name: string;
  reason: string;
  tabIds: number[];
}

export interface SortPlan {
  moves: Move[];
  duplicates: DuplicateSet[];
  skipped: Skipped[];
}

export interface PlanOptions {
  /** Auto mode: only these tabs may move, plus peers needed to form a new group with them. */
  candidates?: Set<number>;
  /** Sort now moves the tab you are looking at; auto-sorting never does. */
  includeActive?: boolean;
  dedupe?: boolean;
}

const WEAK: ReadonlySet<Layer | null> = new Set<Layer | null>([null, 'domain', 'type']);

export function planSort(tabs: TabLite[], groups: GroupLite[], ctx: ClassifyContext, opts: PlanOptions = {}): SortPlan {
  const groupById = new Map(groups.map((g) => [g.id, g]));
  const decisions = new Map<number, Decision>();
  for (const t of tabs) decisions.set(t.id, classify(t, ctx));

  // An ungrouped opener follows its children, so a rabbit hole stays in one group.
  for (const t of tabs) {
    const d = decisions.get(t.id)!;
    if ((d.layer === 'opener' || d.layer === 'search') && d.openerId != null && d.group) {
      const opener = ctx.tabsById.get(d.openerId);
      const od = opener && decisions.get(opener.id);
      if (opener && od && opener.groupId === NO_GROUP && WEAK.has(od.layer) && d.layer === 'opener') {
        decisions.set(opener.id, { group: d.group, layer: 'opener', reason: 'Started this chain' });
      }
    }
  }

  const skippedBySet = new Map<string, Skipped>();
  const tentative: Move[] = [];

  for (const t of tabs) {
    const d = decisions.get(t.id)!;
    if (!d.group || !d.layer) continue;
    const current = t.groupId !== NO_GROUP ? groupById.get(t.groupId) : undefined;
    if (current && current.title === d.group) continue;
    if (d.frozen) {
      const key = d.group;
      const s = skippedBySet.get(key) ?? { name: d.group, reason: 'in use', tabIds: [] };
      s.tabIds.push(t.id);
      skippedBySet.set(key, s);
      continue;
    }
    if (current && !STRONG_LAYERS.has(d.layer)) continue;
    if (t.active && !opts.includeActive) continue;
    const existing = groups.find((g) => g.windowId === t.windowId && g.title === d.group);
    tentative.push({
      tabId: t.id,
      windowId: t.windowId,
      fromGroupId: t.groupId,
      toTitle: d.group,
      toGroupId: existing ? existing.id : null,
      layer: d.layer,
      reason: d.reason,
      title: t.title,
      url: t.url,
    });
  }

  // A new group needs minGroupSize tabs unless a strong reason (rule, working set, you) asked for it.
  const key = (m: Move) => `${m.windowId}\u0000${m.toTitle}`;
  const counts = new Map<string, number>();
  const seeded = new Set<string>();
  for (const m of tentative) {
    if (m.toGroupId != null) continue;
    counts.set(key(m), (counts.get(key(m)) ?? 0) + 1);
    if (SEEDING_LAYERS.has(m.layer)) seeded.add(key(m));
  }
  // A chain started by one link click is just two tabs; wait for a second link before grouping.
  const need = (m: Move) => (m.layer === 'opener' ? Math.max(3, ctx.settings.minGroupSize) : Math.max(1, ctx.settings.minGroupSize));
  let moves = tentative.filter((m) => m.toGroupId != null || seeded.has(key(m)) || (counts.get(key(m)) ?? 0) >= need(m));

  if (opts.candidates) {
    const cands = opts.candidates;
    const formingNew = new Set(moves.filter((m) => cands.has(m.tabId) && m.toGroupId == null).map(key));
    moves = moves.filter((m) => cands.has(m.tabId) || (m.toGroupId == null && formingNew.has(key(m))));
  }

  return {
    moves,
    duplicates: opts.dedupe ? findDuplicates(tabs) : [],
    skipped: [...skippedBySet.values()],
  };
}

/** Tabs open more than once. Keeps the active copy, else the newest. Never closes pinned or active tabs. */
export function findDuplicates(tabs: TabLite[]): DuplicateSet[] {
  const byUrl = new Map<string, TabLite[]>();
  for (const t of tabs) {
    if (isInternal(t.url)) continue;
    const k = normalizeForDedupe(t.url);
    const list = byUrl.get(k) ?? [];
    list.push(t);
    byUrl.set(k, list);
  }
  const out: DuplicateSet[] = [];
  for (const [url, list] of byUrl) {
    if (list.length < 2) continue;
    const keep = list.find((t) => t.active) ?? list.find((t) => t.pinned) ?? [...list].sort((a, b) => b.id - a.id)[0];
    const close = list.filter((t) => t !== keep && !t.active && !t.pinned);
    if (close.length) out.push({ url, keep, close });
  }
  return out;
}

/** "6 moves and 1 duplicate." */
export function summarizePlan(plan: SortPlan): string {
  const n = plan.moves.length;
  const d = plan.duplicates.reduce((s, x) => s + x.close.length, 0);
  if (!n && !d) return 'Everything is already sorted.';
  const parts: string[] = [];
  if (n) parts.push(`${n} ${n === 1 ? 'move' : 'moves'}`);
  if (d) parts.push(`${d} ${d === 1 ? 'duplicate' : 'duplicates'}`);
  return parts.join(' and ') + '.';
}

/** Moves grouped by destination, for the preview list. */
export function movesByTarget(moves: Move[]): { title: string; isNew: boolean; moves: Move[] }[] {
  const map = new Map<string, { title: string; isNew: boolean; moves: Move[] }>();
  for (const m of moves) {
    const e = map.get(m.toTitle) ?? { title: m.toTitle, isNew: m.toGroupId == null, moves: [] };
    e.moves.push(m);
    map.set(m.toTitle, e);
  }
  return [...map.values()].sort((a, b) => b.moves.length - a.moves.length);
}

/** Toast text for an automatic move: "Moved 3 tabs to Research". */
export function moveLabel(moves: Move[]): string {
  const targets = new Set(moves.map((m) => m.toTitle));
  const n = moves.length;
  const tabs = `${n} ${n === 1 ? 'tab' : 'tabs'}`;
  return targets.size === 1 ? `Moved ${tabs} to ${[...targets][0]}` : `Moved ${tabs} into ${targets.size} groups`;
}
