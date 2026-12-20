/**
 * The rules engine. Decides which group a tab belongs in.
 *
 * Precedence, highest first (PLAN.md, "Precedence"):
 *   1. Manual moves. A tab stays where the user put it.
 *   2. Working sets.
 *   3. Pinned rules: the user's own, top to bottom, first match wins.
 *   4. Opener chain. A tab joins the group of the tab it was opened from.
 *   5. Everything else: search session, staleness, content type, domain.
 */
import type { Rule, RuleMatch, Settings, TabLite, WorkingSet } from './types';
import { NO_GROUP } from './types';
import { contentType, isInternal, matchUrlPattern, searchQuery, shortTitle, siteName, hostOf, type Alias, DEFAULT_ALIASES } from './url';

export type Layer = 'manual' | 'workingSet' | 'rule' | 'opener' | 'search' | 'stale' | 'type' | 'domain';

/**
 * Layers strong enough to pull a tab out of a group it is already in. The rest only sort
 * ungrouped tabs, so groups the user made before Stella are left alone.
 */
export const STRONG_LAYERS: ReadonlySet<Layer> = new Set(['manual', 'workingSet', 'rule', 'stale']);

/** Layers allowed to create a group around a single tab. The rest need minGroupSize tabs. */
export const SEEDING_LAYERS: ReadonlySet<Layer> = new Set(['manual', 'workingSet', 'rule']);

export interface Decision {
  /** Target group title. Null means leave the tab ungrouped / where it is. */
  group: string | null;
  layer: Layer | null;
  reason: string;
  ruleId?: string;
  /** True when the tab belongs to a working set touched recently. Nothing moves it. */
  frozen?: boolean;
  /** For the opener layer: the tab whose group this one follows. */
  openerId?: number;
}

export interface ClassifyContext {
  now: number;
  settings: Settings;
  rules: Rule[];
  /** tabId -> group title the user chose by hand. Empty string means "ungrouped on purpose". */
  manual: Record<number, string>;
  workingSets: WorkingSet[];
  tabsById: Map<number, TabLite>;
  groupTitle: (groupId: number) => string | undefined;
  aliases?: Alias[];
}

export const STALE_GROUP = 'Old';

export function ruleMatches(match: RuleMatch, tab: TabLite, now: number): boolean {
  switch (match.kind) {
    case 'url':
      return matchUrlPattern(match.pattern, tab.url);
    case 'domain': {
      const host = hostOf(tab.url);
      return match.domains.some((d) => {
        const dd = d.trim().toLowerCase().replace(/^www\./, '');
        return dd !== '' && (host === dd || host.endsWith('.' + dd));
      });
    }
    case 'title': {
      const t = tab.title.toLowerCase();
      return match.keywords.some((k) => k.trim() !== '' && t.includes(k.trim().toLowerCase()));
    }
    case 'time': {
      const d = new Date(now);
      if (match.days.length && !match.days.includes(d.getDay())) return false;
      const h = d.getHours() + d.getMinutes() / 60;
      return match.from <= match.to ? h >= match.from && h < match.to : h >= match.from || h < match.to;
    }
  }
}

export function describeRule(match: RuleMatch): string {
  switch (match.kind) {
    case 'url':
      return `URL matches ${match.pattern}`;
    case 'domain':
      return `Domain is ${match.domains.join(', ')}`;
    case 'title':
      return `Title has ${match.keywords.map((k) => `"${k}"`).join(' or ')}`;
    case 'time': {
      const hh = (n: number) => `${String(Math.floor(n)).padStart(2, '0')}:${n % 1 ? '30' : '00'}`;
      return `Between ${hh(match.from)} and ${hh(match.to)}`;
    }
  }
}

/** Name for a chain of tabs opened from one page: that page's title, else its site. */
export function chainName(root: TabLite, aliases: Alias[]): string {
  const t = shortTitle(root.title || '', 28);
  return t && !/^https?:/.test(t) ? t : siteName(root.url, aliases);
}

