import { describe, expect, it } from 'vitest';
import { findDuplicates, moveLabel, planSort, summarizePlan } from '../src/core/plan';
import { ctx, group, NOW, tab, urlRule } from './helpers';

describe('planSort', () => {
  it('needs two tabs to start a domain group', () => {
    const a = tab('https://en.wikipedia.org/wiki/A');
    const b = tab('https://example.com/');
    const plan = planSort([a, b], [], ctx([a, b]));
    expect(plan.moves).toHaveLength(0);

    const c = tab('https://en.wikipedia.org/wiki/C');
    const plan2 = planSort([a, b, c], [], ctx([a, b, c]));
    expect(plan2.moves.map((m) => m.tabId).sort()).toEqual([a.id, c.id].sort());
    expect(plan2.moves[0]).toMatchObject({ toTitle: 'Wikipedia', toGroupId: null });
  });

  it('a single tab can join an existing group of the same name', () => {
    const g = group(7, 'Wikipedia');
    const a = tab('https://en.wikipedia.org/wiki/A');
    const plan = planSort([a], [g], ctx([a], [g]));
    expect(plan.moves[0]).toMatchObject({ tabId: a.id, toGroupId: 7 });
  });

  it('a rule can start a group with one tab', () => {
    const a = tab('https://github.com/tsk78/stella');
    const plan = planSort([a], [], ctx([a], [], { rules: [urlRule('github.com/tsk78/*', 'GitHub · stella')] }));
    expect(plan.moves).toHaveLength(1);
  });

  it('leaves user-made groups alone for weak reasons', () => {
    const g = group(3, 'Trip');
    const a = tab('https://en.wikipedia.org/wiki/Lisbon', { groupId: 3 });
    const b = tab('https://en.wikipedia.org/wiki/Porto', { groupId: 3 });
    const c = tab('https://en.wikipedia.org/wiki/Faro');
    const plan = planSort([a, b, c], [g], ctx([a, b, c], [g]));
    expect(plan.moves.find((m) => m.tabId === a.id)).toBeUndefined();
  });

  it('but a rule does move a grouped tab', () => {
    const g = group(3, 'Misc');
    const a = tab('https://github.com/tsk78/stella', { groupId: 3 });
    const plan = planSort([a], [g], ctx([a], [g], { rules: [urlRule('github.com/tsk78/*', 'Stella')] }));
    expect(plan.moves[0]).toMatchObject({ tabId: a.id, fromGroupId: 3, toTitle: 'Stella' });
  });

  it('skips active working sets and reports them', () => {
    const a = tab('https://docs.google.com/document/d/1', { title: 'Thesis ch. 2' });
    const b = tab('https://arxiv.org/abs/1');
    const ws = { id: 'w', name: 'Thesis ch. 2', tabIds: [a.id, b.id], lastTouched: NOW - 3 * 60_000, createdAt: NOW };
    const plan = planSort([a, b], [], ctx([a, b], [], { workingSets: [ws] }));
    expect(plan.moves).toHaveLength(0);
    expect(plan.skipped).toEqual([{ name: 'Thesis ch. 2', reason: 'in use', tabIds: [a.id, b.id] }]);
  });

  it('groups an idle working set', () => {
    const a = tab('https://docs.google.com/document/d/1');
    const b = tab('https://arxiv.org/abs/1');
    const ws = { id: 'w', name: 'Thesis', tabIds: [a.id, b.id], lastTouched: NOW - 60 * 60_000, createdAt: NOW };
    const plan = planSort([a, b], [], ctx([a, b], [], { workingSets: [ws] }));
    expect(plan.moves.map((m) => m.toTitle)).toEqual(['Thesis', 'Thesis']);
  });

  it('never moves the tab in view unless asked (Sort now)', () => {
    const a = tab('https://en.wikipedia.org/wiki/A', { active: true });
    const b = tab('https://en.wikipedia.org/wiki/B');
    const c = tab('https://en.wikipedia.org/wiki/C');
    expect(planSort([a, b, c], [], ctx([a, b, c])).moves.map((m) => m.tabId)).not.toContain(a.id);
    expect(planSort([a, b, c], [], ctx([a, b, c]), { includeActive: true }).moves.map((m) => m.tabId)).toContain(a.id);
  });

  it('pulls the ungrouped opener into its rabbit hole', () => {
    const root = tab('https://arxiv.org/abs/1706.03762');
    const k1 = tab('https://jalammar.github.io/x', { openerTabId: root.id });
    const k2 = tab('https://youtube.com/watch?v=1', { openerTabId: root.id });
    const plan = planSort([root, k1, k2], [], ctx([root, k1, k2]));
    const targets = new Set(plan.moves.map((m) => m.toTitle));
    expect(targets.size).toBe(1);
    expect(plan.moves).toHaveLength(3);
  });

  it('names a rabbit hole after the page it started from, and waits for a second link', () => {
    const root = tab('https://arxiv.org/abs/1706.03762', { title: 'Attention is all you need - arXiv' });
    const k1 = tab('https://jalammar.github.io/x', { openerTabId: root.id });
    expect(planSort([root, k1], [], ctx([root, k1])).moves).toHaveLength(0);
    const k2 = tab('https://example.com/y', { openerTabId: root.id });
    const plan = planSort([root, k1, k2], [], ctx([root, k1, k2]));
    expect(new Set(plan.moves.map((m) => m.toTitle))).toEqual(new Set(['Attention is all you need']));
  });

  it('a new link joins its opener\'s existing group straight away', () => {
    const g = group(5, 'Research');
    const root = tab('https://arxiv.org/abs/1', { groupId: 5 });
    const k1 = tab('https://example.com/y', { openerTabId: root.id });
    expect(planSort([root, k1], [g], ctx([root, k1], [g])).moves).toMatchObject([{ tabId: k1.id, toGroupId: 5 }]);
  });

  it('auto mode moves only candidates, plus peers that form a new group with them', () => {
    const a = tab('https://en.wikipedia.org/wiki/A');
    const b = tab('https://en.wikipedia.org/wiki/B');
    const x = tab('https://example.com/1');
    const y = tab('https://example.com/2');
    const plan = planSort([a, b, x, y], [], ctx([a, b, x, y]), { candidates: new Set([a.id]) });
    expect(plan.moves.map((m) => m.tabId).sort()).toEqual([a.id, b.id].sort());
  });

  it('does not move tabs already in the right group', () => {
    const g = group(4, 'Wikipedia');
    const a = tab('https://en.wikipedia.org/wiki/A', { groupId: 4 });
    expect(planSort([a], [g], ctx([a], [g])).moves).toHaveLength(0);
  });
});

