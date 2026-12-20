/**
 * Working sets: tabs you bounce between are one task (PLAN.md, "Working sets").
 * Detection reads the activation history only. Switching is the best signal of intent we have.
 */
import type { TabLite, WorkingSet } from './types';
import { shortTitle } from './url';

export interface Activation {
  tabId: number;
  at: number;
}

export interface DetectedSet {
  tabIds: number[];
  switches: number;
}

export interface DetectOptions {
  switches: number;
  windowMin: number;
  maxSize?: number;
}

/**
 * Finds groups of tabs with at least `switches` switches between them inside the last
 * `windowMin` minutes. A switch is one activation directly after another tab's activation.
 * A tab only joins a set if you went to and from it at least twice, so opening a row of
 * new tabs is not mistaken for a task.
 */
export function detectSets(history: Activation[], now: number, opts: DetectOptions): DetectedSet[] {
  const since = now - opts.windowMin * 60_000;
  const recent = history.filter((a) => a.at >= since && a.at <= now).sort((a, b) => a.at - b.at);
  const parent = new Map<number, number>();
  const find = (x: number): number => {
    let p = parent.get(x) ?? x;
    if (p !== x) {
      p = find(p);
      parent.set(x, p);
    }
    return p;
  };
  const union = (a: number, b: number) => {
    parent.set(find(a), find(b));
  };
  // Count switches per pair of tabs. Opening tabs one after another makes a chain of single
  // switches; bouncing between tabs makes pairs with two or more. Only those count.
  const weight = new Map<string, number>();
  const pairKey = (a: number, b: number) => (a < b ? `${a},${b}` : `${b},${a}`);
  for (let i = 1; i < recent.length; i++) {
    const a = recent[i - 1].tabId;
    const b = recent[i].tabId;
    if (a === b) continue;
    weight.set(pairKey(a, b), (weight.get(pairKey(a, b)) ?? 0) + 1);
  }
  const strong: [number, number, number][] = [];
  for (const [k, w] of weight) {
    if (w < 2) continue;
    const [a, b] = k.split(',').map(Number);
    strong.push([a, b, w]);
    union(a, b);
  }
  const switchCount = new Map<number, number>();
  const visits = new Map<number, number>();
  for (const [a, b, w] of strong) {
    const r = find(a);
    switchCount.set(r, (switchCount.get(r) ?? 0) + w);
    visits.set(a, (visits.get(a) ?? 0) + w);
    visits.set(b, (visits.get(b) ?? 0) + w);
  }
  const members = new Map<number, number[]>();
  for (const id of visits.keys()) {
    const r = find(id);
    const list = members.get(r) ?? [];
    list.push(id);
    members.set(r, list);
  }
  const maxSize = opts.maxSize ?? 8;
  const out: DetectedSet[] = [];
  for (const [root, ids] of members) {
    const n = switchCount.get(root) ?? 0;
    if (n < opts.switches || ids.length < 2) continue;
    const top = ids.sort((a, b) => (visits.get(b) ?? 0) - (visits.get(a) ?? 0)).slice(0, maxSize);
    out.push({ tabIds: top, switches: n });
  }
  return out.sort((a, b) => b.switches - a.switches);
}

/** Stable key for a set of tabs, so a dismissed suggestion is not shown again. */
export function setSignature(tabIds: number[]): string {
  return [...tabIds].sort((a, b) => a - b).join(',');
}

/** Two sets are the same task if most of the smaller one is in the bigger one. */
export function overlaps(a: number[], b: number[]): boolean {
  const sb = new Set(b);
  const shared = a.filter((x) => sb.has(x)).length;
  return shared >= Math.ceil(Math.min(a.length, b.length) * 0.6);
}

/** Name a set after the tab visited most, which is usually the doc you are writing. */
export function nameForSet(tabs: TabLite[], history: Activation[]): string {
  const visits = new Map<number, number>();
  for (const a of history) visits.set(a.tabId, (visits.get(a.tabId) ?? 0) + 1);
  const best = [...tabs].sort((a, b) => (visits.get(b.id) ?? 0) - (visits.get(a.id) ?? 0))[0];
  return best ? shortTitle(best.title || 'Working set', 24) : 'Working set';
}

/** Drop closed tabs, and sets left with fewer than two tabs. */
export function pruneSets(sets: WorkingSet[], openIds: Set<number>): WorkingSet[] {
  return sets
    .map((s) => ({ ...s, tabIds: s.tabIds.filter((id) => openIds.has(id)) }))
    .filter((s) => s.tabIds.length >= 2);
}

/** Keep the history short: only what the detection window can see. */
export function trimHistory(history: Activation[], now: number, windowMin: number, max = 400): Activation[] {
  const since = now - windowMin * 60_000;
  return history.filter((a) => a.at >= since).slice(-max);
}