export function isFrozen(ws: WorkingSet, now: number, freezeMin: number): boolean {
  return now - ws.lastTouched < freezeMin * 60_000;
}

function isStale(tab: TabLite, now: number, days: number): boolean {
  if (!tab.lastAccessed || days <= 0) return false;
  return now - tab.lastAccessed >= days * 86_400_000;
}

const MAX_OPENER_DEPTH = 6;

/** Decide a single tab's group. Pure: everything it needs is in `ctx`. */
export function classify(tab: TabLite, ctx: ClassifyContext, depth = 0, seen: Set<number> = new Set()): Decision {
  if (tab.pinned) return { group: null, layer: null, reason: 'Pinned tabs stay put' };
  if (isInternal(tab.url)) return { group: null, layer: null, reason: 'Browser page' };

  // 1. Manual.
  if (Object.prototype.hasOwnProperty.call(ctx.manual, tab.id)) {
    const g = ctx.manual[tab.id];
    return { group: g || null, layer: 'manual', reason: 'You put it here' };
  }

  // 2. Working sets.
  const ws = ctx.workingSets.find((s) => s.tabIds.includes(tab.id));
  if (ws) {
    return {
      group: ws.name,
      layer: 'workingSet',
      reason: 'Part of a working set',
      frozen: isFrozen(ws, ctx.now, ctx.settings.wsFreezeMin),
    };
  }

  // 3. The user's rules.
  for (const r of ctx.rules) {
    if (r.enabled && r.group.trim() && ruleMatches(r.match, tab, ctx.now)) {
      return { group: r.group.trim(), layer: 'rule', reason: describeRule(r.match), ruleId: r.id };
    }
  }

  // 4. Opener chain.
  seen.add(tab.id);
  const opener = tab.openerTabId != null ? ctx.tabsById.get(tab.openerTabId) : undefined;
  if (opener && !seen.has(opener.id) && depth < MAX_OPENER_DEPTH && opener.windowId === tab.windowId) {
    const q = searchQuery(opener.url);
    if (q) {
      return { group: q.length > 32 ? q.slice(0, 31) + '…' : q, layer: 'search', reason: `Opened from a search for "${q}"`, openerId: opener.id };
    }
    if (opener.groupId !== NO_GROUP) {
      const title = ctx.groupTitle(opener.groupId);
      if (title) return { group: title, layer: 'opener', reason: 'Opened from a tab in this group', openerId: opener.id };
    }
    // Follow the opener where a strong reason sends it. Otherwise the chain is its own group,
    // named after the page it started from, so a rabbit hole reads as what you were reading.
    const od = classify(opener, ctx, depth + 1, seen);
    if (od.group && od.layer && od.layer !== 'domain' && od.layer !== 'type' && od.layer !== 'stale') {
      return { group: od.group, layer: 'opener', reason: od.layer === 'opener' ? od.reason : 'Opened from a tab going here', openerId: opener.id };
    }
    if (!isInternal(opener.url) && !opener.pinned) {
      return { group: chainName(opener, ctx.aliases ?? DEFAULT_ALIASES), layer: 'opener', reason: 'Opened from one tab', openerId: opener.id };
    }
  }

  // 5. Everything else.
  if (isStale(tab, ctx.now, ctx.settings.staleDays)) {
    return { group: STALE_GROUP, layer: 'stale', reason: `Untouched for ${ctx.settings.staleDays}+ days` };
  }
  if (ctx.settings.groupByType) {
    const t = contentType(tab.url);
    if (t) return { group: t, layer: 'type', reason: t === 'Videos' ? 'Video page' : 'Shopping page' };
  }
  const site = siteName(tab.url, ctx.aliases ?? DEFAULT_ALIASES);
  if (!site) return { group: null, layer: null, reason: 'No rule fits' };
  return { group: site, layer: 'domain', reason: `Same site` };
}