describe('duplicates', () => {
  it('keeps the active copy, else the newest, and never closes pinned tabs', () => {
    const a = tab('https://wxt.dev/guide', { id: 900 });
    const b = tab('https://wxt.dev/guide/#x', { id: 901 });
    const c = tab('https://wxt.dev/guide/', { id: 902, pinned: true });
    const [d] = findDuplicates([a, b, c]);
    expect(d.keep.id).toBe(902);
    expect(d.close.map((t) => t.id).sort()).toEqual([900, 901]);

    const e = tab('https://x.com/a', { id: 910, active: true });
    const f = tab('https://x.com/a', { id: 911 });
    expect(findDuplicates([e, f])[0]).toMatchObject({ keep: { id: 910 }, close: [{ id: 911 }] });
  });
});

describe('labels', () => {
  it('summarizes', () => {
    const a = tab('https://en.wikipedia.org/wiki/A');
    const b = tab('https://en.wikipedia.org/wiki/B');
    const plan = planSort([a, b], [], ctx([a, b]), { dedupe: true });
    expect(summarizePlan(plan)).toBe('2 moves.');
    expect(moveLabel(plan.moves)).toBe('Moved 2 tabs to Wikipedia');
    expect(summarizePlan({ moves: [], duplicates: [], skipped: [] })).toBe('Everything is already sorted.');
  });
});
