import { describe, expect, it } from 'vitest';
import { detectSets, nameForSet, overlaps, pruneSets, setSignature } from '../src/core/workingSets';
import { NOW, tab } from './helpers';

const min = 60_000;
const acts = (ids: number[], start = NOW - 9 * min, step = min / 2) => ids.map((tabId, i) => ({ tabId, at: start + i * step }));

describe('detectSets', () => {
  const opts = { switches: 3, windowMin: 10 };

  it('finds a doc and its sources after 3 switches in 10 minutes', () => {
    const sets = detectSets(acts([1, 2, 1, 3, 1]), NOW, opts);
    expect(sets).toHaveLength(1);
    expect(sets[0].tabIds.sort()).toEqual([1, 2, 3]);
    expect(sets[0].switches).toBe(4);
    expect(detectSets(acts([1, 2, 1, 2]), NOW, opts)[0].tabIds.sort()).toEqual([1, 2]);
  });

  it('needs the threshold', () => {
    expect(detectSets(acts([1, 2, 1]), NOW, opts)).toHaveLength(0);
  });

  it('ignores switches outside the window', () => {
    expect(detectSets(acts([1, 2, 1, 2], NOW - 30 * min), NOW, opts)).toHaveLength(0);
  });

  it('keeps separate tasks separate', () => {
    const sets = detectSets([...acts([1, 2, 1, 2]), ...acts([5, 6, 5, 6], NOW - 4 * min)], NOW, opts);
    expect(sets.map((s) => s.tabIds.sort())).toEqual([[1, 2], [5, 6]]);
  });

  it('does not mistake opening a row of tabs for a task', () => {
    expect(detectSets(acts([1, 2, 3, 4, 5, 6, 7, 8]), NOW, opts)).toHaveLength(0);
  });

  it('leaves out a tab visited once in passing', () => {
    const sets = detectSets(acts([1, 2, 1, 2, 9, 1]), NOW, opts);
    expect(sets[0].tabIds.sort()).toEqual([1, 2]);
  });

  it('does not count re-activating the same tab', () => {
    expect(detectSets(acts([1, 1, 1, 2]), NOW, opts)).toHaveLength(0);
  });
});

describe('helpers', () => {
  it('signature ignores order', () => expect(setSignature([3, 1, 2])).toBe(setSignature([2, 3, 1])));
  it('overlap', () => {
    expect(overlaps([1, 2, 3], [1, 2, 4, 5])).toBe(true);
    expect(overlaps([1, 2, 3], [4, 5, 1])).toBe(false);
  });
  it('names a set after the most visited tab', () => {
    const doc = tab('https://docs.google.com/x', { id: 1, title: 'Thesis ch. 2 - Google Docs' });
    const src = tab('https://arxiv.org/abs/1', { id: 2, title: 'Attention is all you need' });
    expect(nameForSet([src, doc], acts([1, 2, 1, 2, 1]))).toBe('Thesis ch. 2');
  });
  it('prunes closed tabs and tiny sets', () => {
    const sets = [{ id: 'a', name: 'A', tabIds: [1, 2, 3], lastTouched: NOW, createdAt: NOW }, { id: 'b', name: 'B', tabIds: [4, 5], lastTouched: NOW, createdAt: NOW }];
    expect(pruneSets(sets, new Set([1, 2, 4]))).toEqual([{ ...sets[0], tabIds: [1, 2] }]);
  });
});
