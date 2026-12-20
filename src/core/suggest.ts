/**
 * Rule suggestions. The first time you move a tab by hand, offer a rule from it.
 * Nobody writes rules from scratch.
 */
import type { Rule } from './types';
import { hostOf, parseUrl } from './url';

/** Sites where the first path segment is an owner or community, so it makes a useful rule. */
const MULTI_TENANT = new Set(['github.com', 'gitlab.com', 'bitbucket.org', 'reddit.com', 'medium.com', 'notion.so', 'figma.com', 'vercel.com', 'linear.app', 'atlassian.net']);

export function patternFor(url: string): string | null {
  const host = hostOf(url);
  const u = parseUrl(url);
  if (!host || !u || !/^https?:$/.test(u.protocol)) return null;
  const seg = u.pathname.split('/').filter(Boolean);
  const tenant = MULTI_TENANT.has(host) || [...MULTI_TENANT].some((h) => host.endsWith('.' + h));
  if (tenant && seg.length) {
    // reddit.com/r/foo is two segments deep.
    const depth = host === 'reddit.com' && seg[0] === 'r' && seg[1] ? 2 : 1;
    return `${host}/${seg.slice(0, depth).join('/').toLowerCase()}/*`;
  }
  return `${host}/*`;
}

export interface Suggestion {
  pattern: string;
  group: string;
}

export function suggestionKey(s: Suggestion): string {
  return `${s.pattern}\u0000${s.group}`;
}

export function suggestRule(url: string, group: string, rules: Rule[], dismissed: string[]): Suggestion | null {
  if (!group.trim()) return null;
  const pattern = patternFor(url);
  if (!pattern) return null;
  const s = { pattern, group };
  if (dismissed.includes(suggestionKey(s))) return null;
  if (rules.some((r) => r.match.kind === 'url' && r.match.pattern.toLowerCase() === pattern)) return null;
  return s;
}
