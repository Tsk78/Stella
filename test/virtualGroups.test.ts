import { describe, expect, it } from 'vitest';
import { addMembers, reconcile, removeMembers, type VState } from '../src/core/virtualGroups';

const empty: VState = { nextId: 1, groups: [] };
const t = (id: number, url: string, windowId = 1) => ({ id, url, windowId });

describe('virtual groups', () => {
  it('creates a group in a window and adds tabs to it', () => {
    const a = addMembers(empty, [t(1, 'https://a'), t(2, 'https://b')], { windowId: 1 });
    expect(a.groupId).toBe(1);
    expect(a.state.nextId).toBe(2);
    expect(a.state.groups[0].members.map((m) => m.tabId)).toEqual([1, 2]);
    const b = addMembers(a.state, [t(3, 'https://c')], { groupId: 1 });
    expect(b.state.groups[0].members.map((m) => m.tabId)).toEqual([1, 2, 3]);
  });

  it('moves a tab out of its old group, and drops a group left empty', () => {
    const a = addMembers(empty, [t(1, 'https://a')], { windowId: 1 }).state;
    const b = addMembers(a, [t(2, 'https://b')], { windowId: 1 }).state;
    const c = addMembers(b, [t(1, 'https://a')], { groupId: 2 }).state;
    expect(c.groups.map((g) => g.id)).toEqual([2]);
    expect(c.groups[0].members.map((m) => m.tabId)).toEqual([2, 1]);
  });

  it('re-adding the only tab of a group to that group keeps the group', () => {
    const a = addMembers(empty, [t(1, 'https://a')], { windowId: 1 }).state;
    const b = addMembers(a, [t(1, 'https://a')], { groupId: 1 });
    expect(b.groupId).toBe(1);
    expect(b.state.groups[0].members.map((m) => m.tabId)).toEqual([1]);
  });

  it('keeps a parked group with no open tabs', () => {
    const st: VState = { nextId: 2, groups: [{ id: 1, windowId: 1, title: 'Trip', color: 'blue', collapsed: true, members: [{ tabId: 5, url: 'https://a' }], parked: [{ url: 'https://b', title: 'B' }] }] };
    const next = removeMembers(st, new Set([5]));
    expect(next.groups).toHaveLength(1);
    expect(next.groups[0].members).toEqual([]);
  });

  it('matches groups to new tab ids by URL after a restart', () => {
    const st: VState = {
      nextId: 3,
      groups: [
        { id: 1, windowId: 10, title: 'Docs', color: 'blue', collapsed: false, members: [{ tabId: 1, url: 'https://a' }, { tabId: 2, url: 'https://a' }], parked: [] },
        { id: 2, windowId: 10, title: 'Gone', color: 'red', collapsed: false, members: [{ tabId: 3, url: 'https://gone' }], parked: [] },
      ],
    };
    const next = reconcile(st, [t(101, 'https://a', 20), t(102, 'https://a', 20), t(103, 'https://other', 20)]);
    expect(next.groups.map((g) => g.title)).toEqual(['Docs']);
    expect(next.groups[0].members.map((m) => m.tabId)).toEqual([101, 102]);
    expect(next.groups[0].windowId).toBe(20);
  });

  it('leaves live members alone and does not hand one tab to two groups', () => {
    const st: VState = {
      nextId: 3,
      groups: [
        { id: 1, windowId: 1, title: 'A', color: 'blue', collapsed: false, members: [{ tabId: 7, url: 'https://x' }], parked: [] },
        { id: 2, windowId: 1, title: 'B', color: 'red', collapsed: false, members: [{ tabId: 99, url: 'https://x' }], parked: [] },
      ],
    };
    const next = reconcile(st, [t(7, 'https://x')]);
    expect(next.groups.map((g) => g.title)).toEqual(['A']);
  });
});

import { planTogether, stripMark, titleMark } from '../src/core/virtualGroups';

/** Apply planned moves the way tabs.move does and return the final order. */
function run(order: number[], moves: { tabId: number; index: number }[]): number[] {
  let list = [...order];
  for (const m of moves) {
    list = list.filter((id) => id !== m.tabId);
    list.splice(m.index, 0, m.tabId);
  }
  return list;
}
const win = (ids: number[], active?: number, pinned: number[] = []) => ids.map((id, index) => ({ id, index, active: id === active, pinned: pinned.includes(id) }));

describe('tab bar layout', () => {
  it('gathers a group after its leftmost tab', () => {
    const order = [1, 2, 3, 4, 5];
    const moves = planTogether(win(order), new Set([2, 5, 4]));
    expect(run(order, moves)).toEqual([1, 2, 4, 5, 3]);
  });

  it('gathers around the tab in view without moving it', () => {
    const order = [1, 2, 3, 4, 5];
    const moves = planTogether(win(order, 4), new Set([1, 4, 5]));
    expect(moves.some((m) => m.tabId === 4)).toBe(false);
    expect(run(order, moves)).toEqual([2, 3, 4, 1, 5]);
  });

  it('does nothing when the group already sits together', () => {
    expect(planTogether(win([1, 2, 3, 4]), new Set([2, 3]))).toEqual([]);
  });

  it('never moves pinned tabs', () => {
    const order = [1, 2, 3, 4];
    const moves = planTogether(win(order, undefined, [1]), new Set([1, 3, 4]));
    expect(moves.some((m) => m.tabId === 1)).toBe(false);
    expect(run(order, moves)).toEqual([1, 2, 3, 4]);
  });
});

describe('title marks', () => {
  it('round-trips a title', () => {
    const marked = titleMark('green', 'Thesis') + 'Attention is all you need';
    expect(marked).toBe('🟢 Thesis · Attention is all you need');
    expect(stripMark(marked)).toBe('Attention is all you need');
  });

  it('keeps a page title that contains the separator', () => {
    const marked = titleMark('blue', 'Docs') + 'A · B · C';
    expect(stripMark(marked)).toBe('A · B · C');
  });

  it('leaves unmarked titles alone', () => {
    expect(stripMark('🟢 not a mark')).toBe('🟢 not a mark');
    expect(stripMark('Plain title')).toBe('Plain title');
  });
});
