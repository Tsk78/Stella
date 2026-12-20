/** Weekly cleanup review: stale parked groups and duplicates across groups. */
import type { GroupLite, TabLite } from './types';
import { NO_GROUP } from './types';
import { isInternal, normalizeForDedupe } from './url';

export interface ParkedInfo {
  title: string;
  groupId?: number;
  tabCount: number;
  lastOpened: number;
  note?: string;
}

export interface CrossDuplicate {
  url: string;
  title: string;
  groups: string[];
  tabIds: number[];
}

export interface ReviewData {
  stale: ParkedInfo[];
  duplicates: CrossDuplicate[];
}

export const WEEK_MS = 7 * 86_400_000;

export function staleParked(parked: ParkedInfo[], now: number, staleDays: number): ParkedInfo[] {
  return parked.filter((p) => now - p.lastOpened >= staleDays * 86_400_000).sort((a, b) => a.lastOpened - b.lastOpened);
}

export function crossGroupDuplicates(tabs: TabLite[], groups: GroupLite[]): CrossDuplicate[] {
  const title = new Map(groups.map((g) => [g.id, g.title || 'Untitled group']));
  const byUrl = new Map<string, TabLite[]>();
  for (const t of tabs) {
    if (isInternal(t.url) || t.groupId === NO_GROUP) continue;
    const k = normalizeForDedupe(t.url);
    byUrl.set(k, [...(byUrl.get(k) ?? []), t]);
  }
  const out: CrossDuplicate[] = [];
  for (const [url, list] of byUrl) {
    const gs = [...new Set(list.map((t) => title.get(t.groupId) ?? ''))].filter(Boolean);
    if (gs.length < 2) continue;
    out.push({ url, title: list[0].title, groups: gs, tabIds: list.map((t) => t.id) });
  }
  return out;
}

/** Due when a week has passed since the last review and there is something to decide. */
export function reviewDue(lastReviewAt: number, now: number, data: ReviewData): boolean {
  return now - lastReviewAt >= WEEK_MS && data.stale.length + data.duplicates.length > 0;
}
