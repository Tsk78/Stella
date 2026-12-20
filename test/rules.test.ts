import { describe, expect, it } from 'vitest';
import { classify, ruleMatches } from '../src/core/rules';
import type { WorkingSet } from '../src/core/types';
import { ctx, group, NOW, tab, urlRule } from './helpers';

describe('precedence', () => {
  const doc = tab('https://docs.google.com/document/d/thesis', { title: 'Thesis ch. 2 - Google Docs' });
  const gh = tab('https://github.com/tsk78/stella/pull/4', { openerTabId: doc.id });
  const ws: WorkingSet = { id: 'w', name: 'Thesis ch. 2', tabIds: [doc.id, gh.id], lastTouched: NOW - 60 * 60_000, createdAt: NOW };
  const rules = [urlRule('github.com/tsk78/*', 'GitHub · stella')];

  it('1. a manual move beats everything', () => {
    const c = ctx([doc, gh], [], { manual: { [gh.id]: 'Mine' }, workingSets: [ws], rules });
    expect(classify(gh, c)).toMatchObject({ group: 'Mine', layer: 'manual' });
  });

  it('manual "ungrouped" keeps a tab out of groups', () => {
    const c = ctx([doc, gh], [], { manual: { [gh.id]: '' }, rules });
    expect(classify(gh, c)).toMatchObject({ group: null, layer: 'manual' });
  });

  it('2. a working set beats a pinned rule', () => {
    const c = ctx([doc, gh], [], { workingSets: [ws], rules });
    expect(classify(gh, c)).toMatchObject({ group: 'Thesis ch. 2', layer: 'workingSet', frozen: false });
  });

  it('a working set touched recently is frozen', () => {
    const fresh = { ...ws, lastTouched: NOW - 5 * 60_000 };
    const c = ctx([doc, gh], [], { workingSets: [fresh], rules });
    expect(classify(gh, c).frozen).toBe(true);
  });

  it('3. a pinned rule beats the opener chain', () => {
    const c = ctx([doc, gh], [], { rules });
    expect(classify(gh, c)).toMatchObject({ group: 'GitHub · stella', layer: 'rule' });
  });

  it('rules are checked top to bottom, first match wins, disabled ones skipped', () => {
    const r1 = { ...urlRule('github.com/*', 'All GitHub', 'a'), enabled: false };
    const r2 = urlRule('github.com/tsk78/*', 'Second', 'b');
    const r3 = urlRule('github.com/*', 'Third', 'c');
    const c = ctx([gh], [], { rules: [r1, r2, r3] });
    expect(classify({ ...gh, openerTabId: undefined }, c)).toMatchObject({ group: 'Second', ruleId: 'b' });
  });

  it('4. the opener chain beats domain rules', () => {
    const research = group(10, 'Research');
    const paper = tab('https://arxiv.org/abs/1706.03762', { groupId: 10 });
    const child = tab('https://jalammar.github.io/illustrated-transformer/', { openerTabId: paper.id });
    const c = ctx([paper, child], [research]);
    expect(classify(child, c)).toMatchObject({ group: 'Research', layer: 'opener' });
  });

  it('5. domain with aliases is the fallback', () => {
    const t = tab('https://drive.google.com/drive/folders/x');
    expect(classify(t, ctx([t]))).toMatchObject({ group: 'Google Docs', layer: 'domain' });
  });
});

describe('opener chain', () => {
  it('follows an ungrouped opener to where it is going', () => {
    const rules = [urlRule('arxiv.org', 'Research')];
    const paper = tab('https://arxiv.org/abs/1');
    const child = tab('https://example.com/explainer', { openerTabId: paper.id });
    expect(classify(child, ctx([paper, child], [], { rules }))).toMatchObject({ group: 'Research', layer: 'opener' });
  });

  it('names a group after the search when opened from results', () => {
    const results = tab('https://www.google.com/search?q=lisbon+tram+28');
    const child = tab('https://carris.pt/tram-28', { openerTabId: results.id });
    expect(classify(child, ctx([results, child]))).toMatchObject({ group: 'lisbon tram 28', layer: 'search' });
  });

  it('does not loop on a cycle of openers', () => {
    const a = tab('https://a.com/', { id: 501, openerTabId: 502 });
    const b = tab('https://b.com/', { id: 502, openerTabId: 501 });
    expect(classify(a, ctx([a, b])).group).toBeTruthy();
  });

  it('ignores an opener in another window', () => {
    const a = tab('https://a.com/', { windowId: 2 });
    const b = tab('https://b.com/', { openerTabId: a.id });
    expect(classify(b, ctx([a, b])).layer).toBe('domain');
  });
});

describe('built-in fallbacks', () => {
  it('sends tabs untouched for 3 days to Old', () => {
    const t = tab('https://example.com', { lastAccessed: NOW - 4 * 86_400_000 });
    expect(classify(t, ctx([t]))).toMatchObject({ group: 'Old', layer: 'stale' });
  });

  it('groups by content type when on, by site when off', () => {
    const t = tab('https://www.youtube.com/watch?v=1');
    expect(classify(t, ctx([t])).group).toBe('Videos');
    expect(classify(t, ctx([t], [], { settings: { groupByType: false } as never })).group).toBe('YouTube');
  });

  it('never sorts pinned tabs or browser pages', () => {
    const p = tab('https://example.com', { pinned: true });
    const n = tab('chrome://newtab/');
    expect(classify(p, ctx([p])).group).toBeNull();
    expect(classify(n, ctx([n])).group).toBeNull();
  });
});

describe('ruleMatches', () => {
  const t = tab('https://acme.atlassian.net/browse/X-1', { title: 'X-1 Fix login · Jira' });
  it('domain rules include subdomains', () => {
    expect(ruleMatches({ kind: 'domain', domains: ['atlassian.net'] }, t, NOW)).toBe(true);
  });
  it('title keywords are case-insensitive', () => {
    expect(ruleMatches({ kind: 'title', keywords: ['jira'] }, t, NOW)).toBe(true);
    expect(ruleMatches({ kind: 'title', keywords: [' '] }, t, NOW)).toBe(false);
  });
  it('time rules handle ranges across midnight', () => {
    const at = (h: number) => new Date(`2026-12-21T${String(h).padStart(2, '0')}:15:00`).getTime(); // a Monday
    const work = { kind: 'time' as const, days: [1, 2, 3, 4, 5], from: 9, to: 18 };
    expect(ruleMatches(work, t, at(10))).toBe(true);
    expect(ruleMatches(work, t, at(19))).toBe(false);
    const night = { kind: 'time' as const, days: [], from: 22, to: 6 };
    expect(ruleMatches(night, t, at(23))).toBe(true);
    expect(ruleMatches(night, t, at(5))).toBe(true);
    expect(ruleMatches(night, t, at(12))).toBe(false);
  });
});
