import { describe, expect, it } from 'vitest';
import { chartRows, sharedStart, starSize } from '../src/core/starChart';

const t = (id: number, title: string, mins: number) => ({ id, title, url: `https://x.test/${id}`, lastAccessed: 1_000_000_000 - mins * 60_000 });

describe('star chart', () => {
  it('folds chapters of one novel under their shared start', () => {
    const rows = chartRows([
      t(1, 'The Patron of Villains', 1),
      t(2, 'Life of a Quack Healer', 6),
      t(3, 'Lucky Me: I Secretly Cultivated for 1,000 Years · Ch. 213', 14),
      t(4, 'Lucky Me: I Secretly Cultivated for 1,000 Years · Ch. 212', 22),
    ]);
    expect(rows.map((r) => r.kind)).toEqual(['tab', 'tab', 'cluster']);
    const c = rows[2];
    if (c.kind !== 'cluster') throw new Error();
    expect(c.prefix).toBe('Lucky Me: I Secretly Cultivated for 1,000 Years');
    expect(c.tabs.map((x) => x.label)).toEqual(['Ch. 213', 'Ch. 212']);
  });

  it('drops a shared site name from cluster labels', () => {
    const rows = chartRows([
      t(1, 'Stella issue tracker: Parked tabs not clickable - GitHub', 1),
      t(2, 'Stella issue tracker: Wordmark too faint - GitHub', 2),
    ]);
    if (rows[0].kind !== 'cluster') throw new Error('expected cluster');
    expect(rows[0].tabs.map((x) => x.label)).toEqual(['Parked tabs not clickable', 'Wordmark too faint']);
  });

  it('leaves short shared starts alone', () => {
    const rows = chartRows([t(1, 'How to cook rice', 1), t(2, 'How to tie a tie', 2)]);
    expect(rows.every((r) => r.kind === 'tab')).toBe(true);
  });

  it('keeps a cluster where its newest tab sits', () => {
    const rows = chartRows([
      t(1, 'A Long Shared Novel Title Here · Ch. 1', 30),
      t(2, 'Something else entirely', 10),
      t(3, 'A Long Shared Novel Title Here · Ch. 2', 2),
    ]);
    expect(rows[0].kind).toBe('cluster');
    expect(rows[1].kind).toBe('tab');
  });

  it('does not fold identical titles into empty labels', () => {
    const rows = chartRows([t(1, 'Same Long Page Title Again', 1), t(2, 'Same Long Page Title Again', 2)]);
    expect(rows.every((r) => r.kind === 'tab')).toBe(true);
  });

  it('cuts shared starts at word ends', () => {
    expect(sharedStart('Lucky Me: I Secretly', 'Lucky Mel')).toBe('Lucky ');
    expect(sharedStart('Lucky Me: I', 'Lucky Me: You')).toBe('Lucky Me: ');
  });

  it('shrinks stars as tabs age', () => {
    expect(starSize(0)).toBe(12);
    expect(starSize(8 * 3600_000)).toBe(5);
    expect(starSize(60_000)).toBeGreaterThan(starSize(22 * 60_000));
  });
});
