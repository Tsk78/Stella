import { describe, expect, it } from 'vitest';
import { budgetVictims, canPark, groupsToAutoPark } from '../src/core/park';
import { nextCycle, touchMru } from '../src/core/recent';
import { crossGroupDuplicates, reviewDue, staleParked, WEEK_MS } from '../src/core/review';
import { fuzzyMatch, searchItems } from '../src/core/search';
import { parseImport } from '../src/core/snapshot';
import { patternFor, suggestRule, suggestionKey } from '../src/core/suggest';
import { group, NOW, tab, urlRule } from './helpers';

const H = 3_600_000;

describe('parking', () => {
  it('never parks pinned, audible, active or unsaved tabs', () => {
    expect(canPark(tab('https://a.com', { pinned: true }))).toBe(false);
    expect(canPark(tab('https://a.com', { audible: true }))).toBe(false);
    expect(canPark(tab('https://a.com', { active: true }))).toBe(false);
    const t = tab('https://a.com');
    expect(canPark(t, { unsaved: new Set([t.id]) })).toBe(false);
    expect(canPark(t)).toBe(true);
  });

  it('auto-parks groups idle for 4 hours', () => {
    const g1 = group(1, 'Trip');
    const g2 = group(2, 'Work');
    const tabs = [
      tab('https://a.com', { groupId: 1, lastAccessed: NOW - 5 * H }),
      tab('https://b.com', { groupId: 1, lastAccessed: NOW - 4.5 * H }),
      tab('https://c.com', { groupId: 2, lastAccessed: NOW - 1 * H }),
    ];
    expect(groupsToAutoPark([g1, g2], tabs, new Set(), NOW, 4).map((g) => g.id)).toEqual([1]);
    expect(groupsToAutoPark([g1, g2], tabs, new Set(['Trip']), NOW, 4)).toEqual([]);
    expect(groupsToAutoPark([g1, g2], tabs, new Set(), NOW, 0)).toEqual([]);
  });

  it('parks the least used tabs to get under budget', () => {
    const tabs = [
      tab('https://a.com', { lastAccessed: NOW - 3 * H }),
      tab('https://b.com', { lastAccessed: NOW - 5 * H, pinned: true }),
      tab('https://c.com', { lastAccessed: NOW - 4 * H }),
      tab('https://d.com', { lastAccessed: NOW - 1 * H }),
      tab('https://e.com', { discarded: true }),
    ];
    const v = budgetVictims(tabs, 2, new Set());
    expect(v.map((t) => t.url)).toEqual(['https://c.com', 'https://a.com']);
    expect(budgetVictims(tabs, 0, new Set())).toEqual([]);
    expect(budgetVictims(tabs, 10, new Set())).toEqual([]);
  });
});

describe('recent tabs', () => {
  it('cycles back through the list while held, then restarts', () => {
    let mru: number[] = [];
    for (const id of [5, 4, 3, 2, 1]) mru = touchMru(mru, id);
    expect(mru).toEqual([1, 2, 3, 4, 5]);
    let r = nextCycle(null, mru, 0);
    expect(r.target).toBe(2);
    r = nextCycle(r.state, mru, 500);
    expect(r.target).toBe(3);
    r = nextCycle(r.state, mru, 900);
    expect(r.target).toBe(4);
    r = nextCycle(r.state, mru, 5000);
    expect(r.target).toBe(2);
  });
  it('does nothing with one tab', () => expect(nextCycle(null, [1], 0).target).toBeNull());
});

describe('rule suggestions', () => {
  it('uses the owner path on multi-tenant sites', () => {
    expect(patternFor('https://github.com/Tsk78/Stella/pull/4')).toBe('github.com/tsk78/*');
    expect(patternFor('https://www.reddit.com/r/typescript/comments/1')).toBe('reddit.com/r/typescript/*');
    expect(patternFor('https://arxiv.org/abs/1')).toBe('arxiv.org/*');
    expect(patternFor('chrome://newtab')).toBeNull();
  });
  it('skips patterns that already have a rule or were dismissed', () => {
    const url = 'https://github.com/tsk78/stella';
    expect(suggestRule(url, 'GitHub · stella', [], [])).toEqual({ pattern: 'github.com/tsk78/*', group: 'GitHub · stella' });
    expect(suggestRule(url, 'X', [urlRule('github.com/tsk78/*', 'X')], [])).toBeNull();
    expect(suggestRule(url, 'X', [], [suggestionKey({ pattern: 'github.com/tsk78/*', group: 'X' })])).toBeNull();
  });
});

describe('search', () => {
  it('ranks prefix matches over mid-word ones and handles typos as subsequences', () => {
    const a = fuzzyMatch('lisb', 'Lisbon tram 28 timetable')!;
    const b = fuzzyMatch('lisb', 'Weather · Lisbon, 14 day')!;
    expect(a.score).toBeGreaterThan(b.score);
    expect(a.ranges).toEqual([[0, 4]]);
    expect(fuzzyMatch('ghstl', 'GitHub · stella')).not.toBeNull();
    expect(fuzzyMatch('zzz', 'GitHub')).toBeNull();
  });
  it('drops letters scattered across the middles of words', () => {
    expect(fuzzyMatch('hero', 'The Patron of Villains - Chapter 60')).toBeNull();
    expect(fuzzyMatch('hero', '30 Years Have Passed Since the Prologue')).toBeNull();
    expect(fuzzyMatch('gd', 'Thesis - Google Docs')).not.toBeNull();
  });
  it('prefers a match at the start of a word, even if a mid-word one comes first', () => {
    const m = fuzzyMatch('hero', 'Superheroes and the Hero Journey')!;
    expect(m.ranges).toEqual([[20, 24]]);
  });
  it('matches notes and prefers open tabs', () => {
    const hits = searchItems(
      [
        { key: '1', kind: 'parked' as const, title: 'Trip to Lisbon', url: '', note: 'Flights and flats for May' },
        { key: '2', kind: 'tab' as const, title: 'Flights to Porto', url: 'https://tap.pt' },
      ],
      'flights',
    );
    expect(hits[0].item.key).toBe('2');
    expect(hits[1].matchedNote).toBe(true);
  });
});

describe('review', () => {
  it('lists parked groups unopened for a while and duplicates across groups', () => {
    const stale = staleParked([{ title: 'A', tabCount: 3, lastOpened: NOW - 6 * 86_400_000 }, { title: 'B', tabCount: 2, lastOpened: NOW - H }], NOW, 3);
    expect(stale.map((s) => s.title)).toEqual(['A']);
    const g = [group(1, 'Research'), group(2, 'Old')];
    const tabs = [tab('https://wxt.dev/', { groupId: 1 }), tab('https://wxt.dev', { groupId: 2 }), tab('https://a.com', { groupId: 1 })];
    expect(crossGroupDuplicates(tabs, g)).toMatchObject([{ groups: ['Research', 'Old'] }]);
    expect(reviewDue(NOW - WEEK_MS, NOW, { stale, duplicates: [] })).toBe(true);
    expect(reviewDue(NOW - H, NOW, { stale, duplicates: [] })).toBe(false);
  });
});

describe('import', () => {
  it('reads OneTab text', () => {
    const g = parseImport('https://a.com | A\nhttps://b.com | B\n\nhttps://c.com | C\n');
    expect(g.map((x) => x.tabs.length)).toEqual([2, 1]);
  });
  it('reads Session Buddy style JSON', () => {
    const json = JSON.stringify({ collections: [{ title: 'Research', folders: [{ links: [{ url: 'https://a.com', title: 'A' }] }] }] });
    expect(parseImport(json)).toEqual([{ title: 'Research', tabs: [{ url: 'https://a.com', title: 'A' }] }]);
  });
  it('round-trips a Stella file', () => {
    const file = {
      app: 'stella', version: 1, savedAt: '', profile: { id: 'p', name: 'Work' },
      windows: [{ groups: [{ title: 'Trip', note: 'May', tabs: [{ url: 'https://tap.pt', title: 'TAP' }] }], ungrouped: [] }],
      archived: [], rules: [], settings: {},
    };
    expect(parseImport(JSON.stringify(file))).toEqual([{ title: 'Trip', note: 'May', tabs: [{ url: 'https://tap.pt', title: 'TAP' }] }]);
  });
  it('returns nothing for junk', () => expect(parseImport('{nope')).toEqual([]));
});
